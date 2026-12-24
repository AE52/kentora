import { describe, expect, it } from 'vitest';
import { ModernGame } from '../src/modern/sim/modernGame';
import {
  CAMERA_PAN_KEYS,
  comboMatches,
  findShortcut,
  isTypingTarget,
  MODERN_SHORTCUTS,
  normalizeKey,
  type ShortcutCombo,
} from '../src/modern/shortcuts';
import { hasKey } from '../src/modern/i18n/i18n';

type Pt = { x: number; y: number };

function line(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  return Array.from({ length: n + 1 }, (_, i) => ({
    x: Math.round(x0 + ((x1 - x0) * i) / Math.max(1, n)),
    y: Math.round(y0 + ((y1 - y0) * i) / Math.max(1, n)),
  }));
}

function rect(x0: number, y0: number, x1: number, y1: number): Pt[] {
  const out: Pt[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
  return out;
}

function findSpot(game: ModernGame, id: string): Pt {
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  for (let r = 6; r < 45; r++) {
    for (let y = ay - r; y <= ay + r; y++) {
      for (let x = ax - r; x <= ax + r; x++) {
        if (Math.max(Math.abs(x - ax), Math.abs(y - ay)) === r && game.canPlaceBuilding(id, x, y).ok) return { x, y };
      }
    }
  }
  throw new Error(`yer yok: ${id}`);
}

/** Yol + imar + elektrik + su kurulmuş, birkaç ay büyümüş şehir. */
function grownCity(months = 3): { game: ModernGame; ax: number; ay: number } {
  const game = ModernGame.create('marmar_koyu', 424242, { startMoney: 400_000 });
  const { x: ax, y: ay } = game.state.externals.starterAnchor;
  expect(game.placeRoadCells(line(ax - 10, ay + 6, ax + 10, ay + 6), 'road_2l').ok).toBe(true);
  game.paintZoneCells(rect(ax - 9, ay + 3, ax - 1, ay + 5), 'res_low');
  game.paintZoneCells(rect(ax - 9, ay + 7, ax - 1, ay + 9), 'res_low');
  game.paintZoneCells(rect(ax + 1, ay + 3, ax + 9, ay + 5), 'com_low');
  const wind = findSpot(game, 'wind_turbine');
  game.placeBuilding('wind_turbine', wind.x, wind.y);
  game.placePowerLine(line(wind.x, wind.y, ax, ay + 6));
  const pump = findSpot(game, 'water_pump');
  game.placeBuilding('water_pump', pump.x, pump.y);
  game.placePipeLine(line(pump.x, pump.y, ax, ay + 6));
  game.placePipeLine(line(ax - 10, ay + 6, ax + 10, ay + 6));
  game.placePowerLine(line(ax, ay + 6, pump.x, pump.y));
  game.stepMonths(months);
  return { game, ax, ay };
}

/** İki kaydın farklı alanları (hata çıktısı base64 yığını olmasın). */
function diff(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'grid') out.push(...diff(a.grid as Record<string, unknown>, b.grid as Record<string, unknown>).map((f) => `grid.${f}`));
    else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(k);
  }
  return out;
}

const zonedCount = (g: ModernGame) => g.state.buildings.filter((b) => b.zone !== 'none').length;

