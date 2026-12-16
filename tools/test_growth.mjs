import test from 'node:test';
import assert from 'node:assert/strict';
import {visualGrowth,morphWeights,scaleAt} from '../site/growth.mjs';
const keys=pairs=>pairs.map(([Time,Value])=>({Time,Value,InterpMode:'RCIM_Linear'}));
const trike=keys([[0,0],[.25,.25],[.5,.52],[.55,.7],[.75,1],[1,1]]);
const targets=new Set(['juvenile','subadult','elder']);
test('native visual curve can reach adult shape before chronological adulthood',()=>{
  assert.equal(visualGrowth(.60,trike),.75);
  assert.equal(morphWeights(targets,visualGrowth(.60,trike)).subadult,0);
  assert.equal(morphWeights(targets,visualGrowth(.60,trike)).elder,0);
});
test('frail remains adult; prime follows native elder ramp when present',()=>{
  const native=keys([[0,0],[.75,.75],[.875,1]]);
  assert.equal(visualGrowth(.875,native,true),1);
  assert.equal(visualGrowth(.875,native,false),.75);
  assert.equal(visualGrowth(.75,trike,true),.75);
  assert.equal(visualGrowth(1,trike,true),1);
  assert.equal(visualGrowth(1,trike,false),.75);
});
test('scale is separate from visual growth and uses the selected curve channel',()=>{
  const curves={ordinary:keys([[0,.1],[.75,.88],[1,.88]]),prime:keys([[0,.1],[.75,.88],[.875,1]])};
  assert.equal(scaleAt(.75,curves,true),.88);
  assert.equal(scaleAt(1,curves,false),.88);
  assert.equal(scaleAt(1,curves,true),1);
});
