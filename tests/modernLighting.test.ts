import { describe, expect, it } from 'vitest';
import {
  FacadeOccluders,
  classifyWindowUse,
  computeDayGrade,
  computeLampStrength,
  computeWindowDarkness,
  planStreetLamps,
  windowOccupancy,
  type LampRoadInfo,
  type LampSpot,
} from '../src/modern/render/modernLighting';

const channel = (c: number, shift: number) => (c >> shift) & 255;

describe('modern gece aydınlatması', () => {
  it('gün içi derecelendirme: öğlen nötr, gece lacivert, gün batımı sıcak', () => {
    expect(computeDayGrade(12)).toBe(0xffffff);
    const night = computeDayGrade(23.5);
    expect(channel(night, 0)).toBeGreaterThan(channel(night, 16)); // mavi > kırmızı
    expect(channel(night, 16)).toBeLessThan(120);
    const dusk = computeDayGrade(18.9);
    expect(channel(dusk, 16)).toBeGreaterThan(channel(dusk, 0)); // kırmızı > mavi
    // Yumuşak geçiş: 10 dakikalık adımlarda kanal sıçraması küçük
    for (let h = 0; h < 24; h += 1 / 6) {
      const a = computeDayGrade(h);
      const b = computeDayGrade(h + 1 / 6);
      for (const sh of [0, 8, 16]) {
        expect(Math.abs(channel(a, sh) - channel(b, sh))).toBeLessThan(40);
      }
    }
  });

  it('pencere ve lamba rampaları gündüz kapalı, gece açık', () => {
    expect(computeWindowDarkness(13)).toBe(0);
    expect(computeWindowDarkness(23)).toBe(1);
    expect(computeWindowDarkness(18.5)).toBeGreaterThan(0);
    expect(computeWindowDarkness(18.5)).toBeLessThan(1);
    expect(computeLampStrength(12)).toBe(0);
    expect(computeLampStrength(2)).toBe(1);
  });

  it('gece yarısı ofisler çoğunlukla karanlık, ticaret akşam parlak', () => {
    expect(windowOccupancy('office', 0.5, false)).toBeLessThan(0.15);
    expect(windowOccupancy('res', 0.5, false)).toBeGreaterThan(windowOccupancy('office', 0.5, false));
    expect(windowOccupancy('com', 20, false)).toBeGreaterThan(0.85);
    expect(windowOccupancy('com', 1, true)).toBeGreaterThan(windowOccupancy('com', 1, false));
    expect(classifyWindowUse('none', 'wind_turbine')).toBe('none');
    expect(classifyWindowUse('none', 'hospital')).toBe('civic24');
    expect(classifyWindowUse('office', 'zone_office')).toBe('office');
  });

  it('düz yolda düzenli aralıklı, geniş yolda iki taraflı lamba yerleştirir', () => {
    const w = 20;
    const h = 5;
    const road = new Uint8Array(w * h);
    for (let x = 0; x < w; x++) road[2 * w + x] = 1;
    const narrow: LampRoadInfo = { edge: 0.4, bothSides: false, median: false, highway: false };
    const out: LampSpot[] = [];
    const n = planStreetLamps(road, undefined, w, h, 0, w - 1, 0, h - 1, () => narrow, out, 100);
    expect(n).toBe(10);
    for (let i = 0; i < n; i++) {
      expect(Math.abs(out[i].gy - 2.5)).toBeCloseTo(0.4, 5);
      expect(out[i].cellX % 2).toBe(0);
    }
    const wide: LampRoadInfo = { edge: 0.44, bothSides: true, median: false, highway: false };
    const n2 = planStreetLamps(road, undefined, w, h, 0, w - 1, 0, h - 1, () => wide, out, 100);
    expect(n2).toBe(20);
    // Bütçe sınırı
    expect(planStreetLamps(road, undefined, w, h, 0, w - 1, 0, h - 1, () => wide, out, 7)).toBe(7);
  });

  it('örtücü ızgarası yalnızca öndeki binanın silüetinin arkasını kapatır', () => {
    const occ = new FacadeOccluders();
    occ.add(10, 0, 100, 30, 30, 20, 0.5);
    expect(occ.isOccluded(0, 70, 5)).toBe(true); // arkada, silüet içinde
    expect(occ.isOccluded(0, 70, 12)).toBe(false); // daha önde çizilen ışık
    expect(occ.isOccluded(200, 70, 5)).toBe(false); // silüet dışında
  });
});
