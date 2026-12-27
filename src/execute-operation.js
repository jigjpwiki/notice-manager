import {parseMaster} from './parser.js';
import {planOperation} from './operation.js';
import {verifyWrite,verifyCreationBoundary} from './write-verification.js';
import {hash} from './operation.js';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
// Never retry PUT. A persisted journal is required before a write.
export async function executeOperation({input,wiki,dryRun,prepare,sleep=delay,diagnostic=()=>{}}){
  let plan,before;
  try{
    before=(await wiki.getMaster()).source;plan=await planOperation(before,input);
    if(!plan.changed)return {state:'validated',reason:'no-change'};
    if(dryRun)return {state:'validated',reason:'dry-run'};
    if((await wiki.getMaster()).source!==before)return {state:'conflict',reason:'master-changed'};
  }catch{return {state:'conflict',reason:'plan-or-read-failed'};}
  // Persist exact target patches, not whole-page copies. Refuse oversize journals.
  const journal={beforeHash:plan.beforeHash,afterHash:plan.afterHash,patches:plan.patches};
  try{await prepare(journal);}catch{return {state:'failed',reason:'prepare-failed'};}
  // Re-check after preparation. A later edit is still possible without conditional PUT.
  try{if((await wiki.getMaster()).source!==before)return {state:'conflict',reason:'master-changed'};}
  catch{return {state:'write_unverified',reason:'read-after-prepare-failed'};}
  let previous=null,review=null;
  let putResult='ok';
  try{await wiki.put(plan.after);}catch(e){putResult=e?.code??'write-transport-error';}
  // Never repeat a PUT. Retry only fresh GETs for propagation lag or transient read failure.
  let readResult='not-read';
  for(const wait of [0,2500,5000]){
    if(wait)await sleep(wait);
    previous=review;review=null;
    try{
      const actual=(await wiki.getMaster()).source;
      const reason=await verifyWrite(actual,plan);
      if(reason)return {state:'verified',reason};
      if(input.kind==='create'&&verifyCreationBoundary(actual,before,journal))return {state:'verified',reason:'verified-insertion-format'};
      readResult=await hash(actual)===journal.beforeHash?'unchanged':'source-mismatch';
      if(putResult==='ok'&&readResult==='source-mismatch'&&input.kind!=='delete')review=await titleReview(actual,plan);
      diagnostic({stage:'verify',putResult,readResult,expectedLength:plan.after.length,actualLength:actual.length});
    }catch(e){
      readResult=e?.code??'read-error';
      diagnostic({stage:'verify',putResult,readResult});
      if(['rate_limited','access_denied','auth_failed','upstream_redirect','invalid_configuration','not_configured'].includes(readResult))break;
    }
  }
  // Do not unblock on a single unchanged read; absence may be propagation lag.
  if(review&&previous?.observed===review.observed)return {state:'write_unverified',reason:'title-review',review};
  return {state:'write_unverified',reason:'verification-required'};
}

// A title discrepancy is *not* verification. Prove the rest of the page
// matches the plan, including the timestamp, targets and all other notices.
export async function titleReview(actual,plan){
  const proposed=plan.patches.map(p=>p.after).join('\n');
  const ids=[...new Set([...proposed.matchAll(/#twitter_tweet\((\d+)\)/g)].map(m=>m[1]))];
  if(ids.length!==1)return null;
  const expected=parseMaster(plan.after),live=parseMaster(actual);
  const locate=p=>p.notices.filter(n=>n.tweetIds.includes(ids[0]));
  const a=locate(expected),b=locate(live);
  if(expected.unknown.length||live.unknown.length||a.length!==1||b.length!==1||
     a[0].issues.length||b[0].issues.length||a[0].sections.length!==b[0].sections.length)return null;
  const caption=/^(&color\([^)\r\n]+\)\{(?:&#\d+;|[◼■︎️])+\};[ \t]*)?([^{}\r\n]+?)([ \t]*(?:\d{1,2}\/\d{1,2} \d\d:\d\dまで)?(?:&size\(.*)?&new\(nodate\)\{\d{4}-\d{1,2}-\d{1,2}\};)$/u;
  let masked=actual,from,to;
  const anchors=[];
  for(let i=a[0].sections.length-1;i>=0;i--){
    const e=expected.sections[a[0].sections[i]],s=live.sections[b[0].sections[i]];
    const x=e.title.match(caption),y=s.title.match(caption);
    if(!x||!y||x[1]!==y[1]||x[3]!==y[3]||x[2]===y[2]||!s.anchor||
       live.sections.filter(t=>t.anchor===s.anchor).length!==1||
       (from!==undefined&&(from!==x[2]||to!==y[2])))return null;
    from=x[2];to=y[2];anchors.push(s.anchor);
    const lines=s.raw.split(/(\r?\n)/);
    if(!['open','close'].some(mode=>lines[2]==='#fold('+s.title+','+mode+'){{')||lines[4]!==s.title)return null;
    lines[2]=lines[2].replace(s.title,()=>e.title);lines[4]=e.title;
    masked=masked.slice(0,s.start)+lines.join('')+masked.slice(s.end);
  }
  if(!from||!to||from.length>500||to.length>500||!await verifyWrite(masked,plan))return null;
  return {tweet:ids[0],anchors,from,to,observed:await hash(actual)};
}
