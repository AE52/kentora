// Kentora — Orman ağaçlarının yerleşimi (Pixi'den bağımsız, deterministik).
//
// Ağaçlar yol/ray/bina bulunan karolara dikilmez. Komşu karolardaki ağaçlar için tacın ekrandaki izdüşümü
// yol yüzeyiyle karşılaştırılır: taç yolu kapatıyorsa ağaç yoldan uzağa kaydırılır, gerekirse küçültülür,
// yine sığmıyorsa hiç dikilmez. Yüksek tabliyenin arkasında kalan ağaçlar tabliyenin altında (yol
// katmanından önce) çizilir.

import { roadHidesTrees } from '../sim/forestClear';
import {
  hasRoadCrossing,
  isElevatedRoadCode,
  isTunnelRoadCode,
  roadLayerLinkedNeighborCode,
  roadXElevCode,
} from '../sim/roadElevation';
import { TERRAIN_FOREST, TERRAIN_GRASS, type ModernCityState, type ModernGrid } from '../sim/types';
import { buildRailMask } from '../sim/transitRoutes';

const HALF_W = 32;
const HALF_H = 16;
/** Chunk dışındaki yolların da hesaba katıldığı çevre (karo). */
export const FOREST_ROAD_MARGIN = 5;
/** Ray yatağının yarı genişliği (karo). */
const RAIL_HALF = 0.32;
/** Asfalt kenarında bırakılan pay (karo). */
const ROAD_EDGE_MARGIN = 0.03;
/** Bundan küçük ağaç dikilmez. */
const MIN_TREE_SCALE = 0.2;

function hashCell(x: number, y: number, salt = 0): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Ağaç atlası karesinin taç elipsi (kök noktasına göre, ölçek 1'de piksel). */
export interface TreeCrown {
  /** Taç merkezinin kökten yüksekliği. */
  cy: number;
  rx: number;
  ry: number;
}

const OAK: TreeCrown = { cy: 43, rx: 33, ry: 29 };
const PINE: TreeCrown = { cy: 50, rx: 24, ry: 37 };
const CLUSTER: TreeCrown = { cy: 30, rx: 35, ry: 29 };
/** `getSharedTreeFrames` kare sırasıyla aynı. */
export const TREE_CROWNS: readonly TreeCrown[] = [OAK, OAK, PINE, OAK, CLUSTER, CLUSTER, PINE, CLUSTER];

export interface PlacedTree {
  /** Izgara konumu (kök). */
  gx: number;
  gy: number;
  /** Kökün düz izometrik dünya konumu (kabartma çıkarılmadan). */
  wx: number;
  wy: number;
  scale: number;
  flip: 1 | -1;
  frame: number;
  tone: number;
  /** true: yol katmanının altında (yüksek tabliyenin arkasında) çizilir. */
  behindDeck: boolean;
}

/** Ağaçların kapatmaması gereken yüzey parçası: karo içinde eksen boyunca şerit. */
interface RoadStrip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Yüzeyin mutlak ekran kaldırması (px). */
  z: number;
  deck: boolean;
  cx: number;
  cy: number;
  // Ekran sınır kutusu
  minSx: number;
  maxSx: number;
  minSy: number;
  maxSy: number;
}

export interface ForestPlacementEnv {
  /** Zemin kaldırması (px). */
  zAt(gx: number, gy: number): number;
  /** Yol kodunun yarı asfalt genişliği (karo). */
  roadHalf(code: number): number;
  /** Yol yüzeyinin karo merkezindeki mutlak kaldırması (px); layer 0 ana, 1 ikinci katman. */
  surfaceZ(idx: number, layer: number): number;
  rail: Uint8Array | null;
}

function pushStrip(out: RoadStrip[], x0: number, y0: number, x1: number, y1: number, z: number, deck: boolean, cx: number, cy: number): void {
  out.push({
    x0,
    y0,
    x1,
    y1,
    z,
    deck,
    cx,
    cy,
    minSx: (x0 - y1) * HALF_W,
    maxSx: (x1 - y0) * HALF_W,
    minSy: (x0 + y0) * HALF_H - z,
    maxSy: (x1 + y1) * HALF_H - z,
  });
}

