import test from 'node:test';
import assert from 'node:assert/strict';
import {frameEnvelope,orbitDistance} from '../site/framing.mjs';
test('the pivot stays at the static model centre regardless of animation',()=>{
  const {centre,radius}=frameEnvelope([[-1,-1,-5,1,2,4],[0,-2,-6,2,2,3]]);
  assert.deepEqual(centre,[0,.5,-.5]);
  assert.ok(Math.abs(radius-Math.hypot(1,1.5,4.5))<1e-12);
});
test('all sampled postures fit a complete horizontal orbit with a fixed camera',()=>{
  const reference=[-1,-1,-5,1,2,4],pose=[-3,-2,-7,4,1,5];
  const {centre,samples}=frameEnvelope([reference,pose]),fov=32*Math.PI/180;
  for(const aspect of [.6,1,2])for(const e of [-.7,0,.225,.7]){
    const distance=orbitDistance(samples,centre,e,fov,aspect);
    for(let i=0;i<360;i+=5){
      const a=i*Math.PI/180,forward=[Math.cos(a)*Math.cos(e),Math.sin(e),Math.sin(a)*Math.cos(e)];
      const right=[Math.sin(a),0,-Math.cos(a)],up=[-Math.cos(a)*Math.sin(e),Math.cos(e),-Math.sin(a)*Math.sin(e)];
      for(const points of samples)for(let k=0;k<points.length;k+=3){
        const p=points.slice(k,k+3).map((v,n)=>v-centre[n]),dot=v=>p.reduce((s,n,m)=>s+n*v[m],0),depth=distance-dot(forward);
        assert.ok(Math.abs(dot(right))/(depth*Math.tan(fov/2)*aspect)<=.9000001);
        assert.ok(Math.abs(dot(up))/(depth*Math.tan(fov/2))<=.9000001);
      }
    }
  }
});
test('landscape view uses its width instead of fitting a full sphere',()=>{
  const {centre,samples}=frameEnvelope([[-.5,-1,-5,.5,1,5]]);
  const fov=32*Math.PI/180;
  assert.ok(orbitDistance(samples,centre,.225,fov,1.8)<.75*orbitDistance(samples,centre,.225,fov,1));
});
