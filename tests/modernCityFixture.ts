// Test yardımcısı: elektriği, suyu, kanalizasyonu, hizmetleri ve imarı olan sıradan bir şehir kurar.
import { BUILDING_CATALOG } from '../src/modern/sim/catalog';
import { ModernGame } from '../src/modern/sim/modernGame';
import type { ModernBuildingId, ModernMapId, ModernZoneType } from '../src/modern/sim/types';

export interface Cell {
  x: number;
  y: number;
}

export interface FixtureCity {
  game: ModernGame;
  ax: number;
  ay: number;
  pump: Cell;
  outfall: Cell;
}

export interface FixtureOptions {
  seed?: number;
  map?: ModernMapId;
  /** İtfaiye + karakol kurulsun mu? */
  safety?: boolean;
  /** Pompa–deşarj arası hedef uzaklık (karo). */
  outfallDist?: number;
  buildings?: ReadonlyArray<{ id: ModernBuildingId; dx: number; dy: number }>;
}

export function line(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const out: Cell[] = [];
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0;
    out.push({ x: Math.round(x0 + (x1 - x0) * t), y: Math.round(y0 + (y1 - y0) * t) });
  }
  return out;
}

export function rect(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const out: Cell[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
}

function must(r: { ok: boolean; reason?: string }, what: string): void {
  if (!r.ok) throw new Error(`fikstür: ${what} → ${r.reason ?? '?'}`);
}

export function buildCity(opt: FixtureOptions = {}): FixtureCity {
  const g = ModernGame.create(opt.map ?? 'marmar_koyu', opt.seed ?? 77, { startMoney: 260000, unlockAll: true });
  const { x: ax, y: ay } = g.state.externals.starterAnchor;
  for (const dy of [6, 12, 18, 24]) must(g.placeRoadCells(line(ax - 12, ay + dy, ax + 12, ay + dy), 'road_2l'), 'yol');
  for (const dx of [-12, 0, 12]) must(g.placeRoadCells(line(ax + dx, ay, ax + dx, ay + 24), 'road_2l'), 'yol');
  must(g.placeRoadCells(line(ax + 12, ay, ax + 22, ay), 'road_2l'), 'yol');
  must(g.placeBuilding('coal_plant', ax + 16, ay - 3), 'santral');
  must(g.placeBuilding('wind_turbine', ax + 20, ay - 3), 'türbin');
  for (let i = 0; i < 4; i++) {
    must(g.placeBuilding('wind_turbine', ax + 20 + i * 3, ay + 5), 'türbin');
    g.placePowerLine(line(ax + 16, ay + 6, ax + 20 + i * 3, ay + 5));
  }

  const gr = g.state.grid;
  const spots: Cell[] = [];
  for (let y = gr.tileSize + 1; y < gr.tileSize * 3 - 3; y++) {
    for (let x = gr.tileSize + 1; x < gr.tileSize * 3 - 3; x++) {
      if (g.canPlaceBuilding('water_pump', x, y).ok) spots.push({ x, y });
    }
  }
  const pump = spots[0];
  must(g.placeBuilding('water_pump', pump.x, pump.y), 'pompa');
  const want = opt.outfallDist ?? 16;
  const dist = (s: Cell): number => Math.hypot(s.x - pump.x, s.y - pump.y);
  const outfall = spots
    .filter((s) => dist(s) >= 3 && g.canPlaceBuilding('sewage_outfall', s.x, s.y).ok)
    .sort((a, b) => Math.abs(dist(a) - want) - Math.abs(dist(b) - want))[0];
  must(g.placeBuilding('sewage_outfall', outfall.x, outfall.y), 'deşarj');

  g.placePowerLine(line(ax + 16, ay - 3, ax + 16, ay + 6));
  g.placePowerLine(line(ax + 16, ay + 6, ax - 12, ay + 6));
  g.placePowerLine(line(ax, ay + 6, pump.x, ay + 6));
  g.placePowerLine(line(pump.x, ay + 6, pump.x, pump.y));
  g.placePowerLine(line(pump.x, pump.y, outfall.x, outfall.y));
  g.placePipeLine(line(pump.x, pump.y, outfall.x, outfall.y));
  g.placePipeLine(line(pump.x, pump.y, pump.x, ay + 6));
  g.placePipeLine(line(pump.x, ay + 6, ax, ay + 6));
  for (const dy of [2, 9, 15, 21]) g.placePipeLine(line(ax - 12, ay + dy, ax + 12, ay + dy));
  g.placePipeLine(line(ax, ay - 2, ax, ay + 25));

  must(g.placeBuilding('clinic', ax - 10, ay - 3), 'klinik');
  if (opt.safety ?? true) {
    must(g.placeBuilding('fire_station', ax - 7, ay - 3), 'itfaiye');
    must(g.placeBuilding('police_station', ax - 4, ay - 3), 'karakol');
  }
  must(g.placeBuilding('elementary_school', ax + 3, ay - 3), 'okul');
  must(g.placeBuilding('garbage_depot', ax + 16, ay + 2), 'çöp');
  for (const b of opt.buildings ?? []) must(g.placeBuilding(b.id, ax + b.dx, ay + b.dy), b.id);

  const zone = (a: number, b: number, c: number, d: number, z: ModernZoneType): void => {
    g.paintZoneCells(rect(ax + a, ay + b, ax + c, ay + d), z);
  };
  zone(-11, 1, -1, 5, 'res_low');
  zone(-11, 7, -1, 11, 'res_low');
  zone(1, 1, 11, 5, 'com_low');
  zone(1, 7, 11, 11, 'ind');
  zone(-11, 13, -1, 17, 'res_low');
  zone(1, 13, 11, 17, 'res_low');
  return { game: g, ax, ay, pump, outfall };
}

/** Yalnız dönel kavşaklardan ve viyadükten ulaşılan doğu mahallesi; viyadük karolarını ve kavşakları döndürür. */
export function addViaductDistrict(c: FixtureCity): { deck: Cell[]; rings: Cell[]; zone: Cell[] } {
  const { game: g, ax, ay } = c;
  const y = ay + 18;
  const deck = line(ax + 14, y, ax + 24, y);
  must(g.placeRoadCells(line(ax + 24, y, ax + 32, y), 'road_2l'), 'doğu yolu');
  must(g.placeRoadCells(line(ax + 12, y, ax + 14, y), 'road_2l'), 'bağlantı');
  must(g.placeRoadCells(line(ax + 19, y - 4, ax + 19, y + 4), 'road_2l'), 'alt yol');
  must(g.placeRoadCells(deck, 'road_2l', undefined, { level: 2, auto: true }), 'viyadük');
  g.placePipeLine(line(ax + 12, ay + 15, ax + 32, ay + 15));
  g.placePowerLine(line(ax + 16, ay + 6, ax + 27, y - 3));
  must(g.placeBuilding('taxi_depot', ax + 28, y - BUILDING_CATALOG.taxi_depot.h), 'taksi durağı');
  const zone = rect(ax + 26, y + 1, ax + 32, y + 3);
  g.paintZoneCells(zone, 'res_low');
  const rings: Cell[] = [];
  for (const dx of [0, 12]) for (const dy of [6, 12, 18]) rings.push({ x: ax + dx, y: ay + dy });
  for (const r of rings) must(g.setIntersectionConfig(r.x, r.y, { mode: 'roundabout' }), 'dönel kavşak');
  return { deck, rings, zone };
}
