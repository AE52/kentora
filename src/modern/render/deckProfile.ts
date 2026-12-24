// Kentora — Viyadük / köprü tabliyelerinin MUTLAK ekran yüksekliği.
//
// Arazi birimi ekranda 0.85 px, bir yol kotu ise (geçit açıklığı görünsün diye) 14 px'tir. Tabliye yerel
// zemine göre çizilince iki ölçek çatışır ve vadi/tepe üzerinde köprü kırılır. Burada tabliye yüksekliği
// zeminden bağımsız, tek bir ölçekte hesaplanır:
//
//   1. Her tabliye parçasının zemine indiği uçlar mutlak zemin yüksekliğidir; uçlar arasındaki doğru "kiriş"tir.
//   2. Karonun simülasyondaki tabliye kotu (arazi + kademe) kirişin üstündeyse fark 14 px/kademe ile büyütülür.
//   3. Sonuç gergin ip gibi çekilir: alttaki zemine ve alttan geçen yola gereken açıklığı koruyan, çukurlara
//      sarkmayan en alçak hat. Böylece iki rampa arası düz, eğim değişimleri yalnızca tepe noktalarındadır.
//
// Bağlı karolar arasındaki yüzey iki karo merkezi arasında doğrusaldır (rampa yarısı zemin karosunda başlar).

import {
  AXIS_EW,
  AXIS_NS,
  ROAD_LEVEL_HEIGHT_UNITS,
  ROAD_LEVEL_PX,
  hasRoadCrossing,
  isElevatedRoadCode,
  roadElevCodeOnLayer,
  roadElevLevel,
  roadLayerLinkedNeighborCode,
  roadLayerOnAxis,
  roadStepLinked,
} from '../sim/roadElevation';
import { TERRAIN_WATER, type ModernGrid } from '../sim/types';
import { HEIGHT_PX_PER_UNIT, heightToZ, terrainField } from './modernTerrain';

const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
/** Bir kot kademesinin arazi ölçeğindeki karşılığı (px). */
const LEVEL_TERRAIN_PX = ROAD_LEVEL_HEIGHT_UNITS * HEIGHT_PX_PER_UNIT;
/** Kotların tamsayı yuvarlaması: kirişten bu kadar (px) yukarı sapma tümsek sayılmaz. */
const RISE_SLACK = LEVEL_TERRAIN_PX * 0.7;
/** Tabliyenin zeminden / su yüzeyinden en az yüksekliği (px). */
const GROUND_CLEAR = 3;
const WATER_CLEAR = 9;
/** Alttan geçen yolun yüzeyiyle üst tabliye arasındaki açıklık (px). */
export const DECK_CROSSING_CLEAR = ROAD_LEVEL_PX;

/** Kirişin üstüne çıkan sapmanın (arazi ölçeği, px) ekrandaki karşılığı. */
function deckRise(rise: number): number {
  if (rise <= RISE_SLACK) return Math.min(0, rise);
  if (rise < LEVEL_TERRAIN_PX) return ((rise - RISE_SLACK) / (LEVEL_TERRAIN_PX - RISE_SLACK)) * ROAD_LEVEL_PX;
  return (rise / LEVEL_TERRAIN_PX) * ROAD_LEVEL_PX;
}

/**
 * Zemin z'si ve kademe için istenen tabliye yüksekliği; `chord` NaN ise uçsuz parça.
 * Kirişten sapma ham (yumuşatılmamış) araziyle ölçülür: ekrandaki yamaç yumuşatması yalancı tümsek üretmesin.
 */
function deckTarget(groundZ: number, rawZ: number, level: number, chord: number, rawChord: number): number {
  const local = groundZ + level * ROAD_LEVEL_PX;
  if (Number.isNaN(chord)) return local;
  return Math.min(local, chord + deckRise(rawZ + level * LEVEL_TERRAIN_PX - rawChord));
}

/**
 * `v` alt sınırlarının üstünden gerilen ip (ilk ve son nokta sabit): yerinde, en küçük içbükey üst zarf.
 */
