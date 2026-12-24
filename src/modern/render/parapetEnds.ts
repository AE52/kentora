// Kentora — Viyadük korkuluğunun, tabliyenin bittiği yerde bitmesi (Pixi'siz, saf geometri).
//
// Tabliyenin kolu yalnızca bağlı komşuya doğru karo kenarına kadar uzanır; bağlantısız uçta karo
// ortasında yuvarlak başlıkla biter. Korkuluk da aynı aralığı izler, karonun boş yarısına taşmaz.

/** Karo içinde korkuluğun aralığı (0: ilk kenar, 1: karşı kenar) ve uçlardaki tabliye yükseltisi. */
export interface ParapetSpan {
  t0: number;
  t1: number;
  lift0: number;
  lift1: number;
}

/** Tabliyenin yuvarlak başlığının yarıçapı, yol yarı genişliğine oranla. */
export const DECK_CAP_RATIO = 0.76;

/**
 * Düz viyadük karosunda korkuluk aralığı. `edge0/edge1`: bağlı komşuyla ortak kenardaki yükselti,
 * komşu yoksa null; `self`: karo ortasındaki yükselti.
 */
export function parapetSpan(edge0: number | null, edge1: number | null, self: number): ParapetSpan {
  return {
    t0: edge0 === null ? 0.5 : 0,
    t1: edge1 === null ? 0.5 : 1,
    lift0: edge0 ?? self,
    lift1: edge1 ?? self,
  };
}

/** Bağlantısı olmayan tek viyadük karosunda yuvarlak tabliyeye sığan kare korkuluğun yarı kenarı. */
export function isolatedParapetHalf(half: number): number {
  return half * DECK_CAP_RATIO * Math.SQRT1_2;
}
