import { FIXED_DT, SeededRng } from '@gm/sdk/core';
import type { ActionFrame, HostApi } from '@ogm/contracts';
import { describe, expect, it } from 'vitest';

import { AIRPORT, EAST, HOTEL, LANE, NORTH, PICKUP, SOUTH, START, airfieldFences, carRadius, clamp, containers, distance, fuelTanks, hitsCity, inZone, lanePose, lanes, loadingDocks, onRoad, parkedPlanes, parkedTrucks, roundaboutPaths, roundaboutSpans, terminal, tower, vanRadius, type Point } from '../src/city.js';
import { bagPosition, createLoadingStop, headingTo, luggageGuidance, luggageTarget, seatPosition } from '../src/luggage.js';
import { currentRoute, roadGraph, routeInstruction } from '../src/navigation.js';
import { bridgePillars, ROUNDABOUT, workBarriers, workCones } from '../src/road-layout.js';
import { lightAhead, lightAt, signals, trafficStops } from '../src/signals.js';
import { createGame } from '../src/game.js';
import { acceptRequest, advanceDay, amountOwed, balance, createRun, restartDay, onBoard, runEnded, shiftTime, stepRun, trafficPoses, weeklyPassengers, weekOutcome, type DriveInput, type RunState } from '../src/sim.js';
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

function loadPickup(state: RunState, knobs = emptyRoad, deliberate = false) {
  const initialTick = state.elapsedTicks;
  while (state.loading) {
    const stop = state.loading;
    if (stop.boardingTick !== undefined) {
      stepRun(state, coast, knobs);
    } else if (!luggageGuidance(stop, luggageTarget(stop, state.van), false)) {
      if (deliberate) hold(state, coast, 30, knobs);
      stepRun(state, { ...coast, action: true }, knobs);
    } else {
      const walker = stop.walker!;
      const point = luggageTarget(stop, state.van).point;
      const goal = { ...point, x: Math.max(seatPosition(state.van).x, point.x) };
      const error = headingTo(walker, goal) - walker.yaw;
      const turn = Math.atan2(Math.sin(error), Math.cos(error));
      stepRun(state, { ...coast, steer: clamp(turn * 5, -1, 1), up: Math.abs(turn) < 0.45 }, knobs);
    }
    if (state.elapsedTicks - initialTick > 45 / FIXED_DT) {
      throw new Error(`Scripted loading stalled: ${JSON.stringify(state.loading)}`);
    }
  }
}

