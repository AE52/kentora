// Kentora — Toplu taşıma çizimi: duraklar, raylar, güzergâh çizgileri, taslak önizleme
// ve araç hareket geometrisi. Ana renderer bu modüle yalnızca birkaç noktadan bağlanır.

import { Container, Graphics } from 'pixi.js';
import { AXIS_EW, AXIS_NS } from '../sim/roadElevation';
import type { ModernCityState, ModernGrid, ModernTransitKind, ModernTransitLine } from '../sim/types';
import { deckField } from './deckProfile';
import { terrainField } from './modernTerrain';
import { roundaboutCells, routeRingAt, sampleRouteRing, type RouteRing } from './transitRoundabout';
import { transitRoadRoute, tramRails, type TramRail, type TransitRoadRoute } from './transitTraffic';
import type { TrafficPlanWorld } from './vehicleTraffic';

const HALF_W = 32;
const HALF_H = 16;

function isoX(gx: number, gy: number): number {
  return (gx - gy) * HALF_W;
}
/** Zemin kabartmasını izleyen izometrik Y (durak, ray ve hat çizgileri araziye oturur). */
function isoY(gx: number, gy: number): number {
  return (gx + gy) * HALF_H - terrainField.zAt(gx, gy);
}

export function parseLineColor(c: string | number | undefined, kind: ModernTransitKind): number {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (typeof c === 'string') {
    const clean = c.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return parseInt(clean, 16);
  }
  return TRANSIT_KIND_COLORS[kind] ?? 0x38bdf8;
}

export const TRANSIT_KIND_COLORS: Record<ModernTransitKind, number> = {
  bus: 0x38bdf8,
  tram: 0x3ec49a,
  metro: 0xa855f7,
  train: 0xf59e0b,
  ferry: 0x06b6d4,
};

/** Araç türü başına seyir hızı (karo/sn, 1× hız) ve gösterge km/s. */
export const TRANSIT_SPEED: Record<ModernTransitKind, { tps: number; kmh: number; dwell: number; lane: number }> = {
  bus: { tps: 1.35, kmh: 42, dwell: 1.5, lane: 0.17 },
  tram: { tps: 1.55, kmh: 48, dwell: 1.4, lane: 0.16 },
  metro: { tps: 3.0, kmh: 72, dwell: 1.2, lane: 0.12 },
  train: { tps: 3.1, kmh: 95, dwell: 1.8, lane: 0.12 },
  ferry: { tps: 0.9, kmh: 26, dwell: 2.2, lane: 0 },
};

// --- Güzergâh geometrisi ---

export interface TransitRouteGeom {
  /** Şerit ofsetli nokta koordinatları (grid, hücre merkezli). */
  xs: Float32Array;
  ys: Float32Array;
  /** Ofsetsiz merkez hattı. */
  cxs: Float32Array;
  cys: Float32Array;
  cum: Float32Array;
  total: number;
  stopDist: number[];
  /** Nokta başına grid hücre indeksi (yol katmanı/kot sorguları için; harita dışı −1). */
  cells: Int32Array;
  /** Nokta başına, hareket ekseninde kullanılan yol katmanının tabliye yüksekliği (px). */
  lift: Float32Array;
  /** Dönel kavşaktan geçen otobüs/tramvay hattında nokta başına halka yolu. */
  rings?: Array<RouteRing | null>;
}

export interface RouteSample {
  gx: number;
  gy: number;
  dx: number;
  dy: number;
  /** Örneklenen bölümün uç noktaları ve bölüm içi konum (0..1). */
  lo: number;
  hi: number;
  t: number;
  /** Raylar/duraklar için yaklaşık tabliye yüksekliği (px). */
  lift: number;
}

function linePathCells(line: ModernTransitLine): { pts: Array<{ x: number; y: number }>; stopIdx: number[] } | null {
  const stops = line.stops;
  if (!stops || stops.length < 2) return null;
  if (line.path && line.path.length >= 2 && line.stopPathIdx && line.stopPathIdx.length === stops.length) {
    return { pts: line.path, stopIdx: line.stopPathIdx };
  }
  // Yedek: duraklar arası düz döngü (eski kayıt / güzergâh hesaplanamadı)
  const pts: Array<{ x: number; y: number }> = [];
  const stopIdx: number[] = [];
  for (let i = 0; i < stops.length; i++) {
    stopIdx.push(pts.length);
    pts.push(stops[i]);
  }
  pts.push(stops[0]);
  return { pts, stopIdx };
}

