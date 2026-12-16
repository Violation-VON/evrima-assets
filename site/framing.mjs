// Stable world-space centre of the reference pose envelope, not a
// camera-dependent offset. Fit the actual vertices rather than box corners.
export function frameEnvelope(samples){
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
  for(const points of samples)for(let i=0;i<points.length;i++){
    const axis=i%3,value=points[i];
    min[axis]=Math.min(min[axis],value);max[axis]=Math.max(max[axis],value);
  }
  const centre=min.map((v,i)=>(v+max[i])/2);
  let radiusSquared=0;
  for(const points of samples)for(let i=0;i<points.length;i+=3){
    radiusSquared=Math.max(radiusSquared,(points[i]-centre[0])**2+(points[i+1]-centre[1])**2+(points[i+2]-centre[2])**2);
  }
  return {centre,radius:Math.sqrt(radiusSquared)};
}
export function orbitDistance(radius,fov,aspect,fill=.96){
  const halfAngle=Math.atan(Math.tan(fov/2)*Math.min(1,aspect)*fill);
  return Math.max(.01,radius)/Math.sin(halfAngle);
}
