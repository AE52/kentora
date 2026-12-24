// Kentora — Kaydet / Yükle penceresi. Oyun içinde ('game') ve başlangıç ekranlarında ('menu') aynı bileşen kullanılır.
// Kayıt adları ve dosyadan gelen metinler yalnız metin düğümü olarak yazılır (HTML eklenmez).

import { useEffect, useRef, useState } from 'preact/hooks';
import { modernSound } from '../audio/modernSound';
import { fmtDate, fmtMoney, fmtNum, locale, t } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { buildSaveFile, readSaveFile, saveFileName } from '../saves/saveFile';
import { AUTOSAVE_INTERVALS, LEGACY_ID, saveManager } from '../saves/saveManager';
import { toSaveError, type SaveMeta } from '../saves/saveTypes';
import { useLang } from './useLang';
import './saves.css';

/** Kayıt listesini açılışta okur ve değiştikçe bileşeni yeniler. */
export function useSaves(): readonly SaveMeta[] {
  const [, tick] = useState(0);
  useEffect(() => {
    const un = saveManager.subscribe(() => tick((v) => v + 1));
    void saveManager.init().then(() => tick((v) => v + 1));
    return un;
  }, []);
  return saveManager.list();
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function savedAtText(m: SaveMeta): string {
  if (m.id === LEGACY_ID) return t('save.savedOld');
  const d = new Date(m.savedAt);
  return t('save.savedAt', {
    date: fmtDate(d.getFullYear(), d.getMonth() + 1, d.getDate()),
    time: d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }),
  });
}

type Confirm = { id: string; rev: string; what: 'delete' | 'overwrite' } | null;

