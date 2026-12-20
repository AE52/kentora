import { describe, expect, it } from 'vitest';
import {
  BUILDING_CATALOG,
  LOAN_CATALOG,
  LOAN_LIST,
  MAP_LIST,
  MODERN_MILESTONES,
  POLICY_CATALOG,
  POLICY_LIST,
  ROAD_CATALOG,
  SPECIALIZATION_CATALOG,
  SPECIALIZATION_LIST,
  ZONE_CATALOG,
} from '../src/modern/sim/catalog';
import {
  MODERN_CUSTOM_MAPS_KEY,
  MODERN_SAVE_KEY,
  ModernGame,
  deleteCustomMap,
  loadCustomMaps,
  saveCustomMap,
} from '../src/modern/sim/modernGame';
import { findSmartRoadPath, sampleCityTrips } from '../src/modern/sim/networks';
import {
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_GRASS,
  TERRAIN_WATER,
  type ModernMapId,
} from '../src/modern/sim/types';

function lineCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  if (steps === 0) return [{ x: x0, y: y0 }];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push({
      x: Math.round(x0 + (x1 - x0) * t),
      y: Math.round(y0 + (y1 - y0) * t),
    });
  }
  return out;
}

function rectCells(x0: number, y0: number, x1: number, y1: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      out.push({ x, y });
    }
  }
  return out;
}

function findWaterEdgeSpot(game: ModernGame, w: number, h: number): { x: number; y: number } {
  const g = game.state.grid;
  const minCoord = g.tileSize + 1;
  const maxCoord = g.tileSize * 3 - 1;
  for (let y = minCoord; y < maxCoord - h; y++) {
    for (let x = minCoord; x < maxCoord - w; x++) {
      const check = game.canPlaceBuilding('water_pump', x, y);
      if (check.ok) return { x, y };
    }
  }
  throw new Error(`Su kenarı uygun alan bulunamadı (${game.state.mapId}, ${g.w}x${g.h})`);
}

