/**
 * Idempotent Open-Source Demo Seed Dataset — H One - Theme Park
 * Seeds: 1 Main Gate + 30 Dummy Rides (5 Thematic Zones), 5 Paket Terusan,
 * 1 Paket All-In (30 Rides), Entrance & Group Bus tickets, PBJT Tax Profiles,
 * Cost Centers, and Weekend Price Rules.
 *
 * Run with: pnpm --filter @hone/database db:seed
 */

import {
  DEMO_ALL_ATTRACTIONS,
  DEMO_ALL_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  DEMO_ZONES,
} from '@hone/domain';
import {
  attractions,
  costCenters,
  destinations,
  organizations,
  outlets,
  priceRules,
  productBundleItems,
  products,
  taxProfiles,
  tenantDomains,
  venues,
  zones,
} from '../schema/index.ts';
import { createDatabasePool, createDrizzleClient, withTenantContext } from '../client.ts';

function deterministicUuid(prefixHex8: string, seq: number): string {
  return `${prefixHex8}-0000-7000-8000-${String(seq).padStart(12, '0')}`;
}

export const DEMO_SEED_IDS = {
  org: DEMO_THEME_PARK_IDS.organizationId,
  dest: DEMO_THEME_PARK_IDS.destinationId,
  domain: '0194b002-0000-7000-8000-000000000001',
  venue: '0194c001-0000-7000-8000-000000000001',
  outletLoket1: '0194f001-0000-7000-8000-000000000001',
  taxHiburan: '0195a001-0000-7000-8000-000000000001',
  taxFnb: '0195a001-0000-7000-8000-000000000002',
} as const;

