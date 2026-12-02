import {parseMaster} from './parser.js';
import {generateNotice} from './templates.js';
import {normalizeSchedule} from './notice-schedule.js';
import {normalizeContent} from './content-edit.js';
import {previewCreate,previewFlags,previewDelete} from './edit-preview.js';
export const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
export async function hash(value){const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');}
export const fingerprint=(parsed,n)=>hash(JSON.stringify(n.sections.map(i=>parsed.sections[i].raw)));
const hex=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
export function normalizeOperation(input){
  if(!input||!validId(input.operationId)||!['create','edit','delete'].includes(input.kind))throw Error('invalid-operation');
  const {operationId,kind}=input;
  if(kind==='create'){
    const d=input.draft;
    if(!d||!Array.isArray(d.persons)||d.persons.length>80||typeof d.front!=='boolean'||typeof d.boxTop!=='boolean'||typeof d.url!=='string'||d.url.length>1000)throw Error('invalid-draft');
    const draft={url:d.url,title:d.title,box:d.box,type:d.type,persons:d.persons,front:d.front,boxTop:d.boxTop,announcedAt:d.announcedAt,saleEndAt:d.saleEndAt??'',...(d.schedule===undefined?{}:{schedule:normalizeSchedule(d.schedule)})};
    generateNotice(draft);
    return {operationId,kind,draft};
  }
  if(!hex(input.target))throw Error('invalid-target');
  if(kind==='delete')return {operationId,kind,target:input.target,...(typeof input.label==='string'&&input.label.trim()?{label:input.label.trim().slice(0,180)}:{})};
  const flags=input.flags??{};
  if(typeof flags!=='object'||Array.isArray(flags)||(!Object.keys(flags).length&&input.schedule===undefined&&input.content===undefined)||Object.entries(flags).some(([k,v])=>!['FRONT','BOXTOP'].includes(k)||!['ON','OFF'].includes(v)))throw Error('invalid-flags');
  return {operationId,kind,target:input.target,flags:Object.fromEntries(Object.entries(flags).sort()),...(input.content===undefined?{}:{content:normalizeContent(input.content)}),...(typeof input.label==='string'?{label:input.label.slice(0,180)}:{}),...(input.schedule===undefined?{}:{schedule:normalizeSchedule(input.schedule)})};
}
export async function planOperation(source,input){
  const parsed=parseMaster(source);
  if(!parsed.notices.length||parsed.unknown.length)throw Error('master-structure-review');
  let plan;
  if(input.kind==='create')plan=previewCreate(parsed,input.draft);
  else{
    const matches=[];
    for(const n of parsed.notices)if(await fingerprint(parsed,n)===input.target)matches.push(n);
    if(matches.length!==1)throw Error('target-conflict');
    plan=input.kind==='delete'?previewDelete(parsed,matches[0].id):previewFlags(parsed,matches[0].id,input.flags,input.schedule,input.content);
  }
  const after=parseMaster(plan.after),delta=input.kind==='create'?1:input.kind==='delete'?-1:0;
  if(after.notices.length!==parsed.notices.length+delta||after.unknown.length!==parsed.unknown.length)throw Error('plan-structure-review');
  const affected=new Set(plan.patches.filter(p=>p.start!==p.end).map(p=>p.start));
  const expected=parsed.sections.filter(s=>!affected.has(s.start)).map(s=>s.raw);
  const actual=after.sections.map(s=>s.raw);
  // Every unaffected section must still be present with multiplicity, even when anchors repeat.
  for(const raw of expected){const i=actual.indexOf(raw);if(i<0)throw Error('unrelated-section-changed');actual.splice(i,1);}
  return {...plan,beforeHash:await hash(source),afterHash:await hash(plan.after)};
}
