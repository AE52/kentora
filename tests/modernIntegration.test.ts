import { beforeAll, describe, expect, it } from 'vitest';
import { buildSaveFile, readSaveFile } from '../src/modern/saves/saveFile';
import { SaveManager } from '../src/modern/saves/saveManager';
import { MemorySaveStore } from '../src/modern/saves/saveStore';
import { evaluateAchievements, type AchievementStore } from '../src/modern/progress/achievements';
import { GOAL_RULES, stepGoals } from '../src/modern/sim/goals';
import { MODERN_SAVE_KEY, ModernGame } from '../src/modern/sim/modernGame';
import { ROAD_CODE_TO_TYPE, TERRAIN_FOREST, TERRAIN_GRASS } from '../src/modern/sim/types';
import { minimapSignature } from '../src/modern/render/minimap';
import { advanceTutorial, newTutorial, observeCity } from '../src/modern/tutorial/tutorial';
import { addViaductDistrict, buildCity, line, rect, type FixtureCity } from './modernCityFixture';

/** Taksi, kirli su, yangın, dönel kavşak ve viyadük içeren, birkaç ay yaşamış şehir. */
let base: { json: string; ax: number; ay: number };
beforeAll(() => {
  const c: FixtureCity = buildCity({ outfallDist: 5 });
  addViaductDistrict(c);
  c.game.stepMonths(4);
  base = { json: c.game.serialize(), ax: c.ax, ay: c.ay };
});

function city(): { game: ModernGame; ax: number; ay: number } {
  return { game: ModernGame.fromJSON(base.json), ax: base.ax, ay: base.ay };
}
const house = (g: ModernGame, ax: number, ay: number) =>
  g.state.buildings.find((b) => b.zone === 'res_low' && b.construction >= 1 && b.x < ax && b.y >= ay + 7 && b.y < ay + 12)!;

const cityFields = (g: ModernGame): Record<string, unknown> => JSON.parse(g.serialize());

describe('yineleme yeni sistemlerle', () => {
  it('ormandan geçen yol: geri alınca ağaçlar döner, yineleyince yeniden kesilir', () => {
    const { game, ax, ay } = city();
    const g = game.state.grid;
    const path = line(ax - 10, ay + 30, ax + 10, ay + 30);
    for (const c of path) g.terrain[c.y * g.w + c.x] = TERRAIN_FOREST;
    const terrain = () => path.map((c) => g.terrain[c.y * g.w + c.x]);
    expect(game.placeRoadCells(path, 'road_2l').ok).toBe(true);
    expect(new Set(terrain())).toEqual(new Set([TERRAIN_GRASS]));
    const done = cityFields(game);
    expect(game.undoLastAction().ok).toBe(true);
    expect(new Set(terrain())).toEqual(new Set([TERRAIN_FOREST]));
    expect(game.redoLastAction().ok).toBe(true);
    expect(cityFields(game)).toEqual(done);
  });

  it('yangın, kirli su ve taksi varken geri al → yinele şehri aynen geri getirir', () => {
    const { game, ax, ay } = city();
    expect(game.state.taxi?.fleet).toBeGreaterThan(0);
    expect(game.state.waterQuality).toBeDefined();
    expect(game.startIncident('fire', house(game, ax, ay).id)).toBe(true);
    game.stepDays(2);
    // Su/atık tüketim rakamı gün içinde sakin sayısının gerisinde kalabilir; ilk geri alma onu tazeler
    game.placeRoadCells(line(ax - 12, ay + 31, ax + 12, ay + 31), 'road_2l');
    game.undoLastAction();
    for (const run of [
      () => game.placeRoadCells(line(ax - 12, ay + 28, ax + 12, ay + 28), 'road_2l'),
      () => game.paintZoneCells(rect(ax - 11, ay + 7, ax - 1, ay + 11), 'none'),
      () => game.placePipeLine(line(ax - 12, ay + 28, ax + 12, ay + 28)),
    ]) {
      expect(run().ok).toBe(true);
      const done = cityFields(game);
      expect(game.undoLastAction().ok).toBe(true);
      expect(game.redoLastAction().ok).toBe(true);
      expect(cityFields(game)).toEqual(done);
    }
  });

  it('olay kapandıktan sonra geri getirilen binada yangın uyarısı takılı kalmaz', () => {
    const { game, ax, ay } = city();
    const b = house(game, ax, ay);
    game.startIncident('fire', b.id);
    // Aynı gün geri alınırsa yangın sürer
    game.paintZoneCells(rect(ax - 11, ay + 7, ax - 1, ay + 11), 'none');
    game.undoLastAction();
    expect(game.state.buildings.find((o) => o.id === b.id)!.alerts).toContain('fire');
    // Bina yokken gün geçerse olay kapanır; geri gelen bina yanmıyordur
    game.redoLastAction();
    game.stepDays(2);
    expect(game.state.emergencies!.incidents.some((i) => i.buildingId === b.id)).toBe(false);
    game.undoLastAction();
    const back = game.state.buildings.find((o) => o.id === b.id);
    expect(back).toBeDefined();
    expect(back!.alerts).not.toContain('fire');
  });

  it('ekip yoldayken geçtiği yol geri alınıp yinelenince şehir çalışmayı sürdürür', () => {
    const { game, ax, ay } = city();
    game.placeRoadCells(line(ax - 6, ay + 6, ax - 6, ay + 12), 'road_2l');
    game.startIncident('fire', house(game, ax, ay).id);
    game.stepDays(1);
    game.undoLastAction();
    game.stepDays(1);
    game.redoLastAction();
    game.stepDays(60);
    const g = game.state.grid;
    for (const i of game.state.emergencies!.incidents) {
      for (const idx of i.unit?.path ?? []) expect(ROAD_CODE_TO_TYPE[g.road[idx]]).toBeTruthy();
    }
    expect(ModernGame.fromJSON(game.serialize()).serialize()).toBe(game.serialize());
  });

  it('dokunmatikte yarıda bırakılan arazi darbesi yinelenemez', () => {
    const { game, ax, ay } = city();
    const before = [...game.state.grid.height];
    game.terraformBrush({ mode: 'raise', x: ax + 4, y: ay + 34, size: 5, strength: 2, strokeId: 9 });
    expect(game.cancelLastStroke(8)).toBe(false);
    expect(game.cancelLastStroke(9)).toBe(true);
    expect([...game.state.grid.height]).toEqual(before);
    expect(game.canRedo()).toBe(false);
  });
});

