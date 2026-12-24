// Kentora — Yükseltilmiş yol / köprü / tünel ve elektrik hattı yükseklik yardımcıları (renderer).
//
// Kot modeli sim/roadElevation.ts içindedir; bu modül yalnızca ekran yüksekliği (px) ve
// köprüye özgü çizim parçalarını (çelik kafes korkuluk, su içi ayak köpüğü) sağlar.

import {
  AXIS_EW,
  AXIS_NS,
  ROAD_LEVEL_PX,
  ROAD_MAX_LIFT_PX,
  isTunnelRoadCode,
  roadElevCodeOnLayer,
  roadElevLiftPx,
  roadLayerOnAxis,
  isElevatedRoadCode,
} from '../sim/roadElevation';
import type { ModernGrid } from '../sim/types';
import type { ParapetSpan } from './parapetEnds';
import { deckField } from './deckProfile';
import { terrainField } from './modernTerrain';

export { ROAD_LEVEL_PX, ROAD_MAX_LIFT_PX };

/** Yol tuvalinin üst boşluğu: en yüksek tabliye + korkuluk/kafes payı. */
export const ELEVATED_CANVAS_PAD_TOP = ROAD_MAX_LIFT_PX + 18;

/**
 * Arazi kabartmasının ekran yüksekliği (px): (gx,gy) karosunun merkezindeki zemin yüksekliği.
 * Kaynak, renderer'ın kabartmalı arazi ağıyla aynı alandır (modernTerrain.terrainField; su karolarında
 * su yüzeyi). Not: renderer'ın isoY()'si bu kaldırmayı zaten içerir; bu değer düz (flatIsoY) koordinata
 * eklenecek mutlak zemin yüksekliğidir. Yol kotu kaldırmaları (roadElevLiftPx) yerel zemine görelidir.
 */
export function terrainLiftPx(grid: ModernGrid, gx: number, gy: number): number {
  if (terrainField.w !== grid.w || terrainField.h !== grid.h) return 0;
  return terrainField.zAt(gx + 0.5, gy + 0.5);
}

export interface VehicleLiftResult {
  liftPx: number;
  inTunnel: boolean;
}

/**
 * Araç `fromCell → toCell` adımında `t` (0..1) konumundayken ekran yüksekliği ve tünel içi bilgisi.
 * Katlı kesişim karosunda araç hareket ekseninin katmanını (üst geçit / alt yol) kullanır.
 * Sonuç, aracın bulunduğu (gx, gy) noktasındaki (yoksa şerit ortasındaki) zemine göredir; tabliyenin mutlak
 * yüksekliği deckField'den gelir, böylece araç vadinin üstündeki düz köprüden ayrılmaz.
 */
export function vehicleRoadLift(
  grid: ModernGrid,
  fromCell: number,
  toCell: number,
  t: number,
  out: VehicleLiftResult,
  gx?: number,
  gy?: number,
): VehicleLiftResult {
  const w = grid.w;
  const axis = fromCell === toCell ? -1 : Math.abs(toCell - fromCell) === 1 && Math.floor(toCell / w) === Math.floor(fromCell / w) ? AXIS_EW : AXIS_NS;
  let codeA: number;
  let codeB: number;
  if (axis < 0) {
    codeA = grid.roadElev[fromCell];
    codeB = codeA;
  } else {
    const la = roadLayerOnAxis(grid, fromCell, axis);
    const lb = roadLayerOnAxis(grid, toCell, axis);
    codeA = la >= 0 ? roadElevCodeOnLayer(grid, fromCell, la) : 0;
    codeB = lb >= 0 ? roadElevCodeOnLayer(grid, toCell, lb) : 0;
  }
  const tunA = isTunnelRoadCode(codeA);
  const tunB = isTunnelRoadCode(codeB);
  out.inTunnel = (tunA && tunB) || (tunA && t < 0.6) || (tunB && t > 0.4);
  // Katlı geçidin altındaki yolda: araç üst tabliyenin altında kalır (görünmez)
  if (!out.inTunnel && axis >= 0 && (t < 0.36 || t > 0.64)) {
    const under = t < 0.36 ? fromCell : toCell;
    const rx = (grid as { roadX?: Uint8Array }).roadX;
    if (rx && rx[under] > 0 && roadLayerOnAxis(grid, under, axis) === 0) {
      const xCode = roadElevCodeOnLayer(grid, under, 1);
      if (roadElevLiftPx(xCode) > roadElevLiftPx(t < 0.36 ? codeA : codeB)) out.inTunnel = true;
    }
  }
  if (out.inTunnel || (!isElevatedRoadCode(codeA) && !isElevatedRoadCode(codeB))) {
    out.liftPx = 0;
    return out;
  }
  if (!deckField.ready(grid)) {
    out.liftPx = roadElevLiftPx(codeA) * (1 - t) + roadElevLiftPx(codeB) * t;
    return out;
  }
  const za = axis < 0 ? deckField.surfaceZ(grid, fromCell, 0) : deckField.surfaceZOnAxis(grid, fromCell, axis);
  const zb = axis < 0 ? za : deckField.surfaceZOnAxis(grid, toCell, axis);
  const ax = fromCell % w;
  const ay = (fromCell - ax) / w;
  const bx = toCell % w;
  const by = (toCell - bx) / w;
  out.liftPx = za + (zb - za) * t - terrainField.zAt(gx ?? ax + 0.5 + (bx - ax) * t, gy ?? ay + 0.5 + (by - ay) * t);
  return out;
}