function setupStarterCity(
  mapId: ModernMapId = 'marmar_koyu',
  seed = 202601,
  withServices = true,
): ModernGame {
  const game = ModernGame.create(mapId, seed, { startMoney: 160_000 });
  const anchor = game.state.externals.starterAnchor;
  const ax = anchor.x;
  const ay = anchor.y;

  // Başlangıç caddesinden 3 paralel cadde ve bağlantı sokakları kur
  expect(game.placeRoadCells(lineCells(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l').ok).toBe(true);
  expect(game.placeRoadCells(lineCells(ax - 12, ay + 12, ax + 12, ay + 12), 'road_2l').ok).toBe(true);
  expect(game.placeRoadCells(lineCells(ax - 12, ay, ax - 12, ay + 12), 'road_2l').ok).toBe(true);
  expect(game.placeRoadCells(lineCells(ax + 12, ay, ax + 12, ay + 12), 'road_2l').ok).toBe(true);
  expect(game.placeRoadCells(lineCells(ax, ay, ax, ay + 12), 'road_2l').ok).toBe(true);

  // Kömür santrali (60 MW) + rüzgâr türbini (~72 MW — büyüyen şehri rahatça besler)
  expect(game.placeRoadCells(lineCells(ax + 12, ay, ax + 20, ay), 'road_2l').ok).toBe(true);
  const coalRes = game.placeBuilding('coal_plant', ax + 16, ay - 3);
  expect(coalRes.ok, coalRes.reason).toBe(true);
  const windRes = game.placeBuilding('wind_turbine', ax + 20, ay - 3);
  expect(windRes.ok, windRes.reason).toBe(true);

  // Kıyıya su pompası ve kanalizasyon deşarjı kur, elektrik direği + boruyla şehre bağla
  const pumpSpot = findWaterEdgeSpot(game, 2, 2);
  const pumpRes = game.placeBuilding('water_pump', pumpSpot.x, pumpSpot.y);
  expect(pumpRes.ok, pumpRes.reason).toBe(true);

  // Deşarj için pompanın birkaç karo yanında ikinci bir kıyı noktası bul
  let outfallSpot: { x: number; y: number } | null = null;
  for (let dx = -16; dx <= 16 && !outfallSpot; dx++) {
    for (let dy = -6; dy <= 6 && !outfallSpot; dy++) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
      const cx = pumpSpot.x + dx;
      const cy = pumpSpot.y + dy;
      if (game.canPlaceBuilding('sewage_outfall', cx, cy).ok) {
        outfallSpot = { x: cx, y: cy };
      }
    }
  }
  expect(outfallSpot).not.toBeNull();
  const outRes = game.placeBuilding('sewage_outfall', outfallSpot!.x, outfallSpot!.y);
  expect(outRes.ok, outRes.reason).toBe(true);

  // Kıyıdaki tesislere elektrik direği hattı çek (santralden kıyıya + iki tesis arası)
  game.placePowerLine(lineCells(ax + 16, ay - 3, ax + 16, ay + 6));
  game.placePowerLine(lineCells(ax + 16, ay + 6, ax - 12, ay + 6));
  game.placePowerLine(lineCells(ax, ay + 6, pumpSpot.x, ay + 6));
  game.placePowerLine(lineCells(pumpSpot.x, ay + 6, pumpSpot.x, pumpSpot.y));
  game.placePowerLine(lineCells(pumpSpot.x, pumpSpot.y, outfallSpot!.x, outfallSpot!.y));

  // Yeraltı su/kanalizasyon boru ağı (pompa + deşarj -> tüm yerleşim sokakları)
  game.placePipeLine(lineCells(pumpSpot.x, pumpSpot.y, outfallSpot!.x, outfallSpot!.y));
  game.placePipeLine(lineCells(pumpSpot.x, pumpSpot.y, pumpSpot.x, ay + 6));
  game.placePipeLine(lineCells(pumpSpot.x, ay + 6, ax, ay + 6));
  game.placePipeLine(lineCells(ax - 12, ay + 2, ax + 12, ay + 2));
  game.placePipeLine(lineCells(ax - 12, ay + 9, ax + 12, ay + 9));
  game.placePipeLine(lineCells(ax, ay - 2, ax, ay + 14));

  // Kamu hizmetleri (seviye atlama ve yüksek mutluluk için)
  if (withServices) {
    expect(game.placeBuilding('clinic', ax - 10, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('fire_station', ax - 7, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('police_station', ax - 4, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('elementary_school', ax + 3, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('city_park', ax - 10, ay + 13).ok).toBe(true);
    expect(game.placeBuilding('city_park', ax + 4, ay + 13).ok).toBe(true);
    expect(game.placeBuilding('garbage_depot', ax + 16, ay + 2).ok).toBe(true);
  }

  // Konut, ticaret ve sanayi bölgeleri boya
  const res1 = game.paintZoneCells(rectCells(ax - 11, ay + 1, ax + 2, ay + 5), 'res_low');
  const res2 = game.paintZoneCells(rectCells(ax - 11, ay + 7, ax + 2, ay + 11), 'res_low');
  const com1 = game.paintZoneCells(rectCells(ax + 3, ay + 1, ax + 11, ay + 5), 'com_low');
  const ind1 = game.paintZoneCells(rectCells(ax + 3, ay + 7, ax + 11, ay + 11), 'ind');
  expect(res1.ok && res2.ok && com1.ok && ind1.ok).toBe(true);

  return game;
}

describe('Kentora — Harita Üretimi ve Katalog', () => {
  it('3 özgün haritayı hızlı (<120ms), deterministik ve hazır otoyol kavşağıyla üretir', () => {
    expect(MAP_LIST.length).toBe(3);
    expect(Object.keys(ROAD_CATALOG).length).toBe(6);
    expect(Object.keys(ZONE_CATALOG).length).toBe(6);
    expect(MODERN_MILESTONES.length).toBe(10);
    expect(BUILDING_CATALOG.res_low_1.spriteKey).toBe('modern_res_low_1');
    expect(BUILDING_CATALOG.wind_turbine.spriteKey).toBe('modern_wind_turbine');

    for (const meta of MAP_LIST) {
      const t0 = performance.now();
      const g1 = ModernGame.create(meta.id, 12345);
      const elapsed = performance.now() - t0;
      expect(elapsed, `${meta.id} üretim süresi`).toBeLessThan(120);

      const g2 = ModernGame.create(meta.id, 12345);
      expect(g1.state.grid.w).toBe(150);
      expect(g1.state.grid.h).toBe(150);
      expect(g1.state.grid.tileCols).toBe(5);
      expect(g1.state.grid.tileRows).toBe(5);
      expect(g1.state.grid.tileSize).toBe(30);
      expect(g1.state.unlockedTiles.length).toBe(25);
      expect(g1.state.mode).toBe('modern');
      expect(g1.state.date).toEqual({ y: 2026, m: 1, d: 1 });
      expect(g1.state.money).toBe(70_000);

      // Deterministik arazi & rüzgâr
      expect(g1.state.grid.terrain).toEqual(g2.state.grid.terrain);
      expect(g1.state.grid.wind).toEqual(g2.state.grid.wind);

      // Dış bağlantılar ve hazır başlangıç yolları + eğrileri
      expect(g1.state.externals.highwayEntry.length).toBeGreaterThanOrEqual(2);
      expect(g1.state.externals.railEntry.length).toBeGreaterThanOrEqual(2);
      expect(g1.state.externals.seaLane.length).toBeGreaterThanOrEqual(1);
      expect(g1.state.curves.length).toBeGreaterThanOrEqual(4);

      // Başlangıç açık 2×2 alanında hem yol hem erişilebilir su kıyısı mevcut
      let unlockedWater = 0;
      let unlockedRoads = 0;
      const { w, tileSize, terrain, road } = g1.state.grid;
      for (let y = tileSize; y < tileSize * 3; y++) {
        for (let x = tileSize; x < tileSize * 3; x++) {
          const idx = y * w + x;
          if (terrain[idx] === TERRAIN_WATER) unlockedWater++;
          if (road[idx] > 0) unlockedRoads++;
        }
      }
      expect(unlockedWater, `${meta.id} açık su karosu`).toBeGreaterThan(20);
      expect(unlockedRoads, `${meta.id} başlangıç yolu`).toBeGreaterThan(20);
    }
  });
});

describe('Kentora — Yollar, Elektrik, Su & Kanalizasyon Şebekeleri', () => {
  it('yol çizme, yükseltme, tek yön çevirme ve yıkma komutları doğru çalışır', () => {
    const game = ModernGame.create('marmar_koyu', 42, { unlockAll: true });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    const r1 = game.placeRoadCells(lineCells(ax - 8, ay + 5, ax + 2, ay + 5), 'road_2l_oneway');
    expect(r1.ok).toBe(true);
    const idx = (ay + 5) * game.state.grid.w + (ax - 5);
    expect(game.state.grid.road[idx]).toBe(ROAD_TYPE_TO_CODE.road_2l_oneway);
    const dirBefore = game.state.grid.roadDir[idx];

    const flip = game.flipRoadDirection(lineCells(ax - 8, ay + 5, ax + 2, ay + 5));
    expect(flip.ok).toBe(true);
    expect(game.state.grid.roadDir[idx]).toBe((dirBefore + 2) % 4);

    const up = game.upgradeRoadCells(lineCells(ax - 8, ay + 5, ax + 2, ay + 5), 'road_4l_tree');
    expect(up.ok).toBe(true);
    expect(game.state.grid.road[idx]).toBe(ROAD_TYPE_TO_CODE.road_4l_tree);

    const del = game.bulldozeCells(lineCells(ax - 8, ay + 5, ax + 2, ay + 5));
    expect(del.ok).toBe(true);
    expect(game.state.grid.road[idx]).toBe(0);
  });

  it('elektrik direği hattı, rüzgâr ölçeklemesi ve kesintide anında no_power + Kent Nabzı üretir', () => {
    const game = ModernGame.create('marmar_koyu', 99, { startMoney: 90_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // İki farklı rüzgâr karosu ayarla ve rüzgâr türbininin rüzgâra göre MW ürettiğini doğrula
    const w = game.state.grid.w;
    game.state.grid.wind[(ay + 4) * w + (ax - 18)] = 90;
    const wt = game.placeBuilding('wind_turbine', ax - 18, ay + 4);
    expect(wt.ok, wt.reason).toBe(true);
    expect(game.state.powerProdMW).toBeGreaterThan(12); // 8 * (90/50) = 14.4 MW

    // Uzakta bir klinik kur (elektriksiz başlamalı)
    expect(game.placeRoadCells(lineCells(ax, ay + 4, ax + 10, ay + 4), 'road_2l').ok).toBe(true);
    const cl = game.placeBuilding('clinic', ax + 6, ay + 1);
    expect(cl.ok, cl.reason).toBe(true);

    const clinicB = game.state.buildings.find((b) => b.id === cl.buildingId)!;
    expect(clinicB.powered).toBe(false);
    expect(clinicB.alerts).toContain('no_power');

    // Direk hattıyla bağla -> anında elektriklenir
    const pylons = lineCells(ax - 17, ay + 4, ax + 5, ay + 4);
    expect(game.placePowerLine(pylons).ok).toBe(true);
    expect(clinicB.powered).toBe(true);
    expect(clinicB.alerts).not.toContain('no_power');

    // Ortadan geniş bir parçayı yık (≤4 karo atlamasını kesin kopar) -> anında kesinti + vatandaş tepkisi
    const cut = lineCells(ax - 9, ay + 4, ax - 1, ay + 4);
    expect(game.bulldozeCells(cut).ok).toBe(true);
    expect(clinicB.powered).toBe(false);
    expect(clinicB.alerts).toContain('no_power');
    expect(game.state.citizenFeed.some((p) => p.mood === 'angry' && p.text.includes('Elektrik'))).toBe(true);
  });

  it('elektrik üretimi tüketimin altına düşünce uzak binalar elektriksiz kalır', () => {
    const game = ModernGame.create('marmar_koyu', 77, { startMoney: 200_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const w = game.state.grid.w;

    // Düşük rüzgârlı tek bir türbin koy (~4 MW)
    game.state.grid.wind[(ay + 2) * w + (ax - 10)] = 25;
    expect(game.placeBuilding('wind_turbine', ax - 10, ay + 2).ok).toBe(true);
    expect(game.state.powerProdMW).toBeCloseTo(4, 1);

    // Türbinden uzağa doğru 4 klinik (her biri 1.5 MW -> toplam 6 MW > 4 MW)
    expect(game.placeRoadCells(lineCells(ax - 9, ay + 5, ax + 14, ay + 5), 'road_2l').ok).toBe(true);
    expect(game.placePowerLine(lineCells(ax - 9, ay + 2, ax + 12, ay + 2)).ok).toBe(true);

    const b1 = game.placeBuilding('clinic', ax - 8, ay + 3);
    const b2 = game.placeBuilding('clinic', ax - 2, ay + 3);
    const b3 = game.placeBuilding('clinic', ax + 4, ay + 3);
    const b4 = game.placeBuilding('clinic', ax + 10, ay + 3);
    expect(b1.ok && b2.ok && b3.ok && b4.ok).toBe(true);

    const near = game.state.buildings.find((b) => b.id === b1.buildingId)!;
    const far = game.state.buildings.find((b) => b.id === b4.buildingId)!;
    expect(near.powered).toBe(true);
    expect(far.powered).toBe(false);
    expect(far.alerts).toContain('no_power');
  });

  it('su ve kanalizasyon yeraltı boru ağı (4 karo kapsama) ve kesintisi doğru çalışır', () => {
    const game = ModernGame.create('dicleyaka', 55, { startMoney: 120_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // Su pompası su kenarında değilse Türkçe ret nedeni dönmeli
    const badPump = game.placeBuilding('water_pump', ax - 2, ay - 6);
    expect(badPump.ok).toBe(false);
    expect(badPump.reason).toContain('kıyı');

    // Su kulesi her kara karosuna konabilir + elektrik verelim
    expect(game.placeBuilding('wind_turbine', ax - 8, ay + 2).ok).toBe(true);
    expect(game.placeBuilding('water_tower', ax - 6, ay + 2).ok).toBe(true);
    expect(game.placeRoadCells(lineCells(ax - 8, ay + 6, ax + 14, ay + 6), 'road_2l').ok).toBe(true);
    const cl = game.placeBuilding('clinic', ax + 10, ay + 3);
    expect(cl.ok, cl.reason).toBe(true);
    expect(game.placePowerLine(lineCells(ax - 7, ay + 2, ax + 10, ay + 2)).ok).toBe(true);

    const clinicB = game.state.buildings.find((b) => b.id === cl.buildingId)!;
    expect(clinicB.powered).toBe(true);
    expect(clinicB.watered).toBe(false);
    expect(clinicB.alerts).toContain('no_water');
    expect(clinicB.alerts).toContain('no_sewage');

    // Boruyu kliniğe 3 karo mesafeden geçir (≤4 karo kapsama!)
    expect(game.placePipeLine(lineCells(ax - 6, ay + 2, ax + 10, ay + 2)).ok).toBe(true);
    expect(clinicB.watered).toBe(true);
    expect(clinicB.alerts).not.toContain('no_water');
    // Henüz kanalizasyon tesisi yok -> no_sewage devam etmeli
    expect(clinicB.sewaged).toBe(false);
    expect(clinicB.alerts).toContain('no_sewage');

    // Kıyıya kanalizasyon deşarjı koyup elektrik ve boru bağla
    const outSpot = findWaterEdgeSpot(game, 2, 2);
    expect(game.placeBuilding('sewage_outfall', outSpot.x, outSpot.y).ok).toBe(true);
    game.placePowerLine(lineCells(ax - 6, ay + 2, outSpot.x, ay + 2));
    game.placePowerLine(lineCells(outSpot.x, ay + 2, outSpot.x, outSpot.y));
    game.placePipeLine(lineCells(ax - 6, ay + 2, outSpot.x, ay + 2));
    game.placePipeLine(lineCells(outSpot.x, ay + 2, outSpot.x, outSpot.y));

    expect(clinicB.sewaged).toBe(true);
    expect(clinicB.alerts).not.toContain('no_sewage');

    // Boru hattını ortadan kopar -> su ve kanalizasyon uyarısı + Kent Nabzı
    expect(game.bulldozeCells(lineCells(ax - 2, ay + 2, ax + 5, ay + 2)).ok).toBe(true);
    expect(clinicB.watered).toBe(false);
    expect(clinicB.sewaged).toBe(false);
    expect(clinicB.alerts).toContain('no_water');
    expect(clinicB.alerts).toContain('no_sewage');
  });
});

describe('Kentora — Büyüme, Seviye Atlama, Kilometre Taşları ve Performans', () => {
  it('yol + imar + altyapı + hizmetlerle 3 yılda >400 nüfusa ulaşır, seviye atlar ve 5 yıl <300ms sürer', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);

    // 3 yıl (36 ay = 1080 gün) simüle et
    const t0 = performance.now();
    game.stepMonths(36);
    const t3y = performance.now() - t0;

    const s = game.state;
    const zonedB = s.buildings.filter((b) => b.zone !== 'none');
    const diag = `pop=${s.pop} bld=${s.buildings.length} zonedB=${zonedB.length} p=${s.powerProdMW}/${s.powerUseMW} w=${s.waterProdM3}/${s.waterUseM3} sew=${s.sewageCapM3}/${s.sewageUseM3} dem=${JSON.stringify(s.demand)} t3y=${t3y.toFixed(1)}ms`;
    expect(game.state.pop, `3 yıl sonu nüfus (${diag})`).toBeGreaterThan(400);
    expect(game.state.jobs).toBeGreaterThan(100);
    expect(game.state.history.length).toBe(36);

    // Binalar Seviye 2 ve üzerine yükselmiş olmalı
    const maxLevel = Math.max(...game.state.buildings.map((b) => b.level));
    expect(maxLevel, 'en yüksek bina seviyesi').toBeGreaterThanOrEqual(2);

    // İlk 2 kilometre taşı (150 ve 500) ya da en az ilk kilometre taşı aşılmış ve hibe/kare hakkı kazanılmış olmalı
    expect(game.state.milestoneIdx).toBeGreaterThanOrEqual(0);
    expect(game.state.tilePurchaseCredits).toBeGreaterThanOrEqual(1);

    // Bitişik yeni bir harita karesi satın al (başlangıçta 1..2 açık, (0,1) bitişik!)
    const badTile = game.buyMapTile(0, 0); // çapraz köşe, bitişik değil
    expect(badTile.ok).toBe(false);
    expect(badTile.reason).toContain('bitişik');

    const buyTile = game.buyMapTile(0, 1);
    expect(buyTile.ok, buyTile.reason).toBe(true);
    expect(game.state.unlockedTiles[1 * game.state.grid.tileCols + 0]).toBe(true);
    expect(game.isCellUnlocked(10, 50)).toBe(true);

    // 3 yıl sonu kilometre taşı 1 (500 nüfus) ile Güneş Tarlası açılmış olmalı; yol kenarına ekleyip 5 yıla tamamla
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    expect(game.state.milestoneIdx).toBeGreaterThanOrEqual(1);
    const solar = game.placeBuilding('solar_farm', ax + 19, ay + 1);
    expect(solar.ok, solar.reason).toBe(true);

    // Toplam 5 yıla tamamla (ek 24 ay = 720 gün) ve 1.000+ nüfus + performans (<300ms) kontrolü
    const t1 = performance.now();
    game.stepMonths(24);
    const t5yTotal = t3y + (performance.now() - t1);
    expect(t5yTotal, '5 yıllık simülasyon süresi (ms)').toBeLessThan(300);
    expect(game.state.date.y).toBe(2031);
    expect(game.state.pop, '5 yıl sonu nüfus').toBeGreaterThanOrEqual(1000);
  });
});

describe('Kentora — Türkçe Ret Nedenleri ve Ayrı Kayıt Deposu', () => {
  it('geçersiz yerleşimlerde kesin Türkçe ret nedenleri döner', () => {
    const game = ModernGame.create('marmar_koyu', 515, { startMoney: 2_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // Kilitli harita karesi
    const locked = game.placeBuilding('water_tower', 5, 5);
    expect(locked.ok).toBe(false);
    expect(locked.reason).toContain('Kilitli');

    // İmar binası doğrudan yerleştirilemez
    const zonedDirect = game.placeBuilding('res_low_1', ax - 4, ay + 2);
    expect(zonedDirect.ok).toBe(false);
    expect(zonedDirect.reason).toContain('İmar');

    // Yol gerektiren bina yoldan uzakta
    const noRoad = game.placeBuilding('clinic', ax - 20, ay + 18);
    expect(noRoad.ok).toBe(false);
    expect(noRoad.reason).toContain('yol');

    // Kilitli kilometre taşı yapısı
    const lockedMs = game.placeBuilding('solar_farm', ax - 6, ay - 3);
    expect(lockedMs.ok).toBe(false);
    expect(lockedMs.reason).toContain('nüfus');

    // Yetersiz bütçe (startMoney = 2.000, clinic = 8.000)
    const noMoney = game.placeBuilding('clinic', ax - 5, ay - 2);
    expect(noMoney.ok).toBe(false);
    expect(noMoney.reason).toContain('bütçe');

    // Otoyol kenarına doğrudan imar yapılamaz (Marmar Koyu kuzey otoyolu y=40)
    const hwZone = game.paintZoneCells([{ x: 45, y: 41 }], 'res_low');
    expect(hwZone.ok).toBe(false);
    expect(hwZone.reason).toContain('Otoyol');
  });

  it('save / hasSave / load / clearSave yalnızca kentora_v1 anahtarını kullanır', () => {
    const store = new Map<string, string>([['other_app_save_v2', '{"other":true}']]);
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    try {
      expect(ModernGame.hasSave()).toBe(false);
      const game = ModernGame.create('bozdag', 888);
      expect(game.save()).toBe(true);
      expect(ModernGame.hasSave()).toBe(true);
      expect(store.has(MODERN_SAVE_KEY)).toBe(true);
      expect(store.get('other_app_save_v2')).toBe('{"other":true}');

      const loaded = ModernGame.load();
      expect(loaded).not.toBeNull();
      expect(loaded!.state.mapId).toBe('bozdag');
      expect(loaded!.state.seed).toBe(888);

      ModernGame.clearSave();
      expect(ModernGame.hasSave()).toBe(false);
      expect(store.get('other_app_save_v2')).toBe('{"other":true}');
    } finally {
      if (prevDesc) {
        Object.defineProperty(globalThis, 'localStorage', prevDesc);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});

describe('Kentora — Vergi, Bütçe, Sandbox ve Deterministik Kayıt', () => {
  it('vergi oranları talebi, hizmet bütçeleri elektrik/su kapasitesini etkiler', () => {
    const game = ModernGame.create('bozdag', 303, { startMoney: 100_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // Kömür santrali (60 MW)
    expect(game.placeBuilding('coal_plant', ax + 2, ay + 2).ok).toBe(true);
    expect(game.state.powerProdMW).toBe(60);

    game.setServiceBudget('power', 150);
    expect(game.state.powerProdMW).toBe(90);

    game.setServiceBudget('power', 50);
    expect(game.state.powerProdMW).toBe(30);

    // Vergi etkisi
    game.setTaxRate('res', 5);
    const lowTaxDemand = game.state.demand.res;
    game.setTaxRate('res', 18);
    const highTaxDemand = game.state.demand.res;
    expect(lowTaxDemand).toBeGreaterThan(highTaxDemand + 30);
    expect(game.state.citizenFeed.some((p) => p.text.includes('Vergi'))).toBe(true);
  });

  it('sandbox sınırsız para ve kilitleri aç seçenekleri sorunsuz çalışır', () => {
    const game = ModernGame.create('bozdag', 707, {
      startMoney: 50_000,
      unlimitedMoney: true,
      unlockAll: true,
    });
    const startMoney = game.state.money;
    expect(game.state.unlockedTiles.every(Boolean)).toBe(true);
    expect(game.state.milestoneIdx).toBe(MODERN_MILESTONES.length - 1);

    // Normalde kilitli olan otoyol, ofis imarı ve doğalgaz santrali ilk günden inşa edilir ve para düşmez
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    expect(game.placeRoadCells(lineCells(10, 10, 20, 10), 'highway').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(ax - 8, ay + 6, ax + 8, ay + 6), 'road_6l').ok).toBe(true);
    expect(game.paintZoneCells(rectCells(ax - 6, ay + 7, ax + 6, ay + 9), 'office').ok).toBe(true);
    expect(game.placeBuilding('gas_plant', ax - 8, ay + 2).ok).toBe(true);
    expect(game.state.money).toBe(startMoney);
  });

  it('serialize → fromJSON tam determinizm sağlar ve ayrı kayıt anahtarı kullanır', () => {
    expect(MODERN_SAVE_KEY).toBe('kentora_v1');

    const orig = setupStarterCity('marmar_koyu', 202699, true);
    orig.stepMonths(6);

    const raw = orig.serialize();
    const restored = ModernGame.fromJSON(raw);

    expect(restored.state.pop).toBe(orig.state.pop);
    expect(restored.state.money).toBe(orig.state.money);
    expect(restored.state.buildings.length).toBe(orig.state.buildings.length);
    expect(restored.state.grid.road).toEqual(orig.state.grid.road);
    expect(restored.state.grid.zone).toEqual(orig.state.grid.zone);
    expect(restored.state.grid.occ).toEqual(orig.state.grid.occ);

    // Her ikisini de 6 ay (180 gün) daha ilerlet — bire bir aynı sonuç!
    orig.stepMonths(6);
    restored.stepMonths(6);

    expect(restored.state.pop).toBe(orig.state.pop);
    expect(restored.state.money).toBe(orig.state.money);
    expect(restored.state.happiness).toBe(orig.state.happiness);
    expect(restored.state.jobs).toBe(orig.state.jobs);
    expect(restored.state.milestoneIdx).toBe(orig.state.milestoneIdx);
    expect(restored.state.rngState).toBe(orig.state.rngState);
    expect(restored.state.buildings.length).toBe(orig.state.buildings.length);
    expect(restored.state.grid.occ).toEqual(orig.state.grid.occ);

    // Hızlı hız/duraklatma kontrolü
    restored.setSpeed(3);
    expect(restored.state.speed).toBe(3);
    expect(restored.state.paused).toBe(false);
    restored.togglePause();
    expect(restored.state.paused).toBe(true);
    restored.togglePause();
    expect(restored.state.paused).toBe(false);
  });
});

describe('Tur 2 — Kritik Hata Düzeltmeleri ve Gözden geçiren Doğrulamaları', () => {
  it('Marmar Koyu kıyıya 12–16 karo erişim sunar ve sewage_treatment_small 0 nüfusta karaya kurulabilir', () => {
    const def = BUILDING_CATALOG.sewage_treatment_small;
    expect(def).toBeDefined();
    expect(def.unlockMilestone).toBe(-1);
    expect(def.requiresWaterEdge).toBe(false);
    expect(def.cost).toBe(3_000);
    expect(def.upkeep).toBe(110);
    expect(def.sewageCapM3).toBe(1_500);
    expect(def.powerUseMW).toBe(1);
    expect(def.spriteKey).toBe('modern_sewage_treatment');

    const game = ModernGame.create('marmar_koyu', 202601);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, h, terrain } = game.state.grid;

    // Başlangıç bulvarının güney ucundan (y=62) en yakın su karosuna dikey mesafe 12..16 karo
    let nearestWaterDy = 999;
    for (let y = ay + 2; y < h; y++) {
      if (terrain[y * w + ax] === TERRAIN_WATER) {
        nearestWaterDy = y - (ay + 2);
        break;
      }
    }
    expect(nearestWaterDy).toBeGreaterThanOrEqual(12);
    expect(nearestWaterDy).toBeLessThanOrEqual(16);

    // 0 nüfusta karaya kurulabilen Küçük Biyolojik Arıtma + Su Kulesi + Rüzgâr Türbini hemen çalışır
    expect(game.placeBuilding('wind_turbine', ax - 6, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('water_tower', ax - 4, ay - 3).ok).toBe(true);
    const smallSew = game.placeBuilding('sewage_treatment_small', ax - 2, ay - 3);
    expect(smallSew.ok, smallSew.reason).toBe(true);
    expect(game.state.sewageCapM3).toBe(1_500);
  });

  it('her 3 haritada başlangıç otoyolu ve rampaları 4-yönlü ortogonal olarak %100 kesintisizdir', () => {
    for (const meta of MAP_LIST) {
      const game = ModernGame.create(meta.id, 202601);
      const { w, h, road } = game.state.grid;
      const anchor = game.state.externals.starterAnchor;
      const startIdx = anchor.y * w + anchor.x;
      expect(road[startIdx], `${meta.id} starterAnchor yolu`).toBeGreaterThan(0);

      // 4-yönlü BFS
      const visited = new Uint8Array(w * h);
      const q: number[] = [startIdx];
      visited[startIdx] = 1;
      for (let qi = 0; qi < q.length; qi++) {
        const u = q[qi];
        const ux = u % w;
        const uy = (u - ux) / w;
        const dirs = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
        for (const [dx, dy] of dirs) {
          const nx = ux + dx;
          const ny = uy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const v = ny * w + nx;
          if (road[v] > 0 && visited[v] === 0) {
            visited[v] = 1;
            q.push(v);
          }
        }
      }

      for (const entry of game.state.externals.highwayEntry) {
        const eidx = entry.y * w + entry.x;
        expect(road[eidx], `${meta.id} ${entry.label} yol karosu`).toBeGreaterThan(0);
        expect(visited[eidx], `${meta.id} ${entry.label} 4-yönlü bağlı`).toBe(1);
      }
    }
  });

  it('kirlilik ve gürültü en yoğun sanayi + santral yığılmasında bile kesinlikle 0..100 aralığında kalır', () => {
    const game = ModernGame.create('marmar_koyu', 404, { unlockAll: true, unlimitedMoney: true });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    expect(game.placeRoadCells(lineCells(ax - 12, ay + 4, ax + 12, ay + 4), 'highway').ok).toBe(true);
    expect(game.placeBuilding('coal_plant', ax - 11, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('coal_plant', ax - 8, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('coal_plant', ax - 5, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 2, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 4, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('airport_terminal', ax + 7, ay + 1).ok).toBe(true);

    const { pollution, noise } = game.state.grid;
    let maxPol = 0;
    let maxNoi = 0;
    for (let i = 0; i < pollution.length; i++) {
      if (pollution[i] > maxPol) maxPol = pollution[i];
      if (noise[i] > maxNoi) maxNoi = noise[i];
    }
    expect(maxPol).toBeGreaterThan(60);
    expect(maxPol).toBeLessThanOrEqual(100);
    expect(maxNoi).toBeGreaterThan(40);
    expect(maxNoi).toBeLessThanOrEqual(100);
  });

  it('seyrek elektrik direği yerleşimi, bina/imar üstü engeli ve yol boyunca elektrik yayılımı çalışır', () => {
    const game = ModernGame.create('marmar_koyu', 505, { startMoney: 120_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w } = game.state.grid;

    // 16 karoluk elektrik hattı çek -> tüm karolarda powerLine=1 ama direk binaları seyrek (≤7)!
    const span = lineCells(ax - 16, ay + 8, ax - 1, ay + 8);
    const res = game.placePowerLine(span);
    expect(res.ok, res.reason).toBe(true);
    for (const c of span) {
      expect(game.state.grid.powerLine[c.y * w + c.x]).toBe(1);
    }
    const pylons = game.state.buildings.filter((b) => b.defId === 'power_pylon');
    expect(pylons.length).toBeGreaterThanOrEqual(4);
    expect(pylons.length).toBeLessThanOrEqual(7);
    expect(res.cost).toBeLessThan(span.length * 40);

    // İmarlı alana veya bina üstüne direk konulamaz
    expect(game.paintZoneCells(rectCells(ax - 8, ay + 1, ax - 5, ay + 3), 'res_low').ok).toBe(true);
    const onZone = game.placePowerLine([{ x: ax - 7, y: ay + 2 }]);
    expect(onZone.ok).toBe(false);
    expect(onZone.reason).toContain('imarlı');

    // Asfalt yol boyunca yeraltı sokak kablosu ile elektrik uzak binaya kesintisiz ulaşır!
    expect(game.placeRoadCells(lineCells(ax - 20, ay, ax + 24, ay), 'road_2l').ok).toBe(true);
    expect(game.placeBuilding('coal_plant', ax - 18, ay - 3).ok).toBe(true); // yola 1 karo bitişik
    const farClinic = game.placeBuilding('clinic', ax + 20, ay - 2);
    expect(farClinic.ok, farClinic.reason).toBe(true);
    const bFar = game.state.buildings.find((b) => b.id === farClinic.buildingId)!;
    expect(bFar.powered).toBe(true);
    expect(bFar.alerts).not.toContain('no_power');
  });

  it('çöp uyarısı 120 nüfus altında çıkmaz; çöp deposu kurulunca uyarı hemen kalkar', () => {
    const game = setupStarterCity('marmar_koyu', 202601, false);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // Nüfus < 120 iken hiç çöp uyarısı olmamalı
    let checkedUnder120 = false;
    for (let d = 0; d < 120; d++) {
      game.stepDay();
      if (game.state.pop > 30 && game.state.pop < 120) {
        checkedUnder120 = true;
        const withGarbageAlert = game.state.buildings.filter((b) => b.alerts.includes('garbage'));
        expect(withGarbageAlert.length).toBe(0);
      }
      if (game.state.pop >= 200) break;
    }
    expect(checkedUnder120).toBe(true);

    // Nüfus ≥ 120 ve çöp deposu yokken uyarı görünmeli
    while (game.state.pop < 180) {
      game.stepDay();
    }
    game.stepDays(30); // alan güncellemesi + günlük kontrol
    const alertsBefore = game.state.buildings.filter((b) => b.alerts.includes('garbage')).length;
    expect(alertsBefore).toBeGreaterThan(0);

    // Çöp deposu kur (kapasite 850 ≥ üretim) -> çöp uyarıları derhal temizlenmeli!
    const dep = game.placeBuilding('garbage_depot', ax + 16, ay + 2);
    expect(dep.ok, dep.reason).toBe(true);
    expect(game.state.garbageCap).toBeGreaterThanOrEqual(game.state.garbageUse);
    const alertsAfter = game.state.buildings.filter((b) => b.alerts.includes('garbage')).length;
    expect(alertsAfter).toBe(0);
  });

  it('kilometre taşı asla nüfus eşiğinden önce açılmaz (250 nüfusta 900 eşiği kapalıdır)', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);
    let maxPop = 0;
    let sawMidPop = false;
    for (let d = 0; d < 600; d++) {
      game.stepDay();
      if (game.state.pop > maxPop) maxPop = game.state.pop;
      if (game.state.milestoneIdx >= 0) {
        expect(maxPop).toBeGreaterThanOrEqual(MODERN_MILESTONES[game.state.milestoneIdx].pop);
      }
      if (maxPop >= 100 && maxPop < 350) {
        sawMidPop = true;
        expect(game.state.milestoneIdx).toBe(0);
      }
    }
    expect(sawMidPop).toBe(true);

    // Bozulmuş bir kayıtta pop=250 iken milestoneIdx=2 varsa fromJSON bunu 0'a düzeltir
    const raw = JSON.parse(game.serialize());
    raw.pop = 250;
    raw.history = [{ month: 1, year: 2026, monthOfYear: 2, pop: 250, money: 50_000, income: 500, expense: 300 }];
    raw.milestoneIdx = 2;
    const sanitized = ModernGame.fromJSON(JSON.stringify(raw));
    expect(sanitized.state.milestoneIdx).toBe(0);
  });
});

describe('Tur 2 — Aşama B (Hizmetler, Eğitim, 6 Vergi, 9 Bütçe, 3 Kredi, 24 Ay Grafik)', () => {
  it('tüm Aşama B kamu binaları, eğitim dağılımı, 6 bölgeli vergi ve 9 bütçe çalışır', () => {
    expect(BUILDING_CATALOG.gas_plant.spriteKey).toBe('modern_gas_plant');
    for (const id of [
      'hospital',
      'high_school',
      'university',
      'library',
      'incinerator',
      'cemetery',
      'monument_tower',
    ]) {
      expect(BUILDING_CATALOG[id], `${id} katalogda olmalı`).toBeDefined();
      expect(BUILDING_CATALOG[id].spriteKey).toBe(`modern_${id}`);
    }

    const game = ModernGame.create('marmar_koyu', 606, { unlockAll: true, unlimitedMoney: true });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    expect(game.placeBuilding('coal_plant', ax + 14, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('water_tower', ax + 11, ay - 2).ok).toBe(true);
    expect(game.placeBuilding('sewage_treatment_small', ax + 8, ay - 3).ok).toBe(true);
    game.placePipeLine(lineCells(ax - 12, ay - 1, ax + 12, ay - 1));
    const mwBefore = game.state.powerProdMW;

    expect(game.placeBuilding('hospital', ax - 10, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('high_school', ax - 7, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('university', ax - 4, ay - 4).ok).toBe(true);
    expect(game.placeBuilding('library', ax + 1, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 4, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('cemetery', ax - 10, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('monument_tower', ax - 7, ay + 1).ok).toBe(true);

    // Yakma tesisi +18 MW elektrik üretir
    expect(game.state.powerProdMW).toBeCloseTo(mwBefore + 18, 1);

    // 6 bölgeli vergi + 4 bölgeli taxRates senkronizasyonu
    game.setZoneTax('res_low', 6);
    game.setZoneTax('res_high', 14);
    expect(game.state.zoneTaxes.res_low).toBe(6);
    expect(game.state.zoneTaxes.res_high).toBe(14);
    expect(game.state.taxRates.res).toBe(10);

    // 9 hizmet bütçesi (parks ve transit dahil)
    expect(Object.keys(game.state.serviceBudgets).length).toBe(9);
    expect(game.setServiceBudget('parks', 140).ok).toBe(true);
    expect(game.setServiceBudget('transit', 130).ok).toBe(true);
    expect(game.state.serviceBudgets.parks).toBe(140);
    expect(game.state.serviceBudgets.transit).toBe(130);

    // Eğitim dağılımı toplamı %100
    const es = game.state.educationStats;
    expect(es.uneducatedPct + es.primaryPct + es.highSchoolPct + es.universityPct).toBe(100);
  });

  it('3 belediye kredisi alma/taksit/geri ödeme ve 24 aylık financeHistory çalışır', () => {
    expect(LOAN_LIST.length).toBe(3);
    expect(LOAN_CATALOG.loan_short.principal).toBe(20_000);
    expect(LOAN_CATALOG.loan_infra.principal).toBe(60_000);
    expect(LOAN_CATALOG.loan_metro.principal).toBe(150_000);

    const game = ModernGame.create('bozdag', 707, { startMoney: 50_000 });
    const startMoney = game.state.money;

    // Kredi al
    expect(game.takeLoan('loan_short').ok).toBe(true);
    expect(game.state.money).toBe(startMoney + 20_000);
    expect(game.state.loans.length).toBe(1);
    // Aynı kredi ikinci kez alınamaz
    expect(game.takeLoan('loan_short').ok).toBe(false);

    // 3 ay ilerlet -> aylık taksit giderlere yansır, kalan ay 9 olur
    game.stepMonths(3);
    expect(game.state.loans[0].monthsRemaining).toBe(9);
    expect(game.state.loans[0].remainingPrincipal).toBeLessThan(20_000);
    expect(game.state.lastMonthlyExpense).toBeGreaterThanOrEqual(LOAN_CATALOG.loan_short.monthlyPayment);

    // Erken geri öde
    const remBefore = game.state.loans[0].remainingPrincipal;
    const moneyBeforeRepay = game.state.money;
    const rep = game.repayLoan('loan_short');
    expect(rep.ok, rep.reason).toBe(true);
    expect(rep.cost).toBe(remBefore);
    expect(game.state.money).toBe(moneyBeforeRepay - remBefore);
    expect(game.state.loans.length).toBe(0);

    // 26 ay daha ilerlet -> financeHistory en fazla son 24 ayı tutar
    game.stepMonths(26);
    expect(game.state.financeHistory.length).toBe(24);
    const lastPt = game.state.financeHistory[23];
    expect(lastPt.label).toMatch(/\d{4}$/);
    expect(lastPt.net).toBe(lastPt.income - lastPt.expense);
    expect(lastPt.trafficFlow).toBeGreaterThanOrEqual(10);
  });
});

describe('Tur 2 — Aşama C (Toplu Taşıma Hatları, Trafik & Kavşak Düzenleyici)', () => {
  it('8 toplu taşıma merkezi, aktif hatların trafiği azaltması ve kavşak modu etkisi çalışır', () => {
    for (const id of [
      'bus_depot',
      'tram_depot',
      'metro_entrance',
      'train_station',
      'cargo_station',
      'ferry_terminal',
      'taxi_depot',
      'airport_terminal',
    ]) {
      expect(BUILDING_CATALOG[id], `${id} katalogda olmalı`).toBeDefined();
      expect(BUILDING_CATALOG[id].spriteKey).toBe(`modern_${id}`);
    }

    const game = setupStarterCity('marmar_koyu', 202601, true);
    game.stepMonths(14);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, traffic } = game.state.grid;

    // Merkez caddelerde ölçülebilir trafik birikmiş olmalı
    const measureCorridorTraffic = () => {
      let sum = 0;
      for (let x = ax - 10; x <= ax + 10; x++) {
        sum += traffic[(ay + 6) * w + x];
      }
      return sum;
    };
    const trafficBefore = measureCorridorTraffic();
    expect(trafficBefore).toBeGreaterThan(20);

    // Otobüs + Metro hattı kur -> trafik ölçülebilir biçimde azalmalı, yolcu ve bilet geliri üretmeli
    const busRes = game.createTransitLine(
      'bus',
      [
        { x: ax - 10, y: ay + 6 },
        { x: ax, y: ay + 6 },
        { x: ax + 10, y: ay + 6 },
      ],
      '101 Sahil Ringi',
    );
    expect(busRes.ok, busRes.reason).toBe(true);
    const metroRes = game.createTransitLine('metro', [
      { x: ax - 9, y: ay + 6 },
      { x: ax + 9, y: ay + 6 },
    ]);
    expect(metroRes.ok, metroRes.reason).toBe(true);

    const trafficAfterTransit = measureCorridorTraffic();
    expect(trafficAfterTransit).toBeLessThan(trafficBefore);
    expect(game.state.transitLines[0].monthlyRidership).toBeGreaterThan(0);
    expect(game.state.transitLines[0].ticketRevenue).toBeGreaterThan(0);
    expect(game.state.trafficStats.activeTransit).toBeGreaterThan(0);

    // Dönel kavşak ayarı kavşaktaki sıkışmayı daha da azaltır
    const jx = ax;
    const jy = ay + 6;
    const jTrafficBefore = traffic[jy * w + jx];
    const icRes = game.setIntersectionConfig(jx, jy, { mode: 'roundabout', greenSec: 30 });
    expect(icRes.ok, icRes.reason).toBe(true);
    expect(traffic[jy * w + jx]).toBeLessThan(jTrafficBefore);
    expect(game.state.intersections[`${jx},${jy}`].mode).toBe('roundabout');

    // Hat silme çalışır
    expect(game.deleteTransitLine(busRes.lineId!).ok).toBe(true);
    expect(game.state.transitLines.length).toBe(1);
  });
});

describe('Tur 2 — Aşama D (Mahalleler, Politikalar ve Tam Deterministik Kayıt)', () => {
  it('mahalle boyama, 10 politika etkisi ve tüm yeni alanlarla serialize/fromJSON determinizmi çalışır', () => {
    expect(POLICY_LIST.length).toBe(10);
    expect(Object.keys(POLICY_CATALOG).length).toBe(10);

    const game = setupStarterCity('marmar_koyu', 202601, true);
    game.stepMonths(12);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w } = game.state.grid;

    // Mahalle oluştur, yeniden adlandır ve tüm yerleşim alanını boya
    const dRes = game.createDistrict('Körfez Yaka');
    expect(dRes.ok).toBe(true);
    const did = dRes.districtId!;
    expect(game.renameDistrict(did, 'Moda Sahili').ok).toBe(true);
    expect(game.state.districts[0].name).toBe('Moda Sahili');

    const paint = game.paintDistrictCells(did, rectCells(ax - 12, ay - 2, ax + 12, ay + 12));
    expect(paint.ok).toBe(true);
    expect(game.state.districts[0].tileCount).toBeGreaterThan(100);
    expect(game.state.districts[0].population).toBeGreaterThan(0);

    // Akıllı sayaç (-15% elektrik), Su tasarrufu (-15% su), Sıfır atık (-30% çöp)
    const powerBefore = game.state.powerUseMW;
    const waterBefore = game.state.waterUseM3;
    const garbageBefore = game.state.garbageUse;
    const polTile = (ay + 9) * w + (ax + 7);
    const polBefore = game.state.grid.pollution[polTile];
    const lvTile = (ay + 3) * w + (ax - 5);
    const lvBefore = game.state.grid.landValue[lvTile];

    expect(game.toggleDistrictPolicy(did, 'smart_meter').ok).toBe(true);
    expect(game.state.powerUseMW).toBeLessThan(powerBefore);

    expect(game.toggleDistrictPolicy(did, 'water_saving').ok).toBe(true);
    expect(game.state.waterUseM3).toBeLessThan(waterBefore);

    expect(game.toggleDistrictPolicy(did, 'zero_waste').ok).toBe(true);
    expect(game.state.garbageUse).toBeLessThan(garbageBefore);

    expect(game.toggleDistrictPolicy(did, 'clean_air').ok).toBe(true);
    if (polBefore > 0) {
      expect(game.state.grid.pollution[polTile]).toBeLessThan(polBefore);
    }

    expect(game.toggleDistrictPolicy(did, 'green_roofs').ok).toBe(true);
    expect(game.state.grid.landValue[lvTile]).toBeGreaterThan(lvBefore);

    // Ücretsiz toplu taşıma: yolcu +%40, bilet geliri 0
    const lineRes = game.createTransitLine('bus', [
      { x: ax - 8, y: ay + 6 },
      { x: ax + 8, y: ay + 6 },
    ]);
    expect(lineRes.ok).toBe(true);
    const ridersPaid = game.state.transitLines[0].monthlyRidership;
    expect(game.state.transitLines[0].ticketRevenue).toBeGreaterThan(0);
    expect(game.toggleDistrictPolicy(did, 'free_transit').ok).toBe(true);
    expect(game.state.transitLines[0].monthlyRidership).toBeGreaterThan(ridersPaid);
    expect(game.state.transitLines[0].ticketRevenue).toBe(0);

    // Kredi + kavşak + detaylı vergi ekle ve serialize -> fromJSON tam determinizm doğrula!
    expect(game.takeLoan('loan_infra').ok).toBe(true);
    expect(game.setIntersectionConfig(ax, ay + 6, { mode: 'roundabout', greenSec: 32 }).ok).toBe(true);
    expect(game.setZoneTax('com_low', 11).ok).toBe(true);

    const raw = game.serialize();
    const restored = ModernGame.fromJSON(raw);

    expect(restored.state.districts).toEqual(game.state.districts);
    expect(restored.state.grid.district).toEqual(game.state.grid.district);
    expect(restored.state.transitLines).toEqual(game.state.transitLines);
    expect(restored.state.intersections).toEqual(game.state.intersections);
    expect(restored.state.loans).toEqual(game.state.loans);
    expect(restored.state.zoneTaxes).toEqual(game.state.zoneTaxes);
    expect(restored.state.financeHistory).toEqual(game.state.financeHistory);

    game.stepMonths(4);
    restored.stepMonths(4);
    expect(restored.state.pop).toBe(game.state.pop);
    expect(restored.state.money).toBe(game.state.money);
    expect(restored.state.financeHistory).toEqual(game.state.financeHistory);
    expect(restored.state.loans).toEqual(game.state.loans);
    expect(restored.state.rngState).toBe(game.state.rngState);

    // Mahalle silinince grid.district karoları 0'a temizlenir
    expect(restored.deleteDistrict(did).ok).toBe(true);
    expect(restored.state.districts.length).toBe(0);
    expect(restored.state.grid.district[(ay + 3) * w + (ax - 5)]).toBe(0);
  });
});

describe('Tur 3 — Aşama D+E (Trafik Kalibrasyonu, 7 Uzmanlaşma, 10 Politika, 4 Yeni Bina)', () => {
  it('750+ nüfuslu normal kasabada flowPct >= 60 (70-88 bandı), 4/6 şerit, dönel/thru_priority ve otobüsle yükselir', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);
    // ~750-1.000 nüfus bandına kadar ilerlet
    while (game.state.pop < 750 && game.state.tick < 1200) {
      game.stepDays(15);
    }
    game.stepDays(30); // aylık trafik alan güncellemesi
    const popAtCheck = game.state.pop;
    expect(popAtCheck).toBeGreaterThanOrEqual(750);

    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    // Otobüs hattı ve 4 şeritli ana cadde ile normal kasaba akışı %70-%88 bandında (kesin >= 60)
    const flow2L = game.state.trafficStats.flowPct;
    expect(flow2L, `750+ nüfusta 2 şeritli flowPct (pop=${popAtCheck})`).toBeGreaterThanOrEqual(60);

    // Otobüs hattı kur -> flowPct yükselir
    const bus = game.createTransitLine('bus', [
      { x: ax - 10, y: ay + 6 },
      { x: ax, y: ay + 6 },
      { x: ax + 10, y: ay + 6 },
    ]);
    expect(bus.ok, bus.reason).toBe(true);

    // Ana yatay caddeleri 4 şeritli ağaçlı bulvara yükselt
    const up1 = game.upgradeRoadCells(lineCells(ax - 12, ay + 6, ax + 12, ay + 6), 'road_4l_tree');
    const up2 = game.upgradeRoadCells(lineCells(ax - 12, ay + 12, ax + 12, ay + 12), 'road_4l_tree');
    expect(up1.ok && up2.ok).toBe(true);

    const flowUpgraded = game.state.trafficStats.flowPct;
    expect(flowUpgraded, `flow2L=${flow2L} flowUpgraded=${flowUpgraded} pop=${popAtCheck}`).toBeGreaterThanOrEqual(70);
    expect(flowUpgraded, `flow2L=${flow2L} flowUpgraded=${flowUpgraded} pop=${popAtCheck}`).toBeLessThanOrEqual(88);
    expect(flowUpgraded, `flow2L=${flow2L} -> flowUpgraded=${flowUpgraded}`).toBeGreaterThan(flow2L);

    // Akıllı şerit önceliği (laneMode: 'thru_priority') ek kavşak akışı sağlar
    const jx = ax;
    const jy = ay + 6;
    const w = game.state.grid.w;
    expect(
      game.setIntersectionConfig(jx, jy, { mode: 'signal', greenSec: 30, laneMode: 'balanced' }).ok,
    ).toBe(true);
    const trafficBalanced = game.state.grid.traffic[jy * w + jx];
    expect(
      game.setIntersectionConfig(jx, jy, {
        mode: 'signal',
        greenSec: 30,
        laneMode: 'thru_priority',
      }).ok,
    ).toBe(true);
    const trafficThru = game.state.grid.traffic[jy * w + jx];
    expect(game.state.intersections[`${jx},${jy}`].laneMode).toBe('thru_priority');
    expect(trafficThru).toBeLessThanOrEqual(trafficBalanced);
  });

  it('2.000+ nüfus stres testi <600ms sürer ve yoğun 2 şerit merkezde trafik yükseltmeyle açılır', () => {
    const game = ModernGame.create('marmar_koyu', 9090, {
      unlockAll: true,
      unlimitedMoney: true,
    });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // Geniş yüksek yoğunluklu grid kur (2 şeritli caddelerle yoğun merkez)
    for (let dy = -12; dy <= 12; dy += 6) {
      game.placeRoadCells(lineCells(ax - 18, ay + dy, ax + 18, ay + dy), 'road_2l');
    }
    for (let dx = -18; dx <= 18; dx += 6) {
      game.placeRoadCells(lineCells(ax + dx, ay - 12, ax + dx, ay + 12), 'road_2l');
    }

    // Nükleer santral (240 MW, 0 kirlilik!) + Su + Arıtma + Hizmetler
    expect(game.placeBuilding('nuclear_plant', ax + 20, ay - 3).ok).toBe(true);
    expect(game.state.powerProdMW).toBeGreaterThanOrEqual(240);
    expect(game.placeBuilding('water_tower', ax + 20, ay + 2).ok).toBe(true);
    expect(game.placeBuilding('water_tower', ax + 21, ay + 2).ok).toBe(true);
    expect(game.placeBuilding('water_tower', ax + 22, ay + 2).ok).toBe(true);
    expect(game.placeBuilding('sewage_treatment', ax + 20, ay + 4).ok).toBe(true);
    game.placePowerLine(lineCells(ax + 19, ay - 2, ax + 18, ay - 2));
    for (let dy = -10; dy <= 10; dy += 5) {
      game.placePipeLine(lineCells(ax - 18, ay + dy, ax + 22, ay + dy));
    }
    game.placePipeLine(lineCells(ax + 20, ay - 2, ax + 20, ay + 10));

    expect(game.placeBuilding('hospital', ax - 21, ay - 4).ok).toBe(true);
    expect(game.placeBuilding('fire_station', ax - 21, ay - 1).ok).toBe(true);
    expect(game.placeBuilding('prison_complex', ax - 22, ay + 2).ok).toBe(true);
    expect(game.placeBuilding('science_museum', ax - 22, ay + 6).ok).toBe(true);
    expect(game.placeBuilding('botanical_park', ax - 21, ay + 10).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 20, ay + 8).ok).toBe(true);

    // Yüksek yoğunluklu konut, ticaret ve ofis boya
    game.paintZoneCells(rectCells(ax - 17, ay - 11, ax + 5, ay + 11), 'res_high');
    game.paintZoneCells(rectCells(ax + 7, ay - 11, ax + 17, ay - 1), 'com_high');
    game.paintZoneCells(rectCells(ax + 7, ay + 1, ax + 17, ay + 11), 'office');

    const t0 = performance.now();
    game.stepMonths(18);
    const elapsed = performance.now() - t0;

    expect(game.state.pop, '2.000+ stres testi nüfusu').toBeGreaterThanOrEqual(2000);
    expect(elapsed, `2.000+ nüfus simülasyon süresi (${elapsed.toFixed(1)}ms)`).toBeLessThan(600);

    // Yoğun merkezde 2 şeritli trafik sıkışıklığı oluşur; 6 şeritli arter + metro + dönel kavşak flowPct'yi yükseltir
    const congestedFlow = game.state.trafficStats.flowPct;
    expect(congestedFlow, `2.000+ yoğun 2 şerit merkez akışı (pop=${game.state.pop})`).toBeLessThanOrEqual(65);
    for (let dy = -12; dy <= 12; dy += 6) {
      game.upgradeRoadCells(lineCells(ax - 18, ay + dy, ax + 18, ay + dy), 'road_6l');
    }
    game.createTransitLine('metro', [
      { x: ax - 12, y: ay },
      { x: ax, y: ay },
      { x: ax + 12, y: ay },
    ]);
    game.setIntersectionConfig(ax, ay, { mode: 'roundabout', greenSec: 30, laneMode: 'thru_priority' });
    const improvedFlow = game.state.trafficStats.flowPct;
    expect(improvedFlow, `congested=${congestedFlow} -> improved=${improvedFlow}`).toBeGreaterThan(congestedFlow + 10);
  });

  it('7 mahalle uzmanlaşması, 2 yeni politika (toplam 10) ve 4 yeni Aşama D/E binası gerçek etkilerini uygular', () => {
    expect(SPECIALIZATION_LIST.length).toBe(7);
    expect(Object.keys(SPECIALIZATION_CATALOG).length).toBe(7);
    expect(POLICY_LIST.length).toBe(10);

    for (const id of ['nuclear_plant', 'prison_complex', 'botanical_park', 'science_museum']) {
      expect(BUILDING_CATALOG[id], `${id} katalogda olmalı`).toBeDefined();
      expect(BUILDING_CATALOG[id].spriteKey).toBe(`modern_${id}`);
    }
    expect(BUILDING_CATALOG.nuclear_plant.powerProdMW).toBe(240);
    expect(BUILDING_CATALOG.nuclear_plant.pollution).toBe(0);
    expect(BUILDING_CATALOG.prison_complex.crimeReductionPct).toBe(45);
    expect(BUILDING_CATALOG.botanical_park.landValueBonus).toBe(32);
    expect(BUILDING_CATALOG.science_museum.landValueBonus).toBe(40);

    const game = setupStarterCity('marmar_koyu', 202601, true);
    game.stepMonths(10);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w } = game.state.grid;

    // 3 ayrı mahalle kur: Konut (eco_res), Sanayi (agriculture), Ticaret (tourism)
    const dRes = game.createDistrict('Eko Yaka').districtId!;
    const dInd = game.createDistrict('Bereket Ovası').districtId!;
    const dCom = game.createDistrict('Sahil Turizm').districtId!;

    expect(game.paintDistrictCells(dRes, rectCells(ax - 12, ay, ax + 2, ay + 12)).ok).toBe(true);
    expect(game.paintDistrictCells(dInd, rectCells(ax + 3, ay + 6, ax + 12, ay + 12)).ok).toBe(true);
    expect(game.paintDistrictCells(dCom, rectCells(ax + 3, ay, ax + 12, ay + 5)).ok).toBe(true);

    // Eko-Konut: elektrik & su -%20, eco_house sprite'ı!
    const powerBefore = game.state.powerUseMW;
    const waterBefore = game.state.waterUseM3;
    expect(game.setDistrictSpecialization(dRes, 'eco_res').ok).toBe(true);
    expect(game.state.powerUseMW).toBeLessThan(powerBefore);
    expect(game.state.waterUseM3).toBeLessThan(waterBefore);
    const ecoHomes = game.state.buildings.filter(
      (b) => (b.zone === 'res_low' || b.zone === 'res_high') && b.specialization === 'eco_res',
    );
    expect(ecoHomes.length).toBeGreaterThan(0);
    expect(ecoHomes[0].spriteOverride).toBe('eco_house');

    // Tarım sanayii: kirlilik dramatik düşer ve farm_industry sprite'ı atanır
    const indTile = (ay + 9) * w + (ax + 7);
    const polBeforeAgri = game.state.grid.pollution[indTile];
    expect(game.setDistrictSpecialization(dInd, 'agriculture').ok).toBe(true);
    const polAfterAgri = game.state.grid.pollution[indTile];
    if (polBeforeAgri > 0) {
      expect(polAfterAgri).toBeLessThan(polBeforeAgri);
    }
    const farms = game.state.buildings.filter((b) => b.zone === 'ind' && b.specialization === 'agriculture');
    if (farms.length > 0) {
      expect(farms[0].spriteOverride).toBe('farm_industry');
    }

    // Ormancılık sprite eşlemesi
    expect(game.setDistrictSpecialization(dInd, 'forestry').ok).toBe(true);
    const mills = game.state.buildings.filter((b) => b.zone === 'ind' && b.specialization === 'forestry');
    if (mills.length > 0) {
      expect(mills[0].spriteOverride).toBe('forestry_mill');
    }

    // Turizm: tourism_hotel sprite'ı + gelir artışı
    expect(game.setDistrictSpecialization(dCom, 'tourism').ok).toBe(true);
    const hotels = game.state.buildings.filter(
      (b) => (b.zone === 'com_low' || b.zone === 'com_high') && b.specialization === 'tourism',
    );
    if (hotels.length > 0) {
      expect(hotels[0].spriteOverride).toBe('tourism_hotel');
    }

    // Yeni 2 politika: tech_homes (arazi değeri +8) ve night_economy (gürültü +8, ticaret geliri +%20)
    let resTile = (ay + 12) * w + (ax - 12);
    for (let y = ay; y <= ay + 12; y++) {
      for (let x = ax - 12; x <= ax + 2; x++) {
        const idx = y * w + x;
        if (game.state.grid.district[idx] === dRes && game.state.grid.landValue[idx] < 245) {
          resTile = idx;
          break;
        }
      }
    }
    const lvBeforeTech = game.state.grid.landValue[resTile];
    expect(lvBeforeTech).toBeLessThan(245);
    expect(game.toggleDistrictPolicy(dRes, 'tech_homes').ok).toBe(true);
    expect(game.state.grid.landValue[resTile]).toBeGreaterThan(lvBeforeTech);

    // night_economy: sessiz bir mahalle karosunda gürültüyü +8 artırır ve ticaret gelirini +%20 yükseltir
    expect(game.paintDistrictCells(dCom, [{ x: ax - 18, y: ay - 10 }]).ok).toBe(true);
    const quietComTile = (ay - 10) * w + (ax - 18);
    const noiBeforeNight = game.state.grid.noise[quietComTile];
    expect(noiBeforeNight).toBeLessThan(90);
    expect(game.toggleDistrictPolicy(dCom, 'night_economy').ok).toBe(true);
    expect(game.state.grid.noise[quietComTile]).toBe(Math.min(100, noiBeforeNight + 8));

    // Ticaret geliri karşılaştırması: tourism + night_economy ile aylık gelir artar
    game.stepMonths(1);
    const incomeWithNight = game.state.lastMonthlyIncome;
    expect(incomeWithNight).toBeGreaterThan(0);

    // Eski kayıt uyumluluğu: specialization/weather/activeDisaster eksik JSON'u sorunsuz yüklenir
    const legacyPayload = JSON.parse(game.serialize());
    delete legacyPayload.weather;
    delete legacyPayload.activeDisaster;
    for (const d of legacyPayload.districts) {
      delete d.specialization;
    }
    const legacyRestored = ModernGame.fromJSON(JSON.stringify(legacyPayload));
    expect(legacyRestored.state.districts[0].specialization).toBe('none');
    expect(legacyRestored.state.weather.condition).toBe('sunny');
    expect(legacyRestored.state.activeDisaster).toBeNull();
  });
});

describe('Tur 3 — Terraform, Özel Harita, Hava/Mevsim, Afetler ve Geri Alma (Undo)', () => {
  it('terraformCells bina/yola zarar vermeden yükseltir/alçaltır/ağaç diker ve özel harita kaydedilip yüklenir', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });

    try {
      const game = ModernGame.create('marmar_koyu', 313, { startMoney: 80_000 });
      const { x: ax, y: ay } = game.state.externals.starterAnchor;
      const { w, height, terrain } = game.state.grid;

      // Yol karosuna terraform uygulanamaz (zarar vermez)
      const roadIdx = ay * w + ax;
      const roadHBefore = height[roadIdx];
      const onRoad = game.terraformCells('raise', [{ x: ax, y: ay }]);
      expect(onRoad.ok).toBe(false);
      expect(height[roadIdx]).toBe(roadHBefore);

      // Boş arazi karosunu yükselt -> alçalt -> düzle -> ağaç dik -> kes
      const tx = ax - 10;
      const ty = ay + 8;
      const tidx = ty * w + tx;
      const h0 = height[tidx];
      const moneyBefore = game.state.money;
      const rUp = game.terraformCells('raise', [{ x: tx, y: ty }]);
      expect(rUp.ok).toBe(true);
      expect(rUp.cost).toBeGreaterThanOrEqual(15);
      expect(rUp.cost).toBeLessThanOrEqual(30);
      expect(height[tidx]).toBeGreaterThan(h0);
      expect(game.state.money).toBe(moneyBefore - rUp.cost);

      expect(game.terraformCells('lower', [{ x: tx, y: ty }]).ok).toBe(true);
      expect(height[tidx]).toBe(h0);

      // Ağaç dik ve temizle
      terrain[tidx] = TERRAIN_GRASS;
      expect(game.terraformCells('trees', [{ x: tx, y: ty }]).ok).toBe(true);
      expect(terrain[tidx]).toBe(TERRAIN_FOREST);
      expect(game.terraformCells('clear_trees', [{ x: tx, y: ty }]).ok).toBe(true);
      expect(terrain[tidx]).toBe(TERRAIN_GRASS);

      // Ağaç dikilmiş bir özel haritayı kentora_custom_maps_v1 anahtarına kaydet ve ModernGame.create ile yükle
      expect(game.terraformCells('trees', rectCells(ax - 12, ay + 8, ax - 10, ay + 10)).ok).toBe(true);
      const saved = saveCustomMap(game.exportCustomMap('Ege Rüyası', 'ege_ruyasi_1'));
      expect(store.has(MODERN_CUSTOM_MAPS_KEY)).toBe(true);
      const list = loadCustomMaps();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe(saved.id);
      expect(list[0].name).toBe('Ege Rüyası');

      const loadedGame = ModernGame.create('marmar_koyu', 404, { customMapId: saved.id });
      expect(loadedGame.state.cityName).toBe('Ege Rüyası');
      expect(loadedGame.state.customMapId).toBe(saved.id);
      expect(loadedGame.state.grid.terrain[(ay + 9) * w + (ax - 11)]).toBe(TERRAIN_FOREST);

      expect(deleteCustomMap(saved.id)).toBe(true);
      expect(loadCustomMaps().length).toBe(0);
    } finally {
      if (prevDesc) {
        Object.defineProperty(globalThis, 'localStorage', prevDesc);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it('hava durumu, mevsim geçişi, rüzgâr/ısınma etkileri ve afet + itfaiye/sağlık toparlanması çalışır', () => {
    const game = setupStarterCity('marmar_koyu', 515, true);
    game.stepMonths(3); // Nisan -> spring
    expect(game.state.weather.season).toBe('spring');

    // Yağmurda rüzgâr türbini +%25 üretim
    expect(game.setWeatherCondition('sunny').ok).toBe(true);
    const mwSunny = game.state.powerProdMW;
    const useSunny = game.state.powerUseMW;

    expect(game.setWeatherCondition('rain').ok).toBe(true);
    expect(game.state.weather.condition).toBe('rain');
    expect(game.state.weather.locked).toBe(true);
    expect(game.state.weather.windBonusPct).toBe(25);
    expect(game.state.powerProdMW).toBeGreaterThan(mwSunny);

    // Karda ısınma elektrik talebi +%15
    expect(game.setWeatherCondition('snow').ok).toBe(true);
    expect(game.state.weather.heatingLoadPct).toBe(15);
    expect(game.state.powerUseMW).toBeGreaterThan(useSunny);

    // Otomatik moda dön
    expect(game.setWeatherCondition('auto').ok).toBe(true);
    expect(game.state.weather.locked).toBe(false);

    // Afet tetikle -> activeDisaster + Kent Nabzı + hızlı toparlanma
    const waterBeforeHeat = game.state.waterUseM3;
    const dis = game.triggerDisaster('heatwave');
    expect(dis.ok).toBe(true);
    expect(game.state.activeDisaster?.kind).toBe('heatwave');
    expect(game.state.waterUseM3).toBeGreaterThan(waterBeforeHeat);
    expect(game.state.citizenFeed.some((p) => p.text.includes('Sıcak Hava Dalgası'))).toBe(true);

    // İtfaiye/sağlık kapsamasıyla 12 günden hızlı toparlanıp biter
    game.stepDays(12);
    expect(game.state.activeDisaster).toBeNull();

    // Serialize/fromJSON determinizmi aktif afet + hava durumuyla korunur
    expect(game.setWeatherCondition('rain').ok).toBe(true);
    expect(game.triggerDisaster('quake').ok).toBe(true);
    const raw = game.serialize();
    const restored = ModernGame.fromJSON(raw);
    expect(restored.state.weather).toEqual(game.state.weather);
    expect(restored.state.activeDisaster).toEqual(game.state.activeDisaster);
    game.stepDays(20);
    restored.stepDays(20);
    expect(restored.state.weather).toEqual(game.state.weather);
    expect(restored.state.activeDisaster).toEqual(game.state.activeDisaster);
    expect(restored.state.rngState).toBe(game.state.rngState);
    expect(restored.state.pop).toBe(game.state.pop);
  });

  it('undoLastAction yol, imar, boru, elektrik hattı ve terraform işlemlerini geri alıp maliyeti iade eder', () => {
    const game = ModernGame.create('marmar_koyu', 717, { startMoney: 70_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, road, zone, pipe, powerLine, terrain } = game.state.grid;

    expect(game.canUndo()).toBe(false);
    expect(game.undoLastAction().ok).toBe(false);

    // 1. Yol çiz -> geri al
    const m0 = game.state.money;
    const r = game.placeRoadCells(lineCells(ax - 8, ay + 6, ax + 2, ay + 6), 'road_2l');
    expect(r.ok).toBe(true);
    expect(game.canUndo()).toBe(true);
    expect(game.state.money).toBe(m0 - r.cost);
    expect(road[(ay + 6) * w + (ax - 4)]).toBe(ROAD_TYPE_TO_CODE.road_2l);

    const u1 = game.undoLastAction();
    expect(u1.ok).toBe(true);
    expect(game.state.money).toBe(m0);
    expect(road[(ay + 6) * w + (ax - 4)]).toBe(0);
    expect(game.canUndo()).toBe(false);

    // 2. Zincirli 4 işlem (imar, boru, elektrik hattı, ağaç dikme) -> sırayla geri al
    const mStart = game.state.money;
    const zRes = game.paintZoneCells(rectCells(ax - 6, ay + 1, ax - 3, ay + 3), 'res_low');
    const pRes = game.placePipeLine(lineCells(ax - 6, ay + 5, ax + 2, ay + 5));
    const eRes = game.placePowerLine(lineCells(ax - 10, ay + 9, ax - 2, ay + 9));
    const tRes = game.terraformCells('trees', [{ x: ax - 10, y: ay + 6 }]);
    expect(zRes.ok && pRes.ok && eRes.ok && tRes.ok).toBe(true);
    expect(game.getUndoDepth()).toBe(4);

    // Undo terraform
    expect(game.undoLastAction().ok).toBe(true);
    expect(terrain[(ay + 6) * w + (ax - 10)]).not.toBe(TERRAIN_FOREST);

    // Undo power line (direk binaları da temizlenir!)
    expect(game.undoLastAction().ok).toBe(true);
    expect(powerLine[(ay + 9) * w + (ax - 6)]).toBe(0);
    expect(game.state.buildings.filter((b) => b.defId === 'power_pylon').length).toBe(0);

    // Undo pipe line
    expect(game.undoLastAction().ok).toBe(true);
    expect(pipe[(ay + 5) * w + (ax - 2)]).toBe(0);

    // Undo zone
    expect(game.undoLastAction().ok).toBe(true);
    expect(zone[(ay + 2) * w + (ax - 4)]).toBe(0);
    expect(game.state.money).toBe(mStart);
    expect(game.canUndo()).toBe(false);
  });
});

describe('Tur 4A — Akıllı Dinamik A* Yol Bulma, Altyapı Açığı Kent Nabzı ve Hızlı Yoğunluk Dönüşümü', () => {
  it('findSmartRoadPath tıkalı 2 şeritli yol yerine paralel 4 şeritli akıcı bulvarı seçer ve tek yön kuralına uyar', () => {
    const game = ModernGame.create('marmar_koyu', 4101, {
      unlockAll: true,
      unlimitedMoney: true,
    });
    const { grid, intersections } = game.state;
    const { w } = grid;
    const bx = 50;
    const by = 80;

    // İki paralel yatay koridor:
    // Üst koridor (by): 2 şeritli cadde — yoğun tıkalı (%85 trafik = 217/255)
    // Alt koridor (by + 4): 4 şeritli ağaçlı bulvar — akıcı (%8 trafik = 20/255)
    // İki dikey bağlantı: bx ve bx + 16
    expect(game.placeRoadCells(lineCells(bx, by, bx + 16, by), 'road_2l').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(bx, by + 4, bx + 16, by + 4), 'road_4l_tree').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(bx, by, bx, by + 4), 'road_2l').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(bx + 16, by, bx + 16, by + 4), 'road_2l').ok).toBe(true);

    // Üst 2 şeritli caddeyi yoğun tıkalı, alt 4 şeritli bulvarı akıcı işaretle
    for (let x = bx + 1; x <= bx + 15; x++) {
      grid.traffic[by * w + x] = 220;
      grid.traffic[(by + 4) * w + x] = 18;
    }

    const smartPath = findSmartRoadPath(
      grid,
      intersections,
      { x: bx, y: by },
      { x: bx + 16, y: by },
    );
    expect(smartPath).not.toBeNull();
    expect(smartPath![0]).toEqual({ x: bx, y: by });
    expect(smartPath![smartPath!.length - 1]).toEqual({ x: bx + 16, y: by });
    // Rota tıkalı üst caddeden kaçınıp paralel 4 şeritli bulvardan (y = by + 4) geçmeli!
    const usedBoulevard = smartPath!.some((n) => n.y === by + 4 && n.x > bx && n.x < bx + 16);
    const avoidedJam = !smartPath!.some((n) => n.y === by && n.x >= bx + 2 && n.x <= bx + 14);
    expect(usedBoulevard).toBe(true);
    expect(avoidedJam).toBe(true);

    // Her adım kesinlikle 4-komşu ortogonal yol karosu olmalı
    for (let i = 1; i < smartPath!.length; i++) {
      const prev = smartPath![i - 1];
      const cur = smartPath![i];
      expect(Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y)).toBe(1);
      expect(grid.road[cur.y * w + cur.x]).toBeGreaterThan(0);
    }

    // Tek yön testi: doğuya (0:E) giden tek yönlü koridor -> doğuya gider ama batıya gidemez!
    const oy = by + 10;
    expect(game.placeRoadCells(lineCells(bx, oy, bx + 10, oy), 'road_2l_oneway').ok).toBe(true);
    const forward = findSmartRoadPath(
      grid,
      intersections,
      { x: bx, y: oy },
      { x: bx + 10, y: oy },
    );
    expect(forward).not.toBeNull();
    expect(forward!.length).toBe(11);

    const reverseBlocked = findSmartRoadPath(
      grid,
      intersections,
      { x: bx + 10, y: oy },
      { x: bx, y: oy },
    );
    expect(reverseBlocked).toBeNull();

    // Paralel batıya dönüş caddesi ekleyince ters yolculuk bu dönüş şeridinden dolaşır!
    expect(game.placeRoadCells(lineCells(bx + 10, oy + 2, bx, oy + 2), 'road_2l_oneway').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(bx, oy + 1, bx, oy + 1), 'road_2l').ok).toBe(true);
    expect(game.placeRoadCells(lineCells(bx + 10, oy + 1, bx + 10, oy + 1), 'road_2l').ok).toBe(true);
    const reverseDetour = findSmartRoadPath(
      grid,
      intersections,
      { x: bx + 10, y: oy },
      { x: bx, y: oy },
    );
    expect(reverseDetour).not.toBeNull();
    expect(reverseDetour!.some((n) => n.y === oy + 2)).toBe(true);
    expect(reverseDetour!.some((n) => n.y === oy && n.x > bx && n.x < bx + 10)).toBe(false);
  });

  it('sampleCityTrips büyümüş şehirde deterministik ve geçerli gerçek başlangıç→hedef yolları döndürür', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);
    game.stepMonths(10);

    const trips1 = sampleCityTrips(game.state, 12);
    const trips2 = sampleCityTrips(game.state, 12);

    expect(trips1.length).toBeGreaterThanOrEqual(6);
    expect(trips1).toEqual(trips2); // %100 deterministik

    const { w, road } = game.state.grid;
    for (const trip of trips1) {
      expect(trip.path.length).toBeGreaterThanOrEqual(2);
      expect(trip.originLabel.length).toBeGreaterThan(0);
      expect(trip.destLabel.length).toBeGreaterThan(0);
      expect(trip.path[0]).toEqual(trip.start);
      expect(trip.path[trip.path.length - 1]).toEqual(trip.goal);
      for (let i = 0; i < trip.path.length; i++) {
        const n = trip.path[i];
        expect(road[n.y * w + n.x]).toBeGreaterThan(0);
        if (i > 0) {
          const prev = trip.path[i - 1];
          expect(Math.abs(n.x - prev.x) + Math.abs(n.y - prev.y)).toBe(1);
        }
      }
    }
  });

  it('elektrik, su ve kanalizasyon açığı oluşunca Kent Nabzı’na net aksiyon önerisi (30 gün soğuma ile) düşer', () => {
    const game = ModernGame.create('marmar_koyu', 4202, { startMoney: 200_000 });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w } = game.state.grid;

    // Düşük rüzgârlı tek türbin (~4 MW) ve elektrik tüketen 4 klinik (6 MW > 4 MW)
    game.state.grid.wind[(ay + 2) * w + (ax - 10)] = 25;
    expect(game.placeBuilding('wind_turbine', ax - 10, ay + 2).ok).toBe(true);
    expect(game.placeRoadCells(lineCells(ax - 9, ay + 5, ax + 14, ay + 5), 'road_2l').ok).toBe(true);
    expect(game.placePowerLine(lineCells(ax - 9, ay + 2, ax + 12, ay + 2)).ok).toBe(true);

    expect(game.placeBuilding('clinic', ax - 8, ay + 3).ok).toBe(true);
    expect(game.placeBuilding('clinic', ax - 2, ay + 3).ok).toBe(true);
    expect(game.placeBuilding('clinic', ax + 4, ay + 3).ok).toBe(true);
    expect(game.placeBuilding('clinic', ax + 10, ay + 3).ok).toBe(true);

    expect(game.state.powerUseMW).toBeGreaterThan(game.state.powerProdMW);
    expect(game.state.utilityDeficits?.power).toBe(true);
    expect(game.state.utilityDeficits?.water).toBe(true);
    expect(game.state.utilityDeficits?.sewage).toBe(true);

    const powerPosts = game.state.citizenFeed.filter((p) => p.text.includes('⚡ Elektrik açığı'));
    expect(powerPosts.length).toBe(1);
    expect(powerPosts[0].text).toContain('Yeni bir santral veya rüzgâr türbini ekleyin');
    expect(game.state.citizenFeed.some((p) => p.text.includes('💧 Su açığı'))).toBe(true);
    expect(game.state.citizenFeed.some((p) => p.text.includes('🚰 Kanalizasyon açığı'))).toBe(true);

    // 20 gün boyunca spam yapmamalı (30 gün soğuma süresi!)
    game.stepDays(20);
    const powerPostsAfter20 = game.state.citizenFeed.filter((p) =>
      p.text.includes('⚡ Elektrik açığı'),
    );
    expect(powerPostsAfter20.length).toBe(1);

    // 15 gün daha (toplam 35 gün >= 30 gün) açık devam ediyorsa tekrar uyarmalı
    game.stepDays(15);
    const powerPostsAfter35 = game.state.citizenFeed.filter((p) =>
      p.text.includes('⚡ Elektrik açığı'),
    );
    expect(powerPostsAfter35.length).toBe(2);
  });

  it('mevcut res_low binası üzerine res_high boyanınca 45 gün içinde yüksek yoğunluk binasına dönüşür', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);
    // Yüksek yoğunluk imarı açılsın diye sandbox veya yeterli nüfusa ulaş
    game.state.options.unlockAll = true;
    game.stepMonths(4);

    const lowResBefore = game.state.buildings.filter(
      (b) => b.zone === 'res_low' && b.construction >= 1 && b.powered && b.watered && b.sewaged,
    );
    expect(lowResBefore.length).toBeGreaterThan(0);

    const targetB = lowResBefore[0];
    const targetId = targetB.id;
    const footprintCells: Array<{ x: number; y: number }> = [];
    for (let dy = 0; dy < targetB.h; dy++) {
      for (let dx = 0; dx < targetB.w; dx++) {
        footprintCells.push({ x: targetB.x + dx, y: targetB.y + dy });
      }
    }

    // Mevcut res_low binasının üstüne res_high boya -> hızlı dönüşüm kuyruğuna alınır
    const paintRes = game.paintZoneCells(footprintCells, 'res_high');
    expect(paintRes.ok, paintRes.reason).toBe(true);
    expect(targetB.redevelopTargetZone).toBe('res_high');
    expect(targetB.redevelopDaysLeft).toBeGreaterThanOrEqual(10);
    expect(targetB.redevelopDaysLeft).toBeLessThanOrEqual(22);

    // 45 oyun günü içinde yüksek yoğunluk apartmana dönüşmüş ve inşaatı tamamlanmış olmalı!
    game.stepDays(45);
    const transformed = game.state.buildings.find((b) => b.id === targetId);
    expect(transformed).toBeDefined();
    expect(transformed!.zone).toBe('res_high');
    expect(transformed!.defId.startsWith('res_high_')).toBe(true);
    expect(transformed!.construction).toBe(1);
    expect(transformed!.redevelopTargetZone).toBeUndefined();
    expect(transformed!.maxOccupants).toBeGreaterThanOrEqual(30);
  });
});

describe('Tur 5A — Viyadük/Tünel, Krematoryum & Üniversite Mezuniyeti, Çok-Modlu Aktarma, 5×5 / 10 Kilometre Taşı ve 10.000+ Stres', () => {
  it('Viyadük (elev=1) ve Tünel (elev=2) maliyet, gürültü, geri alma (undo) ve kayıt/yükle (eski 144×144 dahil) doğru çalışır', () => {
    const game = ModernGame.create('marmar_koyu', 5101, {
      startMoney: 120_000,
      unlockAll: true,
    });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, roadElev, noise } = game.state.grid;

    // Karşılaştırma için 3 paralel 6 şeritli arter: zemin (elev=0), viyadük (elev=1), tünel (elev=2)
    const groundCells = lineCells(ax - 8, ay + 4, ax - 1, ay + 4); // 8 karo
    const viaductCells = lineCells(ax - 8, ay + 8, ax - 1, ay + 8); // 8 karo
    const tunnelCells = lineCells(ax - 8, ay + 12, ax - 1, ay + 12); // 8 karo

    const rGround = game.placeRoadCells(groundCells, 'road_6l', undefined, 0);
    expect(rGround.ok, rGround.reason).toBe(true);
    expect(rGround.cost).toBe(8 * ROAD_CATALOG.road_6l.cost);

    // Viyadük: karo başına +₵50 ek maliyet, gürültü %15 azalır
    const moneyBeforeViaduct = game.state.money;
    const rViaduct = game.placeRoadCells(viaductCells, 'road_6l', undefined, 1);
    expect(rViaduct.ok, rViaduct.reason).toBe(true);
    expect(rViaduct.cost).toBe(8 * (ROAD_CATALOG.road_6l.cost + 50));
    expect(game.state.money).toBe(moneyBeforeViaduct - rViaduct.cost);

    const gIdx = (ay + 4) * w + (ax - 4);
    const vIdx = (ay + 8) * w + (ax - 4);
    expect(roadElev[gIdx]).toBe(0);
    expect(roadElev[vIdx]).toBe(1);
    expect(noise[gIdx]).toBe(ROAD_CATALOG.road_6l.noise);
    expect(noise[vIdx]).toBe(Math.round(ROAD_CATALOG.road_6l.noise * 0.85));
    expect(noise[vIdx]).toBeLessThan(noise[gIdx]);

    // Tünel: karo başına +₵70 ek maliyet, su/kaya altından geçer, yüzey gürültüsü 0
    const waterTunnelCells = lineCells(ax - 4, ay + 20, ax + 3, ay + 20); // 8 karo (körfez suyu altı!)
    expect(game.state.grid.terrain[(ay + 20) * w + ax]).toBe(TERRAIN_WATER);
    const rTunnel = game.placeRoadCells(waterTunnelCells, 'road_6l', undefined, 2);
    expect(rTunnel.ok, rTunnel.reason).toBe(true);
    expect(rTunnel.cost).toBe(8 * (ROAD_CATALOG.road_6l.cost + 70));
    const tIdx = (ay + 20) * w + ax;
    expect(roadElev[tIdx]).toBe(2);
    expect(noise[tIdx]).toBe(0);

    // Tüneli geri al (undoLastAction roadElev değerini ve bütçeyi geri yüklemeli!)
    const moneyBeforeUndo = game.state.money;
    const undoRes = game.undoLastAction();
    expect(undoRes.ok).toBe(true);
    expect(game.state.grid.road[tIdx]).toBe(0);
    expect(game.state.grid.roadElev[tIdx]).toBe(0);
    expect(game.state.money).toBe(moneyBeforeUndo + rTunnel.cost);

    // Tekrar kara tüneli inşa et ve serialize -> fromJSON doğrulaması yap
    expect(game.placeRoadCells(tunnelCells, 'road_6l', undefined, 2).ok).toBe(true);
    const tLandIdx = (ay + 12) * w + (ax - 4);
    expect(game.state.grid.roadElev[tLandIdx]).toBe(2);
    expect(game.state.grid.noise[tLandIdx]).toBe(0);

    const serialized = game.serialize();
    const restored = ModernGame.fromJSON(serialized);
    expect(restored.state.grid.roadElev[vIdx]).toBe(1);
    expect(restored.state.grid.roadElev[tLandIdx]).toBe(2);
    expect(restored.state.grid.noise[tLandIdx]).toBe(0);

    // Eski kayıt uyumluluğu: roadElev ve transitTransfers eksik kayıt + eski 144×144 boyutu sorunsuz yüklenir
    const legacyObj = JSON.parse(serialized);
    delete legacyObj.grid.roadElev;
    delete legacyObj.transitTransfers;
    const legacyRestored = ModernGame.fromJSON(JSON.stringify(legacyObj));
    expect(legacyRestored.state.grid.roadElev.length).toBe(legacyRestored.state.grid.w * legacyRestored.state.grid.h);
    expect(legacyRestored.state.grid.roadElev[vIdx]).toBe(0);
    expect(legacyRestored.state.transitTransfers).toEqual({ totalRiders: 0, hubCells: [] });

    // Gerçek 144×144 (4×4, tileSize=36) eski kayıt yüklemesi ve simülasyon adımı sorunsuz çalışır
    const oldGridObj = JSON.parse(serialized);
    const oldLen = 144 * 144;
    const zero144 = Buffer.alloc(oldLen).toString('base64');
    const negOcc144 = Buffer.alloc(oldLen * 4, 0xff).toString('base64');
    const open4x4 = Buffer.from([0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0]).toString('base64');
    oldGridObj.grid = {
      w: 144,
      h: 144,
      tileCols: 4,
      tileRows: 4,
      tileSize: 36,
      unlockedTiles: open4x4,
      terrain: zero144,
      height: zero144,
      wind: zero144,
      oil: zero144,
      ore: zero144,
      fertile: zero144,
      road: zero144,
      roadDir: zero144,
      zone: zero144,
      powerLine: zero144,
      pipe: zero144,
      powered: zero144,
      watered: zero144,
      sewaged: zero144,
      traffic: zero144,
      pollution: zero144,
      noise: zero144,
      landValue: zero144,
      healthCov: zero144,
      fireCov: zero144,
      policeCov: zero144,
      eduCov: zero144,
      occ: negOcc144,
    };
    oldGridObj.buildings = [];
    oldGridObj.curves = [];
    delete oldGridObj.transitTransfers;
    const old144Game = ModernGame.fromJSON(JSON.stringify(oldGridObj));
    expect(old144Game.state.grid.w).toBe(144);
    expect(old144Game.state.grid.h).toBe(144);
    expect(old144Game.state.grid.tileCols).toBe(4);
    expect(old144Game.state.grid.roadElev.length).toBe(oldLen);
    expect(old144Game.state.unlockedTiles.length).toBe(16);
    old144Game.stepDays(5);
    expect(old144Game.state.tick).toBe(game.state.tick + 5);
  });

  it('Modern Krematoryum (4× mezarlık kapasitesi) ve gerçek üniversite mezuniyeti ofis/yüksek ticaret verimini artırır', () => {
    const crem = BUILDING_CATALOG.crematorium;
    const cem = BUILDING_CATALOG.cemetery;
    expect(crem).toBeDefined();
    expect(crem.category).toBe('health');
    expect(crem.w).toBe(2);
    expect(crem.h).toBe(2);
    expect(crem.cost).toBe(12_000);
    expect(crem.upkeep).toBe(320);
    expect(crem.pollution).toBe(4);
    expect(crem.healthCap).toBe((cem.healthCap ?? 0) * 4);

    // İki özdeş ofis + yüksek ticaret şehri kur: birinde İlkokul+Lise+Üniversite+Kütüphane, diğerinde sadece İlkokul
    const buildEduCity = (withHigherEd: boolean): ModernGame => {
      const g = ModernGame.create('marmar_koyu', 5202, {
        unlockAll: true,
        unlimitedMoney: true,
      });
      const { x: ax, y: ay } = g.state.externals.starterAnchor;
      for (let dy = 0; dy <= 12; dy += 6) {
        g.placeRoadCells(lineCells(ax - 12, ay + dy, ax + 12, ay + dy), 'road_4l_tree');
      }
      g.placeRoadCells(lineCells(ax - 12, ay, ax - 12, ay + 12), 'road_4l_tree');
      g.placeRoadCells(lineCells(ax, ay, ax, ay + 12), 'road_4l_tree');
      g.placeRoadCells(lineCells(ax + 12, ay, ax + 12, ay + 12), 'road_4l_tree');
      g.placeRoadCells(lineCells(ax + 12, ay, ax + 18, ay), 'road_2l');

      expect(g.placeBuilding('nuclear_plant', ax + 14, ay - 3).ok).toBe(true);
      expect(g.placeBuilding('water_tower', ax + 14, ay + 1).ok).toBe(true);
      expect(g.placeBuilding('water_tower', ax + 15, ay + 1).ok).toBe(true);
      expect(g.placeBuilding('water_tower', ax + 16, ay + 1).ok).toBe(true);
      expect(g.placeBuilding('water_tower', ax + 17, ay + 1).ok).toBe(true);
      expect(g.placeBuilding('sewage_treatment', ax + 14, ay + 4).ok).toBe(true);
      g.placePipeLine(lineCells(ax - 13, ay - 1, ax + 17, ay - 1));
      g.placePipeLine(lineCells(ax - 12, ay + 3, ax + 17, ay + 3));
      g.placePipeLine(lineCells(ax - 12, ay + 9, ax + 17, ay + 9));
      g.placePipeLine(lineCells(ax + 14, ay - 1, ax + 14, ay + 10));

      expect(g.placeBuilding('crematorium', ax - 10, ay - 3).ok).toBe(true);
      expect(g.placeBuilding('fire_station', ax - 7, ay - 3).ok).toBe(true);
      expect(g.placeBuilding('police_station', ax - 4, ay - 3).ok).toBe(true);
      expect(g.placeBuilding('garbage_depot', ax + 14, ay + 8).ok).toBe(true);
      expect(g.placeBuilding('elementary_school', ax + 3, ay - 3).ok).toBe(true);

      if (withHigherEd) {
        expect(g.placeBuilding('high_school', ax + 7, ay - 3).ok).toBe(true);
        expect(g.placeBuilding('university', ax + 10, ay - 4).ok).toBe(true);
        expect(g.placeBuilding('library', ax - 13, ay - 3).ok).toBe(true);
      }

      g.paintZoneCells(rectCells(ax - 11, ay + 1, ax - 1, ay + 11), 'res_high');
      g.paintZoneCells(rectCells(ax + 1, ay + 1, ax + 11, ay + 5), 'office');
      g.paintZoneCells(rectCells(ax + 1, ay + 7, ax + 11, ay + 11), 'com_high');
      return g;
    };

    const cityNoUni = buildEduCity(false);
    const cityWithUni = buildEduCity(true);

    // Krematoryum yerleştirilmiş ve sağlık kapsamı oluşturmuş olmalı
    const cremB = cityWithUni.state.buildings.find((b) => b.defId === 'crematorium');
    expect(cremB).toBeDefined();
    expect(cremB!.spriteOverride).toBe('library');
    expect(cityWithUni.state.grid.healthCov[(cremB!.y + 3) * cityWithUni.state.grid.w + cremB!.x]).toBeGreaterThan(0);

    // Başlangıçta üniversite mezuniyeti 0%
    expect(cityWithUni.state.educationStats.universityPct).toBe(0);

    // 10 ay simüle et -> İlkokul -> Lise -> Üniversite (+Kütüphane) gerçek mezuniyet artışı!
    cityNoUni.stepMonths(10);
    cityWithUni.stepMonths(10);

    const esUni = cityWithUni.state.educationStats;
    expect(esUni.uneducatedPct + esUni.primaryPct + esUni.highSchoolPct + esUni.universityPct).toBe(100);
    expect(esUni.universityPct, 'Üniversite kurulu şehirde universityPct').toBeGreaterThanOrEqual(25);
    expect(cityNoUni.state.educationStats.universityPct).toBe(0);

    // Üniversiteli şehirde ofis + yüksek ticaret vergi verimi ve gelişimi ölçülebilir biçimde daha yüksek
    expect(cityWithUni.state.lastMonthlyIncome).toBeGreaterThan(cityNoUni.state.lastMonthlyIncome);
  });

  it('Çok-modlu aktarma (Otobüs + Metro yakın duraklar) hubCells, +%35 yolcu/gelir ve ek -%12 trafik azalması üretir', () => {
    const game = setupStarterCity('marmar_koyu', 202601, true);
    game.stepMonths(14);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, traffic } = game.state.grid;

    // 1. Önce sadece Otobüs hattı kur -> henüz tek mod, aktarma merkezi yok
    const busRes = game.createTransitLine('bus', [
      { x: ax - 10, y: ay + 6 },
      { x: ax, y: ay + 6 },
      { x: ax + 10, y: ay + 6 },
    ]);
    expect(busRes.ok, busRes.reason).toBe(true);
    expect(game.state.transitTransfers.hubCells.length).toBe(0);
    expect(game.state.transitTransfers.totalRiders).toBe(0);

    const busRidersSolo = game.state.transitLines[0].monthlyRidership;
    const busRevSolo = game.state.transitLines[0].ticketRevenue;
    const hubTrafficBefore = traffic[(ay + 6) * w + ax];
    expect(busRidersSolo).toBeGreaterThan(0);
    expect(busRevSolo).toBeGreaterThan(0);

    // 2. Otobüs duraklarına ≤4 karo mesafede Metro hattı kur -> Çok-Modlu Aktarma Merkezi oluşur!
    const metroRes = game.createTransitLine('metro', [
      { x: ax - 9, y: ay + 6 },
      { x: ax + 1, y: ay + 6 },
      { x: ax + 9, y: ay + 6 },
    ]);
    expect(metroRes.ok, metroRes.reason).toBe(true);

    expect(game.state.transitTransfers.hubCells.length).toBeGreaterThan(0);
    expect(game.state.transitTransfers.totalRiders).toBeGreaterThan(0);
    expect(game.state.transitTransfers.hubCells[0].modes).toBeGreaterThanOrEqual(2);

    // Otobüs hattında +%35 yolcu & bilet geliri bonusu
    const busRidersWithHub = game.state.transitLines[0].monthlyRidership;
    const busRevWithHub = game.state.transitLines[0].ticketRevenue;
    expect(busRidersWithHub).toBeGreaterThanOrEqual(Math.round(busRidersSolo * 1.34));
    expect(busRevWithHub).toBeGreaterThanOrEqual(Math.round(busRevSolo * 1.34));

    // Aktarma merkezi çevresinde trafik ek olarak azalır
    const hubTrafficAfter = traffic[(ay + 6) * w + ax];
    expect(hubTrafficAfter).toBeLessThan(hubTrafficBefore);

    // Serialize -> fromJSON aktarma bilgisini korur
    const restored = ModernGame.fromJSON(game.serialize());
    expect(restored.state.transitTransfers).toEqual(game.state.transitTransfers);
  });

  it('5×5 (25 kare, 150×150) ve 10 Kilometre Taşı (100 → 50.000) eşikleri tam doğrulanır', () => {
    expect(MODERN_MILESTONES.length).toBe(10);
    expect(MODERN_MILESTONES.map((m) => m.pop)).toEqual([
      100, 350, 900, 2_000, 4_500, 9_000, 16_000, 26_000, 38_000, 50_000,
    ]);

    const game = ModernGame.create('marmar_koyu', 5404);
    expect(game.state.grid.w).toBe(150);
    expect(game.state.grid.h).toBe(150);
    expect(game.state.grid.tileCols).toBe(5);
    expect(game.state.grid.tileRows).toBe(5);
    expect(game.state.grid.tileSize).toBe(30);
    expect(game.state.unlockedTiles.length).toBe(25);
    expect(game.state.unlockedTiles.filter(Boolean).length).toBe(4);

    // 10. kilometre taşına (50.000 nüfus) ulaşılınca kalan tüm 25 kare otomatik açılır
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    expect(game.placeBuilding('coal_plant', ax + 14, ay - 3).ok).toBe(true);
    const bigB = game.state.buildings[0];
    bigB.occupants = 50_000;
    bigB.maxOccupants = 50_000;
    game.stepDay();
    expect(game.state.milestoneIdx).toBe(9);
    expect(game.state.unlockedTiles.length).toBe(25);
    expect(game.state.unlockedTiles.every(Boolean)).toBe(true);
  });

  it('10.000+ nüfus stres testi <600ms sürer', () => {
    const game = ModernGame.create('marmar_koyu', 5505, {
      unlockAll: true,
      unlimitedMoney: true,
    });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;

    // 150×150 haritada geniş 6 şeritli metropol ızgarası (x: ax-30..ax+30, y: ay-18..ay+12)
    for (let dy = -18; dy <= 12; dy += 6) {
      game.placeRoadCells(lineCells(ax - 30, ay + dy, ax + 30, ay + dy), 'road_6l');
    }
    for (let dx = -30; dx <= 30; dx += 6) {
      game.placeRoadCells(lineCells(ax + dx, ay - 18, ax + dx, ay + 12), 'road_6l');
    }

    // Yüksek kapasiteli altyapı: servis yolu + 3 Nükleer Santral (720 MW), Su Kuleleri, Arıtma, Hizmetler
    game.placeRoadCells(lineCells(ax + 30, ay + 4, ax + 40, ay + 4), 'road_2l');
    game.placeRoadCells(lineCells(ax + 35, ay - 14, ax + 35, ay + 12), 'road_2l');
    expect(game.placeBuilding('nuclear_plant', ax + 31, ay - 12).ok).toBe(true);
    expect(game.placeBuilding('nuclear_plant', ax + 31, ay - 8).ok).toBe(true);
    expect(game.placeBuilding('nuclear_plant', ax + 31, ay - 4).ok).toBe(true);
    for (let k = 0; k < 12; k++) {
      expect(game.placeBuilding('water_tower', ax + 31 + (k % 3), ay + 0 + Math.floor(k / 3)).ok).toBe(true);
    }
    expect(game.placeBuilding('sewage_treatment', ax + 31, ay + 5).ok).toBe(true);
    expect(game.placeBuilding('sewage_treatment', ax + 36, ay + 5).ok).toBe(true);
    expect(game.placeBuilding('sewage_treatment', ax + 31, ay + 9).ok).toBe(true);

    game.placePowerLine(lineCells(ax + 30, ay - 10, ax + 31, ay - 10));
    for (let dy = -16; dy <= 10; dy += 6) {
      game.placePipeLine(lineCells(ax - 30, ay + dy, ax + 38, ay + dy));
    }
    game.placePipeLine(lineCells(ax + 32, ay - 10, ax + 32, ay + 12));

    expect(game.placeBuilding('hospital', ax - 33, ay - 12).ok).toBe(true);
    expect(game.placeBuilding('crematorium', ax - 33, ay - 9).ok).toBe(true);
    expect(game.placeBuilding('fire_station', ax - 33, ay - 6).ok).toBe(true);
    expect(game.placeBuilding('prison_complex', ax - 34, ay - 3).ok).toBe(true);
    expect(game.placeBuilding('elementary_school', ax - 34, ay + 1).ok).toBe(true);
    expect(game.placeBuilding('high_school', ax - 33, ay + 4).ok).toBe(true);
    expect(game.placeBuilding('university', ax - 34, ay + 7).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 36, ay - 12).ok).toBe(true);
    expect(game.placeBuilding('incinerator', ax + 36, ay - 9).ok).toBe(true);

    // Geniş yüksek yoğunluklu konut, ticaret ve ofis bölgeleri
    game.paintZoneCells(rectCells(ax - 29, ay - 17, ax + 17, ay + 11), 'res_high');
    game.paintZoneCells(rectCells(ax + 19, ay - 17, ax + 29, ay - 1), 'com_high');
    game.paintZoneCells(rectCells(ax + 19, ay + 1, ax + 29, ay + 11), 'office');

    const t0 = performance.now();
    game.stepMonths(20);
    const elapsed = performance.now() - t0;

    expect(game.state.pop, `10.000+ stres testi nüfusu (pop=${game.state.pop})`).toBeGreaterThanOrEqual(10_000);
    expect(elapsed, `10.000+ nüfus simülasyon süresi (${elapsed.toFixed(1)}ms)`).toBeLessThan(600);
  });
});
