// Kentora — Yangın ve suç olayları: tohumlu risk, yol ağı üzerinden gerçek ekip sevki, hasar/yayılma ve aylık özet.
// Oyunun ana `rng` akışına dokunmaz: tüm çekilişler (tohum, gün, kimlik) özetinden türetilir → kaydet/yükle belirlenimlidir.

import { BUILDING_CATALOG, ROAD_CATALOG } from './catalog';
import { findSmartRoadPath, type SmartPathNode } from './networks';
import {
  ROAD_CODE_TO_TYPE,
  type ModernAlertKind,
  type ModernBuilding,
  type ModernCityState,
  type ModernGrid,
} from './types';

export type IncidentKind = 'fire' | 'crime';
export type IncidentPhase = 'waiting' | 'enroute' | 'working';
/** Ekip neden yola çıkamadı? */
export type IncidentWait = 'no_station' | 'no_power' | 'busy' | 'no_road';
export type IncidentOutcome = 'extinguished' | 'destroyed' | 'solved' | 'escaped';

/** Yoldaki ekip: rota karo dizinleri, çıkış günü ve yolculuk süresi (gün). */
export interface EmergencyUnit {
  stationId: number;
  path: number[];
  departTick: number;
  days: number;
}

export interface EmergencyReturn extends EmergencyUnit {
  kind: IncidentKind;
}

export interface ModernIncident {
  id: number;
  kind: IncidentKind;
  /** Suç türü (0 hırsızlık, 1 vandallık, 2 soygun) — yalnız metin çeşitliliği. */
  flavor: number;
  buildingId: number;
  defId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  startTick: number;
  phase: IncidentPhase;
  wait?: IncidentWait;
  /** Bir sonraki sevk denemesi (yol bulunamadıysa her gün A* çalıştırılmaz). */
  retryTick?: number;
  /** Yangın: alev şiddeti 0..100. Suç: olay yerindeki çalışma ilerlemesi 0..100. */
  intensity: number;
  /** Yangın hasarı 0..100 (100 = yıkılır). */
  damage: number;
  unit?: EmergencyUnit;
}

export interface EmergencyResult {
  id: number;
  kind: IncidentKind;
  flavor: number;
  outcome: IncidentOutcome;
  tick: number;
  defId: string;
  x: number;
  y: number;
  damage: number;
}

/** Çözülmeyen suçun çevrede bıraktığı güvensizlik izi. */
export interface CrimeScar {
  x: number;
  y: number;
  untilTick: number;
}

/** Yanıp yıkılan parsel: enkaz kalkana kadar yeni bina kurulmaz. */
export interface FireRuin {
  x: number;
  y: number;
  w: number;
  h: number;
  untilTick: number;
}

export interface EmergencyMonth {
  year: number;
  month: number;
  fires: number;
  extinguished: number;
  destroyed: number;
  crimes: number;
  solved: number;
  escaped: number;
}

export interface ModernEmergencyState {
  nextId: number;
  /** Şehrin ilk kez yerleşik sayıldığı gün (hazırlık süresi buradan başlar). */
  settledTick?: number;
  incidents: ModernIncident[];
  returning: EmergencyReturn[];
  recent: EmergencyResult[];
  scars: CrimeScar[];
  ruins: FireRuin[];
  current: EmergencyMonth;
  history: EmergencyMonth[];
}

/** Yerleşimden sonra olay çıkmayan hazırlık süresi (5 ay). */
export const EMERGENCY_GRACE_DAYS = 150;
export const EMERGENCY_MIN_POP = 80;
/** Bu süre içinde polis gelmezse fail kaçar. */
export const CRIME_WINDOW_DAYS = 18;
export const CRIME_SCAR_DAYS = 90;
export const CRIME_SCAR_RADIUS = 4;
export const RUIN_DAYS = 25;
export const UNITS_PER_STATION = 3;
/** Siren açık ekip hızı: 50 km/s yolda günde karo. */
const UNIT_CELLS_PER_DAY = 3;
const MAX_SCARS = 8;
const MAX_RECENT = 12;
const HISTORY_MONTHS = 24;
const ROUTE_EXPAND_LIMIT = 14_000;
const ACCESS_RADIUS = 4;

