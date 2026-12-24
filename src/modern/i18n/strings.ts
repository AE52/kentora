// Kentora — tüm sözlük dosyalarını tek tabloda birleştirir.
// Her alan kendi önekini kullanır: common. · shell. · cat. · sim. · ctrl. · ui. · save. · gfx. · touch.

import type { StringPair, StringTable } from './define';
import { CATALOG_STRINGS } from './dict/catalog';
import { COMMON_STRINGS } from './dict/common';
import { CONTROLLER_STRINGS } from './dict/controller';
import { MINIMAP_STRINGS } from './dict/minimap';
import { GRAPHICS_STRINGS } from './dict/graphics';
import { SAVE_STRINGS } from './dict/saves';
import { EMERGENCY_STRINGS } from './dict/emergencies';
import { WATER_STRINGS } from './dict/water';
import { TAXI_STRINGS } from './dict/taxi';
import { SHELL_STRINGS } from './dict/shell';
import { SHORTCUT_STRINGS } from './dict/shortcuts';
import { TUTORIAL_STRINGS } from './dict/tutorial';
import { GOAL_STRINGS } from './dict/goals';
import { SIM_STRINGS } from './dict/sim';
import { TOUCH_STRINGS } from './dict/touch';
import { UI_STRINGS } from './dict/ui';

export const STRING_SOURCES: Readonly<Record<string, StringTable>> = {
  common: COMMON_STRINGS,
  shell: SHELL_STRINGS,
  catalog: CATALOG_STRINGS,
  sim: SIM_STRINGS,
  controller: CONTROLLER_STRINGS,
  ui: UI_STRINGS,
  shortcuts: SHORTCUT_STRINGS,
  minimap: MINIMAP_STRINGS,
  tutorial: TUTORIAL_STRINGS,
  goals: GOAL_STRINGS,
  saves: SAVE_STRINGS,
  graphics: GRAPHICS_STRINGS,
  touch: TOUCH_STRINGS,
  emergencies: EMERGENCY_STRINGS,
  water: WATER_STRINGS,
  taxi: TAXI_STRINGS,
};

/** Birden fazla sözlük dosyasında tanımlanan anahtarlar (test boş olmasını bekler). */
export const DUPLICATE_KEYS: string[] = [];

function merge(): Record<string, StringPair> {
  const out: Record<string, StringPair> = {};
  for (const table of Object.values(STRING_SOURCES)) {
    for (const [k, v] of Object.entries(table)) {
      if (k in out) DUPLICATE_KEYS.push(k);
      out[k] = v;
    }
  }
  return out;
}

export const ALL_STRINGS: Readonly<Record<string, StringPair>> = merge();
