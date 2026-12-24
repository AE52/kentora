// Kentora — grafik kalitesi: profil sıralaması, çözünürlük ve otomatik seçimin salınmaması.
import { describe, expect, it } from 'vitest';
import { AutoQuality, QUALITY_PROFILES, renderResolution } from '../src/modern/render/quality';

/** `sec` saniye boyunca sabit hızda kare işler; kaç kez seviye değiştiğini döndürür. */
function run(q: AutoQuality, fps: number | (() => number), sec: number): number {
  let changes = 0;
  let t = 0;
  while (t < sec) {
    const dt = 1 / (typeof fps === 'number' ? fps : fps());
    if (q.frame(dt)) changes++;
    t += dt;
  }
  return changes;
}

describe('kalite profilleri', () => {
  it('düşükten yükseğe hiçbir ölçü azalmaz', () => {
    const { low, medium, high } = QUALITY_PROFILES;
    for (const k of ['vehicles', 'pedestrians', 'windows', 'headlights', 'weather'] as const) {
      expect(low[k]).toBeLessThanOrEqual(medium[k]);
      expect(medium[k]).toBeLessThanOrEqual(high[k]);
    }
  });
  it('çözünürlük: yüksek açılış değeridir, düşük her ekranda daha azdır', () => {
    expect(renderResolution('high', 3)).toBe(2);
    expect(renderResolution('high', 1)).toBe(1);
    for (const dpr of [1, 1.25, 1.5, 2, 3]) {
      expect(renderResolution('low', dpr)).toBeLessThan(renderResolution('high', dpr));
      expect(renderResolution('medium', dpr)).toBeLessThanOrEqual(renderResolution('high', dpr));
    }
    expect(renderResolution('high', Number.NaN)).toBe(1);
  });
});

describe('otomatik kalite', () => {
  it('yavaş bilgisayarda kademeli düşer, en altta durur', () => {
    const q = new AutoQuality('high');
    expect(run(q, 20, 60)).toBe(2);
    expect(q.level).toBe('low');
  });
  it('akıcı bilgisayarda yüksekte kalır; ara hızda (45) hiç değişmez', () => {
    const q = new AutoQuality('high');
    expect(run(q, 60, 300)).toBe(0);
    const m = new AutoQuality('medium');
    expect(run(m, 45, 600)).toBe(0);
    expect(m.level).toBe('medium');
  });
  it('tek takılma ve arka plan sekmesi seviyeyi düşürmez', () => {
    const q = new AutoQuality('high');
    run(q, 60, 10);
    for (let i = 0; i < 20; i++) q.frame(3);
    q.frame(0.3);
    run(q, 60, 10);
    expect(q.level).toBe('high');
  });
  it('yüksek 30, orta 60 veren bilgisayarda seviye sürekli gidip gelmez', () => {
    const q = new AutoQuality('high');
    const changes = run(q, () => (q.level === 'high' ? 25 : 60), 1800);
    expect(changes).toBeLessThanOrEqual(8);
  });
  it('30 kare/sn ile sınırlı ekranda kalite boşuna düşürülmez', () => {
    const q = new AutoQuality('high');
    run(q, 30, 120);
    expect(q.level).toBe('high');
  });
});
