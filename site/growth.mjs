// Evaluate extracted Unreal curve keys (linear, constant, unweighted cubic).
function evaluateCurve(keys,x){
  if(!keys?.length)return x;
  if(x<=keys[0].Time)return keys[0].Value;
  for(let i=1;i<keys.length;i++){
    const a=keys[i-1],b=keys[i],dt=b.Time-a.Time;
    if(x>b.Time||dt<=0)continue;
    const t=(x-a.Time)/dt;
    if (a.InterpMode === 'RCIM_Constant') return x === b.Time ? b.Value : a.Value;
    if(a.InterpMode==='RCIM_Cubic'&&(!a.TangentWeightMode||a.TangentWeightMode==='RCTWM_WeightedNone')&&(!b.TangentWeightMode||b.TangentWeightMode==='RCTWM_WeightedNone')){
      const t2=t*t,t3=t2*t;
      return (2*t3-3*t2+1)*a.Value+(t3-2*t2+t)*dt*(a.LeaveTangent??0)+(-2*t3+3*t2)*b.Value+(t3-t2)*dt*(b.ArriveTangent??0);
    }
    return a.Value+(b.Value-a.Value)*t;
  }
  return keys.at(-1).Value;
}
function morphStage(name){
  const n=name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase();
  if(/gore|wound|damage|injur|blood|corpse|death/.test(n))return 'hidden';
  if(/(?:^|_)female(?:_|$)|(?:^|_)male(?:_|$)/.test(n))return null;
  if(/elder|senior/.test(n))return 'elder';
  if(/hatch|hatcl|baby/.test(n))return 'hatchling';
  if(/sub_?adult|(?:^|_)sub(?:_|$)/.test(n))return 'subadult';
  if(/juvenile|juvie|(?:^|_)juv(?:_|$)/.test(n))return 'juvenile';
  if(/(?:^|_)adult(?:_|$)/.test(n))return 'adult';
  return null;
}
function visualGrowth(g,keys,prime=true){
  const visual=Math.max(0,Math.min(1,evaluateCurve(keys,g)));
  // Native curves describe morph progression, not rescaled chronological age.
  // Never enter the elder blend before the adult threshold, or on Frail.
  if(g<=.75||!prime)return Math.min(.75,visual);
  const start=evaluateCurve(keys,.75),end=evaluateCurve(keys,1);
  // Some visual curves already finish at adulthood. They provide no
  // separate elder ramp; use chronological growth for that preview.
  if(end-start<1e-6)return g;
  return .75+.25*Math.max(0,Math.min(1,(visual-start)/(end-start)));
}
function scaleAt(g,curves,prime=true){
  const keys=(prime?curves?.prime:curves?.ordinary);
  return keys?.length?Math.max(.001,evaluateCurve(keys,g)):1;
}
function morphWeights(available,g,prime=true){
  const has=k=>available.has(k);
  const adult=has('adult')?'adult':null;
  const points=[[0,has('hatchling')?'hatchling':has('juvenile')?'juvenile':null],
                [.25,has('juvenile')?'juvenile':null]];
  if(has('subadult'))points.push([.5,'subadult']);
  points.push([.75,adult],[1,prime&&has('elder')?'elder':adult]);
  const result={hatchling:0,juvenile:0,subadult:0,adult:0,elder:0};
  g=Math.max(0,Math.min(1,g));
  for(let i=1;i<points.length;i++){
    const [lo,a]=points[i-1],[hi,b]=points[i];
    if(g>hi)continue;
    const t=(g-lo)/(hi-lo),w=t*t*(3-2*t);
    if(a)result[a]+=1-w;if(b)result[b]+=w;
    break;
  }
  return result;
}

export {evaluateCurve,morphStage,visualGrowth,morphWeights,scaleAt};
