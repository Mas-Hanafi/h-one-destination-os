-- Enable strict fail-closed Row-Level Security (RLS) across ALL tenant tables.
-- Runtime role `hone_app` MUST execute queries inside a transaction that calls:
--   SELECT set_config('app.current_tenant_id', '<org-uuid>', true);

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'destinations',
    'tenant_domains',
    'venues',
    'zones',
    'attractions',
    'outlets',
    'users',
    'role_assignments',
    'devices',
    'venue_signing_keys',
    'tax_profiles',
    'cost_centers',
    'products',
    'product_bundle_items',
    'price_rules',
    'capacity_inventories',
    'shifts',
    'orders',
    'order_items',
    'capacity_holds',
    'payment_transactions',
    'tickets',
    'ticket_entitlements',
    'admission_events',
    'rain_check_vouchers',
    'ledger_entries',
    'audit_logs'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I
         USING (organization_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)
         WITH CHECK (organization_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl, tbl
    );
  END LOOP;
END
$$;

-- Narrow SECURITY DEFINER lookup functions for pre-tenant-context routing only (zero PII).
CREATE OR REPLACE FUNCTION resolve_tenant_domain(p_hostname text)
RETURNS TABLE(organization_id uuid, destination_id uuid, path_slug varchar)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT td.organization_id, td.destination_id, td.path_slug
  FROM tenant_domains td
  WHERE lower(td.hostname) = lower(p_hostname)
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION resolve_payment_invoice_route(p_provider text, p_invoice_id text)
RETURNS TABLE(organization_id uuid, order_id uuid)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT r.organization_id, r.order_id
  FROM payment_invoice_routing r
  WHERE r.provider = p_provider
    AND r.provider_invoice_id = p_invoice_id
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION resolve_tenant_domain(text) TO hone_app;
GRANT EXECUTE ON FUNCTION resolve_payment_invoice_route(text, text) TO hone_app;
