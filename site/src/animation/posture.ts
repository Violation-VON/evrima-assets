import type { Animation } from "@evrima-assets/models";
import animationRules from "./rules.json";

const stateRoles = {
    standing: "stand",
    resting: "rest",
    sleeping: "sleeping",
} as const;
export type Posture = keyof typeof stateRoles;
export type PostureRole =
    | "stand"
    | "enter"
    | "rest"
    | "leave"
    | "sleep"
    | "sleeping"
    | "wake";
export interface PostureFamily extends Partial<Record<PostureRole, number>> {
    age: string;
    id: string;
    canRest: boolean;
    canSleep: boolean;
}
export interface PostureStep {
    index: number;
    once: boolean;
}

function buildPostureFamilies(clips: readonly Animation[]) {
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
        if (!groups.has(age)) groups.set(age, new Map());
        const group = groups.get(age)!;
        if (!group.has(suffix)) group.set(suffix, index);
    }

    const families: PostureFamily[] = [];
    for (const [age, group] of groups) {
        for (const definition of animationRules.postureFamilies) {
            const family: PostureFamily = {
                age,
                id: definition.id,
                canRest: false,
                canSleep: false,
            };
            for (const [role, aliases] of Object.entries(definition.roles)) {
                family[role as PostureRole] = aliases
                    .map((alias) => group.get(alias))
                    .find((index) => index !== undefined);
            }
            const available = (role: string) =>
                family[role as PostureRole] !== undefined;
            family.canRest = ["stand", "enter", "rest", "leave"].every(
                available,
            );
            family.canSleep =
                family.canRest &&
                ["sleep", "sleeping", "wake"].every(available);
            if (family.canRest) families.push(family);
        }
    }
    return families;
}

function selectFamily(families: PostureFamily[], age: string, target: Posture) {
    const capable = (family: PostureFamily) =>
        target === "sleeping" ? family.canSleep : family.canRest;
    return (
        families.find((family) => family.age === age && capable(family)) ??
        families.find((family) => family.age === "adult" && capable(family)) ??
        families.find(capable)
    );
}

function identify(families: PostureFamily[], index: number) {
    for (const family of families) {
        for (const [state, role] of Object.entries(stateRoles)) {
            if (family[role as PostureRole] === index)
                return { state: state as Posture, family };
        }
    }
    return null;
}

function planPosture(
    family: PostureFamily | null | undefined,
    from: Posture,
    to: Posture,
) {
    if (
        !family?.canRest ||
        !stateRoles[from] ||
        !stateRoles[to] ||
        ((from === "sleeping" || to === "sleeping") && !family.canSleep)
    )
        return null;

    const steps: PostureStep[] = [];
    const once = (role: PostureRole) =>
        steps.push({ index: family[role]!, once: true });
    if (from === "sleeping" && to !== "sleeping") {
        once("wake");
        from = "resting";
    }
    if (from === "standing" && to !== "standing") {
        once("enter");
        from = "resting";
    }
    if (from === "resting" && to === "standing") once("leave");
    if (from === "resting" && to === "sleeping") once("sleep");
    steps.push({ index: family[stateRoles[to]]!, once: false });
    return steps;
}

export { buildPostureFamilies, selectFamily, identify, planPosture };
