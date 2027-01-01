import type { GameManifest, RigInputMapping } from '@ogm/contracts';

import { controls } from './tuning.js';

export const rideActions = ['ride1', 'ride2', 'ride3', 'ride4', 'ride5', 'ride6'] as const;

export const mapping: RigInputMapping = {
  keyboard: {
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ShiftLeft: 'gas', ShiftRight: 'gas',
    Space: 'brake', KeyE: 'action', KeyF: 'luggageShortcut',
    KeyP: 'pause', KeyR: 'restart',
  },
  gamepad: { direction: 'leftStick', gas: 'south', brake: 'l2', action: 'west', luggageShortcut: 'north', pause: 'start' },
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
      action: 'button', luggageShortcut: 'button', toggleLuggageReach: 'button',
      gas: 'button', brake: 'button', pause: 'button', restart: 'button',
      help: 'button', closeHelp: 'button', nextDay: 'button', restartRun: 'button', confirmRestart: 'button', cancelRestart: 'button', menuConfirm: 'button', menuBack: 'button',
      ...Object.fromEntries(rideActions.map((action) => [action, 'button' as const])),
    },
    controls: {
      menu: {
        layout: 'dpad',
        stick: 'direction',
        buttons: [
          { action: 'menuConfirm', icon: 'confirm', label: 'Select', behavior: 'tap' },
          { action: 'menuBack', icon: 'back', label: 'Back', behavior: 'tap' },
        ],
      },
      loading: {
        layout: 'stick',
        stickMode: 'floating',
        stick: 'direction',
        // Leave space for the floating ring and nub beside the pickup buttons at 320px.
        stickZone: { width: 0.28, height: 0.5 },
        buttons: [],
      },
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
      { kind: 'controls', id: 'trips', label: 'Trips',
        controls: controls.filter(({ id }) => id.startsWith('day.')).map(({ id }) => id) },
    ],
  }],
  palette: { categories: [], items: [] },
  tools: [],
  gizmos: {},
  saves: true,
  deterministic: true,
  overrides: { aliases: {}, retired: [] },
};
