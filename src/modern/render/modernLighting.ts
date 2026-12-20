/**
 * Kentora — gece / gündüz aydınlatma yardımcıları.
 *
 * - Küresel renk derecelendirmesi (gün içi anahtar kareler: şafak pembesi, gün beyazı,
 *   gün batımı turuncusu, gece laciverdi) — katman tint'i olarak uygulanır (sprite başına değil).
 * - Pencere ışığı doluluk eğrileri (konut / ticaret / ofis / sanayi / kamu).
 * - Sokak lambası yerleşim planlayıcısı (yol tipine göre tek / çift taraf, otoyol orta refüj).
 * - Ön binaların cephe ışıklarını kapatması için hafif ekran-uzayı örtücü (occluder) ızgarası.
 * - Tek seferlik prosedürel dokular (ışık havuzu, ampul, pencere blokları, vitrin, lamba direği).
 */
import { Rectangle, Texture } from 'pixi.js';

// --- Saf matematik ---

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth01(t: number): number {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
}

function wrapHour(h: number): number {
  return ((h % 24) + 24) % 24;
}

function hash3(a: number, b: number, c: number): number {
  let n = Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

export function lightHash(a: number, b: number, c: number): number {
  return hash3(a, b, c);
}

type ColorKey = readonly [hour: number, color: number];
type ScalarKey = readonly [hour: number, value: number];

function sampleColorKeys(keys: readonly ColorKey[], hour: number): number {
  const h = wrapHour(hour);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (h >= a[0] && h <= b[0]) {
      const span = b[0] - a[0];
      const t = span > 0 ? smooth01((h - a[0]) / span) : 0;
      const ar = (a[1] >> 16) & 255;
      const ag = (a[1] >> 8) & 255;
      const ab = a[1] & 255;
      const r = Math.round(ar + (((b[1] >> 16) & 255) - ar) * t);
      const g = Math.round(ag + (((b[1] >> 8) & 255) - ag) * t);
      const bl = Math.round(ab + ((b[1] & 255) - ab) * t);
      return (r << 16) | (g << 8) | bl;
    }
  }
  return keys[keys.length - 1][1];
}

