// Own glTF resources independently of the viewer's animation and skin state.
export function disposeScene(root, {textures = true} = {}) {
  const geometries = new Set();
  const materials = new Set();
  const skeletons = new Set();
  root.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.skeleton) skeletons.add(node.skeleton);
    if (node.material) {
      for (const material of [node.material].flat()) materials.add(material);
    }
  });
  const maps = new Set();
  if (textures) {
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value?.isTexture) maps.add(value);
      }
    }
  }
  maps.forEach(texture => texture.dispose());
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
  skeletons.forEach(skeleton => skeleton.dispose());
}

export function prepareScene(root, makeMaterial) {
  const meshes = [];
  const replacements = new Map();
  function replace(source) {
    if (!replacements.has(source)) replacements.set(source, makeMaterial(source));
    return replacements.get(source);
  }
  root.traverse(node => {
    if (!node.isMesh) return;
    meshes.push(node);
    if (node.isSkinnedMesh || node.morphTargetInfluences?.length) {
      node.frustumCulled = false;
    }
    node.material = Array.isArray(node.material)
      ? node.material.map(replace)
      : replace(node.material);
  });
  const textures = new Set();
  for (const material of replacements.keys()) {
    for (const value of Object.values(material)) {
      if (value?.isTexture) textures.add(value);
    }
    material.dispose();
  }
  textures.forEach(texture => texture.dispose());
  return {meshes, materials: new Set(replacements.values()), baseScale: root.scale.clone()};
}
