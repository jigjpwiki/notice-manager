import test from 'node:test';
import assert from 'node:assert/strict';
import {createWikiReader,BASE,MASTER} from '../src/wiki.js';
const source='*お知らせ';
const env={WIKI_PASSWORD:'test-not-real-secret'};
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers});
function harness(handler,override={}){
  const calls=[];let now=100000;
  const wiki=createWikiReader({env,clock:()=>now,sleep:async ms=>{now+=ms;},fetchImpl:async(url,opts)=>{calls.push({url,opts});return handler(url,opts,calls.length);},...override});
  return {wiki,calls,advance:ms=>{now+=ms;}};
}
const ok=(url)=>url.endsWith('/auth')?json({token:'fake-token'}):json({source});
test('fixed auth and master GET, single flight and cache, no write method',async()=>{
  const {wiki,calls,advance}=harness(ok);
  const [a,b]=await Promise.all([wiki.getMaster(),wiki.getMaster()]);
  assert.equal(a.source,source);assert.deepEqual(a,b);assert.equal(calls.length,2);
  assert.equal(calls[0].url,BASE+'/auth');assert.equal(calls[0].opts.method,'POST');assert.equal(calls[1].url,BASE+'/page/'+encodeURIComponent(MASTER));assert.equal(calls[1].opts.method,'GET');assert.equal(calls[1].opts.headers.Authorization,'Bearer fake-token');assert.equal(calls[1].opts.redirect,'manual');
  assert.equal((await wiki.getMaster()).cached,true);advance(31000);assert.equal((await wiki.getMaster()).cached,false);assert.equal(calls.length,3);assert.equal(wiki.put,undefined);
});
test('missing secret and wrong host fail before network',async()=>{
  for(const [e,code] of [[{},'not_configured'],[{...env,WIKI_API_BASE_URL:'https://evil.invalid'},'invalid_configuration']]){
    const {wiki,calls}=harness(ok,{env:e});await assert.rejects(wiki.getMaster(),{code});assert.equal(calls.length,0);
  }
});
test('reauthenticate once on expired token, no raw upstream errors',async()=>{
  const {wiki,calls}=harness((url,opts,n)=>n===2?json({secret:'never returned'},401):ok(url));
  assert.equal((await wiki.getMaster()).source,source);assert.deepEqual(calls.map(c=>c.opts.method),['POST','GET','POST','GET']);
});
test('429 cooldown prevents extra requests',async()=>{
  const {wiki,calls,advance}=harness((url,opts,n)=>n===2?json({},429,{'retry-after':'60'}):ok(url));
  await assert.rejects(wiki.getMaster(),{code:'rate_limited'});await assert.rejects(wiki.getMaster(),{code:'rate_limited'});assert.equal(calls.length,2);advance(61000);assert.equal((await wiki.getMaster()).source,source);
});
test('auth failures, forbidden page and invalid response remain distinct',async()=>{
  for(const [handler,code,count] of [[()=>json({message:'sensitive'},403),'auth_failed',1],[(url)=>url.endsWith('/auth')?ok(url):json({},403),'access_denied',2],[(url)=>url.endsWith('/auth')?ok(url):json({},404),'page_not_found',2],[(url)=>url.endsWith('/auth')?ok(url):json({source:''}),'invalid_response',2]]){
    const {wiki,calls}=harness(handler);await assert.rejects(wiki.getMaster(),{code});assert.equal(calls.length,count);
  }
});
test('transport failure is sanitized',async()=>{
  const {wiki}=harness(()=>{throw Error('sensitive password or upstream URL');});await assert.rejects(wiki.getMaster(),e=>e.code==='network_error'&&!e.message.includes('sensitive'));
});

test('default fetch is invoked with its global receiver',async()=>{
 const original=globalThis.fetch;
 try{
   globalThis.fetch=function(url,opts){assert.equal(this,globalThis);return Promise.resolve(url.endsWith('/auth')?json({token:'fake-token'}):json({source}));};
   const wiki=createWikiReader({env,sleep:async()=>{},intervalMs:0});assert.equal((await wiki.getMaster()).source,source);
 }finally{globalThis.fetch=original;}
});
test('sanitized diagnostics identify request stage without leaking upstream detail',async()=>{
 const {wiki}=harness(()=>{throw Error('Illegal invocation: private content');});
 await assert.rejects(wiki.getMaster(),e=>e.code==='network_error'&&e.stage==='auth'&&e.detail==='runtime-invocation'&&!e.message.includes('private'));
});

test('manual redirects never replay credentials and classify only safe destination categories',async()=>{
  for(const [location,detail] of [['/jigjp/auth/','redirect-same-origin'],['https://wikiwiki.jp/pp/sms?private=123','redirect-wikiwiki'],['https://evil.invalid/secret','redirect-external']]){
    const {wiki,calls}=harness(()=>new Response(null,{status:302,headers:{Location:location}}));
    await assert.rejects(wiki.getMaster(),e=>e.code==='upstream_redirect'&&e.stage==='auth'&&e.status===302&&e.detail===detail&&!e.message.includes(location));
    assert.equal(calls.length,1);
    assert.equal(calls[0].opts.redirect,'manual');
  }
});
test('page redirect does not replay bearer token',async()=>{
  const {wiki,calls}=harness((url)=>url.endsWith('/auth')?ok(url):new Response(null,{status:307,headers:{Location:'https://evil.invalid/'}}));
  await assert.rejects(wiki.getMaster(),{code:'upstream_redirect',stage:'page',status:307});assert.equal(calls.length,2);
});
