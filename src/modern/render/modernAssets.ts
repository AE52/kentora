import { Assets, Texture } from 'pixi.js';

export const MODERN_SPRITES = [
  // Konut binaları (temel + Lv2–5 mimari yükseliş varyantları + geriye uyumlu takma ad)
  'res_house', 'res_house_2', 'res_house_3', 'res_house_4', 'res_duplex',
  'res_l2_villa', 'res_l2_townhouse', 'res_l3_courtyard', 'res_l3_loft',
  'res_apt', 'res_apt_2', 'res_tower', 'res_tower_2',
  'res_l4_coastal', 'res_l4_skygarden', 'res_l5_penthouse', 'res_l5_spire',
  // Ticaret ve ofis binaları (8 ticaret + 4 ofis)
  'com_shop', 'com_shop_2', 'com_bistro', 'com_supermarket',
  'com_market', 'com_plaza', 'com_plaza_2', 'com_dept_store',
  'off_mid', 'off_mid_2', 'off_tower', 'off_tower_2',
  // Sanayi (8 varyant), inşaat aşamaları ve kent parkı
  'ind_workshop', 'ind_warehouse', 'ind_bottling', 'ind_factory',
  'ind_factory_2', 'ind_solar_logistics', 'ind_rd_lab', 'ind_robotics',
  'const_site_small', 'const_scaffold_mid', 'const_crane_high', 'park_plaza',
  // Altyapı ve kentsel hizmetler (4x3)
  'wind_turbine', 'coal_plant', 'solar_farm', 'power_pylon',
  'water_pump', 'water_tower', 'sewage_treatment', 'garbage_depot',
  'clinic', 'fire_station', 'police_station', 'elementary_school',
  // Aşama B kamu ve ileri altyapı binaları (4x2)
  'hospital', 'high_school', 'university', 'library',
  'gas_plant', 'incinerator', 'cemetery', 'monument_tower',
  // Aşama C toplu taşıma ve lojistik merkezleri (4x2)
  'bus_depot', 'tram_depot', 'metro_entrance', 'train_station',
  'cargo_station', 'ferry_terminal', 'taxi_depot', 'airport_terminal',
  // Aşama D/E uzmanlaşma ve ileri enerji/kamu/kültür binaları (4x2)
  'eco_house', 'farm_industry', 'forestry_mill', 'tourism_hotel',
  'nuclear_plant', 'prison_complex', 'botanical_park', 'science_museum',
  // 4-yönlü 2:1 izometrik gerçekçi 3B araçlar (4x3)
  'veh_car_ne', 'veh_car_se', 'veh_car_sw', 'veh_car_nw',
  'veh_bus_ne', 'veh_bus_se', 'veh_bus_sw', 'veh_bus_nw',
  'veh_truck_ne', 'veh_truck_se', 'veh_truck_sw', 'veh_truck_nw',
  // 4-yönlü 2:1 izometrik gerçekçi 3B acil ve tramvay araçları (4x3)
  'veh_firetruck_ne', 'veh_firetruck_se', 'veh_firetruck_sw', 'veh_firetruck_nw',
  'veh_ambulance_ne', 'veh_ambulance_se', 'veh_ambulance_sw', 'veh_ambulance_nw',
  'veh_tram_ne', 'veh_tram_se', 'veh_tram_sw', 'veh_tram_nw',
  // Geriye uyumlu ve özel/raylı araçlar (4x2)
  'veh_car_red', 'veh_car_blue', 'veh_bus', 'veh_truck',
  'veh_tram', 'veh_train', 'veh_firetruck', 'veh_ambulance',
  // Döşenebilir 2:1 izometrik asfalt yol parçaları (4x2)
  'road_2l_ne', 'road_2l_nw', 'road_4way', 'road_t',
  'road_curve', 'road_culdesac', 'road_blvd_ne', 'road_roundabout',
  // Arayüz madalyon simgeleri (4x3)
  'ico_road', 'ico_zone', 'ico_power', 'ico_water',
  'ico_garbage', 'ico_health', 'ico_fire', 'ico_police',
  'ico_education', 'ico_transit', 'ico_bulldoze', 'ico_overlay',
] as const;

export type ModernSpriteName = (typeof MODERN_SPRITES)[number];
export type ModernIsoDir = 'ne' | 'se' | 'sw' | 'nw';
export type ModernVehicleKind = 'car' | 'bus' | 'truck' | 'firetruck' | 'ambulance' | 'tram';

const MODERN_SPRITE_SET: ReadonlySet<string> = new Set(MODERN_SPRITES);

