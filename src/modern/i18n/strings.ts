// Kentora — tüm sözlük dosyalarını tek tabloda birleştirir.
// Her alan kendi önekini kullanır: common. · shell. · cat. · sim. · ctrl. · ui.

import type { StringPair, StringTable } from './define';
import { CATALOG_STRINGS } from './dict/catalog';
import { COMMON_STRINGS } from './dict/common';
import { CONTROLLER_STRINGS } from './dict/controller';
import { SHELL_STRINGS } from './dict/shell';
import { SIM_STRINGS } from './dict/sim';
import { UI_STRINGS } from './dict/ui';

export const STRING_SOURCES: Readonly<Record<string, StringTable>> = {
  common: COMMON_STRINGS,
  shell: SHELL_STRINGS,
  catalog: CATALOG_STRINGS,
  sim: SIM_STRINGS,
  controller: CONTROLLER_STRINGS,
  ui: UI_STRINGS,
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
