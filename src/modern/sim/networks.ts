// Kentora — Elektrik, Su & Kanalizasyon Şebekeleri ve Hizmet/Çevre Alanları.

import { applyCrimeLandValue } from './emergencies';
import {
  BUILDING_CATALOG,
  ROAD_CATALOG,
  SPECIALIZATION_CATALOG,
  type ModernActiveSpecialization,
  type ModernSpecializationDef,
} from './catalog';
import {
  ROAD_CODE_TO_TYPE,
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_WATER,
  type ModernBuilding,
  type ModernCityState,
  type ModernDistrictSpecialization,
  type ModernGrid,
  type ModernIntersectionConfig,
  type ModernPolicyId,
  type ModernPowerBlackout,
  type ModernTransitTransferHub,
} from './types';
import { computeTransitDemand, refreshTransitRoutes } from './transitRoutes';
import {
  isElevatedRoadCode,
  roadCodeOnLayer,
  roadDirOnLayer,
  roadElevCodeOnLayer,
  roadElevLevel,
  roadLayerOnAxis,
  roadLevelsLinked,
  roadXAxis,
} from './roadElevation';

export const POWER_JUMP_RADIUS = 5;
export const ROAD_POWER_ENTRY_RADIUS = 1;
export const ROAD_POWER_DELIVER_RADIUS = 4;
export const PIPE_COVER_RADIUS = 4;

// Mahalle politika bit maskeleri (O(1) sıfır tahsisatlı sorgu)
export const POL_SMART_METER = 1 << 0;
export const POL_WATER_SAVING = 1 << 1;
export const POL_HEAVY_TRAFFIC_BAN = 1 << 2;
export const POL_FREE_TRANSIT = 1 << 3;
export const POL_ZERO_WASTE = 1 << 4;
export const POL_CLEAN_AIR = 1 << 5;
export const POL_SMALL_BUSINESS = 1 << 6;
export const POL_GREEN_ROOFS = 1 << 7;
export const POL_TECH_HOMES = 1 << 8;
export const POL_NIGHT_ECONOMY = 1 << 9;

const POLICY_TO_BIT: Record<ModernPolicyId, number> = {
  smart_meter: POL_SMART_METER,
  water_saving: POL_WATER_SAVING,
  heavy_traffic_ban: POL_HEAVY_TRAFFIC_BAN,
  free_transit: POL_FREE_TRANSIT,
  zero_waste: POL_ZERO_WASTE,
  clean_air: POL_CLEAN_AIR,
  small_business: POL_SMALL_BUSINESS,
  green_roofs: POL_GREEN_ROOFS,
  tech_homes: POL_TECH_HOMES,
  night_economy: POL_NIGHT_ECONOMY,
};

// Yeniden kullanılabilir çalışma tamponları (GC baskısını sıfırlar, 5 yıl < 100ms)
let scratchLen = 0;
let scratchConductor = new Uint8Array(0);
let scratchHop = new Int32Array(0);
let scratchQueue = new Int32Array(0);
let scratchWaterHop = new Int32Array(0);
let scratchSewageHop = new Int32Array(0);
let scratchGarbageCov = new Uint8Array(0);
let scratchTransitRelief = new Float32Array(0);
const scratchDistrictMasks = new Uint16Array(256);
const scratchDistrictSpecs: Array<ModernDistrictSpecialization> = new Array(256).fill('none');

function ensureScratch(len: number): void {
  if (scratchLen >= len) return;
  scratchLen = len;
  scratchConductor = new Uint8Array(len);
  scratchHop = new Int32Array(len);
  scratchQueue = new Int32Array(len);
  scratchWaterHop = new Int32Array(len);
  scratchSewageHop = new Int32Array(len);
  scratchGarbageCov = new Uint8Array(len);
  scratchTransitRelief = new Float32Array(len);
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function clamp100(v: number): number {
  return v < 0 ? 0 : v > 100 ? 100 : Math.round(v);
}

export function buildDistrictPolicyMasks(
  state: ModernCityState,
  outMasks: Uint16Array = scratchDistrictMasks,
): boolean {
  outMasks.fill(0);
  const districts = state.districts;
  if (!districts || districts.length === 0) return false;
  let anyPolicy = false;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (d.id <= 0 || d.id > 255 || !d.policies || d.policies.length === 0) continue;
    let mask = 0;
    for (let j = 0; j < d.policies.length; j++) {
      const bit = POLICY_TO_BIT[d.policies[j]];
      if (bit) mask |= bit;
    }
    outMasks[d.id] = mask;
    if (mask !== 0) anyPolicy = true;
  }
  return anyPolicy;
}

export function buildDistrictSpecTable(
  state: ModernCityState,
  outSpecs: Array<ModernDistrictSpecialization> = scratchDistrictSpecs,
): boolean {
  outSpecs.fill('none');
  const districts = state.districts;
  if (!districts || districts.length === 0) return false;
  let anySpec = false;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    if (d.id <= 0 || d.id > 255) continue;
    const spec = d.specialization ?? 'none';
    if (spec !== 'none') {
      outSpecs[d.id] = spec;
      anySpec = true;
    }
  }
  return anySpec;
}

export function getBuildingSpecializationDef(
  state: ModernCityState,
  b: ModernBuilding,
  specs: Array<ModernDistrictSpecialization> = scratchDistrictSpecs,
): ModernSpecializationDef | null {
  if (b.zone === 'none') return null;
  const { w, h, district } = state.grid;
  const cx = Math.max(0, Math.min(w - 1, b.x + Math.floor(b.w / 2)));
  const cy = Math.max(0, Math.min(h - 1, b.y + Math.floor(b.h / 2)));
  const did = district[cy * w + cx];
  const spec = did > 0 ? specs[did] : (b.specialization ?? 'none');
  if (!spec || spec === 'none') return null;
  const def = SPECIALIZATION_CATALOG[spec as ModernActiveSpecialization];
  if (!def || !def.targetZones.includes(b.zone)) return null;
  return def;
}

export function getBuildingDistrictMask(
  state: ModernCityState,
  b: ModernBuilding,
  masks: Uint16Array = scratchDistrictMasks,
): number {
  const { w, h, district } = state.grid;
  const cx = Math.max(0, Math.min(w - 1, b.x + Math.floor(b.w / 2)));
  const cy = Math.max(0, Math.min(h - 1, b.y + Math.floor(b.h / 2)));
  const did = district[cy * w + cx];
  return did > 0 ? masks[did] : 0;
}

export function getGarbageCoverageAt(idx: number): number {
  if (idx < 0 || idx >= scratchGarbageCov.length) return 0;
  return scratchGarbageCov[idx];
}

export function getBuildingPowerProdMW(state: ModernCityState, b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  if (!def || def.powerProdMW <= 0 || b.construction < 1) return 0;
  const budgetKey = def.budgetKey ?? 'power';
  const rawBudget = state.serviceBudgets[budgetKey] ?? state.serviceBudgets.power ?? 100;
  const budgetMult = Math.max(0.5, Math.min(1.5, rawBudget / 100));
  if (def.windScaled) {
    const cx = Math.min(state.grid.w - 1, b.x + Math.floor(b.w / 2));
    const cy = Math.min(state.grid.h - 1, b.y + Math.floor(b.h / 2));
    const windVal = state.grid.wind[cy * state.grid.w + cx];
    // 0..100 rüzgâr -> 0.25x..2.0x baz MW (50 rüzgâr = 1.0x baz MW)
    const windMult = Math.max(0.25, windVal / 50);
    const weatherWindBonus = state.weather?.windBonusPct ?? 0;
    const weatherMult = Math.max(0.7, 1 + weatherWindBonus / 100);
    return Number((def.powerProdMW * windMult * budgetMult * weatherMult).toFixed(2));
  }
  return Number((def.powerProdMW * budgetMult).toFixed(2));
}

export function getBuildingAreaFactor(b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  const baseArea = def ? Math.max(1, def.w * def.h) : 1;
  const actualArea = Math.max(1, b.w * b.h);
  // Büyük parseller orantılı kapasite/tüketim alır ama hafif ölçek ekonomisi uygular
  return Math.max(0.65, Math.min(2.2, Math.sqrt(actualArea / baseArea)));
}

export function getBuildingPowerUseMW(b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  if (!def || def.powerUseMW <= 0) return 0;
  if (def.category === 'zone') {
    const cap = b.maxOccupants > 0 ? b.maxOccupants : b.maxWorkers;
    const cur = b.maxOccupants > 0 ? b.occupants : b.workers;
    const occRatio = cap > 0 ? Math.max(0, Math.min(1, cur / cap)) : 1;
    const loadScale = 0.4 + 0.6 * occRatio;
    return Number((def.powerUseMW * getBuildingAreaFactor(b) * loadScale).toFixed(2));
  }
  return def.powerUseMW;
}

export function getBuildingWaterUseM3(b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  if (!def || def.waterUseM3 <= 0) return 0;
  if (def.category === 'zone') {
    return Math.round(def.waterUseM3 * getBuildingAreaFactor(b));
  }
  return def.waterUseM3;
}

export function getBuildingSewageUseM3(b: ModernBuilding): number {
  const def = BUILDING_CATALOG[b.defId];
  if (!def || def.sewageUseM3 <= 0) return 0;
  if (def.category === 'zone') {
    return Math.round(def.sewageUseM3 * getBuildingAreaFactor(b));
  }
  return def.sewageUseM3;
}

function setBuildingAlert(b: ModernBuilding, alert: 'no_power' | 'no_water' | 'no_sewage', active: boolean): void {
  const idx = b.alerts.indexOf(alert);
  if (active && idx === -1) {
    b.alerts.push(alert);
  } else if (!active && idx !== -1) {
    b.alerts.splice(idx, 1);
  }
}

/** Dönüşümlü kesinti bölge (fider) karosu boyutu: mahalle × 8×8 karo parçası tek bir kesinti grubu olur */
export const POWER_FEEDER_CHUNK = 8;
/** Dönüşümlü kesintide karanlık bölgelerin kaç oyun gününde bir yer değiştirdiği */
export const POWER_ROTATION_DAYS = 5;
/** Kademe başına göreli kesinti ağırlığı (0 = temel hizmetler korunur; sanayi en çok kesilir) */
const POWER_TIER_CUT_WEIGHT = [0, 0.5, 1, 1.6];
export const POWER_TIER_LABELS = ['Temel hizmetler', 'Konut', 'Ticaret/Ofis', 'Sanayi'];

interface PowerConsumer {
  b: ModernBuilding;
  useMW: number;
  /** 0 temel hizmet, 1 konut (+ diğer kamu), 2 ticaret/ofis, 3 sanayi */
  tier: number;
  /** Temel hizmet içi alt öncelik: su/kanalizasyon (0) önce */
  sub: number;
  hop: number;
  /** Mahalle + fider parçası anahtarı */
  group: number;
}

/** Elektrik kesinti kademesi: 0 temel hizmet, 1 konut/diğer kamu, 2 ticaret/ofis, 3 sanayi */
export function getPowerTier(category: string, zone: string): number {
  if (
    category === 'water' ||
    category === 'sewage' ||
    category === 'health' ||
    category === 'fire' ||
    category === 'police' ||
    category === 'education'
  ) {
    return 0;
  }
  if (category !== 'zone') return 1;
  if (zone === 'res_low' || zone === 'res_high') return 1;
  if (zone === 'ind') return 3;
  return 2;
}

function powerHash(a: number, b: number): number {
  let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d);
  x ^= x >>> 12;
  x = Math.imul(x, 0x297a2d39);
  x ^= x >>> 15;
  return x >>> 0;
}

