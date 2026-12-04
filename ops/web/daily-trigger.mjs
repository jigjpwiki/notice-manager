import {enabled} from './flags.mjs';

export const DAILY_CRON='15 15 * * *';
const WORKFLOW_URL='https://api.github.com/repos/jigjpwiki/notice-manager/actions/workflows/daily-notices.yml/dispatches';

// Cloudflare is the primary clock; keep GitHub's native schedule as a fallback.
// Dispatch the existing workflow, not a second implementation of Wiki writes.
export async function dispatchDaily(event,env,{fetchImpl=(...args)=>fetch(...args),log=console.log}={}){
 if(event.cron!==DAILY_CRON)return {state:'ignored'};
 if(!enabled(env.DAILY_WRITE_ENABLED)||!enabled(env.WIKI_WRITE_ENABLED)||!enabled(env.SUBMISSIONS_ENABLED))return {state:'disabled'};
 if(typeof env.GITHUB_TOKEN!=='string'||!env.GITHUB_TOKEN.trim())throw Error('daily-dispatch-token-missing');
 let response;
 try{
  response=await fetchImpl(WORKFLOW_URL,{method:'POST',headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'jigwiki-notice-manager','Content-Type':'application/json'},body:JSON.stringify({ref:'main'}),redirect:'manual',signal:AbortSignal.timeout(10000)});
 }catch{throw Error('daily-dispatch-transport');}
 if(!response.ok)throw Error('daily-dispatch-http-'+response.status);
 const result={state:'dispatched',status:response.status,scheduledAt:new Date(event.scheduledTime).toISOString()};
 log('DAILY_DISPATCH '+JSON.stringify(result));return result;
}
