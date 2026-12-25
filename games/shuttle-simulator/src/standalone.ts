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
      brake: pressed(6) || pressed(1),
      pause: pressed(9),
    }, !pad);
  };
}
