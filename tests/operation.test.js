import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {normalizeOperation,planOperation,fingerprint,hash} from '../src/operation.js';
import {parseMaster} from '../src/parser.js';
import {generateNotice} from '../src/templates.js';
import {displayWikiText,decodePlainTitleEntities} from '../src/display-text.js';
import {editableContent} from '../src/content-edit.js';
import {verifyWrite,reconcileJournal,verifyCreationBoundary,diagnoseCreation} from '../src/write-verification.js';
import {executeOperation} from '../src/execute-operation.js';
import {NoticeQueue} from '../ops/web/queue.mjs';
const source=readFileSync(new URL('./fixtures/demo.wiki',import.meta.url),'utf8');
const id='01234567-1234-1234-1234-123456789abc';
const input=normalizeOperation({operationId:id,kind:'create',draft:{title:'別告知',box:'PD',type:'NEWS',persons:[],front:true,boxTop:true,url:'https://x.com/example/status/999999999999',announcedAt:'2026-12-01'}});
test('plan creates exactly one logical notice',async()=>{const p=await planOperation(source,input);assert.equal(parseMaster(p.after).notices.length,parseMaster(source).notices.length+1);assert.notEqual(p.beforeHash,p.afterHash);});
test('edit fingerprint conflicts after human change',async()=>{const p=parseMaster(source),target=await fingerprint(p,p.notices[0]);await assert.rejects(planOperation(source.replaceAll('記念グッズ','変更したグッズ'),{kind:'delete',target}),/target-conflict/);});
test('dry run does not prepare or PUT',async()=>{const result=await executeOperation({input,dryRun:true,wiki:{getMaster:async()=>({source}),put:async()=>assert.fail()},prepare:async()=>assert.fail()});assert.equal(result.state,'validated');});
test('journal precedes single PUT and verification',async()=>{let current=source,writes=0,prepared=false;const result=await executeOperation({input,dryRun:false,wiki:{getMaster:async()=>({source:current}),put:async s=>{assert.ok(prepared);writes++;current=s;throw Error('response lost');}},prepare:async()=>{prepared=true;}});assert.equal(writes,1);assert.equal(result.state,'verified');});
test('unknown PUT never replayed',async()=>{let writes=0;const result=await executeOperation({input,dryRun:false,wiki:{getMaster:async()=>({source}),put:async()=>{writes++;throw Error();}},prepare:async()=>{},sleep:async()=>{}});assert.equal(writes,1);assert.equal(result.state,'write_unverified');});
function storage(){const m=new Map();let alarm=null;return {m,get:async k=>structuredClone(m.get(k)),put:async(k,v)=>{if(typeof k==='string')m.set(k,structuredClone(v));else for(const [key,val] of Object.entries(k))m.set(key,structuredClone(val));},getAlarm:async()=>alarm,setAlarm:async n=>{alarm=n;},list:async({prefix=''}={})=>new Map([...m].filter(([key])=>key.startsWith(prefix)))};}
test('accept persists record and alarm; same ID replay and owner isolation; one claim',async()=>{
 const s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{SUBMISSIONS_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)});
 const a=await q.accept(input,'a','a'.repeat(64));assert.equal(a.status,202);assert.ok((await a.json()).durablyAccepted);assert.ok(await s.getAlarm());assert.equal((await s.get('pending')).length,1);
 assert.equal((await q.accept(input,'a','a'.repeat(64))).status,202);assert.equal((await q.accept(input,'b','b'.repeat(64))).status,409);
 assert.equal((await q.next()).id,id);
 const c=await q.internal('/claim',{operationId:id,runId:'123'});assert.equal((await c.json()).claimed,true);
 assert.equal((await (await q.internal('/claim',{operationId:id,runId:'124'})).json()).claimed,false);
 assert.equal((await q.internal('/prepare',{operationId:id,runId:'123'})).status,409);
 assert.equal((await q.internal('/finish',{operationId:id,runId:'123',state:'validated',reason:'dry-run'})).status,200);
 assert.equal((await q.get(id)).state,'validated');assert.equal(await q.next(),null);
});
test('disabled queue never accepts new operation',async()=>{const s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{});assert.equal((await q.accept(input,'a','a'.repeat(64))).status,503);assert.equal(await s.get('pending'),undefined);});

