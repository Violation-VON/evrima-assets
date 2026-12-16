import * as THREE from 'three';

// Donor and target have different root names, shoulders and neck chains.
// Transfer rest-relative world rotations, then solve the target local
// rotations in hierarchy order. Keep target bone lengths and proportions.
const canonical=name=>/^(reference|dinoref|ref)$/i.test(name)?'@root':name.toLowerCase();
function bones(scene){
  scene.updateMatrixWorld(true);
  const result=new Map();
  scene.traverse(n=>{
    if(!n.isBone)return;
    const key=canonical(n.name);
    if(result.has(key))throw Error('Ambiguous bone '+n.name);
    result.set(key,{node:n,position:n.position.clone(),quaternion:n.quaternion.clone(),scale:n.scale.clone(),
      world:n.getWorldQuaternion(new THREE.Quaternion()),
      parentWorld:n.parent?.getWorldQuaternion(new THREE.Quaternion())??new THREE.Quaternion()});
  });
  return result;
}
function reset(entries){
  for(const {node,position,quaternion,scale} of entries.values()){
    node.position.copy(position);node.quaternion.copy(quaternion);node.scale.copy(scale);
  }
}
export function retargetAnimations(source,target,targetName){
  const from=bones(source.scene),to=bones(target.scene);
  const pairs=[...to].filter(([key])=>from.has(key)).map(([key,b])=>{
    const a=from.get(key);
    const ap=a.node.parent,bp=b.node.parent;
    return {key,a,b,sameParent:(!ap?.isBone&&!bp?.isBone)||(ap?.isBone&&bp?.isBone&&canonical(ap.name)===canonical(bp.name)),
      parentBasis:b.parentWorld.clone().invert().multiply(a.parentWorld),
      inverseRest:a.world.clone().invert()};
  });
  if(pairs.length<Math.min(from.size,to.size)*.75||!pairs.some(p=>p.key==='@root')||!pairs.some(p=>p.key==='dinopelvis'))
    throw Error('Incompatible donor skeleton: '+pairs.length+' matching bones');
  const sourceSize=new THREE.Box3().setFromObject(source.scene,true).getSize(new THREE.Vector3()).length();
  const targetSize=new THREE.Box3().setFromObject(target.scene,true).getSize(new THREE.Vector3()).length();
  const rootRatio=targetSize/Math.max(sourceSize,.0001);
  const mixer=new THREE.AnimationMixer(source.scene),result=[];
  const q=new THREE.Quaternion(),parentQ=new THREE.Quaternion(),delta=new THREE.Vector3();
  try{
    for(const clip of source.animations){
      reset(from);reset(to);
      const action=mixer.clipAction(clip).reset().setLoop(THREE.LoopOnce,1);
      action.clampWhenFinished=true;action.play();
      // Retain every original sample time, including the final held sample.
      const times=Float32Array.from([...new Set([0,clip.duration,...clip.tracks.flatMap(t=>Array.from(t.times))])].sort((a,b)=>a-b));
      const data=pairs.map(({key,a,b,sameParent,parentBasis,inverseRest})=>({key,a,b,sameParent,parentBasis,inverseRest,
        ratio:key==='@root'?rootRatio:a.position.length()>1e-5?b.position.length()/a.position.length():rootRatio,
        position:new Float32Array(times.length*3),rotation:new Float32Array(times.length*4),scale:new Float32Array(times.length*3)}));
      for(const [i,time] of times.entries()){
        mixer.setTime(time);source.scene.updateMatrixWorld(true);
        // Map in target hierarchy order. An inserted target shoulder/neck
        // bone changes the parent transform, not the desired head motion.
        for(const d of data){
          const {a,b}=d;
          b.node.position.copy(b.position);
          if(d.sameParent)b.node.position.add(delta.copy(a.node.position).sub(a.position).applyQuaternion(d.parentBasis).multiplyScalar(d.ratio));
          b.node.scale.copy(a.node.scale).divide(a.scale).multiply(b.scale);
          a.node.getWorldQuaternion(q).multiply(d.inverseRest).multiply(b.world);
          b.node.parent?.getWorldQuaternion(parentQ);
          b.node.quaternion.copy(parentQ.invert().multiply(q)).normalize();
          b.node.updateMatrixWorld(false);
          b.node.position.toArray(d.position,i*3);
          // Keep adjacent quaternion samples in the same hemisphere.
          if(i&&b.node.quaternion.dot(new THREE.Quaternion().fromArray(d.rotation,(i-1)*4))<0)
            q.copy(b.node.quaternion).set(-b.node.quaternion.x,-b.node.quaternion.y,-b.node.quaternion.z,-b.node.quaternion.w).toArray(d.rotation,i*4);
          else b.node.quaternion.toArray(d.rotation,i*4);
          b.node.scale.toArray(d.scale,i*3);
        }
      }
      action.stop();mixer.uncacheClip(clip);
      const tracks=data.flatMap(d=>[
        new THREE.VectorKeyframeTrack(d.b.node.name+'.position',times,d.position),
        new THREE.QuaternionKeyframeTrack(d.b.node.name+'.quaternion',times,d.rotation),
        new THREE.VectorKeyframeTrack(d.b.node.name+'.scale',times,d.scale)]);
      const mapped=new THREE.AnimationClip(clip.name.replace(/^A_[^_]+_/i,'A_'+targetName+'_'),clip.duration,tracks);
      if(!mapped.validate()||!tracks.every(t=>t.values.every(Number.isFinite)))throw Error('Invalid retargeted clip '+mapped.name);
      result.push(mapped);
    }
  }finally{mixer.stopAllAction();reset(from);reset(to);source.scene.updateMatrixWorld(true);target.scene.updateMatrixWorld(true);}
  if(!result.length)throw Error('No compatible donor clips');
  return result;
}
