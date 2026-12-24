import { describe, expect, it } from 'vitest';
import { hasKey } from '../src/modern/i18n/i18n';
import { ModernGame } from '../src/modern/sim/modernGame';
import {
  advanceTutorial,
  describeStep,
  isStepDone,
  newTutorial,
  observeCity,
  readTutorial,
  TUTORIAL_STEPS,
  type ModernTutorialState,
  type TutorialUi,
} from '../src/modern/tutorial/tutorial';

const UI: TutorialUi = { category: null, tool: 'inspect', toolItem: null, drawer: 'none', transitStops: 0 };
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

function start() {
  const game = ModernGame.create('marmar_koyu', 11, { startMoney: 70_000 });
  game.state.tutorial = newTutorial(game.state, 'active');
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  const tut = game.state.tutorial;
  const check = (drawer = 'none') => advanceTutorial(tut, observeCity(game.state, { drawer }));
  const view = (ui: Partial<TutorialUi> = {}) =>
    describeStep(tut, observeCity(game.state, { drawer: 'none' }), { ...UI, ...ui });
  const near = (id: string) => {
    for (let r = 2; r < 40; r++) {
      for (let y = ay + 6 - r; y <= ay + 6 + r; y++) {
        for (let x = ax - r; x <= ax + r; x++) if (game.canPlaceBuilding(id, x, y).ok) return { x, y };
      }
    }
    throw new Error(id);
  };
  return { game, tut, ax, ay, check, view, near };
}

