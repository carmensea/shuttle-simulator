import { FIXED_DT } from '@gm/sdk/core';
import { createMenu } from '@gm/sdk/menu';

import { luggageGuidance, luggageShortcutLabel, luggageTarget, pickupActionLabel, type LoadingStop } from './luggage.js';
import { rideActions } from './manifest.js';
import { routeInstruction, stopNames, type Route } from './navigation.js';
import { createRouteMap } from './route-map.js';
import { lightAhead } from './signals.js';
import { amountOwed, balance, destinationName, isDriving, onBoard, runEnded, shiftTime, weeklyPassengers, weekOutcome, type RunState } from './sim.js';
import { AIRPORT_QUOTA, WEEK_BONUS } from './tuning.js';

type Marker = { x: number; y: number } | null;
export type Command = 'action' | 'luggageShortcut' | 'toggleLuggageReach' | 'help' | 'closeHelp' | 'pause' | 'restart' | 'nextDay' | 'restartRun' | 'confirmRestart' | 'cancelRestart' | typeof rideActions[number];

function summary(run: RunState) {
  return `Airport passengers ${run.airportPeople} · Hotel pay $${run.hotelMoney} · Trips ${run.trips} · Crashes ${run.crashes} · Repairs $${run.repairTotal}`;
}

export function createHud(command: (action: Command) => void, focusGame: () => void) {
  const abort = new AbortController();
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const pause = get<HTMLButtonElement>('pause');
  const restart = get<HTMLButtonElement>('restart');
  const help = get<HTMLButtonElement>('help');
  const helpContent = get('controls-help');
  const helpTopic = get('help-topic');
  const helpPages = [...helpContent.querySelectorAll<HTMLElement>('[data-help-page]')];
  const board = get('on-board');
  const map = createRouteMap(get<HTMLCanvasElement>('route-map'));
  const gpsDestination = get('gps-destination');
  const gpsInstruction = get('gps-text');
  const gpsArrow = get('gps-arrow');
  const gpsAnnouncement = get('gps-announcement');
  let lastInstruction = '';
  const luggageStatus = get('luggage-status');
  const luggageAnnouncement = get('luggage-announcement');
  let announcedMiss: LoadingStop['reachMiss'];
  const luggageControls = get('luggage-controls');
  const luggageAction = get<HTMLButtonElement>('luggage-action');
  const luggageActionLabel = get('luggage-action-label');
  const luggageShortcut = get<HTMLButtonElement>('luggage-shortcut');
  const shortcutLabel = get('luggage-shortcut-label');
  const luggageReach = get<HTMLButtonElement>('luggage-reach');
  const tipNotice = get('tip-notice');
  const speedStat = get('speed-stat');
  const runActions = pause.parentElement!;
  const goal = get('goal');
  const hint = get('hint');
  const time = get('time');
  const crashes = get('crashes');
  const speed = get('speed');
  const week = get('week-number');
  const progress = get('week-progress');
  const cash = get('cash');
  const menuProgress = get('menu-progress');
  const live = get('announcement');
  const impact = get('impact');
  const chargeAnnouncement = get('charge-announcement');
  const light = get('light-ahead');
  const debt = get('debt');
  const owed = get('owed');
  const dialog = get<HTMLDialogElement>('work-menu');
  const title = get('menu-title');
  const detail = get('menu-detail');
  const tips = get('menu-tips');
  const choices = get('menu-choices');
  const rules = get('menu-rules');

  function bindLuggageButton(button: HTMLButtonElement, action: 'action' | 'luggageShortcut') {
    const activate = () => {
      if (!luggageControls.hidden && !button.hidden) command(action);
    };
    button.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') button.setPointerCapture(event.pointerId);
    }, { signal: abort.signal });
    button.addEventListener('pointerup', (event) => {
      if (event.pointerType === 'touch' && button.hasPointerCapture(event.pointerId) &&
          button.contains(document.elementFromPoint(event.clientX, event.clientY))) activate();
    }, { signal: abort.signal });
    button.addEventListener('click', (event) => {
      // Physical touch activates on release, even when the joystick owns the first finger.
      if (event.detail === 0 || !(event instanceof PointerEvent) || event.pointerType !== 'touch') activate();
    }, { signal: abort.signal });
  }
  bindLuggageButton(luggageAction, 'action');
  bindLuggageButton(luggageShortcut, 'luggageShortcut');
  luggageReach.addEventListener('click', () => command('toggleLuggageReach'), { signal: abort.signal });
  pause.addEventListener('click', () => command('pause'), { signal: abort.signal });
  help.addEventListener('click', () => command('help'), { signal: abort.signal });
  restart.addEventListener('click', () => command('restart'), { signal: abort.signal });
  let menu: ReturnType<typeof createMenu> | undefined;
  dialog.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLButtonElement) {
      if (menu && menu.focused !== event.target) menu.focus(event.target);
      event.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, { signal: abort.signal });
  dialog.addEventListener('cancel', (event) => event.preventDefault(), { signal: abort.signal });

  let screen = '';
  dialog.addEventListener('keydown', (event) => {
    if (screen !== 'pause' || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'KeyP') command('pause');
    if (event.code === 'KeyR') command('restart');
  }, { signal: abort.signal });

  let shownRun: RunState | undefined;

  function set(element: HTMLElement, value: string) {
    if (element.textContent !== value) element.textContent = value;
  }

  function showScreen(run: RunState, paused: boolean, confirmingRestart: boolean, helpOpen: boolean) {
    const nextScreen = helpOpen ? 'help' : confirmingRestart ? 'confirmRestart' : paused ? 'pause' : run.phase;
    if (screen === nextScreen && shownRun === run) return false;
    const wasOpen = dialog.open;
    const returningFromHelp = screen === 'help' && !helpOpen;
    screen = nextScreen;
    shownRun = run;
    menu?.dispose();
    menu = undefined;
    const open = helpOpen || confirmingRestart || paused || run.phase === 'requests' || run.phase === 'complete';
    if (!open) {
      if (wasOpen) {
        dialog.close();
        focusGame();
        if (returningFromHelp) help.focus();
      }
      return true;
    }

    const add = (label: string, action: Command | (() => void)) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (typeof action === 'string') button.dataset.action = action;
      button.onclick = typeof action === 'string' ? () => command(action) : action;
      choices.append(button);
      return button;
    };
    choices.replaceChildren();
    tips.hidden = nextScreen !== 'complete';
    set(tips, tips.hidden ? '' : `Day tips $${run.tips}.${weekOutcome(run) ? ` Week tips $${run.priorTips + run.tips}.` : ''}`);
    helpContent.hidden = !helpOpen;
    const showRules = nextScreen === 'requests' && !run.elapsedTicks && run.day === 1;
    set(rules, showRules
      ? `Meet the quota in five days to earn $${WEEK_BONUS}. Missing it ends the run. Pay the living bill at week’s end. Clear any unpaid balance with next week’s bill to keep playing.`
      : '');
    rules.hidden = !showRules;
    const clock = shiftTime(run);

    const outcome = weekOutcome(run);
    if (helpOpen) {
      set(title, 'Help');
      set(detail, 'Time is stopped.');
      let page = 0;
      const previous = add('Previous', () => changePage(-1));
      const next = add('Next', () => changePage(1));
      add('Close Help', 'closeHelp');

      function changePage(offset: number) {
        page += offset;
        helpPages.forEach((section, index) => { section.hidden = page !== index; });
        set(helpTopic, helpPages[page]!.dataset.helpPage!);
        previous.disabled = page === 0;
        next.disabled = page === helpPages.length - 1;
        const follow = offset > 0 && !next.disabled ? next : previous.disabled ? next : previous;
        menu?.focus(follow);
        dialog.scrollTop = 0;
      }
      changePage(0);
    } else if (confirmingRestart) {
      set(title, 'Restart the run?');
      set(detail, 'This resets your week, passengers, cash and amount owed.');
      add('Cancel', 'cancelRestart');
      add('Confirm restart run', 'confirmRestart');
    } else if (paused) {
      set(title, 'Paused');
      set(detail, `${clock}. Time is stopped.`);
      add('Resume', 'pause');
      add('Restart day', 'restart');
      add('Restart run…', 'restartRun');
    } else if (run.phase === 'complete') {
      set(title, outcome === 'met' ? `Week ${run.week} quota met`
        : outcome === 'missed' ? `Week ${run.week} quota missed` : `Day ${run.day} complete`);
      const ended = runEnded(run);
      const pay = outcome === 'met' ? ` Quota payment $${WEEK_BONUS}.` : '';
      const bill = run.settlement;
      const money = bill ? ` Living bill $${bill.bill}. Owed $${bill.owed}. Cash left $${bill.cashLeft}.` : '';
      const result = ended
        ? (outcome === 'missed' ? ' Run over.' : ' Could not clear last week’s debt. Run over.')
        : bill?.owed ? ' Owed amount carries to next week.' : '';
      const day = outcome ? `Day ${run.day} complete. ` : '';
      const repairs = outcome ? ` Week repairs $${run.priorRepairTotal + run.repairTotal}.` : '';
      const owedToday = !bill && amountOwed(run) ? ` Owed $${amountOwed(run)}.` : '';
      set(detail, `${day}${run.result} ${summary(run)}.${repairs}${owedToday}${pay}${money}${result}`);
      if (!ended) add(outcome === 'met' ? 'Start next week' : 'Start next day', 'nextDay');
      if (!outcome) add('Restart day', 'restart');
      add(ended ? 'Start again…' : 'Restart run…', 'restartRun');
    } else {
      set(title, `Day ${run.day} ride requests`);
      const instructions = run.trips
        ? `${run.result} Choose your next ride.`
        : 'Stop in the marked pick-up bay and load the luggage.';
      set(detail, `${clock} · ${instructions}`);
      for (const ride of run.requests) {
        const people = `${ride.passengers} ${ride.passengers === 1 ? 'passenger' : 'passengers'}`;
        const reward = ride.destination === 'hotel' ? ` · $${ride.pay}` : '';
        add(`${destinationName(ride.destination)} · ${people}${reward}`, rideActions[ride.slot]!);
      }
      if (run.elapsedTicks) add('Restart day', 'restart');
      add('Restart run…', 'restartRun');
    }

    if (!helpOpen && !confirmingRestart) add('Help', 'help');
    dialog.scrollTop = 0;
    if (!wasOpen) {
      dialog.showModal();
    }
    menu = createMenu({
      root: dialog,
      rootScreen: !helpOpen && !paused && !confirmingRestart,
      onBack: helpOpen ? () => command('closeHelp') : confirmingRestart ? () => command('cancelRestart') : paused ? () => command('pause') : undefined,
      getGamepads: () => {
        try {
          return navigator.getGamepads?.() ?? [];
        } catch (error) {
          if (error instanceof DOMException && error.name === 'SecurityError') return [];
          throw error;
        }
      },
    });
    if (returningFromHelp) {
      const button = choices.querySelector<HTMLButtonElement>('[data-action="help"]');
      if (button) menu.focus(button);
    }
    return true;
  }

  return {
    update(run: RunState, paused: boolean, confirmingRestart: boolean, helpOpen: boolean, easierLuggage: boolean, route: Route, labels: Record<'pickup' | 'airport' | 'hotel', Marker>) {
      const stop = run.loading;
      const walker = stop?.walker;
      const boarding = stop?.boardingTick !== undefined;
      const stage = stop ? boarding ? 'Boarding passengers' : walker ? 'Load luggage' : 'Stopped at pick-up' : run.phase === 'dropoff' && run.active
        ? `Drive to ${destinationName(run.active.destination)}`
        : run.phase === 'freeDrive' ? 'All rides complete' : 'Stop at pick-up';
      set(goal, `Day ${run.day} · ${stage}`);
      const target = stop && walker && luggageTarget(stop, run.van);
      const label = stop ? pickupActionLabel(stop) : '';
      const shortcut = stop && luggageShortcutLabel(stop);
      const guidance = stop && target && luggageGuidance(stop, target, easierLuggage);
      const miss = stop?.reachMiss;
      const recentMiss = miss && (run.elapsedTicks - miss.tick) * FIXED_DT < 4 ? miss : undefined;
      set(hint, guidance || (run.phase === 'freeDrive' ? 'Drive until the shift ends at 5:00 PM.' : ''));
      hint.classList.toggle('action-feedback', !!guidance && !!recentMiss);
      if (recentMiss !== announcedMiss) {
        announcedMiss = recentMiss;
        luggageAnnouncement.replaceChildren(recentMiss?.message ?? '');
      }
      const luggageText = stop && (!boarding || stop.loadedBags.length === stop.bags.length)
        ? `Bags loaded ${stop.loadedBags.length} of ${stop.bags.length}${boarding ? '' : ` · ${target ? target.label : label}`}` : '';
      set(luggageStatus, luggageText);
      set(luggageActionLabel, label);
      set(shortcutLabel, shortcut || '');
      luggageReach.setAttribute('aria-pressed', String(easierLuggage));
      speedStat.hidden = !!stop;
      restart.hidden = !!walker;
      board.setAttribute('aria-live', boarding ? 'off' : 'polite');
      set(board, `On board ${onBoard(run)}`);
      set(time, shiftTime(run));
      set(crashes, String(run.crashes));
      const direction = run.van.speed < -0.05 ? 'Reverse · ' : '';
      set(speed, direction + Math.round(Math.abs(run.van.speed) * 3.6) + ' km/h');
      const passengers = weeklyPassengers(run);
      const money = `$${balance(run)}`;
      set(week, String(run.week));
      set(progress, `${passengers}/${AIRPORT_QUOTA}`);
      set(cash, money);
      const due = amountOwed(run);
      debt.hidden = due === 0;
      set(owed, `$${due}`);
      const status = `Week ${run.week} · Airport passengers this week: ${passengers} of ${AIRPORT_QUOTA} · ${money}`;
      set(menuProgress, `${status} · On board ${onBoard(run)}`);
      const driving = isDriving(run);
      const menuOpen = helpOpen || confirmingRestart || paused || !driving;
      pause.disabled = menuOpen;
      help.disabled = menuOpen;
      luggageControls.hidden = menuOpen || !stop || boarding;
      luggageShortcut.hidden = luggageControls.hidden || !shortcut;
      const tip = run.lastTip;
      const { bagsLeftTick } = run;
      const leftBags = bagsLeftTick !== undefined && (run.elapsedTicks - bagsLeftTick) * FIXED_DT < 4;
      const tipText = tip && (run.elapsedTicks - tip.tick) * FIXED_DT < 4 ? `Group tipped $${tip.amount}.` : '';
      set(tipNotice, menuOpen ? '' : leftBags ? 'Bags left behind. No tip for this stop.' : tipText);
      if (!menuOpen) {
        const instruction = routeInstruction(route);
        const destination = route ? stopNames[route.destination] : '';
        const instructionText = [instruction.action, instruction.distance].filter(Boolean).join(' ');
        set(gpsDestination, destination);
        set(gpsInstruction, instructionText);
        set(gpsArrow, instruction.arrow);
        const instructionKey = `${destination}|${instruction.action}|${instruction.turnAt?.x},${instruction.turnAt?.z}|${instruction.distance === 'now'}`;
        if (lastInstruction !== instructionKey) {
          lastInstruction = instructionKey;
          set(gpsAnnouncement, [destination, instructionText].filter(Boolean).join('. '));
        }
        map(run.van, route);
      }
      restart.disabled = menuOpen;
      const ahead = menuOpen || stop ? undefined : lightAhead(run.van, run.elapsedTicks);
      set(light, ahead ? `Light ahead: ${ahead.light}` : '');
      const charge = run.lastCharge;
      impact.hidden = menuOpen || !charge || (run.elapsedTicks - charge.tick) * FIXED_DT > 2.5;
      const notice = !impact.hidden && charge
        ? `${charge.kind === 'repair' ? 'Crash repair' : 'Red light ticket'} · $${charge.cost}` : '';
      set(impact, notice);
      set(chargeAnnouncement, notice);
      runActions.inert = menuOpen;
      if (menuOpen) runActions.setAttribute('aria-hidden', 'true');
      else runActions.removeAttribute('aria-hidden');
      if (showScreen(run, paused, confirmingRestart, helpOpen)) {
        const rulesAnnouncement = rules.hidden ? '' : ` ${rules.textContent}`;
        const announcement = dialog.open ? `${title.textContent}. ${detail.textContent} ${tips.textContent} ${status}${rulesAnnouncement}` : stage;
        set(dialog.open ? get('menu-status') : live, announcement);
      }
      for (const [name, marker] of Object.entries(labels)) {
        const element = get(`${name}-label`);
        element.hidden = !marker || dialog.open;
        if (marker) {
          element.style.setProperty('--marker-left', `${marker.x}%`);
          element.style.setProperty('--marker-top', `${marker.y}%`);
        }
      }
    },
    dispose() {
      abort.abort();
      menu?.dispose();
      dialog.close();
    },
  };
}
