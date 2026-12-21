import type { CharacterModel } from "@evrima-assets/models";
import * as THREE from "three";
import type { Palette } from "../skin/palette";
import { disposeScene, prepareScene } from "./model";
import {
    explicitMorphStage,
    growthStages,
    morphWeights,
    scaleAt,
    visualGrowth,
} from "./growth";
import type { GrowthStage } from "./growth";

interface MorphBinding {
    influences: number[];
    index: number;
}

export class CharacterInstance {
    readonly meshes: THREE.Mesh[];
    readonly materials: ReadonlySet<THREE.MeshStandardMaterial>;
    private readonly baseScale: THREE.Vector3;
    private readonly growthTargets = new Map<GrowthStage, MorphBinding[]>();
    private readonly sexTargets: MorphBinding[] = [];

    constructor(
        readonly entry: CharacterModel,
        readonly root: THREE.Group,
        palette: Palette,
    ) {
        const prepared = prepareScene(root, (source) => {
            const material = new THREE.MeshStandardMaterial({
                color: new THREE.Color(...palette.body),
                roughness: 0.94,
                metalness: 0,
                side: source.side,
                transparent: source.transparent,
                opacity: source.opacity,
                alphaTest: source.alphaTest,
            });
            material.name = source.name;
            material.userData.role =
                entry.materialRoles?.[source.name.toLowerCase()] ??
                (/eye/i.test(source.name) ? "eyes" : "body");
            if (material.userData.role === "eyes") {
                material.color.setRGB(...palette.eyes);
                material.roughness = 0.38;
            }
            return material;
        });
        this.meshes = prepared.meshes;
        this.materials = prepared.materials;
        this.baseScale = prepared.baseScale;
        const bindings = entry.nativeGrowth?.morphs ?? {};
        for (const mesh of this.meshes) {
            const influences = mesh.morphTargetInfluences;
            if (!influences) continue;
            for (const [name, index] of Object.entries(
                mesh.morphTargetDictionary ?? {},
            )) {
                if (index < 0 || index >= influences.length) continue;
                influences[index] = 0;
                const native = Object.entries(bindings).find(
                    ([, target]) => target === name,
                )?.[0];
                const explicit = explicitMorphStage(name);
                const stage =
                    native ??
                    (explicit && !bindings[explicit] ? explicit : null);
                const binding = { influences, index };
                if (stage === "female") {
                    this.sexTargets.push(binding);
                } else {
                    const growthStage = growthStages.find(
                        (value) => value === stage,
                    );
                    if (!growthStage) continue;
                    const targets = this.growthTargets.get(growthStage) ?? [];
                    targets.push(binding);
                    this.growthTargets.set(growthStage, targets);
                }
            }
        }
    }

    setSex(female: boolean) {
        for (const { influences, index } of this.sexTargets)
            influences[index] = female ? 1 : 0;
    }

    setGrowth(growth: number, prime: boolean) {
        const visual = visualGrowth(growth, this.entry.nativeGrowth, prime);
        const weights = morphWeights(this.growthTargets, visual, prime);
        for (const [stage, bindings] of this.growthTargets)
            for (const { influences, index } of bindings)
                influences[index] = weights[stage];
        this.root.scale
            .copy(this.baseScale)
            .multiplyScalar(scaleAt(growth, this.entry.scaleCurves, prime));
    }

    dispose() {
        this.root.removeFromParent();
        // SkinPreview owns its textures.
        disposeScene(this.root, { textures: false });
    }
}
