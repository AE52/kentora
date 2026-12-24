// Kentora — Tıkalı kavşaktan dolaşan taksi: yolcu alma/bırakma durakları atlanmadan yeni rota.

import type { SmartPathNode } from '../sim/networks';
import type { ModernGrid, ModernIntersectionConfig } from '../sim/types';
import { planTrafficDetour } from './trafficDetour';

export interface TaxiRoute {
  path: SmartPathNode[];
  pickupIdx: number;
  dropIdx: number;
}

/** Sıradaki durağa (yolcu, varış, taksi durağı) dolaşır; kalan rota aynen sürer. */
export function planTaxiDetour(
  grid: ModernGrid,
  intersections: Record<string, ModernIntersectionConfig>,
  route: { path: readonly SmartPathNode[]; pickupIdx: number; dropIdx: number },
  idx: number,
  roomDirs: number,
  seed: number,
): TaxiRoute | null {
  const { path, pickupIdx, dropIdx } = route;
  const stop = [pickupIdx, dropIdx, path.length - 1].find((k) => k >= idx + 2);
  if (stop === undefined) return null;
  const head = planTrafficDetour(grid, intersections, path.slice(0, stop + 1), idx, roomDirs, seed);
  if (!head) return null;
  const end = head[head.length - 1];
  // Hedefe bağlanamadı: sefer burada biter, taksi yeni sefere durağından çıkar
  if (end.x !== path[stop].x || end.y !== path[stop].y) return { path: head, pickupIdx: 0, dropIdx: 0 };
  const shift = (k: number): number => (k >= stop ? k - stop + head.length - 1 : Math.max(0, k - idx));
  return { path: head.concat(path.slice(stop + 1)), pickupIdx: shift(pickupIdx), dropIdx: shift(dropIdx) };
}
