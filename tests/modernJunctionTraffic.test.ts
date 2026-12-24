import { describe, expect, it } from 'vitest';
import {
  TRAFFIC_DIR_DX,
  TRAFFIC_DIR_DY,
  TrafficPlanner,
  createTrafficPlanOutput,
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
import { LADDER, MESH, MiniCity, STAIR, W, WINDMILL, edges, lcg, terminals, type Mode } from './modernTrafficHarness';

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
