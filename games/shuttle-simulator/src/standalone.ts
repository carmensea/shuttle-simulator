import { gameToHostSchema, SDK_PROTOCOL } from '@ogm/contracts/bridge';
import type { ActionFrame, ActionValue, SaveData } from '@ogm/contracts';

declare const __GM_BUILD__: 'draft' | 'test' | 'published';

const saveKey = 'shuttle-simulator:save';

function readPreviewSave(): SaveData<unknown> | undefined {
  if (__GM_BUILD__ === 'test') return;
  try {
    const raw = localStorage.getItem(saveKey);
    if (!raw) return;
    const save = JSON.parse(raw) as SaveData<unknown> | null;
    if (save?.saveSchemaVersion === 1 && save.data) return save;
  } catch {
    // Browsers may restrict storage or it may contain an unreadable save.
  }
}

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
    const save = readPreviewSave();
    const send = (id: string, t: string, payload: unknown) =>
      channel.port1.postMessage(JSON.stringify({ v: 1, id, t, payload }));
    port.onmessage = ({ data }) => {
      if (__GM_BUILD__ === 'test' || typeof data !== 'string') return;
      const parsed = gameToHostSchema.safeParse(JSON.parse(data));
      if (!parsed.success) return;
      const message = parsed.data;
      if (message.t === 'ready' && save) {
        send('shuttle-preview-restore', 'save.restore', save);
      } else if (message.replyTo === 'shuttle-preview-restore') {
        send('shuttle-preview-resume', 'lifecycle.resume', {});
      } else if (message.t === 'save.write') {
        try {
          const { saveSchemaVersion, data } = message.payload;
          localStorage.setItem(saveKey, JSON.stringify({ saveSchemaVersion, data }));
        } catch {
          // The game remains playable when storage is unavailable or full.
        }
      }
    };
    port.start();
    window.postMessage(JSON.stringify({
      v: 1,
      id: 'shuttle-preview-hello',
      t: 'hello',
      payload: {
        protocol: SDK_PROTOCOL, capabilities: [], build: __GM_BUILD__, playerIndex: 0,
        mode: __GM_BUILD__ === 'test' ? 'test' : 'play',
        ...(save ? { startupHold: true } : {}),
      },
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
      action: pressed(2),
      luggageShortcut: pressed(3),
      pause: pressed(9),
    }, !pad);
  };
}
