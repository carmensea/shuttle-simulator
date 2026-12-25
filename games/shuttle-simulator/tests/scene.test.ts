import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';

import { createScene } from '../src/scene.js';
import { acceptRequest, createRun } from '../src/sim.js';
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
        Object.assign(run.van, { x: 60, z: 106.6, yaw: -Math.PI / 2 });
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
