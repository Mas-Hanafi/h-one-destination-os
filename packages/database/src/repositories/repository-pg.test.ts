import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql } from 'drizzle-orm';
import { loadMigrationSqlFiles, loadRlsSql } from '../migrate.ts';
import {
  acquireCapacityHoldPg,
  appendAuditLogPg,
  confirmHoldOrReacquirePg,
  insertOfflineOrderIdempotentPg,
  releaseExpiredHoldsPg,
  revokeVenueSigningKeyPg,
  upsertVenueSigningKeyPg,
} from './destination-repository.ts';

const ORG_ID = '0194a001-0000-7000-8000-000000000001';
const DEST_ID = '0194b001-0000-7000-8000-000000000001';
const INV_ID = '0197a001-0000-7000-8000-000000000001';
const ORDER_1 = '0197b001-0000-7000-8000-000000000001';
const ORDER_2 = '0197b001-0000-7000-8000-000000000002';

test('PostgreSQL RLS Repository: SELECT FOR UPDATE holds, expiry release, late OVERBOOKED detection, and append-only audit', async () => {
  const pg = new PGlite();
  const db = drizzle(pg);

  try {
    for (const m of loadMigrationSqlFiles()) {
      for (const stmt of m.sql
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean)) {
        await pg.exec(stmt);
      }
    }

    await pg.exec(`
      CREATE ROLE hone_app LOGIN PASSWORD 'hone_app_secret' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      GRANT USAGE ON SCHEMA public TO hone_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hone_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hone_app;
    `);
    await pg.exec(loadRlsSql());

    await pg.exec(`
      INSERT INTO organizations (id, name, slug) VALUES ('${ORG_ID}', 'H One Theme Park Demo Group', 'h-one-theme-park-demo');
      INSERT INTO destinations (id, organization_id, name, slug, npwpd) VALUES ('${DEST_ID}', '${ORG_ID}', 'H One - Theme Park', 'h-one-theme-park', 'P.0.0000000.00.00');
      INSERT INTO capacity_inventories (id, organization_id, destination_id, scope_type, scope_id, visit_date, total_capacity)
      VALUES ('${INV_ID}', '${ORG_ID}', '${DEST_ID}', 'DESTINATION', '${DEST_ID}', '2026-12-05', 2);
      INSERT INTO orders (id, organization_id, destination_id, order_number, channel, visit_date, status, gross_total_minor, net_dpp_total_minor, tax_total_minor, idempotency_key)
      VALUES
        ('${ORDER_1}', '${ORG_ID}', '${DEST_ID}', 'ORD-PG-01', 'ONLINE_STOREFRONT', '2026-12-05', 'PENDING_PAYMENT', 285000, 259091, 25909, 'idem-pg-1'),
        ('${ORDER_2}', '${ORG_ID}', '${DEST_ID}', 'ORD-PG-02', 'ONLINE_STOREFRONT', '2026-12-05', 'PENDING_PAYMENT', 285000, 259091, 25909, 'idem-pg-2');
      SET ROLE hone_app;
    `);

    const t0 = new Date('2026-12-05T08:00:00Z');
    const t20 = new Date('2026-12-05T08:20:00Z');

    // Run inside RLS tenant-scoped transaction
    const hold1 = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
      return acquireCapacityHoldPg(tx, {
        organizationId: ORG_ID,
        orderId: ORDER_1,
        capacityInventoryId: INV_ID,
        quantity: 2,
        ttlSeconds: 15 * 60,
        now: t0,
      });
    });

    // At t0, capacity is 0 remaining -> ORDER_2 fails cleanly
    await assert.rejects(
      () =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
          await acquireCapacityHoldPg(tx, {
            organizationId: ORG_ID,
            orderId: ORDER_2,
            capacityInventoryId: INV_ID,
            quantity: 1,
            ttlSeconds: 15 * 60,
            now: t0,
          });
        }),
      /Insufficient capacity/,
    );

    // At t20, BullMQ expiry worker releases hold1, ORDER_2 takes & confirms all 2 slots
    const releasedCount = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
      return releaseExpiredHoldsPg(tx, t20);
    });
    assert.equal(releasedCount, 1);

    const hold2 = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
      const h = await acquireCapacityHoldPg(tx, {
        organizationId: ORG_ID,
        orderId: ORDER_2,
        capacityInventoryId: INV_ID,
        quantity: 2,
        ttlSeconds: 15 * 60,
        now: t20,
      });
      const c = await confirmHoldOrReacquirePg(tx, h.holdId, t20);
      assert.equal(c.confirmed, true);
      return h;
    });
    assert.ok(hold2.holdId);

    // Late DOKU webhook for ORDER_1 arrives -> detects OVERBOOKED cleanly!
    const lateResult = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
      const res = await confirmHoldOrReacquirePg(tx, hold1.holdId, t20);
      await appendAuditLogPg(tx, {
        organizationId: ORG_ID,
        destinationId: DEST_ID,
        action: 'OVERBOOKED_DETECTED',
        entityType: 'order',
        entityId: ORDER_1,
        reasonCode: 'LATE_DOKU_WEBHOOK',
      });
      return res;
    });
    assert.equal(lateResult.confirmed, false);
    if (!lateResult.confirmed) assert.equal(lateResult.reason, 'OVERBOOKED');

    // Venue signing key persistence + revocation + idempotent offline POS order sync under RLS
    await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${ORG_ID}, true)`);
      await upsertVenueSigningKeyPg(tx, {
        organizationId: ORG_ID,
        destinationId: DEST_ID,
        keyId: 'kpos9999',
        publicKeyEd25519: '-----BEGIN PUBLIC KEY-----\nDEMO\n-----END PUBLIC KEY-----',
      });
      const revoked = await revokeVenueSigningKeyPg(tx, ORG_ID, 'kpos9999');
      assert.equal(revoked, true);

      const firstSync = await insertOfflineOrderIdempotentPg(tx, {
        organizationId: ORG_ID,
        destinationId: DEST_ID,
        orderNumber: 'HTP-OFF-001',
        visitDate: '2026-12-05',
        grossTotalMinor: 285_000,
        netDppTotalMinor: 259_091,
        taxTotalMinor: 25_909,
        idempotencyKey: 'pos-loket-1:offline-001',
      });
      assert.equal(firstSync.inserted, true);

      // Replay of same offline outbox item MUST be idempotent no-op
      const replaySync = await insertOfflineOrderIdempotentPg(tx, {
        organizationId: ORG_ID,
        destinationId: DEST_ID,
        orderNumber: 'HTP-OFF-001',
        visitDate: '2026-12-05',
        grossTotalMinor: 285_000,
        netDppTotalMinor: 259_091,
        taxTotalMinor: 25_909,
        idempotencyKey: 'pos-loket-1:offline-001',
      });
      assert.equal(replaySync.inserted, false);
    });
  } finally {
    await pg.close();
  }
});
