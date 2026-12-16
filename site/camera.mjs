import * as THREE from 'three';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import {frameEnvelope, fitDistance} from './framing.mjs';

function referenceEnvelope(model, clips, postureFamilies, movements) {
  // Measure on a separate skeleton so framing never changes the live pose.
  const reference=cloneSkeleton(model),parts=[],samples=[],point=new THREE.Vector3();
  reference.traverse(n=>{if(n.isMesh){parts.push(n);if(n.isSkinnedMesh)n.pose();}});
  const capture=()=>{
    reference.updateMatrixWorld(true);
    const points=new Float32Array(parts.reduce((n,m)=>n+m.geometry.attributes.position.count*3,0));
    let offset=0;
    for(const mesh of parts)for(let i=0;i<mesh.geometry.attributes.position.count;i++){
      mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).toArray(points,offset);
      offset+=3;
    }
    samples.push(points);
  };
  capture();
  // The pelvis locates the hind-leg attachment axis in the reference pose.
  // Keep the vertical centre of the model, rather than targeting its back.
  let pelvis;
  reference.traverse(n=>{if(n.isBone&&/pelvis$|^hips?$/i.test(n.name))pelvis??=n;});
  const axis=pelvis?.getWorldPosition(new THREE.Vector3()).toArray();
  // Include grounded posture families, not travelling locomotion clips.
  const indices=new Set([
    ...postureFamilies.flatMap(f=>['stand','enter','rest','leave','sleep','sleeping','wake'].map(k=>f[k])),
    ...movements.filter(m=>['idle','quadidle','sleep'].includes(m.id)).flatMap(m=>m.variants.map(v=>v.index))
  ].filter(i=>i!==undefined));
  const preview=new THREE.AnimationMixer(reference);
  try{
    for(const index of indices){
      const clip=clips[index],action=preview.clipAction(clip).setLoop(THREE.LoopOnce,1).play();
      action.clampWhenFinished=true;
      for(const phase of [0,.25,.5,.75,1]){preview.setTime(phase*clip.duration);capture();}
      action.stop();preview.uncacheClip(clip);
    }
    return frameEnvelope(samples,axis);
  }finally{
    preview.uncacheRoot(reference);
    for(const mesh of parts)if(mesh.isSkinnedMesh)mesh.skeleton.dispose();
  }
}

export class CameraFramer {
  constructor(camera, controls, grid) {
    this.camera = camera;
    this.controls = controls;
    this.grid = grid;
    this.distance = 0;
    this.defaultView = new THREE.Vector3(1, .30, .70).normalize();
  }
  frame(model, clips, postureFamilies, movements, {reset = false, keepZoom = true} = {}) {
    const {camera, controls, grid} = this;
  if(!model)return;
  const {centre:coords,radius,samples}=referenceEnvelope(model, clips, postureFamilies, movements);
  const centre=new THREE.Vector3(...coords);
  const direction=this.distance&&!reset?camera.position.clone().sub(controls.target).normalize():this.defaultView.clone();
  const zoom=this.distance&&keepZoom?camera.position.distanceTo(controls.target)/this.distance:1;
  const fov=THREE.MathUtils.degToRad(camera.fov);
  const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize();
  const up=new THREE.Vector3().crossVectors(direction,right);
  this.distance=fitDistance(samples,coords,right.toArray(),up.toArray(),direction.toArray(),fov,camera.aspect);
  const distance=this.distance*zoom,size=Math.max(radius*2,.01);
  camera.position.copy(centre).addScaledVector(direction,distance);
  camera.near=Math.max(size/2000,.0001);camera.far=Math.max(size*100,distance*5);camera.updateProjectionMatrix();
  controls.target.copy(centre);controls.minDistance=size*.05;controls.maxDistance=Math.max(size*30,distance*2);controls.update();
  grid.position.set(centre.x,0,centre.z);grid.scale.setScalar(size*.22);
}
}
