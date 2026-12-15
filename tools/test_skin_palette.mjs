import test from 'node:test';
import assert from 'node:assert/strict';
import {materialPalette,initialPalette,resetOmittedColours,applyPaletteOverrides} from '../site/skin-palette.mjs';

const rgb=(R,G,B)=>({R,G,B});
const entry={skinColors:{Color4_CyanLayer:rgb(.25,.5,.75),ClawColor:rgb(.1,.2,.3),Color6_YellowLayer:rgb(.6,.5,.4)},eyeColors:{Color_Iris_Primary:rgb(.3,.4,.5)}};
test('material body and eye parameters are the sole native defaults',()=>{
  const defaults=materialPalette(entry);
  assert.deepEqual(defaults,{body:[.25,.5,.75],detail:[.6,.5,.4],eyes:[.3,.4,.5],claws:[.1,.2,.3]});
  assert.deepEqual(initialPalette(defaults).teeth,[1,1,1]);
  assert.deepEqual(materialPalette({}),{});
});
test('pattern or theme change discards omitted edits, preserves visible edits',()=>{
  const defaults=materialPalette(entry),palette=initialPalette(defaults);
  palette.body=[.9,.8,.7];palette.claws=[1,0,0];palette.detail=[0,1,0];
  resetOmittedColours(palette,defaults,new Set(['body']));
  assert.deepEqual(palette.body,[.9,.8,.7]);
  assert.deepEqual(palette.claws,defaults.claws);
  assert.deepEqual(palette.detail,defaults.detail);
  resetOmittedColours(palette,defaults,new Set(['body','claws']));
  assert.deepEqual(palette.claws,defaults.claws);
});
test('imports start from defaults and ignore fields outside the target theme',()=>{
  const defaults=materialPalette(entry);
  const a=applyPaletteOverrides(defaults,{body:[0,0,0],claws:[1,0,0]},new Set(['body']));
  const b=applyPaletteOverrides(defaults,{body:[0,0,0],claws:[0,1,0]},new Set(['body']));
  assert.deepEqual(a,b);assert.deepEqual(a.claws,defaults.claws);
  a.claws[0]=1;assert.equal(defaults.claws[0],.1);
  assert.deepEqual(applyPaletteOverrides(defaults,{},new Set(['body'])).body,defaults.body);
});
test('species switches create fresh material defaults',()=>{
  const a=initialPalette(materialPalette(entry)), b=initialPalette(materialPalette({skinColors:{Color4_CyanLayer:rgb(.8,.7,.6)}}));
  a.body[0]=1;assert.deepEqual(b.body,[.8,.7,.6]);assert.deepEqual(b.claws,[1,1,1]);
});
