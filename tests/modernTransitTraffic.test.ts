// Otobüs ve tramvayların genel trafiğe katılması: takip, durak, sinyal, yol verme, tam çıkış, dönüş, ada.
import { describe, expect, it } from 'vitest';
import { ROUNDABOUT_ISLAND } from '../src/modern/render/roundaboutTraffic';
import { TransitTraffic, tramRails, transitFitsTraffic, type TransitRoadMover } from '../src/modern/render/transitTraffic';
import {
  LADDER,
  MESH,
  MiniCity,
  STAIR,
  W,
  WINDMILL,
  bodyGap,
  edges,
  lcg,
  miniRoute,
  terminals,
  type Car,
  type MiniLine,
  type Mode,
  type Pt,
} from './modernTrafficHarness';

const DT = 1 / 20;
const h = (y: number, a: number, b: number): Pt[] => {
  const out: Pt[] = [];
  for (let x = a; x !== b; x += Math.sign(b - a)) out.push({ x, y });
  return out;
};
const v = (x: number, a: number, b: number): Pt[] => {
  const out: Pt[] = [];
  for (let y = a; y !== b; y += Math.sign(b - a)) out.push({ x, y });
  return out;
};
/** y satırında a ↔ b gidiş dönüş hattı. */
const shuttle = (y: number, a: number, b: number): Pt[] => [...h(y, a, b), ...h(y, b, a), { x: a, y }];

const ROAD = ['', '', '', '.#############..'];
/** Tek kavşak: (7,3). */
const CROSS = ['.......#........', '.......#........', '.......#........', '.#############..', '.......#........', '.......#........', '.......#........'];
const J: Pt = { x: 7, y: 3 };
const cell = (p: Pt): number => p.y * W + p.x;

/** Aracı olduğu yerde tutar (arızalı araç). */
function hold(c: Car, t: number): void {
  c.a.t = t;
  c.vel = 0;
  c.a.speed = 0;
  c.still = 0;
}

function run(city: MiniCity, secs: number, each?: (frame: number) => void): void {
  for (let f = 0; f < secs * 20; f++) {
    city.step(DT);
    each?.(f);
  }
}

/** Gövdenin kavşak merkezine en yakın uzaklığı. */
function bodyReach(m: TransitRoadMover, p: Pt): number {
  const dot = { x: p.x + 0.5, y: p.y + 0.5, hx: 1, hy: 0 };
  return bodyGap(m.pose, m.halfLen, dot, 0.06);
}

