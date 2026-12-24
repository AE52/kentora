// Kentora — Saf ve deterministik veri modeli.

import type { TMsg } from '../i18n/i18n';
import type { ModernTutorialState } from '../tutorial/tutorial';
import type { ModernGoalsState } from './goals';
import type { IncidentKind, ModernEmergencyState } from './emergencies';
import type { ModernTaxiState } from './taxi';
import type { ModernWaterQuality } from './waterQuality';

export type ModernMapId = 'marmar_koyu' | 'dicleyaka' | 'bozdag';

export type ModernRoadType =
  | 'road_2l'
  | 'road_2l_oneway'
  | 'road_4l_tree'
  | 'road_6l'
  | 'highway'
  | 'highway_ramp';

/** Kot kodu: 0 zemin, 1 = +1, 2 = −1 tünel, 3 = +2, 4 = +3, 5 = +4 (bkz. sim/roadElevation.ts). */
export type ModernRoadElevation = 0 | 1 | 2 | 3 | 4 | 5;

/** Oyuncu yol inşa seçenekleri: hedef kot (−1..+4) ve otomatik köprü/viyadük/rampa planlaması. */
export interface ModernRoadBuildOptions {
  level: number;
  auto?: boolean;
}

export const ROAD_ELEV_GROUND: ModernRoadElevation = 0;
export const ROAD_ELEV_VIADUCT: ModernRoadElevation = 1;
export const ROAD_ELEV_TUNNEL: ModernRoadElevation = 2;

export type ModernZoneType =
  | 'none'
  | 'res_low'
  | 'res_high'
  | 'com_low'
  | 'com_high'
  | 'ind'
  | 'office';

export type ModernTerrain = 'grass' | 'sand' | 'water' | 'rock' | 'forest';

export type ModernOverlay =
  | 'none'
  | 'power'
  | 'water'
  | 'traffic'
  | 'land_value'
  | 'pollution'
  | 'water_pollution'
  | 'noise'
  | 'wind'
  | 'resources'
  | 'health'
  | 'fire'
  | 'police'
  | 'education'
  | 'transit';

export type ModernAlertKind =
  | 'no_power'
  | 'no_water'
  | 'no_sewage'
  | 'no_road'
  | 'high_pollution'
  | 'high_noise'
  | 'no_workers'
  | 'no_customers'
  | 'high_tax'
  | 'garbage'
  | 'unhappy'
  | 'dirty_water'
  | IncidentKind;

export type ModernTaxZoneKey = 'res' | 'com' | 'ind' | 'office';

export type ModernDetailedTaxZoneKey = Exclude<ModernZoneType, 'none'>;

export type ModernServiceBudgetKey =
  | 'power'
  | 'water'
  | 'health'
  | 'fire'
  | 'police'
  | 'education'
  | 'garbage'
  | 'parks'
  | 'transit';

export type ModernBuildingCategory =
  | 'zone'
  | 'power'
  | 'water'
  | 'sewage'
  | 'health'
  | 'fire'
  | 'police'
  | 'education'
  | 'garbage'
  | 'park'
  | 'transit';

export type ModernEducationLevel = 'primary' | 'high_school' | 'university' | 'library';

export type ModernLoanId = 'loan_short' | 'loan_infra' | 'loan_metro';

export type ModernTransitKind = 'bus' | 'tram' | 'metro' | 'train' | 'ferry';

export type ModernIntersectionMode = 'signal' | 'priority' | 'roundabout';

export type ModernIntersectionLaneMode = 'balanced' | 'thru_priority' | 'turn_priority';

export type ModernDistrictSpecialization =
  | 'none'
  | 'agriculture'
  | 'forestry'
  | 'oil'
  | 'ore'
  | 'tourism'
  | 'leisure'
  | 'eco_res';

export type ModernTerraformMode = 'raise' | 'lower' | 'level' | 'slope' | 'smooth' | 'trees' | 'clear_trees';

export type ModernSeason = 'spring' | 'summer' | 'autumn' | 'winter';

export type ModernWeatherCondition = 'sunny' | 'cloudy' | 'rain' | 'fog' | 'snow';

