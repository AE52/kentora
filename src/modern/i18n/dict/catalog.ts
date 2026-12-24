// Kentora — sözlük: katalog metinleri.
// Türkçe metinler sim/catalog.ts'deki tanımlardan otomatik üretilir (tek kaynak orası); burada yalnız İngilizce
// karşılıklar yazılır. Anahtar biçimi: `cat.<tür>.<id>.<alan>` (bkz. ../catalogText.ts).
// İmar binalarının açıklaması ("Düşük Yoğunluk Konut — Seviye 3") İngilizcede de otomatik üretilir.

import {
  BUILDING_CATALOG,
  LOAN_LIST,
  MAP_LIST,
  MODERN_MILESTONES,
  POLICY_LIST,
  ROAD_LIST,
  SPECIALIZATION_LIST,
  ZONE_LIST,
} from '../../sim/catalog';
import type { StringPair } from '../define';

/** İngilizce karşılıklar (anahtarlar Türkçe üretimle birebir aynı olmalı). */
const EN: Record<string, string> = {
  // ── Yollar ──
  'cat.road.road_2l.name': '2-Lane Street',
  'cat.road.road_2l.shortName': '2 Lanes',
  'cat.road.road_2l.description': 'Standard two-way street for neighborhoods. Ideal for housing and small shops.',
  'cat.road.road_2l_oneway.name': '2-Lane One-Way',
  'cat.road.road_2l_oneway.shortName': 'One-Way',
  'cat.road.road_2l_oneway.description': 'One-way city street that eases congestion at intersections.',
  'cat.road.road_4l_tree.name': '4-Lane Tree-Lined Boulevard',
  'cat.road.road_4l_tree.shortName': 'Boulevard',
  'cat.road.road_4l_tree.description': 'Its tree-lined median reduces noise and raises land value.',
  'cat.road.road_6l.name': '6-Lane Arterial',
  'cat.road.road_6l.shortName': '6 Lanes',
  'cat.road.road_6l.description': 'Wide arterial for dense city centers and industrial connections.',
  'cat.road.highway.name': 'Highway',
  'cat.road.highway.shortName': 'Highway',
  'cat.road.highway.description': 'High-speed intercity through route. Zoning directly alongside is not possible.',
  'cat.road.highway_ramp.name': 'Highway Ramp',
  'cat.road.highway_ramp.shortName': 'Ramp',
  'cat.road.highway_ramp.description': 'One-way on/off ramp linking the highway to city streets.',

  // ── İmar bölgeleri ──
  'cat.zone.res_low.name': 'Low Density Residential',
  'cat.zone.res_low.shortName': 'Low Res',
  'cat.zone.res_low.description': 'Detached houses and villas with gardens. Low noise, very happy families.',
  'cat.zone.res_high.name': 'High Density Residential',
  'cat.zone.res_high.shortName': 'High Res',
  'cat.zone.res_high.description': 'Modern apartment blocks and residential towers. Lots of people on little land.',
  'cat.zone.com_low.name': 'Low Density Commercial',
  'cat.zone.com_low.shortName': 'Low Com',
  'cat.zone.com_low.description': 'Corner shops, high street stores and local markets.',
  'cat.zone.com_high.name': 'High Density Commercial',
  'cat.zone.com_high.shortName': 'High Com',
  'cat.zone.com_high.description': 'Shopping towers and large city centers. High tax income and lots of activity.',
  'cat.zone.ind.name': 'Industrial Zone',
  'cat.zone.ind.shortName': 'Industrial',
  'cat.zone.ind.description': 'Workshops, production plants and factories. Provides jobs but pollutes the environment.',
  'cat.zone.office.name': 'Office Zone',
  'cat.zone.office.shortName': 'Office',
  'cat.zone.office.description': 'Studio offices and tech plazas. Employs an educated workforce without polluting.',

  // ── İmar binaları (açıklamaları otomatik) ──
  'cat.bld.res_low_1.name': 'Detached House',
  'cat.bld.res_low_2.name': 'Garden House',
  'cat.bld.res_low_3.name': 'Garden Villa',
  'cat.bld.res_low_4.name': 'Terrace Mansion',
  'cat.bld.res_low_5.name': 'Eco-Villa Estate',
  'cat.bld.res_high_1.name': 'Modern Apartments',
  'cat.bld.res_high_2.name': 'City Block',
  'cat.bld.res_high_3.name': 'Residence Tower',
  'cat.bld.res_high_4.name': 'Panorama Tower',
  'cat.bld.res_high_5.name': 'Skyview Residences',
  'cat.bld.com_low_1.name': 'Corner Shop',
  'cat.bld.com_low_2.name': 'High Street Store',
  'cat.bld.com_low_3.name': 'Market Hall',
  'cat.bld.com_low_4.name': 'Arcade Complex',
  'cat.bld.com_low_5.name': 'Lifestyle Market',
  'cat.bld.com_high_1.name': 'Business Arcade',
  'cat.bld.com_high_2.name': 'Shopping Tower',
  'cat.bld.com_high_3.name': 'Commerce Gallery',
  'cat.bld.com_high_4.name': 'Metropolitan Mall',
  'cat.bld.com_high_5.name': 'Bayside Trade Center',
  'cat.bld.ind_1.name': 'Small Workshop',
  'cat.bld.ind_2.name': 'Manufacturing Facility',
  'cat.bld.ind_3.name': 'Modern Factory',
  'cat.bld.ind_4.name': 'Automated Plant',
  'cat.bld.ind_5.name': 'High-Tech Manufacturing',
  'cat.bld.office_1.name': 'Studio Office',
  'cat.bld.office_2.name': 'Business Center',
  'cat.bld.office_3.name': 'Tech Plaza',
  'cat.bld.office_4.name': 'R&D Tower',
  'cat.bld.office_5.name': 'Innovation Campus',

  // ── Elektrik ──
  'cat.bld.wind_turbine.name': 'Wind Turbine',
  'cat.bld.wind_turbine.description':
    'Generates clean renewable power. Output (2–16 MW) depends on the wind speed at its location.',
  'cat.bld.coal_plant.name': 'Coal Power Plant',
  'cat.bld.coal_plant.description': 'Cheap, high-capacity power generation (60 MW). Causes heavy air pollution nearby.',
  'cat.bld.solar_farm.name': 'Solar Farm',
  'cat.bld.solar_farm.description': 'Clean, zero-pollution power facility (65 MW). Runs silently.',
  'cat.bld.gas_plant.name': 'Gas Power Plant',
  'cat.bld.gas_plant.description': 'High-efficiency thermal power plant (110 MW). Pollutes far less than coal.',
  'cat.bld.nuclear_plant.name': 'Nuclear Power Plant',
  'cat.bld.nuclear_plant.description':
    'Very high baseload power with no air pollution (240 MW, 0 pollution).',
  'cat.bld.power_pylon.name': 'Power Pylon',
  'cat.bld.power_pylon.description': 'Carries high-voltage power lines to districts far from power plants.',

  // ── Su ve kanalizasyon ──
  'cat.bld.water_pump.name': 'Coastal Water Pump',
  'cat.bld.water_pump.description':
    'Supplies the city with high-capacity clean water from a sea or river shore (2,000 m³).',
  'cat.bld.water_tower.name': 'Water Tower',
  'cat.bld.water_tower.description': 'Pumps groundwater into the network, no shoreline needed (900 m³).',
  'cat.bld.sewage_outfall.name': 'Sewage Outfall',
  'cat.bld.sewage_outfall.description':
    "Discharges the city's wastewater at the shoreline (2,000 m³). Pollutes the shore.",
  'cat.bld.sewage_treatment_small.name': 'Small Biological Treatment Plant',
  'cat.bld.sewage_treatment_small.description':
    'Starter biological treatment plant that can be built inland, no shoreline needed (1,500 m³).',
  'cat.bld.sewage_treatment.name': 'Sewage Treatment Plant',
  'cat.bld.sewage_treatment.description':
    'Treats wastewater biologically and discharges it without harming the environment (4,500 m³).',

  // ── Sağlık ve ölüm hizmetleri ──
  'cat.bld.clinic.name': 'Family Health Clinic',
  'cat.bld.clinic.description': 'Keeps nearby residents healthy and raises happiness and land value.',
  'cat.bld.hospital.name': 'City Hospital',
  'cat.bld.hospital.description':
    'Fully equipped city hospital with wide coverage. Greatly improves quality of life and land value.',
  'cat.bld.cemetery.name': 'City Cemetery',
  'cat.bld.cemetery.description':
    'Orderly burials and a peaceful green space support public health and civic satisfaction.',
  'cat.bld.crematorium.name': 'Modern Crematorium',
  'cat.bld.crematorium.description':
    'High-capacity modern burial and cremation facility. Protects public health with 4 times the capacity of a cemetery.',

  // ── Güvenlik ──
  'cat.bld.fire_station.name': 'Fire Station',
  'cat.bld.fire_station.description': 'Provides fire safety and helps buildings level up faster.',
  'cat.bld.police_station.name': 'Police Station',
  'cat.bld.police_station.description': 'Keeps order, lowers crime risk and strengthens commercial zones.',
  'cat.bld.prison_complex.name': 'Regional Prison',
  'cat.bld.prison_complex.description':
    'High-security regional prison. Cuts crime citywide by 45% and boosts police coverage.',

  // ── Eğitim ──
  'cat.bld.elementary_school.name': 'Elementary School',
  'cat.bld.elementary_school.description':
    'Raises education levels, helping homes level up and boosting office demand.',
  'cat.bld.high_school.name': 'High School',
  'cat.bld.high_school.description':
    'Provides secondary education and trains a skilled workforce for commerce and industry.',
  'cat.bld.university.name': 'City University',
  'cat.bld.university.description':
    'Higher education and research campus. Speeds up office and high-level commercial growth.',
  'cat.bld.library.name': 'Public Library',
  'cat.bld.library.description': 'Raises education for all ages and boosts nearby land value.',
  'cat.bld.science_museum.name': 'Science & Art Museum',
  'cat.bld.science_museum.description':
    'Interactive science galleries and exhibitions boost education, tourism and nearby land value (+40).',

  // ── Atık ──
  'cat.bld.garbage_depot.name': 'Waste & Recycling Center',
  'cat.bld.garbage_depot.description':
    "Collects and recycles the city's waste. Best placed away from housing.",
  'cat.bld.incinerator.name': 'Waste-to-Energy Incinerator',
  'cat.bld.incinerator.description': 'Disposes of large amounts of waste while feeding 18 MW of extra power into the grid.',

  // ── Parklar ve simge yapılar ──
  'cat.bld.city_park.name': 'City Park',
  'cat.bld.city_park.description':
    'Green space for relaxation. Reduces noise and raises land value and district happiness.',
  'cat.bld.botanical_park.name': 'Botanical Greenhouse Park',
  'cat.bld.botanical_park.description':
    'Glass-domed botanical greenhouse with walking gardens. Reduces noise and raises land value by +32.',
  'cat.bld.monument_tower.name': 'Republic Observation Tower',
  'cat.bld.monument_tower.description':
    "The city's landmark. Brings a big boost to land value, tourism and civic pride.",

  // ── Ulaşım ──
  'cat.bld.bus_depot.name': 'Bus Depot',
  'cat.bld.bus_depot.description': 'Runs city bus lines and reduces car traffic on nearby roads.',
  'cat.bld.tram_depot.name': 'Tram Depot',
  'cat.bld.tram_depot.description':
    'Quiet electric tram lines ease street congestion and raise land value.',
  'cat.bld.metro_entrance.name': 'Metro Station',
  'cat.bld.metro_entrance.description':
    'Access point to the underground metro network. Its high passenger capacity greatly relieves surface traffic.',
  'cat.bld.train_station.name': 'City Train Station',
  'cat.bld.train_station.description':
    'Commuter and intercity passenger rail terminal. Brings large-scale transport and a lively commercial scene.',
  'cat.bld.cargo_station.name': 'Cargo Train Station',
  'cat.bld.cargo_station.description': 'Moves industrial logistics onto rail, cutting heavy truck traffic.',
  'cat.bld.ferry_terminal.name': 'Ferry Pier',
  'cat.bld.ferry_terminal.description':
    'Carries passengers by sea and river and raises land value in waterfront districts.',
  'cat.bld.taxi_depot.name': 'Taxi Stand',
  'cat.bld.taxi_depot.description':
    'A fleet of 10 taxis: carries riders where public transport is weak, earns fares and slightly reduces car traffic.',
  'cat.bld.airport_terminal.name': 'Airport Terminal',
  'cat.bld.airport_terminal.description':
    'Regional air gateway. Brings tourism, high commercial income and prestige.',

  // ── Kilometre taşları ──
  'cat.ms.0.name': 'New Settlement',
  'cat.ms.0.summary': 'Unlocked: 4-Lane Tree-Lined Boulevard, Library, Cemetery, Bus Depot and +1 map area.',
  'cat.ms.1.name': 'Growing Town',
  'cat.ms.1.summary':
    'Unlocked: Solar Farm, Sewage Treatment Plant, High School, Botanical Greenhouse Park, Tram & Ferry and +1 map area.',
  'cat.ms.2.name': 'Borough Center',
  'cat.ms.2.summary':
    'Unlocked: High Density zoning, City Hospital, Modern Crematorium, Regional Prison, Science Museum, Metro/Train Station and +2 map areas.',
  'cat.ms.3.name': 'Thriving City',
  'cat.ms.3.summary':
    'Unlocked: Office Zone, Highway, Nuclear Power Plant, City University, Observation Tower and +2 map areas.',
  'cat.ms.4.name': 'Regional Center',
  'cat.ms.4.summary': 'Earned: Airport Terminal, a regional development grant and +2 map areas.',
  'cat.ms.5.name': 'Urban Center',
  'cat.ms.5.summary': 'Earned: Urban Center status, an infrastructure grant and +2 map areas.',
  'cat.ms.6.name': 'Metropolitan City',
  'cat.ms.6.summary': 'Earned: Metropolitan City status, a major grant and +2 map areas.',
  'cat.ms.7.name': 'Metropolis',
  'cat.ms.7.summary': 'Unlocked: Metropolis status, an expansion grant and +3 map areas.',
  'cat.ms.8.name': 'Great Metropolis',
  'cat.ms.8.summary': 'Unlocked: Great Metropolis status, an advanced development grant and +3 map areas.',
  'cat.ms.9.name': 'Megacity',
  'cat.ms.9.summary': 'Megacity reached! All 25 remaining map areas unlocked and a major metropolis grant earned.',

  // ── Krediler ──
  'cat.loan.loan_short.name': 'Short-Term Loan',
  'cat.loan.loan_short.description':
    'A 12-month municipal loan for urgent infrastructure and early investments.',
  'cat.loan.loan_infra.name': 'Infrastructure Loan',
  'cat.loan.loan_infra.description':
    'A 24-month development loan for power plants, hospitals and transport networks.',
  'cat.loan.loan_metro.name': 'Metropolitan Project Loan',
  'cat.loan.loan_metro.description':
    'A 36-month low-interest loan for metros, train stations and major urban projects.',

  // ── Mahalle politikaları ──
  'cat.policy.smart_meter.name': 'Smart Meters',
  'cat.policy.smart_meter.description':
    'Smart energy metering in every building in the district lowers electricity use.',
  'cat.policy.smart_meter.effectSummary': 'Electricity use -15%',
  'cat.policy.water_saving.name': 'Water Conservation',
  'cat.policy.water_saving.description':
    'Low-flow fixtures and rainwater recovery reduce the load on water and sewage.',
  'cat.policy.water_saving.effectSummary': 'Water and sewage -15%',
  'cat.policy.heavy_traffic_ban.name': 'Heavy Traffic Ban',
  'cat.policy.heavy_traffic_ban.description':
    'Keeps heavy trucks off local streets, reducing noise and traffic.',
  'cat.policy.heavy_traffic_ban.effectSummary': 'Residential noise & traffic -25%',
  'cat.policy.free_transit.name': 'Free Public Transport',
  'cat.policy.free_transit.description':
    'Makes district stops free to boost public transport use; no ticket income is collected.',
  'cat.policy.free_transit.effectSummary': 'Passengers +40%, fares ₵0',
  'cat.policy.zero_waste.name': 'Zero Waste',
  'cat.policy.zero_waste.description':
    'On-site sorting and composting sharply cut the amount of garbage the district produces.',
  'cat.policy.zero_waste.effectSummary': 'Garbage -30%',
  'cat.policy.clean_air.name': 'Clean Air Filters',
  'cat.policy.clean_air.description':
    'Strict emission controls and filtering support reduce local air pollution.',
  'cat.policy.clean_air.effectSummary': 'Pollution -25%',
  'cat.policy.small_business.name': 'Small Business Support',
  'cat.policy.small_business.description':
    'Promotional support for local shops and high street stores raises commercial income.',
  'cat.policy.small_business.effectSummary': 'Commercial income +15%',
  'cat.policy.green_roofs.name': 'Green Roofs',
  'cat.policy.green_roofs.description':
    'Requiring planted terraces and roofs raises happiness and land value.',
  'cat.policy.green_roofs.effectSummary': 'Happiness +6, land value +10',
  'cat.policy.tech_homes.name': 'Smart Homes & Fiber',
  'cat.policy.tech_homes.description':
    'High-speed fiber and smart home systems speed up residential and office growth.',
  'cat.policy.tech_homes.effectSummary': 'Residential/office level-up speed +25%, land value +8',
  'cat.policy.night_economy.name': 'Evening Economy',
  'cat.policy.night_economy.description':
    'Evening culture and shopping hours raise commercial income but add a little noise.',
  'cat.policy.night_economy.effectSummary': 'Commercial income +20%, noise +8',

  // ── Uzmanlaşmalar ──
  'cat.spec.agriculture.name': 'Agriculture & Food Industry',
  'cat.spec.agriculture.shortName': 'Farming',
  'cat.spec.agriculture.description':
    'Develops low-pollution farms, greenhouses and food processing plants on fertile land.',
  'cat.spec.agriculture.effectSummary':
    'Industrial pollution -90%, food income +22% (+35% on fertile land)',
  'cat.spec.forestry.name': 'Forestry & Timber',
  'cat.spec.forestry.shortName': 'Forestry',
  'cat.spec.forestry.description':
    'Sustainable forestry and modern timber workshops for clean production.',
  'cat.spec.forestry.effectSummary': 'Industrial pollution -85%, timber income +18%, land value +6',
  'cat.spec.oil.name': 'Oil & Petrochemicals',
  'cat.spec.oil.shortName': 'Oil',
  'cat.spec.oil.description':
    'High-value oil refining and energy industry. Pollution rises, but tax income soars.',
  'cat.spec.oil.effectSummary': 'Industrial income +45%, pollution +35%',
  'cat.spec.ore.name': 'Mining & Metallurgy',
  'cat.spec.ore.shortName': 'Mining',
  'cat.spec.ore.description':
    'Heavy metal and raw materials industry built on ore deposits. Strong exports and tax income.',
  'cat.spec.ore.effectSummary': 'Industrial income +38%, pollution +25%, noise +25%',
  'cat.spec.tourism.name': 'Tourism & Hospitality',
  'cat.spec.tourism.shortName': 'Tourism',
  'cat.spec.tourism.description':
    'Boutique hotels, beach resorts and tourist shopping bring in strong foreign spending and tax income.',
  'cat.spec.tourism.effectSummary': 'Commercial income +30%, land value +14, hotel architecture',
  'cat.spec.leisure.name': 'Leisure & Culture Quarter',
  'cat.spec.leisure.shortName': 'Leisure',
  'cat.spec.leisure.description':
    'Concert venues, restaurants and lively social spots raise commercial income and happiness.',
  'cat.spec.leisure.effectSummary': 'Commercial income +32%, happiness +5, noise +35%',
  'cat.spec.eco_res.name': 'Eco Housing (Sustainable)',
  'cat.spec.eco_res.shortName': 'Eco Homes',
  'cat.spec.eco_res.description':
    'Eco-friendly homes with solar panels and rainwater harvesting. Lower power and water use.',
  'cat.spec.eco_res.effectSummary': 'Residential power/water -20%, happiness +8, land value +12',

  // ── Haritalar (adlar özel isimdir, aynen kalır) ──
  'cat.map.marmar_koyu.name': 'Marmar Koyu',
  'cat.map.marmar_koyu.subtitle': 'Sheltered bay, windy hills and a northern highway',
  'cat.map.marmar_koyu.description':
    'A balanced starter map with a sheltered bay to the south, windy hills to the north and wide, flat land to build on.',
  'cat.map.dicleyaka.name': 'Dicleyaka Deltası',
  'cat.map.dicleyaka.subtitle': 'Broad river, fertile delta islands and bridge crossings',
  'cat.map.dicleyaka.description':
    'A broad river winds through the middle of the city past fertile farmland. A map about bridges and riverside planning.',
  'cat.map.bozdag.name': 'Bozdağ Vadisi',
  'cat.map.bozdag.subtitle': 'Valley highway, rich ore and forest slopes and a mountain river',
  'cat.map.bozdag.description':
    'A fertile valley corridor between two mountain ranges, with rich ore deposits, dense forests and strong winds.',

  // ── Zorluk ──
  'cat.difficulty.Kolay': 'Easy',
  'cat.difficulty.Orta': 'Medium',
  'cat.difficulty.Zor': 'Hard',
};

