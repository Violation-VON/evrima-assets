export type Point3 = [number, number, number];

// The leg attachment axis provides an anatomical horizontal pivot. The
// height is the centre of static geometry, not the height of the pelvis.
export function frameEnvelope(samples: Float32Array[], axis?: Point3) {
    const reference = samples[0];
    const min: Point3 = [Infinity, Infinity, Infinity];
    const max: Point3 = [-Infinity, -Infinity, -Infinity];
    if (!reference?.length) {
        const centre: Point3 = [0, 0, 0];
        return { centre, radius: 0, samples };
    }
    for (let i = 0; i < reference.length; i += 3) {
        const x = reference[i],
            y = reference[i + 1],
            z = reference[i + 2];
        if (x === undefined || y === undefined || z === undefined) break;
        min[0] = Math.min(min[0], x);
        max[0] = Math.max(max[0], x);
        min[1] = Math.min(min[1], y);
        max[1] = Math.max(max[1], y);
        min[2] = Math.min(min[2], z);
        max[2] = Math.max(max[2], z);
    }
    const centre: Point3 = [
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
        radius:
            Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
        samples,
    };
}

// Fit once at the requested view. Do not penalise the default composition
// for hypothetical extreme orbit angles or chase the animated silhouette.
export function fitDistance(
    samples: Float32Array[],
    centre: Point3,
    right: Point3,
    up: Point3,
    forward: Point3,
    fov: number,
    aspect: number,
) {
    const tanY = Math.tan(fov / 2) * 0.94,
        tanX = tanY * Math.max(0.01, aspect);
    let distance = 0.01;
    for (const points of samples) {
        for (let i = 0; i < points.length; i += 3) {
            const px = points[i],
                py = points[i + 1],
                pz = points[i + 2];
            if (px === undefined || py === undefined || pz === undefined) break;
            const x = px - centre[0],
                y = py - centre[1],
                z = pz - centre[2];
            const h = x * right[0] + y * right[1] + z * right[2];
            const v = x * up[0] + y * up[1] + z * up[2];
            const d = x * forward[0] + y * forward[1] + z * forward[2];
            distance = Math.max(
                distance,
                d + Math.max(Math.abs(h) / tanX, Math.abs(v) / tanY),
            );
        }
    }
    return distance;
}
