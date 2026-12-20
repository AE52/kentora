// Kentora — Arazi yükseklik çekirdeği: deniz seviyesi, fırça tabanlı arazi düzenleme,
// yol eğim sınırı (otomatik tesviye) ve bina taban düzleme planlayıcıları. Saf işlevler (sim + çizici + test ortak).

import {
  TERRAIN_GRASS,
  TERRAIN_ROCK,
  TERRAIN_SAND,
  TERRAIN_WATER,
  type ModernGrid,
} from './types';

/** Düz ova referans yüksekliği (çizicide 0 piksel kaldırma). */
export const TERRAIN_BASE_HEIGHT = 95;
export const TERRAIN_MIN_HEIGHT = 2;
export const TERRAIN_MAX_HEIGHT = 250;
/** Bu yükseklikten sonra çıplak kaya (çimen → kaya), altına inince yeniden çimen. */
export const TERRAIN_ROCK_HEIGHT = 186;
export const TERRAIN_ROCK_CLEAR_HEIGHT = 170;
export const DEFAULT_WATER_LEVEL = 58;

/** Komşu iki yüzey yol karosu arasındaki en büyük yükseklik farkı (≈ %10 eğim). */
export const ROAD_MAX_STEP = 8; // roadElevation.ROAD_MAX_GROUND_SLOPE ile aynı: tesviye edilmiş yol otomatik viyadüğe dönmez
/** Tek bir yol karosu için otomatik tesviyede izin verilen en büyük kazı/dolgu. */
export const ROAD_MAX_GRADE_CUT = 30;
export const ROAD_GRADE_COST_PER_UNIT = 2;

/** Bu farkın altındaki bina tabanları olduğu gibi kabul edilir (düzleme yok). */
export const BUILD_FLAT_TOLERANCE = 4;
/** Bina tabanında izin verilen en büyük yükseklik farkı (üstü: önce arazi düzenleyin). */
export const BUILD_MAX_RELIEF = 60;
export const BUILD_LEVEL_COST_PER_UNIT = 6;
/** İmar binaları (kendiliğinden gelişen) yalnızca bu kadar eğimli parsellere kurulur, ücretsiz düzlenir. */
export const GROW_MAX_RELIEF = 20;

/** Arazi düzenleme: hücre başına her yükseklik birimi için ₵. */
export const TERRAFORM_COST_PER_UNIT = 2;

export type TerraformBrushMode = 'raise' | 'lower' | 'level' | 'smooth' | 'slope';

export interface TerrainHeightChange {
  idx: number;
  height: number;
  terrain: number;
}

export function clampHeight(v: number): number {
  const r = Math.round(v);
  return r < TERRAIN_MIN_HEIGHT ? TERRAIN_MIN_HEIGHT : r > TERRAIN_MAX_HEIGHT ? TERRAIN_MAX_HEIGHT : r;
}

/**
 * Haritanın su yüzeyi (deniz/nehir seviyesi): su karolarının en yüksek tabanı.
 * Su karoları her zaman bu seviyede düz çizilir; bu seviyenin altına inen kara karoları su olur.
 */
export function computeWaterLevel(grid: Pick<ModernGrid, 'terrain' | 'height'>): number {
  const { terrain, height } = grid;
  let maxH = -1;
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] === TERRAIN_WATER && height[i] > maxH) maxH = height[i];
  }
  if (maxH < 0) return DEFAULT_WATER_LEVEL;
  return maxH < 20 ? 20 : maxH > 90 ? 90 : maxH;
}

