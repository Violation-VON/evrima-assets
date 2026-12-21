import type { Animation, AnimationGraph } from "@evrima-assets/models";
import type { Clip } from "./clips";
import { loadedClip } from "./clips";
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
    let clips: Clip[] = [];
    let movements: MotionGroup[] = [];
    let activeMotion: string | null = null;
    let animationAge: GrowthStage | null = null;
    let activeVariant = "";
    const motionActions = new Map<number, THREE.AnimationAction>();
    let postureFamilies: PostureFamily[] = [];
    let postureFamily: PostureFamily | null | undefined = null;
    let postureState: Posture | null = null;
    let postureTarget: Posture | null = null;
    let postureQueue: PostureStep[] = [];
    let postureFinished = false;
    let afterPosture: (() => void) | null = null;
    let nativeAnimation: AnimationGraph | null = null;
    let fadingAction: { action: THREE.AnimationAction; end: number } | null =
        null;
    let motionTransition: MotionTransition | null = null;
    let playing = false;
    let lastTimeline = 0;
    let loadClip:
        | ((descriptor: Animation) => Promise<THREE.AnimationClip>)
        | null = null;
    let intent = 0;
    const pending = new Map<number, Promise<THREE.AnimationClip>>();
    async function ensure(indices: number[], token: number) {
        const current = clips;
        await Promise.all(
            [...new Set(indices)].map(async (index) => {
                const descriptor = current[index];
                if (!descriptor || !("path" in descriptor)) return;
                if (!pending.has(index))
                    pending.set(index, loadClip!(descriptor));
                const promise = pending.get(index)!;
                try {
                    const clip = await promise;
                    if (clips === current) current[index] = clip;
                } finally {
                    if (pending.get(index) === promise) pending.delete(index);
                }
            }),
        );
        return token === intent && clips === current && !!mixer;
    }
    function report(error: unknown) {
        console.error("Animation could not be loaded", error);
    }

    function attach(
        model: THREE.Object3D,
        animations: Clip[],
        modelMeshes: THREE.Mesh[],
        fetchClip: (descriptor: Animation) => Promise<THREE.AnimationClip>,
        graph: AnimationGraph,
    ) {
        root = model;
        nativeAnimation = graph;
        clips = [...animations];
        loadClip = fetchClip;
        meshes = modelMeshes;
        mixer = new THREE.AnimationMixer(root);
        postureFamilies = buildPostureFamilies(clips);
        movements = motionGroups(clips);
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
        pending.clear();
        loadClip = null;
        if (mixer && root) {
            mixer.stopAllAction();
            mixer.uncacheRoot(root);
        }
        root = null;
        meshes = [];
        mixer = null;
        action = null;
        clips = [];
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
                if (await ensure([index], token)) startClip(index);
            }
        }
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
        const next = mixer.clipAction(loadedClip(clips[step.index])).reset();
        next.setEffectiveTimeScale(1).setEffectiveWeight(1);
        next.setLoop(
            step.once ? THREE.LoopOnce : THREE.LoopRepeat,
            step.once ? 1 : Infinity,
        );
        next.clampWhenFinished = step.once;
        next.play();
        if (previous && previous !== next) {
            const fade = Math.min(0.18, clips[step.index].duration * 0.25);
            if (fade > 0) {
                previous.fadeOut(fade);
                next.fadeIn(fade);
                fadingAction = { action: previous, end: mixer.time + fade };
            } else previous.stop();
        }
        action = next;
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
        if (
            !(await ensure(
                steps.map((step) => step.index),
                token,
            ))
        )
            return;
        clearMotionActions(action);
        activeMotion = null;
        postureFamily = f;
        postureTarget = target;
        postureQueue = steps;
        advancePosture();
    }
    function startClip(
        index: number,
        {
            preserve = false,
            motion = null,
        }: { preserve?: boolean; motion?: string | null } = {},
    ) {
        if (!mixer || !clips[index]) return;
        const previous = action,
            wasPlaying = playing;
        const phase =
            preserve && previous
                ? previous.time / Math.max(previous.getClip().duration, 0.001)
                : 0;
        if (preserve && previous?.getClip() === clips[index]) return;
        cancelPosture();
        clearMotionActions(previous);
        const found = identify(postureFamilies, index);
        postureState = found?.state ?? null;
        postureFamily = found?.family ?? null;
        activeMotion = motion;
        const next = mixer.clipAction(loadedClip(clips[index])).reset();
        next.time = Math.min(phase, 1) * clips[index].duration;
        next.setEffectiveWeight(1).setEffectiveTimeScale(1);
        if (previous && previous !== next && wasPlaying) {
            const fade = Math.min(0.18, clips[index].duration * 0.25);
            previous.fadeOut(fade);
            next.fadeIn(fade);
            fadingAction = { action: previous, end: mixer.time + fade };
        } else if (previous && previous !== next) {
            previous.stop();
        }
        action = next;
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
    function blendMotionGrowth(
        growth: number,
        {
            crossfade = false,
            restart = false,
            duration: fadeDuration = 0.3,
            route = null,
        }: {
            crossfade?: boolean;
            restart?: boolean;
            duration?: number;
            route?: BlendRoute | null;
        } = {},
    ) {
        if (!mixer || !activeMotion || postureTarget) return;
        const blend = motionBlend(
            movements.find((m) => m.id === activeMotion),
            growth,
            activeVariant,
        );
        if (!blend.length) return;
        const primary = blend.reduce((a, b) => (b.weight > a.weight ? b : a));
        const duration = blend.reduce(
            (sum, v) => sum + clips[v.index].duration * v.weight,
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
            const a = mixer.clipAction(loadedClip(clips[v.index]));
            if (!previous.has(a)) a.reset();
            a.stopFading().stopWarping();
            a.enabled = true;
            a.paused = false;
            if (!crossfade || !previous.has(a) || restart)
                a.time = phase * clips[v.index].duration;
            const from = prior.get(a) ?? 0;
            a.setEffectiveWeight(
                shouldFade ? from : v.weight,
            ).setEffectiveTimeScale(
                clips[v.index].duration / Math.max(duration, 0.001),
            );
            a.play();
            motionActions.set(v.index, a);
            weights.set(a, { from, to: v.weight });
        }
        if (shouldFade) {
            let routeActions: MotionTransition["route"] = null;
            if (route && blend.length === 1 && previous.size === 1) {
                routeActions = route.samples.map((sample) => {
                    const a = mixer!.clipAction(
                        loadedClip(clips[sample.index]),
                    );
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
        if (
            !(await ensure(
                [
                    variant.index,
                    ...motionBlend(group, growth, activeVariant).map(
                        (v) => v.index,
                    ),
                ],
                token,
            ))
        )
            return;
        const selectedVariant = activeVariant;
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
            if (
                steps &&
                (await ensure(
                    steps.map((step) => step.index),
                    token,
                ))
            ) {
                clearMotionActions(action);
                activeMotion = null;
                postureTarget = "standing";
                postureQueue = steps;
                afterPosture = () =>
                    selectMotion(id, selectedVariant, true).catch(report);
                advancePosture();
                return;
            }
        }
        const blend = motionBlend(group, growth, selectedVariant);
        const route =
            !motionTransition && blend.length === 1 && motionActions.size <= 1
                ? nativeBlendRoute(
                      nativeAnimation,
                      clips,
                      action?.getClip().name,
                      clips[blend[0].index].name,
                  )
                : null;
        if (
            route &&
            !(await ensure(
                route.samples.map((s) => s.index),
                token,
            ))
        )
            return;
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
        blendMotionGrowth(growth, {
            crossfade: true,
            restart,
            duration: transitionTime ?? 0.3,
            route,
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
            if (
                await ensure(
                    blend.map((v) => v.index),
                    token,
                )
            ) {
                animationAge = age;
                blendMotionGrowth(growth);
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
                if (await ensure([index], token))
                    startClip(index, { preserve: true });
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
                else startClip(clips.indexOf(action.getClip()));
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
        get clips() {
            return clips;
        },
        get movements() {
            return movements;
        },
        get postureFamilies() {
            return postureFamilies;
        },
    };
}
