import { AIRPORT, EAST, HOTEL, LANE, PICKUP, SOUTH, airportNorthing, clamp, distance, inZone, lanes, roundaboutPaths, type Point } from './city.js';
import type { RunState } from './sim.js';

type Stop = 'pickup' | 'hotel' | 'airport';
export const stopLocations = { pickup: PICKUP, hotel: HOTEL, airport: AIRPORT };
export const stopNames = { pickup: 'Pick-up', hotel: 'Hotel', airport: 'Airport' };

const loop = lanes[0];
const junctions = {
  pickup: { x: LANE, z: PICKUP.z },
  hotel: { x: EAST - LANE, z: HOTEL.z },
  roundaboutIn: roundaboutPaths[0][0]!,
  roundaboutOut: roundaboutPaths[0].at(-1)!,
  entrance: { x: 110, z: SOUTH - LANE },
  exit: { x: 42, z: SOUTH - LANE },
  airport: AIRPORT,
};
type Junction = keyof typeof junctions;

function projection(point: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const t = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return { t, point: { x: a.x + dx * t, z: a.z + dz * t } };
}

function loopSection(from: Junction, to: Junction): Point[] {
  const along = (name: Junction) => {
    const point = junctions[name];
    const segment = loop.segments.find(({ from, to }) => distance(projection(point, from, to).point, point) < 0.001)!;
    return segment.fromDistance + distance(segment.from, point);
  };
  const start = along(from);
  const end = (along(to) - start + loop.length) % loop.length;
  const offsets = loop.segments.map((segment) => ({
    point: segment.from, offset: (segment.fromDistance - start + loop.length) % loop.length,
  }));
  return [junctions[from], ...offsets.filter(({ offset }) => offset > 0.001 && offset < end - 0.001)
    .sort((a, b) => a.offset - b.offset).map(({ point }) => point), junctions[to]];
}

interface Edge {
  from: Junction;
  to: Junction;
  points: readonly Point[];
  maneuver?: { arrow: string; action: string };
}

export const roadGraph: readonly Edge[] = [
  { from: 'pickup', to: 'hotel', points: loopSection('pickup', 'hotel') },
  { from: 'hotel', to: 'roundaboutIn', points: loopSection('hotel', 'roundaboutIn') },
  {
    from: 'roundaboutIn', to: 'roundaboutOut', points: roundaboutPaths[0],
    maneuver: { arrow: '↶', action: 'At the roundabout, take the second exit' },
  },
  { from: 'roundaboutOut', to: 'entrance', points: loopSection('roundaboutOut', 'entrance') },
  { from: 'entrance', to: 'exit', points: loopSection('entrance', 'exit') },
  { from: 'exit', to: 'pickup', points: loopSection('exit', 'pickup') },
  { from: 'entrance', to: 'airport', points: [
    junctions.entrance, { x: 102, z: airportNorthing(-1) }, { x: 97, z: airportNorthing(4) },
    { x: 94, z: airportNorthing(11) }, { x: 94, z: airportNorthing(32) }, { x: 91, z: airportNorthing(39) },
    { x: 85, z: AIRPORT.z }, AIRPORT,
  ] },
  { from: 'airport', to: 'exit', points: [
    AIRPORT, { x: 66, z: AIRPORT.z }, { x: 60, z: airportNorthing(39) }, { x: 57, z: airportNorthing(32) },
    { x: 57, z: airportNorthing(6) }, { x: 54, z: airportNorthing(0) }, { x: 50, z: airportNorthing(-2.5) }, junctions.exit,
  ] },
];

const edges = roadGraph.map((edge) => {
  const segments = edge.points.slice(1).map((to, i) => {
    const from = edge.points[i]!;
    return { from, to, length: distance(from, to), yaw: Math.atan2(to.x - from.x, from.z - to.z) };
  });
  return { ...edge, segments, length: segments.reduce((sum, part) => sum + part.length, 0) };
});

