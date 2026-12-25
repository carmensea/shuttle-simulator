import { FIXED_DT } from '@gm/sdk/core';
import {
  AmbientLight, AnimationMixer, BoxGeometry, DirectionalLight, Fog, Group, Mesh, MeshLambertMaterial,
  PerspectiveCamera, Scene, SkinnedMesh, Vector3, type Object3D,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

import {
  AIRPORT, BOUNDS, EAST, HOTEL, NORTH, PICKUP, ROAD_HALF, SOUTH, buildings, clamp, roads, type Box,
} from './city.js';
import { createArtScope, fitBuilding, type LoadModel } from './scene-art.js';
import { MAX_CARS, trafficPoses, type RunState } from './sim.js';
import type { Tuning } from './tuning.js';

// Vehicle coordinates in metres. The model faces +Z, so its left is +X.
const SHUTTLE = { length: 4.15, width: 1.65, height: 2.05 };
const DRIVER_EYE = { x: SHUTTLE.width * 0.25, y: 1.63, z: 0.55 };
const VIEW_PITCH = 6 * Math.PI / 180;

export function createScene() {
  const scene = new Scene();
  scene.background = new Fog(0xaab8bf, 55, 145).color;
  scene.fog = new Fog(scene.background, 55, 145);
  const camera = new PerspectiveCamera(53, 1, 0.06, 155);
  const geometry = new BoxGeometry();
  const materials = new Map<number, MeshLambertMaterial>();

  function box(parent: Scene | Group, x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    let material = materials.get(color);
    if (!material) {
      material = new MeshLambertMaterial({ color });
      materials.set(color, material);
    }
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }

  scene.add(new AmbientLight(0xffffff, 1.65));
  const sun = new DirectionalLight(0xffeddb, 2);
  sun.position.set(-30, 50, 38);
  scene.add(sun);

  const midX = EAST / 2;
  const midZ = (NORTH + SOUTH) / 2;
  box(scene, midX, -0.28, midZ, 450, 0.5, 490, 0x777d7e);
  for (const road of roads) {
    box(scene, road.x, -0.05, road.z, road.width, 0.1, road.depth, 0x30363a);
  }
  const buildingBoxes = buildings.map((block, i) =>
    box(scene, block.x, block.height / 2, block.z, block.width, block.height, block.depth,
      [0x787f84, 0x888782, 0x727d82, 0x959c9d][i % 4]!));
  for (const side of [BOUNDS.west, BOUNDS.east]) {
    box(scene, side, 0.45, midZ, 0.7, 0.9, BOUNDS.south - BOUNDS.north, 0x9ba6aa);
  }
  for (const side of [BOUNDS.north, BOUNDS.south]) {
    box(scene, midX, 0.45, side, BOUNDS.east - BOUNDS.west, 0.9, 0.7, 0x9ba6aa);
  }

  for (const x of [0, EAST]) {
    for (let z = NORTH + 13; z < SOUTH - 10; z += 8) {
      box(scene, x, 0.014, z, 0.14, 0.02, 3.5, 0xd8d3bf);
    }
    for (const edge of [-1, 1]) {
      box(scene, x + edge * (ROAD_HALF - 0.35), 0.012, midZ, 0.13, 0.01, SOUTH - NORTH - 2 * ROAD_HALF, 0xa7b1b1);
    }
  }
  for (const z of [NORTH, SOUTH]) {
    for (let x = 13; x < EAST - 10; x += 8) {
      box(scene, x, 0.014, z, 3.5, 0.02, 0.14, 0xd8d3bf);
    }
    for (const edge of [-1, 1]) {
      box(scene, midX, 0.012, z + edge * (ROAD_HALF - 0.35), EAST - 2 * ROAD_HALF, 0.01, 0.13, 0xa7b1b1);
    }
  }

  function bay(zone: Box, signX: number, signZ: number) {
    box(scene, zone.x, 0.025, zone.z, zone.width, 0.03, zone.depth, 0xe7b85a);
    box(scene, zone.x, 0.04, zone.z, zone.width - 0.45, 0.03, zone.depth - 0.45, 0x4a453b);
    const vertical = zone.depth > zone.width;
    for (let i = -2; i <= 2; i++) {
      box(scene, zone.x + (vertical ? 0 : i * 2.25), 0.067,
        zone.z + (vertical ? i * 2.25 : 0), vertical ? 5.2 : 0.32, 0.026,
        vertical ? 0.32 : 5.2, 0xe7b85a);
    }
    box(scene, signX, 0.95, signZ, 0.2, 1.9, 0.2, 0x9ca3a7);
    box(scene, signX, 2.05, signZ, 0.95, 0.65, 0.95, 0xe7b85a);
    return new Vector3(signX, 2.85, signZ);
  }
  const pickupLabel = bay(PICKUP, 9.3, PICKUP.z);
  const airportLabel = bay(AIRPORT, AIRPORT.x, SOUTH - 9.7);

  const hotelLabel = bay(HOTEL, EAST - 9.3, HOTEL.z);

  const passenger = new Group();
  passenger.position.set(9.8, 0, 47.7);
  const passengerBox = new Group();
  box(passengerBox, 0, 0.61, 0, 0.47, 1.22, 0.4, 0x657987);
  box(passengerBox, 0, 1.39, 0, 0.31, 0.34, 0.31, 0xd1c1a9);
  passenger.add(passengerBox);
  const idleMixers: AnimationMixer[] = [];
  scene.add(passenger);

  let frontSeat: Object3D | undefined;
  let seatedRider: Object3D | undefined;

  const van = new Group();
  scene.add(van);
  camera.position.set(DRIVER_EYE.x, DRIVER_EYE.y, DRIVER_EYE.z);
  camera.rotation.set(-VIEW_PITCH, Math.PI, 0, 'YXZ');
  van.add(camera);

  const fallbackTrim = new Group();
  van.add(fallbackTrim);
  const windscreenZ = SHUTTLE.length / 2 - 0.25;
  const cockpitTrim = 0x303940;
  const dashHeight = 1.12;
  const headerHeight = 0.13;
  box(fallbackTrim, 0, dashHeight - 0.11, windscreenZ - 0.17, SHUTTLE.width, 0.22, 0.52, cockpitTrim);
  box(fallbackTrim, 0, SHUTTLE.height - headerHeight / 2, windscreenZ, SHUTTLE.width, headerHeight, 0.13, cockpitTrim);
  for (const side of [-1, 1]) {
    const pillarHeight = SHUTTLE.height - headerHeight - dashHeight;
    box(fallbackTrim, side * (SHUTTLE.width / 2 - 0.04), dashHeight + pillarHeight / 2, windscreenZ,
      0.08, pillarHeight, 0.13, cockpitTrim);
  }

  const wheel = new Group();
  wheel.position.set(DRIVER_EYE.x, 1.17, windscreenZ - 0.49);
  van.add(wheel);
  const rimRadius = 0.18;
  const rimSegments = 8;
  for (let i = 0; i < rimSegments; i++) {
    const angle = (i + 0.5) * 2 * Math.PI / rimSegments;
    const segment = box(wheel, Math.cos(angle) * rimRadius, Math.sin(angle) * rimRadius, 0,
      0.042, 2 * rimRadius * Math.tan(Math.PI / rimSegments), 0.046, 0x20282e);
    segment.rotation.z = angle;
  }
  box(wheel, 0, 0, 0, 0.36, 0.045, 0.036, 0x20282e);
  box(wheel, 0, -0.08, 0, 0.05, 0.19, 0.036, 0x20282e);
  box(wheel, 0, 0, -0.024, 0.11, 0.085, 0.05, 0x4b565c);

  function trafficVehicle(color: number) {
    const group = new Group();
    box(group, 0, 0.48, 0, 1.7, 0.63, 2.37, color);
    box(group, 0, 0.99, 0.13, 1.56, 0.5, 1.25, 0x465864);
    box(group, 0, 1.27, 0.13, 1.6, 0.12, 1.28, color);
    for (const x of [-0.67, 0.67]) {
      for (const z of [-0.79, 0.79]) box(group, x, 0.2, z, 0.39, 0.4, 0.46, 0x25282a);
      box(group, x, 0.6, 1.20, 0.21, 0.14, 0.07, 0xb65446);
    }
    return group;
  }
  const carBoxes = Array.from({ length: MAX_CARS }, (_, i) => trafficVehicle([0x9b6658, 0x5c7586, 0x818388][i % 3]!));
  const cars = carBoxes.map((fallback) => {
    const root = new Group();
    root.add(fallback);
    scene.add(root);
    return { root, wheels: [] as Object3D[] };
  });

  const art = createArtScope();
  function attachFrontRider() {
    if (frontSeat && seatedRider) frontSeat.add(seatedRider);
  }

  let artLoading: Promise<boolean[]> | undefined;
  let reduceMotion = () => false;
  function loadArt(load: LoadModel, prefersReducedMotion = () => false) {
    reduceMotion = prefersReducedMotion;
    artLoading ??= Promise.all([
      art.use(load, 'shuttle-kit/minibus-blue.glb', ({ scene: model }) => {
        const seat = model.getObjectByName('seat-driver');
        if (!seat) return false;
        // The marker is on the cushion. Set the eye above it and slightly behind it.
        seat.getWorldPosition(camera.position).add(new Vector3(0, 0.685, -0.1));
        const glass = model.getObjectByName('windscreen');
        if (glass) glass.visible = false;
        van.add(model);
        fallbackTrim.visible = false;
        // The model has a windscreen surround and seats, but no dashboard or wheel.
        box(van, 0, 0.965, 1.55, 1.12, 0.11, 0.30, cockpitTrim);
        wheel.position.set(camera.position.x, 1.04, 1.51);
        frontSeat = model.getObjectByName('seat-1');
        attachFrontRider();
        return true;
      }),
      ...['van', 'taxi', 'sedan'].map((name, variant) =>
        art.use(load, `kenney-car-kit/${name}.glb`, ({ scene: model }) => {
          for (let i = variant; i < cars.length; i += 3) {
            const { root, wheels } = cars[i]!;
            const copy = model.clone();
            copy.rotateY(Math.PI); // Traffic roots face -Z.
            copy.traverse((node) => {
              if (node.name.startsWith('wheel-')) wheels.push(node);
            });
            root.add(copy);
            carBoxes[i]!.visible = false;
          }
          return true;
        })),
      ...['character-female-b', 'character-male-c'].map((name, index) =>
        art.use(load, `kenney-mini-characters/${name}.glb`, ({ scene: model, animations }) => {
          const idle = animations.find((clip) => clip.name === 'idle');
          if (!idle) return false;
          model.scale.setScalar(1.5);
          model.position.z = index * -1.2;
          model.rotation.y = -Math.PI / 2;
          passenger.add(model);
          const mixer = new AnimationMixer(model);
          mixer.clipAction(idle).play();
          idleMixers.push(mixer);
          if (index === 0) {
            const drive = animations.find((clip) => clip.name === 'drive');
            if (drive) {
              // Only the front passenger can enter the forward view, at its far right edge.
              seatedRider = cloneSkinned(model);
              seatedRider.name = 'front-rider';
              seatedRider.position.set(0, 0, 0);
              seatedRider.rotation.y = 0;
              seatedRider.visible = false;
              const seatPose = new AnimationMixer(seatedRider);
              seatPose.clipAction(drive).play();
              seatPose.setTime(0);
              attachFrontRider();
            }
          }
          passengerBox.visible = false;
          return true;
        })),
      ...['building-type-a', 'building-type-g'].map((name, variant) =>
        art.use(load, `kenney-city-kit-suburban/${name}.glb`, ({ scene: model }) => {
          for (let i = variant; i < buildings.length; i += 2) {
            const { x, z, width, height, depth } = buildings[i]!;
            const copy = model.clone();
            if (!fitBuilding(copy, width, height, depth)) return false;
            copy.position.add(new Vector3(x, 0, z));
            scene.add(copy);
            buildingBoxes[i]!.visible = false;
          }
          return true;
        })),
      ...([
        ['kaykit-city-builder-bits/bench.gltf', 4, 2.8, -0.15, -Math.PI / 2],
        ['kaykit-city-builder-bits/streetlight.gltf', 4, 5.3, 0, 0],
        ['kenney-city-kit-roads/road-sign-stop.glb', 4, -3.6, 0, Math.PI / 2],
      ] as const).map(([path, scale, along, across, rotation]) =>
        art.use(load, path, ({ scene: model }) => {
          for (const [anchor, heading] of [[pickupLabel, 0], [airportLabel, Math.PI / 2], [hotelLabel, Math.PI]] as const) {
            const copy = model.clone();
            copy.scale.setScalar(scale);
            copy.rotation.y = rotation + heading;
            copy.position.set(across, 0, along).applyAxisAngle(new Vector3(0, 1, 0), heading);
            copy.position.add(new Vector3(anchor.x, 0, anchor.z));
            scene.add(copy);
          }
          return true;
        })),
    ]);
    return artLoading;
  }

  const eyeWorld = new Vector3();
  const projected = new Vector3();
  function labelPosition(anchor: Vector3) {
    if (eyeWorld.distanceToSquared(anchor) > 75 ** 2) return null;
    projected.copy(anchor).project(camera);
    if (projected.z < -1 || projected.z > 1 || Math.abs(projected.x) > 0.87 || Math.abs(projected.y) > 0.83) return null;
    return { x: (projected.x + 1) * 50, y: (1 - projected.y) * 50 };
  }

  return {
    scene,
    camera,
    loadArt,
    resize(width: number, height: number) {
      camera.aspect = width / Math.max(1, height);
      camera.fov = clamp(2 * Math.atan(Math.tan(26.5 * Math.PI / 180) / Math.min(1, camera.aspect)) * 180 / Math.PI, 53, 108);
      camera.updateProjectionMatrix();
    },
    sync(state: RunState, tuning: Tuning) {
      const { x, z, yaw } = state.van;
      van.position.set(x, 0, z);
      van.rotation.y = Math.PI - yaw;
      wheel.rotation.z = state.van.steering * Math.PI / 2;
      const traffic = trafficPoses(state, tuning);
      for (const [i, { root, wheels }] of cars.entries()) {
        const car = traffic[i];
        root.visible = !!car;
        if (car) {
          root.position.set(car.x, 0, car.z);
          root.rotation.y = -car.yaw;
          const roll = state.traffic[i]!.progress / 0.3 % (2 * Math.PI);
          for (const wheel of wheels) wheel.rotation.x = roll;
        }
      }
      passenger.visible = state.phase === 'pickup';
      if (seatedRider) seatedRider.visible = state.phase === 'dropoff';
      if (passenger.visible && idleMixers.length) {
        const idleTime = reduceMotion() ? 0 : state.elapsedTicks * FIXED_DT;
        for (const mixer of idleMixers) mixer.setTime(idleTime);
      }
      camera.getWorldPosition(eyeWorld);
      return {
        pickup: passenger.visible ? labelPosition(pickupLabel) : null,
        airport: state.phase === 'dropoff' && state.active?.destination === 'airport' ? labelPosition(airportLabel) : null,
        hotel: state.phase === 'dropoff' && state.active?.destination === 'hotel' ? labelPosition(hotelLabel) : null,
      };
    },
    dispose() {
      for (const mixer of idleMixers) {
        mixer.stopAllAction();
        mixer.uncacheRoot(mixer.getRoot());
      }
      // The seated clone's mesh resources belong to the waiting character.
      seatedRider?.removeFromParent();
      seatedRider?.traverse((node) => {
        if (node instanceof SkinnedMesh) node.skeleton.dispose();
      });
      art.dispose();
      scene.clear();
      geometry.dispose();
      for (const material of materials.values()) material.dispose();
    },
  };
}
