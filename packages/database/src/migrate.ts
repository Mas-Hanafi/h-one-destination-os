/**
 * Standard PostgreSQL Bootstrap Runner (Docker / Neon / Supabase / VPS Postgres 16).
 * Applies generated Drizzle SQL migrations, ensures non-superuser `hone_app` role exists,
 * and enforces strict fail-closed PostgreSQL Row-Level Security (RLS) policies.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DRIZZLE_DIR = join(__dirname, '..', 'drizzle');
const RLS_FILE = join(__dirname, 'rls', '0001_enable_rls.sql');

export function loadMigrationSqlFiles(): Array<{ name: string; sql: string }> {
  const files = readdirSync(DRIZZLE_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  return files.map((name) => ({
    name,
    sql: readFileSync(join(DRIZZLE_DIR, name), 'utf8'),
  }));
}

export function loadRlsSql(): string {
  return readFileSync(RLS_FILE, 'utf8');
}

export async function runDatabaseBootstrap(adminDatabaseUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: adminDatabaseUrl });
  const client = await pool.connect();

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS _hone_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const migrations = loadMigrationSqlFiles();
    for (const m of migrations) {
      const exists = await client.query('SELECT 1 FROM _hone_migrations WHERE name = $1', [m.name]);
      if (exists.rowCount && exists.rowCount > 0) continue;

      const statements = m.sql
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);

      await client.query('BEGIN');
      try {
        for (const stmt of statements) {
          await client.query(stmt);
        }
        await client.query('INSERT INTO _hone_migrations (name) VALUES ($1)', [m.name]);
        await client.query('COMMIT');
        console.log(`[db:bootstrap] Applied migration ${m.name}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }

    // Ensure hone_app non-superuser role exists for RLS enforcement (graceful on managed Neon/Supabase)
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hone_app') THEN
          BEGIN
            CREATE ROLE hone_app LOGIN PASSWORD 'hone_app_secret' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
          EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'Skipping CREATE ROLE hone_app on managed PostgreSQL (FORCE RLS still applies to non-superuser owner)';
          END;
        END IF;
        IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hone_app') THEN
          GRANT USAGE ON SCHEMA public TO hone_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO hone_app;
          GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO hone_app;
        END IF;
      END $$;
    `);

    // Apply idempotent RLS policies + narrow SECURITY DEFINER lookup functions
    await client.query(loadRlsSql());
    console.log('[db:bootstrap] Enforced PostgreSQL Row-Level Security (RLS) on all tenant tables.');
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const url =
    process.env.DATABASE_ADMIN_URL ??
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/hone_destination_os';
  runDatabaseBootstrap(url).catch((err) => {
    console.error('[db:bootstrap] Failed:', err);
    process.exit(1);
  });
}
