// Kentora — kök arayüz: başlangıç ekranı ile şehir modu arasında geçiş yapar.
import { useEffect, useState } from 'preact/hooks';
import { ctl } from '../controller';
import { getLang, LANGS, onLangChange, setLang, t } from '../modern/i18n/i18n';
import { modernCtl } from '../modern/modernController';
import { modernAssetUrl } from '../modern/render/modernAssets';
import { ModernApp } from '../modern/ui/ModernApp';
import { SaveDialog, useSaves } from '../modern/ui/SaveDialog';

function useShell(): void {
  const [, setTick] = useState(0);
  useEffect(() => ctl.subscribe(() => setTick((v) => v + 1)), []);
  useEffect(() => onLangChange(() => setTick((v) => v + 1)), []);
}

/** Sayfa başlığı ve açıklamasını etkin dile göre günceller. */
export function applyDocumentTexts(): void {
  document.title = t('shell.docTitle');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('shell.metaDescription'));
}

export function App() {
  useShell();
  switch (ctl.screen) {
    case 'loading':
      return (
        <div class="kt-screen">
          <div class="kt-loading">{t('shell.loading')}</div>
        </div>
      );
    case 'menu':
      return <StartScreen />;
    case 'modern_setup':
    case 'modern':
      return <ModernApp />;
  }
}

/** Başlangıç ekranının alt kısmındaki şehir silüeti (oyunun kendi bina görselleri). */
const SKYLINE: readonly { name: string; h: number }[] = [
  { name: 'res_house_2', h: 74 },
  { name: 'com_shop', h: 84 },
  { name: 'res_apt', h: 118 },
  { name: 'off_mid', h: 150 },
  { name: 'res_l5_spire', h: 210 },
  { name: 'off_tower', h: 190 },
  { name: 'com_plaza', h: 104 },
  { name: 'res_tower_2', h: 166 },
  { name: 'park_plaza', h: 70 },
  { name: 'res_l2_villa', h: 82 },
];

function StartScreen() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savesOpen, setSavesOpen] = useState(false);
  const newest = useSaves()[0];
  const hasSave = modernCtl.hasSave();
  const ready = !ctl.bootError;

  const onContinue = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await modernCtl.loadSavedCity();
      if (!ok) setError(modernCtl.lastSaveError ?? 'shell.saveUnreadable');
    } catch (err) {
      console.error(err);
      setError('shell.saveLoadError');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="kt-screen kt-start">
      {savesOpen && <SaveDialog mode="menu" onClose={() => setSavesOpen(false)} />}
      <div class="kt-sky" aria-hidden="true" />
      <div class="kt-skyline" aria-hidden="true">
        {SKYLINE.map((b) => (
          <img key={b.name} src={modernAssetUrl(b.name)} alt="" style={{ height: `${b.h}px` }} draggable={false} />
        ))}
      </div>
      <div class="kt-card">
        <LangSwitch />
        <div class="kt-logo" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="64" height="64">
            <rect x="2" y="2" width="60" height="60" rx="14" fill="#1c2436" stroke="#e86a4a" stroke-width="2.5" />
            <rect x="12" y="30" width="10" height="22" rx="1.5" fill="#3ec49a" />
            <rect x="26" y="14" width="12" height="38" rx="1.5" fill="#e86a4a" />
            <rect x="42" y="24" width="10" height="28" rx="1.5" fill="#f0b44c" />
            <rect x="8" y="52" width="48" height="3" rx="1.5" fill="#edf2fa" />
          </svg>
        </div>
        <h1 class="kt-title">Kentora</h1>
        <p class="kt-sub">{t('shell.tagline')}</p>
        {ctl.bootError && <p class="kt-error">{t(ctl.bootError)}</p>}
        {error && <p class="kt-error">{t(error)}</p>}
        <div class="kt-actions">
          <button class="kt-btn kt-btn-primary" disabled={!ready || busy} onClick={() => ctl.openModernSetup()}>
            {t('shell.newCity')}
          </button>
          {hasSave && (
            <button class="kt-btn kt-btn-sage" disabled={!ready || busy} onClick={() => void onContinue()}>
              {busy ? t('shell.loading') : t('shell.continue')}
              {!busy && newest && <small class="kt-btn-sub">{newest.city}</small>}
            </button>
          )}
          <button class="kt-btn" disabled={!ready || busy} onClick={() => setSavesOpen(true)}>
            {t('save.titleMenu')}
          </button>
        </div>
        <p class="kt-note">
          <span class="kt-dot" /> {t('shell.onlineSoon')}
        </p>
      </div>
    </div>
  );
}

/** Başlangıç ekranının sağ üst köşesindeki TR / EN dil seçici. */
function LangSwitch() {
  const lang = getLang();
  return (
    <div class="kt-lang" role="group" aria-label={t('shell.languageLabel')}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          class={'kt-lang-btn' + (l === lang ? ' active' : '')}
          aria-pressed={l === lang}
          title={t(`common.lang.${l}`)}
          onClick={() => setLang(l)}
        >
          {t(`common.langShort.${l}`)}
        </button>
      ))}
    </div>
  );
}