test('daily batch uses separate enable flags and refuses blocked queue',async()=>{
 const s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'true',DAILY_WRITE_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 const d={operationId:id,kind:'edit',target:'a'.repeat(64),flags:{BOXTOP:'OFF'}};
 assert.equal((await q.enqueueDaily({operations:[d]})).status,202);
 assert.equal((await (await q.enqueueDaily({operations:[d]})).json()).accepted,0);
 await s.put('blocked','x');assert.equal((await q.enqueueDaily({operations:[d]})).status,503);
 env.DAILY_WRITE_ENABLED='false';assert.equal((await q.enqueueDaily({operations:[d]})).status,503);
});

test('only auto-generated anchors on newly created notice headings are allowed',async()=>{
 const p=await planOperation(source,input);
 let i=0;const actual=p.after.replace(/^\*(?!\*)([^\r\n]*&null\{[^{}]+\};)$/gm,(line)=>line.includes('別告知')?line:line).replace(/^\*パレデミア学園新着情報 &null\{[^\r\n]+\};$/gm,line=>line+' [#a123456'+(++i)+']');
 assert.notEqual(actual,p.after);
 assert.equal(await verifyWrite(actual,p),'verified-anchors');
 assert.equal(await verifyWrite(actual.replace('別告知','変更'),p),null);
 assert.equal(await verifyWrite(actual.replace('保持するコメント','別のコメント'),p),null);
 const journal={beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches};
 assert.deepEqual(await reconcileJournal(actual,journal,'create'),{state:'verified',reason:'recovered-target-present'});
 assert.deepEqual(await reconcileJournal(source,journal,'create'),{state:'failed',reason:'recovered-not-applied'});
 assert.equal(await reconcileJournal(actual.replaceAll('別告知','変更'),journal,'create'),null);
});
test('recovery preserves journal and unlocks only proven prior outcomes',async()=>{
 const p=await planOperation(source,input),s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{});
 const record={operationId:id,input,state:'write_unverified',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}};
 await s.put({['op:'+id]:record,blocked:id,pending:[]});
 q.recoveryReader={getMaster:async()=>({source:source+'human change'})};
 assert.equal((await q.recoverBlocked(true)).state,'held');
 assert.equal(await s.get('blocked'),id);
 q.recoveryReader={getMaster:async()=>({source:p.after})};
 assert.equal((await q.recoverBlocked(true)).state,'recovered');
 assert.equal(await s.get('blocked'),null);
 assert.deepEqual((await q.get(id)).journal,record.journal);
 assert.equal((await q.get(id)).state,'verified');
});

test('Cloudflare JSON boolean and text flags have identical explicit enable semantics',async()=>{
 const {enabled,flagStatus}=await import('../ops/web/flags.mjs');
 for(const value of [true,'true'])assert.equal(enabled(value),true);
 for(const value of [false,'false',undefined,null,1,'1','TRUE',' true ',{}])assert.equal(enabled(value),false);
 assert.deepEqual(flagStatus(true),{type:'boolean',enabled:true,legacyEnabled:false});
 const s=storage(),env={SUBMISSIONS_ENABLED:true,WIKI_WRITE_ENABLED:true,GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 assert.equal((await q.accept(input,'a','a'.repeat(64))).status,202);
 assert.equal((await q.get(id)).dryRun,false);
 await q.next();
 const claim=await (await q.internal('/claim',{operationId:id,runId:'123'})).json();
 assert.equal(claim.dryRun,false);
 env.WIKI_WRITE_ENABLED=false;
 assert.equal((await q.internal('/prepare',{operationId:id,runId:'123'})).status,409);
});

test('manual production claim serializes explicit false even with daily writes disabled',async()=>{
 const s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'true',DAILY_WRITE_ENABLED:'false',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 assert.equal((await q.accept(input,'a','a'.repeat(64))).status,202);
 await q.next();
 const c=await (await q.internal('/claim',{operationId:id,runId:'123'})).json();
 assert.equal(c.claimed,true);assert.equal(c.automatic,false);assert.equal(c.dryRun,false);
 const p=await planOperation(source,input);
 assert.equal((await q.internal('/prepare',{operationId:id,runId:'123',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}})).status,200);
});
test('queued dry run cannot become a live write after enabling production',async()=>{
 const s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'false',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 await q.accept(input,'a','a'.repeat(64));env.WIKI_WRITE_ENABLED='true';await q.next();
 const c=await (await q.internal('/claim',{operationId:id,runId:'123'})).json();assert.equal(c.dryRun,true);
});

