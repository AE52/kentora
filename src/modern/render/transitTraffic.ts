// Kentora — Otobüs ve tramvayın genel trafiğe katılması.
//
// Hat aracı da otomobillerle aynı planlayıcıya (TrafficPlanner) girer: öndekini bekler, arkasındaki onu bekler,
// kavşakta ışığa, yol vermeye ve "çıkışta yer yoksa girme" kuralına uyar, dönel kavşakta halkadan dolaşır.
//
//  - Durakta araç kavşak kutusunun dışında durur ve beklerken geçiş hakkı istemez → kavşağı kapatmaz.
//  - Güzergâhın yol ortasında geri döndüğü karo bir geçiş noktası sayılır (transitTurnCells) → karşı şeritle sırayla.
//  - Çıkışı uzun süre dolu kalan otobüs hattına başka yoldan döner. Tramvay önce yalnızca ray döşeli yollara
//    sapar; ancak çok uzun süre sıkışırsa raysız yoldan dolaşır.
//  - Hiçbir araç tıkanıklık yüzünden silinmez. Yola sığmayan araçlar yer açılınca çıkar.
//
// Yalnızca görüntüdür: yolcu, gelir ve bütçe simülasyonu bu dosyadan etkilenmez.

import type { ModernTransitLine } from '../sim/types';
import { ROUNDABOUT_ZONE } from './roundaboutTraffic';
import {
  TRAFFIC_BOX_HALF,
  TRAFFIC_DIR_DX,
  TRAFFIC_DIR_DY,
  TRAFFIC_MAX_CHAIN,
  TRAFFIC_TURN_RADIUS,
  fillTrafficAhead,
  stepTrafficSpeed,
  trafficAdvanceT,
  trafficDirOf,
  trafficRoundaboutPose,
  trafficSpawnClear,
  trafficSpawnMaxT,
  trafficStopDist,
  trafficVehiclePose,
  type TrafficPlanAgent,
  type TrafficPlanOutput,
  type TrafficPlanWorld,
  type TrafficPose,
} from './vehicleTraffic';

interface Cell {
  x: number;
  y: number;
}

/** Araç yarım boyu (karo), sprite boyuyla uyumlu. */
export const TRANSIT_HALF_LEN = { bus: 0.29, tram: 0.3 } as const;
/** Yeni çıkan aracın önünde ve arkasında aranan fazladan boşluk. */
export const TRANSIT_SPAWN_MARGIN = 0.45;

/** Hattın kapalı yol döngüsü. */
export interface TransitRoadRoute {
  /** Döngü karoları (ilk karo sonda yinelenmez). */
  cells: Cell[];
  /** Karo başına durak sırası, yoksa -1. */
  stopAt: Int16Array;
}

/** Hattın yol döngüsü; güzergâhı hesaplanmamış ya da karoları bitişik olmayan eski kayıtlarda null. */
export function transitRoadRoute(line: ModernTransitLine): TransitRoadRoute | null {
  const { path, stopPathIdx } = line;
  if ((line.kind !== 'bus' && line.kind !== 'tram') || !path || !stopPathIdx || path.length < 3) return null;
  const n = path.length - 1;
  if (path[0].x !== path[n].x || path[0].y !== path[n].y) return null;
  for (let i = 0; i < n; i++) if (trafficDirOf(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y) < 0) return null;
  const stopAt = new Int16Array(n).fill(-1);
  stopPathIdx.forEach((p, s) => {
    if (p >= 0 && p <= n) stopAt[p % n] = s;
  });
  return { cells: path.slice(0, n), stopAt };
}

/** Güzergâhın geldiği yöne geri döndüğü karolar: burada araçlar karşı yönle kavşaktaki gibi sıralanır. */
export function transitTurnCells(routes: Iterable<TransitRoadRoute>, width: number): Set<number> {
  const out = new Set<number>();
  for (const { cells } of routes) {
    const n = cells.length;
    for (let i = 0; i < n; i++) {
      const a = cells[(i + n - 1) % n];
      const b = cells[(i + 1) % n];
      if (a.x === b.x && a.y === b.y) out.add(cells[i].y * width + cells[i].x);
    }
  }
  return out;
}

