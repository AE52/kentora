// Kentora — başarımlar: şehirden bağımsız, bu tarayıcıda saklanan kalıcı ilerleme.
//
// Her başarım şehrin durumundan tek bir sayı okur; en yüksek görülen değer saklanır ve ilerleme çubuğunda
// gösterilir. Sınırsız para ya da "her şey açık" şehirlerde hiçbir şey sayılmaz.

import { BUILDING_CATALOG } from '../sim/catalog';
import { emergencyTotals } from '../sim/emergencies';
import { TERRAIN_WATER, type ModernCityState } from '../sim/types';

const KEY = 'kentora_achievements_v1';

export interface AchievementDef {
  /** Adı `ach.<id>.name`, açıklaması `ach.<id>.desc`. */
  id: string;
  icon: string;
  goal: number;
  value: (s: ModernCityState) => number;
}

export interface AchievementStore {
  /** Kazanılanlar (kazanılma sırasıyla). */
  unlocked: string[];
  best: Record<string, number>;
}

const SERVICES = ['health', 'fire', 'police', 'education'] as const;

function workingCategories(s: ModernCityState): Set<string> {
  const out = new Set<string>();
  for (const b of s.buildings) {
    if (b.zone === 'none' && b.powered && b.watered && b.sewaged) {
      const category = BUILDING_CATALOG[b.defId]?.category;
      if (category) out.add(category);
    }
  }
  return out;
}

/** Yalnız rüzgâr ve güneşle, açık vermeden beslenen nüfus. */
function cleanPowerPop(s: ModernCityState): number {
  if (s.powerUseMW <= 0 || s.powerProdMW < s.powerUseMW) return 0;
  for (const b of s.buildings) {
    const def = BUILDING_CATALOG[b.defId];
    if (def && def.powerProdMW > 0 && b.defId !== 'wind_turbine' && b.defId !== 'solar_farm') return 0;
  }
  return s.pop;
}

const count = <T>(arr: Iterable<T>, ok: (v: T) => boolean): number => {
  let n = 0;
  for (const v of arr) if (ok(v)) n++;
  return n;
};

const pop = (s: ModernCityState): number => s.pop;

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'firstLights', icon: '🏮', goal: 100, value: pop },
  { id: 'thousandDoors', icon: '🚪', goal: 1_000, value: pop },
  { id: 'fullSquare', icon: '⛲', goal: 5_000, value: pop },
  { id: 'cityToHorizon', icon: '🌆', goal: 20_000, value: pop },
  { id: 'giantOnMap', icon: '🗿', goal: 50_000, value: pop },
  { id: 'heavyVault', icon: '💰', goal: 500_000, value: (s) => s.money },
  { id: 'harvestMonth', icon: '🌾', goal: 10_000, value: (s) => s.netMonthly },
  { id: 'cityOfWind', icon: '🎐', goal: 800, value: cleanPowerPop },
  { id: 'broadSmiles', icon: '😄', goal: 85, value: (s) => (s.pop >= 500 ? s.happiness : 0) },
  {
    id: 'allAboard',
    icon: '🎫',
    goal: 1_000,
    value: (s) => s.transitLines.reduce((n, l) => n + l.monthlyRidership, 0),
  },
  {
    id: 'changeHere',
    icon: '🔀',
    goal: 3,
    value: (s) => new Set(s.transitLines.filter((l) => !l.broken).map((l) => l.kind)).size,
  },
  {
    id: 'overTheWater',
    icon: '🌉',
    goal: 25,
    value: ({ grid }) => count(grid.road.keys(), (i) => grid.road[i] > 0 && grid.terrain[i] === TERRAIN_WATER),
  },
  { id: 'underTheHill', icon: '🕳', goal: 15, value: ({ grid }) => count(grid.roadElev, (e) => e === 2) },
  { id: 'topFloor', icon: '🏢', goal: 10, value: (s) => count(s.buildings, (b) => b.zone !== 'none' && b.level >= 5) },
  {
    id: 'greenBreath',
    icon: '🌳',
    goal: 10,
    value: (s) => count(s.buildings, (b) => BUILDING_CATALOG[b.defId]?.category === 'park'),
  },
  {
    id: 'inSafeHands',
    icon: '🧯',
    goal: 4,
    value: (s) => {
      const working = workingCategories(s);
      return SERVICES.filter((c) => working.has(c)).length;
    },
  },
  {
    id: 'coolHeads',
    icon: '🚒',
    goal: 10,
    value: (s) => (s.emergencies ? emergencyTotals(s.emergencies, 24).extinguished : 0),
  },
  { id: 'handInTheAir', icon: '🚕', goal: 300, value: (s) => s.taxi?.passengers ?? 0 },
  { id: 'capsInTheAir', icon: '🎓', goal: 30, value: (s) => (s.pop >= 500 ? s.educationStats.universityPct : 0) },
  { id: 'localFlavour', icon: '🏘', goal: 3, value: (s) => count(s.districts, (d) => d.policies.length > 0 && d.population > 0) },
  { id: 'promiseKeeper', icon: '🤝', goal: 10, value: (s) => s.goals?.done.length ?? 0 },
  { id: 'everyLastAcre', icon: '🧭', goal: 25, value: (s) => count(s.unlockedTiles, Boolean) },
  { id: 'tenYears', icon: '📅', goal: 3_600, value: (s) => (s.pop >= 1_000 ? s.tick : 0) },
];