test('full verification tolerates only server heading anchors, CRLF and terminal newlines',async()=>{
 const p=await planOperation(source,input);
 let i=0;const actual=p.after.replace(/^\*パレデミア学園新着情報 &null\{[^\r\n]+\};$/gm,l=>l+' [#b123456'+(++i)+']').replace(/\n+$/,'\n\n').replace(/\n/g,'\r\n');
 assert.equal(await verifyWrite(actual,p),'verified-wiki-format');
 assert.equal(await verifyWrite(actual.replace('別告知','改変'),p),null);
 assert.equal(await verifyWrite(actual.replace('保持するコメント','改変'),p),null);
});
test('new notice boundary normalization does not permit unrelated Wiki edits',async()=>{
 const p=await planOperation(source,input),journal={beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches};
 const patch=p.patches[0],actual=source.slice(0,patch.start)+'\n'+patch.after.trim()+'\n'+source.slice(patch.end);
 assert.ok(verifyCreationBoundary(actual,source,journal));
 assert.equal(verifyCreationBoundary(actual.replace('保持するコメント','改変'),source,journal),false);
 assert.equal(verifyCreationBoundary(actual.replaceAll('別告知','改変'),source,journal),false);
 const d=await diagnoseCreation(actual,journal);assert.equal(d.reconstructed,true);assert.equal(d.boundary,true);
});
test('after PUT read retries handle propagation lag without writing twice',async()=>{
 let current=source,writes=0,readsAfter=0;const waits=[];
 const result=await executeOperation({input,dryRun:false,prepare:async()=>{},sleep:async ms=>waits.push(ms),wiki:{getMaster:async()=>({source:writes&&++readsAfter<3?source:current}),put:async s=>{writes++;current=s;}}});
 assert.equal(writes,1);assert.equal(result.state,'verified');assert.deepEqual(waits,[2500,5000]);
});
test('unexpected content changes remain blocked, even when target exists',async()=>{
 let current=source,writes=0;
 const result=await executeOperation({input,dryRun:false,prepare:async()=>{},sleep:async()=>{},wiki:{getMaster:async()=>({source:current}),put:async s=>{writes++;current=s.replace('保持するコメント','改変');}}});
 assert.equal(writes,1);assert.equal(result.state,'write_unverified');
});

test('production regression 46869246174: two new anchors and two EOF newlines reduced to one',async()=>{
 const plan=await planOperation(source,input);
 const after=plan.after.replace(/\n+$/,'')+'\n\n';
 const expected={...plan,after,afterHash:await hash(after)};
 let n=0;
 const actual=after.replace(/^\*パレデミア学園新着情報 &null\{[^\r\n]+\};$/gm,l=>l+' [#c123456'+(++n)+']').replace(/\n+$/,'\n');
 assert.equal(n,2);
 assert.equal(actual.length-after.length,23);
 assert.equal(await verifyWrite(actual,expected),'verified-wiki-format');
 assert.equal(await verifyWrite(actual.replace('別告知','改変'),expected),null);
});

