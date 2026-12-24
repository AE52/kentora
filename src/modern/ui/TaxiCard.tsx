// Kentora — Toplu taşıma çekmecesindeki taksi satırı: filo, yolcu, ücret, gider ve son 12 ay.
import { fmtMoney, fmtNum, fmtPct, t } from '../i18n/i18n';
import { modernCtl } from '../modernController';

const TAXI_COLOR = '#f5bd1f';

export function TaxiCard() {
  const s = modernCtl.game?.state;
  if (!s) return null;
  const tx = s.taxi;
  const hasDepot = s.buildings.some((b) => b.defId === 'taxi_depot');
  if (!hasDepot) {
    return (
      <div>
        <div class="mod-section-label">{t('ui.taxi.section')}</div>
        <div class="mod-setup-hint">{t('ui.taxi.none')}</div>
        <button type="button" class="mod-submode-btn" style={{ marginTop: '6px' }} onClick={() => modernCtl.selectBuilding('taxi_depot')}>
          {t('ui.taxi.build')}
        </button>
      </div>
    );
  }
  const depots = tx?.depots ?? [];
  const riders = tx?.passengers ?? 0;
  const capacity = depots.reduce((n, d) => n + d.capacity, 0);
  const load = capacity > 0 ? Math.round((riders / capacity) * 100) : 0;
  const net = (tx?.fares ?? 0) - (tx?.upkeep ?? 0);
  const hist = tx?.history ?? [];
  const max = Math.max(1, ...hist);
  const first = s.buildings.find((b) => b.defId === 'taxi_depot');
  return (
    <div>
      <div class="mod-section-label">{t('ui.taxi.section')}</div>
      <div class="mod-line-card mod-taxi-card">
        <div class="mod-line-head">
          <div class="mod-line-title">
            <span class="mod-color-dot" style={{ background: TAXI_COLOR }} />
            <span>🚕 {t('ui.taxi.title')}</span>
          </div>
          {first && (
            <div class="mod-line-btns">
              <button type="button" class="mod-mini-btn" title={t('ui.taxi.focus')} onClick={() => modernCtl.focusBuilding(first)}>
                🎯
              </button>
            </div>
          )}
        </div>
        <div class="mod-line-stats">
          <span>{t('ui.taxi.fleet', { depots: Math.max(1, depots.length), cars: tx?.fleet ?? 0 })}</span>
          <span class="mod-sky">{t('ui.transit.ridersPerMonth', { n: fmtNum(riders) })}</span>
        </div>
        <div class="mod-line-stats">
          <span class="mod-pos">+{fmtMoney(tx?.fares ?? 0)}</span>
          <span class="mod-neg">−{fmtMoney(tx?.upkeep ?? 0)}</span>
          <span class={net >= 0 ? 'mod-pos' : 'mod-neg'}>
            {t('ui.chart.net')} {net >= 0 ? '+' : '−'}
            {fmtMoney(Math.abs(net))}
          </span>
        </div>
        {tx && tx.fleet > 0 && (
          <div class="mod-line-stats">
            <span>{t('ui.taxi.load', { pct: fmtPct(load) })}</span>
            <span>{t('ui.taxi.carCut', { pct: fmtPct(Math.round(tx.carCut * 100)) })}</span>
          </div>
        )}
        {hist.length > 1 && (
          <div
            class="mod-line-spark"
            title={t('ui.transit.sparkTitle', { n: String(hist.length), list: hist.map((v) => fmtNum(v)).join(' · ') })}
          >
            {hist.map((v, i) => (
              <span key={i} style={{ height: `${Math.max(6, Math.round((v / max) * 100))}%`, background: TAXI_COLOR }} />
            ))}
          </div>
        )}
        {tx && tx.fleet === 0 ? (
          <div class="mod-line-broken">⚠ {t('ui.taxi.idle')}</div>
        ) : load >= 98 ? (
          <div class="mod-setup-hint">{t('ui.taxi.full')}</div>
        ) : tx && load < 40 ? (
          <div class="mod-setup-hint">{t('ui.taxi.weak')}</div>
        ) : null}
      </div>
    </div>
  );
}
