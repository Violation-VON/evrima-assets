import type { Animation, AnimationGraph } from "@evrima-assets/models";
export interface BlendRoute {
    duration: number;
    samples: { index: number; t: number }[];
}
// Only use a native transition when its two states resolve unambiguously.
// These descriptors come from cooked animation blueprints and blend spaces.
const normalise = (value: unknown) =>
    String(value ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
export function nativeTransitionTime(
    graph: AnimationGraph | null,
    from: string | null,
    fromVariant: string,
    to: string,
    toVariant: string,
) {
    if (!from || !to || from === to) return null;
    const source = new Set([normalise(from), normalise(fromVariant)]);
    const target = new Set([normalise(to), normalise(toVariant)]);
    const candidates = (graph?.transitions ?? []).filter(
        (edge) =>
            edge.from &&
            edge.to &&
            source.has(normalise(edge.from)) &&
            target.has(normalise(edge.to)),
    );
    const durations = new Set(candidates.map((edge) => edge.duration));
    return durations.size === 1 ? [...durations][0] : null;
}
export function nativeBlendRoute(
    graph: AnimationGraph | null,
    clips: readonly Animation[],
    from: string | undefined,
    to: string,
) {
    if (!from || !to || from === to) return null;
    const paths: BlendRoute[] = [];
    for (const space of graph?.blendSpaces ?? []) {
        const a = space.samples.filter((s) => s.clip === from),
            b = space.samples.filter((s) => s.clip === to);
        if (a.length !== 1 || b.length !== 1) continue;
        const fromSample = a[0],
            toSample = b[0];
        if (!fromSample || !toSample) continue;
        const start = fromSample.position,
            end = toSample.position;
        if (start.length !== end.length) continue;
        const axes = start
            .map((v, i) => (v !== end[i] ? i : -1))
            .filter((i) => i >= 0);
        if (axes.length !== 1) continue;
        const axis = axes[0];
        if (axis === undefined) continue;
        const startValue = start[axis],
            endValue = end[axis];
        if (startValue === undefined || endValue === undefined) continue;
        const distance = endValue - startValue;
        const interpolation = space.interpolation[axis];
        const duration = interpolation?.interpolationTime;
        // Do not simulate a different filter from the cooked blend space.
        if (
            !(duration && duration > 0) ||
            interpolation.interpolationType?.split("::").at(-1) !==
                "BSIT_Linear"
        )
            continue;
        const samples = space.samples
            .filter(
                (sample) =>
                    sample.position.length === start.length &&
                    sample.position.every(
                        (v, i) => i === axis || v === start[i],
                    ),
            )
            .map((sample) => ({
                index: clips.findIndex(
                    (clip) => clip.name === sample.clip && !clip.additiveType,
                ),
                t: ((sample.position[axis] ?? NaN) - startValue) / distance,
            }))
            .filter((sample) => sample.t >= 0 && sample.t <= 1)
            .sort((a, b) => a.t - b.t);
        if (
            samples.some(
                (sample, i) =>
                    sample.index < 0 ||
                    (i > 0 && sample.t === samples[i - 1]?.t),
            )
        )
            continue;
        if (samples[0]?.t !== 0 || samples.at(-1)?.t !== 1) continue;
        paths.push({ duration, samples });
    }
    return paths.length === 1 ? (paths[0] ?? null) : null;
}
