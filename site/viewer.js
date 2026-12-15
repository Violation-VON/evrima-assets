import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { sample, patterns, nativePatternIndex, SkinPreview } from './skin.js';
import {buildPostureFamilies,selectFamily,identify,planPosture} from './posture.mjs';
import {ageAt,motionGroups,resolveMotion,motionBlend} from './motions.mjs';
import {morphStage,visualGrowth,morphWeights} from './growth.mjs';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {decodeSkinCode,encodeSkinCode} from './skin-code.mjs';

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
