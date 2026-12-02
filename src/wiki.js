// Server-side, read-only WIKIWIKI client. The only POST is authentication.
export const BASE='https://api.wikiwiki.jp/jigjp';
export const MASTER='FrontPage/重要なお知らせ/マスター';
export class WikiError extends Error {
  constructor(code,status,stage,detail){super(code);this.name='WikiError';this.code=code;this.status=status;this.stage=stage;this.detail=detail;}
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const retryAfter=(value,now)=>{
  if(!value)return 30000;
  const ms=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(ms)?Math.max(30000,ms):30000;
};
export function createWikiReader({env=process.env,fetchImpl=(...args)=>globalThis.fetch(...args),clock=Date.now,sleep=delay,intervalMs=1500,cacheMs=30000}={}){
  const base=(env.WIKI_API_BASE_URL||BASE).replace(/\/$/,'');
  const password=env.WIKI_PASSWORD;
  let token=null,inflight=null,cached=null,next=0,retryAt=0;
  async function request(path,options,stage){
    if(clock()<retryAt)throw new WikiError('rate_limited',429);
    const wait=Math.max(0,next-clock());if(wait>0)await sleep(wait);next=clock()+intervalMs;
    let res;
    try{res=await fetchImpl(base+path,{...options,headers:{'User-Agent':'jigwiki-notice-manager/0.1',...options.headers},redirect:'manual',signal:AbortSignal.timeout(15000)});}
    catch(e){const detail=/illegal invocation|incorrect this/i.test(String(e?.message??''))?'runtime-invocation':/redirect/i.test(String(e?.message??''))?'redirect':undefined;throw new WikiError(['TimeoutError','AbortError'].includes(e?.name)?'timeout':'network_error',undefined,stage,detail);}
    // Explicitly refuse every redirect; compatible with Workers and Node.
    // Never forward credentials or reveal Location (which may contain sensitive data).
    if(res.status>=300&&res.status<400){
      let detail='redirect-unknown';
      try{const location=res.headers.get('location');if(location){const target=new URL(location,base+path);detail=target.origin===new URL(base).origin?'redirect-same-origin':target.protocol==='https:'&&target.hostname==='wikiwiki.jp'?'redirect-wikiwiki':'redirect-external';}}catch{}
      throw new WikiError('upstream_redirect',res.status,stage,detail);
    }
    if(!res.ok){
      if(res.status===429){retryAt=Math.max(retryAt,clock()+retryAfter(res.headers.get('retry-after'),clock()));throw new WikiError('rate_limited',429,stage);}
      if([401,403].includes(res.status))throw new WikiError(stage==='auth'?'auth_failed':'access_denied',res.status,stage);
      if(stage==='page'&&res.status===404)throw new WikiError('page_not_found',404,stage);
      throw new WikiError(stage==='auth'?'auth_failed':'upstream_error',res.status,stage);
    }
    try{return await res.json();}catch{throw new WikiError('invalid_response',res.status,stage);}
  }
  async function authenticate(){
    const data=await request('/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})},'auth');
    if(typeof data?.token!=='string'||!data.token)throw new WikiError('invalid_response');
    token=data.token;
  }
  async function readPage(page){
    if(base!==BASE)throw new WikiError('invalid_configuration');
    if(typeof password!=='string'||!password.trim())throw new WikiError('not_configured');
    if(!token)await authenticate();
    const get=()=>request('/page/'+encodeURIComponent(page),{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json','Cache-Control':'no-cache'}},'page');
    let data;
    try{data=await get();}
    catch(e){
      // Expired token: one bounded re-authentication, never retry 403/429.
      if(e.code!=='access_denied'||e.status!==401)throw e;
      token=null;await authenticate();data=await get();
    }
    if(typeof data?.source!=='string'||!data.source.trim()||new TextEncoder().encode(data.source).length>2_000_000)throw new WikiError('invalid_response');
    return {page,source:data.source,fetchedAt:new Date(clock()).toISOString(),cached:false};
  }
  async function read(){const snapshot=await readPage(MASTER);cached={snapshot,at:clock()};return snapshot;}
  return {getPage:readPage,async getMaster(){
    if(inflight)return inflight;
    if(clock()<retryAt)throw new WikiError('rate_limited',429);
    if(cached&&clock()-cached.at<cacheMs)return {...cached.snapshot,cached:true};
    inflight=read().finally(()=>{inflight=null;});
    return inflight;
  }};
}
