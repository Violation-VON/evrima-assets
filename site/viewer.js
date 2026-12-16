import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {retargetAnimations} from './retarget.mjs';
import {shouldGroundPose,groundCorrection} from './grounding.mjs';
import {colourNames,materialPalette,initialPalette,inputPalette,effectivePalette,mergeSelections} from './skin-palette.mjs';

const {nativePatternIndex,patterns,choosePattern,SkinPreview,installSkinTable} = (()=>{

const local = entry => entry.textures.filter(t=>!t.name.startsWith('Shared / '));
const stem = t => t.name.replace(/\.png$/i,'');
let nativeRows={};
function installSkinTable(rows){nativeRows=rows??{};}
function textureReference(entry,ref){
  const name=ref?.ObjectName?.match(/'([^']+)'/)?.[1]??ref?.ObjectPath?.split('/').pop()?.split('.')[0];
  return name?entry.textures.find(t=>stem(t).replace(/^Shared \/ /,'').toLowerCase()===name.toLowerCase()):null;
}
function patterns(entry){
  const rows=Object.entries(nativeRows).find(([name])=>name.toLowerCase()===entry.name?.toLowerCase())?.[1]?.SpeciePatterns??[];
  if(rows.length)return rows.map((row,index)=>({name:row.Key.replace(/^Pattern(\d+)$/,'Pattern $1'),nativeIndex:index,row,adult:textureReference(entry,row.Value.Pattern?.AdultTexture)}));
  return local(entry).filter(t=>/pattern/i.test(t.name)&&!/palette|mask|hatch|hatcl|juv/i.test(t.name)).map(t=>({name:stem(t),adult:t,nativeIndex:null}));
}
function nativePatternIndex(t){return t?.nativeIndex??null;}
function choosePattern(entry,stage,index){
  const choice=patterns(entry)[index];
  if(stage==='adult')return choice?.adult;
  const key=stage[0].toUpperCase()+stage.slice(1)+'Texture';
  return textureReference(entry,choice?.row?.Value?.Pattern?.[key])??local(entry).find(t=>(stage==='hatchling'?/hatch|hatcl/i:/juv/i).test(t.name)&&/pattern/i.test(t.name));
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
uniform float evrimaMaskedTmc;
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
  // The six skin layers are RGB hues. A dim magenta (e.g. 140,0,140
  // on Stegosaurus plates) must not introduce red, blue and black layers
  // simply because its channels are below 1. Normalise non-black masks
  // before blending adjacent hues; retain a soft transition near black.
  float peak = max(mask.r, max(mask.g, mask.b));
  vec3 hue = mask / max(peak, 0.00001);
  vec3 display = mix(evrimaDisplay, evrimaBody, evrimaIsFemale);
  vec3 low = mix(mix(evrimaBody, display, hue.r),
                 mix(evrimaBelly, evrimaDetail, hue.r), hue.g);
  vec3 high = mix(mix(evrimaFlank, evrimaMarkings, hue.r),
                  evrimaBody, hue.g);
  return mix(evrimaBody, mix(low, high, hue.b), smoothstep(0.0, 16.0/255.0, peak));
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
    if (evrimaMaskedTmc > 0.5) {
      // Masked materials use secondary colours (magenta/cyan) on ordinary
      // skin. Only the excess of a primary channel identifies a TMC region.
      // Subtracting the competing channels preserves smooth mask boundaries.
      tmc = max(tmc - max(tmc.gbr, tmc.brg), vec3(0.0));
    }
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
// The cooked export exposes eye textures and material parameters, not the
// complete Unreal eye graph. Reconstruct the visible iris/pupil/sclera layers.
const eyeDeclarations=/* glsl */`
uniform sampler2D evrimaPupilMap;
uniform vec3 evrimaIrisPrimary;
uniform vec3 evrimaIrisSecondary;
uniform vec3 evrimaSclera;
uniform float evrimaIrisScale;
uniform float evrimaPupilScale;
uniform float evrimaIrisOutline;
`;
const eyeFragment=/* glsl */`
#ifdef USE_MAP
  vec2 centred=vMapUv-vec2(0.5);
  vec2 irisUv=centred/max(evrimaIrisScale,0.01)+vec2(0.5);
  vec3 irisDetail=texture2D(map,irisUv).rgb;
  float radius=length(irisUv-vec2(0.5));
  float irisMask=1.0-smoothstep(0.475,0.5,radius);
  float detail=clamp(irisDetail.g*2.0,0.0,1.0);
  vec3 iris=mix(evrimaIrisPrimary,evrimaIrisSecondary,detail);
  iris*=mix(0.45,1.0,clamp(irisDetail.r*2.0,0.0,1.0));
  iris*=mix(0.35,1.0,1.0-smoothstep(evrimaIrisOutline*0.5,0.5,radius));
  vec3 eye=mix(evrimaSclera,iris,irisMask);
  // The exported pupil masks have a neutral 0.5 exterior and a dark
  // pupil in the red channel; preserve each texture's native shape.
  vec2 pupilUv=centred/max(evrimaPupilScale,0.01)+vec2(0.5);
  float pupilSample=texture2D(evrimaPupilMap,pupilUv).r;
  float pupil=(1.0-smoothstep(0.05,0.40,pupilSample))*irisMask;
  diffuseColor.rgb*=mix(eye,vec3(0.002),pupil);
#else
  #include <map_fragment>
#endif
`;
function eyeColour(value,fallback){
  return value&&[value.R,value.G,value.B].every(Number.isFinite)?[value.R,value.G,value.B]:fallback;
}
function eyeScalar(value,fallback){
  return Number.isFinite(value)&&value>0?THREE.MathUtils.clamp(value,0.01,0.99):fallback;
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
      evrimaMaskedTmc:{value:entry.skinMasked?1:0},
      evrimaDetailNormal:{value:this.black},evrimaDetailScale:{value:1},evrimaDetailEnabled:{value:0}
    };
    for(const key of Object.keys(paletteKeys))this.uniforms[key]={value:new THREE.Vector3()};
    const colors=entry.eyeColors??{}, scalars=entry.eyeScalars??{};
    this.eyeUniforms={
      evrimaPupilMap:{value:this.white},
      evrimaIrisPrimary:{value:new THREE.Vector3(...palette.eyes)},
      evrimaIrisSecondary:{value:new THREE.Vector3(...eyeColour(colors.Color_Iris_Secondary,palette.eyes))},
      evrimaSclera:{value:new THREE.Vector3(...eyeColour(colors.Color_Sclera,[0.015,0.015,0.015]))},
      evrimaIrisScale:{value:eyeScalar(scalars.Iris_Scale,0.6)},
      evrimaPupilScale:{value:eyeScalar(scalars['Pupil Scale'],0.4)},
      evrimaIrisOutline:{value:eyeScalar(scalars.Iris_Outline_Scale,0.8)}
    };
    this.setPalette(palette);
  }
  setPalette(palette) {
    for(const [uniform,key] of Object.entries(paletteKeys))this.uniforms[uniform].value.fromArray(palette[key]);
    this.eyeUniforms.evrimaIrisPrimary.value.fromArray(palette.eyes);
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
      return choosePattern(entry,stage,index)??referenced(key);
    });
    const eyeReference=key=>{
      const name=entry.eyeTextures?.[key]?.split('.').pop()?.toLowerCase();
      return name?entry.textures.find(t=>stem(t).replace(/^Shared \/ /,'').toLowerCase()===name):null;
    };
    const [normalMap,racMap,tmcMap,detailMap,irisMap,pupilMap,...maps]=await Promise.all([
      this.texture(normal),this.texture(rac),this.texture(tmc),this.texture(detail),
      this.texture(eyeReference('Iris Texture')),this.texture(eyeReference('Pupil Texture')),
      ...sources.map(t=>this.texture(t))
    ]);
    if(detailMap){detailMap.wrapS=detailMap.wrapT=THREE.RepeatWrapping;detailMap.needsUpdate=true;this.renderer.initTexture(detailMap);}
    if(this.disposed)return null;
    return {
      normalMap,racMap,tmcMap,detailMap,irisMap,pupilMap,detailScale:Number.isFinite(detailScale)&&detailScale>0?detailScale:1,juvenilePoint,
      variants:Object.fromEntries(stages.map((stage,i)=>[stage,{map:maps[i],name:maps[i]?sources[i]?.name:null}]))
    };
  }
  installEye(material){
    if(material.userData.evrimaEyeShader)return;
    const uniforms=this.eyeUniforms;
    material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader=eyeDeclarations+shader.fragmentShader.replace('#include <map_fragment>',eyeFragment);
    };
    material.customProgramCacheKey=()=> 'evrima-eye-v1';
    material.userData.evrimaEyeShader=true;
    material.needsUpdate=true;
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
    material.customProgramCacheKey=()=> 'evrima-mask-v6-hue';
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
      const texturedEye=eye&&prepared.irisMap&&prepared.pupilMap;
      if(texturedEye){
        this.eyeUniforms.evrimaPupilMap.value=prepared.pupilMap;
        this.installEye(mat);
      }else this.install(mat);
      mat.color.setRGB(...(eye&&!texturedEye?palette.eyes:[1,1,1]));
      const map=eye?(texturedEye?prepared.irisMap:null):this.black;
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

