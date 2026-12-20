// Kentora — Yol kotları (köprü / viyadük / tünel), katlı kesişimler ve otomatik rampa planlayıcı.
//
// Kot kodlaması (grid.roadElev, eski kayıtlarla geriye uyumlu):
//   0 → zemin (kot 0)        1 → +1 (eski "viyadük")      2 → −1 tünel (eski "tünel")
//   3 → +2                   4 → +3                       5 → +4
//
// Katlı kesişim katmanı (grid.roadX + grid.roadXMeta):
//   Bir karoda iki yol üst üste geçebilir. Ana katman (road/roadDir/roadElev) her zaman zemin yolunu
//   (varsa) taşır; ikinci katman (roadX) farklı kottaki köprü/tünel yolunu taşır ve yalnızca kendi
//   ekseni boyunca bağlanır. Ana katman bu karoda dik eksene kısıtlanır — böylece üst geçit ile alttaki
//   yol kavşak oluşturmaz.
//
// Bağlantı kuralı: komşu iki yol karosu (adımın ekseninde kullanılan katmanları) en fazla 1 kademe
// kot farkındaysa bağlanır (rampa); +2 viyadük zemin yolunun yanından geçerken bağlanmaz.

import { ROAD_CATALOG } from './catalog';
import {
  ROAD_CODE_TO_TYPE,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  type ModernGrid,
  type ModernRoadElevation,
  type ModernRoadType,
} from './types';

export const ROAD_LEVEL_MIN = -1;
export const ROAD_LEVEL_MAX = 4;
/** Bir kot kademesinin yükseklik haritası birimi karşılığı (grid.height 0..255). */
export const ROAD_LEVEL_HEIGHT_UNITS = 8;
/** Zemin yolunun karo başına tırmanabileceği/inebileceği en fazla yükseklik birimi. */
export const ROAD_MAX_GROUND_SLOPE = 8;
/** Bu kadar birimlik dolgu/yarma zemin yolunda tolere edilir (viyadüğe gerek yok). */
const ROAD_CUT_FILL_TOLERANCE = 4;
/** Ekranda bir kot kademesinin piksel karşılığı (2:1 izometrik). */
export const ROAD_LEVEL_PX = 14;
export const ROAD_MAX_LIFT_PX = ROAD_LEVEL_MAX * ROAD_LEVEL_PX;
/** Elektrik hattı: direksiz (su üstü) en uzun açıklık (karo). */
export const POWER_MAX_WATER_SPAN = 9;

const LEVEL_TO_CODE: Record<number, ModernRoadElevation> = { [-1]: 2, 0: 0, 1: 1, 2: 3, 3: 4, 4: 5 };
const CODE_TO_LEVEL: readonly number[] = [0, 1, -1, 2, 3, 4];

export function roadElevLevel(code: number): number {
  return CODE_TO_LEVEL[code] ?? 0;
}

export function roadElevCode(level: number): ModernRoadElevation {
  const l = Math.max(ROAD_LEVEL_MIN, Math.min(ROAD_LEVEL_MAX, Math.round(level)));
  return LEVEL_TO_CODE[l] ?? 0;
}

export function isElevatedRoadCode(code: number): boolean {
  return code === 1 || code >= 3;
}

export function isTunnelRoadCode(code: number): boolean {
  return code === 2;
}

/** Kot kodunun zeminden piksel yüksekliği (tünel 0). */
export function roadElevLiftPx(code: number): number {
  const l = roadElevLevel(code);
  return l > 0 ? l * ROAD_LEVEL_PX : 0;
}

export function roadLevelLabel(level: number, overWater = false): string {
  if (level < 0) return 'Tünel −1';
  if (level === 0) return 'Zemin';
  return overWater ? `Köprü +${level}` : `Yükseltilmiş +${level}`;
}

// --- İkinci (katlı kesişim) katmanı ---

export const AXIS_EW = 0;
export const AXIS_NS = 1;
const XMETA_ELEV_MASK = 7;
const XMETA_AXIS_BIT = 8;
const XMETA_DIR_SHIFT = 4;

export function packRoadXMeta(elevCode: number, axis: number, dir: number): number {
  return (elevCode & XMETA_ELEV_MASK) | (axis === AXIS_NS ? XMETA_AXIS_BIT : 0) | ((dir & 3) << XMETA_DIR_SHIFT);
}

