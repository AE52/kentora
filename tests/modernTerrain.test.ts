import { describe, expect, it } from 'vitest';
import { BUILDING_CATALOG, MAP_LIST } from '../src/modern/sim/catalog';
import { generateModernMap } from '../src/modern/sim/mapGen';
import { ModernGame } from '../src/modern/sim/modernGame';
import {
  BUILD_MAX_RELIEF,
  ROAD_MAX_STEP,
  TERRAFORM_COST_PER_UNIT,
  computeWaterLevel,
  maxPathStep,
  planRoadGrade,
} from '../src/modern/sim/terrain';
import { TERRAIN_GRASS, TERRAIN_WATER, type ModernMapId } from '../src/modern/sim/types';
import { HEIGHT_PX_PER_UNIT, TerrainField } from '../src/modern/render/modernTerrain';

function newGame(seed = 777): ModernGame {
  return ModernGame.create('marmar_koyu', seed, { startMoney: 2_000_000, unlockAll: true, unlockAllTiles: true });
}

/** Yolsuz, binasız, susuz, imarsız size×size bir alanın sol-üst köşesini bul ve düzle. */
function findClearArea(game: ModernGame, size: number, flatHeight = 100): { x: number; y: number } {
  const { w, h, road, occ, terrain, zone, height } = game.state.grid;
  const a = game.state.externals.starterAnchor;
  for (let r = 6; r < 70; r++) {
    for (let y = Math.max(1, a.y - r); y <= Math.min(h - size - 1, a.y + r); y++) {
      for (let x = Math.max(1, a.x - r); x <= Math.min(w - size - 1, a.x + r); x++) {
        let ok = true;
        for (let dy = -2; dy < size + 2 && ok; dy++) {
          for (let dx = -2; dx < size + 2; dx++) {
            const i = (y + dy) * w + (x + dx);
            if (road[i] > 0 || occ[i] >= 0 || terrain[i] === TERRAIN_WATER || zone[i] > 0) {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        for (let dy = -2; dy < size + 2; dy++) {
          for (let dx = -2; dx < size + 2; dx++) {
            const i = (y + dy) * w + (x + dx);
            height[i] = flatHeight;
            terrain[i] = TERRAIN_GRASS;
          }
        }
        return { x, y };
      }
    }
  }
  throw new Error('Temiz alan bulunamadı');
}

describe('Arazi kabartması — harita üretimi', () => {
  it('her haritada belirgin kabartma, yeterli düz yapı alanı ve eğim sınırlı yollar bulunur', () => {
    for (const m of MAP_LIST) {
      const id = m.id as ModernMapId;
      const gen = generateModernMap(id, 4242);
      const g = gen.grid;
      const wl = computeWaterLevel(g);
      let minH = 999;
      let maxH = 0;
      let land = 0;
      let flat = 0;
      for (let y = 1; y < g.h - 1; y++) {
        for (let x = 1; x < g.w - 1; x++) {
          const i = y * g.w + x;
          if (g.terrain[i] === TERRAIN_WATER) continue;
          land++;
          const hv = g.height[i];
          minH = Math.min(minH, hv);
          maxH = Math.max(maxH, hv);
          const step = Math.max(Math.abs(hv - g.height[i + 1]), Math.abs(hv - g.height[i + g.w]));
          if (step <= 3) flat++;
          // Kara karoları deniz seviyesinin üstünde kalır
          expect(hv).toBeGreaterThan(wl);
        }
      }
      expect(maxH - minH).toBeGreaterThan(id === 'dicleyaka' ? 70 : 120);
      expect(flat / land).toBeGreaterThan(0.45);
      // Başlangıç platosu düz
      const a = gen.externals.starterAnchor;
      let padMin = 999;
      let padMax = 0;
      for (let y = a.y - 4; y <= a.y + 4; y++) {
        for (let x = a.x - 4; x <= a.x + 4; x++) {
          const hv = g.height[y * g.w + x];
          padMin = Math.min(padMin, hv);
          padMax = Math.max(padMax, hv);
        }
      }
      expect(padMax - padMin).toBeLessThanOrEqual(ROAD_MAX_STEP);
      // Harita yolları en büyük eğimi aşmaz
      for (const c of gen.curves) {
        expect(maxPathStep(g, c.cells)).toBeLessThanOrEqual(ROAD_MAX_STEP + 1);
      }
    }
    // Bozdağ Vadisi gerçekten dağlık: yüksek zirveler ve dik yamaçlar
    const boz = generateModernMap('bozdag', 4242).grid;
    let peaks = 0;
    for (let i = 0; i < boz.height.length; i++) if (boz.height[i] >= 200) peaks++;
    expect(peaks).toBeGreaterThan(300);
  });
});

describe('Arazi düzenleme fırçaları', () => {
  it('yükselt/alçalt merkezde en güçlü etkiyi verir, maliyet birim başına alınır', () => {
    const game = newGame();
    const { x, y } = findClearArea(game, 9);
    const { w, height } = game.state.grid;
    const cx = x + 4;
    const cy = y + 4;
    const c0 = height[cy * w + cx];
    const e0 = height[cy * w + cx + 3];
    const money0 = game.state.money;
    const r = game.terraformBrush({ mode: 'raise', x: cx, y: cy, size: 7, strength: 3 });
    expect(r.ok).toBe(true);
    expect(r.units).toBeGreaterThan(0);
    expect(r.cost).toBe(Math.round((r.units ?? 0) * TERRAFORM_COST_PER_UNIT));
    expect(game.state.money).toBe(money0 - r.cost);
    const dc = height[cy * w + cx] - c0;
    const de = height[cy * w + cx + 3] - e0;
    expect(dc).toBeGreaterThan(0);
    expect(de).toBeGreaterThanOrEqual(0);
    expect(dc).toBeGreaterThan(de);

    const before = height[cy * w + cx];
    expect(game.terraformBrush({ mode: 'lower', x: cx, y: cy, size: 7, strength: 3 }).ok).toBe(true);
    expect(height[cy * w + cx]).toBeLessThan(before);
  });

  it('düzle ilk tıklanan yüksekliğe, eğim iki nokta arasında doğrusal rampaya, yumuşat pürüzü azaltır', () => {
    const game = newGame(778);
    const { x, y } = findClearArea(game, 9, 100);
    const { w, height } = game.state.grid;
    // Pürüzlü zemin
    for (let dy = 0; dy < 9; dy++) for (let dx = 0; dx < 9; dx++) height[(y + dy) * w + x + dx] = 100 + ((dx * 7 + dy * 13) % 5) * 6;
    const target = 112;
    for (let k = 0; k < 20; k++) {
      game.terraformBrush({ mode: 'level', x: x + 4, y: y + 4, size: 5, strength: 3, targetHeight: target });
    }
    for (let dy = 3; dy <= 5; dy++) for (let dx = 3; dx <= 5; dx++) expect(height[(y + dy) * w + x + dx]).toBe(target);

    // Eğim: (x, y+4) 100 → (x+8, y+4) 140 doğrusal
    for (let dy = 0; dy < 9; dy++) for (let dx = 0; dx < 9; dx++) height[(y + dy) * w + x + dx] = 100;
    height[(y + 4) * w + x + 8] = 140;
    const s = game.terraformBrush({ mode: 'slope', x, y: y + 4, size: 1, strength: 2, slopeTo: { x: x + 8, y: y + 4 } });
    expect(s.ok).toBe(true);
    for (let dx = 0; dx <= 8; dx++) {
      expect(Math.abs(height[(y + 4) * w + x + dx] - (100 + dx * 5))).toBeLessThanOrEqual(1);
    }

    // Yumuşat: tek sivri tepe komşularına yayılır
    for (let dy = 0; dy < 9; dy++) for (let dx = 0; dx < 9; dx++) height[(y + dy) * w + x + dx] = 100;
    height[(y + 4) * w + x + 4] = 160;
    for (let k = 0; k < 4; k++) game.terraformBrush({ mode: 'smooth', x: x + 4, y: y + 4, size: 3, strength: 3 });
    expect(height[(y + 4) * w + x + 4]).toBeLessThan(140);
    expect(height[(y + 4) * w + x + 5]).toBeGreaterThan(100);
  });

  it('bina ve yol karoları hiçbir fırçada değişmez', () => {
    const game = newGame(779);
    const { x, y } = findClearArea(game, 9, 100);
    const { w, height, road, occ } = game.state.grid;
    expect(game.placeRoadCells([{ x: x + 1, y: y + 4 }, { x: x + 2, y: y + 4 }, { x: x + 3, y: y + 4 }], 'road_2l').ok).toBe(true);
    const park = game.placeBuilding('city_park', x + 5, y + 3);
    expect(park.ok).toBe(true);
    const protectedIdx: number[] = [];
    for (let i = 0; i < height.length; i++) if (road[i] > 0 || occ[i] >= 0) protectedIdx.push(i);
    const snap = protectedIdx.map((i) => height[i]);
    for (const mode of ['raise', 'lower', 'level', 'smooth'] as const) {
      for (let k = 0; k < 4; k++) game.terraformBrush({ mode, x: x + 4, y: y + 4, size: 9, strength: 3, targetHeight: 60 });
    }
    game.terraformBrush({ mode: 'slope', x, y, size: 9, strength: 3, slopeTo: { x: x + 8, y: y + 8 }, slopeToHeight: 200 });
    protectedIdx.forEach((i, k) => expect(height[i]).toBe(snap[k]));
    // Yalnızca yol karosuna fırça: değişiklik yok, açıklayıcı hata
    const only = game.terraformBrush({ mode: 'raise', x: x + 2, y: y + 4, size: 1, strength: 3 });
    expect(only.ok).toBe(false);
    expect(only.reason).toMatch(/Bina veya yol/);
    void w;
  });

  it('deniz seviyesinin altına kazılan kara su olur; imarlı karo su olmaz', () => {
    const game = newGame(780);
    const { x, y } = findClearArea(game, 9, 70);
    const { w, height, terrain } = game.state.grid;
    const wl = computeWaterLevel(game.state.grid);
    expect(game.placeRoadCells(Array.from({ length: 9 }, (_, i) => ({ x: x + i, y: y + 7 })), 'road_2l').ok).toBe(true);
    const zr = game.paintZoneCells([{ x: x + 8, y: y + 4 }], 'res_low');
    expect(zr.ok, zr.reason).toBe(true);
    for (let k = 0; k < 12; k++) game.terraformBrush({ mode: 'lower', x: x + 4, y: y + 4, size: 9, strength: 3 });
    expect(terrain[(y + 4) * w + x + 4]).toBe(TERRAIN_WATER);
    expect(height[(y + 4) * w + x + 4]).toBeLessThanOrEqual(wl);
    expect(terrain[(y + 4) * w + x + 8]).not.toBe(TERRAIN_WATER);
    expect(height[(y + 4) * w + x + 8]).toBeGreaterThan(wl);
    // Yeniden yükseltince su karoları karaya döner
    for (let k = 0; k < 12; k++) game.terraformBrush({ mode: 'raise', x: x + 4, y: y + 4, size: 9, strength: 3 });
    expect(terrain[(y + 4) * w + x + 4]).not.toBe(TERRAIN_WATER);
  });

  it('aynı darbedeki sürekli fırça uygulamaları tek Ctrl+Z ile geri alınır ve para iade edilir', () => {
    const game = newGame(781);
    const { x, y } = findClearArea(game, 9, 100);
    const { w, height } = game.state.grid;
    const snap = Array.from(height);
    const money0 = game.state.money;
    const depth0 = game.getUndoDepth();
    let spent = 0;
    for (let k = 0; k < 10; k++) {
      const r = game.terraformBrush({ mode: 'raise', x: x + 4 + (k % 3), y: y + 4, size: 5, strength: 2, strokeId: 42 });
      spent += r.cost;
    }
    game.finishTerraformStroke();
    expect(game.getUndoDepth()).toBe(depth0 + 1);
    expect(game.state.money).toBe(money0 - spent);
    expect(height[(y + 4) * w + x + 4]).toBeGreaterThan(100);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.money).toBe(money0);
    for (let i = 0; i < height.length; i++) expect(height[i]).toBe(snap[i]);
  });
});

describe('Yol eğim sınırı ve bina taban düzleme', () => {
  it('yüzey yolu eğimi sınırlar: orta eğimde tesviye eder, uçurumda reddeder', () => {
    const game = newGame(782);
    const { x, y } = findClearArea(game, 12, 100);
    const { w, height } = game.state.grid;
    // Orta eğim: karo başına 12 birim (sınırın biraz üstü) → otomatik tesviye
    for (let dy = -2; dy < 14; dy++) for (let dx = -2; dx < 14; dx++) height[(y + dy) * w + x + dx] = 100 + Math.max(0, dx) * 12 > 240 ? 240 : 100 + Math.max(0, dx) * 12;
    const cells = Array.from({ length: 8 }, (_, i) => ({ x: x + i, y: y + 2 }));
    const est = game.estimateRoadGrade(cells);
    expect(est.ok).toBe(true);
    expect(est.cost).toBeGreaterThan(0);
    const snap = cells.map((c) => height[c.y * w + c.x]);
    const res = game.placeRoadCells(cells, 'road_2l');
    expect(res.ok).toBe(true);
    const path = cells.map((c) => c.y * w + c.x);
    expect(maxPathStep(game.state.grid, path)).toBeLessThanOrEqual(ROAD_MAX_STEP + 1);
    // Geri alma tesviyeyi de geri alır
    expect(game.undoLastAction().ok).toBe(true);
    cells.forEach((c, k) => expect(height[c.y * w + c.x]).toBe(snap[k]));

    // Uçurum: tek adımda 90 birim → reddedilir
    const cliffRow = y + 8;
    for (let dx = 0; dx < 12; dx++) height[cliffRow * w + x + dx] = dx < 5 ? 100 : 190;
    const cliff = Array.from({ length: 10 }, (_, i) => ({ x: x + i, y: cliffRow }));
    const bad = game.placeRoadCells(cliff, 'road_2l');
    expect(bad.ok).toBe(false);
    expect(bad.reason).toMatch(/eğim/i);
    // Viyadük eğim sınırına takılmaz
    expect(game.placeRoadCells(cliff, 'road_2l', undefined, 1).ok).toBe(true);

    // Oyun içi çizim (zemin + otomatik kot): orta eğim viyadüğe dönmeden tesviye edilmiş zemin yolu olur
    const autoRow = y + 5;
    const autoCells = Array.from({ length: 8 }, (_, i) => ({ x: x + i, y: autoRow }));
    const autoPlan = game.planRoadCells(autoCells, 'road_2l', { level: 0, auto: true });
    expect(autoPlan.ok).toBe(true);
    expect(autoPlan.viaductCount).toBe(0);
    const autoRes = game.placeRoadCells(autoCells, 'road_2l', undefined, { level: 0, auto: true });
    expect(autoRes.ok).toBe(true);
    for (const c of autoCells) expect(game.state.grid.roadElev[c.y * w + c.x]).toBe(0);
    expect(maxPathStep(game.state.grid, autoCells.map((c) => c.y * w + c.x))).toBeLessThanOrEqual(ROAD_MAX_STEP + 1);
    // Saf planlayıcı: düz yolda değişiklik yok
    const flatPlan = planRoadGrade(game.state.grid, [w * 3 + 3, w * 3 + 4], () => false);
    expect(flatPlan.ok).toBe(true);
  });

  it('eğimli arazide bina tabanı ücret karşılığı düzlenir; çok dik yamaçta reddedilir', () => {
    const game = newGame(783);
    const { x, y } = findClearArea(game, 8, 100);
    const { w, height } = game.state.grid;
    const def = BUILDING_CATALOG.city_park;
    // Hafif eğimli taban (relief 24)
    height[y * w + x] = 100;
    height[y * w + x + 1] = 108;
    height[(y + 1) * w + x] = 116;
    height[(y + 1) * w + x + 1] = 124;
    const chk = game.canPlaceBuilding('city_park', x, y);
    expect(chk.ok).toBe(true);
    expect(chk.cost).toBeGreaterThan(def.cost);
    const money0 = game.state.money;
    const res = game.placeBuilding('city_park', x, y);
    expect(res.ok).toBe(true);
    expect(game.state.money).toBe(money0 - chk.cost);
    const hs = [height[y * w + x], height[y * w + x + 1], height[(y + 1) * w + x], height[(y + 1) * w + x + 1]];
    expect(new Set(hs).size).toBe(1);

    // Çok dik: relief > BUILD_MAX_RELIEF
    const bx = x + 4;
    height[(y + 4) * w + bx] = 100;
    height[(y + 4) * w + bx + 1] = 100 + BUILD_MAX_RELIEF + 20;
    height[(y + 5) * w + bx] = 100;
    height[(y + 5) * w + bx + 1] = 100;
    const steep = game.canPlaceBuilding('city_park', bx, y + 4);
    expect(steep.ok).toBe(false);
    expect(steep.reason).toMatch(/eğimli/);
    // Düz tabanda ek maliyet yok
    const flat = findClearArea(game, 4, 100);
    expect(game.canPlaceBuilding('city_park', flat.x, flat.y).cost).toBe(def.cost);
  });
});

describe('Kabartma alanı ve yükseklik-duyarlı seçim', () => {
  it('su karolarının köşeleri deniz seviyesinde, tepe karoları yukarı kaldırılır ve seçim doğru karoyu bulur', () => {
    const w = 40;
    const h = 40;
    const terrain = new Uint8Array(w * h);
    const height = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot(x - 20, y - 20);
        height[y * w + x] = Math.round(95 + Math.max(0, 120 - d * 12));
        if (y >= 36) {
          terrain[y * w + x] = TERRAIN_WATER;
          height[y * w + x] = 50;
        }
      }
    }
    const field = new TerrainField();
    expect(field.sync({ w, h, terrain, height })).toBe(true);
    expect(field.sync({ w, h, terrain, height })).toBe(false);
    expect(field.zCorner(10, 38)).toBeCloseTo((50 - 95) * HEIGHT_PX_PER_UNIT, 4);
    expect(field.zCell(20, 20)).toBeGreaterThan(60);

    // Tepenin ön (izleyiciye bakan) yüzü ve düzlükteki karolar: karo merkezinin ekran noktası aynı karoyu seçer
    let checked = 0;
    for (let y = 8; y < 34; y++) {
      for (let x = 8; x < 34; x++) {
        const front = x + y >= 40; // izleyiciye bakan yarı (arka yüz öndeki tepe tarafından örtülebilir)
        if (!front) continue;
        const wx = (x + 0.5 - (y + 0.5)) * 32;
        const wy = (x + 0.5 + (y + 0.5)) * 16 - field.zCell(x, y);
        const p = field.pick(wx, wy);
        expect(Math.floor(p.x)).toBe(x);
        expect(Math.floor(p.y)).toBe(y);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(200);
  });
});
