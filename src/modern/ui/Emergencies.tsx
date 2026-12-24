// Kentora — Yangın/suç bildirim şeridi ve istatistik kartı.
import { catText } from '../i18n/catalogText';
import { fmtNum, fmtPct, t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import type { EmergencyNotice } from '../emergencyNotices';
import {
  EMERGENCY_GRACE_DAYS,
  emergencyTotals,
  stationUnitCount,
  type EmergencyMonth,
} from '../sim/emergencies';
import './emergencies.css';

const VISIBLE_NOTICES = 2;

function noticeTone(n: EmergencyNotice): string {
  if (n.done) return n.status === 'extinguished' || n.status === 'solved' ? 'ok' : 'bad';
  return n.kind;
}

function noticeStatus(n: EmergencyNotice): string {
  if (n.done) return t(`ui.em.done.${n.status}`);
  return t(`ui.em.${n.kind}.${n.status}`, { n: Math.max(1, n.eta) });
}

/** Üst şerit: her olay tıklanınca kamerayı olay yerine götürür. */
export function EmergencyAlerts() {
  const list = modernCtl.emergencyNotices.list;
  if (list.length === 0 || modernCtl.mapEditorMode) return null;
  const extra = list.length - VISIBLE_NOTICES;
  return (
    <div class="mod-em-stack" role="status">
      {list.slice(0, VISIBLE_NOTICES).map((n) => (
        <button
          key={n.id}
          type="button"
          class={`mod-em-chip ${noticeTone(n)}`}
          title={t('ui.em.focusTitle')}
          onClick={() => modernCtl.focusEmergency(n)}
        >
          <span class="mod-em-ico">{n.kind === 'fire' ? '🔥' : '🚨'}</span>
          <strong>
            {n.kind === 'fire'
              ? t('ui.em.fireAt', { bld: catText('bld', n.defId) })
              : t(`ui.em.crimeAt.${n.flavor}`, { bld: catText('bld', n.defId) })}
          </strong>
          <span class="mod-em-status">{noticeStatus(n)}</span>
          {n.kind === 'fire' && n.status !== 'destroyed' && n.damage > 0 && (
            <span class="mod-em-dmg">{t('ui.em.damagePct', { pct: fmtPct(n.damage) })}</span>
          )}
          <span class="mod-em-go" aria-hidden="true">
            ➜
          </span>
        </button>
      ))}
      {extra > 0 && <span class="mod-em-more">{t('ui.em.more', { n: extra })}</span>}
    </div>
  );
}

const STAT_ROWS: ReadonlyArray<{ key: keyof EmergencyMonth; cls: string }> = [
  { key: 'fires', cls: 'head' },
  { key: 'extinguished', cls: '' },
  { key: 'destroyed', cls: 'bad' },
  { key: 'crimes', cls: 'head' },
  { key: 'solved', cls: '' },
  { key: 'escaped', cls: 'bad' },
];

/** İstatistik çekmecesi kartı: bu ay / geçen ay / 12 ay ve aylık olay çubukları. */
export function EmergencyStatsCard() {
  const s = modernCtl.game?.state;
  const em = s?.emergencies;
  if (!s || !em) return null;
  const last = em.history[em.history.length - 1];
  const year = emergencyTotals(em, 12);
  const bars = [...em.history, em.current].slice(-12);
  const max = Math.max(3, ...bars.map((m) => Math.max(m.fires, m.crimes)));
  let fire = 0;
  let police = 0;
  for (const b of s.buildings) {
    if (b.defId === 'fire_station') fire += stationUnitCount(s, b);
    else if (b.defId === 'police_station') police += stationUnitCount(s, b);
  }
  const grace = em.settledTick === undefined || s.tick - em.settledTick < EMERGENCY_GRACE_DAYS;
  return (
    <div class="mod-chart-card">
      <div class="mod-chart-head">
        <span class="mod-section-label" style={{ marginBottom: 0 }}>
          {t('ui.em.stats.title')}
        </span>
        <span class="mod-setup-hint" style={{ fontSize: '10.5px' }}>
          {t('ui.em.stats.units', { fire: String(fire), police: String(police) })}
        </span>
      </div>
      {grace && <div class="mod-setup-hint">{t('ui.em.stats.grace', { n: EMERGENCY_GRACE_DAYS / 30 })}</div>}
      <table class="mod-em-table">
        <thead>
          <tr>
            <th />
            <th>{t('ui.em.stats.thisMonth')}</th>
            <th>{t('ui.em.stats.lastMonth')}</th>
            <th>{t('ui.em.stats.year')}</th>
          </tr>
        </thead>
        <tbody>
          {STAT_ROWS.map((r) => (
            <tr key={r.key} class={r.cls}>
              <td>{t(`ui.em.stats.${r.key}`)}</td>
              <td>{fmtNum(em.current[r.key])}</td>
              <td>{last ? fmtNum(last[r.key]) : '–'}</td>
              <td>{fmtNum(year[r.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div class="mod-em-chart-head">
        <span>{t('ui.em.stats.chart')}</span>
        <span>
          <i class="fire" /> {t('ui.em.stats.chartFires')} <i class="crime" /> {t('ui.em.stats.chartCrimes')}
        </span>
      </div>
      <div class="mod-em-bars">
        {bars.map((m, k) => (
          <div key={k} title={`${t(`common.month.${m.month}`)} ${m.year}: ${m.fires} / ${m.crimes}`}>
            <span class="fire" style={{ height: `${(m.fires / max) * 100}%` }} />
            <span class="crime" style={{ height: `${(m.crimes / max) * 100}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}
