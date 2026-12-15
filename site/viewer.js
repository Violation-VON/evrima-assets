import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { sample, patterns, createSkin } from './skin.js';

const $ = id => document.getElementById(id);
const viewport = $('viewport'), status = $('status');
const fmt = n => new Intl.NumberFormat('en-GB').format(n);
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
let renderer, scene, camera, controls, grid, model, helper, mixer, action, clips = [], entries = [];
let selected, currentTexture, requestId = 0, textureRequest = 0, materialRequest = 0;
let skinResources=[], skinRequest=0, growthTargets=new Map(), growthStage='adult', baseScale=null;
let palette=structuredClone(sample);
let materialSet = new Set(), meshes = [], playing = true, lastTick = performance.now(), loading = false;
const loader = new GLTFLoader(), textureLoader = new THREE.TextureLoader();
const assetURL = path => './' + path.split('/').map(encodeURIComponent).join('/');
function setStatus(text) { status.textContent = text; }
function enableModel(enabled) {
  for (const id of ['frame','rest','clip','play','scrub','growth']) $(id).disabled = !enabled;
}
function setOptions(select, items, placeholder) {
  select.replaceChildren();
  if (placeholder) select.add(new Option(placeholder,''));
  for (const [value,label] of items) select.add(new Option(label,value));
  select.disabled = items.length === 0;
}
function clearTexture() {
  textureRequest++; skinRequest++;
  for (const mat of materialSet) { mat.map = null; mat.normalMap = null; mat.roughnessMap=null; mat.needsUpdate = true; }
  currentTexture?.dispose(); currentTexture = null; skinResources.forEach(t=>t.dispose()); skinResources=[];
}
function disposeModel() {
  clearTexture();
  if (mixer && model) { mixer.stopAllAction(); mixer.uncacheRoot(model); }
  mixer = null; action = null; clips = [];
  if (helper) { scene.remove(helper); helper.geometry.dispose(); helper.material.dispose(); helper = null; }
  if (model) {
    scene.remove(model);
    const geometries = new Set();
    model.traverse(n => { if (n.geometry) geometries.add(n.geometry); if (n.isSkinnedMesh) n.skeleton.dispose(); });
    geometries.forEach(g => g.dispose());
    materialSet.forEach(m => m.dispose());
    model = null;
  }
  meshes = []; materialSet = new Set(); growthTargets=new Map(); baseScale=null;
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
  if (!action) return;
  action.setLoop($('loop').checked ? THREE.LoopRepeat : THREE.LoopOnce, $('loop').checked ? Infinity : 1);
  action.clampWhenFinished = !$('loop').checked;
}
function startClip(index) {
  if (!mixer || !clips[index]) return;
  mixer.stopAllAction();
  action = mixer.clipAction(clips[index]); action.reset();
  setLoop(); action.play(); playing = true;
  $('scrub').disabled = false; $('play').disabled = false;
  mixer.update(0); syncTimeline();
}
function restPose() {
  if (!mixer) return;
  mixer.stopAllAction(); action = null; playing = false;
  for (const mesh of meshes) if (mesh.isSkinnedMesh) mesh.pose();
  $('clip').value = ''; $('scrub').disabled = true; $('play').disabled = true;
  syncTimeline();
}
function growthKind(name) {
  if(/gore|wound|damage|injur|blood|corpse|death/i.test(name))return 'hidden';
  if(/elder|senior/i.test(name))return 'elder';
  if(/hatch|hatcl|baby/i.test(name))return 'hatchling';
  if(/juvenile|juvie|(?:^|_)juv(?:_|$)/i.test(name))return 'juvenile';
  return null;
}
function morphControls() {
  const all = new Map(); growthTargets=new Map();
  for (const mesh of meshes) for (const [name,index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
    if (!all.has(name)) all.set(name,[]);
    all.get(name).push([mesh,index]);
  }
  $('morphCount').textContent = '('+all.size+')'; $('morphs').replaceChildren();
  for (const [name,targets] of all) {
    const kind=growthKind(name);
    if(kind==='hidden'){for(const [m,i] of targets)m.morphTargetInfluences[i]=0;continue;}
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
  $('growthInfo').textContent='Available growth morphs: '+([...growthTargets.keys()].join(', ')||'none');
}
function updateGrowth(selectAnimation=false) {
  if(!model)return;
  const value=Number($('growth').value),g=value/100;
  const stage=value<20?'hatchling':value<65?'juvenile':value<=100?'adult':'elder';
  const hasHatch=growthTargets.has('hatchling');
  const hatch=hasHatch?1-THREE.MathUtils.smoothstep(g,0,.25):0;
  const juvenile=(1-hatch)*(1-THREE.MathUtils.smoothstep(g,.25,1));
  const elder=THREE.MathUtils.smoothstep(g,1,1.25);
  for(const [kind,weight] of Object.entries({hatchling:hatch,juvenile,elder}))
    for(const [mesh,i] of growthTargets.get(kind)??[])mesh.morphTargetInfluences[i]=weight;
  // Normalised inspection scale, not the game's species-specific growth curve.
  model.scale.copy(baseScale).multiplyScalar(.18+.82*Math.min(1,g)+.12*elder);
  $('growthValue').textContent=value+'% · '+stage[0].toUpperCase()+stage.slice(1);
  if(stage!==growthStage){
    growthStage=stage;
    if(selectAnimation){
      const current=action?.getClip().name;
      const suffix=current?.match(/_(?:adult|juvenile|hatchling|elder)_(.+)$/i)?.[1];
      const next=clips.findIndex(c=>c.name.toLowerCase().includes('_'+stage+'_')&&suffix&&c.name.toLowerCase().endsWith('_'+suffix.toLowerCase()));
      const idle=clips.findIndex(c=>new RegExp('_'+stage+'_idle$','i').test(c.name));
      const i=next>=0?next:idle;
      if(action&&i>=0){$('clip').value=String(i);startClip(i);}
      applyDefaultSkin();
    }
  }
}
async function applyDefaultSkin() {
  if(!model||!selected)return;
  const id=++skinRequest, current=model, entry=selected;
  $('skinInfo').textContent='Preparing skin…';
  try{
    const skin=await createSkin(entry,growthStage,Number($('pattern').value),palette,assetURL);
    if(id!==skinRequest||current!==model){skin.owned.forEach(t=>t.dispose());return;}
    skinResources.forEach(t=>t.dispose());skinResources=skin.owned;
    currentTexture?.dispose();currentTexture=null;
    for(const mat of materialSet){
      const eye=mat.userData.role==='eyes';
      mat.color.setRGB(...(eye?palette.eyes:skin.map?[1,1,1]:palette.body));
      mat.map=eye?null:skin.map;
      if(mat.isMeshStandardMaterial){
        mat.normalMap=eye?null:skin.normalMap;mat.roughnessMap=eye?null:skin.roughnessMap;
        mat.roughness=eye?.38:.96;mat.metalness=0;
      }
      mat.needsUpdate=true;
    }
    $('skinInfo').textContent=skin.pattern?'Pattern: '+skin.pattern.replace(/\.png$/i,''):'No matching pattern; using base colour.';
  }catch(e){if(id===skinRequest)$('skinInfo').textContent='Skin preview failed: '+e.message;}
}
function configureSkin(entry){
  const options=patterns(entry);
  setOptions($('pattern'),options.map((p,i)=>[String(i),p.name.replace(/\.png$/i,'')]));
  const third=options.findIndex(t=>/pattern_?3(?:\D|$)/i.test(t.name));
  $('pattern').value=String(third>=0?third:0);
  $('growth').value='100';growthStage='adult';
}
function colourControls(){
  for(const [name,values] of Object.entries(sample)){
    const label=document.createElement('label');label.className='swatch';
    const title=document.createElement('span');title.textContent=name.replace(/([A-Z])/g,' $1');
    const input=document.createElement('input');input.type='color';
    input.value='#'+new THREE.Color(...values).getHexString();
    input.addEventListener('change',()=>{palette[name]=new THREE.Color(input.value).toArray();applyDefaultSkin();});
    label.append(title,input);$('skinColours').append(label);
  }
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
}
async function loadSpecies(index) {
  const id = ++requestId; const entry = entries[index];
  if (!entry) return;
  loading = true; enableModel(false); disposeModel(); selected = entry; configureAssets(entry);
  $('download').hidden = true; $('morphs').textContent = 'Loading…';
  setStatus('Loading '+entry.name+' · '+mb(entry.bytes));
  try {
    const gltf = await loader.loadAsync(assetURL(entry.model),e => {
      if (id === requestId && e.total) setStatus('Loading '+entry.name+' · '+Math.floor(100*e.loaded/e.total)+'%');
    });
    if (id !== requestId) {
      gltf.scene.traverse(n => { n.geometry?.dispose(); if (n.isSkinnedMesh) n.skeleton.dispose(); for (const m of [n.material].flat()) m?.dispose(); });
      return;
    }
    adoptModel(gltf); stats(entry); morphControls();
    setOptions($('clip'),clips.map((clip,i) => [String(i),clip.name]),'Rest pose');
    enableModel(true); updateGrowth(); frameModel();
    const idle = clips.findIndex(c => /_adult_idle$/i.test(c.name));
    if (clips.length) { $('clip').value = String(idle < 0 ? 0 : idle); startClip(Number($('clip').value)); }
    else restPose();
    setStatus(''); applyDefaultSkin();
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
    next.name=old.name;next.userData={...old.userData};replaced.set(old,next);
  }
  for (const mesh of meshes) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m=>replaced.get(m)) : replaced.get(mesh.material);
  materialSet.forEach(m => m.dispose()); materialSet = new Set(replaced.values()); applyDefaultSkin();
}
function init() {
  renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.setClearColor(0x161d19);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .9;
  viewport.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42,1,.01,1000); camera.position.set(6,3,8);
  controls = new OrbitControls(camera,renderer.domElement); controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xddeeff,0x444437,1.35));
  const key = new THREE.DirectionalLight(0xfff3dc,2.0); key.position.set(4,7,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb4d7ff,1.0); rim.position.set(-5,4,-6); scene.add(rim);
  grid = new THREE.GridHelper(10,20,0x5c7662,0x35473d); scene.add(grid);
  const resize = () => {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false); camera.aspect = w/h; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(viewport); resize();
  renderer.domElement.addEventListener('webglcontextlost',e => {e.preventDefault(); setStatus('WebGL context lost; reload the page.');});
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now-lastTick)/1000,.1); lastTick = now;
    if (mixer && action && playing) { mixer.update(dt*Number($('speed').value)); if (!$('loop').checked && action.paused) playing=false; syncTimeline(); }
    controls.update(); renderer.render(scene,camera);
  });
}
$('species').addEventListener('change',()=>loadSpecies(Number($('species').value)));
$('frame').addEventListener('click',frameModel); $('rest').addEventListener('click',restPose);
$('grid').addEventListener('change',()=>grid.visible=$('grid').checked);
$('bones').addEventListener('change',()=>{if(helper)helper.visible=$('bones').checked;});
$('wire').addEventListener('change',()=>materialSet.forEach(m=>m.wireframe=$('wire').checked));
$('growth').addEventListener('input',()=>updateGrowth(true));
$('growth').addEventListener('change',frameModel);
$('pattern').addEventListener('change',applyDefaultSkin);
colourControls();
$('flat').addEventListener('change',applyMaterialMode);
$('clip').addEventListener('change',()=>{if($('clip').value==='')restPose();else startClip(Number($('clip').value));});
$('play').addEventListener('click',()=>{if(!action)return;if(action.paused && !playing && action.time>=action.getClip().duration){startClip(Number($('clip').value));return;}playing=!playing;syncTimeline();});
$('loop').addEventListener('change',setLoop);
$('scrub').addEventListener('input',()=>{if(!action)return;playing=false;action.paused=false;action.enabled=true;action.time=Number($('scrub').value);mixer.update(0);syncTimeline();});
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
