-- Creates non-superuser application role subject to PostgreSQL Row-Level Security (RLS).
-- Migrations run as `postgres`; runtime API and BullMQ workers connect as `hone_app`.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'hone_app') THEN
    CREATE ROLE hone_app LOGIN PASSWORD 'hone_app_secret' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
  END IF;
END
$$;

GRANT CONNECT ON DATABASE hone_destination_os TO hone_app;
GRANT USAGE ON SCHEMA public TO hone_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO hone_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO hone_app;
