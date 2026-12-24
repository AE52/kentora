// Kentora — Geri alma kaydı ve yineleme (redo).
//
// Geri alma anında, işlemden önceki değerler yazılmadan hemen önce işlemin sonucu (yeni değerler, eğri,
// direkler, para farkı, dönüşüm sayaçları) bir yineleme kaydına alınır. Yineleme bu kaydı aynen geri yazar;
// bu yüzden araya zaman girmediyse şehir ve para birebir aynı hâle döner.
//
// Geri alma ile yineleme arasında oyun ilerlemiş olabilir (yeni bina, harcanan para). Yazmadan önce
// `checkRedo` her karonun geri almanın bıraktığı gibi durduğunu ve üstüne bina yapılmadığını doğrular;
// uymuyorsa hiçbir şey değiştirmeden gerekçe döndürür.

import { hashString } from '../../sim/rng';
import { catRef } from '../i18n/catalogText';
import type { TParams } from '../i18n/i18n';
import { transitLineRef } from '../i18n/simText';
import { snapTransitStop } from './transitRoutes';
import {
  ZONE_CODE_TO_TYPE,
  type ModernBuilding,
  type ModernCityState,
  type ModernGrid,
  type ModernRoadCurve,
  type ModernZoneType,
} from './types';

export interface ModernUndoCellDiff {
  idx: number;
  road?: number;
  roadDir?: number;
  roadElev?: number;
  roadX?: number;
  roadXMeta?: number;
  zone?: number;
  pipe?: number;
  powerLine?: number;
  terrain?: number;
  height?: number;
}

export interface ModernUndoEntry {
  kind: 'road' | 'zone' | 'pipe' | 'power' | 'terraform' | 'building';
  cost: number;
  cells: ModernUndoCellDiff[];
  /** Sürekli arazi fırçası darbesi: aynı darbedeki uygulamalar tek geri alma adımında birleşir. */
  strokeId?: number;
  createdCurveId?: number;
  createdBuildingIds?: number[];
  removedBuildings?: ModernBuilding[];
  /** `removedBuildings` yapılarının bina listesindeki yerleri (artan sırada). */
  removedAt?: number[];
}

/** Kurulan yapı sonradan yıkıldıysa ya da yanıp yok olduysa kaydın geri alacağı bir şey kalmamıştır. */
export function isSpentUndo(state: ModernCityState, entry: ModernUndoEntry): boolean {
  if (entry.kind !== 'building') return false;
  const id = entry.createdBuildingIds![0];
  return !state.buildings.some((b) => b.id === id);
}

/**
 * Kurulan yapı şu an güvenle kaldırılabilir mi? Olay sürerken, yangın hasarı onarılmadan ya da bir hat onu durak
 * olarak kullanırken geri alma reddedilir: parası aynen iade edilen yapı arkasında kesik hat bırakmamalı.
 */
export function undoBlocker(state: ModernCityState, entry: ModernUndoEntry): { key: string; params: TParams } | null {
  if (entry.kind !== 'building') return null;
  const b = state.buildings.find((o) => o.id === entry.createdBuildingIds![0]);
  if (!b) return null;
  const name = catRef('bld', b.defId);
  if (state.emergencies?.incidents.some((i) => i.buildingId === b.id)) return { key: 'sim.err.undoIncident', params: { name } };
  if (b.fireDamage) return { key: 'sim.err.undoDamaged', params: { name } };
  const line = state.transitLines.find((l) =>
    l.stops.some((p) => {
      const snap = snapTransitStop(state, l.kind, p.x, p.y);
      return snap.ok && snap.stationId === b.id;
    }),
  );
  return line ? { key: 'sim.err.undoTransit', params: { name, line: transitLineRef(line) } } : null;
}

type CellField = Exclude<keyof ModernUndoCellDiff, 'idx'>;
const CELL_FIELDS: readonly CellField[] = [
  'road',
  'roadDir',
  'roadElev',
  'roadX',
  'roadXMeta',
  'zone',
  'pipe',
  'powerLine',
  'terrain',
  'height',
];

export interface ModernRedoEntry {
  undo: ModernUndoEntry;
  /** Yinelemede yeniden harcanacak para. */
  spend: number;
  /** İşlemin yazdığı değerler. */
  after: ModernUndoCellDiff[];
  /** Geri almanın bıraktığı değerler (çakışma denetimi). */
  before: ModernUndoCellDiff[];
  curve: { index: number; curve: ModernRoadCurve } | null;
  /** İşlemin kurduğu, geri almanın kaldırdığı yapılar (listedeki yerleriyle). */
  created: Array<{ index: number; building: ModernBuilding }>;
  /** Geri almada taksi hesabı yenilendi; yinelemede de yenilenmeli. */
  taxi?: boolean;
  redevelop: Array<{ id: number; target: Exclude<ModernZoneType, 'none'>; days: number | undefined }>;
}

