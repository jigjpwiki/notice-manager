// Local prototype: loopback only; read-only master API; no write endpoint.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createWikiReader,WikiError} from './wiki.js';
const root=new URL('../',import.meta.url);
const routes={'/terms.html':['apps/web/terms.html','text/html; charset=utf-8'],'/privacy.html':['apps/web/privacy.html','text/html; charset=utf-8'],'/src/content-edit.js':['src/content-edit.js','text/javascript; charset=utf-8'],'/src/notice-schedule.js':['src/notice-schedule.js','text/javascript; charset=utf-8'],'/src/person-names.js':['src/person-names.js','text/javascript; charset=utf-8'],'/src/display-text.js':['src/display-text.js','text/javascript; charset=utf-8'],'/src/operation.js':['src/operation.js','text/javascript; charset=utf-8'],'/src/submission-status.js':['src/submission-status.js','text/javascript; charset=utf-8'],'/src/audit.js':['src/audit.js','text/javascript; charset=utf-8'],'/src/edit-preview.js':['src/edit-preview.js','text/javascript; charset=utf-8'],'/':['apps/web/index.html','text/html; charset=utf-8'],'/app.js':['apps/web/app.js','text/javascript; charset=utf-8'],'/style.css':['apps/web/style.css','text/css; charset=utf-8'],'/src/parser.js':['src/parser.js','text/javascript; charset=utf-8'],'/src/policy.js':['src/policy.js','text/javascript; charset=utf-8'],'/src/templates.js':['src/templates.js','text/javascript; charset=utf-8']};
const wiki=createWikiReader();
const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
const json=(res,status,data)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
const server=createServer(async(req,res)=>{
  // Reject DNS rebinding and cross-site requests to the local authenticated proxy.
  if(!['127.0.0.1:4173','localhost:4173'].includes(req.headers.host)||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&!['http://127.0.0.1:4173','http://localhost:4173'].includes(req.headers.origin))){json(res,403,{error:'forbidden'});return;}
  if(req.method==='GET'&&req.url==='/api/capabilities'){json(res,200,{submissions:false,dryRun:true});return;}
  if(req.method==='GET'&&req.url==='/api/wiki/master'){
    try{json(res,200,await wiki.getMaster());}
    catch(e){const code=e instanceof WikiError?e.code:'operation_failed';json(res,code==='not_configured'||code==='invalid_configuration'?503:code==='rate_limited'?429:502,{error:code});}
    return;
  }
  const route=routes[req.url];
  if(req.method!=='GET'||!route){res.writeHead(404,headers);res.end();return;}
  try{const content=await readFile(new URL(route[0],root));res.writeHead(200,{...headers,'Content-Type':route[1]});res.end(content);}
  catch{res.writeHead(500,headers);res.end('Local file unavailable');}
});
server.listen(4173,'127.0.0.1',()=>console.log('Notice Manager: http://127.0.0.1:4173'));