/** Oyun motorunun modüle verdiği işlemler. */
export interface EmergencyHost {
  removeBuilding(id: number): void;
  post(key: string, params: { bld?: string; crime?: number }, mood: 'warn' | 'angry' | 'happy', throttleKey: string): void;
}

function emptyMonth(state: ModernCityState): EmergencyMonth {
  return {
    year: state.date.y,
    month: state.date.m,
    fires: 0,
    extinguished: 0,
    destroyed: 0,
    crimes: 0,
    solved: 0,
    escaped: 0,
  };
}

export function createEmergencyState(state: ModernCityState): ModernEmergencyState {
  return {
    nextId: 1,
    incidents: [],
    returning: [],
    recent: [],
    scars: [],
    ruins: [],
    current: emptyMonth(state),
    history: [],
  };
}

/** Kayıttan gelen veriyi doğrular; eski kayıtlarda `undefined` döner (ilk günde kurulur). */
export function hydrateEmergencyState(raw: unknown): ModernEmergencyState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<ModernEmergencyState>;
  if (!r.current || typeof r.nextId !== 'number') return undefined;
  const arr = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : []);
  return {
    nextId: r.nextId,
    ...(typeof r.settledTick === 'number' ? { settledTick: r.settledTick } : {}),
    incidents: arr(r.incidents),
    returning: arr(r.returning),
    recent: arr(r.recent),
    scars: arr(r.scars),
    ruins: arr(r.ruins),
    current: r.current,
    history: arr(r.history),
  };
}

