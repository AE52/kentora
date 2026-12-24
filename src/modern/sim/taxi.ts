// Kentora — Taksi hizmeti: her durağın filosu, toplu taşımanın zayıf olduğu yerlerdeki yolculuk talebi,
// aylık yolcu/ücret/gider hesabı ve haritada görünen taksilerin durak → yolcu → hedef → durak rotaları.

import { BUILDING_CATALOG } from './catalog';
import { accessRoadCells, eventHash } from './emergencies';
import { findSmartRoadPath } from './networks';
import type { ModernBuilding, ModernCityState } from './types';

export interface TaxiDepotStat {
  id: number;
  /** Çalışan araç sayısı (0 = durak kapalı). */
  fleet: number;
  passengers: number;
  /** Filonun aylık taşıyabileceği yolcu. */
  capacity: number;
  fares: number;
  /** Araç giderleri + durak bakımı. */
  upkeep: number;
}

export interface ModernTaxiState {
  depots: TaxiDepotStat[];
  fleet: number;
  passengers: number;
  fares: number;
  /** Toplam gider (durakların bina bakımı dahil). */
  upkeep: number;
  /** Bina bakımı dışında ay sonunda kasadan çıkan filo gideri. */
  fleetCost: number;
  /** Özel araç yolculuklarındaki azalma (0..TAXI_MAX_CAR_CUT). */
  carCut: number;
  /** Son 12 ayın yolcu sayıları (en yeni sonda). */
  history: number[];
}

export const TAXI_FLEET = 10;
export const TAXI_RIDES_PER_CAR = 22;
export const TAXI_FARE = 3.5;
export const TAXI_CAR_UPKEEP = 36;
export const TAXI_MAX_CAR_CUT = 0.08;
/** Kişi başına aylık taksi yolculuğu isteği (toplu taşıma hiç yokken). */
const TRIPS_PER_PERSON = 0.11;
const STOP_NEAR = 4;
const STOP_FAR = 8;
const STEP_DAYS = 10;

export function isTaxiDepotActive(state: ModernCityState, b: ModernBuilding): boolean {
  return (
    b.defId === 'taxi_depot' && b.construction >= 1 && b.powered && b.watered && accessRoadCells(state.grid, b).length > 0
  );
}

/** Noktanın çalışan hat duraklarına yakınlığı: 1 = durağın dibinde, 0 = yürüme mesafesi dışında. */
export function transitAccessAt(state: ModernCityState, x: number, y: number): number {
  let best = Infinity;
  for (const l of state.transitLines ?? []) {
    if (l.broken || l.monthlyRidership <= 0) continue;
    for (const s of l.stops) best = Math.min(best, Math.hypot(s.x - x, s.y - y));
  }
  return best <= STOP_NEAR ? 1 : best >= STOP_FAR ? 0 : 1 - (best - STOP_NEAR) / (STOP_FAR - STOP_NEAR);
}

function center(b: ModernBuilding): { x: number; y: number } {
  return { x: b.x + b.w * 0.5, y: b.y + b.h * 0.5 };
}

/** Binanın aylık taksi talebi: toplu taşıma yakınsa beşte birine iner. */
export function taxiDemand(state: ModernCityState, b: ModernBuilding): number {
  if (b.zone === 'none' || b.construction < 1) return 0;
  const people = b.occupants + b.workers * 0.5;
  if (people <= 0) return 0;
  const c = center(b);
  return people * TRIPS_PER_PERSON * (1 - 0.8 * transitAccessAt(state, c.x, c.y));
}

function radiusOf(b: ModernBuilding): number {
  return BUILDING_CATALOG[b.defId].serviceRadius;
}

/** Durakların yolcu, gelir ve giderini yeniden hesaplar (bilinen geçmiş korunur). */
export function recomputeTaxi(state: ModernCityState): void {
  const depots = state.buildings.filter((b) => b.defId === 'taxi_depot' && b.construction >= 1);
  if (depots.length === 0) {
    // Durak yok: taksi de yok (geçmişi olan şehirde yalnız geçmiş kalır)
    if (state.taxi) {
      const history = state.taxi.history;
      if (history.some((n) => n > 0)) {
        state.taxi = { depots: [], fleet: 0, passengers: 0, fares: 0, upkeep: 0, fleetCost: 0, carCut: 0, history };
      } else delete state.taxi;
    }
    return;
  }
  const budget = Math.max(0.5, Math.min(1.5, (state.serviceBudgets.transit ?? 100) / 100));
  const live = depots.filter((b) => isTaxiDepotActive(state, b));
  const demand = new Map<number, number>();
  if (live.length > 0) {
    for (const b of state.buildings) {
      if (b.zone === 'none') continue;
      const c = center(b);
      const near = live.filter((d) => {
        const o = center(d);
        return Math.hypot(o.x - c.x, o.y - c.y) <= radiusOf(d);
      });
      if (near.length === 0) continue;
      const share = taxiDemand(state, b) / near.length;
      for (const d of near) demand.set(d.id, (demand.get(d.id) ?? 0) + share);
    }
  }
  const next: ModernTaxiState = {
    depots: [],
    fleet: 0,
    passengers: 0,
    fares: 0,
    upkeep: 0,
    fleetCost: 0,
    carCut: 0,
    history: state.taxi?.history ?? [],
  };
  for (const b of depots) {
    const on = live.includes(b);
    const fleet = on ? Math.round(TAXI_FLEET * budget) : 0;
    const capacity = fleet * TAXI_RIDES_PER_CAR;
    const passengers = Math.min(capacity, Math.round(demand.get(b.id) ?? 0));
    const fares = Math.round(passengers * TAXI_FARE);
    const fleetCost = fleet * TAXI_CAR_UPKEEP;
    const upkeep = Math.round(fleetCost + BUILDING_CATALOG.taxi_depot.upkeep * ((state.serviceBudgets.transit ?? 100) / 100));
    next.depots.push({ id: b.id, fleet, passengers, capacity, fares, upkeep });
    next.fleet += fleet;
    next.passengers += passengers;
    next.fares += fares;
    next.upkeep += upkeep;
    next.fleetCost += fleetCost;
  }
  next.carCut = Math.min(TAXI_MAX_CAR_CUT, next.passengers / Math.max(200, state.pop * 1.4));
  state.taxi = next;
}

