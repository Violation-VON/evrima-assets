import test from 'node:test';
import assert from 'node:assert/strict';
import {fitFrame} from '../site/framing.mjs';
test('asymmetric perspective projection fits and centres the limiting axis',()=>{
  const points=[-3,0,4,3,0,-4,0,1,0,0,-1,0];
  const fov=.73,aspect=1.6;
  const {distance,x,y}=fitFrame(points,[1,0,0],[0,1,0],[0,0,1],fov,aspect);
  const projected=[];
  for(let i=0;i<points.length;i+=3)projected.push((points[i]-x)/((distance-points[i+2])*Math.tan(fov/2)*aspect));
  assert.ok(Math.abs(Math.max(...projected)+Math.min(...projected))<1e-8);
  assert.ok(Math.max(...projected)<=.9000001);
});
test('all reference vertices fit the padded viewport for each fixed camera direction',()=>{
  const points=[-1,-1,-5,1,2,4,0,0,-6,2,-2,3],fov=.73;
  for(const aspect of [.6,1,2])for(let i=0;i<360;i+=5){
    const a=i*Math.PI/180,forward=[Math.cos(a),0,Math.sin(a)],right=[Math.sin(a),0,-Math.cos(a)],up=[0,1,0];
    const fit=fitFrame(points,right,up,forward,fov,aspect);
    for(let j=0;j<points.length;j+=3){
      const p=points.slice(j,j+3),dot=v=>p.reduce((s,n,k)=>s+n*v[k],0),depth=fit.distance-dot(forward);
      assert.ok(Math.abs(dot(right)-fit.x)/(depth*Math.tan(fov/2)*aspect)<=.9000001);
      assert.ok(Math.abs(dot(up)-fit.y)/(depth*Math.tan(fov/2))<=.9000001);
    }
  }
});
