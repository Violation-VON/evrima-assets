import animationRules from './animation-rules.json' with {type:'json'};

// Semantic locomotion groups, using the original sequence suffixes.
// Every selected motion retains its identity when changing growth.
const stages=['hatchling','juvenile','subadult','adult','elder'];
const definitions=animationRules.motions;
function ageAt(growth) {
  return stages[growth<.25?0:growth<.5?1:growth<.75?2:growth<.875?3:4];
}
function motionGroups(clips) {
  const groups=[];
  for(const [id,label,aliases] of definitions){
    const variants=[];
    for(const [index,clip] of clips.entries()){
      const match=clip.name.toLowerCase().match(/^a_.+?_(hatchling|juvenile|subadult|adult|elder)_(.+)$/);
      if(!match)continue;
      const priority=aliases.indexOf(match[2].replaceAll('_',''));
      if(priority>=0)variants.push({index,age:match[1],priority,suffix:match[2].replaceAll('_','')});
    }
    if(variants.length)groups.push({id,label,variants});
  }
  // Expose native clips that do not match a known semantic role.
  const claimed = new Set(groups.flatMap(group => group.variants.map(variant => variant.index)));
  const transitions = new Set(Object.values(animationRules.posture).flat());
  const additional = new Map();
  for (const [index, clip] of clips.entries()) {
    if (claimed.has(index)) continue;
    const match = clip.name.match(/^a_.+?_(hatchling|juvenile|subadult|adult|elder)_(.+)$/i);
    const age = match?.[1].toLowerCase() ?? 'adult';
    const name = match?.[2] ?? clip.name.replace(/^a_[^_]+_/i, '');
    const suffix = name.toLowerCase().replaceAll('_', '');
    if (transitions.has(suffix)) continue;
    if (!additional.has(suffix)) additional.set(suffix, {id: 'clip:' + suffix, label: name.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '), variants: []});
    additional.get(suffix).variants.push({index, age, priority: 0, suffix});
  }
  return [...groups, ...additional.values()];
}
function resolveMotion(group,age,preferred='') {
  if(!group?.variants.length)return null;
  const target=stages.indexOf(age);
  return [...group.variants].sort((a,b)=>
    Math.abs(stages.indexOf(a.age)-target)-Math.abs(stages.indexOf(b.age)-target)||
    Number(b.suffix===preferred)-Number(a.suffix===preferred)||a.priority-b.priority||stages.indexOf(b.age)-stages.indexOf(a.age)||a.index-b.index)[0];
}

const anchor={hatchling:0,juvenile:.25,subadult:.5,adult:.75,elder:1};
function motionBlend(group,growth,preferred=''){
  if(!group?.variants.length)return [];
  const variants=stages.map(age=>group.variants.filter(v=>v.age===age).sort((a,b)=>Number(b.suffix===preferred)-Number(a.suffix===preferred)||a.priority-b.priority||a.index-b.index)[0]).filter(Boolean);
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

export {ageAt,motionGroups,resolveMotion,motionBlend};
