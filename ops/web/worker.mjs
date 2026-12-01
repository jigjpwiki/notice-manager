import {editorIdentity,syncAuthorized,AuthError} from './auth.mjs';
import {NoticeQueue} from './queue.mjs';
import {createWikiReader,WikiError} from '../../src/wiki.js';
import {normalizeOperation} from '../../src/operation.js';
export {NoticeQueue};
let reader;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"};
const json=(data,status=200)=>Response.json(data,{status,headers});
export default {async fetch(req,env){
  try{
    const url=new URL(req.url),path=url.pathname,stub=env.QUEUE.get(env.QUEUE.idFromName('notice-writer'));
    if(path.startsWith('/internal/')){
      if(req.method!=='POST'||!await syncAuthorized(req,env))return json({error:'unauthorized'},401);
      const name=path.slice('/internal'.length);
      if(!['/claim','/prepare','/finish'].includes(name))return json({error:'not-found'},404);
      const body=await req.text();if(body.length>100000)return json({error:'too-large'},413);
      return stub.fetch('https://queue'+name,{method:'POST',headers:{'Content-Type':'application/json'},body});
    }
    const editor=await editorIdentity(req,env);
    if(req.method==='POST'&&req.headers.get('Origin')!==url.origin)return json({error:'forbidden'},403);
    if(path==='/api/capabilities'&&req.method==='GET')return json({submissions:env.SUBMISSIONS_ENABLED==='true'&&!!env.GITHUB_TOKEN&&typeof env.SYNC_TOKEN==='string'&&env.SYNC_TOKEN.length>=32,dryRun:env.WIKI_WRITE_ENABLED!=='true'});
    if(path==='/api/wiki/master'&&req.method==='GET'){
      reader??=createWikiReader({env});return json(await reader.getMaster());
    }
    if(path==='/api/operations'&&req.method==='POST'){
      if(!req.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'invalid-content-type'},415);
      const text=await req.text();if(text.length>24000)return json({error:'too-large'},413);
      let input;try{input=normalizeOperation(JSON.parse(text));}catch{return json({error:'invalid-operation'},400);}
      return stub.fetch('https://queue/operations',{method:'POST',headers:{'X-Editor':editor,'Content-Type':'application/json'},body:JSON.stringify(input)});
    }
    if((path==='/api/operations'||path.startsWith('/api/operations/'))&&req.method==='GET')return stub.fetch('https://queue'+path.slice(4),{headers:{'X-Editor':editor}});
    if(req.method!=='GET'||path.startsWith('/api/'))return json({error:'not-found'},404);
    const res=await env.ASSETS.fetch(req);
    const h=new Headers(res.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);
    return new Response(res.body,{status:res.status,headers:h});
  }catch(e){return json({error:e instanceof AuthError||e instanceof WikiError?e.code:'operation-failed'},e instanceof AuthError?e.status:502);}
}};
