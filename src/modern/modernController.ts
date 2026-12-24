// Kentora — Kontrolcü, Araçlar, Önizleme, Girdi, Ses ve Simülasyon Döngüsü.

import { ctl } from '../controller';
import { EmergencyNotices } from './emergencyNotices';
import { forecastPlacement, isSurfacePump } from './sim/waterQuality';
import { modernSound, type ModernAudioSettings, type ModernWeather } from './audio/modernSound';
import { loadModernAssets } from './render/modernAssets';
import { ModernRenderer } from './render/modernRenderer';
import { GraphicsSettings } from './render/quality';
import type {
  IModernRenderer,
  ModernFollowedVehicle,
  ModernPreviewCell,
  ModernPreviewState,
  ModernRoadDrawMode,
  ModernZoneDrawMode,
} from './render/modernRenderTypes';
import {
  BUILDING_CATALOG,
  BULLDOZE_COST_PER_ITEM,
  MODERN_MILESTONES,
  PIPE_COST_PER_CELL,
  POWER_LINE_COST_PER_CELL,
  ROAD_CATALOG,
  TERRAFORM_COST_BY_MODE,
  ZONE_CATALOG,
} from './sim/catalog';
import { loadCustomMaps, ModernGame, saveCustomMap } from './sim/modernGame';
import { CitySaves } from './saves/citySaves';
import { saveManager } from './saves/saveManager';
import { toSaveError, type SaveError, type SaveMeta } from './saves/saveTypes';
import { captureThumb } from './saves/thumbnail';
import { TouchInput, type TouchPoint, type TouchToolMode } from './input/touchInput';
import { installTouchSnapGuard } from './input/touchSnap';
import { transitLineCost } from './sim/transitRoutes';
import {
  ROAD_CODE_TO_TYPE,
  ROAD_TYPE_TO_CODE,
  TERRAIN_FOREST,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  ZONE_TYPE_TO_CODE,
  type ModernActionResult,
  type ModernBuilding,
  type ModernCitizenPost,
  type ModernCustomMapData,
  type ModernDetailedTaxZoneKey,
  type ModernDisasterKind,
  type ModernDistrict,
  type ModernDistrictSpecialization,
  type ModernIntersectionConfig,
  type ModernLoanId,
  type ModernMapId,
  type ModernOptions,
  type ModernOverlay,
  type ModernPolicyId,
  type ModernRoadElevation,
  type ModernRoadType,
  type ModernServiceBudgetKey,
  type ModernTaxZoneKey,
  type ModernTerraformMode,
  type ModernTransitKind,
  type ModernTransitLine,
  type ModernWeatherCondition,
  type ModernZoneType,
} from './sim/types';
import {
  POWER_MAX_WATER_SPAN,
  ROAD_LEVEL_MAX,
  ROAD_LEVEL_MIN,
  longestWaterSpan,
  roadElevCode,
  roadElevLevel,
  type RoadPlanCell,
} from './sim/roadElevation';
import { catText } from './i18n/catalogText';
import { fmtNum, onLangChange, t, tm, type TMsg } from './i18n/i18n';
import { disasterName, resultReason, roadLevelText } from './i18n/simText';
import { isTypingTarget, runShortcut } from './shortcuts';
import { ProgressTracker } from './progress/progressTracker';
import { offerTutorial } from './tutorial/tutorialPref';
import { loadMinimapOpen, saveMinimapOpen } from './ui/minimapPref';

export type ModernToolKind =
  | 'inspect'
  | 'road'
  | 'road_upgrade'
  | 'road_flip'
  | 'zone'
  | 'building'
  | 'power_line'
  | 'pipe'
  | 'transit_line'
  | 'district'
  | 'terraform'
  | 'bulldoze'
  | 'tile_buy';

export type TerraformBrushSize = 1 | 3 | 5 | 7 | 9;
export const TERRAFORM_BRUSH_SIZES: readonly TerraformBrushSize[] = [1, 3, 5, 7, 9];
/** Basılı tutulan fırçanın uygulama aralığı (saniye). */
const TERRAFORM_TICK_SEC = 0.07;
const CONTINUOUS_TERRAFORM: ReadonlySet<ModernTerraformMode> = new Set(['raise', 'lower', 'level', 'smooth']);

export interface ModernTool {
  kind: ModernToolKind;
  roadType?: ModernRoadType;
  roadDrawMode?: ModernRoadDrawMode;
  zoneType?: ModernZoneType;
  zoneDrawMode?: ModernZoneDrawMode;
  buildingTypeId?: string;
  transitKind?: ModernTransitKind;
  districtId?: number;
  terraformMode?: ModernTerraformMode;
}

export type ModernDrawer = 'none' | 'budget' | 'feed' | 'milestones' | 'stats' | 'transit' | 'districts' | 'goals' | 'achievements';
export type ModernToolbarCategory =
  | 'roads'
  | 'zones'
  | 'power'
  | 'water'
  | 'services'
  | 'park'
  | 'transit'
  | 'terraform'
  | 'bulldoze';
export type ModernDayTimeMode = 'cycle' | 'morning' | 'noon' | 'sunset' | 'night';

export interface ModernToast {
  id: number;
  text: string;
  tone: 'info' | 'ok' | 'warn' | 'err';
}

export interface ModernMilestoneBanner {
  index: number;
  name: string;
  pop: number;
  grant: number;
  tileGrants: number;
  summary: string;
}

interface GridPt {
  x: number;
  y: number;
}

const DAYS_PER_SEC: Record<0 | 1 | 2 | 3, number> = {
  0: 0,
  1: 1.25,
  2: 3.2,
  3: 7.5,
};

const ROAD_ZONE_MAX_DIST = 4;
const POWER_WIRE_SPAN_COST = 10;

/** Hat türünün etkin dildeki adı (önizleme ipucu ve bildirimler için). */
function transitKindName(kind: ModernTransitKind): string {
  return t(`ctrl.transit.kind.${kind}`);
}

const TRANSIT_DRAFT_COLORS: Record<ModernTransitKind, number> = {
  bus: 0x38bdf8,
  tram: 0x3ec49a,
  metro: 0xa855f7,
  train: 0xf59e0b,
  ferry: 0x06b6d4,
};

/** Hat türüne göre ilk durak ipucu (etkin dilde). */
function transitStopHint(kind: ModernTransitKind): string {
  return t(`ctrl.transit.stopHint.${kind}`);
}

/**
 * Güzergâh bölümü hatasını gerçek durak numaralarıyla yazar. Simülasyon iki duraklık önizlemede
 * "Durak 1 → Durak 2" üretir; mesajda a/b parametreleri varsa onlar, yoksa metin içindeki numaralar değiştirilir.
 */
function transitSegmentReason(seg: { reason?: string; reasonMsg?: TMsg }, from: number): string {
  const m = seg.reasonMsg;
  if (m?.p && m.p.a !== undefined && m.p.b !== undefined) {
    return tm({ k: m.k, p: { ...m.p, a: String(from), b: String(from + 1) } }, seg.reason ?? '');
  }
  return resultReason(seg).replace(/(\S+) 1 → (\S+) 2/, `$1 ${from} → $2 ${from + 1}`);
}

/** İki nokta arasında kopuksuz (4-komşulu) karo çizgisi üretir. */
function rasterLine4(x0: number, y0: number, x1: number, y1: number): GridPt[] {
  const out: GridPt[] = [{ x: x0, y: y0 }];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (cx !== x1 || cy !== y1) {
    const e2 = 2 * err;
    const stepX = e2 > -dy;
    const stepY = e2 < dx;
    if (stepX && stepY) {
      // Köşe adımı ekleyerek 4-komşulu süreklilik sağla
      if (dx >= dy) {
        cx += sx;
        out.push({ x: cx, y: cy });
        cy += sy;
        out.push({ x: cx, y: cy });
      } else {
        cy += sy;
        out.push({ x: cx, y: cy });
        cx += sx;
        out.push({ x: cx, y: cy });
      }
      err -= dy;
      err += dx;
    } else if (stepX) {
      err -= dy;
      cx += sx;
      out.push({ x: cx, y: cy });
    } else if (stepY) {
      err += dx;
      cy += sy;
      out.push({ x: cx, y: cy });
    }
  }
  return out;
}

