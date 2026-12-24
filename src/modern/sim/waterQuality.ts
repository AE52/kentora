// Kentora — Su kirliliği: arıtmasız deşarjın su karolarında yayılması, pompa girişindeki kirlilik ve musluk suyu kalitesi.
// Yayılma, her kaynaktan yarıçapı sınırlı en kısa yol taramasıyla (akıntı yönünde ucuz, tersinde pahalı) bulunan
// hedef alana doğru 10 günde bir yumuşak yaklaşmadır → ucuz, kararlı ve belirlenimli.

import { BUILDING_CATALOG } from './catalog';
import { TERRAIN_WATER, type ModernBuilding, type ModernCityState, type ModernGrid } from './types';

export interface ModernWaterQuality {
  /** Su karolarındaki kirlilik (0..255). */
  pol: Uint8Array;
  /** Şebekeye verilen suyun kapasite ağırlıklı ortalama kirliliği (0..100). */
  supplyPollution: number;
  /** Kirli su alan bina sayısı. */
  affected: number;
  /** Kirli sudan hastalanan sakin sayısı. */
  sick: number;
  /** En kirli su çeken pompa (uyarının götüreceği yer). */
  worstPumpId?: number;
  worstPumpPol?: number;
}

export interface WaterQualityHost {
  post(key: string, params: { pct: number }, mood: 'warn' | 'happy', throttleKey: string): void;
}

/** Suyun kirlilik basamağı (0..100 ölçeği): 0 temiz, 1 hafif kirli, 2 kirli, 3 içilmez. */
export type WaterLevel = 0 | 1 | 2 | 3;
export const WATER_SLIGHT = 8;
export const WATER_DIRTY = 18;
export const WATER_FOUL = 50;
export const WATER_STEP_DAYS = 10;

const SPREAD_CELLS = 5;
const MAX_COST = 22;
const RISE = 0.3;
const FALL = 0.16;
const PIPE_REACH = 4;
/** Arıtılmış suyun kıyıya bıraktığı iz: hissedilmeyecek kadar az. */
const TREATED_EMISSION = 14;
const TREATED_WATER_REACH = 6;

export function waterLevel(pct: number): WaterLevel {
  return pct < WATER_SLIGHT ? 0 : pct < WATER_DIRTY ? 1 : pct < WATER_FOUL ? 2 : 3;
}

export function toPct(v: number): number {
  return Math.round((v / 255) * 100);
}

/** Haritanın nehri varsa akıntı yönü (birim vektör), yoksa null (durgun deniz/göl: eşit yayılım). */
export function waterFlowAt(state: ModernCityState, x: number, y: number): { fx: number; fy: number } | null {
  if (state.mapId !== 'dicleyaka') return null;
  const h = state.grid.h;
  // Nehir ekseninin eğimi (mapGen ile aynı eğri); delta kolu ana yataktan batıya ayrılır
  let dx = 48 / h + (Math.cos(y / 19) * 9) / 19;
  const center = 56 + (y / h) * 48 + Math.sin(y / 19) * 9;
  if (y > 80 && x < center - 7) dx -= 24 / 74 + (Math.cos(((y - 76) / 74) * Math.PI) * 6 * Math.PI) / 74;
  const len = Math.hypot(dx, 1);
  return { fx: dx / len, fy: 1 / len };
}

interface Emitter {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Kaynaktaki kirlilik (0..255). */
  strength: number;
  reach: number;
}

/** Yapıya en yakın su karoları (en fazla `reach` halka; ilk su bulunan halka döner). */
function nearWaterCells(grid: ModernGrid, b: { x: number; y: number; w: number; h: number }, reach: number): number[] {
  const { w, h, terrain } = grid;
  for (let r = 0; r <= reach; r++) {
    const out: number[] = [];
    for (let y = b.y - r; y < b.y + b.h + r; y++) {
      if (y < 0 || y >= h) continue;
      const edgeRow = r === 0 || y === b.y - r || y === b.y + b.h + r - 1;
      const step = edgeRow ? 1 : b.w + 2 * r - 1;
      for (let x = b.x - r; x < b.x + b.w + r; x += step) {
        if (x >= 0 && x < w && terrain[y * w + x] === TERRAIN_WATER) out.push(y * w + x);
      }
    }
    if (out.length > 0) return out;
  }
  return [];
}

let costs = new Float64Array(0);
const touched: number[] = [];
const heapIdx: number[] = [];
const heapCost: number[] = [];

