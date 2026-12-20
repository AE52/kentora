import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';
import { computeTransitRoute, isTransitCellUnlocked, snapTransitStop } from '../src/modern/sim/transitRoutes';
import { AXIS_EW, AXIS_NS, roadLiftPxOnAxis } from '../src/modern/sim/roadElevation';
import { ROAD_TYPE_TO_CODE, TERRAIN_WATER } from '../src/modern/sim/types';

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

function findWaterEdgeSpot(game: ModernGame, defId: string): { x: number; y: number } {
  const g = game.state.grid;
  for (let y = g.tileSize + 1; y < g.tileSize * 3 - 3; y++) {
    for (let x = g.tileSize + 1; x < g.tileSize * 3 - 3; x++) {
      if (game.canPlaceBuilding(defId, x, y).ok) return { x, y };
    }
  }
  throw new Error('kıyı bulunamadı');
}

/** Yol ızgarası + altyapı + imar ile büyüyen küçük şehir (modernSim testlerindeki kurulumun sadeleşmişi). */
function setupCity(): ModernGame {
  const game = ModernGame.create('marmar_koyu', 202601, { startMoney: 400_000, unlockAll: true });
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  game.placeRoadCells(lineCells(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l');
  game.placeRoadCells(lineCells(ax - 12, ay + 12, ax + 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax - 12, ay, ax - 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax + 12, ay, ax + 12, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax, ay, ax, ay + 12), 'road_2l');
  game.placeRoadCells(lineCells(ax + 12, ay, ax + 20, ay), 'road_2l');
  expect(game.placeBuilding('coal_plant', ax + 16, ay - 3).ok).toBe(true);
  const pump = findWaterEdgeSpot(game, 'water_pump');
  expect(game.placeBuilding('water_pump', pump.x, pump.y).ok).toBe(true);
  let outfall: { x: number; y: number } | null = null;
  for (let dx = -16; dx <= 16 && !outfall; dx++) {
    for (let dy = -6; dy <= 6 && !outfall; dy++) {
      if (Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
      if (game.canPlaceBuilding('sewage_outfall', pump.x + dx, pump.y + dy).ok) {
        outfall = { x: pump.x + dx, y: pump.y + dy };
      }
    }
  }
  expect(game.placeBuilding('sewage_outfall', outfall!.x, outfall!.y).ok).toBe(true);
  game.placePowerLine(lineCells(ax + 16, ay - 3, ax + 16, ay + 6));
  game.placePowerLine(lineCells(ax, ay + 6, pump.x, ay + 6));
  game.placePowerLine(lineCells(pump.x, ay + 6, pump.x, pump.y));
  game.placePowerLine(lineCells(pump.x, pump.y, outfall!.x, outfall!.y));
  game.placePipeLine(lineCells(pump.x, pump.y, outfall!.x, outfall!.y));
  game.placePipeLine(lineCells(pump.x, pump.y, pump.x, ay + 6));
  game.placePipeLine(lineCells(pump.x, ay + 6, ax, ay + 6));
  game.placePipeLine(lineCells(ax - 12, ay + 2, ax + 12, ay + 2));
  game.placePipeLine(lineCells(ax - 12, ay + 9, ax + 12, ay + 9));
  game.placePipeLine(lineCells(ax, ay - 2, ax, ay + 14));
  game.paintZoneCells(rectCells(ax - 11, ay + 1, ax - 1, ay + 5), 'res_low');
  game.paintZoneCells(rectCells(ax - 11, ay + 7, ax - 1, ay + 11), 'res_low');
  game.paintZoneCells(rectCells(ax + 1, ay + 1, ax + 11, ay + 5), 'com_low');
  game.paintZoneCells(rectCells(ax + 1, ay + 7, ax + 11, ay + 11), 'ind');
  return game;
}

describe('Toplu taşıma — hat kurulum doğrulaması', () => {
  it('otobüs durağı yola yakalanır; yol dışı, otoyol ve kopuk ağ net Türkçe gerekçeyle reddedilir', () => {
    const game = setupCity();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, road } = game.state.grid;

    // Yolun hemen yanına tıklamak yola yakalar
    const snap = snapTransitStop(game.state, 'bus', ax - 5, ay + 7);
    expect(snap.ok).toBe(true);
    if (snap.ok) expect(road[snap.y * w + snap.x]).toBeGreaterThan(0);

    // Yoldan uzak karo reddedilir
    const far = game.createTransitLine('bus', [
      { x: ax - 5, y: ay + 3 },
      { x: ax + 5, y: ay + 6 },
    ]);
    expect(far.ok).toBe(false);
    expect(far.reason).toMatch(/yol/);
    expect(game.state.transitLines.length).toBe(0);

    // Kopuk yol parçası: bağlantı yok → hat kurulmaz (sessizce bozuk hat oluşmaz)
    game.placeRoadCells(lineCells(ax - 12, ay - 8, ax - 4, ay - 8), 'road_2l');
    const moneyBefore = game.state.money;
    const disc = game.createTransitLine('bus', [
      { x: ax - 8, y: ay - 8 },
      { x: ax + 5, y: ay + 6 },
    ]);
    expect(disc.ok).toBe(false);
    expect(disc.reason).toMatch(/bağlantı/);
    expect(game.state.money).toBe(moneyBefore);
    expect(game.state.transitLines.length).toBe(0);

    // Otoyola durak konamaz
    let hwy: { x: number; y: number } | null = null;
    for (let i = 0; i < road.length && !hwy; i++) {
      if (road[i] === ROAD_TYPE_TO_CODE.highway) {
        const x = i % w;
        const y = (i - x) / w;
        const nearOther = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [-1, -1],
          [1, -1],
          [-1, 1],
        ].some(([dx, dy]) => {
          const c = road[(y + dy) * w + (x + dx)];
          return c > 0 && c !== ROAD_TYPE_TO_CODE.highway && c !== ROAD_TYPE_TO_CODE.highway_ramp;
        });
        if (!nearOther) hwy = { x, y };
      }
    }
    if (hwy) {
      const hs = snapTransitStop(game.state, 'bus', hwy.x, hwy.y);
      expect(hs.ok).toBe(false);
    }
  });

  it('metro durağı suya konamaz; tren garı / vapur iskelesi olmadan hat kurulamaz', () => {
    const game = setupCity();
    const { terrain, w } = game.state.grid;
    let water = -1;
    for (let i = 0; i < terrain.length; i++) {
      if (terrain[i] === TERRAIN_WATER) {
        water = i;
        break;
      }
    }
    const wx = water % w;
    const wy = (water - wx) / w;
    const m = snapTransitStop(game.state, 'metro', wx, wy);
    // Kilitli olabilir; her durumda reddedilmeli
    expect(m.ok).toBe(false);

    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const tr = game.createTransitLine('train', [
      { x: ax - 10, y: ay + 6 },
      { x: ax + 10, y: ay + 6 },
    ]);
    expect(tr.ok).toBe(false);
    expect(tr.reason).toMatch(/Tren Garı/);

    const fe = game.createTransitLine('ferry', [
      { x: ax - 10, y: ay + 6 },
      { x: ax + 10, y: ay + 6 },
    ]);
    expect(fe.ok).toBe(false);
    expect(fe.reason).toMatch(/Vapur İskelesi/);
  });
});

describe('Toplu taşıma — güzergâh yol ağını izler', () => {
  it('otobüs güzergâhı yalnızca yol karolarından geçen, durakları içeren kapalı bir döngüdür', () => {
    const game = setupCity();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, road } = game.state.grid;
    // L biçimli hat: düz çizgi binaların üzerinden geçerdi, güzergâh yolları izlemeli
    const stops = [
      { x: ax - 10, y: ay + 6 },
      { x: ax, y: ay + 12 },
      { x: ax + 12, y: ay + 3 },
    ];
    const res = game.createTransitLine('bus', stops, 'L Hattı');
    expect(res.ok, res.reason).toBe(true);
    const line = game.state.transitLines[0];
    expect(line.path).toBeDefined();
    const path = line.path!;
    for (const p of path) {
      expect(road[p.y * w + p.x], `(${p.x},${p.y}) yol olmalı`).toBeGreaterThan(0);
    }
    for (let i = 1; i < path.length; i++) {
      expect(Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y)).toBe(1);
    }
    // Döngü: ilk durakta başlar ve biter, her durak kendi indeksinde
    expect(path[0]).toEqual(line.stops[0]);
    expect(path[path.length - 1]).toEqual(line.stops[0]);
    line.stops.forEach((s, i) => expect(path[line.stopPathIdx![i]]).toEqual(s));
    // Yol üzerinden gidiş kuş uçuşundan uzun
    let straight = 0;
    for (let i = 0; i < stops.length; i++) {
      const a = stops[i];
      const b = stops[(i + 1) % stops.length];
      straight += Math.hypot(b.x - a.x, b.y - a.y);
    }
    expect(line.routeLength!).toBeGreaterThan(straight);
  });

  it('tek yönlü yol kuralına uyar ve yol yıkılınca hat "kesik" olur, yeniden yapılınca düzelir', () => {
    const game = setupCity();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const res = game.createTransitLine('bus', [
      { x: ax - 6, y: ay + 12 },
      { x: ax + 6, y: ay + 12 },
    ]);
    expect(res.ok, res.reason).toBe(true);
    const line = game.state.transitLines[0];
    expect(line.broken).toBeUndefined();

    // Alt caddenin ortasını yık: ağın geri kalanı üzerinden dolaşır (ızgara bağlı)
    game.bulldozeCells([{ x: ax + 3, y: ay + 12 }]);
    expect(line.broken).toBeUndefined();
    expect(line.path!.some((p) => p.x === ax + 3 && p.y === ay + 12)).toBe(false);

    // Duraklardan birini tamamen izole et → kesik hat, yolcu 0
    game.bulldozeCells([
      { x: ax + 5, y: ay + 12 },
      { x: ax + 7, y: ay + 12 },
    ]);
    expect(line.broken).toMatch(/bağlantı/);
    expect(line.monthlyRidership).toBe(0);

    game.placeRoadCells(lineCells(ax + 3, ay + 12, ax + 7, ay + 12), 'road_2l');
    expect(line.broken).toBeUndefined();
    expect(line.monthlyRidership).toBeGreaterThan(0);
  });

  it('tramvay otoyola giremez; tren garlar arasında bina/su üzerinden geçmeyen ray döşer', () => {
    const game = setupCity();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const { w, occ, terrain, road } = game.state.grid;

    const tram = game.createTransitLine('tram', [
      { x: ax - 12, y: ay + 2 },
      { x: ax + 12, y: ay + 9 },
    ]);
    expect(tram.ok, tram.reason).toBe(true);
    const tl = game.state.transitLines[0];
    for (const p of tl.path!) {
      const c = road[p.y * w + p.x];
      expect(c).toBeGreaterThan(0);
      expect(c).not.toBe(ROAD_TYPE_TO_CODE.highway);
    }

    // İki gar: kuzeyde, bir servis yolunun yanında
    game.placeRoadCells(lineCells(ax - 14, ay - 9, ax + 10, ay - 9), 'road_2l');
    const s1 = { x: ax - 10, y: ay - 12 };
    const s2 = { x: ax + 6, y: ay - 12 };
    const p1 = game.placeBuilding('train_station', s1.x, s1.y);
    expect(p1.ok, p1.reason).toBe(true);
    const p2 = game.placeBuilding('train_station', s2.x, s2.y);
    expect(p2.ok, p2.reason).toBe(true);
    const train = game.createTransitLine('train', [
      { x: s1.x + 1, y: s1.y },
      { x: s2.x + 1, y: s2.y + 1 },
    ]);
    expect(train.ok, train.reason).toBe(true);
    const line = game.state.transitLines.find((l) => l.kind === 'train')!;
    const st1 = occ[line.stops[0].y * w + line.stops[0].x];
    const st2 = occ[line.stops[1].y * w + line.stops[1].x];
    expect(st1).toBeGreaterThanOrEqual(0);
    expect(st2).toBeGreaterThanOrEqual(0);
    for (const p of line.path!) {
      const idx = p.y * w + p.x;
      expect(terrain[idx]).not.toBe(TERRAIN_WATER);
      const o = occ[idx];
      expect(o === -1 || o === st1 || o === st2).toBe(true);
    }
    // Ray üzerine bina kurulamaz
    const railCell = line.path!.find((p) => occ[p.y * w + p.x] === -1 && road[p.y * w + p.x] === 0)!;
    const block = game.canPlaceBuilding('clinic', railCell.x, railCell.y);
    expect(block.ok).toBe(false);
    expect(block.reason).toMatch(/demiryolu/);
  });

  it('metro güzergâhı yeraltından düz geçer; önizleme açık uçlu bölümü döndürür', () => {
    const game = setupCity();
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const open = computeTransitRoute(
      game.state,
      'metro',
      [
        { x: ax - 12, y: ay },
        { x: ax + 12, y: ay + 12 },
      ],
      { openEnded: true },
    );
    expect(open.ok).toBe(true);
    if (open.ok) {
      expect(open.path[0]).toEqual({ x: ax - 12, y: ay });
      expect(open.path[open.path.length - 1]).toEqual({ x: ax + 12, y: ay + 12 });
      expect(open.stopPathIdx).toEqual([0, open.path.length - 1]);
    }
  });
});

