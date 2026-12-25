import { FIXED_DT, SeededRng } from '@gm/sdk/core';

import {
  AIRPORT, EAST, LANE, NORTH, PICKUP, SOUTH, START, carRadius, clamp, distance, hitsCity, inZone,
  lanePose, lanes, vanRadius, type Lane, type Point,
} from './city.js';
import type { Tuning } from './tuning.js';

const STOP_SPEED = 0.45;
export const MAX_CARS = 14;

export interface DriveInput {
  steer: number;
  up: boolean;
  down: boolean;
  gas: boolean;
  brake: boolean;
}

export interface Van extends Point {
  yaw: number;
  speed: number;
  steering: number;
}

interface TrafficCar {
  lane: Lane;
  progress: number;
  pace: number;
}

export interface RunState {
  seed: number;
  phase: 'ready' | 'pickup' | 'airport' | 'complete';
  elapsedTicks: number;
  bestTicks: number | null;
  crashes: number;
  lastCrashTick: number | null;
  crashContact: boolean;
  van: Van;
  traffic: TrafficCar[];
  leg: number;
}

export function createRun(seed: number, bestTicks: number | null = null): RunState {
  const rng = new SeededRng(seed);
  const traffic = Array.from({ length: MAX_CARS }, (_, i): TrafficCar => {
    const lane = (i % 2) as Lane;
    // Even at maximum density, initial cars on a lane start well apart.
    const slot = [2, 5, 0, 3, 6, 1, 4][Math.floor(i / 2)]!;
    return {
      lane,
      progress: ((slot + 0.2 + rng.next() * 0.3) / 7) * lanes[lane].length,
      pace: rng.next() * 2 - 1,
    };
  });
  return {
    seed, phase: 'ready', elapsedTicks: 0, bestTicks, crashes: 0, lastCrashTick: null, crashContact: false,
    van: { ...START, yaw: 0, speed: 0, steering: 0 }, traffic, leg: 0,
  };
}

export function trafficPoses(state: RunState, tuning: Tuning) {
  return state.traffic.slice(0, tuning['traffic.count']).map(({ lane, progress }) => lanePose(lane, progress));
}

const approach = (value: number, target: number, amount: number) =>
  value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);

function changeSpeed(van: Van, { up, down, gas, brake }: DriveInput, tuning: Tuning): number {
  const { speed } = van;
  const acceleration = tuning['van.acceleration'];
  const braking = tuning['van.braking'];
  const coasting = tuning['van.coasting'] * FIXED_DT;

  if (brake) return approach(speed, 0, braking * FIXED_DT);
  if (down) {
    const reverseTime = FIXED_DT - Math.max(0, speed) / braking;
    if (reverseTime <= 0) return Math.max(0, speed - braking * FIXED_DT);
    return approach(Math.min(0, speed), -tuning['van.reversespeed'], acceleration * reverseTime);
  }
  if (!up && !gas) return approach(speed, 0, coasting);
  const target = tuning['van.topspeed'] * (gas ? 1 : tuning['van.cruisefraction']);
  if (speed > target) return approach(speed, target, coasting);
  const push = acceleration * (gas ? 1 : 0.7);
  const forwardTime = FIXED_DT - Math.max(0, -speed) / braking;
  if (forwardTime <= 0) return Math.min(0, speed + braking * FIXED_DT);
  return approach(Math.max(0, speed), target, push * forwardTime);
}

function drive(state: RunState, input: DriveInput, tuning: Tuning): void {
  const van = state.van;
  van.speed = changeSpeed(van, input, tuning);
  van.steering = approach(van.steering, clamp(input.steer, -1, 1), 7 * FIXED_DT);
  const speed = Math.abs(van.speed);
  const speedFraction = clamp(speed / tuning['van.topspeed'], 0, 1);
  const grip = Math.min(1, speed / 4) * (1 - speedFraction * (1 - tuning['van.highspeedsteering']));
  const yaw = van.yaw + van.steering * tuning['van.steering'] * grip * Math.sign(van.speed) * FIXED_DT;
  const travel = van.speed * FIXED_DT;
  const next = { x: van.x + Math.sin(yaw) * travel, z: van.z - Math.cos(yaw) * travel };
  const cars = trafficPoses(state, tuning);
  const clearance = carRadius + vanRadius;
  const trafficHit = cars.some((car) => {
    const gap = distance(next, car);
    // Moving traffic can enter our footprint. Allow the driver to move out of contact.
    return gap < clearance && gap <= distance(van, car);
  });
  const cityHit = hitsCity(next);
  if (cityHit || trafficHit) {
    if (!state.crashContact) {
      state.crashes++;
      state.lastCrashTick = state.elapsedTicks;
    }
    state.crashContact = true;
    van.speed = cityHit ? 0 : van.speed * tuning['van.crashspeed'];
    return;
  }
  Object.assign(van, next, { yaw });
  if (!hitsCity(van, vanRadius + 0.35) && cars.every((car) => distance(van, car) > clearance + 0.35)) {
    state.crashContact = false;
  }
}

export function stepRun(state: RunState, input: DriveInput, tuning: Tuning): void {
  if (state.phase === 'complete' || (state.phase === 'ready' && (input.brake || (!input.up && !input.down && !input.gas)))) return;
  if (state.phase === 'ready') state.phase = 'pickup';
  state.elapsedTicks++;
  for (const car of state.traffic) {
    const metres = tuning['traffic.speed'] * (1 + car.pace * tuning['traffic.variation']) * FIXED_DT;
    car.progress += car.lane === 0 ? metres : -metres;
  }
  drive(state, input, tuning);

  const { van } = state;
  const stopped = Math.abs(van.speed) <= STOP_SPEED;
  if (state.phase === 'pickup' && stopped && inZone(van, PICKUP)) {
    van.speed = 0;
    state.phase = 'airport';
  } else if (state.phase === 'airport') {
    if (stopped && inZone(van, AIRPORT)) {
      van.speed = 0;
      state.phase = 'complete';
      state.bestTicks = Math.min(state.bestTicks ?? state.elapsedTicks, state.elapsedTicks);
    }
    if (state.leg === 0 && van.z < NORTH + 14 && van.x > 12) state.leg++;
    if (state.leg === 1 && van.x > EAST - 14 && van.z > NORTH + 12) state.leg++;
    if (state.leg === 2 && van.z > SOUTH - 14 && van.x < EAST - 12) state.leg++;
  }
}

export function routeHint(state: RunState): string {
  if (state.phase === 'ready') return 'Start driving, then stop in the marked pick-up bay.';
  if (state.phase === 'complete') return 'Passenger dropped off. Restart to drive again.';
  const { van } = state;
  if (inZone(van, state.phase === 'pickup' ? PICKUP : AIRPORT)) {
    return 'In bay. Hold Brake to stop.';
  }
  if (state.phase === 'pickup') {
    return van.z < PICKUP.z - PICKUP.depth / 2
      ? 'Pick-up bay behind you. Hold Down to back up.'
      : `Pick-up bay · ${Math.round(distance(van, PICKUP))} m`;
  }
  const turn = [
    { x: LANE, z: NORTH + LANE },
    { x: EAST - LANE, z: NORTH + LANE },
    { x: EAST - LANE, z: SOUTH - LANE },
  ][state.leg];
  if (!turn && van.x < AIRPORT.x - AIRPORT.width / 2) {
    return 'Airport bay behind you. Hold Down to back up.';
  }
  return turn
    ? `Turn right at the corner · ${Math.round(distance(van, turn))} m`
    : `Airport bay · ${Math.round(distance(van, AIRPORT))} m`;
}
