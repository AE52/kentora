// Kentora — Pixi'den bağımsız araç trafiği çekirdeği:
//  - Şerit başına (hücre × yön × alt-şerit) kovalama ile O(n log n) araç takibi (car-following)
//  - Kavşakta dur çizgisinde kuyruk + uyumlu hareket / sinyal fazı ile tek tek geçiş hakkı
//  - Sağdan akan trafik için şerit ofseti ve dönüşlerde Bezier yay geometrisi
//  - Kutuyu kilitlememe: çıkışında yeri olmayan araç kavşağa girmez; araya araç sığmayan bitişik kavşaklar
//    tek seferde (zincir) ayrılır → karşılıklı bekleme oluşmaz
//  - Dönel kavşakta tek yönlü halka, girişte yol verme (bkz. roundaboutTraffic.ts)
// Bu dosya saf TypeScript'tir; vitest ile doğrudan test edilir.

import {
  ROUNDABOUT_LOAD,
  ROUNDABOUT_ZONE,
  roundaboutFollow,
  roundaboutMask,
  roundaboutMustYield,
  roundaboutPath,
  roundaboutPose,
  type RoundaboutMember,
} from './roundaboutTraffic';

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
  /** Bu kenardan sonraki kenarların yönleri (ahead[0] === nextDir); bitişik kavşak zinciri için. */
  ahead?: readonly number[];
  /** Araç bu kenarda t = holdT'de duracak (durak); oradan ayrılana kadar kavşak için geçiş hakkı istemez. */
  holdT?: number;
  /** Duracağı yere kalan mesafe (sonraki kenarlarda da olabilir): arkadakiler kavşağa girerken hesaba katar. */
  stopIn?: number;
}

export interface TrafficPlanWorld {
  isJunction(cell: number): boolean;
  /** -1: sinyal yok, 0/1: yeşil eksen, 2: tüm yönler kırmızı. */
  signalAxis(cell: number): number;
  /** İsteğe bağlı: kavşağın çakışma kutusu yarı genişliği (dar yolda daha küçük → daha yüksek kapasite). */
  boxHalf?(cell: number): number;
  /** Izgara genişliği (bitişik kavşak zinciri ve çıkış yeri denetimi için; yoksa yalnız ilk kenara bakılır). */
  width?: number;
  isRoundabout?(cell: number): boolean;
  /** `from` karosundan `dir` yönündeki kenarda aracın alt-şeridi. */
  edgeSlot?(from: number, dir: number, id: number): number;
  /** Karodaki şerit ofseti (dönel kavşak yolu için). */
  laneOffset?(cell: number, slot: number): number;
}

export interface TrafficPlanOutput {
  /** Aracın bu karede ilerleyebileceği azami mesafe (hücre). */
  free: Float64Array;
  granted: Uint8Array;
  requesting: Uint8Array;
  committed: Uint8Array;
  /** Kavşağa alınmama nedeni: 0 yok, 1 kırmızı ışık, 2 çelişen/içerideki araç, 3 çıkışta yer yok. */
  blocked: Uint8Array;
  /** Çıkışı dolu olduğu için uzun bekleyen araç için, girişinde yer olan yönlerin bit maskesi (yoksa 0). */
  roomDirs: Uint8Array;
}

/** Çıkışı dolu olduğu için bu süreden (sn) uzun bekleyen araç başka bir çıkıştan dolaşır. */
export const TRAFFIC_DETOUR_WAIT = 7;

export function trafficEdgeKey(from: number, dir: number, slot: number): number {
  return (from * 4 + dir) * 2 + slot;
}

interface JunctionMove {
  idx: number;
  inDir: number;
  outDir: number;
  /** Çıkış kenarındaki alt-şerit. */
  outSlot: number;
}

/** Kavşakta yer tutan araç. `physical` false: zincirle ayrılmış, araç henüz bu kavşağa ulaşmadı. */
interface JunctionHold extends JunctionMove {
  physical: boolean;
}

interface JunctionRequest extends JunctionMove {
  cell: number;
  wait: number;
  stopFree: number;
  id: number;
}

/** Çıkışı dolu olduğu için uzun bekleyen kuyruk başı (kilit çözümü için). */
interface FullExit {
  req: JunctionRequest;
  moves: Array<JunctionMove & { cell: number }>;
  /** Çıkış şeridinin sonundaki araç ve sığmak için eksik olan boy. */
  leader: number;
  short: number;
  /** Dur çizgisi hesaba katılmadan ilerleyebileceği mesafe. */
  free: number;
}

/** Kuyrukların birbirini halka biçiminde beklediği bu kadar (sn) sürerse hepsi birlikte ilerler. */
export const TRAFFIC_ROTATE_WAIT = 6;
/** Halkada kırmızıda bekleyen varsa önce ışıkların çözmesi beklenir (sn). */
const ROTATE_RED_WAIT = 30;
/** Işıkta bu kadar bekleyen, kırmızıda da çelişen yeni girişleri durdurur (yeşilde kutu boş olsun). */
const RED_YIELD_WAIT = 40;
/** Girişi halka kapatacağı için bekleyen, bu süreden sonra (aralıklı olarak) halkadaki şeritlere yeni girişi durdurur. */
const RING_CLEAR_WAIT = 12;

/** Çıkışta bundan az yer kalacaksa (en uzun aracın boyu) giriş öncesi halka denetimi yapılır. */
const RING_ROOM = 0.68;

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
    blocked: new Uint8Array(n),
    roomDirs: new Uint8Array(n),
  };
}

const NO_WORLD_WIDTH = 0;

/**
 * Her kare çağrılan durumsuz planlayıcı: konumlardan şerit kovaları, kavşak işgalcileri ve
 * geçiş hakları yeniden hesaplanır (sızıntı yapan rezervasyon yok).
 *
 * Kilitlenmeme: araç bir kavşağa ancak yolundaki bütün bitişik kavşaklar (arada kuyruk yeri olmayan zincir)
 * ve zincirin sonundaki çıkış şeridi uygunsa girer. İçeri giren araç hiçbir zaman başka bir geçiş hakkı
 * beklemez; dolayısıyla kavşak kutuları boşalır. Dolu şeritler birbirini halka biçiminde beklerse (her kuyruğun
 * başı bir sonraki dolu şeride girecekse) kuyruk başları aynı anda ilerler: herkes öndekinin boşalttığı yere geçer.
 */
