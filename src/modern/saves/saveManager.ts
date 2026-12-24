// Kentora — kayıt yöneticisi: adlandırılmış kayıtlar, dönen otomatik kayıtlar, çıkış kaydı, taşıma.
//
// Sekmeler arası güvenlik:
//  · Adlandırılmış kayıt yalnız beklenen sürümünün (rev) üzerine yazılır; başka sekme değiştirdiyse `conflict` döner.
//  · Otomatik kayıtlar her seferinde yeni kimlikle yazılır; eskileri yazım BAŞARILI olduktan sonra ayıklanır ve
//    açık olan başka bir sekmenin otomatik kayıtlarına dokunulmaz (Web Locks ile canlılık denetimi).
//  · Sayfa kapanırken IndexedDB yazımı yarıda kalabileceği için aynı veri sekmeye özel bir localStorage
//    anahtarına da yazılır; sonraki açılışta depoya alınır.

import { MODERN_SAVE_KEY, ModernGame } from '../sim/modernGame';
import { IdbSaveStore, LocalSaveStore, MemorySaveStore, storageKeys, type SaveStore } from './saveStore';
import { cleanName, hashText, newToken, SaveError, safeThumb, toSaveError, type SaveKind, type SaveMeta, type SlotRef } from './saveTypes';

export const AUTOSAVE_KEEP = 3;
export const AUTOSAVE_INTERVALS = [0, 2, 5, 10, 15] as const;
const DEFAULT_INTERVAL = 5;
const INTERVAL_KEY = 'kentora_autosave_min';
const MIGRATED_KEY = 'kentora_v1_migrated';
const EXIT_PREFIX = 'kentora_exit_';
const LOCK_PREFIX = 'kentora_tab_';
const CHANNEL = 'kentora_saves';
/** Web Locks yoksa: bu süre içinde yazmış başka sekme açık sayılır. */
const ALIVE_FALLBACK_MS = 12 * 3600_000;
/** Taşınamayan eski kayıt listede bu kimlikle durur ve doğrudan özgün anahtarından okunur. */
export const LEGACY_ID = 'legacy';

export interface SaveManagerEnv {
  localStorage?: Storage | null;
  openStore?: () => Promise<SaveStore>;
  now?: () => number;
  /** Açık sekmelerin oturum kimlikleri; bilinmiyorsa null. */
  aliveSessions?: () => Promise<Set<string> | null>;
  session?: string;
}

function metaOf(game: ModernGame, extra: Pick<SaveMeta, 'id' | 'kind' | 'name' | 'savedAt' | 'session' | 'rev' | 'size'>): SaveMeta {
  const s = game.state;
  return {
    ...extra,
    city: cleanName(s.cityName) || extra.name,
    pop: Math.max(0, Math.round(s.pop)),
    money: s.options.unlimitedMoney ? null : Math.round(s.money),
    date: { y: s.date.y, m: s.date.m, d: s.date.d },
    mapId: s.mapId,
    tick: s.tick,
    cityKey: `${s.customMapId ?? s.mapId}:${s.seed}`,
  };
}

const byNewest = (a: SaveMeta, b: SaveMeta): number => b.savedAt - a.savedAt || (a.id < b.id ? 1 : -1);

export class SaveManager {
  readonly session: string;
  private store: SaveStore | null = null;
  private metas: SaveMeta[] = [];
  private initPromise: Promise<void> | null = null;
  private listeners = new Set<() => void>();
  private channel: BroadcastChannel | null = null;
  private readonly ls: Storage | null;
  private readonly now: () => number;
  private lastStamp = 0;
  loaded = false;

  constructor(private readonly env: SaveManagerEnv = {}) {
    this.session = env.session ?? newToken();
    this.now = env.now ?? (() => Date.now());
    let ls: Storage | null = null;
    try {
      ls = env.localStorage !== undefined ? env.localStorage : typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
      ls = null;
    }
    this.ls = ls;
  }

