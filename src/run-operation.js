import {confirmDaily} from './daily-plan.js';
import {createWikiReader} from './wiki.js';
import {validId} from './operation.js';
import {createWikiWriter} from './wiki-writer.js';
import {executeOperation} from './execute-operation.js';
import {syncFrontCategories} from './sync-front-categories.js';
const operationId=process.env.OPERATION_ID,runId=process.env.GITHUB_RUN_ID;
const origin=process.env.NOTICE_MANAGER_URL,token=process.env.NOTICE_SYNC_TOKEN;
function validOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value&&!u.username&&!u.password&&u.hostname.endsWith('.workers.dev');}catch{return false;}}
async function call(path,payload={}){
  const res=await fetch(origin+'/internal/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({operationId,runId,...payload}),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!res.ok)throw Error('internal-api-failed');return res.json();
}
try{
  if(!validId(operationId)||!/^\d+$/.test(runId??'')||!validOrigin(origin)||typeof token!=='string'||token.length<32)throw Error('invalid-configuration');
  const claim=await call('claim');
  if(!claim.claimed)console.log(JSON.stringify({claimed:false}));
  else{
    const wiki=createWikiWriter(),automatic=claim.automatic===true;
    const reader=createWikiReader({cacheMs:0});
    let allowed=true;
    if(automatic){try{allowed=await confirmDaily((await wiki.getMaster()).source,claim.input,reader);}catch{allowed=false;}}
    const result=!allowed?{state:'conflict',reason:'daily-rule-changed'}:await executeOperation({input:claim.input,wiki,dryRun:claim.dryRun!==false||process.env.WIKI_WRITE_ENABLED!=='true'||(automatic&&process.env.DAILY_WRITE_ENABLED!=='true'),diagnostic:entry=>console.log(JSON.stringify(entry)),prepare:async journal=>{if(!(await call('prepare',{journal})).prepared)throw Error('prepare-failed');}});
    const finished=await call('finish',result);
    console.log(JSON.stringify({claimed:true,state:finished.state,reason:result.reason}));
    if(!['validated','verified'].includes(finished.state)&&!(finished.state==='accepted'&&finished.requeued===true))process.exitCode=1;
    // The master operation is already verified; a derived-page failure must not
    // rewrite its receipt or block the master queue. Daily sync repairs it later.
    if(finished.state==='verified'){
      try{console.log('FRONT_RESULT '+JSON.stringify(await syncFrontCategories()));}
      catch(e){console.warn('FRONT_SYNC_FAILED '+(e?.code??e?.message??'unknown'));}
    }
  }
}catch{console.error('Operation processing failed; inspect authenticated queue history.');process.exitCode=1;}
