import {decodePlainTitleEntities} from './display-text.js';
import {hash} from './operation.js';
import {parseMaster} from './parser.js';
const anchor=/[ \t]+\[#([a-zA-Z0-9_-]+)\][ \t]*$/;
export function stripNewAnchors(actual,expected){
 const a=actual.split(/(\r?\n)/),e=expected.split(/(\r?\n)/);
 if(a.length!==e.length)return null;
 const seen=new Set();
 for(let i=0;i<a.length;i++){
  if(a[i]===e[i])continue;
  if(i%2||!/^\*(?!\*)[^\r\n]*&null\{[^{}]+\};[ \t]*$/.test(e[i])||anchor.test(e[i]))return null;
  const m=a[i].match(anchor);
  if(!m||seen.has(m[1])||a[i].slice(0,m.index)!==e[i])return null;
  seen.add(m[1]);a[i]=e[i];
 }
 // New anchors must not duplicate any existing anchor on another heading.
 for(const line of e){const m=line.match(anchor);if(m&&seen.has(m[1]))return null;}
 return a.join('');
}
// WIKIWIKI can normalize CRLF and the final newline, and assign anchors to
// unanchored headings. Never ignore body edits, existing anchors, or inner blank lines.
// The production API stores the hiragana VU in the PN category as a decimal entity.
 // Canonicalize only this known category prefix, never PERSON tags, title, or body.
const normalizePNCategory=s=>s.replace(/^(\*ぷろの)ゔ(ぁ[^\r\n]* &null\{[^}\r\n]*\bBOX:PN(?=\s|})[^}\r\n]*\};(?:[ \t]+\[#[a-zA-Z0-9_-]+\])?[ \t]*)$/gm,'$1&#12436;$2');
// A title is eligible only when the fold caption is repeated verbatim on
// the next line. Preserve all markup, date/countdown fields and identifiers.
// Numeric references must decode to the same non-ASCII visible character.
function normalizeDisplayTitle(raw){
 const prefix=raw.match(/^(?:&color\([^)\n]*\)\{(?:&#(?:\d+|x[0-9a-f]+);|[◼■●◆★\uFE0E\uFE0F])+\};[ \t]*|[◼■●◆★][\uFE0E\uFE0F]?[ \t]*)/i)?.[0]??'';
 let rest=raw.slice(prefix.length),suffix='';
 const d=rest.match(/&new\(nodate\)\{\d{4}-\d{1,2}-\d{1,2}\};$/);
 if(d){suffix=d[0];rest=rest.slice(0,-d[0].length);}
 const c=rest.match(/[ \t]*&size\([^)]*\)\{（あと&countdown\([^)]*\)\{(?:&color\([^)]*\)\{[^{}]*\};|[^{}])*?\};(?:\};）|）\};|）)$/);
 if(c){suffix=c[0]+suffix;rest=rest.slice(0,-c[0].length);}
 const text=decodePlainTitleEntities(rest);
 if(!text.trim()||/[\r\n{}[\]&*#|<>;,()]/.test(text)||/^(?:CENTER|LEFT|RIGHT|SIZE|COLOR|BGCOLOR):/i.test(text.trim()))return raw;
 return prefix+text+suffix;
}
function normalizeMirroredTitles(source){
 const lines=source.split('\n');
 for(let i=1;i+1<lines.length;i++){
  if(!/^\*(?!\*)[^\r\n]*&null\{[^{}]*\};/.test(lines[i-1]))continue;
  const m=lines[i].match(/^#fold\((.*),(open|close)\)\{\{$/);
  if(!m||lines[i+1]!==m[1])continue;
  const next=normalizeDisplayTitle(m[1]);
  lines[i]='#fold('+next+','+m[2]+'){{';lines[i+1]=next;i++;
 }
 return lines.join('\n');
}
const normalizePage=s=>normalizeMirroredTitles(normalizePNCategory(s.replace(/\r\n/g,'\n').replace(/\n+$/,'')));
function stripPageAnchors(actual,expected){
 const a=normalizePage(actual).split('\n'),e=normalizePage(expected).split('\n');
 if(a.length!==e.length)return null;
 const occupied=new Set(e.map(l=>l.match(anchor)?.[1]).filter(Boolean)),added=new Set();
 for(let i=0;i<a.length;i++){
  if(a[i]===e[i])continue;
  if(!/^\*{1,3}(?!\*)[^\n]+$/.test(e[i])||anchor.test(e[i]))return null;
  const m=a[i].match(anchor);
  if(!m||occupied.has(m[1])||added.has(m[1])||a[i].slice(0,m.index)!==e[i])return null;
  added.add(m[1]);a[i]=e[i];
 }
 return a.join('\n');
}
export async function verifyWrite(actual,plan){
 if(await hash(actual)===plan.afterHash)return 'verified';
 if(typeof plan.after!=='string')return null;
 if(stripNewAnchors(actual,plan.after)===plan.after)return 'verified-anchors';
 if(stripPageAnchors(actual,plan.after)===normalizePage(plan.after))return 'verified-wiki-format';
 return null;
}
function creationMatch(actual,journal){
 if(journal.patches.length!==1)return null;
 const p=journal.patches[0];
 if(p.start!==p.end||p.before!==''||typeof p.after!=='string'||!p.after.trim())return null;
 const wanted=parseMaster(p.after),live=parseMaster(actual);
 if(wanted.unknown.length||live.unknown.length||wanted.notices.length!==1||wanted.notices[0].issues.length||!wanted.sections.length)return null;
 const w=wanted.notices[0];
 const matches=live.notices.filter(n=>!n.issues.length&&n.sections.length===w.sections.length&&n.sections.every((i,k)=>{
  const got=live.sections[i].raw,expected=wanted.sections[w.sections[k]].raw;
  return got===expected||stripPageAnchors(got,expected)===normalizePage(expected);
 }));
 // A post can support several distinct notices. Require a unique full-section match, not a unique tweet ID.
 if(matches.length!==1||!w.tweetIds.length)return null;
 const n=matches[0];
 if(n.sections.some((i,k)=>i!==n.sections[0]+k))return null;
 const first=live.sections[n.sections[0]],last=live.sections[n.sections.at(-1)];
 const desired=wanted.source.slice(wanted.sections[0].start,wanted.sections.at(-1).end);
 const found=actual.slice(first.start,last.end);
 if(found!==desired&&stripPageAnchors(found,desired)!==normalizePage(desired))return null;
 return {start:first.start,end:last.end,patch:p};
}
// Whole-page verification with the exact inserted fragment proved separately.
// Only the line breaks directly at the insertion boundary can be normalized;
// the rest of the document must match the original source (including body and comments).
export function verifyCreationBoundary(actual,before,journal){
 const m=creationMatch(actual,journal);if(!m)return false;
 const {patch:p,start,end}=m;
 if(p.start<0||p.start>before.length||typeof before!=='string')return false;
 const prefix=before.slice(0,p.start).replace(/(?:\r?\n)+$/,'');
 const suffix=before.slice(p.start).replace(/^(?:\r?\n)+/,'');
 const left=actual.slice(0,start).replace(/(?:\r?\n)+$/,'');
 const right=actual.slice(end).replace(/^(?:\r?\n)+/,'');
 return stripPageAnchors(left,prefix)===normalizePage(prefix)&&stripPageAnchors(right,suffix)===normalizePage(suffix);
}
// For the production diagnostic, reconstruct the exact pre-write source by
// removing only the known inserted sections plus their boundary newlines.
// The saved beforeHash prevents a guessed reconstruction from being accepted.
export async function diagnoseCreation(actual,journal){
 const m=creationMatch(actual,journal);if(!m)return {version:3,targetPresent:false,reconstructed:false,...inspectTarget(actual,journal)};
 const {patch:p,start,end}=m;
 const head=actual.slice(0,start),tail=actual.slice(end);
 const left=head.replace(/(?:\r?\n)+$/,''),right=tail.replace(/^(?:\r?\n)+/,'');
 const eols=['\n','\r\n'];
 for(const eol of eols){
  for(let i=0;i<=8;i++){
   const originalPrefix=left+eol.repeat(i);
   if(originalPrefix.length!==p.start)continue;
   for(let j=0;j<=8;j++){
    const original=originalPrefix+eol.repeat(j)+right;
    if(await hash(original)!==journal.beforeHash)continue;
    const planned=original.slice(0,p.start)+p.after+original.slice(p.end);
    if(await hash(planned)!==journal.afterHash)continue;
    return {version:3,targetPresent:true,reconstructed:true,oldExact:await hash(actual)===journal.afterHash,oldAnchors:stripNewAnchors(actual,planned)===planned,newFull:await verifyWrite(actual,{after:planned,afterHash:journal.afterHash}),boundary:verifyCreationBoundary(actual,original,journal),plannedLength:planned.length,actualLength:actual.length,plannedFinalNewlines:planned.match(/(?:\r?\n)+$/)?.[0].length??0,actualFinalNewlines:actual.match(/(?:\r?\n)+$/)?.[0].length??0};
   }
  }
 }
 return {version:3,targetPresent:true,reconstructed:false,...inspectTarget(actual,journal)};
}
// Recovery never writes to Wiki or replays the original operation.
// A full-source hash is preferred. For a creation, an exact, unique inserted fragment
// may independently prove the intended record exists even after unrelated later edits.
export async function reconcileJournal(actual,journal,kind){
 const currentHash=await hash(actual);
 if(currentHash===journal.afterHash)return {state:'verified',reason:'recovered-exact'};
 if(currentHash===journal.beforeHash)return {state:'failed',reason:'recovered-not-applied'};
 if(kind!=='create'||!creationMatch(actual,journal))return null;
 return {state:'verified',reason:'recovered-target-present'};
}

 // Compare target lines by tweet ID even when strict verification fails.
function inspectTarget(actual,journal){
 const p=journal.patches[0];
 if(!p||typeof p.after!=='string')return {target:'missing-patch'};
 const expected=parseMaster(p.after),live=parseMaster(actual),n=expected.notices[0];
 if(!n||!n.tweetIds.length)return {target:'missing-expected'};
 const candidates=live.notices.filter(x=>x.tweetIds.some(id=>n.tweetIds.includes(id)));
 const describe=(e,a)=>{
  if(e===a)return null;
  let start=0;while(start<e.length&&start<a.length&&e[start]===a[start])start++;
  let end=0;while(end<e.length-start&&end<a.length-start&&e[e.length-1-end]===a[a.length-1-end])end++;
  const x=e.slice(start,e.length-end),y=a.slice(start,a.length-end);
  // Only emit small formatting-only differences, not arbitrary titles or source.
  const formatting=s=>s.length<=100&&/^[\s\[\]#&;0-9a-fA-FxX◼■\uFE0E\uFE0F{}]*$/u.test(s);
  return {prefix:start,expectedLength:e.length,actualLength:a.length,removedLength:x.length,addedLength:y.length,...(formatting(x)&&formatting(y)?{removed:x,added:y}:{})};
 };
 return {target:'candidate',candidates:candidates.length,expectedIssues:n.issues,actualIssues:candidates.map(x=>x.issues),expectedSections:n.sections.length,actualSections:candidates.map(x=>x.sections.length),differences:candidates.flatMap(c=>c.sections.map((idx,k)=>{
 const e=expected.sections[n.sections[k]]?.raw??'',a=live.sections[idx].raw;
 const el=e.split(/\r?\n/),al=a.split(/\r?\n/);
 return {section:k,expectedLines:el.length,actualLines:al.length,heading:{expectedCategory:expected.sections[n.sections[k]]?.category,actualCategory:live.sections[idx].category,expectedAnchor:expected.sections[n.sections[k]]?.anchor,actualAnchor:live.sections[idx].anchor,tagKeysEqual:JSON.stringify(expected.sections[n.sections[k]]?.tags)===JSON.stringify(live.sections[idx].tags),personsEqual:JSON.stringify(expected.sections[n.sections[k]]?.persons)===JSON.stringify(live.sections[idx].persons),differenceWithoutAnchor:describe(el[0].replace(anchor,''),al[0].replace(anchor,'')),categoryEntityOnly:normalizePNCategory(el[0])===al[0].replace(anchor,'')},lines:el.map((l,i)=>({line:i,difference:describe(l,al[i]??'')})).filter(x=>x.difference).slice(0,10)};
 }))};
}
