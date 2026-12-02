import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TYPES,parseMaster} from '../src/parser.js';
import {generateNotice} from '../src/templates.js';
import {isEvent,standardSchedule} from '../src/notice-schedule.js';
const expected=[["OFFICIALNEWS","公式"],["NEWS","新着情報"],["EVENT","イベント情報"],["COLAB","コラボイベント"],["SCHOOL","学内イベント"],["MEDIA","メディア情報"],["GOODSLIMIT","グッズ情報（期間限定）"],["OFFICIALSTREAMS","公式配信"],["SCHEDULEDSTREAMS","定期配信"],["GOODSNORMAL","グッズ情報（常設）"],["FANBOX","FANBOX"],["TALKPORT","TalkPort"],["OTHER","その他"]];
test('new registration dropdown includes all thirteen exact TYPE values and labels',()=>{
 const html=readFileSync(new URL('../apps/web/index.html',import.meta.url),'utf8');
 const select=html.match(/<select name="type">([\s\S]*?)<\/select>/)[1];
 const options=[...select.matchAll(/<option value="([^"]+)"(?: selected)?>([^<]+)<\/option>/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(options,expected);
 assert.deepEqual(new Set(options.map(x=>x[0])),new Set(TYPES));
});
test('all thirteen types generate valid paired Wiki notices with expected categories and schedules',()=>{
 for(const [type,label] of expected){
  const schedule=standardSchedule({type,announcedAt:'2026-12-02',saleEndAt:'2026-12-24 23:59:59',eventStartAt:'2026-12-24T18:00:00',boxTop:true});
  const p=parseMaster(generateNotice({box:'PD',type,title:'テスト告知',persons:[],front:true,boxTop:true,url:'https://x.com/test/status/1234567890',announcedAt:'2026-12-02',saleEndAt:'2026-12-24 23:59:59',schedule}));
  assert.equal(p.notices.length,1,type);
  assert.equal(p.notices[0].type,type);
  assert.deepEqual(p.notices[0].issues,[],type);
  assert.ok(p.notices[0].category.endsWith(label),type);
  if(isEvent(type))assert.ok(p.notices[0].schedule.showAt,type);
 }
});