export function buildRouteGeom(
  line: ModernTransitLine,
  grid: ModernGrid | null,
  laneDist: number,
  roundabouts?: ReadonlySet<number>,
): TransitRouteGeom | null {
  const src = linePathCells(line);
  if (!src) return null;
  const { pts, stopIdx } = src;
  const n = pts.length;
  if (n < 2) return null;
  const cxs = new Float32Array(n);
  const cys = new Float32Array(n);
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const cells = new Int32Array(n);
  const lift = new Float32Array(n);
  const onRoads = line.kind === 'bus' || line.kind === 'tram';
  for (let i = 0; i < n; i++) {
    cxs[i] = pts[i].x + 0.5;
    cys[i] = pts[i].y + 0.5;
    const px = pts[i].x;
    const py = pts[i].y;
    cells[i] = grid && px >= 0 && py >= 0 && px < grid.w && py < grid.h ? py * grid.w + px : -1;
  }
  if (grid && onRoads) {
    // Katlı kesişimde aracın hareket ekseni hangi katmanı (üst geçit / alttaki yol) kullandığını belirler
    for (let i = 0; i < n; i++) {
      if (cells[i] < 0) continue;
      const j = i < n - 1 ? i + 1 : i - 1;
      if (j < 0) continue;
      const axis = pts[j].x !== pts[i].x ? AXIS_EW : AXIS_NS;
      lift[i] = deckField.surfaceZOnAxis(grid, cells[i], axis) - terrainField.zAt(cxs[i], cys[i]);
    }
  }
  const closed = n > 2 && pts[0].x === pts[n - 1].x && pts[0].y === pts[n - 1].y;
  for (let i = 0; i < n; i++) {
    let ix: number;
    let iy: number;
    let ox: number;
    let oy: number;
    const prev = i > 0 ? i - 1 : closed ? n - 2 : -1;
    const next = i < n - 1 ? i + 1 : closed ? 1 : -1;
    if (prev >= 0) {
      ix = cxs[i] - cxs[prev];
      iy = cys[i] - cys[prev];
    } else {
      ix = cxs[next] - cxs[i];
      iy = cys[next] - cys[i];
    }
    if (next >= 0) {
      ox = cxs[next] - cxs[i];
      oy = cys[next] - cys[i];
    } else {
      ox = ix;
      oy = iy;
    }
    const il = Math.hypot(ix, iy) || 1;
    const ol = Math.hypot(ox, oy) || 1;
    // Sağ şerit normali: (-dy, dx)
    let nx = -iy / il + -oy / ol;
    let ny = ix / il + ox / ol;
    const nl = Math.hypot(nx, ny);
    if (nl < 0.2) {
      // U dönüşü: şeridi merkezden geçir
      nx = 0;
      ny = 0;
    } else {
      // Köşelerde şerit mesafesi korunur
      const dot = (ix * ox + iy * oy) / (il * ol);
      const scale = dot < 0.1 ? 1 / Math.max(0.7, Math.sqrt((1 + Math.max(-1, dot)) / 2)) : 1;
      nx = (nx / nl) * laneDist * Math.min(1.42, scale);
      ny = (ny / nl) * laneDist * Math.min(1.42, scale);
    }
    xs[i] = cxs[i] + nx;
    ys[i] = cys[i] + ny;
  }
  let rings: Array<RouteRing | null> | undefined;
  if (onRoads && roundabouts && roundabouts.size > 0) {
    const list = pts.map((_, i) => routeRingAt(pts, i, closed, cells[i], roundabouts, laneDist));
    if (list.some((r) => r !== null)) rings = list;
  }
  const cum = new Float32Array(n);
  for (let i = 1; i < n; i++) {
    const ra = rings?.[i - 1];
    const rb = rings?.[i];
    const len =
      ra || rb
        ? (ra ? ra.path.length / 2 : 0.5) + (rb ? rb.path.length / 2 : 0.5)
        : Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    cum[i] = cum[i - 1] + len;
  }
  const total = cum[n - 1];
  if (total < 0.05) return null;
  const stopDist = stopIdx.map((k) => cum[Math.max(0, Math.min(n - 1, k))]);
  return { xs, ys, cxs, cys, cum, total, stopDist, cells, lift, rings };
}

export function sampleRoute(geom: TransitRouteGeom, dist: number, out: RouteSample): RouteSample {
  const total = geom.total;
  let d = dist % total;
  if (d < 0) d += total;
  const cum = geom.cum;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const segLen = Math.max(1e-6, cum[hi] - cum[lo]);
  let t = Math.max(0, Math.min(1, (d - cum[lo]) / segLen));
  out.lo = lo;
  out.hi = hi;
  if (geom.rings && (geom.rings[lo] || geom.rings[hi])) {
    const onRing = sampleRouteRing(geom.rings[lo], geom.rings[hi], d - cum[lo], segLen, out);
    t = out.t;
    if (onRing) {
      out.lift = geom.lift[lo] * (1 - t) + geom.lift[hi] * t;
      return out;
    }
  }
  out.gx = geom.xs[lo] + (geom.xs[hi] - geom.xs[lo]) * t;
  out.gy = geom.ys[lo] + (geom.ys[hi] - geom.ys[lo]) * t;
  out.dx = geom.cxs[hi] - geom.cxs[lo];
  out.dy = geom.cys[hi] - geom.cys[lo];
  if (Math.abs(out.dx) + Math.abs(out.dy) < 1e-4) {
    out.dx = geom.xs[hi] - geom.xs[lo];
    out.dy = geom.ys[hi] - geom.ys[lo];
  }
  out.t = t;
  out.lift = geom.lift[lo] * (1 - t) + geom.lift[hi] * t;
  return out;
}

// --- Araç hareketi (durakta bekleme, yavaşlama / hızlanma) ---

export interface TransitMover {
  kind: ModernTransitKind;
  geom: TransitRouteGeom | null;
  dist: number;
  dwell: number;
  /** Son geçilen durak indeksi. */
  segIdx: number;
  /** Sıradaki durak indeksi. */
  nextStop: number;
  speedKmh: number;
}

export function initMover(m: TransitMover, frac: number): void {
  const geom = m.geom;
  if (!geom) return;
  m.dist = geom.total * (((frac % 1) + 1) % 1);
  const sd = geom.stopDist;
  let next = 0;
  for (let i = 0; i < sd.length; i++) {
    if (sd[i] > m.dist + 1e-3) {
      next = i;
      break;
    }
    next = 0;
  }
  m.nextStop = next;
  m.segIdx = (next - 1 + sd.length) % sd.length;
  m.dwell = 0;
}

/** Aracı güzergâh boyunca ilerletir. Durağa varınca bekleme süresi başlar. */
export function advanceMover(m: TransitMover, dt: number, speedMult: number): void {
  const geom = m.geom;
  if (!geom) return;
  const spec = TRANSIT_SPEED[m.kind];
  if (speedMult <= 0) {
    m.speedKmh = 0;
    return;
  }
  if (m.dwell > 0) {
    m.dwell -= dt * speedMult;
    m.speedKmh = 0;
    return;
  }
  const total = geom.total;
  const sd = geom.stopDist;
  const target = sd[m.nextStop] ?? 0;
  let ahead = (target - m.dist) % total;
  if (ahead < 0) ahead += total;
  const since = (() => {
    let s = (m.dist - (sd[m.segIdx] ?? 0)) % total;
    if (s < 0) s += total;
    return s;
  })();
  let v = spec.tps;
  const brakeLen = m.kind === 'train' || m.kind === 'metro' ? 1.6 : 0.9;
  if (ahead < brakeLen) v *= Math.max(0.22, ahead / brakeLen);
  if (since < brakeLen * 0.8) v *= Math.max(0.3, since / (brakeLen * 0.8));
  const step = v * dt * speedMult;
  if (step >= ahead || ahead < 0.01) {
    m.dist = target;
    m.dwell = spec.dwell;
    m.segIdx = m.nextStop;
    m.nextStop = (m.nextStop + 1) % sd.length;
    m.speedKmh = 0;
    return;
  }
  m.dist = (m.dist + step) % total;
  m.speedKmh = Math.round((v / spec.tps) * spec.kmh);
}

// --- Taslak (hat çizimi sırasında) ---

