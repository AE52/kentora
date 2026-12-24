import { describe, expect, it } from 'vitest';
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
  ROUNDABOUT_ISLAND,
  roundaboutPath,
  roundaboutPose,
  roundaboutQuarters,
} from '../src/modern/render/roundaboutTraffic';

const W = 16;
const LANE = 0.155;
type Mode = 'priority' | 'signal' | 'roundabout';
interface Pt {
  x: number;
  y: number;
}
interface Car {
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
  maxStill = 0;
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
      isJunction: (c) => this.degree(c) >= 3,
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
    if (!trafficSpawnClear(this.world, this.cars.map((c) => c.a), a.from)) return false;
    const me = this.pose(car);
    for (const o of this.cars) {
      const p = this.pose(o);
      if (Math.hypot(p.x - me.x, p.y - me.y) < halfLen + o.a.halfLen + 0.2) return false;
    }
    this.nextId++;
    this.cars.push(car);
    return true;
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
    this.planner.plan(cars.map((c) => c.a), this.world, out);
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
    for (let i = 0; i < ps.length; i++) {
      for (let k = i + 1; k < ps.length; k++) {
        if (Math.abs(ps[i].x - ps[k].x) > 0.7 || Math.abs(ps[i].y - ps[k].y) > 0.7) continue;
        const g = bodyGap(ps[i], cars[i].a.halfLen, ps[k], cars[k].a.halfLen);
        if (g < this.minGap) {
          this.minGap = g;
          this.overlap = `t=${this.clock.toFixed(2)} ${JSON.stringify([cars[i].a, cars[k].a])}`;
        }
      }
    }
  }
}

