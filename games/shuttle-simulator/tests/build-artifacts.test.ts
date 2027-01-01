import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { creditsDocumentSchema, DesignDocSchema, gameManifestSchema } from '@ogm/contracts';
import { ownSdkVersion, resolvedSdk } from '@gm/sdk/vite';
import { build } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DEFAULT_DESIGN } from '../src/tuning.js';
import { manifest } from '../src/manifest.js';

/* The publisher copies a build dir into the games host and the API parses these two files with these schemas. */
const root = fileURLToPath(new URL('..', import.meta.url));
let outDir: string;

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), 'gm-game-3d-build-'));
  await build({ root, mode: 'published', logLevel: 'silent', build: { outDir, emptyOutDir: true } });
}, 300_000);

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

const readJson = (path: string): unknown => JSON.parse(readFileSync(join(outDir, path), 'utf8'));

describe('the build writes the files a published build needs', () => {
  it('dist/manifest.json is the game manifest', () => {
    expect(gameManifestSchema.parse(readJson('manifest.json'))).toEqual({
      ...manifest,
      sdk: resolvedSdk(manifest.sdk, ownSdkVersion()),
    });
  });

  it('declares the floating stick in the default zone and hold buttons for the host', () => {
    const published = gameManifestSchema.parse(readJson('manifest.json'));
    expect(published.controlBindings?.Space).toBe('brake');
    expect(published.inputs.actions.brake).toBe('button');
    expect(published.inputs.controls?.gameplay).toEqual({
      layout: 'stick',
      stick: 'direction',
      stickMode: 'floating',
      buttons: [
        { action: 'gas', icon: 'run', label: 'Gas', behavior: 'hold' },
        { action: 'brake', icon: 'block', label: 'Brake', behavior: 'hold' },
      ],
    });
  });

  it('declares a separate host control set for menus', () => {
    const published = gameManifestSchema.parse(readJson('manifest.json'));
    expect(published.inputs.controls?.menu).toMatchObject({
      stick: 'direction',
      buttons: [
        { action: 'menuConfirm', icon: 'confirm', behavior: 'tap' },
        { action: 'menuBack', icon: 'back', behavior: 'tap' },
      ],
    });
  });

  it('dist/design/design.json is the folded shuttle design', () => {
    const design = DesignDocSchema.parse(readJson('design/design.json'));
    expect(design.entities).toEqual(DEFAULT_DESIGN.entities);
    expect(design.globals).toMatchObject({
      ...DEFAULT_DESIGN.globals,
    });
  });

  it('dist/credits.json is regenerated from the shuttle lock', () => {
    expect(creditsDocumentSchema.parse(readJson('credits.json'))).toEqual({ version: 1, packs: [] });
  });

  it('ships only the selected local art and code, without unused WASM', () => {
    const directory = join(outDir, 'assets');
    const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
    const code = files.filter((file) => file.parentPath === directory && /\.(?:js|css)$/.test(file.name));
    const art = files.filter((file) => !code.includes(file));
    const bytes = (entries: typeof files) =>
      entries.reduce((sum, file) => sum + statSync(join(file.parentPath, file.name)).size, 0);
    expect(bytes(code)).toBeLessThan(2 * 1024 * 1024);
    if (!existsSync(join(root, 'public/assets'))) {
      expect(art).toEqual([]);
      return;
    }

    expect(art.map((file) => join(file.parentPath.slice(directory.length + 1), file.name)).sort()).toEqual([
      'kaykit-city-builder-bits/License.txt',
      'kaykit-city-builder-bits/bench.bin',
      'kaykit-city-builder-bits/bench.gltf',
      'kaykit-city-builder-bits/citybits_texture.png',
      'kaykit-city-builder-bits/streetlight.bin',
      'kaykit-city-builder-bits/streetlight.gltf',
      'kenney-car-kit/License.txt',
      'kenney-car-kit/Textures/colormap.png',
      'kenney-car-kit/sedan.glb',
      'kenney-car-kit/taxi.glb',
      'kenney-car-kit/van.glb',
      'kenney-city-kit-roads/License.txt',
      'kenney-city-kit-roads/Textures/colormap.png',
      'kenney-city-kit-roads/bridge-pillar-wide.glb',
      'kenney-city-kit-roads/construction-barrier.glb',
      'kenney-city-kit-roads/construction-cone.glb',
      'kenney-city-kit-roads/road-roundabout.glb',
      'kenney-city-kit-roads/road-sign-stop.glb',
      'kenney-city-kit-roads/sign-highway-wide.glb',
      'kenney-mini-characters/License.txt',
      'kenney-mini-characters/Textures/colormap.png',
      'kenney-mini-characters/character-female-b.glb',
      'kenney-mini-characters/character-male-c.glb',
      'kenney-road-block-kit/License.txt',
      'kenney-road-block-kit/Textures/colormap.png',
      'kenney-road-block-kit/grass-road-corner.glb',
      'kenney-road-block-kit/grass-road.glb',
      'shuttle-kit/License.txt',
      'shuttle-kit/minibus-blue.glb',
    ]);
    expect(bytes(art)).toBeLessThan(1.5 * 1024 * 1024);
  });
});
