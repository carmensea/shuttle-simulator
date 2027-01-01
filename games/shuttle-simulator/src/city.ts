import { bridgePillars, HIGHWAY, OVERPASS, ROUNDABOUT, ROUNDABOUT_HALF, WORK_ZONE, workBarriers } from './road-layout.js';

export interface Point {
  x: number;
  z: number;
}

export interface Box extends Point {
  width: number;
  depth: number;
}

export const TILE_SIZE = 30;
export const ROAD_HALF = TILE_SIZE / 4;
export const LANE = 3.4;
export const EAST = 7 * TILE_SIZE;
export const SOUTH = 110;
export const NORTH = SOUTH - 8 * TILE_SIZE;
export const BOUNDS = { west: -14, east: EAST + 14, north: NORTH - 14, south: SOUTH + 34 };
export const START = { x: LANE, z: 90 };
export const PICKUP = { x: 5, z: 50, width: 4.8, depth: 14 };
export const airportNorthing = (offset: number) => SOUTH - 2 * LANE - offset;
export const AIRPORT = { x: 76, z: airportNorthing(42), width: 14, depth: 5 };
export const terminal = { x: 75, z: airportNorthing(56), width: 42, depth: 12, height: 7 };
export const tower = { x: 101, z: airportNorthing(57), width: 5, depth: 5, height: 12 };
export const airportRoads: readonly Box[] = [
  { x: 94, z: airportNorthing(15.25), width: 20, depth: 34.5 },
  { x: 57, z: airportNorthing(15.25), width: 20, depth: 34.5 },
  { x: 75.5, z: airportNorthing(40), width: 57, depth: 15 },
];
export const HOTEL = { x: EAST - 5, z: -38, width: 4.8, depth: 14 };
export const vanRadius = 1.46;
export const carRadius = 1.33;

export const corners: readonly Point[] = [
  { x: 0, z: SOUTH }, { x: 0, z: NORTH }, { x: EAST, z: NORTH }, { x: EAST, z: SOUTH },
];

const southTileEnds = [105, 195] as const;
const roundaboutMouths = [ROUNDABOUT.x - ROUNDABOUT_HALF, ROUNDABOUT.x + ROUNDABOUT_HALF] as const;
const roundaboutApproachSpans = [[southTileEnds[0], roundaboutMouths[0]], [roundaboutMouths[1], southTileEnds[1]]] as const;

export const roadTiles = {
  'grass-road': [
    ...[0, EAST].flatMap((x) => Array.from({ length: 7 }, (_, i) =>
      ({ x, z: NORTH + (i + 1) * TILE_SIZE, yaw: 0 }))),
    ...[NORTH, SOUTH].flatMap((z) => Array.from({ length: 6 }, (_, i) =>
      ({ x: (i + 1) * TILE_SIZE, z, yaw: Math.PI / 2 }))),
  ].filter(({ x, z }) => !(z === NORTH && x > HIGHWAY.from && x < HIGHWAY.to) &&
    !(z === SOUTH && x >= 120 && x <= 180)).map((tile) => ({ ...tile, length: TILE_SIZE })).concat(
    roundaboutApproachSpans.map(([from, to]) => ({ x: (from + to) / 2, z: SOUTH, yaw: Math.PI / 2, length: to - from })),
  ),
  // This kit's unrotated corner opens towards +X and +Z.
  'grass-road-corner': corners.map((point, i) => ({ ...point, yaw: (1 - i) * Math.PI / 2, length: TILE_SIZE })),
};

const horizontalRoad = (from: number, to: number, z: number, depth = ROAD_HALF * 2) =>
  ({ x: (from + to) / 2, z, width: to - from, depth });
export const highwayRoad = horizontalRoad(HIGHWAY.from, HIGHWAY.to, NORTH, HIGHWAY.width);
export const roundaboutJoins = roundaboutApproachSpans.map(([from, to]) => horizontalRoad(from, to, SOUTH));
export const roads: Box[] = [
  ...[0, EAST].map((x) => ({ x, z: (NORTH + SOUTH) / 2, width: ROAD_HALF * 2, depth: SOUTH - NORTH - ROAD_HALF * 2 })),
  horizontalRoad(-ROAD_HALF, HIGHWAY.from, NORTH),
  horizontalRoad(HIGHWAY.to, EAST + ROAD_HALF, NORTH),
  horizontalRoad(-ROAD_HALF, southTileEnds[0], SOUTH),
  horizontalRoad(southTileEnds[1], EAST + ROAD_HALF, SOUTH),
];
export const roundaboutAprons: Box[] = [-1, 1].map((direction) => ({
  x: ROUNDABOUT.x, z: SOUTH + direction * (ROUNDABOUT_HALF + 1.5), width: 15, depth: 3,
}));
export const roadViews = {
  highway: { x: 40, z: NORTH + LANE, yaw: Math.PI / 2 },
  roundabout: { x: 187, z: SOUTH - LANE, yaw: -Math.PI / 2 },
  overpass: { x: LANE, z: OVERPASS.z + 28, yaw: 0 },
  construction: { x: LANE, z: WORK_ZONE.sign + 12, yaw: 0 },
};