export type ModernDisasterKind = 'heatwave' | 'storm' | 'quake';

export type ModernPolicyId =
  | 'smart_meter'
  | 'water_saving'
  | 'heavy_traffic_ban'
  | 'free_transit'
  | 'zero_waste'
  | 'clean_air'
  | 'small_business'
  | 'green_roofs'
  | 'tech_homes'
  | 'night_economy';

export type ModernMood = 'happy' | 'neutral' | 'warn' | 'angry';

// Karo katman kodları (Uint8Array için)
export const TERRAIN_GRASS = 0;
export const TERRAIN_SAND = 1;
export const TERRAIN_WATER = 2;
export const TERRAIN_ROCK = 3;
export const TERRAIN_FOREST = 4;

export const TERRAIN_CODE_TO_NAME: readonly ModernTerrain[] = [
  'grass',
  'sand',
  'water',
  'rock',
  'forest',
];

export const TERRAIN_NAME_TO_CODE: Record<ModernTerrain, number> = {
  grass: TERRAIN_GRASS,
  sand: TERRAIN_SAND,
  water: TERRAIN_WATER,
  rock: TERRAIN_ROCK,
  forest: TERRAIN_FOREST,
};

export const ROAD_TYPE_TO_CODE: Record<ModernRoadType, number> = {
  road_2l: 1,
  road_2l_oneway: 2,
  road_4l_tree: 3,
  road_6l: 4,
  highway: 5,
  highway_ramp: 6,
};

export const ROAD_CODE_TO_TYPE: readonly (ModernRoadType | null)[] = [
  null,
  'road_2l',
  'road_2l_oneway',
  'road_4l_tree',
  'road_6l',
  'highway',
  'highway_ramp',
];

export const ZONE_TYPE_TO_CODE: Record<ModernZoneType, number> = {
  none: 0,
  res_low: 1,
  res_high: 2,
  com_low: 3,
  com_high: 4,
  ind: 5,
  office: 6,
};

export const ZONE_CODE_TO_TYPE: readonly ModernZoneType[] = [
  'none',
  'res_low',
  'res_high',
  'com_low',
  'com_high',
  'ind',
  'office',
];

export interface ModernDate {
  y: number;
  m: number; // 1..12
  d: number; // 1..30
}

export interface ModernOptions {
  startMoney?: number;
  unlimitedMoney?: boolean;
  unlockAll?: boolean;
  unlockAllTiles?: boolean;
  disasters?: boolean;
  customMapId?: string;
  customMap?: ModernCustomMapData;
}

export interface ModernCustomMapData {
  id: string;
  name: string;
  createdAt: number;
  w: number;
  h: number;
  terrain: string;
  height: string;
  wind?: string;
  oil?: string;
  ore?: string;
  fertile?: string;
  road?: string;
  roadDir?: string;
  roadElev?: string;
  /** Katlı kesişimlerin ikinci yolu (üst/alt geçit); eski haritalarda yoktur. */
  roadX?: string;
  roadXMeta?: string;
  externals?: ModernExternalConnections;
  curves?: ModernRoadCurve[];
}

export interface ModernWeatherState {
  season: ModernSeason;
  condition: ModernWeatherCondition;
  locked: boolean;
  windBonusPct: number;
  heatingLoadPct: number;
}

export interface ModernDisasterState {
  kind: ModernDisasterKind;
  name: string;
  startedTick: number;
  durationDays: number;
  remainingDays: number;
  centerX: number;
  centerY: number;
  radius: number;
  severity: number;
  recoveryPct: number;
}