describe('Toplu taşıma — yolcu, gelir ve bakım', () => {
  it('yolcular durakların yürüme mesafesindeki binalardan gelir ve her ay güncellenir', () => {
    const game = setupCity();
    game.stepMonths(14);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    expect(game.state.pop).toBeGreaterThan(200);

    // Yerleşim içinden geçen hat
    const inTown = game.createTransitLine('bus', [
      { x: ax - 10, y: ay + 6 },
      { x: ax, y: ay + 6 },
      { x: ax + 10, y: ay + 6 },
    ]);
    expect(inTown.ok, inTown.reason).toBe(true);
    // Şehrin dışındaki ıssız otoyol bağlantı yolunda hat
    const outRes = game.createTransitLine('bus', [
      { x: ax + 13, y: ay },
      { x: ax + 20, y: ay },
    ]);
    expect(outRes.ok, outRes.reason).toBe(true);

    const town = game.state.transitLines[0];
    const remote = game.state.transitLines[1];
    expect(town.catchment!).toBeGreaterThan(remote.catchment!);
    expect(town.monthlyRidership).toBeGreaterThan(remote.monthlyRidership * 2);
    expect(town.ticketRevenue).toBeGreaterThan(0);
    expect(town.capacity!).toBeGreaterThan(0);
    expect(town.monthlyRidership).toBeLessThanOrEqual(town.capacity!);

    // Aylık güncelleme: geçmiş dolar, bakım gideri aylık bütçeye yansır
    game.stepMonths(3);
    expect(town.ridershipHistory!.length).toBeGreaterThanOrEqual(3);
    expect(town.ridershipHistory![town.ridershipHistory!.length - 1]).toBeGreaterThan(0);

    // Araç sayısı bakım giderini ve kapasiteyi ölçekler
    const upkeep1 = town.upkeep;
    const cap1 = town.capacity!;
    expect(game.setTransitLineVehicles(town.id, 1).ok).toBe(true);
    expect(town.upkeep).toBeLessThan(upkeep1);
    expect(town.capacity!).toBeLessThan(cap1);
    expect(town.monthlyRidership).toBeLessThanOrEqual(town.capacity!);
  });

  it('kaydet/yükle güzergâhı ve yolcu geçmişini korur', () => {
    const game = setupCity();
    game.stepMonths(6);
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    expect(
      game.createTransitLine('tram', [
        { x: ax - 10, y: ay + 6 },
        { x: ax + 10, y: ay + 12 },
      ]).ok,
    ).toBe(true);
    game.stepMonths(2);
    const restored = ModernGame.fromJSON(game.serialize());
    expect(restored.state.transitLines).toEqual(game.state.transitLines);
    game.stepMonths(2);
    restored.stepMonths(2);
    expect(restored.state.transitLines).toEqual(game.state.transitLines);

    // Eski kayıt (güzergâhsız) yüklenince güzergâh hesaplanır
    const raw = JSON.parse(game.serialize());
    for (const l of raw.transitLines) {
      delete l.path;
      delete l.stopPathIdx;
    }
    const legacy = ModernGame.fromJSON(JSON.stringify(raw));
    expect(legacy.state.transitLines[0].path!.length).toBeGreaterThan(2);
  });
});

