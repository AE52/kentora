// Kentora — şehir hedefleri: o anki duruma göre seçilen, para ödüllü kısa hedefler.
//
// Belirlenimci: seçim yalnız şehrin durumuna ve tohum+gün özetine bağlıdır, simülasyonun rng'sinden sayı
// çekmez. Ödül, hedef `done` listesine girdiği gün aynı adımda ödenir ve ikisi de aynı kayıtta saklanır; bu
// yüzden kaydet/yükle ödülü tekrarlatamaz ve biten hedef bir daha seçilmez.

import { hashString } from '../../sim/rng';
import { BUILDING_CATALOG, MODERN_MILESTONES } from './catalog';
import type { ModernAlertKind, ModernCityState } from './types';

export const MAX_ACTIVE_GOALS = 3;
/** Boş yere yeni hedef bu aralıkla (gün) seçilir. */
const PICK_EVERY_DAYS = 10;
/** Bu nüfustan önce şehir kuruluyor; hedef verilmez. */
export const MIN_GOAL_POP = 20;

export type GoalFamily =
  | 'pop'
  | 'health'
  | 'fire'
  | 'police'
  | 'school'
  | 'parks'
  | 'surplus'
  | 'line'
  | 'riders'
  | 'fixPower'
  | 'fixWater'
  | 'fixSewage'
  | 'cleanWater'
  | 'garbage'
  | 'happy'
  | 'level'
  | 'tiles'
  | 'treasury';

export interface ModernGoal {
  family: GoalFamily;
  target: number;
  reward: number;
  /** Seçildiği gün. */
  since: number;
  /** Yalnız `surplus`: art arda artıda kapanan ay sayısı. */
  streak?: number;
}

export interface ModernGoalsState {
  active: ModernGoal[];
  /** Biten hedeflerin kimlikleri (`aile:hedef`). */
  done: string[];
  /** Oyuncunun değiştirdiği hedefler: başka aday varken yeniden seçilmez. */
  swapped: string[];
}

export function goalId(g: { family: GoalFamily; target: number }): string {
  return `${g.family}:${g.target}`;
}

const POP_LADDER = [50, 150, 250, 500, 700, 1_200, 1_600, 2_500, 3_500, 6_000, 7_500, 12_000, 20_000, 32_000, 45_000];
const RIDER_LADDER = [20, 60, 150, 400, 1_000, 2_500, 6_000];
const TREASURY_LADDER = [100_000, 200_000, 400_000, 800_000, 1_500_000];

const firstAbove = (ladder: readonly number[], v: number): number | null => ladder.find((x) => x > v) ?? null;

function countWorking(s: ModernCityState, category: string): number {
  let n = 0;
  for (const b of s.buildings) {
    if (b.zone === 'none' && BUILDING_CATALOG[b.defId]?.category === category && b.powered && b.watered && b.sewaged) n++;
  }
  return n;
}

function countAlert(s: ModernCityState, kind: ModernAlertKind): number {
  let n = 0;
  for (const b of s.buildings) if (b.construction >= 1 && b.alerts.includes(kind)) n++;
  return n;
}

function countLevel(s: ModernCityState, level: number): number {
  let n = 0;
  for (const b of s.buildings) if (b.zone !== 'none' && b.level >= level) n++;
  return n;
}

function riders(s: ModernCityState): number {
  let n = 0;
  for (const l of s.transitLines) n += l.monthlyRidership;
  return n;
}

const openTiles = (s: ModernCityState): number => s.unlockedTiles.filter(Boolean).length;

interface FamilyRule {
  /** Şu an verilebilecek hedef değeri; uygun değilse null. */
  offer: (s: ModernCityState) => number | null;
  /** İlerleme (hedefle aynı birimde). */
  value: (s: ModernCityState, g: ModernGoal) => number;
  /** Aciliyet: büyük olan önce seçilir. */
  priority: number;
  /** Ödül katsayısı. */
  weight: number;
}

/** Çalışan bir hizmet binası iste (o türden hiç yoksa ve nüfus kaldırabiliyorsa). */
const serviceRule = (category: string, minPop: number): FamilyRule => ({
  offer: (s) =>
    s.pop >= minPop && !s.buildings.some((b) => BUILDING_CATALOG[b.defId]?.category === category) ? 1 : null,
  value: (s) => Math.min(1, countWorking(s, category)),
  priority: 1,
  weight: 1.2,
});

