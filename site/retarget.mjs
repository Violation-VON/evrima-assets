import * as THREE from 'three';

// Retarget animation deltas relative to the bind pose, not absolute donor
// bone transforms. Preserve target proportions and convert local axes.
function bones(scene){
  scene.updateMatrixWorld(true);
  const result=new Map();
  scene.traverse(n=>{
    if(!n.isBone)return;
    const key=n.name.toLowerCase();
    if(result.has(key))throw Error('Ambiguous bone '+n.name);
    result.set(key,{node:n,position:n.position.clone(),quaternion:n.quaternion.clone(),scale:n.scale.clone(),
      world:n.getWorldQuaternion(new THREE.Quaternion()),
      parentWorld:n.parent?.getWorldQuaternion(new THREE.Quaternion())??new THREE.Quaternion()});
  });
  return result;
}
const finite=a=>a.every(Number.isFinite);
export function retargetAnimations(source,target){
  const from=bones(source.scene),to=bones(target.scene);
  const compatible=new Map();
  for(const [name,a] of from){
    const b=to.get(name);if(!b)continue;
    const ap=a.node.parent,bp=b.node.parent;
    if(ap?.isBone!==bp?.isBone||ap?.isBone&&ap.name.toLowerCase()!==bp.name.toLowerCase())continue;
    compatible.set(name,{a,b});
  }
  if(compatible.size<Math.min(from.size,to.size)*.75)throw Error('Incompatible donor skeleton: '+compatible.size+' matching bones');
  const sourceSize=new THREE.Box3().setFromObject(source.scene,true).getSize(new THREE.Vector3()).length();
  const targetSize=new THREE.Box3().setFromObject(target.scene,true).getSize(new THREE.Vector3()).length();
  const rootRatio=targetSize/Math.max(sourceSize,.0001);
  const result=[];
  for(const clip of source.animations){
    const tracks=[];
    for(const track of clip.tracks){
      const binding=THREE.PropertyBinding.parseTrackName(track.name),pair=compatible.get(binding.nodeName?.toLowerCase());
      if(!pair)continue;
      const {a,b}=pair,prop=binding.propertyName;
      if(!['position','quaternion','scale'].includes(prop))continue;
      const values=new Float32Array(track.values.length),width=track.getValueSize();
      const basis=b.world.clone().invert().multiply(a.world),basisInverse=basis.clone().invert();
      const parentBasis=b.parentWorld.clone().invert().multiply(a.parentWorld);
      const ratio=a.position.length()>1e-5?b.position.length()/a.position.length():rootRatio;
      for(let i=0;i<values.length;i+=width){
        if(prop==='quaternion'){
          const delta=a.quaternion.clone().invert().multiply(new THREE.Quaternion().fromArray(track.values,i));
          b.quaternion.clone().multiply(basis.clone().multiply(delta).multiply(basisInverse)).normalize().toArray(values,i);
        }else if(prop==='position'){
          new THREE.Vector3().fromArray(track.values,i).sub(a.position).applyQuaternion(parentBasis).multiplyScalar(ratio).add(b.position).toArray(values,i);
        }else{
          new THREE.Vector3().fromArray(track.values,i).divide(a.scale).multiply(b.scale).toArray(values,i);
        }
      }
      if(!finite(values))throw Error('Non-finite retargeted track '+track.name);
      tracks.push(new track.constructor(b.node.name+'.'+prop,track.times.slice(),values,track.getInterpolation()));
    }
    if(tracks.length<clip.tracks.length*.7)throw Error('Insufficient track coverage for '+clip.name);
    const mapped=new THREE.AnimationClip(clip.name.replace(/^A_Allosaurus_/i,'A_Baryonyx_'),clip.duration,tracks);
    if(!mapped.validate())throw Error('Invalid retargeted clip '+mapped.name);
    result.push(mapped);
  }
  if(!result.length)throw Error('No compatible donor clips');
  return result;
}
