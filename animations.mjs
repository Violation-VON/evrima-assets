// Merge raw-local UEFormat v10 skeletal animation samples into glTF 2.0 models.
// Axis conversion matches the pinned CUE4Parse Gltf writer exactly.
import { readFile, writeFile, readdir, rename, unlink } from 'node:fs/promises';
import { join, basename, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
globalThis.self ??= globalThis;
const base = join(process.env.EVRIMA_THREE, 'node_modules', 'three');
const { AnimationMixer, PropertyBinding, Matrix4, Vector3, Quaternion } =
  await import(pathToFileURL(join(base, 'build', 'three.module.js')).href);
const { GLTFLoader } =
  await import(pathToFileURL(join(base, 'examples', 'jsm', 'loaders', 'GLTFLoader.js')).href);
const check = (ok, message) => { if (!ok) throw Error(message); };

class Reader {
  constructor(buffer) { this.b = buffer; this.p = 0; }
  take(n) {
    check(Number.isSafeInteger(n) && n >= 0 && this.p + n <= this.b.length, 'Truncated UEFormat');
    const v = this.b.subarray(this.p, this.p + n); this.p += n; return v;
  }
  int() { return this.take(4).readInt32LE(); }
  float() { return this.take(4).readFloatLE(); }
  byte() { return this.take(1)[0]; }
  count() { const n = this.int(); check(n >= 0 && n <= 10000000, 'Invalid array size'); return n; }
  string() { return this.take(this.count()).toString('utf8'); }
  end() { check(this.p === this.b.length, 'Unexpected trailing UEFormat data'); }
}

async function readAnim(path) {
  const r = new Reader(await readFile(path));
  check(r.take(8).toString() === 'UEFORMAT' && r.string() === 'UEANIM', 'Invalid UEAnim header');
  check(r.byte() === 10, 'Unsupported UEAnim version');
  const name = r.string(); r.string(); // original object path
  check(r.byte() === 0, 'Expected uncompressed UEAnim');
  const attrs = new Map();
  for (let i = r.count(); i > 0; --i) {
    const key = r.string();
    check(!attrs.has(key), 'Duplicate UEAnim attribute');
    attrs.set(key, new Reader(r.take(r.count())));
  }
  r.end();
  const meta = attrs.get('METADATA'), raw = attrs.get('TRACKS');
  check(meta && raw, 'Missing UEAnim metadata or tracks');
  const frames = meta.int(), fps = meta.float();
  meta.string(); meta.byte(); meta.byte(); meta.int(); meta.end();
  // CUE4Parse resolves additive poses before serialising the tracks.
  check(frames > 0 && frames <= 1000000 && Number.isFinite(fps) && fps > 0, 'Invalid clip duration');
  const tracks = new Map();
  for (let i = raw.count(); i > 0; --i) {
    const bone = raw.string().toLowerCase();
    check(!tracks.has(bone), 'Duplicate animation bone: ' + bone);
    const channels = [];
    for (const width of [3, 4, 3]) {
      const keys = [];
      for (let n = raw.count(); n > 0; --n)
        keys.push([raw.int(), Array.from({length: width}, () => raw.float())]);
      channels.push(keys);
    }
    tracks.set(bone, channels);
  }
  raw.end();
  return { name, frames, fps, tracks };
}

async function openGlb(path) {
  const b = await readFile(path);
  check(b.toString('ascii', 0, 4) === 'glTF' && b.readUInt32LE(4) === 2 &&
        b.readUInt32LE(8) === b.length, 'Invalid GLB header: ' + path);
  const chunks = new Map();
  for (let p = 12; p < b.length;) {
    const n = b.readUInt32LE(p), type = b.readUInt32LE(p + 4); p += 8;
    check(n % 4 === 0 && p + n <= b.length && !chunks.has(type), 'Invalid GLB chunk');
    chunks.set(type, b.subarray(p, p + n)); p += n;
  }
  const doc = JSON.parse(chunks.get(0x4e4f534a).toString('utf8'));
  check(doc.buffers?.length === 1 && !doc.buffers[0].uri, 'Expected one embedded glTF buffer');
  const blob = chunks.get(0x004e4942);
  check(blob && blob.length >= doc.buffers[0].byteLength, 'Missing GLB binary data');
  return { doc, parts: [blob.subarray(0, doc.buffers[0].byteLength)], length: doc.buffers[0].byteLength };
}

function pad(state) {
  const n = (4 - state.length % 4) % 4;
  if (n) { state.parts.push(Buffer.alloc(n)); state.length += n; }
}
function accessor(state, values, width, time = false) {
  const {doc} = state;
  pad(state);
  const b = Buffer.alloc(values.length * width * 4);
  let p = 0;
  for (const row of values) for (const x of row) { b.writeFloatLE(x,p); p += 4; }
  const views = doc.bufferViews ??= [], accessors = doc.accessors ??= [];
  views.push({ buffer: 0, byteOffset: state.length, byteLength: b.length });
  state.parts.push(b); state.length += b.length;
  const item = { bufferView: views.length - 1, componentType: 5126,
    count: values.length, type: {1:'SCALAR',3:'VEC3',4:'VEC4'}[width] };
  if (time) { item.min = [b.readFloatLE(0)]; item.max = [b.readFloatLE(b.length - 4)]; }
  accessors.push(item);
  return accessors.length - 1;
}
const equal = (a,b) => a.length === b.length && a.every((v,i) => v === b[i]);
function samples(keys, kind, frames) {
  const mapped = new Map();
  let prev;
  for (const [frame, value] of keys) {
    check(frame >= 0 && frame < frames && value.every(Number.isFinite), 'Invalid animation sample');
    const [x,y,z,w] = value;
    let v;
    if (kind === 'rotation') {
      const length = Math.hypot(x,y,z,w);
      check(length > 1e-8, 'Invalid bone quaternion');
      v = [x/length,z/length,y/length,-w/length];
      if (prev && prev.reduce((dot,a,i) => dot + a*v[i],0) < 0) v = v.map(x => -x);
    } else {
      const k = kind === 'translation' ? 0.01 : 1;
      v = [x*k,z*k,y*k];
    }
    mapped.set(frame,v); prev = v;
  }
  const rows = [...mapped].sort((a,b) => a[0]-b[0]);
  if (!rows.length) return rows;
  if (rows[0][0] !== 0) rows.unshift([0,rows[0][1]]);
  rows.push([frames,rows.at(-1)[1]]);
  // Drop only interior identical samples; retain both ends of each held value.
  return rows.filter((row,i) => !i || i === rows.length-1 ||
    !equal(rows[i-1][1],row[1]) || !equal(row[1],rows[i+1][1]));
}
function makeTRS(node) {
  if (!node.matrix) return;
  const m = new Matrix4().fromArray(node.matrix);
  const t = new Vector3(), q = new Quaternion(), s = new Vector3();
  m.decompose(t,q,s);
  const re = new Matrix4().compose(t,q,s).toArray();
  check(re.every((v,i) => Number.isFinite(v) && Math.abs(v-node.matrix[i]) <= 1e-4*Math.max(1,Math.abs(node.matrix[i]))),
    'Non-TRS bone transform');
  delete node.matrix;
  node.translation = t.toArray(); node.rotation = q.toArray(); node.scale = s.toArray();
}
function addClip(state, anim, joints, roots) {
  const {doc} = state;
  const matched = [...anim.tracks.keys()].filter(b => joints.has(b)).sort();
  check(matched.length && matched.some(b => roots.has(joints.get(b))), 'Skeleton mismatch: ' + anim.name);
  const clip = { name: anim.name, channels: [], samplers: [] }, times = new Map();
  for (const bone of matched) {
    const node = joints.get(bone);
    makeTRS(doc.nodes[node]);
    for (const [i,kind] of ['translation','rotation','scale'].entries()) {
      const keys = samples(anim.tracks.get(bone)[i],kind,anim.frames);
      if (!keys.length) continue;
      const frames = keys.map(k => k[0]), key = frames.join(',');
      if (!times.has(key)) times.set(key,accessor(state,frames.map(f => [f/anim.fps]),1,true));
      const output = accessor(state,keys.map(k => k[1]),kind === 'rotation' ? 4 : 3);
      clip.channels.push({ sampler: clip.samplers.length, target: {node,path:kind} });
      clip.samplers.push({ input:times.get(key),output,interpolation:'LINEAR' });
    }
  }
  check(clip.channels.length, 'No animation channels: ' + anim.name);
  if (matched.length !== anim.tracks.size || matched.length !== joints.size)
    console.log(anim.name + ': matched ' + matched.length + '/' + anim.tracks.size +
      ' animation bones (' + joints.size + ' mesh joints)');
  return clip;
}
function encodeGlb(state) {
  const {doc} = state;
  doc.buffers[0].byteLength = state.length;
  pad(state);
  let raw = Buffer.from(JSON.stringify(doc));
  raw = Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,0x20)]);
  const header = Buffer.alloc(20), binHeader = Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2,4);
  header.writeUInt32LE(20+raw.length+8+state.length,8);
  header.writeUInt32LE(raw.length,12); header.write('JSON',16);
  binHeader.writeUInt32LE(state.length,0); binHeader.writeUInt32LE(0x004e4942,4);
  return Buffer.concat([header,raw,binHeader,...state.parts]);
}

