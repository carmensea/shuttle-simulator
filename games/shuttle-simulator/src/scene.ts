import { FIXED_DT } from '@gm/sdk/core';
import {
  AmbientLight, AnimationMixer, type AnimationAction, BoxGeometry, CanvasTexture, Color, DirectionalLight, Fog, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, Vector3, type Object3D,
} from 'three';

import {
  AIRPORT, BOUNDS, EAST, HOTEL, NORTH, PICKUP, ROAD_HALF, SOUTH, airportRoads, centreLine, clamp, pathPose, roads, roadTiles, terminal, tower, TILE_SIZE, type Box,
} from './city.js';
import { bagPosition, bagStyles, boardingProgress, headingTo, luggageTarget, SHUTTLE } from './luggage.js';
import { createIndustrialDistrict } from './industrial.js';
import { createMirror } from './mirror.js';
import { currentRoute, type Route } from './navigation.js';
import { createRoadFeatures, neutralizeBlueTexels } from './road-features.js';
import { ROUNDABOUT, ROUNDABOUT_HALF } from './road-layout.js';
import { createRoadGuide } from './route-art.js';
import { createArtScope, type LoadModel } from './scene-art.js';
import { lightAt, signals } from './signals.js';
import { MAX_CARS, onBoard, trafficPoses, type RunState } from './sim.js';
import type { Tuning } from './tuning.js';

// Vehicle coordinates in metres. The shuttle faces +Z, so its left is +X.
const DRIVER_EYE = { x: SHUTTLE.width * 0.25, y: 1.63, z: 0.55 };
const VIEW_PITCH = 6 * Math.PI / 180;

