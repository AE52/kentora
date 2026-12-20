// Kentora — Arazi kabartma alanı: karo köşe yükseklikleri (piksel), zemin yüksekliği örnekleme
// (groundZAt), yükseklik-duyarlı ekran→karo seçimi ve chunk arazi ağı (mesh) geometrisi.
// Tüm sprite/yol/ağaç/araç katmanları aynı paylaşılan alandan zemin yüksekliğini okur.

import { TERRAIN_WATER, type ModernGrid } from '../sim/types';
import { TERRAIN_BASE_HEIGHT, computeWaterLevel } from '../sim/terrain';

/** 1 yükseklik birimi = kaç ekran pikseli dikey kaldırma (2:1 izometrik, karo 64×32). */
export const HEIGHT_PX_PER_UNIT = 0.85;
const HALF_W = 32;
const HALF_H = 16;

export function heightToZ(h: number): number {
  return (h - TERRAIN_BASE_HEIGHT) * HEIGHT_PX_PER_UNIT;
}

/**
 * Karo köşelerinde (w+1)×(h+1) piksel kaldırma alanı. Köşe = çevresindeki 4 karonun yüzey yüksekliği
 * ortalaması; su karolarına değen köşeler su yüzeyine (deniz seviyesi) sabitlenir → su düz kalır, kıyı suya eğimlenir.
 */
export class TerrainField {
  w = 0;
  h = 0;
  /** Köşe kaldırmaları (piksel, + yukarı). */
  corner: Float32Array = new Float32Array(1);
  minZ = 0;
  maxZ = 0;
  waterLevel = 58;
  waterZ = heightToZ(58);
  /** Yükseklik/tür imzası (değişiklik algılama). */
  signature = 0;

  /** Izgarayı yeniden okur; yükseklik/su imzası değiştiyse true. */
  sync(grid: Pick<ModernGrid, 'w' | 'h' | 'terrain' | 'height'>, force = false): boolean {
    const { w, h, terrain, height } = grid;
    let sig = (Math.imul(w, 73856093) ^ Math.imul(h, 19349663)) >>> 0;
    for (let i = 0; i < height.length; i++) {
      sig = Math.imul(sig ^ ((height[i] << 1) | (terrain[i] === TERRAIN_WATER ? 1 : 0)), 16777619);
    }
    sig >>>= 0;
    if (!force && sig === this.signature && w === this.w && h === this.h) return false;
    this.signature = sig;
    this.rebuild(grid);
    return true;
  }

  rebuild(grid: Pick<ModernGrid, 'w' | 'h' | 'terrain' | 'height'>): void {
    const { w, h, terrain, height } = grid;
    this.w = w;
    this.h = h;
    this.waterLevel = computeWaterLevel(grid);
    this.waterZ = heightToZ(this.waterLevel);
    const cw = w + 1;
    const len = cw * (h + 1);
    if (this.corner.length !== len) this.corner = new Float32Array(len);
    const corner = this.corner;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let j = 0; j <= h; j++) {
      for (let i = 0; i <= w; i++) {
        let sum = 0;
        let n = 0;
        let water = false;
        for (let oy = -1; oy <= 0; oy++) {
          const y = j + oy;
          if (y < 0 || y >= h) continue;
          for (let ox = -1; ox <= 0; ox++) {
            const x = i + ox;
            if (x < 0 || x >= w) continue;
            const idx = y * w + x;
            if (terrain[idx] === TERRAIN_WATER) water = true;
            sum += height[idx];
            n++;
          }
        }
        const z = water ? this.waterZ : n > 0 ? heightToZ(sum / n) : 0;
        corner[j * cw + i] = z;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
    }
    this.minZ = Number.isFinite(minZ) ? minZ : 0;
    this.maxZ = Number.isFinite(maxZ) ? maxZ : 0;
  }

