import test from 'node:test';
import assert from 'node:assert/strict';
import {generateNotice} from '../src/templates.js';
import {parseMaster} from '../src/parser.js';
import {normalizeSchedule,evaluateSchedule} from '../src/notice-schedule.js';
import {previewFlags} from '../src/edit-preview.js';
import {auditMaster} from '../src/audit.js';
import {jst} from '../src/policy.js';
import {normalizeOperation,planOperation,fingerprint} from '../src/operation.js';
const draft={title:'架空のお知らせ',box:'PP',type:'NEWS',persons:['サンプルA'],front:true,boxTop:true,url:'https://x.com/example/status/999999999999',announcedAt:'2026-12-01'};
const schedule={hideAt:'2026-12-08T00:00:00',showAt:'2026-12-20T00:00:00',deleteAt:'2026-12-27T23:59:59'};
const source=generateNotice({...draft,schedule}),parsed=parseMaster(source),n=parsed.notices[0];
test('new box top defaults to weekly for every box',()=>{
 for(const box of ['PN','PD','PP','TB','PS','JG','OT']){
  const notice=parseMaster(generateNotice({...draft,box})).notices[0];
  assert.deepEqual(notice.schedule,{postedAt:'2026-12-01',topMode:'WEEKLY'});
  assert.equal(evaluateSchedule(notice,jst('2027-01-01')).desiredBoxTop,'OFF');
  assert.equal(evaluateSchedule({...notice,boxTop:'OFF'},jst('2027-01-01')).action,'keep');
 }
});
test('opt-in schedule is paired, hides only box top, reshow and delete exact times',()=>{
 assert.deepEqual(n.issues,[]);assert.equal(n.format,'pair');
 assert.equal(parsed.sections.filter(s=>s.tags.TOPHIDE===schedule.hideAt).length,2);
 assert.equal(evaluateSchedule(n,jst('2026-12-07 23:59:59')).action,'keep');
 const h=evaluateSchedule(n,jst('2026-12-08'));assert.equal(h.desiredBoxTop,'OFF');
 const patch=previewFlags(parsed,n.id,{BOXTOP:'OFF'});
 for(const p of patch.patches)assert.equal(p.after,p.before.replace('BOXTOP:ON','BOXTOP:OFF'));
 const hidden=parseMaster(patch.after).notices[0];assert.equal(hidden.front,'ON');assert.deepEqual(hidden.persons,n.persons);
 assert.equal(evaluateSchedule(hidden,jst('2026-12-20')).desiredBoxTop,'ON');
 assert.equal(evaluateSchedule(hidden,jst('2026-12-27 23:59:59')).action,'delete');
 assert.equal(auditMaster(parsed,jst('2026-12-08')).scheduled.hide,1);
 assert.equal(auditMaster(parsed,jst('2026-12-27 23:59:59')).scheduled.delete,1);
});
test('invalid dates, schedule mismatch and unsafe formats hold',()=>{
 assert.throws(()=>normalizeSchedule({hideAt:'2026-02-30T00:00:00'}));
 assert.throws(()=>normalizeSchedule({hideAt:schedule.showAt,showAt:schedule.hideAt}));
 assert.throws(()=>normalizeSchedule({deleteAt:schedule.hideAt,showAt:schedule.showAt}));
 const bad=parseMaster(source.replace('TOPSHOW:'+schedule.showAt,'TOPSHOW:2026-12-21T00:00:00')).notices[0];
 assert.ok(bad.issues.includes('schedule-pair-mismatch'));assert.equal(evaluateSchedule(bad,jst('2027-01-01')).action,'hold');

 assert.throws(()=>generateNotice({...draft,front:false,boxTop:false,schedule}));

});
test('schedule-only edit adds or clears tags without altering body, existing flags or other sections',async()=>{
 const id='01234567-1234-1234-1234-123456789abc';
 const old=generateNotice(draft),p=parseMaster(old),target=await fingerprint(p,p.notices[0]);
 const op=normalizeOperation({operationId:id,kind:'edit',target,schedule:{...schedule,postedAt:draft.announcedAt}});
 const plan=await planOperation(old,op),next=parseMaster(plan.after);
 assert.deepEqual(next.notices[0].schedule,{postedAt:draft.announcedAt,...schedule});
 assert.equal(next.notices[0].boxTop,'ON');
 assert.equal(next.sections[0].raw.split('\n').slice(1).join('\n'),p.sections[0].raw.split('\n').slice(1).join('\n'));
 const clear=previewFlags(next,next.notices[0].id,{},{});assert.deepEqual(parseMaster(clear.after).notices[0].schedule,{});
 assert.throws(()=>normalizeOperation({operationId:id,kind:'edit',target,flags:{UNKNOWN:'ON'}}));
});
test('countdown alone never authorizes scheduled deletion',()=>{
 const old=parseMaster(generateNotice({...draft,type:'GOODSLIMIT',saleEndAt:'2026-12-02 23:59:59'})).notices[0];
 assert.notEqual(evaluateSchedule(old,jst('2027-01-01')).action,'delete');
});

