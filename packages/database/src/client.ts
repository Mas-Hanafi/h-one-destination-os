import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.ts';

export type HoneDatabase = NodePgDatabase<typeof schema>;
export type HoneDatabasePool = Pool;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createDatabasePool(connectionString: string): Pool {
  return new Pool({ connectionString });
}

export function createDrizzleClient(pool: Pool): HoneDatabase {
  return drizzle(pool, { schema });
}

/**
 * Executes a callback inside a PostgreSQL transaction bound to a single tenant.
 * Uses `set_config(..., true)` so the tenant scope automatically clears on COMMIT/ROLLBACK.
 */
export async function withTenantContext<T>(
  db: HoneDatabase,
  organizationId: string,
  fn: (tx: Parameters<Parameters<HoneDatabase['transaction']>[0]>[0]) => Promise<T>,
): Promise<T> {
  if (!UUID_REGEX.test(organizationId)) {
    throw new Error(`Invalid organizationId UUID for RLS context: ${organizationId}`);
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.current_tenant_id', ${organizationId}, true)`);
    return fn(tx);
  });
}