test('PN production regression 46871881808: category VU entity, two anchors, final newline',async()=>{
 const pn={...input,draft:{...input.draft,box:'PN',type:'GOODSLIMIT',persons:['小澄くろまる'],announcedAt:'2026-12-02',saleEndAt:'2026-12-23 23:23:23',schedule:{hideAt:'2026-12-09T00:00:00',showAt:'2026-12-16T23:23:23'}}};
 const plan=await planOperation(source,pn);
 assert.match(generateNotice(pn.draft),/^\*ぷろの&#12436;ぁグッズ情報/);
 const after=plan.after.replaceAll('*ぷろの&#12436;ぁ','*ぷろのゔぁ').replace(/\n+$/,'')+'\n\n';
 const legacy={...plan,after,afterHash:await hash(after),patches:plan.patches.map(p=>({...p,after:p.after.replaceAll('*ぷろの&#12436;ぁ','*ぷろのゔぁ')}))};
 let n=0;const actual=after.replace(/^\*ぷろのゔぁ[^\r\n]+$/gm,l=>l.replace('ぷろのゔぁ','ぷろの&#12436;ぁ')+' [#d123456'+(++n)+']').replace(/\n+$/,'\n');
 assert.equal(n,2);
 assert.equal(actual.length-after.length,37);
 assert.equal(await verifyWrite(actual,legacy),'verified-wiki-format');
 assert.equal(await verifyWrite(actual.replace('PERSON:小澄くろまる','PERSON:別人'),legacy),null);
 assert.equal(await verifyWrite(actual.replace('TOPSHOW:2026-12-16','TOPSHOW:2026-12-17'),legacy),null);
 assert.equal(await verifyWrite(actual.replace('別告知','改変'),legacy),null);
 assert.deepEqual(await reconcileJournal(actual,legacy,'create'),{state:'verified',reason:'recovered-target-present'});
 assert.equal(await reconcileJournal(actual.replaceAll('別告知','改変'),legacy,'create'),null);
});
test('new PN registration verifies correctly after server normalization and only one PUT',async()=>{
 const pn={...input,draft:{...input.draft,box:'PN'}};
 let current=source,writes=0,i=0;
 const result=await executeOperation({input:pn,dryRun:false,prepare:async()=>{},sleep:async()=>{},wiki:{getMaster:async()=>({source:current}),put:async s=>{writes++;current=s.replace(/^\*ぷろの&#12436;ぁ[^\r\n]+$/gm,l=>l+' [#e123456'+(++i)+']').replace(/\n+$/,'\n');}}});
 assert.equal(writes,1);assert.equal(result.state,'verified');
});

test('delete history retains title at acceptance and restores the real title from the journal',async()=>{
 const created=await planOperation(source,{...input,draft:{...input.draft,title:'テスト00202'}});
 const parsed=parseMaster(created.after),n=parsed.notices.find(n=>n.tweetIds.includes('999999999999'));
 const target=await fingerprint(parsed,n),del=normalizeOperation({operationId:id,kind:'delete',target,label:'テスト00202'});
 assert.equal(del.label,'テスト00202');
 const s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 const receipt=await q.accept(del,'a','a'.repeat(64));assert.equal((await receipt.json()).title,'テスト00202');
 await q.next();await q.internal('/claim',{operationId:id,runId:'123'});
 const plan=await planOperation(created.after,del);
 assert.equal((await q.internal('/prepare',{operationId:id,runId:'123',journal:{beforeHash:plan.beforeHash,afterHash:plan.afterHash,patches:plan.patches}})).status,200);
 await q.internal('/finish',{operationId:id,runId:'123',state:'verified',reason:'verified'});
 assert.equal(displayWikiText((await (await q.list('a')).json())[0].title),'テスト00202');
 const record=await q.get(id);delete record.input.label;await s.put('op:'+id,record);
 assert.equal(displayWikiText((await (await q.list('a')).json())[0].title),'テスト00202');
 assert.equal((await (await q.list('b')).json()).length,0);
});
test('legacy deletion without a journal shows unknown title, never a guessed match',async()=>{
 const s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{});
 await s.put('op:'+id,{operationId:id,input:{kind:'delete',target:'a'.repeat(64)},owner:'a',state:'validated'});
 assert.equal((await (await q.list('a')).json())[0].title,'タイトル不明');
});
test('old deletion idempotency survives optional label retention',async()=>{
 const s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{SUBMISSIONS_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)});
 const legacy={operationId:id,kind:'delete',target:'a'.repeat(64)};
 await q.accept(legacy,'a','a'.repeat(64));
 assert.equal((await q.accept({...legacy,label:'タイトル'},'a','a'.repeat(64))).status,202);
 assert.equal((await q.accept({...legacy,target:'b'.repeat(64),label:'タイトル'},'a','a'.repeat(64))).status,409);
});

test('production regression 46894767854: four title heart entities, two anchors, final newline',async()=>{
 const event={...input,draft:{...input.draft,box:'PP',type:'EVENT',title:'Palette Project PRESENTS「Sweet♡Canvas」2027年2月14日開催',announcedAt:'2026-11-17',schedule:{hideAt:'2026-11-24T00:00:00',showAt:'2027-02-07T18:00:00',deleteAt:'2027-02-22T23:59:59'}}};
 const plan=await planOperation(source,event),after=plan.after.replace(/\n+$/,'')+'\n\n',expected={...plan,after,afterHash:await hash(after)};
 let n=0;const actual=after.replaceAll('♡','&#9825;').replace(/^\*パレプロイベント情報 &null\{[^\r\n]+\};$/gm,l=>l+' [#f123456'+(++n)+']').replace(/\n+$/,'\n');
 assert.equal(n,2);assert.equal(actual.length-after.length,47);
 assert.equal(await verifyWrite(actual,expected),'verified-wiki-format');
 assert.deepEqual(await reconcileJournal(actual,plan,'create'),{state:'verified',reason:'recovered-target-present'});
 const p=parseMaster(actual),notice=p.notices.find(x=>x.tweetIds.includes('999999999999'));
 assert.equal(editableContent(p,notice).title,event.draft.title);
 const edited=await planOperation(actual,{kind:'edit',target:await fingerprint(p,notice),flags:{},content:{title:'Sweet☆Canvas'}});
 const encoded=edited.after.replaceAll('☆','&#9734;');
 assert.equal(await verifyWrite(encoded,edited),'verified-wiki-format');
 assert.equal(await verifyWrite(actual.replaceAll('&#9825;','&#9829;'),expected),null);
 assert.equal(await verifyWrite(actual.replace('TOPSHOW:2027-02-07','TOPSHOW:2027-02-08'),expected),null);
 assert.equal(await verifyWrite(actual.replace('保持するコメント','改変'),expected),null);
 assert.equal(await verifyWrite(actual.replace('#twitter_tweet(999999999999)','#twitter_tweet(999999999998)'),expected),null);
 // A caption without the same body title is not normalized.
 assert.equal(await verifyWrite(actual.replace('Sweet&#9825;Canvas','Sweet♡Canvas'),expected),null);
});
test('title entity normalization covers other visible characters but not ASCII markup or identifiers',async()=>{
 assert.equal(decodePlainTitleEntities('&#9734;&#x1F338;&#12436;'),'☆🌸ゔ');
 assert.equal(decodePlainTitleEntities('&#38;&#60;&#10;&#8205;'),'&#38;&#60;&#10;&#8205;');
 const p=await planOperation(source,{...input,draft:{...input.draft,title:'春🌸☆告知',persons:['花♡']}}),actual=p.after.replaceAll('春🌸☆告知','春&#127800;&#9734;告知');
 assert.equal(await verifyWrite(actual,p),'verified-wiki-format');
 assert.equal(await verifyWrite(actual.replaceAll('PERSON:花♡','PERSON:花&#9825;'),p),null);
});

test('manual requests are durable during verification hold and dispatch only after proven recovery',async()=>{
 const p=await planOperation(source,input),s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)},q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 await q.accept(input,'a','a'.repeat(64));await q.next();
 await q.internal('/claim',{operationId:id,runId:'123'});
 await q.internal('/prepare',{operationId:id,runId:'123',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}});
 await q.internal('/finish',{operationId:id,runId:'123',state:'write_unverified',reason:'verification-required'});
 const nextId='11234567-1234-1234-1234-123456789abc',nextInput={...input,operationId:nextId};
 const reply=await q.accept(nextInput,'b','b'.repeat(64));assert.equal(reply.status,202);
 const receipt=await reply.json();assert.equal(receipt.queueBlocked,true);assert.equal(receipt.durablyAccepted,true);
 assert.equal((await (await q.accept(nextInput,'b','b'.repeat(64))).json()).queueBlocked,true);
 assert.equal((await q.accept(nextInput,'a','a'.repeat(64))).status,409);
 assert.equal((await (await q.list('b')).json())[0].queueBlocked,true);
 assert.equal(await q.next(),null);assert.equal((await (await q.internal('/claim',{operationId:nextId,runId:'456'})).json()).claimed,false);
 q.recoveryReader={getMaster:async()=>({source:p.after})};
 await q.alarm();
 assert.equal(await s.get('blocked'),null);assert.equal((await q.get(id)).state,'verified');
 assert.equal((await (await q.list('b')).json())[0].queueBlocked,false);
 assert.equal((await q.next()).id,nextId);
});
test('alarm recovery holds ambiguous content and never repeatedly reads it',async()=>{
 const p=await planOperation(source,input),s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{});
 await s.put({['op:'+id]:{operationId:id,input,state:'write_unverified',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}},blocked:id,pending:[]});
 let reads=0;q.recoveryReader={getMaster:async()=>{reads++;return {source:source+'human change'};}};
 await q.alarm();await q.alarm();
 assert.equal(reads,1);assert.equal(await s.get('blocked'),id);
 assert.equal((await s.get('auto-recovery')).stopped,true);
 // Manual reconciliation remains available after the automatic budget stops.
 q.recoveryReader={getMaster:async()=>({source:p.after})};
 assert.equal((await q.recoverBlocked(true)).state,'recovered');
});
test('transient automatic recovery has a persistent three-attempt limit',async()=>{
 const p=await planOperation(source,input),s=storage(),ctx={storage:s,blockConcurrencyWhile:fn=>fn()};
 await s.put({['op:'+id]:{operationId:id,input,state:'write_unverified',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}},blocked:id,pending:[]});
 let reads=0;
 for(let i=0;i<4;i++){
  const q=new NoticeQueue(ctx,{});q.recoveryReader={getMaster:async()=>{reads++;throw Error('temporary');}};
  const marker=await s.get('auto-recovery');if(marker)await s.put('auto-recovery',{...marker,nextAt:0});
  await q.alarm();
 }
 assert.equal(reads,3);assert.equal(await s.get('blocked'),id);assert.equal((await s.get('auto-recovery')).stopped,true);
});