function driveRide(state: RunState, slot: number, knobs = tuning, extraLoadingSeconds = 0) {
  const returningFromHotel = state.trips > 0 && inZone(state.van, HOTEL);
  const airportLeg = (from: 'entrance' | 'airport') => roadGraph
    .find((edge) => edge.from === from && edge.to === (from === 'entrance' ? 'airport' : 'exit'))!
    .points.slice(1).map((point) => ({ ...point, pace: 7, stop: point === AIRPORT }));
  acceptRequest(state, slot);
  const turn = (corner: number) => {
    const { entry, exit } = lanes[0].curveDistances[corner]!;
    return [0, 0.26, 0.55, 0.84, 1].map((fraction) => ({
      ...lanePose(0, entry + fraction * (exit - entry)), pace: 8,
    }));
  };
  const southTurn = [
    ...turn(3),
    ...roundaboutPaths[0].filter((_, i) => i % 2 === 0).map((point) => ({ ...point, pace: 8, tolerance: 1.45 })),
  ];
  const pickup = { x: LANE, z: PICKUP.z, stop: true, pace: 15 };
  const course: (Point & { pace: number; stop?: boolean; tolerance?: number })[] = [
    ...(returningFromHotel ? southTurn : []),
    ...(state.trips && !returningFromHotel ? airportLeg('airport') : []),
    ...(state.trips ? [
      ...turn(0),
    ] : []),
    pickup,
    ...turn(1),
    ...turn(2),
    ...(state.active?.destination === 'hotel'
      ? [{ x: EAST - LANE, z: HOTEL.z, stop: true, pace: 16.5 }]
      : [...southTurn, { x: 110, z: SOUTH - LANE, pace: 9 }, ...airportLeg('entrance')]),
  ];
  let waypoint = 0;

  while (state.active) {
    if (state.loading) {
      if (extraLoadingSeconds) {
        stepRun(state, { ...coast, action: true }, knobs);
        hold(state, coast, Math.round(extraLoadingSeconds / FIXED_DT), knobs);
      }
      loadPickup(state, knobs, true);
      continue;
    }
    const goal = course[waypoint]!;
    const { van } = state;
    const gap = distance(van, goal);
    if (!goal.stop && gap < (goal.tolerance ?? ('yaw' in goal ? 1.9 : 4.5))) waypoint++;
    if (goal === pickup && state.phase === 'dropoff') waypoint++;

    const remaining = distance(van, course[waypoint]!);
    const target = course[waypoint]!;
    const slowFor = target.stop ? 0 : target.pace;
    const pace = Math.min(16.5, Math.sqrt(slowFor ** 2 + 2 * 7 * Math.max(0, remaining - 1.5)));
    const gapAhead = trafficPoses(state, knobs).reduce((gap, car) => {
      const dx = car.x - van.x;
      const dz = car.z - van.z;
      const forward = dx * Math.sin(van.yaw) - dz * Math.cos(van.yaw);
      const lateral = dx * Math.cos(van.yaw) + dz * Math.sin(van.yaw);
      return forward > 0 && Math.abs(lateral) < 3.05 && Math.cos(car.yaw - van.yaw) > 0.25 ? Math.min(gap, forward) : gap;
    }, Infinity);
    const signal = lightAhead(van, state.elapsedTicks + 1);
    const stoppingSpeed = signal && signal.light !== 'green'
      ? Math.sqrt(2 * 7 * Math.max(0, signal.distance - 1)) : Infinity;
    const followingSpeed = Math.sqrt(2 * 6 * Math.max(0, gapAhead - 4.4));
    const speed = Math.min(pace, stoppingSpeed, followingSpeed);
    const previousCrashes = state.crashes;
    stepRun(state, {
      ...coast,
      steer: turnToward(state, target),
      gas: van.speed < speed - 0.2,
      brake: van.speed > speed + 0.3,
    }, knobs);
    if (previousCrashes !== state.crashes) {
      throw new Error(JSON.stringify({ seed: state.seed, day: state.day, van, target, speed,
        tick: state.elapsedTicks, traffic: trafficPoses(state, knobs).filter((car) => distance(van, car) < 8) }));
    }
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
    expect(tuning['day.seconds']).toBe(520);
  });

  it('lets a scripted driver pick up, navigate moving traffic and finish in the target time', () => {
    const run = scriptedRun(1);
    expect(run, JSON.stringify({ van: run.van, crashes: run.crashes })).toMatchObject({
      phase: 'requests', trips: 1, airportPeople: expect.any(Number),
    });
    expect(run.elapsedTicks / 60).toBeGreaterThanOrEqual(60);
    expect(run.elapsedTicks / 60).toBeLessThanOrEqual(150);
    expect(run.crashes).toBe(0);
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
        expect(routeInstruction(currentRoute(run))).toEqual({ arrow: '◆', action: 'Hold Brake to stop', distance: '' });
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
    expect(run.phase).toBe('loading');
    loadPickup(run);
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
    expect(run.lastCharge).toMatchObject({ kind: 'repair', cost: 20 });
    expect(run.repairTotal).toBe(20);
    expect(amountOwed(run)).toBe(20);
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
    hold(run, gas, 220);
    expect(run.crashes).toBe(2);
    expect(run.repairTotal).toBe(40);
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
    expect(run.repairTotal).toBe(20);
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
      .filter((car) => Math.abs(car.x - START.x) < 0.1 && car.z > START.z)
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

describe('road variety', () => {
  it('keeps both traffic lanes clear of scenery and on pavement through the roundabout', () => {
    for (const lane of [0, 1] as const) {
      const { start, end } = roundaboutSpans[lane]!;
      for (let progress = start; progress < end; progress += 0.25) {
        const pose = lanePose(lane, progress);
        expect(onRoad(pose), JSON.stringify({ lane, pose })).toBe(true);
      }
    }
  });

  it('keeps every car moving through a full shift at maximum traffic density', () => {
    const knobs = { ...tuning, 'traffic.count': 14 };
    const run = airportRun(42, knobs);
    Object.assign(run.van, { x: PICKUP.x + 1.9, z: PICKUP.z + 12 });
    const initial = run.traffic.map(({ progress }) => progress);
    let checkpoint = initial;
    const minute = Math.round(60 / FIXED_DT);
    while (run.phase !== 'complete') {
      stepRun(run, coast, knobs);
      if (run.elapsedTicks % minute === 0) {
        run.traffic.forEach(({ progress }, i) => expect(Math.abs(progress - checkpoint[i]!)).toBeGreaterThan(160));
        checkpoint = run.traffic.map(({ progress }) => progress);
      }
      if (run.elapsedTicks % 30 === 0) {
        const poses = trafficPoses(run, knobs);
        for (const [i, car] of poses.entries()) {
          expect(poses.slice(i + 1).every((other) => distance(car, other) >= 2 * carRadius)).toBe(true);
          expect(hitsCity(car, carRadius)).toBe(false);
        }
      }
    }
    run.traffic.forEach(({ lane, progress }, i) => {
      expect(Math.abs(progress - initial[i]!)).toBeGreaterThan(2 * lanes[lane].length);
    });
    expect(run.crashes).toBe(0);
  });

  it.each([0, 1] as const)('yields to the circulating shuttle at roundabout entry %i', (lane) => {
    const knobs = { ...tuning, 'traffic.count': 1 };
    const run = airportRun(1, knobs);
    const { start, end, merge } = roundaboutSpans[lane]!;
    const progress = lane === 0 ? start - 1 : end + 1;
    Object.assign(run.traffic[0]!, { lane, progress });
    const angle = Math.atan2(merge.z - SOUTH, merge.x - ROUNDABOUT.x) + 0.5;
    Object.assign(run.van, {
      x: ROUNDABOUT.x + ROUNDABOUT.radius * Math.cos(angle),
      z: SOUTH + ROUNDABOUT.radius * Math.sin(angle),
      yaw: angle,
    });
    hold(run, coast, 60, knobs);
    expect(run.traffic[0]!.progress).toBe(progress);
    expect(distance(trafficPoses(run, knobs)[0]!, run.van)).toBeGreaterThan(carRadius + vanRadius);
    Object.assign(run.van, START);
    hold(run, coast, 120, knobs);
    expect(Math.abs(run.traffic[0]!.progress - progress)).toBeGreaterThan(5);
    expect(run.crashes).toBe(0);
  });

  it('knocks a cone over free of charge and charges for a barrier or bridge pillar', () => {
    const cone = workCones[4]!;
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, { x: cone.x, z: cone.z + 2 });
    hold(run, up, 95);
    expect(run.toppledCones! & (1 << 4)).toBeTruthy();
    expect(run).toMatchObject({ crashes: 0, repairTotal: 0 });
    for (const obstacle of [workBarriers[4]!, bridgePillars[1]!]) {
      const run = airportRun(1, emptyRoad);
      Object.assign(run.van, { x: obstacle.x, z: obstacle.z + 5 });
      hold(run, up, 120);
      expect(run).toMatchObject({ crashes: 1, repairTotal: 20 });
    }
  });

  it('restarts an old day safely if the shuttle is on the new roundabout island', async () => {
    const game = createGame();
    const instance = await game.module.mount({ rng: new SeededRng(1) } as unknown as HostApi, DEFAULT_DESIGN);
    const save = instance.serialize();
    const run = save.data.run;
    Object.assign(run, { day: 3, priorAirportPeople: 72, airportPeople: 24, openingMoney: 32 });
    const valid = structuredClone(save);
    delete valid.data.run.roadLayoutVersion;
    instance.restore(valid);
    expect(game.state().run).toMatchObject({ day: 3, airportPeople: 24, van: START });

    delete run.roadLayoutVersion;
    Object.assign(run.van, { x: ROUNDABOUT.x, z: SOUTH - LANE, speed: 5 });
    instance.restore(save);
    expect(game.state().run).toMatchObject({
      day: 3, priorAirportPeople: 72, openingMoney: 32, airportPeople: 0,
      phase: 'requests', elapsedTicks: 0, van: { ...START, speed: 0 },
    });
  });
});

describe('airport navigation', () => {
  it('gives a left turn distance and keeps the same bend identity while approaching', () => {
    const route = {
      destination: 'airport' as const, inBay: false,
      points: [{ x: 0, z: 80 }, { x: 0, z: 0 }, { x: -10, z: -10 }, { x: -30, z: -10 }],
    };
    const instruction = routeInstruction(route);
    expect(instruction).toMatchObject({ arrow: '↰', action: 'Turn left', distance: 'in 80 m' });
    route.points[0]!.z = 30;
    expect(routeInstruction(route)).toMatchObject({ distance: 'in 30 m', turnAt: instruction.turnAt });
  });

  it('uses the industrial footprints for impacts and leaves the airport lanes clear', () => {
    for (const prop of [...airfieldFences, ...containers, ...fuelTanks, ...loadingDocks, ...parkedPlanes, ...parkedTrucks]) {
      expect(hitsCity(prop, 0.05)).toBe(true);
    }
    const tank = fuelTanks[0]!;
    expect(hitsCity({ x: tank.x - tank.radius - 0.2, z: tank.z }, 0.05)).toBe(false);
    expect(hitsCity({ x: tank.x - tank.radius + 0.2, z: tank.z }, 0.05)).toBe(true);
  });

  it('routes through the terminal from the loop and returns to pick-up after drop-off', () => {
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    loadPickup(run);
    Object.assign(run.van, { x: 130, z: SOUTH - LANE, yaw: -Math.PI / 2 });
    const approach = currentRoute(run)!;
    expect(approach.destination).toBe('airport');
    expect(approach.points.at(-1)).toBe(AIRPORT);
    expect(approach.points.some(({ x, z }) => x === 94 && z < SOUTH - 10)).toBe(true);
    expect(routeInstruction(approach)).toMatchObject({ arrow: '↱', action: 'Turn right', distance: 'in 20 m' });
    Object.assign(run.van, { x: 187, z: SOUTH - LANE, yaw: -Math.PI / 2 });
    const circle = currentRoute(run)!;
    expect(circle.points).toContain(roundaboutPaths[0][8]!);
    expect(routeInstruction(circle)).toMatchObject({
      action: 'At the roundabout, take the second exit', turnAt: roundaboutPaths[0].at(-1),
    });
    expect(hitsCity(terminal)).toBe(true);
    expect(hitsCity(tower)).toBe(true);
    for (const stop of ['pickup', 'hotel', 'airport'] as const) {
      const reachable = new Set<string>([stop]);
      for (const _ of roadGraph) {
        for (const { from, to } of roadGraph) if (reachable.has(from)) reachable.add(to);
      }
      expect([...reachable].sort()).toEqual(['airport', 'entrance', 'exit', 'hotel', 'pickup', 'roundaboutIn', 'roundaboutOut']);
    }
    for (const edge of roadGraph) {
      for (const [i, to] of edge.points.slice(1).entries()) {
        const from = edge.points[i]!;
        for (const t of [0, 0.25, 0.5, 0.75, 1]) {
          expect(hitsCity({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t })).toBe(false);
        }
      }
    }

    Object.assign(run.van, AIRPORT);
    expect(onBoard(run)).toBe(12);
    expect(currentRoute(run)?.inBay).toBe(true);
    hold(run, coast, 1);
    expect(onBoard(run)).toBe(0);
    expect(currentRoute(run)).toBeNull();
    acceptRequest(run, run.requests[0]!.slot);
    Object.assign(run.van, { yaw: -Math.PI / 2 });
    const returning = currentRoute(run)!;
    expect(returning.destination).toBe('pickup');
    expect(returning.points.some(({ x, z }) => x === 57 && z < SOUTH - 10)).toBe(true);
    expect(returning.points.at(-1)?.z).toBe(PICKUP.z);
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

  it('freezes driving and traffic in Help and preserves the menu it was opened from', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'pointer', actions });
    step({ help: true });
    step({ ride1: true });
    expect(game.state().run.phase).toBe('requests');
    step({ closeHelp: true });
    step({ ride1: true });
    step({ gas: true });
    const driving = structuredClone(game.state().run);
    step({ help: true });
    step({ gas: true });
    expect(game.state().run).toEqual(driving);
    step({ closeHelp: true });
    step({ gas: true });
    expect(game.state().run.elapsedTicks).toBe(driving.elapsedTicks + 1);

    step({ pause: true });
    step({ help: true });
    step({ closeHelp: true });
    expect(game.state()).toMatchObject({ paused: true, helpOpen: false });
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
    expect(onBoard(run)).toBe(0);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    loadPickup(run);
    Object.assign(run.van, { x: EAST - LANE, z: HOTEL.z - 30, yaw: Math.PI });
    expect(onBoard(run)).toBe(hotel!.passengers);
    expect(routeInstruction(currentRoute(run))).toEqual({ arrow: '↑', action: 'Continue straight', distance: 'for 30 m' });
    Object.assign(run.van, HOTEL);
    hold(run, coast, 1);
    expect(run).toMatchObject({ trips: 1, airportPeople: 0, hotelMoney: hotel!.pay });
    expect(onBoard(run)).toBe(0);
    const frozen = structuredClone(run);
    hold(run, gas, 60);
    expect(run).toEqual(frozen);
    acceptRequest(run, airport!.slot);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    loadPickup(run);
    Object.assign(run.van, AIRPORT);
    hold(run, coast, 10);
    expect(run).toMatchObject({ trips: 2, airportPeople: airport!.passengers, hotelMoney: hotel!.pay });
  });

  it('closes the day before awarding a drop-off on the expiry tick', () => {
    const run = airportRun(3);
    Object.assign(run.van, PICKUP);
    hold(run, coast, 1);
    loadPickup(run);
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
    loadPickup(run);
    Object.assign(run.van, AIRPORT);
    hold(run, coast, 1);
    expect(run).toMatchObject({ phase: 'freeDrive', trips: 1, airportPeople: 12 });
    hold(run, gas, 10);
    expect(run.van.speed).toBeGreaterThan(0);
    expect(run.elapsedTicks).toBeGreaterThan(12);
    run.elapsedTicks = run.durationTicks - 1;
    hold(run, coast, 1);
    expect(run.phase).toBe('complete');
    expect(shiftTime(run)).toBe('5:00 PM');
  });
});

