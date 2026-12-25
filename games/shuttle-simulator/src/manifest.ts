import type { GameManifest, RigInputMapping } from '@ogm/contracts';

import { controls } from './tuning.js';

export const driveButtons = [
  { action: 'gas', icon: 'run', label: 'Gas', behavior: 'hold' },
  { action: 'brake', icon: 'down', label: 'Brake', behavior: 'hold' },
  { action: 'reverse', icon: 'back', label: 'Reverse', behavior: 'hold' },
] as const;

export const mapping: RigInputMapping = {
  keyboard: {
    ArrowLeft: 'steer.left', KeyA: 'steer.left',
    ArrowRight: 'steer.right', KeyD: 'steer.right',
    ArrowUp: 'gas', KeyW: 'gas',
    ArrowDown: 'brake', KeyS: 'brake',
    KeyV: 'reverse', KeyX: 'reverse',
    KeyP: 'pause', KeyR: 'restart',
  },
  gamepad: { steer: 'leftStick', gas: 'south', brake: 'west', reverse: 'east' },
  touch: 'stick',
  pointerLock: false,
};

export const manifest: GameManifest = {
  id: 'shuttle-simulator',
  sdk: '*',
  title: 'Shuttle Simulator',
  inputs: {
    actions: { steer: 'stick', gas: 'button', brake: 'button', reverse: 'button', pause: 'button', restart: 'button' },
    controls: {
      gameplay: { layout: 'stick', stick: 'steer', stickMode: 'fixed', buttons: [...driveButtons] },
    },
  },
  controlBindings: mapping.keyboard,
  presentation: { orientation: 'any', minLogical: { w: 320, h: 320 }, fit: 'responsive' },
  view: 'follow',
  dimension: '3d',
  capabilities: [],
  controls,
  editorPanels: [{ id: 'tuning', controls: controls.map(({ id }) => id) }],
  editorCategories: [{
    id: 'drive',
    label: 'Drive',
    icon: 'sliders',
    subcategories: [
      { kind: 'controls', id: 'handling', label: 'Van handling',
        controls: controls.filter(({ id }) => id.startsWith('van.')).map(({ id }) => id) },
      { kind: 'controls', id: 'traffic', label: 'Traffic',
        controls: controls.filter(({ id }) => id.startsWith('traffic.')).map(({ id }) => id) },
    ],
  }],
  palette: { categories: [], items: [] },
  tools: [],
  gizmos: {},
  saves: false,
  deterministic: true,
  overrides: { aliases: {}, retired: [] },
};
