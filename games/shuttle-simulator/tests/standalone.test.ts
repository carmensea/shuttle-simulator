import { SDK_PROTOCOL } from '@ogm/contracts/bridge';
import { afterEach, expect, it, vi } from 'vitest';

import { manifest } from '../src/manifest.js';
import { createRun } from '../src/sim.js';
import { installStandaloneHost } from '../src/standalone.js';

afterEach(() => vi.unstubAllGlobals());

it('stores SDK checkpoints and restores them before resuming the standalone preview', async () => {
  const origin = 'http://localhost';
  const browser = Object.assign(new EventTarget(), {
    location: { origin },
    postMessage: vi.fn<(message: string, origin: string, ports: MessagePort[]) => void>(),
  });
  const hostWindow = Object.assign(browser, { parent: browser });
  let stored: string | null = null;
  vi.stubGlobal('window', hostWindow);
  vi.stubGlobal('__GM_BUILD__', 'draft');
  vi.stubGlobal('localStorage', {
    getItem: () => stored,
    setItem: (_key: string, value: string) => { stored = value; },
  });

  const hello = () => {
    browser.dispatchEvent(Object.assign(new Event('message'), {
      source: hostWindow, origin, data: JSON.stringify({ t: 'hello', payload: { manifest } }),
    }));
    const [message, , [port]] = browser.postMessage.mock.calls.at(-1)!;
    return { payload: JSON.parse(message).payload, port: port! };
  };
  const write = (port: MessagePort, t: string, payload: unknown, replyTo?: string) => {
    port.postMessage(JSON.stringify({ v: 1, id: 'test-message', t, payload, replyTo }));
  };
  const read = (port: MessagePort) => new Promise<unknown>((resolve) => {
    port.onmessage = ({ data }) => resolve(JSON.parse(data as string));
    port.start();
  });

  const save = {
    saveSchemaVersion: 1,
    data: {
      run: createRun(1, undefined, 3, { priorAirportPeople: 96, openingMoney: 45 }),
      paused: false, confirmingRestart: false, pauseHeld: false, restartHeld: false,
    },
  };
  const first = installStandaloneHost();
  const initial = hello();
  try {
    expect(initial.payload.startupHold).toBeUndefined();
    write(initial.port, 'save.write', { ...save, reason: 'checkpoint' });
    await expect.poll(() => stored).toBe(JSON.stringify(save));
  } finally {
    initial.port.close();
    first();
  }

  const second = installStandaloneHost();
  const restored = hello();
  try {
    expect(restored.payload.startupHold).toBe(true);
    const restore = read(restored.port);
    write(restored.port, 'ready', { protocol: SDK_PROTOCOL, manifest, marks: [] });
    await expect(restore).resolves.toMatchObject({ t: 'save.restore', payload: save });
    const resume = read(restored.port);
    write(restored.port, 'save.restored', { save }, 'shuttle-preview-restore');
    await expect(resume).resolves.toMatchObject({ t: 'lifecycle.resume' });
  } finally {
    restored.port.close();
    second();
  }
});