/** Yükseklik değişiminden sonra karo türünü deniz seviyesine ve yüksekliğe göre uyarla. */
export function resolveTerrainForHeight(
  curTerrain: number,
  nextHeight: number,
  waterLevel: number,
  zoned: boolean,
): number {
  if (nextHeight <= waterLevel && !zoned) return TERRAIN_WATER;
  if (curTerrain === TERRAIN_WATER) {
    return nextHeight <= waterLevel + 4 ? TERRAIN_SAND : TERRAIN_GRASS;
  }
  if (curTerrain === TERRAIN_GRASS && nextHeight >= TERRAIN_ROCK_HEIGHT) return TERRAIN_ROCK;
  if (curTerrain === TERRAIN_ROCK && nextHeight <= TERRAIN_ROCK_CLEAR_HEIGHT) return TERRAIN_GRASS;
  if (curTerrain === TERRAIN_SAND && nextHeight > waterLevel + 10) return TERRAIN_GRASS;
  if (curTerrain === TERRAIN_GRASS && nextHeight <= waterLevel + 2) return TERRAIN_SAND;
  return curTerrain;
}

/** Fırça boyutundan (1/3/5/7/9 karo) dünya yarıçapı. */
export function brushRadiusForSize(size: number): number {
  return size <= 1 ? 0.5 : size * 0.5 + 0.15;
}

/** Fırça gücü 1 (hafif) / 2 (orta) / 3 (güçlü) → merkezde uygulama başına yükseklik birimi. */
export function brushUnitsForStrength(strength: number): number {
  return strength <= 1 ? 1 : strength === 2 ? 3 : 5;
}

export interface TerraformBrushParams {
  mode: TerraformBrushMode;
  /** Fırça merkezi (karo koordinatı; karo merkezi x + 0.5). */
  cx: number;
  cy: number;
  radius: number;
  /** Merkezde uygulama başına yükseklik birimi. */
  units: number;
  /** level: hedef yükseklik (ilk tıklanan noktanın yüksekliği). */
  targetHeight?: number;
  /** slope: iki uç nokta ve yükseklikleri. */
  slopeFrom?: { x: number; y: number; h: number };
  slopeTo?: { x: number; y: number; h: number };
  /** Bina/yol/kilitli karolar gibi korunan hücreler. */
  isProtected: (x: number, y: number, idx: number) => boolean;
  waterLevel: number;
}

function falloff(d: number, radius: number): number {
  if (radius <= 0.55) return d <= 0.5 ? 1 : 0;
  const inner = radius * 0.45;
  if (d <= inner) return 1;
  if (d >= radius + 0.35) return 0;
  const t = (d - inner) / (radius + 0.35 - inner);
  const s = 1 - t;
  return s * s * (3 - 2 * s);
}

/**
 * Bir fırça uygulamasının hücre bazlı yükseklik/tür değişikliklerini planlar (yerinde değiştirmez).
 * units: toplam mutlak yükseklik değişimi (maliyet tabanı).
 */
