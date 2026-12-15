// Plan posture changes using complete, real animation sets from the loaded GLB.
const aliases = {
  stand:['idle','idlestill','idle2','hatchidle','quadidle'],
  enter:['standtosit','quadstandtosit'], rest:['sitidle'],
  leave:['sittostand','quadsittostand'],
  sleep:['sittosleep'], sleeping:['sleepidle'], wake:['sleeptosit']
};
export function buildPostureFamilies(clips) {
  const groups=new Map();
  for(const [index,clip] of clips.entries()){
    const name=clip.name.toLowerCase(), match=name.match(/^a_.+?_(adult|juvenile|hatchling|subadult)_(.+)$/);
    const age=match?.[1]??(/_sit_idle$/.test(name)?'adult':null);
    if(!age)continue;
    const suffix=(match?.[2]??'sit_idle').replaceAll('_','');
    if(!groups.has(age))groups.set(age,new Map());
    const group=groups.get(age);
    if(!group.has(suffix))group.set(suffix,index);
  }
  const families=[];
  for(const [age,group] of groups){
    const pick=keys=>keys.map(k=>group.get(k)).find(i=>i!==undefined);
    const family={age};
    for(const [role,keys] of Object.entries(aliases))family[role]=pick(keys);
    if(group.has('quadstandtosit')&&group.has('quadsittostand')){
      family.stand=pick(['quadidle','idle','idlestill']);
      family.enter=group.get('quadstandtosit');family.leave=group.get('quadsittostand');
    }
    const exists=k=>family[k]!==undefined;
    family.canRest=['stand','enter','rest','leave'].every(exists);
    family.canSleep=family.canRest&&['sleep','sleeping','wake'].every(exists);
    if(family.canRest)families.push(family);
  }
  return families;
}
export function selectFamily(families,age,target){
  const capable=f=>target==='sleeping'?f.canSleep:f.canRest;
  return families.find(f=>f.age===age&&capable(f))??families.find(f=>f.age==='adult'&&capable(f))??families.find(capable);
}
export function identify(families,index){
  for(const f of families)for(const [state,role] of [['standing','stand'],['resting','rest'],['sleeping','sleeping']])
    if(f[role]===index)return {state,family:f};
  return null;
}
export function planPosture(f,from,to){
  if(!f?.canRest||!['standing','resting','sleeping'].includes(from)||!['standing','resting','sleeping'].includes(to)||
    ((from==='sleeping'||to==='sleeping')&&!f.canSleep))return null;
  const steps=[], once=role=>steps.push({index:f[role],once:true});
  if(from==='sleeping'&&to!=='sleeping'){once('wake');from='resting';}
  if(from==='standing'&&to!=='standing'){once('enter');from='resting';}
  if(from==='resting'&&to==='standing')once('leave');
  if(from==='resting'&&to==='sleeping')once('sleep');
  steps.push({index:f[{standing:'stand',resting:'rest',sleeping:'sleeping'}[to]],once:false});
  return steps;
}
