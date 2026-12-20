import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';

function lineCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    out.push({ x: Math.round(x0 + (x1 - x0) * t), y: Math.round(y0 + (y1 - y0) * t) });
  }
  return out;
}

function rectCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
}

/** Bir oyuncunun yapacağı gibi: yol + imar + rüzgâr türbini + su pompası, kanalizasyon YOK. */
function cityWithoutSewage(withPowerAndWater: boolean): ModernGame {
  const game = ModernGame.create('marmar_koyu', 424242, { startMoney: 200_000 });
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  expect(game.placeRoadCells(lineCells(ax - 10, ay + 6, ax + 10, ay + 6), 'road_2l').ok).toBe(true);
  expect(game.paintZoneCells(rectCells(ax - 9, ay + 3, ax - 1, ay + 5), 'res_low').ok).toBe(true);
  expect(game.paintZoneCells(rectCells(ax - 9, ay + 7, ax - 1, ay + 9), 'res_low').ok).toBe(true);
  expect(game.paintZoneCells(rectCells(ax + 1, ay + 3, ax + 9, ay + 5), 'com_low').ok).toBe(true);
  if (!withPowerAndWater) return game;

  let wind: { x: number; y: number } | null = null;
  for (let dy = -12; dy <= 12 && !wind; dy++) {
    for (let dx = -20; dx <= 20 && !wind; dx++) {
      if (game.canPlaceBuilding('wind_turbine', ax + dx, ay + dy).ok) wind = { x: ax + dx, y: ay + dy };
    }
  }
  expect(wind).not.toBeNull();
  expect(game.placeBuilding('wind_turbine', wind!.x, wind!.y).ok).toBe(true);
  game.placePowerLine(lineCells(wind!.x, wind!.y, ax, ay + 6));

  const g = game.state.grid;
  let pump: { x: number; y: number } | null = null;
  for (let y = 0; y < g.h && !pump; y++) {
    for (let x = 0; x < g.w && !pump; x++) {
      if (Math.abs(x - ax) < 40 && Math.abs(y - ay) < 40 && game.canPlaceBuilding('water_pump', x, y).ok) {
        pump = { x, y };
      }
    }
  }
  expect(pump).not.toBeNull();
  expect(game.placeBuilding('water_pump', pump!.x, pump!.y).ok).toBe(true);
  game.placePipeLine(lineCells(pump!.x, pump!.y, ax, ay + 6));
  game.placePipeLine(lineCells(ax - 10, ay + 6, ax + 10, ay + 6));
  game.placePowerLine(lineCells(ax, ay + 6, pump!.x, pump!.y));
  return game;
}

describe('İmar büyümesi: elektrik + su yeterli, kanalizasyon gelişim şartı', () => {
  it('elektrik ve su yokken büyüme özeti eksikleri gösterir', () => {
    const game = cityWithoutSewage(false);
    game.stepDays(5);
    const zg = game.state.zoneGrowth!;
    expect(zg.empty).toBeGreaterThan(0);
    expect(zg.ready).toBe(0);
    expect(zg.noPower).toBe(zg.empty);
    expect(zg.noWater).toBe(zg.empty);
    expect(game.state.buildings.filter((b) => b.zone !== 'none').length).toBe(0);
  });

  it('kanalizasyon olmadan da binalar kurulur, insanlar taşınır ama 1. seviyede kalır', () => {
    const game = cityWithoutSewage(true);
    game.stepMonths(4);
    const zoned = game.state.buildings.filter((b) => b.zone !== 'none' && b.construction >= 1);
    expect(zoned.length).toBeGreaterThan(3);
    expect(game.state.pop).toBeGreaterThan(0);
    expect(zoned.every((b) => b.level === 1)).toBe(true);
    expect(zoned.some((b) => b.alerts.includes('no_sewage'))).toBe(true);
    expect(game.state.zoneGrowth!.ready).toBeGreaterThan(0);
  });
});
