import type { CharacterModel } from "@evrima-assets/models";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import type { PosePreference } from "./animation/controller";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CameraFramer } from "./viewer/camera";
import { disposeScene, prepareScene } from "./viewer/model";

import { patterns } from "./skin/renderer";
import {
    visualGrowth,
    morphWeights,
    scaleAt,
    explicitMorphStage,
} from "./viewer/growth";

import { $ } from "./ui/dom";
import { createAnimationController } from "./animation/controller";
import { createSkinController } from "./skin/controller";
import { entries, assetURL } from "./assets";
const viewport = $("viewport"),
    status = $("status");
const mb = (n: number) => (n / 1048576).toFixed(1) + " MiB";
let renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    controls: OrbitControls,
    grid: THREE.GridHelper,
    framer: CameraFramer;
let model: THREE.Group | null = null;
let selected: CharacterModel;
let requestId = 0;
type MorphBinding = [THREE.Mesh, number];
let growthTargets = new Map<string, MorphBinding[]>();
let sexTargets: MorphBinding[] = [];
let baseScale: THREE.Vector3 | null = null;
let materialSet = new Set<THREE.MeshStandardMaterial>();
let meshes: THREE.Mesh[] = [];
let posePreference: PosePreference = {
    motion: null,
    posture: null,
    variant: "",
    phase: 0,
    playing: false,
};
let lastTick = performance.now();

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const animation = createAnimationController();
const skin = createSkinController({
    getEntries: () => entries,
    getModel: () => model,
    getMaterials: () => materialSet,
    assetURL,
});

function setStatus(text: string) {
    status.textContent = text;
}
function enableModel(enabled: boolean) {
    for (const id of [
        "frame",
        "motion",
        "variant",
        "play",
        "scrub",
        "growth",
        "sex",
    ] as const)
        $(id).disabled = !enabled;
    if (!enabled)
        for (const id of ["stand", "sit", "sleep", "elderVariant"] as const)
            $(id).disabled = true;
    else {
        $("motion").disabled = !animation.movements.length;
        $("variant").disabled = true;
        animation.updatePostureButtons();
    }
}
function disposeModel() {
    skin.dispose();
    animation.dispose();
    if (model) {
        scene.remove(model);
        disposeScene(model, { textures: false });
        model = null;
    }
    meshes = [];
    materialSet = new Set();
    growthTargets = new Map();
    sexTargets = [];
    baseScale = null;
}
function makeMaterial(source: THREE.Material) {
    const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(...skin.palette.body),
        roughness: 0.94,
        metalness: 0,
        side: source.side,
        transparent: source.transparent,
        opacity: source.opacity,
        alphaTest: source.alphaTest,
    });
    mat.name = source.name;
    mat.userData.role =
        selected.materialRoles?.[source.name.toLowerCase()] ??
        (/eye/i.test(source.name) ? "eyes" : "body");
    if (mat.userData.role === "eyes") {
        mat.color.setRGB(...skin.palette.eyes);
        mat.roughness = 0.38;
    }
    return mat;
}
function adoptModel(gltf: GLTF) {
    model = gltf.scene;
    const prepared = prepareScene(model, makeMaterial);
    meshes = prepared.meshes;
    materialSet = prepared.materials;
    baseScale = prepared.baseScale;
    scene.add(model);
    animation.attach(
        model,
        selected.animations,
        meshes,
        async (descriptor) => {
            const { animations } = await loader.loadAsync(
                assetURL(descriptor.path),
            );
            const clip = animations[0];
            if (!clip)
                throw new Error("Missing animation in " + descriptor.path);
            return clip;
        },
        selected.animationGraph,
    );
}
function frameModel(options: { reset?: boolean; keepZoom?: boolean }) {
    framer.frame(
        model,
        animation.loadedClips,
        animation.postureFamilies,
        animation.movements,
        options,
    );
}

