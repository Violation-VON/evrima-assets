// The orbit pivot comes exclusively from the static reference geometry.
// Other poses contribute clearance, never a camera-dependent centre.
export function frameEnvelope([reference,...postures]){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<reference.length;i++){
    const axis=i%3,value=reference[i];
    min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);
  }
  const centre=min.map((v,i)=>(v+max[i])/2);
  let radiusSquared=0;
  for(let i=0;i<reference.length;i+=3){
    radiusSquared=Math.max(radiusSquared,(reference[i]-centre[0])**2+(reference[i+1]-centre[1])**2+(reference[i+2]-centre[2])**2);
  }
  return {centre,radius:Math.sqrt(radiusSquared),postures};
}
export function orbitDistance(radius,fov,aspect,fill=.96){
  const halfAngle=Math.atan(Math.tan(fov/2)*Math.min(1,aspect)*fill);
  return Math.max(.01,radius)/Math.sin(halfAngle);
}
// One fixed distance fits the sampled postures at every azimuth of the
// chosen orbit elevation. The static sphere covers arbitrary elevations.
export function postureDistance(postures,centre,elevation,fov,aspect,fill=.96){
  const t=Math.tan(fov/2)*fill,tx=t*Math.max(.01,aspect);
  const c=Math.cos(elevation),s=Math.sin(elevation);
  const horizontal=Math.hypot(c,1/tx);
  let distance=.01;
  for(const points of postures)for(let i=0;i<points.length;i+=3){
    const r=Math.hypot(points[i]-centre[0],points[i+2]-centre[2]),y=points[i+1]-centre[1];
    distance=Math.max(distance,r*horizontal+y*s,
      r*Math.abs(c-s/t)+y*(s+c/t),
      r*Math.abs(c+s/t)+y*(s-c/t));
  }
  return distance;
}