describe('Yineleme (redo)', () => {
  it('her işlem türünde geri al → yinele kaydı birebir aynı hâle getirir', () => {
    const { game, ax, ay } = grownCity();
    expect(zonedCount(game)).toBeGreaterThan(3);
    const steps: Array<[string, () => { ok: boolean }]> = [
      ['yol', () => game.placeRoadCells(line(ax - 12, ay + 12, ax + 12, ay + 12), 'road_2l')],
      ['imar', () => game.paintZoneCells(rect(ax - 8, ay + 13, ax, ay + 14), 'ind')],
      ['dönüşüm', () => game.paintZoneCells(rect(ax - 9, ay + 3, ax - 1, ay + 5), 'com_low')],
      ['imar silme', () => game.paintZoneCells(rect(ax - 9, ay + 7, ax - 1, ay + 9), 'none')],
      ['boru', () => game.placePipeLine(line(ax - 12, ay + 12, ax + 12, ay + 12))],
      ['hat', () => game.placePowerLine(line(ax - 12, ay + 17, ax + 6, ay + 17))],
      ['arazi', () => game.terraformCells('raise', rect(ax + 2, ay + 18, ax + 6, ay + 21))],
    ];
    const mismatches: Record<string, string[]> = {};
    for (const [name, run] of steps) {
      expect(run().ok, name).toBe(true);
      const done = game.serialize();
      expect(game.undoLastAction().ok, name).toBe(true);
      expect(game.serialize(), name).not.toBe(done);
      expect(game.canRedo(), name).toBe(true);
      expect(game.redoLastAction().ok, name).toBe(true);
      expect(game.canRedo(), name).toBe(false);
      const d = diff(JSON.parse(game.serialize()), JSON.parse(done));
      if (d.length > 0) mismatches[name] = d;
    }
    expect(mismatches).toEqual({});
  });

  it('art arda geri alınanlar sırayla yinelenir ve yeniden geri alınabilir', () => {
    const { game, ax, ay } = grownCity(1);
    const s0 = JSON.parse(game.serialize());
    game.placeRoadCells(line(ax - 12, ay + 12, ax + 12, ay + 12), 'road_2l');
    const s1 = JSON.parse(game.serialize());
    game.paintZoneCells(rect(ax - 8, ay + 13, ax + 8, ay + 14), 'res_low');
    const s2 = JSON.parse(game.serialize());
    game.undoLastAction();
    game.undoLastAction();
    expect(game.state.money).toBe(s0.money);
    game.redoLastAction();
    expect(diff(JSON.parse(game.serialize()), s1)).toEqual([]);
    game.redoLastAction();
    expect(diff(JSON.parse(game.serialize()), s2)).toEqual([]);
    game.undoLastAction();
    game.undoLastAction();
    expect(game.state.money).toBe(s0.money);
    expect(JSON.parse(game.serialize()).grid.road).toBe(s0.grid.road);
  });

  it('arazi fırçası darbesi tek adımda yinelenir', () => {
    const { game, ax, ay } = grownCity(0);
    for (let i = 0; i < 5; i++) {
      expect(
        game.terraformBrush({ mode: 'raise', x: ax + 4, y: ay + 20, size: 5, strength: 2, strokeId: 7 }).ok,
      ).toBe(true);
    }
    game.finishTerraformStroke();
    const heights = [...game.state.grid.height];
    const money = game.state.money;
    game.undoLastAction();
    expect(game.state.money).toBeGreaterThan(money);
    expect(game.redoLastAction().ok).toBe(true);
    expect([...game.state.grid.height]).toEqual(heights);
    expect(game.state.money).toBe(money);
  });

  it('yeni işlem yineleme geçmişini temizler (geri alınamayan işlemler dahil)', () => {
    const { game, ax, ay } = grownCity(0);
    const spot = findSpot(game, 'city_park');
    const actions: Array<() => { ok: boolean }> = [
      () => game.placePipeLine(line(ax - 12, ay + 20, ax - 4, ay + 20)),
      () => game.placeBuilding('city_park', spot.x, spot.y),
      () => game.bulldozeCells([{ x: spot.x, y: spot.y }]),
      () => game.setIntersectionConfig(ax, ay + 6, { mode: 'priority', greenSec: 30 }),
    ];
    for (const act of actions) {
      game.placeRoadCells(line(ax - 12, ay + 14, ax + 12, ay + 14), 'road_2l');
      game.undoLastAction();
      expect(game.canRedo()).toBe(true);
      expect(act().ok).toBe(true);
      expect(game.canRedo()).toBe(false);
      expect(game.redoLastAction().ok).toBe(false);
    }
  });

  it('araya zaman girince: para yetmezse reddeder ve geçmişi korur', () => {
    const { game, ax, ay } = grownCity(0);
    game.placeRoadCells(line(ax - 12, ay + 14, ax + 12, ay + 14), 'road_2l');
    game.undoLastAction();
    game.state.money = 5;
    const before = game.serialize();
    expect(game.redoLastAction().ok).toBe(false);
    expect(game.serialize()).toBe(before);
    expect(game.canRedo()).toBe(true);
    game.state.money = 50_000;
    expect(game.redoLastAction().ok).toBe(true);
  });

  it('araya zaman girince: yolun yerine bina yapıldıysa hiçbir şeyi bozmadan reddeder', () => {
    const { game, ax, ay } = grownCity(0);
    // Boş imarın ortasına yol → geri al → imarda bina büyür → yolu yineleme
    expect(game.placeRoadCells(line(ax - 8, ay + 4, ax - 2, ay + 4), 'road_2l').ok).toBe(true);
    game.undoLastAction();
    game.stepMonths(3);
    const occupied = line(ax - 8, ay + 4, ax - 2, ay + 4).some((c) => game.getBuildingAt(c.x, c.y));
    expect(occupied).toBe(true);
    const before = game.serialize();
    const res = game.redoLastAction();
    expect(res.ok).toBe(false);
    expect(res.reason).toContain('bina');
    expect(game.serialize()).toBe(before);
    expect(game.canRedo()).toBe(false);
  });

  it('araya zaman girince: silinen imarın yinelemesi yeni büyüyen binaları da kaldırır', () => {
    const { game, ax, ay } = grownCity(0);
    expect(game.paintZoneCells(rect(ax - 9, ay + 3, ax - 1, ay + 5), 'none').ok).toBe(true);
    game.undoLastAction();
    game.stepMonths(3);
    const inRect = () => rect(ax - 9, ay + 3, ax - 1, ay + 5).filter((c) => game.getBuildingAt(c.x, c.y)).length;
    expect(inRect()).toBeGreaterThan(0);
    expect(game.redoLastAction().ok).toBe(true);
    expect(inRect()).toBe(0);
    // Ve bu yineleme de geri alınabilir: binalar geri gelir
    expect(game.undoLastAction().ok).toBe(true);
    expect(inRect()).toBeGreaterThan(0);
  });
});

