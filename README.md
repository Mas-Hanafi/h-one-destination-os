# H One — Destination OS

**The Open Operating System for Attractions.**

H One Destination OS is a 100% open-source, multi-tenant, offline-first operational platform for theme parks, waterparks, adventure parks, zoos, museums, and recreation destinations — licensed under **GNU AGPL-3.0**.

> **Included Demo Dataset:** **H One - Theme Park** — 1 Main Gate + **30 dummy rides** across 5 thematic zones, **5 Paket Terusan** zone bundles, **1 Paket All-In** (31 entitlements), plus regular entrance & group bus master passes. All 4 web apps include a live **EN (US) / ID** language switcher (English US default) and cross-app navigation bar.

## Live Demo Suite

| App | Live URL | Highlights & Demo Inputs |
|---|---|---|
| **Public Storefront** | https://hone-destination-os.vercel.app | 30 rides, 5 zone bundles, All-In pass, Weekday/Weekend PBJT quote, promo `LIBURAN10`, instant QR Pass |
| **Admin Console** | https://hone-destination-admin.vercel.app | PBJT tax engine, 30-ride catalog, capacity quotas, device pairing & SPTPD CSV export (`owner@h-one-themepark.local` / `DemoOwner#2026`) |
| **POS Terminal PWA** | https://hone-destination-pos.vercel.app | Offline-first WebCrypto Ed25519 ticket minting, Blind Shift Closing, 58mm thermal receipt (Cashier PIN `123456`, Supervisor PIN `778899`) |
| **Gate Scanner PWA** | https://hone-destination-gate.vercel.app | Offline Ed25519 QR signature verification, multi-entitlement & anti-passback check, high-contrast outdoor HUD |

---

## Key Capabilities

- **100% Open Source Core (GNU AGPL-3.0):** Clean-room codebase, 29-table PostgreSQL schema, fail-closed Row-Level Security (`FORCE ROW LEVEL SECURITY`), OpenAPI Swagger docs, and Docker Compose self-hosting.
- **Tactile Neumorphism (Soft UI) Design System:** Unified `@hone/ui` Soft UI tokens across Admin Console, Public Storefront, POS Terminal, and Gate Scanner — paired with WCAG AAA high-contrast outdoor sunlight overlays on Gate Scanner validation results.
- **Multi-Entitlement & Group Ticketing:** Single QR tokens (`H1T1`) supporting 1–31+ entitlements (*Paket Terusan* & *Paket All-In 30 Wahana*), pay-per-ride tickets, dynamic Weekday/Weekend/Holiday calendars, promos, and `GROUP_MASTER` passes.
- **Cross-Runtime Offline-First POS → Offline Gate (Ed25519):** Browser POS terminals store non-extractable WebCrypto Ed25519 private keys in IndexedDB, mint scannable QR codes + 58mm thermal receipts while offline, and offline Gate Scanners verify them cryptographically against synced `venue_signing_keys`.
- **Regional Tax Compliance (Indonesia PBJT — UU HKPD No. 1/2022):** Deterministic integer Rupiah PBJT engine (inclusive/exclusive), Largest-Remainder bundle allocation (`10,000 bps` across cost centers with zero rounding drift), NPWPD thermal receipts, and formula-injection-safe **SPTPD CSV** export.
- **Anti-Fraud & Operational Reliability:** Adaptive capacity holds (`SELECT ... FOR UPDATE`), late-webhook `OVERBOOKED_REVIEW` escalation, Blind Shift Closing (hides expected cash from cashiers), single-use 60s Supervisor PIN overrides for Void/Refund/Reprint (`REPRINT #n`)/Rain-Check, anti-passback cooldowns, and append-only audit logs.
- **Modular Integrations:** Live **DOKU** Checkout + Dynamic QRIS + Status Inquiry + HMAC-SHA256 webhook verification, **Email SMTP** (`nodemailer`), pluggable **WhatsApp** adapters (`waba`, `fonnte`, `wablas`, `noop`), and **BullMQ** hold-expiry / ticket-delivery workers.

---