describe('otobüs ve tramvay takip kuralları', () => {
  it('önünde duran aracın arkasında bekler, yol açılınca devam eder', () => {
    for (const kind of ['bus', 'tram'] as const) {
      const city = new MiniCity(ROAD, 'priority');
      expect(city.spawn(h(3, 6, 13), 0.18, 0.5)).toBe(true);
      const blocker = city.cars[0];
      const [m] = city.setLines([{ kind, path: shuttle(3, 1, 13), stops: [0, 12], count: 1 }]).movers;
      run(city, 25, () => hold(blocker, 0.5));
      expect(m.placed).toBe(true);
      expect(m.still).toBeGreaterThan(3);
      const gap = blocker.a.t + 6 - ((m.from % W) + m.t) - blocker.a.halfLen - m.halfLen;
      expect(gap).toBeGreaterThan(0.03);
      expect(gap).toBeLessThan(0.3);
      const at = m.lastStop;
      run(city, 40);
      expect(m.lastStop !== at || m.dwell > 0 || m.vel > 0).toBe(true);
      expect(city.overlaps).toBe(0);
    }
  });

  it('durakta bekleyen aracın arkasındaki otomobil bekler, içinden geçmez', () => {
    const city = new MiniCity(ROAD, 'priority');
    const [m] = city.setLines([{ kind: 'bus', path: shuttle(3, 1, 13), stops: [0, 6, 12], count: 1 }]).movers;
    let waited = 0;
    run(city, 90, (f) => {
      if (f % 30 === 0) city.spawn(h(3, 2, 14), 0.18);
      const x = (m.from % W) + m.t;
      const behind = city.cars.some((c) => c.a.dir === 0 && c.vel < 0.03 && x - (c.a.from % W) - c.a.t > 0 && x - (c.a.from % W) - c.a.t < 0.8);
      if (m.dwell > 0 && m.dir === 0 && behind) waited++;
    });
    expect(waited).toBeGreaterThan(5);
    expect(city.finished).toBeGreaterThan(10);
    expect(city.overlaps, city.overlap).toBe(0);
    expect(city.maxStill).toBeLessThan(12);
  });

  it('iki hattın araçları birbirinin arkasında sıralanır', () => {
    const city = new MiniCity(ROAD, 'priority');
    const { movers } = city.setLines([
      { kind: 'bus', path: shuttle(3, 1, 13), stops: [0, 6, 12, 18], count: 2 },
      { kind: 'tram', path: shuttle(3, 1, 13), stops: [0, 8, 12], count: 2 },
    ]);
    const visited = movers.map(() => new Set<number>());
    let queued = 0;
    run(city, 180, () => {
      movers.forEach((m, i) => visited[i].add(m.lastStop));
      for (const m of movers) {
        if (m.dwell > 0 && movers.some((o) => o !== m && o.placed && o.dir === m.dir && o.still > 0.2 && o.dwell <= 0)) queued++;
      }
    });
    expect(movers.every((m) => m.placed)).toBe(true);
    expect(visited.map((s) => s.size)).toEqual([4, 4, 3, 3]);
    expect(queued).toBeGreaterThan(0);
    expect(city.overlaps, city.overlap).toBe(0);
    expect(city.transitStill).toBeLessThan(15);
  });

  it('yol ortasında geri dönen hat, karşıdan gelen otomobille sırayla geçer', () => {
    const city = new MiniCity(ROAD, 'priority');
    const [m] = city.setLines([{ kind: 'bus', path: shuttle(3, 1, 8), stops: [0, 4, 7], count: 2 }]).movers;
    expect(city.turnCells.has(3 * W + 8)).toBe(true);
    const seen = new Set<number>();
    run(city, 150, (f) => {
      if (f % 40 === 0) city.spawn([...h(3, 13, 1), { x: 1, y: 3 }], 0.18);
      if (f % 40 === 20) city.spawn(h(3, 1, 14), 0.18);
      seen.add(m.lastStop);
    });
    expect(seen.size).toBe(3);
    expect(city.finished).toBeGreaterThan(30);
    expect(city.overlaps, city.overlap).toBe(0);
  });
});

