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
