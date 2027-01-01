import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { FIXED_DT } from '@gm/sdk/core';
import { expect, test, type Page } from '@playwright/test';
import type {} from '@gm/sdk/test';
import { distance, inZone, PICKUP, roadViews, type Point } from '../src/city.js';
import { bagPosition, headingTo, luggageTarget, seatPosition } from '../src/luggage.js';
import type { RunState } from '../src/sim.js';
import { DEFAULT_DESIGN } from '../src/tuning.js';

const hasShuttleArt = existsSync(new URL('../public/assets/shuttle-kit/minibus-blue.glb', import.meta.url));
const hasRoadArt = existsSync(new URL('../public/assets/kenney-road-block-kit/grass-road.glb', import.meta.url));
const hasLocalArt = existsSync(new URL('../public/assets/kenney-car-kit/van.glb', import.meta.url));

async function waitForArt(page: Page) {
  if (!hasLocalArt) return;
  const roadFeatures = ['road-roundabout', 'sign-highway-wide', 'bridge-pillar-wide', 'construction-barrier', 'construction-cone'];
  const featureCount = roadFeatures.filter((name) =>
    existsSync(new URL(`../public/assets/kenney-city-kit-roads/${name}.glb`, import.meta.url))).length;
  const modelCount = (hasRoadArt ? 10 : 8) + Number(hasShuttleArt) + featureCount;
  await expect(page.locator('html')).toHaveAttribute('data-art-models', String(modelCount), { timeout: 30_000 });
}

async function boot(page: Page, chooseRide = true) {
  await page.goto('/?build=test');
  await page.waitForFunction(() => window.__ready === true, undefined, { timeout: 60_000 });
  if (chooseRide) await chooseAirport(page);
}

const snapshot = (page: Page) => page.evaluate(() => JSON.parse(window.render_game_to_text?.() ?? '{}'));
const advance = (page: Page, ms: number) => page.evaluate((duration) => window.advanceTime?.(duration), ms);
const menu = (page: Page) => page.getByRole('dialog');
const requests = (page: Page) => page.getByRole('heading', { name: 'Day 1 ride requests' });
const menuStatus = (page: Page) => menu(page).getByRole('status');

async function restoreRun(page: Page, update: (run: RunState) => void) {
  const { tick, state } = await snapshot(page);
  update(state.run);
  await page.evaluate(({ tick, state }) => window.__gm?.restore({ saveSchemaVersion: 1, data: state }, tick), { tick, state });
  await advance(page, 17);
}

async function chooseAirport(page: Page) {
  const ride = menu(page).getByRole('button', { name: /^Airport/ }).first();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await ride.tap();
  else await ride.click();
  await advance(page, 17);
}

test('plays a full pick-up and drives off with the passengers', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await boot(page, false);
  await waitForArt(page);
  await expect(menu(page).getByRole('button', { name: /^Airport/ }).first()).toBeFocused();
  await page.keyboard.press('Enter');
  await advance(page, 17);

  const run = async (): Promise<RunState> => (await snapshot(page)).state.run;
  const hold = async (key: string, ms: number) => {
    await page.keyboard.down(key);
    await advance(page, ms);
    await page.keyboard.up(key);
  };
  const action = async () => {
    await hold('KeyE', 17);
    await advance(page, 17);
  };
  const screenshot = (step: string) => page.screenshot({
    path: join(testInfo.project.outputDir, `onfoot-${step}.png`),
  });
  const walkTo = async (point: Point) => {
    const walker = (await run()).loading!.walker!;
    const turn = headingTo(walker, point) - walker.yaw;
    const shortestTurn = Math.atan2(Math.sin(turn), Math.cos(turn));
    await hold(shortestTurn < 0 ? 'ArrowLeft' : 'ArrowRight', Math.abs(shortestTurn) / 2.5 * 1_000);
    await hold('ArrowUp', distance(walker, point) / 2.6 * 1_000);
  };
  const luggage = page.locator('#luggage-status');
  const actionButton = page.locator('#luggage-action');

  // The shuttle starts facing north in the lane that passes through the bay.
  await hold('ArrowUp', 4_100);
  await hold('Space', 1_300);
  const parked = await run();
  expect(parked).toMatchObject({ phase: 'loading', van: { speed: 0 }, crashes: 0 });
  expect(inZone(parked.van, PICKUP)).toBe(true);
  const bagCount = parked.loading!.bags.length;
  await expect(luggage).toHaveText(`Bags loaded 0 of ${bagCount} · Get out`);

  await expect(actionButton).toHaveAccessibleName('Get out');
  await action();
  await expect(luggage).toHaveText(new RegExp(`Bags loaded 0 of ${bagCount} · Pick up bag 1`));
  expect((await run()).loading!.walker).toBeTruthy();
  await screenshot('01-get-out');

  for (let loaded = 0; loaded < bagCount; loaded++) {
    const ready = await run();
    await expect(actionButton).toHaveAccessibleName('Pick up bag');
    await walkTo(luggageTarget(ready.loading!, ready.van).point);
    await expect(actionButton).toBeEnabled();
    await action();
    await expect(luggage).toHaveText(`Bags loaded ${loaded} of ${bagCount} · Load at luggage door`);
    if (loaded === 0) await screenshot('02-carry-bag');

    await expect(actionButton).toHaveAccessibleName('Load bag');
    const carrying = await run();
    const rear = luggageTarget(carrying.loading!, carrying.van).point;
    // Approach the rear door from the kerb side to stay clear of the van body.
    await walkTo({ x: seatPosition(carrying.van).x, z: rear.z });
    await expect(actionButton).toBeEnabled();
    await action();
    expect((await run()).loading!.loadedBags).toHaveLength(loaded + 1);
    expect((await run()).loading!.carriedBag).toBeNull();
  }

  await expect(luggage).toHaveText(`Bags loaded ${bagCount} of ${bagCount} · Get back in`);
  await screenshot('03-all-bags-loaded');
  const loaded = await run();
  await walkTo(seatPosition(loaded.van));
  await expect(actionButton).toHaveAccessibleName('Get in');
  await expect(actionButton).toBeEnabled();
  await action();
  expect(await run()).toMatchObject({ phase: 'loading', loading: { walker: null } });
  await expect(page.locator('#on-board')).toHaveText('On board 0');
  const board = page.getByRole('button', { name: 'Pick up passengers', exact: true });
  await expect(board).toBeEnabled();
  await hold('ArrowUp', 300);
  expect((await run()).van.speed).toBe(0);
  await board.click();
  await advance(page, 17);
  await hold('ArrowUp', 1_650);
  const boarding = await run();
  expect(boarding).toMatchObject({ phase: 'loading', van: { speed: 0 } });
  await expect(page.locator('#on-board')).toHaveText(/^On board [1-9]/);
  await screenshot('04-boarding');
  await advance(page, 2_000);
  expect(await run()).toMatchObject({ phase: 'dropoff', loading: null });
  await expect(page.locator('#on-board')).toHaveText(`On board ${parked.active!.passengers}`);

  await hold('ArrowUp', 3_000);
  const departing = await run();
  expect(departing).toMatchObject({ phase: 'dropoff', crashes: 0 });
  expect(departing.van.speed).toBeGreaterThan(0);
  expect(departing.van.z).toBeLessThan(PICKUP.z - PICKUP.depth / 2);
  await page.screenshot({ path: join(testInfo.project.outputDir, 'drive.png') });
});