/** Uyarı veren bina sayısını sıfıra indir. `value` uyarısız kalınca 1 olur. */
const fixRule = (kind: ModernAlertKind): FamilyRule => ({
  offer: (s) => (countAlert(s, kind) >= 3 ? 1 : null),
  value: (s) => (countAlert(s, kind) === 0 ? 1 : 0),
  priority: 3,
  weight: 0.7,
});

export const GOAL_RULES: Readonly<Record<GoalFamily, FamilyRule>> = {
  pop: {
    offer: (s) => firstAbove(POP_LADDER, s.pop * 1.15),
    value: (s) => s.pop,
    priority: 2,
    weight: 1.2,
  },
  health: serviceRule('health', 40),
  fire: serviceRule('fire', 90),
  police: serviceRule('police', 140),
  school: serviceRule('education', 80),
  parks: {
    offer: (s) => (s.pop >= 60 ? firstAbove([1, 3, 6, 10], countWorking(s, 'park')) : null),
    value: (s) => countWorking(s, 'park'),
    priority: 1,
    weight: 0.8,
  },
  surplus: {
    offer: (s) => (s.lastMonthlyIncome > 0 ? 3 : null),
    value: (_s, g) => g.streak ?? 0,
    priority: 1,
    weight: 1,
  },
  line: {
    offer: (s) => (s.pop >= 100 && s.transitLines.length === 0 ? 1 : null),
    value: (s) => Math.min(1, s.transitLines.filter((l) => !l.broken).length),
    priority: 1,
    weight: 1,
  },
  riders: {
    // Durakların çevresinde yeterince insan yoksa hedefe ulaşılamaz: üst sınır nüfusa bağlı
    offer: (s) => {
      if (!s.transitLines.some((l) => !l.broken)) return null;
      const next = firstAbove(RIDER_LADDER, riders(s) * 1.2);
      return next !== null && next <= s.pop * 0.5 ? next : null;
    },
    value: riders,
    priority: 1,
    weight: 1.1,
  },
  fixPower: fixRule('no_power'),
  fixWater: fixRule('no_water'),
  fixSewage: fixRule('no_sewage'),
  cleanWater: fixRule('dirty_water'),
  garbage: {
    offer: (s) => (s.pop >= 120 && s.garbageUse > s.garbageCap ? 1 : null),
    value: (s) => (s.garbageCap >= s.garbageUse && s.garbageCap > 0 ? 1 : 0),
    priority: 2,
    weight: 1.2,
  },
  happy: {
    offer: (s) => {
      if (s.pop < 60) return null;
      const next = firstAbove([60, 70, 75], s.happiness);
      return next !== null && next - s.happiness <= 15 ? next : null;
    },
    value: (s) => s.happiness,
    priority: 1,
    weight: 1.1,
  },
  level: {
    // Seviye atlamak kanalizasyon ister; arıtma yoksa verilmez
    offer: (s) => (s.pop >= 80 && s.sewageCapM3 > 0 ? firstAbove([5, 15, 40, 90], countLevel(s, 2)) : null),
    value: (s) => countLevel(s, 2),
    priority: 1,
    weight: 1.1,
  },
  tiles: {
    offer: (s) =>
      s.tilePurchaseCredits > 0 && openTiles(s) < s.unlockedTiles.length ? openTiles(s) + 1 : null,
    value: openTiles,
    priority: 0,
    weight: 1.3,
  },
  treasury: {
    offer: (s) => (s.pop >= 300 && s.netMonthly > 0 ? firstAbove(TREASURY_LADDER, s.money * 1.2) : null),
    value: (s) => s.money,
    priority: 0,
    weight: 0.6,
  },
};

const FAMILIES = Object.keys(GOAL_RULES) as GoalFamily[];

/**
 * Ödül, sıradaki kilometre taşı hibesinin onda biri kadardır (aileye göre 0,6–1,3 katı): iki taş arasında
 * biten birkaç hedef hibenin üçte birini geçmez.
 */
export function goalReward(s: ModernCityState, family: GoalFamily): number {
  if (s.options.unlimitedMoney) return 0;
  const next = MODERN_MILESTONES.find((m) => m.pop > s.pop) ?? MODERN_MILESTONES[MODERN_MILESTONES.length - 1];
  return Math.round((next.grant * 0.1 * GOAL_RULES[family].weight) / 100) * 100;
}

