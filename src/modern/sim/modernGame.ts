// Kentora — Saf, deterministik modern şehir simülasyon motoru.

import { Rng } from '../../sim/rng';
import { catRef } from '../i18n/catalogText';
import { msg, ref, translate, type TMsg, type TParam, type TParams } from '../i18n/i18n';
import {
  BUILDING_CATALOG,
  BULLDOZE_COST_PER_ITEM,
  LOAN_CATALOG,
  MAP_CATALOG,
  MODERN_MILESTONES,
  PIPE_COST_PER_CELL,
  PIPE_UPKEEP_PER_CELL,
  POLICY_CATALOG,
  POWER_LINE_COST_PER_CELL,
  POWER_LINE_UPKEEP_PER_CELL,
  ROAD_CATALOG,
  SPECIALIZATION_CATALOG,
  TERRAFORM_COST_BY_MODE,
  ZONE_CATALOG,
  getZonedBuildingDef,
  type ModernActiveSpecialization,
  type ModernBuildingDef,
} from './catalog';
import {
  BUILD_LEVEL_COST_PER_UNIT,
  BUILD_MAX_RELIEF,
  GROW_MAX_RELIEF,
  ROAD_GRADE_COST_PER_UNIT,
  ROAD_MAX_GRADE_CUT,
  TERRAFORM_COST_PER_UNIT,
  brushRadiusForSize,
  brushUnitsForStrength,
  computeWaterLevel,
  planFootprintLevel,
  planRoadGrade,
  planTerraformBrush,
  resolveTerrainForHeight,
  type TerraformBrushMode,
} from './terrain';
import {
  createEmptyModernGrid,
  generateModernMap,
  hydrateCustomModernMap,
  MODERN_GRID_SIZE,
} from './mapGen';
import {
  POL_GREEN_ROOFS,
  POL_NIGHT_ECONOMY,
  POL_SMALL_BUSINESS,
  POL_TECH_HOMES,
  buildDistrictPolicyMasks,
  buildDistrictSpecTable,
  computeEducationTargets,
  getBuildingAreaFactor,
  getBuildingDistrictMask,
  getBuildingSpecializationDef,
  getGarbageCoverageAt,
  recomputeAllNetworks,
  recomputeCityFields,
  POWER_ROTATION_DAYS,
  recomputePowerNetwork,
  recomputeTrafficStats,
  recomputeWaterNetwork,
} from './networks';
import {
  clearStaleIncidentAlerts,
  emergencyHappinessPenalty,
  forceIncident,
  hydrateEmergencyState,
  rollEmergencyMonth,
  ruinCellSet,
  stepEmergencies,
  type EmergencyHost,
  type IncidentKind,
} from './emergencies';
import { closeTaxiMonth, hydrateTaxi, recomputeTaxi, stepTaxi } from './taxi';
import { dirtyWaterPenalty, sickShare, stepWaterQuality, WATER_DIRTY } from './waterQuality';
import {
  computeTransitRoute,
  defaultVehicleCount,
  isRailTrackCell,
  refreshTransitRoutes,
  snapTransitStop,
  transitLineCost,
  TRANSIT_MAX_VEHICLES,
  TRANSIT_UPKEEP_PER_VEHICLE,
  type TransitRouteResult,
  type TransitStopCheck,
} from './transitRoutes';
import {
  AXIS_EW,
  AXIS_NS,
  POWER_MAX_WATER_SPAN,
  longestWaterSpan,
  packRoadXMeta,
  planRoadElevation,
  roadCellUpkeep,
  roadElevCode,
  roadElevLevel,
  type RoadPlan,
  type RoadPlanCell,
  type RoadPlanOptions,
} from './roadElevation';
import { fellForestAt, fellForestInRect, roadHidesTrees, timberSupply } from './forestClear';
import {
  applyRedo,
  captureRedo,
  checkRedo,
  detachBuildings,
  isSpentUndo,
  type ModernRedoEntry,
  type ModernUndoCellDiff,
  type ModernUndoEntry,
  undoBlocker,
} from './undoRedo';
import { readGoals, stepGoals, type ModernGoal } from './goals';
import { readTutorial } from '../tutorial/tutorial';
import {
  ROAD_CODE_TO_TYPE,
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_GRASS,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  ZONE_CODE_TO_TYPE,
  ZONE_TYPE_TO_CODE,
  type ModernActionResult,
  type ModernAlertKind,
  type ModernBuilding,
  type ModernCityState,
  type ModernCurvePoint,
  type ModernCustomMapData,
  type ModernDetailedTaxZoneKey,
  type ModernDisasterKind,
  type ModernDisasterState,
  type ModernDistrict,
  type ModernDistrictSpecialization,
  type ModernExternalConnections,
  type ModernGrid,
  type ModernIntersectionConfig,
  type ModernLoan,
  type ModernLoanId,
  type ModernMapId,
  type ModernMood,
  type ModernOptions,
  type ModernPolicyId,
  type ModernRoadCurve,
  type ModernRoadBuildOptions,
  type ModernRoadElevation,
  type ModernRoadType,
  type ModernSeason,
  type ModernServiceBudgetKey,
  type ModernTaxZoneKey,
  type ModernTerraformMode,
  type ModernTransitKind,
  type ModernTransitLine,
  type ModernWeatherCondition,
  type ModernWeatherState,
  type ModernZoneGrowth,
  type ModernZoneType,
} from './types';

export const MODERN_SAVE_KEY = 'kentora_v1';
export const MODERN_CUSTOM_MAPS_KEY = 'kentora_custom_maps_v1';
export const DEFAULT_START_MONEY = 70_000;
const DAYS_PER_MONTH = 30;
const ROAD_ZONE_MAX_DIST = 4;
const MAX_UNDO_HISTORY = 10;

// --- Saf Base64 kodlayıcı/çözücü (Node + tarayıcı uyumlu) ---
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LUT = new Uint8Array(128);
for (let i = 0; i < B64_CHARS.length; i++) {
  B64_LUT[B64_CHARS.charCodeAt(i)] = i;
}

function uint8ToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  const parts: string[] = [];
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const tri = (b0 << 16) | (b1 << 8) | b2;
    parts.push(
      B64_CHARS[(tri >>> 18) & 63] +
        B64_CHARS[(tri >>> 12) & 63] +
        (i + 1 < len ? B64_CHARS[(tri >>> 6) & 63] : '=') +
        (i + 2 < len ? B64_CHARS[tri & 63] : '='),
    );
  }
  return parts.join('');
}

function base64ToUint8(b64: string, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  let oi = 0;
  for (let i = 0; i < b64.length && oi < expectedLen; i += 4) {
    const c0 = B64_LUT[b64.charCodeAt(i)];
    const c1 = B64_LUT[b64.charCodeAt(i + 1)];
    const eq2 = b64.charCodeAt(i + 2) === 61;
    const eq3 = b64.charCodeAt(i + 3) === 61;
    const c2 = eq2 ? 0 : B64_LUT[b64.charCodeAt(i + 2)];
    const c3 = eq3 ? 0 : B64_LUT[b64.charCodeAt(i + 3)];
    const tri = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[oi++] = (tri >>> 16) & 0xff;
    if (!eq2 && oi < expectedLen) out[oi++] = (tri >>> 8) & 0xff;
    if (!eq3 && oi < expectedLen) out[oi++] = tri & 0xff;
  }
  return out;
}

function int32ToBase64(arr: Int32Array): string {
  const bytes = new Uint8Array(arr.length * 4);
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    const o = i * 4;
    bytes[o] = v & 0xff;
    bytes[o + 1] = (v >>> 8) & 0xff;
    bytes[o + 2] = (v >>> 16) & 0xff;
    bytes[o + 3] = (v >>> 24) & 0xff;
  }
  return uint8ToBase64(bytes);
}

function base64ToInt32(b64: string, expectedLen: number): Int32Array {
  const bytes = base64ToUint8(b64, expectedLen * 4);
  const arr = new Int32Array(expectedLen);
  for (let i = 0; i < expectedLen; i++) {
    const o = i * 4;
    arr[i] = bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
  }
  return arr;
}

const MONTH_LABELS_TR = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
] as const;

const TRANSIT_LINE_COLORS = [
  '#3ec49a',
  '#4e8df5',
  '#f0b44c',
  '#e86a4a',
  '#a855f7',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
] as const;

// Varsayılan hat adı Türkçe saklanır ("Otobüs Hattı 3"); arayüz simText.transitLineName() ile çevirir.
const TRANSIT_KIND_LABELS: Record<ModernTransitKind, string> = {
  bus: translate('tr', 'sim.transit.kindLine.bus'),
  tram: translate('tr', 'sim.transit.kindLine.tram'),
  metro: translate('tr', 'sim.transit.kindLine.metro'),
  train: translate('tr', 'sim.transit.kindLine.train'),
  ferry: translate('tr', 'sim.transit.kindLine.ferry'),
};

/** Başarısız eylem sonucu: Türkçe `reason` (eski kayıtlar/testler) + çevrilebilir `reasonMsg`. */
function fail(key: string, params?: TParams, cost = 0): ModernActionResult {
  return { ok: false, cost, reason: translate('tr', key, params), reasonMsg: msg(key, params) };
}

/** Alt modülden gelen (Türkçe gerekçe + mesaj) sonucu eylem sonucuna çevirir. */
function failFrom(reason: string | undefined, reasonMsg: TMsg | undefined, cost = 0): ModernActionResult {
  return reasonMsg ? { ok: false, cost, reason, reasonMsg } : { ok: false, cost, reason };
}

const DISTRICT_DEFAULT_NAMES = [
  'Yalı Mahallesi',
  'Çamlıca',
  'Körfez Yaka',
  'Cumhuriyet',
  'Yeşiltepe',
  'Liman Semti',
  'Bahçelievler',
  'Hisarüstü',
  'Yenikent',
  'Atatürk Bulvarı',
] as const;

const DISTRICT_COLORS = [
  '#3ec49a',
  '#4e8df5',
  '#f0b44c',
  '#e86a4a',
  '#a855f7',
  '#06b6d4',
  '#f43f5e',
  '#84cc16',
] as const;

const POWER_WIRE_SPAN_COST = 10;
const ROUNDABOUT_UPGRADE_COST = 250;
const scratchDailyDistrictMasks = new Uint16Array(256);
const scratchDailyDistrictSpecs: Array<ModernDistrictSpecialization> = new Array(256).fill('none');

const DISASTER_META: Record<
  ModernDisasterKind,
  { name: string; durationDays: number; radius: number; severity: number }
> = {
  // Ad (Türkçe, durumda saklanır) ve duyuru metni sözlükte: sim.disaster.<tür>.name / .announce
  heatwave: {
    name: translate('tr', 'sim.disaster.heatwave.name'),
    durationDays: 12,
    radius: 26,
    severity: 2,
  },
  storm: {
    name: translate('tr', 'sim.disaster.storm.name'),
    durationDays: 8,
    radius: 24,
    severity: 2,
  },
  quake: {
    name: translate('tr', 'sim.disaster.quake.name'),
    durationDays: 10,
    radius: 20,
    severity: 3,
  },
};

export function seasonFromMonth(m: number): ModernSeason {
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  if (m >= 9 && m <= 11) return 'autumn';
  return 'winter';
}

function computeWeatherBonuses(
  condition: ModernWeatherCondition,
  activeDisaster: ModernDisasterState | null,
): { windBonusPct: number; heatingLoadPct: number } {
  let windBonusPct = 0;
  let heatingLoadPct = 0;
  if (condition === 'rain') {
    windBonusPct = 25;
  } else if (condition === 'snow') {
    windBonusPct = 5;
    heatingLoadPct = 15;
  } else if (condition === 'cloudy') {
    windBonusPct = 5;
  } else if (condition === 'fog') {
    windBonusPct = -5;
  }
  if (activeDisaster?.kind === 'storm') {
    windBonusPct = Math.max(25, windBonusPct);
  }
  return { windBonusPct, heatingLoadPct };
}

export type ModernCustomMapInput =
  | ModernCustomMapData
  | {
      id?: string;
      name: string;
      createdAt?: number;
      grid: ModernGrid;
      externals?: ModernExternalConnections;
      curves?: ModernRoadCurve[];
    };

export function loadCustomMaps(): ModernCustomMapData[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(MODERN_CUSTOM_MAPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is ModernCustomMapData =>
        Boolean(m) &&
        typeof m.id === 'string' &&
        typeof m.name === 'string' &&
        typeof m.terrain === 'string' &&
        typeof m.height === 'string',
    );
  } catch {
    return [];
  }
}