test('boots and renders, drives from the keyboard, and can pause and restart', async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await boot(page);

  const canvas = page.getByLabel('Shuttle play area');
  await expect(canvas).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Day 1 · Stop at pick-up' })).toBeVisible();
  await expect(page.locator('#light-ahead')).toHaveAttribute('role', 'status');
  await expect(page.locator('#controls-help')).toBeHidden();
  await expect(page.locator('#on-board')).toHaveText('On board 0');
  await expect(page.getByRole('img', { name: 'Route map' })).toHaveAccessibleDescription(/Pick-up/);
  await page.keyboard.down('ArrowUp');
  await advance(page, 1_000);
  expect(await snapshot(page)).toMatchObject({
    tick: 61, coords: expect.stringContaining('3d world'),
    state: { run: { phase: 'pickup', elapsedTicks: 60, crashes: 0 } },
  });
  await page.evaluate(() => window.__frame?.(0.5));
  expect(await snapshot(page)).toMatchObject({ tick: 30, state: { run: { elapsedTicks: 29 } } });
  await page.keyboard.up('ArrowUp');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeFocused();
  const beforeSpace = (await snapshot(page)).state.run.van.speed;
  await page.keyboard.down('Space');
  await advance(page, 17);
  const duringSpace = (await snapshot(page)).state.run.van.speed;
  expect(beforeSpace - duringSpace).toBeCloseTo(1.6 / 60);
  await page.keyboard.up('Space');
  await advance(page, 1_000);
  await expect(menuStatus(page)).toContainText('Paused.');
  await expect(page.locator('#time')).toHaveText('9:00 AM');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Restart day' })).toBeFocused();
  await page.keyboard.press('Space');
  await advance(page, 50);
  await expect(requests(page)).toBeVisible();
  await expect(page.locator('#time')).toHaveText('9:00 AM');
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

test('opens Help with the keyboard, pages through it and returns focus with the clock frozen', async ({ page }) => {
  await boot(page);
  const help = page.getByRole('button', { name: 'Help', exact: true });
  await help.focus();
  await page.keyboard.press('Enter');
  await advance(page, 17);
  await expect(menu(page).getByRole('heading', { name: 'Help', exact: true })).toBeVisible();
  const before = (await snapshot(page)).state.run;
  await advance(page, 500);
  expect((await snapshot(page)).state.run).toEqual(before);
  const next = menu(page).getByRole('button', { name: 'Next' });
  for (let i = 0; i < 5; i++) {
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(page.getByText('Brake before the white line at a red light.', { exact: false })).toBeVisible();
  await page.keyboard.press('Escape');
  await advance(page, 17);
  await expect(help).toBeFocused();
  await expect(menu(page)).toBeHidden();
});

test('drives with WASD and Shift, gives Down priority, and accepts P and R', async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyA');
  await advance(page, 500);
  const cruising = (await snapshot(page)).state.run.van;
  expect(cruising.speed).toBeGreaterThan(0);
  expect(cruising.yaw).toBeLessThan(0);
  await page.keyboard.up('KeyA');
  await page.keyboard.down('ShiftRight');
  await advance(page, 500);
  const boosted = (await snapshot(page)).state.run.van;
  expect(boosted.speed - cruising.speed).toBeGreaterThan(cruising.speed);

  await page.keyboard.down('KeyS');
  await advance(page, 200);
  const slowing = (await snapshot(page)).state.run.van;
  expect(slowing.speed).toBeGreaterThan(0);
  expect(slowing.speed).toBeLessThan(boosted.speed);
  await advance(page, 500);
  expect((await snapshot(page)).state.run.van.speed).toBeLessThan(0);
  await page.keyboard.down('Space');
  await advance(page, 500);
  expect((await snapshot(page)).state.run.van.speed).toBe(0);
  await page.keyboard.up('Space');
  await advance(page, 150);
  expect((await snapshot(page)).state.run.van.speed).toBeLessThan(0);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyS');
  await page.keyboard.up('ShiftRight');
  await page.keyboard.press('KeyP');
  await advance(page, 50);
  await expect(menuStatus(page)).toContainText('Paused.');
  await page.keyboard.press('KeyR');
  await advance(page, 50);
  await expect(requests(page)).toBeVisible();
});

test('accepts D-pad, left stick, both Gas and Brake bindings, and Start from a standard controller', async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page);
  const setPad = (axes: number[], held: number[]) => page.evaluate(({ axes, held }) => {
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [{
        connected: true,
        mapping: 'standard',
        axes,
        buttons: Array.from({ length: 17 }, (_, index) => ({ pressed: held.includes(index) })),
      }],
    });
  }, { axes, held });
  // Poll the new pad state, then step the simulation with that state held.
  const stepPad = async (axes: number[], held: number[], ms: number) => {
    await setPad(axes, held);
    await advance(page, 17);
    await advance(page, ms);
    return (await snapshot(page)).state.run.van;
  };
  const dpad = await stepPad([0, 0], [12, 15], 500);
  expect(dpad.speed).toBeGreaterThan(1);
  expect(dpad.yaw).toBeGreaterThan(0);
  const trigger = await stepPad([-0.8, -0.8], [7], 500);
  expect(trigger.speed - dpad.speed).toBeGreaterThan(dpad.speed);
  expect(trigger.yaw).toBeLessThan(dpad.yaw);
  const backing = await stepPad([0, 0.8], [], 750);
  expect(backing.speed).toBeLessThan(0);
  const reverseStop = await stepPad([0, 0.8], [6], 500);
  expect(reverseStop.speed).toBe(0);
  const gas = await stepPad([0, 0], [0], 650);
  expect(gas.speed).toBeGreaterThan(0);
  const forwardStop = await stepPad([0, 0], [0, 1], 500);
  expect(forwardStop.speed).toBe(0);
  await stepPad([0, 0], [9], 100);
  await expect(menuStatus(page)).toContainText('Paused.');
  await stepPad([0, 0], [], 100);
  await stepPad([0, 0], [9], 100);
  await expect(menu(page)).toBeHidden();
});

