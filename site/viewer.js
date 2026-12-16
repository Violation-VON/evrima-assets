import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {retargetAnimations} from './retarget.mjs';
import animationRules from './animation-rules.json' with {type:'json'};
import {shouldGroundPose,groundCorrection} from './grounding.mjs';
import {fitDistance} from './framing.mjs';
import {colourNames,materialPalette,initialPalette,inputPalette,effectivePalette,mergeSelections} from './skin-palette.mjs';

import {nativePatternIndex,patterns,SkinPreview,installSkinTable} from './skin-renderer.mjs';

import {morphStage,visualGrowth,morphWeights} from './growth.mjs';

import {ageAt,motionGroups,resolveMotion,motionBlend} from './motion.mjs';

import {buildPostureFamilies,selectFamily,identify,planPosture} from './posture.mjs';

import {decodeSkinCode,encodeSkinCode} from './skin-code.mjs';

const $ = id => document.getElementById(id);
const viewport = $('viewport'), status = $('status');
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
let renderer, scene, camera, controls, grid, model, mixer, action, clips = [], entries = [];
let selected, requestId=0;
let skinPreview=null, preparedSkin=null, skinRequest=0, growthTargets=new Map(), baseScale=null;
let movements=[], activeMotion=null, animationAge=null, importedCode=null, activeVariant='';
let editingCode=false;
let motionActions=new Map();
let postureFamilies=[], postureFamily=null, postureState=null, postureTarget=null;
let postureQueue=[], postureFinished=false, fadingAction=null;
const selections={}; // User input overrides survive all species, pattern and theme changes.
let defaults={},palette=initialPalette(defaults);
let sexTargets=[];
let framePoints=null,frameZoom=1,lastDistance=0,lastAspect=0,groundOffset=0;
let posePreference={motion:null,posture:null,variant:'',phase:0,playing:false};
const defaultView=new THREE.Vector3(1,.34,1).normalize();
const lastDirection=new THREE.Vector3();
let materialSet = new Set(), meshes = [], playing = true, lastTick = performance.now();
const loader = new GLTFLoader();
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
function disposeModel() {
  skinRequest++;skinPreview?.dispose();skinPreview=null;preparedSkin=null;
  if (mixer && model) { mixer.stopAllAction(); mixer.uncacheRoot(model); }
  mixer=null;action=null;clips=[];movements=[];motionActions.clear();activeMotion=null;animationAge=null;postureFamilies=[];postureFamily=null;postureState=null;postureTarget=null;
  postureQueue=[];postureFinished=false;fadingAction=null;$('loop').disabled=false;updatePostureButtons();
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
function orbitFit(direction){
  const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize();
  const up=new THREE.Vector3().crossVectors(direction,right);
  return fitDistance(framePoints,right.toArray(),up.toArray(),direction.toArray(),
    THREE.MathUtils.degToRad(camera.fov),camera.aspect);
}
function fitOrbit(){
  if(!model||!framePoints)return;
  const direction=camera.position.clone().sub(controls.target);
  const distance=direction.length();
  direction.normalize();
  // OrbitControls changes radius only for manual zoom; angle-dependent
  // fitting changes it separately. Preserve the user's zoom multiplier.
  if(lastDistance>0)frameZoom*=distance/lastDistance;
  if(direction.distanceToSquared(lastDirection)>1e-10||camera.aspect!==lastAspect){
    const next=orbitFit(direction)*frameZoom;
    camera.position.copy(controls.target).addScaledVector(direction,next);
    lastDistance=next;lastDirection.copy(direction);lastAspect=camera.aspect;
  }else lastDistance=distance;
}
function frameModel({reset=false,keepZoom=true}={}){
  if(!model)return;
  model.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(model,true);
  if(box.isEmpty())return;
  const centre=box.getCenter(new THREE.Vector3()),point=new THREE.Vector3();
  const direction=framePoints&&!reset?camera.position.clone().sub(controls.target).normalize():defaultView.clone();
  if(!keepZoom)frameZoom=1;
  const points=new Float32Array(meshes.reduce((n,m)=>n+(m.geometry?.attributes.position?.count??0)*3,0));
  let offset=0;
  for(const mesh of meshes){
    for(let i=0;i<(mesh.geometry?.attributes.position?.count??0);i++){
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).sub(centre).toArray(points,offset);
      offset+=3;
    }
  }
  framePoints=points;
  const size=Math.max(box.getSize(new THREE.Vector3()).length(),.01);
  const fit=orbitFit(direction)*frameZoom;
  camera.position.copy(centre).addScaledVector(direction,fit);
  camera.near=Math.max(size/2000,.0001);camera.far=Math.max(size*100,fit*5);camera.updateProjectionMatrix();
  controls.target.copy(centre);controls.minDistance=size*.05;controls.maxDistance=Math.max(size*30,fit*2);controls.update();
  lastDistance=camera.position.distanceTo(controls.target);lastDirection.copy(direction);lastAspect=camera.aspect;
  grid.position.set(centre.x,0,centre.z);grid.scale.setScalar(size*.22);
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
function morphControls() {
  const all = new Map(); growthTargets=new Map(); sexTargets=[];
  for (const mesh of meshes) for (const [name,index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
    if (!all.has(name)) all.set(name,[]);
    all.get(name).push([mesh,index]);
  }

  for (const [name,targets] of all) {
    const kind=morphStage(name);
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
  skinPreview.setSex($('sex').value==='female');
  skinPreview.show(preparedSkin,Number($('growth').value)/100,materialSet,palette);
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
  enableModel(false); disposeModel(); selected = entry; editingCode=false; configureSkin(entry);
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
    const donor=entries.find(e=>e.id===animationRules.animationSources[entry.id]);
    if(donor){
        let source;
        try{
          source=await loader.loadAsync(assetURL(donor.model));
          if(id===requestId){
            const borrowed=retargetAnimations(source,gltf,entry.name);
            // Borrow a coherent posture family; retain the native clip separately.
            for(const native of gltf.animations)if(/_SleepIdle$/i.test(native.name))native.name=native.name.replace(/_SleepIdle$/i,'_NativeSleepIdle');
            gltf.animations=[...borrowed,...gltf.animations];
            $('animationNote').textContent='Locomotion and posture: retargeted '+donor.name+' preview.';
          }
        }catch(e){console.warn('Animation retarget unavailable',e);if(id===requestId)$('animationNote').textContent=donor.name+' retarget unavailable; native clips only.';}
        finally{if(source)source.scene.traverse(n=>{n.geometry?.dispose();if(n.isSkinnedMesh)n.skeleton.dispose();for(const m of [n.material].flat())m?.dispose();});}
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
  }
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
    renderer.setSize(w,h,false);camera.aspect=w/h;
    camera.updateProjectionMatrix();fitOrbit();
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
    controls.update();fitOrbit();renderer.render(scene,camera);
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
