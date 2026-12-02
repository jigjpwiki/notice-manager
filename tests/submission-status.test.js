import test from 'node:test';
import assert from 'node:assert/strict';
import {submissionStatus} from '../src/submission-status.js';
test('pending states spin and do not promise safe departure',()=>{
  for(const state of ['validating','saving','dispatching']){
    const s=submissionStatus({state});assert.equal(s.spinning,true);assert.equal(s.canLeave,false);assert.equal(s.verified,false);
  }
});
test('only durable acceptance with operation ID permits early departure',()=>{
  for(const state of ['accepted','queued','running','verified','conflict','write_unverified','failed']){
    for(const result of [{state},{state,durablyAccepted:true},{state,operationId:'op1'},{state,operationId:' ',durablyAccepted:true}]){
      const s=submissionStatus(result);assert.equal(s.canLeave,false);assert.equal(s.verified,false);
    }
    const s=submissionStatus({state,operationId:'op1',durablyAccepted:true});
    assert.equal(s.canLeave,true);assert.equal(s.spinning,false);assert.equal(s.verified,state==='verified');
  }
});
test('unknown and rejected do not simulate acceptance',()=>{
  for(const state of ['acceptance_unknown','rejected','anything',undefined]){
    const s=submissionStatus({state});assert.equal(s.canLeave,false);assert.equal(s.spinning,false);assert.equal(s.accepted,false);
  }
});

test('durable held receipt permits leaving without claiming a Wiki update',()=>{
 const held=submissionStatus({state:'accepted',operationId:'op1',durablyAccepted:true,queueBlocked:true});
 assert.equal(held.title,'受付済み・前回の反映確認待ち');assert.equal(held.canLeave,true);assert.equal(held.verified,false);assert.match(held.message,/再登録は不要/);
 const pending=submissionStatus({state:'dispatching',operationId:'op1',durablyAccepted:true});
 assert.equal(pending.canLeave,true);
 const unknown=submissionStatus({state:'write_unverified',operationId:'op1',durablyAccepted:true});
 assert.equal(unknown.verified,false);assert.match(unknown.message,/再登録しない/);
});
