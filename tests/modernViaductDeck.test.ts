import { describe, expect, it } from 'vitest';
import { DeckField, deckField, groundArmLift, plannedDeckZ, tautDeck, wireUnderDeck } from '../src/modern/render/deckProfile';
import { vehicleRoadLift } from '../src/modern/render/modernElevated';
import { HEIGHT_PX_PER_UNIT, terrainField } from '../src/modern/render/modernTerrain';
import { createEmptyModernGrid, hydrateCustomModernMap } from '../src/modern/sim/mapGen';
import { ModernGame, saveCustomMap } from '../src/modern/sim/modernGame';
import { AXIS_EW, AXIS_NS, ROAD_LEVEL_PX, hasRoadCrossing, packRoadXMeta, roadElevCode } from '../src/modern/sim/roadElevation';
import { ROAD_TYPE_TO_CODE, TERRAIN_GRASS, type ModernGrid } from '../src/modern/sim/types';

const ROAD = ROAD_TYPE_TO_CODE.road_2l;

function flatGrid(height = 100): ModernGrid {
  const g = createEmptyModernGrid(true);
  g.terrain.fill(TERRAIN_GRASS);
  g.height.fill(height);
  return g;
}

let syncNo = 0;
function sync(g: ModernGrid): void {
  terrainField.sync(g, true);
  deckField.sync(g, `test${syncNo++}`);
}

/** y satırında x0'dan başlayan yol; levels[i] kademeleriyle. */
function row(g: ModernGrid, x0: number, y: number, levels: number[]): number[] {
  return levels.map((l, i) => {
    const idx = y * g.w + x0 + i;
    g.road[idx] = ROAD;
    g.roadElev[idx] = roadElevCode(l);
    return idx;
  });
}

const zs = (g: ModernGrid, cells: number[]): number[] => cells.map((i) => deckField.surfaceZ(g, i, 0));

/** İkinci farkların en büyüğü: hattın içe (aşağı) kırılması. */
function worstSag(z: number[]): number {
  let m = 0;
  for (let i = 1; i + 1 < z.length; i++) m = Math.max(m, z[i - 1] + z[i + 1] - 2 * z[i]);
  return m;
}