export function SaveDialog({ mode, onClose }: { mode: 'game' | 'menu'; onClose: () => void }) {
  useLang();
  const saves = useSaves();
  const inGame = mode === 'game' && modernCtl.game !== null;
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [notice, setNotice] = useState<{ text: string; err: boolean } | null>(null);
  const [name, setName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  // Pencere açıkken oyun kısayolları çalışmasın; Esc önce onayı, sonra pencereyi kapatır.
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => (confirm ? setConfirm(null) : onClose());
  useEffect(() => {
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        escRef.current();
      }
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const run = async (fn: () => Promise<string | null | void>): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setConfirm(null);
    try {
      const text = await fn();
      if (text) setNotice({ text, err: false });
    } catch (err) {
      console.warn(err);
      modernSound.play('error');
      setNotice({ text: t(`save.err.${toSaveError(err).code}`), err: true });
    } finally {
      setBusy(false);
    }
  };

  const onLoad = (m: SaveMeta) =>
    run(async () => {
      if (await modernCtl.loadCity(m.id)) onClose();
      else setNotice({ text: t(modernCtl.lastSaveError ?? 'ctrl.save.loadFailed'), err: true });
    });

  const onExport = (m: SaveMeta) =>
    run(async () => {
      const rec = await saveManager.payload(m.id);
      download(saveFileName(m), buildSaveFile(rec.meta, rec.payload));
    });

  const onExportCurrent = () =>
    run(async () => {
      const g = modernCtl.game;
      if (!g) return;
      const meta = { name: g.state.cityName, savedAt: Date.now(), date: g.state.date };
      download(saveFileName(meta), buildSaveFile(meta, g.serialize()));
    });

  const onImport = (file: File) =>
    run(async () => {
      const imp = await readSaveFile(file);
      const meta = await saveManager.saveManual(imp.game, saveManager.freeName(imp.name), null, imp.thumb, imp.payload);
      modernSound.play('milestone');
      return t('save.imported', { name: meta.name });
    });

  const done = (m: SaveMeta | null | undefined): string | null => {
    if (!m) return null;
    modernSound.play('milestone');
    return t('save.done', { name: m.name });
  };

  const slotId = modernCtl.citySaves.slot?.id ?? null;
  const slotMeta = inGame && slotId ? saves.find((m) => m.id === slotId) : undefined;
  const manual = saves.filter((m) => m.kind === 'manual');
  const auto = saves.filter((m) => m.kind !== 'manual');

  const card = (m: SaveMeta) => {
    const asking = confirm?.id === m.id ? confirm : null;
    return (
      <li key={m.id} class={'sv-card' + (slotMeta?.id === m.id ? ' current' : '')}>
        <div class="sv-thumb">{m.thumb ? <img src={m.thumb} alt="" draggable={false} /> : <span aria-hidden="true">🏙</span>}</div>
        <div class="sv-info">
          <div class="sv-name-row">
            <strong class="sv-name">{m.name}</strong>
            {m.kind !== 'manual' && <span class="sv-tag">{t(`save.kind.${m.kind}`)}</span>}
            {slotMeta?.id === m.id && <span class="sv-tag on">{t('save.current')}</span>}
          </div>
          <div class="sv-facts">
            {m.city !== m.name && <span>{m.city}</span>}
            <span>👥 {t('save.pop', { n: fmtNum(m.pop) })}</span>
            <span>{m.money === null ? `₵ ${t('save.unlimited')}` : fmtMoney(m.money)}</span>
            <span>📅 {fmtDate(m.date.y, m.date.m, m.date.d)}</span>
          </div>
          <div class="sv-when">{savedAtText(m)}</div>
        </div>
        {asking ? (
          <div class="sv-confirm" role="alertdialog" aria-label={t(asking.what === 'delete' ? 'save.delete' : 'save.overwrite')}>
            <span>{t(asking.what === 'delete' ? 'save.confirmDelete' : 'save.confirmOverwrite', { name: m.name })}</span>
            <div class="sv-btns">
              <button
                type="button"
                class="sv-btn danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    if (asking.what === 'delete') {
                      await saveManager.remove(m.id);
                      modernSound.play('bulldoze');
                      return null;
                    }
                    // Onay verilen sürüm: bu arada başka sekme yazdıysa çakışma hatası döner
                    return done(await modernCtl.citySaves.overwrite({ ...m, rev: asking.rev }));
                  })
                }
              >
                {t(asking.what === 'delete' ? 'save.yesDelete' : 'save.yesOverwrite')}
              </button>
              <button type="button" class="sv-btn" onClick={() => setConfirm(null)}>
                {t('save.cancel')}
              </button>
            </div>
          </div>
        ) : (
          <div class="sv-btns">
            <button type="button" class="sv-btn primary" disabled={busy} onClick={() => void onLoad(m)}>
              {t('save.load')}
            </button>
            {inGame && m.kind === 'manual' && m.id !== LEGACY_ID && (
              <button type="button" class="sv-btn" disabled={busy} onClick={() => setConfirm({ id: m.id, rev: m.rev, what: 'overwrite' })}>
                {t('save.overwrite')}
              </button>
            )}
            <button type="button" class="sv-btn" disabled={busy} onClick={() => void onExport(m)}>
              {t('save.export')}
            </button>
            <button type="button" class="sv-btn" disabled={busy} onClick={() => setConfirm({ id: m.id, rev: m.rev, what: 'delete' })}>
              {t('save.delete')}
            </button>
          </div>
        )}
      </li>
    );
  };

  return (
    <div class="sv-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="sv-dialog" role="dialog" aria-modal="true" aria-labelledby="sv-title" tabIndex={-1} ref={boxRef}>
        <div class="sv-head">
          <h2 id="sv-title">{t(inGame ? 'save.title' : 'save.titleMenu')}</h2>
          <button type="button" class="sv-btn sv-x" aria-label={t('save.close')} title={t('save.close')} onClick={onClose}>
            ✕
          </button>
        </div>

        {inGame && modernCtl.leaveBlocked && (
          <div class="sv-notice err">
            <span>{t('save.leaveBlocked')}</span>
            <div class="sv-btns">
              <button type="button" class="sv-btn" onClick={() => void onExportCurrent()}>
                {t('save.exportCurrent')}
              </button>
              <button type="button" class="sv-btn danger" onClick={() => void modernCtl.exitToMenu(true)}>
                {t('save.leaveAnyway')}
              </button>
            </div>
          </div>
        )}
        {notice && (
          <div class={'sv-notice' + (notice.err ? ' err' : '')} role="status">
            {notice.text}
          </div>
        )}

        {inGame && (
          <div class="sv-now">
            <button
              type="button"
              class="sv-btn primary"
              disabled={busy}
              title={slotMeta ? t('save.quickInto', { name: slotMeta.name }) : t('save.quickNew')}
              onClick={() => void run(async () => {
                const res = await modernCtl.citySaves.quickSave();
                if (res?.forked) return t('save.forked', { name: res.meta.name });
                return done(res?.meta);
              })}
            >
              💾 {t('save.quick')}
            </button>
            <input
              type="text"
              class="sv-input"
              maxLength={40}
              value={name}
              placeholder={saveManager.freeName(modernCtl.game!.state.cityName)}
              aria-label={t('save.newName')}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
            />
            <button
              type="button"
              class="sv-btn"
              disabled={busy}
              onClick={() => void run(async () => {
                const m = await modernCtl.citySaves.saveAs(name);
                setName('');
                return done(m);
              })}
            >
              {t('save.saveAs')}
            </button>
          </div>
        )}

        <div class="sv-list-wrap">
          {!saveManager.loaded && <p class="sv-empty">{t('save.loading')}</p>}
          {saveManager.loaded && saves.length === 0 && <p class="sv-empty">{t('save.empty')}</p>}
          {manual.length > 0 && <h3>{t('save.manual')}</h3>}
          <ul class="sv-list">{manual.map(card)}</ul>
          {auto.length > 0 && <h3>{t('save.auto')}</h3>}
          <ul class="sv-list">{auto.map(card)}</ul>
        </div>

        <div class="sv-foot">
          <button type="button" class="sv-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
            📂 {t('save.import')}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const input = e.target as HTMLInputElement;
              const f = input.files?.[0];
              input.value = '';
              if (f) void onImport(f);
            }}
          />
          <label class="sv-interval">
            <span>{t('save.interval')}</span>
            <select
              value={String(saveManager.autosaveMinutes)}
              onChange={(e) => saveManager.setAutosaveMinutes(Number((e.target as HTMLSelectElement).value))}
            >
              {AUTOSAVE_INTERVALS.map((m) => (
                <option key={m} value={String(m)}>
                  {m === 0 ? t('save.interval.0') : t('save.interval.min', { n: m })}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </div>
  );
}
