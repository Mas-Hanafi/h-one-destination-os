/**
 * Canonical Open-Source Demo Dataset: H One - Theme Park
 * - 1 Main Gate + 30 Dummy Rides across 5 Thematic Zones (6 rides/zone)
 * - 5 Paket Terusan (1 per Zone: Main Gate + 6 Rides)
 * - 1 Paket All-In (Main Gate + all 30 Rides = 31 entitlements)
 * - 1 Entrance Regular Ticket + 1 Group/Bus Master Ticket + 30 Pay-per-Ride Tickets
 *
 * Every bundle's cost-center allocation weights sum to EXACT 10000 bps.
 */

import type { PriceRuleInput } from './pricing.ts';
import type { CompactEntitlementTuple } from './qr-token.ts';
import type { BundleAllocationComponent, TaxProfileInput } from './tax-pbjt.ts';

export const DEMO_THEME_PARK_IDS = {
  organizationId: '0194a001-0000-7000-8000-000000000001',
  destinationId: '0194b001-0000-7000-8000-000000000001',
  destinationName: 'H One - Theme Park',
  destinationSlug: 'h-one-theme-park',
  npwpd: 'P.0.0000000.00.00',
  hostname: 'tickets.h-one-themepark.local',
} as const;

export const DEMO_PBJT_HIBURAN: TaxProfileInput = {
  id: 'tp-pbjt-hiburan-10',
  taxType: 'PBJT_HIBURAN',
  rateBps: 1000,
  mode: 'INCLUSIVE',
};

export type DemoZoneCode = 'THRILL' | 'AQUA' | 'FAMILY' | 'KIDS' | 'ADVENTURE';

export interface DemoZoneDef {
  code: DemoZoneCode;
  name: string;
  tagline: string;
}

export interface DemoAttractionDef {
  id: string;
  shortCode: string; // GATE_MAIN | R01..R30
  name: string;
  zoneCode: DemoZoneCode | 'ENTRANCE';
  attractionType: 'MAIN_GATE' | 'RIDE' | 'WATER_ATTRACTION' | 'SHOW';
  costCenterId: string;
  singleRidePriceMinor: number; // 0 for MAIN_GATE (uses entrance ticket)
  antiPassbackMinutes: number;
  dailyCapacityDefault: number;
}

export interface DemoProductDef {
  id: string;
  sku: string;
  name: string;
  shortDescription: string;
  productType: 'ENTRANCE' | 'RIDE' | 'BUNDLE' | 'GROUP' | 'ADDON';
  bundleTier?: 'TERUSAN' | 'ALL_IN';
  zoneCode?: DemoZoneCode | 'ALL' | 'ENTRANCE';
  ticketModeDefault: 'INDIVIDUAL' | 'GROUP_MASTER';
  basePriceMinor: number;
  minQty: number;
  taxProfile: TaxProfileInput;
  costCenterId: string;
  priceRules: PriceRuleInput[];
  bundleComponents?: BundleAllocationComponent[];
  entitlements: CompactEntitlementTuple[];
}

export const DEMO_ZONES: readonly DemoZoneDef[] = [
  { code: 'THRILL', name: 'Thrill Zone', tagline: '6 Wahana Adrenalin & Kecepatan Tinggi' },
  { code: 'AQUA', name: 'Aqua Zone', tagline: '6 Wahana Air & Seluncuran Tropis' },
  { code: 'FAMILY', name: 'Family Zone', tagline: '6 Wahana Klasik & Panorama Keluarga' },
  { code: 'KIDS', name: 'Kids & Dino Zone', tagline: '6 Wahana Anak & Petualangan Dinosaurus' },
  { code: 'ADVENTURE', name: 'Adventure & 4D Zone', tagline: '6 Wahana Imersif, VR & Outbound' },
] as const;

function makeAttractionUuid(num: number): string {
  return `0194e001-0000-7000-8000-${String(num).padStart(12, '0')}`;
}

export const DEMO_MAIN_GATE: DemoAttractionDef = {
  id: makeAttractionUuid(0),
  shortCode: 'GATE_MAIN',
  name: 'Gerbang Utama',
  zoneCode: 'ENTRANCE',
  attractionType: 'MAIN_GATE',
  costCenterId: 'CC-GATE',
  singleRidePriceMinor: 30_000,
  antiPassbackMinutes: 0,
  dailyCapacityDefault: 5000,
};

