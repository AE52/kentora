// Kentora — Pixi'den bağımsız araç trafiği çekirdeği:
//  - Şerit başına (hücre × yön × alt-şerit) kovalama ile O(n log n) araç takibi (car-following)
//  - Kavşakta dur çizgisinde kuyruk + uyumlu hareket / sinyal fazı ile tek tek geçiş hakkı
//  - Sağdan akan trafik için şerit ofseti ve dönüşlerde Bezier yay geometrisi
// Bu dosya saf TypeScript'tir; vitest ile doğrudan test edilir.

/** 0:+x (ekranda GD/SE), 1:+y (GB/SW), 2:-x (KB/NW), 3:-y (KD/NE) */
export const TRAFFIC_DIR_DX: readonly number[] = [1, 0, -1, 0];
export const TRAFFIC_DIR_DY: readonly number[] = [0, 1, 0, -1];

/** İki araç arasında tampon-tampon bırakılan asgari boşluk (hücre birimi). */
export const TRAFFIC_MIN_GAP = 0.07;
/** Kavşak merkezinden dur çizgisine (ön tampon) uzaklık — yaya geçidinin hemen dışı. */
export const TRAFFIC_STOP_DIST = 0.44;
/** Kavşak kutusunun yarı genişliği: arka tampon bunu geçince kutu boşalmış sayılır. */
export const TRAFFIC_BOX_HALF = 0.34;
/** Dur çizgisine bu mesafeden yakın kuyruk başı araçlar geçiş hakkı ister. */
export const TRAFFIC_REQUEST_ZONE = 0.9;
/** Bu süreden uzun bekleyen ve reddedilen araç, çelişen yeni girişleri durdurur (açlık önleme). */
export const TRAFFIC_YIELD_WAIT = 3.5;
export const TRAFFIC_DECEL = 7.5;
export const TRAFFIC_ACCEL = 3.2;
/** Dönüş yayının kavşak merkezine göre başlangıç/bitiş uzaklığı. */
export const TRAFFIC_TURN_RADIUS = 0.44;

export function trafficDirOf(dx: number, dy: number): number {
  if (dx === 1 && dy === 0) return 0;
  if (dx === 0 && dy === 1) return 1;
  if (dx === -1 && dy === 0) return 2;
  if (dx === 0 && dy === -1) return 3;
  return -1;
}

/** 0: düz, 1: sağa dönüş, 2: U dönüşü, 3: sola dönüş (sağdan akan trafik). */
export function trafficTurnOf(inDir: number, outDir: number): number {
  return (outDir - inDir) & 3;
}

/**
 * Aynı kavşak kutusunda aynı anda bulunabilecek iki hareket uyumlu mu?
 * Sağdan akan trafik: sağa dönüşler köşede kısa yay çizer, sola dönüşler merkezden geçer.
 */
export function trafficMovementsCompatible(aIn: number, aOut: number, bIn: number, bOut: number): boolean {
  if (aIn === bIn) return true; // Aynı yaklaşım: araç takibi aralığı korur
  if (aOut === bOut) return false; // Farklı yaklaşımdan aynı çıkışa birleşme
  const ta = (aOut - aIn) & 3;
  const tb = (bOut - bIn) & 3;
  if (ta === 2 || tb === 2) return false;
  if (((aIn - bIn) & 3) === 2) {
    // Karşılıklı yaklaşımlar: sola dönüş karşı akışı keser
    return ta !== 3 && tb !== 3;
  }
  // Dik yaklaşımlar: yalnız sağa dönüş + (düz | sağa dönüş) çakışmaz
  return (ta === 1 && (tb === 0 || tb === 1)) || (tb === 1 && ta === 0);
}

/** Sinyalli kavşakta o anki yeşil eksen: 0 = x ekseni, 1 = y ekseni, 2 = tüm yönler kırmızı. */
export function trafficSignalAxis(time: number, greenSec: number, allRedSec: number, offset: number): number {
  const cycle = 2 * (greenSec + allRedSec);
  let p = (time + offset) % cycle;
  if (p < 0) p += cycle;
  if (p < greenSec) return 0;
  if (p < greenSec + allRedSec) return 2;
  if (p < 2 * greenSec + allRedSec) return 1;
  return 2;
}

