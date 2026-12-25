import { Box3, Mesh, SkinnedMesh, Texture, Vector3, type Group, type Material } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';

export type LoadModel = (path: string) => Promise<GLTF>;

// Each file is loaded once. Clones borrow the source geometry, materials and textures.
export function createArtScope() {
  const sources = new Set<Group>();
  let disposed = false;

  function release(source: Group) {
    const geometries = new Set<Mesh['geometry']>();
    const materials = new Set<Material>();
    const textures = new Set<Texture>();
    const bitmaps = new Set<ImageBitmap>();
    const skeletons = new Set<SkinnedMesh['skeleton']>();
    source.traverse((object) => {
      if (object instanceof SkinnedMesh) skeletons.add(object.skeleton);
      if (!(object instanceof Mesh)) return;
      geometries.add(object.geometry);
      for (const material of [object.material].flat()) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (!(value instanceof Texture)) continue;
          textures.add(value);
          if (typeof ImageBitmap !== 'undefined' && value.image instanceof ImageBitmap) bitmaps.add(value.image);
        }
      }
    });
    for (const skeleton of skeletons) skeleton.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    for (const bitmap of bitmaps) bitmap.close();
  }

  return {
    async use(load: LoadModel, path: string, install: (model: GLTF) => boolean) {
      if (disposed) return false;
      let model: GLTF;
      try {
        model = await load(path);
      } catch {
        return false; // Keep the grey-box stand-in for any unavailable model.
      }
      const { scene } = model;
      let textured = true;
      scene.traverse((object) => {
        if (object instanceof Mesh && [object.material].flat().some((material) => !material.map)) textured = false;
      });
      try {
        if (disposed || !textured || !install(model)) return false;
        sources.add(scene);
        return true;
      } finally {
        if (!sources.has(scene)) release(scene);
      }
    },
    dispose() {
      disposed = true;
      for (const source of sources) release(source);
      sources.clear();
    },
  };
}

export function fitBuilding(model: Group, width: number, height: number, depth: number) {
  const bounds = new Box3().setFromObject(model);
  const size = bounds.getSize(new Vector3());
  if (Math.min(size.x, size.y, size.z) <= 0 || !Number.isFinite(size.lengthSq())) return false;
  model.scale.set(width / size.x, height / size.y, depth / size.z);
  const center = bounds.getCenter(new Vector3());
  model.position.set(-center.x * model.scale.x, -bounds.min.y * model.scale.y, -center.z * model.scale.z);
  return true;
}
