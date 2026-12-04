import test from 'node:test';
import assert from 'node:assert/strict';
import {DAILY_CRON,dispatchDaily} from '../ops/web/daily-trigger.mjs';
const event={cron:DAILY_CRON,scheduledTime:Date.parse('2026-12-05T15:15:00Z')};
const env={WIKI_WRITE_ENABLED:'true',DAILY_WRITE_ENABLED:'true',SUBMISSIONS_ENABLED:'true',GITHUB_TOKEN:'fake'};
test('Cloudflare daily trigger uses only the existing daily workflow and main branch',async()=>{
 let calls=0;
 const result=await dispatchDaily(event,env,{log:()=>{},fetchImpl:async(url,opts)=>{
  calls++;assert.equal(url,'https://api.github.com/repos/jigjpwiki/notice-manager/actions/workflows/daily-notices.yml/dispatches');
  assert.equal(opts.method,'POST');assert.equal(opts.redirect,'manual');assert.deepEqual(JSON.parse(opts.body),{ref:'main'});return {ok:true,status:204};
 }});
 assert.equal(calls,1);assert.equal(result.state,'dispatched');assert.equal(result.scheduledAt,'2026-12-05T15:15:00.000Z');
});
test('daily trigger is disabled unless all write and submission gates are enabled',async()=>{
 const opts={fetchImpl:async()=>assert.fail('unexpected dispatch')};
 for(const key of ['DAILY_WRITE_ENABLED','WIKI_WRITE_ENABLED','SUBMISSIONS_ENABLED']){
  assert.equal((await dispatchDaily(event,{...env,[key]:'false'},opts)).state,'disabled');
 }
 assert.equal((await dispatchDaily({...event,cron:'0 0 * * *'},env,opts)).state,'ignored');
 await assert.rejects(dispatchDaily(event,{...env,GITHUB_TOKEN:undefined},opts),/daily-dispatch-token-missing/);
});
test('failed or uncertain dispatch never repeats request or leaks upstream response',async()=>{
 let calls=0;
 await assert.rejects(dispatchDaily(event,env,{fetchImpl:async()=>{calls++;return {ok:false,status:403};}}),/daily-dispatch-http-403/);
 assert.equal(calls,1);
 await assert.rejects(dispatchDaily(event,env,{fetchImpl:async()=>{calls++;throw Error('sensitive');}}),/^Error: daily-dispatch-transport$/);
 assert.equal(calls,2);
});
