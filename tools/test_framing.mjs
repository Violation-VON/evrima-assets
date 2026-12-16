import test from 'node:test';
import assert from 'node:assert/strict';
import {frameEnvelope,orbitDistance,postureDistance} from '../site/framing.mjs';
test('the pivot stays at the static model centre regardless of animation',()=>{
  const {centre,radius}=frameEnvelope([[-1,-1,-5,1,2,4],[0,-2,-6,2,2,3]]);
  assert.deepEqual(centre,[0,.5,-.5]);
  assert.ok(Math.abs(radius-Math.hypot(1,1.5,4.5))<1e-12);
});
function assertFit(points,centre,distance,aspect,fov,a,e){
  const forward=[Math.cos(a)*Math.cos(e),Math.sin(e),Math.sin(a)*Math.cos(e)];
  const right=[Math.sin(a),0,-Math.cos(a)];
  const up=[-Math.cos(a)*Math.sin(e),Math.cos(e),-Math.sin(a)*Math.sin(e)];
  for(let k=0;k<points.length;k+=3){
    const p=points.slice(k,k+3).map((v,n)=>v-centre[n]),dot=v=>p.reduce((s,n,m)=>s+n*v[m],0),depth=distance-dot(forward);
    assert.ok(Math.abs(dot(right))/(depth*Math.tan(fov/2)*aspect)<=.9600001);
    assert.ok(Math.abs(dot(up))/(depth*Math.tan(fov/2))<=.9600001);
  }
}
test('one camera distance fits the static model at every orbit angle',()=>{
  const points=[-1,-1,-5,1,2,4,0,0,-6,2,-2,3];
  const {centre,radius}=frameEnvelope([points]),fov=32*Math.PI/180;
  for(const aspect of [.6,1,2]){
    const distance=orbitDistance(radius,fov,aspect);
    for(let i=0;i<360;i+=10)for(let j=-80;j<=80;j+=10)
      assertFit(points,centre,distance,aspect,fov,i*Math.PI/180,j*Math.PI/180);
  }
});
test('sampled resting poses fit every horizontal orbit angle without shifting the pivot',()=>{
  const reference=[-1,-1,-5,1,2,4],pose=[-3,-2,-7,4,1,5];
  const {centre,radius,postures}=frameEnvelope([reference,pose]),fov=32*Math.PI/180;
  for(const aspect of [.6,1,2])for(const elevation of [-.7,0,.15,.7]){
    const distance=Math.max(orbitDistance(radius,fov,aspect),postureDistance(postures,centre,elevation,fov,aspect));
    for(let i=0;i<360;i+=5)assertFit(pose,centre,distance,aspect,fov,i*Math.PI/180,elevation);
  }
});
