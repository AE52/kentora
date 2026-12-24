// Kentora — Harita Kurulum Ekranı ve Oyun İçi Modern HUD (Preact).
// Oyuncuya görünen tüm metinler ../i18n sözlüğünden (`ui.` anahtarları) gelir; dil değişince kök bileşen yeniden çizer.

import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ctl } from '../../controller';
import { modernSound } from '../audio/modernSound';
import { catText, difficultyText } from '../i18n/catalogText';
import {
  fmtDate,
  fmtMoney,
  fmtNum,
  fmtPct,
  fmtSignedMoney,
  LANGS,
  setLang,
  t,
} from '../i18n/i18n';
import {
  customMapName,
  disasterName,
  financePointLabel,
  postText,
  powerTierText,
  roadLevelText,
  transitBrokenText,
  transitLineName,
} from '../i18n/simText';
import {
  modernCtl,
  TERRAFORM_BRUSH_SIZES,
  type ModernDayTimeMode,
  type ModernToolbarCategory,
} from '../modernController';
import { modernAssetUrl } from '../render/modernAssets';
import { TERRAFORM_COST_PER_UNIT } from '../sim/terrain';
import type { ModernFollowedVehicle } from '../render/modernRenderTypes';
import {
  BUILDING_CATALOG,
  LOAN_LIST,
  MAP_CATALOG,
  MAP_LIST,
  MODERN_MILESTONES,
  PIPE_COST_PER_CELL,
  POLICY_LIST,
  POWER_LINE_COST_PER_CELL,
  ROAD_CATALOG,
  ROAD_LIST,
  SPECIALIZATION_LIST,
  TERRAFORM_COST_BY_MODE,
  ZONE_LIST,
  type ModernBuildingDef,
} from '../sim/catalog';
import { deleteCustomMap, loadCustomMaps } from '../sim/modernGame';
import {
  POWER_MAX_WATER_SPAN,
  ROAD_LEVEL_MAX,
  ROAD_LEVEL_MIN,
  roadCellBuildCost,
  roadCellUpkeepMult,
} from '../sim/roadElevation';
import { TERRAIN_GRASS, TERRAIN_WATER } from '../sim/types';
import type {
  ModernAlertKind,
  ModernBuilding,
  ModernCustomMapData,
  ModernDetailedTaxZoneKey,
  ModernDisasterKind,
  ModernDistrictSpecialization,
  ModernIntersectionLaneMode,
  ModernIntersectionMode,
  ModernMapId,
  ModernOverlay,
  ModernPowerBlackout,
  ModernSeason,
  ModernServiceBudgetKey,
  ModernTerraformMode,
  ModernTransitKind,
  ModernWeatherCondition,
} from '../sim/types';
import { withShortcut } from '../shortcuts';
import { isSurfacePump, waterLevel } from '../sim/waterQuality';
// Bileşen stilleri (touch.css, saves.css …) bunun üzerine yazar: önce yüklenmeli
import './ModernApp.css';
import { Minimap, MinimapButton } from './Minimap';
import { ShortcutsLink, ShortcutsWindow } from './ShortcutsWindow';
import { AchievementsDrawer, GoalsDrawer, ProgressTabs } from './GoalsDrawer';
import { TutorialCard, TutorialLink, tutorialVisible } from './TutorialCard';
import { EmergencyAlerts, EmergencyStatsCard } from './Emergencies';
import { TaxiCard } from './TaxiCard';
import { DirtyWaterStrip, WaterLegendNote, WaterQualityRow } from './WaterQuality';
import { FpsMeter, GraphicsControls } from './GraphicsControls';
import { SaveDialog, useSaves } from './SaveDialog';
import { TouchActionBar, useLayoutVars } from './TouchControls';
import { useLang } from './useLang';

function useModernCtl(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const un = modernCtl.subscribe(() => setTick((v) => v + 1));
    return () => {
      un();
    };
  }, []);
}

/** Grafik ekseni için kısa para (tr: 12B₵ · en: 12K₵). Ondalık ayırıcı bilinçli olarak noktadır (eski görünüm). */
function fmtAxisMoney(n: number): string {
  const abs = Math.abs(n);
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  if (abs >= 1_000_000) return t('ui.axis.millions', { sign, v: (abs / 1_000_000).toFixed(1) });
  if (abs >= 10_000) return t('ui.axis.thousands', { sign, v: String(Math.round(abs / 1_000)) });
  if (abs >= 1_000) return t('ui.axis.thousands', { sign, v: (abs / 1_000).toFixed(1) });
  return t('ui.axis.units', { sign, v: String(Math.round(abs)) });
}

function fmtHour(hour: number): string {
  const h = Math.floor(((hour % 24) + 24) % 24);
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** İşaretli yüzde (+%5 / +5%). */
function fmtSignedPct(n: number): string {
  return `${n > 0 ? '+' : ''}${fmtPct(n)}`;
}

const SEASON_IDS: readonly ModernSeason[] = ['spring', 'summer', 'autumn', 'winter'];

function seasonText(s: ModernSeason): string {
  return t(`ui.season.${SEASON_IDS.includes(s) ? s : 'winter'}`);
}

const WEATHER_ICONS: Record<ModernWeatherCondition, string> = {
  sunny: '☀',
  cloudy: '⛅',
  rain: '🌧',
  fog: '🌫',
  snow: '❄',
};

function weatherText(w: ModernWeatherCondition): string {
  return t(`ui.weather.${w}`);
}

const VEHICLE_KIND_ICONS: Record<ModernFollowedVehicle['kind'], string> = {
  car: '🚗',
  bus: '🚌',
  truck: '🚛',
  firetruck: '🚒',
  ambulance: '🚑',
  tram: '🚊',
  taxi: '🚕',
};

const SPEC_ICONS: Record<ModernDistrictSpecialization, string> = {
  none: '🏘',
  agriculture: '🌾',
  forestry: '🌲',
  oil: '🛢',
  ore: '⛏',
  tourism: '🏨',
  leisure: '🎭',
  eco_res: '🌿',
};

/** Arazi araçları; ad/açıklama `ui.tf.<mode>` ve `ui.tf.<mode>.desc` anahtarlarından gelir. */
const TERRAFORM_TOOLS: readonly { mode: ModernTerraformMode; icon: string }[] = [
  { mode: 'raise', icon: '⬆' },
  { mode: 'lower', icon: '⬇' },
  { mode: 'level', icon: '═' },
  { mode: 'slope', icon: '◢' },
  { mode: 'smooth', icon: '〰' },
  { mode: 'trees', icon: '🌲' },
  { mode: 'clear_trees', icon: '🪓' },
];

const tfLabel = (mode: ModernTerraformMode) => t(`ui.tf.${mode}`);
const tfDesc = (mode: ModernTerraformMode) => t(`ui.tf.${mode}.desc`);

/** Fırça gücü seçenekleri (1 hafif · 2 orta · 3 güçlü). */
const BRUSH_STRENGTHS = [1, 2, 3] as const;

const BUILDING_THUMB_MAP: Record<string, string> = {
  wind_turbine: 'wind_turbine',
  coal_plant: 'coal_plant',
  solar_farm: 'solar_farm',
  gas_plant: 'gas_plant',
  nuclear_plant: 'nuclear_plant',
  power_pylon: 'power_pylon',
  water_pump: 'water_pump',
  water_tower: 'water_tower',
  sewage_treatment_small: 'sewage_treatment',
  sewage_outfall: 'sewage_treatment',
  sewage_treatment: 'sewage_treatment',
  clinic: 'clinic',
  hospital: 'hospital',
  cemetery: 'cemetery',
  crematorium: 'library',
  fire_station: 'fire_station',
  police_station: 'police_station',
  prison_complex: 'prison_complex',
  elementary_school: 'elementary_school',
  high_school: 'high_school',
  university: 'university',
  library: 'library',
  science_museum: 'science_museum',
  garbage_depot: 'garbage_depot',
  incinerator: 'incinerator',
  city_park: 'park_plaza',
  botanical_park: 'botanical_park',
  monument_tower: 'monument_tower',
  bus_depot: 'bus_depot',
  tram_depot: 'tram_depot',
  metro_entrance: 'metro_entrance',
  train_station: 'train_station',
  cargo_station: 'cargo_station',
  ferry_terminal: 'ferry_terminal',
  taxi_depot: 'taxi_depot',
  airport_terminal: 'airport_terminal',
};

/** Bina uyarı etiketi (`ui.alert.<tür>`). */
const alertText = (kind: ModernAlertKind) => t(`ui.alert.${kind}`);

interface OverlayMeta {
  id: ModernOverlay;
  gradient: string;
}

/** Bilgi katmanları; ad `ui.overlay.<id>`, lejant uçları `ui.overlay.<id>.low/high`. */
const OVERLAY_LIST: readonly OverlayMeta[] = [
  { id: 'none', gradient: '' },
  { id: 'power', gradient: 'linear-gradient(90deg, #4b2330, #f0b44c, #68f0b8)' },
  { id: 'water', gradient: 'linear-gradient(90deg, #273147, #4e8df5, #3ec49a)' },
  { id: 'traffic', gradient: 'linear-gradient(90deg, #3ec49a, #f0b44c, #e85468)' },
  { id: 'land_value', gradient: 'linear-gradient(90deg, #2c3a55, #3ec49a, #f0b44c)' },
  { id: 'pollution', gradient: 'linear-gradient(90deg, #24383b, #a87236, #b8324c)' },
  { id: 'water_pollution', gradient: 'linear-gradient(90deg, #2f8fe0, #b8a13a, #6b3a16)' },
  { id: 'noise', gradient: 'linear-gradient(90deg, #283650, #f0b44c, #e85468)' },
  { id: 'wind', gradient: 'linear-gradient(90deg, #1d2a42, #4e8df5, #68f0d8)' },
  { id: 'resources', gradient: 'linear-gradient(90deg, #4e9e56, #d99b38, #7b66a8)' },
  { id: 'health', gradient: 'linear-gradient(90deg, #222c40, #3ec49a)' },
  { id: 'fire', gradient: 'linear-gradient(90deg, #222c40, #e86a4a)' },
  { id: 'police', gradient: 'linear-gradient(90deg, #222c40, #4e8df5)' },
  { id: 'education', gradient: 'linear-gradient(90deg, #222c40, #6dc4e8)' },
  { id: 'transit', gradient: 'linear-gradient(90deg, #38bdf8, #3ec49a, #a855f7, #f59e0b, #06b6d4)' },
];

const overlayLabel = (id: ModernOverlay) => t(`ui.overlay.${id}`);

/** Harita kartındaki bağlantı/özellik etiketleri (`ui.mapTag.<harita>.<i>`). */
const MAP_TAG_COUNT = 4;

const START_MONEY_PRESETS = [
  { amount: 75_000, labelKey: 'ui.setup.money.normal' },
  { amount: 150_000, labelKey: 'ui.setup.money.comfy' },
  { amount: 500_000, labelKey: 'ui.setup.money.wide' },
] as const;

/** Vergi satırları (`ui.tax.<anahtar>`). */
const ZONE_TAX_ROWS: readonly ModernDetailedTaxZoneKey[] = ['res_low', 'res_high', 'com_low', 'com_high', 'ind', 'office'];

/** Hizmet bütçesi satırları (`ui.svcBudget.<anahtar>`). */
const BUDGET_ROWS: readonly ModernServiceBudgetKey[] = [
  'power',
  'water',
  'health',
  'fire',
  'police',
  'education',
  'garbage',
  'parks',
  'transit',
];

/** Hat türleri; ad `ui.transitKind.<tür>`, kısa ad `ui.transitKind.<tür>.short`. */
const TRANSIT_LINE_KINDS: readonly { kind: ModernTransitKind; icon: string }[] = [
  { kind: 'bus', icon: '🚌' },
  { kind: 'tram', icon: '🚊' },
  { kind: 'metro', icon: '🚇' },
  { kind: 'train', icon: '🚆' },
  { kind: 'ferry', icon: '⛴' },
];

const transitKindLabel = (k: ModernTransitKind) => t(`ui.transitKind.${k}`);
const transitKindShort = (k: ModernTransitKind) => t(`ui.transitKind.${k}.short`);
const transitKindRequirement = (k: ModernTransitKind) => t(`ui.transitReq.${k}`);

export function ModernApp() {
  useModernCtl();
  useLang();

  if (ctl.screen === 'modern_setup') {
    return <ModernSetupScreen />;
  }
  return <ModernInGameHud />;
}

/** TR / EN dil seçici (kurulum ekranı ve oyun içi ayarlar). */
function LangToggle() {
  const lang = useLang();
  return (
    <div class="mod-seg mod-lang-seg" role="group" aria-label={t('common.language')} title={t('common.language')}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          class={lang === l ? 'active' : ''}
          title={t(`common.lang.${l}`)}
          aria-pressed={lang === l}
          onClick={() => {
            if (lang === l) return;
            modernSound.play('click');
            setLang(l);
          }}
        >
          {t(`common.langShort.${l}`)}
        </button>
      ))}
    </div>
  );
}

/* =====================================================================
   HARİTA & SANDBOX KURULUM EKRANI
   ===================================================================== */

function MapSketch({ mapId }: { mapId: ModernMapId }) {
  if (mapId === 'marmar_koyu') {
    return (
      <svg viewBox="0 0 240 82" preserveAspectRatio="none">
        <rect width="240" height="82" fill="#2d4338" />
        <path d="M0,18 Q60,4 125,16 T240,12 L240,0 L0,0 Z" fill="#44584c" />
        <path d="M0,54 Q65,42 120,60 T240,52 L240,82 L0,82 Z" fill="#1e4964" />
        <path d="M0,51 Q65,39 120,57 T240,49 L240,55 Q180,62 120,62 T0,57 Z" fill="#b4a78b" opacity="0.7" />
        <path d="M0,22 L240,22" stroke="#e86a4a" stroke-width="2.4" stroke-dasharray="6 3" />
        <path d="M120,22 L120,44" stroke="#f0b44c" stroke-width="2" />
        <circle cx="120" cy="44" r="4" fill="#3ec49a" />
      </svg>
    );
  }
  if (mapId === 'dicleyaka') {
    return (
      <svg viewBox="0 0 240 82" preserveAspectRatio="none">
        <rect width="240" height="82" fill="#344a38" />
        <ellipse cx="75" cy="44" rx="48" ry="26" fill="#466240" opacity="0.8" />
        <ellipse cx="176" cy="36" rx="42" ry="22" fill="#466240" opacity="0.7" />
        <path d="M0,48 C55,20 110,68 165,36 C195,20 220,30 240,44" fill="none" stroke="#22526e" stroke-width="16" stroke-linecap="round" />
        <path d="M0,24 L240,24" stroke="#e86a4a" stroke-width="2.2" stroke-dasharray="6 3" />
        <path d="M115,24 L115,54" stroke="#f0b44c" stroke-width="2" />
        <circle cx="115" cy="36" r="4" fill="#3ec49a" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 240 82" preserveAspectRatio="none">
      <rect width="240" height="82" fill="#36463a" />
      <path d="M0,0 L240,0 L240,22 Q170,12 110,24 T0,18 Z" fill="#596068" />
      <path d="M0,82 L240,82 L240,62 Q165,70 115,58 T0,66 Z" fill="#505760" />
      <path d="M0,44 Q85,36 150,48 T240,40" fill="none" stroke="#26546e" stroke-width="7" />
      <path d="M0,33 L240,33" stroke="#e86a4a" stroke-width="2.2" stroke-dasharray="6 3" />
      <circle cx="122" cy="33" r="4" fill="#3ec49a" />
    </svg>
  );
}

function RatingDots({ value, sage = false }: { value: number; sage?: boolean }) {
  return (
    <div class="mod-dots">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} class={'mod-dot' + (sage ? ' sage' : '') + (n <= value ? ' on' : '')} />
      ))}
    </div>
  );
}

