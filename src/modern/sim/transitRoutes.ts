// Kentora — Toplu taşıma güzergâh, durak yakalama ve yolcu talebi (saf, deterministik).
//
// - Otobüs / tramvay: duraklar yol karosuna oturur, güzergâh gerçek yol ağı üzerinden
//   (tek yön kurallarına uyarak) bulunur. Tramvay otoyola giremez; kullandığı yollara ray döşenir.
// - Metro: duraklar yol/boş arsa üzerinde metro girişi olur, tünel duraklar arasında yeraltından geçer.
// - Tren: duraklar Şehir Tren Garı'na oturur, garlar arasına boş araziden demiryolu döşenir.
// - Vapur: duraklar Vapur İskelesi'nin önündeki suya oturur, güzergâh su üzerinden bulunur.

import { catRef } from '../i18n/catalogText';
import { msg, ref, translate, type TMsg, type TParams } from '../i18n/i18n';
import {
  roadCodeOnLayer,
  roadDirOnLayer,
  roadElevCodeOnLayer,
  roadElevLevel,
  roadLayerOnAxis,
  roadLevelsLinked,
  roadXAxis,
} from './roadElevation';
import {
  ROAD_TYPE_TO_CODE,
  TERRAIN_WATER,
  type ModernBuilding,
  type ModernCityState,
  type ModernGrid,
  type ModernTransitKind,
  type ModernTransitLine,
} from './types';

export interface TransitCell {
  x: number;
  y: number;
}

export type TransitStopCheck =
  | { ok: true; x: number; y: number; stationId?: number }
  | { ok: false; reason: string; reasonMsg?: TMsg };

export type TransitRouteResult =
  | {
      ok: true;
      /** Kapalı döngü: path[0] === ilk durak, son eleman yine ilk durak. */
      path: TransitCell[];
      /** Her durağın `path` içindeki indeksi. */
      stopPathIdx: number[];
      /** Döngü uzunluğu (karo). */
      length: number;
      /** Yeni döşenecek ray karosu (tren: demiryolu, tramvay: yol üstü ray). */
      newTrackCells: number;
    }
  | { ok: false; reason: string; reasonMsg?: TMsg; segment: number };

/** Başarısız durak/güzergâh sonucu: Türkçe gerekçe + çevrilebilir mesaj. */
function failMsg(key: string, params?: TParams): { ok: false; reason: string; reasonMsg: TMsg } {
  return { ok: false, reason: translate('tr', key, params), reasonMsg: msg(key, params) };
}

export const TRANSIT_KIND_NAMES_TR: Record<ModernTransitKind, string> = {
  bus: 'Otobüs Hattı',
  tram: 'Tramvay Hattı',
  metro: 'Metro Hattı',
  train: 'Tren Hattı',
  ferry: 'Vapur Hattı',
};

/** Durak yürüme mesafesi (karo) — yolcular yalnızca bu yarıçaptaki binalardan gelir. */
export const TRANSIT_WALK_RADIUS: Record<ModernTransitKind, number> = {
  bus: 6,
  tram: 6,
  metro: 8,
  train: 9,
  ferry: 7,
};

/** Araç başına yolcu kapasitesi. */
export const TRANSIT_VEHICLE_CAPACITY: Record<ModernTransitKind, number> = {
  bus: 40,
  tram: 90,
  metro: 220,
  train: 260,
  ferry: 120,
};

export const TRANSIT_UPKEEP_PER_VEHICLE: Record<ModernTransitKind, number> = {
  bus: 35,
  tram: 55,
  metro: 95,
  train: 85,
  ferry: 70,
};

export const TRANSIT_BASE_COST: Record<ModernTransitKind, number> = {
  bus: 600,
  tram: 1_400,
  metro: 3_200,
  train: 2_500,
  ferry: 1_800,
};

export const TRANSIT_STOP_COST: Record<ModernTransitKind, number> = {
  bus: 150,
  tram: 300,
  metro: 600,
  train: 500,
  ferry: 400,
};

/** Karo başına ray/tünel döşeme maliyeti. */
export const TRANSIT_TRACK_COST: Record<ModernTransitKind, number> = {
  bus: 0,
  tram: 45,
  metro: 70,
  train: 60,
  ferry: 0,
};

export const TRANSIT_MAX_VEHICLES = 16;

const CODE_ONEWAY = ROAD_TYPE_TO_CODE.road_2l_oneway;
const CODE_HIGHWAY = ROAD_TYPE_TO_CODE.highway;
const CODE_RAMP = ROAD_TYPE_TO_CODE.highway_ramp;
const DIR_DX: readonly number[] = [1, 0, -1, 0]; // 0:E, 1:S, 2:W, 3:N
const DIR_DY: readonly number[] = [0, 1, 0, -1];