export function saveCustomMap(input: ModernCustomMapInput): ModernCustomMapData {
  let record: ModernCustomMapData;
  if ('grid' in input) {
    const g = input.grid;
    const cleanName = input.name.trim() || translate('tr', 'sim.customMap.defaultName');
    record = {
      id: input.id && input.id.trim() ? input.id.trim() : `custom_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: cleanName.slice(0, 40),
      createdAt: input.createdAt ?? Date.now(),
      w: g.w,
      h: g.h,
      terrain: uint8ToBase64(g.terrain),
      height: uint8ToBase64(g.height),
      wind: uint8ToBase64(g.wind),
      oil: uint8ToBase64(g.oil),
      ore: uint8ToBase64(g.ore),
      fertile: uint8ToBase64(g.fertile),
      road: uint8ToBase64(g.road),
      roadDir: uint8ToBase64(g.roadDir),
      roadElev: uint8ToBase64(g.roadElev),
      roadX: uint8ToBase64(g.roadX),
      roadXMeta: uint8ToBase64(g.roadXMeta),
      externals: input.externals,
      curves: input.curves,
    };
  } else {
    record = {
      ...input,
      id: input.id && input.id.trim() ? input.id.trim() : `custom_${Date.now()}`,
      name: (input.name || translate('tr', 'sim.customMap.defaultName')).trim().slice(0, 40),
      createdAt: input.createdAt ?? Date.now(),
      w: input.w || MODERN_GRID_SIZE,
      h: input.h || MODERN_GRID_SIZE,
    };
  }

  try {
    if (typeof localStorage !== 'undefined') {
      const list = loadCustomMaps();
      const idx = list.findIndex((m) => m.id === record.id);
      if (idx >= 0) {
        list[idx] = record;
      } else {
        list.unshift(record);
      }
      if (list.length > 16) list.length = 16;
      localStorage.setItem(MODERN_CUSTOM_MAPS_KEY, JSON.stringify(list));
    }
  } catch {
    // localStorage dolu veya kapalıysa sessizce kaydı yine döndür
  }

  return record;
}

export function deleteCustomMap(id: string): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    const list = loadCustomMaps();
    const next = list.filter((m) => m.id !== id);
    if (next.length === list.length) return false;
    localStorage.setItem(MODERN_CUSTOM_MAPS_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

const CITIZEN_AUTHORS: readonly { author: string; handle: string }[] = [
  { author: 'Deniz K.', handle: '@deniz_kent' },
  { author: 'Selin A.', handle: '@selin_mimar' },
  { author: 'Kerem T.', handle: '@kerem_yaka' },
  { author: 'Ece Y.', handle: '@ece_mahalle' },
  { author: 'Mert B.', handle: '@mert_esnaf' },
  { author: 'Zeynep S.', handle: '@zeynep_okul' },
  { author: 'Caner D.', handle: '@caner_ulasim' },
  { author: 'Defne O.', handle: '@defne_yesil' },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hasRoadWithin(
  grid: ModernGrid,
  x: number,
  y: number,
  radius: number,
  zonableOnly: boolean,
): boolean {
  const { w, h, road } = grid;
  const minY = Math.max(0, y - radius);
  const maxY = Math.min(h - 1, y + radius);
  const minX = Math.max(0, x - radius);
  const maxX = Math.min(w - 1, x + radius);

  for (let yy = minY; yy <= maxY; yy++) {
    const row = yy * w;
    for (let xx = minX; xx <= maxX; xx++) {
      const rc = road[row + xx];
      if (rc === 0) continue;
      if (!zonableOnly) return true;
      const rt = ROAD_CODE_TO_TYPE[rc];
      if (rt && ROAD_CATALOG[rt].zonable) return true;
    }
  }
  return false;
}

function hasAnyHighwayAdjacent(grid: ModernGrid, x: number, y: number, radius: number): boolean {
  const { w, h, road } = grid;
  const minY = Math.max(0, y - radius);
  const maxY = Math.min(h - 1, y + radius);
  const minX = Math.max(0, x - radius);
  const maxX = Math.min(w - 1, x + radius);
  for (let yy = minY; yy <= maxY; yy++) {
    const row = yy * w;
    for (let xx = minX; xx <= maxX; xx++) {
      const rc = road[row + xx];
      if (rc === ROAD_TYPE_TO_CODE.highway || rc === ROAD_TYPE_TO_CODE.highway_ramp) {
        return true;
      }
    }
  }
  return false;
}

function setAlert(b: ModernBuilding, kind: ModernAlertKind, active: boolean): void {
  if (!active && b.alerts.length === 0) return;
  const idx = b.alerts.indexOf(kind);
  if (active && idx === -1) {
    b.alerts.push(kind);
  } else if (!active && idx !== -1) {
    b.alerts.splice(idx, 1);
  }
}

export class ModernGame {
  readonly state: ModernCityState;
  private rng: Rng;
  private zonedCells: number[] = [];
  private networksDirty = false;
  private fieldsDirty = false;
  private undoStack: ModernUndoEntry[] = [];
  private redoStack: ModernRedoEntry[] = [];
  private readonly strokeUndoCells = new Map<number, Set<number>>();

  private constructor(state: ModernCityState) {
    this.state = state;
    this.rng = new Rng(state.rngState);
    this.rebuildZonedCellCache();
  }

  static create(
    mapId: ModernMapId | string = 'marmar_koyu',
    seed = 202601,
    options: ModernOptions = {},
  ): ModernGame {
    const resolvedOptions = {
      startMoney: options.startMoney ?? DEFAULT_START_MONEY,
      unlimitedMoney: options.unlimitedMoney ?? false,
      unlockAll: options.unlockAll ?? false,
      unlockAllTiles: options.unlockAllTiles ?? Boolean(options.unlockAll),
      disasters: options.disasters ?? false,
    };

    let customMap: ModernCustomMapData | undefined = options.customMap;
    if (!customMap && options.customMapId) {
      customMap = loadCustomMaps().find((m) => m.id === options.customMapId);
    }
    if (!customMap && !(mapId in MAP_CATALOG)) {
      customMap = loadCustomMaps().find((m) => m.id === mapId);
    }

    const safeMapId: ModernMapId = mapId in MAP_CATALOG ? (mapId as ModernMapId) : 'marmar_koyu';
    let generated;
    if (customMap) {
      const len = (customMap.w || MODERN_GRID_SIZE) * (customMap.h || MODERN_GRID_SIZE);
      generated = hydrateCustomModernMap(
        {
          w: customMap.w || MODERN_GRID_SIZE,
          h: customMap.h || MODERN_GRID_SIZE,
          terrain: base64ToUint8(customMap.terrain, len),
          height: base64ToUint8(customMap.height, len),
          wind: customMap.wind ? base64ToUint8(customMap.wind, len) : undefined,
          oil: customMap.oil ? base64ToUint8(customMap.oil, len) : undefined,
          ore: customMap.ore ? base64ToUint8(customMap.ore, len) : undefined,
          fertile: customMap.fertile ? base64ToUint8(customMap.fertile, len) : undefined,
          road: customMap.road ? base64ToUint8(customMap.road, len) : undefined,
          roadDir: customMap.roadDir ? base64ToUint8(customMap.roadDir, len) : undefined,
          roadElev: customMap.roadElev ? base64ToUint8(customMap.roadElev, len) : undefined,
          roadX: customMap.roadX ? base64ToUint8(customMap.roadX, len) : undefined,
          roadXMeta: customMap.roadXMeta ? base64ToUint8(customMap.roadXMeta, len) : undefined,
          externals: customMap.externals,
          curves: customMap.curves,
        },
        resolvedOptions.unlockAllTiles,
      );
    } else {
      generated = generateModernMap(safeMapId, seed, resolvedOptions.unlockAllTiles);
    }

    const unlockedTiles = Array.from(generated.grid.unlockedTiles, (v) => v === 1);
    const rng = new Rng(seed ^ 0x5f3759df);
    const initialCityName = customMap ? customMap.name : MAP_CATALOG[safeMapId].name;
    const initialDate = { y: 2026, m: 1, d: 1 };

    const state: ModernCityState = {
      mode: 'modern',
      version: 1,
      mapId: safeMapId,
      ...(customMap ? { customMapId: customMap.id } : {}),
      cityName: initialCityName,
      seed,
      rngState: rng.state,
      options: resolvedOptions,
      date: initialDate,
      tick: 0,
      speed: 1,
      paused: false,
      money: resolvedOptions.startMoney,
      netMonthly: 0,
      lastMonthlyIncome: 0,
      lastMonthlyExpense: 0,
      pop: 0,
      jobs: 0,
      employed: 0,
      unemployed: 0,
      happiness: 72,
      landValueAvg: 34,
      educationRate: 0,
      educationStats: {
        uneducatedPct: 100,
        primaryPct: 0,
        highSchoolPct: 0,
        universityPct: 0,
        unemploymentPct: 0,
      },
      demand: { res: 78, com: 44, ind: 54, office: 10 },
      powerProdMW: 0,
      powerUseMW: 0,
      waterProdM3: 0,
      waterUseM3: 0,
      sewageCapM3: 0,
      sewageUseM3: 0,
      garbageCap: 0,
      garbageUse: 0,
      taxRates: { res: 9, com: 9, ind: 9, office: 9 },
      zoneTaxes: {
        res_low: 9,
        res_high: 9,
        com_low: 9,
        com_high: 9,
        ind: 9,
        office: 9,
      },
      serviceBudgets: {
        power: 100,
        water: 100,
        health: 100,
        fire: 100,
        police: 100,
        education: 100,
        garbage: 100,
        parks: 100,
        transit: 100,
      },
      loans: [],
      financeHistory: [],
      transitLines: [],
      nextTransitLineId: 1,
      transitTransfers: { totalRiders: 0, hubCells: [] },
      intersections: {},
      trafficStats: {
        flowPct: 100,
        activeCars: 0,
        activeTrucks: 0,
        activeTransit: 0,
        activeEmergency: 0,
        congestedTiles: 0,
      },
      districts: [],
      nextDistrictId: 1,
      grid: generated.grid,
      externals: generated.externals,
      buildings: [],
      nextBuildingId: 1,
      curves: generated.curves,
      nextCurveId: generated.nextCurveId,
      unlockedTiles,
      tilePurchaseCredits: 0,
      milestoneIdx: resolvedOptions.unlockAll ? MODERN_MILESTONES.length - 1 : -1,
      citizenFeed: [],
      nextFeedId: 1,
      history: [],
      lastAlertFeedDay: {},
      weather: {
        season: seasonFromMonth(initialDate.m),
        condition: 'sunny',
        locked: false,
        windBonusPct: 0,
        heatingLoadPct: 0,
      },
      activeDisaster: null,
      utilityDeficits: {
        power: false,
        water: false,
        sewage: false,
        powerShortfallMW: 0,
        waterShortfallM3: 0,
        sewageShortfallM3: 0,
      },
    };

    const game = new ModernGame(state);
    recomputeAllNetworks(state);
    recomputeCityFields(state);
    game.pushCitizenPost('sim.news.cityFounded', { city: initialCityName }, 'happy');
    state.rngState = game.rng.state;
    return game;
  }

  static saveCustomMap = saveCustomMap;
  static loadCustomMaps = loadCustomMaps;
  static deleteCustomMap = deleteCustomMap;

  exportCustomMap(name?: string, id?: string): ModernCustomMapData {
    const g = this.state.grid;
    return {
      id: id && id.trim() ? id.trim() : `custom_${Date.now()}_${this.state.seed}`,
      name: (name && name.trim()) || this.state.cityName,
      createdAt: Date.now(),
      w: g.w,
      h: g.h,
      terrain: uint8ToBase64(g.terrain),
      height: uint8ToBase64(g.height),
      wind: uint8ToBase64(g.wind),
      oil: uint8ToBase64(g.oil),
      ore: uint8ToBase64(g.ore),
      fertile: uint8ToBase64(g.fertile),
      road: uint8ToBase64(g.road),
      roadDir: uint8ToBase64(g.roadDir),
      roadElev: uint8ToBase64(g.roadElev),
      roadX: uint8ToBase64(g.roadX),
      roadXMeta: uint8ToBase64(g.roadXMeta),
      externals: {
        highwayEntry: this.state.externals.highwayEntry.map((p) => ({ ...p })),
        railEntry: this.state.externals.railEntry.map((p) => ({ ...p })),
        seaLane: this.state.externals.seaLane.map((p) => ({ ...p })),
        starterAnchor: { ...this.state.externals.starterAnchor },
      },
      curves: this.state.curves.map((c) => ({
        ...c,
        points: c.points.map((p) => ({ x: p.x, y: p.y })),
        cells: [...c.cells],
      })),
    };
  }

  private pushUndoEntry(entry: ModernUndoEntry): void {
    this.redoStack.length = 0;
    this.undoStack.push(entry);
    if (this.undoStack.length > MAX_UNDO_HISTORY) {
      this.undoStack.shift();
    }
  }

  canUndo(): boolean {
    return this.undoStack.some((e) => !isSpentUndo(this.state, e));
  }

  getUndoDepth(): number {
    return this.undoStack.length;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Son geri alınan işlemi yineler (bkz. undoRedo.ts). Şehir arada değiştiyse gerekçeyle reddeder. */
  redoLastAction(): ModernActionResult {
    const redo = this.redoStack[this.redoStack.length - 1];
    if (!redo) return fail('sim.err.redoEmpty');
    const conflict = checkRedo(this.state, redo);
    if (conflict === 'money') {
      return fail('sim.err.noMoney.have', { cost: redo.spend, money: this.state.money }, redo.spend);
    }
    if (conflict) {
      // Sonraki yinelemeler de bu işlemin üstüne kurulu: hepsi geçersiz
      this.redoStack.length = 0;
      return fail(conflict === 'building' ? 'sim.err.redoBuilding' : 'sim.err.redoChanged');
    }
    this.redoStack.pop();
    this.undoStack.push(applyRedo(this.state, redo, (id) => this.removeBuildingById(id)));
    this.strokeUndoCells.clear();
    this.refreshAfterHistoryStep(redo.undo.kind === 'building');
    if (redo.taxi) recomputeTaxi(this.state);
    return { ok: true, cost: redo.spend, count: redo.after.length };
  }

  private refreshAfterHistoryStep(services = false): void {
    clearStaleIncidentAlerts(this.state);
    this.rebuildZonedCellCache();
    recomputeAllNetworks(this.state);
    // Alanlar (eğitim oranı vb.) nüfusu okur: önce nüfus güncellenmeli ki sonuç yalnız şehrin hâline bağlı olsun
    this.recomputeAggregateStats();
    recomputeCityFields(this.state);
    // Çöp tesisi ya da kamyon garajı kurulup kaldırılmış olabilir
    if (services) this.refreshGarbageAlerts();
    this.state.rngState = this.rng.state;
  }

  /** Yarıda bırakılan arazi fırçası darbesini geri alır; vazgeçilmiş işlem yinelemeye girmez. */
  cancelLastStroke(strokeId: number): boolean {
    const last = this.undoStack[this.undoStack.length - 1];
    if (last === undefined || last.kind !== 'terraform' || last.strokeId !== strokeId) return false;
    this.undoLastAction();
    this.redoStack.pop();
    return true;
  }

  undoLastAction(): ModernActionResult {
    // Yıkılmış ya da yanmış yapının kaydı atlanır (parası iade edilmez); sıradaki işlem geri alınır
    while (this.undoStack.length > 0 && isSpentUndo(this.state, this.undoStack[this.undoStack.length - 1])) {
      this.undoStack.pop();
    }
    const entry = this.undoStack[this.undoStack.length - 1];
    if (!entry) {
      return fail('sim.err.undoEmpty');
    }
    const blocker = undoBlocker(this.state, entry);
    if (blocker) return fail(blocker.key, blocker.params);
    this.undoStack.pop();

    const finishRedo = captureRedo(this.state, entry);
    const { grid } = this.state;
    // Önce kurulan yapılar kalkar: tabanlarındaki zemin aşağıda eski hâline döner
    if (entry.createdBuildingIds && entry.createdBuildingIds.length > 0) {
      for (let i = 0; i < entry.createdBuildingIds.length; i++) {
        this.removeBuildingById(entry.createdBuildingIds[i]);
      }
    }

    for (let i = 0; i < entry.cells.length; i++) {
      const c = entry.cells[i];
      if (c.road !== undefined) grid.road[c.idx] = c.road;
      if (c.roadDir !== undefined) grid.roadDir[c.idx] = c.roadDir;
      if (c.roadElev !== undefined) grid.roadElev[c.idx] = c.roadElev;
      if (c.roadX !== undefined) grid.roadX[c.idx] = c.roadX;
      if (c.roadXMeta !== undefined) grid.roadXMeta[c.idx] = c.roadXMeta;
      if (c.zone !== undefined) grid.zone[c.idx] = c.zone;
      if (c.pipe !== undefined) grid.pipe[c.idx] = c.pipe;
      if (c.powerLine !== undefined) grid.powerLine[c.idx] = c.powerLine;
      // Bu arada üstüne bina yapıldıysa zemini binanın altından çekme
      if (grid.occ[c.idx] >= 0) continue;
      if (c.terrain !== undefined) grid.terrain[c.idx] = c.terrain;
      if (c.height !== undefined) grid.height[c.idx] = c.height;
    }

    if (entry.createdCurveId !== undefined) {
      const cIdx = this.state.curves.findIndex((c) => c.id === entry.createdCurveId);
      if (cIdx >= 0) this.state.curves.splice(cIdx, 1);
    }

    if (entry.removedBuildings && entry.removedBuildings.length > 0) {
      for (let i = 0; i < entry.removedBuildings.length; i++) {
        const b = entry.removedBuildings[i];
        let canRestore = true;
        for (let dy = 0; dy < b.h && canRestore; dy++) {
          for (let dx = 0; dx < b.w; dx++) {
            const ci = (b.y + dy) * grid.w + (b.x + dx);
            if (grid.occ[ci] >= 0 || grid.road[ci] > 0) {
              canRestore = false;
              break;
            }
          }
        }
        if (canRestore) {
          for (let dy = 0; dy < b.h; dy++) {
            for (let dx = 0; dx < b.w; dx++) {
              grid.occ[(b.y + dy) * grid.w + (b.x + dx)] = b.id;
            }
          }
          const at = entry.removedAt?.[i] ?? this.state.buildings.length;
          this.state.buildings.splice(Math.min(at, this.state.buildings.length), 0, b);
        }
      }
    }

    if (entry.cost > 0 && !this.state.options.unlimitedMoney) {
      this.state.money = Math.round(this.state.money + entry.cost);
    }

    if (entry.kind === 'zone') {
      for (let i = 0; i < this.state.buildings.length; i++) {
        const b = this.state.buildings[i];
        if (!b.redevelopTargetZone) continue;
        const targetCode = ZONE_TYPE_TO_CODE[b.redevelopTargetZone];
        let matched = 0;
        for (let dy = 0; dy < b.h; dy++) {
          const row = (b.y + dy) * grid.w;
          for (let dx = 0; dx < b.w; dx++) {
            if (grid.zone[row + b.x + dx] === targetCode) matched++;
          }
        }
        if (matched < Math.ceil((b.w * b.h) / 2)) {
          delete b.redevelopTargetZone;
          delete b.redevelopDaysLeft;
        }
      }
    }

    const redo = finishRedo();
    this.redoStack.push(redo);
    this.refreshAfterHistoryStep(entry.kind === 'building');
    // Kaldırılan taksi durağı günlük hesaba girmişse yolcu ve gelir hemen güncellenir
    if (redo.created.some(({ building }) => this.state.taxi?.depots.some((d) => d.id === building.id))) {
      redo.taxi = true;
      recomputeTaxi(this.state);
    }
    return { ok: true, cost: -entry.cost, count: entry.cells.length };
  }

  // --- Yardımcı Sorgular ---

  isCellInBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.state.grid.w && y < this.state.grid.h;
  }

  isCellUnlocked(x: number, y: number): boolean {
    if (!this.isCellInBounds(x, y)) return false;
    const { tileCols, tileSize, unlockedTiles } = this.state.grid;
    const tx = Math.floor(x / tileSize);
    const ty = Math.floor(y / tileSize);
    return unlockedTiles[ty * tileCols + tx] === 1;
  }

  isMilestoneUnlocked(requiredMilestone: number): boolean {
    if (requiredMilestone < 0) return true;
    if (this.state.options.unlockAll) return true;
    return this.state.milestoneIdx >= requiredMilestone;
  }

  getBuildingAt(x: number, y: number): ModernBuilding | null {
    if (!this.isCellInBounds(x, y)) return null;
    const id = this.state.grid.occ[y * this.state.grid.w + x];
    if (id < 0) return null;
    return this.state.buildings.find((b) => b.id === id) ?? null;
  }

  private spend(amount: number): boolean {
    if (this.state.options.unlimitedMoney) return true;
    if (this.state.money < amount) return false;
    this.state.money = Math.round(this.state.money - amount);
    return true;
  }

  private rebuildZonedCellCache(): void {
    const { zone } = this.state.grid;
    const list: number[] = [];
    for (let i = 0; i < zone.length; i++) {
      if (zone[i] > 0) list.push(i);
    }
    this.zonedCells = list;
  }

  /** Şehir akışına gönderi ekler: `text` Türkçe saklanır, `msg` arayüzde etkin dile çevrilir. */
  private pushCitizenPost(key: string, params: TParams | undefined, mood: ModernMood, throttleKey?: string, authorSeed?: number): void {
    const dayNum = this.state.tick;
    if (throttleKey) {
      const prev = this.state.lastAlertFeedDay[throttleKey];
      if (prev !== undefined && dayNum - prev < 30) return;
      this.state.lastAlertFeedDay[throttleKey] = dayNum;
    }
    // `authorSeed` verilirse ana rng akışı ilerlemez (olay sistemleri şehir gelişimini kaydırmasın)
    const profile =
      CITIZEN_AUTHORS[
        authorSeed !== undefined ? authorSeed % CITIZEN_AUTHORS.length : this.rng.int(0, CITIZEN_AUTHORS.length - 1)
      ];
    this.state.citizenFeed.unshift({
      id: this.state.nextFeedId++,
      date: { ...this.state.date },
      author: profile.author,
      handle: profile.handle,
      text: translate('tr', key, params),
      msg: msg(key, params),
      mood,
    });
    if (this.state.citizenFeed.length > 50) {
      this.state.citizenFeed.length = 50;
    }
  }

  // --- Oyuncu Komutları ---

  /**
   * Yüzey (kot 0) yol karoları için eğim sınırlı tesviye planı. Yalnız yeni zemin karoları kazılır/doldurulur;
   * mevcut zemin yolları sabit çapa olarak kalır, yükseltilmiş/tünel karoları güzergâhı böler.
   */
  private planRoadGradeForPlan(cells: ReadonlyArray<RoadPlanCell>): ReturnType<typeof planRoadGrade> | null {
    const { grid } = this.state;
    const path: number[] = [];
    const eligible = new Set<number>();
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.level !== 0) continue;
      const fresh = !c.skip && c.layer === 'main' && grid.road[c.idx] === 0 && grid.occ[c.idx] < 0;
      if (fresh) eligible.add(c.idx);
      else if (c.layer === 'x') continue;
      if (path.length > 0 && path[path.length - 1] === c.idx) continue;
      path.push(c.idx);
    }
    if (eligible.size === 0) return null;
    return planRoadGrade(grid, path, (idx) => !eligible.has(idx));
  }

  /** Yol önizlemesi için tesviye maliyeti / uygunluk tahmini (kot planı verilirse onu kullanır). */
  estimateRoadGrade(
    cells: ReadonlyArray<{ x: number; y: number }>,
    plan?: RoadPlan | null,
  ): { ok: boolean; cost: number; maxCut: number } {
    const p = plan ?? this.planRoadCells(cells, 'road_2l', 0);
    if (!p.ok) return { ok: true, cost: 0, maxCut: 0 };
    const grade = this.planRoadGradeForPlan(p.cells);
    if (!grade) return { ok: true, cost: 0, maxCut: 0 };
    return { ok: grade.ok, cost: grade.units * ROAD_GRADE_COST_PER_UNIT, maxCut: grade.maxCut };
  }

  /**
   * Yol güzergâhının kot planını (köprü / viyadük / tünel / rampa / katlı kesişim) ve maliyetini
   * hesaplar; hiçbir şeyi değiştirmez. Önizleme ve inşa aynı planı kullanır.
   */
  planRoadCells(
    cells: ReadonlyArray<{ x: number; y: number }>,
    roadType: ModernRoadType,
    elev?: ModernRoadElevation | ModernRoadBuildOptions,
  ): RoadPlan & { lockedHits: number; buildingHits: number } {
    const { grid } = this.state;
    const { w, occ } = grid;
    const code = ROAD_TYPE_TO_CODE[roadType];
    const seen = new Set<number>();
    const valid: Array<{ x: number; y: number }> = [];
    let lockedHits = 0;
    let buildingHits = 0;
    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellInBounds(x, y)) continue;
      if (!this.isCellUnlocked(x, y)) {
        lockedHits++;
        continue;
      }
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (occ[idx] >= 0) {
        buildingHits++;
        continue;
      }
      valid.push({ x, y });
    }
    const opts: RoadPlanOptions =
      typeof elev === 'object' && elev !== null
        ? { baseLevel: elev.level, auto: elev.auto ?? true, ramps: true, strict: true }
        : { baseLevel: roadElevLevel(elev ?? 0), auto: false, ramps: false, strict: false };
    // Zemin + otomatik kipte önce kazı/dolgu ile tesviye denenir: eğim ROAD_MAX_STEP içinde kalırsa yol yamacı
    // izleyen zemin yolu olur; tesviye sınırı aşılırsa (derin vadi) kot planlayıcı viyadük/köprü seçer.
    let planGrid = grid;
    if (opts.auto && opts.baseLevel === 0 && valid.length >= 2) {
      const path: number[] = [];
      for (let i = 0; i < valid.length; i++) path.push(valid[i].y * w + valid[i].x);
      const grade = planRoadGrade(grid, path, (idx) => grid.road[idx] > 0 || occ[idx] >= 0);
      if (grade.ok && grade.changes.length > 0) {
        const graded = grid.height.slice();
        for (let i = 0; i < grade.changes.length; i++) graded[grade.changes[i].idx] = grade.changes[i].height;
        planGrid = { ...grid, height: graded };
      }
    }
    const plan = planRoadElevation(planGrid, valid, roadType, code, opts);
    return { ...plan, lockedHits, buildingHits };
  }

  placeRoadCells(
    cells: ReadonlyArray<{ x: number; y: number }>,
    roadType: ModernRoadType,
    curve?: { points: ModernCurvePoint[]; oneWayDir?: number; elev?: ModernRoadElevation },
    elev?: ModernRoadElevation | ModernRoadBuildOptions,
  ): ModernActionResult {
    const def = ROAD_CATALOG[roadType];
    if (!def) {
      return fail('sim.err.road.invalidType');
    }
    if (!this.isMilestoneUnlocked(def.unlockMilestone)) {
      const ms = MODERN_MILESTONES[def.unlockMilestone];
      return fail(
        'sim.err.needPop',
        { name: catRef('road', roadType), pop: ms.pop, ms: catRef('ms', ms.index) },
        0,
      );
    }
    if (cells.length === 0) {
      return fail('sim.err.road.noCells');
    }

    const { grid } = this.state;
    const { road, roadElev, roadX, roadXMeta } = grid;
    const code = ROAD_TYPE_TO_CODE[roadType];

    const plan = this.planRoadCells(cells, roadType, elev ?? curve?.elev ?? 0);
    if (!plan.ok) {
      return failFrom(plan.reason, plan.reasonMsg, plan.cost);
    }
    const work = plan.cells.filter((c) => !c.skip);
    let totalCost = plan.cost;

    if (work.length === 0) {
      if (plan.lockedHits > 0) {
        return fail('sim.err.road.locked');
      }
      if (plan.buildingHits > 0) {
        return fail('sim.err.road.onBuildings');
      }
      return fail('sim.err.road.noNewCells');
    }

    // Yüzey yolları araziyi takip eder: en büyük eğim aşılırsa güzergâh otomatik tesviye edilir (kazı/dolgu ücretli)
    const grade = this.planRoadGradeForPlan(plan.cells);
    if (grade && !grade.ok) {
      return fail(
        'sim.err.road.gradeTooSteep',
        { cut: String(grade.maxCut), max: String(ROAD_MAX_GRADE_CUT) },
        totalCost,
      );
    }
    const gradeHeights = new Map<number, number>();
    if (grade) {
      totalCost += grade.units * ROAD_GRADE_COST_PER_UNIT;
      for (let i = 0; i < grade.changes.length; i++) gradeHeights.set(grade.changes[i].idx, grade.changes[i].height);
    }

    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.have', { cost: totalCost, money: this.state.money }, totalCost);
    }

    // Tek yönlü yol yönü: açıkça verilmediyse ilk ve son noktadan çıkar
    let oneWayDir = curve?.oneWayDir;
    if (oneWayDir === undefined && cells.length >= 2) {
      const dx = cells[cells.length - 1].x - cells[0].x;
      const dy = cells[cells.length - 1].y - cells[0].y;
      if (Math.abs(dx) >= Math.abs(dy)) {
        oneWayDir = dx >= 0 ? 0 : 2; // 0:E, 2:W
      } else {
        oneWayDir = dy >= 0 ? 1 : 3; // 1:S, 3:N
      }
    }
    const dirVal = ((oneWayDir ?? 0) & 3);

    this.spend(totalCost);

    const undoCells: ModernUndoCellDiff[] = [];
    const validIndices: number[] = [];
    let curveElev: ModernRoadElevation = 0;
    for (let i = 0; i < work.length; i++) {
      const c = work[i];
      const idx = c.idx;
      validIndices.push(idx);
      const gradedH = gradeHeights.get(idx);
      undoCells.push({
        idx,
        road: road[idx],
        roadDir: grid.roadDir[idx],
        roadElev: roadElev[idx],
        roadX: roadX[idx],
        roadXMeta: roadXMeta[idx],
        zone: grid.zone[idx],
        ...(gradedH !== undefined ? { height: grid.height[idx] } : {}),
      });
      if (gradedH !== undefined) grid.height[idx] = gradedH;
      const elevCode = roadElevCode(c.level);
      if (elevCode !== 0 && curveElev === 0) curveElev = elevCode;
      if (c.layer === 'x') {
        // Yeni yol farklı kotta üst/alt geçit olarak ikinci katmana yazılır; alttaki yol aynen kalır
        roadX[idx] = code;
        roadXMeta[idx] = packRoadXMeta(elevCode, c.axis, dirVal);
      } else if (c.layer === 'swap') {
        // Mevcut yükseltilmiş yol ikinci katmana taşınır (kendi ekseni = yeni yola dik), yeni zemin yolu ana katmana
        roadX[idx] = road[idx];
        roadXMeta[idx] = packRoadXMeta(roadElev[idx], c.axis === AXIS_EW ? AXIS_NS : AXIS_EW, grid.roadDir[idx]);
        road[idx] = code;
        grid.roadDir[idx] = dirVal;
        roadElev[idx] = elevCode;
      } else {
        road[idx] = code;
        grid.roadDir[idx] = dirVal;
        roadElev[idx] = elevCode;
      }
      if (grid.zone[idx] !== 0) {
        grid.zone[idx] = 0;
      }
    }
    // Yol yüzeyindeki ağaçlar kesilir (tünel üstündekiler kalır); geri alma araziyi de geri yükler
    for (let i = 0; i < undoCells.length; i++) {
      if (!roadHidesTrees(grid, undoCells[i].idx)) continue;
      const felled = fellForestAt(grid, undoCells[i].idx);
      if (felled !== undefined) undoCells[i].terrain = felled;
    }

    const points: ModernCurvePoint[] =
      curve && curve.points.length >= 2
        ? curve.points.map((p) => ({ x: p.x, y: p.y }))
        : [
            { x: cells[0].x, y: cells[0].y },
            { x: cells[cells.length - 1].x, y: cells[cells.length - 1].y },
          ];

    const curveId = this.state.nextCurveId++;
    this.state.curves.push({
      id: curveId,
      roadType,
      points,
      cells: validIndices,
      oneWayDir: def.oneWay ? dirVal : undefined,
      ...(curveElev !== 0 ? { elev: curveElev } : {}),
    });

    this.pushUndoEntry({
      kind: 'road',
      cost: totalCost,
      cells: undoCells,
      createdCurveId: curveId,
    });

    this.rebuildZonedCellCache();
    // Elektrik yol boyunca ilerler: yeni sokak bir sonraki periyodik hesabı beklemesin
    recomputePowerNetwork(this.state);
    this.fieldsDirty = true;
    recomputeCityFields(this.state);
    this.state.rngState = this.rng.state;

    return {
      ok: true,
      cost: totalCost,
      count: validIndices.length,
      ...(plan.bridgeCount || plan.viaductCount || plan.tunnelCount || plan.crossingCount
        ? {
            elevation: {
              bridge: plan.bridgeCount,
              viaduct: plan.viaductCount,
              tunnel: plan.tunnelCount,
              ramp: plan.rampCount,
              crossing: plan.crossingCount,
            },
          }
        : {}),
    };
  }

  upgradeRoadCells(
    cells: ReadonlyArray<{ x: number; y: number }>,
    roadType: ModernRoadType,
  ): ModernActionResult {
    const targetDef = ROAD_CATALOG[roadType];
    if (!targetDef) {
      return fail('sim.err.road.invalidTarget');
    }
    if (!this.isMilestoneUnlocked(targetDef.unlockMilestone)) {
      const ms = MODERN_MILESTONES[targetDef.unlockMilestone];
      return fail(
        'sim.err.needPop',
        { name: catRef('road', roadType), pop: ms.pop, ms: catRef('ms', ms.index) },
        0,
      );
    }

    const { grid } = this.state;
    const { w, road } = grid;
    const targetCode = ROAD_TYPE_TO_CODE[roadType];
    const seen = new Set<number>();
    const toUpgrade: number[] = [];
    let totalCost = 0;

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellUnlocked(x, y)) continue;
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);

      const curCode = road[idx];
      if (curCode === 0 || curCode === targetCode) continue;
      const curType = ROAD_CODE_TO_TYPE[curCode];
      const curCost = curType ? ROAD_CATALOG[curType].cost : 0;
      const delta = Math.max(Math.round(targetDef.cost * 0.4), targetDef.cost - curCost);
      totalCost += delta;
      toUpgrade.push(idx);
    }

    if (toUpgrade.length === 0) {
      return fail('sim.err.road.noUpgradeable');
    }

    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.roadUpgrade', { cost: totalCost }, totalCost);
    }

    this.redoStack.length = 0;
    this.spend(totalCost);
    const upgradeSet = new Set(toUpgrade);
    for (let i = 0; i < toUpgrade.length; i++) {
      road[toUpgrade[i]] = targetCode;
    }

    // Eşleşen eğri kayıtlarının türünü güncelle
    for (let i = 0; i < this.state.curves.length; i++) {
      const c = this.state.curves[i];
      if (c.cells.some((idx) => upgradeSet.has(idx))) {
        c.roadType = roadType;
      }
    }

    this.fieldsDirty = true;
    recomputeCityFields(this.state);
    return { ok: true, cost: totalCost, count: toUpgrade.length };
  }

  flipRoadDirection(cells: ReadonlyArray<{ x: number; y: number }>): ModernActionResult {
    const { grid } = this.state;
    const { w, road, roadDir } = grid;
    const oneWayCode = ROAD_TYPE_TO_CODE.road_2l_oneway;
    const rampCode = ROAD_TYPE_TO_CODE.highway_ramp;

    const seen = new Set<number>();
    let flipped = 0;

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellUnlocked(x, y)) continue;
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);

      if (road[idx] === oneWayCode || road[idx] === rampCode) {
        roadDir[idx] = (roadDir[idx] + 2) % 4;
        flipped++;
      }
    }

    if (flipped === 0) {
      return fail('sim.err.road.flipNeedsOneWay');
    }

    this.redoStack.length = 0;
    for (let i = 0; i < this.state.curves.length; i++) {
      const c = this.state.curves[i];
      if (c.oneWayDir !== undefined && c.cells.some((idx) => seen.has(idx))) {
        c.oneWayDir = (c.oneWayDir + 2) % 4;
      }
    }

    return { ok: true, cost: 0, count: flipped };
  }

  paintZoneCells(
    cells: ReadonlyArray<{ x: number; y: number }>,
    zone: ModernZoneType,
  ): ModernActionResult {
    if (zone !== 'none') {
      const zdef = ZONE_CATALOG[zone];
      if (!this.isMilestoneUnlocked(zdef.unlockMilestone)) {
        const ms = MODERN_MILESTONES[zdef.unlockMilestone];
        return fail('sim.err.needPop', { name: catRef('zone', zone), pop: ms.pop, ms: catRef('ms', ms.index) });
      }
    }

    const { grid } = this.state;
    const { w, terrain, road, occ, zone: zoneArr } = grid;
    const zCode = ZONE_TYPE_TO_CODE[zone];
    const seen = new Set<number>();

    let painted = 0;
    let lockedHits = 0;
    let highwayOnlyHits = 0;
    let noRoadHits = 0;
    let waterHits = 0;
    const removedBuildingIds = new Set<number>();
    const touchedZonedBuildingIds = new Set<number>();
    const undoCells: ModernUndoCellDiff[] = [];

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellInBounds(x, y)) continue;
      if (!this.isCellUnlocked(x, y)) {
        lockedHits++;
        continue;
      }
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);

      if (zone !== 'none' && isRailTrackCell(this.state, x, y)) continue;

      if (zone === 'none') {
        if (zoneArr[idx] !== 0) {
          undoCells.push({ idx, zone: zoneArr[idx] });
          zoneArr[idx] = 0;
          painted++;
          if (occ[idx] >= 0) {
            const b = this.state.buildings.find((it) => it.id === occ[idx]);
            if (b && b.zone !== 'none') {
              removedBuildingIds.add(b.id);
            }
          }
        }
        continue;
      }

      if (terrain[idx] === TERRAIN_WATER) {
        waterHits++;
        continue;
      }
      if (road[idx] > 0) continue;
      if (occ[idx] >= 0) {
        // Mevcut kamu binasının üstünü boyama; imarlı binalar yerinde dönüşüme alınabilir
        const b = this.state.buildings.find((it) => it.id === occ[idx]);
        if (b && b.zone === 'none') continue;
        if (b && b.zone !== 'none') {
          touchedZonedBuildingIds.add(b.id);
        }
      }

      if (!hasRoadWithin(grid, x, y, ROAD_ZONE_MAX_DIST, true)) {
        if (hasAnyHighwayAdjacent(grid, x, y, ROAD_ZONE_MAX_DIST)) {
          highwayOnlyHits++;
        } else {
          noRoadHits++;
        }
        continue;
      }

      if (zoneArr[idx] !== zCode) {
        undoCells.push({ idx, zone: zoneArr[idx] });
        zoneArr[idx] = zCode;
        painted++;
      }
    }

    // Yüksek yoğunluk / yeni imar türüne hızlı yerinde dönüşüm (10–22 oyun günü + 3 gün şantiye)
    let redevQueued = 0;
    if (zone !== 'none' && touchedZonedBuildingIds.size > 0) {
      for (const bid of touchedZonedBuildingIds) {
        const b = this.state.buildings.find((it) => it.id === bid);
        if (!b || b.zone === 'none') continue;
        if (b.zone === zone) {
          if (b.redevelopTargetZone) {
            delete b.redevelopTargetZone;
            delete b.redevelopDaysLeft;
          }
          continue;
        }
        let matched = 0;
        for (let dy = 0; dy < b.h; dy++) {
          const row = (b.y + dy) * w;
          for (let dx = 0; dx < b.w; dx++) {
            if (zoneArr[row + b.x + dx] === zCode) matched++;
          }
        }
        if (matched >= Math.ceil((b.w * b.h) / 2)) {
          if (b.redevelopTargetZone !== zone) {
            b.redevelopTargetZone = zone;
            b.redevelopDaysLeft = this.rng.int(10, 22);
            redevQueued++;
          }
        }
      }
    }

    const removedBuildings: ModernBuilding[] = [];
    if (removedBuildingIds.size > 0) {
      for (const bid of removedBuildingIds) {
        const found = this.state.buildings.find((it) => it.id === bid);
        if (found) {
          removedBuildings.push({ ...found, alerts: [...found.alerts] });
        }
        this.removeBuildingById(bid);
      }
      recomputeAllNetworks(this.state);
      this.recomputeAggregateStats();
      recomputeCityFields(this.state);
    }

    if (painted === 0 && redevQueued === 0) {
      if (lockedHits > 0) {
        return fail('sim.err.zone.locked');
      }
      if (highwayOnlyHits > 0) {
        return fail('sim.err.zone.highwayOnly');
      }
      if (noRoadHits > 0) {
        return fail('sim.err.zone.noRoad');
      }
      if (waterHits > 0) {
        return fail('sim.err.zone.water');
      }
      return fail('sim.err.zone.nothing');
    }

    if (undoCells.length > 0 || removedBuildings.length > 0) {
      this.pushUndoEntry({
        kind: 'zone',
        cost: 0,
        cells: undoCells,
        removedBuildings: removedBuildings.length > 0 ? removedBuildings : undefined,
      });
    }

    this.rebuildZonedCellCache();
    // İmarlı karolar elektriği komşusuna iletir
    if (undoCells.length > 0) recomputePowerNetwork(this.state);
    this.state.rngState = this.rng.state;
    return { ok: true, cost: 0, count: painted || redevQueued };
  }

  canPlaceBuilding(defId: string, x: number, y: number): ModernActionResult {
    const def = BUILDING_CATALOG[defId];
    if (!def) {
      return fail('sim.err.bld.unknown');
    }
    if (def.category === 'zone') {
      return fail('sim.err.bld.zoneDirect');
    }
    if (defId === 'power_pylon') {
      return fail('sim.err.bld.pylonTool');
    }
    if (!this.isMilestoneUnlocked(def.unlockMilestone)) {
      const ms = MODERN_MILESTONES[def.unlockMilestone];
      return fail(
        'sim.err.needPop',
        { name: catRef('bld', def.id), pop: ms.pop, ms: catRef('ms', ms.index) },
        def.cost,
      );
    }

    const { grid } = this.state;
    const { w, h, terrain, occ, road } = grid;

    let landCells = 0;
    const totalCells = def.w * def.h;

    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (!this.isCellInBounds(cx, cy)) {
          return fail('sim.err.bld.outOfBounds', undefined, def.cost);
        }
        if (!this.isCellUnlocked(cx, cy)) {
          return fail('sim.err.bld.locked', undefined, def.cost);
        }
        const idx = cy * w + cx;
        if (occ[idx] >= 0) {
          const existing = this.state.buildings.find((it) => it.id === occ[idx]);
          if (!existing || existing.defId !== 'power_pylon') {
            return fail('sim.err.bld.occupied', undefined, def.cost);
          }
        }
        if (isRailTrackCell(this.state, cx, cy)) {
          return fail('sim.err.bld.onRail', undefined, def.cost);
        }
        if (road[idx] > 0) {
          return fail('sim.err.bld.onRoad', undefined, def.cost);
        }
        if (terrain[idx] !== TERRAIN_WATER) {
          landCells++;
        } else if (!def.requiresWaterEdge) {
          return fail('sim.err.bld.onWater', undefined, def.cost);
        }
      }
    }

    if (def.requiresWaterEdge) {
      if (landCells < Math.ceil(totalCells / 2)) {
        return fail('sim.err.bld.shoreline', { name: catRef('bld', def.id) }, def.cost);
      }
      // Tabanın ≤2 karo çevresinde su bulunmalı
      let hasWater = false;
      const minY = Math.max(0, y - 2);
      const maxY = Math.min(h - 1, y + def.h + 1);
      const minX = Math.max(0, x - 2);
      const maxX = Math.min(w - 1, x + def.w + 1);
      for (let yy = minY; yy <= maxY && !hasWater; yy++) {
        const row = yy * w;
        for (let xx = minX; xx <= maxX; xx++) {
          if (terrain[row + xx] === TERRAIN_WATER) {
            hasWater = true;
            break;
          }
        }
      }
      if (!hasWater) {
        return fail('sim.err.bld.needWater', { name: catRef('bld', def.id) }, def.cost);
      }
    }

    if (def.roadRequired) {
      let hasRoad = false;
      const minY = Math.max(0, y - 2);
      const maxY = Math.min(h - 1, y + def.h + 1);
      const minX = Math.max(0, x - 2);
      const maxX = Math.min(w - 1, x + def.w + 1);
      for (let yy = minY; yy <= maxY && !hasRoad; yy++) {
        const row = yy * w;
        for (let xx = minX; xx <= maxX; xx++) {
          if (road[row + xx] > 0) {
            hasRoad = true;
            break;
          }
        }
      }
      if (!hasRoad) {
        return fail('sim.err.bld.needRoad', { name: catRef('bld', def.id) }, def.cost);
      }
    }

    // Eğimli arazide taban otomatik düzlenir (kazı/dolgu ücretli); çok dik yamaçta yapı kurulamaz
    const level = planFootprintLevel(grid, x, y, def.w, def.h);
    if (level.relief > BUILD_MAX_RELIEF) {
      return fail(
        'sim.err.bld.tooSteep',
        { relief: String(level.relief), max: String(BUILD_MAX_RELIEF) },
        def.cost,
      );
    }
    const totalCost = def.cost + level.units * BUILD_LEVEL_COST_PER_UNIT;

    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.have', { cost: totalCost, money: this.state.money }, totalCost);
    }

    return { ok: true, cost: totalCost };
  }

  placeBuilding(defId: string, x: number, y: number): ModernActionResult {
    const check = this.canPlaceBuilding(defId, x, y);
    if (!check.ok) return check;

    const def = BUILDING_CATALOG[defId];
    this.spend(check.cost);
    const undoCells: ModernUndoCellDiff[] = [];
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const { terrain, height, zone, powerLine } = this.state.grid;
        const idx = (y + dy) * this.state.grid.w + (x + dx);
        undoCells.push({ idx, terrain: terrain[idx], height: height[idx], zone: zone[idx], powerLine: powerLine[idx] });
      }
    }

    // Yapı tabanını tek yüksekliğe düzle (eğimli arazide kazı/dolgu)
    const level = planFootprintLevel(this.state.grid, x, y, def.w, def.h);
    for (let i = 0; i < level.cells.length; i++) {
      this.state.grid.height[level.cells[i]] = level.target;
    }

    const id = this.state.nextBuildingId++;
    const building: ModernBuilding = {
      id,
      defId,
      x,
      y,
      w: def.w,
      h: def.h,
      level: def.level,
      zone: 'none',
      occupants: 0,
      maxOccupants: def.maxOccupants,
      workers: def.maxWorkers,
      maxWorkers: def.maxWorkers,
      construction: 1, // Kamu ve altyapı yapıları anında devreye girer
      powered: def.powerUseMW <= 0,
      watered: def.waterUseM3 <= 0,
      sewaged: def.sewageUseM3 <= 0,
      happiness: 80,
      alerts: [],
      variant: this.rng.int(0, 2),
      flipX: false,
      upgradeProgress: 0,
      abandonDays: 0,
      ...(def.spriteOverride ? { spriteOverride: def.spriteOverride } : {}),
      // Sonradan eklenirse nesne biçimleri ayrışır ve günlük bina döngüleri yavaşlar (kayda girmezler)
      waterPol: undefined,
      fireDamage: undefined,
    };

    const { grid } = this.state;
    const replacedPylons = new Set<number>();
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const idx = (y + dy) * grid.w + (x + dx);
        if (grid.occ[idx] >= 0) {
          replacedPylons.add(grid.occ[idx]);
        }
      }
    }
    const pylons = detachBuildings(this.state, replacedPylons, (pid) => this.removeBuildingById(pid));
    this.pushUndoEntry({ kind: 'building', cost: check.cost, cells: undoCells, createdBuildingIds: [id], ...pylons });

    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const idx = (y + dy) * grid.w + (x + dx);
        grid.occ[idx] = id;
        grid.zone[idx] = 0;
        grid.powerLine[idx] = 0;
      }
    }
    fellForestInRect(grid, x, y, def.w, def.h);

    this.state.buildings.push(building);
    this.rebuildZonedCellCache();
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    this.refreshGarbageAlerts();
    this.recomputeAggregateStats();
    this.checkUtilityDeficitPosts();
    this.state.rngState = this.rng.state;

    return { ok: true, cost: check.cost, buildingId: id };
  }

  placePowerLine(cells: ReadonlyArray<{ x: number; y: number }>): ModernActionResult {
    const { grid } = this.state;
    const { w, occ, powerLine, road, zone, terrain } = grid;
    const seen = new Set<number>();
    const valid: number[] = [];
    let lockedHits = 0;
    let blockedHits = 0;

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellInBounds(x, y)) continue;
      if (!this.isCellUnlocked(x, y)) {
        lockedHits++;
        continue;
      }
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (occ[idx] >= 0 || zone[idx] > 0) {
        blockedHits++;
        continue;
      }
      if (powerLine[idx] === 1) continue;
      valid.push(idx);
    }

    // Direkler suya dikilemez: su üzerindeki direksiz açıklık sınırlıdır (dar nehir/koy geçişi serbest)
    const pathIdxs: number[] = [];
    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (this.isCellInBounds(x, y)) pathIdxs.push(y * w + x);
    }
    const waterSpan = longestWaterSpan(grid, pathIdxs);
    if (waterSpan > POWER_MAX_WATER_SPAN) {
      return fail('sim.err.power.waterSpan', { span: String(waterSpan), max: String(POWER_MAX_WATER_SPAN) });
    }

    if (valid.length === 0) {
      if (lockedHits > 0) {
        return fail('sim.err.power.locked');
      }
      if (blockedHits > 0) {
        return fail('sim.err.power.blocked');
      }
      return fail('sim.err.power.noCells');
    }

    // Seyrek direk yerleşimi: başlangıç, bitiş ve her 3–4 karoda bir direk (bina/imar/yol/su üstüne direk konmaz!)
    const pylonIndices: number[] = [];
    let lastPylonPos = -99;
    const canPlacePylonAt = (idx: number): boolean =>
      occ[idx] < 0 && road[idx] === 0 && zone[idx] === 0 && terrain[idx] !== TERRAIN_WATER;

    for (let i = 0; i < valid.length; i++) {
      const idx = valid[i];
      if (!canPlacePylonAt(idx)) continue;
      const isFirst = pylonIndices.length === 0;
      const isLast = i === valid.length - 1;
      const spacingOk = i - lastPylonPos >= 3 && valid.length - 1 - i >= 2;
      // Su geçişinin iki kıyısına mutlaka direk (tel açıklığı kıyıdan kıyıya)
      const isBank =
        (i + 1 < valid.length && terrain[valid[i + 1]] === TERRAIN_WATER) ||
        (i > 0 && terrain[valid[i - 1]] === TERRAIN_WATER);
      if (isFirst || (isLast && i - lastPylonPos >= 2) || spacingOk || (isBank && i - lastPylonPos >= 1)) {
        pylonIndices.push(idx);
        lastPylonPos = i;
      }
    }

    const wireOnlyCount = valid.length - pylonIndices.length;
    const totalCost = Math.max(
      POWER_WIRE_SPAN_COST,
      pylonIndices.length * POWER_LINE_COST_PER_CELL + wireOnlyCount * POWER_WIRE_SPAN_COST,
    );
    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.powerLine', { cost: totalCost }, totalCost);
    }

    this.spend(totalCost);
    const undoCells: ModernUndoCellDiff[] = [];
    for (let i = 0; i < valid.length; i++) {
      const idx = valid[i];
      undoCells.push({ idx, powerLine: powerLine[idx] });
      powerLine[idx] = 1;
    }

    const createdPylonIds: number[] = [];
    for (let i = 0; i < pylonIndices.length; i++) {
      const idx = pylonIndices[i];
      const px = idx % w;
      const py = (idx - px) / w;
      const id = this.state.nextBuildingId++;
      createdPylonIds.push(id);
      const pylon: ModernBuilding = {
        id,
        defId: 'power_pylon',
        x: px,
        y: py,
        w: 1,
        h: 1,
        level: 1,
        zone: 'none',
        occupants: 0,
        maxOccupants: 0,
        workers: 0,
        maxWorkers: 0,
        construction: 1,
        powered: true,
        watered: true,
        sewaged: true,
        happiness: 80,
        alerts: [],
        variant: 0,
        flipX: false,
        upgradeProgress: 0,
        abandonDays: 0,
        waterPol: undefined,
        fireDamage: undefined,
      };
      occ[idx] = id;
      this.state.buildings.push(pylon);
    }

    this.pushUndoEntry({
      kind: 'power',
      cost: totalCost,
      cells: undoCells,
      createdBuildingIds: createdPylonIds.length > 0 ? createdPylonIds : undefined,
    });

    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    this.state.rngState = this.rng.state;
    return { ok: true, cost: totalCost, count: valid.length };
  }

  placePipeLine(cells: ReadonlyArray<{ x: number; y: number }>): ModernActionResult {
    const { grid } = this.state;
    const { w, pipe } = grid;
    const seen = new Set<number>();
    const valid: number[] = [];
    let lockedHits = 0;

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellInBounds(x, y)) continue;
      if (!this.isCellUnlocked(x, y)) {
        lockedHits++;
        continue;
      }
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (pipe[idx] === 1) continue;
      valid.push(idx);
    }

    if (valid.length === 0) {
      if (lockedHits > 0) {
        return fail('sim.err.pipe.locked');
      }
      return fail('sim.err.pipe.noCells');
    }

    const totalCost = valid.length * PIPE_COST_PER_CELL;
    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.pipe', { cost: totalCost }, totalCost);
    }

    this.spend(totalCost);
    const undoCells: ModernUndoCellDiff[] = [];
    for (let i = 0; i < valid.length; i++) {
      const idx = valid[i];
      undoCells.push({ idx, pipe: pipe[idx] });
      pipe[idx] = 1;
    }

    this.pushUndoEntry({
      kind: 'pipe',
      cost: totalCost,
      cells: undoCells,
    });

    recomputeWaterNetwork(this.state);
    return { ok: true, cost: totalCost, count: valid.length };
  }

  // --- Arazi Düzenleme (Terraform) & Ağaç Dikme/Kesme ---

  terraformCells(
    mode: ModernTerraformMode,
    cells: ReadonlyArray<{ x: number; y: number }>,
  ): ModernActionResult {
    const unitCost = TERRAFORM_COST_BY_MODE[mode];
    if (unitCost === undefined) {
      return fail('sim.err.terra.invalidTool');
    }
    if (!cells || cells.length === 0) {
      return fail('sim.err.terra.noCells');
    }

    const { grid } = this.state;
    const { w, terrain, height, occ, road, zone } = grid;
    const seen = new Set<number>();
    const candidates: number[] = [];
    let lockedHits = 0;
    let protectedHits = 0;

    for (let i = 0; i < cells.length; i++) {
      const x = Math.round(cells[i].x);
      const y = Math.round(cells[i].y);
      if (!this.isCellInBounds(x, y)) continue;
      if (!this.isCellUnlocked(x, y)) {
        lockedHits++;
        continue;
      }
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);

      // Binalı veya yollu karolara ASLA zarar verme
      if (occ[idx] >= 0 || road[idx] > 0) {
        protectedHits++;
        continue;
      }
      candidates.push(idx);
    }

    if (candidates.length === 0) {
      if (lockedHits > 0) {
        return fail('sim.err.terra.locked');
      }
      if (protectedHits > 0) {
        return fail('sim.err.terra.protected');
      }
      return fail('sim.err.terra.noSuitable');
    }

    if (mode === 'slope' || mode === 'smooth') {
      // Hücre listesi ile eğim/yumuşatma: ilk ve son hücre arasında doğrusal rampa veya komşu ortalaması
      const first = cells[0];
      const last = cells[cells.length - 1];
      return this.terraformBrush({
        mode,
        x: first.x,
        y: first.y,
        size: 1,
        strength: 3,
        slopeTo: mode === 'slope' ? { x: last.x, y: last.y } : undefined,
      });
    }

    const waterLevel = computeWaterLevel(grid);
    const levelTargetHeight =
      candidates.length === 1 ? 95 : clamp(height[candidates[0]], waterLevel + 1, 175);

    const planned: Array<{ idx: number; nextTerrain: number; nextHeight: number }> = [];
    for (let i = 0; i < candidates.length; i++) {
      const idx = candidates[i];
      const curT = terrain[idx];
      const curH = height[idx];
      let nextT = curT;
      let nextH = curH;

      if (mode === 'raise' || mode === 'lower' || mode === 'level') {
        // Deniz seviyesine saygılı: seviyenin altına inen kara su olur, üstüne çıkan su karaya döner
        nextH =
          mode === 'raise'
            ? Math.min(240, curH + 18)
            : mode === 'lower'
              ? Math.max(10, curH - 18)
              : levelTargetHeight;
        if (zone[idx] > 0 && nextH <= waterLevel) nextH = waterLevel + 1;
        nextT = resolveTerrainForHeight(curT, nextH, waterLevel, zone[idx] > 0);
      } else if (mode === 'trees') {
        if (curT === TERRAIN_WATER || curT === TERRAIN_ROCK || curT === TERRAIN_FOREST || zone[idx] > 0) {
          continue;
        }
        nextT = TERRAIN_FOREST;
      } else if (mode === 'clear_trees') {
        if (curT !== TERRAIN_FOREST) continue;
        nextT = TERRAIN_GRASS;
      }

      if (nextT !== curT || nextH !== curH) {
        planned.push({ idx, nextTerrain: nextT, nextHeight: nextH });
      }
    }

    if (planned.length === 0) {
      return fail('sim.err.terra.noChange');
    }

    const totalCost = planned.length * unitCost;
    if (!this.state.options.unlimitedMoney && this.state.money < totalCost) {
      return fail('sim.err.noMoney.terraform', { cost: totalCost }, totalCost);
    }

    this.spend(totalCost);
    const undoCells: ModernUndoCellDiff[] = [];
    for (let i = 0; i < planned.length; i++) {
      const p = planned[i];
      undoCells.push({
        idx: p.idx,
        terrain: terrain[p.idx],
        height: height[p.idx],
      });
      terrain[p.idx] = p.nextTerrain;
      height[p.idx] = p.nextHeight;
    }

    this.pushUndoEntry({
      kind: 'terraform',
      cost: totalCost,
      cells: undoCells,
    });

    this.fieldsDirty = true;
    recomputeCityFields(this.state);
    return { ok: true, cost: totalCost, count: planned.length };
  }

  /**
   * Fırça tabanlı arazi düzenleme (sürekli basılı tutma için tek uygulama adımı).
   * raise/lower: merkezde güçle orantılı, kenarda yumuşak azalan; level: ilk tıklanan yüksekliğe doğru;
   * smooth: komşu ortalamasına; slope: iki nokta arasında doğrusal rampa. Bina/yol karoları korunur.
   * Aynı strokeId ile yapılan uygulamalar tek geri alma (Ctrl+Z) adımında birleşir.
   */
  terraformBrush(opts: {
    mode: TerraformBrushMode;
    x: number;
    y: number;
    size: number;
    strength: number;
    targetHeight?: number;
    slopeTo?: { x: number; y: number };
    slopeFromHeight?: number;
    slopeToHeight?: number;
    strokeId?: number;
    dryRun?: boolean;
  }): ModernActionResult & { units?: number } {
    const { grid } = this.state;
    const { w, occ, road, height, terrain } = grid;
    if (!this.isCellInBounds(opts.x, opts.y)) {
      return fail('sim.err.terra.brushOutside');
    }
    const waterLevel = computeWaterLevel(grid);
    const surfaceAt = (x: number, y: number): number => {
      const i = y * w + x;
      return terrain[i] === TERRAIN_WATER ? waterLevel : height[i];
    };
    let lockedHits = 0;
    let protectedHits = 0;
    const plan = planTerraformBrush(grid, {
      mode: opts.mode,
      cx: opts.x + 0.5,
      cy: opts.y + 0.5,
      radius: brushRadiusForSize(opts.size),
      units: brushUnitsForStrength(opts.strength),
      targetHeight: opts.targetHeight ?? surfaceAt(opts.x, opts.y),
      slopeFrom:
        opts.mode === 'slope'
          ? { x: opts.x, y: opts.y, h: opts.slopeFromHeight ?? surfaceAt(opts.x, opts.y) }
          : undefined,
      slopeTo:
        opts.mode === 'slope' && opts.slopeTo && this.isCellInBounds(opts.slopeTo.x, opts.slopeTo.y)
          ? {
              x: opts.slopeTo.x,
              y: opts.slopeTo.y,
              h: opts.slopeToHeight ?? surfaceAt(opts.slopeTo.x, opts.slopeTo.y),
            }
          : undefined,
      waterLevel,
      isProtected: (x, y, idx) => {
        if (!this.isCellUnlocked(x, y)) {
          lockedHits++;
          return true;
        }
        if (occ[idx] >= 0 || road[idx] > 0) {
          protectedHits++;
          return true;
        }
        return false;
      },
    });

    const cost = this.state.options.unlimitedMoney ? 0 : Math.round(plan.units * TERRAFORM_COST_PER_UNIT);
    if (plan.changes.length === 0) {
      const reasonKey =
        lockedHits > 0 && protectedHits === 0
          ? 'sim.err.terra.locked'
          : protectedHits > 0
            ? 'sim.err.terra.protected'
            : opts.mode === 'level' || opts.mode === 'smooth'
              ? 'sim.err.terra.alreadyFlat'
              : 'sim.err.terra.noChange';
      return { ...fail(reasonKey), units: 0 };
    }
    if (!this.state.options.unlimitedMoney && this.state.money < cost) {
      return { ...fail('sim.err.noMoney.terraform', { cost }, cost), units: plan.units };
    }
    if (opts.dryRun) {
      return { ok: true, cost, count: plan.changes.length, units: plan.units };
    }

    this.redoStack.length = 0;
    this.spend(cost);
    const last = this.undoStack.length > 0 ? this.undoStack[this.undoStack.length - 1] : null;
    const merge =
      opts.strokeId !== undefined && last && last.kind === 'terraform' && last.strokeId === opts.strokeId ? last : null;
    const entry: ModernUndoEntry = merge ?? { kind: 'terraform', cost: 0, cells: [], strokeId: opts.strokeId };
    let known: Set<number> | null = null;
    if (merge) {
      known = this.strokeUndoCells.get(opts.strokeId!) ?? null;
      if (!known) {
        known = new Set(merge.cells.map((c) => c.idx));
        this.strokeUndoCells.set(opts.strokeId!, known);
      }
    } else if (opts.strokeId !== undefined) {
      known = new Set<number>();
      this.strokeUndoCells.clear();
      this.strokeUndoCells.set(opts.strokeId, known);
    }
    for (let i = 0; i < plan.changes.length; i++) {
      const c = plan.changes[i];
      if (!known || !known.has(c.idx)) {
        entry.cells.push({ idx: c.idx, terrain: terrain[c.idx], height: height[c.idx] });
        known?.add(c.idx);
      }
      height[c.idx] = c.height;
      terrain[c.idx] = c.terrain;
    }
    entry.cost += cost;
    if (!merge) this.pushUndoEntry(entry);

    this.fieldsDirty = true;
    return { ok: true, cost, count: plan.changes.length, units: plan.units };
  }

  /** Sürekli fırça darbesi bitti: şehir alanlarını (arazi değeri vb.) bir kez yeniden hesapla. */
  finishTerraformStroke(): void {
    this.strokeUndoCells.clear();
    recomputeCityFields(this.state);
  }

  /** Karonun yüzey yüksekliği (su karosunda deniz seviyesi). */
  getSurfaceHeight(x: number, y: number): number {
    if (!this.isCellInBounds(x, y)) return 0;
    const { grid } = this.state;
    const i = y * grid.w + x;
    return grid.terrain[i] === TERRAIN_WATER ? computeWaterLevel(grid) : grid.height[i];
  }

  private removeBuildingById(id: number): boolean {
    const idx = this.state.buildings.findIndex((b) => b.id === id);
    if (idx === -1) return false;
    const b = this.state.buildings[idx];
    const { grid } = this.state;
    for (let dy = 0; dy < b.h; dy++) {
      for (let dx = 0; dx < b.w; dx++) {
        const cx = b.x + dx;
        const cy = b.y + dy;
        if (cx >= 0 && cy >= 0 && cx < grid.w && cy < grid.h) {
          const ci = cy * grid.w + cx;
          if (grid.occ[ci] === id) grid.occ[ci] = -1;
        }
      }
    }
    this.state.buildings.splice(idx, 1);
    return true;
  }

  bulldozeCells(cells: ReadonlyArray<{ x: number; y: number }>): ModernActionResult {
    const { grid } = this.state;
    const { w, occ, road, roadDir, roadElev, powerLine, pipe, zone } = grid;
    const seen = new Set<number>();
    const removedBuildings = new Set<number>();
    const removedRoadIndices = new Set<number>();
    let items = 0;

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellUnlocked(x, y)) continue;
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);

      let touched = false;
      if (occ[idx] >= 0) {
        if (this.removeBuildingById(occ[idx])) {
          removedBuildings.add(occ[idx]);
          touched = true;
        }
      }
      if (road[idx] > 0) {
        road[idx] = 0;
        roadDir[idx] = 0;
        roadElev[idx] = 0;
        grid.roadX[idx] = 0;
        grid.roadXMeta[idx] = 0;
        removedRoadIndices.add(idx);
        touched = true;
      }
      if (powerLine[idx] === 1) {
        powerLine[idx] = 0;
        touched = true;
      }
      if (pipe[idx] === 1) {
        pipe[idx] = 0;
        touched = true;
      }
      if (zone[idx] > 0) {
        zone[idx] = 0;
        touched = true;
      }
      if (touched) items++;
    }

    if (items === 0) {
      return fail('sim.err.bulldoze.nothing');
    }

    this.redoStack.length = 0;
    const totalCost = items * BULLDOZE_COST_PER_ITEM;
    if (!this.state.options.unlimitedMoney) {
      this.state.money = Math.max(0, Math.round(this.state.money - totalCost));
    }

    if (removedRoadIndices.size > 0) {
      this.state.curves = this.state.curves
        .map((c) => ({ ...c, cells: c.cells.filter((ci) => !removedRoadIndices.has(ci)) }))
        .filter((c) => c.cells.length > 0);
      for (const ridx of removedRoadIndices) {
        const rx = ridx % w;
        const ry = (ridx - rx) / w;
        delete this.state.intersections[`${rx},${ry}`];
      }
    }

    this.rebuildZonedCellCache();
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    this.refreshGarbageAlerts();
    this.recomputeAggregateStats();
    this.checkUtilityOutagePosts();

    return { ok: true, cost: totalCost, count: items };
  }

  setTaxRate(zone: ModernTaxZoneKey, pct: number): ModernActionResult {
    const clamped = clamp(Math.round(pct), 1, 20);
    this.state.taxRates[zone] = clamped;
    if (zone === 'res') {
      this.state.zoneTaxes.res_low = clamped;
      this.state.zoneTaxes.res_high = clamped;
    } else if (zone === 'com') {
      this.state.zoneTaxes.com_low = clamped;
      this.state.zoneTaxes.com_high = clamped;
    } else if (zone === 'ind') {
      this.state.zoneTaxes.ind = clamped;
    } else if (zone === 'office') {
      this.state.zoneTaxes.office = clamped;
    }
    this.recomputeDemands();
    if (clamped >= 15) {
      this.pushCitizenPost('sim.warn.highTax', undefined, 'warn', 'high_tax');
    }
    return { ok: true, cost: 0 };
  }

  setZoneTax(zone: ModernDetailedTaxZoneKey, rate: number): ModernActionResult {
    const clamped = clamp(Math.round(rate), 5, 20);
    this.state.zoneTaxes[zone] = clamped;
    if (zone === 'res_low' || zone === 'res_high') {
      this.state.taxRates.res = Math.round((this.state.zoneTaxes.res_low + this.state.zoneTaxes.res_high) / 2);
    } else if (zone === 'com_low' || zone === 'com_high') {
      this.state.taxRates.com = Math.round((this.state.zoneTaxes.com_low + this.state.zoneTaxes.com_high) / 2);
    } else if (zone === 'ind') {
      this.state.taxRates.ind = clamped;
    } else if (zone === 'office') {
      this.state.taxRates.office = clamped;
    }
    this.recomputeDemands();
    if (clamped >= 15) {
      this.pushCitizenPost('sim.warn.highTax', undefined, 'warn', 'high_tax');
    }
    return { ok: true, cost: 0 };
  }

  // --- Belediye Kredileri (Aşama B) ---

  takeLoan(loanId: ModernLoanId | string): ModernActionResult {
    const def = LOAN_CATALOG[loanId as ModernLoanId];
    if (!def) {
      return fail('sim.err.loan.invalid');
    }
    if (this.state.loans.some((l) => l.id === def.id && l.active)) {
      return fail('sim.err.loan.active', { name: catRef('loan', def.id) });
    }
    const loan: ModernLoan = {
      id: def.id,
      name: def.name,
      principal: def.principal,
      remainingPrincipal: def.principal,
      annualInterestPct: def.annualInterestPct,
      termMonths: def.termMonths,
      monthsRemaining: def.termMonths,
      monthlyPayment: def.monthlyPayment,
      active: true,
    };
    this.state.loans.push(loan);
    if (!this.state.options.unlimitedMoney) {
      this.state.money = Math.round(this.state.money + def.principal);
    }
    this.pushCitizenPost(
      'sim.news.loanTaken',
      { name: catRef('loan', def.id), principal: def.principal, payment: def.monthlyPayment },
      'neutral',
    );
    return { ok: true, cost: 0 };
  }

  repayLoan(loanId: ModernLoanId | string): ModernActionResult {
    const idx = this.state.loans.findIndex((l) => l.id === loanId && l.active);
    if (idx === -1) {
      return fail('sim.err.loan.noneActive');
    }
    const loan = this.state.loans[idx];
    const payoff = Math.max(0, Math.round(loan.remainingPrincipal));
    if (!this.state.options.unlimitedMoney && this.state.money < payoff) {
      return fail('sim.err.noMoney.loanPayoff', { cost: payoff }, payoff);
    }
    this.spend(payoff);
    this.state.loans.splice(idx, 1);
    this.pushCitizenPost('sim.news.loanRepaid', { name: catRef('loan', loan.id) }, 'happy');
    return { ok: true, cost: payoff };
  }

  // --- Toplu Taşıma Hatları (Aşama C) ---

  /** Tıklanan karoyu hat türüne uygun durak konumuna yakalar (yol, gar, iskele…). */
  snapTransitStop(kind: ModernTransitKind, x: number, y: number): TransitStopCheck {
    return snapTransitStop(this.state, kind, x, y);
  }

  /** Durak listesi için kapalı döngü güzergâh önizlemesi (yol/ray/su üzerinden). */
  previewTransitRoute(
    kind: ModernTransitKind,
    stops: ReadonlyArray<{ x: number; y: number }>,
    openEnded = false,
  ): TransitRouteResult {
    return computeTransitRoute(this.state, kind, stops, { openEnded });
  }

  createTransitLine(
    kind: ModernTransitKind,
    stops: ReadonlyArray<{ x: number; y: number }>,
    name?: string,
  ): ModernActionResult {
    if (!TRANSIT_KIND_LABELS[kind]) {
      return fail('sim.err.transit.invalidKind');
    }
    if (!stops || stops.length < 2) {
      return fail('sim.err.transit.minStops');
    }

    const cleanStops: Array<{ x: number; y: number }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < stops.length; i++) {
      const snap = snapTransitStop(this.state, kind, stops[i].x, stops[i].y);
      if (!snap.ok) {
        return fail('sim.err.transit.stopN', {
          n: String(i + 1),
          reason: snap.reasonMsg ? ref(snap.reasonMsg.k, snap.reasonMsg.p) : snap.reason,
        });
      }
      const key = `${snap.x},${snap.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cleanStops.push({ x: snap.x, y: snap.y });
    }

    if (cleanStops.length < 2) {
      return fail('sim.err.transit.distinctStops');
    }

    // Güzergâh gerçek altyapıyı izlemeli: yol (otobüs/tramvay), ray (tren), su (vapur), tünel (metro)
    const route = computeTransitRoute(this.state, kind, cleanStops);
    if (!route.ok) {
      return failFrom(route.reason, route.reasonMsg);
    }

    const cost = transitLineCost(kind, cleanStops.length, route.newTrackCells);
    if (!this.state.options.unlimitedMoney && this.state.money < cost) {
      return fail('sim.err.noMoney.transitLine', { cost: cost }, cost);
    }

    this.redoStack.length = 0;
    this.spend(cost);
    const id = this.state.nextTransitLineId++;
    const vehicleCount = defaultVehicleCount(kind, cleanStops.length, route.length);
    const line: ModernTransitLine = {
      id,
      name: (name && name.trim()) || `${TRANSIT_KIND_LABELS[kind]} ${id}`,
      kind,
      color: TRANSIT_LINE_COLORS[(id - 1) % TRANSIT_LINE_COLORS.length],
      stops: cleanStops,
      vehicleCount,
      monthlyRidership: 0,
      ticketRevenue: 0,
      upkeep: vehicleCount * TRANSIT_UPKEEP_PER_VEHICLE[kind],
      path: route.path,
      stopPathIdx: route.stopPathIdx,
      routeLength: Math.round(route.length * 10) / 10,
      routeRev: 1,
      ridershipHistory: [],
    };

    // Demiryolu döşenen karolarda imar kaldırılır (ray üzerine bina büyümez)
    if (kind === 'train') {
      const { w, zone, occ } = this.state.grid;
      for (let i = 0; i < route.path.length; i++) {
        const idx = route.path[i].y * w + route.path[i].x;
        if (occ[idx] < 0) zone[idx] = 0;
        fellForestAt(this.state.grid, idx);
      }
    }

    this.state.transitLines.push(line);
    recomputeCityFields(this.state);
    const openedKey =
      kind === 'train' && route.newTrackCells > 0
        ? 'sim.news.transitOpenedRail'
        : kind === 'tram' && route.newTrackCells > 0
          ? 'sim.news.transitOpenedTram'
          : 'sim.news.transitOpened';
    const lineRef =
      name && name.trim()
        ? line.name
        : ref('sim.transit.defaultLineName', { kind: ref(`sim.transit.kindLine.${kind}`), n: String(id) });
    this.pushCitizenPost(
      openedKey,
      { line: lineRef, stops: String(cleanStops.length), cells: String(route.newTrackCells) },
      'happy',
    );
    return { ok: true, cost, count: cleanStops.length, lineId: id, buildingId: id };
  }

  /** Hattaki araç sayısını değiştirir (bakım gideri araç sayısıyla ölçeklenir). */
  setTransitLineVehicles(id: number, count: number): ModernActionResult {
    const line = this.state.transitLines.find((l) => l.id === id);
    if (!line) return fail('sim.err.transit.lineNotFound');
    const next = clamp(Math.round(count), 1, TRANSIT_MAX_VEHICLES);
    if (next === line.vehicleCount) return { ok: true, cost: 0 };
    line.vehicleCount = next;
    line.upkeep = next * TRANSIT_UPKEEP_PER_VEHICLE[line.kind];
    recomputeCityFields(this.state);
    return { ok: true, cost: 0, count: next };
  }

  deleteTransitLine(id: number): ModernActionResult {
    const idx = this.state.transitLines.findIndex((l) => l.id === id);
    if (idx === -1) {
      return fail('sim.err.transit.deleteNotFound');
    }
    this.redoStack.length = 0;
    this.state.transitLines.splice(idx, 1);
    recomputeCityFields(this.state);
    return { ok: true, cost: 0 };
  }

  // --- Kavşak Düzenleyici (Aşama C) ---

  setIntersectionConfig(x: number, y: number, cfg: ModernIntersectionConfig): ModernActionResult {
    const gx = Math.round(x);
    const gy = Math.round(y);
    if (!this.isCellInBounds(gx, gy) || !this.isCellUnlocked(gx, gy)) {
      return fail('sim.err.junction.locked');
    }
    const idx = gy * this.state.grid.w + gx;
    if (this.state.grid.road[idx] === 0) {
      return fail('sim.err.junction.noRoad');
    }

    const key = `${gx},${gy}`;
    const prev = this.state.intersections[key];
    const cost = cfg.mode === 'roundabout' && prev?.mode !== 'roundabout' ? ROUNDABOUT_UPGRADE_COST : 0;
    if (cost > 0 && !this.state.options.unlimitedMoney && this.state.money < cost) {
      return fail('sim.err.noMoney.roundabout', { cost: cost }, cost);
    }

    this.redoStack.length = 0;
    if (cost > 0) this.spend(cost);
    const laneMode =
      cfg.laneMode === 'balanced' ||
      cfg.laneMode === 'thru_priority' ||
      cfg.laneMode === 'turn_priority'
        ? cfg.laneMode
        : undefined;
    this.state.intersections[key] = {
      mode: cfg.mode,
      greenSec: clamp(Math.round(cfg.greenSec ?? 30), 10, 60),
      ...(laneMode ? { laneMode } : {}),
    };
    recomputeCityFields(this.state);
    return { ok: true, cost };
  }

  // --- Mahalleler & 8 Özgün Politika (Aşama D) ---

  createDistrict(name?: string): ModernActionResult {
    // Kullanılmayan 1..255 kimliği bul
    const used = new Set(this.state.districts.map((d) => d.id));
    let id = this.state.nextDistrictId;
    while (id <= 255 && used.has(id)) id++;
    if (id > 255) {
      id = 1;
      while (id <= 255 && used.has(id)) id++;
    }
    if (id > 255) {
      return fail('sim.err.district.max');
    }
    this.state.nextDistrictId = id + 1;

    const anchor = this.state.externals.starterAnchor;
    const district: ModernDistrict = {
      id,
      name:
        (name && name.trim()) ||
        DISTRICT_DEFAULT_NAMES[(id - 1) % DISTRICT_DEFAULT_NAMES.length],
      color: DISTRICT_COLORS[(id - 1) % DISTRICT_COLORS.length],
      centerX: anchor.x,
      centerY: anchor.y,
      tileCount: 0,
      population: 0,
      policies: [],
      specialization: 'none',
    };
    this.state.districts.push(district);
    return { ok: true, cost: 0, districtId: id, buildingId: id };
  }

  paintDistrictCells(
    districtId: number,
    cells: ReadonlyArray<{ x: number; y: number }>,
  ): ModernActionResult {
    if (districtId !== 0 && !this.state.districts.some((d) => d.id === districtId)) {
      return fail('sim.err.district.selectedNotFound');
    }

    const { grid } = this.state;
    const { w, terrain, district } = grid;
    let painted = 0;
    const seen = new Set<number>();

    for (let i = 0; i < cells.length; i++) {
      const { x, y } = cells[i];
      if (!this.isCellInBounds(x, y) || !this.isCellUnlocked(x, y)) continue;
      const idx = y * w + x;
      if (seen.has(idx)) continue;
      seen.add(idx);
      if (districtId !== 0 && terrain[idx] === TERRAIN_WATER) continue;
      if (district[idx] !== districtId) {
        district[idx] = districtId;
        painted++;
      }
    }

    if (painted === 0) {
      return fail('sim.err.district.noCells');
    }

    this.redoStack.length = 0;
    this.recomputeDistrictStats();
    this.syncBuildingSpecializations();
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    return { ok: true, cost: 0, count: painted, districtId };
  }

  renameDistrict(districtId: number, name: string): ModernActionResult {
    const trimmed = name.trim();
    if (!trimmed) {
      return fail('sim.err.district.emptyName');
    }
    const d = this.state.districts.find((it) => it.id === districtId);
    if (!d) {
      return fail('sim.err.district.notFound');
    }
    d.name = trimmed.slice(0, 32);
    return { ok: true, cost: 0, districtId };
  }

  toggleDistrictPolicy(districtId: number, policyId: ModernPolicyId): ModernActionResult {
    if (!POLICY_CATALOG[policyId]) {
      return fail('sim.err.district.invalidPolicy');
    }
    const d = this.state.districts.find((it) => it.id === districtId);
    if (!d) {
      return fail('sim.err.district.notFound');
    }

    const pIdx = d.policies.indexOf(policyId);
    if (pIdx >= 0) {
      d.policies.splice(pIdx, 1);
    } else {
      d.policies.push(policyId);
    }

    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    return { ok: true, cost: 0, districtId };
  }

  setDistrictSpecialization(
    districtId: number,
    spec: ModernDistrictSpecialization,
  ): ModernActionResult {
    if (spec !== 'none' && !SPECIALIZATION_CATALOG[spec as ModernActiveSpecialization]) {
      return fail('sim.err.district.invalidSpec');
    }
    const d = this.state.districts.find((it) => it.id === districtId);
    if (!d) {
      return fail('sim.err.district.notFound');
    }

    d.specialization = spec;
    this.syncBuildingSpecializations();
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    if (spec !== 'none') {
      const def = SPECIALIZATION_CATALOG[spec as ModernActiveSpecialization];
      this.pushCitizenPost(
        'sim.news.districtSpec',
        { district: d.name, spec: catRef('spec', def.id), effect: catRef('spec', def.id, 'effectSummary') },
        'happy',
      );
    }
    return { ok: true, cost: 0, districtId };
  }

  private syncBuildingSpecializations(): void {
    const { grid, buildings } = this.state;
    const { w, h, district } = grid;
    buildDistrictSpecTable(this.state, scratchDailyDistrictSpecs);

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.zone === 'none') continue;
      const cx = Math.max(0, Math.min(w - 1, b.x + Math.floor(b.w / 2)));
      const cy = Math.max(0, Math.min(h - 1, b.y + Math.floor(b.h / 2)));
      const did = district[cy * w + cx];
      const spec = did > 0 ? scratchDailyDistrictSpecs[did] : 'none';
      if (spec !== 'none') {
        const specDef = SPECIALIZATION_CATALOG[spec as ModernActiveSpecialization];
        if (specDef && specDef.targetZones.includes(b.zone)) {
          b.specialization = spec;
          if (specDef.spriteOverride) {
            b.spriteOverride = specDef.spriteOverride;
          } else {
            delete b.spriteOverride;
          }
          continue;
        }
      }
      delete b.specialization;
      delete b.spriteOverride;
    }
  }

  deleteDistrict(districtId: number): ModernActionResult {
    const idx = this.state.districts.findIndex((d) => d.id === districtId);
    if (idx === -1) {
      return fail('sim.err.district.deleteNotFound');
    }
    this.state.districts.splice(idx, 1);
    const { district } = this.state.grid;
    for (let i = 0; i < district.length; i++) {
      if (district[i] === districtId) district[i] = 0;
    }
    this.redoStack.length = 0;
    this.recomputeDistrictStats();
    this.syncBuildingSpecializations();
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    return { ok: true, cost: 0 };
  }

  // --- Hava Durumu, Mevsimler & İsteğe Bağlı Afetler (Aşama E) ---

  setWeatherCondition(cond: ModernWeatherCondition | 'auto'): ModernActionResult {
    const wState = this.state.weather;
    if (cond === 'auto') {
      wState.locked = false;
      wState.season = seasonFromMonth(this.state.date.m);
      const bonuses = computeWeatherBonuses(wState.condition, this.state.activeDisaster);
      wState.windBonusPct = bonuses.windBonusPct;
      wState.heatingLoadPct = bonuses.heatingLoadPct;
      recomputePowerNetwork(this.state);
      return { ok: true, cost: 0 };
    }
    if (
      cond !== 'sunny' &&
      cond !== 'cloudy' &&
      cond !== 'rain' &&
      cond !== 'fog' &&
      cond !== 'snow'
    ) {
      return fail('sim.err.weather.invalid');
    }
    wState.condition = cond;
    wState.locked = true;
    const bonuses = computeWeatherBonuses(cond, this.state.activeDisaster);
    wState.windBonusPct = bonuses.windBonusPct;
    wState.heatingLoadPct = bonuses.heatingLoadPct;
    recomputePowerNetwork(this.state);
    recomputeWaterNetwork(this.state);
    this.checkUtilityDeficitPosts();
    return { ok: true, cost: 0 };
  }

  triggerDisaster(kind: ModernDisasterKind): ModernActionResult {
    const meta = DISASTER_META[kind];
    if (!meta) {
      return fail('sim.err.disaster.invalid');
    }

    // Etkilenen bölge merkezi: dolu binaların ağırlık merkezi veya başlangıç noktası
    let sumX = 0;
    let sumY = 0;
    let cnt = 0;
    for (let i = 0; i < this.state.buildings.length; i++) {
      const b = this.state.buildings[i];
      if (b.zone === 'none' || b.construction < 1) continue;
      sumX += b.x + b.w * 0.5;
      sumY += b.y + b.h * 0.5;
      cnt++;
    }
    const anchor = this.state.externals.starterAnchor;
    const centerX = cnt > 0 ? Math.round(sumX / cnt) : anchor.x;
    const centerY = cnt > 0 ? Math.round(sumY / cnt) : anchor.y;

    this.state.activeDisaster = {
      kind,
      name: meta.name,
      startedTick: this.state.tick,
      durationDays: meta.durationDays,
      remainingDays: meta.durationDays,
      centerX,
      centerY,
      radius: meta.radius,
      severity: meta.severity,
      recoveryPct: 0,
    };

    if (kind === 'storm' && !this.state.weather.locked) {
      this.state.weather.condition = 'rain';
    }
    const bonuses = computeWeatherBonuses(this.state.weather.condition, this.state.activeDisaster);
    this.state.weather.windBonusPct = bonuses.windBonusPct;
    this.state.weather.heatingLoadPct = bonuses.heatingLoadPct;

    this.pushCitizenPost(
      'sim.news.disasterAlert',
      { name: ref(`sim.disaster.${kind}.name`), text: ref(`sim.disaster.${kind}.announce`) },
      'angry',
    );
    recomputeAllNetworks(this.state);
    recomputeCityFields(this.state);
    this.checkUtilityDeficitPosts();
    return { ok: true, cost: 0 };
  }

  private rollSeasonalWeather(season: ModernSeason): ModernWeatherCondition {
    const r = this.rng.next();
    if (season === 'spring') {
      if (r < 0.45) return 'sunny';
      if (r < 0.65) return 'cloudy';
      if (r < 0.9) return 'rain';
      return 'fog';
    }
    if (season === 'summer') {
      if (r < 0.65) return 'sunny';
      if (r < 0.85) return 'cloudy';
      return 'rain';
    }
    if (season === 'autumn') {
      if (r < 0.3) return 'sunny';
      if (r < 0.55) return 'cloudy';
      if (r < 0.8) return 'rain';
      return 'fog';
    }
    // winter
    if (r < 0.3) return 'sunny';
    if (r < 0.5) return 'cloudy';
    if (r < 0.85) return 'snow';
    return 'fog';
  }

  private updateWeatherAndDisasters(): void {
    const s = this.state;
    const wState = s.weather;
    const nextSeason = seasonFromMonth(s.date.m);
    wState.season = nextSeason;

    const prevWind = wState.windBonusPct;
    const prevHeat = wState.heatingLoadPct;

    if (!wState.locked && s.tick > 0 && s.tick % 7 === 0) {
      if (s.activeDisaster?.kind === 'storm') {
        wState.condition = 'rain';
      } else {
        wState.condition = this.rollSeasonalWeather(nextSeason);
      }
    }

    // Aktif afet ilerlemesi ve itfaiye/sağlık kapsamıyla hızlı toparlanma
    if (s.activeDisaster) {
      const dis = s.activeDisaster;
      const { w, h, fireCov, healthCov } = s.grid;
      const cx = clamp(dis.centerX, 0, w - 1);
      const cy = clamp(dis.centerY, 0, h - 1);
      const cIdx = cy * w + cx;
      const avgEmergCov = (fireCov[cIdx] + healthCov[cIdx]) * 0.5;
      // Güçlü itfaiye/sağlık kapsamı toparlanmayı 2 kat hızlandırır
      const stepDecrement = avgEmergCov >= 85 ? 2 : 1;
      dis.remainingDays = Math.max(0, dis.remainingDays - stepDecrement);
      dis.recoveryPct = Math.min(
        100,
        Math.round(((dis.durationDays - dis.remainingDays) / Math.max(1, dis.durationDays)) * 100),
      );
      if (dis.remainingDays <= 0) {
        const finishedName: TParam = DISASTER_META[dis.kind]
          ? ref(`sim.disaster.${dis.kind}.name`)
          : dis.name;
        s.activeDisaster = null;
        this.networksDirty = true;
        this.fieldsDirty = true;
        this.pushCitizenPost('sim.news.disasterOver', { name: finishedName }, 'happy');
      }
    } else if (s.options.disasters && s.pop >= 150 && s.tick > 0 && s.tick % 45 === 0) {
      if (this.rng.chance(0.22)) {
        const pick: ModernDisasterKind =
          nextSeason === 'summer'
            ? 'heatwave'
            : nextSeason === 'winter' || nextSeason === 'autumn'
              ? 'storm'
              : this.rng.chance(0.5)
                ? 'quake'
                : 'storm';
        this.triggerDisaster(pick);
      }
    }

    const bonuses = computeWeatherBonuses(wState.condition, s.activeDisaster);
    wState.windBonusPct = bonuses.windBonusPct;
    wState.heatingLoadPct = bonuses.heatingLoadPct;
    if (wState.windBonusPct !== prevWind || wState.heatingLoadPct !== prevHeat) {
      this.networksDirty = true;
    }
  }

  private recomputeDistrictStats(): void {
    const districts = this.state.districts;
    if (districts.length === 0) return;

    const { w, h, district } = this.state.grid;
    const sumX = new Float64Array(256);
    const sumY = new Float64Array(256);
    const count = new Int32Array(256);
    const popByD = new Int32Array(256);

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const did = district[row + x];
        if (did > 0) {
          sumX[did] += x;
          sumY[did] += y;
          count[did]++;
        }
      }
    }

    for (let i = 0; i < this.state.buildings.length; i++) {
      const b = this.state.buildings[i];
      if (b.construction < 1 || b.occupants <= 0) continue;
      const cx = Math.min(w - 1, b.x + Math.floor(b.w / 2));
      const cy = Math.min(h - 1, b.y + Math.floor(b.h / 2));
      const did = district[cy * w + cx];
      if (did > 0) popByD[did] += b.occupants;
    }

    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      d.tileCount = count[d.id];
      d.population = popByD[d.id];
      if (count[d.id] > 0) {
        d.centerX = Math.round(sumX[d.id] / count[d.id]);
        d.centerY = Math.round(sumY[d.id] / count[d.id]);
      }
    }
  }

  setServiceBudget(key: ModernServiceBudgetKey, pct: number): ModernActionResult {
    const clamped = clamp(Math.round(pct), 50, 150);
    this.state.serviceBudgets[key] = clamped;
    if (key === 'power') {
      recomputePowerNetwork(this.state);
      recomputeWaterNetwork(this.state);
    } else if (key === 'water') {
      recomputeWaterNetwork(this.state);
    }
    recomputeCityFields(this.state);
    this.checkUtilityOutagePosts();
    return { ok: true, cost: 0 };
  }

  buyMapTile(tx: number, ty: number): ModernActionResult {
    const { tileCols, tileRows, unlockedTiles } = this.state.grid;
    if (tx < 0 || ty < 0 || tx >= tileCols || ty >= tileRows) {
      return fail('sim.err.tile.invalid');
    }
    const tidx = ty * tileCols + tx;
    if (unlockedTiles[tidx] === 1) {
      return fail('sim.err.tile.alreadyOpen');
    }

    // Bitişiklik kontrolü
    const adj =
      (tx > 0 && unlockedTiles[ty * tileCols + (tx - 1)] === 1) ||
      (tx + 1 < tileCols && unlockedTiles[ty * tileCols + (tx + 1)] === 1) ||
      (ty > 0 && unlockedTiles[(ty - 1) * tileCols + tx] === 1) ||
      (ty + 1 < tileRows && unlockedTiles[(ty + 1) * tileCols + tx] === 1);

    if (!adj) {
      return fail('sim.err.tile.notAdjacent');
    }

    if (!this.state.options.unlockAll && !this.state.options.unlockAllTiles && this.state.tilePurchaseCredits <= 0) {
      return fail('sim.err.tile.needMilestone');
    }

    const currentUnlocked = this.state.unlockedTiles.filter(Boolean).length;
    const cost = 12_000 + Math.max(0, currentUnlocked - 4) * 4_000;

    if (!this.state.options.unlimitedMoney && this.state.money < cost) {
      return fail('sim.err.noMoney.tile', { cost: cost }, cost);
    }

    this.redoStack.length = 0;
    this.spend(cost);
    unlockedTiles[tidx] = 1;
    this.state.unlockedTiles[tidx] = true;
    if (this.state.tilePurchaseCredits > 0) {
      this.state.tilePurchaseCredits--;
    }

    this.pushCitizenPost('sim.news.tileBought', undefined, 'happy');
    return { ok: true, cost };
  }

  setSpeed(speed: 0 | 1 | 2 | 3): void {
    this.state.speed = speed;
    this.state.paused = speed === 0;
  }

  togglePause(): void {
    this.state.paused = !this.state.paused;
    if (!this.state.paused && this.state.speed === 0) {
      this.state.speed = 1;
    }
  }

  // --- Simülasyon Döngüsü ---

  /** Bu oturumda biten, henüz oyuncuya bildirilmemiş hedefler. */
  private finishedGoals: ModernGoal[] = [];

  takeFinishedGoals(): ModernGoal[] {
    return this.finishedGoals.splice(0);
  }

  stepDay(): void {
    const s = this.state;
    s.tick++;

    // Takvim ilerlet (30 gün = 1 ay, 12 ay = 1 yıl)
    s.date.d++;
    let newMonth = false;
    if (s.date.d > DAYS_PER_MONTH) {
      s.date.d = 1;
      s.date.m++;
      newMonth = true;
      if (s.date.m > 12) {
        s.date.m = 1;
        s.date.y++;
      }
    }

    // 0. Mevsim, dinamik hava durumu ve aktif afet güncellemesi
    this.updateWeatherAndDisasters();

    // 0b. Yangın ve suç olayları (ekip sevki, hasar, yayılma)
    const events = stepEmergencies(s, this.emergencyHost);
    if (events.networks) this.networksDirty = true;
    if (events.fields) this.fieldsDirty = true;

    // 1. Yeni imar binası doğuşu (talebe göre günde en fazla 3 inşaat)
    this.trySpawnZonedBuildings();

    // 2. İnşaat ilerlemesi, doluluk, mutluluk ve seviye atlama
    this.updateBuildingsDaily();

    // 3. Şebeke ve alan güncellemesi (değişiklik olduysa periyodik veya aylık güncellenir;
    //    oyuncu komutları kendi içinde anında günceller!)
    if ((this.networksDirty && s.tick % 10 === 0) || (newMonth && (this.networksDirty || s.date.m % 3 === 1))) {
      recomputeAllNetworks(s);
      this.networksDirty = false;
    } else if (s.utilityDeficits?.power && s.tick % POWER_ROTATION_DAYS === 0) {
      // Dönüşümlü elektrik kesintisi: karanlık bölgeler birkaç günde bir yer değiştirir
      // (kayıtlı `utilityDeficits` bayrağına bağlı — kaydet/yükle determinizmi korunur)
      recomputePowerNetwork(s);
    }
    // Toplu taşıma hatları varsa yolcu/gelir her ay tazelenir
    if (newMonth && (this.fieldsDirty || s.date.m % 3 === 1 || s.transitLines.length > 0)) {
      recomputeCityFields(s);
      this.fieldsDirty = false;
    }

    // 3b. Su kirliliği: 10 günde bir yayılma, pompa girişi ve musluk suyu
    stepWaterQuality(s, this.waterHost);
    stepTaxi(s);

    // 4. Özet istatistikler, günlük eğitim mezuniyeti & RCI+O talebi
    this.recomputeAggregateStats();
    this.updateEducationDaily();
    this.recomputeDemands();
    this.checkMilestones();
    this.checkUtilityOutagePosts();

    // 5. Aylık bütçe ve geçmiş kaydı
    if (newMonth) {
      this.processMonthlyEconomy();
    }
    this.finishedGoals.push(...stepGoals(s, newMonth));

    s.rngState = this.rng.state;
  }

  private readonly emergencyHost: EmergencyHost = {
    removeBuilding: (id) => {
      this.removeBuildingById(id);
    },
    post: (key, params, mood, throttleKey) => {
      const p: TParams = {};
      if (params.bld) p.bld = catRef('bld', params.bld);
      if (params.crime !== undefined) p.crime = ref(`sim.em.crime.${params.crime}`);
      this.pushCitizenPost(key, p, mood, throttleKey, this.state.tick);
    },
  };

  private readonly waterHost = {
    post: (key: string, params: { pct: number }, mood: ModernMood, throttleKey: string): void => {
      this.pushCitizenPost(key, params, mood, throttleKey, this.state.tick);
    },
  };

  /** Seçilen binada hemen yangın/suç olayı başlatır (deneme ve testler için). */
  startIncident(kind: IncidentKind, buildingId: number): boolean {
    return forceIncident(this.state, kind, buildingId, this.emergencyHost) !== null;
  }

  stepDays(days: number): void {
    for (let i = 0; i < days; i++) {
      this.stepDay();
    }
  }

  stepMonths(months: number): void {
    this.stepDays(months * DAYS_PER_MONTH);
  }

  private getZoneDemand(zone: Exclude<ModernZoneType, 'none'>): number {
    const key = ZONE_CATALOG[zone].taxKey;
    return this.state.demand[key];
  }

  /** Boş imarlı karoları tarayıp büyümeyi neyin engellediğini özetler (UI uyarı şeridi için). */
  private computeZoneGrowth(): void {
    const s = this.state;
    const { zone, occ, powered, watered, sewaged } = s.grid;
    const g: ModernZoneGrowth = { empty: 0, ready: 0, noPower: 0, noWater: 0, noSewage: 0, lowDemand: [] };
    const seenKeys = new Set<string>();
    const cells = this.zonedCells;
    for (let i = 0; i < cells.length; i++) {
      const idx = cells[i];
      const zc = zone[idx];
      if (zc === 0 || occ[idx] >= 0) continue;
      g.empty++;
      const zType = ZONE_CODE_TO_TYPE[zc];
      if (zType !== 'none') seenKeys.add(ZONE_CATALOG[zType].taxKey);
      const p = powered[idx] !== 0;
      const wt = watered[idx] !== 0;
      if (!p) g.noPower++;
      if (!wt) g.noWater++;
      if (sewaged[idx] === 0) g.noSewage++;
      if (p && wt) g.ready++;
    }
    for (const k of seenKeys) {
      const key = k as 'res' | 'com' | 'ind' | 'office';
      if ((s.demand[key] ?? 0) < 18) g.lowDemand.push(key);
    }
    s.zoneGrowth = g;
  }

  private trySpawnZonedBuildings(): void {
    this.computeZoneGrowth();
    const candidates = this.zonedCells;
    if (candidates.length === 0) return;

    const { grid } = this.state;
    // Kanalizasyon bina kurulmasının ön şartı değildir: elektrik + su yeterlidir.
    // Kanalizasyonsuz binalar mutsuzluk ve uyarı alır, 1. seviyeden yukarı çıkamaz.
    const { w, h, zone, occ, powered, watered, road, terrain } = grid;
    const ruins = ruinCellSet(this.state);

    // En fazla 3 bina/gün doğuşu — hızlı ve canlı şehir büyümesi
    const maxSpawns = 3;
    let spawned = 0;
    const attempts = Math.min(24, candidates.length);

    for (let a = 0; a < attempts && spawned < maxSpawns; a++) {
      const idx = candidates[this.rng.int(0, candidates.length - 1)];
      if (occ[idx] >= 0) continue;
      const zCode = zone[idx];
      if (zCode === 0) continue;
      if (powered[idx] === 0 || watered[idx] === 0) continue;

      const zType = ZONE_CODE_TO_TYPE[zCode];
      if (zType === 'none') continue;
      const dem = this.getZoneDemand(zType);
      if (dem < 18) continue;
      if (!this.rng.chance(Math.min(0.88, dem / 95))) continue;

      const x = idx % w;
      const y = (idx - x) / w;

      const zDef = ZONE_CATALOG[zType];
      // Uygun ayak izi seç (büyük parselleri tercih eder, küçük boşluklara da sığar)
      const validSizes: Array<readonly [number, number]> = [];
      for (let si = 0; si < zDef.preferredFootprints.length; si++) {
        const [fw, fh] = zDef.preferredFootprints[si];
        if (x + fw > w || y + fh > h) continue;
        let fits = true;
        for (let dy = 0; dy < fh && fits; dy++) {
          const row = (y + dy) * w;
          for (let dx = 0; dx < fw; dx++) {
            const ci = row + x + dx;
            if (
              zone[ci] !== zCode ||
              occ[ci] >= 0 ||
              road[ci] > 0 ||
              terrain[ci] === TERRAIN_WATER ||
              powered[ci] === 0 ||
              watered[ci] === 0 ||
              (ruins !== null && ruins.has(ci))
            ) {
              fits = false;
              break;
            }
          }
        }
        if (fits) validSizes.push([fw, fh]);
      }

      if (validSizes.length === 0) continue;

      // İlk 2 uygun boyut arasından tohumlu seçimle organik sokak çeşitliliği oluştur
      const pickPool = Math.min(2, validSizes.length);
      const [bw, bh] = validSizes[this.rng.int(0, pickPool - 1)];
      // Çok eğimli parsellere kendiliğinden bina kurulmaz; makul eğimde taban ücretsiz düzlenir
      const growLevel = planFootprintLevel(grid, x, y, bw, bh);
      if (growLevel.relief > GROW_MAX_RELIEF) continue;
      for (let li = 0; li < growLevel.cells.length; li++) {
        grid.height[growLevel.cells[li]] = growLevel.target;
      }
      const bDef = getZonedBuildingDef(zType, 1);
      const id = this.state.nextBuildingId++;

      // Mahalle uzmanlaşması varsa yeni doğan binaya uygula
      let spawnSpec: ModernDistrictSpecialization | undefined;
      let spawnSprite: string | undefined;
      const spawnDid = grid.district[idx];
      if (spawnDid > 0) {
        const dObj = this.state.districts.find((it) => it.id === spawnDid);
        if (dObj && dObj.specialization && dObj.specialization !== 'none') {
          const sDef = SPECIALIZATION_CATALOG[dObj.specialization as ModernActiveSpecialization];
          if (sDef && sDef.targetZones.includes(zType)) {
            spawnSpec = dObj.specialization;
            spawnSprite = sDef.spriteOverride;
          }
        }
      }

      const newB: ModernBuilding = {
        id,
        defId: bDef.id,
        x,
        y,
        w: bw,
        h: bh,
        level: 1,
        zone: zType,
        occupants: 0,
        maxOccupants: this.computeScaledCap(bDef, bw, bh, 'occ'),
        workers: 0,
        maxWorkers: this.computeScaledCap(bDef, bw, bh, 'work'),
        construction: 0,
        powered: true,
        watered: true,
        sewaged: true,
        happiness: 72,
        alerts: [],
        variant: this.rng.int(0, 2),
        flipX: this.rng.chance(0.5),
        upgradeProgress: 0,
        abandonDays: 0,
        ...(spawnSpec ? { specialization: spawnSpec } : {}),
        ...(spawnSprite ? { spriteOverride: spawnSprite } : {}),
        waterPol: undefined,
        fireDamage: undefined,
      };

      for (let dy = 0; dy < bh; dy++) {
        const row = (y + dy) * w;
        for (let dx = 0; dx < bw; dx++) {
          occ[row + x + dx] = id;
        }
      }
      fellForestInRect(grid, x, y, bw, bh);

      this.state.buildings.push(newB);
      spawned++;
      this.networksDirty = true;
      this.fieldsDirty = true;
    }
  }

  private computeScaledCap(
    def: ModernBuildingDef,
    bw: number,
    bh: number,
    kind: 'occ' | 'work',
  ): number {
    const base = kind === 'occ' ? def.maxOccupants : def.maxWorkers;
    if (base <= 0) return 0;
    const baseArea = Math.max(1, def.w * def.h);
    const actualArea = Math.max(1, bw * bh);
    // Parsel alanı arttıkça kapasite belirgin biçimde artar
    const ratio = Math.pow(actualArea / baseArea, 0.72);
    return Math.max(2, Math.round(base * clamp(ratio, 0.7, 2.4)));
  }

  private refreshGarbageAlerts(): void {
    const s = this.state;
    const { buildings, grid, garbageCap, garbageUse } = s;
    const { w, h } = grid;
    const enoughPop = s.pop >= 120;
    const cityCovered = garbageCap > 0 && garbageCap >= garbageUse;
    const deficitRatio =
      garbageUse > 0 ? Math.max(0, (garbageUse - garbageCap) / Math.max(1, garbageUse)) : 0;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.zone === 'none' || b.construction < 1) {
        setAlert(b, 'garbage', false);
        continue;
      }
      if (!enoughPop || cityCovered) {
        setAlert(b, 'garbage', false);
        continue;
      }
      const cx = Math.min(w - 1, b.x + Math.floor(b.w / 2));
      const cy = Math.min(h - 1, b.y + Math.floor(b.h / 2));
      const gCov = getGarbageCoverageAt(cy * w + cx);
      const severe = deficitRatio >= 0.7 || (gCov === 0 && deficitRatio >= 0.45);
      setAlert(b, 'garbage', severe);
    }
  }

  private updateBuildingsDaily(): void {
    const s = this.state;
    const { buildings, grid, zoneTaxes, taxRates, garbageCap, garbageUse, educationStats } = s;
    const { w, pollution, noise, landValue, healthCov, fireCov, policeCov, eduCov } = grid;
    const enoughPopForGarbage = s.pop >= 120;
    const cityGarbageCovered = garbageCap > 0 && garbageCap >= garbageUse;
    const garbageDeficitRatio =
      garbageUse > 0 ? Math.max(0, (garbageUse - garbageCap) / Math.max(1, garbageUse)) : 0;

    const districtMasks = scratchDailyDistrictMasks;
    const hasPolicies = buildDistrictPolicyMasks(s, districtMasks);
    const hasSpecs = buildDistrictSpecTable(s, scratchDailyDistrictSpecs);
    const activeDis = s.activeDisaster;
    const educatedPool =
      (educationStats.highSchoolPct + educationStats.universityPct * 1.5) / 100;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      const def = BUILDING_CATALOG[b.defId];
      if (!def) continue;

      // İnşaat ilerlemesi (4 günde tamamlanır)
      if (b.construction < 1) {
        b.construction = Math.min(1, Number((b.construction + 0.25).toFixed(2)));
        if (b.construction >= 1) {
          this.networksDirty = true;
          this.fieldsDirty = true;
        }
        continue;
      }

      if (b.zone === 'none') continue;

      const cx = Math.min(w - 1, b.x + Math.floor(b.w / 2));
      const cy = Math.min(grid.h - 1, b.y + Math.floor(b.h / 2));
      const idx = cy * w + cx;

      const pol = Math.min(100, pollution[idx]);
      const noi = Math.min(100, noise[idx]);
      const lv = landValue[idx];
      // Kirli musluk suyu hastalık yapar: sağlık hizmetinin etkisi ve dolabilen konut azalır
      const sick = b.watered ? sickShare(b.waterPol ?? 0) : 0;
      const svcAvg = (healthCov[idx] * (1 - sick * 2) + fireCov[idx] + policeCov[idx] + eduCov[idx]) * 0.25;
      const taxKey = ZONE_CATALOG[b.zone].taxKey;
      const tax = zoneTaxes?.[b.zone] ?? taxRates[taxKey];
      const dMask = hasPolicies ? getBuildingDistrictMask(s, b, districtMasks) : 0;
      const specDef = hasSpecs ? getBuildingSpecializationDef(s, b, scratchDailyDistrictSpecs) : null;

      const utilitiesOk = b.powered && b.watered && b.sewaged;
      // Yerleşim için elektrik + su yeter; kanalizasyon seviye atlamak için gerekir.
      const basicUtilitiesOk = b.powered && b.watered;

      // Yüksek yoğunluk / yeni imar türü hızlı yerinde dönüşümü
      if (b.redevelopTargetZone) {
        if (b.redevelopTargetZone === b.zone) {
          delete b.redevelopTargetZone;
          delete b.redevelopDaysLeft;
        } else if (utilitiesOk) {
          const daysLeft = (b.redevelopDaysLeft ?? 15) - 1;
          if (daysLeft <= 0) {
            const targetZone = b.redevelopTargetZone;
            const nextDef = getZonedBuildingDef(targetZone, 1);
            b.zone = targetZone;
            b.level = 1;
            b.defId = nextDef.id;
            b.maxOccupants = this.computeScaledCap(nextDef, b.w, b.h, 'occ');
            b.maxWorkers = this.computeScaledCap(nextDef, b.w, b.h, 'work');
            b.occupants = Math.min(b.occupants, b.maxOccupants);
            b.workers = Math.min(b.workers, b.maxWorkers);
            b.construction = 0.25; // 3 günlük şantiye dönüşümü
            b.upgradeProgress = 0;
            b.abandonDays = 0;
            delete b.redevelopTargetZone;
            delete b.redevelopDaysLeft;

            const did = grid.district[idx];
            const dSpec = did > 0 ? scratchDailyDistrictSpecs[did] : 'none';
            const sDef =
              dSpec !== 'none'
                ? SPECIALIZATION_CATALOG[dSpec as ModernActiveSpecialization]
                : undefined;
            if (sDef && sDef.targetZones.includes(targetZone)) {
              b.specialization = dSpec;
              if (sDef.spriteOverride) b.spriteOverride = sDef.spriteOverride;
              else delete b.spriteOverride;
            } else {
              delete b.specialization;
              delete b.spriteOverride;
            }

            this.networksDirty = true;
            this.fieldsDirty = true;
            continue;
          } else {
            b.redevelopDaysLeft = daysLeft;
          }
        }
      }

      // Çevresel ve çöp uyarıları
      const isResidential = b.zone === 'res_low' || b.zone === 'res_high';
      setAlert(b, 'high_pollution', isResidential && pol >= 55);
      setAlert(b, 'high_noise', isResidential && noi >= 72);
      setAlert(b, 'high_tax', tax >= 14);
      setAlert(b, 'dirty_water', b.watered && (b.waterPol ?? 0) >= WATER_DIRTY);

      const gCov = getGarbageCoverageAt(idx);
      const localGarbageSevere =
        enoughPopForGarbage &&
        !cityGarbageCovered &&
        (garbageDeficitRatio >= 0.7 || (gCov === 0 && garbageDeficitRatio >= 0.45));
      setAlert(b, 'garbage', localGarbageSevere);

      // Eğitimli iş gücü ihtiyacı (S3+ ofisler)
      const needsEducated = b.zone === 'office' && b.level >= 3 && s.pop >= 300;
      setAlert(b, 'no_workers', needsEducated && s.educationRate < 25 && eduCov[idx] < 20);

      // Mutluluk hedefi (0..100)
      let targetHappy = 68;
      if (!b.powered) targetHappy -= 34;
      if (!b.watered) targetHappy -= 32;
      if (!b.sewaged) targetHappy -= 28;
      if (isResidential) {
        targetHappy -= pol * 0.35 + Math.max(0, noi - 25) * 0.16;
      } else if (b.zone === 'office') {
        targetHappy -= pol * 0.2;
      }
      targetHappy += (9 - tax) * 3.2;
      targetHappy += svcAvg * 0.16 + Math.min(20, lv * 0.12);
      if (localGarbageSevere) targetHappy -= 10;
      if (dMask & POL_GREEN_ROOFS) targetHappy += 6;
      if (specDef && specDef.happinessBonus !== 0) {
        targetHappy += specDef.happinessBonus;
      }
      if (activeDis) {
        const distDis = Math.hypot(cx - activeDis.centerX, cy - activeDis.centerY);
        if (distDis <= activeDis.radius) {
          const basePen =
            activeDis.kind === 'quake' ? 12 : activeDis.kind === 'heatwave' ? 8 : 6;
          const emergCov =
            activeDis.kind === 'heatwave'
              ? healthCov[idx]
              : activeDis.kind === 'storm'
                ? fireCov[idx]
                : (fireCov[idx] + healthCov[idx]) * 0.5;
          const mitigation = Math.min(0.65, (emergCov / 200) * 0.65);
          targetHappy -= basePen * (1 - mitigation);
        }
      }

      if (b.watered) targetHappy -= dirtyWaterPenalty(b);
      targetHappy -= emergencyHappinessPenalty(s.emergencies, b);

      const clampedTarget = clamp(Math.round(targetHappy), 5, 100);
      b.happiness = Math.round(b.happiness + (clampedTarget - b.happiness) * 0.22);
      setAlert(b, 'unhappy', b.happiness < 35);

      // Doluluk (sakin / çalışan) değişimi
      if (basicUtilitiesOk && b.happiness >= 30) {
        b.abandonDays = 0;
        if (b.maxOccupants > 0 && b.occupants < b.maxOccupants) {
          b.occupants = Math.min(b.maxOccupants, b.occupants + Math.max(1, Math.ceil(b.maxOccupants * 0.22)));
        }
        if (b.maxWorkers > 0 && b.workers < b.maxWorkers) {
          b.workers = Math.min(b.maxWorkers, b.workers + Math.max(1, Math.ceil(b.maxWorkers * 0.22)));
        }
      } else {
        b.abandonDays++;
        if (b.occupants > 0) {
          b.occupants = Math.max(0, b.occupants - Math.max(1, Math.ceil(b.maxOccupants * 0.12)));
        }
        if (b.workers > 0) {
          b.workers = Math.max(0, b.workers - Math.max(1, Math.ceil(b.maxWorkers * 0.12)));
        }
      }

      // Seviye atlama (Lv1 -> Lv5)
      if (utilitiesOk && b.level < 5 && b.happiness >= 55) {
        const nextLevel = b.level + 1;
        const lvNeed = nextLevel === 2 ? 30 : nextLevel === 3 ? 52 : nextLevel === 4 ? 78 : 108;
        const svcNeed = nextLevel === 2 ? 12 : nextLevel === 3 ? 34 : nextLevel === 4 ? 65 : 100;
        const happyNeed = nextLevel === 2 ? 58 : nextLevel === 3 ? 66 : nextLevel === 4 ? 74 : 82;

        if (b.happiness >= happyNeed && (lv >= lvNeed || svcAvg >= svcNeed)) {
          let speed = 0.65 + (b.happiness - happyNeed) * 0.04 + svcAvg * 0.008 + lv * 0.004;
          // S3–S5 ticaret ve ofisler eğitimli iş gücüyle çok daha hızlı gelişir!
          if (nextLevel >= 3 && (b.zone === 'office' || b.zone === 'com_low' || b.zone === 'com_high')) {
            const localEduBonus = (eduCov[idx] / 255) * 0.3;
            const eduFactor =
              b.zone === 'office'
                ? 0.65 + (educatedPool + localEduBonus) * 1.25
                : 0.8 + (educatedPool + localEduBonus) * 0.9;
            speed *= eduFactor;
            // S4–S5 Ofis ve Yüksek Ticaret yüksek üniversite mezuniyetinden +%20'ye kadar ek büyüme hızı kazanır!
            if (nextLevel >= 4 && (b.zone === 'office' || b.zone === 'com_high')) {
              const uniGrowthBonus = Math.min(0.2, (educationStats.universityPct / 40) * 0.2);
              speed *= 1 + uniGrowthBonus;
            }
          }
          // Akıllı Ev & Fiber politikası konut ve ofis seviye hızını +%25 artırır
          if (
            (dMask & POL_TECH_HOMES) &&
            (b.zone === 'res_low' || b.zone === 'res_high' || b.zone === 'office')
          ) {
            speed *= 1.25;
          }
          b.upgradeProgress += speed;
          if (b.upgradeProgress >= 100) {
            b.level = nextLevel;
            b.upgradeProgress = 0;
            const nextDef = getZonedBuildingDef(b.zone, nextLevel);
            b.defId = nextDef.id;
            b.maxOccupants = this.computeScaledCap(nextDef, b.w, b.h, 'occ');
            b.maxWorkers = this.computeScaledCap(nextDef, b.w, b.h, 'work');
            this.networksDirty = true;
            this.fieldsDirty = true;
          }
        }
      }
    }
  }

  private recomputeAggregateStats(): void {
    const s = this.state;
    let pop = 0;
    let jobs = 0;
    let happySum = 0;
    let happyWeight = 0;

    for (let i = 0; i < s.buildings.length; i++) {
      const b = s.buildings[i];
      if (b.construction < 1) continue;
      pop += b.occupants;
      jobs += b.workers;
      const weight = b.zone !== 'none' ? Math.max(1, b.occupants + b.workers) : 0;
      if (weight > 0) {
        happySum += b.happiness * weight;
        happyWeight += weight;
      }
    }

    s.pop = pop;
    s.jobs = jobs;
    const workforce = Math.round(pop * 0.62);
    s.employed = Math.min(workforce, jobs);
    s.unemployed = Math.max(0, workforce - s.employed);
    s.happiness = happyWeight > 0 ? Math.round(happySum / happyWeight) : 72;
    if (s.educationStats) {
      s.educationStats.unemploymentPct =
        workforce > 0 ? Math.min(100, Math.round((s.unemployed / workforce) * 100)) : 0;
    }
    recomputeTrafficStats(s, false);
  }

  private updateEducationDaily(): void {
    const s = this.state;
    const es = s.educationStats;
    if (!es) return;

    if (s.pop <= 0) {
      es.uneducatedPct = 100;
      es.primaryPct = 0;
      es.highSchoolPct = 0;
      es.universityPct = 0;
      es.unemploymentPct = 0;
      s.educationRate = 0;
      return;
    }

    // Her 3 oyun gününde bir İlkokul -> Lise -> Üniversite kademeli mezuniyet akışı
    if (s.tick % 3 !== 0) return;

    const targets = computeEducationTargets(s);

    const stepMetric = (cur: number, target: number, riseRatio: number): number => {
      if (cur < target) {
        return Math.min(target, cur + Math.max(1, Math.ceil((target - cur) * riseRatio)));
      }
      if (cur > target) {
        return Math.max(target, cur - 1);
      }
      return cur;
    };

    let nextPrimary = stepMetric(es.primaryPct, targets.targetPrimaryPct, 0.1);
    let nextHighSchool = stepMetric(es.highSchoolPct, targets.targetHighSchoolPct, 0.09);
    let nextUniversity = stepMetric(es.universityPct, targets.targetUniversityPct, 0.08);

    // Toplam kesinlikle 100'ü aşmasın
    if (nextUniversity + nextHighSchool > 100) {
      nextHighSchool = Math.max(0, 100 - nextUniversity);
    }
    if (nextUniversity + nextHighSchool + nextPrimary > 100) {
      nextPrimary = Math.max(0, 100 - nextUniversity - nextHighSchool);
    }

    es.universityPct = nextUniversity;
    es.highSchoolPct = nextHighSchool;
    es.primaryPct = nextPrimary;
    es.uneducatedPct = Math.max(0, 100 - nextUniversity - nextHighSchool - nextPrimary);

    const gradRate = Math.min(
      100,
      Math.round(nextPrimary * 0.6 + nextHighSchool * 0.85 + nextUniversity * 1.25),
    );
    s.educationRate = Math.max(targets.capEducationRate, gradRate);
  }

  private recomputeDemands(): void {
    const s = this.state;
    const taxFactor = (rate: number): number => (rate <= 9 ? (9 - rate) * 5 : (9 - rate) * 7.5);
    const happyAdj = (s.happiness - 55) * 0.5;
    const workforce = Math.round(s.pop * 0.62);
    const openJobs = s.jobs - workforce;

    // Konut talebi
    let resDem = 62 + happyAdj + taxFactor(s.taxRates.res);
    if (s.pop < 250) resDem += 18;
    if (openJobs > 0) resDem += Math.min(28, openJobs * 0.25);
    if (s.unemployed > Math.max(30, workforce * 0.22)) resDem -= 22;

    // Ticaret talebi
    const targetComJobs = Math.max(20, Math.round(s.pop * 0.28));
    let curComJobs = 0;
    let curIndJobs = 0;
    let curOfficeJobs = 0;
    for (let i = 0; i < s.buildings.length; i++) {
      const b = s.buildings[i];
      if (b.zone === 'com_low' || b.zone === 'com_high') curComJobs += b.maxWorkers;
      else if (b.zone === 'ind') curIndJobs += b.maxWorkers;
      else if (b.zone === 'office') curOfficeJobs += b.maxWorkers;
    }

    let comDem = 42 + (targetComJobs - curComJobs) * 0.7 + taxFactor(s.taxRates.com) + happyAdj * 0.4;
    if (s.pop < 150) comDem += 12;

    // Sanayi talebi
    const targetIndJobs = Math.max(30, Math.round(s.pop * 0.32));
    let indDem =
      48 +
      (targetIndJobs - curIndJobs) * 0.75 +
      Math.min(25, s.unemployed * 0.4) +
      taxFactor(s.taxRates.ind);

    // Ofis talebi
    const targetOffJobs = Math.round(s.pop * 0.22 * (s.educationRate / 100));
    const officeUnlocked = this.isMilestoneUnlocked(ZONE_CATALOG.office.unlockMilestone);
    let officeDem = officeUnlocked
      ? 26 + s.educationRate * 0.35 + (targetOffJobs - curOfficeJobs) * 0.6 + taxFactor(s.taxRates.office)
      : Math.min(20, s.educationRate * 0.25);

    s.demand = {
      res: clamp(Math.round(resDem), 0, 100),
      com: clamp(Math.round(comDem), 0, 100),
      ind: clamp(Math.round(indDem), 0, 100),
      office: clamp(Math.round(officeDem), 0, 100),
    };
  }

  private checkMilestones(): void {
    const s = this.state;
    if (s.options.unlockAll) return;
    while (s.milestoneIdx + 1 < MODERN_MILESTONES.length) {
      const nextIdx = s.milestoneIdx + 1;
      const next = MODERN_MILESTONES[nextIdx];
      if (!next || s.pop < next.pop) break;

      s.milestoneIdx = nextIdx;
      if (!s.options.unlimitedMoney) {
        s.money = Math.round(s.money + next.grant);
      }
      s.tilePurchaseCredits += next.tileGrants;
      // 10. ve son kilometre taşında (50.000 nüfus) kalan tüm 25 harita karesi açılır
      if (nextIdx === MODERN_MILESTONES.length - 1) {
        s.grid.unlockedTiles.fill(1);
        for (let ti = 0; ti < s.unlockedTiles.length; ti++) {
          s.unlockedTiles[ti] = true;
        }
      }
      this.pushCitizenPost(
        'sim.news.milestone',
        {
          name: catRef('ms', next.index),
          pop: next.pop,
          grant: next.grant,
          summary: catRef('ms', next.index, 'summary'),
        },
        'happy',
      );
    }
  }

  private checkUtilityDeficitPosts(): void {
    const s = this.state;
    if (s.powerUseMW > s.powerProdMW && s.powerUseMW > 0) {
      this.pushCitizenPost(
        'sim.warn.powerDeficit',
        { prod: String(Math.round(s.powerProdMW)), use: String(Math.round(s.powerUseMW)) },
        'angry',
        'power_deficit',
      );
    }
    if (s.waterUseM3 > s.waterProdM3 && s.waterUseM3 > 0) {
      this.pushCitizenPost(
        'sim.warn.waterDeficit',
        { prod: String(Math.round(s.waterProdM3)), use: String(Math.round(s.waterUseM3)) },
        'angry',
        'water_deficit',
      );
    }
    if (s.sewageUseM3 > s.sewageCapM3 && s.sewageUseM3 > 0) {
      this.pushCitizenPost(
        'sim.warn.sewageDeficit',
        { cap: String(Math.round(s.sewageCapM3)), use: String(Math.round(s.sewageUseM3)) },
        'angry',
        'sewage_deficit',
      );
    }
  }

  private checkUtilityOutagePosts(): void {
    const s = this.state;
    this.checkUtilityDeficitPosts();

    const hasPowerDeficit = s.powerUseMW > s.powerProdMW && s.powerUseMW > 0;
    const hasWaterDeficit = s.waterUseM3 > s.waterProdM3 && s.waterUseM3 > 0;
    const hasSewageDeficit = s.sewageUseM3 > s.sewageCapM3 && s.sewageUseM3 > 0;

    let noPower = 0;
    let noWater = 0;
    let noSewage = 0;

    for (let i = 0; i < s.buildings.length; i++) {
      const b = s.buildings[i];
      if (b.construction < 1) continue;
      if (b.alerts.includes('no_power')) noPower++;
      if (b.alerts.includes('no_water')) noWater++;
      if (b.alerts.includes('no_sewage')) noSewage++;
    }

    if (!hasPowerDeficit && noPower > 0) {
      this.pushCitizenPost('sim.warn.noPower', { n: String(noPower) }, 'angry', 'no_power');
    }
    if (!hasWaterDeficit && noWater > 0) {
      this.pushCitizenPost('sim.warn.noWater', { n: String(noWater) }, 'angry', 'no_water');
    }
    if (!hasSewageDeficit && noSewage > 0) {
      this.pushCitizenPost('sim.warn.noSewage', { n: String(noSewage) }, 'angry', 'no_sewage');
    }
  }

  private processMonthlyEconomy(): void {
    const s = this.state;
    let income = 0;
    let expense = 0;

    const districtMasks = scratchDailyDistrictMasks;
    const hasPolicies = buildDistrictPolicyMasks(s, districtMasks);
    const hasSpecs = buildDistrictSpecTable(s, scratchDailyDistrictSpecs);
    const buildingsPerDistrict = new Int32Array(256);
    const { w, h, district, occ, fertile, oil, ore } = s.grid;

    // 1. Bina vergi gelirleri ve kamu bakım giderleri
    for (let i = 0; i < s.buildings.length; i++) {
      const b = s.buildings[i];
      const def = BUILDING_CATALOG[b.defId];
      if (!def || b.construction < 1) continue;

      const cx = Math.min(w - 1, b.x + Math.floor(b.w / 2));
      const cy = Math.min(h - 1, b.y + Math.floor(b.h / 2));
      const cIdx = cy * w + cx;
      const did = district[cIdx];
      if (did > 0) buildingsPerDistrict[did]++;

      if (b.zone !== 'none') {
        const taxKey = ZONE_CATALOG[b.zone].taxKey;
        const rate = s.zoneTaxes?.[b.zone] ?? s.taxRates[taxKey];
        const occRatio =
          b.maxOccupants > 0
            ? b.occupants / b.maxOccupants
            : b.maxWorkers > 0
              ? b.workers / b.maxWorkers
              : 1;
        const areaFactor = getBuildingAreaFactor(b);
        let bTax = def.taxBase * areaFactor * Math.max(0.25, occRatio) * (rate / 9);
        // Yüksek üniversite mezuniyet oranı Ofis ve Yüksek Ticaret vergi verimini +%20'ye kadar artırır
        if (b.zone === 'office' || b.zone === 'com_high') {
          const uniPct = s.educationStats?.universityPct ?? 0;
          if (uniPct > 0) {
            const uniTaxBonus = Math.min(0.2, (uniPct / 40) * 0.2);
            bTax *= 1 + uniTaxBonus;
          }
        }
        if (hasPolicies && did > 0 && (b.zone === 'com_low' || b.zone === 'com_high')) {
          if (districtMasks[did] & POL_SMALL_BUSINESS) {
            bTax *= 1.15;
          }
          if (districtMasks[did] & POL_NIGHT_ECONOMY) {
            bTax *= 1.2;
          }
        }
        if (hasSpecs) {
          const specDef = getBuildingSpecializationDef(s, b, scratchDailyDistrictSpecs);
          if (specDef) {
            let mult = specDef.taxMult;
            if (specDef.id === 'agriculture' && fertile[cIdx] >= 80) mult += 0.13;
            else if (specDef.id === 'forestry') mult += 0.1 * timberSupply(s.grid, b);
            else if (specDef.id === 'oil' && oil[cIdx] >= 60) mult += 0.15;
            else if (specDef.id === 'ore' && ore[cIdx] >= 60) mult += 0.15;
            bTax *= mult;
          }
        }
        income += bTax;
      } else {
        if (def.upkeep > 0) {
          const budgetPct = def.budgetKey ? (s.serviceBudgets[def.budgetKey] ?? 100) : 100;
          expense += def.upkeep * (budgetPct / 100);
        }
        if (def.tourismBonus && b.powered && b.watered && b.sewaged) {
          income += def.tourismBonus * (1 + Math.min(2.5, s.pop / 1000)) * 12;
        }
      }
    }

    // 2. Toplu taşıma hat bilet gelirleri ve hat bakım giderleri
    const transitBudgetMult = Math.max(0.5, Math.min(1.5, (s.serviceBudgets.transit ?? 100) / 100));
    if (s.transitLines && s.transitLines.length > 0) {
      for (let i = 0; i < s.transitLines.length; i++) {
        const line = s.transitLines[i];
        income += line.ticketRevenue;
        expense += line.upkeep * transitBudgetMult;
        const hist = line.ridershipHistory ?? (line.ridershipHistory = []);
        hist.push(line.monthlyRidership);
        if (hist.length > 12) hist.splice(0, hist.length - 12);
      }
    }

    // 2b. Taksi: ücret geliri ve filo gideri (durağın bina bakımı 1. adımda düşüldü)
    const taxi = closeTaxiMonth(s);
    income += taxi.income;
    expense += taxi.expense;

    // 3. Mahalle politika giderleri
    if (s.districts && s.districts.length > 0) {
      for (let i = 0; i < s.districts.length; i++) {
        const d = s.districts[i];
        const bCount = buildingsPerDistrict[d.id];
        if (bCount <= 0 || d.policies.length === 0) continue;
        for (let pi = 0; pi < d.policies.length; pi++) {
          const pDef = POLICY_CATALOG[d.policies[pi]];
          if (pDef) expense += pDef.monthlyCostPerBuilding * bCount;
        }
      }
      this.recomputeDistrictStats();
    }

    // 4. Yol, elektrik hattı ve boru hattı bakımı
    const { road, powerLine, pipe } = s.grid;
    for (let i = 0; i < road.length; i++) {
      if (road[i] > 0) {
        // Köprü / viyadük / tünel karoları ve katlı kesişimin ikinci yolu daha yüksek bakım ister
        expense += roadCellUpkeep(s.grid, i);
      }
      if (powerLine[i] === 1 && occ[i] < 0) {
        expense += POWER_LINE_UPKEEP_PER_CELL * 0.25;
      }
      if (pipe[i] === 1) expense += PIPE_UPKEEP_PER_CELL;
    }

    // 5. Aktif belediye kredilerinin aylık taksitleri
    if (s.loans && s.loans.length > 0) {
      for (let i = s.loans.length - 1; i >= 0; i--) {
        const loan = s.loans[i];
        if (!loan.active || loan.monthsRemaining <= 0) {
          s.loans.splice(i, 1);
          continue;
        }
        expense += loan.monthlyPayment;
        const monthlyInterest = loan.remainingPrincipal * (loan.annualInterestPct / 100 / 12);
        const principalPaid = Math.max(0, loan.monthlyPayment - monthlyInterest);
        loan.remainingPrincipal = Math.max(0, Math.round(loan.remainingPrincipal - principalPaid));
        loan.monthsRemaining = Math.max(0, loan.monthsRemaining - 1);
        if (loan.monthsRemaining <= 0 || loan.remainingPrincipal <= 0) {
          loan.active = false;
          loan.remainingPrincipal = 0;
          s.loans.splice(i, 1);
        }
      }
    }

    const roundInc = Math.round(income);
    const roundExp = Math.round(expense);
    const net = roundInc - roundExp;

    s.lastMonthlyIncome = roundInc;
    s.lastMonthlyExpense = roundExp;
    s.netMonthly = net;

    if (!s.options.unlimitedMoney) {
      s.money = Math.round(s.money + net);
    }

    s.history.push({
      month: s.history.length + 1,
      year: s.date.y,
      monthOfYear: s.date.m,
      pop: s.pop,
      money: s.money,
      income: roundInc,
      expense: roundExp,
    });
    if (s.history.length > 120) {
      s.history.shift();
    }

    const label = `${MONTH_LABELS_TR[(s.date.m - 1) % 12]} ${s.date.y}`;
    s.financeHistory.push({
      label,
      month: s.date.m,
      year: s.date.y,
      income: roundInc,
      expense: roundExp,
      net,
      population: s.pop,
      happiness: s.happiness,
      trafficFlow: s.trafficStats?.flowPct ?? 100,
    });
    if (s.financeHistory.length > 24) {
      s.financeHistory.shift();
    }

    rollEmergencyMonth(s);

    // Mutlu büyüyen şehir için periyodik olumlu vatandaş paylaşımı
    if (s.pop >= 100 && s.happiness >= 75 && s.history.length % 4 === 0) {
      this.pushCitizenPost('sim.news.happyGrowth', { city: s.cityName }, 'happy', 'happy_growth');
    }
  }

  // --- Serileştirme & Ayrı Kayıt (kentora_v1) ---

  serialize(): string {
    const s = this.state;
    const g = s.grid;
    const payload = {
      mode: 'modern' as const,
      version: 1 as const,
      mapId: s.mapId,
      ...(s.customMapId ? { customMapId: s.customMapId } : {}),
      cityName: s.cityName,
      seed: s.seed,
      rngState: this.rng.state,
      options: s.options,
      date: s.date,
      tick: s.tick,
      speed: s.speed,
      paused: s.paused,
      money: s.money,
      netMonthly: s.netMonthly,
      lastMonthlyIncome: s.lastMonthlyIncome,
      lastMonthlyExpense: s.lastMonthlyExpense,
      pop: s.pop,
      jobs: s.jobs,
      employed: s.employed,
      unemployed: s.unemployed,
      happiness: s.happiness,
      landValueAvg: s.landValueAvg,
      educationRate: s.educationRate,
      educationStats: s.educationStats,
      demand: s.demand,
      powerProdMW: s.powerProdMW,
      powerUseMW: s.powerUseMW,
      waterProdM3: s.waterProdM3,
      waterUseM3: s.waterUseM3,
      sewageCapM3: s.sewageCapM3,
      sewageUseM3: s.sewageUseM3,
      garbageCap: s.garbageCap,
      garbageUse: s.garbageUse,
      taxRates: s.taxRates,
      zoneTaxes: s.zoneTaxes,
      serviceBudgets: s.serviceBudgets,
      loans: s.loans,
      financeHistory: s.financeHistory,
      transitLines: s.transitLines,
      nextTransitLineId: s.nextTransitLineId,
      transitTransfers: s.transitTransfers,
      intersections: s.intersections,
      trafficStats: s.trafficStats,
      districts: s.districts,
      nextDistrictId: s.nextDistrictId,
      externals: s.externals,
      buildings: s.buildings,
      nextBuildingId: s.nextBuildingId,
      curves: s.curves,
      nextCurveId: s.nextCurveId,
      unlockedTiles: s.unlockedTiles,
      tilePurchaseCredits: s.tilePurchaseCredits,
      milestoneIdx: s.milestoneIdx,
      citizenFeed: s.citizenFeed,
      nextFeedId: s.nextFeedId,
      history: s.history,
      lastAlertFeedDay: s.lastAlertFeedDay,
      weather: s.weather,
      activeDisaster: s.activeDisaster,
      utilityDeficits: s.utilityDeficits,
      goals: s.goals,
      tutorial: s.tutorial,
      emergencies: s.emergencies,
      taxi: s.taxi,
      waterQuality: s.waterQuality
        ? { ...s.waterQuality, pol: uint8ToBase64(s.waterQuality.pol) }
        : undefined,
      grid: {
        w: g.w,
        h: g.h,
        tileCols: g.tileCols,
        tileRows: g.tileRows,
        tileSize: g.tileSize,
        unlockedTiles: uint8ToBase64(g.unlockedTiles),
        terrain: uint8ToBase64(g.terrain),
        height: uint8ToBase64(g.height),
        wind: uint8ToBase64(g.wind),
        oil: uint8ToBase64(g.oil),
        ore: uint8ToBase64(g.ore),
        fertile: uint8ToBase64(g.fertile),
        road: uint8ToBase64(g.road),
        roadDir: uint8ToBase64(g.roadDir),
        roadElev: uint8ToBase64(g.roadElev),
        roadX: uint8ToBase64(g.roadX),
        roadXMeta: uint8ToBase64(g.roadXMeta),
        zone: uint8ToBase64(g.zone),
        powerLine: uint8ToBase64(g.powerLine),
        pipe: uint8ToBase64(g.pipe),
        powered: uint8ToBase64(g.powered),
        watered: uint8ToBase64(g.watered),
        sewaged: uint8ToBase64(g.sewaged),
        traffic: uint8ToBase64(g.traffic),
        pollution: uint8ToBase64(g.pollution),
        noise: uint8ToBase64(g.noise),
        landValue: uint8ToBase64(g.landValue),
        district: uint8ToBase64(g.district),
        healthCov: uint8ToBase64(g.healthCov),
        fireCov: uint8ToBase64(g.fireCov),
        policeCov: uint8ToBase64(g.policeCov),
        eduCov: uint8ToBase64(g.eduCov),
        occ: int32ToBase64(g.occ),
      },
    };
    return JSON.stringify(payload);
  }

  static fromJSON(raw: string): ModernGame {
    const data = JSON.parse(raw);
    if (!data || data.mode !== 'modern' || data.version !== 1) {
      throw new Error('Geçersiz veya uyumsuz Kentora kayıt verisi.');
    }

    const gd = data.grid;
    const len = gd.w * gd.h;
    const tileLen = gd.tileCols * gd.tileRows;
    const grid = createEmptyModernGrid(false);
    grid.w = gd.w;
    grid.h = gd.h;
    grid.tileCols = gd.tileCols;
    grid.tileRows = gd.tileRows;
    grid.tileSize = gd.tileSize;
    grid.unlockedTiles = base64ToUint8(gd.unlockedTiles, tileLen);
    grid.terrain = base64ToUint8(gd.terrain, len);
    grid.height = base64ToUint8(gd.height, len);
    grid.wind = base64ToUint8(gd.wind, len);
    grid.oil = base64ToUint8(gd.oil, len);
    grid.ore = base64ToUint8(gd.ore, len);
    grid.fertile = base64ToUint8(gd.fertile, len);
    grid.road = base64ToUint8(gd.road, len);
    grid.roadDir = base64ToUint8(gd.roadDir, len);
    grid.roadElev = gd.roadElev ? base64ToUint8(gd.roadElev, len) : new Uint8Array(len);
    grid.roadX = gd.roadX ? base64ToUint8(gd.roadX, len) : new Uint8Array(len);
    grid.roadXMeta = gd.roadXMeta ? base64ToUint8(gd.roadXMeta, len) : new Uint8Array(len);
    grid.zone = base64ToUint8(gd.zone, len);
    grid.powerLine = base64ToUint8(gd.powerLine, len);
    grid.pipe = base64ToUint8(gd.pipe, len);
    grid.powered = base64ToUint8(gd.powered, len);
    grid.watered = base64ToUint8(gd.watered, len);
    grid.sewaged = base64ToUint8(gd.sewaged, len);
    grid.traffic = base64ToUint8(gd.traffic, len);
    grid.pollution = base64ToUint8(gd.pollution, len);
    grid.noise = base64ToUint8(gd.noise, len);
    for (let i = 0; i < len; i++) {
      if (grid.pollution[i] > 100) grid.pollution[i] = 100;
      if (grid.noise[i] > 100) grid.noise[i] = 100;
    }
    grid.landValue = base64ToUint8(gd.landValue, len);
    grid.district = gd.district ? base64ToUint8(gd.district, len) : new Uint8Array(len);
    grid.healthCov = base64ToUint8(gd.healthCov, len);
    grid.fireCov = base64ToUint8(gd.fireCov, len);
    grid.policeCov = base64ToUint8(gd.policeCov, len);
    grid.eduCov = base64ToUint8(gd.eduCov, len);
    grid.occ = base64ToInt32(gd.occ, len);

    const taxRates = data.taxRates ?? { res: 9, com: 9, ind: 9, office: 9 };
    const zoneTaxes: Record<ModernDetailedTaxZoneKey, number> = data.zoneTaxes ?? {
      res_low: taxRates.res ?? 9,
      res_high: taxRates.res ?? 9,
      com_low: taxRates.com ?? 9,
      com_high: taxRates.com ?? 9,
      ind: taxRates.ind ?? 9,
      office: taxRates.office ?? 9,
    };
    const rawBudgets = data.serviceBudgets ?? {};
    const serviceBudgets: Record<ModernServiceBudgetKey, number> = {
      power: rawBudgets.power ?? 100,
      water: rawBudgets.water ?? 100,
      health: rawBudgets.health ?? 100,
      fire: rawBudgets.fire ?? 100,
      police: rawBudgets.police ?? 100,
      education: rawBudgets.education ?? 100,
      garbage: rawBudgets.garbage ?? 100,
      parks: rawBudgets.parks ?? 100,
      transit: rawBudgets.transit ?? 100,
    };

    const hist: Array<{ pop?: number }> = Array.isArray(data.history) ? data.history : [];
    let maxSeenPop = data.pop ?? 0;
    for (let i = 0; i < hist.length; i++) {
      if ((hist[i].pop ?? 0) > maxSeenPop) maxSeenPop = hist[i].pop ?? 0;
    }
    let safeMilestoneIdx: number = typeof data.milestoneIdx === 'number' ? data.milestoneIdx : -1;
    if (!data.options?.unlockAll) {
      safeMilestoneIdx = Math.min(safeMilestoneIdx, MODERN_MILESTONES.length - 1);
      while (safeMilestoneIdx >= 0 && MODERN_MILESTONES[safeMilestoneIdx].pop > maxSeenPop) {
        safeMilestoneIdx--;
      }
    }

    const districts: ModernDistrict[] = Array.isArray(data.districts)
      ? data.districts.map((d: ModernDistrict) => ({
          ...d,
          policies: Array.isArray(d.policies) ? d.policies : [],
          specialization: d.specialization ?? 'none',
        }))
      : [];

    const fallbackSeason = seasonFromMonth(data.date?.m ?? 1);
    const weather: ModernWeatherState = data.weather
      ? {
          season: data.weather.season ?? fallbackSeason,
          condition: data.weather.condition ?? 'sunny',
          locked: Boolean(data.weather.locked),
          windBonusPct: typeof data.weather.windBonusPct === 'number' ? data.weather.windBonusPct : 0,
          heatingLoadPct:
            typeof data.weather.heatingLoadPct === 'number' ? data.weather.heatingLoadPct : 0,
        }
      : {
          season: fallbackSeason,
          condition: 'sunny',
          locked: false,
          windBonusPct: 0,
          heatingLoadPct: 0,
        };

    const state: ModernCityState = {
      mode: 'modern',
      version: 1,
      mapId: data.mapId,
      ...(typeof data.customMapId === 'string' ? { customMapId: data.customMapId } : {}),
      cityName: data.cityName,
      seed: data.seed,
      rngState: data.rngState,
      options: data.options,
      date: data.date,
      tick: data.tick,
      speed: data.speed,
      paused: data.paused,
      money: data.money,
      netMonthly: data.netMonthly,
      lastMonthlyIncome: data.lastMonthlyIncome,
      lastMonthlyExpense: data.lastMonthlyExpense,
      pop: data.pop,
      jobs: data.jobs,
      employed: data.employed,
      unemployed: data.unemployed,
      happiness: data.happiness,
      landValueAvg: data.landValueAvg,
      educationRate: data.educationRate,
      educationStats: data.educationStats ?? {
        uneducatedPct: 100,
        primaryPct: 0,
        highSchoolPct: 0,
        universityPct: 0,
        unemploymentPct: 0,
      },
      demand: data.demand,
      powerProdMW: data.powerProdMW,
      powerUseMW: data.powerUseMW,
      waterProdM3: data.waterProdM3,
      waterUseM3: data.waterUseM3,
      sewageCapM3: data.sewageCapM3,
      sewageUseM3: data.sewageUseM3,
      garbageCap: data.garbageCap,
      garbageUse: data.garbageUse,
      taxRates,
      zoneTaxes,
      serviceBudgets,
      loans: Array.isArray(data.loans) ? data.loans : [],
      financeHistory: Array.isArray(data.financeHistory) ? data.financeHistory : [],
      transitLines: Array.isArray(data.transitLines) ? data.transitLines : [],
      nextTransitLineId: typeof data.nextTransitLineId === 'number' ? data.nextTransitLineId : 1,
      transitTransfers:
        data.transitTransfers && Array.isArray(data.transitTransfers.hubCells)
          ? {
              totalRiders:
                typeof data.transitTransfers.totalRiders === 'number'
                  ? data.transitTransfers.totalRiders
                  : 0,
              hubCells: data.transitTransfers.hubCells,
            }
          : { totalRiders: 0, hubCells: [] },
      intersections: data.intersections ?? {},
      trafficStats: data.trafficStats ?? {
        flowPct: 100,
        activeCars: 0,
        activeTrucks: 0,
        activeTransit: 0,
        activeEmergency: 0,
        congestedTiles: 0,
      },
      districts,
      nextDistrictId: typeof data.nextDistrictId === 'number' ? data.nextDistrictId : 1,
      grid,
      externals: data.externals,
      buildings: data.buildings,
      nextBuildingId: data.nextBuildingId,
      curves: data.curves,
      nextCurveId: data.nextCurveId,
      unlockedTiles: Array.from(grid.unlockedTiles, (v) => v === 1),
      tilePurchaseCredits: data.tilePurchaseCredits,
      milestoneIdx: safeMilestoneIdx,
      citizenFeed: data.citizenFeed,
      nextFeedId: data.nextFeedId,
      history: data.history,
      lastAlertFeedDay: data.lastAlertFeedDay ?? {},
      weather,
      activeDisaster: data.activeDisaster ?? null,
      goals: readGoals(data.goals),
      tutorial: readTutorial(data.tutorial),
      emergencies: hydrateEmergencyState(data.emergencies),
      taxi: hydrateTaxi(data.taxi),
      waterQuality:
        typeof data.waterQuality?.pol === 'string'
          ? { ...data.waterQuality, pol: base64ToUint8(data.waterQuality.pol, len) }
          : undefined,
      utilityDeficits: data.utilityDeficits ?? {
        power: (data.powerUseMW ?? 0) > (data.powerProdMW ?? 0) && (data.powerUseMW ?? 0) > 0,
        water: (data.waterUseM3 ?? 0) > (data.waterProdM3 ?? 0) && (data.waterUseM3 ?? 0) > 0,
        sewage: (data.sewageUseM3 ?? 0) > (data.sewageCapM3 ?? 0) && (data.sewageUseM3 ?? 0) > 0,
        powerShortfallMW:
          (data.powerUseMW ?? 0) > (data.powerProdMW ?? 0)
            ? Number(((data.powerUseMW ?? 0) - (data.powerProdMW ?? 0)).toFixed(1))
            : 0,
        waterShortfallM3: Math.max(0, (data.waterUseM3 ?? 0) - (data.waterProdM3 ?? 0)),
        sewageShortfallM3: Math.max(0, (data.sewageUseM3 ?? 0) - (data.sewageCapM3 ?? 0)),
      },
    };

    // Eski kayıtlar: güzergâhı olmayan hatlara yol/ray/su üzerinden güzergâh hesapla
    if (state.transitLines.some((l) => !l.path)) {
      refreshTransitRoutes(state);
    }
    return new ModernGame(state);
  }

  save(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      localStorage.setItem(MODERN_SAVE_KEY, this.serialize());
      return true;
    } catch {
      return false;
    }
  }

  static hasSave(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      return localStorage.getItem(MODERN_SAVE_KEY) !== null;
    } catch {
      return false;
    }
  }

  static load(): ModernGame | null {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(MODERN_SAVE_KEY);
      if (!raw) return null;
      return ModernGame.fromJSON(raw);
    } catch {
      return null;
    }
  }

  static clearSave(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.removeItem(MODERN_SAVE_KEY);
    } catch {
      // yok say
    }
  }
}
