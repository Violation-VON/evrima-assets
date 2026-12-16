import animationRules from './animation-rules.json' with {type: 'json'};
import {ageAt, growthStages as stages, growthAnchors as anchors, smoothBlend} from './growth.mjs';

const definitions = animationRules.motions;

function clipInfo(clip, index) {
  const match = clip.name.match(/^(?:a|am)_.+?_(hatchling|juvenile|subadult|adult|elder)_(.+)$/i);
  const age = match?.[1].toLowerCase() ?? 'adult';
  const name = match?.[2] ?? clip.name.replace(/^(?:a|am)_[^_]+_/i, '');
  return {
    index, age,
    suffix: name.toLowerCase().replaceAll('_', ''),
    label: name.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '),
  };
}

function motionGroups(clips) {
  const variants = clips.map(clipInfo);
  const groups = [];
  const claimed = new Set();

  for (const [id, label, aliases] of definitions) {
    const matches = [];
    for (const variant of variants) {
      const priority = aliases.indexOf(variant.suffix);
      if (priority >= 0) {
        matches.push({...variant, priority});
        claimed.add(variant.index);
      }
    }
    if (matches.length) groups.push({id, label, variants: matches});
  }

  // Every remaining native sequence is selectable, including incomplete transitions.
  const additional = new Map();
  for (const variant of variants) {
    if (claimed.has(variant.index)) continue;
    const {suffix, label} = variant;
    if (!additional.has(suffix)) {
      additional.set(suffix, {id: 'clip:' + suffix, label, variants: []});
    }
    additional.get(suffix).variants.push({...variant, priority: 0});
  }
  return [...groups, ...additional.values()];
}

function compareVariant(a, b, preferred) {
  return Number(b.suffix === preferred) - Number(a.suffix === preferred)
    || a.priority - b.priority
    || a.index - b.index;
}

function resolveMotion(group, age, preferred = '') {
  if (!group?.variants.length) return null;
  const target = stages.indexOf(age);
  return [...group.variants].sort((a, b) =>
    Math.abs(stages.indexOf(a.age) - target) - Math.abs(stages.indexOf(b.age) - target)
    || Number(b.suffix === preferred) - Number(a.suffix === preferred)
    || a.priority - b.priority
    || stages.indexOf(b.age) - stages.indexOf(a.age)
    || a.index - b.index
  )[0];
}

function motionBlend(group, growth, preferred = '') {
  if (!group?.variants.length) return [];
  const variants = stages.map(age => group.variants
    .filter(variant => variant.age === age)
    .sort((a, b) => compareVariant(a, b, preferred))[0]).filter(Boolean);
  if (growth <= anchors[variants[0].age]) return [{...variants[0], weight: 1}];

  for (let i = 1; i < variants.length; i++) {
    const a = variants[i - 1], b = variants[i];
    const lo = anchors[a.age], hi = anchors[b.age];
    if (growth <= hi) {
      const weight = smoothBlend((growth - lo) / (hi - lo));
      return [{...a, weight: 1 - weight}, {...b, weight}]
        .filter(variant => variant.weight > 0);
    }
  }
  return [{...variants.at(-1), weight: 1}];
}

export {ageAt, motionGroups, resolveMotion, motionBlend};