/** Aracın `from → to` kenarında hiçbir kavşak kutusuna taşmadan durabileceği t aralığı; yoksa null. */
export function transitStandRange(
  world: TrafficPlanWorld,
  before: number,
  from: number,
  to: number,
  halfLen: number,
): [number, number] | null {
  // Kavşağın çıkışında kuyruk kutuyu (dönel kavşakta halkayı da) boşaltmış olmalı
  const clear = (cell: number): number =>
    world.isRoundabout?.(cell) ? ROUNDABOUT_ZONE + 0.22 : (world.boxHalf ? world.boxHalf(cell) : TRAFFIC_BOX_HALF) + 0.014;
  let lo = 0;
  if (world.isJunction(from)) lo = clear(from) + halfLen;
  else if (before >= 0 && world.isJunction(before)) lo = Math.max(0, clear(before) + halfLen - 1);
  const hi = world.isJunction(to) ? 1 - trafficStopDist(world, to) - halfLen - 0.008 : 0.97;
  return lo <= hi ? [lo, hi] : null;
}

export interface TransitRoadMover {
  id: number;
  lineId: number;
  halfLen: number;
  /** Seyir hızı (karo/sn) ve durakta bekleme süresi (sn). */
  cruise: number;
  dwellTime: number;
  kind: 'bus' | 'tram';
  route: TransitRoadRoute;
  /** Hatta dağılım için ilk çıkış yeri (0..1). */
  home: number;
  /** Yola çıktı mı? Sığacak yer bulunana kadar false. */
  placed: boolean;
  retryIn: number;
  /** Gidilen karolar: `cells[pos] → cells[pos + 1]` bulunulan kenar; ileriye doğru döngüden uzatılır. */
  cells: Cell[];
  marks: number[];
  pos: number;
  /** Döngüde `cells`'e eklenecek sıradaki karo. */
  next: number;
  /** Bu sıraya kadarki duraklara uğrandı. */
  served: number;
  dwell: number;
  /** Beklenen durağın `cells` sırası. */
  dwellAt: number;
  lastStop: number;
  nextStop: number;
  t: number;
  vel: number;
  dir: number;
  prevDir: number;
  waitTime: number;
  granted: boolean;
  still: number;
  detourIn: number;
  from: number;
  to: number;
  pose: TrafficPose;
}

export function createTransitMover(
  init: Pick<TransitRoadMover, 'id' | 'lineId' | 'cruise' | 'dwellTime' | 'route' | 'home' | 'kind'>,
): TransitRoadMover {
  return {
    ...init,
    halfLen: TRANSIT_HALF_LEN[init.kind],
    placed: false,
    retryIn: 0,
    cells: [],
    marks: [],
    pos: 0,
    next: 0,
    served: -1,
    dwell: 0,
    dwellAt: -1,
    lastStop: 0,
    nextStop: 0,
    t: 0,
    vel: 0,
    dir: 0,
    prevDir: -1,
    waitTime: 0,
    granted: false,
    still: 0,
    detourIn: 0,
    from: 0,
    to: 0,
    pose: { x: 0, y: 0, hx: 1, hy: 0 },
  };
}

export interface TransitTrafficEnv {
  world: TrafficPlanWorld;
  isRoad(cell: number): boolean;
  /** Verilen konum diğer araçlardan yeterince uzak mı? */
  isClear(x: number, y: number, dir: number, halfLen: number, margin: number): boolean;
  /** `cell` karosundan `dir` yönündeki komşuya bu tür araçla geçilebilir mi (yol, kat, tek yön)? */
  isOpen(cell: number, dir: number, kind: 'bus' | 'tram'): boolean;
}

const WINDOW = TRAFFIC_MAX_CHAIN + 6;
/** Durağa bu mesafeden yavaşlanır (karo). */
const STOP_BRAKE = 0.9;
const DETOUR_RETRY = 3;
/** Yeni yol bir süre denenir; sürekli yön değiştiren aracın sırası gelmezdi. */
const DETOUR_KEEP = 14;
/** Bu kadar bekleyen tramvay başka bir ray koluna sapar; bu kadar bekleyen araç durak atlayabilir / raysız gidebilir. */
const RAIL_DETOUR_WAIT = 20;
const LAST_RESORT_WAIT = 45;
const MAX_DETOUR = 40;
/** Araç bitişik kavşak dizisini tek seferde geçer; bundan uzun dizili hatta araç gösterilmez. */
const MAX_BOX_RUN = 24;

