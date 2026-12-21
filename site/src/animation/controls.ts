import { $, setOptions } from "../ui/dom";
import { createAnimationPlayer } from "./player";
import type { PlaybackState } from "./player";
import type { Posture } from "./posture";

const postureButtons = [
    ["stand", "standing"],
    ["sit", "resting"],
    ["sleep", "sleeping"],
] as const satisfies readonly (readonly [string, Posture])[];

export function createAnimationControls() {
    let enabled = false;
    let state: PlaybackState | undefined;
    let motions: PlaybackState["movements"] | undefined;
    let variants: PlaybackState["variants"] | undefined;

    function render() {
        if (!state) return;
        if (motions !== state.movements) {
            motions = state.movements;
            setOptions(
                $("motion"),
                motions.map(({ id, label }) => [id, label]),
                "Static pose",
            );
        }
        if (variants !== state.variants) {
            variants = state.variants;
            setOptions(
                $("variant"),
                variants,
                variants.length ? undefined : "Variant",
            );
        }
        $("motion").value = state.motion;
        $("motion").disabled = !enabled || !state.movements.length;
        $("variant").value = state.variant;
        $("variant").disabled = !enabled || state.variants.length < 2;
        $("play").textContent = state.playing ? "Pause" : "Play";
        $("play").disabled = !enabled || !state.canPlay;
        $("scrub").disabled = !enabled || !state.canScrub;
        $("scrub").max = String(Math.max(state.duration, 0.001));
        $("scrub").value = String(state.time);
        $("current").textContent = state.time.toFixed(2) + " s";
        $("duration").textContent = state.duration.toFixed(2) + " s";
        $("loop").checked = state.loop;
        $("loop").disabled = state.loopLocked;
        for (const [id, target] of postureButtons) {
            $(id).disabled = !enabled || !state.availablePostures.has(target);
            $(id).setAttribute(
                "aria-pressed",
                String(state.posture === target),
            );
        }
    }

    const player = createAnimationPlayer((next) => {
        state = next;
        render();
    });
    const report = (error: unknown) =>
        console.error("Animation could not be loaded", error);
    for (const [id, target] of postureButtons)
        $(id).addEventListener("click", () =>
            player.requestPosture(target).catch(report),
        );
    $("motion").addEventListener("change", () => {
        const motion = $("motion").value;
        if (motion) player.selectMotion(motion).catch(report);
        else player.restPose();
    });
    $("variant").addEventListener("change", () =>
        player.selectVariant($("variant").value).catch(report),
    );
    $("play").addEventListener("click", () =>
        player.togglePlayback().catch(report),
    );
    $("loop").addEventListener("change", () =>
        player.changeLoop($("loop").checked),
    );
    $("scrub").addEventListener("input", () =>
        player.scrub(Number($("scrub").value)),
    );
    $("speed").addEventListener("change", () =>
        player.setSpeed(Number($("speed").value)),
    );
    player.setSpeed(Number($("speed").value));
    player.changeLoop($("loop").checked);

    return {
        player,
        setEnabled(value: boolean) {
            enabled = value;
            render();
        },
    };
}
