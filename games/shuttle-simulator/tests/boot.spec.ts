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
  await expect(page.getByRole('status')).toHaveText('Ready. Press Gas or Reverse to start.');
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

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 667, height: 375 }]) {
  test.describe(`touch at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    test('fits the controls and supports touch steering, Gas and Reverse', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const gas = page.getByRole('button', { name: 'Gas' });
      const brake = page.getByRole('button', { name: 'Brake' });
      const reverse = page.getByRole('button', { name: 'Reverse' });
      const stick = page.locator('#steer');
      const boxes = [];
      for (const control of [gas, brake, reverse, stick, page.locator('#pause'), page.locator('#restart')]) {
        await expect(control).toBeInViewport({ ratio: 1 });
        const box = (await control.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        for (const other of boxes) {
          const overlap = box.x < other.x + other.width && box.x + box.width > other.x &&
            box.y < other.y + other.height && box.y + box.height > other.y;
          expect(overlap).toBe(false);
        }
        boxes.push(box);
      }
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
      const reverseBox = (await reverse.boundingBox())!;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ id: 3, x: reverseBox.x + reverseBox.width / 2, y: reverseBox.y + reverseBox.height / 2 }],
      });
      await advance(page, 1_000);
      expect(await speedNow()).toBeLessThan(0);
      await expect(reverse).toHaveAttribute('data-held', 'true');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(reverse).not.toHaveAttribute('data-held');
      await page.getByRole('button', { name: 'Pause' }).tap();
      await advance(page, 50);
      await expect(page.getByRole('status')).toHaveText('Paused.');
      await page.getByRole('button', { name: 'Restart' }).tap();
      await advance(page, 50);
      await expect(page.getByRole('status')).toHaveText('Ready. Press Gas or Reverse to start.');
      await reverse.focus();
      await page.keyboard.press('Enter');
      await advance(page, 50);
      expect((await snapshot(page)).state.run.phase).toBe('pickup');
    });

    test('dragging across HUD text leaves no selection', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const goal = page.locator('#goal');
      const box = (await goal.boundingBox())!;
      const y = box.y + box.height / 2;
      await page.mouse.move(box.x + 2, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 2, y, { steps: 10 });
      await page.mouse.up();
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');

      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart', touchPoints: [{ x: box.x + 2, y }],
      });
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: box.x + box.width - 2, y }],
      });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true);

      // Chromium does not reproduce Safari's native long-press behavior.
      // Verify the browser guards directly on the HUD, canvas, and every preview control.
      const guards = await page.evaluate(() => {
        const hud = document.querySelector('#goal')!;
        const canceled = (target: Element, type: string) =>
          !target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
        const driving = [...document.querySelectorAll('#game, #steer span, .pedals button')];
        return {
          selectionDisabled: [hud, ...driving].every((target) => getComputedStyle(target).userSelect === 'none'),
          nativeEventsBlocked: ['selectstart', 'contextmenu', 'dragstart'].every((type) => canceled(hud, type)),
          drivingTouchBlocked: driving.every((target) =>
            ['touchstart', 'touchmove'].every((type) => canceled(target, type))),
          buttonsKeepTouch: [...document.querySelectorAll('#pause, #restart')].every((target) =>
            ['touchstart', 'touchmove'].every((type) => !canceled(target, type))),
        };
      });
      expect(guards).toEqual({
        selectionDisabled: true,
        nativeEventsBlocked: true,
        drivingTouchBlocked: true,
        buttonsKeepTouch: true,
      });
    });
  });
}
