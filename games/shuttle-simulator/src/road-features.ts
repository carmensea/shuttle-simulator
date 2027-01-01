import {
  Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PlaneGeometry, Shape, ShapeGeometry, CanvasTexture, SRGBColorSpace, Vector3, type BoxGeometry, type BufferGeometry, type Material,
} from 'three';

import { highwayRoad, NORTH, ROAD_HALF, roundaboutAprons, roundaboutJoins, SOUTH, type Box } from './city.js';
import {
  bridgePillars, HIGHWAY, OVERPASS, ROUNDABOUT, ROUNDABOUT_HALF, WORK_ZONE, workBarriers, workCones,
} from './road-layout.js';
import type { createArtScope, LoadModel } from './scene-art.js';

export function neutralizeBlueTexels(material: Material) {
  material.onBeforeCompile = (shader: { fragmentShader: string }) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (diffuseColor.b > diffuseColor.r * 1.2 && diffuseColor.b > diffuseColor.g * 1.15) {
        diffuseColor.rgb = vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
      }`);
  };
}

const asphalt = 0x343434;
const paint = 0xeee5d1;
const concrete = 0xa29a86;
type Block = Box & { y: number; height: number; color: number };
const block = (x: number, y: number, z: number, width: number, height: number, depth: number, color: number): Block =>
  ({ x, y, z, width, height, depth, color });

export function createRoadFeatures(boxGeometry: BoxGeometry) {
  const group = new Group();
  group.name = 'road-features';
  const material = new MeshLambertMaterial();
  const transform = new Matrix4();
  const tint = new Color();
  const cleanup: (() => void)[] = [];
  const roadBlocks = [highwayRoad, ...roundaboutAprons].map((road) =>
    ({ ...road, y: -0.05, height: 0.1, color: asphalt }));

  function batch(name: string, parts: Block[], geometry: BufferGeometry = boxGeometry) {
    const mesh = new InstancedMesh(geometry, material, parts.length);
    mesh.name = name;
    parts.forEach(({ x, y, z, width, height, depth, color }, i) => {
      mesh.setMatrixAt(i, transform.makeScale(width, height, depth).setPosition(x, y, z));
      mesh.setColorAt(i, tint.setHex(color));
    });
    group.add(mesh);
    cleanup.push(() => mesh.dispose());
    return mesh;
  }

  // One flat surface per interval. Shoulders widen only inside the highway.
  for (const side of [-1, 1]) {
    const edge = NORTH + side * ROAD_HALF;
    const shoulder = NORTH + side * (HIGHWAY.width / 2 - 0.28);
    roadBlocks.push(
      block((HIGHWAY.from + HIGHWAY.to) / 2, 0.011, shoulder, HIGHWAY.to - HIGHWAY.from, 0.01, 0.12, paint),
      block(HIGHWAY.from + 4, 0.012, (shoulder + edge) / 2, 0.15, 0.01, 3.3, paint),
      block(HIGHWAY.to - 4, 0.012, (shoulder + edge) / 2, 0.15, 0.01, 3.3, paint),
    );
    for (let x = HIGHWAY.from + 10; x < HIGHWAY.to - 6; x += 8) {
      roadBlocks.push(block(x, 0.011, NORTH + side * 6.8, 3.8, 0.01, 0.13, paint));
    }
  }
  batch('highway-and-roundabout-approaches', roadBlocks);
  const fallbackJoins = batch('roundabout-joins', roundaboutJoins.map((road) =>
    ({ ...road, y: -0.05, height: 0.1, color: asphalt })));

  // The four straight mouths are tangent to the adjoining pavement at the tile seams.
  const outline = new Shape();
  const angles = Array.from({ length: 192 }, (_, i) => i * Math.PI / 96);
  const cornerAngle = Math.atan2(ROAD_HALF, ROUNDABOUT_HALF);
  for (let i = 0; i < 4; i++) {
    angles.push((i * Math.PI / 2 - cornerAngle + 2 * Math.PI) % (2 * Math.PI), i * Math.PI / 2 + cornerAngle);
  }
  angles.sort((a, b) => a - b);
  angles.forEach((angle, i) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const arm = Math.min(ROUNDABOUT_HALF / Math.max(Math.abs(cos), Math.abs(sin)),
      ROAD_HALF / Math.min(Math.abs(cos), Math.abs(sin)));
    const radius = Math.max(ROUNDABOUT.scale * 0.76, arm);
    if (i === 0) outline.moveTo(radius * cos, -radius * sin);
    else outline.lineTo(radius * cos, -radius * sin);
  });
  const roundGeometry = new ShapeGeometry(outline);
  const roundMaterial = new MeshLambertMaterial({ color: asphalt });
  const circle = new Mesh(roundGeometry, roundMaterial);
  circle.name = 'roundabout-pavement';
  circle.position.set(ROUNDABOUT.x, 0, SOUTH);
  circle.rotation.x = -Math.PI / 2;
  group.add(circle);
  const islandGeometry = new CylinderGeometry(0.5, 0.5, 1, 48);
  const island = batch('roundabout-island', [
    block(ROUNDABOUT.x, 0.13, SOUTH, ROUNDABOUT.centreRadius * 2, 0.26, ROUNDABOUT.centreRadius * 2, concrete),
    block(ROUNDABOUT.x, 0.26, SOUTH, ROUNDABOUT.centreRadius * 1.75, 0.12, ROUNDABOUT.centreRadius * 1.75, 0x777c48),
  ], islandGeometry);

  const deck = [
    block(0, OVERPASS.clearance + 0.35, OVERPASS.z, 28, 0.7, OVERPASS.width, concrete),
    block(0, OVERPASS.clearance + 0.72, OVERPASS.z, 28, 0.06, OVERPASS.width - 0.4, asphalt),
  ];
  for (const side of [-1, 1]) {
    deck.push(block(0, OVERPASS.clearance + 1.18, OVERPASS.z + side * 3.8, 28, 0.94, 0.4, concrete));
  }
  for (const x of [-10, -5, 0, 5, 10]) {
    deck.push(block(x, OVERPASS.clearance + 0.759, OVERPASS.z, 2.6, 0.01, 0.13, paint));
  }
  batch('overpass-deck', deck);
  const pillars = batch('overpass-pillars', bridgePillars.map((pillar) =>
    ({ ...pillar, y: OVERPASS.clearance / 2, height: OVERPASS.clearance, color: concrete })));

  const barriers = batch('work-barriers', workBarriers.flatMap(({ x, z, width, depth }) => [
    block(x, 0.1, z, width, 0.2, depth, 0x8e4a28),
    block(x, 0.55, z, width * 0.55, 0.9, depth * 0.96, 0xb64d21),
    ...[-0.67, 0, 0.67].map((offset) =>
      block(x - width * 0.28, 0.67, z + offset, 0.02, 0.24, 0.27, paint)),
  ]));
  const coneGeometry = new CylinderGeometry(0.06, 0.32, 0.74, 8).translate(0, 0.37, 0);
  let coneInstances: InstancedMesh = batch('work-cones', workCones.map(({ x, z }) => block(x, 0, z, 1, 1, 1, 0xd66b2b)),
    coneGeometry);
  let coneScale = 1;
  let lastCones = -1;
  const coneSize = new Vector3();
  function syncCones(toppled: number) {
    if (toppled === lastCones) return;
    workCones.forEach(({ x, z }, i) => {
      const tipped = (toppled & (1 << i)) !== 0;
      coneInstances.setMatrixAt(i, transform.makeRotationX(tipped ? Math.PI / 2 : 0)
        .scale(coneSize.setScalar(coneScale)).setPosition(x, tipped ? 0.32 : 0, z));
    });
    coneInstances.instanceMatrix.needsUpdate = true;
    lastCones = toppled;
  }

  const gantry = batch('highway-gantries', HIGHWAY.signs.flatMap((x) => [
    ...[-11.5, 11.5].map((offset) => block(x, 2.91, NORTH + offset, 0.32, 5.82, 0.32, concrete)),
    block(x, 5.82, NORTH, 0.35, 0.24, 23, concrete),
  ]));
  const direction = new Shape();
  direction.moveTo(-0.19, -0.9);
  direction.lineTo(0.19, -0.9);
  direction.lineTo(0.19, 0.12);
  direction.lineTo(0.52, 0.12);
  direction.lineTo(0, 0.92);
  direction.lineTo(-0.52, 0.12);
  direction.lineTo(-0.19, 0.12);
  direction.closePath();
  const directionGeometry = new ShapeGeometry(direction);
  const directions = new InstancedMesh(directionGeometry, material, 4);
  const flat = new Matrix4().makeRotationX(-Math.PI / 2);
  for (let i = 0; i < directions.count; i++) {
    const angle = Math.PI / 4 + i * Math.PI / 2;
    directions.setMatrixAt(i, transform.makeRotationY(-angle).multiply(flat)
      .setPosition(ROUNDABOUT.x + ROUNDABOUT.radius * Math.cos(angle), 0.045, SOUTH + ROUNDABOUT.radius * Math.sin(angle)));
    directions.setColorAt(i, tint.setHex(paint));
  }
  group.add(directions);
  cleanup.push(() => { directions.dispose(); directionGeometry.dispose(); });

  const entries = [-1, 1].map((side) => ({
    x: ROUNDABOUT.x + side * (ROUNDABOUT_HALF - 3), z: SOUTH - side * 7.6, yaw: -side * Math.PI / 2,
  }));
  batch('road-sign-posts', [
    block(7.95, 0.95, WORK_ZONE.sign, 0.13, 1.9, 0.13, concrete),
    ...entries.map(({ x, z }) => block(x, 0.95, z, 0.13, 1.9, 0.13, concrete)),
  ]);
  const triangles = new Shape();
  triangles.moveTo(-0.34, 0.32);
  triangles.lineTo(0.34, 0.32);
  triangles.lineTo(0, -0.38);
  triangles.closePath();
  const yieldGeometry = new ShapeGeometry(triangles);
  const yieldPaint = new InstancedMesh(yieldGeometry, material, 10);
  yieldPaint.name = 'roundabout-yield-markings';
  entries.forEach(({ x, yaw }, direction) => {
    for (let i = 0; i < 5; i++) {
      const side = direction === 0 ? -1 : 1;
      yieldPaint.setMatrixAt(direction * 5 + i, transform.makeRotationY(yaw).multiply(flat)
        .setPosition(x, 0.055, SOUTH - side * (i + 0.8) * 1.33));
      yieldPaint.setColorAt(direction * 5 + i, tint.setHex(paint));
    }
  });
  group.add(yieldPaint);
  cleanup.push(() => { yieldPaint.dispose(); yieldGeometry.dispose(); });

  function sign(x: number, y: number, z: number, yaw: number, width: number, height: number,
    background: string, foreground: string, title: string, subtitle?: string) {
    const geometry = new PlaneGeometry(width, height);
    const material = new MeshBasicMaterial({ color: background });
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = subtitle ? 256 : 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = foreground;
        ctx.lineWidth = 5;
        ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
        ctx.fillStyle = foreground;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `bold ${subtitle ? 74 : 92}px sans-serif`;
        ctx.fillText(title, 320, subtitle ? 85 : 66);
        if (subtitle) {
          ctx.font = 'bold 64px sans-serif';
          ctx.fillText(subtitle, 320, 179);
        }
        material.color.setHex(0xffffff);
        material.map = new CanvasTexture(canvas);
        material.map.colorSpace = SRGBColorSpace;
      }
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = yaw;
    group.add(mesh);
    cleanup.push(() => {
      geometry.dispose();
      material.map?.dispose();
      material.dispose();
    });
  }

  for (const x of HIGHWAY.signs) sign(x - 0.48, 5.66, NORTH + 2, -Math.PI / 2, 11, 1.42, '#174b35', '#fff9e8', 'AIRPORT   ↑');
  sign(7.95, 2.3, WORK_ZONE.sign + 0.08, 0, 2.7, 1.25, '#f5a945', '#25180c', 'ROAD WORK', 'LANE NARROWS');
  for (const { x, z, yaw } of entries) sign(x + Math.sin(yaw) * 0.09, 1.9, z, yaw,
    2.2, 0.85, '#faf0d8', '#27251d', 'YIELD');

  return {
    group,
    syncCones,
    useRoadBlockArt() { fallbackJoins.visible = false; },
    load(load: LoadModel, art: ReturnType<typeof createArtScope>) {
      function use(name: string, positions: readonly { x: number; z: number }[], scale: [number, number, number],
        fallback: Mesh[], y = 0, installed?: (mesh: InstancedMesh) => void) {
        return art.use(load, `kenney-city-kit-roads/${name}.glb`, ({ scene }) => {
          const [mesh] = scene.children;
          if (!(mesh instanceof Mesh)) return false;
          for (const material of [mesh.material].flat()) neutralizeBlueTexels(material);
          const instances = new InstancedMesh(mesh.geometry, mesh.material, positions.length);
          instances.name = name;
          positions.forEach(({ x, z }, i) =>
            instances.setMatrixAt(i, transform.makeScale(...scale).setPosition(x, y, z)));
          group.add(instances);
          for (const mesh of fallback) mesh.visible = false;
          installed?.(instances);
          cleanup.push(() => instances.dispose());
          return true;
        });
      }
      return [
        use('road-roundabout', [{ x: ROUNDABOUT.x, z: SOUTH }], [ROUNDABOUT.scale, 2, ROUNDABOUT.scale], [circle, island], -0.02),
        use('sign-highway-wide', HIGHWAY.signs.map((x) => ({ x, z: NORTH })), [4, 10.7, 24], [gantry]),
        use('bridge-pillar-wide', bridgePillars, [10, 10, 10], [pillars]),
        use('construction-barrier', workBarriers, [0.8 / 0.1355, 8, 10], [barriers]),
        use('construction-cone', workCones, [8, 8, 8], [coneInstances], 0, (mesh) => {
          coneInstances = mesh;
          coneScale = 8;
          const toppled = Math.max(0, lastCones);
          lastCones = -1;
          syncCones(toppled);
        }),
      ];
    },
    dispose() {
      cleanup.forEach((dispose) => dispose());
      material.dispose();
      roundGeometry.dispose();
      roundMaterial.dispose();
      islandGeometry.dispose();
      coneGeometry.dispose();
    },
  };
}
