// Araç trafiği testlerinin ortak küçük şehri: çizici ile aynı planlayıcı/hız/poz işlevleri, Pixi'siz.
import {
  TRAFFIC_DIR_DX,
  TRAFFIC_DIR_DY,
  TrafficPlanner,
  createTrafficPlanOutput,
  fillTrafficAhead,
  stepTrafficSpeed,
  trafficAdvanceT,
  trafficArrived,
  trafficDetourDirs,
  trafficDirOf,
  trafficEndT,
  trafficRoundaboutPose,
  trafficSignalAxis,
  trafficSpawnClear,
  trafficSpawnMaxT,
  trafficVehiclePose,
  type TrafficPlanAgent,
  type TrafficPlanWorld,
  type TrafficPose,
} from '../src/modern/render/vehicleTraffic';
import {
  TransitTraffic,
  createTransitMover,
  transitTurnCells,
  type TransitRoadMover,
  type TransitRoadRoute,
} from '../src/modern/render/transitTraffic';

/** Deneme hattı: kapalı karo döngüsü (ilk karo sonda yinelenir), durakların döngü sıraları, araç sayısı. */
export interface MiniLine {
  kind: 'bus' | 'tram';
  path: Pt[];
  stops: number[];
  count: number;
}

export function miniRoute(path: Pt[], stops: number[]): TransitRoadRoute {
  const n = path.length - 1;
  const stopAt = new Int16Array(n).fill(-1);
  stops.forEach((p, s) => (stopAt[p % n] = s));
  return { cells: path.slice(0, n), stopAt };
}

export const W = 16;
export const LANE = 0.155;
export type Mode = 'priority' | 'signal' | 'roundabout';
export interface Pt {
  x: number;
  y: number;
}
export interface Car {
  a: TrafficPlanAgent;
  path: Pt[];
  idx: number;
  vel: number;
  still: number;
  /** Yeniden dolaşım denemesine kalan süre. */
  cool: number;
}

/** Tekrarlanabilir sözde rastgele üreteç. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Çizici ile aynı planlayıcı/hız/poz işlevlerini kullanan küçük şehir. */
export class MiniCity {
  readonly road = new Uint8Array(W * W);
  readonly cars: Car[] = [];
  readonly planner = new TrafficPlanner();
  readonly out = createTrafficPlanOutput(256);
  clock = 0;
  finished = 0;
  detours = 0;
  minGap = Infinity;
  overlap = '';
  /** Temas sayılan (araç çifti × kare) sayısı. */
  overlaps = 0;
  maxStill = 0;
  /** Trafiğe katılan otobüs/tramvay (isteğe bağlı) ve durakta bekleme dışındaki en uzun duruşları. */
  transit: TransitTraffic | null = null;
  readonly turnCells = new Set<number>();
  transitStill = 0;
  private agents: TrafficPlanAgent[] = [];
  private nextId = 1;
  private readonly rnd: () => number;
  readonly world: TrafficPlanWorld;
  private readonly mode: (cell: number) => Mode;