function scriptedWeek(preferHotel: (run: RunState) => boolean, seed = 1, extraLoadingSeconds = 0) {
  let run = createRun(seed);
  let hotels = 0;
  let hotelPay = 0;
  const trips: { from: string; to: string; seconds: number }[] = [];
  while (true) {
    while (run.phase === 'requests') {
      const destination = preferHotel(run) ? 'hotel' : 'airport';
      const ride = run.requests.find((request) => request.destination === destination) ?? run.requests[0]!;
      const previousTrips = run.trips;
      const start = run.elapsedTicks;
      const from = start === 0 ? 'start' : inZone(run.van, HOTEL) ? 'hotel' : 'airport';
      driveRide(run, ride.slot, tuning, extraLoadingSeconds);
      expect(run.crashes, JSON.stringify({ seed, day: run.day, slot: ride.slot, van: run.van, trips, charge: run.lastCharge })).toBe(0);
      expect(run.ticketTotal, JSON.stringify({ seed, day: run.day, slot: ride.slot, trips, charge: run.lastCharge })).toBe(0);
      if (run.trips > previousTrips) {
        if (ride.destination === 'hotel') hotels++;
        trips.push({ from, to: ride.destination, seconds: Math.round((run.elapsedTicks - start) * FIXED_DT) });
      }
    }
    if (run.phase === 'freeDrive') hold(run, coast, run.durationTicks - run.elapsedTicks, tuning);
    hotelPay += run.hotelMoney;
    if (run.day === WEEK_DAYS) return { run, hotels, hotelPay, trips };
    run = advanceDay(run, tuning);
  }
}