async function verifyGlb(buffer, expected) {
  const input = buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength);
  const {scene,animations} = await new GLTFLoader().parseAsync(input,'');
  const skins = [];
  scene.traverse(n => { if (n.isSkinnedMesh) skins.push(n); });
  check(skins.length && animations.length === expected, 'Three.js model or clip count mismatch');
  const mixer = new AnimationMixer(scene);
  for (const clip of animations) {
    check(clip.validate() && clip.duration > 0,'Invalid Three.js clip: '+clip.name);
    for (const track of clip.tracks) {
      const binding = PropertyBinding.parseTrackName(track.name);
      const target = PropertyBinding.findNode(scene,binding.nodeName);
      check(target?.isBone && target[binding.propertyName] !== undefined,'Unbound track: '+track.name);
    }
    const action = mixer.clipAction(clip).play();
    for (const fraction of [0,0.5,0.99]) {
      mixer.setTime(clip.duration*fraction);
      scene.updateMatrixWorld(true);
      for (const mesh of skins) {
        mesh.skeleton.update();
        check(mesh.skeleton.boneMatrices.every(Number.isFinite),'Non-finite pose: '+clip.name);
      }
    }
    action.stop(); mixer.uncacheClip(clip);
  }
  mixer.uncacheRoot(scene);
}

