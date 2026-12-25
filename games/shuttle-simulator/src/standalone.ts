import { SDK_PROTOCOL } from '@ogm/contracts/bridge';
import type { ActionFrame, ActionValue } from '@ogm/contracts';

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
export function mountTouchControls(send: Send) {
  const abort = new AbortController();
  const { signal } = abort;
  const element = document.querySelector<HTMLElement>('#preview-controls')!;
  element.hidden = false;
  const actions: Actions = {};
  const joystick = element.querySelector<HTMLElement>('#drive-joystick')!;
  const gas = element.querySelector<HTMLButtonElement>('[data-action="gas"]')!;
  function setDirection(x: number, y: number) {
    actions.direction = { x, y };
    joystick.style.setProperty('--stick-x', `${x * 36}px`);
    joystick.style.setProperty('--stick-y', `${y * 36}px`);
  }

  function updateDirection(event: PointerEvent) {
    const box = joystick.getBoundingClientRect();
    const radius = box.width / 2;
    const x = event.clientX - (box.left + radius);
    const y = event.clientY - (box.top + radius);
    const scale = Math.max(radius, Math.hypot(x, y));
    setDirection(x / scale, y / scale);
  }

  for (const target of [joystick, gas]) {
    let active: number | null = null;
    const release = () => {
      if (target === joystick) setDirection(0, 0);
      else actions.gas = false;
      delete target.dataset.held;
    };
    target.addEventListener('pointerdown', (event) => {
      if (active !== null || event.button !== 0) return;
      event.preventDefault();
      active = event.pointerId;
      target.setPointerCapture(active);
      if (target === joystick) updateDirection(event);
      else actions.gas = true;
      target.dataset.held = 'true';
      send('touch', actions);
    }, { signal });
    if (target === joystick) {
      target.addEventListener('pointermove', (event) => {
        if (active !== event.pointerId) return;
        updateDirection(event);
        send('touch', actions);
      }, { signal });
    }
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
    // Release if this control loses its last touch, even while another control is held.
    for (const type of ['touchend', 'touchcancel'] as const) {
      window.addEventListener(type, (event) => {
        if (event.touches.length === 0 ||
          (event.target instanceof Node && target.contains(event.target) &&
            !Array.from(event.touches).some((touch) => touch.target instanceof Node && target.contains(touch.target)))) drop();
      }, { signal });
    }
  }

  // Native button activation also works with a keyboard or assistive technology.
  gas.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    send('touch', { ...actions, gas: true });
    send('touch', actions);
  }, { signal });

  return () => abort.abort();
}

export function createGamepadPoller(send: Send) {
  let padPresent = false;
  let browserGamepadsAllowed = true;
  return () => {
    let pad: Gamepad | undefined;
    if (browserGamepadsAllowed && document.hasFocus()) {
      try {
        pad = Array.from(navigator.getGamepads?.() ?? []).find(
          (pad): pad is Gamepad => !!pad?.connected && pad.mapping === 'standard',
        );
      } catch (error) {
        // An embedding page can reserve the Gamepad API for its own input bridge.
        if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error;
        browserGamepadsAllowed = false;
      }
    }
    if (!pad && !padPresent) return;
    padPresent = !!pad;
    const pressed = (index: number) => pad?.buttons[index]?.pressed ?? false;
    const x = pad?.axes[0] ?? 0;
    const y = pad?.axes[1] ?? 0;
    send('gamepad', {
      direction: { x: Math.abs(x) > 0.14 ? x : 0, y: 0 },
      up: pressed(12) || y < -0.14,
      down: pressed(13) || y > 0.14,
      left: pressed(14),
      right: pressed(15),
      gas: pressed(0) || pressed(7),
      pause: pressed(9),
    }, !pad);
  };
}
