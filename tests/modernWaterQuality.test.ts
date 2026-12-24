import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';
import { TERRAIN_GRASS, TERRAIN_WATER } from '../src/modern/sim/types';
import {
  WATER_DIRTY,
  WATER_SLIGHT,
  forecastPlacement,
  intakePollution,
  waterFlowAt,
  waterTargetField,
} from '../src/modern/sim/waterQuality';
import { buildCity, rect } from './modernCityFixture';

const dirtyBuildings = (g: ModernGame): number => g.state.buildings.filter((b) => b.alerts.includes('dirty_water')).length;

describe('su kirliliği', () => {
  it('deşarjdan uzağa kurulan pompa temiz su verir, uyarı çıkmaz', () => {
    const { game: g, pump, outfall } = buildCity({ outfallDist: 16 });
    expect(Math.hypot(pump.x - outfall.x, pump.y - outfall.y)).toBeGreaterThan(12);
    g.stepDays(400);
    expect(g.state.waterQuality!.pol.some((v) => v > 0)).toBe(true);
    expect(g.state.waterQuality!.supplyPollution).toBeLessThan(WATER_DIRTY);
    expect(dirtyBuildings(g)).toBe(0);
    expect(g.state.citizenFeed.some((p) => p.msg?.k === 'sim.wq.post.dirty')).toBe(false);
  });

  it('deşarjın dibindeki pompa kirli su dağıtır: uyarı, gönderi, mutsuzluk ve hasta sakin', () => {
    const near = buildCity({ outfallDist: 4 }).game;
    const far = buildCity({ outfallDist: 16 }).game;
    near.stepDays(400);
    far.stepDays(400);
    const wq = near.state.waterQuality!;
    expect(wq.supplyPollution).toBeGreaterThanOrEqual(WATER_DIRTY);
    expect(wq.affected).toBeGreaterThan(10);
    expect(wq.sick).toBeGreaterThan(0);
    expect(near.state.buildings.find((b) => b.id === wq.worstPumpId)?.defId).toBe('water_pump');
    expect(dirtyBuildings(near)).toBeGreaterThan(10);
    expect(near.state.happiness).toBeLessThan(far.state.happiness);
    // Ceza şehri çökertmez
    expect(near.state.pop).toBeGreaterThan(far.state.pop * 0.6);
  });

  it('deşarj kaldırılınca su zamanla temizlenir ve uyarılar kalkar', () => {
    const { game: g, outfall, ax, ay } = buildCity({ outfallDist: 4 });
    g.stepDays(300);
    expect(dirtyBuildings(g)).toBeGreaterThan(0);
    const peak = Math.max(...g.state.waterQuality!.pol);
    g.bulldozeCells(rect(outfall.x, outfall.y, outfall.x + 1, outfall.y + 1));
    const tr = g.placeBuilding('sewage_treatment_small', ax - 15, ay + 14);
    expect(tr.ok).toBe(true);
    g.stepDays(60);
    const mid = Math.max(...g.state.waterQuality!.pol);
    expect(mid).toBeLessThan(peak);
    expect(mid).toBeGreaterThan(0);
    g.stepDays(400);
    expect(Math.max(...g.state.waterQuality!.pol)).toBeLessThan(255 * 0.08);
    expect(dirtyBuildings(g)).toBe(0);
  });

  it('önizleme: deşarjın yanı kirli, uzağı temiz; arıtma tesisi pompayı kirletmez', () => {
    const { game: g, outfall, pump } = buildCity({ outfallDist: 16 });
    const spots: Array<{ x: number; y: number; d: number }> = [];
    const gr = g.state.grid;
    for (let y = gr.tileSize; y < gr.tileSize * 3 - 2; y++) {
      for (let x = gr.tileSize; x < gr.tileSize * 3 - 2; x++) {
        if (g.canPlaceBuilding('water_pump', x, y).ok) spots.push({ x, y, d: Math.hypot(x - outfall.x, y - outfall.y) });
      }
    }
    spots.sort((a, b) => a.d - b.d);
    expect(forecastPlacement(g.state, 'water_pump', spots[0].x, spots[0].y)!.level).toBeGreaterThanOrEqual(2);
    const far = spots.find((s) => s.d > 15)!;
    expect(forecastPlacement(g.state, 'water_pump', far.x, far.y)!.pct).toBeLessThan(WATER_SLIGHT);
    const byPump = spots.filter((s) => Math.hypot(s.x - pump.x, s.y - pump.y) < 5)[0];
    expect(forecastPlacement(g.state, 'sewage_outfall', byPump.x, byPump.y)!.dirtyPumps).toBe(1);
    expect(forecastPlacement(g.state, 'sewage_treatment_small', byPump.x, byPump.y)!.dirtyPumps).toBe(0);
  });

  it('nehirde kirlilik akıntı yönünde taşınır', () => {
    const g = ModernGame.create('dicleyaka', 5, { startMoney: 100000, unlockAll: true });
    expect(waterFlowAt(g.state, 75, 60)!.fy).toBeGreaterThan(0.5);
    const { grid } = g.state;
    const y = 60;
    let x = 0;
    while (grid.terrain[y * grid.w + x] !== TERRAIN_WATER) x++;
    const f = waterTargetField(g.state, true, { defId: 'sewage_outfall', x: x - 2, y });
    const at = (yy: number): number => {
      let m = 0;
      for (let xx = 0; xx < grid.w; xx++) if (grid.terrain[yy * grid.w + xx] === TERRAIN_WATER) m = Math.max(m, f[yy * grid.w + xx]);
      return m;
    };
    expect(at(y + 8)).toBeGreaterThan(at(y - 8) * 3);
  });

  it('kirlilik karayı aşmaz', () => {
    const { game: g, outfall } = buildCity({ outfallDist: 16 });
    const { grid } = g.state;
    const pond = { x: outfall.x - 12, y: outfall.y - 12 };
    for (const c of rect(pond.x - 1, pond.y - 1, pond.x + 4, pond.y + 4)) grid.terrain[c.y * grid.w + c.x] = TERRAIN_GRASS;
    for (const c of rect(pond.x, pond.y, pond.x + 1, pond.y + 1)) grid.terrain[c.y * grid.w + c.x] = TERRAIN_WATER;
    const f = waterTargetField(g.state, true);
    expect(intakePollution(grid, f, { x: pond.x, y: pond.y, w: 2, h: 2 })).toBe(0);
  });

  it('kaydet/yükle kirliliği korur; eski kayıt açılır', () => {
    const g = buildCity({ outfallDist: 4 }).game;
    g.stepDays(200);
    const copy = ModernGame.fromJSON(g.serialize());
    expect(copy.state.waterQuality).toEqual(g.state.waterQuality);
    g.stepDays(60);
    copy.stepDays(60);
    expect(copy.state.waterQuality).toEqual(g.state.waterQuality);
    expect(copy.state.pop).toBe(g.state.pop);
    const raw = JSON.parse(g.serialize()) as Record<string, unknown>;
    delete raw.waterQuality;
    const old = ModernGame.fromJSON(JSON.stringify(raw));
    old.stepDays(20);
    expect(old.state.waterQuality).toBeDefined();
  });

  it('adım ucuzdur (5 deşarjla ortalama < 6 ms)', () => {
    const { game: g, outfall } = buildCity({ outfallDist: 16 });
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) waterTargetField(g.state, true, { defId: 'sewage_outfall', x: outfall.x, y: outfall.y });
    expect((performance.now() - t0) / 20).toBeLessThan(6);
  });
});
