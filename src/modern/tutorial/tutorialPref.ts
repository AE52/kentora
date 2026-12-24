// Kentora — öğreticinin bu tarayıcıda daha önce önerilip yanıtlandığı bilgisi.
import type { ModernGame } from '../sim/modernGame';
import { newTutorial } from './tutorial';

const KEY = 'kentora_tutorial_seen_v1';

export function markTutorialSeen(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // depolama kapalı olabilir
  }
}

/** Yeni şehirde öğreticiyi yalnız ilk kez oynayana önerir (eski kaydı olan oyuncu ilk kez oynamıyordur). */
export function offerTutorial(game: ModernGame, hadSave: boolean): void {
  let seen = hadSave;
  try {
    seen ||= localStorage.getItem(KEY) !== null;
  } catch {
    // depolama kapalıysa öner
  }
  if (!seen) game.state.tutorial = newTutorial(game.state, 'offered');
}