function inBounds(grid: ModernGrid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < grid.w && y < grid.h;
}

export function isTransitCellUnlocked(grid: ModernGrid, x: number, y: number): boolean {
  if (!inBounds(grid, x, y)) return false;
  const ts = Math.max(1, grid.tileSize);
  const tx = Math.floor(x / ts);
  const ty = Math.floor(y / ts);
  return grid.unlockedTiles[ty * grid.tileCols + tx] === 1;
}

function roadElevAt(grid: ModernGrid, idx: number): number {
  return grid.roadElev ? grid.roadElev[idx] : 0;
}

/** Araç türü bu yol karosunu kullanabilir mi? */
export function transitCanUseRoad(kind: ModernTransitKind, code: number): boolean {
  if (code === 0) return false;
  if (kind === 'tram') return code !== CODE_HIGHWAY && code !== CODE_RAMP;
  return kind === 'bus';
}

function stopRoadOk(kind: ModernTransitKind, grid: ModernGrid, idx: number): boolean {
  const code = grid.road[idx];
  if (code === 0 || code === CODE_HIGHWAY || code === CODE_RAMP) return false;
  if (!transitCanUseRoad(kind, code)) return false;
  return roadElevAt(grid, idx) === 0;
}

function buildingAt(state: ModernCityState, idx: number): ModernBuilding | null {
  const id = state.grid.occ[idx];
  if (id < 0) return null;
  const bs = state.buildings;
  for (let i = 0; i < bs.length; i++) {
    if (bs[i].id === id) return bs[i];
  }
  return null;
}

