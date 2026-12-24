// Kentora — hedefler ve başarımlar çekmeceleri; kilometre taşlarıyla aynı sekme şeridini paylaşırlar.

import type { ComponentChildren } from 'preact';
import { modernSound } from '../audio/modernSound';
import { fmtMoney, fmtNum, t } from '../i18n/i18n';
import { modernCtl, type ModernDrawer } from '../modernController';
import { ACHIEVEMENTS, achievementProgress, achievementsAllowed } from '../progress/achievements';
import { goalHint, goalTitle } from '../progress/goalText';
import { goalId, goalProgress, MIN_GOAL_POP, swapGoal } from '../sim/goals';
import './goals.css';

const TABS = ['milestones', 'goals', 'achievements'] as const satisfies readonly ModernDrawer[];

export function ProgressTabs() {
  return (
    <div class="mod-prog-tabs">
      {TABS.map((id) => (
        <button
          key={id}
          type="button"
          class={'mod-submode-btn' + (modernCtl.drawer === id ? ' active' : '')}
          data-prog-tab={id}
          aria-pressed={modernCtl.drawer === id}
          onClick={() => modernCtl.drawer !== id && modernCtl.setDrawer(id)}
        >
          {t(`goal.tab.${id}`)}
        </button>
      ))}
    </div>
  );
}

function Shell({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <aside class="mod-drawer">
      <div class="mod-card-head">
        <span class="mod-card-title">{title}</span>
        <button class="mod-close-btn" onClick={() => modernCtl.setDrawer('none')}>
          ✕
        </button>
      </div>
      <div class="mod-drawer-body">
        <ProgressTabs />
        {children}
      </div>
    </aside>
  );
}

function Bar({ have, need }: { have: number; need: number }) {
  return (
    <div class="mod-prog-bar">
      <div class="mod-progress-track">
        <div class="mod-progress-fill" style={{ width: `${Math.min(100, (have / need) * 100)}%` }} />
      </div>
      <span>
        {fmtNum(Math.floor(have))}/{fmtNum(need)}
      </span>
    </div>
  );
}

export function GoalsDrawer() {
  const s = modernCtl.game!.state;
  const active = s.goals?.active ?? [];
  const swap = (id: string) => {
    if (swapGoal(s, id)) {
      modernSound.play('click');
      modernCtl.emit();
    } else {
      modernSound.play('error');
      modernCtl.toast(t('goal.noSwap'), 'info');
    }
  };
  return (
    <Shell title={t('goal.tab.goals')}>
      {active.length === 0 && (
        <p class="mod-prog-note">{s.goals ? t('goal.waiting') : t('goal.empty', { pop: MIN_GOAL_POP })}</p>
      )}
      <div class="mod-ms-list">
        {active.map((g) => {
          const id = goalId(g);
          return (
            <div key={id} class="mod-ms-item next" data-goal={id}>
              <div class="mod-ms-head">
                <span>{goalTitle(g)}</span>
                <button type="button" class="mod-prog-swap" title={t('goal.swapTitle')} onClick={() => swap(id)}>
                  {t('goal.swap')}
                </button>
              </div>
              <Bar have={goalProgress(s, g)} need={g.target} />
              <div class="mod-feed-text">{goalHint(g)}</div>
              <div class={g.reward > 0 ? 'mod-prog-reward' : 'mod-setup-hint'}>
                {g.reward > 0 ? t('goal.reward', { money: fmtMoney(g.reward) }) : t('goal.noReward')}
              </div>
            </div>
          );
        })}
      </div>
      {s.goals && s.goals.done.length > 0 && (
        <p class="mod-prog-note">{t('goal.doneCount', { n: s.goals.done.length })}</p>
      )}
    </Shell>
  );
}

export function AchievementsDrawer() {
  const store = modernCtl.progress.achievements;
  const allowed = achievementsAllowed(modernCtl.game!.state);
  return (
    <Shell title={t('ach.count', { n: String(store.unlocked.length), total: String(ACHIEVEMENTS.length) })}>
      <p class={'mod-prog-note' + (allowed ? '' : ' warn')}>{t(allowed ? 'ach.scope' : 'ach.disabled')}</p>
      <div class="mod-ms-list">
        {ACHIEVEMENTS.map((a) => {
          const done = store.unlocked.includes(a.id);
          return (
            <div key={a.id} class={'mod-ms-item mod-ach' + (done ? ' done' : '')} data-ach={a.id}>
              <span class="mod-ach-icon" aria-hidden="true">
                {a.icon}
              </span>
              <div>
                <div class="mod-ms-head">
                  <span>
                    {done ? '✓ ' : ''}
                    {t(`ach.${a.id}.name`)}
                  </span>
                </div>
                <div class="mod-feed-text">{t(`ach.${a.id}.desc`)}</div>
                {!done && <Bar have={achievementProgress(store, a)} need={a.goal} />}
              </div>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}
