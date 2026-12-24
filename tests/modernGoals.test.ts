import { describe, expect, it } from 'vitest';
import { hasKey } from '../src/modern/i18n/i18n';
import { ACHIEVEMENTS, achievementsAllowed, evaluateAchievements, type AchievementStore } from '../src/modern/progress/achievements';
import { goalTitle } from '../src/modern/progress/goalText';
import { MODERN_MILESTONES } from '../src/modern/sim/catalog';
import {
  GOAL_RULES,
  goalId,
  goalReward,
  MAX_ACTIVE_GOALS,
  stepGoals,
  swapGoal,
  type GoalFamily,
  type ModernGoal,
} from '../src/modern/sim/goals';
import { ModernGame } from '../src/modern/sim/modernGame';

const line = (x0: number, y0: number, x1: number, y1: number) => {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: Math.round(x0 + ((x1 - x0) * i) / n),
    y: Math.round(y0 + ((y1 - y0) * i) / n),
  }));
};
const rect = (x0: number, y0: number, x1: number, y1: number) => {
  const out: Array<{ x: number; y: number }> = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
};

function city(options: Parameters<typeof ModernGame.create>[2] = { startMoney: 200_000 }, months = 6): ModernGame {
  const game = ModernGame.create('marmar_koyu', 99, options);
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  for (let k = 0; k < 2; k++) {
    const y = ay + 6 + k * 7;
    game.placeRoadCells(line(ax - 12, y, ax + 12, y), 'road_2l');
    game.placePipeLine(line(ax - 12, y, ax + 12, y));
    game.paintZoneCells(rect(ax - 11, y + 1, ax + 11, y + 3), 'res_low');
  }
  game.placeRoadCells(line(ax, ay, ax, ay + 13), 'road_2l');
  game.placePipeLine(line(ax, ay + 6, ax, ay + 13));
  for (const id of ['wind_turbine', 'wind_turbine', 'water_tower', 'sewage_treatment_small']) {
    outer: for (let r = 9; r < 40; r++) {
      for (const p of rect(ax - r, ay + 6 - r, ax + r, ay + 6 + r)) {
        if (!game.canPlaceBuilding(id, p.x, p.y).ok) continue;
        game.placeBuilding(id, p.x, p.y);
        game.placePowerLine(line(p.x, p.y, ax, ay + 6));
        game.placePipeLine(line(p.x, p.y, ax, ay + 6));
        break outer;
      }
    }
  }
  game.stepMonths(months);
  return game;
}

const store = (): AchievementStore => ({ unlocked: [], best: {} });

