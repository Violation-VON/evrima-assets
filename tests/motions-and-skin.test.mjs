import test from 'node:test';
import assert from 'node:assert/strict';
import {ageAt,motionGroups,resolveMotion} from '../site/motions.mjs';
import {decodeSkinCode,encodeSkinCode} from '../site/skin-code.mjs';
test('same movement selects the stage-specific sequence, with nearest age fallback',()=>{
  const clips=['Adult_RunF','Juvenile_RunF','SubAdult_RunF','Adult_Idle','Hatchling_Idle','Adult_TrotF'].map(n=>({name:'A_Tyrannosaurus_'+n}));
  const groups=motionGroups(clips),run=groups.find(g=>g.id==='run');
  assert.equal(resolveMotion(run,ageAt(.4)).index,1);
  assert.equal(resolveMotion(run,ageAt(.6)).index,2);
  assert.equal(resolveMotion(run,ageAt(.9)).index,0);
  assert.equal(resolveMotion(run,ageAt(.1)).index,1);
});
test('native five-colour code round-trips exactly',()=>{
  const code='Allosaurus010FF0000FF80ABCDFF000000FF123456FF8899AAFF';
  assert.equal(encodeSkinCode(decodeSkinCode(code)),code);
});
test('verified optional regions and alpha round-trip',()=>{
  const code='Omniraptor0108F3838FFEB4747FFBAB5B5FF5C5757FF704242FF711919FF0400FFFFFF0000FF';
  const d=decodeSkinCode(code);assert.deepEqual(d.extraNames,['claws','mouth','teeth']);
  assert.equal(encodeSkinCode(d),code);
});
test('unknown extra sections remain lossless, never guessed',()=>{
  const code='Omniraptor401292720FF785447FF4E4333FF46342BFF3F2622FF262120FF71531BFF';
  const d=decodeSkinCode(code);assert.equal(d.unknownExtras,true);
  assert.equal(encodeSkinCode(d),code);
});
test('malformed native code is rejected',()=>assert.throws(()=>decodeSkinCode('Tyrannosaurus00BAD')));
