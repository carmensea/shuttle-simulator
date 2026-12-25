import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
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

  it('ships no asset packs or unused WASM and stays below the startup budget', () => {
    const directory = join(outDir, 'assets');
    const files = readdirSync(directory);
    expect(files.every((file) => /\.(?:js|css)$/.test(file))).toBe(true);
    const bytes = files.reduce((sum, file) => sum + statSync(join(directory, file)).size, 0);
    expect(bytes).toBeLessThan(2 * 1024 * 1024);
  });
});