function sampleScalarKeys(keys: readonly ScalarKey[], hour: number): number {
  const h = wrapHour(hour);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    if (h >= a[0] && h <= b[0]) {
      const span = b[0] - a[0];
      const t = span > 0 ? (h - a[0]) / span : 0;
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return keys[keys.length - 1][1];
}

// --- 1) Küresel gün içi renk derecelendirmesi (çarpımsal katman tint'i) ---

const DAY_GRADE_KEYS: readonly ColorKey[] = [
  [0.0, 0x4f5f96], // derin gece laciverdi
  [4.3, 0x52629a],
  [5.1, 0x6d6aa6], // şafak öncesi mor-mavi
  [5.8, 0xb791b4], // yumuşak eflatun
  [6.4, 0xf3b7bc], // şafak pembesi
  [7.1, 0xffd9cc], // şeftali
  [8.0, 0xfff4ec],
  [9.0, 0xffffff],
  [16.2, 0xffffff],
  [17.2, 0xfff1dd],
  [18.1, 0xffdab0], // altın saat
  [18.9, 0xf2ae86], // gün batımı turuncusu
  [19.6, 0xb28ba4], // alacakaranlık gül/eflatun
  [20.3, 0x7c7aae], // mavi saat
  [21.2, 0x56669c],
  [24.0, 0x4f5f96],
];

/** Zemin/yol/su katmanlarına çarpımsal uygulanan gün içi renk derecelendirmesi. */
export function computeDayGrade(hour: number): number {
  return sampleColorKeys(DAY_GRADE_KEYS, hour);
}

/** Bina/araç/nesne katmanı için biraz daha açık derecelendirme (gece silüetleri okunur kalsın). */
export function computeObjectGrade(grade: number): number {
  const r = (grade >> 16) & 255;
  const g = (grade >> 8) & 255;
  const b = grade & 255;
  const k = 0.1;
  return (
    (Math.round(r + (255 - r) * k) << 16) |
    (Math.round(g + (255 - g) * k) << 8) |
    Math.round(b + (255 - b) * k)
  );
}

/** Pencere ışıkları için karanlık rampası: 0 = tam gün, 1 = tam gece (akşam ~17.4–20.0, sabah ~5.0–7.2). */
export function computeWindowDarkness(hour: number): number {
  const h = wrapHour(hour);
  if (h >= 12) return smooth01((h - 17.4) / 2.6);
  return 1 - smooth01((h - 5.0) / 2.2);
}

/** Sokak lambası rampası (fotosel): akşam ~18.4–19.8 yanar, sabah ~5.4–6.8 söner. */
export function computeLampStrength(hour: number): number {
  const h = wrapHour(hour);
  if (h >= 12) return smooth01((h - 18.4) / 1.4);
  return 1 - smooth01((h - 5.4) / 1.4);
}

// --- 2) Pencere doluluk eğrileri ---

export type WindowUseKind = 'res' | 'com' | 'office' | 'ind' | 'civic24' | 'civic' | 'school' | 'none';

const OCC_RES: readonly ScalarKey[] = [
  [0, 0.38], [1, 0.26], [2.5, 0.14], [4.5, 0.13], [5.5, 0.32], [6.5, 0.55], [8, 0.3],
  [16, 0.34], [18, 0.66], [19.5, 0.84], [21, 0.86], [22.5, 0.7], [24, 0.38],
];
const OCC_COM: readonly ScalarKey[] = [
  [0, 0.3], [2, 0.16], [5, 0.12], [7, 0.45], [9, 0.72], [17, 0.86], [19, 0.96],
  [21.5, 0.9], [23, 0.55], [24, 0.3],
];
const OCC_OFFICE: readonly ScalarKey[] = [
  [0, 0.07], [5, 0.05], [6.5, 0.28], [8, 0.75], [17, 0.86], [18.5, 0.6], [20, 0.36],
  [21.5, 0.17], [23, 0.09], [24, 0.07],
];
const OCC_IND: readonly ScalarKey[] = [
  [0, 0.34], [6, 0.45], [18, 0.55], [22, 0.4], [24, 0.34],
];
const OCC_CIVIC: readonly ScalarKey[] = [
  [0, 0.22], [7, 0.55], [19, 0.7], [22, 0.38], [24, 0.22],
];
const OCC_SCHOOL: readonly ScalarKey[] = [
  [0, 0.03], [6, 0.05], [8, 0.6], [16, 0.5], [18, 0.14], [20, 0.06], [24, 0.03],
];

/** Kullanım türü + saat → pencere bloklarının yanık olma oranı (0..1). */
export function windowOccupancy(kind: WindowUseKind, hour: number, nightEconomy: boolean): number {
  switch (kind) {
    case 'res':
      return sampleScalarKeys(OCC_RES, hour);
    case 'com': {
      let v = sampleScalarKeys(OCC_COM, hour);
      if (nightEconomy) {
        const h = wrapHour(hour);
        if (h >= 21 || h < 4) v = Math.min(0.92, v + 0.28);
      }
      return v;
    }
    case 'office':
      return sampleScalarKeys(OCC_OFFICE, hour);
    case 'ind':
      return sampleScalarKeys(OCC_IND, hour);
    case 'civic24':
      return 0.72;
    case 'civic':
      return sampleScalarKeys(OCC_CIVIC, hour);
    case 'school':
      return sampleScalarKeys(OCC_SCHOOL, hour);
    default:
      return 0;
  }
}

const NO_WINDOW_DEFS = new Set([
  'wind_turbine',
  'solar_farm',
  'city_park',
  'botanical_park',
  'park_plaza',
  'water_tower',
  'power_pylon',
  'cemetery',
  'water_pump',
  'sewage_outfall',
  'metro_entrance',
]);

export function classifyWindowUse(zone: string, defId: string): WindowUseKind {
  if (NO_WINDOW_DEFS.has(defId)) return 'none';
  switch (zone) {
    case 'res_low':
    case 'res_high':
      return 'res';
    case 'com_low':
    case 'com_high':
      return 'com';
    case 'office':
      return 'office';
    case 'ind':
      return 'ind';
    default:
      break;
  }
  if (/hospital|clinic|police|fire|prison|airport|train_station|ferry|bus_depot|tram_depot|taxi/.test(defId)) {
    return 'civic24';
  }
  if (/school|university/.test(defId)) return 'school';
  if (/plant|incinerator|garbage|sewage|cargo|crematorium/.test(defId)) return 'ind';
  return 'civic';
}

// --- 3) Ekran-uzayı cephe örtücü ızgarası ---

/**
 * Görünür binaların izometrik kutu silüetlerini kova (bucket) ızgarasına yazar; bir ışık noktasının
 * kendisinden daha önde çizilen (zIndex'i büyük) bir binanın arkasında kalıp kalmadığını O(k)'da söyler.
 */
export class FacadeOccluders {
  private static readonly CELL = 64;
  private readonly buckets = new Map<number, number[]>();
  private depth: number[] = [];
  private frontX: number[] = [];
  private botY: number[] = [];
  private left: number[] = [];
  private right: number[] = [];
  private topY: number[] = [];
  private slope: number[] = [];
  private count = 0;

  reset(): void {
    this.buckets.clear();
    this.count = 0;
  }

  add(depth: number, frontX: number, botY: number, leftSpan: number, rightSpan: number, topY: number, slope: number): void {
    const i = this.count++;
    // Sprite kutusu sanat eserinden büyüktür (avlu/bahçe/şeffaf kenar payı): silüeti içe daralt ki
    // yalnızca gerçekten binanın gövdesinin arkasında kalan ışıklar kapansın.
    const inset = (leftSpan + rightSpan) * slope * 0.16;
    this.depth[i] = depth;
    this.frontX[i] = frontX + (leftSpan - rightSpan) * 0.12;
    this.botY[i] = botY - inset;
    this.left[i] = leftSpan * 0.7;
    this.right[i] = rightSpan * 0.7;
    this.topY[i] = topY + (botY - topY) * 0.1;
    this.slope[i] = slope;
    const C = FacadeOccluders.CELL;
    const bx0 = Math.floor((frontX - leftSpan) / C);
    const bx1 = Math.floor((frontX + rightSpan) / C);
    const by0 = Math.floor(topY / C);
    const by1 = Math.floor(botY / C);
    for (let by = by0; by <= by1; by++) {
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = (bx + 32768) * 65536 + (by + 32768);
        let arr = this.buckets.get(key);
        if (!arr) {
          arr = [];
          this.buckets.set(key, arr);
        }
        arr.push(i);
      }
    }
  }

  /** (px, py) noktası, derinliği `depth`ten büyük bir binanın silüeti içinde mi? */
  isOccluded(px: number, py: number, depth: number): boolean {
    const C = FacadeOccluders.CELL;
    const key = (Math.floor(px / C) + 32768) * 65536 + (Math.floor(py / C) + 32768);
    const arr = this.buckets.get(key);
    if (!arr) return false;
    for (let k = 0; k < arr.length; k++) {
      const i = arr[k];
      if (this.depth[i] <= depth) continue;
      const fx = this.frontX[i];
      const dx = px - fx;
      if (dx < -this.left[i] || dx > this.right[i]) continue;
      const m = this.slope[i];
      const bottom = this.botY[i] - Math.abs(dx) * m;
      if (py > bottom) continue;
      const backX = fx + (this.right[i] - this.left[i]);
      const top = this.topY[i] + Math.abs(px - backX) * m;
      if (py < top) continue;
      return true;
    }
    return false;
  }
}

