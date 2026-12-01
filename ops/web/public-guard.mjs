import {hash} from '../../src/operation.js';
const COOKIE='__Host-notice-session';
const valid=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function anonymousSession(request){
  const value=(request.headers.get('Cookie')??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  return valid(value)?value:null;
}
export function newSession(){
  return [...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export function sessionCookie(value){
  if(!valid(value))throw Error('invalid-session');
  return COOKIE+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=15552000';
}
export async function sessionOwner(value){if(!valid(value))throw Error('invalid-session');return 'anonymous:'+await hash('notice-session:'+value);}
export async function rateIdentity(ip,secret,now=Date.now()){
  if(typeof ip!=='string'||!ip||ip.length>64||typeof secret!=='string'||secret.length<32)throw Error('rate-identity-unavailable');
  return hash('notice-rate:'+new Date(now).toISOString().slice(0,10)+':'+secret+':'+ip);
}
export function submissionsAvailable(env){return env.SUBMISSIONS_ENABLED==='true'&&!!env.WIKI_PASSWORD&&!!env.GITHUB_TOKEN&&typeof env.SYNC_TOKEN==='string'&&env.SYNC_TOKEN.length>=32&&!!env.TURNSTILE_SITE_KEY&&!!env.TURNSTILE_SECRET_KEY;}
export async function verifyTurnstile({token,secret,hostname,ip,fetchImpl=(...args)=>globalThis.fetch(...args)}){
  if(typeof token!=='string'||!token||token.length>2048||typeof secret!=='string'||!secret)return false;
  try{
    const body=new URLSearchParams({secret,response:token});if(ip)body.set('remoteip',ip);
    const res=await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(10000)});
    if(!res.ok)return false;
    const data=await res.json();
    return data.success===true&&data.hostname===hostname&&data.action==='notice_submit';
  }catch{return false;}
}
