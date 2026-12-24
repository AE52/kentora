// Kentora — açık şehrin kayıt yaşam döngüsü: hangi yuvaya bağlı olduğu, aralıklı otomatik kayıt,
// sekme gizlenince/kapanınca alınan çıkış kaydı. Kontrolcü yalnız buradaki birkaç yöntemi çağırır.

import type { ModernGame } from '../sim/modernGame';
import { saveManager, type SaveManager } from './saveManager';
import { SaveError, toSaveError, type SaveMeta, type SlotRef } from './saveTypes';

export interface CitySavesHost {
  /** Kaydedilebilir açık şehir (harita düzenleyicide ve menüde null). */
  game(): ModernGame | null;
  thumb(): string | undefined;
  onAutosaveError(err: SaveError): void;
}

/** Aynı hata her denemede bildirilmesin. */
const ERROR_REPEAT_MS = 10 * 60_000;
/** Kilometre taşı gibi olaylarla tetiklenen kayıtlar arasındaki en kısa süre. */
const EVENT_MIN_GAP_MS = 60_000;

export class CitySaves {
  /** Hızlı kaydetmenin üzerine yazacağı adlandırılmış kayıt. */
  slot: SlotRef | null = null;
  slotName = '';
  private busy = false;
  private lastAutoAt = 0;
  private lastErrorAt = -Infinity;
  private lastPayload = '';
  private lastThumb: string | undefined;

  constructor(
    private readonly host: CitySavesHost,
    private readonly manager: SaveManager = saveManager,
  ) {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.saveOnHide();
      });
      window.addEventListener('pagehide', () => this.saveOnHide());
    }
  }

  /** Yeni ya da yüklenen şehir ekrana geldi. */
  attach(from: SaveMeta | null, nowMs: number): void {
    this.slot = from ? (from.kind === 'manual' ? { id: from.id, rev: from.rev } : (from.parent ?? null)) : null;
    this.slotName = from?.kind === 'manual' ? from.name : '';
    this.lastAutoAt = nowMs;
    this.lastPayload = '';
    this.lastThumb = from?.thumb;
  }

  /** Kare döngüsünden çağrılır; süresi geldiyse arka planda kaydeder. */
  tick(nowMs: number): void {
    const min = this.manager.autosaveMinutes;
    if (min <= 0 || this.busy || nowMs - this.lastAutoAt < min * 60_000) return;
    this.autosave(nowMs);
  }

  /** Kilometre taşı gibi önemli anlar (otomatik kayıt kapalıysa yapılmaz). */
  onEvent(nowMs: number): void {
    if (this.manager.autosaveMinutes <= 0 || this.busy || nowMs - this.lastAutoAt < EVENT_MIN_GAP_MS) return;
    this.autosave(nowMs);
  }

  private autosave(nowMs: number): void {
    const game = this.host.game();
    if (!game) return;
    this.lastAutoAt = nowMs;
    const payload = game.serialize();
    if (payload === this.lastPayload) return;
    this.busy = true;
    this.lastThumb = this.host.thumb() ?? this.lastThumb;
    this.manager
      .saveAuto(game, this.lastThumb, this.slot, payload)
      .then(() => {
        this.lastPayload = payload;
      })
      .catch((err) => {
        if (nowMs - this.lastErrorAt < ERROR_REPEAT_MS) return;
        this.lastErrorAt = nowMs;
        this.host.onAutosaveError(toSaveError(err));
      })
      .finally(() => {
        this.busy = false;
      });
  }

  private saveOnHide(): void {
    const game = this.host.game();
    if (!game) return;
    const payload = game.serialize();
    if (payload === this.lastPayload) return;
    this.lastPayload = payload;
    this.manager.saveExit(game, this.lastThumb, this.slot, true, payload).catch((err) => {
      this.lastPayload = '';
      console.warn('Çıkış kaydı yazılamadı:', err);
    });
  }

  /** Menüye dönmeden ya da başka şehir açmadan önce; başarısızsa hata fırlatır. */
  async saveBeforeLeave(): Promise<void> {
    const game = this.host.game();
    if (!game) return;
    const payload = game.serialize();
    if (payload === this.lastPayload) return;
    await this.manager.saveExit(game, this.host.thumb() ?? this.lastThumb, this.slot, false, payload);
    this.lastPayload = payload;
  }

  /**
   * Hızlı kaydet: bağlı yuvaya yazar, yoksa yeni kayıt açar. Yuva başka sekmede değiştiyse ona dokunmaz,
   * ayrı bir kayıt açar ve `forked` döndürür.
   */
  async quickSave(): Promise<{ meta: SaveMeta; forked: boolean } | null> {
    const game = this.host.game();
    if (!game) return null;
    await this.manager.init();
    const thumb = this.host.thumb() ?? this.lastThumb;
    const payload = game.serialize();
    let forked = false;
    let meta: SaveMeta;
    const known = this.slot ? this.manager.list().find((m) => m.id === this.slot!.id) : undefined;
    const name = known?.name ?? this.slotName ?? '';
    try {
      meta = await this.manager.saveManual(
        game,
        this.slot && name ? name : this.manager.freeName(game.state.cityName),
        this.slot,
        thumb,
        payload,
      );
    } catch (err) {
      if (toSaveError(err).code !== 'conflict') throw err;
      forked = true;
      meta = await this.manager.saveManual(game, this.manager.freeName(name || game.state.cityName), null, thumb, payload);
    }
    this.bind(meta, payload, thumb);
    return { meta, forked };
  }

  /** Yeni ad altında ayrı kayıt. */
  async saveAs(name: string): Promise<SaveMeta | null> {
    const game = this.host.game();
    if (!game) return null;
    await this.manager.init();
    const thumb = this.host.thumb() ?? this.lastThumb;
    const payload = game.serialize();
    const meta = await this.manager.saveManual(game, this.manager.freeName(name || game.state.cityName), null, thumb, payload);
    this.bind(meta, payload, thumb);
    return meta;
  }

  /** Oyuncunun onayladığı, listede görünen sürümün üzerine yazar. */
  async overwrite(target: SaveMeta): Promise<SaveMeta | null> {
    const game = this.host.game();
    if (!game) return null;
    const thumb = this.host.thumb() ?? this.lastThumb;
    const payload = game.serialize();
    const meta = await this.manager.saveManual(game, target.name, { id: target.id, rev: target.rev }, thumb, payload);
    this.bind(meta, payload, thumb);
    return meta;
  }

  private bind(meta: SaveMeta, payload: string, thumb: string | undefined): void {
    this.slot = { id: meta.id, rev: meta.rev };
    this.slotName = meta.name;
    this.lastPayload = payload;
    this.lastThumb = thumb;
  }
}
