import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshLambertMaterial, Vector3 } from 'three';

import { airfieldFences, buildings, containers, fuelTanks, loadingDockOffsets, loadingDocks, parkedPlanes, parkedTrucks, planeParts } from './city.js';

type Part = {
  x: number; y: number; z: number;
  width: number; height: number; depth: number;
  color: number;
  tilt?: number;
  pitch?: number;
};

export function createIndustrialDistrict(boxGeometry: BoxGeometry) {
  const group = new Group();
  group.name = 'industrial-district';
  const blocks: Part[] = [];
  const cylinders: Part[] = [];
  const block = (x: number, y: number, z: number, width: number, height: number, depth: number, color: number, tilt?: number) =>
    blocks.push({ x, y, z, width, height, depth, color, tilt });
  const dark = 0x423f39;
  const zinc = 0xa8a495;
  const warehouseColors = [0xa29980, 0x907e6b, 0x9c9a89, 0x8d9385, 0xada38c];

  for (const [index, { x, z, width, depth, height, face, hangar }] of buildings.entries()) {
    const wall = x + face * width / 2;
    block(x, height / 2, z, width, height, depth, warehouseColors[index % warehouseColors.length]!);
    block(x, height - 0.3, z, width + 0.035, 0.6, depth + 0.035, dark);

    // Freight-facing façades have raised docks, roller shutters and painted bumpers.
    const doorWall = hangar ? x - width / 2 : wall;
    const side = hangar ? -1 : face;
    const shutterHeight = hangar ? height * 0.74 : 3.3;
    const shutterWidth = hangar ? 19 : 3.7;
    for (const offset of hangar ? [0] : loadingDockOffsets) {
      const sill = hangar ? 0 : 0.78;
      block(doorWall + side * 0.018, sill + shutterHeight / 2, z + offset, 0.04, shutterHeight, shutterWidth, dark);
      for (let slat = 1; slat < 7; slat++) {
        block(doorWall + side * 0.045, sill + shutterHeight * slat / 7, z + offset, 0.025, 0.063, shutterWidth - 0.16, zinc);
      }
      if (hangar) continue;
      for (const bumper of [-1.65, 1.65]) {
        block(wall + face * 0.91, 0.59, z + offset + bumper, 0.02, 0.22, 0.34, 0xb88c44);
      }
    }
  }
  for (const { x, z, width, depth } of loadingDocks) block(x, 0.37, z, width, 0.74, depth, 0x696359);

  for (const [index, { x, z, width, depth, levels }] of containers.entries()) {
    const longX = width > depth;
    for (let level = 0; level < levels; level++) {
      const y = level * 2.55;
      block(x, y + 1.275, z, width, 2.55, depth, [0x855744, 0x85816b, 0x726a51][(index + level) % 3]!);
      for (const side of [-1, 1]) {
        for (let rib = -5; rib <= 5; rib++) {
          block(x + (longX ? rib * 0.5 : side * width / 2), y + 1.275,
            z + (longX ? side * depth / 2 : rib * 0.5), 0.065, 2.39, 0.065, 0xa29980);
        }
      }
    }
  }

  for (const { x, z, width, depth } of parkedTrucks) {
    block(x, 1.98, z + 1.35, width, 2.65, depth - 2.7, 0xd2c9b5);
    block(x, 1.35, z - (depth - 2.7) / 2, width, 1.9, 2.7, 0x87644e);
    block(x, 1.89, z - depth / 2, width * 0.85, 0.7, 0.035, dark);
    for (const side of [-1, 1]) {
      for (const axle of [-3.55, 2.8, 3.72]) {
        block(x + side * (width / 2 - 0.21), 0.45, z + axle, 0.42, 0.87, 0.87, dark);
      }
    }
  }

  for (const { x, z, radius, height } of fuelTanks) {
    const diameter = radius * 2;
    cylinders.push(
      { x, y: height / 2, z, width: diameter, height, depth: diameter, color: 0xc4bba9 },
      { x, y: height * 0.76, z, width: diameter + 0.04, height: 0.23, depth: diameter + 0.04, color: 0xa98248 },
    );
  }

  for (const { x, z, width, depth } of airfieldFences) {
    const panels = Math.ceil(width / 2.8);
    const span = width / panels;
    block(x, 0.2, z, width, 0.045, 0.055, zinc);
    block(x, 2.25, z, width, 0.065, 0.065, zinc);
    for (let panel = 0; panel <= panels; panel++) {
      const post = x - width / 2 + panel * span;
      block(post, 1.19, z, 0.095, 2.38, depth, dark);
      if (panel === panels) break;
      // Opposing diagonals form open diamond mesh so aircraft remain visible through the fence.
      const cell = span / 4;
      for (let column = 0; column < 4; column++) {
        for (let row = 0; row < 3; row++) {
          for (const sign of [-1, 1]) {
            block(post + (column + 0.5) * cell, 0.54 + row * 0.68, z, 0.022,
              Math.hypot(cell, 0.68), 0.022, zinc, sign * Math.atan2(cell, 0.68));
          }
        }
      }
    }
  }

  for (const plane of parkedPlanes) {
    const [fuselage, wing, tail] = planeParts;
    cylinders.push({ x: plane.x, y: 1.5, z: plane.z, width: fuselage!.width, height: fuselage!.depth,
      depth: 1.5, color: 0xd7cfc0, pitch: Math.PI / 2 });
    for (const part of [wing!, tail!]) {
      block(plane.x, part === wing ? 1.25 : 1.88, plane.z + part.z, part.width, 0.16, part.depth, 0xd7cfc0);
    }
    block(plane.x, 2.64, plane.z + 4.4, 0.19, 1.65, 1.18, 0x935d42, -0.17);
    block(plane.x, 1.85, plane.z - 5.5, 1.25, 0.43, 0.04, dark);
    for (const side of [-1, 1]) {
      block(plane.x + side * 2.55, 0.95, plane.z + 0.4, 0.65, 0.68, 1.55, zinc);
      block(plane.x + side * 0.82, 0.35, plane.z + 1.05, 0.24, 0.7, 0.51, dark);
    }
    block(plane.x, 0.37, plane.z - 3.25, 0.25, 0.74, 0.5, dark);
  }

  const roundGeometry = new CylinderGeometry(0.5, 0.5, 1, 16);
  const material = new MeshLambertMaterial();
  const matrix = new Matrix4();
  const rotation = new Matrix4();
  const scale = new Vector3();
  const color = new Color();
  function batch(name: string, geometry: BoxGeometry | CylinderGeometry, parts: Part[]) {
    const mesh = new InstancedMesh(geometry, material, parts.length);
    mesh.name = name;
    parts.forEach(({ x, y, z, width, height, depth, color: tint, tilt = 0, pitch = 0 }, index) => {
      matrix.makeRotationZ(tilt).multiply(rotation.makeRotationX(pitch));
      mesh.setMatrixAt(index, matrix.scale(scale.set(width, height, depth)).setPosition(x, y, z));
      mesh.setColorAt(index, color.setHex(tint));
    });
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  }
  const solids = batch('industrial-boxes', boxGeometry, blocks);
  const tanks = batch('industrial-tanks', roundGeometry, cylinders);
  return {
    group,
    dispose() {
      solids.dispose();
      tanks.dispose();
      roundGeometry.dispose();
      material.dispose();
    },
  };
}