export function roadXElevCode(meta: number): number {
  return meta & XMETA_ELEV_MASK;
}

export function roadXAxis(meta: number): number {
  return meta & XMETA_AXIS_BIT ? AXIS_NS : AXIS_EW;
}

export function roadXDir(meta: number): number {
  return (meta >> XMETA_DIR_SHIFT) & 3;
}

function gridRoadX(grid: ModernGrid): Uint8Array | undefined {
  return (grid as { roadX?: Uint8Array }).roadX;
}

export function hasRoadCrossing(grid: ModernGrid, idx: number): boolean {
  const rx = gridRoadX(grid);
  return !!rx && rx[idx] > 0;
}

/**
 * `axis` boyunca hareket eden bir araç için `idx` karosunda kullanılan katman:
 * 0 = ana katman, 1 = katlı kesişim katmanı, −1 = yol yok.
 */
export function roadLayerOnAxis(grid: ModernGrid, idx: number, axis: number): number {
  const rx = gridRoadX(grid);
  if (rx && rx[idx] > 0) {
    return roadXAxis(grid.roadXMeta[idx]) === axis ? 1 : 0;
  }
  return grid.road[idx] > 0 ? 0 : -1;
}

export function roadCodeOnLayer(grid: ModernGrid, idx: number, layer: number): number {
  if (layer === 1) return gridRoadX(grid)?.[idx] ?? 0;
  if (layer === 0) return grid.road[idx];
  return 0;
}

export function roadElevCodeOnLayer(grid: ModernGrid, idx: number, layer: number): number {
  if (layer === 1) return roadXElevCode(grid.roadXMeta[idx]);
  if (layer === 0) return grid.roadElev ? grid.roadElev[idx] : 0;
  return 0;
}

export function roadDirOnLayer(grid: ModernGrid, idx: number, layer: number): number {
  if (layer === 1) return roadXDir(grid.roadXMeta[idx]);
  return grid.roadDir[idx] & 3;
}

/** `idx` karosunda `axis` boyunca kullanılan yolun kotu; yol yoksa NaN. */
export function roadLevelOnAxis(grid: ModernGrid, idx: number, axis: number): number {
  const layer = roadLayerOnAxis(grid, idx, axis);
  if (layer < 0) return NaN;
  return roadElevLevel(roadElevCodeOnLayer(grid, idx, layer));
}

/** `idx` karosunda `axis` boyunca kullanılan yolun ekran yüksekliği (px). */
export function roadLiftPxOnAxis(grid: ModernGrid, idx: number, axis: number): number {
  const layer = roadLayerOnAxis(grid, idx, axis);
  if (layer < 0) return 0;
  return roadElevLiftPx(roadElevCodeOnLayer(grid, idx, layer));
}

/** Bağlantıda tolere edilen mutlak tabliye yüksekliği farkı (birim). */
const ROAD_LINK_TOLERANCE = 4;

/**
 * İki komşu yol karosunun kotları bağlanabilir mi?
 * - En fazla 1 kademe göreli fark (rampa), ya da
 * - (tünel dışı) mutlak tabliye yükseklikleri (arazi + kot·8) bir kademe içinde — ör. uçurum dibindeki
 *   +4 viyadüğün plato üstündeki zemin yoluna inmesi.
 */
export function roadLevelsLinked(levelA: number, heightA: number, levelB: number, heightB: number): boolean {
  if (Math.abs(levelA - levelB) <= 1) return true;
  if (levelA < 0 || levelB < 0) return false;
  const da = heightA + levelA * ROAD_LEVEL_HEIGHT_UNITS;
  const db = heightB + levelB * ROAD_LEVEL_HEIGHT_UNITS;
  return Math.abs(da - db) <= ROAD_LEVEL_HEIGHT_UNITS + ROAD_LINK_TOLERANCE;
}

/** Komşu iki karo arasında (verilen eksende) yol bağlantısı var mı? */
export function roadStepLinked(grid: ModernGrid, fromIdx: number, toIdx: number, axis: number): boolean {
  const la = roadLayerOnAxis(grid, fromIdx, axis);
  if (la < 0) return false;
  const lb = roadLayerOnAxis(grid, toIdx, axis);
  if (lb < 0) return false;
  const a = roadElevLevel(roadElevCodeOnLayer(grid, fromIdx, la));
  const b = roadElevLevel(roadElevCodeOnLayer(grid, toIdx, lb));
  return roadLevelsLinked(a, grid.height[fromIdx], b, grid.height[toIdx]);
}