/** Aracın döngüde kavşağa taşmadan durabildiği kenarlar; arada durulamayan uzun kavşak dizisi varsa boş. */
function standingEdges(world: TrafficPlanWorld, { cells }: TransitRoadRoute, halfLen: number): Set<number> {
  const w = world.width ?? 0;
  const n = cells.length;
  const out = new Set<number>();
  let run = 0;
  for (let i = 0; i < 2 * n; i++) {
    const a = cells[i % n];
    run = world.isJunction(a.y * w + a.x) ? run + 1 : 0;
    if (run > MAX_BOX_RUN) return new Set();
    if (i >= n) continue;
    const p = cells[(i + n - 1) % n];
    const b = cells[(i + 1) % n];
    const from = a.y * w + a.x;
    if (transitStandRange(world, p.y * w + p.x, from, b.y * w + b.x, halfLen)) out.add(from * 4 + trafficDirOf(b.x - a.x, b.y - a.y));
  }
  return out;
}

/**
 * Hat genel trafiğe katılabilir mi? Tamamı ya da uzun bir bölümü bitişik kavşak olan döngüde (yan yana
 * çizilmiş çift yol) duracak yer yoktur; araç kavşakları sürekli kapatırdı, bu yüzden dışarıda kalır.
 */
export function transitFitsTraffic(world: TrafficPlanWorld, route: TransitRoadRoute, kind: 'bus' | 'tram'): boolean {
  return standingEdges(world, route, TRANSIT_HALF_LEN[kind]).size > 0;
}

export class TransitTraffic {
  movers: TransitRoadMover[] = [];
  private env: TransitTrafficEnv;
  /** Hat başına ve toplamda aynı anda yolda olabilecek araç sayısı (yolun yarısından azı dolar). */
  private lineCap = new Map<number, number>();
  private totalCap = 0;
  private capDirty = true;
  private rails: Set<number> | null = null;
  private readonly step = { speed: 0, advance: 0 };

  constructor(env: TransitTrafficEnv) {
    this.env = env;
  }

  /** Hatlar yenilendi: aynı kenardan geçmeye devam eden araçlar yerinde kalır, diğerleri yeniden yola çıkar. */
  setMovers(movers: TransitRoadMover[]): void {
    this.movers = movers;
    this.capDirty = true;
    this.rails = null;
  }

  /** Yol ağı ya da kavşak düzeni değişti. */
  invalidate(): void {
    this.capDirty = true;
  }

  /** Aracı hattın yeni döngüsüne bağlar; yerinde kalamıyorsa yeniden çıkması gerekir. */
  static rebind(m: TransitRoadMover, route: TransitRoadRoute): void {
    const old = m.route;
    m.route = route;
    if (!m.placed) return;
    const n = route.cells.length;
    const same =
      old.cells.length === n &&
      old.cells.every((c, i) => c.x === route.cells[i].x && c.y === route.cells[i].y && old.stopAt[i] === route.stopAt[i]);
    if (same) return;
    const a = m.cells[m.pos];
    const b = m.cells[m.pos + 1];
    const c = m.cells[m.pos + 2];
    let found = -1;
    for (let i = 0; i < n; i++) {
      const p = route.cells[i];
      const q = route.cells[(i + 1) % n];
      const r = route.cells[(i + 2) % n];
      if (p.x !== a.x || p.y !== a.y || q.x !== b.x || q.y !== b.y) continue;
      if (c && r.x === c.x && r.y === c.y) {
        found = i;
        break;
      }
      // Dönüşe girmemişse yeni yöne sapabilir
      if (found < 0 && m.t <= 1 - TRAFFIC_TURN_RADIUS && !m.granted) found = i;
    }
    if (found < 0) {
      m.placed = false;
      return;
    }
    startAt(m, found);
    m.dwellAt = 0;
  }

