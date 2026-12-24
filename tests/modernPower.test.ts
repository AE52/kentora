import { describe, expect, it } from 'vitest';
import { BUILDING_CATALOG } from '../src/modern/sim/catalog';
import { ModernGame } from '../src/modern/sim/modernGame';
import {
  POWER_ROTATION_DAYS,
  getBuildingPowerUseMW,
  getPowerTier,
  recomputePowerNetwork,
} from '../src/modern/sim/networks';
import type { ModernBuilding } from '../src/modern/sim/types';

function lineCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  if (steps === 0) return [{ x: x0, y: y0 }];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push({ x: Math.round(x0 + (x1 - x0) * t), y: Math.round(y0 + (y1 - y0) * t) });
  }
  return out;
}

function rectCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
}

/** modernSim.test.ts setupStarterCity ile aynı başlangıç şehri (santral + pompa + hizmetler + R/C/I) */
function buildCity(seed = 202601): ModernGame {
  const game = ModernGame.create('marmar_koyu', seed, { startMoney: 300_000 });
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  game.placeRoadCells(lineCells(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l');
  game.placeRoadCells(lineCells(ax - 12, ay + 12, ax + 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax - 12, ay, ax - 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax + 12, ay, ax + 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax, ay, ax, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax + 12, ay, ax + 20, ay), 'road_2l');
  expect(game.placeBuilding('coal_plant', ax + 16, ay - 3).ok).toBe(true);
  expect(game.placeBuilding('wind_turbine', ax + 20, ay - 3).ok).toBe(true);

  const g = game.state.grid;
  let pump: { x: number; y: number } | null = null;
  for (let y = g.tileSize + 1; y < g.tileSize * 3 - 3 && !pump; y++) {
    for (let x = g.tileSize + 1; x < g.tileSize * 3 - 3 && !pump; x++) {
      if (game.canPlaceBuilding('water_pump', x, y).ok) pump = { x, y };
    }
  }
  expect(pump).not.toBeNull();
  expect(game.placeBuilding('water_pump', pump!.x, pump!.y).ok).toBe(true);
  let out: { x: number; y: number } | null = null;
  for (let dx = -16; dx <= 16 && !out; dx++) {
    for (let dy = -6; dy <= 6 && !out; dy++) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
      if (game.canPlaceBuilding('sewage_outfall', pump!.x + dx, pump!.y + dy).ok) {
        out = { x: pump!.x + dx, y: pump!.y + dy };
      }
    }
  }
  expect(out).not.toBeNull();
  expect(game.placeBuilding('sewage_outfall', out!.x, out!.y).ok).toBe(true);

  game.placePowerLine(lineCells(ax + 16, ay - 3, ax + 16, ay + 6));
  game.placePowerLine(lineCells(ax + 16, ay + 6, ax - 12, ay + 6));
  game.placePowerLine(lineCells(ax, ay + 6, pump!.x, ay + 6));
  game.placePowerLine(lineCells(pump!.x, ay + 6, pump!.x, pump!.y));
  game.placePowerLine(lineCells(pump!.x, pump!.y, out!.x, out!.y));
  game.placePipeLine(lineCells(pump!.x, pump!.y, out!.x, out!.y));
  game.placePipeLine(lineCells(pump!.x, pump!.y, pump!.x, ay + 6));
  game.placePipeLine(lineCells(pump!.x, ay + 6, ax, ay + 6));
  game.placePipeLine(lineCells(ax - 12, ay + 2, ax + 12, ay + 2));
  game.placePipeLine(lineCells(ax - 12, ay + 9, ax + 12, ay + 9));
  game.placePipeLine(lineCells(ax, ay - 2, ax, ay + 14));

  expect(game.placeBuilding('clinic', ax - 10, ay - 3).ok).toBe(true);
  expect(game.placeBuilding('fire_station', ax - 7, ay - 3).ok).toBe(true);
  expect(game.placeBuilding('police_station', ax - 4, ay - 3).ok).toBe(true);
  expect(game.placeBuilding('elementary_school', ax + 3, ay - 3).ok).toBe(true);
  expect(game.placeBuilding('garbage_depot', ax + 16, ay + 2).ok).toBe(true);

  game.paintZoneCells(rectCells(ax - 11, ay + 1, ax + 2, ay + 5), 'res_low');
  game.paintZoneCells(rectCells(ax - 11, ay + 7, ax + 2, ay + 11), 'res_low');
  game.paintZoneCells(rectCells(ax + 3, ay + 1, ax + 11, ay + 5), 'com_low');
  game.paintZoneCells(rectCells(ax + 3, ay + 7, ax + 11, ay + 11), 'ind');
  game.stepMonths(10);
  return game;
}

function tierOf(b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  return getPowerTier(def.category, b.zone);
}

function consumers(game: ModernGame): ModernBuilding[] {
  return game.state.buildings.filter((b) => {
    const def = BUILDING_CATALOG[b.defId];
    return def && def.powerProdMW <= 0 && getBuildingPowerUseMW(b) > 0;
  });
}

/**
 * Isıtma yükünü (gerekirse negatif) ayarlayarak talebi üretimin 1/(1-açık) katına çıkarır ve şebekeyi yeniden hesaplar.
 * Hava durumu günlük adımda sıfırlanacağı için testler stepDay yerine `tick` + yeniden hesap kullanır.
 */
function forceDeficit(game: ModernGame, deficitFrac: number): void {
  const s = game.state;
  s.weather.heatingLoadPct = 0;
  if (s.activeDisaster) s.activeDisaster = null;
  recomputePowerNetwork(s);
  expect(s.powerUseMW).toBeGreaterThan(0);
  const targetUse = s.powerProdMW / (1 - deficitFrac);
  s.weather.heatingLoadPct = (targetUse / s.powerUseMW - 1) * 100;
  recomputePowerNetwork(s);
}

function unpoweredIds(game: ModernGame): number[] {
  return consumers(game)
    .filter((b) => !b.powered)
    .map((b) => b.id)
    .sort((a, b) => a - b);
}

describe('Kentora — öncelikli ve dönüşümlü elektrik kesintisi', () => {
  it('açıkta temel hizmetler (sağlık, su, itfaiye, polis, okul) elektrikli kalır; sanayi konuttan çok kesilir', () => {
    const game = buildCity();
    forceDeficit(game, 0.28);
    const s = game.state;
    expect(s.powerUseMW).toBeGreaterThan(s.powerProdMW);

    const essentials = consumers(game).filter((b) => tierOf(b) === 0);
    expect(essentials.length).toBeGreaterThanOrEqual(6);
    for (const b of essentials) {
      expect(b.powered, b.defId).toBe(true);
      expect(b.alerts).not.toContain('no_power');
    }

    const bo = s.powerBlackout!;
    expect(bo).toBeDefined();
    expect(bo.buildings).toBeGreaterThan(0);
    expect(bo.tierBuildings[0]).toBe(0);
    expect(bo.tierCutPct[3]).toBeGreaterThanOrEqual(bo.tierCutPct[1]);
    expect(bo.worstTier).toBeGreaterThan(0);
    // Ağır açıkta bile temel hizmetler korunur
    forceDeficit(game, 0.6);
    for (const b of essentials) expect(b.powered, b.defId).toBe(true);
  });

  it('karanlık talep payı açıkla orantılıdır (%28 açık sanayinin %90’ını karartmaz)', () => {
    const game = buildCity();
    forceDeficit(game, 0.28);
    const list = consumers(game);
    // Kesinti sonrası tüketimi weather çarpanıyla eşit ölçeklenir; oranlar baz MW üzerinden de geçerli
    const total = list.reduce((a, b) => a + getBuildingPowerUseMW(b), 0);
    const dark = list.filter((b) => !b.powered).reduce((a, b) => a + getBuildingPowerUseMW(b), 0);
    const share = dark / total;
    expect(share).toBeGreaterThan(0.18);
    expect(share).toBeLessThan(0.42);

    const ind = list.filter((b) => tierOf(b) === 3);
    expect(ind.length).toBeGreaterThan(0);
    const indDark = ind.filter((b) => !b.powered).length / ind.length;
    expect(indDark).toBeLessThan(0.8);
    expect(game.state.powerBlackout!.tierCutPct[3]).toBeLessThan(80);

    // Açık yokken kimse kesintide değildir (talebi üretimin altına indir)
    game.state.weather.heatingLoadPct = -60;
    recomputePowerNetwork(game.state);
    expect(game.state.powerBlackout!.buildings).toBe(0);
    expect(unpoweredIds(game)).toEqual([]);
  });

  it('karanlık bölgeler zamanla döner (aynı binalar sürekli karanlık kalmaz)', () => {
    const game = buildCity();
    forceDeficit(game, 0.28);
    const s = game.state;
    const baseTick = s.tick - (s.tick % POWER_ROTATION_DAYS);
    const sets: string[] = [];
    const everDark = new Set<number>();
    for (let k = 0; k < 8; k++) {
      s.tick = baseTick + k * POWER_ROTATION_DAYS;
      recomputePowerNetwork(s);
      const ids = unpoweredIds(game);
      expect(ids.length).toBeGreaterThan(0);
      ids.forEach((id) => everDark.add(id));
      sets.push(ids.join(','));
    }
    expect(new Set(sets).size).toBeGreaterThan(1);
    // Aynı evre içinde (gün değişse de) kesinti seti sabit kalır
    s.tick = baseTick + 1;
    recomputePowerNetwork(s);
    expect(unpoweredIds(game).join(',')).toBe(sets[0]);
    // Dönüşüm boyunca tek bir evredekinden daha fazla bina karanlık sırası almış olmalı
    const maxSingle = Math.max(...sets.map((x) => x.split(',').length));
    expect(everDark.size).toBeGreaterThan(maxSingle);
  });

  it('aynı tohum ve adımlar aynı kesinti sonucunu verir (deterministik)', () => {
    const run = () => {
      const game = buildCity(31337);
      forceDeficit(game, 0.3);
      const out: string[] = [];
      const base = game.state.tick;
      for (let k = 0; k < 4; k++) {
        game.state.tick = base + k * POWER_ROTATION_DAYS;
        recomputePowerNetwork(game.state);
        out.push(unpoweredIds(game).join(','));
      }
      return { out, bo: JSON.stringify(game.state.powerBlackout) };
    };
    const a = run();
    const b = run();
    expect(a.out).toEqual(b.out);
    expect(a.bo).toBe(b.bo);
  });

  it('günlük simülasyonda açık sürerken kesinti kendiliğinden döner', () => {
    const game = buildCity();
    // Üretimi yarıya indir (bütçe %50) — açık oluşsun
    game.state.serviceBudgets.power = 50;
    recomputePowerNetwork(game.state);
    if (game.state.powerUseMW <= game.state.powerProdMW) {
      forceDeficit(game, 0.3);
    }
    const seen = new Set<string>();
    for (let d = 0; d < POWER_ROTATION_DAYS * 4; d++) {
      game.stepDay();
      if (game.state.powerBlackout && game.state.powerBlackout.buildings > 0) {
        seen.add(unpoweredIds(game).join(','));
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe('yeni yol ve elektrik', () => {
  it('elektrikli yola eklenen sokak beklemeden beslenir', () => {
    const game = ModernGame.create('marmar_koyu', 21, { startMoney: 200_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    let spot: { x: number; y: number } | null = null;
    for (let r = 1; r < 12 && !spot; r++) {
      for (let y = ay - r; y <= ay + r && !spot; y++) {
        for (let x = ax - r; x <= ax + r && !spot; x++) if (game.canPlaceBuilding('wind_turbine', x, y).ok) spot = { x, y };
      }
    }
    expect(game.placeBuilding('wind_turbine', spot!.x, spot!.y).ok).toBe(true);
    const cells = Array.from({ length: 14 }, (_, i) => ({ x: ax + 4, y: ay + i }));
    expect(game.placeRoadCells(cells, 'road_2l').ok).toBe(true);
    const end = (ay + 13) * game.state.grid.w + ax + 4;
    expect(game.state.grid.powered[end + 3]).toBe(1);
  });
});
