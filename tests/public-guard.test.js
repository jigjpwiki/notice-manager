import test from 'node:test';
import assert from 'node:assert/strict';
import {anonymousSession,newSession,sessionCookie,sessionOwner,rateIdentity,verifyTurnstile,submissionsAvailable} from '../ops/web/public-guard.mjs';
test('anonymous cookie has no identity data and isolates browser receipts',async()=>{
 const a=newSession(),b=newSession();assert.notEqual(a,b);const c=sessionCookie(a);assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);
 assert.equal(anonymousSession(new Request('https://example.com',{headers:{Cookie:c.split(';')[0]}})),a);assert.notEqual(await sessionOwner(a),await sessionOwner(b));
 assert.equal(anonymousSession(new Request('https://example.com')),null);
});
test('network quota key changes daily and does not expose raw IP',async()=>{
 const secret='x'.repeat(32),ip='192.0.2.1',a=await rateIdentity(ip,secret,Date.UTC(2026,11,1));
 assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,await rateIdentity(ip,secret,Date.UTC(2026,11,2)));
});
test('public submission fails closed without all secrets',()=>{
 const e={SUBMISSIONS_ENABLED:'true',WIKI_PASSWORD:'x',GITHUB_TOKEN:'x',SYNC_TOKEN:'x'.repeat(32),TURNSTILE_SITE_KEY:'x',TURNSTILE_SECRET_KEY:'x'};
 assert.equal(submissionsAvailable(e),true);assert.equal(submissionsAvailable({...e,TURNSTILE_SECRET_KEY:''}),false);assert.equal(submissionsAvailable({...e,SUBMISSIONS_ENABLED:'false'}),false);
});
test('Turnstile requires server success, matching hostname and action',async()=>{
 const args={token:'test',secret:'secret',hostname:'example.com',ip:'192.0.2.1'};
 for(const data of [{success:false},{success:true,hostname:'other.com',action:'notice_submit'},{success:true,hostname:'example.com',action:'other'}]){
  assert.equal(await verifyTurnstile({...args,fetchImpl:async()=>Response.json(data)}),false);
 }
 assert.equal(await verifyTurnstile({...args,fetchImpl:async(url,opts)=>{assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');assert.equal(opts.body.get('secret'),'secret');return Response.json({success:true,hostname:'example.com',action:'notice_submit'});}}),true);
});
