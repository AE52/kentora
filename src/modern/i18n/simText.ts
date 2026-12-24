// Kentora — simülasyon durumundaki metinleri etkin dilde gösterme yardımcıları.
// Simülasyon Türkçe metni (eski kayıtlarla uyum ve testler için) ve yanında çevrilebilir mesajı (TMsg) saklar;
// arayüz bu yardımcılarla mesajı etkin dilde gösterir, mesaj yoksa saklı Türkçe metne düşer.

import { BUILDING_CATALOG } from '../sim/catalog';
import { catText } from './catalogText';
import { hasKey, ref, t, tm, translate, type TMsg, type TRef } from './i18n';
import { SIM_STRINGS } from './dict/sim';

type TransitKind = 'bus' | 'tram' | 'metro' | 'train' | 'ferry';

/** Eylem sonucunun gerekçesi (ör. "Yeterli bütçe yok…"). */
export function resultReason(
  res: { reason?: string; reasonMsg?: TMsg } | null | undefined,
  fallbackKey?: string,
): string {
  if (res?.reasonMsg) return tm(res.reasonMsg, res.reason);
  if (res?.reason) return res.reason;
  return fallbackKey ? t(fallbackKey) : '';
}

/** Şehir akışı gönderisinin metni. */
export function postText(p: { text: string; msg?: TMsg }): string {
  return p.msg ? tm(p.msg, p.text) : p.text;
}

/** Herhangi bir {metin, mesaj} çifti için genel yardımcı. */
export function msgOr(m: TMsg | null | undefined, fallback: string): string {
  return m ? tm(m, fallback) : fallback;
}

const KIND_LABELS_TR: Record<string, TransitKind> = {
  'Otobüs Hattı': 'bus',
  'Tramvay Hattı': 'tram',
  'Metro Hattı': 'metro',
  'Banliyö Hattı': 'train',
  'Tren Hattı': 'train',
  'Vapur Hattı': 'ferry',
};
const DEFAULT_LINE_NAME = /^(Otobüs Hattı|Tramvay Hattı|Metro Hattı|Banliyö Hattı|Tren Hattı|Vapur Hattı) (\d+)$/;

/** Hat türünün etkin dildeki adı ("Otobüs Hattı" / "Bus Line"). */
export function transitKindLineName(kind: TransitKind): string {
  return t(`sim.transit.kindLine.${kind}`);
}

/**
 * Toplu taşıma hattının görünen adı. Otomatik verilen Türkçe adlar ("Otobüs Hattı 3") etkin dile çevrilir;
 * oyuncunun verdiği özel adlar olduğu gibi kalır.
 */
export function transitLineName(line: { name: string; kind?: TransitKind }): string {
  const name = transitLineRef(line);
  return typeof name === 'string' ? name : t(name.$k, name.$p);
}

/** Hattın adı, mesaj parametresi olarak (gösterildiği anda etkin dile çevrilir). */
export function transitLineRef(line: { name: string; kind?: TransitKind }): string | TRef {
  const m = DEFAULT_LINE_NAME.exec(line.name.trim());
  if (!m) return line.name;
  const kind = KIND_LABELS_TR[m[1]] ?? line.kind ?? 'bus';
  return ref('sim.transit.defaultLineName', { kind: ref(`sim.transit.kindLine.${kind}`), n: m[2] });
}

/** Afet adı (tür kimliğinden). */
export function disasterName(kind: string, fallback = ''): string {
  const key = `sim.disaster.${kind}.name`;
  return hasKey(key) ? t(key) : fallback || kind;
}

/** Elektrik kesintisi öncelik kademesinin adı (0 temel hizmet … 3 sanayi). */
export function powerTierText(tier: number): string {
  return t(`sim.powerTier.${Math.max(0, Math.min(3, tier))}`);
}

/** Yol kotu etiketi — roadElevation.ts `roadLevelLabel` ile aynı mantık, etkin dilde. */
export function roadLevelText(level: number, overWater = false): string {
  if (level < 0) return t('sim.roadLevel.tunnel');
  if (level === 0) return t('sim.roadLevel.ground');
  return t(overWater ? 'sim.roadLevel.bridge' : 'sim.roadLevel.elevated', { level: String(level) });
}

/** Toplu taşıma hattının çalışmama gerekçesi (`broken` / `brokenMsg`); hat sağlamsa boş dizge. */
export function transitBrokenText(line: { broken?: string; brokenMsg?: TMsg }): string {
  if (!line.broken && !line.brokenMsg) return '';
  return line.brokenMsg ? tm(line.brokenMsg, line.broken ?? '') : (line.broken ?? '');
}

/** Özel haritanın görünen adı: varsayılan ad ("Özel Harita") etkin dile çevrilir, oyuncunun verdiği ad kalır. */
export function customMapName(name: string): string {
  return name.trim() === translate('tr', 'sim.customMap.defaultName') ? t('sim.customMap.defaultName') : name;
}

/**
 * Finans geçmişi noktasının "Ay Yıl" etiketi etkin dilde. Yeni kayıtlarda `month`/`year` alanları kullanılır;
 * eski kayıtlarda saklı Türkçe etiket ("Şub 2026") ayrıştırılır, ayrıştırılamazsa olduğu gibi döner.
 */
export function financePointLabel(p: { label: string; month?: number; year?: number }): string {
  let month = p.month;
  let year = p.year;
  if (typeof month !== 'number' || typeof year !== 'number') {
    const m = /^(\S+) (\d+)$/.exec((p.label ?? '').trim());
    if (!m) return p.label;
    month = undefined;
    for (let i = 1; i <= 12; i++) {
      if (translate('tr', `common.month.${i}`) === m[1]) month = i;
    }
    year = Number(m[2]);
    if (month === undefined) return p.label;
  }
  const mi = Math.max(1, Math.min(12, Math.round(month)));
  return t('sim.finance.pointLabel', { month: ref(`common.month.${mi}`), year: String(year) });
}

let placeIndex: Map<string, () => string> | null = null;

/** Türkçe yer adı → etkin dil çevirisi (katalog bina adları ve harita dış bağlantıları). */
function placeLookup(): Map<string, () => string> {
  if (placeIndex) return placeIndex;
  const m = new Map<string, () => string>();
  for (const b of Object.values(BUILDING_CATALOG)) {
    if (!m.has(b.name)) m.set(b.name, () => catText('bld', b.id));
  }
  for (const [key, pair] of Object.entries(SIM_STRINGS)) {
    if (key.startsWith('sim.place.')) m.set(pair[0], () => t(key));
  }
  placeIndex = m;
  return m;
}

/**
 * Yolculuk ucu etiketi (networks.ts: "<mahalle> · <bina adı>", "<bina adı>" ya da dış bağlantı adı).
 * Türkçe katalog/bağlantı adları etkin dile çevrilir; mahalle adı özel ad olarak kalır.
 */
export function tripPlaceText(label: string): string {
  if (!label) return label;
  const idx = placeLookup();
  const sep = label.lastIndexOf(' · ');
  if (sep >= 0) {
    const tail = idx.get(label.slice(sep + 3));
    return tail ? `${label.slice(0, sep)} · ${tail()}` : label;
  }
  const whole = idx.get(label);
  return whole ? whole() : label;
}
