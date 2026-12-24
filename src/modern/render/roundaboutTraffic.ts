// Kentora — Dönel kavşak (tek şeritli halka) araç geometrisi ve halka içi takip kuralları.
//
// Sağdan akan trafikte araçlar adanın çevresinde yukarıdan bakınca saat yönünün TERSİNE döner. Izgarada
// +x ekranda güneydoğu, +y güneybatıdır (y aşağı); bu düzende batıdan giren araç sağa kıvrılıp önce güney,
// sonra doğu, sonra kuzey çıkışını görür. İzometrik izdüşüm yön çevirmediği için ekranda da aynı kalır.
//
// Kanonik çerçeve: araç batıdan (yön 0) girer, merkez (0,0). Diğer girişler 90°'lik dönüşlerdir.
// Yol konumu `s` gerçek uzunluktur: s=0 merkeze ZONE uzaklıkta giriş, s=L aynı uzaklıkta çıkış.

export const ROUNDABOUT_ZONE = 0.5;
/** Halka şeridinin orta çizgisi (karo). Ada yarıçapı 0.254, dış asfalt 0.508. */
export const ROUNDABOUT_RADIUS = 0.375;
/** Orta adanın yarıçapı (karo). */
export const ROUNDABOUT_ISLAND = 0.254;
/** Halkadaki araçların toplam (boy + boşluk) uzunluğu bunu aşamaz → halka asla tıkanmaz. */
export const ROUNDABOUT_LOAD = 2 * Math.PI * ROUNDABOUT_RADIUS * 0.76;
/** Çıkış yayında kuyruğu halkadan bu kadar ayrılan araç artık halkadakileri engellemez. */
const EXIT_CLEAR = 0.21;
const SAMPLES = 60;
const TAU = Math.PI * 2;

export interface RoundaboutPath {
  length: number;
  /** Çeyrek tur sayısı: 1 sağ, 2 düz, 3 sol, 4 U dönüşü. */
  quarters: number;
  xs: Float64Array;
  ys: Float64Array;
  /** Örneklerdeki dönüş ilerlemesi (rad; batı = 0, güney = π/2 …), azalmayan. */
  ang: Float64Array;
  /** Halkaya katılma ve halkadan ayrılma konumu (s). */
  merge: number;
  depart: number;
}

/** Girişten çıkışa kaç çeyrek tur atılır (sağ 1, düz 2, sol 3, U 4)? */
export function roundaboutQuarters(inDir: number, outDir: number): number {
  const q = (2 - outDir - (4 - inDir)) & 3;
  return q === 0 ? 4 : q;
}

/** Halkada kullanılan çeyreklerin bit maskesi (bit 0: batı→güney). */
export function roundaboutMask(inDir: number, outDir: number): number {
  const q0 = (4 - inDir) & 3;
  const n = roundaboutQuarters(inDir, outDir);
  let m = 0;
  for (let k = 0; k < n; k++) m |= 1 << ((q0 + k) & 3);
  return m;
}

