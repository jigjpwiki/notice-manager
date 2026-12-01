import {createWikiReader} from './wiki.js';
import {ROSTER,personSearchTerms,personNames} from './person-names.js';
import {parseMaster} from './parser.js';
const reader=createWikiReader({cacheMs:0});
const menu=(await reader.getPage('MenuBar')).source;
const groups={};let box=null,db=false,level=0;
const boxes={'ProForma Nova':'PN','パレデミア学園':'PD','VTuber登龍門':'TB','jig.jp所属':'JG','パレデミアソラリス':'PS','パレデミアSolaris':'PS','Palette Project':'PP'};
for(const line of menu.split(/\r?\n/)){
 if(/^\s*\/\//.test(line))continue;
 const h=line.match(/^(\*{1,3})(.*)$/);
 if(h){const title=h[2].replace(/\s*\[#[-\w]+\]\s*$/,'').replace(/''/g,'').replace(/\[\[([^\]>]+)(?:>[^\]]+)?\]\]/g,'$1').trim();
 if(title==='ライバーデータベース'||(!db&&title==='データベース')){db=true;box=null;continue;}
 if(db&&h[1].length===1){db=false;box=null;continue;}
 if(db&&boxes[title]){box=boxes[title];level=h[1].length;continue;}
 if(box&&h[1].length<=level)box=null;
 }
 if(!db||!box)continue;
 for(const m of line.matchAll(/(?:&ref|#ref)\(([^,\n()]+)\/face\.png(?:[,)]|$)/gi)){
  const name=m[1].trim();if(name&&!name.includes('/')&&!/https?:|^\./.test(name))(groups[box]??=new Set()).add(name);
 }
}
console.log('MENU '+JSON.stringify(Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,[...v]]))));
const master=parseMaster((await reader.getMaster()).source);
const people=new Map();
for(const [b,names] of Object.entries(ROSTER))for(const n of names)people.set(n,b);
for(const [b,names] of Object.entries(groups))for(const n of names)people.set(n,b);
for(const n of master.notices)for(const p of personNames(n.box,n.persons))people.set(p,n.box);
const counts={};
for(const [name,box] of people){
 try{
 const {source}=await reader.getPage(name);
 const lines=source.split(/\r?\n/),refs=lines.filter(l=>! /^\s*\/\//.test(l)&&/#include(?:x)?\(/i.test(l)&&/マスター|お知らせ/i.test(l));
 const direct=refs.filter(l=>/#includex\(FrontPage\/重要なお知らせ\/マスター,/i.test(l));
 const headings=lines.filter(l=>/^\*{1,3}.*お知らせ/.test(l));
 const terms=personSearchTerms(box,[name]);
 const status=!direct.length?'missing':direct.every(l=>!/\b(?:BOXTOP|FRONT):/.test(l)&&l.includes('BOX:'+box)&&l.includes('SWITCH:OPEN')&&l.includes('PERSON:')&&terms.every(t=>l.includes(t)))?'ok':'review';
 counts[box]??={};counts[box][status]=(counts[box][status]??0)+1;
 console.log('PERSON '+JSON.stringify({name,box,status,refs,headings}));
 if(name==='なる'||name==='変幻リメ'||name==='夏渚まはろ')console.log('LAYOUT '+JSON.stringify({name,headings:lines.map((l,i)=>({i,l})).filter(x=>/^\*|^#contents|^#include|^#includex/.test(x.l)).slice(0,80),first:lines.slice(0,35)}));
 }catch(e){counts[box]??={};counts[box].error=(counts[box].error??0)+1;console.log('PERSON '+JSON.stringify({name,box,status:'error',error:e.code??e.message}));}
}
console.log('SUMMARY '+JSON.stringify({total:people.size,counts}));
