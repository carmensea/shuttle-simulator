import { NORTH, SOUTH, type Point } from './city.js';
import { HIGHWAY, OVERPASS, ROUNDABOUT, ROUNDABOUT_HALF, WORK_ZONE } from './road-layout.js';
import { roadGraph, stopLocations, type Route } from './navigation.js';
import type { Van } from './sim.js';

export function createRouteMap(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const centreX = width / 2;
  const centreY = height / 2;
  const scale = Math.min(width, height) / 180;

  return (van: Van, route: Route) => {
    if (!ctx) return;
    const sin = Math.sin(van.yaw);
    const cos = Math.cos(van.yaw);
    function project({ x, z }: Point) {
      const dx = x - van.x;
      const dz = z - van.z;
      return { x: (dx * cos + dz * sin) * scale, y: (dz * cos - dx * sin) * scale };
    }
    function line(points: readonly Point[]) {
      ctx!.beginPath();
      points.forEach((point, i) => {
        const { x, y } = project(point);
        if (i === 0) ctx!.moveTo(centreX + x, centreY + y);
        else ctx!.lineTo(centreX + x, centreY + y);
      });
      ctx!.stroke();
    }

    ctx.fillStyle = '#22201d';
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#9c968b';
    ctx.lineCap = 'butt';
    ctx.lineWidth = HIGHWAY.width * scale;
    line([{ x: HIGHWAY.from, z: NORTH }, { x: HIGHWAY.to, z: NORTH }]);
    ctx.lineCap = 'round';
    ctx.lineWidth = 12;
    for (const edge of roadGraph) line(edge.points);
    line(Array.from({ length: 49 }, (_, i) => ({
      x: ROUNDABOUT.x + ROUNDABOUT.radius * Math.cos(i * Math.PI / 24),
      z: SOUTH + ROUNDABOUT.radius * Math.sin(i * Math.PI / 24),
    })));
    for (const side of [-1, 1]) line([
      { x: ROUNDABOUT.x, z: SOUTH + side * ROUNDABOUT.radius },
      { x: ROUNDABOUT.x, z: SOUTH + side * (ROUNDABOUT_HALF + 3) },
    ]);
    ctx.save();
    ctx.strokeStyle = '#d6ccb8';
    ctx.lineWidth = 3;
    ctx.lineCap = 'butt';
    ctx.setLineDash([4, 3]);
    line([{ x: -14, z: OVERPASS.z }, { x: 14, z: OVERPASS.z }]);
    line([{ x: 7, z: WORK_ZONE.from }, { x: 7, z: WORK_ZONE.to }]);
    ctx.restore();

    if (route) {
      ctx.strokeStyle = '#ffd577';
      ctx.lineWidth = 6;
      line(route.points);

      const target = project(stopLocations[route.destination]);
      // Keep the destination diamond on the viewport edge until its position comes into range.
      const fit = Math.max(1, Math.abs(target.x) / (centreX - 13), Math.abs(target.y) / (centreY - 13));
      ctx.save();
      ctx.translate(centreX + target.x / fit, centreY + target.y / fit);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd577';
      ctx.strokeStyle = '#22201d';
      ctx.lineWidth = 3;
      ctx.fillRect(-7, -7, 14, 14);
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }

    ctx.beginPath();
    ctx.moveTo(centreX, centreY - 11);
    ctx.lineTo(centreX + 8, centreY + 8);
    ctx.lineTo(centreX, centreY + 5);
    ctx.lineTo(centreX - 8, centreY + 8);
    ctx.closePath();
    ctx.strokeStyle = '#22201d';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  };
}
