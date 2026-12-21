import type { GrowthStage } from "../viewer/growth";
import type { Animation } from "@evrima-assets/models";
import animationRules from "./rules.json";
import {
    ageAt,
    growthStages as stages,
    growthAnchors as anchors,
    smoothBlend,
} from "../viewer/growth";

const definitions = animationRules.motions as [string, string, string[]][];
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
    const age = (match?.[2].toLowerCase() ?? "adult") as GrowthStage;
    const name = match?.[3] ?? clip.name.replace(/^(?:a|am)-[^-]+-/i, "");
    return {
        index,
        age,
        name,
        suffix: name.toLowerCase().replaceAll("-", ""),
        label: format(name),
        montage: match?.[1].toLowerCase() === "am",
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
    const first = v.name.split("-")[0];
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
        if (!groups.has(id)) groups.set(id, { id, label, variants: [] });
        const group = groups.get(id)!;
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
    const variants = stages
        .map(
            (age) =>
                source
                    .filter((variant) => variant.age === age)
                    .sort((a, b) => compareVariant(a, b, preferred))[0],
        )
        .filter(Boolean);
    if (growth <= anchors[variants[0].age])
        return [{ ...variants[0], weight: 1 }];

    for (let i = 1; i < variants.length; i++) {
        const a = variants[i - 1],
            b = variants[i];
        const lo = anchors[a.age],
            hi = anchors[b.age];
        if (growth <= hi) {
            const weight = smoothBlend((growth - lo) / (hi - lo));
            return [
                { ...a, weight: 1 - weight },
                { ...b, weight },
            ].filter((variant) => variant.weight > 0);
        }
    }
    return [{ ...variants.at(-1)!, weight: 1 }];
}

export { ageAt, motionGroups, resolveMotion, motionBlend };