test('posting date is distinct from announcement date and existing tag order stays intact',()=>{const source=generateNotice({...draft,schedule:{postedAt:'2026-12-03'}});assert.match(source,/BOXTOP:ON SWITCH:OPEN POSTDATE:2026-12-03/);const notice=parseMaster(source).notices[0];assert.equal(notice.schedule.postedAt,'2026-12-03');assert.deepEqual(notice.announcedCandidates,['2026-12-01']);});

test('graduation, retirement and related keywords do not alter lifecycle rules',()=>{
 for(const title of ['卒業のお知らせ','引退のお知らせ','退学のお知らせ','活動終了のお知らせ','契約終了のお知らせ','卒業記念グッズ']){
  const p=parseMaster(generateNotice({...draft,title,schedule})),n=p.notices[0];
  assert.deepEqual(n.issues,[]);
  assert.equal(evaluateSchedule(n,jst('2026-12-08')).desiredBoxTop,'OFF');
  assert.equal(evaluateSchedule(n,jst('2026-12-27 23:59:59')).action,'delete');
  assert.equal(auditMaster(p,jst('2026-12-27 23:59:59')).scheduled.delete,1);
  const ordinary=parseMaster(generateNotice({...draft,title})).notices[0];
  assert.equal(evaluateSchedule(ordinary,jst('2027-01-01')).desiredBoxTop,'OFF');
 }
});

test('weekly goods uses announcement and sale dates; close windows remain visible',()=>{
 const p=parseMaster(generateNotice({...draft,type:'GOODSLIMIT',saleEndAt:'2026-12-24 23:59:59'})),n=p.notices[0];
 assert.equal(evaluateSchedule(n,jst('2026-12-08')).desiredBoxTop,'OFF');
 assert.equal(evaluateSchedule({...n,boxTop:'OFF'},jst('2026-12-18')).desiredBoxTop,'ON');
 const short=parseMaster(generateNotice({...draft,type:'GOODSLIMIT',saleEndAt:'2026-12-10 23:59:59'})).notices[0];
 assert.equal(evaluateSchedule(short,jst('2026-12-08')).action,'keep');
 assert.equal(evaluateSchedule({...n,schedule:{topMode:'CONTINUOUS'}},jst('2026-12-10')).action,'keep');
});
test('legacy ON adopts weekly with persisted mode; ambiguous OFF is untouched; events need explicit dates',()=>{
 const n=parseMaster(generateNotice(draft)).notices[0],legacy={...n,schedule:{}};
 assert.deepEqual(evaluateSchedule(legacy,jst('2026-12-10')).schedule,{topMode:'WEEKLY'});
 assert.equal(evaluateSchedule({...legacy,boxTop:'OFF'},jst('2026-12-20')).action,'keep');
 assert.equal(evaluateSchedule({...legacy,type:'EVENT'},jst('2026-12-20')).action,'hold');
});

test('confirmed event start enables standard weekly redisplay',()=>{
 const n=parseMaster(generateNotice({...draft,type:'EVENT',schedule:{eventStartAt:'2026-12-24T20:00:00'}})).notices[0];
 assert.equal(evaluateSchedule(n,jst('2026-12-09')).desiredBoxTop,'OFF');
 assert.equal(evaluateSchedule({...n,boxTop:'OFF'},jst('2026-12-18')).desiredBoxTop,'ON');
});
