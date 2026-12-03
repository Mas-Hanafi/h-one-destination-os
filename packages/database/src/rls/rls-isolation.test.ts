import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { loadMigrationSqlFiles, loadRlsSql } from '../migrate.ts';

const ORG_DEMO = '0194a001-0000-7000-8000-000000000001';
const DEST_DEMO = '0194b001-0000-7000-8000-000000000001';
const ORDER_DEMO = '0196a001-0000-7000-8000-000000000001';

const ORG_OTHER = '0194a001-0000-7000-8000-000000000002';
const DEST_OTHER = '0194b001-0000-7000-8000-000000000002';
const ORDER_OTHER = '0196a001-0000-7000-8000-000000000002';

test('AC-08: Real PostgreSQL RLS enforces fail-closed cross-tenant read/write isolation and safe pre-tenant lookups', async () => {
  const pg = new PGlite();

  try {
    // 1. Apply actual generated Drizzle SQL migrations (all 29 tables)
    for (const migration of loadMigrationSqlFiles()) {
      const statements = migration.sql
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const stmt of statements) {
        await pg.exec(stmt);
      }
    }

    // 2. Create non-superuser `hone_app` role (NOBYPASSRLS) and apply actual 0001_enable_rls.sql
    await pg.exec(`
      CREATE ROLE hone_app LOGIN PASSWORD 'hone_app_secret' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
      GRANT USAGE ON SCHEMA public TO hone_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hone_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hone_app;
    `);
    await pg.exec(loadRlsSql());

    // 3. Seed Tenant A (H One - Theme Park) & Tenant B (Competitor Park) as superuser
    await pg.exec(`
      INSERT INTO organizations (id, name, slug) VALUES
        ('${ORG_DEMO}', 'H One Theme Park Demo Group', 'h-one-theme-park-demo'),
        ('${ORG_OTHER}', 'Competitor Park Group', 'competitor-park-group');

      INSERT INTO destinations (id, organization_id, name, slug, npwpd) VALUES
        ('${DEST_DEMO}', '${ORG_DEMO}', 'H One - Theme Park', 'h-one-theme-park', 'P.0.0000000.00.00'),
        ('${DEST_OTHER}', '${ORG_OTHER}', 'Competitor Park', 'competitor-park', 'P.1.9999999.01.01');

      INSERT INTO tenant_domains (id, organization_id, destination_id, hostname, path_slug, is_primary) VALUES
        ('0194b002-0000-7000-8000-000000000001', '${ORG_DEMO}', '${DEST_DEMO}', 'tickets.h-one-themepark.local', 'h-one-theme-park', true);

      INSERT INTO orders (
        id, organization_id, destination_id, order_number, channel, visit_date, status,
        gross_total_minor, net_dpp_total_minor, tax_total_minor, idempotency_key
      ) VALUES
        ('${ORDER_DEMO}', '${ORG_DEMO}', '${DEST_DEMO}', 'ORD-HTP-001', 'ONLINE_STOREFRONT', '2026-12-05', 'PAID', 75000, 68182, 6818, 'idem-htp-1'),
        ('${ORDER_OTHER}', '${ORG_OTHER}', '${DEST_OTHER}', 'ORD-OTHER-001', 'ONLINE_STOREFRONT', '2026-12-05', 'PAID', 99000, 90000, 9000, 'idem-other-1');

      INSERT INTO payment_invoice_routing (provider, provider_invoice_id, organization_id, order_id) VALUES
        ('DOKU', 'INV-HTP-001', '${ORG_DEMO}', '${ORDER_DEMO}');
    `);

    // 4. Switch to runtime non-superuser role `hone_app`
    await pg.exec(`SET ROLE hone_app;`);

    // 4a. FAIL-CLOSED: Without app.current_tenant_id set, 0 rows visible!
    const failClosed = await pg.query<{ id: string }>('SELECT id FROM orders');
    assert.equal(failClosed.rows.length, 0);

    // 4b. Pre-tenant SECURITY DEFINER lookup functions work safely without app.current_tenant_id
    const domainLookup = await pg.query<{ organization_id: string; destination_id: string }>(
      `SELECT organization_id, destination_id FROM resolve_tenant_domain('tickets.h-one-themepark.local')`,
    );
    assert.equal(domainLookup.rows.length, 1);
    assert.equal(domainLookup.rows[0]!.organization_id, ORG_DEMO);
    assert.equal(domainLookup.rows[0]!.destination_id, DEST_DEMO);

    const routeLookup = await pg.query<{ organization_id: string; order_id: string }>(
      `SELECT organization_id, order_id FROM resolve_payment_invoice_route('DOKU', 'INV-HTP-001')`,
    );
    assert.equal(routeLookup.rows.length, 1);
    assert.equal(routeLookup.rows[0]!.organization_id, ORG_DEMO);
    assert.equal(routeLookup.rows[0]!.order_id, ORDER_DEMO);

    // 4c. Tenant A (H One - Theme Park) sees ONLY its own order (never Competitor Park)
    await pg.exec('BEGIN;');
    await pg.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [ORG_DEMO]);
    const demoOrders = await pg.query<{ id: string; order_number: string }>(
      'SELECT id, order_number FROM orders',
    );
    assert.equal(demoOrders.rows.length, 1);
    assert.equal(demoOrders.rows[0]!.order_number, 'ORD-HTP-001');

    // 4d. Cross-tenant INSERT from H One - Theme Park session targeting Competitor Park MUST FAIL!
    await assert.rejects(
      () =>
        pg.exec(`
          INSERT INTO orders (
            id, organization_id, destination_id, order_number, channel, visit_date, status,
            gross_total_minor, net_dpp_total_minor, tax_total_minor, idempotency_key
          ) VALUES (
            '0196a001-0000-7000-8000-000000000099', '${ORG_OTHER}', '${DEST_OTHER}',
            'ORD-HIJACK-999', 'ONLINE_STOREFRONT', '2026-12-05', 'PAID', 1000, 909, 91, 'idem-hijack'
          );
        `),
      /row-level security policy/i,
    );
    await pg.exec('ROLLBACK;');

    // 4e. After ROLLBACK, transaction-local tenant context clears automatically -> fail-closed again!
    const afterRollback = await pg.query<{ id: string }>('SELECT id FROM orders');
    assert.equal(afterRollback.rows.length, 0);
  } finally {
    await pg.close();
  }
});