const buildingGrid = Array.from({ length: 42 }, (_, i) => {
  const column = i % 6;
  const row = Math.floor(i / 6);
  if (row === 6 && (column === 3 || column === 4)) return null;
  if (row >= 4 && (column === 1 || column === 2)) return null;
  return {
    x: column === 0 ? 28 : 26 + column * 32,
    z: -101 + row * 31,
    width: column === 0 ? 26 : 30,
    depth: 29,
    height: 6 + ((column * 3 + row * 5) % 8) * 1.5,
    hangar: row >= 5 && column === 3,
    face: column < 3 ? -1 : 1,
  };
});

export const buildings = buildingGrid.filter((block) => block !== null);
export const loadingDockOffsets = [-8, 0, 8];
export const loadingDocks: Box[] = buildings.filter(({ hangar }) => !hangar).flatMap(({ x, z, width, face }) =>
  loadingDockOffsets.map((offset) => ({ x: x + face * (width / 2 + 0.46), z: z + offset, width: 0.92, depth: 4.25 })));

export const containers = [
  { x: 12, z: -44, width: 2.45, depth: 6, levels: 2 },
  { x: 12, z: 17, width: 2.45, depth: 6, levels: 1 },
  { x: 76, z: 93, width: 6, depth: 2.45, levels: 2 },
  { x: 75, z: 98, width: 6, depth: 2.45, levels: 1 },
];
export const parkedTrucks: Box[] = [
  { x: 12, z: -67, width: 2.5, depth: 9.5 },
  { x: 198, z: 14, width: 2.5, depth: 9.5 },
  { x: 76, z: 83, width: 2.5, depth: 9.5 },
];
export const fuelTanks = [
  { x: 72, z: 74, radius: 2.1, height: 3.7 },
  { x: 78, z: 74, radius: 2.4, height: 4.5 },
];
export const airfieldFences: Box[] = [
  { x: 74, z: 36, width: 64, depth: 0.14 },
  { x: 47, z: 51, width: 10, depth: 0.14 },
];
export const parkedPlanes: readonly Point[] = [{ x: 47, z: 42 }, { x: 81, z: 23 }];
export const planeParts = [
  { x: 0, z: 0, width: 1.55, depth: 11 },
  { x: 0, z: 0.45, width: 12, depth: 1.95 },
  { x: 0, z: 4.3, width: 4.2, depth: 1.1 },
];
const serviceObstacles = [
  ...containers, ...parkedTrucks, ...airfieldFences,
  ...parkedPlanes.flatMap((plane) => planeParts.map((part) => ({ ...part, x: plane.x + part.x, z: plane.z + part.z }))),
];
const solidObstacles = [terminal, tower, ...serviceObstacles, ...loadingDocks, ...bridgePillars, ...workBarriers];

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

export function inZone(point: Point, zone: Box): boolean {
  return Math.abs(point.x - zone.x) <= zone.width / 2 && Math.abs(point.z - zone.z) <= zone.depth / 2;
}

export function hitsCity({ x, z }: Point, radius = vanRadius): boolean {
  if (
    x < BOUNDS.west + radius || x > BOUNDS.east - radius ||
    z < BOUNDS.north + radius || z > BOUNDS.south - radius
  ) return true;

  // The buildings form a regular grid. Only the closest box can touch the van.
  const column = clamp(Math.round((x - 26) / 32), 0, 5);
  const row = clamp(Math.round((z + 101) / 31), 0, 6);
  const box = buildingGrid[row * 6 + column];
  const overlaps = (obstacle: Box) => {
    const dx = Math.max(0, Math.abs(x - obstacle.x) - obstacle.width / 2);
    const dz = Math.max(0, Math.abs(z - obstacle.z) - obstacle.depth / 2);
    return dx * dx + dz * dz < radius * radius;
  };
  return (x - ROUNDABOUT.x) ** 2 + (z - SOUTH) ** 2 < (ROUNDABOUT.centreRadius + radius) ** 2 ||
    !!(box && overlaps(box)) || solidObstacles.some(overlaps) ||
    fuelTanks.some((tank) => (x - tank.x) ** 2 + (z - tank.z) ** 2 < (tank.radius + radius) ** 2);
}

export function onRoad(point: Point) {
  const dx = Math.abs(point.x - ROUNDABOUT.x);
  const dz = Math.abs(point.z - SOUTH);
  const roundabout = dx <= ROUNDABOUT_HALF && dz <= ROUNDABOUT_HALF &&
    (Math.hypot(dx, dz) <= ROUNDABOUT.scale * 0.76 || Math.min(dx, dz) <= ROAD_HALF);
  return !hitsCity(point) && (roundabout ||
    [...roads, highwayRoad, ...roundaboutJoins, ...roundaboutAprons, ...airportRoads].some((road) => inZone(point, road)));
}

interface LaneSegment {
  from: Point;
  to: Point;
  fromDistance: number;
  length: number;
  yaw: number;
}