function findStationNear(
  state: ModernCityState,
  defId: string,
  x: number,
  y: number,
  radius = 1,
): ModernBuilding | null {
  const { grid } = state;
  let best: ModernBuilding | null = null;
  let bestD = 1e9;
  for (let oy = -radius; oy <= radius; oy++) {
    for (let ox = -radius; ox <= radius; ox++) {
      const cx = x + ox;
      const cy = y + oy;
      if (!inBounds(grid, cx, cy)) continue;
      const b = buildingAt(state, cy * grid.w + cx);
      if (!b || b.defId !== defId) continue;
      const d = Math.abs(ox) + Math.abs(oy);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
  }
  return best;
}

function hasBuildingOfType(state: ModernCityState, defId: string): boolean {
  const bs = state.buildings;
  for (let i = 0; i < bs.length; i++) if (bs[i].defId === defId) return true;
  return false;
}

/** Tren durağının garda oturduğu peron karosu (gar ayak izinin ortası). */
export function stationPlatformCell(b: ModernBuilding): TransitCell {
  return { x: b.x + Math.floor((b.w - 1) / 2), y: b.y + Math.floor((b.h - 1) / 2) };
}

/**
 * Tıklanan karoyu hat türüne uygun durak konumuna yakalar (snap).
 * Başarısızsa oyuncuya gösterilecek net bir Türkçe gerekçe döner.
 */
export function snapTransitStop(
  state: ModernCityState,
  kind: ModernTransitKind,
  x: number,
  y: number,
): TransitStopCheck {
  const { grid } = state;
  const gx = Math.round(x);
  const gy = Math.round(y);
  if (!inBounds(grid, gx, gy)) {
    return failMsg('sim.err.stop.outOfBounds');
  }
  if (!isTransitCellUnlocked(grid, gx, gy)) {
    return failMsg('sim.err.stop.locked');
  }
  const label = ref(`sim.transit.stopKind.${kind}`);

  if (kind === 'bus' || kind === 'tram') {
    const order: ReadonlyArray<[number, number]> = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, -1],
      [1, -1],
      [-1, 1],
    ];
    let sawHighway = false;
    let sawElevated = false;
    let sawCrossing = false;
    for (let i = 0; i < order.length; i++) {
      const cx = gx + order[i][0];
      const cy = gy + order[i][1];
      if (!inBounds(grid, cx, cy) || !isTransitCellUnlocked(grid, cx, cy)) continue;
      const idx = cy * grid.w + cx;
      const code = grid.road[idx];
      if (code === 0) continue;
      if (code === CODE_HIGHWAY || code === CODE_RAMP) {
        sawHighway = true;
        continue;
      }
      if (roadElevAt(grid, idx) !== 0) {
        sawElevated = true;
        continue;
      }
      const rx = (grid as { roadX?: Uint8Array }).roadX;
      if (rx && rx[idx] > 0) {
        // Katlı kesişim karosu (üst/alt geçit): durak burada yolcu alamaz
        sawCrossing = true;
        continue;
      }
      if (stopRoadOk(kind, grid, idx)) return { ok: true, x: cx, y: cy };
    }
    if (sawHighway) {
      return failMsg('sim.err.stop.onHighway', { kind: label });
    }
    if (sawCrossing) {
      return failMsg('sim.err.stop.onCrossing', { kind: label });
    }
    if (sawElevated) {
      return failMsg('sim.err.stop.onElevated', { kind: label });
    }
    return failMsg('sim.err.stop.needRoad', { kind: label });
  }

  if (kind === 'metro') {
    const idx = gy * grid.w + gx;
    if (grid.terrain[idx] === TERRAIN_WATER) {
      return failMsg('sim.err.stop.metroOnWater');
    }
    const b = buildingAt(state, idx);
    if (b && b.defId !== 'metro_entrance' && b.defId !== 'power_pylon') {
      // Binaya tıklandıysa bitişik yol karosuna yakala
      for (let d = 0; d < 4; d++) {
        const cx = gx + DIR_DX[d];
        const cy = gy + DIR_DY[d];
        if (!inBounds(grid, cx, cy)) continue;
        const ni = cy * grid.w + cx;
        if (grid.road[ni] > 0 && roadElevAt(grid, ni) === 0 && grid.road[ni] !== CODE_HIGHWAY) {
          return { ok: true, x: cx, y: cy };
        }
      }
      return failMsg('sim.err.stop.metroOnBuilding');
    }
    if (grid.road[idx] === CODE_HIGHWAY || grid.road[idx] === CODE_RAMP) {
      return failMsg('sim.err.stop.metroOnHighway');
    }
    return { ok: true, x: gx, y: gy, stationId: b?.defId === 'metro_entrance' ? b.id : undefined };
  }

  if (kind === 'train') {
    const st = findStationNear(state, 'train_station', gx, gy);
    if (!st) {
      if (!hasBuildingOfType(state, 'train_station')) {
        return failMsg('sim.err.stop.trainNoStation', { station: catRef('bld', 'train_station') });
      }
      return failMsg('sim.err.stop.trainNeedStation', { station: catRef('bld', 'train_station') });
    }
    const p = stationPlatformCell(st);
    return { ok: true, x: p.x, y: p.y, stationId: st.id };
  }

  // Vapur
  // Suya tıklandıysa (yakalanmış durak) iskele 2 karo içinde olabilir
  const term =
    findStationNear(state, 'ferry_terminal', gx, gy, 1) ??
    (grid.terrain[gy * grid.w + gx] === TERRAIN_WATER ? findStationNear(state, 'ferry_terminal', gx, gy, 2) : null);
  if (!term) {
    if (!hasBuildingOfType(state, 'ferry_terminal')) {
      return failMsg('sim.err.stop.ferryNoPier', { pier: catRef('bld', 'ferry_terminal') });
    }
    return failMsg('sim.err.stop.ferryNeedPier', { pier: catRef('bld', 'ferry_terminal') });
  }
  // İskele ayak izinin çevresindeki tıklamaya en yakın su karosu
  let best: TransitCell | null = null;
  let bestD = 1e9;
  for (let yy = term.y - 2; yy <= term.y + term.h + 1; yy++) {
    for (let xx = term.x - 2; xx <= term.x + term.w + 1; xx++) {
      if (!inBounds(grid, xx, yy)) continue;
      if (grid.terrain[yy * grid.w + xx] !== TERRAIN_WATER) continue;
      // Önce iskeleye en yakın su, eşitlikte tıklamaya yakın olan
      const ddx = xx < term.x ? term.x - xx : xx >= term.x + term.w ? xx - (term.x + term.w - 1) : 0;
      const ddy = yy < term.y ? term.y - yy : yy >= term.y + term.h ? yy - (term.y + term.h - 1) : 0;
      const d = (ddx + ddy) * 100 + Math.abs(xx - gx) + Math.abs(yy - gy);
      if (d < bestD) {
        bestD = d;
        best = { x: xx, y: yy };
      }
    }
  }
  if (!best) {
    return failMsg('sim.err.stop.ferryNoWater', { pier: catRef('bld', 'ferry_terminal') });
  }
  return { ok: true, x: best.x, y: best.y, stationId: term.id };
}

// --- Yol bulucu (küçük ikili yığınlı A*) ---

