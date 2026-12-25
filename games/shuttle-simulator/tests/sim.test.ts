import { FIXED_DT, SeededRng } from '@gm/sdk/core';
import type { ActionFrame, HostApi } from '@ogm/contracts';
import { describe, expect, it } from 'vitest';

import { AIRPORT, EAST, LANE, NORTH, PICKUP, SOUTH, clamp, distance, hitsCity, type Point } from '../src/city.js';
import { createGame } from '../src/game.js';
import { createRun, routeHint, stepRun, trafficPoses, type DriveInput, type RunState } from '../src/sim.js';
import { DEFAULT_DESIGN, levelDesignSchema } from '../src/tuning.js';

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

function scriptedRun(seed: number) {
  const state = createRun(seed);
  const course = [
    { x: LANE, z: PICKUP.z, stop: true, pace: 15 },
    { x: LANE, z: NORTH + 10, pace: 16.5 },
    { x: 8, z: NORTH + LANE, pace: 9 },
    { x: EAST - 10, z: NORTH + LANE, pace: 16.5 },
    { x: EAST - LANE, z: NORTH + 8, pace: 9 },
    { x: EAST - LANE, z: SOUTH - 10, pace: 16.5 },
    { x: EAST - 8, z: SOUTH - LANE, pace: 9 },
    { x: AIRPORT.x, z: SOUTH - LANE, stop: true, pace: 16.5 },
  ];
  let waypoint = 0;
  let passing = 0;

  for (let tick = 0; tick < 90 * 60; tick++) {
    const goal = course[waypoint]!;
    const { van } = state;
    const gap = distance(van, goal);
    if (!goal.stop && gap < 4.5) waypoint++;
    if (waypoint === 0 && state.phase === 'airport') waypoint++;
    if (state.phase === 'complete') return state;

    const remaining = distance(van, course[waypoint]!);
    const target = course[waypoint]!;
    const slowFor = target.stop ? 0 : target.pace;
    const speed = Math.min(target.pace, Math.sqrt(slowFor ** 2 + 2 * 7 * Math.max(0, remaining - 1.5)));
    const dx = target.x - van.x;
    const dz = target.z - van.z;
    const aim = { ...target };
    if (!target.stop && target.pace > 10 && remaining > 18) {
      const cos = Math.cos(van.yaw);
      const sin = Math.sin(van.yaw);
      const trafficAhead = trafficPoses(state, tuning).some((car) => {
        const x = car.x - van.x;
        const z = car.z - van.z;
        return x * sin - z * cos > 0 && x * sin - z * cos < 26 &&
          Math.abs(x * cos + z * sin) < 3 && Math.cos(car.yaw - van.yaw) > 0;
      });
      if (trafficAhead) passing = 110;
      if (passing > 0) {
        // Aim to the oncoming side of the centre line until clear of the slower car.
        aim.x = van.x + (dx / remaining) * 15 + (dz / remaining) * 6.5;
        aim.z = van.z + (dz / remaining) * 15 - (dx / remaining) * 6.5;
      }
    } else passing = 0;
    if (passing > 0) passing--;
    stepRun(state, {
      ...coast,
      steer: turnToward(state, aim),
      gas: van.speed < speed - 0.2,
      down: van.speed > speed + 0.3,
    }, tuning);
  }
  return state;
}

describe('fixed-step shuttle run', () => {
  it('lets a scripted driver pick up, navigate moving traffic and finish in the target time', () => {
    const run = scriptedRun(1);
    expect(run, JSON.stringify({ van: run.van, crashes: run.crashes, leg: run.leg })).toMatchObject({
      phase: 'complete', leg: 3, bestTicks: run.elapsedTicks,
    });
    expect(run.elapsedTicks / 60).toBeGreaterThanOrEqual(60);
    expect(run.elapsedTicks / 60).toBeLessThanOrEqual(90);
    expect(run.crashes).toBeLessThanOrEqual(3);
    expect(scriptedRun(1)).toEqual(run);
  });

  it('holds cruise below top speed, accelerates harder with Gas, and eases back to cruise', () => {
    const cruising = createRun(1);
    const boosting = createRun(1);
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
    const run = createRun(1);
    hold(run, coast, 60);
    expect(run.elapsedTicks).toBe(0);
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
    const run = createRun(1);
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
    const run = createRun(1);
    const braking = { up: true, down: true, gas: true, brake: true, steer: 1 };
    hold(run, braking, 10);
    expect(run).toMatchObject({ phase: 'ready', elapsedTicks: 0, van: { speed: 0 } });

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
    const run = createRun(1);
    for (const phase of ['pickup', 'airport'] as const) {
      run.phase = phase;
      for (const speed of [3, -3]) {
        Object.assign(run.van, phase === 'pickup' ? PICKUP : AIRPORT, { speed });
        expect(routeHint(run)).toBe('In bay. Hold Brake to stop.');
      }
    }
  });

  it('requires stopping at pick-up and visiting it before the airport can finish a run', () => {
    const run = createRun(1);
    hold(run, gas, 60);
    Object.assign(run.van, AIRPORT, { speed: 0 });
    hold(run, coast, 1);
    expect(run.phase).toBe('pickup');
    Object.assign(run.van, PICKUP, { speed: 5 });
    hold(run, coast, 1);
    expect(run.phase).toBe('pickup');
    run.van.speed = 0;
    hold(run, coast, 1);
    expect(run.phase).toBe('airport');
    Object.assign(run.van, AIRPORT, { speed: 0 });
    hold(run, coast, 1);
    expect(run.phase).toBe('complete');
    const finished = structuredClone(run);
    hold(run, gas, 60);
    expect(run).toEqual(finished);
  });

  it('counts one wall contact and can back away without resetting', () => {
    const run = createRun(1);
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
    const run = createRun(1);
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

  it('keeps traffic deterministic and applies tuning to active cars and van speed', () => {
    const a = createRun(23);
    const b = createRun(23);
    const spawn = trafficPoses(a, tuning);
    expect(trafficPoses(b, tuning)).toEqual(spawn);
    expect(trafficPoses(createRun(24), tuning)).not.toEqual(spawn);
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
    const van = game.state().run.van;

    holdStick(0.06, -0.08);
    expect(game.state().run.phase).toBe('ready');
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

  it('applies tuning live, suspends the run, and restarts with the best time and seed', async () => {
    const game = createGame();
    const host = { rng: new SeededRng(42) } as unknown as HostApi;
    const instance = await game.module.mount(host, DEFAULT_DESIGN);
    const step = (actions: ActionFrame['actions']) => game.step({ tick: 0, playerIndex: 0, source: 'keyboard', actions });
    expect(instance.applyDesign(levelDesignSchema.parse({ globals: { 'van.topspeed': 10 } }), [])).toBe('live');
    expect(game.tuning()['van.topspeed']).toBe(10);
    expect(game.tuning()['van.cruisefraction']).toBe(0.75);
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
    save.data.run.bestTicks = 3910;
    instance.restore(save);
    step({ restart: true });
    expect(game.state().run).toEqual(createRun(42, 3910));
    step({ restart: true, gas: true });
    expect(game.state().run.elapsedTicks).toBe(1);
  });
});
