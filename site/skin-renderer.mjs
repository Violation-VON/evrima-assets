import * as THREE from 'three';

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
uniform float evrimaTwoColour;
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
  // Native two-colour patterns encode the underbelly in green and body
  // in cyan/neutral pixels. Red noise is not a third skin region.
  if (evrimaTwoColour > 0.5) {
    float peak = max(mask.g, mask.b);
    float belly = max(mask.g - mask.b, 0.0) / max(peak, 0.00001);
    return mix(evrimaBody, evrimaBelly, belly * smoothstep(0.0, 16.0/255.0, peak));
  }
  // Normalise non-black region hues before blending adjacent layers.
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
      evrimaEnabled:{value:1},evrimaTwoColour:{value:0},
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
  async prepare(index) {
    const entry=this.entry;
    if(this.disposed)return null;
    const referenced=key=>entry.textures.find(t=>t.path==='assets/'+entry.skinBindings?.[key]?.path);
    const normal=referenced('Base_NormalMap')??choose(entry,new RegExp('^T_'+entry.name+'_N$','i'))??choose(entry,/_N$/i);
    const rac=referenced('Base_RoughAlbedoCavityMap')??choose(entry,/_RAC$/i);
    const tmc=referenced('Base_Mask')??choose(entry,/(?:_Mask_TMC|_TMC|_MaskTMC)$/i)??choose(entry,/mouth[-_].*(?:claw|teeth)/i);
    const detail=referenced('Detail_NormalMap');
    const detailScale=Number(entry.skinScalars?.Detail_Scale);
    const point=Number(entry.skinScalars?.HatchlingToJuvenilePoint);
    const juvenilePoint=Number.isFinite(point)&&point>0&&point<.75?point:.33;
    const pattern=patterns(entry)[index]?.row?.Value;
    const sections=new Set((pattern?.Theme??[]).flatMap(t=>(t.Value?.ColorsBySection??[]).map(c=>c.Key.toLowerCase())));
    const twoColour=sections.size===2&&sections.has('body')&&sections.has('underbelly');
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
      normalMap,racMap,tmcMap,detailMap,irisMap,pupilMap,twoColour,detailScale:Number.isFinite(detailScale)&&detailScale>0?detailScale:1,juvenilePoint,
      variants:Object.fromEntries(stages.map((stage,i)=>[stage,maps[i]]))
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
    material.customProgramCacheKey=()=> 'evrima-mask-v7-two-colour';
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
    this.uniforms.evrimaTwoColour.value=prepared.twoColour?1:0;
    this.uniforms.evrimaJuvenilePoint.value=prepared.juvenilePoint;
    this.uniforms.evrimaAdultPattern.value=adult??juvenile??hatchling??this.black;
    this.uniforms.evrimaJuvenilePattern.value=juvenile??adult??hatchling??this.black;
    this.uniforms.evrimaHatchlingPattern.value=hatchling??juvenile??adult??this.black;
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
  }
  dispose(){
    this.disposed=true;this.black.dispose();this.white.dispose();
    for(const p of this.cache.values())p.then(t=>t?.dispose());
    this.cache.clear();
  }
}

export {nativePatternIndex,patterns,SkinPreview,installSkinTable};