// --- 4) Sokak lambası yerleşim planlayıcısı ---

export interface LampRoadInfo {
  /** Yol merkezinden kaldırım kenarına grid birimi uzaklık. */
  edge: number;
  /** Geniş yol: iki tarafa karşılıklı direk. */
  bothSides: boolean;
  /** Otoyol: orta refüjde çift kollu yüksek direk. */
  median: boolean;
  highway: boolean;
}

export interface LampSpot {
  /** Direk ayağı (grid uzayı). */
  gx: number;
  gy: number;
  /** Işık havuzu merkezi (grid uzayı). */
  poolGx: number;
  poolGy: number;
  /** İkinci havuz (yalnızca çift kollu refüj direklerinde). */
  pool2Gx: number;
  pool2Gy: number;
  /** Kol ekranda sağa mı bakıyor (false → sprite yatay çevrilir). */
  armRight: boolean;
  kind: 'street' | 'highway' | 'median' | 'none';
  /** Kavşak: daha güçlü merkez aydınlatması. */
  junction: boolean;
  /** Viyadük yükseltmesi (1) veya yer seviyesi (0). */
  elevated: boolean;
  /** Direğin ait olduğu yol hücresi (derinlik sıralaması için). */
  cellX: number;
  cellY: number;
  /** 0..1 deterministik kademeli yanma eşiği. */
  seed: number;
}