function ev(over: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return { code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: null, ...over } as KeyboardEvent;
}

function eventFor(c: ShortcutCombo): KeyboardEvent {
  return ev({ key: c.shift ? c.key.toUpperCase() : c.key, ctrlKey: Boolean(c.mod), shiftKey: Boolean(c.shift) || c.key === '?' });
}

describe('Kısayol tablosu', () => {
  it('listelenen her tuş kendi kısayolunu çalıştırır; çakışma yok', () => {
    for (const s of MODERN_SHORTCUTS) {
      if (!s.run) continue;
      for (const c of s.combos) expect(findShortcut(eventFor(c))?.id, `${s.id}:${c.key}`).toBe(s.id);
    }
  });

  it('kamera tuşları kısayollarla çakışmaz ve pencerede listelenir', () => {
    const listed = MODERN_SHORTCUTS.filter((s) => s.group === 'camera').flatMap((s) => s.combos.map((c) => c.key));
    for (const k of Object.values(CAMERA_PAN_KEYS).flat()) {
      expect(findShortcut(ev({ key: k }))).toBeNull();
      expect(listed).toContain(k);
    }
  });

  it('her kısayolun açıklaması iki dilde var', () => {
    for (const s of MODERN_SHORTCUTS) expect(hasKey(`sc.${s.id}`), s.id).toBe(true);
  });

  it('Türkçe klavye, AltGr ve Latin olmayan düzenler', () => {
    // Türkçe Q: ? = Shift + Minus konumu; F1 de açar
    expect(findShortcut(ev({ key: '?', code: 'Minus', shiftKey: true }))?.id).toBe('help');
    expect(findShortcut(ev({ key: 'F1', code: 'F1' }))?.id).toBe('help');
    // Türkçe F: E konumunda ğ var → elektrik aracı açılmamalı; e yazan tuş açmalı
    expect(findShortcut(ev({ key: 'ğ', code: 'KeyE' }))).toBeNull();
    expect(findShortcut(ev({ key: 'e', code: 'KeyD' }))?.id).toBe('cat.power');
    // AltGr+Q (@) ve AltGr+E (€)
    expect(findShortcut(ev({ key: '@', code: 'KeyQ', ctrlKey: true, altKey: true }))).toBeNull();
    // Kiril düzeni konuma göre
    expect(normalizeKey({ key: 'к', code: 'KeyR' })).toBe('r');
    // Rakamı Shift isteyen düzen
    expect(findShortcut(ev({ key: '&', code: 'Digit1' }))?.id).toBe('speed1');
    // Ctrl+F tarayıcı araması fotoğraf modunu açmaz
    expect(findShortcut(ev({ key: 'f', ctrlKey: true }))).toBeNull();
    expect(comboMatches({ key: 'z', mod: true }, ev({ key: 'Z', metaKey: true, shiftKey: true }))).toBe(false);
  });

  it('yazı alanı algılama', () => {
    const el = (tagName: string, type?: string) => ({ tagName, type }) as unknown as EventTarget;
    expect(isTypingTarget(el('INPUT', 'text'))).toBe(true);
    expect(isTypingTarget(el('TEXTAREA'))).toBe(true);
    expect(isTypingTarget(el('SELECT'))).toBe(true);
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isTypingTarget(el('INPUT', 'range'))).toBe(false);
    expect(isTypingTarget(el('CANVAS'))).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});
