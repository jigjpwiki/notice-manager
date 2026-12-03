import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {BASE,createWikiReader} from './wiki.js';
import {FRONT_PAGE,planFrontCategories} from './front-categories.js';
const sha=s=>createHash('sha256').update(s).digest('hex');
const normalized=s=>s.replace(/\r\n/g,'\n').replace(/\n+$/,'');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// A fixed derived page, not an arbitrary page-writing endpoint.
async function frontWriter(env){
 if(env.WIKI_WRITE_ENABLED!=='true'||(env.WIKI_API_BASE_URL||BASE).replace(/\/$/,'')!==BASE||!env.WIKI_PASSWORD)throw Error('front-write-disabled');
 const request=(url,opts)=>fetch(url,{...opts,redirect:'manual',signal:AbortSignal.timeout(15000)});
 const res=await request(BASE+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:env.WIKI_PASSWORD})});
 if(!res.ok)throw Error('front-auth-failed');
 const {token}=await res.json();if(typeof token!=='string'||!token)throw Error('front-auth-invalid');
 return async source=>{
  await sleep(1500);
  const r=await request(BASE+'/page/'+encodeURIComponent(FRONT_PAGE),{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({source})});
  if(!r.ok)throw Error('front-put-failed');
 };
}
export async function syncFrontCategories({env=process.env,reader=createWikiReader({env,cacheMs:0}),makeWriter=()=>frontWriter(env),wait=sleep,log=console.log}={}){
 if(env.WIKI_WRITE_ENABLED!=='true')return {state:'disabled'};
 const master=(await reader.getMaster()).source,front=(await reader.getPage(FRONT_PAGE)).source;
 const plan=planFrontCategories(front,master);
 log('FRONT_PLAN '+JSON.stringify({counts:plan.counts,held:plan.held,changes:plan.changes}));
 if(front===plan.after)return {state:'no-change',...plan.counts};
 const put=await makeWriter();
 // Protect both the derived inputs and the human-edited target.
 if((await reader.getMaster()).source!==master||(await reader.getPage(FRONT_PAGE)).source!==front)throw Error('front-concurrent-change');
 log('FRONT_PREPARE '+JSON.stringify({beforeHash:sha(front),afterHash:sha(plan.after),masterHash:sha(master),changes:plan.changes}));
 try{await put(plan.after);}catch{log('FRONT_PUT_RESULT uncertain');}
 // Never replay PUT, even if the transport response was lost.
 for(const ms of [1500,2500,5000]){
  await wait(ms);
  let actual;
  try{actual=(await reader.getPage(FRONT_PAGE)).source;}catch(e){if(e?.code==='rate_limited')break;continue;}
  if(normalized(actual)===normalized(plan.after)){
   log('FRONT_VERIFIED '+JSON.stringify({hash:sha(actual),changes:plan.changes}));
   return {state:'verified',changes:plan.changes};
  }
 }
 throw Error('front-verification-required');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log('FRONT_RESULT '+JSON.stringify(await syncFrontCategories()));}
 catch(e){console.error('FRONT_SYNC_FAILED '+(e?.code??e?.message??'unknown'));process.exitCode=1;}
}