export interface TrafficPlanAgent {
  id: number;
  /** false ise (park/beklemede) planlamaya katılmaz. */
  active: boolean;
  /** Bulunulan kenarın başlangıç ve bitiş hücre indeksi (y*w+x). */
  from: number;
  to: number;
  dir: number;
  /** Sonraki kenarın yönü (-1: rota bu kenarda bitiyor). */
  nextDir: number;
  /** Önceki kenarın yönü (-1: yeni doğmuş). */
  prevDir: number;
  slot: number;
  nextSlot: number;
  t: number;
  halfLen: number;
  speed: number;
  waitTime: number;
  grantedPrev: boolean;
  /** Varış noktası (t); 1'den küçükse araç bu kenarda bu noktada kaybolur. */
  endT: number;
}

export interface TrafficPlanWorld {
  isJunction(cell: number): boolean;
  /** -1: sinyal yok, 0/1: yeşil eksen, 2: tüm yönler kırmızı. */
  signalAxis(cell: number): number;
  /** İsteğe bağlı: kavşağın çakışma kutusu yarı genişliği (dar yolda daha küçük → daha yüksek kapasite). */
  boxHalf?(cell: number): number;
}

export interface TrafficPlanOutput {
  /** Aracın bu karede ilerleyebileceği azami mesafe (hücre). */
  free: Float64Array;
  granted: Uint8Array;
  requesting: Uint8Array;
  committed: Uint8Array;
}

export function trafficEdgeKey(from: number, dir: number, slot: number): number {
  return (from * 4 + dir) * 2 + slot;
}

interface JunctionMove {
  idx: number;
  inDir: number;
  outDir: number;
}

interface JunctionRequest extends JunctionMove {
  wait: number;
  stopFree: number;
  id: number;
}

const FREE_ROAD = 9;
/**
 * Sağa dönüş yayı köşeyi keser: t ekseninde 2R süren yay gerçekte çok daha kısadır.
 * Takip mesafesinden bu kısalma kadar düşülür (aksi halde dönüşte araçlar iç içe geçer).
 */
const RIGHT_TURN_SHORTFALL = 0.62;

function rightArcShortfall(f: number, l: number, center: number, isRight: boolean): number {
  if (!isRight) return 0;
  const lo = Math.max(f, center - TRAFFIC_TURN_RADIUS);
  const hi = Math.min(l, center + TRAFFIC_TURN_RADIUS);
  return hi > lo ? (hi - lo) * RIGHT_TURN_SHORTFALL : 0;
}

function isRightTurn(inDir: number, outDir: number): boolean {
  return inDir >= 0 && outDir >= 0 && ((outDir - inDir) & 3) === 1;
}

export function createTrafficPlanOutput(n: number): TrafficPlanOutput {
  return {
    free: new Float64Array(n),
    granted: new Uint8Array(n),
    requesting: new Uint8Array(n),
    committed: new Uint8Array(n),
  };
}

/**
 * Her kare çağrılan durumsuz planlayıcı: konumlardan şerit kovaları, kavşak işgalcileri ve
 * geçiş hakları yeniden hesaplanır (sızıntı yapan rezervasyon yok).
 */
export class TrafficPlanner {
  private buckets = new Map<number, number[]>();
  private occupants = new Map<number, JunctionMove[]>();
  private requests = new Map<number, JunctionRequest[]>();

