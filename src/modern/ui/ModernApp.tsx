// Kentora — Harita Kurulum Ekranı ve Oyun İçi Modern HUD (Preact).

import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ctl } from '../../controller';
import { modernSound } from '../audio/modernSound';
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
  SPECIALIZATION_CATALOG,
  SPECIALIZATION_LIST,
  TERRAFORM_COST_BY_MODE,
  ZONE_CATALOG,
  ZONE_LIST,
  type ModernActiveSpecialization,
  type ModernBuildingDef,
} from '../sim/catalog';
import { deleteCustomMap, loadCustomMaps } from '../sim/modernGame';
import { POWER_TIER_LABELS } from '../sim/networks';
import {
  POWER_MAX_WATER_SPAN,
  ROAD_LEVEL_MAX,
  ROAD_LEVEL_MIN,
  roadCellBuildCost,
  roadCellUpkeepMult,
  roadLevelLabel,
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
import './ModernApp.css';

function useModernCtl(): void {
  const [, setTick] = useState(0);
  useEffect(() => {
    const un = modernCtl.subscribe(() => setTick((v) => v + 1));
    return () => {
      un();
    };
  }, []);
}

const fmtNum = (n: number) => Math.round(n).toLocaleString('tr-TR');
const fmtMoney = (n: number) => `₵${Math.round(n).toLocaleString('tr-TR')}`;
const fmtSignedMoney = (n: number) => `${n >= 0 ? '+' : '−'}₵${Math.abs(Math.round(n)).toLocaleString('tr-TR')}`;

function fmtAxisMoney(n: number): string {
  const abs = Math.abs(n);
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M₵`;
  if (abs >= 10_000) return `${sign}${Math.round(abs / 1_000)}B₵`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}B₵`;
  return `${sign}${Math.round(abs)}₵`;
}

function fmtHour(hour: number): string {
  const h = Math.floor(((hour % 24) + 24) % 24);
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function fmtDate(y: number, m: number, d: number): string {
  return `${String(d).padStart(2, '0')}.${String(m).padStart(2, '0')}.${y}`;
}

const SEASON_LABELS: Record<ModernSeason, string> = {
  spring: 'İlkbahar',
  summer: 'Yaz',
  autumn: 'Sonbahar',
  winter: 'Kış',
};

const WEATHER_META: Record<ModernWeatherCondition, { icon: string; label: string }> = {
  sunny: { icon: '☀', label: 'Güneşli' },
  cloudy: { icon: '⛅', label: 'Bulutlu' },
  rain: { icon: '🌧', label: 'Yağmurlu' },
  fog: { icon: '🌫', label: 'Sisli' },
  snow: { icon: '❄', label: 'Karlı' },
};

const VEHICLE_KIND_ICONS: Record<ModernFollowedVehicle['kind'], string> = {
  car: '🚗',
  bus: '🚌',
  truck: '🚛',
  firetruck: '🚒',
  ambulance: '🚑',
  tram: '🚊',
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

const TERRAFORM_TOOLS: readonly {
  mode: ModernTerraformMode;
  icon: string;
  label: string;
  desc: string;
}[] = [
  { mode: 'raise', icon: '⬆', label: 'Yükselt', desc: 'Basılı tut: tepe yükselt' },
  { mode: 'lower', icon: '⬇', label: 'Alçalt', desc: 'Basılı tut: kaz / deniz seviyesi altı su olur' },
  { mode: 'level', icon: '═', label: 'Düzle', desc: 'İlk tıklanan yüksekliğe eşitle' },
  { mode: 'slope', icon: '◢', label: 'Eğim', desc: 'Sürükle: iki nokta arasında rampa' },
  { mode: 'smooth', icon: '〰', label: 'Yumuşat', desc: 'Basılı tut: sert kenarları yumuşat' },
  { mode: 'trees', icon: '🌲', label: 'Ağaç Dik', desc: 'Orman alanı oluştur' },
  { mode: 'clear_trees', icon: '🪓', label: 'Ağaç Kes', desc: 'Ormanı temizle' },
];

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

const ALERT_LABELS: Record<ModernAlertKind, string> = {
  no_power: '⚡ Elektrik Yok',
  no_water: '💧 Su Yok',
  no_sewage: '🚰 Kanalizasyon Yok',
  no_road: '🛣 Yol Bağlantısı Yok',
  high_pollution: '☣ Yüksek Kirlilik',
  high_noise: '🔊 Yüksek Gürültü',
  no_workers: '👷 İşçi Eksik',
  no_customers: '🛍 Müşteri Az',
  high_tax: '💸 Yüksek Vergi',
  garbage: '🗑 Çöp Birikimi',
  unhappy: '😟 Mutsuz',
};

interface OverlayMeta {
  id: ModernOverlay;
  label: string;
  low: string;
  high: string;
  gradient: string;
}

const OVERLAY_LIST: readonly OverlayMeta[] = [
  { id: 'none', label: 'Kapalı', low: '', high: '', gradient: '' },
  { id: 'power', label: 'Elektrik', low: 'Kesik', high: 'Enerjili', gradient: 'linear-gradient(90deg, #4b2330, #f0b44c, #68f0b8)' },
  { id: 'water', label: 'Su & Boru', low: 'Kuru', high: 'Su + Atık', gradient: 'linear-gradient(90deg, #273147, #4e8df5, #3ec49a)' },
  { id: 'traffic', label: 'Trafik', low: 'Akıcı', high: 'Yoğun', gradient: 'linear-gradient(90deg, #3ec49a, #f0b44c, #e85468)' },
  { id: 'land_value', label: 'Arazi Değeri', low: 'Düşük', high: 'Prestijli', gradient: 'linear-gradient(90deg, #2c3a55, #3ec49a, #f0b44c)' },
  { id: 'pollution', label: 'Kirlilik', low: 'Temiz', high: 'Kirli', gradient: 'linear-gradient(90deg, #24383b, #a87236, #b8324c)' },
  { id: 'noise', label: 'Gürültü', low: 'Sessiz', high: 'Gürültülü', gradient: 'linear-gradient(90deg, #283650, #f0b44c, #e85468)' },
  { id: 'wind', label: 'Rüzgâr', low: '2 MW', high: '16 MW', gradient: 'linear-gradient(90deg, #1d2a42, #4e8df5, #68f0d8)' },
  { id: 'resources', label: 'Kaynaklar', low: 'Tarım / Orman', high: 'Petrol / Maden', gradient: 'linear-gradient(90deg, #4e9e56, #d99b38, #7b66a8)' },
  { id: 'health', label: 'Sağlık', low: 'Kapsama Dışı', high: 'Klinik Etkisi', gradient: 'linear-gradient(90deg, #222c40, #3ec49a)' },
  { id: 'fire', label: 'İtfaiye', low: 'Riskli', high: 'Güvenli', gradient: 'linear-gradient(90deg, #222c40, #e86a4a)' },
  { id: 'police', label: 'Polis', low: 'Düşük', high: 'Asayiş Tam', gradient: 'linear-gradient(90deg, #222c40, #4e8df5)' },
  { id: 'education', label: 'Eğitim', low: 'Okulsuz', high: 'Yüksek Kapsama', gradient: 'linear-gradient(90deg, #222c40, #6dc4e8)' },
  { id: 'transit', label: 'Toplu Taşıma', low: 'Otobüs · Tramvay', high: 'Metro · Tren · Vapur', gradient: 'linear-gradient(90deg, #38bdf8, #3ec49a, #a855f7, #f59e0b, #06b6d4)' },
];

const MAP_CONNECTIONS: Record<ModernMapId, readonly string[]> = {
  marmar_koyu: ['🛣 Kuzey Otoyolu', '🚆 Demiryolu', '🚢 Deniz Körfezi', '💨 Güçlü Rüzgâr'],
  dicleyaka: ['🛣 Doğu-Batı Otoyolu', '🚆 Vadi Hattı', '🌊 Geniş Nehir', '🌾 Bereketli Delta'],
  bozdag: ['🛣 Vadi Otoyolu', '🚆 Dağ Demiryolu', '⛰ Zengin Maden', '🌲 Gür Orman'],
};

const START_MONEY_PRESETS = [
  { amount: 75_000, label: 'Normal', tag: '₵75.000' },
  { amount: 150_000, label: 'Rahat', tag: '₵150.000' },
  { amount: 500_000, label: 'Geniş', tag: '₵500.000' },
] as const;

const ZONE_TAX_ROWS: readonly { key: ModernDetailedTaxZoneKey; label: string }[] = [
  { key: 'res_low', label: 'Düşük Konut' },
  { key: 'res_high', label: 'Yüksek Konut' },
  { key: 'com_low', label: 'Düşük Ticaret' },
  { key: 'com_high', label: 'Yüksek Ticaret' },
  { key: 'ind', label: 'Sanayi' },
  { key: 'office', label: 'Ofis' },
];

const BUDGET_ROWS: readonly { key: ModernServiceBudgetKey; label: string }[] = [
  { key: 'power', label: '⚡ Elektrik' },
  { key: 'water', label: '💧 Su & Arıtma' },
  { key: 'health', label: '🏥 Sağlık' },
  { key: 'fire', label: '🚒 İtfaiye' },
  { key: 'police', label: '🚓 Polis' },
  { key: 'education', label: '🎓 Eğitim' },
  { key: 'garbage', label: '🗑 Çöp & Temizlik' },
  { key: 'parks', label: '🌳 Park & Meydan' },
  { key: 'transit', label: '🚌 Toplu Taşıma' },
];

const TRANSIT_LINE_KINDS: readonly { kind: ModernTransitKind; icon: string; label: string; short: string }[] = [
  { kind: 'bus', icon: '🚌', label: 'Otobüs Hattı', short: 'Otobüs' },
  { kind: 'tram', icon: '🚊', label: 'Tramvay Hattı', short: 'Tramvay' },
  { kind: 'metro', icon: '🚇', label: 'Metro Hattı', short: 'Metro' },
  { kind: 'train', icon: '🚆', label: 'Tren Hattı', short: 'Tren' },
  { kind: 'ferry', icon: '⛴', label: 'Vapur Hattı', short: 'Vapur' },
];

const TRANSIT_KIND_REQUIREMENT: Record<ModernTransitKind, string> = {
  bus: 'Durakları yol karolarına tıklayın; otobüs gerçek yol ağını izler.',
  tram: 'Durakları yollara tıklayın; tramvay rayı kullandığı yollara döşenir (otoyola giremez).',
  metro: 'İstasyon girişlerini yol veya boş arsaya koyun; tünel yeraltından geçer.',
  train: 'Önce Şehir Tren Garı kurun; garlara tıklayın, aralarına demiryolu döşenir.',
  ferry: 'Önce kıyıya Vapur İskelesi kurun; iskelelere tıklayın, vapur su yolunu izler.',
};

export function ModernApp() {
  useModernCtl();

  if (ctl.screen === 'modern_setup') {
    return <ModernSetupScreen />;
  }
  return <ModernInGameHud />;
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
      await modernCtl.loadSavedCity();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="mod-setup-screen">
      <div class="mod-setup-panel">
        <div class="mod-setup-head">
          <div class="mod-setup-title-wrap">
            <div class="mod-setup-logo">🏙</div>
            <div>
              <h2 class="mod-setup-title">Kentora</h2>
              <div class="mod-setup-sub">
                Yol ağı, RCI+Ofis imarı, elektrik/su şebekesi ve canlı günümüz metropolü kurun
              </div>
            </div>
          </div>
          <div class="mod-setup-head-actions">
            <button
              type="button"
              class="mod-btn-editor"
              disabled={busy}
              title="Kendi arazinizi, ormanlarınızı ve otoyollarınızı tasarlayın"
              onClick={onOpenEditor}
            >
              🗺 Harita Düzenleyici
            </button>
            {hasSaved && (
              <button class="mod-btn-sage" disabled={busy} onClick={onContinue}>
                ▶ Kayıtlı Şehre Devam Et
              </button>
            )}
            <button class="mod-btn-ghost" disabled={busy} onClick={() => ctl.exitModernToMenu()}>
              ← Ana Menü
            </button>
          </div>
        </div>

        <div>
          <div class="mod-section-label">1 · Harita Seçimi (3 Özgün Coğrafya)</div>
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
                      {m.difficulty}
                    </span>
                  </div>
                  <div class="mod-map-name-row">
                    <span class="mod-map-name">{m.name}</span>
                    <span class="mod-map-buildable">%{m.buildablePct} İnşa Alanı</span>
                  </div>
                  <p class="mod-map-desc">{m.description}</p>
                  <div class="mod-map-tags">
                    {MAP_CONNECTIONS[m.id].map((t, i) => (
                      <span key={i} class={'mod-tag' + (i === 0 ? ' hi' : '')}>
                        {t}
                      </span>
                    ))}
                  </div>
                  <div class="mod-map-ratings">
                    <div class="mod-rating-row">
                      <span>Rüzgâr</span>
                      <RatingDots value={m.windRating} sage />
                    </div>
                    <div class="mod-rating-row">
                      <span>Su Kaynağı</span>
                      <RatingDots value={m.waterRating} sage />
                    </div>
                    <div class="mod-rating-row">
                      <span>Verimlilik</span>
                      <RatingDots value={m.fertileRating} />
                    </div>
                    <div class="mod-rating-row">
                      <span>Maden/Petrol</span>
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
                Özel Haritalarım ({customMaps.length})
              </div>
              <div class="mod-custom-map-grid">
                {customMaps.map((cm) => {
                  const sel = selectedCustomId === cm.id;
                  const dt = new Date(cm.createdAt);
                  const dateTxt = `${String(dt.getDate()).padStart(2, '0')}.${String(dt.getMonth() + 1).padStart(2, '0')}.${dt.getFullYear()}`;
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
                        <span class="mod-custom-map-name">🗺 {cm.name}</span>
                        <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                          {cm.w}×{cm.h} · {dateTxt}
                        </span>
                      </div>
                      <button
                        type="button"
                        class="mod-mini-btn danger"
                        title="Özel haritayı sil"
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
            <div class="mod-section-label">2 · Şehir Adı</div>
            <input
              type="text"
              value={cityName}
              maxLength={32}
              placeholder="Şehir adını girin..."
              onInput={(e) => {
                setCustomName(true);
                setCityName((e.target as HTMLInputElement).value);
              }}
            />
            <span class="mod-setup-hint">
              {mapW}×{mapH} harita · {tileGridCols}×{tileGridCols} ({totalMapTiles}) genişletilebilir kare
            </span>
          </div>

          <div class="mod-field">
            <div class="mod-section-label">3 · Başlangıç Bütçesi</div>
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
                  <strong>{p.tag}</strong>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div class="mod-field">
            <div class="mod-section-label">4 · Serbest / Sandbox Seçenekleri</div>
            <div class="mod-sandbox-list">
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlimitedMoney}
                  onChange={(e) => setUnlimitedMoney((e.target as HTMLInputElement).checked)}
                />
                <span>Sınırsız Para (Hazine limiti olmadan inşa et)</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlockAllTiles}
                  onChange={(e) => setUnlockAllTiles((e.target as HTMLInputElement).checked)}
                />
                <span>Tüm Harita Kareleri Açık ({totalMapTiles}/{totalMapTiles} kare)</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={unlockAll}
                  onChange={(e) => setUnlockAll((e.target as HTMLInputElement).checked)}
                />
                <span>Tüm Kilometre Taşları Açık (Otoyol, Gökdelen, Arıtma)</span>
              </label>
              <label class="mod-toggle">
                <input
                  type="checkbox"
                  checked={disasters}
                  onChange={(e) => setDisasters((e.target as HTMLInputElement).checked)}
                />
                <span>Doğal Afetler (Fırtına, Sıcak Dalgası, Deprem)</span>
              </label>
            </div>
          </div>
        </div>

        <div class="mod-setup-foot">
          <div class="mod-setup-hint">
            İpucu: Haritada orta/sağ tuş veya WASD ile gezin, tekerlekle yakınlaşın. Kayıtlar bu tarayıcıda saklanır.
          </div>
          <button class="mod-btn-coral mod-launch-btn" disabled={busy} onClick={onLaunch}>
            {busy ? 'Şehir Hazırlanıyor…' : '🏙 Şehri Kur'}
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
  const t = modernCtl.tool;
  const isTerraform = t.kind === 'terraform';
  const isHighway = t.kind === 'road' && t.roadType === 'highway';
  const isBulldoze = t.kind === 'bulldoze';

  return (
    <header class="mod-editor-bar">
      <div class="mod-editor-left">
        <span class="mod-editor-badge">🗺 Harita Düzenleyici</span>
        <input
          type="text"
          class="mod-editor-name"
          value={modernCtl.editorMapName}
          maxLength={40}
          placeholder="Özel harita adı..."
          onInput={(e) => modernCtl.setEditorMapName((e.target as HTMLInputElement).value)}
        />
      </div>

      <div class="mod-editor-tools">
        {TERRAFORM_TOOLS.map((item) => {
          const active = isTerraform && (t.terraformMode ?? modernCtl.selectedTerraformMode) === item.mode;
          return (
            <button
              key={item.mode}
              type="button"
              class={'mod-submode-btn' + (active ? ' active' : '')}
              title={item.desc}
              onClick={() => modernCtl.selectTerraformMode(item.mode)}
            >
              {item.icon} {item.label}
            </button>
          );
        })}

        <button
          type="button"
          class={'mod-submode-btn' + (isHighway ? ' active' : '')}
          title="Harita geneline şehirlerarası otoyol çiz"
          onClick={() => modernCtl.selectEditorHighway()}
        >
          🛣 Otoyol
        </button>

        <button
          type="button"
          class={'mod-submode-btn' + (isBulldoze ? ' active' : '')}
          title="Yol veya öge sil (B)"
          onClick={() => {
            modernSound.play('click');
            modernCtl.setTool({ kind: 'bulldoze' });
          }}
        >
          🚜 Sil
        </button>

        {isTerraform && (
          <div class="mod-seg" title="Fırça Boyutu">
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
          <div class="mod-seg" title="Fırça Gücü">
            {([
              [1, 'Hafif'],
              [2, 'Orta'],
              [3, 'Güçlü'],
            ] as const).map(([st, lbl]) => (
              <button
                key={st}
                type="button"
                class={modernCtl.terraformStrength === st ? 'active' : ''}
                onClick={() => modernCtl.setTerraformStrength(st)}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          class="mod-icon-btn"
          disabled={!modernCtl.canUndo()}
          title="Son İşlemi Geri Al (Ctrl+Z)"
          onClick={() => modernCtl.undoLastAction()}
        >
          ↩
        </button>
      </div>

      <div class="mod-editor-actions">
        <button
          type="button"
          class="mod-btn-sage mod-editor-act-btn"
          title="Özel haritayı kaydet (Ctrl+S)"
          onClick={() => modernCtl.saveEditorMap()}
        >
          💾 Haritayı Kaydet
        </button>
        <button
          type="button"
          class="mod-btn-coral mod-editor-act-btn"
          title="Kaydet ve bu haritada yeni şehir kur"
          onClick={() => modernCtl.playFromEditor()}
        >
          ▶ Bu Haritada Oyna
        </button>
        <button
          type="button"
          class="mod-btn-ghost mod-editor-act-btn"
          onClick={() => modernCtl.exitEditorToSetup()}
        >
          ← Kuruluma Dön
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
        {icon} <strong>AFET: {dis.name}</strong> · {dis.remainingDays} gün kaldı · Toparlanma %{dis.recoveryPct}
      </span>
      <button
        type="button"
        class="mod-mini-pill-btn"
        title="Afet merkezine odaklan"
        onClick={() => modernCtl.focusActiveDisaster()}
      >
        🎯 Odaklan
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
        <span class="mod-pill ok">{Math.round(v.speedKmh)} km/s</span>
      </div>
      <div class="mod-follow-route" title={`Güzergâh: ${v.originLabel} → ${v.destLabel}`}>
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
          🔀 Başka Araç
        </button>
        <button
          type="button"
          class="mod-submode-btn mod-btn-danger"
          onClick={() => modernCtl.stopFollowingVehicle()}
        >
          ✕ Takibi Bırak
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

  const g = modernCtl.game;
  if (!g) return null;

  if (modernCtl.mapEditorMode) {
    return (
      <div class="modern-root">
        <ModernMapEditorBar />
        <ModernTopBannerStack />
        <ModernPreviewReadout />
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
          <span class="mod-photo-title">📷 Fotoğraf</span>
          <span class="mod-photo-time">
            {dayIcon} {fmtHour(modernCtl.dayHour)}
          </span>
          <span class="mod-photo-sep">|</span>
          <div class="mod-photo-group" role="group" aria-label="Saat Dilimi">
            {(
              [
                ['morning', '🌅 Şafak'],
                ['noon', '☀ Öğle'],
                ['sunset', '🌇 Altın'],
                ['night', '🌙 Gece'],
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
          <div class="mod-photo-group" role="group" aria-label="Canlı Hava Önizlemesi">
            {(
              [
                [null, '🔄', 'Doğal Hava'],
                ['sunny', '☀', 'Güneş'],
                ['rain', '🌧', 'Yağmur'],
                ['fog', '🌫', 'Sis'],
                ['snow', '❄', 'Kar'],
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
            title="Yüksek kaliteli PNG ekran görüntüsü indir"
            onClick={() => modernCtl.capturePhotoPng()}
          >
            {modernCtl.photoFlashText ?? '📸 Kaydet (PNG)'}
          </button>
          <button
            type="button"
            class="mod-photo-exit"
            title="Fotoğraf Modundan Çık (F9 / Esc)"
            onClick={() => modernCtl.toggleHudHidden()}
          >
            Çık (F9)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div class="modern-root">
      <ModernTopBar />
      <ModernTopBannerStack />
      <ModernLeftDrawer />
      <ModernBuildingInspector />
      <IntersectionCard />
      <VehicleFollowCard drawerOpen={modernCtl.drawer !== 'none'} />
      <ModernPreviewReadout />
      <ModernOverlayLegend />
      <ModernBottomDock />
    </div>
  );
}

/* --- ÜST BİLGİ ŞERİDİ --- */

function ModernTopBar() {
  const [openPop, setOpenPop] = useState<'none' | 'time' | 'weather' | 'audio'>('none');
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
  const wMeta = WEATHER_META[weatherState.condition] ?? WEATHER_META.sunny;
  const seasonLabel = SEASON_LABELS[weatherState.season] ?? 'Kış';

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
    <header class="mod-topbar">
      <div class="mod-tb-city">
        <span class="mod-city-name" title={s.cityName}>
          {s.cityName}
        </span>
        <button
          class="mod-ms-badge"
          title={nextMs ? `Sonraki: ${nextMs.name} (${fmtNum(nextMs.pop)} nüfus)` : 'Tüm kilometre taşları tamamlandı'}
          onClick={() => modernCtl.setDrawer('milestones')}
        >
          {curMs ? `★ ${curMs.name}` : 'Yeni Kurulum'}
        </button>
      </div>

      <div class="mod-tb-metrics">
        <div
          class="mod-metric"
          title="Nüfus & İstatistikler"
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
          title="Hazine & Bütçe Paneli"
          onClick={() => modernCtl.setDrawer('budget')}
        >
          <span class="mod-warn">₵</span>
          <span class="mod-metric-val mod-warn">
            {s.options.unlimitedMoney ? '∞' : fmtNum(s.money)}
          </span>
          {!s.options.unlimitedMoney && (
            <span class={'mod-metric-sub ' + (s.netMonthly >= 0 ? 'mod-pos' : 'mod-neg')}>
              {s.netMonthly >= 0 ? `+${fmtNum(s.netMonthly)}` : fmtNum(s.netMonthly)}/ay
            </span>
          )}
        </div>

        <div
          class={'mod-metric' + (powerDeficit ? ' alert-critical' : '')}
          title={
            powerDeficit
              ? `Elektrik açığı!${powerBlackoutDetail(s) ? ' ' + powerBlackoutDetail(s) + '.' : ''} Tıkla: Elektrik Katmanı & Santral sekmesi`
              : `Elektrik Üretim / Talep: ${Math.round(s.powerProdMW)} / ${Math.round(s.powerUseMW)} MW`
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
              ? `Su / kanalizasyon açığı! Tıkla: Su Katmanı & Su sekmesi (Su: ${fmtNum(s.waterProdM3)}/${fmtNum(s.waterUseM3)} m³ · Kanalizasyon: ${fmtNum(s.sewageCapM3)}/${fmtNum(s.sewageUseM3)} m³)`
              : `Su: ${fmtNum(s.waterProdM3)}/${fmtNum(s.waterUseM3)} m³ · Kanalizasyon: ${fmtNum(s.sewageCapM3)}/${fmtNum(s.sewageUseM3)} m³`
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
            %{waterPct}
          </span>
          <span>🚰</span>
          <span
            class={
              'mod-metric-val ' +
              (sewagePct < 80 ? 'mod-neg' : sewagePct < 98 ? 'mod-warn' : 'mod-sky')
            }
          >
            %{sewagePct}
          </span>
        </div>

        <div
          class="mod-metric"
          title="Ortalama Vatandaş Mutluluğu"
          onClick={() => modernCtl.setDrawer('feed')}
        >
          <span>{s.happiness >= 70 ? '😊' : s.happiness >= 45 ? '😐' : '😟'}</span>
          <span
            class={
              'mod-metric-val ' +
              (s.happiness >= 70 ? 'mod-pos' : s.happiness >= 45 ? 'mod-warn' : 'mod-neg')
            }
          >
            %{s.happiness}
          </span>
        </div>
      </div>

      <div class="mod-tb-spacer" />

      <div class="mod-tb-controls">
        <span class="mod-date-pill">{fmtDate(s.date.y, s.date.m, s.date.d)}</span>

        <div class="mod-seg" role="group" aria-label="Oyun Hızı">
          <button
            class={s.paused || s.speed === 0 ? 'active' : ''}
            title="Duraklat (Boşluk)"
            onClick={() => modernCtl.togglePause()}
          >
            ⏸
          </button>
          {([1, 2, 3] as const).map((sp) => (
            <button
              key={sp}
              class={!s.paused && s.speed === sp ? 'active' : ''}
              title={`${sp}× Hız (${sp})`}
              onClick={() => modernCtl.setSpeed(sp)}
            >
              {sp}×
            </button>
          ))}
        </div>

        {/* Hava & Mevsim Seçici */}
        <div class="mod-time-wrap">
          <button
            class={'mod-icon-btn' + (openPop === 'weather' ? ' active' : '')}
            title={`${seasonLabel} · ${wMeta.label}${weatherState.locked ? ' (Sabit)' : ' (Otomatik)'}${weatherState.windBonusPct ? ` · Rüzgâr ${weatherState.windBonusPct > 0 ? '+' : ''}%${weatherState.windBonusPct}` : ''}${weatherState.heatingLoadPct ? ` · Isıtma +%${weatherState.heatingLoadPct}` : ''}`}
            onClick={() => togglePop('weather')}
          >
            {wMeta.icon} <span class="mod-weather-lbl">{seasonLabel}</span>
          </button>
          {openPop === 'weather' && (
            <div class="mod-time-pop mod-weather-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                Hava & Mevsim ({seasonLabel})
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
                  🔄 Otomatik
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
                    {WEATHER_META[wc].icon} {WEATHER_META[wc].label}
                  </button>
                ))}
              </div>
              {(weatherState.windBonusPct !== 0 || weatherState.heatingLoadPct !== 0) && (
                <div class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                  {weatherState.windBonusPct !== 0 &&
                    `Rüzgâr ${weatherState.windBonusPct > 0 ? '+' : ''}%${weatherState.windBonusPct}`}
                  {weatherState.windBonusPct !== 0 && weatherState.heatingLoadPct !== 0 && ' · '}
                  {weatherState.heatingLoadPct !== 0 && `Isıtma yükü +%${weatherState.heatingLoadPct}`}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Saat Seçici */}
        <div class="mod-time-wrap">
          <button
            class={'mod-icon-btn' + (openPop === 'time' ? ' active' : '')}
            title="Gündüz / Gece Saat Seçici"
            onClick={() => togglePop('time')}
          >
            {dayIcon} {fmtHour(modernCtl.dayHour)}
          </button>
          {openPop === 'time' && (
            <div class="mod-time-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                Gündüz / Gece Işığı ({fmtHour(modernCtl.dayHour)})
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
                    ['cycle', '🔄 Döngü'],
                    ['morning', '🌅 Sabah'],
                    ['noon', '☀ Öğle'],
                    ['sunset', '🌇 Akşam'],
                    ['night', '🌙 Gece'],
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
          class={'mod-icon-btn' + (modernCtl.followedVehicle ? ' active' : '')}
          title="Araç Takip Kamerası — Canlı bir aracı takip et"
          onClick={() => modernCtl.followRandomVehicle()}
        >
          🚗
        </button>

        <button
          class="mod-icon-btn"
          title="Fotoğraf Modu (F9)"
          onClick={() => modernCtl.toggleHudHidden()}
        >
          📷
        </button>

        <button
          class="mod-icon-btn"
          title="Hızlı Kaydet (Ctrl+S)"
          onClick={() => modernCtl.saveCity(false)}
        >
          💾
        </button>

        {/* Ses Mikseri Popover */}
        <div class="mod-time-wrap">
          <button
            class={'mod-icon-btn' + (openPop === 'audio' ? ' active' : '')}
            title="Çağdaş Kent Ses Peyzajı & Ses Ayarları"
            onClick={() => togglePop('audio')}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          {openPop === 'audio' && (
            <div class="mod-time-pop mod-audio-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                Kent Ses Peyzajı & Mikser
              </div>
              <label class="mod-audio-row">
                <span>Ana Ses</span>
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
                <strong>%{Math.round(audio.masterVolume * 100)}</strong>
              </label>
              <label class="mod-audio-row">
                <span>Ortam Sesi</span>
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
                <strong>%{Math.round(audio.ambientVolume * 100)}</strong>
              </label>
              <label class="mod-audio-row">
                <span>Efektler</span>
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
                <strong>%{Math.round(audio.sfxVolume * 100)}</strong>
              </label>
              <label class="mod-toggle" style={{ marginTop: '2px' }}>
                <input
                  type="checkbox"
                  checked={muted}
                  onChange={(e) => modernCtl.setMuted((e.target as HTMLInputElement).checked)}
                />
                <span>Sessize Al</span>
              </label>
            </div>
          )}
        </div>

        <button
          class="mod-icon-btn"
          title="Kaydet ve Ana Menüye Dön"
          onClick={() => modernCtl.exitToMenu()}
        >
          Menü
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
  const worst = bo.worstTier >= 0 ? POWER_TIER_LABELS[bo.worstTier] : '';
  const worstPct = bo.worstTier >= 0 ? bo.tierCutPct[bo.worstTier] : 0;
  return `${fmtNum(bo.buildings)} bina karanlıkta${worst ? `, en çok ${worst} kesiliyor (%${worstPct})` : ''}`;
}

/** Kademe kademe dönüşümlü kesinti dökümü (ipucu metni) */
function powerBlackoutDetail(s: { powerBlackout?: ModernPowerBlackout }): string {
  const bo = s.powerBlackout;
  if (!bo || bo.buildings <= 0) return '';
  const parts: string[] = [];
  for (let t = bo.tierBuildings.length - 1; t >= 0; t--) {
    if (bo.tierBuildings[t] > 0) {
      parts.push(`${POWER_TIER_LABELS[t]} %${bo.tierCutPct[t]} (${bo.tierBuildings[t]} bina)`);
    }
  }
  return `Dönüşümlü kesinti: ${fmtNum(bo.buildings)} bina karanlıkta — ${parts.join(', ')}; kesinti birkaç günde bir bölge değiştirir`;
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
  if (showPower && showWater) {
    text = `⚡ Elektrik (${Math.round(s.powerProdMW)}/${Math.round(s.powerUseMW)} MW${blackoutCount > 0 ? `, ${fmtNum(blackoutCount)} bina dönüşümlü kesintide` : ''}) · ${waterDeficit ? `💧 Su %${waterPct}` : ''}${waterDeficit && sewageDeficit ? ' · ' : ''}${sewageDeficit ? `🚰 Kanalizasyon %${sewagePct}` : ''} açığı — Altyapı kapasitesini artırın`;
  } else if (showPower) {
    text = blackoutShort
      ? `⚡ Elektrik açığı (${Math.round(s.powerProdMW)}/${Math.round(s.powerUseMW)} MW) · Dönüşümlü kesinti: ${blackoutShort} — Santral ekleyin`
      : `⚡ Elektrik açığı (${Math.round(s.powerProdMW)}/${Math.round(s.powerUseMW)} MW) — Yeni santral veya rüzgâr türbini ekleyin`;
  } else if (waterDeficit && sewageDeficit) {
    text = `💧 Su ve kanalizasyon açığı (Su %${waterPct} · Atık %${sewagePct}) — Pompa, kule veya arıtma ekleyin`;
  } else if (waterDeficit) {
    text = `💧 Su açığı (${fmtNum(s.waterProdM3)}/${fmtNum(s.waterUseM3)} m³) — Yeni su pompası veya su kulesi ekleyin`;
  } else {
    text = `🚰 Kanalizasyon açığı (${fmtNum(s.sewageCapM3)}/${fmtNum(s.sewageUseM3)} m³) — Yeni arıtma tesisi ekleyin`;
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
            Elektrik Katmanını Aç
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
            Su Katmanını Aç
          </button>
        )}
        <button
          type="button"
          class="mod-crisis-close"
          title="Uyarı şeridini geçici olarak gizle"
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
          Kur
        </button>
      )}
    </span>
  );
  const sewageCount = g.noSewage;
  return (
    <div class="mod-crisis-strip mod-growth-hint" role="status">
      <span class="mod-crisis-text">
        🏗️ İmarlı alanda inşaat başlamıyor. Gerekenler:
      </span>
      <div class="mod-crisis-actions mod-growth-items">
        {item(true, 'Yol + imar', '')}
        {item(g.noPower === 0, 'Elektrik', `${fmtNum(g.noPower)} karo`, 'power')}
        {item(g.noWater === 0, 'Su', `${fmtNum(g.noWater)} karo`, 'water')}
        {item(sewageCount === 0, 'Kanalizasyon (gelişim için)', '', 'water')}
        <button
          type="button"
          class="mod-crisis-close"
          title="İpucunu bir süre gizle"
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
  const zg = s?.zoneGrowth;
  const showGrowthHint =
    Boolean(s && zg) &&
    !modernCtl.mapEditorMode &&
    zg!.empty > 0 &&
    zg!.ready === 0 &&
    (growthHintDismissedTick < 0 || s!.tick - growthHintDismissedTick > 30);
  const showStarterGuide =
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
    !showStarterGuide &&
    !showGrowthHint &&
    modernCtl.toasts.length === 0
  ) {
    return null;
  }
  return (
    <div class="mod-top-banner-stack">
      {hasDisaster && <ModernDisasterBanner />}
      {hasUtilityCrisis && <ModernUtilityCrisisBanner />}
      {hasMilestoneBanner && <ModernMilestoneBannerCard />}
      {showGrowthHint && <ModernGrowthHint />}
      {showStarterGuide && (
        <div class="mod-starter-guide">
          <span>
            💡 1) Yol çiz &nbsp; 2) Konut/Ticaret/Sanayi imarla &nbsp; 3) Rüzgâr Türbini + Su Kulesi + Küçük Biyolojik Arıtma kurup boru çek!
          </span>
          <button
            type="button"
            class="mod-starter-close"
            title="Başlangıç ipucunu gizle"
            onClick={() => modernCtl.dismissStarterGuide()}
          >
            ✕
          </button>
        </div>
      )}
      {modernCtl.toasts.map((t) => (
        <div key={t.id} class={`mod-toast ${t.tone}`}>
          {t.text}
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
        <span class="mod-ms-banner-kicker">🏆 Yeni Kilometre Taşı · {fmtNum(b.pop)} Nüfus</span>
        <button class="mod-close-btn" onClick={() => modernCtl.dismissMilestoneBanner()}>
          ✕
        </button>
      </div>
      <div class="mod-ms-banner-title">{b.name}</div>
      <div class="mod-feed-text">{b.summary}</div>
      <div class="mod-ms-banner-rewards">
        <span class="mod-reward-chip">+{fmtMoney(b.grant)} Hibe</span>
        <span class="mod-reward-chip">+{b.tileGrants} Harita Karesi Hakkı</span>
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
            24 Aylık Gelir / Gider / Net Grafik
          </span>
          <div class="mod-chart-legend">
            <span><i style={{ background: '#3ec49a' }} />Gelir</span>
            <span><i style={{ background: '#e86a4a' }} />Gider</span>
            <span><i style={{ background: '#f0b44c' }} />Net</span>
          </div>
        </div>
        <div class="mod-setup-hint">
          En az 2 ay geçince 24 aylık gelir/gider/net eğrisi burada görünür.
        </div>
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
          Son {hist.length} Ay · Bütçe Eğrisi
        </span>
        <div class="mod-chart-legend">
          <span><i style={{ background: '#3ec49a' }} />Gelir</span>
          <span><i style={{ background: '#e86a4a' }} />Gider</span>
          <span><i style={{ background: '#f0b44c' }} />Net</span>
        </div>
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
        <span>{last.label}</span>
        <span>
          <strong class="mod-pos">+{fmtMoney(last.income)}</strong> ·{' '}
          <strong class="mod-neg">−{fmtMoney(last.expense)}</strong> ·{' '}
          <strong class={last.net >= 0 ? 'mod-warn' : 'mod-neg'}>{fmtSignedMoney(last.net)}</strong>
        </span>
      </div>
    </div>
  );
}

function BudgetDrawer() {
  const s = modernCtl.game!.state;
  return (
    <aside class="mod-drawer mod-drawer-wide">
      <div class="mod-card-head">
        <span class="mod-card-title">₵ Belediye Bütçesi, Vergiler & Krediler</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-budget-summary">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Aylık Gelir</span>
            <span class="mod-kpi-val mod-pos">+{fmtMoney(s.lastMonthlyIncome)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Aylık Gider</span>
            <span class="mod-kpi-val mod-neg">−{fmtMoney(s.lastMonthlyExpense)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Net Bilanço</span>
            <span class={'mod-kpi-val ' + (s.netMonthly >= 0 ? 'mod-pos' : 'mod-neg')}>
              {fmtSignedMoney(s.netMonthly)}
            </span>
          </div>
        </div>

        <FinanceHistoryChart />

        <div>
          <div class="mod-section-label">6 Bölgeli Vergi Oranları (%5 – %20)</div>
          <div class="mod-slider-group">
            {ZONE_TAX_ROWS.map((row) => {
              const val = s.zoneTaxes[row.key];
              return (
                <label key={row.key} class="mod-slider-row">
                  <span>{row.label}</span>
                  <input
                    type="range"
                    min={5}
                    max={20}
                    step={1}
                    value={val}
                    onInput={(e) =>
                      modernCtl.setZoneTax(row.key, Number((e.target as HTMLInputElement).value))
                    }
                  />
                  <strong class={val >= 14 ? 'mod-neg' : val <= 7 ? 'mod-pos' : ''}>%{val}</strong>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <div class="mod-section-label">9 Hizmet Bütçesi (%50 – %150)</div>
          <div class="mod-slider-group">
            {BUDGET_ROWS.map((row) => {
              const val = s.serviceBudgets[row.key];
              return (
                <label key={row.key} class="mod-slider-row">
                  <span>{row.label}</span>
                  <input
                    type="range"
                    min={50}
                    max={150}
                    step={5}
                    value={val}
                    onInput={(e) =>
                      modernCtl.setServiceBudget(row.key, Number((e.target as HTMLInputElement).value))
                    }
                  />
                  <strong class={val < 85 ? 'mod-warn' : val > 110 ? 'mod-pos' : ''}>%{val}</strong>
                </label>
              );
            })}
          </div>
        </div>

        <div>
          <div class="mod-section-label">Belediye Kredileri</div>
          <div class="mod-loan-list">
            {LOAN_LIST.map((def) => {
              const active = s.loans.find((l) => l.id === def.id && l.active);
              return (
                <div key={def.id} class={'mod-loan-card' + (active ? ' active' : '')}>
                  <div class="mod-loan-top">
                    <div>
                      <div class="mod-loan-name">{def.name}</div>
                      <div class="mod-loan-sub">
                        {fmtMoney(def.principal)} · %{def.annualInterestPct} faiz · {def.termMonths} ay
                      </div>
                    </div>
                    {active ? (
                      <button
                        type="button"
                        class="mod-btn-coral mod-loan-btn"
                        title={`Kalan anapara ${fmtMoney(active.remainingPrincipal)} ödeyerek kapat`}
                        onClick={() => modernCtl.repayLoan(def.id)}
                      >
                        Erken Kapat
                      </button>
                    ) : (
                      <button
                        type="button"
                        class="mod-btn-sage mod-loan-btn"
                        onClick={() => modernCtl.takeLoan(def.id)}
                      >
                        Kredi Al
                      </button>
                    )}
                  </div>
                  <div class="mod-loan-meta">
                    <span>Taksit: <strong>{fmtMoney(def.monthlyPayment)}/ay</strong></span>
                    {active ? (
                      <span class="mod-warn">
                        Kalan: {fmtMoney(active.remainingPrincipal)} ({active.monthsRemaining} ay)
                      </span>
                    ) : (
                      <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>Kullanılabilir</span>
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
        <span class="mod-card-title">💬 Kent Nabzı</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-setup-hint">
          Bir mesaja tıklayarak ilgili bölgeye odaklanın; elektrik veya su uyarıları ilgili katmanı da açar.
        </div>
        <div class="mod-feed-list">
          {feed.map((post) => {
            const lower = post.text.toLocaleLowerCase('tr-TR');
            const isPowerHint =
              post.mood !== 'happy' &&
              (lower.includes('elektrik') || lower.includes('santral') || lower.includes('enerji'));
            const isWaterHint =
              !isPowerHint &&
              post.mood !== 'happy' &&
              (lower.includes('kanalizasyon') ||
                lower.includes('arıtma') ||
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
                <div class="mod-feed-text">{post.text}</div>
                {isPowerHint && (
                  <span class="mod-feed-action-hint power">⚡ Tıkla: Odaklan & Elektrik Katmanını Aç</span>
                )}
                {isWaterHint && (
                  <span class="mod-feed-action-hint water">💧 Tıkla: Odaklan & Su Katmanını Aç</span>
                )}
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
          🏆 Kilometre Taşları ({completedCount}/{MODERN_MILESTONES.length})
        </span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-tile-box">
          <div>
            <div style={{ fontWeight: 700, fontSize: '12px' }}>
              Açık Harita Kareleri: {openTiles}/{totalTiles} ({s.grid.tileCols}×{s.grid.tileRows})
            </div>
            <div class="mod-setup-hint">
              {s.options.unlockAll || s.options.unlockAllTiles
                ? 'Sandbox: Sınırsız kare açma'
                : `Kullanılabilir kare hakkı: ${s.tilePurchaseCredits}`}
            </div>
          </div>
          <button
            class={tileBuyActive ? 'mod-btn-coral' : 'mod-btn-sage'}
            onClick={() => modernCtl.toggleTileBuyMode()}
          >
            {tileBuyActive ? 'Kare Modu Açık' : '🗺 Kare Satın Al'}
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
                    {ms.name}
                  </span>
                  <span class={done ? 'mod-pos' : 'mod-warn'}>{fmtNum(ms.pop)} nüfus</span>
                </div>
                <div class="mod-progress-track">
                  <div class="mod-progress-fill" style={{ width: `${pct}%` }} />
                </div>
                <div class="mod-feed-text">{ms.summary}</div>
                <div class="mod-setup-hint">
                  Hibe: +{fmtMoney(ms.grant)} ·{' '}
                  {isFinal ? `Tüm ${totalTiles} Harita Karesi Açılır` : `+${ms.tileGrants} Harita Karesi`}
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
        <span class="mod-card-title">📊 Kent İstatistikleri</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-insp-grid">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">İstihdam / İş</span>
            <span class="mod-kpi-val">
              {fmtNum(s.employed)} / {fmtNum(s.jobs)}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">İşsizlik</span>
            <span class={'mod-kpi-val ' + (edu.unemploymentPct >= 15 ? 'mod-neg' : edu.unemploymentPct >= 8 ? 'mod-warn' : 'mod-pos')}>
              %{edu.unemploymentPct} ({fmtNum(s.unemployed)})
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Eğitim Oranı</span>
            <span class="mod-kpi-val mod-sky">%{Math.round(s.educationRate)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Ort. Arazi Değeri</span>
            <span class="mod-kpi-val mod-pos">{Math.round(s.landValueAvg)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Çöp Kapasitesi</span>
            <span class={'mod-kpi-val ' + (s.garbageUse > s.garbageCap ? 'mod-neg' : 'mod-pos')}>
              {fmtNum(s.garbageUse)}/{fmtNum(s.garbageCap)}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Yapı Sayısı · FPS</span>
            <span class="mod-kpi-val">
              {fmtNum(s.buildings.length)} · {modernCtl.fps}
            </span>
          </div>
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              🎓 Eğitim Dağılımı
            </span>
            <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
              İşsizlik %{edu.unemploymentPct}
            </span>
          </div>
          <div class="mod-stacked-bar">
            {edu.uneducatedPct > 0 && (
              <span style={{ width: `${edu.uneducatedPct}%`, background: '#64748b' }} title={`Eğitimsiz %${edu.uneducatedPct}`} />
            )}
            {edu.primaryPct > 0 && (
              <span style={{ width: `${edu.primaryPct}%`, background: '#3ec49a' }} title={`İlköğretim %${edu.primaryPct}`} />
            )}
            {edu.highSchoolPct > 0 && (
              <span style={{ width: `${edu.highSchoolPct}%`, background: '#4e8df5' }} title={`Lise %${edu.highSchoolPct}`} />
            )}
            {edu.universityPct > 0 && (
              <span style={{ width: `${edu.universityPct}%`, background: '#f0b44c' }} title={`Üniversite %${edu.universityPct}`} />
            )}
          </div>
          <div class="mod-edu-grid">
            <span><i style={{ background: '#64748b' }} />Eğitimsiz <strong>%{edu.uneducatedPct}</strong></span>
            <span><i style={{ background: '#3ec49a' }} />İlköğretim <strong>%{edu.primaryPct}</strong></span>
            <span><i style={{ background: '#4e8df5' }} />Lise <strong>%{edu.highSchoolPct}</strong></span>
            <span><i style={{ background: '#f0b44c' }} />Üniversite <strong>%{edu.universityPct}</strong></span>
          </div>
          <div class="mod-edu-bonus">
            <div class="mod-edu-bonus-row">
              <span>🎓 Üniversite Mezuniyeti</span>
              <strong class="mod-warn">%{edu.universityPct}</strong>
            </div>
            <div class="mod-edu-bonus-row">
              <span>🏢 Ofis / Yüksek Ticaret Verimi</span>
              <strong class={edu.universityPct > 0 ? 'mod-pos' : ''}>
                +%{Math.round(Math.min(20, (edu.universityPct / 40) * 20))}
              </strong>
            </div>
            <div class="mod-edu-bonus-sub">
              %40 mezuniyette maks. +%20 vergi geliri ve S4–S5 gelişim hızı bonusu
            </div>
          </div>
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              🚦 Trafik & Araç İstatistikleri
            </span>
            <strong class={traf.flowPct >= 80 ? 'mod-pos' : traf.flowPct >= 55 ? 'mod-warn' : 'mod-neg'}>
              Akış %{traf.flowPct}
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
            <div class="mod-traffic-pill"><span>🚗 Otomobil</span><strong>{fmtNum(traf.activeCars)}</strong></div>
            <div class="mod-traffic-pill"><span>🚛 Kamyon</span><strong>{fmtNum(traf.activeTrucks)}</strong></div>
            <div class="mod-traffic-pill"><span>🚌 Toplu Taşıma</span><strong>{fmtNum(traf.activeTransit)}</strong></div>
            <div class="mod-traffic-pill"><span>🚑 Acil · Yoğun</span><strong>{fmtNum(traf.activeEmergency)} · {fmtNum(traf.congestedTiles)}</strong></div>
          </div>
        </div>

        <div class="mod-chart-card">
          <div class="mod-section-label" style={{ marginBottom: 0 }}>
            Nüfus Büyümesi (Son {hist.length} Ay)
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
            <div class="mod-setup-hint">Aylık geçmiş 2 ay sonra grafiğe yansır.</div>
          )}
        </div>

        <div class="mod-chart-card">
          <div class="mod-section-label" style={{ marginBottom: 0 }}>
            Aylık Net Gelir Eğilimi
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
            <div class="mod-setup-hint">İlk ay tamamlanınca gelir grafiği oluşur.</div>
          )}
        </div>

        <div class="mod-chart-card">
          <div class="mod-chart-head">
            <span class="mod-section-label" style={{ marginBottom: 0 }}>
              ⚡ Afet & Olay Testi (İsteğe Bağlı)
            </span>
            <span class="mod-setup-hint" style={{ fontSize: '10px' }}>
              {s.options.disasters ? 'Otomatik: Açık' : 'Otomatik: Kapalı'}
            </span>
          </div>
          <div class="mod-disaster-test-row">
            {(
              [
                ['storm', '⛈ Fırtına'],
                ['heatwave', '🔥 Sıcak Dalgası'],
                ['quake', '🌋 Deprem'],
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
        <span class="mod-card-title">🚌 Toplu Taşıma Hatları</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <div class="mod-budget-summary">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Aylık Yolcu</span>
            <span class="mod-kpi-val mod-sky">{fmtNum(totalRidership)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Bilet Geliri</span>
            <span class="mod-kpi-val mod-pos">+{fmtMoney(totalRevenue)}</span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Hat Bakımı</span>
            <span class="mod-kpi-val mod-neg">−{fmtMoney(totalUpkeep)}</span>
          </div>
        </div>

        <div class="mod-transit-transfer-kpis">
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Aktarma Merkezleri</span>
            <span class={'mod-kpi-val ' + (transferHubs.length > 0 ? 'mod-warn' : '')}>
              {transferHubs.length}
            </span>
          </div>
          <div class="mod-kpi-box">
            <div class="mod-kpi-head-row">
              <span class="mod-kpi-label">Aktarma Yolcusu</span>
              <span class="mod-kpi-badge">+%35 bonus</span>
            </div>
            <span class={'mod-kpi-val ' + (transfers.totalRiders > 0 ? 'mod-pos' : '')}>
              {fmtNum(transfers.totalRiders)}
            </span>
          </div>
        </div>

        {transferHubs.length > 0 && (
          <div class="mod-transfer-hubs">
            <span class="mod-transfer-hubs-lbl">🔀 Aktarma Odak:</span>
            {transferHubs.slice(0, 6).map((hub, idx) => (
              <button
                key={`${hub.x},${hub.y}`}
                type="button"
                class="mod-transfer-chip"
                title={`(${hub.x}, ${hub.y}) aktarma merkezine odaklan · ${hub.modes} ulaşım modu · ${fmtNum(hub.riders)} aktarma yolcusu`}
                onClick={() => modernCtl.focusTransferHub(hub.x, hub.y)}
              >
                🎯 #{idx + 1} · {hub.modes} mod · {fmtNum(hub.riders)}
              </button>
            ))}
          </div>
        )}

        <div>
          <div class="mod-section-label">Yeni Hat Çiz (2+ Durak Tıkla)</div>
          <div class="mod-transit-tool-grid">
            {TRANSIT_LINE_KINDS.map((tk) => {
              const active = isDrawing && modernCtl.tool.transitKind === tk.kind;
              return (
                <button
                  key={tk.kind}
                  type="button"
                  class={'mod-submode-btn' + (active ? ' active' : '')}
                  onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
                >
                  {tk.icon} {tk.short}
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
          🗺 Hat Görünümü {modernCtl.overlay === 'transit' ? '(Açık)' : '(Kapalı)'}
        </button>

        {isDrawing && (
          <div class="mod-tile-box" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ fontSize: '11.5px', fontWeight: 700 }}>
              Durak seçimi: {modernCtl.transitStops.length} durak eklendi
            </div>
            <div class="mod-setup-hint">
              {TRANSIT_KIND_REQUIREMENT[modernCtl.tool.transitKind ?? 'bus']} İlk durağa tekrar tıklamak hattı
              kapatır.
            </div>
            <div class="mod-insp-actions">
              <button
                type="button"
                class="mod-btn-sage"
                disabled={modernCtl.transitStops.length < 2}
                onClick={() => modernCtl.finishTransitLine()}
              >
                ✓ Hattı Bitir
              </button>
              <button
                type="button"
                disabled={modernCtl.transitStops.length === 0}
                onClick={() => modernCtl.undoTransitStop()}
              >
                ↩ Geri Al
              </button>
              <button type="button" onClick={() => modernCtl.cancelTransitLine()}>
                ✕ İptal
              </button>
            </div>
          </div>
        )}

        <div>
          <div class="mod-section-label">Aktif Hatlar ({lines.length})</div>
          {lines.length === 0 ? (
            <div class="mod-setup-hint">
              Henüz toplu taşıma hattı yok. Yukarıdan bir hat türü seçip haritada 2+ durak tıklayarak kurabilirsiniz.
            </div>
          ) : (
            <div class="mod-line-list">
              {lines.map((line) => (
                <div key={line.id} class="mod-line-card">
                  <div class="mod-line-head">
                    <div class="mod-line-title">
                      <span class="mod-color-dot" style={{ background: line.color }} />
                      <span>
                        {kindIcons[line.kind]} {line.name}
                      </span>
                    </div>
                    <div class="mod-line-btns">
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title="Hatta odaklan"
                        onClick={() => modernCtl.focusTransitLine(line)}
                      >
                        🎯
                      </button>
                      <button
                        type="button"
                        class="mod-mini-btn danger"
                        title="Hattı sil"
                        onClick={() => modernCtl.deleteTransitLine(line.id)}
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                  {line.broken && <div class="mod-line-broken">⚠ {line.broken}</div>}
                  <div class="mod-line-stats">
                    <span>
                      {line.stops.length} durak · {Math.round(line.routeLength ?? 0)} karo güzergâh
                    </span>
                    <span class="mod-sky">{fmtNum(line.monthlyRidership)} yolcu/ay</span>
                  </div>
                  <div class="mod-line-stats">
                    <span class="mod-line-veh">
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title="Araç azalt"
                        disabled={line.vehicleCount <= 1}
                        onClick={() => modernCtl.setTransitLineVehicles(line.id, line.vehicleCount - 1)}
                      >
                        −
                      </button>
                      <span>{line.vehicleCount} araç</span>
                      <button
                        type="button"
                        class="mod-mini-btn"
                        title="Araç ekle"
                        disabled={line.vehicleCount >= 16}
                        onClick={() => modernCtl.setTransitLineVehicles(line.id, line.vehicleCount + 1)}
                      >
                        +
                      </button>
                    </span>
                    <span title="Aylık yolcu / aylık taşıma kapasitesi">
                      Doluluk %
                      {line.capacity && line.capacity > 0
                        ? Math.min(100, Math.round((line.monthlyRidership / line.capacity) * 100))
                        : 0}
                    </span>
                  </div>
                  <div class="mod-line-stats">
                    <span title="Durakların yürüme mesafesindeki sakin ve çalışan sayısı">
                      🚶 {fmtNum(line.catchment ?? 0)} kişi yürüme mesafesinde
                    </span>
                  </div>
                  <div class="mod-line-stats">
                    <span class="mod-pos">Bilet +{fmtMoney(line.ticketRevenue)}</span>
                    <span class="mod-neg">Bakım −{fmtMoney(line.upkeep)}</span>
                    <span class={line.ticketRevenue - line.upkeep >= 0 ? 'mod-pos' : 'mod-neg'}>
                      Net {line.ticketRevenue - line.upkeep >= 0 ? '+' : '−'}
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
    <div class="mod-line-spark" title={`Son ${values.length} ay yolcu: ${values.map((v) => fmtNum(v)).join(' · ')}`}>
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
        <span class="mod-card-title">🏘 Mahalleler & Politikalar</span>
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
            + Yeni Mahalle
          </button>
          <button
            type="button"
            class={'mod-submode-btn' + (paintingId === 0 ? ' active' : '')}
            title="Haritada boyalı mahalle alanlarını sil"
            onClick={() => modernCtl.selectDistrictToPaint(0)}
          >
            🧹 Silgi
          </button>
          <div class="mod-seg" title="Fırça Boyutu">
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
            Henüz mahalle tanımlanmadı. <strong>+ Yeni Mahalle</strong> düğmesine tıklayın, haritada sürükleyerek sınırları boyayın, 7 uzmanlaşma ve 10 özgün politikayı etkinleştirin.
          </div>
        ) : (
          <>
            <div class="mod-district-list">
              {districts.map((d) => {
                const selected = activeDistrict?.id === d.id;
                const painting = paintingId === d.id;
                const specName =
                  d.specialization && d.specialization !== 'none'
                    ? SPECIALIZATION_CATALOG[d.specialization as ModernActiveSpecialization]?.shortName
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
                      {painting && <span class="mod-pill ok">🖌 Boyanıyor</span>}
                    </div>
                    <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
                      {d.tileCount} karo · {fmtNum(d.population)} nüf. · {d.policies.length} pol.
                    </span>
                  </button>
                );
              })}
            </div>

            {activeDistrict && (
              <div class="mod-district-editor">
                <div class="mod-section-label">Seçili Mahalle Düzenle</div>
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
                    Kaydet
                  </button>
                </div>

                <div class="mod-insp-actions">
                  <button
                    type="button"
                    class={paintingId === activeDistrict.id ? 'mod-btn-coral' : 'mod-btn-sage'}
                    onClick={() => modernCtl.selectDistrictToPaint(activeDistrict.id)}
                  >
                    {paintingId === activeDistrict.id ? '🖌 Boyama Aktif' : '🖌 Haritada Boya'}
                  </button>
                  <button type="button" onClick={() => modernCtl.focusDistrict(activeDistrict)}>
                    🎯 Odaklan
                  </button>
                  <button
                    type="button"
                    class="mod-btn-danger"
                    onClick={() => modernCtl.deleteDistrict(activeDistrict.id)}
                  >
                    🗑 Sil
                  </button>
                </div>

                <div class="mod-section-label" style={{ marginTop: '4px' }}>
                  Mahalle Uzmanlaşması (7 Özgün Alan)
                </div>
                <div class="mod-spec-grid">
                  <button
                    type="button"
                    class={
                      'mod-spec-btn' +
                      ((activeDistrict.specialization ?? 'none') === 'none' ? ' active' : '')
                    }
                    title="Standart mahalle — özel imar dönüşümü yok."
                    onClick={() => modernCtl.setDistrictSpecialization(activeDistrict.id, 'none')}
                  >
                    <span>{SPEC_ICONS.none} Yok</span>
                  </button>
                  {SPECIALIZATION_LIST.map((sp) => {
                    const active = activeDistrict.specialization === sp.id;
                    return (
                      <button
                        key={sp.id}
                        type="button"
                        class={'mod-spec-btn' + (active ? ' active' : '')}
                        title={`${sp.name}: ${sp.description} (${sp.effectSummary})`}
                        onClick={() => modernCtl.setDistrictSpecialization(activeDistrict.id, sp.id)}
                      >
                        <span>
                          {SPEC_ICONS[sp.id]} {sp.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {activeDistrict.specialization && activeDistrict.specialization !== 'none' && (
                  <div class="mod-spec-summary">
                    <strong>
                      {SPECIALIZATION_CATALOG[activeDistrict.specialization as ModernActiveSpecialization]?.name}:
                    </strong>{' '}
                    {SPECIALIZATION_CATALOG[activeDistrict.specialization as ModernActiveSpecialization]?.effectSummary}
                  </div>
                )}

                <div class="mod-section-label" style={{ marginTop: '4px' }}>
                  Mahalle Politikaları ({activeDistrict.policies.length}/{POLICY_LIST.length})
                </div>
                <div class="mod-policy-list">
                  {POLICY_LIST.map((pol) => {
                    const enabled = activeDistrict.policies.includes(pol.id);
                    return (
                      <button
                        key={pol.id}
                        type="button"
                        class={'mod-policy-card' + (enabled ? ' active' : '')}
                        title={pol.description}
                        onClick={() => modernCtl.toggleDistrictPolicy(activeDistrict.id, pol.id)}
                      >
                        <div class="mod-policy-top">
                          <span class="mod-policy-name">{pol.name}</span>
                          <span class={'mod-policy-switch' + (enabled ? ' on' : '')}>
                            {enabled ? 'AÇIK' : 'KAPALI'}
                          </span>
                        </div>
                        <div class="mod-policy-meta">
                          <span class="mod-pos">{pol.effectSummary}</span>
                          <span class="mod-warn">₵{pol.monthlyCostPerBuilding}/bina</span>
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
  if (b.alerts.includes('no_power')) {
    return 'Öneri: Elektrik santrali ekleyin veya elektrik direği hattıyla mahalleyi bağlayın.';
  }
  if (b.alerts.includes('no_water')) {
    return 'Öneri: Su pompası/kulesi kurun ve yeraltı borusunu bu binanın altına uzatın.';
  }
  if (b.alerts.includes('no_sewage')) {
    return 'Öneri: Kanalizasyon deşarjı veya arıtma tesisi ekleyip boru şebekesine bağlayın.';
  }
  if (b.alerts.includes('high_pollution')) {
    return 'Öneri: Sanayi ve kömür santralini konutlardan uzaklaştırın; yakına Kent Parkı ekleyin.';
  }
  if (b.alerts.includes('high_noise')) {
    return 'Öneri: Gürültüyü azaltmak için 4 Şeritli Ağaçlı Bulvar veya Kent Parkı kullanın.';
  }
  if (b.alerts.includes('high_tax')) {
    return 'Öneri: Bütçe çekmecesinden ilgili imar vergisini %9–%11 bandına düşürün.';
  }
  if (b.alerts.includes('garbage')) {
    return 'Öneri: Yeni bir Çöp ve Geri Dönüşüm Merkezi inşa edin.';
  }
  if (b.zone !== 'none' && b.level < 5) {
    return `Öneri: S${b.level + 1} seviyesine yükselmek için yakına park, klinik ve ilkokul ekleyerek arazi değerini artırın.`;
  }
  if (def && def.serviceRadius > 0) {
    return `Bu tesis ${def.serviceRadius} karo yarıçapında kentsel hizmet ve arazi değeri sağlar.`;
  }
  return 'Bina düzenli çalışıyor; çevredeki altyapı ve hizmet dengesi sağlıklı.';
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

  const zoneLabel = b.zone !== 'none' ? ZONE_CATALOG[b.zone].shortName : 'Kamu / Altyapı';

  return (
    <aside class="mod-inspector">
      <div class="mod-card-head">
        <span class="mod-card-title">{def?.name ?? b.defId}</span>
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
          {b.zone !== 'none' && <span class="mod-pill lvl">S{b.level} / S5</span>}
          {b.construction < 1 && (
            <span class="mod-pill lvl">İnşaat %{Math.round(b.construction * 100)}</span>
          )}
          <span class={'mod-pill ' + (b.powered ? 'ok' : 'bad')}>⚡ {b.powered ? 'Var' : 'Yok'}</span>
          <span class={'mod-pill ' + (b.watered ? 'ok' : 'bad')}>💧 {b.watered ? 'Var' : 'Yok'}</span>
          <span class={'mod-pill ' + (b.sewaged ? 'ok' : 'bad')}>🚰 {b.sewaged ? 'Var' : 'Yok'}</span>
        </div>

        <div class="mod-insp-grid">
          {b.maxOccupants > 0 && (
            <div class="mod-kpi-box">
              <span class="mod-kpi-label">Sakinler</span>
              <span class="mod-kpi-val">
                {b.occupants} / {b.maxOccupants}
              </span>
            </div>
          )}
          {b.maxWorkers > 0 && (
            <div class="mod-kpi-box">
              <span class="mod-kpi-label">Çalışanlar</span>
              <span class="mod-kpi-val">
                {b.workers} / {b.maxWorkers}
              </span>
            </div>
          )}
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Mutluluk</span>
            <span
              class={
                'mod-kpi-val ' +
                (b.happiness >= 70 ? 'mod-pos' : b.happiness >= 45 ? 'mod-warn' : 'mod-neg')
              }
            >
              %{b.happiness}
            </span>
          </div>
          <div class="mod-kpi-box">
            <span class="mod-kpi-label">Arazi / Kirlilik</span>
            <span class="mod-kpi-val">
              {landVal} / <span class={pol >= 45 ? 'mod-neg' : ''}>{pol}</span>
            </span>
          </div>
        </div>

        {b.zone !== 'none' && b.level < 5 && (
          <div>
            <div class="mod-feed-meta" style={{ marginBottom: '3px' }}>
              <span class="mod-setup-hint">Seviye S{b.level + 1} İlerlemesi</span>
              <span class="mod-setup-hint">%{Math.round(b.upgradeProgress)}</span>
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
                {ALERT_LABELS[al]}
              </span>
            ))}
          </div>
        )}

        {noi >= 55 && !b.alerts.includes('high_noise') && (
          <div class="mod-setup-hint">Çevre gürültüsü: {noi} dB</div>
        )}

        <div class="mod-insp-tip">{getBuildingRecommendation(b, def)}</div>

        <div class="mod-insp-actions">
          <button onClick={() => modernCtl.focusBuilding(b)}>🎯 Odaklan</button>
          <button class="mod-btn-danger" onClick={() => modernCtl.demolishSelectedBuilding()}>
            🗑 Yık
          </button>
        </div>
      </div>
    </aside>
  );
}

/* --- YERLEŞİK KAVŞAK DÜZENLEYİCİ (IntersectionCard) --- */

const INTERSECTION_MODES: readonly {
  mode: ModernIntersectionMode;
  icon: string;
  label: string;
  desc: string;
}[] = [
  { mode: 'signal', icon: '🚦', label: 'Trafik Işığı', desc: 'Dengeli fazlı sinyalizasyon' },
  { mode: 'priority', icon: '🛑', label: 'Ana Yol Önceliği', desc: 'Ana caddeye kesintisiz öncelik' },
  { mode: 'roundabout', icon: '🔄', label: 'Dönel Kavşak', desc: 'Yüksek akışlı dairesel kavşak' },
];

const INTERSECTION_LANE_MODES: readonly {
  laneMode: ModernIntersectionLaneMode;
  label: string;
  desc: string;
}[] = [
  { laneMode: 'balanced', label: 'Dengeli', desc: 'Düz ve dönüş şeritleri dengeli' },
  { laneMode: 'thru_priority', label: 'Düz Öncelik', desc: 'Ana akışta düz geçiş öncelikli' },
  { laneMode: 'turn_priority', label: 'Dönüş Öncelik', desc: 'Sağ/sol dönüş kuyruklarını azaltır' },
];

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
        <span class="mod-card-title">🚦 Kavşak Düzenleyici</span>
        <button class="mod-close-btn" onClick={() => modernCtl.clearSelectedIntersection()}>
          ✕
        </button>
      </div>
      <div class="mod-insp-body">
        <div class="mod-insp-badges">
          <span class="mod-pill">{neighbors >= 4 ? '4 Yollu Kavşak' : '3 Yollu T-Kavşak'}</span>
          <span class="mod-pill">Konum ({pt.x}, {pt.y})</span>
          <span class={'mod-pill ' + (trafficPct >= 65 ? 'bad' : trafficPct >= 35 ? 'lvl' : 'ok')}>
            Trafik %{trafficPct}
          </span>
        </div>

        <div class="mod-section-label" style={{ marginBottom: 0 }}>
          Kavşak Kontrol Modu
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
                    {item.icon} {item.label}
                  </span>
                  {showCost && <span class="mod-warn">₵250</span>}
                </div>
                <span class="mod-inter-desc">{item.desc}</span>
              </button>
            );
          })}
        </div>

        <div class="mod-section-label" style={{ marginBottom: 0 }}>
          Şerit Akış Modu
        </div>
        <div class="mod-lane-grid">
          {INTERSECTION_LANE_MODES.map((lm) => {
            const active = currentLaneMode === lm.laneMode;
            return (
              <button
                key={lm.laneMode}
                type="button"
                class={'mod-submode-btn' + (active ? ' active' : '')}
                title={lm.desc}
                onClick={() =>
                  modernCtl.setIntersectionConfig(pt.x, pt.y, {
                    mode: cfg.mode,
                    greenSec: cfg.greenSec,
                    laneMode: lm.laneMode,
                  })
                }
              >
                {lm.label}
              </button>
            );
          })}
        </div>

        {cfg.mode === 'signal' && (
          <div class="mod-chart-card">
            <div class="mod-chart-head">
              <span class="mod-section-label" style={{ marginBottom: 0 }}>
                Yeşil Faz Süresi
              </span>
              <strong class="mod-pos">{Math.max(15, Math.min(60, cfg.greenSec))} sn</strong>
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
              <span>15 sn (Hızlı)</span>
              <span>60 sn (Uzun)</span>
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
        <span>Durak seçimi: {modernCtl.transitStops.length} durak</span>
      )}
      {pv && pv.cost > 0 && <span class="mod-warn">{fmtMoney(pv.cost)}</span>}
      {pv?.invalidReason && <span>⚠ {pv.invalidReason}</span>}
      {isTransitDraw && (
        <div class="mod-transit-bar-actions">
          <button
            type="button"
            class="mod-btn-sage mod-mini-pill-btn"
            disabled={modernCtl.transitStops.length < 2}
            onClick={() => modernCtl.finishTransitLine()}
          >
            ✓ Hattı Bitir
          </button>
          {modernCtl.transitStops.length > 0 && (
            <>
              <button
                type="button"
                class="mod-mini-pill-btn"
                onClick={() => modernCtl.undoTransitStop()}
              >
                ↩ Geri Al
              </button>
              <button
                type="button"
                class="mod-mini-pill-btn"
                onClick={() => modernCtl.cancelTransitLine()}
              >
                ✕ İptal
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
          <span>Katman: {meta.label}</span>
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
            <span>Henüz hat yok</span>
          </div>
        ) : (
          <div class="mod-transit-legend">
            {lines.slice(0, 6).map((l) => (
              <div key={l.id} class="mod-transit-legend-row">
                <span class="mod-color-dot" style={{ background: l.broken ? '#e85468' : l.color }} />
                <span>{l.name}</span>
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
        <span>Katman: {meta.label}</span>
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
        <span>{meta.low}</span>
        <span>{meta.high}</span>
      </div>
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
  if (def.windScaled) return '2–16 MW · Temiz';
  if (def.powerProdMW > 0 && def.garbageCap > 0) return `${def.powerProdMW} MW · ${fmtNum(def.garbageCap)} atık`;
  if (def.powerProdMW > 0) return `${def.powerProdMW} MW · ₵${def.upkeep}/ay`;
  if (def.waterProdM3 > 0) return `${fmtNum(def.waterProdM3)} m³ · ₵${def.upkeep}/ay`;
  if (def.sewageCapM3 > 0) return `${fmtNum(def.sewageCapM3)} m³ · ₵${def.upkeep}/ay`;
  if (def.garbageCap > 0) return `${fmtNum(def.garbageCap)} kap · ₵${def.upkeep}/ay`;
  if (def.crimeReductionPct) return `Suç -%${def.crimeReductionPct} · ₵${def.upkeep}/ay`;
  if (def.tourismBonus) return `Turizm +${def.tourismBonus} · Değer +${def.landValueBonus}`;
  if (def.transitTrafficReduction) return `Trafik -%${Math.round(def.transitTrafficReduction * 100)} · ₵${def.upkeep}/ay`;
  if (def.category === 'park' && def.landValueBonus > 0) return `Değer +${def.landValueBonus} · ₵${def.upkeep}/ay`;
  if (def.healthCap) return `Kap. ${fmtNum(def.healthCap)} · ₵${def.upkeep}/ay`;
  if (def.serviceRadius > 0) return `Yarıçap ${def.serviceRadius} · ₵${def.upkeep}/ay`;
  return `₵${def.upkeep}/ay bakım`;
}

function ModernSubTray() {
  const [svcFilter, setSvcFilter] = useState<ServiceFilter>('all');
  const cat = modernCtl.activeCategory;
  const g = modernCtl.game!;
  if (!cat || cat === 'bulldoze') return null;

  if (cat === 'roads') {
    const t = modernCtl.tool;
    const activeSub =
      t.kind === 'road_upgrade'
        ? 'upgrade'
        : t.kind === 'road_flip'
          ? 'flip'
          : (t.roadDrawMode ?? modernCtl.roadDrawMode);
    const activeLevel = modernCtl.roadLevel;
    const isRoadTool = t.kind === 'road';
    const selDef = ROAD_CATALOG[modernCtl.selectedRoadType];
    const levelExtra = (lvl: number): number => roadCellBuildCost(selDef.cost, lvl, TERRAIN_GRASS) - selDef.cost;
    const elevExtra = isRoadTool ? levelExtra(activeLevel) : 0;
    const levelTitle = (lvl: number): string => {
      if (lvl === 0) {
        return (
          `Zemin yolu — su üstü otomatik köprü (${selDef.shortName}: ₵${roadCellBuildCost(selDef.cost, 1, TERRAIN_WATER)}/karo, bakım ×3), ` +
          'dik yamaçta otomatik viyadük, kot değişiminde otomatik rampa · PageUp / PageDown'
        );
      }
      if (lvl < 0) {
        return `Tünel −1 · +₵${levelExtra(-1)}/karo (${selDef.shortName}: ₵${selDef.cost + levelExtra(-1)}/karo) · bakım ×${roadCellUpkeepMult(-1, false)} · yollar ve suyun altından geçer, ağızlar otomatik · PageDown`;
      }
      return `Yükseltilmiş +${lvl} · +₵${levelExtra(lvl)}/karo (${selDef.shortName}: ₵${selDef.cost + levelExtra(lvl)}/karo) · bakım ×${roadCellUpkeepMult(lvl, false)} · altındaki yollarla kavşak yapmaz, uçlarda otomatik rampa · PageUp`;
    };
    const elevPresets: readonly { level: number; label: string }[] = [
      { level: -1, label: '🚇 Tünel' },
      { level: 0, label: 'Zemin' },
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
              Düz
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'curve' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('curve')}
            >
              Eğri
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'free' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('free')}
            >
              Serbest
            </button>
          </div>
          <div class="mod-submode-row">
            <button
              class={'mod-submode-btn' + (activeSub === 'upgrade' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('upgrade')}
            >
              ⬆ Yükselt
            </button>
            <button
              class={'mod-submode-btn' + (activeSub === 'flip' ? ' active' : '')}
              onClick={() => modernCtl.setRoadSubMode('flip')}
            >
              ⇄ Yön Çevir
            </button>
          </div>
        </div>

        <div class="mod-submodes mod-elev-modes" role="group" aria-label="Yol Kotu">
          <span class="mod-elev-label">Kot · PgUp/PgDn</span>
          <div class="mod-submode-row mod-elev-stepper">
            <button
              type="button"
              class="mod-submode-btn mod-elev-btn mod-elev-step"
              title={`Kotu düşür (PageDown) — ${levelTitle(Math.max(ROAD_LEVEL_MIN, activeLevel - 1))}`}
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
              <small>{roadLevelLabel(activeLevel).replace(/ [+−]\d$/, '')}</small>
            </span>
            <button
              type="button"
              class="mod-submode-btn mod-elev-btn mod-elev-step"
              title={`Kotu yükselt (PageUp) — ${levelTitle(Math.min(ROAD_LEVEL_MAX, activeLevel + 1))}`}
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
              (t.kind === 'road' || t.kind === 'road_upgrade') && modernCtl.selectedRoadType === r.id;
            const lockPop = locked ? MODERN_MILESTONES[r.unlockMilestone]?.pop : 0;
            return (
              <button
                key={r.id}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '') + (locked ? ' locked' : '')}
                title={r.description}
                onClick={() => modernCtl.selectRoadType(r.id)}
              >
                <div class="mod-item-thumb">
                  <img src={modernAssetUrl('ico_road')} alt={r.shortName} />
                </div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{r.shortName}</span>
                  <span class="mod-item-meta">₵{r.cost + elevExtra}/karo</span>
                  <span class="mod-item-sub">
                    {locked ? `🔒 ${fmtNum(lockPop)} nüf.` : `${r.lanes} şerit · ${r.speed} km/s`}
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
    const t = modernCtl.tool;
    const activeMode = t.zoneDrawMode ?? modernCtl.zoneDrawMode;
    return (
      <div class="mod-subtray">
        <div class="mod-submodes">
          <div class="mod-submode-row">
            <button
              class={'mod-submode-btn' + (activeMode === 'brush' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('brush')}
            >
              Fırça
            </button>
            <button
              class={'mod-submode-btn' + (activeMode === 'rect' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('rect')}
            >
              Dikdörtgen
            </button>
            <button
              class={'mod-submode-btn' + (activeMode === 'fill' ? ' active' : '')}
              onClick={() => modernCtl.setZoneSubMode('fill')}
            >
              Doldur
            </button>
          </div>
        </div>

        <div class="mod-item-strip">
          {ZONE_LIST.map((z) => {
            const locked = !g.isMilestoneUnlocked(z.unlockMilestone);
            const active = t.kind === 'zone' && t.zoneType === z.id;
            const lockPop = locked ? MODERN_MILESTONES[z.unlockMilestone]?.pop : 0;
            return (
              <button
                key={z.id}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '') + (locked ? ' locked' : '')}
                title={z.description}
                onClick={() => modernCtl.selectZoneType(z.id)}
              >
                <div class="mod-item-thumb">
                  <span class="mod-zone-swatch" style={{ background: z.color }} />
                </div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{z.shortName}</span>
                  <span class="mod-item-meta">Ücretsiz</span>
                  <span class="mod-item-sub">
                    {locked ? `🔒 ${fmtNum(lockPop)} nüf.` : 'Caddeye ≤4 karo'}
                  </span>
                </div>
              </button>
            );
          })}

          <button
            type="button"
            class={'mod-item-card' + (t.kind === 'zone' && t.zoneType === 'none' ? ' active' : '')}
            title="Seçili karolardaki imar boyasını temizler."
            onClick={() => modernCtl.selectZoneType('none')}
          >
            <div class="mod-item-thumb">🧹</div>
            <div class="mod-item-info">
              <span class="mod-item-name">İmarı Temizle</span>
              <span class="mod-item-meta">Silgi</span>
              <span class="mod-item-sub">Bölgeyi kaldır</span>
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
            title="Yeraltı temiz su ve kanalizasyon çift boru hattı döşer (Yeraltı görünümünü otomatik açar)."
            onClick={() => modernCtl.setTool({ kind: 'pipe' })}
          >
            <div class="mod-item-thumb">
              <img src={modernAssetUrl('ico_water')} alt="Su Borusu" />
            </div>
            <div class="mod-item-info">
              <span class="mod-item-name">Su + Atık Borusu</span>
              <span class="mod-item-meta">₵{PIPE_COST_PER_CELL}/karo</span>
              <span class="mod-item-sub">Yeraltı şebeke · 4 karo</span>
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
                  ? `${def.description} Direkler araziye dikilir; bina, imar ve su üstüne konmaz — en fazla ${POWER_MAX_WATER_SPAN} karo su açıklığı tel ile geçilir. Yollar boyunca yeraltı sokak kablosu elektriği zaten taşır.`
                  : def.description
              }
              onClick={() => modernCtl.selectBuilding(id)}
            >
              <div class="mod-item-thumb">
                <img src={modernAssetUrl(thumb)} alt={def.name} />
              </div>
              <div class="mod-item-info">
                <span class="mod-item-name">{def.name}</span>
                <span class="mod-item-meta">
                  {isPylon ? `₵${POWER_LINE_COST_PER_CELL}/direk` : fmtMoney(def.cost)}
                </span>
                <span class="mod-item-sub">
                  {locked ? `🔒 ${fmtNum(lockPop)} nüf.` : buildingStatHint(def)}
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
                ['all', 'Tümü'],
                ['health', 'Sağlık'],
                ['safety', 'Güvenlik'],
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
                ['education', 'Eğitim'],
                ['garbage', 'Atık & Çöp'],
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
    const t = modernCtl.tool;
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
                  (t.kind === 'transit_line' && t.transitKind === tk.kind ? ' active' : '')
                }
                title={`${tk.label} çiz — ${TRANSIT_KIND_REQUIREMENT[tk.kind]} (Enter / sağ tık: bitir, Esc: iptal)`}
                onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
              >
                {tk.icon} {tk.label}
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
                  (t.kind === 'transit_line' && t.transitKind === tk.kind ? ' active' : '')
                }
                title={`${tk.label} çiz — ${TRANSIT_KIND_REQUIREMENT[tk.kind]} (Enter / sağ tık: bitir, Esc: iptal)`}
                onClick={() => modernCtl.selectTransitLineTool(tk.kind)}
              >
                {tk.icon} {tk.label}
              </button>
            ))}
            <button
              type="button"
              class={'mod-submode-btn' + (modernCtl.overlay === 'transit' ? ' active' : '')}
              title="Toplu taşıma bilgi görünümü: tüm hatlar, duraklar ve araçlar"
              onClick={() => modernCtl.setOverlay(modernCtl.overlay === 'transit' ? 'none' : 'transit')}
            >
              🗺
            </button>
            <button
              type="button"
              class={'mod-submode-btn' + (modernCtl.drawer === 'transit' ? ' active' : '')}
              title="Aktif toplu taşıma hatlarını yönet"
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
    const t = modernCtl.tool;
    const activeMode = t.kind === 'terraform' ? (t.terraformMode ?? modernCtl.selectedTerraformMode) : modernCtl.selectedTerraformMode;
    return (
      <div class="mod-subtray">
        <div class="mod-submodes">
          <div class="mod-section-label" style={{ marginBottom: '2px', fontSize: '9.5px' }}>
            Fırça Boyutu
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
            Fırça Gücü
          </div>
          <div class="mod-submode-row">
            {([
              [1, 'Hafif'],
              [2, 'Orta'],
              [3, 'Güçlü'],
            ] as const).map(([st, lbl]) => (
              <button
                key={st}
                type="button"
                class={'mod-submode-btn' + (modernCtl.terraformStrength === st ? ' active' : '')}
                onClick={() => modernCtl.setTerraformStrength(st)}
              >
                {lbl}
              </button>
            ))}
          </div>
          {modernCtl.terraformStrokeCost > 0 && (
            <div class="mod-section-label" style={{ marginTop: '4px', fontSize: '9.5px' }}>
              Son darbe: ₵{modernCtl.terraformStrokeCost.toLocaleString('tr-TR')} · Ctrl+Z geri al
            </div>
          )}
        </div>

        <div class="mod-item-strip">
          {TERRAFORM_TOOLS.map((tf) => {
            const active = t.kind === 'terraform' && activeMode === tf.mode;
            const isHeightTool = tf.mode !== 'trees' && tf.mode !== 'clear_trees';
            const unitCost = TERRAFORM_COST_BY_MODE[tf.mode];
            return (
              <button
                key={tf.mode}
                type="button"
                class={'mod-item-card' + (active ? ' active' : '')}
                title={tf.desc}
                onClick={() => modernCtl.selectTerraformMode(tf.mode)}
              >
                <div class="mod-item-thumb mod-tf-thumb">{tf.icon}</div>
                <div class="mod-item-info">
                  <span class="mod-item-name">{tf.label}</span>
                  <span class="mod-item-meta">
                    {isHeightTool ? `₵${TERRAFORM_COST_PER_UNIT}/birim` : `₵${unitCost}/karo`}
                  </span>
                  <span class="mod-item-sub">{tf.desc}</span>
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

const CATEGORY_TABS: readonly {
  id: ModernToolbarCategory;
  label: string;
  icon: string;
  emoji?: string;
}[] = [
  { id: 'roads', label: 'Yollar', icon: 'ico_road' },
  { id: 'zones', label: 'İmar', icon: 'ico_zone' },
  { id: 'power', label: 'Elektrik', icon: 'ico_power' },
  { id: 'water', label: 'Su', icon: 'ico_water' },
  { id: 'services', label: 'Hizmetler', icon: 'ico_health' },
  { id: 'park', label: 'Park', icon: 'park_plaza' },
  { id: 'transit', label: 'Ulaşım', icon: 'ico_transit' },
  { id: 'terraform', label: 'Arazi', icon: 'park_plaza', emoji: '⛰' },
  { id: 'bulldoze', label: 'Yıkım', icon: 'ico_bulldoze' },
];

function ModernBottomDock() {
  const s = modernCtl.game!.state;
  const activeOverlayMeta = OVERLAY_LIST.find((o) => o.id === modernCtl.overlay);

  const demandCols = [
    { key: 'res', lbl: 'K', title: `Konut Talebi: %${s.demand.res}`, val: s.demand.res, color: '#3ec49a' },
    { key: 'com', lbl: 'T', title: `Ticaret Talebi: %${s.demand.com}`, val: s.demand.com, color: '#4e8df5' },
    { key: 'ind', lbl: 'S', title: `Sanayi Talebi: %${s.demand.ind}`, val: s.demand.ind, color: '#f0b44c' },
    { key: 'off', lbl: 'O', title: `Ofis Talebi: %${s.demand.office}`, val: s.demand.office, color: '#6dc4e8' },
  ];

  return (
    <div class="mod-dock-wrap">
      <ModernSubTray />

      <div class="mod-dock">
        {/* Sol Blok: 4 Talep Çubuğu + Hızlı Araçlar */}
        <div class="mod-dock-left">
          <div class="mod-demand-bars" title="Konut / Ticaret / Sanayi / Ofis Talebi">
            {demandCols.map((c) => (
              <div key={c.key} class="mod-dem-col" title={c.title}>
                <div class="mod-dem-track">
                  <div
                    class="mod-dem-fill"
                    style={{ height: `${Math.max(4, c.val)}%`, background: c.color }}
                  />
                </div>
                <span class="mod-dem-lbl">{c.lbl}</span>
              </div>
            ))}
          </div>

          <div class="mod-quick-btns">
            <button
              class={'mod-qbtn' + (modernCtl.tool.kind === 'inspect' ? ' active' : '')}
              title="İncele / Bina veya Araç Seç (Esc)"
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
              title="Bütçe & Vergiler"
              onClick={() => modernCtl.setDrawer('budget')}
            >
              ₵
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'feed' ? ' active' : '')}
              title="Kent Nabzı"
              onClick={() => modernCtl.setDrawer('feed')}
            >
              💬
            </button>
            <button
              class="mod-qbtn"
              disabled={!modernCtl.canUndo()}
              title="Son İşlemi Geri Al (Ctrl+Z)"
              onClick={() => modernCtl.undoLastAction()}
            >
              ↩
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.tool.kind === 'tile_buy' ? ' active' : '')}
              title="Harita Karesi Satın Al"
              onClick={() => modernCtl.toggleTileBuyMode()}
            >
              🗺
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'transit' ? ' active' : '')}
              title="Toplu Taşıma Hatları"
              onClick={() => modernCtl.setDrawer('transit')}
            >
              🚌
            </button>
            <button
              class={
                'mod-qbtn' +
                (modernCtl.drawer === 'districts' || modernCtl.tool.kind === 'district' ? ' active' : '')
              }
              title="Mahalleler, Uzmanlaşmalar & Politikalar"
              onClick={() => modernCtl.setDrawer('districts')}
            >
              🏘
            </button>
            <button
              class={'mod-qbtn' + (modernCtl.drawer === 'stats' ? ' active' : '')}
              title="Kent İstatistikleri & Olaylar"
              onClick={() => modernCtl.setDrawer('stats')}
            >
              📊
            </button>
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
                title={cat.id === 'bulldoze' ? 'Yıkım Aracı (B)' : cat.label}
                onClick={() => modernCtl.selectCategory(cat.id)}
              >
                {cat.emoji ? (
                  <span class="mod-cat-emoji">{cat.emoji}</span>
                ) : (
                  <img src={modernAssetUrl(cat.icon)} alt={cat.label} />
                )}
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sağ Blok: Bilgi Katmanları Seçici */}
        <div class="mod-dock-right">
          <button
            type="button"
            class={'mod-overlay-btn' + (modernCtl.overlay !== 'none' ? ' active' : '')}
            title="Bilgi Katmanları"
            onClick={() => modernCtl.toggleOverlayMenu()}
          >
            <img src={modernAssetUrl('ico_overlay')} alt="Bilgi Katmanları" />
            <span>{modernCtl.overlay === 'none' ? 'Katmanlar' : activeOverlayMeta?.label}</span>
          </button>

          {modernCtl.overlayMenuOpen && (
            <div class="mod-overlay-pop">
              <div class="mod-section-label" style={{ marginBottom: 0 }}>
                Bilgi Katmanları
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
                    {ov.label}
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
