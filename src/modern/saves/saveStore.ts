// Kentora — kayıt depoları: IndexedDB (asıl) ve localStorage (yedek).
// Meta bilgisi yükten ayrı tutulur; liste açılırken megabaytlarca şehir verisi okunmaz.

import { SaveError, toSaveError, type SaveMeta } from './saveTypes';

export interface SaveRecord {
  meta: SaveMeta;
  payload: string;
}

export interface PutOptions {
  /**
   * Beklenen mevcut sürüm: `undefined` = koşulsuz, `null` = kayıt henüz olmamalı, metin = depodaki `rev` bu olmalı.
   * Uymazsa hiçbir şey yazılmaz ve `conflict` hatası döner (karşılaştırma ile yazma tek işlemdir).
   */
  expectRev?: string | null;
}

export interface SaveStore {
  readonly kind: 'idb' | 'local' | 'memory';
  list(): Promise<SaveMeta[]>;
  get(id: string): Promise<SaveRecord | null>;
  put(meta: SaveMeta, payload: string, opts?: PutOptions): Promise<void>;
  remove(id: string): Promise<void>;
}

/** `expectRev` denetimi; yedek ve bellek depolarında da aynı kural geçerlidir. */
function checkRev(current: SaveMeta | undefined | null, opts?: PutOptions): void {
  if (!opts || opts.expectRev === undefined) return;
  if (opts.expectRev === null) {
    if (current) throw new SaveError('conflict');
  } else if (current && current.rev !== opts.expectRev) {
    throw new SaveError('conflict');
  }
}

function isMeta(v: unknown): v is SaveMeta {
  const m = v as SaveMeta | null;
  return Boolean(m) && typeof m!.id === 'string' && typeof m!.savedAt === 'number' && typeof m!.rev === 'string';
}

// ---------------------------------------------------------------------------------------------------------
// IndexedDB
// ---------------------------------------------------------------------------------------------------------

const DB_NAME = 'kentora_saves';
const META = 'meta';
const DATA = 'data';

function openDb(factory: IDBFactory, timeoutMs: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      reject(new SaveError('storage', 'indexedDB zaman aşımı'));
    }, timeoutMs);
    const req = factory.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA);
    };
    req.onsuccess = () => {
      if (done) {
        req.result.close();
        return;
      }
      done = true;
      clearTimeout(timer);
      resolve(req.result);
    };
    req.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reject(toSaveError(req.error));
    };
  });
}

export class IdbSaveStore implements SaveStore {
  readonly kind = 'idb' as const;
  private constructor(
    private readonly factory: IDBFactory,
    private db: IDBDatabase | null,
  ) {}

  static async open(factory: IDBFactory, timeoutMs = 4000): Promise<IdbSaveStore> {
    const store = new IdbSaveStore(factory, null);
    store.attach(await openDb(factory, timeoutMs));
    return store;
  }

  private attach(db: IDBDatabase): IDBDatabase {
    this.db = db;
    // Tarayıcı bağlantıyı kapatırsa (veri temizliği, sürüm değişimi) sonraki işlemde yeniden açılır.
    db.onclose = () => {
      this.db = null;
    };
    db.onversionchange = () => {
      db.close();
      this.db = null;
    };
    return db;
  }

  private async run<T>(mode: IDBTransactionMode, body: (tx: IDBTransaction, set: (v: T) => void) => void): Promise<T> {
    const db = this.db ?? this.attach(await openDb(this.factory, 4000));
    return new Promise<T>((resolve, reject) => {
      let value: T | undefined;
      let failure: unknown = null;
      let tx: IDBTransaction;
      try {
        tx = db.transaction([META, DATA], mode);
      } catch (err) {
        this.db = null;
        reject(toSaveError(err));
        return;
      }
      tx.oncomplete = () => resolve(value as T);
      tx.onabort = () => reject(toSaveError(failure ?? tx.error));
      const fail = (err: unknown) => {
        failure = err;
        try {
          tx.abort();
        } catch {
          reject(toSaveError(err));
        }
      };
      try {
        body(tx, (v) => {
          value = v;
        });
      } catch (err) {
        fail(err);
      }
      (tx as unknown as { __fail: (e: unknown) => void }).__fail = fail;
    });
  }

  list(): Promise<SaveMeta[]> {
    return this.run<SaveMeta[]>('readonly', (tx, set) => {
      const req = tx.objectStore(META).getAll();
      req.onsuccess = () => set((req.result as unknown[]).filter(isMeta));
    });
  }