const RAW_30_RIDES: Array<{
  num: number;
  zone: DemoZoneCode;
  name: string;
  type: 'RIDE' | 'WATER_ATTRACTION' | 'SHOW';
  price: number;
  apb: number;
  cap: number;
}> = [
  // --- Zone 1: Thrill Zone (R01-R06) ---
  { num: 1, zone: 'THRILL', name: 'Sky Coaster', type: 'RIDE', price: 35_000, apb: 0, cap: 1200 },
  { num: 2, zone: 'THRILL', name: 'Mega Drop Tower', type: 'RIDE', price: 30_000, apb: 0, cap: 1000 },
  { num: 3, zone: 'THRILL', name: 'Cyclone Spin 360', type: 'RIDE', price: 25_000, apb: 0, cap: 1100 },
  { num: 4, zone: 'THRILL', name: 'Viper Double Loop', type: 'RIDE', price: 35_000, apb: 0, cap: 1000 },
  { num: 5, zone: 'THRILL', name: 'Canyon Gravity Pendulum', type: 'RIDE', price: 30_000, apb: 0, cap: 1000 },
  { num: 6, zone: 'THRILL', name: 'Turbo Drift Kart', type: 'RIDE', price: 40_000, apb: 5, cap: 900 },

  // --- Zone 2: Aqua Zone (R07-R12) ---
  { num: 7, zone: 'AQUA', name: 'Aqua Splash Lagoon', type: 'WATER_ATTRACTION', price: 30_000, apb: 5, cap: 1500 },
  { num: 8, zone: 'AQUA', name: 'Tsunami Wave Pool', type: 'WATER_ATTRACTION', price: 30_000, apb: 5, cap: 1600 },
  { num: 9, zone: 'AQUA', name: 'Lazy River Tubing', type: 'WATER_ATTRACTION', price: 25_000, apb: 5, cap: 1400 },
  { num: 10, zone: 'AQUA', name: 'Hydro Boomerang Slide', type: 'WATER_ATTRACTION', price: 30_000, apb: 0, cap: 1100 },
  { num: 11, zone: 'AQUA', name: 'Tornado Funnel Raft', type: 'WATER_ATTRACTION', price: 35_000, apb: 0, cap: 1000 },
  { num: 12, zone: 'AQUA', name: 'Splash Island Fortress', type: 'WATER_ATTRACTION', price: 25_000, apb: 5, cap: 1400 },

  // --- Zone 3: Family Zone (R13-R18) ---
  { num: 13, zone: 'FAMILY', name: 'Giant Ferris Wheel', type: 'RIDE', price: 25_000, apb: 0, cap: 1800 },
  { num: 14, zone: 'FAMILY', name: 'Grand Vintage Carousel', type: 'RIDE', price: 20_000, apb: 0, cap: 1600 },
  { num: 15, zone: 'FAMILY', name: 'Panorama Sky Gondola', type: 'RIDE', price: 30_000, apb: 0, cap: 1500 },
  { num: 16, zone: 'FAMILY', name: 'Park Express Train', type: 'RIDE', price: 20_000, apb: 0, cap: 1800 },
  { num: 17, zone: 'FAMILY', name: 'Neon Bumper Cars', type: 'RIDE', price: 20_000, apb: 0, cap: 1400 },
  { num: 18, zone: 'FAMILY', name: 'Crystal Mirror Maze', type: 'SHOW', price: 20_000, apb: 0, cap: 1400 },

  // --- Zone 4: Kids & Dino Zone (R19-R24) ---
  { num: 19, zone: 'KIDS', name: 'Dino Safari Jeep', type: 'RIDE', price: 25_000, apb: 0, cap: 1300 },
  { num: 20, zone: 'KIDS', name: 'Mini Dragon Coaster', type: 'RIDE', price: 20_000, apb: 0, cap: 1400 },
  { num: 21, zone: 'KIDS', name: 'Kiddie Bumper Boat', type: 'WATER_ATTRACTION', price: 20_000, apb: 0, cap: 1200 },
  { num: 22, zone: 'KIDS', name: 'Frog Hopper Tower', type: 'RIDE', price: 15_000, apb: 0, cap: 1500 },
  { num: 23, zone: 'KIDS', name: 'Junior Climbing Wall', type: 'RIDE', price: 20_000, apb: 0, cap: 1000 },
  { num: 24, zone: 'KIDS', name: 'Fantasy Castle Playland', type: 'SHOW', price: 25_000, apb: 5, cap: 1600 },

  // --- Zone 5: Adventure & 4D Zone (R25-R30) ---
  { num: 25, zone: 'ADVENTURE', name: 'Canopy Zipline Flight', type: 'RIDE', price: 35_000, apb: 0, cap: 900 },
  { num: 26, zone: 'ADVENTURE', name: '4D Cinema Dome', type: 'SHOW', price: 30_000, apb: 0, cap: 1400 },
  { num: 27, zone: 'ADVENTURE', name: 'VR Space Odyssey', type: 'SHOW', price: 35_000, apb: 0, cap: 1000 },
  { num: 28, zone: 'ADVENTURE', name: 'Haunted Mansion Ride', type: 'RIDE', price: 25_000, apb: 0, cap: 1300 },
  { num: 29, zone: 'ADVENTURE', name: 'Laser Tag Arena', type: 'RIDE', price: 35_000, apb: 5, cap: 1000 },
  { num: 30, zone: 'ADVENTURE', name: 'High Rope Skybridge', type: 'RIDE', price: 30_000, apb: 0, cap: 1000 },
];