export function planTerraformBrush(
  grid: Pick<ModernGrid, 'w' | 'h' | 'terrain' | 'height' | 'zone'>,
  p: TerraformBrushParams,
): { changes: TerrainHeightChange[]; units: number } {
  const { w, h, terrain, height, zone } = grid;
  const changes: TerrainHeightChange[] = [];
  let units = 0;

  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;
  let segAx = 0;
  let segAy = 0;
  let segBx = 0;
  let segBy = 0;
  let segLenSq = 0;

  if (p.mode === 'slope') {
    if (!p.slopeFrom || !p.slopeTo) return { changes, units };
    segAx = p.slopeFrom.x + 0.5;
    segAy = p.slopeFrom.y + 0.5;
    segBx = p.slopeTo.x + 0.5;
    segBy = p.slopeTo.y + 0.5;
    segLenSq = (segBx - segAx) ** 2 + (segBy - segAy) ** 2;
    const r = p.radius + 1;
    minX = Math.floor(Math.min(segAx, segBx) - r);
    maxX = Math.ceil(Math.max(segAx, segBx) + r);
    minY = Math.floor(Math.min(segAy, segBy) - r);
    maxY = Math.ceil(Math.max(segAy, segBy) + r);
  } else {
    const r = p.radius + 1;
    minX = Math.floor(p.cx - r);
    maxX = Math.ceil(p.cx + r);
    minY = Math.floor(p.cy - r);
    maxY = Math.ceil(p.cy + r);
  }
  minX = Math.max(0, minX);
  minY = Math.max(0, minY);
  maxX = Math.min(w - 1, maxX);
  maxY = Math.min(h - 1, maxY);

  // Yumuşatma komşu ortalamasını eski değerlerden okumalı (yerinde değil)
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const idx = y * w + x;
      const px = x + 0.5;
      const py = y + 0.5;
      let f: number;
      let slopeTarget = 0;
      if (p.mode === 'slope') {
        let t = segLenSq > 0 ? ((px - segAx) * (segBx - segAx) + (py - segAy) * (segBy - segAy)) / segLenSq : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = segAx + (segBx - segAx) * t;
        const qy = segAy + (segBy - segAy) * t;
        f = falloff(Math.hypot(px - qx, py - qy), p.radius);
        slopeTarget = p.slopeFrom!.h + (p.slopeTo!.h - p.slopeFrom!.h) * t;
      } else {
        f = falloff(Math.hypot(px - p.cx, py - p.cy), p.radius);
      }
      if (f <= 0.001) continue;
      if (p.isProtected(x, y, idx)) continue;

      const curH = height[idx];
      const curT = terrain[idx];
      // Su karosunun yüzeyi deniz seviyesidir: yükseltmede tabanı değil yüzeyi esas al
      const baseH = curT === TERRAIN_WATER ? Math.min(curH, p.waterLevel) : curH;
      let nextH = baseH;

      if (p.mode === 'raise') {
        const from = curT === TERRAIN_WATER ? Math.max(baseH, p.waterLevel - p.units) : baseH;
        nextH = from + Math.max(1, Math.round(p.units * f));
      } else if (p.mode === 'lower') {
        nextH = baseH - Math.max(1, Math.round(p.units * f));
      } else if (p.mode === 'level') {
        const target = p.targetHeight ?? baseH;
        const diff = target - baseH;
        const step = Math.max(1, p.units * 1.5 * f);
        nextH = Math.abs(diff) <= step ? target : baseH + Math.sign(diff) * step;
      } else if (p.mode === 'smooth') {
        let sum = 0;
        let n = 0;
        for (let oy = -1; oy <= 1; oy++) {
          const yy = y + oy;
          if (yy < 0 || yy >= h) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const xx = x + ox;
            if (xx < 0 || xx >= w) continue;
            const ni = yy * w + xx;
            const nh = terrain[ni] === TERRAIN_WATER ? Math.max(height[ni], p.waterLevel) : height[ni];
            sum += nh;
            n++;
          }
        }
        const avg = n > 0 ? sum / n : baseH;
        const k = Math.min(1, (0.18 + p.units * 0.06) * f);
        nextH = baseH + (avg - baseH) * k;
        if (Math.abs(avg - baseH) >= 0.6 && Math.round(nextH) === baseH) nextH = baseH + Math.sign(avg - baseH);
      } else {
        nextH = baseH + (slopeTarget - baseH) * Math.min(1, f * 1.15);
      }

      let finalH = clampHeight(nextH);
      const zoned = zone[idx] > 0;
      if (zoned && finalH <= p.waterLevel) finalH = p.waterLevel + 1;
      const nextT = resolveTerrainForHeight(curT, finalH, p.waterLevel, zoned);
      if (finalH === curH && nextT === curT) continue;
      units += Math.abs(finalH - baseH);
      changes.push({ idx, height: finalH, terrain: nextT });
    }
  }

  return { changes, units };
}

// --- Bina tabanı düzleme ---

