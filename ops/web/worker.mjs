import {dispatchDaily} from './daily-trigger.mjs';
import {enabled,flagStatus} from './flags.mjs';
import {syncAuthorized} from './auth.mjs';
import {NoticeQueue} from './queue.mjs';
import {normalizeOperation} from '../../src/operation.js';
import {anonymousSession,newSession,sessionCookie,sessionOwner,rateIdentity,submissionsAvailable,checkTurnstile} from './public-guard.mjs';
export {NoticeQueue};
const HOST='jigwiki-notice-manager.jigjpwiki.workers.dev';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; style-src 'self'; connect-src 'self' https://challenges.cloudflare.com; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{...headers,...extra}});
export default {async scheduled(event,env){await dispatchDaily(event,env);},async fetch(req,env){
  try{
    const url=new URL(req.url),path=url.pathname;
    if(url.hostname!==HOST)return json({error:'not-found'},404);
    const stub=env.QUEUE.get(env.QUEUE.idFromName('notice-writer'));
    if(path.startsWith('/internal/')){
      if(req.method!=='POST'||!await syncAuthorized(req,env))return json({error:'unauthorized'},401);
      const name=path.slice('/internal'.length);
      if(!['/claim','/prepare','/finish','/schedule','/recover','/config-status','/verify-diagnostic'].includes(name))return json({error:'not-found'},404);
      const body=await req.text();if(body.length>100000)return json({error:'too-large'},413);
      if(name==='/config-status'){
        const r=await stub.fetch('https://queue/config-status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
        if(!r.ok)return json({error:'queue-status-unavailable'},503);
        return json({worker:{write:flagStatus(env.WIKI_WRITE_ENABLED),submissions:flagStatus(env.SUBMISSIONS_ENABLED),daily:flagStatus(env.DAILY_WRITE_ENABLED)},queue:await r.json()});
      }
      return stub.fetch('https://queue'+name,{method:'POST',headers:{'Content-Type':'application/json'},body});
    }
    if(req.method==='POST'&&req.headers.get('Origin')!==url.origin)return json({error:'forbidden'},403);
    if(path==='/api/capabilities'&&req.method==='GET'){
      const session=anonymousSession(req),available=submissionsAvailable(env);
      return json({submissions:available,dryRun:!enabled(env.WIKI_WRITE_ENABLED),siteKey:available?env.TURNSTILE_SITE_KEY:null},200,session?{}:{'Set-Cookie':sessionCookie(newSession())});
    }
    if(path==='/api/wiki/master'&&req.method==='GET')return stub.fetch('https://queue/master');
    if(path==='/api/operations'&&req.method==='POST'){
      if(!submissionsAvailable(env))return json({error:'submissions-disabled'},503);
      const session=anonymousSession(req);if(!session)return json({error:'session-required'},403);
      if(!req.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid-content-type'},415);
      const text=await req.text();if(text.length>24000)return json({error:'too-large'},413);
      let input,body;try{body=JSON.parse(text);input=normalizeOperation(body);}catch{return json({error:'invalid-operation'},400);}
      const ip=req.headers.get('CF-Connecting-IP');
      if(!ip)return json({error:'request-unavailable'},503);
      const owner=await sessionOwner(session),rateKey=await rateIdentity(ip,env.SYNC_TOKEN);
      const check=await checkTurnstile({token:body.challengeToken,secret:env.TURNSTILE_SECRET_KEY,hostname:HOST,ip});
      if(!check.ok){console.warn('Turnstile verification failed',check.reason);return json({error:'bot-check-failed',detail:check.reason},400);}
      return stub.fetch('https://queue/operations',{method:'POST',headers:{'X-Editor':owner,'X-Rate-Key':rateKey,'Content-Type':'application/json'},body:JSON.stringify(input)});
    }
    if((path==='/api/operations'||path.startsWith('/api/operations/'))&&req.method==='GET'){
      const session=anonymousSession(req);
      if(!session)return path==='/api/operations'?json([]):json({error:'not-found'},404);
      return stub.fetch('https://queue'+path.slice(4),{headers:{'X-Editor':await sessionOwner(session)}});
    }
    if(req.method!=='GET'||path.startsWith('/api/'))return json({error:'not-found'},404);
    const res=await env.ASSETS.fetch(req);
    const h=new Headers(res.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);
    return new Response(res.body,{status:res.status,headers:h});
  }catch{return json({error:'operation-failed'},502);}
}};