  plan(agents: readonly TrafficPlanAgent[], world: TrafficPlanWorld, out: TrafficPlanOutput): void {
    const n = agents.length;
    const { free, granted, requesting, committed } = out;
    const buckets = this.buckets;
    const occupants = this.occupants;
    const requests = this.requests;
    buckets.clear();
    occupants.clear();
    requests.clear();

    // 1) Şerit kovaları
    for (let i = 0; i < n; i++) {
      granted[i] = 0;
      requesting[i] = 0;
      committed[i] = 0;
      const a = agents[i];
      if (!a.active) {
        free[i] = 0;
        continue;
      }
      const key = trafficEdgeKey(a.from, a.dir, a.slot);
      let b = buckets.get(key);
      if (!b) {
        b = [];
        buckets.set(key, b);
      }
      b.push(i);
    }
    for (const b of buckets.values()) {
      if (b.length > 1) {
        b.sort((x, y) => agents[x].t - agents[y].t || agents[x].id - agents[y].id);
      }
    }

    // 2) Kavşak kutusu işgalcileri (dur çizgisini geçmiş veya duramayacak kadar yakın + kutudan çıkmamış)
    const addOcc = (cell: number, m: JunctionMove) => {
      let list = occupants.get(cell);
      if (!list) {
        list = [];
        occupants.set(cell, list);
      }
      list.push(m);
    };
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      if (!a.active) continue;
      if (a.nextDir >= 0 && a.endT >= 1 && world.isJunction(a.to)) {
        const stopFree = 1 - TRAFFIC_STOP_DIST - a.halfLen - a.t;
        const brake = (a.speed * a.speed) / (2 * TRAFFIC_DECEL) + 0.01;
        if (stopFree < -1e-4 || (a.grantedPrev && stopFree < brake)) {
          committed[i] = 1;
          addOcc(a.to, { idx: i, inDir: a.dir, outDir: a.nextDir });
        }
      }
      if (world.isJunction(a.from) && a.t - a.halfLen < (world.boxHalf ? world.boxHalf(a.from) : TRAFFIC_BOX_HALF)) {
        addOcc(a.from, { idx: i, inDir: a.prevDir >= 0 ? a.prevDir : a.dir, outDir: a.dir });
      }
    }

