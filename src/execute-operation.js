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
  let putResult='ok';
  try{await wiki.put(plan.after);}catch(e){putResult=e?.code??'write-transport-error';}
  // Never repeat a PUT. Retry only fresh GETs for propagation lag or transient read failure.
  let readResult='not-read';
  for(const wait of [0,2500,5000]){
    if(wait)await sleep(wait);
    try{
      const actual=(await wiki.getMaster()).source;
      const reason=await verifyWrite(actual,plan);
      if(reason)return {state:'verified',reason};
      if(input.kind==='create'&&verifyCreationBoundary(actual,before,journal))return {state:'verified',reason:'verified-insertion-format'};
      readResult=await hash(actual)===journal.beforeHash?'unchanged':'source-mismatch';
      diagnostic({stage:'verify',putResult,readResult,expectedLength:plan.after.length,actualLength:actual.length});
    }catch(e){
      readResult=e?.code??'read-error';
      diagnostic({stage:'verify',putResult,readResult});
      if(['rate_limited','access_denied','auth_failed','upstream_redirect','invalid_configuration','not_configured'].includes(readResult))break;
    }
  }
  // Do not unblock on a single unchanged read; absence may be propagation lag.
  return {state:'write_unverified',reason:'verification-required'};
}
