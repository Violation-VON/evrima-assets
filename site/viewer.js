import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';

const {sample,nativePatternIndex,patterns,choosePattern,SkinPreview} = (()=>{

// Example player colours are linear RGB, not sRGB hex values.
const sample = {
  body:[0.68668532371521,0.44520118832588,0.27889427542686],
  flank:[0.3662526011467,0.27049779891968,0.18447498977184],
  underbelly:[0.76052451133728,0.59061884880066,0.47353148460388],
  markings:[0.10224173218012,0.078187420964241,0.068478167057037],
  maleDisplay:[0.39675521850586,0.130136474967,0.093058958649635],
  detail:[0,0,0], eyes:[0,0,0],
  teeth:[0.34999999403954,0.25226068496704,0.17499999701977],
  mouth:[0.40000000596046,0.22304730117321,0.17946799099445],
  claws:[0.10000000149012,0.089582003653049,0.065104000270367]
};
const local = entry => entry.textures.filter(t=>!t.name.startsWith('Shared / '));
const stem = t => t.name.replace(/\.png$/i,'');
const nativePatternIndex = t => {const n=stem(t).match(/pattern_?(?:adult_?)?(\d+)/i)?.[1];return n&&Number(n)>0?Number(n)-1:null;};
const patternNumber = t => (nativePatternIndex(t)??-1)+1;
function patterns(entry) {
  return local(entry).filter(t=>/pattern/i.test(t.name) && !/palette|mask|hatch|hatcl|juv/i.test(t.name))
    .sort((a,b)=>patternNumber(a)-patternNumber(b)||a.name.localeCompare(b.name));
}
function choosePattern(entry,stage,index) {
  const all=local(entry);
  const young=stage==='hatchling'?/hatch|hatcl/i:stage==='juvenile'?/juv/i:null;
  if(young){const t=all.find(t=>young.test(t.name)&&/pattern/i.test(t.name));if(t)return t;}
  const list=patterns(entry);
  return list[index]??list.find(t=>patternNumber(t)===3)??list[0];
}
function choose(entry,regex) {return local(entry).find(t=>regex.test(stem(t)));}
// Keep the raw masks resident on the GPU. Recolour directly in linear RGB
// in the fragment shader instead of creating and uploading CPU-baked canvases.
const declarations = /* glsl */`
uniform float evrimaEnabled;
uniform sampler2D evrimaHatchlingPattern;
uniform sampler2D evrimaJuvenilePattern;
uniform sampler2D evrimaAdultPattern;
uniform float evrimaGrowth;
uniform float evrimaIsFemale;
uniform float evrimaJuvenilePoint;
uniform sampler2D evrimaRac;
uniform sampler2D evrimaTmc;
uniform sampler2D evrimaDetailNormal;
uniform float evrimaDetailScale;
uniform float evrimaDetailEnabled;
uniform vec3 evrimaBody;
uniform vec3 evrimaFlank;
uniform vec3 evrimaBelly;
uniform vec3 evrimaMarkings;
uniform vec3 evrimaDisplay;
uniform vec3 evrimaDetail;
uniform vec3 evrimaTeeth;
uniform vec3 evrimaMouth;
uniform vec3 evrimaClaws;
`;
const decodePattern = /* glsl */`
vec3 evrimaDecode(vec3 mask) {
  // The exported material exposes IsFemale. Suppressing the male display
  // with the body colour is a preview approximation of the native graph.
  vec3 display = mix(evrimaDisplay, evrimaBody, evrimaIsFemale);
  vec3 low = mix(mix(evrimaBody, display, mask.r),
                 mix(evrimaBelly, evrimaDetail, mask.r), mask.g);
  vec3 high = mix(mix(evrimaFlank, evrimaMarkings, mask.r),
                  evrimaBody, mask.g);
  return mix(low, high, mask.b);
}
`;
const mapFragment = /* glsl */`
#ifdef USE_MAP
  if (evrimaEnabled > 0.5) {
    // Blend the decoded colours, not the RGB region identifiers.
    vec3 juvenile = evrimaDecode(texture2D(evrimaJuvenilePattern, vMapUv).rgb);
    vec3 skin;
    if (evrimaGrowth < evrimaJuvenilePoint) {
      vec3 hatchling = evrimaDecode(texture2D(evrimaHatchlingPattern, vMapUv).rgb);
      skin = mix(hatchling, juvenile, smoothstep(0.0, evrimaJuvenilePoint, evrimaGrowth));
    } else {
      vec3 adult = evrimaDecode(texture2D(evrimaAdultPattern, vMapUv).rgb);
      skin = mix(juvenile, adult, smoothstep(evrimaJuvenilePoint, 0.75, evrimaGrowth));
    }
    vec3 tmc = texture2D(evrimaTmc, vMapUv).rgb;
    skin = mix(skin, evrimaTeeth, tmc.r);
    skin = mix(skin, evrimaMouth, tmc.g);
    skin = mix(skin, evrimaClaws, tmc.b);
    vec3 rac = texture2D(evrimaRac, vMapUv).rgb;
    diffuseColor.rgb *= skin * (0.38 + 0.62 * rac.g * rac.b);
  } else {
    #include <map_fragment>
  }
#endif
`;

function solidTexture(value) {
  const t = new THREE.DataTexture(new Uint8Array([value,value,value,255]),1,1);
  t.colorSpace=THREE.NoColorSpace; t.needsUpdate=true;
  return t;
}
const stages=['adult','juvenile','hatchling'];
const paletteKeys={
  evrimaBody:'body',evrimaFlank:'flank',evrimaBelly:'underbelly',
  evrimaMarkings:'markings',evrimaDisplay:'maleDisplay',evrimaDetail:'detail',
  evrimaTeeth:'teeth',evrimaMouth:'mouth',evrimaClaws:'claws'
};

class SkinPreview {
  constructor(entry,renderer,url,palette) {
    this.entry=entry;this.renderer=renderer;this.url=url;
    this.loader=new THREE.TextureLoader();this.cache=new Map();this.disposed=false;
    this.black=solidTexture(0);this.white=solidTexture(255);
    this.uniforms={
      evrimaEnabled:{value:1},
      evrimaHatchlingPattern:{value:this.black},evrimaJuvenilePattern:{value:this.black},evrimaAdultPattern:{value:this.black},
      evrimaGrowth:{value:.75},evrimaJuvenilePoint:{value:.33},evrimaIsFemale:{value:0},
      evrimaRac:{value:this.white},evrimaTmc:{value:this.black},
      evrimaDetailNormal:{value:this.black},evrimaDetailScale:{value:1},evrimaDetailEnabled:{value:0}
    };
    for(const key of Object.keys(paletteKeys))this.uniforms[key]={value:new THREE.Vector3()};
    this.setPalette(palette);
  }
  setPalette(palette) {
    for(const [uniform,key] of Object.entries(paletteKeys))this.uniforms[uniform].value.fromArray(palette[key]);
  }
  texture(asset) {
    if(!asset||this.disposed)return Promise.resolve(null);
    if(!this.cache.has(asset.path)){
      const promise=this.loader.loadAsync(this.url(asset.path)).then(t=>{
        if(this.disposed){t.dispose();return null;}
        t.flipY=false;t.colorSpace=THREE.NoColorSpace;
        // Force upload before the growth control becomes interactive.
        this.renderer.initTexture(t);
        return t;
      }).catch(e=>{console.warn('Skin texture unavailable:',asset.name,e);return null;});
      this.cache.set(asset.path,promise);
    }
    return this.cache.get(asset.path);
  }
  async bodyMaterial() {
    if(this.entry.skinBindings)return {Textures:Object.fromEntries(Object.entries(this.entry.skinBindings).map(([k,v])=>[k,v.source])),Parameters:{Scalars:this.entry.skinScalars??{}}};
    if(!this.materialPromise){
      const asset=this.entry.materials.find(t=>/_body\.json$/i.test(t.name));
      this.materialPromise=asset?fetch(this.url(asset.path)).then(r=>{
        if(!r.ok)throw Error('Material HTTP '+r.status);return r.json();
      }).catch(()=>null):Promise.resolve(null);
    }
    return this.materialPromise;
  }
  async prepare(index) {
    const entry=this.entry, material=await this.bodyMaterial();
    if(this.disposed)return null;
    const textures=material?.Textures??{};
    const referenced=key=>{
      const path=entry.skinBindings?.[key]?.path;
      if(path){const exact=entry.textures.find(t=>t.path==='assets/'+path);if(exact)return exact;}
      const name=textures[key]?.split('.').pop()?.toLowerCase();
      return name?entry.textures.find(t=>stem(t).replace(/^Shared \/ /,'').toLowerCase()===name):null;
    };
    const normal=referenced('Base_NormalMap')??choose(entry,new RegExp('^T_'+entry.name+'_N$','i'))??choose(entry,/_N$/i);
    const rac=referenced('Base_RoughAlbedoCavityMap')??choose(entry,/_RAC$/i);
    const tmc=referenced('Base_Mask')??choose(entry,/(?:_Mask_TMC|_TMC|_MaskTMC)$/i)??choose(entry,/mouth[-_].*(?:claw|teeth)/i);
    const detail=referenced('Detail_NormalMap');
    const detailScale=Number(material?.Parameters?.Scalars?.Detail_Scale);
    const point=Number(material?.Parameters?.Scalars?.HatchlingToJuvenilePoint);
    const juvenilePoint=Number.isFinite(point)&&point>0&&point<.75?point:.33;
    const sources=stages.map(stage=>{
      const key=stage[0].toUpperCase()+stage.slice(1)+'_Base_ColorOverlay';
      return stage==='adult'?(choosePattern(entry,stage,index)??referenced(key)):(referenced(key)??choosePattern(entry,stage,index));
    });
    const [normalMap,racMap,tmcMap,detailMap,...maps]=await Promise.all([
      this.texture(normal),this.texture(rac),this.texture(tmc),this.texture(detail),...sources.map(t=>this.texture(t))
    ]);
    if(detailMap){detailMap.wrapS=detailMap.wrapT=THREE.RepeatWrapping;detailMap.needsUpdate=true;this.renderer.initTexture(detailMap);}
    if(this.disposed)return null;
    return {
      normalMap,racMap,tmcMap,detailMap,detailScale:Number.isFinite(detailScale)&&detailScale>0?detailScale:1,juvenilePoint,
      variants:Object.fromEntries(stages.map((stage,i)=>[stage,{map:maps[i],name:maps[i]?sources[i]?.name:null}]))
    };
  }
  install(material) {
    if(material.userData.role==='eyes'||material.userData.evrimaShader)return;
    const uniforms=this.uniforms;
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader=declarations+decodePattern+shader.fragmentShader
        .replace('#include <map_fragment>',mapFragment)
        .replace('#include <roughnessmap_fragment>',
          THREE.ShaderChunk.roughnessmap_fragment.replace('texelRoughness.g',
            '(evrimaEnabled > 0.5 ? texelRoughness.r : texelRoughness.g)'))
        .replace('#include <normal_fragment_maps>',THREE.ShaderChunk.normal_fragment_maps.replace(
          'mapN.xy *= normalScale;',`mapN.xy *= normalScale;
          if(evrimaEnabled > 0.5 && evrimaDetailEnabled > 0.5){
            vec3 detailN = texture2D(evrimaDetailNormal, vNormalMapUv * evrimaDetailScale).xyz * 2.0 - 1.0;
            mapN = normalize(vec3(mapN.xy + detailN.xy * 0.35,mapN.z * max(0.1,detailN.z)));
          }`));
    };
    material.customProgramCacheKey=()=> 'evrima-mask-v4-detail';
    material.userData.evrimaShader=true;
    material.needsUpdate=true;
  }
  setSex(female) {
    this.uniforms.evrimaIsFemale.value=female?1:0;
  }
  setGrowth(growth) {
    this.uniforms.evrimaGrowth.value=THREE.MathUtils.clamp(growth,0,1);
  }
  show(prepared,growth,materials,palette) {
    if(this.disposed||!prepared)return;
    const {adult,juvenile,hatchling}=prepared.variants;
    this.setPalette(palette);
    this.setGrowth(growth);
    this.uniforms.evrimaEnabled.value=1;
    this.uniforms.evrimaJuvenilePoint.value=prepared.juvenilePoint;
    this.uniforms.evrimaAdultPattern.value=adult.map??juvenile.map??hatchling.map??this.black;
    this.uniforms.evrimaJuvenilePattern.value=juvenile.map??adult.map??hatchling.map??this.black;
    this.uniforms.evrimaHatchlingPattern.value=hatchling.map??juvenile.map??adult.map??this.black;
    this.uniforms.evrimaRac.value=prepared.racMap??this.white;
    this.uniforms.evrimaTmc.value=prepared.tmcMap??this.black;
    this.uniforms.evrimaDetailNormal.value=prepared.detailMap??this.black;
    this.uniforms.evrimaDetailScale.value=prepared.detailScale;
    this.uniforms.evrimaDetailEnabled.value=prepared.detailMap?1:0;
    for(const mat of materials){
      const eye=mat.userData.role==='eyes';
      this.install(mat);
      mat.color.setRGB(...(eye?palette.eyes:[1,1,1]));
      const map=eye?null:this.black;
      const normal=eye?null:prepared.normalMap;
      const rough=eye?null:prepared.racMap;
      const changed=!!mat.map!==!!map || (mat.isMeshStandardMaterial &&
        (!!mat.normalMap!==!!normal || !!mat.roughnessMap!==!!rough));
      mat.map=map;
      if(mat.isMeshStandardMaterial){
        mat.normalMap=normal;mat.roughnessMap=rough;
        mat.roughness=eye?.38:.96;mat.metalness=0;
      }
      if(changed)mat.needsUpdate=true;
    }
    return adult.name;
  }
  disable(){this.uniforms.evrimaEnabled.value=0;}
  dispose(){
    this.disposed=true;this.black.dispose();this.white.dispose();
    for(const p of this.cache.values())p.then(t=>t?.dispose());
    this.cache.clear();
  }
}

return {sample,nativePatternIndex,patterns,choosePattern,SkinPreview};
})();

