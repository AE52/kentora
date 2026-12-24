// Kentora — ayarlar penceresindeki grafik kalitesi seçimi ve isteğe bağlı kare hızı göstergesi.
import { useEffect, useState } from 'preact/hooks';
import { modernSound } from '../audio/modernSound';
import { t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { GRAPHICS_MODES } from '../render/quality';
import './graphics.css';

export function GraphicsControls() {
  const g = modernCtl.graphics;
  return (
    <div class="gfx-controls">
      <div class="gfx-head">
        <span class="mod-section-label">{t('gfx.title')}</span>
        {g.mode === 'auto' && <span class="gfx-now">{t('gfx.autoNow', { level: t(`gfx.${g.level}`) })}</span>}
      </div>
      <div class="gfx-modes" role="group" aria-label={t('gfx.title')}>
        {GRAPHICS_MODES.map((m) => (
          <button
            key={m}
            type="button"
            class={g.mode === m ? 'active' : ''}
            aria-pressed={g.mode === m}
            onClick={() => {
              modernSound.play('click');
              g.setMode(m);
            }}
          >
            {t(`gfx.${m}`)}
          </button>
        ))}
      </div>
      <label class="mod-toggle">
        <input type="checkbox" checked={g.showFps} onChange={(e) => g.setShowFps((e.target as HTMLInputElement).checked)} />
        <span>{t('gfx.fps')}</span>
      </label>
    </div>
  );
}

export function FpsMeter() {
  const [fps, setFps] = useState(modernCtl.fps);
  useEffect(() => {
    const id = setInterval(() => setFps(modernCtl.fps), 500);
    return () => clearInterval(id);
  }, []);
  return <div class={'gfx-fps' + (fps < 30 ? ' slow' : '')}>{t('gfx.fpsValue', { fps: String(fps) })}</div>;
}
