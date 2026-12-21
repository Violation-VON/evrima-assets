import * as THREE from "three";
// Own glTF resources independently of the viewer's animation and skin state.
export function disposeScene(root: THREE.Object3D, { textures = true } = {}) {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const skeletons = new Set<THREE.Skeleton>();
    root.traverse((node) => {
        if (node instanceof THREE.Mesh) geometries.add(node.geometry);
        if (node instanceof THREE.SkinnedMesh) skeletons.add(node.skeleton);
        if (node instanceof THREE.Mesh && node.material) {
            for (const material of [node.material].flat())
                materials.add(material);
        }
    });
    const maps = new Set<THREE.Texture>();
    if (textures) {
        for (const material of materials) {
            for (const value of Object.values(material)) {
                if (value instanceof THREE.Texture) maps.add(value);
            }
        }
    }
    maps.forEach((texture) => texture.dispose());
    materials.forEach((material) => material.dispose());
    geometries.forEach((geometry) => geometry.dispose());
    skeletons.forEach((skeleton) => skeleton.dispose());
}

export function prepareScene(
    root: THREE.Object3D,
    makeMaterial: (source: THREE.Material) => THREE.MeshStandardMaterial,
) {
    const meshes: THREE.Mesh[] = [];
    const replacements = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    function replace(source: THREE.Material) {
        const cached = replacements.get(source);
        if (cached) return cached;
        const material = makeMaterial(source);
        replacements.set(source, material);
        return material;
    }
    root.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        meshes.push(node);
        if (
            node instanceof THREE.SkinnedMesh ||
            node.morphTargetInfluences?.length
        ) {
            node.frustumCulled = false;
        }
        node.material = Array.isArray(node.material)
            ? node.material.map(replace)
            : replace(node.material);
    });
    const textures = new Set<THREE.Texture>();
    for (const material of replacements.keys()) {
        for (const value of Object.values(material)) {
            if (value instanceof THREE.Texture) textures.add(value);
        }
        material.dispose();
    }
    textures.forEach((texture) => texture.dispose());
    return {
        meshes,
        materials: new Set(replacements.values()),
        baseScale: root.scale.clone(),
    };
}
