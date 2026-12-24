// Kentora — hedef metinleri (etkin dilde).
import { fmtMoney, fmtPct, t } from '../i18n/i18n';
import type { ModernGoal } from '../sim/goals';

export function goalTitle(g: Pick<ModernGoal, 'family' | 'target'>): string {
  const target =
    g.family === 'treasury' ? fmtMoney(g.target) : g.family === 'happy' ? fmtPct(g.target) : g.target;
  return t(`goal.${g.family}`, { target });
}

export const goalHint = (g: Pick<ModernGoal, 'family'>): string => t(`goal.${g.family}.hint`);