/**
 * Yön bazlı komşu yol kodu (renderer otomatik döşeme için): (x,y) karosundaki yol ile
 * (x+dx, y+dy) komşusu bağlıysa komşunun o eksendeki yol kodunu, değilse 0 döndürür.
 */
export function roadLinkedNeighborCode(grid: ModernGrid, x: number, y: number, dx: number, dy: number): number {
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) return 0;
  const axis = dx !== 0 ? AXIS_EW : AXIS_NS;
  const a = y * grid.w + x;
  const b = ny * grid.w + nx;
  if (!roadStepLinked(grid, a, b, axis)) return 0;
  return roadCodeOnLayer(grid, b, roadLayerOnAxis(grid, b, axis));
}

/**
 * `layer` katmanındaki (x,y) yolundan (dx,dy) komşusuna bağlantı varsa komşunun o eksendeki yol kodu.
 * Katlı kesişim karosunda her katman yalnızca kendi ekseninde bağlanır.
 */
export function roadLayerLinkedNeighborCode(
  grid: ModernGrid,
  x: number,
  y: number,
  layer: number,
  dx: number,
  dy: number,
): number {
  const nx = x + dx;
  const ny = y + dy;
  if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) return 0;
  const axis = dx !== 0 ? AXIS_EW : AXIS_NS;
  const a = y * grid.w + x;
  if (roadLayerOnAxis(grid, a, axis) !== layer) return 0;
  const b = ny * grid.w + nx;
  const lb = roadLayerOnAxis(grid, b, axis);
  if (lb < 0) return 0;
  const la = roadElevLevel(roadElevCodeOnLayer(grid, a, layer));
  const lv = roadElevLevel(roadElevCodeOnLayer(grid, b, lb));
  if (!roadLevelsLinked(la, grid.height[a], lv, grid.height[b])) return 0;
  return roadCodeOnLayer(grid, b, lb);
}

export function roadMainLinkedNeighborCode(grid: ModernGrid, x: number, y: number, dx: number, dy: number): number {
  return roadLayerLinkedNeighborCode(grid, x, y, 0, dx, dy);
}

// --- Maliyet & bakım ---

export function roadCellBuildCost(baseCost: number, level: number, terrainCode: number): number {
  const water = terrainCode === TERRAIN_WATER;
  if (level < 0) return baseCost + 70;
  if (level === 0) {
    if (water) return Math.round(baseCost * 2.5);
    if (terrainCode === TERRAIN_ROCK) return Math.round(baseCost * 1.5);
    return baseCost;
  }
  if (water) return Math.round(baseCost * 1.5) + 40 + 25 * (level - 1);
  return baseCost + 50 + 25 * (level - 1);
}

export function roadCellUpkeepMult(level: number, overWater: boolean): number {
  if (level < 0) return 3;
  if (level === 0) return overWater ? 2 : 1;
  return overWater ? 3 + 0.5 * (level - 1) : 2 + 0.5 * (level - 1);
}

/** Bir yol karosunun (iki katman dahil) aylık bakım gideri. */
export function roadCellUpkeep(grid: ModernGrid, idx: number): number {
  let total = 0;
  const water = grid.terrain[idx] === TERRAIN_WATER;
  const rc = grid.road[idx];
  if (rc > 0) {
    const rt = ROAD_CODE_TO_TYPE[rc];
    if (rt) total += ROAD_CATALOG[rt].upkeep * roadCellUpkeepMult(roadElevLevel(grid.roadElev[idx]), water);
  }
  const rx = gridRoadX(grid);
  if (rx && rx[idx] > 0) {
    const rt = ROAD_CODE_TO_TYPE[rx[idx]];
    if (rt) {
      total += ROAD_CATALOG[rt].upkeep * roadCellUpkeepMult(roadElevLevel(roadXElevCode(grid.roadXMeta[idx])), water);
    }
  }
  return total;
}

// --- Planlayıcı ---

export type RoadPlanLayer = 'main' | 'x' | 'swap';
export type RoadPlanKind = 'ground' | 'bridge' | 'viaduct' | 'tunnel';

