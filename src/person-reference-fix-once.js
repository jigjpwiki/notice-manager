import {createWikiReader,BASE} from './wiki.js';
import {ROSTER,personSearchTerms} from './person-names.js';
import {createHash} from 'node:crypto';
const reader=createWikiReader({cacheMs:0}),sha=s=>createHash('sha256').update(s).digest('hex');
const master='FrontPage/重要なお知らせ/マスター';
const esc=s=>s.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&');
const ref=(box,name)=>'#includex('+master+',"section=(filter=^(?=.*BOX:'+box+'(?=[ }]|$))(?=.*PERSON:(?:'+personSearchTerms(box,[name]).map(esc).join('|')+')(?=[ }]|$))(?=.*SWITCH:OPEN(?=[ }]|$)))",except=^\\*,titlestr=off,firsthead=off)';
const comment='//お知らせの更新は[[FrontPage/重要なお知らせ/マスター]]を使用してください';
const plans=[];
async function add(page,box,name){
 const {source:before}=await reader.getPage(page),nl=before.includes('\r\n')?'\r\n':'\n',line=ref(box,name);
 const active=before.split(/\r?\n/).filter(l=>! /^\s*\/\//.test(l)&&l.includes('#includex('+master+','));
 if(active.length){
  if(active.length!==1||/\b(?:BOXTOP|FRONT):/.test(active[0])||!active[0].includes('BOX:'+box)||!active[0].includes('SWITCH:OPEN')||!active[0].includes('PERSON:'))throw Error('unexpected-existing-reference:'+page);
  const after=before.replace(active[0],line);
  if(after!==before)plans.push({page,before,after});
  return;
 }
 if(name!=='なる')throw Error('missing-expected-reference:'+page);
 const anchor='//*おしらせ [#notion]';
 if(before.split(anchor).length!==2||before.includes(master)||!before.includes('}}}'+nl+anchor+nl)||!before.includes('*人物紹介 [#human]'))throw Error('unexpected-naru-layout');
 const after=before.replace(anchor,'*[[お知らせ>'+master+']] [#notion]'+nl+comment+nl+line+nl);
 plans.push({page,before,after});
}
await add('なる','JG','なる');
await add('火乃晴るい','PN','火乃晴るい');
for(const name of ROSTER.PP){
 const page='Palette Project/'+name;
 try{
  const {source}=await reader.getPage(page),lines=source.split(/\r?\n/);
  const refs=lines.filter(l=>! /^\s*\/\//.test(l)&&/#include(?:x)?\(/i.test(l)&&/お知らせ|マスター/i.test(l));
  const headings=lines.filter(l=>/^\*{1,3}.*(?:お知らせ|おしらせ|告知|宣伝)/.test(l));
  const direct=refs.filter(l=>l.includes(master));
  console.log('PP '+JSON.stringify({page,refs,headings,status:direct.length?direct.every(l=>!/\b(?:BOXTOP|FRONT):/.test(l)&&l.includes('BOX:PP')&&l.includes('PERSON:')&&l.includes(name)&&l.includes('SWITCH:OPEN'))?'ok':'review':'missing'}));
 }catch(e){console.log('PP '+JSON.stringify({page,error:e.code??'unknown'}));}
}
for(const p of plans)console.log('PLAN '+JSON.stringify({page:p.page,before:sha(p.before),after:sha(p.after),added:p.after.split(/\r?\n/).filter(l=>!p.before.split(/\r?\n/).includes(l))}));
const auth=await fetch(BASE+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:process.env.WIKI_PASSWORD}),redirect:'manual',signal:AbortSignal.timeout(15000)});
if(!auth.ok)throw Error('auth-failed');
const {token}=await auth.json();if(!token)throw Error('missing-token');
for(const p of plans){
 if((await reader.getPage(p.page)).source!==p.before)throw Error('concurrent-change:'+p.page);
 await new Promise(r=>setTimeout(r,1500));
 const res=await fetch(BASE+'/page/'+encodeURIComponent(p.page),{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({source:p.after}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('put-failed:'+p.page+':'+res.status);
 await new Promise(r=>setTimeout(r,1500));
 if((await reader.getPage(p.page)).source!==p.after)throw Error('verification-failed:'+p.page);
 console.log('VERIFIED '+JSON.stringify({page:p.page,hash:sha(p.after)}));
}
for(const [name,box] of [['なる','JG'],['火乃晴るい','PN']]){
 const {source}=await reader.getPage(name);
 if(!source.split(/\r?\n/).includes(ref(box,name)))throw Error('final-reference-missing:'+name);
 console.log('FINAL '+JSON.stringify({name,verified:true}));
}
