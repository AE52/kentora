// Kentora — mini harita çizimi: karo başına bir piksel (kuşbakışı), etkin bilgi katmanıyla boyanır.
import { ZONE_CATALOG } from '../sim/catalog';
import type { ModernCityState, ModernOverlay } from '../sim/types';
import { ZONE_CODE_TO_TYPE } from '../sim/types';

type Rgb = readonly [number, number, number];

export type OverlaySampler = (idx: number, overlay: ModernOverlay) => { color: number; alpha: number } | null;

// çim, kum, su, kaya, orman (TERRAIN_* kod sırası)
const TERRAIN_RGB: readonly Rgb[] = [
  [104, 142, 88],
  [205, 187, 138],
  [44, 98, 148],
  [128, 130, 134],
  [62, 104, 66],
];
const ROAD_RGB: Rgb = [222, 228, 238];
const HIGHWAY_RGB: Rgb = [250, 214, 128];
const CIVIC_RGB: Rgb = [238, 122, 92];
const WATER_CODE = 2;

function hexRgb(hex: string): Rgb {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const ZONE_RGB: readonly (Rgb | null)[] = ZONE_CODE_TO_TYPE.map((z) =>
  z === 'none' ? null : hexRgb(ZONE_CATALOG[z].color),
);

/** FNV-1a: mini haritanın gösterdiği katmanların özeti; değişmediyse yeniden çizilmez. */
export function minimapSignature(state: ModernCityState, overlay: ModernOverlay): number {
  const g = state.grid;
  let h = 2166136261;
  const mix = (arr: ArrayLike<number>): void => {
    for (let i = 0; i < arr.length; i++) h = Math.imul(h ^ arr[i], 16777619);
  };
  mix(g.terrain);
  mix(g.road);
  mix(g.zone);
  mix(g.occ);
  mix(g.unlockedTiles);
  switch (overlay) {
    case 'none':
      break;
    case 'power':
      mix(g.powered);
      mix(g.powerLine);
      break;
    case 'water':
      mix(g.watered);
      mix(g.sewaged);
      mix(g.pipe);
      break;
    case 'traffic':
      mix(g.traffic);
      break;
    case 'land_value':
      mix(g.landValue);
      break;
    case 'pollution':
      mix(g.pollution);
      break;
    case 'water_pollution':
      if (state.waterQuality) mix(state.waterQuality.pol);
      break;
    case 'noise':
      mix(g.noise);
      break;
    case 'health':
      mix(g.healthCov);
      break;
    case 'fire':
      mix(g.fireCov);
      break;
    case 'police':
      mix(g.policeCov);
      break;
    case 'education':
      mix(g.eduCov);
      break;
    case 'transit':
      for (const l of state.transitLines) mix([l.id, l.routeRev ?? 0, l.path?.length ?? 0]);
      break;
  }
  for (let i = 0; i < overlay.length; i++) h = Math.imul(h ^ overlay.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Su katmanı haritada boru çizimiyle gösterilir; mini haritada karo rengiyle: mavi sulu, turuncu kanalizasyonsuz, kırmızı susuz. */
function sampleWater(state: ModernCityState, idx: number): { color: number; alpha: number } | null {
  const g = state.grid;
  if (g.pipe[idx] === 1) return { color: 0x8ef3ff, alpha: 0.95 };
  if (g.occ[idx] < 0 && g.zone[idx] === 0) return null;
  if (g.watered[idx] === 0) return { color: 0xe85468, alpha: 0.75 };
  return g.sewaged[idx] === 0 ? { color: 0xf0b44c, alpha: 0.7 } : { color: 0x28a7f5, alpha: 0.7 };
}

/** Haritayı `out` içine (w×h RGBA) yazar. */
export function paintMinimap(
  state: ModernCityState,
  overlay: ModernOverlay,
  sample: OverlaySampler,
  out: Uint8ClampedArray,
): void {
  const g = state.grid;
  const { w, h } = g;
  const tinted = overlay !== 'none';
  const civic = new Set<number>();
  for (const b of state.buildings) if (b.zone === 'none') civic.add(b.id);

  for (let idx = 0; idx < w * h; idx++) {
    const terrain = g.terrain[idx];
    let [r, gr, b] = TERRAIN_RGB[terrain] ?? TERRAIN_RGB[0];
    if (terrain !== WATER_CODE) {
      // Hafif kabartma: yüksek yerler aydınlık
      const k = 0.86 + (g.height[idx] / 255) * 0.42;
      r *= k;
      gr *= k;
      b *= k;
    }
    const zone = ZONE_RGB[g.zone[idx]];
    const occ = g.occ[idx];
    if (g.road[idx] > 0) {
      [r, gr, b] = g.road[idx] >= 5 ? HIGHWAY_RGB : ROAD_RGB;
    } else if (occ >= 0) {
      // Binalar imar renginden daha dolu; kamu yapıları mercan
      [r, gr, b] = zone && !civic.has(occ) ? zone : CIVIC_RGB;
    } else if (zone) {
      r = r * 0.45 + zone[0] * 0.55;
      gr = gr * 0.45 + zone[1] * 0.55;
      b = b * 0.45 + zone[2] * 0.55;
    }

    if (tinted) {
      // Zemin griye çekilir ki katman renkleri okunabilsin
      const lum = (r * 0.3 + gr * 0.59 + b * 0.11) * 0.85;
      r = lum + (r - lum) * 0.2;
      gr = lum + (gr - lum) * 0.2;
      b = lum + (b - lum) * 0.2;
      // Toplu taşımada karo örneği yalnız karartmadır; hatlar aşağıda çizilir
      const s =
        overlay === 'water' ? sampleWater(state, idx) : overlay === 'transit' ? null : sample(idx, overlay);
      if (s) {
        // Tek piksellik karoda aynı saydamlık soluk kalır; biraz güçlendir
        const a = Math.min(1, s.alpha * 1.35);
        r += (((s.color >> 16) & 255) - r) * a;
        gr += (((s.color >> 8) & 255) - gr) * a;
        b += ((s.color & 255) - b) * a;
      }
    }

    const x = idx % w;
    const tile = Math.floor((idx - x) / w / g.tileSize) * g.tileCols + Math.floor(x / g.tileSize);
    if (g.unlockedTiles[tile] !== 1) {
      r *= 0.62;
      gr *= 0.62;
      b *= 0.66;
    }
    const o = idx * 4;
    out[o] = r;
    out[o + 1] = gr;
    out[o + 2] = b;
    out[o + 3] = 255;
  }

  if (overlay === 'transit') {
    for (const line of state.transitLines) {
      const [r, gr, b] = hexRgb(line.broken ? '#e85468' : line.color);
      for (const p of line.path ?? []) {
        const o = (p.y * w + p.x) * 4;
        out[o] = r;
        out[o + 1] = gr;
        out[o + 2] = b;
      }
    }
  }
}
