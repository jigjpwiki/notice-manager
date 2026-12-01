import {planOperation,hash} from './operation.js';
// Never retry PUT. A persisted journal is required before a write.
export async function executeOperation({input,wiki,dryRun,prepare}){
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
  try{await wiki.put(plan.after);}catch{/* verify only, never repeat */}
  try{if(await hash((await wiki.getMaster()).source)===plan.afterHash)return {state:'verified',reason:'verified'};}
  catch{/* ambiguous result */}
  return {state:'write_unverified',reason:'verification-required'};
}