/** İki gövde ekseni (parça) arasındaki en kısa mesafe; gövde genişliği 0.12 → 0.12'nin altı temas demektir. */
function bodyGap(p: TrafficPose, hp: number, q: TrafficPose, hq: number): number {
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

describe('dönel kavşak geometrisi', () => {
  it('sağdan trafikte yukarıdan bakınca saat yönünün tersine tek yönde döner ve adaya girmez', () => {
    expect(roundaboutQuarters(0, 1)).toBe(1);
    expect(roundaboutQuarters(0, 0)).toBe(2);
    expect(roundaboutQuarters(0, 3)).toBe(3);
    expect(roundaboutQuarters(0, 2)).toBe(4);
    const pose: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    for (const lane of [0.12, 0.155, 0.205, 0.3]) {
      for (let inD = 0; inD < 4; inD++) {
        for (let outD = 0; outD < 4; outD++) {
          const p = roundaboutPath(inD, outD, lane, lane);
          let swept = 0;
          let prev: TrafficPose | null = null;
          for (let k = 0; k <= 80; k++) {
            roundaboutPose(p, inD, 0, 0, (p.length * k) / 80, pose);
            expect(Math.hypot(pose.x, pose.y)).toBeGreaterThan(ROUNDABOUT_ISLAND + 0.055);
            if (prev) {
              // Ekran izdüşümü: sağ = x−y, aşağı = x+y. Ekranda (y yukarı) işaretli alan > 0 → saat yönünün tersi
              const ax = prev.x - prev.y;
              const ay = -(prev.x + prev.y);
              const bx = pose.x - pose.y;
              const by = -(pose.x + pose.y);
              const da = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
              expect(da).toBeGreaterThan(-1e-3);
              swept += da;
              expect(Math.hypot(pose.x - prev.x, pose.y - prev.y)).toBeLessThan(0.05);
            }
            prev = { ...pose };
          }
          expect(swept).toBeGreaterThan(0.3);
          // Giriş ve çıkış normal şeride oturur
          roundaboutPose(p, inD, 0, 0, 0, pose);
          expect(pose.x).toBeCloseTo(-0.5 * TRAFFIC_DIR_DX[inD] - lane * TRAFFIC_DIR_DY[inD], 6);
          expect(pose.y).toBeCloseTo(-0.5 * TRAFFIC_DIR_DY[inD] + lane * TRAFFIC_DIR_DX[inD], 6);
          roundaboutPose(p, inD, 0, 0, p.length, pose);
          expect(pose.x).toBeCloseTo(0.5 * TRAFFIC_DIR_DX[outD] - lane * TRAFFIC_DIR_DY[outD], 6);
          expect(pose.y).toBeCloseTo(0.5 * TRAFFIC_DIR_DY[outD] + lane * TRAFFIC_DIR_DX[outD], 6);
        }
      }
    }
  });

  it('giren araç halkada dönene yol verir', () => {
    const J = 5 * W + 5;
    const world: TrafficPlanWorld = {
      width: W,
      isJunction: (c) => c === J,
      signalAxis: () => -1,
      isRoundabout: (c) => c === J,
    };
    const base = { active: true, slot: 0, nextSlot: 0, halfLen: 0.18, waitTime: 0, endT: 2, ahead: [0, 0] };
    // Kuzeyden giren (yön 1, düz) araç batı girişinin önünden geçecek
    const ring: TrafficPlanAgent = { ...base, id: 1, from: J - W, to: J, dir: 1, nextDir: 1, prevDir: 1, t: 0.7, speed: 1, grantedPrev: true, ahead: [1, 1] };
    const enter: TrafficPlanAgent = { ...base, id: 2, from: J - 1, to: J, dir: 0, nextDir: 0, prevDir: 0, t: 0.23, speed: 0, grantedPrev: false };
    const out = createTrafficPlanOutput(2);
    const planner = new TrafficPlanner();
    planner.plan([ring, enter], world, out);
    expect(out.granted[1]).toBe(0);
    expect(out.free[1]).toBeLessThanOrEqual(0.011);
    // Batı çıkışından önce ayrılan araca (kuzeyden batıya, sağa dönüş) beklemeden girilir
    planner.plan([{ ...ring, nextDir: 2, ahead: [2, 2] }, enter], world, out);
    expect(out.granted[1]).toBe(1);
  });
});

describe('kutuyu kilitlememe', () => {
  it('çıkışta yer yoksa kavşağa girilmez; bitişik kavşakta zincirin tamamı aranır', () => {
    const J = 5 * W + 5;
    const J2 = J + 1;
    const world: TrafficPlanWorld = { width: W, isJunction: (c) => c === J || c === J2, signalAxis: () => -1, boxHalf: () => 0.245 };
    const base = { active: true, slot: 0, nextSlot: 0, halfLen: 0.18, waitTime: 0, endT: 2, speed: 0, grantedPrev: false };
    const me: TrafficPlanAgent = { ...base, id: 1, from: J - 1, to: J, dir: 0, nextDir: 0, prevDir: 0, t: 0.37, ahead: [0, 0, 0] };
    // İkinci kavşağın hemen çıkışında duran araç: ilk kavşağın çıkış kenarı boş olsa da girilmez
    const queued: TrafficPlanAgent = { ...base, id: 2, from: J2, to: J2 + 1, dir: 0, nextDir: -1, prevDir: 0, t: 0.45, endT: 0.46 };
    const planner = new TrafficPlanner();
    const out = createTrafficPlanOutput(2);
    planner.plan([me, queued], world, out);
    expect(out.granted[0]).toBe(0);
    expect(out.blocked[0]).toBe(3);
    planner.plan([me], world, out);
    expect(out.granted[0]).toBe(1);
  });
});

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

describe('bitişik kavşak kümeleri ağır yük altında', () => {
  const maps: Array<[string, string[]]> = [
    ['yan yana çift yol (her karo kavşak)', MESH],
    ['yel değirmeni (3×2 bitişik)', WINDMILL],
    ['merdiven (tek karo aralıklı)', LADDER],
    ['ardışık T kavşaklar', STAIR],
  ];
  const modes: Array<[string, Mode | ((c: number) => Mode)]> = [
    ['öncelikli', 'priority'],
    ['sinyalli', 'signal'],
    ['dönel', 'roundabout'],
    ['karışık', (c) => (['priority', 'signal', 'roundabout'] as const)[(c * 7) % 3]],
  ];
  for (const [mapName, rows] of maps) {
    for (const [modeName, mode] of modes) {
      it(`${mapName}, ${modeName}: akış sürer, kimse takılı kalmaz, araçlar üst üste binmez`, () => {
        const city = new MiniCity(rows, mode, 11);
        const ends = terminals(city).length >= 4 ? terminals(city) : edges(city, rows);
        expect(ends.length).toBeGreaterThanOrEqual(4);
        const rnd = lcg(99);
        const perWindow: number[] = [];
        let last = 0;
        const DT = 1 / 20;
        for (let f = 0; f < 20 * 240; f++) {
          // Her uçtan boş yer oldukça yeni araç: sürekli doygun talep
          if (f % 12 === 0) {
            for (const s of ends) {
              const g = ends[Math.floor(rnd() * ends.length)];
              if (g === s || city.cars.length > 90) continue;
              const path = city.route(s, g);
              if (path && path.length > 3) city.spawn(path, rnd() < 0.12 ? 0.28 : 0.18);
            }
          }
          city.step(DT);
          if ((f + 1) % (20 * 30) === 0) {
            perWindow.push(city.finished - last);
            last = city.finished;
          }
        }
        expect(Math.min(...perWindow), perWindow.join(',')).toBeGreaterThan(2);
        expect(city.maxStill).toBeLessThan(90);
        expect(city.minGap, city.overlap).toBeGreaterThan(0.09);
      }, 60_000);
    }
  }

  it('kapalı ağda hiçbir araç silinmeden dolaşım sürer', () => {
    // Sabit sayıda araç, varınca aynı yerden yeni hedef: kilitlenirse herkes durur
    const city = new MiniCity(LADDER, 'priority', 3);
    const ends = terminals(city);
    const rnd = lcg(5);
    let guard = 0;
    while (city.cars.length < 34 && guard++ < 4000) {
      const s = ends[Math.floor(rnd() * ends.length)];
      const g = ends[Math.floor(rnd() * ends.length)];
      const path = s === g ? null : city.route(s, g);
      if (!path) continue;
      const at = Math.floor(rnd() * Math.max(1, path.length - 4));
      city.spawn(path.slice(at));
    }
    const count = city.cars.length;
    expect(count).toBeGreaterThan(24);
    let moved = 0;
    for (let f = 0; f < 20 * 180; f++) {
      const before = city.finished;
      city.step(1 / 20);
      for (let k = before; k < city.finished; k++) moved++;
      // Varan aracın yerine uçtan yenisi
      for (let k = 0; k < 6 && city.cars.length < count; k++) {
        const s = ends[Math.floor(rnd() * ends.length)];
        const g = ends[Math.floor(rnd() * ends.length)];
        const path = s === g ? null : city.route(s, g);
        if (path) city.spawn(path);
      }
    }
    expect(moved).toBeGreaterThan(60);
    expect(city.maxStill).toBeLessThan(60);
  }, 60_000);
});
