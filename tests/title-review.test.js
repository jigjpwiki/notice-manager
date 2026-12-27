import test from 'node:test';
import assert from 'node:assert/strict';
import {generateNotice} from '../src/templates.js';
import {executeOperation} from '../src/execute-operation.js';
import {NoticeQueue} from '../ops/web/queue.mjs';
const draft={box:'PD',type:'GOODSLIMIT',front:true,boxTop:true,title:'予定タイトル',url:'https://x.com/example/status/1234567890123456789',announcedAt:'2026-12-20',saleEndAt:'2027-01-15 23:59:59'};
const input={kind:'create',draft,operationId:crypto.randomUUID()};
async function run(change=x=>x){
  let raw=generateNotice({...draft,title:'別の告知',url:'https://x.com/example/status/9999999999999999999'}),journal,writes=0;
  const wiki={getMaster:async()=>({source:raw}),put:async text=>{
    let i=0;writes++;
    raw=change(text.replaceAll('予定タイトル','掲載タイトル').replace(/^(\*.*)$/gm,line=>line+' [#anchor'+(++i)+']'));
  }};
  const result=await executeOperation({input,wiki,dryRun:false,sleep:async()=>{},prepare:async j=>{journal=j}});
  assert.equal(writes,1);
  return {result,journal,raw};
}
test('only repeated title differences are eligible for review',async()=>{
  const {result}=await run();
  assert.equal(result.reason,'title-review');
  assert.equal(result.review.from,'予定タイトル');
  assert.equal(result.review.to,'掲載タイトル');
  for(const change of [s=>s.replace('別の告知','変更'),s=>s.replace('掲載タイトル','別'),s=>s.replace('1234567890123456789','999'),s=>s.replaceAll('2027-01-15','2027-01-16'),s=>s.replace('anchor4','anchor3')]){
    assert.equal((await run(change)).result.reason,'verification-required');
  }
});
test('isolate one operation, guard related writes and require owner plus fresh revision',async()=>{
  const {result,journal,raw}=await run();
  const data=new Map(),storage={get:async k=>structuredClone(data.get(k)),put:async(k,v)=>{
    for(const [key,val] of typeof k==='string'?[[k,v]]:Object.entries(k))data.set(key,structuredClone(val));
  },getAlarm:async()=>null,setAlarm:async()=>{}};
  const q=new NoticeQueue({storage,blockConcurrencyWhile:f=>f()},{WIKI_WRITE_ENABLED:'true'});
  q.recoveryReader={getMaster:async()=>({source:raw})};
  const id=input.operationId,next=crypto.randomUUID();
  const record={input,operationId:id,owner:'alice',runId:'1',state:'running',journal,dryRun:false};
  await storage.put({['op:'+id]:record,['op:'+next]:{...record,operationId:next,state:'accepted',attempts:0,journal:null},pending:[id,next]});
  await q.internal('/finish',{operationId:id,runId:'1',...result});
  assert.ok(!data.get('blocked'));
  assert.equal((await q.next()).id,next);
  await q.internal('/claim',{operationId:next,runId:'2'});
  const prepare=async j=>(await q.internal('/prepare',{operationId:next,runId:'2',journal:j})).json();
  assert.equal((await prepare(journal)).prepared,false);
  const other={...journal,patches:[{before:'',after:'unrelated'}]};
  await storage.put('op:'+next,{...record,operationId:next,runId:'2',journal:null});
  assert.equal((await prepare(other)).prepared,true);
  const check=(owner,body)=>q.fetch(new Request('https://queue/reviews',{method:body?'POST':'GET',headers:{'X-Editor':owner},body:body&&JSON.stringify({id,...body})}));
  assert.equal((await (await check('bob')).json()).items.length,0);
  assert.equal((await check('bob',{action:'check'})).status,404);
  const {revision}=await (await check('alice',{action:'check'})).json();
  assert.ok(revision);
  assert.equal((await check('alice',{action:'resolve',revision:'old'})).status,409);
  assert.equal((await (await check('alice',{action:'resolve',revision})).json()).closed,true);
  assert.equal((await q.get(id)).state,'conflict');
  assert.equal((await (await check('alice')).json()).items.length,0);
});

test('no isolation after an unconfirmed PUT or changing readback',async()=>{
  const before=generateNotice({...draft,title:'別の告知',url:'https://x.com/example/status/9999999999999999999'});
  for(const lost of [true,false]){
    let after,reads=0,writes=0;
    const wiki={put:async v=>{let i=0;writes++;after=v.replace(/^(\*.*)$/gm,s=>s+' [#a'+(++i)+']');if(lost)throw Error('lost')},
      getMaster:async()=>({source:after?after.replaceAll('予定タイトル',lost?'掲載':'掲載'+(++reads)):before})};
    const r=await executeOperation({wiki,input,dryRun:false,sleep:async()=>{},prepare:async()=>{}});
    assert.equal(r.reason,'verification-required');assert.equal(writes,1);
  }
});
