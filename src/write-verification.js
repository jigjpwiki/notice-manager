import {hash} from './operation.js';
import {parseMaster} from './parser.js';
const anchor=/[ \t]+\[#([a-zA-Z0-9_-]+)\][ \t]*$/;
function stripNewAnchors(actual,expected){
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
export async function verifyWrite(actual,plan){
 if(await hash(actual)===plan.afterHash)return 'verified';
 if(typeof plan.after==='string'&&stripNewAnchors(actual,plan.after)===plan.after)return 'verified-anchors';
 return null;
}
// Recovery never writes to Wiki or replays the original operation.
// A full-source hash is preferred. For a creation, an exact, unique inserted fragment
// may independently prove the intended record exists even after unrelated later edits.
export async function reconcileJournal(actual,journal,kind){
 const currentHash=await hash(actual);
 if(currentHash===journal.afterHash)return {state:'verified',reason:'recovered-exact'};
 if(currentHash===journal.beforeHash)return {state:'failed',reason:'recovered-not-applied'};
 if(kind!=='create'||journal.patches.length!==1)return null;
 const p=journal.patches[0];
 if(p.start!==p.end||p.before!==''||typeof p.after!=='string'||!p.after.trim())return null;
 const wanted=parseMaster(p.after);
 if(wanted.unknown.length||wanted.notices.length!==1||wanted.notices[0].issues.length||!wanted.sections.length)return null;
 const live=parseMaster(actual),w=wanted.notices[0];
 if(live.unknown.length)return null;
 const matches=live.notices.filter(n=>!n.issues.length&&n.sections.length===w.sections.length&&n.sections.every((i,k)=>{
  const got=live.sections[i].raw,expected=wanted.sections[w.sections[k]].raw;
  return got===expected||stripNewAnchors(got,expected)===expected;
 }));
 if(matches.length!==1)return null;
 const n=matches[0];
 if(w.tweetIds.length===0||live.notices.filter(x=>x.tweetIds.some(id=>w.tweetIds.includes(id))).length!==1)return null;
 // Ensure the new sections are consecutive and only expected anchors were inserted.
 const first=live.sections[n.sections[0]],last=live.sections[n.sections.at(-1)];
 if(n.sections.some((i,k)=>i!==n.sections[0]+k))return null;
 const desired=wanted.source.slice(wanted.sections[0].start,wanted.sections.at(-1).end);
 const found=actual.slice(first.start,last.end);
 if(found!==desired&&stripNewAnchors(found,desired)!==desired)return null;
 return {state:'verified',reason:'recovered-target-present'};
}
