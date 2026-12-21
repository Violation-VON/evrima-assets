import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { CameraFramer } from "./camera";

export class PreviewScene {
    readonly renderer: THREE.WebGLRenderer;
    readonly scene = new THREE.Scene();
    readonly camera = new THREE.PerspectiveCamera(32, 1, 0.01, 1000);
    readonly controls: OrbitControls;
    readonly framer: CameraFramer;

    constructor(viewport: HTMLElement, onContextLost: () => void) {
        this.renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: false,
        });
        const renderer = this.renderer;
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        renderer.setClearColor(0x101010);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.9;
        viewport.prepend(renderer.domElement);
        // Preview lighting, not a reconstruction of the game's environment.
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        this.scene.environment = pmrem.fromScene(room, 0.04).texture;
        this.scene.environmentIntensity = 0.38;
        room.dispose();
        pmrem.dispose();
        this.camera.position.set(6, 3, 8);
        this.controls = new OrbitControls(this.camera, renderer.domElement);
        this.controls.enableDamping = true;
        this.scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 0.8));
        const key = new THREE.DirectionalLight(0xffffff, 1.6);
        key.position.set(4, 7, 5);
        this.scene.add(key);
        const rim = new THREE.DirectionalLight(0xffffff, 0.7);
        rim.position.set(-5, 4, -6);
        this.scene.add(rim);
        const grid = new THREE.GridHelper(10, 20, 0x444444, 0x262626);
        this.scene.add(grid);
        this.framer = new CameraFramer(this.camera, this.controls, grid);
        const resize = () => {
            const w = viewport.clientWidth,
                h = viewport.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h, false);
            this.camera.aspect = w / h;
            this.camera.updateProjectionMatrix();
        };
        new ResizeObserver(resize).observe(viewport);
        resize();
        renderer.domElement.addEventListener("webglcontextlost", (event) => {
            event.preventDefault();
            onContextLost();
        });
    }

    start(tick: (now: number, dt: number) => void) {
        let lastTick = performance.now();
        this.renderer.setAnimationLoop((now) => {
            const dt = Math.min((now - lastTick) / 1000, 0.1);
            lastTick = now;
            tick(now, dt);
            this.controls.update();
            this.renderer.render(this.scene, this.camera);
        });
    }
}
