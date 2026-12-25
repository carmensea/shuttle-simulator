export interface Point {
  x: number;
  z: number;
}

export interface Box extends Point {
  width: number;
  depth: number;
}

export const ROAD_HALF = 8.5;
export const LANE = 3.4;
export const EAST = 210;
export const NORTH = -140;
export const SOUTH = 110;
export const BOUNDS = { west: -14, east: EAST + 14, north: NORTH - 14, south: SOUTH + 14 };
export const START = { x: LANE, z: 90 };
export const PICKUP = { x: 5, z: 50, width: 6, depth: 14 };
export const AIRPORT = { x: 27, z: SOUTH - 5, width: 14, depth: 6 };
export const HOTEL = { x: EAST - 5, z: -38, width: 6, depth: 14 };
export const vanRadius = 1.46;
export const carRadius = 1.33;

export const corners: readonly Point[] = [
  { x: 0, z: SOUTH }, { x: 0, z: NORTH }, { x: EAST, z: NORTH }, { x: EAST, z: SOUTH },
];

export const roads: Box[] = [
  ...[0, EAST].map((x) => ({ x, z: (NORTH + SOUTH) / 2, width: ROAD_HALF * 2, depth: SOUTH - NORTH })),
  ...[NORTH, SOUTH].map((z) => ({ x: EAST / 2, z, width: EAST + ROAD_HALF * 2, depth: ROAD_HALF * 2 })),
];

export const buildings = Array.from({ length: 42 }, (_, i) => {
  const column = i % 6;
  const row = Math.floor(i / 6);
  return {
    x: 26 + column * 32,
    z: -114 + row * 33,
    width: 30,
    depth: 31,
    height: 6 + ((column * 3 + row * 5) % 8) * 1.5,
  };
});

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
  const row = clamp(Math.round((z + 114) / 33), 0, 6);
  const box = buildings[row * 6 + column]!;
  const dx = Math.max(0, Math.abs(x - box.x) - box.width / 2);
  const dz = Math.max(0, Math.abs(z - box.z) - box.depth / 2);
  return dx * dx + dz * dz < radius * radius;
}

interface LaneSegment {
  from: Point;
  to: Point;
  fromDistance: number;
  length: number;
  yaw: number;
}

function makeLane(inset: number) {
  const points: Point[] = [];
  const laneCorners: Point[] = [
    { x: inset, z: SOUTH - inset }, { x: inset, z: NORTH + inset },
    { x: EAST - inset, z: NORTH + inset }, { x: EAST - inset, z: SOUTH - inset },
  ];
  for (const [i, corner] of laneCorners.entries()) {
    const prev = laneCorners[(i + 3) % 4]!;
    const next = laneCorners[(i + 1) % 4]!;
    const trim = 6;
    const entry = {
      x: corner.x + Math.sign(prev.x - corner.x) * trim,
      z: corner.z + Math.sign(prev.z - corner.z) * trim,
    };
    const exit = {
      x: corner.x + Math.sign(next.x - corner.x) * trim,
      z: corner.z + Math.sign(next.z - corner.z) * trim,
    };
    for (let step = 0; step <= 6; step++) {
      const t = step / 6;
      const u = 1 - t;
      points.push({
        x: u * u * entry.x + 2 * u * t * corner.x + t * t * exit.x,
        z: u * u * entry.z + 2 * u * t * corner.z + t * t * exit.z,
      });
    }
  }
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
  return { segments, length };
}

export const lanes = [makeLane(LANE), makeLane(-LANE)] as const;
export type Lane = 0 | 1;

export function lanePose(lane: Lane, progress: number): Point & { yaw: number } {
  const { segments, length } = lanes[lane];
  const wrapped = ((progress % length) + length) % length;
  const segment = segments.find(({ fromDistance, length }) => wrapped < fromDistance + length) ?? segments[0]!;
  const t = (wrapped - segment.fromDistance) / segment.length;
  return {
    x: segment.from.x + (segment.to.x - segment.from.x) * t,
    z: segment.from.z + (segment.to.z - segment.from.z) * t,
    yaw: segment.yaw + (lane === 1 ? Math.PI : 0),
  };
}
