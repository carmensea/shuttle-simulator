import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { BoxGeometry, Frustum, Group, InstancedMesh, LoadingManager, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Texture, Vector2, Vector3 } from 'three';
import { fileURLToPath } from 'node:url';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';

import { createScene } from '../src/scene.js';
import { createArtScope } from '../src/scene-art.js';
import { AIRPORT, buildings, EAST, LANE, NORTH, PICKUP, SOUTH, TILE_SIZE, hitsCity, roadTiles, roadViews, roundaboutPaths } from '../src/city.js';
import { HIGHWAY, ROUNDABOUT, ROUNDABOUT_HALF } from '../src/road-layout.js';
import { signals } from '../src/signals.js';
import { acceptRequest, createRun, stepRun } from '../src/sim.js';
import { DEFAULT_DESIGN } from '../src/tuning.js';

const publicArt = new URL('../public/assets/', import.meta.url);
function readAsset(path: string) {
  const file = realpathSync(new URL(path, publicArt));
  if (!file.startsWith(fileURLToPath(publicArt))) throw new Error('Expected a local game asset');
  return readFileSync(file);
}
const trafficModelPath = 'kenney-car-kit/van.glb';
const sizes = [[1280, 720], [390, 844], [320, 568], [844, 390], [667, 375]] as const;

describe('optional art lifetime', () => {
  function mockModel() {
    const scene = new Group();
    const geometry = new BoxGeometry();
    const map = new Texture();
    const material = new MeshStandardMaterial({ map });
    scene.add(new Mesh(geometry, material), new Mesh(geometry, material));
    const dispose = [geometry, material, map].map((resource) => vi.spyOn(resource, 'dispose'));
    return { model: { scene } as GLTF, dispose };
  }

  it('keeps the fallback camera when a model request fails', async () => {
    const view = createScene();
    try {
      const before = view.camera.position.clone();
      await view.loadArt(async () => { throw new Error('missing model'); });
      expect(view.camera.position).toEqual(before);
      expect(view.scene.getObjectByName('fallback-roads')?.visible).toBe(true);
      expect(view.scene.getObjectByName('road-tiles')?.visible).toBe(false);
      expect(view.camera.parent?.getObjectByName('driver-cockpit')?.visible).toBe(true);
    } finally {
      view.dispose();
    }
  });

  it.each([false, true])('releases shared resources once when disposal precedes loading: %s', async (early) => {
    const scope = createArtScope();
    const { model, dispose } = mockModel();
    const install = vi.fn(() => true);
    const loading = scope.use(async () => model, trafficModelPath, install);
    if (early) scope.dispose();
    await loading;
    expect(install).toHaveBeenCalledTimes(early ? 0 : 1);
    scope.dispose();
    for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
  });
});

const hasArt = existsSync(new URL(trafficModelPath, publicArt));

