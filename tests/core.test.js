import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseMaster,parseTags} from '../src/parser.js';
import {jst,evaluate} from '../src/policy.js';
import {generateNotice,extractTweetId} from '../src/templates.js';
const fixture=readFileSync(new URL('./fixtures/demo.wiki',import.meta.url),'utf8');
const parsed=parseMaster(fixture);
const pair=parsed.notices[0];
const confirmed={verified:true,evidence:'公式告知を確認した架空のテスト',announcedAt:'2026-12-01',saleEndAt:'2026-12-24 23:59:59',topEligible:true,topPolicy:'weekly-redisplay'};
test('ignore indented examples and preserve original source',()=>{assert.equal(parsed.source,fixture);assert.equal(parsed.sections.length,6);assert.equal(parsed.notices.length,5);for(const s of parsed.sections)assert.equal(fixture.slice(s.start,s.end),s.raw);assert.ok(!parsed.sections[1].raw.includes('保持するコメント'));});
test('pair independent of anchor and PERSON order',()=>{assert.equal(pair.format,'pair');assert.equal(pair.sections.length,2);assert.deepEqual(pair.issues,[]);assert.deepEqual(pair.persons,['サンプルA','サンプルB']);assert.equal(parsed.notices[1].format,'open-only');assert.deepEqual(parsed.notices[1].issues,[]);});
test('legacy and missing pair held; no year inferred',()=>{assert.ok(parsed.notices.at(-1).issues.length);assert.ok(parsed.notices[3].protectedNotice);assert.ok(parsed.notices[3].issues.includes('unmatched-open'));assert.deepEqual(parsed.notices[1].deadlineCandidates,[]);assert.ok(parseTags('TYPE:NEWS BOX:PN PERSON: FRONT:ON').issues.includes('invalid-value:PERSON'));});
test('duplicates are ambiguous; content differences never paired',()=>{const repeat=fixture+'\n'+parsed.sections[0].raw+'\n';assert.equal(parseMaster(repeat).notices[0].format,'ambiguous');const changed=fixture.replace('サンプルB PERSON:サンプルA','サンプルB PERSON:違う人');assert.ok(parseMaster(changed).notices[0].issues.includes('unmatched-open'));});
test('unbalanced folds and mismatched modes held',()=>{assert.ok(parseMaster(fixture.replace('}}\n*パレデミア','}\n*パレデミア')).notices[0].issues.length);assert.ok(parseMaster(fixture.replace(',open){{\n記念',',close){{\n記念')).notices[0].issues.length);});
test('JST and invalid calendar dates',()=>{assert.equal(jst('2026-12-1'),Date.parse('2026-11-30T15:00:00Z'));assert.equal(jst('2026-02-30'),null);assert.equal(jst('2026-12-01 24:00:00'),null);});
test('extracted deadlines never authorize expiry',()=>{assert.equal(evaluate(pair,{},jst('2027-01-01')).action,'review');assert.equal(evaluate(pair,{...confirmed,verified:false},jst('2027-01-01')).action,'review');});
test('goods top off, redisplay, exact expiry',()=>{assert.equal(evaluate(pair,confirmed,jst('2026-12-07 23:59:59')).action,'keep');assert.equal(evaluate(pair,confirmed,jst('2026-12-08')).desiredBoxTop,'OFF');assert.equal(evaluate({...pair,boxTop:'OFF'},confirmed,jst('2026-12-17 23:59:59')).desiredBoxTop,'ON');assert.equal(evaluate(pair,confirmed,jst('2026-12-24 23:59:59')).action,'expire');});
test('never infer top eligibility from current flag; pause and permanent protected',()=>{assert.equal(evaluate(pair,{...confirmed,topEligible:false},jst('2026-12-10')).desiredBoxTop,null);assert.equal(evaluate(pair,{...confirmed,paused:true},jst('2027-01-01')).action,'keep');assert.equal(evaluate({...pair,protectedNotice:true},confirmed,jst('2027-01-01')).action,'review');});
test('event requires end and archive confirmation, paid archive expires at sale end',()=>{const n={...pair,type:'EVENT'},c={...confirmed,eventStartAt:'2026-12-10 20:00',eventEndAt:'2026-12-10 22:00',archiveMode:'free'};assert.equal(evaluate(n,c,jst('2026-12-17 22:00')).action,'expire');assert.equal(evaluate(n,{...c,archiveMode:undefined},jst('2026-12-30')).action,'review');assert.equal(evaluate(n,{...c,eventEndAt:'2026-12-10'},jst('2026-12-30')).action,'review');assert.equal(evaluate(n,{...c,archiveMode:'paid',archiveSaleEndAt:'2026-12-25 23:59:59'},jst('2026-12-25 23:59:59')).action,'expire');});
const draft={title:'記念グッズ発売',box:'PD',type:'GOODSLIMIT',persons:['サンプルA','サンプルB'],front:true,boxTop:true,url:'https://x.com/example/status/123456789012',announcedAt:'2026-12-01',saleEndAt:'2026-12-24 23:59:59'};
test('generated pair reparses, multi-person, no public write',()=>{const result=parseMaster(generateNotice(draft));assert.equal(result.notices.length,1);assert.equal(result.notices[0].format,'pair');assert.deepEqual(result.notices[0].issues,[]);assert.equal(parseMaster(generateNotice({...draft,front:false,boxTop:false})).notices[0].format,'open-only');});
test('reject injection and invalid URLs/dates',()=>{assert.throws(()=>generateNotice({...draft,title:'bad\n*Injected'}));assert.throws(()=>generateNotice({...draft,url:'https://x.com.evil.test/u/status/123'}));assert.throws(()=>generateNotice({...draft,saleEndAt:'2026-02-30 23:59:59'}));assert.equal(extractTweetId('https://twitter.com/a/status/123?s=20'),'123');});

test('undecided or continuous top policy preserves manual flags while expiry remains active',()=>{
  for(const topPolicy of [undefined,'manual','continuous']){
    assert.equal(evaluate(pair,{...confirmed,topPolicy},jst('2026-12-10')).desiredBoxTop,null);
    assert.equal(evaluate({...pair,boxTop:'OFF'},{...confirmed,topPolicy},jst('2026-12-20')).desiredBoxTop,null);
    assert.equal(evaluate(pair,{...confirmed,topPolicy},jst('2026-12-25')).action,'expire');
  }
});
