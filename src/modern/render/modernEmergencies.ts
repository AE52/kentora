// Kentora — Yangın ve suç olaylarının görünümü: alev/duman, enkaz, olay halkası, sirenli ekip araçları ve su jeti.
// Araç konumu simülasyondaki rotadan (gün + gün içi kesir) türetilir; görünüm durum tutmaz, kayıttan sonra aynen sürer.
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { unitPathPos, type EmergencyUnit, type IncidentKind, type ModernIncident } from '../sim/emergencies';
import type { ModernBuilding, ModernCityState } from '../sim/types';
import type { ModernWorldBounds } from './modernCamera';
import { getModernTex, modernTex } from './modernAssets';
import type { VehicleLiftResult } from './modernElevated';
import { emergencyPose } from './emergencyPose';
import type { TrafficPose } from './vehicleTraffic';

export interface EmergencyViewHost {
  isoX(gx: number, gy: number): number;
  isoY(gx: number, gy: number): number;
  laneDist(roadCode: number): number;
  isRoundabout(cell: number): boolean;
  /** (gx, gy): aracın gerçek konumu (tabliye yüksekliği altındaki zemine göredir). */
  roadLift(fromCell: number, toCell: number, t: number, gx: number, gy: number, out: VehicleLiftResult): void;
  /** Binanın ekrandaki görsel yüksekliği (px, dünya ölçeği). */
  buildingHeight(id: number): number;
  alertTexture(kind: IncidentKind): Texture | undefined;
}

interface UnitSprite {
  sprite: Sprite;
  texKey: string;
  used: boolean;
}

const UNIT_WIDTH: Record<IncidentKind, number> = { fire: 22, crime: 17 };
const DIR_KEYS = ['se', 'sw', 'nw', 'ne'] as const;

let flameTex: Texture | null = null;
let puffTex: Texture | null = null;
let glowTex: Texture | null = null;

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;
  draw(ctx);
  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  return tex;
}

