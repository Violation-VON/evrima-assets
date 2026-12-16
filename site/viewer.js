import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {CameraFramer} from './camera.mjs';
import {disposeScene, prepareScene} from './model.mjs';

import {patterns} from './skin-renderer.mjs';
import {ageAt,morphStage,visualGrowth,morphWeights,scaleAt,adultGrowth,growthAnchors} from './growth.mjs';

import {$} from './ui.mjs';
import {createAnimationController} from './animation-controller.mjs';
import {createSkinController} from './skin-controller.mjs';
const viewport = $('viewport'), status = $('status');
const mb = n => (n / 1048576).toFixed(1) + ' MiB';
let renderer, scene, camera, controls, grid, model, selected, framer;
let entries = [];
let requestId = 0;
let growthTargets = new Map();
let sexTargets = [];
let baseScale = null;
let materialSet = new Set();
let meshes = [];
let posePreference = {motion: null, posture: null, variant: '', phase: 0, playing: false};
let lastTick = performance.now();

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const assetURL = path => './' + path.split('/').map(encodeURIComponent).join('/');
const animation = createAnimationController();
const skin = createSkinController({
  getEntries: () => entries,
  getModel: () => model,
  getMaterials: () => materialSet,
  assetURL,
});

function setStatus(text) { status.textContent = text; }
function enableModel(enabled) {
  for (const id of ['frame','rest','motion','variant','play','scrub','growth','sex']) $(id).disabled = !enabled;
  if(!enabled)for(const id of ['stand','sit','sleep'])$(id).disabled=true;
  else { $('motion').disabled = !animation.movements.length; $('variant').disabled = true; animation.updatePostureButtons(); }
}
function disposeModel() {
  skin.dispose();
  animation.dispose();
  if (model) {
    scene.remove(model);
    disposeScene(model, {textures: false});
    model = null;
  }
  meshes = []; materialSet = new Set(); growthTargets=new Map(); sexTargets=[]; baseScale=null;
}
function makeMaterial(source) {
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(...skin.palette.body), roughness: .94,
    metalness: 0, side: source.side, transparent: source.transparent, opacity: source.opacity,
    alphaTest: source.alphaTest });
  mat.name = source.name;
  mat.userData.role = selected.materialRoles?.[source.name.toLowerCase()] ?? (/eye/i.test(source.name) ? 'eyes' : 'body');
  if(mat.userData.role==='eyes'){mat.color.setRGB(...skin.palette.eyes);mat.roughness=.38;}
  return mat;
}
function adoptModel(gltf) {
  model = gltf.scene;
  const prepared = prepareScene(model, makeMaterial);
  meshes = prepared.meshes;
  materialSet = prepared.materials;
  baseScale = prepared.baseScale;
  scene.add(model);
  animation.attach(model, selected.animationClips ?? gltf.animations, meshes,
    async descriptor => (await loader.loadAsync(assetURL(descriptor.path))).animations[0]);

}
function frameModel(options) {
  framer.frame(model, animation.clips, animation.postureFamilies, animation.movements, options);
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
  skin.setSex(female);
  const mature=THREE.MathUtils.smoothstep(Number($('growth').value)/100,growthAnchors.juvenile,adultGrowth);
  for(const {sex,targets} of sexTargets)
    for(const [mesh,i] of targets)mesh.morphTargetInfluences[i]=sex===$('sex').value?mature:0;
}
function updateGrowth() {
  if(!model)return;
  const value=Number($('growth').value),g=value/100;
  const stage = ageAt(g);
  const prime=$('elderVariant').value==='prime';
  const visual=visualGrowth(g,selected?.visualGrowthCurve,prime);
  $('elderVariant').disabled=!growthTargets.has('elder')||g<=adultGrowth;
  const weights=morphWeights(growthTargets,visual,prime);
  for(const [kind,weight] of Object.entries(weights))
    for(const [mesh,i] of growthTargets.get(kind)??[])mesh.morphTargetInfluences[i]=weight;
  model.scale.copy(baseScale).multiplyScalar(scaleAt(g,selected?.scaleCurves,prime));
  $('growthValue').textContent=value+'% · '+(g>adultGrowth&&growthTargets.has('elder')?(prime?'Prime preview':'Frail preview'):stage[0].toUpperCase()+stage.slice(1));
  if (!selected?.scaleCurves) $('growthValue').textContent += ' · Native scale unavailable';
  skin.setGrowth(g);
  updateSex();
  animation.syncMotionGrowth(g).catch(console.error);
  animation.updatePostureButtons();
}
async function loadSpecies(index) {
  const id = ++requestId; const entry = entries[index];
  if (!entry) return;
  if (model) posePreference = animation.capturePose();
  const preference={...posePreference};
  enableModel(false);
  disposeModel();
  selected = entry;
  skin.configure(entry);
  setStatus('Loading '+entry.name+' · '+mb(entry.bytes));
  try {
    const {index, preparation} = skin.prepare(renderer);
    const [gltf,prepared]=await Promise.all([
      loader.loadAsync(assetURL(entry.model),e => {
        if(id===requestId)setStatus('Loading '+entry.name+' · '+Math.min(100,Math.max(0,Math.floor(100*e.loaded/Math.max(entry.bytes||e.total||1,1))))+'%');
      }), preparation
    ]);
    if (id !== requestId) {
      disposeScene(gltf.scene);
      return;
    }
    skin.setPrepared(prepared);
    adoptModel(gltf);
    morphControls();
    updateSex();
    skin.show();
    enableModel(true);
    updateGrowth();
    frameModel({keepZoom: true});
    await animation.restorePose(preference);
    if (id !== requestId) return;
    setStatus('');
    skin.refreshCode();
    if (index !== Number($('pattern').value)) skin.applyPattern();
    history.replaceState(null,'','#'+encodeURIComponent(entry.id));
  } catch (err) {
    if (id === requestId) {
      disposeModel();
      enableModel(false);
      setStatus('Model could not be loaded: ' + err.message);
    }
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
  camera = new THREE.PerspectiveCamera(32,1,.01,1000); camera.position.set(6,3,8);
  controls = new OrbitControls(camera,renderer.domElement); controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff,0x444444,.8));
  const key = new THREE.DirectionalLight(0xffffff,1.6); key.position.set(4,7,5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff,.7); rim.position.set(-5,4,-6); scene.add(rim);
  grid = new THREE.GridHelper(10,20,0x444444,0x262626); scene.add(grid);
  framer = new CameraFramer(camera, controls, grid);
  const resize = () => {
    const w = viewport.clientWidth, h = viewport.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w,h,false);camera.aspect=w/h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(viewport); resize();
  renderer.domElement.addEventListener('webglcontextlost',e => {e.preventDefault(); setStatus('WebGL context lost; reload the page.');});
  renderer.setAnimationLoop(now => {
    const dt = Math.min((now-lastTick)/1000,.1); lastTick = now;
    animation.tick(now, dt);
    controls.update();renderer.render(scene,camera);
  });
}
$('species').addEventListener('change',()=>loadSpecies(Number($('species').value)));
$('frame').addEventListener('click',()=>frameModel({reset:true,keepZoom:false}));
animation.bindControls();
$('growth').addEventListener('input',updateGrowth);
$('elderVariant').addEventListener('change',updateGrowth);
$('sex').addEventListener('change',updateSex);
skin.bindControls();
try {
  init();
  const response = await fetch('./catalog.json',{cache:'no-cache'});
  if(!response.ok)throw Error('Catalog HTTP '+response.status);
  const catalog = await response.json();
  entries = catalog.species.map(entry => ({
    ...entry,
    animationClips: catalog.shared.animationBanks?.[entry.animationBank] ?? undefined,
    textures: [...entry.textures, ...catalog.shared.textures.map(texture => ({...texture, shared: true}))],
  }));
  const speciesSelect=$('species');
  speciesSelect.replaceChildren();
  for(const native of [true,false]){
    const group=document.createElement('optgroup');group.label=native?'Native skin codes':'No native skin code';
    for(const [i,entry] of entries.entries()){
      const hasCode=patterns(entry).some(p=>p.adult&&p.nativeIndex!==null&&p.themes?.length);
      if(hasCode===native)group.append(new Option(entry.displayName ?? entry.name, String(i)));
    }
    if(group.children.length)speciesSelect.append(group);
  }
  speciesSelect.disabled=!entries.length;
  const hash=decodeURIComponent(location.hash.slice(1));
  let index = entries.findIndex(entry => entry.id.toLowerCase() === hash.toLowerCase());
  if (index < 0) index = entries.findIndex(entry => entry.name.toLowerCase() === hash.toLowerCase());
  if(index<0)index=0;
  $('species').value=String(index);
  await loadSpecies(index);
} catch(err){setStatus('Viewer unavailable: '+err.message);console.error(err);}