export type RedoConflict = 'money' | 'building' | 'changed';

function snapshotCells(grid: ModernGrid, cells: ReadonlyArray<ModernUndoCellDiff>): ModernUndoCellDiff[] {
  return cells.map((c) => {
    const out: ModernUndoCellDiff = { idx: c.idx };
    for (const f of CELL_FIELDS) if (c[f] !== undefined) out[f] = grid[f][c.idx];
    return out;
  });
}

/** Geri alma uygulanmadan hemen önce çağrılır; dönen işlev geri alma bittikten sonra kaydı tamamlar. */
export function captureRedo(state: ModernCityState, entry: ModernUndoEntry): () => ModernRedoEntry {
  const after = snapshotCells(state.grid, entry.cells);
  const money = state.money;

  let curve: ModernRedoEntry['curve'] = null;
  if (entry.createdCurveId !== undefined) {
    const index = state.curves.findIndex((c) => c.id === entry.createdCurveId);
    if (index >= 0) curve = { index, curve: state.curves[index] };
  }

  const created: ModernRedoEntry['created'] = [];
  if (entry.createdBuildingIds?.length) {
    const ids = new Set(entry.createdBuildingIds);
    state.buildings.forEach((building, index) => {
      if (ids.has(building.id)) created.push({ index, building });
    });
  }

  const redevelopBefore =
    entry.kind === 'zone'
      ? state.buildings
          .filter((b) => b.redevelopTargetZone)
          .map((b) => ({ id: b.id, target: b.redevelopTargetZone!, days: b.redevelopDaysLeft }))
      : [];

  return () => {
    const byId = new Map(redevelopBefore.length ? state.buildings.map((b) => [b.id, b] as const) : []);
    return {
      undo: entry,
      spend: state.money - money,
      after,
      before: snapshotCells(state.grid, entry.cells),
      curve,
      created,
      redevelop: redevelopBefore.filter((r) => byId.get(r.id)?.redevelopTargetZone !== r.target),
    };
  };
}

/** Yineleme güvenle uygulanabiliyor mu? Uygulanamıyorsa nedeni; uygulanabiliyorsa null. */
export function checkRedo(state: ModernCityState, redo: ModernRedoEntry): RedoConflict | null {
  const { grid } = state;
  // Yapının altında kalıp geri almayla dönen direkler engel değildir: yineleme onları yeniden kaldırır
  const replaced = new Set(redo.undo.kind === 'building' ? redo.undo.removedBuildings?.map((b) => b.id) : []);
  const blocked = (idx: number) => grid.occ[idx] >= 0 && !replaced.has(grid.occ[idx]);
  for (let i = 0; i < redo.after.length; i++) {
    const a = redo.after[i];
    const b = redo.before[i];
    // Bina yalnız altındaki yol ya da zemin değişecekse engeldir (boru ve imar binanın altında kalabilir)
    const groundChanges =
      (a.road !== undefined && a.road > 0) ||
      (a.terrain !== undefined && a.terrain !== b.terrain) ||
      (a.height !== undefined && a.height !== b.height);
    if (groundChanges && blocked(a.idx)) return 'building';
    for (const f of CELL_FIELDS) if (b[f] !== undefined && grid[f][a.idx] !== b[f]) return 'changed';
  }
  for (const { building } of redo.created) {
    for (let dy = 0; dy < building.h; dy++) {
      for (let dx = 0; dx < building.w; dx++) {
        const idx = (building.y + dy) * grid.w + building.x + dx;
        if (blocked(idx)) return 'building';
        if (grid.road[idx] > 0) return 'changed';
      }
    }
  }
  if (!state.options.unlimitedMoney && redo.spend > 0 && state.money < redo.spend) return 'money';
  return null;
}

/**
 * Kaydı şehre yeniden yazar (önce `checkRedo` çağrılmış olmalı). Şebeke/alan hesapları çağırana aittir.
 * Geri alma yığınına konacak güncel kaydı döndürür.
 */
