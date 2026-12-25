import { FIXED_DT, SeededRng } from '@gm/sdk/core';
import type { ActionFrame, HostApi } from '@ogm/contracts';
import { describe, expect, it } from 'vitest';

import { AIRPORT, EAST, HOTEL, LANE, NORTH, PICKUP, SOUTH, START, carRadius, clamp, distance, hitsCity, inZone, lanePose, vanRadius, type Point } from '../src/city.js';
import { createGame } from '../src/game.js';
import { acceptRequest, advanceDay, balance, createRun, routeHint, runEnded, shiftTime, stepRun, trafficPoses, weeklyPassengers, weekOutcome, type DriveInput, type RunState } from '../src/sim.js';
import { AIRPORT_QUOTA, DEFAULT_DESIGN, levelDesignSchema, WEEK_BONUS, WEEK_DAYS } from '../src/tuning.js';

const tuning = DEFAULT_DESIGN.globals;
const emptyRoad = { ...tuning, 'traffic.count': 0 };
const coast = { gas: false, up: false, down: false, brake: false, steer: 0 };
const up = { ...coast, up: true };
const down = { ...coast, down: true };
const gas = { ...coast, gas: true };
const hold = (state: RunState, input: DriveInput, ticks: number, knobs = emptyRoad) => {
  for (let i = 0; i < ticks; i++) stepRun(state, input, knobs);
};

function turnToward(state: RunState, target: Point) {
  const { van } = state;
  const desired = Math.atan2(target.x - van.x, van.z - target.z);
  const error = Math.atan2(Math.sin(desired - van.yaw), Math.cos(desired - van.yaw));
  return clamp(error * 2.2, -1, 1);
}

function airportRun(seed: number, knobs = tuning) {
  const run = createRun(seed, knobs);
  acceptRequest(run, 0);
  return run;
}

function driveRide(state: RunState, slot: number, knobs = tuning) {
  const returningFromHotel = state.trips > 0 && inZone(state.van, HOTEL);
  acceptRequest(state, slot);
  const southTurn = [
    { x: EAST - LANE, z: SOUTH - 10, pace: 16.5 },
    { x: EAST - 8, z: SOUTH - LANE, pace: 9 },
  ];
  const pickup = { x: LANE, z: PICKUP.z, stop: true, pace: 15 };
  const course: (Point & { pace: number; stop?: boolean })[] = [
    ...(returningFromHotel ? southTurn : []),
    ...(state.trips ? [
      { x: 10, z: SOUTH - LANE, pace: returningFromHotel ? 16.5 : 9 },
      { x: LANE, z: SOUTH - 8, pace: 9 },
    ] : []),
    pickup,
    { x: LANE, z: NORTH + 10, pace: 16.5 },
    { x: 8, z: NORTH + LANE, pace: 9 },
    { x: EAST - 10, z: NORTH + LANE, pace: 16.5 },
    { x: EAST - LANE, z: NORTH + 8, pace: 9 },
    ...(state.active?.destination === 'hotel'
      ? [{ x: EAST - LANE, z: HOTEL.z, stop: true, pace: 16.5 }]
      : [...southTurn, { x: AIRPORT.x, z: SOUTH - LANE, stop: true, pace: 16.5 }]),
  ];
  let waypoint = 0;

  while (state.phase === 'pickup' || state.phase === 'dropoff') {
    const goal = course[waypoint]!;
    const { van } = state;
    const gap = distance(van, goal);
    if (!goal.stop && gap < 4.5) waypoint++;
    if (goal === pickup && state.phase === 'dropoff') waypoint++;

    const remaining = distance(van, course[waypoint]!);
    const target = course[waypoint]!;
    const slowFor = target.stop ? 0 : target.pace;
    const pace = Math.min(target.pace, Math.sqrt(slowFor ** 2 + 2 * 7 * Math.max(0, remaining - 1.5)));
    const gapAhead = trafficPoses(state, knobs).reduce((gap, car) => {
      const dx = car.x - van.x;
      const dz = car.z - van.z;
      const forward = dx * Math.sin(van.yaw) - dz * Math.cos(van.yaw);
      const lateral = dx * Math.cos(van.yaw) + dz * Math.sin(van.yaw);
      return forward > 0 && Math.abs(lateral) < 3.3 ? Math.min(gap, forward) : gap;
    }, Infinity);
    const speed = Math.min(pace, Math.max(0, (gapAhead - 3) * 2));
    stepRun(state, {
      ...coast,
      steer: turnToward(state, target),
      gas: van.speed < speed - 0.2,
      brake: van.speed > speed + 0.3,
    }, knobs);
  }
  return state;
}

