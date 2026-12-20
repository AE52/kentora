import { describe, expect, it } from 'vitest';
import { ROAD_CATALOG } from '../src/modern/sim/catalog';
import { ModernGame } from '../src/modern/sim/modernGame';
import { findSmartRoadPath } from '../src/modern/sim/networks';
import {
  AXIS_EW,
  AXIS_NS,
  POWER_MAX_WATER_SPAN,
  ROAD_LEVEL_PX,
  roadCellBuildCost,
  roadCellUpkeep,
  roadElevCode,
  roadElevLevel,
  roadLiftPxOnAxis,
  roadStepLinked,
  roadXAxis,
  roadXElevCode,
} from '../src/modern/sim/roadElevation';
import { ROAD_TYPE_TO_CODE, TERRAIN_GRASS, TERRAIN_WATER } from '../src/modern/sim/types';
import { vehicleRoadLift } from '../src/modern/render/modernElevated';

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

function newGame(): ModernGame {
  return ModernGame.create('marmar_koyu', 7301, { startMoney: 2_000_000, unlockAll: true });
}

/** Düz bir arazi bölgesi hazırla (sabit yükseklik, çim, boş). */
function flatten(game: ModernGame, x0: number, y0: number, x1: number, y1: number, hgt = 100): void {
  const g = game.state.grid;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * g.w + x;
      g.terrain[i] = TERRAIN_GRASS;
      g.height[i] = hgt;
      g.road[i] = 0;
      g.roadElev[i] = 0;
      g.zone[i] = 0;
      g.powerLine[i] = 0;
    }
  }
}

/** Bölgeye en yakın boş arazi alanı (bina yok) */
function findFreeArea(game: ModernGame, wNeed: number, hNeed: number): { x: number; y: number } {
  const g = game.state.grid;
  const a = game.state.externals.starterAnchor;
  for (let r = 6; r < 60; r++) {
    for (const [dx, dy] of [[r, 0], [-r - wNeed, 0], [0, r], [0, -r - hNeed]] as const) {
      const x0 = a.x + dx;
      const y0 = a.y + dy;
      if (x0 < 2 || y0 < 2 || x0 + wNeed >= g.w - 2 || y0 + hNeed >= g.h - 2) continue;
      let ok = true;
      for (let y = y0; y <= y0 + hNeed && ok; y++) {
        for (let x = x0; x <= x0 + wNeed && ok; x++) {
          const i = y * g.w + x;
          if (g.occ[i] >= 0 || g.road[i] > 0 || g.terrain[i] === TERRAIN_WATER) ok = false;
        }
      }
      if (ok) return { x: x0, y: y0 };
    }
  }
  throw new Error('boş alan bulunamadı');
}