function buildPath(quarters: number, laneIn: number, laneOut: number): RoundaboutPath {
  const Z = ROUNDABOUT_ZONE;
  const R = ROUNDABOUT_RADIUS;
  const px: number[] = [];
  const py: number[] = [];
  const cubic = (x0: number, y0: number, h0x: number, h0y: number, x1: number, y1: number, h1x: number, h1y: number): void => {
    const k = Math.hypot(x1 - x0, y1 - y0) * 0.38;
    for (let i = px.length > 0 ? 1 : 0; i <= 24; i++) {
      const u = i / 24;
      const m = 1 - u;
      const b0 = m * m * m;
      const b1 = 3 * m * m * u;
      const b2 = 3 * m * u * u;
      const b3 = u * u * u;
      px.push(b0 * x0 + b1 * (x0 + h0x * k) + b2 * (x1 - h1x * k) + b3 * x1);
      py.push(b0 * y0 + b1 * (y0 + h0y * k) + b2 * (y1 - h1y * k) + b3 * y1);
    }
  };
  // Çıkış yönü: 1 çeyrek → +y, 2 → +x, 3 → −y, 4 → −x
  const ox = quarters === 2 ? 1 : quarters === 4 ? -1 : 0;
  const oy = quarters === 1 ? 1 : quarters === 3 ? -1 : 0;
  const exitX = ox * Z - oy * laneOut;
  const exitY = oy * Z + ox * laneOut;
  const lead = (lane: number): number => Math.max(0.7, Math.asin(Math.min(0.95, lane / R)) + 0.28);
  const a0 = lead(laneIn);
  const a1 = quarters * (Math.PI / 2) - lead(laneOut);
  let mergeAt = -1;
  let departAt = -1;
  if (a1 <= a0) {
    // Sağa dönüş geniş şeritten: halkaya girmeden dış kenardan tek yay
    cubic(-Z, laneIn, 1, 0, exitX, exitY, ox, oy);
  } else {
    // İlerleme açısı a için halka noktası: batıdan başlayıp +y'ye (güney) döner
    cubic(-Z, laneIn, 1, 0, -Math.cos(a0) * R, Math.sin(a0) * R, Math.sin(a0), Math.cos(a0));
    mergeAt = px.length - 1;
    const steps = Math.max(2, Math.ceil((a1 - a0) / 0.09));
    for (let i = 1; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      px.push(-Math.cos(a) * R);
      py.push(Math.sin(a) * R);
    }
    departAt = px.length - 1;
    cubic(-Math.cos(a1) * R, Math.sin(a1) * R, Math.sin(a1), Math.cos(a1), exitX, exitY, ox, oy);
  }
  const cum = [0];
  for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + Math.hypot(px[i] - px[i - 1], py[i] - py[i - 1]));
  const length = cum[cum.length - 1];
  const xs = new Float64Array(SAMPLES + 1);
  const ys = new Float64Array(SAMPLES + 1);
  const ang = new Float64Array(SAMPLES + 1);
  let k = 0;
  let prev = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    const s = (length * i) / SAMPLES;
    while (k < cum.length - 2 && cum[k + 1] < s) k++;
    const f = (s - cum[k]) / Math.max(1e-9, cum[k + 1] - cum[k]);
    xs[i] = px[k] + (px[k + 1] - px[k]) * f;
    ys[i] = py[k] + (py[k + 1] - py[k]) * f;
    let a = Math.atan2(ys[i], -xs[i]);
    while (a < prev - Math.PI) a += TAU;
    prev = Math.max(prev, a);
    ang[i] = prev;
  }
  return {
    length,
    quarters,
    xs,
    ys,
    ang,
    merge: mergeAt >= 0 ? cum[mergeAt] : length * 0.5,
    depart: departAt >= 0 ? cum[departAt] : length * 0.5,
  };
}

const cache = new Map<number, RoundaboutPath>();

/** Giriş/çıkış yönü ve şerit ofsetleri için (önbellekli) dönel kavşak yolu. */
export function roundaboutPath(inDir: number, outDir: number, laneIn: number, laneOut: number): RoundaboutPath {
  const q = roundaboutQuarters(inDir, outDir);
  const key = (Math.round(laneIn * 1000) * 1000 + Math.round(laneOut * 1000)) * 8 + q;
  let p = cache.get(key);
  if (!p) {
    p = buildPath(q, laneIn, laneOut);
    cache.set(key, p);
  }
  return p;
}

/** Dönel kavşak yolunda s konumundaki poz (merkez cx, cy). */
export function roundaboutPose(
  p: RoundaboutPath,
  inDir: number,
  cx: number,
  cy: number,
  s: number,
  out: { x: number; y: number; hx: number; hy: number },
): void {
  const f = Math.min(SAMPLES, Math.max(0, (s / p.length) * SAMPLES));
  const i = Math.min(SAMPLES - 1, Math.floor(f));
  const u = f - i;
  const x = p.xs[i] + (p.xs[i + 1] - p.xs[i]) * u;
  const y = p.ys[i] + (p.ys[i + 1] - p.ys[i]) * u;
  const hx = p.xs[i + 1] - p.xs[i];
  const hy = p.ys[i + 1] - p.ys[i];
  switch (inDir) {
    case 1:
      out.x = cx - y;
      out.y = cy + x;
      out.hx = -hy;
      out.hy = hx;
      return;
    case 2:
      out.x = cx - x;
      out.y = cy - y;
      out.hx = -hx;
      out.hy = -hy;
      return;
    case 3:
      out.x = cx + y;
      out.y = cy - x;
      out.hx = hy;
      out.hy = -hx;
      return;
    default:
      out.x = cx + x;
      out.y = cy + y;
      out.hx = hx;
      out.hy = hy;
  }
}

