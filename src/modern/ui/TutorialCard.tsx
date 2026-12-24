// Kentora — öğretici kartı: etkin adımı anlatır, ilgili düğmeyi vurgular (mantık: ../tutorial/tutorial.ts).

import { useEffect } from 'preact/hooks';
import { modernSound } from '../audio/modernSound';
import { catText } from '../i18n/catalogText';
import { fmtNum, t, type TParams } from '../i18n/i18n';
import { modernCtl } from '../modernController';
import { MODERN_MILESTONES } from '../sim/catalog';
import {
  advanceTutorial,
  describeStep,
  NEED_TOWN_POP,
  newTutorial,
  observeCity,
  TUTORIAL_STEPS,
  type ModernTutorialState,
  type TutorialTarget,
  type TutorialUi,
} from '../tutorial/tutorial';
import { markTutorialSeen } from '../tutorial/tutorialPref';
import './tutorial.css';

const CHECK_MS = 300;

function tutorial(): ModernTutorialState | undefined {
  return modernCtl.game?.state.tutorial;
}

/** Kart ekrandaysa başlangıç ipucu ve büyüme uyarısı gösterilmez (aynı şeyi iki yerde söylemesinler). */
export function tutorialVisible(): boolean {
  const s = tutorial()?.status;
  return !modernCtl.mapEditorMode && (s === 'offered' || s === 'active' || s === 'finished');
}

function currentUi(): TutorialUi {
  const { tool } = modernCtl;
  return {
    category: modernCtl.activeCategory,
    tool: tool.kind,
    toolItem: tool.buildingTypeId ?? tool.zoneType ?? tool.transitKind ?? null,
    drawer: modernCtl.drawer,
    transitStops: modernCtl.transitStops.length,
  };
}

function setStatus(status: ModernTutorialState['status']): void {
  const tut = tutorial();
  if (!tut) return;
  tut.status = status;
  markTutorialSeen();
  modernSound.play('click');
  modernCtl.emit();
}

/** "Göster": ilgili kategoriyi açıp aracı seçer. */
function show(target: TutorialTarget): void {
  const [kind, id] = target.split(':');
  if (target === 'time:play') modernCtl.setSpeed(1);
  else if (target === 'panel:budget') modernCtl.setDrawer('budget');
  else if (target === 'line:bus') modernCtl.selectTransitLineTool('bus');
  else if (kind === 'item') {
    if (id === 'road_2l') modernCtl.selectRoadType('road_2l');
    else if (id === 'res_low') modernCtl.selectZoneType('res_low');
    else {
      const category = id === 'clinic' ? 'services' : id === 'wind_turbine' || id === 'power_pylon' ? 'power' : 'water';
      if (modernCtl.activeCategory !== category) modernCtl.selectCategory(category);
      if (id === 'pipe') modernCtl.setTool({ kind: 'pipe' });
      else modernCtl.selectBuilding(id);
    }
  }
}

function textParams(): TParams {
  return {
    roads: t('ui.cat.roads'),
    zones: t('ui.cat.zones'),
    power: t('ui.cat.power'),
    water: t('ui.cat.water'),
    services: t('ui.cat.services'),
    transit: t('ui.cat.transit'),
    res: catText('zone', 'res_low', 'shortName'),
    turbine: catText('bld', 'wind_turbine'),
    pylon: catText('bld', 'power_pylon'),
    tower: catText('bld', 'water_tower'),
    plant: catText('bld', 'sewage_treatment_small'),
    clinic: catText('bld', 'clinic'),
    pipe: t('ui.pipe.name'),
    busLine: t('ui.transitKind.bus'),
    finish: t('ui.transit.finish').replace(/^\W+/u, ''),
    need: NEED_TOWN_POP,
    grant: MODERN_MILESTONES[0].grant,
  };
}