function setConsumerPowered(c: PowerConsumer, on: boolean): void {
  c.b.powered = on;
  setBuildingAlert(c.b, 'no_power', !on);
}

/**
 * Elektrik açığında öncelikli + dönüşümlü kesinti dağıtımı (deterministik, tohumlu).
 *  1. Temel hizmetler (sağlık, su/kanalizasyon, itfaiye, polis, okul) önce beslenir.
 *  2. Kalan açık konut / ticaret-ofis / sanayi kademelerine ağırlıklı paylaştırılır
 *     (sanayi en çok, konut en az kesilir) — karanlık talep payı açıkla orantılıdır.
 *  3. Her kademede kesinti bütün bölgeler (mahalle × 8×8 fider) hâlinde uygulanır ve tohumlu bir
 *     halka üzerinde her POWER_ROTATION_DAYS günde bir kayar; böylece karanlık şehirde dolaşır.
 *  4. Grup sınırından artan kapasite son kesilen binalara geri dağıtılır.
 */
function allocatePowerWithRotation(
  state: ModernCityState,
  consumers: PowerConsumer[],
  totalProdMW: number,
): ModernPowerBlackout {
  const phase = Math.floor(Math.max(0, state.tick ?? 0) / POWER_ROTATION_DAYS);
  const tierBuildings = [0, 0, 0, 0];
  const tierCutPct = [0, 0, 0, 0];
  const tierDemand = [0, 0, 0, 0];
  let demandMW = 0;
  for (let i = 0; i < consumers.length; i++) {
    tierDemand[consumers[i].tier] += consumers[i].useMW;
    demandMW += consumers[i].useMW;
  }

  if (demandMW <= totalProdMW + 1e-6) {
    for (let i = 0; i < consumers.length; i++) setConsumerPowered(consumers[i], true);
    return { buildings: 0, tierBuildings, tierCutPct, worstTier: -1, phase };
  }

  // a) Temel hizmetler: su/kanalizasyon önce, sonra santrale yakınlık
  const essential: PowerConsumer[] = [];
  const cut: PowerConsumer[] = [];
  for (let i = 0; i < consumers.length; i++) {
    if (consumers[i].tier === 0) essential.push(consumers[i]);
  }
  essential.sort((a, b) => a.sub - b.sub || a.hop - b.hop || a.b.id - b.b.id);
  let remainingMW = totalProdMW;
  for (let i = 0; i < essential.length; i++) {
    const c = essential[i];
    if (remainingMW + 1e-6 >= c.useMW) {
      remainingMW = Math.max(0, remainingMW - c.useMW);
      setConsumerPowered(c, true);
    } else {
      setConsumerPowered(c, false);
      cut.push(c);
    }
  }

  // b) Kademe başına hedef kesinti: Σ min(1, w_t·f)·D_t = açık (f ikili arama ile)
  const restDemand = tierDemand[1] + tierDemand[2] + tierDemand[3];
  const deficitMW = Math.max(0, restDemand - remainingMW);
  const cutTarget = [0, 0, 0, 0];
  if (deficitMW >= restDemand - 1e-6) {
    cutTarget[1] = tierDemand[1];
    cutTarget[2] = tierDemand[2];
    cutTarget[3] = tierDemand[3];
  } else if (deficitMW > 0) {
    let lo = 0;
    let hi = 1 / POWER_TIER_CUT_WEIGHT[1];
    for (let it = 0; it < 40; it++) {
      const f = (lo + hi) * 0.5;
      let sum = 0;
      for (let t = 1; t <= 3; t++) sum += Math.min(1, POWER_TIER_CUT_WEIGHT[t] * f) * tierDemand[t];
      if (sum < deficitMW) lo = f;
      else hi = f;
    }
    for (let t = 1; t <= 3; t++) cutTarget[t] = Math.min(1, POWER_TIER_CUT_WEIGHT[t] * hi) * tierDemand[t];
  }

  // c) Her kademede bölge grupları tohumlu bir halkaya dizilir; kesinti penceresi evreyle kayar
  const seed = state.seed | 0;
  for (let t = 1; t <= 3; t++) {
    const groupMap = new Map<number, PowerConsumer[]>();
    for (let i = 0; i < consumers.length; i++) {
      const c = consumers[i];
      if (c.tier !== t) continue;
      let list = groupMap.get(c.group);
      if (!list) {
        list = [];
        groupMap.set(c.group, list);
      }
      list.push(c);
    }
    if (groupMap.size === 0) continue;

    const groups: Array<{ key: number; order: number; mw: number; list: PowerConsumer[] }> = [];
    for (const [key, list] of groupMap) {
      let mw = 0;
      for (let i = 0; i < list.length; i++) mw += list[i].useMW;
      list.sort((a, b) => a.hop - b.hop || a.b.id - b.b.id);
      groups.push({ key, order: powerHash(seed + t * 7919, key), mw, list });
    }
    groups.sort((a, b) => a.order - b.order || a.key - b.key);

    const target = cutTarget[t];
    if (target <= 1e-6) {
      for (let g = 0; g < groups.length; g++) {
        for (const c of groups[g].list) setConsumerPowered(c, true);
      }
      continue;
    }

    // Pencere başlangıcı: halkadaki MW konumu = (evre × hedef + tohum ofseti) mod toplam
    const ringMW = tierDemand[t];
    const offset = (powerHash(seed, t) / 4294967296) * ringMW;
    const start = (phase * target + offset) % ringMW;
    let startIdx = 0;
    let acc = 0;
    for (let g = 0; g < groups.length; g++) {
      if (acc + groups[g].mw > start) {
        startIdx = g;
        break;
      }
      acc += groups[g].mw;
    }

    const isCut = new Uint8Array(groups.length);
    const tierCut: PowerConsumer[] = [];
    let cutMW = 0;
    for (let k = 0; k < groups.length && cutMW + 1e-6 < target; k++) {
      const g = (startIdx + k) % groups.length;
      isCut[g] = 1;
      cutMW += groups[g].mw;
      for (let i = 0; i < groups[g].list.length; i++) tierCut.push(groups[g].list[i]);
    }
    for (let g = 0; g < groups.length; g++) {
      for (const c of groups[g].list) setConsumerPowered(c, isCut[g] === 0);
    }
    // Grup sınırı aşımını aynı kademede telafi et: son kesilen grubun binaları (sondan) geri beslenir
    let overshootMW = cutMW - target;
    for (let i = tierCut.length - 1; i >= 0 && overshootMW > 1e-6; i--) {
      const c = tierCut[i];
      if (c.useMW <= overshootMW + 1e-6) {
        overshootMW -= c.useMW;
        cutMW -= c.useMW;
        setConsumerPowered(c, true);
      }
    }
    for (let i = tierCut.length - 1; i >= 0; i--) {
      if (!tierCut[i].b.powered) cut.push(tierCut[i]);
    }
    remainingMW -= tierDemand[t] - cutMW;
  }

  // d) Kalan küçük artığı kesilen binalara geri ver (yüksek öncelikli kademe ve son kesilen önce)
  if (remainingMW > 1e-6 && cut.length > 0) {
    const order = cut.map((c, i) => ({ c, i }));
    order.sort((a, b) => a.c.tier - b.c.tier || a.i - b.i);
    for (let k = 0; k < order.length; k++) {
      const c = order[k].c;
      if (c.useMW <= remainingMW + 1e-6) {
        remainingMW -= c.useMW;
        setConsumerPowered(c, true);
      }
    }
  }

  // e) Özet
  const tierCutMW = [0, 0, 0, 0];
  let total = 0;
  for (let i = 0; i < consumers.length; i++) {
    const c = consumers[i];
    if (c.b.powered) continue;
    tierBuildings[c.tier]++;
    tierCutMW[c.tier] += c.useMW;
    total++;
  }
  let worstTier = -1;
  let worstPct = 0;
  for (let t = 0; t <= 3; t++) {
    tierCutPct[t] = tierDemand[t] > 0 ? Math.round((tierCutMW[t] / tierDemand[t]) * 100) : 0;
    if (tierBuildings[t] > 0 && tierCutPct[t] >= worstPct) {
      worstPct = tierCutPct[t];
      worstTier = t;
    }
  }
  return { buildings: total, tierBuildings, tierCutPct, worstTier, phase };
}

/**
 * Santrallerden elektrik direklerine, bitişik binalara (≤5 karo), imarlı alanlara
 * ve asfalt yollar boyunca yeraltı sokak kablolarına BFS ile elektrik dağıtır.
 * Üretim < tüketim ise öncelikli + dönüşümlü kesinti uygulanır (`allocatePowerWithRotation`, `alerts: 'no_power'`).
 */
