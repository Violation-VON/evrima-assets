// Shared chronological preview stages; native curves control visual progression.
export const growthStages = ['hatchling', 'juvenile', 'subadult', 'adult', 'elder'];
export const growthAnchors = {hatchling: 0, juvenile: .25, subadult: .5, adult: .75, elder: 1};
export const adultGrowth = growthAnchors.adult;
export const smoothBlend = t => t * t * (3 - 2 * t);

export function ageAt(growth) {
  if (growth >= growthAnchors.elder) return 'elder';
  return growthStages.slice(0, -1).reverse().find(stage => growth >= growthAnchors[stage]) ?? 'hatchling';
}

function bezier(a, b, c, d, t) {
  const u = 1 - t;
  return u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*d;
}

function tangentControl(key, side, dt) {
  const tangent = key[side.toLowerCase() + 'Tangent'] ?? 0;
  const mode = key.tangentWeightMode;
  const weighted = mode === 'RCTWM_WeightedBoth' || mode === 'RCTWM_Weighted' + side;
  const distance = weighted
    ? (key[side.toLowerCase() + 'TangentWeight'] ?? 0) / Math.hypot(1, tangent)
    : dt / 3;
  const sign = side === 'Leave' ? 1 : -1;
  return [key.time + sign * distance, key.value + sign * distance * tangent];
}

function cubicCurve(a, b, x) {
  const dt = b.time - a.time;
  const [x1, y1] = tangentControl(a, 'Leave', dt);
  const [x2, y2] = tangentControl(b, 'Arrive', dt);
  let low = 0, high = 1;
  // Solve the time coordinate of the weighted Bezier segment.
  for (let i = 0; i < 32; i++) {
    const mid = (low + high) / 2;
    if (bezier(a.time, x1, x2, b.time, mid) < x) low = mid;
    else high = mid;
  }
  return bezier(a.value, y1, y2, b.value, (low + high) / 2);
}

function evaluateCurve(keys, x) {
  if (!keys?.length) return x;
  if (x <= keys[0].time) return keys[0].value;
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1], b = keys[i];
    if (x > b.time) continue;
    if (x === b.time) return b.value;
    if (a.interpMode === 'RCIM_Constant') return a.value;
    if (a.interpMode === 'RCIM_Cubic') return cubicCurve(a, b, x);
    const t = (x - a.time) / (b.time - a.time);
    return a.value + (b.value - a.value) * t;
  }
  return keys.at(-1).value;
}
// A named target is an explicit shape preview, not evidence of runtime eligibility.
function explicitMorphStage(name) {
  const n=name.replace(/([a-z])([A-Z])/g,'$1_$2').toLowerCase();
  const tokens=n.split(/[^a-z]+/);
  if(tokens.some(t=>['gore','damage','death','wound'].includes(t)))return null;
  if(tokens.includes('female'))return 'female';
  if(tokens.includes('elder'))return 'elder';
  if(tokens.some(t=>['hatchling','hatch'].includes(t)))return 'hatchling';
  if(tokens.some(t=>['juvenile','juv'].includes(t)))return 'juvenile';
  if(tokens.some(t=>['subadult','sub'].includes(t)))return 'subadult';
  if(tokens.includes('adult'))return 'adult';
  return null;
}
// The shared client asset Curve_AcceleratedMorph_Visual_Growth contains
// this exact post-adult segment. Species curves that end at adulthood do
// not define an elder segment; use the shared morph curve for the preview
// rather than suppressing their exported elder shape entirely.
// Source: /Game/TheIsle/Core/Characters/Dinosaurs/Curve_AcceleratedMorph_Visual_Growth
const sharedElderCurve = [
  {
    "time": 0.75,
    "value": 0.75000006,
    "interpMode": "RCIM_Linear"
  },
  {
    "time": 0.875,
    "value": 1,
    "interpMode": "RCIM_Linear"
  }
];

function elderProgress(g,keys) {
  const start=evaluateCurve(keys,adultGrowth),end=evaluateCurve(keys,1);
  if(end<=start+1e-6)return null;
  return Math.max(0,Math.min(1,(evaluateCurve(keys,g)-start)/(end-start)));
}
function hasElderRamp(native) {
  return native?.flags?.bHasElderStage!==false && !!native?.curve?.length &&
    elderProgress(1,native.curve)!==null;
}
function visualGrowth(g,native,prime=false) {
  const keys=native?.curve;
  if(g<=adultGrowth){
    if(!keys?.length)return Math.max(0,g);
    const start=evaluateCurve(keys,0),adult=evaluateCurve(keys,adultGrowth);
    const visual=evaluateCurve(keys,g);
    return adult>start?adultGrowth*Math.max(0,Math.min(1,(visual-start)/(adult-start))):Math.max(0,g);
  }
  if(!prime||native?.flags?.bHasElderStage===false)return adultGrowth;
  const curve=hasElderRamp(native)?keys:sharedElderCurve;
  return adultGrowth+(1-adultGrowth)*elderProgress(g,curve);
}
function scaleAt(g,curves,prime=true){
  const keys=(prime?curves?.prime:curves?.ordinary);
  return keys?.length?Math.max(.001,evaluateCurve(keys,g)):1;
}
function morphWeights(available,g,prime=true){
  const has=k=>available.has(k);
  const adult=has('adult')?'adult':null;
  const points=[[growthAnchors.hatchling,has('hatchling')?'hatchling':has('juvenile')?'juvenile':null],
                [growthAnchors.juvenile,has('juvenile')?'juvenile':null]];
  if(has('subadult'))points.push([growthAnchors.subadult,'subadult']);
  points.push([adultGrowth,adult],[growthAnchors.elder,prime&&has('elder')?'elder':adult]);
  const result={hatchling:0,juvenile:0,subadult:0,adult:0,elder:0};
  g=Math.max(0,Math.min(1,g));
  for(let i=1;i<points.length;i++){
    const [lo,a]=points[i-1],[hi,b]=points[i];
    if(g>hi)continue;
    const w = (g - lo) / (hi - lo);
    if(a)result[a]+=1-w;if(b)result[b]+=w;
    break;
  }
  return result;
}

export {evaluateCurve,hasElderRamp,visualGrowth,morphWeights,scaleAt,explicitMorphStage};
