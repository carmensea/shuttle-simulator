export const HIGHWAY = { from: 45, to: 165, width: 22.5, signs: [75, 135] };
export const ROUNDABOUT = { x: 155, scale: 18.75, radius: 10.8, centreRadius: 6.56 };
export const ROUNDABOUT_HALF = ROUNDABOUT.scale * 1.5;
export const OVERPASS = { z: 1, clearance: 5, width: 8 };
export const bridgePillars = [-9.55, 9.55].flatMap((x) => [-2.7, 2.7].map((offset) =>
  ({ x, z: OVERPASS.z + offset, width: 1.4, depth: 1.4 })));
export const WORK_ZONE = { from: -55, to: -92, sign: -43 };
export const workBarriers = Array.from({ length: 9 }, (_, i) =>
  ({ x: 6.3, z: -58 - i * 4, width: 0.8, depth: 2.25 }));
export const workCones = Array.from({ length: 12 }, (_, i) =>
  ({ x: i < 2 || i > 9 ? 6.4 + (i % 2) * 0.6 : 0.9, z: -53 - i * 3.75 }));
