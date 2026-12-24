// Kentora — adım adım öğretici: şehrin durumunu gözler, adım yalnız iş gerçekten yapılınca ilerler.
//
// Saf mantık (DOM ve simülasyon motoru yok): `observeCity` durumu özetler, `describeStep` etkin adımın ne
// istediğini ve hangi düğmenin vurgulanacağını söyler, `advanceTutorial` yapılmış adımları geçer.
// Kart ui/TutorialCard.tsx'te, metinler i18n/dict/tutorial.ts'tedir.

import { BUILDING_CATALOG, MODERN_MILESTONES, PIPE_COST_PER_CELL, POWER_LINE_COST_PER_CELL, ROAD_CATALOG } from '../sim/catalog';
import { getBuildingPowerUseMW } from '../sim/networks';
import { TRANSIT_BASE_COST, TRANSIT_STOP_COST } from '../sim/transitRoutes';
import { ZONE_TYPE_TO_CODE, type ModernBuilding, type ModernCityState } from '../sim/types';

export const TUTORIAL_STEPS = [
  'road',
  'zone',
  'power',
  'water',
  'sewage',
  'residents',
  'budget',
  'service',
  'grow',
  'bus',
] as const;
export type TutorialStepId = (typeof TUTORIAL_STEPS)[number];

/** Kayıtta saklanan ilerleme (isteğe bağlı alan). */
export interface ModernTutorialState {
  status: 'offered' | 'active' | 'finished' | 'done' | 'skipped';
  step: TutorialStepId;
  /** Öğretici başladığında haritada bulunan yol karosu: yalnız oyuncunun çizdikleri sayılır. */
  baseRoads: number;
}

/** Vurgulanacak düğme: `data-tut` özniteliğinin değeri. */
export type TutorialTarget =
  | 'cat:roads'
  | 'cat:zones'
  | 'cat:power'
  | 'cat:water'
  | 'cat:services'
  | 'cat:transit'
  | 'item:road_2l'
  | 'item:res_low'
  | 'item:wind_turbine'
  | 'item:power_pylon'
  | 'item:water_tower'
  | 'item:sewage_treatment_small'
  | 'item:clinic'
  | 'item:pipe'
  | 'line:bus'
  | 'line:finish'
  | 'panel:budget'
  | 'time:play';

/** Arayüzün o anki durumu (araç, açık kategori, çekmece). */
export interface TutorialUi {
  category: string | null;
  tool: string;
  toolItem: string | null;
  drawer: string;
  transitStops: number;
}

export interface TutorialObservation {
  roads: number;
  homesZoned: number;
  homesPowered: number;
  homesWatered: number;
  homesSewaged: number;
  powerPlants: number;
  waterSources: number;
  waterSourcesPowered: number;
  sewagePlants: number;
  sewagePlantsPowered: number;
  services: number;
  servicesWorking: number;
  pop: number;
  busLines: number;
  powerShort: boolean;
  /** Küçük kasabada mevcut binalar dolunca ihtiyaç üretime dayanacak: ikinci türbin zamanı. */
  powerTight: boolean;
  waterShort: boolean;
  sewageShort: boolean;
  running: boolean;
  budgetOpen: boolean;
}

export const NEED_ROADS = 8;
export const NEED_HOMES = 20;
const NEED_FIRST_POP = 10;
export const NEED_TOWN_POP = MODERN_MILESTONES[0].pop;
/** Beklenen ihtiyaç üretimin bu oranını geçince yeni santral önerilir. */
const POWER_TIGHT_RATIO = 0.85;
/** Bu nüfustan büyük şehirde (öğretici sonradan açılmışsa) enerji planı oyuncuya bırakılır. */
const POWER_GUIDE_POP = 1_000;
const SERVICE_CATEGORIES: ReadonlySet<string> = new Set(['health', 'fire', 'police', 'education', 'garbage']);

/** Otoyol ve rampa dışındaki (kenarına imar yapılabilen) yol karosu sayısı. */
export function countStreets(state: ModernCityState): number {
  let n = 0;
  for (const code of state.grid.road) if (code >= 1 && code <= 4) n++;
  return n;
}