export class TrafficPlanner {
  private buckets = new Map<number, number[]>();
  private holds = new Map<number, JunctionHold[]>();
  private members = new Map<number, RoundaboutMember[]>();
  private requests: JunctionRequest[] = [];
  private agents: readonly TrafficPlanAgent[] = [];
  private world: TrafficPlanWorld = { isJunction: () => false, signalAxis: () => -1 };
  /** Aracın kesin ilerleyebileceği mesafe (dur çizgisi dahil) ve kenar üzerindeki gerçek konumu. */
  private sure = new Float64Array(0);
  private xs = new Float64Array(0);
  /** Şeritte önündeki araç (yoksa -1). */
  private leads = new Int32Array(0);
  /** Son `exitRoom` çağrısı: çıkıştaki kuyruğun son aracı (yoksa -1) ve eksik kalan boy. */
  private roomLeader = -1;
  private roomShort = 0;
  /** Aynı çağrı: çıkışa gitmekte olan (henüz kavşakta) araçlardan biri, yoksa -1. */
  private roomQueued = -1;
  /** Son `closesRing` çağrısında bulunan halkanın, benim gireceğim dışındaki dolu şeritleri. */
  private ringLanes: Array<JunctionMove & { cell: number }> = [];
  /** Birlikte ilerlemek için kutuların boşalmasını bekleyen halkanın hareketleri: bu kareden sonra yeni giriş almaz. */
  private ringMoves: Array<JunctionMove & { cell: number }> = [];

  private isRb(cell: number): boolean {
    return this.world.isRoundabout !== undefined && this.world.isRoundabout(cell);
  }

  private half(cell: number): number {
    if (this.isRb(cell)) return ROUNDABOUT_ZONE;
    return this.world.boxHalf ? this.world.boxHalf(cell) : TRAFFIC_BOX_HALF;
  }

  private stop(cell: number): number {
    return trafficStopDist(this.world, cell);
  }

  private slotOf(from: number, dir: number, id: number): number {
    return this.world.edgeSlot ? this.world.edgeSlot(from, dir, id) : 0;
  }

  private step(cell: number, dir: number): number {
    return cell + TRAFFIC_DIR_DX[dir] + TRAFFIC_DIR_DY[dir] * (this.world.width ?? NO_WORLD_WIDTH);
  }

  /** `cell` ile bitişik `next` kavşağı arasında araç bekleyecek kadar yer yok mu? */
  private chained(cell: number, next: number, halfLen: number): boolean {
    return 1 - this.stop(next) - this.half(cell) < 2 * halfLen + CHAIN_SLACK;
  }

  private addHold(cell: number, h: JunctionHold): void {
    const list = this.holds.get(cell);
    if (list) list.push(h);
    else this.holds.set(cell, [h]);
  }

  /** `cell` kavşağından sonra zincirle bağlı kavşakları da araca ayırır. `k`: `cell` çıkışından sonraki yönün `ahead` sırası. */
  private holdChain(i: number, cell: number, outDir: number, k: number): void {
    const a = this.agents[i];
    const ahead = a.ahead;
    if (!this.world.width || !ahead) return;
    let c = cell;
    let out = outDir;
    for (let hop = k; hop < ahead.length; hop++) {
      const next = this.step(c, out);
      if (!this.world.isJunction(next) || !this.chained(c, next, a.halfLen)) return;
      const nextOut = ahead[hop];
      this.addHold(next, { idx: i, inDir: out, outDir: nextOut, outSlot: this.slotOf(next, nextOut, a.id), physical: false });
      c = next;
      out = nextOut;
    }
  }

  /** Dönel kavşak yolu: a.to kavşağı (entering) ya da a.from kavşağı için. */
  private rbPath(a: TrafficPlanAgent, entering: boolean) {
    return trafficRoundaboutPath(this.world, a, entering);
  }

  /** Kenar üzerindeki gerçek konum (dönel kavşak yaylarında t ile uzunluk farklıdır). */
  private edgeX(i: number): number {
    const a = this.agents[i];
    if (a.t < ROUNDABOUT_ZONE) {
      if (a.prevDir >= 0 && this.isRb(a.from)) return ROUNDABOUT_ZONE - (ROUNDABOUT_ZONE - a.t) * this.rbPath(a, false).length;
    } else if (a.nextDir >= 0 && a.endT >= 1 && this.isRb(a.to)) {
      return ROUNDABOUT_ZONE + (a.t - ROUNDABOUT_ZONE) * this.rbPath(a, true).length;
    }
    return a.t;
  }

  private memberOf(i: number, entering: boolean): RoundaboutMember {
    const a = this.agents[i];
    const path = this.rbPath(a, entering);
    const s = entering
      ? (a.t - ROUNDABOUT_ZONE) * (a.t > ROUNDABOUT_ZONE ? path.length : 1)
      : path.length + (a.t - ROUNDABOUT_ZONE) * (a.t < ROUNDABOUT_ZONE ? path.length : 1);
    return entering
      ? { idx: i, inDir: a.dir, outDir: a.nextDir, outSlot: a.nextSlot, path, s, halfLen: a.halfLen, speed: a.speed }
      : { idx: i, inDir: a.prevDir, outDir: a.dir, outSlot: a.slot, path, s, halfLen: a.halfLen, speed: a.speed };
  }

  private addMember(cell: number, m: RoundaboutMember): void {
    const list = this.members.get(cell);
    if (list) list.push(m);
    else this.members.set(cell, [m]);
  }