class MinHeap {
  nodes: number[] = [];
  keys: number[] = [];
  get size(): number {
    return this.nodes.length;
  }
  push(n: number, k: number): void {
    const nodes = this.nodes;
    const keys = this.keys;
    let i = nodes.length;
    nodes.push(n);
    keys.push(k);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] < k || (keys[p] === k && nodes[p] <= n)) break;
      nodes[i] = nodes[p];
      keys[i] = keys[p];
      i = p;
    }
    nodes[i] = n;
    keys[i] = k;
  }
  pop(): number {
    const nodes = this.nodes;
    const keys = this.keys;
    const top = nodes[0];
    const lastN = nodes.pop()!;
    const lastK = keys.pop()!;
    const len = nodes.length;
    if (len > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= len) break;
        if (c + 1 < len && (keys[c + 1] < keys[c] || (keys[c + 1] === keys[c] && nodes[c + 1] < nodes[c]))) c++;
        if (keys[c] > lastK || (keys[c] === lastK && nodes[c] >= lastN)) break;
        nodes[i] = nodes[c];
        keys[i] = keys[c];
        i = c;
      }
      nodes[i] = lastN;
      keys[i] = lastK;
    }
    return top;
  }
}

interface SearchScratch {
  g: Float64Array;
  parent: Int32Array;
  stamp: Uint32Array;
  closed: Uint32Array;
  cur: number;
}

function makeScratch(len: number): SearchScratch {
  return {
    g: new Float64Array(len),
    parent: new Int32Array(len),
    stamp: new Uint32Array(len),
    closed: new Uint32Array(len),
    cur: 0,
  };
}

type StepCostFn = (fromIdx: number, toIdx: number, dir: number) => number; // <0 = geçilemez

function astar4(
  grid: ModernGrid,
  sc: SearchScratch,
  start: TransitCell,
  goal: TransitCell,
  stepCost: StepCostFn,
  minStep: number,
  turnPenalty: number,
): TransitCell[] | null {
  const { w } = grid;
  const sIdx = start.y * w + start.x;
  const gIdx = goal.y * w + goal.x;
  if (sIdx === gIdx) return [{ x: start.x, y: start.y }];
  sc.cur++;
  const stamp = sc.cur;
  const heap = new MinHeap();
  sc.stamp[sIdx] = stamp;
  sc.g[sIdx] = 0;
  sc.parent[sIdx] = -1;
  heap.push(sIdx, 0);
  let expanded = 0;
  const limit = grid.w * grid.h * 2;
  while (heap.size > 0) {
    const u = heap.pop();
    if (sc.closed[u] === stamp) continue;
    sc.closed[u] = stamp;
    if (u === gIdx) {
      const out: TransitCell[] = [];
      let c = u;
      while (c !== -1) {
        const cx = c % w;
        out.push({ x: cx, y: (c - cx) / w });
        c = sc.parent[c];
      }
      out.reverse();
      return out;
    }
    if (++expanded > limit) return null;
    const ux = u % w;
    const uy = (u - ux) / w;
    const pu = sc.parent[u];
    let prevDir = -1;
    if (pu >= 0) {
      const px = pu % w;
      const py = (pu - px) / w;
      prevDir = ux > px ? 0 : uy > py ? 1 : ux < px ? 2 : 3;
    }
    for (let d = 0; d < 4; d++) {
      const nx = ux + DIR_DX[d];
      const ny = uy + DIR_DY[d];
      if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) continue;
      const v = ny * w + nx;
      if (sc.closed[v] === stamp) continue;
      const c = stepCost(u, v, d);
      if (c < 0) continue;
      const ng = sc.g[u] + c + (prevDir >= 0 && prevDir !== d ? turnPenalty : 0);
      if (sc.stamp[v] !== stamp || ng < sc.g[v]) {
        sc.stamp[v] = stamp;
        sc.g[v] = ng;
        sc.parent[v] = u;
        const hh = (Math.abs(goal.x - nx) + Math.abs(goal.y - ny)) * minStep;
        heap.push(v, ng + hh);
      }
    }
  }
  return null;
}

/**
 * Kot/katman duyarlı yol bölümü: düğüm = hücre + katman·len. Katlı kesişimde her katman yalnızca kendi
 * ekseninde ilerler; 1 kademeden fazla kot farkı bağlanmaz (üst geçitten alttaki yola inilemez).
 * Duraklar daima zemin (ana) katmandadır.
 */