describe('scene art', () => {
  it.skipIf(!hasArt)('plays the local luggage-door clips when the exterior is visible', async () => {
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('ProgressEvent', Event);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
    const view = createScene();
    try {
      const path = 'shuttle-kit/minibus-blue.glb';
      const loader = new GLTFLoader();
      const installed = await view.loadArt(async (name) => {
        if (name !== path) throw new Error('Test loads only the shuttle');
        return loader.parseAsync(new Uint8Array(readAsset(name)).buffer, '');
      });
      expect(installed.filter(Boolean)).toHaveLength(1);
      const run = createRun(1);
      const settings = DEFAULT_DESIGN.globals;
      const idle = { steer: 0, up: false, down: false, gas: false, brake: false };
      acceptRequest(run, 0);
      Object.assign(run.van, PICKUP);
      stepRun(run, idle, settings);
      stepRun(run, { ...idle, action: true }, settings);
      const door = view.scene.getObjectByName('door-luggage')!;
      view.sync(run, settings);
      const closed = door.quaternion.clone();
      run.elapsedTicks += 120;
      view.sync(run, settings);
      expect(door.quaternion.angleTo(closed)).toBeGreaterThan(0.5);
      run.loading!.loadedBags = [...run.loading!.bags.keys()];
      run.loading!.doorTick = run.elapsedTicks;
      view.sync(run, settings);
      expect(door.quaternion.angleTo(closed)).toBeGreaterThan(0.5);
      run.elapsedTicks += 120;
      view.sync(run, settings);
      expect(door.quaternion.angleTo(closed)).toBeCloseTo(0);
    } finally {
      view.dispose();
      vi.unstubAllGlobals();
    }
  });

  it.each(hasArt ? [false, true] : [false])('fits the driver view and scene budget (optional art: %s)', async (withArt) => {
    // Load the real mesh and animation data in Node. Use a stand-in for browser image decoding.
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('ProgressEvent', Event);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
    const manager = new LoadingManager().setURLModifier((url) => {
      if (url.startsWith('blob:')) return url;
      return `data:application/octet-stream;base64,${readAsset(url.replace(/^\/assets\//, '')).toString('base64')}`;
    });
    const loader = new GLTFLoader(manager);
    const view = createScene();
    try {
      if (withArt) {
        const installed = await view.loadArt(async (path) => {
          const file = readAsset(path);
          return loader.parseAsync(new Uint8Array(file).buffer, `/assets/${path.slice(0, path.lastIndexOf('/') + 1)}`);
        });
        expect(installed).toEqual(Array(16).fill(true));
        const tiles = view.scene.getObjectByName('road-tiles')!;
        expect(tiles.visible).toBe(true);
        expect(view.scene.getObjectByName('fallback-roads')?.visible).toBe(false);
        view.scene.updateMatrixWorld(true);
        const seamRay = new Raycaster(undefined, new Vector3(0, -1, 0));
        for (const { x, z, yaw } of roadTiles['grass-road-corner']) {
          for (const [alongX, alongZ] of [[1, 0], [0, 1]] as const) {
            const axis = new Vector3(alongX, 0, alongZ).applyAxisAngle(new Vector3(0, 1, 0), yaw);
            const across = new Vector3(axis.z, 0, -axis.x);
            for (const metres of [TILE_SIZE / 2 - 0.001, TILE_SIZE / 2 + 0.001]) {
              for (const [offset, height] of [[LANE, 0], [-LANE, 0], [9, 0.02], [-13, -1 / 30]] as const) {
                seamRay.ray.origin.set(x, 1, z).addScaledVector(axis, metres).addScaledVector(across, offset);
                expect(seamRay.intersectObject(tiles)[0]?.point.y).toBeCloseTo(height, 4);
              }
            }
          }
        }
      }
      view.scene.updateMatrixWorld(true);
      const roadSurfaces: Mesh[] = [];
      for (const name of ['road-features', 'road-tiles', 'fallback-roads']) {
        view.scene.getObjectByName(name)!.traverseVisible((node) => {
          if (node instanceof Mesh) roadSurfaces.push(node);
        });
      }
      const down = new Raycaster(undefined, new Vector3(0, -1, 0));
      const seams = [HIGHWAY.from, HIGHWAY.to].map((x) => ({ x, z: NORTH + LANE })).concat(
        [-1, 1].map((side) => ({ x: ROUNDABOUT.x + side * ROUNDABOUT_HALF, z: SOUTH - LANE })),
      );
      for (const { x, z } of seams) {
        for (const gap of [-0.001, 0.001]) {
          down.ray.origin.set(x + gap, 0.5, z);
          expect(down.intersectObjects(roadSurfaces)[0]?.point.y, `seam at ${x}, ${z}`).toBeCloseTo(0, 3);
        }
      }
      for (const { x, z } of roundaboutPaths.flat()) {
        down.ray.origin.set(x, 0.5, z);
        expect(down.intersectObjects(roadSurfaces)[0]?.point.y, `lane at ${x}, ${z}`).toBeCloseTo(0, 2);
      }

      expect(view.camera.position.toArray()).toEqual([expect.closeTo(.4125), expect.closeTo(1.63), expect.closeTo(.55)]);

      const district = view.scene.getObjectByName('industrial-district')!;
      const solids = district.getObjectByName('industrial-boxes') as InstancedMesh;
      const tanks = district.getObjectByName('industrial-tanks') as InstancedMesh;
      expect(district.children).toEqual([solids, tanks]);
      const wall = new Matrix4();
      solids.getMatrixAt(0, wall);
      const { x, z, width, height, depth } = buildings[0]!;
      expect(new Vector3().setFromMatrixScale(wall).toArray()).toEqual([width, height, depth]);
      expect(new Vector3().setFromMatrixPosition(wall).toArray()).toEqual([x, height / 2, z]);
      expect(hitsCity({ x, z })).toBe(true);

      const run = createRun(1);
      acceptRequest(run, 0);
      const tuning = { ...DEFAULT_DESIGN.globals, 'traffic.count': 14 };
      const van = view.camera.parent!;
      const frustum = new Frustum();
      const raycaster = new Raycaster();
      let peakCalls = 0;
      let peakTriangles = 0;
      function measure() {
        frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(view.camera.projectionMatrix, view.camera.matrixWorldInverse));
        let calls = 0;
        let triangles = 0;
        view.scene.traverseVisible((object) => {
          if (!(object instanceof Mesh) || (object.frustumCulled && !frustum.intersectsObject(object))) return;
          calls += Array.isArray(object.material) ? object.geometry.groups.length : 1;
          triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 *
            (object instanceof InstancedMesh ? object.count : 1);
        });
        peakCalls = Math.max(peakCalls, calls);
        peakTriangles = Math.max(peakTriangles, triangles);
      }

      for (const [width, height] of sizes) {
        peakCalls = 0;
        peakTriangles = 0;
        view.resize(width, height);
        for (const [bay, x, z, yaw] of [
          ['pickup', 3.4, 90, 0],
          ['airport', 104, AIRPORT.z, -Math.PI / 2],
          ['hotel', EAST - 3.4, NORTH + 58, Math.PI],
        ] as const) {
          if (bay !== 'pickup') {
            run.phase = 'dropoff';
            run.active = run.requests.find(({ destination }) => destination === bay)!;
          } else {
            run.phase = 'pickup';
          }
          Object.assign(run.van, { x, z, yaw });
          const label = view.sync(run, tuning)[bay];
          const riders = view.scene.getObjectByName('mirror-riders') as InstancedMesh;
          expect(riders.count).toBe(bay === 'pickup' ? 0 : 2 * run.active!.passengers);
          expect(label?.x).toBeGreaterThan(50);
          expect(label?.y).toBeLessThan(50);
          view.scene.updateMatrixWorld(true);
          const cockpit: Mesh[] = [];
          van.traverseVisible((object) => { if (object instanceof Mesh) cockpit.push(object); });
          for (const screenX of [-0.2, 0, 0.2]) {
            for (const screenY of [-0.15, 0, 0.2]) {
              raycaster.setFromCamera(new Vector2(screenX, screenY), view.camera);
              expect(raycaster.intersectObjects(cockpit, false),
                `${width}x${height} ${bay} (${screenX}, ${screenY})`).toHaveLength(0);
            }
          }

          measure();
        }

        for (const [x, z, yaw, phase] of [
          [135, SOUTH - LANE, -Math.PI / 2, 'dropoff'],
          [94, AIRPORT.z + 23, 0, 'dropoff'],
          [62, AIRPORT.z, -Math.PI / 2, 'pickup'],
          [57, SOUTH - 20, Math.PI, 'pickup'],
        ] as const) {
          run.phase = phase;
          run.active = { slot: 0, passengers: 12, destination: 'airport', pay: 0 };
          Object.assign(run.van, { x, z, yaw });
          view.sync(run, tuning);
          view.scene.updateMatrixWorld(true);
          measure();
        }

        for (const pose of Object.values(roadViews)) {
          Object.assign(run.van, pose);
          view.sync(run, tuning);
          view.scene.updateMatrixWorld(true);
          measure();
        }

        run.phase = 'freeDrive';
        for (const [index, { line, forward, yaw }] of signals.entries()) {
          for (const distance of [30, 55]) {
            Object.assign(run.van, {
              x: line.x - distance * forward.x - forward.z * LANE,
              z: line.z - distance * forward.z + forward.x * LANE,
              yaw,
            });
            view.sync(run, tuning);
            view.scene.updateMatrixWorld(true);
            const head = view.scene.children.filter(({ name }) => name === 'traffic-signal')[index]!;
            const cockpit: Mesh[] = [];
            van.traverseVisible((object) => { if (object instanceof Mesh) cockpit.push(object); });
            for (const lamp of head.children.slice(-3)) {
              const projected = lamp.getWorldPosition(new Vector3()).project(view.camera);
              expect(Math.abs(projected.x)).toBeLessThan(0.9);
              expect(Math.abs(projected.y)).toBeLessThan(0.9);
              raycaster.setFromCamera(new Vector2(projected.x, projected.y), view.camera);
              expect(raycaster.intersectObjects(cockpit, false)).toHaveLength(0);
            }
            measure();
          }
        }
        run.phase = 'pickup';
        run.active = { slot: 0, passengers: 12, destination: 'airport', pay: 0 };
        Object.assign(run.van, PICKUP, { speed: 0 });
        const coast = { steer: 0, up: false, down: false, gas: false, brake: false };
        stepRun(run, coast, tuning);
        stepRun(run, { ...coast, action: true }, tuning);
        run.loading!.loadedBags = [...run.loading!.bags.keys()];
        run.loading!.boardingTick = run.elapsedTicks;
        run.loading!.walker = null;
        run.elapsedTicks += 35;
        view.sync(run, tuning);
        view.scene.updateMatrixWorld(true);
        measure();
        run.loading = null;

        console.log(`${width}×${height}, ${withArt ? 'optional art' : 'geometry only'}: peak ${peakCalls} draw calls, ${peakTriangles} triangles`);
        expect(peakCalls).toBeLessThan(125);
        expect(peakTriangles).toBeLessThan(60_000);
      }
    } finally {
      view.dispose();
      vi.unstubAllGlobals();
    }
  });
});
