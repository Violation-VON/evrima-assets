import type { GrowthStage } from "../viewer/growth";
import type { Animation } from "@evrima-assets/models";
import { animationRules } from "./rules";
import {
    ageAt,
    growthStages as stages,
    growthAnchors as anchors,
    smoothBlend,
} from "../viewer/growth";

const definitions = animationRules.motions;
export interface MotionVariant {
    index: number;
    age: GrowthStage;
    name: string;
    suffix: string;
    label: string;
    montage: boolean;
    priority: number;
}
export interface MotionGroup {
    id: string;
    label: string;
    variants: MotionVariant[];
}

const format = (name: string) =>
    name.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ");
function clipInfo(
    clip: Animation,
    index: number,
): Omit<MotionVariant, "priority"> {
    const match = clip.name.match(
        /^(a|am)-.+?-(hatchling|juvenile|subadult|adult|elder)-(.+)$/i,
    );
    const age =
        stages.find((stage) => stage === match?.[2]?.toLowerCase()) ?? "adult";
    const name = match?.[3] ?? clip.name.replace(/^(?:a|am)-[^-]+-/i, "");
    return {
        index,
        age,
        name,
        suffix: name.toLowerCase().replaceAll("-", ""),
        label: format(name),
        montage: match?.[1]?.toLowerCase() === "am",
    };
}
const directions = "(?:F|B|L|R|FL|FR|LF|RF|BL|BR|SF|U|D|DL|DR|UL|UR)(?:\\d+)?";
const directional = new RegExp("^(.+?)(?:-?" + directions + ")$");
const locomotion: [string, string, RegExp][] = [
    ["quadwalk", "Ground walk", /^quadwalk/],
    ["quadrun", "Ground run", /^quadrun/],
    ["quadidle", "Ground idle", /^quadidle/],
    ["underwater", "Underwater swim", /^underwaterswim/],
    ["swimidle", "Swim idle", /^swimidle/],
    ["swim", "Swim", /^(?:surface)?swim(?:surface)?(?:[fblr]|$)/],
    ["walk", "Walk", /^walk(?:[fblr]|$)/],
    ["trot", "Trot", /^trot(?:[fblr]|$)/],
    ["run", "Run", /^run(?:[fblrs]|hop|$)/],
    ["fly", "Fly", /^(?:fly|flight|flap)/],
    ["glide", "Glide", /^glide/],
    ["sleep", "Sleep", /^sleepidle/],
    ["idle", "Idle", /^idle/],
];
function familyFor(v: Omit<MotionVariant, "priority">): [string, string] {
    const known = definitions.find(([, , aliases]) =>
        aliases.includes(v.suffix),
    );
    if (known) return [known[0], known[1]];
    const move = locomotion.find(([, , pattern]) => pattern.test(v.suffix));
    if (move) return [move[0], move[1]];
    const first = v.name.split("-")[0] ?? v.name;
    const direction = first.match(directional);
    const natural = direction?.[1] ?? first.replace(/\d+$/, "");
    // Group only names that share an explicit asset-name family. Keep the
    // complete original suffix selectable rather than inventing a variant.
    return ["clip:" + natural.toLowerCase(), format(natural)];
}
function motionGroups(clips: readonly Animation[]): MotionGroup[] {
    const groups = new Map<string, MotionGroup>();
    for (const [index, clip] of clips.entries()) {
        if (clip.additiveType) continue; // An additive sequence requires its native graph/base pose.
        const v = clipInfo(clip, index);
        const [id, label] = familyFor(v);
        const group = groups.get(id) ?? { id, label, variants: [] };
        groups.set(id, group);
        const aliases = definitions.find((d) => d[0] === id)?.[2] ?? [];
        const priority = aliases.includes(v.suffix)
            ? aliases.indexOf(v.suffix)
            : aliases.length + 1;
        group.variants.push({
            ...v,
            priority: priority * 2 + Number(v.montage),
        });
    }
    const rank = (id: string) => definitions.findIndex((d) => d[0] === id);
    return [...groups.values()].sort((a, b) => {
        const ar = rank(a.id),
            br = rank(b.id);
        return (
            (ar < 0 ? Infinity : ar) - (br < 0 ? Infinity : br) ||
            a.label.localeCompare(b.label)
        );
    });
}
function compareVariant(a: MotionVariant, b: MotionVariant, preferred: string) {
    return (
        Number(b.suffix === preferred) - Number(a.suffix === preferred) ||
        a.priority - b.priority ||
        a.index - b.index
    );
}

function resolveMotion(
    group: MotionGroup | undefined,
    age: GrowthStage,
    preferred = "",
) {
    if (!group?.variants.length) return null;
    const target = stages.indexOf(age);
    const exact = group.variants.filter((v) => v.suffix === preferred);
    return [...(exact.length ? exact : group.variants)].sort(
        (a, b) =>
            Math.abs(stages.indexOf(a.age) - target) -
                Math.abs(stages.indexOf(b.age) - target) ||
            Number(b.suffix === preferred) - Number(a.suffix === preferred) ||
            a.priority - b.priority ||
            stages.indexOf(b.age) - stages.indexOf(a.age) ||
            a.index - b.index,
    )[0];
}

function motionBlend(
    group: MotionGroup | undefined,
    growth: number,
    preferred = "",
) {
    if (!group?.variants.length) return [];
    const exact = group.variants.filter((v) => v.suffix === preferred);
    const source = exact.length ? exact : group.variants;
    const variants = stages.flatMap((age) => {
        const best = source
            .filter((variant) => variant.age === age)
            .sort((a, b) => compareVariant(a, b, preferred))[0];
        return best ? [best] : [];
    });
    let previous = variants[0];
    if (!previous) return [];
    if (growth <= anchors[previous.age]) return [{ ...previous, weight: 1 }];
    for (const next of variants.slice(1)) {
        const lo = anchors[previous.age],
            hi = anchors[next.age];
        if (growth <= hi) {
            const weight = smoothBlend((growth - lo) / (hi - lo));
            return [
                { ...previous, weight: 1 - weight },
                { ...next, weight },
            ].filter((variant) => variant.weight > 0);
        }
        previous = next;
    }
    return [{ ...previous, weight: 1 }];
}

export { ageAt, motionGroups, resolveMotion, motionBlend };