/** 0..1 arası belirlenimli çekiliş (tohum + gün + kimlik + tuz). */
export function eventHash(seed: number, a: number, b: number, salt: number): number {
  let h = (seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b) ^ Math.imul(salt + 13, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function centerIdx(grid: ModernGrid, b: { x: number; y: number; w: number; h: number }): number {
  const cx = Math.min(grid.w - 1, b.x + Math.floor(b.w / 2));
  const cy = Math.min(grid.h - 1, b.y + Math.floor(b.h / 2));
  return cy * grid.w + cx;
}

function setAlert(b: ModernBuilding, kind: ModernAlertKind, on: boolean): void {
  const i = b.alerts.indexOf(kind);
  if (on && i < 0) b.alerts.push(kind);
  else if (!on && i >= 0) b.alerts.splice(i, 1);
}

/** Hava durumunun yangın çıkma ihtimaline etkisi. */
export function fireWeatherFactor(state: ModernCityState): number {
  const c = state.weather?.condition;
  let f = c === 'rain' || c === 'snow' ? 0.5 : c === 'fog' ? 0.8 : 1;
  if (state.weather?.season === 'summer' && c === 'sunny') f *= 1.35;
  if (state.activeDisaster?.kind === 'heatwave') f *= 2.2;
  else if (state.activeDisaster?.kind === 'storm') f *= 1.3;
  return f;
}

/** Binanın göreli yangın riski (0 = yanmaz). */
export function buildingFireRisk(state: ModernCityState, b: ModernBuilding): number {
  if (b.zone === 'none' || b.construction < 1) return 0;
  const base =
    b.zone === 'ind' ? 2.4 : b.zone === 'com_low' || b.zone === 'com_high' ? 1.25 : b.zone === 'office' ? 0.8 : 1;
  const cov = Math.min(1, state.grid.fireCov[centerIdx(state.grid, b)] / 170);
  // Yeni/yüksek seviyeli yapılar daha iyi korunur; çöp birikimi riski artırır
  const level = 1.2 - b.level * 0.1;
  const garbage = b.alerts.includes('garbage') ? 1.3 : 1;
  return base * level * garbage * (1 - 0.6 * cov);
}

/** Binanın göreli suç riski: polis kapsaması, işsizlik, mutluluk ve arazi değeri. */
export function buildingCrimeRisk(state: ModernCityState, b: ModernBuilding): number {
  if (b.zone === 'none' || b.construction < 1) return 0;
  const idx = centerIdx(state.grid, b);
  const base = b.zone === 'com_low' || b.zone === 'com_high' ? 1.6 : b.zone === 'res_high' ? 1.1 : 0.85;
  const cov = Math.min(1, state.grid.policeCov[idx] / 180);
  const jobless = 1 + Math.min(1, (state.educationStats?.unemploymentPct ?? 0) / 30);
  const mood = Math.max(0.6, Math.min(1.6, 1 + (60 - b.happiness) / 60));
  const land = 1.25 - Math.min(1, state.grid.landValue[idx] / 160) * 0.5;
  return base * jobless * mood * land * (1 - 0.8 * cov);
}

/** Aynı anda sürebilecek yangın sayısı (küçük şehir bunalmasın). */
export function maxConcurrentFires(pop: number): number {
  return Math.min(6, 2 + Math.floor(pop / 1200));
}

/** Verilen türdeki istasyonun çalışır durumdaki ekip sayısı (bütçe ve elektrik/su etkiler). */
export function stationUnitCount(state: ModernCityState, b: ModernBuilding): number {
  if (b.construction < 1 || !b.powered || !b.watered) return 0;
  const cat = BUILDING_CATALOG[b.defId]?.category;
  const pct = cat === 'fire' ? state.serviceBudgets.fire : state.serviceBudgets.police;
  return Math.max(1, Math.round((UNITS_PER_STATION * (pct ?? 100)) / 100));
}

function isStation(b: ModernBuilding, kind: IncidentKind): boolean {
  if (kind === 'fire') return b.defId === 'fire_station';
  return b.defId === 'police_station';
}

/** Yapıya en yakın zemin yolu karoları (önce imara açık yollar), en fazla 3 aday. */
export function accessRoadCells(grid: ModernGrid, b: { x: number; y: number; w: number; h: number }): SmartPathNode[] {
  const { w, h, road, roadElev } = grid;
  const found: Array<{ x: number; y: number; d: number }> = [];
  const y1 = Math.min(h - 1, b.y + b.h - 1 + ACCESS_RADIUS);
  const x1 = Math.min(w - 1, b.x + b.w - 1 + ACCESS_RADIUS);
  for (let y = Math.max(0, b.y - ACCESS_RADIUS); y <= y1; y++) {
    for (let x = Math.max(0, b.x - ACCESS_RADIUS); x <= x1; x++) {
      const i = y * w + x;
      const type = ROAD_CODE_TO_TYPE[road[i]];
      if (!type || roadElev[i] !== 0) continue;
      const dx = Math.max(b.x - x, 0, x - (b.x + b.w - 1));
      const dy = Math.max(b.y - y, 0, y - (b.y + b.h - 1));
      const d = dx + dy + (ROAD_CATALOG[type].zonable ? 0 : 10);
      // Aynı uzaklıkta yapının ortasına yakın karoyu seç (ekip kapının önünde dursun)
      found.push({ x, y, d: d + 0.05 * (Math.abs(x - b.x - b.w / 2) + Math.abs(y - b.y - b.h / 2)) });
    }
  }
  found.sort((a, c) => a.d - c.d || a.y - c.y || a.x - c.x);
  const out: SmartPathNode[] = [];
  for (const f of found) {
    if (out.every((o) => Math.abs(o.x - f.x) + Math.abs(o.y - f.y) > 2)) out.push({ x: f.x, y: f.y });
    if (out.length >= 3) break;
  }
  return out;
}

/** Rotanın sirenli ekip için yolculuk süresi (gün): yol hızı ve sıkışıklık etkiler. */
export function routeTravelDays(grid: ModernGrid, path: readonly number[]): number {
  let days = 0;
  for (let i = 1; i < path.length; i++) {
    const type = ROAD_CODE_TO_TYPE[grid.road[path[i]]];
    const speed = Math.max(0.8, Math.min(1.6, (type ? ROAD_CATALOG[type].speed : 50) / 50));
    days += (1 + (grid.traffic[path[i]] / 255) * 0.6) / (UNIT_CELLS_PER_DAY * speed);
  }
  return Math.max(0.5, days);
}

function findRoute(state: ModernCityState, from: SmartPathNode[], to: SmartPathNode[]): number[] | null {
  const { grid, intersections } = state;
  for (const goal of to) {
    for (const start of from.slice(0, 2)) {
      const p = findSmartRoadPath(grid, intersections, start, goal, ROUTE_EXPAND_LIMIT);
      if (p) return p.map((n) => n.y * grid.w + n.x);
    }
  }
  return null;
}

/** En hızlı ulaşacak boş ekibi gönderir; gönderilemezse nedenini yazar. */
function dispatch(state: ModernCityState, em: ModernEmergencyState, inc: ModernIncident): void {
  if (inc.retryTick !== undefined && state.tick < inc.retryTick) return;
  const stations = state.buildings.filter((b) => b.construction >= 1 && isStation(b, inc.kind));
  if (stations.length === 0) {
    inc.wait = 'no_station';
    return;
  }
  const working = stations.filter((b) => stationUnitCount(state, b) > 0);
  if (working.length === 0) {
    inc.wait = 'no_power';
    return;
  }
  const busy = (id: number): number =>
    em.incidents.reduce((n, o) => n + (o.kind === inc.kind && o.unit?.stationId === id ? 1 : 0), 0) +
    em.returning.reduce((n, o) => n + (o.kind === inc.kind && o.stationId === id ? 1 : 0), 0);
  const goals = accessRoadCells(state.grid, inc);
  if (goals.length === 0) {
    inc.wait = 'no_road';
    inc.retryTick = state.tick + 3;
    return;
  }
  const free = working
    .filter((b) => busy(b.id) < stationUnitCount(state, b))
    .map((b) => ({ b, d: Math.abs(b.x - inc.x) + Math.abs(b.y - inc.y) }))
    .sort((p, q) => p.d - q.d || p.b.id - q.b.id)
    .slice(0, 4);
  if (free.length === 0) {
    inc.wait = 'busy';
    return;
  }
  let best: EmergencyUnit | null = null;
  for (const f of free) {
    // Kuş uçuşu mesafe bile mevcut en iyiden yavaşsa yol aramaya gerek yok
    if (best && f.d / (UNIT_CELLS_PER_DAY * 1.6) >= best.days) break;
    const path = findRoute(state, accessRoadCells(state.grid, f.b), goals);
    if (!path) continue;
    const days = routeTravelDays(state.grid, path);
    if (!best || days < best.days) best = { stationId: f.b.id, path, departTick: state.tick, days };
  }
  if (!best) {
    inc.wait = 'no_road';
    inc.retryTick = state.tick + 4;
    return;
  }
  inc.unit = best;
  inc.phase = 'enroute';
  delete inc.wait;
  delete inc.retryTick;
}

/** Ekibin rotadaki konumu (0..path.length−1, kesirli). `now` = gün + gün içi kesir. */
export function unitPathPos(u: EmergencyUnit, now: number): number {
  const p = Math.max(0, Math.min(1, (now - u.departTick) / Math.max(0.01, u.days)));
  return p * (u.path.length - 1);
}

/** Kalan varış süresi (gün, yukarı yuvarlanmış). */
export function unitEtaDays(u: EmergencyUnit, tick: number): number {
  return Math.max(0, Math.ceil(u.departTick + u.days - tick));
}

/** Rotanın kalan kısmında yıkılmış yol var mı? */
function routeBroken(grid: ModernGrid, u: EmergencyUnit, tick: number): boolean {
  for (let i = Math.floor(unitPathPos(u, tick)); i < u.path.length; i++) {
    if (grid.road[u.path[i]] === 0) return true;
  }
  return false;
}

/** Yol bozulduysa ekibi bulunduğu karodan yeniden yönlendirir; olmazsa ekip düşer. */
function rerouteUnit(state: ModernCityState, inc: ModernIncident): void {
  const u = inc.unit!;
  const { grid } = state;
  const cell = u.path[Math.floor(unitPathPos(u, state.tick))];
  const at = { x: cell % grid.w, y: Math.floor(cell / grid.w) };
  const path = grid.road[cell] > 0 ? findRoute(state, [at], accessRoadCells(grid, inc)) : null;
  if (path) {
    inc.unit = { stationId: u.stationId, path, departTick: state.tick, days: routeTravelDays(grid, path) };
    return;
  }
  delete inc.unit;
  inc.phase = 'waiting';
  inc.wait = 'no_road';
  inc.retryTick = state.tick + 2;
}

function sendHome(state: ModernCityState, em: ModernEmergencyState, inc: ModernIncident): void {
  const u = inc.unit;
  if (!u) return;
  const { grid } = state;
  const pos = inc.phase === 'enroute' ? Math.floor(unitPathPos(u, state.tick)) : u.path.length - 1;
  const cell = u.path[pos];
  const home = state.buildings.find((b) => b.id === u.stationId);
  delete inc.unit;
  if (!home || grid.road[cell] === 0) return;
  const at = { x: cell % grid.w, y: Math.floor(cell / grid.w) };
  const path = findRoute(state, [at], accessRoadCells(grid, home));
  if (!path) return;
  // Dönüşte siren yok: biraz daha yavaş
  em.returning.push({
    kind: inc.kind,
    stationId: u.stationId,
    path,
    departTick: state.tick,
    days: routeTravelDays(grid, path) * 1.3,
  });
}

function startIncident(
  state: ModernCityState,
  em: ModernEmergencyState,
  kind: IncidentKind,
  b: ModernBuilding,
  host: EmergencyHost,
): ModernIncident {
  const id = em.nextId++;
  const inc: ModernIncident = {
    id,
    kind,
    flavor: Math.floor(eventHash(state.seed, id, b.id, 31) * 3),
    buildingId: b.id,
    defId: b.defId,
    x: b.x,
    y: b.y,
    w: b.w,
    h: b.h,
    startTick: state.tick,
    phase: 'waiting',
    intensity: kind === 'fire' ? 15 : 0,
    damage: kind === 'fire' ? Math.min(40, b.fireDamage ?? 0) : 0,
  };
  em.incidents.push(inc);
  setAlert(b, kind, true);
  if (kind === 'fire') em.current.fires++;
  else em.current.crimes++;
  const hasStation = state.buildings.some((o) => o.construction >= 1 && isStation(o, kind));
  host.post(
    kind === 'fire'
      ? hasStation
        ? 'sim.em.post.fire'
        : 'sim.em.post.fireNoStation'
      : hasStation
        ? 'sim.em.post.crime'
        : 'sim.em.post.crimeNoStation',
    { bld: b.defId, crime: inc.flavor },
    'warn',
    `em_${kind}_start`,
  );
  return inc;
}

/** Test ve hata ayıklama için: seçilen binada hemen olay başlatır. */
export function forceIncident(
  state: ModernCityState,
  kind: IncidentKind,
  buildingId: number,
  host: EmergencyHost,
): ModernIncident | null {
  const b = state.buildings.find((o) => o.id === buildingId);
  if (!b) return null;
  const em = (state.emergencies ??= createEmergencyState(state));
  if (em.incidents.some((i) => i.buildingId === buildingId)) return null;
  return startIncident(state, em, kind, b, host);
}

/** Toplam riske göre günde en fazla bir yeni olay seçer. */
function rollNewIncident(
  state: ModernCityState,
  em: ModernEmergencyState,
  kind: IncidentKind,
  peakPerDay: number,
  host: EmergencyHost,
): void {
  const bs = state.buildings;
  const risk = kind === 'fire' ? buildingFireRisk : buildingCrimeRisk;
  // Önce ucuz tavan denetimi: risk ne olursa olsun tutmayacak günlerde binalar taranmaz
  const roll = eventHash(state.seed, state.tick, 0, kind === 'fire' ? 101 : 211);
  const weather = kind === 'fire' ? fireWeatherFactor(state) : 1;
  if (roll >= peakPerDay * weather) return;
  let total = 0;
  for (let i = 0; i < bs.length; i++) total += risk(state, bs[i]);
  if (total <= 0 || roll >= peakPerDay * weather * (total / (total + 80))) return;
  let pick = eventHash(state.seed, state.tick, 1, kind === 'fire' ? 103 : 223) * total;
  for (let i = 0; i < bs.length; i++) {
    pick -= risk(state, bs[i]);
    if (pick > 0) continue;
    if (!em.incidents.some((o) => o.buildingId === bs[i].id)) startIncident(state, em, kind, bs[i], host);
    return;
  }
}

function finish(
  state: ModernCityState,
  em: ModernEmergencyState,
  inc: ModernIncident,
  outcome: IncidentOutcome,
): void {
  em.recent.push({
    id: inc.id,
    kind: inc.kind,
    flavor: inc.flavor,
    outcome,
    tick: state.tick,
    defId: inc.defId,
    x: inc.x + inc.w * 0.5,
    y: inc.y + inc.h * 0.5,
    damage: Math.round(inc.damage),
  });
  if (em.recent.length > MAX_RECENT) em.recent.splice(0, em.recent.length - MAX_RECENT);
  em.current[outcome]++;
}

/** Yangının sıçrayabileceği komşu imar binası (kenardan ≤1 karo). */
function spreadTarget(state: ModernCityState, em: ModernEmergencyState, inc: ModernIncident): ModernBuilding | null {
  const { grid, buildings } = state;
  const ids: number[] = [];
  for (let y = Math.max(0, inc.y - 1); y <= Math.min(grid.h - 1, inc.y + inc.h); y++) {
    for (let x = Math.max(0, inc.x - 1); x <= Math.min(grid.w - 1, inc.x + inc.w); x++) {
      const id = grid.occ[y * grid.w + x];
      if (id >= 0 && id !== inc.buildingId && !ids.includes(id)) ids.push(id);
    }
  }
  const cands = ids
    .map((id) => buildings.find((b) => b.id === id))
    .filter(
      (b): b is ModernBuilding =>
        !!b && b.zone !== 'none' && b.construction >= 1 && !em.incidents.some((o) => o.buildingId === b.id),
    );
  if (cands.length === 0) return null;
  return cands[Math.floor(eventHash(state.seed, state.tick, inc.id, 307) * cands.length)];
}

/** Yangının bir günü. Olay bittiyse true. */
function stepFire(
  state: ModernCityState,
  em: ModernEmergencyState,
  inc: ModernIncident,
  b: ModernBuilding,
  host: EmergencyHost,
): boolean {
  const wet = state.weather?.condition === 'rain' || state.weather?.condition === 'snow';
  const hot = state.activeDisaster?.kind === 'heatwave';
  if (inc.phase === 'working') {
    const mult = Math.max(0.5, Math.min(1.5, (state.serviceBudgets.fire ?? 100) / 100));
    inc.intensity -= 26 * Math.sqrt(mult) * (wet ? 1.15 : 1);
  } else {
    inc.intensity = Math.min(100, inc.intensity + (wet ? 5 : hot ? 9 : 7));
  }
  if (inc.intensity <= 0) {
    // Söndürüldü: kalan hasar onarılana kadar binada durur; ağır hasar bir seviye düşürür
    finish(state, em, inc, 'extinguished');
    setAlert(b, 'fire', false);
    b.fireDamage = Math.round(inc.damage);
    b.upgradeProgress = 0;
    const keep = 1 - inc.damage / 150;
    b.occupants = Math.floor(b.occupants * keep);
    b.workers = Math.floor(b.workers * keep);
    sendHome(state, em, inc);
    return true;
  }
  inc.damage += inc.intensity * 0.045;
  if (inc.damage >= 100) {
    inc.damage = 100;
    finish(state, em, inc, 'destroyed');
    em.ruins.push({ x: inc.x, y: inc.y, w: inc.w, h: inc.h, untilTick: state.tick + RUIN_DAYS });
    sendHome(state, em, inc);
    host.removeBuilding(b.id);
    host.post('sim.em.post.destroyed', { bld: inc.defId }, 'angry', 'em_destroyed');
    return true;
  }
  // Müdahale edilmeyen güçlü yangın komşuya sıçrayabilir
  if (inc.phase !== 'working' && inc.intensity >= 75) {
    const burning = em.incidents.reduce((n, o) => n + (o.kind === 'fire' ? 1 : 0), 0);
    // Ekip yoldaysa çevre tahliye edilip soğutulur: sıçrama ihtimali düşer
    const chance = 0.024 * (inc.phase === 'enroute' ? 0.35 : 1) * (wet ? 0.5 : 1) * (hot ? 1.4 : 1);
    if (burning < maxConcurrentFires(state.pop) + 1 && eventHash(state.seed, state.tick, inc.id, 311) < chance) {
      const t = spreadTarget(state, em, inc);
      if (t) startIncident(state, em, 'fire', t, host);
    }
  }
  return false;
}

/** Suç olayının bir günü. Olay bittiyse true. */
function stepCrime(
  state: ModernCityState,
  em: ModernEmergencyState,
  inc: ModernIncident,
  b: ModernBuilding,
  host: EmergencyHost,
): boolean {
  if (inc.phase === 'working') {
    inc.intensity += 45;
    if (inc.intensity < 100) return false;
    finish(state, em, inc, 'solved');
    setAlert(b, 'crime', false);
    sendHome(state, em, inc);
    return true;
  }
  if (state.tick - inc.startTick < CRIME_WINDOW_DAYS) return false;
  finish(state, em, inc, 'escaped');
  setAlert(b, 'crime', false);
  sendHome(state, em, inc);
  const cx = inc.x + inc.w * 0.5;
  const cy = inc.y + inc.h * 0.5;
  const near = em.scars.find((s) => Math.hypot(s.x - cx, s.y - cy) <= 3);
  if (near) near.untilTick = state.tick + CRIME_SCAR_DAYS;
  else {
    const scar = { x: cx, y: cy, untilTick: state.tick + CRIME_SCAR_DAYS };
    em.scars.push(scar);
    // Kayıp hemen görünsün; tam alan hesabı pahalı olduğundan ay başına bırakılır
    lowerLandValueAround(state.grid, scar);
    if (em.scars.length > MAX_SCARS) em.scars.shift();
  }
  host.post('sim.em.post.escaped', { bld: inc.defId, crime: inc.flavor }, 'angry', 'em_escaped');
  return true;
}

/** Günlük olay adımı. Dönen değer: şebeke/alan haritaları yeniden hesaplanmalı mı? */
export function stepEmergencies(state: ModernCityState, host: EmergencyHost): { networks: boolean; fields: boolean } {
  const em = (state.emergencies ??= createEmergencyState(state));
  const out = { networks: false, fields: false };
  const tick = state.tick;
  if (em.settledTick === undefined && state.pop >= EMERGENCY_MIN_POP) em.settledTick = tick;

  if (em.returning.length > 0) em.returning = em.returning.filter((r) => tick < r.departTick + r.days);
  if (em.ruins.length > 0) em.ruins = em.ruins.filter((r) => tick < r.untilTick);
  if (em.scars.length > 0) {
    const n = em.scars.length;
    em.scars = em.scars.filter((s) => tick < s.untilTick);
    if (em.scars.length !== n) out.fields = true;
  }

  const ready =
    em.settledTick !== undefined && tick - em.settledTick >= EMERGENCY_GRACE_DAYS && state.pop >= EMERGENCY_MIN_POP;
  if (ready) {
    let fires = 0;
    let crimes = 0;
    for (const i of em.incidents) i.kind === 'fire' ? fires++ : crimes++;
    if (fires < maxConcurrentFires(state.pop)) rollNewIncident(state, em, 'fire', 0.036, host);
    if (crimes < 3) rollNewIncident(state, em, 'crime', 0.05, host);
  }

  // Hasarlı binalar yavaş yavaş onarılır
  if (tick % 5 === 0) {
    for (let i = 0; i < state.buildings.length; i++) {
      const b = state.buildings[i];
      if (b.fireDamage === undefined || b.alerts.includes('fire')) continue;
      b.fireDamage -= 5;
      if (b.fireDamage <= 0) b.fireDamage = undefined; // `delete` nesneyi yavaş kipe düşürür
    }
  }

  if (em.incidents.length === 0) return out;
  const list = em.incidents.slice();
  const done = new Set<number>();
  for (const inc of list) {
    const b = state.buildings.find((o) => o.id === inc.buildingId);
    if (!b) {
      // Oyuncu binayı yıktı: olay kapanır, ekip döner
      sendHome(state, em, inc);
      done.add(inc.id);
      continue;
    }
    inc.defId = b.defId;
    if (inc.phase === 'enroute' && inc.unit) {
      if (routeBroken(state.grid, inc.unit, tick)) rerouteUnit(state, inc);
      else if (tick >= inc.unit.departTick + inc.unit.days) inc.phase = 'working';
    }
    if (inc.phase === 'waiting') dispatch(state, em, inc);
    const ended = inc.kind === 'fire' ? stepFire(state, em, inc, b, host) : stepCrime(state, em, inc, b, host);
    if (!ended) continue;
    done.add(inc.id);
    if (inc.damage >= 100) out.networks = out.fields = true;
    if (inc.kind === 'crime' && inc.phase !== 'working') out.fields = true;
  }
  if (done.size > 0) em.incidents = em.incidents.filter((i) => !done.has(i.id));
  return out;
}

/** Geri alma, olayı bu arada kapanmış bir binayı geri getirebilir: üstünde kalan yangın/suç uyarısını siler. */
export function clearStaleIncidentAlerts(state: ModernCityState): void {
  const incidents = state.emergencies?.incidents ?? [];
  for (const b of state.buildings) {
    for (const kind of ['fire', 'crime'] as const) {
      if (b.alerts.includes(kind) && !incidents.some((i) => i.kind === kind && i.buildingId === b.id)) setAlert(b, kind, false);
    }
  }
}

/** Ay kapanışı: sayaçlar geçmişe yazılır. */
export function rollEmergencyMonth(state: ModernCityState): void {
  const em = state.emergencies;
  if (!em) return;
  em.history.push(em.current);
  if (em.history.length > HISTORY_MONTHS) em.history.splice(0, em.history.length - HISTORY_MONTHS);
  em.current = emptyMonth(state);
}

/** Bir binanın olaylardan aldığı günlük mutluluk cezası (0..35). Bina döngüsünün içinde çağrılır. */
export function emergencyHappinessPenalty(em: ModernEmergencyState | undefined, b: ModernBuilding): number {
  let sum = b.fireDamage ? b.fireDamage * 0.12 : 0;
  if (em === undefined || (em.incidents.length === 0 && em.scars.length === 0)) return sum;
  const cx = b.x + b.w * 0.5;
  const cy = b.y + b.h * 0.5;
  for (const i of em.incidents) {
    if (i.buildingId === b.id) sum += i.kind === 'fire' ? 30 : 12;
    else if (i.kind === 'fire') {
      const dx = cx - i.x - i.w * 0.5;
      const dy = cy - i.y - i.h * 0.5;
      if (dx * dx + dy * dy <= 16) sum += 5;
    }
  }
  let near = (CRIME_SCAR_RADIUS + 1e-9) ** 2;
  let hit = false;
  for (const s of em.scars) {
    const dx = cx - s.x;
    const dy = cy - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= near) {
      near = d2;
      hit = true;
    }
  }
  if (hit) sum += 10 * (1 - Math.sqrt(near) / (CRIME_SCAR_RADIUS + 2));
  return Math.min(35, sum);
}

function lowerLandValueAround(grid: ModernGrid, s: { x: number; y: number }): void {
  const { w, h, landValue } = grid;
  const r = CRIME_SCAR_RADIUS;
  for (let y = Math.max(0, Math.floor(s.y - r)); y <= Math.min(h - 1, Math.ceil(s.y + r)); y++) {
    for (let x = Math.max(0, Math.floor(s.x - r)); x <= Math.min(w - 1, Math.ceil(s.x + r)); x++) {
      const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y);
      if (d > r) continue;
      const i = y * w + x;
      landValue[i] = Math.max(0, landValue[i] - Math.round(22 * (1 - d / (r + 1))));
    }
  }
}

/** Çözülmeyen suçların arazi değeri kaybını uygular (alan hesabının sonunda çağrılır). */
export function applyCrimeLandValue(state: ModernCityState): void {
  const scars = state.emergencies?.scars;
  if (!scars) return;
  for (const s of scars) lowerLandValueAround(state.grid, s);
}

/** Enkaz kalkana kadar imara kapalı karolar (yoksa null). */
export function ruinCellSet(state: ModernCityState): Set<number> | null {
  const ruins = state.emergencies?.ruins;
  if (!ruins || ruins.length === 0) return null;
  const out = new Set<number>();
  for (const r of ruins) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.add(y * state.grid.w + x);
  }
  return out;
}

/** Son `months` ayın (süren ay dahil) toplamı. */
export function emergencyTotals(em: ModernEmergencyState, months: number): EmergencyMonth {
  const sum: EmergencyMonth = { ...em.current };
  const past = months > 1 ? em.history.slice(-(months - 1)) : [];
  for (const m of past) {
    sum.fires += m.fires;
    sum.extinguished += m.extinguished;
    sum.destroyed += m.destroyed;
    sum.crimes += m.crimes;
    sum.solved += m.solved;
    sum.escaped += m.escaped;
  }
  return sum;
}
