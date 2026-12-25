import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { Box3, BoxGeometry, Frustum, Group, InstancedMesh, LoadingManager, Matrix4, Mesh, MeshStandardMaterial, Raycaster, Texture, Vector2, Vector3 } from 'three';
import { fileURLToPath } from 'node:url';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';

import { createScene } from '../src/scene.js';
import { createArtScope } from '../src/scene-art.js';
import { buildings, EAST, LANE, NORTH, TILE_SIZE, roadTiles } from '../src/city.js';
import { signals } from '../src/signals.js';
import { acceptRequest, createRun } from '../src/sim.js';
import { DEFAULT_DESIGN } from '../src/tuning.js';

const publicArt = new URL('../public/assets/', import.meta.url);
function readAsset(path: string) {
  const file = realpathSync(new URL(path, publicArt));
  if (!file.startsWith(fileURLToPath(publicArt))) throw new Error('Expected a local game asset');
  return readFileSync(file);
}
const minibusPath = 'shuttle-kit/minibus-blue.glb';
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

  it('keeps the same visible cockpit when the minibus with its body mesh loads', async () => {
    const view = createScene();
    const { model } = mockModel();
    const seat = new Group();
    seat.name = 'seat-1';
    model.scene.add(seat);
    try {
      const before = view.camera.position.clone();
      const cockpit = view.camera.parent?.getObjectByName('driver-cockpit');
      const [installed] = await view.loadArt(async (path) => {
        if (path === minibusPath) return model;
        throw new Error('missing model');
      });
      expect(installed).toBe(true);
      expect(model.scene.visible).toBe(false);
      expect(seat.parent).toBe(view.camera.parent);
      expect(cockpit?.visible).toBe(true);
      expect(view.camera.position).toEqual(before);
    } finally {
      view.dispose();
    }
  });

  it.each([false, true])('releases shared resources once when disposal precedes loading: %s', async (early) => {
    const scope = createArtScope();
    const { model, dispose } = mockModel();
    const install = vi.fn(() => true);
    const loading = scope.use(async () => model, minibusPath, install);
    if (early) scope.dispose();
    await loading;
    expect(install).toHaveBeenCalledTimes(early ? 0 : 1);
    scope.dispose();
    for (const spy of dispose) expect(spy).toHaveBeenCalledOnce();
  });
});

describe.skipIf(!existsSync(new URL(minibusPath, publicArt)))('synced art', () => {
  it('fits the driver view and stays within the scene draw budget at the five target sizes', async () => {
    // Load the real mesh and animation data in Node. Use a stand-in for browser image decoding.
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('ProgressEvent', Event);
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
    const manager = new LoadingManager().setURLModifier((url) => {
      if (url.startsWith('blob:')) return url;
      return `data:application/octet-stream;base64,${readAsset(url.replace(/^\/assets\//, '')).toString('base64')}`;
    });
    const loader = new GLTFLoader(manager);
    const riderGeometryDisposed = vi.fn();
    const view = createScene();
    try {
      const installed = await view.loadArt(async (path) => {
        const file = readAsset(path);
        return loader.parseAsync(new Uint8Array(file).buffer, `/assets/${path.slice(0, path.lastIndexOf('/') + 1)}`);
      });
      expect(installed).toEqual(Array(13).fill(true));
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
      expect(view.scene.getObjectByName('windscreen')?.parent?.visible).toBe(false);
      expect(view.scene.getObjectByName('body')?.parent?.visible).toBe(false);
      expect(view.scene.getObjectByName('seat-driver')).toBeDefined();
      const rider = view.scene.getObjectByName('front-rider')!;
      expect(rider.parent?.name).toBe('seat-1');
      const riderBody = rider.getObjectByName('body-mesh') as Mesh;
      riderBody.geometry.addEventListener('dispose', riderGeometryDisposed);
      expect(view.camera.position.toArray()).toEqual([expect.closeTo(.4125), expect.closeTo(1.63), expect.closeTo(.55)]);

      const houses = view.scene.children.filter((node) => node.getObjectByName('building-type-a'));
      expect(houses).toHaveLength(21);
      expect(new Set(houses.map((house) => (house.getObjectByName('building-type-a') as Mesh).geometry)).size).toBe(1);
      const firstHouse = new Box3().setFromObject(houses[0]!);
      const { x, z, width, height, depth } = buildings[0]!;
      expect(firstHouse.getSize(new Vector3()).toArray()).toEqual([
        expect.closeTo(width), expect.closeTo(height), expect.closeTo(depth),
      ]);
      expect(firstHouse.getCenter(new Vector3()).toArray()).toEqual([
        expect.closeTo(x), expect.closeTo(height / 2), expect.closeTo(z),
      ]);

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
          if (!(object instanceof Mesh) || !frustum.intersectsObject(object)) return;
          calls += Array.isArray(object.material) ? object.geometry.groups.length : 1;
          triangles += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 *
            (object instanceof InstancedMesh ? object.count : 1);
        });
        peakCalls = Math.max(peakCalls, calls);
        peakTriangles = Math.max(peakTriangles, triangles);
      }

      for (const [width, height] of sizes) {
        view.resize(width, height);
        for (const [bay, x, z, yaw] of [
          ['pickup', 3.4, 90, 0],
          ['airport', 60, 106.6, -Math.PI / 2],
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
          expect(rider.visible).toBe(bay !== 'pickup');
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
      }
      expect(peakCalls).toBeLessThan(125);
      expect(peakTriangles).toBeLessThan(60_000);
    } finally {
      view.dispose();
      vi.unstubAllGlobals();
    }
    expect(riderGeometryDisposed).toHaveBeenCalledOnce();
  });
});
