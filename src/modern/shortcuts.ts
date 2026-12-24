// Kentora — Klavye kısayolları tablosu.
//
// Tek kaynak: denetleyici tuşları bu tablodan çalıştırır, `?` penceresi aynı tabloyu listeler, düğme ipuçları
// da tuşu buradan alır. Yeni bir kısayol yalnız buraya eklenir; pencere kendiliğinden güncellenir.
//
// Klavye düzeni: harfler basılan karaktere (e.key) göre eşleşir; böylece Türkçe Q/F düzeninde de tuşun
// üstünde yazan harf geçerlidir. Latin olmayan düzenlerde (Kiril, Yunan…) ve rakamı Shift isteyen
// düzenlerde tuşun konumu (e.code) kullanılır. `?` düzene göre başka tuştadır, bu yüzden F1 de aynı işi yapar.

import { t } from './i18n/i18n';
import type { ModernController, ModernToolbarCategory } from './modernController';

export type ShortcutGroup = 'time' | 'build' | 'edit' | 'panels' | 'camera';
export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = ['build', 'edit', 'time', 'panels', 'camera'];

export interface ShortcutCombo {
  /** `normalizeKey` çıktısı (küçük harf) ya da fare hareketi için sözlük anahtarı (`mouse`). */
  key: string;
  /** Ctrl (Mac'te ⌘) */
  mod?: boolean;
  shift?: boolean;
}

export interface ModernShortcut {
  /** Açıklaması `sc.<id>` anahtarındadır. */
  id: string;
  group: ShortcutGroup;
  combos: readonly ShortcutCombo[];
  /** Yoksa satır yalnız bilgidir: girdi başka yerde (kamera, işaretçi) işlenir. */
  run?: (c: ModernController) => void;
  /** Koşul sağlanmazsa tuş yok sayılır. */
  when?: (c: ModernController) => boolean;
  /** Harita düzenleyicide de geçerli. */
  editor?: boolean;
  /** Fotoğraf modunda (arayüz gizliyken) da geçerli. */
  photo?: boolean;
  /** Basılı tutunca tekrarlar. */
  repeat?: boolean;
}

/** Kamera kaydırma tuşları — modernCamera aynı listeyi kullanır. */
export const CAMERA_PAN_KEYS = {
  up: ['w', 'arrowup'],
  left: ['a', 'arrowleft'],
  down: ['s', 'arrowdown'],
  right: ['d', 'arrowright'],
} as const;

const key = (k: string): ShortcutCombo => ({ key: k });
const mod = (k: string, shift = false): ShortcutCombo => (shift ? { key: k, mod: true, shift } : { key: k, mod: true });

/** Kategori kısayolları: WASD ve hız/görünüm tuşlarıyla çakışmayan, Türkçe Q ve F düzeninde de bulunan harfler. */
const CATEGORY_KEYS: readonly (readonly [ModernToolbarCategory, string])[] = [
  ['roads', 'r'],
  ['zones', 'z'],
  ['power', 'e'],
  ['water', 'q'],
  ['services', 'h'],
  ['park', 'p'],
  ['transit', 't'],
  ['terraform', 'l'],
];

export const MODERN_SHORTCUTS: readonly ModernShortcut[] = [
  ...CATEGORY_KEYS.map(
    ([cat, k]): ModernShortcut => ({
      id: `cat.${cat}`,
      group: 'build',
      combos: [key(k)],
      run: (c) => c.selectCategory(cat),
    }),
  ),
  {
    id: 'cat.bulldoze',
    group: 'build',
    combos: [key('b')],
    editor: true,
    run: (c) => (c.mapEditorMode ? c.setTool({ kind: 'bulldoze' }) : c.selectCategory('bulldoze')),
  },

  { id: 'undo', group: 'edit', combos: [mod('z')], editor: true, repeat: true, run: (c) => c.undoLastAction() },
  {
    id: 'redo',
    group: 'edit',
    combos: [mod('y'), mod('z', true)],
    editor: true,
    repeat: true,
    run: (c) => c.redoLastAction(),
  },
  {
    id: 'save',
    group: 'edit',
    combos: [mod('s')],
    editor: true,
    photo: true,
    run: (c) => void (c.mapEditorMode ? c.saveEditorMap() : c.saveCity()),
  },
  {
    id: 'roadUp',
    group: 'edit',
    combos: [key('pageup')],
    editor: true,
    repeat: true,
    when: (c) => c.tool.kind === 'road',
    run: (c) => c.stepRoadLevel(1),
  },
  {
    id: 'roadDown',
    group: 'edit',
    combos: [key('pagedown')],
    editor: true,
    repeat: true,
    when: (c) => c.tool.kind === 'road',
    run: (c) => c.stepRoadLevel(-1),
  },
  { id: 'axisLock', group: 'edit', combos: [key('shift')], editor: true },
  {
    id: 'finishLine',
    group: 'edit',
    combos: [key('enter')],
    when: (c) => c.tool.kind === 'transit_line' && c.transitStops.length >= 2,
    run: (c) => c.finishTransitLine(),
  },

  { id: 'pause', group: 'time', combos: [key(' ')], photo: true, run: (c) => c.togglePause() },
  { id: 'speed1', group: 'time', combos: [key('1')], photo: true, run: (c) => c.setSpeed(1) },
  { id: 'speed2', group: 'time', combos: [key('2')], photo: true, run: (c) => c.setSpeed(2) },
  { id: 'speed3', group: 'time', combos: [key('3')], photo: true, run: (c) => c.setSpeed(3) },

  { id: 'budget', group: 'panels', combos: [key('c')], run: (c) => c.setDrawer('budget') },
  { id: 'goals', group: 'panels', combos: [key('g')], run: (c) => c.setDrawer('goals') },
  { id: 'overlays', group: 'panels', combos: [key('v')], run: (c) => c.toggleOverlayMenu() },
  { id: 'minimap', group: 'panels', combos: [key('m')], run: (c) => c.toggleMinimap() },
  { id: 'photo', group: 'panels', combos: [key('f'), key('f9')], photo: true, run: (c) => c.toggleHudHidden() },
  { id: 'help', group: 'panels', combos: [key('?'), key('f1')], editor: true, run: (c) => c.toggleShortcuts() },
  { id: 'escape', group: 'panels', combos: [key('escape')], editor: true, photo: true, run: (c) => c.handleEscape() },

  { id: 'pan', group: 'camera', combos: [key('w'), key('a'), key('s'), key('d')], editor: true, photo: true },
  {
    id: 'panArrows',
    group: 'camera',
    combos: [key('arrowup'), key('arrowleft'), key('arrowdown'), key('arrowright')],
    editor: true,
    photo: true,
  },
  { id: 'panDrag', group: 'camera', combos: [key('mouse.drag')], editor: true, photo: true },
  { id: 'zoom', group: 'camera', combos: [key('mouse.wheel')], editor: true, photo: true },
];

