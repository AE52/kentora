// Kentora — Üstel sönümlü 2:1 izometrik kamera denetleyicisi.
import type { Container } from 'pixi.js';
import { CAMERA_PAN_KEYS, isTypingTarget, normalizeKey } from '../shortcuts';

const PAN_KEYS: ReadonlySet<string> = new Set(Object.values(CAMERA_PAN_KEYS).flat());

export interface ModernWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface DragState {
  startX: number;
  startY: number;
  originWorldX: number;
  originWorldY: number;
  button: number;
}

interface FocusGoal {
  wx: number;
  wy: number;
  zoom: number;
  elapsed: number;
}

/**
 * Tekerlek yakınlaştırması (imleç odaklı, log-uzayında), orta/sağ tuş sürükleme
 * ve WASD/ok tuşlarıyla üstel sönümlü (`1 - exp(-k*dt)`) pürüzsüz kamera.
 * Sol fare tuşu araç etkileşimi için tamamen serbest bırakılır.
 */
export class ModernCamera {
  readonly minZoom: number;
  readonly maxZoom: number;
  bounds: ModernWorldBounds = { minX: -4800, minY: -200, maxX: 4800, maxY: 4800 };

  private mounted = false;
  private hasPositioned = false;
  private drag: DragState | null = null;
  private keys = new Set<string>();
  private targetZoom = 0.85;
  private zoomAnchorScreen: { sx: number; sy: number } | null = null;
  private zoomAnchorWorld: { x: number; y: number } | null = null;
  private panVx = 0;
  private panVy = 0;
  private focusGoal: FocusGoal | null = null;
  private transformVersion = 1;
  private cachedRect: { left: number; top: number; width: number; height: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private userPanInterrupted = false;
  private followTargetZoom: number | null = null;
  private shakeTime = 0;
  private shakeDuration = 0;
  private shakeIntensity = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;

  constructor(
    private readonly world: Container,
    private readonly canvas: HTMLCanvasElement,
    minZoom = 0.28,
    maxZoom = 2.6,
  ) {
    this.minZoom = minZoom;
    this.maxZoom = maxZoom;
    this.targetZoom = Math.max(minZoom, Math.min(maxZoom, world.scale.x || 0.85));
  }

  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.refreshCanvasRect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.cachedRect = null;
        this.transformVersion++;
      });
      this.resizeObserver.observe(this.canvas);
    }
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.stopMotion();
    this.drag = null;
    this.keys.clear();
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.cachedRect = null;
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  getTransformVersion(): number {
    return this.transformVersion;
  }

  getViewportSize(): { width: number; height: number } {
    const r = this.getCanvasRect();
    return { width: r.width, height: r.height };
  }

  consumeUserPanInterrupt(): boolean {
    if (!this.userPanInterrupted) return false;
    this.userPanInterrupted = false;
    return true;
  }

  isUserPanning(): boolean {
    return this.drag !== null || this.keys.size > 0;
  }

  triggerShake(durationSec: number, intensityPx: number): void {
    const dur = Math.max(0.1, durationSec);
    this.shakeDuration = dur;
    this.shakeTime = dur;
    this.shakeIntensity = Math.max(0.5, intensityPx);
  }

  getShakeOffset(): { x: number; y: number } {
    return { x: this.shakeOffsetX, y: this.shakeOffsetY };
  }

  requestFollowZoom(minZoom: number): void {
    const cur = this.getZoom();
    if (cur < minZoom) {
      this.followTargetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, minZoom));
    } else {
      this.followTargetZoom = null;
    }
  }

  followWorld(wx: number, wy: number, dtSec: number): void {
    if (!this.mounted || this.drag !== null || this.keys.size > 0) return;
    if (this.zoomAnchorScreen && this.zoomAnchorWorld) return;
    const dt = Math.min(0.06, Math.max(0.001, dtSec));
    const r = this.getCanvasRect();
    const vw = r.width;
    const vh = r.height;
    const curZ = Math.max(0.0001, this.world.scale.x);
    let nextZ = curZ;
    if (this.followTargetZoom !== null) {
      const kZoom = 1 - Math.exp(-dt * 6.0);
      nextZ = Math.exp(Math.log(curZ) + (Math.log(this.followTargetZoom) - Math.log(curZ)) * kZoom);
      if (Math.abs(this.followTargetZoom - nextZ) <= 0.005) {
        nextZ = this.followTargetZoom;
        this.followTargetZoom = null;
      }
      this.targetZoom = nextZ;
    }
    const curWx = (vw * 0.5 - this.world.x) / curZ;
    const curWy = (vh * 0.5 - this.world.y) / curZ;
    const kPos = 1 - Math.exp(-dt * 8.0);
    const nextWx = curWx + (wx - curWx) * kPos;
    const nextWy = curWy + (wy - curWy) * kPos;

    const prevX = this.world.x;
    const prevY = this.world.y;
    const prevS = this.world.scale.x;
    this.focusGoal = null;
    this.world.scale.set(nextZ);
    this.world.position.set(vw * 0.5 - nextWx * nextZ, vh * 0.5 - nextWy * nextZ);
    this.clamp();
    if (
      Math.abs(this.world.x - prevX) > 0.08 ||
      Math.abs(this.world.y - prevY) > 0.08 ||
      Math.abs(this.world.scale.x - prevS) > 0.0002
    ) {
      this.transformVersion++;
    }
  }

  private getCanvasRect(): { left: number; top: number; width: number; height: number } {
    if (!this.cachedRect) {
      this.refreshCanvasRect();
    }
    return this.cachedRect!;
  }

  private refreshCanvasRect(): void {
    const r = this.canvas.getBoundingClientRect();
    this.cachedRect = {
      left: r.left,
      top: r.top,
      width: r.width || this.canvas.clientWidth || 1280,
      height: r.height || this.canvas.clientHeight || 800,
    };
  }

  private onResize = (): void => {
    this.cachedRect = null;
    this.transformVersion++;
  };

  stopMotion(): void {
    this.focusGoal = null;
    this.followTargetZoom = null;
    this.zoomAnchorScreen = null;
    this.zoomAnchorWorld = null;
    this.panVx = 0;
    this.panVy = 0;
    this.targetZoom = this.getZoom();
  }

  getZoom(): number {
    return Math.max(this.minZoom, Math.min(this.maxZoom, this.world.scale.x || 0.85));
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.getCanvasRect();
    const s = Math.max(0.0001, this.world.scale.x);
    return {
      x: (clientX - r.left - this.world.x) / s,
      y: (clientY - r.top - this.world.y) / s,
    };
  }

  getVisibleWorldBounds(pad = 0): ModernWorldBounds {
    const r = this.getCanvasRect();
    const w = r.width;
    const h = r.height;
    const s = Math.max(0.0001, this.world.scale.x);
    return {
      minX: -this.world.x / s - pad,
      minY: -this.world.y / s - pad,
      maxX: (w - this.world.x) / s + pad,
      maxY: (h - this.world.y) / s + pad,
    };
  }

  centerOnWorld(wx: number, wy: number, zoom?: number, instant = false): void {
    const targetZ =
      zoom !== undefined
        ? Math.max(this.minZoom, Math.min(this.maxZoom, zoom))
        : (this.focusGoal?.zoom ?? this.getZoom());

    this.zoomAnchorScreen = null;
    this.zoomAnchorWorld = null;
    this.panVx = 0;
    this.panVy = 0;
    this.targetZoom = targetZ;

    if (instant || !this.hasPositioned || !this.mounted) {
      this.hasPositioned = true;
      this.focusGoal = null;
      this.refreshCanvasRect();
      const r = this.getCanvasRect();
      this.world.scale.set(targetZ);
      this.world.position.set(r.width * 0.5 - wx * targetZ, r.height * 0.5 - wy * targetZ);
      this.clamp();
      this.transformVersion++;
      return;
    }

    this.focusGoal = { wx, wy, zoom: targetZ, elapsed: 0 };
  }

  update(dtSec: number): void {
    if (!this.mounted) return;
    const dt = Math.min(0.06, Math.max(0.001, dtSec));
    let moved = false;

    // 1. Pürüzsüz hedef odaklama
    if (this.focusGoal) {
      const g = this.focusGoal;
      g.elapsed += dt;
      const r = this.getCanvasRect();
      const vw = r.width;
      const vh = r.height;
      const curZ = Math.max(0.0001, this.world.scale.x);
      const curWx = (vw * 0.5 - this.world.x) / curZ;
      const curWy = (vh * 0.5 - this.world.y) / curZ;

      const kPos = 1 - Math.exp(-dt * 9.0);
      const kZoom = 1 - Math.exp(-dt * 8.5);
      const nextZ = Math.exp(Math.log(curZ) + (Math.log(g.zoom) - Math.log(curZ)) * kZoom);
      const nextWx = curWx + (g.wx - curWx) * kPos;
      const nextWy = curWy + (g.wy - curWy) * kPos;

      const zoomDone = Math.abs(g.zoom - nextZ) <= 0.0015 * Math.max(0.25, g.zoom);
      const posDone = Math.hypot(g.wx - nextWx, g.wy - nextWy) <= 1.2 / Math.max(0.2, nextZ);

      if ((zoomDone && posDone) || g.elapsed > 1.35) {
        this.world.scale.set(g.zoom);
        this.world.position.set(vw * 0.5 - g.wx * g.zoom, vh * 0.5 - g.wy * g.zoom);
        this.targetZoom = g.zoom;
        this.focusGoal = null;
      } else {
        this.world.scale.set(nextZ);
        this.world.position.set(vw * 0.5 - nextWx * nextZ, vh * 0.5 - nextWy * nextZ);
      }
      this.clamp();
      moved = true;
    }

    // 2. İmleç odaklı tekerlek yakınlaştırması (log-uzayı üstel sönümleme)
    if (this.zoomAnchorScreen && this.zoomAnchorWorld) {
      const cur = Math.max(0.0001, this.world.scale.x);
      const diff = this.targetZoom - cur;
      let next: number;
      if (Math.abs(diff) < 0.0005 * Math.max(0.25, cur)) {
        next = this.targetZoom;
      } else {
        const k = 1 - Math.exp(-dt * 15);
        next = Math.exp(Math.log(cur) + (Math.log(this.targetZoom) - Math.log(cur)) * k);
      }
      this.world.scale.set(next);
      this.world.x = this.zoomAnchorScreen.sx - this.zoomAnchorWorld.x * next;
      this.world.y = this.zoomAnchorScreen.sy - this.zoomAnchorWorld.y * next;
      this.clamp();
      moved = true;
      if (next === this.targetZoom) {
        this.zoomAnchorScreen = null;
        this.zoomAnchorWorld = null;
      }
    }

    // 3. WASD / Ok tuşları ile üstel sönümlü yumuşak kaydırma
    let ix = 0;
    let iy = 0;
    const held = (names: readonly string[]): boolean => names.some((k) => this.keys.has(k));
    if (held(CAMERA_PAN_KEYS.left)) ix += 1;
    if (held(CAMERA_PAN_KEYS.right)) ix -= 1;
    if (held(CAMERA_PAN_KEYS.up)) iy += 1;
    if (held(CAMERA_PAN_KEYS.down)) iy -= 1;

    const hasInput = ix !== 0 || iy !== 0;
    if (hasInput) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;
      this.focusGoal = null;
      this.zoomAnchorScreen = null;
      this.zoomAnchorWorld = null;
      this.userPanInterrupted = true;
    }

    const maxPanSpeed = 920;
    const tvx = ix * maxPanSpeed;
    const tvy = iy * maxPanSpeed;
    const rate = hasInput ? 12.5 : 10.5;
    const kPan = 1 - Math.exp(-dt * rate);
    this.panVx += (tvx - this.panVx) * kPan;
    this.panVy += (tvy - this.panVy) * kPan;

    if (!hasInput && Math.hypot(this.panVx, this.panVy) < 1.5) {
      this.panVx = 0;
      this.panVy = 0;
    } else if (this.panVx !== 0 || this.panVy !== 0) {
      this.world.x += this.panVx * dt;
      this.world.y += this.panVy * dt;
      this.clamp();
      moved = true;
    }

    // 4. Yumuşak sönümlü kamera sarsıntısı (deprem vb. kısa geri bildirim)
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const ratio = this.shakeDuration > 0 ? this.shakeTime / this.shakeDuration : 0;
      const amp = this.shakeIntensity * Math.pow(ratio, 1.5);
      const phase = (this.shakeDuration - this.shakeTime) * 42;
      this.shakeOffsetX = Math.sin(phase) * amp;
      this.shakeOffsetY = Math.cos(phase * 1.37) * amp * 0.72;
    } else if (this.shakeOffsetX !== 0 || this.shakeOffsetY !== 0) {
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
    }

    if (moved) {
      this.transformVersion++;
    }
  }

  private clamp(): void {
    const r = this.getCanvasRect();
    const vw = r.width;
    const vh = r.height;
    const s = Math.max(0.0001, this.world.scale.x);
    const b = this.bounds;
    const xLo = vw * 0.35 - b.maxX * s;
    const xHi = vw * 0.65 - b.minX * s;
    const yLo = vh * 0.35 - b.maxY * s;
    const yHi = vh * 0.65 - b.minY * s;
    this.world.x = xLo <= xHi ? Math.min(xHi, Math.max(xLo, this.world.x)) : (xLo + xHi) * 0.5;
    this.world.y = yLo <= yHi ? Math.min(yHi, Math.max(yLo, this.world.y)) : (yLo + yHi) * 0.5;
  }

  // --- Dokunmatik gezinme (input/touchInput.ts çağırır) ---

  private beginDirectMove(): void {
    this.focusGoal = null;
    this.followTargetZoom = null;
    this.zoomAnchorScreen = null;
    this.zoomAnchorWorld = null;
    this.panVx = 0;
    this.panVy = 0;
    this.targetZoom = this.getZoom();
    this.userPanInterrupted = true;
  }

  /** Haritayı parmakla birebir kaydır (CSS pikseli). */
  panBy(dx: number, dy: number): void {
    this.beginDirectMove();
    this.world.x += dx;
    this.world.y += dy;
    this.clamp();
    this.transformVersion++;
  }

  /** İki parmaklı hareketin başındaki ölçek; sınırda kırpılmadan izlenir. */
  private pinchZoom = 0;

  beginPinch(): void {
    this.pinchZoom = this.getZoom();
  }

  /** İki parmak: `from` altındaki dünya noktası `to` altında kalır, ölçek `scale` ile çarpılır. */
  pinchBy(fromX: number, fromY: number, toX: number, toY: number, scale: number): void {
    this.beginDirectMove();
    const r = this.getCanvasRect();
    const cur = Math.max(0.0001, this.world.scale.x);
    // Parmaklar olaylarda sırayla ilerler: aralık bir açılıp bir kapanır. Kırpılmış ölçekle çarpılsaydı en uzak ya da
    // en yakın sınırda iki parmakla kaydırmak haritayı yakınlaştırır/uzaklaştırırdı.
    this.pinchZoom = (this.pinchZoom || cur) * scale;
    const next = Math.max(this.minZoom, Math.min(this.maxZoom, this.pinchZoom));
    const wx = (fromX - r.left - this.world.x) / cur;
    const wy = (fromY - r.top - this.world.y) / cur;
    this.world.scale.set(next);
    this.world.position.set(toX - r.left - wx * next, toY - r.top - wy * next);
    this.targetZoom = next;
    this.clamp();
    this.transformVersion++;
  }

  /** Parmak kalkınca kalan hız; update() içindeki sönümle durur. */
  fling(vx: number, vy: number): void {
    const v = Math.hypot(vx, vy);
    if (v < 60) return;
    const k = Math.min(1, 1800 / v);
    this.panVx = vx * k;
    this.panVy = vy * k;
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.mounted) return;
    // Yalnızca orta (1) ve sağ (2) tuş ile harita sürüklemesi; sol tuş araçlara ait.
    if (e.button !== 1 && e.button !== 2) return;
    this.refreshCanvasRect();
    this.focusGoal = null;
    this.zoomAnchorScreen = null;
    this.zoomAnchorWorld = null;
    this.panVx = 0;
    this.panVy = 0;
    this.userPanInterrupted = true;
    this.drag = {
      startX: e.clientX,
      startY: e.clientY,
      originWorldX: this.world.x,
      originWorldY: this.world.y,
      button: e.button,
    };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.mounted || !this.drag) return;
    const dx = e.clientX - this.drag.startX;
    const dy = e.clientY - this.drag.startY;
    this.world.x = this.drag.originWorldX + dx;
    this.world.y = this.drag.originWorldY + dy;
    this.clamp();
    this.transformVersion++;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.drag) return;
    if (e.button === this.drag.button || e.type === 'pointercancel') {
      this.drag = null;
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.mounted) return;
    e.preventDefault();
    this.refreshCanvasRect();
    const r = this.getCanvasRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const hadAnchor = this.zoomAnchorScreen !== null;
    this.focusGoal = null;
    this.followTargetZoom = null;
    const cur = Math.max(0.0001, this.world.scale.x);
    this.zoomAnchorScreen = { sx, sy };
    this.zoomAnchorWorld = {
      x: (sx - this.world.x) / cur,
      y: (sy - this.world.y) / cur,
    };
    const rawDelta = e.deltaMode === 1 ? e.deltaY * 18 : e.deltaMode === 2 ? e.deltaY * 180 : e.deltaY;
    const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
    const factor = Math.exp(-clampedDelta * 0.00145);
    const baseTarget = hadAnchor ? this.targetZoom : cur;
    this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, baseTarget * factor));
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.mounted) return;
    if (isTypingTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const key = normalizeKey(e);
    // Odaktaki kaydırıcı ok tuşlarını kendisi kullanır
    if (key.startsWith('arrow') && e.target instanceof HTMLInputElement) return;
    if (PAN_KEYS.has(key)) this.keys.add(key);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(normalizeKey(e));
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.drag = null;
    this.panVx = 0;
    this.panVy = 0;
  };
}