function shortestPaths(destination: Stop) {
  const remaining = new Set(Object.keys(junctions) as Junction[]);
  const costs = new Map<Junction, number>([[destination, 0]]);
  const onward = new Map<Junction, typeof edges[number]>();
  while (remaining.size) {
    const nearest = [...remaining].sort((a, b) => (costs.get(a) ?? Infinity) - (costs.get(b) ?? Infinity))[0]!;
    remaining.delete(nearest);
    const cost = costs.get(nearest);
    if (cost === undefined) break;
    for (const edge of edges) {
      if (edge.to !== nearest || cost + edge.length >= (costs.get(edge.from) ?? Infinity)) continue;
      costs.set(edge.from, cost + edge.length);
      onward.set(edge.from, edge);
    }
  }
  return onward;
}

const maneuvers = new Map(roadGraph.flatMap(({ points, maneuver }) => {
  if (!maneuver) return [];
  const turnAt = points.at(-1)!;
  return points.slice(0, -1).map((point) => [point, { ...maneuver, turnAt }] as const);
}));

const paths = { pickup: shortestPaths('pickup'), hotel: shortestPaths('hotel'), airport: shortestPaths('airport') };

export function currentRoute({ van, phase, active }: RunState) {
  if (!active || (phase !== 'pickup' && phase !== 'loading' && phase !== 'dropoff')) return null;
  const destination: Stop = phase === 'pickup' ? 'pickup' : active.destination;
  if (inZone(van, stopLocations[destination])) return { destination, points: [junctions[destination]], inBay: true };

  // Snap to the nearest directed road. Heading breaks ties where the access road joins the loop.
  let best: { edge: typeof edges[number]; index: number; point: Point; score: number } | undefined;
  for (const edge of edges) {
    for (const [index, segment] of edge.segments.entries()) {
      const { point } = projection(van, segment.from, segment.to);
      const score = distance(van, point) + (1 - Math.cos(van.yaw - segment.yaw)) * 2;
      if (!best || score < best.score) best = { edge, index, point, score };
    }
  }
  const { edge, index, point } = best!;
  const points = [point, ...edge.points.slice(index + 1)];
  let node = edge.to;
  while (node !== destination) {
    const next = paths[destination].get(node);
    if (!next) break;
    points.push(...next.points.slice(1));
    node = next.to;
  }
  return { destination, points, inBay: false };
}

export type Route = ReturnType<typeof currentRoute>;

function segmentYaw(a: Point, b: Point) {
  return Math.atan2(b.x - a.x, a.z - b.z);
}

function yawDelta(from: number, to: number) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

export function routeInstruction(route: Route): { arrow: string; action: string; distance: string; turnAt?: Point } {
  if (!route) return { arrow: '↑', action: 'No active route', distance: '' };
  if (route.inBay) return { arrow: '◆', action: 'Hold Brake to stop', distance: '' };

  let metres = 0;
  let initialYaw: number | undefined;
  let bendStart: number | undefined;
  const rounded = (value: number) => Math.max(5, Math.round(value / 5) * 5);
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1]!;
    const b = route.points[i]!;
    const length = distance(a, b);
    if (length < 0.001) continue;
    const yaw = segmentYaw(a, b);
    initialYaw ??= yaw;
    const maneuver = maneuvers.get(b);
    if (maneuver) return { ...maneuver, distance: metres < 5 ? 'now' : `in ${rounded(metres)} m` };
    const turn = yawDelta(initialYaw, yaw);
    if (Math.abs(turn) > Math.PI / 30) bendStart ??= metres;
    if (Math.abs(turn) >= Math.PI / 6) {
      const right = turn > 0;
      // Identify a bend by its last turning segment so each successive right or left
      // turn can be announced even as the route's first point moves along the road.
      let end = b;
      let previousYaw = yaw;
      for (const next of route.points.slice(i + 1)) {
        const nextYaw = segmentYaw(end, next);
        if (yawDelta(previousYaw, nextYaw) * Math.sign(turn) < 0.02) break;
        previousYaw = nextYaw;
        end = next;
      }
      return {
        arrow: right ? '↱' : '↰',
        action: right ? 'Turn right' : 'Turn left',
        distance: bendStart! < 5 ? 'now' : `in ${rounded(bendStart!)} m`,
        turnAt: end,
      };
    }
    metres += length;
  }
  return { arrow: '↑', action: 'Continue straight', distance: `for ${rounded(metres)} m` };
}
