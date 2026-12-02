// Only the action runner uses this; the web Worker has no PUT capability.
import {BASE,MASTER,createWikiReader,WikiError} from './wiki.js';
export function createWikiWriter({env=process.env,fetchImpl=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  const reader=createWikiReader({env,fetchImpl,sleep,cacheMs:0});
  return {getMaster:()=>reader.getMaster(),async put(source){
    if(env.WIKI_WRITE_ENABLED!=='true'||(env.WIKI_API_BASE_URL||BASE).replace(/\/$/,'')!==BASE||!env.WIKI_PASSWORD)throw new WikiError('write-disabled');
    const request=(url,opts)=>fetchImpl(url,{...opts,redirect:'manual',signal:AbortSignal.timeout(15000)});
    await sleep(1500);
    const auth=await request(BASE+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:env.WIKI_PASSWORD})});
    if(!auth.ok)throw new WikiError('auth-failed',auth.status,'auth');
    const data=await auth.json();if(typeof data?.token!=='string'||!data.token)throw new WikiError('invalid-token');
    await sleep(1500);
    const res=await request(BASE+'/page/'+encodeURIComponent(MASTER),{method:'PUT',headers:{Authorization:'Bearer '+data.token,'Content-Type':'application/json'},body:JSON.stringify({source})});
    if(!res.ok)throw new WikiError(res.status===429?'rate_limited':'put-failed',res.status,'write');
  }};
}