const {evaluateCurve,morphStage,visualGrowth,morphWeights} = (()=>{
// Evaluate extracted Unreal curve keys (linear, constant, unweighted cubic).
function evaluateCurve(keys,x){
  if(!keys?.length)return x;
  if(x<=keys[0].Time)return keys[0].Value;
  for(let i=1;i<keys.length;i++){
    const a=keys[i-1],b=keys[i],dt=b.Time-a.Time;
    if(x>b.Time||dt<=0)continue;
    const t=(x-a.Time)/dt;
    if(a.InterpMode==='RCIM_Constant')return a.Value;
    if(a.InterpMode==='RCIM_Cubic'&&(!a.TangentWeightMode||a.TangentWeightMode==='RCTWM_WeightedNone')&&(!b.TangentWeightMode||b.TangentWeightMode==='RCTWM_WeightedNone')){
      const t2=t*t,t3=t2*t;
      return (2*t3-3*t2+1)*a.Value+(t3-2*t2+t)*dt*(a.LeaveTangent??0)+(-2*t3+3*t2)*b.Value+(t3-t2)*dt*(b.ArriveTangent??0);
    }
    return a.Value+(b.Value-a.Value)*t;
  }
  return keys.at(-1).Value;
}
function morphStage(name){
  const n=name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase();
  if(/gore|wound|damage|injur|blood|corpse|death/.test(n))return 'hidden';
  if(/(?:^|_)female(?:_|$)|(?:^|_)male(?:_|$)/.test(n))return null;
  if(/elder|senior/.test(n))return 'elder';
  if(/hatch|hatcl|baby/.test(n))return 'hatchling';
  if(/sub_?adult|(?:^|_)sub(?:_|$)/.test(n))return 'subadult';
  if(/juvenile|juvie|(?:^|_)juv(?:_|$)/.test(n))return 'juvenile';
  if(/(?:^|_)adult(?:_|$)/.test(n))return 'adult';
  return null;
}
function visualGrowth(g,keys){
  if(!keys?.length||g>=.75)return g;
  const start=evaluateCurve(keys,0),end=evaluateCurve(keys,.75);
  if(end-start<1e-6)return g;
  return .75*Math.max(0,Math.min(1,(evaluateCurve(keys,g)-start)/(end-start)));
}
function morphWeights(available,g){
  const has=k=>available.has(k);
  const adult=has('adult')?'adult':null;
  const points=[[0,has('hatchling')?'hatchling':has('juvenile')?'juvenile':null],
                [.25,has('juvenile')?'juvenile':null]];
  if(has('subadult'))points.push([.5,'subadult']);
  points.push([.75,adult],[1,has('elder')?'elder':adult]);
  const result={hatchling:0,juvenile:0,subadult:0,adult:0,elder:0};
  g=Math.max(0,Math.min(1,g));
  for(let i=1;i<points.length;i++){
    const [lo,a]=points[i-1],[hi,b]=points[i];
    if(g>hi)continue;
    const t=(g-lo)/(hi-lo),w=t*t*(3-2*t);
    if(a)result[a]+=1-w;if(b)result[b]+=w;
    break;
  }
  return result;
}

return {evaluateCurve,morphStage,visualGrowth,morphWeights};
})();

