import test from 'node:test';
import assert from 'node:assert/strict';
import {generateNotice} from '../src/templates.js';
import {dailyPlan,confirmDaily,independentPersonReference} from '../src/daily-plan.js';
import {jst} from '../src/policy.js';
const source=generateNotice({title:'テスト',box:'PD',type:'NEWS',persons:['愛乃宮ゆめ'],front:true,boxTop:true,url:'https://x.com/example/status/999999999999',announcedAt:'2026-12-01'});
const safe='#includex(FrontPage/重要なお知らせ/マスター,"section=(filter=^(?=.*PERSON:愛乃宮ゆめ)(?=.*SWITCH:OPEN))",except=^\\*,titlestr=off,firsthead=off)';
test('daily visibility holds on BOXTOP-dependent individual reference, otherwise queues and rechecks',async()=>{
 const reader={getPage:async()=>({source:safe})},now=jst('2026-12-10');
 assert.ok(independentPersonReference(safe));assert.equal(independentPersonReference(safe.replace('(?=.*PERSON','(?=.*BOXTOP:ON)(?=.*PERSON')),false);
 const plan=await dailyPlan(source,{reader,now});assert.equal(plan.counts.hide,1);
 assert.ok(await confirmDaily(source,plan.operations[0],reader,now));
 const unsafe={getPage:async()=>({source:safe.replace('(?=.*PERSON','(?=.*BOXTOP:ON)(?=.*PERSON')})};
 assert.equal((await dailyPlan(source,{reader:unsafe,now})).operations.length,0);
 assert.equal(await confirmDaily(source,plan.operations[0],unsafe,now),false);
 assert.equal(await confirmDaily(source.replaceAll('テスト','変更'),plan.operations[0],reader,now),false);
});

test('Palette Project individual reference uses the actual nested Wiki page',async()=>{
 const p=generateNotice({title:'テスト',box:'PP',type:'NEWS',persons:['夏渚まはろ'],front:true,boxTop:true,url:'https://x.com/example/status/999999999998',announcedAt:'2026-12-01'});
 const paths=[],reader={getPage:async path=>{paths.push(path);return {source:safe.replace('愛乃宮ゆめ','夏渚まはろ')};}};
 const plan=await dailyPlan(p,{reader,now:jst('2026-12-10')});
 assert.equal(plan.counts.hide,1);assert.deepEqual(paths,['Palette Project/夏渚まはろ']);
});