return {nativePatternIndex,patterns,choosePattern,SkinPreview,installSkinTable};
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
function morphWeights(available,g,prime=true){
  const has=k=>available.has(k);
  const adult=has('adult')?'adult':null;
  const points=[[0,has('hatchling')?'hatchling':has('juvenile')?'juvenile':null],
                [.25,has('juvenile')?'juvenile':null]];
  if(has('subadult'))points.push([.5,'subadult']);
  points.push([.75,adult],[1,prime&&has('elder')?'elder':adult]);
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
  ['fly','Fly',['flyf','flightf','flyforward','flightforward','fly','flight','flapf','flap','flapforward','flyidle','flightidle']],
  ['glide','Glide',['glidef','glideforward','glideidle','glide']],
  ['nativesleep','Native sleep',['nativesleepidle']],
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
      if(priority>=0)variants.push({index,age:match[1],priority,suffix:match[2].replaceAll('_','')});
    }
    if(variants.length)groups.push({id,label,variants});
  }
  return groups;
}
function resolveMotion(group,age,preferred='') {
  if(!group?.variants.length)return null;
  const target=stages.indexOf(age);
  return [...group.variants].sort((a,b)=>
    Math.abs(stages.indexOf(a.age)-target)-Math.abs(stages.indexOf(b.age)-target)||
    Number(b.suffix===preferred)-Number(a.suffix===preferred)||a.priority-b.priority||stages.indexOf(b.age)-stages.indexOf(a.age)||a.index-b.index)[0];
}

