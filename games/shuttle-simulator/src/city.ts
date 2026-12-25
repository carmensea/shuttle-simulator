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
export const BOUNDS = { west: -14, east: EAST + 14, north: NORTH - 14, south: SOUTH + 14 };
export const START = { x: LANE, z: 90 };
export const PICKUP = { x: 5, z: 50, width: 4.8, depth: 14 };
export const airportNorthing = (offset: number) => SOUTH - 2 * LANE - offset;
export const AIRPORT = { x: 76, z: airportNorthing(42), width: 14, depth: 5 };
export const terminal = { x: 75, z: airportNorthing(56), width: 42, depth: 12, height: 7 };
export const tower = { x: 101, z: airportNorthing(57), width: 5, depth: 5, height: 12 };
export const airportRoads: readonly Box[] = [
  { x: 94, z: airportNorthing(21), width: 20, depth: 46 },
  { x: 57, z: airportNorthing(21), width: 20, depth: 46 },
  { x: 75.5, z: airportNorthing(40), width: 57, depth: 15 },
];
export const HOTEL = { x: EAST - 5, z: -38, width: 4.8, depth: 14 };
export const vanRadius = 1.46;
export const carRadius = 1.33;

export const corners: readonly Point[] = [
  { x: 0, z: SOUTH }, { x: 0, z: NORTH }, { x: EAST, z: NORTH }, { x: EAST, z: SOUTH },
];

export const roadTiles = {
  'grass-road': [
    ...[0, EAST].flatMap((x) => Array.from({ length: 7 }, (_, i) =>
      ({ x, z: NORTH + (i + 1) * TILE_SIZE, yaw: 0 }))),
    ...[NORTH, SOUTH].flatMap((z) => Array.from({ length: 6 }, (_, i) =>
      ({ x: (i + 1) * TILE_SIZE, z, yaw: Math.PI / 2 }))),
  ],
  // This kit's unrotated corner opens towards +X and +Z.
  'grass-road-corner': corners.map((point, i) => ({ ...point, yaw: (1 - i) * Math.PI / 2 })),
};

export const roads: Box[] = [
  ...[0, EAST].map((x) => ({ x, z: (NORTH + SOUTH) / 2, width: ROAD_HALF * 2, depth: SOUTH - NORTH })),
  ...[NORTH, SOUTH].map((z) => ({ x: EAST / 2, z, width: EAST + ROAD_HALF * 2, depth: ROAD_HALF * 2 })),
];

const buildingGrid = Array.from({ length: 42 }, (_, i) => {
  const column = i % 6;
  const row = Math.floor(i / 6);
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
const solidObstacles = [terminal, tower, ...serviceObstacles, ...loadingDocks];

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
  return !!(box && overlaps(box)) || solidObstacles.some(overlaps) ||
    fuelTanks.some((tank) => (x - tank.x) ** 2 + (z - tank.z) ** 2 < (tank.radius + radius) ** 2);
}

interface LaneSegment {
  from: Point;
  to: Point;
  fromDistance: number;
  length: number;
  yaw: number;
}

function makeLane(inset: number) {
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
    const first = i * (curveSteps + 1);
    return { entry: segments[first]!.fromDistance, exit: segments[first + curveSteps]!.fromDistance };
  });
  return { segments, length, curveDistances };
}

export const centreLine = makeLane(0);
export const lanes = [makeLane(LANE), makeLane(-LANE)] as const;
export type Lane = 0 | 1;

export function lanePose(lane: Lane, progress: number): Point & { yaw: number } {
  const pose = pathPose(lanes[lane], progress);
  return { ...pose, yaw: pose.yaw + (lane === 1 ? Math.PI : 0) };
}

export function pathPose({ segments, length }: ReturnType<typeof makeLane>, progress: number) {
  const wrapped = ((progress % length) + length) % length;
  const segment = segments.find(({ fromDistance, length }) => wrapped < fromDistance + length) ?? segments[0]!;
  const t = (wrapped - segment.fromDistance) / segment.length;
  return {
    x: segment.from.x + (segment.to.x - segment.from.x) * t,
    z: segment.from.z + (segment.to.z - segment.from.z) * t,
    yaw: segment.yaw,
  };
}