export function tautDeck(v: number[]): void {
  const n = v.length;
  if (n < 3) return;
  const hull: number[] = [];
  for (let i = 0; i < n; i++) {
    while (hull.length >= 2) {
      const a = hull[hull.length - 2];
      const b = hull[hull.length - 1];
      if ((v[b] - v[a]) * (i - a) <= (v[i] - v[a]) * (b - a)) hull.pop();
      else break;
    }
    hull.push(i);
  }
  for (let k = 0; k + 1 < hull.length; k++) {
    const a = hull[k];
    const b = hull[k + 1];
    for (let i = a + 1; i < b; i++) v[i] = v[a] + ((v[b] - v[a]) * (i - a)) / (b - a);
  }
}

export class DeckField {
  /** Yükseltilmiş karoların mutlak tabliye yüksekliği; [0,n) ana katman, [n,2n) ikinci katman. Diğerleri NaN. */
  private z: Float32Array = new Float32Array(0);
  private grid: ModernGrid | null = null;
  private key = '';
  private size = 0;
  /** Herhangi bir tabliye yüksekliği değişince artar. */
  version = 0;

  /** Yol/arazi imzası değiştiyse yeniden hesaplar; yükseklikler değiştiyse true. */
  sync(grid: ModernGrid, key: string): boolean {
    if (this.grid === grid && this.key === key && this.size === grid.road.length) return false;
    const old = this.z;
    const oldSize = this.size;
    this.grid = grid;
    this.key = key;
    this.size = grid.road.length;
    this.z = this.compute(grid);
    let changed = oldSize !== this.size;
    for (let i = 0; i < this.z.length && !changed; i++) {
      if (old[i] !== this.z[i] && !(Number.isNaN(old[i]) && Number.isNaN(this.z[i]))) changed = true;
    }
    if (changed) this.version++;
    return changed;
  }

  ready(grid: ModernGrid): boolean {
    return this.grid === grid && this.size === grid.road.length;
  }

  private groundZ(grid: ModernGrid, idx: number): number {
    const x = idx % grid.w;
    return terrainField.w === grid.w && terrainField.h === grid.h ? terrainField.zCell(x, (idx - x) / grid.w) : 0;
  }

  /** `idx` karosunun `layer` katmanındaki yol yüzeyinin mutlak yüksekliği (karo merkezi, px). */
  surfaceZ(grid: ModernGrid, idx: number, layer: number): number {
    if (this.ready(grid)) {
      const z = this.z[layer === 1 ? idx + this.size : idx];
      if (!Number.isNaN(z)) return z;
      return this.groundZ(grid, idx);
    }
    const level = roadElevLevel(roadElevCodeOnLayer(grid, idx, layer));
    return this.groundZ(grid, idx) + Math.max(0, level) * ROAD_LEVEL_PX;
  }

  /** `axis` boyunca kullanılan katmanın yüzeyi. */
  surfaceZOnAxis(grid: ModernGrid, idx: number, axis: number): number {
    return this.surfaceZ(grid, idx, Math.max(0, roadLayerOnAxis(grid, idx, axis)));
  }

  /** Ana katman yolunun (gx, gy) noktasındaki mutlak yüzeyi (lamba, ıslaklık parıltısı). */
  surfaceZAt(grid: ModernGrid, idx: number, gx: number, gy: number): number {
    const x = idx % grid.w;
    const y = (idx - x) / grid.w;
    const u = gx - x - 0.5;
    const v = gy - y - 0.5;
    const z = this.surfaceZ(grid, idx, 0);
    const linked = (d: number): boolean => roadLayerLinkedNeighborCode(grid, x, y, 0, DX[d], DY[d]) > 0;
    const du = u >= 0 ? 0 : 2;
    const dv = v >= 0 ? 1 : 3;
    let d = Math.abs(u) >= Math.abs(v) ? du : dv;
    if (!linked(d)) d = d === du ? dv : du;
    // Karşı yanı bağlı olmayan kenarda kol yoktur: düz tabliye
    if (!linked(d)) return z;
    const f = Math.min(1, Math.abs(d === du ? u : v));
    const nz = this.surfaceZOnAxis(grid, idx + DX[d] + DY[d] * grid.w, d & 1);
    return z + (nz - z) * f;
  }

