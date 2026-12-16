// Fit the reference geometry once, with a centred perspective frustum.
export function fitFrame(points,right,up,forward,fov,aspect,fill=.90){
  const tanY=Math.tan(fov/2)*fill,tanX=tanY*Math.max(aspect,.01);
  let left=Infinity,rightEdge=-Infinity,bottom=Infinity,top=-Infinity,near=-Infinity;
  for(let i=0;i<points.length;i+=3){
    const x=points[i],y=points[i+1],z=points[i+2];
    const h=x*right[0]+y*right[1]+z*right[2];
    const v=x*up[0]+y*up[1]+z*up[2];
    const d=x*forward[0]+y*forward[1]+z*forward[2];
    left=Math.min(left,h-tanX*d);rightEdge=Math.max(rightEdge,h+tanX*d);
    bottom=Math.min(bottom,v-tanY*d);top=Math.max(top,v+tanY*d);
    near=Math.max(near,d);
  }
  const distance=Math.max(.01,near+.01,(rightEdge-left)/(2*tanX),(top-bottom)/(2*tanY));
  return {distance,x:(left+rightEdge)/2,y:(bottom+top)/2};
}
