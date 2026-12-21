import type { Animation } from "@evrima-assets/models";
import type { AnimationClip } from "three";

// One bank per model. Metadata is never replaced with runtime objects.
export class AnimationBank {
    private readonly clips = new Map<number, AnimationClip>();
    private readonly pending = new Map<number, Promise<AnimationClip>>();

    constructor(
        readonly animations: readonly Animation[],
        private readonly fetchClip: (
            animation: Animation,
        ) => Promise<AnimationClip>,
    ) {}

    get loadedClips(): ReadonlyMap<number, AnimationClip> {
        return this.clips;
    }

    async load(index: number): Promise<AnimationClip> {
        const cached = this.clips.get(index);
        if (cached) return cached;

        const pending = this.pending.get(index);
        if (pending) return pending;

        const animation = this.animations[index];
        if (!animation)
            throw new RangeError("Invalid animation index: " + index);

        const request = this.fetchClip(animation).then((clip) => {
            this.clips.set(index, clip);
            return clip;
        });
        this.pending.set(index, request);
        try {
            return await request;
        } finally {
            this.pending.delete(index);
        }
    }
}
