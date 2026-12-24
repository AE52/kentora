// Kentora — Gerçekçi 3B 2:1 İzometrik PixiJS v8 Şehir Çizicisi (Tur 5 — Viyadük/Tünel, Aktarma Düğümleri & Batched-Sprite 60 FPS).
import { Application, Container, Graphics, Mesh, MeshGeometry, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import { BUILDING_CATALOG, ROAD_CATALOG } from '../sim/catalog';
import type { ModernGame } from '../sim/modernGame';
import {
  findSmartRoadPath,
  sampleCityTrips,
  type SmartCityTrip,
  type SmartPathNode,
} from '../sim/networks';
import {
  ROAD_CODE_TO_TYPE,
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_ROCK,
  TERRAIN_SAND,
  TERRAIN_WATER,
  ZONE_CODE_TO_TYPE,
  type ModernAlertKind,
  type ModernBuilding,
  type ModernGrid,
  type ModernOverlay,
  type ModernRoadType,
  type ModernZoneType,
} from '../sim/types';
import {
  getModernTex,
  modernTex,
  pickConstructionSprite,
  pickModernBuildingSprite,
} from './modernAssets';
import { ModernCamera, type ModernWorldBounds } from './modernCamera';
import { ModernEmergencyView, scorchTint } from './modernEmergencies';
import { ensureLiveryTextures } from './modernVehicleLivery';
import { isTaxiDepotActive, sampleTaxiTrip, type TaxiTrip } from '../sim/taxi';
import { catText } from '../i18n/catalogText';
import {
  FacadeOccluders,
  classifyWindowUse,
  computeAtmosphere,
  computeDayGrade,
  computeLampStrength,
  computeObjectGrade,
  computeWindowDarkness,
  getAtmosphereTextures,
  getLampPostTextures,
  getNightLightingTextures,
  lightHash,
  planStreetLamps,
  windowOccupancy,
  type LampRoadInfo,
  type LampSpot,
  type NightLightingTextures,
} from './modernLighting';
import { QUALITY_PROFILES, renderResolution, type QualityProfile } from './quality';
import {
  ModernTransitView,
  TRANSIT_SPEED,
  advanceMover,
  buildRouteGeom,
  initMover,
  parseLineColor,
  sampleRoute,
  type RouteSample,
  type TransitDraft,
  type TransitRouteGeom,
} from './modernTransit';
import type { IModernRenderer, ModernFollowedVehicle, ModernPreviewState } from './modernRenderTypes';
import { RailMaskCache, TREE_CROWNS, forestLayerHash, planForestTrees } from './forestPlacement';
import { fmtNum, onLangChange, t } from '../i18n/i18n';
import { transitLineName as transitLineDisplayName, tripPlaceText } from '../i18n/simText';
import {
  HEIGHT_PX_PER_UNIT,
  buildTerrainChunkGeometry,
  heightToZ,
  terrainField,
  type TerrainChunkGeometry,
} from './modernTerrain';
import {
  hasRoadCrossing,
  isElevatedRoadCode,
  roadCodeOnLayer,
  roadElevCodeOnLayer,
  roadLayerOnAxis,
  roadLayerLinkedNeighborCode,
  roadMainLinkedNeighborCode,
  roadStepLinked,
  roadXAxis,
  roadXElevCode,
} from '../sim/roadElevation';
import {
  ELEVATED_CANVAS_PAD_TOP,
  ROAD_MAX_LIFT_PX,
  drawBridgeTrussEdge,
  drawPierFoam,
  roadLevelTint,
  terrainLiftPx,
  vehicleRoadLift,
  type VehicleLiftResult,
} from './modernElevated';
import {
  TRAFFIC_DECEL,
  TRAFFIC_DIR_DX,
  TRAFFIC_DIR_DY,
  TRAFFIC_MIN_GAP,
  TRAFFIC_TURN_RADIUS,
  TrafficPlanner,
  createTrafficPlanOutput,
  fillTrafficAhead,
  stepTrafficSpeed,
  trafficAdvanceT,
  trafficArrived,
  trafficDirOf,
  trafficEndT,
  trafficRoundaboutPose,
  trafficSignalAxis,
  trafficSpawnClear,
  trafficSpawnMaxT,
  trafficVehiclePose,
  type TrafficPlanAgent,
  type TrafficPlanWorld,
  type TrafficPose,
  type TrafficSpeedStep,
} from './vehicleTraffic';
import { ROUNDABOUT_ZONE } from './roundaboutTraffic';
import { drawRoundaboutMarkings } from './roundaboutMarkings';
import { planTrafficDetour, trafficStepOpen } from './trafficDetour';
import { transitCanUseRoad } from '../sim/transitRoutes';
import { planTaxiDetour } from './taxiDetour';
import { deckField, groundArmLift, plannedDeckZ, wireUnderDeck } from './deckProfile';
import { isolatedParapetHalf, parapetSpan } from './parapetEnds';
import { roundaboutCells } from './transitRoundabout';
import {
  TransitTraffic,
  createTransitMover,
  transitFitsTraffic,
  transitRoadRoute,
  transitTurnCells,
  type TransitRoadMover,
  type TransitRoadRoute,
} from './transitTraffic';

// --- 2:1 İzometrik Sabitler & Chunk Düzeni ---
const TW = 64;
const TH = 32;
const HALF_W = TW * 0.5;
const HALF_H = TH * 0.5;
const CHUNK_SIZE = 16; // 150×150 -> 10×10 (100 chunk), 144×144 -> 9×9 (81 chunk) dinamik
const TERRAIN_PX_PER_TILE = 12; // 16×12 = 192×192 pürüzsüz doku/chunk (60 FPS + sıfır dama)
const VIADUCT_LIFT_PX = 14; // Viyadük (roadElev === 1) 2:1 izometrik tabliye yükselmesi
const ROAD_CANVAS_PAD_X = 36;
const ROAD_CANVAS_PAD_TOP = ELEVATED_CANVAS_PAD_TOP; // en yüksek (+4) tabliye + korkuluk payı
const ROAD_CANVAS_PAD_BOTTOM = 26;
const MAX_VISIBLE_VEHICLE_SPRITES = 160;
/** Tüm kara araçlarının evlere göre ölçeği (türler arası oran korunur). */
const VEHICLE_SCALE = 0.8;
const MAX_VISIBLE_PEDESTRIANS = 140;
// Arazi aydınlatması: sol-üst güneş (−gx, −gy, yukarı) — bina gölgeleri (+x, +y) ile tutarlı
const SUN_LX = -0.56;
const SUN_LY = -0.3;
const SUN_LZ = 0.77;
const NORMAL_EXAG = 1 / 11;
const INV_HEIGHT_PX = 1 / HEIGHT_PX_PER_UNIT;

// Gerçekçi yaya ceket/kıyafet renk paleti (lacivert, antrasit, bej, bordo, zeytin)
const PEDESTRIAN_TINTS: readonly number[] = [
  0x4b6e9e, // Lacivert
  0x636c7a, // Antrasit
  0xd9c5a7, // Bej
  0xa64456, // Bordo
  0x7e915c, // Zeytin
];

// --- Gerçekçi Günümüz Kent Paleti ---
const BACKDROP_COLOR = 0x131824;

const ROAD_ASPHALT = 0x373c45;
const ROAD_ASPHALT_DARK = 0x2d323b;
const ROAD_HIGHWAY_ASPHALT = 0x282d36;
const ROAD_SIDEWALK = 0x999ea6;
const ROAD_CURB = 0x737882;
const ROAD_BRIDGE_DECK = 0x888f9a;
const ROAD_BRIDGE_PIER = 0x1c2532;
const ROAD_MEDIAN_GREEN = 0x45663e;
const ROAD_LINE_WHITE = 0xe6eaf0;
const ROAD_LINE_YELLOW = 0xe4b848;
const ROAD_BARRIER_CONCRETE = 0xc5ccd6;

const ACCENT_SAGE = 0x3ec49a;
const ACCENT_CORAL = 0xe86a4a;
const ACCENT_CRIMSON = 0xe85468;
const ACCENT_AMBER = 0xf0b44c;
const PIPE_WATER_COLOR = 0x28d7f5;
const PIPE_WATER_HI = 0x8ef3ff;
const PIPE_SEWAGE_COLOR = 0xc98338;
const PIPE_SEWAGE_HI = 0xeab06c;

const ZONE_FILL: Record<Exclude<ModernZoneType, 'none'>, number> = {
  res_low: 0x3ec49a,
  res_high: 0x1b8a6b,
  com_low: 0x4e8df5,
  com_high: 0x255cc4,
  ind: 0xf0b44c,
  office: 0x6dc4e8,
};

interface AlertMeta {
  kind: ModernAlertKind;
  priority: number;
  critical: boolean;
  ringHex: string;
  glyphHex: string;
}

const ALERT_META: Record<ModernAlertKind, AlertMeta> = {
  fire: { kind: 'fire', priority: -2, critical: true, ringHex: '#ff5a2e', glyphHex: '#ffb03a' },
  crime: { kind: 'crime', priority: -1, critical: true, ringHex: '#4d8ef5', glyphHex: '#cfe0ff' },
  no_power: { kind: 'no_power', priority: 1, critical: true, ringHex: '#f5b942', glyphHex: '#ffd166' },
  no_water: { kind: 'no_water', priority: 2, critical: true, ringHex: '#38bdf8', glyphHex: '#67e8f9' },
  dirty_water: { kind: 'dirty_water', priority: 2.5, critical: true, ringHex: '#a3b13a', glyphHex: '#c9d65a' },
  no_sewage: { kind: 'no_sewage', priority: 3, critical: true, ringHex: '#e68a3e', glyphHex: '#fb923c' },
  no_road: { kind: 'no_road', priority: 4, critical: true, ringHex: '#f05a5a', glyphHex: '#fb7185' },
  garbage: { kind: 'garbage', priority: 5, critical: false, ringHex: '#f59e0b', glyphHex: '#fbbf24' },
  no_workers: { kind: 'no_workers', priority: 6, critical: false, ringHex: '#f59e0b', glyphHex: '#fcd34d' },
  no_customers: { kind: 'no_customers', priority: 7, critical: false, ringHex: '#60a5fa', glyphHex: '#93c5fd' },
  high_pollution: { kind: 'high_pollution', priority: 8, critical: false, ringHex: '#c084fc', glyphHex: '#d8b4fe' },
  high_noise: { kind: 'high_noise', priority: 9, critical: false, ringHex: '#fb7185', glyphHex: '#fda4af' },
  high_tax: { kind: 'high_tax', priority: 10, critical: false, ringHex: '#f43f5e', glyphHex: '#fda4af' },
  unhappy: { kind: 'unhappy', priority: 11, critical: false, ringHex: '#f87171', glyphHex: '#fca5a5' },
};

const ALL_ALERT_KINDS: readonly ModernAlertKind[] = [
  'fire',
  'crime',
  'no_power',
  'no_water',
  'dirty_water',
  'no_sewage',
  'no_road',
  'garbage',
  'no_workers',
  'no_customers',
  'high_pollution',
  'high_noise',
  'high_tax',
  'unhappy',
];

// --- Opsiyonel Tur 2/3 Simülasyon Genişlemeleri (Çalışma Zamanı Güvenli Tipler) ---
interface RuntimeDistrict {
  id: number;
  name: string;
  color?: string | number;
  centerX?: number;
  centerY?: number;
  tileCount?: number;
  population?: number;
  policies?: string[];
  specialization?: string;
}

type WeatherSeason = 'spring' | 'summer' | 'autumn' | 'winter';
type WeatherCondition = 'sunny' | 'cloudy' | 'rain' | 'fog' | 'snow';
type DisasterKind = 'heatwave' | 'storm' | 'quake';

interface RuntimeWeather {
  season?: string;
  condition?: string;
  locked?: boolean;
  windBonusPct?: number;
  heatingLoadPct?: number;
}

interface RuntimeDisaster {
  id?: number | string;
  kind?: string;
  type?: string;
  remainingDays?: number;
  startDay?: number;
  startedTick?: number;
}

interface RuntimeTransitStop {
  x: number;
  y: number;
}

interface RuntimeTransitLine {
  id: number;
  name?: string;
  kind: 'bus' | 'tram' | 'metro' | 'train' | 'ferry';
  color?: string | number;
  stops: RuntimeTransitStop[];
  vehicleCount?: number;
}

interface RuntimeIntersectionConfig {
  mode: 'signal' | 'priority' | 'roundabout';
  greenSec?: number;
  x?: number;
  y?: number;
}

interface RuntimeTransitTransferHub {
  x: number;
  y: number;
  modes?: number;
  riders?: number;
}

interface RuntimeTransitTransfers {
  totalRiders?: number;
  hubCells?: RuntimeTransitTransferHub[];
}

interface RuntimeStateExt {
  districts?: RuntimeDistrict[];
  transitLines?: RuntimeTransitLine[];
  transitTransfers?: RuntimeTransitTransfers;
  intersections?:
    | Record<string, RuntimeIntersectionConfig>
    | Map<string, RuntimeIntersectionConfig>
    | RuntimeIntersectionConfig[];
  weather?: RuntimeWeather;
  activeDisaster?: RuntimeDisaster | null;
}

type VehicleKind = 'car' | 'bus' | 'truck' | 'firetruck' | 'ambulance' | 'tram' | 'taxi';

/** Taksinin seferi: hangi durağa bağlı ve rotanın neresinde yolcu biner/iner. */
interface TaxiDuty {
  depotId: number;
  pickupIdx: number;
  dropIdx: number;
}
type VehicleDir = 'ne' | 'se' | 'sw' | 'nw';

interface VehicleAgent {
  id: number;
  /** Tanımlıysa araç taksidir (durak → yolcu → hedef → durak). */
  taxi?: TaxiDuty;
  kind: VehicleKind;
  gx: number;
  gy: number;
  nextGx: number;
  nextGy: number;
  curGx: number;
  curGy: number;
  t: number;
  speed: number;
  speedKmh: number;
  dir: VehicleDir;
  sprite: Sprite;
  texKey: string;
  lastFlipX: boolean;
  screenX: number;
  screenY: number;
  visible: boolean;
  citizenName: string;
  roleLabel: string;
  originLabel: string;
  destLabel: string;
  /** Kalkış/varış etiketleri üretilmiş (meta) güzergâhtan mı geliyor (dil değişince yeniden üretilir). */
  metaRoute?: boolean;
  /** Gerçek A* yol bulucu rotası (boşsa güvenli yol kenarı yedek dolaşımı). */
  path: SmartPathNode[] | null;
  /** `path` içindeki aktif segment başlangıç indeksi (`path[pathIdx] -> path[pathIdx + 1]`). */
  pathIdx: number;
  /** `path` bu araca ait mi (yerinde uzatılabilir; paylaşılan yolculuk dizileri asla değiştirilmez). */
  ownPath: boolean;
  /** Kenar yönleri (0:+x, 1:+y, 2:-x, 3:-y; -1 yok) ve geniş yollarda alt-şerit. */
  dirCode: number;
  prevDir: number;
  nextDir: number;
  slot: number;
  prevSlot: number;
  nextSlot: number;
  /** Anlık hız (hücre/sn); `speed` nominal hızdır. */
  vel: number;
  /** Yarım araç boyu (hücre) — araç takibi aralığı. */
  halfLen: number;
  /** Kavşak dur çizgisinde bekleme süresi (öncelik sırası). */
  waitTime: number;
  grantedPrev: boolean;
  stuckTime: number;
  /** Bu kenarda varış noktası (t >= 1 ise varış yok). */
  endT: number;
  /** Park: yerleşim bekliyor (görünmez, planlamaya katılmaz). */
  parked: boolean;
  spawnRandom: boolean;
  fadeIn: number;
  /** >0 ise solarak kayboluyor (1→0), 0 normal. */
  fadeOut: number;
  /** Çıkışı dolu kavşakta yeniden dolaşım denemesine kalan süre (sn). */
  detourIn: number;
  chainTried: boolean;
}

interface TransitVehicleAgent {
  id: number;
  lineId: number;
  lineName: string;
  kind: 'bus' | 'tram' | 'metro' | 'train' | 'ferry';
  stops: RuntimeTransitStop[];
  /** Son geçilen durak indeksi (takip halkası sıradaki durağı buradan bulur). */
  segIdx: number;
  /** Güzergâh geometrisi (yol/ray/su üzerinden), mesafe, durak bekleme süresi. */
  geom: TransitRouteGeom | null;
  /** Otobüs/tramvay: genel trafikteki konumu (diğer türlerde null). */
  road: TransitRoadMover | null;
  dist: number;
  dwell: number;
  nextStop: number;
  color: number;
  /** Tren vagonları (ilk sprite lokomotif). */
  cars: Sprite[];
  t: number;
  speed: number;
  speedKmh: number;
  curGx: number;
  curGy: number;
  screenX: number;
  screenY: number;
  visible: boolean;
  sprite: Sprite;
  texKey: string;
  dir: VehicleDir;
  citizenName: string;
  roleLabel: string;
  originLabel: string;
  destLabel: string;
  laneGx: number;
  laneGy: number;
}

interface PedestrianAgent {
  gx: number;
  gy: number;
  nextGx: number;
  nextGy: number;
  t: number;
  speed: number;
  /** Hangi kaldırım kenarında yürüdüğü (+1 / -1). */
  side: 1 | -1;
  /** Kavşak yaya geçidinden karşıya geçerken true. */
  crossing: boolean;
  crossStartGx: number;
  crossStartGy: number;
  crossEndGx: number;
  crossEndGy: number;
  /** Yumuşak kaldırım köşesi dönüşü için mevcut yanal ofset. */
  curSideGx: number;
  curSideGy: number;
  tint: number;
  scale: number;
  bobPhase: number;
}

interface ChunkSlot {
  cx: number;
  cy: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  bounds: ModernWorldBounds;
  terrainCanvas: HTMLCanvasElement | null;
  terrainTex: Texture | null;
  terrainMesh: Mesh;
  terrainGeom: TerrainChunkGeometry | null;
  terrainBuilt: boolean;
  terrainHash: number;
  terrainCheckNeeded: boolean;
  checkLayersNeeded: boolean;
  hasWater: boolean;
  zoneG: Graphics;
  zoneBuilt: boolean;
  zoneHash: number;
  hasZone: boolean;
  roadCanvas: HTMLCanvasElement | null;
  roadTex: Texture | null;
  roadSprite: Sprite;
  roadBuilt: boolean;
  roadHash: number;
  hasRoad: boolean;
  forestC: Container;
  /** Yüksek tabliyenin arkasında kalan ağaçlar (yol katmanının altında çizilir). */
  forestBackC: Container;
  forestBuilt: boolean;
  forestHash: number;
  hasForest: boolean;
  overlayG: Graphics;
  overlayBuilt: boolean;
  hasOverlay: boolean;
  pipeG: Graphics;
  pipeBuilt: boolean;
  pipeHash: number;
  hasPipe: boolean;
}

interface BuildingSpriteRecord {
  sprite: Sprite;
  texKey: string;
  defId: string;
  level: number;
  underConstruction: boolean;
  specKey: string;
  renderW: number;
  renderH: number;
}

interface DaylightPalette {
  night: number;
  sunset: number;
  lightStrength: number;
  groundTint: number;
  buildingTint: number;
  shadowAlpha: number;
  shadowDx: number;
  shadowDy: number;
  /** Zemin/yol/su katmanları için çarpımsal küresel gün içi renk derecelendirmesi. */
  grade: number;
  /** Bina/araç/nesne katmanları için derecelendirme (biraz daha açık). */
  objectGrade: number;
  /** Pencere ışıkları karanlık rampası (0 gün → 1 gece). */
  windowLight: number;
  /** Sokak lambası fotosel rampası (0 sönük → 1 tam). */
  lampLight: number;
}

interface RoadStyleDef {
  rt: ModernRoadType;
  asphaltHalf: number;
  curbHalf: number;
  asphaltColor: number;
  curbColor: number;
  isHighway: boolean;
}

interface GridRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface NightLightAtlas {
  glow: Texture;
  windowSingle: Texture;
  windowRow: Texture;
  headlightBeam: Texture;
}

// --- Paylaşımlı Tekil Prosedürel Atlas Önbellekleri (Ağaçlar, Uyarı Rozetleri, Yumuşak Gölge & Gece Parıltı Atlası) ---
let sharedTreeBaseTex: Texture | null = null;
let sharedTreeFrames: Texture[] | null = null;
let sharedAlertBaseTex: Texture | null = null;
let sharedAlertTextures: Map<ModernAlertKind, Texture> | null = null;
let sharedShadowTex: Texture | null = null;
let sharedPedestrianTex: Texture | null = null;
let sharedLightAtlasBaseTex: Texture | null = null;
let sharedLightAtlas: NightLightAtlas | null = null;

function hexCss(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

function rgbaCss(color: number, alpha: number): string {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

function getGridRoadElev(grid: ModernGrid): Uint8Array | undefined {
  return (grid as unknown as { roadElev?: Uint8Array }).roadElev;
}

function getSharedShadowTexture(): Texture {
  if (sharedShadowTex) return sharedShadowTex;
  if (typeof document === 'undefined') return Texture.EMPTY;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;

  ctx.save();
  ctx.translate(32, 16);
  ctx.scale(1, 0.5);
  const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
  grad.addColorStop(0, 'rgba(9, 16, 26, 0.94)');
  grad.addColorStop(0.5, 'rgba(9, 16, 26, 0.72)');
  grad.addColorStop(0.8, 'rgba(9, 16, 26, 0.26)');
  grad.addColorStop(1, 'rgba(9, 16, 26, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  tex.source.addressMode = 'clamp-to-edge';
  sharedShadowTex = tex;
  return tex;
}

function getSharedPedestrianTexture(): Texture {
  if (sharedPedestrianTex) return sharedPedestrianTex;
  if (typeof document === 'undefined') return Texture.EMPTY;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Texture.EMPTY;

  // 1) Minik yumuşak ayak temas gölgesi
  ctx.fillStyle = 'rgba(10, 16, 26, 0.56)';
  ctx.beginPath();
  ctx.ellipse(8, 13.7, 3.5, 1.65, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2) Bacaklar (koyu nötr ton — tint ile doğal uyum)
  ctx.fillStyle = 'rgba(140, 148, 160, 0.96)';
  ctx.fillRect(6.3, 10.4, 1.35, 3.1);
  ctx.fillRect(8.35, 10.4, 1.35, 3.1);

  // 3) Gövde / ceket silueti (saf beyaz -> tint paletiyle gerçekçi kıyafet tonları!)
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.roundRect(5.5, 5.9, 5.0, 5.1, 2.0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(22, 30, 42, 0.34)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // 4) Baş silueti (hafif sıcak açık ton)
  ctx.fillStyle = '#f6ece2';
  ctx.beginPath();
  ctx.arc(8, 3.9, 2.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(24, 32, 44, 0.3)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  const tex = Texture.from(canvas);
  tex.source.scaleMode = 'linear';
  tex.source.addressMode = 'clamp-to-edge';
  sharedPedestrianTex = tex;
  return tex;
}

function getSharedNightLightAtlas(): NightLightAtlas | null {
  if (sharedLightAtlas && sharedLightAtlasBaseTex) return sharedLightAtlas;
  if (typeof document === 'undefined') return null;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 1) (0, 0, 64, 64): Yumuşak radyal parıltı (sokak lambası, bina ortam ışığı, araç farı/stopu)
  {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255, 255, 255, 1)');
    g.addColorStop(0.22, 'rgba(255, 255, 255, 0.72)');
    g.addColorStop(0.54, 'rgba(255, 255, 255, 0.22)');
    g.addColorStop(0.84, 'rgba(255, 255, 255, 0.04)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }

  // 2) (64, 0, 32, 32): Tekil keskin gece penceresi + yumuşak kenar halesi
  {
    const g = ctx.createRadialGradient(80, 16, 1, 80, 16, 14);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
    g.addColorStop(0.6, 'rgba(255, 255, 255, 0.14)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(64, 0, 32, 32);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.fillRect(74, 12, 12, 8);
  }

  // 3) (96, 0, 32, 32): 3 bölmeli cephe pencere sırası (tek sprite = 3 parlak pencere!)
  {
    const g = ctx.createRadialGradient(112, 16, 2, 112, 16, 15);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
    g.addColorStop(0.65, 'rgba(255, 255, 255, 0.10)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(96, 0, 32, 32);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.fillRect(99, 13, 6, 5.5);
    ctx.fillRect(109, 13, 6, 5.5);
    ctx.fillRect(119, 13, 6, 5.5);
  }

  // 4) (64, 32, 64, 32): Yumuşak araç far huzmesi (+X yönüne açılan koni)
  {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(67, 46);
    ctx.lineTo(124, 35);
    ctx.lineTo(124, 61);
    ctx.lineTo(67, 50);
    ctx.closePath();
    const g = ctx.createLinearGradient(67, 48, 124, 48);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    g.addColorStop(0.45, 'rgba(255, 255, 255, 0.36)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  const base = Texture.from(canvas);
  base.source.scaleMode = 'linear';
  base.source.addressMode = 'clamp-to-edge';
  sharedLightAtlasBaseTex = base;

  sharedLightAtlas = {
    glow: new Texture({ source: base.source, frame: new Rectangle(0, 0, 64, 64) }),
    windowSingle: new Texture({ source: base.source, frame: new Rectangle(64, 0, 32, 32) }),
    windowRow: new Texture({ source: base.source, frame: new Rectangle(96, 0, 32, 32) }),
    headlightBeam: new Texture({ source: base.source, frame: new Rectangle(64, 32, 64, 32) }),
  };
  return sharedLightAtlas;
}

// --- Saf Yardımcı Matematik & Renk İşlevleri ---

function isoX(gx: number, gy: number): number {
  return (gx - gy) * HALF_W;
}

// Zemin kabartması: tüm katmanlar (yol, imar, ağaç, bina, araç, yaya, direk, önizleme) isoY üzerinden
// karonun arazi yüksekliğine oturur. Düz (kabartmasız) izometrik Y için flatIsoY kullanın.
function isoY(gx: number, gy: number): number {
  return (gx + gy) * HALF_H - terrainField.zAt(gx, gy);
}

const groundIsoY = isoY;

function flatIsoY(gx: number, gy: number): number {
  return (gx + gy) * HALF_H;
}

function fromIso(wx: number, wy: number): { x: number; y: number } {
  const a = wx / HALF_W;
  const b = wy / HALF_H;
  return { x: (a + b) * 0.5, y: (b - a) * 0.5 };
}

function rectsOverlap(a: ModernWorldBounds, b: ModernWorldBounds): boolean {
  return a.maxX >= b.minX && a.minX <= b.maxX && a.maxY >= b.minY && a.minY <= b.maxY;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function hashCell(x: number, y: number, salt = 0): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(salt, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothValueNoise(x: number, y: number, salt: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const v00 = hashCell(ix, iy, salt);
  const v10 = hashCell(ix + 1, iy, salt);
  const v01 = hashCell(ix, iy + 1, salt);
  const v11 = hashCell(ix + 1, iy + 1, salt);
  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fy;
}

function mixColor(a: number, b: number, t: number): number {
  const k = clamp(t, 0, 1);
  const ar = (a >> 16) & 255;
  const ag = (a >> 8) & 255;
  const ab = a & 255;
  const br = (b >> 16) & 255;
  const bg = (b >> 8) & 255;
  const bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * k) << 16) |
    (Math.round(ag + (bg - ag) * k) << 8) |
    Math.round(ab + (bb - ab) * k)
  );
}

function adjustBrightness(color: number, factor: number): number {
  const r = clamp(Math.round(((color >> 16) & 255) * factor), 0, 255);
  const g = clamp(Math.round(((color >> 8) & 255) * factor), 0, 255);
  const b = clamp(Math.round((color & 255) * factor), 0, 255);
  return (r << 16) | (g << 8) | b;
}

/** Elektriksiz binalar için çarpımsal soluklaştırma tonu (filtre yok, sprite başına tek tint) */
const UNPOWERED_BUILDING_TINT = 0x8a8a8a;

function multiplyColor(a: number, b: number): number {
  const r = Math.round((((a >> 16) & 255) * ((b >> 16) & 255)) / 255);
  const g = Math.round((((a >> 8) & 255) * ((b >> 8) & 255)) / 255);
  const bl = Math.round(((a & 255) * (b & 255)) / 255);
  return (r << 16) | (g << 8) | bl;
}

function parseColorNumber(c: string | number | undefined, fallback: number): number {
  if (typeof c === 'number' && Number.isFinite(c)) return c;
  if (typeof c === 'string') {
    const clean = c.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return parseInt(clean, 16);
    }
  }
  return fallback;
}

function hasLoadedTexture(name: string): boolean {
  const t = modernTex[name];
  return Boolean(t && t !== Texture.WHITE && t.width > 2 && t.height > 2);
}

function countLoadedTextures(): number {
  let n = 0;
  for (const k in modernTex) {
    const t = modernTex[k];
    if (t && t !== Texture.WHITE && t.width > 2 && t.height > 2) n++;
  }
  return n;
}

function pickAvailableFromPool(pool: readonly string[], seed: number): string | null {
  const avail: string[] = [];
  for (let i = 0; i < pool.length; i++) {
    if (hasLoadedTexture(pool[i])) avail.push(pool[i]);
  }
  if (avail.length === 0) return null;
  const idx = ((seed * 2654435761) >>> 0) % avail.length;
  return avail[idx];
}

// Düşük yoğunluklu konut/ticaret (res_low, com_low): 0.88–0.98 aralığında arsasına temiz oturur, asla taşmaz!
const LOW_DENSITY_WIDTH_SCALE: readonly number[] = [0.88, 0.88, 0.9, 0.92, 0.95, 0.97];
const LOW_DENSITY_HEIGHT_SCALE: readonly number[] = [0.88, 0.88, 0.9, 0.93, 0.96, 0.98];

// Yüksek yoğunluklu kule/ofis (res_high, com_high, office): tabanını taşmadan yalnız dikey zarafetle yükselir
const TOWER_LEVEL_WIDTH_SCALE: readonly number[] = [0.94, 0.94, 0.96, 0.98, 0.99, 1.0];
const TOWER_LEVEL_HEIGHT_SCALE: readonly number[] = [0.94, 0.94, 1.0, 1.08, 1.18, 1.28];

function computeBuildingSpatialHash(b: ModernBuilding): number {
  let h = ((Math.imul(b.x, 73856093) ^ Math.imul(b.y, 19349663) ^ Math.imul(b.id, 83492791)) >>> 0);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function fastUint8ArrayHash(arr: Uint8Array): number {
  let h = 2166136261;
  const len = arr.length;
  const u32Len = len >>> 2;
  if ((arr.byteOffset & 3) === 0 && u32Len > 0) {
    const u32 = new Uint32Array(arr.buffer, arr.byteOffset, u32Len);
    for (let i = 0; i < u32Len; i++) {
      h ^= u32[i];
      h = Math.imul(h, 16777619);
    }
    for (let i = u32Len << 2; i < len; i++) {
      h ^= arr[i];
      h = Math.imul(h, 16777619);
    }
  } else {
    for (let i = 0; i < len; i++) {
      h ^= arr[i];
      h = Math.imul(h, 16777619);
    }
  }
  return h >>> 0;
}

// --- Deterministik Türkçe Sürücü/Yolcu & Güzergâh Üreticisi (Araç Takip Kamerası) ---

const CITIZEN_FIRST_NAMES: readonly string[] = [
  'Deniz', 'Elif', 'Kerem', 'Zeynep', 'Mert', 'Defne', 'Arda', 'Selin',
  'Emre', 'Ayşe', 'Can', 'Ece', 'Burak', 'İrem', 'Kaan', 'Derya',
  'Oğuz', 'Melis', 'Yusuf', 'Ceren', 'Barış', 'Sude', 'Tolga', 'Nehir',
];

const CITIZEN_LAST_NAMES: readonly string[] = [
  'Kaya', 'Yılmaz', 'Demir', 'Çelik', 'Şahin', 'Yıldız', 'Aydın', 'Öztürk',
  'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Koç', 'Kurt', 'Özkan', 'Şimşek',
  'Polat', 'Acar', 'Erdoğan', 'Tekin',
];

// Güzergâh uçları sözlük kimlikleridir (`ctrl.follow.place.<id>`); etkin dilde `placeLabel()` ile yazılır.
const CAR_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['home', 'office'],
  ['housing', 'shopping'],
  ['office', 'home'],
  ['neighborhood', 'cityPark'],
  ['home', 'university'],
  ['housing', 'industry'],
  ['waterfront', 'downtown'],
  ['home', 'clinic'],
];

const TRUCK_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['industry', 'commerce'],
  ['logistics', 'bazaar'],
  ['highwayEntrance', 'industry'],
  ['factory', 'port'],
];

const BUS_ROUTES: ReadonlyArray<readonly [string, string]> = [
  ['centralStop', 'marketSquare'],
  ['waterfrontStop', 'businessCenter'],
  ['residentialArea', 'university'],
  ['northTerminal', 'cityPark'],
];

function placeLabel(id: string): string {
  return t(`ctrl.follow.place.${id}`);
}

function buildVehicleMeta(
  id: number,
  kind: VehicleKind,
  transitLineName?: string,
): { citizenName: string; roleLabel: string; originLabel: string; destLabel: string } {
  const h1 = ((id * 2654435761) >>> 0);
  const h2 = ((id * 2246822519 + 3266489917) >>> 0);
  const first = CITIZEN_FIRST_NAMES[h1 % CITIZEN_FIRST_NAMES.length];
  const last = CITIZEN_LAST_NAMES[h2 % CITIZEN_LAST_NAMES.length];
  const citizenName = `${first} ${last}`;

  if (kind === 'bus') {
    const lineNo = 1 + (h1 % 6);
    const passengers = 14 + (h2 % 28);
    const [o, d] = BUS_ROUTES[h1 % BUS_ROUTES.length];
    const lineLabel = transitLineName ? transitLineName : t('ctrl.follow.busDefault', { n: String(lineNo) });
    return {
      citizenName,
      roleLabel: t('ctrl.follow.passengers', { line: lineLabel, n: String(passengers) }),
      originLabel: placeLabel(o),
      destLabel: placeLabel(d),
    };
  }
  if (kind === 'tram') {
    const lineNo = 1 + (h1 % 3);
    const passengers = 24 + (h2 % 40);
    const lineLabel = transitLineName ? transitLineName : t('ctrl.follow.tramDefault', { n: String(lineNo) });
    return {
      citizenName,
      roleLabel: t('ctrl.follow.passengers', { line: lineLabel, n: String(passengers) }),
      originLabel: placeLabel('squareStation'),
      destLabel: placeLabel('waterfrontStation'),
    };
  }
  if (kind === 'truck') {
    const [o, d] = TRUCK_ROUTES[h1 % TRUCK_ROUTES.length];
    return {
      citizenName,
      roleLabel: t('ctrl.follow.role.truck'),
      originLabel: placeLabel(o),
      destLabel: placeLabel(d),
    };
  }
  if (kind === 'firetruck') {
    return {
      citizenName,
      roleLabel: t('ctrl.follow.role.firetruck'),
      originLabel: placeLabel('fireStation'),
      destLabel: placeLabel('patrol'),
    };
  }
  if (kind === 'ambulance') {
    return {
      citizenName,
      roleLabel: t('ctrl.follow.role.ambulance'),
      originLabel: placeLabel('cityHospital'),
      destLabel: placeLabel('emergencyCall'),
    };
  }
  const [o, d] = CAR_ROUTES[h1 % CAR_ROUTES.length];
  return {
    citizenName,
    roleLabel: t('ctrl.follow.role.car'),
    originLabel: placeLabel(o),
    destLabel: placeLabel(d),
  };
}

/** Toplu taşıma aracının hat etiketi: otomatik Türkçe hat adları etkin dile çevrilir, özel adlar korunur. */
function transitAgentLineLabel(
  lineName: string,
  lineId: number,
  kind: 'bus' | 'tram' | 'metro' | 'train' | 'ferry',
): string {
  return lineName ? transitLineDisplayName({ name: lineName, kind }) : t('ctrl.follow.lineFallback', { id: String(lineId) });
}

/** "Hat adı · Durak n" etiketi (etkin dilde). */
function transitStopLabel(
  tv: { lineName: string; lineId: number; kind: 'bus' | 'tram' | 'metro' | 'train' | 'ferry' },
  stopIdx: number,
): string {
  return t('ctrl.follow.lineStop', { line: transitAgentLineLabel(tv.lineName, tv.lineId, tv.kind), n: String(stopIdx + 1) });
}

function normalizeWeatherCondition(raw: string | null | undefined): WeatherCondition | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (s === 'sunny' || s === 'cloudy' || s === 'rain' || s === 'fog' || s === 'snow') {
    return s;
  }
  return null;
}

function normalizeWeatherSeason(raw: string | null | undefined, month1to12: number): WeatherSeason {
  if (raw) {
    const s = raw.trim().toLowerCase();
    if (s === 'spring' || s === 'summer' || s === 'autumn' || s === 'winter') {
      return s;
    }
  }
  if (month1to12 >= 3 && month1to12 <= 5) return 'spring';
  if (month1to12 >= 6 && month1to12 <= 8) return 'summer';
  if (month1to12 >= 9 && month1to12 <= 11) return 'autumn';
  return 'winter';
}

function normalizeDisasterKind(d: RuntimeDisaster | null | undefined): DisasterKind | null {
  if (!d) return null;
  if (d.remainingDays !== undefined && d.remainingDays <= 0) return null;
  const raw = (d.kind ?? d.type ?? '').trim().toLowerCase();
  if (raw === 'heatwave' || raw === 'storm' || raw === 'quake') {
    return raw;
  }
  return null;
}

// --- Aşama A + B + C + D/E Gerçekçi 3B Bina Sprite Havuzu (Çalışma Zamanı Güvenli) ---

function getBuildingSpritePool(defId: string, zone: ModernZoneType, level: number): readonly string[] {
  switch (defId) {
    // Enerji & Su & Atık
    case 'wind_turbine':
      return ['wind_turbine'];
    case 'coal_plant':
      return ['coal_plant'];
    case 'solar_farm':
      return ['solar_farm'];
    case 'gas_plant':
      return ['gas_plant', 'coal_plant', 'ind_factory_2', 'ind_factory'];
    case 'nuclear_plant':
      return ['nuclear_plant', 'coal_plant', 'gas_plant'];
    case 'power_pylon':
      return ['power_pylon'];
    case 'water_pump':
      return ['water_pump'];
    case 'water_tower':
      return ['water_tower'];
    case 'sewage_outfall':
      return ['sewage_outfall', 'sewage_treatment', 'water_pump'];
    case 'sewage_treatment':
    case 'sewage_treatment_small':
      return ['sewage_treatment', 'water_pump'];
    case 'garbage_depot':
      return ['garbage_depot'];
    case 'incinerator':
      return ['incinerator', 'garbage_depot', 'coal_plant'];
    // Kamu Hizmetleri & Kültür (Aşama A + B + D/E)
    case 'clinic':
      return ['clinic'];
    case 'hospital':
      return ['hospital', 'clinic'];
    case 'fire_station':
      return ['fire_station'];
    case 'police_station':
      return ['police_station'];
    case 'prison_complex':
      return ['prison_complex', 'police_station', 'ind_warehouse'];
    case 'elementary_school':
      return ['elementary_school'];
    case 'high_school':
      return ['high_school', 'elementary_school'];
    case 'university':
      return ['university', 'high_school', 'elementary_school'];
    case 'library':
      return ['library', 'elementary_school', 'com_plaza'];
    case 'science_museum':
      return ['science_museum', 'university', 'library', 'com_plaza'];
    case 'cemetery':
      return ['cemetery', 'park_plaza'];
    case 'crematorium':
      return ['crematorium', 'library', 'clinic'];
    case 'city_park':
      return ['park_plaza'];
    case 'botanical_park':
      return ['botanical_park', 'park_plaza'];
    case 'monument_tower':
      return ['monument_tower', 'off_tower_2', 'park_plaza'];
    // Uzmanlaşma doğrudan kimlik eşlemeleri
    case 'eco_house':
      return ['eco_house', 'res_house_4', 'res_house_3', 'res_house'];
    case 'farm_industry':
      return ['farm_industry', 'ind_workshop', 'ind_warehouse'];
    case 'forestry_mill':
      return ['forestry_mill', 'ind_workshop', 'ind_factory'];
    case 'tourism_hotel':
      return ['tourism_hotel', 'com_plaza_2', 'com_plaza'];
    // Toplu Taşıma Merkezleri (Aşama C)
    case 'bus_depot':
      return ['bus_depot', 'ind_warehouse', 'com_shop'];
    case 'tram_depot':
      return ['tram_depot', 'bus_depot', 'ind_warehouse'];
    case 'metro_entrance':
      return ['metro_entrance', 'com_shop_2', 'com_shop'];
    case 'train_station':
      return ['train_station', 'com_plaza_2', 'ind_warehouse'];
    case 'cargo_station':
      return ['cargo_station', 'ind_warehouse', 'ind_factory'];
    case 'ferry_terminal':
      return ['ferry_terminal', 'water_pump', 'com_shop'];
    case 'taxi_depot':
      return ['taxi_depot', 'bus_depot', 'com_shop'];
    case 'airport_terminal':
      return ['airport_terminal', 'com_plaza_2', 'off_mid'];
    default:
      break;
  }

  // Katalogda açıkça belirtilmiş sprite anahtarı varsa çalışma zamanında dene
  const catEntry = (BUILDING_CATALOG as Record<string, { sprite?: string } | undefined>)[defId];
  if (catEntry && catEntry.sprite && zone === 'none') {
    const clean = catEntry.sprite.startsWith('modern_') ? catEntry.sprite.slice(7) : catEntry.sprite;
    return [clean, defId, 'com_plaza', 'res_house'];
  }

  if (zone === 'res_low') {
    if (level <= 1) return ['res_house', 'res_house_2', 'res_house_3', 'res_house_4'];
    if (level === 2) return ['res_l2_villa', 'res_l2_townhouse', 'res_house_3', 'res_house_4'];
    if (level === 3) return ['res_l3_courtyard', 'res_l3_loft', 'res_apt', 'res_apt_2'];
    if (level === 4) return ['res_l4_coastal', 'res_l4_skygarden', 'res_tower', 'res_tower_2'];
    return ['res_l5_penthouse', 'res_l5_spire', 'res_l4_skygarden', 'res_l4_coastal'];
  }
  if (zone === 'res_high') {
    if (level <= 1) return ['res_apt', 'res_apt_2', 'res_l2_townhouse', 'res_l3_courtyard'];
    if (level === 2) return ['res_l3_courtyard', 'res_apt', 'res_apt_2', 'res_l3_loft'];
    if (level === 3) return ['res_l3_courtyard', 'res_l3_loft', 'res_apt', 'res_apt_2'];
    if (level === 4) return ['res_l4_coastal', 'res_l4_skygarden', 'res_tower', 'res_tower_2'];
    return ['res_l5_penthouse', 'res_l5_spire', 'res_l4_skygarden', 'res_l4_coastal'];
  }
  if (zone === 'com_low') {
    if (level <= 2) return ['com_shop', 'com_shop_2', 'com_bistro', 'com_supermarket'];
    return ['com_market', 'com_plaza', 'com_plaza_2', 'com_dept_store'];
  }
  if (zone === 'com_high') {
    return ['com_market', 'com_plaza', 'com_plaza_2', 'com_dept_store'];
  }
  if (zone === 'ind') {
    if (level <= 2) return ['ind_workshop', 'ind_warehouse', 'ind_bottling', 'ind_factory'];
    return ['ind_factory_2', 'ind_solar_logistics', 'ind_rd_lab', 'ind_robotics'];
  }
  if (zone === 'office') {
    if (level <= 2) return ['off_mid', 'off_mid_2'];
    return ['off_tower', 'off_tower_2', 'off_mid_2', 'off_mid'];
  }
  return ['res_house'];
}

function resolveBuildingSpritePoolWithSpec(
  b: ModernBuilding,
  districtSpec: string,
): { pool: readonly string[]; specKey: string } {
  const bExt = b as unknown as { spriteOverride?: string; specialization?: string };
  const overrideRaw = typeof bExt.spriteOverride === 'string' ? bExt.spriteOverride.trim() : '';
  const basePool = getBuildingSpritePool(b.defId, b.zone, b.level);

  if (overrideRaw) {
    const clean = overrideRaw.startsWith('modern_') ? overrideRaw.slice(7) : overrideRaw;
    return { pool: [clean, ...basePool], specKey: `ovr:${clean}` };
  }

  const spec = (typeof bExt.specialization === 'string' && bExt.specialization !== 'none'
    ? bExt.specialization
    : districtSpec
  ).trim();

  if (spec && spec !== 'none') {
    if (spec === 'agriculture' && b.zone === 'ind') {
      return { pool: ['farm_industry', ...basePool], specKey: 'spec:agriculture' };
    }
    if (spec === 'forestry' && b.zone === 'ind') {
      return { pool: ['forestry_mill', ...basePool], specKey: 'spec:forestry' };
    }
    if ((spec === 'tourism' || spec === 'leisure') && (b.zone === 'com_low' || b.zone === 'com_high')) {
      return { pool: ['tourism_hotel', ...basePool], specKey: `spec:${spec}` };
    }
    if (spec === 'eco_res' && (b.zone === 'res_low' || b.zone === 'res_high')) {
      return { pool: ['eco_house', ...basePool], specKey: 'spec:eco_res' };
    }
    if ((spec === 'oil' || spec === 'ore') && b.zone === 'ind') {
      return { pool: ['ind_factory_2', 'ind_factory', ...basePool], specKey: `spec:${spec}` };
    }
  }

  return { pool: basePool, specKey: '' };
}

function getConstructionSpritePool(level: number, w: number, h: number): readonly string[] {
  const maxDim = Math.max(w, h);
  if (level >= 3 || maxDim >= 3) {
    return ['const_crane_high', 'const_scaffold_mid', 'const_site_small'];
  }
  if (level >= 2 || maxDim >= 2) {
    return ['const_scaffold_mid', 'const_site_small'];
  }
  return ['const_site_small', 'const_scaffold_mid'];
}

function getRoadStyle(code: number): RoadStyleDef {
  const rt = ROAD_CODE_TO_TYPE[code] ?? 'road_2l';
  switch (rt) {
    case 'highway':
      return {
        rt,
        asphaltHalf: 0.42,
        curbHalf: 0.49,
        asphaltColor: ROAD_HIGHWAY_ASPHALT,
        curbColor: 0x898f98,
        isHighway: true,
      };
    case 'highway_ramp':
      return {
        rt,
        asphaltHalf: 0.34,
        curbHalf: 0.41,
        asphaltColor: ROAD_ASPHALT_DARK,
        curbColor: 0x8a9099,
        isHighway: true,
      };
    case 'road_6l':
      return {
        rt,
        asphaltHalf: 0.41,
        curbHalf: 0.49,
        asphaltColor: ROAD_ASPHALT_DARK,
        curbColor: ROAD_SIDEWALK,
        isHighway: false,
      };
    case 'road_4l_tree':
      return {
        rt,
        asphaltHalf: 0.38,
        curbHalf: 0.47,
        asphaltColor: ROAD_ASPHALT,
        curbColor: ROAD_SIDEWALK,
        isHighway: false,
      };
    default:
      return {
        rt,
        asphaltHalf: 0.3,
        curbHalf: 0.42,
        asphaltColor: ROAD_ASPHALT,
        curbColor: ROAD_SIDEWALK,
        isHighway: false,
      };
  }
}

function computeDaylight(hourRaw: number): DaylightPalette {
  const hour = ((hourRaw % 24) + 24) % 24;
  let night = 0;
  let sunset = 0;
  if (hour < 4.5 || hour >= 20.5) {
    night = 1;
  } else if (hour < 7.0) {
    const t = (hour - 4.5) / 2.5;
    night = 1 - t;
    sunset = Math.sin(t * Math.PI) * 0.85;
  } else if (hour >= 17.0 && hour < 20.5) {
    const t = (hour - 17.0) / 3.5;
    night = clamp((hour - 18.2) / 2.3, 0, 1);
    sunset = Math.sin(t * Math.PI);
  }

  let lightStrength = 0;
  if (hour < 5.0 || hour > 19.6) {
    lightStrength = 1;
  } else if (hour < 6.5) {
    lightStrength = (6.5 - hour) / 1.5;
  } else if (hour > 18.5) {
    lightStrength = (hour - 18.5) / 1.1;
  }

  // Gün içi renk tonlaması artık sprite başına değil, katman tint'i olarak (applyDayGrade) uygulanır;
  // ground/buildingTint yalnızca hava durumu tonlamasının nötr tabanıdır.
  const groundTint = 0xffffff;
  const buildingTint = 0xffffff;
  const grade = computeDayGrade(hour);

  const shadowScale = 1 + sunset * 0.45;
  return {
    night,
    sunset,
    lightStrength,
    groundTint,
    buildingTint,
    shadowAlpha: 0.28 * (1 - night * 0.45),
    shadowDx: 10 * shadowScale,
    shadowDy: 6 * shadowScale,
    grade,
    objectGrade: computeObjectGrade(grade),
    windowLight: computeWindowDarkness(hour),
    lampLight: computeLampStrength(hour),
  };
}

function drawDiamond(g: Graphics, gx: number, gy: number, inset = 0): Graphics {
  const x0 = gx + inset;
  const y0 = gy + inset;
  const x1 = gx + 1 - inset;
  const y1 = gy + 1 - inset;
  return g.poly([
    isoX(x0, y0),
    isoY(x0, y0),
    isoX(x1, y0),
    isoY(x1, y0),
    isoX(x1, y1),
    isoY(x1, y1),
    isoX(x0, y1),
    isoY(x0, y1),
  ]);
}

function drawFootprintDiamond(g: Graphics, gx: number, gy: number, w: number, h: number, inset = 0): Graphics {
  const x0 = gx + inset;
  const y0 = gy + inset;
  const x1 = gx + w - inset;
  const y1 = gy + h - inset;
  if (w > 2 || h > 2) {
    // Büyük alanlar (harita karesi, büyük yapı) kenar boyunca karo karo örneklenir → kontur araziyi izler
    const pts: number[] = [];
    const nx = Math.max(1, Math.ceil(x1 - x0));
    const ny = Math.max(1, Math.ceil(y1 - y0));
    for (let i = 0; i < nx; i++) {
      const xx = x0 + ((x1 - x0) * i) / nx;
      pts.push(isoX(xx, y0), isoY(xx, y0));
    }
    for (let j = 0; j < ny; j++) {
      const yy = y0 + ((y1 - y0) * j) / ny;
      pts.push(isoX(x1, yy), isoY(x1, yy));
    }
    for (let i = nx; i > 0; i--) {
      const xx = x0 + ((x1 - x0) * i) / nx;
      pts.push(isoX(xx, y1), isoY(xx, y1));
    }
    for (let j = ny; j > 0; j--) {
      const yy = y0 + ((y1 - y0) * j) / ny;
      pts.push(isoX(x0, yy), isoY(x0, yy));
    }
    return g.poly(pts);
  }
  return g.poly([
    isoX(x0, y0),
    isoY(x0, y0),
    isoX(x1, y0),
    isoY(x1, y0),
    isoX(x1, y1),
    isoY(x1, y1),
    isoX(x0, y1),
    isoY(x0, y1),
  ]);
}

function drawDashedLine(
  g: Graphics,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dashLen: number,
  gapLen: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return;
  const ux = dx / dist;
  const uy = dy / dist;
  const step = dashLen + gapLen;
  for (let d = 0; d < dist; d += step) {
    const end = Math.min(dist, d + dashLen);
    g.moveTo(x0 + ux * d, y0 + uy * d);
    g.lineTo(x0 + ux * end, y0 + uy * end);
  }
}

// --- Tekil Prosedürel Çok-Tonlu Gerçekçi Ağaç Atlası (1 Draw Call, 8 Çeşit) ---

function getSharedTreeFrames(): Texture[] {
  if (sharedTreeFrames) return sharedTreeFrames;

  const cell = 128;
  const cols = 4;
  const rows = 2;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    sharedTreeFrames = [Texture.EMPTY];
    return sharedTreeFrames;
  }

  const drawFoliagePuff = (
    cx: number,
    cy: number,
    r: number,
    dark: string,
    mid: string,
    light: string,
    seed: number,
  ) => {
    const grad = ctx.createRadialGradient(cx - r * 0.34, cy - r * 0.36, r * 0.1, cx, cy, r);
    grad.addColorStop(0, light);
    grad.addColorStop(0.56, mid);
    grad.addColorStop(1, dark);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Yaprak dokusu noktacıkları (sol-üst güneş vurgusu + koyu derinlik)
    for (let i = 0; i < 9; i++) {
      const a = hashCell(seed, i, 13) * Math.PI * 2;
      const dist = Math.sqrt(hashCell(seed, i, 29)) * r * 0.72;
      const lx = cx + Math.cos(a) * dist;
      const ly = cy + Math.sin(a) * dist;
      const lr = 1.6 + hashCell(seed, i, 47) * 2.8;
      ctx.fillStyle = lx - cx + (ly - cy) < 0 ? light : dark;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.arc(lx, ly, lr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const palettes: ReadonlyArray<{ dark: string; mid: string; light: string; trunk: string; kind: 'oak' | 'pine' | 'cluster' }> = [
    { dark: '#1f361e', mid: '#32542e', light: '#547d43', trunk: '#4c3a2b', kind: 'oak' },
    { dark: '#233b22', mid: '#3c5e34', light: '#668b4b', trunk: '#524030', kind: 'oak' },
    { dark: '#1a3022', mid: '#2b4d34', light: '#48734d', trunk: '#443528', kind: 'pine' },
    { dark: '#2d4121', mid: '#486632', light: '#759148', trunk: '#594533', kind: 'oak' },
    { dark: '#1b3220', mid: '#2d4f30', light: '#4b7546', trunk: '#4a3829', kind: 'cluster' },
    { dark: '#253920', mid: '#3a572f', light: '#5c8144', trunk: '#503d2d', kind: 'cluster' },
    { dark: '#162b1f', mid: '#244530', light: '#3d6947', trunk: '#3e3024', kind: 'pine' },
    { dark: '#283d22', mid: '#426133', light: '#6b8c4c', trunk: '#544232', kind: 'cluster' },
  ];

  for (let idx = 0; idx < 8; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * cell;
    const oy = row * cell;
    const baseX = ox + cell * 0.48;
    const baseY = oy + cell * 0.84;
    const pal = palettes[idx];

    ctx.save();
    // Sağ-alta yumuşak düşen yer gölgesi
    const sGrad = ctx.createRadialGradient(baseX + 12, baseY + 2, 4, baseX + 12, baseY + 2, 34);
    sGrad.addColorStop(0, 'rgba(14, 24, 16, 0.44)');
    sGrad.addColorStop(0.65, 'rgba(14, 24, 16, 0.2)');
    sGrad.addColorStop(1, 'rgba(14, 24, 16, 0)');
    ctx.fillStyle = sGrad;
    ctx.beginPath();
    ctx.ellipse(baseX + 12, baseY + 2, 34, 17, 0.08, 0, Math.PI * 2);
    ctx.fill();

    if (pal.kind === 'pine') {
      // Akdeniz çamı / servi gövdesi & katmanlı iğne yapraklı taç
      ctx.fillStyle = pal.trunk;
      ctx.beginPath();
      ctx.moveTo(baseX - 4, baseY);
      ctx.lineTo(baseX + 4, baseY);
      ctx.lineTo(baseX + 2, baseY - 34);
      ctx.lineTo(baseX - 2, baseY - 34);
      ctx.closePath();
      ctx.fill();

      drawFoliagePuff(baseX, baseY - 36, 22, pal.dark, pal.mid, pal.light, idx * 31 + 1);
      drawFoliagePuff(baseX - 11, baseY - 46, 17, pal.dark, pal.mid, pal.light, idx * 31 + 2);
      drawFoliagePuff(baseX + 10, baseY - 44, 16, pal.dark, pal.mid, pal.light, idx * 31 + 3);
      drawFoliagePuff(baseX - 2, baseY - 62, 16, pal.dark, pal.mid, pal.light, idx * 31 + 4);
      drawFoliagePuff(baseX - 1, baseY - 76, 11, pal.dark, pal.mid, pal.light, idx * 31 + 5);
    } else if (pal.kind === 'cluster') {
      // İkili/üçlü doğal ağaç kümesi (orman yoğunluğu ve organik siluet)
      const offsets: ReadonlyArray<[number, number, number]> = [
        [-14, -4, 0.85],
        [13, -1, 0.8],
        [0, 3, 1.0],
      ];
      for (let k = 0; k < offsets.length; k++) {
        const [dx, dy, sc] = offsets[k];
        const tx = baseX + dx;
        const ty = baseY + dy;
        ctx.fillStyle = pal.trunk;
        ctx.fillRect(tx - 2.5 * sc, ty - 22 * sc, 5 * sc, 22 * sc);
        drawFoliagePuff(tx + 5 * sc, ty - 26 * sc, 17 * sc, pal.dark, pal.mid, pal.light, idx * 43 + k * 7);
        drawFoliagePuff(tx - 8 * sc, ty - 31 * sc, 18 * sc, pal.dark, pal.mid, pal.light, idx * 43 + k * 7 + 1);
        drawFoliagePuff(tx - 1 * sc, ty - 42 * sc, 16 * sc, pal.dark, pal.mid, pal.light, idx * 43 + k * 7 + 2);
      }
    } else {
      // Geniş yapraklı Akdeniz meşe/çınar ağacı
      ctx.fillStyle = pal.trunk;
      ctx.beginPath();
      ctx.moveTo(baseX - 5.5, baseY);
      ctx.lineTo(baseX + 5.5, baseY);
      ctx.lineTo(baseX + 3, baseY - 28);
      ctx.lineTo(baseX - 3, baseY - 28);
      ctx.closePath();
      ctx.fill();
      // Güneş tarafı kabuk vurgusu
      ctx.fillStyle = '#6c5642';
      ctx.fillRect(baseX - 3, baseY - 26, 2, 24);

      drawFoliagePuff(baseX + 12, baseY - 34, 20, pal.dark, pal.mid, pal.light, idx * 23 + 1);
      drawFoliagePuff(baseX - 13, baseY - 36, 21, pal.dark, pal.mid, pal.light, idx * 23 + 2);
      drawFoliagePuff(baseX + 2, baseY - 46, 23, pal.dark, pal.mid, pal.light, idx * 23 + 3);
      drawFoliagePuff(baseX - 8, baseY - 54, 17, pal.dark, pal.mid, pal.light, idx * 23 + 4);
      drawFoliagePuff(baseX + 9, baseY - 50, 14, pal.dark, pal.mid, pal.light, idx * 23 + 5);
    }
    ctx.restore();
  }

  sharedTreeBaseTex = Texture.from(canvas);
  sharedTreeBaseTex.source.scaleMode = 'linear';
  sharedTreeFrames = [];
  for (let idx = 0; idx < 8; idx++) {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    sharedTreeFrames.push(
      new Texture({
        source: sharedTreeBaseTex.source,
        frame: new Rectangle(col * cell, row * cell, cell, cell),
      }),
    );
  }
  return sharedTreeFrames;
}

// --- Tekil Prosedürel Crisp Vektör Uyarı Rozeti Atlası (Sıfır Emoji, 1 Draw Call) ---

function getSharedAlertTextures(): Map<ModernAlertKind, Texture> {
  if (sharedAlertTextures) return sharedAlertTextures;

  const size = 64;
  const cols = ALL_ALERT_KINDS.length;
  const canvas = document.createElement('canvas');
  canvas.width = cols * size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const map = new Map<ModernAlertKind, Texture>();

  if (!ctx) {
    sharedAlertTextures = map;
    return map;
  }

  for (let i = 0; i < cols; i++) {
    const kind = ALL_ALERT_KINDS[i];
    const meta = ALERT_META[kind];
    const ox = i * size;
    const cx = ox + size * 0.5;
    const cy = size * 0.5;

    ctx.save();
    // Hafif dış gölge
    ctx.beginPath();
    ctx.arc(cx, cy + 2.5, 24, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.52)';
    ctx.fill();

    // Temiz koyu-lacivert yuvarlak rozet gövdesi (#131824)
    ctx.beginPath();
    ctx.arc(cx, cy, 22.5, 0, Math.PI * 2);
    ctx.fillStyle = '#131824';
    ctx.fill();

    // Parlak renkli dış halka
    ctx.lineWidth = 3.6;
    ctx.strokeStyle = meta.ringHex;
    ctx.stroke();

    // İnce iç ışıltı halkası
    ctx.beginPath();
    ctx.arc(cx, cy, 19, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.stroke();

    // Keskin vektör glifler (sıfır emoji!)
    ctx.fillStyle = meta.glyphHex;
    ctx.strokeStyle = meta.glyphHex;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (kind) {
      case 'fire': {
        // Alev: dış dil + iç çekirdek
        ctx.beginPath();
        ctx.moveTo(cx + 1, cy - 14);
        ctx.bezierCurveTo(cx + 3, cy - 6, cx + 12, cy - 2, cx + 9, cy + 7);
        ctx.quadraticCurveTo(cx + 6, cy + 13, cx, cy + 13);
        ctx.quadraticCurveTo(cx - 8, cy + 13, cx - 9.5, cy + 5);
        ctx.bezierCurveTo(cx - 10, cy - 1, cx - 5, cy - 3, cx - 5.5, cy - 8);
        ctx.bezierCurveTo(cx - 2, cy - 6, cx - 1, cy - 9, cx + 1, cy - 14);
        ctx.closePath();
        ctx.fillStyle = '#ff6a2a';
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx + 0.5, cy - 3);
        ctx.bezierCurveTo(cx + 6, cy + 3, cx + 5, cy + 11, cx, cy + 11);
        ctx.bezierCurveTo(cx - 5.5, cy + 11, cx - 5, cy + 4, cx + 0.5, cy - 3);
        ctx.closePath();
        ctx.fillStyle = '#ffe07a';
        ctx.fill();
        break;
      }
      case 'crime': {
        // Tepe lambası: mavi/kırmızı kubbe + ışınlar
        ctx.beginPath();
        ctx.arc(cx, cy + 5, 8.5, Math.PI, Math.PI * 1.5);
        ctx.lineTo(cx, cy + 5);
        ctx.closePath();
        ctx.fillStyle = '#4d9bff';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy + 5, 8.5, Math.PI * 1.5, Math.PI * 2);
        ctx.lineTo(cx, cy + 5);
        ctx.closePath();
        ctx.fillStyle = '#ff5266';
        ctx.fill();
        ctx.fillStyle = meta.glyphHex;
        ctx.fillRect(cx - 11, cy + 6.5, 22, 4);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 7);
        ctx.lineTo(cx, cy - 13);
        ctx.moveTo(cx - 7.5, cy - 4.5);
        ctx.lineTo(cx - 11.5, cy - 9);
        ctx.moveTo(cx + 7.5, cy - 4.5);
        ctx.lineTo(cx + 11.5, cy - 9);
        ctx.stroke();
        break;
      }
      case 'no_power': {
        // Parlak kehribar şimşek (⚡ poligonu)
        ctx.beginPath();
        ctx.moveTo(cx + 3, cy - 13);
        ctx.lineTo(cx - 8, cy + 1);
        ctx.lineTo(cx - 1, cy + 1);
        ctx.lineTo(cx - 4, cy + 13);
        ctx.lineTo(cx + 8, cy - 2);
        ctx.lineTo(cx + 1, cy - 2);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'no_water': {
        // Parlak camgöbeği su damlası
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.bezierCurveTo(cx + 10, cy - 1, cx + 10, cy + 10, cx, cy + 12);
        ctx.bezierCurveTo(cx - 10, cy + 10, cx - 10, cy - 1, cx, cy - 13);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx - 3, cy + 4, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e0faff';
        ctx.fill();
        break;
      }
      case 'dirty_water': {
        // Bulanık yeşil damla + üç leke
        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.bezierCurveTo(cx + 10, cy - 1, cx + 10, cy + 10, cx, cy + 12);
        ctx.bezierCurveTo(cx - 10, cy + 10, cx - 10, cy - 1, cx, cy - 13);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#4a4a12';
        for (const [dx, dy, r] of [
          [-3, 3, 2.4],
          [3, 0, 1.8],
          [2, 7, 2.1],
        ]) {
          ctx.beginPath();
          ctx.arc(cx + dx, cy + dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case 'no_sewage': {
        // Sıcak turuncu boru + dalga simgesi
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 6);
        ctx.lineTo(cx + 2, cy - 6);
        ctx.quadraticCurveTo(cx + 8, cy - 6, cx + 8, cy);
        ctx.lineTo(cx + 8, cy + 3);
        ctx.stroke();
        // Flanş
        ctx.fillRect(cx - 13, cy - 10, 3.5, 8);
        // Altta dalga çizgisi
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - 10, cy + 9);
        ctx.quadraticCurveTo(cx - 5, cy + 5, cx, cy + 9);
        ctx.quadraticCurveTo(cx + 5, cy + 13, cx + 10, cy + 9);
        ctx.stroke();
        break;
      }
      case 'garbage': {
        // Parlak turuncu çöp kutusu vektörü (kapak + gövde + şeritler)
        ctx.fillRect(cx - 10, cy - 9, 20, 3);
        ctx.fillRect(cx - 4, cy - 12.5, 8, 3);
        ctx.beginPath();
        ctx.moveTo(cx - 8, cy - 4.5);
        ctx.lineTo(cx + 8, cy - 4.5);
        ctx.lineTo(cx + 6.5, cy + 12);
        ctx.lineTo(cx - 6.5, cy + 12);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#131824';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 3, cy - 1.5);
        ctx.lineTo(cx - 2.5, cy + 8.5);
        ctx.moveTo(cx, cy - 1.5);
        ctx.lineTo(cx, cy + 8.5);
        ctx.moveTo(cx + 3, cy - 1.5);
        ctx.lineTo(cx + 2.5, cy + 8.5);
        ctx.stroke();
        break;
      }
      case 'no_road': {
        // Kızıl mercan yol + yasak çizgisi
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy - 10);
        ctx.lineTo(cx + 4, cy - 10);
        ctx.lineTo(cx + 9, cy + 10);
        ctx.lineTo(cx - 9, cy + 10);
        ctx.closePath();
        ctx.fillStyle = 'rgba(251, 113, 133, 0.32)';
        ctx.fill();
        ctx.strokeStyle = meta.glyphHex;
        ctx.lineWidth = 2.4;
        ctx.stroke();
        // Orta kesik
        ctx.beginPath();
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx, cy - 1);
        ctx.moveTo(cx, cy + 3);
        ctx.lineTo(cx, cy + 7);
        ctx.stroke();
        // Çapraz yasak çizgisi
        ctx.strokeStyle = '#ff4d6d';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 11);
        ctx.lineTo(cx + 11, cy + 11);
        ctx.stroke();
        break;
      }
      case 'high_pollution': {
        // Mor duman bulutu / kirlilik simgesi
        ctx.beginPath();
        ctx.arc(cx - 5, cy + 3, 6.2, 0, Math.PI * 2);
        ctx.arc(cx + 4, cy + 3, 5.8, 0, Math.PI * 2);
        ctx.arc(cx - 1, cy - 3, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#131824';
        ctx.beginPath();
        ctx.arc(cx - 3.5, cy + 1, 1.8, 0, Math.PI * 2);
        ctx.arc(cx + 3.5, cy + 1, 1.8, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'high_noise': {
        // Hoparlör + ses dalgaları
        ctx.beginPath();
        ctx.moveTo(cx - 11, cy - 3.5);
        ctx.lineTo(cx - 5, cy - 3.5);
        ctx.lineTo(cx + 1, cy - 9);
        ctx.lineTo(cx + 1, cy + 9);
        ctx.lineTo(cx - 5, cy + 3.5);
        ctx.lineTo(cx - 11, cy + 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx + 2, cy, 6, -0.75, 0.75);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + 2, cy, 10.5, -0.75, 0.75);
        ctx.stroke();
        break;
      }
      case 'no_workers': {
        // Kehribar kişi silueti + ünlem
        ctx.beginPath();
        ctx.arc(cx - 3, cy - 6, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx - 3, cy + 11, 9.5, Math.PI, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.fillRect(cx + 7.5, cy - 9, 3, 10);
        ctx.fillRect(cx + 7.5, cy + 4, 3, 3.2);
        break;
      }
      case 'no_customers': {
        // Alışveriş çantası vektörü
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy - 6, 4.5, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(cx - 8.5, cy - 5, 17, 15, 2.5);
        ctx.fill();
        ctx.fillStyle = '#131824';
        ctx.fillRect(cx - 4.5, cy + 1, 9, 2.5);
        break;
      }
      case 'high_tax': {
        // Para birimi (₵) + yukarı ok
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.arc(cx - 2, cy + 1, 7.2, 0.65, Math.PI * 2 - 0.65);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy - 9.5);
        ctx.lineTo(cx - 2, cy + 11.5);
        ctx.stroke();
        // Küçük yukarı ok
        ctx.beginPath();
        ctx.moveTo(cx + 8.5, cy + 6);
        ctx.lineTo(cx + 8.5, cy - 7);
        ctx.lineTo(cx + 5, cy - 3);
        ctx.moveTo(cx + 8.5, cy - 7);
        ctx.lineTo(cx + 12, cy - 3);
        ctx.stroke();
        break;
      }
      case 'unhappy': {
        // Üzgün yüz vektörü
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx - 4, cy - 3, 1.8, 0, Math.PI * 2);
        ctx.arc(cx + 4, cy - 3, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, cy + 7.5, 5, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }

  sharedAlertBaseTex = Texture.from(canvas);
  sharedAlertBaseTex.source.scaleMode = 'linear';
  for (let i = 0; i < cols; i++) {
    const kind = ALL_ALERT_KINDS[i];
    map.set(
      kind,
      new Texture({
        source: sharedAlertBaseTex.source,
        frame: new Rectangle(i * size, 0, size, size),
      }),
    );
  }
  sharedAlertTextures = map;
  return map;
}

export class ModernRenderer implements IModernRenderer {
  private readonly app: Application;
  private game: ModernGame;
  private mounted = false;
  private langUnsub: (() => void) | null = null;

  // Sahne hiyerarşisi
  private readonly root = new Container();
  private readonly world = new Container();
  private readonly terrainLayer = new Container();
  private readonly terrainIsoPlane = new Container();
  private readonly terrainRotated = new Container();
  private readonly terrainMeshLayer = new Container();
  private readonly terrainSkirtG = new Graphics();
  private terrainFieldDirty = true;
  private readonly waterAnimLayer = new Graphics();
  private readonly districtLayer = new Graphics();
  private readonly zoneLayer = new Container();
  private readonly roadLayer = new Container();
  private readonly wetRoadSheenLayer = new Graphics();
  private readonly forestLayer = new Container();
  private readonly forestBackLayer = new Container();
  private readonly railMask = new RailMaskCache();
  private readonly transitLayer = new Graphics();
  private readonly transitView = new ModernTransitView();
  private transitSigTimer = 0;
  private lastTransitQuickSig = '';
  private readonly overlayLayer = new Container();
  private readonly undergroundVeilLayer = new Graphics();
  private readonly pipeLayer = new Container();
  private readonly shadowLayer = new Container();
  private readonly followRingLayer = new Graphics();
  private readonly pedestrianLayer = new Container();
  private readonly vehiclesLayer = new Container();
  private readonly emergencyView = new ModernEmergencyView(
    {
      isoX,
      isoY,
      laneDist: (code) => this.vehicleLaneDist(code, 0),
      isRoundabout: (cell) => this.trafficWorld.isRoundabout?.(cell) ?? false,
      roadLift: (a, b, tt, gx, gy, out) => {
        vehicleRoadLift(this.game.state.grid, a, b, tt, out, gx, gy);
      },
      buildingHeight: (id) => this.buildingSprites.get(id)?.renderH ?? 40,
      alertTexture: (kind) => getSharedAlertTextures().get(kind),
    },
    this.vehiclesLayer,
  );
  /** Su kirliliği katmanı için kimlik → bina tablosu (günde bir tazelenir). */
  private readonly wqBuildings = new Map<number, ModernBuilding>();
  private wqMapTick = -1;
  /** Gün içi kesir (0..1): olay ekipleri iki sim günü arasında akıcı ilerler. */
  private dayFraction = 0;
  private readonly objectsLayer = new Container();
  private readonly constructionLayer = new Graphics();
  private readonly wireLayer = new Graphics();
  private readonly staticNightLightsLayer = new Container();
  private readonly vehicleLightsLayer = new Container();
  private readonly districtLabelLayer = new Container();
  private readonly districtLabelBg = new Graphics();
  private readonly tileBorderLayer = new Graphics();
  private readonly tileLabelLayer = new Container();
  private readonly selectionLayer = new Graphics();
  private readonly previewLayer = new Graphics();
  private readonly previewGhostSprite = new Sprite(Texture.EMPTY);
  private readonly previewPill = new Container();
  private readonly previewPillBg = new Graphics();
  private readonly previewPillText = new Text({
    text: '',
    style: {
      fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      fontSize: 12,
      fontWeight: '600',
      fill: 0xf1f5f9,
    },
  });
  private readonly alertLayer = new Container();
  /** Ekran uzayı gerçek zamanlı hava/afet katmanı (sıfır dünya aşırı çizimi, sıfır GC!). */
  private readonly weatherLayer = new Graphics();

  private readonly camera: ModernCamera;

  // Chunk havuzu (16×16 = 81 chunk)
  private chunkCols = 0;
  private chunkRows = 0;
  private chunks: ChunkSlot[] = [];

  // Durum bayrakları
  private overlay: ModernOverlay = 'none';
  private undergroundMode = false;
  private tileBuyMode = false;
  private preview: ModernPreviewState | null = null;
  private selectedBuildingId: number | null = null;
  private hoveredCell: { gx: number; gy: number } | null = null;
  private dayHour = 13.5;
  private daylight: DaylightPalette = computeDaylight(13.5);

  private dirtyTerrain = true;
  private checkTerrainHashes = false;
  private allTerrainBaked = false;
  private dirtyBuildings = true;
  private buildingsSortDirty = false;
  private dirtyWires = true;
  private dirtyDistricts = true;
  private dirtyTransit = true;
  private dirtyNightLights = true;
  private cachedNightGrid: GridRect | null = null;
  private dirtyTileBorders = true;
  private dirtyTileLabels = true;
  private dirtyUndergroundVeil = true;
  private dirtyPreview = true;
  private dirtySelection = true;
  private dirtyRoadCache = true;
  private dirtyPylons = true;
  private dirtyAlerts = true;

  // Statik katman değişiklik imzaları (2.400+ nüfusta gereksiz clear/rebuild'i sıfırlar)
  private lastRoadGridHash = -1;
  private lastDistrictSig = '';
  private lastTransitSig = '';
  private lastPylonSig = '';
  private lastTileBorderSig = '';
  private lastShadowSig = '';
  private lastNightSig = '';
  private constructionLayerHasContent = false;

  // Gerçek A* Kent Güzergâh Havuzu
  private cachedTrips: SmartCityTrip[] = [];
  private tripPoolCursor = 0;
  private lastTripRoadCount = -1;
  private lastTripRoadHash = -1;
  private lastTripBuildingCount = -1;
  private dirtyTrips = true;

  // Gerçek zamanlı hava durumu, mevsim ve afet görsel katmanı (sıfır GC typed arrays)
  private weatherPreview: WeatherCondition | null = null;
  private effectiveWeather: WeatherCondition = 'sunny';
  private activeDisasterKind: DisasterKind | null = null;
  private effectiveBuildingTint = 0xffffff;
  private lastAtmosphereKey = '';
  private lastQuakeKey = '';
  private wetSheenTimer = 0;

  private readonly rainCount = 160;
  private readonly rainX = new Float32Array(160);
  private readonly rainY = new Float32Array(160);
  private readonly rainLen = new Float32Array(160);
  private readonly rainSpeed = new Float32Array(160);
  private readonly snowCount = 110;
  private readonly snowX = new Float32Array(110);
  private readonly snowY = new Float32Array(110);
  private readonly snowR = new Float32Array(110);
  private readonly snowSpeed = new Float32Array(110);
  private readonly snowPhase = new Float32Array(110);

  // Vatandaş & araç takip kamerası
  private followedVehicleId: number | null = null;
  private readonly districtSpecMap = new Map<number, string>();

  private lastLoadedTexCount = 0;
  private texCheckTimer = 0;
  private lastCameraVersion = -1;
  private cachedVisBounds: ModernWorldBounds = { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 };
  private cachedVisGrid: GridRect = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
  private hasVisibleWater = false;
  private hasActiveConstruction = false;
  private constructionTimer = 0;
  private tileBuyPulseTimer = 0;

  // Bina, Direk & Etiket önbellekleri
  private buildingSprites = new Map<number, BuildingSpriteRecord>();
  private readonly activeBuildingIds = new Set<number>();
  private readonly shadowVisibleList: ModernBuilding[] = [];
  private shadowPool: Sprite[] = [];
  private nightLightPool: Sprite[] = [];
  // Gece aydınlatması: cephe pencereleri / sokak lambası havuzları (staticNightLightsLayer altında iki toplu katman)
  private readonly windowGlowLayer = new Container();
  private readonly lampGlowLayer = new Container();
  private lampGlowPool: Sprite[] = [];
  private lampPostPool: Sprite[] = [];
  private lampSpots: LampSpot[] = [];
  private lampSpotCount = 0;
  private lastLampSig = '';
  private cachedLampGrid: GridRect | null = null;
  private lampVersion = 0;
  private lastLightBucket = -1;
  private lastZoomBoostQ = -1;
  private readonly facadeOccluders = new FacadeOccluders();
  private weatherGroundTint = 0xffffff;
  private weatherRoadTint = 0xffffff;
  private weatherForestTint = 0xffffff;
  private lastAppliedGrade = '';
  // Ekran-uzayı atmosfer: gece vinyeti + şafak/gün batımı ufuk parıltısı (2 tam ekran quad)
  private readonly atmoVignette = new Sprite(Texture.EMPTY);
  private readonly atmoHorizon = new Sprite(Texture.EMPTY);
  private lastAtmoOverlayKey = '';
  private vehicleLightPool: Sprite[] = [];
  private pylonSprites = new Map<number, Sprite>();
  private readonly vehicleLiftScratch: VehicleLiftResult = { liftPx: 0, inTunnel: false };
  private pylonTowerCells: number[] = [];
  private districtLabels: Text[] = [];

  // Canlı trafik araçları + Toplu taşıma araçları + Kaldırım yayaları
  private roadCells: number[] = [];
  private vehicles: VehicleAgent[] = [];
  private readonly trafficPlanner = new TrafficPlanner();
  private trafficPlanAgents: TrafficPlanAgent[] = [];
  private trafficPlanOut = createTrafficPlanOutput(96);
  private readonly trafficPose: TrafficPose = { x: 0, y: 0, hx: 1, hy: 0 };
  private readonly trafficStep: TrafficSpeedStep = { speed: 0, advance: 0 };
  private readonly trafficRingLeg = { id: 0, from: 0, to: 0, dir: 0, nextDir: -1, prevDir: -1, slot: 0, nextSlot: 0, t: 0 };
  private trafficClock = 0;
  private junctionMask: Uint8Array | null = null;
  private junctionMaskHash = -1;
  private readonly signalGreenCache = new Map<number, number>();
  private signalCacheTimer = 0;
  private laneDistTable: Float32Array | null = null;
  private transitVehicles: TransitVehicleAgent[] = [];
  private transitTurns: ReadonlySet<number> = new Set();
  private transitFitSig = '';
  private nextVehicleId = 1;
  private pedestrians: PedestrianAgent[] = [];
  private pedestrianPool: Sprite[] = [];
  private pedestrianSpawnPool: number[] = [];
  private dirtyPedestrianSpawn = true;
  private lastPedestrianSpawnSig = '';
  private pedestrianRngState = 133791;

  // Uyarı rozeti havuzu (Saf Sprite — sıfır Graphics.clear()!)
  private alertPool: Sprite[] = [];
  private readonly alertPlacedX: number[] = [];
  private readonly alertPlacedY: number[] = [];
  private tileLabels: Text[] = [];

  // Zamanlayıcılar & FPS
  private elapsed = 0;
  private waterTimer = 0;
  private alertTimer = 0;
  private fpsSmoothed = 60;
  private quality: QualityProfile = QUALITY_PROFILES.high;
  private baseResolution = 0;

  constructor(app: Application, game: ModernGame) {
    this.app = app;
    this.game = game;

    // 2.000+ nüfusta her karede sıralama yapmamak için el ile yalnızca dirty olduğunda sırala
    this.objectsLayer.sortableChildren = false;
    this.pedestrianLayer.sortableChildren = false;
    // Araçlar ekran-Y derinliğine göre sıralanır (≤200 sprite; kavşakta doğru önde/arkada çizim)
    this.vehiclesLayer.sortableChildren = true;
    this.shadowLayer.sortableChildren = false;
    this.staticNightLightsLayer.sortableChildren = false;
    this.staticNightLightsLayer.blendMode = 'add';
    this.windowGlowLayer.sortableChildren = false;
    this.lampGlowLayer.sortableChildren = false;
    this.staticNightLightsLayer.addChild(this.lampGlowLayer, this.windowGlowLayer);
    this.vehicleLightsLayer.sortableChildren = false;
    this.vehicleLightsLayer.blendMode = 'add';

    // Sıfır GC ekran-uzayı yağmur/kar parçacık havuzlarını deterministik doldur
    for (let i = 0; i < this.rainCount; i++) {
      this.rainX[i] = hashCell(i, 17, 301);
      this.rainY[i] = hashCell(i, 43, 307);
      this.rainLen[i] = 11 + hashCell(i, 71, 311) * 14;
      this.rainSpeed[i] = 1.05 + hashCell(i, 97, 313) * 0.65;
    }
    for (let i = 0; i < this.snowCount; i++) {
      this.snowX[i] = hashCell(i, 23, 401);
      this.snowY[i] = hashCell(i, 59, 409);
      this.snowR[i] = 1.3 + hashCell(i, 83, 419) * 2.1;
      this.snowSpeed[i] = 0.08 + hashCell(i, 107, 421) * 0.11;
      this.snowPhase[i] = hashCell(i, 131, 431) * Math.PI * 2;
    }
    this.weatherLayer.visible = false;
    this.wetRoadSheenLayer.visible = false;
    this.followRingLayer.visible = false;

    // 2:1 izometrik arazi düzlemi: döndür +45° → Y ekseninde 0.5 sıkıştır = tam isoX/isoY eşlemesi
    this.terrainRotated.rotation = Math.PI / 4;
    this.terrainIsoPlane.scale.set(1, 0.5);
    this.terrainIsoPlane.addChild(this.terrainRotated);
    this.terrainLayer.addChild(this.terrainIsoPlane, this.terrainMeshLayer, this.terrainSkirtG);

    this.previewGhostSprite.visible = false;
    this.previewGhostSprite.anchor.set(0.5, 0.99);
    this.previewGhostSprite.alpha = 0.62;

    this.previewPill.visible = false;
    this.previewPill.addChild(this.previewPillBg, this.previewPillText);
    this.districtLabelLayer.addChild(this.districtLabelBg);

    this.world.addChild(
      this.terrainLayer,
      this.waterAnimLayer,
      this.districtLayer,
      this.zoneLayer,
      this.forestBackLayer,
      this.roadLayer,
      this.wetRoadSheenLayer,
      this.forestLayer,
      this.transitLayer,
      this.transitView.groundLayer,
      this.overlayLayer,
      this.undergroundVeilLayer,
      this.pipeLayer,
      this.shadowLayer,
      this.emergencyView.groundLayer,
      this.followRingLayer,
      this.pedestrianLayer,
      this.vehiclesLayer,
      this.objectsLayer,
      this.constructionLayer,
      this.wireLayer,
      this.transitView.routeLayer,
      this.staticNightLightsLayer,
      this.vehicleLightsLayer,
      this.emergencyView.fxLayer,
      this.emergencyView.glowLayer,
      this.districtLabelLayer,
      this.tileBorderLayer,
      this.tileLabelLayer,
      this.selectionLayer,
      this.previewLayer,
      this.previewGhostSprite,
      this.previewPill,
      this.alertLayer,
      this.emergencyView.badgeLayer,
    );
    this.atmoVignette.visible = false;
    this.atmoHorizon.visible = false;
    this.atmoHorizon.blendMode = 'add';
    this.root.addChild(this.world, this.atmoHorizon, this.atmoVignette, this.weatherLayer);

    this.camera = new ModernCamera(this.world, this.app.canvas, 0.28, 2.6);
    this.initChunks();
    this.updateCameraBounds();
  }

  mount(): void {
    if (this.mounted) return;
    this.mounted = true;
    this.app.renderer.background.color = BACKDROP_COLOR;
    if (!this.root.parent) {
      this.app.stage.addChild(this.root);
    }
    this.camera.mount();
    this.updateCameraBounds();
    // Dil değişince Pixi metinlerini (harita karesi rozetleri, önizleme etiketi) yeniden üret
    this.langUnsub?.();
    this.langUnsub = onLangChange(() => {
      this.dirtyTileLabels = true;
      this.dirtyTileBorders = true;
      this.lastTileBorderSig = '';
      this.dirtyPreview = true;
    });

    const anchor = this.game.state.externals.starterAnchor;
    const gx = anchor ? anchor.x : Math.floor(this.game.state.grid.w * 0.5);
    const gy = anchor ? anchor.y : Math.floor(this.game.state.grid.h * 0.5);
    this.camera.centerOnWorld(isoX(gx + 0.5, gy + 0.5), isoY(gx + 0.5, gy + 0.5), 0.92, true);

    this.lastAtmosphereKey = '';
    this.resetStaticLayerSignatures();
    this.syncAtmosphereState();
    this.markDirty();
    this.dirtyTerrain = true;
    this.allTerrainBaked = false;
    this.dirtyUndergroundVeil = true;
    this.lastCameraVersion = -1;

    // Anlık İlk Kare: görünür kamera bölgesindeki chunk'ları (merkez 3×3–5×5) hemen ilk karede pişirip çiz!
    this.primeInitialFrame();
  }

  unmount(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.langUnsub?.();
    this.langUnsub = null;
    this.followedVehicleId = null;
    if (this.baseResolution > 0) {
      this.app.renderer.resize(this.app.screen.width, this.app.screen.height, this.baseResolution);
      this.baseResolution = 0;
    }
    this.camera.unmount();
    this.root.position.set(0, 0);
    if (this.root.parent) {
      this.root.parent.removeChild(this.root);
    }
    this.weatherLayer.clear();
    this.weatherLayer.visible = false;
    this.wetRoadSheenLayer.clear();
    this.wetRoadSheenLayer.visible = false;
    this.followRingLayer.clear();
    this.followRingLayer.visible = false;
    this.clearVehicles();
    this.clearTransitVehicles();
    this.emergencyView.clear();
    this.clearPedestrians();
    this.clearBuildingSprites();
    this.clearShadowPool();
    this.clearNightLightPool();
    this.clearVehicleLightPool();
    this.clearPylonSprites();
    this.clearAlertPool();
    this.clearTileLabels();
    this.clearDistrictLabels();
  }

  setGame(game: ModernGame): void {
    const mapChanged =
      this.game !== game ||
      this.game.state.grid.w !== game.state.grid.w ||
      this.game.state.grid.h !== game.state.grid.h;
    this.game = game;
    if (mapChanged) {
      this.followedVehicleId = null;
      this.lastQuakeKey = '';
      this.lastAtmosphereKey = '';
      this.resetStaticLayerSignatures();
      this.railMask.reset();
      this.cachedTrips = [];
      this.tripPoolCursor = 0;
      this.lastTripRoadCount = -1;
      this.lastTripRoadHash = -1;
      this.lastTripBuildingCount = -1;
      this.dirtyTrips = true;
      this.clearVehicles();
      this.clearTransitVehicles();
      this.emergencyView.clear();
      this.clearPedestrians();
      this.clearBuildingSprites();
      this.clearShadowPool();
      this.clearNightLightPool();
      this.clearVehicleLightPool();
      this.clearPylonSprites();
      this.clearDistrictLabels();
      this.initChunks();
      this.updateCameraBounds();
      this.dirtyTerrain = true;
      this.allTerrainBaked = false;
      this.dirtyUndergroundVeil = true;
      this.cachedNightGrid = null;
      this.lastCameraVersion = -1;
    }
    this.markDirty();
    if (this.mounted && mapChanged) {
      this.primeInitialFrame();
    }
  }

  /** Grafik kalitesi: çözünürlük ve görsel yoğunluk hemen uygulanır (simülasyona dokunmaz). */
  setQuality(profile: QualityProfile): void {
    const rend = this.app.renderer;
    if (this.baseResolution === 0) this.baseResolution = rend.resolution;
    const res = renderResolution(profile.level, window.devicePixelRatio || 1);
    if (Math.abs(rend.resolution - res) > 0.001) rend.resize(this.app.screen.width, this.app.screen.height, res);
    if (this.quality === profile) return;
    this.quality = profile;
    this.emergencyView.fxScale = profile.effects;
    this.emergencyView.fullGlow = profile.glow;
    this.taxiSyncTimer = 0;
    this.taxiTrim = true;
    this.lastShadowSig = '';
    this.lastNightSig = '';
    this.dirtyBuildings = true;
    this.dirtyNightLights = true;
  }

  setOverlay(overlay: ModernOverlay): void {
    if (this.overlay === overlay) return;
    const wasPipeView = this.isPipeViewActive();
    const wasPower = this.overlay === 'power';
    if ((this.overlay === 'transit') !== (overlay === 'transit')) {
      this.dirtyTransit = true;
    }
    this.overlay = overlay;
    this.markAllChunkFlags('overlayBuilt');
    if (wasPower !== (overlay === 'power')) {
      this.dirtyWires = true;
      this.lastPylonSig = '';
    }
    if (wasPipeView !== this.isPipeViewActive()) {
      this.dirtyUndergroundVeil = true;
      this.dirtyBuildings = true;
      this.dirtyWires = true;
      this.dirtyPylons = true;
      this.dirtyAlerts = true;
      this.dirtyNightLights = true;
      this.lastPylonSig = '';
      this.lastShadowSig = '';
      this.lastNightSig = '';
      this.lastTransitSig = '';
      this.markAllChunkFlags('pipeBuilt');
    }
  }

  setUndergroundMode(enabled: boolean): void {
    if (this.undergroundMode === enabled) return;
    this.undergroundMode = enabled;
    this.dirtyUndergroundVeil = true;
    this.dirtyBuildings = true;
    this.dirtyWires = true;
    this.dirtyPylons = true;
    this.dirtyAlerts = true;
    this.dirtyNightLights = true;
    this.dirtyTransit = true;
    this.lastPylonSig = '';
    this.lastShadowSig = '';
    this.lastNightSig = '';
    this.lastTransitSig = '';
    this.markAllChunkFlags('pipeBuilt');
  }

  setTileBuyMode(enabled: boolean): void {
    if (this.tileBuyMode === enabled) return;
    this.tileBuyMode = enabled;
    this.dirtyTileBorders = true;
    this.dirtyTileLabels = true;
    this.lastTileBorderSig = '';
    this.dirtyPreview = true;
  }

  setPreview(preview: ModernPreviewState | null): void {
    this.preview = preview;
    this.dirtyPreview = true;
  }

  setSelectedBuildingId(id: number | null): void {
    if (this.selectedBuildingId === id) return;
    this.selectedBuildingId = id;
    this.dirtySelection = true;
  }

  setHoveredCell(gx: number, gy: number): void {
    const grid = this.game.state.grid;
    const valid = gx >= 0 && gy >= 0 && gx < grid.w && gy < grid.h;
    const next = valid ? { gx, gy } : null;
    if (this.hoveredCell?.gx === next?.gx && this.hoveredCell?.gy === next?.gy) return;
    this.hoveredCell = next;
    this.dirtyPreview = true;
    if (this.tileBuyMode) {
      this.dirtyTileBorders = true;
    }
  }

  setDayTime(hour0to24: number): void {
    const h = ((hour0to24 % 24) + 24) % 24;
    // 0.05 saat eşiği değişmeden gölge/atmosfer/ışık katmanlarını yeniden hesaplama!
    const rawDiff = Math.abs(h - this.dayHour);
    const circularDiff = Math.min(rawDiff, 24 - rawDiff);
    if (circularDiff < 0.05) return;

    const prev = this.daylight;
    const prevNightActive = Math.max(prev.night, prev.lightStrength) >= 0.05 && prev.lightStrength >= 0.05;
    this.dayHour = h;
    const next = computeDaylight(h);
    this.daylight = next;

    const paletteChanged =
      prev.groundTint !== next.groundTint ||
      prev.buildingTint !== next.buildingTint ||
      Math.abs(prev.night - next.night) >= 0.005;
    if (paletteChanged) {
      this.lastAtmosphereKey = '';
      this.syncAtmosphereState();
    }

    const shadowOrTintChanged =
      prev.buildingTint !== next.buildingTint ||
      Math.abs(prev.shadowAlpha - next.shadowAlpha) >= 0.005 ||
      Math.abs(prev.shadowDx - next.shadowDx) >= 0.05 ||
      Math.abs(prev.shadowDy - next.shadowDy) >= 0.05 ||
      (prev.night > 0.35) !== (next.night > 0.35);
    if (shadowOrTintChanged) {
      this.dirtyBuildings = true;
    }

    const nextNightActive = Math.max(next.night, next.lightStrength) >= 0.05 && next.lightStrength >= 0.05;
    if (prevNightActive !== nextNightActive) {
      this.dirtyNightLights = true;
      this.lastNightSig = '';
    }
    // Küresel gün içi renk derecelendirmesi: yalnızca katman tint'leri (sprite başına iş yok)
    this.applyDayGrade();
  }

  /**
   * Gün içi renk derecelendirmesi (şafak pembesi → gün beyazı → gün batımı turuncusu → gece laciverdi):
   * dünya katmanlarına çarpımsal Container tint'i olarak uygulanır; Pixi v8 tint'i alt öğelere miras
   * geçtiği için binlerce sprite'a dokunmadan tek atamada tüm sahne tonlanır. Işık katmanları (pencere,
   * lamba, far) bu derecelendirmenin dışında kalır → gece ışıkları gerçek parlaklığında görünür.
   */
  private applyDayGrade(): void {
    const grade = this.daylight.grade;
    const key = `${grade}|${this.weatherGroundTint}|${this.weatherRoadTint}|${this.weatherForestTint}`;
    if (key === this.lastAppliedGrade) return;
    this.lastAppliedGrade = key;
    const obj = this.daylight.objectGrade;
    const groundTint = multiplyColor(this.weatherGroundTint, grade);
    this.terrainLayer.tint = groundTint;
    this.zoneLayer.tint = groundTint;
    this.roadLayer.tint = multiplyColor(this.weatherRoadTint, grade);
    this.forestLayer.tint = multiplyColor(this.weatherForestTint, obj);
    this.forestBackLayer.tint = this.forestLayer.tint;
    this.waterAnimLayer.tint = grade;
    this.wetRoadSheenLayer.tint = grade;
    this.pedestrianLayer.tint = obj;
    this.vehiclesLayer.tint = obj;
    this.objectsLayer.tint = obj;
    this.constructionLayer.tint = obj;
    this.wireLayer.tint = obj;
    // Toplu taşıma zemin katmanı (raylar, duraklar, iskeleler, vapurlar) gün ışığıyla tonlanır;
    // güzergâh/bilgi görünümü katmanı (routeLayer) arayüz gibi derecelendirme dışında kalır.
    this.transitView.groundLayer.tint = obj;
    // Yağmur/kar/sis perdesi gece beyaz kalıp sahneyi yıkamasın
    this.weatherLayer.tint = mixColor(grade, 0xffffff, 0.35);
  }

  /** Gece vinyeti ve şafak/gün batımı ufuk parıltısı (ekran uzayı; yalnızca saat/görüntü boyutu değişince). */
  private updateAtmosphereOverlay(): void {
    const tex = getAtmosphereTextures();
    const { width: vw, height: vh } = this.camera.getViewportSize();
    const pipe = this.isPipeViewActive();
    const key = `${Math.round(this.dayHour * 20)}|${vw}|${vh}|${pipe ? 1 : 0}`;
    if (key === this.lastAtmoOverlayKey) return;
    this.lastAtmoOverlayKey = key;
    if (!tex || pipe || vw <= 1 || vh <= 1) {
      this.atmoVignette.visible = false;
      this.atmoHorizon.visible = false;
      return;
    }
    if (this.atmoVignette.texture !== tex.vignette) this.atmoVignette.texture = tex.vignette;
    if (this.atmoHorizon.texture !== tex.horizon) this.atmoHorizon.texture = tex.horizon;
    const a = computeAtmosphere(this.dayHour);
    this.atmoVignette.visible = a.vignetteAlpha > 0.01;
    this.atmoVignette.tint = 0x040918;
    this.atmoVignette.alpha = a.vignetteAlpha;
    this.atmoVignette.position.set(0, 0);
    this.atmoVignette.width = vw;
    this.atmoVignette.height = vh;
    this.atmoHorizon.visible = a.horizonAlpha > 0.01;
    this.atmoHorizon.tint = a.horizonColor;
    this.atmoHorizon.alpha = a.horizonAlpha;
    this.atmoHorizon.position.set(0, 0);
    this.atmoHorizon.width = vw;
    this.atmoHorizon.height = vh * 0.6;
  }

  setWeatherPreview(cond: string | null): void {
    const next = cond && cond.trim().toLowerCase() !== 'auto' ? normalizeWeatherCondition(cond) : null;
    if (this.weatherPreview === next) return;
    this.weatherPreview = next;
    this.lastAtmosphereKey = '';
    this.syncAtmosphereState();
  }

  get touchCamera(): Pick<ModernCamera, 'panBy' | 'beginPinch' | 'pinchBy' | 'fling'> {
    return this.camera;
  }

  pickVehicleAtScreen(clientX: number, clientY: number): ModernFollowedVehicle | null {
    if (!this.mounted || this.isPipeViewActive()) return null;
    const wp = this.camera.screenToWorld(clientX, clientY);
    const zoom = Math.max(0.35, this.camera.getZoom());
    const hitRadius = Math.max(22, 28 / zoom);
    const hitRadiusSq = hitRadius * hitRadius;

    let bestDistSq = hitRadiusSq;
    let bestSnap: ModernFollowedVehicle | null = null;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.visible) continue;
      const dx = v.screenX - wp.x;
      const dy = (v.screenY - 4) - wp.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSnap = this.toFollowedVehicle(v);
      }
    }

    for (let i = 0; i < this.transitVehicles.length; i++) {
      const tv = this.transitVehicles[i];
      if (!tv.visible) continue;
      const dx = tv.screenX - wp.x;
      const dy = (tv.screenY - 5) - wp.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestSnap = this.toFollowedTransitVehicle(tv);
      }
    }

    return bestSnap;
  }

  followVehicle(id: number | null): void {
    if (id === null) {
      this.followedVehicleId = null;
      this.followRingLayer.clear();
      this.followRingLayer.visible = false;
      return;
    }
    const found = this.findVehicleTargetById(id);
    if (!found) {
      this.followedVehicleId = null;
      this.followRingLayer.clear();
      this.followRingLayer.visible = false;
      return;
    }
    this.followedVehicleId = id;
    this.camera.consumeUserPanInterrupt();
    this.camera.requestFollowZoom(1.12);
  }

  followRandomVehicle(): ModernFollowedVehicle | null {
    const routedVisible: Array<{ id: number; screenX: number; screenY: number; snap: ModernFollowedVehicle }> = [];
    const visibleCandidates: Array<{ id: number; screenX: number; screenY: number; snap: ModernFollowedVehicle }> = [];
    const allCandidates: Array<{ id: number; screenX: number; screenY: number; snap: ModernFollowedVehicle }> = [];

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const item = { id: v.id, screenX: v.screenX, screenY: v.screenY, snap: this.toFollowedVehicle(v) };
      allCandidates.push(item);
      if (v.visible) {
        visibleCandidates.push(item);
        if (v.path && v.path.length >= 2) routedVisible.push(item);
      }
    }
    for (let i = 0; i < this.transitVehicles.length; i++) {
      const tv = this.transitVehicles[i];
      if (tv.road && !tv.road.placed) continue;
      const item = { id: tv.id, screenX: tv.screenX, screenY: tv.screenY, snap: this.toFollowedTransitVehicle(tv) };
      allCandidates.push(item);
      if (tv.visible) visibleCandidates.push(item);
    }

    const pool =
      routedVisible.length > 0
        ? routedVisible
        : visibleCandidates.length > 0
          ? visibleCandidates
          : allCandidates;
    if (pool.length === 0) return null;

    let filtered = pool;
    if (this.followedVehicleId !== null && pool.length > 1) {
      filtered = pool.filter((c) => c.id !== this.followedVehicleId);
      if (filtered.length === 0) filtered = pool;
    }

    const pick = filtered[Math.floor(Math.random() * filtered.length)];
    this.followedVehicleId = pick.id;
    this.camera.consumeUserPanInterrupt();
    this.camera.requestFollowZoom(1.15);
    return pick.snap;
  }

  getFollowedVehicle(): ModernFollowedVehicle | null {
    if (this.followedVehicleId === null) return null;
    const found = this.findVehicleTargetById(this.followedVehicleId);
    if (!found) {
      this.followedVehicleId = null;
      return null;
    }
    return found.snap;
  }

  centerOnTile(gx: number, gy: number): void {
    this.followedVehicleId = null;
    this.followRingLayer.clear();
    this.followRingLayer.visible = false;
    const grid = this.game.state.grid;
    const cx = clamp(gx, 0, grid.w - 1) + 0.5;
    const cy = clamp(gy, 0, grid.h - 1) + 0.5;
    this.camera.centerOnWorld(isoX(cx, cy), isoY(cx, cy));
  }

  screenToGrid(clientX: number, clientY: number): { gx: number; gy: number } | null {
    const wp = this.camera.screenToWorld(clientX, clientY);
    // Yükseklik-duyarlı seçim: tepelerde/vadilerde imlecin altındaki gerçek yüzey karosu
    const gp = terrainField.pick(wp.x, wp.y);
    const gx = Math.floor(gp.x);
    const gy = Math.floor(gp.y);
    const { w, h } = this.game.state.grid;
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return null;
    return { gx, gy };
  }

  private resetStaticLayerSignatures(): void {
    this.lastRoadGridHash = -1;
    this.lastDistrictSig = '';
    this.lastTransitSig = '';
    this.lastPylonSig = '';
    this.lastTileBorderSig = '';
    this.lastShadowSig = '';
    this.lastNightSig = '';
  }

  markDirty(): void {
    this.checkTerrainHashes = true;
    this.dirtyBuildings = true;
    this.dirtyWires = true;
    this.dirtyDistricts = true;
    this.dirtyTransit = true;
    this.dirtyNightLights = true;
    this.dirtyTileBorders = true;
    this.dirtyPreview = true;
    this.dirtySelection = true;
    this.dirtyRoadCache = true;
    this.dirtyPedestrianSpawn = true;
    this.dirtyPylons = true;
    this.dirtyAlerts = true;
    this.dirtyTrips = true;
    const refreshOverlay = this.overlay !== 'none' && this.overlay !== 'water';
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      c.checkLayersNeeded = true;
      if (refreshOverlay) {
        c.overlayBuilt = false;
      }
    }
  }

  setDayFraction(f: number): void {
    this.dayFraction = clamp(f, 0, 1);
  }

  getFps(): number {
    return Math.round(this.fpsSmoothed);
  }

  // --- Anlık İlk Kare Hazırlığı (0 Gecikme ile Merkez 3×3–5×5 Chunk Pişirme) ---

  private primeInitialFrame(): void {
    if (!this.mounted) return;
    this.syncTerrainField();
    this.rebuildRoadCellCache();
    this.syncDeckField();
    this.cachedVisBounds = this.camera.getVisibleWorldBounds(180);
    this.cachedVisGrid = this.computeVisibleGridRect(this.cachedVisBounds);
    this.lastCameraVersion = this.camera.getTransformVersion();

    const visBounds = this.cachedVisBounds;
    const visGrid = this.cachedVisGrid;
    const centerCx = ((visGrid.minX + visGrid.maxX) * 0.5) / CHUNK_SIZE;
    const centerCy = ((visGrid.minY + visGrid.maxY) * 0.5) / CHUNK_SIZE;

    if (this.dirtyTerrain) {
      this.dirtyTerrain = false;
      this.allTerrainBaked = false;
      for (let i = 0; i < this.chunks.length; i++) {
        this.chunks[i].terrainBuilt = false;
        this.chunks[i].terrainCheckNeeded = false;
      }
    }

    const visibleList: Array<{ chunk: ChunkSlot; distSq: number }> = [];
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const vis = rectsOverlap(c.bounds, visBounds);
      c.terrainMesh.visible = vis;
      c.zoneG.visible = vis && c.hasZone;
      c.roadSprite.visible = vis && c.hasRoad;
      c.forestC.visible = vis && c.hasForest;
      c.forestBackC.visible = c.forestC.visible;
      c.overlayG.visible = false;
      c.pipeG.visible = false;
      if (vis) {
        const ddx = c.cx + 0.5 - centerCx;
        const ddy = c.cy + 0.5 - centerCy;
        visibleList.push({ chunk: c, distSq: ddx * ddx + ddy * ddy });
      }
    }

    visibleList.sort((a, b) => a.distSq - b.distSq);

    // İlk karede görünür merkez 3×3–5×5 (en fazla 25) chunk anında çizilsin; uzaklar arka planda pişecek
    const immediateCap = Math.min(visibleList.length, 25);
    const interSig = this.computeIntersectionsSig();
    let anyWater = false;
    for (let i = 0; i < immediateCap; i++) {
      const c = visibleList[i].chunk;
      if (!c.terrainBuilt) {
        this.buildTerrainChunk(c);
        c.terrainBuilt = true;
      }
      if (c.hasWater) anyWater = true;
      const hashes = this.computeChunkLayerHashes(c, interSig, false);
      c.zoneHash = hashes.zone;
      c.roadHash = hashes.road;
      c.forestHash = hashes.forest;
      c.checkLayersNeeded = false;
      if (!c.zoneBuilt) {
        this.buildZoneChunk(c);
        c.zoneBuilt = true;
      }
      c.zoneG.visible = c.hasZone;
      if (!c.roadBuilt) {
        this.buildRoadChunk(c);
        c.roadBuilt = true;
      }
      c.roadSprite.visible = c.hasRoad;
      if (!c.forestBuilt) {
        this.buildForestChunk(c);
        c.forestBuilt = true;
      }
      c.forestC.visible = c.hasForest;
      c.forestBackC.visible = c.forestC.visible;
    }
    this.hasVisibleWater = anyWater;

    // Statik başlangıç katmanlarını da ilk karede hazırla
    this.dirtyDistricts = false;
    this.rebuildDistricts();
    this.dirtyTransit = false;
    this.rebuildTransitLines();
    this.dirtyPylons = false;
    this.syncPowerPylons(visGrid);
    this.dirtyWires = false;
    this.rebuildPowerWires();
    this.dirtyBuildings = false;
    this.syncBuildingsAndShadows(visGrid);
    this.dirtyRoadCache = false;
    this.rebuildRoadCellCache();
    this.updateVehicles(0.016, visBounds);
    this.updateTransitVehicles(0.016, visBounds);
    this.updatePedestrians(0.016, visBounds);
    this.dirtyTileBorders = false;
    this.renderTileBorders();
    this.dirtySelection = false;
    this.renderSelectionHighlight();
    this.dirtyPreview = false;
    this.renderPreview();
    this.updateNightLights(visGrid);

    // Pixi sahnesini ilk karede hemen boya ki koyu boş tuval anı sıfırlansın!
    try {
      this.app.renderer.render(this.app.stage);
    } catch {
      // Headless veya henüz hazır olmayan bağlamda sessizce geç
    }
  }

  // --- Ana Kare Güncelleme Döngüsü (60 FPS, Sıfır Gereksiz Clear/Tahsisat) ---

  update(dtSec: number): void {
    if (!this.mounted) return;
    const rawDt = dtSec > 0.0001 ? dtSec : 1 / 60;
    const instFps = clamp(1 / rawDt, 1, 144);
    this.fpsSmoothed += (instFps - this.fpsSmoothed) * 0.1;

    const dt = Math.min(0.08, Math.max(0.001, rawDt));
    this.elapsed += dt;
    this.camera.update(dt);

    // Oyuncu WASD / ok tuşları veya orta/sağ tuşla kaydırdıysa araç takibini otomatik bırak
    if (this.camera.consumeUserPanInterrupt() && this.followedVehicleId !== null) {
      this.followedVehicleId = null;
      this.followRingLayer.clear();
      this.followRingLayer.visible = false;
    }

    // Yumuşak deprem kamera sarsıntısı (root üzerinde, kamera clamp/koordinatlarını bozmaz)
    const shake = this.camera.getShakeOffset();
    if (shake.x !== 0 || shake.y !== 0 || this.root.x !== 0 || this.root.y !== 0) {
      this.root.position.set(shake.x, shake.y);
    }

    // Gerçek zamanlı hava durumu, mevsim ve aktif afet tonlamaları
    this.syncAtmosphereState();

    // Asenkron yüklenen modern dokular geldiyse (seyrek denetim: 0.35s)
    this.texCheckTimer += dt;
    if (this.texCheckTimer >= 0.35 || this.lastLoadedTexCount === 0) {
      this.texCheckTimer = 0;
      const loadedNow = countLoadedTextures();
      if (loadedNow !== this.lastLoadedTexCount) {
        this.lastLoadedTexCount = loadedNow;
        this.refreshAllSpriteTextures();
      }
    }

    // Arazi yüksekliği değiştiyse (arazi düzenleme / geri alma) paylaşılan zemin alanını tazele
    if (this.checkTerrainHashes || this.dirtyTerrain || this.terrainFieldDirty) {
      this.terrainFieldDirty = false;
      this.syncTerrainField();
      this.rebuildRoadCellCache();
      this.syncDeckField();
    }

    const camVer = this.camera.getTransformVersion();
    const cameraMoved = camVer !== this.lastCameraVersion;
    if (cameraMoved) {
      this.lastCameraVersion = camVer;
      this.cachedVisBounds = this.camera.getVisibleWorldBounds(180);
      this.cachedVisGrid = this.computeVisibleGridRect(this.cachedVisBounds);
      this.dirtyBuildings = true;
      this.dirtyAlerts = true;
      const nightFactor = Math.max(this.daylight.night, this.daylight.lightStrength);
      if (nightFactor >= 0.05 && this.daylight.lightStrength >= 0.05 && !this.isNightGridCovered(this.cachedVisGrid)) {
        this.dirtyNightLights = true;
      }
    }

    const visBounds = this.cachedVisBounds;
    const visGrid = this.cachedVisGrid;

    // 1. Chunk görünürlüğü + anlık görünür + arka planda kademeli (progressive) arazi pişirme
    this.updateVisibleChunks(visBounds, visGrid, cameraMoved);

    // 2. Yeraltı modu görünümü (yalnızca dirty)
    this.updateUndergroundVisuals();

    // 3. Mahalle sınırları & etiketleri (yalnızca dirty)
    if (this.dirtyDistricts) {
      this.dirtyDistricts = false;
      this.rebuildDistricts();
    }

    // 4. Toplu taşıma rota çizgileri & durakları (yalnızca dirty; sim güzergâh tazelemesini yarım saniyede bir yakala)
    this.transitSigTimer += dt;
    if (this.transitSigTimer >= 0.5) {
      this.transitSigTimer = 0;
      const qs = ModernTransitView.lineSignature(this.game.state);
      if (qs !== this.lastTransitQuickSig) {
        this.lastTransitQuickSig = qs;
        this.dirtyTransit = true;
      }
    }
    if (this.dirtyTransit) {
      this.dirtyTransit = false;
      this.rebuildTransitLines();
    }

    // 5. Animasyonlu su yansıma şeritleri (yalnızca ekranda su varsa, ~6Hz)
    if (this.hasVisibleWater) {
      this.waterTimer += dt;
      if (this.waterTimer >= 0.16) {
        this.waterTimer = 0;
        this.renderWaterShimmer(visGrid);
      }
    } else if (this.waterAnimLayer.visible) {
      this.waterAnimLayer.clear();
      this.waterAnimLayer.visible = false;
    }

    // 6. Seyrek elektrik direkleri & katenaryo teller (yalnızca gerçekten değiştiğinde!)
    if (this.dirtyPylons) {
      this.dirtyPylons = false;
      if (this.syncPowerPylons(visGrid)) {
        this.dirtyWires = true;
      }
    } else if (cameraMoved && this.pylonSprites.size > 0) {
      this.cullPowerPylons(visGrid);
    }
    if (this.dirtyWires) {
      this.dirtyWires = false;
      this.rebuildPowerWires();
    }

    // 7. 3B Binalar, uzmanlaşma, inşaat aşaması & yönlü gölgeler (yalnızca dirty/inşaat varken!)
    if (this.hasActiveConstruction) {
      this.constructionTimer += dt;
      if (this.constructionTimer >= 0.16) {
        this.constructionTimer = 0;
        this.dirtyBuildings = true;
      }
    }
    if (this.dirtyBuildings) {
      this.dirtyBuildings = false;
      this.syncBuildingsAndShadows(visGrid);
    }

    // 8. Canlı günümüz araç trafiği, toplu taşıma araçları & araç takip kamerası
    if (this.dirtyRoadCache) {
      this.dirtyRoadCache = false;
      this.rebuildRoadCellCache();
    }
    this.updateVehicles(dt, visBounds);
    this.updateTransitVehicles(dt, visBounds);
    this.emergencyView.update(
      dt,
      this.game.state,
      this.game.state.tick + this.dayFraction,
      visBounds,
      this.isPipeViewActive(),
      this.camera.getZoom(),
      this.effectiveBuildingTint,
    );
    this.updatePedestrians(dt, visBounds);
    this.updateFollowedVehicleCamera(dt);

    // 9. Gece / akşam ışıkları (viewport kırpılmış statik katman + görünür araç farları)
    this.updateNightLights(visGrid);

    // 10. Harita karesi sınırları (4×4) & satın alma modu
    if (this.tileBuyMode) {
      this.tileBuyPulseTimer += dt;
      if (this.tileBuyPulseTimer >= 0.08) {
        this.tileBuyPulseTimer = 0;
        this.dirtyTileBorders = true;
      }
    }
    if (this.dirtyTileBorders) {
      this.dirtyTileBorders = false;
      this.renderTileBorders();
    }

    // 11. Seçili bina vurgusu (yalnızca dirty + ucuz alpha nabzı) & etkileşimli önizleme
    if (this.dirtySelection) {
      this.dirtySelection = false;
      this.renderSelectionHighlight();
    }
    if (this.selectedBuildingId !== null && this.selectionLayer.visible) {
      this.selectionLayer.alpha = 0.78 + 0.22 * Math.sin(this.elapsed * 4.5);
    }
    if (this.dirtyPreview) {
      this.dirtyPreview = false;
      this.renderPreview();
    }

    // 12. Crisp vektör uyarı rozetleri (yalnızca dirty/kamera/0.25s + tek container salınımı)
    this.alertTimer += dt;
    if (this.dirtyAlerts || this.alertTimer >= 0.25) {
      this.dirtyAlerts = false;
      this.alertTimer = 0;
      this.syncAlertBadges(visGrid);
    }
    if (this.alertLayer.visible) {
      this.alertLayer.y = Math.sin(this.elapsed * 3.4) * 1.8;
    }

    // 13. Ekran-uzayı yağmur/kar/sis/afet görsel katmanı + ıslak yol parıltısı
    this.updateWeatherVisuals(dt, visGrid);
  }

  // --- Chunk Yönetimi ---

  private initChunks(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      if (c.terrainTex) {
        c.terrainTex.destroy(true);
      }
      if (c.roadTex) {
        c.roadTex.destroy(true);
      }
      c.terrainMesh.destroy();
      c.zoneG.destroy();
      c.roadSprite.destroy();
      c.forestC.destroy({ children: true });
      c.forestBackC.destroy({ children: true });
      c.overlayG.destroy();
      c.pipeG.destroy();
    }
    this.chunks = [];
    this.terrainRotated.removeChildren();
    this.terrainMeshLayer.removeChildren();
    this.zoneLayer.removeChildren();
    this.roadLayer.removeChildren();
    this.forestLayer.removeChildren();
    this.forestBackLayer.removeChildren();
    this.overlayLayer.removeChildren();
    this.pipeLayer.removeChildren();

    const grid = this.game.state.grid;
    terrainField.sync(grid, true);
    this.terrainFieldDirty = false;
    this.chunkCols = Math.ceil(grid.w / CHUNK_SIZE);
    this.chunkRows = Math.ceil(grid.h / CHUNK_SIZE);

    for (let cy = 0; cy < this.chunkRows; cy++) {
      for (let cx = 0; cx < this.chunkCols; cx++) {
        const x0 = cx * CHUNK_SIZE;
        const y0 = cy * CHUNK_SIZE;
        const x1 = Math.min(grid.w, x0 + CHUNK_SIZE);
        const y1 = Math.min(grid.h, y0 + CHUNK_SIZE);

        const bounds: ModernWorldBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
        this.computeChunkBounds(x0, y0, x1, y1, bounds);

        // Kabartmalı arazi ağı: köşe + merkez tepe noktaları zemin yüksekliğiyle kaldırılır
        const terrainGeom = buildTerrainChunkGeometry(terrainField, x0, y0, x1, y1);
        const terrainMesh = new Mesh({
          geometry: new MeshGeometry({
            positions: terrainGeom.positions,
            uvs: terrainGeom.uvs,
            indices: terrainGeom.indices,
          }),
          texture: Texture.EMPTY,
        });
        terrainMesh.visible = false;

        const zoneG = new Graphics();
        zoneG.visible = false;

        const roadSprite = new Sprite(Texture.EMPTY);
        roadSprite.visible = false;

        const forestC = new Container();
        forestC.visible = false;
        const forestBackC = new Container();
        forestBackC.visible = false;
        const overlayG = new Graphics();
        overlayG.visible = false;
        const pipeG = new Graphics();
        pipeG.visible = false;

        this.zoneLayer.addChild(zoneG);
        this.forestLayer.addChild(forestC);
        this.forestBackLayer.addChild(forestBackC);
        this.overlayLayer.addChild(overlayG);
        this.pipeLayer.addChild(pipeG);

        this.chunks.push({
          cx,
          cy,
          x0,
          y0,
          x1,
          y1,
          bounds,
          terrainCanvas: null,
          terrainTex: null,
          terrainMesh,
          terrainGeom,
          terrainBuilt: false,
          terrainHash: 0,
          terrainCheckNeeded: false,
          checkLayersNeeded: true,
          hasWater: false,
          zoneG,
          zoneBuilt: false,
          zoneHash: 0,
          hasZone: false,
          roadCanvas: null,
          roadTex: null,
          roadSprite,
          roadBuilt: false,
          roadHash: 0,
          hasRoad: false,
          forestC,
          forestBackC,
          forestBuilt: false,
          forestHash: 0,
          hasForest: false,
          overlayG,
          overlayBuilt: false,
          hasOverlay: false,
          pipeG,
          pipeBuilt: false,
          pipeHash: 0,
          hasPipe: false,
        });
      }
    }

    // Yol chunk sprite'larını izometrik arkadan öne (cx + cy) sıralı ekle (viyadük sınır örtüşmesi kusursuz olsun)
    const roadOrdered = this.chunks.slice().sort((a, b) => a.cx + a.cy - (b.cx + b.cy) || a.cx - b.cx);
    for (let i = 0; i < roadOrdered.length; i++) {
      this.roadLayer.addChild(roadOrdered[i].roadSprite);
      // Arazi ağları da arkadan öne: öndeki tepe arkadaki araziyi örter (ressam algoritması)
      this.terrainMeshLayer.addChild(roadOrdered[i].terrainMesh);
    }
    this.rebuildTerrainSkirts();
  }

  // --- Arazi Kabartması: chunk sınırları, alan senkronu, kenar etekleri ---

  private computeChunkBounds(x0: number, y0: number, x1: number, y1: number, out: ModernWorldBounds): void {
    const rz = terrainField.rangeZ(x0, y0, x1, y1);
    rz.max = Math.max(rz.max, deckField.maxZ(this.game.state.grid, x0, y0, x1, y1) - ROAD_MAX_LIFT_PX);
    out.minX = isoX(x0, y1) - TW;
    out.minY = flatIsoY(x0, y0) - TH - ROAD_MAX_LIFT_PX - 16 - Math.max(0, rz.max);
    out.maxX = isoX(x1, y0) + TW;
    out.maxY = flatIsoY(x1, y1) + TH - Math.min(0, rz.min);
  }

  /** Yükseklik alanını ızgarayla senkronlar; değiştiyse chunk sınırlarını, ağlarını ve etekleri yeniler. */
  private syncTerrainField(): boolean {
    const grid = this.game.state.grid;
    if (!terrainField.sync(grid)) return false;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      this.computeChunkBounds(c.x0, c.y0, c.x1, c.y1, c.bounds);
      c.terrainCheckNeeded = true;
    }
    this.updateCameraBounds();
    this.rebuildTerrainSkirts();
    // Toplu taşıma durak/ray/hat çizimi zemine oturduğu için yeniden çizilir
    this.transitView.invalidateGeometry();
    this.dirtyTransit = true;
    // Kabartma değişti: kamera önbelleğini geçersiz kıl (görünür ızgara dikdörtgeni yeniden hesaplanır)
    this.lastCameraVersion = -1;
    return true;
  }

  /** Viyadük/köprü tabliyelerinin mutlak yüksekliğini yol ağı ve kabartmayla senkronlar. */
  private syncDeckField(): void {
    if (!deckField.sync(this.game.state.grid, `${this.lastRoadGridHash}:${terrainField.signature}`)) return;
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      this.computeChunkBounds(c.x0, c.y0, c.x1, c.y1, c.bounds);
      c.checkLayersNeeded = true;
    }
    this.lastCameraVersion = -1;
    this.lastNightSig = '';
    this.dirtyWires = true;
    this.dirtyTransit = true;
  }

  /** Haritanın ön kenarlarında (güney-batı ve güney-doğu) toprak/kaya kesit etekleri. */
  private rebuildTerrainSkirts(): void {
    const g = this.terrainSkirtG;
    g.clear();
    const grid = this.game.state.grid;
    const { w, h, terrain } = grid;
    if (w === 0 || h === 0) return;
    const baseZ = heightToZ(0) - 18;
    const wl = terrainField.waterZ;
    // Sol-ön kenar (y = h): yüz sola bakar (aydınlık), sağ-ön kenar (x = w): yüz sağa bakar (gölgede)
    for (let i = 0; i < w; i++) {
      const za = terrainField.zCorner(i, h);
      const zb = terrainField.zCorner(i + 1, h);
      const ax = isoX(i, h);
      const bx = isoX(i + 1, h);
      const ay = flatIsoY(i, h);
      const by = flatIsoY(i + 1, h);
      const isWater = terrain[(h - 1) * w + i] === TERRAIN_WATER;
      g.poly([ax, ay - za, bx, by - zb, bx, by - baseZ, ax, ay - baseZ]).fill({ color: isWater ? 0x2c4b5e : 0x6b5440 });
      g.poly([ax, ay - za, bx, by - zb, bx, by - zb + 5, ax, ay - za + 5]).fill({ color: isWater ? 0x3d6a80 : 0x4f6a3a });
      if (isWater) {
        g.poly([ax, ay - wl + 6, bx, by - wl + 6, bx, by - baseZ, ax, ay - baseZ]).fill({ color: 0x4a3c30 });
      }
    }
    for (let j = 0; j < h; j++) {
      const za = terrainField.zCorner(w, j);
      const zb = terrainField.zCorner(w, j + 1);
      const ax = isoX(w, j);
      const bx = isoX(w, j + 1);
      const ay = flatIsoY(w, j);
      const by = flatIsoY(w, j + 1);
      const isWater = terrain[j * w + (w - 1)] === TERRAIN_WATER;
      g.poly([ax, ay - za, bx, by - zb, bx, by - baseZ, ax, ay - baseZ]).fill({ color: isWater ? 0x213a49 : 0x4c3b2d });
      g.poly([ax, ay - za, bx, by - zb, bx, by - zb + 5, ax, ay - za + 5]).fill({ color: isWater ? 0x2f5566 : 0x3b5230 });
      if (isWater) {
        g.poly([ax, ay - wl + 6, bx, by - wl + 6, bx, by - baseZ, ax, ay - baseZ]).fill({ color: 0x382c23 });
      }
    }
  }

  private markAllChunkFlags(flag: 'overlayBuilt' | 'pipeBuilt'): void {
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i][flag] = false;
    }
  }

  private updateCameraBounds(): void {
    const { w, h } = this.game.state.grid;
    this.camera.bounds = {
      minX: isoX(0, h) - 240,
      minY: flatIsoY(0, 0) - 200 - Math.max(0, terrainField.maxZ),
      maxX: isoX(w, 0) + 240,
      maxY: flatIsoY(w, h) + 240 - Math.min(0, terrainField.minZ),
    };
  }

  private computeVisibleGridRect(b: ModernWorldBounds): GridRect {
    const { w, h } = this.game.state.grid;
    // Kabartma: yüksek karolar ekranda yukarı kayar → görünür alanı en düşük/yüksek zemin kadar genişlet
    const minWY = b.minY + Math.min(0, terrainField.minZ);
    const maxWY = b.maxY + Math.max(0, terrainField.maxZ);
    const p0 = fromIso(b.minX, minWY);
    const p1 = fromIso(b.maxX, minWY);
    const p2 = fromIso(b.maxX, maxWY);
    const p3 = fromIso(b.minX, maxWY);
    const minX = clamp(Math.floor(Math.min(p0.x, p1.x, p2.x, p3.x)) - 2, 0, w - 1);
    const maxX = clamp(Math.ceil(Math.max(p0.x, p1.x, p2.x, p3.x)) + 2, 0, w - 1);
    const minY = clamp(Math.floor(Math.min(p0.y, p1.y, p2.y, p3.y)) - 2, 0, h - 1);
    const maxY = clamp(Math.ceil(Math.max(p0.y, p1.y, p2.y, p3.y)) + 2, 0, h - 1);
    return { minX, maxX, minY, maxY };
  }

  private isPipeViewActive(): boolean {
    return this.undergroundMode || this.overlay === 'water';
  }

  private computeChunkTerrainHash(c: ChunkSlot): number {
    const { w, h, terrain, height } = this.game.state.grid;
    // Eğim gölgelemesi ±1 karo + bilineer köşe örneklemesi kullandığı için ±2 tampon
    const y0 = Math.max(0, c.y0 - 2);
    const y1 = Math.min(h - 1, c.y1 + 1);
    const x0 = Math.max(0, c.x0 - 2);
    const x1 = Math.min(w - 1, c.x1 + 1);
    let hash = Math.imul(2166136261 ^ terrainField.waterLevel, 16777619);
    for (let y = y0; y <= y1; y++) {
      const row = y * w;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        hash ^= (terrain[idx] << 8) | height[idx];
        hash = Math.imul(hash, 16777619);
      }
    }
    return hash >>> 0;
  }

  private computeIntersectionsSig(): number {
    const ext = this.game.state as unknown as RuntimeStateExt;
    const inter = ext.intersections;
    if (!inter) return 0;
    let h = 2166136261;
    if (inter instanceof Map) {
      for (const [k, cfg] of inter) {
        for (let i = 0; i < k.length; i++) {
          h = Math.imul(h ^ k.charCodeAt(i), 16777619);
        }
        const m = cfg.mode === 'roundabout' ? 3 : cfg.mode === 'priority' ? 2 : 1;
        h = Math.imul(h ^ m, 16777619);
      }
      return h >>> 0;
    }
    if (Array.isArray(inter)) {
      for (let i = 0; i < inter.length; i++) {
        const cfg = inter[i];
        const m = cfg.mode === 'roundabout' ? 3 : cfg.mode === 'priority' ? 2 : 1;
        h = Math.imul(h ^ (((cfg.x ?? 0) << 12) | ((cfg.y ?? 0) << 4) | m), 16777619);
      }
      return h >>> 0;
    }
    const keys = Object.keys(inter);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const cfg = inter[k];
      for (let j = 0; j < k.length; j++) {
        h = Math.imul(h ^ k.charCodeAt(j), 16777619);
      }
      const m = cfg?.mode === 'roundabout' ? 3 : cfg?.mode === 'priority' ? 2 : 1;
      h = Math.imul(h ^ m, 16777619);
    }
    return h >>> 0;
  }

  private computeChunkLayerHashes(
    c: ChunkSlot,
    interSig: number,
    includePipe: boolean,
  ): { road: number; zone: number; forest: number; pipe: number } {
    const grid = this.game.state.grid;
    const { w, h, road, roadDir, terrain, zone, occ, pipe, watered, sewaged } = grid;
    const roadElev = getGridRoadElev(grid);

    let hZone = 2166136261;
    let hPipe = 2166136261;

    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        const idx = row + x;
        const rc = road[idx];
        const elev = rc > 0 && roadElev ? roadElev[idx] & 7 : 0;
        const zc = zone[idx];
        const hasOcc = occ[idx] >= 0 ? 1 : 0;

        hZone = Math.imul(hZone ^ ((zc << 2) | (hasOcc << 1) | (rc > 0 ? 1 : 0)), 16777619);
        if (includePipe) {
          const isTunnel = rc > 0 && elev === 2 ? 1 : 0;
          hPipe = Math.imul(
            hPipe ^ ((isTunnel << 5) | ((rc > 0 ? 1 : 0) << 4) | (pipe[idx] << 3) | (watered[idx] << 2) | (sewaged[idx] << 1) | hasOcc),
            16777619,
          );
        }
      }
    }

    // Yol bağlantıları ve viyadük/tünel geçişleri komşu ±1 karo halkasına bağlı olduğu için ±1 tampon ile hashle
    const roadXSig = (grid as { roadX?: Uint8Array }).roadX;
    let hRoad = Math.imul(2166136261 ^ interSig, 16777619);
    const ry0 = Math.max(0, c.y0 - 1);
    const ry1 = Math.min(h - 1, c.y1);
    const rx0 = Math.max(0, c.x0 - 1);
    const rx1 = Math.min(w - 1, c.x1);
    for (let y = ry0; y <= ry1; y++) {
      const row = y * w;
      for (let x = rx0; x <= rx1; x++) {
        const idx = row + x;
        const rc = road[idx];
        const elev = rc > 0 && roadElev ? roadElev[idx] & 7 : 0;
        const xr = roadXSig ? roadXSig[idx] : 0;
        const v =
          rc === 0
            ? 0
            : (xr > 0 ? (xr << 16) | (grid.roadXMeta[idx] << 8) : 0) |
              (rc << 5) |
              (elev << 2) |
              ((roadDir[idx] & 3) << 0) |
              (terrain[idx] === TERRAIN_WATER ? 1 << 30 : 0);
        hRoad = Math.imul(hRoad ^ v, 16777619);
      }
    }

    // Tabliye yüksekliği uzaktaki rampaya da bağlıdır
    const hDeck = deckField.regionHash(grid, c.x0 - 1, c.y0 - 1, c.x1 + 1, c.y1 + 1);
    return {
      road: (hRoad ^ hDeck) >>> 0,
      zone: hZone >>> 0,
      forest: forestLayerHash(grid, this.railMask.get(this.game.state), c.x0, c.y0, c.x1, c.y1) ^ hDeck,
      pipe: hPipe >>> 0,
    };
  }

  private updateVisibleChunks(visBounds: ModernWorldBounds, visGrid: GridRect, cameraMoved: boolean): void {
    const showOverlay = this.overlay !== 'none' && this.overlay !== 'water';
    const showPipes = this.isPipeViewActive();

    this.overlayLayer.visible = showOverlay;
    this.pipeLayer.visible = showPipes;

    if (this.dirtyTerrain) {
      this.dirtyTerrain = false;
      this.allTerrainBaked = false;
      for (let i = 0; i < this.chunks.length; i++) {
        this.chunks[i].terrainBuilt = false;
        this.chunks[i].terrainCheckNeeded = false;
      }
    }

    if (this.checkTerrainHashes) {
      this.checkTerrainHashes = false;
      for (let i = 0; i < this.chunks.length; i++) {
        this.chunks[i].terrainCheckNeeded = true;
      }
    }

    const centerCx = ((visGrid.minX + visGrid.maxX) * 0.5) / CHUNK_SIZE;
    const centerCy = ((visGrid.minY + visGrid.maxY) * 0.5) / CHUNK_SIZE;

    let anyWater = false;
    let visibleUnbuiltTerrain: ChunkSlot[] | null = null;
    let interSigComputed = false;
    let interSig = 0;

    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const vis = cameraMoved ? rectsOverlap(c.bounds, visBounds) : c.terrainMesh.visible;

      if (cameraMoved) {
        c.terrainMesh.visible = vis;
        c.zoneG.visible = vis && c.hasZone;
        c.roadSprite.visible = vis && c.hasRoad;
        c.forestC.visible = vis && c.hasForest;
        c.forestBackC.visible = c.forestC.visible;
      }
      c.overlayG.visible = vis && showOverlay && c.hasOverlay;
      c.pipeG.visible = vis && showPipes && c.hasPipe;

      if (!vis) continue;

      // Terraform vb. arazi/yükseklik değişimini yalnızca görünür chunk'ta hızlı hash ile yakala
      if (c.terrainCheckNeeded && c.terrainBuilt) {
        c.terrainCheckNeeded = false;
        const nextHash = this.computeChunkTerrainHash(c);
        if (nextHash !== c.terrainHash) {
          c.terrainBuilt = false;
          c.forestBuilt = false;
          c.roadBuilt = false;
          // Kabartma değişince zemine oturan imar/bindirme/boru katmanları da yeni yüksekliğe taşınır
          c.zoneBuilt = false;
          c.overlayBuilt = false;
          c.pipeBuilt = false;
          this.allTerrainBaked = false;
        }
      }

      // Yol / imar / orman / boru katmanlarını yalnızca ilgili chunk gerçekten değiştiyse yeniden çiz!
      if (c.checkLayersNeeded) {
        c.checkLayersNeeded = false;
        if (!interSigComputed) {
          interSig = this.computeIntersectionsSig();
          interSigComputed = true;
        }
        const hashes = this.computeChunkLayerHashes(c, interSig, showPipes);
        if (!c.zoneBuilt || hashes.zone !== c.zoneHash) {
          c.zoneHash = hashes.zone;
          c.zoneBuilt = false;
        }
        if (!c.roadBuilt || hashes.road !== c.roadHash) {
          c.roadHash = hashes.road;
          c.roadBuilt = false;
        }
        if (!c.forestBuilt || hashes.forest !== c.forestHash) {
          c.forestHash = hashes.forest;
          c.forestBuilt = false;
        }
        if (showPipes && (!c.pipeBuilt || hashes.pipe !== c.pipeHash)) {
          c.pipeHash = hashes.pipe;
          c.pipeBuilt = false;
        }
      }

      if (!c.terrainBuilt) {
        if (!visibleUnbuiltTerrain) visibleUnbuiltTerrain = [];
        visibleUnbuiltTerrain.push(c);
      } else if (c.hasWater) {
        anyWater = true;
      }

      if (!c.zoneBuilt) {
        this.buildZoneChunk(c);
        c.zoneBuilt = true;
      }
      c.zoneG.visible = c.hasZone;
      if (!c.roadBuilt) {
        this.buildRoadChunk(c);
        c.roadBuilt = true;
      }
      c.roadSprite.visible = c.hasRoad;
      if (!c.forestBuilt) {
        this.buildForestChunk(c);
        c.forestBuilt = true;
      }
      c.forestC.visible = c.hasForest;
      c.forestBackC.visible = c.forestC.visible;
      if (showOverlay && !c.overlayBuilt) {
        this.buildOverlayChunk(c);
        c.overlayBuilt = true;
      }
      c.overlayG.visible = showOverlay && c.hasOverlay;
      if (showPipes && !c.pipeBuilt) {
        this.buildPipeChunk(c);
        c.pipeBuilt = true;
      }
      c.pipeG.visible = showPipes && c.hasPipe;
    }

    // Görünür pişmemiş chunk'ları kameraya en yakından başlayarak öncelikle pişir (kare donmasını engelle)
    let terrainBuiltThisFrame = 0;
    if (visibleUnbuiltTerrain && visibleUnbuiltTerrain.length > 0) {
      if (visibleUnbuiltTerrain.length > 1) {
        visibleUnbuiltTerrain.sort((a, b) => {
          const da = (a.cx + 0.5 - centerCx) ** 2 + (a.cy + 0.5 - centerCy) ** 2;
          const db = (b.cx + 0.5 - centerCx) ** 2 + (b.cy + 0.5 - centerCy) ** 2;
          return da - db;
        });
      }
      const visCap = Math.min(visibleUnbuiltTerrain.length, 4);
      for (let i = 0; i < visCap; i++) {
        const c = visibleUnbuiltTerrain[i];
        this.buildTerrainChunk(c);
        c.terrainBuilt = true;
        terrainBuiltThisFrame++;
        if (c.hasWater) anyWater = true;
      }
    }

    // Uzak / görünüm dışı chunk'ları arka planda kare başına 2–3 chunk olacak şekilde kademeli (progressive) pişir
    if (!this.allTerrainBaked && terrainBuiltThisFrame < 2) {
      const bgBudget = this.fpsSmoothed >= 35 ? 3 : 2;
      let remainingUnbuilt = 0;
      let builtBg = 0;
      while (builtBg < bgBudget) {
        let bestChunk: ChunkSlot | null = null;
        let bestDistSq = Infinity;
        remainingUnbuilt = 0;
        for (let i = 0; i < this.chunks.length; i++) {
          const c = this.chunks[i];
          if (c.terrainBuilt) continue;
          remainingUnbuilt++;
          const ddx = c.cx + 0.5 - centerCx;
          const ddy = c.cy + 0.5 - centerCy;
          const dSq = ddx * ddx + ddy * ddy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestChunk = c;
          }
        }
        if (!bestChunk) break;
        this.buildTerrainChunk(bestChunk);
        bestChunk.terrainBuilt = true;
        builtBg++;
        remainingUnbuilt--;
      }
      if (remainingUnbuilt === 0) {
        this.allTerrainBaked = true;
      }
    }

    this.hasVisibleWater = anyWater;
  }

  // --- 1. Pürüzsüz Akıcı Doğal Arazi Dokusu (Offscreen Canvas → PIXI.Texture, Sıfır Satranç Tahtası!) ---

  private buildTerrainChunk(c: ChunkSlot): void {
    const grid = this.game.state.grid;
    const { w, h, terrain, height } = grid;
    const spanX = c.x1 - c.x0;
    const spanY = c.y1 - c.y0;
    const pxW = spanX * TERRAIN_PX_PER_TILE;
    const pxH = spanY * TERRAIN_PX_PER_TILE;

    let canvas = c.terrainCanvas;
    if (!canvas || canvas.width !== pxW || canvas.height !== pxH) {
      canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      c.terrainCanvas = canvas;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(pxW, pxH);
    const data = img.data;
    const seedSalt = (this.game.state.seed | 0) & 0xffff;

    // Bu chunk'ta su olup olmadığını hızlıca denetle (su ışıltısını atlamak için)
    let foundWater = false;
    const wy0 = Math.max(0, c.y0 - 1);
    const wy1 = Math.min(h - 1, c.y1);
    const wx0 = Math.max(0, c.x0 - 1);
    const wx1 = Math.min(w - 1, c.x1);
    for (let yy = wy0; yy <= wy1 && !foundWater; yy++) {
      const row = yy * w;
      for (let xx = wx0; xx <= wx1; xx++) {
        if (terrain[row + xx] === TERRAIN_WATER) {
          foundWater = true;
          break;
        }
      }
    }
    c.hasWater = foundWater;

    const invP = 1 / TERRAIN_PX_PER_TILE;
    const field = terrainField;
    const maxW = w - 1;
    const maxH = h - 1;

    // Yükseklik örnekleme işlevi döngü dışında tanımlanır (kare başına 0 closure tahsisatı!)
    const sampleH = (qx: number, qy: number): number => {
      const chx = qx - 0.5;
      const chy = qy - 0.5;
      const cxClamped = chx < 0 ? 0 : chx > maxW ? maxW : chx;
      const cyClamped = chy < 0 ? 0 : chy > maxH ? maxH : chy;
      const x0i = cxClamped | 0;
      const y0i = cyClamped | 0;
      const x1i = x0i < maxW ? x0i + 1 : maxW;
      const y1i = y0i < maxH ? y0i + 1 : maxH;
      const txf = cxClamped - x0i;
      const tyf = cyClamped - y0i;
      const row0 = y0i * w;
      const row1 = y1i * w;
      const h00 = height[row0 + x0i];
      const h10 = height[row0 + x1i];
      const h01 = height[row1 + x0i];
      const h11 = height[row1 + x1i];
      const a = h00 + (h10 - h00) * txf;
      const b = h01 + (h11 - h01) * txf;
      return a + (b - a) * tyf;
    };

    let ptr = 0;
    for (let py = 0; py < pxH; py++) {
      const gy = c.y0 + (py + 0.5) * invP;
      for (let px = 0; px < pxW; px++) {
        const gx = c.x0 + (px + 0.5) * invP;

        // Sürekli çok-oktavlı değer gürültüsü (karo sınırı YOK!)
        const nMacro = smoothValueNoise(gx * 0.085, gy * 0.085, seedSalt + 11);
        const nMeso = smoothValueNoise(gx * 0.24, gy * 0.24, seedSalt + 37);
        const nFine = smoothValueNoise(gx * 0.95, gy * 0.95, seedSalt + 73);
        const nMicro = smoothValueNoise(gx * 2.4, gy * 2.4, seedSalt + 131);

        // Hafif organik kıyı/biyom kırılımı (düz kare kenarları yumuşatır)
        const warpX = (nMeso - 0.5) * 0.42 + (nFine - 0.5) * 0.12;
        const warpY = (smoothValueNoise(gx * 0.24 + 19.3, gy * 0.24 + 7.7, seedSalt + 53) - 0.5) * 0.42;

        // Bilineer biyom & yükseklik örneklemesi (karo merkezleri ix+0.5, iy+0.5)
        const sx = gx - 0.5 + warpX;
        const sy = gy - 0.5 + warpY;
        const ix0 = clamp(Math.floor(sx), 0, maxW);
        const iy0 = clamp(Math.floor(sy), 0, maxH);
        const ix1 = ix0 < maxW ? ix0 + 1 : maxW;
        const iy1 = iy0 < maxH ? iy0 + 1 : maxH;
        const fx = clamp(sx - ix0, 0, 1);
        const fy = clamp(sy - iy0, 0, 1);
        const ux = fx * fx * (3 - 2 * fx);
        const uy = fy * fy * (3 - 2 * fy);

        const w00 = (1 - ux) * (1 - uy);
        const w10 = ux * (1 - uy);
        const w01 = (1 - ux) * uy;
        const w11 = ux * uy;

        const i00 = iy0 * w + ix0;
        const i10 = iy0 * w + ix1;
        const i01 = iy1 * w + ix0;
        const i11 = iy1 * w + ix1;

        const t00 = terrain[i00];
        const t10 = terrain[i10];
        const t01 = terrain[i01];
        const t11 = terrain[i11];

        let wtWater = 0;
        let wtSand = 0;
        let wtRock = 0;
        let wtForest = 0;

        if (t00 === TERRAIN_WATER) wtWater += w00;
        else if (t00 === TERRAIN_SAND) wtSand += w00;
        else if (t00 === TERRAIN_ROCK) wtRock += w00;
        else if (t00 === TERRAIN_FOREST) wtForest += w00;

        if (t10 === TERRAIN_WATER) wtWater += w10;
        else if (t10 === TERRAIN_SAND) wtSand += w10;
        else if (t10 === TERRAIN_ROCK) wtRock += w10;
        else if (t10 === TERRAIN_FOREST) wtForest += w10;

        if (t01 === TERRAIN_WATER) wtWater += w01;
        else if (t01 === TERRAIN_SAND) wtSand += w01;
        else if (t01 === TERRAIN_ROCK) wtRock += w01;
        else if (t01 === TERRAIN_FOREST) wtForest += w01;

        if (t11 === TERRAIN_WATER) wtWater += w11;
        else if (t11 === TERRAIN_SAND) wtSand += w11;
        else if (t11 === TERRAIN_ROCK) wtRock += w11;
        else if (t11 === TERRAIN_FOREST) wtForest += w11;

        // Gerçek kabartma: zemin kaldırma alanından (mesh ile birebir) eğim, normal ve iç bükeylik
        const hVal = sampleH(gx, gy);
        const zC = field.zAt(gx, gy);
        const zXp = field.zAt(gx + 1, gy);
        const zXm = field.zAt(gx - 1, gy);
        const zYp = field.zAt(gx, gy + 1);
        const zYm = field.zAt(gx, gy - 1);
        const dzx = (zXp - zXm) * 0.5;
        const dzy = (zYp - zYm) * 0.5;
        // Normal (karo yatay ölçeği ≈ 45 px) — sol-üst güneş (−gx, −gy), bina gölgeleriyle aynı yön
        const nx = -dzx * NORMAL_EXAG;
        const ny = -dzy * NORMAL_EXAG;
        const nLen = Math.sqrt(nx * nx + ny * ny + 1);
        const lambert = (nx * SUN_LX + ny * SUN_LY + SUN_LZ) / nLen;
        const relLight = lambert / SUN_LZ;
        const hillShade = clamp(0.25 + relLight * 0.75, 0.52, 1.24) - 1;
        // İç bükey vadi tabanları hafif koyu (ortam kapanması), dışbükey sırtlar hafif açık
        const lap = (zXp + zXm + zYp + zYm) * 0.25 - zC;
        const cavity = clamp(lap * 0.006, -0.05, 0.1);
        const slopeU = Math.sqrt(dzx * dzx + dzy * dzy) * INV_HEIGHT_PX;
        const surfH = zC * INV_HEIGHT_PX + 95;
        const elevLift = clamp((surfH - 95) * 0.0006, -0.03, 0.05) - cavity;

        let r: number;
        let g: number;
        let b: number;

        if (wtWater > 0.48) {
          // Gerçekçi derin → orta → sığ turkuaz su geçişi + kıyı dalga köpüğü
          const depthT = clamp((58 - hVal) / 48, 0, 1);
          const shoreNear = clamp((wtWater - 0.48) / 0.44, 0, 1);
          const deepFactor = clamp(depthT * 0.65 + shoreNear * 0.55 - 0.12, 0, 1);

          // Sığ turkuaz (52, 118, 134) → Orta koyu camgöbeği (34, 82, 108) → Derin Akdeniz laciverti (24, 58, 84)
          if (deepFactor < 0.5) {
            const k = deepFactor * 2;
            r = 52 + (34 - 52) * k;
            g = 118 + (82 - 118) * k;
            b = 134 + (108 - 134) * k;
          } else {
            const k = (deepFactor - 0.5) * 2;
            r = 34 + (24 - 34) * k;
            g = 82 + (58 - 82) * k;
            b = 108 + (84 - 108) * k;
          }

          // Hafif su yüzeyi dalga dokusu
          const ripple = (nFine - 0.5) * 7 + (nMacro - 0.5) * 5;
          r += ripple * 0.6;
          g += ripple * 0.9;
          b += ripple;

          // Kıyı boyunca organik ince dalga köpüğü şeridi
          if (wtWater < 0.63) {
            const foamBand = 1 - Math.abs(wtWater - 0.53) / 0.1;
            const foam = clamp(foamBand * (0.55 + nFine * 0.65) - 0.15, 0, 0.72);
            r += (186 - r) * foam;
            g += (216 - g) * foam;
            b += (224 - b) * foam;
          }
        } else {
          // Kara yüzeyi: pürüzsüz çayır + sıcak zeytin-toprak yamaları + orman tabanı + kum + kaya
          const meadowMix = clamp(nMacro * 0.7 + nMeso * 0.3, 0, 1);
          // Zengin Avrupa/Akdeniz doğal çayır tonları (doygunluğu dengeli, karikatür yeşil YOK)
          let gr = 74 + (104 - 74) * meadowMix;
          let gg = 102 + (120 - 102) * meadowMix;
          let gb = 64 + (74 - 64) * meadowMix;

          // İnce organik toprak / yonca dokusu
          const patch = (nFine - 0.5) * 10 + (nMicro - 0.5) * 6;
          gr += patch * 0.85;
          gg += patch * 0.95;
          gb += patch * 0.55;

          // Orman altı zengin koyu yosun/çam tabanı
          if (wtForest > 0.001) {
            const fr = 58 + nFine * 10;
            const fg = 79 + nFine * 11;
            const fb = 50 + nFine * 7;
            gr += (fr - gr) * wtForest;
            gg += (fg - gg) * wtForest;
            gb += (fb - gb) * wtForest;
          }

          // Kayalık dağ / yamaç yüzeyi
          if (wtRock > 0.001) {
            const rockTone = nMeso * 24 + nMicro * 10;
            const rr = 102 + rockTone;
            const rg = 106 + rockTone;
            const rb = 112 + rockTone * 0.9;
            gr += (rr - gr) * wtRock;
            gg += (rg - gg) * wtRock;
            gb += (rb - gb) * wtRock;
          }

          // Doğal kumsal + kıyı kenarı ıslak kum geçişi
          const shoreSand = clamp((wtWater - 0.08) / 0.4, 0, 1);
          const sandMix = clamp(wtSand + shoreSand * 0.85, 0, 1);
          if (sandMix > 0.001) {
            const wet = clamp((wtWater - 0.28) / 0.2, 0, 1);
            const sr = 192 - wet * 34 + (nMicro - 0.5) * 8;
            const sg = 179 - wet * 30 + (nMicro - 0.5) * 8;
            const sb = 146 - wet * 26 + (nMicro - 0.5) * 6;
            gr += (sr - gr) * sandMix;
            gg += (sg - gg) * sandMix;
            gb += (sb - gb) * sandMix;
          }

          // Yükselti kuşakları: yüksek yaylalar kuru zeytin, zirveler çıplak kaya ve kar
          const highT = clamp((surfH - 150) / 60, 0, 1);
          if (highT > 0.001 && wtWater < 0.05) {
            const hr = 118 + nMeso * 16;
            const hg = 116 + nMeso * 12;
            const hb = 92 + nMeso * 10;
            const k = highT * 0.55 * (1 - wtForest * 0.6);
            gr += (hr - gr) * k;
            gg += (hg - gg) * k;
            gb += (hb - gb) * k;
          }

          // Eğim malzemeleri: orta yamaçlarda toprak, dik şevlerde katmanlı kaya/uçurum
          const dirtT = clamp((slopeU - 6) / 8, 0, 1) * (1 - wtWater) * (1 - wtForest * 0.5);
          if (dirtT > 0.001) {
            const dr = 132 + nFine * 14;
            const dg = 110 + nFine * 10;
            const db = 80 + nFine * 8;
            const k = dirtT * 0.55;
            gr += (dr - gr) * k;
            gg += (dg - gg) * k;
            gb += (db - gb) * k;
          }
          const cliffT = clamp((slopeU - 13) / 12, 0, 1) * (1 - clamp(wtWater * 2, 0, 1));
          if (cliffT > 0.001 || wtRock > 0.001) {
            // Kaya taneciği: piksel düzeyinde ince doku (uzaktan bulanık görünmesin)
            const grain = (hashCell(px + c.x0 * TERRAIN_PX_PER_TILE, py + c.y0 * TERRAIN_PX_PER_TILE, 17) - 0.5) * 14;
            gr += grain * (cliffT + wtRock * 0.7);
            gg += grain * (cliffT + wtRock * 0.7);
            gb += grain * (cliffT + wtRock * 0.7);
          }
          if (cliffT > 0.001) {
            const strata = Math.sin(surfH * 0.32 + nMeso * 9 + nFine * 3) * 6 + (nMicro - 0.5) * 18 + (nFine - 0.5) * 10;
            const cr = 116 + strata;
            const cg = 108 + strata * 0.92;
            const cb = 98 + strata * 0.8;
            gr += (cr - gr) * cliffT;
            gg += (cg - gg) * cliffT;
            gb += (cb - gb) * cliffT;
          }
          const snowT = clamp((surfH - 226) / 14, 0, 1) * (1 - cliffT * 0.75) * clamp(0.65 + nMeso * 0.6, 0, 1);
          if (snowT > 0.001) {
            gr += (238 - gr) * snowT;
            gg += (242 - gg) * snowT;
            gb += (246 - gb) * snowT;
          }

          // Sol-üst güneş + gerçek yamaç gölgelemesi (hillshade)
          const shade = 1 + hillShade + elevLift;
          r = gr * shade;
          g = gg * shade;
          b = gb * shade;
        }

        data[ptr++] = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        data[ptr++] = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        data[ptr++] = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        data[ptr++] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);

    if (c.terrainTex) {
      c.terrainTex.source.update();
    } else {
      const tex = Texture.from(canvas);
      tex.source.scaleMode = 'linear';
      tex.source.addressMode = 'clamp-to-edge';
      c.terrainTex = tex;
      c.terrainMesh.texture = tex;
    }
    // Kabartmalı ağ tepe noktalarını güncel zemin yüksekliğine taşı (yalnızca bu chunk)
    c.terrainGeom = buildTerrainChunkGeometry(field, c.x0, c.y0, c.x1, c.y1, c.terrainGeom);
    const geo = c.terrainMesh.geometry as MeshGeometry;
    if (geo.positions !== c.terrainGeom.positions) geo.positions = c.terrainGeom.positions;
    geo.getBuffer('aPosition').update();
    c.terrainHash = this.computeChunkTerrainHash(c);
    c.terrainCheckNeeded = false;
  }

  private renderWaterShimmer(vis: GridRect): void {
    const g = this.waterAnimLayer;
    g.clear();
    g.visible = true;
    const { w, terrain } = this.game.state.grid;
    const t = this.elapsed;
    const shimmerColor =
      this.daylight.sunset > 0.25 ? 0xf5cc9b : this.daylight.night > 0.4 ? 0x7aa0c4 : 0x9cd2e6;
    const baseAlpha = this.daylight.night > 0.5 ? 0.14 : 0.22;

    const step = this.camera.getZoom() < 0.5 ? 4 : 3;
    const startY = vis.minY - (vis.minY % step);
    const startX = vis.minX - (vis.minX % step);
    let drew = false;
    for (let y = startY; y <= vis.maxY; y += step) {
      const row = y * w;
      for (let x = startX; x <= vis.maxX; x += step) {
        if (terrain[row + x] !== TERRAIN_WATER) continue;
        const jx = (hashCell(x, y, 71) - 0.5) * 1.4;
        const jy = (hashCell(x, y, 89) - 0.5) * 1.4;
        const phase = t * 1.15 + x * 0.63 + y * 0.41 + jx * 2.1;
        const wave = Math.sin(phase);
        if (wave < 0.28) continue;
        const drift = Math.cos(phase * 0.6) * 4.5;
        const sx = isoX(x + 0.5 + jx, y + 0.5 + jy) + drift;
        const sy = isoY(x + 0.5 + jx, y + 0.5 + jy) + wave * 1.2;
        const len = 5.5 + wave * 6.0;
        g.moveTo(sx - len, sy).lineTo(sx + len, sy);
        drew = true;
      }
    }
    if (drew) {
      g.stroke({ width: 1.4, color: shimmerColor, alpha: baseAlpha * 0.85, cap: 'round' });
    }
  }

  // --- Gerçekçi Çok Katmanlı Orman Ağaç Kümeleri (Tek Atlas, 1 Draw Call) ---

  private buildForestChunk(c: ChunkSlot): void {
    const container = c.forestC;
    const oldChildren = container.removeChildren();
    for (let i = 0; i < oldChildren.length; i++) {
      oldChildren[i].destroy();
    }

    const backOld = c.forestBackC.removeChildren();
    for (let i = 0; i < backOld.length; i++) backOld[i].destroy();

    const grid = this.game.state.grid;
    const frames = getSharedTreeFrames();
    if (frames.length < TREE_CROWNS.length) {
      c.hasForest = false;
      return;
    }

    // Yol/ray/bina karoları ağaçsız; komşu ağaçların tacı yolu kapatmaz (render/forestPlacement.ts)
    const trees = planForestTrees(grid, c.x0, c.y0, c.x1, c.y1, {
      zAt: (gx, gy) => terrainField.zAt(gx, gy),
      roadHalf: (code) => getRoadStyle(code).asphaltHalf,
      surfaceZ: (idx, layer) => deckField.surfaceZ(grid, idx, layer),
      rail: this.railMask.get(this.game.state),
    });
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i];
      const sp = new Sprite(frames[tr.frame]);
      sp.anchor.set(0.48, 0.85);
      // Ağaç kökü tam kendi noktasındaki zemine oturur (yamaçta havada kalmaz)
      sp.position.set(tr.wx, tr.wy + 3 - terrainField.zAt(tr.gx, tr.gy));
      sp.scale.set(tr.scale * tr.flip, tr.scale);
      // Hafif organik renk sıcaklığı varyasyonu
      sp.tint = tr.tone < 0.33 ? 0xeef5e8 : tr.tone < 0.66 ? 0xffffff : 0xf4f2df;
      (tr.behindDeck ? c.forestBackC : container).addChild(sp);
    }
    c.hasForest = trees.length > 0;
  }

  // --- İmar Bölgeleri (Boş İmarlı Arsalar) ---

  private buildZoneChunk(c: ChunkSlot): void {
    const g = c.zoneG;
    g.clear();
    const { w, zone, occ, road } = this.game.state.grid;
    let count = 0;

    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        const idx = row + x;
        const zc = zone[idx];
        if (zc === 0 || occ[idx] >= 0 || road[idx] > 0) continue;
        const zType = ZONE_CODE_TO_TYPE[zc];
        if (zType === 'none') continue;
        const col = ZONE_FILL[zType];

        drawDiamond(g, x, y, 0.06)
          .fill({ color: col, alpha: 0.24 })
          .stroke({ width: 1.4, color: col, alpha: 0.68 });
        count++;
      }
    }
    c.hasZone = count > 0;
  }

  // --- 3. Pürüzsüz Eğri Yollar, Kesintisiz Otoyol/Rampa & Kavşaklar ---

  private getIntersectionConfig(x: number, y: number): RuntimeIntersectionConfig | null {
    const ext = this.game.state as unknown as RuntimeStateExt;
    const inter = ext.intersections;
    if (!inter) return null;
    const keyComma = `${x},${y}`;
    const keyUnder = `${x}_${y}`;
    if (inter instanceof Map) {
      return inter.get(keyComma) ?? inter.get(keyUnder) ?? null;
    }
    if (Array.isArray(inter)) {
      for (let i = 0; i < inter.length; i++) {
        if (inter[i].x === x && inter[i].y === y) return inter[i];
      }
      return null;
    }
    return inter[keyComma] ?? inter[keyUnder] ?? null;
  }

  private buildRoadChunk(c: ChunkSlot): void {
    const grid = this.game.state.grid;
    const { w, h, road, roadDir, terrain } = grid;
    const roadElev = getGridRoadElev(grid);
    const roadXArr = (grid as { roadX?: Uint8Array }).roadX;

    // Önce bu chunk'ta herhangi bir yol hücresi var mı hızlıca denetle (boş chunk'a sıfır canvas/GPU belleği!)
    let hasAnyRoad = false;
    let hasGround = false;
    let hasViaduct = false;
    let hasTunnel = false;
    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        const idx = row + x;
        if (road[idx] === 0) continue;
        hasAnyRoad = true;
        const ev = roadElev ? roadElev[idx] : 0;
        if (isElevatedRoadCode(ev)) hasViaduct = true;
        else if (ev === 2) hasTunnel = true;
        else hasGround = true;
        if (roadXArr && roadXArr[idx] > 0) {
          const xev = roadXElevCode(grid.roadXMeta[idx]);
          if (isElevatedRoadCode(xev)) hasViaduct = true;
          else if (xev === 2) hasTunnel = true;
        }
      }
    }

    if (!hasAnyRoad) {
      c.hasRoad = false;
      c.roadSprite.visible = false;
      if (c.roadTex) {
        c.roadTex.destroy(true);
        c.roadTex = null;
        c.roadCanvas = null;
        c.roadSprite.texture = Texture.EMPTY;
      }
      return;
    }

    if (typeof document === 'undefined') {
      c.hasRoad = false;
      return;
    }

    // Dinamik chunk izometrik dünya sınırları (150×150 son kenar 6×16 / 6×6 chunk'lar dahil sıfır taşma/kesilme!)
    const worldMinX = isoX(c.x0, c.y1);
    const worldMaxX = isoX(c.x1, c.y0);
    // Kabartma: yol tuvali chunk'ın en yüksek/en alçak zemin kaldırmasını da kapsamalı
    const roadZ = terrainField.rangeZ(c.x0 - 1, c.y0 - 1, c.x1 + 1, c.y1 + 1);
    roadZ.max = Math.max(roadZ.max, deckField.maxZ(grid, c.x0 - 1, c.y0 - 1, c.x1 + 1, c.y1 + 1) - ROAD_MAX_LIFT_PX);
    const worldMinY = flatIsoY(c.x0, c.y0) - Math.max(0, roadZ.max);
    const worldMaxY = flatIsoY(c.x1, c.y1) - Math.min(0, roadZ.min);
    const originX = Math.floor(worldMinX - ROAD_CANVAS_PAD_X);
    const originY = Math.floor(worldMinY - ROAD_CANVAS_PAD_TOP);
    const pxW = Math.max(8, Math.ceil(worldMaxX - worldMinX + ROAD_CANVAS_PAD_X * 2));
    const pxH = Math.max(8, Math.ceil(worldMaxY - worldMinY + ROAD_CANVAS_PAD_TOP + ROAD_CANVAS_PAD_BOTTOM));

    let canvas = c.roadCanvas;
    let resized = false;
    if (!canvas || canvas.width !== pxW || canvas.height !== pxH) {
      canvas = document.createElement('canvas');
      canvas.width = pxW;
      canvas.height = pxH;
      c.roadCanvas = canvas;
      resized = true;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pxW, pxH);
    ctx.setTransform(1, 0, 0, 1, -originX, -originY);

    // Kot / katlı kesişim farkındalıklı komşu erişimi: (x,y) ana katman yolundan (dx,dy) komşusuna
    // bağlantı varsa komşunun o eksendeki yol kodu, yoksa 0 (ör. +2 viyadük yanındaki zemin yolu).
    const linkCodeAt = (x: number, y: number, dx: number, dy: number): number =>
      roadMainLinkedNeighborCode(grid, x, y, dx, dy);
    // Bağlı komşu karonun (adım ekseninde) yol kodu ve kot kodu
    const nbRoadCode = (x: number, y: number, nx: number, ny: number): number => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return 0;
      const nIdx = ny * w + nx;
      return roadCodeOnLayer(grid, nIdx, roadLayerOnAxis(grid, nIdx, nx !== x ? 0 : 1));
    };
    const nbElevCode = (x: number, y: number, nx: number, ny: number): number => {
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return 0;
      const nIdx = ny * w + nx;
      const layer = roadLayerOnAxis(grid, nIdx, nx !== x ? 0 : 1);
      return layer < 0 ? 0 : roadElevCodeOnLayer(grid, nIdx, layer);
    };
    // onDeck: yükseltilmiş yüzeyler mutlak yükseklikle (düz izometrik tabana göre) çizilir; aksi halde zemine göre
    let onDeck = false;
    const isoY = (gx: number, gy: number): number => (onDeck ? flatIsoY(gx, gy) : groundIsoY(gx, gy));
    const nbLift = (x: number, y: number, nx: number, ny: number): number => {
      if (!onDeck) return groundArmLift(grid, x, y, nx, ny) * 2;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) return 0;
      return deckField.surfaceZOnAxis(grid, ny * w + nx, nx !== x ? 0 : 1);
    };

    const fillPoly = (pts: number[], fillStyle: string) => {
      if (pts.length < 6) return;
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) {
        ctx.lineTo(pts[i], pts[i + 1]);
      }
      ctx.closePath();
      ctx.fillStyle = fillStyle;
      ctx.fill();
    };

    const fillEllipse = (cx: number, cy: number, rx: number, ry: number, fillStyle: string) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = fillStyle;
      ctx.fill();
    };

    const drawGridRect = (
      gx0: number,
      gy0: number,
      gx1: number,
      gy1: number,
      color: number,
      alpha = 1,
      liftY = 0,
    ) => {
      fillPoly(
        [
          isoX(gx0, gy0),
          isoY(gx0, gy0) - liftY,
          isoX(gx1, gy0),
          isoY(gx1, gy0) - liftY,
          isoX(gx1, gy1),
          isoY(gx1, gy1) - liftY,
          isoX(gx0, gy1),
          isoY(gx0, gy1) - liftY,
        ],
        alpha < 1 ? rgbaCss(color, alpha) : hexCss(color),
      );
    };

    const drawDashedCanvas = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      dash: number,
      gap: number,
      strokeStyle: string,
      width: number,
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([dash, gap]);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    };

    // İki farklı yol genişliği veya yükseklik seviyesi buluştuğunda sıfır boşluklu konik/rampalı kol
    const drawTaperedArm = (
      x: number,
      y: number,
      dir: 'n' | 's' | 'w' | 'e',
      centerHalf: number,
      edgeHalf: number,
      fillStyle: string,
      centerLift = 0,
      edgeLift = 0,
      offsetX = 0,
      offsetY = 0,
    ) => {
      const cx = x + 0.5;
      const cy = y + 0.5;
      const ov = 0.025;
      let pts: number[];
      if (dir === 'n') {
        pts = [
          isoX(cx - edgeHalf, y - ov) + offsetX,
          isoY(cx - edgeHalf, y - ov) - edgeLift + offsetY,
          isoX(cx + edgeHalf, y - ov) + offsetX,
          isoY(cx + edgeHalf, y - ov) - edgeLift + offsetY,
          isoX(cx + centerHalf, cy) + offsetX,
          isoY(cx + centerHalf, cy) - centerLift + offsetY,
          isoX(cx - centerHalf, cy) + offsetX,
          isoY(cx - centerHalf, cy) - centerLift + offsetY,
        ];
      } else if (dir === 's') {
        pts = [
          isoX(cx - centerHalf, cy) + offsetX,
          isoY(cx - centerHalf, cy) - centerLift + offsetY,
          isoX(cx + centerHalf, cy) + offsetX,
          isoY(cx + centerHalf, cy) - centerLift + offsetY,
          isoX(cx + edgeHalf, y + 1 + ov) + offsetX,
          isoY(cx + edgeHalf, y + 1 + ov) - edgeLift + offsetY,
          isoX(cx - edgeHalf, y + 1 + ov) + offsetX,
          isoY(cx - edgeHalf, y + 1 + ov) - edgeLift + offsetY,
        ];
      } else if (dir === 'w') {
        pts = [
          isoX(x - ov, cy - edgeHalf) + offsetX,
          isoY(x - ov, cy - edgeHalf) - edgeLift + offsetY,
          isoX(cx, cy - centerHalf) + offsetX,
          isoY(cx, cy - centerHalf) - centerLift + offsetY,
          isoX(cx, cy + centerHalf) + offsetX,
          isoY(cx, cy + centerHalf) - centerLift + offsetY,
          isoX(x - ov, cy + edgeHalf) + offsetX,
          isoY(x - ov, cy + edgeHalf) - edgeLift + offsetY,
        ];
      } else {
        pts = [
          isoX(cx, cy - centerHalf) + offsetX,
          isoY(cx, cy - centerHalf) - centerLift + offsetY,
          isoX(x + 1 + ov, cy - edgeHalf) + offsetX,
          isoY(x + 1 + ov, cy - edgeHalf) - edgeLift + offsetY,
          isoX(x + 1 + ov, cy + edgeHalf) + offsetX,
          isoY(x + 1 + ov, cy + edgeHalf) - edgeLift + offsetY,
          isoX(cx, cy + centerHalf) + offsetX,
          isoY(cx, cy + centerHalf) - centerLift + offsetY,
        ];
      }
      fillPoly(pts, fillStyle);
    };

    // L-dönüşlerinde ve eğri yol adımlarında zikzaksız, 2:1 perspektife tam uyumlu kavisli şerit
    const drawBezierTurnRibbon = (
      p0x: number,
      p0y: number,
      p1x: number,
      p1y: number,
      p2x: number,
      p2y: number,
      w0: number,
      wMid: number,
      w1: number,
      fillStyle: string,
      lift0 = 0,
      liftMid = 0,
      lift1 = 0,
      offsetX = 0,
      offsetY = 0,
    ) => {
      const steps = 6;
      const leftPts: number[] = [];
      const rightPts: number[] = [];
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const omt = 1 - t;
        const bx = omt * omt * p0x + 2 * omt * t * p1x + t * t * p2x;
        const by = omt * omt * p0y + 2 * omt * t * p1y + t * t * p2y;
        const tx = 2 * omt * (p1x - p0x) + 2 * t * (p2x - p1x);
        const ty = 2 * omt * (p1y - p0y) + 2 * t * (p2y - p1y);
        const len = Math.hypot(tx, ty) || 1;
        const nx = -ty / len;
        const ny = tx / len;
        const hw = t < 0.5 ? w0 + (wMid - w0) * (t * 2) : wMid + (w1 - wMid) * ((t - 0.5) * 2);
        const lft = t < 0.5 ? lift0 + (liftMid - lift0) * (t * 2) : liftMid + (lift1 - liftMid) * ((t - 0.5) * 2);
        leftPts.push(isoX(bx + nx * hw, by + ny * hw) + offsetX, isoY(bx + nx * hw, by + ny * hw) - lft + offsetY);
        rightPts.push(isoX(bx - nx * hw, by - ny * hw) + offsetX, isoY(bx - nx * hw, by - ny * hw) - lft + offsetY);
      }
      const poly: number[] = [];
      for (let i = 0; i < leftPts.length; i++) poly.push(leftPts[i]);
      for (let i = rightPts.length - 2; i >= 0; i -= 2) {
        poly.push(rightPts[i], rightPts[i + 1]);
      }
      fillPoly(poly, fillStyle);
    };

    const getLTurnEndpoints = (
      x: number,
      y: number,
      n: boolean,
      s: boolean,
      we: boolean,
      ea: boolean,
    ): { p0x: number; p0y: number; p2x: number; p2y: number; n1: [number, number]; n2: [number, number] } | null => {
      const ov = 0.025;
      if (n && ea && !s && !we) {
        return { p0x: x + 0.5, p0y: y - ov, p2x: x + 1 + ov, p2y: y + 0.5, n1: [x, y - 1], n2: [x + 1, y] };
      }
      if (ea && s && !n && !we) {
        return { p0x: x + 1 + ov, p0y: y + 0.5, p2x: x + 0.5, p2y: y + 1 + ov, n1: [x + 1, y], n2: [x, y + 1] };
      }
      if (s && we && !n && !ea) {
        return { p0x: x + 0.5, p0y: y + 1 + ov, p2x: x - ov, p2y: y + 0.5, n1: [x, y + 1], n2: [x - 1, y] };
      }
      if (we && n && !s && !ea) {
        return { p0x: x - ov, p0y: y + 0.5, p2x: x + 0.5, p2y: y - ov, n1: [x - 1, y], n2: [x, y - 1] };
      }
      return null;
    };

    // Ortak şerit çizgisi / kavşak / tek yön / sokak lambası çizicisi (zemin ve viyadük paylaşır!)
    const drawCellMarkings = (
      x: number,
      y: number,
      rc: number,
      st: RoadStyleDef,
      n: boolean,
      s: boolean,
      we: boolean,
      ea: boolean,
      liftY: number,
      isViaduct: boolean,
    ) => {
      const connCount = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
      const isJunction = connCount >= 3;
      const isAxisNS = (n || s) && !we && !ea;
      const isAxisEW = (we || ea) && !n && !s;
      const isStraightNS = n && s && !we && !ea;
      const isStraightEW = we && ea && !n && !s;
      const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);

      if (isJunction) {
        const interCfg = this.getIntersectionConfig(x, y);
        const cxp = isoX(x + 0.5, y + 0.5);
        const cyp = isoY(x + 0.5, y + 0.5) - liftY;

        if (interCfg?.mode === 'roundabout' && !isViaduct) {
          fillEllipse(cxp, cyp, 24, 12, hexCss(st.asphaltColor));
          drawRoundaboutMarkings(ctx, cxp, cyp, [ea, s, we, n], rgbaCss(ROAD_LINE_WHITE, 0.78));
          fillEllipse(cxp, cyp, 11.5, 5.8, hexCss(ROAD_SIDEWALK));
          fillEllipse(cxp, cyp, 9.2, 4.6, hexCss(ROAD_MEDIAN_GREEN));
          fillEllipse(cxp, cyp - 3.5, 4.2, 4.2, '#2f542d');
          fillEllipse(cxp - 1.2, cyp - 4.8, 2.7, 2.7, '#4b7843');
          return;
        }

        if (!st.isHighway && !isViaduct) {
          ctx.beginPath();
          const addZebraNS = (gyPos: number) => {
            for (let k = -2; k <= 2; k++) {
              const ox = k * 0.1;
              ctx.moveTo(isoX(x + 0.5 + ox, gyPos - 0.045), isoY(x + 0.5 + ox, gyPos - 0.045) - liftY);
              ctx.lineTo(isoX(x + 0.5 + ox, gyPos + 0.045), isoY(x + 0.5 + ox, gyPos + 0.045) - liftY);
            }
          };
          const addZebraEW = (gxPos: number) => {
            for (let k = -2; k <= 2; k++) {
              const oy = k * 0.1;
              ctx.moveTo(isoX(gxPos - 0.045, y + 0.5 + oy), isoY(gxPos - 0.045, y + 0.5 + oy) - liftY);
              ctx.lineTo(isoX(gxPos + 0.045, y + 0.5 + oy), isoY(gxPos + 0.045, y + 0.5 + oy) - liftY);
            }
          };
          if (n) addZebraNS(y + 0.11);
          if (s) addZebraNS(y + 0.89);
          if (we) addZebraEW(x + 0.11);
          if (ea) addZebraEW(x + 0.89);
          ctx.strokeStyle = rgbaCss(ROAD_LINE_WHITE, 0.86);
          ctx.lineWidth = 2.0;
          ctx.stroke();

          const corners: Array<[number, number, boolean]> =
            interCfg?.mode === 'signal'
              ? [
                  [x + 0.07, y + 0.07, true],
                  [x + 0.93, y + 0.07, false],
                  [x + 0.93, y + 0.93, true],
                  [x + 0.07, y + 0.93, false],
                ]
              : [
                  [x + 0.08, y + 0.08, true],
                  [x + 0.92, y + 0.92, false],
                ];

          if (interCfg?.mode !== 'priority') {
            for (let ci = 0; ci < corners.length; ci++) {
              const [kx, ky, green] = corners[ci];
              const px = isoX(kx, ky);
              const py = isoY(kx, ky) - liftY;
              ctx.beginPath();
              ctx.moveTo(px, py);
              ctx.lineTo(px, py - 12);
              ctx.strokeStyle = 'rgba(36, 43, 54, 0.94)';
              ctx.lineWidth = 1.6;
              ctx.stroke();
              ctx.fillStyle = '#181e28';
              ctx.fillRect(px - 1.8, py - 15.5, 3.6, 5.2);
              fillEllipse(px, py - 14, 1.15, 1.15, green ? '#3ec49a' : '#e85468');
              fillEllipse(px, py - 11.7, 1.0, 1.0, green ? '#2d3748' : '#f0b44c');
            }
          }
        }
        return;
      }

      if (lTurn) {
        const lineCol =
          st.rt === 'highway'
            ? ROAD_BARRIER_CONCRETE
            : st.rt === 'road_6l'
              ? ROAD_LINE_YELLOW
              : ROAD_LINE_WHITE;
        const lineW = st.rt === 'highway' ? 2.0 : 1.35;
        const l1 = isViaduct ? (liftY + nbLift(x, y, lTurn.n1[0], lTurn.n1[1])) * 0.5 : 0;
        const l2 = isViaduct ? (liftY + nbLift(x, y, lTurn.n2[0], lTurn.n2[1])) * 0.5 : 0;
        ctx.beginPath();
        ctx.moveTo(isoX(lTurn.p0x, lTurn.p0y), isoY(lTurn.p0x, lTurn.p0y) - l1);
        ctx.quadraticCurveTo(
          isoX(x + 0.5, y + 0.5),
          isoY(x + 0.5, y + 0.5) - liftY,
          isoX(lTurn.p2x, lTurn.p2y),
          isoY(lTurn.p2x, lTurn.p2y) - l2,
        );
        ctx.strokeStyle = rgbaCss(lineCol, 0.84);
        ctx.lineWidth = lineW;
        ctx.lineCap = 'round';
        ctx.stroke();
        return;
      }

      const armEdgeLift = (dir: 'n' | 's' | 'w' | 'e'): number => {
        const nx = dir === 'w' ? x - 1 : dir === 'e' ? x + 1 : x;
        const ny = dir === 'n' ? y - 1 : dir === 's' ? y + 1 : y;
        return (liftY + nbLift(x, y, nx, ny)) * 0.5;
      };

      if (st.rt === 'road_4l_tree' && (isAxisNS || isAxisEW)) {
        if (isAxisNS) {
          const lN = n ? armEdgeLift('n') : liftY;
          const lS = s ? armEdgeLift('s') : liftY;
          if (!isViaduct && lN === 0 && lS === 0) {
            drawGridRect(x + 0.445, y + 0.02, x + 0.555, y + 0.98, ROAD_MEDIAN_GREEN, 1, liftY);
          } else {
            ctx.beginPath();
            ctx.moveTo(isoX(x + 0.5, y + 0.02), isoY(x + 0.5, y + 0.02) - lN);
            ctx.lineTo(isoX(x + 0.5, y + 0.98), isoY(x + 0.5, y + 0.98) - lS);
            ctx.strokeStyle = hexCss(ROAD_BARRIER_CONCRETE);
            ctx.lineWidth = 2.0;
            ctx.stroke();
          }
          drawDashedCanvas(
            isoX(x + 0.28, y + 0.06),
            isoY(x + 0.28, y + 0.06) - lN,
            isoX(x + 0.28, y + 0.94),
            isoY(x + 0.28, y + 0.94) - lS,
            5,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.74),
            1.1,
          );
          drawDashedCanvas(
            isoX(x + 0.72, y + 0.06),
            isoY(x + 0.72, y + 0.06) - lN,
            isoX(x + 0.72, y + 0.94),
            isoY(x + 0.72, y + 0.94) - lS,
            5,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.74),
            1.1,
          );
        } else {
          const lW = we ? armEdgeLift('w') : liftY;
          const lE = ea ? armEdgeLift('e') : liftY;
          if (!isViaduct && lW === 0 && lE === 0) {
            drawGridRect(x + 0.02, y + 0.445, x + 0.98, y + 0.555, ROAD_MEDIAN_GREEN, 1, liftY);
          } else {
            ctx.beginPath();
            ctx.moveTo(isoX(x + 0.02, y + 0.5), isoY(x + 0.02, y + 0.5) - lW);
            ctx.lineTo(isoX(x + 0.98, y + 0.5), isoY(x + 0.98, y + 0.5) - lE);
            ctx.strokeStyle = hexCss(ROAD_BARRIER_CONCRETE);
            ctx.lineWidth = 2.0;
            ctx.stroke();
          }
          drawDashedCanvas(
            isoX(x + 0.06, y + 0.28),
            isoY(x + 0.06, y + 0.28) - lW,
            isoX(x + 0.94, y + 0.28),
            isoY(x + 0.94, y + 0.28) - lE,
            5,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.74),
            1.1,
          );
          drawDashedCanvas(
            isoX(x + 0.06, y + 0.72),
            isoY(x + 0.06, y + 0.72) - lW,
            isoX(x + 0.94, y + 0.72),
            isoY(x + 0.94, y + 0.72) - lE,
            5,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.74),
            1.1,
          );
        }
        if (!isViaduct && (x + y) % 2 === 0) {
          const tx = isoX(x + 0.5, y + 0.5);
          const ty = isoY(x + 0.5, y + 0.5) - liftY;
          fillEllipse(tx + 2, ty + 1, 5.2, 2.7, 'rgba(22, 32, 24, 0.34)');
          fillEllipse(tx, ty - 4.5, 4.6, 4.6, '#2a4e2a');
          fillEllipse(tx - 1, ty - 5.6, 3.1, 3.1, '#467241');
        }
      } else if (st.rt === 'road_6l' || st.rt === 'highway') {
        const isHwy = st.rt === 'highway';
        const centerCol = isHwy ? ROAD_BARRIER_CONCRETE : ROAD_LINE_YELLOW;
        const centerW = isHwy ? 2.1 : 1.25;
        if (isAxisNS || (!we && !ea)) {
          const lN = n ? armEdgeLift('n') : liftY;
          const lS = s ? armEdgeLift('s') : liftY;
          ctx.beginPath();
          ctx.moveTo(isoX(x + 0.47, y), isoY(x + 0.47, y) - lN);
          ctx.lineTo(isoX(x + 0.47, y + 1), isoY(x + 0.47, y + 1) - lS);
          ctx.moveTo(isoX(x + 0.53, y), isoY(x + 0.53, y) - lN);
          ctx.lineTo(isoX(x + 0.53, y + 1), isoY(x + 0.53, y + 1) - lS);
          ctx.strokeStyle = rgbaCss(centerCol, 0.9);
          ctx.lineWidth = centerW;
          ctx.stroke();
          drawDashedCanvas(
            isoX(x + 0.27, y + 0.06),
            isoY(x + 0.27, y + 0.06) - lN,
            isoX(x + 0.27, y + 0.94),
            isoY(x + 0.27, y + 0.94) - lS,
            6,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.78),
            1.1,
          );
          drawDashedCanvas(
            isoX(x + 0.73, y + 0.06),
            isoY(x + 0.73, y + 0.06) - lN,
            isoX(x + 0.73, y + 0.94),
            isoY(x + 0.73, y + 0.94) - lS,
            6,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.78),
            1.1,
          );
        } else if (isAxisEW) {
          const lW = we ? armEdgeLift('w') : liftY;
          const lE = ea ? armEdgeLift('e') : liftY;
          ctx.beginPath();
          ctx.moveTo(isoX(x, y + 0.47), isoY(x, y + 0.47) - lW);
          ctx.lineTo(isoX(x + 1, y + 0.47), isoY(x + 1, y + 0.47) - lE);
          ctx.moveTo(isoX(x, y + 0.53), isoY(x, y + 0.53) - lW);
          ctx.lineTo(isoX(x + 1, y + 0.53), isoY(x + 1, y + 0.53) - lE);
          ctx.strokeStyle = rgbaCss(centerCol, 0.9);
          ctx.lineWidth = centerW;
          ctx.stroke();
          drawDashedCanvas(
            isoX(x + 0.06, y + 0.27),
            isoY(x + 0.06, y + 0.27) - lW,
            isoX(x + 0.94, y + 0.27),
            isoY(x + 0.94, y + 0.27) - lE,
            6,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.78),
            1.1,
          );
          drawDashedCanvas(
            isoX(x + 0.06, y + 0.73),
            isoY(x + 0.06, y + 0.73) - lW,
            isoX(x + 0.94, y + 0.73),
            isoY(x + 0.94, y + 0.73) - lE,
            6,
            5,
            rgbaCss(ROAD_LINE_WHITE, 0.78),
            1.1,
          );
        }
      } else if (st.rt === 'road_2l_oneway' || st.rt === 'highway_ramp') {
        const dir = roadDir[y * w + x] & 3;
        const ddx = dir === 0 ? 0.22 : dir === 2 ? -0.22 : 0;
        const ddy = dir === 1 ? 0.22 : dir === 3 ? -0.22 : 0;
        const tipX = isoX(x + 0.5 + ddx, y + 0.5 + ddy);
        const tipY = isoY(x + 0.5 + ddx, y + 0.5 + ddy) - liftY;
        const tailX = isoX(x + 0.5 - ddx, y + 0.5 - ddy);
        const tailY = isoY(x + 0.5 - ddx, y + 0.5 - ddy) - liftY;
        const wing1X = isoX(x + 0.5 + ddx * 0.2 - ddy * 0.5, y + 0.5 + ddy * 0.2 + ddx * 0.5);
        const wing1Y = isoY(x + 0.5 + ddx * 0.2 - ddy * 0.5, y + 0.5 + ddy * 0.2 + ddx * 0.5) - liftY;
        const wing2X = isoX(x + 0.5 + ddx * 0.2 + ddy * 0.5, y + 0.5 + ddy * 0.2 - ddx * 0.5);
        const wing2Y = isoY(x + 0.5 + ddx * 0.2 + ddy * 0.5, y + 0.5 + ddy * 0.2 - ddx * 0.5) - liftY;

        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(tipX, tipY);
        ctx.moveTo(wing1X, wing1Y);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(wing2X, wing2Y);
        ctx.strokeStyle = rgbaCss(ROAD_LINE_WHITE, 0.86);
        ctx.lineWidth = 1.7;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      } else {
        const cpx = isoX(x + 0.5, y + 0.5);
        const cpy = isoY(x + 0.5, y + 0.5) - liftY;
        const style = rgbaCss(ROAD_LINE_WHITE, 0.82);
        if (n) {
          drawDashedCanvas(isoX(x + 0.5, y + 0.04), isoY(x + 0.5, y + 0.04) - armEdgeLift('n'), cpx, cpy, 5, 4, style, 1.3);
        }
        if (s) {
          drawDashedCanvas(cpx, cpy, isoX(x + 0.5, y + 0.96), isoY(x + 0.5, y + 0.96) - armEdgeLift('s'), 5, 4, style, 1.3);
        }
        if (we) {
          drawDashedCanvas(isoX(x + 0.04, y + 0.5), isoY(x + 0.04, y + 0.5) - armEdgeLift('w'), cpx, cpy, 5, 4, style, 1.3);
        }
        if (ea) {
          drawDashedCanvas(cpx, cpy, isoX(x + 0.96, y + 0.5), isoY(x + 0.96, y + 0.5) - armEdgeLift('e'), 5, 4, style, 1.3);
        }
      }

      // Cadde kenarı sokak lambası direği (her 3 karoda bir, otoyol/viyadük dışı)
      if (!st.isHighway && !isViaduct && (isStraightNS || isStraightEW) && (x + y) % 3 === 0) {
        const lx = isStraightNS ? x + 0.5 - st.curbHalf : x + 0.5;
        const ly = isStraightNS ? y + 0.5 : y + 0.5 - st.curbHalf;
        const px = isoX(lx, ly);
        const py = isoY(lx, ly) - liftY;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 10);
        ctx.strokeStyle = 'rgba(53, 60, 71, 0.84)';
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      void rc;
    };

    // --- AŞAMA A: ZEMİN YOLLARI (elev === 0) ---
    if (hasGround) {
      // A1: Köprü ayakları (su üstü), taş kaldırım & bordür gövdesi
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0) continue;
          if (roadElev && roadElev[idx] !== 0) continue;

          const st = getRoadStyle(rc);
          const onWater = terrain[idx] === TERRAIN_WATER;
          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const n = rcN > 0;
          const s = rcS > 0;
          const we = rcW > 0;
          const ea = rcE > 0;
          const r = st.curbHalf;

          if (onWater) {
            const cxp = isoX(x + 0.5, y + 0.5);
            const cyp = isoY(x + 0.5, y + 0.5);
            fillEllipse(cxp + 4, cyp + 9, 19, 9.5, rgbaCss(ROAD_BRIDGE_PIER, 0.46));
          }

          const baseCss = hexCss(onWater ? ROAD_BRIDGE_DECK : st.curbColor);
          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).curbHalf) * 0.5;
            const w1 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).curbHalf) * 0.5;
            const lift1 = nbLift(x, y, lTurn.n1[0], lTurn.n1[1]) * 0.5;
            const lift2 = nbLift(x, y, lTurn.n2[0], lTurn.n2[1]) * 0.5;
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              r,
              w1,
              baseCss,
              lift1,
              0,
              lift2,
            );
            continue;
          }

          const connCount = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
          const cxp = isoX(x + 0.5, y + 0.5);
          const cyp = isoY(x + 0.5, y + 0.5);
          const padBoost = connCount >= 3 ? 1.08 : 1.0;
          fillEllipse(cxp, cyp, r * TW * 0.54 * padBoost, r * TH * 0.54 * padBoost, baseCss);

          if (n) {
            const eLift = nbLift(x, y, x, y - 1) * 0.5;
            drawTaperedArm(x, y, 'n', r, (r + getRoadStyle(rcN).curbHalf) * 0.5, baseCss, 0, eLift);
          }
          if (s) {
            const eLift = nbLift(x, y, x, y + 1) * 0.5;
            drawTaperedArm(x, y, 's', r, (r + getRoadStyle(rcS).curbHalf) * 0.5, baseCss, 0, eLift);
          }
          if (we) {
            const eLift = nbLift(x, y, x - 1, y) * 0.5;
            drawTaperedArm(x, y, 'w', r, (r + getRoadStyle(rcW).curbHalf) * 0.5, baseCss, 0, eLift);
          }
          if (ea) {
            const eLift = nbLift(x, y, x + 1, y) * 0.5;
            drawTaperedArm(x, y, 'e', r, (r + getRoadStyle(rcE).curbHalf) * 0.5, baseCss, 0, eLift);
          }

          if (!n && !s && (we || ea) && nbLift(x, y, x - 1, y) === 0 && nbLift(x, y, x + 1, y) === 0) {
            ctx.beginPath();
            ctx.moveTo(isoX(x + 0.04, y + 0.5 - r), isoY(x + 0.04, y + 0.5 - r));
            ctx.lineTo(isoX(x + 0.96, y + 0.5 - r), isoY(x + 0.96, y + 0.5 - r));
            ctx.moveTo(isoX(x + 0.04, y + 0.5 + r), isoY(x + 0.04, y + 0.5 + r));
            ctx.lineTo(isoX(x + 0.96, y + 0.5 + r), isoY(x + 0.96, y + 0.5 + r));
            ctx.strokeStyle = rgbaCss(ROAD_CURB, 0.72);
            ctx.lineWidth = 1.2;
            ctx.stroke();
          } else if (!we && !ea && (n || s) && nbLift(x, y, x, y - 1) === 0 && nbLift(x, y, x, y + 1) === 0) {
            ctx.beginPath();
            ctx.moveTo(isoX(x + 0.5 - r, y + 0.04), isoY(x + 0.5 - r, y + 0.04));
            ctx.lineTo(isoX(x + 0.5 - r, y + 0.96), isoY(x + 0.5 - r, y + 0.96));
            ctx.moveTo(isoX(x + 0.5 + r, y + 0.04), isoY(x + 0.5 + r, y + 0.04));
            ctx.lineTo(isoX(x + 0.5 + r, y + 0.96), isoY(x + 0.5 + r, y + 0.96));
            ctx.strokeStyle = rgbaCss(ROAD_CURB, 0.72);
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }
      }

      // A2: Zemin asfalt gövdesi
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0) continue;
          if (roadElev && roadElev[idx] !== 0) continue;

          const st = getRoadStyle(rc);
          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const n = rcN > 0;
          const s = rcS > 0;
          const we = rcW > 0;
          const ea = rcE > 0;
          const a = st.asphaltHalf;
          const toneCss = hexCss(
            adjustBrightness(st.asphaltColor, 0.985 + smoothValueNoise(x * 0.35, y * 0.35, 211) * 0.03),
          );

          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (a + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).asphaltHalf) * 0.5;
            const w1 = (a + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).asphaltHalf) * 0.5;
            const lift1 = nbLift(x, y, lTurn.n1[0], lTurn.n1[1]) * 0.5;
            const lift2 = nbLift(x, y, lTurn.n2[0], lTurn.n2[1]) * 0.5;
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              a,
              w1,
              toneCss,
              lift1,
              0,
              lift2,
            );
            continue;
          }

          const connCount = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
          const cxp = isoX(x + 0.5, y + 0.5);
          const cyp = isoY(x + 0.5, y + 0.5);
          const padBoost = connCount >= 3 ? 1.12 : 1.02;
          fillEllipse(cxp, cyp, a * TW * 0.54 * padBoost, a * TH * 0.54 * padBoost, toneCss);

          if (n) {
            const eLift = nbLift(x, y, x, y - 1) * 0.5;
            drawTaperedArm(x, y, 'n', a, (a + getRoadStyle(rcN).asphaltHalf) * 0.5, toneCss, 0, eLift);
          }
          if (s) {
            const eLift = nbLift(x, y, x, y + 1) * 0.5;
            drawTaperedArm(x, y, 's', a, (a + getRoadStyle(rcS).asphaltHalf) * 0.5, toneCss, 0, eLift);
          }
          if (we) {
            const eLift = nbLift(x, y, x - 1, y) * 0.5;
            drawTaperedArm(x, y, 'w', a, (a + getRoadStyle(rcW).asphaltHalf) * 0.5, toneCss, 0, eLift);
          }
          if (ea) {
            const eLift = nbLift(x, y, x + 1, y) * 0.5;
            drawTaperedArm(x, y, 'e', a, (a + getRoadStyle(rcE).asphaltHalf) * 0.5, toneCss, 0, eLift);
          }
        }
      }

      // A3: Zemin şeritleri, kavşaklar, trafik ışıkları ve sokak lambaları
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0) continue;
          if (roadElev && roadElev[idx] !== 0) continue;
          const st = getRoadStyle(rc);
          const n = linkCodeAt(x, y, 0, -1) > 0;
          const s = linkCodeAt(x, y, 0, 1) > 0;
          const we = linkCodeAt(x, y, -1, 0) > 0;
          const ea = linkCodeAt(x, y, 1, 0) > 0;
          drawCellMarkings(x, y, rc, st, n, s, we, ea, 0, false);
        }
      }
    }

    // --- AŞAMA B: TÜNEL YÜZEY İZİ & KEMERLİ BETON TÜNEL AĞZI / PORTAL (elev === 2) ---
    if (hasTunnel) {
      const drawTunnelPortal = (x: number, y: number, faceDir: 'n' | 's' | 'w' | 'e', asphaltHalf: number) => {
        const hw = clamp(asphaltHalf + 0.08, 0.34, 0.48);
        let throatPts: number[];
        let pLx: number;
        let pLy: number;
        let pRx: number;
        let pRy: number;
        let backDx: number;
        let backDy: number;

        if (faceDir === 'n') {
          const yFace = y + 0.34;
          throatPts = [
            isoX(x + 0.5 - asphaltHalf, y - 0.02),
            isoY(x + 0.5 - asphaltHalf, y - 0.02),
            isoX(x + 0.5 + asphaltHalf, y - 0.02),
            isoY(x + 0.5 + asphaltHalf, y - 0.02),
            isoX(x + 0.5 + asphaltHalf, yFace),
            isoY(x + 0.5 + asphaltHalf, yFace),
            isoX(x + 0.5 - asphaltHalf, yFace),
            isoY(x + 0.5 - asphaltHalf, yFace),
          ];
          pLx = isoX(x + 0.5 - hw, yFace);
          pLy = isoY(x + 0.5 - hw, yFace);
          pRx = isoX(x + 0.5 + hw, yFace);
          pRy = isoY(x + 0.5 + hw, yFace);
          backDx = isoX(0, 0.24) - isoX(0, 0);
          backDy = isoY(0, 0.24) - isoY(0, 0);
        } else if (faceDir === 's') {
          const yFace = y + 0.66;
          throatPts = [
            isoX(x + 0.5 - asphaltHalf, yFace),
            isoY(x + 0.5 - asphaltHalf, yFace),
            isoX(x + 0.5 + asphaltHalf, yFace),
            isoY(x + 0.5 + asphaltHalf, yFace),
            isoX(x + 0.5 + asphaltHalf, y + 1.02),
            isoY(x + 0.5 + asphaltHalf, y + 1.02),
            isoX(x + 0.5 - asphaltHalf, y + 1.02),
            isoY(x + 0.5 - asphaltHalf, y + 1.02),
          ];
          pLx = isoX(x + 0.5 - hw, yFace);
          pLy = isoY(x + 0.5 - hw, yFace);
          pRx = isoX(x + 0.5 + hw, yFace);
          pRy = isoY(x + 0.5 + hw, yFace);
          backDx = isoX(0, -0.24) - isoX(0, 0);
          backDy = isoY(0, -0.24) - isoY(0, 0);
        } else if (faceDir === 'w') {
          const xFace = x + 0.34;
          throatPts = [
            isoX(x - 0.02, y + 0.5 - asphaltHalf),
            isoY(x - 0.02, y + 0.5 - asphaltHalf),
            isoX(xFace, y + 0.5 - asphaltHalf),
            isoY(xFace, y + 0.5 - asphaltHalf),
            isoX(xFace, y + 0.5 + asphaltHalf),
            isoY(xFace, y + 0.5 + asphaltHalf),
            isoX(x - 0.02, y + 0.5 + asphaltHalf),
            isoY(x - 0.02, y + 0.5 + asphaltHalf),
          ];
          pLx = isoX(xFace, y + 0.5 - hw);
          pLy = isoY(xFace, y + 0.5 - hw);
          pRx = isoX(xFace, y + 0.5 + hw);
          pRy = isoY(xFace, y + 0.5 + hw);
          backDx = isoX(0.24, 0) - isoX(0, 0);
          backDy = isoY(0.24, 0) - isoY(0, 0);
        } else {
          const xFace = x + 0.66;
          throatPts = [
            isoX(xFace, y + 0.5 - asphaltHalf),
            isoY(xFace, y + 0.5 - asphaltHalf),
            isoX(x + 1.02, y + 0.5 - asphaltHalf),
            isoY(x + 1.02, y + 0.5 - asphaltHalf),
            isoX(x + 1.02, y + 0.5 + asphaltHalf),
            isoY(x + 1.02, y + 0.5 + asphaltHalf),
            isoX(xFace, y + 0.5 + asphaltHalf),
            isoY(xFace, y + 0.5 + asphaltHalf),
          ];
          pLx = isoX(xFace, y + 0.5 - hw);
          pLy = isoY(xFace, y + 0.5 - hw);
          pRx = isoX(xFace, y + 0.5 + hw);
          pRy = isoY(xFace, y + 0.5 + hw);
          backDx = isoX(-0.24, 0) - isoX(0, 0);
          backDy = isoY(-0.24, 0) - isoY(0, 0);
        }

        // 1) Tünel yaklaşım asfalt ağzı + zemin gölgesi
        fillPoly(throatPts, '#2b313a');

        // 2) Portal beton kafa duvarı + üst beton lento + yan istinat duvarları
        const wallH = 13.5;
        const midX = (pLx + pRx) * 0.5;
        const midY = (pLy + pRy) * 0.5;

        // Üst toprak / beton kapak bloğu (tünelin içine doğru uzanan kemer başlığı)
        fillPoly(
          [
            pLx,
            pLy - wallH,
            pRx,
            pRy - wallH,
            pRx + backDx,
            pRy + backDy - wallH + 2.5,
            pLx + backDx,
            pLy + backDy - wallH + 2.5,
          ],
          '#bec7d4',
        );
        // Kapak üstünde hafif doğal yamaç gölgesi
        fillPoly(
          [
            pLx + backDx * 0.25,
            pLy + backDy * 0.25 - wallH + 0.6,
            pRx + backDx * 0.25,
            pRy + backDy * 0.25 - wallH + 0.6,
            pRx + backDx,
            pRy + backDy - wallH + 2.5,
            pLx + backDx,
            pLy + backDy - wallH + 2.5,
          ],
          'rgba(78, 98, 72, 0.52)',
        );

        // Yan istinat yüzeyi (3B derinlik)
        fillPoly(
          [
            pRx,
            pRy,
            pRx + backDx,
            pRy + backDy,
            pRx + backDx,
            pRy + backDy - wallH + 2.5,
            pRx,
            pRy - wallH,
          ],
          '#6f7887',
        );

        // Ön beton kafa duvarı (alınlık)
        fillPoly(
          [pLx, pLy, pRx, pRy, pRx, pRy - wallH, pLx, pLy - wallH],
          '#9aa3b2',
        );

        // Üst beton bordür kenarı
        ctx.beginPath();
        ctx.moveTo(pLx, pLy - wallH);
        ctx.lineTo(pRx, pRy - wallH);
        ctx.strokeStyle = '#dce3ee';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // 3) Koyu kemerli tünel geçit açıklığı (parabolik/kemerli izometrik ağız)
        const aLx = pLx + (pRx - pLx) * 0.17;
        const aLy = pLy + (pRy - pLy) * 0.17;
        const aRx = pLx + (pRx - pLx) * 0.83;
        const aRy = pLy + (pRy - pLy) * 0.83;
        const archCtrlY = midY - wallH * 1.18;

        ctx.beginPath();
        ctx.moveTo(aLx, aLy);
        ctx.lineTo(aLx, aLy - wallH * 0.35);
        ctx.quadraticCurveTo(midX, archCtrlY, aRx, aRy - wallH * 0.35);
        ctx.lineTo(aRx, aRy);
        ctx.closePath();
        ctx.fillStyle = '#0c1119';
        ctx.fill();

        // Kemer iç kenarında kehribar-beyaz güvenlik şeridi
        ctx.beginPath();
        ctx.moveTo(aLx, aLy - wallH * 0.34);
        ctx.quadraticCurveTo(midX, archCtrlY + 0.5, aRx, aRy - wallH * 0.34);
        ctx.strokeStyle = 'rgba(240, 180, 76, 0.88)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };

      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || roadElev[idx] !== 2) continue;

          const st = getRoadStyle(rc);
          const cxp = isoX(x + 0.5, y + 0.5);
          const cyp = isoY(x + 0.5, y + 0.5);

          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const evN = nbElevCode(x, y, x, y - 1);
          const evS = nbElevCode(x, y, x, y + 1);
          const evW = nbElevCode(x, y, x - 1, y);
          const evE = nbElevCode(x, y, x + 1, y);

          // Yüzeyde temiz araziyi koruyan hafif kesikli yeraltı hizalama izi
          const traceCss = 'rgba(218, 178, 110, 0.24)';
          if (rcN > 0 && evN === 2) {
            drawDashedCanvas(cxp, cyp, isoX(x + 0.5, y), isoY(x + 0.5, y), 4, 5, traceCss, 1.5);
          }
          if (rcS > 0 && evS === 2) {
            drawDashedCanvas(cxp, cyp, isoX(x + 0.5, y + 1), isoY(x + 0.5, y + 1), 4, 5, traceCss, 1.5);
          }
          if (rcW > 0 && evW === 2) {
            drawDashedCanvas(cxp, cyp, isoX(x, y + 0.5), isoY(x, y + 0.5), 4, 5, traceCss, 1.5);
          }
          if (rcE > 0 && evE === 2) {
            drawDashedCanvas(cxp, cyp, isoX(x + 1, y + 0.5), isoY(x + 1, y + 0.5), 4, 5, traceCss, 1.5);
          }

          // Zemin/viyadük yolundan tünele geçiş kenarlarında kemerli beton tünel ağzı (portal)
          let drewPortal = false;
          if (rcN > 0 && evN !== 2) {
            drawTunnelPortal(x, y, 'n', st.asphaltHalf);
            drewPortal = true;
          }
          if (rcW > 0 && evW !== 2) {
            drawTunnelPortal(x, y, 'w', st.asphaltHalf);
            drewPortal = true;
          }
          if (rcE > 0 && evE !== 2) {
            drawTunnelPortal(x, y, 'e', st.asphaltHalf);
            drewPortal = true;
          }
          if (rcS > 0 && evS !== 2) {
            drawTunnelPortal(x, y, 's', st.asphaltHalf);
            drewPortal = true;
          }

          // Bağımsız / uç tünel karosu için de açık uçta belirgin tünel ağzı göster
          if (!drewPortal) {
            const tunCount =
              (rcN > 0 && evN === 2 ? 1 : 0) +
              (rcS > 0 && evS === 2 ? 1 : 0) +
              (rcW > 0 && evW === 2 ? 1 : 0) +
              (rcE > 0 && evE === 2 ? 1 : 0);
            if (tunCount <= 1) {
              const fallbackDir: 'n' | 's' | 'w' | 'e' =
                rcN > 0 && evN === 2
                  ? 's'
                  : rcS > 0 && evS === 2
                    ? 'n'
                    : rcW > 0 && evW === 2
                      ? 'e'
                      : rcE > 0 && evE === 2
                        ? 'w'
                        : 's';
              drawTunnelPortal(x, y, fallbackDir, st.asphaltHalf);
            }
          }
        }
      }
    }

    // B2: Katlı kesişimde yolun altından geçen tünel (ikinci katman) için yüzey izi
    if (hasTunnel && roadXArr) {
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          if (roadXArr[idx] === 0 || roadXElevCode(grid.roadXMeta[idx]) !== 2) continue;
          const traceCss = 'rgba(218, 178, 110, 0.3)';
          if (roadXAxis(grid.roadXMeta[idx]) === 1) {
            drawDashedCanvas(isoX(x + 0.5, y), isoY(x + 0.5, y), isoX(x + 0.5, y + 1), isoY(x + 0.5, y + 1), 4, 5, traceCss, 1.5);
          } else {
            drawDashedCanvas(isoX(x, y + 0.5), isoY(x, y + 0.5), isoX(x + 1, y + 0.5), isoY(x + 1, y + 0.5), 4, 5, traceCss, 1.5);
          }
        }
      }
    }

    // --- AŞAMA C: YÜKSELTİLMİŞ VİYADÜKLER (elev === 1, -14 px tabliye + zemin gölgesi + beton ayaklar + korkuluk) ---
    if (hasViaduct) {
      // Geçerli viyadük karosu bağlamı (kenar yüksekliği hesapları için)
      let curVX = 0;
      let curVY = 0;
      let curVLift = VIADUCT_LIFT_PX;
      const setViaductCell = (vx: number, vy: number): number => {
        curVX = vx;
        curVY = vy;
        curVLift = deckField.surfaceZ(grid, vy * w + vx, 0);
        return curVLift;
      };

      const drawConcretePier = (cxp: number, cyp: number, wide: boolean, lift = VIADUCT_LIFT_PX) => {
        // Yüksek kotlarda daha kalın gövde
        const tall = lift > VIADUCT_LIFT_PX * 1.5;
        const halfShaft = (wide ? 4.6 : 3.6) + (tall ? 0.8 : 0);
        const capHalf = wide ? 10.5 : 8.5;
        const topY = cyp - lift + 3.5;
        const baseY = cyp + 2.5;

        // Zemin ayak gölgesi
        fillEllipse(cxp + 3, baseY + 1.5, capHalf * 0.95, capHalf * 0.45, 'rgba(9, 15, 24, 0.42)');

        // Beton temel kaidesi (plinth)
        fillPoly(
          [
            cxp - halfShaft - 1.8,
            baseY,
            cxp,
            baseY + 2.6,
            cxp + halfShaft + 1.8,
            baseY,
            cxp,
            baseY - 2.4,
          ],
          '#8791a0',
        );

        // Köprü ayağı dikey gövdesi (sol güneşli beton yüz + sağ gölgeli beton yüz)
        fillPoly(
          [
            cxp - halfShaft,
            baseY - 0.5,
            cxp,
            baseY + 1.2,
            cxp,
            topY + 1.0,
            cxp - halfShaft,
            topY - 0.5,
          ],
          '#bcc5d1',
        );
        fillPoly(
          [
            cxp,
            baseY + 1.2,
            cxp + halfShaft,
            baseY - 0.5,
            cxp + halfShaft,
            topY - 0.5,
            cxp,
            topY + 1.0,
          ],
          '#778191',
        );

        // Üst başlık kirişi (crosshead cap beam)
        fillPoly(
          [
            cxp - capHalf,
            topY - 1.0,
            cxp,
            topY + 2.4,
            cxp + capHalf,
            topY - 1.0,
            cxp + capHalf,
            topY - 4.2,
            cxp,
            topY - 1.0,
            cxp - capHalf,
            topY - 4.2,
          ],
          '#9aa4b4',
        );
        ctx.beginPath();
        ctx.moveTo(cxp - capHalf, topY - 4.2);
        ctx.lineTo(cxp, topY - 1.0);
        ctx.lineTo(cxp + capHalf, topY - 4.2);
        ctx.strokeStyle = '#d4dce7';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      };

      const drawParapetWall = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        wallH: number,
        isSunlit: boolean,
      ) => {
        fillPoly(
          [x0, y0 + 1.2, x1, y1 + 1.2, x1, y1 - wallH, x0, y0 - wallH],
          isSunlit ? '#c8d0dc' : '#96a0af',
        );
        ctx.beginPath();
        ctx.moveTo(x0, y0 - wallH);
        ctx.lineTo(x1, y1 - wallH);
        ctx.strokeStyle = '#e5ebf4';
        ctx.lineWidth = 1.5;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x0, y0 + 1.2);
        ctx.lineTo(x1, y1 + 1.2);
        ctx.strokeStyle = 'rgba(62, 70, 84, 0.72)';
        ctx.lineWidth = 0.9;
        ctx.stroke();
      };

      const drawCurvedParapet = (
        p0x: number,
        p0y: number,
        p1x: number,
        p1y: number,
        p2x: number,
        p2y: number,
        w0: number,
        wMid: number,
        w1: number,
        lift0: number,
        liftMid: number,
        lift1: number,
        sideSign: 1 | -1,
      ) => {
        const steps = 6;
        const wallH = 3.8;
        const topPts: number[] = [];
        const botPts: number[] = [];
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const omt = 1 - t;
          const bx = omt * omt * p0x + 2 * omt * t * p1x + t * t * p2x;
          const by = omt * omt * p0y + 2 * omt * t * p1y + t * t * p2y;
          const tx = 2 * omt * (p1x - p0x) + 2 * t * (p2x - p1x);
          const ty = 2 * omt * (p1y - p0y) + 2 * t * (p2y - p1y);
          const len = Math.hypot(tx, ty) || 1;
          const nx = (-ty / len) * sideSign;
          const ny = (tx / len) * sideSign;
          const hw = t < 0.5 ? w0 + (wMid - w0) * (t * 2) : wMid + (w1 - wMid) * ((t - 0.5) * 2);
          const lft = t < 0.5 ? lift0 + (liftMid - lift0) * (t * 2) : liftMid + (lift1 - liftMid) * ((t - 0.5) * 2);
          const sx = isoX(bx + nx * hw, by + ny * hw);
          const sy = isoY(bx + nx * hw, by + ny * hw) - lft;
          topPts.push(sx, sy - wallH);
          botPts.push(sx, sy + 1.0);
        }
        const poly: number[] = [];
        for (let i = 0; i < topPts.length; i++) poly.push(topPts[i]);
        for (let i = botPts.length - 2; i >= 0; i -= 2) poly.push(botPts[i], botPts[i + 1]);
        fillPoly(poly, sideSign > 0 ? '#bcc5d3' : '#959fae');

        ctx.beginPath();
        ctx.moveTo(topPts[0], topPts[1]);
        for (let i = 2; i < topPts.length; i += 2) ctx.lineTo(topPts[i], topPts[i + 1]);
        ctx.strokeStyle = '#e5ebf4';
        ctx.lineWidth = 1.45;
        ctx.lineCap = 'round';
        ctx.stroke();
      };

      const viaductEdgeLift = (nx: number, ny: number): number => {
        return (curVLift + nbLift(curVX, curVY, nx, ny)) * 0.5;
      };

      // C1: Zemin gölgesi (lift=0, sağ-alt kaydırılmış) + gerçekçi beton köprü ayakları (piers)
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y) - terrainField.zCell(x, y);

          const st = getRoadStyle(rc);
          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const n = rcN > 0;
          const s = rcS > 0;
          const we = rcW > 0;
          const ea = rcE > 0;
          const r = st.curbHalf;
          const shCss = 'rgba(10, 16, 28, 0.36)';
          // Yüksek tabliye gölgesi zemine daha uzağa düşer
          const shDx = 2 + selfLift * 0.34;
          const shDy = 2.6 + selfLift * 0.35;

          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).curbHalf) * 0.5;
            const w1 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).curbHalf) * 0.5;
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              r,
              w1,
              shCss,
              0,
              0,
              0,
              shDx,
              shDy,
            );
          } else {
            const cxp = isoX(x + 0.5, y + 0.5);
            const cyp = isoY(x + 0.5, y + 0.5);
            fillEllipse(cxp + shDx, cyp + shDy, r * TW * 0.56, r * TH * 0.56, shCss);
            if (n) drawTaperedArm(x, y, 'n', r, (r + getRoadStyle(rcN).curbHalf) * 0.5, shCss, 0, 0, shDx, shDy);
            if (s) drawTaperedArm(x, y, 's', r, (r + getRoadStyle(rcS).curbHalf) * 0.5, shCss, 0, 0, shDx, shDy);
            if (we) drawTaperedArm(x, y, 'w', r, (r + getRoadStyle(rcW).curbHalf) * 0.5, shCss, 0, 0, shDx, shDy);
            if (ea) drawTaperedArm(x, y, 'e', r, (r + getRoadStyle(rcE).curbHalf) * 0.5, shCss, 0, 0, shDx, shDy);
          }
        }
      }

      // Köprü ayaklarını zemin gölgesinin üstüne, tabliyenin altına çiz
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y);
          const st = getRoadStyle(rc);
          const cxp = isoX(x + 0.5, y + 0.5);
          const groundLift = terrainLiftPx(grid, x, y);
          // Ayak tabanı karonun zemininde (flatIsoY − zemin); selfLift tabliyenin mutlak yüksekliğidir
          const cyp = flatIsoY(x + 0.5, y + 0.5) - groundLift;
          const wide = st.isHighway || st.rt === 'road_6l';
          if (terrain[idx] === TERRAIN_WATER) {
            // Su üstü köprü: ayaklar iki karoda bir, tabanda dalga köpüğü
            if ((x + y) % 2 !== 0) continue;
            drawPierFoam(ctx, cxp, cyp, wide);
          }
          // Tabliye zemine değmek üzereyse (rampa dibi) ayak çizilmez
          if (selfLift - groundLift < 6) continue;
          drawConcretePier(cxp, cyp, wide, selfLift - groundLift);
        }
      }

      onDeck = true;
      // C2: Beton kutu kesit alt tabliye kalınlığı + yükseltilmiş beton tabliye kenarı (-14 px)
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y);

          const st = getRoadStyle(rc);
          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const n = rcN > 0;
          const s = rcS > 0;
          const we = rcW > 0;
          const ea = rcE > 0;
          const r = st.curbHalf;
          const overWaterDeck = terrain[idx] === TERRAIN_WATER;
          const slabSkirtCss = overWaterDeck ? '#3b5a72' : '#6f7887';
          const deckCss = overWaterDeck ? '#aab6c3' : '#bfc7d3';
          const skirtLift = selfLift - (overWaterDeck ? 4.6 : 3.6);

          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).curbHalf) * 0.5;
            const w1 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).curbHalf) * 0.5;
            const l0 = viaductEdgeLift(lTurn.n1[0], lTurn.n1[1]);
            const l1 = viaductEdgeLift(lTurn.n2[0], lTurn.n2[1]);
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              r,
              w1,
              slabSkirtCss,
              l0 - 3.6,
              skirtLift,
              l1 - 3.6,
            );
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              r,
              w1,
              deckCss,
              l0,
              selfLift,
              l1,
            );
            continue;
          }

          const connCount = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
          const cxp = isoX(x + 0.5, y + 0.5);
          const cyp = isoY(x + 0.5, y + 0.5);
          const padBoost = connCount >= 3 ? 1.08 : 1.0;

          // Alt beton kutu kesit (3.6 px kalınlık)
          fillEllipse(cxp, cyp - skirtLift, r * TW * 0.54 * padBoost, r * TH * 0.54 * padBoost, slabSkirtCss);
          if (n) {
            const l = viaductEdgeLift(x, y - 1);
            drawTaperedArm(x, y, 'n', r, (r + getRoadStyle(rcN).curbHalf) * 0.5, slabSkirtCss, skirtLift, l - 3.6);
          }
          if (s) {
            const l = viaductEdgeLift(x, y + 1);
            drawTaperedArm(x, y, 's', r, (r + getRoadStyle(rcS).curbHalf) * 0.5, slabSkirtCss, skirtLift, l - 3.6);
          }
          if (we) {
            const l = viaductEdgeLift(x - 1, y);
            drawTaperedArm(x, y, 'w', r, (r + getRoadStyle(rcW).curbHalf) * 0.5, slabSkirtCss, skirtLift, l - 3.6);
          }
          if (ea) {
            const l = viaductEdgeLift(x + 1, y);
            drawTaperedArm(x, y, 'e', r, (r + getRoadStyle(rcE).curbHalf) * 0.5, slabSkirtCss, skirtLift, l - 3.6);
          }

          // Üst beton tabliye yüzeyi (-14 px)
          fillEllipse(cxp, cyp - selfLift, r * TW * 0.54 * padBoost, r * TH * 0.54 * padBoost, deckCss);
          if (n) drawTaperedArm(x, y, 'n', r, (r + getRoadStyle(rcN).curbHalf) * 0.5, deckCss, selfLift, viaductEdgeLift(x, y - 1));
          if (s) drawTaperedArm(x, y, 's', r, (r + getRoadStyle(rcS).curbHalf) * 0.5, deckCss, selfLift, viaductEdgeLift(x, y + 1));
          if (we) drawTaperedArm(x, y, 'w', r, (r + getRoadStyle(rcW).curbHalf) * 0.5, deckCss, selfLift, viaductEdgeLift(x - 1, y));
          if (ea) drawTaperedArm(x, y, 'e', r, (r + getRoadStyle(rcE).curbHalf) * 0.5, deckCss, selfLift, viaductEdgeLift(x + 1, y));
        }
      }

      // C3: Arka (kuzey/batı) beton korkuluklar → yükseltilmiş asfalt → şeritler → ön (güney/doğu) beton korkuluklar
      // Önce arka korkuluklar (derinlik sırası: asfaltın arkasında kalır!)
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y);
          const st = getRoadStyle(rc);
          const n = linkCodeAt(x, y, 0, -1) > 0;
          const s = linkCodeAt(x, y, 0, 1) > 0;
          const we = linkCodeAt(x, y, -1, 0) > 0;
          const ea = linkCodeAt(x, y, 1, 0) > 0;
          const r = st.curbHalf;
          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) continue;

          if (!we && !ea && (n || s)) {
            const sp = parapetSpan(n ? viaductEdgeLift(x, y - 1) : null, s ? viaductEdgeLift(x, y + 1) : null, selfLift);
            // Batı kenarı (arka-sol)
            drawParapetWall(
              isoX(x + 0.5 - r, y + sp.t0),
              isoY(x + 0.5 - r, y + sp.t0) - sp.lift0,
              isoX(x + 0.5 - r, y + sp.t1),
              isoY(x + 0.5 - r, y + sp.t1) - sp.lift1,
              3.8,
              true,
            );
          } else if (!n && !s && (we || ea)) {
            const sp = parapetSpan(we ? viaductEdgeLift(x - 1, y) : null, ea ? viaductEdgeLift(x + 1, y) : null, selfLift);
            // Kuzey kenarı (arka-sağ)
            drawParapetWall(
              isoX(x + sp.t0, y + 0.5 - r),
              isoY(x + sp.t0, y + 0.5 - r) - sp.lift0,
              isoX(x + sp.t1, y + 0.5 - r),
              isoY(x + sp.t1, y + 0.5 - r) - sp.lift1,
              3.8,
              true,
            );
          }
        }
      }

      // Yükseltilmiş asfalt gövdesi (-14 px)
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y);

          const st = getRoadStyle(rc);
          const rcN = linkCodeAt(x, y, 0, -1);
          const rcS = linkCodeAt(x, y, 0, 1);
          const rcW = linkCodeAt(x, y, -1, 0);
          const rcE = linkCodeAt(x, y, 1, 0);
          const n = rcN > 0;
          const s = rcS > 0;
          const we = rcW > 0;
          const ea = rcE > 0;
          const a = st.asphaltHalf;
          const toneCss = hexCss(
            adjustBrightness(st.asphaltColor, 1.04 + smoothValueNoise(x * 0.35, y * 0.35, 211) * 0.03),
          );

          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (a + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).asphaltHalf) * 0.5;
            const w1 = (a + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).asphaltHalf) * 0.5;
            drawBezierTurnRibbon(
              lTurn.p0x,
              lTurn.p0y,
              x + 0.5,
              y + 0.5,
              lTurn.p2x,
              lTurn.p2y,
              w0,
              a,
              w1,
              toneCss,
              viaductEdgeLift(lTurn.n1[0], lTurn.n1[1]),
              selfLift,
              viaductEdgeLift(lTurn.n2[0], lTurn.n2[1]),
            );
            continue;
          }

          const connCount = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
          const cxp = isoX(x + 0.5, y + 0.5);
          const cyp = isoY(x + 0.5, y + 0.5) - selfLift;
          const padBoost = connCount >= 3 ? 1.12 : 1.02;
          fillEllipse(cxp, cyp, a * TW * 0.54 * padBoost, a * TH * 0.54 * padBoost, toneCss);

          if (n) drawTaperedArm(x, y, 'n', a, (a + getRoadStyle(rcN).asphaltHalf) * 0.5, toneCss, selfLift, viaductEdgeLift(x, y - 1));
          if (s) drawTaperedArm(x, y, 's', a, (a + getRoadStyle(rcS).asphaltHalf) * 0.5, toneCss, selfLift, viaductEdgeLift(x, y + 1));
          if (we) drawTaperedArm(x, y, 'w', a, (a + getRoadStyle(rcW).asphaltHalf) * 0.5, toneCss, selfLift, viaductEdgeLift(x - 1, y));
          if (ea) drawTaperedArm(x, y, 'e', a, (a + getRoadStyle(rcE).asphaltHalf) * 0.5, toneCss, selfLift, viaductEdgeLift(x + 1, y));
        }
      }

      // Yükseltilmiş şerit çizgileri + ön (güney/doğu) ve kavisli açık gri beton korkuluklar (parapet)
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx])) continue;
          const selfLift = setViaductCell(x, y);

          const st = getRoadStyle(rc);
          const n = linkCodeAt(x, y, 0, -1) > 0;
          const s = linkCodeAt(x, y, 0, 1) > 0;
          const we = linkCodeAt(x, y, -1, 0) > 0;
          const ea = linkCodeAt(x, y, 1, 0) > 0;
          const r = st.curbHalf;

          drawCellMarkings(x, y, rc, st, n, s, we, ea, selfLift, true);

          const lTurn = getLTurnEndpoints(x, y, n, s, we, ea);
          if (lTurn) {
            const w0 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n1[0], lTurn.n1[1])).curbHalf) * 0.5;
            const w1 = (r + getRoadStyle(nbRoadCode(x, y, lTurn.n2[0], lTurn.n2[1])).curbHalf) * 0.5;
            const l0 = viaductEdgeLift(lTurn.n1[0], lTurn.n1[1]);
            const l1 = viaductEdgeLift(lTurn.n2[0], lTurn.n2[1]);
            drawCurvedParapet(lTurn.p0x, lTurn.p0y, x + 0.5, y + 0.5, lTurn.p2x, lTurn.p2y, w0, r, w1, l0, selfLift, l1, 1);
            drawCurvedParapet(lTurn.p0x, lTurn.p0y, x + 0.5, y + 0.5, lTurn.p2x, lTurn.p2y, w0, r, w1, l0, selfLift, l1, -1);
          } else if (!we && !ea && (n || s)) {
            const sp = parapetSpan(n ? viaductEdgeLift(x, y - 1) : null, s ? viaductEdgeLift(x, y + 1) : null, selfLift);
            // Doğu kenarı (ön-sağ)
            drawParapetWall(
              isoX(x + 0.5 + r, y + sp.t0),
              isoY(x + 0.5 + r, y + sp.t0) - sp.lift0,
              isoX(x + 0.5 + r, y + sp.t1),
              isoY(x + 0.5 + r, y + sp.t1) - sp.lift1,
              4.0,
              false,
            );
          } else if (!n && !s && (we || ea)) {
            const sp = parapetSpan(we ? viaductEdgeLift(x - 1, y) : null, ea ? viaductEdgeLift(x + 1, y) : null, selfLift);
            // Güney kenarı (ön-sol)
            drawParapetWall(
              isoX(x + sp.t0, y + 0.5 + r),
              isoY(x + sp.t0, y + 0.5 + r) - sp.lift0,
              isoX(x + sp.t1, y + 0.5 + r),
              isoY(x + sp.t1, y + 0.5 + r) - sp.lift1,
              4.0,
              false,
            );
          } else {
            // İzole veya T-kavşak açık kenarlarına kısa beton korkuluk
            const e = n || s || we || ea ? r : isolatedParapetHalf(r);
            if (!n) {
              drawParapetWall(
                isoX(x + 0.5 - e, y + 0.5 - e),
                isoY(x + 0.5 - e, y + 0.5 - e) - selfLift,
                isoX(x + 0.5 + e, y + 0.5 - e),
                isoY(x + 0.5 + e, y + 0.5 - e) - selfLift,
                3.6,
                true,
              );
            }
            if (!we) {
              drawParapetWall(
                isoX(x + 0.5 - e, y + 0.5 - e),
                isoY(x + 0.5 - e, y + 0.5 - e) - selfLift,
                isoX(x + 0.5 - e, y + 0.5 + e),
                isoY(x + 0.5 - e, y + 0.5 + e) - selfLift,
                3.6,
                true,
              );
            }
            if (!s) {
              drawParapetWall(
                isoX(x + 0.5 - e, y + 0.5 + e),
                isoY(x + 0.5 - e, y + 0.5 + e) - selfLift,
                isoX(x + 0.5 + e, y + 0.5 + e),
                isoY(x + 0.5 + e, y + 0.5 + e) - selfLift,
                3.8,
                false,
              );
            }
            if (!ea) {
              drawParapetWall(
                isoX(x + 0.5 + e, y + 0.5 - e),
                isoY(x + 0.5 + e, y + 0.5 - e) - selfLift,
                isoX(x + 0.5 + e, y + 0.5 + e),
                isoY(x + 0.5 + e, y + 0.5 + e) - selfLift,
                3.8,
                false,
              );
            }
          }
        }
      }

      // C4: Su üstü köprü karoları — iki yanda çelik kafes (Warren) korkuluk
      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          const rc = road[idx];
          if (rc === 0 || !roadElev || !isElevatedRoadCode(roadElev[idx]) || terrain[idx] !== TERRAIN_WATER) continue;
          const selfLift = setViaductCell(x, y);
          const r = getRoadStyle(rc).curbHalf;
          const n = linkCodeAt(x, y, 0, -1) > 0;
          const s = linkCodeAt(x, y, 0, 1) > 0;
          const we = linkCodeAt(x, y, -1, 0) > 0;
          const ea = linkCodeAt(x, y, 1, 0) > 0;
          if ((n || s) && !we && !ea) {
            const sp = parapetSpan(n ? viaductEdgeLift(x, y - 1) : null, s ? viaductEdgeLift(x, y + 1) : null, selfLift);
            drawBridgeTrussEdge(ctx, isoX, isoY, x, y, 1, -1, r, sp, false);
            drawBridgeTrussEdge(ctx, isoX, isoY, x, y, 1, 1, r, sp, true);
          } else if ((we || ea) && !n && !s) {
            const sp = parapetSpan(we ? viaductEdgeLift(x - 1, y) : null, ea ? viaductEdgeLift(x + 1, y) : null, selfLift);
            drawBridgeTrussEdge(ctx, isoX, isoY, x, y, 0, -1, r, sp, false);
            drawBridgeTrussEdge(ctx, isoX, isoY, x, y, 0, 1, r, sp, true);
          }
        }
      }

      // C5: Katlı kesişim üst geçitleri (ikinci katman) — alttaki yolla kavşak yapmadan geçen tabliye
      if (roadXArr) {
        const sides: ReadonlyArray<readonly ['n' | 's' | 'w' | 'e', number, number]> = [
          ['n', 0, -1],
          ['s', 0, 1],
          ['w', -1, 0],
          ['e', 1, 0],
        ];
        for (let y = c.y0; y < c.y1; y++) {
          const row = y * w;
          for (let x = c.x0; x < c.x1; x++) {
            const idx = row + x;
            const xc = roadXArr[idx];
            if (xc === 0) continue;
            const meta = grid.roadXMeta[idx];
            const xcode = roadXElevCode(meta);
            if (!isElevatedRoadCode(xcode)) continue;
            const axis = roadXAxis(meta);
            const lift = deckField.surfaceZ(grid, idx, 1);
            const rel = lift - terrainField.zCell(x, y);
            const st = getRoadStyle(xc);
            const r = st.curbHalf;
            const a = st.asphaltHalf;
            const shDx = 2 + rel * 0.34;
            const shDy = 2.6 + rel * 0.35;
            const toneCss = hexCss(
              adjustBrightness(st.asphaltColor, 1.04 + smoothValueNoise(x * 0.35, y * 0.35, 211) * 0.03),
            );
            const edge: Array<{ dir: 'n' | 's' | 'w' | 'e'; lift: number; linked: boolean }> = [];
            for (const [dir, dx, dy] of sides) {
              if ((dx !== 0 ? 0 : 1) !== axis) continue;
              const linked = roadLayerLinkedNeighborCode(grid, x, y, 1, dx, dy) > 0;
              edge.push({ dir, linked, lift: linked ? (lift + nbLift(x, y, x + dx, y + dy)) * 0.5 : lift });
            }
            onDeck = false;
            for (const e of edge) drawTaperedArm(x, y, e.dir, r, r, 'rgba(10, 16, 28, 0.34)', 0, 0, shDx, shDy);
            onDeck = true;
            const l0 = edge[0]?.lift ?? lift;
            const l1 = edge[1]?.lift ?? lift;
            // Tabliyenin `off` yanındaki kenarı (yolun başı ve sonu)
            const side = (off: number): [number, number, number, number] => {
              const [ax, ay, bx, by] = axis === 1 ? [x + 0.5 + off, y, x + 0.5 + off, y + 1] : [x, y + 0.5 + off, x + 1, y + 0.5 + off];
              return [isoX(ax, ay), isoY(ax, ay) - l0, isoX(bx, by), isoY(bx, by) - l1];
            };
            // Döşeme kalınlığı yalnızca öndeki yan yüzde görünür; uçlara taşırmak komşu tabliyeyi örter
            const front = side(r);
            fillPoly([front[0], front[1], front[2], front[3], front[2], front[3] + 3.6, front[0], front[1] + 3.6], '#6f7887');
            for (const e of edge) drawTaperedArm(x, y, e.dir, r, r, '#bfc7d3', lift, e.lift);
            drawParapetWall(...side(-r), 3.8, true);
            for (const e of edge) drawTaperedArm(x, y, e.dir, a, a, toneCss, lift, e.lift);
            // Şerit çizgileri ana tabliyeyle aynı; önde beton korkuluk
            const on = (dir: string): boolean => edge.some((e) => e.dir === dir && e.linked);
            drawCellMarkings(x, y, xc, st, on('n'), on('s'), on('w'), on('e'), lift, true);
            // Kol uçları komşu karoya hafifçe taşar: korkuluk taşan asfaltı da örtecek kadar uzatılır
            const ex = (front[2] - front[0]) * 0.1;
            const ey = (front[3] - front[1]) * 0.1;
            drawParapetWall(front[0] - ex, front[1] - ey, front[2] + ex, front[3] + ey, 4.0, false);
          }
        }
      }
    }

    if (c.roadTex && !resized) {
      c.roadTex.source.update();
    } else {
      if (c.roadTex) {
        c.roadTex.destroy(true);
      }
      const tex = Texture.from(canvas);
      tex.source.scaleMode = 'linear';
      tex.source.addressMode = 'clamp-to-edge';
      c.roadTex = tex;
      c.roadSprite.texture = tex;
    }
    c.roadSprite.position.set(originX, originY);
    c.hasRoad = true;
  }

  // --- 4. Seyrek Gerçekçi Elektrik Direkleri & Katenaryo Havai Teller (Bina Çakışması YOK!) ---

  private computePowerPylonSig(): string {
    const grid = this.game.state.grid;
    const { w, powered } = grid;
    const powerLine = (grid as unknown as { powerLine?: Uint8Array }).powerLine;
    const plHash = powerLine ? fastUint8ArrayHash(powerLine) : 0;
    const isPowerOverlay = this.overlay === 'power';
    const pipeView = this.isPipeViewActive();
    const hasPylonTex = hasLoadedTexture('power_pylon') ? 1 : 0;

    let bHash = 2166136261;
    const buildings = this.game.state.buildings;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.defId === 'power_pylon') {
        bHash = Math.imul(bHash ^ ((b.x << 12) | b.y), 16777619);
      } else {
        const def = BUILDING_CATALOG[b.defId];
        if (def && def.powerProdMW > 0) {
          bHash = Math.imul(bHash ^ ((b.id << 10) | (b.x << 5) | b.y), 16777619);
        }
      }
    }

    let powHash = 0;
    if (isPowerOverlay) {
      let ph = 2166136261;
      for (let i = 0; i < this.pylonTowerCells.length; i++) {
        const idx = this.pylonTowerCells[i];
        ph = Math.imul(ph ^ ((idx << 1) | powered[idx]), 16777619);
      }
      powHash = ph >>> 0;
    }

    // Direk yerleşimi bina/yol çakışmasına duyarlı olduğundan yol+bina sayısı da imzaya girer
    const zoneHash = plHash !== 0 ? fastUint8ArrayHash(grid.zone) : 0;
    return `${plHash}|${zoneHash}|${bHash >>> 0}|${powHash}|${isPowerOverlay ? 1 : 0}|${pipeView ? 1 : 0}|${hasPylonTex}|${this.effectiveBuildingTint}|${w}|${buildings.length}`;
  }

  private syncPowerPylons(vis: GridRect): boolean {
    const sig = this.computePowerPylonSig();
    if (sig === this.lastPylonSig) {
      if (this.pylonSprites.size > 0) {
        this.cullPowerPylons(vis);
      }
      return false;
    }
    this.lastPylonSig = sig;

    const grid = this.game.state.grid;
    const { w, h, occ, road } = grid;
    const powerLine = (grid as unknown as { powerLine?: Uint8Array }).powerLine;
    const buildings = this.game.state.buildings;

    // Açıkça yerleştirilmiş power_pylon binalarını belirle (çift çizimi önle)
    const explicitPylonCells = new Set<number>();
    const nonPylonBuildingIds = new Set<number>();
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.defId === 'power_pylon') {
        explicitPylonCells.add(b.y * w + b.x);
      } else {
        nonPylonBuildingIds.add(b.id);
      }
    }

    const canPlaceVisualPylon = (idx: number): boolean => {
      if (road[idx] > 0) return false;
      // Direkler suya, imarlı parsellere ve bina üstüne dikilmez (tel açıklığı üstlerinden geçer)
      if (grid.terrain[idx] === TERRAIN_WATER) return false;
      if (grid.zone[idx] > 0) return false;
      const bid = occ[idx];
      if (bid >= 0 && nonPylonBuildingIds.has(bid)) return false;
      return true;
    };

    const hasLineAt = (gx: number, gy: number): boolean => {
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
      const idx = gy * w + gx;
      return Boolean((powerLine && powerLine[idx] === 1) || explicitPylonCells.has(idx));
    };

    const towerSet = new Set<number>();
    const spriteTowerSet = new Set<number>();

    // 1) Açık power_pylon binaları (eğer başka bina/yol üstünde değilse) tel düğümüdür
    for (const idx of explicitPylonCells) {
      if (canPlaceVisualPylon(idx)) {
        towerSet.add(idx);
      }
    }

    // 2) grid.powerLine karolarında seyrek direk seçimi (uç/köşe/kavşak veya her 3 karoda 1)
    if (powerLine) {
      const candidateLines: number[] = [];
      for (let i = 0; i < powerLine.length; i++) {
        if (powerLine[i] === 1) candidateLines.push(i);
      }

      for (let i = 0; i < candidateLines.length; i++) {
        const idx = candidateLines[i];
        if (towerSet.has(idx) || !canPlaceVisualPylon(idx)) continue;
        const x = idx % w;
        const y = (idx - x) / w;
        const n = hasLineAt(x, y - 1);
        const s = hasLineAt(x, y + 1);
        const we = hasLineAt(x - 1, y);
        const ea = hasLineAt(x + 1, y);
        const deg = (n ? 1 : 0) + (s ? 1 : 0) + (we ? 1 : 0) + (ea ? 1 : 0);
        const isStraight = (n && s && !we && !ea) || (we && ea && !n && !s);

        // Yakında (≤2 karo) zaten yerleştirilmiş direk varsa ara düz karoyu atla
        let tooClose = false;
        if (isStraight) {
          for (let dy = -2; dy <= 2 && !tooClose; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const nx = x + dx;
              if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
              if (Math.abs(dx) + Math.abs(dy) <= 2 && towerSet.has(ny * w + nx)) {
                tooClose = true;
                break;
              }
            }
          }
        }

        if (!isStraight || deg <= 1 || deg >= 3 || (!tooClose && (x + y) % 3 === 0)) {
          towerSet.add(idx);
          spriteTowerSet.add(idx);
        }
      }

      // Çok uzun düz hatlarda boşluk kalmasın diye ikinci geçiş (en fazla 3 karo aralık)
      for (let i = 0; i < candidateLines.length; i++) {
        const idx = candidateLines[i];
        if (towerSet.has(idx) || !canPlaceVisualPylon(idx)) continue;
        const x = idx % w;
        const y = (idx - x) / w;
        let hasNearTower = false;
        for (let dy = -3; dy <= 3 && !hasNearTower; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -3; dx <= 3; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w) continue;
            if (Math.abs(dx) + Math.abs(dy) <= 3 && towerSet.has(ny * w + nx)) {
              hasNearTower = true;
              break;
            }
          }
        }
        if (!hasNearTower) {
          towerSet.add(idx);
          spriteTowerSet.add(idx);
        }
      }
    }

    this.pylonTowerCells = Array.from(towerSet);

    // Kaldırılan veya bina altına düşen direk sprite'larını temizle
    let structureChanged = false;
    for (const [idx, sp] of this.pylonSprites) {
      if (!spriteTowerSet.has(idx)) {
        sp.destroy();
        this.pylonSprites.delete(idx);
        structureChanged = true;
      }
    }

    const hasPylonTex = hasLoadedTexture('power_pylon');
    const pylonTex = hasPylonTex ? getModernTex('power_pylon') : Texture.EMPTY;
    const pipeView = this.isPipeViewActive();
    const margin = 4;

    for (const idx of spriteTowerSet) {
      let sp = this.pylonSprites.get(idx);
      if (!sp) {
        sp = new Sprite(pylonTex);
        sp.anchor.set(0.5, 0.96);
        this.objectsLayer.addChild(sp);
        this.pylonSprites.set(idx, sp);
        structureChanged = true;
      }
      if (hasPylonTex && sp.texture !== pylonTex) {
        sp.texture = pylonTex;
      }
      const x = idx % w;
      const y = (idx - x) / w;
      const inView =
        x >= vis.minX - margin &&
        x <= vis.maxX + margin &&
        y >= vis.minY - margin &&
        y <= vis.maxY + margin;

      // Direk kendi karosunun arazi yüksekliğinde durur
      sp.position.set(isoX(x + 0.5, y + 0.5), flatIsoY(x + 1, y + 1) - terrainLiftPx(grid, x, y));
      if (inView && hasPylonTex && pylonTex.width > 2) {
        // Gerçekçi direk ölçeği (binalardan dev olmasın!)
        const sc = (TW * 0.54) / pylonTex.width;
        sp.scale.set(sc);
        sp.visible = true;
      } else {
        sp.visible = false;
      }
      const targetZ = x + 1 + (y + 1) - 0.1;
      if (sp.zIndex !== targetZ) {
        sp.zIndex = targetZ;
        structureChanged = true;
      }
      sp.alpha = pipeView ? 0.28 : 1;
      sp.tint = this.effectiveBuildingTint;
    }

    if (structureChanged) {
      this.buildingsSortDirty = true;
      this.flushObjectsLayerSort();
    }
    return true;
  }

  private cullPowerPylons(vis: GridRect): void {
    const { w } = this.game.state.grid;
    const hasPylonTex = hasLoadedTexture('power_pylon');
    const margin = 4;
    for (const [idx, sp] of this.pylonSprites) {
      if (!hasPylonTex || sp.texture.width <= 2) {
        sp.visible = false;
        continue;
      }
      const x = idx % w;
      const y = (idx - x) / w;
      sp.visible =
        x >= vis.minX - margin &&
        x <= vis.maxX + margin &&
        y >= vis.minY - margin &&
        y <= vis.maxY + margin;
    }
  }

  private flushObjectsLayerSort(): void {
    if (!this.buildingsSortDirty) return;
    this.buildingsSortDirty = false;
    this.objectsLayer.sortDirty = true;
    this.objectsLayer.sortChildren();
    this.objectsLayer.sortableChildren = false;
  }

  /**
   * Yüksek bir tabliyenin altından geçen tel: tabliyenin örttüğü kısım çizilmez (tel katmanı yolun üstündedir).
   * Açıklıkta tabliye yoksa false döner ve tel tek eğriyle çizilir.
   */
  private drawWireAroundDecks(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    sag: number,
    stroke: { width: number; color: number; alpha: number },
  ): boolean {
    const grid = this.game.state.grid;
    // Direk uçları düz izometrik tabana göre: tel yüksekliği iki uçta zemin + direk boyu
    const steps = 32;
    const hidden: boolean[] = [];
    let any = false;
    const a = terrainField.pick(x0, y0 + 22);
    const b = terrainField.pick(x1, y1 + 22);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const gx = a.x + (b.x - a.x) * t;
      const gy = a.y + (b.y - a.y) * t;
      const sy = y0 + (y1 - y0) * t + sag * 2 * t * (1 - t);
      const hide = wireUnderDeck(grid, gx, gy, flatIsoY(gx, gy) - sy);
      hidden.push(hide);
      any = any || hide;
    }
    if (!any) return false;
    const g = this.wireLayer;
    for (const off of [-5, 5]) {
      let pen = false;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (hidden[i]) {
          pen = false;
          continue;
        }
        const px = x0 + (x1 - x0) * t + off;
        const py = y0 + (y1 - y0) * t + sag * 2 * t * (1 - t);
        if (pen) g.lineTo(px, py);
        else g.moveTo(px, py);
        pen = true;
      }
    }
    g.stroke(stroke);
    return true;
  }

  private rebuildPowerWires(): void {
    const g = this.wireLayer;
    g.clear();
    if (this.pylonTowerCells.length === 0) return;

    const grid = this.game.state.grid;
    const { w, h, powered } = grid;
    const powerLine = (grid as unknown as { powerLine?: Uint8Array }).powerLine;
    const isPowerOverlay = this.overlay === 'power';
    const wireAlpha = this.isPipeViewActive() ? 0.22 : 0.78;
    const wireHeight = 22;

    const towerSet = new Set<number>(this.pylonTowerCells);
    const drawnEdges = new Set<string>();

    const drawCatenary = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      energized: boolean,
    ) => {
      const dist = Math.hypot(x1 - x0, y1 - y0);
      // Uzun (su üstü) açıklıklarda tel daha fazla sarkar
      const sag = clamp(dist * 0.085, 4, 30);
      const mx = (x0 + x1) * 0.5;
      const my = (y0 + y1) * 0.5 + sag;
      const col = isPowerOverlay ? (energized ? 0xffe066 : 0xe85468) : 0x1b222e;
      const width = isPowerOverlay ? 1.75 : 1.1;
      if (this.drawWireAroundDecks(x0, y0, x1, y1, sag, { width, color: col, alpha: wireAlpha })) return;

      g.moveTo(x0 - 5, y0).quadraticCurveTo(mx - 5, my, x1 - 5, y1);
      g.moveTo(x0 + 5, y0).quadraticCurveTo(mx + 5, my, x1 + 5, y1);
      g.stroke({ width, color: col, alpha: wireAlpha });
    };

    const hasPylonTex = hasLoadedTexture('power_pylon');

    // Her direkten bağlı hat boyunca en yakın komşu direklere sarkık katenaryo teller çek
    for (let i = 0; i < this.pylonTowerCells.length; i++) {
      const idx = this.pylonTowerCells[i];
      const x = idx % w;
      const y = (idx - x) / w;
      const sx = isoX(x + 0.5, y + 0.5);
      const sy = flatIsoY(x + 0.5, y + 0.5) - wireHeight - terrainLiftPx(grid, x, y);
      const energized = powered[idx] === 1;

      if (!hasPylonTex) {
        const baseY = isoY(x + 0.5, y + 0.5);
        g.moveTo(sx - 4.5, baseY).lineTo(sx, sy).lineTo(sx + 4.5, baseY);
        g.moveTo(sx - 7, sy + 4).lineTo(sx + 7, sy + 4);
        g.stroke({ width: 1.4, color: 0x7b8594, alpha: wireAlpha });
      }

      // Hat boyunca en yakın direklere bağla; su / imar üstünde direksiz uzun açıklıklar serbest
      let connected = 0;
      const maxSearch = 12;
      const dirs: ReadonlyArray<[number, number]> = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ];

      // Önce eksen boyunca powerLine zincirini izle
      if (powerLine) {
        for (let d = 0; d < dirs.length; d++) {
          const [dx, dy] = dirs[d];
          for (let step = 1; step <= maxSearch; step++) {
            const nx = x + dx * step;
            const ny = y + dy * step;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) break;
            const nIdx = ny * w + nx;
            if (towerSet.has(nIdx)) {
              const a = Math.min(idx, nIdx);
              const b = Math.max(idx, nIdx);
              const key = `${a}:${b}`;
              if (!drawnEdges.has(key)) {
                drawnEdges.add(key);
                drawCatenary(
                  sx,
                  sy,
                  isoX(nx + 0.5, ny + 0.5),
                  flatIsoY(nx + 0.5, ny + 0.5) - wireHeight - terrainLiftPx(grid, nx, ny),
                  energized || powered[nIdx] === 1,
                );
              }
              connected++;
              break;
            }
            if (powerLine[nIdx] !== 1) break;
          }
        }
      }

      // Eğer eksenel doğrudan bağlantı azsa (uç/köşe/çapraz hat) yakındaki en yakın bağlanmamış direğe bağla
      if (connected <= 1) {
        let bestIdx = -1;
        let bestDist = 99;
        const maxDiag = connected === 0 ? 4.6 : 3.6;
        for (let dy = -4; dy <= 4; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -4; dx <= 4; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
            const nIdx = ny * w + nx;
            if (!towerSet.has(nIdx)) continue;
            const a = Math.min(idx, nIdx);
            const b = Math.max(idx, nIdx);
            if (drawnEdges.has(`${a}:${b}`)) continue;
            const d = Math.hypot(dx, dy);
            if (d <= maxDiag && d < bestDist) {
              bestDist = d;
              bestIdx = nIdx;
            }
          }
        }
        if (bestIdx >= 0) {
          const a = Math.min(idx, bestIdx);
          const b = Math.max(idx, bestIdx);
          const key = `${a}:${b}`;
          if (!drawnEdges.has(key)) {
            drawnEdges.add(key);
            const nx = bestIdx % w;
            const ny = (bestIdx - nx) / w;
            drawCatenary(
              sx,
              sy,
              isoX(nx + 0.5, ny + 0.5),
              flatIsoY(nx + 0.5, ny + 0.5) - wireHeight - terrainLiftPx(grid, nx, ny),
              energized || powered[bestIdx] === 1,
            );
          }
        }
      }
    }

    // Yakın elektrik santrallerini en yakın direğe bağla
    const buildings = this.game.state.buildings;
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      const def = BUILDING_CATALOG[b.defId];
      if (!def || def.powerProdMW <= 0) continue;
      const bx = b.x + b.w * 0.5;
      const by = b.y + b.h * 0.5;
      let nearestIdx = -1;
      let nearestD = 30;
      for (let ti = 0; ti < this.pylonTowerCells.length; ti++) {
        const idx = this.pylonTowerCells[ti];
        const px = idx % w;
        const py = (idx - px) / w;
        const d = (px + 0.5 - bx) * (px + 0.5 - bx) + (py + 0.5 - by) * (py + 0.5 - by);
        if (d < nearestD) {
          nearestD = d;
          nearestIdx = idx;
        }
      }
      if (nearestIdx >= 0) {
        const px = nearestIdx % w;
        const py = (nearestIdx - px) / w;
        drawCatenary(
          isoX(bx, by),
          isoY(bx, by) - 20,
          isoX(px + 0.5, py + 0.5),
          isoY(px + 0.5, py + 0.5) - wireHeight,
          true,
        );
      }
    }
  }

  // --- Mahalle Sınırları & Etiketleri (Aşama D — Çalışma Zamanı Güvenli) ---

  private rebuildDistricts(): void {
    const ext = this.game.state as unknown as RuntimeStateExt;
    const districts = ext.districts;
    let sig = '0';
    if (districts && districts.length > 0) {
      const dHash = fastUint8ArrayHash(this.game.state.grid.district);
      const parts: string[] = [String(dHash)];
      for (let i = 0; i < districts.length; i++) {
        const d = districts[i];
        parts.push(
          `${d.id}:${d.name}:${d.color ?? ''}:${d.policies?.length ?? 0}:${d.specialization ?? ''}:${d.centerX ?? ''},${d.centerY ?? ''}`,
        );
      }
      sig = parts.join('|');
    }
    if (sig === this.lastDistrictSig) return;
    this.lastDistrictSig = sig;

    const g = this.districtLayer;
    g.clear();
    this.clearDistrictLabels();

    if (!districts || districts.length === 0) return;

    const { w, h, district } = this.game.state.grid;
    const distById = new Map<number, RuntimeDistrict>();
    const sumX = new Map<number, number>();
    const sumY = new Map<number, number>();
    const counts = new Map<number, number>();

    for (let i = 0; i < districts.length; i++) {
      distById.set(districts[i].id, districts[i]);
    }

    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const did = district[row + x];
        if (did === 0) continue;
        const dInfo = distById.get(did);
        if (!dInfo) continue;

        const col = parseColorNumber(dInfo.color, ACCENT_SAGE);
        drawDiamond(g, x, y, 0.01).fill({ color: col, alpha: 0.11 });

        sumX.set(did, (sumX.get(did) ?? 0) + x + 0.5);
        sumY.set(did, (sumY.get(did) ?? 0) + y + 0.5);
        counts.set(did, (counts.get(did) ?? 0) + 1);

        // Yalnızca dış mahalle sınır kenarlarına net kontur çizgisi
        let hasEdge = false;
        if (y === 0 || district[(y - 1) * w + x] !== did) {
          g.moveTo(isoX(x, y), isoY(x, y)).lineTo(isoX(x + 1, y), isoY(x + 1, y));
          hasEdge = true;
        }
        if (y + 1 >= h || district[(y + 1) * w + x] !== did) {
          g.moveTo(isoX(x, y + 1), isoY(x, y + 1)).lineTo(isoX(x + 1, y + 1), isoY(x + 1, y + 1));
          hasEdge = true;
        }
        if (x === 0 || district[row + x - 1] !== did) {
          g.moveTo(isoX(x, y), isoY(x, y)).lineTo(isoX(x, y + 1), isoY(x, y + 1));
          hasEdge = true;
        }
        if (x + 1 >= w || district[row + x + 1] !== did) {
          g.moveTo(isoX(x + 1, y), isoY(x + 1, y)).lineTo(isoX(x + 1, y + 1), isoY(x + 1, y + 1));
          hasEdge = true;
        }
        if (hasEdge) {
          g.stroke({ width: 2.2, color: col, alpha: 0.78, cap: 'round' });
        }
      }
    }

    // Mahalle merkez etiketleri
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      const cnt = counts.get(d.id) ?? 0;
      if (cnt === 0 && d.centerX === undefined) continue;
      const cxGrid = d.centerX !== undefined ? d.centerX : (sumX.get(d.id) ?? 0) / Math.max(1, cnt);
      const cyGrid = d.centerY !== undefined ? d.centerY : (sumY.get(d.id) ?? 0) / Math.max(1, cnt);
      const px = isoX(cxGrid, cyGrid);
      const py = isoY(cxGrid, cyGrid);
      const col = parseColorNumber(d.color, ACCENT_SAGE);
      const policySuffix = d.policies && d.policies.length > 0 ? ` · ${d.policies.length}P` : '';

      const lbl = new Text({
        text: `${d.name}${policySuffix}`,
        style: {
          fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
          fontSize: 13,
          fontWeight: '700',
          fill: 0xf8fafc,
        },
      });
      lbl.anchor.set(0.5);
      lbl.position.set(px, py);
      this.districtLabelLayer.addChild(lbl);
      this.districtLabels.push(lbl);

      // Mahalle merkez etiketleri (arkaplan hap + metin binaların üstünde)
      const pw = lbl.width + 18;
      const ph = lbl.height + 8;
      this.districtLabelBg
        .roundRect(px - pw * 0.5, py - ph * 0.5, pw, ph, 7)
        .fill({ color: 0x131824, alpha: 0.84 })
        .stroke({ width: 1.5, color: col, alpha: 0.92 });
    }
  }

  // --- Toplu Taşıma Hatları, Duraklar & Hareketli Otobüs/Tramvay (Aşama C — Çalışma Zamanı Güvenli) ---

  private rebuildTransitLines(): void {
    const underground = this.isPipeViewActive();
    const showRoutes = this.overlay === 'transit';
    if (this.lastTransitSig === '') {
      // Görünüm sıfırlandı (harita/oyun değişti, yeraltı modu vb.) — modül önbelleğini temizle
      this.transitView.resetCache();
      this.lastTransitSig = 'built';
    }
    this.transitLayer.clear();
    const roadRoutes = this.syncTransitRoads();
    const linesChanged = this.transitView.rebuild(this.game.state, { showRoutes, underground }, this.trafficWorld);
    // Kavşak düzeni değişince bir hat genel trafiğe girebilir ya da giremez hale gelebilir
    const fitSig = [...roadRoutes.keys()].join(',');
    const fitChanged = fitSig !== this.transitFitSig;
    this.transitFitSig = fitSig;
    if (!linesChanged && !fitChanged && this.transitVehicles.length > 0) return;
    // Hattı değişmeyen araçlar yerinde kalır
    const oldMovers = new Map<number, TransitRoadMover[]>();
    for (const tv of this.transitVehicles) {
      if (!tv.road) continue;
      const list = oldMovers.get(tv.lineId);
      if (list) list.push(tv.road);
      else oldMovers.set(tv.lineId, [tv.road]);
    }
    const movers: TransitRoadMover[] = [];
    this.clearTransitVehicles();

    const ext = this.game.state as unknown as RuntimeStateExt;
    const lines = ext.transitLines;
    if (!lines || lines.length === 0) return;
    const state = this.game.state;
    const rings = roundaboutCells(state);
    for (let li = 0; li < lines.length; li++) {
      const line = state.transitLines[li];
      if (!line || !line.stops || line.stops.length < 2 || line.broken) continue;
      const spec = TRANSIT_SPEED[line.kind];
      const geom = buildRouteGeom(line, state.grid, spec.lane, rings);
      if (!geom) continue;
      const vehCount = clamp(line.vehicleCount || 1, 1, 16);
      const lineName = line.name?.trim() || '';
      const color = parseLineColor(line.color, line.kind);
      const route = roadRoutes.get(line.id);
      const needsSprite = line.kind === 'bus' || line.kind === 'tram' || line.kind === 'train';
      for (let vi = 0; vi < vehCount; vi++) {
        const sp = new Sprite(Texture.EMPTY);
        sp.anchor.set(0.5, 0.82);
        sp.visible = false;
        if (needsSprite) this.vehiclesLayer.addChild(sp);
        const cars: Sprite[] = [];
        if (line.kind === 'train') {
          for (let c = 0; c < 2; c++) {
            const cs = new Sprite(Texture.EMPTY);
            cs.anchor.set(0.5, 0.82);
            cs.visible = false;
            this.vehiclesLayer.addChild(cs);
            cars.push(cs);
          }
        }
        const kept = route ? oldMovers.get(line.id)?.shift() : undefined;
        // Çok şeritli yolda alt şerit id'nin tekliğinden gelir: hat araçları hep dış (durak) şeridinde
        if (!kept && route && !(this.nextVehicleId & 1)) this.nextVehicleId++;
        const id = kept ? kept.id : this.nextVehicleId++;
        const vKind: VehicleKind = line.kind === 'bus' ? 'bus' : 'tram';
        const meta = buildVehicleMeta(id, vKind, transitAgentLineLabel(lineName, line.id, line.kind));
        const agent: TransitVehicleAgent = {
          id,
          lineId: line.id,
          lineName,
          kind: line.kind,
          stops: line.stops,
          segIdx: 0,
          geom,
          road: null,
          dist: 0,
          dwell: 0,
          nextStop: 1,
          color,
          cars,
          t: 0,
          speed: spec.tps,
          speedKmh: spec.kmh,
          curGx: line.stops[0].x + 0.5,
          curGy: line.stops[0].y + 0.5,
          screenX: 0,
          screenY: 0,
          visible: false,
          sprite: sp,
          texKey: '',
          dir: 'se',
          citizenName: meta.citizenName,
          roleLabel: meta.roleLabel,
          originLabel: '',
          destLabel: '',
          laneGx: 0,
          laneGy: 0,
        };
        initMover(agent, vi / vehCount);
        if (route && (line.kind === 'bus' || line.kind === 'tram')) {
          if (kept) TransitTraffic.rebind(kept, route);
          agent.road =
            kept ??
            createTransitMover({
              id,
              lineId: line.id,
              kind: line.kind,
              cruise: spec.tps,
              dwellTime: spec.dwell,
              route,
              home: vi / vehCount,
            });
          movers.push(agent.road);
          agent.segIdx = agent.road.lastStop;
          agent.nextStop = agent.road.nextStop;
        }
        agent.originLabel = transitStopLabel(agent, agent.segIdx);
        agent.destLabel = transitStopLabel(agent, agent.nextStop);
        this.transitVehicles.push(agent);
      }
    }
    this.transitTraffic.setMovers(movers);
  }

  /** Otobüs/tramvay güzergâhlarını okur ve yol ortasındaki dönüş karolarını trafik kurallarına bildirir. */
  private syncTransitRoads(): Map<number, TransitRoadRoute> {
    const routes = new Map<number, TransitRoadRoute>();
    const { grid, transitLines } = this.game.state;
    for (const line of transitLines ?? []) {
      const route = line.broken ? null : transitRoadRoute(line);
      if (route) routes.set(line.id, route);
    }
    this.rebuildRoadCellCache();
    this.trafficWorld.width = grid.w;
    this.transitTurns = transitTurnCells(routes.values(), grid.w);
    this.junctionMaskHash = -1;
    this.refreshJunctionMask();
    // Duracak yeri olmayan döngü (yan yana çizilmiş çift yol) trafiğe giremez, kendi güzergâhında gider
    for (const line of transitLines ?? []) {
      const route = routes.get(line.id);
      if (route && !transitFitsTraffic(this.trafficWorld, route, line.kind === 'tram' ? 'tram' : 'bus')) routes.delete(line.id);
    }
    return routes;
  }

  /** Hat çizimi sırasında güzergâh taslağını gösterir (null = gizle). */
  setTransitDraft(draft: TransitDraft | null): void {
    this.transitView.setDraft(draft);
  }

  /** Grid hücresinin ekran (client) koordinatı — test/otomasyon için. */
  gridToClient(gx: number, gy: number): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    const sc = this.world.scale.x;
    return {
      x: rect.left + this.world.x + isoX(gx + 0.5, gy + 0.5) * sc,
      y: rect.top + this.world.y + isoY(gx + 0.5, gy + 0.5) * sc,
    };
  }

  getViewCorners(): Array<{ gx: number; gy: number }> {
    const b = this.camera.getVisibleWorldBounds();
    // Zemin yüksekliği ekranın ortasındaki karodan alınır (dört köşe için tek kot)
    const mid = terrainField.pick((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2);
    const z = terrainField.zAt(mid.x, mid.y);
    const toGrid = (wx: number, wy: number): { gx: number; gy: number } => {
      const u = wx / HALF_W;
      const v = (wy + z) / HALF_H;
      return { gx: (v + u) / 2, gy: (v - u) / 2 };
    };
    return [toGrid(b.minX, b.minY), toGrid(b.maxX, b.minY), toGrid(b.maxX, b.maxY), toGrid(b.minX, b.maxY)];
  }

  overlayColorAt(idx: number, overlay: ModernOverlay): { color: number; alpha: number } | null {
    return this.sampleOverlayCell(this.game.state.grid, idx, overlay);
  }

  private readonly transitSample: RouteSample = { gx: 0, gy: 0, dx: 0, dy: 0, lo: 0, hi: 0, t: 0, lift: 0 };

  /**
   * Toplu taşıma aracının güzergâh örneğindeki ekran yüksekliği: otobüs/tramvay yol katmanını
   * (üst geçit / alttaki yol, viyadük tabliyesi, tünel) genel trafikle aynı yardımcıyla izler.
   */
  private transitLiftAt(tv: TransitVehicleAgent, smp: RouteSample): { liftPx: number; inTunnel: boolean } {
    const grid = this.game.state.grid;
    const geom = tv.geom!;
    const terrain = terrainField.zAt(smp.gx, smp.gy);
    if (tv.kind !== 'bus' && tv.kind !== 'tram') return { liftPx: terrain, inTunnel: false };
    const a = tv.road ? tv.road.from : geom.cells[smp.lo];
    const b = tv.road ? tv.road.to : geom.cells[smp.hi];
    if (a < 0 || b < 0) return { liftPx: terrain, inTunnel: false };
    vehicleRoadLift(grid, a, b, smp.t, this.vehicleLiftScratch, smp.gx, smp.gy);
    return { liftPx: this.vehicleLiftScratch.liftPx + terrain, inTunnel: this.vehicleLiftScratch.inTunnel };
  }

  private updateTransitVehicles(dt: number, visBounds: ModernWorldBounds): void {
    this.transitView.beginFrame();
    if (this.transitVehicles.length === 0) return;
    const pipeView = this.isPipeViewActive();
    const showRoutes = this.overlay === 'transit';
    const simPaused = this.game.state.paused || this.game.state.speed === 0;
    const speedMult = simPaused
      ? 0
      : this.game.state.speed === 3
        ? 1.75
        : this.game.state.speed === 2
          ? 1.35
          : 1.0;
    const smp = this.transitSample;

    for (let i = 0; i < this.transitVehicles.length; i++) {
      const tv = this.transitVehicles[i];
      const geom = tv.geom;
      if (!geom) continue;
      const prevSeg = tv.segIdx;
      const road = tv.road;
      if (road) {
        // Konumu genel trafikle birlikte planlandı (updateVehicles)
        tv.segIdx = road.lastStop;
        tv.nextStop = road.nextStop;
        tv.dwell = road.dwell;
        const spec = TRANSIT_SPEED[tv.kind];
        tv.speedKmh = simPaused ? 0 : Math.round((road.vel / spec.tps) * spec.kmh);
        if (!road.placed) {
          tv.visible = false;
          tv.sprite.visible = false;
          continue;
        }
      } else advanceMover(tv, dt, speedMult);
      if (tv.segIdx !== prevSeg) {
        tv.originLabel = transitStopLabel(tv, tv.segIdx);
        tv.destLabel = transitStopLabel(tv, tv.nextStop);
      }

      if (road) {
        smp.gx = road.pose.x;
        smp.gy = road.pose.y;
        smp.dx = road.pose.hx;
        smp.dy = road.pose.hy;
        smp.t = road.t;
      } else sampleRoute(geom, tv.dist, smp);
      const fx = smp.gx;
      const fy = smp.gy;
      const { liftPx, inTunnel } = this.transitLiftAt(tv, smp);
      const sx = isoX(fx, fy);
      const sy = flatIsoY(fx, fy) - liftPx; // liftPx = zemin (terrainLiftPx) + yol kotu
      tv.curGx = fx;
      tv.curGy = fy;
      tv.screenX = sx;
      tv.screenY = sy;
      tv.t = road ? road.t : geom.total > 0 ? tv.dist / geom.total : 0;

      const inView = sx >= visBounds.minX && sx <= visBounds.maxX && sy >= visBounds.minY && sy <= visBounds.maxY;

      // Metro: yalnızca bilgi / yeraltı görünümünde, yerin altında
      if (tv.kind === 'metro') {
        tv.visible = false;
        if ((showRoutes || pipeView) && inView) this.transitView.drawMetroTrain(geom, tv.dist, tv.color);
        continue;
      }
      // Vapur: su üzerinde prosedürel tekne
      if (tv.kind === 'ferry') {
        tv.visible = !pipeView && inView;
        if (tv.visible) {
          this.transitView.drawFerry(sx, sy, smp.dx, smp.dy, tv.color);
          if (showRoutes) this.transitView.drawVehicleMarker(sx, sy - 6, tv.color);
        }
        continue;
      }

      const onScreen = !pipeView && !inTunnel && inView;
      tv.visible = onScreen;
      if (!onScreen) {
        if (tv.sprite.visible) tv.sprite.visible = false;
        for (let k = 0; k < tv.cars.length; k++) tv.cars[k].visible = false;
        continue;
      }

      const dir = this.deltaToDir(smp.dx, smp.dy);
      tv.dir = dir;
      this.placeTransitSprite(tv, tv.sprite, dir, sx, sy, i);
      // Tren vagonları: güzergâh üzerinde arkadan gelir
      for (let k = 0; k < tv.cars.length; k++) {
        sampleRoute(geom, tv.dist - (k + 1) * 0.92, smp);
        const cx = isoX(smp.gx, smp.gy);
        const cy = flatIsoY(smp.gx, smp.gy) - this.transitLiftAt(tv, smp).liftPx;
        this.placeTransitSprite(tv, tv.cars[k], this.deltaToDir(smp.dx, smp.dy), cx, cy, i);
      }
      if (showRoutes) this.transitView.drawVehicleMarker(sx, sy - 10, tv.color);
    }
  }

  private placeTransitSprite(tv: TransitVehicleAgent, sp: Sprite, dir: VehicleDir, sx: number, sy: number, salt: number): void {
    const vKind: VehicleKind = tv.kind === 'tram' ? 'tram' : 'bus';
    const resolved =
      tv.kind === 'train'
        ? { key: hasLoadedTexture('veh_train') ? 'veh_train' : 'veh_tram', flipX: dir === 'sw' || dir === 'ne' }
        : this.resolveVehicleSprite(vKind, dir, tv.lineId + salt);
    const curKey = sp === tv.sprite ? tv.texKey : (sp as Sprite & { __texKey?: string }).__texKey ?? '';
    if (curKey !== resolved.key && hasLoadedTexture(resolved.key)) {
      sp.texture = getModernTex(resolved.key);
      if (sp === tv.sprite) tv.texKey = resolved.key;
      else (sp as Sprite & { __texKey?: string }).__texKey = resolved.key;
    }
    if (sp.texture.width > 2) {
      const desiredW = (tv.kind === 'train' ? 34 : tv.kind === 'tram' ? 34 : 30) * VEHICLE_SCALE;
      const sc = desiredW / sp.texture.width;
      sp.scale.set(resolved.flipX ? -sc : sc, sc);
      sp.position.set(sx, sy + 1.6);
      sp.zIndex = sy;
      sp.tint = this.effectiveBuildingTint;
      sp.visible = true;
    } else {
      sp.visible = false;
    }
  }

  private updateUndergroundVisuals(): void {
    const active = this.isPipeViewActive();
    this.undergroundVeilLayer.visible = active;
    if (!active || !this.dirtyUndergroundVeil) return;
    this.dirtyUndergroundVeil = false;

    const g = this.undergroundVeilLayer;
    g.clear();
    const { w, h } = this.game.state.grid;
    drawFootprintDiamond(g, 0, 0, w, h, 0).fill({ color: 0x101c2d, alpha: 0.54 });
  }

  private buildPipeChunk(c: ChunkSlot): void {
    const g = c.pipeG;
    g.clear();
    const grid = this.game.state.grid;
    const { w, h, pipe, watered, sewaged, occ, road } = grid;
    const roadElev = getGridRoadElev(grid);
    let drewAny = false;

    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        const idx = row + x;
        const wat = watered[idx] === 1;
        const sew = sewaged[idx] === 1;
        if (wat || sew) {
          const bandCol = wat && sew ? 0x26b6d9 : wat ? 0x38bdf8 : 0xd49042;
          drawDiamond(g, x, y, 0.02).fill({ color: bandCol, alpha: 0.17 });
          drewAny = true;
        } else if (occ[idx] >= 0 && this.overlay === 'water') {
          drawDiamond(g, x, y, 0.04).fill({ color: ACCENT_CRIMSON, alpha: 0.28 });
          drewAny = true;
        }
      }
    }

    // Yeraltı Modunda (undergroundMode veya overlay === 'water') tünel yollarını parlak kehribar-gri olarak netçe çiz!
    if (roadElev) {
      const isRoadAt = (gx: number, gy: number): boolean => {
        if (gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
        return road[gy * w + gx] > 0;
      };
      const isTunnelAt = (gx: number, gy: number): boolean => {
        if (gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
        const idx = gy * w + gx;
        return road[idx] > 0 && roadElev[idx] === 2;
      };

      for (let y = c.y0; y < c.y1; y++) {
        const row = y * w;
        for (let x = c.x0; x < c.x1; x++) {
          const idx = row + x;
          if (road[idx] === 0 || roadElev[idx] !== 2) continue;
          drewAny = true;

          const cx = isoX(x + 0.5, y + 0.5);
          const cy = isoY(x + 0.5, y + 0.5);

          // Geniş kehribar-gri yeraltı tünel tabanı
          drawDiamond(g, x, y, 0.14)
            .fill({ color: 0x47505e, alpha: 0.88 })
            .stroke({ width: 1.8, color: ACCENT_AMBER, alpha: 0.9 });

          const n = isRoadAt(x, y - 1);
          const s = isRoadAt(x, y + 1);
          const we = isRoadAt(x - 1, y);
          const ea = isRoadAt(x + 1, y);

          // Parlak kehribar-gri yeraltı tünel koridoru & orta şerit çizgisi
          const drawTunnelArm = (tx: number, ty: number, toSurface: boolean) => {
            g.moveTo(cx, cy)
              .lineTo(tx, ty)
              .stroke({ width: 11.5, color: 0x5c6675, alpha: 0.9, cap: 'round' });
            g.moveTo(cx, cy)
              .lineTo(tx, ty)
              .stroke({ width: 7.5, color: 0x38414e, alpha: 0.94, cap: 'round' });
            drawDashedLine(g, cx, cy, tx, ty, 5, 4);
            g.stroke({ width: 2.0, color: 0xfcd34d, alpha: 0.96, cap: 'round' });
            if (toSurface) {
              g.ellipse(tx, ty, 7.5, 4.0)
                .fill({ color: ACCENT_AMBER, alpha: 0.32 })
                .stroke({ width: 2.0, color: 0xfde68a, alpha: 0.96 });
            }
          };

          if (n) drawTunnelArm(isoX(x + 0.5, y), isoY(x + 0.5, y), !isTunnelAt(x, y - 1));
          if (s) drawTunnelArm(isoX(x + 0.5, y + 1), isoY(x + 0.5, y + 1), !isTunnelAt(x, y + 1));
          if (we) drawTunnelArm(isoX(x, y + 0.5), isoY(x, y + 0.5), !isTunnelAt(x - 1, y));
          if (ea) drawTunnelArm(isoX(x + 1, y + 0.5), isoY(x + 1, y + 0.5), !isTunnelAt(x + 1, y));
        }
      }
    }

    const utilityIds = new Set<number>();
    const allB = this.game.state.buildings;
    for (let i = 0; i < allB.length; i++) {
      const def = BUILDING_CATALOG[allB[i].defId];
      if (def && (def.category === 'water' || def.category === 'sewage')) {
        utilityIds.add(allB[i].id);
      }
    }

    const hasPipeOrUtility = (gx: number, gy: number): boolean => {
      if (gx < 0 || gy < 0 || gx >= w || gy >= h) return false;
      const idx = gy * w + gx;
      if (pipe[idx] === 1) return true;
      const bid = occ[idx];
      return bid >= 0 && utilityIds.has(bid);
    };

    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        if (pipe[row + x] !== 1) continue;
        drewAny = true;
        const cx = isoX(x + 0.5, y + 0.5);
        const cy = isoY(x + 0.5, y + 0.5);

        const drawDualArm = (tx: number, ty: number) => {
          g.moveTo(cx - 2.4, cy - 2.0)
            .lineTo(tx - 2.4, ty - 2.0)
            .stroke({ width: 4.2, color: PIPE_WATER_COLOR, alpha: 0.92, cap: 'round' });
          g.moveTo(cx - 2.4, cy - 2.0)
            .lineTo(tx - 2.4, ty - 2.0)
            .stroke({ width: 1.5, color: PIPE_WATER_HI, alpha: 0.85, cap: 'round' });

          g.moveTo(cx + 2.4, cy + 2.0)
            .lineTo(tx + 2.4, ty + 2.0)
            .stroke({ width: 3.6, color: PIPE_SEWAGE_COLOR, alpha: 0.9, cap: 'round' });
          g.moveTo(cx + 2.4, cy + 2.0)
            .lineTo(tx + 2.4, ty + 2.0)
            .stroke({ width: 1.2, color: PIPE_SEWAGE_HI, alpha: 0.78, cap: 'round' });
        };

        let deg = 0;
        if (hasPipeOrUtility(x + 1, y)) {
          drawDualArm(isoX(x + 1, y + 0.5), isoY(x + 1, y + 0.5));
          deg++;
        }
        if (hasPipeOrUtility(x - 1, y)) {
          drawDualArm(isoX(x, y + 0.5), isoY(x, y + 0.5));
          deg++;
        }
        if (hasPipeOrUtility(x, y + 1)) {
          drawDualArm(isoX(x + 0.5, y + 1), isoY(x + 0.5, y + 1));
          deg++;
        }
        if (hasPipeOrUtility(x, y - 1)) {
          drawDualArm(isoX(x + 0.5, y), isoY(x + 0.5, y));
          deg++;
        }

        if (deg !== 2) {
          g.circle(cx - 2.2, cy - 1.8, 3.2).fill(PIPE_WATER_HI);
          g.circle(cx + 2.2, cy + 1.8, 2.8).fill(PIPE_SEWAGE_HI);
        }
      }
    }
    c.hasPipe = drewAny;
  }

  // --- 5. Gerçekçi 3B Binalar, Varyantlar, İnşaat Aşaması & Yönlü Gölgeler (Yalnızca Dirty!) ---

  private resolveBuildingSpriteKey(
    b: ModernBuilding,
    distSpec: string,
    isUnderConstruction: boolean,
  ): { key: string | null; specKey: string } {
    if (isUnderConstruction) {
      const primaryConst = pickConstructionSprite(b.level, b.construction);
      if (hasLoadedTexture(primaryConst)) {
        return { key: primaryConst, specKey: '' };
      }
      const fallbackConst = pickAvailableFromPool(getConstructionSpritePool(b.level, b.w, b.h), b.id);
      return { key: fallbackConst, specKey: '' };
    }

    const bExt = b as unknown as { spriteOverride?: string; specialization?: string };
    const overrideRaw = typeof bExt.spriteOverride === 'string' ? bExt.spriteOverride.trim() : '';
    if (overrideRaw) {
      const clean = overrideRaw.startsWith('modern_') ? overrideRaw.slice(7) : overrideRaw;
      if (hasLoadedTexture(clean)) {
        return { key: clean, specKey: `ovr:${clean}` };
      }
    }

    const effectiveSpec = (
      typeof bExt.specialization === 'string' && bExt.specialization !== 'none'
        ? bExt.specialization
        : distSpec
    ).trim();
    const specArg = effectiveSpec && effectiveSpec !== 'none' ? effectiveSpec : undefined;
    const specKey = specArg ? `spec:${specArg}` : '';

    const def = BUILDING_CATALOG[b.defId];
    const spriteKey =
      b.defId === 'sewage_treatment_small'
        ? 'sewage_treatment'
        : def?.spriteKey ?? (b.zone !== 'none' ? `${b.zone}_${b.level}` : b.defId);

    const baseHash = computeBuildingSpatialHash(b);
    let picked: string = pickModernBuildingSprite(spriteKey, baseHash, specArg, b.level);

    // Yan yana imar binalarının aynı tasarımı seçmesini engelle (batı ve kuzey komşu kontrolü)
    if (b.zone !== 'none') {
      const { w, h, occ } = this.game.state.grid;
      let westTex = '';
      let northTex = '';
      if (b.x > 0 && b.y >= 0 && b.y < h) {
        const wId = occ[b.y * w + (b.x - 1)];
        if (wId >= 0 && wId !== b.id) {
          westTex = this.buildingSprites.get(wId)?.texKey ?? '';
        }
      }
      if (b.y > 0 && b.x >= 0 && b.x < w) {
        const nId = occ[(b.y - 1) * w + b.x];
        if (nId >= 0 && nId !== b.id) {
          northTex = this.buildingSprites.get(nId)?.texKey ?? '';
        }
      }
      if (picked === westTex || picked === northTex) {
        for (let step = 1; step <= 3; step++) {
          const alt = pickModernBuildingSprite(spriteKey, baseHash + step, specArg, b.level);
          if (alt !== westTex && alt !== northTex) {
            picked = alt;
            break;
          }
        }
      }
    }

    if (hasLoadedTexture(picked)) {
      return { key: picked, specKey };
    }

    const fallbackSpec = resolveBuildingSpritePoolWithSpec(b, distSpec);
    const fallbackKey = pickAvailableFromPool(fallbackSpec.pool, baseHash);
    return { key: fallbackKey, specKey };
  }

  private syncBuildingsAndShadows(vis: GridRect): void {
    const buildings = this.game.state.buildings;
    const { w, h, district } = this.game.state.grid;
    const pipeView = this.isPipeViewActive();
    const constG = this.constructionLayer;

    // Mahalle uzmanlaşma haritasını hızlıca önbellekle (O(mahalle sayısı))
    this.districtSpecMap.clear();
    const ext = this.game.state as unknown as RuntimeStateExt;
    const districts = ext.districts;
    if (districts && districts.length > 0) {
      for (let i = 0; i < districts.length; i++) {
        const d = districts[i];
        if (d.specialization && d.specialization !== 'none') {
          this.districtSpecMap.set(d.id, d.specialization);
        }
      }
    }

    this.activeBuildingIds.clear();
    const margin = 4;
    let anyConstructing = false;
    let structureChanged = false;
    let drewConstruction = false;

    // Görünür gölge imzasını hesapla: tek paylaşılan yumuşak gölge dokusu + pooled Sprite (1 draw call!)
    let shadowHash = 2166136261;
    const shadowVisibleList = this.shadowVisibleList;
    shadowVisibleList.length = 0;

    if (this.constructionLayerHasContent) {
      constG.clear();
      this.constructionLayerHasContent = false;
    }

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      this.activeBuildingIds.add(b.id);

      const isUnderConstruction =
        b.construction < 1 || Boolean((b as { underConstruction?: boolean }).underConstruction);
      if (isUnderConstruction) anyConstructing = true;

      const inView =
        b.x + b.w >= vis.minX - margin &&
        b.x <= vis.maxX + margin &&
        b.y + b.h >= vis.minY - margin &&
        b.y <= vis.maxY + margin;

      let rec = this.buildingSprites.get(b.id);

      if (!inView) {
        if (rec && rec.sprite.visible) rec.sprite.visible = false;
        continue;
      }

      const distId =
        this.districtSpecMap.size > 0 && b.x >= 0 && b.y >= 0 && b.x < w && b.y < h
          ? district[b.y * w + b.x]
          : 0;
      const distSpec = distId > 0 ? (this.districtSpecMap.get(distId) ?? '') : '';

      const bExt = b as unknown as { spriteOverride?: string; specialization?: string };
      const overrideRaw = typeof bExt.spriteOverride === 'string' ? bExt.spriteOverride.trim() : '';
      const effectiveSpec = (
        typeof bExt.specialization === 'string' && bExt.specialization !== 'none'
          ? bExt.specialization
          : distSpec
      ).trim();
      const targetSpecKey = isUnderConstruction
        ? ''
        : overrideRaw
          ? `ovr:${overrideRaw.startsWith('modern_') ? overrideRaw.slice(7) : overrideRaw}`
          : effectiveSpec && effectiveSpec !== 'none'
            ? `spec:${effectiveSpec}`
            : '';

      if (
        !rec ||
        rec.defId !== b.defId ||
        rec.level !== b.level ||
        rec.underConstruction !== isUnderConstruction ||
        rec.specKey !== targetSpecKey
      ) {
        const picked = this.resolveBuildingSpriteKey(b, distSpec, isUnderConstruction);
        const tex = picked.key ? getModernTex(picked.key) : Texture.EMPTY;

        if (!rec) {
          const sp = new Sprite(tex);
          sp.anchor.set(0.5, 0.99);
          this.objectsLayer.addChild(sp);
          rec = {
            sprite: sp,
            texKey: picked.key ?? '',
            defId: b.defId,
            level: b.level,
            underConstruction: isUnderConstruction,
            specKey: targetSpecKey,
            renderW: 0,
            renderH: 0,
          };
          this.buildingSprites.set(b.id, rec);
          structureChanged = true;
        } else {
          rec.sprite.texture = tex;
          rec.texKey = picked.key ?? '';
          rec.defId = b.defId;
          rec.level = b.level;
          rec.underConstruction = isUnderConstruction;
          rec.specKey = targetSpecKey;
        }
      }

      const sp = rec.sprite;
      // Sıkılaştırılmış taban izi: her bina kendi (w × h) elmasına temiz oturur, komşu yola/arsaya taşmaz!
      const footprintW = (b.w + b.h) * (TW * 0.46);
      const centerX = isoX(b.x + b.w * 0.5, b.y + b.h * 0.5);
      // Bina tabanı: ön/sol/sağ taban köşelerinden en alçağına otur (yamaçta havada kalmaz, hafif gömülür)
      const bottomY =
        flatIsoY(b.x + b.w, b.y + b.h) -
        Math.min(
          terrainField.zAt(b.x + b.w, b.y + b.h),
          terrainField.zAt(b.x, b.y + b.h),
          terrainField.zAt(b.x + b.w, b.y),
          terrainField.zAt(b.x + b.w * 0.5, b.y + b.h * 0.5),
        );

      if (!pipeView && b.defId !== 'power_pylon') {
        shadowVisibleList.push(b);
        shadowHash = Math.imul(
          shadowHash ^ ((b.id << 10) ^ (b.x << 6) ^ (b.y << 2) ^ (b.level << 1) ^ (b.w * 7 + b.h)),
          16777619,
        );
      }

      const hasValidTex = rec.texKey !== '' && hasLoadedTexture(rec.texKey);
      if (hasValidTex && sp.texture.width > 2) {
        if (!sp.visible) sp.visible = true;
        const def = BUILDING_CATALOG[b.defId];
        const isPylon = b.defId === 'power_pylon';
        const isSlender = b.defId === 'wind_turbine' || b.defId === 'water_tower';
        const widthRatio = isPylon ? 0.54 : isSlender ? 0.82 : 1.0;
        const lvlIdx = clamp(Math.round(b.level), 1, 5);
        const isLowDensity = b.zone === 'res_low' || b.zone === 'com_low';
        const isTowerClass = b.zone === 'res_high' || b.zone === 'com_high' || b.zone === 'office';
        const levelWidthMult =
          isUnderConstruction || b.zone === 'none'
            ? 1
            : isLowDensity
              ? LOW_DENSITY_WIDTH_SCALE[lvlIdx]
              : isTowerClass
                ? TOWER_LEVEL_WIDTH_SCALE[lvlIdx]
                : 0.92 + (lvlIdx - 1) * 0.015;
        const levelHeightMult =
          isUnderConstruction || b.zone === 'none'
            ? 1
            : isLowDensity
              ? LOW_DENSITY_HEIGHT_SCALE[lvlIdx]
              : isTowerClass
                ? TOWER_LEVEL_HEIGHT_SCALE[lvlIdx]
                : 0.92 + (lvlIdx - 1) * 0.035;
        const baseScale = (footprintW * widthRatio) / sp.texture.width;
        const scaleXMag = baseScale * levelWidthMult;
        const scaleYMag = baseScale * levelHeightMult;
        const flipSign = b.flipX && b.w === b.h && b.zone !== 'none' && !isUnderConstruction ? -1 : 1;

        sp.position.set(centerX, bottomY + 1);
        sp.scale.set(scaleXMag * flipSign, scaleYMag);
        rec.renderW = sp.texture.width * scaleXMag;
        rec.renderH = sp.texture.height * scaleYMag;
        const targetZ = b.x + b.w + b.y + b.h;
        if (sp.zIndex !== targetZ) {
          sp.zIndex = targetZ;
          structureChanged = true;
        }

        if (pipeView) {
          sp.alpha = 0.28;
          sp.tint = 0x90a8c8;
        } else {
          sp.alpha = isUnderConstruction ? 0.86 + b.construction * 0.14 : 1;
          let tint = this.effectiveBuildingTint;
          if (b.defId === 'gas_plant' && rec.texKey === 'coal_plant') {
            tint = mixColor(tint, 0xbfd8f5, 0.28);
          } else if (def && def.category === 'sewage' && b.defId === 'sewage_outfall') {
            tint = mixColor(tint, 0xcab89d, 0.25);
          }
          if (!b.powered && !isUnderConstruction) {
            // Elektriksiz (dönüşümlü kesinti / bağlantısız) bina: ucuz gri tint ile soluk & karanlık
            tint = multiplyColor(tint, UNPOWERED_BUILDING_TINT);
          }
          if (b.fireDamage !== undefined || b.alerts.includes('fire')) {
            const inc = this.game.state.emergencies?.incidents.find((it) => it.buildingId === b.id && it.kind === 'fire');
            tint = multiplyColor(tint, scorchTint(b, inc?.damage ?? 0));
          }
          sp.tint = tint;
        }

        if (isUnderConstruction && !pipeView) {
          this.drawConstructionProgressBar(constG, centerX, bottomY - footprintW * 0.55, b.construction);
          drewConstruction = true;
        }
      } else {
        if (sp.visible) sp.visible = false;
        rec.renderW = footprintW * 0.94;
        rec.renderH = footprintW * (0.72 + b.level * 0.12);
        if (!pipeView) {
          if (isUnderConstruction) {
            this.drawProceduralConstruction(constG, b);
          } else {
            this.drawProceduralBuildingFallback(constG, b);
          }
          drewConstruction = true;
        }
      }
    }

    this.constructionLayerHasContent = drewConstruction;
    this.hasActiveConstruction = anyConstructing;

    // Gerçekçi Kule & Bina Gölgeleri: sol-üst güneşten sağ-alta (+x, +y) uzayan tek paylaşılan shadowTex batched Sprite!
    const shadowSig = pipeView
      ? 'pipe'
      : `${shadowHash >>> 0}|${shadowVisibleList.length}|${Math.round(this.daylight.shadowDx * 10)}|${Math.round(this.daylight.shadowDy * 10)}|${Math.round(this.daylight.shadowAlpha * 100)}`;
    if (shadowSig !== this.lastShadowSig) {
      this.lastShadowSig = shadowSig;
      if (pipeView || shadowVisibleList.length === 0 || this.quality.shadows === 'off') {
        this.shadowLayer.visible = false;
      } else {
        const shadowTex = getSharedShadowTexture();
        if (shadowTex === Texture.EMPTY) {
          this.shadowLayer.visible = false;
        } else {
          this.shadowLayer.visible = true;
          this.shadowLayer.alpha = this.daylight.shadowAlpha;
          const baseDx = this.daylight.shadowDx;
          const baseDy = this.daylight.shadowDy;
          const baseLen = Math.max(1, Math.hypot(baseDx, baseDy));
          const sunDirX = baseDx / baseLen;
          const sunDirY = baseDy / baseLen;
          const sunAngle = Math.atan2(baseDy, baseDx);
          let used = 0;

          for (let i = 0; i < shadowVisibleList.length; i++) {
            const b = shadowVisibleList[i];
            const lvl = clamp(Math.round(b.level), 1, 5);
            const isLow = b.zone === 'res_low' || b.zone === 'com_low';
            const isTower = b.zone === 'res_high' || b.zone === 'com_high' || b.zone === 'office';
            const isFlatOutdoor =
              b.defId === 'city_park' ||
              b.defId === 'park_plaza' ||
              b.defId === 'solar_farm' ||
              b.defId === 'cemetery';

            const footW = (b.w + b.h) * (TW * 0.46);
            const footH = (b.w + b.h) * (TH * 0.46);
            const baseX = isoX(b.x + b.w * 0.5, b.y + b.h * 0.5);
            const baseY = isoY(b.x + b.w * 0.5, b.y + b.h * 0.5);

            // Binanın gerçek yüksekliğine/seviyesine orantılı gölge uzama faktörü (sol-üst güneş -> +x, +y)
            const rec = this.buildingSprites.get(b.id);
            const aspectBoost =
              rec && rec.renderW > 4 && rec.renderH > 4 ? clamp(rec.renderH / rec.renderW, 0.72, 1.55) : 1.0;
            const castFactor = isFlatOutdoor
              ? 0.16
              : isLow
                ? (0.28 + (lvl - 1) * 0.075) * clamp(aspectBoost, 0.8, 1.05)
                : isTower
                  ? (0.58 + (lvl - 1) * 0.36) * clamp(aspectBoost, 0.92, 1.45)
                  : (0.42 + (lvl - 1) * 0.15 + (Math.max(b.w, b.h) - 1) * 0.14) * clamp(aspectBoost, 0.85, 1.25);

            // 1) Zarif taban temas gölgesi (binayı zemine bağlar — alçak evlerde kısa ve net!)
            const contactShift = Math.min(0.42, 0.16 + castFactor * 0.18);
            const contactSp = this.getShadowPoolSprite(used++, shadowTex);
            contactSp.position.set(baseX + baseDx * contactShift, baseY + baseDy * contactShift);
            contactSp.rotation = 0;
            contactSp.scale.set((footW * (isLow ? 1.0 : 1.04)) / 64, (footH * (isLow ? 0.96 : 1.0)) / 32);
            contactSp.alpha = isFlatOutdoor ? 0.45 : isLow ? 0.78 : 0.86;
            if (!contactSp.visible) contactSp.visible = true;

            // 2) Yönlü uzayan kule / bina gölgesi (+x, +y ekseninde güneş yönüne göre uzar)
            if (!isFlatOutdoor && castFactor >= 0.48 && this.quality.shadows === 'full') {
              const castLen = baseLen * castFactor * (1 + (Math.max(b.w, b.h) - 1) * 0.12);
              const castSp = this.getShadowPoolSprite(used++, shadowTex);
              castSp.position.set(baseX + sunDirX * castLen * 0.56, baseY + sunDirY * castLen * 0.56);
              castSp.rotation = sunAngle;
              castSp.scale.set(
                (footW * 0.54 + castLen * 1.38) / 64,
                (footH * (isTower ? 0.76 : 0.68)) / 32,
              );
              castSp.alpha = isTower && lvl >= 4 ? 0.9 : isTower ? 0.78 : 0.64;
              if (!castSp.visible) castSp.visible = true;
            }
          }
          for (let i = used; i < this.shadowPool.length; i++) {
            if (this.shadowPool[i].visible) this.shadowPool[i].visible = false;
          }
        }
      }
    }

    for (const [id, rec] of this.buildingSprites) {
      if (!this.activeBuildingIds.has(id)) {
        rec.sprite.destroy();
        this.buildingSprites.delete(id);
        structureChanged = true;
      }
    }

    // 2.000+ nüfusta derinlik sıralamasını yalnızca bina listesi/konumu değiştiğinde yap!
    if (structureChanged) {
      this.buildingsSortDirty = true;
      this.flushObjectsLayerSort();
    }
  }

  private drawConstructionProgressBar(g: Graphics, cx: number, cy: number, progress01: number): void {
    const p = clamp(progress01, 0.05, 1);
    const bw = 28;
    const bh = 4;
    g.roundRect(cx - bw * 0.5, cy, bw, bh, 2).fill({ color: 0x131824, alpha: 0.82 });
    g.roundRect(cx - bw * 0.5 + 1, cy + 1, (bw - 2) * p, bh - 2, 1.5).fill(ACCENT_AMBER);
  }

  private drawProceduralConstruction(g: Graphics, b: ModernBuilding): void {
    const p = clamp(b.construction, 0.1, 0.95);
    const footW = (b.w + b.h) * HALF_W;
    const cx = isoX(b.x + b.w * 0.5, b.y + b.h * 0.5);
    const topY = isoY(b.x, b.y);
    const botY = isoY(b.x + b.w, b.y + b.h);
    const hPx = (14 + b.level * 10 + Math.max(b.w, b.h) * 6) * p;

    drawFootprintDiamond(g, b.x, b.y, b.w, b.h, 0.08)
      .fill({ color: 0x7b6d5a, alpha: 0.92 })
      .stroke({ width: 1.5, color: 0xd9a441, alpha: 0.8 });

    const inset = 0.22;
    const pTop = { x: isoX(b.x + inset, b.y + inset), y: isoY(b.x + inset, b.y + inset) };
    const pRight = { x: isoX(b.x + b.w - inset, b.y + inset), y: isoY(b.x + b.w - inset, b.y + inset) };
    const pBot = { x: isoX(b.x + b.w - inset, b.y + b.h - inset), y: isoY(b.x + b.w - inset, b.y + b.h - inset) };
    const pLeft = { x: isoX(b.x + inset, b.y + b.h - inset), y: isoY(b.x + inset, b.y + b.h - inset) };

    g.poly([pLeft.x, pLeft.y, pBot.x, pBot.y, pBot.x, pBot.y - hPx, pLeft.x, pLeft.y - hPx]).fill({
      color: 0x6f7782,
      alpha: 0.85,
    });
    g.poly([pBot.x, pBot.y, pRight.x, pRight.y, pRight.x, pRight.y - hPx, pBot.x, pBot.y - hPx]).fill({
      color: 0x555c66,
      alpha: 0.85,
    });
    g.poly([
      pTop.x,
      pTop.y - hPx,
      pRight.x,
      pRight.y - hPx,
      pBot.x,
      pBot.y - hPx,
      pLeft.x,
      pLeft.y - hPx,
    ]).fill({ color: 0x8a939e, alpha: 0.9 });

    g.moveTo(pLeft.x, pLeft.y).lineTo(pLeft.x, pLeft.y - hPx - 6);
    g.moveTo(pBot.x, pBot.y).lineTo(pBot.x, pBot.y - hPx - 6);
    g.moveTo(pRight.x, pRight.y).lineTo(pRight.x, pRight.y - hPx - 6);
    g.moveTo(pLeft.x, pLeft.y - hPx).lineTo(pBot.x, pBot.y - hPx).lineTo(pRight.x, pRight.y - hPx);
    g.stroke({ width: 1.3, color: 0xcbd5e1, alpha: 0.85 });

    if (b.level >= 2 || Math.max(b.w, b.h) >= 2) {
      const mastX = cx + footW * 0.12;
      const mastBase = (topY + botY) * 0.5;
      const mastTop = mastBase - hPx - 24;
      g.moveTo(mastX, mastBase).lineTo(mastX, mastTop);
      g.moveTo(mastX - 18, mastTop + 4).lineTo(mastX + 24, mastTop - 3);
      g.stroke({ width: 2, color: ACCENT_AMBER, alpha: 0.95 });
    }

    this.drawConstructionProgressBar(g, cx, topY - hPx - 8, b.construction);
  }

  private drawProceduralBuildingFallback(g: Graphics, b: ModernBuilding): void {
    const hPx = 16 + b.level * 12;
    const inset = 0.14;
    const pTop = { x: isoX(b.x + inset, b.y + inset), y: isoY(b.x + inset, b.y + inset) };
    const pRight = { x: isoX(b.x + b.w - inset, b.y + inset), y: isoY(b.x + b.w - inset, b.y + inset) };
    const pBot = { x: isoX(b.x + b.w - inset, b.y + b.h - inset), y: isoY(b.x + b.w - inset, b.y + b.h - inset) };
    const pLeft = { x: isoX(b.x + inset, b.y + b.h - inset), y: isoY(b.x + inset, b.y + b.h - inset) };
    const baseCol = b.zone !== 'none' ? ZONE_FILL[b.zone] : 0x7b8ea8;
    const roofCol = adjustBrightness(mixColor(baseCol, 0xd8dee6, 0.55), 1.0);
    const leftCol = adjustBrightness(mixColor(baseCol, 0x9aa4b2, 0.5), 0.86);
    const rightCol = adjustBrightness(mixColor(baseCol, 0x6f7a8a, 0.5), 0.68);

    g.poly([pLeft.x, pLeft.y, pBot.x, pBot.y, pBot.x, pBot.y - hPx, pLeft.x, pLeft.y - hPx]).fill(leftCol);
    g.poly([pBot.x, pBot.y, pRight.x, pRight.y, pRight.x, pRight.y - hPx, pBot.x, pBot.y - hPx]).fill(rightCol);
    g.poly([
      pTop.x,
      pTop.y - hPx,
      pRight.x,
      pRight.y - hPx,
      pBot.x,
      pBot.y - hPx,
      pLeft.x,
      pLeft.y - hPx,
    ]).fill(roofCol);
  }

  private refreshAllSpriteTextures(): void {
    ensureLiveryTextures();
    for (const [, rec] of this.buildingSprites) {
      rec.defId = '__refresh__';
    }
    this.dirtyBuildings = true;
    this.dirtyPylons = true;
    this.dirtyWires = true;
    this.dirtyNightLights = true;
    this.lastPylonSig = '';
    this.lastShadowSig = '';
    this.lastNightSig = '';
    for (let i = 0; i < this.vehicles.length; i++) {
      this.vehicles[i].texKey = '';
    }
    for (let i = 0; i < this.transitVehicles.length; i++) {
      this.transitVehicles[i].texKey = '';
    }
  }

  // --- 6. Canlı Günümüz Araç Trafiği (Gerçek A* Başlangıç→Hedef Rotaları + 4-Yönlü Acil/Tramvay) ---

  private rebuildRoadCellCache(): void {
    const grid = this.game.state.grid;
    const { road } = grid;
    const roadElev = getGridRoadElev(grid);
    let roadHash = fastUint8ArrayHash(road);
    if (roadElev) {
      roadHash = (Math.imul(roadHash ^ fastUint8ArrayHash(roadElev), 16777619)) >>> 0;
    }
    const roadXH = (grid as { roadX?: Uint8Array }).roadX;
    if (roadXH) {
      roadHash = (Math.imul(roadHash ^ fastUint8ArrayHash(roadXH) ^ fastUint8ArrayHash(grid.roadXMeta), 16777619)) >>> 0;
    }
    if (roadHash === this.lastRoadGridHash && this.roadCells.length > 0) {
      return;
    }
    this.lastRoadGridHash = roadHash;
    const list: number[] = [];
    for (let i = 0; i < road.length; i++) {
      if (road[i] > 0) list.push(i);
    }
    this.roadCells = list;
    this.dirtyTrips = true;
    this.dirtyPedestrianSpawn = true;
    this.lastNightSig = '';
  }

  private tripKindToVehicleKind(tripKind: SmartCityTrip['kind']): VehicleKind {
    if (tripKind === 'truck') return 'truck';
    if (tripKind === 'bus') return 'bus';
    // İtfaiye ve polis araçları yalnız gerçek olaylarda yola çıkar (modernEmergencies.ts)
    if (tripKind === 'emergency') return 'ambulance';
    return 'car';
  }

  private vehicleSpeedForKind(kind: VehicleKind): number {
    if (kind === 'car' || kind === 'taxi') return 1.85;
    if (kind === 'ambulance' || kind === 'firetruck') return 2.15;
    if (kind === 'bus') return 1.35;
    return 1.45;
  }

  private refreshCityTripsIfNeeded(targetCount: number): void {
    const roadCount = this.roadCells.length;
    const roadHash = this.lastRoadGridHash;
    const bldCount = this.game.state.buildings.length;
    const networkChanged =
      roadCount !== this.lastTripRoadCount ||
      roadHash !== this.lastTripRoadHash ||
      bldCount !== this.lastTripBuildingCount;
    if (!networkChanged && !(this.dirtyTrips && this.cachedTrips.length === 0)) {
      this.dirtyTrips = false;
      return;
    }
    this.dirtyTrips = false;
    this.lastTripRoadCount = roadCount;
    this.lastTripRoadHash = roadHash;
    this.lastTripBuildingCount = bldCount;

    if (roadCount < 2 || bldCount === 0) {
      this.cachedTrips = [];
      return;
    }

    const poolTarget = Math.max(targetCount, 40);
    this.cachedTrips = sampleCityTrips(this.game.state, poolTarget);
    if (this.cachedTrips.length === 0) return;

    // Yedek dolaşımdaki araçlar artık rotalarını uzatmaz: kısa sürede varış yapıp gerçek A* yolculuğuna doğarlar
  }

  private readonly taxiPools = new Map<number, { hash: number; trips: TaxiTrip[]; n: number }>();
  private taxiSyncTimer = 0;
  /** Kalite düştü: fazla taksiler seferin bitmesi beklenmeden kalkar. */
  private taxiTrim = false;
  private taxiTargets = new Map<number, number>();
  private taxiTargetTotal = 0;

  /** Durağın sıradaki seferi: 6 rotalık havuz, yol ağı değişince baştan; her 8 seferde bir rota tazelenir. */
  private nextTaxiTrip(depotId: number): TaxiTrip | null {
    let pool = this.taxiPools.get(depotId);
    if (!pool || pool.hash !== this.lastRoadGridHash) {
      pool = { hash: this.lastRoadGridHash, trips: [], n: pool?.n ?? 0 };
      this.taxiPools.set(depotId, pool);
    }
    const n = pool.n++;
    if (pool.trips.length < 6 || n % 8 === 0) {
      const trip = sampleTaxiTrip(this.game.state, depotId, n);
      if (trip) {
        if (pool.trips.length < 6) pool.trips.push(trip);
        else pool.trips[(n >> 3) % 6] = trip;
        return trip;
      }
    }
    return pool.trips.length > 0 ? pool.trips[n % pool.trips.length] : null;
  }

  /** Çalışan duraklara göre haritada görünecek taksi sayısı (durak başına ≤6, toplam ≤24; grafik kalitesiyle azalır). */
  private refreshTaxiTargets(dt: number): void {
    this.taxiSyncTimer -= dt;
    if (this.taxiSyncTimer > 0) return;
    this.taxiSyncTimer = 1;
    this.taxiTargets.clear();
    this.taxiTargetTotal = 0;
    for (const d of this.game.state.taxi?.depots ?? []) {
      const b = this.game.state.buildings.find((o) => o.id === d.id);
      if (!b || d.fleet <= 0 || d.passengers <= 0 || !isTaxiDepotActive(this.game.state, b)) continue;
      const k = Math.min(24 - this.taxiTargetTotal, Math.max(1, Math.round(clamp(Math.round(2 + (d.passengers / Math.max(1, d.capacity)) * 4), 2, 6) * this.quality.vehicles)));
      if (k <= 0) break;
      this.taxiTargets.set(d.id, k);
      this.taxiTargetTotal += k;
    }
  }

  /** Taksi görevlerini hedef sayılarla eşitler: eksikse park hâlindeki araç taksi olur, durağı kapanan taksi kalkar. */
  private syncTaxiDuties(): void {
    if (this.taxiTargetTotal === 0 && !this.vehicles.some((v) => v.taxi)) return;
    const trim = this.taxiTrim;
    this.taxiTrim = false;
    const have = new Map<number, number>();
    for (const v of this.vehicles) {
      if (!v.taxi) continue;
      const id = v.taxi.depotId;
      const n = (have.get(id) ?? 0) + 1;
      const want = this.taxiTargets.get(id) ?? 0;
      if (want === 0 || (n > want && (v.parked || (trim && v.id !== this.followedVehicleId)))) {
        this.parkVehicle(v, true);
        delete v.taxi;
        continue;
      }
      have.set(id, n);
    }
    for (const [id, want] of this.taxiTargets) {
      for (let k = have.get(id) ?? 0; k < want; k++) {
        const v = this.vehicles.find((o) => o.parked && !o.taxi);
        if (!v) return;
        v.taxi = { depotId: id, pickupIdx: 0, dropIdx: 0 };
      }
    }
  }

  private nextPooledTrip(): SmartCityTrip | null {
    const len = this.cachedTrips.length;
    if (len === 0) return null;
    const trip = this.cachedTrips[this.tripPoolCursor % len];
    this.tripPoolCursor = (this.tripPoolCursor + 1) % len;
    return trip;
  }

  // --- Araç trafiği: rota yerleşimi, ileri-bakış (lookahead), şerit ve kavşak yardımcıları ---

  private vehicleHalfLen(kind: VehicleKind): number {
    // Görsel boyla uyumlu (desiredW × 0.8) yarım araç boyu, hücre birimi
    if (kind === 'bus') return 0.28;
    if (kind === 'tram') return 0.3;
    if (kind === 'truck' || kind === 'firetruck') return 0.25;
    if (kind === 'ambulance') return 0.2;
    return 0.18;
  }

  private vehicleSpriteWidth(kind: VehicleKind): number {
    // Evlere göre gerçekçi ölçek: eski genişliklerin %80'i (türler arası oran korunur)
    const base = kind === 'car' || kind === 'taxi' ? 20 : kind === 'ambulance' ? 23 : kind === 'bus' ? 29 : 27;
    return base * VEHICLE_SCALE;
  }

  private isWideRoadCode(code: number): boolean {
    return code === ROAD_TYPE_TO_CODE.road_6l || code === ROAD_TYPE_TO_CODE.highway;
  }

  private vehicleLaneDist(code: number, slot: number): number {
    let table = this.laneDistTable;
    if (!table) {
      table = new Float32Array(32);
      for (let c = 0; c < 16; c++) {
        const st = getRoadStyle(c);
        const wide = st.rt === 'road_6l' || st.rt === 'highway';
        table[c * 2] = wide ? 0.12 : st.rt === 'road_4l_tree' ? 0.205 : 0.155;
        table[c * 2 + 1] = wide ? 0.3 : table[c * 2];
      }
      this.laneDistTable = table;
    }
    return table[(code & 15) * 2 + (slot & 1)];
  }

  private edgeSlot(fromCell: number, toCell: number, id: number): number {
    const road = this.game.state.grid.road;
    return this.isWideRoadCode(road[fromCell]) && this.isWideRoadCode(road[toCell]) ? id & 1 : 0;
  }

  /** 1: kavşak, 2: hat aracının yol ortasında geri döndüğü karo (sinyalsiz geçiş noktası). */
  private refreshJunctionMask(): Uint8Array {
    const grid = this.game.state.grid;
    const { w, h, road } = grid;
    if (this.junctionMask && this.junctionMaskHash === this.lastRoadGridHash && this.junctionMask.length === road.length) {
      return this.junctionMask;
    }
    const mask = new Uint8Array(road.length);
    for (let i = 0; i < this.roadCells.length; i++) {
      const idx = this.roadCells[i];
      const x = idx % w;
      const y = (idx - x) / w;
      // Kot farkındalıklı derece: katlı geçit ve viyadük yanı kavşak sayılmaz (sinyal/dur çizgisi yok)
      let n = 0;
      if (x > 0 && road[idx - 1] > 0 && roadStepLinked(grid, idx, idx - 1, 0)) n++;
      if (x < w - 1 && road[idx + 1] > 0 && roadStepLinked(grid, idx, idx + 1, 0)) n++;
      if (y > 0 && road[idx - w] > 0 && roadStepLinked(grid, idx, idx - w, 1)) n++;
      if (y < h - 1 && road[idx + w] > 0 && roadStepLinked(grid, idx, idx + w, 1)) n++;
      if (n >= 3 && !hasRoadCrossing(grid, idx)) mask[idx] = 1;
    }
    for (const idx of this.transitTurns) if (mask[idx] === 0) mask[idx] = 2;
    this.transitTraffic.invalidate();
    this.junctionMask = mask;
    this.junctionMaskHash = this.lastRoadGridHash;
    this.signalGreenCache.clear();
    return mask;
  }

  /** Sinyalli kavşağın görsel yeşil süresi (sn), dönel kavşakta -2, diğerlerinde -1. Kısa süreli önbellek. */
  private junctionSignalGreen(cell: number): number {
    const cached = this.signalGreenCache.get(cell);
    if (cached !== undefined) return cached;
    const w = this.game.state.grid.w;
    const x = cell % w;
    const y = (cell - x) / w;
    const cfg = this.getIntersectionConfig(x, y);
    const green =
      cfg?.mode === 'signal'
        ? clamp((cfg.greenSec ?? 30) * 0.22, 4, 10)
        : cfg?.mode === 'roundabout' && !isElevatedRoadCode(this.game.state.grid.roadElev[cell])
          ? -2
          : -1;
    this.signalGreenCache.set(cell, green);
    return green;
  }

  private readonly trafficWorld: TrafficPlanWorld = {
    width: 0,
    isRoundabout: (cell: number) =>
      this.junctionMask !== null && this.junctionMask[cell] === 1 && this.junctionSignalGreen(cell) === -2,
    edgeSlot: (from: number, dir: number, id: number) =>
      this.edgeSlot(from, from + TRAFFIC_DIR_DX[dir] + TRAFFIC_DIR_DY[dir] * this.game.state.grid.w, id),
    laneOffset: (cell: number, slot: number) => this.vehicleLaneDist(this.game.state.grid.road[cell], slot),
    isJunction: (cell: number) => this.junctionMask !== null && this.junctionMask[cell] !== 0,
    signalAxis: (cell: number) => {
      if (this.junctionMask?.[cell] !== 1) return -1;
      const green = this.junctionSignalGreen(cell);
      if (green < 0) return -1;
      const cycle = 2 * (green + 1.2);
      return trafficSignalAxis(this.trafficClock, green, 1.2, hashCell(cell, 7, 91) * cycle);
    },
    // Çakışma kutusu: en dış şeridin gövde kenarı (dar yolda kutu küçük → kavşak kapasitesi yüksek)
    boxHalf: (cell: number) => {
      const code = this.game.state.grid.road[cell];
      return this.vehicleLaneDist(code, this.isWideRoadCode(code) ? 1 : 0) + 0.09;
    },
  };

  private readonly transitTraffic = new TransitTraffic({
    world: this.trafficWorld,
    isRoad: (cell) => this.game.state.grid.road[cell] > 0,
    isClear: (x, y, dir, halfLen, margin) => this.isVehicleSpawnClear(x, y, dir, halfLen, null, margin),
    isOpen: (cell, dir, kind) => {
      const { grid } = this.game.state;
      const to = cell + TRAFFIC_DIR_DX[dir] + TRAFFIC_DIR_DY[dir] * grid.w;
      return trafficStepOpen(grid, cell % grid.w, Math.floor(cell / grid.w), dir) && transitCanUseRoad(kind, grid.road[to]);
    },
  });

  private parkVehicle(v: VehicleAgent, randomizeNext: boolean): void {
    v.parked = true;
    v.spawnRandom = randomizeNext;
    v.visible = false;
    v.vel = 0;
    v.grantedPrev = false;
    v.waitTime = 0;
    if (v.sprite.visible) v.sprite.visible = false;
  }

  /** Yeni doğan aracın konumu çevredeki araçlarla çakışmıyor mu (şerit-boyu + yanal denetim)? */
  private isVehicleSpawnClear(
    px: number,
    py: number,
    dir: number,
    halfLen: number,
    self: VehicleAgent | null,
    margin = 0,
  ): boolean {
    const dx = TRAFFIC_DIR_DX[dir];
    const dy = TRAFFIC_DIR_DY[dir];
    const clearOf = (gx: number, gy: number, otherHalf: number, vel: number): boolean => {
      const ox = gx - px;
      const oy = gy - py;
      if (Math.abs(ox) > 1.6 || Math.abs(oy) > 1.6) return true;
      if (ox * ox + oy * oy < 0.09) return false;
      const lon = ox * dx + oy * dy;
      const lat = Math.abs(-ox * dy + oy * dx);
      if (lat > 0.2) return true;
      let need = halfLen + otherHalf + TRAFFIC_MIN_GAP + 0.08 + margin;
      if (lon < 0) need += (vel * vel) / (2 * TRAFFIC_DECEL);
      return Math.abs(lon) >= need;
    };
    for (let i = 0; i < this.vehicles.length; i++) {
      const o = this.vehicles[i];
      if (o !== self && !o.parked && !clearOf(o.curGx, o.curGy, o.halfLen, o.vel)) return false;
    }
    for (const m of this.transitTraffic.movers) {
      if (m.placed && !clearOf(m.pose.x, m.pose.y, m.halfLen, m.vel)) return false;
    }
    return true;
  }

  /** Aracı yeni bir A* rotasına (yoksa rastgele yol dolaşımına) çakışmasız yerleştirir. */
  private placeVehicle(v: VehicleAgent, randomize: boolean): boolean {
    const grid = this.game.state.grid;
    const { w, road } = grid;
    const junction = this.junctionMask;
    for (let attempt = 0; attempt < 4; attempt++) {
      const cab = v.taxi ? this.nextTaxiTrip(v.taxi.depotId) : null;
      const trip = v.taxi ? null : this.nextPooledTrip();
      if (v.taxi && !cab) return false;
      let path: SmartPathNode[];
      let own = false;
      let idx = 0;
      const route = cab?.path ?? trip?.path;
      if (route && route.length >= 2) {
        path = route;
        const maxSeg = path.length - 2;
        idx = randomize && maxSeg > 0 ? Math.floor(Math.random() * (maxSeg + 1)) : 0;
        // Kavşağın içinden doğma: ilk uygun karoya kaydır
        while (junction && idx < maxSeg && junction[path[idx].y * w + path[idx].x]) idx++;
      } else {
        if (this.roadCells.length === 0) return false;
        const cell = this.roadCells[Math.floor(Math.random() * this.roadCells.length)];
        const sx = cell % w;
        const sy = (cell - sx) / w;
        const nxt = this.pickNextRoadNeighbor(sx, sy, -1, -1);
        if (!nxt) continue;
        path = [{ x: sx, y: sy }, { x: nxt.x, y: nxt.y }];
        own = true;
      }
      const a = path[idx];
      const b = path[idx + 1];
      const dir = trafficDirOf(b.x - a.x, b.y - a.y);
      if (dir < 0) continue;
      const aCell = a.y * w + a.x;
      const bCell = b.y * w + b.x;
      if (road[aCell] === 0 || road[bCell] === 0) continue;
      const kind: VehicleKind = cab ? 'taxi' : trip ? this.tripKindToVehicleKind(trip.kind) : v.kind === 'taxi' ? 'car' : v.kind;
      const hl = this.vehicleHalfLen(kind);
      if (junction && junction[aCell]) continue;
      const tMax = Math.min(0.8, trafficSpawnMaxT(this.trafficWorld, bCell, hl));
      const tMin = Math.min(0.2, tMax);
      if (tMin < 0.05 || !trafficSpawnClear(this.trafficWorld, this.trafficPlanAgents, aCell)) continue;
      const t = randomize ? tMin + (tMax - tMin) * Math.random() : tMin;
      const slot = this.edgeSlot(aCell, bCell, v.id);
      const lane = this.vehicleLaneDist(road[aCell], slot);
      const px = a.x + 0.5 + TRAFFIC_DIR_DX[dir] * t - TRAFFIC_DIR_DY[dir] * lane;
      const py = a.y + 0.5 + TRAFFIC_DIR_DY[dir] * t + TRAFFIC_DIR_DX[dir] * lane;
      if (!this.isVehicleSpawnClear(px, py, dir, hl, v)) continue;

      if (v.kind !== kind) {
        v.kind = kind;
        v.speed = this.vehicleSpeedForKind(kind);
        v.texKey = '';
        v.roleLabel = buildVehicleMeta(v.id, kind).roleLabel;
      }
      v.halfLen = hl;
      v.path = path;
      v.ownPath = own;
      v.pathIdx = idx;
      v.gx = a.x;
      v.gy = a.y;
      v.nextGx = b.x;
      v.nextGy = b.y;
      v.t = t;
      v.dirCode = dir;
      v.prevDir = -1;
      v.slot = slot;
      v.prevSlot = slot;
      v.nextDir = -1;
      v.nextSlot = slot;
      v.vel = randomize ? v.speed * 0.5 : 0.2;
      v.waitTime = 0;
      v.grantedPrev = false;
      v.stuckTime = 0;
      v.chainTried = false;
      v.parked = false;
      v.fadeIn = 0;
      v.fadeOut = 0;
      v.detourIn = 0;
      v.curGx = px;
      v.curGy = py;
      v.screenX = isoX(px, py);
      v.screenY = isoY(px, py);
      v.dir = this.deltaToDir(TRAFFIC_DIR_DX[dir], TRAFFIC_DIR_DY[dir]);
      if (cab && v.taxi) {
        this.assignTaxiTrip(v, v.taxi, cab, 0);
      } else if (trip) {
        v.originLabel = trip.originLabel;
        v.destLabel = trip.destLabel;
        v.metaRoute = false;
      } else {
        const meta = buildVehicleMeta(v.id, kind);
        v.originLabel = meta.originLabel;
        v.destLabel = meta.destLabel;
        v.metaRoute = true;
      }
      return true;
    }
    return false;
  }

  private assignTaxiTrip(v: VehicleAgent, duty: TaxiDuty, trip: TaxiTrip, offset: number): void {
    duty.pickupIdx = offset + trip.pickupIdx;
    duty.dropIdx = offset + trip.dropIdx;
    const name = (id: number): string => this.game.state.buildings.find((b) => b.id === id)?.defId ?? '';
    v.originLabel = name(trip.fromId);
    v.destLabel = name(trip.toId);
    v.metaRoute = false;
  }

  /** Rotada mevcut kenardan sonra en az bir kenar daha olmasını sağlar (dönüş yayı ve kavşak hakkı için). */
  private ensureVehicleLookahead(v: VehicleAgent, followId: number | null): void {
    const path = v.path;
    if (!path) return;
    const junction = this.junctionMask;
    // Serbest dolaşan araç bitişik kavşak zincirinin ötesini de bilmeli (kavşak ortasında karar vermesin)
    const openEnd = (p: SmartPathNode[]): boolean => {
      const e = p[p.length - 1];
      return v.ownPath && junction !== null && p.length - v.pathIdx < 14 && junction[e.y * this.game.state.grid.w + e.x] === 1;
    };
    const short = path.length - v.pathIdx < 3;
    if (!short && !openEnd(path)) return;

    if (v.taxi) {
      // Taksi rotası duraktan durağa bellidir: kavşak ucunda rastgele uzatılmaz
      if (!short) return;
      if (v.id === followId && !v.chainTried) {
        // Takip edilen taksi durağa varınca yeni sefere kesintisiz çıkar
        v.chainTried = true;
        const trip = this.nextTaxiTrip(v.taxi.depotId);
        const { grid, intersections } = this.game.state;
        const last = path[path.length - 1];
        const start = trip?.path[0];
        const link = !start
          ? null
          : start.x === last.x && start.y === last.y
            ? [last]
            : findSmartRoadPath(grid, intersections, last, start, 1600);
        if (trip && link) {
          const head = path.slice(v.pathIdx).concat(link.slice(1));
          v.path = head.concat(trip.path.slice(1));
          v.pathIdx = 0;
          v.ownPath = true;
          this.assignTaxiTrip(v, v.taxi, trip, head.length - 1);
          return;
        }
      }
    }

    if (short && v.id === followId && !v.taxi && !v.chainTried && this.cachedTrips.length > 0) {
      // Takip edilen araç: hedefe varmadan yeni A* rotasını kesintisiz zincirle (kamera sıçraması yok)
      v.chainTried = true;
      const { grid, intersections } = this.game.state;
      const last = path[path.length - 1];
      const prevDest = v.destLabel;
      const attempts = Math.min(6, this.cachedTrips.length);
      for (let k = 0; k < attempts; k++) {
        const candidate = this.nextPooledTrip();
        if (!candidate) break;
        const goal = candidate.goal;
        if (goal.x === last.x && goal.y === last.y) continue;
        const chained = findSmartRoadPath(grid, intersections, last, goal, 1600);
        if (chained && chained.length >= 2) {
          v.path = path.slice(v.pathIdx).concat(chained.slice(1));
          v.pathIdx = 0;
          v.ownPath = true;
          v.originLabel = prevDest || candidate.originLabel;
          v.destLabel = candidate.destLabel;
          v.metaRoute = false;
          return;
        }
      }
    }

    // A* rotaları hazırsa takip edilmeyen araçlar rotanın sonunda varış yapar (sonra yeni yolculuğa doğar)
    if (v.id !== followId && (v.taxi || this.cachedTrips.length > 0)) return;
    if (!v.ownPath) {
      v.path = path.slice(v.pathIdx);
      v.pathIdx = 0;
      v.ownPath = true;
    }
    // Kendi rotası olan araç: yol kenarı dolaşımıyla yerinde uzat
    const own = v.path as SmartPathNode[];
    if (v.pathIdx > 48) {
      own.splice(0, v.pathIdx);
      v.pathIdx = 0;
    }
    let guard = 0;
    while ((own.length - v.pathIdx < 3 || openEnd(own)) && guard++ < 14) {
      const last = own[own.length - 1];
      const prev = own.length >= 2 ? own[own.length - 2] : null;
      const nxt = this.pickNextRoadNeighbor(last.x, last.y, prev ? prev.x : -1, prev ? prev.y : -1);
      if (!nxt) break;
      own.push({ x: nxt.x, y: nxt.y });
    }
  }

  /** Rotada bir sonraki kenara geç; geçersiz yol varsa false döner. */
  private advanceVehicleEdge(v: VehicleAgent): boolean {
    const path = v.path;
    if (!path || v.pathIdx + 2 >= path.length) return false;
    const { w, road } = this.game.state.grid;
    const a = path[v.pathIdx + 1];
    const b = path[v.pathIdx + 2];
    const dir = trafficDirOf(b.x - a.x, b.y - a.y);
    if (dir < 0) return false;
    const aCell = a.y * w + a.x;
    const bCell = b.y * w + b.x;
    if (road[aCell] === 0 || road[bCell] === 0) return false;
    v.pathIdx++;
    v.prevDir = v.dirCode;
    v.prevSlot = v.slot;
    v.gx = a.x;
    v.gy = a.y;
    v.nextGx = b.x;
    v.nextGy = b.y;
    v.dirCode = dir;
    v.slot = this.edgeSlot(aCell, bCell, v.id);
    v.chainTried = false;
    return true;
  }

  private resolveVehicleSprite(kind: VehicleKind, dir: VehicleDir, id: number): { key: string; flipX: boolean } {
    const dirKey = `veh_${kind}_${dir}`;
    if (hasLoadedTexture(dirKey)) {
      return { key: dirKey, flipX: false };
    }
    const fallback =
      kind === 'car' || kind === 'taxi'
        ? id % 2 === 0
          ? 'veh_car_blue'
          : 'veh_car_red'
        : kind === 'bus'
          ? 'veh_bus'
          : kind === 'truck'
            ? 'veh_truck'
            : kind === 'firetruck'
              ? 'veh_firetruck'
              : kind === 'ambulance'
                ? 'veh_ambulance'
                : 'veh_tram';
    // Yedek tekil araç dokuları SE (sağ-aşağı \) eksenindedir: SW ve NE (/ ekseni) için yatay aynala!
    const flipX = dir === 'sw' || dir === 'ne';
    return { key: fallback, flipX };
  }

  private pickNextRoadNeighbor(
    gx: number,
    gy: number,
    prevGx: number,
    prevGy: number,
  ): { x: number; y: number } | null {
    const { w, h, road, roadDir } = this.game.state.grid;
    const curIdx = gy * w + gx;
    const curCode = road[curIdx];
    const isOneWay =
      curCode === ROAD_TYPE_TO_CODE.road_2l_oneway || curCode === ROAD_TYPE_TO_CODE.highway_ramp;
    const forcedDir = roadDir[curIdx] & 3;

    const dirs: ReadonlyArray<[number, number, number]> = [
      [1, 0, 0],
      [0, 1, 1],
      [-1, 0, 2],
      [0, -1, 3],
    ];

    const forward: Array<{ x: number; y: number }> = [];
    const fallback: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < dirs.length; i++) {
      const [dx, dy, dCode] = dirs[i];
      if (isOneWay && dCode !== forcedDir) continue;
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (road[ny * w + nx] === 0) continue;
      // Kot farkındalığı: viyadük yanındaki zemin yoluna atlama yok; katlı geçitte katman değiştirme yok
      if (!roadStepLinked(this.game.state.grid, curIdx, ny * w + nx, dCode & 1)) continue;
      if (prevGx >= 0 && hasRoadCrossing(this.game.state.grid, curIdx) && (prevGx !== gx ? 0 : 1) !== (dCode & 1)) continue;

      if (nx === prevGx && ny === prevGy) {
        fallback.push({ x: nx, y: ny });
      } else {
        forward.push({ x: nx, y: ny });
      }
    }

    if (forward.length > 0) {
      return forward[Math.floor(Math.random() * forward.length)];
    }
    if (fallback.length > 0) {
      return fallback[0];
    }
    return null;
  }

  private spawnVehicle(): VehicleAgent | null {
    if (this.roadCells.length === 0) return null;
    const id = this.nextVehicleId++;
    const kind: VehicleKind = 'car';
    const sp = new Sprite(Texture.EMPTY);
    sp.anchor.set(0.5, 0.82);
    sp.visible = false;
    this.vehiclesLayer.addChild(sp);
    const meta = buildVehicleMeta(id, kind);
    const v: VehicleAgent = {
      id,
      kind,
      gx: 0,
      gy: 0,
      nextGx: 0,
      nextGy: 0,
      curGx: -100,
      curGy: -100,
      t: 0,
      speed: this.vehicleSpeedForKind(kind),
      speedKmh: 0,
      dir: 'se',
      sprite: sp,
      texKey: '',
      lastFlipX: false,
      screenX: 0,
      screenY: 0,
      visible: false,
      citizenName: meta.citizenName,
      roleLabel: meta.roleLabel,
      originLabel: meta.originLabel,
      destLabel: meta.destLabel,
      metaRoute: true,
      path: null,
      pathIdx: 0,
      ownPath: false,
      dirCode: 0,
      prevDir: -1,
      nextDir: -1,
      slot: 0,
      prevSlot: 0,
      nextSlot: 0,
      vel: 0,
      halfLen: this.vehicleHalfLen(kind),
      waitTime: 0,
      grantedPrev: false,
      stuckTime: 0,
      endT: 2,
      parked: true,
      spawnRandom: true,
      fadeIn: 0,
      fadeOut: 0,
      detourIn: 0,
      chainTried: false,
    };
    return v;
  }

  private deltaToDir(dx: number, dy: number): VehicleDir {
    if (Math.abs(dx) >= Math.abs(dy)) {
      return dx >= 0 ? 'se' : 'nw';
    }
    return dy >= 0 ? 'sw' : 'ne';
  }

  private updateVehicles(dt: number, visBounds: ModernWorldBounds): void {
    const roadCount = this.roadCells.length;
    if (roadCount < 2) {
      this.clearVehicles();
      this.cachedTrips = [];
      return;
    }

    const popFactor = Math.floor(this.game.state.pop / 42);
    // Araçlar artık üst üste binmediği için yol başına yoğunluk kavşak kapasitesine göre biraz düşük tutulur
    const roadCap = Math.min(MAX_VISIBLE_VEHICLE_SPRITES, Math.max(18, Math.floor(roadCount * 0.34)));
    this.refreshTaxiTargets(dt);
    const targetCount =
      Math.max(6, Math.round(clamp(18 + popFactor, 18, roadCap) * this.quality.vehicles)) + this.taxiTargetTotal;

    this.refreshJunctionMask();
    this.refreshCityTripsIfNeeded(targetCount);

    while (this.vehicles.length < targetCount) {
      const v = this.spawnVehicle();
      if (!v) break;
      this.vehicles.push(v);
    }
    while (this.vehicles.length > targetCount) {
      // Takip edilen aracı küçültme sırasında koru
      let popIdx = this.vehicles.length - 1;
      if (this.followedVehicleId !== null && this.vehicles[popIdx].id === this.followedVehicleId && popIdx > 0) {
        const tmp = this.vehicles[popIdx];
        this.vehicles[popIdx] = this.vehicles[popIdx - 1];
        this.vehicles[popIdx - 1] = tmp;
      }
      const v = this.vehicles.pop();
      if (v) v.sprite.destroy();
    }

    this.syncTaxiDuties();

    const grid = this.game.state.grid;
    const { w, road, traffic } = grid;
    const roadElev = getGridRoadElev(grid);
    const pipeView = this.isPipeViewActive();
    const simPaused = this.game.state.paused || this.game.state.speed === 0;
    const speedMult = simPaused
      ? 0
      : this.game.state.speed === 3
        ? 1.75
        : this.game.state.speed === 2
          ? 1.35
          : 1.0;
    const simDt = Math.min(0.1, dt) * speedMult;
    this.trafficClock += simDt;
    this.trafficWorld.width = w;
    this.signalCacheTimer += dt;
    if (this.signalCacheTimer > 2) {
      this.signalCacheTimer = 0;
      this.signalGreenCache.clear();
    }
    const visMinX = visBounds.minX;
    const visMaxX = visBounds.maxX;
    const visMinY = visBounds.minY;
    const visMaxY = visBounds.maxY;
    const followId = this.followedVehicleId;
    const buildingTint = this.effectiveBuildingTint;
    const vehicles = this.vehicles;
    const n = vehicles.length;

    // 0) Yola çıkmayı bekleyen otobüs ve tramvaylar
    this.transitTraffic.place(this.trafficPlanAgents, dt);

    // 1) Park halindeki araçları (yeni doğan / varmış) çakışmasız konumlara yerleştir (kare başına sınırlı)
    let placeBudget = 6;
    for (let i = 0; i < n && placeBudget > 0; i++) {
      const v = vehicles[i];
      if (!v.parked) continue;
      placeBudget--;
      this.placeVehicle(v, v.spawnRandom);
    }

    // 2) Rota doğrulama + ileri-bakış + planlayıcı girdisi
    const total = n + this.transitTraffic.movers.length;
    if (this.trafficPlanOut.free.length < total) {
      this.trafficPlanOut = createTrafficPlanOutput(Math.max(total, 64) + 32);
    }
    const agents = this.trafficPlanAgents;
    while (agents.length < n) {
      agents.push({
        id: 0,
        active: false,
        from: 0,
        to: 0,
        dir: 0,
        nextDir: -1,
        prevDir: -1,
        slot: 0,
        nextSlot: 0,
        t: 0,
        halfLen: 0.2,
        speed: 0,
        waitTime: 0,
        grantedPrev: false,
        endT: 2,
        ahead: [],
      });
    }
    agents.length = total;
    for (let i = 0; i < n; i++) {
      const v = vehicles[i];
      const ag = agents[i];
      ag.holdT = undefined;
      ag.stopIn = undefined;
      if (!v.parked) {
        const fromCell = v.gy * w + v.gx;
        const toCell = v.nextGy * w + v.nextGx;
        if (road[fromCell] === 0 || road[toCell] === 0 || !v.path) {
          // Yol yıkıldı / rota bozuldu: aracı park et, sonraki karede yeniden yerleştir
          this.parkVehicle(v, true);
        } else {
          this.ensureVehicleLookahead(v, followId);
          const path = v.path;
          const nn = path.length > v.pathIdx + 2 ? path[v.pathIdx + 2] : null;
          v.nextDir = nn ? trafficDirOf(nn.x - v.nextGx, nn.y - v.nextGy) : -1;
          v.nextSlot = nn ? this.edgeSlot(toCell, nn.y * w + nn.x, v.id) : v.slot;
          v.endT = v.nextDir < 0 ? trafficEndT(this.trafficWorld, toCell, v.halfLen) : 2;
          if (v.t >= v.endT) {
            this.parkVehicle(v, false);
          }
        }
      }
      ag.active = !v.parked;
      if (!ag.active) continue;
      ag.id = v.id;
      ag.from = v.gy * w + v.gx;
      ag.to = v.nextGy * w + v.nextGx;
      ag.dir = v.dirCode;
      ag.nextDir = v.nextDir;
      ag.prevDir = v.prevDir;
      ag.slot = v.slot;
      ag.nextSlot = v.nextSlot;
      ag.t = v.t;
      ag.halfLen = v.halfLen;
      ag.speed = v.vel;
      ag.waitTime = v.waitTime;
      ag.grantedPrev = v.grantedPrev;
      ag.endT = v.endT;
      fillTrafficAhead(this.trafficWorld, v.path as SmartPathNode[], v.pathIdx, ag.ahead as number[]);
    }

    // 3) Şerit kovalı araç takibi + kavşak dur çizgisi / geçiş hakkı planı (O(n log n))
    const plan = this.trafficPlanOut;
    this.transitTraffic.fill(agents, n);
    this.trafficPlanner.plan(agents, this.trafficWorld, plan);
    this.transitTraffic.advance(agents, n, plan, simDt);

    const step = this.trafficStep;
    const pose = this.trafficPose;
    const tw = this.trafficWorld;
    const ringLeg = this.trafficRingLeg;
    let visibleSpritesDrawn = 0;

    for (let i = 0; i < n; i++) {
      const v = vehicles[i];
      if (v.parked) continue;

      const rc = road[v.gy * w + v.gx];
      const rt = ROAD_CODE_TO_TYPE[rc];
      const baseRoadKmh = rt ? ROAD_CATALOG[rt].speed : 45;
      const congestionSlowdown = 1 - (traffic[v.gy * w + v.gx] / 255) * 0.25;
      const nominal = v.speed * (baseRoadKmh / 50) * congestionSlowdown;

      if (simDt > 0) {
        const turningAhead = v.nextDir >= 0 && v.nextDir !== v.dirCode && v.t > 0.3;
        const turningNow = v.prevDir >= 0 && v.prevDir !== v.dirCode && v.t < TRAFFIC_TURN_RADIUS;
        const onRing =
          (v.t < ROUNDABOUT_ZONE && v.prevDir >= 0 && tw.isRoundabout?.(agents[i].from)) ||
          (v.t > 0.3 && v.nextDir >= 0 && tw.isRoundabout?.(agents[i].to));
        const desired = nominal * (turningAhead || turningNow || onRing ? 0.65 : 1);
        stepTrafficSpeed(v.vel, desired, plan.free[i], simDt, step);
        v.vel = step.speed;
        v.t = trafficAdvanceT(tw, agents[i], step.advance);

        // Bekleme süresi (kavşak önceliği) ve durma sayacı
        if (plan.requesting[i] && !plan.granted[i]) v.waitTime += simDt;
        else if (plan.committed[i] || !plan.requesting[i]) v.waitTime = 0;
        v.grantedPrev = plan.granted[i] === 1 || plan.committed[i] === 1;
        v.stuckTime = v.vel < 0.03 ? v.stuckTime + simDt : 0;

        if (v.t >= v.endT) {
          this.parkVehicle(v, false);
          continue;
        }
        // Hedefinin önü dolu: varmış say, yavaşça kaybolsun
        if (v.fadeOut === 0 && trafficArrived(v, v.stuckTime)) v.fadeOut = 1;
        // Çıkışı uzun süre dolu: silmek yerine yeri olan başka bir çıkıştan dolaştır
        if (v.detourIn > 0) v.detourIn -= simDt;
        else if (plan.roomDirs[i]) {
          v.detourIn = 3;
          const { grid: dg, intersections } = this.game.state;
          const route = v.path as SmartPathNode[];
          let detour: SmartPathNode[] | null = null;
          if (v.taxi) {
            const r = planTaxiDetour(dg, intersections, { path: route, ...v.taxi }, v.pathIdx, plan.roomDirs[i], v.id);
            if (r) {
              detour = r.path;
              v.taxi.pickupIdx = r.pickupIdx;
              v.taxi.dropIdx = r.dropIdx;
            }
          } else {
            detour = planTrafficDetour(dg, intersections, route, v.pathIdx, plan.roomDirs[i], v.id);
          }
          if (detour) {
            v.path = detour;
            v.pathIdx = 0;
            v.ownPath = true;
          }
        }
        let broken = false;
        while (v.t >= 1) {
          if (!this.advanceVehicleEdge(v)) {
            broken = true;
            break;
          }
          v.t -= 1;
          const path = v.path as SmartPathNode[];
          const nn = path.length > v.pathIdx + 2 ? path[v.pathIdx + 2] : null;
          v.nextDir = nn ? trafficDirOf(nn.x - v.nextGx, nn.y - v.nextGy) : -1;
          v.nextSlot = nn ? this.edgeSlot(v.nextGy * w + v.nextGx, nn.y * w + nn.x, v.id) : v.slot;
        }
        if (broken) {
          this.parkVehicle(v, v.id === followId);
          continue;
        }
      }
      if (v.fadeIn < 1) v.fadeIn = Math.min(1, v.fadeIn + dt * 3.2);
      if (v.fadeOut > 0) {
        v.fadeOut = Math.max(0, v.fadeOut - dt * 2.5);
        if (v.fadeOut <= 0.001) {
          this.parkVehicle(v, false);
          continue;
        }
      }

      // Sağ şerit pozu + dönüşlerde Bezier yay (kayarak değil, gerçek dönüş çizer)
      const fromCell = v.gy * w + v.gx;
      const toCell = v.nextGy * w + v.nextGx;
      const laneA = this.vehicleLaneDist(road[fromCell], v.slot);
      const laneB = this.vehicleLaneDist(road[toCell], v.slot);
      const lanePrev = this.vehicleLaneDist(road[fromCell], v.prevSlot);
      const laneNext = this.vehicleLaneDist(road[toCell], v.nextSlot);
      ringLeg.id = v.id;
      ringLeg.from = fromCell;
      ringLeg.to = toCell;
      ringLeg.dir = v.dirCode;
      ringLeg.nextDir = v.nextDir;
      ringLeg.prevDir = v.prevDir;
      ringLeg.slot = v.slot;
      ringLeg.nextSlot = v.nextSlot;
      ringLeg.t = v.t;
      if (!trafficRoundaboutPose(tw, ringLeg, v.gx, v.gy, pose)) {
        trafficVehiclePose(v.gx, v.gy, v.dirCode, v.t, v.prevDir, v.nextDir, lanePrev, laneA, laneB, laneNext, pose);
      }
      const fx = pose.x;
      const fy = pose.y;

      let liftPx = 0;
      let inTunnel = false;
      if (roadElev) {
        // Kot farkındalıklı yükseklik: köprü/viyadük tabliyesi, tünel ve katlı geçit altı (üst tabliye örter)
        vehicleRoadLift(grid, fromCell, toCell, v.t, this.vehicleLiftScratch, fx, fy);
        liftPx = this.vehicleLiftScratch.liftPx;
        inTunnel = this.vehicleLiftScratch.inTunnel;
      }
      const sx = isoX(fx, fy);
      const sy = isoY(fx, fy) - liftPx;
      v.curGx = fx;
      v.curGy = fy;
      v.screenX = sx;
      v.screenY = sy;
      // Sprite yönü yol teğetinden: dönüş yayının ortasında yeni yöne geçer
      v.dir = this.deltaToDir(pose.hx, pose.hy);

      const isFollowed = v.id === followId;
      const withinCap = isFollowed || visibleSpritesDrawn < MAX_VISIBLE_VEHICLE_SPRITES;
      const onScreen =
        !pipeView &&
        !inTunnel &&
        withinCap &&
        sx >= visMinX &&
        sx <= visMaxX &&
        sy >= visMinY &&
        sy <= visMaxY;
      v.visible = onScreen;

      if (onScreen || isFollowed) {
        const kindKmhFactor =
          v.kind === 'ambulance' || v.kind === 'firetruck'
            ? 1.15
            : v.kind === 'bus'
              ? 0.78
              : v.kind === 'truck'
                ? 0.84
                : 0.94;
        const ratio = nominal > 0.01 ? v.vel / nominal : 0;
        v.speedKmh = speedMult > 0 ? Math.round(clamp(baseRoadKmh * kindKmhFactor * ratio, 0, 110)) : 0;
      }

      // Görünüm dışı veya 160 görünür sprite tavanı üstündeki araçlarda sprite güncellemesini tamamen atla!
      if (!onScreen) {
        if (v.sprite.visible) v.sprite.visible = false;
        continue;
      }
      visibleSpritesDrawn++;

      const resolved = this.resolveVehicleSprite(v.kind, v.dir, v.id);
      let texOrFlipChanged = v.lastFlipX !== resolved.flipX;
      if (v.texKey !== resolved.key && hasLoadedTexture(resolved.key)) {
        v.texKey = resolved.key;
        v.sprite.texture = getModernTex(resolved.key);
        texOrFlipChanged = true;
      }

      const sp = v.sprite;
      if (hasLoadedTexture(v.texKey) && sp.texture.width > 2) {
        if (texOrFlipChanged || !sp.visible) {
          v.lastFlipX = resolved.flipX;
          const sc = this.vehicleSpriteWidth(v.kind) / sp.texture.width;
          sp.scale.set(resolved.flipX ? -sc : sc, sc);
        }
        sp.position.set(sx, sy + 1.6);
        sp.zIndex = sy;
        if (sp.tint !== buildingTint) sp.tint = buildingTint;
        let alpha = v.fadeOut > 0 ? Math.min(v.fadeIn, v.fadeOut) : v.fadeIn;
        if (v.endT < 1) alpha = Math.min(alpha, clamp((v.endT - v.t) / 0.22, 0, 1));
        if (sp.alpha !== alpha) sp.alpha = alpha;
        if (!sp.visible) sp.visible = true;
      } else if (sp.visible) {
        sp.visible = false;
      }
    }
  }


  // --- 6B. Kaldırımda Yürüyen Canlı Yayalar / Vatandaşlar (Paylaşılan 16×16 Doku, 1 Batched Draw Call, ≤140) ---

  private nextPedestrianRand(): number {
    let s = this.pedestrianRngState | 0;
    if (s === 0) s = 133791;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.pedestrianRngState = s >>> 0;
    return (this.pedestrianRngState >>> 0) / 4294967296;
  }

  private isWalkableSidewalkCell(
    grid: ModernGrid,
    roadElev: Uint8Array | undefined,
    gx: number,
    gy: number,
  ): boolean {
    if (gx < 0 || gy < 0 || gx >= grid.w || gy >= grid.h) return false;
    const idx = gy * grid.w + gx;
    const rc = grid.road[idx];
    if (rc === 0) return false;
    if (roadElev && roadElev[idx] !== 0) return false;
    if (rc === ROAD_TYPE_TO_CODE.highway || rc === ROAD_TYPE_TO_CODE.highway_ramp) return false;
    return true;
  }

  private sidewalkOffsetForRoad(roadCode: number): number {
    const st = getRoadStyle(roadCode);
    // Tam taş kaldırım şeridinin ortası (asfalt dışında, kaldırım bordürünün içinde!)
    return (st.asphaltHalf + st.curbHalf) * 0.5;
  }

  private pickNextWalkableNeighbor(
    grid: ModernGrid,
    roadElev: Uint8Array | undefined,
    gx: number,
    gy: number,
    prevGx: number,
    prevGy: number,
  ): { x: number; y: number; degree: number } | null {
    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ];
    let deg = 0;
    let fwdCount = 0;
    let f0x = 0, f0y = 0;
    let f1x = 0, f1y = 0;
    let f2x = 0, f2y = 0;
    let backX = -1, backY = -1;

    for (let i = 0; i < 4; i++) {
      const nx = gx + dirs[i][0];
      const ny = gy + dirs[i][1];
      if (!this.isWalkableSidewalkCell(grid, roadElev, nx, ny)) continue;
      deg++;
      if (nx === prevGx && ny === prevGy) {
        backX = nx;
        backY = ny;
      } else {
        if (fwdCount === 0) {
          f0x = nx;
          f0y = ny;
        } else if (fwdCount === 1) {
          f1x = nx;
          f1y = ny;
        } else {
          f2x = nx;
          f2y = ny;
        }
        fwdCount++;
      }
    }

    if (fwdCount > 0) {
      const pick = Math.floor(this.nextPedestrianRand() * fwdCount);
      const tx = pick === 0 ? f0x : pick === 1 ? f1x : f2x;
      const ty = pick === 0 ? f0y : pick === 1 ? f1y : f2y;
      return { x: tx, y: ty, degree: deg };
    }
    if (backX >= 0) {
      return { x: backX, y: backY, degree: deg };
    }
    return null;
  }

  private rebuildPedestrianSpawnPool(): void {
    const grid = this.game.state.grid;
    const { w } = grid;
    const roadElev = getGridRoadElev(grid);
    const buildings = this.game.state.buildings;
    const ext = this.game.state as unknown as RuntimeStateExt;
    const transitLines = ext.transitLines;
    const hubCells = ext.transitTransfers?.hubCells;
    const sig = `${this.lastRoadGridHash}|${buildings.length}|${transitLines?.length ?? 0}|${hubCells?.length ?? 0}`;
    if (sig === this.lastPedestrianSpawnSig && this.pedestrianSpawnPool.length > 0) {
      return;
    }
    this.lastPedestrianSpawnSig = sig;

    const bonusMap = new Map<number, number>();
    const addBonus = (gx: number, gy: number, amt: number) => {
      if (!this.isWalkableSidewalkCell(grid, roadElev, gx, gy)) return;
      const idx = gy * w + gx;
      bonusMap.set(idx, Math.min(7, (bonusMap.get(idx) ?? 0) + amt));
    };

    // Konut, ticaret, ofis, park ve kamu binalarının çevresindeki kaldırımlara yaya yoğunluğu ağırlığı ver
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.construction < 1) continue;
      const def = BUILDING_CATALOG[b.defId];
      let bonus = 0;
      if (
        b.defId === 'city_park' ||
        b.defId === 'park_plaza' ||
        b.defId === 'sports_park' ||
        b.defId === 'botanical_garden' ||
        def?.category === 'park'
      ) {
        bonus = 4;
      } else if (b.zone === 'com_low' || b.zone === 'com_high' || b.zone === 'office') {
        bonus = 4;
      } else if (b.zone === 'res_low' || b.zone === 'res_high') {
        bonus = 3;
      } else if (def && (def.category === 'education' || def.category === 'health' || def.category === 'transit')) {
        bonus = def.category === 'transit' ? 4 : 2;
      }
      if (bonus <= 0) continue;

      const x0 = b.x - 1;
      const x1 = b.x + b.w;
      const y0 = b.y - 1;
      const y1 = b.y + b.h;
      for (let x = x0; x <= x1; x++) {
        addBonus(x, y0, bonus);
        addBonus(x, y1, bonus);
      }
      for (let y = y0 + 1; y < y1; y++) {
        addBonus(x0, y, bonus);
        addBonus(x1, y, bonus);
      }
    }

    // Toplu taşıma durakları & aktarma merkezleri çevresinde yüksek yaya hareketliliği
    if (transitLines) {
      for (let li = 0; li < transitLines.length; li++) {
        const stops = transitLines[li].stops;
        for (let si = 0; si < stops.length; si++) {
          const s = stops[si];
          for (let oy = -1; oy <= 1; oy++) {
            for (let ox = -1; ox <= 1; ox++) {
              addBonus(s.x + ox, s.y + oy, ox === 0 && oy === 0 ? 5 : 3);
            }
          }
        }
      }
    }
    if (hubCells) {
      for (let hi = 0; hi < hubCells.length; hi++) {
        const hub = hubCells[hi];
        for (let oy = -1; oy <= 1; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            addBonus(hub.x + ox, hub.y + oy, 5);
          }
        }
      }
    }

    const pool: number[] = [];
    for (let i = 0; i < this.roadCells.length; i++) {
      const idx = this.roadCells[i];
      const gx = idx % w;
      const gy = (idx - gx) / w;
      if (!this.isWalkableSidewalkCell(grid, roadElev, gx, gy)) continue;
      const hasWalkableNeighbor =
        this.isWalkableSidewalkCell(grid, roadElev, gx + 1, gy) ||
        this.isWalkableSidewalkCell(grid, roadElev, gx - 1, gy) ||
        this.isWalkableSidewalkCell(grid, roadElev, gx, gy + 1) ||
        this.isWalkableSidewalkCell(grid, roadElev, gx, gy - 1);
      if (!hasWalkableNeighbor) continue;
      const weight = 1 + (bonusMap.get(idx) ?? 0);
      for (let k = 0; k < weight; k++) {
        pool.push(idx);
      }
    }
    this.pedestrianSpawnPool = pool;
  }

  private spawnPedestrian(): PedestrianAgent | null {
    const poolLen = this.pedestrianSpawnPool.length;
    if (poolLen === 0) return null;
    const grid = this.game.state.grid;
    const roadElev = getGridRoadElev(grid);
    const { w, road } = grid;

    const cellIdx = this.pedestrianSpawnPool[Math.floor(this.nextPedestrianRand() * poolLen)];
    const gx = cellIdx % w;
    const gy = (cellIdx - gx) / w;
    const nxt = this.pickNextWalkableNeighbor(grid, roadElev, gx, gy, -1, -1);
    if (!nxt) return null;

    const side: 1 | -1 = this.nextPedestrianRand() < 0.5 ? 1 : -1;
    const dx = nxt.x - gx;
    const dy = nxt.y - gy;
    const swOff = this.sidewalkOffsetForRoad(road[cellIdx]);
    const tint = PEDESTRIAN_TINTS[Math.floor(this.nextPedestrianRand() * PEDESTRIAN_TINTS.length)];

    return {
      gx,
      gy,
      nextGx: nxt.x,
      nextGy: nxt.y,
      t: this.nextPedestrianRand(),
      speed: 0.3 + this.nextPedestrianRand() * 0.18,
      side,
      crossing: false,
      crossStartGx: 0,
      crossStartGy: 0,
      crossEndGx: 0,
      crossEndGy: 0,
      curSideGx: -dy * swOff * side,
      curSideGy: dx * swOff * side,
      tint,
      scale: 0.52 + this.nextPedestrianRand() * 0.1,
      bobPhase: this.nextPedestrianRand() * Math.PI * 2,
    };
  }

  private updatePedestrians(dt: number, visBounds: ModernWorldBounds): void {
    if (this.isPipeViewActive()) {
      if (this.pedestrianLayer.visible) this.pedestrianLayer.visible = false;
      return;
    }
    if (this.dirtyPedestrianSpawn) {
      this.dirtyPedestrianSpawn = false;
      this.rebuildPedestrianSpawnPool();
    }

    const poolLen = this.pedestrianSpawnPool.length;
    if (poolLen === 0) {
      if (this.pedestrians.length > 0) this.pedestrians = [];
      if (this.pedestrianLayer.visible) this.pedestrianLayer.visible = false;
      return;
    }

    const pedTex = getSharedPedestrianTexture();
    if (pedTex === Texture.EMPTY) {
      if (this.pedestrianLayer.visible) this.pedestrianLayer.visible = false;
      return;
    }

    // Nüfusa orantılı hedef yaya sayısı (gece saatlerinde belirgin azalır, yağışta hafif düşer)
    const pop = this.game.state.pop;
    const nightScale = 1 - this.daylight.night * 0.72;
    const weatherScale =
      this.effectiveWeather === 'rain' || this.effectiveWeather === 'snow' ? 0.74 : 1.0;
    const baseTarget =
      pop > 0
        ? clamp(Math.round(8 + pop / 14), 8, 165)
        : Math.min(8, Math.floor(this.game.state.buildings.length * 1.5));
    const targetCount = clamp(
      Math.round(baseTarget * nightScale * weatherScale * this.quality.pedestrians),
      0,
      Math.min(165, poolLen * 2),
    );

    while (this.pedestrians.length < targetCount) {
      const p = this.spawnPedestrian();
      if (!p) break;
      this.pedestrians.push(p);
    }
    if (this.pedestrians.length > targetCount) {
      this.pedestrians.length = targetCount;
    }

    const grid = this.game.state.grid;
    const { w, road } = grid;
    const roadElev = getGridRoadElev(grid);
    const simPaused = this.game.state.paused || this.game.state.speed === 0;
    const speedMult = simPaused
      ? 0
      : this.game.state.speed === 3
        ? 1.75
        : this.game.state.speed === 2
          ? 1.35
          : 1.0;

    const visMinX = visBounds.minX;
    const visMaxX = visBounds.maxX;
    const visMinY = visBounds.minY;
    const visMaxY = visBounds.maxY;
    const buildingTint = this.effectiveBuildingTint;
    const sideLerp = speedMult > 0 ? 1 - Math.exp(-dt * 8.5 * speedMult) : 1;
    let visibleUsed = 0;

    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (
        !this.isWalkableSidewalkCell(grid, roadElev, p.gx, p.gy) ||
        (!p.crossing && !this.isWalkableSidewalkCell(grid, roadElev, p.nextGx, p.nextGy))
      ) {
        const respawn = this.spawnPedestrian();
        if (!respawn) continue;
        this.pedestrians[i] = respawn;
        continue;
      }

      let fx: number;
      let fy: number;

      if (p.crossing) {
        let finishedCross = false;
        if (speedMult > 0) {
          p.t += dt * p.speed * 1.28 * speedMult;
          if (p.t >= 1) {
            finishedCross = true;
            p.crossing = false;
            p.t = 0;
            p.side = p.side === 1 ? -1 : 1;
            const nxt = this.pickNextWalkableNeighbor(grid, roadElev, p.gx, p.gy, -1, -1);
            if (nxt) {
              p.nextGx = nxt.x;
              p.nextGy = nxt.y;
              p.curSideGx = p.crossEndGx - (p.gx + 0.5);
              p.curSideGy = p.crossEndGy - (p.gy + 0.5);
            } else {
              const respawn = this.spawnPedestrian();
              if (respawn) this.pedestrians[i] = respawn;
              continue;
            }
          }
        }
        const ct = finishedCross ? 1 : clamp(p.t, 0, 1);
        fx = p.crossStartGx + (p.crossEndGx - p.crossStartGx) * ct;
        fy = p.crossStartGy + (p.crossEndGy - p.crossStartGy) * ct;
      } else {
        if (speedMult > 0) {
          p.t += dt * p.speed * speedMult;
          if (p.t >= 1) {
            p.t -= 1;
            if (p.t > 0.95) p.t = 0;
            const prevGx = p.gx;
            const prevGy = p.gy;
            p.gx = p.nextGx;
            p.gy = p.nextGy;

            const nxt = this.pickNextWalkableNeighbor(grid, roadElev, p.gx, p.gy, prevGx, prevGy);
            if (!nxt) {
              const respawn = this.spawnPedestrian();
              if (respawn) this.pedestrians[i] = respawn;
              continue;
            }

            // Kavşak yaya geçidi (derece >= 3): zebra şeridinden (0.11 / 0.89) karşı kaldırıma geç!
            if (nxt.degree >= 3 && this.nextPedestrianRand() < 0.34) {
              const arrDx = prevGx - p.gx;
              const arrDy = prevGy - p.gy;
              const swOff = this.sidewalkOffsetForRoad(road[p.gy * w + p.gx]);
              // Zebra çizgisi kavşağa giriş kolunun 0.11 veya 0.89 hizasında yer alır
              const lineCx = p.gx + 0.5 + arrDx * 0.39;
              const lineCy = p.gy + 0.5 + arrDy * 0.39;
              const perpX = arrDy; // Giriş eksenine dik (kaldırımdan kaldırıma!)
              const perpY = -arrDx;
              p.crossing = true;
              p.t = 0;
              p.crossStartGx = lineCx + perpX * swOff * p.side;
              p.crossStartGy = lineCy + perpY * swOff * p.side;
              p.crossEndGx = lineCx - perpX * swOff * p.side;
              p.crossEndGy = lineCy - perpY * swOff * p.side;
              p.nextGx = nxt.x;
              p.nextGy = nxt.y;
            } else {
              p.nextGx = nxt.x;
              p.nextGy = nxt.y;
            }
          }
        }

        if (p.crossing) {
          fx = p.crossStartGx;
          fy = p.crossStartGy;
        } else {
          const dx = p.nextGx - p.gx;
          const dy = p.nextGy - p.gy;
          const swOff = this.sidewalkOffsetForRoad(road[p.gy * w + p.gx]);
          const targetSideGx = -dy * swOff * p.side;
          const targetSideGy = dx * swOff * p.side;
          p.curSideGx += (targetSideGx - p.curSideGx) * sideLerp;
          p.curSideGy += (targetSideGy - p.curSideGy) * sideLerp;
          fx = p.gx + 0.5 + dx * p.t + p.curSideGx;
          fy = p.gy + 0.5 + dy * p.t + p.curSideGy;
        }
      }

      if (visibleUsed >= MAX_VISIBLE_PEDESTRIANS) continue;
      const sx = isoX(fx, fy);
      const sy = isoY(fx, fy);
      if (sx < visMinX || sx > visMaxX || sy < visMinY || sy > visMaxY) continue;

      const sp = this.getPedestrianPoolSprite(visibleUsed++, pedTex);
      const bob = speedMult > 0 ? Math.abs(Math.sin(this.elapsed * (6.2 + p.speed * 3.8) + p.bobPhase)) * 1.15 : 0;
      sp.position.set(sx, sy - bob);
      sp.scale.set(p.scale, p.scale);
      sp.tint = buildingTint === 0xffffff ? p.tint : multiplyColor(p.tint, buildingTint);
      if (!sp.visible) sp.visible = true;
    }

    for (let i = visibleUsed; i < this.pedestrianPool.length; i++) {
      if (this.pedestrianPool[i].visible) this.pedestrianPool[i].visible = false;
    }
    this.pedestrianLayer.visible = visibleUsed > 0;
  }

  // --- Gece / Akşam Işıkları (Viewport Kırpılmış Statik Katman + Görünür Araç Farları) ---

  private isNightGridCovered(vis: GridRect): boolean {
    const c = this.cachedNightGrid;
    if (!c) return false;
    return vis.minX >= c.minX && vis.maxX <= c.maxX && vis.minY >= c.minY && vis.maxY <= c.maxY;
  }

  private updateNightLights(vis: GridRect): void {
    // Sokak lambası direkleri (gündüz de görünür) + statik gece ışıkları (pencere / vitrin / lamba havuzu)
    this.syncStreetLampPosts(vis);
    this.updateStaticNightLights(vis);
    this.updateAtmosphereOverlay();

    const strength = this.daylight.lightStrength;
    const nightFactor = Math.max(this.daylight.night, strength);
    const active = nightFactor >= 0.05 && strength >= 0.05 && !this.isPipeViewActive();

    if (!active) {
      if (this.vehicleLightsLayer.visible) {
        this.vehicleLightsLayer.visible = false;
      }
      return;
    }

    const atlas = getSharedNightLightAtlas();
    if (!atlas) {
      this.vehicleLightsLayer.visible = false;
      return;
    }

    // Araç ön farları + kırmızı arka stop ışıkları: tek paylaşılan parıltı atlası + pooled Sprite (1 draw call!)
    let used = 0;
    const maxLitVehicles = this.quality.headlights;
    let litVehCount = 0;
    const pushHeadlights = (screenX: number, screenY: number, dir: VehicleDir, braking = false) => {
      if (litVehCount >= maxLitVehicles) return;
      litVehCount++;
      let vx = 0;
      let vy = 0;
      if (dir === 'se') {
        vx = 1;
        vy = 0.5;
      } else if (dir === 'nw') {
        vx = -1;
        vy = -0.5;
      } else if (dir === 'sw') {
        vx = -1;
        vy = 0.5;
      } else {
        vx = 1;
        vy = -0.5;
      }
      // Araçlar %80 ölçekte: far/stop noktaları da gövdeye yakın
      const hx = screenX + vx * 6.4;
      const hy = screenY + vy * 6.4;
      const tx = screenX - vx * 5.6;
      const ty = screenY - vy * 5.6;

      // 1) Far huzmesi (beamTex)
      const beam = this.getVehicleLightPoolSprite(used++, atlas.headlightBeam);
      beam.anchor.set(0.06, 0.5);
      beam.position.set(hx, hy);
      beam.rotation = Math.atan2(vy, vx);
      beam.scale.set(0.27, 0.34);
      beam.tint = 0xfff3c4;
      beam.alpha = 0.36;
      if (!beam.visible) beam.visible = true;

      // 2) Ön beyaz far noktası (glow)
      const head = this.getVehicleLightPoolSprite(used++, atlas.glow);
      head.anchor.set(0.5, 0.5);
      head.position.set(hx, hy);
      head.rotation = 0;
      head.scale.set(0.09, 0.09);
      head.tint = 0xffffff;
      head.alpha = 0.85;
      if (!head.visible) head.visible = true;

      // 3) Kırmızı arka stop ışığı (glow)
      const tail = this.getVehicleLightPoolSprite(used++, atlas.glow);
      tail.anchor.set(0.5, 0.5);
      tail.position.set(tx, ty);
      tail.rotation = 0;
      tail.scale.set(braking ? 0.13 : 0.09, braking ? 0.13 : 0.09);
      tail.tint = 0xff3b4a;
      tail.alpha = braking ? 1 : 0.8;
      if (!tail.visible) tail.visible = true;
    };

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.visible || v.fadeIn < 0.3) continue;
      pushHeadlights(v.screenX, v.screenY, v.dir, v.vel < 0.25);
    }
    for (let i = 0; i < this.transitVehicles.length; i++) {
      const tv = this.transitVehicles[i];
      if (!tv.visible || tv.kind === 'ferry' || tv.kind === 'metro') continue;
      // Durakta bekleyen / yavaşlayan toplu taşıma aracı: stop lambası yanar
      pushHeadlights(tv.screenX, tv.screenY, tv.dir, tv.dwell > 0 || tv.speedKmh < 15);
    }

    for (let i = used; i < this.vehicleLightPool.length; i++) {
      if (this.vehicleLightPool[i].visible) this.vehicleLightPool[i].visible = false;
    }
    this.vehicleLightsLayer.alpha = strength;
    this.vehicleLightsLayer.visible = used > 0;
  }

  /** Sokak lambası yol tipi tablosu (yol koduna göre kaldırım kenarı, tek/çift taraf, refüj). */
  private readonly lampRoadInfo = (code: number): LampRoadInfo => {
    const st = getRoadStyle(code);
    const edge = clamp(st.curbHalf - 0.03, 0.3, 0.47);
    if (st.rt === 'highway') return { edge: st.asphaltHalf, bothSides: false, median: true, highway: true };
    if (st.rt === 'highway_ramp') return { edge, bothSides: false, median: false, highway: true };
    if (st.rt === 'road_6l' || st.rt === 'road_4l_tree') return { edge, bothSides: true, median: false, highway: false };
    return { edge, bothSides: false, median: false, highway: false };
  };

  /** Viyadük lambasının (gx, gy) noktasında zeminden yüksekliği; zemin lambasında 0. */
  private lampDeckLift(spot: LampSpot, gx = spot.gx, gy = spot.gy): number {
    if (!spot.elevated) return 0;
    const grid = this.game.state.grid;
    return deckField.surfaceZAt(grid, spot.cellY * grid.w + spot.cellX, gx, gy) - terrainField.zAt(gx, gy);
  }

  /**
   * Yollar boyunca düzenli aralıklı sokak lambası direkleri (gündüz de görünür). Direkler nesne katmanına
   * izometrik derinlik zIndex'iyle eklenir → önündeki binalar doğru örter. Yalnızca yol ağı değiştiğinde veya
   * kamera önbelleklenmiş dolgulu bölgenin dışına çıktığında yeniden dizilir (havuzlu, sıfır GC).
   */
  private syncStreetLampPosts(vis: GridRect): void {
    const hide = this.isPipeViewActive();
    const c = this.cachedLampGrid;
    const covered =
      !!c && vis.minX >= c.minX && vis.maxX <= c.maxX && vis.minY >= c.minY && vis.maxY <= c.maxY;
    const sig = `${this.lastRoadGridHash}|${deckField.version}|${terrainField.signature}|${hide ? 1 : 0}`;
    if (covered && sig === this.lastLampSig) return;
    this.lastLampSig = sig;

    const grid = this.game.state.grid;
    const { w, h } = grid;
    const pad = 10;
    const rect: GridRect = {
      minX: Math.max(0, vis.minX - pad),
      maxX: Math.min(w - 1, vis.maxX + pad),
      minY: Math.max(0, vis.minY - pad),
      maxY: Math.min(h - 1, vis.maxY + pad),
    };
    this.cachedLampGrid = rect;
    this.lampVersion++;
    this.dirtyNightLights = true;

    const tex = getLampPostTextures();
    if (hide || !tex) {
      this.lampSpotCount = 0;
      for (let i = 0; i < this.lampPostPool.length; i++) {
        if (this.lampPostPool[i].visible) this.lampPostPool[i].visible = false;
      }
      return;
    }

    const MAX_LAMPS = 1600;
    this.lampSpotCount = planStreetLamps(
      grid.road,
      getGridRoadElev(grid),
      w,
      h,
      rect.minX,
      rect.maxX,
      rect.minY,
      rect.maxY,
      this.lampRoadInfo,
      this.lampSpots,
      MAX_LAMPS,
    );
    // Katlı geçit karosunda alttaki yolun lambaları üst tabliyeyi delmesin
    const lampRoadX = (grid as { roadX?: Uint8Array }).roadX;
    if (lampRoadX) {
      let kept = 0;
      for (let i = 0; i < this.lampSpotCount; i++) {
        const sp = this.lampSpots[i];
        if (lampRoadX[sp.cellY * w + sp.cellX] > 0) continue;
        if (kept !== i) {
          const tmp = this.lampSpots[kept];
          this.lampSpots[kept] = sp;
          this.lampSpots[i] = tmp;
        }
        kept++;
      }
      this.lampSpotCount = kept;
    }

    let structureChanged = false;
    for (let i = 0; i < this.lampSpotCount; i++) {
      const spot = this.lampSpots[i];
      let sp = this.lampPostPool[i];
      if (!sp) {
        sp = new Sprite(tex.street);
        this.objectsLayer.addChild(sp);
        this.lampPostPool.push(sp);
        structureChanged = true;
      }
      const ptex = spot.kind === 'median' ? tex.median : spot.kind === 'highway' ? tex.highway : tex.street;
      if (sp.texture !== ptex) sp.texture = ptex;
      sp.anchor.set(spot.kind === 'median' ? tex.medianAnchorX : tex.sideAnchorX, tex.anchorY);
      const lift = this.lampDeckLift(spot);
      sp.position.set(isoX(spot.gx, spot.gy), isoY(spot.gx, spot.gy) - lift);
      sp.scale.set(spot.armRight ? tex.texScale : -tex.texScale, tex.texScale);
      const z = spot.cellX + spot.cellY + 2 - 0.05;
      if (sp.zIndex !== z) {
        sp.zIndex = z;
        structureChanged = true;
      }
      if (!sp.visible) sp.visible = true;
    }
    for (let i = this.lampSpotCount; i < this.lampPostPool.length; i++) {
      if (this.lampPostPool[i].visible) this.lampPostPool[i].visible = false;
    }
    if (structureChanged) {
      this.buildingsSortDirty = true;
      this.flushObjectsLayerSort();
    }
  }

  /** Statik gece ışıkları: cephe pencereleri + vitrinler + sokak lambası havuzları (kademeli yanar/söner). */
  private updateStaticNightLights(vis: GridRect): void {
    const d = this.daylight;
    const active = (d.windowLight >= 0.015 || d.lampLight >= 0.015) && !this.isPipeViewActive();
    if (!active) {
      if (this.staticNightLightsLayer.visible) this.staticNightLightsLayer.visible = false;
      return;
    }
    const tex = getNightLightingTextures();
    if (!tex) {
      this.staticNightLightsLayer.visible = false;
      return;
    }
    if (!this.staticNightLightsLayer.visible) this.staticNightLightsLayer.visible = true;
    if (this.staticNightLightsLayer.alpha !== 1) this.staticNightLightsLayer.alpha = 1;
    // Fotosel lambalar ve pencereler katman alfasıyla akıcı biçimde belirir (yeniden dizmeden)
    this.lampGlowLayer.alpha = clamp(d.lampLight * 1.1, 0, 1);
    this.windowGlowLayer.alpha = clamp(0.25 + d.windowLight * 0.75, 0, 1);

    // 10 oyun dakikalık kova: hangi pencerelerin/lambaların yandığı yalnızca kova değişince yeniden hesaplanır
    const bucket = Math.floor(this.dayHour * 6);
    if (bucket !== this.lastLightBucket) {
      this.lastLightBucket = bucket;
      this.dirtyNightLights = true;
    }
    const zq = Math.round(clamp((0.95 - this.camera.getZoom()) / 0.55, 0, 1) * 4);
    if (zq !== this.lastZoomBoostQ) {
      this.lastZoomBoostQ = zq;
      this.dirtyNightLights = true;
    }
    if (this.dirtyNightLights || !this.isNightGridCovered(vis)) {
      this.dirtyNightLights = false;
      this.rebuildStaticNightLights(vis, tex);
    }
  }

  private rebuildStaticNightLights(vis: GridRect, tex: NightLightingTextures): void {
    const grid = this.game.state.grid;
    const { w, h, terrain } = grid;
    const pad = 8;
    const minX = Math.max(0, vis.minX - pad);
    const maxX = Math.min(w - 1, vis.maxX + pad);
    const minY = Math.max(0, vis.minY - pad);
    const maxY = Math.min(h - 1, vis.maxY + pad);

    // İmza: görünür bölge + yol/lamba + elektrikli bina listesi + saat kovası değişmediyse yeniden dizme
    const buildings = this.game.state.buildings;
    let bHash = 2166136261;
    let litCount = 0;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.construction < 1) continue;
      if (b.x + b.w < minX || b.x > maxX || b.y + b.h < minY || b.y > maxY) continue;
      litCount++;
      const rec = this.buildingSprites.get(b.id);
      const fillQ =
        b.maxOccupants > 0
          ? Math.round((b.occupants / b.maxOccupants) * 4)
          : b.maxWorkers > 0
            ? Math.round((b.workers / b.maxWorkers) * 4)
            : 0;
      bHash = Math.imul(
        bHash ^
          ((b.id << 8) ^
            (b.level << 3) ^
            (b.x + b.y) ^
            (b.powered ? 0x40000 : 0) ^
            (b.abandonDays > 0 ? 0x80000 : 0) ^
            (fillQ << 21) ^
            ((rec ? Math.round(rec.renderH) : 0) << 12)),
        16777619,
      );
    }
    const districts = (this.game.state as unknown as { districts?: Array<{ policies?: string[] }> }).districts;
    const nightEconomy = !!districts && districts.some((dd) => !!dd.policies && dd.policies.includes('night_economy'));
    // Uzak zoom'da pencereler alt-piksele iner: cephe parıltısını kademeli güçlendir (kova imzaya dahil)
    const zoomBoostQ = Math.round(clamp((0.95 - this.camera.getZoom()) / 0.55, 0, 1) * 4);
    const nightSig = `${minX},${maxX},${minY},${maxY}|${this.lastRoadGridHash}|${this.lampVersion}|${this.lastLightBucket}|${litCount}|${bHash >>> 0}|${nightEconomy ? 1 : 0}|${zoomBoostQ}`;
    if (nightSig === this.lastNightSig && this.isNightGridCovered(vis)) {
      return;
    }
    this.lastNightSig = nightSig;
    this.cachedNightGrid = { minX, maxX, minY, maxY };

    const hour = this.dayHour;
    const darkness = this.daylight.windowLight;
    const lampLight = this.daylight.lampLight;
    const occ = this.facadeOccluders;
    occ.reset();

    // --- 1) Bina silüetlerini ekran-uzayı örtücü ızgarasına yaz (ön binalar arkadaki ışıkları kapatır) ---
    type Geo = { frontX: number; botY: number; left: number; right: number; topY: number; slope: number; renderH: number };
    const geoOf = (b: ModernBuilding): Geo | null => {
      const rec = this.buildingSprites.get(b.id);
      if (!rec || rec.renderW < 6 || rec.renderH < 6) return null;
      const renderW = rec.renderW;
      const renderH = rec.renderH;
      const cx = isoX(b.x + b.w * 0.5, b.y + b.h * 0.5);
      const botY = isoY(b.x + b.w, b.y + b.h) + 1;
      const k = renderW / ((b.w + b.h) * HALF_W);
      const left = b.w * HALF_W * k;
      const right = b.h * HALF_W * k;
      const tw = rec.sprite.texture.width;
      const th = rec.sprite.texture.height;
      const ratio = tw > 2 && th > 2 ? renderH / th / (renderW / tw) : 1;
      return {
        frontX: cx - renderW * 0.5 + left,
        botY,
        left,
        right,
        topY: botY - renderH,
        slope: clamp(0.5 * ratio, 0.35, 0.9),
        renderH,
      };
    };
    const geos: Array<Geo | null> = [];
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.x + b.w < minX || b.x > maxX || b.y + b.h < minY || b.y > maxY) {
        geos.push(null);
        continue;
      }
      const g = geoOf(b);
      geos.push(g);
      if (g) occ.add(b.x + b.w + b.y + b.h, g.frontX, g.botY, g.left, g.right, g.topY, g.slope);
    }

    // --- 2) Cephe pencereleri, vitrinler ve bina ışık havuzları ---
    let used = 0;
    const MAX_WINDOW_SPRITES = 5200;
    const fullGlow = this.quality.glow;
    const put = (
      t: Texture,
      x: number,
      y: number,
      sx: number,
      sy: number,
      skewY: number,
      tint: number,
      alpha: number,
    ): void => {
      if (used >= MAX_WINDOW_SPRITES) return;
      const sp = this.getNightLightPoolSprite(used++, t);
      sp.position.set(x, y);
      sp.scale.set(sx, sy);
      if (sp.skew.y !== skewY || sp.skew.x !== 0) sp.skew.set(0, skewY);
      sp.tint = tint;
      sp.alpha = alpha;
      if (!sp.visible) sp.visible = true;
    };

    const RES_TINTS = [0xffcf7a, 0xffdb98, 0xffc468, 0xffe6b8];
    const COM_TINTS = [0xfff0c8, 0xffe3a0, 0xfff6e0, 0xffd98a];
    const OFFICE_TINTS = [0xdcefff, 0xf2f7ff, 0xc9e2ff, 0xfff1d2];
    const IND_TINTS = [0xffbe6a, 0xffd28c, 0xf6e2b8, 0xffb055];
    const CIVIC_TINTS = [0xeaf5ff, 0xfff4dc, 0xd6ebff, 0xfff0c8];
    const SIGN_TINTS = [0xffa26e, 0x9fdcff, 0xff8fc2, 0xffe08a];

    if (darkness > 0.01) {
      for (let i = 0; i < buildings.length && used < MAX_WINDOW_SPRITES; i++) {
        const g = geos[i];
        if (!g) continue;
        const b = buildings[i];
        if (!b.powered || b.construction < 1 || b.abandonDays > 0) continue;
        const kind = classifyWindowUse(b.zone, b.defId);
        if (kind === 'none') continue;

        const occBase = windowOccupancy(kind, hour, nightEconomy);
        const fillRaw =
          kind === 'res'
            ? b.maxOccupants > 0
              ? b.occupants / b.maxOccupants
              : 1
            : b.maxWorkers > 0
              ? b.workers / b.maxWorkers
              : 1;
        const effective = occBase * darkness * (0.5 + 0.5 * clamp(fillRaw, 0, 1)) * this.quality.windows;
        const depth = b.x + b.w + b.y + b.h;
        const lvl = clamp(Math.round(b.level), 1, 5);
        const isLow = b.zone === 'res_low' || b.zone === 'com_low';
        const isTall = b.zone === 'res_high' || b.zone === 'com_high' || b.zone === 'office';
        const tints =
          kind === 'res'
            ? RES_TINTS
            : kind === 'com'
              ? COM_TINTS
              : kind === 'office'
                ? OFFICE_TINTS
                : kind === 'ind'
                  ? IND_TINTS
                  : CIVIC_TINTS;

        // Duvar yüksekliği (kutu modeli: toplam yükseklik − çatı elması); kırma çatılı alçak yapılarda daha kısa
        const roofDrop = (g.left + g.right) * g.slope;
        let wallH = Math.max(g.renderH * 0.3, g.renderH - roofDrop);
        if (isLow) wallH *= lvl <= 2 ? 0.6 : 0.8;
        else if (!isTall) wallH *= 0.8;
        const comKind = kind === 'com';
        const hb = wallH * (comKind ? 0.24 : 0.14);
        const ht = wallH * 0.92;
        const bandH = ht - hb;
        if (bandH < 3) continue;

        const floorPx = isTall ? 7.2 : isLow ? 11 : 9;
        const colPx = isTall ? 7 : 9;
        const floors = clamp(Math.round(bandH / floorPx), 1, 44);
        const house = isLow && lvl <= 2;

        for (let side = 0; side < 2 && used < MAX_WINDOW_SPRITES; side++) {
          const span = side === 0 ? g.left : g.right;
          if (span < 7) continue;
          const dir = side === 0 ? -1 : 1;
          const skewY = side === 0 ? Math.atan(g.slope) : -Math.atan(g.slope);
          const cosK = Math.cos(skewY);
          const margin = span * 0.17;
          const usable = span - margin * 2;
          const facadeStart = used;

          if (house) {
            // Alçak ev / dükkan: kat başına 1 sprite (2 bölmeli pencere), en fazla 2 kat
            const hf = clamp(floors, 1, 2);
            const rowH = bandH / hf;
            const pw = Math.min(usable * 0.8, 15);
            for (let f = 0; f < hf; f++) {
              const u = lightHash(b.id, side * 16 + f, 37);
              if (u >= effective) continue;
              const dist = margin + usable * 0.5 + (lightHash(b.id, side * 16 + f, 41) - 0.5) * (usable - pw) * 0.8;
              const px = g.frontX + dir * dist;
              const py = g.botY - dist * g.slope - (hb + (f + 0.5) * rowH);
              if (occ.isOccluded(px, py, depth)) continue;
              const pat = tex.housePanes[Math.floor(lightHash(b.id, side * 16 + f, 43) * tex.housePanes.length)];
              const ph = clamp(rowH * 0.66, 3.5, 8);
              const fade = 0.55 + 0.45 * clamp((effective - u) / 0.12, 0, 1);
              const tint = tints[Math.floor(lightHash(b.id, side * 16 + f, 47) * tints.length)];
              put(pat, px, py, pw / (tex.houseW * cosK), ph / tex.houseH, skewY, tint, 0.86 * fade);
            }
          } else {
            // Çok katlı: 4 sütun × 2 kat pencere blokları, cephe eğimine skew ile oturtulmuş
            const cols = Math.max(2, Math.round(usable / colPx));
            const nbx = Math.max(1, Math.round(cols / 4));
            const nby = Math.max(1, Math.round(floors / 2));
            const blockW = usable / nbx;
            const blockH = bandH / nby;
            const sx = blockW / (tex.blockW * cosK);
            const sy = blockH / tex.blockH;
            for (let j = 0; j < nby && used < MAX_WINDOW_SPRITES; j++) {
              for (let ii = 0; ii < nbx && used < MAX_WINDOW_SPRITES; ii++) {
                const key = side * 4096 + j * 64 + ii;
                const u = lightHash(b.id, key, 37);
                if (u >= effective) continue;
                const dist = margin + (ii + 0.5) * blockW;
                const px = g.frontX + dir * dist;
                const py = g.botY - dist * g.slope - (hb + (j + 0.5) * blockH);
                if (occ.isOccluded(px, py, depth)) continue;
                const pat = tex.windowBlocks[Math.floor(lightHash(b.id, key, 43) * tex.windowBlocks.length)];
                let tint = tints[Math.floor(lightHash(b.id, key, 47) * tints.length)];
                // Konutlarda nadiren mavi TV ışığı
                if (kind === 'res' && lightHash(b.id, key, 53) < 0.06) tint = 0xa9c4ff;
                const fade = 0.55 + 0.45 * clamp((effective - u) / 0.12, 0, 1);
                const bright = 0.7 + lightHash(b.id, key, 59) * 0.22;
                put(pat, px, py, sx, sy, skewY, tint, bright * fade);
              }
            }
          }

          // Ticaret: zemin kat vitrin şeridi + kaldırıma taşan sıcak ışık
          if (comKind) {
            const uS = lightHash(b.id, side, 61);
            const storeOn = Math.min(1, occBase * 1.15) * darkness;
            if (uS < storeOn) {
              const stripW = span * 0.82;
              const stripH = clamp(wallH * 0.2, 4, 10);
              const dist = span * 0.5;
              const px = g.frontX + dir * dist;
              const py = g.botY - dist * g.slope - stripH * 0.55 - 1;
              if (!occ.isOccluded(px, py, depth)) {
                const signTint =
                  lightHash(b.id, side, 67) < 0.2
                    ? SIGN_TINTS[Math.floor(lightHash(b.id, side, 71) * SIGN_TINTS.length)]
                    : tints[Math.floor(lightHash(b.id, side, 73) * tints.length)];
                put(tex.storefront, px, py, stripW / (tex.storeW * cosK), stripH / tex.storeH, skewY, signTint, 0.8);
                if (fullGlow) put(tex.pool, px + dir * 4, g.botY - dist * g.slope + 5, (span * 1.2) / tex.poolSize, (span * 0.5) / tex.poolSize, 0, 0xffd9a0, 0.3);
              }
            }
          }

          // Yanık penceresi olan cepheye hafif iç-ışık taşması (sıcak duvar parıltısı)
          const litOnFacade = used - facadeStart;
          if (fullGlow && litOnFacade > 0 && used < MAX_WINDOW_SPRITES) {
            const dist = span * 0.5;
            const gh = wallH * 0.9;
            put(
              tex.glow,
              g.frontX + dir * dist,
              g.botY - dist * g.slope - wallH * 0.5,
              (span * 1.05) / (tex.glowSize * cosK),
              gh / tex.glowSize,
              skewY,
              tints[0],
              clamp(0.07 + litOnFacade * 0.025, 0.07, 0.16) + zoomBoostQ * 0.035,
            );
          }
        }

        // Yüksek kulelerde çatı uçak ikaz ışığı
        if (isTall && lvl >= 4 && g.renderH > 70) {
          const backX = g.frontX + (g.right - g.left);
          const ry = g.topY + g.renderH * 0.035;
          if (!occ.isOccluded(backX, ry + 2, depth)) {
            put(tex.bulb, backX, ry, 8 / tex.bulbSize, 8 / tex.bulbSize, 0, 0xff3a3a, 0.85);
          }
        }

        // Sanayi / kamu: taban projektör havuzu
        if (kind === 'ind' || kind === 'civic24') {
          const span = g.left + g.right;
          put(
            tex.pool,
            g.frontX,
            g.botY + 3,
            (span * 0.9) / tex.poolSize,
            (span * 0.42) / tex.poolSize,
            0,
            kind === 'ind' ? 0xffb055 : 0xdfeeff,
            0.26 * darkness,
          );
        }
      }
    }
    for (let i = used; i < this.nightLightPool.length; i++) {
      if (this.nightLightPool[i].visible) this.nightLightPool[i].visible = false;
    }

    // --- 3) Sokak lambası ışık havuzları + ampuller (+ suya düşen yansımalar) ---
    let lu = 0;
    const MAX_LAMP_SPRITES = 4200;
    const putLamp = (t: Texture, x: number, y: number, sx: number, sy: number, tint: number, alpha: number): void => {
      if (lu >= MAX_LAMP_SPRITES) return;
      const sp = this.getLampGlowPoolSprite(lu++, t);
      sp.position.set(x, y);
      sp.scale.set(sx, sy);
      sp.tint = tint;
      sp.alpha = alpha;
      if (!sp.visible) sp.visible = true;
    };
    const postTex = getLampPostTextures();
    const isWater = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < w && y < h && terrain[y * w + x] === TERRAIN_WATER;
    if (lampLight > 0.01 && postTex) {
      for (let i = 0; i < this.lampSpotCount && lu < MAX_LAMP_SPRITES; i++) {
        const s = this.lampSpots[i];
        if (s.cellX < minX || s.cellX > maxX || s.cellY < minY || s.cellY > maxY) continue;
        // Fotosel kademeli yanma: her lambanın kendi eşiği
        if (s.seed * 0.55 > lampLight) continue;
        const lift = this.lampDeckLift(s);
        const depth = s.cellX + s.cellY + 2 - 0.05;
        const footX = isoX(s.gx, s.gy);
        const footY = isoY(s.gx, s.gy) - lift;
        const hw = s.kind === 'highway' || s.kind === 'median';
        const head = s.kind === 'median' ? postTex.medianHead : s.kind === 'highway' ? postTex.highwayHead : postTex.streetHead;
        const lampTint = hw ? 0xe4eeff : s.junction ? 0xfff0d2 : 0xffd08e;
        const poolR = hw ? 30 : 25;
        const poolA = hw ? 0.5 : 0.42;

        const pools = s.kind === 'median' ? 2 : 1;
        for (let p = 0; p < pools; p++) {
          const pgx = p === 0 ? s.poolGx : s.pool2Gx;
          const pgy = p === 0 ? s.poolGy : s.pool2Gy;
          const px = isoX(pgx, pgy);
          const py = isoY(pgx, pgy) - this.lampDeckLift(s, pgx, pgy);
          if (!occ.isOccluded(px, py, depth)) {
            putLamp(tex.pool, px, py, (poolR * 2) / tex.poolSize, poolR / tex.poolSize, lampTint, poolA);
          }
          const armSign = s.kind === 'median' ? (p === 0 ? 1 : -1) : s.armRight ? 1 : -1;
          const hx = footX + armSign * head.dx;
          const hy = footY + head.dy;
          if (!occ.isOccluded(hx, hy, depth)) {
            if (fullGlow) putLamp(tex.glow, hx, hy + 1, 17 / tex.glowSize, 13 / tex.glowSize, lampTint, 0.3);
            putLamp(tex.bulb, hx, hy + 0.5, 9.5 / tex.bulbSize, 7 / tex.bulbSize, mixColor(lampTint, 0xffffff, 0.55), 0.95);
          }
        }

        // Kavşaklarda daha güçlü merkez aydınlatması
        if (s.junction) {
          const jx = isoX(s.cellX + 0.5, s.cellY + 0.5);
          const jy = isoY(s.cellX + 0.5, s.cellY + 0.5) - this.lampDeckLift(s, s.cellX + 0.5, s.cellY + 0.5);
          if (!occ.isOccluded(jx, jy, depth)) {
            putLamp(tex.pool, jx, jy, 72 / tex.poolSize, 36 / tex.poolSize, hw ? 0xe9f1ff : 0xffe3b4, 0.38);
          }
        }

        // Su kenarı/köprü lambaları: suya düşen dikey titrek yansıma
        if (
          isWater(s.cellX, s.cellY) ||
          isWater(s.cellX + 1, s.cellY) ||
          isWater(s.cellX, s.cellY + 1) ||
          isWater(s.cellX + 1, s.cellY + 1)
        ) {
          const hx = footX + (s.armRight ? 1 : -1) * head.dx;
          putLamp(tex.glow, hx, footY + 16, 5 / tex.glowSize, 37 / tex.glowSize, lampTint, 0.26);
        }
      }
    }
    for (let i = lu; i < this.lampGlowPool.length; i++) {
      if (this.lampGlowPool[i].visible) this.lampGlowPool[i].visible = false;
    }
  }

  // --- 7. 12 Bilgi Katmanı (Isı Haritası) ---

  private buildOverlayChunk(c: ChunkSlot): void {
    const g = c.overlayG;
    g.clear();
    if (this.overlay === 'none' || this.overlay === 'water') {
      c.hasOverlay = false;
      return;
    }

    const grid = this.game.state.grid;
    const { w } = grid;
    let drewAny = false;

    for (let y = c.y0; y < c.y1; y++) {
      const row = y * w;
      for (let x = c.x0; x < c.x1; x++) {
        const idx = row + x;
        const sample = this.sampleOverlayCell(grid, idx, this.overlay);
        if (!sample) continue;
        drawDiamond(g, x, y, 0.03).fill({ color: sample.color, alpha: sample.alpha });
        drewAny = true;
      }
    }
    c.hasOverlay = drewAny;
  }

  private sampleOverlayCell(
    grid: ModernGrid,
    idx: number,
    ov: ModernOverlay,
  ): { color: number; alpha: number } | null {
    switch (ov) {
      case 'power': {
        const pl = (grid as unknown as { powerLine?: Uint8Array }).powerLine;
        if (pl && pl[idx] === 1) return { color: 0xffd15c, alpha: 0.7 };
        if (grid.powered[idx] === 1) return { color: ACCENT_SAGE, alpha: 0.26 };
        if (grid.occ[idx] >= 0 || grid.zone[idx] > 0) return { color: ACCENT_CRIMSON, alpha: 0.52 };
        return null;
      }
      case 'traffic': {
        if (grid.road[idx] === 0) return null;
        const t = grid.traffic[idx] / 255;
        const col =
          t < 0.45
            ? mixColor(ACCENT_SAGE, ACCENT_AMBER, t / 0.45)
            : mixColor(ACCENT_AMBER, ACCENT_CRIMSON, (t - 0.45) / 0.55);
        return { color: col, alpha: 0.62 };
      }
      case 'land_value': {
        if (grid.terrain[idx] === TERRAIN_WATER) return null;
        const v = grid.landValue[idx] / 255;
        if (v < 0.06) return { color: 0x334155, alpha: 0.18 };
        const col =
          v < 0.5 ? mixColor(0x3a516e, ACCENT_SAGE, v * 2) : mixColor(ACCENT_SAGE, 0xf5cf58, (v - 0.5) * 2);
        return { color: col, alpha: 0.22 + v * 0.34 };
      }
      case 'pollution': {
        const p = clamp(grid.pollution[idx] / 100, 0, 1);
        if (p < 0.05) return null;
        const col = mixColor(0xc78030, 0xb5345c, clamp(p * 1.2, 0, 1));
        return { color: col, alpha: 0.22 + p * 0.46 };
      }
      case 'water_pollution': {
        const wq = this.game.state.waterQuality;
        if (grid.terrain[idx] === TERRAIN_WATER) {
          const p = wq ? wq.pol[idx] / 255 : 0;
          const col = p < 0.25 ? mixColor(0x2f8fe0, 0xb8a13a, p * 4) : mixColor(0xb8a13a, 0x6b3a16, (p - 0.25) / 0.75);
          return { color: col, alpha: 0.34 + Math.min(0.44, p * 0.9) };
        }
        // Karada: binaların musluk suyu
        const id = grid.occ[idx];
        if (id < 0) return null;
        if (this.wqMapTick !== this.game.state.tick) {
          this.wqMapTick = this.game.state.tick;
          this.wqBuildings.clear();
          for (const o of this.game.state.buildings) this.wqBuildings.set(o.id, o);
        }
        const b = this.wqBuildings.get(id);
        if (!b || !b.watered || b.defId === 'sewage_outfall') return null;
        const wp = b.waterPol ?? 0;
        return wp >= 18
          ? { color: 0xa8501c, alpha: 0.62 }
          : wp >= 8
            ? { color: 0xd8b53a, alpha: 0.44 }
            : { color: 0x3aa7d8, alpha: 0.3 };
      }
      case 'noise': {
        const n = clamp(grid.noise[idx] / 100, 0, 1);
        if (n < 0.06) return null;
        const col = mixColor(ACCENT_AMBER, 0xe84868, clamp(n * 1.2, 0, 1));
        return { color: col, alpha: 0.2 + n * 0.44 };
      }
      case 'wind': {
        const wi = clamp(grid.wind[idx] / 100, 0, 1);
        const col =
          wi < 0.5 ? mixColor(0x1e3a5f, 0x3894d6, wi * 2) : mixColor(0x3894d6, 0x62f5eb, (wi - 0.5) * 2);
        return { color: col, alpha: 0.22 + wi * 0.32 };
      }
      case 'resources': {
        const oil = grid.oil[idx];
        const ore = grid.ore[idx];
        const fert = grid.fertile[idx];
        if (oil >= 90 && oil >= ore && oil >= fert) {
          return { color: 0xd98c36, alpha: 0.26 + (oil / 255) * 0.36 };
        }
        if (ore >= 90 && ore >= fert) {
          return { color: 0x6c9be0, alpha: 0.26 + (ore / 255) * 0.36 };
        }
        if (fert >= 100) {
          return { color: 0x5ac971, alpha: 0.2 + (fert / 255) * 0.3 };
        }
        if (grid.terrain[idx] === TERRAIN_FOREST) {
          return { color: 0x2f7d47, alpha: 0.24 };
        }
        return null;
      }
      case 'health': {
        const v = grid.healthCov[idx] / 255;
        if (v < 0.05) return grid.occ[idx] >= 0 ? { color: 0x475569, alpha: 0.2 } : null;
        return { color: 0x22c58b, alpha: 0.18 + v * 0.42 };
      }
      case 'fire': {
        const v = grid.fireCov[idx] / 255;
        if (v < 0.05) return grid.occ[idx] >= 0 ? { color: ACCENT_CRIMSON, alpha: 0.24 } : null;
        return { color: 0xf2743b, alpha: 0.18 + v * 0.42 };
      }
      case 'police': {
        const v = grid.policeCov[idx] / 255;
        if (v < 0.05) return grid.occ[idx] >= 0 ? { color: 0x475569, alpha: 0.2 } : null;
        return { color: 0x4d8ef5, alpha: 0.18 + v * 0.42 };
      }
      case 'education': {
        const v = grid.eduCov[idx] / 255;
        if (v < 0.05) return grid.occ[idx] >= 0 ? { color: 0x475569, alpha: 0.2 } : null;
        return { color: 0x9b72f2, alpha: 0.18 + v * 0.42 };
      }
      case 'transit': {
        // Toplu taşıma bilgi görünümü: harita karartılır, yollar açık gri kalır
        if (grid.terrain[idx] === TERRAIN_WATER) return { color: 0x0b1220, alpha: 0.22 };
        if (grid.road[idx] > 0) return { color: 0xcbd5e1, alpha: 0.3 };
        return { color: 0x0b1220, alpha: 0.42 };
      }
      default:
        return null;
    }
  }

  // --- Harita Karesi Sınırları (5×5 / 4×4 Dinamik) & Satın Alma Modu ---

  private renderTileBorders(): void {
    const grid = this.game.state.grid;
    const { w, h, tileCols, tileRows, tileSize, unlockedTiles } = grid;
    const safeTileSize = Math.max(1, tileSize || Math.floor(w / Math.max(1, tileCols)));
    let maskKey = '';
    for (let i = 0; i < unlockedTiles.length; i++) {
      maskKey += unlockedTiles[i] === 1 ? '1' : '0';
    }
    const hasCredits =
      this.game.state.options.unlockAll ||
      this.game.state.options.unlockAllTiles ||
      this.game.state.tilePurchaseCredits > 0;
    if (!this.tileBuyMode) {
      const sig = `0|${maskKey}|${tileCols}x${tileRows}@${safeTileSize}`;
      if (sig === this.lastTileBorderSig) {
        if (this.tileLabelLayer.visible) this.tileLabelLayer.visible = false;
        return;
      }
      this.lastTileBorderSig = sig;
    } else {
      const nextSig = `1|${maskKey}|${hasCredits ? 1 : 0}|${tileCols}x${tileRows}@${safeTileSize}`;
      if (nextSig !== this.lastTileBorderSig) {
        this.lastTileBorderSig = nextSig;
        this.dirtyTileLabels = true;
      }
    }

    const g = this.tileBorderLayer;
    g.clear();

    const isUnlocked = (tx: number, ty: number): boolean => {
      if (tx < 0 || ty < 0 || tx >= tileCols || ty >= tileRows) return false;
      return unlockedTiles[ty * tileCols + tx] === 1;
    };

    const currentUnlocked = this.game.state.unlockedTiles.filter(Boolean).length;
    const nextCost = 12_000 + Math.max(0, currentUnlocked - 4) * 4_000;
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 3.6);

    const hoveredTx = this.hoveredCell ? clamp(Math.floor(this.hoveredCell.gx / safeTileSize), 0, tileCols - 1) : -1;
    const hoveredTy = this.hoveredCell ? clamp(Math.floor(this.hoveredCell.gy / safeTileSize), 0, tileRows - 1) : -1;

    const rebuildLabels = this.dirtyTileLabels;
    if (rebuildLabels) {
      this.dirtyTileLabels = false;
      this.clearTileLabels();
    }
    this.tileLabelLayer.visible = this.tileBuyMode;
    let labelCursor = 0;

    for (let ty = 0; ty < tileRows; ty++) {
      for (let tx = 0; tx < tileCols; tx++) {
        const x0 = tx * safeTileSize;
        const y0 = ty * safeTileSize;
        const x1 = Math.min(w, x0 + safeTileSize);
        const y1 = Math.min(h, y0 + safeTileSize);
        const spanW = x1 - x0;
        const spanH = y1 - y0;
        if (spanW <= 0 || spanH <= 0) continue;
        const unlocked = isUnlocked(tx, ty);

        if (!unlocked) {
          const adj =
            isUnlocked(tx - 1, ty) ||
            isUnlocked(tx + 1, ty) ||
            isUnlocked(tx, ty - 1) ||
            isUnlocked(tx, ty + 1);

          drawFootprintDiamond(g, x0, y0, spanW, spanH, 0).fill({
            color: 0x0e1828,
            alpha: this.tileBuyMode ? (adj ? 0.24 : 0.48) : 0.32,
          });

          if (this.tileBuyMode && adj) {
            const isHoveredTile = hoveredTx === tx && hoveredTy === ty;
            drawFootprintDiamond(g, x0, y0, spanW, spanH, 0.35)
              .fill({
                color: ACCENT_SAGE,
                alpha: isHoveredTile ? 0.24 : 0.1 + pulse * 0.08,
              })
              .stroke({
                width: isHoveredTile ? 4.5 : 3.0,
                color: ACCENT_SAGE,
                alpha: isHoveredTile ? 0.98 : 0.72 + pulse * 0.25,
              });

            const cx = isoX(x0 + spanW * 0.5, y0 + spanH * 0.5);
            const cy = isoY(x0 + spanW * 0.5, y0 + spanH * 0.5);

            let lbl: Text | undefined;
            if (rebuildLabels) {
              const badgeText = hasCredits
                ? t('ctrl.tileBuy.buy', { cost: nextCost })
                : t('ctrl.tileBuy.needMilestone');
              lbl = new Text({
                text: badgeText,
                style: {
                  fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
                  fontSize: 18,
                  fontWeight: '700',
                  fill: hasCredits ? 0xe8fff7 : 0xfde68a,
                },
              });
              lbl.anchor.set(0.5);
              lbl.position.set(cx, cy);
              this.tileLabelLayer.addChild(lbl);
              this.tileLabels.push(lbl);
            } else {
              lbl = this.tileLabels[labelCursor];
            }
            labelCursor++;

            const pw = (lbl ? lbl.width : 160) + 26;
            const ph = (lbl ? lbl.height : 24) + 14;
            g.roundRect(cx - pw * 0.5, cy - ph * 0.5, pw, ph, 10)
              .fill({ color: 0x131824, alpha: 0.9 })
              .stroke({ width: 2, color: hasCredits ? ACCENT_SAGE : ACCENT_AMBER, alpha: 0.92 });
          } else {
            drawFootprintDiamond(g, x0, y0, spanW, spanH, 0).stroke({
              width: 1.1,
              color: 0x64748b,
              alpha: 0.22,
            });
          }
          continue;
        }

        const borderCol = this.tileBuyMode ? ACCENT_SAGE : 0xb8cae0;
        const borderAlpha = this.tileBuyMode ? 0.78 : 0.52;
        if (!isUnlocked(tx, ty - 1)) {
          drawDashedLine(g, isoX(x0, y0), isoY(x0, y0), isoX(x1, y0), isoY(x1, y0), 14, 10);
        }
        if (!isUnlocked(tx, ty + 1)) {
          drawDashedLine(g, isoX(x0, y1), isoY(x0, y1), isoX(x1, y1), isoY(x1, y1), 14, 10);
        }
        if (!isUnlocked(tx - 1, ty)) {
          drawDashedLine(g, isoX(x0, y0), isoY(x0, y0), isoX(x0, y1), isoY(x0, y1), 14, 10);
        }
        if (!isUnlocked(tx + 1, ty)) {
          drawDashedLine(g, isoX(x1, y0), isoY(x1, y0), isoX(x1, y1), isoY(x1, y1), 14, 10);
        }
        g.stroke({ width: 2.2, color: borderCol, alpha: borderAlpha });
      }
    }
  }

  // --- Seçili Bina Vurgusu & Etkileşimli Önizleme (Yalnızca Dirty!) ---

  private renderSelectionHighlight(): void {
    const g = this.selectionLayer;
    g.clear();
    if (this.selectedBuildingId === null) {
      g.visible = false;
      return;
    }
    const sel = this.game.state.buildings.find((b) => b.id === this.selectedBuildingId);
    if (!sel) {
      g.visible = false;
      return;
    }

    g.visible = true;
    drawFootprintDiamond(g, sel.x, sel.y, sel.w, sel.h, 0.02)
      .fill({ color: ACCENT_CORAL, alpha: 0.22 })
      .stroke({ width: 3.2, color: ACCENT_CORAL, alpha: 0.95 });

    const def = BUILDING_CATALOG[sel.defId];
    if (def && def.serviceRadius > 0) {
      const cx = isoX(sel.x + sel.w * 0.5, sel.y + sel.h * 0.5);
      const cy = isoY(sel.x + sel.w * 0.5, sel.y + sel.h * 0.5);
      const rx = def.serviceRadius * TW * 0.5 * 1.414;
      const ry = def.serviceRadius * TH * 0.5 * 1.414;
      g.ellipse(cx, cy, rx, ry)
        .fill({ color: ACCENT_CORAL, alpha: 0.07 })
        .stroke({ width: 2, color: ACCENT_CORAL, alpha: 0.62 });
    }
  }

  private renderPreview(): void {
    const g = this.previewLayer;
    g.clear();
    this.previewGhostSprite.visible = false;
    this.previewPill.visible = false;

    if (!this.preview || this.preview.cells.length === 0) {
      if (this.hoveredCell && !this.tileBuyMode) {
        drawDiamond(g, this.hoveredCell.gx, this.hoveredCell.gy, 0.04)
          .fill({ color: 0xffffff, alpha: 0.08 })
          .stroke({ width: 1.5, color: 0xe2e8f0, alpha: 0.52 });
      }
      return;
    }

    const p = this.preview;
    const cells = p.cells;
    let allValid = true;
    let minGx = 9999;
    let maxGx = -1;
    let minGy = 9999;
    let maxGy = -1;

    // Yol önizlemesi: her karonun planlanan kotu (−1 tünel, 0 zemin, +1..+4 köprü/viyadük)
    const previewLevelOf = (c: { level?: number }): number =>
      p.kind === 'road' ? (c.level ?? p.roadLevel ?? 0) : 0;
    let previewMaxLift = 0;
    // Önizleme tabliyesi yapıldığında duracağı mutlak yükseklikte çizilir
    const previewZ =
      p.kind === 'road' && cells.some((c) => previewLevelOf(c) > 0)
        ? plannedDeckZ(this.game.state.grid, cells, p.roadLevel ?? 0)
        : null;

    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c.valid) allValid = false;
      if (c.x < minGx) minGx = c.x;
      if (c.x > maxGx) maxGx = c.x;
      if (c.y < minGy) minGy = c.y;
      if (c.y > maxGy) maxGy = c.y;

      const isBulldoze = p.kind === 'bulldoze';
      const cellLevel = previewLevelOf(c);

      if (p.kind === 'road' && cellLevel > 0) {
        // Köprü / viyadük önizlemesi: zemin ayak rehberi + kot yüksekliğinde tabliye (kademe rengi)
        const deckZ = previewZ ? previewZ[i] : terrainField.zCell(c.x, c.y) + cellLevel * VIADUCT_LIFT_PX;
        const lift = deckZ - terrainField.zCell(c.x, c.y);
        if (lift > previewMaxLift) previewMaxLift = lift;
        const tint = roadLevelTint(cellLevel);
        const colFill = c.valid ? tint : ACCENT_CRIMSON;
        const colStroke = c.valid ? (c.crossing ? 0xffffff : tint) : ACCENT_CRIMSON;
        drawDiamond(g, c.x, c.y, 0.14).fill({ color: 0x0b1522, alpha: 0.28 });
        const cxp = isoX(c.x + 0.5, c.y + 0.5);
        const cyp = isoY(c.x + 0.5, c.y + 0.5);
        g.moveTo(cxp, cyp)
          .lineTo(cxp, cyp - lift)
          .stroke({ width: 2.0, color: colStroke, alpha: 0.72 });
        const ins = 0.04;
        g.poly([
          isoX(c.x + ins, c.y + ins),
          flatIsoY(c.x + ins, c.y + ins) - deckZ,
          isoX(c.x + 1 - ins, c.y + ins),
          flatIsoY(c.x + 1 - ins, c.y + ins) - deckZ,
          isoX(c.x + 1 - ins, c.y + 1 - ins),
          flatIsoY(c.x + 1 - ins, c.y + 1 - ins) - deckZ,
          isoX(c.x + ins, c.y + 1 - ins),
          flatIsoY(c.x + ins, c.y + 1 - ins) - deckZ,
        ])
          .fill({ color: colFill, alpha: c.valid ? 0.34 : 0.42 })
          .stroke({ width: c.crossing ? 2.8 : 2.2, color: colStroke, alpha: 0.96 });
        continue;
      }

      if (p.kind === 'road' && cellLevel < 0) {
        // Tünel önizlemesi: ayırt edici mor-kehribar tema
        const colFill = c.valid ? 0xa855f7 : ACCENT_CRIMSON;
        const colStroke = c.valid ? ACCENT_AMBER : ACCENT_CRIMSON;
        drawDiamond(g, c.x, c.y, 0.04)
          .fill({ color: colFill, alpha: c.valid ? 0.34 : 0.44 })
          .stroke({ width: 2.2, color: colStroke, alpha: 0.96 });
        drawDiamond(g, c.x, c.y, 0.22).stroke({ width: 1.3, color: 0xe9d5ff, alpha: 0.75 });
        continue;
      }

      const col = isBulldoze ? ACCENT_CRIMSON : c.valid ? ACCENT_SAGE : ACCENT_CRIMSON;
      const fillAlpha = c.valid ? 0.3 : 0.42;

      drawDiamond(g, c.x, c.y, 0.04)
        .fill({ color: col, alpha: fillAlpha })
        .stroke({ width: 2.0, color: col, alpha: 0.92 });

      if (isBulldoze) {
        g.moveTo(isoX(c.x + 0.22, c.y + 0.22), isoY(c.x + 0.22, c.y + 0.22))
          .lineTo(isoX(c.x + 0.78, c.y + 0.78), isoY(c.x + 0.78, c.y + 0.78))
          .moveTo(isoX(c.x + 0.78, c.y + 0.22), isoY(c.x + 0.78, c.y + 0.22))
          .lineTo(isoX(c.x + 0.22, c.y + 0.78), isoY(c.x + 0.22, c.y + 0.78))
          .stroke({ width: 2.0, color: 0xffffff, alpha: 0.85 });
      }
    }

    if ((p.kind === 'pipe' || p.kind === 'power_line') && cells.length >= 2) {
      const lineCol = p.kind === 'pipe' ? PIPE_WATER_COLOR : ACCENT_AMBER;
      const c0 = cells[0];
      g.moveTo(isoX(c0.x + 0.5, c0.y + 0.5), isoY(c0.x + 0.5, c0.y + 0.5));
      for (let i = 1; i < cells.length; i++) {
        g.lineTo(isoX(cells[i].x + 0.5, cells[i].y + 0.5), isoY(cells[i].x + 0.5, cells[i].y + 0.5));
      }
      g.stroke({
        width: 3.2,
        color: allValid ? lineCol : ACCENT_CRIMSON,
        alpha: 0.88,
        cap: 'round',
        join: 'round',
      });
    }

    if (p.controlPoint && cells.length >= 2) {
      const first = cells[0];
      const last = cells[cells.length - 1];
      const cpX = isoX(p.controlPoint.x + 0.5, p.controlPoint.y + 0.5);
      const cpY = isoY(p.controlPoint.x + 0.5, p.controlPoint.y + 0.5);
      drawDashedLine(g, isoX(first.x + 0.5, first.y + 0.5), isoY(first.x + 0.5, first.y + 0.5), cpX, cpY, 6, 5);
      drawDashedLine(g, cpX, cpY, isoX(last.x + 0.5, last.y + 0.5), isoY(last.x + 0.5, last.y + 0.5), 6, 5);
      g.stroke({ width: 1.8, color: ACCENT_AMBER, alpha: 0.85 });
      g.circle(cpX, cpY, 5.5).fill(ACCENT_AMBER).stroke({ width: 2, color: 0x131824 });
    }

    const radius =
      p.serviceRadius ??
      (p.buildingTypeId ? BUILDING_CATALOG[p.buildingTypeId]?.serviceRadius ?? 0 : 0);
    if (radius > 0 && maxGx >= minGx) {
      const cx = isoX((minGx + maxGx + 1) * 0.5, (minGy + maxGy + 1) * 0.5);
      const cy = isoY((minGx + maxGx + 1) * 0.5, (minGy + maxGy + 1) * 0.5);
      const rx = radius * TW * 0.5 * 1.414;
      const ry = radius * TH * 0.5 * 1.414;
      const radCol = allValid ? ACCENT_SAGE : ACCENT_CRIMSON;
      g.ellipse(cx, cy, rx, ry)
        .fill({ color: radCol, alpha: 0.09 })
        .stroke({ width: 2.2, color: radCol, alpha: 0.78 });
    }

    if (p.kind === 'building' && p.buildingTypeId && maxGx >= minGx) {
      const pool = getBuildingSpritePool(p.buildingTypeId, 'none', 1);
      const key = pickAvailableFromPool(pool, 0);
      if (key) {
        const tex = getModernTex(key);
        const bw = maxGx - minGx + 1;
        const bh = maxGy - minGy + 1;
        const footprintW = (bw + bh) * (TW * 0.46);
        const sc = footprintW / Math.max(1, tex.width);
        this.previewGhostSprite.texture = tex;
        this.previewGhostSprite.scale.set(sc);
        this.previewGhostSprite.position.set(
          isoX(minGx + bw * 0.5, minGy + bh * 0.5),
          isoY(minGx + bw, minGy + bh) + 1,
        );
        this.previewGhostSprite.tint = allValid ? 0xbefae5 : 0xffa6b3;
        this.previewGhostSprite.visible = true;
      }
    }

    const pillLabel = p.invalidReason
      ? `✕ ${p.invalidReason}`
      : p.label
        ? p.cost > 0
          ? `${p.label} · ${fmtNum(p.cost)} ₵`
          : p.label
        : p.cost > 0
          ? `${fmtNum(p.cost)} ₵`
          : '';

    if (pillLabel) {
      const anchorCell = cells[cells.length - 1];
      const ax = isoX(anchorCell.x + 0.5, anchorCell.y + 0.5);
      const pillLift = p.kind === 'road' ? previewMaxLift : 0;
      const ay = isoY(anchorCell.x + 0.5, anchorCell.y + 0.5) - 34 - pillLift;
      const invScale = clamp(1 / this.camera.getZoom(), 0.7, 1.5);
      if (this.previewPillText.text !== pillLabel) {
        this.previewPillText.text = pillLabel;
      }
      const padX = 10;
      const padY = 5;
      const pw = this.previewPillText.width + padX * 2;
      const ph = this.previewPillText.height + padY * 2;
      const pillBorderCol = !allValid
        ? ACCENT_CRIMSON
        : p.kind === 'road' && (p.roadLevel ?? 0) !== 0
          ? roadLevelTint(p.roadLevel ?? 0)
          : p.kind === 'road' && previewMaxLift > 0
            ? roadLevelTint(1)
            : ACCENT_SAGE;

      this.previewPillBg.clear();
      this.previewPillBg
        .roundRect(-pw * 0.5, -ph * 0.5, pw, ph, 7)
        .fill({ color: 0x131824, alpha: 0.92 })
        .stroke({ width: 1.6, color: pillBorderCol, alpha: 0.95 });
      this.previewPillText.anchor.set(0.5);
      this.previewPill.position.set(ax, ay);
      this.previewPill.scale.set(invScale);
      this.previewPill.visible = true;
    }
  }

  // --- 2. Crisp Vektör Uyarı Rozetleri (Yakınlaştırma Filtresi + Çakışma Önleme + 1 Draw Call) ---

  private syncAlertBadges(vis: GridRect): void {
    const zoom = this.camera.getZoom();
    if (zoom < 0.42 || this.isPipeViewActive()) {
      this.alertLayer.visible = false;
      return;
    }

    const onlyCritical = zoom < 0.72;
    const textures = getSharedAlertTextures();
    const buildings = this.game.state.buildings;
    const maxBadges = 36;
    let used = 0;

    // 64×64 yüksek-DPI doku → dünya ölçeğinde ~22–28px zarif rozet
    const baseScale = clamp(0.42 / zoom, 0.26, 0.54);
    const minWorldDist = 26 / Math.max(0.45, zoom);
    const minWorldDistSq = minWorldDist * minWorldDist;

    this.alertPlacedX.length = 0;
    this.alertPlacedY.length = 0;

    // İki geçiş: önce kritik uyarılar, sonra (zoom >= 0.72 ise) ikincil uyarılar
    const passCount = onlyCritical ? 1 : 2;
    for (let pass = 0; pass < passCount && used < maxBadges; pass++) {
      const wantCritical = pass === 0;
      for (let i = 0; i < buildings.length && used < maxBadges; i++) {
        const b = buildings[i];
        if (b.alerts.length === 0 || b.construction < 1) continue;
        if (b.x + b.w < vis.minX || b.x > vis.maxX || b.y + b.h < vis.minY || b.y > vis.maxY) {
          continue;
        }

        let best: AlertMeta | null = null;
        for (let ai = 0; ai < b.alerts.length; ai++) {
          const meta = ALERT_META[b.alerts[ai]];
          if (!meta) continue;
          if (onlyCritical && !meta.critical) continue;
          if (!best || meta.priority < best.priority) {
            best = meta;
          }
        }
        if (!best || best.critical !== wantCritical) continue;

        const cx = isoX(b.x + b.w * 0.5, b.y + b.h * 0.5);
        const footW = (b.w + b.h) * HALF_W;
        const cy = isoY(b.x + b.w, b.y + b.h) - Math.min(92, footW * 0.58 + b.level * 6) - 8;

        // Aynı bölgede üst üste yığılan rozetleri engelle (kritik olmayanlarda daha sıkı)
        let overlaps = false;
        const distLimitSq = wantCritical ? minWorldDistSq * 0.55 : minWorldDistSq;
        for (let k = 0; k < this.alertPlacedX.length; k++) {
          const dx = cx - this.alertPlacedX[k];
          const dy = cy - this.alertPlacedY[k];
          if (dx * dx + dy * dy < distLimitSq) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        const tex = textures.get(best.kind);
        if (!tex) continue;

        const sp = this.getAlertPoolSprite(used++);
        if (sp.texture !== tex) sp.texture = tex;
        sp.position.set(cx, cy);
        sp.scale.set(wantCritical ? baseScale * 1.05 : baseScale * 0.92);
        sp.visible = true;

        this.alertPlacedX.push(cx);
        this.alertPlacedY.push(cy);
      }
    }

    for (let i = used; i < this.alertPool.length; i++) {
      this.alertPool[i].visible = false;
    }
    this.alertLayer.visible = used > 0;
  }

  private getAlertPoolSprite(index: number): Sprite {
    if (index < this.alertPool.length) {
      return this.alertPool[index];
    }
    const sp = new Sprite(Texture.EMPTY);
    sp.anchor.set(0.5);
    this.alertLayer.addChild(sp);
    this.alertPool.push(sp);
    return sp;
  }

  // --- Gerçek Zamanlı Hava/Mevsim/Afet Atmosferi & Araç Takip Kamerası ---

  private toFollowedVehicle(v: VehicleAgent): ModernFollowedVehicle {
    // Rol ve üretilmiş güzergâh etiketleri etkin dilde yeniden yazılır (dil değişimi anında yansır)
    const meta = buildVehicleMeta(v.id, v.kind);
    if (v.taxi && v.kind === 'taxi') {
      const phase = v.pathIdx < v.taxi.pickupIdx ? 'pickup' : v.pathIdx < v.taxi.dropIdx ? 'ride' : 'back';
      const stand = catText('bld', 'taxi_depot');
      const from = v.originLabel ? catText('bld', v.originLabel) : stand;
      const to = v.destLabel ? catText('bld', v.destLabel) : stand;
      return {
        id: v.id,
        kind: 'taxi',
        citizenName: v.citizenName,
        roleLabel: t(`ctrl.follow.role.taxi.${phase}`),
        originLabel: phase === 'pickup' ? stand : phase === 'ride' ? from : to,
        destLabel: phase === 'pickup' ? from : phase === 'ride' ? to : stand,
        speedKmh: v.speedKmh,
        gx: Math.round(v.curGx * 10) / 10,
        gy: Math.round(v.curGy * 10) / 10,
      };
    }
    return {
      id: v.id,
      kind: v.kind,
      citizenName: v.citizenName,
      roleLabel: meta.roleLabel,
      originLabel: v.metaRoute && v.originLabel !== '' ? meta.originLabel : tripPlaceText(v.originLabel),
      destLabel: v.metaRoute && v.destLabel !== '' ? meta.destLabel : tripPlaceText(v.destLabel),
      speedKmh: v.speedKmh,
      gx: Math.round(v.curGx * 10) / 10,
      gy: Math.round(v.curGy * 10) / 10,
    };
  }

  private toFollowedTransitVehicle(tv: TransitVehicleAgent): ModernFollowedVehicle {
    const kind: ModernFollowedVehicle['kind'] = tv.kind === 'tram' || tv.kind === 'train' ? 'tram' : 'bus';
    const vKind: VehicleKind = tv.kind === 'bus' ? 'bus' : 'tram';
    const lineLabel = transitAgentLineLabel(tv.lineName, tv.lineId, tv.kind);
    return {
      id: tv.id,
      kind,
      citizenName: tv.citizenName,
      roleLabel: buildVehicleMeta(tv.id, vKind, lineLabel).roleLabel,
      originLabel: transitStopLabel(tv, tv.segIdx),
      destLabel: transitStopLabel(tv, tv.nextStop),
      speedKmh: tv.speedKmh,
      gx: Math.round(tv.curGx * 10) / 10,
      gy: Math.round(tv.curGy * 10) / 10,
    };
  }

  private findVehicleTargetById(
    id: number,
  ): {
    screenX: number;
    screenY: number;
    snap: ModernFollowedVehicle;
    vehicle?: VehicleAgent;
    transitVehicle?: TransitVehicleAgent;
  } | null {
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.id === id) {
        return { screenX: v.screenX, screenY: v.screenY, snap: this.toFollowedVehicle(v), vehicle: v };
      }
    }
    for (let i = 0; i < this.transitVehicles.length; i++) {
      const tv = this.transitVehicles[i];
      if (tv.id === id) {
        return {
          screenX: tv.screenX,
          screenY: tv.screenY,
          snap: this.toFollowedTransitVehicle(tv),
          transitVehicle: tv,
        };
      }
    }
    return null;
  }

  private updateFollowedVehicleCamera(dt: number): void {
    const g = this.followRingLayer;
    if (this.followedVehicleId === null) {
      if (g.visible) {
        g.clear();
        g.visible = false;
      }
      return;
    }

    const found = this.findVehicleTargetById(this.followedVehicleId);
    if (!found) {
      this.followedVehicleId = null;
      g.clear();
      g.visible = false;
      return;
    }

    // Kamerayı yumuşakça takip edilen aracın merkezine çek
    this.camera.followWorld(found.screenX, found.screenY, dt);

    if (this.isPipeViewActive()) {
      if (g.visible) {
        g.clear();
        g.visible = false;
      }
      return;
    }

    // Takip edilen aracın kalan A* rotası boyunca Adaçayı (#3ec49a) kesikli/parlayan rota çizgisi + varış halkası
    g.clear();
    g.visible = true;
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.4);

    const veh = found.vehicle;
    if (veh && veh.path && veh.path.length >= 2 && veh.pathIdx < veh.path.length - 1) {
      const path = veh.path;
      const startNodeIdx = veh.pathIdx + 1;

      // 1) Yumuşak yarı saydam parlayan yol izi
      g.moveTo(found.screenX, found.screenY + 1);
      for (let i = startNodeIdx; i < path.length; i++) {
        const n = path[i];
        g.lineTo(isoX(n.x + 0.5, n.y + 0.5), isoY(n.x + 0.5, n.y + 0.5));
      }
      g.stroke({
        width: 5.5,
        color: ACCENT_SAGE,
        alpha: 0.16 + pulse * 0.08,
        cap: 'round',
        join: 'round',
      });

      // 2) Kesikli Adaçayı (#3ec49a) yönlendirme çizgisi
      let prevX = found.screenX;
      let prevY = found.screenY + 1;
      for (let i = startNodeIdx; i < path.length; i++) {
        const n = path[i];
        const nx = isoX(n.x + 0.5, n.y + 0.5);
        const ny = isoY(n.x + 0.5, n.y + 0.5);
        drawDashedLine(g, prevX, prevY, nx, ny, 9, 6);
        prevX = nx;
        prevY = ny;
      }
      g.stroke({
        width: 2.5,
        color: ACCENT_SAGE,
        alpha: 0.72 + pulse * 0.18,
        cap: 'round',
        join: 'round',
      });

      // 3) Hedef noktasında küçük varış halkası
      const goal = path[path.length - 1];
      const goalX = isoX(goal.x + 0.5, goal.y + 0.5);
      const goalY = isoY(goal.x + 0.5, goal.y + 0.5);
      g.ellipse(goalX, goalY, 13 + pulse * 3.2, 6.5 + pulse * 1.6).stroke({
        width: 1.6,
        color: ACCENT_SAGE,
        alpha: 0.34 + (1 - pulse) * 0.3,
      });
      g.ellipse(goalX, goalY, 8.2, 4.1)
        .fill({ color: ACCENT_SAGE, alpha: 0.22 })
        .stroke({ width: 2.0, color: ACCENT_SAGE, alpha: 0.92 });
      g.circle(goalX, goalY, 2.3).fill({ color: 0xe6fff6, alpha: 0.95 });
    } else if (found.transitVehicle && found.transitVehicle.stops.length >= 2) {
      const tv = found.transitVehicle;
      const nextStop = tv.stops[(tv.segIdx + 1) % tv.stops.length];
      const goalX = isoX(nextStop.x + 0.5, nextStop.y + 0.5);
      const goalY = isoY(nextStop.x + 0.5, nextStop.y + 0.5);
      drawDashedLine(g, found.screenX, found.screenY + 1, goalX, goalY, 9, 6);
      g.stroke({ width: 2.4, color: ACCENT_SAGE, alpha: 0.76, cap: 'round' });
      g.ellipse(goalX, goalY, 8.5, 4.25)
        .fill({ color: ACCENT_SAGE, alpha: 0.22 })
        .stroke({ width: 2.0, color: ACCENT_SAGE, alpha: 0.9 });
    }

    // Takip edilen aracın altında zarif Adaçayı (#3ec49a) nabız halkası
    const rxOuter = 19 + pulse * 4.5;
    const ryOuter = 9.5 + pulse * 2.25;
    g.ellipse(found.screenX, found.screenY + 2, rxOuter, ryOuter).stroke({
      width: 1.8,
      color: ACCENT_SAGE,
      alpha: 0.32 + (1 - pulse) * 0.28,
    });
    g.ellipse(found.screenX, found.screenY + 2, 13.5, 6.8)
      .fill({ color: ACCENT_SAGE, alpha: 0.18 })
      .stroke({ width: 2.3, color: ACCENT_SAGE, alpha: 0.94 });
  }

  private syncAtmosphereState(): void {
    const ext = this.game.state as unknown as RuntimeStateExt;
    const wObj = ext.weather;
    const dObj = ext.activeDisaster;

    const season = normalizeWeatherSeason(wObj?.season, this.game.state.date.m);
    const simCond = normalizeWeatherCondition(wObj?.condition) ?? 'sunny';
    const disaster = normalizeDisasterKind(dObj);

    // Fotoğraf Modu önizlemesi varsa öncelikli; yoksa fırtına afetinde yağmur devreye girer
    const cond: WeatherCondition =
      this.weatherPreview !== null ? this.weatherPreview : disaster === 'storm' ? 'rain' : simCond;

    this.effectiveWeather = cond;
    this.activeDisasterKind = disaster;

    // Deprem afeti başladığında kısa yumuşak kamera sarsıntısı tetikle
    if (disaster === 'quake') {
      const qKey = `${dObj?.id ?? ''}:${dObj?.startedTick ?? dObj?.startDay ?? ''}:${this.game.state.date.y}-${this.game.state.date.m}`;
      if (qKey !== this.lastQuakeKey) {
        this.lastQuakeKey = qKey;
        this.camera.triggerShake(2.6, 5.5);
      }
    } else if (this.lastQuakeKey !== '') {
      this.lastQuakeKey = '';
    }

    const atmoKey = `${this.daylight.groundTint}|${this.daylight.buildingTint}|${season}|${cond}|${disaster ?? ''}`;
    if (atmoKey === this.lastAtmosphereKey) return;
    this.lastAtmosphereKey = atmoKey;

    let groundTint = this.daylight.groundTint;
    let buildingTint = this.daylight.buildingTint;
    let roadTint = groundTint;
    let forestTint = groundTint;

    // Mevsimsel ağaç tonlaması (sıfır ekstra doku/draw-call!)
    if (season === 'autumn') {
      forestTint = mixColor(forestTint, 0xe49d56, 0.48);
    } else if (season === 'winter') {
      forestTint = mixColor(forestTint, 0xc7ddf0, 0.42);
    }

    // Hava durumu atmosfer & zemin/yol/çatı tonlaması
    const isStorm = disaster === 'storm' && this.weatherPreview === null;
    if (cond === 'rain') {
      const k = isStorm ? 0.36 : 0.22;
      groundTint = mixColor(groundTint, 0x9fb5cc, k);
      buildingTint = mixColor(buildingTint, 0xa8bcd4, k * 0.9);
      forestTint = mixColor(forestTint, 0x8ea7be, k * 0.85);
      // Yağmurda ıslak koyulaşan asfalt
      roadTint = mixColor(groundTint, 0x627790, isStorm ? 0.42 : 0.3);
    } else if (cond === 'snow') {
      // Kış soğuk atmosferi + zemin ve çatılarda hafif kış beyazı tonlama
      groundTint = mixColor(groundTint, 0xdcebf8, 0.32);
      buildingTint = mixColor(buildingTint, 0xe4effa, 0.24);
      roadTint = mixColor(groundTint, 0xcbd9e8, 0.24);
      forestTint = mixColor(forestTint, 0xd9e8f6, 0.48);
    } else if (cond === 'fog') {
      groundTint = mixColor(groundTint, 0xd4dee8, 0.18);
      buildingTint = mixColor(buildingTint, 0xd8e2ec, 0.15);
      roadTint = mixColor(roadTint, 0xcfdbe6, 0.16);
      forestTint = mixColor(forestTint, 0xcbd8e4, 0.18);
    } else if (cond === 'cloudy') {
      groundTint = mixColor(groundTint, 0xc4cfdc, 0.14);
      buildingTint = mixColor(buildingTint, 0xc8d3e0, 0.12);
      roadTint = mixColor(roadTint, 0xbfc9d6, 0.14);
    }

    // Sıcak dalgası afeti: altın pus sıcaklığı
    if (disaster === 'heatwave' && this.weatherPreview === null) {
      groundTint = mixColor(groundTint, 0xffce82, 0.26);
      buildingTint = mixColor(buildingTint, 0xffd796, 0.22);
      forestTint = mixColor(forestTint, 0xebb766, 0.22);
    }

    const prevBldTint = this.effectiveBuildingTint;
    this.effectiveBuildingTint = buildingTint;

    this.weatherGroundTint = groundTint;
    this.weatherRoadTint = roadTint;
    this.weatherForestTint = forestTint;
    this.lastAppliedGrade = '';
    this.applyDayGrade();

    if (prevBldTint !== buildingTint) {
      this.dirtyBuildings = true;
    }

    if (this.mounted) {
      let bgCol = mixColor(0x172030, 0x0c111c, this.daylight.night);
      if (isStorm) bgCol = mixColor(bgCol, 0x0b1320, 0.45);
      else if (cond === 'snow') bgCol = mixColor(bgCol, 0x1d2b3e, 0.35);
      else if (disaster === 'heatwave' && this.weatherPreview === null) bgCol = mixColor(bgCol, 0x2a1f16, 0.28);
      this.app.renderer.background.color = bgCol;
    }
  }

  private updateWeatherVisuals(dt: number, visGrid: GridRect): void {
    const cond = this.effectiveWeather;
    const isStorm = this.activeDisasterKind === 'storm' && this.weatherPreview === null;
    const isHeatwave = this.activeDisasterKind === 'heatwave' && this.weatherPreview === null;

    // Güneşli / bulutlu havalarda (afet yoksa) 0 işlem ve weatherLayer.visible = false!
    const hasEffect = cond === 'rain' || cond === 'snow' || cond === 'fog' || isStorm || isHeatwave;
    if (!hasEffect) {
      if (this.weatherLayer.visible) {
        this.weatherLayer.clear();
        this.weatherLayer.visible = false;
      }
      if (this.wetRoadSheenLayer.visible) {
        this.wetRoadSheenLayer.clear();
        this.wetRoadSheenLayer.visible = false;
      }
      return;
    }

    const pipeView = this.isPipeViewActive();

    // Yağmurda görünür yollarda hafif ıslak parlama (~8Hz, sıfır GC)
    if (cond === 'rain' && !pipeView && this.roadCells.length > 0 && this.quality.level !== 'low') {
      this.wetSheenTimer += dt;
      if (this.wetSheenTimer >= 0.12) {
        this.wetSheenTimer = 0;
        this.renderWetRoadSheen(visGrid, isStorm);
      }
    } else if (this.wetRoadSheenLayer.visible) {
      this.wetRoadSheenLayer.clear();
      this.wetRoadSheenLayer.visible = false;
    }

    const g = this.weatherLayer;

    const { width: vw, height: vh } = this.camera.getViewportSize();
    if (vw <= 1 || vh <= 1) return;

    g.visible = true;
    g.alpha = pipeView ? 0.25 : 1;
    g.clear();

    const simPaused = this.game.state.paused || this.game.state.speed === 0;
    const animDt = simPaused ? dt * 0.25 : dt;

    if (cond === 'rain' || isStorm) {
      // Serin yağmur / fırtına atmosfer perdesi
      const veilAlpha = isStorm ? 0.17 : 0.075;
      g.rect(0, 0, vw, vh).fill({ color: isStorm ? 0x142033 : 0x24364c, alpha: veilAlpha });

      // Fırtınada yumuşak uzak bulut parıltısı (asla göz yormayan hafif nabız)
      if (isStorm) {
        const flashWave = Math.sin(this.elapsed * 2.1) * Math.sin(this.elapsed * 5.7 + 1.3);
        if (flashWave > 0.92) {
          g.rect(0, 0, vw, vh * 0.45).fill({ color: 0xcce3ff, alpha: (flashWave - 0.92) * 1.1 });
        }
      }

      const activeCount = Math.round((isStorm ? this.rainCount : 118) * this.quality.weather);
      const slant = isStorm ? 0.26 : 0.18;
      const speedScale = isStorm ? 1.32 : 1.0;

      for (let i = 0; i < activeCount; i++) {
        let rx = this.rainX[i] - this.rainSpeed[i] * speedScale * slant * animDt;
        let ry = this.rainY[i] + this.rainSpeed[i] * speedScale * animDt;
        if (ry > 1.04) {
          ry -= 1.08;
          rx = (rx + 0.37) % 1;
        }
        if (rx < -0.04) rx += 1.08;
        this.rainX[i] = rx;
        this.rainY[i] = ry;

        const sx = rx * vw;
        const sy = ry * vh;
        const len = this.rainLen[i] * (isStorm ? 1.25 : 1.0);
        g.moveTo(sx, sy).lineTo(sx - len * slant * 1.35, sy + len);
      }
      g.stroke({
        width: isStorm ? 1.4 : 1.15,
        color: 0xd0e6fa,
        alpha: isStorm ? 0.42 : 0.3,
        cap: 'round',
      });
    } else if (cond === 'snow') {
      // Soğuk kış atmosferi
      g.rect(0, 0, vw, vh).fill({ color: 0xdbeafe, alpha: 0.08 });

      const flakes = Math.round(this.snowCount * this.quality.weather);
      for (let i = 0; i < flakes; i++) {
        const drift = Math.sin(this.elapsed * 0.95 + this.snowPhase[i]) * 0.018;
        let sxN = this.snowX[i] + drift * animDt;
        let syN = this.snowY[i] + this.snowSpeed[i] * animDt;
        if (syN > 1.03) {
          syN -= 1.06;
          sxN = (sxN + 0.29) % 1;
        }
        if (sxN < -0.02) sxN += 1.04;
        else if (sxN > 1.02) sxN -= 1.04;
        this.snowX[i] = sxN;
        this.snowY[i] = syN;

        g.circle(sxN * vw, syN * vh, this.snowR[i]);
      }
      g.fill({ color: 0xf4f9ff, alpha: 0.68 });
    } else if (cond === 'fog') {
      // Yumuşak yarı saydam katmanlı sabah sisi
      g.rect(0, 0, vw, vh).fill({ color: 0xd8e3ee, alpha: 0.14 });
      const banks = Math.max(1, Math.round(4 * this.quality.weather));
      for (let i = 0; i < banks; i++) {
        const phase = this.elapsed * (0.045 + i * 0.012) + i * 1.9;
        const cx = ((Math.sin(phase) * 0.35 + 0.5) * vw);
        const cy = (0.18 + i * 0.22) * vh + Math.cos(phase * 0.8) * 18;
        g.ellipse(cx, cy, vw * (0.42 + (i % 2) * 0.14), vh * 0.18).fill({
          color: 0xe6eef6,
          alpha: 0.095,
        });
      }
    }

    if (isHeatwave) {
      // Sıcak dalgası altın pus
      const pulse = 0.075 + 0.025 * Math.sin(this.elapsed * 2.1);
      g.rect(0, 0, vw, vh).fill({ color: 0xf59e0b, alpha: pulse });
      g.ellipse(vw * 0.5, 0, vw * 0.72, vh * 0.26).fill({ color: 0xfde68a, alpha: 0.07 });
    }
  }

  private renderWetRoadSheen(vis: GridRect, isStorm: boolean): void {
    const g = this.wetRoadSheenLayer;
    g.clear();
    g.visible = true;

    const grid = this.game.state.grid;
    const { w } = grid;
    const roadElev = getGridRoadElev(grid);
    const t = this.elapsed;
    let drawn = 0;
    const maxGlints = 64;

    for (let i = 0; i < this.roadCells.length && drawn < maxGlints; i++) {
      const idx = this.roadCells[i];
      if (roadElev && roadElev[idx] === 2) continue;
      const x = idx % w;
      const y = (idx - x) / w;
      if (x < vis.minX || x > vis.maxX || y < vis.minY || y > vis.maxY) continue;
      if ((x * 7 + y * 13) % 5 !== 0) continue;
      const shimmer = Math.sin(t * 2.4 + x * 0.9 + y * 0.7);
      if (shimmer < 0.2) continue;

      const liftY = roadElev && isElevatedRoadCode(roadElev[idx]) ? deckField.surfaceZ(grid, idx, 0) - terrainField.zCell(x, y) : 0;
      const px = isoX(x + 0.5, y + 0.5);
      const py = isoY(x + 0.5, y + 0.5) - liftY;
      const len = 5 + shimmer * 5;
      g.moveTo(px - len, py - len * 0.45).lineTo(px + len, py + len * 0.45);
      drawn++;
    }

    if (drawn > 0) {
      g.stroke({
        width: 1.4,
        color: 0xc2dbf5,
        alpha: isStorm ? 0.24 : 0.18,
        cap: 'round',
      });
    }
  }

  private clearVehicles(): void {
    for (let i = 0; i < this.vehicles.length; i++) {
      this.vehicles[i].sprite.destroy();
    }
    this.vehicles = [];
  }

  private clearTransitVehicles(): void {
    for (let i = 0; i < this.transitVehicles.length; i++) {
      this.transitVehicles[i].sprite.destroy();
      const cars = this.transitVehicles[i].cars;
      for (let k = 0; k < cars.length; k++) cars[k].destroy();
    }
    this.transitVehicles = [];
    this.transitTraffic.setMovers([]);
  }

  private getPedestrianPoolSprite(index: number, tex: Texture): Sprite {
    if (index < this.pedestrianPool.length) {
      const sp = this.pedestrianPool[index];
      if (sp.texture !== tex) sp.texture = tex;
      return sp;
    }
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.88);
    this.pedestrianLayer.addChild(sp);
    this.pedestrianPool.push(sp);
    return sp;
  }

  private clearPedestrians(): void {
    for (let i = 0; i < this.pedestrianPool.length; i++) {
      this.pedestrianPool[i].destroy();
    }
    this.pedestrianPool = [];
    this.pedestrians = [];
    this.pedestrianSpawnPool = [];
    this.dirtyPedestrianSpawn = true;
    this.lastPedestrianSpawnSig = '';
    this.pedestrianLayer.visible = false;
  }

  private clearBuildingSprites(): void {
    for (const [, rec] of this.buildingSprites) {
      rec.sprite.destroy();
    }
    this.buildingSprites.clear();
  }

  private clearPylonSprites(): void {
    for (const [, sp] of this.pylonSprites) {
      sp.destroy();
    }
    this.pylonSprites.clear();
    this.pylonTowerCells = [];
  }

  private getShadowPoolSprite(index: number, tex: Texture): Sprite {
    if (index < this.shadowPool.length) {
      const sp = this.shadowPool[index];
      if (sp.texture !== tex) sp.texture = tex;
      return sp;
    }
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.5);
    this.shadowLayer.addChild(sp);
    this.shadowPool.push(sp);
    return sp;
  }

  private getNightLightPoolSprite(index: number, tex: Texture): Sprite {
    if (index < this.nightLightPool.length) {
      const sp = this.nightLightPool[index];
      if (sp.texture !== tex) sp.texture = tex;
      return sp;
    }
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.5);
    this.windowGlowLayer.addChild(sp);
    this.nightLightPool.push(sp);
    return sp;
  }

  private getLampGlowPoolSprite(index: number, tex: Texture): Sprite {
    if (index < this.lampGlowPool.length) {
      const sp = this.lampGlowPool[index];
      if (sp.texture !== tex) sp.texture = tex;
      return sp;
    }
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.5);
    this.lampGlowLayer.addChild(sp);
    this.lampGlowPool.push(sp);
    return sp;
  }

  private getVehicleLightPoolSprite(index: number, tex: Texture): Sprite {
    if (index < this.vehicleLightPool.length) {
      const sp = this.vehicleLightPool[index];
      if (sp.texture !== tex) sp.texture = tex;
      return sp;
    }
    const sp = new Sprite(tex);
    sp.anchor.set(0.5, 0.5);
    this.vehicleLightsLayer.addChild(sp);
    this.vehicleLightPool.push(sp);
    return sp;
  }

  private clearShadowPool(): void {
    for (let i = 0; i < this.shadowPool.length; i++) {
      this.shadowPool[i].destroy();
    }
    this.shadowPool = [];
    this.lastShadowSig = '';
    this.shadowLayer.visible = false;
  }

  private clearNightLightPool(): void {
    for (let i = 0; i < this.nightLightPool.length; i++) {
      this.nightLightPool[i].destroy();
    }
    this.nightLightPool = [];
    for (let i = 0; i < this.lampGlowPool.length; i++) {
      this.lampGlowPool[i].destroy();
    }
    this.lampGlowPool = [];
    for (let i = 0; i < this.lampPostPool.length; i++) {
      this.lampPostPool[i].destroy();
    }
    this.lampPostPool = [];
    this.lampSpotCount = 0;
    this.lastLampSig = '';
    this.cachedLampGrid = null;
    this.lastNightSig = '';
    this.cachedNightGrid = null;
    this.staticNightLightsLayer.visible = false;
  }

  private clearVehicleLightPool(): void {
    for (let i = 0; i < this.vehicleLightPool.length; i++) {
      this.vehicleLightPool[i].destroy();
    }
    this.vehicleLightPool = [];
    this.vehicleLightsLayer.visible = false;
  }

  private clearAlertPool(): void {
    for (let i = 0; i < this.alertPool.length; i++) {
      this.alertPool[i].destroy();
    }
    this.alertPool = [];
  }

  private clearTileLabels(): void {
    for (let i = 0; i < this.tileLabels.length; i++) {
      this.tileLabels[i].destroy();
    }
    this.tileLabels = [];
  }

  private clearDistrictLabels(): void {
    this.districtLabelBg.clear();
    for (let i = 0; i < this.districtLabels.length; i++) {
      this.districtLabels[i].destroy();
    }
    this.districtLabels = [];
  }
}