  // --- Abonelik ---

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }
  private changed(): void {
    this.emit();
    try {
      this.channel?.postMessage('changed');
    } catch {
      /* kanal kapanmış olabilir */
    }
  }

  // --- Açılış ---

  init(): Promise<void> {
    this.initPromise ??= this.doInit();
    return this.initPromise;
  }

  private async doInit(): Promise<void> {
    this.holdTabLock();
    this.store = await this.openStore();
    if (typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL);
      this.channel.onmessage = () => void this.refresh();
    }
    await this.adoptFallbackSlots();
    await this.migrateLegacy();
    await this.adoptExitSaves();
    await this.refresh();
    this.loaded = true;
    this.emit();
  }

  private async openStore(): Promise<SaveStore> {
    if (this.env.openStore) return this.env.openStore();
    try {
      if (typeof indexedDB !== 'undefined') return await IdbSaveStore.open(indexedDB);
    } catch (err) {
      console.warn('IndexedDB açılamadı, localStorage kullanılacak:', err);
    }
    return this.ls ? new LocalSaveStore(this.ls) : new MemorySaveStore();
  }

  private holdTabLock(): void {
    if (this.env.aliveSessions || typeof navigator === 'undefined' || !navigator.locks) return;
    // Kilit sekme kapanınca tarayıcı tarafından bırakılır; söz hiç çözülmez.
    navigator.locks.request(LOCK_PREFIX + this.session, () => new Promise<void>(() => {})).catch(() => {});
  }

  /** Oturumu hâlâ açık başka bir sekmeye mi ait? */
  private async liveCheck(): Promise<(m: { session: string; savedAt: number }) => boolean> {
    let alive: Set<string> | null = null;
    if (this.env.aliveSessions) alive = await this.env.aliveSessions();
    else if (typeof navigator !== 'undefined' && navigator.locks?.query) {
      try {
        const q = await navigator.locks.query();
        alive = new Set((q.held ?? []).map((l) => l.name ?? '').filter((n) => n.startsWith(LOCK_PREFIX)).map((n) => n.slice(LOCK_PREFIX.length)));
      } catch {
        alive = null;
      }
    }
    return (m) => {
      if (m.session === this.session) return false;
      return alive ? alive.has(m.session) : this.now() - m.savedAt < ALIVE_FALLBACK_MS;
    };
  }

  /** IndexedDB daha önce kapalıyken localStorage'a yazılmış kayıtları asıl depoya taşır. */
  private async adoptFallbackSlots(): Promise<void> {
    if (!this.ls || !this.store || this.store.kind === 'local') return;
    const old = new LocalSaveStore(this.ls);
    try {
      for (const m of await old.list()) {
        const rec = await old.get(m.id);
        if (rec && (await this.storeVerified(rec.meta, rec.payload))) await old.remove(m.id);
      }
    } catch (err) {
      console.warn('Yedek kayıtlar taşınamadı:', err);
    }
  }

  /** Yazar ve geri okuyup birebir aynı olduğunu doğrular. */
  private async storeVerified(meta: SaveMeta, payload: string, expectRev?: string | null): Promise<boolean> {
    await this.store!.put(meta, payload, { expectRev });
    const back = await this.store!.get(meta.id);
    return back !== null && back.payload === payload;
  }

  private legacyRaw(): string | null {
    try {
      return this.ls?.getItem(MODERN_SAVE_KEY) ?? null;
    } catch {
      return null;
    }
  }

  /** Eski tek kayıt: bir kez kopyalanır; özgün anahtar ancak kopya geri okunup doğrulandıktan sonra silinir. */
  private async migrateLegacy(): Promise<void> {
    const raw = this.legacyRaw();
    if (!raw || !this.ls) return;
    const sig = hashText(raw);
    try {
      if (this.ls.getItem(MIGRATED_KEY) !== sig) {
        const game = ModernGame.fromJSON(raw);
        // Kimlik içerikten türetilir: aynı anda açılan iki sekme aynı kaydı iki kez oluşturmaz.
        const id = `m-${sig}`;
        const meta = metaOf(game, {
          id,
          kind: 'manual',
          name: cleanName(game.state.cityName) || 'Kentora',
          savedAt: this.now(),
          session: this.session,
          rev: sig,
          size: raw.length,
        });
        if (!(await this.storeVerified(meta, raw))) return;
        this.ls.setItem(MIGRATED_KEY, sig);
      }
      if (this.ls.getItem(MODERN_SAVE_KEY) === raw) this.ls.removeItem(MODERN_SAVE_KEY);
    } catch (err) {
      console.warn('Eski kayıt taşınamadı; özgün kayıt yerinde bırakıldı:', err);
    }
  }

  /** Kapanış sırasında localStorage'a düşülen kayıtları depoya alır. */
  private async adoptExitSaves(): Promise<void> {
    if (!this.ls || !this.store) return;
    try {
      const live = await this.liveCheck();
      for (const key of storageKeys(this.ls, EXIT_PREFIX)) {
        const raw = this.ls.getItem(key);
        if (!raw) continue;
        const cut = raw.indexOf('\n');
        let meta: SaveMeta;
        try {
          meta = JSON.parse(raw.slice(0, cut)) as SaveMeta;
          if (typeof meta?.id !== 'string' || typeof meta.savedAt !== 'number') throw new Error('meta');
        } catch {
          continue;
        }
        const payload = raw.slice(cut + 1);
        const cur = await this.store.get(meta.id);
        const upToDate = cur !== null && cur.meta.savedAt >= meta.savedAt;
        const ok = upToDate || (await this.storeVerified(meta, payload, cur?.meta.rev ?? null).catch(() => false));
        // Yenilenen sayfanın eski kilidi kısa süre açık görünebilir: kopya her durumda alınır, anahtar yalnız sahibi kapandıysa silinir.
        if (ok && !live(meta) && this.ls.getItem(key) === raw) this.ls.removeItem(key);
      }
    } catch (err) {
      console.warn('Çıkış kaydı depoya alınamadı:', err);
    }
  }

  // --- Liste ---

  async refresh(): Promise<void> {
    if (!this.store) return;
    try {
      this.metas = (await this.store.list()).map((m) => ({ ...m, thumb: safeThumb(m.thumb) }));
      this.addLegacyEntry();
      this.metas.sort(byNewest);
    } catch (err) {
      console.warn('Kayıt listesi okunamadı:', err);
    }
    this.emit();
  }

  /** Taşıma başarısızsa eski kayıt yine de görünür ve açılabilir kalır. */
  private addLegacyEntry(): void {
    const raw = this.legacyRaw();
    if (!raw) return;
    try {
      const game = ModernGame.fromJSON(raw);
      this.metas.push(
        metaOf(game, { id: LEGACY_ID, kind: 'manual', name: cleanName(game.state.cityName) || 'Kentora', savedAt: 1, session: '', rev: LEGACY_ID, size: raw.length }),
      );
    } catch {
      /* okunamayan eski kayıt listelenmez ama silinmez de */
    }
  }

  list(): readonly SaveMeta[] {
    return this.metas;
  }
  newest(): SaveMeta | null {
    return this.metas[0] ?? null;
  }
  /** Eşzamanlı çağrılar için: liste henüz yüklenmediyse eski tek kaydın varlığına bakar. */
  hasAny(): boolean {
    return this.metas.length > 0 || (!this.loaded && this.legacyRaw() !== null);
  }
  /** "Ad", "Ad (2)", … — listedeki adlandırılmış kayıtlarla çakışmayan ad. */
  freeName(base: string): string {
    const name = cleanName(base) || 'Kentora';
    const taken = new Set(this.metas.filter((m) => m.kind === 'manual').map((m) => m.name));
    if (!taken.has(name)) return name;
    for (let i = 2; ; i++) if (!taken.has(`${name} (${i})`)) return `${name} (${i})`;
  }

  // --- Okuma / yazma ---

  async load(id: string): Promise<{ game: ModernGame; meta: SaveMeta }> {
    await this.init();
    let rec: { meta: SaveMeta; payload: string } | null;
    if (id === LEGACY_ID) {
      const raw = this.legacyRaw();
      const meta = this.metas.find((m) => m.id === LEGACY_ID);
      rec = raw && meta ? { meta, payload: raw } : null;
    } else {
      try {
        rec = await this.store!.get(id);
      } catch (err) {
        throw toSaveError(err);
      }
    }
    if (!rec) throw new SaveError('missing');
    try {
      return { game: ModernGame.fromJSON(rec.payload), meta: rec.meta };
    } catch (err) {
      throw new SaveError('corrupt', (err as Error)?.message);
    }
  }

  async payload(id: string): Promise<{ meta: SaveMeta; payload: string }> {
    await this.init();
    if (id === LEGACY_ID) {
      const raw = this.legacyRaw();
      const meta = this.metas.find((m) => m.id === LEGACY_ID);
      if (raw && meta) return { meta, payload: raw };
      throw new SaveError('missing');
    }
    const rec = await this.store!.get(id);
    if (!rec) throw new SaveError('missing');
    return rec;
  }

  /** Sıralama hiçbir zaman bozulmasın diye artan damga. */
  private stamp(): number {
    this.lastStamp = Math.max(this.now(), this.lastStamp + 1);
    return this.lastStamp;
  }

  /**
   * Adlandırılmış kayıt. `slot` verilirse yalnız o sürümün üzerine yazar (`conflict` → başka sekme değiştirmiş);
   * verilmezse yeni kayıt açar.
   */
  async saveManual(game: ModernGame, name: string, slot: SlotRef | null, thumb?: string, payload = game.serialize()): Promise<SaveMeta> {
    await this.init();
    // Taşınamamış eski kaydın üzerine yazılmaz: yeni kayıt açılır.
    const target = slot && slot.id !== LEGACY_ID ? slot : null;
    const meta: SaveMeta = {
      ...metaOf(game, {
        id: target?.id ?? `m-${newToken()}`,
        kind: 'manual',
        name: cleanName(name) || cleanName(game.state.cityName) || 'Kentora',
        savedAt: this.stamp(),
        session: this.session,
        rev: newToken(),
        size: payload.length,
      }),
      ...(safeThumb(thumb) ? { thumb } : {}),
    };
    await this.write(meta, payload, target ? target.rev : null);
    void this.persistStorage();
    return meta;
  }

  /** Aralıklı otomatik kayıt: önce yenisi yazılır, sonra bu şehrin fazlası ayıklanır. */
  async saveAuto(game: ModernGame, thumb?: string, parent?: SlotRef | null, payload = game.serialize()): Promise<SaveMeta> {
    await this.init();
    const meta = this.autoMeta(game, 'auto', `a-${newToken()}`, payload, thumb, parent);
    try {
      await this.write(meta, payload, null);
    } catch (err) {
      // Yer kalmadıysa zaten silinecek olan en eski otomatik kaydı erkenden bırakıp bir kez daha dene
      if (toSaveError(err).code !== 'quota') throw err;
      const own = await this.prunable(meta.cityKey, 'auto');
      if (own.length < 2) throw err;
      await this.store!.remove(own[own.length - 1].id);
      await this.write(meta, payload, null);
    }
    await this.prune(meta.cityKey);
    return meta;
  }

  /** Çıkış kaydı: sekme + şehir başına tek yuva; `sync` ise localStorage'a da hemen yazar (sayfa kapanıyor). */
  async saveExit(game: ModernGame, thumb?: string, parent?: SlotRef | null, sync = false, payload = game.serialize()): Promise<SaveMeta> {
    const cityKey = `${game.state.customMapId ?? game.state.mapId}:${game.state.seed}`;
    const meta = this.autoMeta(game, 'exit', `x-${this.session}-${hashText(cityKey)}`, payload, thumb, parent);
    const key = EXIT_PREFIX + this.session;
    let mirrored = false;
    if (sync && this.ls) {
      try {
        this.ls.setItem(key, `${JSON.stringify(meta)}\n${payload}`);
        mirrored = true;
      } catch {
        // Kota dolu: IndexedDB yazımı yine de denenir
      }
    }
    try {
      await this.init();
      await this.write(meta, payload, undefined);
    } catch (err) {
      if (mirrored) return meta;
      throw err;
    }
    if (mirrored) {
      try {
        const cur = this.ls!.getItem(key);
        if (cur?.startsWith(JSON.stringify(meta))) this.ls!.removeItem(key);
      } catch {
        /* sonraki açılışta temizlenir */
      }
    }
    await this.prune(meta.cityKey);
    return meta;
  }

  private autoMeta(game: ModernGame, kind: SaveKind, id: string, payload: string, thumb?: string, parent?: SlotRef | null): SaveMeta {
    return {
      ...metaOf(game, {
        id,
        kind,
        name: cleanName(game.state.cityName) || 'Kentora',
        savedAt: this.stamp(),
        session: this.session,
        rev: newToken(),
        size: payload.length,
      }),
      ...(safeThumb(thumb) ? { thumb } : {}),
      ...(parent && parent.id !== LEGACY_ID ? { parent: { id: parent.id, rev: parent.rev } } : {}),
    };
  }

  private async write(meta: SaveMeta, payload: string, expectRev: string | null | undefined): Promise<void> {
    try {
      await this.store!.put(meta, payload, { expectRev });
    } catch (err) {
      const e = toSaveError(err);
      if (e.code === 'conflict') await this.refresh();
      throw e;
    }
    this.metas = [meta, ...this.metas.filter((m) => m.id !== meta.id)].sort(byNewest);
    this.changed();
  }

  /** Bu şehrin ayıklanabilir otomatik kayıtları (yeniden eskiye); açık başka sekmelerinkiler hariç. */
  private async prunable(cityKey: string, kind: SaveKind): Promise<SaveMeta[]> {
    const live = await this.liveCheck();
    return (await this.store!.list()).filter((m) => m.kind === kind && m.cityKey === cityKey && !live(m)).sort(byNewest);
  }

  private async prune(cityKey: string): Promise<void> {
    try {
      const extra = [
        ...(await this.prunable(cityKey, 'auto')).slice(AUTOSAVE_KEEP),
        ...(await this.prunable(cityKey, 'exit')).slice(1),
      ];
      if (!extra.length) return;
      for (const m of extra) await this.store!.remove(m.id);
      const gone = new Set(extra.map((m) => m.id));
      this.metas = this.metas.filter((m) => !gone.has(m.id));
      this.changed();
    } catch (err) {
      console.warn('Eski otomatik kayıtlar ayıklanamadı:', err);
    }
  }

  async remove(id: string): Promise<void> {
    await this.init();
    try {
      if (id === LEGACY_ID) this.ls?.removeItem(MODERN_SAVE_KEY);
      else await this.store!.remove(id);
    } catch (err) {
      throw toSaveError(err);
    }
    this.metas = this.metas.filter((m) => m.id !== id);
    this.changed();
  }

  // --- Ayarlar ---

  /** Otomatik kayıt aralığı (dakika); 0 = kapalı. */
  get autosaveMinutes(): number {
    try {
      const raw = this.ls?.getItem(INTERVAL_KEY);
      const v = raw === null || raw === undefined ? NaN : Number(raw);
      return (AUTOSAVE_INTERVALS as readonly number[]).includes(v) ? v : DEFAULT_INTERVAL;
    } catch {
      return DEFAULT_INTERVAL;
    }
  }
  setAutosaveMinutes(min: number): void {
    try {
      this.ls?.setItem(INTERVAL_KEY, String(min));
    } catch {
      /* ayar bu oturumda varsayılanda kalır */
    }
    this.emit();
  }

  private persistAsked = false;
  /** Tarayıcıdan kayıtları yer açmak için kendiliğinden silmemesini ister. */
  private async persistStorage(): Promise<void> {
    if (this.persistAsked || typeof navigator === 'undefined') return;
    this.persistAsked = true;
    try {
      await navigator.storage?.persist?.();
    } catch {
      /* isteğe bağlı */
    }
  }
}

export const saveManager = new SaveManager();
