import { describe, expect, it } from 'vitest';
import { MODERN_SAVE_KEY, ModernGame } from '../src/modern/sim/modernGame';
import { buildSaveFile, MAX_SAVE_FILE_BYTES, parseSaveFile, readSaveFile, saveFileName } from '../src/modern/saves/saveFile';
import { AUTOSAVE_KEEP, SaveManager } from '../src/modern/saves/saveManager';
import { LocalSaveStore, MemorySaveStore } from '../src/modern/saves/saveStore';
import { safeThumb, SaveError, toSaveError } from '../src/modern/saves/saveTypes';

class FakeStorage {
  map = new Map<string, string>();
  constructor(public limit = Infinity) {}
  get length(): number {
    return this.map.size;
  }
  key(i: number): string | null {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    let used = k.length + v.length;
    for (const [kk, vv] of this.map) if (kk !== k) used += kk.length + vv.length;
    if (used > this.limit) throw Object.assign(new Error('dolu'), { name: 'QuotaExceededError' });
    this.map.set(k, String(v));
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
  clear(): void {
    this.map.clear();
  }
}

const newCity = (seed: number, name = 'Deneme'): ModernGame => {
  const g = ModernGame.create('marmar_koyu', seed, { startMoney: 100_000 });
  g.state.cityName = name;
  return g;
};

interface Rig {
  store: MemorySaveStore;
  ls: FakeStorage;
  alive: Set<string>;
  clock: { t: number };
  tab(session: string): SaveManager;
}
function rig(store = new MemorySaveStore(), ls = new FakeStorage()): Rig {
  const alive = new Set<string>();
  const clock = { t: 1_000_000 };
  return {
    store,
    ls,
    alive,
    clock,
    tab(session) {
      alive.add(session);
      return new SaveManager({
        session,
        localStorage: ls as unknown as Storage,
        openStore: async () => store,
        aliveSessions: async () => alive,
        now: () => (clock.t += 1000),
      });
    },
  };
}
const code = async (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', (e) => toSaveError(e).code);

describe('Kayıt yöneticisi', () => {
  it('iki şehir yan yana saklanır, ayrı ayrı ve birebir açılır', async () => {
    const m = rig().tab('a');
    const g1 = newCity(1, 'Birinci');
    const g2 = newCity(2, 'İkinci');
    const s1 = await m.saveManual(g1, 'Birinci', null);
    const s2 = await m.saveManual(g2, 'İkinci', null);
    expect(m.list().map((x) => x.name)).toEqual(['İkinci', 'Birinci']);
    expect((await m.load(s1.id)).game.serialize()).toBe(g1.serialize());
    expect((await m.load(s2.id)).game.serialize()).toBe(g2.serialize());
    expect(m.newest()?.id).toBe(s2.id);
    await m.remove(s2.id);
    expect(await code(m.load(s2.id))).toBe('missing');
    expect(m.newest()?.id).toBe(s1.id);
  });

  it('otomatik kayıtlar döner: şehir başına son kayıtlar kalır, adlandırılmış kayıt ve başka şehir etkilenmez', async () => {
    const m = rig().tab('a');
    const g = newCity(1);
    const other = newCity(2);
    await m.saveManual(g, 'Elle', null);
    await m.saveAuto(other);
    for (let i = 0; i < 6; i++) {
      g.stepDay();
      await m.saveAuto(g);
    }
    const mine = m.list().filter((x) => x.kind === 'auto' && x.cityKey.endsWith(':1'));
    expect(mine).toHaveLength(AUTOSAVE_KEEP);
    expect(mine.map((x) => x.tick)).toEqual([g.state.tick, g.state.tick - 1, g.state.tick - 2]);
    expect(m.list().filter((x) => x.cityKey.endsWith(':2'))).toHaveLength(1);
    expect(m.list().filter((x) => x.kind === 'manual')).toHaveLength(1);
  });

  it('iki sekme birbirinin kaydını sessizce ezmez', async () => {
    const r = rig();
    const a = r.tab('a');
    const b = r.tab('b');
    const g = newCity(1);
    const first = await a.saveManual(g, 'Ortak', null);
    await b.init();
    const gb = (await b.load(first.id)).game;
    gb.stepDays(5);
    await b.saveManual(gb, 'Ortak', first);
    // a eski sürümü biliyor: üzerine yazamaz
    expect(await code(a.saveManual(g, 'Ortak', first))).toBe('conflict');
    expect((await a.load(first.id)).game.state.tick).toBe(gb.state.tick);
    // Açık diğer sekmenin otomatik kayıtları ayıklanmaz
    await a.saveAuto(g);
    await a.saveExit(g);
    for (let i = 0; i < 6; i++) await b.saveAuto(gb);
    await b.saveExit(gb);
    expect((await r.store.list()).filter((m) => m.kind === 'auto' && m.session === 'a')).toHaveLength(1);
    expect((await r.store.list()).filter((m) => m.kind === 'exit')).toHaveLength(2);
    // Sekme kapanınca onunkiler de sıradan eski kayıt sayılır
    r.alive.delete('a');
    await b.saveAuto(gb);
    expect((await r.store.list()).filter((m) => m.kind === 'auto')).toHaveLength(AUTOSAVE_KEEP);
  });

  it('eski tek kayıt bir kez taşınır; özgün ancak doğrulamadan sonra silinir', async () => {
    const r = rig();
    const old = newCity(7, 'Eski Şehir');
    const raw = old.serialize();
    r.ls.setItem(MODERN_SAVE_KEY, raw);
    const m = r.tab('a');
    expect(m.hasAny()).toBe(true);
    await m.init();
    expect(m.list()).toHaveLength(1);
    expect(m.newest()?.name).toBe('Eski Şehir');
    expect((await m.load(m.newest()!.id)).game.serialize()).toBe(raw);
    expect(r.ls.getItem(MODERN_SAVE_KEY)).toBeNull();
    // Silinen kopya geri gelmez; aynı içerik yeniden taşınmaz
    await m.remove(m.newest()!.id);
    r.ls.setItem(MODERN_SAVE_KEY, raw);
    const again = r.tab('b');
    await again.init();
    expect(again.list().filter((x) => x.id !== 'legacy')).toHaveLength(0);
  });

  it('taşıma başarısızsa özgün kayıt yerinde kalır ve oradan açılır', async () => {
    const r = rig(new MemorySaveStore(1000));
    const raw = newCity(7, 'Eski Şehir').serialize();
    r.ls.setItem(MODERN_SAVE_KEY, raw);
    const m = r.tab('a');
    await m.init();
    expect(r.ls.getItem(MODERN_SAVE_KEY)).toBe(raw);
    expect((await m.load(m.newest()!.id)).game.serialize()).toBe(raw);

    // Depo yazdığını sanıp bozuk okursa da özgün silinmez
    class Lossy extends MemorySaveStore {
      override async get(id: string) {
        const rec = await super.get(id);
        return rec ? { ...rec, payload: rec.payload.slice(0, -1) } : null;
      }
    }
    const r2 = rig(new Lossy());
    r2.ls.setItem(MODERN_SAVE_KEY, raw);
    await r2.tab('a').init();
    expect(r2.ls.getItem(MODERN_SAVE_KEY)).toBe(raw);
  });

  it('okunamayan eski kayıt silinmez', async () => {
    const r = rig();
    r.ls.setItem(MODERN_SAVE_KEY, '{bozuk');
    const m = r.tab('a');
    await m.init();
    expect(m.list()).toHaveLength(0);
    expect(r.ls.getItem(MODERN_SAVE_KEY)).toBe('{bozuk');
  });

  it('sayfa kapanırken yarım kalan yazım sonraki açılışta geri alınır', async () => {
    const r = rig();
    // Depo yanıt vermeden sekme kapanıyor
    const dying = new SaveManager({
      session: 'x',
      localStorage: r.ls as unknown as Storage,
      openStore: () => new Promise(() => {}),
      now: () => (r.clock.t += 1000),
    });
    const g = newCity(3, 'Kapanan');
    void dying.saveExit(g, undefined, { id: 'm-1', rev: 'r1' }, true);
    expect([...r.ls.map.keys()].some((k) => k.includes('exit_x'))).toBe(true);
    const m = r.tab('y');
    await m.init();
    expect(m.newest()?.kind).toBe('exit');
    expect(m.newest()?.parent).toEqual({ id: 'm-1', rev: 'r1' });
    expect((await m.load(m.newest()!.id)).game.serialize()).toBe(g.serialize());
    expect([...r.ls.map.keys()].some((k) => k.includes('exit_x'))).toBe(false);
  });

  it('kota dolunca anlaşılır hata döner, var olan kayıt bozulmaz', async () => {
    const g = newCity(1);
    const size = g.serialize().length;
    const m = rig(new MemorySaveStore(size * 1.5)).tab('a');
    const first = await m.saveManual(g, 'İlk', null);
    expect(await code(m.saveManual(newCity(2), 'Sığmaz', null))).toBe('quota');
    expect((await m.load(first.id)).game.serialize()).toBe(g.serialize());

    const ls = new FakeStorage(size * 1.5);
    const local = new LocalSaveStore(ls as unknown as Storage);
    const meta = { ...first, id: 'q' };
    await local.put(meta, g.serialize());
    expect(await code(local.put({ ...meta, id: 'q2' }, g.serialize()))).toBe('quota');
    expect((await local.list()).map((x) => x.id)).toEqual(['q']);
    expect((await local.get('q'))?.payload).toBe(g.serialize());
  });

  it('otomatik kayıt aralığı saklanır, geçersiz değer varsayılana döner', () => {
    const r = rig();
    const m = r.tab('a');
    expect(m.autosaveMinutes).toBe(5);
    m.setAutosaveMinutes(0);
    expect(m.autosaveMinutes).toBe(0);
    m.setAutosaveMinutes(77);
    expect(m.autosaveMinutes).toBe(5);
  });
});

describe('Kayıt dosyası', () => {
  const game = newCity(11, 'Dosya Şehri');
  game.stepDays(3);
  const payload = game.serialize();
  const meta = { name: 'Dosya <b>Şehri</b>', savedAt: 1_700_000_000_000, date: game.state.date };
  const text = buildSaveFile(meta, payload);
  const fail = (t: string): string => {
    try {
      parseSaveFile(t);
      return 'ok';
    } catch (e) {
      return e instanceof SaveError ? e.code : `beklenmeyen: ${String(e)}`;
    }
  };
  /** Dosyayı değiştirip hata kodunu döndürür. */
  const mutate = (fn: (g: Record<string, any>, file: Record<string, any>) => void): string => {
    const f = JSON.parse(text);
    fn(f.game, f);
    return fail(JSON.stringify(f));
  };

  it('dışa aktarılan dosya aynı şehri geri verir', () => {
    const imp = parseSaveFile(text);
    expect(imp.name).toBe('Dosya <b>Şehri</b>');
    expect(imp.game.serialize()).toBe(payload);
    // Zarfsız ham kayıt da kabul edilir
    expect(parseSaveFile(payload).name).toBe('Dosya Şehri');
    expect(saveFileName({ ...meta, name: 'Işık Köyü / 2' })).toMatch(/^kentora-isik-koyu-2-\d+-\d\d-\d\d\.json$/);
  });

  it('bozuk, yabancı ve fazla büyük dosyalar reddedilir', async () => {
    expect(fail('merhaba')).toBe('notSave');
    expect(fail('[]')).toBe('notSave');
    expect(fail('{}')).toBe('notSave');
    expect(fail(text.slice(0, text.length >> 1))).toBe('notSave');
    expect(mutate((_, f) => (f.version = 99))).toBe('version');
    expect(mutate((g) => (g.version = 2))).toBe('version');
    expect(await code(readSaveFile({ size: MAX_SAVE_FILE_BYTES + 1, text: async () => text }))).toBe('tooLarge');
  });

  it('şeması bozuk şehirler reddedilir', () => {
    expect(mutate((g) => delete g.demand)).toBe('corrupt');
    expect(mutate((g) => (g.money = '5'))).toBe('corrupt');
    expect(mutate((g) => (g.money = null))).toBe('corrupt');
    expect(mutate((g) => (g.grid.w = 100000))).toBe('corrupt');
    expect(mutate((g) => (g.grid.road = g.grid.road.slice(4)))).toBe('corrupt');
    expect(mutate((g) => (g.grid.terrain = '<' + g.grid.terrain.slice(1)))).toBe('corrupt');
    expect(mutate((g) => (g.buildings = [{ id: 1 }]))).toBe('corrupt');
    expect(mutate((g) => (g.externals = null))).toBe('corrupt');
    expect(mutate((g) => (g.districts = [{ id: 1, name: 'x', color: 'url(https://example.com/x)', policies: [] }]))).toBe('corrupt');
    expect(fail(text.replace('"options":{', '"options":{"__proto__":{"x":1},'))).toBe('corrupt');
  });

  it('önizleme yalnız gömülü bit eşlem olabilir', () => {
    expect(safeThumb('data:image/jpeg;base64,AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(safeThumb('data:image/svg+xml;base64,AAAA')).toBeUndefined();
    expect(safeThumb('https://example.com/a.png')).toBeUndefined();
    expect(safeThumb('data:image/png;base64,AA"onerror="x')).toBeUndefined();
    const f = JSON.parse(text);
    f.thumb = 'javascript:alert(1)';
    expect(parseSaveFile(JSON.stringify(f)).thumb).toBeUndefined();
  });
});