export interface FootprintLevelPlan {
  /** Taban hücrelerinin hedef yüksekliği. */
  target: number;
  /** En yüksek - en düşük taban hücresi farkı. */
  relief: number;
  /** Toplam kazı + dolgu birimi (relief ≤ tolerans ise 0). */
  units: number;
  /** Düzlenecek hücreler (relief ≤ tolerans ise boş). */
  cells: number[];
}

export function planFootprintLevel(
  grid: Pick<ModernGrid, 'w' | 'h' | 'terrain' | 'height'>,
  x: number,
  y: number,
  fw: number,
  fh: number,
): FootprintLevelPlan {
  const { w, h, terrain, height } = grid;
  let minH = 999;
  let maxH = -1;
  let sum = 0;
  let n = 0;
  const cells: number[] = [];
  for (let dy = 0; dy < fh; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= h) continue;
    for (let dx = 0; dx < fw; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= w) continue;
      const idx = yy * w + xx;
      if (terrain[idx] === TERRAIN_WATER) continue;
      const hv = height[idx];
      if (hv < minH) minH = hv;
      if (hv > maxH) maxH = hv;
      sum += hv;
      n++;
      cells.push(idx);
    }
  }
  if (n === 0) return { target: 0, relief: 0, units: 0, cells: [] };
  const target = Math.round(sum / n);
  const relief = maxH - minH;
  if (relief <= BUILD_FLAT_TOLERANCE) return { target, relief, units: 0, cells: [] };
  let units = 0;
  for (let i = 0; i < cells.length; i++) units += Math.abs(height[cells[i]] - target);
  return { target, relief, units, cells };
}

// --- Yol eğim sınırı & otomatik tesviye ---

export interface RoadGradePlan {
  ok: boolean;
  /** Değişecek hücre yükseklikleri. */
  changes: Array<{ idx: number; height: number }>;
  units: number;
  /** Tesviye sonrası en dik komşu adım (yükseklik birimi). */
  maxStep: number;
  /** En büyük kazı/dolgu. */
  maxCut: number;
}

/**
 * Sıralı yol karoları boyunca eğimi ROAD_MAX_STEP ile sınırlayan kazı/dolgu profili.
 * fixed(idx): değiştirilemeyen (mevcut yol / su üstü köprü) hücreler.
 */
