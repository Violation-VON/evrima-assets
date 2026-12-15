import test from 'node:test';
import assert from 'node:assert/strict';
import {motionGroups,motionBlend} from '../site/motions.mjs';
import {morphStage,morphWeights,visualGrowth,evaluateCurve} from '../site/growth.mjs';
test('hatching from egg is never an idle variant',()=>{
  const clips=['Hatchling_Hatch_Idle','Juvenile_Idle','Adult_Idle'].map(n=>({name:'A_Carnotaurus_'+n}));
  const idle=motionGroups(clips).find(g=>g.id==='idle');
  assert.equal(idle.variants.length,2);
  assert.deepEqual(motionBlend(idle,0).map(v=>v.index),[1]);
  assert.deepEqual(motionBlend(idle,.5).map(v=>[v.index,v.weight]),[[1,.5],[2,.5]]);
});
test('all observed growth morph naming conventions',()=>{
  for(const [n,k] of [['Carnotaurus_Adult_Master','adult'],['Pachycephalosaurus_Subadult_Morph','subadult'],['Triceratops_Sub','subadult'],['Triceratops_Juv','juvenile'],['KentrosaurusJuvenileMorph','juvenile'],['Pteranodon_Adult_Female',null],['BodyGore','hidden']])assert.equal(morphStage(n),k);
  const weights=morphWeights(new Set(['juvenile','subadult','adult','elder']),.625);
  assert.equal(weights.subadult,.5);assert.equal(weights.adult,.5);
});
test('native visual growth interpolation remains continuous at adult boundary',()=>{
  const keys=[{Time:0,Value:0,InterpMode:'RCIM_Linear'},{Time:.5,Value:.25,InterpMode:'RCIM_Linear'},{Time:.75,Value:1}];
  assert.equal(evaluateCurve(keys,.25),.125);
  assert.equal(visualGrowth(.75,keys),.75);
  assert.ok(visualGrowth(.749999,keys)<.75);
});
