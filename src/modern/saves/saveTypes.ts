// Kentora — kayıt sistemi tipleri ve ortak yardımcılar.

/** manual: oyuncunun adlandırdığı kayıt · auto: aralıklı otomatik kayıt · exit: sekmeden/şehirden çıkarken alınan kayıt. */
export type SaveKind = 'manual' | 'auto' | 'exit';

export interface SaveMeta {
  id: string;
  kind: SaveKind;
  /** Oyuncunun verdiği kayıt adı (otomatik kayıtlarda şehir adı). */
  name: string;
  city: string;
  pop: number;
  /** null = sınırsız para. */
  money: number | null;
  date: { y: number; m: number; d: number };
  mapId: string;
  tick: number;
  /** Gerçek zaman damgası (ms). */
  savedAt: number;
  /** Aynı şehrin kayıtlarını bir araya getiren anahtar (harita + tohum). */
  cityKey: string;
  /** Kaydı yazan sekme oturumu. */
  session: string;
  /** Her yazımda değişen sürüm belirteci: başka sekmenin yazdığı kaydın sessizce ezilmesini önler. */
  rev: string;
  /** Kaydın bayt cinsinden yaklaşık boyutu. */
  size: number;
  /** Küçük önizleme (data:image/…;base64). */
  thumb?: string;
  /** Otomatik kayıt hangi adlandırılmış kaydın devamı (hızlı kaydet doğru yere yazsın diye). */
  parent?: SlotRef;
}

export interface SlotRef {
  id: string;
  rev: string;
}

export type SaveErrorCode =
  | 'quota'
  | 'storage'
  | 'conflict'
  | 'missing'
  | 'tooLarge'
  | 'notSave'
  | 'version'
  | 'corrupt';

export class SaveError extends Error {
  constructor(
    readonly code: SaveErrorCode,
    detail = '',
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'SaveError';
  }
}

/** Herhangi bir hatayı kayıt hatasına çevirir (kota aşımı tarayıcıya göre farklı adlarla gelir). */
export function toSaveError(err: unknown): SaveError {
  if (err instanceof SaveError) return err;
  const e = err as { name?: string; code?: number; message?: string } | null;
  const name = e?.name ?? '';
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || e?.code === 22 || e?.code === 1014) {
    return new SaveError('quota', e?.message);
  }
  return new SaveError('storage', e?.message ?? String(err));
}

let idCounter = 0;
/** Çakışmasız kısa kimlik (yalnız arayüz/depolama; simülasyon rastgeleliğine dokunmaz). */
export function newToken(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.getRandomValues) {
    const b = c.getRandomValues(new Uint32Array(3));
    return Array.from(b, (n) => n.toString(36)).join('');
  }
  return `${Date.now().toString(36)}${(++idCounter).toString(36)}${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/** 32 bit FNV-1a özeti (eski kaydın bir kez taşındığını işaretlemek için). */
export function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `${(h >>> 0).toString(36)}-${s.length.toString(36)}`;
}

const THUMB_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const MAX_THUMB_CHARS = 200_000;

/** Yalnız gömülü bit eşlem önizlemelere izin verir (dosyadan gelen metin asla bağlantı ya da SVG olamaz). */
export function safeThumb(v: unknown): string | undefined {
  return typeof v === 'string' && v.length <= MAX_THUMB_CHARS && THUMB_RE.test(v) ? v : undefined;
}

/** Görünen adlardan denetim karakterlerini ayıklar ve uzunluğu sınırlar. */
export function cleanName(v: unknown, max = 40): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
