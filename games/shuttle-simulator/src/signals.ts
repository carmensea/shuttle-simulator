import { FIXED_DT } from '@gm/sdk/core';

import { corners, lanes, ROAD_HALF, TILE_SIZE, type Point } from './city.js';

const GREEN = Math.round(18 / FIXED_DT);
const AMBER = Math.round(2 / FIXED_DT);
const CYCLE = GREEN + AMBER + Math.round(5 / FIXED_DT);
const STOP_OFFSET = TILE_SIZE / 2 + 3;
const FRONT_OFFSET = 2;
const SIGNAL_RANGE = 65;

export type Light = 'red' | 'amber' | 'green';

export const signals = corners.flatMap((corner, index) => {
  const yaw = -Math.PI / 2 + index * Math.PI / 2;
  return ([0, 1] as const).map((lane) => {
    const heading = yaw - lane * Math.PI / 2;
    const forward = { x: Math.round(Math.sin(heading)), z: -Math.round(Math.cos(heading)) };
    const line = { x: corner.x - forward.x * STOP_OFFSET, z: corner.z - forward.z * STOP_OFFSET };
    return { line, forward, corner: index, lane, yaw: heading };
  });
});

export type Signal = typeof signals[number];

export function lightAt({ corner }: Signal, tick: number): Light {
  const phase = (tick + corner * Math.round(6 / FIXED_DT)) % CYCLE;
  return phase < GREEN ? 'green' : phase < GREEN + AMBER ? 'amber' : 'red';
}

export function signalPosition({ line, forward }: Signal, point: Point) {
  const dx = point.x - line.x;
  const dz = point.z - line.z;
  return {
    // Distance from the front of the shuttle to the stop bar on a straight approach.
    ahead: -(dx * forward.x + dz * forward.z) - FRONT_OFFSET,
    across: dx * -forward.z + dz * forward.x,
  };
}

export function lightAhead({ x, z, yaw }: Point & { yaw: number }, tick: number) {
  let closest: { distance: number; light: Light } | undefined;
  for (const signal of signals) {
    if (Math.cos(yaw - signal.yaw) < 0.7) continue;
    const { ahead, across } = signalPosition(signal, { x, z });
    if (ahead < -0.25 || ahead > SIGNAL_RANGE || across < -0.5 || across > ROAD_HALF + 0.5) continue;
    if (!closest || ahead < closest.distance) closest = { distance: ahead, light: lightAt(signal, tick) };
  }
  return closest;
}

// The curve starts at the edge of its tile. Keep traffic noses behind the stop bar.
export const trafficStops = ([0, 1] as const).map((lane) => signals.filter((signal) => signal.lane === lane).map((signal) => {
  const { entry, exit } = lanes[lane].curveDistances[signal.corner]!;
  const offset = STOP_OFFSET - TILE_SIZE / 2 + FRONT_OFFSET;
  return { signal, progress: lane === 0 ? entry - offset : exit + offset };
}));