function circlePoint(angle: number): Point {
  return { x: ROUNDABOUT.x + Math.cos(angle) * ROUNDABOUT.radius, z: SOUTH + Math.sin(angle) * ROUNDABOUT.radius };
}

function cubic(a: Point, b: Point, c: Point, d: Point) {
  return Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    const u = 1 - t;
    return {
      x: u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * d.x,
      z: u ** 3 * a.z + 3 * u * u * t * b.z + 3 * u * t * t * c.z + t ** 3 * d.z,
    };
  });
}

function westboundRoundabout() {
  const enter = circlePoint(-Math.PI / 3);
  const exit = circlePoint(-2 * Math.PI / 3);
  const mouth = ROUNDABOUT.x + ROUNDABOUT_HALF;
  const z = SOUTH - LANE;
  return [
    ...cubic({ x: mouth, z }, { x: mouth - 11, z }, { x: enter.x + 5.2, z: enter.z + 3 }, enter),
    ...Array.from({ length: 8 }, (_, i) => circlePoint(-Math.PI / 3 - (i + 1) * Math.PI / 24)),
    ...cubic(exit, { x: exit.x - 5.2, z: exit.z + 3 }, { x: 2 * ROUNDABOUT.x - mouth + 11, z },
      { x: 2 * ROUNDABOUT.x - mouth, z }).slice(1),
  ];
}

export const roundaboutPaths = [
  westboundRoundabout(),
  westboundRoundabout().map(({ x, z }) => ({ x: 2 * ROUNDABOUT.x - x, z: 2 * SOUTH - z })),
] as const;

function makeLane(inset: number, includeRoundabout = true) {
  const curveSteps = 12;
  const radius = TILE_SIZE / 2 - inset;
  const points = corners.flatMap((corner, index) => {
    // Both lanes follow the concentric quarter-circles in the corner tile.
    const x = corner.x + (corner.x === 0 ? 1 : -1) * TILE_SIZE / 2;
    const z = corner.z + (corner.z === NORTH ? 1 : -1) * TILE_SIZE / 2;
    return Array.from({ length: curveSteps + 1 }, (_, step) => {
      const angle = (-index - step / curveSteps) * Math.PI / 2;
      return { x: x + Math.sin(angle) * radius, z: z + Math.cos(angle) * radius };
    });
  });
  const curveStarts = corners.map((_, i) => points[i * (curveSteps + 1)]!);
  if (inset && includeRoundabout) points.push(...(inset > 0 ? roundaboutPaths[0] : [...roundaboutPaths[1]].reverse()));
  let length = 0;
  const segments = points.map((from, i): LaneSegment => {
    const to = points[(i + 1) % points.length]!;
    const segment = {
      from, to, fromDistance: length, length: distance(from, to),
      yaw: Math.atan2(to.x - from.x, from.z - to.z),
    };
    length += segment.length;
    return segment;
  });
  const curveDistances = corners.map((_, i) => {
    const first = points.indexOf(curveStarts[i]!);
    return { entry: segments[first]!.fromDistance, exit: segments[first + curveSteps]!.fromDistance };
  });
  return { segments, length, curveDistances };
}

export const centreLine = makeLane(0);
export const lanes = [makeLane(LANE), makeLane(-LANE)] as const;
export type Lane = 0 | 1;
const oldLanes = [makeLane(LANE, false), makeLane(-LANE, false)] as const;

export const roundaboutSpans = lanes.map((lane, index) => {
  const path = roundaboutPaths[index]!;
  const start = lane.segments.find(({ from }) => from === path[index === 0 ? 0 : path.length - 1])!.fromDistance;
  const end = lane.segments.find(({ from }) => from === path[index === 0 ? path.length - 1 : 0])!.fromDistance;
  return { start, end, entry: path[0]!, merge: path[8]! };
});

export function migrateTrafficProgress(lane: Lane, progress: number) {
  const old = oldLanes[lane];
  const wrapped = ((progress % old.length) + old.length) % old.length;
  const { start, end } = roundaboutSpans[lane]!;
  const oldEnd = start + 2 * ROUNDABOUT_HALF;
  if (wrapped <= start) return wrapped;
  if (wrapped >= oldEnd) return wrapped + end - oldEnd;
  return start + (wrapped - start) * (end - start) / (oldEnd - start);
}

export function lanePose(lane: Lane, progress: number): Point & { yaw: number } {
  const pose = pathPose(lanes[lane], progress);
  return { ...pose, yaw: pose.yaw + (lane === 1 ? Math.PI : 0) };
}

export function pathPose({ segments, length }: ReturnType<typeof makeLane>, progress: number) {
  const wrapped = ((progress % length) + length) % length;
  let first = 0;
  let last = segments.length - 1;
  while (first < last) {
    const middle = Math.floor((first + last + 1) / 2);
    if (segments[middle]!.fromDistance <= wrapped) first = middle;
    else last = middle - 1;
  }
  const segment = segments[first]!;
  const t = (wrapped - segment.fromDistance) / segment.length;
  return {
    x: segment.from.x + (segment.to.x - segment.from.x) * t,
    z: segment.from.z + (segment.to.z - segment.from.z) * t,
    yaw: segment.yaw,
  };
}