export function recomputePowerNetwork(state: ModernCityState): void {
  const { grid, buildings } = state;
  const { w, h, powerLine, powered, occ, zone, road } = grid;
  const len = w * h;

  powered.fill(0);
  ensureScratch(len);
  const hasPolicies = buildDistrictPolicyMasks(state, scratchDistrictMasks);
  const hasSpecs = buildDistrictSpecTable(state, scratchDistrictSpecs);
  const heatingLoadPct = state.weather?.heatingLoadPct ?? 0;
  const heatwavePowerPct = state.activeDisaster?.kind === 'heatwave' ? 12 : 0;
  const weatherPowerMult = 1 + (heatingLoadPct + heatwavePowerPct) / 100;

  // 1. İletken karoları (santraller, direkler/teller, binalar, imarlı alanlar) işaretle ve toplam üretimi hesapla
  const isConductor = scratchConductor;
  const condHop = scratchHop;
  const queue = scratchQueue;
  isConductor.fill(0, 0, len);
  condHop.fill(-1, 0, len);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < len; i++) {
    if (powerLine[i] > 0 || occ[i] >= 0 || zone[i] > 0) {
      isConductor[i] = 1;
    }
  }

  let totalProdMW = 0;
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const prod = getBuildingPowerProdMW(state, b);
    if (prod > 0) {
      totalProdMW += prod;
      b.powered = true;
      setBuildingAlert(b, 'no_power', false);
      for (let dy = 0; dy < b.h; dy++) {
        for (let dx = 0; dx < b.w; dx++) {
          const x = b.x + dx;
          const y = b.y + dy;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const idx = y * w + x;
          isConductor[idx] = 1;
          if (condHop[idx] === -1) {
            condHop[idx] = 0;
            queue[tail++] = idx;
          }
        }
      }
    }
  }

  // 2. Çok kaynaklı BFS:
  //    - Santral, direk, bina ve imarlı karolar ≤5 karo yarıçapındaki diğer iletkenlere atlar,
  //      ≤2 karo mesafedeki asfalt yolların yeraltı sokak kablosuna bağlanır.
  //    - Enerjilenen yollar 8-komşu diğer yollar boyunca kesintisiz elektrik taşır ve
  //      ≤4 karo çevresindeki tüm imar/bina/direklere elektrik verir.
  if (totalProdMW > 0) {
    while (head < tail) {
      const u = queue[head++];
      const ux = u % w;
      const uy = (u - ux) / w;
      const nextHop = condHop[u] + 1;

      if (road[u] > 0) {
        // Yol -> 8-komşu yollar boyunca yeraltı sokak kablosu sürekliliği
        const rMinY = uy > 0 ? uy - 1 : 0;
        const rMaxY = uy + 1 < h ? uy + 1 : h - 1;
        const rMinX = ux > 0 ? ux - 1 : 0;
        const rMaxX = ux + 1 < w ? ux + 1 : w - 1;
        for (let y = rMinY; y <= rMaxY; y++) {
          const row = y * w;
          for (let x = rMinX; x <= rMaxX; x++) {
            const v = row + x;
            if (road[v] > 0 && condHop[v] === -1) {
              condHop[v] = nextHop;
              queue[tail++] = v;
            }
          }
        }

        // Yol -> çevresindeki ≤4 karo binalara ve imarlı parsellere elektrik dağıt
        const dMinY = Math.max(0, uy - ROAD_POWER_DELIVER_RADIUS);
        const dMaxY = Math.min(h - 1, uy + ROAD_POWER_DELIVER_RADIUS);
        const dMinX = Math.max(0, ux - ROAD_POWER_DELIVER_RADIUS);
        const dMaxX = Math.min(w - 1, ux + ROAD_POWER_DELIVER_RADIUS);
        for (let y = dMinY; y <= dMaxY; y++) {
          const row = y * w;
          for (let x = dMinX; x <= dMaxX; x++) {
            const v = row + x;
            powered[v] = 1;
            if (isConductor[v] === 1 && condHop[v] === -1) {
              condHop[v] = nextHop;
              queue[tail++] = v;
            }
          }
        }
      }

      if (isConductor[u] === 1) {
        // Genel iletken (santral, direk, bina, imar) -> ≤5 karo atlama
        const minY = Math.max(0, uy - POWER_JUMP_RADIUS);
        const maxY = Math.min(h - 1, uy + POWER_JUMP_RADIUS);
        const minX = Math.max(0, ux - POWER_JUMP_RADIUS);
        const maxX = Math.min(w - 1, ux + POWER_JUMP_RADIUS);

        for (let y = minY; y <= maxY; y++) {
          const row = y * w;
          const dyAbs = Math.abs(y - uy);
          for (let x = minX; x <= maxX; x++) {
            const v = row + x;
            powered[v] = 1;
            if (condHop[v] !== -1) continue;
            if (isConductor[v] === 1) {
              condHop[v] = nextHop;
              queue[tail++] = v;
            } else if (road[v] > 0 && dyAbs <= ROAD_POWER_ENTRY_RADIUS && Math.abs(x - ux) <= ROAD_POWER_ENTRY_RADIUS) {
              condHop[v] = nextHop;
              queue[tail++] = v;
            }
          }
        }
      }
    }
  }

  // 3. Tüketici binaları kademeye ayır: temel hizmetler > konut > ticaret/ofis > sanayi
  const connectedConsumers: PowerConsumer[] = [];
  let totalUseMW = 0;

  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    const def = BUILDING_CATALOG[b.defId];
    if (!def || def.powerProdMW > 0) continue;

    let useMW = getBuildingPowerUseMW(b);
    if (useMW > 0) {
      if (hasPolicies) {
        const mask = getBuildingDistrictMask(state, b, scratchDistrictMasks);
        if (mask & POL_SMART_METER) {
          useMW *= 0.85;
        }
      }
      if (hasSpecs) {
        const specDef = getBuildingSpecializationDef(state, b, scratchDistrictSpecs);
        if (specDef && specDef.powerUseMult !== 1) {
          useMW *= specDef.powerUseMult;
        }
      }
      if (weatherPowerMult !== 1) {
        useMW *= weatherPowerMult;
      }
      useMW = Number(useMW.toFixed(2));
    }
    totalUseMW += useMW;

    if (useMW <= 0) {
      b.powered = true;
      setBuildingAlert(b, 'no_power', false);
      continue;
    }

    let minHop = 0x7fffffff;
    for (let dy = 0; dy < b.h; dy++) {
      for (let dx = 0; dx < b.w; dx++) {
        const x = b.x + dx;
        const y = b.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const hVal = condHop[y * w + x];
        if (hVal >= 0 && hVal < minHop) minHop = hVal;
      }
    }

    if (minHop < 0x7fffffff && totalProdMW > 0) {
      const tier = getPowerTier(def.category, b.zone);
      const sub = def.category === 'water' || def.category === 'sewage' ? 0 : 1;
      const cx = Math.max(0, Math.min(w - 1, b.x + (b.w >> 1)));
      const cy = Math.max(0, Math.min(h - 1, b.y + (b.h >> 1)));
      const did = grid.district ? grid.district[cy * w + cx] : 0;
      const chunkCols = Math.ceil(w / POWER_FEEDER_CHUNK);
      const chunk =
        Math.floor(cy / POWER_FEEDER_CHUNK) * chunkCols + Math.floor(cx / POWER_FEEDER_CHUNK);
      connectedConsumers.push({ b, useMW, tier, sub, hop: minHop, group: did * 65536 + chunk });
    } else {
      b.powered = false;
      setBuildingAlert(b, 'no_power', true);
    }
  }

  const blackout = allocatePowerWithRotation(state, connectedConsumers, totalProdMW);
  state.powerBlackout = blackout;

  const powerProd = Number(totalProdMW.toFixed(1));
  const powerUse = Number(totalUseMW.toFixed(1));
  state.powerProdMW = powerProd;
  state.powerUseMW = powerUse;
  const prevDef = state.utilityDeficits;
  state.utilityDeficits = {
    power: powerUse > powerProd && powerUse > 0,
    water: prevDef?.water ?? (state.waterUseM3 > state.waterProdM3 && state.waterUseM3 > 0),
    sewage: prevDef?.sewage ?? (state.sewageUseM3 > state.sewageCapM3 && state.sewageUseM3 > 0),
    powerShortfallMW: powerUse > powerProd ? Number((powerUse - powerProd).toFixed(1)) : 0,
    waterShortfallM3: prevDef?.waterShortfallM3 ?? Math.max(0, state.waterUseM3 - state.waterProdM3),
    sewageShortfallM3:
      prevDef?.sewageShortfallM3 ?? Math.max(0, state.sewageUseM3 - state.sewageCapM3),
  };
}

function propagatePipeNetwork(
  w: number,
  h: number,
  pipe: Uint8Array,
  sources: ModernBuilding[],
  outCover: Uint8Array,
  outCoverHop: Int32Array,
): Int32Array {
  const len = w * h;
  outCover.fill(0);
  ensureScratch(len);

  const pipeHop = scratchHop;
  pipeHop.fill(-1, 0, len);
  outCoverHop.fill(-1, 0, len);
  if (sources.length === 0) return outCoverHop;

  const queue = scratchQueue;
  let head = 0;
  let tail = 0;

  // Her aktif tesisin kendi tabanı ve ≤4 karo çevresindeki borular başlangıç düğümü olur
  for (let si = 0; si < sources.length; si++) {
    const s = sources[si];
    const minY = Math.max(0, s.y - PIPE_COVER_RADIUS);
    const maxY = Math.min(h - 1, s.y + s.h - 1 + PIPE_COVER_RADIUS);
    const minX = Math.max(0, s.x - PIPE_COVER_RADIUS);
    const maxX = Math.min(w - 1, s.x + s.w - 1 + PIPE_COVER_RADIUS);

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        const onFootprint = x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h;
        if ((onFootprint || pipe[idx] === 1) && pipeHop[idx] === -1) {
          pipeHop[idx] = 0;
          queue[tail++] = idx;
        }
      }
    }
  }

  // 8-komşu boru hattı boyunca BFS (çapraz çizilen boru hatları da kesintisiz bağlanır)
  while (head < tail) {
    const u = queue[head++];
    const ux = u % w;
    const uy = (u - ux) / w;
    const nextHop = pipeHop[u] + 1;

    const minY = uy > 0 ? uy - 1 : 0;
    const maxY = uy + 1 < h ? uy + 1 : h - 1;
    const minX = ux > 0 ? ux - 1 : 0;
    const maxX = ux + 1 < w ? ux + 1 : w - 1;

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const v = row + x;
        if (pipe[v] === 1 && pipeHop[v] === -1) {
          pipeHop[v] = nextHop;
          queue[tail++] = v;
        }
      }
    }
  }

  // Enerjilenen her boru/tesis düğümü çevresinde ≤4 karo su/kanalizasyon kapsama alanı açar
  const coverHop = outCoverHop;

  for (let qi = 0; qi < tail; qi++) {
    const u = queue[qi];
    const ux = u % w;
    const uy = (u - ux) / w;
    const hVal = pipeHop[u];

    const minY = Math.max(0, uy - PIPE_COVER_RADIUS);
    const maxY = Math.min(h - 1, uy + PIPE_COVER_RADIUS);
    const minX = Math.max(0, ux - PIPE_COVER_RADIUS);
    const maxX = Math.min(w - 1, ux + PIPE_COVER_RADIUS);

    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      for (let x = minX; x <= maxX; x++) {
        const v = row + x;
        outCover[v] = 1;
        if (coverHop[v] === -1 || hVal < coverHop[v]) {
          coverHop[v] = hVal;
        }
      }
    }
  }

  return coverHop;
}

/**
 * Su pompaları/kuleleri ve kanalizasyon tesislerinden yeraltı boru hattı boyunca
 * (boru çevresi 4 karo kapsama!) su ve kanalizasyon dağıtır.
 */
