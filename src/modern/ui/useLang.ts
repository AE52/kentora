// Kentora — Preact dil kancası: dil değişince bileşeni hemen yeniden çizer.
import { useEffect, useState } from 'preact/hooks';
import { getLang, onLangChange, type Lang } from '../i18n/i18n';

export function useLang(): Lang {
  const [lang, setLangState] = useState<Lang>(getLang());
  useEffect(() => onLangChange((l) => setLangState(l)), []);
  return lang;
}