function scriptedRun(seed: number) {
  return driveRide(createRun(seed), 0);
}

describe('fixed-step shuttle run', () => {
  it('shows 9 AM to 5 PM in quarter-hour steps at the default and a custom pace', () => {
    for (const seconds of [tuning['day.seconds'], 91]) {
      const run = createRun(1, { ...tuning, 'day.seconds': seconds });
      expect(run.durationTicks * FIXED_DT).toBe(seconds);
      for (const [quarter, label] of [
        [0, '9:00 AM'], [1, '9:15 AM'], [7, '10:45 AM'], [12, '12:00 PM'], [31, '4:45 PM'], [32, '5:00 PM'],
      ] as const) {
        run.elapsedTicks = Math.ceil(quarter * run.durationTicks / 32);
        expect(shiftTime(run)).toBe(label);
        if (quarter > 0) {
          run.elapsedTicks--;
          expect(shiftTime(run)).not.toBe(label);
          run.elapsedTicks++;
        }
      }
    }
    expect(tuning['day.seconds']).toBe(480);
  });

  it('lets a scripted driver pick up, navigate moving traffic and finish in the target time', () => {
    const run = scriptedRun(1);
    expect(run, JSON.stringify({ van: run.van, crashes: run.crashes })).toMatchObject({
      phase: 'requests', trips: 1, airportPeople: expect.any(Number),
    });
    expect(run.elapsedTicks / 60).toBeGreaterThanOrEqual(60);
    expect(run.elapsedTicks / 60).toBeLessThanOrEqual(150);
    expect(run.crashes).toBeLessThanOrEqual(3);
    expect(scriptedRun(1)).toEqual(run);
  });

  it('holds cruise below top speed, accelerates harder with Gas, and eases back to cruise', () => {
    const cruising = airportRun(1);
    const boosting = airportRun(1);
    hold(cruising, up, 60);
    hold(boosting, gas, 60);
    expect(boosting.van.speed).toBeGreaterThan(cruising.van.speed);

    const cruiseSpeed = tuning['van.topspeed'] * tuning['van.cruisefraction'];
    hold(cruising, up, 200);
    expect(cruising.van.speed).toBeCloseTo(cruiseSpeed);
    hold(boosting, { ...up, gas: true }, 200);
    expect(boosting.van.speed).toBe(tuning['van.topspeed']);
    hold(boosting, up, 1);
    expect(boosting.van.speed).toBeLessThan(tuning['van.topspeed']);
    expect(boosting.van.speed).toBeGreaterThan(cruiseSpeed);
    hold(boosting, up, 300);
    expect(boosting.van.speed).toBeCloseTo(cruiseSpeed);
  });

  it('starts reversing from rest immediately and coasts to a stop when released', () => {
    const run = airportRun(1);
    hold(run, coast, 60);
    expect(run.elapsedTicks).toBe(60);
    hold(run, down, 1);
    expect(run.van.speed).toBeLessThan(0);
    expect(run.phase).toBe('pickup');
    hold(run, coast, 60);
    expect(run.van.speed).toBe(0);
    const stoppedZ = run.van.z;
    hold(run, coast, 60);
    expect(run.van.z).toBe(stoppedZ);
  });

  it('gives Down priority, brakes through zero with no delay, and steers backwards', () => {
    const run = airportRun(1);
    hold(run, gas, 80);
    const forwardSpeed = run.van.speed;
    expect(forwardSpeed).toBeGreaterThan(4);
    const conflicting = { ...down, up: true, gas: true };
    hold(run, conflicting, 1);
    expect(run.van.speed).toBeGreaterThan(0);
    expect(run.van.speed).toBeLessThan(forwardSpeed);
    run.van.speed = tuning['van.braking'] * FIXED_DT * 0.5;
    hold(run, conflicting, 1);
    expect(run.van.speed).toBeCloseTo(-tuning['van.acceleration'] * FIXED_DT * 0.5);
    hold(run, { ...down, steer: 1 }, 45);
    expect(run.van.yaw).toBeLessThan(0);
  });

  it.each([gas, down])('brakes to zero without crossing it, stays stopped and can steer while slowing', (drive) => {
    const run = airportRun(1);
    const braking = { up: true, down: true, gas: true, brake: true, steer: 1 };
    hold(run, braking, 10);
    expect(run).toMatchObject({ phase: 'pickup', elapsedTicks: 10, van: { speed: 0 } });

    hold(run, drive, 40);
    const initialSpeed = run.van.speed;
    const direction = Math.sign(initialSpeed);
    expect(direction).toBe(drive.down ? -1 : 1);
    hold(run, braking, 1);
    expect(Math.abs(run.van.speed)).toBeCloseTo(Math.abs(initialSpeed) - tuning['van.braking'] * FIXED_DT);
    expect(Math.sign(run.van.yaw)).toBe(direction);
    for (let tick = 0; tick < 60; tick++) {
      hold(run, braking, 1);
      expect(run.van.speed * direction).toBeGreaterThanOrEqual(0);
    }
    expect(run.van.speed).toBe(0);
    const stopped = { ...run.van };
    hold(run, braking, 60);
    expect(run.van).toEqual(stopped);
    hold(run, drive, 1);
    expect(Math.sign(run.van.speed)).toBe(direction);
  });

  it('prompts for Brake in either bay in both directions', () => {
    const run = airportRun(1);
    for (const phase of ['pickup', 'dropoff'] as const) {
      run.phase = phase;
      for (const speed of [3, -3]) {
        Object.assign(run.van, phase === 'pickup' ? PICKUP : AIRPORT, { speed });
        expect(routeHint(run)).toBe('In bay. Hold Brake to stop.');
      }
    }
  });

  it('requires stopping at pick-up and visiting it before the airport can finish a run', () => {
    const run = airportRun(1);
    hold(run, gas, 60);
    Object.assign(run.van, AIRPORT, { speed: 0 });
    hold(run, coast, 1);
    expect(run.phase).toBe('pickup');
    Object.assign(run.van, PICKUP, { speed: 5 });
    hold(run, coast, 1);
    expect(run.phase).toBe('pickup');
    run.van.speed = 0;
    hold(run, coast, 1);
    expect(run.phase).toBe('dropoff');
    Object.assign(run.van, AIRPORT, { speed: 0 });
    hold(run, coast, 1);
    expect(run.phase).toBe('requests');
    const finished = structuredClone(run);
    hold(run, gas, 60);
    expect(run).toEqual(finished);
  });

  it('counts one wall contact and can back away without resetting', () => {
    const run = airportRun(1);
    hold(run, gas, 60);
    run.van.yaw = Math.PI / 2;
    hold(run, gas, 220);
    expect(run.crashes).toBe(1);
    expect(run.van.speed).toBe(0);
    expect(hitsCity(run.van)).toBe(false);
    const crashX = run.van.x;
    hold(run, down, 1);
    expect(run.van.speed).toBeLessThan(0);
    expect(run.van.x).toBeLessThan(crashX);
    hold(run, down, 109);
    expect(run.van.x).toBeLessThan(crashX - 2);
    expect(run.crashContact).toBe(false);
    expect(run.crashes).toBe(1);
  });

  it('loses speed on contact with a moving car and can drive again', () => {
    const run = airportRun(1);
    const traffic = { ...tuning, 'traffic.count': 1, 'traffic.variation': 0 };
    run.traffic[0]!.progress = 100;
    const car = trafficPoses(run, traffic)[0]!;
    run.phase = 'pickup';
    Object.assign(run.van, { x: car.x, z: car.z + 2.83, speed: 14 });
    hold(run, coast, 1, traffic);
    expect(run.crashes).toBe(1);
    expect(run.van.speed).toBeCloseTo(3.49, 2);
    hold(run, gas, 40, traffic);
    expect(run.van.speed).toBeGreaterThan(3.49);
    expect(run.crashes).toBe(1);
  });

  it('queues traffic behind a van parked in its lane for the whole day without crashes', () => {
    const run = airportRun(1);
    const parked = { ...run.van };
    for (let tick = 0; tick < run.durationTicks; tick++) {
      stepRun(run, coast, tuning);
      for (const car of trafficPoses(run, tuning)) {
        expect(distance(car, START)).toBeGreaterThan(carRadius + vanRadius);
      }
    }
    expect(run).toMatchObject({ phase: 'complete', crashes: 0, lastCrashTick: null, van: parked });
    const [nearest] = trafficPoses(run, tuning)
      .filter((car) => car.x === START.x && car.z > START.z)
      .sort((a, b) => a.z - b.z);
    expect(nearest?.z).toBeLessThan(START.z + carRadius + vanRadius + 0.8);
  });

  it('follows a slower van in the same lane', () => {
    const traffic = { ...tuning, 'traffic.count': 1, 'traffic.variation': 0, 'van.topspeed': 3 };
    const run = airportRun(1, traffic);
    run.traffic[0]!.progress = 30;
    Object.assign(run.van, lanePose(0, 40), { speed: 3 });
    hold(run, gas, 180, traffic);
    const car = trafficPoses(run, traffic)[0]!;
    expect(run.crashes).toBe(0);
    expect(car.z - run.van.z).toBeGreaterThan(carRadius + vanRadius);
    expect(car.z - run.van.z).toBeLessThan(4);
  });

  it('keeps traffic deterministic and applies tuning to active cars and van speed', () => {
    const a = airportRun(23);
    const b = airportRun(23);
    const spawn = trafficPoses(a, tuning);
    expect(trafficPoses(b, tuning)).toEqual(spawn);
    expect(trafficPoses(airportRun(24), tuning)).not.toEqual(spawn);
    hold(a, gas, 140, { ...tuning, 'traffic.count': 1, 'van.topspeed': 10 });
    hold(b, gas, 140, tuning);
    expect(a.van.speed).toBe(10);
    expect(b.van.speed).toBeGreaterThan(a.van.speed);
    expect(trafficPoses(a, { ...tuning, 'traffic.count': 1 })).toHaveLength(1);
    expect(trafficPoses(a, tuning)).not.toEqual(spawn);
  });
});

