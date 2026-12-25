import { BOUNDS, type Point } from './city.js';
import { roadGraph, type Route } from './navigation.js';
import type { Van } from './sim.js';

export function createRouteMap(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  const scale = Math.min((width - 28) / (BOUNDS.east - BOUNDS.west), (height - 36) / (BOUNDS.south - BOUNDS.north));
  const mapX = (x: number) => width / 2 + (x - (BOUNDS.east + BOUNDS.west) / 2) * scale;
  const mapY = (z: number) => 15 + (z - BOUNDS.north) * scale;

  return (van: Van, route: Route) => {
    if (!context) return;
    const ctx = context;
    function line(points: readonly Point[]) {
      ctx.beginPath();
      points.forEach(({ x, z }, i) => {
        if (i === 0) ctx.moveTo(mapX(x), mapY(z));
        else ctx.lineTo(mapX(x), mapY(z));
      });
      ctx.stroke();
    }

    ctx.fillStyle = '#171f26';
    ctx.fillRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#838f95';
    ctx.lineWidth = 9;
    for (const edge of roadGraph) line(edge.points);
    if (route) {
      ctx.strokeStyle = '#ffd577';
      ctx.lineWidth = 5;
      ctx.setLineDash([6, 4]);
      line(route.points);
      ctx.setLineDash([]);
    }

    const arrow = (x: number, y: number, yaw: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(yaw);
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.lineTo(8, 8);
      ctx.lineTo(0, 5);
      ctx.lineTo(-8, 8);
      ctx.closePath();
      ctx.strokeStyle = '#171f26';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    };

    arrow(mapX(van.x), mapY(van.z), van.yaw);
    if (route) {
      const target = route.points.at(-1)!;
      ctx.save();
      ctx.translate(mapX(target.x), mapY(target.z));
      ctx.rotate(Math.PI / 4);
      ctx.strokeStyle = '#171f26';
      ctx.lineWidth = 6;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.strokeStyle = '#ffd577';
      ctx.lineWidth = 3;
      ctx.strokeRect(-7, -7, 14, 14);
      ctx.restore();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 23px system-ui';
    ctx.fillText('N', width - 39, 31);
  };
}