  /** Aynı çıkışa gidecek ama henüz çıkış kenarına geçmemiş araçların kaplayacağı uzunluk. */
  private queuedFor(cell: number, out: number, slot: number, self: number): number {
    const list = this.holds.get(cell);
    let sum = 0;
    if (list) {
      for (let q = 0; q < list.length; q++) {
        const h = list[q];
        if (h.idx === self || h.outDir !== out || h.outSlot !== slot) continue;
        const l = this.agents[h.idx];
        if (l.from === cell && l.dir === out) continue;
        sum += 2 * l.halfLen + TRAFFIC_MIN_GAP;
        this.roomQueued = h.idx;
      }
    }
    return sum;
  }

  /**
   * Zincirdeki kavşakları `moves`'a yazar ve zincir sonundaki şeritte aracın kutudan tamamen çıkacağı
   * kadar yer olup olmadığını döndürür.
   */
  private exitRoom(i: number, req: JunctionMove & { cell: number }, moves: Array<JunctionMove & { cell: number }>, k0 = 0): boolean {
    const a = this.agents[i];
    const { world, buckets, agents, sure } = this;
    let cell = req.cell;
    let out = req.outDir;
    let slot = req.outSlot;
    this.roomLeader = -1;
    this.roomQueued = -1;
    this.roomShort = Infinity;
    moves.length = 0;
    moves.push(req);
    let queued = this.queuedFor(cell, out, slot, i);
    let need = this.half(cell) + 2 * a.halfLen + queued;
    const ahead = a.ahead;
    const canWalk = !!world.width && !!ahead;
    let k = k0 + 1;
    // Zincir: arada beklenemeyen bitişik kavşaklar. Bu kenarlardaki araçlar da zincirin sahibidir ve beklemeden boşaltır.
    while (canWalk && k < ahead.length) {
      const next = this.step(cell, out);
      if (!world.isJunction(next) || !this.chained(cell, next, a.halfLen)) break;
      const nextOut = ahead[k];
      slot = this.slotOf(next, nextOut, a.id);
      this.roomQueued = -1;
      moves.push({ idx: i, inDir: out, outDir: nextOut, outSlot: slot, cell: next });
      queued = this.queuedFor(next, nextOut, slot, i);
      need = this.half(next) + 2 * a.halfLen + queued;
      cell = next;
      out = nextOut;
      k++;
    }
    // Zincir sonundaki şerit: ilk araca ya da sonraki dur çizgisine kadar olan yer
    const rest = need - queued - a.halfLen;
    let line = Infinity;
    let leader = -1;
    let at = 0;
    const corners: number[] = [];
    /** Aynı şeritte ilk aracın önündekiler: araç sırası, bulunduğu kenar. */
    const beyond: number[] = [];
    for (let base = 0; base < 4; base++) {
      const eb = buckets.get(trafficEdgeKey(cell, out, slot));
      if (eb && leader >= 0) {
        for (let q = 0; q < eb.length; q++) beyond.push(eb[q], base);
      } else if (eb && eb.length > 0) {
        leader = eb[0] === i ? (eb.length > 1 ? eb[1] : -1) : eb[0];
        for (let q = eb.indexOf(leader) + 1; q < eb.length && leader >= 0; q++) beyond.push(eb[q], base);
        if (leader >= 0) {
          // Öndeki aracın kesin ilerleyebileceği yol da yer sayılır (akan kuyruk kavşağı kesmesin)
          const e = agents[leader];
          const free = Math.max(0, this.sure[leader]);
          at = base + e.t + free;
          if (this.isRb(cell) && e.t < ROUNDABOUT_ZONE) {
            const rem = ROUNDABOUT_ZONE - this.xs[leader];
            at = base + (free >= rem ? free - rem + ROUNDABOUT_ZONE : e.t + ((ROUNDABOUT_ZONE - e.t) * free) / rem);
          }
        }
      }
      if (!canWalk) break;
      if (k >= ahead.length) {
        // Yolun sonu: önümdekiler hedef karodaki ya da ötesindeki kavşağı bekliyor olabilir
        // (önü boşsa hedefinde kaybolacağı için yer aranmaz)
        if (leader >= 0 || queued > 0) {
          const end = this.step(cell, out);
          if (world.isJunction(end)) line = base + 1 - this.stop(end);
          else if (base < 1) line = base + 1;
        }
        break;
      }
      const next = this.step(cell, out);
      if (world.isJunction(next)) {
        line = base + 1 - this.stop(next);
        break;
      }
      const nextOut = ahead[k];
      if (isRightTurn(out, nextOut)) corners.push(base + 1);
      slot = this.slotOf(next, nextOut, a.id);
      cell = next;
      out = nextOut;
      k++;
    }
    this.roomShort = need - line;
    if (leader < 0 && queued === 0) return line >= need;
    // Köşeyi kesen sağ dönüşte kuyruğa kalan gerçek mesafe t farkından kısadır
    let cut = 0;
    if (leader < 0) {
      for (let c = 0; c < corners.length; c++) cut += rightArcShortfall(rest, line - a.halfLen, corners[c], true);
      this.roomShort += cut;
      return line - cut >= need;
    }
    const e = agents[leader];
    at = Math.min(at, line - e.halfLen);
    // Daha ileride duran biri varsa ilk araç ancak aradakiler kadar gerisine ilerleyebilir
    let between = e.halfLen + TRAFFIC_MIN_GAP;
    for (let q = 0; q < beyond.length; q += 2) {
      const v = agents[beyond[q]];
      if (beyond[q] === i) break;
      const p = beyond[q + 1] + v.t + Math.max(0, sure[beyond[q]]);
      let back = p - v.halfLen - between;
      for (let c = 0; c < corners.length; c++) back -= rightArcShortfall(back, p, corners[c], true);
      at = Math.min(at, back);
      between += 2 * v.halfLen + TRAFFIC_MIN_GAP;
    }
    for (let c = 0; c < corners.length; c++) cut += rightArcShortfall(rest, at, corners[c], true);
    this.roomShort = need - (at - cut - e.halfLen - TRAFFIC_MIN_GAP);
    this.roomLeader = leader;
    return this.roomShort <= 0;
  }