function makeSpot(): LampSpot {
  return {
    gx: 0,
    gy: 0,
    poolGx: 0,
    poolGy: 0,
    pool2Gx: 0,
    pool2Gy: 0,
    armRight: true,
    kind: 'street',
    junction: false,
    elevated: false,
    cellX: 0,
    cellY: 0,
    seed: 0,
  };
}

/**
 * Görünür (dolgulu) dikdörtgendeki yol hücrelerine düzenli aralıklı sokak lambası yerleştirir.
 * `out` dizisi yeniden kullanılır (sıfır GC); yerleştirilen lamba sayısını döner.
 */
export function planStreetLamps(
  road: Uint8Array,
  roadElev: Uint8Array | undefined,
  w: number,
  h: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  roadInfo: (code: number) => LampRoadInfo,
  out: LampSpot[],
  maxCount: number,
): number {
  let n = 0;
  const push = (): LampSpot | null => {
    if (n >= maxCount) return null;
    let s = out[n];
    if (!s) {
      s = makeSpot();
      out[n] = s;
    }
    n++;
    s.junction = false;
    s.pool2Gx = 0;
    s.pool2Gy = 0;
    return s;
  };
  const isRoad = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && road[y * w + x] > 0;

  for (let y = minY; y <= maxY && n < maxCount; y++) {
    for (let x = minX; x <= maxX && n < maxCount; x++) {
      const idx = y * w + x;
      const code = road[idx];
      if (code === 0) continue;
      const elev = roadElev ? roadElev[idx] : 0;
      if (elev === 2) continue; // tünel içi
      const E = isRoad(x + 1, y);
      const W = isRoad(x - 1, y);
      const S = isRoad(x, y + 1);
      const N = isRoad(x, y - 1);
      const alongX = E || W;
      const alongY = N || S;
      const info = roadInfo(code);
      const cx = x + 0.5;
      const cy = y + 0.5;
      const seed = hash3(x, y, 911);

      if (alongX && alongY) {
        // Kavşak / köşe: dış köşeye tek direk + kavşak ortasına güçlü havuz
        const deg = (E ? 1 : 0) + (W ? 1 : 0) + (S ? 1 : 0) + (N ? 1 : 0);
        if (deg < 3 && ((x + y) & 1) === 1) continue;
        const sx = E && !W ? -1 : W && !E ? 1 : -1;
        const sy = S && !N ? -1 : N && !S ? 1 : -1;
        const s = push();
        if (!s) break;
        const e = Math.min(info.edge, 0.44);
        s.gx = cx + sx * e;
        s.gy = cy + sy * e;
        s.poolGx = cx + sx * e * 0.25;
        s.poolGy = cy + sy * e * 0.25;
        s.armRight = (cx - cy) > (s.gx - s.gy);
        s.kind = info.highway ? 'highway' : 'street';
        s.junction = deg >= 3;
        s.elevated = elev === 1 || elev >= 3; // +1..+4 yükseltilmiş kot
        s.cellX = x;
        s.cellY = y;
        s.seed = seed;
        continue;
      }

      // Düz yol parçası (veya çıkmaz/tekil hücre): akış ekseni boyunca 2 hücrede bir
      const runAlongX = alongX || !alongY;
      const along = runAlongX ? x : y;
      if ((along & 1) !== 0) continue;
      const placeSide = (side: number, kind: LampSpot['kind']) => {
        const s = push();
        if (!s) return;
        const e = info.edge;
        if (runAlongX) {
          s.gx = cx;
          s.gy = cy + side * e;
          s.poolGx = cx;
          s.poolGy = cy + side * e * 0.42;
        } else {
          s.gx = cx + side * e;
          s.gy = cy;
          s.poolGx = cx + side * e * 0.42;
          s.poolGy = cy;
        }
        s.armRight = (cx - cy) > (s.gx - s.gy);
        s.kind = kind;
        s.elevated = elev === 1 || elev >= 3; // +1..+4 yükseltilmiş kot
        s.cellX = x;
        s.cellY = y;
        s.seed = hash3(x, y, 911 + side);
      };

      if (info.median) {
        const s = push();
        if (!s) break;
        s.gx = cx;
        s.gy = cy;
        const off = info.edge * 0.5;
        if (runAlongX) {
          s.poolGx = cx;
          s.poolGy = cy - off;
          s.pool2Gx = cx;
          s.pool2Gy = cy + off;
        } else {
          s.poolGx = cx - off;
          s.poolGy = cy;
          s.pool2Gx = cx + off;
          s.pool2Gy = cy;
        }
        s.armRight = true;
        s.kind = 'median';
        s.elevated = elev === 1 || elev >= 3; // +1..+4 yükseltilmiş kot
        s.cellX = x;
        s.cellY = y;
        s.seed = seed;
      } else if (info.bothSides) {
        placeSide(-1, info.highway ? 'highway' : 'street');
        placeSide(1, info.highway ? 'highway' : 'street');
      } else {
        // Dar yolda karşılıklı değil, şaşırtmalı (zig-zag) tek taraf
        const side = ((along >> 1) & 1) === 0 ? -1 : 1;
        placeSide(side, info.highway ? 'highway' : 'street');
      }
    }
  }
  return n;
}