export function stepTaxi(state: ModernCityState): void {
  if (state.tick % STEP_DAYS === 7) recomputeTaxi(state);
}

/** Ay kapanışı: güncel tutarları döndürür ve yolcu geçmişine yazar. */
export function closeTaxiMonth(state: ModernCityState): { income: number; expense: number } {
  recomputeTaxi(state);
  const tx = state.taxi;
  if (!tx) return { income: 0, expense: 0 };
  tx.history.push(tx.passengers);
  if (tx.history.length > 12) tx.history.splice(0, tx.history.length - 12);
  return { income: tx.fares, expense: tx.fleetCost };
}

export function hydrateTaxi(raw: unknown): ModernTaxiState | undefined {
  const r = raw as Partial<ModernTaxiState> | null | undefined;
  if (!r || !Array.isArray(r.depots) || typeof r.passengers !== 'number') return undefined;
  return {
    depots: r.depots,
    fleet: r.fleet ?? 0,
    passengers: r.passengers,
    fares: r.fares ?? 0,
    upkeep: r.upkeep ?? 0,
    fleetCost: r.fleetCost ?? 0,
    carCut: r.carCut ?? 0,
    history: Array.isArray(r.history) ? r.history : [],
  };
}

export interface TaxiTrip {
  depotId: number;
  /** Durak → yolcu → hedef → durak tek parça yol karoları. */
  path: Array<{ x: number; y: number }>;
  /** Yolcunun bindiği / indiği karonun `path` dizini. */
  pickupIdx: number;
  dropIdx: number;
  fromId: number;
  toId: number;
}

/** Haritada gösterilecek bir taksi seferi üretir (`n`: sefer sırası, belirlenimli seçim). */
export function sampleTaxiTrip(state: ModernCityState, depotId: number, n: number): TaxiTrip | null {
  const depot = state.buildings.find((b) => b.id === depotId);
  if (!depot || !isTaxiDepotActive(state, depot)) return null;
  const o = center(depot);
  const r = radiusOf(depot);
  const cands: Array<{ b: ModernBuilding; k: number }> = [];
  let total = 0;
  for (const b of state.buildings) {
    if (b.zone === 'none') continue;
    const c = center(b);
    if (Math.hypot(c.x - o.x, c.y - o.y) > r) continue;
    const k = taxiDemand(state, b);
    if (k <= 0) continue;
    cands.push({ b, k });
    total += k;
  }
  if (cands.length < 2) return null;
  let pick = eventHash(state.seed, n, depotId, 401) * total;
  const from = (cands.find((c) => (pick -= c.k) <= 0) ?? cands[0]).b;
  // Hedef: yürünemeyecek kadar uzak bir bina
  const far = cands.filter((c) => c.b !== from && Math.abs(c.b.x - from.x) + Math.abs(c.b.y - from.y) >= 6);
  const pool = far.length > 0 ? far : cands.filter((c) => c.b !== from);
  const to = pool[Math.floor(eventHash(state.seed, n, depotId, 409) * pool.length)].b;
  const a = accessRoadCells(state.grid, depot)[0];
  const p = accessRoadCells(state.grid, from)[0];
  const q = accessRoadCells(state.grid, to)[0];
  if (!a || !p || !q) return null;
  const leg = (s: { x: number; y: number }, e: { x: number; y: number }) =>
    findSmartRoadPath(state.grid, state.intersections, s, e, 9000);
  const l1 = leg(a, p);
  const l2 = l1 && leg(p, q);
  const l3 = l2 && leg(q, a);
  if (!l1 || !l2 || !l3) return null;
  const path = [...l1, ...l2.slice(1), ...l3.slice(1)].map((c) => ({ x: c.x, y: c.y }));
  if (path.length < 4) return null;
  return {
    depotId,
    path,
    pickupIdx: l1.length - 1,
    dropIdx: l1.length + l2.length - 2,
    fromId: from.id,
    toId: to.id,
  };
}