function roadSegment(
  state: ModernCityState,
  kind: ModernTransitKind,
  a: TransitCell,
  b: TransitCell,
): TransitCell[] | null {
  const { grid } = state;
  const { w, h } = grid;
  const len = w * h;
  const roadX = (grid as { roadX?: Uint8Array }).roadX;
  const sIdx = a.y * w + a.x;
  const gIdx = b.y * w + b.x;
  if (sIdx === gIdx) return [{ x: a.x, y: a.y }];
  const g = new Float64Array(len * 2).fill(Infinity);
  const parent = new Int32Array(len * 2).fill(-1);
  const closed = new Uint8Array(len * 2);
  const heap = new MinHeap();
  g[sIdx] = 0;
  heap.push(sIdx, 0);
  while (heap.size > 0) {
    const u = heap.pop();
    if (closed[u]) continue;
    closed[u] = 1;
    const uCell = u >= len ? u - len : u;
    const uLayer = u >= len ? 1 : 0;
    if (u === gIdx) {
      const out: TransitCell[] = [];
      let c = u;
      while (c !== -1) {
        const cc = c >= len ? c - len : c;
        const cx = cc % w;
        out.push({ x: cx, y: (cc - cx) / w });
        c = parent[c];
      }
      out.reverse();
      return out;
    }
    const ux = uCell % w;
    const uy = (uCell - ux) / w;
    const uCode = roadCodeOnLayer(grid, uCell, uLayer);
    const uOneWay = uCode === CODE_ONEWAY || uCode === CODE_RAMP;
    const uForbid = uOneWay ? ((roadDirOnLayer(grid, uCell, uLayer) + 2) & 3) : -1;
    const uLevel = roadElevLevel(roadElevCodeOnLayer(grid, uCell, uLayer));
    const uCross = roadX !== undefined && roadX[uCell] > 0;
    const uAxisOnly = uCross
      ? uLayer === 1
        ? roadXAxis(grid.roadXMeta[uCell])
        : 1 - roadXAxis(grid.roadXMeta[uCell])
      : -1;
    const pu = parent[u];
    let prevDir = -1;
    if (pu >= 0) {
      const pc = pu >= len ? pu - len : pu;
      const px = pc % w;
      const py = (pc - px) / w;
      prevDir = ux > px ? 0 : uy > py ? 1 : ux < px ? 2 : 3;
    }
    for (let d = 0; d < 4; d++) {
      if (d === uForbid) continue;
      const dAxis = d & 1;
      if (uAxisOnly >= 0 && dAxis !== uAxisOnly) continue;
      const nx = ux + DIR_DX[d];
      const ny = uy + DIR_DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const vCell = ny * w + nx;
      const vLayer = roadLayerOnAxis(grid, vCell, dAxis);
      if (vLayer < 0) continue;
      const v = vLayer === 1 ? vCell + len : vCell;
      if (closed[v]) continue;
      const vCode = roadCodeOnLayer(grid, vCell, vLayer);
      if (!transitCanUseRoad(kind, vCode)) continue;
      const vLevel = roadElevLevel(roadElevCodeOnLayer(grid, vCell, vLayer));
      if (vLevel !== uLevel && !roadLevelsLinked(uLevel, grid.height[uCell], vLevel, grid.height[vCell])) continue;
      if ((vCode === CODE_ONEWAY || vCode === CODE_RAMP) && d === ((roadDirOnLayer(grid, vCell, vLayer) + 2) & 3)) {
        continue;
      }
      const step = vCode === CODE_HIGHWAY ? 0.7 : vCode === CODE_RAMP ? 0.8 : 1;
      const ng = g[u] + step + (prevDir >= 0 && prevDir !== d ? 0.35 : 0);
      if (ng < g[v]) {
        g[v] = ng;
        parent[v] = u;
        heap.push(v, ng + (Math.abs(b.x - nx) + Math.abs(b.y - ny)) * 0.7);
      }
    }
  }
  return null;
}

function railSegment(
  state: ModernCityState,
  sc: SearchScratch,
  a: TransitCell,
  b: TransitCell,
  existingRail: Uint8Array,
): TransitCell[] | null {
  const { grid } = state;
  const { w, terrain, road, occ } = grid;
  const aOcc = occ[a.y * w + a.x];
  const bOcc = occ[b.y * w + b.x];
  return astar4(
    grid,
    sc,
    a,
    b,
    (_u, v) => {
      if (terrain[v] === TERRAIN_WATER) return -1;
      const vx = v % w;
      if (!isTransitCellUnlocked(grid, vx, (v - vx) / w)) return -1;
      const o = occ[v];
      if (o >= 0 && o !== aOcc && o !== bOcc) {
        const bb = buildingAt(state, v);
        if (!bb || bb.defId !== 'power_pylon') return -1;
      }
      if (existingRail[v]) return 0.55;
      const rc = road[v];
      if (rc > 0 && roadElevAt(grid, v) !== 0) {
        // Viyadük altından / tünel üstünden geçer: hemzemin geçit yok
        return 1.05;
      }
      if (rc > 0) {
        // Otoyolu hemzemin geçemez (köprü/tünel ise geçebilir)
        if ((rc === CODE_HIGHWAY || rc === CODE_RAMP) && roadElevAt(grid, v) === 0) return -1;
        return 3.2; // hemzemin geçit — mümkün olduğunca az
      }
      return 1;
    },
    0.55,
    0.6,
  );
}