export function applyRedo(
  state: ModernCityState,
  redo: ModernRedoEntry,
  removeBuilding: (id: number) => void,
): ModernUndoEntry {
  const { grid } = state;
  const entry: ModernUndoEntry = { ...redo.undo };

  // İmarı silen işlem, o karolardaki imarlı binaları da kaldırır (bu arada yenileri yapılmış olabilir)
  if (entry.kind === 'zone') {
    const doomed = new Set<number>();
    for (const c of redo.after) {
      if (c.zone === 0 && grid.zone[c.idx] !== 0 && grid.occ[c.idx] >= 0) doomed.add(grid.occ[c.idx]);
    }
    const removed: ModernBuilding[] = [];
    for (const id of doomed) {
      const b = state.buildings.find((it) => it.id === id);
      if (!b || b.zone === 'none') continue;
      removed.push({ ...b, alerts: [...b.alerts] });
      removeBuilding(id);
    }
    entry.removedBuildings = removed.length > 0 ? removed : undefined;
  }

  if (entry.kind === 'building' && entry.removedBuildings) {
    Object.assign(entry, detachBuildings(state, new Set(entry.removedBuildings.map((b) => b.id)), removeBuilding));
  }

  for (const c of redo.after) {
    for (const f of CELL_FIELDS) {
      const v = c[f];
      if (v !== undefined) grid[f][c.idx] = v;
    }
  }

  if (redo.curve) {
    state.curves.splice(Math.min(redo.curve.index, state.curves.length), 0, redo.curve.curve);
  }

  for (const { index, building } of redo.created) {
    state.buildings.splice(Math.min(index, state.buildings.length), 0, building);
    for (let dy = 0; dy < building.h; dy++) {
      for (let dx = 0; dx < building.w; dx++) {
        grid.occ[(building.y + dy) * grid.w + building.x + dx] = building.id;
      }
    }
  }

  if (entry.kind === 'zone') restoreRedevelopment(state, redo);

  if (!state.options.unlimitedMoney) state.money = Math.round(state.money - redo.spend);
  return entry;
}

/** Yapıları şehirden kaldırır; geri konabilmeleri için kopyalarını ve listedeki yerlerini döndürür. */
export function detachBuildings(
  state: ModernCityState,
  ids: ReadonlySet<number>,
  removeBuilding: (id: number) => void,
): Pick<ModernUndoEntry, 'removedBuildings' | 'removedAt'> {
  const removedBuildings: ModernBuilding[] = [];
  const removedAt: number[] = [];
  state.buildings.forEach((b, i) => {
    if (!ids.has(b.id)) return;
    removedBuildings.push({ ...b, alerts: [...b.alerts] });
    removedAt.push(i);
  });
  for (const b of removedBuildings) removeBuilding(b.id);
  return removedBuildings.length > 0 ? { removedBuildings, removedAt } : { removedBuildings: undefined, removedAt: undefined };
}

/** Yerinde dönüşüm sayaçlarını geri koyar; arada yapılan binalar için yenisini belirlenimci biçimde başlatır. */
function restoreRedevelopment(state: ModernCityState, redo: ModernRedoEntry): void {
  const { grid } = state;
  const saved = new Map(redo.redevelop.map((r) => [r.id, r] as const));
  const touched = new Set<number>();
  for (const c of redo.after) if (c.zone && grid.occ[c.idx] >= 0) touched.add(grid.occ[c.idx]);
  for (const id of saved.keys()) touched.add(id);
  if (touched.size === 0) return;

  for (const b of state.buildings) {
    if (!touched.has(b.id) || b.zone === 'none') continue;
    const prev = saved.get(b.id);
    if (prev) {
      if (prev.target !== b.zone) {
        b.redevelopTargetZone = prev.target;
        if (prev.days !== undefined) b.redevelopDaysLeft = prev.days;
      }
      continue;
    }
    if (b.redevelopTargetZone) continue;
    const counts = new Map<number, number>();
    for (let dy = 0; dy < b.h; dy++) {
      for (let dx = 0; dx < b.w; dx++) {
        const z = grid.zone[(b.y + dy) * grid.w + b.x + dx];
        counts.set(z, (counts.get(z) ?? 0) + 1);
      }
    }
    for (const [code, n] of counts) {
      const target = ZONE_CODE_TO_TYPE[code];
      if (!target || target === 'none' || target === b.zone || n < Math.ceil((b.w * b.h) / 2)) continue;
      b.redevelopTargetZone = target;
      b.redevelopDaysLeft = 10 + (hashString(`redo:${state.seed}:${state.tick}:${b.id}`) % 13);
      break;
    }
  }
}