export interface TransitDraft {
  kind: ModernTransitKind;
  color?: number;
  stops: Array<{ x: number; y: number }>;
  /** Yerleştirilen duraklar arası güzergâh (açık uçlu). */
  path: Array<{ x: number; y: number }> | null;
  /** Son duraktan imlece güzergâh önizlemesi. */
  cursorPath: Array<{ x: number; y: number }> | null;
  /** Hattın kapanış bölümü (son durak → ilk durak). */
  closingPath: Array<{ x: number; y: number }> | null;
  /** İmlecin yakalandığı karo. */
  cursor: { x: number; y: number } | null;
  cursorValid: boolean;
}

export interface TransitViewMode {
  /** Toplu taşıma bilgi görünümü (veya hat aracı) etkin. */
  showRoutes: boolean;
  /** Yeraltı (boru) görünümü etkin. */
  underground: boolean;
}

interface StopVisual {
  x: number;
  y: number;
  kind: ModernTransitKind;
  colors: number[];
  /** Durakta güzergâh yönü (grid). */
  dx: number;
  dy: number;
  onRoad: boolean;
}

const STEEL = 0xb9c2cc;
const STEEL_DARK = 0x4b5563;

/** Tramvay güzergâhındaki yol türleri: yol genişleyince ray yeni şeridine çizilir. */
function tramRoadSignature(state: ModernCityState): number {
  let h = 0;
  for (const l of state.transitLines ?? []) {
    if (l.kind !== 'tram' || !l.path) continue;
    for (const p of l.path) h = (Math.imul(h, 31) + state.grid.road[p.y * state.grid.w + p.x] + 1) | 0;
  }
  return h;
}

/**
 * Toplu taşıma katmanları:
 *  - groundLayer: raylar, durak sundurmaları, metro girişleri, iskeleler (zemin seviyesinde)
 *  - routeLayer: bilgi görünümünde güzergâh çizgileri, metro trenleri, taslak önizleme (en üstte)
 */
export class ModernTransitView {
  readonly groundLayer = new Container();
  readonly routeLayer = new Container();
  private readonly trackG = new Graphics();
  private readonly stopG = new Graphics();
  private readonly groundDynG = new Graphics();
  private readonly routeG = new Graphics();
  private readonly routeDynG = new Graphics();
  private readonly draftG = new Graphics();
  private lastStaticSig = '';
  private lastLineSig = '';
  private mode: TransitViewMode = { showRoutes: false, underground: false };
  private draft: TransitDraft | null = null;

  constructor() {
    this.groundLayer.addChild(this.trackG, this.stopG, this.groundDynG);
    this.routeLayer.addChild(this.routeG, this.routeDynG, this.draftG);
    this.routeLayer.visible = false;
  }

  /** Görünüm modu (bilgi görünümü / yeraltı). */
  getMode(): TransitViewMode {
    return this.mode;
  }

