import { expect, test, type Page } from '@playwright/test';
import type {} from '@gm/sdk/test';

async function boot(page: Page) {
  await page.goto('/?build=test');
  await page.waitForFunction(() => window.__ready === true, undefined, { timeout: 60_000 });
}

const snapshot = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? '{}'));
const advance = (page: Page, ms: number) => page.evaluate((duration) => window.advanceTime?.(duration), ms);

test('boots and renders, drives from the keyboard, and can pause and restart', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await boot(page);

  const canvas = page.getByLabel('Shuttle driving area');
  await expect(canvas).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Pick up one passenger' })).toBeVisible();
  await page.keyboard.down('ArrowUp');
  await advance(page, 1_000);
  expect(await snapshot(page)).toMatchObject({
    tick: 60, coords: expect.stringContaining('3d world'),
    state: { run: { phase: 'pickup', elapsedTicks: 60, crashes: 0 } },
  });
  await page.evaluate(() => window.__frame?.(0.5));
  expect(await snapshot(page)).toMatchObject({ tick: 30, state: { run: { elapsedTicks: 30 } } });
  await page.keyboard.up('ArrowUp');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
  await page.keyboard.press('Enter');
  await advance(page, 1_000);
  await expect(page.getByRole('status')).toHaveText('Paused.');
  await expect(page.locator('#time')).toHaveText('0.5 s');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Restart' })).toBeFocused();
  await page.keyboard.press('Space');
  await advance(page, 50);
  await expect(canvas).toBeFocused();
  await expect(page.getByRole('status')).toHaveText('Ready. Press Gas to start.');
  await expect(page.locator('#time')).toHaveText('0.0 s');
  await expect(page.locator('#crashes')).toHaveText('0');

  const rendered = await page.evaluate(() => {
    const source = document.querySelector<HTMLCanvasElement>('#game')!;
    const copy = document.createElement('canvas');
    copy.width = 64;
    copy.height = 64;
    const context = copy.getContext('2d')!;
    context.drawImage(source, 0, 0, 64, 64);
    const data = context.getImageData(0, 0, 64, 64).data;
    const colors = new Set<string>();
    for (let index = 0; index < data.length; index += 4) {
      colors.add(`${data[index]},${data[index + 1]},${data[index + 2]}`);
    }
    return { colors: colors.size, backend: window.__gm?.renderInfo().backend ?? '' };
  });
  expect(rendered.colors).toBeGreaterThan(4);
  const launchArgs = testInfo.project.use.launchOptions?.args ?? [];
  expect(rendered.backend).toMatch(launchArgs.includes('--use-angle=swiftshader') ? /SwiftShader/i : /ANGLE/i);
  expect(errors).toEqual([]);
});

test('accepts steering and Gas from a standard controller', async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{
        connected: true,
        mapping: 'standard',
        axes: [-0.8, 0],
        buttons: [{ pressed: true }],
      }],
    });
  });
  await advance(page, 750);
  await advance(page, 750);
  const { run } = (await snapshot(page)).state;
  expect(run.phase).toBe('pickup');
  expect(run.van.speed).toBeGreaterThan(2);
  expect(run.van.yaw).toBeLessThan(0);
});

for (const viewport of [{ width: 375, height: 667 }, { width: 667, height: 375 }]) {
  test.describe(`touch at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    test('fits the controls and steers while holding Gas', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const gas = page.getByRole('button', { name: 'Gas' });
      const brake = page.getByRole('button', { name: 'Brake' });
      const stick = page.locator('#steer');
      for (const control of [gas, brake, stick, page.locator('#pause'), page.locator('#restart')]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => getComputedStyle(document.body).userSelect)).toBe('none');
      const gasBox = (await gas.boundingBox())!;
      const stickBox = (await stick.boundingBox())!;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [
          { id: 1, x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2 },
          { id: 2, x: stickBox.x + stickBox.width * 0.8, y: stickBox.y + stickBox.height / 2 },
        ],
      });
      await advance(page, 600);
      const driving = await snapshot(page);
      expect(driving.state.run.phase).toBe('pickup');
      expect(driving.state.run.van.speed).toBeGreaterThan(1);
      expect(driving.state.run.van.yaw).toBeGreaterThan(0);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await advance(page, 400);
      expect((await snapshot(page)).state.run.van.speed).toBeLessThan(driving.state.run.van.speed);
      // A finger lift whose pointerup never arrives must still release the pedal.
      const speedNow = async () => (await snapshot(page)).state.run.van.speed as number;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ id: 4, x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2 }],
      });
      await advance(page, 300);
      await expect(gas).toHaveAttribute('data-held', 'true');
      await page.evaluate(() => window.dispatchEvent(new TouchEvent('touchend')));
      await expect(gas).not.toHaveAttribute('data-held');
      await advance(page, 100);
      const released = await speedNow();
      await advance(page, 300);
      expect(await speedNow()).toBeLessThan(released);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const brakeBox = (await brake.boundingBox())!;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ id: 3, x: brakeBox.x + brakeBox.width / 2, y: brakeBox.y + brakeBox.height / 2 }],
      });
      await advance(page, 1_000);
      expect((await snapshot(page)).state.run.van.speed).toBeLessThan(0);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    });
  });
}
