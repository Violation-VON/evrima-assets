import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPostureFamilies,selectFamily,identify,planPosture} from '../site/posture.mjs';
const names=['Idle','StandToSit','SitIdle','SitToStand','SitToSleep','SleepIdle','SleepToSit'];
const clipsFor=(species,age,values=names)=>values.map(name=>({name:'A_'+species+'_'+age+'_'+name}));
test('standing, resting and sleeping use real transition chains',()=>{
  const f=buildPostureFamilies(clipsFor('Carnotaurus','Adult'))[0];
  const indices=(from,to)=>planPosture(f,from,to).map(s=>[s.index,s.once]);
  assert.deepEqual(indices('standing','resting'),[[1,true],[2,false]]);
  assert.deepEqual(indices('resting','standing'),[[3,true],[0,false]]);
  assert.deepEqual(indices('standing','sleeping'),[[1,true],[4,true],[5,false]]);
  assert.deepEqual(indices('sleeping','standing'),[[6,true],[3,true],[0,false]]);
  assert.deepEqual(indices('sleeping','resting'),[[6,true],[2,false]]);
  assert.deepEqual(indices('resting','sleeping'),[[4,true],[5,false]]);
});
test('Pteranodon uses quad ground transitions',()=>{
  const f=buildPostureFamilies(clipsFor('Pteranodon','Adult',['Idle','Quad_Idle','Quad_StandToSit','Quad_SitToStand','SitToStand','SitIdle','SitToSleep','SleepIdle','SleeptoSit']))[0];
  assert.deepEqual([f.stand,f.enter,f.leave,f.rest],[1,2,3,5]);
});
test('Allosaurus unqualified sit idle',()=>{
  const clips=clipsFor('Allosaurus','Adult',names.filter(n=>n!=='SitIdle'));
  clips.push({name:'A_Allosaurus_Sit_Idle'});
  const f=buildPostureFamilies(clips)[0];
  assert.equal(f.canSleep,true);assert.equal(identify([f],6).state,'resting');
});
test('select complete age-specific sets, adult fallback',()=>{
  const families=buildPostureFamilies([...clipsFor('Deinosuchus','Adult'),...clipsFor('Deinosuchus','Juvenile',names.slice(0,4))]);
  const young=selectFamily(families,'juvenile','resting');
  assert.equal(young.age,'juvenile');assert.equal(planPosture(young,'resting','sleeping'),null);
  assert.equal(selectFamily(families,'juvenile','sleeping').age,'adult');
});
