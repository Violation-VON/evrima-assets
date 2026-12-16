import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const $=id=>document.getElementById(id);
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setSize(innerWidth,innerHeight);renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
renderer.localClippingEnabled=true;document.body.appendChild(renderer.domElement);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x9baeb7);
const camera=new THREE.PerspectiveCamera(48,innerWidth/innerHeight,.5,100000);
const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.maxDistance=40000;
scene.add(new THREE.HemisphereLight(0xe4f0ff,0x646052,2.1));
const sun=new THREE.DirectionalLight(0xffffff,2.3);sun.position.set(-5000,9000,5000);scene.add(sun);
const world=new THREE.Group();world.rotation.x=-Math.PI/2;world.scale.setScalar(.01);scene.add(world);
const cut=new THREE.Plane(new THREE.Vector3(0,-1,0),260);
const colours={terrain:0x73865b,rock:0x99938c,structure:0xbbad97,water:0x467c9a};
const mats=Object.fromEntries(Object.entries(colours).map(([k,c])=>[k,new THREE.MeshStandardMaterial({color:c,roughness:.92,side:THREE.DoubleSide})]));
let manifest,box,datum,epoch=0,active=new Map(),pending=new Map(),cache=new Map(),queue=[],running=0,wire=false,last=0,errors=[];
const budget=256*1024*1024;
function fromUSD(v){return new THREE.Vector3(v[0]/100,v[2]/100,-v[1]/100);}
function bounds(b){let a=fromUSD(b[0]),z=fromUSD(b[1]);return new THREE.Box3(a.clone().min(z),a.clone().max(z));}
function status(s){$('status').textContent=s;}
async function json(url,signal){let r=await fetch(url,{signal});if(!r.ok)throw Error(url+': '+r.status);return r.json();}
async function binary(url,signal){let r=await fetch(url,{signal});if(!r.ok)throw Error(url+': '+r.status);let a=await r.arrayBuffer(),d=new DataView(a);
if(d.getUint32(0,true)!==0x31304757)throw Error('Invalid mesh '+url);
let nv=d.getUint32(4,true),nf=d.getUint32(8,true),sz=d.getUint32(12,true);
if(![2,4].includes(sz)||a.byteLength!==16+12*nv+3*nf*sz)throw Error('Invalid mesh length '+url);
let g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(a,16,3*nv),3));
g.setIndex(new THREE.BufferAttribute(sz===2?new Uint16Array(a,16+12*nv,3*nf):new Uint32Array(a,16+12*nv,3*nf),1));
g.computeVertexNormals();g.computeBoundingSphere();return {geometry:g,bytes:a.byteLength+12*nv,refs:0,last:performance.now()};}
async function acquire(url){let e=cache.get(url);if(!e){e={promise:binary(url),refs:0,last:performance.now()};cache.set(url,e);}
e.refs++;try{if(!e.geometry){let v=await e.promise;Object.assign(e,{geometry:v.geometry,bytes:v.bytes});}return e.geometry;}catch(err){e.refs--;if(cache.get(url)===e)cache.delete(url);throw err;}}
function release(url){let e=cache.get(url);if(e){e.refs=Math.max(0,e.refs-1);e.last=performance.now();}}
function trim(){let bytes=[...cache.values()].reduce((s,e)=>s+(e.bytes||0),0);let sorted=[...cache].filter(([u,e])=>!e.refs&&e.geometry).sort((a,b)=>a[1].last-b[1].last);
for(let [u,e] of sorted){if(bytes<=budget)break;bytes-=e.bytes;e.geometry.dispose();cache.delete(u);}return bytes;}
function unload(id){let e=active.get(id);if(!e)return;world.remove(e.group);for(let u of e.urls)release(u);e.group.traverse(o=>{if(o.isInstancedMesh)o.dispose();});active.delete(id);}
function groupMesh(geometry,material,category){let m=new THREE.Mesh(geometry,material);m.userData.category=category;m.visible=category!=='water'||$('water').checked;return m;}
async function load(c,level,token){const group=new THREE.Group(),urls=[];let ok=false;
try{
if(level===2){for(let [cat,v] of Object.entries(c.overview)){let g=await acquire(v.file);urls.push(v.file);group.add(groupMesh(g,mats[cat],cat));}}
else{let data=await json(c.detail,token.signal);for(let [aid,transforms] of Object.entries(data.groups)){
if(token.signal.aborted)throw new DOMException('Aborted','AbortError');
let a=manifest.assets[aid],url=a.lods[level].file,g=await acquire(url);urls.push(url);
// A negative determinant reverses triangle winding. Three.js instancing does
// not support negative scales, so preserve those placements as ordinary meshes.
let positive=[],negative=[],mat=new THREE.Matrix4();for(let t of transforms){mat.fromArray(t);(mat.determinant()<0?negative:positive).push(t);}
if(positive.length){let m=new THREE.InstancedMesh(g,mats[a.category],positive.length);positive.forEach((t,i)=>m.setMatrixAt(i,mat.fromArray(t)));m.instanceMatrix.needsUpdate=true;m.computeBoundingSphere();m.userData.category=a.category;m.visible=a.category!=='water'||$('water').checked;group.add(m);}
for(let t of negative){let m=groupMesh(g,mats[a.category],a.category);m.matrixAutoUpdate=false;m.matrix.fromArray(t);group.add(m);}
}}
if(token.signal.aborted||pending.get(c.id)?.token!==token)return;
unload(c.id);world.add(group);active.set(c.id,{group,urls,level});ok=true;
}catch(e){if(e.name!=='AbortError'){console.error(e);errors.push(e.message);status('Chunk load error: '+e.message);}}
finally{if(!ok){group.traverse(o=>{if(o.isInstancedMesh)o.dispose();});for(let u of urls)release(u);}if(pending.get(c.id)?.token===token)pending.delete(c.id);running--;pump();}}
function pump(){while(running<4&&queue.length){let [c,level]=queue.shift();if(pending.has(c.id)||active.get(c.id)?.level===level)continue;let token=new AbortController();pending.set(c.id,{token,level});running++;load(c,level,token);}}
const frustum=new THREE.Frustum(),view=new THREE.Matrix4();
function update(){if(!manifest)return;camera.updateMatrixWorld();view.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);frustum.setFromProjectionMatrix(view);
let visible=[],desired=new Map(),mode=$('quality').value;
for(let c of manifest.chunks){if(!frustum.intersectsBox(c.box))continue;let d=c.box.distanceToPoint(camera.position);let level=mode==='far'?2:d<350?0:d<1600?1:2;if(mode==='near'&&d<1000)level=0;visible.push([c,level,d]);}
visible.sort((a,b)=>Number(!a[0].overview.terrain)-Number(!b[0].overview.terrain)||a[2]-b[2]);
// Limit simultaneous high and medium chunks to keep memory bounded.
let near=0,mid=0;for(let v of visible){if(v[1]===0&&++near>12)v[1]=1;if(v[1]===1&&++mid>40)v[1]=2;desired.set(v[0].id,v[1]);}
for(let [id,e] of active)if(!desired.has(id))unload(id);
for(let [id,e] of pending)if(desired.get(id)!==e.level)e.token.abort();
queue=visible.filter(([c,l])=>active.get(c.id)?.level!==l&&!pending.has(c.id)).map(([c,l])=>[c,l]);
pump();let bytes=trim();window.__gatewayDebug={camera:camera.position.toArray(),target:controls.target.toArray(),visible:visible.length,active:active.size,loading:running,queued:queue.length,triangles:renderer.info.render.triangles,errors:errors.slice(-10),terrainChunks:[...active.keys()].filter(id=>manifest.chunks.find(c=>c.id===id)?.overview.terrain).length};status('Chunks: '+active.size+' / '+manifest.chunks.length+'   loading: '+running+'\nMesh cache: '+(bytes/1048576).toFixed(1)+' MiB\nRendered triangles: '+renderer.info.render.triangles.toLocaleString());}
function reset(){if(!box)return;let center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3());controls.target.copy(center);const half=Math.max(size.z/2,size.x/(2*camera.aspect));const distance=half/Math.tan(THREE.MathUtils.degToRad(camera.fov/2))*1.12;camera.position.copy(center).add(new THREE.Vector3(0,distance,distance*.15));controls.update();}
$('reset').onclick=reset;$('quality').onchange=update;$('wire').onclick=()=>{wire=!wire;for(let m of Object.values(mats))m.wireframe=wire;};
$('water').onchange=()=>{for(let e of active.values())e.group.traverse(o=>{if(o.userData.category==='water')o.visible=$('water').checked;});};
$('datum').onchange=()=>{if(datum)datum.visible=$('datum').checked;};
function clip(){cut.constant=Number($('height').value);for(let m of Object.values(mats)){m.clippingPlanes=$('clip').checked?[cut]:[];m.needsUpdate=true;}}
$('clip').onchange=clip;$('height').oninput=clip;
renderer.domElement.addEventListener('pointerdown',e=>{if(!e.shiftKey)return;let ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(e.clientX/innerWidth*2-1,1-e.clientY/innerHeight*2),camera);
let hit=ray.intersectObject(world,true).find(h=>h.object.visible&&(!$('clip').checked||h.point.y<=cut.constant));if(hit){let p=hit.point;$('coords').textContent='UE cm: X '+Math.round(p.x*100)+' · Y '+Math.round(p.z*100)+' · Z '+Math.round(p.y*100);}});
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
async function init(){manifest=await json('manifest.json');box=new THREE.Box3(new THREE.Vector3(-6096,-82.5071875,-6096),new THREE.Vector3(6096,679.9146875,6096));for(let c of manifest.chunks){c.box=bounds(c.bounds);}let size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3());
datum=new THREE.Mesh(new THREE.PlaneGeometry(size.x,size.z),new THREE.MeshBasicMaterial({color:0x347ba5,transparent:true,opacity:.65,side:THREE.DoubleSide}));datum.rotation.x=-Math.PI/2;datum.position.set(center.x,manifest.sea_z_cm/100,center.z);datum.visible=false;scene.add(datum);reset();update();}
init().catch(e=>{status('Cannot load world: '+e.message+'\nServe the extracted directory via HTTP.');console.error(e);});
renderer.setAnimationLoop(t=>{controls.update();renderer.render(scene,camera);if(t-last>350){last=t;update();}});