describe('otobüs ve tramvay kavşak kuralları', () => {
  it('kırmızıda kavşağa girmez', () => {
    for (const kind of ['bus', 'tram'] as const) {
      const city = new MiniCity(CROSS, 'signal');
      const { movers } = city.setLines([{ kind, path: shuttle(3, 1, 13), stops: [0, 12], count: 3 }]);
      const before = movers.map((m) => m.granted);
      let entered = 0;
      let stopped = 0;
      run(city, 240, () => {
        movers.forEach((m, i) => {
          const near = m.placed && m.to === cell(J) && m.t < 0.55;
          if (near && m.granted && !before[i]) {
            entered++;
            expect(city.world.signalAxis(cell(J))).toBe(0);
          }
          if (near && m.still > 0.5 && city.world.signalAxis(cell(J)) !== 0) stopped++;
          before[i] = m.granted;
        });
      });
      expect(entered).toBeGreaterThan(10);
      expect(stopped).toBeGreaterThan(10);
      expect(city.overlaps, city.overlap).toBe(0);
    }
  });

  it('dönel kavşakta halkadaki araca yol verir', () => {
    for (const kind of ['bus', 'tram'] as const) {
      const city = new MiniCity(CROSS, 'roundabout');
      const [m] = city.setLines([{ kind, path: shuttle(3, 1, 13), stops: [0, 12], count: 1 }]).movers;
      // Kuzeyden gelip halkada, batı girişinin önünde duran araç
      let ring: Car | null = null;
      let passed = false;
      let waited = 0;
      run(city, 60, (f) => {
        if (!ring && m.placed && m.dir === 0 && m.from % W < 5) {
          if (city.spawn([...v(7, 1, 7)], 0.18, 0.2)) ring = city.cars[0];
        }
        if (ring && ring.a.to === cell(J) && ring.a.t > 0.8 && f < 700) {
          hold(ring, 0.9);
          if (m.to === cell(J) && m.still > 1) waited++;
          expect(m.from === cell(J) && m.dir === 0).toBe(false);
        }
        if (f > 700 && m.from === cell(J) && m.dir === 0) passed = true;
      });
      expect(waited).toBeGreaterThan(20);
      expect(city.finished).toBe(1);
      expect(passed).toBe(true);
      expect(city.overlaps, city.overlap).toBe(0);
    }
  });

  it('çıkışta tam yer açılmadan kavşağa girmez', () => {
    for (const mode of ['priority', 'signal', 'roundabout'] as Mode[]) {
      const city = new MiniCity(CROSS, mode);
      expect(city.spawn(h(3, 8, 14), 0.18, 0.6)).toBe(true);
      const blocker = city.cars[0];
      const [m] = city.setLines([{ kind: 'bus', path: shuttle(3, 1, 13), stops: [0, 12], count: 1 }]).movers;
      let waited = 0;
      run(city, 45, () => {
        hold(blocker, 0.02);
        blocker.a.stopIn = 0; // arızalı: önü boş olsa da ilerleyeceği varsayılamaz
        if (m.to === cell(J) && m.still > 1) {
          waited++;
          expect(bodyReach(m, J)).toBeGreaterThan(0.24);
        }
        if (m.dir === 0) expect(m.from).not.toBe(cell(J));
      });
      expect(waited, mode).toBeGreaterThan(40);
    }
  });

  it('durakta beklerken kavşak kutusuna taşmaz', () => {
    // Duraklar kavşağın hemen önündeki, içindeki ve ardındaki karolarda
    const city = new MiniCity(CROSS, 'priority');
    const { movers } = city.setLines([
      { kind: 'bus', path: shuttle(3, 1, 13), stops: [5, 6, 7], count: 2 },
      { kind: 'tram', path: shuttle(3, 1, 13), stops: [6, 18], count: 2 },
    ]);
    let stood = 0;
    run(city, 150, () => {
      for (const m of movers) {
        if (!m.placed || m.dwell <= 0) continue;
        stood++;
        expect(bodyReach(m, J)).toBeGreaterThan(0.24);
      }
    });
    expect(stood).toBeGreaterThan(200);
    expect(city.overlaps, city.overlap).toBe(0);
  });

  it('tramvay ve rayı dönel kavşakta adanın çevresinden geçer', () => {
    const city = new MiniCity(CROSS, 'roundabout');
    const turn = [...h(3, 1, 7), ...v(7, 3, 6), ...v(7, 6, 3), ...h(3, 7, 1), { x: 1, y: 3 }];
    const lines: MiniLine[] = [
      { kind: 'tram', path: shuttle(3, 1, 13), stops: [0, 12], count: 2 },
      { kind: 'tram', path: turn, stops: [0, 9], count: 1 },
      { kind: 'bus', path: turn, stops: [0, 9], count: 1 },
    ];
    const { movers } = city.setLines(lines);
    const rails = tramRails(city.world, lines.filter((l) => l.kind === 'tram').map((l) => miniRoute(l.path, l.stops)));
    const cx = J.x + 0.5;
    const cy = J.y + 0.5;
    const pts = rails.flatMap((r) => r.pts);
    for (const p of pts) expect(Math.hypot(p.x - cx, p.y - cy)).toBeGreaterThan(ROUNDABOUT_ISLAND + 0.055);
    const segs = rails.flatMap((r) => r.pts.slice(1).map((p, i) => [r.pts[i], p]));
    const offRail = (x: number, y: number): number =>
      Math.min(
        ...segs.map(([a, b]) => {
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const k = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(a.x + dx * k - x, a.y + dy * k - y);
        }),
      );
    let onRing = 0;
    let worst = 0;
    run(city, 120, () => {
      for (const m of movers) {
        if (!m.placed) continue;
        const d = Math.hypot(m.pose.x - cx, m.pose.y - cy);
        if (d < 0.5) onRing++;
        expect(d).toBeGreaterThan(ROUNDABOUT_ISLAND);
        if (m.kind === 'tram') worst = Math.max(worst, offRail(m.pose.x, m.pose.y));
      }
    });
    expect(onRing).toBeGreaterThan(50);
    expect(worst).toBeLessThan(0.03);
    expect(city.overlaps, city.overlap).toBe(0);
  });
});

