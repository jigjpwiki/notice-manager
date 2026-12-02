import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMaster} from '../src/parser.js';
import {generateNotice} from '../src/templates.js';
import {previewFlags,previewDelete} from '../src/edit-preview.js';
import {editableContent} from '../src/content-edit.js';
import {fingerprint,normalizeOperation,planOperation} from '../src/operation.js';
const draft={title:'元のお知らせ',box:'PN',type:'NEWS',persons:['METOMEAU'],front:true,boxTop:true,url:'https://x.com/example/status/999999999999',announcedAt:'2026-12-01'};
const source=generateNotice(draft).replaceAll('}}','追加本文\n}}'),p=parseMaster(source),n=p.notices[0];
test('content edits preserve pair, body, existing alias and neighboring content',async()=>{
 const target=await fingerprint(p,n),id='01234567-1234-1234-1234-123456789abc';
 assert.equal(editableContent(p,n).title,'元のお知らせ');
 const input=normalizeOperation({operationId:id,kind:'edit',target,flags:{},content:{title:'更新後のお知らせ',announcedAt:'2026-12-02',url:'https://x.com/example/status/888888888888',persons:['銘兎目あう','なかもとおまち']}});
 const plan=await planOperation(source,input),next=parseMaster(plan.after);
 assert.equal(next.notices.length,1);assert.deepEqual(next.notices[0].issues,[]);assert.match(next.notices[0].title,/更新後/);assert.deepEqual(next.notices[0].announcedCandidates,['2026-12-02']);assert.deepEqual(next.notices[0].tweetIds,['888888888888']);assert.deepEqual(next.notices[0].persons,['METOMEAU','なかもとおまち']);assert.equal((plan.after.match(/追加本文/g)||[]).length,2);
});
test('graduation notices use ordinary editing, deletion and schedule rules',()=>{
 const p=parseMaster(generateNotice({...draft,title:'卒業のお知らせ'})),n=p.notices[0];
 assert.ok(previewDelete(p,n.id).changed);
 assert.ok(previewFlags(p,n.id,{}, {deleteAt:'2026-12-20T00:00:00'}).changed);
 assert.ok(previewFlags(p,n.id,{},undefined,{title:'別のお知らせ'}).changed);
});
test('complex title is never regenerated or overwritten',()=>{
 const p=parseMaster(source.replaceAll('元のお知らせ','[[元のお知らせ>別ページ]]')),n=p.notices[0];
 assert.equal(editableContent(p,n).title,null);assert.throws(()=>previewFlags(p,n.id,{},undefined,{title:'新タイトル'}));
});

test('recognized limited goods deadline changes visible caption and countdown in both copies',()=>{
 const p=parseMaster(generateNotice({...draft,type:'GOODSLIMIT',saleEndAt:'2026-12-24 23:59:59'})),n=p.notices[0];
 assert.equal(editableContent(p,n).deadlineAt,'2026-12-24T23:59:59');
 const next=parseMaster(previewFlags(p,n.id,{},undefined,{deadlineAt:'2026-12-28T21:00:00'}).after);
 assert.deepEqual(next.notices[0].issues,[]);assert.deepEqual(next.notices[0].deadlineCandidates,['2026-12-28 21:00:00']);
 assert.match(next.notices[0].title,/12\/28 21:00まで/);
 assert.ok(!next.source.includes('2026-12-24 23:59:59'));
});

test('new notices automatically have exactly one box-color marker in fold title and body',()=>{
 for(const [box,color] of Object.entries({PN:'orange',TB:'red',PD:'brown',PS:'lime',PP:'plum',JG:'dodgerblue',OT:'gray'})){
  const p=parseMaster(generateNotice({...draft,box,title:'◼︎ 新規告知'})),n=p.notices[0],marker='&color('+color+'){&#9724;&#65038;}; ';
  assert.deepEqual(n.issues,[]);
  assert.equal(editableContent(p,n).title,'新規告知');
  for(const s of p.sections){
   assert.equal(s.title,marker+'新規告知&new(nodate){2026-12-01};');
   assert.equal(s.raw.split(marker).length-1,2);
  }
  const next=parseMaster(previewFlags(p,n.id,{},undefined,{title:'◼︎ 編集後'}).after);
  assert.equal(editableContent(next,next.notices[0]).title,'編集後');
  assert.ok(next.notices[0].title.startsWith(marker+'編集後'));
 }
});
test('literal square variation selector remains editable and existing styling is preserved',()=>{
 const p=parseMaster(generateNotice(draft).replaceAll('&#9724;&#65038;','◼︎')),n=p.notices[0];
 assert.equal(editableContent(p,n).title,draft.title);
 const after=previewFlags(p,n.id,{},undefined,{title:'更新'}).after;
 assert.match(after,/&color\(orange\)\{◼︎\}; 更新/);
});
