import { InstancedMesh, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { AIRPORT, PICKUP } from '../src/city.js';
import { bagPosition, luggageTarget, seatPosition } from '../src/luggage.js';
import { createScene } from '../src/scene.js';
import { acceptRequest, createRun, stepRun } from '../src/sim.js';
import { DEFAULT_DESIGN } from '../src/tuning.js';

describe('driver view', () => {
  it.each([0, Math.PI / 2, -Math.PI / 2])('rides in the left seat at yaw %s', (yaw) => {
    const view = createScene();
    try {
      const run = createRun(1);
      Object.assign(run.van, { x: 7, z: 60, yaw, speed: 12, steering: 0.8 });
      view.sync(run, DEFAULT_DESIGN.globals);

      const forward = new Vector3(Math.sin(yaw), 0, -Math.cos(yaw));
      const left = new Vector3(-Math.cos(yaw), 0, -Math.sin(yaw));
      const eye = view.camera.getWorldPosition(new Vector3()).sub(new Vector3(7, 0, 60));
      expect(eye.dot(left)).toBeCloseTo(0.4125);
      expect(eye.dot(forward)).toBeCloseTo(0.55);
      expect(eye.y).toBeCloseTo(1.63);

      const direction = view.camera.getWorldDirection(new Vector3());
      expect(direction.dot(forward)).toBeCloseTo(Math.cos(Math.PI / 30));
      expect(direction.dot(left)).toBeCloseTo(0);
      expect(direction.y).toBeCloseTo(-Math.sin(Math.PI / 30));
    } finally {
      view.dispose();
    }
  });

  it('shows exactly the boarded riders and clears the mirror when the ride ends', () => {
    const view = createScene();
    try {
      const run = createRun(1);
      acceptRequest(run, 0);
      const riderMeshes = view.scene.getObjectByName('mirror-riders') as InstancedMesh;
      const sync = () => view.sync(run, DEFAULT_DESIGN.globals);
      sync();
      expect(riderMeshes.count).toBe(0);
      run.phase = 'dropoff';
      for (const passengers of [1, 3, 12]) {
        run.active!.passengers = passengers;
        sync();
        expect(riderMeshes.count).toBe(passengers * 2);
      }
      run.phase = 'freeDrive';
      sync();
      expect(riderMeshes.count).toBe(0);
    } finally {
      view.dispose();
    }
  });

  it.each([[320, 568], [667, 375]])('draws the kerb-side view and target at %sx%s', (width, height) => {
    const view = createScene(() => true);
    try {
      const knobs = DEFAULT_DESIGN.globals;
      const run = createRun(1);
      const coast = { steer: 0, up: false, down: false, gas: false, brake: false };
      acceptRequest(run, 0);
      Object.assign(run.van, PICKUP);
      stepRun(run, coast, knobs);
      stepRun(run, { ...coast, action: true }, knobs);
      view.resize(width, height);
      view.sync(run, knobs);
      const stop = run.loading!;
      const marker = view.scene.getObjectByName('luggage-target')!;
      const exterior = view.scene.getObjectByName('shuttle-exterior')!;
      const hatch = view.scene.getObjectByName('fallback-luggage-door')!;
      const cockpit = view.scene.getObjectByName('driver-cockpit')!;
      expect(exterior.visible).toBe(true);
      expect(hatch.rotation.x).toBeGreaterThan(1);
      expect(cockpit.visible).toBe(false);
      expect(view.scene.getObjectByName('rear-view-mirror')?.visible).toBe(false);
      const { x, z } = stop.walker!;
      expect(view.camera.getWorldPosition(new Vector3()).toArray()).toEqual([x, 1.63, z]);
      const projected = marker.getWorldPosition(new Vector3()).project(view.camera);
      expect(Math.abs(projected.x)).toBeLessThan(0.8);
      expect(Math.abs(projected.y)).toBeLessThan(0.8);
      expect(projected.z).toBeLessThan(1);

      const later = stop.bags.length - 1;
      const laterPosition = bagPosition(run.van, later);
      const cases = view.scene.getObjectByName('pickup-luggage')!.children;
      const held = view.camera.getObjectByName('carried-luggage')!.children;
      Object.assign(stop.walker!, laterPosition);
      view.sync(run, knobs);
      expect(marker.position).toMatchObject(laterPosition);
      stepRun(run, { ...coast, action: true }, knobs);
      view.sync(run, knobs);
      expect(cases[stop.bags[later]!]!.visible).toBe(false);
      expect(cases[stop.bags[0]!]!.visible).toBe(true);
      expect(held.filter((bag) => bag.visible)).toEqual([held[stop.bags[later]!]!]);
      Object.assign(stop.walker!, luggageTarget(stop, run.van).point);
      stepRun(run, { ...coast, action: true }, knobs);
      view.sync(run, knobs);
      expect(cases[stop.bags[later]!]!.visible).toBe(false);
      expect(cases[stop.bags[0]!]!.position).toMatchObject(bagPosition(run.van, 0));
      expect(held.some((bag) => bag.visible)).toBe(false);

      // Exercise the hatch and camera after the last load.
      Object.assign(stop.walker!, seatPosition(run.van));
      stop.loadedBags = [...stop.bags.keys()];
      view.sync(run, knobs);
      expect(marker.position.x).toBe(luggageTarget(stop, run.van).point.x);
      expect(hatch.rotation.x).toBe(0);
      stepRun(run, { ...coast, action: true }, knobs);
      view.sync(run, knobs);
      expect(cockpit.visible).toBe(true);
      expect(marker.visible).toBe(false);
      expect(exterior.visible).toBe(false);
    } finally {
      view.dispose();
    }
  });

  it('returns a carried bag to the kerb and clears the luggage scene after skipped boarding', () => {
    const view = createScene();
    try {
      const knobs = DEFAULT_DESIGN.globals;
      const run = createRun(1);
      const coast = { steer: 0, up: false, down: false, gas: false, brake: false };
      acceptRequest(run, 0);
      Object.assign(run.van, PICKUP);
      stepRun(run, coast, knobs);
      stepRun(run, { ...coast, action: true }, knobs);
      Object.assign(run.loading!.walker!, bagPosition(run.van, 0));
      stepRun(run, { ...coast, action: true }, knobs);
      const kerbBags = view.scene.getObjectByName('pickup-luggage')!.children;
      const heldBags = view.camera.getObjectByName('carried-luggage')!.children;
      const marker = view.scene.getObjectByName('luggage-target')!;
      const bag = kerbBags[run.loading!.bags[0]!]!;
      stepRun(run, { ...coast, luggageShortcut: true }, knobs);
      view.sync(run, knobs);
      expect(bag.visible).toBe(true);
      expect(bag.position).toMatchObject(bagPosition(run.van, 0));
      expect(heldBags.some((item) => item.visible)).toBe(false);
      expect(marker.visible).toBe(false);

      stepRun(run, { ...coast, luggageShortcut: true }, knobs);
      view.sync(run, knobs);
      expect(bag.position).toMatchObject(bagPosition(run.van, 0));
      for (let i = 0; i < 200; i++) stepRun(run, { ...coast, up: true }, knobs);
      expect(run.phase).toBe('dropoff');
      view.sync(run, knobs);
      expect(kerbBags.some((item) => item.visible)).toBe(false);
      expect(heldBags.some((item) => item.visible)).toBe(false);
      expect(marker.visible).toBe(false);
    } finally {
      view.dispose();
    }
  });

  it.each([[320, 568], [667, 375]])('frames animated boarding at %sx%s', (width, height) => {
    const view = createScene();
    try {
      const knobs = DEFAULT_DESIGN.globals;
      const run = createRun(1);
      const coast = { steer: 0, up: false, down: false, gas: false, brake: false };
      acceptRequest(run, 0);
      Object.assign(run.van, PICKUP);
      stepRun(run, coast, knobs);
      stepRun(run, { ...coast, action: true }, knobs);
      const stop = run.loading!;
      stop.loadedBags = [...stop.bags.keys()];
      Object.assign(stop.walker!, seatPosition(run.van));
      stepRun(run, { ...coast, action: true }, knobs);
      stepRun(run, { ...coast, action: true }, knobs);
      view.resize(width, height);
      view.sync(run, knobs);
      const rider = view.scene.getObjectByName('pickup-passenger-1')!;
      const initialX = rider.position.x;
      const door = view.scene.getObjectByName('passenger-door')!;
      const closed = door.position.z;
      for (let i = 0; i < 45; i++) stepRun(run, coast, knobs);
      view.sync(run, knobs);
      expect(rider.position.x).toBeLessThan(initialX);
      expect(door.position.z).toBeLessThan(closed - 1);
      for (const object of [rider, door]) {
        const projected = object.getWorldPosition(new Vector3()).project(view.camera);
        expect(Math.abs(projected.x)).toBeLessThan(0.8);
        expect(Math.abs(projected.y)).toBeLessThan(0.85);
        expect(projected.z).toBeLessThan(1);
      }

      for (let i = 0; i < 150; i++) stepRun(run, coast, knobs);
      view.sync(run, knobs);
      expect(view.scene.getObjectByName('pickup-passengers')!.visible).toBe(false);
      expect(view.scene.getObjectByName('driver-cockpit')!.visible).toBe(true);
    } finally {
      view.dispose();
    }
  });

  it('paints chevrons above the active lane and points them toward pick-up', () => {
    const view = createScene();
    try {
      const run = createRun(1);
      acceptRequest(run, 0);
      view.sync(run, DEFAULT_DESIGN.globals);
      const marks = view.scene.getObjectByName('route-chevrons') as InstancedMesh;
      expect(marks.count).toBeGreaterThan(3);
      const matrix = new Matrix4();
      marks.getMatrixAt(0, matrix);
      const tip = new Vector3(0, 0, -0.64).applyMatrix4(matrix);
      const tail = new Vector3(0, 0, 0.55).applyMatrix4(matrix);
      expect(tip.x).toBeCloseTo(run.van.x);
      expect(tip.y).toBeGreaterThan(0);
      expect(tip.z).toBeLessThan(tail.z);
      run.active = null;
      view.sync(run, DEFAULT_DESIGN.globals);
      expect(marks.count).toBe(0);
    } finally {
      view.dispose();
    }
  });

  it.each([[1280, 720], [390, 844], [320, 568], [844, 390], [667, 375]])(
    'projects bay labels ahead of the driver at %sx%s',
    (width, height) => {
      const view = createScene();
      try {
        view.resize(width, height);
        const run = createRun(1);
        acceptRequest(run, 0);
        const pickup = view.sync(run, DEFAULT_DESIGN.globals).pickup;
        expect(pickup?.x).toBeGreaterThan(50);
        expect(pickup?.y).toBeLessThan(50);

        run.phase = 'dropoff';
        Object.assign(run.van, { x: 104, z: AIRPORT.z, yaw: -Math.PI / 2 });
        const airport = view.sync(run, DEFAULT_DESIGN.globals).airport;
        expect(airport?.x).toBeGreaterThan(50);
        expect(airport?.y).toBeLessThan(50);

        run.active = run.requests.find(({ destination }) => destination === 'hotel')!;
        Object.assign(run.van, { x: 206.6, z: -72, yaw: Math.PI });
        const hotel = view.sync(run, DEFAULT_DESIGN.globals).hotel;
        expect(hotel?.x).toBeGreaterThan(50);
        expect(hotel?.y).toBeLessThan(50);
      } finally {
        view.dispose();
      }
    },
  );
});
