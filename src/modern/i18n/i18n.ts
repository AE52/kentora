// Kentora — küçük, bağımlılıksız dil (i18n) katmanı.
//
// - `t(key, params)` etkin dilde metin döndürür; `translate(lang, key, params)` dili açıkça seçer.
// - Yer tutucular: `{name}` → parametre değeri (sayılar etkin dilin yerel ayarıyla biçimlenir,
//   `ref()` ile verilen değerler aynı dilde çevrilir). `{n|one|other}` → n === 1 ise `one`, değilse `other`
//   (yalnız kelimeyi yazar; sayının kendisi için ayrıca `{n}` kullanılır).
// - Simülasyon dil bağımsızdır: mesajları `msg(key, params)` (TMsg) olarak saklar, arayüz `tm()` ile çevirir.
// - Dil seçimi localStorage'da (`kentora.lang`) saklanır; varsayılan tarayıcı dilidir (tr* → tr, diğerleri → en).

import { LANGS, type Lang, type StringPair } from './define';
import { ALL_STRINGS } from './strings';

export type { Lang } from './define';
export { LANGS } from './define';

/** Çevrilecek iç içe anahtar (ör. bir bina adını mesaj parametresi olarak geçirmek için). */
export interface TRef {
  $k: string;
  $p?: TParams;
}
export type TParam = string | number | TRef;
export type TParams = Record<string, TParam>;
/** Kaydedilebilir (JSON) çevrilebilir mesaj. */
export interface TMsg {
  k: string;
  p?: TParams;
}

export const LANG_STORAGE_KEY = 'kentora.lang';

const LOCALES: Record<Lang, string> = { tr: 'tr-TR', en: 'en-US' };

const TABLES: Record<Lang, Map<string, string>> = { tr: new Map(), en: new Map() };
for (const [key, pair] of Object.entries(ALL_STRINGS) as [string, StringPair][]) {
  TABLES.tr.set(key, pair[0]);
  TABLES.en.set(key, pair[1]);
}

function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

function detectLang(): Lang {
  // Tarayıcı dışı (testler, sunucu) ortamda kaynak dil Türkçedir.
  if (typeof window === 'undefined' || typeof document === 'undefined') return 'tr';
  try {
    const saved = window.localStorage?.getItem(LANG_STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* depolama erişimi kapalı olabilir */
  }
  const nav = (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || '';
  return nav.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

let current: Lang = detectLang();
const listeners = new Set<(lang: Lang) => void>();

function applyDocumentLang(): void {
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = current;
}
applyDocumentLang();

export function getLang(): Lang {
  return current;
}

/** Etkin dilin Intl yerel ayarı (ör. 'tr-TR'). */
export function locale(lang: Lang = current): string {
  return LOCALES[lang];
}

export function setLang(lang: Lang): void {
  if (!isLang(lang) || lang === current) return;
  current = lang;
  try {
    if (typeof window !== 'undefined') window.localStorage?.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* depolama erişimi kapalı olabilir */
  }
  applyDocumentLang();
  for (const fn of [...listeners]) fn(lang);
}

/** Dil değişikliğine abone olur; aboneliği kaldıran fonksiyonu döndürür. */
export function onLangChange(fn: (lang: Lang) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Bir anahtarın sözlükte tanımlı olup olmadığı. */
export function hasKey(key: string): boolean {
  return TABLES.tr.has(key);
}

export function ref(k: string, p?: TParams): TRef {
  return p ? { $k: k, $p: p } : { $k: k };
}

export function msg(k: string, p?: TParams): TMsg {
  return p ? { k, p } : { k };
}

const PLACEHOLDER = /\{(\w+)(?:\|([^|{}]*)\|([^|{}]*))?\}/g;
const warned = new Set<string>();

function formatParam(lang: Lang, v: TParam): string {
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString(LOCALES[lang]) : String(v);
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof v.$k === 'string') return translate(lang, v.$k, v.$p);
  return String(v);
}

export function interpolate(lang: Lang, template: string, params?: TParams): string {
  if (!params || template.indexOf('{') < 0) return template;
  return template.replace(PLACEHOLDER, (whole, name: string, one?: string, other?: string) => {
    const v = params[name];
    if (v === undefined) return whole;
    if (one !== undefined && other !== undefined) {
      const n = typeof v === 'number' ? v : Number(v);
      return Math.abs(n) === 1 ? one : other;
    }
    return formatParam(lang, v);
  });
}

/** Belirli bir dilde çeviri (simülasyonun kalıcı Türkçe metinleri için `translate('tr', …)`). */
export function translate(lang: Lang, key: string, params?: TParams): string {
  const template = TABLES[lang].get(key) ?? TABLES.tr.get(key);
  if (template === undefined) {
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[i18n] eksik anahtar: ${key}`);
    }
    return key;
  }
  return interpolate(lang, template, params);
}

/** Etkin dilde çeviri. */
export function t(key: string, params?: TParams): string {
  return translate(current, key, params);
}

/** Kayıtlı bir mesajı etkin dilde çevirir; mesaj yoksa yedek metni döndürür. */
export function tm(m: TMsg | null | undefined, fallback = ''): string {
  if (!m || typeof m.k !== 'string') return fallback;
  if (!hasKey(m.k)) return fallback || m.k;
  return translate(current, m.k, m.p);
}

// ---------------------------------------------------------------------------------------------------------
// Biçimlendirme yardımcıları (etkin dilin yerel ayarıyla)
// ---------------------------------------------------------------------------------------------------------

/** Yuvarlanmış, gruplu tam sayı (tr: 12.345 · en: 12,345). */
export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString(LOCALES[current]);
}

/** Sabit ondalıklı sayı (tr: 1,5 · en: 1.5). */
export function fmtDec(n: number, digits = 1): string {
  return n.toLocaleString(LOCALES[current], { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** ₵ para birimi (₵12.345 / ₵12,345). */
export function fmtMoney(n: number): string {
  return `₵${fmtNum(n)}`;
}

/** İşaretli para (+₵120 / −₵45). */
export function fmtSignedMoney(n: number): string {
  return `${n >= 0 ? '+' : '−'}₵${Math.abs(Math.round(n)).toLocaleString(LOCALES[current])}`;
}

/** Yüzde (tr: %15 · en: 15%). Değer olduğu gibi yazılır; yuvarlamayı çağıran yapar. */
export function fmtPct(n: number | string): string {
  const s = typeof n === 'number' ? n.toLocaleString(LOCALES[current]) : n;
  return current === 'tr' ? `%${s}` : `${s}%`;
}

/** Kısa ay adı (1..12). */
export function monthShort(m: number): string {
  const i = Math.max(1, Math.min(12, Math.round(m)));
  return t(`common.month.${i}`);
}

/** Gün/ay/yıl tarihi (tr: 05.03.2026 · en: 03/05/2026 → en-US sırasıyla ay/gün/yıl). */
export function fmtDate(y: number, m: number, d: number): string {
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return current === 'tr' ? `${dd}.${mm}.${y}` : `${mm}/${dd}/${y}`;
}