const {ageAt,motionGroups,resolveMotion,motionBlend} = (()=>{
// Semantic locomotion groups, using the original sequence suffixes.
// Every selected motion retains its identity when changing growth.
const stages=['hatchling','juvenile','subadult','adult','elder'];
const definitions=[
  ['idle','Idle',['idle','idlestill','idle2']],
  ['walk','Walk',['walkf','walkfv3']],
  ['trot','Trot',['trotf']],
  ['run','Run',['runf','runfaggressive','runhopf']],
  ['swim','Swim',['swimf','surfaceswimf','swimsurfacef']],
  ['underwater','Underwater swim',['underwaterswimf']],
  ['swimidle','Swim idle',['swimidle']],
  ['glide','Glide',['glidef','glideforward']],
  ['quadidle','Ground idle',['quadidle']],
  ['quadwalk','Ground walk',['quadwalkf']],
  ['quadrun','Ground run',['quadrunf']]
];
function ageAt(growth) {
  return stages[growth<.25?0:growth<.5?1:growth<.75?2:growth<.875?3:4];
}
function motionGroups(clips) {
  const groups=[];
  for(const [id,label,aliases] of definitions){
    const variants=[];
    for(const [index,clip] of clips.entries()){
      const match=clip.name.toLowerCase().match(/^a_.+?_(hatchling|juvenile|subadult|adult|elder)_(.+)$/);
      if(!match)continue;
      const priority=aliases.indexOf(match[2].replaceAll('_',''));
      if(priority>=0)variants.push({index,age:match[1],priority});
    }
    if(variants.length)groups.push({id,label,variants});
  }
  return groups;
}
function resolveMotion(group,age) {
  if(!group?.variants.length)return null;
  const target=stages.indexOf(age);
  return [...group.variants].sort((a,b)=>
    Math.abs(stages.indexOf(a.age)-target)-Math.abs(stages.indexOf(b.age)-target)||
    a.priority-b.priority||stages.indexOf(b.age)-stages.indexOf(a.age)||a.index-b.index)[0];
}

const anchor={hatchling:0,juvenile:.25,subadult:.5,adult:.75,elder:1};
function motionBlend(group,growth){
  if(!group?.variants.length)return [];
  const variants=stages.map(age=>group.variants.filter(v=>v.age===age).sort((a,b)=>a.priority-b.priority||a.index-b.index)[0]).filter(Boolean);
  if(growth<=anchor[variants[0].age])return [{...variants[0],weight:1}];
  for(let i=1;i<variants.length;i++){
    const a=variants[i-1],b=variants[i],lo=anchor[a.age],hi=anchor[b.age];
    if(growth<=hi){
      const t=(growth-lo)/(hi-lo),w=t*t*(3-2*t);
      return [{...a,weight:1-w},{...b,weight:w}].filter(v=>v.weight>1e-6);
    }
  }
  return [{...variants.at(-1),weight:1}];
}

return {ageAt,motionGroups,resolveMotion,motionBlend};
})();

