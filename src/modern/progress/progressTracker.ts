// Kentora — biten hedefleri ve kazanılan başarımları oyuncuya bildirir (denetleyici her simülasyon adımında çağırır).
import { fmtMoney, t } from '../i18n/i18n';
import type { ModernGame } from '../sim/modernGame';
import { evaluateAchievements, loadAchievements, saveAchievements, type AchievementStore } from './achievements';
import { goalTitle } from './goalText';

const ACHIEVEMENT_CHECK_MS = 1_000;

export class ProgressTracker {
  /** Tarayıcıda saklanan başarımlar; ilk kullanımda okunur. */
  readonly achievements: AchievementStore = loadAchievements();
  private lastCheck = -Infinity;
  private unsavedSince = 0;

  /** Bildirilecek metinler (yoksa boş). */
  update(game: ModernGame, nowMs: number): string[] {
    const out = game.takeFinishedGoals().map((g) =>
      g.reward > 0
        ? t('goal.toast', { goal: goalTitle(g), money: fmtMoney(g.reward) })
        : t('goal.toastFree', { goal: goalTitle(g) }),
    );
    if (nowMs - this.lastCheck < ACHIEVEMENT_CHECK_MS) return out;
    this.lastCheck = nowMs;
    const { earned, changed } = evaluateAchievements(game.state, this.achievements);
    // İlerleme sık değişir: kazanım hemen, ara ilerleme en çok 10 saniyede bir yazılır
    if (changed && this.unsavedSince === 0) this.unsavedSince = nowMs;
    if (earned.length > 0 || (this.unsavedSince > 0 && nowMs - this.unsavedSince >= 10_000)) this.flush();
    for (const a of earned) out.push(t('ach.toast', { icon: a.icon, name: t(`ach.${a.id}.name`) }));
    return out;
  }

  flush(): void {
    this.unsavedSince = 0;
    saveAchievements(this.achievements);
  }
}

