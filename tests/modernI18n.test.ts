import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG_EN_MISSING } from '../src/modern/i18n/dict/catalog';
import { interpolate, ref, translate } from '../src/modern/i18n/i18n';
import { ALL_STRINGS, DUPLICATE_KEYS } from '../src/modern/i18n/strings';

const PARAM_RE = /\{(\w+)(?:\|[^|{}]*\|[^|{}]*)?\}/g;

function paramNames(s: string): string[] {
  const names = new Set<string>();
  for (const m of s.matchAll(PARAM_RE)) names.add(m[1]);
  return [...names].sort();
}

describe('Kentora dil sözlükleri', () => {
  const entries = Object.entries(ALL_STRINGS);

  it('sözlükler dolu ve anahtarlar benzersiz', () => {
    expect(entries.length).toBeGreaterThan(100);
    expect(DUPLICATE_KEYS).toEqual([]);
  });

  it('katalog öğelerinin hepsinin İngilizce karşılığı var', () => {
    expect(CATALOG_EN_MISSING).toEqual([]);
  });

  it('her anahtar iki dilde de var ve boş değil', () => {
    const bad = entries
      .filter(([, pair]) => !Array.isArray(pair) || pair.length !== 2 || pair.some((v) => typeof v !== 'string' || !v.trim()))
      .map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it('yer tutucular (parametreler) iki dilde aynı', () => {
    const mismatched = entries
      .filter(([, [tr, en]]) => paramNames(tr).join(',') !== paramNames(en).join(','))
      .map(([k, [tr, en]]) => `${k}: tr{${paramNames(tr)}} en{${paramNames(en)}}`);
    expect(mismatched).toEqual([]);
  });

  it('İngilizce metinlerde Türkçeye özgü harf kalmadı (özel adlar hariç)', () => {
    // Katalogdaki özel yer/yapı adları ve dil adı ("Türkçe") bilinçli olarak korunur.
    const allowed = new Set(['common.lang.tr', 'cat.map.marmar_koyu.name', 'cat.map.dicleyaka.name', 'cat.map.bozdag.name']);
    const leaks = entries
      .filter(([k, [, en]]) => !allowed.has(k) && /[ğşıİĞŞ]/.test(en))
      .map(([k, [, en]]) => `${k}: ${en}`);
    expect(leaks).toEqual([]);
  });

  it('çeviri: yer tutucu, çoğul, iç içe başvuru ve sayı biçimi', () => {
    expect(interpolate('en', '{n} {n|building|buildings}', { n: 1 })).toBe('1 building');
    expect(interpolate('en', '{n} {n|building|buildings}', { n: 3 })).toBe('3 buildings');
    expect(interpolate('tr', 'Gerekli: {cost} ₵', { cost: 12500 })).toBe('Gerekli: 12.500 ₵');
    expect(interpolate('en', 'Needed: ₵{cost}', { cost: 12500 })).toBe('Needed: ₵12,500');
    expect(interpolate('en', '{a} / {missing}', { a: 'x' })).toBe('x / {missing}');
    expect(translate('en', 'common.month.2')).toBe('Feb');
    expect(translate('tr', 'common.month.2')).toBe('Şub');
    expect(interpolate('en', 'In {m}', { m: ref('common.month.8') })).toBe('In Aug');
  });
});

// ---------------------------------------------------------------------------------------------------------
// Kaynak taraması: arayüz dosyalarında (yorumlar dışında) Türkçe harf geçen metin kalmamalı.
// ---------------------------------------------------------------------------------------------------------

const ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS = ['src/modern/ui', 'src/shell'];
const TURKISH = /[ğüşıöçĞÜŞİÖÇ]/;
/** Bilinçli olarak bırakılan (çevrilmeyen) kısa ifadeler — gerçekten gerekiyorsa buraya ekleyin. */
const WHITELIST: readonly string[] = [];

/** Yorumları boşlukla değiştirir; dizge, şablon ve JSX metinleri kalır (satır numaraları korunur). */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  const n = src.length;
  // durum yığını: 'code' | 'tpl' (şablon dizgesi) — `${` ile code'a geçilir
  const stack: ('code' | 'tpl')[] = ['code'];
  const braceDepth: number[] = [0];
  while (i < n) {
    const mode = stack[stack.length - 1];
    const c = src[i];
    const c2 = src[i + 1];
    if (mode === 'tpl') {
      if (c === '\\') {
        out += c + (c2 ?? '');
        i += 2;
      } else if (c === '`') {
        out += c;
        stack.pop();
        i++;
      } else if (c === '$' && c2 === '{') {
        out += '${';
        stack.push('code');
        braceDepth.push(0);
        i += 2;
      } else {
        out += c;
        i++;
      }
      continue;
    }
    if (c === '/' && c2 === '/') {
      while (i < n && src[i] !== '\n') {
        out += ' ';
        i++;
      }
    } else if (c === '/' && c2 === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      for (; i < stop; i++) out += src[i] === '\n' ? '\n' : ' ';
    } else if (c === "'" || c === '"') {
      // Düz dizge: aynı tırnakta ya da satır sonunda biter.
      out += c;
      i++;
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') {
          out += src[i] + (src[i + 1] ?? '');
          i += 2;
        } else {
          out += src[i];
          i++;
        }
      }
      if (i < n && src[i] === c) {
        out += c;
        i++;
      }
    } else if (c === '`') {
      out += c;
      stack.push('tpl');
      i++;
    } else if (c === '{') {
      braceDepth[braceDepth.length - 1]++;
      out += c;
      i++;
    } else if (c === '}') {
      if (stack.length > 1 && braceDepth[braceDepth.length - 1] === 0) {
        stack.pop();
        braceDepth.pop();
      } else {
        braceDepth[braceDepth.length - 1]--;
      }
      out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const res: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) res.push(...walk(p));
    else if (/\.(ts|tsx)$/.test(e.name)) res.push(p);
  }
  return res;
}

describe('Arayüz kaynaklarında sabit Türkçe metin kalmadı', () => {
  it('src/modern/ui/** (ve kabuk) yorum dışı metinlerinde Türkçe harf yok', () => {
    const offenders: string[] = [];
    for (const dir of SCAN_DIRS) {
      for (const file of walk(path.join(ROOT, dir))) {
        const lines = stripComments(fs.readFileSync(file, 'utf8')).split('\n');
        lines.forEach((line, idx) => {
          if (!TURKISH.test(line)) return;
          if (WHITELIST.some((w) => line.includes(w))) return;
          offenders.push(`${path.relative(ROOT, file)}:${idx + 1}: ${line.trim().slice(0, 120)}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('yorum ayıklayıcı dizgeleri ve yorumları doğru ayırır', () => {
    const s = stripComments("const a = 'http://x'; // yorum ğ\nconst b = `şablon ${x /* iç ğ */}`; /* ç */");
    expect(s).toContain("'http://x'");
    expect(s).not.toContain('yorum');
    expect(s).toContain('şablon');
    expect(s).not.toContain('iç ğ');
    expect(s).not.toContain('ç */');
  });
});