async function* walk(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const p = join(dir,entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else yield p;
  }
}
function species(path) {
  const parts = path.split(sep), i = parts.findIndex(p => p.toLowerCase() === 'dinosaurs');
  check(i >= 0 && i+1 < parts.length,'Unexpected asset path: '+path);
  return parts[i+1].toLowerCase();
}
const models = new Map(), clips = new Map();
for await (const path of walk(process.argv[2])) {
  if (path.endsWith('.glb')) {
    const key = species(path);
    check(!models.has(key),'Multiple primary GLBs for '+key);
    models.set(key,path);
  } else if (path.endsWith('.ueanim')) {
    const key = species(path);
    if (!clips.has(key)) clips.set(key,[]);
    clips.get(key).push(path);
  }
}
const expected = Number(process.argv[3]), expectedModels = Number(process.argv[4]);
check(models.size === expectedModels && clips.size === models.size &&
      [...clips.values()].reduce((n,a) => n+a.length,0) === expected,'Incomplete model/clip coverage');
let total = 0;
for (const [key,path] of [...models].sort()) {
  const paths = clips.get(key);
  check(paths?.length,'Missing animations for '+key);
  const state = await openGlb(path), {doc} = state;
  check(!doc.animations?.length,'Unexpected existing animations');
  const ids = new Set(doc.skins.flatMap(s => s.joints)), joints = new Map();
  for (const i of ids) {
    const name = doc.nodes[i].name.toLowerCase();
    check(!joints.has(name),'Duplicate skin joint: '+name);
    joints.set(name,i);
  }
  const children = new Set([...ids].flatMap(i => doc.nodes[i].children ?? []));
  const roots = new Set([...ids].filter(i => !children.has(i)));
  doc.animations = [];
  const names = new Set();
  for (const clipPath of paths.sort()) {
    const anim = await readAnim(clipPath);
    check(!names.has(anim.name),'Duplicate animation '+anim.name);
    names.add(anim.name);
    doc.animations.push(addClip(state,anim,joints,roots));
  }
  const buffer = encodeGlb(state);
  await verifyGlb(buffer,paths.length);
  const temp = path+'.tmp';
  await writeFile(temp,buffer); await rename(temp,path);
  for (const clipPath of paths) await unlink(clipPath);
  total += paths.length;
  console.log('Three.js loaded and evaluated '+basename(path)+': '+paths.length+' clips');
}
check(total === expected,'Incomplete animation conversion');
console.log('Three.js validated '+models.size+' animated models and '+total+' clips');
