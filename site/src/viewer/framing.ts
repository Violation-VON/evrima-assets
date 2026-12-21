// The leg attachment axis provides an anatomical horizontal pivot. The
// height is the centre of the static geometry, not the height of the pelvis.
export function frameEnvelope(samples: Float32Array[], axis?: number[]) {
    const reference = samples[0],
        min = [Infinity, Infinity, Infinity],
        max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < reference.length; i++) {
        const a = i % 3;
        min[a] = Math.min(min[a], reference[i]);
        max[a] = Math.max(max[a], reference[i]);
    }
    const centre: [number, number, number] = [
        (min[0] + max[0]) / 2,
        (min[1] + max[1]) / 2,
        (min[2] + max[2]) / 2,
    ];
    if (axis?.every(Number.isFinite)) {
        centre[0] = axis[0];
        centre[2] = axis[2];
    }
    return {
        centre,
        radius: Math.hypot(...max.map((v, i) => v - min[i])) / 2,
        samples,
    };
}
// Fit once at the requested view. Do not penalise the default composition
// for hypothetical extreme orbit angles or chase the animated silhouette.
export function fitDistance(
    samples: Float32Array[],
    centre: number[],
    right: number[],
    up: number[],
    forward: number[],
    fov: number,
    aspect: number,
) {
    const tanY = Math.tan(fov / 2) * 0.94,
        tanX = tanY * Math.max(0.01, aspect);
    let distance = 0.01;
    for (const points of samples)
        for (let i = 0; i < points.length; i += 3) {
            const x = points[i] - centre[0],
                y = points[i + 1] - centre[1],
                z = points[i + 2] - centre[2];
            const h = x * right[0] + y * right[1] + z * right[2],
                v = x * up[0] + y * up[1] + z * up[2];
            const d = x * forward[0] + y * forward[1] + z * forward[2];
            distance = Math.max(
                distance,
                d + Math.max(Math.abs(h) / tanX, Math.abs(v) / tanY),
            );
        }
    return distance;
}
