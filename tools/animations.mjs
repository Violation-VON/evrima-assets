// Merge raw-local UEFormat v10 skeletal animation samples into glTF 2.0 models.
// Axis conversion matches the pinned CUE4Parse Gltf writer exactly.
import { readFile, writeFile, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { compressGlb } from './meshopt.mjs';
globalThis.self ??= globalThis;
const base = join(process.env.EVRIMA_THREE, 'node_modules', 'three');
const { Matrix4, Vector3, Quaternion } =
  await import(pathToFileURL(join(base, 'build', 'three.module.js')).href);
const require = createRequire(join(process.env.EVRIMA_THREE, 'package.json'));
const { MeshoptEncoder } = await import(pathToFileURL(require.resolve('meshoptimizer')).href);
await MeshoptEncoder.ready;

class Reader {
  constructor(buffer) { this.b = buffer; this.p = 0; }
  take(n) {
    const v = this.b.subarray(this.p, this.p + n); this.p += n; return v;
  }
  int() { return this.take(4).readInt32LE(); }
  float() { return this.take(4).readFloatLE(); }
  byte() { return this.take(1)[0]; }
  count() { return this.int(); }
  string() { return this.take(this.count()).toString('utf8'); }
}

async function readAnim(path) {
  const r = new Reader(await readFile(path));
  r.take(8); r.string(); r.byte(); // UEFormat signature, type and version
  const name = r.string(), objectPath = r.string();
  r.byte(); // Compression flag
  const attrs = new Map();
  for (let i = r.count(); i > 0; --i) {
    const key = r.string();
    attrs.set(key, new Reader(r.take(r.count())));
  }

  const meta = attrs.get('METADATA'), raw = attrs.get('TRACKS');
  const frames = meta.int(), fps = meta.float();
  const refPosePath=meta.string(), additiveType=meta.byte(), refPoseType=meta.byte(), refFrame=meta.int();
  // Preserve the native additive contract; a delta is not a standalone pose.
  const tracks = new Map();
  for (let i = raw.count(); i > 0; --i) {
    const bone = raw.string().toLowerCase();
    const channels = [];
    for (const width of [3, 4, 3]) {
      const keys = [];
      for (let n = raw.count(); n > 0; --n)
        keys.push([raw.int(), Array.from({length: width}, () => raw.float())]);
      channels.push(keys);
    }
    tracks.set(bone, channels);
  }

  return { name, objectPath, frames, fps, tracks, additiveType, refPosePath, refPoseType, refFrame };
}

async function openGlb(path) {
  const b = await readFile(path);
  const chunks = new Map();
  for (let p = 12; p < b.length;) {
    const n = b.readUInt32LE(p), type = b.readUInt32LE(p + 4); p += 8;
    chunks.set(type, b.subarray(p, p + n)); p += n;
  }
  const doc = JSON.parse(chunks.get(0x4e4f534a).toString('utf8'));
  const blob = chunks.get(0x004e4942);
  return { doc, parts: [blob.subarray(0, doc.buffers[0].byteLength)], length: doc.buffers[0].byteLength };
}

function pad(state) {
  const n = (4 - state.length % 4) % 4;
  if (n) { state.parts.push(Buffer.alloc(n)); state.length += n; }
}
function accessor(state, values, width, time = false) {
  const {doc} = state;
  const b = Buffer.alloc(values.length * width * 4);
  let p = 0;
  for (const row of values) for (const x of row) { b.writeFloatLE(x,p); p += 4; }
  const views = doc.bufferViews ??= [], accessors = doc.accessors ??= [];
  // Pack animation samples into contiguous views by element width.
  const blocks = state.animationBlocks ??= new Map();
  if (!blocks.has(width)) {
    const view = {buffer:0,byteLength:0};
    views.push(view);
    blocks.set(width,{view,index:views.length-1,parts:[],length:0});
  }
  const block = blocks.get(width);
  const item = {bufferView:block.index,byteOffset:block.length,componentType:5126,
    count:values.length,type:{1:'SCALAR',3:'VEC3',4:'VEC4'}[width]};
  block.parts.push(b);
  block.length += b.length;
  if (time) { item.min = [b.readFloatLE(0)]; item.max = [b.readFloatLE(b.length - 4)]; }
  accessors.push(item);
  return accessors.length - 1;
}
function finaliseAnimationBuffers(state) {
  for (const block of state.animationBlocks?.values() ?? []) {
    pad(state);
    block.view.byteOffset=state.length;
    block.view.byteLength=block.length;
    state.parts.push(Buffer.concat(block.parts,block.length));
    state.length+=block.length;
  }
  state.animationBlocks?.clear();
}
const equal = (a,b) => a.length === b.length && a.every((v,i) => v === b[i]);
function samples(keys, kind, frames) {
  const mapped = new Map();
  let prev;
  for (const [frame, value] of keys) {
    const [x,y,z,w] = value;
    let v;
    if (kind === 'rotation') {
      const length = Math.hypot(x,y,z,w);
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
  if (rows.at(-1)[0] !== frames) rows.push([frames,rows.at(-1)[1]]);
  // Drop only interior identical samples; retain both ends of each held value.
  return rows.filter((row,i) => !i || i === rows.length-1 ||
    !equal(rows[i-1][1],row[1]) || !equal(row[1],rows[i+1][1]));
}
function makeTRS(node) {
  if (!node.matrix) return;
  const m = new Matrix4().fromArray(node.matrix);
  const t = new Vector3(), q = new Quaternion(), s = new Vector3();
  m.decompose(t,q,s);
  delete node.matrix;
  node.translation = t.toArray(); node.rotation = q.toArray(); node.scale = s.toArray();
}
function addClip(state, anim, joints) {
  const {doc} = state;
  const matched = [...anim.tracks.keys()].filter(b => joints.has(b)).sort();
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
  return clip;
}
async function writeGlb(path,state) {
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
  const file = await open(path,'w');
  try {
    for (const bytes of [header,raw,binHeader,...state.parts]) {
      let offset=0;
      while (offset<bytes.length) {
        const {bytesWritten}=await file.write(bytes,offset,bytes.length-offset);
        offset+=bytesWritten;
      }
    }
  } finally { await file.close(); }
}

async function* walk(dir) {
  for (const entry of await readdir(dir,{withFileTypes:true})) {
    const p = join(dir,entry.name);
    if (entry.isDirectory()) yield* walk(p);
    else yield p;
  }
}
// Use the original Unreal skeleton identity, never species or bone-name similarity.
const root = process.argv[2];
const index = JSON.parse(await readFile(process.argv[3], 'utf8'));
const normalisePath = path => path.replaceAll('\\', '/').replace(/^\//, '').toLowerCase();
const byExportPath = new Map(index.map(asset => [normalisePath(asset.exportPath), asset]));
const byObjectPath = new Map(index.map(asset => [
  normalisePath(asset.package.replace(/\.uasset$/i, '') + '.' + asset.name), asset,
]));
const relativeStem = path => normalisePath(relative(root, path).replace(/\.[^.]+$/, ''));

const models = [];
const animations = new Map();
// Index only filenames and skeleton identities. Decode no keyframes until
// the corresponding model is being converted.
for await (const path of walk(root)) {
  if (path.endsWith('.glb')) {
    const asset = byExportPath.get(relativeStem(path));
    models.push({path, skeleton: asset?.skeleton?.toLowerCase()});
  } else if (path.endsWith('.ueanim')) {
    const stem=relativeStem(path);
    let asset=byExportPath.get(stem) ?? byExportPath.get(stem.replace(/_seq\d+$/, ''));
    if (!asset) {
      // Read the original object identity from the header of an unusually
      // named export, without decoding its animation tracks.
      const r=new Reader(await readFile(path));
      r.take(8); r.string(); r.byte(); r.string();
      asset=byObjectPath.get(normalisePath(r.string()));
    }
    const skeleton=asset?.skeleton?.toLowerCase();
    if (skeleton) {
      if (!animations.has(skeleton)) animations.set(skeleton,[]);
      animations.get(skeleton).push(path);
    }
  }
}

const bankRoot=join(root,'animations');
await mkdir(bankRoot,{recursive:true});
const digest=value=>createHash('sha256').update(value).digest('hex');
const banks={}, modelBanks={};
const skeletonModels=new Map();
for (const model of models) {
  if (!model.skeleton) continue;
  if (!skeletonModels.has(model.skeleton)) skeletonModels.set(model.skeleton,[]);
  skeletonModels.get(model.skeleton).push(model);
}

// Build geometry once per mesh; no animation samples are embedded.
for (const model of models) {
  const state=await openGlb(model.path);
  const temp=model.path+'.tmp';
  await writeGlb(temp,compressGlb(state,MeshoptEncoder));
  await rename(temp,model.path);
}

// Each native animation is a standalone glTF animation, shared by all
// models authored against the same original Unreal skeleton.
// The native skeleton object name is the public bank ID. The full object
// path still controls grouping and collisions are never silently merged.
const bankNames = new Map();
for (const skeleton of skeletonModels.keys()) {
  const name = skeleton.split(/[/.]/).at(-1).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!name || bankNames.has(name)) throw new Error('Ambiguous native skeleton bank name: '+skeleton+' / '+bankNames.get(name));
  bankNames.set(name, skeleton);
}
for (const [bank, skeleton] of bankNames) {
  const group=skeletonModels.get(skeleton), directory=join(bankRoot,bank);
  await mkdir(directory,{recursive:true});
  const names=new Map();
  for (const model of group) {
    const {doc}=await openGlb(model.path);
    for (const skin of doc.skins ?? []) for (const id of skin.joints) {
      const name=doc.nodes[id].name;
      names.set(name.toLowerCase(),name);
    }
    modelBanks[relative(root,model.path).replaceAll('\\','/')]=bank;
  }
  const clips=[];
  for (const source of (animations.get(skeleton) ?? []).sort()) {
    const anim=await readAnim(source);
    const nodes=[...names.values()].map(name=>({name}));
    const joints=new Map(nodes.map((node,i)=>[node.name.toLowerCase(),i]));
    const state={doc:{asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],
      nodes,buffers:[{byteLength:0}],bufferViews:[],accessors:[],animations:[]},parts:[],length:0};
    const clip=addClip(state,anim,joints);
    if (!clip.channels.length) continue;
    state.doc.animations.push(clip);
    finaliseAnimationBuffers(state);
    const name=digest(relative(root,source).replaceAll('\\','/').toLowerCase())+'.glb';
    await writeGlb(join(directory,name),compressGlb(state,MeshoptEncoder));
    const duration=Math.max(...clip.samplers.map(s=>state.doc.accessors[s.input].max[0]));
    clips.push({name:clip.name,duration,path:'animations/'+bank+'/'+name,
      ...(anim.additiveType?{additiveType:anim.additiveType,refPosePath:anim.refPosePath,refPoseType:anim.refPoseType,refFrame:anim.refFrame}:{})});
  }
  banks[bank]=clips;
  console.log('Animation bank '+skeleton+': '+clips.length+' clips for '+group.length+' meshes');
}
await writeFile(join(root,'animation-index.json'),JSON.stringify({banks,modelBanks},null,2)+'\n');
for (const paths of animations.values()) for (const path of paths) await unlink(path);
console.log('Converted '+models.length+' models and '+Object.values(banks).reduce((n,clips)=>n+clips.length,0)+' independent clips');