  /** [x0,x1)×[y0,y1) içindeki en yüksek tabliye; yoksa −Infinity. */
  maxZ(grid: ModernGrid, x0: number, y0: number, x1: number, y1: number): number {
    let m = -Infinity;
    if (!this.ready(grid)) return m;
    for (let y = Math.max(0, y0); y < Math.min(grid.h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(grid.w, x1); x++) {
        const i = y * grid.w + x;
        if (this.z[i] > m) m = this.z[i];
        if (this.z[i + this.size] > m) m = this.z[i + this.size];
      }
    }
    return m;
  }

  /** Alandaki tabliye yüksekliklerinin imzası (chunk yenileme denetimi). */
  regionHash(grid: ModernGrid, x0: number, y0: number, x1: number, y1: number): number {
    let h = 0;
    if (!this.ready(grid)) return h;
    for (let y = Math.max(0, y0); y < Math.min(grid.h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(grid.w, x1); x++) {
        const i = y * grid.w + x;
        const a = this.z[i];
        const b = this.z[i + this.size];
        if (!Number.isNaN(a)) h = Math.imul(h ^ (Math.round(a * 16) + i * 31), 16777619);
        if (!Number.isNaN(b)) h = Math.imul(h ^ (Math.round(b * 16) + i * 37 + 1), 16777619);
      }
    }
    return h >>> 0;
  }

  private compute(grid: ModernGrid): Float32Array {
    const n = grid.road.length;
    const { w } = grid;
    const z = new Float32Array(n * 2).fill(NaN);
    const nodes: number[] = [];
    for (let i = 0; i < n; i++) {
      if (grid.road[i] === 0) continue;
      if (isElevatedRoadCode(grid.roadElev[i])) nodes.push(i);
      if (hasRoadCrossing(grid, i) && isElevatedRoadCode(roadElevCodeOnLayer(grid, i, 1))) nodes.push(i + n);
    }
    if (nodes.length === 0) return z;

    // Komşuluk: tabliye düğümleri arası bağlar + zemine inen uçlar (yöne göre 4 yuva)
    const order = new Map<number, number>();
    for (let k = 0; k < nodes.length; k++) order.set(nodes[k], k);
    const m = nodes.length;
    const link = new Int32Array(m * 4).fill(-1);
    const endZ = new Float32Array(m * 4).fill(NaN);
    const endRaw = new Float32Array(m * 4).fill(NaN);
    const ground = new Float32Array(m);
    const raw = new Float32Array(m);
    const level = new Int8Array(m);
    const low = new Float32Array(m);
    for (let k = 0; k < m; k++) {
      const layer = nodes[k] >= n ? 1 : 0;
      const idx = layer ? nodes[k] - n : nodes[k];
      const x = idx % w;
      const y = (idx - x) / w;
      const g = this.groundZ(grid, idx);
      ground[k] = g;
      raw[k] = heightToZ(grid.height[idx]);
      level[k] = roadElevLevel(roadElevCodeOnLayer(grid, idx, layer));
      const water = grid.terrain[idx] === TERRAIN_WATER || g <= terrainField.waterZ + 0.01;
      const top = Math.max(
        g,
        terrainField.zAt(x + 0.2, y + 0.2),
        terrainField.zAt(x + 0.8, y + 0.2),
        terrainField.zAt(x + 0.2, y + 0.8),
        terrainField.zAt(x + 0.8, y + 0.8),
      );
      low[k] = top + (water ? WATER_CLEAR : GROUND_CLEAR);
      for (let d = 0; d < 4; d++) {
        if (roadLayerLinkedNeighborCode(grid, x, y, layer, DX[d], DY[d]) <= 0) continue;
        const nIdx = idx + DX[d] + DY[d] * w;
        const nl = roadLayerOnAxis(grid, nIdx, d & 1);
        const o = order.get(nl === 1 ? nIdx + n : nIdx);
        if (o !== undefined) link[k * 4 + d] = o;
        else {
          endZ[k * 4 + d] = this.groundZ(grid, nIdx);
          endRaw[k * 4 + d] = heightToZ(grid.height[nIdx]);
        }
      }
    }

    // Bağlı parçalar
    const comp = new Int32Array(m).fill(-1);
    const parts: number[][] = [];
    for (let s = 0; s < m; s++) {
      if (comp[s] >= 0) continue;
      const part = [s];
      comp[s] = parts.length;
      for (let q = 0; q < part.length; q++) {
        for (let d = 0; d < 4; d++) {
          const o = link[part[q] * 4 + d];
          if (o >= 0 && comp[o] < 0) {
            comp[o] = parts.length;
            part.push(o);
          }
        }
      }
      parts.push(part);
    }

    const v = new Float32Array(m);
    const out = new Float32Array(m);
    for (const part of parts) {
      const chord = chordHeights(part, link, endZ);
      const rawChord = chordHeights(part, link, endRaw);
      for (let q = 0; q < part.length; q++) {
        const k = part[q];
        v[k] = Math.max(low[k], deckTarget(ground[k], raw[k], level[k], chord[q], rawChord[q]));
      }
      tightenPart(part, link, endZ, v, out);
    }

    // Katlı kesişim: üst tabliye alttaki yolun yüzeyinden açıklık kadar yukarıda
    for (let pass = 0; pass < 4; pass++) {
      const redo = new Set<number>();
      for (let k = 0; k < m; k++) {
        const isX = nodes[k] >= n;
        const idx = isX ? nodes[k] - n : nodes[k];
        if (!hasRoadCrossing(grid, idx)) continue;
        const otherLevel = roadElevLevel(roadElevCodeOnLayer(grid, idx, isX ? 0 : 1));
        if (otherLevel < 0 || otherLevel > level[k] || (otherLevel === level[k] && !isX)) continue;
        const o = order.get(isX ? idx : idx + n);
        const need = (o !== undefined ? out[o] : ground[k]) + DECK_CROSSING_CLEAR;
        if (out[k] < need - 0.01) {
          v[k] = Math.max(v[k], need);
          redo.add(comp[k]);
        }
      }
      if (redo.size === 0) break;
      for (const p of redo) tightenPart(parts[p], link, endZ, v, out);
    }

    for (let k = 0; k < m; k++) z[nodes[k]] = out[k];
    return z;
  }
}