for (const viewport of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]) {
  test.describe(`opening view at ${viewport.width} × ${viewport.height}`, () => {
    const phone = viewport.width !== 1280;
    test.use({ viewport, hasTouch: phone, isMobile: phone });

    test('fits the morning ride list and uses full-size targets', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page, false);
      await expect(requests(page)).toBeVisible();
      await expect(page.locator('#preview-controls')).toBeHidden();
      const rides = menu(page).getByRole('button', { name: /^(Airport|Hotel)/ });
      await expect(rides).toHaveCount(5);
      await expect(menu(page).locator('#menu-progress')).toContainText('Airport passengers this week: 0 of 200');
      await expect(rides.filter({ hasText: /^Hotel .*\$/ }).first()).toBeVisible();
      for (const button of await rides.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = (await button.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      await chooseAirport(page);
      await expect(menu(page)).toBeHidden();
    });

    test('shows the pick-up label clear of the HUD and lower control area', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page, false);
      await waitForArt(page);
      await chooseAirport(page);
      const label = page.locator('#pickup-label');
      await expect(label).toBeInViewport({ ratio: 1 });
      const marker = (await label.boundingBox())!;
      const hud = (await page.locator('#hud').boundingBox())!;
      const overlapsHud = marker.x < hud.x + hud.width && marker.x + marker.width > hud.x &&
        marker.y < hud.y + hud.height && marker.y + marker.height > hud.y;
      expect(overlapsHud).toBe(false);
      expect(marker.y + marker.height).toBeLessThan(viewport.height / 2);
    });
  });
}

test('picks a later bag first and leaves the first bag available', async ({ page }) => {
  await boot(page);
  await restoreRun(page, (run) => Object.assign(run.van, PICKUP, { speed: 0 }));
  const button = page.locator('#luggage-action');
  await button.focus();
  await page.keyboard.press('Enter');
  await advance(page, 34);

  const { run } = (await snapshot(page)).state as { run: RunState };
  const last = run.loading!.bags.length - 1;
  await restoreRun(page, (run) => Object.assign(run.loading!.walker!, bagPosition(run.van, last)));
  await expect(page.locator('#luggage-status')).toContainText(`Pick up bag ${last + 1}`);
  await button.click();
  await advance(page, 34);
  expect((await snapshot(page)).state.run.loading.carriedBag).toBe(last);

  await restoreRun(page, (run) => Object.assign(run.loading!.walker!, luggageTarget(run.loading!, run.van).point));
  // A click without a pointer sequence also activates the native button.
  await button.evaluate((element: HTMLButtonElement) => element.click());
  await advance(page, 34);
  expect((await snapshot(page)).state.run.loading.loadedBags).toEqual([last]);
  await restoreRun(page, (run) => Object.assign(run.loading!.walker!, bagPosition(run.van, 0)));
  await expect(page.locator('#luggage-status')).toContainText('Pick up bag 1');
  await button.click();
  await advance(page, 34);
  expect((await snapshot(page)).state.run.loading).toMatchObject({ loadedBags: [last], carriedBag: 0 });
});