// --- 5) Prosedürel dokular (tek seferlik, paylaşımlı) ---

export interface NightLightingTextures {
  /** Yer düzlemi ışık havuzu (yuvarlak; izometrik için y ekseninde 0.5 ölçeklenir). */
  pool: Texture;
  /** Keskin ampul çekirdeği + hale. */
  bulb: Texture;
  /** Yumuşak geniş parıltı. */
  glow: Texture;
  /** Vitrin / zemin kat şeridi. */
  storefront: Texture;
  /** 4 sütun × 2 kat pencere blokları (8 farklı yanık/sönük deseni). */
  windowBlocks: Texture[];
  /** 2 bölmeli tek kat ev penceresi (4 desen). */
  housePanes: Texture[];
  /** Doku piksel boyutları (ölçek hesapları için). */
  poolSize: number;
  bulbSize: number;
  glowSize: number;
  storeW: number;
  storeH: number;
  blockW: number;
  blockH: number;
  houseW: number;
  houseH: number;
}

export interface LampPostTextures {
  street: Texture;
  highway: Texture;
  median: Texture;
  /** Doku piksel → dünya ölçeği (2× çözünürlükte çizildi). */
  texScale: number;
  /** Ayak noktası anchor'ları (kenar direkleri / refüj direği). */
  sideAnchorX: number;
  medianAnchorX: number;
  anchorY: number;
  /** Ampulün direk ayağına göre dünya ofseti (kol sağa bakarken). */
  streetHead: { dx: number; dy: number };
  highwayHead: { dx: number; dy: number };
  medianHead: { dx: number; dy: number };
}

let sharedNightTex: NightLightingTextures | null = null;
let sharedPostTex: LampPostTextures | null = null;