export function goalProgress(s: ModernCityState, g: ModernGoal): number {
  return Math.max(0, Math.min(g.target, GOAL_RULES[g.family].value(s, g)));
}

function pickGoals(s: ModernCityState, goals: ModernGoalsState): void {
  const busy = new Set(goals.active.map((g) => g.family));
  const done = new Set(goals.done);
  const swapped = new Set(goals.swapped);
  const candidates: Array<{ goal: ModernGoal; rank: number; roll: number }> = [];
  for (const family of FAMILIES) {
    if (busy.has(family)) continue;
    const target = GOAL_RULES[family].offer(s);
    if (target === null) continue;
    const goal: ModernGoal = { family, target, reward: goalReward(s, family), since: s.tick };
    const id = goalId(goal);
    if (done.has(id) || goalProgress(s, goal) >= target) continue;
    candidates.push({
      goal,
      rank: GOAL_RULES[family].priority - (swapped.has(id) ? 100 : 0),
      roll: hashString(`goal:${s.seed}:${s.tick}:${id}`),
    });
  }
  candidates.sort((a, b) => b.rank - a.rank || a.roll - b.roll);
  for (const c of candidates) {
    if (goals.active.length >= MAX_ACTIVE_GOALS) break;
    goals.active.push(c.goal);
  }
}

/** Günlük adım: biten hedefleri öder, boş yerleri doldurur. Bu adımda bitenleri döndürür. */
export function stepGoals(s: ModernCityState, newMonth: boolean): ModernGoal[] {
  if (!s.goals) {
    if (s.pop < MIN_GOAL_POP) return [];
    s.goals = { active: [], done: [], swapped: [] };
  }
  const goals = s.goals;
  const finished: ModernGoal[] = [];
  for (const g of goals.active) {
    if (g.family === 'surplus' && newMonth) g.streak = s.netMonthly > 0 ? (g.streak ?? 0) + 1 : 0;
    if (goalProgress(s, g) >= g.target) finished.push(g);
  }
  if (finished.length > 0) {
    goals.active = goals.active.filter((g) => !finished.includes(g));
    for (const g of finished) {
      goals.done.push(goalId(g));
      if (!s.options.unlimitedMoney) s.money = Math.round(s.money + g.reward);
    }
  }
  if (goals.active.length < MAX_ACTIVE_GOALS && s.tick % PICK_EVERY_DAYS === 0) pickGoals(s, goals);
  return finished;
}

/** Oyuncu bir hedefi değiştirir: yerine hemen başka aday gelir (yoksa aynı hedef kalır). */
export function swapGoal(s: ModernCityState, id: string): boolean {
  const goals = s.goals;
  const index = goals?.active.findIndex((g) => goalId(g) === id) ?? -1;
  if (!goals || index < 0) return false;
  const before = goals.active;
  const old = before[index];
  goals.active = before.filter((g) => g !== old);
  const wasSwapped = goals.swapped.includes(id);
  if (!wasSwapped) goals.swapped.push(id);
  const keep = goals.active.length;
  pickGoals(s, goals);
  const added = goals.active.slice(keep).filter((g) => g.family !== old.family);
  if (added.length === 0) {
    goals.active = before;
    if (!wasSwapped) goals.swapped = goals.swapped.filter((x) => x !== id);
    return false;
  }
  goals.active = [...before.slice(0, index), added[0], ...before.slice(index + 1), ...added.slice(1)].slice(0, MAX_ACTIVE_GOALS);
  return true;
}

/** Kayıttan okur; tanınmayan aileler (eski/yeni sürüm) atılır. */
export function readGoals(raw: unknown): ModernGoalsState | undefined {
  const r = raw as Partial<ModernGoalsState> | null | undefined;
  if (!r || typeof r !== 'object' || !Array.isArray(r.active) || !Array.isArray(r.done)) return undefined;
  return {
    active: r.active.filter((g) => g && g.family in GOAL_RULES && g.target > 0 && Number.isFinite(g.reward)),
    done: r.done.filter((x) => typeof x === 'string'),
    swapped: Array.isArray(r.swapped) ? r.swapped.filter((x) => typeof x === 'string') : [],
  };
}