describe('Viyadük tabliyesi — araziden bağımsız düz hat', () => {
  it('düz arazide +N tabliye tam N kademe yüksekliktedir', () => {
    for (let n = 1; n <= 4; n++) {
      const g = flatGrid();
      const up = Array.from({ length: n }, (_, i) => i);
      const cells = row(g, 20, 20, [...up, n, n, n, n, ...up.slice().reverse()]);
      sync(g);
      const base = terrainField.zCell(20, 20);
      const z = zs(g, cells);
      for (let i = n; i < n + 4; i++) expect(z[i] - base).toBeCloseTo(n * ROAD_LEVEL_PX, 3);
    }
  });

  it('vadinin üstünden geçen köprü iki rampa arasında düz kalır', () => {
    const g = flatGrid(120);
    // 11 karoluk, 32 birim derin vadi: planlayıcı tabliyeyi aynı mutlak kotta tutar
    const depth = [0, 0, 8, 16, 24, 32, 32, 32, 24, 16, 8, 0, 0];
    for (let i = 0; i < depth.length; i++) for (let y = 0; y < g.h; y++) g.height[y * g.w + 30 + i] = 120 - depth[i];
    const cells = row(g, 30, 40, depth.map((d) => d / 8));
    sync(g);
    const z = zs(g, cells);
    const ends = terrainField.zCell(30, 40);
    for (let i = 0; i < z.length; i++) expect(Math.abs(z[i] - ends), `karo ${i}`).toBeLessThan(4);
    // Yalnızca tabliye (iki yaka arası): içe kırılma yok
    expect(worstSag(z.slice(1, 12))).toBeLessThan(0.05);
    // Vadi tabanında ayak boyu (ekranda yumuşatılmış) vadi derinliği kadardır
    expect(z[6] - terrainField.zCell(36, 40)).toBeGreaterThan(28 * HEIGHT_PX_PER_UNIT);
  });

  it('oyunun kendi rampa planlayıcısıyla vadi geçen yol: tabliye düz, ayaklar zemine iner', () => {
    const game = ModernGame.create('marmar_koyu', 77, { startMoney: 5_000_000, unlockAll: true, unlockAllTiles: true });
    const g = game.state.grid;
    for (let y = 60; y < 76; y++) {
      for (let x = 20; x < 56; x++) {
        const i = y * g.w + x;
        const p = x - 20;
        g.terrain[i] = TERRAIN_GRASS;
        g.height[i] = 124 - (p < 9 || p > 24 ? 0 : p === 9 || p === 24 ? 16 : 32);
        g.road[i] = g.roadElev[i] = g.roadX[i] = g.roadXMeta[i] = 0;
      }
    }
    const cells = Array.from({ length: 32 }, (_, i) => ({ x: 22 + i, y: 68 }));
    // İki yakada zemin yolu; +2 köprü bunlara otomatik rampayla bağlanır
    for (const x of [21, 54]) {
      expect(game.placeRoadCells([66, 67, 68, 69, 70].map((y) => ({ x, y })), 'road_2l').ok).toBe(true);
    }
    const res = game.placeRoadCells(cells, 'road_2l', undefined, { level: 2, auto: true });
    expect(res.ok, res.reason).toBe(true);
    sync(g);
    const idx = cells.map((c) => c.y * g.w + c.x);
    const up = idx.filter((i) => g.roadElev[i] !== 0);
    expect(up.length).toBeGreaterThan(8);
    const z = zs(g, up);
    expect(worstSag(z)).toBeLessThan(0.05);
    // Rampa karoları dışında tabliye baştan sona aynı hizadadır
    const flat = z.slice(1, -1);
    expect(Math.max(...flat) - Math.min(...flat)).toBeLessThan(0.05);
    const mid = 68 * g.w + 37;
    expect(deckField.surfaceZ(g, mid, 0) - terrainField.zCell(37, 68)).toBeGreaterThan(32 * HEIGHT_PX_PER_UNIT + 2 * ROAD_LEVEL_PX - 2);
  });

  it('eğimli iki yaka arasında tabliye sabit eğimli tek doğrudur', () => {
    const g = flatGrid(100);
    const hgt = [130, 126, 100, 92, 92, 96, 104, 108, 110];
    const lv = [0, 0, 3, 4, 4, 3, 1, 0, 0];
    for (let i = 0; i < hgt.length; i++) for (let y = 0; y < g.h; y++) g.height[y * g.w + 30 + i] = hgt[i];
    const cells = row(g, 30, 40, lv);
    sync(g);
    const z = zs(g, cells).slice(1, 8);
    expect(worstSag(z)).toBeLessThan(0.05);
    for (let i = 1; i < z.length; i++) expect(Math.abs(z[i] - z[i - 1])).toBeLessThan(ROAD_LEVEL_PX);
  });

  it('tabliye arazinin altına girmez ve alttan geçen yola tam kademe açıklık bırakır', () => {
    const g = flatGrid(100);
    const cells = row(g, 20, 30, [0, 1, 1, 1, 1, 1, 0]);
    const c = cells[3];
    g.roadX[c] = ROAD;
    g.roadXMeta[c] = packRoadXMeta(roadElevCode(1), AXIS_EW, 0);
    g.roadElev[c] = 0;
    for (const dy of [-1, 1]) g.road[c + dy * g.w] = ROAD;
    g.height[cells[4]] = 108;
    sync(g);
    expect(deckField.surfaceZ(g, c, 1) - deckField.surfaceZ(g, c, 0)).toBeGreaterThanOrEqual(ROAD_LEVEL_PX - 0.01);
    for (const i of [1, 2, 4, 5]) {
      const x = 20 + i;
      expect(deckField.surfaceZ(g, cells[i], 0)).toBeGreaterThan(terrainField.zCell(x, 30));
    }
  });

  it('araç, tabliye ile aynı mutlak yükseklikte ilerler', () => {
    const g = flatGrid(120);
    const depth = [0, 0, 8, 24, 32, 24, 8, 0, 0];
    for (let i = 0; i < depth.length; i++) for (let y = 0; y < g.h; y++) g.height[y * g.w + 30 + i] = 120 - depth[i];
    const cells = row(g, 30, 40, depth.map((d) => d / 8));
    sync(g);
    const out = { liftPx: 0, inTunnel: false };
    const z: number[] = [];
    for (let i = 0; i + 1 < cells.length; i++) {
      for (let t = 0; t < 1; t += 0.25) {
        const gx = 30.5 + i + t;
        vehicleRoadLift(g, cells[i], cells[i + 1], t, out, gx, 40.5);
        z.push(terrainField.zAt(gx, 40.5) + out.liftPx);
      }
    }
    // Zemin uçları hariç tüm yol boyunca sıçrama yok
    for (let k = 1; k < z.length; k++) expect(Math.abs(z[k] - z[k - 1])).toBeLessThan(2.5);
    const mid = 3 * 4;
    expect(z[mid]).toBeCloseTo(deckField.surfaceZ(g, cells[3], 0), 3);
  });

  it('zemin kolu rampanın başladığı kenarda tabliyeyle buluşur; bağsız komşuda yükselmez', () => {
    const g = flatGrid();
    row(g, 20, 20, [0, 1, 1]);
    row(g, 20, 22, [0, 2, 2]);
    sync(g);
    expect(groundArmLift(g, 20, 20, 21, 20)).toBeCloseTo(ROAD_LEVEL_PX / 2, 3);
    expect(groundArmLift(g, 20, 22, 21, 22)).toBe(0);
    expect(groundArmLift(g, 20, 20, 20, 21)).toBe(0);
  });

  it('gergin ip alt sınırların üstünde ve içbükeydir', () => {
    const v = [0, 14, 14, 28, 5, 3, 14, 0];
    const src = v.slice();
    tautDeck(v);
    for (let i = 0; i < v.length; i++) expect(v[i]).toBeGreaterThanOrEqual(src[i] - 1e-9);
    expect(worstSag(v)).toBeLessThan(1e-9);
  });

  it('önizleme, yapıldığında çıkacak yüksekliği gösterir', () => {
    const g = flatGrid(120);
    const depth = [0, 0, 16, 32, 32, 16, 0, 0];
    for (let i = 0; i < depth.length; i++) for (let y = 0; y < g.h; y++) g.height[y * g.w + 30 + i] = 120 - depth[i];
    sync(g);
    const lv = depth.map((d) => d / 8);
    const plan = plannedDeckZ(g, lv.map((level, i) => ({ x: 30 + i, y: 40, level })), 0);
    const cells = row(g, 30, 40, lv);
    sync(g);
    const z = zs(g, cells);
    for (let i = 0; i < z.length; i++) expect(plan[i], `karo ${i}`).toBeCloseTo(z[i], 1);
  });

  it('yüksek tabliyenin altındaki tel gizlenir, üstündeki gizlenmez', () => {
    const g = flatGrid();
    row(g, 20, 20, [0, 1, 2, 3, 4, 4, 4, 3, 2, 1, 0]);
    sync(g);
    const ground = terrainField.zCell(25, 20);
    expect(wireUnderDeck(g, 25.5, 20.5, ground + 22)).toBe(true);
    expect(wireUnderDeck(g, 25.5, 20.5, ground + 70)).toBe(false);
    expect(wireUnderDeck(g, 25.5, 24.5, ground + 22)).toBe(false);
  });

  it('aynı imzayla ikinci eşitleme hesaplamaz; değişiklik sürümü artırır', () => {
    const g = flatGrid();
    const f = new DeckField();
    row(g, 20, 20, [0, 1, 0]);
    terrainField.sync(g, true);
    f.sync(g, 'a');
    const v = f.version;
    expect(f.sync(g, 'a')).toBe(false);
    row(g, 20, 20, [0, 1, 2, 1, 0]);
    expect(f.sync(g, 'b')).toBe(true);
    expect(f.version).toBe(v + 1);
  });
});

