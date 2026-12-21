import type { CharacterModel } from "@evrima-assets/models";
import type { PosePreference } from "./animation/player";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { PreviewScene } from "./viewer/scene";
import { CharacterInstance } from "./viewer/character";
import { disposeScene } from "./viewer/model";
import { patterns } from "./skin/patterns";
import { $, selectedFemale } from "./ui/dom";
import { createAnimationControls } from "./animation/controls";
import { createSkinController } from "./skin/controller";
import { entries, assetURL } from "./assets";

const setStatus = (text: string) => {
    $("status").textContent = text;
};

class Viewer {
    private readonly preview: PreviewScene;
    private readonly loader = new GLTFLoader().setMeshoptDecoder(
        MeshoptDecoder,
    );
    private readonly animationControls = createAnimationControls();
    private readonly animation = this.animationControls.player;
    private readonly skin = createSkinController({ entries, assetURL });
    private character: CharacterInstance | null = null;
    private requestId = 0;
    private growth = Number($("growth").value) / 100;
    private prime = $("elderVariant").checked;
    private female = selectedFemale();
    private posePreference: PosePreference = {
        motion: null,
        posture: null,
        variant: "",
        phase: 0,
        playing: false,
    };

    constructor() {
        this.preview = new PreviewScene($("viewport"), () =>
            setStatus("WebGL context lost; reload the page."),
        );
        $("species").addEventListener(
            "change",
            () => void this.loadSpecies(Number($("species").value)),
        );
        $("frame").addEventListener("click", () =>
            this.frame({ reset: true, keepZoom: false }),
        );
        $("growth").addEventListener("input", () => {
            this.growth = Number($("growth").value) / 100;
            this.updateGrowth();
        });
        $("elderVariant").addEventListener("change", () => {
            this.prime = $("elderVariant").checked;
            this.updateGrowth();
        });
        $("sex").addEventListener("change", () => {
            this.female = selectedFemale();
            this.updateSex();
        });
        this.preview.start((now, dt) => this.animation.tick(now, dt));
    }

    private enableModel(enabled: boolean) {
        for (const id of ["frame", "growth", "sex", "elderVariant"] as const)
            $(id).disabled = !enabled;
        this.animationControls.setEnabled(enabled);
    }

    private disposeModel() {
        this.skin.dispose();
        this.animation.dispose();
        this.character?.dispose();
        this.character = null;
    }

    private frame(options: { reset?: boolean; keepZoom?: boolean }) {
        this.preview.framer.frame(
            this.character?.root ?? null,
            this.animation.loadedClips,
            this.animation.postureFamilies,
            this.animation.movements,
            options,
        );
    }

    private updateSex() {
        this.skin.setSex(this.female);
        this.character?.setSex(this.female);
    }

    private updateGrowth() {
        if (!this.character) return;
        this.character.setGrowth(this.growth, this.prime);
        $("growthValue").textContent = (this.growth * 100).toFixed(1) + "%";
        if (!this.character.entry.scaleCurves)
            $("growthValue").textContent += " · Native scale unavailable";
        this.skin.setGrowth(this.growth);
        this.updateSex();
        void this.animation.setGrowth(this.growth).catch(console.error);
    }

    async loadSpecies(index: number) {
        const entry = entries[index];
        if (!entry) return;
        const id = ++this.requestId;
        if (this.character) this.posePreference = this.animation.capturePose();
        const preference = this.posePreference;
        this.enableModel(false);
        this.disposeModel();
        setStatus(
            "Loading " +
                entry.name +
                " · " +
                (entry.bytes / 1048576).toFixed(1) +
                " MiB",
        );
        try {
            this.skin.configure(entry, this.female, this.growth);
            // Settle both operations so an already-loaded model is disposed even if skin preparation fails.
            const [model, skin] = await Promise.allSettled([
                this.loader.loadAsync(assetURL(entry.model), (e) => {
                    if (id !== this.requestId) return;
                    const percent = Math.min(
                        100,
                        Math.max(
                            0,
                            Math.floor(
                                (100 * e.loaded) /
                                    Math.max(entry.bytes || e.total || 1, 1),
                            ),
                        ),
                    );
                    setStatus("Loading " + entry.name + " · " + percent + "%");
                }),
                this.skin.prepare(this.preview.renderer),
            ]);
            if (id !== this.requestId) {
                if (model.status === "fulfilled")
                    disposeScene(model.value.scene);
                return;
            }
            if (model.status === "rejected") throw model.reason;
            if (skin.status === "rejected") {
                disposeScene(model.value.scene);
                throw skin.reason;
            }
            const character = new CharacterInstance(
                entry,
                model.value.scene,
                this.skin.palette,
            );
            this.character = character;
            this.preview.scene.add(character.root);
            this.animation.attach(
                character.root,
                entry.animations,
                character.meshes,
                async (descriptor) => {
                    const { animations } = await this.loader.loadAsync(
                        assetURL(descriptor.path),
                    );
                    const clip = animations[0];
                    if (!clip)
                        throw new Error(
                            "Missing animation in " + descriptor.path,
                        );
                    return clip;
                },
                entry.animationGraph,
            );
            this.skin.attach(character.materials);
            this.updateGrowth();
            this.frame({ keepZoom: true });
            this.enableModel(true);
            await this.animation.restorePose(preference);
            if (id !== this.requestId) return;
            setStatus("");
            this.skin.refreshCode();
            history.replaceState(null, "", "#" + encodeURIComponent(entry.id));
        } catch (error) {
            if (id !== this.requestId) return;
            this.disposeModel();
            this.enableModel(false);
            setStatus(
                "Model could not be loaded: " +
                    (error instanceof Error ? error.message : String(error)),
            );
            console.error(error);
        }
    }
}

try {
    const viewer = new Viewer();
    const speciesSelect = $("species");
    speciesSelect.replaceChildren();
    const hasCode = (entry: CharacterModel) =>
        patterns(entry).some(
            (p) => p.adult && p.nativeIndex !== null && p.themes?.length,
        );
    const ordered = entries
        .map((entry, i) => ({ entry, i }))
        .sort((a, b) => Number(hasCode(b.entry)) - Number(hasCode(a.entry)));
    for (const { entry, i } of ordered)
        speciesSelect.append(
            new Option(entry.displayName ?? entry.name, String(i)),
        );
    speciesSelect.disabled = !entries.length;
    const hash = decodeURIComponent(location.hash.slice(1)).toLowerCase();
    let index = entries.findIndex((entry) => entry.id.toLowerCase() === hash);
    if (index < 0)
        index = entries.findIndex((entry) => entry.name.toLowerCase() === hash);
    if (index < 0) index = 0;
    speciesSelect.value = String(index);
    await viewer.loadSpecies(index);
} catch (error) {
    setStatus(
        "Viewer unavailable: " +
            (error instanceof Error ? error.message : String(error)),
    );
    console.error(error);
}