describe('luggage and tips', () => {
  it('seeds varying bags and optional whole-dollar tips without changing the ride order', () => {
    const stops = Array.from({ length: 100 }, (_, seed) => createLoadingStop(seed, 2));
    expect(new Set(stops.map(({ bags }) => bags.length))).toEqual(new Set([2, 3, 4]));
    expect(new Set(stops.map(({ tip }) => tip))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    expect(stops[41]).toEqual(createLoadingStop(41, 2));
    for (const stop of stops) expect(new Set(stop.bags).size).toBe(stop.bags.length);
  });

  it('leaves bags from the seat, boards everyone and pays only the normal hotel fare', () => {
    const run = createRun(1, emptyRoad);
    acceptRequest(run, 1);
    const ride = structuredClone(run.active!);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    run.loading!.tip = 5;

    stepRun(run, { ...up, luggageShortcut: true }, emptyRoad);
    expect(run.loading).toMatchObject({ walker: null, loadedBags: [], boardingTick: run.elapsedTicks });
    expect(run.bagsLeftTick).toBe(run.elapsedTicks);
    expect(run.active).toEqual(ride);
    expect(onBoard(run)).toBe(0);
    hold(run, up, 30);
    expect(run.van.speed).toBe(0);
    hold(run, coast, 200);
    expect(run).toMatchObject({ phase: 'dropoff', loading: null, tips: 0, lastTip: null });
    expect(onBoard(run)).toBe(ride.passengers);

    stepRun(run, up, emptyRoad);
    expect(run.van.speed).toBeGreaterThan(0);
    Object.assign(run.van, HOTEL, { speed: 0 });
    stepRun(run, coast, emptyRoad);
    expect(run).toMatchObject({ hotelMoney: ride.pay, tips: 0, trips: 1 });
    expect(balance(run)).toBe(ride.pay);
  });

  it.each([null, 1])('reseats out of reach with carried bag %s and lets the driver finish loading for a tip', (carriedBag) => {
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    const stop = run.loading!;
    stop.tip = 4;
    stop.loadedBags = [0];
    stop.carriedBag = carriedBag;
    Object.assign(stop.walker!, { x: 11.5, z: run.van.z - 4.6 });
    expect(distance(stop.walker!, seatPosition(run.van))).toBeGreaterThan(3.75);

    stepRun(run, { ...coast, luggageShortcut: true }, emptyRoad);
    expect(stop).toMatchObject({ walker: null, carriedBag: null, loadedBags: [0], tip: 4 });
    expect(stop.boardingTick).toBeUndefined();
    expect(run.bagsLeftTick).toBeUndefined();
    stepRun(run, { ...coast, action: true }, emptyRoad);
    expect(stop.walker).not.toBeNull();
    while (stop.loadedBags.length < stop.bags.length) {
      Object.assign(stop.walker!, luggageTarget(stop, run.van).point);
      stepRun(run, { ...coast, action: true }, emptyRoad);
    }
    stepRun(run, { ...coast, luggageShortcut: true }, emptyRoad);
    expect(stop.walker).not.toBeNull();
    expect(stop.boardingTick).toBeUndefined();
    expect(run).toMatchObject({ tips: 4, lastTip: { amount: 4 } });
    loadPickup(run);
    expect(run).toMatchObject({ phase: 'dropoff', tips: 4 });
  });

  it('requires a new shortcut press after reseating, including after a snapshot restore', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'gamepad', actions });
    step({ ride1: true });
    Object.assign(game.state().run.van, PICKUP);
    step({});
    step({ action: true });
    step({ luggageShortcut: true });
    const snapshot = instance.net.snapshot();
    expect(game.state().run.loading?.walker).toBeNull();
    instance.net.applySnapshot(snapshot);

    for (let i = 0; i < 60; i++) step({ luggageShortcut: true });
    const run = game.state().run;
    expect(run.loading?.boardingTick).toBeUndefined();
    step({});
    step({ luggageShortcut: true });
    expect(run.loading?.boardingTick).toBe(run.elapsedTicks);
  });

  it('locks the van, keeps the clock running and bounds the walk beside the van', () => {
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    const parked = structuredClone(run.van);
    hold(run, gas, 30);
    expect(run.van).toEqual(parked);
    expect(run.loading?.walker).toBeNull();

    stepRun(run, { ...coast, action: true }, emptyRoad);
    const aligned = structuredClone(run.van);
    const stop = run.loading!;
    const walker = stop.walker!;
    walker.yaw = -Math.PI / 2;
    hold(run, { ...gas, up: true }, 120);
    expect(walker.x).toBeGreaterThan(run.van.x + 1);
    expect(run.van).toEqual(aligned);
    expect(run.elapsedTicks).toBe(152);
    expect(onBoard(run)).toBe(0);

    // Walk toward the rear, then toward the road and verify the kerb-side boundary.
    walker.yaw = Math.PI;
    hold(run, up, 180);
    expect(walker.z - run.van.z).toBeCloseTo(4.6);
    walker.yaw = -Math.PI / 2;
    hold(run, up, 180);
    expect(walker.x).toBeCloseTo(6.1);
    expect(stop.loadedBags).toEqual([]);
  });

  it('requires a fresh Action after reseating, boards progressively and restores mid-boarding', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'keyboard', actions });
    step({ ride1: true });
    const run = game.state().run;
    Object.assign(run.van, PICKUP);
    step({});
    step({ action: true });
    const stop = run.loading!;
    stop.loadedBags = [...stop.bags.keys()];
    Object.assign(stop.walker!, seatPosition(run.van));
    step({});
    step({ action: true });
    const parked = { ...run.van };
    for (let i = 0; i < 120; i++) step({ action: true, gas: true });
    expect(run).toMatchObject({ phase: 'loading', van: parked, loading: { walker: null } });
    expect(stop.boardingTick).toBeUndefined();
    expect(onBoard(run)).toBe(0);

    step({});
    step({ action: true });
    hold(run, gas, 100);
    expect(onBoard(run)).toBeGreaterThan(0);
    expect(onBoard(run)).toBeLessThan(run.active!.passengers);
    expect(run.van).toEqual(parked);
    const saved = instance.serialize();
    instance.restore(saved);
    const restored = game.state().run;
    expect(onBoard(restored)).toBe(onBoard(run));
    hold(restored, coast, 120);
    expect(restored).toMatchObject({ phase: 'dropoff', loading: null, van: parked });
    expect(onBoard(restored)).toBe(restored.active!.passengers);
    step({ up: true });
    expect(restored.van.speed).toBeGreaterThan(0);
  });

  it('supports easy reach without an aiming or timing requirement', () => {
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    const stop = run.loading!;
    const { point } = luggageTarget(stop, run.van);
    Object.assign(stop.walker!, { x: point.x - 3, z: point.z, yaw: Math.PI / 2 });
    stepRun(run, { ...coast, action: true }, emptyRoad);
    expect(stop.carriedBag).toBeNull();
    expect(stop.reachMiss?.message).toBe('Walk closer to a bag: walk forward, 3 m');
    stepRun(run, { ...coast, action: true, easierLuggage: true }, emptyRoad);
    expect(stop.carriedBag).not.toBeNull();
    expect(stop.loadedBags).toEqual([]);
  });

  it('picks and loads a later bag even when an earlier bag is also within reach', () => {
    const run = airportRun(1, emptyRoad);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    const stop = run.loading!;
    const index = stop.bags.length - 1;
    const point = bagPosition(run.van, index);
    Object.assign(stop.walker!, { x: point.x + 1, z: point.z, yaw: -Math.PI / 2 });
    hold(run, up, 25);
    expect(distance(stop.walker!, point)).toBeLessThan(0.1);
    expect(luggageTarget(stop, run.van).bagIndex).toBe(index);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    expect(stop.carriedBag).toBe(index);
    Object.assign(stop.walker!, luggageTarget(stop, run.van).point);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    expect(stop.loadedBags).toEqual([index]);
    Object.assign(stop.walker!, bagPosition(run.van, 0));
    stepRun(run, { ...coast, action: true }, emptyRoad);
    expect(stop.carriedBag).toBe(0);
  });

  it('migrates an old save with one loaded bag and one in hand', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const run = game.state().run;
    acceptRequest(run, 0);
    Object.assign(run.van, PICKUP);
    stepRun(run, coast, emptyRoad);
    stepRun(run, { ...coast, action: true }, emptyRoad);
    const saved = instance.serialize();
    const stop = saved.data.run.loading!;
    expect(saved.data).not.toHaveProperty('luggageShortcutHeld');
    Reflect.deleteProperty(stop, 'loadedBags');
    Reflect.deleteProperty(stop, 'carriedBag');
    Object.assign(stop, { loaded: 1, carrying: true });
    instance.restore(saved);
    expect(game.state().run.loading).toMatchObject({ bags: stop.bags, loadedBags: [0], carriedBag: 1 });
    game.step({ tick: 0, playerIndex: 0, source: 'keyboard', actions: { luggageShortcut: true } });
    expect(game.state().run.loading).toMatchObject({ loadedBags: [0], carriedBag: null, walker: null });
  });

  it('restores a carried bag, pays once on the last load and resets today’s earnings and bags', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(1) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'keyboard', actions });
    const legacy = instance.serialize();
    Object.assign(legacy.data.run, { day: 2, openingMoney: 20 });
    for (const key of ['tips', 'priorTips', 'lastTip', 'loading']) Reflect.deleteProperty(legacy.data.run, key);
    instance.restore(legacy);
    expect(game.state().run).toMatchObject({ tips: 0, priorTips: 0, loading: null });
    const run = game.state().run;
    run.priorTips = 7;
    step({ ride1: true });
    Object.assign(run.van, PICKUP);
    step({});
    step({ action: true });
    const stop = run.loading!;
    const originalBags = [...stop.bags];
    const seededTip = stop.tip;
    stop.tip = 4;

    Object.assign(stop.walker!, luggageTarget(stop, run.van).point);
    step({ action: true });
    expect(stop.carriedBag).toBeNull();
    step({});
    step({ action: true });
    expect(stop.carriedBag).not.toBeNull();
    const saved = instance.serialize();
    instance.restore(saved);
    const restored = game.state().run;
    const restoredStop = restored.loading!;
    expect(restoredStop.carriedBag).toBe(stop.carriedBag);
    while (restoredStop.loadedBags.length < restoredStop.bags.length) {
      Object.assign(restoredStop.walker!, luggageTarget(restoredStop, restored.van).point);
      step({});
      step({ action: true });
    }
    expect(restored).toMatchObject({ tips: 4, phase: 'loading', lastTip: { amount: 4 } });
    expect(balance(restored)).toBe(24);
    step({ action: true, gas: true });
    expect(restored).toMatchObject({ tips: 4, phase: 'loading', van: { speed: 0 } });
    step({ restart: true });
    const restarted = game.state().run;
    expect(restarted).toMatchObject({ priorTips: 7, tips: 0, lastTip: null, loading: null });
    expect(balance(restarted)).toBe(20);
    step({ ride1: true });
    Object.assign(restarted.van, PICKUP);
    step({});
    expect(restarted.loading).toMatchObject({ bags: originalBags, tip: seededTip, loadedBags: [], carriedBag: null });
  });
});