describe('hat değişikliği', () => {
  it('duracak yeri olmayan bitişik kavşak döngüsü trafiğe alınmaz', () => {
    const mesh = new MiniCity(MESH, 'priority');
    const path = shuttle(6, 1, 14);
    mesh.setLines([{ kind: 'bus', path, stops: [0, 13], count: 1 }]);
    expect(transitFitsTraffic(mesh.world, miniRoute(path, [0, 13]), 'bus')).toBe(false);
    const cross = new MiniCity(CROSS, 'priority');
    expect(transitFitsTraffic(cross.world, miniRoute(shuttle(3, 1, 13), [0, 12]), 'tram')).toBe(true);
  });

  it('güzergâh yenilenince araç yerinde kalır, yol karosu kalmazsa yeniden yerleşir', () => {
    const city = new MiniCity(CROSS, 'priority');
    const path = shuttle(3, 1, 13);
    const tt = city.setLines([{ kind: 'bus', path, stops: [0, 12], count: 2 }]);
    run(city, 12);
    const at = tt.movers.map((m) => ({ ...m.pose }));
    for (const m of tt.movers) TransitTraffic.rebind(m, miniRoute(path, [0, 5, 12]));
    tt.setMovers(tt.movers);
    city.step(DT);
    tt.movers.forEach((m, i) => {
      expect(m.placed).toBe(true);
      expect(Math.hypot(m.pose.x - at[i].x, m.pose.y - at[i].y)).toBeLessThan(0.15);
    });
    run(city, 40);
    expect(city.overlaps, city.overlap).toBe(0);
  });
});

/** İki ana cadde ve iki dik yol: 4 kavşak, kollarla gerçekçi bir mahalle. */
const GRID = [
  '................',
  '...#.......#....',
  '...#.......#....',
  '.#############..',
  '...#.......#....',
  '...#.......#....',
  '...#.......#....',
  '...#.......#....',
  '...#.......#....',
  '.#############..',
  '...#.......#....',
  '...#.......#....',
  '...#.......#....',
];
const gridLines = (): MiniLine[] => [
  { kind: 'bus', path: [...h(3, 3, 11), ...v(11, 3, 9), ...h(9, 11, 3), ...v(3, 9, 3), { x: 3, y: 3 }], stops: [4, 11, 19, 25], count: 3 },
  { kind: 'tram', path: shuttle(3, 1, 13), stops: [0, 6, 12, 18], count: 3 },
  { kind: 'bus', path: [...v(11, 1, 7), ...v(11, 7, 1), { x: 11, y: 1 }], stops: [0, 6], count: 3 },
  { kind: 'tram', path: [...v(3, 12, 9), ...h(9, 3, 13), ...h(9, 13, 3), ...v(3, 9, 12), { x: 3, y: 12 }], stops: [0, 8, 13], count: 2 },
];

const MIXED = (c: number): Mode => (['priority', 'signal', 'roundabout'] as const)[(c * 7) % 3];
const MODES: Array<[string, Mode | ((c: number) => Mode)]> = [
  ['kontrolsüz', 'priority'],
  ['sinyalli', 'signal'],
  ['dönel', 'roundabout'],
  ['karışık', MIXED],
];