  /** Karo koordinatında (köşe = tam sayı) bilineer zemin kaldırması (piksel, + yukarı). */
  zAt(gx: number, gy: number): number {
    const w = this.w;
    const h = this.h;
    if (w === 0) return 0;
    const x = gx < 0 ? 0 : gx > w ? w : gx;
    const y = gy < 0 ? 0 : gy > h ? h : gy;
    let ix = x | 0;
    let iy = y | 0;
    if (ix >= w) ix = w - 1;
    if (iy >= h) iy = h - 1;
    const fx = x - ix;
    const fy = y - iy;
    const cw = w + 1;
    const c = this.corner;
    const i0 = iy * cw + ix;
    const z00 = c[i0];
    const z10 = c[i0 + 1];
    const z01 = c[i0 + cw];
    const z11 = c[i0 + cw + 1];
    const a = z00 + (z10 - z00) * fx;
    const b = z01 + (z11 - z01) * fx;
    return a + (b - a) * fy;
  }

  /** Karo merkezinin zemin kaldırması. */
  zCell(x: number, y: number): number {
    return this.zAt(x + 0.5, y + 0.5);
  }

  /** Köşe kaldırmasını doğrudan oku (sınır dışı köşeler kırpılır). */
  zCorner(i: number, j: number): number {
    if (this.w === 0) return 0;
    const ci = i < 0 ? 0 : i > this.w ? this.w : i;
    const cj = j < 0 ? 0 : j > this.h ? this.h : j;
    return this.corner[cj * (this.w + 1) + ci];
  }

  /** Dikdörtgen köşe aralığındaki en düşük/yüksek kaldırma. */
  rangeZ(i0: number, j0: number, i1: number, j1: number): { min: number; max: number } {
    if (this.w === 0) return { min: 0, max: 0 };
    const a0 = Math.max(0, i0);
    const b0 = Math.max(0, j0);
    const a1 = Math.min(this.w, i1);
    const b1 = Math.min(this.h, j1);
    let min = Infinity;
    let max = -Infinity;
    const cw = this.w + 1;
    for (let j = b0; j <= b1; j++) {
      for (let i = a0; i <= a1; i++) {
        const z = this.corner[j * cw + i];
        if (z < min) min = z;
        if (z > max) max = z;
      }
    }
    return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 };
  }

  /**
   * Yükseklik-duyarlı seçim: dünya (izometrik) noktası (wx, wy) altında görünen en öndeki karo yüzeyi.
   * Görüş ışını boyunca (ekranda dikey) en öndeki kesişimi bulur, ardından ikiye bölmeyle inceltir.
   */
  pick(wx: number, wy: number): { x: number; y: number } {
    const flat = (yy: number): { x: number; y: number } => {
      const a = wx / HALF_W;
      const b = yy / HALF_H;
      return { x: (a + b) * 0.5, y: (b - a) * 0.5 };
    };
    if (this.w === 0 || (this.maxZ - this.minZ < 0.5 && Math.abs(this.maxZ) < 0.5)) {
      return flat(wy);
    }
    // s: aranan zemin kaldırması. Yüzey noktası p(s) = fromIso(wx, wy + s); koşul zAt(p(s)) >= s.
    // Büyük s → ekranda daha aşağıdaki (öndeki) karo. Önden arkaya tara, ilk kesişim görünür yüzeydir.
    const hi = this.maxZ + 1;
    const lo = this.minZ - 1;
    const step = 3;
    let prevS = hi;
    let prevF = (() => {
      const p = flat(wy + hi);
      return this.zAt(p.x, p.y) - hi;
    })();
    if (prevF >= 0) return flat(wy + hi);
    for (let s = hi - step; s >= lo - step; s -= step) {
      const ss = s < lo ? lo : s;
      const p = flat(wy + ss);
      const f = this.zAt(p.x, p.y) - ss;
      if (f >= 0) {
        // [ss, prevS] aralığında kök: ikiye böl
        let a = ss;
        let b = prevS;
        for (let k = 0; k < 10; k++) {
          const m = (a + b) * 0.5;
          const pm = flat(wy + m);
          if (this.zAt(pm.x, pm.y) - m >= 0) a = m;
          else b = m;
        }
        return flat(wy + a);
      }
      prevS = ss;
      prevF = f;
      if (ss === lo) break;
    }
    void prevF;
    return flat(wy);
  }
}