describe('SDK game module', () => {
  it('drives from the hosted joystick vector and tunes cruise independently of top speed', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const design = levelDesignSchema.parse({ globals: { 'van.cruisefraction': 0.4, 'traffic.count': 0 } });
    await game.module.mount(host, design);
    const touch = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'touch', actions });
    touch({ ride1: true });
    for (let i = 0; i < 180; i++) touch({ direction: { x: 0, y: -1 } });
    expect(game.state().run.van.speed).toBeCloseTo(tuning['van.topspeed'] * 0.4);
    touch({ direction: { x: -1, y: 1 }, gas: true, up: true });
    expect(game.state().run.van.speed).toBeLessThan(tuning['van.topspeed'] * 0.4);
    expect(game.state().run.van.yaw).toBeLessThan(0);
  });

  it('ignores small joystick movement, steers proportionally, and coasts when centred', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const design = levelDesignSchema.parse({ globals: { 'traffic.count': 0 } });
    await game.module.mount(host, design);
    const holdStick = (x: number, y: number, gas = false) => {
      for (let i = 0; i < 15; i++) {
        game.step({ tick: 0, playerIndex: 0, source: 'touch', actions: { direction: { x, y }, gas } });
      }
    };
    game.step({ tick: 0, playerIndex: 0, source: 'pointer', actions: { ride1: true } });
    const van = game.state().run.van;

    holdStick(0.06, -0.08);
    expect(van.speed).toBe(0);
    holdStick(0.4, -0.65);
    expect(van.speed).toBeGreaterThan(0);
    expect(van.steering).toBeGreaterThan(0);
    expect(van.steering).toBeLessThan(0.4);
    const partial = van.steering;
    const cruise = van.speed;
    holdStick(0.85, 0.22, true);
    expect(van.speed).toBeGreaterThan(cruise);
    expect(van.steering).toBeGreaterThan(partial);

    const boosted = van.speed;
    holdStick(0, 0);
    expect(van.speed).toBeGreaterThan(0);
    expect(van.speed).toBeLessThan(boosted);
    expect(van.steering).toBe(0);
    holdStick(0.06, 0.2);
    expect(van.steering).toBe(0);

    for (let i = 0; i < 4; i++) holdStick(0.3, 0.7, true);
    expect(van.speed).toBeLessThan(0);
  });

  it('applies tuning live, suspends the day, restarts its seed, and starts another day', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(42) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'keyboard', actions });
    expect(instance.applyDesign(levelDesignSchema.parse({ globals: { 'van.topspeed': 10 } }), [])).toBe('live');
    expect(game.tuning()['van.topspeed']).toBe(10);
    expect(game.tuning()['van.cruisefraction']).toBe(0.75);
    step({ ride1: true });
    step({ gas: true });
    step({ pause: true });
    step({ pause: true, gas: true });
    expect(game.state().paused).toBe(true);
    expect(game.state().run.elapsedTicks).toBe(1);
    step({});
    step({ pause: true });
    step({ gas: true });
    expect(game.state().run.elapsedTicks).toBe(2);

    const save = instance.serialize();
    save.data.run.airportPeople = 3;
    instance.restore(save);
    step({ restart: true });
    expect(game.state().run).toEqual(createRun(42, game.tuning()));
    step({ restart: true, gas: true });
    expect(game.state().run.elapsedTicks).toBe(0);
    step({ ride2: true });
    expect(game.state().run.active?.destination).toBe('hotel');
    game.state().run.elapsedTicks = game.state().run.durationTicks - 1;
    step({});
    expect(game.state().run.phase).toBe('complete');
    step({ nextDay: true });
    expect(game.state().run).toEqual(createRun(42, game.tuning(), 2));
  });
});