function pushRoadLayer(out: RoadStrip[], grid: ModernGrid, env: ForestPlacementEnv, x: number, y: number, layer: number, code: number, deck: boolean): void {
  const idx = y * grid.w + x;
  const half = Math.min(0.5, env.roadHalf(code) + ROAD_EDGE_MARGIN);
  const z = env.surfaceZ(idx, layer);
  const cx = x + 0.5;
  const cy = y + 0.5;
  const link = (dx: number, dy: number): boolean => roadLayerLinkedNeighborCode(grid, x, y, layer, dx, dy) > 0;
  pushStrip(out, link(-1, 0) ? x : cx - half, cy - half, link(1, 0) ? x + 1 : cx + half, cy + half, z, deck, cx, cy);
  if (link(0, -1) || link(0, 1)) {
    pushStrip(out, cx - half, link(0, -1) ? y : cy - half, cx + half, link(0, 1) ? y + 1 : cy + half, z, deck, cx, cy);
  }
}

function collectStrips(grid: ModernGrid, env: ForestPlacementEnv, x0: number, y0: number, x1: number, y1: number): RoadStrip[] {
  const out: RoadStrip[] = [];
  const { w, h, road, roadElev, roadX, roadXMeta } = grid;
  for (let y = Math.max(0, y0 - FOREST_ROAD_MARGIN); y < Math.min(h, y1 + FOREST_ROAD_MARGIN); y++) {
    for (let x = Math.max(0, x0 - FOREST_ROAD_MARGIN); x < Math.min(w, x1 + FOREST_ROAD_MARGIN); x++) {
      const idx = y * w + x;
      if (road[idx] > 0) {
        const code = roadElev[idx];
        if (!isTunnelRoadCode(code) || roadHidesTrees(grid, idx)) {
          pushRoadLayer(out, grid, env, x, y, 0, road[idx], isElevatedRoadCode(code));
        }
        if (hasRoadCrossing(grid, idx) && isElevatedRoadCode(roadXElevCode(roadXMeta[idx]))) {
          pushRoadLayer(out, grid, env, x, y, 1, roadX[idx], true);
        }
      }
      if (env.rail && env.rail[idx]) {
        const c = 0.5 - RAIL_HALF;
        const z = env.zAt(x + 0.5, y + 0.5);
        const r = env.rail;
        pushStrip(out, x > 0 && r[idx - 1] ? x : x + c, y + c, x + 1 < w && r[idx + 1] ? x + 1 : x + 1 - c, y + 1 - c, z, false, x + 0.5, y + 0.5);
        pushStrip(out, x + c, y > 0 && r[idx - w] ? y : y + c, x + 1 - c, y + 1 < h && r[idx + w] ? y + 1 : y + 1 - c, z, false, x + 0.5, y + 0.5);
      }
    }
  }
  return out;
}

// Taç elipsinin örnek noktaları: merkez + iki halka (birim çember)
const SAMPLES: ReadonlyArray<readonly [number, number]> = (() => {
  const pts: Array<[number, number]> = [[0, 0]];
  for (let k = 0; k < 28; k++) pts.push([Math.cos((k * Math.PI) / 14), Math.sin((k * Math.PI) / 14)]);
  for (let k = 0; k < 8; k++) pts.push([0.55 * Math.cos((k * Math.PI) / 4), 0.55 * Math.sin((k * Math.PI) / 4)]);
  return pts;
})();

/** Kökü (sx, sy) ekran noktasında olan ağacın tacı şeridi örtüyor mu? */
function crownCovers(s: RoadStrip, crown: TreeCrown, sx: number, sy: number, scale: number): boolean {
  const cy = sy - crown.cy * scale;
  const rx = crown.rx * scale;
  const ry = crown.ry * scale;
  if (sx + rx < s.minSx || sx - rx > s.maxSx || Math.max(sy, cy + ry) < s.minSy || cy - ry > s.maxSy) return false;
  const inside = (px: number, py: number): boolean => {
    const a = px / HALF_W;
    const b = (py + s.z) / HALF_H;
    const gx = (a + b) * 0.5;
    const gy = (b - a) * 0.5;
    return gx > s.x0 && gx < s.x1 && gy > s.y0 && gy < s.y1;
  };
  if (inside(sx, sy)) return true;
  for (let i = 0; i < SAMPLES.length; i++) {
    if (inside(sx + SAMPLES[i][0] * rx, cy + SAMPLES[i][1] * ry)) return true;
  }
  return false;
}

