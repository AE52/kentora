import { describe, expect, it } from 'vitest';
import { DECK_CAP_RATIO, isolatedParapetHalf, parapetSpan } from '../src/modern/render/parapetEnds';

describe('viyadük korkuluğunun uçları', () => {
  it('iki yanı bağlı karoda korkuluk kenardan kenara sürer', () => {
    expect(parapetSpan(10, 14, 12)).toEqual({ t0: 0, t1: 1, lift0: 10, lift1: 14 });
  });

  it('boşta biten uçta karo ortasındaki tabliye sonunda biter', () => {
    expect(parapetSpan(10, null, 12)).toEqual({ t0: 0, t1: 0.5, lift0: 10, lift1: 12 });
    expect(parapetSpan(null, 14, 12)).toEqual({ t0: 0.5, t1: 1, lift0: 12, lift1: 14 });
  });

  it('sıfır yükseltili kenar da bağlı sayılır (rampanın zemine indiği uç)', () => {
    expect(parapetSpan(0, null, 6)).toEqual({ t0: 0, t1: 0.5, lift0: 0, lift1: 6 });
  });

  it('tek başına duran karoda korkuluğun köşesi yuvarlak tabliyenin içinde kalır', () => {
    for (const r of [0.3, 0.42, 0.48]) {
      const e = isolatedParapetHalf(r);
      expect(Math.hypot(e, e)).toBeLessThanOrEqual(r * DECK_CAP_RATIO + 1e-9);
      expect(e).toBeGreaterThan(0.1);
    }
  });
});
