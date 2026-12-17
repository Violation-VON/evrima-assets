import animationRules from './animation-rules.json' with {type: 'json'};

const stateRoles = {standing: 'stand', resting: 'rest', sleeping: 'sleeping'};

function buildPostureFamilies(clips) {
  const groups = new Map();
  for (const [index, clip] of clips.entries()) {
    if(clip.additiveType)continue;
    const match = clip.name.toLowerCase().match(/^a_.+?_(adult|juvenile|hatchling|subadult|elder)_(.+)$/);
    const age = match?.[1] ?? 'adult';
    const suffix = (match?.[2] ?? clip.name.replace(/^a_[^_]+_/i, '')).toLowerCase().replaceAll('_', '');
    if (!groups.has(age)) groups.set(age, new Map());
    const group = groups.get(age);
    if (!group.has(suffix)) group.set(suffix, index);
  }

  const families = [];
  for (const [age, group] of groups) {
    for (const definition of animationRules.postureFamilies) {
      const family = {age, id: definition.id};
      for (const [role, aliases] of Object.entries(definition.roles)) {
        family[role] = aliases.map(alias => group.get(alias)).find(index => index !== undefined);
      }
      const available = role => family[role] !== undefined;
      family.canRest = ['stand', 'enter', 'rest', 'leave'].every(available);
      family.canSleep = family.canRest && ['sleep', 'sleeping', 'wake'].every(available);
      if (family.canRest) families.push(family);
    }
  }
  return families;
}

function selectFamily(families, age, target) {
  const capable = family => target === 'sleeping' ? family.canSleep : family.canRest;
  return families.find(family => family.age === age && capable(family))
    ?? families.find(family => family.age === 'adult' && capable(family))
    ?? families.find(capable);
}

function identify(families, index) {
  for (const family of families) {
    for (const [state, role] of Object.entries(stateRoles)) {
      if (family[role] === index) return {state, family};
    }
  }
  return null;
}

function planPosture(family, from, to) {
  if (!family?.canRest || !stateRoles[from] || !stateRoles[to]
      || ((from === 'sleeping' || to === 'sleeping') && !family.canSleep)) return null;

  const steps = [];
  const once = role => steps.push({index: family[role], once: true});
  if (from === 'sleeping' && to !== 'sleeping') {
    once('wake');
    from = 'resting';
  }
  if (from === 'standing' && to !== 'standing') {
    once('enter');
    from = 'resting';
  }
  if (from === 'resting' && to === 'standing') once('leave');
  if (from === 'resting' && to === 'sleeping') once('sleep');
  steps.push({index: family[stateRoles[to]], once: false});
  return steps;
}

export {buildPostureFamilies, selectFamily, identify, planPosture};