  constructor(rows: string[], mode: Mode | ((cell: number) => Mode), seed = 7) {
    this.rnd = lcg(seed);
    rows.forEach((r, y) => [...r].forEach((ch, x) => (this.road[y * W + x] = ch === '#' ? 1 : 0)));
    this.mode = typeof mode === 'function' ? mode : () => mode;
    this.world = {
      width: W,
      isJunction: (c) => this.degree(c) >= 3 || this.turnCells.has(c),
      signalAxis: (c) => (this.degree(c) >= 3 && this.mode(c) === 'signal' ? trafficSignalAxis(this.clock, 5, 1.2, 0) : -1),
      isRoundabout: (c) => this.degree(c) >= 3 && this.mode(c) === 'roundabout',
      boxHalf: () => LANE + 0.09,
      laneOffset: () => LANE,
    };
  }

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < W && y < W && this.road[y * W + x] === 1;
  }

  degree(c: number): number {
    const x = c % W;
    const y = (c - x) / W;
    let n = 0;
    for (let d = 0; d < 4; d++) if (this.has(x + TRAFFIC_DIR_DX[d], y + TRAFFIC_DIR_DY[d])) n++;
    return n;
  }

  route(from: Pt, to: Pt, avoid?: Pt): Pt[] | null {
    const prev = new Map<number, number>();
    const key = (p: Pt) => p.y * W + p.x;
    const q = [key(from)];
    prev.set(q[0], -1);
    for (let i = 0; i < q.length; i++) {
      const c = q[i];
      if (c === key(to)) {
        const path: Pt[] = [];
        for (let k = c; k !== -1; k = prev.get(k)!) path.push({ x: k % W, y: Math.floor(k / W) });
        return path.reverse();
      }
      const x = c % W;
      const y = (c - x) / W;
      const start = Math.floor(this.rnd() * 4);
      for (let k = 0; k < 4; k++) {
        const d = (k + start) & 3;
        const nx = x + TRAFFIC_DIR_DX[d];
        const ny = y + TRAFFIC_DIR_DY[d];
        const nk = ny * W + nx;
        if (!this.has(nx, ny) || prev.has(nk) || (i === 0 && avoid && nk === key(avoid))) continue;
        prev.set(nk, c);
        q.push(nk);
      }
    }
    return null;
  }

  private sync(c: Car): void {
    const p0 = c.path[c.idx];
    const p1 = c.path[c.idx + 1];
    c.a.from = p0.y * W + p0.x;
    c.a.to = p1.y * W + p1.x;
    c.a.dir = trafficDirOf(p1.x - p0.x, p1.y - p0.y);
    const ahead: number[] = [];
    fillTrafficAhead(this.world, c.path, c.idx, ahead);
    c.a.ahead = ahead;
    c.a.nextDir = ahead.length > 0 ? ahead[0] : -1;
    c.a.endT = ahead.length > 0 ? 2 : trafficEndT(this.world, c.a.to, c.a.halfLen);
  }

  spawn(path: Pt[], halfLen = 0.18, t = 0.2): boolean {
    const a: TrafficPlanAgent = {
      id: this.nextId,
      active: true,
      from: 0,
      to: 0,
      dir: 0,
      nextDir: -1,
      prevDir: -1,
      slot: 0,
      nextSlot: 0,
      t,
      halfLen,
      speed: 0,
      waitTime: 0,
      grantedPrev: false,
      endT: 2,
    };
    const car: Car = { a, path, idx: 0, vel: 0, still: 0, cool: 0 };
    this.sync(car);
    a.t = Math.min(t, trafficSpawnMaxT(this.world, a.to, halfLen));
    if (this.world.isJunction(a.from) || a.t < 0.05 || a.t >= a.endT - 0.05) return false;
    if (!trafficSpawnClear(this.world, [...this.cars.map((c) => c.a), ...this.transitAgents()], a.from)) return false;
    const me = this.pose(car);
    for (const o of this.cars) {
      const p = this.pose(o);
      if (Math.hypot(p.x - me.x, p.y - me.y) < halfLen + o.a.halfLen + 0.2) return false;
    }
    for (const m of this.transit?.movers ?? []) {
      if (m.placed && Math.hypot(m.pose.x - me.x, m.pose.y - me.y) < halfLen + m.halfLen + 0.2) return false;
    }
    this.nextId++;
    this.cars.push(car);
    return true;
  }

  /** Hatları kurar (çizicideki sırayla: dönüş karoları → araçlar). */
  setLines(lines: MiniLine[]): TransitTraffic {
    const routes = lines.map((l) => miniRoute(l.path, l.stops));
    for (const c of transitTurnCells(routes, W)) this.turnCells.add(c);
    this.transit = new TransitTraffic({
      world: this.world,
      isRoad: (c) => this.road[c] === 1,
      isClear: (x, y, _dir, halfLen, margin) => {
        const far = (px: number, py: number, hl: number): boolean => Math.hypot(px - x, py - y) >= halfLen + hl + margin;
        return (
          this.cars.every((c) => {
            const p = this.pose(c);
            return far(p.x, p.y, c.a.halfLen);
          }) && this.transit!.movers.every((m) => !m.placed || far(m.pose.x, m.pose.y, m.halfLen))
        );
      },
      isOpen: (c, d) => this.has((c % W) + TRAFFIC_DIR_DX[d], Math.floor(c / W) + TRAFFIC_DIR_DY[d]),
    });
    const movers: TransitRoadMover[] = [];
    lines.forEach((l, li) => {
      for (let k = 0; k < l.count; k++) {
        movers.push(
          createTransitMover({
            id: 10_001 + movers.length * 2,
            lineId: li,
            kind: l.kind,
            cruise: l.kind === 'bus' ? 1.35 : 1.55,
            dwellTime: 1.5,
            route: routes[li],
            home: k / l.count,
          }),
        );
      }
    });
    this.transit.setMovers(movers);
    return this.transit;
  }

  private transitAgents(): TrafficPlanAgent[] {
    if (!this.transit) return [];
    const list: TrafficPlanAgent[] = [];
    this.transit.fill(list, 0);
    return list;
  }

  pose(c: Car): TrafficPose {
    const out: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    const p = c.path[c.idx];
    if (!trafficRoundaboutPose(this.world, c.a, p.x, p.y, out)) {
      trafficVehiclePose(p.x, p.y, c.a.dir, c.a.t, c.a.prevDir, c.a.nextDir, LANE, LANE, LANE, LANE, out);
    }
    return out;
  }

  private detour(c: Car, roomDirs: number): void {
    const j = c.path[c.idx + 1];
    const goal = c.path[c.path.length - 1];
    for (const d of trafficDetourDirs(c.a.dir, c.a.nextDir, roomDirs, c.a.id)) {
      const alt = { x: j.x + TRAFFIC_DIR_DX[d], y: j.y + TRAFFIC_DIR_DY[d] };
      if (!this.has(alt.x, alt.y)) continue;
      const rest = this.route(alt, goal, j) ?? this.wander(alt, j);
      c.path = [...c.path.slice(0, c.idx + 2), ...rest];
      this.detours++;
      this.sync(c);
      return;
    }
  }

  /** Hedefe başka yol yoksa: o kolda ilerle. */
  private wander(from: Pt, prev: Pt): Pt[] {
    const out = [from];
    let p = prev;
    for (let k = 0; k < 8; k++) {
      const c = out[out.length - 1];
      const opts = [0, 1, 2, 3]
        .map((d) => ({ x: c.x + TRAFFIC_DIR_DX[d], y: c.y + TRAFFIC_DIR_DY[d] }))
        .filter((q) => this.has(q.x, q.y) && !(q.x === p.x && q.y === p.y));
      if (opts.length === 0) break;
      p = c;
      out.push(opts[Math.floor(this.rnd() * opts.length)]);
    }
    return out;
  }

  step(dt: number): void {
    this.clock += dt;
    const { cars, out } = this;
    this.transit?.place(this.agents, dt);
    const agents = cars.map((c) => c.a);
    this.transit?.fill(agents, cars.length);
    this.agents = agents;
    this.planner.plan(agents, this.world, out);
    this.transit?.advance(agents, cars.length, out, dt);
    const step = { speed: 0, advance: 0 };
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      stepTrafficSpeed(c.vel, 1.8, out.free[i], dt, step);
      c.vel = step.speed;
      c.a.speed = step.speed;
      c.a.t = trafficAdvanceT(this.world, c.a, step.advance);
      if (out.requesting[i] && !out.granted[i]) c.a.waitTime += dt;
      else c.a.waitTime = 0;
      c.a.grantedPrev = out.granted[i] === 1 || out.committed[i] === 1;
      c.still = c.vel < 0.03 ? c.still + dt : 0;
      this.maxStill = Math.max(this.maxStill, c.still);
      c.cool = Math.max(0, c.cool - dt);
      if (out.roomDirs[i] && c.cool === 0) {
        c.cool = 3;
        this.detour(c, out.roomDirs[i]);
      }
      while (c.a.t >= 1 && c.idx + 2 < c.path.length) {
        c.a.t -= 1;
        c.a.prevDir = c.a.dir;
        c.idx++;
        this.sync(c);
      }
    }
    for (let i = cars.length - 1; i >= 0; i--) {
      if (trafficArrived(cars[i].a, cars[i].still)) {
        cars.splice(i, 1);
        this.finished++;
      }
    }
    const ps = cars.map((c) => this.pose(c));
    const halves = cars.map((c) => c.a.halfLen);
    const who: unknown[] = cars.map((c) => c.a);
    for (const m of this.transit?.movers ?? []) {
      if (!m.placed) continue;
      ps.push(m.pose);
      halves.push(m.halfLen);
      who.push({ id: m.id, from: m.from, dir: m.dir, prev: m.prevDir, t: m.t, dwell: m.dwell });
      this.transitStill = Math.max(this.transitStill, m.still);
    }
    for (let i = 0; i < ps.length; i++) {
      for (let k = i + 1; k < ps.length; k++) {
        if (Math.abs(ps[i].x - ps[k].x) > 0.7 || Math.abs(ps[i].y - ps[k].y) > 0.7) continue;
        const g = bodyGap(ps[i], halves[i], ps[k], halves[k]);
        if (g < 0.09) this.overlaps++;
        if (g < this.minGap) {
          this.minGap = g;
          this.overlap = `t=${this.clock.toFixed(2)} ${JSON.stringify([who[i], who[k]])}`;
        }
      }
    }
  }
}

