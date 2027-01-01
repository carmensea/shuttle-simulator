import { boot, type RuntimeImpl } from '@gm/sdk/core';
import { pickTier } from '@gm/sdk/assets';
import { createRenderer } from '@gm/sdk/three';
import type { ActionFrame } from '@ogm/contracts';

import { createGame } from './game.js';
import { createHud } from './hud.js';
import { currentRoute } from './navigation.js';
import { mapping } from './manifest.js';
import { createScene } from './scene.js';
import { createGamepadPoller, installStandaloneHost } from './standalone.js';
import type { LevelDesign } from './tuning.js';

declare const __SHUTTLE_ART__: boolean;
declare const __GM_BUILD__: 'draft' | 'test' | 'published';

async function start() {
  // Safari can start native selection or a callout during a long press, interrupting play.
  for (const type of ['selectstart', 'contextmenu', 'dragstart'] as const) {
    document.addEventListener(type, (event) => event.preventDefault(), { capture: true });
  }
  for (const type of ['touchstart', 'touchmove'] as const) {
    document.addEventListener(type, (event) => {
      // Touch events retain their starting target when the finger leaves the control.
      if (event.target instanceof Element && event.target.closest('#game, #preview-controls, #luggage-controls button')) {
        event.preventDefault();
      }
    }, { capture: true, passive: false });
  }

  const standalone = window.parent === window;
  const closePreviewHost = installStandaloneHost();
  const game = createGame();

  try {
    const runtime = await boot(game.module, {
      build: __GM_BUILD__,
      headless: true,
      hostOrigin: standalone ? location.origin : undefined,
    }) as RuntimeImpl<LevelDesign, ReturnType<typeof game.state>>;
    runtime.addCleanup(closePreviewHost);
    runtime.hooks.ready = false;

    try {
      const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
      const renderer = createRenderer(canvas, {
        tier: pickTier(),
        preserveDrawingBuffer: __GM_BUILD__ === 'test',
        onContextLost: () => {
          runtime.clock.pause();
          document.querySelector('#goal')!.textContent = 'Graphics lost. Reload to play again.';
          document.querySelector('#announcement')!.textContent = 'Graphics lost. Reload to play again.';
        },
      });
      runtime.addCleanup(() => renderer.dispose());
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      const view = createScene(() => reducedMotion.matches);
      runtime.addCleanup(() => view.dispose());
      const input = runtime.attachInput({
        canvas,
        capturePointer: false,
        captureTouch: false,
        mapping: standalone ? { ...mapping, keyboard: { ...mapping.keyboard, Escape: 'pause' } } : mapping,
        escapeAsAction: standalone,
      });

      const frame = (source: ActionFrame['source'], actions: ActionFrame['actions']): ActionFrame => ({
        playerIndex: runtime.localPlayerIndex, tick: runtime.clock.tick, source, actions: structuredClone(actions),
      });
      const sendControlFrame = (source: ActionFrame['source'], actions: ActionFrame['actions'], cancelPending?: boolean) =>
        runtime.acceptHostFrame({ ...frame(source, actions), cancelPending });
      let touch: ReturnType<typeof import('./preview-touch.js').mountTouchControls> | undefined;
      if (standalone) {
        const { mountTouchControls } = await import('./preview-touch.js');
        touch = mountTouchControls(runtime.localPlayerIndex, (touchFrame) =>
          runtime.acceptHostFrame({ ...touchFrame, tick: runtime.clock.tick }));
        runtime.addCleanup(touch.dispose);
      }
      const pollGamepad = createGamepadPoller(sendControlFrame);
      const hud = createHud((action) => {
        runtime.inject(frame('pointer', { [action]: true }));
        if (action === 'action' || action === 'luggageShortcut') input.focus();
      }, () => input.focus());
      let touchLayout = '';
      runtime.addCleanup(() => hud.dispose());

      const resize = (width: number, height: number, dpr: number) => {
        if (!width || !height) return;
        renderer.resize(width, height, dpr);
        view.resize(width, height);
      };
      const resizeWindow = () => resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
      const viewport = runtime.host.viewport.current();
      if (standalone || !viewport.w || !viewport.h) resizeWindow();
      else resize(viewport.w, viewport.h, viewport.dpr);
      runtime.addCleanup(runtime.host.viewport.onChange(({ w, h, dpr }) => resize(w, h, dpr)));
      const windowEvents = new AbortController();
      window.addEventListener('resize', resizeWindow);
      canvas.addEventListener('pointerdown', () => input.focus(), { signal: windowEvents.signal });
      runtime.addCleanup(() => {
        window.removeEventListener('resize', resizeWindow);
        windowEvents.abort();
      });

      runtime.onStep((_dt, frames) => {
        const { run } = game.state();
        const { phase, trips, lastCharge, loading } = run;
        const { boardingTick, carriedBag, walker } = loading ?? {};
        const loadedCount = loading?.loadedBags.length;
        const easierLuggage = game.state().easierLuggage;
        game.step(frames.find(({ playerIndex }) => playerIndex === runtime.localPlayerIndex));
        const next = game.state().run;
        const luggageChanged = next.loading !== loading || carriedBag !== next.loading?.carriedBag
          || loadedCount !== next.loading?.loadedBags.length || walker !== next.loading?.walker || boardingTick !== next.loading?.boardingTick;
        const shiftEnded = phase !== 'complete' && next.phase === 'complete';
        if (next !== run || next.trips !== trips || next.lastCharge !== lastCharge || shiftEnded
          || luggageChanged || easierLuggage !== game.state().easierLuggage) {
          runtime.host.events.emit('checkpoint', { week: next.week, day: next.day });
        }
      });
      runtime.onFrame(() => {
        const { run, paused, confirmingRestart, helpOpen = false, easierLuggage = false } = game.state();
        const layout = paused || confirmingRestart || helpOpen || run.phase === 'requests' || run.phase === 'complete'
          ? 'menu' : run.loading ? 'loading' : 'gameplay';
        if (layout !== touchLayout) {
          touchLayout = layout;
          runtime.host.controls?.set({ layout });
          touch?.setLayout(layout);
        }
        const route = currentRoute(run);
        hud.update(run, paused, confirmingRestart, helpOpen, easierLuggage, route, view.sync(run, game.tuning(), route));
        renderer.renderer.render(view.scene, view.camera);
        pollGamepad();
      });
      runtime.setRenderInfoProvider(renderer.info);
      view.sync(game.state().run, game.tuning());
      await renderer.compile(view.scene, view.camera);
      runtime.render();
      runtime.hooks.ready = true;
      document.documentElement.dataset.bootStage = 'ready';
      if (__GM_BUILD__ !== 'test') runtime.startLiveLoop();
      if (__SHUTTLE_ART__) {
        void import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => {
          const loader = new GLTFLoader();
          return view.loadArt((path) => loader.loadAsync(`${import.meta.env.BASE_URL}assets/${path}`));
        }).then((models) => {
          document.documentElement.dataset.artModels = String(models.filter(Boolean).length);
        }).catch(() => {
          // Drawing can continue with the grey-box scene if the optional art chunk fails.
        });
      }
    } catch (error) {
      runtime.dispose();
      throw error;
    }
  } catch (error) {
    closePreviewHost();
    throw error;
  }
}

void start().catch((error: unknown) => {
  document.documentElement.dataset.bootStage = 'error';
  document.querySelector('#goal')!.textContent = 'The drive could not start. Reload to try again.';
  document.querySelector('#announcement')!.textContent = 'The drive could not start.';
  console.error(error);
});