export function recomputeWaterNetwork(state: ModernCityState): void {
  const { grid, buildings } = state;
  const { w, h, pipe, watered, sewaged } = grid;
  const budgetMult = Math.max(0.5, Math.min(1.5, state.serviceBudgets.water / 100));
  const hasPolicies = buildDistrictPolicyMasks(state, scratchDistrictMasks);
  const hasSpecs = buildDistrictSpecTable(state, scratchDistrictSpecs);
  const heatwaveWaterMult = state.activeDisaster?.kind === 'heatwave' ? 1.18 : 1;

  const waterSources: ModernBuilding[] = [];
  const sewageSources: ModernBuilding[] = [];
  let totalWaterProd = 0;
  let totalSewageCap = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const def = BUILDING_CATALOG[b.defId];
    if (!def || b.construction < 1) continue;

    if (def.waterProdM3 > 0 && b.powered) {
      waterSources.push(b);
      totalWaterProd += Math.round(def.waterProdM3 * budgetMult);
    }
    if (def.sewageCapM3 > 0 && b.powered) {
      sewageSources.push(b);
      totalSewageCap += Math.round(def.sewageCapM3 * budgetMult);
    }
  }

  ensureScratch(w * h);
  const waterCoverHop = propagatePipeNetwork(w, h, pipe, waterSources, watered, scratchWaterHop);
  const sewageCoverHop = propagatePipeNetwork(w, h, pipe, sewageSources, sewaged, scratchSewageHop);

  interface UtilityConsumer {
    b: ModernBuilding;
    amount: number;
    hop: number;
  }

  const waterConsumers: UtilityConsumer[] = [];
  const sewageConsumers: UtilityConsumer[] = [];
  let totalWaterUse = 0;
  let totalSewageUse = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    let wUse = getBuildingWaterUseM3(b);
    let sUse = getBuildingSewageUseM3(b);
    if (wUse > 0 || sUse > 0) {
      let multW = 1;
      let multS = 1;
      if (hasPolicies) {
        const mask = getBuildingDistrictMask(state, b, scratchDistrictMasks);
        if (mask & POL_WATER_SAVING) {
          multW *= 0.85;
          multS *= 0.85;
        }
      }
      if (hasSpecs) {
        const specDef = getBuildingSpecializationDef(state, b, scratchDistrictSpecs);
        if (specDef && specDef.waterUseMult !== 1) {
          multW *= specDef.waterUseMult;
          multS *= specDef.waterUseMult;
        }
      }
      multW *= heatwaveWaterMult;
      if (multW !== 1) wUse = Math.round(wUse * multW);
      if (multS !== 1) sUse = Math.round(sUse * multS);
    }
    totalWaterUse += wUse;
    totalSewageUse += sUse;

    let minWaterHop = 0x7fffffff;
    let minSewageHop = 0x7fffffff;
    for (let dy = 0; dy < b.h; dy++) {
      for (let dx = 0; dx < b.w; dx++) {
        const x = b.x + dx;
        const y = b.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const idx = y * w + x;
        if (waterCoverHop[idx] >= 0 && waterCoverHop[idx] < minWaterHop) {
          minWaterHop = waterCoverHop[idx];
        }
        if (sewageCoverHop[idx] >= 0 && sewageCoverHop[idx] < minSewageHop) {
          minSewageHop = sewageCoverHop[idx];
        }
      }
    }

    if (wUse <= 0) {
      b.watered = true;
      setBuildingAlert(b, 'no_water', false);
    } else if (minWaterHop < 0x7fffffff && totalWaterProd > 0) {
      waterConsumers.push({ b, amount: wUse, hop: minWaterHop });
    } else {
      b.watered = false;
      setBuildingAlert(b, 'no_water', true);
    }

    if (sUse <= 0) {
      b.sewaged = true;
      setBuildingAlert(b, 'no_sewage', false);
    } else if (minSewageHop < 0x7fffffff && totalSewageCap > 0) {
      sewageConsumers.push({ b, amount: sUse, hop: minSewageHop });
    } else {
      b.sewaged = false;
      setBuildingAlert(b, 'no_sewage', true);
    }
  }

  // Su kapasitesi dağıtımı (en yakın binalar öncelikli)
  waterConsumers.sort((a, b) => a.hop - b.hop || a.b.id - b.b.id);
  let remWater = totalWaterProd;
  for (let i = 0; i < waterConsumers.length; i++) {
    const c = waterConsumers[i];
    if (remWater >= c.amount) {
      remWater -= c.amount;
      c.b.watered = true;
      setBuildingAlert(c.b, 'no_water', false);
    } else {
      c.b.watered = false;
      setBuildingAlert(c.b, 'no_water', true);
    }
  }

  // Kanalizasyon kapasitesi dağıtımı
  sewageConsumers.sort((a, b) => a.hop - b.hop || a.b.id - b.b.id);
  let remSewage = totalSewageCap;
  for (let i = 0; i < sewageConsumers.length; i++) {
    const c = sewageConsumers[i];
    if (remSewage >= c.amount) {
      remSewage -= c.amount;
      c.b.sewaged = true;
      setBuildingAlert(c.b, 'no_sewage', false);
    } else {
      c.b.sewaged = false;
      setBuildingAlert(c.b, 'no_sewage', true);
    }
  }

  state.waterProdM3 = totalWaterProd;
  state.waterUseM3 = totalWaterUse;
  state.sewageCapM3 = totalSewageCap;
  state.sewageUseM3 = totalSewageUse;
  const prevDef = state.utilityDeficits;
  state.utilityDeficits = {
    power: prevDef?.power ?? (state.powerUseMW > state.powerProdMW && state.powerUseMW > 0),
    water: totalWaterUse > totalWaterProd && totalWaterUse > 0,
    sewage: totalSewageUse > totalSewageCap && totalSewageUse > 0,
    powerShortfallMW:
      prevDef?.powerShortfallMW ??
      (state.powerUseMW > state.powerProdMW
        ? Number((state.powerUseMW - state.powerProdMW).toFixed(1))
        : 0),
    waterShortfallM3: Math.max(0, totalWaterUse - totalWaterProd),
    sewageShortfallM3: Math.max(0, totalSewageUse - totalSewageCap),
  };
}

export function recomputeAllNetworks(state: ModernCityState): void {
  recomputePowerNetwork(state);
  recomputeWaterNetwork(state);
}

function stampCircleAdd(
  arr: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  peak: number,
  maxVal = 255,
): void {
  if (radius <= 0 || peak === 0) return;
  const r2 = radius * radius;
  const invR = 1 / radius;
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(h - 1, Math.ceil(cy + radius));
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(w - 1, Math.ceil(cx + radius));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const row = y * w;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy2;
      if (d2 > r2) continue;
      const falloff = 1 - Math.sqrt(d2) * invR;
      const idx = row + x;
      const next = arr[idx] + peak * falloff;
      arr[idx] = next < 0 ? 0 : next > maxVal ? maxVal : next;
    }
  }
}

function stampFloatCircleAdd(
  arr: Float32Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  peak: number,
  maxVal: number,
): void {
  if (radius <= 0 || peak <= 0) return;
  const r2 = radius * radius;
  const minY = Math.max(0, Math.floor(cy - radius));
  const maxY = Math.min(h - 1, Math.ceil(cy + radius));
  const minX = Math.max(0, Math.floor(cx - radius));
  const maxX = Math.min(w - 1, Math.ceil(cx + radius));

  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    const dy2 = dy * dy;
    const row = y * w;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy2;
      if (d2 > r2) continue;
      const falloff = 1 - Math.sqrt(d2) / radius;
      const idx = row + x;
      const next = arr[idx] + peak * falloff;
      arr[idx] = next > maxVal ? maxVal : next;
    }
  }
}

/**
 * Günlük hafif trafik istatistik güncellemesi (araç sayıları + yol akış özeti).
 */
export function recomputeTrafficStats(state: ModernCityState, rescanRoadGrid = false): void {
  const { grid, buildings, transitLines } = state;
  const { road, traffic } = grid;

  let flowPct = state.trafficStats?.flowPct ?? 100;
  let congestedTiles = state.trafficStats?.congestedTiles ?? 0;

  if (rescanRoadGrid) {
    let loadedRoads = 0;
    let loadSum = 0;
    let congested = 0;
    for (let i = 0; i < road.length; i++) {
      if (road[i] === 0) continue;
      const t = traffic[i];
      if (t > 0) {
        loadedRoads++;
        loadSum += t;
        if (t >= 150) congested++;
      }
    }
    if (loadedRoads > 0) {
      const avgLoad = loadSum / loadedRoads;
      const congestedRatio = congested / loadedRoads;
      const rawFlow = 100 - (avgLoad / 255) * 58 - congestedRatio * 34;
      flowPct = Math.max(10, Math.min(100, Math.round(rawFlow)));
    } else {
      flowPct = 100;
    }
    congestedTiles = congested;
  }

  let indCount = 0;
  let comCount = 0;
  let emergHubs = 0;
  let transitHubVehicles = 0;
  let cargoStations = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.construction < 1) continue;
    const def = BUILDING_CATALOG[b.defId];
    if (!def) continue;
    if (b.zone === 'ind') indCount++;
    else if (b.zone === 'com_low' || b.zone === 'com_high') comCount++;
    else if (def.category === 'health' || def.category === 'fire' || def.category === 'police') {
      if (b.powered && b.watered && b.sewaged) emergHubs++;
    } else if (def.category === 'transit') {
      if (b.powered && b.watered && b.sewaged) {
        // Taksi sayısı filodan gelir (taxi.ts)
        if (b.defId !== 'taxi_depot') transitHubVehicles += 3;
        if (b.defId === 'cargo_station') cargoStations++;
      }
    }
  }

  let lineVehicles = 0;
  let totalRidership = 0;
  if (transitLines) {
    for (let i = 0; i < transitLines.length; i++) {
      lineVehicles += transitLines[i].vehicleCount;
      totalRidership += transitLines[i].monthlyRidership;
    }
  }

  const transitCarReduction = Math.min(0.35, totalRidership / Math.max(200, state.pop * 1.4));
  const rawCars = Math.round((state.pop * 0.14 + comCount * 2.2) * (1 - transitCarReduction) * (1 - (state.taxi?.carCut ?? 0)));
  const truckReduction = Math.min(0.4, cargoStations * 0.18);
  const rawTrucks = Math.round((indCount * 2.5 + comCount * 0.6) * (1 - truckReduction));

  state.trafficStats = {
    flowPct,
    activeCars: Math.max(0, rawCars),
    activeTrucks: Math.max(0, rawTrucks),
    activeTransit: lineVehicles + transitHubVehicles + (state.taxi?.fleet ?? 0),
    activeEmergency: emergHubs * 2,
    congestedTiles,
  };
}

export interface ModernEducationTargets {
  primaryCap: number;
  highSchoolCap: number;
  universityCap: number;
  libraryCap: number;
  targetPrimaryPct: number;
  targetHighSchoolPct: number;
  targetUniversityPct: number;
  capEducationRate: number;
}

/**
 * Aktif okulların (İlkokul -> Lise -> Üniversite + Kütüphane/Müze) kapasitesinden
 * gerçekçi kademeli mezuniyet hedef yüzdelerini hesaplar.
 */
export function computeEducationTargets(state: ModernCityState): ModernEducationTargets {
  const { buildings, serviceBudgets, pop } = state;
  const mult = Math.max(0.5, Math.min(1.5, (serviceBudgets.education ?? 100) / 100));

  let primaryCap = 0;
  let highSchoolCap = 0;
  let universityCap = 0;
  let libraryCap = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.construction < 1 || !b.powered || !b.watered || !b.sewaged) continue;
    const def = BUILDING_CATALOG[b.defId];
    if (!def || def.category !== 'education') continue;
    const cap = Math.round((def.eduCapacity ?? 300) * mult);
    if (def.eduLevel === 'university') {
      universityCap += cap;
    } else if (def.eduLevel === 'high_school') {
      highSchoolCap += cap;
    } else if (def.eduLevel === 'library') {
      libraryCap += cap;
    } else {
      primaryCap += cap;
    }
  }

  if (pop <= 0) {
    return {
      primaryCap,
      highSchoolCap,
      universityCap,
      libraryCap,
      targetPrimaryPct: 0,
      targetHighSchoolPct: 0,
      targetUniversityPct: 0,
      capEducationRate: 0,
    };
  }

  // Gerçekçi demografik yaş kohortları (İlkokul ~%16, Lise ~%15, Üniversite ~%16 nüfus)
  const pCov = Math.min(1, (primaryCap + libraryCap * 0.35) / Math.max(1, pop * 0.16));
  const hsCov = Math.min(1, (highSchoolCap + libraryCap * 0.35) / Math.max(1, pop * 0.15));
  const effectiveHsCov = hsCov * (0.25 + 0.75 * pCov);
  const uniCov = Math.min(1, (universityCap + libraryCap * 0.25) / Math.max(1, pop * 0.16));

  let targetUniversityPct = 0;
  if (universityCap > 0) {
    const pipelineFactor = 0.2 + 0.35 * pCov + 0.45 * effectiveHsCov;
    const libBoost = Math.min(0.15, libraryCap / Math.max(1, pop * 0.5));
    targetUniversityPct = Math.min(48, Math.round(uniCov * pipelineFactor * 42 + libBoost * 40));
  } else if (libraryCap > 0) {
    targetUniversityPct = Math.min(6, Math.round((libraryCap / Math.max(1, pop * 0.4)) * 6));
  }

  const targetHighSchoolPct = Math.min(
    Math.max(0, 100 - targetUniversityPct),
    Math.round(effectiveHsCov * 36),
  );
  const targetPrimaryPct = Math.min(
    Math.max(0, 100 - targetUniversityPct - targetHighSchoolPct),
    Math.round(pCov * 45),
  );

  const weightedEduCap = primaryCap + highSchoolCap * 1.15 + universityCap * 1.3 + libraryCap * 1.1;
  const capEducationRate = Math.min(100, Math.round((weightedEduCap / Math.max(1, pop * 0.45)) * 100));

  return {
    primaryCap,
    highSchoolCap,
    universityCap,
    libraryCap,
    targetPrimaryPct,
    targetHighSchoolPct,
    targetUniversityPct,
    capEducationRate,
  };
}

/**
 * Kirlilik (0..100), gürültü (0..100), trafik, toplu taşıma, kavşaklar,
 * mahalle politikaları, kamu hizmeti kapsamaları ve arazi değerini günceller.
 */