describe('hedef ve öğretici ilerlemesi kayıt yöneticisinde', () => {
  const manager = (ls: Map<string, string> = new Map()) =>
    new SaveManager({
      session: 't',
      openStore: async () => new MemorySaveStore(),
      aliveSessions: async () => new Set(['t']),
      localStorage: {
        get length() {
          return ls.size;
        },
        key: (i: number) => [...ls.keys()][i] ?? null,
        getItem: (k: string) => ls.get(k) ?? null,
        setItem: (k: string, v: string) => void ls.set(k, v),
        removeItem: (k: string) => void ls.delete(k),
        clear: () => ls.clear(),
      },
    });

  function played(): ModernGame {
    const { game } = city();
    game.state.tutorial = { status: 'active', step: 'service', baseRoads: 38 };
    expect(game.state.goals!.active.length).toBeGreaterThan(0);
    // Bir hedefi bitir: ödül bir kez ödenir
    game.state.goals!.active[0] = { family: 'pop', target: 21, reward: 1_234, since: game.state.tick };
    game.stepDay();
    expect(game.state.goals!.done).toContain('pop:21');
    return game;
  }

  it('adlandırılmış, otomatik ve çıkış kaydı, dosya ve eski kaydın taşınması ilerlemeyi korur; ödül yinelenmez', async () => {
    const game = played();
    const m = manager();
    const loaded: ModernGame[] = [];
    loaded.push((await m.load((await m.saveManual(game, 'Elle', null)).id)).game);
    await m.saveAuto(game);
    loaded.push((await m.load(m.list().find((x) => x.kind === 'auto')!.id)).game);
    await m.saveExit(game);
    loaded.push((await m.load(m.list().find((x) => x.kind === 'exit')!.id)).game);
    const file = buildSaveFile({ name: 'Elle', savedAt: 1 }, game.serialize());
    const imported = await readSaveFile({ size: file.length, text: async () => file });
    loaded.push((await m.load((await m.saveManual(imported.game, 'Dosyadan', null, undefined, imported.payload)).id)).game);
    const old = manager(new Map([[MODERN_SAVE_KEY, game.serialize()]]));
    await old.init();
    loaded.push((await old.load(old.newest()!.id)).game);

    const ref = ModernGame.fromJSON(game.serialize());
    ref.stepDays(12);
    for (const g of loaded) {
      expect(g.state.goals).toEqual(game.state.goals);
      expect(g.state.tutorial).toEqual(game.state.tutorial);
      expect(g.state.money).toBe(game.state.money);
      g.stepDays(12);
      expect(g.state.money).toBe(ref.state.money);
      expect(g.state.goals!.done.filter((x) => x === 'pop:21')).toHaveLength(1);
    }
  });

  it('kaydetmek yineleme geçmişini silmez', async () => {
    const { game, ax, ay } = city();
    game.placeRoadCells(line(ax - 12, ay + 28, ax + 12, ay + 28), 'road_2l');
    game.undoLastAction();
    const m = manager();
    await m.saveManual(game, 'Ara', null);
    await m.saveAuto(game);
    expect(game.redoLastAction().ok).toBe(true);
  });
});