interface KeyLike {
  key: string;
  code?: string;
  shiftKey?: boolean;
}

const NON_LATIN_LETTER = /^(?!\p{Script=Latin})\p{L}$/u;

/** Olayı klavye düzeninden bağımsız tuş adına çevirir. */
export function normalizeKey(e: KeyLike): string {
  const k = e.key;
  const code = e.code ?? '';
  if (NON_LATIN_LETTER.test(k) && /^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (!e.shiftKey && !/^[0-9]$/.test(k) && /^Digit[0-9]$/.test(code)) return code.slice(5);
  return k.toLowerCase();
}

/** Yazı yazılan alan mı? Kaydırıcı ve onay kutusu yazı alanı değildir; odak onlarda kalınca kısayollar çalışmalı. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as (HTMLElement & { type?: string }) | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(el.type ?? 'text');
}

/** Odaktaki kaydırıcı / onay kutusu / düğmenin kendi kullandığı tuşlar. */
function usedByFocusedControl(target: EventTarget | null, k: string): boolean {
  const el = target as (HTMLElement & { type?: string }) | null;
  if (!el || typeof el.tagName !== 'string' || el.tagName.toUpperCase() !== 'INPUT') return false;
  return k === ' ' || k === 'enter' || k.startsWith('arrow') || k.startsWith('page');
}

export function comboMatches(c: ShortcutCombo, e: KeyboardEvent): boolean {
  if (e.altKey) return false; // AltGr (Türkçe Q'da @, €…) da buraya düşer
  if (Boolean(c.mod) !== (e.ctrlKey || e.metaKey)) return false;
  if (c.mod && Boolean(c.shift) !== e.shiftKey) return false;
  return normalizeKey(e) === c.key;
}

export function findShortcut(e: KeyboardEvent): ModernShortcut | null {
  return MODERN_SHORTCUTS.find((s) => s.run && s.combos.some((c) => comboMatches(c, e))) ?? null;
}

/** Kısayolun şu anki ekranda (şehir / harita düzenleyici) geçerli olup olmadığı. */
export function shortcutAvailable(s: ModernShortcut, c: ModernController): boolean {
  return !c.mapEditorMode || Boolean(s.editor);
}

/** Tuşu çalıştırır; olay işlendiyse true. */
export function runShortcut(c: ModernController, e: KeyboardEvent): boolean {
  const s = findShortcut(e);
  if (!s || !s.run || !shortcutAvailable(s, c)) return false;
  if (usedByFocusedControl(e.target, normalizeKey(e))) return false;
  if (c.shortcutsOpen && s.id !== 'help' && s.id !== 'escape') return false;
  if (c.hudHidden && !s.photo) return false;
  if (s.when && !s.when(c)) return false;
  e.preventDefault();
  if (e.repeat && !s.repeat) return true;
  s.run(c);
  return true;
}

const IS_MAC =
  typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');

const SYMBOL_KEYS: Readonly<Record<string, string>> = {
  arrowup: '↑',
  arrowleft: '←',
  arrowdown: '↓',
  arrowright: '→',
  pageup: 'PgUp',
  pagedown: 'PgDn',
  shift: 'Shift',
  enter: 'Enter',
  escape: 'Esc',
};

function keyCap(k: string): string {
  if (k === ' ') return t('sc.key.space');
  if (k.startsWith('mouse.')) return t(`sc.key.${k}`);
  return SYMBOL_KEYS[k] ?? k.toUpperCase();
}

/** Kombinasyonun tuş kapakları (ör. ['Ctrl', 'Shift', 'Z']). */
export function comboCaps(c: ShortcutCombo): string[] {
  return [...(c.mod ? [IS_MAC ? '⌘' : 'Ctrl'] : []), ...(c.shift ? ['Shift'] : []), keyCap(c.key)];
}

/** Düğme ipucuna kısayolu ekler: "Yollar (R)". */
export function withShortcut(title: string, id: string): string {
  const s = MODERN_SHORTCUTS.find((it) => it.id === id);
  return s ? `${title} (${comboCaps(s.combos[0]).join('+')})` : title;
}