export function planRoadGrade(
  grid: Pick<ModernGrid, 'w' | 'height' | 'terrain'>,
  path: ReadonlyArray<number>,
  fixed: (idx: number) => boolean,
  maxStep = ROAD_MAX_STEP,
): RoadGradePlan {
  const { w, height, terrain } = grid;
  const n = path.length;
  const prof = new Float64Array(n);
  const isFixed = new Uint8Array(n);
  const adj = new Uint8Array(n); // adj[i] = path[i-1] ile komşu mu
  for (let i = 0; i < n; i++) {
    const idx = path[i];
    prof[i] = height[idx];
    // Su üzerindeki karolar köprüdür (yüzey = su seviyesi); profili bozmasın
    isFixed[i] = fixed(idx) || terrain[idx] === TERRAIN_WATER ? 1 : 0;
    if (i > 0) {
      const a = path[i - 1];
      const ax = a % w;
      const ay = (a - ax) / w;
      const bx = idx % w;
      const by = (idx - bx) / w;
      adj[i] = Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1 ? 1 : 0;
    }
  }

  // İleri-geri Lipschitz kırpma (sabit hücreler oynamaz); birkaç tur yakınsar
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < n; i++) {
      if (!adj[i] || isFixed[i]) continue;
      if (terrain[path[i - 1]] === TERRAIN_WATER) continue;
      const lo = prof[i - 1] - maxStep;
      const hi = prof[i - 1] + maxStep;
      if (prof[i] < lo) prof[i] = lo;
      else if (prof[i] > hi) prof[i] = hi;
    }
    for (let i = n - 2; i >= 0; i--) {
      if (!adj[i + 1] || isFixed[i]) continue;
      if (terrain[path[i + 1]] === TERRAIN_WATER) continue;
      const lo = prof[i + 1] - maxStep;
      const hi = prof[i + 1] + maxStep;
      if (prof[i] < lo) prof[i] = lo;
      else if (prof[i] > hi) prof[i] = hi;
    }
    // Sonraki turda kırpılmış profili kaynağa yakın tutmak için ortalama al (kazı + dolgu dengesi)
    if (pass < 3) {
      for (let i = 0; i < n; i++) {
        if (isFixed[i]) continue;
        prof[i] = (prof[i] * 3 + height[path[i]]) / 4;
      }
    }
  }

  const changes: Array<{ idx: number; height: number }> = [];
  let units = 0;
  let maxCut = 0;
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    if (isFixed[i]) continue;
    const idx = path[i];
    if (seen.has(idx)) continue;
    seen.add(idx);
    const next = clampHeight(prof[i]);
    const d = Math.abs(next - height[idx]);
    if (d === 0) continue;
    if (d > maxCut) maxCut = d;
    units += d;
    changes.push({ idx, height: next });
  }

  // Tesviye sonrası en dik adımı ölç (köprü/su karolarını hariç tut)
  const finalH = (i: number): number => {
    const idx = path[i];
    for (let k = 0; k < changes.length; k++) if (changes[k].idx === idx) return changes[k].height;
    return height[idx];
  };
  let maxStepSeen = 0;
  for (let i = 1; i < n; i++) {
    if (!adj[i]) continue;
    if (terrain[path[i]] === TERRAIN_WATER || terrain[path[i - 1]] === TERRAIN_WATER) continue;
    if (isFixed[i] && isFixed[i - 1]) continue;
    const s = Math.abs(finalH(i) - finalH(i - 1));
    if (s > maxStepSeen) maxStepSeen = s;
  }

  return {
    ok: maxCut <= ROAD_MAX_GRADE_CUT && maxStepSeen <= maxStep + 1,
    changes,
    units,
    maxStep: maxStepSeen,
    maxCut,
  };
}

/** Bir hücre dizisinin en dik komşu adımı (test/araç yardımcısı). */
export function maxPathStep(grid: Pick<ModernGrid, 'w' | 'height' | 'terrain'>, path: ReadonlyArray<number>): number {
  let m = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (grid.terrain[a] === TERRAIN_WATER || grid.terrain[b] === TERRAIN_WATER) continue;
    const s = Math.abs(grid.height[a] - grid.height[b]);
    if (s > m) m = s;
  }
  return m;
}

// --- Harita üretimi için kabartma yardımcıları ---

/** Kara karolarının en yakın su karosuna 4-komşu BFS mesafesi (maxDist üstü = maxDist + 1). */
export function distanceToWater(grid: Pick<ModernGrid, 'w' | 'h' | 'terrain'>, maxDist: number): Uint8Array {
  const { w, h, terrain } = grid;
  const len = w * h;
  const dist = new Uint8Array(len).fill(maxDist + 1);
  const queue = new Int32Array(len);
  let qh = 0;
  let qt = 0;
  for (let i = 0; i < len; i++) {
    if (terrain[i] === TERRAIN_WATER) {
      dist[i] = 0;
      queue[qt++] = i;
    }
  }
  while (qh < qt) {
    const i = queue[qh++];
    const d = dist[i];
    if (d >= maxDist) continue;
    const x = i % w;
    const y = (i - x) / w;
    const nd = d + 1;
    if (x > 0 && dist[i - 1] > nd) {
      dist[i - 1] = nd;
      queue[qt++] = i - 1;
    }
    if (x < w - 1 && dist[i + 1] > nd) {
      dist[i + 1] = nd;
      queue[qt++] = i + 1;
    }
    if (y > 0 && dist[i - w] > nd) {
      dist[i - w] = nd;
      queue[qt++] = i - w;
    }
    if (y < h - 1 && dist[i + w] > nd) {
      dist[i + w] = nd;
      queue[qt++] = i + w;
    }
  }
  return dist;
}

