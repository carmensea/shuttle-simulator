import type { ActionFrame, GameModule } from '@ogm/contracts';

import { manifest } from './manifest.js';
import { createRun, stepRun, type RunState } from './sim.js';
import { controls, DEFAULT_DESIGN, levelDesignSchema, type LevelDesign } from './tuning.js';

interface GameSave {
  run: RunState;
  paused: boolean;
  pauseHeld: boolean;
  restartHeld: boolean;
}

function newSave(seed: number): GameSave {
  return { run: createRun(seed), paused: false, pauseHeld: false, restartHeld: false };
}

export function createGame() {
  let state = newSave(1);
  let design = DEFAULT_DESIGN;

  const module: GameModule<LevelDesign, GameSave> = {
    manifest,
    designSchema: levelDesignSchema,
    controls,
    async mount(host, initialDesign, save) {
      design = initialDesign;
      state = save ? structuredClone(save.data) : newSave(host.rng.seed());
      return {
        pause() {},
        resume() {},
        dispose() {},
        applyDesign(next) {
          design = next;
          return 'live';
        },
        serialize: () => ({ saveSchemaVersion: 1, data: structuredClone(state) }),
        restore(save) {
          state = structuredClone(save.data);
        },
        net: {
          spawn() {},
          despawn() {},
          snapshot: () => ({ tick: state.run.elapsedTicks, state: structuredClone(state) }),
          applySnapshot(snapshot) {
            state = structuredClone(snapshot.state as GameSave);
          },
          hud: () => ({ crashes: state.run.crashes }),
        },
      };
    },
  };

  return {
    module,
    state: () => state,
    tuning: () => design.globals,
    step(frame?: ActionFrame) {
      const { direction, up, down, left, right, gas, brake, pause, restart } = frame?.actions ?? {};
      const restartPressed = restart === true && !state.restartHeld;
      const pausePressed = pause === true && !state.pauseHeld;
      state.restartHeld = restart === true;
      state.pauseHeld = pause === true;
      if (restartPressed) {
        state.run = createRun(state.run.seed, state.run.bestTicks);
        state.paused = false;
        return;
      }
      if (pausePressed && state.run.phase !== 'complete') {
        state.paused = !state.paused;
        return;
      }
      if (state.paused) return;
      const stick = typeof direction === 'object' ? direction : undefined;
      const touch = frame?.source === 'touch';
      const x = stick?.x ?? 0;
      const y = stick?.y ?? 0;
      // Filter touch wobble without changing physical stick or button inputs.
      const steer = touch ? Math.sign(x) * Math.max(0, Math.abs(x) - 0.12) / 0.88 : x;
      stepRun(state.run, {
        steer: left === true || right === true ? Number(right === true) - Number(left === true) : steer,
        up: up === true || y < -0.14,
        down: down === true || y > (touch ? 0.30 : 0.14),
        gas: gas === true,
        brake: brake === true,
      }, design.globals);
    },
  };
}
