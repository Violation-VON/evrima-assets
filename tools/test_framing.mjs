import test from 'node:test';
import assert from 'node:assert/strict';
import {fitDistance} from '../site/framing.mjs';
test('perspective fitting uses the visible projection rather than an enclosing sphere',()=>{
  const points=[0,0,-5,0,0,5,0,1,0,0,-1,0];
  const front=fitDistance(points,[1,0,0],[0,1,0],[0,0,1],Math.PI/4,2);
  const side=fitDistance(points,[0,0,1],[0,1,0],[1,0,0],Math.PI/4,2);
  assert.ok(front<side);
});
test('all sampled vertices stay within the padded viewport at arbitrary azimuths',()=>{
  const points=[-1,-1,-5,1,2,4,0,0,-6,2,-2,3];
  const fov=.73;
  for(const aspect of [.6,1,2])for(let i=0;i<360;i+=5){
    const a=i*Math.PI/180,forward=[Math.cos(a),0,Math.sin(a)],right=[Math.sin(a),0,-Math.cos(a)],up=[0,1,0];
    const distance=fitDistance(points,right,up,forward,fov,aspect);
    for(let j=0;j<points.length;j+=3){
      const p=points.slice(j,j+3),dot=v=>p.reduce((s,n,k)=>s+n*v[k],0),depth=distance-dot(forward);
      assert.ok(Math.abs(dot(right))/(depth*Math.tan(fov/2)*aspect)<=.9200001);
      assert.ok(Math.abs(dot(up))/(depth*Math.tan(fov/2))<=.9200001);
    }
  }
});