  /** Hat kümesinin imzası (araçların yeniden oluşturulması gerekip gerekmediği). */
  static lineSignature(state: ModernCityState): string {
    const lines = state.transitLines;
    if (!lines || lines.length === 0) return '';
    let sig = lines.some((l) => l.kind === 'bus' || l.kind === 'tram') ? `${[...roundaboutCells(state)].join(',')}#` : '';
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      sig += `${l.id}:${l.kind}:${l.color}:${l.vehicleCount}:${l.routeRev ?? 0}:${l.path?.length ?? 0}:${l.stops.length}:${l.broken ? 1 : 0}|`;
    }
    return sig;
  }

  /**
   * Statik katmanları yeniden çizer. Hat kümesi değiştiyse `true` döner (araçlar yeniden kurulmalı).
   */
  rebuild(state: ModernCityState, mode: TransitViewMode, world: TrafficPlanWorld): boolean {
    const lineSig = ModernTransitView.lineSignature(state);
    const hubs = state.transitTransfers?.hubCells ?? [];
    let hubSig = '';
    for (let i = 0; i < hubs.length; i++) hubSig += `${hubs[i].x},${hubs[i].y},${hubs[i].modes};`;
    const staticSig = `${deckField.version}~${lineSig}#${tramRoadSignature(state)}#${hubSig}#${mode.showRoutes ? 1 : 0}${mode.underground ? 1 : 0}`;
    const linesChanged = lineSig !== this.lastLineSig;
    this.mode = mode;
    this.routeLayer.visible = mode.showRoutes || mode.underground || this.draft !== null;
    if (staticSig === this.lastStaticSig) return linesChanged;
    this.lastStaticSig = staticSig;
    this.lastLineSig = lineSig;
    this.drawGround(state, world);
    this.drawRoutes(state, mode);
    return linesChanged;
  }

  resetCache(): void {
    this.lastStaticSig = '';
    this.lastLineSig = '';
  }

  /** Arazi kabartması değişti: durak/ray/hat çizimini yeniden kur (araçlar ve hat imzası korunur). */
  invalidateGeometry(): void {
    this.lastStaticSig = '';
  }

  // --- Zemin: raylar + duraklar ---

  private drawGround(state: ModernCityState, world: TrafficPlanWorld): void {
    const tg = this.trackG;
    const sg = this.stopG;
    tg.clear();
    sg.clear();
    const lines = state.transitLines ?? [];
    if (lines.length === 0) return;
    const grid = state.grid;

    // 1) Demiryolu (tren): balast + traversler + çift hat
    const trainSegs = new Set<string>();
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li];
      if (l.kind !== 'train' || !l.path || l.path.length < 2) continue;
      for (let i = 1; i < l.path.length; i++) {
        const a = l.path[i - 1];
        const b = l.path[i];
        const k = a.x < b.x || (a.x === b.x && a.y < b.y) ? `${a.x},${a.y},${b.x},${b.y}` : `${b.x},${b.y},${a.x},${a.y}`;
        trainSegs.add(k);
      }
    }
    if (trainSegs.size > 0) {
      const segs: number[][] = [];
      trainSegs.forEach((k) => segs.push(k.split(',').map(Number)));
      // Balast
      for (const [ax, ay, bx, by] of segs) {
        this.quadAlong(tg, ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5, 0.34, 0.06);
      }
      tg.fill({ color: 0x8a7f72, alpha: 0.95 });
      for (const [ax, ay, bx, by] of segs) {
        this.quadAlong(tg, ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5, 0.27, 0.02);
      }
      tg.fill({ color: 0x6d635a, alpha: 0.9 });
      // Traversler
      for (const [ax, ay, bx, by] of segs) {
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const cnt = Math.max(3, Math.round(len * 6));
        for (let s = 0; s < cnt; s++) {
          const t = (s + 0.5) / cnt;
          const px = ax + 0.5 + dx * t;
          const py = ay + 0.5 + dy * t;
          tg.moveTo(isoX(px - nx * 0.25, py - ny * 0.25), isoY(px - nx * 0.25, py - ny * 0.25)).lineTo(
            isoX(px + nx * 0.25, py + ny * 0.25),
            isoY(px + nx * 0.25, py + ny * 0.25),
          );
        }
      }
      tg.stroke({ width: 1.6, color: 0x4a3b2e, alpha: 0.9 });
      // Raylar (iki hat × iki ray)
      for (const [ax, ay, bx, by] of segs) {
        for (const off of [-0.17, -0.08, 0.08, 0.17]) {
          this.lineOffset(tg, ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5, off, 0.04);
        }
      }
      tg.stroke({ width: 1.2, color: STEEL, alpha: 0.95 });
      // Hemzemin geçit işaretleri
      const crossings = new Set<number>();
      for (const [ax, ay, bx, by] of segs) {
        for (const [cx, cy] of [
          [ax, ay],
          [bx, by],
        ]) {
          const idx = cy * grid.w + cx;
          if (grid.road[idx] > 0 && !crossings.has(idx)) crossings.add(idx);
        }
      }
      crossings.forEach((idx) => {
        const cx = idx % grid.w;
        const cy = (idx - cx) / grid.w;
        for (const [ox, oy] of [
          [0.08, 0.08],
          [0.92, 0.92],
        ]) {
          const px = isoX(cx + ox, cy + oy);
          const py = isoY(cx + ox, cy + oy);
          tg.moveTo(px - 3, py - 3).lineTo(px + 3, py - 9).moveTo(px - 3, py - 9).lineTo(px + 3, py - 3);
        }
      });
      if (crossings.size > 0) tg.stroke({ width: 1.6, color: 0xf8fafc, alpha: 0.95 });
    }

    // 2) Tramvay rayları: araçların izlediği şeritte; köşede yay, dönel kavşakta adanın çevresinde
    const tramRoutes: TransitRoadRoute[] = [];
    for (const l of lines) {
      const route = l.kind === 'tram' ? transitRoadRoute(l) : null;
      if (route) tramRoutes.push(route);
    }
    if (tramRoutes.length > 0) {
      const rails = tramRails(world, tramRoutes);
      for (const rail of rails) this.railLines(tg, grid, rail);
      tg.stroke({ width: 2.4, color: STEEL_DARK, alpha: 0.55 });
      for (const rail of rails) this.railLines(tg, grid, rail);
      tg.stroke({ width: 1.0, color: STEEL, alpha: 0.9 });
    }

    // 3) Duraklar
    const stops = this.collectStops(state);
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      switch (s.kind) {
        case 'bus':
          this.drawCurbStop(sg, s, false);
          break;
        case 'tram':
          this.drawCurbStop(sg, s, true);
          break;
        case 'metro':
          this.drawMetroEntrance(sg, s, state);
          break;
        case 'train':
          this.drawTrainStopSign(sg, s);
          break;
        case 'ferry':
          this.drawFerryPier(sg, s, state);
          break;
      }
    }
  }

  /** Bir ray parçasının iki çizgisi; yükseklik parçanın iki karosu arasında tabliyeyi izler. */
  private railLines(g: Graphics, grid: ModernGrid, rail: TramRail): void {
    const axis = rail.dir & 1 ? AXIS_NS : AXIS_EW;
    const liftOf = (cell: number): number =>
      deckField.surfaceZOnAxis(grid, cell, axis) - terrainField.zAt((cell % grid.w) + 0.5, Math.floor(cell / grid.w) + 0.5);
    const la = liftOf(rail.from);
    const lb = liftOf(rail.to);
    for (const off of [-0.055, 0.055]) {
      rail.pts.forEach((p, i) => {
        const x = p.x - p.hy * off;
        const y = p.y + p.hx * off;
        const sy = isoY(x, y) - (la + (lb - la) * p.t);
        if (i === 0) g.moveTo(isoX(x, y), sy);
        else g.lineTo(isoX(x, y), sy);
      });
    }
  }

  private collectStops(state: ModernCityState): StopVisual[] {
    const lines = state.transitLines ?? [];
    const grid = state.grid;
    const map = new Map<string, StopVisual>();
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li];
      if (!l.stops || l.stops.length < 2) continue;
      const col = parseLineColor(l.color, l.kind);
      const src = linePathCells(l);
      for (let si = 0; si < l.stops.length; si++) {
        const st = l.stops[si];
        const key = `${l.kind === 'tram' || l.kind === 'bus' ? 'road' : l.kind}:${st.x},${st.y}`;
        let v = map.get(key);
        if (!v) {
          let dx = 1;
          let dy = 0;
          if (src) {
            const k = src.stopIdx[si];
            const nx = src.pts[Math.min(src.pts.length - 1, k + 1)];
            const px = src.pts[Math.max(0, k - 1)];
            if (nx && (nx.x !== st.x || nx.y !== st.y)) {
              dx = nx.x - st.x;
              dy = nx.y - st.y;
            } else if (px) {
              dx = st.x - px.x;
              dy = st.y - px.y;
            }
          }
          const idx = st.y * grid.w + st.x;
          v = {
            x: st.x,
            y: st.y,
            kind: l.kind,
            colors: [],
            dx,
            dy,
            onRoad: idx >= 0 && idx < grid.road.length && grid.road[idx] > 0,
          };
          map.set(key, v);
        } else if (l.kind === 'tram' && v.kind === 'bus') {
          v.kind = 'tram';
        }
        if (!v.colors.includes(col)) v.colors.push(col);
      }
    }
    return Array.from(map.values());
  }

  /** Grid uzayında a→b boyunca, normal yönünde ±half genişliğinde bir dörtgen ekler. */
  private quadAlong(g: Graphics, ax: number, ay: number, bx: number, by: number, half: number, ext: number): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * half;
    const ny = ux * half;
    const sx = ax - ux * ext;
    const sy = ay - uy * ext;
    const ex = bx + ux * ext;
    const ey = by + uy * ext;
    g.poly([
      isoX(sx + nx, sy + ny),
      isoY(sx + nx, sy + ny),
      isoX(ex + nx, ey + ny),
      isoY(ex + nx, ey + ny),
      isoX(ex - nx, ey - ny),
      isoY(ex - nx, ey - ny),
      isoX(sx - nx, sy - ny),
      isoY(sx - nx, sy - ny),
    ]);
  }

  private lineOffset(
    g: Graphics,
    ax: number,
    ay: number,
    bx: number,
    by: number,
    off: number,
    ext: number,
    liftA = 0,
    liftB = 0,
  ): void {
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy * off;
    const ny = ux * off;
    const sx = ax - ux * ext + nx;
    const sy = ay - uy * ext + ny;
    const ex = bx + ux * ext + nx;
    const ey = by + uy * ext + ny;
    g.moveTo(isoX(sx, sy), isoY(sx, sy) - liftA).lineTo(isoX(ex, ey), isoY(ex, ey) - liftB);
  }

  /** Kaldırım kenarında otobüs/tramvay durağı: cep çizgisi, peron, cam sundurma ve hat tabelası. */
  private drawCurbStop(g: Graphics, s: StopVisual, tram: boolean): void {
    const len = Math.hypot(s.dx, s.dy) || 1;
    const ux = s.dx / len;
    const uy = s.dy / len;
    // Sağ taraf (gidiş yönüne göre) kaldırım
    const nx = -uy;
    const ny = ux;
    const cx = s.x + 0.5;
    const cy = s.y + 0.5;
    const P = (along: number, across: number): [number, number] => {
      const gx = cx + ux * along + nx * across;
      const gy = cy + uy * along + ny * across;
      return [isoX(gx, gy), isoY(gx, gy)];
    };
    const quad = (a0: number, a1: number, c0: number, c1: number): number[] => {
      const p1 = P(a0, c0);
      const p2 = P(a1, c0);
      const p3 = P(a1, c1);
      const p4 = P(a0, c1);
      return [p1[0], p1[1], p2[0], p2[1], p3[0], p3[1], p4[0], p4[1]];
    };
    const main = s.colors[0] ?? 0x38bdf8;

    if (tram) {
      // Tramvay: şerit kenarında beton ada peron
      g.poly(quad(-0.42, 0.42, 0.3, 0.47)).fill({ color: 0xd5d9de, alpha: 0.98 }).stroke({ width: 0.8, color: 0x8b95a1, alpha: 0.9 });
      g.poly(quad(-0.42, 0.42, 0.3, 0.33)).fill({ color: 0xf5d547, alpha: 0.9 });
    } else {
      // Otobüs cebi: sarı kesikli sınır + "OTOBÜS" şeridi
      const bay = quad(-0.44, 0.44, 0.08, 0.36);
      g.poly(bay).fill({ color: 0xf5d547, alpha: 0.1 });
      for (let k = 0; k < 5; k++) {
        const a0 = -0.44 + k * 0.19;
        const p0 = P(a0, 0.08);
        const p1 = P(a0 + 0.1, 0.08);
        g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]);
      }
      const e0 = P(-0.44, 0.08);
      const e1 = P(-0.44, 0.36);
      const e2 = P(0.44, 0.08);
      const e3 = P(0.44, 0.36);
      g.moveTo(e0[0], e0[1]).lineTo(e1[0], e1[1]).moveTo(e2[0], e2[1]).lineTo(e3[0], e3[1]);
      g.stroke({ width: 1.1, color: 0xf5d547, alpha: 0.9 });
    }

    // Sundurma (kaldırımda, yola bakan cam panel + çatı)
    const across = tram ? 0.42 : 0.44;
    const H = 9;
    const b0 = P(-0.2, across);
    const b1 = P(0.2, across);
    const f0 = P(-0.2, across - 0.07);
    const f1 = P(0.2, across - 0.07);
    // Gölge
    g.poly([b0[0] + 2, b0[1] + 1, b1[0] + 2, b1[1] + 1, f1[0] + 2, f1[1] + 2, f0[0] + 2, f0[1] + 2]).fill({
      color: 0x0f172a,
      alpha: 0.22,
    });
    // Arka cam
    g.poly([b0[0], b0[1], b1[0], b1[1], b1[0], b1[1] - H, b0[0], b0[1] - H])
      .fill({ color: 0x9fd8f0, alpha: 0.55 })
      .stroke({ width: 0.8, color: 0x334155, alpha: 0.9 });
    // Reklam panosu (bir uçta)
    const ad0 = P(0.12, across);
    g.poly([ad0[0], ad0[1], b1[0], b1[1], b1[0], b1[1] - H + 1, ad0[0], ad0[1] - H + 1]).fill({
      color: 0xfff3c4,
      alpha: 0.9,
    });
    // Direkler
    g.moveTo(f0[0], f0[1]).lineTo(f0[0], f0[1] - H).moveTo(f1[0], f1[1]).lineTo(f1[0], f1[1] - H);
    g.stroke({ width: 1, color: 0x334155, alpha: 0.95 });
    // Çatı
    g.poly([b0[0], b0[1] - H - 1, b1[0], b1[1] - H - 1, f1[0], f1[1] - H - 1, f0[0], f0[1] - H - 1])
      .fill({ color: 0x1f2937, alpha: 0.98 })
      .stroke({ width: 0.8, color: main, alpha: 1 });
    // Bank
    const k0 = P(-0.14, across - 0.03);
    const k1 = P(0.08, across - 0.03);
    g.moveTo(k0[0], k0[1] - 3).lineTo(k1[0], k1[1] - 3).stroke({ width: 1.6, color: 0x7c5c3e, alpha: 0.95 });

    // Hat tabelası direği (her hat rengi bir şerit)
    const pole = P(-0.34, across - 0.02);
    g.moveTo(pole[0], pole[1]).lineTo(pole[0], pole[1] - 15).stroke({ width: 1.2, color: 0x475569, alpha: 1 });
    const cols = s.colors.slice(0, 3);
    for (let i = 0; i < cols.length; i++) {
      g.roundRect(pole[0] - 3.5, pole[1] - 19 + i * 3.2, 7, 3.4, 1).fill({ color: cols[i], alpha: 1 });
    }
    g.circle(pole[0], pole[1] - 21.5, 2.8).fill({ color: tram ? 0x16a34a : 0x2563eb, alpha: 1 }).stroke({
      width: 0.8,
      color: 0xffffff,
      alpha: 0.95,
    });
  }

  private drawMetroEntrance(g: Graphics, s: StopVisual, state: ModernCityState): void {
    const grid = state.grid;
    const occ = grid.occ[s.y * grid.w + s.x];
    if (occ >= 0) {
      const b = state.buildings.find((it) => it.id === occ);
      if (b && b.defId === 'metro_entrance') {
        this.drawMetroSign(g, isoX(s.x + 0.15, s.y + 0.85), isoY(s.x + 0.15, s.y + 0.85), s.colors);
        return;
      }
    }
    // Yoldaysa bitişik boş arsaya (yoksa kaldırıma), değilse hücre ortasına giriş kiosku
    let gx = s.x + 0.5;
    let gy = s.y + 0.5;
    let ux = 1;
    let uy = 0;
    if (s.onRoad) {
      const len = Math.hypot(s.dx, s.dy) || 1;
      ux = s.dx / len;
      uy = s.dy / len;
      const rx = Math.round(-uy);
      const ry = Math.round(ux);
      const cands: Array<[number, number]> = [
        [rx, ry],
        [-rx, -ry],
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      let placed = false;
      for (const [cx, cy] of cands) {
        const xx = s.x + cx;
        const yy = s.y + cy;
        if (xx < 0 || yy < 0 || xx >= grid.w || yy >= grid.h) continue;
        const ii = yy * grid.w + xx;
        if (grid.road[ii] > 0 || grid.occ[ii] >= 0 || grid.terrain[ii] === 2) continue;
        // Bitişik boş karoda, yola bakan kenara yakın
        gx = xx + 0.5 - cx * 0.18;
        gy = yy + 0.5 - cy * 0.18;
        ux = Math.abs(cy);
        uy = Math.abs(cx);
        placed = true;
        break;
      }
      if (!placed) {
        gx += -uy * 0.4;
        gy += ux * 0.4;
      }
    }
    const nx = -uy;
    const ny = ux;
    const K = 1.35;
    const P = (a: number, c: number): [number, number] => [
      isoX(gx + (ux * a + nx * c) * K, gy + (uy * a + ny * c) * K),
      isoY(gx + (ux * a + nx * c) * K, gy + (uy * a + ny * c) * K),
    ];
    const q = (a0: number, a1: number, c0: number, c1: number, lift = 0): number[] => {
      const p1 = P(a0, c0);
      const p2 = P(a1, c0);
      const p3 = P(a1, c1);
      const p4 = P(a0, c1);
      return [p1[0], p1[1] - lift, p2[0], p2[1] - lift, p3[0], p3[1] - lift, p4[0], p4[1] - lift];
    };
    // Granit zemin + merdiven boşluğu
    g.poly(q(-0.3, 0.3, -0.12, 0.12)).fill({ color: 0x6b7280, alpha: 0.98 }).stroke({ width: 0.8, color: 0x374151 });
    g.poly(q(-0.2, 0.22, -0.07, 0.07)).fill({ color: 0x111827, alpha: 1 });
    for (let k = 1; k < 4; k++) {
      const a = -0.2 + k * 0.1;
      const p0 = P(a, -0.07);
      const p1 = P(a, 0.07);
      g.moveTo(p0[0], p0[1]).lineTo(p1[0], p1[1]);
    }
    g.stroke({ width: 0.8, color: 0x4b5563, alpha: 0.9 });
    // Cam kanopi
    const H = 11;
    const c = q(-0.26, 0.26, -0.1, 0.1, H);
    const l0 = P(-0.26, -0.1);
    const l1 = P(-0.26, 0.1);
    g.moveTo(l0[0], l0[1]).lineTo(l0[0], l0[1] - H).moveTo(l1[0], l1[1]).lineTo(l1[0], l1[1] - H);
    g.stroke({ width: 1, color: 0x374151, alpha: 1 });
    g.poly(c).fill({ color: 0x93c5fd, alpha: 0.45 }).stroke({ width: 1, color: 0x1e293b, alpha: 0.95 });
    const sp = P(0.3, 0.12);
    this.drawMetroSign(g, sp[0], sp[1], s.colors);
  }

  private drawMetroSign(g: Graphics, x: number, y: number, colors: number[]): void {
    g.moveTo(x, y).lineTo(x, y - 16).stroke({ width: 1.3, color: 0x374151, alpha: 1 });
    g.roundRect(x - 5, y - 26, 10, 10, 2).fill({ color: colors[0] ?? 0xa855f7, alpha: 1 }).stroke({ width: 0.9, color: 0xffffff });
    // "M" harfi
    g.moveTo(x - 3, y - 18)
      .lineTo(x - 3, y - 24)
      .lineTo(x, y - 20.5)
      .lineTo(x + 3, y - 24)
      .lineTo(x + 3, y - 18)
      .stroke({ width: 1.3, color: 0xffffff, alpha: 1, join: 'round' });
  }

  private drawTrainStopSign(g: Graphics, s: StopVisual): void {
    const x = isoX(s.x + 0.5, s.y + 1.05);
    const y = isoY(s.x + 0.5, s.y + 1.05);
    g.moveTo(x, y).lineTo(x, y - 14).stroke({ width: 1.2, color: 0x374151, alpha: 1 });
    for (let i = 0; i < Math.min(3, s.colors.length); i++) {
      g.roundRect(x + 1, y - 14 + i * 3.4, 9, 3.2, 1).fill({ color: s.colors[i], alpha: 1 });
    }
  }

  private drawFerryPier(g: Graphics, s: StopVisual, state: ModernCityState): void {
    // İskeleye bakan yönü bul (kara komşusu)
    const grid = state.grid;
    let lx = 0;
    let ly = 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const xx = s.x + dx;
      const yy = s.y + dy;
      if (xx < 0 || yy < 0 || xx >= grid.w || yy >= grid.h) continue;
      if (grid.terrain[yy * grid.w + xx] !== 2) {
        lx = dx;
        ly = dy;
        break;
      }
    }
    const gx = s.x + 0.5;
    const gy = s.y + 0.5;
    const ax = gx + lx * 0.5;
    const ay = gy + ly * 0.5;
    const bx = gx - lx * 0.15;
    const by = gy - ly * 0.15;
    this.quadAlong(g, ax, ay, bx, by, 0.16, 0);
    g.fill({ color: 0x8b6a4a, alpha: 1 }).stroke({ width: 0.8, color: 0x4a3626 });
    const px = isoX(bx, by);
    const py = isoY(bx, by);
    g.moveTo(px, py).lineTo(px, py - 13).stroke({ width: 1.2, color: 0x374151 });
    g.roundRect(px - 4, py - 19, 8, 6, 1.5).fill({ color: s.colors[0] ?? 0x06b6d4 }).stroke({ width: 0.8, color: 0xffffff });
  }

  // --- Bilgi görünümü: güzergâh çizgileri ---

  private drawRoutes(state: ModernCityState, mode: TransitViewMode): void {
    const g = this.routeG;
    g.clear();
    if (!mode.showRoutes && !mode.underground) return;
    const lines = state.transitLines ?? [];
    const grid = state.grid;
    for (let li = 0; li < lines.length; li++) {
      const l = lines[li];
      if (!mode.showRoutes && l.kind !== 'metro') continue;
      const geom = buildRouteGeom(l, grid, 0);
      if (!geom) continue;
      const col = l.broken ? 0xe85468 : parseLineColor(l.color, l.kind);
      // Aynı yolu paylaşan hatlar yan yana okunur
      const off = ((li % 4) - 1.5) * 0.12;
      const pts = this.offsetPolyline(geom, off);
      // Koyu kontur
      this.polyline(g, pts);
      g.stroke({ width: 8, color: 0x0b1220, alpha: 0.82, cap: 'round', join: 'round' });
      if (l.broken) {
        for (let i = 2; i < pts.length; i += 2) {
          drawDash(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], 7, 5);
        }
        g.stroke({ width: 4.5, color: col, alpha: 1, cap: 'round' });
      } else {
        this.polyline(g, pts);
        g.stroke({ width: 4.6, color: col, alpha: 1, cap: 'round', join: 'round' });
        if (l.kind === 'metro') {
          this.polyline(g, pts);
          g.stroke({ width: 1.2, color: 0xffffff, alpha: 0.85, cap: 'round', join: 'round' });
        } else if (l.kind === 'train') {
          for (let i = 2; i < pts.length; i += 2) {
            drawDash(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], 5, 5);
          }
          g.stroke({ width: 1.6, color: 0x0b1220, alpha: 0.8 });
        }
      }
      // Duraklar
      for (let si = 0; si < l.stops.length; si++) {
        const st = l.stops[si];
        const sx = isoX(st.x + 0.5, st.y + 0.5);
        const sy = isoY(st.x + 0.5, st.y + 0.5);
        if (l.kind === 'metro' || l.kind === 'train') {
          g.roundRect(sx - 6, sy - 6, 12, 12, 3).fill({ color: 0xffffff, alpha: 1 }).stroke({ width: 3, color: col, alpha: 1 });
        } else {
          g.circle(sx, sy, 6).fill({ color: 0xffffff, alpha: 1 }).stroke({ width: 3, color: col, alpha: 1 });
        }
        if (si === 0) g.circle(sx, sy, 2.2).fill({ color: col, alpha: 1 });
      }
    }

    // Çok-modlu aktarma merkezleri
    if (mode.showRoutes) {
      const hubs = state.transitTransfers?.hubCells ?? [];
      for (let i = 0; i < hubs.length; i++) {
        const hub = hubs[i];
        const hx = isoX(hub.x + 0.5, hub.y + 0.5);
        const hy = isoY(hub.x + 0.5, hub.y + 0.5);
        g.ellipse(hx, hy, 18, 9).stroke({ width: 4, color: 0x0b1220, alpha: 0.75 });
        g.ellipse(hx, hy, 18, 9).stroke({ width: 2.2, color: 0xf0b44c, alpha: 0.98 });
      }
    }
  }

  private offsetPolyline(geom: TransitRouteGeom, off: number): number[] {
    const n = geom.cxs.length;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      let x = geom.cxs[i];
      let y = geom.cys[i];
      if (off !== 0) {
        const a = i > 0 ? i - 1 : i;
        const b = i < n - 1 ? i + 1 : i;
        const dx = geom.cxs[b] - geom.cxs[a];
        const dy = geom.cys[b] - geom.cys[a];
        const len = Math.hypot(dx, dy) || 1;
        x += (-dy / len) * off;
        y += (dx / len) * off;
      }
      out.push(isoX(x, y), isoY(x, y) - geom.lift[i]);
    }
    return out;
  }

  private polyline(g: Graphics, pts: number[]): void {
    if (pts.length < 4) return;
    g.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  }

  // --- Dinamik çizim (her kare) ---

  beginFrame(): void {
    this.groundDynG.clear();
    this.routeDynG.clear();
  }

  /** Bilgi görünümünde araç işaretçisi (binaların üstünde görünür). */
  drawVehicleMarker(sx: number, sy: number, color: number): void {
    const g = this.routeDynG;
    g.circle(sx, sy - 6, 4.6).fill({ color, alpha: 1 }).stroke({ width: 1.6, color: 0xffffff, alpha: 0.95 });
  }

  /** Yeraltı metro treni (bilgi / yeraltı görünümünde). */
  drawMetroTrain(geom: TransitRouteGeom, dist: number, color: number): void {
    const g = this.routeDynG;
    const s: RouteSample = { gx: 0, gy: 0, dx: 0, dy: 0, lo: 0, hi: 0, t: 0, lift: 0 };
    const pts: number[] = [];
    for (let k = 0; k <= 4; k++) {
      sampleRoute(geom, dist - k * 0.32, s);
      pts.push(isoX(s.gx, s.gy), isoY(s.gx, s.gy));
    }
    this.polyline(g, pts);
    g.stroke({ width: 9, color: 0x0b1220, alpha: 0.9, cap: 'round', join: 'round' });
    this.polyline(g, pts);
    g.stroke({ width: 6, color: 0xe5e7eb, alpha: 1, cap: 'round', join: 'round' });
    this.polyline(g, pts);
    g.stroke({ width: 2, color, alpha: 1, cap: 'round', join: 'round' });
  }

  /** Vapur (su üzerinde, zemin katmanında). */
  drawFerry(sx: number, sy: number, dx: number, dy: number, color: number): void {
    const g = this.groundDynG;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    // Grid yönünü ekrana çevir
    const ex = (ux - uy) * HALF_W;
    const ey = (ux + uy) * HALF_H;
    const el = Math.hypot(ex, ey) || 1;
    const fx = ex / el;
    const fy = ey / el;
    const px = -fy;
    const py = fx;
    const L = 15;
    const W = 5.5;
    // Dümen suyu
    g.moveTo(sx - fx * L, sy - fy * L)
      .lineTo(sx - fx * (L + 12) + px * 5, sy - fy * (L + 12) + py * 5)
      .moveTo(sx - fx * L, sy - fy * L)
      .lineTo(sx - fx * (L + 12) - px * 5, sy - fy * (L + 12) - py * 5)
      .stroke({ width: 1.4, color: 0xffffff, alpha: 0.55 });
    // Gövde
    g.poly([
      sx + fx * L, sy + fy * L,
      sx + fx * (L - 5) + px * W, sy + fy * (L - 5) + py * W,
      sx - fx * L + px * W, sy - fy * L + py * W,
      sx - fx * L - px * W, sy - fy * L - py * W,
      sx + fx * (L - 5) - px * W, sy + fy * (L - 5) - py * W,
    ])
      .fill({ color: 0xf8fafc, alpha: 1 })
      .stroke({ width: 1, color: 0x1e293b, alpha: 0.9 });
    // Üst güverte
    g.poly([
      sx + fx * 6 + px * 3, sy + fy * 6 + py * 3 - 4,
      sx - fx * 9 + px * 3, sy - fy * 9 + py * 3 - 4,
      sx - fx * 9 - px * 3, sy - fy * 9 - py * 3 - 4,
      sx + fx * 6 - px * 3, sy + fy * 6 - py * 3 - 4,
    ]).fill({ color, alpha: 1 });
    g.circle(sx - fx * 2, sy - fy * 2 - 7, 1.8).fill({ color: 0x1f2937, alpha: 1 });
  }

  // --- Taslak önizleme ---

  setDraft(draft: TransitDraft | null): void {
    this.draft = draft;
    const g = this.draftG;
    g.clear();
    this.routeLayer.visible = this.mode.showRoutes || this.mode.underground || draft !== null;
    if (!draft) return;
    const col = draft.color ?? TRANSIT_KIND_COLORS[draft.kind];
    const toPts = (cells: Array<{ x: number; y: number }>): number[] => {
      const out: number[] = [];
      for (let i = 0; i < cells.length; i++) out.push(isoX(cells[i].x + 0.5, cells[i].y + 0.5), isoY(cells[i].x + 0.5, cells[i].y + 0.5));
      return out;
    };
    if (draft.closingPath && draft.closingPath.length > 1) {
      const pts = toPts(draft.closingPath);
      for (let i = 2; i < pts.length; i += 2) drawDash(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], 4, 6);
      g.stroke({ width: 2.4, color: col, alpha: 0.55 });
    }
    if (draft.path && draft.path.length > 1) {
      const pts = toPts(draft.path);
      this.polyline(g, pts);
      g.stroke({ width: 8, color: 0x0b1220, alpha: 0.8, cap: 'round', join: 'round' });
      this.polyline(g, pts);
      g.stroke({ width: 4.6, color: col, alpha: 1, cap: 'round', join: 'round' });
    }
    const last = draft.stops.length > 0 ? draft.stops[draft.stops.length - 1] : null;
    if (draft.cursorPath && draft.cursorPath.length > 1) {
      const pts = toPts(draft.cursorPath);
      this.polyline(g, pts);
      g.stroke({ width: 7, color: 0x0b1220, alpha: 0.55, cap: 'round', join: 'round' });
      for (let i = 2; i < pts.length; i += 2) drawDash(g, pts[i - 2], pts[i - 1], pts[i], pts[i + 1], 7, 4);
      g.stroke({ width: 3.6, color: col, alpha: 0.95, cap: 'round' });
    } else if (last && draft.cursor && (draft.cursor.x !== last.x || draft.cursor.y !== last.y)) {
      // Bağlantı yok: kırmızı kesikli düz çizgi
      drawDash(
        g,
        isoX(last.x + 0.5, last.y + 0.5),
        isoY(last.x + 0.5, last.y + 0.5),
        isoX(draft.cursor.x + 0.5, draft.cursor.y + 0.5),
        isoY(draft.cursor.x + 0.5, draft.cursor.y + 0.5),
        6,
        6,
      );
      g.stroke({ width: 2.6, color: 0xe85468, alpha: 0.9 });
    }
    // Yerleştirilen duraklar
    for (let i = 0; i < draft.stops.length; i++) {
      const st = draft.stops[i];
      const sx = isoX(st.x + 0.5, st.y + 0.5);
      const sy = isoY(st.x + 0.5, st.y + 0.5);
      g.circle(sx, sy, i === 0 ? 8.5 : 7).fill({ color: 0xffffff, alpha: 1 }).stroke({ width: 3.2, color: col, alpha: 1 });
      if (i === 0) g.circle(sx, sy, 3).fill({ color: col, alpha: 1 });
    }
    // Yakalama vurgusu
    if (draft.cursor) {
      const c = draft.cursor;
      const ok = draft.cursorValid;
      const ring = ok ? 0x3ec49a : 0xe85468;
      const ins = 0.06;
      g.poly([
        isoX(c.x + ins, c.y + ins),
        isoY(c.x + ins, c.y + ins),
        isoX(c.x + 1 - ins, c.y + ins),
        isoY(c.x + 1 - ins, c.y + ins),
        isoX(c.x + 1 - ins, c.y + 1 - ins),
        isoY(c.x + 1 - ins, c.y + 1 - ins),
        isoX(c.x + ins, c.y + 1 - ins),
        isoY(c.x + ins, c.y + 1 - ins),
      ])
        .fill({ color: ring, alpha: 0.28 })
        .stroke({ width: 2.4, color: ring, alpha: 1 });
      const sx = isoX(c.x + 0.5, c.y + 0.5);
      const sy = isoY(c.x + 0.5, c.y + 0.5);
      if (ok) {
        g.circle(sx, sy, 6).fill({ color: 0xffffff, alpha: 0.9 }).stroke({ width: 2.6, color: col, alpha: 1 });
      } else {
        g.moveTo(sx - 5, sy - 5).lineTo(sx + 5, sy + 5).moveTo(sx + 5, sy - 5).lineTo(sx - 5, sy + 5).stroke({
          width: 2.6,
          color: 0xffffff,
          alpha: 1,
        });
      }
    }
  }

  destroy(): void {
    this.groundLayer.destroy({ children: true });
    this.routeLayer.destroy({ children: true });
  }
}

function drawDash(g: Graphics, x0: number, y0: number, x1: number, y1: number, dash: number, gap: number): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5) return;
  const ux = dx / dist;
  const uy = dy / dist;
  let t = 0;
  while (t < dist) {
    const e = Math.min(dist, t + dash);
    g.moveTo(x0 + ux * t, y0 + uy * t).lineTo(x0 + ux * e, y0 + uy * e);
    t = e + gap;
  }
}

export { isoX as transitIsoX, isoY as transitIsoY };
