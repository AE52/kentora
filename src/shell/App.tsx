// Kentora — kök arayüz: başlangıç ekranı ile şehir modu arasında geçiş yapar.
import { useEffect, useState } from 'preact/hooks';
import { ctl } from '../controller';
import { modernCtl } from '../modern/modernController';
import { modernAssetUrl } from '../modern/render/modernAssets';
import { ModernGame } from '../modern/sim/modernGame';
import { ModernApp } from '../modern/ui/ModernApp';

function useShell(): void {
  const [, setTick] = useState(0);
  useEffect(() => ctl.subscribe(() => setTick((v) => v + 1)), []);
}

export function App() {
  useShell();
  switch (ctl.screen) {
    case 'loading':
      return (
        <div class="kt-screen">
          <div class="kt-loading">Yükleniyor…</div>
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
  const hasSave = ModernGame.hasSave();
  const ready = !ctl.bootError;

  const onContinue = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await modernCtl.loadSavedCity();
      if (!ok) setError('Kayıtlı şehir okunamadı.');
    } catch (err) {
      console.error(err);
      setError('Kayıtlı şehir yüklenirken bir hata oluştu.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="kt-screen kt-start">
      <div class="kt-sky" aria-hidden="true" />
      <div class="kt-skyline" aria-hidden="true">
        {SKYLINE.map((b) => (
          <img key={b.name} src={modernAssetUrl(b.name)} alt="" style={{ height: `${b.h}px` }} draggable={false} />
        ))}
      </div>
      <div class="kt-card">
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
        <p class="kt-sub">Kendi şehrini kur</p>
        {ctl.bootError && <p class="kt-error">{ctl.bootError}</p>}
        {error && <p class="kt-error">{error}</p>}
        <div class="kt-actions">
          <button class="kt-btn kt-btn-primary" disabled={!ready || busy} onClick={() => ctl.openModernSetup()}>
            Yeni Şehir
          </button>
          {hasSave && (
            <button class="kt-btn kt-btn-sage" disabled={!ready || busy} onClick={() => void onContinue()}>
              {busy ? 'Yükleniyor…' : 'Devam Et'}
            </button>
          )}
        </div>
        <p class="kt-note">
          <span class="kt-dot" /> Çevrimiçi mod yakında
        </p>
      </div>
    </div>
  );
}