function morphControls() {
    const bindings = selected.nativeGrowth?.morphs ?? {};
    growthTargets = new Map();
    sexTargets = [];
    for (const mesh of meshes) {
        for (const [name, index] of Object.entries(
            mesh.morphTargetDictionary ?? {},
        )) {
            mesh.morphTargetInfluences![index] = 0;
            const native = Object.entries(bindings).find(
                ([, target]) => target === name,
            )?.[0];
            const explicit = explicitMorphStage(name);
            const stage =
                native ?? (explicit && !bindings[explicit] ? explicit : null);
            if (stage === "female") sexTargets.push([mesh, index]);
            else if (stage) {
                if (!growthTargets.has(stage)) growthTargets.set(stage, []);
                growthTargets.get(stage)!.push([mesh, index]);
            }
        }
    }
}
function updateSex() {
    const female =
        $("sex").querySelector<HTMLInputElement>(":checked")!.value ===
        "female";
    skin.setSex(female);
    for (const [mesh, i] of sexTargets)
        mesh.morphTargetInfluences![i] = female ? 1 : 0;
}
function updateGrowth() {
    if (!model) return;
    const value = Number($("growth").value),
        g = value / 100;
    const prime = $("elderVariant").checked;
    $("elderVariant").disabled = false;
    const visual = visualGrowth(g, selected.nativeGrowth, prime);
    const weights = morphWeights(growthTargets, visual, prime);
    for (const [kind, weight] of Object.entries(weights))
        for (const [mesh, i] of growthTargets.get(kind) ?? [])
            mesh.morphTargetInfluences![i] = weight;
    model.scale
        .copy(baseScale!)
        .multiplyScalar(scaleAt(g, selected?.scaleCurves, prime));
    $("growthValue").textContent = value.toFixed(1) + "%";
    if (!selected?.scaleCurves)
        $("growthValue").textContent += " · Native scale unavailable";
    skin.setGrowth(g);
    updateSex();
    animation.syncMotionGrowth(g).catch(console.error);
    animation.updatePostureButtons();
}
async function loadSpecies(index: number) {
    const id = ++requestId;
    const entry = entries[index];
    if (!entry) return;
    if (model) posePreference = animation.capturePose();
    const preference = { ...posePreference };
    enableModel(false);
    disposeModel();
    selected = entry;
    skin.configure(entry);
    setStatus("Loading " + entry.name + " · " + mb(entry.bytes));
    try {
        const { index, preparation } = skin.prepare(renderer);
        const [gltf, prepared] = await Promise.all([
            loader.loadAsync(assetURL(entry.model), (e) => {
                if (id === requestId)
                    setStatus(
                        "Loading " +
                            entry.name +
                            " · " +
                            Math.min(
                                100,
                                Math.max(
                                    0,
                                    Math.floor(
                                        (100 * e.loaded) /
                                            Math.max(
                                                entry.bytes || e.total || 1,
                                                1,
                                            ),
                                    ),
                                ),
                            ) +
                            "%",
                    );
            }),
            preparation,
        ]);
        if (id !== requestId) {
            disposeScene(gltf.scene);
            return;
        }
        skin.setPrepared(prepared);
        adoptModel(gltf);
        morphControls();
        updateSex();
        skin.show();
        enableModel(true);
        updateGrowth();
        frameModel({ keepZoom: true });
        await animation.restorePose(preference);
        if (id !== requestId) return;
        setStatus("");
        skin.refreshCode();
        if (index !== Number($("pattern").value)) skin.applyPattern();
        history.replaceState(null, "", "#" + encodeURIComponent(entry.id));
    } catch (err) {
        if (id === requestId) {
            disposeModel();
            enableModel(false);
            setStatus(
                "Model could not be loaded: " +
                    (err instanceof Error ? err.message : String(err)),
            );
        }
        console.error(err);
    }
}
function init() {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setClearColor(0x101010);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9;
    viewport.prepend(renderer.domElement);
    scene = new THREE.Scene();
    // Preview lighting, not a reconstruction of the game's environment.
    const pmrem = new THREE.PMREMGenerator(renderer),
        room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room, 0.04).texture;
    scene.environmentIntensity = 0.38;
    room.dispose();
    pmrem.dispose();
    camera = new THREE.PerspectiveCamera(32, 1, 0.01, 1000);
    camera.position.set(6, 3, 8);
    controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.8));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(4, 7, 5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xffffff, 0.7);
    rim.position.set(-5, 4, -6);
    scene.add(rim);
    grid = new THREE.GridHelper(10, 20, 0x444444, 0x262626);
    scene.add(grid);
    framer = new CameraFramer(camera, controls, grid);
    const resize = () => {
        const w = viewport.clientWidth,
            h = viewport.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(viewport);
    resize();
    renderer.domElement.addEventListener("webglcontextlost", (e) => {
        e.preventDefault();
        setStatus("WebGL context lost; reload the page.");
    });
    renderer.setAnimationLoop((now) => {
        const dt = Math.min((now - lastTick) / 1000, 0.1);
        lastTick = now;
        animation.tick(now, dt);
        controls.update();
        renderer.render(scene, camera);
    });
}
$("species").addEventListener("change", () =>
    loadSpecies(Number($("species").value)),
);
$("frame").addEventListener("click", () =>
    frameModel({ reset: true, keepZoom: false }),
);
animation.bindControls();
$("growth").addEventListener("input", updateGrowth);
$("elderVariant").addEventListener("change", updateGrowth);
$("sex").addEventListener("change", updateSex);
skin.bindControls();
try {
    init();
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
    const hash = decodeURIComponent(location.hash.slice(1));
    let index = entries.findIndex(
        (entry) => entry.id.toLowerCase() === hash.toLowerCase(),
    );
    if (index < 0)
        index = entries.findIndex(
            (entry) => entry.name.toLowerCase() === hash.toLowerCase(),
        );
    if (index < 0) index = 0;
    $("species").value = String(index);
    await loadSpecies(index);
} catch (err) {
    setStatus(
        "Viewer unavailable: " +
            (err instanceof Error ? err.message : String(err)),
    );
    console.error(err);
}
