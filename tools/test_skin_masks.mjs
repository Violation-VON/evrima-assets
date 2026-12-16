import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Exercise the RGB layer weights encoded in the viewer's shader.
const src=readFileSync(new URL('../site/skin-renderer.mjs',import.meta.url),'utf8');
const glsl=src.match(/vec3 evrimaDecode\(vec3 mask\) \{([\s\S]*?)\n\}/)?.[1];
const weights=rgb=>{
  const peak=Math.max(...rgb),[r,g,b]=rgb.map(v=>v/Math.max(peak,.00001));
  const t=Math.min(1,peak/(16/255)),w=t*t*(3-2*t);
  return [(1-w)+w*((1-r)*(1-g)*(1-b)+g*b),w*r*(1-g)*(1-b),w*(1-r)*g*(1-b),w*r*g*(1-b),w*(1-r)*(1-g)*b,w*r*(1-g)*b];
};
test('shader normalises RGB hue before layer interpolation',()=>{
  assert.match(glsl,/vec3 hue = mask \/ max\(peak,/);
  assert.match(glsl,/mix\(low, high, hue\.b\)/);
  assert.match(glsl,/smoothstep\(0\.0, 16\.0\/255\.0, peak\)/);
});
test('sampled Stegosaurus plate masks retain pure markings',()=>{
  for(const n of [140,145,148,156,255])assert.deepEqual(weights([n/255,0,n/255]),[0,0,0,0,0,1]);
});
test('all native layer identifiers remain exact',()=>{
  for(const [rgb,index] of [[[0,0,0],0],[[0,1,1],0],[[1,0,0],1],[[0,1,0],2],[[1,1,0],3],[[0,0,1],4],[[1,0,1],5],[[1,1,1],0]]){
    const expected=Array(6).fill(0);expected[index]=1;assert.deepEqual(weights(rgb),expected);
  }
});
test('intermediate hues blend without unrelated black layer',()=>{
  assert.deepEqual(weights([1,0,.5]),[0,.5,0,0,0,.5]);
  assert.deepEqual(weights([.5,0,1]),[0,0,0,0,.5,.5]);
});

test('native two-colour patterns use only body and underbelly',()=>{
  assert.match(glsl,/evrimaTwoColour > 0\.5/);
  assert.match(glsl,/max\(mask\.g - mask\.b, 0\.0\)/);
  assert.match(src,/sections\.size===2&&sections\.has\('body'\)&&sections\.has\('underbelly'\)/);
  const belly=([,g,b])=>{
    const peak=Math.max(g,b),t=Math.min(1,peak/16);
    return Math.max(g-b,0)/Math.max(peak,.00001)*t*t*(3-2*t);
  };
  assert.equal(belly([0,255,0]),1);
  assert.equal(belly([0,255,255]),0);
  assert.equal(belly([0,0,0]),0);
  assert.ok(belly([74,71,68])<.05);
  assert.equal(belly([76,44,63]),0);
  assert.equal(belly([90,255,90]),belly([0,255,90]));
});