// Konut yoğunluk ve seviye bazlı mimari yükseliş havuzları (düşük vs yüksek yoğunluk kesin ayrımı)
const RES_LOW_L1_2_POOL: readonly ModernSpriteName[] = ['res_house', 'res_house_2', 'res_house_3', 'res_house_4'];
const RES_LOW_L3_POOL: readonly ModernSpriteName[] = ['res_l2_villa', 'res_l2_townhouse', 'res_house_3', 'res_house_4'];
const RES_LOW_L4_5_POOL: readonly ModernSpriteName[] = ['res_l2_villa', 'res_l2_townhouse', 'res_house_4', 'res_house_2'];

const RES_HIGH_L1_2_POOL: readonly ModernSpriteName[] = ['res_apt', 'res_apt_2', 'res_l3_courtyard', 'res_l3_loft'];
const RES_HIGH_L3_POOL: readonly ModernSpriteName[] = ['res_l3_courtyard', 'res_l3_loft', 'res_tower', 'res_apt_2'];
const RES_HIGH_L4_POOL: readonly ModernSpriteName[] = ['res_l4_coastal', 'res_l4_skygarden', 'res_tower', 'res_tower_2'];
const RES_HIGH_L5_POOL: readonly ModernSpriteName[] = ['res_l5_penthouse', 'res_l5_spire', 'res_l4_skygarden', 'res_l4_coastal'];

// Eko-konut uzmanlaşma havuzları (düşük yoğunlukta %50 villa/bahçeli ev + %50 eco_house; yüksekte eco_house / skygarden)
const ECO_RES_LOW_POOL: readonly ModernSpriteName[] = [
  'eco_house',
  'res_l2_villa',
  'eco_house',
  'res_house_4',
  'eco_house',
  'res_l2_townhouse',
];
const ECO_RES_HIGH_POOL: readonly ModernSpriteName[] = ['eco_house', 'res_l4_skygarden'];

// Ticaret (düşük/yüksek yoğunluk) ve sanayi (8 tasarım) seviye + varyant havuzları
const COM_LOW_POOL: readonly ModernSpriteName[] = ['com_shop', 'com_shop_2', 'com_bistro', 'com_supermarket', 'com_market'];
const COM_HIGH_L1_2_POOL: readonly ModernSpriteName[] = ['com_market', 'com_plaza', 'com_dept_store', 'com_shop_2'];
const COM_HIGH_L3_5_POOL: readonly ModernSpriteName[] = ['com_plaza', 'com_plaza_2', 'com_dept_store', 'tourism_hotel'];
const IND_LOW_POOL: readonly ModernSpriteName[] = ['ind_workshop', 'ind_warehouse', 'ind_bottling', 'ind_factory'];
const IND_HIGH_POOL: readonly ModernSpriteName[] = ['ind_factory_2', 'ind_solar_logistics', 'ind_rd_lab', 'ind_robotics'];
const OFF_MID_POOL: readonly ModernSpriteName[] = ['off_mid', 'off_mid_2'];
const OFF_TOWER_POOL: readonly ModernSpriteName[] = ['off_tower', 'off_tower_2'];

const BUILDING_VARIANT_POOLS: Readonly<Record<string, readonly ModernSpriteName[]>> = {
  res_house: RES_LOW_L1_2_POOL,
  res_duplex: RES_LOW_L1_2_POOL,
  res_apt: RES_HIGH_L1_2_POOL,
  res_tower: RES_HIGH_L4_POOL,
  com_shop: COM_LOW_POOL,
  com_plaza: COM_HIGH_L1_2_POOL,
  off_mid: OFF_MID_POOL,
  off_tower: OFF_TOWER_POOL,
  ind_workshop: IND_LOW_POOL,
  ind_warehouse: IND_LOW_POOL,
  ind_factory: IND_HIGH_POOL,
};

