import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import {
  createDatabasePool,
  createDrizzleClient,
  withTenantContext,
  type HoneDatabase,
  type HoneDatabasePool,
} from '@hone/database';

/**
 * Standard PostgreSQL 16 + Drizzle RLS Database Service.
 * Works identically on Docker Compose, Neon Postgres, Supabase Postgres, or VPS Postgres.
 */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: HoneDatabasePool | null;
  private readonly db: HoneDatabase | null;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (connectionString) {
      this.pool = createDatabasePool(connectionString);
      this.db = createDrizzleClient(this.pool);
    } else {
      this.pool = null;
      this.db = null;
    }
  }

  isConfigured(): boolean {
    return this.pool !== null && this.db !== null;
  }

  async checkHealth(): Promise<{ mode: 'postgres' | 'in-memory-fallback'; healthy: boolean }> {
    if (!this.pool) {
      return { mode: 'in-memory-fallback', healthy: true };
    }
    try {
      await this.pool.query('SELECT 1');
      return { mode: 'postgres', healthy: true };
    } catch {
      return { mode: 'postgres', healthy: false };
    }
  }

  async resolveDokuInvoiceRoute(
    invoiceNumber: string,
  ): Promise<{ organizationId: string; orderId: string } | null> {
    if (!this.pool) return null;
    try {
      const res = await this.pool.query(
        'SELECT organization_id, order_id FROM payment_invoice_routing WHERE provider = $1 AND provider_invoice_id = $2 LIMIT 1',
        ['DOKU', invoiceNumber],
      );
      const row = res.rows[0] as { organization_id?: string; order_id?: string } | undefined;
      if (!row?.organization_id || !row?.order_id) return null;
      return { organizationId: row.organization_id, orderId: row.order_id };
    } catch {
      return null;
    }
  }

  async withTenant<T>(
    organizationId: string,
    fn: (tx: Parameters<Parameters<HoneDatabase['transaction']>[0]>[0]) => Promise<T>,
  ): Promise<T> {
    if (!this.db) {
      throw new Error('DATABASE_URL is not configured; PostgreSQL persistence unavailable');
    }
    return withTenantContext(this.db, organizationId, fn);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
    }
  }
}