/** Bu şehirde başarım kazanılabilir mi? */
export function achievementsAllowed(s: ModernCityState): boolean {
  // Baştan açık haritayla "tüm kareler" bedavaya gelirdi: o seçenek de sayılmaz
  return !s.options.unlimitedMoney && !s.options.unlockAll && !s.options.unlockAllTiles;
}

/** Şehri değerlendirir, depoyu günceller; yeni kazanılanları döndürür. `changed`: saklanması gereken bir şey değişti. */
export function evaluateAchievements(
  s: ModernCityState,
  store: AchievementStore,
): { earned: AchievementDef[]; changed: boolean } {
  const earned: AchievementDef[] = [];
  let changed = false;
  if (!achievementsAllowed(s)) return { earned, changed };
  for (const def of ACHIEVEMENTS) {
    if (store.unlocked.includes(def.id)) continue;
    const v = Math.max(0, Math.min(def.goal, Math.floor(def.value(s))));
    if (v > (store.best[def.id] ?? 0)) {
      store.best[def.id] = v;
      changed = true;
    }
    if (v >= def.goal) {
      store.unlocked.push(def.id);
      earned.push(def);
    }
  }
  return { earned, changed };
}

export function achievementProgress(store: AchievementStore, def: AchievementDef): number {
  return store.unlocked.includes(def.id) ? def.goal : Math.min(def.goal, store.best[def.id] ?? 0);
}

export function loadAchievements(): AchievementStore {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AchievementStore> | null;
    if (raw && Array.isArray(raw.unlocked) && raw.best && typeof raw.best === 'object') {
      const best: Record<string, number> = {};
      for (const [k, v] of Object.entries(raw.best)) if (Number.isFinite(v)) best[k] = v;
      return { unlocked: raw.unlocked.filter((x) => typeof x === 'string'), best };
    }
  } catch {
    // bozuk ya da kapalı depolama: boş başla
  }
  return { unlocked: [], best: {} };
}

/** Başka sekmede kazanılanlar kaybolmasın diye önce depodakiyle birleştirir. */
export function saveAchievements(store: AchievementStore): void {
  const saved = loadAchievements();
  for (const id of saved.unlocked) if (!store.unlocked.includes(id)) store.unlocked.push(id);
  for (const [id, v] of Object.entries(saved.best)) store.best[id] = Math.max(v, store.best[id] ?? 0);
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // depolama kapalı ya da dolu
  }
}