  /** Yola çıkmamış araçları yer buldukça yerleştirir. `agents`: son planlanan araçlar. */
  place(agents: readonly TrafficPlanAgent[], dt: number): void {
    if (this.capDirty) this.refreshCaps();
    let budget = 4;
    let total = 0;
    const perLine = new Map<number, number>();
    for (const m of this.movers) {
      if (!m.placed) continue;
      total++;
      perLine.set(m.lineId, (perLine.get(m.lineId) ?? 0) + 1);
    }
    for (const m of this.movers) {
      if (budget <= 0) return;
      if (m.placed) continue;
      m.retryIn -= dt;
      const onLine = perLine.get(m.lineId) ?? 0;
      if (m.retryIn > 0 || total >= this.totalCap || onLine >= (this.lineCap.get(m.lineId) ?? 0)) continue;
      budget--;
      if (this.tryPlace(m, agents)) {
        total++;
        perLine.set(m.lineId, onLine + 1);
      } else {
        m.retryIn = 0.5;
      }
    }
  }

  private refreshCaps(): void {
    this.capDirty = false;
    this.lineCap.clear();
    const { world } = this.env;
    const all = new Set<number>();
    for (const m of this.movers) {
      if (this.lineCap.has(m.lineId)) continue;
      const own = standingEdges(world, m.route, m.halfLen);
      for (const key of own) all.add(key);
      this.lineCap.set(m.lineId, own.size === 0 ? 0 : Math.max(1, Math.floor(own.size * 0.5)));
    }
    this.totalCap = Math.max(this.lineCap.size, Math.floor(all.size * 0.4));
  }

  private tryPlace(m: TransitRoadMover, agents: readonly TrafficPlanAgent[]): boolean {
    const { world, isRoad } = this.env;
    const { cells } = m.route;
    const n = cells.length;
    const w = world.width ?? 0;
    const first = Math.floor((((m.home % 1) + 1) % 1) * n);
    for (let k = 0; k < n; k++) {
      const i = (first + k) % n;
      const a = cells[i];
      const b = cells[(i + 1) % n];
      const from = a.y * w + a.x;
      const to = b.y * w + b.x;
      if (!isRoad(from) || !isRoad(to) || world.isJunction(from)) continue;
      const t = Math.min(0.3, trafficSpawnMaxT(world, to, m.halfLen));
      if (t < 0.05) continue;
      const dir = trafficDirOf(b.x - a.x, b.y - a.y);
      const slot = world.edgeSlot ? world.edgeSlot(from, dir, m.id) : 0;
      const lane = world.laneOffset ? world.laneOffset(from, slot) : 0.155;
      const px = a.x + 0.5 + TRAFFIC_DIR_DX[dir] * t - TRAFFIC_DIR_DY[dir] * lane;
      const py = a.y + 0.5 + TRAFFIC_DIR_DY[dir] * t + TRAFFIC_DIR_DX[dir] * lane;
      if (!this.env.isClear(px, py, dir, m.halfLen, TRANSIT_SPAWN_MARGIN) || !trafficSpawnClear(world, agents, from)) continue;
      startAt(m, i);
      m.placed = true;
      m.t = t;
      m.vel = 0;
      m.prevDir = -1;
      m.waitTime = 0;
      m.still = 0;
      m.granted = false;
      m.dwell = 0;
      m.detourIn = 0;
      // Son geçilen durak: geriye doğru ilk işaret
      for (let q = 0; q < n; q++) {
        const s = m.route.stopAt[(i - q + n) % n];
        if (s >= 0) {
          m.lastStop = s;
          break;
        }
      }
      this.sync(m);
      this.updatePose(m);
      return true;
    }
    return false;
  }

  /** Araçların planlayıcı girdilerini `agents[base…]`'e yazar; yeni uzunluğu döndürür. */
  fill(agents: TrafficPlanAgent[], base: number): number {
    const { world, isRoad } = this.env;
    let n = base;
    for (const m of this.movers) {
      if (m.placed) {
        this.sync(m);
        if (!isRoad(m.from) || !isRoad(m.to)) m.placed = false; // yol yıkıldı: hat yenilenince yeniden çıkar
      }
      const a = (agents[n++] ??= blankAgent());
      a.active = m.placed;
      if (!m.placed) continue;
      a.id = m.id;
      a.from = m.from;
      a.to = m.to;
      a.dir = m.dir;
      a.prevDir = m.prevDir;
      a.t = m.t;
      a.halfLen = m.halfLen;
      a.speed = m.vel;
      a.waitTime = m.waitTime;
      a.grantedPrev = m.granted;
      a.endT = 2;
      fillTrafficAhead(world, m.cells, m.pos, a.ahead as number[]);
      a.nextDir = a.ahead![0];
      a.slot = world.edgeSlot ? world.edgeSlot(m.from, m.dir, m.id) : 0;
      a.nextSlot = world.edgeSlot ? world.edgeSlot(m.to, a.nextDir, m.id) : 0;
      a.holdT = m.dwell > 0 ? m.t : this.standAt(m);
      a.stopIn = m.dwell > 0 ? 0 : this.stopGap;
    }
    return n;
  }

