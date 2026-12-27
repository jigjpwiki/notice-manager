import {extractTweetId} from '../../src/templates.js';
import {parseMaster} from '../../src/parser.js';
import {enabled,flagStatus} from './flags.mjs';
import {normalizeOperation,validId,hash} from '../../src/operation.js';
import {reconcileJournal,diagnoseCreation} from '../../src/write-verification.js';
import {createWikiReader,WikiError} from '../../src/wiki.js';

// Only authenticated runner receipts with a bounded, stable title-only
// discrepancy may bypass the global interlock. Keep the journal intact.
function reviewReceipt(o,body){
  const r=body.review;
  if(o.automatic||!o.journal||!['edit','create'].includes(o.input.kind)||body.reason!=='title-review'||
     body.state!=='write_unverified'||!r||typeof r.tweet!=='string'||!/^\d{1,24}$/.test(r.tweet)||
     !Array.isArray(r.anchors)||!r.anchors.length||r.anchors.length>2||
     !r.anchors.every(a=>typeof a==='string'&&/^[\w-]{1,100}$/.test(a))||
     ![r.from,r.to].every(x=>typeof x==='string'&&x.length>0&&x.length<=500)||
     r.from===r.to||typeof r.observed!=='string'||!/^[0-9a-f]{64}$/.test(r.observed)||
     !o.journal.patches.some(p=>p.after?.includes('#twitter_tweet('+r.tweet+')')&&p.after.includes(r.from)))return null;
  return {tweet:r.tweet,anchors:r.anchors,from:r.from,to:r.to,observed:r.observed};
}
function overlapsReview(index,journal){
  return Object.values(index??{}).some(r=>journal.patches.some(p=>[p.before,p.after].some(raw=>
    typeof raw!=='string'||raw.includes(r.tweet)||r.anchors.some(a=>raw.includes('[#'+a+']')))));
}
async function reviewRequest(q,req,owner){
  const index=await q.s.get('reviews')??{};
  const entries=Object.entries(index).filter(([,r])=>r.owner===owner);
  if(req.method==='GET'){
    const items=[];
    for(const [id] of entries){
      const o=await q.get(id);
      if(o?.review&&o.owner===owner)items.push({id,from:o.review.from,to:o.review.to,runId:o.runId});
    }
    return response({blocked:!!await q.s.get('blocked'),items});
  }
  const {id,action,revision}=await req.json();
  if(!validId(id)||!entries.some(([key])=>key===id))return response({error:'not-found'},404);
  const o=await q.get(id);
  if(!o?.review||o.owner!==owner)return response({error:'not-found'},404);
  const raw=(await q.recoveryReader.getMaster()).source;
  const actual=parseMaster(raw),matches=actual.notices.filter(n=>n.tweetIds.includes(o.review.tweet));
  const n=matches[0];
  if(actual.unknown.length||matches.length!==1||n.issues.length||n.sections.length!==o.review.anchors.length||
    !n.sections.every(i=>o.review.anchors.includes(actual.sections[i].anchor)))return response({error:'ambiguous'},409);
  const version=await hash(JSON.stringify(n.sections.map(i=>actual.sections[i].raw)));
  const exact=await reconcileJournal(raw,o.journal,o.input.kind);
  const verified=exact?.state==='verified';
  if(!verified&&action==='check')return response({revision:version,current:n.title});
  if(!verified&&(action!=='resolve'||revision!==version))return response({error:'changed'},409);
  return q.lock(async()=>{
    const latest=await q.s.get('reviews')??{},record=await q.get(id);
    if(latest[id]?.owner!==owner||record?.review?.observed!==o.review.observed)return response({error:'changed'},409);
    delete latest[id];
    record.state=verified?'verified':'conflict';
    record.reason=verified?'recovered-target-present':'review-closed-without-replay';
    record.reviewedAt=record.updatedAt=Date.now();
    await q.s.put({reviews:latest,['op:'+id]:record});
    return response({closed:true,verified});
  });
}