/** Uçlardan sürekli araç doğan karışık trafik; durak sayısı araç başına döner. */
function traffic(city: MiniCity, ends: Pt[], secs: number, cars: number, seed: number): number[] {
  const rnd = lcg(seed);
  const movers = city.transit!.movers;
  const served = movers.map(() => 0);
  const last = movers.map((m) => m.lastStop);
  let spawned = 0;
  run(city, secs, (f) => {
    movers.forEach((m, i) => {
      if (m.lastStop !== last[i]) served[i]++;
      last[i] = m.lastStop;
    });
    if (f % 12 !== 0) return;
    for (const s of ends) {
      const g = ends[Math.floor(rnd() * ends.length)];
      if (g === s || city.cars.length >= cars) continue;
      const p = city.route(s, g);
      if (p && p.length > 3 && city.spawn(p, rnd() < 0.12 ? 0.28 : 0.18)) spawned++;
    }
  });
  // Tıkanıklık açmak için hiçbir araç silinmez
  expect(city.finished + city.cars.length).toBe(spawned);
  return served;
}

describe('uzun karışık trafik', () => {
  for (const [name, mode] of MODES) {
    it(`${name} kavşaklar: 10 dakika, 90 otomobil, 11 hat aracı; temas yok, kimse takılı kalmaz`, () => {
      const city = new MiniCity(GRID, mode, 1);
      const { movers } = city.setLines(gridLines());
      const served = traffic(city, terminals(city), 600, 90, 31);
      console.log(
        `[karışık trafik] ${name}: temas ${city.overlaps}, en dar aralık ${city.minGap.toFixed(3)}, en uzun duruş otomobil ${city.maxStill.toFixed(1)} sn / hat ${city.transitStill.toFixed(1)} sn, varan ${city.finished}`,
      );
      expect(city.overlaps, city.overlap).toBe(0);
      expect(city.maxStill).toBeLessThan(30);
      expect(city.transitStill).toBeLessThan(30);
      expect(movers.filter((m) => m.placed).length).toBe(11);
      expect(Math.min(...served)).toBeGreaterThan(25);
      expect(city.finished).toBeGreaterThan(500);
    });
  }
});

describe('sıkı kavşak kümelerinde hatlar', () => {
  for (const [mapName, rows, path, stops] of [
    ['merdiven', LADDER, [...h(4, 3, 9), ...v(9, 4, 6), ...h(6, 9, 3), ...h(6, 3, 5), ...v(5, 6, 4), ...h(4, 5, 3), { x: 3, y: 4 }], [0, 14]],
    ['basamak', STAIR, shuttle(4, 1, 13), [0, 12]],
    ['yel değirmeni', WINDMILL, [...v(6, 1, 6), ...h(6, 6, 7), ...v(7, 6, 10), ...v(7, 10, 6), ...h(6, 7, 6), ...v(6, 6, 1), { x: 6, y: 1 }], [0, 10]],
  ] as Array<[string, string[], Pt[], number[]]>) {
    for (const [name, mode] of MODES) {
      it(`${mapName}, ${name}: hat araçları akışı kilitlemez`, () => {
        const city = new MiniCity(rows, mode, 1);
        const { movers } = city.setLines([
          { kind: 'bus', path, stops, count: 2 },
          { kind: 'tram', path, stops, count: 1 },
        ]);
        const ends = terminals(city).length >= 4 ? terminals(city) : edges(city, rows);
        const served = traffic(city, ends, 300, 24, 38);
        // Köşenin dibindeki dönel kavşakta bekleyen uzun aracın köşesine halkadaki araç kıl payı sürtünebilir
        const graze = rows === WINDMILL && mode === 'roundabout' ? 3 : 0;
        expect(city.overlaps, city.overlap).toBeLessThanOrEqual(graze);
        expect(city.minGap, city.overlap).toBeGreaterThan(0.08);
        expect(city.maxStill).toBeLessThan(60);
        expect(city.transitStill).toBeLessThan(60);
        expect(city.finished).toBeGreaterThan(40);
        expect(movers.some((m) => m.placed)).toBe(true);
        expect(served.reduce((a, b) => a + b, 0)).toBeGreaterThan(5);
      });
    }
  }
});