/** Parçanın her düğümü için, zemine inen uçlara uzaklıkla ters ağırlıklı kiriş yüksekliği (iki uçta doğrusal). */
function chordHeights(part: number[], link: Int32Array, endZ: Float32Array): Float64Array {
  const pos = new Map<number, number>();
  for (let q = 0; q < part.length; q++) pos.set(part[q], q);
  const sum = new Float64Array(part.length);
  const wgt = new Float64Array(part.length);
  const dist = new Int32Array(part.length);
  for (let q = 0; q < part.length; q++) {
    for (let d = 0; d < 4; d++) {
      const e = endZ[part[q] * 4 + d];
      if (Number.isNaN(e)) continue;
      dist.fill(0);
      dist[q] = 1;
      const queue = [q];
      for (let h = 0; h < queue.length; h++) {
        const c = queue[h];
        sum[c] += e / dist[c];
        wgt[c] += 1 / dist[c];
        for (let dd = 0; dd < 4; dd++) {
          const o = link[part[c] * 4 + dd];
          if (o < 0) continue;
          const p = pos.get(o)!;
          if (dist[p] === 0) {
            dist[p] = dist[c] + 1;
            queue.push(p);
          }
        }
      }
    }
  }
  const out = new Float64Array(part.length);
  for (let q = 0; q < part.length; q++) out[q] = wgt[q] > 0 ? sum[q] / wgt[q] : NaN;
  return out;
}