describe('Yol kotları — köprü, viyadük, tünel, rampa ve katlı kesişim', () => {
  it('kot kodlaması eski kayıtlarla uyumludur (0 zemin, 1 = +1, 2 = tünel)', () => {
    expect(roadElevLevel(0)).toBe(0);
    expect(roadElevLevel(1)).toBe(1);
    expect(roadElevLevel(2)).toBe(-1);
    for (let l = -1; l <= 4; l++) expect(roadElevLevel(roadElevCode(l))).toBe(l);
  });

  it('su üzerinden çizilen zemin yolu otomatik köprüye dönüşür; kıyıda rampa, köprü maliyeti/bakımı yüksektir', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y } = findFreeArea(game, 14, 2);
    flatten(game, x0, y, x0 + 14, y + 2);
    // 6 karoluk su kanalı
    for (let x = x0 + 4; x <= x0 + 9; x++) {
      for (let yy = y; yy <= y + 2; yy++) g.terrain[yy * g.w + x] = TERRAIN_WATER;
    }
    const cells = lineCells(x0, y + 1, x0 + 13, y + 1);
    const plan = game.planRoadCells(cells, 'road_2l', { level: 0 });
    expect(plan.ok, plan.reason).toBe(true);
    const res = game.placeRoadCells(cells, 'road_2l', undefined, { level: 0 });
    expect(res.ok, res.reason).toBe(true);
    expect(res.elevation?.bridge).toBe(6);
    for (let x = x0 + 4; x <= x0 + 9; x++) {
      const lv = roadElevLevel(g.roadElev[(y + 1) * g.w + x]);
      expect(lv, `x=${x}`).toBeGreaterThanOrEqual(1);
    }
    expect(roadElevLevel(g.roadElev[(y + 1) * g.w + x0])).toBe(0);
    expect(roadElevLevel(g.roadElev[(y + 1) * g.w + x0 + 13])).toBe(0);
    // Kıyıdan köprüye geçiş bağlıdır (1 kademe rampa)
    const shore = (y + 1) * g.w + x0 + 3;
    expect(roadStepLinked(g, shore, shore + 1, AXIS_EW)).toBe(true);
    // Araç rotası köprüden geçer
    const path = findSmartRoadPath(g, {}, { x: x0, y: y + 1 }, { x: x0 + 13, y: y + 1 });
    expect(path).not.toBeNull();
    // Maliyet: köprü karoları zeminden pahalı, bakım daha yüksek
    const def = ROAD_CATALOG.road_2l;
    expect(roadCellBuildCost(def.cost, 1, TERRAIN_WATER)).toBeGreaterThan(def.cost);
    expect(res.cost).toBe(8 * def.cost + 6 * roadCellBuildCost(def.cost, 1, TERRAIN_WATER));
    const bridgeIdx = (y + 1) * g.w + x0 + 6;
    expect(roadCellUpkeep(g, bridgeIdx)).toBeGreaterThan(roadCellUpkeep(g, (y + 1) * g.w + x0));
    // Köprü karosu ekranda yükseltilmiş çizilir
    expect(roadLiftPxOnAxis(g, bridgeIdx, AXIS_EW)).toBe(ROAD_LEVEL_PX);
  });

  it('yükseltilmiş yol zemin yolunun üstünden kavşak oluşturmadan geçer (katlı kesişim)', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 12, 12);
    flatten(game, x0, y0, x0 + 12, y0 + 12);
    const cy = y0 + 6;
    const cx = x0 + 6;
    const ground = game.placeRoadCells(lineCells(x0, cy, x0 + 12, cy), 'road_2l', undefined, { level: 0 });
    expect(ground.ok, ground.reason).toBe(true);

    const viaduct = game.placeRoadCells(lineCells(cx, y0, cx, y0 + 12), 'road_2l', undefined, { level: 2 });
    expect(viaduct.ok, viaduct.reason).toBe(true);
    expect(viaduct.elevation?.crossing).toBe(1);

    const c = cy * g.w + cx;
    // Alttaki zemin yolu korunur; üst geçit ikinci katmanda
    expect(g.road[c]).toBe(ROAD_TYPE_TO_CODE.road_2l);
    expect(roadElevLevel(g.roadElev[c])).toBe(0);
    expect(g.roadX[c]).toBe(ROAD_TYPE_TO_CODE.road_2l);
    expect(roadXAxis(g.roadXMeta[c])).toBe(AXIS_NS);
    expect(roadElevLevel(roadXElevCode(g.roadXMeta[c]))).toBeGreaterThanOrEqual(1);

    // Zemin yolu kesintisiz, viyadük kesintisiz
    expect(findSmartRoadPath(g, {}, { x: x0, y: cy }, { x: x0 + 12, y: cy })).not.toBeNull();
    expect(findSmartRoadPath(g, {}, { x: cx, y: y0 }, { x: cx, y: y0 + 12 })).not.toBeNull();
    // Kavşak yok: zemin yolundan viyadüğe geçilemez
    expect(findSmartRoadPath(g, {}, { x: x0, y: cy }, { x: cx, y: y0 })).toBeNull();
    expect(roadStepLinked(g, c, c - g.w, AXIS_NS)).toBe(true); // üst geçit kendi ekseninde bağlı
    expect(roadStepLinked(g, c - 1, c, AXIS_EW)).toBe(true); // zemin yolu kendi ekseninde bağlı
    // Ana katman katlı kesişim karosunda üst geçit eksenine bağlanmaz
    expect(roadLiftPxOnAxis(g, c, AXIS_EW)).toBe(0);
    expect(roadLiftPxOnAxis(g, c, AXIS_NS)).toBeGreaterThan(0);

    // +2 viyadük paralel zemin yolunun yanından geçerken bağlanmaz
    const side = game.placeRoadCells(lineCells(x0 + 1, cy + 3, x0 + 5, cy + 3), 'road_2l', undefined, 0);
    expect(side.ok, side.reason).toBe(true);
    const viaductNeighbor = (cy + 3) * g.w + cx;
    expect(roadElevLevel(g.roadElev[viaductNeighbor])).toBe(2);
    const sideEnd = (cy + 3) * g.w + x0 + 5;
    expect(roadStepLinked(g, sideEnd, sideEnd + 1, AXIS_EW)).toBe(false);

    // Geri alma ikinci katmanı da geri yükler
    game.undoLastAction(); // side
    game.undoLastAction(); // viaduct
    expect(g.roadX[c]).toBe(0);
    expect(g.road[c]).toBe(ROAD_TYPE_TO_CODE.road_2l);

    // Kayıt / yükle katlı kesişimi korur
    const again = game.placeRoadCells(lineCells(cx, y0, cx, y0 + 12), 'road_2l', undefined, { level: 2 });
    expect(again.ok).toBe(true);
    const restored = ModernGame.fromJSON(game.serialize());
    expect(restored.state.grid.roadX[c]).toBe(ROAD_TYPE_TO_CODE.road_2l);
    expect(restored.state.grid.roadXMeta[c]).toBe(g.roadXMeta[c]);
  });

  it('mevcut viyadüğün altından çizilen zemin yolu alt geçit olur; uçta mevcut yola otomatik rampa kurulur', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 12, 12);
    flatten(game, x0, y0, x0 + 12, y0 + 12);
    const cx = x0 + 6;
    const cy = y0 + 6;
    expect(game.placeRoadCells(lineCells(cx, y0, cx, y0 + 12), 'road_2l', undefined, { level: 1 }).ok).toBe(true);
    const under = game.placeRoadCells(lineCells(x0, cy, x0 + 12, cy), 'road_2l', undefined, { level: 0 });
    expect(under.ok, under.reason).toBe(true);
    const c = cy * g.w + cx;
    expect(roadElevLevel(g.roadElev[c])).toBe(0);
    expect(g.roadX[c]).toBe(ROAD_TYPE_TO_CODE.road_2l);
    expect(roadElevLevel(roadXElevCode(g.roadXMeta[c]))).toBe(1);
    expect(findSmartRoadPath(g, {}, { x: x0, y: cy }, { x: cx, y: y0 })).toBeNull();

    // Viyadüğün ucundan (+1) devam eden +3 yol: rampa ile kademe kademe yükselir
    const tailStart = y0 + 12;
    const res = game.placeRoadCells(lineCells(cx, tailStart, cx + 6, tailStart), 'road_2l', undefined, { level: 3 });
    expect(res.ok, res.reason).toBe(true);
    const lv = (x: number) => roadElevLevel(g.roadElev[tailStart * g.w + x]);
    expect(lv(cx)).toBe(1); // mevcut uç korunur
    expect(lv(cx + 1)).toBe(2); // rampa
    expect(lv(cx + 2)).toBe(3);
    expect(lv(cx + 6)).toBe(3);
    expect(res.elevation?.ramp).toBeGreaterThanOrEqual(1);
  });

  it('tünel: −1 kotta zemin yolunun altından geçer, ağız mevcut yola bağlanır, karo başı +₵70', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 12, 12);
    flatten(game, x0, y0, x0 + 12, y0 + 12);
    const cy = y0 + 6;
    // Tünelin bağlanacağı mevcut zemin yolu (K-G) ve altından geçeceği yol (K-G)
    expect(game.placeRoadCells(lineCells(x0, y0, x0, y0 + 12), 'road_2l', undefined, { level: 0 }).ok).toBe(true);
    expect(game.placeRoadCells(lineCells(x0 + 6, y0, x0 + 6, y0 + 12), 'road_2l', undefined, { level: 0 }).ok).toBe(true);
    const cells = lineCells(x0, cy, x0 + 10, cy);
    const res = game.placeRoadCells(cells, 'road_2l', undefined, { level: -1 });
    expect(res.ok, res.reason).toBe(true);
    const lv = (x: number) => roadElevLevel(g.roadElev[cy * g.w + x]);
    expect(lv(x0)).toBe(0); // bağlantı ucu (mevcut yol) korunur
    expect(lv(x0 + 1)).toBe(-1);
    expect(lv(x0 + 10)).toBe(-1);
    const c = cy * g.w + x0 + 6;
    expect(lv(x0 + 6)).toBe(0); // zemin yolu korunur
    expect(roadElevLevel(roadXElevCode(g.roadXMeta[c]))).toBe(-1);
    expect(res.elevation?.tunnel).toBe(10);
    expect(res.cost).toBe(10 * (ROAD_CATALOG.road_2l.cost + 70));
    // Tünel ağzı bağlı, tünel zemin yolu ile kesişim noktasında kavşak yapmaz
    expect(findSmartRoadPath(g, {}, { x: x0, y: y0 }, { x: x0 + 10, y: cy })).not.toBeNull();
    // Tünel ile üstündeki zemin yolu arasında kavşak yok
    expect(findSmartRoadPath(g, {}, { x: x0 + 6, y: y0 }, { x: x0 + 10, y: cy })).toBeNull();
    expect(roadStepLinked(g, c - 1, c, AXIS_EW)).toBe(true);
    expect(roadStepLinked(g, c, c - g.w, AXIS_NS)).toBe(true);
  });

  it('eğim sınırı: dik yamaçta zemin yolu otomatik viyadük olur; iki ucu bağlı dik basamak Türkçe gerekçeyle reddedilir', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 14, 8);
    flatten(game, x0, y0, x0 + 14, y0 + 8, 90);
    // x0+7 ve sonrası 40 birim yüksek plato (keskin uçurum)
    for (let y = y0; y <= y0 + 8; y++) for (let x = x0 + 7; x <= x0 + 14; x++) g.height[y * g.w + x] = 130;

    const free = game.placeRoadCells(lineCells(x0, y0 + 2, x0 + 14, y0 + 2), 'road_2l', undefined, { level: 0 });
    expect(free.ok, free.reason).toBe(true);
    expect(free.elevation?.viaduct ?? 0).toBeGreaterThan(0);
    const lvAt = (x: number) => roadElevLevel(g.roadElev[(y0 + 2) * g.w + x]);
    expect(lvAt(x0 + 6)).toBeGreaterThanOrEqual(1); // uçurum dibinde yükseltilmiş yaklaşım
    expect(lvAt(x0 + 14)).toBe(0);
    // Kademeli rampa (en fazla 1 kot/karo) ve uçurum başında plato zeminine bağlanan tabliye
    for (let x = x0; x < x0 + 6; x++) expect(Math.abs(lvAt(x) - lvAt(x + 1))).toBeLessThanOrEqual(1);
    for (let x = x0; x < x0 + 14; x++) {
      const i = (y0 + 2) * g.w + x;
      expect(roadStepLinked(g, i, i + 1, AXIS_EW), `x=${x}`).toBe(true);
    }
    expect(findSmartRoadPath(g, {}, { x: x0, y: y0 + 2 }, { x: x0 + 14, y: y0 + 2 })).not.toBeNull();

    // Uçurumun iki yanındaki mevcut yollar arasında tek karolu bağlantı: rampaya yer yok
    expect(game.placeRoadCells(lineCells(x0 + 6, y0 + 4, x0 + 6, y0 + 8), 'road_2l', undefined, 0).ok).toBe(true);
    expect(game.placeRoadCells(lineCells(x0 + 7, y0 + 4, x0 + 7, y0 + 8), 'road_2l', undefined, 0).ok).toBe(true);
    const steep = game.planRoadCells(lineCells(x0 + 5, y0 + 6, x0 + 8, y0 + 6), 'road_2l', { level: 0 });
    // x0+5 ve x0+8 serbest; x0+6 / x0+7 mevcut zemin yolları (kesişim aynı kotta) → çözüm yok
    expect(steep.ok).toBe(false);
    expect(steep.reason).toMatch(/Eğim çok dik/);
  });

  it('maliyetler: yükseltilmiş kotlar kademe başı pahalanır, bakım çarpanı artar', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 10, 6);
    flatten(game, x0, y0, x0 + 10, y0 + 6);
    const def = ROAD_CATALOG.road_4l_tree;
    expect(roadCellBuildCost(def.cost, 1, TERRAIN_GRASS)).toBe(def.cost + 50);
    expect(roadCellBuildCost(def.cost, 2, TERRAIN_GRASS)).toBe(def.cost + 75);
    expect(roadCellBuildCost(def.cost, -1, TERRAIN_GRASS)).toBe(def.cost + 70);
    const res = game.placeRoadCells(lineCells(x0, y0 + 2, x0 + 7, y0 + 2), 'road_2l', undefined, { level: 2 });
    expect(res.ok, res.reason).toBe(true);
    expect(res.cost).toBe(8 * (ROAD_CATALOG.road_2l.cost + 75));
    const g0 = game.placeRoadCells(lineCells(x0, y0 + 5, x0 + 7, y0 + 5), 'road_2l', undefined, { level: 0 });
    expect(g0.ok).toBe(true);
    const upElev = roadCellUpkeep(g, (y0 + 2) * g.w + x0 + 3);
    const upGround = roadCellUpkeep(g, (y0 + 5) * g.w + x0 + 3);
    expect(upElev).toBeGreaterThan(upGround);
    expect(upElev).toBe(ROAD_CATALOG.road_2l.upkeep * 2.5);
  });

  it('elektrik hattı: dar su geçişinde direkler iki kıyıya dikilir, suya direk konmaz; geniş açıklık reddedilir', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 30, 4);
    flatten(game, x0, y0, x0 + 30, y0 + 4);
    for (let x = x0 + 5; x <= x0 + 10; x++) for (let y = y0; y <= y0 + 4; y++) g.terrain[y * g.w + x] = TERRAIN_WATER;
    const before = new Set(game.state.buildings.map((b) => b.id));
    const ok = game.placePowerLine(lineCells(x0, y0 + 2, x0 + 15, y0 + 2));
    expect(ok.ok, ok.reason).toBe(true);
    const pylons = game.state.buildings.filter((b) => b.defId === 'power_pylon' && !before.has(b.id));
    expect(pylons.length).toBeGreaterThanOrEqual(3);
    for (const p of pylons) expect(g.terrain[p.y * g.w + p.x]).not.toBe(TERRAIN_WATER);
    const xs = pylons.map((p) => p.x);
    expect(xs).toContain(x0 + 4); // batı kıyısı
    expect(xs).toContain(x0 + 11); // doğu kıyısı
    // Su üstündeki tel karoları iletken (şebeke kesintisiz)
    expect(g.powerLine[(y0 + 2) * g.w + x0 + 7]).toBe(1);

    // Geniş su (sınırın üstü) reddedilir
    for (let x = x0 + 16; x <= x0 + 16 + POWER_MAX_WATER_SPAN; x++) {
      for (let y = y0; y <= y0 + 4; y++) g.terrain[y * g.w + x] = TERRAIN_WATER;
    }
    const wide = game.placePowerLine(lineCells(x0 + 15, y0 + 4, x0 + 17 + POWER_MAX_WATER_SPAN, y0 + 4));
    expect(wide.ok).toBe(false);
    expect(wide.reason).toMatch(/açıklığı çok uzun/);
  });

  it('araçlar köprü tabliyesinde kot yüksekliğinde çizilir, katlı geçit altında ve tünelde gizlenir', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 12, 12);
    flatten(game, x0, y0, x0 + 12, y0 + 12);
    const cx = x0 + 6;
    const cy = y0 + 6;
    expect(game.placeRoadCells(lineCells(x0, cy, x0 + 12, cy), 'road_2l', undefined, { level: 0 }).ok).toBe(true);
    expect(game.placeRoadCells(lineCells(cx, y0, cx, y0 + 12), 'road_2l', undefined, { level: 2 }).ok).toBe(true);
    const out = { liftPx: 0, inTunnel: false };
    const c = cy * g.w + cx;
    // Üst geçitte (K-G ekseni) araç +2 kotta
    vehicleRoadLift(g, c - g.w, c, 0.5, out);
    expect(out.liftPx).toBe(2 * ROAD_LEVEL_PX);
    expect(out.inTunnel).toBe(false);
    // Alttaki zemin yolunda (D-B ekseni) araç zeminde; geçit altında tabliye örter
    vehicleRoadLift(g, c - 1, c, 0.5, out);
    expect(out.liftPx).toBe(0);
    vehicleRoadLift(g, c - 1, c, 0.9, out);
    expect(out.inTunnel).toBe(true);
    // Tünel
    expect(game.placeRoadCells(lineCells(x0, y0 + 10, x0 + 5, y0 + 10), 'road_2l', undefined, { level: -1 }).ok).toBe(true);
    const t0 = (y0 + 10) * g.w + x0 + 2;
    vehicleRoadLift(g, t0, t0 + 1, 0.5, out);
    expect(out.inTunnel).toBe(true);
  });

  it('eski API (sayısal kot) sabit kotu korur: viyadük +₵50, tünel +₵70', () => {
    const game = newGame();
    const g = game.state.grid;
    const { x: x0, y: y0 } = findFreeArea(game, 10, 4);
    flatten(game, x0, y0, x0 + 10, y0 + 4);
    const r = game.placeRoadCells(lineCells(x0, y0 + 1, x0 + 7, y0 + 1), 'road_6l', undefined, 1);
    expect(r.ok).toBe(true);
    expect(r.cost).toBe(8 * (ROAD_CATALOG.road_6l.cost + 50));
    for (let x = x0; x <= x0 + 7; x++) expect(g.roadElev[(y0 + 1) * g.w + x]).toBe(1);
    expect(AXIS_EW).toBe(0);
  });
});