export function recomputeCityFields(state: ModernCityState): void {
  const { grid, buildings, serviceBudgets } = state;
  const {
    w,
    h,
    terrain,
    road,
    roadElev,
    pollution,
    noise,
    traffic,
    landValue,
    healthCov,
    fireCov,
    policeCov,
    eduCov,
    district,
  } = grid;
  const len = w * h;

  ensureScratch(len);
  const hasPolicies = buildDistrictPolicyMasks(state, scratchDistrictMasks);
  const hasSpecs = buildDistrictSpecTable(state, scratchDistrictSpecs);

  pollution.fill(0);
  noise.fill(0);
  traffic.fill(0);
  healthCov.fill(0);
  fireCov.fill(0);
  policeCov.fill(0);
  eduCov.fill(0);
  scratchGarbageCov.fill(0, 0, len);
  scratchTransitRelief.fill(0, 0, len);

  // Tek geçişte temel arazi değeri (su kıyısı bonusu) + yol gürültüsü
  landValue.fill(32);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const innerY = y > 0 && y < h - 1;
    for (let x = 0; x < w; x++) {
      const idx = row + x;
      const t = terrain[idx];
      if (t === TERRAIN_WATER) {
        landValue[idx] = 0;
      } else if (
        innerY &&
        x > 0 &&
        x < w - 1 &&
        (terrain[idx - 1] === TERRAIN_WATER ||
          terrain[idx + 1] === TERRAIN_WATER ||
          terrain[idx - w] === TERRAIN_WATER ||
          terrain[idx + w] === TERRAIN_WATER)
      ) {
        landValue[idx] = 74;
      } else if (t === TERRAIN_FOREST) {
        landValue[idx] = 38;
      }
      const rc = road[idx];
      if (rc !== 0) {
        const rt = ROAD_CODE_TO_TYPE[rc];
        if (rt) {
          const elev = roadElev ? roadElev[idx] : 0;
          if (elev === 2) {
            // Tünel: yeraltında olduğu için yüzey gürültüsü 0
            noise[idx] = 0;
          } else if (isElevatedRoadCode(elev)) {
            // Viyadük: yüzey gürültüsünü %15 azaltır
            noise[idx] = clamp100(ROAD_CATALOG[rt].noise * 0.85);
          } else {
            noise[idx] = clamp100(ROAD_CATALOG[rt].noise);
          }
          if (rt === 'road_4l_tree' && elev === 0) {
            landValue[idx] = clampByte(landValue[idx] + 12);
          }
        }
      }
    }
  }

  // Binaların çevresel ve hizmet etkileri
  const parksMult = Math.max(0.5, Math.min(1.5, (serviceBudgets.parks ?? 100) / 100));
  const transitMult = Math.max(0.5, Math.min(1.5, (serviceBudgets.transit ?? 100) / 100));

  let garbageCap = 0;
  let garbageUse = 0;
  let cityCrimeReductionBoost = 0;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    const def = BUILDING_CATALOG[b.defId];
    if (!def || b.construction < 1) continue;

    const cx = b.x + (b.w - 1) * 0.5;
    const cy = b.y + (b.h - 1) * 0.5;
    const active = b.powered && b.watered && b.sewaged;
    const dMask = hasPolicies ? getBuildingDistrictMask(state, b, scratchDistrictMasks) : 0;
    const specDef = hasSpecs ? getBuildingSpecializationDef(state, b, scratchDistrictSpecs) : null;

    if (def.garbageUse > 0) {
      const gMult = dMask & POL_ZERO_WASTE ? 0.7 : 1.0;
      garbageUse += def.garbageUse * gMult;
    }

    const effPol = def.pollution * (specDef ? specDef.pollutionMult : 1);
    if (effPol > 0) {
      const pRadius = def.category === 'zone' ? (effPol < 10 ? 4 : 7) : 11;
      stampCircleAdd(pollution, w, h, cx, cy, pRadius, effPol * 1.35, 100);
    }

    const effNoise = def.noise * (specDef ? specDef.noiseMult : 1);
    if (effNoise > 0) {
      stampCircleAdd(noise, w, h, cx, cy, 6, effNoise * 1.15, 100);
    } else if (effNoise < 0) {
      const rScale = def.category === 'park' ? Math.sqrt(parksMult) : 1;
      stampCircleAdd(noise, w, h, cx, cy, (def.serviceRadius || 12) * rScale, effNoise * 1.35, 100);
    }

    if (def.landValueBonus !== 0 && (active || def.category === 'park')) {
      const mult = def.category === 'park' ? parksMult : def.category === 'transit' ? transitMult : 1;
      const lvRadius = (def.serviceRadius > 0 ? def.serviceRadius : 10) * Math.sqrt(mult);
      stampCircleAdd(landValue, w, h, cx, cy, lvRadius, def.landValueBonus * 1.4 * mult, 255);
    }

    if (specDef && specDef.landValueBonus !== 0) {
      stampCircleAdd(landValue, w, h, cx, cy, 5, specDef.landValueBonus, 255);
    }

    // Hizmet kapsamaları
    if (def.category === 'health' && active) {
      const mult = serviceBudgets.health / 100;
      const capBonus = def.healthCap && def.healthCap >= 1_200 ? 1.15 : 1;
      stampCircleAdd(healthCov, w, h, cx, cy, def.serviceRadius * Math.sqrt(mult), 190 * mult * capBonus);
    } else if (def.category === 'fire' && active) {
      const mult = serviceBudgets.fire / 100;
      stampCircleAdd(fireCov, w, h, cx, cy, def.serviceRadius * Math.sqrt(mult), 190 * mult);
    } else if (def.category === 'police' && active) {
      const mult = serviceBudgets.police / 100;
      const peak = def.crimeReductionPct ? 220 * mult : 190 * mult;
      stampCircleAdd(policeCov, w, h, cx, cy, def.serviceRadius * Math.sqrt(mult), peak);
      if (def.crimeReductionPct) {
        cityCrimeReductionBoost = Math.min(90, cityCrimeReductionBoost + Math.round(def.crimeReductionPct * mult));
      }
    } else if (def.category === 'education' && active) {
      const mult = serviceBudgets.education / 100;
      stampCircleAdd(eduCov, w, h, cx, cy, def.serviceRadius * Math.sqrt(mult), 190 * mult);
    } else if (def.category === 'garbage' && active) {
      const mult = serviceBudgets.garbage / 100;
      garbageCap += Math.round(def.garbageCap * mult);
      stampCircleAdd(scratchGarbageCov, w, h, cx, cy, def.serviceRadius * Math.sqrt(mult), 220 * mult);
    } else if (def.category === 'transit' && active && def.transitTrafficReduction) {
      const relief = Math.min(0.35, def.transitTrafficReduction * transitMult);
      stampFloatCircleAdd(scratchTransitRelief, w, h, cx, cy, def.serviceRadius * 0.65, relief, 0.35);
    }

    // Bina yoğunluğu çevredeki yollara mesafe sönümlü gerçekçi trafik yükler
    const load = b.occupants * 0.85 + b.workers * 1.15;
    if (load > 0) {
      const tRadius = 4.5;
      const tRadius2 = tRadius * tRadius;
      const invFalloffDenom = 1 / (tRadius + 0.5);
      const minY = Math.max(0, Math.floor(cy - tRadius));
      const maxY = Math.min(h - 1, Math.ceil(cy + tRadius));
      const minX = Math.max(0, Math.floor(cx - tRadius));
      const maxX = Math.min(w - 1, Math.ceil(cx + tRadius));
      for (let y = minY; y <= maxY; y++) {
        const row = y * w;
        const dy = y - cy;
        const dy2 = dy * dy;
        for (let x = minX; x <= maxX; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0) continue;
          const dx = x - cx;
          const d2 = dx * dx + dy2;
          if (d2 > tRadius2) continue;
          const falloff = 1 - Math.sqrt(d2) * invFalloffDenom;
          const rt = ROAD_CODE_TO_TYPE[rc];
          const cap = rt ? ROAD_CATALOG[rt].capacity : 120;
          const add = (load / cap) * 165 * falloff;
          const next = traffic[idx] + add;
          traffic[idx] = next > 255 ? 255 : next;
        }
      }
    }
  }

  // Dar 2 şeritli çıkmaz sokak darboğazlarında ek sıkışma yansıtması
  const code2L = ROAD_TYPE_TO_CODE.road_2l;
  const code2LOW = ROAD_TYPE_TO_CODE.road_2l_oneway;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = row + x;
      const rc = road[idx];
      if ((rc === code2L || rc === code2LOW) && traffic[idx] >= 45) {
        let deg = 0;
        if (road[idx - 1] > 0) deg++;
        if (road[idx + 1] > 0) deg++;
        if (road[idx - w] > 0) deg++;
        if (road[idx + w] > 0) deg++;
        if (deg === 1) {
          traffic[idx] = clampByte(traffic[idx] * 1.28);
        }
      }
    }
  }

  // Toplu taşıma hatları: yolcu sayısı, bilet geliri, arazi değeri ve trafik azaltma (-%35'e kadar)
  const transitLines = state.transitLines;
  // Yol ağı değiştiyse otobüs/tramvay güzergâhlarını tazele (kopan hat `broken` olur)
  refreshTransitRoutes(state);
  const lineTicketPrice: number[] = [];
  const lineFreeTransit: boolean[] = [];
  const lineBaseRidership: number[] = [];

  if (transitLines && transitLines.length > 0) {
    for (let li = 0; li < transitLines.length; li++) {
      const line = transitLines[li];
      const ticketPrice =
        line.kind === 'train'
          ? 2.8
          : line.kind === 'metro'
            ? 2.6
            : line.kind === 'ferry'
              ? 2.4
              : line.kind === 'tram'
                ? 2.0
                : 1.6;
      lineTicketPrice[li] = ticketPrice;
      lineFreeTransit[li] = false;
      lineBaseRidership[li] = 0;

      if (!line.stops || line.stops.length < 2 || line.broken) {
        line.monthlyRidership = 0;
        line.ticketRevenue = 0;
        line.capacity = 0;
        continue;
      }

      const baseRelief =
        line.kind === 'metro' ? 0.3 : line.kind === 'train' ? 0.26 : line.kind === 'tram' ? 0.22 : 0.16;
      const lvBonus =
        line.kind === 'metro' ? 22 : line.kind === 'train' ? 16 : line.kind === 'tram' ? 14 : 8;
      const reliefRadius =
        line.kind === 'metro' ? 10 : line.kind === 'train' ? 10 : line.kind === 'tram' ? 8 : 7;

      let freeTransitActive = false;
      for (let si = 0; si < line.stops.length; si++) {
        const st = line.stops[si];
        if (st.x < 0 || st.y < 0 || st.x >= w || st.y >= h) continue;
        const did = district[st.y * w + st.x];
        if (hasPolicies && did > 0 && (scratchDistrictMasks[did] & POL_FREE_TRANSIT)) {
          freeTransitActive = true;
        }
        stampCircleAdd(landValue, w, h, st.x, st.y, 9, lvBonus * transitMult, 255);
      }
      lineFreeTransit[li] = freeTransitActive;

      const reliefPeak = Math.min(
        0.35,
        (baseRelief + (freeTransitActive ? 0.06 : 0)) * transitMult,
      );

      // Durak çevresi ve duraklar arası koridor boyunca trafik rahatlatma uygula
      const routePath = line.path;
      if (routePath && routePath.length > 1) {
        for (let si = 0; si < line.stops.length; si++) {
          const st = line.stops[si];
          stampFloatCircleAdd(scratchTransitRelief, w, h, st.x, st.y, reliefRadius, reliefPeak, 0.35);
        }
        // Gerçek güzergâh boyunca örnekle (≈4 karoda bir)
        const step = Math.max(2, Math.min(6, Math.floor(routePath.length / 24) || 4));
        for (let k = step; k < routePath.length - 1; k += step) {
          const p = routePath[k];
          stampFloatCircleAdd(scratchTransitRelief, w, h, p.x, p.y, reliefRadius * 0.85, reliefPeak * 0.85, 0.35);
        }
      }
      for (let si = 0; si < line.stops.length && !(routePath && routePath.length > 1); si++) {
        const st = line.stops[si];
        stampFloatCircleAdd(scratchTransitRelief, w, h, st.x, st.y, reliefRadius, reliefPeak, 0.35);
        if (si + 1 < line.stops.length) {
          const nxt = line.stops[si + 1];
          const segDist = Math.hypot(nxt.x - st.x, nxt.y - st.y);
          const samples = Math.max(1, Math.min(12, Math.floor(segDist / 4)));
          for (let k = 1; k < samples; k++) {
            const t = k / samples;
            const mx = st.x + (nxt.x - st.x) * t;
            const my = st.y + (nxt.y - st.y) * t;
            stampFloatCircleAdd(scratchTransitRelief, w, h, mx, my, reliefRadius * 0.85, reliefPeak * 0.85, 0.35);
          }
        }
      }

      // Yürüme mesafesindeki binalardan aylık yolcu (sıklık + kapasite sınırlı)
      const dem = computeTransitDemand(state, line);
      const demand = dem.demand * transitMult * (freeTransitActive ? 1.4 : 1);
      const capacity = dem.capacity * transitMult;
      const finalRiders = Math.max(0, Math.round(Math.min(demand, capacity)));
      line.capacity = Math.round(capacity);
      line.catchment = dem.catchment;
      lineBaseRidership[li] = finalRiders;
      line.monthlyRidership = finalRiders;
      line.ticketRevenue = freeTransitActive ? 0 : Math.round(line.monthlyRidership * ticketPrice);
    }
  }

  // Çok-Modlu Aktarma Merkezleri (Multi-Modal Hub Transfers):
  // Farklı modlardan 2+ hat durağı veya ≤4 karo içindeki istasyon kesişimi
  interface ModalNode {
    x: number;
    y: number;
    mode: string;
    lineIdx: number;
  }
  const modalNodes: ModalNode[] = [];
  if (transitLines && transitLines.length > 0) {
    for (let li = 0; li < transitLines.length; li++) {
      const line = transitLines[li];
      if (!line.stops || line.stops.length < 2) continue;
      for (let si = 0; si < line.stops.length; si++) {
        modalNodes.push({
          x: line.stops[si].x,
          y: line.stops[si].y,
          mode: line.kind,
          lineIdx: li,
        });
      }
    }
  }
  for (let bi = 0; bi < buildings.length; bi++) {
    const b = buildings[bi];
    if (b.construction < 1 || !b.powered || !b.watered || !b.sewaged) continue;
    let stMode: string | null = null;
    if (b.defId === 'bus_depot') stMode = 'bus';
    else if (b.defId === 'tram_depot') stMode = 'tram';
    else if (b.defId === 'metro_entrance') stMode = 'metro';
    else if (b.defId === 'train_station') stMode = 'train';
    else if (b.defId === 'ferry_terminal') stMode = 'ferry';
    else if (b.defId === 'airport_terminal') stMode = 'air';
    if (stMode) {
      modalNodes.push({
        x: Math.round(b.x + (b.w - 1) * 0.5),
        y: Math.round(b.y + (b.h - 1) * 0.5),
        mode: stMode,
        lineIdx: -1,
      });
    }
  }

  const rawHubs: Array<{ x: number; y: number; modes: number; lineIndices: number[] }> = [];
  if (modalNodes.length >= 2) {
    const usedNode = new Uint8Array(modalNodes.length);
    const HUB_RADIUS_SQ = 16; // ≤4 karo mesafe
    for (let i = 0; i < modalNodes.length; i++) {
      if (usedNode[i]) continue;
      const seed = modalNodes[i];
      const group: number[] = [i];
      const modes = new Set<string>([seed.mode]);
      const lineSet = new Set<number>();
      if (seed.lineIdx >= 0) lineSet.add(seed.lineIdx);

      for (let j = i + 1; j < modalNodes.length; j++) {
        if (usedNode[j]) continue;
        const dx = modalNodes[j].x - seed.x;
        const dy = modalNodes[j].y - seed.y;
        if (dx * dx + dy * dy <= HUB_RADIUS_SQ) {
          group.push(j);
          modes.add(modalNodes[j].mode);
          if (modalNodes[j].lineIdx >= 0) lineSet.add(modalNodes[j].lineIdx);
        }
      }

      if (modes.size >= 2) {
        let sx = 0;
        let sy = 0;
        for (let gi = 0; gi < group.length; gi++) {
          const n = modalNodes[group[gi]];
          usedNode[group[gi]] = 1;
          sx += n.x;
          sy += n.y;
        }
        rawHubs.push({
          x: Math.max(0, Math.min(w - 1, Math.round(sx / group.length))),
          y: Math.max(0, Math.min(h - 1, Math.round(sy / group.length))),
          modes: modes.size,
          lineIndices: Array.from(lineSet),
        });
      }
    }
  }

  // Aktarma merkezine bağlı hatlara +%35 yolcu & bilet geliri bonusu uygula
  const lineHubCounts = new Int32Array(transitLines ? transitLines.length : 0);
  for (let hi = 0; hi < rawHubs.length; hi++) {
    const hLines = rawHubs[hi].lineIndices;
    for (let k = 0; k < hLines.length; k++) {
      lineHubCounts[hLines[k]]++;
    }
  }
  const lineTransferBonus = new Int32Array(transitLines ? transitLines.length : 0);
  if (transitLines && transitLines.length > 0) {
    for (let li = 0; li < transitLines.length; li++) {
      if (lineHubCounts[li] > 0) {
        const line = transitLines[li];
        const bonusRiders = Math.max(1, Math.round(lineBaseRidership[li] * 0.35));
        lineTransferBonus[li] = bonusRiders;
        line.monthlyRidership = lineBaseRidership[li] + bonusRiders;
        line.ticketRevenue = lineFreeTransit[li]
          ? 0
          : Math.round(line.monthlyRidership * lineTicketPrice[li]);
      }
    }
  }

  const hubCells: ModernTransitTransferHub[] = [];
  let totalTransferRiders = 0;
  for (let hi = 0; hi < rawHubs.length; hi++) {
    const rh = rawHubs[hi];
    let riders = 0;
    for (let k = 0; k < rh.lineIndices.length; k++) {
      const li = rh.lineIndices[k];
      riders += Math.max(1, Math.round(lineTransferBonus[li] / Math.max(1, lineHubCounts[li])));
    }
    if (riders === 0 && state.pop > 0) {
      // Yalnızca farklı mod istasyon binalarından oluşan aktarma merkezi
      riders = Math.max(10, Math.round(state.pop * 0.03 * rh.modes));
    }
    totalTransferRiders += riders;
    hubCells.push({ x: rh.x, y: rh.y, modes: rh.modes, riders });
  }
  state.transitTransfers = {
    totalRiders: totalTransferRiders,
    hubCells,
  };

  // Toplu taşıma trafik rahatlatmasını yollara uygula
  for (let i = 0; i < len; i++) {
    if (road[i] === 0) continue;
    const rel = scratchTransitRelief[i];
    if (rel > 0 && traffic[i] > 0) {
      traffic[i] = Math.round(traffic[i] * (1 - Math.min(0.35, rel)));
    }
  }

  // Çok-modlu aktarma merkezleri çevresinde ek -%12 trafik azalması
  for (let hi = 0; hi < hubCells.length; hi++) {
    const hub = hubCells[hi];
    const hRadius = 8;
    const minY = Math.max(0, hub.y - hRadius);
    const maxY = Math.min(h - 1, hub.y + hRadius);
    const minX = Math.max(0, hub.x - hRadius);
    const maxX = Math.min(w - 1, hub.x + hRadius);
    for (let y = minY; y <= maxY; y++) {
      const row = y * w;
      const dy = y - hub.y;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (road[idx] === 0 || traffic[idx] === 0) continue;
        const dist = Math.hypot(x - hub.x, dy);
        if (dist > hRadius) continue;
        const falloff = 1 - dist / (hRadius + 1);
        const extraRelief = 0.12 * (0.4 + 0.6 * falloff);
        traffic[idx] = Math.max(0, Math.round(traffic[idx] * (1 - extraRelief)));
      }
    }
  }

  // Kavşak yapılandırmalarının trafik sıkışması üzerindeki ölçülebilir etkisi
  const intersections = state.intersections;
  if (intersections) {
    const keys = Object.keys(intersections);
    for (let ki = 0; ki < keys.length; ki++) {
      const key = keys[ki];
      const cfg = intersections[key];
      const comma = key.indexOf(',');
      if (comma === -1) continue;
      const ix = Number(key.slice(0, comma));
      const iy = Number(key.slice(comma + 1));
      if (!Number.isFinite(ix) || !Number.isFinite(iy) || ix < 0 || iy < 0 || ix >= w || iy >= h) continue;
      if (road[iy * w + ix] === 0) continue;

      let centerFactor = 0.88;
      if (cfg.mode === 'roundabout') {
        centerFactor = 0.66; // Dönel kavşak: -%34 sıkışma
      } else if (cfg.mode === 'signal') {
        const delta = Math.abs((cfg.greenSec ?? 30) - 30) / 30;
        centerFactor = 0.8 + Math.min(0.14, delta * 0.14); // Optimal sinyal: -%20 sıkışma
      } else {
        centerFactor = 0.88; // Öncelikli yol: -%12
      }
      if (cfg.laneMode === 'thru_priority') {
        centerFactor *= 0.86; // Düz geçiş şerit önceliği ek akış
      } else if (cfg.laneMode === 'turn_priority') {
        centerFactor *= 0.92; // Dönüş şeridi önceliği ek akış
      }
      centerFactor = Math.max(0.52, Math.min(0.96, centerFactor));

      const r = 3;
      const minY = Math.max(0, iy - r);
      const maxY = Math.min(h - 1, iy + r);
      const minX = Math.max(0, ix - r);
      const maxX = Math.min(w - 1, ix + r);
      for (let y = minY; y <= maxY; y++) {
        const row = y * w;
        for (let x = minX; x <= maxX; x++) {
          const idx = row + x;
          if (road[idx] === 0 || traffic[idx] === 0) continue;
          const dist = Math.hypot(x - ix, y - iy);
          if (dist > r) continue;
          const weight = 1 - dist / (r + 0.5);
          const mult = 1 - (1 - centerFactor) * weight;
          traffic[idx] = Math.max(0, Math.round(traffic[idx] * mult));
        }
      }
    }
  }

  // Çözülmeyen suçların yerel arazi değeri kaybı
  applyCrimeLandValue(state);

  // Mahalle politikalarının karo bazlı etkileri + 0..100 kesin sınırlandırma + arazi değeri
  const stormTrafficMult = state.activeDisaster?.kind === 'storm' ? 1.12 : 1;
  let lvSum = 0;
  let lvCount = 0;
  for (let i = 0; i < len; i++) {
    if (stormTrafficMult !== 1 && road[i] > 0 && traffic[i] > 0) {
      traffic[i] = clampByte(traffic[i] * stormTrafficMult);
    }
    if (cityCrimeReductionBoost > 0 && terrain[i] !== TERRAIN_WATER) {
      policeCov[i] = clampByte(policeCov[i] + cityCrimeReductionBoost);
    }
    if (hasPolicies) {
      const did = district[i];
      if (did > 0) {
        const mask = scratchDistrictMasks[did];
        if (mask !== 0) {
          if (mask & POL_CLEAN_AIR) {
            pollution[i] = Math.round(pollution[i] * 0.75);
          }
          if (mask & POL_HEAVY_TRAFFIC_BAN) {
            noise[i] = Math.round(noise[i] * 0.75);
            if (road[i] > 0) {
              traffic[i] = Math.round(traffic[i] * 0.75);
            }
          }
          if ((mask & POL_GREEN_ROOFS) && terrain[i] !== TERRAIN_WATER) {
            landValue[i] = clampByte(landValue[i] + 10);
          }
          if ((mask & POL_TECH_HOMES) && terrain[i] !== TERRAIN_WATER) {
            landValue[i] = clampByte(landValue[i] + 8);
          }
          if ((mask & POL_NIGHT_ECONOMY) && terrain[i] !== TERRAIN_WATER) {
            noise[i] = clamp100(noise[i] + 8);
          }
        }
      }
    }

    // Kesin 0..100 sınırı (asla >100 taşmasın!)
    if (pollution[i] > 100) pollution[i] = 100;
    if (noise[i] > 100) noise[i] = 100;

    if (terrain[i] === TERRAIN_WATER) continue;
    const svc = healthCov[i] + fireCov[i] + policeCov[i] + eduCov[i];
    const pol = pollution[i];
    const noi = noise[i];
    if (svc !== 0 || pol !== 0 || noi !== 0) {
      landValue[i] = clampByte(landValue[i] + svc * 0.08 - pol * 0.42 - noi * 0.16);
    }
    if (grid.occ[i] >= 0) {
      lvSum += landValue[i];
      lvCount++;
    }
  }

  state.garbageCap = garbageCap;
  state.garbageUse = Math.round(garbageUse);
  state.landValueAvg = lvCount > 0 ? Math.round(lvSum / lvCount) : 32;

  // Eğitim oranı, işsizlik ve mezuniyet istatistikleri
  const eduTargets = computeEducationTargets(state);
  const pop = state.pop;
  const workforce = Math.round(pop * 0.62);
  const unemploymentPct = workforce > 0 ? Math.min(100, Math.round((state.unemployed / workforce) * 100)) : 0;
  if (pop <= 0) {
    state.educationRate = 0;
    state.educationStats = {
      uneducatedPct: 100,
      primaryPct: 0,
      highSchoolPct: 0,
      universityPct: 0,
      unemploymentPct: 0,
    };
  } else {
    const es = state.educationStats;
    const gradRate = Math.min(
      100,
      Math.round(es.primaryPct * 0.6 + es.highSchoolPct * 0.85 + es.universityPct * 1.25),
    );
    state.educationRate = Math.max(eduTargets.capEducationRate, gradRate);
    es.unemploymentPct = unemploymentPct;
    const totalPct = es.primaryPct + es.highSchoolPct + es.universityPct;
    if (totalPct > 100) {
      es.primaryPct = Math.max(0, 100 - es.universityPct - es.highSchoolPct);
    }
    es.uneducatedPct = Math.max(0, 100 - es.universityPct - es.highSchoolPct - es.primaryPct);
  }

  recomputeTrafficStats(state, true);
}

