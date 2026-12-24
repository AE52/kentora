// Kentora — dokunmatik araç çubuğu (onayla / vazgeç / kot / araçtan çık) ve küçük ekran yerleşim ölçüleri.
import { useEffect } from 'preact/hooks';
import { fmtMoney, t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { ROAD_LEVEL_MAX, ROAD_LEVEL_MIN } from '../sim/roadElevation';
import './touch.css';

/** Üst şerit ve alt çubuğun gerçek yüksekliğini CSS değişkenlerine yazar (küçük ekranda paneller buna yaslanır). */
export function useLayoutVars(): void {
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const seen = new Map<Element, string>();
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const name = seen.get(e.target);
        if (name) root.style.setProperty(name, `${Math.ceil(e.target.getBoundingClientRect().height)}px`);
      }
    });
    const attach = () => {
      for (const [sel, name] of [
        ['.mod-topbar, .mod-editor-bar', '--mod-top-h'],
        ['.mod-dock-wrap', '--mod-dock-h'],
      ] as const) {
        const el = document.querySelector(sel);
        for (const [old, n] of seen) if (n === name && old !== el) (ro.unobserve(old), seen.delete(old));
        if (el && !seen.has(el)) {
          seen.set(el, name);
          ro.observe(el);
        }
        if (!el) root.style.setProperty(name, '0px');
      }
    };
    attach();
    const un = modernCtl.subscribe(() => requestAnimationFrame(attach));
    return () => {
      un();
      ro.disconnect();
    };
  }, []);
}

function hintKey(): string | null {
  const k = modernCtl.tool.kind;
  if (k === 'building' || k === 'tile_buy') return 'touch.hint.place';
  if (k === 'road' && (modernCtl.tool.roadDrawMode ?? modernCtl.roadDrawMode) === 'curve') return 'touch.hint.curve';
  if (k === 'zone' || k === 'district') return 'touch.hint.zone';
  if (k === 'transit_line') return null;
  return 'touch.hint.road';
}

export function TouchActionBar() {
  const { tool, touchDraft, preview } = modernCtl;
  if (!modernCtl.touchUi || tool.kind === 'inspect') return null;
  const inProgress = touchDraft !== null || modernCtl.touchCurveActive;
  const confirmKey =
    tool.kind === 'building' ? 'touch.place' : tool.kind === 'bulldoze' ? 'touch.demolish' : tool.kind === 'tile_buy' ? 'touch.buy' : 'touch.build';
  const lvl = modernCtl.roadLevel;
  const stops = tool.kind === 'transit_line' ? modernCtl.transitStops.length : 0;
  const hint = hintKey();
  const status = preview?.invalidReason ? `⚠ ${preview.invalidReason}` : stops > 0
      ? t('ui.transit.stopsShort', { n: stops })
      : (preview?.label ?? (hint ? t(hint) : ''));

  return (
    <div class="tch-bar" role="toolbar" aria-label={t('touch.bar')}>
      {status && <div class={'tch-status' + (preview?.invalidReason ? ' bad' : '')}>{status}</div>}
      <div class="tch-btns">
        {tool.kind === 'road' && (
          <div class="tch-level">
            <button type="button" aria-label={t('touch.levelDown')} disabled={lvl <= ROAD_LEVEL_MIN} onClick={() => modernCtl.stepRoadLevel(-1)}>
              ▼
            </button>
            <span>{lvl > 0 ? `+${lvl}` : lvl < 0 ? `−${-lvl}` : '0'}</span>
            <button type="button" aria-label={t('touch.levelUp')} disabled={lvl >= ROAD_LEVEL_MAX} onClick={() => modernCtl.stepRoadLevel(1)}>
              ▲
            </button>
          </div>
        )}
        {stops > 0 ? (
          <>
            <button type="button" class="tch-cancel" onClick={() => modernCtl.cancelTransitLine()}>
              {t('ui.cancel')}
            </button>
            <button type="button" onClick={() => modernCtl.undoTransitStop()}>
              {t('ui.undo')}
            </button>
            <button type="button" class="tch-ok" disabled={stops < 2} onClick={() => modernCtl.finishTransitLine()}>
              {t('ui.transit.finish')}
            </button>
          </>
        ) : inProgress ? (
          <>
            <button type="button" class="tch-cancel" onClick={() => modernCtl.cancelTouchDraft()}>
              ✕ {t('touch.cancel')}
            </button>
            {touchDraft && (
              <button type="button" class="tch-ok" onClick={() => modernCtl.confirmTouchDraft()}>
                ✓ {t(confirmKey)}
                {preview && preview.cost > 0 && <small>{fmtMoney(preview.cost)}</small>}
              </button>
            )}
          </>
        ) : (
          !modernCtl.mapEditorMode && (
            <button type="button" onClick={() => modernCtl.exitTool()}>
              ✋ {t('touch.exit')}
            </button>
          )
        )}
      </div>
    </div>
  );
}
