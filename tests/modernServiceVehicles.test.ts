import { describe, expect, it } from 'vitest';
import { emergencyPose } from '../src/modern/render/emergencyPose';
import { ROUNDABOUT_ISLAND } from '../src/modern/render/roundaboutTraffic';
import { planTaxiDetour } from '../src/modern/render/taxiDetour';
import { trafficStepOpen } from '../src/modern/render/trafficDetour';
import { trafficDirOf } from '../src/modern/render/vehicleTraffic';
import { sampleTaxiTrip } from '../src/modern/sim/taxi';
import { createEmptyModernGrid } from '../src/modern/sim/mapGen';
import { ROAD_TYPE_TO_CODE, TERRAIN_GRASS, type ModernGrid } from '../src/modern/sim/types';
import { addViaductDistrict, buildCity } from './modernCityFixture';

const ROAD = ROAD_TYPE_TO_CODE.road_2l;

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

const run = (x0: number, x1: number, y: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => ({ x: x0 + i, y }));
const down = (x: number, y0: number, y1: number) => Array.from({ length: y1 - y0 + 1 }, (_, i) => ({ x, y: y0 + i }));

describe('itfaiye, polis ve taksi: dönel kavşak ve dolaşım', () => {
  it('ekip aracı düz, sağ ve sol geçişte adanın çevresinden döner; yol boyunca sıçramaz', () => {
    const w = 150;
    const ring = 24 * w + 24;
    const ins = [21, 22, 23].map((x) => 24 * w + x);
    const outs = {
      düz: [25, 26, 27].map((x) => 24 * w + x),
      sağ: [25, 26, 27].map((y) => y * w + 24),
      sol: [23, 22, 21].map((y) => y * w + 24),
    };
    for (const [name, tail] of Object.entries(outs)) {
      for (const lane of [0.155, 0.07]) {
        const path = [...ins, ring, ...tail];
        const p = { x: 0, y: 0, hx: 1, hy: 0 };
        let last: { x: number; y: number } | null = null;
        let closest = 9;
        for (let s = 0; s < (path.length - 1) * 50; s++) {
          const i = Math.floor(s / 50);
          expect(emergencyPose(path, w, i, (s % 50) / 50, () => lane, (c) => c === ring, p)).toBe(true);
          if (last) expect(Math.hypot(p.x - last.x, p.y - last.y), `${name} ${lane} adım ${s}`).toBeLessThan(0.07);
          last = { x: p.x, y: p.y };
          closest = Math.min(closest, Math.hypot(p.x - 24.5, p.y - 24.5));
        }
        expect(closest, `${name} ${lane}`).toBeGreaterThan(ROUNDABOUT_ISLAND);
      }
    }
  });

  it('tıkalı kavşaktan dolaşan taksi yolcu ve varış duraklarını atlamaz', () => {
    const g = meshGrid();
    // başlangıç (21,24) → yolcu (28,26) → varış (30,28) → son (32,28)
    const path = [...run(21, 28, 24), ...down(28, 25, 28), ...run(29, 32, 28)];
    const pickupIdx = path.findIndex((c) => c.x === 28 && c.y === 26);
    const dropIdx = path.findIndex((c) => c.x === 30 && c.y === 28);
    const r = planTaxiDetour(g, {}, { path, pickupIdx, dropIdx }, 2, 1 << 1, 7);
    expect(r).not.toBeNull();
    expect(r!.path[0]).toEqual({ x: 23, y: 24 });
    expect(r!.path[2]).toEqual({ x: 24, y: 25 });
    expect(r!.path[r!.pickupIdx]).toEqual(path[pickupIdx]);
    expect(r!.path[r!.dropIdx]).toEqual(path[dropIdx]);
    expect(r!.path[r!.path.length - 1]).toEqual({ x: 32, y: 28 });
    for (let i = 1; i < r!.path.length; i++) {
      const a = r!.path[i - 1];
      const b = r!.path[i];
      const d = trafficDirOf(b.x - a.x, b.y - a.y);
      expect(d, `adım ${i}`).toBeGreaterThanOrEqual(0);
      expect(trafficStepOpen(g, a.x, a.y, d)).toBe(true);
    }
  });

  it('itfaiye dönel kavşak ve viyadükten geçip yangını söndürür; o mahalledeki taksiler de aynı yolu kullanır', () => {
    const c = buildCity();
    const d = addViaductDistrict(c);
    const g = c.game;
    const s = g.state;
    const w = s.grid.w;
    g.stepDays(100);
    const deckMid = d.deck.slice(3, -3).map((k) => k.y * w + k.x);
    const depot = s.buildings.find((b) => b.defId === 'taxi_depot')!;
    let crossed = 0;
    for (let n = 0; n < 60; n++) {
      const trip = sampleTaxiTrip(s, depot.id, n);
      if (trip?.path.some((k) => deckMid.includes(k.y * w + k.x))) crossed++;
    }
    expect(crossed, 'viyadükten geçen taksi seferi').toBeGreaterThan(0);

    const far = s.buildings.filter((b) => b.zone === 'res_low' && b.construction >= 1 && b.x >= c.ax + 26);
    expect(far.length).toBeGreaterThan(0);
    const target = far[far.length - 1];
    expect(g.startIncident('fire', target.id)).toBe(true);
    g.stepDay();
    const inc = s.emergencies!.incidents.find((i) => i.buildingId === target.id)!;
    const unit = inc.unit!;
    expect(deckMid.every((k) => unit.path.includes(k)), 'rota viyadükten geçer').toBe(true);
    expect(d.rings.some((r) => unit.path.includes(r.y * w + r.x)), 'rota dönel kavşaktan geçer').toBe(true);
    g.stepDays(Math.ceil(unit.days));
    expect(inc.phase).toBe('working');
    g.stepDays(30);
    expect(s.emergencies!.incidents.includes(inc)).toBe(false);
    expect(s.buildings.some((b) => b.id === target.id)).toBe(true);
  });
});