describe('signals and charges', () => {
  const northbound = signals.find(({ corner, lane }) => corner === 1 && lane === 0)!;
  const ticks = (seconds: number) => Math.round(seconds / FIXED_DT);
  const phaseTime = (seconds: number) => ticks(seconds - northbound.corner * 6);

  it('cycles on fixed ticks and exposes the facing signal before the braking distance', () => {
    expect(lightAt(northbound, phaseTime(18) - 1)).toBe('green');
    expect(lightAt(northbound, phaseTime(18))).toBe('amber');
    expect(lightAt(northbound, phaseTime(20) - 1)).toBe('amber');
    expect(lightAt(northbound, phaseTime(20))).toBe('red');
    expect(lightAt(northbound, phaseTime(25))).toBe('green');
    const pose = { x: LANE, z: northbound.line.z + 60, yaw: 0 };
    expect(lightAhead(pose, phaseTime(21))).toEqual({ distance: 58, light: 'red' });
    expect(lightAhead({ ...pose, yaw: Math.PI }, phaseTime(21))).toBeUndefined();
  });

  it.each(['green', 'amber', 'red'] as const)('charges once only when crossing on %s', (light) => {
    const settings = { ...emptyRoad, 'money.ticket': 23 };
    const run = createRun(1, settings, 1, { openingMoney: 10 });
    acceptRequest(run, 0);
    run.elapsedTicks = phaseTime({ green: 16, amber: 19, red: 21 }[light]);
    Object.assign(run.van, { x: LANE, z: northbound.line.z + 2.05, speed: 8 });
    hold(run, coast, 50, settings);
    expect(run.ticketTotal).toBe(light === 'red' ? 23 : 0);
    expect(run.crashes).toBe(0);
    expect(balance(run)).toBe(light === 'red' ? 0 : 10);
    expect(amountOwed(run)).toBe(light === 'red' ? 13 : 0);
  });

  it.each([0, 1] as const)('queues two cars at a red and releases them on green in lane %i', (lane) => {
    const settings = { ...tuning, 'traffic.count': 2, 'traffic.variation': 0 };
    const run = airportRun(1);
    const stop = trafficStops[lane]!.find(({ signal }) => signal.corner === 1)!;
    const direction = lane === 0 ? 1 : -1;
    Object.assign(run.traffic[0]!, { lane, progress: stop.progress - direction * 3 });
    Object.assign(run.traffic[1]!, { lane, progress: stop.progress - direction * 9 });
    run.elapsedTicks = phaseTime(21);
    hold(run, coast, ticks(2), settings);
    expect(run.traffic[0]!.progress).toBeCloseTo(stop.progress);
    const spacing = (run.traffic[0]!.progress - run.traffic[1]!.progress) * direction;
    expect(spacing).toBeGreaterThanOrEqual(2 * carRadius);
    expect(spacing).toBeLessThan(4);
    hold(run, coast, ticks(3), settings);
    expect((run.traffic[1]!.progress - stop.progress) * direction).toBeGreaterThan(0);
    expect(run.crashes).toBe(0);
  });

  it('carries the unpaid part of repairs through the day, restart and weekly settlement', () => {
    const settings = { ...emptyRoad, 'money.repair': 132 };
    const run = createRun(1, settings, 4, { openingMoney: 12, priorAirportPeople: AIRPORT_QUOTA });
    acceptRequest(run, 0);
    run.van.yaw = -Math.PI / 2;
    hold(run, gas, 250, settings);
    expect(run.crashes).toBe(1);
    expect(balance(run)).toBe(0);
    expect(amountOwed(run)).toBe(120);
    run.elapsedTicks = run.durationTicks - 1;
    stepRun(run, coast, settings);
    let next = advanceDay(run, settings);
    next = restartDay(next, settings);
    expect(next).toMatchObject({ day: WEEK_DAYS, repairTotal: 0, priorRepairTotal: 132 });
    expect(amountOwed(next)).toBe(120);
    acceptRequest(next, 0);
    next.elapsedTicks = next.durationTicks - 1;
    stepRun(next, coast, settings);
    expect(next.settlement).toEqual({ bill: 450, owed: 70, cashLeft: 0 });
    expect(advanceDay(next, settings)).toMatchObject({ week: 2, carriedShortfall: 70, priorRepairTotal: 0 });
  });
});

