import test from 'node:test';
import assert from 'node:assert/strict';
import {personName,personNames,personSearchTerms,personOptions,normalizePersonInput} from '../src/person-names.js';
import {displayWikiText} from '../src/display-text.js';
test('all six live roman PERSON identifiers resolve to exact page names',()=>{
 for(const [box,id,name] of [['PN','METOMEAU','銘兎目あう'],['PN','NAKAMOTOOMACHI','なかもとおまち'],['PD','HATAKESUIKA','畑スイカ'],['PD','KANATARUKA','彼方ルカ'],['PD','MITOMIRINNE','夢ト見りんね'],['PD','YAMADASUBARU','山田スバル']])assert.equal(personName(box,id),name);
});
test('Japanese names stay exact and duplicate aliases collapse only in presentation or new input',()=>{
 assert.deepEqual(personNames('PN',['銘兎目あう','METOMEAU','なかもとおまち']),['銘兎目あう','なかもとおまち']);
 assert.equal(personName('PD','灯野ぺけ。'),'灯野ぺけ。');
 assert.equal(personName('PD','METOMEAU'),'METOMEAU');
 assert.equal(personName('PN','UNKNOWN'),'UNKNOWN');
 assert.deepEqual(normalizePersonInput('PD','HATAKESUIKA、畑スイカ,花晴りら'),['畑スイカ','花晴りら']);
 assert.ok(personSearchTerms('PN',['銘兎目あう']).includes('METOMEAU'));
 assert.ok(personSearchTerms('PD',['MITOMIRINNE']).includes('夢ト見りんね'));
});
test('roster suggestions are box scoped and incorporate new master names',()=>{
 assert.ok(personOptions('PN').includes('水透ユウ'));
 assert.ok(!personOptions('PD').includes('水透ユウ'));
 assert.ok(personOptions('PD',[{box:'PD',persons:['新しい人']}]).includes('新しい人'));
 assert.ok(personOptions('PP').includes('夏渚まはろ'));
});
test('display removes ordinary links and table formatting only',()=>{
 assert.equal(displayWikiText('[[ProForma Nova 常設グッズ>ProForma Nova/グッズ]]'),'ProForma Nova 常設グッズ');
 assert.equal(displayWikiText("[[夢ト見りんね]]、[[山田スバル]]"),'夢ト見りんね、山田スバル');
 assert.equal(displayWikiText("|CENTER:''１期生''|CENTER:''２期生''|h"),'１期生 / ２期生');
});
