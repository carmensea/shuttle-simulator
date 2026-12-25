import type { ControlDecl } from '@ogm/contracts';
import { z } from 'zod';

const sliders = {
  'van.topspeed': ['Top speed (m/s)', 16.5, 10, 24, 0.5],
  'van.cruisefraction': ['Cruise speed (fraction of top speed)', 0.75, 0.3, 0.9, 0.05],
  'van.acceleration': ['Gas and reverse acceleration (m/s²)', 4.8, 2, 9, 0.1],
  'van.braking': ['Braking (m/s²)', 10, 5, 18, 0.5],
  'van.coasting': ['Coasting drag (m/s²)', 1.6, 0.5, 4, 0.1],
  'van.reversespeed': ['Reverse speed (m/s)', 4, 2, 7, 0.5],
  'van.steering': ['Steering response', 1.7, 0.7, 2.5, 0.1],
  'van.highspeedsteering': ['Steering at top speed', 0.52, 0.25, 0.85, 0.01],
  'van.crashspeed': ['Speed retained in traffic crashes', 0.25, 0, 0.5, 0.05],
  'traffic.count': ['Traffic cars', 10, 0, 14, 1],
  'traffic.speed': ['Traffic speed (m/s)', 9.5, 3, 15, 0.5],
  'traffic.variation': ['Traffic speed variation', 0.25, 0, 0.45, 0.05],
  'day.seconds': ['Shift duration (real seconds)', 480, 60, 600, 1],
  'day.requests': ['Ride requests per day', 5, 2, 6, 1],
  'day.airportrequests': ['Airport requests per day', 4, 1, 5, 1],
  'day.airportgroup': ['Passengers per airport request', 12, 1, 12, 1],
  'day.hotelgroupmax': ['Maximum passengers per hotel request', 3, 1, 10, 1],
  'money.repair': ['Crash repair ($)', 20, 0, 1000, 1],
  'money.ticket': ['Red light ticket ($)', 20, 0, 1000, 1],
  'week.livingbill': ['Weekly living bill ($)', 450, 0, 1000, 1],
  'day.hotelpay': ['Hotel pay per passenger ($)', 15, 5, 50, 1],
} as const;

export const WEEK_DAYS = 5;
export const AIRPORT_QUOTA = 200;
export const WEEK_BONUS = 500;

export type Tuning = Record<keyof typeof sliders, number>;

export const controls: ControlDecl[] = Object.entries(sliders).map(([id, [label, value, min, max, step]]) => ({
  id,
  label,
  scope: 'global',
  group: id.startsWith('week.') || id.startsWith('money.') ? 'Money' : id.startsWith('day.') ? 'Trips' : id.startsWith('van.') ? 'Van handling' : 'Traffic',
  path: `/globals/${id}`,
  widget: { kind: 'slider', min, max, step },
  default: value,
}));

const defaults = Object.fromEntries(Object.entries(sliders).map(([id, [, value]]) => [id, value])) as Tuning;
const shape = Object.fromEntries(Object.entries(sliders).map(([id, [, value, min, max]]): [string, z.ZodType<number>] => {
  const range = z.number().min(min).max(max);
  const setting = (id === 'traffic.count' || id.startsWith('day.') || id.startsWith('week.') || id.startsWith('money.') ? range.int() : range).default(value);
  // Older editor designs allowed airport groups of up to 30.
  return [id, id === 'day.airportgroup' ? z.preprocess(
    (input) => typeof input === 'number' && Number.isInteger(input) && input > max && input <= 30 ? max : input,
    setting,
  ) : setting];
})) as Record<keyof Tuning, z.ZodType<number>>;

export const levelDesignSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  globals: z.object(shape).default(defaults),
  entities: z.record(z.string(), z.never()).default({}),
});

export type LevelDesign = z.infer<typeof levelDesignSchema>;
export const DEFAULT_DESIGN = levelDesignSchema.parse({});