export interface ModernGrid {
  w: number;
  h: number;
  tileCols: number;
  tileRows: number;
  tileSize: number;
  unlockedTiles: Uint8Array; // length = tileCols * tileRows (0|1)
  terrain: Uint8Array;       // 0..4 (grass | sand | water | rock | forest)
  height: Uint8Array;        // 0..255 yükseklik haritası
  wind: Uint8Array;          // 0..100 rüzgâr potansiyeli
  oil: Uint8Array;           // 0..255
  ore: Uint8Array;           // 0..255
  fertile: Uint8Array;       // 0..255
  road: Uint8Array;          // 0..6
  roadDir: Uint8Array;       // 0:E, 1:S, 2:W, 3:N (tek yönlü yol yönü)
  roadElev: Uint8Array;      // kot kodu: 0 zemin, 1 +1, 2 tünel −1, 3..5 +2..+4
  roadX: Uint8Array;         // katlı kesişim ikinci yol kodu (0: yok)
  roadXMeta: Uint8Array;     // ikinci yol: bit0-2 kot kodu, bit3 eksen (0 D-B / 1 K-G), bit4-5 tek yön
  zone: Uint8Array;          // 0..6
  powerLine: Uint8Array;     // 0|1
  pipe: Uint8Array;          // 0|1
  powered: Uint8Array;       // 0|1
  watered: Uint8Array;       // 0|1
  sewaged: Uint8Array;       // 0|1
  traffic: Uint8Array;       // 0..255
  pollution: Uint8Array;     // 0..255
  noise: Uint8Array;         // 0..255
  landValue: Uint8Array;     // 0..255
  district: Uint8Array;      // 0..255
  healthCov: Uint8Array;     // 0..255
  fireCov: Uint8Array;       // 0..255
  policeCov: Uint8Array;     // 0..255
  eduCov: Uint8Array;        // 0..255
  occ: Int32Array;           // bina id veya -1
}

export interface ModernBuilding {
  id: number;
  defId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  level: number; // 1..5
  zone: ModernZoneType;
  occupants: number;
  maxOccupants: number;
  workers: number;
  maxWorkers: number;
  construction: number; // 0..1
  powered: boolean;
  watered: boolean;
  sewaged: boolean;
  happiness: number; // 0..100
  alerts: ModernAlertKind[];
  variant: number; // 0..2
  flipX: boolean;
  upgradeProgress: number; // 0..100
  abandonDays: number;
  specialization?: ModernDistrictSpecialization;
  spriteOverride?: string;
  redevelopTargetZone?: Exclude<ModernZoneType, 'none'>;
  redevelopDaysLeft?: number;
  /** Yangından kalan, zamanla onarılan hasar (0..100). */
  fireDamage?: number;
  /** Musluk suyunun (kıyı pompasında: çekilen suyun) kirliliği, 0..100. */
  waterPol?: number;
}

export interface ModernCurvePoint {
  x: number;
  y: number;
}

export interface ModernRoadCurve {
  id: number;
  roadType: ModernRoadType;
  points: ModernCurvePoint[];
  cells: number[];
  oneWayDir?: number;
  elev?: ModernRoadElevation;
}

export interface ModernExternalPoint {
  x: number;
  y: number;
  edge: 'north' | 'south' | 'east' | 'west';
  label: string;
}

export interface ModernExternalConnections {
  highwayEntry: ModernExternalPoint[];
  railEntry: ModernExternalPoint[];
  seaLane: ModernExternalPoint[];
  starterAnchor: { x: number; y: number };
}

export interface ModernCitizenPost {
  id: number;
  date: ModernDate;
  author: string;
  handle: string;
  text: string;
  /** Çevrilebilir mesaj (arayüz `postText()` ile gösterir; eski kayıtlarda yok → `text`). */
  msg?: TMsg;
  mood: ModernMood;
}

export interface ModernHistoryPoint {
  month: number;
  year: number;
  monthOfYear: number;
  pop: number;
  money: number;
  income: number;
  expense: number;
}

export interface ModernActionResult {
  ok: boolean;
  cost: number;
  count?: number;
  buildingId?: number;
  lineId?: number;
  districtId?: number;
  reason?: string;
  /** `reason` metninin çevrilebilir mesajı (arayüz `resultReason()` / `tm(reasonMsg, reason)` ile gösterir). */
  reasonMsg?: TMsg;
  /** Yol inşasında oluşan köprü / viyadük / tünel / rampa / katlı kesişim karo sayıları. */
  elevation?: { bridge: number; viaduct: number; tunnel: number; ramp: number; crossing: number };
}

