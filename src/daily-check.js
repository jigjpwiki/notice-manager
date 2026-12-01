import {createWikiReader,WikiError} from './wiki.js';
import {parseMaster} from './parser.js';
import {auditMaster} from './audit.js';
import {dailyPlan} from './daily-plan.js';
try{
 const reader=createWikiReader({cacheMs:0}),snapshot=await reader.getMaster(),report=auditMaster(parseMaster(snapshot.source));
 const {entries,...summary}=report;
 const plan=await dailyPlan(snapshot.source,{reader});
 const enabled=process.env.DAILY_WRITE_ENABLED==='true'&&process.env.WIKI_WRITE_ENABLED==='true';
 console.log(JSON.stringify({...summary,fetchedAt:snapshot.fetchedAt,eligible:plan.counts,mode:enabled?'queue':'read-only'}));
 if(!report.notices)throw Error('empty-master');
 if(enabled&&plan.operations.length){
  const origin=process.env.NOTICE_MANAGER_URL,token=process.env.NOTICE_SYNC_TOKEN;
  if(origin!=='https://jigwiki-notice-manager.jigjpwiki.workers.dev'||typeof token!=='string'||token.length<32)throw Error('invalid-config');
  const res=await fetch(origin+'/internal/schedule',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({operations:plan.operations}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('daily-queue-rejected');
  const result=await res.json();console.log(JSON.stringify({queued:result.accepted}));
 }
}catch(e){console.error(JSON.stringify({mode:'daily',error:e instanceof WikiError?e.code:['empty-master','invalid-config','daily-queue-rejected'].includes(e.message)?e.message:'operation_failed'}));process.exitCode=1;}