export function getNightLightingTextures(): NightLightingTextures | null {
  if (sharedNightTex) return sharedNightTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // (0,0,128,128) yer ışık havuzu: yumuşak, geniş Gauss benzeri düşüş
  {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.2, 'rgba(255,255,255,0.74)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.36)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  // (128,0,64,64) ampul: parlak çekirdek + kısa hale
  {
    const g = ctx.createRadialGradient(160, 32, 0, 160, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.12, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.4)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(128, 0, 64, 64);
  }
  // (192,0,64,64) geniş yumuşak parıltı
  {
    const g = ctx.createRadialGradient(224, 32, 0, 224, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,0.8)');
    g.addColorStop(0.4, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(192, 0, 64, 64);
  }
  // (256,0,128,32) vitrin şeridi: cam bölmeli parlak bant + üstte ince tabela çizgisi
  {
    const ox = 256;
    const gx = ctx.createLinearGradient(ox, 0, ox + 128, 0);
    gx.addColorStop(0, 'rgba(255,255,255,0)');
    gx.addColorStop(0.08, 'rgba(255,255,255,0.92)');
    gx.addColorStop(0.92, 'rgba(255,255,255,0.92)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gx;
    ctx.fillRect(ox, 10, 128, 18);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    for (let i = 1; i < 7; i++) ctx.fillRect(ox + i * 18.3, 10, 2, 18);
    ctx.globalCompositeOperation = 'source-over';
    const gs = ctx.createLinearGradient(ox, 0, ox + 128, 0);
    gs.addColorStop(0, 'rgba(255,255,255,0)');
    gs.addColorStop(0.18, 'rgba(255,255,255,0.8)');
    gs.addColorStop(0.82, 'rgba(255,255,255,0.8)');
    gs.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gs;
    ctx.fillRect(ox, 4, 128, 3);
  }

  // Pencere bölmesi: keskin kenarlı, tavana yakın biraz daha parlak, 1 px hafif cam halesi
  const pane = (x: number, y: number, pw: number, ph: number, bright: number) => {
    ctx.fillStyle = `rgba(255,255,255,${bright * 0.14})`;
    ctx.fillRect(x - 1, y - 1, pw + 2, ph + 2);
    const g = ctx.createLinearGradient(0, y, 0, y + ph);
    g.addColorStop(0, `rgba(255,255,255,${bright})`);
    g.addColorStop(1, `rgba(255,255,255,${bright * 0.7})`);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, pw, ph);
    // Pencere ortası kayıt (doğrama) çizgisi
    ctx.fillStyle = `rgba(0,0,0,0.35)`;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillRect(x, y + ph * 0.42, pw, 1);
    ctx.globalCompositeOperation = 'source-over';
  };

  // (0,128)–(512,160): 8 × (64×32) blok; her blok 4 sütun × 2 kat, hücre 16×16, bölme 7×9
  const blockW = 64;
  const blockH = 32;
  const blockFrames: Rectangle[] = [];
  for (let p = 0; p < 8; p++) {
    const ox = p * blockW;
    const oy = 128;
    let litCount = 0;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        const r = hash3(p, row * 4 + col, 517);
        const forceLit = litCount === 0 && row === 1 && col === 3;
        if (r < 0.32 && !forceLit) continue;
        litCount++;
        const bright = 0.68 + hash3(p, row * 4 + col, 733) * 0.32;
        pane(ox + col * 16 + 4.5, oy + row * 16 + 3.5, 7, 9, bright);
      }
    }
    blockFrames.push(new Rectangle(ox, oy, blockW, blockH));
  }
  // (0,176)–(128,192): 4 × (32×16) ev penceresi desenleri (2 bölme, biri sönük olabilir)
  const houseW = 32;
  const houseH = 16;
  const houseFrames: Rectangle[] = [];
  const housePatterns: Array<[boolean, boolean]> = [
    [true, true],
    [true, false],
    [false, true],
    [true, true],
  ];
  for (let p = 0; p < housePatterns.length; p++) {
    const ox = p * houseW;
    const oy = 176;
    const [a, b] = housePatterns[p];
    if (a) pane(ox + 5, oy + 3, 8, 10, 0.95);
    if (b) pane(ox + 19, oy + 3, 8, 10, 0.86);
    houseFrames.push(new Rectangle(ox, oy, houseW, houseH));
  }

  const base = Texture.from(canvas);
  base.source.scaleMode = 'linear';
  base.source.addressMode = 'clamp-to-edge';
  const sub = (r: Rectangle) => new Texture({ source: base.source, frame: r });

  sharedNightTex = {
    pool: sub(new Rectangle(0, 0, 128, 128)),
    bulb: sub(new Rectangle(128, 0, 64, 64)),
    glow: sub(new Rectangle(192, 0, 64, 64)),
    storefront: sub(new Rectangle(256, 0, 128, 32)),
    windowBlocks: blockFrames.map(sub),
    housePanes: houseFrames.map(sub),
    poolSize: 128,
    bulbSize: 64,
    glowSize: 64,
    storeW: 128,
    storeH: 32,
    blockW,
    blockH,
    houseW,
    houseH,
  };
  return sharedNightTex;
}

