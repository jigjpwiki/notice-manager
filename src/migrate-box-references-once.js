import {createWikiReader,BASE} from './wiki.js';
import {createHash} from 'node:crypto';
const reader=createWikiReader({cacheMs:0});
const sha=s=>createHash('sha256').update(s).digest('hex');
const boxes=[['ProForma Nova','PN'],['VTuber登龍門','TB'],['パレデミア学園','PD'],['パレデミアSolaris','PS'],['Palette Project','PP'],['jig.jp所属','JG']];
const additions={TB:'b9f2a013',PS:'b9f2a014',JG:'b9f2a015'};
const relevant=s=>s.split(/\r?\n/).filter(l=>/^\s*#includex\(FrontPage\/重要なお知らせ\/マスター,/.test(l));
function plan(source,box){
 const refs=relevant(source),eol=source.includes('\r\n')?'\r\n':'\n';
 const top=refs.filter(l=>l.includes('(?=.*BOX:'+box+')')&&l.includes('(?=.*BOXTOP:ON)'));
 if(top.length!==1)throw Error('unexpected-top-count');
 const old=top[0];let next=old;
 if(['PD','PP'].includes(box)){
  if(!old.includes('(?=.*SWITCH:OPEN)'))throw Error('unexpected-switch');
  next=next.replace('(?=.*FRONT:ON)','');
 }else if(box==='JG'){
  if(!old.includes('(?=.*SWITCH:CLOSE)')&&!old.includes('(?=.*SWITCH:OPEN)'))throw Error('unexpected-switch');
  next=next.replace('(?=.*SWITCH:CLOSE)','(?=.*SWITCH:OPEN)');
 }else if(!old.includes('(?=.*SWITCH:OPEN)'))throw Error('unexpected-switch');
 if(additions[box]){
  const independent=refs.filter(l=>l!==old&&l.includes('(?=.*SWITCH:CLOSE)')&&!l.includes('BOXTOP:'));
  if(!independent.length){
   if(refs.length!==1||source.includes('[#'+additions[box]+']'))throw Error('unexpected-classification');
   const close=next.replace('(?=.*BOXTOP:ON)','').replace('(?=.*SWITCH:OPEN)','(?=.*SWITCH:CLOSE)');
   next+=eol+eol+'**お知らせ一覧 [#'+additions[box]+']'+eol+close;
  }
 }
 if(source.split(old).length!==2)throw Error('ambiguous-exact-line');
 return {after:source.replace(old,next),old,next};
}
const plans=[];
for(const [name,box] of boxes){
 const page=name+'/お知らせ',before=(await reader.getPage(page)).source;
 const {after,old,next}=plan(before,box);
 console.log('PLAN '+JSON.stringify({page,changed:before!==after,before:sha(before),after:sha(after),...(before!==after?{old,next}:{})}));
 plans.push({page,box,before,after});
}
// No writes until every page has passed the allowlisted preflight.
if(process.env.APPLY_REFERENCE_MIGRATION!=='true')throw Error('not-authorized');
const auth=await fetch(BASE+'/auth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:process.env.WIKI_PASSWORD}),redirect:'manual',signal:AbortSignal.timeout(15000)});
if(!auth.ok)throw Error('auth-failed');
const {token}=await auth.json();if(!token)throw Error('missing-token');
for(const p of plans){
 if(p.before===p.after)continue;
 if((await reader.getPage(p.page)).source!==p.before)throw Error('page-changed:'+p.page);
 await new Promise(r=>setTimeout(r,1500));
 const res=await fetch(BASE+'/page/'+encodeURIComponent(p.page),{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({source:p.after}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('put-failed:'+p.page+':'+res.status);
 await new Promise(r=>setTimeout(r,1500));
 const actual=(await reader.getPage(p.page)).source;
 if(actual!==p.after)throw Error('verification-failed:'+p.page);
 console.log('VERIFIED '+JSON.stringify({page:p.page,hash:sha(actual)}));
}
for(const p of plans){
 const actual=(await reader.getPage(p.page)).source,again=plan(actual,p.box);
 if(actual!==p.after||again.after!==actual)throw Error('final-audit-failed:'+p.page);
 console.log('FINAL '+JSON.stringify({page:p.page,verified:true,changed:p.before!==p.after,refs:relevant(actual)}));
}