export interface RoadPlanCell {
  idx: number;
  x: number;
  y: number;
  level: number;
  axis: number;
  /** main: ana katmana yaz; x: ikinci katmana yaz; swap: mevcut yükseltilmiş yolu ikinci katmana taşı, yeniyi ana katmana yaz. */
  layer: RoadPlanLayer;
  kind: RoadPlanKind;
  /** Kot değişen (rampa) karo. */
  ramp: boolean;
  /** Katlı kesişim (alt/üst geçit) karosu. */
  crossing: boolean;
  /** Zaten aynı yol & kot mevcut; işlem/maliyet yok. */
  skip: boolean;
  cost: number;
}

export interface RoadPlanOptions {
  /** Hedef kot (−1 tünel, 0 zemin, +1..+4 yükseltilmiş). */
  baseLevel: number;
  /** Su üstünü otomatik köprü, dik eğimi otomatik viyadük yap. */
  auto: boolean;
  /** Mevcut yollara bağlanan uçlarda otomatik rampa kur. */
  ramps: boolean;
  /** Geçersiz kesişim/rampa durumunda reddet (false: eski davranış — üzerine yaz). */
  strict: boolean;
}

export interface RoadPlan {
  ok: boolean;
  reason?: string;
  cells: RoadPlanCell[];
  cost: number;
  newCount: number;
  bridgeCount: number;
  viaductCount: number;
  tunnelCount: number;
  rampCount: number;
  crossingCount: number;
  minLevel: number;
  maxLevel: number;
}

function stepAxis(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return -1;
  return dx !== 0 ? AXIS_EW : AXIS_NS;
}

/**
 * Sıralı (4-komşulu) karo yolunun her karosu için kot, katman ve maliyeti planlar.
 * `cells` önceden süzülmüş olmalıdır (harita içi, kilitsiz, bina yok).
 */