describe('work week', () => {
  it.each([[2, 240], [3, 240], [4, 240], [5, 240]])('delivers %i seed’s measured airport total of %i', (seed, passengers) => {
    const { run } = scriptedWeek(() => false, seed);
    expect(weeklyPassengers(run)).toBe(passengers);
    expect(weekOutcome(run)).toBe('met');
  });

  it('reaches the quota with margin on default roads and pays once at the end of day five', () => {
    const { run, hotels, hotelPay } = scriptedWeek(() => false);
    expect(weeklyPassengers(run)).toBe(AIRPORT_QUOTA * 1.2);
    expect(hotels).toBe(3);
    expect(weekOutcome(run)).toBe('met');
    const net = hotelPay + run.priorTips + run.tips + WEEK_BONUS - tuning['week.livingbill'] - run.priorRepairTotal - run.repairTotal;
    expect(balance(run)).toBe(net);
    const next = advanceDay(run, tuning);
    expect(next).toMatchObject({ week: 2, day: 1, phase: 'requests' });
    expect(weeklyPassengers(next)).toBe(0);
    expect(balance(next)).toBe(net);
    expect(advanceDay(next, tuning)).toBe(next);
  });

  it('can trade an airport ride for a hotel ride and can miss with longer loading stops', () => {
    const airportFirst = scriptedWeek(() => false);
    const mixed = scriptedWeek((run) => run.day === 1 && run.trips === 0);
    const hotelFirst = scriptedWeek(() => true);
    const slower = scriptedWeek(() => true, 1, 22);
    expect(mixed.hotels).toBe(4);
    expect(weeklyPassengers(mixed.run)).toBe(228);
    expect(weekOutcome(mixed.run)).toBe('met');
    expect(hotelFirst.hotels).toBe(5);
    expect(weeklyPassengers(hotelFirst.run)).toBe(216);
    expect(weeklyPassengers(slower.run)).toBeLessThan(AIRPORT_QUOTA);
    expect(weekOutcome(slower.run)).toBe('missed');

    const trips = [...airportFirst.trips, ...mixed.trips, ...hotelFirst.trips];
    const routes = [
      ['start', 'airport'], ['airport', 'airport'], ['start', 'hotel'], ['airport', 'hotel'], ['hotel', 'airport'],
    ] as const;
    expect(routes.map(([from, to]) => {
      const seconds = trips.filter((trip) => trip.from === from && trip.to === to).map((trip) => trip.seconds);
      return [Math.min(...seconds), Math.max(...seconds)];
    })).toEqual([[79, 108], [84, 125], [49, 68], [64, 70], [118, 158]]);
    const { run, hotelPay } = slower;
    expect(run.settlement).toEqual({
      bill: 450, owed: 450 - hotelPay - run.priorTips - run.tips + run.priorRepairTotal + run.repairTotal, cashLeft: 0,
    });
    expect(advanceDay(run, tuning)).toBe(run);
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
