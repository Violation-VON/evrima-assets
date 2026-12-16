// A fixed pivot at the static model centre, independent of the animation.
export function frameEnvelope(samples){
  const reference=samples[0],min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<reference.length;i++){
    const axis=i%3,value=reference[i];
    min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);
  }
  const centre=min.map((v,i)=>(v+max[i])/2);
  let radiusSquared=0;
  for(let i=0;i<reference.length;i+=3){
    radiusSquared=Math.max(radiusSquared,(reference[i]-centre[0])**2+(reference[i+1]-centre[1])**2+(reference[i+2]-centre[2])**2);
  }
  return {centre,radius:Math.sqrt(radiusSquared),samples};
}
// Fit all horizontal orbit angles at the initial elevation. Unlike a full
// sphere fit, this uses the available width of a landscape viewport.
export function orbitDistance(samples,centre,elevation,fov,aspect,fill=.90){
  const t=Math.tan(fov/2)*fill,tx=t*Math.max(.01,aspect);
  const c=Math.cos(elevation),s=Math.sin(elevation);
  const horizontal=Math.hypot(c,1/tx);
  let distance=.01;
  for(const points of samples)for(let i=0;i<points.length;i+=3){
    const r=Math.hypot(points[i]-centre[0],points[i+2]-centre[2]),y=points[i+1]-centre[1];
    distance=Math.max(distance,r*horizontal+y*s,
      r*Math.abs(c-s/t)+y*(s+c/t),
      r*Math.abs(c+s/t)+y*(s-c/t));
  }
  return distance;
}
