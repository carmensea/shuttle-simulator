import type { GameManifest, RigInputMapping } from '@ogm/contracts';

import { controls } from './tuning.js';

export const mapping: RigInputMapping = {
  keyboard: {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ShiftLeft: 'gas', ShiftRight: 'gas',
    Space: 'brake',
    KeyP: 'pause', KeyR: 'restart',
  },
  gamepad: { direction: 'leftStick', gas: 'south', brake: 'l2', pause: 'start' },
  touch: 'tap',
  pointerLock: false,
};

export const manifest: GameManifest = {
  id: 'shuttle-simulator',
  sdk: '*',
  title: 'Shuttle Simulator',
  inputs: {
    actions: {
      direction: 'stick', up: 'button', down: 'button', left: 'button', right: 'button',
      gas: 'button', brake: 'button', pause: 'button', restart: 'button',
    },
    controls: {
      gameplay: {
        layout: 'stick',
        stickMode: 'floating',
        stick: 'direction',
        buttons: [
          { action: 'gas', icon: 'run', label: 'Gas', behavior: 'hold' },
          { action: 'brake', icon: 'block', label: 'Brake', behavior: 'hold' },
        ],
      },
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
