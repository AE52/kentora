// Yapı yerleştirmenin geri alınması ve yinelenmesi (hizmet, altyapı, istasyon, park).
import { beforeAll, describe, expect, it } from 'vitest';
import { BUILDING_CATALOG } from '../src/modern/sim/catalog';
import { ModernGame } from '../src/modern/sim/modernGame';
import { stationPlatformCell } from '../src/modern/sim/transitRoutes';
import { TERRAIN_FOREST, TERRAIN_GRASS, type ModernBuilding } from '../src/modern/sim/types';
import { buildCity, line, rect } from './modernCityFixture';

let base: { json: string; ax: number; ay: number };
beforeAll(() => {
  const c = buildCity({ outfallDist: 8 });
  c.game.stepMonths(4);
  // Günlük sayaçların gerisinde kalan türetilmiş rakamlar (su tüketimi vb.) tazelensin
  c.game.placePipeLine(line(c.ax - 12, c.ay + 33, c.ax - 6, c.ay + 33));
  c.game.state.money = 9_000_000;
  base = { json: c.game.serialize(), ax: c.ax, ay: c.ay };
});

function city(): { game: ModernGame; ax: number; ay: number } {
  const game = ModernGame.fromJSON(base.json);
  settle(game);
  return { game, ax: base.ax, ay: base.ay };
}

/** Şebeke ve kapsama katmanlarını şehrin o anki hâline göre yeniden hesaplatır. */
function settle(game: ModernGame): void {
  expect(game.placeRoadCells(line(base.ax - 10, base.ay + 30, base.ax + 10, base.ay + 30), 'road_2l').ok).toBe(true);
  expect(game.undoLastAction().ok).toBe(true);
}

/** Geri almanın geri getirmediği (sayaç/duyuru) alanlar dışında bütün kayıt. */
function snap(g: ModernGame): Record<string, unknown> {
  const s = JSON.parse(g.serialize()) as Record<string, unknown>;
  for (const k of ['nextBuildingId', 'rngState', 'citizenFeed', 'nextFeedId', 'lastAlertFeedDay']) delete s[k];
  return s;
}

/** Kayda girmeyen kapsama ve şebeke katmanları. */
function layers(g: ModernGame): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(g.state.grid)) if (ArrayBuffer.isView(v)) out[k] = Array.from(v as Uint8Array);
  return out;
}

