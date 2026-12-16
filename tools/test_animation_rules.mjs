import test from 'node:test';
import assert from 'node:assert/strict';
import rules from '../site/animation-rules.json' with {type:'json'};
import {motionGroups} from '../site/motion.mjs';
import {buildPostureFamilies} from '../site/posture.mjs';
import {decodeSkinCode,encodeSkinCode} from '../site/skin-code.mjs';
test('flight and ground roles are inferred from clips, not species',()=>{
  for(const species of ['Example','Other']){
    const clips=['FlapF','GlideF','Quad_Idle','Quad_StandToSit','Quad_SitToStand','SitIdle'].map(suffix=>({name:'A_'+species+'_Adult_'+suffix}));
    assert.deepEqual(motionGroups(clips).map(g=>g.id),['fly','glide','quadidle']);
    assert.equal(buildPostureFamilies(clips)[0].canRest,true);
  }
  assert.equal(rules.animationSources.baryonyx,'allosaurus');
});
test('unknown optional skin-code blocks round trip without species heuristics',()=>{
  const text='Example010'+'AABBCCDD'+'123456FF'.repeat(5);
  const code=decodeSkinCode(text);
  assert.equal(code.extraNames,null);
  assert.equal(encodeSkinCode(code),text);
});
