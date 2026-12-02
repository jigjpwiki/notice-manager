import {evaluateSchedule} from './notice-schedule.js';
import {parseMaster,BOXES} from './parser.js';
import {fingerprint,hash,planOperation} from './operation.js';
import {personNames} from './person-names.js';
import {displayWikiText} from './display-text.js';
// Avoid changing a box flag when it also controls personal/other listings.
// Check the current page source; missing or indirect references are not considered safe.
export function independentPersonReference(source){
 if(typeof source!=='string')return false;
 const refs=source.split(/\r?\n/).filter(line=>/^\s*#includex\(/i.test(line)&&line.includes('重要なお知らせ/マスター'));
 return refs.length>0&&refs.every(line=>!/\bBOXTOP\s*:/i.test(line)&&/\bPERSON\s*:/.test(line)&&/\bSWITCH:OPEN\b/.test(line));
}
export async function safePersonReferences(n,reader){
 for(const name of personNames(n.box,n.persons)){
  try{if(!independentPersonReference((await reader.getPage(n.box==='PP'?'Palette Project/'+name:name)).source))return false;}catch{return false;}
 }
 return true;
}
export async function dailyPlan(source,{reader,now=Date.now(),limit=20}={}){
 const p=parseMaster(source),operations=[],counts={hide:0,show:0,delete:0,hold:0};
 if(p.unknown.length)return {operations,counts:{...counts,hold:p.notices.length}};
 for(const n of p.notices){
  const result=evaluateSchedule(n,now);
  if(result.action==='hold'){counts.hold++;continue;}
  if(!['delete','set-box-top'].includes(result.action))continue;
  if(operations.length>=limit){counts.hold++;continue;}
  if(result.action==='set-box-top'&&!await safePersonReferences(n,reader)){counts.hold++;continue;}
  const target=await fingerprint(p,n),kind=result.action==='delete'?'delete':'edit';
  const digest=await hash('daily:'+new Date(now+9*3600000).toISOString().slice(0,10)+':'+target+':'+result.action+':'+(result.desiredBoxTop??''));
  const operationId=[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');
  const input={operationId,kind,target,label:displayWikiText(n.title),...(kind==='edit'?{flags:{BOXTOP:result.desiredBoxTop},...(result.schedule?{schedule:result.schedule}:{})}:{})};
  try{if(!(await planOperation(source,input)).changed)continue;}catch{counts.hold++;continue;}
  operations.push(input);counts[kind==='delete'?'delete':result.desiredBoxTop==='ON'?'show':'hide']++;
 }
 return {operations,counts};
}
// Re-check the rule against the latest source before every queued automatic write.
export async function confirmDaily(source,input,reader,now=Date.now()){
 const p=parseMaster(source),matches=[];
 for(const n of p.notices)if(await fingerprint(p,n)===input.target)matches.push(n);
 if(matches.length!==1||p.unknown.length)return false;
 const n=matches[0],result=evaluateSchedule(n,now);
 if(input.kind==='delete')return result.action==='delete';
 return input.kind==='edit'&&result.action==='set-box-top'&&result.desiredBoxTop===input.flags?.BOXTOP&&JSON.stringify(input.schedule??null)===JSON.stringify(result.schedule??null)&&await safePersonReferences(n,reader);
}