/**
 * Şantiyeler bitip evler dolduğunda beklenen elektrik ihtiyacı (MW). `state.powerUseMW` on günde bir
 * yenilendiği için hızlı büyüyen kasabada açığı ancak başladıktan sonra gösterir.
 */
export function expectedPowerUseMW(state: ModernCityState): number {
  let mw = 0;
  for (const b of state.buildings) {
    mw += getBuildingPowerUseMW(b.zone === 'none' ? b : { ...b, occupants: b.maxOccupants, workers: b.maxWorkers });
  }
  return mw;
}

export function observeCity(state: ModernCityState, ui: Pick<TutorialUi, 'drawer'>): TutorialObservation {
  const { zone, powered, watered, sewaged } = state.grid;
  const o: TutorialObservation = {
    roads: countStreets(state),
    homesZoned: 0,
    homesPowered: 0,
    homesWatered: 0,
    homesSewaged: 0,
    powerPlants: 0,
    waterSources: 0,
    waterSourcesPowered: 0,
    sewagePlants: 0,
    sewagePlantsPowered: 0,
    services: 0,
    servicesWorking: 0,
    pop: state.pop,
    busLines: state.transitLines.filter((l) => l.kind === 'bus' && !l.broken).length,
    powerShort: state.powerUseMW > 0 && state.powerUseMW > state.powerProdMW,
    powerTight:
      state.powerProdMW > 0 &&
      state.pop < POWER_GUIDE_POP &&
      Math.max(state.powerUseMW, expectedPowerUseMW(state)) > state.powerProdMW * POWER_TIGHT_RATIO,
    waterShort: state.waterUseM3 > 0 && state.waterUseM3 > state.waterProdM3,
    sewageShort: state.sewageUseM3 > 0 && state.sewageUseM3 > state.sewageCapM3,
    running: !state.paused && state.speed > 0,
    budgetOpen: ui.drawer === 'budget',
  };
  for (let i = 0; i < zone.length; i++) {
    if (zone[i] !== ZONE_TYPE_TO_CODE.res_low && zone[i] !== ZONE_TYPE_TO_CODE.res_high) continue;
    o.homesZoned++;
    o.homesPowered += powered[i];
    o.homesWatered += watered[i];
    o.homesSewaged += sewaged[i];
  }
  for (const b of state.buildings) {
    if (b.zone !== 'none' || b.construction < 1) continue;
    const def = BUILDING_CATALOG[b.defId];
    if (!def) continue;
    if (def.powerProdMW > 0) o.powerPlants++;
    if (def.waterProdM3 > 0) {
      o.waterSources++;
      if (b.powered) o.waterSourcesPowered++;
    }
    if (def.sewageCapM3 > 0) {
      o.sewagePlants++;
      if (b.powered) o.sewagePlantsPowered++;
    }
    if (SERVICE_CATEGORIES.has(def.category)) {
      o.services++;
      if (isWorking(b)) o.servicesWorking++;
    }
  }
  return o;
}

function isWorking(b: ModernBuilding): boolean {
  return b.powered && b.watered && b.sewaged;
}

/** Altyapının "ulaştı" sayılması için konut imarının en az dörtte üçü beslenmeli. */
function reachNeed(o: TutorialObservation): number {
  return Math.max(NEED_HOMES * 0.5, Math.ceil(o.homesZoned * 0.75));
}

export function isStepDone(step: TutorialStepId, o: TutorialObservation, tut: ModernTutorialState): boolean {
  switch (step) {
    case 'road':
      return o.roads >= tut.baseRoads + NEED_ROADS;
    case 'zone':
      return o.homesZoned >= NEED_HOMES;
    case 'power':
      return o.powerPlants > 0 && o.homesPowered >= reachNeed(o);
    case 'water':
      return o.waterSourcesPowered > 0 && o.homesWatered >= reachNeed(o);
    case 'sewage':
      return o.sewagePlantsPowered > 0 && o.homesSewaged >= reachNeed(o);
    case 'residents':
      return o.pop >= NEED_FIRST_POP;
    case 'budget':
      return o.budgetOpen;
    case 'service':
      return o.servicesWorking > 0;
    case 'grow':
      return o.pop >= NEED_TOWN_POP;
    case 'bus':
      // Yeni oyuncu elektrik kesintisiyle baş başa bırakılmaz
      return o.busLines > 0 && !o.powerTight;
  }
}

