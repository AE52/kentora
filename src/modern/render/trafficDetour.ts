// Kentora — Çıkışı dolu kavşakta bekleyen aracın başka çıkıştan dolaşan rotası.
//
// Araç silinmez: kavşağın yeri olan başka bir çıkışından girer, birkaç karo ilerler ve hedefine yeni yol bulur.

import { findSmartRoadPath, type SmartPathNode } from '../sim/networks';
import { hasRoadCrossing, roadStepLinked } from '../sim/roadElevation';
import { ROAD_TYPE_TO_CODE, type ModernGrid, type ModernIntersectionConfig } from '../sim/types';
import { TRAFFIC_DIR_DX, TRAFFIC_DIR_DY, trafficDetourDirs, trafficDirOf } from './vehicleTraffic';

const ROAM_STEPS = 7;
const MAX_EXPANDED = 900;

function isOneWay(code: number): boolean {
  return code === ROAD_TYPE_TO_CODE.road_2l_oneway || code === ROAD_TYPE_TO_CODE.highway_ramp;
}

/** (x, y) karosundan `d` yönündeki komşuya araçla geçilebilir mi (kat, tek yön)? */
export function trafficStepOpen(grid: ModernGrid, x: number, y: number, d: number): boolean {
  const nx = x + TRAFFIC_DIR_DX[d];
  const ny = y + TRAFFIC_DIR_DY[d];
  if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) return false;
  const a = y * grid.w + x;
  const b = ny * grid.w + nx;
  if (grid.road[a] === 0 || grid.road[b] === 0) return false;
  if (isOneWay(grid.road[a]) && (grid.roadDir[a] & 3) !== d) return false;
  if (isOneWay(grid.road[b]) && (grid.roadDir[b] & 3) === ((d + 2) & 3)) return false;
  return roadStepLinked(grid, a, b, d & 1);
}

/** Bir sonraki karo: geri dönmeden, düz öncelikli; çıkmaz sokakta geri. */
function roamStep(grid: ModernGrid, cur: SmartPathNode, prev: SmartPathNode, seed: number): SmartPathNode | null {
  const inDir = trafficDirOf(cur.x - prev.x, cur.y - prev.y);
  const crossing = hasRoadCrossing(grid, cur.y * grid.w + cur.x);
  const order = seed & 1 ? [0, 1, 3, 2] : [0, 3, 1, 2];
  for (let k = 0; k < order.length; k++) {
    if (crossing && order[k] !== 0) return null;
    const d = (inDir + order[k]) & 3;
    if (trafficStepOpen(grid, cur.x, cur.y, d)) return { x: cur.x + TRAFFIC_DIR_DX[d], y: cur.y + TRAFFIC_DIR_DY[d] };
  }
  return null;
}

/**
 * `cur` bir yol ayrımıysa geri dönmeden hedefe giden en kısa rota (`cur` hariç), yoksa null. Hemen geri dönen
 * rota aynı tıkanıklığa gireceği için her çıkışın bir sonraki karosundan ayrı ayrı aranır.
 */
function forwardRoute(
  grid: ModernGrid,
  intersections: Record<string, ModernIntersectionConfig>,
  cur: SmartPathNode,
  prev: SmartPathNode,
  goal: SmartPathNode,
): SmartPathNode[] | null {
  if (cur.x === goal.x && cur.y === goal.y) return [];
  if (hasRoadCrossing(grid, cur.y * grid.w + cur.x)) return null;
  const inDir = trafficDirOf(cur.x - prev.x, cur.y - prev.y);
  const open: SmartPathNode[] = [];
  for (const k of [0, 1, 3]) {
    const d = (inDir + k) & 3;
    if (trafficStepOpen(grid, cur.x, cur.y, d)) open.push({ x: cur.x + TRAFFIC_DIR_DX[d], y: cur.y + TRAFFIC_DIR_DY[d] });
  }
  if (open.length < 2) return null;
  let best: SmartPathNode[] | null = null;
  for (const n of open) {
    const rest = findSmartRoadPath(grid, intersections, n, goal, MAX_EXPANDED);
    if (!rest || (rest.length > 1 && rest[1].x === cur.x && rest[1].y === cur.y)) continue;
    if (!best || rest.length < best.length) best = rest;
  }
  return best;
}

/**
 * `path[idx] → path[idx+1]` kenarının sonundaki kavşakta bekleyen araç için yeni rota (idx'ten başlar), yoksa null.
 * `roomDirs`: planlayıcının bildirdiği, girişinde yer olan çıkışlar.
 */
export function planTrafficDetour(
  grid: ModernGrid,
  intersections: Record<string, ModernIntersectionConfig>,
  path: readonly SmartPathNode[],
  idx: number,
  roomDirs: number,
  seed: number,
): SmartPathNode[] | null {
  if (idx + 2 >= path.length) return null;
  const a = path[idx];
  const j = path[idx + 1];
  const goal = path[path.length - 1];
  const inDir = trafficDirOf(j.x - a.x, j.y - a.y);
  const outDir = trafficDirOf(path[idx + 2].x - j.x, path[idx + 2].y - j.y);
  if (inDir < 0 || outDir < 0) return null;
  const dirs = trafficDetourDirs(inDir, outDir, roomDirs, seed);
  for (let q = 0; q < dirs.length; q++) {
    const d = dirs[q];
    if (!trafficStepOpen(grid, j.x, j.y, d)) continue;
    const roam: SmartPathNode[] = [
      { x: j.x, y: j.y },
      { x: j.x + TRAFFIC_DIR_DX[d], y: j.y + TRAFFIC_DIR_DY[d] },
    ];
    for (let s = 0; s < ROAM_STEPS; s++) {
      const cur = roam[roam.length - 1];
      const prev = roam[roam.length - 2];
      const rest = forwardRoute(grid, intersections, cur, prev, goal);
      if (rest) return [{ x: a.x, y: a.y }, ...roam, ...rest];
      const next = roamStep(grid, cur, prev, seed);
      if (!next) break;
      roam.push(next);
    }
    if (roam.length > 2) return [{ x: a.x, y: a.y }, ...roam];
  }
  return null;
}