export function planRoadElevation(
  grid: ModernGrid,
  cells: ReadonlyArray<{ x: number; y: number }>,
  roadType: ModernRoadType,
  roadCode: number,
  opts: RoadPlanOptions,
): RoadPlan {
  const def = ROAD_CATALOG[roadType];
  const { w, h, terrain, height, road, roadElev } = grid;
  const rx = gridRoadX(grid);
  const n = cells.length;
  const T = Math.max(ROAD_LEVEL_MIN, Math.min(ROAD_LEVEL_MAX, Math.round(opts.baseLevel)));
  const plan: RoadPlan = {
    ok: true,
    cells: [],
    cost: 0,
    newCount: 0,
    bridgeCount: 0,
    viaductCount: 0,
    tunnelCount: 0,
    rampCount: 0,
    crossingCount: 0,
    minLevel: 0,
    maxLevel: 0,
  };
  if (n === 0) return plan;

  const fail = (reason: string): RoadPlan => {
    plan.ok = false;
    plan.reason = reason;
    return plan;
  };

  const idxs = new Array<number>(n);
  const pathSet = new Set<number>();
  for (let i = 0; i < n; i++) {
    idxs[i] = cells[i].y * w + cells[i].x;
    pathSet.add(idxs[i]);
  }

  // Eksen ve düzlük
  const axis = new Int8Array(n);
  const straight = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const pa = i > 0 ? stepAxis(cells[i - 1].x, cells[i - 1].y, cells[i].x, cells[i].y) : -1;
    const na = i + 1 < n ? stepAxis(cells[i].x, cells[i].y, cells[i + 1].x, cells[i + 1].y) : -1;
    axis[i] = na >= 0 ? na : pa >= 0 ? pa : AXIS_EW;
    straight[i] = pa < 0 || na < 0 || pa === na ? 1 : 0;
  }

  const lb = new Array<number>(n).fill(ROAD_LEVEL_MIN);
  const ub = new Array<number>(n).fill(ROAD_LEVEL_MAX);
  // Neden takibi (ret mesajı için)
  let slopeLifted = false;
  let crossingConstrained = false;
  const isWater = (i: number): boolean => terrain[idxs[i]] === TERRAIN_WATER;

  if (T >= 0 && opts.auto) {
    for (let i = 0; i < n; i++) {
      if (isWater(i)) lb[i] = Math.max(lb[i], 1);
    }
  }
  if (T >= 1) {
    for (let i = 0; i < n; i++) lb[i] = Math.max(lb[i], 0);
  }
  if (T <= 0 && !opts.auto) {
    for (let i = 0; i < n; i++) ub[i] = Math.min(ub[i], Math.max(T, 0));
  }

  // Güzergâh arazi yüksekliği; su karolarında kıyı yüksekliği enterpolasyonu (köprü tabliyesi için)
  const hh = new Array<number>(n);
  {
    for (let i = 0; i < n; i++) hh[i] = isWater(i) ? NaN : height[idxs[i]];
    for (let i = 0; i < n; i++) {
      if (!Number.isNaN(hh[i])) continue;
      let a = i - 1;
      while (a >= 0 && Number.isNaN(hh[a])) a--;
      let b = i + 1;
      while (b < n && isWater(b)) b++;
      const ha = a >= 0 ? height[idxs[a]] : NaN;
      const hb = b < n ? height[idxs[b]] : NaN;
      if (!Number.isNaN(ha) && !Number.isNaN(hb)) hh[i] = ha + ((hb - ha) * (i - a)) / (b - a);
      else if (!Number.isNaN(ha)) hh[i] = ha;
      else if (!Number.isNaN(hb)) hh[i] = hb;
      else hh[i] = height[idxs[i]];
    }
  }

  // Eğim kaynaklı yükseltmeden önceki alt sınırlar (mevcut yollarla aynı kotta kavşak kararı için)
  const lbBase = lb.slice();

  // Dik eğim → otomatik viyadük (zemin modunda)
  if (T === 0 && opts.auto && n >= 2) {
    const prof = hh.slice();
    for (let i = 1; i < n; i++) prof[i] = Math.max(prof[i], prof[i - 1] - ROAD_MAX_GROUND_SLOPE);
    for (let i = n - 2; i >= 0; i--) prof[i] = Math.max(prof[i], prof[i + 1] - ROAD_MAX_GROUND_SLOPE);
    for (let i = 0; i < n; i++) {
      if (isWater(i)) continue;
      const lift = prof[i] - height[idxs[i]];
      if (lift > ROAD_CUT_FILL_TOLERANCE) {
        const need = Math.ceil((lift - ROAD_CUT_FILL_TOLERANCE) / ROAD_LEVEL_HEIGHT_UNITS);
        if (need > ROAD_LEVEL_MAX) {
          return fail('Eğim çok dik ve vadi çok derin — köprü ayağı sınırı (+4) aşılıyor; güzergâhı değiştirin.');
        }
        if (need > lb[i]) {
          lb[i] = need;
          slopeLifted = true;
        }
      }
    }
  }

  // Uç bağlantıları (rampa çapaları)
  const anchorFixed = new Uint8Array(n);
  if (opts.ramps) {
    const ends = n === 1 ? [0] : [0, n - 1];
    for (const e of ends) {
      const idx = idxs[e];
      const ax = axis[e];
      if (road[idx] > 0) {
        const lvl = roadLevelOnAxis(grid, idx, ax);
        if (!Number.isNaN(lvl)) {
          lb[e] = Math.max(lb[e], lvl);
          ub[e] = Math.min(ub[e], lvl);
          anchorFixed[e] = 1;
        }
        continue;
      }
      // Yolun devam yönündeki komşu (uçtan dışarı)
      const other = n >= 2 ? (e === 0 ? cells[1] : cells[n - 2]) : null;
      const cx = cells[e].x;
      const cy = cells[e].y;
      const cands: Array<[number, number]> = [];
      if (other) cands.push([cx + (cx - other.x), cy + (cy - other.y)]);
      else cands.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
      let best = NaN;
      for (const [nx, ny] of cands) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (pathSet.has(nIdx) || road[nIdx] === 0) continue;
        const lvl = roadLevelOnAxis(grid, nIdx, stepAxis(cx, cy, nx, ny));
        if (Number.isNaN(lvl)) continue;
        if (Number.isNaN(best) || Math.abs(lvl - T) < Math.abs(best - T)) best = lvl;
      }
      if (!Number.isNaN(best)) {
        lb[e] = Math.max(lb[e], best - 1);
        ub[e] = Math.min(ub[e], best + 1);
      }
    }
  }

  // Mevcut yollarla kesişimler
  const crossMode = new Int8Array(n); // 0 yok, 1 aynı kot kavşak, 2 katlı kesişim, 3 üzerine yaz (eski)
  for (let i = 0; i < n; i++) {
    const idx = idxs[i];
    if (road[idx] === 0 || anchorFixed[i]) continue;
    const hasX = !!rx && rx[idx] > 0;
    const e = roadElevLevel(roadElev[idx]);
    if (hasX) {
      if (opts.strict) return fail('Bu karoda zaten katlı bir kesişim var; üçüncü bir yol geçirilemez.');
      crossMode[i] = 3;
      continue;
    }
    // İstenen kot: hedef kot, zorunlu alt sınır (su/eğim) varsa o
    const want = lbBase[i] > T ? lbBase[i] : T;
    if (want === e) {
      // Aynı kotta kavşak: mevcut yolun kotu esastır (eğim kaynaklı yükseltme iptal)
      lb[i] = e;
      ub[i] = e;
      crossMode[i] = 1;
      continue;
    }
    // Katlı kesişim için: yeni yol düz, mevcut yol dik eksende düz olmalı
    const ax = axis[i];
    const x = cells[i].x;
    const y = cells[i].y;
    const alongA = ax === AXIS_EW ? [x - 1, y] : [x, y - 1];
    const alongB = ax === AXIS_EW ? [x + 1, y] : [x, y + 1];
    const perpA = ax === AXIS_EW ? [x, y - 1] : [x - 1, y];
    const perpB = ax === AXIS_EW ? [x, y + 1] : [x + 1, y];
    const roadAt = (p: number[]): boolean =>
      p[0] >= 0 && p[1] >= 0 && p[0] < w && p[1] < h && road[p[1] * w + p[0]] > 0 && !pathSet.has(p[1] * w + p[0]);
    const cleanCross = straight[i] === 1 && !roadAt(alongA) && !roadAt(alongB) && (roadAt(perpA) || roadAt(perpB));
    if (!cleanCross) {
      if (opts.strict && e !== want) {
        return fail('Farklı kottaki yollar yalnızca düz ve dik açıyla kesişebilir — güzergâhı düzeltin.');
      }
      if (opts.strict) {
        lb[i] = Math.max(lb[i], e);
        ub[i] = Math.min(ub[i], e);
        crossMode[i] = 1;
      } else {
        crossMode[i] = 3;
      }
      continue;
    }
    crossMode[i] = 2;
    crossingConstrained = true;
    if (want > e) {
      lb[i] = Math.max(lb[i], e >= 1 ? e + 2 : e + 1);
    } else {
      ub[i] = Math.min(ub[i], want >= 1 ? e - 2 : e - 1);
    }
  }

  // Lipschitz zarflar: komşu karolar arasında kot en fazla 1 kademe değişir (rampa); arazi basamağında
  // mutlak tabliye yüksekliği korunuyorsa (uçurum dibi viyadük → plato zemini) daha büyük göreli düşüş serbest.
  const stepDrop = (from: number, to: number): number => {
    if (T < 0) return 1;
    return Math.max(1, Math.floor((ROAD_LEVEL_HEIGHT_UNITS + ROAD_LINK_TOLERANCE + hh[to] - hh[from]) / ROAD_LEVEL_HEIGHT_UNITS));
  };
  const Lo = lb.slice();
  const Up = ub.slice();
  for (let i = 1; i < n; i++) Lo[i] = Math.max(Lo[i], Lo[i - 1] - stepDrop(i - 1, i));
  for (let i = n - 2; i >= 0; i--) Lo[i] = Math.max(Lo[i], Lo[i + 1] - stepDrop(i + 1, i));
  for (let i = 1; i < n; i++) Up[i] = Math.min(Up[i], Up[i - 1] + stepDrop(i, i - 1));
  for (let i = n - 2; i >= 0; i--) Up[i] = Math.min(Up[i], Up[i + 1] + stepDrop(i, i + 1));

  const levels = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    if (Lo[i] > Up[i] || Lo[i] > ROAD_LEVEL_MAX || Up[i] < ROAD_LEVEL_MIN) {
      if (!opts.strict) {
        levels[i] = Math.max(ROAD_LEVEL_MIN, Math.min(ROAD_LEVEL_MAX, Lo[i] > Up[i] ? Lo[i] : T));
        continue;
      }
      if (slopeLifted) return fail('Eğim çok dik — yükseltilmiş yol kullanın (PageUp) veya güzergâhı uzatın.');
      if (crossingConstrained) {
        return fail('Alt/üst geçit için rampa mesafesi yetersiz — yolu uzatın veya kotu değiştirin (PageUp/PageDown).');
      }
      if (isWater(i)) return fail('Su üzerinde zemin yolu yapılamaz — köprü kotu gerekli (PageUp).');
      return fail('Kot farkı tek karoda aşılamaz — rampa için yolu uzatın.');
    }
    levels[i] = Math.max(Lo[i], Math.min(Up[i], T));
  }

  // Son doğrulama: ardışık karolar gerçekten bağlanabiliyor mu (araç rotası ile aynı kural)
  if (opts.strict) {
    for (let i = 0; i + 1 < n; i++) {
      if (stepAxis(cells[i].x, cells[i].y, cells[i + 1].x, cells[i + 1].y) < 0) continue;
      if (!roadLevelsLinked(levels[i], hh[i], levels[i + 1], hh[i + 1])) {
        return fail('Eğim çok dik — yükseltilmiş yol kullanın (PageUp) veya güzergâhı uzatın.');
      }
    }
  }

  // Tünel ağzı su üstünde olamaz
  for (let i = 0; i < n; i++) {
    if (levels[i] !== 0 || !isWater(i)) continue;
    const nearTunnel = (i > 0 && levels[i - 1] < 0) || (i + 1 < n && levels[i + 1] < 0);
    if (nearTunnel && opts.strict) return fail('Tünel ağzı su üzerinde olamaz — tüneli kıyıdan başlatın.');
  }

  plan.minLevel = ROAD_LEVEL_MAX;
  plan.maxLevel = ROAD_LEVEL_MIN;
  for (let i = 0; i < n; i++) {
    const idx = idxs[i];
    const level = levels[i];
    const water = isWater(i);
    let layer: RoadPlanLayer = 'main';
    let crossing = false;
    if (crossMode[i] === 2) {
      const e = roadElevLevel(roadElev[idx]);
      if (level === e) {
        layer = 'main';
      } else {
        crossing = true;
        // Ana katman zemin yolunu taşır; ikisi de zeminden farklıysa yeni yol ikinci katmana gider.
        layer = level === 0 ? 'swap' : 'x';
      }
    }
    // Mevcut yola bağlanan uç karo olduğu gibi korunur (otoyolu 2 şeride düşürmez)
    const skip =
      (anchorFixed[i] === 1 && road[idx] > 0) ||
      (layer === 'main' && road[idx] === roadCode && roadElevLevel(roadElev[idx]) === level && crossMode[i] !== 3);
    const kind: RoadPlanKind = level < 0 ? 'tunnel' : level === 0 ? 'ground' : water ? 'bridge' : 'viaduct';
    const ramp =
      (i > 0 && levels[i - 1] !== level) || (i + 1 < n && levels[i + 1] !== level);
    const cost = skip ? 0 : roadCellBuildCost(def.cost, level, terrain[idx]);
    plan.cells.push({ idx, x: cells[i].x, y: cells[i].y, level, axis: axis[i], layer, kind, ramp, crossing, skip, cost });
    if (skip) continue;
    plan.cost += cost;
    plan.newCount++;
    if (kind === 'bridge') plan.bridgeCount++;
    else if (kind === 'viaduct') plan.viaductCount++;
    else if (kind === 'tunnel') plan.tunnelCount++;
    if (ramp && level !== T) plan.rampCount++;
    if (crossing) plan.crossingCount++;
    if (level < plan.minLevel) plan.minLevel = level;
    if (level > plan.maxLevel) plan.maxLevel = level;
  }
  if (plan.newCount === 0) {
    plan.minLevel = T;
    plan.maxLevel = T;
  }
  return plan;
}

// --- Elektrik hattı su açıklığı ---

/** Sıralı hat karolarında direk konamayan (su) en uzun ardışık açıklığı döndürür. */
export function longestWaterSpan(grid: ModernGrid, idxs: ReadonlyArray<number>): number {
  let best = 0;
  let run = 0;
  for (let i = 0; i < idxs.length; i++) {
    if (grid.terrain[idxs[i]] === TERRAIN_WATER) {
      run++;
      if (run > best) best = run;
    } else {
      run = 0;
    }
  }
  return best;
}