describe('ride requests', () => {
  it('caps new airport groups when an older editor design is loaded', () => {
    const design = levelDesignSchema.parse({ globals: { 'day.airportgroup': 24 } });
    expect(createRun(1, design.globals).requests[0]?.passengers).toBe(12);
  });

  it('generates a seeded mix and snapshots day settings when the day begins', () => {
    const knobs = { ...emptyRoad, 'day.requests': 6, 'day.seconds': 90, 'day.hotelpay': 20 };
    const run = createRun(12, knobs);
    expect(run.requests).toEqual(createRun(12, knobs).requests);
    expect(run.requests).not.toEqual(createRun(12, knobs, 2).requests);
    expect(run.durationTicks).toBe(5400);
    expect(run.requests).toHaveLength(6);
    expect(run.requests.filter(({ destination }) => destination === 'airport')).toHaveLength(4);
    expect(run.requests.filter(({ destination, passengers }) => destination === 'airport' && passengers === 12)).toHaveLength(4);
    expect(run.requests.some(({ destination }) => destination === 'hotel')).toBe(true);
    for (const request of run.requests) {
      expect(request.pay).toBe(request.destination === 'hotel' ? request.passengers * 20 : 0);
    }
    hold(run, gas, 60);
    expect(run.elapsedTicks).toBe(0);
  });

  it('credits each stop once and keeps hotel pay separate from airport people', () => {
    const run = createRun(9, emptyRoad);
    const [airport, hotel] = run.requests;
    acceptRequest(run, hotel!.slot);
    acceptRequest(run, airport!.slot);
    expect(run.active).toEqual(hotel);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    Object.assign(run.van, { x: EAST - LANE, z: HOTEL.z - 30, yaw: Math.PI });
    expect(routeHint(run)).toMatch(/Hotel bay south/);
    Object.assign(run.van, HOTEL);
    hold(run, coast, 1);
    expect(run).toMatchObject({ trips: 1, airportPeople: 0, hotelMoney: hotel!.pay });
    const frozen = structuredClone(run);
    hold(run, gas, 60);
    expect(run).toEqual(frozen);
    acceptRequest(run, airport!.slot);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    Object.assign(run.van, AIRPORT);
    hold(run, coast, 10);
    expect(run).toMatchObject({ trips: 2, airportPeople: airport!.passengers, hotelMoney: hotel!.pay });
  });

  it('closes the day before awarding a drop-off on the expiry tick', () => {
    const run = airportRun(3);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    Object.assign(run.van, AIRPORT);
    run.elapsedTicks = run.durationTicks - 1;
    hold(run, coast, 20);
    expect(run).toMatchObject({
      phase: 'complete', elapsedTicks: run.durationTicks, active: null, trips: 0, airportPeople: 0, hotelMoney: 0,
    });
    expect(shiftTime(run)).toBe('5:00 PM');
  });

  it('allows driving after the last drop-off until 5 PM', () => {
    const run = airportRun(1);
    run.requests = [];
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    Object.assign(run.van, AIRPORT);
    hold(run, coast, 1);
    expect(run).toMatchObject({ phase: 'freeDrive', trips: 1, airportPeople: 12 });
    hold(run, gas, 10);
    expect(run.van.speed).toBeGreaterThan(0);
    expect(run.elapsedTicks).toBe(12);
    run.elapsedTicks = run.durationTicks - 1;
    hold(run, coast, 1);
    expect(run.phase).toBe('complete');
    expect(shiftTime(run)).toBe('5:00 PM');
  });
});