test('leaves the bags and drives away using the keyboard', async ({ page }) => {
  await boot(page);
  const shortcut = page.locator('#luggage-shortcut');
  await expect(shortcut).toBeHidden();
  await restoreRun(page, (run) => Object.assign(run.van, PICKUP, { speed: 0 }));
  const action = page.getByRole('button', { name: 'Get out', exact: true });
  await expect(action).toBeVisible();
  await expect(shortcut).toHaveAccessibleName('Leave bags');
  await expect(shortcut).toHaveAttribute('aria-keyshortcuts', 'F');
  await expect(shortcut).toBeInViewport({ ratio: 1 });
  await action.focus();
  await page.keyboard.press('Tab');
  await expect(shortcut).toBeFocused();

  await page.locator('#game').focus();
  await page.keyboard.down('KeyF');
  await advance(page, 34);
  await page.keyboard.up('KeyF');
  await expect(shortcut).toBeHidden();
  await expect(page.getByRole('heading', { name: /Boarding passengers/ })).toBeVisible();
  await expect(page.locator('#tip-notice')).toHaveText('Bags left behind. No tip for this stop.');
  await advance(page, 3_200);
  await page.keyboard.down('ArrowUp');
  await advance(page, 300);
  await page.keyboard.up('ArrowUp');
  const { run } = (await snapshot(page)).state as { run: RunState };
  expect(run).toMatchObject({ phase: 'dropoff', loading: null, tips: 0 });
  expect(run.van.speed).toBeGreaterThan(0);
  await expect(page.locator('#on-board')).toHaveText(`On board ${run.active!.passengers}`);
  await expect(page.locator('#luggage-status')).toBeEmpty();
});

test.describe('leaving bags by touch', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

  test('gets in with a second finger and leaves the pickup without loading', async ({ page }) => {
    await boot(page);
    await restoreRun(page, (run) => Object.assign(run.van, PICKUP, { speed: 0 }));
    await page.getByRole('button', { name: 'Get out', exact: true }).tap();
    await advance(page, 34);
    const shortcut = page.locator('#luggage-shortcut');
    await expect(shortcut).toHaveAccessibleName('Get in');

    const joystick = page.locator('[data-stick="direction"]');
    const resting = (await joystick.boundingBox())!;
    const stick = { id: 1, x: Math.floor(resting.x + resting.width - 2), y: Math.floor(resting.y + resting.height / 2) };
    const forward = { ...stick, y: stick.y - 45 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [forward] });
    await advance(page, 300);

    await shortcut.evaluate((button) => button.addEventListener('pointerdown', (event) => {
      if (event instanceof PointerEvent && event.pointerType === 'touch' && !event.isPrimary) {
        button.setAttribute('data-second-touch', 'true');
      }
    }, { once: true }));
    const box = (await shortcut.boundingBox())!;
    const ring = (await joystick.boundingBox())!;
    const action = (await page.locator('#luggage-action').boundingBox())!;
    expect(ring.x + ring.width).toBeLessThan(Math.min(box.x, action.x));
    const tap = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [forward, tap] });
    await expect(shortcut).toHaveAttribute('data-second-touch', 'true');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await advance(page, 34);
    await expect(shortcut).toHaveAccessibleName('Leave bags');
    expect((await snapshot(page)).state.run.loading).toMatchObject({ walker: null, loadedBags: [] });
    await expect(page.getByRole('button', { name: 'Get out', exact: true })).toBeVisible();

    await shortcut.tap();
    await advance(page, 34);
    await expect(shortcut).toBeHidden();
    await expect(page.locator('#tip-notice')).toHaveText('Bags left behind. No tip for this stop.');
    await advance(page, 3_200);
    const gas = page.getByRole('button', { name: 'Gas', exact: true });
    await expect(gas).toBeVisible();
    const pedal = (await gas.boundingBox())!;
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: pedal.x + pedal.width / 2, y: pedal.y + pedal.height / 2 }],
    });
    await advance(page, 300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const { run } = (await snapshot(page)).state as { run: RunState };
    expect(run).toMatchObject({ phase: 'dropoff', loading: null, tips: 0 });
    expect(run.van.speed).toBeGreaterThan(0);
    await expect(page.locator('#on-board')).toHaveText(`On board ${run.active!.passengers}`);
    await expect(page.locator('#luggage-status')).toBeEmpty();
  });
});

