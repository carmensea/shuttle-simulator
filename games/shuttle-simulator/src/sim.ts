import { FIXED_DT, SeededRng } from '@gm/sdk/core';

import {
  AIRPORT, HOTEL, PICKUP, ROAD_HALF, START, carRadius, clamp, distance, hitsCity, inZone,
  lanePose, lanes, roundaboutSpans, SOUTH, vanRadius, type Lane, type Point,
} from './city.js';
import { boardedCount, createLoadingStop, headingTo, luggageGuidance, luggageShortcutLabel, luggageTarget, PARKED_X, seatPosition, walk, type LoadingStop } from './luggage.js';
import { ROUNDABOUT, WORK_ZONE, workCones } from './road-layout.js';
import { lightAt, signalPosition, signals, trafficStops } from './signals.js';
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
  action?: boolean;
  luggageShortcut?: boolean;
  stride?: number;
  easierLuggage?: boolean;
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

export const ROAD_LAYOUT_VERSION = 1;

export interface RunState {
  roadLayoutVersion?: number;
  toppledCones?: number;
  seed: number;
  day: number;
  week: number;
  priorAirportPeople: number;
  openingMoney: number;
  carriedShortfall: number;
  settlement: WeekSettlement | null;
  priorUnpaidCharges: number;
  priorRepairTotal: number;
  cashSpent: number;
  repairTotal: number;
  ticketTotal: number;
  lastCharge: { kind: 'repair' | 'ticket'; cost: number; tick: number } | null;
  loading: LoadingStop | null;
  tips: number;
  priorTips: number;
  lastTip: { amount: number; tick: number } | null;
  bagsLeftTick?: number;
  phase: 'requests' | 'pickup' | 'loading' | 'dropoff' | 'freeDrive' | 'complete';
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

const seedForDay = (seed: number, week: number, day: number) =>
  seed ^ Math.imul((week - 1) * WEEK_DAYS + day - 1, 0x9e3779b9);

export function createRun(
  seed: number,
  tuning = DEFAULT_DESIGN.globals,
  day = 1,
  { week = 1, priorAirportPeople = 0, openingMoney = 0, carriedShortfall = 0,
    priorUnpaidCharges = 0, priorRepairTotal = 0, priorTips = 0 }: Partial<
    Pick<RunState, 'week' | 'priorAirportPeople' | 'openingMoney' | 'carriedShortfall' | 'priorUnpaidCharges' | 'priorRepairTotal' | 'priorTips'>
  > = {},
): RunState {
  const daySeed = seedForDay(seed, week, day);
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
    roadLayoutVersion: ROAD_LAYOUT_VERSION, seed, day, week, priorAirportPeople, openingMoney, carriedShortfall, settlement: null,
    priorUnpaidCharges, priorRepairTotal, cashSpent: 0, repairTotal: 0, ticketTotal: 0, lastCharge: null,
    loading: null, tips: 0, priorTips, lastTip: null,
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
  const due = amountOwed(run) + bill;
  const cash = balance(run) + (outcome === 'met' ? WEEK_BONUS : 0);
  run.settlement = { bill, owed: Math.max(0, due - cash), cashLeft: Math.max(0, cash - due) };
}

export function runEnded(run: RunState) {
  return weekOutcome(run) === 'missed'
    || (run.carriedShortfall > 0 && (run.settlement?.owed ?? 0) > 0);
}

export function balance(run: RunState) {
  return run.settlement?.cashLeft ?? (run.openingMoney + run.hotelMoney + run.tips - run.cashSpent);
}

function unpaidCharges(run: RunState) {
  return run.priorUnpaidCharges + run.repairTotal + run.ticketTotal - run.cashSpent;
}

export function amountOwed(run: RunState) {
  return run.settlement?.owed ?? (run.carriedShortfall + unpaidCharges(run));
}

function charge(run: RunState, kind: 'repair' | 'ticket', cost: number) {
  run.cashSpent += Math.min(balance(run), cost);
  if (kind === 'repair') run.repairTotal += cost;
  else run.ticketTotal += cost;
  run.lastCharge = { kind, cost, tick: run.elapsedTicks };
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
      priorTips: run.priorTips + run.tips,
      priorUnpaidCharges: unpaidCharges(run), priorRepairTotal: run.priorRepairTotal + run.repairTotal,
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
      charge(state, 'repair', tuning['money.repair']);
    }
    state.crashContact = true;
    van.speed = cityHit ? 0 : van.speed * tuning['van.crashspeed'];
    return;
  }
  for (const signal of signals) {
    if (lightAt(signal, state.elapsedTicks) !== 'red') continue;
    const before = signalPosition(signal, van);
    const after = signalPosition(signal, next);
    if (before.ahead <= 0 || after.ahead > 0) continue;
    const fraction = before.ahead / (before.ahead - after.ahead);
    const across = before.across + fraction * (after.across - before.across);
    if (across >= -0.5 && across <= ROAD_HALF + 0.5) {
      charge(state, 'ticket', tuning['money.ticket']);
    }
  }
  if (travel && Math.abs(next.x) < ROAD_HALF && next.z < WORK_ZONE.from + 4 && next.z > WORK_ZONE.to - 4) {
    workCones.forEach((cone, index) => {
      if (distance(next, cone) < vanRadius + 0.3) state.toppledCones = (state.toppledCones ?? 0) | (1 << index);
    });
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
    let metres = tuning['traffic.speed'] * (1 + car.pace * tuning['traffic.variation']) * FIXED_DT;
    const length = lanes[car.lane].length;
    const { start, end, merge } = roundaboutSpans[car.lane]!;
    const wrapped = ((car.progress % length) + length) % length;
    const approaching = car.lane === 0 ? start - wrapped : wrapped - end;
    if ((wrapped >= start && wrapped <= end) || (approaching >= 0 && approaching < 8)) {
      metres = Math.min(metres, 6.5 * FIXED_DT);
    }
    // Yield before the mouth if the shuttle is circulating towards this entry.
    if (approaching >= -0.1 && approaching < 8) {
      const dx = state.van.x - ROUNDABOUT.x;
      const dz = state.van.z - SOUTH;
      if (Math.abs(Math.hypot(dx, dz) - ROUNDABOUT.radius) < 4) {
        const angle = Math.atan2(dz, dx);
        const mergeAngle = Math.atan2(merge.z - SOUTH, merge.x - ROUNDABOUT.x);
        const untilMerge = (angle - mergeAngle + 2 * Math.PI) % (2 * Math.PI);
        if (untilMerge < 1.4 && Math.cos(state.van.yaw - angle) > 0.4) continue;
      }
    }
    const direction = car.lane === 0 ? 1 : -1;
    for (const { signal, progress: stop } of trafficStops[car.lane]!) {
      if (lightAt(signal, state.elapsedTicks) !== 'red') continue;
      const gap = (((stop - car.progress) * direction % length) + length) % length;
      metres = Math.min(gap, metres);
    }
    if (metres < 1e-8) continue;
    const progress = car.progress + direction * metres;
    const from = poses[index]!;
    const next = lanePose(car.lane, progress);
    const dx = next.x - from.x;
    const dz = next.z - from.z;
    const lengthSquared = dx * dx + dz * dz;
    const blockedBy = (obstacle: Point, clearance: number) => {
      const ox = obstacle.x - from.x;
      const oz = obstacle.z - from.z;
      if (Math.abs(ox) > clearance + metres || Math.abs(oz) > clearance + metres) return false;
      const along = (ox * dx + oz * dz) / lengthSquared;
      // Let a car already near the obstacle move away from it.
      if (along <= 0) return false;
      const fraction = Math.min(along, 1);
      return (ox - dx * fraction) ** 2 + (oz - dz * fraction) ** 2 < clearance ** 2;
    };
    if (blockedBy(state.van, carRadius + vanRadius + 0.4)) continue;
    if (cars.some((other, i) => other !== car &&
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
    state.loading = null;
    state.phase = 'complete';
    state.result = 'The shift ended at 5:00 PM.';
    settleWeek(state, tuning);
    return;
  }
  advanceTraffic(state, tuning);
  if (state.loading) {
    handleLoading(state, state.loading, input);
    return;
  }
  drive(state, input, tuning);

  const { van, active } = state;
  if (!active) return;
  const zone = state.phase === 'pickup' ? PICKUP : destinations[active.destination];
  if (Math.abs(van.speed) > STOP_SPEED || !inZone(van, zone)) return;
  van.speed = 0;
  if (state.phase === 'pickup') {
    state.loading = createLoadingStop(seedForDay(state.seed, state.week, state.day), active.slot);
    state.phase = 'loading';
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

function handleLoading(state: RunState, stop: LoadingStop, input: DriveInput) {
  const { van } = state;
  if (stop.boardingTick !== undefined) {
    const passengers = state.active?.passengers ?? 0;
    if (boardedCount(stop, state.elapsedTicks, passengers) === passengers) {
      state.loading = null;
      state.phase = 'dropoff';
    }
    return;
  }
  if (input.luggageShortcut && luggageShortcutLabel(stop)) {
    delete stop.reachMiss;
    if (stop.walker) {
      stop.carriedBag = null;
      stop.walker = null;
    } else {
      Object.assign(van, { x: PARKED_X, yaw: 0, steering: 0 });
      stop.tip = 0;
      stop.boardingTick = state.elapsedTicks;
      state.bagsLeftTick = state.elapsedTicks;
    }
    return;
  }
  if (stop.walker) {
    walk(stop.walker, van, input.steer, input.stride ?? (Number(input.up) - Number(input.down)));
  }
  if (!input.action) return;
  const target = luggageTarget(stop, van);
  const guidance = luggageGuidance(stop, target, input.easierLuggage ?? false);
  if (guidance) {
    stop.reachMiss = { tick: state.elapsedTicks, message: guidance };
    return;
  }
  delete stop.reachMiss;
  if (!stop.walker) {
    if (stop.loadedBags.length === stop.bags.length) {
      stop.boardingTick = state.elapsedTicks;
      return;
    }
    // Finish parking straight at the kerb so either approach to the bay gives a safe exit.
    Object.assign(van, { x: PARKED_X, yaw: 0, steering: 0 });
    stop.walker = { ...seatPosition(van), yaw: 0 };
    stop.walker.yaw = headingTo(stop.walker, luggageTarget(stop, van).point);
    stop.doorTick = state.elapsedTicks;
  } else if (stop.carriedBag !== null) {
    stop.loadedBags.push(stop.carriedBag);
    stop.carriedBag = null;
    if (stop.loadedBags.length === stop.bags.length) {
      stop.doorTick = state.elapsedTicks;
      if (stop.tip) {
        state.tips += stop.tip;
        state.lastTip = { amount: stop.tip, tick: state.elapsedTicks };
      }
    }
  } else if (target.bagIndex !== undefined) {
    stop.carriedBag = target.bagIndex;
  } else {
    stop.walker = null;
  }
}

export function onBoard(run: RunState) {
  const passengers = run.active?.passengers ?? 0;
  if (run.loading) return boardedCount(run.loading, run.elapsedTicks, passengers);
  return run.phase === 'dropoff' ? passengers : 0;
}
