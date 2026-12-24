// Kentora — Dönel kavşak yer çizgileri: girişlerde yol ver çizgisi, halkada dönüş yönü okları.

import { ROUNDABOUT_RADIUS } from './roundaboutTraffic';
import { TRAFFIC_DIR_DX, TRAFFIC_DIR_DY } from './vehicleTraffic';

const HALF_W = 32;
const HALF_H = 16;
const YIELD_DIST = 0.53;

/**
 * (cx, cy): kavşak merkezinin ekran konumu. `arms`: yön koduna göre (+x, +y, −x, −y) kol var mı?
 * Halka yukarıdan bakınca saat yönünün tersine döner (sağdan trafik).
 */
export function drawRoundaboutMarkings(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  arms: readonly unknown[],
  color: string,
): void {
  const at = (gx: number, gy: number): [number, number] => [cx + (gx - gy) * HALF_W, cy + (gx + gy) * HALF_H];
  ctx.strokeStyle = color;

  // Yol ver: giren şeridin (merkeze gelirken sağ yarı) önünde kesik çizgi
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let d = 0; d < 4; d++) {
    if (!arms[d]) continue;
    // Kol yönü d, giriş yönü d+2; sağ normal (−dy, dx)
    const ix = -TRAFFIC_DIR_DX[d];
    const iy = -TRAFFIC_DIR_DY[d];
    for (let k = 0; k < 3; k++) {
      const a = 0.05 + k * 0.085;
      const p = at(-ix * YIELD_DIST - iy * a, -iy * YIELD_DIST + ix * a);
      const q = at(-ix * YIELD_DIST - iy * (a + 0.05), -iy * YIELD_DIST + ix * (a + 0.05));
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(q[0], q[1]);
    }
  }
  ctx.stroke();

  // Yön okları: köşegenlerde (girişlerin arasında), ızgarada açı azalan yönde
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const tip = at(Math.cos(a - 0.16) * ROUNDABOUT_RADIUS, Math.sin(a - 0.16) * ROUNDABOUT_RADIUS);
    const l = at(Math.cos(a + 0.1) * (ROUNDABOUT_RADIUS - 0.045), Math.sin(a + 0.1) * (ROUNDABOUT_RADIUS - 0.045));
    const r = at(Math.cos(a + 0.1) * (ROUNDABOUT_RADIUS + 0.045), Math.sin(a + 0.1) * (ROUNDABOUT_RADIUS + 0.045));
    ctx.moveTo(l[0], l[1]);
    ctx.lineTo(tip[0], tip[1]);
    ctx.lineTo(r[0], r[1]);
  }
  ctx.stroke();
}