describe('öğretici', () => {
  it('haritayla gelen yollar yol adımını geçirmez', () => {
    const { check, tut } = start();
    expect(check()).toBe(false);
    expect(tut.step).toBe('road');
  });

  it('her adım yalnız iş gerçekten yapılınca ilerler', () => {
    const { game, tut, ax, ay, check, view, near } = start();
    expect(view().target).toBe('cat:roads');
    expect(view({ category: 'roads', tool: 'road' }).target).toBeNull();
    expect(game.placeRoadCells(line(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l').ok).toBe(true);
    game.placeRoadCells(line(ax, ay, ax, ay + 6), 'road_2l');
    expect(check()).toBe(true);
    expect(tut.step).toBe('zone');
    expect(check()).toBe(false);
    game.paintZoneCells(rect(ax - 11, ay + 7, ax - 1, ay + 9), 'res_low');
    game.paintZoneCells(rect(ax + 1, ay + 7, ax + 11, ay + 9), 'res_low');
    expect(check()).toBe(true);

    // Türbin uzağa kurulursa elektrik ulaşmaz: adım bekler ve hat çekmeyi söyler
    expect(view().text).toBe('power.text');
    const far = rect(ax - 40, ay - 40, ax + 40, ay + 40).find(
      (p) => Math.max(Math.abs(p.x - ax), Math.abs(p.y - ay - 6)) > 25 && game.canPlaceBuilding('wind_turbine', p.x, p.y).ok,
    )!;
    expect(game.placeBuilding('wind_turbine', far.x, far.y).ok).toBe(true);
    if (!check()) expect(view().text).toBe('power.connect');
    const wind = near('wind_turbine');
    game.placeBuilding('wind_turbine', wind.x, wind.y);
    game.placePowerLine(line(wind.x, wind.y, ax, ay + 6));
    game.stepDays(1);
    check();
    expect(tut.step).toBe('water');

    expect(view().text).toBe('water.text');
    const tower = near('water_tower');
    expect(game.placeBuilding('water_tower', tower.x, tower.y).ok).toBe(true);
    game.placePowerLine(line(tower.x, tower.y, ax, ay + 6));
    expect(check()).toBe(false);
    expect(view().text).toBe('water.pipe');
    game.placePipeLine(line(tower.x, tower.y, ax, ay + 6));
    game.placePipeLine(line(ax - 12, ay + 6, ax + 12, ay + 6));
    expect(check()).toBe(true);

    expect(tut.step).toBe('sewage');
    expect(check()).toBe(false);
    const plant = near('sewage_treatment_small');
    game.placeBuilding('sewage_treatment_small', plant.x, plant.y);
    game.placePowerLine(line(plant.x, plant.y, ax, ay + 6));
    game.placePipeLine(line(plant.x, plant.y, ax, ay + 6));
    expect(check()).toBe(true);

    expect(tut.step).toBe('residents');
    game.setSpeed(0);
    expect(view().text).toBe('residents.paused');
    game.setSpeed(1);
    game.stepDays(40);
    expect(check()).toBe(true);

    expect(tut.step).toBe('budget');
    expect(check()).toBe(false);
    expect(check('budget')).toBe(true);

    expect(tut.step).toBe('service');
    const clinic = near('clinic');
    expect(game.placeBuilding('clinic', clinic.x, clinic.y).ok).toBe(true);
    game.placePipeLine(line(clinic.x, clinic.y, ax, ay + 6));
    game.placePowerLine(line(clinic.x, clinic.y, ax, ay + 6));
    expect(check()).toBe(true);

    expect(tut.step).toBe('grow');
    game.stepMonths(8);
    expect(game.state.pop).toBeGreaterThanOrEqual(100);
    expect(check()).toBe(true);

    // Otobüs hattı depo istemez
    expect(tut.step).toBe('bus');
    // Büyüyen kasabanın elektriği sınırda: önce yeni türbin istenir, kurulunca hat adımına dönülür
    expect(view({ category: 'transit' }).aside).toBe('morePower');
    for (let i = 0; i < 4 && view().aside; i++) {
      const extra = near('wind_turbine');
      expect(game.placeBuilding('wind_turbine', extra.x, extra.y).ok).toBe(true);
      game.placePowerLine(line(extra.x, extra.y, ax, ay + 6));
    }
    expect(view({ category: 'transit' }).target).toBe('line:bus');
    const res = game.createTransitLine('bus', [{ x: ax - 8, y: ay + 6 }, { x: ax + 8, y: ay + 6 }]);
    expect(res.ok).toBe(true);
    expect(check()).toBe(true);
    expect(tut.status).toBe('finished');
    expect(check()).toBe(false);
  });

  it('ihtiyaç üretime yaklaşınca, açık başlamadan ikinci türbini ister; o kurulmadan bitmez', () => {
    const { game, tut, ax, ay, check, view, near } = start();
    game.placeRoadCells(line(ax, ay, ax, ay + 10), 'road_2l');
    game.placeRoadCells(line(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l');
    game.placePipeLine(line(ax - 12, ay + 6, ax + 12, ay + 6));
    game.paintZoneCells(rect(ax - 11, ay + 7, ax - 1, ay + 9), 'res_low');
    game.paintZoneCells(rect(ax + 1, ay + 7, ax + 11, ay + 9), 'res_low');
    const place = (id: string) => {
      const p = near(id);
      expect(game.placeBuilding(id, p.x, p.y).ok).toBe(true);
      game.placePowerLine(line(p.x, p.y, ax, ay + 6));
      game.placePipeLine(line(p.x, p.y, ax, ay + 6));
    };
    for (const id of ['wind_turbine', 'water_tower', 'sewage_treatment_small']) place(id);
    tut.step = 'grow';
    expect(view().text).toBe('grow.text');
    let warned = -1;
    for (let d = 0; d < 40 && warned < 0; d++) {
      game.stepDay();
      if (view().text === 'morePower.text') warned = d;
    }
    expect(warned).toBeGreaterThanOrEqual(0);
    // Uyarı geldiğinde henüz kesinti yok ve oyuncunun parası yetiyor
    expect(game.state.powerUseMW).toBeLessThanOrEqual(game.state.powerProdMW);
    expect(view().target).toBe('cat:power');
    expect(view().cost).toBeLessThan(game.state.money);
    game.stepDays(20);
    tut.step = 'bus';
    expect(game.createTransitLine('bus', [{ x: ax - 8, y: ay + 6 }, { x: ax + 8, y: ay + 6 }]).ok).toBe(true);
    expect(check()).toBe(false);
    expect(['morePower.text', 'grow.power']).toContain(view().text);
    expect(view().aside).toBe('morePower');
    // Hızlı oynatmada kasaba bu adımlarda da büyür: uyarı hiçbirinde atlanmaz
    game.setSpeed(3);
    for (const step of ['residents', 'budget', 'service', 'grow'] as const) {
      expect(describeStep({ ...tut, step }, observeCity(game.state, { drawer: 'none' }), UI).aside, step).toBe('morePower');
    }
    // Başlanmış hat çizimi bölünmez
    expect(view({ category: 'transit', tool: 'transit_line', toolItem: 'bus', transitStops: 1 }).text).toBe('bus.stops');
    place('wind_turbine');
    expect(check()).toBe(true);
    expect(tut.status).toBe('finished');
    game.stepMonths(2);
    expect(game.state.powerUseMW).toBeLessThanOrEqual(game.state.powerProdMW);
  });

  it('kapatılan ya da henüz kabul edilmeyen öğretici ilerlemez', () => {
    const { game, tut, ax, ay, check } = start();
    game.placeRoadCells(line(ax - 12, ay + 6, ax + 12, ay + 6), 'road_2l');
    for (const status of ['offered', 'skipped', 'done'] as const) {
      tut.status = status;
      expect(check()).toBe(false);
    }
  });

  it('ilerleme kayıtla taşınır; eski ve bozuk kayıtlar yüklenir', () => {
    const { game, tut } = start();
    tut.step = 'sewage';
    expect(ModernGame.fromJSON(game.serialize()).state.tutorial).toEqual(tut);
    const raw = JSON.parse(game.serialize());
    delete raw.tutorial;
    expect(ModernGame.fromJSON(JSON.stringify(raw)).state.tutorial).toBeUndefined();
    raw.tutorial = { status: 'active', step: 'bilinmeyen' };
    expect(ModernGame.fromJSON(JSON.stringify(raw)).state.tutorial).toBeUndefined();
    expect(readTutorial('x')).toBeUndefined();
  });

  it('her adımın başlık, metin ve neden yazısı var', () => {
    const { game } = start();
    const o = observeCity(game.state, { drawer: 'none' });
    for (const step of TUTORIAL_STEPS) {
      const tut: ModernTutorialState = { status: 'active', step, baseRoads: 0 };
      expect(hasKey(`tut.${step}.title`) && hasKey(`tut.${step}.why`), step).toBe(true);
      const variants = [
        o,
        { ...o, powerPlants: 1, waterSources: 1, sewagePlants: 1, services: 1, running: true },
        { ...o, waterSources: 1, waterSourcesPowered: 1, sewagePlants: 1, sewagePlantsPowered: 1, running: true, powerShort: true },
        { ...o, waterShort: true },
        { ...o, powerTight: true },
        { ...o, sewageShort: true },
        { ...o, running: false },
      ];
      for (const v of variants) {
        for (const ui of [UI, { ...UI, tool: 'transit_line', toolItem: 'bus' }, { ...UI, tool: 'transit_line', toolItem: 'bus', transitStops: 2 }]) {
          expect(hasKey(`tut.${describeStep(tut, v, ui).text}`), describeStep(tut, v, ui).text).toBe(true);
          const { aside } = describeStep(tut, v, ui);
          if (aside) expect(hasKey(`tut.${aside}.title`) && hasKey(`tut.${aside}.why`), aside).toBe(true);
        }
      }
      expect(typeof isStepDone(step, o, tut)).toBe('boolean');
    }
  });
});