const CATALOG_KEY_TO_POOL: Readonly<Record<string, readonly ModernSpriteName[]>> = {
  res_low_1: RES_LOW_L1_2_POOL,
  res_low_2: RES_LOW_L1_2_POOL,
  res_low_3: RES_LOW_L3_POOL,
  res_low_4: RES_LOW_L4_5_POOL,
  res_low_5: RES_LOW_L4_5_POOL,
  res_high_1: RES_HIGH_L1_2_POOL,
  res_high_2: RES_HIGH_L1_2_POOL,
  res_high_3: RES_HIGH_L3_POOL,
  res_high_4: RES_HIGH_L4_POOL,
  res_high_5: RES_HIGH_L5_POOL,
  com_low_1: COM_LOW_POOL,
  com_low_2: COM_LOW_POOL,
  com_low_3: COM_LOW_POOL,
  com_low_4: COM_LOW_POOL,
  com_low_5: COM_LOW_POOL,
  com_high_1: COM_HIGH_L1_2_POOL,
  com_high_2: COM_HIGH_L1_2_POOL,
  com_high_3: COM_HIGH_L3_5_POOL,
  com_high_4: COM_HIGH_L3_5_POOL,
  com_high_5: COM_HIGH_L3_5_POOL,
  ind_1: IND_LOW_POOL,
  ind_2: IND_LOW_POOL,
  ind_3: IND_HIGH_POOL,
  ind_4: IND_HIGH_POOL,
  ind_5: IND_HIGH_POOL,
  office_1: OFF_MID_POOL,
  office_2: OFF_MID_POOL,
  office_3: OFF_TOWER_POOL,
  office_4: OFF_TOWER_POOL,
  office_5: OFF_TOWER_POOL,
  city_park: ['park_plaza'],
  gas_plant: ['gas_plant'],
  sewage_outfall: ['sewage_treatment'],
  // Aşama D/E uzmanlaşma ve ileri enerji/kamu/kültür eşlemeleri
  eco_house: ['eco_house'],
  eco_res: ['eco_house'],
  farm_industry: ['farm_industry'],
  agriculture: ['farm_industry'],
  forestry_mill: ['forestry_mill'],
  forestry: ['forestry_mill'],
  tourism_hotel: ['tourism_hotel'],
  tourism: ['tourism_hotel'],
  leisure: ['tourism_hotel'],
  oil: IND_HIGH_POOL,
  ore: IND_HIGH_POOL,
  nuclear_plant: ['nuclear_plant'],
  prison_complex: ['prison_complex'],
  botanical_park: ['botanical_park'],
  science_museum: ['science_museum'],
};

interface SpecializationRule {
  zonePrefix: string;
  pool: readonly ModernSpriteName[];
  highPool?: readonly ModernSpriteName[];
  useDensityForHighPool?: boolean;
}

// Uzmanlaşma havuzları: eko-konut yoğunluk bazlı; diğerleri ana özel sprite + tematik varyasyon
const SPECIALIZATION_SPRITE_MAP: Readonly<Record<string, SpecializationRule>> = {
  eco_res: {
    zonePrefix: 'res_',
    pool: ECO_RES_LOW_POOL,
    highPool: ECO_RES_HIGH_POOL,
    useDensityForHighPool: true,
  },
  agriculture: {
    zonePrefix: 'ind_',
    pool: ['farm_industry', 'farm_industry', 'ind_bottling', 'farm_industry', 'farm_industry', 'ind_solar_logistics'],
  },
  forestry: {
    zonePrefix: 'ind_',
    pool: ['forestry_mill', 'forestry_mill', 'ind_workshop', 'forestry_mill', 'forestry_mill', 'ind_warehouse'],
  },
  tourism: {
    zonePrefix: 'com_',
    pool: ['tourism_hotel', 'tourism_hotel', 'com_bistro', 'tourism_hotel', 'tourism_hotel', 'com_dept_store'],
  },
  leisure: {
    zonePrefix: 'com_',
    pool: ['tourism_hotel', 'tourism_hotel', 'com_bistro', 'tourism_hotel', 'tourism_hotel', 'com_market'],
  },
  oil: {
    zonePrefix: 'ind_',
    pool: ['ind_factory', 'ind_bottling', 'ind_warehouse', 'ind_workshop'],
    highPool: ['ind_factory_2', 'ind_bottling', 'ind_robotics', 'ind_solar_logistics'],
  },
  ore: {
    zonePrefix: 'ind_',
    pool: ['ind_workshop', 'ind_warehouse', 'ind_factory', 'ind_bottling'],
    highPool: ['ind_factory_2', 'ind_robotics', 'ind_solar_logistics', 'ind_rd_lab'],
  },
};

const ZONED_LEVEL_RE = /^(res_low|res_high|com_low|com_high|ind|office)_([1-5])$/;

function pickFromPool(pool: readonly ModernSpriteName[], variantSeed: number): ModernSpriteName {
  const n = pool.length;
  if (n <= 1) return pool[0];
  const idx = ((Math.floor(variantSeed) % n) + n) % n;
  return pool[idx];
}

function clampBuildingLevel(level: number): number {
  return Math.max(1, Math.min(5, Math.round(level)));
}

