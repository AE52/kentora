// Kentora — Otobüs ve tramvayların dönel kavşakta adanın çevresinden dolaşması.
//
// Hat güzergâhı karo merkezlerinden geçer; dönel kavşağa denk gelen noktada düz çizgi yerine genel
// trafikle aynı halka yolu (roundaboutPath) izlenir. Araçların kendisi transitTraffic.ts ile genel
// trafiğe katılır; buradaki geometri güzergâh çizgileri ile trafiğe giremeyen hatlar içindir.

import { isElevatedRoadCode, roadStepLinked } from '../sim/roadElevation';
import type { ModernCityState } from '../sim/types';
import { roundaboutPath, roundaboutPose, type RoundaboutPath } from './roundaboutTraffic';
import { TRAFFIC_DIR_DX, TRAFFIC_DIR_DY, trafficDirOf } from './vehicleTraffic';

/** Zemin kotundaki dönel kavşak karoları (en az üç kollu). */
export function roundaboutCells(state: ModernCityState): Set<number> {
  const out = new Set<number>();
  const { grid, intersections } = state;
  if (!intersections) return out;
  for (const key of Object.keys(intersections)) {
    if (intersections[key]?.mode !== 'roundabout') continue;
    const comma = key.indexOf(',');
    const x = Number(key.slice(0, comma));
    const y = Number(key.slice(comma + 1));
    if (comma < 0 || !(x >= 0 && y >= 0 && x < grid.w && y < grid.h)) continue;
    const i = y * grid.w + x;
    if (grid.road[i] === 0 || isElevatedRoadCode(grid.roadElev[i])) continue;
    let links = 0;
    for (let d = 0; d < 4; d++) {
      const nx = x + TRAFFIC_DIR_DX[d];
      const ny = y + TRAFFIC_DIR_DY[d];
      if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) continue;
      const j = ny * grid.w + nx;
      if (grid.road[j] > 0 && roadStepLinked(grid, i, j, d & 1)) links++;
    }
    if (links >= 3) out.add(i);
  }
  return out;
}

/** Güzergâh noktasındaki halka yolu. */
export interface RouteRing {
  path: RoundaboutPath;
  inDir: number;
  cx: number;
  cy: number;
}

/** Güzergâhın `i` noktası dönel kavşaktaysa halka yolu, değilse null. */
export function routeRingAt(
  pts: ReadonlyArray<{ x: number; y: number }>,
  i: number,
  closed: boolean,
  cell: number,
  rings: ReadonlySet<number>,
  lane: number,
): RouteRing | null {
  if (!rings.has(cell)) return null;
  const n = pts.length;
  const prev = i > 0 ? pts[i - 1] : closed ? pts[n - 2] : null;
  const next = i < n - 1 ? pts[i + 1] : closed ? pts[1] : null;
  if (!prev || !next) return null;
  const inDir = trafficDirOf(pts[i].x - prev.x, pts[i].y - prev.y);
  const outDir = trafficDirOf(next.x - pts[i].x, next.y - pts[i].y);
  if (inDir < 0 || outDir < 0) return null;
  return { path: roundaboutPath(inDir, outDir, lane, lane), inDir, cx: pts[i].x + 0.5, cy: pts[i].y + 0.5 };
}

const pose = { x: 0, y: 0, hx: 0, hy: 0 };

/**
 * `lo → hi` bölümünün başından `o` uzaklığındaki örnek. Halkadaysa konum ve yön `out`'a yazılır, true döner;
 * düz kısımda yalnızca `out.t` (bölüm içi oran) düzeltilir.
 */
export function sampleRouteRing(
  a: RouteRing | null,
  b: RouteRing | null,
  o: number,
  segLen: number,
  out: { gx: number; gy: number; dx: number; dy: number; t: number },
): boolean {
  const la = a ? a.path.length / 2 : 0;
  const lb = b ? b.path.length / 2 : 0;
  let r: RouteRing;
  let s: number;
  if (a && o < la) {
    r = a;
    s = la + o;
    out.t = (0.5 * o) / la;
  } else if (b && segLen - o < lb) {
    r = b;
    s = lb - (segLen - o);
    out.t = 1 - (0.5 * (segLen - o)) / lb;
  } else {
    const t0 = a ? 0.5 : 0;
    const t1 = b ? 0.5 : 1;
    out.t = t0 + ((t1 - t0) * (o - la)) / Math.max(1e-6, segLen - la - lb);
    return false;
  }
  roundaboutPose(r.path, r.inDir, r.cx, r.cy, s, pose);
  out.gx = pose.x;
  out.gy = pose.y;
  out.dx = pose.hx;
  out.dy = pose.hy;
  return true;
}