export async function seedDemoThemePark(databaseUrl: string): Promise<void> {
  const pool = createDatabasePool(databaseUrl);
  const db = createDrizzleClient(pool);

  try {
    await db
      .insert(organizations)
      .values({
        id: DEMO_SEED_IDS.org,
        name: 'H One Theme Park Demo Group',
        slug: 'h-one-theme-park-demo',
        status: 'ACTIVE',
        licenseTier: 'COMMUNITY',
        defaultCurrency: 'IDR',
      })
      .onConflictDoNothing();

    await withTenantContext(db, DEMO_SEED_IDS.org, async (tx) => {
      await tx
        .insert(destinations)
        .values({
          id: DEMO_SEED_IDS.dest,
          organizationId: DEMO_SEED_IDS.org,
          name: DEMO_THEME_PARK_IDS.destinationName,
          slug: DEMO_THEME_PARK_IDS.destinationSlug,
          timezone: 'Asia/Jakarta',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          onlineAdminFeeMode: 'MERCHANT_ABSORBED',
          onlineAdminFeeMinor: 0,
        })
        .onConflictDoNothing();

      await tx
        .insert(tenantDomains)
        .values({
          id: DEMO_SEED_IDS.domain,
          organizationId: DEMO_SEED_IDS.org,
          destinationId: DEMO_SEED_IDS.dest,
          hostname: DEMO_THEME_PARK_IDS.hostname,
          pathSlug: DEMO_THEME_PARK_IDS.destinationSlug,
          isPrimary: true,
        })
        .onConflictDoNothing();

      await tx
        .insert(venues)
        .values({
          id: DEMO_SEED_IDS.venue,
          organizationId: DEMO_SEED_IDS.org,
          destinationId: DEMO_SEED_IDS.dest,
          name: 'Kawasan Utama H One - Theme Park',
          code: 'MAIN-VENUE',
        })
        .onConflictDoNothing();

      // 5 Thematic Zones
      const zoneIdByCode = new Map<string, string>();
      const zoneRows = DEMO_ZONES.map((z, idx) => {
        const id = deterministicUuid('0194d001', idx + 1);
        zoneIdByCode.set(z.code, id);
        return {
          id,
          organizationId: DEMO_SEED_IDS.org,
          venueId: DEMO_SEED_IDS.venue,
          name: z.name,
          code: `ZONE-${z.code}`,
        };
      });
      await tx.insert(zones).values(zoneRows).onConflictDoNothing();

      // 1 Main Gate + 30 Dummy Rides
      const attractionIdByCode = new Map<string, string>();
      await tx
        .insert(attractions)
        .values(
          DEMO_ALL_ATTRACTIONS.map((a) => {
            attractionIdByCode.set(a.shortCode, a.id);
            return {
              id: a.id,
              organizationId: DEMO_SEED_IDS.org,
              destinationId: DEMO_SEED_IDS.dest,
              zoneId: a.zoneCode === 'ENTRANCE' ? null : (zoneIdByCode.get(a.zoneCode) ?? null),
              shortCode: a.shortCode,
              name: a.name,
              attractionType: a.attractionType,
              antiPassbackMinutes: a.antiPassbackMinutes,
              dailyCapacityDefault: a.dailyCapacityDefault,
            };
          }),
        )
        .onConflictDoNothing();

      await tx
        .insert(outlets)
        .values({
          id: DEMO_SEED_IDS.outletLoket1,
          organizationId: DEMO_SEED_IDS.org,
          destinationId: DEMO_SEED_IDS.dest,
          venueId: DEMO_SEED_IDS.venue,
          code: 'LOKET-01',
          name: 'Loket Tiket Utama 1',
          outletType: 'BOX_OFFICE',
        })
        .onConflictDoNothing();

      await tx
        .insert(taxProfiles)
        .values([
          {
            id: DEMO_SEED_IDS.taxHiburan,
            organizationId: DEMO_SEED_IDS.org,
            name: 'PBJT Jasa Kesenian & Hiburan 10% (Inclusive)',
            taxType: 'PBJT_HIBURAN',
            rateBps: 1000,
            mode: 'INCLUSIVE',
          },
          {
            id: DEMO_SEED_IDS.taxFnb,
            organizationId: DEMO_SEED_IDS.org,
            name: 'PBJT Makanan & Minuman 10% (Inclusive)',
            taxType: 'PBJT_FNB',
            rateBps: 1000,
            mode: 'INCLUSIVE',
          },
        ])
        .onConflictDoNothing();

      // Cost Centers: CC-BUNDLE + CC-GATE + CC-R01..CC-R30
      const costCenterIdByCode = new Map<string, string>();
      const ccBundleId = deterministicUuid('0195b001', 999);
      costCenterIdByCode.set('CC-BUNDLE', ccBundleId);

      const costCenterRows = [
        {
          id: ccBundleId,
          organizationId: DEMO_SEED_IDS.org,
          destinationId: DEMO_SEED_IDS.dest,
          code: 'CC-BUNDLE',
          name: 'Clearing Paket Terusan & All-In',
        },
        ...DEMO_ALL_ATTRACTIONS.map((a, idx) => {
          const id = deterministicUuid('0195b001', idx + 1);
          costCenterIdByCode.set(a.costCenterId, id);
          return {
            id,
            organizationId: DEMO_SEED_IDS.org,
            destinationId: DEMO_SEED_IDS.dest,
            code: a.costCenterId,
            name: a.name,
          };
        }),
      ];
      await tx.insert(costCenters).values(costCenterRows).onConflictDoNothing();

      // 38 Products: 1 All-In + 5 Paket Terusan + 1 Entrance + 1 Group + 30 Single Rides
      const productIdBySku = new Map<string, string>();
      await tx
        .insert(products)
        .values(
          DEMO_ALL_PRODUCTS.map((p, idx) => {
            const id = deterministicUuid('0195c001', idx + 1);
            productIdBySku.set(p.sku, id);
            return {
              id,
              organizationId: DEMO_SEED_IDS.org,
              destinationId: DEMO_SEED_IDS.dest,
              sku: p.sku,
              name: p.name,
              productType: p.productType,
              ticketModeDefault: p.ticketModeDefault,
              basePriceMinor: p.basePriceMinor,
              minQty: p.minQty,
              taxProfileId: DEMO_SEED_IDS.taxHiburan,
              costCenterId: costCenterIdByCode.get(p.costCenterId) ?? ccBundleId,
            };
          }),
        )
        .onConflictDoNothing();

      // Bundle allocation items (for 5 Paket Terusan + 1 Paket All-In)
      const bundleRows: Array<typeof productBundleItems.$inferInsert> = [];
      let bundleSeq = 1;
      for (const p of DEMO_ALL_PRODUCTS) {
        if (!p.bundleComponents) continue;
        const bundleProductId = productIdBySku.get(p.sku)!;
        for (const comp of p.bundleComponents) {
          bundleRows.push({
            id: deterministicUuid('0195d001', bundleSeq++),
            organizationId: DEMO_SEED_IDS.org,
            bundleProductId,
            attractionId: attractionIdByCode.get(comp.componentId) ?? null,
            allocationWeightBps: comp.weightBps,
            taxProfileId: DEMO_SEED_IDS.taxHiburan,
            costCenterId: costCenterIdByCode.get(comp.costCenterId) ?? ccBundleId,
            maxUses: 1,
          });
        }
      }
      if (bundleRows.length > 0) {
        await tx.insert(productBundleItems).values(bundleRows).onConflictDoNothing();
      }

      // Dynamic Weekend Price Rules
      const ruleRows: Array<typeof priceRules.$inferInsert> = [];
      let ruleSeq = 1;
      for (const p of DEMO_ALL_PRODUCTS) {
        const productId = productIdBySku.get(p.sku)!;
        for (const r of p.priceRules) {
          ruleRows.push({
            id: deterministicUuid('0195e001', ruleSeq++),
            organizationId: DEMO_SEED_IDS.org,
            productId,
            ruleType: r.ruleType,
            overridePriceMinor: r.overridePriceMinor,
            priority: r.priority,
          });
        }
      }
      if (ruleRows.length > 0) {
        await tx.insert(priceRules).values(ruleRows).onConflictDoNothing();
      }
    });
  } finally {
    await pool.end();
  }
}