const {buildPostureFamilies,selectFamily,identify,planPosture} = (()=>{
// Plan posture changes using complete, real animation sets from the loaded GLB.
const aliases = {
  stand:['idle','idlestill','idle2','quadidle'],
  enter:['standtosit','quadstandtosit'], rest:['sitidle'],
  leave:['sittostand','quadsittostand'],
  sleep:['sittosleep'], sleeping:['sleepidle'], wake:['sleeptosit']
};
function buildPostureFamilies(clips) {
  const groups=new Map();
  for(const [index,clip] of clips.entries()){
    const name=clip.name.toLowerCase(), match=name.match(/^a_.+?_(adult|juvenile|hatchling|subadult)_(.+)$/);
    const age=match?.[1]??(/_sit_idle$/.test(name)?'adult':null);
    if(!age)continue;
    const suffix=(match?.[2]??'sit_idle').replaceAll('_','');
    if(!groups.has(age))groups.set(age,new Map());
    const group=groups.get(age);
    if(!group.has(suffix))group.set(suffix,index);
  }
  const families=[];
  for(const [age,group] of groups){
    const pick=keys=>keys.map(k=>group.get(k)).find(i=>i!==undefined);
    const family={age};
    for(const [role,keys] of Object.entries(aliases))family[role]=pick(keys);
    if(group.has('quadstandtosit')&&group.has('quadsittostand')){
      family.stand=pick(['quadidle','idle','idlestill']);
      family.enter=group.get('quadstandtosit');family.leave=group.get('quadsittostand');
    }
    const exists=k=>family[k]!==undefined;
    family.canRest=['stand','enter','rest','leave'].every(exists);
    family.canSleep=family.canRest&&['sleep','sleeping','wake'].every(exists);
    if(family.canRest)families.push(family);
  }
  return families;
}
function selectFamily(families,age,target){
  const capable=f=>target==='sleeping'?f.canSleep:f.canRest;
  return families.find(f=>f.age===age&&capable(f))??families.find(f=>f.age==='adult'&&capable(f))??families.find(capable);
}
function identify(families,index){
  for(const f of families)for(const [state,role] of [['standing','stand'],['resting','rest'],['sleeping','sleeping']])
    if(f[role]===index)return {state,family:f};
  return null;
}
function planPosture(f,from,to){
  if(!f?.canRest||!['standing','resting','sleeping'].includes(from)||!['standing','resting','sleeping'].includes(to)||
    ((from==='sleeping'||to==='sleeping')&&!f.canSleep))return null;
  const steps=[], once=role=>steps.push({index:f[role],once:true});
  if(from==='sleeping'&&to!=='sleeping'){once('wake');from='resting';}
  if(from==='standing'&&to!=='standing'){once('enter');from='resting';}
  if(from==='resting'&&to==='standing')once('leave');
  if(from==='resting'&&to==='sleeping')once('sleep');
  steps.push({index:f[{standing:'stand',resting:'rest',sleeping:'sleeping'}[to]],once:false});
  return steps;
}

return {buildPostureFamilies,selectFamily,identify,planPosture};
})();