/** Karoda ağaç dikilebilir mi (yol, ray, bina, imar, elektrik hattı yok)? */
export function cellAllowsTrees(grid: ModernGrid, idx: number, rail: Uint8Array | null): boolean {
  if (grid.occ[idx] >= 0 || grid.zone[idx] > 0 || grid.powerLine?.[idx] === 1) return false;
  if (rail && rail[idx]) return false;
  return !roadHidesTrees(grid, idx);
}

function treeCount(grid: ModernGrid, x: number, y: number): number {
  const { w, h, terrain } = grid;
  const idx = y * w + x;
  const t = terrain[idx];
  if (t === TERRAIN_FOREST) return 2 + (hashCell(x, y, 41) > 0.42 ? 1 : 0);
  if (t !== TERRAIN_GRASS) return 0;
  // Orman sınırlarında ve açık çayırlarda seyrek doğal geçiş ağaçları
  const edgeForest =
    (x > 0 && terrain[idx - 1] === TERRAIN_FOREST) ||
    (x + 1 < w && terrain[idx + 1] === TERRAIN_FOREST) ||
    (y > 0 && terrain[idx - w] === TERRAIN_FOREST) ||
    (y + 1 < h && terrain[idx + w] === TERRAIN_FOREST);
  if (edgeForest && hashCell(x, y, 43) > 0.56) return 1;
  return hashCell(x, y, 47) > 0.965 ? 1 : 0;
}

const SHIFTS = [0, 0.18, 0.34, 0.5];
const SHRINKS = [1, 0.84, 0.7, 0.58];

/** [x0,x1)×[y0,y1) alanındaki ağaçlar, arkadan öne sıralı. */
export function planForestTrees(grid: ModernGrid, x0: number, y0: number, x1: number, y1: number, env: ForestPlacementEnv): PlacedTree[] {
  const placed: PlacedTree[] = [];
  const strips = collectStrips(grid, env, x0, y0, x1, y1);
  const near: RoadStrip[] = [];

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = y * grid.w + x;
      const count = treeCount(grid, x, y);
      if (count === 0 || !cellAllowsTrees(grid, idx, env.rail)) continue;
      const baseX = (x - y) * HALF_W;
      const baseY = (x + y + 1) * HALF_H;

      for (let k = 0; k < count; k++) {
        const rx = (hashCell(x, y, 50 + k * 7) - 0.5) * 32;
        const ry = (hashCell(x, y, 80 + k * 11) - 0.5) * 15;
        const frame = Math.floor(hashCell(x, y, 120 + k * 13) * TREE_CROWNS.length) % TREE_CROWNS.length;
        const crown = TREE_CROWNS[frame];
        const baseScale = 0.34 + hashCell(x, y, 160 + k * 17) * 0.22;
        const gx0 = x + 0.5 + (rx / HALF_W + ry / HALF_H) * 0.5;
        const gy0 = y + 0.5 + (ry / HALF_H - rx / HALF_W) * 0.5;

        // Denenecek tüm konumların kapsadığı alana değen yollar
        near.length = 0;
        const z0 = env.zAt(gx0, gy0);
        for (let i = 0; i < strips.length; i++) {
          const s = strips[i];
          if (s.maxSx < baseX + rx - 48 || s.minSx > baseX + rx + 48) continue;
          if (s.maxSy < baseY + ry - z0 - 84 || s.minSy > baseY + ry - z0 + 32) continue;
          near.push(s);
        }

        let gx = gx0;
        let gy = gy0;
        let scale = baseScale;
        let behindDeck = false;
        let fits = near.length === 0;
        if (!fits) {
          // Yoldan uzaklaşma yönü: yakın şeritlerin en yakın noktasından ağaca
          let ax = 0;
          let ay = 0;
          for (let i = 0; i < near.length; i++) {
            const s = near[i];
            if (s.deck) continue;
            const dx = gx0 - Math.min(s.x1, Math.max(s.x0, gx0));
            const dy = gy0 - Math.min(s.y1, Math.max(s.y0, gy0));
            const d2 = dx * dx + dy * dy;
            if (d2 < 1e-6) continue;
            const wgt = 1 / (d2 * Math.sqrt(d2) + 0.05);
            ax += dx * wgt;
            ay += dy * wgt;
          }
          const al = Math.hypot(ax, ay) || 1;
          ax /= al;
          ay /= al;
          for (let si = 0; si < SHRINKS.length && !fits; si++) {
            scale = Math.max(MIN_TREE_SCALE, baseScale * SHRINKS[si]);
            for (let hi = 0; hi < SHIFTS.length && !fits; hi++) {
              gx = Math.min(x + 0.96, Math.max(x + 0.04, gx0 + ax * SHIFTS[hi]));
              gy = Math.min(y + 0.96, Math.max(y + 0.04, gy0 + ay * SHIFTS[hi]));
              const sx = (gx - gy) * HALF_W;
              const sy = (gx + gy) * HALF_H + 3 - env.zAt(gx, gy);
              fits = true;
              behindDeck = false;
              for (let i = 0; i < near.length; i++) {
                const s = near[i];
                if (!crownCovers(s, crown, sx, sy, scale)) continue;
                // Tabliyenin arkasındaki ağaç tabliyenin altında çizilir → yolu kapatmaz
                if (s.deck && gx + gy < s.cx + s.cy) {
                  behindDeck = true;
                  continue;
                }
                fits = false;
                break;
              }
            }
          }
        }
        if (!fits) continue;
        placed.push({
          gx,
          gy,
          wx: (gx - gy) * HALF_W,
          wy: (gx + gy) * HALF_H,
          scale,
          flip: hashCell(x, y, 200 + k * 19) > 0.5 ? -1 : 1,
          frame,
          tone: hashCell(x, y, 240 + k * 23),
          behindDeck,
        });
      }
    }
  }
  placed.sort((a, b) => a.wy - b.wy);
  return placed;
}