  /** `cell` karosundan `out` yönünde giden aracın önüne çıkacak ilk kavşak; yolu ondan önce bitiyorsa null. */
  private nextBox(i: number, cell: number, out: number, k: number): (JunctionMove & { cell: number; k: number }) | null {
    const a = this.agents[i];
    const ahead = a.ahead ?? [];
    let c = cell;
    let o = out;
    for (; k < ahead.length; k++) {
      c = this.step(c, o);
      if (this.world.isJunction(c)) {
        return { idx: i, inDir: o, outDir: ahead[k], outSlot: this.slotOf(c, ahead[k], a.id), cell: c, k };
      }
      o = ahead[k];
    }
    return null;
  }

  /** Şeridin sonundaki araçtan öne doğru: kavşağa en yakın araç (kuyruk başı). */
  private headOf(i: number): number {
    for (let hop = 0; hop < 64; hop++) {
      const l = this.leads[i];
      if (l < 0) return i;
      const a = this.agents[i];
      if (this.world.isJunction(a.to) && (this.agents[l].from !== a.from || this.agents[l].dir !== a.dir)) return i;
      i = l;
    }
    return i;
  }

  /**
   * Bu giriş, çıkış şeridini doldurup dolu şeritlerden bir halka kapatır mı? Dolan şeridin kuyruk başından
   * başlayarak her başın gideceği şeride bakılır: yeri olan birine ulaşılırsa akış sürer, başa dönülürse
   * kimse kımıldayamaz. `moves`: `exitRoom`'un az önce yazdığı zincir.
   */
  private closesRing(i: number, moves: ReadonlyArray<JunctionMove & { cell: number }>): boolean {
    if (!this.world.width || -this.roomShort >= RING_ROOM) return false;
    const last = moves[moves.length - 1];
    let x = this.roomLeader >= 0 ? this.headOf(this.roomLeader) : this.roomQueued >= 0 ? this.roomQueued : i;
    const self = this.agents[i];
    // Girmiş say: benim kaplayacağım yer sonraki sorularda dolu görünsün
    this.addHold(last.cell, { ...last, physical: false });
    const scratch: Array<JunctionMove & { cell: number }> = [];
    const seen = new Set<number>();
    this.ringLanes = [];
    let closed = false;
    for (let hop = 0; hop < 48; hop++) {
      if (seen.has(x)) {
        closed = true;
        break;
      }
      seen.add(x);
      const a = this.agents[x];
      const box = x === i ? this.nextBox(i, last.cell, last.outDir, moves.length) : this.nextBox(x, a.from, a.dir, 0);
      if (!box || this.exitRoom(x, box, scratch, box.k)) break;
      this.ringLanes.push({ ...scratch[scratch.length - 1], inDir: -1 });
      const y = this.roomLeader >= 0 ? this.headOf(this.roomLeader) : this.roomQueued;
      if (y < 0) break;
      // Şu an beklediğim şeride varıldı: ben çıkınca boşalan yer yetiyorsa sorun yok
      if (y === i && this.roomLeader >= 0) {
        closed = this.roomShort > 2 * self.halfLen + TRAFFIC_MIN_GAP;
        break;
      }
      x = y;
    }
    this.holds.get(last.cell)!.pop();
    return closed;
  }

  /**
   * Birbirinin çıkışını kapatan dolu şeritlerden oluşan bir halka bulursa hepsinin kuyruk başına aynı anda izin
   * verir. Giren araç, önündeki kuyruk başının boşalttığı yere sığmalıdır; kutular boş ve hareketler uyumlu olmalıdır.
   */
  private rotate(full: readonly FullExit[], out: TrafficPlanOutput): void {
    const byIdx = new Map<number, FullExit>();
    for (const f of full) byIdx.set(f.req.idx, f);
    const nextOf = (f: FullExit): FullExit | undefined => byIdx.get(this.headOf(f.leader));
    const seen = new Map<FullExit, number>();
    full.forEach((start, round) => {
      const trail: FullExit[] = [];
      let f: FullExit | undefined = start;
      while (f && !seen.has(f)) {
        seen.set(f, round);
        trail.push(f);
        f = nextOf(f);
      }
      if (!f || seen.get(f) !== round) return;
      const ring = trail.slice(trail.indexOf(f));
      if (!this.fitsRing(ring)) return;
      if (!this.boxesFree(ring)) {
        for (const g of ring) this.ringMoves.push(...g.moves);
      } else {
        for (const g of ring) {
          const i = g.req.idx;
          out.granted[i] = 1;
          out.blocked[i] = 0;
          out.roomDirs[i] = 0;
          out.free[i] = g.free;
          if (this.isRb(g.req.cell)) this.addMember(g.req.cell, this.memberOf(i, true));
          g.moves.forEach((mv, m) => this.addHold(mv.cell, { ...mv, physical: m === 0 }));
        }
      }
    });
  }

  /** Halkadaki her araç, bir sonrakinin boşaltacağı yere sığıyor mu (ışık ve hareketler uygun mu)? */
  private fitsRing(ring: readonly FullExit[]): boolean {
    if (ring.length < 2) return false;
    return ring.every((f, k) => {
      const next = this.agents[ring[(k + 1) % ring.length].req.idx];
      const sig = this.isRb(f.req.cell) ? -1 : this.world.signalAxis(f.req.cell);
      if (sig >= 0 && sig !== (f.req.inDir & 1) && f.req.wait < ROTATE_RED_WAIT) return false;
      if (f.req.stopFree > 0.009 || f.short > 2 * next.halfLen + TRAFFIC_MIN_GAP) return false;
      return ring.every(
        (g) => g === f || f.moves.every((mv) => g.moves.every((o) => o.cell !== mv.cell || this.compatible(mv.cell, mv, o))),
      );
    });
  }

  private boxesFree(ring: readonly FullExit[]): boolean {
    return ring.every((f) =>
      f.moves.every((mv) => (this.holds.get(mv.cell) ?? []).every((h) => h.idx === f.req.idx || this.compatible(mv.cell, mv, h))),
    );
  }