const {decodeSkinCode,encodeSkinCode} = (()=>{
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
function decodeSkinCode(input){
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
function encodeSkinCode({species,pattern,variation,theme,colours,alpha={},extra,extraNames}){
  if(!/^[A-Za-z]+$/.test(species)||![pattern,variation,theme].every(digit))throw Error('Invalid skin-code header');
  const names=extraNames===undefined?schema(species,pattern):extraNames;
  const prefix=names===null?(extra??[]):names.map(name=>encodeColour(colours[name],alpha[name]??'FF'));
  if(prefix.some(x=>!validBlock(x))||prefix.length>5)throw Error('Invalid extra colour blocks');
  return species+pattern+variation+theme+[...prefix,...base.map(name=>encodeColour(colours[name],alpha[name]??'FF'))].join('');
}

return {decodeSkinCode,encodeSkinCode};
})();

const $ = id => document.getElementById(id);
const viewport = $('viewport'), status = $('status');
const fmt = n => new Intl.NumberFormat('en-GB').format(n);
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
let renderer, scene, camera, controls, grid, model, helper, mixer, action, clips = [], entries = [];
let selected, currentTexture, requestId = 0, textureRequest = 0, materialRequest = 0;
let skinPreview=null, preparedSkin=null, skinRequest=0, growthTargets=new Map(), baseScale=null;
let movements=[], activeMotion=null, animationAge=null, importedCode=null;
let motionActions=new Map();
let postureFamilies=[], postureFamily=null, postureState=null, postureTarget=null;
let postureQueue=[], postureFinished=false, fadingAction=null;
let palette=structuredClone(sample);
let sexTargets=[];
let materialSet = new Set(), meshes = [], playing = true, lastTick = performance.now(), loading = false;
const loader = new GLTFLoader(), textureLoader = new THREE.TextureLoader();
const assetURL = path => './' + path.split('/').map(encodeURIComponent).join('/');
function setStatus(text) { status.textContent = text; }
function enableModel(enabled) {
  for (const id of ['frame','rest','clip','motion','play','scrub','growth','sex']) $(id).disabled = !enabled;
  if(!enabled)for(const id of ['stand','sit','sleep'])$(id).disabled=true;
  else updatePostureButtons();
}
function setOptions(select, items, placeholder) {
  select.replaceChildren();
  if (placeholder) select.add(new Option(placeholder,''));
  for (const [value,label] of items) select.add(new Option(label,value));
  select.disabled = items.length === 0;
}
function clearTexture() {
  textureRequest++; skinRequest++; skinPreview?.disable();
  for (const mat of materialSet) { mat.map = null; mat.normalMap = null; mat.roughnessMap=null; mat.needsUpdate = true; }
  currentTexture?.dispose(); currentTexture = null;
}
function disposeModel() {
  clearTexture(); skinPreview?.dispose(); skinPreview=null; preparedSkin=null;
  if (mixer && model) { mixer.stopAllAction(); mixer.uncacheRoot(model); }
  mixer=null;action=null;clips=[];movements=[];motionActions.clear();activeMotion=null;animationAge=null;postureFamilies=[];postureFamily=null;postureState=null;postureTarget=null;
  postureQueue=[];postureFinished=false;fadingAction=null;$('loop').disabled=false;updatePostureButtons();
  if (helper) { scene.remove(helper); helper.geometry.dispose(); helper.material.dispose(); helper = null; }
  if (model) {
    scene.remove(model);
    const geometries = new Set();
    model.traverse(n => { if (n.geometry) geometries.add(n.geometry); if (n.isSkinnedMesh) n.skeleton.dispose(); });
    geometries.forEach(g => g.dispose());
    materialSet.forEach(m => m.dispose());
    model = null;
  }
  meshes = []; materialSet = new Set(); growthTargets=new Map(); sexTargets=[]; baseScale=null;
}
function makeMaterial(source) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(...palette.body), roughness: .94,
    metalness: 0, side: source.side, transparent: source.transparent, opacity: source.opacity,
    alphaTest: source.alphaTest, wireframe: $('wire').checked });
  mat.name=source.name; mat.userData.role=/eye/i.test(source.name)?'eyes':'body';
  if(mat.userData.role==='eyes'){mat.color.setRGB(...palette.eyes);mat.roughness=.38;}
  return mat;
}
function adoptModel(gltf) {
  model = gltf.scene; clips = gltf.animations; baseScale=model.scale.clone();
  const replacements = new Map();
  model.traverse(n => {
    if (!n.isMesh) return;
    meshes.push(n);
    const replacement = old => {
      if (!replacements.has(old)) replacements.set(old,makeMaterial(old));
      return replacements.get(old);
    };
    n.material = Array.isArray(n.material) ? n.material.map(replacement) : replacement(n.material);
  });
  for (const [old,mat] of replacements) { old.dispose(); materialSet.add(mat); }
  scene.add(model);
  mixer = new THREE.AnimationMixer(model);
  postureFamilies=buildPostureFamilies(clips);movements=motionGroups(clips);
  mixer.addEventListener('finished',e=>{if(e.action===action&&postureTarget)postureFinished=true;});
  helper = new THREE.SkeletonHelper(model); helper.visible = $('bones').checked; scene.add(helper);
}
function frameModel() {
  if (!model) return;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  if (box.isEmpty()) return;
  const centre = box.getCenter(new THREE.Vector3()), ext = box.getSize(new THREE.Vector3());
  const size = Math.max(ext.x, ext.y, ext.z, .01);
  const aspect = camera.aspect;
  const fit = size / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * Math.max(1,1/aspect) * 1.35;
  camera.position.copy(centre).add(new THREE.Vector3(1,.55,1.35).normalize().multiplyScalar(fit));
  camera.near = Math.max(size/1000,.001); camera.far = Math.max(size*100,fit*5); camera.updateProjectionMatrix();
  controls.target.copy(centre); controls.minDistance = size*.08; controls.maxDistance = size*30; controls.update();
  grid.position.set(centre.x,box.min.y,centre.z); grid.scale.setScalar(size*.22);
}
function syncTimeline() {
  const duration = action?.getClip().duration ?? 0;
  const t = action?.time ?? 0;
  $('current').textContent = t.toFixed(2) + ' s';
  $('duration').textContent = duration.toFixed(2) + ' s';
  $('scrub').max = Math.max(duration,.001); $('scrub').value = t;
  $('play').textContent = playing ? 'Pause' : 'Play';
}
function setLoop() {
  if(!action||postureTarget)return;
  for(const a of new Set([action,...motionActions.values()])){
    a.setLoop($('loop').checked?THREE.LoopRepeat:THREE.LoopOnce,$('loop').checked?Infinity:1);
    a.clampWhenFinished=!$('loop').checked;
  }
}
function familyFor(target){
  if(postureState==='resting'||postureState==='sleeping')return postureFamily;
  const age=ageAt(Number($('growth').value)/100);
  return selectFamily(postureFamilies,age,target);
}
function updatePostureButtons(){
  for(const [id,target] of [['stand','standing'],['sit','resting'],['sleep','sleeping']]){
    const f=familyFor(target),available=!!planPosture(f,postureState??'standing',target);
    $(id).disabled=!mixer||!!postureTarget||!available||postureState===target;
    $(id).setAttribute('aria-pressed',String(postureState===target));
  }
}
function clearMotionActions(keep=null){
  for(const a of motionActions.values())if(a!==keep)a.stop();
  motionActions.clear();
  if(keep)keep.stopFading().setEffectiveWeight(1).setEffectiveTimeScale(1);
}
function cancelPosture(){
  postureQueue=[];postureTarget=null;postureFinished=false;
  fadingAction?.action.stop();fadingAction=null;
  $('loop').disabled=false;
}
function advancePosture(){
  if(!postureTarget||!postureQueue.length)return;
  postureFinished=false;
  const step=postureQueue.shift(),previous=action;
  if(fadingAction){fadingAction.action.stop();fadingAction=null;}
  const next=mixer.clipAction(clips[step.index]).reset();
  next.setEffectiveTimeScale(1).setEffectiveWeight(1);
  next.setLoop(step.once?THREE.LoopOnce:THREE.LoopRepeat,step.once?1:Infinity);
  next.clampWhenFinished=step.once;
  next.play();
  if(previous&&previous!==next){
    const fade=Math.min(.18,clips[step.index].duration*.25);
    if(fade>0){previous.fadeOut(fade);next.fadeIn(fade);fadingAction={action:previous,end:mixer.time+fade};}
    else previous.stop();
  }
  action=next;playing=true;
  $('clip').value=String(step.index);$('motion').value='';$('loop').checked=!step.once;$('loop').disabled=step.once;
  $('scrub').disabled=step.once;$('play').disabled=false;
  if(!step.once){postureState=postureTarget;postureTarget=null;postureQueue=[];
    if(postureState==='standing'){activeMotion=movements.find(m=>m.variants.some(v=>v.index===step.index))?.id??null;$('motion').value=activeMotion??'';}
  }
  else postureState=null;
  syncTimeline();updatePostureButtons();
}
function requestPosture(target){
  if(!mixer||postureTarget)return;
  const f=familyFor(target),steps=planPosture(f,postureState??'standing',target);
  if(!steps)return;
  clearMotionActions(action);activeMotion=null;postureFamily=f;postureTarget=target;postureQueue=steps;advancePosture();
}
function startClip(index,{preserve=false,motion=null}={}) {
  if(!mixer||!clips[index])return;
  const previous=action,wasPlaying=playing;
  const phase=preserve&&previous?previous.time/Math.max(previous.getClip().duration,.001):0;
  if(preserve&&previous?.getClip()===clips[index])return;
  cancelPosture();clearMotionActions(previous);
  const found=identify(postureFamilies,index);
  postureState=found?.state??null;postureFamily=found?.family??null;
  activeMotion=motion;
  const next=mixer.clipAction(clips[index]).reset();
  next.time=Math.min(phase,1)*clips[index].duration;
  next.setEffectiveWeight(1).setEffectiveTimeScale(1);
  if(preserve&&previous&&previous!==next&&wasPlaying){
    const fade=Math.min(.18,clips[index].duration*.25);
    previous.fadeOut(fade);next.fadeIn(fade);fadingAction={action:previous,end:mixer.time+fade};
  }else if(previous&&previous!==next){previous.stop();}
  action=next;setLoop();action.play();playing=preserve?wasPlaying:true;
  $('motion').value=motion??'';$('clip').value=String(index);$('scrub').disabled=false;$('play').disabled=false;
  mixer.update(0);syncTimeline();updatePostureButtons();
}
function blendMotionGrowth(growth){
  if(!mixer||!activeMotion||postureTarget)return;
  const blend=motionBlend(movements.find(m=>m.id===activeMotion),growth);
  if(!blend.length)return;
  const primary=blend.reduce((a,b)=>b.weight>a.weight?b:a);
  const duration=blend.reduce((sum,v)=>sum+clips[v.index].duration*v.weight,0);
  const phase=action?THREE.MathUtils.clamp(action.time/Math.max(action.getClip().duration,.001),0,1):0;
  if(fadingAction){fadingAction.action.stop();fadingAction=null;}
  const wanted=new Set(blend.map(v=>v.index));
  for(const [index,a] of motionActions)if(!wanted.has(index)){a.stop();motionActions.delete(index);}
  if(action&&!blend.some(v=>clips[v.index]===action.getClip()))action.stop();
  for(const v of blend){
    let a=motionActions.get(v.index);
    if(!a){
      a=mixer.clipAction(clips[v.index]);
      if(a!==action)a.reset();
      a.play();motionActions.set(v.index,a);
    }
    a.stopFading().stopWarping();
    a.enabled=true;a.paused=false;
    a.time=phase*clips[v.index].duration;
    a.setEffectiveWeight(v.weight).setEffectiveTimeScale(clips[v.index].duration/Math.max(duration,.001));
  }
  action=motionActions.get(primary.index);
  setLoop();
  $('clip').value=String(primary.index);
  $('clipAge').textContent=blend.map(v=>v.age).join(' → ');
  postureState='standing';postureFamily=null;
  mixer.update(0);syncTimeline();
}
function selectMotion(id){
  const age=ageAt(Number($('growth').value)/100);
  const variant=resolveMotion(movements.find(m=>m.id===id),age);
  if(!variant)return;
  animationAge=age;startClip(variant.index,{motion:id});
  blendMotionGrowth(Number($('growth').value)/100);
}
function syncMotionGrowth(growth){
  if(postureTarget)return;
  const age=ageAt(growth);
  if(activeMotion){animationAge=age;blendMotionGrowth(growth);return;}
  if(age===animationAge)return;
  animationAge=age;
  if(postureState==='resting'||postureState==='sleeping'){
    const family=selectFamily(postureFamilies,age,postureState);
    const index=family?.[postureState==='resting'?'rest':'sleeping'];
    if(index!==undefined)startClip(index,{preserve:true});
  }
}
function restPose() {
  if(!mixer)return;
  cancelPosture();clearMotionActions();mixer.stopAllAction();action=null;playing=false;
  postureState=null;postureFamily=null;activeMotion=null;$('motion').value='';$('clipAge').textContent='';
  for(const mesh of meshes)if(mesh.isSkinnedMesh)mesh.pose();
  $('clip').value='';$('scrub').disabled=true;$('play').disabled=true;
  syncTimeline();updatePostureButtons();
}
function growthKind(name){return morphStage(name);}
function morphControls() {
  const all = new Map(); growthTargets=new Map(); sexTargets=[];
  for (const mesh of meshes) for (const [name,index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
    if (!all.has(name)) all.set(name,[]);
    all.get(name).push([mesh,index]);
  }
  $('morphCount').textContent = '('+all.size+')'; $('morphs').replaceChildren();
  for (const [name,targets] of all) {
    const kind=growthKind(name);
    if(kind==='hidden'){for(const [m,i] of targets)m.morphTargetInfluences[i]=0;continue;}
    // Only apply explicitly named sex morphs; never infer dimorphism from anatomy.
    const sex=sexMorphKind(name);
    if(sex&&!kind){sexTargets.push({sex,targets});continue;}
    if(kind){
      if(!growthTargets.has(kind))growthTargets.set(kind,[]);
      growthTargets.get(kind).push(...targets);continue;
    }
    const row = document.createElement('label'); row.className = 'morph';
    const label = document.createElement('span'); label.textContent = name;
    const input = document.createElement('input'); input.type = 'range';
    input.min = '0'; input.max = '1'; input.step = '.01'; input.value = targets[0][0].morphTargetInfluences[targets[0][1]];
    input.addEventListener('input',() => { for (const [mesh,i] of targets) mesh.morphTargetInfluences[i] = Number(input.value); });
    row.append(label,input); $('morphs').append(row);
  }
  if (!$('morphs').children.length) $('morphs').textContent = 'No additional non-growth morph targets.';
  $('growthInfo').textContent=growthTargets.size?'':'No growth morphs exported';
}
function sexMorphKind(name){
  const n=name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase();
  if(/(?:^|[^a-z])female(?:[^a-z]|$)/.test(n))return 'female';
  if(/(?:^|[^a-z])male(?:[^a-z]|$)/.test(n))return 'male';
  return null;
}
function updateSex(){
  const female=$('sex').value==='female';
  skinPreview?.setSex(female);
  // Preserve the saved male colour (including its native code) when previewing females.
  $('skin-maleDisplay').disabled=female;
  const mature=THREE.MathUtils.smoothstep(Number($('growth').value)/100,.25,.75);
  for(const {sex,targets} of sexTargets)
    for(const [mesh,i] of targets)mesh.morphTargetInfluences[i]=sex===$('sex').value?mature:0;
}
function updateGrowth() {
  if(!model)return;
  const value=Number($('growth').value),g=value/100;
  const stage=value<25?'hatchling':value<50?'juvenile':value<75?'subadult':value<87.5?'adult':'elder';
  const visual=visualGrowth(g,selected?.visualGrowthCurve);
  const weights=morphWeights(growthTargets,visual);
  for(const [kind,weight] of Object.entries(weights))
    for(const [mesh,i] of growthTargets.get(kind)??[])mesh.morphTargetInfluences[i]=weight;
  model.scale.copy(baseScale).multiplyScalar(.18+.82*Math.min(1,visual/.75));
  $('growthValue').textContent=value+'% · '+stage[0].toUpperCase()+stage.slice(1);
  skinPreview?.setGrowth(g);updateSex();
  syncMotionGrowth(g);
  updatePostureButtons();
}
function showSkinStage() {
  if(!model||!skinPreview||!preparedSkin)return;
  currentTexture?.dispose();currentTexture=null;
  skinPreview.setSex($('sex').value==='female');
  const name=skinPreview.show(preparedSkin,Number($('growth').value)/100,materialSet,palette);
  $('skinInfo').textContent=name?name.replace(/\.png$/i,''):'Base colour';
}
async function applyDefaultSkin() {
  if(!model||!skinPreview)return;
  const id=++skinRequest, preview=skinPreview;
  const prepared=await preview.prepare(Number($('pattern').value));
  if(id!==skinRequest||preview!==skinPreview||!prepared)return;
  preparedSkin=prepared;
  showSkinStage();
}
function configureSkin(entry){
  const options=patterns(entry);
  setOptions($('pattern'),options.map((p,i)=>[String(i),p.name.replace(/\.png$/i,'')]));
  const third=options.findIndex(t=>/pattern_?(?:adult_?)?3(?:\D|$)/i.test(t.name));
  $('pattern').value=String(third>=0?third:0);
  $('growth').value='75';
  importedCode=null;$('skinCodeError').textContent='';$('skinVariation').value='1';$('skinTheme').value='0';
}
function colourControls(){
  for(const [name,values] of Object.entries(sample)){
    const label=document.createElement('label');label.className='swatch';
    const title=document.createElement('span');title.textContent=name.replace(/([A-Z])/g,' $1');
    const input=document.createElement('input');input.type='color';input.id='skin-'+name;
    input.value='#'+new THREE.Color(...values).getHexString();
    input.addEventListener('input',()=>{palette[name]=new THREE.Color(input.value).toArray();showSkinStage();refreshSkinCode();});
    label.append(title,input);$('skinColours').append(label);
  }
}
function selectedNativePattern(){
  const p=patterns(selected??{textures:[]})[Number($('pattern').value)];
  return p?nativePatternIndex(p):null;
}
function refreshSkinCode(){
  if(!selected)return;
  const pattern=selectedNativePattern();
  if(pattern===null){
    $('skinCodeError').textContent='This texture has no verified native pattern index.';
    $('skinCode').value='';$('copySkin').disabled=true;return;
  }
  const variation=Number($('skinVariation').value),theme=Number($('skinTheme').value);
  const previous=importedCode?.species.toLowerCase()===selected.name.toLowerCase()&&importedCode.pattern===pattern&&importedCode.theme===theme?importedCode:null;
  try{
    $('skinCode').value=encodeSkinCode({species:selected.name,pattern,variation,theme,colours:palette,
      alpha:previous?.alpha,extra:previous?.extra,extraNames:previous?.extraNames});
    $('copySkin').disabled=false;
    $('skinCodeError').textContent=previous?.unknownExtras?'Extra native colour blocks retained; mapping unknown.':'Code format supported; game validation not checked.';
  }catch(e){$('skinCodeError').textContent=e.message;$('copySkin').disabled=true;}
}
async function importSkinCode(){
  try{
    const code=decodeSkinCode($('skinCode').value);
    const i=entries.findIndex(e=>e.name.toLowerCase()===code.species.toLowerCase());
    if(i<0)throw Error('Species not available in this export');
    const entry=entries[i],options=patterns(entry);
    const pattern=options.findIndex(t=>nativePatternIndex(t)===code.pattern);
    if(pattern<0)throw Error('No verified texture mapping for native pattern '+code.pattern);
    if(selected!==entry){$('species').value=String(i);await loadSpecies(i);}
    if(selected!==entry||!model)throw Error('Model unavailable');
    importedCode=code;
    for(const [key,value] of Object.entries(code.colours)){
      if(!(key in palette))continue;
      palette[key]=value;
      const input=$('skin-'+key);if(input)input.value='#'+new THREE.Color(...value).getHexString();
    }
    $('pattern').value=String(pattern);$('skinVariation').value=String(code.variation);$('skinTheme').value=String(code.theme);
    await applyDefaultSkin();refreshSkinCode();
  }catch(e){$('skinCodeError').textContent=e.message;}
}
function stats(entry) {
  const joints = new Set();
  let triangles = 0;
  for (const n of meshes) {
    if (n.isSkinnedMesh) for (const b of n.skeleton.bones) joints.add(b);
    const g = n.geometry; triangles += (g.index?.count ?? g.attributes.position.count)/3;
  }
  $('modelName').textContent = entry.name;
  $('triangles').textContent = fmt(Math.round(triangles));
  $('joints').textContent = fmt(joints.size); $('clipCount').textContent = fmt(clips.length);
  $('size').textContent = mb(entry.bytes); $('matCount').textContent = fmt(materialSet.size);
  $('download').href = assetURL(entry.model); $('download').download = entry.model.split('/').pop(); $('download').hidden = false;
}
function configureAssets(entry) {
  textureRequest++; materialRequest++; configureSkin(entry);
  setOptions($('textures'),entry.textures.map((t,i) => [String(i),t.name]),'Select texture');
  $('texCount').textContent = '('+entry.textures.length+')';
  $('texture').hidden = true; $('texture').removeAttribute('src'); $('texInfo').textContent = '';
  $('applyColour').disabled = $('applyNormal').disabled = true;
  setOptions($('materials'),entry.materials.map((t,i) => [String(i),t.name]),'Select material');
  $('materialInfo').hidden = true; $('materialInfo').textContent = '';
  setOptions($('metadata'),(entry.metadata??[]).map((t,i)=>[String(i),t.name]),'Select data');
  $('metadataInfo').hidden=true;$('metadataInfo').textContent='';
}
async function loadSpecies(index) {
  const id = ++requestId; const entry = entries[index];
  if (!entry) return;
  loading = true; enableModel(false); disposeModel(); selected = entry; configureAssets(entry);
  $('download').hidden = true; $('morphs').textContent = 'Loading…';
  setStatus('Loading '+entry.name+' · '+mb(entry.bytes));
  try {
    const preview=new SkinPreview(entry,renderer,assetURL,palette);skinPreview=preview;
    const index=Number($('pattern').value);
    const [gltf,prepared]=await Promise.all([
      loader.loadAsync(assetURL(entry.model),e => {
        if (id === requestId && e.total) setStatus('Loading '+entry.name+' · '+Math.floor(100*e.loaded/e.total)+'%');
      }),preview.prepare(index)
    ]);
    if (id !== requestId) {
      gltf.scene.traverse(n => { n.geometry?.dispose(); if (n.isSkinnedMesh) n.skeleton.dispose(); for (const m of [n.material].flat()) m?.dispose(); });
      return;
    }
    preparedSkin=prepared;
    adoptModel(gltf); stats(entry); morphControls(); updateSex(); showSkinStage();
    setOptions($('clip'),clips.map((clip,i) => [String(i),clip.name]),'Bind pose');
    setOptions($('motion'),movements.map(m=>[m.id,m.label]),'Raw / pose');
    enableModel(true); updateGrowth(); frameModel();
    if(movements.length)selectMotion(movements.find(m=>m.id==='idle')?.id??movements[0].id);
    else restPose();
    setStatus('');refreshSkinCode();
    if(index!==Number($('pattern').value))applyDefaultSkin();
    history.replaceState(null,'','#'+encodeURIComponent(entry.name));
  } catch (err) {
    if (id === requestId) setStatus('Model could not be loaded: '+err.message);
    console.error(err);
  } finally { if (id === requestId) loading = false; }
}
function selectedTexture() {
  return selected && $('textures').value !== '' ? selected.textures[Number($('textures').value)] : null;
}
async function applyTexture(kind) {
  const entry = selectedTexture(); if (!entry || !model) return;
  clearTexture();
  const id = ++textureRequest;
  try {
    const texture = await textureLoader.loadAsync(assetURL(entry.path));
    if (id !== textureRequest || !model) { texture.dispose(); return; }
    currentTexture = texture; texture.flipY = false;
    texture.colorSpace = kind === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.anisotropy = Math.min(8,renderer.capabilities.getMaxAnisotropy());
    for (const mat of materialSet) { mat[kind] = texture; if(kind==='map')mat.color.setRGB(1,1,1);mat.needsUpdate = true; }
  } catch (err) { setStatus('Texture could not be loaded: '+err.message); }
}
function applyMaterialMode() {
  const unlit = $('flat').checked, replaced = new Map();
  for (const old of materialSet) {
    const next = unlit ? new THREE.MeshBasicMaterial({color:old.color,map:old.map,side:old.side,wireframe:old.wireframe})
      : new THREE.MeshStandardMaterial({color:old.color,map:old.map,side:old.side,roughness:.82,wireframe:old.wireframe});
    next.name=old.name;next.userData={role:old.userData.role};replaced.set(old,next);
  }
  for (const mesh of meshes) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m=>replaced.get(m)) : replaced.get(mesh.material);
  materialSet.forEach(m => m.dispose()); materialSet = new Set(replaced.values()); showSkinStage();
}
function init() {
  renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5)); renderer.setClearColor(0x161d19);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .9;
  viewport.prepend(renderer.domElement);
  scene = new THREE.Scene();
  // Preview lighting, not a reconstruction of the game's environment.
  const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();
  scene.environment=pmrem.fromScene(room,.04).texture;scene.environmentIntensity=.38;
  room.dispose();pmrem.dispose();
  camera = new THREE.PerspectiveCamera(42,1,.01,1000); camera.position.set(6,3,8);
  controls = new OrbitControls(camera,renderer.domElement); controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xddeeff,0x444437,.8));
  const key = new THREE.DirectionalLight(0xfff3dc,1.6); key.position.set(4,7,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb4d7ff,.7); rim.position.set(-5,4,-6); scene.add(rim);
  grid = new THREE.GridHelper(10,20,0x5c7662,0x35473d); scene.add(grid);
  const resize = () => {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false); camera.aspect = w/h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(viewport); resize();
  renderer.domElement.addEventListener('webglcontextlost',e => {e.preventDefault(); setStatus('WebGL context lost; reload the page.');});
  let lastTimeline=0;
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now-lastTick)/1000,.1); lastTick = now;
    if (mixer && action && playing) {
      mixer.update(dt*Number($('speed').value));
      if(fadingAction&&mixer.time>=fadingAction.end){fadingAction.action.stop();fadingAction=null;}
      if(postureFinished){advancePosture();if(!postureTarget)syncMotionGrowth(Number($('growth').value)/100);}
      if (!postureTarget && !$('loop').checked && action?.paused){playing=false;syncTimeline();}
      else if(now-lastTimeline>=100){lastTimeline=now;syncTimeline();}
    }
    controls.update(); renderer.render(scene,camera);
  });
}
$('species').addEventListener('change',()=>loadSpecies(Number($('species').value)));
$('frame').addEventListener('click',frameModel); $('rest').addEventListener('click',restPose);
for(const [id,target] of [['stand','standing'],['sit','resting'],['sleep','sleeping']])$(id).addEventListener('click',()=>requestPosture(target));
$('grid').addEventListener('change',()=>grid.visible=$('grid').checked);
$('bones').addEventListener('change',()=>{if(helper)helper.visible=$('bones').checked;});
$('wire').addEventListener('change',()=>materialSet.forEach(m=>m.wireframe=$('wire').checked));
$('growth').addEventListener('input',updateGrowth);
$('sex').addEventListener('change',updateSex);
$('pattern').addEventListener('change',()=>{applyDefaultSkin();refreshSkinCode();});
$('skinVariation').addEventListener('change',refreshSkinCode);$('skinTheme').addEventListener('change',refreshSkinCode);
$('importSkin').addEventListener('click',importSkinCode);
$('copySkin').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('skinCode').value);}catch{$('skinCode').select();}});
colourControls();
$('flat').addEventListener('change',applyMaterialMode);
$('motion').addEventListener('change',()=>{if($('motion').value)selectMotion($('motion').value);else restPose();});
$('clip').addEventListener('change',()=>{if($('clip').value==='')restPose();else {$('clipAge').textContent='';startClip(Number($('clip').value));}});
$('play').addEventListener('click',()=>{if(!action)return;if(action.paused && !playing && action.time>=action.getClip().duration){if(activeMotion)selectMotion(activeMotion);else startClip(Number($('clip').value));return;}playing=!playing;syncTimeline();});
$('loop').addEventListener('change',setLoop);
$('scrub').addEventListener('input',()=>{if(!action)return;playing=false;action.paused=false;action.enabled=true;action.time=Number($('scrub').value);const phase=action.time/Math.max(action.getClip().duration,.001);for(const a of motionActions.values()){a.paused=false;a.enabled=true;a.time=phase*a.getClip().duration;}mixer.update(0);syncTimeline();});
$('textures').addEventListener('change',()=>{
  textureRequest++;
  const t = selectedTexture(), enabled = !!t;
  $('texture').hidden = !enabled;
  if(t){$('texture').src=assetURL(t.path);$('texInfo').textContent=t.name+' · '+t.width+' × '+t.height+(t.preview?' (resized preview)':'');}
  else {$('texture').removeAttribute('src');$('texInfo').textContent='';}
  $('applyColour').disabled=$('applyNormal').disabled=!enabled;
});
$('applyColour').addEventListener('click',()=>applyTexture('map'));
$('applyNormal').addEventListener('click',()=>applyTexture('normalMap'));
$('clearTexture').addEventListener('click',applyDefaultSkin);
$('materials').addEventListener('change',async()=>{
  const id=++materialRequest; const item=selected?.materials[Number($('materials').value)];
  $('materialInfo').hidden=$('materials').value===''||!item;
  if($('materialInfo').hidden)return;
  try{const r=await fetch(assetURL(item.path));if(!r.ok)throw Error(r.status);const data=await r.json();if(id===materialRequest)$('materialInfo').textContent=JSON.stringify(data,null,2);}
  catch(e){if(id===materialRequest)$('materialInfo').textContent='Could not load material: '+e.message;}
});
$('metadata').addEventListener('change',async()=>{
  const entry=selected, value=$('metadata').value, item=entry?.metadata?.[Number(value)], out=$('metadataInfo');
  out.hidden=value===''||!item;if(out.hidden)return;
  try{const response=await fetch(assetURL(item.path));if(!response.ok)throw Error(response.status);const data=await response.json();if(entry===selected&&value===$('metadata').value)out.textContent=JSON.stringify(data,null,2);}
  catch(e){if(entry===selected)out.textContent='Could not load data: '+e.message;}
});
try {
  init();
  const response = await fetch('./catalog.json',{cache:'no-cache'});
  if(!response.ok)throw Error('Catalog HTTP '+response.status);
  const catalog=await response.json();entries=catalog.species;
  $('build').textContent='Build '+catalog.build_id+' · '+entries.length+' species';
  setOptions($('species'),entries.map((entry,i)=>[String(i),entry.name]));
  const hash=decodeURIComponent(location.hash.slice(1));
  let index=entries.findIndex(e=>e.name.toLowerCase()===hash.toLowerCase());
  if(index<0)index=entries.findIndex(e=>e.name==='Carnotaurus');
  if(index<0)index=0;
  $('species').value=String(index);
  await loadSpecies(index);
} catch(err){setStatus('Viewer unavailable: '+err.message);console.error(err);}