// --- Akıllı Dinamik Tıkanıklık A* Yol Bulma & Gerçek Kent Güzergâh Örneklemesi ---

export interface SmartPathNode {
  x: number;
  y: number;
}

export interface SmartCityTrip {
  kind: 'car' | 'truck' | 'bus' | 'emergency';
  originLabel: string;
  destLabel: string;
  start: SmartPathNode;
  goal: SmartPathNode;
  path: SmartPathNode[];
}

// 0:none, 1:road_2l, 2:road_2l_oneway, 3:road_4l_tree, 4:road_6l, 5:highway, 6:highway_ramp
const ROAD_BASE_STEP_COST: readonly number[] = [999, 1.0, 1.0, 0.78, 0.65, 0.45, 0.62];
const DIR_DX: readonly number[] = [1, 0, -1, 0]; // 0:E, 1:S, 2:W, 3:N
const DIR_DY: readonly number[] = [0, 1, 0, -1];
const ASTAR_MIN_STEP_COST = 0.32;
const ASTAR_CONGESTED_JUNCTION_THRESHOLD = 165;

// Yeniden kullanılabilir sıfır-tahsisatlı A* tamponları
let astarCap = 0;
let astarStamp = 0;
let astarSeen = new Uint32Array(0);
let astarClosed = new Uint32Array(0);
let astarG = new Float32Array(0);
let astarParent = new Int32Array(0);
let astarHeapNode = new Int32Array(4096);
let astarHeapF = new Float32Array(4096);