function waterSegment(state: ModernCityState, sc: SearchScratch, a: TransitCell, b: TransitCell): TransitCell[] | null {
  const { grid } = state;
  const { terrain } = grid;
  return astar4(grid, sc, a, b, (_u, v) => (terrain[v] === TERRAIN_WATER ? 1 : -1), 1, 0.25);
}

/** Metro tüneli: duraklar arasında düz (Bresenham) yeraltı hattı. */
function tunnelSegment(a: TransitCell, b: TransitCell): TransitCell[] {
  const out: TransitCell[] = [];
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  out.push({ x, y });
  while (x !== b.x || y !== b.y) {
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
    out.push({ x, y });
  }
  return out;
}

/** Mevcut tren hatlarının ray karoları (döşenmiş demiryolu). */
export function buildRailMask(state: ModernCityState, excludeLineId = -1): Uint8Array {
  const { w, h } = state.grid;
  const mask = new Uint8Array(w * h);
  const lines = state.transitLines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind !== 'train' || l.id === excludeLineId || !l.path) continue;
    for (let k = 0; k < l.path.length; k++) {
      const p = l.path[k];
      if (p.x >= 0 && p.y >= 0 && p.x < w && p.y < h) mask[p.y * w + p.x] = 1;
    }
  }
  return mask;
}

function buildTramMask(state: ModernCityState): Uint8Array {
  const { w, h } = state.grid;
  const mask = new Uint8Array(w * h);
  const lines = state.transitLines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind !== 'tram' || !l.path) continue;
    for (let k = 0; k < l.path.length; k++) {
      const p = l.path[k];
      if (p.x >= 0 && p.y >= 0 && p.x < w && p.y < h) mask[p.y * w + p.x] = 1;
    }
  }
  return mask;
}

/** Hücre bir tren hattının demiryolu üzerinde mi? (bina yerleşimini engellemek için) */
export function isRailTrackCell(state: ModernCityState, x: number, y: number): boolean {
  const lines = state.transitLines;
  if (!lines) return false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind !== 'train' || !l.path) continue;
    const p = l.path;
    for (let k = 0; k < p.length; k++) {
      if (p[k].x === x && p[k].y === y) return true;
    }
  }
  return false;
}

/** Güzergâh bölümü bulunamadığında gösterilecek çevrilebilir mesaj ("Durak 1 → Durak 2: …"). */
export function segmentFailMsg(kind: ModernTransitKind, segFrom: number, segTo: number): TMsg {
  const params = { a: String(segFrom + 1), b: String(segTo + 1) };
  switch (kind) {
    case 'bus':
    case 'tram':
    case 'train':
    case 'ferry':
      return msg(`sim.err.route.${kind}`, params);
    default:
      return msg('sim.err.route.generic', params);
  }
}

function segmentFailReason(kind: ModernTransitKind, segFrom: number, segTo: number): string {
  const m = segmentFailMsg(kind, segFrom, segTo);
  return translate('tr', m.k, m.p);
}

/**
 * Durak listesinden kapalı döngü güzergâh hesaplar (son duraktan ilk durağa geri döner).
 * Her bölüm aracın gerçekten kullanabileceği altyapıyı izler.
 */
export function computeTransitRoute(
  state: ModernCityState,
  kind: ModernTransitKind,
  stops: ReadonlyArray<TransitCell>,
  opts: { excludeLineId?: number; openEnded?: boolean } = {},
): TransitRouteResult {
  if (stops.length < 2) {
    return { ...failMsg('sim.err.transit.minStops'), segment: -1 };
  }
  const { grid } = state;
  const sc = makeScratch(grid.w * grid.h);
  const railMask = kind === 'train' ? buildRailMask(state, opts.excludeLineId ?? -1) : null;
  const n = stops.length;
  const segCount = opts.openEnded ? n - 1 : n;
  const path: TransitCell[] = [];
  const stopPathIdx: number[] = [];
  for (let i = 0; i < segCount; i++) {
    const a = stops[i];
    const b = stops[(i + 1) % n];
    let seg: TransitCell[] | null;
    if (kind === 'bus' || kind === 'tram') seg = roadSegment(state, kind, a, b);
    else if (kind === 'train') seg = railSegment(state, sc, a, b, railMask!);
    else if (kind === 'ferry') seg = waterSegment(state, sc, a, b);
    else seg = tunnelSegment(a, b);
    if (!seg || seg.length === 0) {
      return {
        ok: false,
        reason: segmentFailReason(kind, i, (i + 1) % n),
        reasonMsg: segmentFailMsg(kind, i, (i + 1) % n),
        segment: i,
      };
    }
    if (i === 0) {
      stopPathIdx.push(0);
      for (let k = 0; k < seg.length; k++) path.push(seg[k]);
    } else {
      stopPathIdx.push(path.length - 1);
      for (let k = 1; k < seg.length; k++) path.push(seg[k]);
    }
  }
  if (opts.openEnded) stopPathIdx.push(path.length - 1);

  let length = 0;
  for (let i = 1; i < path.length; i++) {
    length += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  }

  let newTrackCells = 0;
  if (kind === 'train' || kind === 'tram' || kind === 'metro') {
    const existing = kind === 'train' ? railMask! : kind === 'tram' ? buildTramMask(state) : null;
    const seen = new Set<number>();
    for (let i = 0; i < path.length; i++) {
      const idx = path[i].y * grid.w + path[i].x;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (!existing || !existing[idx]) newTrackCells++;
    }
  }

  return { ok: true, path, stopPathIdx, length, newTrackCells };
}

