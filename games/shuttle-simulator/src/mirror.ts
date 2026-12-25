import { Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Vector3, type BoxGeometry, type PerspectiveCamera } from 'three';

// A stylised reflection of four rows. Seats get smaller toward the back window.
export function createMirror(camera: PerspectiveCamera, geometry: BoxGeometry) {
  const mirror = new Group();
  mirror.name = 'rear-view-mirror';
  camera.add(mirror);
  const material = new MeshBasicMaterial({ fog: false });
  const frameMaterial = new MeshBasicMaterial({ color: 0x211d1a, fog: false });
  const backing = new Mesh(geometry, frameMaterial);
  backing.scale.set(2, 0.83, 0.01);
  mirror.add(backing);

  const seats = new InstancedMesh(geometry, material, 13);
  const riders = new InstancedMesh(geometry, material, 24);
  riders.name = 'mirror-riders';
  mirror.add(seats, riders);
  const matrix = new Matrix4();
  const colour = new Color();
  const size = new Vector3();
  // The mirror stays fixed to the camera, so world-space culling must not use the initial instance count.
  riders.frustumCulled = false;
  const add = (mesh: InstancedMesh, index: number, x: number, y: number, z: number,
    width: number, height: number, tint: number) => {
    mesh.setMatrixAt(index, matrix.identity().scale(size.set(width, height, 0.003)).setPosition(x, y, z));
    mesh.setColorAt(index, colour.setHex(tint));
  };

  add(seats, 0, 0, 0, 0.009, 1.92, 0.75, 0x65594f);
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 3);
    const x = (i % 3 - 1) * (0.66 - row * 0.08);
    const y = -0.29 + row * 0.17;
    const scale = 1 - row * 0.13;
    // Nearer seats mask lower parts of the rows behind them.
    const depth = 0.06 - row * 0.01;
    add(seats, i + 1, x, y, depth, 0.41 * scale, 0.14 * scale, 0xa99886);
    add(riders, i * 2, x, y + 0.055 * scale, depth + 0.003,
      0.33 * scale, 0.13 * scale, [0xb45136, 0x43533a, 0x724d67, 0xa77235][i % 4]!);
    add(riders, i * 2 + 1, x, y + 0.15 * scale, depth + 0.003,
      0.13 * scale, 0.13 * scale, [0xffd7aa, 0xc69067, 0x814e35, 0xe6b58e][(i + row) % 4]!);
  }
  riders.count = 0;

  return {
    resize(width: number, height: number) {
      const depth = 0.85;
      const halfHeight = Math.tan(camera.fov * Math.PI / 360) * depth;
      const portrait = width < 500 && width < height;
      const narrow = portrait && width <= 360;
      const mirrorWidth = narrow ? 72 : portrait ? 88 : Math.min(146, Math.max(102, width * 0.14));
      const scale = halfHeight * mirrorWidth / height;
      // The narrow HUD spans the top row, so leave room below it for the mirror.
      const x = narrow ? width - 44 : portrait ? width - 55 : width * (height <= 420 ? 0.55 : 0.5);
      const y = narrow ? 0.33 : portrait ? 0.26 : 0.095;
      mirror.position.set((x * 2 / width - 1) * halfHeight * camera.aspect, (1 - y * 2) * halfHeight, -depth);
      mirror.scale.setScalar(scale);
    },
    sync(count: number, visible: boolean) {
      mirror.visible = visible;
      riders.count = count * 2;
    },
    dispose() {
      seats.dispose();
      riders.dispose();
      material.dispose();
      frameMaterial.dispose();
    },
  };
}
