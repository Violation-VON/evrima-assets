import type { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Clip } from "../animation/clips";
import type { MotionGroup } from "../animation/motion";
import type { PostureFamily, PostureRole } from "../animation/posture";
import * as THREE from "three";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";
import { frameEnvelope, fitDistance } from "./framing";

function referenceEnvelope(
    model: THREE.Object3D,
    clips: Clip[],
    postureFamilies: PostureFamily[],
    movements: MotionGroup[],
) {
    // A separate skeleton keeps the live pose unchanged.
    const reference = cloneSkeleton(model);
    const parts: THREE.Mesh[] = [];
    const samples: Float32Array[] = [];
    const point = new THREE.Vector3();
    reference.traverse((node) => {
        if (node instanceof THREE.Mesh) {
            parts.push(node);
            if (node instanceof THREE.SkinnedMesh) node.pose();
        }
    });

    function capture() {
        reference.updateMatrixWorld(true);
        const count = parts.reduce(
            (total, mesh) =>
                total + mesh.geometry.attributes.position.count * 3,
            0,
        );
        const points = new Float32Array(count);
        let offset = 0;
        for (const mesh of parts) {
            for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
                mesh.getVertexPosition(i, point)
                    .applyMatrix4(mesh.matrixWorld)
                    .toArray(points, offset);
                offset += 3;
            }
        }
        samples.push(points);
    }

    capture();
    let pelvis: THREE.Bone | undefined;
    reference.traverse((node) => {
        if (node instanceof THREE.Bone && /pelvis$|^hips?$/i.test(node.name))
            pelvis ??= node;
    });
    const axis = (pelvis as THREE.Bone | undefined)
        ?.getWorldPosition(new THREE.Vector3())
        .toArray();
    const postureRoles: PostureRole[] = [
        "stand",
        "enter",
        "rest",
        "leave",
        "sleep",
        "sleeping",
        "wake",
    ];
    const indices = new Set(
        [
            ...postureFamilies.flatMap((family) =>
                postureRoles.map((role) => family[role]),
            ),
            ...movements
                .filter((motion) =>
                    ["idle", "quadidle", "sleep"].includes(motion.id),
                )
                .flatMap((motion) =>
                    motion.variants.map((variant) => variant.index),
                ),
        ].filter((index): index is number => index !== undefined),
    );
    const preview = new THREE.AnimationMixer(reference);
    try {
        for (const index of indices) {
            const clip = clips[index];
            if (!(clip instanceof THREE.AnimationClip)) continue; // Frame without downloading unused animations.
            const action = preview
                .clipAction(clip)
                .setLoop(THREE.LoopOnce, 1)
                .play();
            action.clampWhenFinished = true;
            for (const phase of [0, 0.25, 0.5, 0.75, 1]) {
                preview.setTime(phase * clip.duration);
                capture();
            }
            action.stop();
            preview.uncacheClip(clip);
        }
        return frameEnvelope(samples, axis);
    } finally {
        preview.uncacheRoot(reference);
        for (const mesh of parts) {
            if (mesh instanceof THREE.SkinnedMesh) mesh.skeleton.dispose();
        }
    }
}

export class CameraFramer {
    private distance: number;
    private defaultView: THREE.Vector3;
    constructor(
        private camera: THREE.PerspectiveCamera,
        private controls: OrbitControls,
        private grid: THREE.GridHelper,
    ) {
        this.camera = camera;
        this.controls = controls;
        this.grid = grid;
        this.distance = 0;
        this.defaultView = new THREE.Vector3(1, 0.3, 0.7).normalize();
    }

    frame(
        model: THREE.Object3D | null,
        clips: Clip[],
        postureFamilies: PostureFamily[],
        movements: MotionGroup[],
        { reset = false, keepZoom = true } = {},
    ) {
        if (!model) return;
        const { camera, controls, grid } = this;
        const {
            centre: coords,
            radius,
            samples,
        } = referenceEnvelope(model, clips, postureFamilies, movements);
        const centre = new THREE.Vector3(...coords);
        const direction =
            this.distance && !reset
                ? camera.position.clone().sub(controls.target).normalize()
                : this.defaultView.clone();
        const zoom =
            this.distance && keepZoom
                ? camera.position.distanceTo(controls.target) / this.distance
                : 1;
        const fov = THREE.MathUtils.degToRad(camera.fov);
        const right = new THREE.Vector3()
            .crossVectors(camera.up, direction)
            .normalize();
        const up = new THREE.Vector3().crossVectors(direction, right);
        this.distance = fitDistance(
            samples,
            coords,
            right.toArray(),
            up.toArray(),
            direction.toArray(),
            fov,
            camera.aspect,
        );
        const distance = this.distance * zoom;
        const size = Math.max(radius * 2, 0.01);
        camera.position.copy(centre).addScaledVector(direction, distance);
        camera.near = Math.max(size / 2000, 0.0001);
        camera.far = Math.max(size * 100, distance * 5);
        camera.updateProjectionMatrix();
        controls.target.copy(centre);
        controls.minDistance = size * 0.05;
        controls.maxDistance = Math.max(size * 30, distance * 2);
        controls.update();
        grid.position.set(centre.x, 0, centre.z);
        grid.scale.setScalar(size * 0.22);
    }
}