function ensureAstarScratch(len: number): void {
  if (astarCap < len) {
    astarCap = len;
    astarSeen = new Uint32Array(len);
    astarClosed = new Uint32Array(len);
    astarG = new Float32Array(len);
    astarParent = new Int32Array(len);
    astarStamp = 0;
  }
  astarStamp++;
  if (astarStamp >= 0x7ffffff0) {
    astarSeen.fill(0);
    astarClosed.fill(0);
    astarStamp = 1;
  }
}

function ensureHeapCap(needed: number): void {
  if (needed <= astarHeapNode.length) return;
  let nextLen = astarHeapNode.length;
  while (nextLen < needed) nextLen *= 2;
  const nextNode = new Int32Array(nextLen);
  nextNode.set(astarHeapNode);
  const nextF = new Float32Array(nextLen);
  nextF.set(astarHeapF);
  astarHeapNode = nextNode;
  astarHeapF = nextF;
}

/**
 * Dinamik tıkanıklık, yol hızı, kavşak ayarları ve tek yön kuralına duyarlı A* yol bulucu.
 */
export function findSmartRoadPath(
  grid: ModernGrid,
  intersections: Record<string, ModernIntersectionConfig>,
  start: SmartPathNode,
  goal: SmartPathNode,
  maxExpanded = 1800,
): SmartPathNode[] | null {
  const { w, h, road, traffic } = grid;
  const roadX = (grid as { roadX?: Uint8Array }).roadX;
  const sx = Math.round(start.x);
  const sy = Math.round(start.y);
  const gx = Math.round(goal.x);
  const gy = Math.round(goal.y);

  if (sx < 0 || sy < 0 || sx >= w || sy >= h || gx < 0 || gy < 0 || gx >= w || gy >= h) {
    return null;
  }
  const startIdx = sy * w + sx;
  const goalIdx = gy * w + gx;
  if (road[startIdx] === 0 || road[goalIdx] === 0) {
    return null;
  }
  if (startIdx === goalIdx) {
    return [{ x: sx, y: sy }];
  }

  const len = w * h;
  // Düğüm = karo + katman (0: ana yol, 1: katlı kesişimin ikinci yolu) → 2·len düğüm
  ensureAstarScratch(len * 2);
  const stamp = astarStamp;

  // Kavşak yapılandırmalarını tek seferde integer indeks haritasına al (iç döngüde sıfır string tahsisatı)
  let intersectionMap: Map<number, ModernIntersectionConfig> | null = null;
  if (intersections) {
    const keys = Object.keys(intersections);
    if (keys.length > 0) {
      intersectionMap = new Map<number, ModernIntersectionConfig>();
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        const comma = key.indexOf(',');
        if (comma === -1) continue;
        const ix = Number(key.slice(0, comma));
        const iy = Number(key.slice(comma + 1));
        if (Number.isFinite(ix) && Number.isFinite(iy) && ix >= 0 && iy >= 0 && ix < w && iy < h) {
          intersectionMap.set(iy * w + ix, intersections[key]);
        }
      }
      if (intersectionMap.size === 0) intersectionMap = null;
    }
  }

  const oneWayCode = ROAD_TYPE_TO_CODE.road_2l_oneway;
  const rampCode = ROAD_TYPE_TO_CODE.highway_ramp;
  const expandLimit = Math.max(16, Math.round(maxExpanded));

  astarSeen[startIdx] = stamp;
  astarG[startIdx] = 0;
  astarParent[startIdx] = -1;

  let heapSize = 0;
  const pushHeap = (node: number, fVal: number): void => {
    if (heapSize >= astarHeapNode.length) ensureHeapCap(heapSize + 1);
    let pos = heapSize++;
    astarHeapNode[pos] = node;
    astarHeapF[pos] = fVal;
    while (pos > 0) {
      const parent = (pos - 1) >> 1;
      const pf = astarHeapF[parent];
      if (fVal > pf || (fVal === pf && node >= astarHeapNode[parent])) break;
      astarHeapNode[pos] = astarHeapNode[parent];
      astarHeapF[pos] = pf;
      astarHeapNode[parent] = node;
      astarHeapF[parent] = fVal;
      pos = parent;
    }
  };

  const popHeap = (): number => {
    const top = astarHeapNode[0];
    heapSize--;
    if (heapSize > 0) {
      const lastNode = astarHeapNode[heapSize];
      const lastF = astarHeapF[heapSize];
      let pos = 0;
      const half = heapSize >> 1;
      while (pos < half) {
        let child = (pos << 1) + 1;
        const right = child + 1;
        if (
          right < heapSize &&
          (astarHeapF[right] < astarHeapF[child] ||
            (astarHeapF[right] === astarHeapF[child] &&
              astarHeapNode[right] < astarHeapNode[child]))
        ) {
          child = right;
        }
        const cf = astarHeapF[child];
        if (lastF < cf || (lastF === cf && lastNode <= astarHeapNode[child])) break;
        astarHeapNode[pos] = astarHeapNode[child];
        astarHeapF[pos] = cf;
        pos = child;
      }
      astarHeapNode[pos] = lastNode;
      astarHeapF[pos] = lastF;
    }
    return top;
  };

  const startH = (Math.abs(gx - sx) + Math.abs(gy - sy)) * ASTAR_MIN_STEP_COST;
  pushHeap(startIdx, startH);

  let expanded = 0;
  while (heapSize > 0) {
    const u = popHeap();
    if (astarClosed[u] === stamp) continue;
    astarClosed[u] = stamp;

    const uCell = u >= len ? u - len : u;
    const uLayer = u >= len ? 1 : 0;
    if (uCell === goalIdx) {
      const path: SmartPathNode[] = [];
      let cur = u;
      while (cur !== -1) {
        const cc = cur >= len ? cur - len : cur;
        const cx = cc % w;
        const cy = (cc - cx) / w;
        path.push({ x: cx, y: cy });
        cur = astarParent[cur];
      }
      path.reverse();
      return path;
    }

    expanded++;
    if (expanded > expandLimit) {
      return null;
    }

    const ux = uCell % w;
    const uy = (uCell - ux) / w;
    const uCode = roadCodeOnLayer(grid, uCell, uLayer);
    const uIsOneWay = uCode === oneWayCode || uCode === rampCode;
    const uForbidDir = uIsOneWay ? ((roadDirOnLayer(grid, uCell, uLayer) + 2) & 3) : -1;
    const uLevel = roadElevLevel(roadElevCodeOnLayer(grid, uCell, uLayer));
    // Katlı kesişim karosunda her katman yalnızca kendi ekseninde ilerler
    const uCross = roadX !== undefined && roadX[uCell] > 0;
    const uAxisOnly = uCross ? (uLayer === 1 ? roadXAxis(grid.roadXMeta[uCell]) : 1 - roadXAxis(grid.roadXMeta[uCell])) : -1;
    const gU = astarG[u];

    for (let d = 0; d < 4; d++) {
      if (d === uForbidDir) continue;
      const dAxis = d & 1; // 0,2 → D-B ekseni; 1,3 → K-G ekseni
      if (uAxisOnly >= 0 && dAxis !== uAxisOnly) continue;

      const nx = ux + DIR_DX[d];
      const ny = uy + DIR_DY[d];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;

      const vCell = ny * w + nx;
      const vLayer = roadLayerOnAxis(grid, vCell, dAxis);
      if (vLayer < 0) continue;
      const v = vLayer === 1 ? vCell + len : vCell;
      if (astarClosed[v] === stamp) continue;
      const vCode = roadCodeOnLayer(grid, vCell, vLayer);
      if (vCode === 0) continue;
      // Kot farkı > 1 kademe: bağlantı yok (viyadük yanından geçen zemin yolu)
      const vLevel = roadElevLevel(roadElevCodeOnLayer(grid, vCell, vLayer));
      if (vLevel !== uLevel && !roadLevelsLinked(uLevel, grid.height[uCell], vLevel, grid.height[vCell])) continue;

      // Tek yönlü karoya ters yönden giriş kesin yasak
      if ((vCode === oneWayCode || vCode === rampCode) && d === ((roadDirOnLayer(grid, vCell, vLayer) + 2) & 3)) {
        continue;
      }

      let stepCost = vCode < ROAD_BASE_STEP_COST.length ? ROAD_BASE_STEP_COST[vCode] : 1.0;
      const tVal = traffic[vCell];
      if (tVal > 0) {
        stepCost += (tVal / 255) * 2.8;
      }

      if (intersectionMap !== null) {
        const cfg = vLayer === 0 ? intersectionMap.get(vCell) : undefined;
        if (cfg) {
          if (cfg.mode === 'roundabout') stepCost -= 0.12;
          if (cfg.laneMode === 'thru_priority') stepCost -= 0.08;
        }
      }

      if (tVal >= ASTAR_CONGESTED_JUNCTION_THRESHOLD) {
        let deg = 0;
        if (nx > 0 && road[vCell - 1] > 0) deg++;
        if (nx + 1 < w && road[vCell + 1] > 0) deg++;
        if (ny > 0 && road[vCell - w] > 0) deg++;
        if (ny + 1 < h && road[vCell + w] > 0) deg++;
        if (deg >= 3) {
          stepCost += 0.35;
        }
      }

      if (stepCost < ASTAR_MIN_STEP_COST) {
        stepCost = ASTAR_MIN_STEP_COST;
      }

      const tentativeG = gU + stepCost;
      if (astarSeen[v] !== stamp || tentativeG < astarG[v]) {
        astarSeen[v] = stamp;
        astarG[v] = tentativeG;
        astarParent[v] = u;
        const hVal = (Math.abs(gx - nx) + Math.abs(gy - ny)) * ASTAR_MIN_STEP_COST;
        pushHeap(v, tentativeG + hVal);
      }
    }
  }

  return null;
}