function heapPush(idx: number, cost: number): void {
  let i = heapIdx.length;
  heapIdx.push(idx);
  heapCost.push(cost);
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heapCost[p] <= cost) break;
    heapIdx[i] = heapIdx[p];
    heapCost[i] = heapCost[p];
    i = p;
  }
  heapIdx[i] = idx;
  heapCost[i] = cost;
}

function heapPop(): number {
  const top = heapIdx[0];
  const idx = heapIdx.pop()!;
  const cost = heapCost.pop()!;
  const n = heapIdx.length;
  if (n > 0) {
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= n) break;
      if (c + 1 < n && heapCost[c + 1] < heapCost[c]) c++;
      if (heapCost[c] >= cost) break;
      heapIdx[i] = heapIdx[c];
      heapCost[i] = heapCost[c];
      i = c;
    }
    heapIdx[i] = idx;
    heapCost[i] = cost;
  }
  return top;
}

/** Bir kaynağın birim güçteki yayılma izi: erişilen karolar ve ağırlıkları. */
interface Plume {
  cells: number[];
  weights: number[];
}

/** İzler yalnız araziye ve konuma bağlıdır; arazi değişene kadar yeniden taranmaz. */
const plumes = new Map<string, Plume>();
let plumeTerrain = 0;
let plumeMap = '';
/** Son alan hesabında kullanılan izler. */
const usedPlumes: Plume[] = [];

/** Arazi özeti (dörder karo birden okunur: her adımda hesaplanacak kadar ucuz). */
function terrainHash(terrain: Uint8Array): number {
  const words = terrain.byteOffset % 4 === 0 ? terrain.length >> 2 : 0;
  let hash = terrain.length;
  if (words > 0) {
    const view = new Uint32Array(terrain.buffer, terrain.byteOffset, words);
    for (let i = 0; i < words; i++) hash = (Math.imul(hash, 31) + view[i]) | 0;
  }
  for (let i = words * 4; i < terrain.length; i++) hash = (Math.imul(hash, 31) + terrain[i]) | 0;
  return hash;
}

/** Tek kaynağın su karolarındaki etkisini `out` alanına ekler. */
function spreadFrom(state: ModernCityState, e: Emitter, out: Float32Array): void {
  if (e.strength <= 0) return;
  const key = `${e.x},${e.y},${e.w},${e.h},${e.reach}`;
  let plume = plumes.get(key);
  if (!plume) {
    // Fareyle gezdirilen önizlemeler birikmesin
    if (plumes.size >= 64) plumes.clear();
    plumes.set(key, (plume = tracePlume(state, e)));
  }
  usedPlumes.push(plume);
  const { cells, weights } = plume;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const v = out[c] + e.strength * weights[i];
    out[c] = v > 255 ? 255 : v;
  }
}

function tracePlume(state: ModernCityState, e: Emitter): Plume {
  const plume: Plume = { cells: [], weights: [] };
  const { grid } = state;
  const { w, h, terrain } = grid;
  const start = nearWaterCells(grid, e, e.reach);
  if (start.length === 0) return plume;
  if (costs.length < w * h) costs = new Float64Array(w * h).fill(Infinity);
  touched.length = 0;
  heapIdx.length = 0;
  heapCost.length = 0;
  for (const s of start) {
    costs[s] = 0;
    touched.push(s);
    heapPush(s, 0);
  }
  while (heapIdx.length > 0) {
    const cost = heapCost[0];
    const u = heapPop();
    if (cost > costs[u]) continue;
    plume.cells.push(u);
    plume.weights.push(Math.exp(-cost / SPREAD_CELLS));
    const ux = u % w;
    const uy = (u - ux) / w;
    const flow = waterFlowAt(state, ux, uy);
    for (let dy = -1; dy <= 1; dy++) {
      const y = uy + dy;
      if (y < 0 || y >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = ux + dx;
        if (x < 0 || x >= w) continue;
        const v = y * w + x;
        if (terrain[v] !== TERRAIN_WATER) continue;
        // Çapraz sızma yalnız en az bir yan karo da suysa (kara köprüsünü atlamasın)
        if (dx !== 0 && dy !== 0 && terrain[uy * w + x] !== TERRAIN_WATER && terrain[y * w + ux] !== TERRAIN_WATER) continue;
        const len = dx !== 0 && dy !== 0 ? 1.414 : 1;
        let k = 1;
        if (flow) {
          const dot = (dx * flow.fx + dy * flow.fy) / len;
          k = dot > 0 ? 1 - 0.45 * dot : 1 - 1.6 * dot;
        }
        const next = cost + len * k;
        if (next > MAX_COST || next >= costs[v]) continue;
        if (costs[v] === Infinity) touched.push(v);
        costs[v] = next;
        heapPush(v, next);
      }
    }
  }
  for (const c of touched) costs[c] = Infinity;
  return plume;
}