/** Yapılmış adımı geçer (çağrı başına en çok bir adım; oyuncu her birinin bittiğini görür). Değiştiyse true. */
export function advanceTutorial(tut: ModernTutorialState, o: TutorialObservation): boolean {
  if (tut.status !== 'active' || !isStepDone(tut.step, o, tut)) return false;
  const next = TUTORIAL_STEPS[TUTORIAL_STEPS.indexOf(tut.step) + 1];
  if (next) tut.step = next;
  else tut.status = 'finished';
  return true;
}

export interface TutorialStepView {
  /** Metin anahtarı: `tut.<text>`; neden metni `tut.<step>.why`. */
  text: string;
  /** Adım dışı acil iş: başlık ve neden yazısı `tut.<aside>` altından gelir. */
  aside?: 'morePower';
  /** Vurgulanacak düğme; araç zaten seçiliyse null (iş haritada). */
  target: TutorialTarget | null;
  /** "Göster" düğmesinin açacağı şey. */
  show: TutorialTarget | null;
  progress: { have: number; need: number } | null;
  /** Bu iş için gereken yaklaşık para (yetmiyorsa uyarılır). */
  cost: number;
}

/** Araç seçimi zinciri: kategori kapalıysa kategori, araç seçili değilse kart, seçiliyse vurgu yok. */
function tool(
  ui: TutorialUi,
  category: 'roads' | 'zones' | 'power' | 'water' | 'services',
  item: string,
  selected: boolean,
): Pick<TutorialStepView, 'target' | 'show'> {
  const show = `item:${item}` as TutorialTarget;
  if (selected) return { target: null, show: null };
  return { target: ui.category === category ? show : (`cat:${category}` as TutorialTarget), show };
}

function build(ui: TutorialUi, category: 'power' | 'water' | 'services', id: string) {
  return { ...tool(ui, category, id, ui.tool === 'building' && ui.toolItem === id), cost: BUILDING_CATALOG[id].cost };
}

