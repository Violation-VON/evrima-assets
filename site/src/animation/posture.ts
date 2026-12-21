import type { Animation } from "@evrima-assets/models";
import { animationRules } from "./rules";
import type { PostureRole } from "./rules";

export type Posture = "standing" | "resting" | "sleeping";

interface SleepClips {
    enter: number;
    hold: number;
    leave: number;
}

export interface PostureFamily {
    age: string;
    id: string;
    stand: number;
    enter: number;
    rest: number;
    leave: number;
    // A sleep capability exists only when its entire transition chain exists.
    sleep: SleepClips | null;
}

export interface PostureStep {
    index: number;
    once: boolean;
}

export function clipForPosture(
    family: PostureFamily | null | undefined,
    posture: Posture,
): number | undefined {
    if (!family) return;
    if (posture === "standing") return family.stand;
    if (posture === "resting") return family.rest;
    return family.sleep?.hold;
}

export function postureIndices(family: PostureFamily): number[] {
    const indices = [family.stand, family.enter, family.rest, family.leave];
    if (family.sleep)
        indices.push(family.sleep.enter, family.sleep.hold, family.sleep.leave);
    return indices;
}

export function buildPostureFamilies(clips: readonly Animation[]) {
    const groups = new Map<string, Map<string, number>>();
    for (const [index, clip] of clips.entries()) {
        if (clip.additiveType) continue;
        const match = clip.name
            .toLowerCase()
            .match(/^a-.+?-(adult|juvenile|hatchling|subadult|elder)-(.+)$/);
        const age = match?.[1] ?? "adult";
        const suffix = (match?.[2] ?? clip.name.replace(/^a-[^-]+-/i, ""))
            .toLowerCase()
            .replaceAll("-", "");
        const group = groups.get(age) ?? new Map<string, number>();
        if (!group.has(suffix)) group.set(suffix, index);
        groups.set(age, group);
    }

    const families: PostureFamily[] = [];
    for (const [age, group] of groups) {
        for (const definition of animationRules.postureFamilies) {
            const resolve = (role: PostureRole) =>
                definition.roles[role]
                    .map((alias) => group.get(alias))
                    .find((index) => index !== undefined);
            const stand = resolve("stand"),
                enter = resolve("enter"),
                rest = resolve("rest"),
                leave = resolve("leave");
            if (
                stand === undefined ||
                enter === undefined ||
                rest === undefined ||
                leave === undefined
            )
                continue;
            const sleep = resolve("sleep"),
                sleeping = resolve("sleeping"),
                wake = resolve("wake");
            families.push({
                age,
                id: definition.id,
                stand,
                enter,
                rest,
                leave,
                sleep:
                    sleep !== undefined &&
                    sleeping !== undefined &&
                    wake !== undefined
                        ? { enter: sleep, hold: sleeping, leave: wake }
                        : null,
            });
        }
    }
    return families;
}

export function selectFamily(
    families: PostureFamily[],
    age: string,
    target: Posture,
) {
    const capable = (family: PostureFamily) =>
        target !== "sleeping" || family.sleep !== null;
    return (
        families.find((family) => family.age === age && capable(family)) ??
        families.find((family) => family.age === "adult" && capable(family)) ??
        families.find(capable)
    );
}

export function identify(families: PostureFamily[], index: number) {
    for (const family of families) {
        for (const state of ["standing", "resting", "sleeping"] as const) {
            if (clipForPosture(family, state) === index)
                return { state, family };
        }
    }
    return null;
}

export function planPosture(
    family: PostureFamily | null | undefined,
    from: Posture,
    to: Posture,
) {
    if (
        !family ||
        ((from === "sleeping" || to === "sleeping") && !family.sleep)
    )
        return null;
    const steps: PostureStep[] = [];
    const once = (index: number) => steps.push({ index, once: true });
    if (from === "sleeping" && to !== "sleeping" && family.sleep) {
        once(family.sleep.leave);
        from = "resting";
    }
    if (from === "standing" && to !== "standing") {
        once(family.enter);
        from = "resting";
    }
    if (from === "resting" && to === "standing") once(family.leave);
    if (from === "resting" && to === "sleeping" && family.sleep)
        once(family.sleep.enter);
    const index = clipForPosture(family, to);
    if (index === undefined) return null;
    steps.push({ index, once: false });
    return steps;
}