/** Orman katmanının içerik imzası: alan + çevresindeki yol/ray işgali. */
export function forestLayerHash(grid: ModernGrid, rail: Uint8Array | null, x0: number, y0: number, x1: number, y1: number): number {
  const { w, h, terrain, road, roadElev, roadX, roadXMeta, zone, occ, powerLine } = grid;
  let hash = 2166136261;
  for (let y = Math.max(0, y0 - FOREST_ROAD_MARGIN); y < Math.min(h, y1 + FOREST_ROAD_MARGIN); y++) {
    for (let x = Math.max(0, x0 - FOREST_ROAD_MARGIN); x < Math.min(w, x1 + FOREST_ROAD_MARGIN); x++) {
      const i = y * w + x;
      let v = road[i] | (roadElev[i] << 3) | ((rail ? rail[i] : 0) << 6) | ((roadX ? roadX[i] : 0) << 7) | ((roadXMeta ? roadXMeta[i] & 15 : 0) << 10);
      if (x >= x0 - 1 && y >= y0 - 1 && x <= x1 && y <= y1) {
        v |= (terrain[i] << 14) | ((zone[i] > 0 ? 1 : 0) << 17) | ((occ[i] >= 0 ? 1 : 0) << 18) | ((powerLine ? powerLine[i] : 0) << 19);
      }
      hash = Math.imul(hash ^ v, 16777619);
    }
  }
  return hash >>> 0;
}

/** Tren raylarının karo maskesi; hatlar değişmedikçe yeniden hesaplanmaz. Ray yoksa null. */
export class RailMaskCache {
  private sig = '';
  private mask: Uint8Array | null = null;

  get(state: ModernCityState): Uint8Array | null {
    let sig = `${state.grid.w}`;
    const lines = state.transitLines ?? [];
    let any = false;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.kind !== 'train' || !l.path) continue;
      any = true;
      sig += `|${l.id}:${l.routeRev ?? 0}:${l.path.length}`;
    }
    if (sig !== this.sig) {
      this.sig = sig;
      this.mask = any ? buildRailMask(state) : null;
    }
    return this.mask;
  }

  reset(): void {
    this.sig = '';
    this.mask = null;
  }
}