export function describeStep(tut: ModernTutorialState, o: TutorialObservation, ui: TutorialUi): TutorialStepView {
  const pylon = { ...tool(ui, 'power', 'power_pylon', ui.tool === 'power_line'), cost: POWER_LINE_COST_PER_CELL * 3 };
  const pipe = { ...tool(ui, 'water', 'pipe', ui.tool === 'pipe'), cost: PIPE_COST_PER_CELL * 12 };
  const morePower = {
    text: o.powerShort ? 'grow.power' : 'morePower.text',
    aside: 'morePower' as const,
    ...build(ui, 'power', 'wind_turbine'),
    progress: null,
  };
  switch (tut.step) {
    case 'road':
      return {
        text: 'road.text',
        ...tool(ui, 'roads', 'road_2l', ui.tool === 'road'),
        progress: { have: Math.max(0, o.roads - tut.baseRoads), need: NEED_ROADS },
        cost: ROAD_CATALOG.road_2l.cost * NEED_ROADS,
      };
    case 'zone':
      return {
        text: 'zone.text',
        ...tool(ui, 'zones', 'res_low', ui.tool === 'zone' && ui.toolItem === 'res_low'),
        progress: { have: o.homesZoned, need: NEED_HOMES },
        cost: 0,
      };
    case 'power': {
      const progress = { have: o.homesPowered, need: reachNeed(o) };
      if (o.powerPlants === 0) return { text: 'power.text', ...build(ui, 'power', 'wind_turbine'), progress: null };
      return { text: 'power.connect', ...pylon, progress };
    }
    case 'water': {
      const progress = { have: o.homesWatered, need: reachNeed(o) };
      if (o.waterSources === 0) return { text: 'water.text', ...build(ui, 'water', 'water_tower'), progress: null };
      if (o.waterSourcesPowered === 0) return { text: 'water.power', ...pylon, progress: null };
      return { text: 'water.pipe', ...pipe, progress };
    }
    case 'sewage': {
      const progress = { have: o.homesSewaged, need: reachNeed(o) };
      if (o.sewagePlants === 0) {
        return { text: 'sewage.text', ...build(ui, 'water', 'sewage_treatment_small'), progress: null };
      }
      if (o.sewagePlantsPowered === 0) return { text: 'sewage.power', ...pylon, progress: null };
      return { text: 'sewage.pipe', ...pipe, progress };
    }
    case 'residents': {
      const progress = { have: o.pop, need: NEED_FIRST_POP };
      if (!o.running) return { text: 'residents.paused', target: 'time:play', show: 'time:play', progress, cost: 0 };
      // Hızlı oynatmada ilk ay birkaç saniyede geçer: uyarı daha evler yapılırken gelmeli
      if (o.powerTight || o.powerShort) return { ...morePower, progress };
      return { text: 'residents.text', target: null, show: null, progress, cost: 0 };
    }
    case 'budget':
      if (o.powerTight) return morePower;
      return { text: 'budget.text', target: 'panel:budget', show: 'panel:budget', progress: null, cost: 0 };
    case 'service':
      if (o.powerTight) return morePower;
      if (o.services === 0) return { text: 'service.text', ...build(ui, 'services', 'clinic'), progress: null };
      return { text: 'service.connect', ...pipe, progress: null };
    case 'grow': {
      const progress = { have: o.pop, need: NEED_TOWN_POP };
      if (o.powerTight || o.powerShort) return { ...morePower, progress };
      if (o.waterShort) return { text: 'grow.water', ...build(ui, 'water', 'water_tower'), progress };
      if (o.sewageShort) return { text: 'grow.sewage', ...build(ui, 'water', 'sewage_treatment_small'), progress };
      if (!o.running) return { text: 'residents.paused', target: 'time:play', show: 'time:play', progress, cost: 0 };
      return { text: 'grow.text', target: null, show: 'item:res_low', progress, cost: 0 };
    }
    case 'bus': {
      const drawing = ui.tool === 'transit_line' && ui.toolItem === 'bus';
      // Başlanmış hat çizimi bölünmez
      if (o.powerTight && !(drawing && ui.transitStops > 0)) return morePower;
      return {
        text: drawing ? (ui.transitStops >= 2 ? 'bus.finish' : 'bus.stops') : 'bus.text',
        target: drawing ? (ui.transitStops >= 2 ? 'line:finish' : null) : ui.category === 'transit' ? 'line:bus' : 'cat:transit',
        show: drawing ? null : 'line:bus',
        progress: drawing ? { have: Math.min(2, ui.transitStops), need: 2 } : null,
        cost: TRANSIT_BASE_COST.bus + TRANSIT_STOP_COST.bus * 2,
      };
    }
  }
}

export function newTutorial(state: ModernCityState, status: 'offered' | 'active'): ModernTutorialState {
  // Yaşayan bir şehirde yeniden başlatılırsa eldeki yollar da sayılır; boş haritada yalnız yeni çizilenler
  const lived = state.pop > 0 || state.grid.zone.some((z) => z > 0);
  return { status, step: 'road', baseRoads: lived ? 0 : countStreets(state) };
}

/** Kayıttan okunan ilerlemeyi doğrular; tanınmayan veri yok sayılır. */
export function readTutorial(raw: unknown): ModernTutorialState | undefined {
  const r = raw as Partial<ModernTutorialState> | null | undefined;
  if (!r || typeof r !== 'object') return undefined;
  if (!['offered', 'active', 'finished', 'done', 'skipped'].includes(r.status as string)) return undefined;
  if (!TUTORIAL_STEPS.includes(r.step as TutorialStepId)) return undefined;
  return { status: r.status!, step: r.step!, baseRoads: Number(r.baseRoads) || 0 };
}