## Monorepo Architecture (`Turborepo + pnpm`)

```text
h-one-destination-os/
├── apps/
│   ├── api/                 # NestJS Modular Monolith API + Swagger + BullMQ Workers
│   ├── web-admin/           # Next.js Back-Office (PBJT, 30 Rides, Quotas, Auth & Pairing)
│   ├── web-storefront/      # Next.js Multi-Domain Storefront + /order/[token] QR Pass
│   ├── pos-terminal/        # Vite React Offline-First PWA (WebCrypto Ed25519 + 58mm Print)
│   └── gate-scanner/        # Vite React Offline-First PWA (Live Camera + Ed25519 Verify)
├── packages/
│   ├── domain/              # PBJT engine, Dynamic Pricing, SPTPD CSV, 30-ride Demo Catalog, WebCrypto Ed25519
│   ├── database/            # 29-table Drizzle schema, SQL migrations, RLS policies, FOR UPDATE repositories, Seed
│   ├── integrations/        # DOKU Payment Adapter, Email SMTP & WhatsApp Adapters
│   ├── ui/                  # Tactile Neumorphism (Soft UI) CSS + design tokens
│   └── config/              # Shared TypeScript & runtime configs
├── infrastructure/
│   └── docker/              # Docker Compose (PostgreSQL 16 + hone_app RLS role, Redis 7, MinIO, Mailpit)
└── docs/                    # 01-product-charter.md through 08-development-backlog.md
```

---

## Documentation (`docs/`)

| Document | Description |
|---|---|
| [01 — Product Charter](docs/01-product-charter.md) | Vision, positioning, AGPL-3.0 & monetization model, UU PDP compliance |
| [02 — Competitive Intelligence](docs/02-competitive-intelligence.md) | Global & Indonesian competitor matrix, OSS licensing audit, differentiation |
| [03 — Product Blueprint](docs/03-product-blueprint.md) | 10 core domains, dependency map, multi-entitlement model, Phase 0–9 roadmap |
| [04 — PRD (MVP)](docs/04-prd-mvp.md) | 4 core workflows, PBJT & DOKU specs, offline Ed25519 flow, anti-fraud, AC-01–AC-09 |
| [05 — Database Architecture](docs/05-database-architecture.md) | PostgreSQL ERD, 29-table data dictionary, fail-closed RLS & transactional rules |
| [06 — System Architecture](docs/06-system-architecture.md) | Modular monolith, 3-track auth, multi-domain routing, DOKU & offline PWA architecture |
| [07 — UI/UX Specification](docs/07-ui-ux-specification.md) | Tactile Neumorphism (Soft UI) system, WCAG AAA scanner overrides, thermal receipts |
| [08 — Development Backlog](docs/08-development-backlog.md) | Milestones, granular engineering tasks & Definition of Done |

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 22`
- **pnpm** `>= 10`
- **PostgreSQL 16** (via Docker Compose, Neon, Supabase, or local Postgres)

### 1. Install Dependencies & Verify
```bash
cp .env.example .env
pnpm install
pnpm typecheck
pnpm test
```

### 2. Optional: Start Local Docker Infra & Seed Demo Park
```bash
pnpm infra:up
pnpm --filter @hone/database db:bootstrap
pnpm --filter @hone/database db:seed
```

### 3. Run All Apps
```bash
pnpm dev
```
- **API & Swagger:** `http://localhost:4000/api/docs`
- **Admin Console:** `http://localhost:3000` *(demo login: `owner@h-one-themepark.local` / `DemoOwner#2026`)*
- **Public Storefront:** `http://localhost:3011` *(promo demo: `LIBURAN10`)*
- **POS Terminal PWA:** `http://localhost:5173` *(cashier PIN: `123456`, supervisor PIN: `778899`)*
- **Gate Scanner PWA:** `http://localhost:5174`

---

## License

Copyright (C) 2026 H One Destination OS Contributors.

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU Affero General Public License v3.0 (AGPL-3.0)** as published by the Free Software Foundation. See [LICENSE](LICENSE) for the full official license text.
