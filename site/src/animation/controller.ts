import type { Animation, AnimationGraph } from "@evrima-assets/models";
import { AnimationBank } from "./bank";
import type { GrowthStage } from "../viewer/growth";
import type { MotionGroup } from "./motion";
import type { Posture, PostureFamily, PostureStep } from "./posture";
import type { BlendRoute } from "./native";
export interface PosePreference {
    motion: string | null;
    variant: string;
    posture: Posture | null;
    phase: number;
    playing: boolean;
}
type Loaded<T> = T & { clip: THREE.AnimationClip };
type LoadedMotion = Loaded<ReturnType<typeof motionBlend>[number]>;
type LoadedRouteSample = Loaded<BlendRoute["samples"][number]>;

interface MotionTransition {
    weights: Map<THREE.AnimationAction, { from: number; to: number }>;
    elapsed: number;
    duration: number;
    route: { action: THREE.AnimationAction; t: number }[] | null;
}
import * as THREE from "three";
import { $, setOptions } from "../ui/dom";
import { ageAt, motionGroups, resolveMotion, motionBlend } from "./motion";
import {
    buildPostureFamilies,
    selectFamily,
    identify,
    planPosture,
} from "./posture";
import { nativeTransitionTime, nativeBlendRoute } from "./native";

// Playback, transitions, and animation UI share one model-scoped controller.
export function createAnimationController() {
    let root: THREE.Object3D | null = null;
    let meshes: THREE.Mesh[] = [];
    let mixer: THREE.AnimationMixer | null = null;
    let action: THREE.AnimationAction | null = null;
    let bank: AnimationBank | null = null;
    let actionIndex: number | null = null;
    let movements: MotionGroup[] = [];
    let activeMotion: string | null = null;
    let animationAge: GrowthStage | null = null;
    let activeVariant = "";
    const motionActions = new Map<number, THREE.AnimationAction>();
    let postureFamilies: PostureFamily[] = [];
    let postureFamily: PostureFamily | null | undefined = null;
    let postureState: Posture | null = null;
    let postureTarget: Posture | null = null;
    let postureQueue: Loaded<PostureStep>[] = [];
    let postureFinished = false;
    let afterPosture: (() => void) | null = null;
    let nativeAnimation: AnimationGraph | null = null;
    let fadingAction: { action: THREE.AnimationAction; end: number } | null =
        null;
    let motionTransition: MotionTransition | null = null;
    let playing = false;
    let lastTimeline = 0;
    let intent = 0;
    const emptyClips: ReadonlyMap<number, THREE.AnimationClip> = new Map();

    async function prepare<T extends { index: number }>(
        items: readonly T[],
        token: number,
    ): Promise<Loaded<T>[] | null> {
        const current = bank;
        if (!current) return null;
        try {
            const loaded = await Promise.all(
                items.map(async (item) => ({
                    ...item,
                    clip: await current.load(item.index),
                })),
            );
            return token === intent && bank === current && mixer
                ? loaded
                : null;
        } catch (error) {
            if (token !== intent || bank !== current) return null;
            throw error;
        }
    }
    function report(error: unknown) {
        console.error("Animation could not be loaded", error);
    }

    function attach(
        model: THREE.Object3D,
        animations: readonly Animation[],
        modelMeshes: THREE.Mesh[],
        fetchClip: (descriptor: Animation) => Promise<THREE.AnimationClip>,
        graph: AnimationGraph,
    ) {
        root = model;
        nativeAnimation = graph;
        bank = new AnimationBank(animations, fetchClip);
        meshes = modelMeshes;
        mixer = new THREE.AnimationMixer(root);
        postureFamilies = buildPostureFamilies(animations);
        movements = motionGroups(animations);
        mixer.addEventListener("finished", (event) => {
            if (event.action === action && postureTarget)
                postureFinished = true;
        });
        setOptions(
            $("motion"),
            movements.map((motion) => [motion.id, motion.label]),
            "Static pose",
        );
    }

    function dispose() {
        ++intent;
        bank = null;
        if (mixer && root) {
            mixer.stopAllAction();
            mixer.uncacheRoot(root);
        }
        root = null;
        meshes = [];
        mixer = null;
        action = null;
        actionIndex = null;
        movements = [];
        motionActions.clear();
        activeMotion = null;
        animationAge = null;
        activeVariant = "";
        postureFamilies = [];
        postureFamily = null;
        postureState = null;
        postureTarget = null;
        postureQueue = [];
        postureFinished = false;
        afterPosture = null;
        nativeAnimation = null;
        fadingAction = null;
        motionTransition = null;
        playing = false;
        $("loop").disabled = false;
        updatePostureButtons();
    }

    function capturePose(): PosePreference {
        return {
            motion: activeMotion,
            variant: activeVariant,
            posture: postureTarget ?? postureState,
            phase: action
                ? action.time / Math.max(action.getClip().duration, 0.001)
                : 0,
            playing: !!action && playing,
        };
    }
    async function restorePose(preference: PosePreference) {
        const current = bank;
        restPose();
        const { motion, variant, posture, phase } = preference;
        if (motion && movements.some((m) => m.id === motion))
            await selectMotion(motion, variant);
        else if (posture) {
            const f = selectFamily(
                postureFamilies,
                ageAt(Number($("growth").value) / 100),
                posture,
            );
            const index =
                f?.[
                    (
                        {
                            standing: "stand",
                            resting: "rest",
                            sleeping: "sleeping",
                        } as const
                    )[posture]
                ];
            if (index !== undefined) {
                const token = ++intent;
                const prepared = await prepare([{ index }], token);
                if (prepared) startClip(prepared[0]);
            }
        }
        if (bank !== current) return;
        if (action) {
            for (const a of new Set([action, ...motionActions.values()]))
                a.time =
                    THREE.MathUtils.clamp(phase, 0, 0.999) *
                    a.getClip().duration;
            playing = preference.playing;
            mixer!.update(0);
            syncTimeline();
        }
    }
    function syncTimeline() {
        const duration = action?.getClip().duration ?? 0;
        const t = action?.time ?? 0;
        $("current").textContent = t.toFixed(2) + " s";
        $("duration").textContent = duration.toFixed(2) + " s";
        $("scrub").max = String(Math.max(duration, 0.001));
        $("scrub").value = String(t);
        $("play").textContent = playing ? "Pause" : "Play";
    }
    function setLoop() {
        if (!action || postureTarget) return;
        for (const a of new Set([action, ...motionActions.values()])) {
            a.setLoop(
                $("loop").checked ? THREE.LoopRepeat : THREE.LoopOnce,
                $("loop").checked ? Infinity : 1,
            );
            a.clampWhenFinished = !$("loop").checked;
        }
    }
    function familyFor(target: Posture) {
        if (postureState === "resting" || postureState === "sleeping")
            return postureFamily;
        const age = ageAt(Number($("growth").value) / 100);
        return selectFamily(postureFamilies, age, target);
    }
    function updatePostureButtons() {
        for (const [id, target] of [
            ["stand", "standing"],
            ["sit", "resting"],
            ["sleep", "sleeping"],
        ] as const) {
            const f = familyFor(target),
                available = !!planPosture(
                    f,
                    postureState ?? "standing",
                    target,
                );
            $(id).disabled =
                !mixer ||
                !!postureTarget ||
                !available ||
                postureState === target;
            $(id).setAttribute("aria-pressed", String(postureState === target));
        }
    }
    function clearMotionActions(keep: THREE.AnimationAction | null = null) {
        const actions = new Set([
            ...motionActions.values(),
            ...(motionTransition?.weights.keys() ?? []),
        ]);
        for (const a of actions) if (a !== keep) a.stop();
        motionTransition = null;
        motionActions.clear();
        if (keep)
            keep.stopFading().setEffectiveWeight(1).setEffectiveTimeScale(1);
    }
    function cancelPosture() {
        postureQueue = [];
        postureTarget = null;
        postureFinished = false;
        afterPosture = null;
        fadingAction?.action.stop();
        fadingAction = null;
        $("loop").disabled = false;
    }
    function advancePosture() {
        if (!mixer || !postureTarget || !postureQueue.length) return false;
        postureFinished = false;
        const step = postureQueue.shift()!,
            previous = action;
        if (fadingAction) {
            fadingAction.action.stop();
            fadingAction = null;
        }
        const next = mixer.clipAction(step.clip).reset();
        next.setEffectiveTimeScale(1).setEffectiveWeight(1);
        next.setLoop(
            step.once ? THREE.LoopOnce : THREE.LoopRepeat,
            step.once ? 1 : Infinity,
        );
        next.clampWhenFinished = step.once;
        next.play();
        if (previous && previous !== next) {
            const fade = Math.min(0.18, step.clip.duration * 0.25);
            if (fade > 0) {
                previous.fadeOut(fade);
                next.fadeIn(fade);
                fadingAction = { action: previous, end: mixer.time + fade };
            } else previous.stop();
        }
        action = next;
        actionIndex = step.index;
        playing = true;
        showMotionSelection(step.index);
        $("loop").checked = !step.once;
        $("loop").disabled = step.once;
        $("scrub").disabled = step.once;
        $("play").disabled = false;
        if (!step.once) {
            postureState = postureTarget;
            postureTarget = null;
            postureQueue = [];
            const group = showMotionSelection(step.index);
            activeMotion = group?.id ?? null;
            if (afterPosture) {
                const resume = afterPosture;
                afterPosture = null;
                resume();
                mixer!.update(0);
                syncTimeline();
                updatePostureButtons();
                return true;
            }
        } else postureState = null;
        mixer!.update(0);
        syncTimeline();
        updatePostureButtons();
    }
    function showMotionSelection(index: number) {
        const group = movements.find((m) =>
            m.variants.some((v) => v.index === index),
        );
        $("motion").value = group?.id ?? "";
        configureVariants(
            group,
            group?.variants.find((v) => v.index === index)?.suffix,
        );
        return group;
    }
    async function requestPosture(target: Posture) {
        if (!mixer || postureTarget) return;
        const f = familyFor(target),
            steps = planPosture(f, postureState ?? "standing", target);
        if (!steps) return;
        const token = ++intent;
        const prepared = await prepare(steps, token);
        if (!prepared) return;
        clearMotionActions(action);
        activeMotion = null;
        postureFamily = f;
        postureTarget = target;
        postureQueue = prepared;
        advancePosture();
    }
    function startClip(
        { index, clip }: Loaded<{ index: number }>,
        {
            preserve = false,
            motion = null,
        }: { preserve?: boolean; motion?: string | null } = {},
    ) {
        if (!mixer) return;
        const previous = action,
            wasPlaying = playing;
        const phase =
            preserve && previous
                ? previous.time / Math.max(previous.getClip().duration, 0.001)
                : 0;
        if (preserve && previous?.getClip() === clip) return;
        cancelPosture();
        clearMotionActions(previous);
        const found = identify(postureFamilies, index);
        postureState = found?.state ?? null;
        postureFamily = found?.family ?? null;
        activeMotion = motion;
        const next = mixer.clipAction(clip).reset();
        next.time = Math.min(phase, 1) * clip.duration;
        next.setEffectiveWeight(1).setEffectiveTimeScale(1);
        if (previous && previous !== next && wasPlaying) {
            const fade = Math.min(0.18, clip.duration * 0.25);
            previous.fadeOut(fade);
            next.fadeIn(fade);
            fadingAction = { action: previous, end: mixer.time + fade };
        } else if (previous && previous !== next) {
            previous.stop();
        }
        action = next;
        actionIndex = index;
        setLoop();
        action.play();
        playing = preserve ? wasPlaying : true;
        const group = showMotionSelection(index);
        activeMotion = motion ?? group?.id ?? null;
        $("scrub").disabled = false;
        $("play").disabled = false;
        mixer!.update(0);
        syncTimeline();
        updatePostureButtons();
    }
    function updateMotionTransition(dt: number) {
        if (!motionTransition) return;
        const transition = motionTransition;
        transition.elapsed = Math.min(
            transition.duration,
            transition.elapsed + dt,
        );
        const t = transition.elapsed / transition.duration;
        const weight = t * t * (3 - 2 * t);
        let routed: Map<THREE.AnimationAction, number> | null = null;
        if (transition.route) {
            const samples = transition.route;
            const hi = Math.max(
                1,
                samples.findIndex((s) => s.t >= t),
            );
            const left = samples[hi - 1],
                right = samples[hi];
            const u = (t - left.t) / (right.t - left.t);
            routed = new Map([
                [left.action, 1 - u],
                [right.action, u],
            ]);
        }
        for (const [a, range] of transition.weights) {
            a.setEffectiveWeight(
                routed
                    ? (routed.get(a) ?? 0)
                    : THREE.MathUtils.lerp(range.from, range.to, weight),
            );
            if (t === 1 && range.to === 0) a.stop();
        }
        if (t === 1) motionTransition = null;
    }
    function blendMotion(
        blend: LoadedMotion[],
        {
            crossfade = false,
            restart = false,
            duration: fadeDuration = 0.3,
            route = null,
        }: {
            crossfade?: boolean;
            restart?: boolean;
            duration?: number;
            route?: LoadedRouteSample[] | null;
        } = {},
    ) {
        if (!mixer || !activeMotion || postureTarget) return;
        if (!blend.length) return;
        const primary = blend.reduce((a, b) => (b.weight > a.weight ? b : a));
        const duration = blend.reduce(
            (sum, v) => sum + v.clip.duration * v.weight,
            0,
        );
        const phase =
            !restart && action
                ? THREE.MathUtils.clamp(
                      action.time / Math.max(action.getClip().duration, 0.001),
                      0,
                      1,
                  )
                : 0;
        if (fadingAction) {
            fadingAction.action.stop();
            fadingAction = null;
        }
        const previous = new Set(
            [
                ...motionActions.values(),
                ...(motionTransition?.weights.keys() ?? []),
                action,
            ].filter((a): a is THREE.AnimationAction => !!a),
        );
        const prior = new Map(
            [...previous].map((a) => [a, a.getEffectiveWeight()]),
        );
        const shouldFade =
            previous.size > 0 &&
            (crossfade || !!motionTransition) &&
            fadeDuration > 0;
        const weights = new Map(
            [...prior].map(([a, from]) => [a, { from, to: 0 }]),
        );
        motionActions.clear();
        for (const v of blend) {
            const a = mixer.clipAction(v.clip);
            if (!previous.has(a)) a.reset();
            a.stopFading().stopWarping();
            a.enabled = true;
            a.paused = false;
            if (!crossfade || !previous.has(a) || restart)
                a.time = phase * v.clip.duration;
            const from = prior.get(a) ?? 0;
            a.setEffectiveWeight(
                shouldFade ? from : v.weight,
            ).setEffectiveTimeScale(
                v.clip.duration / Math.max(duration, 0.001),
            );
            a.play();
            motionActions.set(v.index, a);
            weights.set(a, { from, to: v.weight });
        }
        if (shouldFade) {
            let routeActions: MotionTransition["route"] = null;
            if (route && blend.length === 1 && previous.size === 1) {
                routeActions = route.map((sample) => {
                    const a = mixer!.clipAction(sample.clip);
                    if (!weights.has(a)) {
                        a.reset();
                        a.time = phase * a.getClip().duration;
                        a.setLoop(THREE.LoopRepeat, Infinity)
                            .setEffectiveWeight(0)
                            .setEffectiveTimeScale(1)
                            .play();
                        weights.set(a, { from: 0, to: 0 });
                    }
                    return { action: a, t: sample.t };
                });
            }
            for (const [a, { from }] of weights)
                a.stopFading().setEffectiveWeight(from);
            motionTransition = {
                weights,
                elapsed: 0,
                duration: fadeDuration,
                route: routeActions,
            };
        } else {
            for (const [a, { to }] of weights) if (to === 0) a.stop();
            motionTransition = null;
        }
        action = motionActions.get(primary.index) ?? null;
        actionIndex = action ? primary.index : null;
        setLoop();

        const posture = identify(postureFamilies, primary.index);
        postureState =
            posture?.state ??
            (activeMotion === "sleep" ? "sleeping" : "standing");
        postureFamily = posture?.family ?? null;
        $("motion").value = activeMotion;
        $("scrub").disabled = false;
        $("play").disabled = false;
        mixer!.update(0);
        syncTimeline();
        updatePostureButtons();
    }
    function configureVariants(group: MotionGroup | undefined, preferred = "") {
        const variants = new Map<string, string>();
        for (const variant of [...(group?.variants ?? [])].sort(
            (a, b) => a.priority - b.priority,
        )) {
            if (!variants.has(variant.suffix))
                variants.set(variant.suffix, variant.label);
        }
        setOptions(
            $("variant"),
            [...variants],
            variants.size ? undefined : "Variant",
        );
        activeVariant = variants.has(preferred)
            ? preferred
            : (variants.keys().next().value ?? "");
        $("variant").value = activeVariant;
        $("variant").disabled = variants.size < 2;
    }
    async function selectMotion(
        id: string,
        preferred = "",
        fromPosture = false,
    ) {
        const age = ageAt(Number($("growth").value) / 100),
            group = movements.find((m) => m.id === id);
        const previousVariant = activeVariant;
        configureVariants(group, preferred);
        const variant = resolveMotion(group, age, activeVariant);
        if (!variant) return;
        const growth = Number($("growth").value) / 100;
        const token = ++intent;
        const current = bank;
        if (!current) return;
        const selectedVariant = activeVariant;
        const blend = await prepare(
            motionBlend(group, growth, selectedVariant),
            token,
        );
        if (!blend?.length) return;
        // Leave the currently playing posture through its authored wake/rise clips.
        const dest =
            identify(postureFamilies, variant.index)?.state ?? "standing";
        if (
            !fromPosture &&
            !postureTarget &&
            (postureState === "resting" || postureState === "sleeping") &&
            dest === "standing"
        ) {
            const steps = planPosture(postureFamily, postureState, "standing");
            if (steps) {
                const prepared = await prepare(steps, token);
                if (!prepared) return;
                clearMotionActions(action);
                activeMotion = null;
                postureTarget = "standing";
                postureQueue = prepared;
                afterPosture = () =>
                    selectMotion(id, selectedVariant, true).catch(report);
                advancePosture();
                return;
            }
        }
        const route =
            !motionTransition && blend.length === 1 && motionActions.size <= 1
                ? nativeBlendRoute(
                      nativeAnimation,
                      current.animations,
                      actionIndex === null
                          ? undefined
                          : current.animations[actionIndex]?.name,
                      current.animations[blend[0].index].name,
                  )
                : null;
        const routeSamples = route ? await prepare(route.samples, token) : null;
        if (route && !routeSamples) return;
        const transitionTime =
            route?.duration ??
            nativeTransitionTime(
                nativeAnimation,
                activeMotion,
                previousVariant,
                id,
                selectedVariant,
            );
        const locomotionIds = [
            "idle",
            "walk",
            "trot",
            "run",
            "swim",
            "underwater",
            "fly",
            "glide",
            "quadidle",
            "quadwalk",
            "quadrun",
        ];
        const sameLocomotion =
            !!activeMotion &&
            locomotionIds.includes(activeMotion) &&
            locomotionIds.includes(id);
        const restart =
            (!sameLocomotion && activeMotion !== id) ||
            (!playing &&
                action?.paused &&
                action.time >= action.getClip().duration);
        cancelPosture();
        activeMotion = id;
        activeVariant = selectedVariant;
        animationAge = age;
        playing = true;
        blendMotion(blend, {
            crossfade: true,
            restart,
            duration: transitionTime ?? 0.3,
            route: routeSamples,
        });
    }
    async function syncMotionGrowth(growth: number) {
        if (postureTarget) return;
        const age = ageAt(growth);
        if (activeMotion) {
            const token = ++intent;
            const blend = motionBlend(
                movements.find((m) => m.id === activeMotion),
                growth,
                activeVariant,
            );
            const prepared = await prepare(blend, token);
            if (prepared) {
                animationAge = age;
                blendMotion(prepared);
            }
            return;
        }
        if (age === animationAge) return;
        animationAge = age;
        if (postureState === "resting" || postureState === "sleeping") {
            const family = selectFamily(postureFamilies, age, postureState);
            const index =
                family?.[postureState === "resting" ? "rest" : "sleeping"];
            if (index !== undefined) {
                const token = ++intent;
                const prepared = await prepare([{ index }], token);
                if (prepared) startClip(prepared[0], { preserve: true });
            }
        }
    }
    function restPose() {
        ++intent;
        if (!mixer) return;
        cancelPosture();
        clearMotionActions();
        mixer.stopAllAction();
        action = null;
        actionIndex = null;
        playing = false;
        postureState = null;
        postureFamily = null;
        activeMotion = null;
        $("motion").value = "";
        setOptions($("variant"), [], "Variant");
        for (const mesh of meshes)
            if (mesh instanceof THREE.SkinnedMesh) mesh.pose();

        $("scrub").disabled = true;
        $("play").disabled = true;
        syncTimeline();
        updatePostureButtons();
    }

    function tick(now: number, dt: number) {
        if (!mixer || !action || !playing) return;
        updateMotionTransition(dt);
        mixer.update(dt * Number($("speed").value));
        if (fadingAction && mixer.time >= fadingAction.end) {
            fadingAction.action.stop();
            fadingAction = null;
        }
        if (postureFinished) {
            const resumed = advancePosture();
            if (!resumed && !postureTarget)
                syncMotionGrowth(Number($("growth").value) / 100).catch(report);
        }
        if (!postureTarget && !$("loop").checked && action?.paused) {
            updateMotionTransition(Infinity);
            playing = false;
            syncTimeline();
        } else if (now - lastTimeline >= 100) {
            lastTimeline = now;
            syncTimeline();
        }
    }

    function bindControls() {
        for (const [id, target] of [
            ["stand", "standing"],
            ["sit", "resting"],
            ["sleep", "sleeping"],
        ] as const) {
            $(id).addEventListener("click", () =>
                requestPosture(target).catch(report),
            );
        }
        $("motion").addEventListener("change", () => {
            if ($("motion").value)
                selectMotion($("motion").value).catch(report);
            else restPose();
        });
        $("variant").addEventListener("change", () => {
            if (activeMotion)
                selectMotion(activeMotion, $("variant").value).catch(report);
        });
        $("play").addEventListener("click", () => {
            if (!action) return;
            if (
                action.paused &&
                !playing &&
                action.time >= action.getClip().duration
            ) {
                if (activeMotion)
                    selectMotion(activeMotion, activeVariant).catch(report);
                else if (actionIndex !== null)
                    startClip({ index: actionIndex, clip: action.getClip() });
                return;
            }
            playing = !playing;
            syncTimeline();
        });
        $("loop").addEventListener("change", setLoop);
        $("scrub").addEventListener("input", () => {
            if (!action) return;
            playing = false;
            updateMotionTransition(Infinity);
            action.paused = false;
            action.enabled = true;
            action.time = Number($("scrub").value);
            const phase =
                action.time / Math.max(action.getClip().duration, 0.001);
            for (const motionAction of motionActions.values()) {
                motionAction.paused = false;
                motionAction.enabled = true;
                motionAction.time = phase * motionAction.getClip().duration;
            }
            mixer!.update(0);
            syncTimeline();
        });
    }

    return {
        attach,
        dispose,
        bindControls,
        tick,
        capturePose,
        restorePose,
        syncMotionGrowth,
        updatePostureButtons,
        get loadedClips() {
            return bank?.loadedClips ?? emptyClips;
        },
        get movements() {
            return movements;
        },
        get postureFamilies() {
            return postureFamilies;
        },
    };
}
