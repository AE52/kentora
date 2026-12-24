import { describe, expect, it } from 'vitest';
import { EmergencyNotices } from '../src/modern/emergencyNotices';
import {
  CRIME_WINDOW_DAYS,
  EMERGENCY_GRACE_DAYS,
  RUIN_DAYS,
  buildingCrimeRisk,
  buildingFireRisk,
  emergencyTotals,
  ruinCellSet,
  stationUnitCount,
  unitPathPos,
} from '../src/modern/sim/emergencies';
import { ModernGame } from '../src/modern/sim/modernGame';
import type { ModernBuilding } from '../src/modern/sim/types';
import { buildCity, line, rect } from './modernCityFixture';

/** Yola komşu, tamamlanmış imar binası. */
function pickBuilding(g: ModernGame, pred: (b: ModernBuilding) => boolean = () => true): ModernBuilding {
  const b = g.state.buildings.find((o) => o.zone !== 'none' && o.construction >= 1 && pred(o));
  if (!b) throw new Error('bina yok');
  return b;
}

function grownCity(safety: boolean): ReturnType<typeof buildCity> {
  const c = buildCity({ safety });
  c.game.stepDays(90);
  return c;
}

describe('yangın ve suç olayları', () => {
  it('yeni şehirde ilk aylarda olay çıkmaz, sonra çıkar', () => {
    const { game: g } = buildCity({ safety: true });
    g.stepDays(EMERGENCY_GRACE_DAYS);
    const em = g.state.emergencies!;
    expect(em.current.fires + em.current.crimes + em.history.reduce((n, m) => n + m.fires + m.crimes, 0)).toBe(0);
    g.stepDays(720);
    const y = emergencyTotals(em, 24);
    expect(y.fires).toBeGreaterThan(1);
    expect(y.crimes).toBeGreaterThan(1);
    // Can sıkacak kadar sık olmasın
    expect(y.fires + y.crimes).toBeLessThan(100);
  });

  it('itfaiye yolu izleyerek gelir, yangını yıkımdan önce söndürür ve üsse döner', () => {
    const { game: g } = grownCity(true);
    const b = pickBuilding(g);
    expect(g.startIncident('fire', b.id)).toBe(true);
    g.stepDay();
    const inc = g.state.emergencies!.incidents[0];
    expect(inc.phase).toBe('enroute');
    const { grid } = g.state;
    const path = inc.unit!.path;
    for (let i = 0; i < path.length; i++) {
      expect(grid.road[path[i]]).toBeGreaterThan(0);
      if (i > 0) {
        const dx = Math.abs((path[i] % grid.w) - (path[i - 1] % grid.w));
        const dy = Math.abs(Math.floor(path[i] / grid.w) - Math.floor(path[i - 1] / grid.w));
        expect(dx + dy).toBe(1);
      }
    }
    expect(unitPathPos(inc.unit!, inc.unit!.departTick)).toBe(0);
    let returned = false;
    for (let d = 0; d < 40 && g.state.emergencies!.incidents.some((i) => i.id === inc.id); d++) g.stepDay();
    returned = g.state.emergencies!.returning.some((r) => r.kind === 'fire');
    const res = g.state.emergencies!.recent.find((r) => r.id === inc.id)!;
    expect(res.outcome).toBe('extinguished');
    expect(returned).toBe(true);
    expect(g.state.buildings.some((o) => o.id === b.id)).toBe(true);
  });

  it('itfaiyesiz şehirde bina yanıp yıkılır, enkaz kalkınca arsa yeniden kullanılabilir', () => {
    const { game: g } = grownCity(false);
    const b = pickBuilding(g);
    g.startIncident('fire', b.id);
    g.stepDay();
    expect(g.state.emergencies!.incidents[0].wait).toBe('no_station');
    expect(b.alerts).toContain('fire');
    for (let d = 0; d < 60 && g.state.buildings.some((o) => o.id === b.id); d++) g.stepDay();
    expect(g.state.buildings.some((o) => o.id === b.id)).toBe(false);
    const cell = b.y * g.state.grid.w + b.x;
    expect(ruinCellSet(g.state)!.has(cell)).toBe(true);
    expect(g.state.grid.zone[cell]).toBeGreaterThan(0);
    g.stepDays(RUIN_DAYS + 1);
    expect(ruinCellSet(g.state)?.has(cell) ?? false).toBe(false);
  });

  it('yolu kesilen binaya ekip ulaşamaz; elektriksiz istasyon ekip çıkarmaz', () => {
    const { game: g, ax, ay } = grownCity(true);
    const b = pickBuilding(g, (o) => o.y > ay + 7);
    // İstasyonların önündeki yolu şehirden kopar
    g.bulldozeCells([...line(ax - 12, ay + 2, ax - 12, ay + 5), ...line(ax, ay + 2, ax, ay + 5), ...line(ax + 12, ay + 1, ax + 12, ay + 5)]);
    g.startIncident('fire', b.id);
    g.stepDay();
    const inc = g.state.emergencies!.incidents[0];
    expect(inc.unit).toBeUndefined();
    expect(['no_road', 'no_power']).toContain(inc.wait);

    const st = g.state.buildings.find((o) => o.defId === 'fire_station')!;
    st.powered = false;
    expect(stationUnitCount(g.state, st)).toBe(0);
    st.powered = true;
    st.watered = true;
    g.state.serviceBudgets.fire = 150;
    expect(stationUnitCount(g.state, st)).toBe(5);
    g.state.serviceBudgets.fire = 50;
    expect(stationUnitCount(g.state, st)).toBe(2);
  });

  it('polis suçu çözer; karakolsuz şehirde fail kaçar, çevrenin arazi değeri ve mutluluğu düşer', () => {
    const a = grownCity(true).game;
    a.startIncident('crime', pickBuilding(a).id);
    a.stepDays(CRIME_WINDOW_DAYS + 1);
    expect(a.state.emergencies!.recent[0].outcome).toBe('solved');

    const g = grownCity(false).game;
    const b = pickBuilding(g);
    const twin = ModernGame.fromJSON(g.serialize());
    g.startIncident('crime', b.id);
    g.stepDays(CRIME_WINDOW_DAYS + 6);
    twin.stepDays(CRIME_WINDOW_DAYS + 6);
    expect(g.state.emergencies!.recent[0].outcome).toBe('escaped');
    expect(g.state.emergencies!.scars).toHaveLength(1);
    const i = b.y * g.state.grid.w + b.x;
    expect(g.state.grid.landValue[i]).toBeLessThan(twin.state.grid.landValue[i]);
    expect(b.happiness).toBeLessThan(twin.state.buildings.find((o) => o.id === b.id)!.happiness);
  });

  it('risk: sanayi konuttan, kapsamasız bölge kapsamalıdan riskli; polis suçu azaltır', () => {
    const g = grownCity(true).game;
    const ind = pickBuilding(g, (b) => b.zone === 'ind');
    const res = pickBuilding(g, (b) => b.zone === 'res_low');
    const i = (b: ModernBuilding): number => (b.y + Math.floor(b.h / 2)) * g.state.grid.w + b.x + Math.floor(b.w / 2);
    g.state.grid.fireCov.fill(0);
    g.state.grid.policeCov.fill(0);
    expect(buildingFireRisk(g.state, ind)).toBeGreaterThan(buildingFireRisk(g.state, res));
    const f0 = buildingFireRisk(g.state, res);
    const c0 = buildingCrimeRisk(g.state, res);
    g.state.grid.fireCov[i(res)] = 200;
    g.state.grid.policeCov[i(res)] = 200;
    expect(buildingFireRisk(g.state, res)).toBeLessThan(f0 * 0.6);
    expect(buildingCrimeRisk(g.state, res)).toBeLessThan(c0 * 0.4);
  });

  it('kaydet/yükle süren olayı korur ve aynı sonuca götürür; eski kayıt açılır', () => {
    const g = grownCity(true).game;
    g.startIncident('fire', pickBuilding(g).id);
    g.startIncident('crime', pickBuilding(g, (b) => b.zone === 'com_low').id);
    g.stepDay();
    const copy = ModernGame.fromJSON(g.serialize());
    expect(copy.state.emergencies).toEqual(g.state.emergencies);
    g.stepDays(45);
    copy.stepDays(45);
    expect(copy.state.emergencies).toEqual(g.state.emergencies);
    expect(copy.state.pop).toBe(g.state.pop);
    expect(copy.state.money).toBe(g.state.money);

    const raw = JSON.parse(g.serialize()) as Record<string, unknown>;
    delete raw.emergencies;
    const old = ModernGame.fromJSON(JSON.stringify(raw));
    old.stepDays(35);
    expect(old.state.emergencies!.incidents).toHaveLength(0);
  });

  it('bildirim listesi: yeni olay bir kez duyurulur, sonuç bir süre ekranda kalır', () => {
    const g = grownCity(true).game;
    const n = new EmergencyNotices();
    n.reset(g.state);
    g.startIncident('crime', pickBuilding(g).id);
    expect(n.sync(g.state, 1000).started).toEqual(['crime']);
    expect(n.sync(g.state, 1100).started).toEqual([]);
    g.stepDays(CRIME_WINDOW_DAYS + 2);
    n.sync(g.state, 2000);
    expect(n.list.find((x) => x.kind === 'crime')?.done).toBe(true);
    n.sync(g.state, 20_000);
    expect(n.list.some((x) => x.done)).toBe(false);
  });

  it('yıkılan binanın olayı kapanır', () => {
    const g = grownCity(true).game;
    const b = pickBuilding(g);
    g.startIncident('fire', b.id);
    g.stepDay();
    g.bulldozeCells(rect(b.x, b.y, b.x + b.w - 1, b.y + b.h - 1));
    g.stepDay();
    expect(g.state.emergencies!.incidents).toHaveLength(0);
  });
});