    // 3) Araç takibi: aynı şeritte öndeki araç, yoksa sonraki kenarın ilk aracı + aynı yaklaşımdan kutudakiler
    for (const b of buckets.values()) {
      for (let k = 0; k < b.length; k++) {
        const i = b[k];
        const a = agents[i];
        // Varış noktasını biraz aşabilmeli (fren eğrisi asimptotik yaklaşmasın)
        let f = a.endT < 1 ? a.endT + 0.05 - a.t : FREE_ROAD;
        const myRightEnd = isRightTurn(a.dir, a.nextDir);
        const myRightStart = isRightTurn(a.prevDir, a.dir);
        if (k + 1 < b.length) {
          const l = agents[b[k + 1]];
          let d = l.t - a.t;
          d -= rightArcShortfall(a.t, l.t, 0, myRightStart || isRightTurn(l.prevDir, l.dir));
          d -= rightArcShortfall(a.t, l.t, 1, myRightEnd || isRightTurn(l.dir, l.nextDir));
          f = Math.min(f, d - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
        } else if (a.nextDir >= 0 && a.endT >= 1) {
          const nb = buckets.get(trafficEdgeKey(a.to, a.nextDir, a.nextSlot));
          if (nb && nb.length > 0) {
            const l = agents[nb[0]];
            let d = 1 - a.t + l.t;
            d -= rightArcShortfall(a.t, 1 + l.t, 0, myRightStart);
            d -= rightArcShortfall(a.t, 1 + l.t, 1, myRightEnd || isRightTurn(l.prevDir, l.dir));
            f = Math.min(f, d - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
          }
          const occ = occupants.get(a.to);
          if (occ) {
            for (let q = 0; q < occ.length; q++) {
              const o = occ[q];
              const l = agents[o.idx];
              if (o.idx === i || o.inDir !== a.dir || l.from !== a.to) continue;
              let d = 1 - a.t + l.t;
              d -= rightArcShortfall(a.t, 1 + l.t, 1, myRightEnd || isRightTurn(o.inDir, o.outDir));
              f = Math.min(f, d - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
            }
          }
        } else if (a.endT < 1) {
          // Varış yapan araç: sonraki hücreden çıkan ve benim şeridimden gelmiş araçlara çarpmasın
          for (let d = 0; d < 4; d++) {
            for (let sl = 0; sl < 2; sl++) {
              const nb = buckets.get(trafficEdgeKey(a.to, d, sl));
              if (!nb) continue;
              for (let q = 0; q < nb.length; q++) {
                const l = agents[nb[q]];
                if (l.prevDir !== a.dir) continue;
                const dd = 1 - a.t + l.t - rightArcShortfall(a.t, 1 + l.t, 1, isRightTurn(l.prevDir, l.dir));
                f = Math.min(f, dd - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
                break;
              }
            }
          }
        }
        free[i] = f;
      }
    }

    // 4) Kuyruk başları dur çizgisinde geçiş hakkı ister
    for (const b of buckets.values()) {
      for (let k = b.length - 1; k >= 0; k--) {
        const i = b[k];
        if (committed[i]) continue;
        const a = agents[i];
        if (a.nextDir < 0 || a.endT < 1 || !world.isJunction(a.to)) break;
        const stopFree = 1 - TRAFFIC_STOP_DIST - a.halfLen - a.t;
        if (stopFree <= TRAFFIC_REQUEST_ZONE) {
          requesting[i] = 1;
          let list = requests.get(a.to);
          if (!list) {
            list = [];
            requests.set(a.to, list);
          }
          list.push({ idx: i, inDir: a.dir, outDir: a.nextDir, wait: a.waitTime, stopFree, id: a.id });
        } else {
          free[i] = Math.min(free[i], stopFree);
        }
        // Kuyruğun gerisindekiler zaten baştaki araca göre sınırlı
        break;
      }
    }

    // 5) Kavşak başına sıralı izin: en uzun bekleyen önce, sonra çizgiye en yakın
    for (const [cell, list] of requests) {
      if (list.length > 1) {
        list.sort((x, y) => y.wait - x.wait || x.stopFree - y.stopFree || x.id - y.id);
      }
      const occ = occupants.get(cell) ?? [];
      const blocking: JunctionMove[] = [];
      const sig = world.signalAxis(cell);
      const boxHalf = world.boxHalf ? world.boxHalf(cell) : TRAFFIC_BOX_HALF;
      for (let r = 0; r < list.length; r++) {
        const req = list[r];
        const a = agents[req.idx];
        let ok = true;
        let conflict = false;
        if (sig >= 0 && sig !== (req.inDir & 1)) ok = false;
        if (ok) {
          for (let q = 0; q < occ.length; q++) {
            const o = occ[q];
            if (!trafficMovementsCompatible(req.inDir, req.outDir, o.inDir, o.outDir)) {
              ok = false;
              conflict = true;
              break;
            }
          }
        }
        if (ok) {
          for (let q = 0; q < blocking.length; q++) {
            const o = blocking[q];
            if (!trafficMovementsCompatible(req.inDir, req.outDir, o.inDir, o.outDir)) {
              ok = false;
              break;
            }
          }
        }
        if (ok) {
          // Kutuyu kilitleme: çıkış şeridinde kutudan tamamen çıkacak kadar yer olmalı
          const eb = buckets.get(trafficEdgeKey(cell, req.outDir, a.nextSlot));
          if (eb && eb.length > 0) {
            const e = agents[eb[0]];
            if (e.t - e.halfLen - TRAFFIC_MIN_GAP < boxHalf + 2 * a.halfLen) ok = false;
          }
        }
        if (ok) {
          granted[req.idx] = 1;
          occ.push(req);
        } else {
          free[req.idx] = Math.min(free[req.idx], req.stopFree);
          if (conflict && req.wait >= TRAFFIC_YIELD_WAIT) blocking.push(req);
        }
      }
    }
  }
}

export interface TrafficSpeedStep {
  speed: number;
  advance: number;
}

/** Fren mesafesi sınırlı hız güncellemesi: ilerleme asla `free` mesafesini aşmaz (çakışma yok). */
export function stepTrafficSpeed(
  speed: number,
  desired: number,
  free: number,
  dt: number,
  out: TrafficSpeedStep,
): TrafficSpeedStep {
  const f = free > 0 ? free : 0;
  const brakeCap = Math.sqrt(2 * TRAFFIC_DECEL * Math.max(0, f - 0.005));
  let s = speed > brakeCap ? brakeCap : speed; // Güvenlik freni: önündeki boşlukta durabilmeli
  const target = Math.min(desired, brakeCap);
  if (s < target) s = Math.min(target, s + TRAFFIC_ACCEL * dt);
  else s = Math.max(target, s - TRAFFIC_DECEL * dt); // Dönüş/yol hızı düşüşünde yumuşak yavaşlama
  out.speed = s;
  out.advance = Math.min(s * dt, f);
  return out;
}

export interface TrafficPose {
  /** Izgara uzayında konum (hücre köşe koordinatı + 0.5 = merkez). */
  x: number;
  y: number;
  /** Izgara uzayında hareket teğeti (normalize değil). */
  hx: number;
  hy: number;
}

function rightX(dir: number): number {
  return -TRAFFIC_DIR_DY[dir];
}
function rightY(dir: number): number {
  return TRAFFIC_DIR_DX[dir];
}

/** Kavşak merkezi (cx, cy) etrafında giriş→çıkış dönüş yayı üzerinde u∈[0,1] noktası. */
export function trafficArcPoint(
  cx: number,
  cy: number,
  inDir: number,
  outDir: number,
  laneIn: number,
  laneOut: number,
  u: number,
  out: TrafficPose,
): TrafficPose {
  const R = TRAFFIC_TURN_RADIUS;
  const idx = TRAFFIC_DIR_DX[inDir];
  const idy = TRAFFIC_DIR_DY[inDir];
  const odx = TRAFFIC_DIR_DX[outDir];
  const ody = TRAFFIC_DIR_DY[outDir];
  const rix = rightX(inDir) * laneIn;
  const riy = rightY(inDir) * laneIn;
  const rox = rightX(outDir) * laneOut;
  const roy = rightY(outDir) * laneOut;
  const p0x = cx - idx * R + rix;
  const p0y = cy - idy * R + riy;
  const p3x = cx + odx * R + rox;
  const p3y = cy + ody * R + roy;
  const m = 1 - u;
  if (((outDir - inDir) & 3) === 2) {
    // U dönüşü: kübik Bezier ile yolun sonunda geniş ilmek
    const p1x = cx + idx * R * 0.7 + rix;
    const p1y = cy + idy * R * 0.7 + riy;
    const p2x = cx + idx * R * 0.7 + rox;
    const p2y = cy + idy * R * 0.7 + roy;
    const b0 = m * m * m;
    const b1 = 3 * m * m * u;
    const b2 = 3 * m * u * u;
    const b3 = u * u * u;
    out.x = b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x;
    out.y = b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y;
    out.hx = 3 * m * m * (p1x - p0x) + 6 * m * u * (p2x - p1x) + 3 * u * u * (p3x - p2x);
    out.hy = 3 * m * m * (p1y - p0y) + 6 * m * u * (p2y - p1y) + 3 * u * u * (p3y - p2y);
    return out;
  }
  // Sağ/sol dönüş: kontrol noktası iki şerit çizgisinin kesişimi
  const p1x = cx + rix + rox;
  const p1y = cy + riy + roy;
  out.x = m * m * p0x + 2 * m * u * p1x + u * u * p3x;
  out.y = m * m * p0y + 2 * m * u * p1y + u * u * p3y;
  out.hx = 2 * m * (p1x - p0x) + 2 * u * (p3x - p1x);
  out.hy = 2 * m * (p1y - p0y) + 2 * u * (p3y - p1y);
  return out;
}

/**
 * Kenar (ax,ay)→(ax+d) üzerinde t konumundaki aracın sağ şeritteki pozu.
 * laneA/laneB: bu kenarın başı/sonundaki şerit ofseti; lanePrev: önceki kenarın kavşaktaki ofseti;
 * laneNext: sonraki kenarın kavşaktaki ofseti.
 */
export function trafficVehiclePose(
  ax: number,
  ay: number,
  dir: number,
  t: number,
  prevDir: number,
  nextDir: number,
  lanePrev: number,
  laneA: number,
  laneB: number,
  laneNext: number,
  out: TrafficPose,
): TrafficPose {
  const R = TRAFFIC_TURN_RADIUS;
  const dx = TRAFFIC_DIR_DX[dir];
  const dy = TRAFFIC_DIR_DY[dir];
  const acx = ax + 0.5;
  const acy = ay + 0.5;
  if (nextDir >= 0 && nextDir !== dir && t > 1 - R) {
    const u = (t - (1 - R)) / (2 * R);
    return trafficArcPoint(acx + dx, acy + dy, dir, nextDir, laneB, laneNext, u, out);
  }
  if (prevDir >= 0 && prevDir !== dir && t < R) {
    const u = 0.5 + t / (2 * R);
    return trafficArcPoint(acx, acy, prevDir, dir, lanePrev, laneA, u, out);
  }
  let lane = laneA;
  if (laneA !== laneB) {
    const k = Math.min(1, Math.max(0, (t - R) / (1 - 2 * R)));
    lane = laneA + (laneB - laneA) * k;
  }
  out.x = acx + dx * t + rightX(dir) * lane;
  out.y = acy + dy * t + rightY(dir) * lane;
  out.hx = dx;
  out.hy = dy;
  return out;
}