  /** Bu karede sıradaki durağa kalan yol (karo); durak uzaksa Infinity. */
  private stopGap = Infinity;

  /**
   * Sıradaki durakta beklenecek yer bu kenardaysa t'si. Durağa en yakın, kavşak kutusu dışındaki yer seçilir;
   * hiç yoksa o durakta beklenmeden geçilir.
   */
  private standAt(m: TransitRoadMover): number | undefined {
    const { world } = this.env;
    const w = world.width ?? 0;
    const at = (i: number): number => (i < 0 ? -1 : m.cells[i].y * w + m.cells[i].x);
    this.stopGap = Infinity;
    for (let p = Math.max(m.served + 1, m.pos); p <= m.pos + 7 && p + 1 < m.cells.length; p++) {
      if (m.marks[p] < 0) continue;
      m.dwellAt = p;
      const order = world.isJunction(at(p)) ? [p - 1, p - 2, p - 3, p - 4] : [p - 1, p, p - 2, p - 3, p - 4];
      for (const e of order) {
        if (e < m.pos) continue;
        const range = transitStandRange(world, at(e - 1), at(e), at(e + 1), m.halfLen);
        if (!range) continue;
        const t = e === p ? Math.max(0.03, range[0]) : range[1];
        if (t < range[0] || t > range[1] || (e === m.pos && m.t > t + 0.01)) continue;
        this.stopGap = e - m.pos + t - m.t;
        return e === m.pos ? t : undefined;
      }
      // Duracak yer kalmadı: durağı geç, sonrakine bak
      if (p > m.pos + 1) return undefined;
      m.served = p;
      m.lastStop = m.marks[p];
    }
    return undefined;
  }

  /** Planı uygular: hız, konum, durakta bekleme ve dolaşma. */
  advance(agents: readonly TrafficPlanAgent[], base: number, plan: TrafficPlanOutput, dt: number): void {
    if (dt <= 0) return;
    const { world } = this.env;
    for (let k = 0; k < this.movers.length; k++) {
      const m = this.movers[k];
      if (!m.placed) continue;
      const i = base + k;
      const a = agents[i];
      if (m.dwell > 0) {
        m.dwell -= dt;
        m.vel = 0;
        m.still = 0;
        m.waitTime = 0;
        m.granted = plan.committed[i] === 1;
        if (m.dwell <= 0) {
          m.dwell = 0;
          m.served = m.dwellAt;
          if (m.marks[m.dwellAt] >= 0) m.lastStop = m.marks[m.dwellAt];
        }
        continue;
      }
      const hold = this.standAt(m);
      const turning =
        (a.nextDir !== m.dir && m.t > 0.3) ||
        (m.prevDir >= 0 && m.prevDir !== m.dir && m.t < TRAFFIC_TURN_RADIUS) ||
        (m.t < ROUNDABOUT_ZONE && m.prevDir >= 0 && !!world.isRoundabout?.(m.from)) ||
        (m.t > 0.3 && !!world.isRoundabout?.(m.to));
      const nearStop = Math.min(1, Math.max(0.3, this.stopGap / STOP_BRAKE));
      stepTrafficSpeed(m.vel, m.cruise * Math.min(turning ? 0.65 : 1, nearStop), Math.min(plan.free[i], this.stopGap), dt, this.step);
      m.vel = this.step.speed;
      m.t = trafficAdvanceT(world, a, this.step.advance);
      if (plan.requesting[i] && !plan.granted[i]) m.waitTime += dt;
      else m.waitTime = 0;
      m.granted = plan.granted[i] === 1 || plan.committed[i] === 1;
      m.still = m.vel < 0.03 ? m.still + dt : 0;
      if (hold !== undefined && hold - m.t < 0.008) {
        m.dwell = m.dwellTime;
        m.vel = 0;
        continue;
      }
      if (m.detourIn > 0) m.detourIn -= dt;
      else if (plan.roomDirs[i] && (m.kind === 'bus' || m.waitTime >= RAIL_DETOUR_WAIT)) {
        m.detourIn = DETOUR_RETRY;
        this.detour(m, plan.roomDirs[i]);
      }
      while (m.t >= 1) {
        m.t -= 1;
        m.prevDir = m.dir;
        m.pos++;
        this.sync(m);
      }
    }
    for (const m of this.movers) if (m.placed) this.updatePose(m);
  }