export interface ModernEducationStats {
  uneducatedPct: number;
  primaryPct: number;
  highSchoolPct: number;
  universityPct: number;
  unemploymentPct: number;
}

export interface ModernLoan {
  id: ModernLoanId;
  name: string;
  principal: number;
  remainingPrincipal: number;
  annualInterestPct: number;
  termMonths: number;
  monthsRemaining: number;
  monthlyPayment: number;
  active: boolean;
}

export interface ModernFinancePoint {
  /** Türkçe "Ay Yıl" etiketi (eski kayıtlar); arayüz `financePointLabel()` ile etkin dilde gösterir. */
  label: string;
  /** Ay (1..12) ve yıl — yerelleştirilmiş etiket için (eski kayıtlarda yok). */
  month?: number;
  year?: number;
  income: number;
  expense: number;
  net: number;
  population: number;
  happiness: number;
  trafficFlow: number;
}

export interface ModernTransitStop {
  x: number;
  y: number;
}

export interface ModernTransitLine {
  id: number;
  name: string;
  kind: ModernTransitKind;
  color: string;
  stops: ModernTransitStop[];
  vehicleCount: number;
  monthlyRidership: number;
  ticketRevenue: number;
  upkeep: number;
  /** Kapalı döngü güzergâh karoları (ilk durak → … → son durak → ilk durak). */
  path?: ModernTransitStop[];
  /** Her durağın `path` içindeki indeksi. */
  stopPathIdx?: number[];
  /** Döngü uzunluğu (karo). */
  routeLength?: number;
  /** Güzergâh her değiştiğinde artar (çizim önbelleği için). */
  routeRev?: number;
  /** Otobüs/tramvay güzergâhının hesaplandığı yol ağı imzası. */
  roadSig?: number;
  /** Hat çalışamıyorsa Türkçe gerekçe (yol koptu, gar yıkıldı…). */
  broken?: string;
  /** `broken` gerekçesinin çevrilebilir mesajı (eski kayıtlarda yok). */
  brokenMsg?: TMsg;
  /** Aylık taşıma kapasitesi (yolcu). */
  capacity?: number;
  /** Yürüme mesafesindeki sakin + çalışan sayısı. */
  catchment?: number;
  /** Son aylardaki yolcu sayıları (en yeni sonda, en fazla 12). */
  ridershipHistory?: number[];
}

export interface ModernTransitTransferHub {
  x: number;
  y: number;
  modes: number;
  riders: number;
}

export interface ModernTransitTransfers {
  totalRiders: number;
  hubCells: ModernTransitTransferHub[];
}

export interface ModernIntersectionConfig {
  mode: ModernIntersectionMode;
  greenSec: number;
  laneMode?: ModernIntersectionLaneMode;
}

export interface ModernTrafficStats {
  flowPct: number;
  activeCars: number;
  activeTrucks: number;
  activeTransit: number;
  activeEmergency: number;
  congestedTiles: number;
}

export interface ModernDistrict {
  id: number;
  name: string;
  color: string;
  centerX: number;
  centerY: number;
  tileCount: number;
  population: number;
  policies: ModernPolicyId[];
  specialization: ModernDistrictSpecialization;
}

export interface ModernDemand {
  res: number;    // 0..100
  com: number;    // 0..100
  ind: number;    // 0..100
  office: number; // 0..100
}

export interface ModernUtilityDeficits {
  power: boolean;
  water: boolean;
  sewage: boolean;
  powerShortfallMW: number;
  waterShortfallM3: number;
  sewageShortfallM3: number;
}

/**
 * Elektrik açığında dönüşümlü kesinti özeti (türetilmiş veri; kaydedilmez, her şebeke hesabında yenilenir).
 * Kademe sırası: 0 = temel hizmetler, 1 = konut (+ diğer kamu), 2 = ticaret/ofis, 3 = sanayi.
 */
export interface ModernPowerBlackout {
  /** Şebekeye bağlı olduğu hâlde dönüşümlü kesintide karanlık kalan bina sayısı */
  buildings: number;
  /** Kademe başına karanlık bina sayısı */
  tierBuildings: number[];
  /** Kademe başına kesilen talebin yüzdesi (0..100) */
  tierCutPct: number[];
  /** Kesintinin en ağır uygulandığı kademe (-1: kesinti yok) */
  worstTier: number;
  /** Rotasyon evresi (her POWER_ROTATION_DAYS günde bir ilerler) */
  phase: number;
}

