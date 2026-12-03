/**
 * PostgreSQL Row-Level Security (RLS) Tenant Context Helper.
 * Every tenant-scoped database query MUST execute inside a transaction where
 * `app.current_tenant_id` is set locally via `set_config(..., true)`.
 */
export interface SqlExecutor {
  execute(query: string, params?: unknown[]): Promise<unknown>;
}

export async function setLocalTenantContext(
  tx: SqlExecutor,
  organizationId: string,
): Promise<void> {
  if (!organizationId || !/^[0-9a-f-]{36}$/i.test(organizationId)) {
    throw new Error('Invalid organizationId for PostgreSQL RLS tenant context');
  }
  await tx.execute(`SELECT set_config('app.current_tenant_id', $1, true)`, [organizationId]);
}
