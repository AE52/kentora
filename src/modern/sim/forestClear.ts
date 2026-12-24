// Kentora — Orman kesimi: yol, ray ve yapı kurulan karolarda ağaçlar kesilir (arazi çime döner).
//
// Simülasyon yeni inşaatta arazi kodunu günceller (geri alma `terrain` değerini geri yükler). Eski kayıtlarda
// yol/bina altında orman kodu kalmış olabilir; bu yüzden çizici de `roadHidesTrees` ile yüzey işgaline bakar.

import { hasRoadCrossing, isElevatedRoadCode, isTunnelRoadCode, roadLayerLinkedNeighborCode, roadLayerOnAxis, roadElevCodeOnLayer, roadXElevCode } from './roadElevation';
import { TERRAIN_FOREST, TERRAIN_GRASS, type ModernBuilding, type ModernGrid } from './types';

/** Ana katmandaki tünel karosu yüzeye açılıyor mu (portal ya da açık uç)? */
export function isTunnelPortalCell(grid: ModernGrid, idx: number): boolean {
  if (grid.road[idx] === 0 || !isTunnelRoadCode(grid.roadElev[idx])) return false;
  const x = idx % grid.w;
  const y = (idx - x) / grid.w;
  let tunnelLinks = 0;
  for (let d = 0; d < 4; d++) {
    const dx = d === 0 ? 1 : d === 2 ? -1 : 0;
    const dy = d === 1 ? 1 : d === 3 ? -1 : 0;
    if (roadLayerLinkedNeighborCode(grid, x, y, 0, dx, dy) === 0) continue;
    const nIdx = (y + dy) * grid.w + x + dx;
    const layer = roadLayerOnAxis(grid, nIdx, dx !== 0 ? 0 : 1);
    if (!isTunnelRoadCode(roadElevCodeOnLayer(grid, nIdx, layer))) return true;
    tunnelLinks++;
  }
  // Bağlantısız uç da portal olarak çizilir
  return tunnelLinks <= 1;
}

/**
 * Karodaki yol yüzeyi ağaçlara yer bırakmıyor mu? Zemin ve yükseltilmiş yollar (altındaki açıklık dahil) ile
 * tünel ağızları ağaçsızdır; tünelin üstündeki orman kalır.
 */
export function roadHidesTrees(grid: ModernGrid, idx: number): boolean {
  if (grid.road[idx] === 0) return false;
  if (!isTunnelRoadCode(grid.roadElev[idx])) return true;
  if (hasRoadCrossing(grid, idx) && isElevatedRoadCode(roadXElevCode(grid.roadXMeta[idx]))) return true;
  return isTunnelPortalCell(grid, idx);
}

/** Karoda orman varsa keser; önceki arazi kodunu (geri alma için) ya da orman yoksa undefined döndürür. */
export function fellForestAt(grid: ModernGrid, idx: number): number | undefined {
  if (grid.terrain[idx] !== TERRAIN_FOREST) return undefined;
  grid.terrain[idx] = TERRAIN_GRASS;
  return TERRAIN_FOREST;
}

/** Yapı tabanındaki ağaçları keser. */
export function fellForestInRect(grid: ModernGrid, x: number, y: number, w: number, h: number): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) fellForestAt(grid, yy * grid.w + xx);
  }
}

/** Kereste işletmesinin ham madde aldığı çevre (karo) ve tam prim için gereken orman karosu sayısı. */
const TIMBER_RADIUS = 4;
const TIMBER_FULL_CELLS = 8;

/**
 * Ormancılık uzmanlığının yerel ham madde oranı (0..1). Tesisin kendi tabanındaki ağaçlar inşaatta kesildiği
 * için prim, çevredeki ayakta kalan ormana bakar; ormanı tamamen kesen mahalle primi kaybeder.
 */
export function timberSupply(grid: ModernGrid, b: Pick<ModernBuilding, 'x' | 'y' | 'w' | 'h'>): number {
  let n = 0;
  const y1 = Math.min(grid.h - 1, b.y + b.h - 1 + TIMBER_RADIUS);
  const x1 = Math.min(grid.w - 1, b.x + b.w - 1 + TIMBER_RADIUS);
  for (let y = Math.max(0, b.y - TIMBER_RADIUS); y <= y1; y++) {
    for (let x = Math.max(0, b.x - TIMBER_RADIUS); x <= x1; x++) {
      if (grid.terrain[y * grid.w + x] === TERRAIN_FOREST && ++n >= TIMBER_FULL_CELLS) return 1;
    }
  }
  return n / TIMBER_FULL_CELLS;
}