export function transitLineCost(kind: ModernTransitKind, stopCount: number, newTrackCells: number): number {
  return TRANSIT_BASE_COST[kind] + stopCount * TRANSIT_STOP_COST[kind] + newTrackCells * TRANSIT_TRACK_COST[kind];
}

export function defaultVehicleCount(kind: ModernTransitKind, stopCount: number, routeLength: number): number {
  const perVeh = kind === 'metro' || kind === 'train' ? 26 : kind === 'ferry' ? 30 : 14;
  return Math.max(2, Math.min(12, stopCount + Math.floor(routeLength / perVeh)));
}

// --- Güzergâh tazeleme (yol yıkılırsa / gar kaldırılırsa hat "kesik" olur) ---

function roadSignature(grid: ModernGrid): number {
  let h = 2166136261;
  const { road, roadDir } = grid;
  for (let i = 0; i < road.length; i++) {
    const c = road[i];
    if (c === 0) continue;
    h = Math.imul(h ^ (i * 7 + c), 16777619);
    if (c === CODE_ONEWAY || c === CODE_RAMP) h = Math.imul(h ^ roadDir[i], 16777619);
    if (grid.roadElev && grid.roadElev[i] !== 0) h = Math.imul(h ^ (grid.roadElev[i] + 11), 16777619);
  }
  const rx = (grid as { roadX?: Uint8Array }).roadX;
  if (rx) {
    for (let i = 0; i < rx.length; i++) {
      if (rx[i] === 0) continue;
      h = Math.imul(h ^ (i * 13 + rx[i]), 16777619);
      h = Math.imul(h ^ grid.roadXMeta[i], 16777619);
    }
  }
  return h >>> 0;
}

function stationStillThere(state: ModernCityState, defId: string, cell: TransitCell): boolean {
  const { grid } = state;
  if (defId === 'ferry_terminal') {
    return findStationNear(state, defId, cell.x, cell.y, 2) !== null;
  }
  const b = buildingAt(state, cell.y * grid.w + cell.x);
  return Boolean(b && b.defId === defId);
}

/**
 * Hatların güzergâhlarını mevcut altyapıya göre tazeler.
 * Otobüs/tramvay yolları değişince yeniden hesaplanır; bağlantı koparsa hat `broken` olur.
 * Döndürülen değer: herhangi bir hattın güzergâhı değişti mi?
 */
export function refreshTransitRoutes(state: ModernCityState): boolean {
  const lines = state.transitLines;
  if (!lines || lines.length === 0) return false;
  const sig = roadSignature(state.grid);
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.stops || line.stops.length < 2) continue;
    const prevBroken = line.broken ?? null;
    if (line.kind === 'bus' || line.kind === 'tram') {
      if (line.path && line.roadSig === sig && !line.broken) continue;
      const res = computeTransitRoute(state, line.kind, line.stops, { excludeLineId: line.id });
      line.roadSig = sig;
      if (res.ok) {
        const samePath =
          line.path !== undefined &&
          line.path.length === res.path.length &&
          line.path.every((p, k) => p.x === res.path[k].x && p.y === res.path[k].y);
        if (!samePath) {
          line.path = res.path;
          line.stopPathIdx = res.stopPathIdx;
          line.routeLength = Math.round(res.length * 10) / 10;
          line.routeRev = (line.routeRev ?? 0) + 1;
          changed = true;
        }
        line.broken = undefined;
        line.brokenMsg = undefined;
      } else {
        line.broken = res.reason;
        line.brokenMsg = res.reasonMsg;
      }
    } else if (line.kind === 'train' || line.kind === 'ferry') {
      const defId = line.kind === 'train' ? 'train_station' : 'ferry_terminal';
      let missing = -1;
      for (let s = 0; s < line.stops.length; s++) {
        if (!stationStillThere(state, defId, line.stops[s])) {
          missing = s;
          break;
        }
      }
      if (!line.path) {
        const res = computeTransitRoute(state, line.kind, line.stops, { excludeLineId: line.id });
        if (res.ok) {
          line.path = res.path;
          line.stopPathIdx = res.stopPathIdx;
          line.routeLength = Math.round(res.length * 10) / 10;
          line.routeRev = (line.routeRev ?? 0) + 1;
          changed = true;
        }
      }
      const brokenMsg =
        missing >= 0
          ? msg('sim.err.transit.stationGone', {
              n: String(missing + 1),
              station: catRef('bld', line.kind === 'train' ? 'train_station' : 'ferry_terminal'),
            })
          : undefined;
      line.broken = brokenMsg ? translate('tr', brokenMsg.k, brokenMsg.p) : undefined;
      line.brokenMsg = brokenMsg;
    } else if (!line.path) {
      const res = computeTransitRoute(state, line.kind, line.stops);
      if (res.ok) {
        line.path = res.path;
        line.stopPathIdx = res.stopPathIdx;
        line.routeLength = Math.round(res.length * 10) / 10;
        line.routeRev = (line.routeRev ?? 0) + 1;
        changed = true;
      }
    }
    if ((line.broken ?? null) !== prevBroken) changed = true;
  }
  return changed;
}