describe('Toplu taşıma — yol kotları ve katlı kesişim', () => {
  it('otobüs hattı üst geçidin altından zemin yolunda geçer; viyadüğe binmez, viyadükte durak reddedilir', () => {
    const game = ModernGame.create('marmar_koyu', 7301, { startMoney: 2_000_000, unlockAll: true });
    const g = game.state.grid;
    const a = game.state.externals.starterAnchor;
    // Düz, boş bir 13x13 alan bul ve hazırla
    let x0 = -1;
    let y0 = -1;
    for (let r = 6; r < 60 && x0 < 0; r++) {
      for (const [dx, dy] of [[r, 0], [-r - 12, 0], [0, r], [0, -r - 12]] as const) {
        const bx = a.x + dx;
        const by = a.y + dy;
        if (bx < 2 || by < 2 || bx + 12 >= g.w - 2 || by + 12 >= g.h - 2) continue;
        let ok = true;
        for (let y = by; y <= by + 12 && ok; y++) {
          for (let x = bx; x <= bx + 12 && ok; x++) {
            const i = y * g.w + x;
            if (g.occ[i] >= 0 || g.road[i] > 0 || g.terrain[i] === TERRAIN_WATER) ok = false;
            if (!isTransitCellUnlocked(g, x, y)) ok = false;
          }
        }
        if (ok) {
          x0 = bx;
          y0 = by;
          break;
        }
      }
    }
    expect(x0).toBeGreaterThanOrEqual(0);
    for (let y = y0; y <= y0 + 12; y++) {
      for (let x = x0; x <= x0 + 12; x++) {
        const i = y * g.w + x;
        g.terrain[i] = 0;
        g.height[i] = 100;
        g.zone[i] = 0;
      }
    }
    const cy = y0 + 6;
    const cx = x0 + 6;
    expect(game.placeRoadCells(lineCells(x0, cy, x0 + 12, cy), 'road_2l', undefined, { level: 0 }).ok).toBe(true);
    const via = game.placeRoadCells(lineCells(cx, y0, cx, y0 + 12), 'road_2l', undefined, { level: 2 });
    expect(via.ok, via.reason).toBe(true);
    const c = cy * g.w + cx;
    expect(g.roadX[c]).toBeGreaterThan(0); // katlı kesişim oluştu

    // Viyadük tabliyesine durak konamaz
    const onDeck = snapTransitStop(game.state, 'bus', cx, y0 + 3);
    expect(onDeck.ok).toBe(false);
    expect(onDeck.reason).toMatch(/viyadük|geçit/);
    // Katlı kesişim karosuna tıklamak yandaki zemin yoluna yakalanır
    const atCross = snapTransitStop(game.state, 'bus', cx, cy);
    if (atCross.ok) {
      expect(atCross.y * g.w + atCross.x).not.toBe(c);
      expect(g.roadX[atCross.y * g.w + atCross.x]).toBe(0);
    }

    // Zemin yolu üzerindeki iki durak: güzergâh alt geçitten düz geçer, viyadüğe çıkmaz
    const route = computeTransitRoute(game.state, 'bus', [
      { x: x0 + 1, y: cy },
      { x: x0 + 11, y: cy },
    ]);
    expect(route.ok, route.ok ? '' : route.reason).toBe(true);
    if (!route.ok) return;
    for (const p of route.path) expect(p.y).toBe(cy);
    expect(route.path.some((p) => p.x === cx)).toBe(true);
    // Alttaki yolun D-B ekseninde yükseklik 0, üst geçit K-G ekseninde yüksekte
    expect(roadLiftPxOnAxis(g, c, AXIS_EW)).toBe(0);
    expect(roadLiftPxOnAxis(g, c, AXIS_NS)).toBeGreaterThan(0);

    // Viyadüğün yanından geçen (bağlı olmayan) zemin yoluna, viyadük üzerinden "atlayarak" ulaşılamaz
    expect(game.placeRoadCells(lineCells(x0 + 1, cy + 3, x0 + 5, cy + 3), 'road_2l', undefined, 0).ok).toBe(true);
    const viaJump = computeTransitRoute(game.state, 'bus', [
      { x: x0 + 1, y: cy },
      { x: x0 + 3, y: cy + 3 },
    ]);
    expect(viaJump.ok).toBe(false);

    // Hat kurulumu da aynı zemin güzergâhını kullanır
    const createRes = game.createTransitLine('bus', [
      { x: x0 + 1, y: cy },
      { x: x0 + 11, y: cy },
    ]);
    expect(createRes.ok, createRes.reason).toBe(true);
    const line = game.state.transitLines[game.state.transitLines.length - 1];
    expect(line.path!.every((p) => p.y === cy)).toBe(true);
  });
});