/** Deşarjın kirletme gücü: debisiyle artar (küçük şehir az kirletir). */
function outfallStrength(flowM3: number): number {
  return Math.min(255, 255 * Math.sqrt(Math.max(0, flowM3) / 2000));
}

/**
 * Kaynakların uzun vadede yaratacağı kirlilik alanı (0..255).
 * `fullLoad`: tesisler tam kapasite çalışıyormuş gibi hesapla (yerleştirme önizlemesi).
 */
export function waterTargetField(
  state: ModernCityState,
  fullLoad: boolean,
  extra?: { defId: string; x: number; y: number },
): Float32Array {
  const { grid, buildings } = state;
  const out = new Float32Array(grid.w * grid.h);
  usedPlumes.length = 0;
  const tk = terrainHash(grid.terrain);
  if (tk !== plumeTerrain || state.mapId !== plumeMap) {
    plumes.clear();
    plumeTerrain = tk;
    plumeMap = state.mapId;
  }
  const load = state.sewageCapM3 > 0 ? Math.min(1, state.sewageUseM3 / state.sewageCapM3) : 0;
  const add = (defId: string, x: number, y: number, share: number): void => {
    const def = BUILDING_CATALOG[defId as ModernBuilding['defId']];
    if (!def || def.sewageCapM3 <= 0 || share <= 0) return;
    // Kıyı deşarjı ham atık bırakır; diğer bütün kanalizasyon tesisleri arıtır
    const raw = defId === 'sewage_outfall';
    spreadFrom(
      state,
      {
        x,
        y,
        w: def.w,
        h: def.h,
        strength: raw ? outfallStrength(def.sewageCapM3 * share) : TREATED_EMISSION,
        reach: raw ? 3 : TREATED_WATER_REACH,
      },
      out,
    );
  };
  for (const b of buildings) {
    if (b.construction < 1) continue;
    if (fullLoad) add(b.defId, b.x, b.y, 1);
    else if (b.powered) add(b.defId, b.x, b.y, load);
  }
  if (extra) add(extra.defId, extra.x, extra.y, 1);
  return out;
}

/** Kıyıdan su çeken yapının girişindeki ortalama kirlilik (0..100). */
export function intakePollution(
  grid: ModernGrid,
  field: ArrayLike<number>,
  b: { x: number; y: number; w: number; h: number },
): number {
  const cells = nearWaterCells(grid, b, 3);
  if (cells.length === 0) return 0;
  let sum = 0;
  for (const c of cells) sum += field[c];
  return toPct(sum / cells.length);
}

export function isSurfacePump(defId: string): boolean {
  const def = BUILDING_CATALOG[defId as ModernBuilding['defId']];
  return !!def && def.waterProdM3 > 0 && def.requiresWaterEdge === true;
}

export interface WaterPlacementForecast {
  /** Pompa: kendi girişindeki; deşarj: en çok etkilenen pompadaki beklenen kirlilik (0..100). */
  pct: number;
  level: WaterLevel;
  /** Deşarj: beklenen kalitesi "kirli" olacak pompa sayısı. */
  dirtyPumps: number;
  pumps: number;
}

/** Yerleştirme önizlemesi: bu noktaya kurulursa uzun vadede su ne kadar kirli olur? */
export function forecastPlacement(
  state: ModernCityState,
  defId: string,
  x: number,
  y: number,
): WaterPlacementForecast | null {
  const def = BUILDING_CATALOG[defId as ModernBuilding['defId']];
  if (!def) return null;
  if (isSurfacePump(defId)) {
    const pct = intakePollution(state.grid, waterTargetField(state, true), { x, y, w: def.w, h: def.h });
    return { pct, level: waterLevel(pct), dirtyPumps: 0, pumps: 0 };
  }
  if (def.sewageCapM3 <= 0) return null;
  const field = waterTargetField(state, true, { defId, x, y });
  let pct = 0;
  let pumps = 0;
  let dirtyPumps = 0;
  for (const b of state.buildings) {
    if (!isSurfacePump(b.defId)) continue;
    pumps++;
    const p = intakePollution(state.grid, field, b);
    if (p > pct) pct = p;
    if (p >= WATER_DIRTY) dirtyPumps++;
  }
  return { pct, level: waterLevel(pct), dirtyPumps, pumps };
}