// --- Yolcu talebi (yürüme mesafesi + hizmet sıklığı + kapasite) ---

export interface TransitDemand {
  /** Kapasite sınırı uygulanmadan önceki aylık talep. */
  demand: number;
  /** Aylık taşıma kapasitesi. */
  capacity: number;
  /** Yürüme mesafesindeki sakin + çalışan. */
  catchment: number;
}

export function computeTransitDemand(state: ModernCityState, line: ModernTransitLine): TransitDemand {
  const stops = line.stops;
  if (!stops || stops.length < 2 || line.broken) return { demand: 0, capacity: 0, catchment: 0 };
  const R = TRANSIT_WALK_RADIUS[line.kind] ?? 6;
  const R2 = R * R;
  let resNear = 0;
  let jobNear = 0;
  const bs = state.buildings;
  for (let bi = 0; bi < bs.length; bi++) {
    const b = bs[bi];
    if (b.construction < 1 || b.zone === 'none') continue;
    const bx = b.x + b.w * 0.5;
    const by = b.y + b.h * 0.5;
    let best = 1e9;
    for (let si = 0; si < stops.length; si++) {
      const dx = bx - (stops[si].x + 0.5);
      const dy = by - (stops[si].y + 0.5);
      const d2 = dx * dx + dy * dy;
      if (d2 < best) best = d2;
    }
    if (best > R2) continue;
    // Durağa yakın olanlar daha çok yürür
    const walk = 1 - 0.45 * (Math.sqrt(best) / R);
    if (b.zone === 'res_low' || b.zone === 'res_high') {
      resNear += (b.occupants + b.workers) * walk;
    } else {
      jobNear += (b.occupants + b.workers) * walk;
    }
  }
  const catchment = resNear + jobNear;
  // Hem konut hem iş yeri bağlayan hat daha çok yolcu çeker
  const hi = Math.max(resNear, jobNear);
  const lo = Math.min(resNear, jobNear);
  const balance = hi > 0 ? 0.62 + 0.38 * Math.min(1, lo / (0.5 * hi)) : 0.62;

  const loopLen = Math.max(4, line.routeLength ?? estimateStraightLength(stops));
  const vehicles = Math.max(1, line.vehicleCount);
  const tilesPerVehicle = loopLen / vehicles;
  const fastMode = line.kind === 'metro' || line.kind === 'train';
  const frequency = Math.max(0.4, Math.min(1.15, 1.22 - tilesPerVehicle / (fastMode ? 110 : 60)));
  const modeShare =
    line.kind === 'metro'
      ? 0.55
      : line.kind === 'train'
        ? 0.48
        : line.kind === 'tram'
          ? 0.42
          : line.kind === 'ferry'
            ? 0.36
            : 0.32;
  const demand = catchment * modeShare * balance * frequency + stops.length * 14;
  const speedFactor = fastMode ? 2.2 : line.kind === 'ferry' ? 0.8 : 1;
  const tripsPerMonth = Math.max(2, Math.min(60, (900 * speedFactor) / loopLen));
  const capacity = vehicles * (TRANSIT_VEHICLE_CAPACITY[line.kind] ?? 40) * tripsPerMonth;
  return { demand, capacity, catchment: Math.round(catchment) };
}

function estimateStraightLength(stops: ReadonlyArray<TransitCell>): number {
  let len = 0;
  for (let i = 0; i < stops.length; i++) {
    const a = stops[i];
    const b = stops[(i + 1) % stops.length];
    len += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
  }
  return len;
}