/** Kıyı/nehir kenarı kara karolarını su seviyesine yumuşak rampa ile indirir (kıyı denize doğru eğimlenir). */
export function rampShorelines(grid: ModernGrid, rampWidth: number): void {
  const { terrain, height } = grid;
  const wl = computeWaterLevel(grid);
  const dist = distanceToWater(grid, rampWidth);
  for (let i = 0; i < height.length; i++) {
    const d = dist[i];
    if (d === 0 || d > rampWidth) continue;
    const t = d / (rampWidth + 1);
    const k = t * t * (3 - 2 * t);
    const floor = wl + 2 + d * 0.6;
    const hv = height[i];
    if (hv <= floor) {
      height[i] = clampHeight(Math.max(hv, wl + 1));
      continue;
    }
    height[i] = clampHeight(floor + (hv - floor) * k);
    if (terrain[i] === TERRAIN_ROCK && height[i] <= TERRAIN_ROCK_CLEAR_HEIGHT) terrain[i] = TERRAIN_GRASS;
  }
}

/** Düz başlangıç platosunu çevresine doğru yumuşakça kaynaştırır (keskin plato kenarı bırakmaz). */
export function featherPlateau(
  grid: ModernGrid,
  cx: number,
  cy: number,
  radius: number,
  feather: number,
  plateauHeight: number,
): void {
  const { w, h, terrain, height } = grid;
  const r0 = radius;
  const r1 = radius + feather;
  for (let y = Math.max(0, cy - r1); y <= Math.min(h - 1, cy + r1); y++) {
    for (let x = Math.max(0, cx - r1); x <= Math.min(w - 1, cx + r1); x++) {
      const idx = y * w + x;
      if (terrain[idx] === TERRAIN_WATER) continue;
      // Kare plato (Chebyshev mesafesi) — clearFlatStarterPad ile aynı biçim
      const d = Math.max(Math.abs(x - cx), Math.abs(y - cy));
      if (d <= r0) continue;
      const t = (d - r0) / (r1 - r0);
      const k = t * t * (3 - 2 * t);
      height[idx] = clampHeight(plateauHeight + (height[idx] - plateauHeight) * k);
      if (terrain[idx] === TERRAIN_ROCK && height[idx] <= TERRAIN_ROCK_CLEAR_HEIGHT) terrain[idx] = TERRAIN_GRASS;
    }
  }
}

/** Yollar boyunca eğimi sınırlar (harita üretimi; kazı/dolgu sınırsız). */
export function gradeRoadCells(grid: ModernGrid, paths: ReadonlyArray<ReadonlyArray<number>>): void {
  for (let pass = 0; pass < 3; pass++) {
    for (let p = 0; p < paths.length; p++) {
      const plan = planRoadGrade(grid, paths[p], () => false);
      for (let i = 0; i < plan.changes.length; i++) {
        grid.height[plan.changes[i].idx] = plan.changes[i].height;
      }
    }
  }
  // Yol kenarındaki karoları yola doğru yumuşat (yarma/dolgu şevleri)
  const { w, h, road, terrain, height } = grid;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (road[idx] > 0 || terrain[idx] === TERRAIN_WATER) continue;
      let sum = 0;
      let n = 0;
      const nb = [idx - 1, idx + 1, idx - w, idx + w];
      for (let k = 0; k < 4; k++) {
        if (road[nb[k]] > 0 && terrain[nb[k]] !== TERRAIN_WATER) {
          sum += height[nb[k]];
          n++;
        }
      }
      if (n === 0) continue;
      const avg = sum / n;
      const diff = height[idx] - avg;
      if (Math.abs(diff) > ROAD_MAX_STEP * 1.5) {
        height[idx] = clampHeight(avg + Math.sign(diff) * ROAD_MAX_STEP * 1.5);
      }
    }
  }
}