test('automatic recovery never treats unchanged Wiki as proof a lost PUT did not apply',async()=>{
 const p=await planOperation(source,input),s=storage(),q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},{});
 await s.put({['op:'+id]:{operationId:id,input,state:'write_unverified',journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}},blocked:id,pending:[]});
 q.recoveryReader={getMaster:async()=>({source})};
 await q.alarm();
 assert.equal(await s.get('blocked'),id);assert.equal((await q.get(id)).state,'write_unverified');
 assert.equal((await s.get('auto-recovery')).stopped,true);
});

test('shared post can verify and recover a distinct inserted notice',async()=>{
 const first=await planOperation(source,input);
 const secondInput={...input,draft:{...input.draft,title:'同じ投稿の別告知'}};
 const second=await planOperation(first.after,secondInput);
 const journal={beforeHash:second.beforeHash,afterHash:second.afterHash,patches:second.patches};
 assert.equal(parseMaster(second.after).notices.filter(n=>n.tweetIds.includes('999999999999')).length,2);
 const p=second.patches[0],actual=first.after.slice(0,p.start)+'\n'+p.after.trim()+'\n'+first.after.slice(p.end);
 assert.ok(verifyCreationBoundary(actual,first.after,journal));
 assert.equal((await reconcileJournal(actual,journal,'create')).state,'verified');
 assert.equal(await reconcileJournal(first.after+'\n// unrelated\n',journal,'create'),null);
});
test('pre-write conflicts retry at FIFO head, never lose later submissions',async()=>{
 const s=storage(),env={SUBMISSIONS_ENABLED:'true',WIKI_WRITE_ENABLED:'true',GITHUB_TOKEN:'fake',SYNC_TOKEN:'x'.repeat(32)};
 const q=new NoticeQueue({storage:s,blockConcurrencyWhile:fn=>fn()},env);
 const nextId='11234567-1234-1234-1234-123456789abc';
 await q.accept(input,'a','a'.repeat(64));
 await q.accept({...input,operationId:nextId,draft:{...input.draft,title:'次の告知'}},'a','a'.repeat(64));
 const p=await planOperation(source,input);
 for(let i=0;i<3;i++){
  assert.equal((await q.next()).id,id);
  const runId=String(123+i);
  assert.equal((await (await q.internal('/claim',{operationId:id,runId})).json()).claimed,true);
  assert.equal((await q.internal('/prepare',{operationId:id,runId,journal:{beforeHash:p.beforeHash,afterHash:p.afterHash,patches:p.patches}})).status,200);
  const finished=await (await q.internal('/finish',{operationId:id,runId,state:'conflict',reason:'master-changed'})).json();
  assert.equal(finished.state,i<2?'accepted':'conflict');
  if(i<2)assert.equal((await q.get(id)).journal,undefined);
 }
 assert.equal((await q.next()).id,nextId);
 assert.equal(await s.get('blocked'),undefined);
});