const ACTIVE=new Set(['accepted','dispatching','queued','running']);
const TERMINAL=new Set(['validated','verified','conflict','failed','write_unverified']);
const MIN=60000,MAX_PENDING=50,MAX_PREWRITE_RETRIES=2;
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
// Deleted notices are no longer in the master. Recover the title from the
// saved pre-write sections, including records made before labels were retained.
function deletedTitle(o){
 try{
  const patches=o.journal?.patches;
  if(Array.isArray(patches)&&patches.length&&patches.every(p=>typeof p.before==='string'&&p.before&&p.after==='')){
   const parsed=parseMaster([...patches].sort((a,b)=>a.start-b.start).map(p=>p.before).join('\n\n'));
   if(!parsed.unknown.length&&parsed.notices.length===1&&!parsed.notices[0].issues.length&&parsed.notices[0].sections.length===patches.length)return parsed.notices[0].title;
  }
 }catch{/* fallback to label; never infer another notice */}
 return o.input.label||'タイトル不明';
}
const publicRecord=(o,blocked=false)=>({queueBlocked:!!blocked&&ACTIVE.has(o.state),operationId:o.operationId,kind:o.input.kind,title:o.input.kind==='delete'?deletedTitle(o):o.input.draft?.title??o.input.label??'編集',state:o.state,durablyAccepted:true,createdAt:o.createdAt,updatedAt:o.updatedAt,runId:o.runId??null,dryRun:o.dryRun,reason:o.reason??null,tweetId:o.input.kind==='create'?extractTweetId(o.input.draft.url):o.input.kind==='edit'?extractTweetId(o.input.content?.url):null});
export class NoticeQueue {
  constructor(ctx,env){this.ctx=ctx;this.env=env;this.s=ctx.storage;this.reader=createWikiReader({env,cacheMs:60000});this.recoveryReader=createWikiReader({env,cacheMs:0});this.recoveryFlight=null;this.recoveryAttemptAt=0;}
  lock(fn){return this.ctx.blockConcurrencyWhile(fn);}
  async get(id){return this.s.get('op:'+id);}
  async save(o){o.updatedAt=Date.now();await this.s.put('op:'+o.operationId,o);}
  async wake(ms=1000){const target=Date.now()+ms,current=await this.s.getAlarm();if(current===null||current<=Date.now()||current>target)await this.s.setAlarm(target);}
  async accept(body,owner,rateKey){
    const input=normalizeOperation(body),digest=await hash(JSON.stringify(input));
    return this.lock(async()=>{
      const existing=await this.get(input.operationId);
      if(existing){
        if(existing.owner!==owner)return response({error:'idempotency-conflict'},409);
        if(existing.digest!==digest){
          const {label,...legacy}=input;
          if(input.kind!=='delete'||existing.input.kind!=='delete'||existing.input.label!==undefined||await hash(JSON.stringify(legacy))!==existing.digest)return response({error:'idempotency-conflict'},409);
        }
        if(ACTIVE.has(existing.state))await this.wake();
        return response(publicRecord(existing,await this.s.get('blocked')),202);
      }
      const pending=await this.s.get('pending')??[];
      if(pending.length>=MAX_PENDING)return response({error:'queue-full'},429);
      // A verification hold stops execution, not durable manual acceptance.
      const blocked=await this.s.get('blocked');
      if(!enabled(this.env.SUBMISSIONS_ENABLED)||!this.env.GITHUB_TOKEN||!this.env.SYNC_TOKEN||this.env.SYNC_TOKEN.length<32)return response({error:'submissions-disabled'},503);
      // Anonymous submissions are bounded globally and per network identity per UTC day.
      const day=new Date().toISOString().slice(0,10);
      let quota=await this.s.get('public-quota');
      if(quota?.day!==day)quota={day,total:0,networks:{}};
      if(!/^[a-f0-9]{64}$/.test(rateKey??''))return response({error:'rate-identity-unavailable'},503);
      const count=quota.networks[rateKey]??0;
      if(quota.total>=50||count>=10)return response({error:'daily-limit'},429);
      quota.total++;quota.networks[rateKey]=count+1;
      const record={operationId:input.operationId,input,owner,digest,state:'accepted',createdAt:Date.now(),updatedAt:Date.now(),attempts:0,dryRun:!enabled(this.env.WIKI_WRITE_ENABLED)};
      // Set the persistent alarm before recording acceptance. If the subsequent save fails, no 202.
      await this.wake();
      await this.s.put({['op:'+input.operationId]:record,pending:[...pending,input.operationId],'public-quota':quota});
      return response(publicRecord(record,blocked),202);
    });
  }
  async recoverBlocked(force=false,positiveOnly=false){
    if(this.recoveryFlight)return this.recoveryFlight;
    if(!force&&Date.now()-this.recoveryAttemptAt<60000)return {state:'held',reason:'recovery-cooldown'};
    this.recoveryAttemptAt=Date.now();
    const task=(async()=>{
      const id=await this.s.get('blocked');
      if(!id)return {state:'clear'};
      const o=await this.get(id);
      if(!o||o.state!=='write_unverified'||!o.journal)return {state:'held',reason:'journal-missing'};
      let result;
      try{result=await reconcileJournal((await this.recoveryReader.getMaster()).source,o.journal,o.input.kind);}
      catch{return {state:'held',reason:'recovery-read-failed'};}
      if(!result)return {state:'held',reason:'manual-review-required',kind:o.input.kind,runId:o.runId??null};
      // An unchanged read may still be propagation lag after a lost PUT response.
      // Only positively verified writes can be automatically unblocked.
      if(positiveOnly&&result.state!=='verified')return {state:'held',reason:'not-applied-review-required'};
      return this.lock(async()=>{
        const latest=await this.get(id);
        if(await this.s.get('blocked')!==id||latest?.state!=='write_unverified'||latest.journal?.afterHash!==o.journal.afterHash)return {state:'held',reason:'recovery-state-changed'};
        await this.wake();
        const next={...latest,...result,updatedAt:Date.now()};
        // Atomic storage update; keep journal and receipt, never replay PUT.
        await this.s.put({['op:'+id]:next,blocked:null,'auto-recovery':null});
        return {state:'recovered',result:result.state,reason:result.reason,runId:latest.runId??null};
      });
    })();
    this.recoveryFlight=task;
    try{return await task;}finally{if(this.recoveryFlight===task)this.recoveryFlight=null;}
  }
  // Bounded, read-only recovery: retry only transient Wiki read errors.
  // Persist the attempt budget so a Durable Object restart cannot reset it.
  async autoRecover(){
    const attempt=await this.lock(async()=>{
      const id=await this.s.get('blocked');
      if(!id)return null;
      const previous=await this.s.get('auto-recovery');
      const record=previous?.id===id?previous:{id,attempts:0,nextAt:0,stopped:false};
      if(record.stopped||record.attempts>=3)return null;
      if(record.nextAt>Date.now()){await this.wake(record.nextAt-Date.now());return null;}
      const next={...record,attempts:record.attempts+1,nextAt:Date.now()+MIN};
      // Watchdog also covers an interruption during the read.
      await this.wake(MIN);
      await this.s.put('auto-recovery',next);
      return next;
    });
    if(!attempt)return;
    const result=await this.recoverBlocked(true,true);
    await this.lock(async()=>{
      if(await this.s.get('blocked')!==attempt.id)return;
      const current=await this.s.get('auto-recovery');
      if(current?.id!==attempt.id||current.attempts!==attempt.attempts)return;
      const retry=result.reason==='recovery-read-failed'&&attempt.attempts<3;
      await this.s.put('auto-recovery',{...attempt,stopped:!retry});
      if(retry)await this.wake(Math.max(1000,attempt.nextAt-Date.now()));
    });
  }
  async enqueueDaily(body){
    if(!enabled(this.env.DAILY_WRITE_ENABLED)||!enabled(this.env.WIKI_WRITE_ENABLED)||!enabled(this.env.SUBMISSIONS_ENABLED)||!this.env.GITHUB_TOKEN||!this.env.SYNC_TOKEN)return response({error:'daily-disabled'},503);
    if(!Array.isArray(body.operations)||body.operations.length>20)return response({error:'invalid-batch'},400);
    const inputs=body.operations.map(normalizeOperation);
    if(inputs.some(x=>x.kind==='create'||(x.kind==='edit'&&(Object.keys(x.flags).length!==1||!Object.hasOwn(x.flags,'BOXTOP')||x.content))))return response({error:'invalid-batch'},400);
    return this.lock(async()=>{
      if(await this.s.get('blocked'))return response({error:'queue-blocked'},503);
      const pending=await this.s.get('pending')??[],records={};let added=0;
      for(const input of inputs){
        if(await this.get(input.operationId)||Object.hasOwn(records,'op:'+input.operationId))continue;
        if(pending.length>=MAX_PENDING)break;
        const digest=await hash(JSON.stringify(input));
        records['op:'+input.operationId]={operationId:input.operationId,input,owner:'internal-daily',automatic:true,digest,state:'accepted',createdAt:Date.now(),updatedAt:Date.now(),attempts:0,dryRun:false};
        pending.push(input.operationId);added++;
      }
      if(added){await this.wake();await this.s.put({...records,pending});}
      return response({accepted:added},202);
    });
  }
  async list(owner){const rows=await this.s.list({prefix:'op:'}),blocked=await this.s.get('blocked');return response([...rows.values()].filter(o=>o.owner===owner).sort((a,b)=>b.createdAt-a.createdAt).slice(0,100).map(o=>publicRecord(o,blocked)));}
  async next(){
    return this.lock(async()=>{
      const pending=await this.s.get('pending')??[];
      while(pending.length){
        const o=await this.get(pending[0]);
        if(!o||TERMINAL.has(o.state)){pending.shift();await this.s.put('pending',pending);continue;}
        // A claimed run is never automatically replayed. Block the queue if it may have written.
        if(o.state==='running'){
          if(Date.now()<o.deadline){await this.wake(Math.max(1000,o.deadline-Date.now()));return null;}
          o.state=o.journal?'write_unverified':'failed';o.reason='runner-timeout';
          if(o.journal){o.updatedAt=Date.now();await this.s.put({['op:'+o.operationId]:o,blocked:o.operationId});}
          else await this.save(o);
          continue;
        }
        if(await this.s.get('blocked'))return null;
        if(['dispatching','queued'].includes(o.state)&&Date.now()<o.deadline){await this.wake(Math.max(1000,o.deadline-Date.now()));return null;}
        if(o.attempts>=3){o.state='failed';o.reason='dispatch-not-confirmed';await this.save(o);continue;}
        // Persist a watchdog before network I/O; duplicate dispatches can only claim once.
        await this.wake(2*MIN);
        o.state='dispatching';o.attempts++;o.deadline=Date.now()+2*MIN;await this.save(o);
        return {id:o.operationId,attempt:o.attempts};
      }
      return null;
    });
  }
  async alarm(){
    const item=await this.next();if(!item){await this.autoRecover();return;}
    let ok=false,runId=null;
    try{
      const res=await fetch('https://api.github.com/repos/jigjpwiki/notice-manager/actions/workflows/notice-operation.yml/dispatches',{method:'POST',headers:{Authorization:'Bearer '+this.env.GITHUB_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'jigwiki-notice-manager','Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{operation_id:item.id},return_run_details:true}),redirect:'manual',signal:AbortSignal.timeout(10000)});
      ok=res.ok;
      if(!ok)console.warn('GitHub dispatch rejected',res.status);
      if(res.status===200){const data=await res.json();if(Number.isSafeInteger(data.workflow_run_id))runId=String(data.workflow_run_id);}
    }catch{console.warn('GitHub dispatch network failure');/* watchdog remains; no immediate retry */}
    await this.lock(async()=>{
      const o=await this.get(item.id);
      if(!o||o.state!=='dispatching'||o.attempts!==item.attempt)return;
      if(ok){o.state='queued';o.runId=runId;o.deadline=Date.now()+10*MIN;}
      else{o.reason='dispatch-response-unconfirmed';}
      await this.save(o);await this.wake(Math.max(1000,o.deadline-Date.now()));
    });
  }
  async internal(path,body){
    if(!validId(body.operationId)||typeof body.runId!=='string'||!/^\d{1,24}$/.test(body.runId))return response({error:'invalid-operation'},400);
    return this.lock(async()=>{
      const o=await this.get(body.operationId);
      if(!o)return response({error:'not-found'},404);
      if(path==='/claim'){
        const pending=await this.s.get('pending')??[];
        if(pending[0]!==o.operationId||!['dispatching','queued'].includes(o.state)||await this.s.get('blocked'))return response({claimed:false});
        await this.wake(12*MIN);
        o.state='running';o.runId=body.runId;o.deadline=Date.now()+12*MIN;await this.save(o);
        return response({claimed:true,input:o.input,automatic:o.automatic===true,dryRun:o.dryRun!==false||!enabled(this.env.WIKI_WRITE_ENABLED)||(o.automatic===true&&!enabled(this.env.DAILY_WRITE_ENABLED))});
      }
      if(o.state!=='running'||o.runId!==body.runId)return response({error:'not-claimed'},409);
      if(path==='/prepare'){
        if(o.dryRun!==false||!enabled(this.env.WIKI_WRITE_ENABLED)||(o.automatic===true&&!enabled(this.env.DAILY_WRITE_ENABLED))||o.journal)return response({error:'write-disabled-or-prepared'},409);
        const j=body.journal;
        if(!j||!['beforeHash','afterHash'].every(k=>typeof j[k]==='string'&&/^[0-9a-f]{64}$/.test(j[k]))||!Array.isArray(j.patches)||!j.patches.length||JSON.stringify(j).length>60000)return response({error:'invalid-journal'},400);
        if(overlapsReview(await this.s.get('reviews'),j)){
          o.reviewConflict=true;await this.save(o);
          return response({prepared:false,reason:'target-under-review'});
        }
o.journal=j;await this.save(o);return response({prepared:true});
      }
      if(path==='/finish'){
        if(!TERMINAL.has(body.state)||body.state==='verified'&&!o.journal||body.state==='validated'&&o.journal)return response({error:'invalid-result'},400);
        // executeOperation reports master-changed only before it ever calls PUT.
        // Replan at the head of the durable FIFO with a fresh snapshot. Never
        // replay an uncertain write or a target fingerprint conflict.
        if(body.state==='conflict'&&body.reason==='master-changed'&&(o.preWriteRetries??0)<MAX_PREWRITE_RETRIES){
          o.preWriteRetries=(o.preWriteRetries??0)+1;
          o.state='accepted';o.reason='master-changed-retry';o.attempts=0;
          delete o.journal;delete o.runId;delete o.deadline;
          await this.wake();await this.save(o);
          return response({finished:true,state:o.state,requeued:true});
        }
        // A prepared operation cannot silently become a generic failure.
        o.state=o.journal&&!['verified','conflict'].includes(body.state)?'write_unverified':body.state;
        o.reason=typeof body.reason==='string'&&/^[a-z0-9-]{1,64}$/.test(body.reason)?body.reason:null;
        await this.wake();
        const review=reviewReceipt(o,body);
        if(review){
          const reviews=await this.s.get('reviews')??{};
          reviews[o.operationId]={owner:o.owner,tweet:review.tweet,anchors:review.anchors};
          o.review=review;o.updatedAt=Date.now();
          await this.s.put({reviews,['op:'+o.operationId]:o});
          return response({finished:true,state:o.state});
        }
        if(o.reviewConflict&&!o.journal){o.state='conflict';o.reason='target-under-review';}
if(o.state==='write_unverified'){o.updatedAt=Date.now();await this.s.put({['op:'+o.operationId]:o,blocked:o.operationId});}
        else await this.save(o);
        return response({finished:true,state:o.state});
      }
      return response({error:'not-found'},404);
    });
  }
  async fetch(req){
    try{
      const path=new URL(req.url).pathname,owner=req.headers.get('X-Editor');
      if(path==='/reviews'&&owner)return await reviewRequest(this,req,owner);
      if(path==='/master'&&req.method==='GET'){
        try{return response(await this.reader.getMaster());}catch(e){const error=e instanceof WikiError?e.code:'operation-failed';const diagnostic={error,stage:e instanceof WikiError?e.stage??null:null,upstreamStatus:e instanceof WikiError?e.status??null:null,detail:e instanceof WikiError?e.detail??null:null};console.warn('Wiki read failed',JSON.stringify(diagnostic));return response(diagnostic,error==='not_configured'?503:error==='rate_limited'?429:502);}
      }
      if(!owner&&path.startsWith('/operations'))return response({error:'session-required'},403);
      if(path==='/operations'&&req.method==='GET')return this.list(owner);
      if(path==='/operations'&&req.method==='POST')return this.accept(await req.json(),owner,req.headers.get('X-Rate-Key'));
      if(path.startsWith('/operations/')&&req.method==='GET'){
        const id=path.split('/').at(-1),o=validId(id)?await this.get(id):null;
        return o&&o.owner===owner?response(publicRecord(o,await this.s.get('blocked'))):response({error:'not-found'},404);
      }
      if(path==='/verify-diagnostic'&&req.method==='POST'){
        const {runId}=await req.json();
        if(typeof runId!=='string'||!/^\d{1,24}$/.test(runId))return response({error:'invalid-run'},400);
        const rows=await this.s.list({prefix:'op:'}),matches=[...rows.values()].filter(o=>o.runId===runId&&o.journal);
        if(matches.length!==1)return response({error:'journal-not-found'},404);
        const o=matches[0];
        if(o.input.kind!=='create')return response({kind:o.input.kind,state:o.state});
        const actual=(await this.recoveryReader.getMaster()).source;
        return response({kind:o.input.kind,state:o.state,...await diagnoseCreation(actual,o.journal)});
      }
      if(path==='/config-status'&&req.method==='POST'){
        return response({write:flagStatus(this.env.WIKI_WRITE_ENABLED),submissions:flagStatus(this.env.SUBMISSIONS_ENABLED),daily:flagStatus(this.env.DAILY_WRITE_ENABLED),blocked:!!(await this.s.get('blocked'))});
      }
      if(path==='/recover'&&req.method==='POST'){const result=await this.recoverBlocked(true);return response(result,result.state==='held'?409:200);}
      if(path==='/schedule'&&req.method==='POST')return this.enqueueDaily(await req.json());
      if(['/claim','/prepare','/finish'].includes(path)&&req.method==='POST')return this.internal(path,await req.json());
      return response({error:'not-found'},404);
    }catch{return response({error:'request-failed'},503);}
  }
}