export const DEMO_RIDES: readonly DemoAttractionDef[] = RAW_30_RIDES.map((r) => {
  const code = `R${String(r.num).padStart(2, '0')}`;
  return {
    id: makeAttractionUuid(r.num),
    shortCode: code,
    name: r.name,
    zoneCode: r.zone,
    attractionType: r.type,
    costCenterId: `CC-${code}`,
    singleRidePriceMinor: r.price,
    antiPassbackMinutes: r.apb,
    dailyCapacityDefault: r.cap,
  };
});

export const DEMO_ALL_ATTRACTIONS: readonly DemoAttractionDef[] = [DEMO_MAIN_GATE, ...DEMO_RIDES];

/**
 * Distributes 10,000 basis points deterministically across Main Gate + N rides
 * so every bundle satisfies SUM(weightBps) === 10000 with zero remainder drift.
 */
function buildBundleComponents(
  rides: readonly DemoAttractionDef[],
  gateWeightBps: number,
): BundleAllocationComponent[] {
  const remainingBps = 10_000 - gateWeightBps;
  const basePerRide = Math.floor(remainingBps / rides.length);
  let extra = remainingBps - basePerRide * rides.length;

  const components: BundleAllocationComponent[] = [
    {
      componentId: DEMO_MAIN_GATE.shortCode,
      costCenterId: DEMO_MAIN_GATE.costCenterId,
      weightBps: gateWeightBps,
      taxProfile: DEMO_PBJT_HIBURAN,
    },
  ];

  for (const ride of rides) {
    const weight = basePerRide + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    components.push({
      componentId: ride.shortCode,
      costCenterId: ride.costCenterId,
      weightBps: weight,
      taxProfile: DEMO_PBJT_HIBURAN,
    });
  }

  return components;
}

const TERUSAN_CONFIGS: Array<{
  id: string;
  sku: string;
  zone: DemoZoneCode;
  name: string;
  weekdayPrice: number;
  weekendPrice: number;
}> = [
  {
    id: 'prod-htp-terusan-thrill',
    sku: 'HTP-BND-THRILL',
    zone: 'THRILL',
    name: 'Paket Terusan Thrill Zone (Masuk + 6 Wahana Adrenalin)',
    weekdayPrice: 135_000,
    weekendPrice: 155_000,
  },
  {
    id: 'prod-htp-terusan-aqua',
    sku: 'HTP-BND-AQUA',
    zone: 'AQUA',
    name: 'Paket Terusan Aqua Zone (Masuk + 6 Wahana Air)',
    weekdayPrice: 125_000,
    weekendPrice: 145_000,
  },
  {
    id: 'prod-htp-terusan-family',
    sku: 'HTP-BND-FAMILY',
    zone: 'FAMILY',
    name: 'Paket Terusan Family Zone (Masuk + 6 Wahana Keluarga)',
    weekdayPrice: 105_000,
    weekendPrice: 125_000,
  },
  {
    id: 'prod-htp-terusan-kids',
    sku: 'HTP-BND-KIDS',
    zone: 'KIDS',
    name: 'Paket Terusan Kids & Dino Zone (Masuk + 6 Wahana Anak)',
    weekdayPrice: 95_000,
    weekendPrice: 115_000,
  },
  {
    id: 'prod-htp-terusan-adventure',
    sku: 'HTP-BND-ADVENTURE',
    zone: 'ADVENTURE',
    name: 'Paket Terusan Adventure & 4D Zone (Masuk + 6 Wahana Imersif)',
    weekdayPrice: 140_000,
    weekendPrice: 160_000,
  },
];

export const DEMO_TERUSAN_PRODUCTS: readonly DemoProductDef[] = TERUSAN_CONFIGS.map((cfg) => {
  const zoneRides = DEMO_RIDES.filter((r) => r.zoneCode === cfg.zone);
  return {
    id: cfg.id,
    sku: cfg.sku,
    name: cfg.name,
    shortDescription: `1 QR Multi-Entitlement: Gerbang Utama + ${zoneRides.map((r) => r.name).join(', ')}`,
    productType: 'BUNDLE',
    bundleTier: 'TERUSAN',
    zoneCode: cfg.zone,
    ticketModeDefault: 'INDIVIDUAL',
    basePriceMinor: cfg.weekdayPrice,
    minQty: 1,
    taxProfile: DEMO_PBJT_HIBURAN,
    costCenterId: 'CC-BUNDLE',
    priceRules: [
      {
        id: `rule-${cfg.sku.toLowerCase()}-we`,
        ruleType: 'WEEKEND',
        overridePriceMinor: cfg.weekendPrice,
        priority: 10,
      },
    ],
    bundleComponents: buildBundleComponents(zoneRides, 1600),
    entitlements: [
      [DEMO_MAIN_GATE.shortCode, 1, 0],
      ...zoneRides.map((r): CompactEntitlementTuple => [r.shortCode, 1, r.antiPassbackMinutes]),
    ],
  };
});

