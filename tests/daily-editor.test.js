import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMaster} from '../src/parser.js';
import {auditMaster,assessCandidate} from '../src/audit.js';
import {previewCreate,previewDelete,previewFlags} from '../src/edit-preview.js';
import {jst} from '../src/policy.js';
const source=readFileSync(new URL('./fixtures/demo.wiki',import.meta.url),'utf8'),p=parseMaster(source),n=p.notices[0];
test('elapsed countdown is only candidate; protected/unknown retained',()=>{
 const a=auditMaster(p,jst('2026-12-25'));assert.equal(a.mode,'read-only');assert.equal(a.topPolicy,'continuous-by-default');assert.equal(a.counts['elapsed-candidate'],1);assert.equal(a.notices,5);
 assert.equal(assessCandidate({...n,deadlineCandidates:['2026-12-24']}).status,'date-review');
 assert.equal(assessCandidate({...n,protectedNotice:true}).status,'protected');
});
test('delete preview removes both target sections and keeps all other bytes',()=>{
 const result=previewDelete(p,n.id);
 assert.equal(result.patches.length,2);assert.equal(parseMaster(result.after).notices.length,4);
 assert.ok(result.after.includes('//保持するコメント'));assert.ok(result.after.includes('個人お知らせ'));
 assert.equal(p.source,source);
 assert.throws(()=>previewDelete(p,p.notices[3].id));
});
test('flag preview changes both headings only; does not expand individual-only publication',()=>{
 const result=previewFlags(p,n.id,{BOXTOP:'OFF'});
 assert.equal(result.patches.length,2);assert.equal(parseMaster(result.after).notices[0].boxTop,'OFF');
 for(const patch of result.patches)assert.equal(patch.after,patch.before.replace('BOXTOP:ON','BOXTOP:OFF'));
 assert.throws(()=>previewFlags(p,p.notices[1].id,{BOXTOP:'ON'}));
});
test('create preview rejects duplicate post and keeps original source outside insertion',()=>{
 const draft={title:'別の告知',box:'PD',type:'NEWS',persons:['サンプルA'],front:true,boxTop:true,url:'https://x.com/example/status/999999999999',announcedAt:'2026-12-01'};
 const result=previewCreate(p,draft);const patch=result.patches[0];
 assert.equal(parseMaster(result.after).notices.length,6);assert.equal(result.after.slice(0,patch.start)+result.after.slice(patch.start+patch.after.length),source);
 assert.throws(()=>previewCreate(p,{...draft,url:'https://x.com/example/status/123456789001'}));
});