  /** Bekleyen aracı, girişinde yer olan başka bir çıkıştan hattına döndürür. */
  private detour(m: TransitRoadMover, roomDirs: number): void {
    let stop = Math.max(m.served + 1, m.pos + 2);
    while (stop < m.cells.length - 2 && m.marks[stop] < 0) stop++;
    const last = m.waitTime >= LAST_RESORT_WAIT;
    const back = (m.dir + 2) & 3;
    // Önce ileri kollar, geri dönüş en sonda; durak atlamak ve raydan çıkmak son çare
    for (const [limit, free] of last ? [[stop, false], [stop, true], [m.cells.length - 2, true]] as const : ([[stop, false]] as const)) {
      for (const dirs of [roomDirs & ~(1 << back), roomDirs & (1 << back)]) {
        const found = dirs ? this.findReturn(m, dirs, limit, free) : null;
        if (!found) continue;
        const { path, join } = found;
        m.cells = [...m.cells.slice(0, m.pos + 1), ...path, ...m.cells.slice(join + 1)];
        m.marks = [
          ...m.marks.slice(0, m.pos + 1),
          ...path.map((_, k) => (k === path.length - 1 ? m.marks[join] : -1)),
          ...m.marks.slice(join + 1),
        ];
        m.detourIn = DETOUR_KEEP;
        this.sync(m);
        return;
      }
    }
  }

  /**
   * Öndeki kavşaktan `dirs` kollarıyla çıkıp güzergâhın `limit`'e kadarki bir karosuna dönen en kısa yol
   * (kavşak karosundan başlar). Yol ortasında geri dönüş yalnızca kavşaklarda ve bilinen dönüş karolarındadır.
   */
  private findReturn(m: TransitRoadMover, dirs: number, limit: number, offRails: boolean): { path: Cell[]; join: number } | null {
    const { world, isOpen } = this.env;
    const w = world.width ?? 0;
    const rails = m.kind === 'tram' && !offRails ? this.railEdges() : null;
    const at = (i: number): number => m.cells[i].y * w + m.cells[i].x;
    const joins = new Map<number, number[]>();
    for (let i = m.pos + 2; i <= limit; i++) {
      const list = joins.get(at(i));
      if (list) list.push(i);
      else joins.set(at(i), [i]);
    }
    const step = (c: number, d: number): number => c + TRAFFIC_DIR_DX[d] + TRAFFIC_DIR_DY[d] * w;
    const J = m.to;
    /** Durum: karo × geliş yönü. */
    const prev = new Map<number, number>();
    const queue: number[] = [];
    const push = (c: number, d: number, from: number): void => {
      if (!isOpen(c, d, m.kind) || (rails && !rails.has(c * 4 + d))) return;
      const key = step(c, d) * 4 + d;
      if (prev.has(key)) return;
      prev.set(key, from);
      queue.push(key);
    };
    for (let d = 0; d < 4; d++) if (dirs & (1 << d)) push(J, d, -1);
    for (let q = 0; q < queue.length && q < 1200; q++) {
      const key = queue[q];
      const c = key >> 2;
      const d = key & 3;
      const uTurn = (out: number): boolean => out === ((d + 2) & 3) && !world.isJunction(c);
      for (const i of joins.get(c) ?? []) {
        const n = m.cells[i + 1];
        if (uTurn(trafficDirOf(n.x - m.cells[i].x, n.y - m.cells[i].y))) continue;
        const path: Cell[] = [];
        for (let k = key; k !== -1; k = prev.get(k)!) path.push({ x: (k >> 2) % w, y: Math.floor((k >> 2) / w) });
        path.push(m.cells[m.pos + 1]);
        return path.length > MAX_DETOUR ? null : { path: path.reverse(), join: i };
      }
      for (let out = 0; out < 4; out++) if (!uTurn(out)) push(c, out, key);
    }
    return null;
  }

