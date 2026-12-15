import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = id => document.getElementById(id);
const viewport = $('viewport'), status = $('status');
const fmt = n => new Intl.NumberFormat('en-GB').format(n);
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
let renderer, scene, camera, controls, grid, model, helper, mixer, action, clips = [], entries = [];
let selected, currentTexture, requestId = 0, textureRequest = 0, materialRequest = 0;
let materialSet = new Set(), meshes = [], playing = true, lastTick = performance.now(), loading = false;
const loader = new GLTFLoader(), textureLoader = new THREE.TextureLoader();
const assetURL = path => './' + path.split('/').map(encodeURIComponent).join('/');
function setStatus(text) { status.textContent = text; }
function enableModel(enabled) {
  for (const id of ['frame','rest','clip','play','scrub']) $(id).disabled = !enabled;
}
function setOptions(select, items, placeholder) {
  select.replaceChildren();
  if (placeholder) select.add(new Option(placeholder,''));
  for (const [value,label] of items) select.add(new Option(label,value));
  select.disabled = items.length === 0;
}
function clearTexture() {
  textureRequest++;
  for (const mat of materialSet) { mat.map = null; mat.normalMap = null; mat.needsUpdate = true; }
  currentTexture?.dispose(); currentTexture = null;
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
  meshes = []; materialSet = new Set();
}
function makeMaterial(source) {
  const mat = new THREE.MeshStandardMaterial({ color: $('colour').value, roughness: .82,
    metalness: 0, side: source.side, transparent: source.transparent, opacity: source.opacity,
    alphaTest: source.alphaTest, wireframe: $('wire').checked });
  return mat;
}
function adoptModel(gltf) {
  model = gltf.scene; clips = gltf.animations;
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
function morphControls() {
  const all = new Map();
  for (const mesh of meshes) for (const [name,index] of Object.entries(mesh.morphTargetDictionary ?? {})) {
    if (!all.has(name)) all.set(name,[]);
    all.get(name).push([mesh,index]);
  }
  $('morphCount').textContent = '('+all.size+')';
  $('morphs').replaceChildren();
  if (!all.size) { $('morphs').textContent = 'No exported morph targets.'; return; }
  for (const [name,targets] of all) {
    const row = document.createElement('label'); row.className = 'morph';
    const label = document.createElement('span'); label.textContent = name;
    const input = document.createElement('input'); input.type = 'range';
    input.min = '0'; input.max = '1'; input.step = '.01'; input.value = targets[0][0].morphTargetInfluences[targets[0][1]];
    input.addEventListener('input',() => { for (const [mesh,i] of targets) mesh.morphTargetInfluences[i] = Number(input.value); });
    row.append(label,input); $('morphs').append(row);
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
  textureRequest++; materialRequest++;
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
    enableModel(true); frameModel();
    const idle = clips.findIndex(c => /_adult_idle$/i.test(c.name));
    if (clips.length) { $('clip').value = String(idle < 0 ? 0 : idle); startClip(Number($('clip').value)); }
    else restPose();
    setStatus('');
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
    for (const mat of materialSet) { mat[kind] = texture; mat.needsUpdate = true; }
  } catch (err) { setStatus('Texture could not be loaded: '+err.message); }
}
function applyMaterialMode() {
  const unlit = $('flat').checked, replaced = new Map();
  for (const old of materialSet) {
    const next = unlit ? new THREE.MeshBasicMaterial({color:old.color,map:old.map,side:old.side,wireframe:old.wireframe})
      : new THREE.MeshStandardMaterial({color:old.color,map:old.map,side:old.side,roughness:.82,wireframe:old.wireframe});
    replaced.set(old,next);
  }
  for (const mesh of meshes) mesh.material = Array.isArray(mesh.material) ? mesh.material.map(m=>replaced.get(m)) : replaced.get(mesh.material);
  materialSet.forEach(m => m.dispose()); materialSet = new Set(replaced.values());
}
function init() {
  renderer = new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.setClearColor(0x161d19);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  viewport.prepend(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42,1,.01,1000); camera.position.set(6,3,8);
  controls = new OrbitControls(camera,renderer.domElement); controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xddeeff,0x444437,2.1));
  const key = new THREE.DirectionalLight(0xfff3dc,3.1); key.position.set(4,7,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xb4d7ff,1.6); rim.position.set(-5,4,-6); scene.add(rim);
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
$('colour').addEventListener('input',()=>materialSet.forEach(m=>m.color.set($('colour').value)));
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
$('clearTexture').addEventListener('click',clearTexture);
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
