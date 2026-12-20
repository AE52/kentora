// Kentora — katalog (yol, imar, bina, kilometre taşı, kredi, politika, uzmanlaşma, harita) metinleri.
// Anahtar biçimi: `cat.<tür>.<id>.<alan>`; Türkçe metinler doğrudan sim/catalog.ts'den üretilir.

import { ref, t, type TRef } from './i18n';

export type CatKind = 'road' | 'zone' | 'bld' | 'ms' | 'loan' | 'policy' | 'spec' | 'map';

export function catKey(kind: CatKind, id: string | number, field = 'name'): string {
  return `cat.${kind}.${id}.${field}`;
}

/** Katalog öğesinin etkin dildeki metni (ör. `catText('bld', 'wind_turbine')` → "Wind Turbine"). */
export function catText(kind: CatKind, id: string | number, field = 'name'): string {
  return t(catKey(kind, id, field));
}

/** Mesaj parametresi olarak kullanılacak katalog metni başvurusu. */
export function catRef(kind: CatKind, id: string | number, field = 'name'): TRef {
  return ref(catKey(kind, id, field));
}

/** Harita zorluk etiketi ('Kolay' | 'Orta' | 'Zor'). */
export function difficultyText(d: string): string {
  return t(`cat.difficulty.${d}`);
}