for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 667, height: 375 }]) {
  test.describe(`touch at ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

    test('opens and closes Help by touch without advancing the shift', async ({ page }) => {
      await boot(page);
      const help = page.getByRole('button', { name: 'Help', exact: true });
      const before = (await snapshot(page)).state.run.elapsedTicks;
      await help.tap();
      await advance(page, 17);
      await expect(menu(page).getByText('Trips and directions')).toBeVisible();
      await expect(menu(page).getByRole('button', { name: 'Close Help' })).toBeInViewport();
      await expect(page.locator('#preview-controls')).toBeHidden();
      await advance(page, 500);
      expect((await snapshot(page)).state.run.elapsedTicks).toBe(before);
      await menu(page).getByRole('button', { name: 'Close Help' }).tap();
      await advance(page, 17);
      await expect(page.locator('#preview-controls')).toBeVisible();
    });

    test('fits both pickup buttons and changes touch controls for luggage', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const { tick, state } = await snapshot(page);
      Object.assign(state.run.van, PICKUP, { speed: 0 });
      await page.evaluate(({ tick, state }) => window.__gm?.restore({ saveSchemaVersion: 1, data: state }, tick), { tick, state });
      await advance(page, 17);
      const action = page.getByRole('button', { name: 'Get out', exact: true });
      const shortcut = page.locator('#luggage-shortcut');
      const luggage = page.locator('#luggage-status');
      const gps = page.getByRole('region', { name: 'GPS' });
      const checkPickupButtons = async () => {
        const occupied = [gps, page.locator('#hud'), page.locator('[data-ogm-stick-zone="direction"]'), page.locator('[data-stick="direction"]')];
        const boxes = await Promise.all(occupied.map((region) => region.boundingBox()));
        for (const button of [page.locator('#luggage-action'), shortcut]) {
          await expect(button).toBeInViewport({ ratio: 1 });
          const box = (await button.boundingBox())!;
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          for (const other of boxes) {
            expect(other).not.toBeNull();
            expect(box.x < other!.x + other!.width && other!.x < box.x + box.width &&
              box.y < other!.y + other!.height && other!.y < box.y + box.height).toBe(false);
          }
          boxes.push(box);
        }
      };
      await expect(gps).toBeInViewport({ ratio: 1 });
      await expect(action).toBeEnabled();
      await expect(shortcut).toHaveAccessibleName('Leave bags');
      await checkPickupButtons();
      await page.getByRole('button', { name: 'Pause' }).tap();
      await advance(page, 34);
      await expect(shortcut).toBeHidden();
      await menu(page).getByRole('button', { name: 'Resume' }).tap();
      await advance(page, 34);
      await expect(luggage).toHaveText(/Bags loaded 0 of [234] · Get out/);
      await action.tap();
      await advance(page, 17);
      await expect(luggage).toHaveText(/Bags loaded 0 of [234] · Pick up bag 1/);
      await expect(shortcut).toHaveAccessibleName('Get in');
      await checkPickupButtons();
      await expect(page.getByRole('button', { name: 'Gas', exact: true })).toBeHidden();
      await expect(page.getByRole('button', { name: 'Brake', exact: true })).toBeHidden();
      await expect(page.locator('[data-stick="direction"]')).toBeInViewport();
      const { run } = (await snapshot(page)).state;
      expect(run.loading.walker).toBeTruthy();
      expect(run.van.speed).toBe(0);
      expect(run.elapsedTicks).toBeGreaterThan(state.run.elapsedTicks);

      const seated = await snapshot(page);
      const stop = seated.state.run.loading;
      stop.loadedBags = [...stop.bags.keys()];
      stop.walker = null;
      await page.evaluate(({ tick, state }) => window.__gm?.restore({ saveSchemaVersion: 1, data: state }, tick), seated);
      await advance(page, 17);
      const board = page.getByRole('button', { name: 'Pick up passengers', exact: true });
      await expect(shortcut).toBeHidden();
      await expect(board).toBeInViewport({ ratio: 1 });
      const target = (await board.boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      await board.tap();
      await advance(page, 17);
      await expect(page.getByRole('heading', { name: /Boarding passengers/ })).toBeVisible();
      await advance(page, 3_200);
      await expect(page.locator('#on-board')).toHaveText(`On board ${run.active.passengers}`);
      await expect(page.getByRole('button', { name: 'Gas', exact: true })).toBeVisible();
    });

    test('walks with the touch joystick and picks up a bag with a second finger', async ({ page }) => {
      await boot(page);
      await restoreRun(page, (run) => Object.assign(run.van, PICKUP, { speed: 0 }));
      const action = page.locator('#luggage-action');
      await action.tap();
      await advance(page, 34);
      await expect(action).toHaveAccessibleName('Pick up bag');
      const { run } = (await snapshot(page)).state as { run: RunState };
      const start = run.loading!.walker!;
      const firstBag = bagPosition(run.van, 0);
      await action.tap();
      await advance(page, 34);
      await expect(page.locator('#hint')).toHaveText('Walk closer to a bag: walk forward, 3 m');
      await expect(page.locator('#luggage-announcement')).toHaveText('Walk closer to a bag: walk forward, 3 m');
      await expect(action).toBeInViewport({ ratio: 1 });

      const zone = (await page.locator('[data-ogm-stick-zone="direction"]').boundingBox())!;
      const stickStart = { id: 1, x: Math.round(zone.width * 0.7), y: Math.round(zone.y + zone.height * 0.65) };
      const stickForward = { ...stickStart, y: stickStart.y - 45 };
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stickStart] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [stickForward] });
      await advance(page, 500);
      const walking = (await snapshot(page)).state.run.loading.walker;
      expect(distance(walking, firstBag)).toBeLessThan(distance(start, firstBag) - 0.5);
      await expect(page.locator('#hint')).toBeHidden();

      await action.evaluate((button: HTMLButtonElement) => {
        button.addEventListener('pointerdown', (event) => {
          button.dataset.secondTouch = String(event.pointerType === 'touch' && !event.isPrimary);
        });
        button.addEventListener('click', () => { button.dataset.clicked = 'true'; });
      });
      const box = (await action.boundingBox())!;
      const tap = { id: 2, x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stickForward, tap] });
      await expect(action).toHaveAttribute('data-second-touch', 'true');
      await advance(page, 100);
      const withTwoFingers = (await snapshot(page)).state.run.loading;
      expect(distance(withTwoFingers.walker, firstBag)).toBeLessThan(distance(walking, firstBag));
      expect(withTwoFingers.carriedBag).toBeNull();
      // CDP touchEnd releases all contacts in the gesture.
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await advance(page, 34);
      await expect(action).toHaveAccessibleName('Load bag');
      await expect(action).not.toHaveAttribute('data-clicked', 'true');
      expect((await snapshot(page)).state.run.loading).toMatchObject({ loadedBags: [], carriedBag: 0 });

      // Some browsers emit a touch-generated click after pointerup for a tap.
      await action.evaluate((button) => button.dispatchEvent(new PointerEvent('click', {
        bubbles: true, detail: 1, pointerType: 'touch',
      })));
      await advance(page, 34);
      const afterClick = (await snapshot(page)).state.run.loading;
      expect(afterClick).toMatchObject({ loadedBags: [], carriedBag: 0 });
      expect(afterClick.reachMiss).toBeUndefined();
    });

    test('keeps GPS readable and clear of the road centre and driving controls', async ({ page }) => {
      await boot(page);
      const gps = page.getByRole('region', { name: 'GPS' });
      await expect(gps).toBeInViewport({ ratio: 1 });
      await expect(gps.getByRole('img')).toHaveAccessibleDescription(/Pick-up Continue straight for 40 m/);
      const box = (await gps.boundingBox())!;
      expect(box.x).toBeGreaterThan(viewport.width / 2);
      expect(box.y + box.height).toBeLessThan(viewport.height / 2);
      for (const button of ['Gas', 'Brake', 'Pause', 'Restart day', 'Help']) {
        const control = (await page.getByRole('button', { name: button, exact: true }).boundingBox())!;
        const overlaps = box.x < control.x + control.width && control.x < box.x + box.width &&
          box.y < control.y + control.height && control.y < box.y + box.height;
        expect(overlaps, button).toBe(false);
      }
      const live = page.locator('#gps-announcement');
      const first = await live.textContent();
      await page.keyboard.down('ArrowUp');
      await advance(page, 1_600);
      await page.keyboard.up('ArrowUp');
      await expect(gps.locator('#gps-text')).not.toHaveText('Continue straight for 40 m');
      await expect(live).toHaveText(first!);

      await restoreRun(page, (run) => {
        run.phase = 'dropoff';
        Object.assign(run.van, roadViews.roundabout, { speed: 0 });
      });
      await expect(gps.getByRole('img')).toHaveAccessibleDescription(/second exit/);
      await expect(gps).toBeInViewport({ ratio: 1 });
      const roundaboutBox = (await gps.boundingBox())!;
      expect(roundaboutBox.y + roundaboutBox.height).toBeLessThan(viewport.height / 2);
      const instruction = gps.locator('#gps-text');
      expect(await instruction.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    });

    test('fits the controls and supports floating drag, Gas, Brake and release', async ({ page }) => {
      test.setTimeout(90_000);
      await boot(page);
      const gas = page.getByRole('button', { name: 'Gas' });
      const brake = page.getByRole('button', { name: 'Brake' });
      const stick = page.locator('[data-stick="direction"]');
      const zone = page.locator('[data-ogm-stick-zone="direction"]');
      const boxes = [];
      for (const control of [gas, brake, stick, page.locator('#pause'), page.locator('#restart'), page.locator('#help')]) {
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
      const hud = (await page.locator('#hud').boundingBox())!;
      for (const box of boxes.slice(0, 3)) {
        expect(box.y).toBeGreaterThan(hud.y + hud.height);
        expect(box.x + box.width <= viewport.width / 2 || box.x >= viewport.width / 2).toBe(true);
      }
      const zoneBox = (await zone.boundingBox())!;
      expect(zoneBox).toEqual({ x: 0, y: viewport.height / 2, width: viewport.width / 2, height: viewport.height / 2 });
      expect(zoneBox.y).toBeGreaterThan(hud.y + hud.height);

      const [gasBox, brakeBox, stickBox] = boxes;
      expect(gasBox.x).toBeGreaterThanOrEqual(zoneBox.x + zoneBox.width);
      expect(brakeBox.x).toBeGreaterThanOrEqual(zoneBox.x + zoneBox.width);
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { id: number; x: number; y: number }[]) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const start = { x: Math.round(zoneBox.width * 0.8), y: Math.round(zoneBox.y + zoneBox.height * 0.4) };
      const stickAt = (dx: number, dy: number) => ({ id: 1, x: start.x + dx, y: start.y + dy });
      const gasPoint = { id: 2, x: gasBox.x + gasBox.width / 2, y: gasBox.y + gasBox.height / 2 };
      const brakePoint = { id: 3, x: brakeBox.x + brakeBox.width / 2, y: brakeBox.y + brakeBox.height / 2 };
      const van = async () => (await snapshot(page)).state.run.van;

      await touch('touchStart', [stickAt(0, 0)]);
      const anchored = (await stick.boundingBox())!;
      expect(anchored.x + anchored.width / 2).toBeCloseTo(start.x);
      expect(anchored.y + anchored.height / 2).toBeCloseTo(start.y);
      await advance(page, 100);
      expect((await van()).speed).toBe(0);

      await touch('touchMove', [stickAt(-22, -32)]);
      await advance(page, 600);
      const cruising = await van();
      expect(cruising.speed).toBeGreaterThan(1);
      expect(cruising.yaw).toBeLessThan(0);
      expect(cruising.steering).toBeLessThan(0);
      expect(cruising.steering).toBeGreaterThan(-0.6);

      await touch('touchMove', [stickAt(46, 8)]);
      await touch('touchStart', [stickAt(46, 8), gasPoint]);
      await advance(page, 350);
      const boosting = await van();
      expect(boosting.speed).toBeGreaterThan(cruising.speed);
      expect(boosting.steering).toBeGreaterThan(0.75);

      // Gas must release independently if the browser drops its pointer capture.
      await gas.evaluate((button) => {
        button.addEventListener('pointermove', (event) => {
          if (event instanceof PointerEvent) button.releasePointerCapture(event.pointerId);
        }, { once: true });
      });
      await touch('touchMove', [stickAt(45, 8), { ...gasPoint, y: gasPoint.y - 2 }]);
      await touch('touchMove', [stickAt(44, 8), { ...gasPoint, y: gasPoint.y - 4 }]);
      await advance(page, 200);
      const coasting = await van();
      expect(coasting.speed).toBeLessThan(boosting.speed);
      expect(coasting.steering).toBeGreaterThan(0.75);

      // Recover a final touchend that arrives without a corresponding pointerup.
      await page.evaluate(() => window.dispatchEvent(new TouchEvent('touchend')));
      expect(await stick.boundingBox()).toEqual(stickBox);
      await advance(page, 300);
      expect((await van()).steering).toBe(0);
      await touch('touchEnd', []);

      await touch('touchStart', [gasPoint]);
      await advance(page, 300);
      expect((await van()).speed).toBeGreaterThan(0);
      await touch('touchStart', [gasPoint, brakePoint]);
      await advance(page, 700);
      expect((await van()).speed).toBe(0);
      await touch('touchEnd', []);
      await touch('touchStart', [gasPoint]);
      await advance(page, 250);
      expect((await van()).speed).toBeGreaterThan(0);
      await touch('touchEnd', []);

      for (const event of ['blur', 'pagehide']) {
        await touch('touchStart', [stickAt(0, 0)]);
        await touch('touchMove', [stickAt(14, 45)]);
        await advance(page, 1_000);
        const reversing = await van();
        expect(reversing.speed).toBeLessThan(0);
        expect(reversing.steering).toBeGreaterThan(0);
        await page.evaluate((type) => window.dispatchEvent(new Event(type)), event);
        await advance(page, 300);
        expect((await van()).steering).toBe(0);
        expect((await van()).speed).toBeGreaterThan(reversing.speed);
        await touch('touchEnd', []);
      }

      await page.getByRole('button', { name: 'Pause' }).tap();
      await advance(page, 50);
      await expect(menuStatus(page)).toContainText('Paused.');
      await expect(gas).toBeHidden();
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toHaveCount(0);
      const restart = page.getByRole('button', { name: 'Restart day', exact: true });
      await expect(restart).toHaveCount(1);
      const drivingActions = page.locator('#hud .run-actions').filter({ has: page.locator('#pause') });
      await expect(drivingActions).toHaveAttribute('inert', '');
      await expect(drivingActions).toHaveAttribute('aria-hidden', 'true');
      await restart.tap();
      await advance(page, 50);
      await expect(requests(page)).toBeVisible();

      await chooseAirport(page);
      await page.keyboard.down('ShiftLeft');
      await advance(page, 100);
      await page.keyboard.up('ShiftLeft');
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
        const driving = [...document.querySelectorAll('#game, #preview-controls *')];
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

test('selects a hotel with the keyboard, freezes the paused clock, and announces the next day', async ({ page }) => {
  test.setTimeout(90_000);
  await boot(page, false);
  const ride = menu(page).getByRole('button').first();
  await expect(ride).toBeFocused();
  await advance(page, 30_000);
  expect((await snapshot(page)).state.run.elapsedTicks).toBe(0);
  await page.keyboard.press('ArrowDown');
  await expect(menu(page).getByRole('button', { name: /^Hotel/ }).first()).toBeFocused();
  await page.keyboard.press('Enter');
  await advance(page, 1_017);
  const canvas = page.getByLabel('Shuttle play area');
  await expect(canvas).toBeFocused();
  const run = (await snapshot(page)).state.run;
  expect(run.active.destination).toBe('hotel');
  const clock = page.locator('#time');
  await expect(clock).toHaveText('9:00 AM');
  await expect(clock).toHaveAttribute('aria-live', 'off');
  const announcement = await page.locator('#announcement').textContent();
  const firstQuarterTick = Math.ceil(run.durationTicks / 32);
  await advance(page, (firstQuarterTick - run.elapsedTicks + 1) * FIXED_DT * 1_000);
  await expect(clock).toHaveText('9:15 AM');
  await expect(page.locator('#announcement')).toHaveText(announcement!);
  const beforePause = (await snapshot(page)).state.run;
  await page.keyboard.press('KeyP');
  await advance(page, 16_000);
  await expect(clock).toHaveText('9:15 AM');
  await expect(menu(page).getByRole('button', { name: 'Resume' })).toBeFocused();
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.press('KeyW');
  await advance(page, 1_000);
  expect((await snapshot(page)).state.run.van).toEqual(beforePause.van);
  expect((await snapshot(page)).state.run.elapsedTicks).toBe(beforePause.elapsedTicks);
  await page.keyboard.press('Escape');
  await advance(page, 34);
  await expect(canvas).toBeFocused();
  await page.keyboard.down('ShiftLeft'); // A repeat from the key held in the menu.
  await advance(page, 1_000);
  expect((await snapshot(page)).state.run.van).toEqual(beforePause.van);
  await page.keyboard.up('ShiftLeft');
  await advance(page, DEFAULT_DESIGN.globals['day.seconds'] * 1_000);
  await expect(clock).toHaveText('5:00 PM');
  await expect(menuStatus(page)).toContainText('Day 1 complete. The shift ended at 5:00 PM.');
  await expect(menuStatus(page)).toContainText('Airport passengers 0');
  await expect(menuStatus(page)).toContainText('Hotel pay $0');
  await expect(menu(page).locator('#menu-tips')).toHaveText('Day tips $0.');
  await expect(menuStatus(page)).toContainText('Trips 0');
  await expect(menuStatus(page)).toContainText('Crashes 0');
  await expect(menu(page).getByRole('button', { name: 'Start next day' })).toBeFocused();
  await page.keyboard.press('Enter');
  await advance(page, 17);
  await expect(page.getByRole('heading', { name: 'Day 2 ride requests' })).toBeVisible();
  expect((await snapshot(page)).state.run.elapsedTicks).toBe(0);
});

test('moves and selects a ride from a controller', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    document.addEventListener('test-pad', (event) => {
      const held: number[] = (event as CustomEvent<number[]>).detail;
      buttons.forEach((button, index) => { button.pressed = held.includes(index); });
    });
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [{ index: 0, connected: true, mapping: 'standard', axes: [0, 0], buttons }],
    });
  });
  const pad = (held: number[]) => page.evaluate((detail) => {
    document.dispatchEvent(new CustomEvent('test-pad', { detail }));
  }, held);
  await boot(page, false);
  await expect(menu(page).getByRole('button').first()).toBeFocused();
  await pad([13]);
  await expect(menu(page).getByRole('button', { name: /^Hotel/ }).first()).toBeFocused();
  await pad([0]);
  await expect.poll(async () => {
    await advance(page, 17);
    return (await snapshot(page)).state.run.active?.destination;
  }).toBe('hotel');
  await pad([]);
  await expect(menu(page)).toBeHidden();

  const { tick, state } = await snapshot(page);
  Object.assign(state.run.van, PICKUP, { speed: 0 });
  await page.evaluate(({ tick, state }) => window.__gm?.restore({ saveSchemaVersion: 1, data: state }, tick), { tick, state });
  await advance(page, 17);
  await expect(page.locator('#luggage-status')).toContainText('Get out');
  await pad([2]);
  await expect.poll(async () => {
    await advance(page, 34);
    return (await snapshot(page)).state.run.loading?.walker;
  }).toBeTruthy();
  await pad([]);

  await pad([9]);
  await expect.poll(async () => {
    await advance(page, 34);
    return (await snapshot(page)).state.paused;
  }).toBe(true);
  await pad([]);
  await expect(menu(page).getByRole('button', { name: 'Resume' })).toBeFocused();
  for (const name of ['Restart day', 'Restart run…', 'Help']) {
    await pad([13]);
    await expect(menu(page).getByRole('button', { name, exact: true })).toBeFocused();
    await pad([]);
    await page.waitForTimeout(50);
  }
  await pad([0]);
  await expect.poll(async () => {
    await advance(page, 17);
    return (await snapshot(page)).state.helpOpen;
  }).toBe(true);
  await pad([]);
  await expect(menu(page).getByRole('heading', { name: 'Trips and directions' })).toBeVisible();
});

test('shows weekly progress and confirms a separate run reset', async ({ page }) => {
  await boot(page, false);
  await menu(page).getByRole('button', { name: 'Restart run…' }).click();
  await advance(page, 17);
  await expect(menu(page).getByRole('heading', { name: 'Restart the run?' })).toBeVisible();
  await expect(menu(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await advance(page, 17);
  await expect(requests(page)).toBeVisible();
  await menu(page).getByRole('button', { name: 'Restart run…' }).click();
  await advance(page, 17);
  await menu(page).getByRole('button', { name: 'Confirm restart run' }).click();
  await advance(page, 17);
  await expect(requests(page)).toBeVisible();
  await expect(menu(page).locator('#menu-progress')).toHaveText('Week 1 · Airport passengers this week: 0 of 200 · $0 · On board 0');
});

test('captures all four road types from the driver’s seat', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await boot(page);
  await waitForArt(page);
  for (const [name, pose] of Object.entries(roadViews)) {
    await restoreRun(page, (run) => {
      run.phase = 'dropoff';
      Object.assign(run.van, pose, { speed: 0 });
    });
    expect((await snapshot(page)).state.run.van).toMatchObject(pose);
    await expect(page.getByRole('img', { name: 'Route map' })).toHaveAccessibleDescription(/Airport/);
    if (name === 'roundabout') {
      await expect(page.locator('#gps-text')).toContainText('At the roundabout, take the second exit');
    }
    await page.screenshot({ path: join(testInfo.project.outputDir, `road-${name}.png`) });
  }
});
