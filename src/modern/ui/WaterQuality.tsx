// Kentora — Kirli su şeridi, gözden geçiren satırı ve bilgi katmanı açıklaması.
import { fmtNum, fmtPct, t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { isSurfacePump, waterFlowAt, waterLevel } from '../sim/waterQuality';
import type { ModernBuilding } from '../sim/types';
import './emergencies.css';

/** Musluk suyu kirliyse ne yapılacağını söyleyen, tıklanınca pompaya götüren şerit. */
export function DirtyWaterStrip() {
  const wq = modernCtl.game?.state.waterQuality;
  if (!wq || wq.affected <= 0 || modernCtl.mapEditorMode) return null;
  return (
    <button
      type="button"
      class="mod-em-chip water"
      title={t('ui.wq.chipTitle')}
      onClick={() => modernCtl.focusDirtyPump()}
    >
      <span class="mod-em-ico">🤢</span>
      <strong>{t('ui.wq.chip', { n: wq.affected, sick: fmtNum(wq.sick) })}</strong>
      <span class="mod-em-status">{t('ui.wq.chipFix')}</span>
      <span class="mod-em-go" aria-hidden="true">
        ➜
      </span>
    </button>
  );
}

/** Bina gözden geçirensi: musluk suyunun (pompada çekilen suyun) kalitesi. */
export function WaterQualityRow({ b }: { b: ModernBuilding }) {
  const pump = isSurfacePump(b.defId);
  if (!pump && (b.waterPol ?? 0) <= 0) return null;
  const pct = b.waterPol ?? 0;
  const lvl = waterLevel(pct);
  return (
    <div class="mod-setup-hint">
      💧 {t(pump ? 'ui.wq.inspIntake' : 'ui.wq.inspTap')}:{' '}
      <strong class={lvl >= 2 ? 'mod-neg' : lvl === 1 ? 'mod-warn' : 'mod-pos'}>
        {t('ui.wq.inspValue', { level: t(`ui.wq.level.${lvl}`), pct: fmtPct(pct) })}
      </strong>
    </div>
  );
}

/** Bilgi katmanı lejantının alt satırları. */
export function WaterLegendNote() {
  const s = modernCtl.game?.state;
  if (!s) return null;
  const lvl = waterLevel(s.waterQuality?.supplyPollution ?? 0);
  return (
    <div class="mod-wq-legend">
      {s.waterProdM3 > 0 && (
        <span class={lvl >= 2 ? 'mod-neg' : ''}>
          {t('ui.wq.legend.supply', { level: t(`ui.wq.level.${lvl}`) })}
        </span>
      )}
      <span>{t(waterFlowAt(s, 0, 0) ? 'ui.wq.legend.river' : 'ui.wq.legend.sea')}</span>
    </div>
  );
}