export function TutorialCard() {
  const tut = tutorial();
  const active = tut?.status === 'active';

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const state = modernCtl.game?.state;
      if (!state?.tutorial) return;
      if (advanceTutorial(state.tutorial, observeCity(state, modernCtl))) {
        modernSound.play('milestone');
        modernCtl.emit();
      }
    }, CHECK_MS);
    return () => clearInterval(id);
  }, [active]);

  const state = modernCtl.game?.state;
  if (!tut || !state || !tutorialVisible()) return null;

  if (tut.status === 'offered') {
    return (
      <section class="mod-tut" aria-label={t('tut.offer.title')}>
        <h2>{t('tut.offer.title')}</h2>
        <p>{t('tut.offer.text')}</p>
        <div class="mod-tut-actions">
          <button type="button" class="mod-btn-coral" data-tut-act="start" onClick={() => setStatus('active')}>
            {t('tut.offer.start')}
          </button>
          <button type="button" data-tut-act="skip" onClick={() => setStatus('skipped')}>
            {t('tut.offer.skip')}
          </button>
        </div>
      </section>
    );
  }

  if (tut.status === 'finished') {
    return (
      <section class="mod-tut" aria-label={t('tut.done.title')}>
        <h2>{t('tut.done.title')}</h2>
        <p>{t('tut.done.text')}</p>
        <div class="mod-tut-actions">
          <button
            type="button"
            class="mod-btn-coral"
            onClick={() => {
              setStatus('done');
              if (modernCtl.drawer !== 'goals') modernCtl.setDrawer('goals');
            }}
          >
            {t('tut.done.goals')}
          </button>
          <button type="button" onClick={() => setStatus('done')}>
            {t('tut.done.close')}
          </button>
        </div>
      </section>
    );
  }

  const view = describeStep(tut, observeCity(state, modernCtl), currentUi());
  const index = TUTORIAL_STEPS.indexOf(tut.step);
  const params = textParams();
  const heading = view.aside ?? tut.step;
  const poor = !state.options.unlimitedMoney && view.cost > state.money;

  return (
    <section class="mod-tut" data-tut-step={tut.step} aria-live="polite">
      {view.target && (
        <style>{`[data-tut="${view.target}"]{animation:mod-tut-pulse 1.3s ease-in-out infinite;border-color:#ffd27a!important}`}</style>
      )}
      <div class="mod-tut-head">
        <h2>{t(`tut.${heading}.title`, params)}</h2>
        <span class="mod-tut-count">
          {t('tut.stepOf', { n: String(index + 1), total: String(TUTORIAL_STEPS.length) })}
        </span>
        <button
          type="button"
          class="mod-close-btn"
          data-tut-act="quit"
          title={t('tut.quit')}
          aria-label={t('tut.quit')}
          onClick={() => setStatus('skipped')}
        >
          ✕
        </button>
      </div>
      <p>{t(`tut.${view.text}`, params)}</p>
      <p class="mod-tut-why">{t(`tut.${heading}.why`, params)}</p>
      {poor && <p class="mod-tut-poor">{t(state.pop > 0 ? 'tut.poor' : 'tut.poorLoan', { cost: view.cost, money: state.money })}</p>}
      <div class="mod-tut-foot">
        {view.progress && (
          <>
            <div class="mod-progress-track">
              <div
                class="mod-progress-fill"
                style={{ width: `${Math.min(100, (view.progress.have / view.progress.need) * 100)}%` }}
              />
            </div>
            <span class="mod-tut-num">
              {fmtNum(Math.min(view.progress.have, view.progress.need))}/{fmtNum(view.progress.need)}
            </span>
          </>
        )}
        {view.show && (
          <button type="button" data-tut-act="show" onClick={() => show(view.show!)}>
            {t('tut.show')}
          </button>
        )}
      </div>
    </section>
  );
}

/** Ayarlar menüsündeki bağlantı: öğreticiyi baştan başlatır. */
export function TutorialLink({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      class="mod-menu-link"
      data-tut-act="restart"
      onClick={() => {
        const state = modernCtl.game?.state;
        if (!state) return;
        onOpen();
        state.tutorial = newTutorial(state, 'active');
        setStatus('active');
      }}
    >
      {t('tut.restart')}
    </button>
  );
}
