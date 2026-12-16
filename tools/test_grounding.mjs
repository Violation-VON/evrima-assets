import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldGroundPose,groundCorrection} from '../site/grounding.mjs';
test('static inspection pose is never grounded',()=>{
  assert.equal(shouldGroundPose({hasAction:false,motion:null,posture:'standing'}),false);
  assert.equal(shouldGroundPose({hasAction:false,transition:'resting'}),false);
});
test('standing, sitting, sleeping and their transitions use their own contact bounds',()=>{
  for(const posture of ['standing','resting','sleeping'])assert.equal(shouldGroundPose({hasAction:true,posture}),true);
  assert.equal(shouldGroundPose({hasAction:true,transition:'sleeping'}),true);
  for(const motion of ['idle','quadidle','nativesleep'])assert.equal(shouldGroundPose({hasAction:true,motion}),true);
  for(const minY of [-.0382,-.0053,.032,.8])assert.ok(Math.abs(minY+groundCorrection(minY))<1e-10);
  assert.equal(groundCorrection(Infinity),0);
});
test('locomotion, swimming and flight preserve authored vertical movement',()=>{
  for(const motion of ['walk','run','trot','quadwalk','quadrun','swim','swimidle','underwater','fly','glide'])
    assert.equal(shouldGroundPose({hasAction:true,motion,posture:'standing'}),false,motion);
});
