import * as THREE from 'three';

// Example player colours are linear RGB, not sRGB hex values.
export const sample = {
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
export const nativePatternIndex = t => {const n=stem(t).match(/pattern_?(?:adult_?)?(\d+)/i)?.[1];return n&&Number(n)>0?Number(n)-1:null;};
const patternNumber = t => (nativePatternIndex(t)??-1)+1;
export function patterns(entry) {
  return local(entry).filter(t=>/pattern/i.test(t.name) && !/palette|mask|hatch|hatcl|juv/i.test(t.name))
    .sort((a,b)=>patternNumber(a)-patternNumber(b)||a.name.localeCompare(b.name));
}
export function choosePattern(entry,stage,index) {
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

export class SkinPreview {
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