export interface ModernCityState {
  mode: 'modern';
  version: 1;
  mapId: ModernMapId;
  customMapId?: string;
  cityName: string;
  seed: number;
  rngState: number;
  options: {
    startMoney: number;
    unlimitedMoney: boolean;
    unlockAll: boolean;
    unlockAllTiles: boolean;
    disasters: boolean;
  };
  date: ModernDate;
  tick: number;
  speed: 0 | 1 | 2 | 3;
  paused: boolean;
  money: number;
  netMonthly: number;
  lastMonthlyIncome: number;
  lastMonthlyExpense: number;
  pop: number;
  jobs: number;
  employed: number;
  unemployed: number;
  happiness: number;
  landValueAvg: number;
  educationRate: number;
  educationStats: ModernEducationStats;
  demand: ModernDemand;
  powerProdMW: number;
  powerUseMW: number;
  waterProdM3: number;
  waterUseM3: number;
  sewageCapM3: number;
  sewageUseM3: number;
  garbageCap: number;
  garbageUse: number;
  taxRates: Record<ModernTaxZoneKey, number>;
  zoneTaxes: Record<ModernDetailedTaxZoneKey, number>;
  serviceBudgets: Record<ModernServiceBudgetKey, number>;
  loans: ModernLoan[];
  financeHistory: ModernFinancePoint[];
  transitLines: ModernTransitLine[];
  nextTransitLineId: number;
  transitTransfers: ModernTransitTransfers;
  intersections: Record<string, ModernIntersectionConfig>;
  trafficStats: ModernTrafficStats;
  districts: ModernDistrict[];
  nextDistrictId: number;
  grid: ModernGrid;
  externals: ModernExternalConnections;
  buildings: ModernBuilding[];
  nextBuildingId: number;
  curves: ModernRoadCurve[];
  nextCurveId: number;
  unlockedTiles: boolean[];
  tilePurchaseCredits: number;
  milestoneIdx: number;
  citizenFeed: ModernCitizenPost[];
  nextFeedId: number;
  history: ModernHistoryPoint[];
  lastAlertFeedDay: Record<string, number>;
  weather: ModernWeatherState;
  activeDisaster: ModernDisasterState | null;
  utilityDeficits?: ModernUtilityDeficits;
  powerBlackout?: ModernPowerBlackout;
  /** Yangın ve suç olayları (eski kayıtlarda yok; ilk günde kurulur). */
  emergencies?: ModernEmergencyState;
  /** Su kirliliği (eski kayıtlarda yok; ilk hesapta kurulur). */
  waterQuality?: ModernWaterQuality;
  /** Taksi durakları, filo ve aylık yolcu/gelir (durak yoksa tanımsız). */
  taxi?: ModernTaxiState;
  /** Boş imarlı karoların neden bina almadığının günlük özeti (kaydedilmez, her gün yeniden hesaplanır). */
  zoneGrowth?: ModernZoneGrowth;
  /** Şehir hedefleri (bkz. sim/goals.ts). */
  goals?: ModernGoalsState;
  /** Öğretici ilerlemesi (bkz. tutorial/tutorial.ts). */
  tutorial?: ModernTutorialState;
}

/** İmar büyümesini engelleyen nedenler — oyuncuya "şehir neden büyümüyor?" sorusunun cevabı. */
export interface ModernZoneGrowth {
  /** Boş (binasız) imarlı karo sayısı */
  empty: number;
  /** Elektriği, suyu olan ve bina alabilecek boş karo */
  ready: number;
  noPower: number;
  noWater: number;
  /** Kanalizasyonu olmayan boş karo (bina yine kurulur ama seviye atlayamaz) */
  noSewage: number;
  /** Talebi düşük olduğu için beklenen imar türleri */
  lowDemand: Array<'res' | 'com' | 'ind' | 'office'>;
}
