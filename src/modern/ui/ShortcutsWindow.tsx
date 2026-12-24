// Kentora — klavye kısayolları penceresi (`?` / F1). İçerik ../shortcuts tablosundan üretilir.

import { useEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { comboCaps, MODERN_SHORTCUTS, SHORTCUT_GROUPS, shortcutAvailable, type ModernShortcut } from '../shortcuts';
import './shortcuts.css';

/** Tek tuşlar yan yana (W A S D); birleşimler "ya da" ile ayrılır. */
function Keys({ s }: { s: ModernShortcut }) {
  const alternatives = s.run !== undefined;
  return (
    <span class="mod-sc-keys">
      {s.combos.map((c, i) => (
        <span key={i} class="mod-sc-combo">
          {alternatives && i > 0 && <em>{t('sc.or')}</em>}
          {comboCaps(c).map((cap) => (
            <kbd key={cap}>{cap}</kbd>
          ))}
        </span>
      ))}
    </span>
  );
}

export function ShortcutsWindow() {
  const open = modernCtl.shortcutsOpen;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);
  if (!open) return null;
  const list = MODERN_SHORTCUTS.filter((s) => shortcutAvailable(s, modernCtl));

  return (
    <div class="mod-sc-backdrop" onClick={() => modernCtl.toggleShortcuts(false)}>
      <div
        class="mod-sc-window"
        role="dialog"
        aria-modal="true"
        aria-label={t('sc.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <div class="mod-card-head">
          <span class="mod-card-title">{t('sc.title')}</span>
          <button
            ref={closeRef}
            type="button"
            class="mod-close-btn"
            title={t('sc.close')}
            aria-label={t('sc.close')}
            onClick={() => modernCtl.toggleShortcuts(false)}
          >
            ✕
          </button>
        </div>
        <div class="mod-sc-body">
          {SHORTCUT_GROUPS.map((group) => {
            const rows = list.filter((s) => s.group === group);
            if (rows.length === 0) return null;
            return (
              <section key={group} class="mod-sc-group">
                <h3>{t(`sc.group.${group}`)}</h3>
                {rows.map((s) => (
                  <div key={s.id} class="mod-sc-row" data-shortcut={s.id}>
                    <span>{t(`sc.${s.id}`)}</span>
                    <Keys s={s} />
                  </div>
                ))}
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Ayarlar menüsündeki bağlantı. */
export function ShortcutsLink({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      class="mod-menu-link"
      onClick={() => {
        onOpen();
        modernCtl.toggleShortcuts(true);
      }}
    >
      {t('sc.open')}
    </button>
  );
}
