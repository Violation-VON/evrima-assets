// One-time perspective fit of actual vertices around the selected orbit target.
// Coordinates are relative to the model centre; axes are unit vectors.
export function fitDistance(points,right,up,forward,fov,aspect,fill=.92){
  const tanY=Math.tan(fov/2)*fill,tanX=tanY*Math.max(aspect,.01);
  let distance=.01;
  for(let i=0;i<points.length;i+=3){
    const x=points[i],y=points[i+1],z=points[i+2];
    const horizontal=x*right[0]+y*right[1]+z*right[2];
    const vertical=x*up[0]+y*up[1]+z*up[2];
    const depth=x*forward[0]+y*forward[1]+z*forward[2];
    distance=Math.max(distance,depth+Math.max(Math.abs(horizontal)/tanX,Math.abs(vertical)/tanY));
  }
  return distance;
}