function changed(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

function spot(g: ModernGame, id: string, ax: number, ay: number, from = 4): { x: number; y: number } | null {
  for (let r = from; r < 60; r++)
    for (let y = ay - r; y <= ay + r; y++)
      for (let x = ax - r; x <= ax + r; x++)
        if (Math.max(Math.abs(x - ax), Math.abs(y - ay)) === r && g.canPlaceBuilding(id, x, y).ok) return { x, y };
  return null;
}

function place(g: ModernGame, id: string, p: { x: number; y: number }): ModernBuilding {
  const res = g.placeBuilding(id, p.x, p.y);
  expect(res.ok, id).toBe(true);
  return g.state.buildings.find((b) => b.id === res.buildingId)!;
}

describe('yapı yerleştirme: geri al ve yinele', () => {
  it('kurulabilen her yapı türü birebir geri alınır ve birebir yinelenir', () => {
    const { game, ax, ay } = city();
    let n = 0;
    const bad: string[] = [];
    for (const def of Object.values(BUILDING_CATALOG)) {
      if (def.category === 'zone' || def.id === 'power_pylon') continue;
      const p = spot(game, def.id, ax, ay);
      if (!p) continue;
      n++;
      const before = snap(game);
      const beforeLayers = layers(game);
      place(game, def.id, p);
      const done = snap(game);
      const doneLayers = layers(game);
      expect(changed(before, done), def.id).toContain('buildings');
      expect(game.undoLastAction().ok, def.id).toBe(true);
      const u = [...changed(before, snap(game)), ...changed(beforeLayers, layers(game))];
      expect(game.redoLastAction().ok, def.id).toBe(true);
      const r = [...changed(done, snap(game)), ...changed(doneLayers, layers(game))];
      expect(game.undoLastAction().ok, def.id).toBe(true);
      if (u.length || r.length) bad.push(`${def.id}: geri al [${u}] yinele [${r}]`);
    }
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThan(25);
  }, 30_000);

  it('düzlenen zemin, kesilen ağaç, imar, tel ve direk geri gelir; para tesviye ücretiyle iade edilir', () => {
    const { game, ax, ay } = city();
    const g = game.state.grid;
    const { w: fw, h: fh } = BUILDING_CATALOG.fire_station;
    const inside = (p: { x: number; y: number }) => rect(p.x, p.y, p.x + fw - 1, p.y + fh - 1);
    // Boş, imarsız yer: tel boydan boya geçer, ilk direk tabanın köşesine dikilir
    const at = rect(ax - 14, ay + 4, ax + 22, ay + 28).find(
      (p) => game.canPlaceBuilding('fire_station', p.x, p.y).ok && inside(p).every((c) => g.zone[c.y * g.w + c.x] === 0 && g.occ[c.y * g.w + c.x] < 0),
    )!;
    expect(at).toBeDefined();
    expect(game.placePowerLine(line(at.x, at.y, at.x + fw - 1, at.y)).ok).toBe(true);
    const pylon = game.getBuildingAt(at.x, at.y)!;
    expect(pylon.defId).toBe('power_pylon');
    const { x, y } = pylon;
    const cells = inside(pylon).map((c) => c.y * g.w + c.x);
    cells.forEach((i, k) => {
      g.terrain[i] = TERRAIN_FOREST;
      g.height[i] = 40 + (k % 3) * 3;
      if (g.occ[i] < 0 && g.powerLine[i] === 0) g.zone[i] = 1;
    });
    const zones = cells.map((i) => g.zone[i]);
    const heights = cells.map((i) => g.height[i]);
    settle(game); // arazi ve imar yukarıda elle değiştirildi
    const before = snap(game);
    const res = game.placeBuilding('fire_station', x, y);
    expect(res.ok, res.reason).toBe(true);
    expect(res.cost).toBeGreaterThan(BUILDING_CATALOG.fire_station.cost);
    expect(new Set(cells.map((i) => g.terrain[i]))).toEqual(new Set([TERRAIN_GRASS]));
    expect(new Set(cells.map((i) => g.height[i])).size).toBe(1);
    expect(game.state.buildings.some((b) => b.id === pylon.id)).toBe(false);
    const done = snap(game);

    expect(game.undoLastAction().ok).toBe(true);
    expect(new Set(cells.map((i) => g.terrain[i]))).toEqual(new Set([TERRAIN_FOREST]));
    expect(cells.map((i) => g.height[i])).toEqual(heights);
    expect(cells.map((i) => g.zone[i])).toEqual(zones);
    expect(game.state.buildings.some((b) => b.id === pylon.id)).toBe(true);
    expect(changed(before, snap(game))).toEqual([]);
    expect(game.redoLastAction().ok).toBe(true);
    expect(changed(done, snap(game))).toEqual([]);
    expect(game.undoLastAction().ok).toBe(true);
    expect(changed(before, snap(game))).toEqual([]);
    // Altındaki işlemler de sırayla geri alınabilir
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.buildings.some((b) => b.id === pylon.id)).toBe(false);
  });

  it('sınırsız parada geri almak para vermez', () => {
    const { game, ax, ay } = city();
    game.state.options.unlimitedMoney = true;
    const money = game.state.money;
    place(game, 'city_park', spot(game, 'city_park', ax, ay)!);
    game.undoLastAction();
    expect(game.state.money).toBe(money);
    game.redoLastAction();
    expect(game.state.money).toBe(money);
  });

  it('yıkılan yapının kaydı atlanır: parası iade edilmez, önceki işlem geri alınır', () => {
    const { game, ax, ay } = city();
    game.placeRoadCells(line(ax - 12, ay + 40, ax + 2, ay + 40), 'road_2l');
    const roads = () => line(ax - 12, ay + 40, ax + 2, ay + 40).filter((c) => game.state.grid.road[c.y * game.state.grid.w + c.x] > 0).length;
    expect(roads()).toBeGreaterThan(0);
    const roadCost = game.state.money;
    const p = spot(game, 'city_park', ax, ay)!;
    place(game, 'city_park', p);
    expect(game.bulldozeCells([p]).ok).toBe(true);
    expect(game.canUndo()).toBe(true);
    const money = game.state.money;
    expect(money).toBeLessThan(roadCost);
    const res = game.undoLastAction();
    expect(res.ok).toBe(true);
    expect(roads()).toBe(0);
    expect(game.state.money).toBe(money - res.cost);
    expect(-res.cost).toBeLessThan(BUILDING_CATALOG.city_park.cost);
  });

  it('geçmişte yalnız yıkılmış yapı kaldıysa geri alınacak bir şey yoktur', () => {
    const game = ModernGame.create('marmar_koyu', 5, { startMoney: 500_000, unlockAll: true });
    const { x: ax, y: ay } = game.state.externals.starterAnchor;
    const p = spot(game, 'wind_turbine', ax, ay)!;
    place(game, 'wind_turbine', p);
    expect(game.canUndo()).toBe(true);
    game.bulldozeCells([p]);
    expect(game.canUndo()).toBe(false);
    const before = game.serialize();
    expect(game.undoLastAction().ok).toBe(false);
    expect(game.serialize()).toBe(before);
    // Aynı yere kurulan yeni yapı eski kayıtla karışmaz
    const b = place(game, 'wind_turbine', p);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.buildings.some((o) => o.id === b.id)).toBe(false);
    expect(game.canUndo()).toBe(false);
  });

  it('olay sürerken ve hasar onarılmadan geri alınmaz; sonra alınır', () => {
    const { game, ax, ay } = city();
    const b = place(game, 'elementary_school', spot(game, 'elementary_school', ax, ay)!);
    expect(game.startIncident('fire', b.id)).toBe(true);
    const before = game.serialize();
    const res = game.undoLastAction();
    expect(res.ok).toBe(false);
    expect(res.reasonMsg?.k).toBe('sim.err.undoIncident');
    expect(game.serialize()).toBe(before);
    expect(game.canUndo()).toBe(true);
    game.state.emergencies!.incidents = [];
    b.fireDamage = 30;
    expect(game.undoLastAction().reasonMsg?.k).toBe('sim.err.undoDamaged');
    b.fireDamage = undefined;
    expect(game.undoLastAction().ok).toBe(true);
    game.stepDays(3);
    expect(game.state.buildings.some((o) => o.id === b.id)).toBe(false);
  });

  it('yangında yok olan yapı geri alınamaz ve iade edilmez', () => {
    const { game, ax, ay } = city();
    for (const o of [...game.state.buildings]) if (o.defId === 'fire_station') game.bulldozeCells([{ x: o.x, y: o.y }]);
    const b = place(game, 'elementary_school', spot(game, 'elementary_school', ax, ay)!);
    game.startIncident('fire', b.id);
    game.state.emergencies!.incidents.find((i) => i.buildingId === b.id)!.damage = 99;
    for (let i = 0; i < 40 && game.state.buildings.some((o) => o.id === b.id); i++) game.stepDay();
    expect(game.state.buildings.some((o) => o.id === b.id)).toBe(false);
    const money = game.state.money;
    game.undoLastAction();
    expect(game.state.money - money).toBeLessThan(BUILDING_CATALOG.elementary_school.cost);
  });

  it('ekibi yoldayken itfaiye geri alınıp yinelenince şehir çalışmayı sürdürür', () => {
    const { game, ax, ay } = city();
    for (const o of [...game.state.buildings]) if (o.defId === 'fire_station') game.bulldozeCells([{ x: o.x, y: o.y }]);
    const st = place(game, 'fire_station', spot(game, 'fire_station', ax, ay)!);
    const house = game.state.buildings.find((b) => b.zone === 'res_low' && b.construction >= 1)!;
    game.startIncident('fire', house.id);
    game.stepDays(1);
    expect(game.state.emergencies!.incidents.some((i) => i.unit?.stationId === st.id)).toBe(true);
    expect(game.undoLastAction().ok).toBe(true);
    expect(() => game.stepDays(1)).not.toThrow();
    expect(game.redoLastAction().ok).toBe(true);
    expect(() => game.stepDays(40)).not.toThrow();
    expect(game.state.emergencies!.incidents.some((i) => i.buildingId === house.id && i.startTick < game.state.tick - 39)).toBe(false);
    expect(ModernGame.fromJSON(game.serialize()).state.buildings.some((b) => b.id === st.id)).toBe(true);
  });

  it('hattın durağı olan gar geri alınmaz; hat kaldırılınca alınır', () => {
    const { game, ax, ay } = city();
    const stations: ModernBuilding[] = [];
    for (const from of [4, 14]) stations.push(place(game, 'train_station', spot(game, 'train_station', ax, ay + 6, from)!));
    const made = game.createTransitLine('train', stations.map(stationPlatformCell));
    expect(made.ok, made.reason).toBe(true);
    const before = game.serialize();
    const res = game.undoLastAction();
    expect(res.reasonMsg?.k).toBe('sim.err.undoTransit');
    expect(res.reason).toContain('1');
    expect(res.reason).not.toMatch(/\$|\{/);
    expect(game.serialize()).toBe(before);
    expect(game.state.transitLines[0].broken).toBeUndefined();
    game.deleteTransitLine(made.lineId!);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.buildings.some((b) => b.defId === 'train_station')).toBe(false);
  });

  it('otobüs hattı geçen durak dışı yapı engellenmez', () => {
    const { game, ax, ay } = city();
    const b = place(game, 'city_park', spot(game, 'city_park', ax, ay)!);
    expect(game.createTransitLine('bus', [{ x: ax - 10, y: ay + 6 }, { x: ax + 10, y: ay + 6 }]).ok).toBe(true);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.buildings.some((o) => o.id === b.id)).toBe(false);
    expect(game.state.transitLines).toHaveLength(1);
  });

  it('çalışan taksi durağı geri alınınca yolcu ve filo hemen düşer, yinelenince geri gelir', () => {
    const { game, ax, ay } = city();
    for (const o of [...game.state.buildings]) if (o.defId === 'taxi_depot') game.bulldozeCells([{ x: o.x, y: o.y }]);
    const b = place(game, 'taxi_depot', spot(game, 'taxi_depot', ax, ay)!);
    game.stepDays(20);
    expect(game.state.taxi!.depots.map((d) => d.id)).toContain(b.id);
    expect(game.undoLastAction().ok).toBe(true);
    expect(game.state.taxi?.depots ?? []).toEqual([]);
    expect(game.state.taxi?.fleet ?? 0).toBe(0);
    expect(game.redoLastAction().ok).toBe(true);
    expect(game.state.taxi!.depots.map((d) => d.id)).toEqual([b.id]);
  });

  it('araya zaman girince: imarda bina büyüdüyse yineleme hiçbir şeyi bozmadan reddedilir', () => {
    const { game, ax, ay } = city();
    const { w, h } = BUILDING_CATALOG.city_park;
    const free = spot(game, 'city_park', ax, ay + 24, 0)!;
    expect(game.paintZoneCells(rect(free.x - 1, free.y - 1, free.x + w, free.y + h), 'res_low').ok).toBe(true);
    place(game, 'city_park', free);
    game.undoLastAction();
    game.stepMonths(6);
    expect(rect(free.x, free.y, free.x + w - 1, free.y + h - 1).some((c) => game.getBuildingAt(c.x, c.y))).toBe(true);
    const before = game.serialize();
    expect(game.redoLastAction().reasonMsg?.k).toBe('sim.err.redoBuilding');
    expect(game.serialize()).toBe(before);
  });

  it('araya zaman girince: para yetmezse yineleme bekler', () => {
    const { game, ax, ay } = city();
    place(game, 'hospital', spot(game, 'hospital', ax, ay)!);
    game.undoLastAction();
    game.state.money = 100;
    expect(game.redoLastAction().ok).toBe(false);
    expect(game.canRedo()).toBe(true);
    game.state.money = 9_000_000;
    expect(game.redoLastAction().ok).toBe(true);
  });
});