  get(id: string): Promise<SaveRecord | null> {
    return this.run<SaveRecord | null>('readonly', (tx, set) => {
      set(null);
      const m = tx.objectStore(META).get(id);
      const d = tx.objectStore(DATA).get(id);
      d.onsuccess = () => {
        if (isMeta(m.result) && typeof d.result === 'string') set({ meta: m.result, payload: d.result });
      };
    });
  }

  put(meta: SaveMeta, payload: string, opts?: PutOptions): Promise<void> {
    return this.run<void>('readwrite', (tx) => {
      const write = () => {
        tx.objectStore(META).put(meta);
        tx.objectStore(DATA).put(payload, meta.id);
      };
      if (opts?.expectRev === undefined) {
        write();
        return;
      }
      const cur = tx.objectStore(META).get(meta.id);
      cur.onsuccess = () => {
        try {
          checkRev(cur.result as SaveMeta | undefined, opts);
          write();
        } catch (err) {
          (tx as unknown as { __fail: (e: unknown) => void }).__fail(err);
        }
      };
    });
  }

  remove(id: string): Promise<void> {
    return this.run<void>('readwrite', (tx) => {
      tx.objectStore(META).delete(id);
      tx.objectStore(DATA).delete(id);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------
// localStorage (IndexedDB kapalıysa)
// ---------------------------------------------------------------------------------------------------------

const LS_META = 'kentora_slotmeta_';
const LS_DATA = 'kentora_slotdata_';

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export function storageKeys(ls: StorageLike, prefix: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < ls.length; i++) {
    const k = ls.key(i);
    if (k && k.startsWith(prefix)) out.push(k);
  }
  return out;
}

/** Her kayıt kendi anahtarlarında durur: ortak bir dizin yoktur, iki sekme birbirinin listesini ezemez. */
export class LocalSaveStore implements SaveStore {
  readonly kind = 'local' as const;
  constructor(private readonly ls: StorageLike) {}

  private readMeta(id: string): SaveMeta | null {
    try {
      const m = JSON.parse(this.ls.getItem(LS_META + id) ?? 'null') as unknown;
      return isMeta(m) ? m : null;
    } catch {
      return null;
    }
  }

  async list(): Promise<SaveMeta[]> {
    try {
      return storageKeys(this.ls, LS_META)
        .map((k) => this.readMeta(k.slice(LS_META.length)))
        .filter((m): m is SaveMeta => m !== null);
    } catch (err) {
      throw toSaveError(err);
    }
  }

  async get(id: string): Promise<SaveRecord | null> {
    const meta = this.readMeta(id);
    const payload = this.ls.getItem(LS_DATA + id);
    return meta && payload !== null ? { meta, payload } : null;
  }

  async put(meta: SaveMeta, payload: string, opts?: PutOptions): Promise<void> {
    checkRev(this.readMeta(meta.id), opts);
    const dataKey = LS_DATA + meta.id;
    const prev = this.ls.getItem(dataKey);
    try {
      this.ls.setItem(dataKey, payload);
      this.ls.setItem(LS_META + meta.id, JSON.stringify(meta));
    } catch (err) {
      // Yarım kalan yazım eskiyi bozmasın
      try {
        if (prev === null) this.ls.removeItem(dataKey);
        else this.ls.setItem(dataKey, prev);
      } catch {
        /* geri yazılamadıysa eski değer zaten yerinde */
      }
      throw toSaveError(err);
    }
  }

  async remove(id: string): Promise<void> {
    try {
      this.ls.removeItem(LS_META + id);
      this.ls.removeItem(LS_DATA + id);
    } catch (err) {
      throw toSaveError(err);
    }
  }
}

/** Test ve depolamasız ortamlar için bellek deposu (`limit` toplam karakter kotası). */
export class MemorySaveStore implements SaveStore {
  readonly kind = 'memory' as const;
  readonly records = new Map<string, SaveRecord>();
  constructor(public limit = Infinity) {}

  async list(): Promise<SaveMeta[]> {
    return [...this.records.values()].map((r) => ({ ...r.meta }));
  }
  async get(id: string): Promise<SaveRecord | null> {
    const r = this.records.get(id);
    return r ? { meta: { ...r.meta }, payload: r.payload } : null;
  }
  async put(meta: SaveMeta, payload: string, opts?: PutOptions): Promise<void> {
    checkRev(this.records.get(meta.id)?.meta, opts);
    let used = payload.length;
    for (const [id, r] of this.records) if (id !== meta.id) used += r.payload.length;
    if (used > this.limit) throw new SaveError('quota');
    this.records.set(meta.id, { meta: { ...meta }, payload });
  }
  async remove(id: string): Promise<void> {
    this.records.delete(id);
  }
}