describe('diğer kesişimler', () => {
  it('kirli su hedefi bir kez ödenir; yeni sistemlerin başarımları bir kez kazanılır', () => {
    const { game } = city();
    const s = game.state;
    const homes = s.buildings.filter((b) => b.zone !== 'none' && b.construction >= 1).slice(0, 4);
    for (const b of s.buildings) b.alerts = b.alerts.filter((a) => a !== 'dirty_water');
    for (const b of homes) b.alerts.push('dirty_water');
    expect(GOAL_RULES.cleanWater.offer(s)).toBe(1);
    s.goals = { active: [{ family: 'cleanWater', target: 1, reward: 900, since: s.tick }], done: [], swapped: [] };
    const paid = () => {
      const m = s.money;
      stepGoals(s, false);
      return s.money - m;
    };
    s.tick = s.tick - (s.tick % 10) + 1; // yeni hedef seçilmeyen gün
    expect(paid()).toBe(0);
    for (const b of homes) b.alerts = [];
    expect(paid()).toBe(900);
    expect(paid()).toBe(0);
    // Sorun yinelense bile aynı hedef yeniden verilmez
    for (const b of homes) b.alerts.push('dirty_water');
    for (let d = 0; d < 40; d++) {
      s.tick++;
      stepGoals(s, false);
    }
    expect(s.goals.active.some((g) => g.family === 'cleanWater')).toBe(false);

    s.options = { ...s.options, unlimitedMoney: false, unlockAll: false, unlockAllTiles: false };
    s.emergencies!.current.extinguished = 10;
    s.taxi!.passengers = 300;
    const st: AchievementStore = { unlocked: [], best: {} };
    const ids = evaluateAchievements(s, st).earned.map((a) => a.id);
    expect(ids).toEqual(expect.arrayContaining(['coolHeads', 'handInTheAir']));
    expect(evaluateAchievements(s, st).earned).toEqual([]);
  });

  it('yangın öğreticiyi geri götürmez ve sonraki adımı engellemez', () => {
    const { game, ax, ay } = city();
    const tut = (game.state.tutorial = newTutorial(game.state, 'active'));
    const go = (drawer = 'none') => {
      while (advanceTutorial(tut, observeCity(game.state, { drawer })));
    };
    go();
    expect(tut.step).toBe('budget');
    for (const b of game.state.buildings.filter((o) => o.zone === 'res_low').slice(0, 3)) game.startIncident('fire', b.id);
    game.stepDays(3);
    go();
    expect(tut.step).toBe('budget');
    go('budget');
    expect(tut.step).toBe('bus');
    expect(game.createTransitLine('bus', [{ x: ax - 10, y: ay + 12 }, { x: ax + 10, y: ay + 12 }]).ok).toBe(true);
    go();
    expect(tut.status).toBe('finished');
  });

  it('mini harita su kirliliği katmanı değişince yenilenir', () => {
    const { game } = city();
    const s0 = minimapSignature(game.state, 'water_pollution');
    game.state.waterQuality!.pol[5] ^= 77;
    expect(minimapSignature(game.state, 'water_pollution')).not.toBe(s0);
  });
});
