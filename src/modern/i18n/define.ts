// Kentora — dil sözlüğü tanım yardımcıları (bağımlılıksız; döngüsel içe aktarmayı önlemek için ayrı dosya).

export type Lang = 'tr' | 'en';
export const LANGS: readonly Lang[] = ['tr', 'en'];

/** Bir sözlük girdisi: [Türkçe, İngilizce]. */
export type StringPair = readonly [tr: string, en: string];
export type StringTable = Readonly<Record<string, StringPair>>;

/** Sözlük dosyalarında tip denetimi için kimlik fonksiyonu. */
export function defineStrings<T extends Record<string, StringPair>>(table: T): T {
  return table;
}
