import { BufferGeometry, Float32BufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';

import { distance } from './city.js';
import type { Route } from './navigation.js';

export function createRoadGuide() {
  const geometry = new BufferGeometry();
  // A notched arrowhead, with its painted face pointing up.
  geometry.setAttribute('position', new Float32BufferAttribute([
    -0.69, 0, 0.55, 0, 0, -0.64, 0.69, 0, 0.55, 0, 0, -0.14,
    -0.39, 0, 0.55, 0.39, 0, 0.55,
  ], 3));
  geometry.setIndex([0, 3, 1, 0, 4, 3, 1, 3, 2, 3, 5, 2]);
  const paint = new MeshBasicMaterial({ color: 0xffd577, fog: false });
  const marks = new InstancedMesh(geometry, paint, 15);
  marks.name = 'route-chevrons';
  marks.frustumCulled = false;
  const transform = new Matrix4();

  return {
    marks,
    sync(route: Route) {
      marks.count = 0;
      if (!route || route.inBay) return;
      const total = route.points.slice(1).reduce((sum, to, i) => sum + distance(route.points[i]!, to), 0);
      const offset = total % 5;
      let nextMark = offset >= 3 ? offset : offset + 5;
      for (let i = 1; i < route.points.length && marks.count < 15; i++) {
        const from = route.points[i - 1]!;
        const to = route.points[i]!;
        const length = distance(from, to);
        while (length >= nextMark && marks.count < 15) {
          const t = nextMark / length;
          const x = from.x + (to.x - from.x) * t;
          const z = from.z + (to.z - from.z) * t;
          marks.setMatrixAt(marks.count++, transform.makeRotationY(Math.atan2(from.x - to.x, from.z - to.z)).setPosition(x, 0.09, z));
          nextMark += 5;
        }
        nextMark -= length;
      }
      marks.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      marks.dispose();
      geometry.dispose();
      paint.dispose();
    },
  };
}