/** Parçadaki kolları (uç/kavşak arası) gergin ip gibi çeker; kavşak düğümleri düz geçiş ortalamasına yükselir. */
function tightenPart(part: number[], link: Int32Array, endZ: Float32Array, v: Float32Array, out: Float32Array): void {
  const degree = (k: number): number => {
    let c = 0;
    for (let d = 0; d < 4; d++) if (link[k * 4 + d] >= 0 || !Number.isNaN(endZ[k * 4 + d])) c++;
    return c;
  };
  const fixed = new Set<number>();
  for (const k of part) {
    out[k] = v[k];
    if (degree(k) !== 2) fixed.add(k);
  }
  // Kollar: sabit düğümden ya da zemin ucundan başlayıp ikinci bir sabite kadar
  const runs: Array<{ nodes: number[]; a: number; b: number }> = [];
  const used = new Set<number>();
  const walk = (start: number, d0: number, startIsEnd: boolean): void => {
    // startIsEnd: zemin ucundan start'a giriliyor; değilse start sabit düğüm, d0 yönünde çıkılıyor
    const nodes: number[] = [];
    let a = NaN;
    let k: number;
    let from: number;
    if (startIsEnd) {
      a = endZ[start * 4 + d0];
      k = start;
      from = d0;
      if (fixed.has(k)) return;
    } else {
      nodes.push(start);
      k = link[start * 4 + d0];
      if (k < 0) return;
      from = (d0 + 2) & 3;
    }
    while (!fixed.has(k)) {
      if (used.has(k)) return;
      used.add(k);
      nodes.push(k);
      let next = -1;
      for (let d = 0; d < 4; d++) {
        if (d !== from && (link[k * 4 + d] >= 0 || !Number.isNaN(endZ[k * 4 + d]))) next = d;
      }
      if (next < 0) break;
      const o = link[k * 4 + next];
      if (o < 0) {
        runs.push({ nodes, a, b: endZ[k * 4 + next] });
        return;
      }
      from = (next + 2) & 3;
      k = o;
    }
    nodes.push(k);
    runs.push({ nodes, a, b: NaN });
  };
  const start = (): void => {
    for (const k of part) {
      if (fixed.has(k)) {
        for (let d = 0; d < 4; d++) {
          const o = link[k * 4 + d];
          if (o >= 0 && !used.has(o) && !(fixed.has(o) && o < k)) walk(k, d, false);
        }
      } else {
        for (let d = 0; d < 4; d++) if (!Number.isNaN(endZ[k * 4 + d]) && !used.has(k)) walk(k, d, true);
      }
    }
  };
  start();
  // Uçsuz kapalı halka: bir düğümü sabitle
  for (const k of part) {
    if (!fixed.has(k) && !used.has(k)) {
      fixed.add(k);
      for (let d = 0; d < 4; d++) if (link[k * 4 + d] >= 0 && !used.has(link[k * 4 + d])) walk(k, d, false);
    }
  }
  const pull = (): void => {
    for (const r of runs) {
      const h: number[] = [];
      if (!Number.isNaN(r.a)) h.push(r.a);
      for (let i = 0; i < r.nodes.length; i++) h.push(fixed.has(r.nodes[i]) ? out[r.nodes[i]] : v[r.nodes[i]]);
      if (!Number.isNaN(r.b)) h.push(r.b);
      tautDeck(h);
      const off = Number.isNaN(r.a) ? 0 : 1;
      for (let i = 0; i < r.nodes.length; i++) if (!fixed.has(r.nodes[i])) out[r.nodes[i]] = h[i + off];
    }
  };
  pull();
  if (fixed.size === 0) return;
  const at = (k: number, d: number): number => (link[k * 4 + d] >= 0 ? out[link[k * 4 + d]] : endZ[k * 4 + d]);
  for (let it = 0; it < 40; it++) {
    let moved = 0;
    for (const k of fixed) {
      for (let d = 0; d < 2; d++) {
        const mid = (at(k, d) + at(k, d + 2)) / 2;
        if (mid > out[k] + 0.02) {
          moved = Math.max(moved, mid - out[k]);
          out[k] = mid;
        }
      }
    }
    if (moved < 0.05) break;
    pull();
  }
}

/** Renderer genelinde paylaşılan tabliye alanı (terrainField ile birlikte senkronlanır). */
export const deckField = new DeckField();

/**
 * Henüz yapılmamış (önizlenen) yolun karo başına mutlak yüzey yüksekliği. `cells` sıralı güzergâhtır.
 */