  /** Kavşağın `dir` çıkış şeridinin başında aracın sığacağı boşluk var mı? */
  private laneHasRoom(cell: number, dir: number, a: TrafficPlanAgent): boolean {
    const slot = this.slotOf(cell, dir, a.id);
    const need = this.half(cell) + 2 * a.halfLen + this.queuedFor(cell, dir, slot, -1);
    const eb = this.buckets.get(trafficEdgeKey(cell, dir, slot));
    if (!eb || eb.length === 0) return true;
    const e = this.agents[eb[0]];
    return e.t - e.halfLen - TRAFFIC_MIN_GAP >= need;
  }

  private compatible(cell: number, a: JunctionMove, b: JunctionMove): boolean {
    if (this.isRb(cell)) {
      return a.inDir === b.inDir || (roundaboutMask(a.inDir, a.outDir) & roundaboutMask(b.inDir, b.outDir)) === 0;
    }
    if (a.inDir === b.inDir) return true;
    // Çok şeritli yolda aynı çıkışın farklı şeritleri de birleşme sayılır
    return trafficMovementsCompatible(a.inDir, a.outDir, b.inDir, b.outDir);
  }

  plan(agents: readonly TrafficPlanAgent[], world: TrafficPlanWorld, out: TrafficPlanOutput): void {
    const n = agents.length;
    const { free, granted, requesting, committed, blocked, roomDirs } = out;
    this.agents = agents;
    this.world = world;
    const buckets = this.buckets;
    const holds = this.holds;
    const members = this.members;
    const requests = this.requests;
    buckets.clear();
    holds.clear();
    members.clear();
    requests.length = 0;
    if (this.sure.length < n) {
      this.sure = new Float64Array(n + 32);
      this.xs = new Float64Array(n + 32);
      this.leads = new Int32Array(n + 32);
    }
    const leads = this.leads;
    const sure = this.sure;
    const xs = this.xs;

    // 1) Şerit kovaları
    for (let i = 0; i < n; i++) {
      granted[i] = 0;
      requesting[i] = 0;
      committed[i] = 0;
      blocked[i] = 0;
      roomDirs[i] = 0;
      const a = agents[i];
      if (!a.active) {
        free[i] = 0;
        continue;
      }
      xs[i] = this.edgeX(i);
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
        b.sort((x, y) => xs[x] - xs[y] || agents[x].id - agents[y].id);
      }
    }

