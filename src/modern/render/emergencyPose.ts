// Kentora — Olay ekibinin rota kenarındaki pozu: düz şerit, dönüş yayı ya da dönel kavşakta halka yolu.
// Ekip aracı trafik planlayıcısına girmez (sirenli araca yol verilir); varış süresi yalnız simülasyondaki rotadandır.

import { ROUNDABOUT_ZONE, roundaboutPath, roundaboutPose } from './roundaboutTraffic';
import { trafficDirOf, trafficVehiclePose, type TrafficPose } from './vehicleTraffic';

/**
 * `path[i] → path[i+1]` kenarının t konumundaki poz; kenar geçersizse false.
 * `lane`: karonun orta çizgiden şerit ofseti (sirenli araçta daraltılmış olabilir).
 */
export function emergencyPose(
  path: readonly number[],
  gridW: number,
  i: number,
  t: number,
  lane: (cell: number) => number,
  isRoundabout: (cell: number) => boolean,
  out: TrafficPose,
): boolean {
  const dirAt = (k: number): number => {
    if (k < 0 || k + 1 >= path.length) return -1;
    const a = path[k];
    const b = path[k + 1];
    return trafficDirOf((b % gridW) - (a % gridW), Math.floor(b / gridW) - Math.floor(a / gridW));
  };
  const dir = dirAt(i);
  if (dir < 0) return false;
  const prev = dirAt(i - 1);
  const next = dirAt(i + 1);
  const mid = (k: number): number => (lane(path[k]) + lane(path[k + 1])) / 2;
  // Halka yolu kenar ortalarından başlar/biter: düz şeritle aynı noktada birleşir
  const entering = t >= ROUNDABOUT_ZONE;
  const j = entering ? i + 1 : i;
  const inDir = entering ? dir : prev;
  const outDir = entering ? next : dir;
  if (inDir >= 0 && outDir >= 0 && isRoundabout(path[j])) {
    const p = roundaboutPath(inDir, outDir, mid(j - 1), mid(j));
    const s = p.length * (entering ? t - ROUNDABOUT_ZONE : t + 1 - ROUNDABOUT_ZONE);
    roundaboutPose(p, inDir, (path[j] % gridW) + 0.5, Math.floor(path[j] / gridW) + 0.5, s, out);
    return true;
  }
  const la = lane(path[i]);
  const lb = lane(path[i + 1]);
  trafficVehiclePose(path[i] % gridW, Math.floor(path[i] / gridW), dir, t, prev, next, la, la, lb, lb, out);
  return true;
}
