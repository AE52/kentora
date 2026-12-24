import { describe, expect, it } from 'vitest';
import { buildRouteGeom, sampleRoute, type RouteSample } from '../src/modern/render/modernTransit';
import { ROUNDABOUT_ISLAND } from '../src/modern/render/roundaboutTraffic';
import { planTrafficDetour, trafficStepOpen } from '../src/modern/render/trafficDetour';
import { roundaboutCells } from '../src/modern/render/transitRoundabout';
import { createEmptyModernGrid } from '../src/modern/sim/mapGen';
import { ROAD_TYPE_TO_CODE, TERRAIN_GRASS, type ModernCityState, type ModernGrid, type ModernTransitLine } from '../src/modern/sim/types';

const ROAD = ROAD_TYPE_TO_CODE.road_2l;

/** 20..32 arası, 4 karo aralıklı kare yol ağı. */
function meshGrid(): ModernGrid {
  const g = createEmptyModernGrid(true);
  g.terrain.fill(TERRAIN_GRASS);
  g.height.fill(100);
  for (let k = 20; k <= 32; k++) {
    for (let q = 20; q <= 32; q += 4) {
      g.road[q * g.w + k] = ROAD;
      g.road[k * g.w + q] = ROAD;
    }
  }
  return g;
}

const line = (x0: number, x1: number, y: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));

describe('Tıkalı kavşakta dolaşım ve dönel kavşakta otobüs', () => {
  it('çıkışı dolu kavşakta araç silinmez: yeri olan çıkıştan hedefe bağlı yeni rota alır', () => {
    const g = meshGrid();
    const path = line(21, 32, 24);
    // idx=2: 23→24 kenarı; kavşak (24,24); doğu çıkışı dolu, güney (1) boş
    const next = planTrafficDetour(g, {}, path, 2, 1 << 1, 7);
    expect(next).not.toBeNull();
    expect(next![0]).toEqual({ x: 23, y: 24 });
    expect(next![1]).toEqual({ x: 24, y: 24 });
    expect(next![2]).toEqual({ x: 24, y: 25 });
    expect(next![next!.length - 1]).toEqual({ x: 32, y: 24 });
    for (let i = 1; i < next!.length; i++) {
      const d = [[1, 0], [0, 1], [-1, 0], [0, -1]].findIndex(([dx, dy]) => next![i].x - next![i - 1].x === dx && next![i].y - next![i - 1].y === dy);
      expect(d, `adım ${i}`).toBeGreaterThanOrEqual(0);
      expect(trafficStepOpen(g, next![i - 1].x, next![i - 1].y, d)).toBe(true);
    }
    // Hiçbir çıkışta yer yoksa rota değişmez
    expect(planTrafficDetour(g, {}, path, 2, 0, 7)).toBeNull();
  });

  it('otobüs ve tramvay adanın çevresinden dolaşır; yol boyunca sıçrama olmaz', () => {
    const g = meshGrid();
    const state = { grid: g, intersections: { '24,24': { mode: 'roundabout' } } } as unknown as ModernCityState;
    const rings = roundaboutCells(state);
    expect([...rings]).toEqual([24 * g.w + 24]);
    const pts = line(20, 28, 24);
    const mk = (kind: 'bus' | 'tram') =>
      ({ id: 1, kind, name: '', stops: [pts[0], pts[pts.length - 1]], path: pts, stopPathIdx: [0, pts.length - 1], active: true }) as unknown as ModernTransitLine;
    const nearest = (kind: 'bus' | 'tram', ringSet?: ReadonlySet<number>) => {
      const geom = buildRouteGeom(mk(kind), g, 0.155, ringSet)!;
      const s: RouteSample = { gx: 0, gy: 0, dx: 0, dy: 0, lo: 0, hi: 0, t: 0, lift: 0 };
      let min = Infinity;
      let jump = 0;
      let px = NaN;
      let py = NaN;
      for (let d = 0; d < geom.total; d += 0.02) {
        sampleRoute(geom, d, s);
        min = Math.min(min, Math.hypot(s.gx - 24.5, s.gy - 24.5));
        if (!Number.isNaN(px)) jump = Math.max(jump, Math.hypot(s.gx - px, s.gy - py));
        px = s.gx;
        py = s.gy;
      }
      return { min, jump };
    };
    for (const kind of ['bus', 'tram'] as const) {
      const ring = nearest(kind, rings);
      expect(ring.min).toBeGreaterThan(ROUNDABOUT_ISLAND);
      expect(ring.jump).toBeLessThan(0.06);
      expect(nearest(kind).min).toBeLessThan(ROUNDABOUT_ISLAND);
    }
  });
});
