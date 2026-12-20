import { describe, expect, it } from 'vitest';
import {
  TRAFFIC_MIN_GAP,
  TRAFFIC_STOP_DIST,
  TrafficPlanner,
  createTrafficPlanOutput,
  stepTrafficSpeed,
  trafficDirOf,
  trafficMovementsCompatible,
  trafficSignalAxis,
  trafficTurnOf,
  trafficVehiclePose,
  type TrafficPlanAgent,
  type TrafficPlanWorld,
  type TrafficPose,
} from '../src/modern/render/vehicleTraffic';

const W = 11;
const cell = (x: number, y: number) => y * W + x;

function agent(partial: Partial<TrafficPlanAgent>): TrafficPlanAgent {
  return {
    id: 1,
    active: true,
    from: 0,
    to: 1,
    dir: 0,
    nextDir: 0,
    prevDir: 0,
    slot: 0,
    nextSlot: 0,
    t: 0,
    halfLen: 0.18,
    speed: 0,
    waitTime: 0,
    grantedPrev: false,
    endT: 2,
    ...partial,
  };
}

const noJunctions: TrafficPlanWorld = { isJunction: () => false, signalAxis: () => -1 };

describe('araç trafiği: yön ve şerit geometrisi', () => {
  it('birim adımları yön koduna çevirir ve dönüş türünü sağdan akışa göre sınıflar', () => {
    expect(trafficDirOf(1, 0)).toBe(0);
    expect(trafficDirOf(0, 1)).toBe(1);
    expect(trafficDirOf(-1, 0)).toBe(2);
    expect(trafficDirOf(0, -1)).toBe(3);
    expect(trafficDirOf(1, 1)).toBe(-1);
    expect(trafficTurnOf(0, 0)).toBe(0);
    expect(trafficTurnOf(0, 1)).toBe(1); // +x yönünden +y'ye sağa dönüş
    expect(trafficTurnOf(0, 3)).toBe(3); // sola dönüş
    expect(trafficTurnOf(0, 2)).toBe(2);
  });

  it('karşılıklı akışlar ayrı sağ şeritlerde kalır ve dönüş yayı süreklidir', () => {
    const pose: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    // +x yönünde giden aracın sağı +y tarafıdır (ekranda aşağı-sol)
    trafficVehiclePose(2, 2, 0, 0.5, 0, 0, 0.155, 0.155, 0.155, 0.155, pose);
    expect(pose.y).toBeCloseTo(2.5 + 0.155, 5);
    trafficVehiclePose(3, 2, 2, 0.5, 2, 2, 0.155, 0.155, 0.155, 0.155, pose);
    expect(pose.y).toBeCloseTo(2.5 - 0.155, 5);

    // Kenar sonunda (t→1) ve sonraki kenar başında (t→0) aynı nokta: sıçrama yok
    const a: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    const b: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    trafficVehiclePose(2, 2, 0, 0.99999, 0, 1, 0.155, 0.155, 0.155, 0.155, a);
    trafficVehiclePose(3, 2, 1, 0, 0, 1, 0.155, 0.155, 0.155, 0.155, b);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(1e-3);
    // Dönüş ortasında teğet çapraz (yön sprite'ı yay ortasında değişir)
    expect(Math.abs(Math.abs(a.hx) - Math.abs(a.hy))).toBeLessThan(0.05);
    // Yay başında düz kenarla aynı nokta
    const s0: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    const s1: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    trafficVehiclePose(2, 2, 0, 0.56 - 1e-6, 0, 1, 0.155, 0.155, 0.155, 0.155, s0);
    trafficVehiclePose(2, 2, 0, 0.56 + 1e-6, 0, 1, 0.155, 0.155, 0.155, 0.155, s1);
    expect(Math.hypot(s0.x - s1.x, s0.y - s1.y)).toBeLessThan(1e-3);
  });

  it('kavşak hareket uyumluluğu: sola dönüş karşı akışı, dik akışlar birbirini keser', () => {
    expect(trafficMovementsCompatible(0, 0, 2, 2)).toBe(true); // karşılıklı düz
    expect(trafficMovementsCompatible(0, 3, 2, 2)).toBe(false); // sola dönüş vs karşı düz
    expect(trafficMovementsCompatible(0, 0, 1, 1)).toBe(false); // dik düz akışlar
    expect(trafficMovementsCompatible(0, 1, 1, 1)).toBe(false); // aynı çıkışa birleşme
    expect(trafficMovementsCompatible(0, 1, 3, 3)).toBe(true); // sağa dönüş + dik düz (farklı çıkış)
    expect(trafficMovementsCompatible(0, 1, 2, 3)).toBe(true); // iki sağa dönüş
    expect(trafficMovementsCompatible(0, 0, 0, 1)).toBe(true); // aynı yaklaşım
  });

  it('sinyal fazı iki ekseni tüm-kırmızı aralıklarla dönüşümlü açar', () => {
    expect(trafficSignalAxis(0, 5, 1, 0)).toBe(0);
    expect(trafficSignalAxis(5.5, 5, 1, 0)).toBe(2);
    expect(trafficSignalAxis(7, 5, 1, 0)).toBe(1);
    expect(trafficSignalAxis(11.5, 5, 1, 0)).toBe(2);
    expect(trafficSignalAxis(12.5, 5, 1, 0)).toBe(0);
  });
});