/** İki gövde ekseni (parça) arasındaki en kısa mesafe; gövde genişliği 0.12 → 0.12'nin altı temas demektir. */
export function bodyGap(p: TrafficPose, hp: number, q: TrafficPose, hq: number): number {
  const seg = (a: TrafficPose, h: number): [number, number, number, number] => {
    const l = Math.hypot(a.hx, a.hy) || 1;
    const k = Math.max(0, h - 0.06);
    return [a.x - (a.hx / l) * k, a.y - (a.hy / l) * k, a.x + (a.hx / l) * k, a.y + (a.hy / l) * k];
  };
  const s = seg(p, hp);
  const r = seg(q, hq);
  let best = Infinity;
  for (let i = 0; i <= 6; i++) {
    const x0 = s[0] + ((s[2] - s[0]) * i) / 6;
    const y0 = s[1] + ((s[3] - s[1]) * i) / 6;
    for (let k = 0; k <= 6; k++) {
      const x1 = r[0] + ((r[2] - r[0]) * k) / 6;
      const y1 = r[1] + ((r[3] - r[1]) * k) / 6;
      best = Math.min(best, Math.hypot(x0 - x1, y0 - y1));
    }
  }
  return best;
}

/** Yan yana iki yol: bütün karolar birbirine bitişik kavşak; olabilecek en sıkı küme. */
export const MESH = [
  '................',
  '......##........',
  '......##........',
  '......##........',
  '......##........',
  '......##........',
  '.##############.',
  '.##############.',
  '......##........',
  '......##........',
  '......##........',
  '......##........',
  '......##........',
];
/** Dört bitişik kavşak, her birinden bir kol (yel değirmeni). */
export const WINDMILL = [
  '................',
  '......#.........',
  '......#.........',
  '......#.........',
  '......#.........',
  '......#######...',
  '..#######.......',
  '.......#........',
  '.......#........',
  '.......#........',
  '.......#........',
];
export const LADDER = [
  '................',
  '.....#.#.#......',
  '.....#.#.#......',
  '.....#.#.#......',
  '.#############..',
  '.....#.#.#......',
  '.#############..',
  '.....#.#.#......',
  '.....#.#.#......',
  '.....#.#.#......',
];
export const STAIR = [
  '................',
  '....#.#.#.......',
  '....#.#.#.......',
  '....#.#.#.......',
  '.#############..',
  '.....#.#.#......',
  '.....#.#.#......',
  '.....#.#.#......',
];

/** Haritadaki uç karolar (derece 1). */
export function terminals(city: MiniCity): Pt[] {
  const out: Pt[] = [];
  for (let c = 0; c < W * W; c++) if (city.road[c] && city.degree(c) === 1) out.push({ x: c % W, y: Math.floor(c / W) });
  return out;
}

export function edges(city: MiniCity, rows: string[]): Pt[] {
  // Çift yolun uçları derece 2'dir: harita kenarına en yakın yol karoları
  const out: Pt[] = [];
  const ys = rows.map((r, y) => (r.includes('#') ? y : -1)).filter((y) => y >= 0);
  for (let c = 0; c < W * W; c++) {
    if (!city.road[c]) continue;
    const x = c % W;
    const y = Math.floor(c / W);
    if (y === ys[0] || y === ys[ys.length - 1] || !city.has(x - 1, y) !== !city.has(x + 1, y)) {
      if (city.degree(c) === 2 || city.degree(c) === 1) out.push({ x, y });
    }
  }
  return out;
}
