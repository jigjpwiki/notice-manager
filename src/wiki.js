// Server-side, read-only WIKIWIKI client. The only POST is authentication.
export const BASE='https://api.wikiwiki.jp/jigjp';
export const MASTER='FrontPage/重要なお知らせ/マスター';
export class WikiError extends Error {
  constructor(code,status){super(code);this.name='WikiError';this.code=code;this.status=status;}
}
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const retryAfter=(value,now)=>{
  if(!value)return 30000;
  const ms=/^\d+$/.test(value)?Number(value)*1000:Date.parse(value)-now;
  return Number.isFinite(ms)?Math.max(30000,ms):30000;
};
export function createWikiReader({env=process.env,fetchImpl=fetch,clock=Date.now,sleep=delay,intervalMs=1500,cacheMs=30000}={}){
  const base=(env.WIKI_API_BASE_URL||BASE).replace(/\/$/,'');
  const password=env.WIKI_PASSWORD;
  let token=null,inflight=null,cached=null,next=0,retryAt=0;
  async function request(path,options,stage){
    if(clock()<retryAt)throw new WikiError('rate_limited',429);
    await sleep(Math.max(0,next-clock()));next=clock()+intervalMs;
    let res;
    try{res=await fetchImpl(base+path,{...options,redirect:'error',signal:AbortSignal.timeout(15000)});}
    catch(e){throw new WikiError(['TimeoutError','AbortError'].includes(e?.name)?'timeout':'network_error');}
    if(!res.ok){
      if(res.status===429){retryAt=Math.max(retryAt,clock()+retryAfter(res.headers.get('retry-after'),clock()));throw new WikiError('rate_limited',429);}
      if([401,403].includes(res.status))throw new WikiError(stage==='auth'?'auth_failed':'access_denied',res.status);
      if(stage==='page'&&res.status===404)throw new WikiError('page_not_found',404);
      throw new WikiError(stage==='auth'?'auth_failed':'upstream_error',res.status);
    }
    try{return await res.json();}catch{throw new WikiError('invalid_response');}
  }
  async function authenticate(){
    const data=await request('/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password})},'auth');
    if(typeof data?.token!=='string'||!data.token)throw new WikiError('invalid_response');
    token=data.token;
  }
  async function read(){
    if(base!==BASE)throw new WikiError('invalid_configuration');
    if(typeof password!=='string'||!password.trim())throw new WikiError('not_configured');
    if(!token)await authenticate();
    const get=()=>request('/page/'+encodeURIComponent(MASTER),{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'}},'page');
    let data;
    try{data=await get();}
    catch(e){
      // Expired token: one bounded re-authentication, never retry 403/429.
      if(e.code!=='access_denied'||e.status!==401)throw e;
      token=null;await authenticate();data=await get();
    }
    if(typeof data?.source!=='string'||!data.source.trim()||new TextEncoder().encode(data.source).length>2_000_000)throw new WikiError('invalid_response');
    const snapshot={page:MASTER,source:data.source,fetchedAt:new Date(clock()).toISOString()};
    cached={snapshot,at:clock()};
    return {...snapshot,cached:false};
  }
  return {async getMaster(){
    if(inflight)return inflight;
    if(clock()<retryAt)throw new WikiError('rate_limited',429);
    if(cached&&clock()-cached.at<cacheMs)return {...cached.snapshot,cached:true};
    inflight=read().finally(()=>{inflight=null;});
    return inflight;
  }};
}