export const DEMO_ALL_IN_PRODUCT: DemoProductDef = {
  id: 'prod-htp-allin',
  sku: 'HTP-BND-ALLIN',
  name: 'Paket All-In 30 Wahana (Full Park Access)',
  shortDescription:
    '1 QR Multi-Entitlement akses penuh Gerbang Utama + seluruh 30 wahana di 5 zona tematik!',
  productType: 'BUNDLE',
  bundleTier: 'ALL_IN',
  zoneCode: 'ALL',
  ticketModeDefault: 'INDIVIDUAL',
  basePriceMinor: 245_000,
  minQty: 1,
  taxProfile: DEMO_PBJT_HIBURAN,
  costCenterId: 'CC-BUNDLE',
  priceRules: [
    {
      id: 'rule-htp-allin-we',
      ruleType: 'WEEKEND',
      overridePriceMinor: 285_000,
      priority: 10,
    },
  ],
  bundleComponents: buildBundleComponents(DEMO_RIDES, 1000),
  entitlements: [
    [DEMO_MAIN_GATE.shortCode, 1, 0],
    ...DEMO_RIDES.map((r): CompactEntitlementTuple => [r.shortCode, 1, r.antiPassbackMinutes]),
  ],
};

export const DEMO_ENTRANCE_PRODUCT: DemoProductDef = {
  id: 'prod-htp-entrance',
  sku: 'HTP-GATE-REG',
  name: 'Tiket Masuk Reguler (Gerbang Utama)',
  shortDescription: 'Akses masuk kawasan H One - Theme Park (wahana dapat dibeli satuan di lokasi).',
  productType: 'ENTRANCE',
  zoneCode: 'ENTRANCE',
  ticketModeDefault: 'INDIVIDUAL',
  basePriceMinor: 30_000,
  minQty: 1,
  taxProfile: DEMO_PBJT_HIBURAN,
  costCenterId: 'CC-GATE',
  priceRules: [
    {
      id: 'rule-htp-gate-we',
      ruleType: 'WEEKEND',
      overridePriceMinor: 35_000,
      priority: 10,
    },
  ],
  entitlements: [['GATE_MAIN', 1, 0]],
};

export const DEMO_GROUP_BUS_PRODUCT: DemoProductDef = {
  id: 'prod-htp-group-bus',
  sku: 'HTP-GRP-BUS20',
  name: 'Tiket Rombongan / Bus (Min. 20 Pax)',
  shortDescription: 'Tarif khusus rombongan sekolah/wisata · 1 Master Group QR atau pecahan per-orang.',
  productType: 'GROUP',
  zoneCode: 'ENTRANCE',
  ticketModeDefault: 'GROUP_MASTER',
  basePriceMinor: 24_000,
  minQty: 20,
  taxProfile: DEMO_PBJT_HIBURAN,
  costCenterId: 'CC-GATE',
  priceRules: [
    {
      id: 'rule-htp-grp-we',
      ruleType: 'WEEKEND',
      overridePriceMinor: 28_000,
      priority: 10,
    },
  ],
  entitlements: [['GATE_MAIN', 1, 0]],
};

export const DEMO_SINGLE_RIDE_PRODUCTS: readonly DemoProductDef[] = DEMO_RIDES.map((r) => ({
  id: `prod-htp-ride-${r.shortCode.toLowerCase()}`,
  sku: `HTP-RIDE-${r.shortCode}`,
  name: `Wahana ${r.name}`,
  shortDescription: `Tiket satuan pay-per-ride · ${DEMO_ZONES.find((z) => z.code === r.zoneCode)?.name}`,
  productType: 'RIDE',
  zoneCode: r.zoneCode,
  ticketModeDefault: 'INDIVIDUAL',
  basePriceMinor: r.singleRidePriceMinor,
  minQty: 1,
  taxProfile: DEMO_PBJT_HIBURAN,
  costCenterId: r.costCenterId,
  priceRules: [],
  entitlements: [[r.shortCode, 1, r.antiPassbackMinutes]],
}));

export const DEMO_ALL_PRODUCTS: readonly DemoProductDef[] = [
  DEMO_ALL_IN_PRODUCT,
  ...DEMO_TERUSAN_PRODUCTS,
  DEMO_ENTRANCE_PRODUCT,
  DEMO_GROUP_BUS_PRODUCT,
  ...DEMO_SINGLE_RIDE_PRODUCTS,
];