describe('şehir hedefleri', () => {
  it('kurulan şehirde en çok üç, birbirinden farklı ve bitmemiş hedef seçilir', () => {
    const { state } = city();
    expect(state.pop).toBeGreaterThan(50);
    const active = state.goals!.active;
    expect(active.length).toBe(MAX_ACTIVE_GOALS);
    expect(new Set(active.map((g) => g.family)).size).toBe(active.length);
    for (const g of active) {
      expect(state.goals!.done).not.toContain(goalId(g));
      expect(hasKey(`goal.${g.family}`) && hasKey(`goal.${g.family}.hint`)).toBe(true);
    }
  });

  it('boş haritada hedef verilmez', () => {
    const game = ModernGame.create('marmar_koyu', 5, {});
    game.stepMonths(2);
    expect(game.state.goals).toBeUndefined();
  });

  it('seçim belirlenimcidir', () => {
    expect(city().state.goals).toEqual(city().state.goals);
  });

  it('ödül kaydet/yükle arasında yalnız bir kez ödenir, biten hedef geri gelmez', () => {
    const game = city();
    const s = game.state;
    const goal: ModernGoal = { family: 'pop', target: 50, reward: 1_234, since: s.tick };
    s.goals = { active: [goal], done: [], swapped: [] };
    const before = ModernGame.fromJSON(game.serialize());
    const money = s.money;
    expect(stepGoals(s, false)).toEqual([goal]);
    expect(s.money).toBe(money + 1_234);

    const loaded = ModernGame.fromJSON(game.serialize());
    expect(loaded.state.goals!.done).toEqual(['pop:50']);
    const after = loaded.state.money;
    expect(stepGoals(loaded.state, false)).toEqual([]);
    expect(loaded.state.money).toBe(after);
    expect(loaded.state.goals!.active.map(goalId)).not.toContain('pop:50');

    // Ödülden önceki kayıt da hedefi bir kez öder
    expect(stepGoals(before.state, false)).toHaveLength(1);
    expect(stepGoals(before.state, false)).toHaveLength(0);
  });

  it('hiçbir hedef iki kez tamamlanmaz (uzun oyun)', () => {
    const game = city({ startMoney: 400_000 }, 1);
    const seen: string[] = [];
    for (let i = 0; i < 24; i++) {
      game.stepMonths(1);
      seen.push(...game.takeFinishedGoals().map(goalId));
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen).size).toBe(seen.length);
    expect(game.state.goals!.done.sort()).toEqual(seen.sort());
  });

  it('artı ay hedefi açık veren ayda sıfırlanır', () => {
    const { state: s } = city();
    s.goals = { active: [{ family: 'surplus', target: 3, reward: 100, since: 0 }], done: [], swapped: [] };
    const month = (net: number) => {
      s.netMonthly = net;
      return stepGoals(s, true).length;
    };
    expect([month(10), month(10), month(-1), month(10), month(10), month(10)]).toEqual([0, 0, 0, 0, 0, 1]);
  });

  it('ödüller sıradaki kilometre taşı hibesinin yedide birini geçmez; sınırsız parada ödül yok', () => {
    const { state: s } = city();
    const next = MODERN_MILESTONES.find((m) => m.pop > s.pop)!;
    for (const f of Object.keys(GOAL_RULES) as GoalFamily[]) {
      expect(goalReward(s, f)).toBeGreaterThan(0);
      expect(goalReward(s, f)).toBeLessThanOrEqual(next.grant / 7);
      expect(goalTitle({ family: f, target: 3 })).not.toContain('{');
    }
    s.options.unlimitedMoney = true;
    expect(goalReward(s, 'pop')).toBe(0);
  });

  it('değiştirilen hedefin yerine farklı bir tür gelir', () => {
    const { state: s } = city();
    const old = s.goals!.active[0];
    const others = s.goals!.active.slice(1);
    if (swapGoal(s, goalId(old))) {
      expect(s.goals!.active.map((g) => g.family)).not.toContain(old.family);
    } else {
      expect(s.goals!.active[0]).toEqual(old);
    }
    for (const g of others) expect(s.goals!.active).toContainEqual(g);
    expect(s.goals!.active.length).toBeLessThanOrEqual(MAX_ACTIVE_GOALS);
  });

  it('eski kayıt hedefsiz yüklenir; tanınmayan hedef atılır', () => {
    const raw = JSON.parse(city({}, 1).serialize());
    delete raw.goals;
    expect(ModernGame.fromJSON(JSON.stringify(raw)).state.goals).toBeUndefined();
    raw.goals = { active: [{ family: 'yok', target: 1, reward: 1, since: 0 }], done: ['pop:50', 3] };
    expect(ModernGame.fromJSON(JSON.stringify(raw)).state.goals).toEqual({ active: [], done: ['pop:50'], swapped: [] });
  });
});

describe('başarımlar', () => {
  it('yaklaşık yirmi başarım, tekil kimlik ve iki dilde metin', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(hasKey(`ach.${a.id}.name`) && hasKey(`ach.${a.id}.desc`), a.id).toBe(true);
  });

  it('ilerleme en iyi değeri tutar, başarım bir kez kazanılır', () => {
    const { state: s } = city();
    const st = store();
    s.pop = 60;
    expect(evaluateAchievements(s, st).earned).toEqual([]);
    expect(st.best.firstLights).toBe(60);
    s.pop = 40;
    evaluateAchievements(s, st);
    expect(st.best.firstLights).toBe(60);
    s.pop = 120;
    expect(evaluateAchievements(s, st).earned.map((a) => a.id)).toEqual(['firstLights']);
    expect(evaluateAchievements(s, st).earned).toEqual([]);
  });

  it('sınırsız para ve baştan açık şehirlerde hiçbir şey sayılmaz', () => {
    const { state: s } = city();
    s.pop = 60_000;
    for (const key of ['unlimitedMoney', 'unlockAll', 'unlockAllTiles'] as const) {
      s.options = { ...s.options, unlimitedMoney: false, unlockAll: false, unlockAllTiles: false, [key]: true };
      const st = store();
      expect(achievementsAllowed(s)).toBe(false);
      expect(evaluateAchievements(s, st)).toEqual({ earned: [], changed: false });
      expect(st).toEqual(store());
    }
  });

  it('yeni açılmış normal şehir hiçbir başarımı bedavaya vermez', () => {
    const game = ModernGame.create('marmar_koyu', 3, {});
    expect(evaluateAchievements(game.state, store()).earned).toEqual([]);
  });
});