let sharedSkyTex: { vignette: Texture; horizon: Texture } | null = null;

/** Ekran-uzayı atmosfer dokuları: kenar karartma (vinyet) ve üstten inen ufuk parıltısı degradesi. */
export function getAtmosphereTextures(): { vignette: Texture; horizon: Texture } | null {
  if (sharedSkyTex) return sharedSkyTex;
  if (typeof document === 'undefined') return null;
  const vc = document.createElement('canvas');
  vc.width = 256;
  vc.height = 256;
  const vctx = vc.getContext('2d');
  const hc = document.createElement('canvas');
  hc.width = 4;
  hc.height = 256;
  const hctx = hc.getContext('2d');
  if (!vctx || !hctx) return null;
  const vg = vctx.createRadialGradient(128, 128, 40, 128, 128, 182);
  vg.addColorStop(0, 'rgba(255,255,255,0)');
  vg.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  vg.addColorStop(1, 'rgba(255,255,255,0.85)');
  vctx.fillStyle = vg;
  vctx.fillRect(0, 0, 256, 256);
  const hg = hctx.createLinearGradient(0, 0, 0, 256);
  hg.addColorStop(0, 'rgba(255,255,255,1)');
  hg.addColorStop(0.35, 'rgba(255,255,255,0.4)');
  hg.addColorStop(1, 'rgba(255,255,255,0)');
  hctx.fillStyle = hg;
  hctx.fillRect(0, 0, 4, 256);
  const vignette = Texture.from(vc);
  vignette.source.scaleMode = 'linear';
  const horizon = Texture.from(hc);
  horizon.source.scaleMode = 'linear';
  sharedSkyTex = { vignette, horizon };
  return sharedSkyTex;
}

const HORIZON_KEYS: readonly ColorKey[] = [
  [0.0, 0x0b1430],
  [4.6, 0x0b1430],
  [5.6, 0x3a2a5a],
  [6.3, 0xff8fa0], // şafak pembesi
  [7.2, 0xffc9a0],
  [8.2, 0x000000],
  [16.8, 0x000000],
  [18.0, 0xffb060],
  [18.9, 0xff7a3c], // gün batımı turuncusu
  [19.7, 0x9a4a7a],
  [20.6, 0x1a2450],
  [24.0, 0x0b1430],
];

/**
 * Ekran-uzayı atmosfer parametreleri: ufuk parıltısı rengi/alfası (toplamsal) ve gece vinyet alfası.
 */
export function computeAtmosphere(hour: number): { horizonColor: number; horizonAlpha: number; vignetteAlpha: number } {
  const h = wrapHour(hour);
  const horizonColor = sampleColorKeys(HORIZON_KEYS, h);
  const dawn = 1 - Math.abs(h - 6.5) / 1.6;
  const dusk = 1 - Math.abs(h - 18.9) / 1.9;
  const warm = Math.max(0, dawn, dusk);
  const night = computeWindowDarkness(h);
  return {
    horizonColor,
    horizonAlpha: clamp01(smooth01(warm) * 0.3 + night * 0.12),
    vignetteAlpha: clamp01(night * 0.5 + smooth01(warm) * 0.12),
  };
}

