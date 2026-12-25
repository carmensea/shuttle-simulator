import { FIXED_DT, SeededRng } from '@gm/sdk/core';

import {
  AIRPORT, EAST, HOTEL, LANE, NORTH, PICKUP, SOUTH, START, carRadius, clamp, distance, hitsCity, inZone,
  lanePose, lanes, vanRadius, type Lane, type Point,
} from './city.js';
import { AIRPORT_QUOTA, DEFAULT_DESIGN, WEEK_BONUS, WEEK_DAYS, type Tuning } from './tuning.js';

const STOP_SPEED = 0.45;
const SHIFT_START_HOUR = 9;
const SHIFT_HOURS = 8;
const QUARTERS_PER_HOUR = 4;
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

export interface RideRequest {
  slot: number;
  destination: 'airport' | 'hotel';
  passengers: number;
  pay: number;
}

const destinations = { airport: AIRPORT, hotel: HOTEL };

interface WeekSettlement {
  bill: number;
  owed: number;
  cashLeft: number;
}

export interface RunState {
  seed: number;
  day: number;
  week: number;
  priorAirportPeople: number;
  openingMoney: number;
  carriedShortfall: number;
  settlement: WeekSettlement | null;
  phase: 'requests' | 'pickup' | 'dropoff' | 'freeDrive' | 'complete';
  durationTicks: number;
  requests: RideRequest[];
  active: RideRequest | null;
  airportPeople: number;
  hotelMoney: number;
  trips: number;
  result: string;
  elapsedTicks: number;
  crashes: number;
  lastCrashTick: number | null;
  crashContact: boolean;
  van: Van;
  traffic: TrafficCar[];
}