function angAt(p: RoundaboutPath, s: number): number {
  const f = Math.min(SAMPLES, Math.max(0, (s / p.length) * SAMPLES));
  const i = Math.min(SAMPLES - 1, Math.floor(f));
  return p.ang[i] + (p.ang[i + 1] - p.ang[i]) * (f - i);
}

function sAtAng(p: RoundaboutPath, a: number): number {
  if (a <= p.ang[0]) return 0;
  for (let i = 1; i <= SAMPLES; i++) {
    if (p.ang[i] >= a) {
      const d = p.ang[i] - p.ang[i - 1];
      return ((i - 1 + (d > 1e-9 ? (a - p.ang[i - 1]) / d : 0)) / SAMPLES) * p.length;
    }
  }
  return p.length;
}

/** Dönel kavşaktaki (girmiş ya da girmek üzere olan) araç. */
export interface RoundaboutMember {
  /** Planlayıcı dizisindeki sıra. */
  idx: number;
  inDir: number;
  outDir: number;
  outSlot: number;
  path: RoundaboutPath;
  /** Yol konumu; giriş çizgisinin gerisinde negatif, çıkıştan sonra L'den büyük. */
  s: number;
  halfLen: number;
  speed: number;
}

/**
 * `a` aracının `b` yüzünden ilerleyebileceği gerçek mesafe (engel değilse Infinity).
 * Aynı çıkışa gidenler çıkışa kalan yolla, diğerleri halkadaki dönüş sırasıyla karşılaştırılır.
 */
export function roundaboutFollow(a: RoundaboutMember, b: RoundaboutMember, gap: number): number {
  const ra = a.path.length - a.s;
  const rb = b.path.length - b.s;
  const sum = a.halfLen + b.halfLen + gap;
  if (a.outDir === b.outDir && a.outSlot === b.outSlot) {
    if (rb < ra || (rb === ra && b.idx < a.idx)) return ra - rb - sum;
    return Infinity;
  }
  const sameIn = a.inDir === b.inDir;
  const tailOff = b.s - b.halfLen - b.path.depart;
  if (tailOff > EXIT_CLEAR) return Infinity;
  if (sameIn && b.s <= a.s) return Infinity;
  // Henüz giriş çizgisinin gerisinde duran araç halkayı kapatmaz
  if (!sameIn && b.s + b.halfLen < 0.03) return Infinity;
  if (a.s > a.path.depart + 0.05) return Infinity;

  const exiting = b.s > b.path.depart;
  const bAng = (((4 - b.inDir) & 3) - ((4 - a.inDir) & 3)) * (Math.PI / 2) + angAt(b.path, exiting ? b.path.depart : b.s);
  let rel = bAng % TAU;
  if (rel < 0) rel += TAU;
  const aAng = angAt(a.path, a.s);
  if (a.path.quarters === 4 && rel < aAng && aAng > Math.PI) rel += TAU;
  if (rel < aAng) return Infinity;
  const half = exiting
    ? -Math.min(EXIT_CLEAR, tailOff)
    : Math.min(b.halfLen, 0.12 + Math.max(0, b.s - b.path.merge));
  // b'nin arkası benim ayrılma noktamdan sonraysa yolum kesişmez
  if (rel - half / ROUNDABOUT_RADIUS > angAt(a.path, a.path.depart) + 0.3) return Infinity;
  return sAtAng(a.path, rel) - a.s - half - a.halfLen - gap;
}

/**
 * Giriş çizgisindeki `a`, içerideki `b`'ye yol vermeli mi? İçeride dönen ve girişimin önünden geçecek araç
 * yaklaşıyorsa ya da katılma noktam doluysa evet.
 */
export function roundaboutMustYield(a: RoundaboutMember, b: RoundaboutMember, gap: number): boolean {
  if (roundaboutFollow(a, b, gap) < a.halfLen * 2 + 0.02) return true;
  if (a.inDir === b.inDir || b.s > b.path.depart) return false;
  // b'nin yolunda benim katılma açım
  let rel = ((((4 - a.inDir) & 3) - ((4 - b.inDir) & 3)) * (Math.PI / 2) + angAt(a.path, a.path.merge)) % TAU;
  if (rel < 0) rel += TAU;
  if (rel > angAt(b.path, b.path.depart) + 0.15) return false;
  const bs = Math.max(0, b.s);
  const d = sAtAng(b.path, rel) - bs;
  if (d < -b.halfLen) return false;
  return d - b.halfLen < 0.3 + 0.55 * b.speed;
}