describe('araç trafiği: araç takibi ve kavşak kuyruğu', () => {
  it('aynı şeritte arkadaki araç öndekine asgari boşluk kadar yaklaşabilir', () => {
    const planner = new TrafficPlanner();
    const out = createTrafficPlanOutput(4);
    const agents = [
      agent({ id: 1, from: cell(1, 1), to: cell(2, 1), t: 0.7 }),
      agent({ id: 2, from: cell(1, 1), to: cell(2, 1), t: 0.2 }),
      // Karşı şeritteki araç engel sayılmaz
      agent({ id: 3, from: cell(2, 1), to: cell(1, 1), dir: 2, nextDir: 2, prevDir: 2, t: 0.6 }),
    ];
    planner.plan(agents, noJunctions, out);
    expect(out.free[1]).toBeCloseTo(0.7 - 0.2 - 0.36 - TRAFFIC_MIN_GAP, 6);
    expect(out.free[0]).toBeGreaterThan(1);
    // Önceki kenardaki araç, sonraki kenarın ilk aracını görür
    const agents2 = [
      agent({ id: 1, from: cell(2, 1), to: cell(3, 1), t: 0.1 }),
      agent({ id: 2, from: cell(1, 1), to: cell(2, 1), t: 0.8 }),
    ];
    planner.plan(agents2, noJunctions, out);
    expect(out.free[1]).toBeCloseTo(1 - 0.8 + 0.1 - 0.36 - TRAFFIC_MIN_GAP, 6);
    // Varış yapan araç da (sonraki kenarı yok) önündeki hücreden çıkan araca çarpmaz
    const agents3 = [
      agent({ id: 1, from: cell(2, 1), to: cell(3, 1), t: 0.05 }),
      agent({ id: 2, from: cell(1, 1), to: cell(2, 1), t: 0.7, nextDir: -1, endT: 0.85 }),
    ];
    planner.plan(agents3, noJunctions, out);
    expect(out.free[1]).toBeCloseTo(1 - 0.7 + 0.05 - 0.36 - TRAFFIC_MIN_GAP, 6);
  });

  it('hız adımı serbest mesafeyi asla aşmaz', () => {
    const st = { speed: 0, advance: 0 };
    stepTrafficSpeed(3, 3, 0.05, 0.1, st);
    expect(st.advance).toBeLessThanOrEqual(0.05);
    stepTrafficSpeed(0, 2, 5, 0.1, st);
    expect(st.speed).toBeGreaterThan(0);
    expect(st.speed).toBeLessThanOrEqual(2);
    stepTrafficSpeed(2, 2, -0.2, 0.1, st);
    expect(st.advance).toBe(0);
  });

  it('dik yönlerden aynı anda gelen iki araçtan yalnız biri kavşağa girer, diğeri dur çizgisinde bekler', () => {
    const J = cell(5, 5);
    const world: TrafficPlanWorld = { isJunction: (c) => c === J, signalAxis: () => -1 };
    const planner = new TrafficPlanner();
    const out = createTrafficPlanOutput(4);
    const stopT = 1 - TRAFFIC_STOP_DIST - 0.18;
    const agents = [
      agent({ id: 1, from: cell(4, 5), to: J, dir: 0, nextDir: 0, t: stopT - 0.01 }),
      agent({ id: 2, from: cell(5, 4), to: J, dir: 1, nextDir: 1, prevDir: 1, t: stopT - 0.02 }),
    ];
    planner.plan(agents, world, out);
    expect(out.requesting[0]).toBe(1);
    expect(out.requesting[1]).toBe(1);
    expect(out.granted[0] + out.granted[1]).toBe(1);
    const waiting = out.granted[0] ? 1 : 0;
    expect(out.free[waiting]).toBeLessThanOrEqual(0.02 + 1e-9);
  });

  it('kırmızı ışıkta bekler, yeşilde geçer', () => {
    const J = cell(5, 5);
    let axis = 1;
    const world: TrafficPlanWorld = { isJunction: (c) => c === J, signalAxis: () => axis };
    const planner = new TrafficPlanner();
    const out = createTrafficPlanOutput(2);
    const agents = [agent({ id: 1, from: cell(4, 5), to: J, dir: 0, nextDir: 0, t: 0.3 })];
    planner.plan(agents, world, out);
    expect(out.granted[0]).toBe(0);
    expect(out.free[0]).toBeCloseTo(1 - TRAFFIC_STOP_DIST - 0.18 - 0.3, 6);
    axis = 0;
    planner.plan(agents, world, out);
    expect(out.granted[0]).toBe(1);
  });

  it.each([
    ['öncelik (sinyalsiz)', false],
    ['sinyalli', true],
  ])('dört yönlü kavşak simülasyonu (%s): çakışma yok, kilitlenme yok, araçlar akar', (_label, signal) => {
    // + şeklinde iki yol: y=5 satırı ve x=5 sütunu, kesişim (5,5)
    const J = cell(5, 5);
    let clock = 0;
    const world: TrafficPlanWorld = {
      isJunction: (c) => c === J,
      signalAxis: () => (signal ? trafficSignalAxis(clock, 5, 1.2, 0) : -1),
    };
    type Node = { x: number; y: number };
    const line = (x0: number, y0: number, x1: number, y1: number): Node[] => {
      const out: Node[] = [];
      let x = x0;
      let y = y0;
      out.push({ x, y });
      while (x !== x1 || y !== y1) {
        x += Math.sign(x1 - x);
        y += Math.sign(y1 - y);
        out.push({ x, y });
      }
      return out;
    };
    const join = (a: Node[], b: Node[]) => a.concat(b.slice(1));
    const routes: Node[][] = [
      line(0, 5, 10, 5), // doğu düz
      line(10, 5, 0, 5), // batı düz
      line(5, 0, 5, 10), // güney düz
      line(5, 10, 5, 0), // kuzey düz
      join(line(0, 5, 5, 5), line(5, 5, 5, 10)), // sağa dönüş
      join(line(0, 5, 5, 5), line(5, 5, 5, 0)), // sola dönüş
      join(line(10, 5, 5, 5), line(5, 5, 5, 10)), // sola dönüş
      join(line(5, 10, 5, 5), line(5, 5, 10, 5)), // sağa dönüş
    ];
    interface SimCar {
      a: TrafficPlanAgent;
      path: Node[];
      idx: number;
      vel: number;
    }
    const cars: SimCar[] = [];
    let nextId = 1;
    let finished = 0;
    const planner = new TrafficPlanner();
    const out = createTrafficPlanOutput(64);
    const step = { speed: 0, advance: 0 };
    const pose: TrafficPose = { x: 0, y: 0, hx: 0, hy: 0 };
    const dt = 1 / 30;
    let minDist = Infinity;
    const syncCar = (c: SimCar) => {
      const p0 = c.path[c.idx];
      const p1 = c.path[c.idx + 1];
      const p2 = c.path[c.idx + 2];
      c.a.from = cell(p0.x, p0.y);
      c.a.to = cell(p1.x, p1.y);
      c.a.dir = trafficDirOf(p1.x - p0.x, p1.y - p0.y);
      c.a.nextDir = p2 ? trafficDirOf(p2.x - p1.x, p2.y - p1.y) : -1;
      c.a.endT = p2 ? 2 : 0.85;
    };

    for (let frame = 0; frame < 30 * 90; frame++) {
      // Her rotanın başında yer varsa yeni araç doğur
      if (frame % 20 === 0) {
        for (let r = 0; r < routes.length; r++) {
          const path = routes[(r + frame) % routes.length];
          const from = cell(path[0].x, path[0].y);
          const blocked = cars.some((c) => c.a.from === from && c.a.t < 0.2 + 0.36 + 0.2);
          if (blocked || cars.length >= 60) continue;
          const c: SimCar = {
            a: agent({ id: nextId++, t: 0.2, prevDir: -1 }),
            path,
            idx: 0,
            vel: 0,
          };
          syncCar(c);
          cars.push(c);
        }
      }
      clock += dt;
      const agents = cars.map((c) => c.a);
      planner.plan(agents, world, out);
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        stepTrafficSpeed(c.vel, 1.8, out.free[i], dt, step);
        c.vel = step.speed;
        c.a.speed = step.speed;
        c.a.t += step.advance;
        if (out.requesting[i] && !out.granted[i]) c.a.waitTime += dt;
        else if (out.committed[i] || !out.requesting[i]) c.a.waitTime = 0;
        c.a.grantedPrev = out.granted[i] === 1 || out.committed[i] === 1;
        while (c.a.t >= 1 && c.idx + 2 < c.path.length) {
          c.a.t -= 1;
          c.a.prevDir = c.a.dir;
          c.idx++;
          syncCar(c);
        }
      }
      for (let i = cars.length - 1; i >= 0; i--) {
        if (cars[i].a.t >= cars[i].a.endT) {
          cars.splice(i, 1);
          finished++;
        }
      }
      // Görsel çakışma denetimi: tüm araç çiftleri arasında merkezler arası mesafe
      const pts = cars.map((c) => {
        const p0 = c.path[c.idx];
        trafficVehiclePose(p0.x, p0.y, c.a.dir, c.a.t, c.a.prevDir, c.a.nextDir, 0.155, 0.155, 0.155, 0.155, pose);
        return { x: pose.x, y: pose.y };
      });
      for (let i = 0; i < pts.length; i++) {
        for (let k = i + 1; k < pts.length; k++) {
          const d = Math.hypot(pts[i].x - pts[k].x, pts[i].y - pts[k].y);
          if (d < minDist) minDist = d;
        }
      }
    }
    // Araç boyu 0.36: iki merkez 0.3'ten yakınsa gövdeler üst üste biner
    expect(minDist).toBeGreaterThan(0.3);
    // Kilitlenme yok: 90 saniyede çok sayıda araç kavşaktan geçip varır
    expect(finished).toBeGreaterThan(signal ? 40 : 60);
  });
});