function ensureTextures(): void {
  if (flameTex) return;
  flameTex = canvasTexture(48, 72, (ctx) => {
    const tongue = (scale: number, color: string): void => {
      const w = 20 * scale;
      const top = 68 - 62 * scale;
      ctx.beginPath();
      ctx.moveTo(24, top);
      ctx.bezierCurveTo(24 + w * 0.35, top + 20 * scale, 24 + w * 1.15, 40, 24 + w * 0.8, 56);
      ctx.quadraticCurveTo(24 + w * 0.5, 69, 24, 69);
      ctx.quadraticCurveTo(24 - w * 0.5, 69, 24 - w * 0.8, 56);
      ctx.bezierCurveTo(24 - w * 1.1, 42, 24 - w * 0.2, top + 26 * scale, 24, top);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.filter = 'blur(1.6px)';
    tongue(1, 'rgba(226, 62, 22, 0.85)');
    tongue(0.78, 'rgba(255, 130, 26, 0.95)');
    tongue(0.54, 'rgba(255, 205, 66, 0.98)');
    tongue(0.3, 'rgba(255, 248, 205, 1)');
  });
  puffTex = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
  glowTex = canvasTexture(64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

function rnd(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class ModernEmergencyView {
  /** Enkaz ve olay halkası (binaların altında). */
  readonly groundLayer = new Graphics();
  /** Alev, duman, su jeti (binaların üstünde). */
  readonly fxLayer = new Container();
  /** Tepe lambası ve alev parıltısı (toplamalı karışım). */
  readonly glowLayer = new Container();
  /** Uzak görünümde olay rozeti. */
  readonly badgeLayer = new Container();

  /** Grafik kalitesi: parçacık sayısı çarpanı ve yayılan ikincil parıltılar. */
  fxScale = 1;
  fullGlow = true;

  private readonly fxPool: Sprite[] = [];
  private readonly glowPool: Sprite[] = [];
  private readonly badgePool: Sprite[] = [];
  private readonly units = new Map<string, UnitSprite>();
  private fxUsed = 0;
  private glowUsed = 0;
  private badgeUsed = 0;
  private clock = 0;
  private drewGround = false;
  private readonly pose: TrafficPose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly lift: VehicleLiftResult = { liftPx: 0, inTunnel: false };

  constructor(
    private readonly host: EmergencyViewHost,
    private readonly vehiclesLayer: Container,
  ) {
    this.glowLayer.blendMode = 'add';
    this.fxLayer.sortableChildren = false;
  }

  clear(): void {
    for (const u of this.units.values()) u.sprite.destroy();
    this.units.clear();
    this.begin();
    this.end();
    this.groundLayer.clear();
    this.drewGround = false;
  }

  private begin(): void {
    this.fxUsed = 0;
    this.glowUsed = 0;
    this.badgeUsed = 0;
    for (const u of this.units.values()) u.used = false;
  }

  private end(): void {
    for (let i = this.fxUsed; i < this.fxPool.length; i++) this.fxPool[i].visible = false;
    for (let i = this.glowUsed; i < this.glowPool.length; i++) this.glowPool[i].visible = false;
    for (let i = this.badgeUsed; i < this.badgePool.length; i++) this.badgePool[i].visible = false;
    for (const [key, u] of this.units) {
      if (u.used) continue;
      u.sprite.destroy();
      this.units.delete(key);
    }
  }

  private take(pool: Sprite[], index: number, layer: Container, tex: Texture): Sprite {
    let sp = pool[index];
    if (!sp) {
      sp = new Sprite(tex);
      pool.push(sp);
      layer.addChild(sp);
    }
    if (sp.texture !== tex) sp.texture = tex;
    sp.visible = true;
    sp.anchor.set(0.5);
    return sp;
  }

  private fx(tex: Texture): Sprite {
    return this.take(this.fxPool, this.fxUsed++, this.fxLayer, tex);
  }

  private glow(x: number, y: number, size: number, color: number, alpha: number): void {
    const sp = this.take(this.glowPool, this.glowUsed++, this.glowLayer, glowTex!);
    sp.position.set(x, y);
    sp.scale.set(size / 64);
    sp.tint = color;
    sp.alpha = alpha;
  }

  /**
   * @param now   Simülasyon zamanı (gün + kesir)
   * @param hidden Yeraltı görünümü açıkken hiçbir şey çizilmez
   */
  update(
    dt: number,
    state: ModernCityState,
    now: number,
    vis: ModernWorldBounds,
    hidden: boolean,
    zoom: number,
    tint: number,
  ): void {
    const em = state.emergencies;
    const idle = !em || (em.incidents.length === 0 && em.returning.length === 0 && em.ruins.length === 0);
    if (idle || hidden) {
      if (this.drewGround || this.fxUsed > 0 || this.glowUsed > 0 || this.badgeUsed > 0 || this.units.size > 0) this.clear();
      return;
    }
    ensureTextures();
    this.clock += dt;
    this.begin();
    const g = this.groundLayer;
    g.clear();
    this.drewGround = true;

    for (const r of em.ruins) this.drawRuin(g, r.x, r.y, r.w, r.h, vis, r.untilTick - now);
    for (const inc of em.incidents) this.drawIncident(state, inc, vis, zoom);
    for (const inc of em.incidents) {
      if (inc.unit) this.drawUnit(state, `i${inc.id}`, inc.kind, inc.unit, now, true, vis, tint);
    }
    for (const r of em.returning) {
      this.drawUnit(state, `r${r.kind}${r.stationId}_${r.departTick}`, r.kind, r, now, false, vis, tint);
    }
    this.end();
  }

  private count(n: number, min: number): number {
    return Math.max(min, Math.round(n * this.fxScale));
  }

  private inView(x: number, y: number, vis: ModernWorldBounds): boolean {
    return x >= vis.minX && x <= vis.maxX && y >= vis.minY && y <= vis.maxY + 120;
  }

  private drawRuin(g: Graphics, x: number, y: number, w: number, h: number, vis: ModernWorldBounds, left: number): void {
    const { host } = this;
    const cx = host.isoX(x + w * 0.5, y + h * 0.5);
    const cy = host.isoY(x + w * 0.5, y + h * 0.5);
    if (!this.inView(cx, cy, vis)) return;
    const a = Math.min(1, left / 8);
    const p = (gx: number, gy: number): [number, number] => [host.isoX(gx, gy), host.isoY(gx, gy)];
    const i = 0.08;
    g.poly([...p(x + i, y + i), ...p(x + w - i, y + i), ...p(x + w - i, y + h - i), ...p(x + i, y + h - i)]).fill({
      color: 0x1b1715,
      alpha: 0.72 * a,
    });
    // Kömürleşmiş kiriş ve moloz parçaları
    const n = 5 + w * h * 3;
    for (let k = 0; k < n; k++) {
      const gx = x + 0.2 + rnd(k + x, y) * (w - 0.4);
      const gy = y + 0.2 + rnd(k + y, x + 9) * (h - 0.4);
      const px = host.isoX(gx, gy);
      const py = host.isoY(gx, gy);
      const s = 1.6 + rnd(k, 5) * 3;
      if (k % 3 === 0) {
        g.moveTo(px - s * 2, py + s * 0.6)
          .lineTo(px + s * 2, py - s * 1.1)
          .stroke({ width: 1.7, color: 0x3a2f29, alpha: a });
      } else {
        g.poly([px - s, py, px, py - s * 0.9, px + s, py, px, py + s * 0.5]).fill({
          color: k % 2 ? 0x5b5148 : 0x37302b,
          alpha: a,
        });
      }
    }
    // İlk günlerde ince duman tüter
    if (left > 14) {
      for (let k = 0; k < this.count(3, 1); k++) this.puff(cx + (k - 1) * 9, cy, k, 0x9a958f, 0.5, 44, 10);
    }
  }

  private puff(x: number, y: number, k: number, color: number, alpha: number, rise: number, size: number): void {
    const t = (this.clock * (0.28 + rnd(k, 3) * 0.12) + rnd(k, 1)) % 1;
    const sp = this.fx(puffTex!);
    sp.position.set(x + Math.sin(this.clock * 0.9 + k) * 2.5 + t * 13, y - t * rise);
    sp.scale.set((size * (0.55 + t * 1.5)) / 32);
    sp.tint = color;
    sp.alpha = alpha * Math.min(1, t * 6) * (1 - t);
  }

  private drawIncident(state: ModernCityState, inc: ModernIncident, vis: ModernWorldBounds, zoom: number): void {
    const { host } = this;
    const cx = host.isoX(inc.x + inc.w * 0.5, inc.y + inc.h * 0.5);
    const cy = host.isoY(inc.x + inc.w * 0.5, inc.y + inc.h * 0.5);
    if (!this.inView(cx, cy, vis)) return;
    const fire = inc.kind === 'fire';
    const color = fire ? 0xff7a2f : 0x5b9dff;
    const pulse = (this.clock * 0.85 + inc.id * 0.37) % 1;
    const rx = (inc.w + inc.h) * 17;
    for (const k of [pulse, (pulse + 0.5) % 1]) {
      this.groundLayer
        .ellipse(cx, cy, rx * (0.8 + k * 0.75), rx * 0.5 * (0.8 + k * 0.75))
        .stroke({ width: 2.2, color, alpha: 0.75 * (1 - k) });
    }

    if (fire) this.drawFire(state, inc, cx, cy);

    // Uzak görünümde bina rozetleri gizlenir: olay rozeti yine de görünsün
    if (zoom < 0.42) {
      const tex = host.alertTexture(inc.kind);
      if (tex) {
        const sp = this.take(this.badgePool, this.badgeUsed++, this.badgeLayer, tex);
        sp.position.set(cx, cy - host.buildingHeight(inc.buildingId) * 0.6 - 14 / zoom);
        sp.scale.set((0.5 + 0.05 * Math.sin(this.clock * 5)) / zoom);
        sp.alpha = 1;
      }
    }
  }

  private drawFire(state: ModernCityState, inc: ModernIncident, cx: number, cy: number): void {
    const { host } = this;
    const height = Math.max(26, host.buildingHeight(inc.buildingId));
    const k01 = Math.max(0.12, inc.intensity / 100);
    const area = Math.sqrt(inc.w * inc.h);
    const flames = this.count(4 + k01 * 7 * area, 3);
    // Duman önce (alevlerin arkasında yükselir)
    const puffs = this.count(8 + k01 * 12, 4);
    for (let k = 0; k < puffs; k++) {
      const ox = (rnd(k, inc.id) - 0.5) * inc.w * 26;
      this.puff(cx + ox, cy - height * 0.62, k + inc.id * 13, k % 3 === 0 ? 0x7a736c : k % 3 === 1 ? 0x4a4541 : 0x332f2d, 0.88, 84 + k01 * 70, 13 + k01 * 11);
    }
    for (let k = 0; k < flames; k++) {
      // Alevler çatı hattında ve cephede dağılır
      const u = rnd(k, inc.id + 3);
      const v = rnd(k, inc.id + 7);
      const gx = inc.x + 0.2 + u * (inc.w - 0.4);
      const gy = inc.y + 0.2 + v * (inc.h - 0.4);
      const up = height * (0.18 + 0.5 * rnd(k, inc.id + 11));
      const flick = 0.75 + 0.25 * Math.sin(this.clock * (9 + rnd(k, 2) * 7) + k * 2.1);
      const s = (0.2 + 0.24 * k01) * (0.7 + rnd(k, 17) * 0.6) * area ** 0.5;
      const sp = this.fx(flameTex!);
      sp.anchor.set(0.5, 0.95);
      sp.position.set(host.isoX(gx, gy) + Math.sin(this.clock * 6 + k) * 0.8, host.isoY(gx, gy) - up);
      sp.scale.set(s * (0.92 + 0.1 * Math.sin(this.clock * 11 + k * 3)), s * flick * 1.15);
      sp.tint = 0xffffff;
      sp.alpha = 0.95;
    }
    const beat = 0.85 + 0.15 * Math.sin(this.clock * 8 + inc.id);
    this.glow(cx, cy - height * 0.3, (90 + 70 * k01) * area * beat, 0xff7a26, 0.32 * k01 + 0.1);
    if (inc.phase === 'working' && inc.unit) this.drawWaterJet(state, inc, cx, cy - height * 0.45);
  }

  private drawWaterJet(state: ModernCityState, inc: ModernIncident, tx: number, ty: number): void {
    const u = inc.unit!;
    const w = state.grid.w;
    const cell = u.path[u.path.length - 1];
    const gx = (cell % w) + 0.5;
    const gy = Math.floor(cell / w) + 0.5;
    const sx = this.host.isoX(gx, gy);
    const sy = this.host.isoY(gx, gy) - 13;
    const arc = 16 + Math.hypot(tx - sx, ty - sy) * 0.22;
    const n = this.count(22, 9);
    for (let k = 0; k < n; k++) {
      const t = (k / n + this.clock * 1.6) % 1;
      const sp = this.fx(puffTex!);
      sp.position.set(
        sx + (tx - sx) * t + Math.sin(k * 9.1) * 2.4 * t,
        sy + (ty - sy) * t - Math.sin(t * Math.PI) * arc + Math.cos(k * 5.3) * 2 * t,
      );
      sp.scale.set((2.6 + t * 4.6) / 32);
      sp.tint = 0xd6f1ff;
      sp.alpha = 0.9 - t * 0.35;
    }
    // Isınan yüzeyden yükselen buhar
    for (let k = 0; k < this.count(4, 1); k++) this.puff(tx + (k - 1.5) * 6, ty, 40 + k, 0xf2f6fa, 0.55, 30, 9);
  }

  private drawUnit(
    state: ModernCityState,
    key: string,
    kind: IncidentKind,
    u: EmergencyUnit,
    now: number,
    siren: boolean,
    vis: ModernWorldBounds,
    tint: number,
  ): void {
    const { grid } = state;
    const { host } = this;
    const path = u.path;
    if (path.length === 0) return;
    const w = grid.w;
    const xy = (c: number): [number, number] => [c % w, Math.floor(c / w)];
    const pos = unitPathPos(u, now);
    let gx: number;
    let gy: number;
    let dir = 0;
    this.lift.liftPx = 0;
    this.lift.inTunnel = false;
    if (path.length === 1) {
      const [x, y] = xy(path[0]);
      gx = x + 0.5;
      gy = y + 0.5;
    } else {
      const i = Math.min(path.length - 2, Math.floor(pos));
      const t = Math.min(0.98, pos - i);
      // Sirenli araç şeridin orta çizgiye yakın kenarını kullanır (trafiği yanından geçer)
      const k = siren ? 0.45 : 1;
      const lane = (c: number): number => host.laneDist(grid.road[c]) * k;
      if (!emergencyPose(path, w, i, t, lane, (c) => host.isRoundabout(c), this.pose)) return;
      gx = this.pose.x;
      gy = this.pose.y;
      const { hx, hy } = this.pose;
      dir = Math.abs(hx) >= Math.abs(hy) ? (hx >= 0 ? 0 : 2) : hy >= 0 ? 1 : 3;
      host.roadLift(path[i], path[i + 1], t, gx, gy, this.lift);
    }
    const sx = host.isoX(gx, gy);
    const sy = host.isoY(gx, gy) - this.lift.liftPx;
    let us = this.units.get(key);
    if (!us) {
      const sprite = new Sprite(Texture.EMPTY);
      sprite.anchor.set(0.5, 0.82);
      this.vehiclesLayer.addChild(sprite);
      us = { sprite, texKey: '', used: true };
      this.units.set(key, us);
    }
    us.used = true;
    const sp = us.sprite;
    if (this.lift.inTunnel || !this.inView(sx, sy, vis)) {
      sp.visible = false;
      return;
    }
    const base = kind === 'fire' ? 'veh_firetruck' : 'veh_police';
    let texKey = `${base}_${DIR_KEYS[dir]}`;
    if (!modernTex[texKey]) texKey = `${kind === 'fire' ? 'veh_firetruck' : 'veh_car'}_${DIR_KEYS[dir]}`;
    if (us.texKey !== texKey) {
      us.texKey = texKey;
      sp.texture = getModernTex(texKey);
    }
    sp.scale.set(UNIT_WIDTH[kind] / Math.max(1, sp.texture.width));
    sp.position.set(sx, sy + 1.6);
    sp.zIndex = sy;
    sp.tint = tint;
    sp.visible = true;
    if (siren) {
      // Çakar: iki lamba sırayla yanar; yolun üstüne de hafif ışık düşer
      const on = Math.floor(this.clock * 6.5) % 2 === 0;
      const roof = sy - (kind === 'fire' ? 14 : 9.5);
      const a = 0x3f8cff;
      const b = kind === 'fire' ? 0x3f8cff : 0xff3b4a;
      this.glow(sx + (on ? -3.5 : 3.5), roof, 22, on ? a : b, 1);
      this.glow(sx + (on ? -3.5 : 3.5), roof, 9, 0xffffff, 0.95);
      if (this.fullGlow) this.glow(sx, sy - 3, 58, on ? a : b, 0.4);
    }
  }
}

/** Yangından hasarlı binanın is lekesi tonu (hasar 0..100 → çarpan rengi). */
export function scorchTint(b: ModernBuilding, burningDamage: number): number {
  const d = Math.max(b.fireDamage ?? 0, burningDamage);
  if (d <= 4) return 0xffffff;
  const k = 1 - Math.min(0.55, d / 140);
  const v = Math.round(255 * k);
  return (v << 16) | (Math.round(v * 0.97) << 8) | Math.round(v * 0.94);
}