/** Paylaşılan tekil arazi alanı (çizici her karede senkronlar). */
export const terrainField = new TerrainField();

/** Paylaşılan zemin yüksekliği yardımcısı: karo koordinatındaki zemin kaldırması (piksel, + yukarı). */
export function groundZAt(gx: number, gy: number): number {
  return terrainField.zAt(gx, gy);
}

export interface TerrainChunkGeometry {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/**
 * Chunk arazi ağı: her karo köşesi + karo merkezi tepe noktası, karo başına 4 üçgen.
 * Üçgenler izometrik derinliğe göre (x+y köşegeni, arkadan öne) sıralıdır → derinlik tamponu olmadan
 * ressam algoritmasıyla öndeki tepe arkadakini doğru örter.
 */
export function buildTerrainChunkGeometry(
  field: TerrainField,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  prev?: TerrainChunkGeometry | null,
): TerrainChunkGeometry {
  const sx = x1 - x0;
  const sy = y1 - y0;
  const cornerCount = (sx + 1) * (sy + 1);
  const vCount = cornerCount + sx * sy;
  const positions = prev && prev.positions.length === vCount * 2 ? prev.positions : new Float32Array(vCount * 2);
  const uvs = prev && prev.uvs.length === vCount * 2 ? prev.uvs : new Float32Array(vCount * 2);
  let indices = prev && prev.indices.length === sx * sy * 12 ? prev.indices : null;

  for (let j = 0; j <= sy; j++) {
    for (let i = 0; i <= sx; i++) {
      const v = j * (sx + 1) + i;
      const gx = x0 + i;
      const gy = y0 + j;
      positions[v * 2] = (gx - gy) * HALF_W;
      positions[v * 2 + 1] = (gx + gy) * HALF_H - field.zCorner(gx, gy);
      uvs[v * 2] = i / sx;
      uvs[v * 2 + 1] = j / sy;
    }
  }
  for (let j = 0; j < sy; j++) {
    for (let i = 0; i < sx; i++) {
      const v = cornerCount + j * sx + i;
      const gx = x0 + i + 0.5;
      const gy = y0 + j + 0.5;
      positions[v * 2] = (gx - gy) * HALF_W;
      positions[v * 2 + 1] = (gx + gy) * HALF_H - field.zAt(gx, gy);
      uvs[v * 2] = (i + 0.5) / sx;
      uvs[v * 2 + 1] = (j + 0.5) / sy;
    }
  }

  if (!indices) {
    indices = new Uint32Array(sx * sy * 12);
    let p = 0;
    for (let d = 0; d <= sx + sy - 2; d++) {
      const iStart = Math.max(0, d - (sy - 1));
      const iEnd = Math.min(sx - 1, d);
      for (let i = iStart; i <= iEnd; i++) {
        const j = d - i;
        const tl = j * (sx + 1) + i; // arka (üst) köşe (i, j)
        const tr = tl + 1; // sağ köşe (i+1, j)
        const bl = tl + (sx + 1); // sol köşe (i, j+1)
        const br = bl + 1; // ön (alt) köşe (i+1, j+1)
        const c = cornerCount + j * sx + i;
        // Arka iki üçgen önce, ön iki üçgen sonra
        indices[p++] = tl;
        indices[p++] = tr;
        indices[p++] = c;
        indices[p++] = tl;
        indices[p++] = c;
        indices[p++] = bl;
        indices[p++] = tr;
        indices[p++] = br;
        indices[p++] = c;
        indices[p++] = bl;
        indices[p++] = c;
        indices[p++] = br;
      }
    }
  }
  return { positions, uvs, indices };
}