/** İngilizce karşılığı yazılmamış anahtarlar (test boş olmasını bekler). */
export const CATALOG_EN_MISSING: string[] = [];

function build(): Record<string, StringPair> {
  const out: Record<string, StringPair> = {};
  const add = (key: string, tr: string, enFallback?: string) => {
    let en = EN[key] ?? enFallback;
    if (en === undefined) {
      CATALOG_EN_MISSING.push(key);
      en = tr;
    }
    out[key] = [tr, en];
  };
  for (const r of ROAD_LIST) {
    add(`cat.road.${r.id}.name`, r.name);
    add(`cat.road.${r.id}.shortName`, r.shortName);
    add(`cat.road.${r.id}.description`, r.description);
  }
  for (const z of ZONE_LIST) {
    add(`cat.zone.${z.id}.name`, z.name);
    add(`cat.zone.${z.id}.shortName`, z.shortName);
    add(`cat.zone.${z.id}.description`, z.description);
  }
  for (const b of Object.values(BUILDING_CATALOG)) {
    add(`cat.bld.${b.id}.name`, b.name);
    if (b.category === 'zone' && b.zone !== 'none') {
      const zoneEn = EN[`cat.zone.${b.zone}.name`];
      add(`cat.bld.${b.id}.description`, b.description, zoneEn ? `${zoneEn} — Level ${b.level}` : undefined);
    } else {
      add(`cat.bld.${b.id}.description`, b.description);
    }
  }
  for (const m of MODERN_MILESTONES) {
    add(`cat.ms.${m.index}.name`, m.name);
    add(`cat.ms.${m.index}.summary`, m.summary);
  }
  for (const l of LOAN_LIST) {
    add(`cat.loan.${l.id}.name`, l.name);
    add(`cat.loan.${l.id}.description`, l.description);
  }
  for (const p of POLICY_LIST) {
    add(`cat.policy.${p.id}.name`, p.name);
    add(`cat.policy.${p.id}.description`, p.description);
    add(`cat.policy.${p.id}.effectSummary`, p.effectSummary);
  }
  for (const s of SPECIALIZATION_LIST) {
    add(`cat.spec.${s.id}.name`, s.name);
    add(`cat.spec.${s.id}.shortName`, s.shortName);
    add(`cat.spec.${s.id}.description`, s.description);
    add(`cat.spec.${s.id}.effectSummary`, s.effectSummary);
  }
  for (const m of MAP_LIST) {
    add(`cat.map.${m.id}.name`, m.name);
    add(`cat.map.${m.id}.subtitle`, m.subtitle);
    add(`cat.map.${m.id}.description`, m.description);
  }
  for (const d of ['Kolay', 'Orta', 'Zor'] as const) add(`cat.difficulty.${d}`, d);
  for (const key of Object.keys(EN)) {
    if (!(key in out)) CATALOG_EN_MISSING.push(`(kullanılmayan) ${key}`);
  }
  return out;
}

export const CATALOG_STRINGS: Readonly<Record<string, StringPair>> = build();