function isHighDensityResidential(normalized: string, zonedBase?: string): boolean {
  return (
    zonedBase === 'res_high' ||
    normalized === 'res_high' ||
    normalized === 'res_apt' ||
    normalized === 'res_tower' ||
    normalized.startsWith('res_apt_') ||
    normalized.startsWith('res_tower_') ||
    normalized.startsWith('res_l3_') ||
    normalized.startsWith('res_l4_') ||
    normalized.startsWith('res_l5_')
  );
}

function isHighDensityCommercial(normalized: string, zonedBase?: string): boolean {
  return (
    zonedBase === 'com_high' ||
    normalized === 'com_high' ||
    normalized === 'com_plaza' ||
    normalized.startsWith('com_plaza_') ||
    normalized === 'com_dept_store'
  );
}

function pickResidentialPool(level: number, isHighDensity: boolean): readonly ModernSpriteName[] {
  if (!isHighDensity) {
    if (level <= 2) return RES_LOW_L1_2_POOL;
    if (level === 3) return RES_LOW_L3_POOL;
    return RES_LOW_L4_5_POOL;
  }
  if (level <= 2) return RES_HIGH_L1_2_POOL;
  if (level === 3) return RES_HIGH_L3_POOL;
  if (level === 4) return RES_HIGH_L4_POOL;
  return RES_HIGH_L5_POOL;
}

function pickCommercialPool(level: number, isHighDensity: boolean): readonly ModernSpriteName[] {
  if (!isHighDensity) return COM_LOW_POOL;
  return level >= 3 ? COM_HIGH_L3_5_POOL : COM_HIGH_L1_2_POOL;
}

export function pickModernBuildingSprite(
  spriteKey: string,
  variantSeed: number,
  specialization?: string,
  level?: number,
): ModernSpriteName {
  const normalized = spriteKey.startsWith('modern_') ? spriteKey.slice(7) : spriteKey;
  const zonedMatch = ZONED_LEVEL_RE.exec(normalized);
  const zonedBase = zonedMatch?.[1];
  const inferredLevel = zonedMatch ? Number(zonedMatch[2]) : undefined;
  const hasExplicitLevel = typeof level === 'number' && Number.isFinite(level);
  const effectiveLevel = hasExplicitLevel ? clampBuildingLevel(level) : inferredLevel;

  if (specialization && specialization !== 'none') {
    const specRule = SPECIALIZATION_SPRITE_MAP[specialization];
    if (specRule && normalized.startsWith(specRule.zonePrefix)) {
      const useHigh = Boolean(
        specRule.highPool &&
          (specRule.useDensityForHighPool
            ? isHighDensityResidential(normalized, zonedBase)
            : (effectiveLevel ?? 1) >= 4),
      );
      return pickFromPool(useHigh ? specRule.highPool! : specRule.pool, variantSeed);
    }
  }

  // Konut (res_*): düşük yoğunluk (banliyö/villa) ve yüksek yoğunluk (apartman/kule) kesin ayrımı
  if (
    zonedBase === 'res_low' ||
    zonedBase === 'res_high' ||
    normalized === 'res_low' ||
    normalized === 'res_high'
  ) {
    const lvl = effectiveLevel ?? 1;
    const isHigh = zonedBase === 'res_high' || normalized === 'res_high';
    return pickFromPool(pickResidentialPool(lvl, isHigh), variantSeed);
  }
  if (hasExplicitLevel && normalized.startsWith('res_')) {
    const isHigh = isHighDensityResidential(normalized, zonedBase);
    return pickFromPool(pickResidentialPool(effectiveLevel!, isHigh), variantSeed);
  }

  // Ticaret (com_*): düşük yoğunluk (1–2 katlı cadde dükkanları) ve yüksek yoğunluk (plaza/AVM/otel) kesin ayrımı
  if (
    zonedBase === 'com_low' ||
    zonedBase === 'com_high' ||
    normalized === 'com_low' ||
    normalized === 'com_high'
  ) {
    const lvl = effectiveLevel ?? 1;
    const isHigh = zonedBase === 'com_high' || normalized === 'com_high';
    return pickFromPool(pickCommercialPool(lvl, isHigh), variantSeed);
  }
  if (hasExplicitLevel && normalized.startsWith('com_')) {
    const isHigh = isHighDensityCommercial(normalized, zonedBase);
    return pickFromPool(pickCommercialPool(effectiveLevel!, isHigh), variantSeed);
  }

  // Sanayi (ind_*): 8 farklı tasarımla S1-2 / S3-5 havuzu
  if (zonedBase === 'ind') {
    const lvl = effectiveLevel ?? 1;
    return pickFromPool(lvl >= 3 ? IND_HIGH_POOL : IND_LOW_POOL, variantSeed);
  }
  if (hasExplicitLevel && normalized.startsWith('ind_')) {
    return pickFromPool(effectiveLevel! >= 3 ? IND_HIGH_POOL : IND_LOW_POOL, variantSeed);
  }

  // Ofis (office_*): orta / kule seviye ayrımı
  if (zonedBase === 'office' || (hasExplicitLevel && normalized.startsWith('off'))) {
    const lvl = effectiveLevel ?? 1;
    return pickFromPool(lvl >= 3 ? OFF_TOWER_POOL : OFF_MID_POOL, variantSeed);
  }

  const directPool = BUILDING_VARIANT_POOLS[normalized];
  if (directPool) return pickFromPool(directPool, variantSeed);

  const catalogPool = CATALOG_KEY_TO_POOL[normalized];
  if (catalogPool) return pickFromPool(catalogPool, variantSeed);

  if (MODERN_SPRITE_SET.has(normalized)) {
    return normalized as ModernSpriteName;
  }
  return 'res_house';
}