/** 3 noktalı kuadratik Bezier eğrisini 4-komşulu karo dizisine dönüştürür. */
function rasterQuadraticBezier(p0: GridPt, p1: GridPt, p2: GridPt): GridPt[] {
  const chord = Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const steps = Math.max(8, Math.min(260, Math.ceil(chord * 2.2)));
  const out: GridPt[] = [];
  const seen = new Set<string>();
  let prev: GridPt | null = null;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const gx = Math.round(mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x);
    const gy = Math.round(mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y);
    if (prev) {
      const seg = rasterLine4(prev.x, prev.y, gx, gy);
      for (const pt of seg) {
        const key = `${pt.x},${pt.y}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push(pt);
        }
      }
    } else {
      seen.add(`${gx},${gy}`);
      out.push({ x: gx, y: gy });
    }
    prev = { x: gx, y: gy };
  }
  return out;
}

function rasterRect(p0: GridPt, p1: GridPt): GridPt[] {
  const minX = Math.min(p0.x, p1.x);
  const maxX = Math.max(p0.x, p1.x);
  const minY = Math.min(p0.y, p1.y);
  const maxY = Math.max(p0.y, p1.y);
  const out: GridPt[] = [];
  // Çok dev seçimleri makul üst sınırla koru
  const maxCells = 1600;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      out.push({ x, y });
      if (out.length >= maxCells) return out;
    }
  }
  return out;
}

function hasZonableRoadNear(game: ModernGame, x: number, y: number): { zonable: boolean; highwayOnly: boolean } {
  const { w, h, road } = game.state.grid;
  const minY = Math.max(0, y - ROAD_ZONE_MAX_DIST);
  const maxY = Math.min(h - 1, y + ROAD_ZONE_MAX_DIST);
  const minX = Math.max(0, x - ROAD_ZONE_MAX_DIST);
  const maxX = Math.min(w - 1, x + ROAD_ZONE_MAX_DIST);
  let highwayFound = false;

  for (let yy = minY; yy <= maxY; yy++) {
    const row = yy * w;
    for (let xx = minX; xx <= maxX; xx++) {
      const rc = road[row + xx];
      if (rc === 0) continue;
      const rt = ROAD_CODE_TO_TYPE[rc];
      if (rt && ROAD_CATALOG[rt].zonable) {
        return { zonable: true, highwayOnly: false };
      }
      if (rc === ROAD_TYPE_TO_CODE.highway || rc === ROAD_TYPE_TO_CODE.highway_ramp) {
        highwayFound = true;
      }
    }
  }
  return { zonable: false, highwayOnly: highwayFound };
}

export class ModernController {
  game: ModernGame | null = null;
  renderer: IModernRenderer | null = null;

  tool: ModernTool = { kind: 'inspect' };
  activeCategory: ModernToolbarCategory | null = null;
  selectedRoadType: ModernRoadType = 'road_2l';
  roadDrawMode: ModernRoadDrawMode = 'straight';
  /** Yol inşa kotu: −1 tünel, 0 zemin (otomatik köprü/viyadük), +1..+4 yükseltilmiş. */
  roadLevel = 0;
  selectedZoneType: ModernZoneType = 'res_low';
  zoneDrawMode: ModernZoneDrawMode = 'brush';
  selectedTerraformMode: ModernTerraformMode = 'raise';
  terraformBrushSize: TerraformBrushSize = 5;
  /** Fırça gücü: 1 hafif, 2 orta, 3 güçlü. */
  terraformStrength: 1 | 2 | 3 = 2;
  /** Sürmekte olan arazi fırçası darbesinin toplam maliyeti (canlı gösterim). */
  terraformStrokeCost = 0;
  private terraformStroke: { id: number; target: number; accum: number; applied: number } | null = null;
  private terraformStrokeSeq = 1;

  overlay: ModernOverlay = 'none';
  private autoOverlay: ModernOverlay | null = null;
  drawer: ModernDrawer = 'none';
  overlayMenuOpen = false;
  hudHidden = false;
  shortcutsOpen = false;
  /** Hedef bildirimleri ve bu tarayıcının başarımları. */
  readonly progress = new ProgressTracker();
  minimapOpen = loadMinimapOpen();

  selectedBuildingId: number | null = null;
  selectedIntersection: GridPt | null = null;
  followedVehicle: ModernFollowedVehicle | null = null;
  transitStops: GridPt[] = [];
  selectedDistrictId: number | null = null;
  districtBrushSize = 4;
  starterGuideDismissed = false;
  utilityCrisisDismissedPower = false;
  utilityCrisisDismissedWater = false;
  hoveredCell: GridPt | null = null;
  preview: ModernPreviewState | null = null;

  dayHour = 10.5;
  dayTimeMode: ModernDayTimeMode = 'cycle';
  weatherPreview: ModernWeatherCondition | null = null;
  photoFlashText: string | null = null;
  mapEditorMode = false;
  editorMapName = t('ctrl.editor.defaultMapName');
  editorMapId: string | null = null;
  assetsReady = false;
  assetsLoading = false;

  readonly graphics = new GraphicsSettings(() => {
    this.renderer?.setQuality(this.graphics.profile);
    this.emit();
  });

  /** Kaydet / Yükle penceresi; `leaveBlocked`: çıkış kaydı yazılamadığı için açıldı. */
  saveDialogOpen = false;
  leaveBlocked = false;
  readonly citySaves = new CitySaves({
    game: () => (this.game && !this.mapEditorMode ? this.game : null),
    thumb: () => captureThumb(ctl.app),
    onAutosaveError: (err) => this.toast(t('save.autoFailed', { reason: t(`save.err.${err.code}`) }), 'warn'),
  });

  /** Süren ve yeni biten yangın/suç olaylarının bildirim listesi. */
  readonly emergencyNotices = new EmergencyNotices();
  private lastSirenMs = 0;
  private noticesPending = false;
  private noticesEmitMs = 0;

  toasts: ModernToast[] = [];
  milestoneBanner: ModernMilestoneBanner | null = null;
  popDelta = 0;

  version = 0;

  private listeners = new Set<() => void>();
  private toastId = 0;
  private milestoneTimer: ReturnType<typeof setTimeout> | null = null;
  private photoFlashTimer: ReturnType<typeof setTimeout> | null = null;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private dayAccum = 0;
  private lastEmitMs = 0;
  /** Kısıtlanan son güncelleme: sonraki karelerde çizilir (fare durunca önizleme çubuğu eski kalmasın). */
  private emitPending = false;
  private lastAmbienceUpdateMs = 0;
  private lastFollowSyncMs = 0;
  private lastKnownPop = 0;
  private lastKnownMilestone = -1;
  private lastKnownDisasterTick = -1;
  private approxZoom = 0.92;

  // İşaretçi sürükleme / eğri durumları
  private dragging = false;
  private dragStart: GridPt | null = null;
  private dragPath: GridPt[] = [];
  private dragPathSeen = new Set<string>();
  private curvePoints: GridPt[] = [];
  private rightClickStart: { x: number; y: number } | null = null;
  private cleanupInput: (() => void) | null = null;
  private soundUnsub: (() => void) | null = null;
  private firstGestureCleanup: (() => void) | null = null;

  constructor() {
    ctl.registerModernUnmount(() => this.unmount());
    // Dil değişince denetleyicinin tuttuğu önizleme metinlerini yeniden üret ve arayüzü yenile
    onLangChange(() => this.refreshForLanguage());
  }

  /** Etkin dil değişti: canlı önizleme etiketini yeniden hesapla ve abonelere bildir. */
  private refreshForLanguage(): void {
    if (this.game && this.hoveredCell && !this.dragging) {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(): void {
    this.version++;
    this.emitPending = false;
    this.lastEmitMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const fn of this.listeners) fn();
  }

  private emitThrottled(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastEmitMs >= 110) {
      this.emit();
    } else {
      this.emitPending = true;
    }
  }

  get selectedBuilding(): ModernBuilding | null {
    if (!this.game || this.selectedBuildingId === null) return null;
    const found = this.game.state.buildings.find((b) => b.id === this.selectedBuildingId) ?? null;
    if (!found) {
      this.selectedBuildingId = null;
    }
    return found;
  }

  get fps(): number {
    return this.renderer ? Math.round(this.renderer.getFps()) : 60;
  }

  hasSave(): boolean {
    return saveManager.hasAny();
  }

  toast(text: string, tone: ModernToast['tone'] = 'info'): void {
    const existing = this.toasts.find((t) => t.text === text);
    if (existing) return;
    const id = ++this.toastId;
    this.toasts.push({ id, text, tone });
    if (this.toasts.length > 3) this.toasts.shift();
    this.emit();
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id);
      this.emit();
    }, 3600);
  }

  dismissMilestoneBanner(): void {
    if (this.milestoneTimer !== null) {
      clearTimeout(this.milestoneTimer);
      this.milestoneTimer = null;
    }
    this.milestoneBanner = null;
    this.emit();
  }

  dismissStarterGuide(): void {
    this.starterGuideDismissed = true;
    this.emit();
  }

  dismissUtilityCrisisBanner(kind: 'power' | 'water' | 'all' = 'all'): void {
    modernSound.play('click');
    if (kind === 'power' || kind === 'all') {
      this.utilityCrisisDismissedPower = true;
    }
    if (kind === 'water' || kind === 'all') {
      this.utilityCrisisDismissedWater = true;
    }
    this.emit();
  }

  focusUtilityCrisis(kind: 'power' | 'water'): void {
    if (!this.game) return;
    modernSound.play('tab');
    this.overlayMenuOpen = false;
    this.activeCategory = kind;
    if (kind === 'power') {
      const curId = this.tool.kind === 'building' ? this.tool.buildingTypeId : undefined;
      const curDef = curId ? BUILDING_CATALOG[curId] : undefined;
      const alreadyPowerTool =
        this.tool.kind === 'power_line' || curDef?.category === 'power';
      if (!alreadyPowerTool) {
        this.setTool({ kind: 'building', buildingTypeId: 'wind_turbine' });
      }
    } else {
      const curId = this.tool.kind === 'building' ? this.tool.buildingTypeId : undefined;
      const curDef = curId ? BUILDING_CATALOG[curId] : undefined;
      const alreadyWaterTool =
        this.tool.kind === 'pipe' ||
        curDef?.category === 'water' ||
        curDef?.category === 'sewage';
      if (!alreadyWaterTool) {
        const s = this.game.state;
        const sewageDeficit = s.sewageUseM3 > 0 && s.sewageUseM3 > s.sewageCapM3;
        const waterDeficit = s.waterUseM3 > 0 && s.waterUseM3 > s.waterProdM3;
        if (sewageDeficit && !waterDeficit) {
          this.setTool({ kind: 'building', buildingTypeId: 'sewage_treatment_small' });
        } else if (waterDeficit) {
          this.setTool({ kind: 'building', buildingTypeId: 'water_tower' });
        } else {
          this.setTool({ kind: 'pipe' });
        }
      }
    }
    this.overlay = kind;
    this.autoOverlay = null;
    this.renderer?.setOverlay(kind);
    this.syncRendererModes();
    this.emit();
  }

  // --- Oyun Başlatma / Yükleme / Yaşam Döngüsü ---

  private computeAmbienceParams(): {
    population: number;
    trafficIntensity: number;
    weather: ModernWeather;
    isNight: boolean;
    zoom: number;
  } {
    const s = this.game?.state;
    const pop = s?.pop ?? 0;
    const traf = s?.trafficStats;
    let trafficIntensity = 0;
    if (traf) {
      const flowLoad = Math.max(0, Math.min(1, (100 - traf.flowPct) / 100));
      const vehLoad = Math.min(
        1,
        (traf.activeCars + traf.activeTrucks * 1.4 + traf.activeTransit * 1.1) / 55,
      );
      trafficIntensity = Math.min(1, flowLoad * 0.55 + vehLoad * 0.55);
    }
    const weather = (this.weatherPreview ?? s?.weather?.condition ?? 'sunny') as ModernWeather;
    const isNight = this.dayHour < 6 || this.dayHour >= 20;
    return {
      population: pop,
      trafficIntensity,
      weather,
      isNight,
      zoom: this.approxZoom,
    };
  }

  private sampleApproxZoom(): void {
    if (!this.renderer || typeof window === 'undefined') return;
    const cx = window.innerWidth * 0.5;
    const cy = window.innerHeight * 0.5;
    const spanPx = 320;
    const p0 = this.renderer.screenToGrid(cx - spanPx * 0.5, cy);
    const p1 = this.renderer.screenToGrid(cx + spanPx * 0.5, cy);
    if (!p0 || !p1) return;
    const gridDist = Math.hypot(p1.gx - p0.gx, p1.gy - p0.gy);
    if (gridDist >= 0.5) {
      const est = spanPx / (gridDist * 45.25);
      this.approxZoom = Math.max(0.35, Math.min(2.2, est));
    }
  }

  private installFirstGestureAudio(): void {
    this.firstGestureCleanup?.();
    if (typeof window === 'undefined') return;
    const onGesture = () => {
      if (!this.game || ctl.screen !== 'modern') return;
      modernSound.unlock();
      modernSound.startAmbience(this.computeAmbienceParams());
      if (modernSound.isUnlocked()) {
        this.firstGestureCleanup?.();
        this.firstGestureCleanup = null;
      }
    };
    window.addEventListener('pointerdown', onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', onGesture, { capture: true, passive: true });
    this.firstGestureCleanup = () => {
      window.removeEventListener('pointerdown', onGesture, true);
      window.removeEventListener('keydown', onGesture, true);
    };
  }

  async startNewCity(
    mapId: ModernMapId,
    cityName: string,
    options: ModernOptions,
    seed = Math.floor(Math.random() * 900_000) + 100_000,
  ): Promise<void> {
    modernSound.unlock();
    modernSound.play('click');
    const game = ModernGame.create(mapId, seed, options);
    const trimmed = cityName.trim();
    if (trimmed) {
      game.state.cityName = trimmed.slice(0, 32);
    }
    await saveManager.init().catch(() => {});
    offerTutorial(game, this.hasSave());
    await this.mountGame(game, false);
    this.toast(t('ctrl.city.founded', { city: game.state.cityName }), 'ok');
  }

  async startMapEditor(baseMapId: ModernMapId, customMap?: ModernCustomMapData): Promise<void> {
    modernSound.unlock();
    modernSound.play('click');
    const seed = Math.floor(Math.random() * 900_000) + 100_000;
    const game = ModernGame.create(baseMapId, seed, {
      unlimitedMoney: true,
      unlockAll: true,
      unlockAllTiles: true,
      disasters: false,
      ...(customMap ? { customMap, customMapId: customMap.id } : {}),
    });
    game.setSpeed(0);
    await this.mountGame(game, true, {
      name: customMap ? customMap.name : t('ctrl.editor.customName', { city: game.state.cityName }),
      id: customMap?.id ?? null,
    });
    this.toast(t('ctrl.editor.ready'), 'info');
  }

  setEditorMapName(name: string): void {
    this.editorMapName = name.slice(0, 40);
    this.emit();
  }

  selectEditorHighway(): void {
    modernSound.play('click');
    this.selectedRoadType = 'highway';
    this.roadDrawMode = 'straight';
    this.setTool({ kind: 'road', roadType: 'highway', roadDrawMode: 'straight' });
  }

  saveEditorMap(): ModernCustomMapData | null {
    if (!this.game) return null;
    const cleanName = this.editorMapName.trim() || t('ctrl.editor.fallbackMapName');
    this.editorMapName = cleanName;
    const exported = this.game.exportCustomMap(cleanName, this.editorMapId ?? undefined);
    const saved = saveCustomMap(exported);
    this.editorMapId = saved.id;
    // Tarayıcı deposu dolu ya da kapalıysa harita yazılmamıştır: "kaydedildi" denmez
    const stored = loadCustomMaps().some((m) => m.id === saved.id && m.createdAt === saved.createdAt);
    modernSound.play(stored ? 'milestone' : 'error');
    this.toast(t(stored ? 'ctrl.editor.saved' : 'ctrl.editor.saveFailed', { name: saved.name }), stored ? 'ok' : 'err');
    this.emit();
    return saved;
  }

  async playFromEditor(): Promise<void> {
    if (!this.game) return;
    const baseMapId = this.game.state.mapId;
    const saved = this.saveEditorMap();
    if (!saved) return;
    await this.startNewCity(baseMapId, saved.name, {
      startMoney: 75_000,
      unlimitedMoney: false,
      unlockAll: false,
      unlockAllTiles: false,
      disasters: false,
      customMap: saved,
      customMapId: saved.id,
    });
  }

  exitEditorToSetup(): void {
    modernSound.play('click');
    this.unmount();
    ctl.openModernSetup();
  }

  /** "Devam Et": en yeni kaydı açar. */
  async loadSavedCity(): Promise<boolean> {
    await saveManager.init();
    const newest = saveManager.newest();
    return newest ? this.loadCity(newest.id) : this.reportSaveError(toSaveError(null), 'ctrl.save.loadFailed');
  }

  /** Verilen kaydı açar; açık bir şehir varsa önce onun çıkış kaydını alır. */
  async loadCity(id: string): Promise<boolean> {
    try {
      await this.citySaves.saveBeforeLeave();
    } catch (err) {
      return this.reportSaveError(toSaveError(err));
    }
    let loaded: { game: ModernGame; meta: SaveMeta };
    try {
      loaded = await saveManager.load(id);
    } catch (err) {
      return this.reportSaveError(toSaveError(err), 'ctrl.save.loadFailed');
    }
    modernSound.unlock();
    modernSound.play('click');
    await this.mountGame(loaded.game, false);
    this.citySaves.attach(loaded.meta, performance.now());
    this.toast(t('ctrl.save.loaded', { city: loaded.game.state.cityName }), 'ok');
    return true;
  }

  /** Son kayıt/yükleme hatasının metin anahtarı (menü ekranlarında bildirim yığını olmadığı için pencere gösterir). */
  lastSaveError: string | null = null;

  private reportSaveError(err: SaveError, key = `save.err.${err.code}`): false {
    console.warn('Kayıt hatası:', err);
    this.lastSaveError = key;
    modernSound.play('error');
    this.toast(t(key), 'err');
    return false;
  }

  /** Hızlı kaydet (Ctrl+S): bağlı kayda yazar, yoksa yeni kayıt açar. */
  async saveCity(): Promise<boolean> {
    if (!this.game || this.mapEditorMode) return false;
    try {
      const res = await this.citySaves.quickSave();
      if (!res) return false;
      modernSound.play('milestone');
      this.toast(t(res.forked ? 'save.forked' : 'save.done', { name: res.meta.name }), res.forked ? 'warn' : 'ok');
      return true;
    } catch (err) {
      return this.reportSaveError(toSaveError(err));
    }
  }

  private async ensureAssetsLoaded(): Promise<void> {
    if (this.assetsReady) return;
    this.assetsLoading = true;
    this.emit();
    try {
      await loadModernAssets();
      this.assetsReady = true;
    } catch (err) {
      console.warn('Modern varlıklar kısmen yüklendi:', err);
      this.assetsReady = true;
    } finally {
      this.assetsLoading = false;
    }
  }

  private async mountGame(
    game: ModernGame,
    editorMode = false,
    editorMeta?: { name: string; id: string | null },
  ): Promise<void> {
    this.unmount();

    await this.ensureAssetsLoaded();

    this.game = game;
    this.mapEditorMode = editorMode;
    this.editorMapName = editorMeta?.name ?? game.state.cityName;
    this.editorMapId = editorMeta?.id ?? null;
    this.tool = editorMode
      ? { kind: 'terraform', terraformMode: this.selectedTerraformMode }
      : { kind: 'inspect' };
    this.activeCategory = null;
    this.roadLevel = 0;
    this.overlay = 'none';
    this.autoOverlay = null;
    this.drawer = 'none';
    this.overlayMenuOpen = false;
    this.hudHidden = false;
    this.shortcutsOpen = false;
    this.selectedBuildingId = null;
    this.selectedIntersection = null;
    this.followedVehicle = null;
    this.transitStops = [];
    this.selectedDistrictId = game.state.districts[0]?.id ?? null;
    this.starterGuideDismissed = editorMode;
    this.utilityCrisisDismissedPower = false;
    this.utilityCrisisDismissedWater = false;
    this.hoveredCell = null;
    this.preview = null;
    this.weatherPreview = null;
    this.photoFlashText = null;
    if (this.milestoneTimer !== null) {
      clearTimeout(this.milestoneTimer);
      this.milestoneTimer = null;
    }
    if (this.photoFlashTimer !== null) {
      clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = null;
    }
    this.milestoneBanner = null;
    this.toasts = [];
    this.dayHour = 10.5;
    this.dayTimeMode = 'cycle';
    this.dayAccum = 0;
    this.popDelta = 0;
    this.approxZoom = 0.92;
    this.lastAmbienceUpdateMs = 0;
    this.lastFollowSyncMs = 0;
    this.lastKnownPop = game.state.pop;
    this.lastKnownMilestone = game.state.milestoneIdx;
    this.lastKnownDisasterTick = game.state.activeDisaster?.startedTick ?? -1;
    this.emergencyNotices.reset(game.state);
    this.resetGestureState();

    if (ctl.app) {
      const renderer = new ModernRenderer(ctl.app, game);
      this.renderer = renderer;
      renderer.mount();
      renderer.setQuality(this.graphics.profile);
      this.graphics.restart();
      renderer.setDayTime(this.dayHour);
      renderer.setWeatherPreview?.(null);
      const anchor = game.state.externals.starterAnchor;
      renderer.centerOnTile(anchor.x, anchor.y);
      renderer.markDirty();
      this.installInputListeners(ctl.app.canvas);
    }

    this.saveDialogOpen = false;
    this.leaveBlocked = false;
    this.citySaves.attach(null, performance.now());
    this.soundUnsub = modernSound.subscribe(() => this.emit());
    ctl.enterModernMode();
    modernSound.unlock();
    modernSound.startAmbience(this.computeAmbienceParams());
    this.installFirstGestureAudio();
    this.startLoop();
    this.emit();
  }

  unmount(): void {
    this.stopLoop();
    this.progress.flush();
    this.cleanupInput?.();
    this.cleanupInput = null;
    this.firstGestureCleanup?.();
    this.firstGestureCleanup = null;
    this.soundUnsub?.();
    this.soundUnsub = null;
    modernSound.stopAmbience();
    this.resetGestureState();

    if (this.renderer) {
      this.renderer.setPreview(null);
      this.renderer.setWeatherPreview?.(null);
      this.renderer.followVehicle?.(null);
      this.renderer.setUndergroundMode(false);
      this.renderer.setTileBuyMode(false);
      this.renderer.unmount();
      this.renderer = null;
    }
    if (this.milestoneTimer !== null) {
      clearTimeout(this.milestoneTimer);
      this.milestoneTimer = null;
    }
    if (this.photoFlashTimer !== null) {
      clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = null;
    }
    this.game = null;
    this.mapEditorMode = false;
    this.editorMapId = null;
    this.selectedBuildingId = null;
    this.selectedIntersection = null;
    this.followedVehicle = null;
    this.weatherPreview = null;
    this.photoFlashText = null;
    this.transitStops = [];
    this.selectedDistrictId = null;
    this.starterGuideDismissed = false;
    this.utilityCrisisDismissedPower = false;
    this.utilityCrisisDismissedWater = false;
    this.preview = null;
    this.milestoneBanner = null;
    this.drawer = 'none';
    this.overlayMenuOpen = false;
    this.activeCategory = null;
    this.roadLevel = 0;
    this.hudHidden = false;
  }

  /** Kaydedip ana menüye döner; kayıt yazılamazsa şehirde kalır (`force`: yine de çık). */
  async exitToMenu(force = false): Promise<boolean> {
    if (!force) {
      try {
        await this.citySaves.saveBeforeLeave();
      } catch (err) {
        this.saveDialogOpen = true;
        this.leaveBlocked = true;
        return this.reportSaveError(toSaveError(err));
      }
    }
    this.saveDialogOpen = false;
    modernSound.play('click');
    ctl.exitModernToMenu();
    return true;
  }

  setSaveDialog(open: boolean): void {
    modernSound.play('click');
    this.saveDialogOpen = open;
    this.leaveBlocked = false;
    this.emit();
  }

  // --- Simülasyon & Çizim Döngüsü ---

  private startLoop(): void {
    this.stopLoop();
    this.lastFrameMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const step = (nowMs: number) => {
      this.rafId = requestAnimationFrame(step);
      this.frame(nowMs);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private frame(nowMs: number): void {
    if (!this.game || ctl.screen !== 'modern') return;
    const rawDt = (nowMs - this.lastFrameMs) / 1000;
    this.lastFrameMs = nowMs;
    const dt = Math.min(0.1, Math.max(0.001, Number.isFinite(rawDt) ? rawDt : 0.016));

    const s = this.game.state;
    let simStepped = false;

    if (!s.paused && s.speed > 0) {
      const rate = DAYS_PER_SEC[s.speed] ?? 1.25;
      this.dayAccum += dt * rate;
      let steps = 0;
      const prevPopBefore = s.pop;

      while (this.dayAccum >= 1 && steps < 4) {
        this.dayAccum -= 1;
        this.game.stepDay();
        steps++;
        simStepped = true;

        // Yeni kilometre taşı kutlaması (yalnızca nüfus eşiğine gerçekten ulaşıldığında)
        if (s.milestoneIdx > this.lastKnownMilestone) {
          this.lastKnownMilestone = s.milestoneIdx;
          const ms = MODERN_MILESTONES[s.milestoneIdx];
          if (ms && s.pop >= ms.pop) {
            modernSound.play('milestone');
            this.milestoneBanner = {
              index: ms.index,
              name: catText('ms', ms.index),
              pop: ms.pop,
              grant: ms.grant,
              tileGrants: ms.tileGrants,
              summary: catText('ms', ms.index, 'summary'),
            };
            if (this.milestoneTimer !== null) {
              clearTimeout(this.milestoneTimer);
            }
            const shownIndex = ms.index;
            this.milestoneTimer = setTimeout(() => {
              if (this.milestoneBanner?.index === shownIndex) {
                this.milestoneBanner = null;
                this.emit();
              }
              this.milestoneTimer = null;
            }, 10_000);
            this.citySaves.onEvent(nowMs);
          }
        }

        // Yeni rastgele afet başladıysa sesli uyar
        if (s.activeDisaster && s.activeDisaster.startedTick !== this.lastKnownDisasterTick) {
          this.lastKnownDisasterTick = s.activeDisaster.startedTick;
          modernSound.play('disaster');
        }
      }

      if (simStepped) {
        if (s.date.d === 1) {
          this.popDelta = s.pop - this.lastKnownPop;
          this.lastKnownPop = s.pop;
        } else if (s.pop !== prevPopBefore) {
          this.popDelta = s.pop - this.lastKnownPop;
        }
        // Elektrik veya su/kanalizasyon krizi çözüldüyse geçici kapatma bayrağını sıfırla
        if (s.powerUseMW <= 0 || s.powerProdMW >= s.powerUseMW) {
          this.utilityCrisisDismissedPower = false;
        }
        const waterOk =
          s.waterUseM3 <= 0 || (s.waterProdM3 >= s.waterUseM3 && s.waterProdM3 / s.waterUseM3 >= 0.95);
        const sewageOk =
          s.sewageUseM3 <= 0 || (s.sewageCapM3 >= s.sewageUseM3 && s.sewageCapM3 / s.sewageUseM3 >= 0.95);
        if (waterOk && sewageOk) {
          this.utilityCrisisDismissedWater = false;
        }
      }

      if (this.dayTimeMode === 'cycle') {
        this.dayHour = (this.dayHour + dt * 0.22 * s.speed) % 24;
        this.renderer?.setDayTime(this.dayHour);
      }
    }

    if (simStepped) {
      this.renderer?.markDirty();
    }
    if (!this.mapEditorMode) {
      for (const text of this.progress.update(this.game, nowMs)) {
        modernSound.play('milestone');
        this.toast(text, 'ok');
      }
    }
    // Basılı tutulan arazi fırçası: fare hareketsizken bile sürekli etki
    if (this.terraformStroke) {
      this.terraformStroke.accum += dt;
      let ticks = 0;
      while (this.terraformStroke && this.terraformStroke.accum >= TERRAFORM_TICK_SEC && ticks < 3) {
        this.terraformStroke.accum -= TERRAFORM_TICK_SEC;
        this.applyTerraformTick();
        ticks++;
      }
      if (this.terraformStroke && this.terraformStroke.accum > TERRAFORM_TICK_SEC) this.terraformStroke.accum = 0;
    }
    if (this.emitPending) this.emitThrottled();
    this.syncEmergencyNotices(nowMs);
    this.renderer?.setDayFraction?.(this.dayAccum);
    this.renderer?.update(dt);
    this.graphics.frame(rawDt);
    this.citySaves.tick(nowMs);

    // Ortam ses peyzajını her ~0,5 sn'de bir güncelle
    if (nowMs - this.lastAmbienceUpdateMs >= 500) {
      this.lastAmbienceUpdateMs = nowMs;
      this.sampleApproxZoom();
      modernSound.updateAmbience(this.computeAmbienceParams());
    }

    // Araç takip kartını ~180 ms'de bir güncel hız/konumla senkronize et
    if (this.followedVehicle !== null && nowMs - this.lastFollowSyncMs >= 180) {
      this.lastFollowSyncMs = nowMs;
      const live = this.renderer?.getFollowedVehicle?.() ?? null;
      if (!live) {
        this.followedVehicle = null;
        this.emit();
      } else {
        this.followedVehicle = live;
        this.emitThrottled();
      }
    }

    if (simStepped) {
      this.emitThrottled();
    }
  }

  // --- Hız, Saat, Ses, Hava, Fotoğraf, Afet, Takip, Geri Al, Çekmece, Katman Kontrolleri ---

  setSpeed(speed: 0 | 1 | 2 | 3): void {
    if (!this.game) return;
    modernSound.play('click');
    this.game.setSpeed(speed);
    this.emit();
  }

  togglePause(): void {
    if (!this.game) return;
    modernSound.play('click');
    this.game.togglePause();
    this.emit();
  }

  setDayTimeMode(mode: ModernDayTimeMode): void {
    modernSound.play('click');
    this.dayTimeMode = mode;
    if (mode === 'morning') this.dayHour = 6.75;
    else if (mode === 'noon') this.dayHour = 13.0;
    else if (mode === 'sunset') this.dayHour = 18.6;
    else if (mode === 'night') this.dayHour = 22.5;
    this.renderer?.setDayTime(this.dayHour);
    modernSound.updateAmbience(this.computeAmbienceParams());
    this.emit();
  }

  setDayHour(hour: number): void {
    this.dayHour = ((hour % 24) + 24) % 24;
    this.renderer?.setDayTime(this.dayHour);
    modernSound.updateAmbience(this.computeAmbienceParams());
    this.emit();
  }

  getAudioSettings(): ModernAudioSettings {
    return modernSound.getSettings();
  }

  setMasterVolume(v: number): void {
    modernSound.unlock();
    modernSound.setMasterVolume(v);
    this.emit();
  }

  setAmbientVolume(v: number): void {
    modernSound.unlock();
    modernSound.setAmbientVolume(v);
    this.emit();
  }

  setSfxVolume(v: number): void {
    modernSound.unlock();
    modernSound.setSfxVolume(v);
    this.emit();
  }

  setMuted(m: boolean): void {
    modernSound.setMuted(m);
    if (!m) {
      modernSound.unlock();
      modernSound.play('click');
    }
    this.emit();
  }

  toggleMute(): void {
    const muted = modernSound.toggleMute();
    if (!muted) {
      modernSound.unlock();
      modernSound.play('click');
    }
    this.emit();
  }

  setWeatherCondition(cond: ModernWeatherCondition | 'auto'): void {
    if (!this.game) return;
    const res = this.game.setWeatherCondition(cond);
    if (res.ok) {
      modernSound.play('click');
      this.weatherPreview = null;
      this.renderer?.setWeatherPreview?.(null);
      this.renderer?.markDirty();
      modernSound.updateAmbience(this.computeAmbienceParams());
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.weather.failed'), 'err');
    }
    this.emit();
  }

  setPhotoWeatherPreview(cond: ModernWeatherCondition | null): void {
    modernSound.play('click');
    this.weatherPreview = cond;
    this.renderer?.setWeatherPreview?.(cond);
    this.renderer?.markDirty();
    modernSound.updateAmbience(this.computeAmbienceParams());
    this.emit();
  }

  toggleHudHidden(): void {
    this.hudHidden = !this.hudHidden;
    if (this.hudHidden) {
      modernSound.play('photo');
    } else {
      modernSound.play('click');
      if (this.weatherPreview !== null) {
        this.weatherPreview = null;
        this.renderer?.setWeatherPreview?.(null);
        modernSound.updateAmbience(this.computeAmbienceParams());
      }
      this.photoFlashText = null;
    }
    this.emit();
  }

  capturePhotoPng(): void {
    modernSound.play('photo');
    try {
      const app = ctl.app;
      if (!app?.canvas) {
        this.toast(t('ctrl.photo.noCanvas'), 'err');
        return;
      }
      try {
        app.renderer.render(app.stage);
      } catch {
        // mevcut kareyle devam et
      }
      const dataUrl = app.canvas.toDataURL('image/png');
      const filePrefix = t('ctrl.photo.filePrefix');
      const citySlug = (this.game?.state.cityName ?? filePrefix)
        .toLowerCase()
        .replace(/[^a-z0-9ğüşöçı]+/gi, '-')
        .replace(/^-+|-+$/g, '') || t('ctrl.photo.fileFallback');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${filePrefix}-${citySlug}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      this.photoFlashText = t('ctrl.photo.downloaded');
      if (this.photoFlashTimer !== null) clearTimeout(this.photoFlashTimer);
      this.photoFlashTimer = setTimeout(() => {
        this.photoFlashText = null;
        this.photoFlashTimer = null;
        this.emit();
      }, 2400);
      this.emit();
    } catch {
      modernSound.play('error');
      this.toast(t('ctrl.photo.failed'), 'err');
    }
  }

  triggerDisaster(kind: ModernDisasterKind): void {
    if (!this.game) return;
    const res = this.game.triggerDisaster(kind);
    if (res.ok) {
      const dis = this.game.state.activeDisaster;
      if (dis) {
        this.lastKnownDisasterTick = dis.startedTick;
      }
      modernSound.play('disaster');
      this.renderer?.markDirty();
      modernSound.updateAmbience(this.computeAmbienceParams());
      this.toast(t('ctrl.disaster.started', { name: disasterName(dis?.kind ?? kind, dis?.name ?? kind) }), 'warn');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.disaster.failed'), 'err');
    }
    this.emit();
  }

  focusActiveDisaster(): void {
    const dis = this.game?.state.activeDisaster;
    if (!dis || !this.renderer) return;
    modernSound.play('click');
    this.renderer.centerOnTile(dis.centerX, dis.centerY);
  }

  /** Yangın/suç bildirimlerini sim ile eşitler; yeni olayda siren çalar (en fazla 6 sn'de bir). */
  private syncEmergencyNotices(nowMs: number): void {
    if (!this.game) return;
    const res = this.emergencyNotices.sync(this.game.state, nowMs);
    if (res.started.length > 0 && nowMs - this.lastSirenMs > 6000) {
      this.lastSirenMs = nowMs;
      modernSound.play('siren');
    }
    // Son değişiklik kaybolmasın: bekleyen güncelleme sonraki karelerde mutlaka çizilir
    if (res.changed) this.noticesPending = true;
    if (this.noticesPending && (res.started.length > 0 || nowMs - this.noticesEmitMs > 250)) {
      this.noticesPending = false;
      this.noticesEmitMs = nowMs;
      this.emit();
    }
  }

  /** Bildirimden olay yerine git: kamera ortalanır, bina duruyorsa seçilir. */
  focusEmergency(n: { x: number; y: number }): void {
    if (!this.game || !this.renderer) return;
    modernSound.play('click');
    const b = this.game.getBuildingAt(Math.floor(n.x), Math.floor(n.y));
    this.selectedIntersection = null;
    this.followedVehicle = null;
    this.selectedBuildingId = b?.id ?? null;
    this.renderer.setSelectedBuildingId(this.selectedBuildingId);
    this.renderer.centerOnTile(n.x - 0.5, n.y - 0.5);
    this.emit();
  }

  followVehicle(v: ModernFollowedVehicle): void {
    this.renderer?.followVehicle?.(v.id);
    this.followedVehicle = v;
    this.selectedBuildingId = null;
    this.selectedIntersection = null;
    this.renderer?.setSelectedBuildingId(null);
    modernSound.play('click');
    this.emit();
  }

  followRandomVehicle(): void {
    if (!this.renderer?.followRandomVehicle) {
      modernSound.play('error');
      this.toast(t('ctrl.follow.unavailable'), 'warn');
      return;
    }
    const v = this.renderer.followRandomVehicle();
    if (v) {
      this.followedVehicle = v;
      this.selectedBuildingId = null;
      this.selectedIntersection = null;
      this.renderer.setSelectedBuildingId(null);
      modernSound.play('click');
    } else {
      modernSound.play('error');
      this.toast(t('ctrl.follow.none'), 'warn');
    }
    this.emit();
  }

  stopFollowingVehicle(): void {
    this.renderer?.followVehicle?.(null);
    this.followedVehicle = null;
    modernSound.play('click');
    this.emit();
  }

  canUndo(): boolean {
    return this.game?.canUndo() ?? false;
  }

  undoLastAction(): void {
    if (!this.game) return;
    const res = this.game.undoLastAction();
    if (res.ok) {
      modernSound.play('undo');
      this.renderer?.markDirty();
      if (this.hoveredCell) {
        this.updateHoverPreview(this.hoveredCell);
      }
      this.toast(t('ctrl.undo.done'), 'info');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.undo.nothing'), 'warn');
    }
    this.emit();
  }

  canRedo(): boolean {
    return this.game?.canRedo() ?? false;
  }

  redoLastAction(): void {
    if (!this.game) return;
    const res = this.game.redoLastAction();
    if (res.ok) {
      modernSound.play('build');
      this.renderer?.markDirty();
      if (this.hoveredCell) {
        this.updateHoverPreview(this.hoveredCell);
      }
      this.toast(t('ctrl.redo.done'), 'info');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.redo.nothing'), 'warn');
    }
    this.emit();
  }

  toggleMinimap(): void {
    modernSound.play('tab');
    this.minimapOpen = !this.minimapOpen;
    saveMinimapOpen(this.minimapOpen);
    this.emit();
  }

  toggleShortcuts(open?: boolean): void {
    modernSound.play('tab');
    this.shortcutsOpen = open ?? !this.shortcutsOpen;
    this.emit();
  }

  setDrawer(drawer: ModernDrawer): void {
    modernSound.play('tab');
    this.drawer = this.drawer === drawer ? 'none' : drawer;
    this.overlayMenuOpen = false;
    this.emit();
  }

  toggleOverlayMenu(open?: boolean): void {
    modernSound.play('tab');
    this.overlayMenuOpen = open ?? !this.overlayMenuOpen;
    this.emit();
  }

  setOverlay(overlay: ModernOverlay): void {
    modernSound.play('tab');
    this.overlay = overlay;
    this.autoOverlay = null;
    this.renderer?.setOverlay(overlay);
    this.syncRendererModes();
    this.emit();
  }

  setTaxRate(zone: ModernTaxZoneKey, pct: number): void {
    if (!this.game) return;
    this.game.setTaxRate(zone, pct);
    this.emit();
  }

  setZoneTax(zone: ModernDetailedTaxZoneKey, rate: number): void {
    if (!this.game) return;
    this.game.setZoneTax(zone, rate);
    this.emit();
  }

  setServiceBudget(key: ModernServiceBudgetKey, pct: number): void {
    if (!this.game) return;
    this.game.setServiceBudget(key, pct);
    this.renderer?.markDirty();
    this.emit();
  }

  takeLoan(loanId: ModernLoanId): void {
    if (!this.game) return;
    const res = this.game.takeLoan(loanId);
    if (res.ok) {
      modernSound.play('milestone');
      this.toast(t('ctrl.loan.taken'), 'ok');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.loan.takeFailed'), 'err');
    }
    this.emit();
  }

  repayLoan(loanId: ModernLoanId): void {
    if (!this.game) return;
    const res = this.game.repayLoan(loanId);
    if (res.ok) {
      modernSound.play('milestone');
      this.toast(t('ctrl.loan.repaid', { cost: res.cost }), 'ok');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.loan.repayFailed'), 'err');
    }
    this.emit();
  }

  // --- Toplu Taşıma Hatları ---

  selectTransitLineTool(kind: ModernTransitKind): void {
    modernSound.play('click');
    this.activeCategory = 'transit';
    this.transitStops = [];
    this.setTool({ kind: 'transit_line', transitKind: kind });
  }

  undoTransitStop(): void {
    if (this.transitStops.length === 0) return;
    modernSound.play('undo');
    this.transitStops.pop();
    if (this.hoveredCell) {
      this.updateHoverPreview(this.hoveredCell);
    } else {
      this.setLivePreview(null);
    }
    this.emit();
  }

  cancelTransitLine(): void {
    modernSound.play('click');
    this.transitStops = [];
    if (this.hoveredCell) {
      this.updateHoverPreview(this.hoveredCell);
    } else {
      this.setLivePreview(null);
    }
    this.emit();
  }

  finishTransitLine(): void {
    if (!this.game || this.tool.kind !== 'transit_line') return;
    const kind = this.tool.transitKind ?? 'bus';
    if (this.transitStops.length < 2) {
      modernSound.play('error');
      this.toast(t('ctrl.transit.needTwoStops'), 'warn');
      return;
    }
    const res = this.game.createTransitLine(kind, this.transitStops);
    if (res.ok) {
      modernSound.play('transit');
      this.transitStops = [];
      this.renderer?.markDirty();
      this.toast(
        t('ctrl.transit.created', { kind: transitKindName(kind), stops: String(res.count ?? 0), cost: res.cost }),
        'ok',
      );
      if (this.hoveredCell) {
        this.updateHoverPreview(this.hoveredCell);
      } else {
        this.setLivePreview(null);
      }
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.transit.createFailed'), 'err');
    }
    this.emit();
  }

  setTransitLineVehicles(id: number, count: number): void {
    if (!this.game) return;
    const res = this.game.setTransitLineVehicles(id, count);
    if (res.ok) {
      modernSound.play('click');
      this.renderer?.markDirty();
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.transit.vehiclesFailed'), 'err');
    }
    this.emit();
  }

  deleteTransitLine(id: number): void {
    if (!this.game) return;
    const res = this.game.deleteTransitLine(id);
    if (res.ok) {
      modernSound.play('bulldoze');
      this.renderer?.markDirty();
      this.toast(t('ctrl.transit.removed'), 'info');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.transit.removeFailed'), 'err');
    }
    this.emit();
  }

  focusTransitLine(line: ModernTransitLine): void {
    if (!this.renderer || line.stops.length === 0) return;
    modernSound.play('click');
    const st = line.stops[0];
    this.renderer.centerOnTile(st.x, st.y);
  }

  focusTransferHub(x: number, y: number): void {
    if (!this.renderer) return;
    modernSound.play('click');
    this.renderer.centerOnTile(x, y);
  }

  // --- Mahalleler, Uzmanlaşmalar & Politikalar ---

  createDistrict(name?: string): void {
    if (!this.game) return;
    const res = this.game.createDistrict(name);
    if (res.ok && res.districtId !== undefined) {
      modernSound.play('click');
      this.selectedDistrictId = res.districtId;
      this.activeCategory = null;
      this.setTool({ kind: 'district', districtId: res.districtId });
      this.renderer?.markDirty();
      this.toast(t('ctrl.district.created'), 'ok');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.district.createFailed'), 'err');
    }
    this.emit();
  }

  selectDistrictToPaint(districtId: number): void {
    modernSound.play('click');
    if (districtId > 0) {
      this.selectedDistrictId = districtId;
    }
    this.activeCategory = null;
    this.setTool({ kind: 'district', districtId });
  }

  setDistrictBrushSize(size: number): void {
    modernSound.play('click');
    this.districtBrushSize = Math.max(2, Math.min(8, Math.round(size)));
    if (this.hoveredCell && this.tool.kind === 'district') {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  renameDistrict(districtId: number, name: string): void {
    if (!this.game) return;
    const res = this.game.renameDistrict(districtId, name);
    if (res.ok) {
      modernSound.play('click');
      this.renderer?.markDirty();
      this.toast(t('ctrl.district.renamed'), 'ok');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.district.renameFailed'), 'err');
    }
    this.emit();
  }

  toggleDistrictPolicy(districtId: number, policyId: ModernPolicyId): void {
    if (!this.game) return;
    const res = this.game.toggleDistrictPolicy(districtId, policyId);
    if (res.ok) {
      modernSound.play('click');
      this.renderer?.markDirty();
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.district.policyFailed'), 'err');
    }
    this.emit();
  }

  setDistrictSpecialization(districtId: number, spec: ModernDistrictSpecialization): void {
    if (!this.game) return;
    const res = this.game.setDistrictSpecialization(districtId, spec);
    if (res.ok) {
      modernSound.play('click');
      this.renderer?.markDirty();
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.district.specFailed'), 'err');
    }
    this.emit();
  }

  deleteDistrict(districtId: number): void {
    if (!this.game) return;
    const res = this.game.deleteDistrict(districtId);
    if (res.ok) {
      modernSound.play('bulldoze');
      if (this.selectedDistrictId === districtId) {
        this.selectedDistrictId = this.game.state.districts[0]?.id ?? null;
      }
      if (this.tool.kind === 'district' && this.tool.districtId === districtId) {
        this.setTool({ kind: 'inspect' });
      }
      this.renderer?.markDirty();
      this.toast(t('ctrl.district.deleted'), 'info');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.district.deleteFailed'), 'err');
    }
    this.emit();
  }

  focusDistrict(d: ModernDistrict): void {
    if (!this.renderer) return;
    modernSound.play('click');
    this.selectedDistrictId = d.id;
    this.renderer.centerOnTile(d.centerX, d.centerY);
    this.emit();
  }

  // --- Kavşak Düzenleyici ---

  getRoadNeighborCount(x: number, y: number): number {
    if (!this.game || !this.game.isCellInBounds(x, y)) return 0;
    const { w, h, road } = this.game.state.grid;
    if (road[y * w + x] === 0) return 0;
    let count = 0;
    if (x > 0 && road[y * w + (x - 1)] > 0) count++;
    if (x + 1 < w && road[y * w + (x + 1)] > 0) count++;
    if (y > 0 && road[(y - 1) * w + x] > 0) count++;
    if (y + 1 < h && road[(y + 1) * w + x] > 0) count++;
    return count;
  }

  isRoadIntersection(x: number, y: number): boolean {
    return this.getRoadNeighborCount(x, y) >= 3;
  }

  setIntersectionConfig(x: number, y: number, cfg: ModernIntersectionConfig): void {
    if (!this.game) return;
    const res = this.game.setIntersectionConfig(x, y, cfg);
    if (res.ok) {
      modernSound.play(res.cost > 0 ? 'road' : 'click');
      this.renderer?.markDirty();
      if (res.cost > 0) {
        this.toast(t('ctrl.junction.roundabout', { cost: res.cost }), 'ok');
      }
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.junction.failed'), 'err');
    }
    this.emit();
  }

  clearSelectedIntersection(): void {
    this.selectedIntersection = null;
    this.emit();
  }

  demolishSelectedBuilding(): void {
    const b = this.selectedBuilding;
    if (!this.game || !b) return;
    const res = this.game.bulldozeCells([{ x: b.x, y: b.y }]);
    if (res.ok) {
      modernSound.play('bulldoze');
      this.selectedBuildingId = null;
      this.renderer?.setSelectedBuildingId(null);
      this.renderer?.markDirty();
      this.toast(t('ctrl.bld.demolished'), 'info');
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.bld.demolishFailed'), 'err');
    }
    this.emit();
  }

  focusBuilding(b: ModernBuilding): void {
    modernSound.play('click');
    this.selectedBuildingId = b.id;
    this.renderer?.setSelectedBuildingId(b.id);
    this.renderer?.centerOnTile(b.x + b.w * 0.5, b.y + b.h * 0.5);
    this.emit();
  }

  focusCitizenPost(post: ModernCitizenPost): void {
    if (!this.game || !this.renderer) return;
    modernSound.play('click');
    const s = this.game.state;
    const lower = post.text.toLocaleLowerCase('tr-TR');
    let target: ModernBuilding | undefined;
    let desiredOverlay: ModernOverlay | null = null;

    const isPowerPost =
      lower.includes('elektrik') || lower.includes('santral') || lower.includes('enerji');
    const isSewagePost =
      lower.includes('kanalizasyon') || lower.includes('arıtma') || lower.includes('deşarj');
    const isWaterPost =
      lower.includes('musluk') ||
      lower.includes('boru') ||
      /\bsu\b|\bsuyu\b|\bsusuz/.test(lower);

    if (isPowerPost) {
      target =
        s.buildings.find((b) => b.alerts.includes('no_power')) ??
        s.buildings.find((b) => BUILDING_CATALOG[b.defId]?.category === 'power');
      if (post.mood !== 'happy') desiredOverlay = 'power';
    } else if (isSewagePost) {
      target =
        s.buildings.find((b) => b.alerts.includes('no_sewage')) ??
        s.buildings.find((b) => BUILDING_CATALOG[b.defId]?.category === 'sewage');
      if (post.mood !== 'happy') desiredOverlay = 'water';
    } else if (isWaterPost) {
      target =
        s.buildings.find((b) => b.alerts.includes('no_water')) ??
        s.buildings.find((b) => BUILDING_CATALOG[b.defId]?.category === 'water');
      if (post.mood !== 'happy') desiredOverlay = 'water';
    } else if (lower.includes('vergi')) {
      target = s.buildings.find((b) => b.alerts.includes('high_tax'));
    }

    if (desiredOverlay !== null) {
      this.overlay = desiredOverlay;
      this.autoOverlay = null;
      this.renderer.setOverlay(desiredOverlay);
      this.syncRendererModes();
    }

    if (!target && s.buildings.length > 0) {
      target = s.buildings[post.id % s.buildings.length];
    }

    if (target) {
      this.selectedBuildingId = target.id;
      this.renderer.setSelectedBuildingId(target.id);
      this.renderer.centerOnTile(target.x + target.w * 0.5, target.y + target.h * 0.5);
    } else {
      const a = s.externals.starterAnchor;
      this.renderer.centerOnTile(a.x, a.y);
    }
    this.emit();
  }

  // --- Araç ve Kategori Yönetimi ---

  selectCategory(cat: ModernToolbarCategory): void {
    modernSound.play('tab');
    this.overlayMenuOpen = false;

    if (cat === 'bulldoze') {
      if (this.tool.kind === 'bulldoze') {
        this.setTool({ kind: 'inspect' });
        this.activeCategory = null;
      } else {
        this.activeCategory = 'bulldoze';
        this.setTool({ kind: 'bulldoze' });
      }
      return;
    }

    if (this.activeCategory === cat) {
      this.activeCategory = null;
      this.setTool({ kind: 'inspect' });
      return;
    }

    this.activeCategory = cat;
    if (cat === 'roads') {
      this.setTool({ kind: 'road', roadType: this.selectedRoadType, roadDrawMode: this.roadDrawMode });
    } else if (cat === 'zones') {
      this.setTool({ kind: 'zone', zoneType: this.selectedZoneType, zoneDrawMode: this.zoneDrawMode });
    } else if (cat === 'power') {
      this.setTool({ kind: 'building', buildingTypeId: 'wind_turbine' });
    } else if (cat === 'water') {
      this.setTool({ kind: 'pipe' });
    } else if (cat === 'services') {
      this.setTool({ kind: 'building', buildingTypeId: 'clinic' });
    } else if (cat === 'park') {
      this.setTool({ kind: 'building', buildingTypeId: 'city_park' });
    } else if (cat === 'transit') {
      this.setTool({ kind: 'building', buildingTypeId: 'bus_depot' });
    } else if (cat === 'terraform') {
      this.setTool({ kind: 'terraform', terraformMode: this.selectedTerraformMode });
    }
  }

  selectTerraformMode(mode: ModernTerraformMode): void {
    modernSound.play('click');
    this.selectedTerraformMode = mode;
    if (!this.mapEditorMode) {
      this.activeCategory = 'terraform';
    }
    this.setTool({ kind: 'terraform', terraformMode: mode });
  }

  setTerraformBrushSize(size: TerraformBrushSize): void {
    modernSound.play('click');
    this.terraformBrushSize = size;
    if (this.hoveredCell && this.tool.kind === 'terraform') {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  setTerraformStrength(strength: 1 | 2 | 3): void {
    modernSound.play('click');
    this.terraformStrength = strength;
    if (this.hoveredCell && this.tool.kind === 'terraform') {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  /** Basılı tutulan arazi fırçasını bir adım uygula (raise/lower/level/smooth). */
  private applyTerraformTick(): void {
    const g = this.game;
    const stroke = this.terraformStroke;
    const pt = this.hoveredCell;
    if (!g || !stroke || !pt) return;
    const mode = (this.tool.terraformMode ?? this.selectedTerraformMode) as 'raise' | 'lower' | 'level' | 'smooth';
    const res = g.terraformBrush({
      mode,
      x: pt.x,
      y: pt.y,
      size: this.terraformBrushSize,
      strength: this.terraformStrength,
      targetHeight: stroke.target,
      strokeId: stroke.id,
    });
    if (res.ok) {
      stroke.applied++;
      this.terraformStrokeCost += res.cost;
      this.renderer?.markDirty();
      this.setLivePreview(this.buildTerraformPreview(this.brushCells(pt), mode));
    } else if (res.cost > 0 || /bütçe/.test(res.reason ?? '')) {
      // Para bitti: darbeyi sonlandır
      this.toast(resultReason(res, 'ctrl.terraform.failed'), 'err');
      this.endTerraformStroke();
    }
  }

  private endTerraformStroke(): void {
    const stroke = this.terraformStroke;
    if (!stroke) return;
    this.terraformStroke = null;
    this.dragging = false;
    this.dragStart = null;
    this.game?.finishTerraformStroke();
    this.renderer?.markDirty();
    if (stroke.applied > 0) {
      modernSound.play('build');
    }
    this.emit();
  }

  /** Fırça yarıçapındaki karolar (dairesel fırça). */
  private brushCells(center: GridPt): GridPt[] {
    const size = this.terraformBrushSize;
    const r = size <= 1 ? 0.5 : size * 0.5 + 0.15;
    const out: GridPt[] = [];
    const span = Math.ceil(r);
    for (let dy = -span; dy <= span; dy++) {
      for (let dx = -span; dx <= span; dx++) {
        if (size > 1 && Math.hypot(dx, dy) > r) continue;
        if (size <= 1 && (dx !== 0 || dy !== 0)) continue;
        out.push({ x: center.x + dx, y: center.y + dy });
      }
    }
    return out;
  }

  selectRoadType(roadType: ModernRoadType): void {
    modernSound.play('click');
    this.selectedRoadType = roadType;
    this.activeCategory = 'roads';
    if (this.tool.kind === 'road_upgrade') {
      this.setTool({ kind: 'road_upgrade', roadType });
    } else {
      this.setTool({ kind: 'road', roadType, roadDrawMode: this.roadDrawMode });
    }
  }

  setRoadSubMode(mode: ModernRoadDrawMode | 'upgrade' | 'flip'): void {
    modernSound.play('click');
    this.activeCategory = 'roads';
    if (mode === 'upgrade') {
      this.setTool({ kind: 'road_upgrade', roadType: this.selectedRoadType });
    } else if (mode === 'flip') {
      this.setTool({ kind: 'road_flip' });
    } else {
      this.roadDrawMode = mode;
      this.setTool({ kind: 'road', roadType: this.selectedRoadType, roadDrawMode: mode });
    }
  }

  /** Geriye uyum: kot kodu (0 zemin, 1 +1, 2 tünel, 3..5 +2..+4). */
  get roadElev(): ModernRoadElevation {
    return roadElevCode(this.roadLevel);
  }

  setRoadElev(elev: ModernRoadElevation): void {
    this.setRoadLevel(roadElevLevel(elev));
  }

  /** PageUp / PageDown ve ▲/▼ düğmeleri: kotu bir kademe değiştir (−1 tünel … +4). */
  stepRoadLevel(delta: number): void {
    this.setRoadLevel(this.roadLevel + delta);
  }

  setRoadLevel(level: number): void {
    const next = Math.max(ROAD_LEVEL_MIN, Math.min(ROAD_LEVEL_MAX, Math.round(level)));
    modernSound.play('click');
    this.roadLevel = next;
    if (this.tool.kind !== 'road') {
      if (!this.mapEditorMode) {
        this.activeCategory = 'roads';
      }
      this.setTool({ kind: 'road', roadType: this.selectedRoadType, roadDrawMode: this.roadDrawMode });
      return;
    }
    this.syncRendererModes();
    if (this.hoveredCell) {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  selectZoneType(zoneType: ModernZoneType): void {
    modernSound.play('click');
    this.selectedZoneType = zoneType;
    this.activeCategory = 'zones';
    this.setTool({ kind: 'zone', zoneType, zoneDrawMode: this.zoneDrawMode });
  }

  setZoneSubMode(mode: ModernZoneDrawMode): void {
    modernSound.play('click');
    this.zoneDrawMode = mode;
    this.activeCategory = 'zones';
    this.setTool({ kind: 'zone', zoneType: this.selectedZoneType, zoneDrawMode: mode });
  }

  selectBuilding(buildingTypeId: string): void {
    modernSound.play('click');
    if (buildingTypeId === 'power_pylon') {
      this.setTool({ kind: 'power_line' });
      return;
    }
    this.setTool({ kind: 'building', buildingTypeId });
  }

  toggleTileBuyMode(): void {
    modernSound.play('click');
    if (this.tool.kind === 'tile_buy') {
      this.setTool({ kind: 'inspect' });
    } else {
      this.activeCategory = null;
      this.setTool({ kind: 'tile_buy' });
    }
  }

  setTool(tool: ModernTool): void {
    const prevKind = this.tool.kind;
    const prevTransitKind = this.tool.transitKind;
    this.tool = tool;
    this.resetGestureState();
    this.preview = null;
    this.renderer?.setPreview(null);

    if (tool.kind !== 'transit_line' || prevKind !== 'transit_line' || prevTransitKind !== tool.transitKind) {
      this.transitStops = [];
    }
    if (tool.kind !== 'transit_line') {
      this.renderer?.setTransitDraft?.(null);
    }

    if (tool.kind !== 'inspect') {
      this.selectedBuildingId = null;
      this.selectedIntersection = null;
      this.renderer?.setSelectedBuildingId(null);
    }

    // Araç tabanlı otomatik yardımcı katman (kullanıcı elle bir katman seçmediyse)
    const desiredAuto = this.computeAutoOverlay(tool);
    if (desiredAuto !== null) {
      if (this.overlay === 'none' || this.autoOverlay !== null) {
        this.overlay = desiredAuto;
        this.autoOverlay = desiredAuto;
        this.renderer?.setOverlay(desiredAuto);
      }
    } else if (this.autoOverlay !== null && this.overlay === this.autoOverlay) {
      this.overlay = 'none';
      this.autoOverlay = null;
      this.renderer?.setOverlay('none');
    }

    this.syncRendererModes();
    if (this.hoveredCell) {
      this.updateHoverPreview(this.hoveredCell);
    }
    this.emit();
  }

  private computeAutoOverlay(tool: ModernTool): ModernOverlay | null {
    if (tool.kind === 'power_line') return 'power';
    if (tool.kind === 'pipe') return 'water';
    if (tool.kind === 'transit_line') {
      // Hat aracı açıkken toplu taşıma bilgi görünümü: tüm güzergâhlar ve duraklar görünür
      return 'transit';
    }
    if (tool.kind === 'building' && tool.buildingTypeId) {
      const def = BUILDING_CATALOG[tool.buildingTypeId];
      if (!def) return null;
      if (def.id === 'wind_turbine') return 'wind';
      if (def.category === 'power') return 'power';
      if (def.category === 'water' || def.category === 'sewage') return 'water';
      if (def.category === 'health') return 'health';
      if (def.category === 'fire') return 'fire';
      if (def.category === 'police') return 'police';
      if (def.category === 'education') return 'education';
      if (def.category === 'park') return 'land_value';
      if (def.category === 'transit') return 'transit';
    }
    return null;
  }

  private syncRendererModes(): void {
    if (!this.renderer) return;
    const underground =
      this.tool.kind === 'pipe' ||
      this.overlay === 'water' ||
      (this.tool.kind === 'road' && this.roadLevel < 0);
    this.renderer.setUndergroundMode(underground);
    this.renderer.setTileBuyMode(this.tool.kind === 'tile_buy');
  }

  private resetGestureState(): void {
    if (this.terraformStroke) this.endTerraformStroke();
    this.dragging = false;
    this.dragStart = null;
    this.dragPath = [];
    this.dragPathSeen.clear();
    this.curvePoints = [];
    this.touchDraft = null;
  }

  // --- Klavye Kısayolları ---

  handleKeyDown(e: KeyboardEvent): void {
    if (ctl.screen !== 'modern' || !this.game) return;
    if (isTypingTarget(e.target)) return;
    runShortcut(this, e);
  }

  /** Esc: en üstteki açık şeyi kapatır (pencere → çizim → menü → araç → çekmece → seçim → katman). */
  handleEscape(): void {
    if (this.shortcutsOpen) {
      this.toggleShortcuts(false);
    } else if (this.hudHidden) {
      this.toggleHudHidden();
    } else if (this.followedVehicle !== null) {
      this.stopFollowingVehicle();
    } else if (this.tool.kind === 'transit_line' && this.transitStops.length > 0) {
      this.cancelTransitLine();
    } else if (this.curvePoints.length > 0) {
      this.curvePoints = [];
      this.preview = null;
      this.renderer?.setPreview(null);
      modernSound.play('click');
      this.emit();
    } else if (this.overlayMenuOpen) {
      this.toggleOverlayMenu(false);
    } else if (!this.mapEditorMode && (this.tool.kind !== 'inspect' || this.activeCategory !== null)) {
      this.activeCategory = null;
      this.setTool({ kind: 'inspect' });
      modernSound.play('click');
    } else if (this.drawer !== 'none') {
      this.drawer = 'none';
      modernSound.play('click');
      this.emit();
    } else if (this.selectedBuildingId !== null || this.selectedIntersection !== null) {
      this.selectedBuildingId = null;
      this.selectedIntersection = null;
      this.renderer?.setSelectedBuildingId(null);
      modernSound.play('click');
      this.emit();
    } else if (this.overlay !== 'none') {
      this.setOverlay('none');
    }
  }

  // --- İşaretçi (Fare/Dokunmatik) Etkileşimi ---

  private installInputListeners(canvas: HTMLCanvasElement): void {
    this.cleanupInput?.();

    const onPointerDown = (e: PointerEvent) => {
      if (!this.game || !this.renderer) return;
      if (e.pointerType === 'touch') {
        if (this.overlayMenuOpen) this.overlayMenuOpen = false;
        this.setTouchUi(true);
        this.touch.down(e.pointerId, e.clientX, e.clientY);
        return;
      }
      this.setTouchUi(false);
      this.touchDraft = null;
      if (e.button === 2 && this.tool.kind === 'transit_line') {
        this.rightClickStart = { x: e.clientX, y: e.clientY };
        return;
      }
      if (e.button !== 0) return;
      const cell = this.renderer.screenToGrid(e.clientX, e.clientY);
      if (!cell) return;
      const pt: GridPt = { x: cell.gx, y: cell.gy };
      this.hoveredCell = pt;
      this.renderer.setHoveredCell(pt.x, pt.y);

      if (this.overlayMenuOpen) {
        this.overlayMenuOpen = false;
        this.emit();
      }

      this.handlePointerDown(pt, e.clientX, e.clientY);
    };

    const onCanvasMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (this.dragging || !this.game || !this.renderer) return;
      const cell = this.renderer.screenToGrid(e.clientX, e.clientY);
      if (!cell) {
        this.hoveredCell = null;
        this.renderer.setHoveredCell(-1, -1);
        this.preview = null;
        this.renderer.setPreview(null);
        return;
      }
      const pt: GridPt = { x: cell.gx, y: cell.gy };
      if (this.hoveredCell && this.hoveredCell.x === pt.x && this.hoveredCell.y === pt.y) return;
      this.hoveredCell = pt;
      this.renderer.setHoveredCell(pt.x, pt.y);
      this.updateHoverPreview(pt);
    };

    const onWindowMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        this.touch.move(e.pointerId, e.clientX, e.clientY, performance.now());
        return;
      }
      if (!this.dragging || !this.game || !this.renderer) return;
      const cell = this.renderer.screenToGrid(e.clientX, e.clientY);
      if (!cell) return;
      const pt: GridPt = { x: cell.gx, y: cell.gy };
      if (this.hoveredCell && this.hoveredCell.x === pt.x && this.hoveredCell.y === pt.y) return;
      this.hoveredCell = pt;
      this.renderer.setHoveredCell(pt.x, pt.y);
      this.handlePointerDragMove(pt, e.shiftKey);
    };

    const onWindowUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (e.type === 'pointercancel') this.touch.cancel(e.pointerId);
        else this.touch.up(e.pointerId, e.clientX, e.clientY, performance.now());
        return;
      }
      if (e.button === 2 && this.rightClickStart) {
        const start = this.rightClickStart;
        this.rightClickStart = null;
        if (
          this.tool.kind === 'transit_line' &&
          Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6
        ) {
          if (this.transitStops.length >= 2) {
            this.finishTransitLine();
          } else if (this.transitStops.length === 1) {
            this.undoTransitStop();
          }
        }
        return;
      }
      if (!this.dragging || e.button !== 0) return;
      const cell = this.renderer?.screenToGrid(e.clientX, e.clientY);
      const pt: GridPt = cell ? { x: cell.gx, y: cell.gy } : (this.hoveredCell ?? this.dragStart ?? { x: 0, y: 0 });
      this.handlePointerUp(pt, e.shiftKey);
    };

    const onCanvasLeave = (e: PointerEvent) => {
      if (this.dragging || e.pointerType === 'touch') return;
      this.hoveredCell = null;
      this.renderer?.setHoveredCell(-1, -1);
      if (this.curvePoints.length === 0 && this.transitStops.length === 0) {
        this.preview = null;
        this.renderer?.setPreview(null);
        this.renderer?.setTransitDraft?.(null);
        this.emitThrottled();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    const removeSnapGuard = installTouchSnapGuard(canvas, onPointerDown);
    canvas.addEventListener('pointermove', onCanvasMove);
    canvas.addEventListener('pointerleave', onCanvasLeave);
    window.addEventListener('pointermove', onWindowMove);
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowUp);

    const onHide = () => {
      if (document.visibilityState === 'hidden') this.touch.cancel();
    };
    document.addEventListener('visibilitychange', onHide);

    this.cleanupInput = () => {
      this.touch.cancel();
      document.removeEventListener('visibilitychange', onHide);
      canvas.removeEventListener('pointerdown', onPointerDown);
      removeSnapGuard();
      canvas.removeEventListener('pointermove', onCanvasMove);
      canvas.removeEventListener('pointerleave', onCanvasLeave);
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowUp);
    };
  }

  // --- Dokunmatik ---

  /** Son girdi dokunmatikse ekran üstü araç düğmeleri gösterilir. */
  touchUi = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(hover: none) and (pointer: coarse)').matches);
  /** Parmak kalktıktan sonra onay bekleyen çizim ya da yerleştirme. */
  touchDraft: GridPt | null = null;

  /** Eğri yolun ilk noktaları konmuş mu? */
  get touchCurveActive(): boolean {
    return this.curvePoints.length > 0;
  }

  private setTouchUi(on: boolean): void {
    if (this.touchUi === on) return;
    this.touchUi = on;
    this.emit();
  }

  private readonly touch = new TouchInput({
    mode: () => this.touchMode(),
    tap: (p) => this.touchTap(p),
    drawStart: (p) => {
      const pt = this.touchCell(p);
      if (!pt) return;
      this.touchDraft = null;
      this.dragStart = null;
      this.handlePointerDown(pt, p.x, p.y);
    },
    drawMove: (p) => {
      const pt = this.touchCell(p);
      if (pt && this.dragging) this.handlePointerDragMove(pt, false);
    },
    drawEnd: (p) => this.touchDrawEnd(p),
    drawCancel: () => this.touchCancelDraw(),
    aimMove: (p) => {
      this.touchDraft = null;
      const pt = this.touchCell(p);
      if (pt) this.updateHoverPreview(pt);
    },
    aimEnd: (p) => this.touchTap(p),
    longPress: () => this.touchLongPress(),
    panBy: (dx, dy) => this.renderer?.touchCamera.panBy(dx, dy),
    pinchStart: () => this.renderer?.touchCamera.beginPinch(),
    pinch: (from, to, scale) => this.renderer?.touchCamera.pinchBy(from.x, from.y, to.x, to.y, scale),
    fling: (vx, vy) => this.renderer?.touchCamera.fling(vx, vy),
  });

  private touchMode(): TouchToolMode {
    switch (this.tool.kind) {
      case 'inspect':
        return 'pan';
      case 'building':
      case 'tile_buy':
      case 'transit_line':
        return 'aim';
      case 'road':
        return (this.tool.roadDrawMode ?? this.roadDrawMode) === 'curve' ? 'aim' : 'drag';
      case 'zone':
        return (this.tool.zoneDrawMode ?? this.zoneDrawMode) === 'fill' ? 'aim' : 'drag';
      default:
        return 'drag';
    }
  }

  /** Parasal ya da yıkıcı araçlarda parmak kalkınca hemen uygulanmaz; ekrandaki onay düğmesi beklenir. */
  private touchNeedsConfirm(): boolean {
    const k = this.tool.kind;
    if (k === 'road' && this.touchMode() === 'aim') return this.curvePoints.length === 2;
    return k === 'road' || k === 'power_line' || k === 'pipe' || k === 'building' || k === 'tile_buy' || k === 'bulldoze';
  }

  private touchCell(p: TouchPoint): GridPt | null {
    const cell = this.renderer?.screenToGrid(p.x, p.y);
    if (!cell) return null;
    const pt = { x: cell.gx, y: cell.gy };
    this.hoveredCell = pt;
    this.renderer?.setHoveredCell(pt.x, pt.y);
    return pt;
  }

  private touchTap(p: TouchPoint): void {
    if (this.touchMode() === 'drag') {
      // Tek dokunuş: tek karoluk çizim
      const pt = this.touchCell(p);
      if (!pt) return;
      this.touchDraft = null;
      this.dragStart = null;
      this.handlePointerDown(pt, p.x, p.y);
      this.touchDrawEnd(p);
      return;
    }
    const pt = this.touchCell(p);
    if (!pt) return;
    if (this.tool.kind !== 'inspect' && this.touchNeedsConfirm()) {
      this.touchDraft = null;
      this.updateHoverPreview(pt);
      this.touchDraft = pt;
      this.emit();
      return;
    }
    this.handlePointerDown(pt, p.x, p.y);
    if (this.tool.kind === 'inspect') {
      this.hoveredCell = null;
      this.renderer?.setHoveredCell(-1, -1);
    }
    this.emit();
  }

  private touchDrawEnd(p: TouchPoint): void {
    if (!this.dragging) return;
    const pt = this.touchCell(p) ?? this.hoveredCell ?? this.dragStart;
    if (!pt) return;
    if (!this.touchNeedsConfirm()) {
      this.handlePointerUp(pt, false);
      this.clearTouchHover();
      return;
    }
    this.handlePointerDragMove(pt, false);
    this.dragging = false;
    this.touchDraft = pt;
    this.emit();
  }

  /** Parmak ekrandan kalkınca imleç karosu kalmasın (eğri ve hat çizimi sürerken önizleme korunur). */
  private clearTouchHover(): void {
    this.hoveredCell = null;
    this.renderer?.setHoveredCell(-1, -1);
    if (this.curvePoints.length === 0 && this.transitStops.length === 0) this.setLivePreview(null);
    this.emit();
  }

  private touchCancelDraw(): void {
    const stroke = this.terraformStroke;
    this.dragging = false;
    this.dragStart = null;
    this.dragPath = [];
    this.dragPathSeen.clear();
    this.touchDraft = null;
    if (stroke) {
      this.endTerraformStroke();
      this.game?.cancelLastStroke(stroke.id);
      this.terraformStrokeCost = 0;
      this.renderer?.markDirty();
    }
    this.clearTouchHover();
  }

  /** Uzun basış = sağ tık / Esc: hattı bitirir ya da başlanmış eğriyi bırakır. */
  private touchLongPress(): boolean {
    if (this.tool.kind === 'transit_line' && this.transitStops.length > 0) {
      if (this.transitStops.length >= 2) this.finishTransitLine();
      else this.undoTransitStop();
      return true;
    }
    if (this.curvePoints.length > 0) {
      this.cancelTouchDraft();
      return true;
    }
    return false;
  }

  /** ✓ düğmesi: bekleyen çizimi uygular. */
  confirmTouchDraft(): void {
    const pt = this.touchDraft;
    if (!pt) return;
    this.touchDraft = null;
    if (this.touchMode() === 'aim') this.handlePointerDown(pt, 0, 0);
    else this.handlePointerUp(pt, false);
    this.clearTouchHover();
  }

  /** ✕ düğmesi: bekleyen çizimi ya da başlanmış eğriyi bırakır. */
  cancelTouchDraft(): void {
    modernSound.play('click');
    this.curvePoints = [];
    this.touchCancelDraw();
  }

  /** Araçtan çık (Esc karşılığı). */
  exitTool(): void {
    modernSound.play('click');
    this.activeCategory = null;
    this.setTool({ kind: 'inspect' });
  }

  private handlePointerDown(pt: GridPt, clientX: number, clientY: number): void {
    const g = this.game;
    if (!g) return;

    switch (this.tool.kind) {
      case 'inspect': {
        const hitVeh = this.renderer?.pickVehicleAtScreen?.(clientX, clientY) ?? null;
        if (hitVeh) {
          this.followVehicle(hitVeh);
          return;
        }
        const b = g.getBuildingAt(pt.x, pt.y);
        if (b) {
          this.selectedBuildingId = b.id;
          this.selectedIntersection = null;
          this.renderer?.setSelectedBuildingId(b.id);
          modernSound.play('click');
        } else if (this.isRoadIntersection(pt.x, pt.y)) {
          this.selectedBuildingId = null;
          this.selectedIntersection = { x: pt.x, y: pt.y };
          this.renderer?.setSelectedBuildingId(null);
          modernSound.play('click');
        } else {
          this.selectedBuildingId = null;
          this.selectedIntersection = null;
          this.renderer?.setSelectedBuildingId(null);
        }
        this.emit();
        return;
      }

      case 'transit_line': {
        this.handleTransitStopClick(pt);
        return;
      }

      case 'district': {
        const districtId = this.tool.districtId ?? this.selectedDistrictId ?? 0;
        this.dragging = true;
        this.dragStart = pt;
        this.dragPath = [];
        this.dragPathSeen.clear();
        this.appendBrushCells(pt, this.districtBrushSize);
        this.setLivePreview(this.buildDistrictPreview(this.dragPath, districtId));
        return;
      }

      case 'terraform': {
        const mode = this.tool.terraformMode ?? this.selectedTerraformMode;
        this.dragging = true;
        this.dragStart = pt;
        this.dragPath = [];
        this.dragPathSeen.clear();
        if (CONTINUOUS_TERRAFORM.has(mode)) {
          // Sürekli fırça darbesi: basılı tutuldukça uygulanır, tek Ctrl+Z ile geri alınır
          this.terraformStrokeCost = 0;
          this.terraformStroke = {
            id: this.terraformStrokeSeq++,
            target: g.getSurfaceHeight(pt.x, pt.y),
            accum: 0,
            applied: 0,
          };
          this.applyTerraformTick();
          return;
        }
        if (mode === 'slope') {
          this.setLivePreview(this.buildSlopePreview(pt, pt));
          return;
        }
        this.appendBrushCells(pt, this.terraformBrushSize);
        this.setLivePreview(this.buildTerraformPreview(this.dragPath, mode));
        return;
      }

      case 'building': {
        const defId = this.tool.buildingTypeId;
        if (!defId) return;
        const def = BUILDING_CATALOG[defId];
        if (!def) return;
        const bx = pt.x - Math.floor(def.w / 2);
        const by = pt.y - Math.floor(def.h / 2);
        const res = g.placeBuilding(defId, bx, by);
        if (res.ok) {
          modernSound.play(def.category === 'transit' ? 'transit' : 'build');
          this.renderer?.markDirty();
          this.updateHoverPreview(pt);
          this.emit();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.bld.placeFailed'), 'err');
        }
        return;
      }

      case 'tile_buy': {
        const ts = g.state.grid.tileSize;
        const tx = Math.floor(pt.x / ts);
        const ty = Math.floor(pt.y / ts);
        const res = g.buyMapTile(tx, ty);
        if (res.ok) {
          modernSound.play('milestone');
          this.renderer?.markDirty();
          this.toast(t('ctrl.tile.bought', { cost: res.cost }), 'ok');
          this.updateHoverPreview(pt);
          this.emit();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.tile.buyFailed'), 'err');
        }
        return;
      }

      case 'road': {
        const mode = this.tool.roadDrawMode ?? this.roadDrawMode;
        if (mode === 'curve') {
          this.handleCurveClick(pt);
          return;
        }
        this.dragging = true;
        this.dragStart = pt;
        this.dragPath = [pt];
        this.dragPathSeen.clear();
        this.dragPathSeen.add(`${pt.x},${pt.y}`);
        this.setLivePreview(this.buildRoadPreview([pt], this.tool.roadType ?? this.selectedRoadType));
        return;
      }

      case 'zone': {
        const mode = this.tool.zoneDrawMode ?? this.zoneDrawMode;
        const zType = this.tool.zoneType ?? this.selectedZoneType;
        if (mode === 'fill') {
          const cells = this.computeZoneFillCells(pt, zType);
          const res = g.paintZoneCells(cells, zType);
          if (res.ok) {
            modernSound.play(zType === 'none' ? 'bulldoze' : 'zone');
            this.renderer?.markDirty();
            this.updateHoverPreview(pt);
            this.emit();
          } else {
            modernSound.play('error');
            this.toast(resultReason(res, 'ctrl.zone.fillFailed'), 'err');
          }
          return;
        }
        this.dragging = true;
        this.dragStart = pt;
        this.dragPath = [];
        this.dragPathSeen.clear();
        if (mode === 'brush') {
          this.appendBrushCells(pt, 2);
          this.setLivePreview(this.buildZonePreview(this.dragPath, zType));
        } else {
          this.setLivePreview(this.buildZonePreview([pt], zType));
        }
        return;
      }

      case 'road_upgrade':
      case 'road_flip':
      case 'power_line':
      case 'pipe':
      case 'bulldoze': {
        this.dragging = true;
        this.dragStart = pt;
        this.dragPath = [pt];
        this.dragPathSeen.clear();
        this.dragPathSeen.add(`${pt.x},${pt.y}`);
        this.handlePointerDragMove(pt, false);
        return;
      }
    }
  }

  private handleCurveClick(pt: GridPt): void {
    const g = this.game;
    if (!g) return;
    const rType = this.tool.roadType ?? this.selectedRoadType;

    if (this.curvePoints.length === 0) {
      this.curvePoints = [pt];
      modernSound.play('click');
      this.setLivePreview(this.buildRoadPreview([pt], rType, null, t('ctrl.road.curve1')));
      return;
    }

    if (this.curvePoints.length === 1) {
      this.curvePoints.push(pt);
      modernSound.play('click');
      const cells = rasterLine4(this.curvePoints[0].x, this.curvePoints[0].y, pt.x, pt.y);
      this.setLivePreview(this.buildRoadPreview(cells, rType, pt, t('ctrl.road.curve2End')));
      return;
    }

    // 3. tık → eğriyi inşa et
    const [p0, p1] = this.curvePoints;
    const p2 = pt;
    const cells = rasterQuadraticBezier(p0, p1, p2);
    const res = g.placeRoadCells(cells, rType, { points: [p0, p1, p2], elev: this.roadElev }, {
      level: this.roadLevel,
      auto: true,
    });
    this.curvePoints = [];
    if (res.ok) {
      modernSound.play('road');
      this.toastRoadElevation(res);
      this.renderer?.markDirty();
      this.updateHoverPreview(pt);
      this.emit();
    } else {
      modernSound.play('error');
      this.toast(resultReason(res, 'ctrl.road.curveFailed'), 'err');
      this.updateHoverPreview(pt);
    }
  }

  private appendBrushCells(center: GridPt, size: number): void {
    const half = size === 2 ? 0 : Math.floor(size / 2);
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const x = center.x + dx - half;
        const y = center.y + dy - half;
        const key = `${x},${y}`;
        if (!this.dragPathSeen.has(key)) {
          this.dragPathSeen.add(key);
          this.dragPath.push({ x, y });
        }
      }
    }
  }

  private appendPathSegment(pt: GridPt): void {
    const prev = this.dragPath.length > 0 ? this.dragPath[this.dragPath.length - 1] : pt;
    const seg = rasterLine4(prev.x, prev.y, pt.x, pt.y);
    for (const c of seg) {
      const key = `${c.x},${c.y}`;
      if (!this.dragPathSeen.has(key)) {
        this.dragPathSeen.add(key);
        this.dragPath.push(c);
      }
    }
  }

  private snapAxisIfShift(start: GridPt, end: GridPt, shift: boolean): GridPt {
    if (!shift) return end;
    if (Math.abs(end.x - start.x) >= Math.abs(end.y - start.y)) {
      return { x: end.x, y: start.y };
    }
    return { x: start.x, y: end.y };
  }

  private handlePointerDragMove(pt: GridPt, shift: boolean): void {
    if (!this.dragStart) return;

    switch (this.tool.kind) {
      case 'road': {
        const mode = this.tool.roadDrawMode ?? this.roadDrawMode;
        const rType = this.tool.roadType ?? this.selectedRoadType;
        if (mode === 'free') {
          this.appendPathSegment(pt);
          this.setLivePreview(this.buildRoadPreview(this.dragPath, rType));
        } else {
          const end = this.snapAxisIfShift(this.dragStart, pt, shift);
          const cells = rasterLine4(this.dragStart.x, this.dragStart.y, end.x, end.y);
          this.setLivePreview(this.buildRoadPreview(cells, rType));
        }
        return;
      }

      case 'road_upgrade': {
        this.appendPathSegment(pt);
        this.setLivePreview(this.buildUpgradePreview(this.dragPath, this.tool.roadType ?? this.selectedRoadType));
        return;
      }

      case 'road_flip': {
        this.appendPathSegment(pt);
        this.setLivePreview(this.buildFlipPreview(this.dragPath));
        return;
      }

      case 'zone': {
        const mode = this.tool.zoneDrawMode ?? this.zoneDrawMode;
        const zType = this.tool.zoneType ?? this.selectedZoneType;
        if (mode === 'rect') {
          const cells = rasterRect(this.dragStart, pt);
          this.setLivePreview(this.buildZonePreview(cells, zType));
        } else {
          this.appendBrushCells(pt, 2);
          this.setLivePreview(this.buildZonePreview(this.dragPath, zType));
        }
        return;
      }

      case 'power_line': {
        const end = this.snapAxisIfShift(this.dragStart, pt, shift);
        const cells = rasterLine4(this.dragStart.x, this.dragStart.y, end.x, end.y);
        this.setLivePreview(this.buildPowerLinePreview(cells));
        return;
      }

      case 'pipe': {
        const end = this.snapAxisIfShift(this.dragStart, pt, shift);
        const cells = rasterLine4(this.dragStart.x, this.dragStart.y, end.x, end.y);
        this.setLivePreview(this.buildPipePreview(cells));
        return;
      }

      case 'district': {
        const districtId = this.tool.districtId ?? this.selectedDistrictId ?? 0;
        this.appendBrushCells(pt, this.districtBrushSize);
        this.setLivePreview(this.buildDistrictPreview(this.dragPath, districtId));
        return;
      }

      case 'terraform': {
        const mode = this.tool.terraformMode ?? this.selectedTerraformMode;
        if (this.terraformStroke) {
          // Yeni karoya geçince hemen bir adım uygula (hızlı sürüklemede iz bırakır)
          if (this.terraformStroke.accum >= TERRAFORM_TICK_SEC * 0.5) {
            this.terraformStroke.accum = 0;
            this.applyTerraformTick();
          } else {
            this.setLivePreview(this.buildTerraformPreview(this.brushCells(pt), mode));
          }
          return;
        }
        if (mode === 'slope' && this.dragStart) {
          this.setLivePreview(this.buildSlopePreview(this.dragStart, pt));
          return;
        }
        this.appendBrushCells(pt, this.terraformBrushSize);
        this.setLivePreview(this.buildTerraformPreview(this.dragPath, mode));
        return;
      }

      case 'bulldoze': {
        this.appendPathSegment(pt);
        this.setLivePreview(this.buildBulldozePreview(this.dragPath));
        return;
      }
    }
  }

  private handlePointerUp(pt: GridPt, shift: boolean): void {
    if (this.terraformStroke) {
      this.endTerraformStroke();
      if (this.hoveredCell) this.updateHoverPreview(this.hoveredCell);
      return;
    }
    const g = this.game;
    const start = this.dragStart;
    this.dragging = false;
    this.dragStart = null;
    if (!g || !start) return;

    switch (this.tool.kind) {
      case 'road': {
        const mode = this.tool.roadDrawMode ?? this.roadDrawMode;
        const rType = this.tool.roadType ?? this.selectedRoadType;
        let cells: GridPt[];
        let points: GridPt[];
        if (mode === 'free') {
          this.appendPathSegment(pt);
          cells = this.dragPath;
          points = [start, pt];
        } else {
          const end = this.snapAxisIfShift(start, pt, shift);
          cells = rasterLine4(start.x, start.y, end.x, end.y);
          points = [start, end];
        }
        const res = g.placeRoadCells(cells, rType, { points, elev: this.roadElev }, {
          level: this.roadLevel,
          auto: true,
        });
        if (res.ok) {
          modernSound.play('road');
          this.toastRoadElevation(res);
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.road.buildFailed'), 'err');
        }
        break;
      }

      case 'road_upgrade': {
        this.appendPathSegment(pt);
        const rType = this.tool.roadType ?? this.selectedRoadType;
        const res = g.upgradeRoadCells(this.dragPath, rType);
        if (res.ok) {
          modernSound.play('road');
          this.renderer?.markDirty();
          this.toast(t('ctrl.road.upgraded', { n: String(res.count ?? 0), cost: res.cost }), 'ok');
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.road.upgradeFailed'), 'err');
        }
        break;
      }

      case 'road_flip': {
        this.appendPathSegment(pt);
        const res = g.flipRoadDirection(this.dragPath);
        if (res.ok) {
          modernSound.play('click');
          this.renderer?.markDirty();
          this.toast(t('ctrl.road.flipped', { n: String(res.count ?? 0) }), 'ok');
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.road.flipFailed'), 'err');
        }
        break;
      }

      case 'zone': {
        const mode = this.tool.zoneDrawMode ?? this.zoneDrawMode;
        const zType = this.tool.zoneType ?? this.selectedZoneType;
        const cells = mode === 'rect' ? rasterRect(start, pt) : this.dragPath;
        const res = g.paintZoneCells(cells, zType);
        if (res.ok) {
          modernSound.play(zType === 'none' ? 'bulldoze' : 'zone');
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.zone.failed'), 'err');
        }
        break;
      }

      case 'power_line': {
        const end = this.snapAxisIfShift(start, pt, shift);
        const cells = rasterLine4(start.x, start.y, end.x, end.y);
        const res = g.placePowerLine(cells);
        if (res.ok) {
          modernSound.play('power');
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.power.failed'), 'err');
        }
        break;
      }

      case 'pipe': {
        const end = this.snapAxisIfShift(start, pt, shift);
        const cells = rasterLine4(start.x, start.y, end.x, end.y);
        const res = g.placePipeLine(cells);
        if (res.ok) {
          modernSound.play('pipe');
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.pipe.failed'), 'err');
        }
        break;
      }

      case 'district': {
        const districtId = this.tool.districtId ?? this.selectedDistrictId ?? 0;
        const res = g.paintDistrictCells(districtId, this.dragPath);
        if (res.ok) {
          modernSound.play(districtId === 0 ? 'bulldoze' : 'zone');
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.district.paintFailed'), 'err');
        }
        break;
      }

      case 'terraform': {
        const mode = this.tool.terraformMode ?? this.selectedTerraformMode;
        const res =
          mode === 'slope'
            ? g.terraformBrush({
                mode: 'slope',
                x: start.x,
                y: start.y,
                size: this.terraformBrushSize,
                strength: this.terraformStrength,
                slopeTo: pt,
              })
            : g.terraformCells(mode, this.dragPath);
        if (res.ok) {
          modernSound.play(mode === 'clear_trees' ? 'bulldoze' : 'build');
          this.renderer?.markDirty();
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.terraform.failed'), 'err');
        }
        break;
      }

      case 'bulldoze': {
        this.appendPathSegment(pt);
        const res = g.bulldozeCells(this.dragPath);
        if (res.ok) {
          modernSound.play('bulldoze');
          this.renderer?.markDirty();
          if (
            this.selectedBuildingId !== null &&
            !g.state.buildings.some((b) => b.id === this.selectedBuildingId)
          ) {
            this.selectedBuildingId = null;
            this.renderer?.setSelectedBuildingId(null);
          }
          if (
            this.selectedIntersection &&
            !this.isRoadIntersection(this.selectedIntersection.x, this.selectedIntersection.y)
          ) {
            this.selectedIntersection = null;
          }
        } else {
          modernSound.play('error');
          this.toast(resultReason(res, 'ctrl.bulldoze.failed'), 'err');
        }
        break;
      }
    }

    this.dragPath = [];
    this.dragPathSeen.clear();
    if (this.hoveredCell) {
      this.updateHoverPreview(this.hoveredCell);
    } else {
      this.setLivePreview(null);
    }
    this.emit();
  }

  // --- Canlı Önizleme Hesaplayıcıları ---

  private setLivePreview(preview: ModernPreviewState | null): void {
    if (preview === null && this.transitStops.length === 0) {
      this.renderer?.setTransitDraft?.(null);
    }
    this.preview = preview;
    this.renderer?.setPreview(preview);
    this.emitThrottled();
  }

  private updateHoverPreview(pt: GridPt): void {
    if (!this.game) return;
    // Onay bekleyen dokunmatik çizim varken (ör. kot değişti) önizleme çizimin tamamını göstermeyi sürdürür
    if (this.touchDraft && this.dragStart) {
      this.handlePointerDragMove(this.touchDraft, false);
      return;
    }

    switch (this.tool.kind) {
      case 'inspect':
        this.setLivePreview(null);
        return;

      case 'road': {
        const rType = this.tool.roadType ?? this.selectedRoadType;
        const mode = this.tool.roadDrawMode ?? this.roadDrawMode;
        if (mode === 'curve' && this.curvePoints.length === 1) {
          const cells = rasterLine4(this.curvePoints[0].x, this.curvePoints[0].y, pt.x, pt.y);
          this.setLivePreview(this.buildRoadPreview(cells, rType, pt, t('ctrl.road.curve2Control')));
        } else if (mode === 'curve' && this.curvePoints.length === 2) {
          const [p0, p1] = this.curvePoints;
          const cells = rasterQuadraticBezier(p0, p1, pt);
          this.setLivePreview(this.buildRoadPreview(cells, rType, p1, t('ctrl.road.curve3')));
        } else {
          this.setLivePreview(this.buildRoadPreview([pt], rType));
        }
        return;
      }

      case 'road_upgrade':
        this.setLivePreview(this.buildUpgradePreview([pt], this.tool.roadType ?? this.selectedRoadType));
        return;

      case 'road_flip':
        this.setLivePreview(this.buildFlipPreview([pt]));
        return;

      case 'zone': {
        const zType = this.tool.zoneType ?? this.selectedZoneType;
        const mode = this.tool.zoneDrawMode ?? this.zoneDrawMode;
        if (mode === 'fill') {
          const cells = this.computeZoneFillCells(pt, zType);
          this.setLivePreview(this.buildZonePreview(cells, zType));
        } else if (mode === 'brush') {
          const brush: GridPt[] = [
            { x: pt.x, y: pt.y },
            { x: pt.x + 1, y: pt.y },
            { x: pt.x, y: pt.y + 1 },
            { x: pt.x + 1, y: pt.y + 1 },
          ];
          this.setLivePreview(this.buildZonePreview(brush, zType));
        } else {
          this.setLivePreview(this.buildZonePreview([pt], zType));
        }
        return;
      }

      case 'building': {
        const defId = this.tool.buildingTypeId;
        if (!defId) return;
        this.setLivePreview(this.buildBuildingPreview(defId, pt));
        return;
      }

      case 'power_line':
        this.setLivePreview(this.buildPowerLinePreview([pt]));
        return;

      case 'pipe':
        this.setLivePreview(this.buildPipePreview([pt]));
        return;

      case 'transit_line':
        this.setLivePreview(this.buildTransitLinePreview(pt));
        return;

      case 'district': {
        const districtId = this.tool.districtId ?? this.selectedDistrictId ?? 0;
        const size = this.districtBrushSize;
        const half = Math.floor(size / 2);
        const brush: GridPt[] = [];
        for (let dy = 0; dy < size; dy++) {
          for (let dx = 0; dx < size; dx++) {
            brush.push({ x: pt.x + dx - (size > 2 ? half : 0), y: pt.y + dy - (size > 2 ? half : 0) });
          }
        }
        this.setLivePreview(this.buildDistrictPreview(brush, districtId));
        return;
      }

      case 'terraform': {
        const mode = this.tool.terraformMode ?? this.selectedTerraformMode;
        this.setLivePreview(this.buildTerraformPreview(this.brushCells(pt), mode));
        return;
      }

      case 'bulldoze':
        this.setLivePreview(this.buildBulldozePreview([pt]));
        return;

      case 'tile_buy':
        this.setLivePreview(this.buildTileBuyPreview(pt));
        return;
    }
  }

  private buildRoadPreview(
    pts: GridPt[],
    roadType: ModernRoadType,
    controlPoint: GridPt | null = null,
    overrideLabel?: string,
  ): ModernPreviewState {
    const g = this.game!;
    const def = ROAD_CATALOG[roadType];
    const level = this.roadLevel;
    const { w, occ } = g.state.grid;
    const unlocked = g.isMilestoneUnlocked(def.unlockMilestone);
    const lockReason = !unlocked
      ? t('ctrl.prev.needPop', { name: catText('road', roadType), pop: MODERN_MILESTONES[def.unlockMilestone].pop })
      : undefined;

    // Önizleme ve inşa aynı kot planını kullanır (köprü / viyadük / tünel / rampa / katlı kesişim)
    const plan = unlocked ? g.planRoadCells(pts, roadType, { level, auto: true }) : null;
    const planByIdx = new Map<number, RoadPlanCell>();
    if (plan) for (const pc of plan.cells) planByIdx.set(pc.idx, pc);

    const cells: ModernPreviewCell[] = [];
    let firstInvalid: string | undefined = lockReason ?? (plan && !plan.ok ? resultReason(plan) : undefined);

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!unlocked) {
        cells.push({ x, y, valid: false, reason: lockReason, level });
        continue;
      }
      if (!g.isCellUnlocked(x, y)) {
        const r = t('ctrl.prev.lockedTile');
        firstInvalid ??= r;
        cells.push({ x, y, valid: false, reason: r, level });
        continue;
      }
      const idx = y * w + x;
      if (occ[idx] >= 0) {
        const r = t('ctrl.prev.roadOverBuilding');
        firstInvalid ??= r;
        cells.push({ x, y, valid: false, reason: r, level });
        continue;
      }
      const pc = planByIdx.get(idx);
      cells.push({
        x,
        y,
        valid: !!plan && plan.ok,
        reason: plan && !plan.ok ? resultReason(plan) : undefined,
        level: pc ? pc.level : level,
        crossing: pc?.crossing,
      });
    }

    let cost = plan ? plan.cost : 0;
    const validNew = plan ? plan.newCount : 0;

    // Yüzey yolu arazi eğimini izler: tesviye (kazı/dolgu) maliyeti ve en büyük eğim sınırı
    let gradeTxt = '';
    if (plan && plan.ok && validNew > 0) {
      const grade = g.estimateRoadGrade(pts, plan);
      if (!grade.ok) {
        firstInvalid ??= t('ctrl.prev.roadTooSteep', { cut: String(grade.maxCut) });
        for (const c of cells) c.valid = false;
      } else if (grade.cost > 0) {
        cost += grade.cost;
        gradeTxt = t('ctrl.prev.grading', { cost: grade.cost });
      }
    }

    if (plan && plan.ok && !g.state.options.unlimitedMoney && cost > g.state.money) {
      firstInvalid = t('ctrl.prev.noMoney', { cost });
      for (const c of cells) c.valid = false;
    }

    // Etiket: hedef kot + otomatik yapılar
    const parts: string[] = [];
    if (level !== 0) parts.push(roadLevelText(level));
    if (plan && plan.ok) {
      if (plan.bridgeCount > 0) parts.push(t('ctrl.prev.bridges', { n: String(plan.bridgeCount) }));
      if (level === 0 && plan.viaductCount > 0) parts.push(t('ctrl.prev.viaducts', { n: String(plan.viaductCount) }));
      if (plan.rampCount > 0) parts.push(t('ctrl.prev.ramps', { n: String(plan.rampCount) }));
      if (plan.crossingCount > 0) parts.push(t('ctrl.prev.crossings', { n: String(plan.crossingCount) }));
    }
    const elevLabel = parts.join(' · ');
    const label = overrideLabel
      ? elevLabel
        ? `${overrideLabel} · ${elevLabel}`
        : overrideLabel
      : elevLabel
        ? t('ctrl.prev.roadLabelElev', {
            road: catText('road', roadType, 'shortName'),
            elev: elevLabel,
            n: String(pts.length),
            new: String(validNew),
            grade: gradeTxt,
          })
        : t('ctrl.prev.roadLabel', {
            road: catText('road', roadType, 'shortName'),
            n: String(pts.length),
            new: String(validNew),
            grade: gradeTxt,
          });

    return {
      kind: 'road',
      cells,
      cost,
      roadType,
      controlPoint,
      label,
      invalidReason: firstInvalid,
      roadLevel: level,
    };
  }

  private toastRoadElevation(res: ModernActionResult): void {
    const e = res.elevation;
    if (!e) return;
    const parts: string[] = [];
    if (e.bridge > 0) parts.push(t('ctrl.elev.bridgeTiles', { n: String(e.bridge) }));
    if (e.viaduct > 0) parts.push(t('ctrl.elev.viaductTiles', { n: String(e.viaduct) }));
    if (e.tunnel > 0) parts.push(t('ctrl.elev.tunnelTiles', { n: String(e.tunnel) }));
    if (e.ramp > 0) parts.push(t('ctrl.prev.ramps', { n: String(e.ramp) }));
    if (e.crossing > 0) parts.push(t('ctrl.elev.crossingsNoJunction', { n: String(e.crossing) }));
    if (parts.length > 0) {
      this.toast(t('ctrl.elev.built', { parts: parts.join(' · '), cost: res.cost }), 'ok');
    }
  }

  private buildUpgradePreview(pts: GridPt[], roadType: ModernRoadType): ModernPreviewState {
    const g = this.game!;
    const targetDef = ROAD_CATALOG[roadType];
    const targetCode = ROAD_TYPE_TO_CODE[roadType];
    const { w, road } = g.state.grid;
    const unlocked = g.isMilestoneUnlocked(targetDef.unlockMilestone);
    const cells: ModernPreviewCell[] = [];
    let cost = 0;
    let validCount = 0;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!unlocked || !g.isCellUnlocked(x, y)) {
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      const curCode = road[idx];
      if (curCode > 0 && curCode !== targetCode) {
        const curType = ROAD_CODE_TO_TYPE[curCode];
        const curCost = curType ? ROAD_CATALOG[curType].cost : 0;
        cost += Math.max(Math.round(targetDef.cost * 0.4), targetDef.cost - curCost);
        validCount++;
        cells.push({ x, y, valid: true });
      } else {
        cells.push({ x, y, valid: false });
      }
    }

    let invalidReason: string | undefined;
    if (!unlocked) {
      invalidReason = t('ctrl.prev.needPop', { name: catText('road', roadType), pop: MODERN_MILESTONES[targetDef.unlockMilestone].pop });
    } else if (validCount === 0) {
      invalidReason = t('ctrl.prev.noUpgradable');
    } else if (!g.state.options.unlimitedMoney && cost > g.state.money) {
      invalidReason = t('ctrl.prev.noMoney', { cost });
      for (const c of cells) c.valid = false;
    }

    return {
      kind: 'upgrade',
      cells,
      cost,
      roadType,
      label: t('ctrl.prev.upgradeLabel', { road: catText('road', roadType, 'shortName'), n: String(validCount) }),
      invalidReason,
    };
  }

  private buildFlipPreview(pts: GridPt[]): ModernPreviewState {
    const g = this.game!;
    const { w, road } = g.state.grid;
    const oneWayCode = ROAD_TYPE_TO_CODE.road_2l_oneway;
    const rampCode = ROAD_TYPE_TO_CODE.highway_ramp;
    const cells: ModernPreviewCell[] = [];
    let validCount = 0;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      const idx = y * w + x;
      const ok = g.isCellUnlocked(x, y) && (road[idx] === oneWayCode || road[idx] === rampCode);
      if (ok) validCount++;
      cells.push({ x, y, valid: ok });
    }

    return {
      kind: 'flip',
      cells,
      cost: 0,
      label: t('ctrl.prev.flipLabel', { n: String(validCount) }),
      invalidReason: validCount === 0 ? t('ctrl.prev.flipPick') : undefined,
    };
  }

  private buildZonePreview(pts: GridPt[], zoneType: ModernZoneType): ModernPreviewState {
    const g = this.game!;
    const { w, terrain, road, occ, zone } = g.state.grid;
    const unlocked = zoneType === 'none' || g.isMilestoneUnlocked(ZONE_CATALOG[zoneType].unlockMilestone);
    const zCode = ZONE_TYPE_TO_CODE[zoneType];
    const cells: ModernPreviewCell[] = [];
    let validCount = 0;
    let firstInvalid: string | undefined;

    if (zoneType !== 'none' && !unlocked) {
      const zdef = ZONE_CATALOG[zoneType];
      firstInvalid = t('ctrl.prev.needPop', { name: catText('zone', zoneType), pop: MODERN_MILESTONES[zdef.unlockMilestone].pop });
    }

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      const idx = y * w + x;
      if (!unlocked) {
        cells.push({ x, y, valid: false, reason: firstInvalid });
        continue;
      }
      if (!g.isCellUnlocked(x, y)) {
        const r = t('ctrl.prev.zoneLocked');
        firstInvalid ??= r;
        cells.push({ x, y, valid: false, reason: r });
        continue;
      }
      if (zoneType === 'none') {
        const ok = zone[idx] !== 0;
        if (ok) validCount++;
        cells.push({ x, y, valid: ok });
        continue;
      }
      if (terrain[idx] === TERRAIN_WATER) {
        firstInvalid ??= t('ctrl.prev.zoneWater');
        cells.push({ x, y, valid: false });
        continue;
      }
      if (road[idx] > 0) {
        continue;
      }
      if (occ[idx] >= 0) {
        const b = g.state.buildings.find((it) => it.id === occ[idx]);
        if (b && b.zone === 'none') {
          firstInvalid ??= t('ctrl.prev.zonePublic');
          cells.push({ x, y, valid: false });
          continue;
        }
      }
      const near = hasZonableRoadNear(g, x, y);
      if (!near.zonable) {
        const r = near.highwayOnly
          ? t('ctrl.prev.zoneHighway')
          : t('ctrl.prev.zoneTooFar');
        firstInvalid ??= r;
        cells.push({ x, y, valid: false, reason: r });
        continue;
      }
      if (zone[idx] !== zCode) validCount++;
      cells.push({ x, y, valid: true });
    }

    const zLabel = zoneType === 'none' ? t('ctrl.prev.zoneClear') : catText('zone', zoneType, 'shortName');
    return {
      kind: 'zone',
      cells,
      cost: 0,
      zoneType,
      label: t('ctrl.prev.zoneLabel', { zone: zLabel, n: String(validCount) }),
      invalidReason: validCount === 0 ? (firstInvalid ?? t('ctrl.prev.zoneNone')) : undefined,
    };
  }

  private computeZoneFillCells(start: GridPt, zoneType: ModernZoneType): GridPt[] {
    const g = this.game!;
    if (!g.isCellInBounds(start.x, start.y) || !g.isCellUnlocked(start.x, start.y)) return [start];
    const { w, h, terrain, road, occ, zone } = g.state.grid;
    const startIdx = start.y * w + start.x;
    const startZone = zone[startIdx];

    if (zoneType !== 'none') {
      if (terrain[startIdx] === TERRAIN_WATER || road[startIdx] > 0) return [start];
      if (!hasZonableRoadNear(g, start.x, start.y).zonable) return [start];
    } else if (startZone === 0) {
      return [start];
    }

    const out: GridPt[] = [];
    const visited = new Uint8Array(w * h);
    const queue: GridPt[] = [start];
    visited[startIdx] = 1;
    const MAX_FILL = 256;

    while (queue.length > 0 && out.length < MAX_FILL) {
      const cur = queue.shift()!;
      out.push(cur);
      const dirs: [number, number][] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (visited[nIdx]) continue;
        visited[nIdx] = 1;
        if (!g.isCellUnlocked(nx, ny)) continue;
        if (zone[nIdx] !== startZone) continue;
        if (zoneType !== 'none') {
          if (terrain[nIdx] === TERRAIN_WATER || road[nIdx] > 0 || occ[nIdx] >= 0) continue;
          if (!hasZonableRoadNear(g, nx, ny).zonable) continue;
        }
        queue.push({ x: nx, y: ny });
      }
    }
    return out;
  }

  private buildBuildingPreview(defId: string, cursor: GridPt): ModernPreviewState {
    const g = this.game!;
    const def = BUILDING_CATALOG[defId];
    if (!def) {
      return { kind: 'building', cells: [], cost: 0, invalidReason: t('ctrl.prev.unknownBuilding') };
    }
    const bx = cursor.x - Math.floor(def.w / 2);
    const by = cursor.y - Math.floor(def.h / 2);
    const check = g.canPlaceBuilding(defId, bx, by);
    const checkReason = check.ok ? undefined : resultReason(check);
    const cells: ModernPreviewCell[] = [];

    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = bx + dx;
        const cy = by + dy;
        if (g.isCellInBounds(cx, cy)) {
          cells.push({ x: cx, y: cy, valid: check.ok, reason: check.ok ? undefined : checkReason });
        }
      }
    }

    let extra = '';
    if (def.windScaled && g.isCellInBounds(cursor.x, cursor.y)) {
      const windVal = g.state.grid.wind[cursor.y * g.state.grid.w + cursor.x];
      const estMw = Math.round(2 + (windVal / 100) * 14);
      extra = t('ctrl.prev.wind', { mw: String(estMw) });
    } else if (def.powerProdMW > 0) {
      extra = ` · +${def.powerProdMW} MW`;
    } else if (def.waterProdM3 > 0) {
      extra = ` · +${fmtNum(def.waterProdM3)} m³`;
    } else if (def.sewageCapM3 > 0) {
      extra = ` · +${fmtNum(def.sewageCapM3)} m³`;
    } else if (def.serviceRadius > 0) {
      extra = t('ctrl.prev.radius', { r: String(def.serviceRadius) });
    }

    if (check.ok) extra += this.waterForecastText(defId, bx, by);

    return {
      kind: 'building',
      cells,
      cost: def.cost,
      buildingTypeId: defId,
      serviceRadius: def.serviceRadius > 0 ? def.serviceRadius : undefined,
      label: `${catText('bld', defId)}${extra}`,
      invalidReason: checkReason,
    };
  }

  private waterForecastKey = '';
  private waterForecastCache = '';

  /** Pompa/deşarj önizlemesi: bu noktada su kalitesi ne olur (sözle)? */
  private waterForecastText(defId: string, x: number, y: number): string {
    const s = this.game!.state;
    if (!isSurfacePump(defId) && defId !== 'sewage_outfall') return '';
    const key = `${defId}|${x},${y}|${s.tick}|${s.buildings.length}`;
    if (key === this.waterForecastKey) return this.waterForecastCache;
    this.waterForecastKey = key;
    const f = forecastPlacement(s, defId, x, y);
    this.waterForecastCache = !f
      ? ''
      : isSurfacePump(defId)
        ? t(`ctrl.prev.wq.pump.${f.level}`)
        : f.pumps === 0
          ? t('ctrl.prev.wq.out.none')
          : f.dirtyPumps > 0
            ? t('ctrl.prev.wq.out.dirty', { n: f.dirtyPumps })
            : t(f.level === 1 ? 'ctrl.prev.wq.out.slight' : 'ctrl.prev.wq.out.safe');
    return this.waterForecastCache;
  }

  /** Kirli su çeken pompaya git ve kirlilik katmanını aç. */
  focusDirtyPump(): void {
    const s = this.game?.state;
    const b = s?.buildings.find((o) => o.id === s.waterQuality?.worstPumpId);
    if (!b) return;
    this.focusEmergency({ x: b.x + b.w * 0.5, y: b.y + b.h * 0.5 });
    this.setOverlay('water_pollution');
  }

  private validateTransitStop(
    pt: GridPt,
    kind: ModernTransitKind,
  ): { valid: boolean; reason?: string; x: number; y: number } {
    const g = this.game!;
    const snap = g.snapTransitStop(kind, pt.x, pt.y);
    if (!snap.ok) return { valid: false, reason: resultReason(snap), x: pt.x, y: pt.y };
    return { valid: true, x: snap.x, y: snap.y };
  }

  /** Yerleştirilen duraklar arası (açık uçlu) güzergâh önbelleği. */
  private transitPlacedPath: GridPt[] | null = null;
  private transitPlacedKey = '';

  private getTransitPlacedPath(kind: ModernTransitKind): GridPt[] | null {
    const g = this.game!;
    const key = `${kind}|${this.transitStops.map((p) => `${p.x},${p.y}`).join(';')}`;
    if (key === this.transitPlacedKey) return this.transitPlacedPath;
    this.transitPlacedKey = key;
    this.transitPlacedPath = null;
    if (this.transitStops.length >= 2) {
      const res = g.previewTransitRoute(kind, this.transitStops, true);
      if (res.ok) this.transitPlacedPath = res.path;
    }
    return this.transitPlacedPath;
  }

  private handleTransitStopClick(pt: GridPt): void {
    const g = this.game;
    if (!g) return;
    const kind = this.tool.transitKind ?? 'bus';
    const check = this.validateTransitStop(pt, kind);
    if (!check.valid) {
      modernSound.play('error');
      this.toast(check.reason || t('ctrl.transit.stopInvalid'), 'err');
      return;
    }
    const snapped: GridPt = { x: check.x, y: check.y };
    const first = this.transitStops[0];
    // İlk durağa tekrar tıklamak hattı kapatır (bitirir)
    if (this.transitStops.length >= 2 && first && first.x === snapped.x && first.y === snapped.y) {
      this.finishTransitLine();
      return;
    }
    const already = this.transitStops.some((s) => s.x === snapped.x && s.y === snapped.y);
    if (already) {
      modernSound.play('error');
      this.toast(t('ctrl.transit.stopDuplicate'), 'warn');
      return;
    }
    const last = this.transitStops[this.transitStops.length - 1];
    if (last) {
      const seg = g.previewTransitRoute(kind, [last, snapped], true);
      if (!seg.ok) {
        modernSound.play('error');
        this.toast(transitSegmentReason(seg, this.transitStops.length), 'err');
        return;
      }
    }
    this.transitStops.push(snapped);
    modernSound.play('click');
    this.setLivePreview(this.buildTransitLinePreview(pt));
    this.emit();
  }

  private buildTransitLinePreview(cursor: GridPt): ModernPreviewState {
    const g = this.game!;
    const kind = this.tool.transitKind ?? 'bus';
    const curCheck = this.validateTransitStop(cursor, kind);
    const snapped: GridPt = { x: curCheck.x, y: curCheck.y };
    const stops = this.transitStops;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const closesLoop = curCheck.valid && stops.length >= 2 && first.x === snapped.x && first.y === snapped.y;
    const dup = !closesLoop && stops.some((s) => s.x === snapped.x && s.y === snapped.y);

    let cursorPath: GridPt[] | null = null;
    let reason: string | undefined = curCheck.valid ? undefined : curCheck.reason;
    if (curCheck.valid && last && !dup && (last.x !== snapped.x || last.y !== snapped.y)) {
      const seg = g.previewTransitRoute(kind, [last, snapped], true);
      if (seg.ok) {
        cursorPath = seg.path;
      } else {
        reason = transitSegmentReason(seg, stops.length);
      }
    }
    // Dokunmatikte imleç, az önce konan durağın üstünde kalır: bu bir hata değildir
    const justPlaced = this.touchUi && dup && last.x === snapped.x && last.y === snapped.y;
    if (dup) reason = justPlaced ? undefined : t('ctrl.transit.stopDuplicate');
    const cursorOk = curCheck.valid && !dup && (stops.length === 0 || cursorPath !== null || closesLoop);

    // Kapanış bölümü (hat döngüsü: son durak → ilk durak)
    let closingPath: GridPt[] | null = null;
    if (stops.length >= 1 && first) {
      const tail = cursorOk && !closesLoop ? snapped : last;
      if (tail && (tail.x !== first.x || tail.y !== first.y) && (stops.length >= 2 || cursorOk)) {
        const seg = g.previewTransitRoute(kind, [tail, first], true);
        if (seg.ok) closingPath = seg.path;
      }
    }

    const placedPath = this.getTransitPlacedPath(kind);
    this.renderer?.setTransitDraft?.({
      kind,
      color: TRANSIT_DRAFT_COLORS[kind],
      stops: stops.map((p) => ({ x: p.x, y: p.y })),
      path: placedPath,
      cursorPath: cursorOk ? cursorPath : null,
      closingPath,
      cursor: g.isCellInBounds(snapped.x, snapped.y) && !justPlaced ? snapped : null,
      cursorValid: cursorOk,
    });

    // Maliyet tahmini: durak + yeni ray/tünel karoları
    const stopCount = Math.max(2, stops.length + (cursorOk && !closesLoop ? 1 : 0));
    let trackCells = 0;
    if (kind === 'train' || kind === 'tram' || kind === 'metro') {
      const seen = new Set<string>();
      for (const arr of [placedPath, cursorOk ? cursorPath : null, closingPath]) {
        if (!arr) continue;
        for (const p of arr) seen.add(`${p.x},${p.y}`);
      }
      trackCells = seen.size;
    }
    const estCost = transitLineCost(kind, stopCount, trackCells);
    const name = transitKindName(kind);
    const n = String(stops.length);
    const hint =
      stops.length === 0
        ? t('ctrl.transit.hintFirst', { line: name, hint: transitStopHint(kind) })
        : closesLoop
          ? t('ctrl.transit.hintClose', { line: name, n })
          : stops.length >= 2
            ? t('ctrl.transit.hintMore', { line: name, n })
            : t('ctrl.transit.hintNeed', { line: name, n });
    return {
      kind: kind === 'metro' ? 'pipe' : 'power_line',
      cells:
        g.isCellInBounds(snapped.x, snapped.y) && !justPlaced ? [{ x: snapped.x, y: snapped.y, valid: cursorOk, reason }] : [],
      cost: estCost,
      label: hint,
      invalidReason: cursorOk ? undefined : reason,
    };
  }

  private buildDistrictPreview(pts: GridPt[], districtId: number): ModernPreviewState {
    const g = this.game!;
    const { w, terrain, district } = g.state.grid;
    const cells: ModernPreviewCell[] = [];
    let validCount = 0;
    let firstInvalid: string | undefined;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!g.isCellUnlocked(x, y)) {
        firstInvalid ??= t('ctrl.prev.districtLocked');
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      if (districtId !== 0 && terrain[idx] === TERRAIN_WATER) {
        cells.push({ x, y, valid: false });
        continue;
      }
      if (district[idx] !== districtId) validCount++;
      cells.push({ x, y, valid: true });
    }

    const dName =
      districtId === 0
        ? t('ctrl.prev.districtEraser')
        : (g.state.districts.find((d) => d.id === districtId)?.name ?? t('ctrl.prev.districtFallback'));
    return {
      kind: 'zone',
      cells,
      cost: 0,
      label: t('ctrl.prev.districtLabel', { name: dName, size: String(this.districtBrushSize), n: String(validCount) }),
      invalidReason: validCount === 0 && firstInvalid ? firstInvalid : undefined,
    };
  }

  private buildTerraformPreview(pts: GridPt[], mode: ModernTerraformMode): ModernPreviewState {
    const g = this.game!;
    const { w, terrain, occ, road, zone } = g.state.grid;
    const unitCost = TERRAFORM_COST_BY_MODE[mode] ?? 20;
    const modeLabel = t(`ctrl.prev.tf.${mode}`);

    const cells: ModernPreviewCell[] = [];
    let validCount = 0;
    let firstInvalid: string | undefined;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!g.isCellUnlocked(x, y)) {
        firstInvalid ??= t('ctrl.prev.tf.locked');
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      if (occ[idx] >= 0 || road[idx] > 0) {
        firstInvalid ??= t('ctrl.prev.tf.occupied');
        cells.push({ x, y, valid: false });
        continue;
      }
      if (mode === 'trees') {
        const curT = terrain[idx];
        const ok = curT !== TERRAIN_WATER && curT !== TERRAIN_ROCK && curT !== TERRAIN_FOREST && zone[idx] === 0;
        if (ok) validCount++;
        cells.push({ x, y, valid: ok });
      } else if (mode === 'clear_trees') {
        const ok = terrain[idx] === TERRAIN_FOREST;
        if (ok) validCount++;
        cells.push({ x, y, valid: ok });
      } else {
        validCount++;
        cells.push({ x, y, valid: true });
      }
    }

    if (CONTINUOUS_TERRAFORM.has(mode) && pts.length > 0) {
      // Canlı maliyet: bir fırça adımının tahmini (dryRun) + sürmekte olan darbenin toplamı
      const center = this.hoveredCell ?? pts[Math.floor(pts.length / 2)];
      const est = g.terraformBrush({
        mode: mode as 'raise' | 'lower' | 'level' | 'smooth',
        x: center.x,
        y: center.y,
        size: this.terraformBrushSize,
        strength: this.terraformStrength,
        targetHeight: this.terraformStroke?.target,
        dryRun: true,
      });
      const strengthLabel = t(`ctrl.prev.tf.strength.${this.terraformStrength}`);
      const hNow = g.getSurfaceHeight(center.x, center.y);
      const strokeTxt = this.terraformStroke ? t('ctrl.prev.tf.stroke', { cost: this.terraformStrokeCost }) : '';
      const targetTxt = mode === 'level' && this.terraformStroke ? ` → ${this.terraformStroke.target}` : '';
      return {
        kind: mode === 'lower' ? 'bulldoze' : 'zone',
        cells,
        cost: est.ok ? est.cost : 0,
        label: t('ctrl.prev.tf.brushLabel', {
          mode: modeLabel,
          size: String(this.terraformBrushSize),
          strength: strengthLabel,
          h: String(hNow),
          target: targetTxt,
          cost: est.ok ? est.cost : 0,
          stroke: strokeTxt,
        }),
        invalidReason: validCount === 0 ? (firstInvalid ?? t('ctrl.prev.tf.noTiles')) : est.ok ? undefined : resultReason(est),
      };
    }

    const cost = g.state.options.unlimitedMoney ? 0 : validCount * unitCost;
    if (!g.state.options.unlimitedMoney && cost > g.state.money) {
      firstInvalid = t('ctrl.prev.tf.noMoney', { cost });
      for (const c of cells) c.valid = false;
    }

    return {
      kind: mode === 'lower' || mode === 'clear_trees' ? 'bulldoze' : 'zone',
      cells,
      cost,
      label: t('ctrl.prev.tf.label', { mode: modeLabel, size: String(this.terraformBrushSize), n: String(validCount) }),
      invalidReason: validCount === 0 ? (firstInvalid ?? t('ctrl.prev.tf.noTiles')) : firstInvalid,
    };
  }

  /** Eğim aracı önizlemesi: iki nokta arasındaki rampa şeridi + maliyet. */
  private buildSlopePreview(a: GridPt, b: GridPt): ModernPreviewState {
    const g = this.game!;
    const size = this.terraformBrushSize;
    const r = size <= 1 ? 0.5 : size * 0.5 + 0.15;
    const ax = a.x + 0.5;
    const ay = a.y + 0.5;
    const bx = b.x + 0.5;
    const by = b.y + 0.5;
    const lenSq = (bx - ax) ** 2 + (by - ay) ** 2;
    const minX = Math.floor(Math.min(ax, bx) - r);
    const maxX = Math.ceil(Math.max(ax, bx) + r);
    const minY = Math.floor(Math.min(ay, by) - r);
    const maxY = Math.ceil(Math.max(ay, by) + r);
    const { w, occ, road } = g.state.grid;
    const cells: ModernPreviewCell[] = [];
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (!g.isCellInBounds(x, y)) continue;
        const px = x + 0.5;
        const py = y + 0.5;
        let t = lenSq > 0 ? ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / lenSq : 0;
        t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(px - (ax + (bx - ax) * t), py - (ay + (by - ay) * t));
        if (d > Math.max(0.5, r)) continue;
        const idx = y * w + x;
        cells.push({ x, y, valid: g.isCellUnlocked(x, y) && occ[idx] < 0 && road[idx] === 0 });
      }
    }
    const est = g.terraformBrush({
      mode: 'slope',
      x: a.x,
      y: a.y,
      size,
      strength: this.terraformStrength,
      slopeTo: b,
      dryRun: true,
    });
    const h0 = g.getSurfaceHeight(a.x, a.y);
    const h1 = g.getSurfaceHeight(b.x, b.y);
    return {
      kind: 'zone',
      cells,
      cost: est.ok ? est.cost : 0,
      label: t('ctrl.prev.tf.slopeLabel', { h0: String(h0), h1: String(h1), size: String(size), cost: est.ok ? est.cost : 0 }),
      invalidReason: est.ok || (a.x === b.x && a.y === b.y) ? undefined : resultReason(est),
    };
  }

  private buildPowerLinePreview(pts: GridPt[]): ModernPreviewState {
    const g = this.game!;
    const { w, occ, powerLine, road, zone, terrain } = g.state.grid;
    const cells: ModernPreviewCell[] = [];
    const validIndices: number[] = [];
    let firstInvalid: string | undefined;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!g.isCellUnlocked(x, y)) {
        firstInvalid ??= t('ctrl.prev.power.locked');
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      if (occ[idx] >= 0 || zone[idx] > 0) {
        firstInvalid ??= t('ctrl.prev.power.occupied');
        cells.push({ x, y, valid: false });
        continue;
      }
      if (powerLine[idx] === 0) validIndices.push(idx);
      cells.push({ x, y, valid: true });
    }

    // Direkler suya dikilemez: su üzerindeki tel açıklığı sınırlı
    const pathIdxs: number[] = [];
    for (const { x, y } of pts) if (g.isCellInBounds(x, y)) pathIdxs.push(y * w + x);
    const waterSpan = longestWaterSpan(g.state.grid, pathIdxs);
    if (waterSpan > POWER_MAX_WATER_SPAN) {
      firstInvalid = t('ctrl.prev.power.waterSpan', { span: String(waterSpan), max: String(POWER_MAX_WATER_SPAN) });
      for (const c of cells) c.valid = false;
    }

    let pylonCount = 0;
    let lastPylonPos = -99;
    for (let i = 0; i < validIndices.length; i++) {
      const idx = validIndices[i];
      const canPylon = occ[idx] < 0 && road[idx] === 0 && zone[idx] === 0 && terrain[idx] !== TERRAIN_WATER;
      if (!canPylon) continue;
      const isFirst = pylonCount === 0;
      const isLast = i === validIndices.length - 1;
      const spacingOk = i - lastPylonPos >= 3 && validIndices.length - 1 - i >= 2;
      const isBank =
        (i + 1 < validIndices.length && terrain[validIndices[i + 1]] === TERRAIN_WATER) ||
        (i > 0 && terrain[validIndices[i - 1]] === TERRAIN_WATER);
      if (isFirst || (isLast && i - lastPylonPos >= 2) || spacingOk || (isBank && i - lastPylonPos >= 1)) {
        pylonCount++;
        lastPylonPos = i;
      }
    }

    const wireOnly = validIndices.length - pylonCount;
    const cost =
      validIndices.length === 0
        ? 0
        : Math.max(POWER_WIRE_SPAN_COST, pylonCount * POWER_LINE_COST_PER_CELL + wireOnly * POWER_WIRE_SPAN_COST);
    if (!g.state.options.unlimitedMoney && cost > g.state.money) {
      firstInvalid = t('ctrl.prev.power.noMoney', { cost });
      for (const c of cells) c.valid = false;
    }

    return {
      kind: 'power_line',
      cells,
      cost,
      label:
        waterSpan > 0 && waterSpan <= POWER_MAX_WATER_SPAN
          ? t('ctrl.prev.power.labelWater', {
              p: String(pylonCount),
              n: String(validIndices.length),
              span: String(waterSpan),
            })
          : t('ctrl.prev.power.label', { p: String(pylonCount), n: String(validIndices.length) }),
      invalidReason: validIndices.length === 0 ? (firstInvalid ?? t('ctrl.prev.power.none')) : firstInvalid,
    };
  }

  private buildPipePreview(pts: GridPt[]): ModernPreviewState {
    const g = this.game!;
    const { w, pipe } = g.state.grid;
    const cells: ModernPreviewCell[] = [];
    let validCount = 0;
    let firstInvalid: string | undefined;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!g.isCellUnlocked(x, y)) {
        firstInvalid ??= t('ctrl.prev.pipe.locked');
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      if (pipe[idx] === 0) validCount++;
      cells.push({ x, y, valid: true });
    }

    const cost = validCount * PIPE_COST_PER_CELL;
    if (!g.state.options.unlimitedMoney && cost > g.state.money) {
      firstInvalid = t('ctrl.prev.pipe.noMoney', { cost });
      for (const c of cells) c.valid = false;
    }

    return {
      kind: 'pipe',
      cells,
      cost,
      label: t('ctrl.prev.pipe.label', { n: String(validCount) }),
      invalidReason: validCount === 0 ? (firstInvalid ?? t('ctrl.prev.pipe.none')) : firstInvalid,
    };
  }

  private buildBulldozePreview(pts: GridPt[]): ModernPreviewState {
    const g = this.game!;
    const { w, occ, road, powerLine, pipe, zone } = g.state.grid;
    const cells: ModernPreviewCell[] = [];
    let hits = 0;

    for (const { x, y } of pts) {
      if (!g.isCellInBounds(x, y)) continue;
      if (!g.isCellUnlocked(x, y)) {
        cells.push({ x, y, valid: false });
        continue;
      }
      const idx = y * w + x;
      const hasAny = occ[idx] >= 0 || road[idx] > 0 || powerLine[idx] === 1 || pipe[idx] === 1 || zone[idx] > 0;
      if (hasAny) hits++;
      cells.push({ x, y, valid: hasAny });
    }

    return {
      kind: 'bulldoze',
      cells,
      cost: hits * BULLDOZE_COST_PER_ITEM,
      label: t('ctrl.prev.bulldozeLabel', { n: String(hits) }),
      invalidReason: hits === 0 ? t('ctrl.prev.bulldozeNone') : undefined,
    };
  }

  private buildTileBuyPreview(pt: GridPt): ModernPreviewState {
    const g = this.game!;
    const { tileCols, tileRows, tileSize, unlockedTiles } = g.state.grid;
    const tx = Math.floor(pt.x / tileSize);
    const ty = Math.floor(pt.y / tileSize);

    if (tx < 0 || ty < 0 || tx >= tileCols || ty >= tileRows) {
      return { kind: 'tile_buy', cells: [], cost: 0, invalidReason: t('ctrl.prev.tile.outside') };
    }

    const tidx = ty * tileCols + tx;
    const alreadyOpen = unlockedTiles[tidx] === 1;
    const adj =
      (tx > 0 && unlockedTiles[ty * tileCols + (tx - 1)] === 1) ||
      (tx + 1 < tileCols && unlockedTiles[ty * tileCols + (tx + 1)] === 1) ||
      (ty > 0 && unlockedTiles[(ty - 1) * tileCols + tx] === 1) ||
      (ty + 1 < tileRows && unlockedTiles[(ty + 1) * tileCols + tx] === 1);

    const currentUnlocked = g.state.unlockedTiles.filter(Boolean).length;
    const cost = 12_000 + Math.max(0, currentUnlocked - 4) * 4_000;
    const hasCredit =
      g.state.options.unlockAll || g.state.options.unlockAllTiles || g.state.tilePurchaseCredits > 0;

    let reason: string | undefined;
    if (alreadyOpen) reason = t('ctrl.prev.tile.alreadyOpen');
    else if (!adj) reason = t('ctrl.prev.tile.notAdjacent');
    else if (!hasCredit) reason = t('ctrl.prev.tile.needMilestone');
    else if (!g.state.options.unlimitedMoney && g.state.money < cost) {
      reason = t('ctrl.prev.noMoney', { cost });
    }

    const valid = !reason;
    const x0 = tx * tileSize;
    const y0 = ty * tileSize;
    // Kenar çizgisi karolarını önizle (hafif ve net)
    const cells: ModernPreviewCell[] = [];
    for (let i = 0; i < tileSize; i += 2) {
      cells.push({ x: x0 + i, y: y0, valid });
      cells.push({ x: x0 + i, y: y0 + tileSize - 1, valid });
      cells.push({ x: x0, y: y0 + i, valid });
      cells.push({ x: x0 + tileSize - 1, y: y0 + i, valid });
    }

    return {
      kind: 'tile_buy',
      cells,
      cost: alreadyOpen ? 0 : cost,
      label: t('ctrl.prev.tile.label', { x: String(tx + 1), y: String(ty + 1) }),
      invalidReason: reason,
    };
  }
}

export const modernCtl = new ModernController();

if (typeof window !== 'undefined') {
  (window as unknown as { modernCtl?: ModernController }).modernCtl = modernCtl;
}