export function plannedDeckZ(grid: ModernGrid, cells: ReadonlyArray<{ x: number; y: number; level?: number }>, defLevel: number): number[] {
  const n = cells.length;
  const g = cells.map((c) => terrainField.zCell(c.x, c.y));
  const raw = cells.map((c) => heightToZ(grid.height[c.y * grid.w + c.x]));
  const lv = cells.map((c) => Math.max(0, c.level ?? defLevel));
  const out = g.slice();
  const nextTo = (i: number, j: number): boolean =>
    i >= 0 && j >= 0 && i < n && j < n && Math.abs(cells[i].x - cells[j].x) + Math.abs(cells[i].y - cells[j].y) === 1;
  // Güzergâh ucunun ötesindeki mevcut yol
  const beyond = (i: number, j: number): number => {
    if (!nextTo(i, j)) return NaN;
    const x = cells[i].x * 2 - cells[j].x;
    const y = cells[i].y * 2 - cells[j].y;
    if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return NaN;
    const idx = y * grid.w + x;
    const axis = cells[i].x !== cells[j].x ? AXIS_EW : AXIS_NS;
    if (grid.road[idx] === 0 || roadLayerOnAxis(grid, idx, axis) < 0) return NaN;
    return deckField.surfaceZOnAxis(grid, idx, axis);
  };
  for (let i = 0; i < n; i++) {
    if (lv[i] === 0) continue;
    let e = i;
    while (e + 1 < n && lv[e + 1] > 0 && nextTo(e, e + 1)) e++;
    const a = i > 0 && nextTo(i - 1, i) ? g[i - 1] : beyond(i, i + 1);
    const b = e + 1 < n && nextTo(e, e + 1) ? g[e + 1] : beyond(e, e - 1);
    const len = e - i + 2;
    // Uç mevcut bir tabliyeyse ham yükseklik yerine onun yüzeyi alınır
    const rawA = i > 0 && nextTo(i - 1, i) ? raw[i - 1] : a;
    const rawB = e + 1 < n && nextTo(e, e + 1) ? raw[e + 1] : b;
    const mix = (p: number, q: number, f: number): number =>
      Number.isNaN(p) ? q : Number.isNaN(q) ? p : p + (q - p) * f;
    const h: number[] = [];
    if (!Number.isNaN(a)) h.push(a);
    for (let k = i; k <= e; k++) {
      const f = (k - i + 1) / len;
      const water = grid.terrain[cells[k].y * grid.w + cells[k].x] === TERRAIN_WATER;
      let low = g[k] + (water ? WATER_CLEAR : GROUND_CLEAR);
      const idx = cells[k].y * grid.w + cells[k].x;
      if (grid.road[idx] > 0 && roadElevLevel(grid.roadElev[idx]) >= 0 && roadElevLevel(grid.roadElev[idx]) < lv[k]) {
        low = Math.max(low, deckField.surfaceZ(grid, idx, 0) + DECK_CROSSING_CLEAR);
      }
      h.push(Math.max(low, deckTarget(g[k], raw[k], lv[k], mix(a, b, f), mix(rawA, rawB, f))));
    }
    if (!Number.isNaN(b)) h.push(b);
    tautDeck(h);
    const off = Number.isNaN(a) ? 0 : 1;
    for (let k = i; k <= e; k++) out[k] = h[k - i + off];
    i = e;
  }
  return out;
}

/** Zemin karosunun, bağlı olduğu yükseltilmiş komşuya doğru kol ucundaki yerel yükseltisi (px); komşu zeminse 0. */
export function groundArmLift(grid: ModernGrid, x: number, y: number, nx: number, ny: number): number {
  if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) return 0;
  const axis = nx !== x ? AXIS_EW : AXIS_NS;
  const idx = y * grid.w + x;
  const nIdx = ny * grid.w + nx;
  const nl = roadLayerOnAxis(grid, nIdx, axis);
  if (nl < 0 || !isElevatedRoadCode(roadElevCodeOnLayer(grid, nIdx, nl)) || !roadStepLinked(grid, idx, nIdx, axis)) return 0;
  const mid = (deckField.surfaceZ(grid, idx, 0) + deckField.surfaceZ(grid, nIdx, nl)) / 2;
  return mid - terrainField.zAt((x + nx + 1) / 2, (y + ny + 1) / 2);
}

/** (gx, gy)'den `wireZ` yüksekliğinde geçen tel bir tabliyenin altında mı kalıyor? */
export function wireUnderDeck(grid: ModernGrid, gx: number, gy: number, wireZ: number): boolean {
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return false;
  const idx = y * grid.w + x;
  if (grid.road[idx] === 0) return false;
  for (let layer = 0; layer < 2; layer++) {
    if (layer === 1 && !hasRoadCrossing(grid, idx)) break;
    if (!isElevatedRoadCode(roadElevCodeOnLayer(grid, idx, layer))) continue;
    if (deckField.surfaceZ(grid, idx, layer) > wireZ - 2) return true;
  }
  return false;
}
