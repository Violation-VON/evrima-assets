// Publicly documented Evrima skin-code structure:
// species + pattern digit + variation digit + theme digit + RRGGBBAA blocks.
// Base order is invariant; optional sections precede it in reverse UI order.
// References: basic-experimental/The-Isle-Skin-Creator (index.html), Ultr4Dev/dino-game (README).
// The current game may add pattern/theme-specific sections. Do not guess their meaning.
const base=['underbelly','body','flank','markings','maleDisplay'];
const schemas={
  'carnotaurus:3':['teeth'],
  'omniraptor:0':['claws','mouth','teeth'],
  'beipiaosaurus:0':['detail'],
  'beipiaosaurus:1':['detail'],
  'beipiaosaurus:2':['detail']
};
const toLinear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
const toSrgb=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
const byte=v=>Math.round(Math.max(0,Math.min(1,v))*255).toString(16).padStart(2,'0').toUpperCase();
const validBlock=v=>typeof v==='string'&&/^[0-9a-f]{8}$/i.test(v);
const digit=v=>Number.isInteger(v)&&v>=0&&v<=9;
function schema(species,pattern){return schemas[species.toLowerCase()+':'+pattern]??[];}
function decodeColour(block){return [0,2,4].map(i=>toLinear(parseInt(block.slice(i,i+2),16)/255));}
function encodeColour(rgb,alpha='FF'){
  if(!Array.isArray(rgb)||rgb.length!==3||!rgb.every(Number.isFinite))throw Error('Invalid linear RGB colour');
  return rgb.map(v=>byte(toSrgb(Math.max(0,Math.min(1,v))))).join('')+alpha.toUpperCase();
}
export function decodeSkinCode(input){
  const match=input.trim().match(/^([A-Za-z]+)(\d)(\d)(\d)((?:[0-9a-fA-F]{8}){5,10})$/);
  if(!match)throw Error('Invalid native skin code: expected species, three digits and 5–10 RGBA blocks.');
  const [,species,p,v,t,payload]=match;
  const pattern=Number(p),variation=Number(v),theme=Number(t);
  const blocks=payload.toUpperCase().match(/.{8}/g), extra=blocks.slice(0,-5);
  const known=schema(species,pattern), mapped=known.length===extra.length?known:null;
  const names=[...(mapped??extra.map((_,i)=>'extra'+i)),...base];
  const colours={},alpha={};
  names.forEach((name,i)=>{colours[name]=decodeColour(blocks[i]);alpha[name]=blocks[i].slice(6,8);});
  return {species,pattern,variation,theme,colours,alpha,extra,extraNames:mapped,unknownExtras:!mapped&&extra.length>0};
}
export function encodeSkinCode({species,pattern,variation,theme,colours,alpha={},extra,extraNames}){
  if(!/^[A-Za-z]+$/.test(species)||![pattern,variation,theme].every(digit))throw Error('Invalid skin-code header');
  const names=extraNames===undefined?schema(species,pattern):extraNames;
  const prefix=names===null?(extra??[]):names.map(name=>encodeColour(colours[name],alpha[name]??'FF'));
  if(prefix.some(x=>!validBlock(x))||prefix.length>5)throw Error('Invalid extra colour blocks');
  return species+pattern+variation+theme+[...prefix,...base.map(name=>encodeColour(colours[name],alpha[name]??'FF'))].join('');
}