export function shiftTime({ elapsedTicks, durationTicks }: RunState) {
  const quarters = SHIFT_START_HOUR * QUARTERS_PER_HOUR + Math.min(
    SHIFT_HOURS * QUARTERS_PER_HOUR,
    Math.floor(elapsedTicks * SHIFT_HOURS * QUARTERS_PER_HOUR / durationTicks),
  );
  const hour = Math.floor(quarters / QUARTERS_PER_HOUR);
  const minutes = (quarters % QUARTERS_PER_HOUR) * 15;
  return `${hour % 12 || 12}:${String(minutes).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function isDriving(run: RunState) {
  return run.phase !== 'requests' && run.phase !== 'complete';
}

export function createRun(
  seed: number,
  tuning = DEFAULT_DESIGN.globals,
  day = 1,
  { week = 1, priorAirportPeople = 0, openingMoney = 0, carriedShortfall = 0 }: Partial<
    Pick<RunState, 'week' | 'priorAirportPeople' | 'openingMoney' | 'carriedShortfall'>
  > = {},
): RunState {
  const daySeed = seed ^ Math.imul((week - 1) * WEEK_DAYS + day - 1, 0x9e3779b9);
  const requestRng = new SeededRng(daySeed ^ 0x48ebd341);
  const requests = Array.from({ length: tuning['day.requests'] }, (_, slot): RideRequest => {
    // Keep one hotel in the second slot and guarantee the configured airport supply.
    const airportRequests = Math.min(tuning['day.airportrequests'], tuning['day.requests'] - 1);
    const destination = slot === 0 || (slot > 1 && slot <= airportRequests) ? 'airport' : 'hotel';
    const passengers = destination === 'airport' ? tuning['day.airportgroup']
      : 1 + Math.floor(requestRng.next() * tuning['day.hotelgroupmax']);
    return { slot, destination, passengers, pay: destination === 'hotel' ? passengers * tuning['day.hotelpay'] : 0 };
  });
  const rng = new SeededRng(daySeed);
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
    seed, day, week, priorAirportPeople, openingMoney, carriedShortfall, settlement: null,
    phase: 'requests', durationTicks: Math.round(tuning['day.seconds'] / FIXED_DT),
    requests, active: null, airportPeople: 0, hotelMoney: 0, trips: 0, result: '',
    elapsedTicks: 0, crashes: 0, lastCrashTick: null, crashContact: false,
    van: { ...START, yaw: 0, speed: 0, steering: 0 }, traffic,
  };
}

export function weeklyPassengers(run: RunState) {
  return run.priorAirportPeople + run.airportPeople;
}

export function weekOutcome(run: RunState) {
  if (run.day !== WEEK_DAYS || run.phase !== 'complete') return null;
  return weeklyPassengers(run) >= AIRPORT_QUOTA ? 'met' : 'missed';
}

export function settleWeek(run: RunState, tuning: Tuning) {
  const outcome = weekOutcome(run);
  if (!outcome || run.settlement) return;
  const bill = tuning['week.livingbill'];
  const due = run.carriedShortfall + bill;
  const cash = run.openingMoney + run.hotelMoney + (outcome === 'met' ? WEEK_BONUS : 0);
  run.settlement = { bill, owed: Math.max(0, due - cash), cashLeft: Math.max(0, cash - due) };
}

export function runEnded(run: RunState) {
  return weekOutcome(run) === 'missed'
    || (run.carriedShortfall > 0 && (run.settlement?.owed ?? 0) > 0);
}

export function balance(run: RunState) {
  return run.settlement?.cashLeft ?? (run.openingMoney + run.hotelMoney);
}

export function restartDay(run: RunState, tuning: Tuning) {
  return createRun(run.seed, tuning, run.day, run);
}

export function advanceDay(run: RunState, tuning: Tuning) {
  if (run.phase !== 'complete') return run;
  const outcome = weekOutcome(run);
  if (runEnded(run)) return run;
  const openingMoney = balance(run);
  return outcome === 'met'
    ? createRun(run.seed, tuning, 1, { week: run.week + 1, openingMoney, carriedShortfall: run.settlement?.owed ?? 0 })
    : createRun(run.seed, tuning, run.day + 1, {
      week: run.week, priorAirportPeople: weeklyPassengers(run), openingMoney, carriedShortfall: run.carriedShortfall,
    });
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
    return gap < clearance && gap < distance(van, car);
  });
  const cityHit = travel !== 0 && hitsCity(next);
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

function advanceTraffic(state: RunState, tuning: Tuning): void {
  const cars = state.traffic.slice(0, tuning['traffic.count']);
  const poses = trafficPoses(state, tuning);
  // Use the same start-of-tick positions for every car, including cars in a queue.
  for (const [index, car] of cars.entries()) {
    const metres = tuning['traffic.speed'] * (1 + car.pace * tuning['traffic.variation']) * FIXED_DT;
    const progress = car.progress + (car.lane === 0 ? metres : -metres);
    const from = poses[index]!;
    const next = lanePose(car.lane, progress);
    const blockedBy = (obstacle: Point, clearance: number) => {
      const dx = next.x - from.x;
      const dz = next.z - from.z;
      const along = ((obstacle.x - from.x) * dx + (obstacle.z - from.z) * dz) / (dx * dx + dz * dz);
      // Let a car already near the obstacle move away from it.
      if (along <= 0) return false;
      const fraction = Math.min(along, 1);
      return distance(obstacle, { x: from.x + dx * fraction, z: from.z + dz * fraction }) < clearance;
    };
    if (blockedBy(state.van, carRadius + vanRadius + 0.4)) continue;
    if (cars.some((other, i) => other !== car && other.lane === car.lane &&
      blockedBy(poses[i]!, 2 * carRadius + 0.4))) continue;
    car.progress = progress;
  }
}

export function acceptRequest(state: RunState, slot: number): void {
  if (state.phase !== 'requests') return;
  const request = state.requests.find((ride) => ride.slot === slot);
  if (!request) return;
  state.active = request;
  state.requests = state.requests.filter((ride) => ride !== request);
  state.phase = 'pickup';
}

export const destinationName = (destination: RideRequest['destination']) =>
  destination === 'airport' ? 'Airport' : 'Hotel';

export function stepRun(state: RunState, input: DriveInput, tuning: Tuning): void {
  if (!isDriving(state)) return;
  state.elapsedTicks++;
  if (state.elapsedTicks >= state.durationTicks) {
    state.active = null;
    state.phase = 'complete';
    state.result = 'The shift ended at 5:00 PM.';
    settleWeek(state, tuning);
    return;
  }
  advanceTraffic(state, tuning);
  drive(state, input, tuning);

  const { van, active } = state;
  if (!active) return;
  const zone = state.phase === 'pickup' ? PICKUP : destinations[active.destination];
  if (Math.abs(van.speed) > STOP_SPEED || !inZone(van, zone)) return;
  van.speed = 0;
  if (state.phase === 'pickup') {
    state.phase = 'dropoff';
    return;
  }

  state.trips++;
  state.airportPeople += active.destination === 'airport' ? active.passengers : 0;
  state.hotelMoney += active.pay;
  state.result = active.destination === 'airport'
    ? `${active.passengers} taken to the airport.` : `Hotel drop-off earned $${active.pay}.`;
  state.active = null;
  state.phase = state.requests.length ? 'requests' : 'freeDrive';
}

// The city has four roads. Guide clockwise around the loop to the destination's road.
const route = [
  { turn: { x: LANE, z: NORTH + LANE }, heading: 'north', yaw: 0 },
  { turn: { x: EAST - LANE, z: NORTH + LANE }, heading: 'east', yaw: Math.PI / 2 },
  { turn: { x: EAST - LANE, z: SOUTH - LANE }, heading: 'south', yaw: Math.PI },
  { turn: { x: LANE, z: SOUTH - LANE }, heading: 'west', yaw: -Math.PI / 2 },
] as const;

export function routeHint(state: RunState): string {
  const { van, active, phase } = state;
  if (!active) return '';
  const pickup = phase === 'pickup';
  const targetRoad = pickup ? 0 : active.destination === 'hotel' ? 2 : 3;
  const zone = pickup ? PICKUP : destinations[active.destination];
  const name = pickup ? 'Pick-up' : destinationName(active.destination);
  if (inZone(van, zone)) return 'In bay. Hold Brake to stop.';
  const gaps = [Math.abs(van.x), Math.abs(van.z - NORTH), Math.abs(van.x - EAST), Math.abs(van.z - SOUTH)];
  const road = gaps.indexOf(Math.min(...gaps));
  const { turn, heading, yaw } = route[road]!;
  const ahead = (zone.x - van.x) * Math.sin(yaw) - (zone.z - van.z) * Math.cos(yaw);
  const facing = Math.cos(van.yaw - yaw) > 0.7;
  const metres = Math.round(distance(van, zone));
  if (road === targetRoad && ahead >= 0) return `${name} bay ${heading} · ${metres} m`;
  if (road === targetRoad && facing && metres < 24) return `${name} bay behind you. Hold Down to back up.`;
  return `Head ${heading}, then turn right · ${Math.round(distance(van, turn))} m to corner`;
}
