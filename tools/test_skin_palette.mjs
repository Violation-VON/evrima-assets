import test from 'node:test';
import assert from 'node:assert/strict';
import {materialPalette,initialPalette,inputPalette,effectivePalette,mergeSelections} from '../site/skin-palette.mjs';
const rgb=(R,G,B)=>({R,G,B});
const entry={skinColors:{Color4_CyanLayer:rgb(.25,.5,.75),ClawColor:rgb(.1,.2,.3),Color6_YellowLayer:rgb(.6,.5,.4)},eyeColors:{Color_Iris_Primary:rgb(.3,.4,.5)}};
test('material body and eye parameters are the sole native defaults',()=>{
  const defaults=materialPalette(entry);
  assert.deepEqual(defaults,{body:[.25,.5,.75],detail:[.6,.5,.4],eyes:[.3,.4,.5],claws:[.1,.2,.3]});
  assert.deepEqual(initialPalette(defaults).teeth,[1,1,1]);
  assert.deepEqual(materialPalette({}),{});
});
test('hiding a colour changes only the effective palette, never its input value',()=>{
  const defaults=materialPalette(entry),selections={body:[.9,.8,.7],claws:[1,0,0],detail:[0,1,0]};
  assert.deepEqual(effectivePalette(defaults,selections,new Set(['body'])).claws,defaults.claws);
  assert.deepEqual(inputPalette(defaults,selections).claws,[1,0,0]);
  assert.deepEqual(effectivePalette(defaults,selections,new Set(['body','claws'])).claws,[1,0,0]);
  assert.deepEqual(selections.detail,[0,1,0]);
});
test('user selections survive species changes while unedited inputs follow defaults',()=>{
  const a=materialPalette(entry),b=materialPalette({skinColors:{Color4_CyanLayer:rgb(.8,.7,.6),ClawColor:rgb(.4,.5,.6)}});
  const selections={claws:[1,0,0]};
  assert.deepEqual(inputPalette(a,selections).claws,inputPalette(b,selections).claws);
  assert.deepEqual(effectivePalette(b,selections,new Set(['body'])).claws,b.claws);
  assert.deepEqual(effectivePalette(b,selections,new Set(['body','claws'])).claws,[1,0,0]);
  assert.deepEqual(inputPalette(b,selections).body,b.body);
});
test('imports replace explicitly supplied active fields only',()=>{
  const selections={body:[.9,.8,.7],claws:[1,0,0],detail:[0,1,0]};
  mergeSelections(selections,{body:[0,0,0],claws:[0,0,1]},new Set(['body']));
  assert.deepEqual(selections,{body:[0,0,0],claws:[1,0,0],detail:[0,1,0]});
  const effective=effectivePalette(materialPalette(entry),selections,new Set(['body','claws']));
  effective.claws[0]=0;assert.equal(selections.claws[0],1);
});
