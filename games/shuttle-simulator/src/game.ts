import type { ActionFrame, GameModule } from '@ogm/contracts';

import { migrateTrafficProgress, onRoad } from './city.js';
import { manifest, rideActions } from './manifest.js';
import { acceptRequest, advanceDay, createRun, isDriving, restartDay, ROAD_LAYOUT_VERSION, settleWeek, stepRun, weekOutcome, type RunState } from './sim.js';
import { controls, DEFAULT_DESIGN, levelDesignSchema, type LevelDesign } from './tuning.js';

interface GameSave {
  run: RunState;
  paused: boolean;
  helpOpen?: boolean;
  confirmingRestart: boolean;
  pauseHeld: boolean;
  restartHeld: boolean;
  actionHeld?: boolean;
  luggageShortcutHeld?: boolean;
  easierLuggage?: boolean;
}

function newSave(seed: number, design = DEFAULT_DESIGN): GameSave {
  return { run: createRun(seed, design.globals), paused: false, confirmingRestart: false, pauseHeld: false, restartHeld: false };
}

export function createGame() {
  let state = newSave(1);
  let design = DEFAULT_DESIGN;

  function restore(data: GameSave) {
    state = structuredClone(data);
    const legacyRoads = state.run.roadLayoutVersion === undefined;
    if (state.run.week === undefined) {
      state.run = { ...createRun(state.run.seed, design.globals, state.run.day), ...state.run, week: 1 };
    }
    state.run.carriedShortfall ??= 0;
    state.run.settlement ??= null;
    state.run.priorUnpaidCharges ??= 0;
    state.run.priorRepairTotal ??= 0;
    state.run.cashSpent ??= 0;
    state.run.repairTotal ??= 0;
    state.run.ticketTotal ??= 0;
    state.run.lastCharge ??= null;
    state.run.loading ??= null;
    if (state.run.loading && state.run.loading.loadedBags === undefined) {
      // Schema 1 originally stored a loaded prefix and the next bag as a boolean.
      const { loaded, carrying, ...stop } = state.run.loading as unknown as
        Omit<NonNullable<RunState['loading']>, 'loadedBags' | 'carriedBag'> & { loaded: number; carrying: boolean };
      state.run.loading = {
        ...stop,
        loadedBags: stop.bags.slice(0, loaded).map((_, index) => index),
        carriedBag: carrying ? loaded : null,
      };
    }
    state.run.tips ??= 0;
    state.run.priorTips ??= 0;
    state.run.lastTip ??= null;
    if (legacyRoads) {
      if (!onRoad(state.run.van)) state.run = restartDay(state.run, design.globals);
      else {
        for (const car of state.run.traffic) car.progress = migrateTrafficProgress(car.lane, car.progress);
        state.run.roadLayoutVersion = ROAD_LAYOUT_VERSION;
      }
    }
    settleWeek(state.run, design.globals);
  }

  const module: GameModule<LevelDesign, GameSave> = {
    manifest,
    designSchema: levelDesignSchema,
    controls,
    async mount(host, initialDesign, save) {
      design = initialDesign;
      if (save) restore(save.data);
      else state = newSave(host.rng.seed(), design);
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
          restore(save.data);
        },
        net: {
          spawn() {},
          despawn() {},
          snapshot: () => ({ tick: state.run.elapsedTicks, state: structuredClone(state) }),
          applySnapshot(snapshot) {
            restore(snapshot.state as GameSave);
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
      const { direction, up, down, left, right, gas, brake, pause, restart, action, luggageShortcut } = frame?.actions ?? {};
      const restartPressed = restart === true && !state.restartHeld;
      const pausePressed = pause === true && !state.pauseHeld;
      const actionPressed = action === true && !state.actionHeld;
      const luggageShortcutPressed = luggageShortcut === true && !state.luggageShortcutHeld;
      state.actionHeld = action === true;
      if (luggageShortcut === true) state.luggageShortcutHeld = true;
      else delete state.luggageShortcutHeld;
      state.restartHeld = restart === true;
      state.pauseHeld = pause === true;
      if (state.helpOpen) {
        if (frame?.actions.toggleLuggageReach === true) state.easierLuggage = !state.easierLuggage;
        if (pausePressed || frame?.actions.closeHelp === true) state.helpOpen = false;
        return;
      }
      if (frame?.actions.help === true && !state.confirmingRestart) {
        state.helpOpen = true;
        return;
      }
      if (state.confirmingRestart) {
        if (frame?.actions.confirmRestart === true) {
          state = { ...newSave(state.run.seed, design), easierLuggage: state.easierLuggage ?? false };
        } else if (frame?.actions.cancelRestart === true) {
          state.confirmingRestart = false;
        }
        return;
      }
      if (frame?.actions.restartRun === true) {
        state.confirmingRestart = true;
        return;
      }
      if (restartPressed && !weekOutcome(state.run)) {
        state.run = restartDay(state.run, design.globals);
        state.paused = false;
        return;
      }
      if (pausePressed && isDriving(state.run)) {
        state.paused = !state.paused;
        return;
      }
      if (state.paused) return;
      if (state.run.phase === 'complete') {
        if (frame?.actions.nextDay === true) state.run = advanceDay(state.run, design.globals);
        return;
      }
      if (state.run.phase === 'requests') {
        const slot = rideActions.findIndex((action) => frame?.actions[action] === true);
        acceptRequest(state.run, slot);
        return;
      }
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
        action: actionPressed,
        luggageShortcut: luggageShortcutPressed,
        easierLuggage: state.easierLuggage ?? false,
        stride: up === true || down === true
          ? Number(up === true) - Number(down === true)
          : Math.abs(y) > 0.14 ? -y : 0,
      }, design.globals);
    },
  };
}
