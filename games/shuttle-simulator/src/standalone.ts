import { SDK_PROTOCOL } from '@ogm/contracts/bridge';
import type { ActionFrame, ActionValue } from '@ogm/contracts';

import { clamp } from './city.js';
import { driveButtons } from './manifest.js';

declare const __GM_BUILD__: 'draft' | 'test' | 'published';

export function installStandaloneHost(): () => void {
  if (window.parent !== window) return () => undefined;
  let port: MessagePort | undefined;
  const onHello = (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin || typeof event.data !== 'string') return;
    let message: { t?: string; payload?: { manifest?: unknown } };
    try {
      message = JSON.parse(event.data) as typeof message;
    } catch {
      return;
    }
    if (message.t !== 'hello' || !message.payload?.manifest) return;
    window.removeEventListener('message', onHello);
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = () => undefined;
    port.start();
    window.postMessage(JSON.stringify({
      v: 1,
      id: 'shuttle-preview-hello',
      t: 'hello',
      payload: { protocol: SDK_PROTOCOL, capabilities: [], mode: 'test', build: __GM_BUILD__, playerIndex: 0 },
    }), window.location.origin, [channel.port2]);
  };
  window.addEventListener('message', onHello);
  return () => {
    window.removeEventListener('message', onHello);
    port?.close();
  };
}

type Actions = Record<string, ActionValue>;
type Send = (source: ActionFrame['source'], actions: Actions, cancelPending?: boolean) => void;

// The local preview has no OGM page around it. Its controls feed the same SDK input frames as the real host.
export function mountPreviewControls(send: Send) {
  const abort = new AbortController();
  const { signal } = abort;
  const element = document.querySelector<HTMLElement>('#preview-controls')!;
  const stick = element.querySelector<HTMLElement>('#steer')!;
  element.hidden = false;
  const actions: Actions = {};
  let padPresent = false;

  function attachPointer(target: HTMLElement, move: (event: PointerEvent) => void, release: () => void) {
    let active: number | null = null;
    target.addEventListener('pointerdown', (event) => {
      if (active !== null || event.button !== 0) return;
      event.preventDefault();
      active = event.pointerId;
      target.setPointerCapture(active);
      move(event);
    }, { signal });
    target.addEventListener('pointermove', (event) => {
      if (active === event.pointerId) move(event);
    }, { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      target.addEventListener(type, (event) => {
        if (active !== event.pointerId) return;
        active = null;
        release();
        send('touch', actions, type !== 'pointerup');
      }, { signal });
    }
    const drop = () => {
      if (active === null) return;
      const pointer = active;
      active = null;
      if (target.hasPointerCapture(pointer)) target.releasePointerCapture(pointer);
      release();
      send('touch', actions, true);
    };
    window.addEventListener('blur', drop, { signal });
    window.addEventListener('pagehide', drop, { signal });
    // Safety net for a lost pointerup: once no finger is on the screen, nothing stays held.
    for (const type of ['touchend', 'touchcancel'] as const) {
      window.addEventListener(type, (event) => {
        if (event.touches.length === 0) drop();
      }, { signal });
    }
  }

  // iOS and Android can answer a long press with selection or a menu that steals the touch.
  for (const type of ['contextmenu', 'selectstart', 'touchstart'] as const) {
    element.addEventListener(type, (event) => event.preventDefault(), { signal, passive: false });
  }

  function steer(x: number) {
    actions.steer = { x, y: 0 };
    stick.style.setProperty('--steer-offset', `${x * 23}px`);
  }

  attachPointer(stick, (event) => {
    const rect = stick.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left - rect.width / 2) / (rect.width * 0.29), -1, 1);
    steer(x);
    send('touch', actions);
  }, () => steer(0));

  for (const { action, label } of driveButtons) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.dataset.action = action;
    element.querySelector('.pedals')!.append(button);
    attachPointer(button, () => {
      actions[action] = true;
      button.dataset.held = 'true';
      send('touch', actions);
    }, () => {
      actions[action] = false;
      delete button.dataset.held;
    });
    // Native button activation also works with a keyboard or assistive technology.
    button.addEventListener('click', (event) => {
      if (event.detail !== 0) return;
      send('touch', { ...actions, [action]: true });
      send('touch', actions);
    }, { signal });
  }

  return {
    pollGamepad() {
      const pad = document.hasFocus()
        ? Array.from(navigator.getGamepads?.() ?? []).find((pad) => pad?.connected && pad.mapping === 'standard')
        : undefined;
      if (!pad && !padPresent) return;
      padPresent = !!pad;
      const x = pad?.axes[0] ?? 0;
      send('gamepad', {
        steer: { x: Math.abs(x) >= 0.14 ? x : 0, y: 0 },
        gas: pad?.buttons[0]?.pressed ?? false,
        brake: pad?.buttons[2]?.pressed ?? false,
        pause: pad?.buttons[9]?.pressed ?? false,
      }, !pad);
    },
    dispose() { abort.abort(); },
  };
}