  /** Ray döşeli kenarlar (karo × yön). */
  private railEdges(): Set<number> {
    if (this.rails) return this.rails;
    const w = this.env.world.width ?? 0;
    const out = new Set<number>();
    for (const m of this.movers) {
      if (m.kind !== 'tram') continue;
      const { cells } = m.route;
      cells.forEach((a, i) => {
        const b = cells[(i + 1) % cells.length];
        out.add((a.y * w + a.x) * 4 + trafficDirOf(b.x - a.x, b.y - a.y));
      });
    }
    return (this.rails = out);
  }

  /** İleriyi uzatır, geçilen karoları budar ve bulunulan kenarı yeniler. */
  private sync(m: TransitRoadMover): void {
    if (m.pos > 40) {
      const cut = m.pos - 1;
      m.cells.splice(0, cut);
      m.marks.splice(0, cut);
      m.pos -= cut;
      m.served -= cut;
      m.dwellAt -= cut;
    }
    extend(m);
    const w = this.env.world.width ?? 0;
    const a = m.cells[m.pos];
    const b = m.cells[m.pos + 1];
    m.from = a.y * w + a.x;
    m.to = b.y * w + b.x;
    m.dir = trafficDirOf(b.x - a.x, b.y - a.y);
    const { stopAt } = m.route;
    for (let p = Math.max(m.served + 1, m.pos); p < m.marks.length; p++) {
      if (m.marks[p] >= 0) {
        m.nextStop = m.marks[p];
        return;
      }
    }
    for (let k = 0; k < stopAt.length; k++) {
      const s = stopAt[(m.next + k) % stopAt.length];
      if (s >= 0) {
        m.nextStop = s;
        return;
      }
    }
  }

  private updatePose(m: TransitRoadMover): void {
    const c = m.cells[m.pos];
    const n = m.cells[m.pos + 2];
    const b = m.cells[m.pos + 1];
    transitRoadPose(this.env.world, m.id, c, m.dir, m.t, m.prevDir, trafficDirOf(n.x - b.x, n.y - b.y), m.pose);
  }
}

function startAt(m: TransitRoadMover, i: number): void {
  m.cells = [];
  m.marks = [];
  m.pos = 0;
  m.next = i;
  m.served = 0;
  m.dwellAt = -1;
  extend(m);
}

function extend(m: TransitRoadMover): void {
  const { cells, stopAt } = m.route;
  while (m.cells.length < m.pos + WINDOW) {
    m.cells.push(cells[m.next]);
    m.marks.push(stopAt[m.next]);
    m.next = (m.next + 1) % cells.length;
  }
}

function blankAgent(): TrafficPlanAgent {
  return {
    id: 0,
    active: false,
    from: 0,
    to: 0,
    dir: 0,
    nextDir: -1,
    prevDir: -1,
    slot: 0,
    nextSlot: 0,
    t: 0,
    halfLen: 0.2,
    speed: 0,
    waitTime: 0,
    grantedPrev: false,
    endT: 2,
    ahead: [],
  };
}

const leg = { id: 0, from: 0, to: 0, dir: 0, nextDir: -1, prevDir: -1, slot: 0, nextSlot: 0, t: 0 };

