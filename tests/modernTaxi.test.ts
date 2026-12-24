import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';
import { recomputeTrafficStats } from '../src/modern/sim/networks';
import { TAXI_FARE, TAXI_MAX_CAR_CUT, recomputeTaxi, sampleTaxiTrip, taxiDemand, transitAccessAt } from '../src/modern/sim/taxi';
import { buildCity } from './modernCityFixture';

const DEPOT = { id: 'taxi_depot' as const, dx: 7, dy: -3 };

function twins(days: number): { without: ModernGame; withTaxi: ModernGame } {
  const without = buildCity().game;
  const withTaxi = buildCity({ buildings: [DEPOT] }).game;
  without.stepDays(days);
  withTaxi.stepDays(days);
  return { without, withTaxi };
}

describe('taksi hizmeti', () => {
  it('durak yoksa taksi yok; durak kurulunca yolcu ve gelir oluşur, özel araç azalır', () => {
    const { without, withTaxi } = twins(240);
    expect(without.state.taxi).toBeUndefined();
    const tx = withTaxi.state.taxi!;
    expect(tx.fleet).toBe(10);
    expect(tx.passengers).toBeGreaterThan(50);
    expect(tx.fares).toBe(Math.round(tx.passengers * TAXI_FARE));
    expect(tx.upkeep).toBeGreaterThan(tx.fleetCost);
    expect(tx.history.length).toBeGreaterThan(5);
    expect(tx.carCut).toBeGreaterThan(0);
    expect(tx.carCut).toBeLessThanOrEqual(TAXI_MAX_CAR_CUT);
    const s = withTaxi.state;
    recomputeTrafficStats(s);
    const cars = s.trafficStats!.activeCars;
    const cut = tx.carCut;
    tx.carCut = 0;
    recomputeTrafficStats(s);
    expect(cars).toBeLessThan(s.trafficStats!.activeCars);
    expect(cars).toBeGreaterThan(s.trafficStats!.activeCars * (1 - cut) - 2);
  });

  it('ücret ve filo gideri aylık bütçeye girer', () => {
    const g = buildCity({ buildings: [DEPOT] }).game;
    g.stepDays(240);
    // Şebekenin yeniden hesaplanmadığı bir ay sonunun arifesine gel
    while (g.state.date.d !== 30 || (g.state.date.m % 12) % 3 === 0) g.stepDay();
    const off = ModernGame.fromJSON(g.serialize());
    off.state.buildings.find((b) => b.defId === 'taxi_depot')!.watered = false;
    const m = g.state.date.m;
    g.stepDay();
    off.stepDay();
    expect(g.state.date.m).not.toBe(m);
    const tx = g.state.taxi!;
    expect(off.state.taxi!.fares).toBe(0);
    expect(tx.fares).toBeGreaterThan(0);
    expect(Math.abs(g.state.lastMonthlyIncome - off.state.lastMonthlyIncome - tx.fares)).toBeLessThanOrEqual(1);
    expect(Math.abs(g.state.lastMonthlyExpense - off.state.lastMonthlyExpense - tx.fleetCost)).toBeLessThanOrEqual(1);
  });

  it('toplu taşıma durağının dibindeki binadan daha az talep gelir; elektriksiz durak çalışmaz', () => {
    const g = buildCity({ buildings: [DEPOT] }).game;
    g.stepDays(200);
    const s = g.state;
    const b = s.buildings.find((o) => o.zone === 'res_low' && o.occupants > 5)!;
    const before = taxiDemand(s, b);
    s.transitLines.push({
      id: 99, name: 'T', kind: 'bus', color: '#fff', vehicleCount: 2, monthlyRidership: 100, ticketRevenue: 0, upkeep: 0,
      stops: [{ x: b.x, y: b.y }, { x: b.x + 1, y: b.y }],
    });
    expect(transitAccessAt(s, b.x, b.y)).toBe(1);
    expect(taxiDemand(s, b)).toBeCloseTo(before * 0.2, 5);
    s.transitLines.pop();

    s.buildings.find((o) => o.defId === 'taxi_depot')!.powered = false;
    recomputeTaxi(s);
    expect(s.taxi!.fleet).toBe(0);
    expect(s.taxi!.passengers).toBe(0);
    expect(s.taxi!.fares).toBe(0);
  });

  it('sefer rotası duraktan çıkar, yolcuyu alıp bırakır ve durağa döner; hep yol üstündedir', () => {
    const g = buildCity({ buildings: [DEPOT] }).game;
    g.stepDays(120);
    const depot = g.state.buildings.find((b) => b.defId === 'taxi_depot')!;
    let found = 0;
    for (let n = 0; n < 6; n++) {
      const trip = sampleTaxiTrip(g.state, depot.id, n);
      if (!trip) continue;
      found++;
      expect(trip.path[0]).toEqual(trip.path[trip.path.length - 1]);
      expect(trip.pickupIdx).toBeLessThan(trip.dropIdx);
      expect(trip.dropIdx).toBeLessThan(trip.path.length);
      for (let i = 0; i < trip.path.length; i++) {
        const c = trip.path[i];
        expect(g.state.grid.road[c.y * g.state.grid.w + c.x]).toBeGreaterThan(0);
        if (i > 0) expect(Math.abs(c.x - trip.path[i - 1].x) + Math.abs(c.y - trip.path[i - 1].y)).toBe(1);
      }
      expect(sampleTaxiTrip(g.state, depot.id, n)).toEqual(trip);
    }
    expect(found).toBeGreaterThan(2);
  });

  it('kaydet/yükle: taksi durumu korunur, eski kayıt açılır, durak yıkılınca taksi biter', () => {
    const c = buildCity({ buildings: [DEPOT] });
    const g = c.game;
    g.stepDays(150);
    const copy = ModernGame.fromJSON(g.serialize());
    expect(copy.state.taxi).toEqual(g.state.taxi);
    g.stepDays(40);
    copy.stepDays(40);
    expect(copy.state.taxi).toEqual(g.state.taxi);
    expect(copy.state.money).toBe(g.state.money);
    const raw = JSON.parse(g.serialize()) as Record<string, unknown>;
    delete raw.taxi;
    const old = ModernGame.fromJSON(JSON.stringify(raw));
    old.stepDays(35);
    expect(old.state.taxi!.passengers).toBeGreaterThan(0);

    const d = g.state.buildings.find((b) => b.defId === 'taxi_depot')!;
    g.bulldozeCells([{ x: d.x, y: d.y }]);
    g.stepDays(35);
    expect(g.state.taxi?.passengers ?? 0).toBe(0);
    expect(g.state.taxi?.fleet ?? 0).toBe(0);
  });
});
