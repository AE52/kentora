// Kentora — olay, su kirliliği ve taksi durumu kayıt yöneticisinden, dosyadan ve eski kayıt taşımasından sağ çıkar.
import { beforeAll, describe, expect, it } from 'vitest';
import { MODERN_SAVE_KEY, ModernGame } from '../src/modern/sim/modernGame';
import { buildSaveFile, parseSaveFile } from '../src/modern/saves/saveFile';
import { SaveManager } from '../src/modern/saves/saveManager';
import { MemorySaveStore } from '../src/modern/saves/saveStore';
import { SaveError } from '../src/modern/saves/saveTypes';
import { buildCity } from './modernCityFixture';

let payload = '';
let game: ModernGame;

function storage(init: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(init));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}
const manager = (ls: Storage): SaveManager => {
  const store = new MemorySaveStore();
  let t = 1_000_000;
  return new SaveManager({
    session: 'a',
    localStorage: ls,
    openStore: async () => store,
    aliveSessions: async () => new Set(['a']),
    now: () => (t += 1000),
  });
};

/** İki kopyayı ilerletip yeni durumların birebir aynı kaldığını sınar. */
function sameFuture(a: ModernGame, b: ModernGame): void {
  for (const k of ['emergencies', 'taxi', 'waterQuality'] as const) expect(b.state[k]).toEqual(a.state[k]);
  a.stepDays(40);
  b.stepDays(40);
  expect(b.serialize()).toBe(a.serialize());
}

beforeAll(() => {
  game = buildCity({ outfallDist: 3, buildings: [{ id: 'taxi_depot', dx: 7, dy: -3 }] }).game;
  game.stepDays(240);
  const homes = game.state.buildings.filter((b) => b.zone !== 'none' && b.construction >= 1);
  expect(game.startIncident('fire', homes[0].id)).toBe(true);
  expect(game.startIncident('crime', homes[homes.length - 1].id)).toBe(true);
  game.stepDays(2);
  // Sonradan eklenen alanların sırası yüklemede düzene girer; karşılaştırma metni bu sırayı kullanır
  payload = ModernGame.fromJSON(game.serialize()).serialize();
});

describe('Yeni şehir durumlarının kaydı', () => {
  it('deneme şehrinde üç durum da doludur', () => {
    const s = game.state;
    expect(s.emergencies!.incidents.some((i) => i.unit)).toBe(true);
    expect(s.taxi!.passengers).toBeGreaterThan(0);
    expect(s.waterQuality!.pol.some((v) => v > 0)).toBe(true);
    expect(s.waterQuality!.affected).toBeGreaterThan(0);
  });

  it('kayıt yöneticisinden aynen döner', async () => {
    const m = manager(storage());
    const meta = await m.saveManual(game, 'Olaylı', null);
    const loaded = (await m.load(meta.id)).game;
    expect(loaded.serialize()).toBe(payload);
    sameFuture(ModernGame.fromJSON(payload), loaded);
  });

  it('dosyaya aktarılıp geri alınınca aynen döner', () => {
    const file = buildSaveFile({ name: 'Olaylı', savedAt: 1_700_000_000_000 }, payload);
    const imp = parseSaveFile(file);
    expect(imp.game.serialize()).toBe(payload);
    sameFuture(ModernGame.fromJSON(payload), imp.game);
  });

  it('eski tek kayıt taşınırken durumlar korunur; bu alanları hiç olmayan kayıt da taşınır ve ilerler', async () => {
    const m = manager(storage({ [MODERN_SAVE_KEY]: payload }));
    await m.init();
    expect((await m.load(m.newest()!.id)).game.serialize()).toBe(payload);

    const raw = JSON.parse(payload);
    for (const k of ['emergencies', 'taxi', 'waterQuality']) delete raw[k];
    for (const b of raw.buildings) {
      delete b.waterPol;
      delete b.fireDamage;
    }
    const old = JSON.stringify(raw);
    const m2 = manager(storage({ [MODERN_SAVE_KEY]: old }));
    await m2.init();
    const g = (await m2.load(m2.newest()!.id)).game;
    g.stepDays(35);
    expect(g.state.taxi!.fleet).toBeGreaterThan(0);
    expect(g.state.waterQuality!.pol.length).toBe(g.state.grid.w * g.state.grid.h);
    expect(parseSaveFile(old).game.state.emergencies).toBeUndefined();
  });

  it('bozuk olay, taksi ve su verisi içeren dosya reddedilir', () => {
    const code = (fn: (g: Record<string, any>) => void): string => {
      const g = JSON.parse(payload);
      fn(g);
      try {
        parseSaveFile(JSON.stringify(g));
        return 'ok';
      } catch (e) {
        return e instanceof SaveError ? e.code : String(e);
      }
    };
    const busy = (g: Record<string, any>) => g.emergencies.incidents.find((i: any) => i.unit);
    expect(code(() => undefined)).toBe('ok');
    expect(code((g) => (busy(g).unit.path = [-1]))).toBe('corrupt');
    expect(code((g) => (busy(g).unit.path = null))).toBe('corrupt');
    expect(code((g) => (busy(g).x = 'a'))).toBe('corrupt');
    expect(code((g) => (g.emergencies.incidents[0].kind = 'x'))).toBe('corrupt');
    expect(code((g) => (g.emergencies.ruins = [{}]))).toBe('corrupt');
    expect(code((g) => (g.emergencies.current = {}))).toBe('corrupt');
    expect(code((g) => (g.taxi.depots = [null]))).toBe('corrupt');
    expect(code((g) => (g.taxi.history = ['<b>']))).toBe('corrupt');
    expect(code((g) => (g.waterQuality.pol = 'AAAA'))).toBe('corrupt');
  });
});
