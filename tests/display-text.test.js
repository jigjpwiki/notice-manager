import test from 'node:test';
import assert from 'node:assert/strict';
import {displayWikiText} from '../src/display-text.js';
test('titles hide ordinary Wiki markup, decode numeric entities, preserve text',()=>{
 assert.equal(displayWikiText('&color(orange){&#9724;&#65038;}; 火乃晴るい卒業に関するお知らせ&new(nodate){2026-11-25};'),'火乃晴るい卒業に関するお知らせ');
 assert.equal(displayWikiText('告知&size(11){（あと&countdown(2026-12-24 23:59:59){&color(red){販売終了};};）&new(nodate){2026-12-01};'),'告知');
 assert.equal(displayWikiText('告知&size(11){（あと&countdown(2026-12-24 23:59:59){&color(red){販売終了};};};）&new(nodate){2026-12-01};'),'告知');
});
test('unknown syntax is preserved and invalid entities do not throw',()=>{assert.equal(displayWikiText('&unknown{hello}; &#99999999;'),'&unknown{hello}; &#99999999;');});

test('hide only leading box squares, including literal and entity variation selectors',()=>{
 for(const value of ['◼︎ 告知','◼告知','■ 告知','&color(brown){◼︎};告知','&color(red){&#x25fc;&#xfe0e;}; 告知'])assert.equal(displayWikiText(value),'告知');
 assert.equal(displayWikiText('告知 ◼︎ 続報'),'告知 ◼︎ 続報');
 assert.equal(displayWikiText('★ 告知'),'★ 告知');
});