/** Genel trafikle aynı şerit, dönüş yayı ve halka geometrisi. `c`: kenarın başındaki karo. */
export function transitRoadPose(
  world: TrafficPlanWorld,
  id: number,
  c: Cell,
  dir: number,
  t: number,
  prevDir: number,
  nextDir: number,
  out: TrafficPose,
): TrafficPose {
  const w = world.width ?? 0;
  const from = c.y * w + c.x;
  const to = from + TRAFFIC_DIR_DX[dir] + TRAFFIC_DIR_DY[dir] * w;
  const slotOf = (cell: number, d: number): number => (world.edgeSlot ? world.edgeSlot(cell, d, id) : 0);
  const laneOf = (cell: number, slot: number): number => (world.laneOffset ? world.laneOffset(cell, slot) : 0.155);
  leg.id = id;
  leg.from = from;
  leg.to = to;
  leg.dir = dir;
  leg.prevDir = prevDir;
  leg.nextDir = nextDir;
  leg.slot = slotOf(from, dir);
  leg.nextSlot = nextDir >= 0 ? slotOf(to, nextDir) : leg.slot;
  leg.t = t;
  if (trafficRoundaboutPose(world, leg, c.x, c.y, out)) return out;
  const prevSlot = prevDir >= 0 ? slotOf(from - TRAFFIC_DIR_DX[prevDir] - TRAFFIC_DIR_DY[prevDir] * w, prevDir) : leg.slot;
  return trafficVehiclePose(
    c.x,
    c.y,
    dir,
    t,
    prevDir,
    nextDir,
    laneOf(from, prevSlot),
    laneOf(from, leg.slot),
    laneOf(to, leg.slot),
    laneOf(to, leg.nextSlot),
    out,
  );
}

/** Tramvay rayının bir parçası: orta çizgi noktaları, teğetleri ve `from → to` üzerindeki oranı. */
export interface TramRail {
  from: number;
  to: number;
  dir: number;
  pts: Array<{ x: number; y: number; hx: number; hy: number; t: number }>;
}

/**
 * Tramvayın izlediği yol boyunca ray orta çizgileri: düzde tek parça, köşede yay, dönel kavşakta halka.
 * Hatların ortak kullandığı parçalar bir kez döner.
 */
export function tramRails(world: TrafficPlanWorld, routes: Iterable<TransitRoadRoute>, trackId = 1): TramRail[] {
  const w = world.width ?? 0;
  const out: TramRail[] = [];
  const seen = new Set<string>();
  const R = TRAFFIC_TURN_RADIUS;
  for (const { cells } of routes) {
    const n = cells.length;
    const dirAt = (i: number): number => {
      const a = cells[((i % n) + n) % n];
      const b = cells[(((i + 1) % n) + n) % n];
      return trafficDirOf(b.x - a.x, b.y - a.y);
    };
    for (let i = 0; i < n; i++) {
      const a = cells[i];
      const dir = dirAt(i);
      const prev = dirAt(i - 1);
      const next = dirAt(i + 1);
      const from = a.y * w + a.x;
      const to = from + TRAFFIC_DIR_DX[dir] + TRAFFIC_DIR_DY[dir] * w;
      const rbA = !!world.isRoundabout?.(from);
      const rbB = !!world.isRoundabout?.(to);
      // Halka yolu çeyrek daireye bölünmüş dönüşten uzundur: daha sık örneklenir
      const t0 = rbA ? ROUNDABOUT_ZONE : R;
      const t1 = rbB ? ROUNDABOUT_ZONE : 1 - R;
      const parts: Array<[string, number, number, number]> = [
        [`a${from},${dir},${prev}`, 0, t0, rbA ? 14 : prev === dir ? 1 : 6],
        [`m${from},${dir},${rbA ? 1 : 0}${rbB ? 1 : 0}`, t0, t1, t1 - t0 > 1e-6 ? 1 : 0],
        [`b${from},${dir},${next}`, t1, 1, rbB ? 14 : next === dir ? 1 : 6],
      ];
      for (const [key, s0, s1, steps] of parts) {
        if (steps === 0 || seen.has(key)) continue;
        seen.add(key);
        const pts: TramRail['pts'] = [];
        for (let k = 0; k <= steps; k++) {
          // Uçlarda komşu parçanın eğrisine geçmemek için aralığın içinde kal
          const t = Math.min(s1 - (s1 < 1 ? 1e-6 : 0), Math.max(s0 + (s0 > 0 ? 1e-6 : 0), s0 + ((s1 - s0) * k) / steps));
          const p = transitRoadPose(world, trackId, a, dir, t, prev, next, { x: 0, y: 0, hx: 0, hy: 0 });
          const l = Math.hypot(p.hx, p.hy) || 1;
          pts.push({ x: p.x, y: p.y, hx: p.hx / l, hy: p.hy / l, t });
        }
        out.push({ from, to, dir, pts });
      }
    }
  }
  return out;
}