export function pickConstructionSprite(level: number, progress01: number): ModernSpriteName {
  const p = Number.isFinite(progress01) ? Math.max(0, Math.min(1, progress01)) : 0;
  if (p < 0.34) return 'const_site_small';
  if ((level >= 4 && p >= 0.48) || (level >= 3 && p >= 0.62)) {
    return 'const_crane_high';
  }
  return 'const_scaffold_mid';
}

const VEHICLE_4DIR: Readonly<Record<ModernVehicleKind, Readonly<Record<ModernIsoDir, ModernSpriteName>>>> = {
  car: { ne: 'veh_car_ne', se: 'veh_car_se', sw: 'veh_car_sw', nw: 'veh_car_nw' },
  bus: { ne: 'veh_bus_ne', se: 'veh_bus_se', sw: 'veh_bus_sw', nw: 'veh_bus_nw' },
  truck: { ne: 'veh_truck_ne', se: 'veh_truck_se', sw: 'veh_truck_sw', nw: 'veh_truck_nw' },
  firetruck: { ne: 'veh_firetruck_ne', se: 'veh_firetruck_se', sw: 'veh_firetruck_sw', nw: 'veh_firetruck_nw' },
  ambulance: { ne: 'veh_ambulance_ne', se: 'veh_ambulance_se', sw: 'veh_ambulance_sw', nw: 'veh_ambulance_nw' },
  tram: { ne: 'veh_tram_ne', se: 'veh_tram_se', sw: 'veh_tram_sw', nw: 'veh_tram_nw' },
};

export function pickVehicleSprite(kind: ModernVehicleKind, dir: ModernIsoDir): ModernSpriteName {
  return VEHICLE_4DIR[kind][dir];
}

export const modernTex: Record<string, Texture> = {};

let loadedModern = false;
let loadingModern: Promise<void> | null = null;

export function modernAssetUrl(name: string, ext = 'png'): string {
  return `${import.meta.env.BASE_URL}assets/modern/${name}.${ext}`;
}

export function getModernTex(name: string): Texture {
  return modernTex[name] ?? Texture.WHITE;
}

export async function loadModernAssets(onProgress?: (p: number) => void): Promise<void> {
  if (loadedModern) {
    onProgress?.(1);
    return;
  }
  if (loadingModern) {
    await loadingModern;
    onProgress?.(1);
    return;
  }

  loadingModern = (async () => {
    const list = MODERN_SPRITES.map(name => ({
      name,
      alias: `modern:${name}`,
      src: modernAssetUrl(name),
    }));
    const total = list.length;
    let done = 0;
    const tick = () => {
      done++;
      onProgress?.(done / total);
    };

    // Tek bir görsel yüklenemezse tüm yüklemeyi kilitleme; yedek doku ile devam et
    const batchSize = 8;
    for (let i = 0; i < list.length; i += batchSize) {
      const batch = list.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async item => {
          try {
            const loaded = await Assets.load<Texture>({ alias: item.alias, src: item.src });
            modernTex[item.name] = loaded ?? Texture.WHITE;
          } catch (err) {
            console.warn('Modern varlık yüklenemedi, yedek doku kullanılıyor:', item.name, item.src, err);
            modernTex[item.name] = Texture.WHITE;
          } finally {
            tick();
          }
        })
      );
    }

    loadedModern = true;
    onProgress?.(1);
  })();

  try {
    await loadingModern;
  } finally {
    loadingModern = null;
  }
}