function ModernSetupScreen() {
  const [mapId, setMapId] = useState<ModernMapId>('marmar_koyu');
  const [customMaps, setCustomMaps] = useState<ModernCustomMapData[]>(() => loadCustomMaps());
  const [selectedCustomId, setSelectedCustomId] = useState<string | null>(null);
  const [cityName, setCityName] = useState<string>(MAP_CATALOG.marmar_koyu.name);
  const [customName, setCustomName] = useState(false);
  const [startMoney, setStartMoney] = useState<number>(75_000);
  const [unlimitedMoney, setUnlimitedMoney] = useState(false);
  const [unlockAllTiles, setUnlockAllTiles] = useState(false);
  const [unlockAll, setUnlockAll] = useState(false);
  const [disasters, setDisasters] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savesOpen, setSavesOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  useSaves();
  const hasSaved = modernCtl.hasSave();

  const selectedCustomMap = selectedCustomId
    ? (customMaps.find((m) => m.id === selectedCustomId) ?? null)
    : null;
  const mapW = selectedCustomMap?.w ?? 150;
  const mapH = selectedCustomMap?.h ?? 150;
  const tileGridCols = mapW === 144 && mapH === 144 ? 4 : 5;
  const totalMapTiles = tileGridCols * tileGridCols;

  const onSelectMap = (id: ModernMapId) => {
    modernSound.play('click');
    setMapId(id);
    setSelectedCustomId(null);
    if (!customName) {
      setCityName(MAP_CATALOG[id].name);
    }
  };

  const onSelectCustomMap = (cm: ModernCustomMapData) => {
    modernSound.play('click');
    setSelectedCustomId(cm.id);
    if (!customName) {
      setCityName(cm.name);
    }
  };

  const onDeleteCustomMap = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    modernSound.play('bulldoze');
    deleteCustomMap(id);
    const next = loadCustomMaps();
    setCustomMaps(next);
    if (selectedCustomId === id) {
      setSelectedCustomId(null);
      if (!customName) {
        setCityName(MAP_CATALOG[mapId].name);
      }
    }
  };

  const onLaunch = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const defaultName = selectedCustomMap ? selectedCustomMap.name : MAP_CATALOG[mapId].name;
      await modernCtl.startNewCity(mapId, cityName || defaultName, {
        startMoney,
        unlimitedMoney,
        unlockAllTiles,
        unlockAll,
        disasters,
        ...(selectedCustomMap
          ? { customMapId: selectedCustomMap.id, customMap: selectedCustomMap }
          : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  const onOpenEditor = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await modernCtl.startMapEditor(mapId, selectedCustomMap ?? undefined);
    } finally {
      setBusy(false);
    }
  };

  const onContinue = async () => {
    if (busy) return;
    setBusy(true);
    try {
      setLoadError((await modernCtl.loadSavedCity()) ? null : modernCtl.lastSaveError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="mod-setup-screen">
      {savesOpen && <SaveDialog mode="menu" onClose={() => setSavesOpen(false)} />}
      <div class="mod-setup-panel">
        {loadError && <div class="mod-toast err">{t(loadError)}</div>}
        <div class="mod-setup-head">
          <div class="mod-setup-title-wrap">
            <div class="mod-setup-logo">🏙</div>
            <div>
              <h2 class="mod-setup-title">{t('ui.setup.title')}</h2>
              <div class="mod-setup-sub">{t('ui.setup.subtitle')}</div>
            </div>
          </div>
          <div class="mod-setup-head-actions">
            <LangToggle />
            <button
              type="button"
              class="mod-btn-editor"
              disabled={busy}
              title={t('ui.setup.editorTitle')}
              onClick={onOpenEditor}
            >
              {t('ui.setup.editor')}
            </button>
            {hasSaved && (
              <button class="mod-btn-sage" disabled={busy} onClick={onContinue}>
                {t('ui.setup.continue')}
              </button>
            )}
            <button type="button" class="mod-btn-ghost" disabled={busy} onClick={() => setSavesOpen(true)}>
              {t('save.titleMenu')}
            </button>
            <button class="mod-btn-ghost" disabled={busy} onClick={() => ctl.exitModernToMenu()}>
              {t('ui.setup.mainMenu')}
            </button>
          </div>
        </div>

        <div>
          <div class="mod-section-label">{t('ui.setup.step1')}</div>
          <div class="mod-map-grid">
            {MAP_LIST.map((m) => {
              const sel = selectedCustomId === null && m.id === mapId;
              return (
                <button
                  key={m.id}
                  type="button"
                  class={'mod-map-card' + (sel ? ' selected' : '')}
                  onClick={() => onSelectMap(m.id)}
                >
                  <div class="mod-map-preview">
                    <MapSketch mapId={m.id} />
                    <span class={'mod-map-diff' + (m.difficulty === 'Orta' ? ' mid' : '')}>
                      {difficultyText(m.difficulty)}
                    </span>
                  </div>
                  <div class="mod-map-name-row">
                    <span class="mod-map-name">{catText('map', m.id)}</span>
                    <span class="mod-map-buildable">{t('ui.setup.buildable', { p: m.buildablePct })}</span>
                  </div>
                  <p class="mod-map-desc">{catText('map', m.id, 'description')}</p>
                  <div class="mod-map-tags">
                    {Array.from({ length: MAP_TAG_COUNT }, (_, i) => (
                      <span key={i} class={'mod-tag' + (i === 0 ? ' hi' : '')}>
                        {t(`ui.mapTag.${m.id}.${i}`)}
                      </span>
                    ))}
                  </div>
                  <div class="mod-map-ratings">
                    <div class="mod-rating-row">
                      <span>{t('ui.setup.rating.wind')}</span>
                      <RatingDots value={m.windRating} sage />
                    </div>
                    <div class="mod-rating-row">
                      <span>{t('ui.setup.rating.water')}</span>
                      <RatingDots value={m.waterRating} sage />
                    </div>
                    <div class="mod-rating-row">
                      <span>{t('ui.setup.rating.fertile')}</span>
                      <RatingDots value={m.fertileRating} />
                    </div>
                    <div class="mod-rating-row">
                      <span>{t('ui.setup.rating.ore')}</span>
                      <RatingDots value={Math.max(m.oreRating, m.oilRating)} />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {customMaps.length > 0 && (
            <div class="mod-custom-maps-sec">
              <div class="mod-section-label" style={{ marginTop: '10px' }}>
                {t('ui.setup.customMaps', { n: String(customMaps.length) })}
              </div>
              <div class="mod-custom-map-grid">
                {customMaps.map((cm) => {
                  const sel = selectedCustomId === cm.id;
                  const dt = new Date(cm.createdAt);
                  const dateTxt = fmtDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
                  return (
                    <div
                      key={cm.id}
                      role="button"
                      tabIndex={0}
                      class={'mod-custom-map-card' + (sel ? ' selected' : '')}
                      onClick={() => onSelectCustomMap(cm)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') onSelectCustomMap(cm);
                      }}
                    >
                      <div class="mod-custom-map-info">
                        <span class="mod-custom-map-name">🗺 {customMapName(cm.name)}</span>
                        <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                          {cm.w}×{cm.h} · {dateTxt}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="mod-mini-btn danger"
                        title={t('ui.setup.deleteCustomMap')}
                        onClick={(e) => onDeleteCustomMap(e as unknown as MouseEvent, cm.id)}
                      >
                        🗑
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div class="mod-setup-config">
          <div class="mod-field">
            <div class="mod-section-label">{t('ui.setup.step2')}</div>
            <input
              type="text"
              value={cityName}
              maxLength={32}
              placeholder={t('ui.setup.cityNamePlaceholder')}
              onInput={(e) => {
                setCustomName(true);
                setCityName((e.target as HTMLInputElement).value);
              }}
            />
            <span class="mod-setup-hint">
              {t('ui.setup.mapSize', {
                w: String(mapW),
                h: String(mapH),
                cols: String(tileGridCols),
                n: String(totalMapTiles),
              })}
            </span>
          </div>

          <div class="mod-field">
            <div class="mod-section-label">{t('ui.setup.step3')}</div>
            <div class="mod-money-pills">
              {START_MONEY_PRESETS.map((p) => (
                <button
                  key={p.amount}
                  type="button"
                  class={'mod-money-pill' + (!unlimitedMoney && startMoney === p.amount ? ' active' : '')}
                  disabled={unlimitedMoney}
                  onClick={() => {
                    modernSound.play('click');
                    setStartMoney(p.amount);
                  }}
                >
                  <strong>{fmtMoney(p.amount)}</strong>
                  <span>{t(p.labelKey)}</span>
                </button>
              ))}
            </div>
          </div>

          <div class="mod-field">
            <div class="mod-section-label">{t('ui.setup.step4')}</div>
            <div class="mod-sandbox-list">
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlimitedMoney}
                  onChange={(e) => setUnlimitedMoney((e.target as HTMLInputElement).checked)}
                />
                <span>{t('ui.setup.optUnlimitedMoney')}</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlockAllTiles}
                  onChange={(e) => setUnlockAllTiles((e.target as HTMLInputElement).checked)}
                />
                <span>{t('ui.setup.optAllTiles', { n: String(totalMapTiles) })}</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlockAll}
                  onChange={(e) => setUnlockAll((e.target as HTMLInputElement).checked)}
                />
                <span>{t('ui.setup.optUnlockAll')}</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={disasters}
                  onChange={(e) => setDisasters((e.target as HTMLInputElement).checked)}
                />
                <span>{t('ui.setup.optDisasters')}</span>
              </label>
            </div>
          </div>
        </div>

        <div class="mod-setup-foot">
          <div class="mod-setup-hint">
            {t(modernCtl.touchUi ? 'ui.setup.hintTouch' : 'ui.setup.hint')} {t('ui.setup.saveNote')}
          </div>
          <button class="mod-btn-coral mod-launch-btn" disabled={busy} onClick={onLaunch}>
            {busy ? t('ui.setup.launching') : t('ui.setup.launch')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* =====================================================================
   OYUN İÇİ MODERN HUD
   ===================================================================== */

function ModernMapEditorBar() {
  const tool = modernCtl.tool;
  const isTerraform = tool.kind === 'terraform';
  const isHighway = tool.kind === 'road' && tool.roadType === 'highway';
  const isBulldoze = tool.kind === 'bulldoze';
  const undoBtn = (
    <button
      type="button"
      class="mod-icon-btn"
      disabled={!modernCtl.canUndo()}
      title={t('ui.undoTitle')}
      onClick={() => modernCtl.undoLastAction()}
    >
      ↩
    </button>
  );

  return (
    <header class="mod-editor-bar">
      <div class="mod-editor-left">
        <span class="mod-editor-badge">{t('ui.setup.editor')}</span>
        <input
          type="text"
          class="mod-editor-name"
          value={modernCtl.editorMapName}
          maxLength={40}
          placeholder={t('ui.editor.namePlaceholder')}
          onInput={(e) => modernCtl.setEditorMapName((e.target as HTMLInputElement).value)}
        />
        {/* Dokunmatikte kayan araç şeridinin sonunda kaybolmasın; klavye olmadığı için yineleme de burada */}
        {modernCtl.touchUi && (
          <>
            {undoBtn}
            <button
              type="button"
              class="mod-icon-btn"
              disabled={!modernCtl.canRedo()}
              title={t('ui.redoTitle')}
              onClick={() => modernCtl.redoLastAction()}
            >
              ↪
            </button>
          </>
        )}
      </div>

      <div class="mod-editor-tools">
        {TERRAFORM_TOOLS.map((item) => {
          const active = isTerraform && (tool.terraformMode ?? modernCtl.selectedTerraformMode) === item.mode;
          return (
            <button
              key={item.mode}
              type="button"
              class={'mod-submode-btn' + (active ? ' active' : '')}
              title={tfDesc(item.mode)}
              onClick={() => modernCtl.selectTerraformMode(item.mode)}
            >
              {item.icon} {tfLabel(item.mode)}
            </button>
          );
        })}

        <button
          type="button"
          class={'mod-submode-btn' + (isHighway ? ' active' : '')}
          title={t('ui.editor.highwayTitle')}
          onClick={() => modernCtl.selectEditorHighway()}
        >
          {t('ui.editor.highway')}
        </button>

        <button
          type="button"
          class={'mod-submode-btn' + (isBulldoze ? ' active' : '')}
          title={t('ui.editor.bulldozeTitle')}
          onClick={() => {
            modernSound.play('click');
            modernCtl.setTool({ kind: 'bulldoze' });
          }}
        >
          {t('ui.editor.bulldoze')}
        </button>

        {isTerraform && (
          <div class="mod-seg" title={t('ui.brush.size')}>
            {TERRAFORM_BRUSH_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                class={modernCtl.terraformBrushSize === sz ? 'active' : ''}
                onClick={() => modernCtl.setTerraformBrushSize(sz)}
              >
                {sz}×
              </button>
            ))}
          </div>
        )}
        {isTerraform && (
          <div class="mod-seg" title={t('ui.brush.strength')}>
            {BRUSH_STRENGTHS.map((st) => (
              <button
                key={st}
                type="button"
                class={modernCtl.terraformStrength === st ? 'active' : ''}
                onClick={() => modernCtl.setTerraformStrength(st)}
              >
                {t(`ui.brush.strength.${st}`)}
              </button>
            ))}
          </div>
        )}

        {!modernCtl.touchUi && undoBtn}
      </div>

      <div class="mod-editor-actions">
        <button
          type="button"
          class="mod-btn-sage mod-editor-act-btn"
          title={t('ui.editor.saveTitle')}
          onClick={() => modernCtl.saveEditorMap()}
        >
          {t('ui.editor.save')}
        </button>
        <button
          type="button"
          class="mod-btn-coral mod-editor-act-btn"
          title={t('ui.editor.playTitle')}
          onClick={() => modernCtl.playFromEditor()}
        >
          {t('ui.editor.play')}
        </button>
        <button
          type="button"
          class="mod-btn-ghost mod-editor-act-btn"
          onClick={() => modernCtl.exitEditorToSetup()}
        >
          {t('ui.editor.backToSetup')}
        </button>
      </div>
    </header>
  );
}

function ModernDisasterBanner() {
  const dis = modernCtl.game?.state.activeDisaster;
  if (!dis) return null;
  const icon = dis.kind === 'storm' ? '⛈' : dis.kind === 'heatwave' ? '🔥' : '🌋';
  return (
    <div class="mod-disaster-banner">
      <span>
        {icon} <strong>{t('ui.disaster.title', { name: disasterName(dis.kind, dis.name) })}</strong> ·{' '}
        {t('ui.disaster.status', { days: dis.remainingDays, pct: fmtPct(dis.recoveryPct) })}
      </span>
      <button
        type="button"
        class="mod-mini-pill-btn"
        title={t('ui.disaster.focusTitle')}
        onClick={() => modernCtl.focusActiveDisaster()}
      >
        {t('ui.focus')}
      </button>
    </div>
  );
}

function VehicleFollowCard({ drawerOpen }: { drawerOpen: boolean }) {
  const v = modernCtl.followedVehicle;
  if (!v) return null;
  const hasSubtray = modernCtl.activeCategory !== null && modernCtl.activeCategory !== 'bulldoze';

  return (
    <div
      class={
        'mod-follow-card' +
        (hasSubtray ? ' with-subtray' : '') +
        (drawerOpen ? ' with-drawer' : '')
      }
    >
      <div class="mod-follow-head">
        <div class="mod-follow-title">
          <span class="mod-follow-ico">{VEHICLE_KIND_ICONS[v.kind] ?? '🚗'}</span>
          <div class="mod-follow-id">
            <div class="mod-follow-name">{v.citizenName}</div>
            <div class="mod-follow-role">{v.roleLabel}</div>
          </div>
        </div>
        <span class="mod-pill ok">{t('ui.kmh', { v: String(Math.round(v.speedKmh)) })}</span>
      </div>
      <div class="mod-follow-route" title={t('ui.follow.route', { from: v.originLabel, to: v.destLabel })}>
        <div class="mod-follow-stop">
          <span class="mod-follow-dot origin" aria-hidden="true" />
          <span class="mod-follow-stop-lbl">{v.originLabel}</span>
        </div>
        <span class="mod-follow-arrow" aria-hidden="true">→</span>
        <div class="mod-follow-stop dest">
          <span class="mod-follow-dot dest" aria-hidden="true" />
          <span class="mod-follow-stop-lbl">{v.destLabel}</span>
        </div>
      </div>
      <div class="mod-follow-actions">
        <button
          type="button"
          class="mod-submode-btn"
          onClick={() => modernCtl.followRandomVehicle()}
        >
          {t('ui.follow.another')}
        </button>
        <button
          type="button"
          class="mod-submode-btn mod-btn-danger"
          onClick={() => modernCtl.stopFollowingVehicle()}
        >
          {t('ui.follow.stop')}
        </button>
      </div>
    </div>
  );
}

function ModernInGameHud() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => modernCtl.handleKeyDown(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useLayoutVars();

  const g = modernCtl.game;
  if (!g) return null;
  const rootClass = 'modern-root' + (modernCtl.touchUi ? ' touch-ui' : '');

  if (modernCtl.mapEditorMode) {
    return (
      <div class={rootClass}>
        <ModernMapEditorBar />
        <div class="mod-editor-touch">
          <TouchActionBar />
        </div>
        <ModernTopBannerStack />
        <ModernPreviewReadout />
        <ShortcutsWindow />
      </div>
    );
  }

  if (modernCtl.hudHidden) {
    const dayIcon =
      modernCtl.dayHour < 6 || modernCtl.dayHour >= 20
        ? '🌙'
        : modernCtl.dayHour >= 17.5
          ? '🌇'
          : modernCtl.dayHour < 9.5
            ? '🌅'
            : '☀';
    const curPreviewWeather = modernCtl.weatherPreview;
    return (
      <div class="modern-root">
        <div class="mod-photo-bar">
          <span class="mod-photo-title">{t('ui.photo.title')}</span>
          <span class="mod-photo-time">
            {dayIcon} {fmtHour(modernCtl.dayHour)}
          </span>
          <span class="mod-photo-sep">|</span>
          <div class="mod-photo-group" role="group" aria-label={t('ui.photo.timeOfDay')}>
            {(
              [
                ['morning', t('ui.photo.dawn')],
                ['noon', t('ui.time.noon')],
                ['sunset', t('ui.photo.golden')],
                ['night', t('ui.time.night')],
              ] as [ModernDayTimeMode, string][]
            ).map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                class={'mod-photo-chip' + (modernCtl.dayTimeMode === m ? ' active' : '')}
                onClick={() => modernCtl.setDayTimeMode(m)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <span class="mod-photo-sep">|</span>
          <div class="mod-photo-group" role="group" aria-label={t('ui.photo.weatherPreview')}>
            {(
              [
                [null, '🔄', t('ui.photo.naturalWeather')],
                ['sunny', '☀', t('ui.photo.sun')],
                ['rain', '🌧', t('ui.photo.rain')],
                ['fog', '🌫', t('ui.photo.fog')],
                ['snow', '❄', t('ui.photo.snow')],
              ] as [ModernWeatherCondition | null, string, string][]
            ).map(([w, ico, ttl]) => (
              <button
                key={w ?? 'auto'}
                type="button"
                class={'mod-photo-chip' + (curPreviewWeather === w ? ' active' : '')}
                title={ttl}
                onClick={() => modernCtl.setPhotoWeatherPreview(w)}
              >
                {ico}
              </button>
            ))}
          </div>
          <span class="mod-photo-sep">|</span>
          <button
            type="button"
            class="mod-photo-save"
            title={t('ui.photo.saveTitle')}
            onClick={() => modernCtl.capturePhotoPng()}
          >
            {modernCtl.photoFlashText ?? t('ui.photo.save')}
          </button>
          <button
            type="button"
            class="mod-photo-exit"
            title={t('ui.photo.exitTitle')}
            onClick={() => modernCtl.toggleHudHidden()}
          >
            {t('ui.photo.exit')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class={rootClass}>
      <ModernTopBar />
      <ModernTopBannerStack />
      <ModernLeftDrawer />
      <ModernBuildingInspector />
      <IntersectionCard />
      <VehicleFollowCard drawerOpen={modernCtl.drawer !== 'none'} />
      <ModernPreviewReadout />
      <ModernOverlayLegend />
      <ModernBottomDock />
      <Minimap />
      <ShortcutsWindow />
      {modernCtl.graphics.showFps && <FpsMeter />}
      {modernCtl.saveDialogOpen && <SaveDialog mode="game" onClose={() => modernCtl.setSaveDialog(false)} />}
    </div>
  );
}

/* --- ÜST BİLGİ ŞERİDİ --- */

function ModernTopBar() {
  const [openPop, setOpenPop] = useState<'none' | 'time' | 'weather' | 'audio'>('none');
  const [more, setMore] = useState(false);
  const g = modernCtl.game!;
  const s = g.state;

  const curMs = s.milestoneIdx >= 0 ? MODERN_MILESTONES[s.milestoneIdx] : null;
  const nextMs = s.milestoneIdx + 1 < MODERN_MILESTONES.length ? MODERN_MILESTONES[s.milestoneIdx + 1] : null;

  const powerDeficit = s.powerUseMW > s.powerProdMW && s.powerUseMW > 0;
  const powerOk = !powerDeficit;
  const powerTight = powerOk && s.powerUseMW > 0 && s.powerProdMW < s.powerUseMW * 1.15;

  const waterPct =
    s.waterUseM3 <= 0 ? (s.waterProdM3 > 0 ? 100 : 0) : Math.min(100, Math.round((s.waterProdM3 / s.waterUseM3) * 100));
  const sewagePct =
    s.sewageUseM3 <= 0
      ? s.sewageCapM3 > 0
        ? 100
        : 0
      : Math.min(100, Math.round((s.sewageCapM3 / s.sewageUseM3) * 100));
  const waterDeficit = s.waterUseM3 > 0 && (waterPct < 95 || s.waterUseM3 > s.waterProdM3);
  const sewageDeficit = s.sewageUseM3 > 0 && (sewagePct < 95 || s.sewageUseM3 > s.sewageCapM3);
  const hydroDeficit = waterDeficit || sewageDeficit;

  const audio = modernCtl.getAudioSettings();
  const muted = audio.muted;
  const weatherState = s.weather;
  const wCond: ModernWeatherCondition = WEATHER_ICONS[weatherState.condition] ? weatherState.condition : 'sunny';
  const wIcon = WEATHER_ICONS[wCond];
  const wLabel = weatherText(wCond);
  const seasonLabel = seasonText(weatherState.season);
  const windTxt = weatherState.windBonusPct ? t('ui.weather.wind', { pct: fmtSignedPct(weatherState.windBonusPct) }) : '';
  const heatTxt = weatherState.heatingLoadPct ? t('ui.weather.heating', { pct: fmtPct(weatherState.heatingLoadPct) }) : '';

  const dayIcon =
    modernCtl.dayHour < 6 || modernCtl.dayHour >= 20
      ? '🌙'
      : modernCtl.dayHour >= 17.5
        ? '🌇'
        : modernCtl.dayHour < 9.5
          ? '🌅'
          : '☀';

  const togglePop = (pop: 'time' | 'weather' | 'audio') => {
    modernSound.play('click');
    setOpenPop((cur) => (cur === pop ? 'none' : pop));
  };

  return (
    <header class={'mod-topbar' + (more ? ' more-open' : '')}>
      <div class="mod-tb-city">
        <span class="mod-city-name" title={s.cityName}>
          {s.cityName}
        </span>
        <button
          class="mod-ms-badge"
          title={
            nextMs
              ? t('ui.top.nextMilestone', { name: catText('ms', nextMs.index), pop: nextMs.pop })
              : t('ui.top.allMilestonesDone')
          }
          onClick={() => modernCtl.setDrawer('milestones')}
        >
          {curMs ? `★ ${catText('ms', curMs.index)}` : t('ui.top.newSettlement')}
        </button>
      </div>

      <div class="mod-tb-metrics">
        <span class="mod-date-mini">{fmtDate(s.date.y, s.date.m, s.date.d)}</span>
        <div
          class="mod-metric"
          title={t('ui.top.popTitle')}
          onClick={() => modernCtl.setDrawer('stats')}
        >
          <span>👥</span>
          <span class="mod-metric-val">{fmtNum(s.pop)}</span>
          {modernCtl.popDelta !== 0 && (
            <span class={'mod-metric-sub ' + (modernCtl.popDelta > 0 ? 'mod-pos' : 'mod-neg')}>
              {modernCtl.popDelta > 0 ? `+${fmtNum(modernCtl.popDelta)}` : fmtNum(modernCtl.popDelta)}
            </span>
          )}
        </div>

        <div
          class="mod-metric"
          title={t('ui.top.moneyTitle')}
          data-tut="panel:budget"
          onClick={() => modernCtl.setDrawer('budget')}
        >
          <span class="mod-warn">₵</span>
          <span class="mod-metric-val mod-warn">
            {s.options.unlimitedMoney ? '∞' : fmtNum(s.money)}
          </span>
          {!s.options.unlimitedMoney && (
            <span class={'mod-metric-sub ' + (s.netMonthly >= 0 ? 'mod-pos' : 'mod-neg')}>
              {t('ui.perMonth', { v: s.netMonthly >= 0 ? `+${fmtNum(s.netMonthly)}` : fmtNum(s.netMonthly) })}
            </span>
          )}
        </div>

        <div
          class={'mod-metric' + (powerDeficit ? ' alert-critical' : '')}
          title={
            powerDeficit
              ? t('ui.top.powerDeficitTitle', {
                  detail: powerBlackoutDetail(s) ? ' ' + powerBlackoutDetail(s) + '.' : '',
                })
              : t('ui.top.powerTitle', {
                  prod: String(Math.round(s.powerProdMW)),
                  use: String(Math.round(s.powerUseMW)),
                })
          }
          onClick={() => {
            if (!powerDeficit && modernCtl.overlay === 'power' && modernCtl.activeCategory === 'power') {
              modernCtl.setOverlay('none');
              modernCtl.activeCategory = null;
              modernCtl.setTool({ kind: 'inspect' });
            } else {
              modernCtl.focusUtilityCrisis('power');
            }
          }}
        >
          <span>⚡</span>
          <span
            class={
              'mod-metric-val ' + (!powerOk ? 'mod-neg' : powerTight ? 'mod-warn' : 'mod-pos')
            }
          >
            {Math.round(s.powerProdMW)}/{Math.round(s.powerUseMW)}
          </span>
          <span class="mod-metric-sub">MW</span>
        </div>

        <div
          class={'mod-metric' + (hydroDeficit ? ' alert-critical' : '')}
          title={
            hydroDeficit
              ? t('ui.top.waterDeficitTitle', { status: waterStatusText(s) })
              : waterStatusText(s)
          }
          onClick={() => {
            if (!hydroDeficit && modernCtl.overlay === 'water' && modernCtl.activeCategory === 'water') {
              modernCtl.setOverlay('none');
              modernCtl.activeCategory = null;
              modernCtl.setTool({ kind: 'inspect' });
            } else {
              modernCtl.focusUtilityCrisis('water');
            }
          }}
        >
          <span>💧</span>
          <span
            class={
              'mod-metric-val ' +
              (waterPct < 80 ? 'mod-neg' : waterPct < 98 ? 'mod-warn' : 'mod-sky')
            }
          >
            {fmtPct(waterPct)}
          </span>
          <span>🚰</span>
          <span
            class={
              'mod-metric-val ' +
              (sewagePct < 80 ? 'mod-neg' : sewagePct < 98 ? 'mod-warn' : 'mod-sky')
            }
          >
            {fmtPct(sewagePct)}
          </span>
        </div>

        <div
          class="mod-metric"
          title={t('ui.top.happinessTitle')}
          onClick={() => modernCtl.setDrawer('feed')}
        >
          <span>{s.happiness >= 70 ? '😊' : s.happiness >= 45 ? '😐' : '😟'}</span>
          <span
            class={
              'mod-metric-val ' +
              (s.happiness >= 70 ? 'mod-pos' : s.happiness >= 45 ? 'mod-warn' : 'mod-neg')
            }
          >
            {fmtPct(s.happiness)}
          </span>
        </div>
      </div>

      <div class="mod-tb-spacer" />

      <div class="mod-tb-controls">
        <span class="mod-date-pill mod-tb-extra">{fmtDate(s.date.y, s.date.m, s.date.d)}</span>

        <div class="mod-seg" role="group" aria-label={t('ui.top.speed')}>
          <button
            class={s.paused || s.speed === 0 ? 'active' : ''}
            title={t('ui.top.pause')}
            onClick={() => modernCtl.togglePause()}
          >
            ⏸
          </button>
          {([1, 2, 3] as const).map((sp) => (
            <button
              key={sp}
              class={!s.paused && s.speed === sp ? 'active' : ''}
              title={t('ui.top.speedN', { n: String(sp) })}
              data-tut="time:play"
              onClick={() => modernCtl.setSpeed(sp)}
            >
              {sp}×
            </button>
          ))}
        </div>

        {/* Hava & Mevsim Seçici */}
        <div class="mod-time-wrap mod-tb-extra">
          <button
            class={'mod-icon-btn' + (openPop === 'weather' ? ' active' : '')}
            title={[
              `${seasonLabel} · ${wLabel} ${weatherState.locked ? t('ui.weather.locked') : t('ui.weather.auto')}`,
              windTxt,
              weatherState.heatingLoadPct ? t('ui.weather.heatingShort', { pct: fmtPct(weatherState.heatingLoadPct) }) : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            onClick={() => togglePop('weather')}
          >
            {wIcon} <span class="mod-weather-lbl">{seasonLabel}</span>
          </button>
          {openPop === 'weather' && (
            <div class="mod-time-pop mod-weather-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                {t('ui.weather.popTitle', { season: seasonLabel })}
              </div>
              <div class="mod-time-grid">
                <button
                  type="button"
                  class={!weatherState.locked ? 'active' : ''}
                  onClick={() => {
                    modernCtl.setWeatherCondition('auto');
                    setOpenPop('none');
                  }}
                >
                  {t('ui.weather.autoBtn')}
                </button>
                {(['sunny', 'cloudy', 'rain', 'fog', 'snow'] as ModernWeatherCondition[]).map((wc) => (
                  <button
                    key={wc}
                    type="button"
                    class={weatherState.locked && weatherState.condition === wc ? 'active' : ''}
                    onClick={() => {
                      modernCtl.setWeatherCondition(wc);
                      setOpenPop('none');
                    }}
                  >
                    {WEATHER_ICONS[wc]} {weatherText(wc)}
                  </button>
                ))}
              </div>
              {(weatherState.windBonusPct !== 0 || weatherState.heatingLoadPct !== 0) && (
                <div class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                  {weatherState.windBonusPct !== 0 && windTxt}
                  {weatherState.windBonusPct !== 0 && weatherState.heatingLoadPct !== 0 && ' · '}
                  {weatherState.heatingLoadPct !== 0 && heatTxt}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Saat Seçici */}
        <div class="mod-time-wrap mod-tb-extra">
          <button
            class={'mod-icon-btn' + (openPop === 'time' ? ' active' : '')}
            title={t('ui.time.pickerTitle')}
            onClick={() => togglePop('time')}
          >
            {dayIcon} {fmtHour(modernCtl.dayHour)}
          </button>
          {openPop === 'time' && (
            <div class="mod-time-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                {t('ui.time.popTitle', { time: fmtHour(modernCtl.dayHour) })}
              </div>
              <input
                type="range"
                min={0}
                max={23.9}
                step={0.25}
                value={modernCtl.dayHour}
                onInput={(e) => {
                  modernCtl.dayTimeMode = 'noon';
                  modernCtl.setDayHour(Number((e.target as HTMLInputElement).value));
                }}
              />
              <div class="mod-time-grid">
                {(
                  [
                    ['cycle', t('ui.time.cycle')],
                    ['morning', t('ui.time.morning')],
                    ['noon', t('ui.time.noon')],
                    ['sunset', t('ui.time.sunset')],
                    ['night', t('ui.time.night')],
                  ] as [ModernDayTimeMode, string][]
                ).map(([m, lbl]) => (
                  <button
                    key={m}
                    class={modernCtl.dayTimeMode === m ? 'active' : ''}
                    onClick={() => modernCtl.setDayTimeMode(m)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          class={'mod-icon-btn mod-tb-extra' + (modernCtl.followedVehicle ? ' active' : '')}
          title={t('ui.top.followTitle')}
          onClick={() => modernCtl.followRandomVehicle()}
        >
          🚗
        </button>

        <button
          class="mod-icon-btn mod-tb-extra"
          title={t('ui.top.photoTitle')}
          onClick={() => modernCtl.toggleHudHidden()}
        >
          📷
        </button>

        <button
          class="mod-icon-btn"
          title={t('ui.top.saveMenu')}
          onClick={() => modernCtl.setSaveDialog(true)}
        >
          💾
        </button>

        {/* Ses Mikseri Popover */}
        <div class="mod-time-wrap">
          <button
            class={'mod-icon-btn' + (openPop === 'audio' ? ' active' : '')}
            title={t('ui.top.settingsTitle')}
            onClick={() => togglePop('audio')}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {openPop === 'audio' && (
            <div class="mod-time-pop mod-audio-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                {t('ui.audio.title')}
              </div>
              <label class="mod-audio-row">
                <span>{t('ui.audio.master')}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(audio.masterVolume * 100)}
                  onInput={(e) =>
                    modernCtl.setMasterVolume(Number((e.target as HTMLInputElement).value) / 100)
                  }
                />
                <strong>{fmtPct(Math.round(audio.masterVolume * 100))}</strong>
              </label>
              <label class="mod-audio-row">
                <span>{t('ui.audio.ambient')}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(audio.ambientVolume * 100)}
                  onInput={(e) =>
                    modernCtl.setAmbientVolume(Number((e.target as HTMLInputElement).value) / 100)
                  }
                />
                <strong>{fmtPct(Math.round(audio.ambientVolume * 100))}</strong>
              </label>
              <label class="mod-audio-row">
                <span>{t('ui.audio.sfx')}</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(audio.sfxVolume * 100)}
                  onInput={(e) =>
                    modernCtl.setSfxVolume(Number((e.target as HTMLInputElement).value) / 100)
                  }
                />
                <strong>{fmtPct(Math.round(audio.sfxVolume * 100))}</strong>
              </label>
              <label class="mod-toggle" style={{ marginTop: '2px' }}>
                <input
                  type="checkbox"
                  checked={muted}
                  onChange={(e) => modernCtl.setMuted((e.target as HTMLInputElement).checked)}
                />
                <span>{t('ui.audio.mute')}</span>
              </label>
              <GraphicsControls />
              <div class="mod-section-label mod-lang-label">{t('ui.settings.language')}</div>
              <LangToggle />
              <ShortcutsLink onOpen={() => setOpenPop('none')} />
              <TutorialLink onOpen={() => setOpenPop('none')} />
            </div>
          )}
        </div>

        <button
          type="button"
          class={'mod-icon-btn mod-more-btn' + (more ? ' active' : '')}
          title={t('touch.more')}
          aria-label={t('touch.more')}
          aria-expanded={more}
          onClick={() => {
            modernSound.play('click');
            setOpenPop('none');
            setMore((v) => !v);
          }}
        >
          ⋯
        </button>

        <button
          class="mod-icon-btn mod-menu-btn"
          title={t('ui.top.menuTitle')}
          onClick={() => void modernCtl.exitToMenu()}
        >
          {t('ui.top.menu')}
        </button>
      </div>
    </header>
  );
}

/* --- TOASTLAR & KİLOMETRE TAŞI KUTLAMASI --- */

/** Dönüşümlü elektrik kesintisi kısa özeti: "23 bina karanlıkta, en çok Sanayi (%42)" */
function powerBlackoutShort(s: { powerBlackout?: ModernPowerBlackout }): string {
  const bo = s.powerBlackout;
  if (!bo || bo.buildings <= 0) return '';
  const worst = bo.worstTier >= 0 ? powerTierText(bo.worstTier) : '';
  const worstPct = bo.worstTier >= 0 ? bo.tierCutPct[bo.worstTier] : 0;
  return worst
    ? t('ui.blackout.shortWorst', { n: bo.buildings, tier: worst, pct: fmtPct(worstPct) })
    : t('ui.blackout.short', { n: bo.buildings });
}

/** Kademe kademe dönüşümlü kesinti dökümü (ipucu metni) */
function powerBlackoutDetail(s: { powerBlackout?: ModernPowerBlackout }): string {
  const bo = s.powerBlackout;
  if (!bo || bo.buildings <= 0) return '';
  const parts: string[] = [];
  for (let tier = bo.tierBuildings.length - 1; tier >= 0; tier--) {
    if (bo.tierBuildings[tier] > 0) {
      parts.push(
        t('ui.blackout.tierPart', {
          tier: powerTierText(tier),
          pct: fmtPct(bo.tierCutPct[tier]),
          n: String(bo.tierBuildings[tier]),
        }),
      );
    }
  }
  return t('ui.blackout.detail', { n: bo.buildings, parts: parts.join(', ') });
}

/** Su ve kanalizasyon üretim/talep özeti (üst şerit ipucu). */
function waterStatusText(s: {
  waterProdM3: number;
  waterUseM3: number;
  sewageCapM3: number;
  sewageUseM3: number;
}): string {
  return t('ui.top.waterTitle', {
    wp: fmtNum(s.waterProdM3),
    wu: fmtNum(s.waterUseM3),
    sp: fmtNum(s.sewageCapM3),
    su: fmtNum(s.sewageUseM3),
  });
}

function ModernUtilityCrisisBanner() {
  const s = modernCtl.game?.state;
  if (!s || modernCtl.mapEditorMode || modernCtl.hudHidden) return null;

  const powerDeficit = s.powerUseMW > s.powerProdMW && s.powerUseMW > 0;
  const waterPct =
    s.waterUseM3 <= 0 ? (s.waterProdM3 > 0 ? 100 : 0) : Math.min(100, Math.round((s.waterProdM3 / s.waterUseM3) * 100));
  const sewagePct =
    s.sewageUseM3 <= 0
      ? s.sewageCapM3 > 0
        ? 100
        : 0
      : Math.min(100, Math.round((s.sewageCapM3 / s.sewageUseM3) * 100));
  const waterDeficit = s.waterUseM3 > 0 && (waterPct < 95 || s.waterUseM3 > s.waterProdM3);
  const sewageDeficit = s.sewageUseM3 > 0 && (sewagePct < 95 || s.sewageUseM3 > s.sewageCapM3);
  const hydroDeficit = waterDeficit || sewageDeficit;

  const showPower = powerDeficit && !modernCtl.utilityCrisisDismissedPower;
  const showWater = hydroDeficit && !modernCtl.utilityCrisisDismissedWater;
  if (!showPower && !showWater) return null;

  let text = '';
  const blackoutShort = powerBlackoutShort(s);
  const blackoutCount = s.powerBlackout?.buildings ?? 0;
  const prod = String(Math.round(s.powerProdMW));
  const use = String(Math.round(s.powerUseMW));
  if (showPower && showWater) {
    text = t('ui.crisis.both', {
      prod,
      use,
      blackout: blackoutCount > 0 ? t('ui.crisis.bothBlackout', { n: blackoutCount }) : '',
      water: waterDeficit ? t('ui.crisis.bothWater', { pct: fmtPct(waterPct) }) : '',
      sep: waterDeficit && sewageDeficit ? ' · ' : '',
      sewage: sewageDeficit ? t('ui.crisis.bothSewage', { pct: fmtPct(sewagePct) }) : '',
    });
  } else if (showPower) {
    text = blackoutShort
      ? t('ui.crisis.powerBlackout', { prod, use, detail: blackoutShort })
      : t('ui.crisis.power', { prod, use });
  } else if (waterDeficit && sewageDeficit) {
    text = t('ui.crisis.waterSewage', { w: fmtPct(waterPct), s: fmtPct(sewagePct) });
  } else if (waterDeficit) {
    text = t('ui.crisis.water', { prod: fmtNum(s.waterProdM3), use: fmtNum(s.waterUseM3) });
  } else {
    text = t('ui.crisis.sewage', { prod: fmtNum(s.sewageCapM3), use: fmtNum(s.sewageUseM3) });
  }

  const primaryKind: 'power' | 'water' = showPower ? 'power' : 'water';
  const dismissKind: 'power' | 'water' | 'all' =
    showPower && showWater ? 'all' : showPower ? 'power' : 'water';

  return (
    <div
      class="mod-crisis-strip"
      role="alert"
      onClick={() => modernCtl.focusUtilityCrisis(primaryKind)}
    >
      <span class="mod-crisis-text" title={showPower ? powerBlackoutDetail(s) || undefined : undefined}>
        {text}
      </span>
      <div class="mod-crisis-actions">
        {showPower && (
          <button
            type="button"
            class="mod-crisis-btn"
            onClick={(e) => {
              e.stopPropagation();
              modernCtl.focusUtilityCrisis('power');
            }}
          >
            {t('ui.crisis.openPower')}
          </button>
        )}
        {showWater && (
          <button
            type="button"
            class="mod-crisis-btn"
            onClick={(e) => {
              e.stopPropagation();
              modernCtl.focusUtilityCrisis('water');
            }}
          >
            {t('ui.crisis.openWater')}
          </button>
        )}
        <button
          type="button"
          class="mod-crisis-close"
          title={t('ui.crisis.hide')}
          onClick={(e) => {
            e.stopPropagation();
            modernCtl.dismissUtilityCrisisBanner(dismissKind);
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}

let growthHintDismissedTick = -1;

/** İmarlı alan var ama hiçbir karoda bina kurulamıyorsa eksikleri madde madde gösterir. */
function ModernGrowthHint() {
  const s = modernCtl.game?.state;
  const g = s?.zoneGrowth;
  if (!s || !g) return null;
  const item = (ok: boolean, label: string, detail: string, kind?: 'power' | 'water') => (
    <span class={'mod-growth-item ' + (ok ? 'ok' : 'missing')}>
      {ok ? '✓' : '✗'} {label}
      {!ok && detail && <small> ({detail})</small>}
      {!ok && kind && (
        <button
          type="button"
          class="mod-crisis-btn"
          onClick={(e) => {
            e.stopPropagation();
            modernCtl.focusUtilityCrisis(kind);
          }}
        >
          {t('ui.growth.build')}
        </button>
      )}
    </span>
  );
  const sewageCount = g.noSewage;
  return (
    <div class="mod-crisis-strip mod-growth-hint" role="status">
      <span class="mod-crisis-text">
        {t('ui.growth.title')}
      </span>
      <div class="mod-crisis-actions mod-growth-items">
        {item(true, t('ui.growth.roadZone'), '')}
        {item(g.noPower === 0, t('ui.growth.power'), t('ui.growth.tiles', { n: g.noPower }), 'power')}
        {item(g.noWater === 0, t('ui.growth.water'), t('ui.growth.tiles', { n: g.noWater }), 'water')}
        {item(sewageCount === 0, t('ui.growth.sewage'), '', 'water')}
        <button
          type="button"
          class="mod-crisis-close"
          title={t('ui.growth.hide')}
          onClick={(e) => {
            e.stopPropagation();
            growthHintDismissedTick = s.tick;
            modernCtl.emit();
          }}
        >
          ×
        </button>
      </div>
    </div>
  );
}

function ModernTopBannerStack() {
  const s = modernCtl.game?.state;
  const hasDisaster = Boolean(s?.activeDisaster) && !modernCtl.mapEditorMode;
  const powerDeficit = Boolean(s) && s!.powerUseMW > s!.powerProdMW && s!.powerUseMW > 0;
  const waterPct =
    !s || s.waterUseM3 <= 0
      ? 100
      : Math.min(100, Math.round((s.waterProdM3 / s.waterUseM3) * 100));
  const sewagePct =
    !s || s.sewageUseM3 <= 0
      ? 100
      : Math.min(100, Math.round((s.sewageCapM3 / s.sewageUseM3) * 100));
  const waterDeficit = Boolean(s) && s!.waterUseM3 > 0 && (waterPct < 95 || s!.waterUseM3 > s!.waterProdM3);
  const sewageDeficit = Boolean(s) && s!.sewageUseM3 > 0 && (sewagePct < 95 || s!.sewageUseM3 > s!.sewageCapM3);
  const hasUtilityCrisis =
    !modernCtl.mapEditorMode &&
    ((powerDeficit && !modernCtl.utilityCrisisDismissedPower) ||
      ((waterDeficit || sewageDeficit) && !modernCtl.utilityCrisisDismissedWater));
  const hasMilestoneBanner = !modernCtl.mapEditorMode && Boolean(modernCtl.milestoneBanner);
  const showTutorial = tutorialVisible();
  const zg = s?.zoneGrowth;
  const showGrowthHint =
    !showTutorial &&
    Boolean(s && zg) &&
    !modernCtl.mapEditorMode &&
    zg!.empty > 0 &&
    zg!.ready === 0 &&
    (growthHintDismissedTick < 0 || s!.tick - growthHintDismissedTick > 30);
  const showStarterGuide =
    !showTutorial &&
    !showGrowthHint &&
    Boolean(s) &&
    !modernCtl.mapEditorMode &&
    !modernCtl.starterGuideDismissed &&
    s!.pop === 0 &&
    !s!.buildings.some((b) => b.zone !== 'none');

  if (
    !hasDisaster &&
    !hasUtilityCrisis &&
    !hasMilestoneBanner &&
    !showTutorial &&
    !showStarterGuide &&
    !showGrowthHint &&
    modernCtl.emergencyNotices.list.length === 0 &&
    (modernCtl.game?.state.waterQuality?.affected ?? 0) === 0 &&
    modernCtl.toasts.length === 0
  ) {
    return null;
  }
  return (
    <div class="mod-top-banner-stack">
      {hasDisaster && <ModernDisasterBanner />}
      {hasUtilityCrisis && <ModernUtilityCrisisBanner />}
      <DirtyWaterStrip />
      <EmergencyAlerts />
      {hasMilestoneBanner && <ModernMilestoneBannerCard />}
      {showTutorial && <TutorialCard />}
      {showGrowthHint && <ModernGrowthHint />}
      {showStarterGuide && (
        <div class="mod-starter-guide">
          <span>
            💡 {t('ui.starter.step1')} &nbsp; {t('ui.starter.step2')} &nbsp; {t('ui.starter.step3')}
          </span>
          <button
            type="button"
            class="mod-starter-close"
            title={t('ui.starter.hide')}
            onClick={() => modernCtl.dismissStarterGuide()}
          >
            ✕
          </button>
        </div>
      )}
      {modernCtl.toasts.map((toast) => (
        <div key={toast.id} class={`mod-toast ${toast.tone}`}>
          {toast.text}
        </div>
      ))}
    </div>
  );
}

function ModernMilestoneBannerCard() {
  const b = modernCtl.milestoneBanner;
  if (!b) return null;
  return (
    <div class="mod-ms-banner">
      <div class="mod-ms-banner-top">
        <span class="mod-ms-banner-kicker">{t('ui.msBanner.kicker', { pop: b.pop })}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.dismissMilestoneBanner()}>
          ✕
        </button>
      </div>
      <div class="mod-ms-banner-title">{catText('ms', b.index)}</div>
      <div class="mod-feed-text">{catText('ms', b.index, 'summary')}</div>
      <div class="mod-ms-banner-rewards">
        <span class="mod-reward-chip">{t('ui.msBanner.grant', { money: fmtMoney(b.grant) })}</span>
        <span class="mod-reward-chip">{t('ui.msBanner.tiles', { n: String(b.tileGrants) })}</span>
      </div>
    </div>
  );
}

/* --- SOL ÇEKMECELER (BÜTÇE / KENT NABZI / KİLOMETRE TAŞLARI / İSTATİSTİK) --- */

function ModernLeftDrawer() {
  const d = modernCtl.drawer;
  if (d === 'none') return null;

  if (d === 'budget') return <BudgetDrawer />;
  if (d === 'feed') return <CitizenFeedDrawer />;
  if (d === 'milestones') return <MilestonesDrawer />;
  if (d === 'stats') return <StatsDrawer />;
  if (d === 'transit') return <TransitDrawer />;
  if (d === 'districts') return <DistrictsDrawer />;
  if (d === 'goals') return <GoalsDrawer />;
  if (d === 'achievements') return <AchievementsDrawer />;
  return null;
}

function FinanceHistoryChart() {
  const hist = modernCtl.game!.state.financeHistory.slice(-24);
  const w = 312;
  const h = 98;
  const padLeft = 46;
  const padRight = 8;
  const padTop = 10;
  const padBottom = 10;

  if (hist.length < 2) {
    return (
      <div class="mod-chart-card">
        <div class="mod-chart-head">
          <span class="mod-section-label" style={{ marginBottom: 0 }}>
            {t('ui.chart.title24')}
          </span>
          <FinanceLegend />
        </div>
        <div class="mod-setup-hint">{t('ui.chart.empty')}</div>
      </div>
    );
  }

  const allVals: number[] = [0];
  for (const pt of hist) {
    allVals.push(pt.income, pt.expense, pt.net);
  }
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals, 100);
  const span = Math.max(1, maxVal - minVal);
  const plotW = w - padLeft - padRight;
  const plotH = h - padTop - padBottom;

  const xFor = (i: number) =>
    hist.length === 1 ? padLeft + plotW / 2 : padLeft + (i / (hist.length - 1)) * plotW;
  const yFor = (v: number) => padTop + plotH - ((v - minVal) / span) * plotH;

  const lineOf = (fn: (pt: (typeof hist)[number]) => number) =>
    hist.map((pt, i) => `${xFor(i).toFixed(1)},${yFor(fn(pt)).toFixed(1)}`).join(' ');

  const topY = yFor(maxVal);
  const zeroY = yFor(0);
  const botY = yFor(minVal);
  const showMinLabel = minVal < -1 && Math.abs(botY - zeroY) >= 12;
  const showMidLabel = !showMinLabel && Math.abs(zeroY - topY) >= 24;
  const midVal = Math.round(maxVal * 0.5);
  const midY = yFor(midVal);

  const last = hist[hist.length - 1];
  const lastX = xFor(hist.length - 1);

  return (
    <div class="mod-chart-card">
      <div class="mod-chart-head">
        <span class="mod-section-label" style={{ marginBottom: 0 }}>
          {t('ui.chart.titleN', { n: String(hist.length) })}
        </span>
        <FinanceLegend />
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: '98px', display: 'block' }}>
        {/* Sol Y-ekseni dikey çizgisi */}
        <line
          x1={padLeft}
          y1={padTop}
          x2={padLeft}
          y2={h - padBottom}
          stroke="#2c3750"
          stroke-width="1"
        />
        {/* Üst maksimum kılavuz çizgisi */}
        <line
          x1={padLeft}
          y1={topY}
          x2={w - padRight}
          y2={topY}
          stroke="#243049"
          stroke-width="0.8"
          stroke-dasharray="2 3"
        />
        {/* Orta kılavuz (negatif değer yoksa) */}
        {showMidLabel && (
          <line
            x1={padLeft}
            y1={midY}
            x2={w - padRight}
            y2={midY}
            stroke="#243049"
            stroke-width="0.8"
            stroke-dasharray="2 3"
          />
        )}
        {/* Yatay sıfır referans çizgisi */}
        <line
          x1={padLeft}
          y1={zeroY}
          x2={w - padRight}
          y2={zeroY}
          stroke="#55698f"
          stroke-width="1.15"
          stroke-dasharray="3 2"
        />
        {/* Alt minimum kılavuz (negatif varsa) */}
        {showMinLabel && (
          <line
            x1={padLeft}
            y1={botY}
            x2={w - padRight}
            y2={botY}
            stroke="#243049"
            stroke-width="0.8"
            stroke-dasharray="2 3"
          />
        )}

        {/* Sol Y-ekseni etiketleri */}
        <text
          x={padLeft - 5}
          y={topY + 3}
          text-anchor="end"
          fill="#8fa4c8"
          font-size="8.5"
          font-family="Inter, system-ui, sans-serif"
        >
          {fmtAxisMoney(maxVal)}
        </text>
        {showMidLabel && (
          <text
            x={padLeft - 5}
            y={midY + 3}
            text-anchor="end"
            fill="#6c7f9f"
            font-size="8"
            font-family="Inter, system-ui, sans-serif"
          >
            {fmtAxisMoney(midVal)}
          </text>
        )}
        <text
          x={padLeft - 5}
          y={zeroY + 3}
          text-anchor="end"
          fill="#c4d3ec"
          font-size="8.5"
          font-weight="700"
          font-family="Inter, system-ui, sans-serif"
        >
          0
        </text>
        {showMinLabel && (
          <text
            x={padLeft - 5}
            y={botY + 3}
            text-anchor="end"
            fill="#e86a7a"
            font-size="8.5"
            font-family="Inter, system-ui, sans-serif"
          >
            {fmtAxisMoney(minVal)}
          </text>
        )}

        <polyline fill="none" stroke="#3ec49a" stroke-width="2" points={lineOf((p) => p.income)} />
        <polyline fill="none" stroke="#e86a4a" stroke-width="2" points={lineOf((p) => p.expense)} />
        <polyline fill="none" stroke="#f0b44c" stroke-width="2.2" points={lineOf((p) => p.net)} />
        <circle cx={lastX} cy={yFor(last.income)} r="2.8" fill="#3ec49a" />
        <circle cx={lastX} cy={yFor(last.expense)} r="2.8" fill="#e86a4a" />
        <circle cx={lastX} cy={yFor(last.net)} r="3.1" fill="#f0b44c" />
      </svg>
      <div class="mod-chart-foot">
        <span>{financePointLabel(last)}</span>
        <span>
          <strong class="mod-pos">+{fmtMoney(last.income)}</strong> ·{' '}
          <strong class="mod-neg">−{fmtMoney(last.expense)}</strong> ·{' '}
          <strong class={last.net >= 0 ? 'mod-warn' : 'mod-neg'}>{fmtSignedMoney(last.net)}</strong>
        </span>
      </div>
    </div>
  );
}

function FinanceLegend() {
  return (
    <div class="mod-chart-legend">
      <span><i style={{ background: '#3ec49a' }} />{t('ui.chart.income')}</span>
      <span><i style={{ background: '#e86a4a' }} />{t('ui.chart.expense')}</span>
      <span><i style={{ background: '#f0b44c' }} />{t('ui.chart.net')}</span>
    </div>
  );
}

function BudgetDrawer() {
  const s = modernCtl.game!.state;
  return (
    <aside class="mod-drawer mod-drawer-wide">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.budget.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-budget-summary">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.budget.monthlyIncome')}</span>
            <span class="mod-kpi-val mod-pos">+{fmtMoney(s.lastMonthlyIncome)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.budget.monthlyExpense')}</span>
            <span class="mod-kpi-val mod-neg">−{fmtMoney(s.lastMonthlyExpense)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.budget.net')}</span>
            <span class={'mod-kpi-val ' + (s.netMonthly >= 0 ? 'mod-pos' : 'mod-neg')}>
              {fmtSignedMoney(s.netMonthly)}
            </span>
          </div>
        </div>

        <FinanceHistoryChart />

        <div>
          <div class="mod-section-label">{t('ui.budget.taxRates', { min: fmtPct(5), max: fmtPct(20) })}</div>
          <div class="mod-slider-group">
            {ZONE_TAX_ROWS.map((key) => {
              const val = s.zoneTaxes[key];
              return (
                <label key={key} class="mod-slider-row">
                  <span>{t(`ui.tax.${key}`)}</span>
                  <input
                    type="range"
                    min={5}
                    max={20}
                    step={1}
                    value={val}
                    onInput={(e) =>
                      modernCtl.setZoneTax(key, Number((e.target as HTMLInputElement).value))
                    }
                  />
                  <strong class={val >= 14 ? 'mod-neg' : val <= 7 ? 'mod-pos' : ''}>{fmtPct(val)}</strong>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <div class="mod-section-label">{t('ui.budget.serviceBudgets', { min: fmtPct(50), max: fmtPct(150) })}</div>
          <div class="mod-slider-group">
            {BUDGET_ROWS.map((key) => {
              const val = s.serviceBudgets[key];
              return (
                <label key={key} class="mod-slider-row">
                  <span>{t(`ui.svcBudget.${key}`)}</span>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={5}
                    value={val}
                    onInput={(e) =>
                      modernCtl.setServiceBudget(key, Number((e.target as HTMLInputElement).value))
                    }
                  />
                  <strong class={val < 85 ? 'mod-warn' : val > 110 ? 'mod-pos' : ''}>{fmtPct(val)}</strong>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <div class="mod-section-label">{t('ui.budget.loans')}</div>
          <div class="mod-loan-list">
            {LOAN_LIST.map((def) => {
              const active = s.loans.find((l) => l.id === def.id && l.active);
              return (
                <div key={def.id} class={'mod-loan-card' + (active ? ' active' : '')}>
                  <div class="mod-loan-top">
                    <div>
                      <div class="mod-loan-name">{catText('loan', def.id)}</div>
                      <div class="mod-loan-sub">
                        {t('ui.loan.terms', {
                          principal: fmtMoney(def.principal),
                          rate: fmtPct(def.annualInterestPct),
                          months: def.termMonths,
                        })}
                      </div>
                    </div>
                    {active ? (
                      <button
                        type="button"
                        class="mod-btn-coral mod-loan-btn"
                        title={t('ui.loan.repayTitle', { money: fmtMoney(active.remainingPrincipal) })}
                        onClick={() => modernCtl.repayLoan(def.id)}
                      >
                        {t('ui.loan.repay')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        class="mod-btn-sage mod-loan-btn"
                        onClick={() => modernCtl.takeLoan(def.id)}
                      >
                        {t('ui.loan.take')}
                      </button>
                    )}
                  </div>
                  <div class="mod-loan-meta">
                    <span>
                      {t('ui.loan.installment')} <strong>{t('ui.perMonth', { v: fmtMoney(def.monthlyPayment) })}</strong>
                    </span>
                    {active ? (
                      <span class="mod-warn">
                        {t('ui.loan.remaining', {
                          money: fmtMoney(active.remainingPrincipal),
                          months: active.monthsRemaining,
                        })}
                      </span>
                    ) : (
                      <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>{t('ui.loan.available')}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </aside>
  );
}

function CitizenFeedDrawer() {
  const feed = modernCtl.game!.state.citizenFeed;
  return (
    <aside class="mod-drawer">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.feed.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-setup-hint">
          {t('ui.feed.hint')}
        </div>
        <div class="mod-feed-list">
          {feed.map((post) => {
            // Konu tespiti saklı Türkçe metin üzerinden yapılır (dilden bağımsız); \u0131 = "ı".
            const lower = post.text.toLocaleLowerCase('tr-TR');
            const isPowerHint =
              post.mood !== 'happy' &&
              (lower.includes('elektrik') || lower.includes('santral') || lower.includes('enerji'));
            const isWaterHint =
              !isPowerHint &&
              post.mood !== 'happy' &&
              (lower.includes('kanalizasyon') ||
                lower.includes('ar\u0131tma') ||
                lower.includes('musluk') ||
                lower.includes('boru') ||
                /\bsu\b|\bsuyu\b|\bsusuz/.test(lower));
            return (
              <button
                key={post.id}
                type="button"
                class={`mod-feed-item ${post.mood}`}
                onClick={() => modernCtl.focusCitizenPost(post)}
              >
                <div class="mod-feed-meta">
                  <div>
                    <span class="mod-feed-author">{post.author}</span>
                    <span class="mod-feed-handle">{post.handle}</span>
                  </div>
                  <span class="mod-feed-date">{fmtDate(post.date.y, post.date.m, post.date.d)}</span>
                </div>
                <div class="mod-feed-text">{postText(post)}</div>
                {isPowerHint && <span class="mod-feed-action-hint power">{t('ui.feed.powerHint')}</span>}
                {isWaterHint && <span class="mod-feed-action-hint water">{t('ui.feed.waterHint')}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function MilestonesDrawer() {
  const s = modernCtl.game!.state;
  const openTiles = s.unlockedTiles.filter(Boolean).length;
  const totalTiles = s.unlockedTiles.length;
  const completedCount = s.options.unlockAll
    ? MODERN_MILESTONES.length
    : Math.max(0, Math.min(MODERN_MILESTONES.length, s.milestoneIdx + 1));
  const tileBuyActive = modernCtl.tool.kind === 'tile_buy';

  return (
    <aside class="mod-drawer">
      <div class="mod-card-head">
        <span class="mod-card-title">
          {t('ui.ms.title', { done: String(completedCount), total: String(MODERN_MILESTONES.length) })}
        </span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <ProgressTabs />
        <div class="mod-tile-box">
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>
              {t('ui.ms.openTiles', {
                open: String(openTiles),
                total: String(totalTiles),
                cols: String(s.grid.tileCols),
                rows: String(s.grid.tileRows),
              })}
            </div>
            <div class="mod-setup-hint">
              {s.options.unlockAll || s.options.unlockAllTiles
                ? t('ui.ms.sandboxTiles')
                : t('ui.ms.tileCredits', { n: String(s.tilePurchaseCredits) })}
            </div>
          </div>
          <button
            class={tileBuyActive ? 'mod-btn-coral' : 'mod-btn-sage'}
            onClick={() => modernCtl.toggleTileBuyMode()}
          >
            {tileBuyActive ? t('ui.ms.tileModeOn') : t('ui.ms.buyTile')}
          </button>
        </div>

        <div class="mod-ms-list">
          {MODERN_MILESTONES.map((ms) => {
            const done = s.options.unlockAll || s.milestoneIdx >= ms.index;
            const isNext = !done && s.milestoneIdx + 1 === ms.index;
            const isFinal = ms.index === MODERN_MILESTONES.length - 1;
            const pct = done ? 100 : Math.min(100, Math.round((s.pop / ms.pop) * 100));
            return (
              <div
                key={ms.index}
                class={'mod-ms-item' + (done ? ' done' : isNext ? ' next' : '')}
              >
                <div class="mod-ms-head">
                  <span>
                    {done ? '✓ ' : `${ms.index + 1}. `}
                    {catText('ms', ms.index)}
                  </span>
                  <span class={done ? 'mod-pos' : 'mod-warn'}>{t('ui.ms.pop', { pop: ms.pop })}</span>
                </div>
                <div class="mod-progress-track">
                  <div class="mod-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <div class="mod-feed-text">{catText('ms', ms.index, 'summary')}</div>
                <div class="mod-setup-hint">
                  {t('ui.ms.grant', { money: fmtMoney(ms.grant) })} ·{' '}
                  {isFinal
                    ? t('ui.ms.allTiles', { n: String(totalTiles) })
                    : t('ui.ms.tiles', { n: String(ms.tileGrants) })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

function StatsDrawer() {
  const s = modernCtl.game!.state;
  const hist = s.history.slice(-24);
  const edu = s.educationStats;
  const traf = s.trafficStats;

  const buildPolyline = (values: number[], w: number, h: number): string => {
    if (values.length === 0) return '';
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 1);
    const span = Math.max(1, max - min);
    return values
      .map((v, i) => {
        const x = values.length === 1 ? w / 2 : (i / (values.length - 1)) * w;
        const y = h - ((v - min) / span) * (h - 8) - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <aside class="mod-drawer mod-drawer-wide">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.stats.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-insp-grid">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.employment')}</span>
            <span class="mod-kpi-val">
              {fmtNum(s.employed)} / {fmtNum(s.jobs)}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.unemployment')}</span>
            <span class={'mod-kpi-val ' + (edu.unemploymentPct >= 15 ? 'mod-neg' : edu.unemploymentPct >= 8 ? 'mod-warn' : 'mod-pos')}>
              {fmtPct(edu.unemploymentPct)} ({fmtNum(s.unemployed)})
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.educationRate')}</span>
            <span class="mod-kpi-val mod-sky">{fmtPct(Math.round(s.educationRate))}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.landValue')}</span>
            <span class="mod-kpi-val mod-pos">{Math.round(s.landValueAvg)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.garbage')}</span>
            <span class={'mod-kpi-val ' + (s.garbageUse > s.garbageCap ? 'mod-neg' : 'mod-pos')}>
              {fmtNum(s.garbageUse)}/{fmtNum(s.garbageCap)}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.stats.buildingsFps')}</span>
            <span class="mod-kpi-val">
              {fmtNum(s.buildings.length)} · {modernCtl.fps}
            </span>
          </div>
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              {t('ui.stats.eduTitle')}
            </span>
            <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
              {t('ui.stats.unemploymentPct', { pct: fmtPct(edu.unemploymentPct) })}
            </span>
          </div>
          <div class="mod-stacked-bar">
            {edu.uneducatedPct > 0 && (
              <span style={{ width: `${edu.uneducatedPct}%`, background: '#64748b' }} title={`${t('ui.stats.edu.none')} ${fmtPct(edu.uneducatedPct)}`} />
            )}
            {edu.primaryPct > 0 && (
              <span style={{ width: `${edu.primaryPct}%`, background: '#3ec49a' }} title={`${t('ui.stats.edu.primary')} ${fmtPct(edu.primaryPct)}`} />
            )}
            {edu.highSchoolPct > 0 && (
              <span style={{ width: `${edu.highSchoolPct}%`, background: '#4e8df5' }} title={`${t('ui.stats.edu.high')} ${fmtPct(edu.highSchoolPct)}`} />
            )}
            {edu.universityPct > 0 && (
              <span style={{ width: `${edu.universityPct}%`, background: '#f0b44c' }} title={`${t('ui.stats.edu.uni')} ${fmtPct(edu.universityPct)}`} />
            )}
          </div>
          <div class="mod-edu-grid">
            <span><i style={{ background: '#64748b' }} />{t('ui.stats.edu.none')} <strong>{fmtPct(edu.uneducatedPct)}</strong></span>
            <span><i style={{ background: '#3ec49a' }} />{t('ui.stats.edu.primary')} <strong>{fmtPct(edu.primaryPct)}</strong></span>
            <span><i style={{ background: '#4e8df5' }} />{t('ui.stats.edu.high')} <strong>{fmtPct(edu.highSchoolPct)}</strong></span>
            <span><i style={{ background: '#f0b44c' }} />{t('ui.stats.edu.uni')} <strong>{fmtPct(edu.universityPct)}</strong></span>
          </div>
          <div class="mod-edu-bonus">
            <div class="mod-edu-bonus-row">
              <span>{t('ui.stats.eduGrads')}</span>
              <strong class="mod-warn">{fmtPct(edu.universityPct)}</strong>
            </div>
            <div class="mod-edu-bonus-row">
              <span>{t('ui.stats.eduOffice')}</span>
              <strong class={edu.universityPct > 0 ? 'mod-pos' : ''}>
                +{fmtPct(Math.round(Math.min(20, (edu.universityPct / 40) * 20)))}
              </strong>
            </div>
            <div class="mod-edu-bonus-sub">
              {t('ui.stats.eduBonusNote', { grad: fmtPct(40), bonus: fmtPct(20) })}
            </div>
          </div>
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              {t('ui.stats.trafficTitle')}
            </span>
            <strong class={traf.flowPct >= 80 ? 'mod-pos' : traf.flowPct >= 55 ? 'mod-warn' : 'mod-neg'}>
              {t('ui.stats.flow', { pct: fmtPct(traf.flowPct) })}
            </strong>
          </div>
          <div class="mod-progress-track">
            <div
              class="mod-progress-fill"
              style={{
                width: `${Math.max(4, Math.min(100, traf.flowPct))}%`,
                background:
                  traf.flowPct >= 80 ? '#3ec49a' : traf.flowPct >= 55 ? '#f0b44c' : '#e85468',
              }}
            />
          </div>
          <div class="mod-traffic-grid">
            <div class="mod-traffic-pill"><span>{t('ui.stats.cars')}</span><strong>{fmtNum(traf.activeCars)}</strong></div>
            <div class="mod-traffic-pill"><span>{t('ui.stats.trucks')}</span><strong>{fmtNum(traf.activeTrucks)}</strong></div>
            <div class="mod-traffic-pill"><span>{t('ui.stats.transit')}</span><strong>{fmtNum(traf.activeTransit)}</strong></div>
            <div class="mod-traffic-pill"><span>{t('ui.stats.emergency')}</span><strong>{fmtNum(traf.activeEmergency)} · {fmtNum(traf.congestedTiles)}</strong></div>
          </div>
        </div>

        <EmergencyStatsCard />

        <div class="mod-chart-card">
          <div class="mod-section-label" style={{ marginBottom: 0 }}>
            {t('ui.stats.popGrowth', { n: String(hist.length) })}
          </div>
          {hist.length >= 2 ? (
            <svg viewBox="0 0 260 66" style={{ width: '100%', height: '66px' }}>
              <polyline
                fill="none"
                stroke="#3ec49a"
                stroke-width="2.2"
                points={buildPolyline(
                  hist.map((p) => p.pop),
                  260,
                  66,
                )}
              />
            </svg>
          ) : (
            <div class="mod-setup-hint">{t('ui.stats.popEmpty')}</div>
          )}
        </div>

        <div class="mod-chart-card">
          <div class="mod-section-label" style={{ marginBottom: 0 }}>
            {t('ui.stats.netTrend')}
          </div>
          {hist.length >= 2 ? (
            <svg viewBox="0 0 260 66" style={{ width: '100%', height: '66px' }}>
              <polyline
                fill="none"
                stroke="#f0b44c"
                stroke-width="2.2"
                points={buildPolyline(
                  hist.map((p) => p.income - p.expense),
                  260,
                  66,
                )}
              />
            </svg>
          ) : (
            <div class="mod-setup-hint">{t('ui.stats.netEmpty')}</div>
          )}
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              {t('ui.stats.disasterTest')}
            </span>
            <span class="mod-setup-hint" style={{ fontSize: '10px' }}>
              {s.options.disasters ? t('ui.stats.autoOn') : t('ui.stats.autoOff')}
            </span>
          </div>
          <div class="mod-disaster-test-row">
            {(
              [
                ['storm', t('ui.stats.trigger.storm')],
                ['heatwave', t('ui.stats.trigger.heatwave')],
                ['quake', t('ui.stats.trigger.quake')],
              ] as [ModernDisasterKind, string][]
            ).map(([dk, lbl]) => (
              <button
                key={dk}
                type="button"
                class="mod-submode-btn"
                onClick={() => modernCtl.triggerDisaster(dk)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

function TransitDrawer() {
  const s = modernCtl.game!.state;
  const lines = s.transitLines;
  const transfers = s.transitTransfers ?? { totalRiders: 0, hubCells: [] };
  const transferHubs = [...transfers.hubCells].sort((a, b) => b.riders - a.riders);
  const totalRidership = lines.reduce((acc, l) => acc + l.monthlyRidership, 0);
  const totalRevenue = lines.reduce((acc, l) => acc + l.ticketRevenue, 0);
  const totalUpkeep = lines.reduce((acc, l) => acc + l.upkeep, 0);
  const isDrawing = modernCtl.tool.kind === 'transit_line';
  const kindIcons: Record<ModernTransitKind, string> = {
    bus: '🚌',
    tram: '🚊',
    metro: '🚇',
    train: '🚆',
    ferry: '⛴',
  };

  return (
    <aside class="mod-drawer mod-drawer-wide">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.transit.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-budget-summary">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.transit.monthlyRiders')}</span>
            <span class="mod-kpi-val mod-sky">{fmtNum(totalRidership)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.transit.ticketRevenue')}</span>
            <span class="mod-kpi-val mod-pos">+{fmtMoney(totalRevenue)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.transit.lineUpkeep')}</span>
            <span class="mod-kpi-val mod-neg">−{fmtMoney(totalUpkeep)}</span>
          </div>
        </div>

        <div class="mod-transit-transfer-kpis">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.transit.hubs')}</span>
            <span class={'mod-kpi-val ' + (transferHubs.length > 0 ? 'mod-warn' : '')}>
              {transferHubs.length}
            </span>
          </div>
          <div class="mod-kpi-box">
            <div class="mod-kpi-head-row">
              <span class="mod-kpi-label">{t('ui.transit.transferRiders')}</span>
              <span class="mod-kpi-badge">{t('ui.transit.bonus', { pct: fmtPct(35) })}</span>
            </div>
            <span class={'mod-kpi-val ' + (transfers.totalRiders > 0 ? 'mod-pos' : '')}>
              {fmtNum(transfers.totalRiders)}
            </span>
          </div>
        </div>

        {transferHubs.length > 0 && (
          <div class="mod-transfer-hubs">
            <span class="mod-transfer-hubs-lbl">{t('ui.transit.hubFocus')}</span>
            {transferHubs.slice(0, 6).map((hub, idx) => (
              <button
                key={`${hub.x},${hub.y}`}
                type="button"
                class="mod-transfer-chip"
                title={t('ui.transit.hubTitle', {
                  x: String(hub.x),
                  y: String(hub.y),
                  modes: String(hub.modes),
                  riders: hub.riders,
                })}
                onClick={() => modernCtl.focusTransferHub(hub.x, hub.y)}
              >
                {t('ui.transit.hubChip', { i: String(idx + 1), modes: String(hub.modes), riders: hub.riders })}
              </button>
            ))}
          </div>
        )}

        <div>
          <div class="mod-section-label">{t('ui.transit.newLine')}</div>
          <div class="mod-transit-tool-grid">
            {TRANSIT_LINE_KINDS.map((tk) => {
              const active = isDrawing && modernCtl.tool.transitKind === tk.kind;
              return (
                <button
                  key={tk.kind}
                  type="button"
                  class={'mod-submode-btn' + (active ? ' active' : '')}
                  data-tut={`line:${tk.kind}`}
                onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
                >
                  {tk.icon} {transitKindShort(tk.kind)}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          class={'mod-submode-btn' + (modernCtl.overlay === 'transit' ? ' active' : '')}
          onClick={() => modernCtl.setOverlay(modernCtl.overlay === 'transit' ? 'none' : 'transit')}
        >
          {modernCtl.overlay === 'transit' ? t('ui.transit.viewOn') : t('ui.transit.viewOff')}
        </button>

        {isDrawing && (
          <div class="mod-tile-box" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ fontSize: '11.5px', fontWeight: 700 }}>
              {t('ui.transit.stopsAdded', { n: modernCtl.transitStops.length })}
            </div>
            <div class="mod-setup-hint">
              {transitKindRequirement(modernCtl.tool.transitKind ?? 'bus')} {t('ui.transit.closeLoop')}
            </div>
            <div class="mod-insp-actions">
              <button
                type="button"
                class="mod-btn-sage"
                disabled={modernCtl.transitStops.length < 2}
                onClick={() => modernCtl.finishTransitLine()}
              >
                {t('ui.transit.finish')}
              </button>
              <button
                type="button"
                disabled={modernCtl.transitStops.length === 0}
                onClick={() => modernCtl.undoTransitStop()}
              >
                {t('ui.undo')}
              </button>
              <button type="button" onClick={() => modernCtl.cancelTransitLine()}>
                {t('ui.cancel')}
              </button>
            </div>
          </div>
        )}

        <TaxiCard />

        <div>
          <div class="mod-section-label">{t('ui.transit.activeLines', { n: String(lines.length) })}</div>
          {lines.length === 0 ? (
            <div class="mod-setup-hint">{t('ui.transit.noLines')}</div>
          ) : (
            <div class="mod-line-list">
              {lines.map((line) => (
                <div key={line.id} class="mod-line-card">
                  <div class="mod-line-head">
                    <div class="mod-line-title">
                      <span class="mod-color-dot" style={{ background: line.color }} />
                      <span>
                        {kindIcons[line.kind]} {transitLineName(line)}
                      </span>
                    </div>
                    <div class="mod-line-btns">
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title={t('ui.transit.focusLine')}
                        onClick={() => modernCtl.focusTransitLine(line)}
                      >
                        🎯
                      </button>
                      <button
                        type="button"
                        class="mod-mini-btn danger"
                        title={t('ui.transit.deleteLine')}
                        onClick={() => modernCtl.deleteTransitLine(line.id)}
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                  {line.broken && <div class="mod-line-broken">⚠ {transitBrokenText(line)}</div>}
                  <div class="mod-line-stats">
                    <span>
                      {t('ui.transit.lineRoute', {
                        stops: line.stops.length,
                        tiles: Math.round(line.routeLength ?? 0),
                      })}
                    </span>
                    <span class="mod-sky">{t('ui.transit.ridersPerMonth', { n: fmtNum(line.monthlyRidership) })}</span>
                  </div>
                  <div class="mod-line-stats">
                    <span class="mod-line-veh">
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title={t('ui.transit.vehMinus')}
                        disabled={line.vehicleCount <= 1}
                        onClick={() => modernCtl.setTransitLineVehicles(line.id, line.vehicleCount - 1)}
                      >
                        −
                      </button>
                      <span>{t('ui.transit.vehicles', { n: line.vehicleCount })}</span>
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title={t('ui.transit.vehPlus')}
                        disabled={line.vehicleCount >= 16}
                        onClick={() => modernCtl.setTransitLineVehicles(line.id, line.vehicleCount + 1)}
                      >
                        +
                      </button>
                    </span>
                    <span title={t('ui.transit.loadTitle')}>
                      {t('ui.transit.load', {
                        pct: fmtPct(
                          line.capacity && line.capacity > 0
                            ? Math.min(100, Math.round((line.monthlyRidership / line.capacity) * 100))
                            : 0,
                        ),
                      })}
                    </span>
                  </div>
                  <div class="mod-line-stats">
                    <span title={t('ui.transit.catchmentTitle')}>
                      {t('ui.transit.catchment', { n: fmtNum(line.catchment ?? 0) })}
                    </span>
                  </div>
                  <div class="mod-line-stats">
                    <span class="mod-pos">{t('ui.transit.tickets', { money: fmtMoney(line.ticketRevenue) })}</span>
                    <span class="mod-neg">{t('ui.transit.upkeep', { money: fmtMoney(line.upkeep) })}</span>
                    <span class={line.ticketRevenue - line.upkeep >= 0 ? 'mod-pos' : 'mod-neg'}>
                      {t('ui.chart.net')} {line.ticketRevenue - line.upkeep >= 0 ? '+' : '−'}
                      {fmtMoney(Math.abs(line.ticketRevenue - line.upkeep))}
                    </span>
                  </div>
                  {line.ridershipHistory && line.ridershipHistory.length > 1 && (
                    <TransitSparkline values={line.ridershipHistory} color={line.color} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function TransitSparkline({ values, color }: { values: number[]; color: string }) {
  const max = Math.max(1, ...values);
  return (
    <div class="mod-line-spark" title={t('ui.transit.sparkTitle', { n: String(values.length), list: values.map((v) => fmtNum(v)).join(' · ') })}>
      {values.map((v, i) => (
        <span key={i} style={{ height: `${Math.max(6, Math.round((v / max) * 100))}%`, background: color }} />
      ))}
    </div>
  );
}

function DistrictsDrawer() {
  const s = modernCtl.game!.state;
  const districts = s.districts;
  const activeDistrict =
    districts.find((d) => d.id === modernCtl.selectedDistrictId) ?? districts[0] ?? null;
  const [nameInput, setNameInput] = useState<string>(activeDistrict?.name ?? '');

  useEffect(() => {
    setNameInput(activeDistrict?.name ?? '');
  }, [activeDistrict?.id, activeDistrict?.name]);

  const paintingId = modernCtl.tool.kind === 'district' ? modernCtl.tool.districtId : null;

  return (
    <aside class="mod-drawer mod-drawer-wide">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.district.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-district-toolbar">
          <button
            type="button"
            class="mod-btn-sage"
            style={{ flex: 1, fontSize: '11.5px', padding: '6px 8px' }}
            onClick={() => modernCtl.createDistrict()}
          >
            {t('ui.district.new')}
          </button>
          <button
            type="button"
            class={'mod-submode-btn' + (paintingId === 0 ? ' active' : '')}
            title={t('ui.district.eraserTitle')}
            onClick={() => modernCtl.selectDistrictToPaint(0)}
          >
            {t('ui.district.eraser')}
          </button>
          <div class="mod-seg" title={t('ui.brush.size')}>
            {[2, 4, 6].map((sz) => (
              <button
                key={sz}
                type="button"
                class={modernCtl.districtBrushSize === sz ? 'active' : ''}
                onClick={() => modernCtl.setDistrictBrushSize(sz)}
              >
                {sz}×
              </button>
            ))}
          </div>
        </div>

        {districts.length === 0 ? (
          <div class="mod-setup-hint">
            {t('ui.district.emptyPre')} <strong>{t('ui.district.new')}</strong> {t('ui.district.emptyPost')}
          </div>
        ) : (
          <>
            <div class="mod-district-list">
              {districts.map((d) => {
                const selected = activeDistrict?.id === d.id;
                const painting = paintingId === d.id;
                const specName =
                  d.specialization && d.specialization !== 'none'
                    ? catText('spec', d.specialization, 'shortName')
                    : null;
                return (
                  <button
                    key={d.id}
                    type="button"
                    class={'mod-district-row' + (selected ? ' selected' : '')}
                    onClick={() => {
                      modernSound.play('click');
                      modernCtl.selectedDistrictId = d.id;
                      modernCtl.emit();
                    }}
                  >
                    <div class="mod-line-title">
                      <span class="mod-color-dot" style={{ background: d.color }} />
                      <span style={{ fontWeight: 700 }}>{d.name}</span>
                      {specName && (
                        <span class="mod-pill lvl">
                          {SPEC_ICONS[d.specialization]} {specName}
                        </span>
                      )}
                      {painting && <span class="mod-pill ok">{t('ui.district.painting')}</span>}
                    </div>
                    <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                      {t('ui.district.rowStats', {
                        tiles: String(d.tileCount),
                        pop: fmtNum(d.population),
                        pols: String(d.policies.length),
                      })}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeDistrict && (
              <div class="mod-district-editor">
                <div class="mod-section-label">{t('ui.district.edit')}</div>
                <div class="mod-rename-row">
                  <input
                    type="text"
                    value={nameInput}
                    maxLength={32}
                    onInput={(e) => setNameInput((e.target as HTMLInputElement).value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        modernCtl.renameDistrict(activeDistrict.id, nameInput);
                      }
                    }}
                  />
                  <button
                    type="button"
                    class="mod-submode-btn"
                    onClick={() => modernCtl.renameDistrict(activeDistrict.id, nameInput)}
                  >
                    {t('ui.save')}
                  </button>
                </div>

                <div class="mod-insp-actions">
                  <button
                    type="button"
                    class={paintingId === activeDistrict.id ? 'mod-btn-coral' : 'mod-btn-sage'}
                    onClick={() => modernCtl.selectDistrictToPaint(activeDistrict.id)}
                  >
                    {paintingId === activeDistrict.id ? t('ui.district.paintActive') : t('ui.district.paint')}
                  </button>
                  <button type="button" onClick={() => modernCtl.focusDistrict(activeDistrict)}>
                    {t('ui.focus')}
                  </button>
                  <button
                    type="button"
                    class="mod-btn-danger"
                    onClick={() => modernCtl.deleteDistrict(activeDistrict.id)}
                  >
                    {t('ui.delete')}
                  </button>
                </div>

                <div class="mod-section-label" style={{ marginTop: '4px' }}>
                  {t('ui.district.specTitle')}
                </div>
                <div class="mod-spec-grid">
                  <button
                    type="button"
                    class={
                      'mod-spec-btn' +
                      ((activeDistrict.specialization ?? 'none') === 'none' ? ' active' : '')
                    }
                    title={t('ui.district.specNoneTitle')}
                    onClick={() => modernCtl.setDistrictSpecialization(activeDistrict.id, 'none')}
                  >
                    <span>{SPEC_ICONS.none} {t('ui.district.specNone')}</span>
                  </button>
                  {SPECIALIZATION_LIST.map((sp) => {
                    const active = activeDistrict.specialization === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        class={'mod-spec-btn' + (active ? ' active' : '')}
                        title={`${catText('spec', sp.id)}: ${catText('spec', sp.id, 'description')} (${catText('spec', sp.id, 'effectSummary')})`}
                        onClick={() => modernCtl.setDistrictSpecialization(activeDistrict.id, sp.id)}
                      >
                        <span>
                          {SPEC_ICONS[sp.id]} {catText('spec', sp.id, 'shortName')}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {activeDistrict.specialization && activeDistrict.specialization !== 'none' && (
                  <div class="mod-spec-summary">
                    <strong>
                      {catText('spec', activeDistrict.specialization)}:
                    </strong>{' '}
                    {catText('spec', activeDistrict.specialization, 'effectSummary')}
                  </div>
                )}

                <div class="mod-section-label" style={{ marginTop: '4px' }}>
                  {t('ui.district.policies', { n: String(activeDistrict.policies.length), total: String(POLICY_LIST.length) })}
                </div>
                <div class="mod-policy-list">
                  {POLICY_LIST.map((pol) => {
                    const enabled = activeDistrict.policies.includes(pol.id);
                    return (
                      <button
                        key={pol.id}
                        type="button"
                        class={'mod-policy-card' + (enabled ? ' active' : '')}
                        title={catText('policy', pol.id, 'description')}
                        onClick={() => modernCtl.toggleDistrictPolicy(activeDistrict.id, pol.id)}
                      >
                        <div class="mod-policy-top">
                          <span class="mod-policy-name">{catText('policy', pol.id)}</span>
                          <span class={'mod-policy-switch' + (enabled ? ' on' : '')}>
                            {enabled ? t('ui.district.policyOn') : t('ui.district.policyOff')}
                          </span>
                        </div>
                        <div class="mod-policy-meta">
                          <span class="mod-pos">{catText('policy', pol.id, 'effectSummary')}</span>
                          <span class="mod-warn">{t('ui.district.policyCost', { v: String(pol.monthlyCostPerBuilding) })}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/* --- SAĞ BİNA DENETİM KARTI (Inspector) --- */

function getBuildingRecommendation(b: ModernBuilding, def: ModernBuildingDef | undefined): string {
  if (b.alerts.includes('fire')) return t('ui.tip.fire');
  if (b.alerts.includes('crime')) return t('ui.tip.crime');
  if (b.alerts.includes('dirty_water')) return t('ui.tip.dirtyWater');
  if (isSurfacePump(b.defId) && waterLevel(b.waterPol ?? 0) >= 2) return t('ui.tip.dirtyPump');
  if (b.alerts.includes('no_power')) {
    return t('ui.tip.noPower');
  }
  if (b.alerts.includes('no_water')) {
    return t('ui.tip.noWater');
  }
  if (b.alerts.includes('no_sewage')) {
    return t('ui.tip.noSewage');
  }
  if (b.alerts.includes('high_pollution')) {
    return t('ui.tip.pollution');
  }
  if (b.alerts.includes('high_noise')) {
    return t('ui.tip.noise');
  }
  if (b.alerts.includes('high_tax')) {
    return t('ui.tip.tax', { lo: fmtPct(9), hi: fmtPct(11) });
  }
  if (b.alerts.includes('garbage')) {
    return t('ui.tip.garbage');
  }
  if (b.zone !== 'none' && b.level < 5) {
    return t('ui.tip.levelUp', { lvl: String(b.level + 1) });
  }
  if (def && def.serviceRadius > 0) {
    return t('ui.tip.service', { r: String(def.serviceRadius) });
  }
  return t('ui.tip.ok');
}

function ModernBuildingInspector() {
  const b = modernCtl.selectedBuilding;
  const g = modernCtl.game;
  if (!b || !g) return null;

  const def = BUILDING_CATALOG[b.defId];
  const grid = g.state.grid;
  const cx = Math.min(grid.w - 1, b.x + Math.floor(b.w / 2));
  const cy = Math.min(grid.h - 1, b.y + Math.floor(b.h / 2));
  const idx = cy * grid.w + cx;
  const landVal = grid.landValue[idx];
  const pol = grid.pollution[idx];
  const noi = grid.noise[idx];

  const zoneLabel = b.zone !== 'none' ? catText('zone', b.zone, 'shortName') : t('ui.insp.public');

  return (
    <aside class="mod-inspector">
      <div class="mod-card-head">
        <span class="mod-card-title">{def ? catText('bld', def.id) : b.defId}</span>
        <button
          class="mod-close-btn"
          onClick={() => {
            modernCtl.selectedBuildingId = null;
            modernCtl.renderer?.setSelectedBuildingId(null);
            modernCtl.emit();
          }}
        >
          ✕
        </button>
      </div>
      <div class="mod-insp-body">
        <div class="mod-insp-badges">
          <span class="mod-pill">{zoneLabel}</span>
          {b.zone !== 'none' && <span class="mod-pill lvl">{t('ui.insp.level', { lvl: String(b.level) })}</span>}
          {b.construction < 1 && (
            <span class="mod-pill lvl">{t('ui.insp.construction', { pct: fmtPct(Math.round(b.construction * 100)) })}</span>
          )}
          <span class={'mod-pill ' + (b.powered ? 'ok' : 'bad')}>⚡ {b.powered ? t('ui.on') : t('ui.off')}</span>
          <span class={'mod-pill ' + (b.watered ? 'ok' : 'bad')}>💧 {b.watered ? t('ui.on') : t('ui.off')}</span>
          <span class={'mod-pill ' + (b.sewaged ? 'ok' : 'bad')}>🚰 {b.sewaged ? t('ui.on') : t('ui.off')}</span>
        </div>

        <div class="mod-insp-grid">
          {b.maxOccupants > 0 && (
            <div class="mod-kpi-box">
              <span class="mod-kpi-label">{t('ui.insp.residents')}</span>
              <span class="mod-kpi-val">
                {b.occupants} / {b.maxOccupants}
              </span>
            </div>
          )}
          {b.maxWorkers > 0 && (
            <div class="mod-kpi-box">
              <span class="mod-kpi-label">{t('ui.insp.workers')}</span>
              <span class="mod-kpi-val">
                {b.workers} / {b.maxWorkers}
              </span>
            </div>
          )}
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.insp.happiness')}</span>
            <span
              class={
                'mod-kpi-val ' +
                (b.happiness >= 70 ? 'mod-pos' : b.happiness >= 45 ? 'mod-warn' : 'mod-neg')
              }
            >
              {fmtPct(b.happiness)}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">{t('ui.insp.landPollution')}</span>
            <span class="mod-kpi-val">
              {landVal} / <span class={pol >= 45 ? 'mod-neg' : ''}>{pol}</span>
            </span>
          </div>
        </div>

        {b.zone !== 'none' && b.level < 5 && (
          <div>
            <div class="mod-feed-meta" style={{ marginBottom: '3px' }}>
              <span class="mod-setup-hint">{t('ui.insp.levelProgress', { lvl: String(b.level + 1) })}</span>
              <span class="mod-setup-hint">{fmtPct(Math.round(b.upgradeProgress))}</span>
            </div>
            <div class="mod-progress-track">
              <div class="mod-progress-fill" style={{ width: `${Math.min(100, b.upgradeProgress)}%` }} />
            </div>
          </div>
        )}

        {b.alerts.length > 0 && (
          <div class="mod-insp-badges">
            {b.alerts.map((al) => (
              <span key={al} class="mod-pill bad">
                {alertText(al)}
              </span>
            ))}
          </div>
        )}

        <WaterQualityRow b={b} />

        {(b.fireDamage ?? 0) > 0 && !b.alerts.includes('fire') && (
          <div class="mod-setup-hint">
            {t('ui.em.damage')}: {fmtPct(b.fireDamage ?? 0)} · {t('ui.em.damageHint')}
          </div>
        )}

        {noi >= 55 && !b.alerts.includes('high_noise') && (
          <div class="mod-setup-hint">{t('ui.insp.noise', { db: String(noi) })}</div>
        )}

        <div class="mod-insp-tip">{getBuildingRecommendation(b, def)}</div>

        <div class="mod-insp-actions">
          <button onClick={() => modernCtl.focusBuilding(b)}>{t('ui.focus')}</button>
          <button class="mod-btn-danger" onClick={() => modernCtl.demolishSelectedBuilding()}>
            {t('ui.insp.demolish')}
          </button>
        </div>
      </div>
    </aside>
  );
}

/* --- YERLEŞİK KAVŞAK DÜZENLEYİCİ (IntersectionCard) --- */

/** Kavşak kontrol modları; ad `ui.inter.<mod>`, açıklama `ui.inter.<mod>.desc`. */
const INTERSECTION_MODES: readonly { mode: ModernIntersectionMode; icon: string }[] = [
  { mode: 'signal', icon: '🚦' },
  { mode: 'priority', icon: '🛑' },
  { mode: 'roundabout', icon: '🔄' },
];

/** Şerit akış modları; ad `ui.lane.<mod>`, açıklama `ui.lane.<mod>.desc`. */
const INTERSECTION_LANE_MODES: readonly ModernIntersectionLaneMode[] = ['balanced', 'thru_priority', 'turn_priority'];

function IntersectionCard() {
  const pt = modernCtl.selectedIntersection;
  const g = modernCtl.game;
  if (!pt || !g || modernCtl.selectedBuilding) return null;

  const key = `${pt.x},${pt.y}`;
  const cfg = g.state.intersections[key] ?? {
    mode: 'signal' as ModernIntersectionMode,
    greenSec: 30,
    laneMode: 'balanced' as ModernIntersectionLaneMode,
  };
  const currentLaneMode: ModernIntersectionLaneMode = cfg.laneMode ?? 'balanced';
  const neighbors = modernCtl.getRoadNeighborCount(pt.x, pt.y);
  const idx = pt.y * g.state.grid.w + pt.x;
  const trafficPct = Math.min(100, Math.round((g.state.grid.traffic[idx] / 255) * 100));

  return (
    <aside class="mod-inspector">
      <div class="mod-card-head">
        <span class="mod-card-title">{t('ui.inter.title')}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.clearSelectedIntersection()}>
          ✕
        </button>
      </div>
      <div class="mod-insp-body">
        <div class="mod-insp-badges">
          <span class="mod-pill">{neighbors >= 4 ? t('ui.inter.fourWay') : t('ui.inter.tJunction')}</span>
          <span class="mod-pill">{t('ui.inter.position', { x: String(pt.x), y: String(pt.y) })}</span>
          <span class={'mod-pill ' + (trafficPct >= 65 ? 'bad' : trafficPct >= 35 ? 'lvl' : 'ok')}>
            {t('ui.inter.traffic', { pct: fmtPct(trafficPct) })}
          </span>
        </div>

        <div class="mod-section-label" style={{ marginBottom: 0 }}>
          {t('ui.inter.controlMode')}
        </div>
        <div class="mod-inter-modes">
          {INTERSECTION_MODES.map((item) => {
            const active = cfg.mode === item.mode;
            const showCost = item.mode === 'roundabout' && !active;
            return (
              <button
                key={item.mode}
                type="button"
                class={'mod-inter-btn' + (active ? ' active' : '')}
                onClick={() =>
                  modernCtl.setIntersectionConfig(pt.x, pt.y, {
                    mode: item.mode,
                    greenSec: cfg.greenSec,
                    laneMode: currentLaneMode,
                  })
                }
              >
                <div class="mod-inter-btn-top">
                  <span>
                    {item.icon} {t(`ui.inter.${item.mode}`)}
                  </span>
                  {showCost && <span class="mod-warn">₵250</span>}
                </div>
                <span class="mod-inter-desc">{t(`ui.inter.${item.mode}.desc`)}</span>
              </button>
            );
          })}
        </div>

        <div class="mod-section-label" style={{ marginBottom: 0 }}>
          {t('ui.lane.title')}
        </div>
        <div class="mod-lane-grid">
          {INTERSECTION_LANE_MODES.map((lm) => {
            const active = currentLaneMode === lm;
            return (
              <button
                key={lm}
                type="button"
                class={'mod-submode-btn' + (active ? ' active' : '')}
                title={t(`ui.lane.${lm}.desc`)}
                onClick={() =>
                  modernCtl.setIntersectionConfig(pt.x, pt.y, {
                    mode: cfg.mode,
                    greenSec: cfg.greenSec,
                    laneMode: lm,
                  })
                }
              >
                {t(`ui.lane.${lm}`)}
              </button>
            );
          })}
        </div>

        {cfg.mode === 'signal' && (
          <div class="mod-chart-card">
            <div class="mod-chart-head">
              <span class="mod-section-label" style={{ marginBottom: 0 }}>
                {t('ui.inter.greenTime')}
              </span>
              <strong class="mod-pos">{t('ui.inter.seconds', { n: String(Math.max(15, Math.min(60, cfg.greenSec))) })}</strong>
            </div>
            <input
              type="range"
              min={15}
              max={60}
              step={5}
              value={Math.max(15, Math.min(60, cfg.greenSec))}
              onInput={(e) =>
                modernCtl.setIntersectionConfig(pt.x, pt.y, {
                  mode: 'signal',
                  greenSec: Number((e.target as HTMLInputElement).value),
                  laneMode: currentLaneMode,
                })
              }
            />
            <div class="mod-legend-ends">
              <span>{t('ui.inter.fast')}</span>
              <span>{t('ui.inter.long')}</span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

/* --- CANLI ÖNİZLEME ÇİPİ & BİLGİ KATMANI AÇIKLAMASI --- */

function ModernPreviewReadout() {
  const pv = modernCtl.preview;
  const isTransitDraw = modernCtl.tool.kind === 'transit_line';
  if (!pv && !isTransitDraw) return null;
  const expanded = modernCtl.activeCategory !== null && modernCtl.activeCategory !== 'bulldoze';
  const invalid = Boolean(pv?.invalidReason);

  return (
    <div
      class={
        'mod-preview-chip' +
        (expanded ? ' expanded' : '') +
        (invalid ? ' invalid' : '') +
        (isTransitDraw ? ' interactive' : '')
      }
    >
      {pv?.label && <span>{pv.label}</span>}
      {!pv?.label && isTransitDraw && (
        <span>{t('ui.transit.stopsShort', { n: modernCtl.transitStops.length })}</span>
      )}
      {pv && pv.cost > 0 && <span class="mod-warn">{fmtMoney(pv.cost)}</span>}
      {pv?.invalidReason && <span>⚠ {pv.invalidReason}</span>}
      {isTransitDraw && (
        <div class="mod-transit-bar-actions">
          <button
            type="button"
            class="mod-btn-sage mod-mini-pill-btn"
            disabled={modernCtl.transitStops.length < 2}
            data-tut="line:finish"
            onClick={() => modernCtl.finishTransitLine()}
          >
            {t('ui.transit.finish')}
          </button>
          {modernCtl.transitStops.length > 0 && (
            <>
              <button
                type="button"
                class="mod-mini-pill-btn"
                onClick={() => modernCtl.undoTransitStop()}
              >
                {t('ui.undo')}
              </button>
              <button
                type="button"
                class="mod-mini-pill-btn"
                onClick={() => modernCtl.cancelTransitLine()}
              >
                {t('ui.cancel')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ModernOverlayLegend() {
  if (modernCtl.overlay === 'none') return null;
  const meta = OVERLAY_LIST.find((o) => o.id === modernCtl.overlay);
  if (!meta) return null;
  const hasSubtray = modernCtl.activeCategory !== null && modernCtl.activeCategory !== 'bulldoze';
  if (meta.id === 'transit') {
    const lines = modernCtl.game?.state.transitLines ?? [];
    return (
      <div class={'mod-legend-chip' + (hasSubtray ? ' with-subtray' : '')}>
        <div class="mod-legend-head">
          <span>{t('ui.overlay.layer', { name: overlayLabel(meta.id) })}</span>
          <button
            class="mod-close-btn"
            style={{ width: '20px', height: '20px', fontSize: '11px' }}
            onClick={() => modernCtl.setOverlay('none')}
          >
            ✕
          </button>
        </div>
        {lines.length === 0 ? (
          <div class="mod-legend-ends">
            <span>{t('ui.overlay.noLines')}</span>
          </div>
        ) : (
          <div class="mod-transit-legend">
            {lines.slice(0, 6).map((l) => (
              <div key={l.id} class="mod-transit-legend-row">
                <span class="mod-color-dot" style={{ background: l.broken ? '#e85468' : l.color }} />
                <span>{transitLineName(l)}</span>
                <span class="mod-sky">{fmtNum(l.monthlyRidership)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div class={'mod-legend-chip' + (hasSubtray ? ' with-subtray' : '')}>
      <div class="mod-legend-head">
        <span>{t('ui.overlay.layer', { name: overlayLabel(meta.id) })}</span>
        <button
          class="mod-close-btn"
          style={{ width: '20px', height: '20px', fontSize: '11px' }}
          onClick={() => modernCtl.setOverlay('none')}
        >
          ✕
        </button>
      </div>
      <div class="mod-legend-bar" style={{ background: meta.gradient }} />
      <div class="mod-legend-ends">
        <span>{t(`ui.overlay.${meta.id}.low`)}</span>
        <span>{t(`ui.overlay.${meta.id}.high`)}</span>
      </div>
      {meta.id === 'water_pollution' && <WaterLegendNote />}
    </div>
  );
}

/* --- ALT MERKEZ ARAÇ ÇUBUĞU --- */

const POWER_IDS = [
  'wind_turbine',
  'coal_plant',
  'gas_plant',
  'solar_farm',
  'nuclear_plant',
  'power_pylon',
] as const;
const WATER_IDS = [
  'water_pump',
  'water_tower',
  'sewage_treatment_small',
  'sewage_outfall',
  'sewage_treatment',
] as const;
const SERVICE_IDS = [
  'clinic',
  'hospital',
  'cemetery',
  'crematorium',
  'fire_station',
  'police_station',
  'prison_complex',
  'elementary_school',
  'high_school',
  'university',
  'library',
  'garbage_depot',
  'incinerator',
] as const;
const PARK_IDS = ['city_park', 'botanical_park', 'science_museum', 'monument_tower'] as const;
const TRANSIT_IDS = [
  'bus_depot',
  'tram_depot',
  'metro_entrance',
  'train_station',
  'cargo_station',
  'ferry_terminal',
  'taxi_depot',
  'airport_terminal',
] as const;

type ServiceFilter = 'all' | 'health' | 'safety' | 'education' | 'garbage';

function buildingStatHint(def: ModernBuildingDef): string {
  const upkeep = t('ui.perMonth', { v: `₵${def.upkeep}` });
  if (def.windScaled) return t('ui.hint.wind');
  if (def.powerProdMW > 0 && def.garbageCap > 0) {
    return t('ui.hint.wasteToEnergy', { mw: String(def.powerProdMW), cap: fmtNum(def.garbageCap) });
  }
  if (def.powerProdMW > 0) return `${def.powerProdMW} MW · ${upkeep}`;
  if (def.waterProdM3 > 0) return `${fmtNum(def.waterProdM3)} m³ · ${upkeep}`;
  if (def.sewageCapM3 > 0) return `${fmtNum(def.sewageCapM3)} m³ · ${upkeep}`;
  if (def.garbageCap > 0) return `${t('ui.hint.garbageCap', { cap: fmtNum(def.garbageCap) })} · ${upkeep}`;
  if (def.crimeReductionPct) return `${t('ui.hint.crime', { pct: fmtPct(def.crimeReductionPct) })} · ${upkeep}`;
  if (def.tourismBonus) {
    return t('ui.hint.tourism', { tour: String(def.tourismBonus), value: String(def.landValueBonus) });
  }
  if (def.transitTrafficReduction) {
    return `${t('ui.hint.traffic', { pct: fmtPct(Math.round(def.transitTrafficReduction * 100)) })} · ${upkeep}`;
  }
  if (def.category === 'park' && def.landValueBonus > 0) {
    return `${t('ui.hint.value', { value: String(def.landValueBonus) })} · ${upkeep}`;
  }
  if (def.healthCap) return `${t('ui.hint.healthCap', { cap: fmtNum(def.healthCap) })} · ${upkeep}`;
  if (def.serviceRadius > 0) return `${t('ui.hint.radius', { r: String(def.serviceRadius) })} · ${upkeep}`;
  return t('ui.hint.upkeepOnly', { v: String(def.upkeep) });
}

function ModernSubTray() {
  const [svcFilter, setSvcFilter] = useState<ServiceFilter>('all');
  const cat = modernCtl.activeCategory;
  const g = modernCtl.game!;
  if (!cat || cat === 'bulldoze') return null;

  if (cat === 'roads') {
    const tool = modernCtl.tool;
    const activeSub =
      tool.kind === 'road_upgrade'
        ? 'upgrade'
        : tool.kind === 'road_flip'
          ? 'flip'
          : (tool.roadDrawMode ?? modernCtl.roadDrawMode);
    const activeLevel = modernCtl.roadLevel;
    const isRoadTool = tool.kind === 'road';
    const selShort = catText('road', modernCtl.selectedRoadType, 'shortName');
    const selDef = ROAD_CATALOG[modernCtl.selectedRoadType];
    const levelExtra = (lvl: number): number => roadCellBuildCost(selDef.cost, lvl, TERRAIN_GRASS) - selDef.cost;
    const elevExtra = isRoadTool ? levelExtra(activeLevel) : 0;
    const levelTitle = (lvl: number): string => {
      if (lvl === 0) {
        return t('ui.road.levelGround', {
          road: selShort,
          bridge: String(roadCellBuildCost(selDef.cost, 1, TERRAIN_WATER)),
        });
      }
      if (lvl < 0) {
        return t('ui.road.levelTunnel', {
          extra: String(levelExtra(-1)),
          road: selShort,
          total: String(selDef.cost + levelExtra(-1)),
          mult: String(roadCellUpkeepMult(-1, false)),
        });
      }
      return t('ui.road.levelElevated', {
        lvl: String(lvl),
        extra: String(levelExtra(lvl)),
        road: selShort,
        total: String(selDef.cost + levelExtra(lvl)),
        mult: String(roadCellUpkeepMult(lvl, false)),
      });
    };
    const elevPresets: readonly { level: number; label: string }[] = [
      { level: -1, label: t('ui.road.presetTunnel') },
      { level: 0, label: t('ui.road.presetGround') },
      { level: 1, label: '🌉 +1' },
      { level: 2, label: '+2' },
    ];
    return (
      <div class="mod-subtray">
        <div class="mod-submodes">
          <div class="mod-submode-row">
            <button
              class={'mod-submode-btn' + (activeSub === 'straight' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('straight')}
            >
              {t('ui.road.straight')}
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'curve' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('curve')}
            >
              {t('ui.road.curve')}
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'free' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('free')}
            >
              {t('ui.road.free')}
            </button>
          </div>
          <div class="mod-submode-row">
            <button
              class={'mod-submode-btn' + (activeSub === 'upgrade' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('upgrade')}
            >
              {t('ui.road.upgrade')}
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'flip' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('flip')}
            >
              {t('ui.road.flip')}
            </button>
          </div>
        </div>

        <div class="mod-submodes mod-elev-modes" role="group" aria-label={t('ui.road.elevation')}>
          <span class="mod-elev-label">{t('ui.road.elevationLabel')}</span>
          <div class="mod-submode-row mod-elev-stepper">
            <button
              type="button"
              class="mod-submode-btn mod-elev-btn mod-elev-step"
              title={t('ui.road.levelDown', { info: levelTitle(Math.max(ROAD_LEVEL_MIN, activeLevel - 1)) })}
              disabled={activeLevel <= ROAD_LEVEL_MIN}
              onClick={() => modernCtl.stepRoadLevel(-1)}
            >
              ▼
            </button>
            <span
              class={
                'mod-elev-value' +
                (activeLevel > 0 ? ' up' : activeLevel < 0 ? ' down' : '') +
                (isRoadTool ? ' active' : '')
              }
              title={levelTitle(activeLevel)}
            >
              {activeLevel > 0 ? `+${activeLevel}` : activeLevel < 0 ? '−1' : '0'}
              <small>{roadLevelText(activeLevel).replace(/ [+−]\d$/, '')}</small>
            </span>
            <button
              type="button"
              class="mod-submode-btn mod-elev-btn mod-elev-step"
              title={t('ui.road.levelUp', { info: levelTitle(Math.min(ROAD_LEVEL_MAX, activeLevel + 1)) })}
              disabled={activeLevel >= ROAD_LEVEL_MAX}
              onClick={() => modernCtl.stepRoadLevel(1)}
            >
              ▲
            </button>
          </div>
          <div class="mod-submode-row">
            {elevPresets.map((opt) => (
              <button
                key={opt.level}
                type="button"
                class={'mod-submode-btn mod-elev-btn' + (isRoadTool && activeLevel === opt.level ? ' active' : '')}
                title={levelTitle(opt.level)}
                onClick={() => modernCtl.setRoadLevel(opt.level)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div class="mod-item-strip">
          {ROAD_LIST.map((r) => {
            const locked = !g.isMilestoneUnlocked(r.unlockMilestone);
            const active =
              (tool.kind === 'road' || tool.kind === 'road_upgrade') && modernCtl.selectedRoadType === r.id;
            const lockPop = locked ? MODERN_MILESTONES[r.unlockMilestone]?.pop : 0;
            return (
              <button
                key={r.id}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '') + (locked ? ' locked' : '')}
                title={catText('road', r.id, 'description')}
                data-tut={`item:${r.id}`}
                onClick={() => modernCtl.selectRoadType(r.id)}
              >
                <div class="mod-item-thumb">
                  <img src={modernAssetUrl('ico_road')} alt={catText('road', r.id, 'shortName')} />
                </div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{catText('road', r.id, 'shortName')}</span>
                  <span class="mod-item-meta">{t('ui.perTile', { v: String(r.cost + elevExtra) })}</span>
                  <span class="mod-item-sub">
                    {locked
                      ? t('ui.lockedPop', { pop: fmtNum(lockPop) })
                      : t('ui.road.lanesSpeed', { lanes: String(r.lanes), speed: String(r.speed) })}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (cat === 'zones') {
    const tool = modernCtl.tool;
    const activeMode = tool.zoneDrawMode ?? modernCtl.zoneDrawMode;
    return (
      <div class="mod-subtray">
        <div class="mod-submodes">
          <div class="mod-submode-row">
            <button
              class={'mod-submode-btn' + (activeMode === 'brush' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('brush')}
            >
              {t('ui.zone.brush')}
            </button>
            <button
              class={'mod-submode-btn' + (activeMode === 'rect' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('rect')}
            >
              {t('ui.zone.rect')}
            </button>
            <button
              class={'mod-submode-btn' + (activeMode === 'fill' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('fill')}
            >
              {t('ui.zone.fill')}
            </button>
          </div>
        </div>

        <div class="mod-item-strip">
          {ZONE_LIST.map((z) => {
            const locked = !g.isMilestoneUnlocked(z.unlockMilestone);
            const active = tool.kind === 'zone' && tool.zoneType === z.id;
            const lockPop = locked ? MODERN_MILESTONES[z.unlockMilestone]?.pop : 0;
            return (
              <button
                key={z.id}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '') + (locked ? ' locked' : '')}
                title={catText('zone', z.id, 'description')}
                data-tut={`item:${z.id}`}
                onClick={() => modernCtl.selectZoneType(z.id)}
              >
                <div class="mod-item-thumb">
                  <span class="mod-zone-swatch" style={{ background: z.color }} />
                </div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{catText('zone', z.id, 'shortName')}</span>
                  <span class="mod-item-meta">{t('ui.zone.free')}</span>
                  <span class="mod-item-sub">
                    {locked ? t('ui.lockedPop', { pop: fmtNum(lockPop) }) : t('ui.zone.depth')}
                  </span>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            class={'mod-item-card' + (tool.kind === 'zone' && tool.zoneType === 'none' ? ' active' : '')}
            title={t('ui.zone.clearTitle')}
            onClick={() => modernCtl.selectZoneType('none')}
          >
            <div class="mod-item-thumb">🧹</div>
            <div class="mod-item-info">
              <span class="mod-item-name">{t('ui.zone.clear')}</span>
              <span class="mod-item-meta">{t('ui.zone.eraser')}</span>
              <span class="mod-item-sub">{t('ui.zone.remove')}</span>
            </div>
          </button>
        </div>
      </div>
    );
  }

  const renderBuildingCards = (
    ids: readonly string[],
    opts?: { prependPipe?: boolean; leftModes?: ComponentChildren },
  ) => (
    <div class="mod-subtray">
      {opts?.leftModes}
      <div class="mod-item-strip">
        {opts?.prependPipe && (
          <button
            type="button"
            class={'mod-item-card' + (modernCtl.tool.kind === 'pipe' ? ' active' : '')}
            title={t('ui.pipe.title')}
            data-tut="item:pipe"
            onClick={() => modernCtl.setTool({ kind: 'pipe' })}
          >
            <div class="mod-item-thumb">
              <img src={modernAssetUrl('ico_water')} alt={t('ui.pipe.alt')} />
            </div>
            <div class="mod-item-info">
              <span class="mod-item-name">{t('ui.pipe.name')}</span>
              <span class="mod-item-meta">{t('ui.perTile', { v: String(PIPE_COST_PER_CELL) })}</span>
              <span class="mod-item-sub">{t('ui.pipe.sub')}</span>
            </div>
          </button>
        )}

        {ids.map((id) => {
          const def = BUILDING_CATALOG[id];
          if (!def) return null;
          const isPylon = id === 'power_pylon';
          const locked = !g.isMilestoneUnlocked(def.unlockMilestone);
          const lockPop = locked ? MODERN_MILESTONES[def.unlockMilestone]?.pop : 0;
          const active = isPylon
            ? modernCtl.tool.kind === 'power_line'
            : modernCtl.tool.kind === 'building' && modernCtl.tool.buildingTypeId === id;
          const thumb = BUILDING_THUMB_MAP[id] ?? 'ico_power';

          return (
            <button
              key={id}
              type="button"
              class={'mod-item-card' + (active ? ' active' : '') + (locked ? ' locked' : '')}
              title={
                isPylon
                  ? `${catText('bld', id, 'description')} ${t('ui.pylon.note', { span: String(POWER_MAX_WATER_SPAN) })}`
                  : catText('bld', id, 'description')
              }
              data-tut={`item:${id}`}
              onClick={() => modernCtl.selectBuilding(id)}
            >
              <div class="mod-item-thumb">
                <img src={modernAssetUrl(thumb)} alt={catText('bld', id)} />
              </div>
              <div class="mod-item-info">
                <span class="mod-item-name">{catText('bld', id)}</span>
                <span class="mod-item-meta">
                  {isPylon ? t('ui.pylon.cost', { v: String(POWER_LINE_COST_PER_CELL) }) : fmtMoney(def.cost)}
                </span>
                <span class="mod-item-sub">
                  {locked ? t('ui.lockedPop', { pop: fmtNum(lockPop) }) : buildingStatHint(def)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );

  if (cat === 'power') return renderBuildingCards(POWER_IDS);
  if (cat === 'water') return renderBuildingCards(WATER_IDS, { prependPipe: true });
  if (cat === 'services') {
    const filteredServices = SERVICE_IDS.filter((id) => {
      if (svcFilter === 'all') return true;
      const c = BUILDING_CATALOG[id]?.category;
      if (svcFilter === 'health') return c === 'health';
      if (svcFilter === 'safety') return c === 'fire' || c === 'police';
      if (svcFilter === 'education') return c === 'education';
      if (svcFilter === 'garbage') return c === 'garbage';
      return true;
    });
    return renderBuildingCards(filteredServices, {
      leftModes: (
        <div class="mod-submodes">
          <div class="mod-submode-row">
            {(
              [
                ['all', t('ui.svc.all')],
                ['health', t('ui.svc.health')],
                ['safety', t('ui.svc.safety')],
              ] as [ServiceFilter, string][]
            ).map(([fk, fl]) => (
              <button
                key={fk}
                type="button"
                class={'mod-submode-btn' + (svcFilter === fk ? ' active' : '')}
                onClick={() => setSvcFilter(fk)}
              >
                {fl}
              </button>
            ))}
          </div>
          <div class="mod-submode-row">
            {(
              [
                ['education', t('ui.svc.education')],
                ['garbage', t('ui.svc.garbage')],
              ] as [ServiceFilter, string][]
            ).map(([fk, fl]) => (
              <button
                key={fk}
                type="button"
                class={'mod-submode-btn' + (svcFilter === fk ? ' active' : '')}
                onClick={() => setSvcFilter(fk)}
              >
                {fl}
              </button>
            ))}
          </div>
        </div>
      ),
    });
  }
  if (cat === 'park') return renderBuildingCards(PARK_IDS);
  if (cat === 'transit') {
    const tool = modernCtl.tool;
    return renderBuildingCards(TRANSIT_IDS, {
      leftModes: (
        <div class="mod-submodes">
          <div class="mod-submode-row">
            {TRANSIT_LINE_KINDS.slice(0, 3).map((tk) => (
              <button
                key={tk.kind}
                type="button"
                class={
                  'mod-submode-btn' +
                  (tool.kind === 'transit_line' && tool.transitKind === tk.kind ? ' active' : '')
                }
                title={t('ui.transit.drawTitle', { kind: transitKindLabel(tk.kind), req: transitKindRequirement(tk.kind) })}
                data-tut={`line:${tk.kind}`}
                onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
              >
                {tk.icon} {transitKindLabel(tk.kind)}
              </button>
            ))}
          </div>
          <div class="mod-submode-row">
            {TRANSIT_LINE_KINDS.slice(3).map((tk) => (
              <button
                key={tk.kind}
                type="button"
                class={
                  'mod-submode-btn' +
                  (tool.kind === 'transit_line' && tool.transitKind === tk.kind ? ' active' : '')
                }
                title={t('ui.transit.drawTitle', { kind: transitKindLabel(tk.kind), req: transitKindRequirement(tk.kind) })}
                data-tut={`line:${tk.kind}`}
                onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
              >
                {tk.icon} {transitKindLabel(tk.kind)}
              </button>
            ))}
            <button
              type="button"
              class={'mod-submode-btn' + (modernCtl.overlay === 'transit' ? ' active' : '')}
              title={t('ui.transit.overlayTitle')}
              onClick={() => modernCtl.setOverlay(modernCtl.overlay === 'transit' ? 'none' : 'transit')}
            >
              🗺
            </button>
            <button
              type="button"
              class={'mod-submode-btn' + (modernCtl.drawer === 'transit' ? ' active' : '')}
              title={t('ui.transit.manageTitle')}
              onClick={() => modernCtl.setDrawer('transit')}
            >
              📋 ({g.state.transitLines.length})
            </button>
          </div>
        </div>
      ),
    });
  }
  if (cat === 'terraform') {
    const tool = modernCtl.tool;
    const activeMode =
      tool.kind === 'terraform' ? (tool.terraformMode ?? modernCtl.selectedTerraformMode) : modernCtl.selectedTerraformMode;
    return (
      <div class="mod-subtray">
        <div class="mod-submodes">
          <div class="mod-section-label" style={{ marginBottom: '2px', fontSize: '9.5px' }}>
            {t('ui.brush.size')}
          </div>
          <div class="mod-submode-row">
            {TERRAFORM_BRUSH_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                class={'mod-submode-btn' + (modernCtl.terraformBrushSize === sz ? ' active' : '')}
                onClick={() => modernCtl.setTerraformBrushSize(sz)}
              >
                {sz}×
              </button>
            ))}
          </div>
          <div class="mod-section-label" style={{ margin: '4px 0 2px', fontSize: '9.5px' }}>
            {t('ui.brush.strength')}
          </div>
          <div class="mod-submode-row">
            {BRUSH_STRENGTHS.map((st) => (
              <button
                key={st}
                type="button"
                class={'mod-submode-btn' + (modernCtl.terraformStrength === st ? ' active' : '')}
                onClick={() => modernCtl.setTerraformStrength(st)}
              >
                {t(`ui.brush.strength.${st}`)}
              </button>
            ))}
          </div>
          {modernCtl.terraformStrokeCost > 0 && (
            <div class="mod-section-label" style={{ marginTop: '4px', fontSize: '9.5px' }}>
              {t('ui.tf.lastStroke', { cost: fmtMoney(modernCtl.terraformStrokeCost) })}
            </div>
          )}
        </div>

        <div class="mod-item-strip">
          {TERRAFORM_TOOLS.map((tf) => {
            const active = tool.kind === 'terraform' && activeMode === tf.mode;
            const isHeightTool = tf.mode !== 'trees' && tf.mode !== 'clear_trees';
            const unitCost = TERRAFORM_COST_BY_MODE[tf.mode];
            return (
              <button
                key={tf.mode}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '')}
                title={tfDesc(tf.mode)}
                onClick={() => modernCtl.selectTerraformMode(tf.mode)}
              >
                <div class="mod-item-thumb mod-tf-thumb">{tf.icon}</div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{tfLabel(tf.mode)}</span>
                  <span class="mod-item-meta">
                    {isHeightTool
                      ? t('ui.tf.perUnit', { v: String(TERRAFORM_COST_PER_UNIT) })
                      : t('ui.perTile', { v: String(unitCost) })}
                  </span>
                  <span class="mod-item-sub">{tfDesc(tf.mode)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }
  return null;
}

/** Alt çubuk kategori sekmeleri; ad `ui.cat.<id>`. */
const CATEGORY_TABS: readonly {
  id: ModernToolbarCategory;
  icon: string;
  emoji?: string;
}[] = [
  { id: 'roads', icon: 'ico_road' },
  { id: 'zones', icon: 'ico_zone' },
  { id: 'power', icon: 'ico_power' },
  { id: 'water', icon: 'ico_water' },
  { id: 'services', icon: 'ico_health' },
  { id: 'park', icon: 'park_plaza' },
  { id: 'transit', icon: 'ico_transit' },
  { id: 'terraform', icon: 'park_plaza', emoji: '⛰' },
  { id: 'bulldoze', icon: 'ico_bulldoze' },
];

function ModernBottomDock() {
  const s = modernCtl.game!.state;
  const activeOverlayMeta = OVERLAY_LIST.find((o) => o.id === modernCtl.overlay);

  const demandCols = [
    { key: 'res', val: s.demand.res, color: '#3ec49a' },
    { key: 'com', val: s.demand.com, color: '#4e8df5' },
    { key: 'ind', val: s.demand.ind, color: '#f0b44c' },
    { key: 'off', val: s.demand.office, color: '#6dc4e8' },
  ];

  return (
    <div class="mod-dock-wrap">
      <TouchActionBar />
      <ModernSubTray />

      <div class="mod-dock">
        {/* Sol Blok: 4 Talep Çubuğu + Hızlı Araçlar */}
        <div class="mod-dock-left">
          <div class="mod-demand-bars" title={t('ui.demand.title')}>
            {demandCols.map((c) => (
              <div key={c.key} class="mod-dem-col" title={t(`ui.demand.${c.key}`, { pct: fmtPct(c.val) })}>
                <div class="mod-dem-track">
                  <div
                    class="mod-dem-fill"
                    style={{ height: `${Math.max(4, c.val)}%`, background: c.color }}
                  />
                </div>
                <span class="mod-dem-lbl">{t(`ui.demand.${c.key}.short`)}</span>
              </div>
            ))}
          </div>

          <div class="mod-quick-btns">
            <button
              class={'mod-qbtn' + (modernCtl.tool.kind === 'inspect' ? ' active' : '')}
              title={t('ui.dock.inspect')}
              onClick={() => {
                modernSound.play('click');
                modernCtl.activeCategory = null;
                modernCtl.setTool({ kind: 'inspect' });
              }}
            >
              🔍
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'budget' ? ' active' : '')}
              title={t('ui.dock.budget')}
              data-tut="panel:budget"
              onClick={() => modernCtl.setDrawer('budget')}
            >
              ₵
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'feed' ? ' active' : '')}
              title={t('ui.dock.feed')}
              onClick={() => modernCtl.setDrawer('feed')}
            >
              💬
            </button>
            <button
              class="mod-qbtn"
              disabled={!modernCtl.canUndo()}
              title={withShortcut(t('ui.undoTitle'), 'undo')}
              onClick={() => modernCtl.undoLastAction()}
            >
              ↩
            </button>
            <button
              class="mod-qbtn"
              data-hud="redo"
              disabled={!modernCtl.canRedo()}
              title={withShortcut(t('ui.redoTitle'), 'redo')}
              onClick={() => modernCtl.redoLastAction()}
            >
              ↪
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.tool.kind === 'tile_buy' ? ' active' : '')}
              title={t('ui.dock.buyTile')}
              onClick={() => modernCtl.toggleTileBuyMode()}
            >
              🗺
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'transit' ? ' active' : '')}
              title={t('ui.dock.transit')}
              onClick={() => modernCtl.setDrawer('transit')}
            >
              🚌
            </button>
            <button
              class={
                'mod-qbtn' +
                (modernCtl.drawer === 'districts' || modernCtl.tool.kind === 'district' ? ' active' : '')
              }
              title={t('ui.dock.districts')}
              onClick={() => modernCtl.setDrawer('districts')}
            >
              🏘
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'stats' ? ' active' : '')}
              title={t('ui.dock.stats')}
              onClick={() => modernCtl.setDrawer('stats')}
            >
              📊
            </button>
            <MinimapButton />
          </div>
        </div>

        {/* Orta Blok: Kategori Sekmeleri */}
        <div class="mod-cat-tabs">
          {CATEGORY_TABS.map((cat) => {
            const active =
              cat.id === 'bulldoze'
                ? modernCtl.tool.kind === 'bulldoze'
                : modernCtl.activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                class={
                  'mod-cat-btn' +
                  (cat.id === 'bulldoze' ? ' bulldoze' : '') +
                  (active ? ' active' : '')
                }
                title={withShortcut(cat.id === 'bulldoze' ? t('ui.cat.bulldozeTitle') : t(`ui.cat.${cat.id}`), `cat.${cat.id}`)}
                data-tut={`cat:${cat.id}`}
                onClick={() => modernCtl.selectCategory(cat.id)}
              >
                {cat.emoji ? (
                  <span class="mod-cat-emoji">{cat.emoji}</span>
                ) : (
                  <img src={modernAssetUrl(cat.icon)} alt={t(`ui.cat.${cat.id}`)} />
                )}
                <span>{t(`ui.cat.${cat.id}`)}</span>
              </button>
            );
          })}
        </div>

        {/* Sağ Blok: Bilgi Katmanları Seçici */}
        <div class="mod-dock-right">
          <button
            type="button"
            class={'mod-overlay-btn' + (modernCtl.overlay !== 'none' ? ' active' : '')}
            title={t('ui.overlay.menu')}
            onClick={() => modernCtl.toggleOverlayMenu()}
          >
            <img src={modernAssetUrl('ico_overlay')} alt={t('ui.overlay.menu')} />
            <span>
              {modernCtl.overlay === 'none' || !activeOverlayMeta ? t('ui.overlay.button') : overlayLabel(activeOverlayMeta.id)}
            </span>
          </button>

          {modernCtl.overlayMenuOpen && (
            <div class="mod-overlay-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                {t('ui.overlay.menu')}
              </div>
              <div class="mod-overlay-grid">
                {OVERLAY_LIST.map((ov) => (
                  <button
                    key={ov.id}
                    type="button"
                    class={'mod-ov-item' + (modernCtl.overlay === ov.id ? ' active' : '')}
                    onClick={() => {
                      modernCtl.setOverlay(ov.id);
                      modernCtl.toggleOverlayMenu(false);
                    }}
                  >
                    {overlayLabel(ov.id)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