const anchor={hatchling:0,juvenile:.25,subadult:.5,adult:.75,elder:1};
function motionBlend(group,growth,preferred=''){
  if(!group?.variants.length)return [];
  const variants=stages.map(age=>group.variants.filter(v=>v.age===age).sort((a,b)=>Number(b.suffix===preferred)-Number(a.suffix===preferred)||a.priority-b.priority||a.index-b.index)[0]).filter(Boolean);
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
let movements=[], activeMotion=null, animationAge=null, importedCode=null, activeVariant='';
let editingCode=false;
let motionActions=new Map();
let postureFamilies=[], postureFamily=null, postureState=null, postureTarget=null;
let postureQueue=[], postureFinished=false, fadingAction=null;
const selections={}; // User input overrides survive all species, pattern and theme changes.
let defaults={},palette=initialPalette(defaults);
let sexTargets=[];
let framed=false,frameRadius=0,groundOffset=0,posePreference={motion:null,posture:null,variant:'',phase:0,playing:false};
const defaultView=new THREE.Vector3(1,.20,.45).normalize();
let materialSet = new Set(), meshes = [], playing = true, lastTick = performance.now(), loading = false;
const loader = new GLTFLoader(), textureLoader = new THREE.TextureLoader();
const assetURL = path => './' + path.split('/').map(encodeURIComponent).join('/');
function setStatus(text) { status.textContent = text; }
function enableModel(enabled) {
  for (const id of ['frame','rest','motion','variant','play','scrub','growth','sex']) $(id).disabled = !enabled;
  if(!enabled)for(const id of ['stand','sit','sleep'])$(id).disabled=true;
  else { $('motion').disabled=!movements.length; $('variant').disabled=true; updatePostureButtons(); }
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
  meshes = []; materialSet = new Set(); growthTargets=new Map(); sexTargets=[]; baseScale=null;groundOffset=0;
}
function makeMaterial(source) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(...palette.body), roughness: .94,
    metalness: 0, side: source.side, transparent: source.transparent, opacity: source.opacity,
    alphaTest: source.alphaTest });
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
    // Animated/morphed meshes have stale cached bounding spheres in Three.js.
    // Cull individual triangles on the GPU, not entire moving body/eye meshes.
    if(n.isSkinnedMesh||n.morphTargetInfluences?.length)n.frustumCulled=false;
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

}
function orbitFit(radius){
  const halfY=THREE.MathUtils.degToRad(camera.fov/2);
  const halfX=Math.atan(Math.tan(halfY)*Math.max(camera.aspect,.01));
  // A sphere fitted against the smaller frustum angle stays visible at
  // every orbit azimuth/elevation around its centre.
  return Math.max(.01, radius)*1.06/Math.sin(Math.min(halfY,halfX));
}
function frameModel({reset=false,keepZoom=true}={}) {
  if(!model)return;
  model.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(model,true);
  if(box.isEmpty())return;
  const centre=box.getCenter(new THREE.Vector3()),point=new THREE.Vector3();
  let radiusSquared=0;
  // Actual posed vertices give a tighter orbit sphere than AABB corners.
  for(const mesh of meshes){
    const count=mesh.geometry?.attributes.position?.count??0;
    for(let i=0;i<count;i++){
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld);
      radiusSquared=Math.max(radiusSquared,point.distanceToSquared(centre));
    }
  }
  const size=Math.max(box.getSize(new THREE.Vector3()).length(),.01);
  const oldDistance=camera.position.distanceTo(controls.target);
  const zoom=framed&&frameRadius>0&&keepZoom?oldDistance/orbitFit(frameRadius):1;
  const direction=framed&&!reset?camera.position.clone().sub(controls.target).normalize():defaultView.clone();
  frameRadius=Math.max(Math.sqrt(radiusSquared)||size/2,.01);
  const fit=orbitFit(frameRadius)*zoom;
  camera.position.copy(centre).addScaledVector(direction,fit);
  camera.near=Math.max(size/2000,.0001);camera.far=Math.max(size*100,fit*5);camera.updateProjectionMatrix();
  controls.target.copy(centre);controls.minDistance=size*.05;controls.maxDistance=Math.max(size*30,fit*2);controls.update();
  grid.position.set(centre.x,0,centre.z);grid.scale.setScalar(size*.22);
  framed=true;
}
function groundPose(){
  if(!model)return;
  const grounded=shouldGroundPose({hasAction:!!action,motion:activeMotion,
    posture:postureState,transition:postureTarget});
  if(!grounded&&!groundOffset)return;
  // Remove only the previous preview correction before sampling the current
  // animated, morphed and scaled geometry. Never use the inspection pose's
  // bounds as a floor reference. The grid remains at world y=0.
  model.position.y-=groundOffset;groundOffset=0;
  if(grounded){
    model.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(model,true);
    if(!box.isEmpty())groundOffset=groundCorrection(box.min.y);
    model.position.y+=groundOffset;
  }
  model.updateMatrixWorld(true);
}
function capturePose(){
  return {motion:activeMotion,variant:activeVariant,posture:postureTarget??postureState,
    phase:action?action.time/Math.max(action.getClip().duration,.001):0,playing:!!action&&playing};
}
function restorePose(preference){
  restPose();
  const {motion,variant,posture,phase}=preference;
  if(motion&&movements.some(m=>m.id===motion))selectMotion(motion,variant);
  else if(posture){
    const f=selectFamily(postureFamilies,ageAt(Number($('growth').value)/100),posture);
    const index=f?.[{standing:'stand',resting:'rest',sleeping:'sleeping'}[posture]];
    if(index!==undefined)startClip(index);
  }
  if(action){
    for(const a of new Set([action,...motionActions.values()]))a.time=THREE.MathUtils.clamp(phase,0,.999)*a.getClip().duration;
    playing=preference.playing;mixer.update(0);syncTimeline();
  }
  groundPose();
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
  $('motion').value='';setOptions($('variant'),[],'Variant');$('loop').checked=!step.once;$('loop').disabled=step.once;
  $('scrub').disabled=step.once;$('play').disabled=false;
  if(!step.once){postureState=postureTarget;postureTarget=null;postureQueue=[];
    if(postureState==='standing'){const group=movements.find(m=>m.variants.some(v=>v.index===step.index));activeMotion=group?.id??null;$('motion').value=activeMotion??'';configureVariants(group,group?.variants.find(v=>v.index===step.index)?.suffix);}
  }
  else postureState=null;
  mixer.update(0);groundPose();syncTimeline();updatePostureButtons();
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
  $('motion').value=motion??'';$('scrub').disabled=false;$('play').disabled=false;
  mixer.update(0);groundPose();syncTimeline();updatePostureButtons();
}
function blendMotionGrowth(growth){
  if(!mixer||!activeMotion||postureTarget)return;
  const blend=motionBlend(movements.find(m=>m.id===activeMotion),growth,activeVariant);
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

  postureState='standing';postureFamily=null;
  mixer.update(0);groundPose();syncTimeline();
}
function configureVariants(group,preferred=''){
  const labels={idle:'Idle',idlestill:'Idle still',idle2:'Idle 2',walkf:'Walk',walkfv3:'Walk v3',runf:'Run',runfaggressive:'Aggressive run',runhopf:'Hop run',trotf:'Trot',swimf:'Swim',surfaceswimf:'Surface swim',swimsurfacef:'Surface swim (alternate)',underwaterswimf:'Underwater swim',swimidle:'Swim idle',glidef:'Glide',glideforward:'Glide forward',quadidle:'Ground idle',quadwalkf:'Ground walk',quadrunf:'Ground run'};
  const variants=[...new Set((group?.variants??[]).slice().sort((a,b)=>a.priority-b.priority).map(v=>v.suffix))];
  setOptions($('variant'),variants.map(v=>[v,labels[v]??v]),variants.length?undefined:'Variant');
  activeVariant=variants.includes(preferred)?preferred:variants[0]??'';
  $('variant').value=activeVariant;$('variant').disabled=variants.length<2;
}
function selectMotion(id,preferred=''){
  const age=ageAt(Number($('growth').value)/100),group=movements.find(m=>m.id===id);
  configureVariants(group,preferred);
  const variant=resolveMotion(group,age,activeVariant);
  if(!variant)return;
  animationAge=age;startClip(variant.index,{motion:id});blendMotionGrowth(Number($('growth').value)/100);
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
  postureState=null;postureFamily=null;activeMotion=null;$('motion').value='';setOptions($('variant'),[],'Variant');
  for(const mesh of meshes)if(mesh.isSkinnedMesh)mesh.pose();
  groundPose(); // Clear the animated correction; inspection remains ungrounded.
  $('scrub').disabled=true;$('play').disabled=true;
  syncTimeline();updatePostureButtons();
}
function growthKind(name){return morphStage(name);}
function morphControls() {
  const all = new Map(); growthTargets=new Map(); sexTargets=[];
  for (const mesh of meshes) for (const [name,index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
    if (!all.has(name)) all.set(name,[]);
    all.get(name).push([mesh,index]);
  }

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
  }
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
  const prime=$('elderVariant').value==='prime';
  $('elderVariant').disabled=!growthTargets.has('elder')||g<=.75;
  const weights=morphWeights(growthTargets,visual,prime);
  for(const [kind,weight] of Object.entries(weights))
    for(const [mesh,i] of growthTargets.get(kind)??[])mesh.morphTargetInfluences[i]=weight;
  model.scale.copy(baseScale).multiplyScalar(.18+.82*Math.min(1,visual/.75));
  $('growthValue').textContent=value+'% · '+(g>.75&&growthTargets.has('elder')?(prime?'Prime preview':'Frail preview'):stage[0].toUpperCase()+stage.slice(1));
  skinPreview?.setGrowth(g);updateSex();
  syncMotionGrowth(g);
  updatePostureButtons();
}
function showSkinStage() {
  if(!model||!skinPreview||!preparedSkin)return;
  currentTexture?.dispose();currentTexture=null;
  skinPreview.setSex($('sex').value==='female');
  const name=skinPreview.show(preparedSkin,Number($('growth').value)/100,materialSet,palette);

}
async function applyDefaultSkin() {
  if(!model||!skinPreview)return;
  const id=++skinRequest, preview=skinPreview;
  const prepared=await preview.prepare(Number($('pattern').value));
  if(id!==skinRequest||preview!==skinPreview||!prepared)return;
  preparedSkin=prepared;
  showSkinStage();
}
const codeSections={'male display':'maleDisplay',markings:'markings',flank:'flank',body:'body',underbelly:'underbelly',teeth:'teeth',mouth:'mouth',claws:'claws',accents:'detail',accent:'detail',detail:'detail',eyes:'eyes'};
function patternChoice(){return selected?patterns(selected)[Number($('pattern').value)]:null;}
function themeChoice(){return patternChoice()?.row?.Value?.Theme?.[Number($('skinTheme').value)];}
function themeRegions(theme=themeChoice()){
  return new Set((theme?.Value?.ColorsBySection??[]).map(c=>codeSections[c.Key.toLowerCase()]).filter(Boolean));
}
function syncColourInputs(){
  const inputs=inputPalette(defaults,selections);
  for(const key of colourNames)$('skin-'+key).value='#'+new THREE.Color(...inputs[key]).getHexString();
}
function optionalSections(theme=themeChoice()){
  const sections=themeRegions(theme);
  return ['detail','claws','mouth','teeth','eyes'].filter(k=>sections.has(k));
}
function updateThemes(preferred=0){
  const themes=patternChoice()?.row?.Value?.Theme??[];
  setOptions($('skinTheme'),themes.map((t,i)=>[String(i),t.Key]),themes.length?undefined:'Unavailable');
  if(themes.length)$('skinTheme').value=String(themes[preferred]?preferred:0);
  const regions=themeRegions();
  palette=effectivePalette(defaults,selections,regions);
  for(const name of colourNames)$('skin-'+name).parentElement.hidden=!regions.has(name);
  syncColourInputs();
}
function configureSkin(entry){
  const options=patterns(entry);
  setOptions($('pattern'),options.map((p,i)=>[String(i),p.name]));
  for(const option of $('pattern').options)if(!options[Number(option.value)]?.adult)option.disabled=true;
  const base=entry.skinBindings?.Adult_Base_ColorOverlay?.path;
  const preferred=options.findIndex(t=>base&&t.adult?.path==='assets/'+base),first=options.findIndex(t=>t.adult);
  $('pattern').value=String(preferred>=0?preferred:Math.max(0,first));
  defaults=materialPalette(entry);
  palette=initialPalette(defaults);
  $('skinDefaultNote').textContent=defaults.body?'':'Native material colours unavailable; showing a neutral preview.';
  importedCode=null;$('skinVariation').value='1';
  updateThemes();refreshSkinCode();
}
function colourControls(){
  for(const name of colourNames){
    const label=document.createElement('label');label.className='swatch';
    const title=document.createElement('span');title.textContent=name==='detail'?'Accents':name.replace(/([A-Z])/g,' $1');
    const input=document.createElement('input');input.type='color';input.id='skin-'+name;
    label.hidden=true;
    input.value='#ffffff';
    const update=()=>{if(label.hidden)return;selections[name]=new THREE.Color(input.value).toArray();palette=effectivePalette(defaults,selections,themeRegions());syncCodeFromControls();showSkinStage();};
    input.addEventListener('input',update);input.addEventListener('change',update);
    label.append(title,input);$('skinColours').append(label);
  }
}
function refreshSkinCode(){
  if(!selected||editingCode)return;
  $('skinCode').removeAttribute('aria-invalid');
  const pattern=nativePatternIndex(patternChoice()),output=$('skinCode'),error=$('skinCodeError');
  if(pattern===null||!themeChoice()){
    output.value='Native skin code unavailable for this pattern';$('copySkin').disabled=true;
    error.textContent='No matching native skin-table entry.';return;
  }
  const variation=Number($('skinVariation').value),theme=Number($('skinTheme').value);
  const previous=importedCode?.species.toLowerCase()===selected.name.toLowerCase()&&importedCode.pattern===pattern&&importedCode.theme===theme?importedCode:null;
  try{
    const alpha=Object.fromEntries(Object.entries(previous?.alpha??{}).filter(([key])=>themeRegions().has(key)));
    output.value=encodeSkinCode({species:selected.name,pattern,variation,theme,colours:palette,alpha,extra:previous?.extra,extraNames:previous?.extraNames===null?null:optionalSections()});
    $('copySkin').disabled=false;error.textContent=previous?.extraNames===null?'Extra colour blocks preserved.':'';
  }catch(e){output.value='Cannot encode current skin';error.textContent=e.message;$('copySkin').disabled=true;}
}
function syncCodeFromControls(){
  editingCode=false;
  refreshSkinCode();
}
function applyCodeValues(code,pattern,theme,sourceTheme,sameSpecies){
  $('pattern').value=String(pattern);updateThemes(theme);$('skinVariation').value=String(code.variation);
  const names=sourceTheme?optionalSections(sourceTheme):null;
  if(names&&names.length===code.extra.length){
    code.extraNames=names;
    for(let j=0;j<names.length;j++){
      code.colours[names[j]]=new THREE.Color('#'+code.extra[j].slice(0,6)).toArray();
      code.alpha[names[j]]=code.extra[j].slice(6,8);
    }
  }else if(!names&&code.extraNames!==null&&code.extraNames.length===code.extra.length){
    // Use only recognised codec fields when no source theme metadata is available.
  }else{
    code.extraNames=null;
    // Do not transfer optional colours inferred using an incompatible schema.
    for(const key of ['detail','claws','mouth','teeth','eyes'])delete code.colours[key];
  }
  const targetExtras=optionalSections();
  importedCode=sameSpecies?code:{...code,species:selected.name,pattern:nativePatternIndex(patternChoice()),theme,
    extraNames:targetExtras,extra:[]};
  // Import only explicitly represented, editable colours; never erase saved input values.
  const regions=themeRegions();
  const sourceRegions=sourceTheme?themeRegions(sourceTheme):new Set(Object.keys(code.colours));
  mergeSelections(selections,code.colours,new Set([...regions].filter(key=>sourceRegions.has(key))));
  palette=effectivePalette(defaults,selections,regions);
  syncColourInputs();
}
function editSkinCode(){
  editingCode=true;
  const field=$('skinCode'),error=$('skinCodeError');
  try{
    const code=decodeSkinCode(field.value);
    if(!selected)throw Error('Select a species first');
    const sameSpecies=code.species.toLowerCase()===selected.name.toLowerCase();
    const source=entries.find(e=>e.name.toLowerCase()===code.species.toLowerCase());
    const sourceTheme=source?patterns(source).find(t=>t.nativeIndex===code.pattern)?.row?.Value?.Theme?.[code.theme]:null;
    const options=patterns(selected);
    let pattern=options.findIndex(t=>t.nativeIndex===code.pattern&&t.adult);
    if(pattern<0){
      if(sameSpecies)throw Error('Pattern unavailable for '+selected.name);
      pattern=Number($('pattern').value);
    }
    const themes=options[pattern]?.row?.Value?.Theme??[];
    let theme=code.theme;
    if(!themes[theme]){
      if(sameSpecies)throw Error('Theme unavailable for this pattern');
      const current=Number($('skinTheme').value);
      theme=themes[current]?current:0;
    }
    if(!themes[theme])throw Error('No native skin table for '+selected.name);
    field.removeAttribute('aria-invalid');$('copySkin').disabled=false;
    const changed=Number($('pattern').value)!==pattern;
    applyCodeValues(code,pattern,theme,sourceTheme,sameSpecies);
    showSkinStage();
    if(changed)applyDefaultSkin();
    // Re-encode the rendered palette so omitted channels cannot retain stale code values.
    editingCode=false;refreshSkinCode();
  }catch(e){
    field.setAttribute('aria-invalid','true');
    $('copySkin').disabled=true;error.textContent=e.message;
  }
}
async function loadSpecies(index) {
  const id = ++requestId; const entry = entries[index];
  if (!entry) return;
  if(model)posePreference=capturePose();
  const preference={...posePreference};
  loading = true; enableModel(false); disposeModel(); selected = entry; editingCode=false; configureSkin(entry);
  $('animationNote').textContent='';
  setStatus('Loading '+entry.name+' · '+mb(entry.bytes));
  try {
    const preview=new SkinPreview(entry,renderer,assetURL,palette);skinPreview=preview;
    const index=Number($('pattern').value);
    const [gltf,prepared]=await Promise.all([
      loader.loadAsync(assetURL(entry.model),e => {
        if(id===requestId)setStatus('Loading '+entry.name+' · '+Math.min(100,Math.max(0,Math.floor(100*e.loaded/Math.max(entry.bytes||e.total||1,1))))+'%');
      }),preview.prepare(index)
    ]);
    if (id !== requestId) {
      gltf.scene.traverse(n => { n.geometry?.dispose(); if (n.isSkinnedMesh) n.skeleton.dispose(); for (const m of [n.material].flat()) m?.dispose(); });
      return;
    }
    if(entry.id==='baryonyx'){
      const donor=entries.find(e=>e.id==='allosaurus');
      if(donor){
        let source;
        try{
          source=await loader.loadAsync(assetURL(donor.model));
          if(id===requestId){
            const borrowed=retargetAnimations(source,gltf);
            // Borrow a coherent posture family; retain the native clip separately.
            for(const native of gltf.animations)if(/_SleepIdle$/i.test(native.name))native.name=native.name.replace(/_SleepIdle$/i,'_NativeSleepIdle');
            gltf.animations=[...borrowed,...gltf.animations];
            $('animationNote').textContent='Locomotion and posture: retargeted Allosaurus preview.';
          }
        }catch(e){console.warn('Baryonyx retarget unavailable',e);if(id===requestId)$('animationNote').textContent='Allosaurus retarget unavailable; native clips only.';}
        finally{if(source)source.scene.traverse(n=>{n.geometry?.dispose();if(n.isSkinnedMesh)n.skeleton.dispose();for(const m of [n.material].flat())m?.dispose();});}
      }
    }
    if(id!==requestId){gltf.scene.traverse(n=>{n.geometry?.dispose();if(n.isSkinnedMesh)n.skeleton.dispose();for(const m of [n.material].flat())m?.dispose();});return;}
    preparedSkin=prepared;
    adoptModel(gltf); morphControls(); updateSex(); showSkinStage();
    setOptions($('motion'),movements.map(m=>[m.id,m.label]),'Static pose');
    enableModel(true); updateGrowth(); restorePose(preference); frameModel({keepZoom:true});
    setStatus('');refreshSkinCode();
    if(index!==Number($('pattern').value))applyDefaultSkin();
    history.replaceState(null,'','#'+encodeURIComponent(entry.name));
  } catch (err) {
    if (id === requestId) setStatus('Model could not be loaded: '+err.message);
    console.error(err);
  } finally { if (id === requestId) loading = false; }
}
function init() {
  renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.5)); renderer.setClearColor(0x101010);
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
  scene.add(new THREE.HemisphereLight(0xffffff,0x444444,.8));
  const key = new THREE.DirectionalLight(0xffffff,1.6); key.position.set(4,7,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff,.7); rim.position.set(-5,4,-6); scene.add(rim);
  grid = new THREE.GridHelper(10,20,0x444444,0x262626); scene.add(grid);
  const resize = () => {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    const previousFit=framed?orbitFit(frameRadius):0;
    renderer.setSize(w,h,false);camera.aspect=w/h;
    if(previousFit>0)camera.position.sub(controls.target).multiplyScalar(orbitFit(frameRadius)/previousFit).add(controls.target);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(viewport); resize();
  renderer.domElement.addEventListener('webglcontextlost',e => {e.preventDefault(); setStatus('WebGL context lost; reload the page.');});
  let lastTimeline=0;
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now-lastTick)/1000,.1); lastTick = now;
    if (mixer && action && playing) {
      mixer.update(dt*Number($('speed').value));
      groundPose();
      if(fadingAction&&mixer.time>=fadingAction.end){fadingAction.action.stop();fadingAction=null;}
      if(postureFinished){advancePosture();if(!postureTarget)syncMotionGrowth(Number($('growth').value)/100);}
      if (!postureTarget && !$('loop').checked && action?.paused){playing=false;syncTimeline();}
      else if(now-lastTimeline>=100){lastTimeline=now;syncTimeline();}
    }
    controls.update(); renderer.render(scene,camera);
  });
}
$('species').addEventListener('change',()=>loadSpecies(Number($('species').value)));
$('frame').addEventListener('click',()=>frameModel({reset:true,keepZoom:false}));
$('rest').addEventListener('click',restPose);
for(const [id,target] of [['stand','standing'],['sit','resting'],['sleep','sleeping']])$(id).addEventListener('click',()=>requestPosture(target));

