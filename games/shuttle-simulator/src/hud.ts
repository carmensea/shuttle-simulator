import { FIXED_DT } from '@gm/sdk/core';

import { routeHint, type RunState } from './sim.js';

type Marker = { x: number; y: number } | null;

const timeText = (ticks: number) => (Math.floor(ticks / 6) / 10).toFixed(1) + ' s';

export function createHud(command: (action: 'pause' | 'restart') => void) {
  const abort = new AbortController();
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const pause = get<HTMLButtonElement>('pause');
  const restart = get<HTMLButtonElement>('restart');
  const goal = get('goal');
  const hint = get('hint');
  const time = get('time');
  const crashes = get('crashes');
  const best = get('best');
  const speed = get('speed');
  const live = get('announcement');
  const impact = get('impact');
  const pickup = get('pickup-label');
  const airport = get('airport-label');

  pause.disabled = false;
  restart.disabled = false;
  pause.addEventListener('click', () => command('pause'), { signal: abort.signal });
  restart.addEventListener('click', () => command('restart'), { signal: abort.signal });

  let announced = '';
  let announcedCrash = 0;
  let lastCrashAnnouncement = -Infinity;
  function mark(element: HTMLElement, marker: Marker) {
    element.hidden = !marker;
    if (!marker) return;
    element.style.left = `${marker.x}%`;
    element.style.top = `${marker.y}%`;
  }

  function set(element: HTMLElement, value: string) {
    if (element.textContent !== value) element.textContent = value;
  }

  return {
    update(run: RunState, paused: boolean, labels: { pickup: Marker; airport: Marker }) {
      const stage = {
        ready: 'Pick up one passenger',
        pickup: 'Stop at pick-up',
        airport: 'Passenger aboard · Drive to airport',
        complete: 'Run complete',
      }[run.phase];
      set(goal, paused ? 'Paused' : stage);
      set(hint, paused ? 'Select Resume to keep driving.' : routeHint(run));
      set(time, timeText(run.elapsedTicks));
      set(crashes, String(run.crashes));
      set(best, run.bestTicks === null ? '—' : timeText(run.bestTicks));
      const direction = run.van.speed < -0.05 ? 'Reverse · ' : '';
      set(speed, direction + Math.round(Math.abs(run.van.speed) * 3.6) + ' km/h');
      set(pause, paused ? 'Resume' : 'Pause');
      pause.disabled = run.phase === 'complete';
      impact.hidden = paused || run.phase === 'complete' || run.lastCrashTick === null ||
        (run.elapsedTicks - run.lastCrashTick) * FIXED_DT > 1.2;

      const announcement = paused ? 'Paused.' : {
        ready: 'Ready. Start driving, then stop at the pick-up bay.',
        pickup: 'Van started. Stop at the pick-up bay.',
        airport: 'Passenger aboard. Stop at the airport bay.',
        complete: `Run complete in ${timeText(run.elapsedTicks)}. Crashes ${run.crashes}. Best ${timeText(run.bestTicks ?? run.elapsedTicks)}.`,
      }[run.phase];
      if (announced !== announcement) {
        announced = announcement;
        set(live, announcement);
      } else if (!paused && run.phase !== 'complete' && run.crashes > announcedCrash &&
        run.elapsedTicks - lastCrashAnnouncement >= 120) {
        lastCrashAnnouncement = run.elapsedTicks;
        set(live, `Crash. ${run.crashes} total.`);
      }
      if (run.crashes < announcedCrash) lastCrashAnnouncement = -Infinity;
      announcedCrash = run.crashes;
      mark(pickup, labels.pickup);
      mark(airport, labels.airport);
    },
    dispose() { abort.abort(); },
  };
}
