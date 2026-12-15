// Semantic locomotion groups, using the original sequence suffixes.
// Every selected motion retains its identity when changing growth.
const stages=['hatchling','juvenile','subadult','adult','elder'];
const definitions=[
  ['idle','Idle',['idle','idlestill','idle2']],
  ['walk','Walk',['walkf','walkfv3']],
  ['trot','Trot',['trotf']],
  ['run','Run',['runf','runfaggressive','runhopf']],
  ['swim','Swim',['swimf','surfaceswimf','swimsurfacef']],
  ['underwater','Underwater swim',['underwaterswimf']],
  ['swimidle','Swim idle',['swimidle']],
  ['glide','Glide',['glidef','glideforward']],
  ['quadidle','Ground idle',['quadidle']],
  ['quadwalk','Ground walk',['quadwalkf']],
  ['quadrun','Ground run',['quadrunf']]
];
export function ageAt(growth) {
  return stages[growth<.25?0:growth<.5?1:growth<.75?2:growth<.875?3:4];
}
export function motionGroups(clips) {
  const groups=[];
  for(const [id,label,aliases] of definitions){
    const variants=[];
    for(const [index,clip] of clips.entries()){
      const match=clip.name.toLowerCase().match(/^a_.+?_(hatchling|juvenile|subadult|adult|elder)_(.+)$/);
      if(!match)continue;
      const priority=aliases.indexOf(match[2].replaceAll('_',''));
      if(priority>=0)variants.push({index,age:match[1],priority});
    }
    if(variants.length)groups.push({id,label,variants});
  }
  return groups;
}
export function resolveMotion(group,age) {
  if(!group?.variants.length)return null;
  const target=stages.indexOf(age);
  return [...group.variants].sort((a,b)=>
    Math.abs(stages.indexOf(a.age)-target)-Math.abs(stages.indexOf(b.age)-target)||
    a.priority-b.priority||stages.indexOf(b.age)-stages.indexOf(a.age)||a.index-b.index)[0];
}

const anchor={hatchling:0,juvenile:.25,subadult:.5,adult:.75,elder:1};
export function motionBlend(group,growth){
  if(!group?.variants.length)return [];
  const variants=stages.map(age=>group.variants.filter(v=>v.age===age).sort((a,b)=>a.priority-b.priority||a.index-b.index)[0]).filter(Boolean);
  if(growth<=anchor[variants[0].age])return [{...variants[0],weight:1}];
  for(let i=1;i<variants.length;i++){
    const a=variants[i-1],b=variants[i],lo=anchor[a.age],hi=anchor[b.age];
    if(growth<=hi){
      const t=(growth-lo)/(hi-lo),w=t*t*(3-2*t);
      return [{...a,weight:1-w},{...b,weight:w}].filter(v=>v.weight>1e-6);
    }
  }
  return [{...variants.at(-1),weight:1}];
}