/**
 * Gerçekçi ince sokak lambası direkleri (2× çözünürlükte çizilir; sprite 0.5 ölçekle kullanılır).
 * Normal karışımla nesne katmanında çizilir; gündüz de görünür, gece renk derecelendirmesiyle kararır.
 */
export function getLampPostTextures(): LampPostTextures | null {
  if (sharedPostTex) return sharedPostTex;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const POLE = '#4a515b';
  const POLE_HI = '#8a939e';
  const HEAD = '#353b43';
  const LENS = '#f4ecd6';

  // Kolu sağa bakan direk: ayak (cx, baseY), yükseklik hPx, kol uzunluğu armPx
  const drawPost = (cx: number, baseY: number, hPx: number, armPx: number, doubleArm: boolean): void => {
    const topY = baseY - hPx;
    // Taban kaidesi
    ctx.fillStyle = '#3a4048';
    ctx.fillRect(cx - 2.2, baseY - 3, 4.4, 3);
    // Gövde (hafif konik) + ışık alan kenar
    ctx.fillStyle = POLE;
    ctx.beginPath();
    ctx.moveTo(cx - 1.5, baseY - 2);
    ctx.lineTo(cx + 1.5, baseY - 2);
    ctx.lineTo(cx + 1.0, topY + 2);
    ctx.lineTo(cx - 1.0, topY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = POLE_HI;
    ctx.fillRect(cx - 1.0, topY + 3, 0.8, hPx - 6);
    const arm = (dir: number) => {
      // Hafif kavisli kol
      ctx.strokeStyle = POLE;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, topY + 3);
      ctx.quadraticCurveTo(cx + dir * armPx * 0.35, topY - 1.5, cx + dir * armPx, topY);
      ctx.stroke();
      // Armatür başlığı (kobra başı) + alt lens
      const hx = cx + dir * armPx;
      ctx.fillStyle = HEAD;
      ctx.beginPath();
      ctx.ellipse(hx, topY + 0.6, 4.2, 1.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = LENS;
      ctx.fillRect(hx - 2.8, topY + 1.6, 5.6, 1.1);
    };
    arm(1);
    if (doubleArm) arm(-1);
  };

  // Kare 1 (0,0,32,96): şehir içi direk — 2× ölçek: 44 px yükseklik (dünyada ~22 px)
  drawPost(10, 94, 44, 11, false);
  // Kare 2 (32,0,32,96): otoyol kenar direği — 60 px (dünyada ~30 px)
  drawPost(42, 94, 60, 13, false);
  // Kare 3 (64,0,32,96): otoyol refüj çift kollu direk
  drawPost(80, 94, 62, 10.5, true);

  const base = Texture.from(canvas);
  base.source.scaleMode = 'linear';
  base.source.addressMode = 'clamp-to-edge';
  // Anchor: ayak noktası (direk x, taban y=94) — kare içindeki göreli konum
  const street = new Texture({ source: base.source, frame: new Rectangle(0, 0, 32, 96) });
  const highway = new Texture({ source: base.source, frame: new Rectangle(32, 0, 32, 96) });
  const median = new Texture({ source: base.source, frame: new Rectangle(64, 0, 32, 96) });

  const s = 0.5;
  sharedPostTex = {
    street,
    highway,
    median,
    texScale: s,
    sideAnchorX: 10 / 32,
    medianAnchorX: 16 / 32,
    anchorY: 95 / 96,
    streetHead: { dx: 11 * s, dy: -(44 - 2) * s },
    highwayHead: { dx: 13 * s, dy: -(60 - 2) * s },
    medianHead: { dx: 10.5 * s, dy: -(62 - 2) * s },
  };
  return sharedPostTex;
}