export function createScene(prefersReducedMotion = () => false) {
  const scene = new Scene();
  scene.background = new Fog(0xbab4a8, 55, 145).color;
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
  const tileHeightScale = 2;
  const asphaltHeight = 0.2 * tileHeightScale;
  const turfHeight = (11 / 60) * tileHeightScale - asphaltHeight;
  const ground = box(scene, midX, turfHeight - 0.251, midZ, 450, 0.5, 490, 0x777d7e);
  const guide = createRoadGuide();
  scene.add(guide.marks);
  const mirror = createMirror(camera, geometry);
  const fallbackRoads = new Group();
  fallbackRoads.name = 'fallback-roads';
  scene.add(fallbackRoads);
  const roadArt = new Group();
  roadArt.name = 'road-tiles';
  roadArt.visible = false;
  scene.add(roadArt);
  const fallbackMaterial = new MeshLambertMaterial();
  const pavement = new InstancedMesh(geometry, fallbackMaterial, roads.length * 3);
  const transform = new Matrix4();
  const roadTint = new Color(0x343434);
  const edgeTint = new Color(0xa7a49b);
  roads.forEach(({ x, z, width, depth }, index) => {
    pavement.setMatrixAt(index, transform.makeScale(width, 0.1, depth).setPosition(x, -0.05, z));
    pavement.setColorAt(index, roadTint);
    const vertical = depth > width;
    for (const [edge, side] of [-1, 1].entries()) {
      const offset = side * (ROAD_HALF - 0.35);
      const stripe = roads.length + 2 * index + edge;
      pavement.setMatrixAt(stripe, transform.makeScale(vertical ? 0.13 : width - 15, 0.01, vertical ? depth : 0.13)
        .setPosition(x + (vertical ? offset : 0), 0.012, z + (vertical ? 0 : offset)));
      pavement.setColorAt(stripe, edgeTint);
    }
  });
  fallbackRoads.add(pavement);
  const features = createRoadFeatures(geometry);
  scene.add(features.group);
  // The access pavement crosses the kit sidewalk at both mouths.
  const airportPavementMaterial = new MeshLambertMaterial({ color: 0x343432 });
  const airportPavement = new InstancedMesh(geometry, airportPavementMaterial, airportRoads.length);
  airportRoads.forEach(({ x, z, width, depth }, index) => {
    airportPavement.setMatrixAt(index, transform.makeScale(width, 0.1, depth).setPosition(x, -0.023, z));
  });
  scene.add(airportPavement);

  const terminalGroup = new Group();
  terminalGroup.name = 'airport-terminal';
  scene.add(terminalGroup);
  box(terminalGroup, terminal.x, terminal.height / 2, terminal.z, terminal.width, terminal.height, terminal.depth, 0xc4b9a2);
  box(terminalGroup, terminal.x, terminal.height - 0.25, terminal.z + 1, terminal.width + 1, 0.5, terminal.depth + 3.5, 0xece0ca);
  for (const x of [60, 67.5, 75, 82.5, 90]) {
    box(terminalGroup, x, 2.04, terminal.z + terminal.depth / 2 + 0.04, 6.8, 3.6, 0.1, 0x454b49);
  }
  box(terminalGroup, tower.x, tower.height / 2, tower.z, tower.width, tower.height, tower.depth, 0xa89a80);
  box(terminalGroup, tower.x, tower.height + 0.35, tower.z, 7, 1.4, 7, 0x454b49);
  box(terminalGroup, tower.x, tower.height + 1.15, tower.z, 7.5, 0.3, 7.5, 0xece0ca);

  const terminalSign = new Mesh(new PlaneGeometry(13, 2.4), new MeshBasicMaterial({ color: 0x252520 }));
  terminalSign.position.set(terminal.x, 5.15, terminal.z + terminal.depth / 2 + 0.08);
  terminalGroup.add(terminalSign);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#252520';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#fff6e5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 64px sans-serif';
      ctx.fillText('Airport', 256, 48);
      terminalSign.material.color.setHex(0xffffff);
      terminalSign.material.map = new CanvasTexture(canvas);
      terminalSign.material.map.colorSpace = SRGBColorSpace;
    }
  }

  const district = createIndustrialDistrict(geometry);
  scene.add(district.group);
  for (const side of [BOUNDS.west, BOUNDS.east]) {
    box(scene, side, 0.45, (BOUNDS.north + BOUNDS.south) / 2, 0.7, 0.9, BOUNDS.south - BOUNDS.north, 0x9ba6aa);
  }
  for (const side of [BOUNDS.north, BOUNDS.south]) {
    box(scene, midX, 0.45, side, BOUNDS.east - BOUNDS.west, 0.9, 0.7, 0x9ba6aa);
  }

  const roadPaint = new MeshLambertMaterial({ color: 0xe9ddbd });
  const stripeCount = Math.round(centreLine.length / 8);
  const stripePoses = Array.from({ length: stripeCount }, (_, i) => pathPose(centreLine, i * centreLine.length / stripeCount))
    .filter(({ x, z }) => z < SOUTH - ROAD_HALF || Math.abs(x - ROUNDABOUT.x) > ROUNDABOUT_HALF + 2);
  const stripe = new InstancedMesh(geometry, roadPaint, stripePoses.length);
  for (const [i, { x, z, yaw }] of stripePoses.entries()) {
    stripe.setMatrixAt(i, transform.makeRotationY(-yaw)
      .scale(new Vector3(0.14, 0.01, 3.5)).setPosition(x, 0.008, z));
  }
  scene.add(stripe);

  const lampMaterials = [0xff514a, 0xffc94c, 0x55ed93].map((color) => new MeshBasicMaterial({ color }));
  const darkLamp = new MeshBasicMaterial({ color: 0x4a4e54 });
  const signalHeads = signals.map((signal) => {
    const { line, forward, yaw } = signal;
    const group = new Group();
    group.name = 'traffic-signal';
    group.rotation.y = -yaw;
    group.position.set(line.x + 6 * forward.x - forward.z * (ROAD_HALF + 0.7), 0,
      line.z + 6 * forward.z + forward.x * (ROAD_HALF + 0.7));
    scene.add(group);
    box(group, 0, 1.34, 0, 0.18, 2.68, 0.18, 0x575e66);
    box(group, 0, 3.05, 0, 0.58, 1.16, 0.36, 0x161a20);
    const lamps = [3.4, 3.05, 2.7].map((y) => {
      const lamp = new Mesh(geometry, darkLamp);
      lamp.position.set(0, y, 0.19);
      lamp.scale.set(0.37, 0.26, 0.05);
      group.add(lamp);
      return lamp;
    });
    const bar = box(scene, line.x - forward.z * ROAD_HALF / 2, 0.009,
      line.z + forward.x * ROAD_HALF / 2, ROAD_HALF - 0.25, 0.012, 0.27, 0xf4edde);
    bar.rotation.y = -yaw;
    return { signal, lamps };
  });

  function bay(zone: Box, signX: number, signZ: number) {
    box(scene, zone.x, 0.025, zone.z, zone.width, 0.03, zone.depth, 0xe7b85a);
    box(scene, zone.x, 0.04, zone.z, zone.width - 0.45, 0.03, zone.depth - 0.45, 0x4a453b);
    const vertical = zone.depth > zone.width;
    for (let i = -2; i <= 2; i++) {
      box(scene, zone.x + (vertical ? 0 : i * 2.25), 0.067,
        zone.z + (vertical ? i * 2.25 : 0), vertical ? 4 : 0.32, 0.026,
        vertical ? 0.32 : 4, 0xe7b85a);
    }
    box(scene, signX, 0.95, signZ, 0.2, 1.9, 0.2, 0x9ca3a7);
    box(scene, signX, 2.05, signZ, 0.95, 0.65, 0.95, 0xe7b85a);
    return new Vector3(signX, 2.85, signZ);
  }
  const pickupLabel = bay(PICKUP, 9.3, PICKUP.z);
  const airportLabel = bay(AIRPORT, AIRPORT.x, AIRPORT.z - 4.5);

  const hotelLabel = bay(HOTEL, EAST - 9.3, HOTEL.z);

  const passenger = new Group();
  passenger.name = 'pickup-passengers';
  scene.add(passenger);
  const people = Array.from({ length: 12 }, (_, index) => {
    const root = new Group();
    root.name = `pickup-passenger-${index + 1}`;
    passenger.add(root);
    const body = new Group();
    body.visible = false;
    root.add(body);
    const coat = [0x756d4f, 0x835d4e, 0x6a7361, 0x82745d][index % 4]!;
    box(body, 0, 0.87, 0, 0.44, 0.66, 0.3, coat);
    box(body, 0, 1.34, 0, 0.3, 0.31, 0.28, [0xd1bba1, 0xa56e52, 0x795342][index % 3]!);
    const legs = [-1, 1].map((side) => {
      const hip = new Group();
      hip.position.set(side * 0.115, 0.58, 0);
      body.add(hip);
      box(hip, 0, -0.29, 0, 0.16, 0.58, 0.17, 0x434039);
      return hip;
    });
    const parts: Mesh<BoxGeometry, MeshLambertMaterial>[] = [];
    body.traverse((part) => { if (part instanceof Mesh) parts.push(part); });
    return { root, parts, legs, art: undefined as { mixer: AnimationMixer; idle: AnimationAction; walk: AnimationAction } | undefined };
  });
  const passengerMaterial = new MeshLambertMaterial();
  const passengerInstances = new InstancedMesh(geometry, passengerMaterial, people.length * people[0]!.parts.length);
  passengerInstances.name = 'pickup-passenger-instances';
  passengerInstances.count = 0;
  scene.add(passengerInstances);

  const van = new Group();
  scene.add(van);
  camera.position.set(DRIVER_EYE.x, DRIVER_EYE.y, DRIVER_EYE.z);
  camera.rotation.set(-VIEW_PITCH, Math.PI, 0, 'YXZ');
  van.add(camera);
  mirror.resize(1280, 720);

  const cockpit = new Group();
  cockpit.name = 'driver-cockpit';
  van.add(cockpit);
  const windscreenZ = SHUTTLE.length / 2 - 0.25;
  const cockpitTrim = 0x303030;
  const dashHeight = 1.12;
  const headerHeight = 0.13;
  box(cockpit, 0, dashHeight - 0.11, windscreenZ - 0.17, SHUTTLE.width, 0.22, 0.52, cockpitTrim);
  box(cockpit, 0, SHUTTLE.height - headerHeight / 2, windscreenZ, SHUTTLE.width, headerHeight, 0.13, cockpitTrim);
  for (const side of [-1, 1]) {
    const pillarHeight = SHUTTLE.height - headerHeight - dashHeight;
    box(cockpit, side * (SHUTTLE.width / 2 - 0.04), dashHeight + pillarHeight / 2, windscreenZ,
      0.08, pillarHeight, 0.13, cockpitTrim);
  }

  const wheel = new Group();
  wheel.position.set(DRIVER_EYE.x, 1.17, windscreenZ - 0.49);
  cockpit.add(wheel);
  const rimRadius = 0.18;
  const rimSegments = 8;
  for (let i = 0; i < rimSegments; i++) {
    const angle = (i + 0.5) * 2 * Math.PI / rimSegments;
    const segment = box(wheel, Math.cos(angle) * rimRadius, Math.sin(angle) * rimRadius, 0,
      0.042, 2 * rimRadius * Math.tan(Math.PI / rimSegments), 0.046, 0x242424);
    segment.rotation.z = angle;
  }
  box(wheel, 0, 0, 0, 0.36, 0.045, 0.036, 0x242424);
  box(wheel, 0, -0.08, 0, 0.05, 0.19, 0.036, 0x242424);
  box(wheel, 0, 0, -0.024, 0.11, 0.085, 0.05, 0x505050);

  const exterior = new Group();
  exterior.name = 'shuttle-exterior';
  van.add(exterior);
  const exteriorFallback = new Group();
  let exteriorModel: Object3D | undefined;
  exterior.add(exteriorFallback);
  const paint = 0xbdb7a9;
  box(exteriorFallback, 0, 0.46, 0, SHUTTLE.width, 0.46, SHUTTLE.length, paint);
  box(exteriorFallback, 0, 1.94, 0, SHUTTLE.width, 0.2, SHUTTLE.length, paint);
  box(exteriorFallback, 0, 1.26, 1.84, SHUTTLE.width, 1.2, 0.4, 0x4d4a46);
  for (const side of [-1, 1]) {
    if (side > 0) box(exteriorFallback, 0.77, 1.25, 0.24, 0.13, 1.2, 3.62, 0x595653);
    else {
      box(exteriorFallback, -0.77, 1.25, 1.43, 0.13, 1.2, 1.21, 0x595653);
      box(exteriorFallback, -0.77, 1.25, -1.09, 0.13, 1.2, 0.98, 0x595653);
    }
    for (const z of [-1.24, 1.31]) box(exteriorFallback, side * 0.7, 0.22, z, 0.24, 0.44, 0.55, 0x292826);
  }
  const sideDoor = new Group();
  sideDoor.name = 'passenger-door';
  exteriorFallback.add(sideDoor);
  box(sideDoor, -0.77, 1.23, 0, 0.13, 1.2, 1.43, paint);
  box(sideDoor, -0.84, 1.44, 0, 0.02, 0.48, 1.16, 0x595653);
  box(sideDoor, -0.85, 1.08, 0.5, 0.03, 0.08, 0.21, 0x393632);
  box(exteriorFallback, -0.72, 0.34, 0.13, 0.35, 0.2, 1.2, 0x595653);

  const hatch = new Group();
  hatch.name = 'fallback-luggage-door';
  hatch.position.set(0, 1.8, -SHUTTLE.length / 2);
  exteriorFallback.add(hatch);
  box(hatch, 0, -0.55, 0, 1.53, 1.1, 0.07, paint);
  box(hatch, 0, -0.87, -0.045, 0.32, 0.08, 0.035, 0x3c3935);

  function makeBag(parent: Group, style: typeof bagStyles[number]) {
    const bag = new Group();
    const [width, height, depth] = style.size;
    box(bag, 0, height / 2, 0, width, height, depth, style.color);
    box(bag, 0, height + 0.035, 0, width * 0.4, 0.07, 0.1, 0x302720);
    if (style.name === 'Green backpack') box(bag, 0, height * 0.45, depth / 2, width * 0.8, height * 0.42, 0.13, 0x353e2b);
    if (style.name === 'Red upright case') {
      for (const side of [-1, 1]) box(bag, side * 0.17, 0.035, 0, 0.09, 0.08, depth + 0.03, 0x302720);
    }
    parent.add(bag);
    return bag;
  }
  const luggage = new Group();
  luggage.name = 'pickup-luggage';
  scene.add(luggage);
  const bags = bagStyles.map((style) => makeBag(luggage, style));
  const hands = new Group();
  hands.name = 'carried-luggage';
  hands.position.set(0.37, -0.66, -0.88);
  camera.add(hands);
  const heldBags = bagStyles.map((style) => {
    const bag = makeBag(hands, style);
    bag.scale.setScalar(0.64);
    return bag;
  });
  const luggageMarker = new Group();
  luggageMarker.name = 'luggage-target';
  scene.add(luggageMarker);
  box(luggageMarker, 0, 0, 0, 0.26, 0.26, 0.26, 0x282522).rotation.z = Math.PI / 4;
  box(luggageMarker, 0, 0, 0, 0.19, 0.19, 0.28, 0xffde7b).rotation.z = Math.PI / 4;

  let luggageAnimation: { mixer: AnimationMixer; open: AnimationAction; close: AnimationAction } | undefined;
  let currentDoorAction: AnimationAction | undefined;

  function trafficVehicle(color: number) {
    const group = new Group();
    box(group, 0, 0.48, 0, 1.7, 0.63, 2.37, color);
    box(group, 0, 0.99, 0.13, 1.56, 0.5, 1.25, 0x53534f);
    box(group, 0, 1.27, 0.13, 1.6, 0.12, 1.28, color);
    for (const x of [-0.67, 0.67]) {
      for (const z of [-0.79, 0.79]) box(group, x, 0.2, z, 0.39, 0.4, 0.46, 0x25282a);
      box(group, x, 0.6, 1.20, 0.21, 0.14, 0.07, 0xb65446);
    }
    return group;
  }
  const carBoxes = Array.from({ length: MAX_CARS }, (_, i) => trafficVehicle([0x9b6658, 0x797a73, 0x818388][i % 3]!));
  const cars = carBoxes.map((fallback) => {
    const root = new Group();
    root.add(fallback);
    scene.add(root);
    return { root, wheels: [] as Object3D[] };
  });

  const art = createArtScope();
  let artLoading: Promise<boolean[]> | undefined;
  function loadArt(load: LoadModel) {
    artLoading ??= Promise.all([
      art.use(load, 'shuttle-kit/minibus-blue.glb', ({ scene: model, animations }) => {
        const open = animations.find(({ name }) => name === 'luggage-open');
        const close = animations.find(({ name }) => name === 'luggage-close');
        if (!open || !close) return false;
        // Use the existing local kit and render its painted exterior in neutral greys.
        model.traverse((object) => {
          if (!(object instanceof Mesh)) return;
          for (const material of [object.material].flat()) {
            material.onBeforeCompile = (shader: { fragmentShader: string }) => {
              shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
                diffuseColor.rgb = vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));`);
            };
          }
        });
        const mixer = new AnimationMixer(model);
        luggageAnimation = { mixer, open: mixer.clipAction(open), close: mixer.clipAction(close) };
        exterior.add(model);
        exteriorModel = model;
        exteriorFallback.visible = false;
        return true;
      }),
      ...['van', 'taxi', 'sedan'].map((name, variant) =>
        art.use(load, `kenney-car-kit/${name}.glb`, ({ scene: model }) => {
          model.traverse((node) => {
            if (node instanceof Mesh) for (const material of [node.material].flat()) neutralizeBlueTexels(material);
          });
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
          const walk = animations.find((clip) => clip.name === 'walk');
          if (!idle || !walk) return false;
          model.traverse((node) => {
            if (node instanceof Mesh) for (const material of [node.material].flat()) neutralizeBlueTexels(material);
          });
          model.scale.setScalar(1.5);
          const person = people[index]!;
          person.root.add(model);
          const mixer = new AnimationMixer(model);
          person.art = { mixer, idle: mixer.clipAction(idle).play(), walk: mixer.clipAction(walk).play() };
          return true;
        })),
      ...Object.entries(roadTiles).map(([name, tiles]) =>
        art.use(load, `kenney-road-block-kit/${name}.glb`, ({ scene: model }) => {
          const [mesh] = model.children;
          if (!(mesh instanceof Mesh)) return false;
          for (const material of [mesh.material].flat()) neutralizeBlueTexels(material);
          const instances = new InstancedMesh(mesh.geometry, mesh.material, tiles.length);
          instances.name = name;
          tiles.forEach(({ x, z, yaw, length }, i) => {
            instances.setMatrixAt(i, transform.makeRotationY(yaw)
              .scale(new Vector3(TILE_SIZE, tileHeightScale, length)).setPosition(x, -asphaltHeight, z));
          });
          roadArt.add(instances);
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
      ...features.load(load, art),
    ]).then((installed) => {
      if (roadArt.children.length === Object.keys(roadTiles).length) {
        fallbackRoads.visible = false;
        roadArt.visible = true;
        features.useRoadBlockArt();
        ground.material = new MeshLambertMaterial({ color: 0x72934c });
      }
      return installed;
    });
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
      mirror.resize(width, height);
    },
    sync(state: RunState, tuning: Tuning, route: Route = currentRoute(state)) {
      const stop = state.loading;
      const walker = stop?.walker;
      const boarding = stop?.boardingTick !== undefined;
      const reduced = prefersReducedMotion();
      guide.sync(stop ? null : route);
      mirror.sync(onBoard(state), !walker && !boarding);
      const { x, z, yaw } = state.van;
      van.position.set(x, 0, z);
      van.rotation.y = Math.PI - yaw;
      wheel.rotation.z = state.van.steering * Math.PI / 2;
      cockpit.visible = !walker && !boarding;
      exterior.visible = !!walker || boarding;
      exteriorFallback.visible = !exteriorModel || boarding;
      if (exteriorModel) exteriorModel.visible = !boarding;
      const boardingSeconds = boarding ? (state.elapsedTicks - stop.boardingTick!) * FIXED_DT : 0;
      const doorOpen = boarding ? reduced ? 1 : clamp(boardingSeconds / 0.25, 0, 1) : 0;
      sideDoor.position.set(-0.13 * doorOpen, 0, 0.13 - 1.36 * doorOpen);
      if (boarding) hatch.rotation.x = 0;
      if (walker) {
        if (camera.parent !== scene) scene.add(camera);
        camera.position.set(walker.x, 1.63, walker.z);
        camera.rotation.set(-Math.PI / 16, -walker.yaw, 0, 'YXZ');
        const { point } = luggageTarget(stop, state.van);
        luggageMarker.position.set(point.x, stop.carriedBag !== null ? 1.43 : 1.05, point.z);
        luggageMarker.rotation.y = -walker.yaw;
        const opening = stop.loadedBags.length < stop.bags.length;
        const seconds = prefersReducedMotion() ? Infinity : (state.elapsedTicks - stop.doorTick) * FIXED_DT;
        hatch.rotation.x = (opening ? 1 : -1) * Math.min(1, seconds / 0.55) * 1.25 + (opening ? 0 : 1.25);
        if (luggageAnimation) {
          const action = opening ? luggageAnimation.open : luggageAnimation.close;
          if (action !== currentDoorAction) {
            currentDoorAction?.stop();
            action.reset().play().paused = true;
            currentDoorAction = action;
          }
          action.time = Math.min(seconds, action.getClip().duration);
          luggageAnimation.mixer.update(0);
        }
      } else if (boarding) {
        if (camera.parent !== scene) scene.add(camera);
        camera.position.set(x + 7.3, 3.25, z - 4.8);
        camera.lookAt(x + 1.65, 0.85, z + 0.9);
      } else if (camera.parent !== van) {
        van.add(camera);
        camera.position.set(DRIVER_EYE.x, DRIVER_EYE.y, DRIVER_EYE.z);
        camera.rotation.set(-VIEW_PITCH, Math.PI, 0, 'YXZ');
      }
      luggageMarker.visible = !!walker;
      for (const [style, bag] of bags.entries()) {
        const index = stop?.bags.indexOf(style) ?? -1;
        bag.visible = !!stop && index >= 0 && !stop.loadedBags.includes(index) && index !== stop.carriedBag;
        if (bag.visible) {
          const point = bagPosition(state.van, index);
          bag.position.set(point.x, 0, point.z);
        }
        heldBags[style]!.visible = !!walker && index === stop?.carriedBag;
      }
      features.syncCones(state.toppledCones ?? 0);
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
      for (const { signal, lamps } of signalHeads) {
        const active = ['red', 'amber', 'green'].indexOf(lightAt(signal, state.elapsedTicks));
        lamps.forEach((lamp, index) => { lamp.material = index === active ? lampMaterials[index]! : darkLamp; });
      }
      passenger.visible = state.phase === 'pickup' || !!stop;
      passengerInstances.visible = passenger.visible;
      if (passenger.visible) {
        const count = state.active?.passengers ?? 0;
        const kerb = stop ? z : PICKUP.z;
        for (const [index, person] of people.entries()) {
          const progress = stop ? boardingProgress(stop, state.elapsedTicks, index) : 0;
          const { root, legs, art } = person;
          root.visible = index < count && progress < 1;
          if (!root.visible) continue;

          const waiting = { x: 9 + (index % 3) * 0.82, z: kerb + 0.95 + Math.floor(index / 3) * 0.67 };
          const outsideDoor = { x: x + SHUTTLE.width / 2 + 0.21, z: z - 0.1 };
          const insideDoor = { x: x + 0.33, z: outsideDoor.z };
          const walking = !reduced && progress > 0;
          const entry = walking && progress > 0.77;
          const from = entry ? outsideDoor : waiting;
          const to = entry ? insideDoor : outsideDoor;
          const t = walking ? entry ? (progress - 0.77) / 0.23 : progress / 0.77 : 0;
          const gait = walking ? (progress * 5 + index * 0.4) * Math.PI * 2 : 0;
          root.position.set(from.x + (to.x - from.x) * t,
            entry ? 0.54 * t : walking ? Math.abs(Math.sin(gait)) * 0.055 : 0,
            from.z + (to.z - from.z) * t);
          root.rotation.y = Math.PI - (boarding ? headingTo(from, to) : -Math.PI / 2);
          if (art) {
            art.idle.setEffectiveWeight(walking ? 0 : 1);
            art.walk.setEffectiveWeight(walking ? 1 : 0);
            art.mixer.setTime(reduced ? 0 : state.elapsedTicks * FIXED_DT);
          }
          legs.forEach((leg, i) => { leg.rotation.x = walking ? Math.sin(gait) * (i === 0 ? 0.65 : -0.65) : 0; });
        }
        passenger.updateMatrixWorld(true);
        let partIndex = 0;
        for (const { root, parts, art } of people) {
          if (!root.visible || art) continue;
          for (const part of parts) {
            passengerInstances.setMatrixAt(partIndex, part.matrixWorld);
            passengerInstances.setColorAt(partIndex, part.material.color);
            partIndex++;
          }
        }
        passengerInstances.count = partIndex;
        if (partIndex) {
          passengerInstances.instanceMatrix.needsUpdate = true;
          passengerInstances.instanceColor!.needsUpdate = true;
          passengerInstances.computeBoundingSphere();
        }
      }
      camera.getWorldPosition(eyeWorld);
      return {
        pickup: passenger.visible && !stop ? labelPosition(pickupLabel) : null,
        airport: state.phase === 'dropoff' && state.active?.destination === 'airport' ? labelPosition(airportLabel) : null,
        hotel: state.phase === 'dropoff' && state.active?.destination === 'hotel' ? labelPosition(hotelLabel) : null,
      };
    },
    dispose() {
      mirror.dispose();
      guide.dispose();
      terminalSign.geometry.dispose();
      terminalSign.material.map?.dispose();
      terminalSign.material.dispose();
      for (const { art } of people) {
        art?.mixer.stopAllAction();
        if (art) art.mixer.uncacheRoot(art.mixer.getRoot());
      }
      district.dispose();
      features.dispose();
      pavement.dispose();
      fallbackMaterial.dispose();
      airportPavement.dispose();
      airportPavementMaterial.dispose();
      passengerInstances.dispose();
      passengerMaterial.dispose();
      for (const tile of roadArt.children) (tile as InstancedMesh).dispose();
      stripe.dispose();
      roadPaint.dispose();
      darkLamp.dispose();
      for (const material of lampMaterials) material.dispose();
      if (roadArt.visible) ground.material.dispose();
      if (luggageAnimation) {
        luggageAnimation.mixer.stopAllAction();
        luggageAnimation.mixer.uncacheRoot(luggageAnimation.mixer.getRoot());
      }
      art.dispose();
      scene.clear();
      geometry.dispose();
      for (const material of materials.values()) material.dispose();
    },
  };
}