    // 2) Kavşak işgalcileri: kutudan çıkmamış ya da dur çizgisini geçmiş / duramayacak kadar yakın araçlar.
    //    Zincirle ayrılan bitişik kavşaklar da konumdan yeniden türetilir.
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      if (!a.active) continue;
      const toJ = a.nextDir >= 0 && a.endT >= 1 && world.isJunction(a.to);
      let toHeld = false;
      if (world.isJunction(a.from)) {
        const rb = this.isRb(a.from);
        if (a.t - a.halfLen < this.half(a.from)) {
          this.addHold(a.from, { idx: i, inDir: a.prevDir >= 0 ? a.prevDir : a.dir, outDir: a.dir, outSlot: a.slot, physical: true });
          if (toJ && world.width && this.chained(a.from, a.to, a.halfLen)) {
            const stopFree = 1 - this.stop(a.to) - a.halfLen - a.t;
            committed[i] = 1;
            toHeld = true;
            this.addHold(a.to, { idx: i, inDir: a.dir, outDir: a.nextDir, outSlot: a.nextSlot, physical: stopFree < 0 });
            this.holdChain(i, a.to, a.nextDir, 1);
          }
        }
        if (rb && a.prevDir >= 0 && a.t - a.halfLen < ROUNDABOUT_ZONE + 0.2) this.addMember(a.from, this.memberOf(i, false));
      }
      if (toJ) {
        const stopFree = 1 - this.stop(a.to) - a.halfLen - a.t;
        const brake = (a.speed * a.speed) / (2 * TRAFFIC_DECEL) + 0.01;
        if (!toHeld && (stopFree < -1e-4 || (a.grantedPrev && stopFree < brake))) {
          committed[i] = 1;
          this.addHold(a.to, { idx: i, inDir: a.dir, outDir: a.nextDir, outSlot: a.nextSlot, physical: true });
          this.holdChain(i, a.to, a.nextDir, 1);
        }
        if (committed[i] && this.isRb(a.to) && stopFree < brake) this.addMember(a.to, this.memberOf(i, true));
      }
    }

    // 3) Araç takibi: aynı şeritte öndeki araç, yoksa sonraki kenarın ilk aracı + aynı yaklaşımdan kutudakiler
    for (const b of buckets.values()) {
      for (let k = 0; k < b.length; k++) {
        const i = b[k];
        const a = agents[i];
        const ax = xs[i];
        // Varış noktasını biraz aşabilmeli (fren eğrisi asimptotik yaklaşmasın)
        let f = a.endT < 1 ? a.endT + 0.05 - a.t : FREE_ROAD;
        if (a.holdT !== undefined) f = Math.min(f, a.holdT - ax);
        const fromRb = this.isRb(a.from);
        const toRb = this.isRb(a.to);
        const myRightEnd = !toRb && isRightTurn(a.dir, a.nextDir);
        const myRightStart = !fromRb && isRightTurn(a.prevDir, a.dir);
        leads[i] = k + 1 < b.length ? b[k + 1] : -1;
        if (k + 1 < b.length) {
          const l = agents[b[k + 1]];
          let d = xs[b[k + 1]] - ax;
          d -= rightArcShortfall(a.t, l.t, 0, !fromRb && (myRightStart || isRightTurn(l.prevDir, l.dir)));
          d -= rightArcShortfall(a.t, l.t, 1, !toRb && (myRightEnd || isRightTurn(l.dir, l.nextDir)));
          f = Math.min(f, d - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
        } else if (toRb) {
          // Dönel kavşak girişi/halkası: 6. adımda halka kurallarıyla sınırlanır
        } else if (a.nextDir >= 0 && a.endT >= 1) {
          const nb = buckets.get(trafficEdgeKey(a.to, a.nextDir, a.nextSlot));
          if (nb && nb.length > 0) {
            const l = agents[nb[0]];
            leads[i] = nb[0];
            let d = 1 - ax + xs[nb[0]];
            d -= rightArcShortfall(a.t, 1 + l.t, 0, myRightStart);
            d -= rightArcShortfall(a.t, 1 + l.t, 1, myRightEnd || isRightTurn(l.prevDir, l.dir));
            f = Math.min(f, d - (l.halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
          }
          const occ = holds.get(a.to);
          if (occ) {
            for (let q = 0; q < occ.length; q++) {
              const o = occ[q];
              const l = agents[o.idx];
              if (o.idx === i || o.inDir !== a.dir || l.from !== a.to) continue;
              let d = 1 - ax + xs[o.idx];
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
                if (l.prevDir < 0 && (d === a.dir || isRightTurn(a.dir, d)) && l.t - l.halfLen < 0.27) {
                  // O karodan yeni yola çıkmış araç şeridimin ucunu kapatıyor
                  f = Math.min(f, 0.73 - a.halfLen - a.t);
                  break;
                }
                if (l.prevDir !== a.dir) continue;
                const dd = 1 - ax + xs[nb[q]] - rightArcShortfall(a.t, 1 + l.t, 1, isRightTurn(l.prevDir, l.dir));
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
    for (let i = 0; i < n; i++) sure[i] = Math.min(free[i], agents[i].stopIn ?? FREE_ROAD);
    for (const b of buckets.values()) {
      for (let k = b.length - 1; k >= 0; k--) {
        const i = b[k];
        if (committed[i]) continue;
        const a = agents[i];
        if (a.nextDir < 0 || a.endT < 1 || a.holdT !== undefined || !world.isJunction(a.to)) break;
        const stopFree = 1 - this.stop(a.to) - a.halfLen - a.t;
        sure[i] = Math.min(sure[i], stopFree);
        if (stopFree <= TRAFFIC_REQUEST_ZONE) {
          requesting[i] = 1;
          requests.push({
            idx: i,
            inDir: a.dir,
            outDir: a.nextDir,
            outSlot: a.nextSlot,
            cell: a.to,
            wait: a.waitTime,
            stopFree,
            id: a.id,
          });
        } else {
          free[i] = Math.min(free[i], stopFree);
        }
        // Kuyruğun gerisindekiler zaten baştaki araca göre sınırlı
        break;
      }
    }

    // 5) Genel sırayla izin: en uzun bekleyen önce, sonra çizgiye en yakın
    if (requests.length > 1) {
      requests.sort((x, y) => y.wait - x.wait || x.stopFree - y.stopFree || x.id - y.id);
    }
    /** Uzun bekleyip reddedilen istekler: çelişen yeni girişler durur (açlık önleme). */
    const waiting = new Map<number, Array<JunctionMove & { exitOnly: boolean; head?: number }>>();
    const moves: Array<JunctionMove & { cell: number }> = [];
    const full: FullExit[] = [];
    for (const mv of this.ringMoves) {
      const wl = waiting.get(mv.cell);
      if (wl) wl.push({ ...mv, exitOnly: false });
      else waiting.set(mv.cell, [{ ...mv, exitOnly: false }]);
    }
    this.ringMoves = [];
    for (let r = 0; r < requests.length; r++) {
      const req = requests[r];
      const i = req.idx;
      const a = agents[i];
      let why = 0;
      const sig = this.isRb(req.cell) ? -1 : world.signalAxis(req.cell);
      if (sig >= 0 && sig !== (req.inDir & 1)) why = 1;
      const room = this.exitRoom(i, req, moves);
      const roomShort = this.roomShort;
      const roomLeader = this.roomQueued < 0 ? this.roomLeader : -1;
      const roomHead = this.roomLeader >= 0 ? this.headOf(this.roomLeader) : -1;
      let member: RoundaboutMember | null = null;
      /** Yalnızca daha uzun bekleyenin ayırdığı yer yüzünden mi duruyor? */
      let reserved = false;
      if (why === 0) {
        for (let m = 0; m < moves.length && why === 0; m++) {
          const mv = moves[m];
          const list = holds.get(mv.cell);
          const rb = this.isRb(mv.cell);
          if (rb && m === 0) member = this.memberOf(i, true);
          if (list) {
            let load = 2 * a.halfLen + TRAFFIC_MIN_GAP;
            for (let q = 0; q < list.length && why === 0; q++) {
              const h = list[q];
              if (h.idx === i) continue;
              if (rb) load += 2 * agents[h.idx].halfLen + TRAFFIC_MIN_GAP;
              if (rb && m === 0 && h.physical) continue; // konuma göre yol verme aşağıda
              if (!this.compatible(mv.cell, mv, h)) why = 2;
            }
            if (rb && load > ROUNDABOUT_LOAD) why = 2;
          }
          if (member && m === 0 && why === 0) {
            const inside = members.get(mv.cell);
            if (inside) {
              for (let q = 0; q < inside.length; q++) {
                if (inside[q].idx !== i && roundaboutMustYield(member, inside[q], TRAFFIC_MIN_GAP)) {
                  why = 2;
                  break;
                }
              }
            }
          }
          if (why === 0) {
            const wl = waiting.get(mv.cell);
            if (wl) {
              for (let q = 0; q < wl.length; q++) {
                const o = wl[q];
                if (o.head === i) continue; // çıkışını kapatan benim: ben çıkmadan ona yer açılmaz
                if (o.exitOnly ? o.outDir === mv.outDir && o.inDir !== mv.inDir : !this.compatible(mv.cell, mv, o)) {
                  why = 2;
                  reserved = true;
                  break;
                }
              }
            }
          }
        }
      }
      let closing = false;
      if (why === 0 && !room) why = 3;
      else if (why === 0 && this.closesRing(i, moves)) {
        why = 3;
        closing = true;
      } else if (why === 1 && room && req.wait >= RED_YIELD_WAIT) closing = this.closesRing(i, moves);
      if (why === 0) {
        granted[i] = 1;
        for (let m = 0; m < moves.length; m++) {
          const mv = moves[m];
          this.addHold(mv.cell, { idx: i, inDir: mv.inDir, outDir: mv.outDir, outSlot: mv.outSlot, physical: m === 0 });
        }
        if (member) this.addMember(req.cell, member);
      } else {
        blocked[i] = why;
        if ((!room || closing) && req.wait >= TRAFFIC_DETOUR_WAIT) {
          for (let d = 0; d < 4; d++) if (d !== req.outDir && this.laneHasRoom(req.cell, d, a)) roomDirs[i] |= 1 << d;
        }
        if ((!room || reserved) && req.wait >= TRAFFIC_ROTATE_WAIT && roomLeader >= 0) {
          full.push({ req, moves: moves.slice(), leader: roomLeader, short: roomShort, free: free[i] });
        }
        free[i] = Math.min(free[i], req.stopFree);
        // Halka yüzünden uzun bekleyen için halkadaki şeritlere aralıklı olarak yeni giriş durur → şeritler boşalır
        if (closing && req.wait >= RING_CLEAR_WAIT && req.wait % (2 * RING_CLEAR_WAIT) < RING_CLEAR_WAIT) {
          for (const o of this.ringLanes) {
            const wl = waiting.get(o.cell);
            if (wl) wl.push({ ...o, exitOnly: true });
            else waiting.set(o.cell, [{ ...o, exitOnly: true }]);
          }
        }
        if ((why >= 2 || req.wait >= RED_YIELD_WAIT) && req.wait >= TRAFFIC_YIELD_WAIT) {
          // Çıkışı doluysa yalnızca o çıkışı ayırır; başkasının ayırdığı yeri bekleyen ayrıca yer ayırmaz.
          // Aksi halde ayrılan yerler, çıkışı boşaltacak araçları da durdururdu.
          for (let m = room ? 0 : moves.length - 1; m < moves.length && !(room && (reserved || closing)); m++) {
            const mv = moves[m];
            const o = { idx: i, inDir: mv.inDir, outDir: mv.outDir, outSlot: mv.outSlot, exitOnly: !room, head: roomHead };
            const wl = waiting.get(mv.cell);
            if (wl) wl.push(o);
            else waiting.set(mv.cell, [o]);
          }
        }
      }
    }

    if (full.length > 1) this.rotate(full, out);

    // 6) Dönel kavşak halkası: önündeki (dönüş yönünde) araçla ve çıkıştaki kuyrukla aralık
    for (const [cell, list] of members) {
      for (let q = 0; q < list.length; q++) {
        const m = list[q];
        for (let r = 0; r < list.length; r++) {
          if (r === q) continue;
          const d = roundaboutFollow(m, list[r], TRAFFIC_MIN_GAP);
          if (d < free[m.idx]) free[m.idx] = d;
        }
        const a = agents[m.idx];
        if (a.from === cell) continue;
        const eb = buckets.get(trafficEdgeKey(cell, m.outDir, m.outSlot));
        for (let k = 0; eb && k < eb.length; k++) {
          // Çıkışa benden uzak olan (arkamdaki) araç öncü değildir
          const ahead = m.path.length - m.s + xs[eb[k]] - ROUNDABOUT_ZONE;
          if (ahead <= 0) continue;
          free[m.idx] = Math.min(free[m.idx], ahead - (agents[eb[k]].halfLen + a.halfLen) - TRAFFIC_MIN_GAP);
          break;
        }
      }
    }
  }
}

/** Bitişik kavşak arasında beklemek için araç boyuna eklenen pay. */
const CHAIN_SLACK = 0.02;

/** Yol ver çizgisi halkanın biraz gerisinde: uzun aracın burnu dönerken bekleyene sürtmez. */
const ROUNDABOUT_STOP_DIST = ROUNDABOUT_ZONE + 0.08;

/** Kavşak merkezinden dur/yol ver çizgisine (ön tampon) uzaklık. */
export function trafficStopDist(world: TrafficPlanWorld, cell: number): number {
  return world.isRoundabout && world.isRoundabout(cell) ? ROUNDABOUT_STOP_DIST : TRAFFIC_STOP_DIST;
}

type RoundaboutLeg = Pick<TrafficPlanAgent, 'from' | 'to' | 'dir' | 'nextDir' | 'prevDir' | 'slot' | 'nextSlot' | 'id'>;

/** Aracın girdiği (`entering`) ya da çıktığı dönel kavşaktaki yolu. */
export function trafficRoundaboutPath(world: TrafficPlanWorld, a: RoundaboutLeg, entering: boolean) {
  const cell = entering ? a.to : a.from;
  const inDir = entering ? a.dir : a.prevDir;
  const outDir = entering ? a.nextDir : a.dir;
  const w = world.width ?? NO_WORLD_WIDTH;
  const before = cell - TRAFFIC_DIR_DX[inDir] - TRAFFIC_DIR_DY[inDir] * w;
  const inSlot = entering ? a.slot : world.edgeSlot ? world.edgeSlot(before, inDir, a.id) : 0;
  const outSlot = entering ? a.nextSlot : a.slot;
  const lane = world.laneOffset;
  return roundaboutPath(inDir, outDir, lane ? lane(cell, inSlot) : DEFAULT_LANE, lane ? lane(cell, outSlot) : DEFAULT_LANE);
}

const DEFAULT_LANE = 0.155;
/** Tek seferde ayrılabilecek en uzun bitişik kavşak zinciri (kenar). */
export const TRAFFIC_MAX_CHAIN = 48;

/**
 * `path[idx] → path[idx+1]` kenarındaki aracın sonraki kenar yönlerini yazar: bitişik kavşak zincirinin
 * sonuna ve ardındaki kuyruk yerine, kısa şeritte bir sonraki kavşağın ötesine kadar.
 */
export function fillTrafficAhead(
  world: TrafficPlanWorld,
  path: ReadonlyArray<{ x: number; y: number }>,
  idx: number,
  out: number[],
): void {
  out.length = 0;
  const w = world.width ?? NO_WORLD_WIDTH;
  let runs = 0;
  let open = 0;
  let inRun = false;
  for (let k = idx + 1; k + 1 < path.length && out.length < TRAFFIC_MAX_CHAIN; k++) {
    const a = path[k];
    const b = path[k + 1];
    const d = trafficDirOf(b.x - a.x, b.y - a.y);
    if (d < 0) return;
    out.push(d);
    if (world.isJunction(a.y * w + a.x)) {
      if (!inRun) runs++;
      inRun = true;
      open = 0;
    } else {
      inRun = false;
      if (++open >= (runs >= 2 ? 3 : 5)) return;
    }
  }
}

/**
 * Gerçek `advance` mesafesini t artışına çevirip yeni t'yi döndürür (1'i aşabilir). Dönel kavşak yayında
 * t birimi yolun uzunluğu kadardır; ekrandaki hız böylece her dönüşte aynı kalır.
 */
export function trafficAdvanceT(world: TrafficPlanWorld, a: TrafficPlanAgent, advance: number): number {
  let t = a.t;
  let left = advance;
  if (left <= 0 || !world.isRoundabout) return t + Math.max(0, left);
  if (t < ROUNDABOUT_ZONE) {
    const L = a.prevDir >= 0 && world.isRoundabout(a.from) ? trafficRoundaboutPath(world, a, false).length : 1;
    const span = (ROUNDABOUT_ZONE - t) * L;
    if (left < span) return t + left / L;
    left -= span;
    t = ROUNDABOUT_ZONE;
  }
  if (a.nextDir >= 0 && a.endT >= 1 && world.isRoundabout(a.to)) return t + left / trafficRoundaboutPath(world, a, true).length;
  return t + left;
}

/** Araç dönel kavşak yayındaysa pozunu yazar ve true döndürür. (ax, ay): `from` karosu. */
export function trafficRoundaboutPose(world: TrafficPlanWorld, a: RoundaboutLeg & { t: number }, ax: number, ay: number, out: TrafficPose): boolean {
  if (!world.isRoundabout) return false;
  if (a.t < ROUNDABOUT_ZONE) {
    if (a.prevDir < 0 || !world.isRoundabout(a.from)) return false;
    const p = trafficRoundaboutPath(world, a, false);
    roundaboutPose(p, a.prevDir, ax + 0.5, ay + 0.5, p.length * (1 - (ROUNDABOUT_ZONE - a.t)), out);
    return true;
  }
  if (a.nextDir < 0 || !world.isRoundabout(a.to)) return false;
  const p = trafficRoundaboutPath(world, a, true);
  roundaboutPose(
    p,
    a.dir,
    ax + 0.5 + TRAFFIC_DIR_DX[a.dir],
    ay + 0.5 + TRAFFIC_DIR_DY[a.dir],
    p.length * (a.t - ROUNDABOUT_ZONE),
    out,
  );
  return true;
}

/** Son kenarda varış noktası: kavşakta dur çizgisi, düz yolda ön tampon karo ortasını geçmeyecek kadar. */
export function trafficEndT(world: TrafficPlanWorld, to: number, halfLen: number): number {
  if (world.isJunction(to)) return Math.max(0.05, 1 - trafficStopDist(world, to) - halfLen);
  return Math.min(0.85, 1.03 - halfLen);
}

/** Yeni araç kenarda en fazla nerede belirebilir (kavşağa giden kenarda dur çizgisinin gerisi)? */
export function trafficSpawnMaxT(world: TrafficPlanWorld, to: number, halfLen: number): number {
  return world.isJunction(to) ? 1 - trafficStopDist(world, to) - halfLen - 0.01 : 0.95;
}

/**
 * `from` karosundan yeni araç çıkabilir mi? Kavşağa girmiş ya da geçiş hakkı almış bir araç bu karodan
 * geçecekse yeri ona ayrılmıştır; araya araç çıkarsa kavşağın içinde kalırdı.
 */
export function trafficSpawnClear(world: TrafficPlanWorld, agents: Iterable<TrafficPlanAgent>, from: number): boolean {
  const w = world.width ?? NO_WORLD_WIDTH;
  for (const a of agents) {
    if (!a.active) continue;
    if (a.to === from) return false;
    if (!a.ahead || !(a.grantedPrev || world.isJunction(a.from))) continue;
    let c = a.to;
    let open = 0;
    for (let k = 0; k < a.ahead.length && open < 2; k++) {
      c += TRAFFIC_DIR_DX[a.ahead[k]] + TRAFFIC_DIR_DY[a.ahead[k]] * w;
      if (c === from) return false;
      if (!world.isJunction(c)) open++;
    }
  }
  return true;
}

/**
 * Araç hedefine vardı mı? Hedef karonun ucu yeni yola çıkan araçla doluysa hedefin önünde duran araç da varmış
 * sayılır (kenara çeker); arkasındaki kavşağı kapatmaz. `still`: aracın kesintisiz durduğu süre (sn).
 */
export function trafficArrived(a: Pick<TrafficPlanAgent, 't' | 'endT'>, still: number): boolean {
  return a.t >= a.endT || (a.endT < 1 && a.t >= 0.15 && still > 0.8);
}

/**
 * Çıkışı uzun süre dolu kalan araç için denenecek diğer çıkışlar: yeri olan yönler, geri dönüş en sonda.
 * Hiçbir araç silinmez; dolaşarak hedefine gider. `roomDirs`: planlayıcı çıktısı.
 */
export function trafficDetourDirs(inDir: number, outDir: number, roomDirs: number, seed: number): number[] {
  const back = (inDir + 2) & 3;
  const list: number[] = [];
  for (let k = 0; k < 3; k++) {
    const d = (outDir + 1 + ((k + seed) % 3)) & 3;
    if (d !== back && roomDirs & (1 << d)) list.push(d);
  }
  if (back !== outDir && roomDirs & (1 << back)) list.push(back);
  return list;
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
    const p1x = cx + idx * R * 0.5 + rix;
    const p1y = cy + idy * R * 0.5 + riy;
    const p2x = cx + idx * R * 0.5 + rox;
    const p2y = cy + idy * R * 0.5 + roy;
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