type IsoFn = (gx: number, gy: number) => number;

/**
 * Su üstü köprü karosunun bir kenarına çelik kafes (Warren) korkuluk çizer.
 * Kenar, karonun `axis` boyunca uzanan `side` (−1 / +1) tarafındadır.
 */
export function drawBridgeTrussEdge(
  ctx: CanvasRenderingContext2D,
  isoX: IsoFn,
  isoY: IsoFn,
  x: number,
  y: number,
  axis: number,
  side: -1 | 1,
  half: number,
  span: ParapetSpan,
  sunlit: boolean,
): void {
  const off = 0.5 + side * half;
  // Kenar çizgisi uç noktaları (grid koordinatları)
  const ax = axis === AXIS_EW ? x + span.t0 : x + off;
  const ay = axis === AXIS_EW ? y + off : y + span.t0;
  const bx = axis === AXIS_EW ? x + span.t1 : x + off;
  const by = axis === AXIS_EW ? y + off : y + span.t1;
  const { lift0, lift1 } = span;
  const trussH = 9;
  const segs = Math.max(1, Math.round((span.t1 - span.t0) * 3));
  const top: number[] = [];
  const bot: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const gx = ax + (bx - ax) * t;
    const gy = ay + (by - ay) * t;
    const l = lift0 + (lift1 - lift0) * t;
    bot.push(isoX(gx, gy), isoY(gx, gy) - l);
    top.push(isoX(gx, gy), isoY(gx, gy) - l - trussH);
  }
  const chord = sunlit ? '#3f6f8f' : '#2c4f68';
  const web = sunlit ? 'rgba(92, 150, 186, 0.95)' : 'rgba(58, 104, 134, 0.95)';
  ctx.lineCap = 'round';
  // Diyagonaller (Warren): alt→üst→alt zikzak
  ctx.beginPath();
  for (let i = 0; i < segs; i++) {
    const b0x = bot[i * 2];
    const b0y = bot[i * 2 + 1];
    const t1x = top[i * 2 + 2];
    const t1y = top[i * 2 + 3];
    if (i % 2 === 0) {
      ctx.moveTo(b0x, b0y);
      ctx.lineTo(t1x, t1y);
    } else {
      ctx.moveTo(top[i * 2], top[i * 2 + 1]);
      ctx.lineTo(bot[i * 2 + 2], bot[i * 2 + 3]);
    }
    // Dikmeler
    ctx.moveTo(bot[i * 2], bot[i * 2 + 1]);
    ctx.lineTo(top[i * 2], top[i * 2 + 1]);
  }
  ctx.strokeStyle = web;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  // Üst ve alt başlık
  ctx.beginPath();
  ctx.moveTo(top[0], top[1]);
  for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1]);
  ctx.moveTo(bot[0], bot[1]);
  for (let i = 2; i < bot.length; i += 2) ctx.lineTo(bot[i], bot[i + 1]);
  ctx.strokeStyle = chord;
  ctx.lineWidth = 2.0;
  ctx.stroke();
  // Üst başlık parlak çizgisi
  ctx.beginPath();
  ctx.moveTo(top[0], top[1] - 0.8);
  for (let i = 2; i < top.length; i += 2) ctx.lineTo(top[i], top[i + 1] - 0.8);
  ctx.strokeStyle = 'rgba(190, 226, 246, 0.55)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

/** Su içindeki köprü ayağının tabanına dalga köpüğü halkası. */
export function drawPierFoam(ctx: CanvasRenderingContext2D, cx: number, cy: number, wide: boolean): void {
  const rx = wide ? 9.5 : 7.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1.5, rx, rx * 0.42, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(214, 238, 250, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(cx + 1.5, cy + 2.5, rx * 1.45, rx * 0.6, 0, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.strokeStyle = 'rgba(214, 238, 250, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

/** Önizleme/etiketler için kot rozet rengi. */
export function roadLevelTint(level: number): number {
  if (level < 0) return 0xf0b44c;
  if (level === 0) return 0x3ec49a;
  return level >= 3 ? 0x9b7bff : 0x5fb6ff;
}