function findNearestRoadForRect(
  grid: ModernGrid,
  x: number,
  y: number,
  bw: number,
  bh: number,
  maxRadius = 4,
): SmartPathNode | null {
  const { w, h, road } = grid;
  const cx = x + (bw - 1) * 0.5;
  const cy = y + (bh - 1) * 0.5;
  let bestZonable: SmartPathNode | null = null;
  let bestZonableDist = Infinity;
  let bestAny: SmartPathNode | null = null;
  let bestAnyDist = Infinity;

  const minY = Math.max(0, y - maxRadius);
  const maxY = Math.min(h - 1, y + bh - 1 + maxRadius);
  const minX = Math.max(0, x - maxRadius);
  const maxX = Math.min(w - 1, x + bw - 1 + maxRadius);

  for (let yy = minY; yy <= maxY; yy++) {
    const row = yy * w;
    for (let xx = minX; xx <= maxX; xx++) {
      const rc = road[row + xx];
      if (rc === 0) continue;
      const d = Math.abs(xx - cx) + Math.abs(yy - cy);
      if (d < bestAnyDist) {
        bestAnyDist = d;
        bestAny = { x: xx, y: yy };
      }
      const rt = ROAD_CODE_TO_TYPE[rc];
      if (rt && ROAD_CATALOG[rt].zonable && d < bestZonableDist) {
        bestZonableDist = d;
        bestZonable = { x: xx, y: yy };
      }
    }
  }

  return bestZonable ?? bestAny;
}

/**
 * Şehirdeki gerçek konut, ticaret, ofis, sanayi, kamu/okul binaları ve otoyol dış bağlantıları
 * arasında deterministik A* güzergâhları örnekler.
 */
export function sampleCityTrips(state: ModernCityState, count: number): SmartCityTrip[] {
  const target = Math.max(0, Math.floor(count));
  if (target === 0) return [];

  const { grid, buildings, intersections, externals, districts } = state;
  const { w, h, road, district } = grid;

  const districtNames = new Map<number, string>();
  if (districts) {
    for (let i = 0; i < districts.length; i++) {
      districtNames.set(districts[i].id, districts[i].name);
    }
  }

  interface TripAnchor {
    node: SmartPathNode;
    label: string;
  }

  const homes: TripAnchor[] = [];
  const commercial: TripAnchor[] = [];
  const industrial: TripAnchor[] = [];
  const schoolsAndServices: TripAnchor[] = [];
  const emergencies: TripAnchor[] = [];
  const externalAnchors: TripAnchor[] = [];

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b.construction < 1) continue;
    const def = BUILDING_CATALOG[b.defId];
    if (!def || b.defId === 'power_pylon') continue;

    const roadNode = findNearestRoadForRect(grid, b.x, b.y, b.w, b.h, 4);
    if (!roadNode) continue;

    const cx = Math.min(w - 1, b.x + Math.floor(b.w / 2));
    const cy = Math.min(h - 1, b.y + Math.floor(b.h / 2));
    const did = district[cy * w + cx];
    const dName = did > 0 ? districtNames.get(did) : undefined;
    const label = dName ? `${dName} · ${def.name}` : def.name;
    const anchor: TripAnchor = { node: roadNode, label };

    if (b.zone === 'res_low' || b.zone === 'res_high') {
      homes.push(anchor);
    } else if (b.zone === 'com_low' || b.zone === 'com_high' || b.zone === 'office') {
      commercial.push(anchor);
    } else if (b.zone === 'ind') {
      industrial.push(anchor);
    } else if (def.category === 'health' || def.category === 'fire' || def.category === 'police') {
      // İtfaiye ve polis yalnız gerçek olaylara çıkar (emergencies.ts); gündelik siren trafiği ambulanslarındır
      if (def.category === 'health') emergencies.push(anchor);
      schoolsAndServices.push(anchor);
    } else if (
      def.category === 'education' ||
      def.category === 'park' ||
      def.category === 'transit'
    ) {
      schoolsAndServices.push(anchor);
    }
  }

  if (externals?.highwayEntry) {
    for (let i = 0; i < externals.highwayEntry.length; i++) {
      const ep = externals.highwayEntry[i];
      const idx = ep.y * w + ep.x;
      const node =
        ep.x >= 0 && ep.y >= 0 && ep.x < w && ep.y < h && road[idx] > 0
          ? { x: ep.x, y: ep.y }
          : findNearestRoadForRect(grid, ep.x, ep.y, 1, 1, 3);
      if (node) {
        externalAnchors.push({ node, label: ep.label || 'Otoyol Girişi' });
      }
    }
  }

  const allWorkplaces = commercial.length > 0 ? commercial : industrial.length > 0 ? industrial : schoolsAndServices;
  const allDestinations = [
    ...commercial,
    ...industrial,
    ...schoolsAndServices,
    ...externalAnchors,
  ];
  const allOrigins = [...homes, ...industrial, ...commercial, ...externalAnchors];

  if (allOrigins.length === 0 || allDestinations.length === 0) {
    return [];
  }

  // Saf deterministik PRNG (Mulberry32) — şehir durumundan türetilir, state'i değiştirmez
  let rngState =
    ((state.seed ^
      Math.imul(buildings.length + 1, 2654435761) ^
      Math.imul((state.curves?.length ?? 0) + 1, 40503)) >>>
      0) || 1;
  const nextRand = (): number => {
    rngState = (rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(rngState ^ (rngState >>> 15), 1 | rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T>(arr: readonly T[]): T => arr[Math.floor(nextRand() * arr.length)];

  const trips: SmartCityTrip[] = [];
  const usedPairs = new Set<string>();
  const hasTransit = (state.transitLines?.length ?? 0) > 0;
  const maxAttempts = Math.max(target * 5, 30);

  for (let attempt = 0; attempt < maxAttempts && trips.length < target; attempt++) {
    const slot = attempt % 10;
    let srcPool: TripAnchor[] = homes;
    let dstPool: TripAnchor[] = allWorkplaces;
    let kind: SmartCityTrip['kind'] = 'car';

    if (slot <= 3) {
      // Ev -> İş / Ticaret / Ofis
      srcPool = homes.length > 0 ? homes : allOrigins;
      dstPool = commercial.length > 0 ? commercial : allDestinations;
      kind = 'car';
    } else if (slot === 4) {
      // Ev -> Okul / Hizmet / Park (toplu taşıma varsa otobüs)
      srcPool = homes.length > 0 ? homes : allOrigins;
      dstPool = schoolsAndServices.length > 0 ? schoolsAndServices : allDestinations;
      kind = hasTransit ? 'bus' : 'car';
    } else if (slot === 5 || slot === 6) {
      // Sanayi -> Ticaret veya Otoyol (Kargo kamyonu)
      srcPool = industrial.length > 0 ? industrial : externalAnchors.length > 0 ? externalAnchors : allOrigins;
      dstPool =
        slot === 5 && commercial.length > 0
          ? commercial
          : externalAnchors.length > 0
            ? externalAnchors
            : allDestinations;
      kind = 'truck';
    } else if (slot === 7) {
      // Ev -> Sanayi (Vardiya ulaşımı)
      srcPool = homes.length > 0 ? homes : allOrigins;
      dstPool = industrial.length > 0 ? industrial : allDestinations;
      kind = 'car';
    } else if (slot === 8) {
      // Şehirlerarası Otoyol <-> Ticaret / Ev
      srcPool = externalAnchors.length > 0 ? externalAnchors : allOrigins;
      dstPool = homes.length > 0 ? homes : commercial.length > 0 ? commercial : allDestinations;
      kind = 'car';
    } else {
      // Acil Durum -> Konut / Ticaret
      if (emergencies.length > 0) {
        srcPool = emergencies;
        dstPool = homes.length > 0 ? homes : commercial.length > 0 ? commercial : allDestinations;
        kind = 'emergency';
      } else {
        srcPool = homes.length > 0 ? homes : allOrigins;
        dstPool = allDestinations;
        kind = 'car';
      }
    }

    if (srcPool.length === 0 || dstPool.length === 0) continue;
    const orig = pick(srcPool);
    const dest = pick(dstPool);
    if (orig.node.x === dest.node.x && orig.node.y === dest.node.y) continue;

    const manhattan = Math.abs(orig.node.x - dest.node.x) + Math.abs(orig.node.y - dest.node.y);
    if (manhattan < 2) continue;

    const pairKey = `${orig.node.x},${orig.node.y}>${dest.node.x},${dest.node.y}`;
    if (usedPairs.has(pairKey) && attempt < maxAttempts - target) continue;

    const path = findSmartRoadPath(grid, intersections, orig.node, dest.node, 1600);
    if (!path || path.length < 2) continue;

    usedPairs.add(pairKey);
    trips.push({
      kind,
      originLabel: orig.label,
      destLabel: dest.label,
      start: { x: orig.node.x, y: orig.node.y },
      goal: { x: dest.node.x, y: dest.node.y },
      path,
    });
  }

  return trips;
}