let labels = new Int32Array(0);
let queue = new Int32Array(0);

/** Her binaya, bağlı olduğu boru hattını besleyen kaynakların karışım kirliliğini yazar. */
function distribute(state: ModernCityState, wq: ModernWaterQuality): void {
  const { grid, buildings } = state;
  const { w, h, pipe } = grid;
  const len = w * h;
  if (labels.length < len) {
    labels = new Int32Array(len);
    queue = new Int32Array(len);
  }
  labels.fill(0, 0, len);
  const prod: number[] = [0];
  const dirt: number[] = [0];
  let totalProd = 0;
  let totalDirt = 0;
  wq.worstPumpId = undefined;
  wq.worstPumpPol = undefined;

  const flood = (from: number, label: number): void => {
    let head = 0;
    let tail = 0;
    labels[from] = label;
    queue[tail++] = from;
    while (head < tail) {
      const u = queue[head++];
      const ux = u % w;
      const uy = (u - ux) / w;
      for (let y = Math.max(0, uy - 1); y <= Math.min(h - 1, uy + 1); y++) {
        for (let x = Math.max(0, ux - 1); x <= Math.min(w - 1, ux + 1); x++) {
          const v = y * w + x;
          if (pipe[v] === 1 && labels[v] === 0) {
            labels[v] = label;
            queue[tail++] = v;
          }
        }
      }
    }
  };

  for (const b of buildings) {
    const def = BUILDING_CATALOG[b.defId];
    if (!def || def.waterProdM3 <= 0 || b.construction < 1) continue;
    const surface = def.requiresWaterEdge === true;
    const p = surface ? intakePollution(grid, wq.pol, b) : 0;
    if (surface) {
      b.waterPol = p;
      if (p >= WATER_DIRTY && p > (wq.worstPumpPol ?? 0)) {
        wq.worstPumpId = b.id;
        wq.worstPumpPol = p;
      }
    }
    if (!b.powered) continue;
    totalProd += def.waterProdM3;
    totalDirt += def.waterProdM3 * p;
    // Kaynağın değdiği her boru hattı ondan beslenir
    const seen = new Set<number>();
    for (let y = Math.max(0, b.y - PIPE_REACH); y < Math.min(h, b.y + b.h + PIPE_REACH); y++) {
      for (let x = Math.max(0, b.x - PIPE_REACH); x < Math.min(w, b.x + b.w + PIPE_REACH); x++) {
        const c = y * w + x;
        if (pipe[c] !== 1) continue;
        if (labels[c] === 0) {
          prod.push(0);
          dirt.push(0);
          flood(c, prod.length - 1);
        }
        const l = labels[c];
        if (seen.has(l)) continue;
        seen.add(l);
        prod[l] += def.waterProdM3;
        dirt[l] += def.waterProdM3 * p;
      }
    }
  }
  wq.supplyPollution = totalProd > 0 ? Math.round(totalDirt / totalProd) : 0;

  // Bütün hatlar aynı kalitedeyse (tek şebeke: olağan durum) bina başına hat aramaya gerek yok
  let uniform = true;
  for (let l = 1; l < prod.length; l++) {
    if (Math.round(dirt[l] / Math.max(1, prod[l])) !== wq.supplyPollution) uniform = false;
  }

  let affected = 0;
  let sick = 0;
  for (const b of buildings) {
    if (isSurfacePump(b.defId)) continue;
    if (!b.watered || b.construction < 1 || BUILDING_CATALOG[b.defId]?.waterUseM3 === 0) {
      if (b.waterPol !== undefined) b.waterPol = undefined;
      continue;
    }
    let best = -1;
    let bestD = Infinity;
    if (totalDirt > 0 && !uniform) {
      for (let y = Math.max(0, b.y - PIPE_REACH); y < Math.min(h, b.y + b.h + PIPE_REACH); y++) {
        for (let x = Math.max(0, b.x - PIPE_REACH); x < Math.min(w, b.x + b.w + PIPE_REACH); x++) {
          const l = labels[y * w + x];
          if (l === 0) continue;
          const d = Math.max(b.x - x, 0, x - b.x - b.w + 1) + Math.max(b.y - y, 0, y - b.y - b.h + 1);
          if (d < bestD) {
            bestD = d;
            best = l;
          }
        }
      }
    }
    // Borusuz, doğrudan tesis dibindeki bina: şehir ortalaması
    const p = best > 0 ? Math.round(dirt[best] / Math.max(1, prod[best])) : totalDirt > 0 ? wq.supplyPollution : 0;
    // `delete` yok: bina nesneleri sözlük kipine düşer ve bütün günlük bina döngüleri yavaşlar
    const next = p > 0 ? p : undefined;
    if (b.waterPol !== next) b.waterPol = next;
    if (b.zone !== 'none' && p >= WATER_DIRTY) {
      affected++;
      sick += Math.round(b.occupants * sickShare(p));
    }
  }
  wq.affected = affected;
  wq.sick = sick;
}

