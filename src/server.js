// Local prototype only. No remote access or write endpoint.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const routes={'/':['apps/web/index.html','text/html; charset=utf-8'],'/app.js':['apps/web/app.js','text/javascript; charset=utf-8'],'/style.css':['apps/web/style.css','text/css; charset=utf-8'],'/src/parser.js':['src/parser.js','text/javascript; charset=utf-8'],'/src/policy.js':['src/policy.js','text/javascript; charset=utf-8'],'/src/templates.js':['src/templates.js','text/javascript; charset=utf-8'],'/demo.wiki':['tests/fixtures/demo.wiki','text/plain; charset=utf-8']};
const server=createServer(async(req,res)=>{
  const route=routes[req.url];
  if(req.method!=='GET'||!route){res.writeHead(404);res.end();return;}
  try{const content=await readFile(new URL(route[0],root));res.writeHead(200,{'Content-Type':route[1],'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});res.end(content);}
  catch{res.writeHead(500);res.end('Local file unavailable');}
});
server.listen(4173,'127.0.0.1',()=>console.log('Notice Manager: http://127.0.0.1:4173'));