function scriptedWeek(preferHotel: (run: RunState) => boolean, seed = 1) {
  let run = createRun(seed);
  let hotels = 0;
  let hotelPay = 0;
  while (true) {
    while (run.phase === 'requests') {
      const destination = preferHotel(run) ? 'hotel' : 'airport';
      const ride = run.requests.find((request) => request.destination === destination) ?? run.requests[0]!;
      const previousTrips = run.trips;
      driveRide(run, ride.slot);
      if (run.trips > previousTrips && ride.destination === 'hotel') hotels++;
    }
    if (run.phase === 'freeDrive') hold(run, coast, run.durationTicks - run.elapsedTicks, tuning);
    hotelPay += run.hotelMoney;
    if (run.day === WEEK_DAYS) return { run, hotels, hotelPay };
    run = advanceDay(run, tuning);
  }
}

describe('work week', () => {
  it.each([2, 3, 4, 5])('delivers 240 airport passengers on seed %i', (seed) => {
    expect(weeklyPassengers(scriptedWeek(() => false, seed).run)).toBe(240);
  });

  it('reaches the quota with margin on default roads and pays once at the end of day five', () => {
    const { run, hotels, hotelPay } = scriptedWeek(() => false);
    expect(weeklyPassengers(run)).toBe(AIRPORT_QUOTA * 1.2);
    expect(hotels).toBe(3);
    expect(weekOutcome(run)).toBe('met');
    expect(balance(run)).toBe(hotelPay + WEEK_BONUS - tuning['week.livingbill']);
    const next = advanceDay(run, tuning);
    expect(next).toMatchObject({ week: 2, day: 1, phase: 'requests' });
    expect(weeklyPassengers(next)).toBe(0);
    expect(balance(next)).toBe(hotelPay + WEEK_BONUS - tuning['week.livingbill']);
    expect(advanceDay(next, tuning)).toBe(next);
  });

  it('can trade one airport ride for a hotel ride and misses if it favours hotels', () => {
    const mixed = scriptedWeek((run) => run.day === 1 && run.trips === 0);
    expect(mixed.hotels).toBe(4);
    expect(weeklyPassengers(mixed.run)).toBe(228);
    expect(weekOutcome(mixed.run)).toBe('met');
    const hotelFirst = scriptedWeek(() => true);
    expect(hotelFirst.hotels).toBeGreaterThan(mixed.hotels);
    expect(weeklyPassengers(hotelFirst.run)).toBe(192);
    expect(weekOutcome(hotelFirst.run)).toBe('missed');
    expect(hotelFirst.run.settlement).toEqual({
      bill: 450, owed: Math.max(0, 450 - hotelFirst.hotelPay), cashLeft: Math.max(0, hotelFirst.hotelPay - 450),
    });
    expect(advanceDay(hotelFirst.run, tuning)).toBe(hotelFirst.run);
  });

  it.each([599, 600, 601])('settles a carried shortfall against a new $%i bill', (bill) => {
    const firstTuning = { ...tuning, 'week.livingbill': 600 };
    const finishWeek = (run: RunState, settings = firstTuning) => {
      run.priorAirportPeople = AIRPORT_QUOTA;
      run.phase = 'pickup';
      run.active = run.requests[0]!;
      run.elapsedTicks = run.durationTicks - 1;
      stepRun(run, coast, settings);
    };
    const first = createRun(1, firstTuning, WEEK_DAYS);
    finishWeek(first);
    expect(first.settlement).toEqual({ bill: 600, owed: 100, cashLeft: 0 });
    expect(runEnded(first)).toBe(false);
    let next = advanceDay(first, firstTuning);
    expect(next).toMatchObject({ day: 1, week: 2, openingMoney: 0, carriedShortfall: 100 });
    while (next.day < WEEK_DAYS) {
      next.phase = 'complete';
      next.hotelMoney = 50;
      next = advanceDay(next, firstTuning);
      expect(next.carriedShortfall).toBe(100);
    }
    finishWeek(next, { ...tuning, 'week.livingbill': bill });
    expect(next.settlement).toEqual({ bill, owed: Math.max(0, bill - 600), cashLeft: Math.max(0, 600 - bill) });
    expect(runEnded(next)).toBe(bill > 600);
    const after = advanceDay(next, firstTuning);
    if (bill > 600) expect(after).toBe(next);
    else expect(after).toMatchObject({ week: 3, carriedShortfall: 0, openingMoney: 600 - bill });
  });

  it('settles a completed legacy save once and preserves the recorded bill after tuning changes', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const save = instance.serialize();
    Object.assign(save.data.run, {
      day: WEEK_DAYS, phase: 'complete', priorAirportPeople: AIRPORT_QUOTA,
    });
    Reflect.deleteProperty(save.data.run, 'settlement');
    Reflect.deleteProperty(save.data.run, 'carriedShortfall');
    instance.restore(save);
    expect(game.state().run.settlement).toEqual({ bill: 450, owed: 0, cashLeft: 50 });
    const settled = instance.serialize();
    instance.applyDesign({ ...DEFAULT_DESIGN, globals: { ...tuning, 'week.livingbill': 700 } }, []);
    instance.restore(settled);
    expect(balance(game.state().run)).toBe(50);
    expect(game.state().run.settlement).toEqual(settled.data.run.settlement);
  });

  it('restores a week save, restarts only the current day, and requires confirmation to reset the run', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'pointer', actions });
    const save = instance.serialize();
    Object.assign(save.data.run, {
      day: 3, priorAirportPeople: 96, openingMoney: 45, airportPeople: 24, hotelMoney: 15,
      elapsedTicks: 9_000, durationTicks: 18_000,
    });
    save.data.run.requests[0]!.passengers = 24;
    instance.restore(save);
    expect(weeklyPassengers(game.state().run)).toBe(120);
    expect(balance(game.state().run)).toBe(60);
    expect(shiftTime(game.state().run)).toBe('1:00 PM');
    expect(game.state().run.requests[0]?.passengers).toBe(24);
    step({ restart: true });
    expect(game.state().run).toEqual(createRun(1, tuning, 3, { priorAirportPeople: 96, openingMoney: 45 }));
    step({ confirmRestart: true });
    expect(weeklyPassengers(game.state().run)).toBe(96);
    step({ restartRun: true });
    step({ cancelRestart: true });
    expect(balance(game.state().run)).toBe(45);
    step({ restartRun: true });
    step({ confirmRestart: true });
    expect(game.state().run).toEqual(createRun(1));
  });
});
