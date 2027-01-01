import { FIXED_DT, SeededRng } from '@gm/sdk/core';

import { clamp, distance, PICKUP, type Point } from './city.js';

export const SHUTTLE = { length: 4.15, width: 1.65, height: 2.05 };
export const PARKED_X = PICKUP.x + 0.45;
const WALK_SPEED = 2.6;
const TURN_RATE = 2.5;
const WALK_MIN_X = 6.1;
const WALK_MAX_X = 11.5;
const WALK_DEPTH = 4.6;
const BODY_EDGE = PARKED_X + SHUTTLE.width / 2 + 0.22;
const BODY_END = SHUTTLE.length / 2 + 0.22;
const REACH = 2.5;
const EASY_REACH = 3.75;

export const bagStyles = [
  { name: 'Red upright case', color: 0xa34036, size: [0.48, 0.69, 0.31] },
  { name: 'Gold duffel', color: 0xb78628, size: [0.68, 0.36, 0.36] },
  { name: 'Green backpack', color: 0x52663a, size: [0.38, 0.51, 0.38] },
  { name: 'Brown travel trunk', color: 0x805539, size: [0.65, 0.47, 0.43] },
] as const;

export interface Walker extends Point {
  yaw: number;
}

export interface LoadingStop {
  bags: number[];
  loadedBags: number[];
  carriedBag: number | null;
  walker: Walker | null;
  tip: number;
  doorTick: number;
  boardingTick?: number;
  reachMiss?: { tick: number; message: string };
}

const BOARDING_WALK_SECONDS = 1.4;
const BOARDING_INTERVAL = 0.14;

export function boardingProgress(stop: LoadingStop, tick: number, index: number) {
  if (stop.boardingTick === undefined) return 0;
  return clamp(((tick - stop.boardingTick) * FIXED_DT - index * BOARDING_INTERVAL) / BOARDING_WALK_SECONDS, 0, 1);
}

export function boardedCount(stop: LoadingStop, tick: number, passengers: number) {
  let count = 0;
  while (count < passengers && boardingProgress(stop, tick, count) === 1) count++;
  return count;
}

export function createLoadingStop(daySeed: number, slot: number): LoadingStop {
  const rng = new SeededRng(daySeed ^ Math.imul(slot + 1, 0x74c3ac59));
  const count = 2 + Math.floor(rng.next() * 3);
  const styles = bagStyles.map((_, index) => index);
  const bags = Array.from({ length: count }, () => styles.splice(Math.floor(rng.next() * styles.length), 1)[0]!);
  return { bags, loadedBags: [], carriedBag: null, walker: null, tip: rng.next() < 0.5 ? 1 + Math.floor(rng.next() * 5) : 0, doorTick: 0 };
}

export function bagPosition(van: Point, index: number): Point {
  return { x: 9.2 + (index % 2) * 0.85, z: van.z - 0.25 + index * 0.68 };
}

export const seatPosition = (van: Point): Point => ({ x: BODY_EDGE + 0.12, z: van.z - 0.85 });
const rearPosition = (van: Point): Point => ({ x: PARKED_X + 0.12, z: van.z + SHUTTLE.length / 2 + 0.65 });

export function headingTo(from: Point, to: Point) {
  return Math.atan2(to.x - from.x, from.z - to.z);
}

interface LuggageTarget {
  label: string;
  point: Point;
  bagIndex?: number;
}

export function luggageTarget(stop: LoadingStop, van: Point): LuggageTarget {
  if (!stop.walker) return { label: 'Get out', point: seatPosition(van) };
  if (stop.carriedBag !== null) return { label: 'Load at luggage door', point: rearPosition(van) };
  let nearest: { bagIndex: number; point: Point; distance: number } | undefined;
  for (const index of stop.bags.keys()) {
    if (stop.loadedBags.includes(index)) continue;
    const point = bagPosition(van, index);
    const metres = distance(stop.walker, point);
    if (!nearest || metres < nearest.distance) nearest = { bagIndex: index, point, distance: metres };
  }
  if (!nearest) return { label: 'Get back in', point: seatPosition(van) };
  const { name } = bagStyles[stop.bags[nearest.bagIndex]!]!;
  return { point: nearest.point, bagIndex: nearest.bagIndex, label: `Pick up bag ${nearest.bagIndex + 1} · ${name}` };
}

export function pickupActionLabel(stop: LoadingStop) {
  if (stop.boardingTick !== undefined) return 'Boarding passengers';
  if (!stop.walker) return stop.loadedBags.length === stop.bags.length ? 'Pick up passengers' : 'Get out';
  if (stop.carriedBag !== null) return 'Load bag';
  return stop.loadedBags.length === stop.bags.length ? 'Get in' : 'Pick up bag';
}

export function luggageShortcutLabel(stop: LoadingStop) {
  if (stop.boardingTick !== undefined || stop.loadedBags.length === stop.bags.length) return;
  return stop.walker ? 'Get in' : 'Leave bags';
}

export function luggageGuidance(stop: LoadingStop, target: LuggageTarget, easier: boolean) {
  const { walker } = stop;
  if (!walker) return;
  const metres = distance(walker, target.point);
  if (metres <= (easier ? EASY_REACH : REACH)) return;
  const angle = headingTo(walker, target.point) - walker.yaw;
  const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
  const direction = Math.abs(turn) < 0.44 ? 'walk forward' : turn > 0 ? 'turn right' : 'turn left';
  const place = target.bagIndex !== undefined ? 'a bag' : stop.carriedBag !== null ? 'the luggage door' : 'the driver’s door';
  return `Walk closer to ${place}: ${direction}, ${Math.ceil(metres)} m`;
}

export function walk(walker: Walker, van: Point, turn: number, stride: number) {
  walker.yaw += clamp(turn, -1, 1) * TURN_RATE * FIXED_DT;
  const travel = clamp(stride, -1, 1) * WALK_SPEED * FIXED_DT;
  const x = clamp(walker.x + Math.sin(walker.yaw) * travel, WALK_MIN_X, WALK_MAX_X);
  const z = clamp(walker.z - Math.cos(walker.yaw) * travel, van.z - WALK_DEPTH, van.z + WALK_DEPTH);
  // Resolve each axis so the player can slide along the exterior of the parked shuttle.
  if (x >= BODY_EDGE || Math.abs(walker.z - van.z) >= BODY_END) walker.x = x;
  if (walker.x >= BODY_EDGE || Math.abs(z - van.z) >= BODY_END) walker.z = z;
}
