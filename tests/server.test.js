import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
test('local prototype serves allowlisted static files and rejects write requests',async t=>{
  const child=spawn(process.execPath,['src/server.js'],{stdio:['ignore','pipe','pipe']});
  t.after(()=>{child.kill();});
  await Promise.race([once(child.stdout,'data'),once(child,'exit').then(()=>{throw Error('server exited before readiness');}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('server startup timeout')),5000);timer.unref();})]);
  const origin='http://127.0.0.1:4173';
  for(const path of ['/','/app.js','/style.css','/src/parser.js','/src/policy.js','/src/templates.js','/demo.wiki']){
    const res=await fetch(origin+path);assert.equal(res.status,200,path);assert.ok(res.headers.get('content-security-policy'));assert.ok((await res.text()).length);
  }
  assert.equal((await fetch(origin+'/api/publish',{method:'POST',body:'test'})).status,404);
  assert.equal((await fetch(origin+'/package.json')).status,404);
});