$('growth').addEventListener('input',()=>{updateGrowth();groundPose();});
$('elderVariant').addEventListener('change',()=>{updateGrowth();groundPose();});
$('sex').addEventListener('change',()=>{updateSex();groundPose();});
$('pattern').addEventListener('change',()=>{updateThemes();syncCodeFromControls();showSkinStage();applyDefaultSkin();});
$('skinVariation').addEventListener('input',syncCodeFromControls);$('skinTheme').addEventListener('change',()=>{updateThemes(Number($('skinTheme').value));syncCodeFromControls();showSkinStage();});
$('skinCode').addEventListener('input',editSkinCode);
$('copySkin').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('skinCode').value);}catch{$('skinCode').select();}});
colourControls();
$('motion').addEventListener('change',()=>{if($('motion').value)selectMotion($('motion').value);else restPose();});
$('variant').addEventListener('change',()=>{if(activeMotion)selectMotion(activeMotion,$('variant').value);});
$('play').addEventListener('click',()=>{if(!action)return;if(action.paused && !playing && action.time>=action.getClip().duration){if(activeMotion)selectMotion(activeMotion,activeVariant);else startClip(clips.indexOf(action.getClip()));return;}playing=!playing;syncTimeline();});
$('loop').addEventListener('change',setLoop);
$('scrub').addEventListener('input',()=>{if(!action)return;playing=false;action.paused=false;action.enabled=true;action.time=Number($('scrub').value);const phase=action.time/Math.max(action.getClip().duration,.001);for(const a of motionActions.values()){a.paused=false;a.enabled=true;a.time=phase*a.getClip().duration;}mixer.update(0);groundPose();syncTimeline();});
try {
  init();
  const response = await fetch('./catalog.json',{cache:'no-cache'});
  if(!response.ok)throw Error('Catalog HTTP '+response.status);
  const catalog=await response.json();entries=catalog.species;
  const table=entries.flatMap(e=>e.metadata??[]).find(m=>m.name.replace(/^Shared \/ /,'')==='DT_SkinDataList.json');
  if(table){try{const r=await fetch(assetURL(table.path));if(r.ok){const data=await r.json();installSkinTable(data.find(x=>x.Name==='DT_SkinDataList')?.Rows);}}catch(e){console.warn('Skin table unavailable',e);}}
  const speciesSelect=$('species');
  speciesSelect.replaceChildren();
  for(const native of [true,false]){
    const group=document.createElement('optgroup');group.label=native?'Native skin codes':'No native skin code';
    for(const [i,entry] of entries.entries()){
      const hasCode=patterns(entry).some(p=>p.adult&&p.nativeIndex!==null&&p.row?.Value?.Theme?.length);
      if(hasCode===native)group.append(new Option(entry.name,String(i)));
    }
    if(group.children.length)speciesSelect.append(group);
  }
  speciesSelect.disabled=!entries.length;
  const hash=decodeURIComponent(location.hash.slice(1));
  let index=entries.findIndex(e=>e.name.toLowerCase()===hash.toLowerCase());
  if(index<0)index=entries.findIndex(e=>e.name==='Carnotaurus');
  if(index<0)index=0;
  $('species').value=String(index);
  await loadSpecies(index);
} catch(err){setStatus('Viewer unavailable: '+err.message);console.error(err);}
