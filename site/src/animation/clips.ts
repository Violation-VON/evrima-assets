import type { Animation } from "@evrima-assets/models";
import { AnimationClip } from "three";

// Clips remain descriptors until the animation is requested.
export type Clip = Animation | AnimationClip;

export function loadedClip(clip: Clip): AnimationClip {
    if (!(clip instanceof AnimationClip))
        throw new Error("Animation not loaded: " + clip.name);
    return clip;
}
