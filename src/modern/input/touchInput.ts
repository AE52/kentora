// Kentora — dokunmatik girdi durum makinesi (fare/klavye yolundan bağımsız).
//
// · İnceleme modunda tek parmak haritayı kaydırır, dokunma seçer.
// · Araç etkinken tek parmak çizer; ikinci parmak inerse çizim UYGULANMADAN iptal edilir ve gezinmeye geçilir.
// · İki parmak her zaman kaydırır + yakınlaştırır.
// Çizim, parmak eşiği geçince ya da kısa süre basılı kalınca başlar; böylece iki parmaklı hareketin ilk
// parmağı haritaya hiçbir şey yazmaz.

export interface TouchPoint {
  x: number;
  y: number;
}

/** pan: harita kaydır · drag: sürükleyerek çiz · aim: imleci taşı, bırakınca tıkla (bina, durak, eğri noktası). */
export type TouchToolMode = 'pan' | 'drag' | 'aim';

export interface TouchHost {
  mode(): TouchToolMode;
  tap(p: TouchPoint): void;
  drawStart(p: TouchPoint): void;
  drawMove(p: TouchPoint): void;
  drawEnd(p: TouchPoint): void;
  /** Süren çizimi iz bırakmadan geri al. */
  drawCancel(): void;
  aimMove(p: TouchPoint): void;
  aimEnd(p: TouchPoint): void;
  /** Hareketsiz uzun basış; işlendiyse true (parmak kalkınca dokunma sayılmaz). */
  longPress(p: TouchPoint): boolean;
  panBy(dx: number, dy: number): void;
  /** İki parmaklı hareket başladı. */
  pinchStart?(): void;
  /** Önceki orta noktadaki dünya konumu yeni orta noktanın altında kalacak biçimde ölçekle. */
  pinch(from: TouchPoint, to: TouchPoint, scale: number): void;
  fling(vx: number, vy: number): void;
}

type State = 'idle' | 'pending' | 'pan' | 'draw' | 'aim' | 'pinch' | 'done';

export const TOUCH_SLOP = 9;
/** Hareketsiz parmak bu süre sonunda çizime başlar (sürekli arazi fırçası için). */
const HOLD_DRAW_MS = 220;
const LONG_PRESS_MS = 550;

interface Finger extends TouchPoint {
  startX: number;
  startY: number;
}

export class TouchInput {
  private fingers = new Map<number, Finger>();
  private state: State = 'idle';
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private longTimer: ReturnType<typeof setTimeout> | null = null;
  private vx = 0;
  private vy = 0;
  private lastMove = 0;

  constructor(private readonly host: TouchHost) {}

  /** Haritada parmak var mı? */
  get active(): boolean {
    return this.fingers.size > 0;
  }

  private clearTimers(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    if (this.longTimer !== null) clearTimeout(this.longTimer);
    this.holdTimer = null;
    this.longTimer = null;
  }

  private pair(): [Finger, Finger] {
    const [a, b] = this.fingers.values();
    return [a, b];
  }

  down(id: number, x: number, y: number): void {
    this.fingers.set(id, { x, y, startX: x, startY: y });
    this.clearTimers();
    if (this.fingers.size === 1) {
      this.state = 'pending';
      this.vx = 0;
      this.vy = 0;
      const mode = this.host.mode();
      if (mode === 'drag') {
        this.holdTimer = setTimeout(() => {
          const f = this.fingers.get(id);
          if (this.state !== 'pending' || !f) return;
          this.state = 'draw';
          this.host.drawStart({ x: f.startX, y: f.startY });
        }, HOLD_DRAW_MS);
      } else {
        this.longTimer = setTimeout(() => {
          const f = this.fingers.get(id);
          if (this.state === 'pending' && f && this.host.longPress(f)) this.state = 'done';
        }, LONG_PRESS_MS);
      }
      return;
    }
    if (this.state === 'draw') this.host.drawCancel();
    this.state = this.fingers.size === 2 ? 'pinch' : this.state === 'pinch' ? 'pinch' : 'done';
    if (this.fingers.size === 2) this.host.pinchStart?.();
  }

  move(id: number, x: number, y: number, nowMs: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    if (this.state === 'pinch') {
      const [a, b] = this.pair();
      if (f !== a && f !== b) return;
      const from = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d0 = Math.hypot(a.x - b.x, a.y - b.y);
      f.x = x;
      f.y = y;
      const d1 = Math.hypot(a.x - b.x, a.y - b.y);
      const to = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Parmaklar üst üste gelince oran patlamasın
      this.host.pinch(from, to, d0 > 12 && d1 > 12 ? d1 / d0 : 1);
      return;
    }
    const dx = x - f.x;
    const dy = y - f.y;
    f.x = x;
    f.y = y;
    if (this.state === 'pending') {
      if (Math.hypot(x - f.startX, y - f.startY) < TOUCH_SLOP) return;
      this.clearTimers();
      const mode = this.host.mode();
      if (mode === 'pan') {
        this.state = 'pan';
        this.lastMove = nowMs;
        this.host.panBy(x - f.startX, y - f.startY);
      } else if (mode === 'drag') {
        this.state = 'draw';
        this.host.drawStart({ x: f.startX, y: f.startY });
        this.host.drawMove(f);
      } else {
        this.state = 'aim';
        this.host.aimMove(f);
      }
      return;
    }
    if (this.state === 'pan') {
      const dt = Math.max(1, nowMs - this.lastMove) / 1000;
      this.lastMove = nowMs;
      this.vx += (dx / dt - this.vx) * 0.35;
      this.vy += (dy / dt - this.vy) * 0.35;
      this.host.panBy(dx, dy);
    } else if (this.state === 'draw') this.host.drawMove(f);
    else if (this.state === 'aim') this.host.aimMove(f);
  }

  up(id: number, x: number, y: number, nowMs: number): void {
    const f = this.fingers.get(id);
    if (!f) return;
    this.fingers.delete(id);
    this.clearTimers();
    const p = { x, y };
    const st = this.state;
    if (st === 'pending') this.host.tap(p);
    else if (st === 'draw') this.host.drawEnd(p);
    else if (st === 'aim') this.host.aimEnd(p);
    else if (st === 'pan' && nowMs - this.lastMove < 60) this.host.fling(this.vx, this.vy);
    // İki parmaktan biri kalkınca kalan parmak çizmez/seçmez; hepsi kalkana kadar beklenir
    this.state = this.fingers.size === 0 ? 'idle' : this.fingers.size >= 2 ? 'pinch' : 'done';
  }

  /** Tarayıcı hareketi üstlendi / uygulama arka plana geçti: hiçbir şey uygulanmaz. */
  cancel(id?: number): void {
    if (id !== undefined && !this.fingers.has(id)) return;
    this.clearTimers();
    if (this.state === 'draw') this.host.drawCancel();
    if (id === undefined) this.fingers.clear();
    else this.fingers.delete(id);
    this.state = this.fingers.size === 0 ? 'idle' : 'done';
  }
}