describe('Özel haritalarda üst geçitler', () => {
  function overpassGame(): { game: ModernGame; idx: number } {
    const game = ModernGame.create('marmar_koyu', 77, { startMoney: 5_000_000, unlockAll: true });
    const g = game.state.grid;
    for (let y = 60; y < 80; y++) {
      for (let x = 20; x < 44; x++) {
        const i = y * g.w + x;
        g.terrain[i] = TERRAIN_GRASS;
        g.height[i] = 100;
        g.road[i] = g.roadElev[i] = g.roadX[i] = g.roadXMeta[i] = 0;
      }
    }
    const line = (x0: number, y0: number, x1: number, y1: number) => {
      const out: Array<{ x: number; y: number }> = [];
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let i = 0; i <= n; i++) out.push({ x: x0 + Math.sign(x1 - x0) * i, y: y0 + Math.sign(y1 - y0) * i });
      return out;
    };
    expect(game.placeRoadCells(line(30, 62, 30, 78), 'road_2l').ok).toBe(true);
    const res = game.placeRoadCells(line(22, 70, 38, 70), 'road_2l', undefined, { level: 1 });
    expect(res.ok, res.reason).toBe(true);
    const idx = 70 * g.w + 30;
    expect(hasRoadCrossing(g, idx)).toBe(true);
    return { game, idx };
  }

  it('dışa aktarılan harita ikinci yol katmanını saklar ve geri yükler', () => {
    const { game, idx } = overpassGame();
    const saved = JSON.parse(JSON.stringify(saveCustomMap(game.exportCustomMap('Geçit', 'gecit_1'))));
    const back = ModernGame.create('marmar_koyu', 5, { customMap: saved });
    const g = game.state.grid;
    const b = back.state.grid;
    expect(hasRoadCrossing(b, idx)).toBe(true);
    expect(Array.from(b.roadX)).toEqual(Array.from(g.roadX));
    expect(Array.from(b.roadXMeta)).toEqual(Array.from(g.roadXMeta));
    expect(Array.from(b.roadElev)).toEqual(Array.from(g.roadElev));
  });

  it('ikinci katmanı olmayan eski harita açılır', () => {
    const { game, idx } = overpassGame();
    const old = JSON.parse(JSON.stringify(game.exportCustomMap('Eski', 'eski_1')));
    delete old.roadX;
    delete old.roadXMeta;
    const back = ModernGame.create('marmar_koyu', 5, { customMap: old });
    expect(back.state.grid.road[idx]).toBeGreaterThan(0);
    expect(back.state.grid.roadX.every((v) => v === 0)).toBe(true);
    back.tick?.();
  });

  it('ana yolu olmayan karodaki bozuk ikinci katman yok sayılır', () => {
    const g = flatGrid();
    const roadX = new Uint8Array(g.road.length);
    roadX[500] = ROAD;
    const road = new Uint8Array(g.road.length);
    road[10] = ROAD;
    const map = hydrateCustomModernMap({
      w: g.w,
      h: g.h,
      terrain: g.terrain,
      height: g.height,
      road,
      roadX,
      roadXMeta: new Uint8Array(g.road.length).fill(packRoadXMeta(1, AXIS_NS, 0)),
    });
    expect(map.grid.roadX[500]).toBe(0);
  });
});
