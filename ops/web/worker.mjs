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
    if(path==='/reviews.js'&&req.method==='GET')return new Response(`(async function noticeReviews(){
  const root=document.createElement('section');
  const host=document.querySelector('main');
  if(!host)return;
  const el=(tag,text)=>{const e=document.createElement(tag);e.textContent=text;return e};
  const api=async data=>{
    const r=await fetch('/api/reviews',data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
    if(!r.ok)throw Error('check');
    return r.json();
  };
  host.querySelector('.intro')?.after(root);
  root.setAttribute('aria-live','polite');
  async function load(){
    try{
      const {blocked,items}=await api();
      const status=el('small',blocked?'全体停止中。管理者による確認が必要です。':'受付キュー稼働中');
      root.replaceChildren(status);
      if(!items.length)return;
      const box=el('details',''),heading=el('summary','このブラウザの要確認 '+items.length+'件');
      box.append(heading);root.append(box);
      for(const {id,from,to} of items){
        const panel=el('article',''),check=el('button','再照合'),result=el('p','');
        panel.append(el('p','登録予定　'+from),el('p','書き込み後　'+to),check,result);
        box.append(panel);
        check.onclick=async()=>{
          check.disabled=true;
          try{
            const data=await api({id,action:'check'});
            if(data.closed)return load();
            const close=el('button','現在の掲載内容を確認して終了');
            result.replaceChildren(el('p','現在のWiki　'+data.current),close);
            close.onclick=async()=>{
              if(!confirm('Wikiは変更せず、競合として確認を終了します。再投稿は行いません。'))return;
              close.disabled=true;
              try{await api({id,action:'resolve',revision:data.revision});await load()}
              catch{result.textContent='状態が変わりました。再照合してください。'}
            };
          }catch{result.textContent='対象を確認できませんでした。保留を維持しています。'}
          finally{check.disabled=false}
        };
      }
    }catch{root.replaceChildren(el('small','受付状況を確認できませんでした。'))}
  }
  document.getElementById('historyTab')?.addEventListener('click',load);
  document.getElementById('refreshWiki')?.addEventListener('click',load);
  await load();
  setInterval(()=>{if(!document.hidden&&!root.querySelector("details[open]"))load()},60000);
})()`, {headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
    if(path==='/api/reviews'&&['GET','POST'].includes(req.method)){
      const session=anonymousSession(req);
      if(req.method==='POST'&&(!session||req.headers.get('Origin')!==url.origin||req.headers.get('Content-Type')!=='application/json'))return json({error:'forbidden'},403);
      const payload=req.method==='POST'?await req.text():undefined;
      if(payload?.length>512)return json({error:'too-large'},413);
      return stub.fetch('https://queue/reviews',{method:req.method,headers:{'X-Editor':session?await sessionOwner(session):'no-session'},body:payload});
    }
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
    if(res.ok&&h.get('content-type')?.includes('text/html')&&typeof HTMLRewriter!=='undefined'){
      h.delete('content-length');h.delete('etag');
      return new HTMLRewriter().on('body',{element(e){e.append('<script type="module" src="/reviews.js"></script>',{html:true});}}).transform(new Response(res.body,{status:res.status,headers:h}));
    }
return new Response(res.body,{status:res.status,headers:h});
  }catch{return json({error:'operation-failed'},502);}
}};
