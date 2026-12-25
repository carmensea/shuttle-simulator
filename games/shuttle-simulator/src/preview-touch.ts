import { TouchOverlay } from '@gm/host';
import type { ActionFrame } from '@ogm/contracts';

import { manifest, mapping } from './manifest.js';

export function mountTouchControls(playerIndex: number, send: (frame: ActionFrame) => void) {
  const layer = document.querySelector<HTMLElement>('#preview-controls')!;
  const events = new AbortController();
  const { signal } = events;
  let driving = false;
  let enabled = false;
  const overlay = new TouchOverlay({
    layer,
    inputs: manifest.inputs,
    touch: mapping.touch,
    playerIndex,
    onFrame: (frame) => {
      const { direction, gas, brake } = frame.actions;
      driving = gas === true || brake === true || (typeof direction === 'object' && (direction.x !== 0 || direction.y !== 0));
      send(frame);
    },
  });

  overlay.setEnabled(false);

  const release = () => {
    if (!enabled) return;
    overlay.setEnabled(false);
    overlay.setEnabled(true);
  };
  window.addEventListener('blur', release, { signal });
  window.addEventListener('pagehide', release, { signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release();
  }, { signal });
  window.addEventListener('touchend', (event) => {
    // Recover if the browser reports the last finger lifting without a pointer release.
    if (driving && event.touches.length === 0) release();
  }, { signal });

  layer.addEventListener('lostpointercapture', (event) => {
    // The floating stick handles this itself. The hold buttons need a pointercancel.
    if (event.target instanceof HTMLButtonElement &&
        (event.target.dataset.action === 'gas' || event.target.dataset.action === 'brake')) {
      event.target.dispatchEvent(new PointerEvent('pointercancel', { pointerId: event.pointerId }));
    }
  }, { signal });

  return {
    setLayout(layout: 'menu' | 'gameplay' | 'loading') {
      const next = layout !== 'menu';
      overlay.setLayout(layout);
      enabled = next;
      layer.setAttribute('aria-label', layout === 'loading' ? 'Touch walking controls' : 'Touch driving controls');
      overlay.setEnabled(next);
      layer.inert = !next;
    },
    dispose() {
      events.abort();
      overlay.dispose();
      layer.hidden = true;
    },
  };
}