/** Kirli suyun hasta ettiği sakin oranı (0..0.3). */
export function sickShare(pct: number): number {
  return pct < WATER_DIRTY ? 0 : Math.min(0.3, 0.06 + (pct - WATER_DIRTY) * 0.004);
}

/** Kirli suyun günlük mutluluk cezası (0..18). Temiz ve hafif kirli su cezasızdır. */
export function dirtyWaterPenalty(b: ModernBuilding): number {
  const p = b.waterPol ?? 0;
  return p < WATER_DIRTY ? 0 : Math.min(18, 5 + (p - WATER_DIRTY) * 0.25);
}

/** Kirli ya da kirlenebilecek karolar: adım yalnız bunları gezer (kayda girmez, yüklemede yeniden kurulur). */
interface ActiveCells {
  cells: number[];
  has: Uint8Array;
  plumes: Set<Plume>;
  /** Son adımda hiç kirli karo kalmadı. */
  clean: boolean;
}
const activeCells = new WeakMap<ModernWaterQuality, ActiveCells>();

function addActive(a: ActiveCells, cell: number): void {
  if (a.has[cell] === 1) return;
  a.has[cell] = 1;
  a.cells.push(cell);
}

/** 10 günde bir: kirlilik alanı hedefe yaklaşır, pompalar ve binalar güncellenir. */
export function stepWaterQuality(state: ModernCityState, host: WaterQualityHost): void {
  if (state.tick % WATER_STEP_DAYS !== 5) return;
  const len = state.grid.w * state.grid.h;
  const hasSewage = state.buildings.some((b) => BUILDING_CATALOG[b.defId]?.sewageCapM3 > 0);
  let wq = state.waterQuality;
  if (!wq) {
    if (!hasSewage) return;
    wq = state.waterQuality = { pol: new Uint8Array(len), supplyPollution: 0, affected: 0, sick: 0 };
  }
  const target = waterTargetField(state, false);
  const { pol } = wq;
  let act = activeCells.get(wq);
  if (!act) {
    act = { cells: [], has: new Uint8Array(len), plumes: new Set(), clean: false };
    for (let i = 0; i < len; i++) if (pol[i] > 0) addActive(act, i);
    activeCells.set(wq, act);
  }
  for (const p of usedPlumes) {
    if (act.plumes.has(p)) continue;
    act.plumes.add(p);
    for (const c of p.cells) addActive(act, c);
  }
  let work = false;
  let dirtyCells = 0;
  for (const i of act.cells) {
    const cur = pol[i];
    const t = target[i];
    if (cur === 0 && t < 1) continue;
    work = true;
    const d = (t - cur) * (t > cur ? RISE : FALL);
    // En az 1 adım: yuvarlama yüzünden temizlenme yarıda kalmasın
    pol[i] = t > cur ? Math.min(255, Math.round(cur + Math.max(d, Math.min(1, t - cur)))) : Math.max(0, Math.floor(cur + Math.min(d, 0)));
    if (pol[i] > 0) dirtyCells++;
  }
  // Su tertemizken ve onu kirleten yokken dağıtılacak kirlilik de yok
  if (act.clean && !work) return;
  const before = wq.affected;
  distribute(state, wq);
  act.clean = dirtyCells === 0;
  if (wq.affected > 0) host.post('sim.wq.post.dirty', { pct: wq.supplyPollution }, 'warn', 'wq_dirty');
  else if (before > 0) host.post('sim.wq.post.clean', { pct: wq.supplyPollution }, 'happy', 'wq_clean');
}
