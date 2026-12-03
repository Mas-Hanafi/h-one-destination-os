# Contributing to H One Destination OS

Thank you for your interest in contributing to **H One Destination OS**!

## Core Principles

1. **Clean-Room Open Source (AGPL-3.0):** All contributions are licensed under GNU AGPL-3.0. Never copy code from closed-source products or projects carrying restrictive SaaS additional terms (e.g., `pretix`, `Hi.Events`).
2. **Reliability First:** This software controls real financial transactions and physical venue access. Every financial, capacity, or admission change MUST include automated unit/integration tests and idempotency guarantees.
3. **Tenant Isolation Is Non-Negotiable:** Every new database table containing tenant data MUST include `organization_id`, PostgreSQL Row-Level Security (RLS) policies, and a cross-tenant isolation test.
4. **English Codebase:** Keep all code identifiers, database columns, API routes, comments, and commit messages in English. User-facing UI strings must go through i18n keys (`id-ID` and `en-US`).

## Development Workflow

1. Read `docs/01-product-charter.md` through `docs/08-development-backlog.md` before proposing major changes.
2. Branch from `main` using `feat/<scope>`, `fix/<scope>`, or `docs/<scope>`.
3. Follow Conventional Commits (`feat(ticketing): ...`, `fix(admission): ...`).
4. Ensure `pnpm typecheck`, `pnpm lint`, and `pnpm test` pass before opening a Pull Request.
5. Update SBOM / dependency license checks whenever adding a new npm package.
