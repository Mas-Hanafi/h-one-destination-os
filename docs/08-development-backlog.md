# 08 — Development Backlog & Execution Plan

**Dokumen:** Epics, Milestones, Task Breakdown & Definition of Done  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Ringkasan Milestones

| Milestone | Fase | Tujuan Utama | Estimasi Sprint |
|---|---|---|---|
| **M1 — Platform & Multi-Tenant Foundation** | Phase 3 | Monorepo siap jalan, PostgreSQL+RLS, 3-track Auth, Scoped RBAC, Device Pairing + Ed25519 Keys, Docker Compose, CI | Sprint 1–2 |
| **M2 — Catalog, Pricing, PBJT & Capacity Core** | Phase 4A | Katalog tiket & bundle allocation, Kalender harga, Engine PBJT deterministik, Capacity Hold + locking anti-overselling | Sprint 3–4 |
| **M3 — DOKU Payments, Storefront & Ticket Delivery** | Phase 4B | DOKU Checkout + webhook HMAC idempoten + `OVERBOOKED_REVIEW`, Multi-domain Storefront Guest Checkout, WA/Email Adapter | Sprint 5–6 |
| **M4 — Offline POS Loket & Offline Gate Scanner (Ed25519)** | Phase 4C | `pos-terminal` PWA (offline Ed25519 + DOKU Dynamic QRIS + Thermal Print), `gate-scanner` PWA (multi-entitlement + group + anti-passback) | Sprint 7–8 |
| **M5 — Anti-Fraud, Blind Shift Closing & Finance SPTPD** | Phase 4D | Blind Shift Closing, Supervisor PIN Void/Refund/Reprint/Rain-Check, Rekonsiliasi DOKU, Cost-Center Ledger & CSV SPTPD | Sprint 9 |
| **M6 — Hardening, Security Audit & H One - Theme Park Pilot UAT** | Phase 8 | Concurrency test, cross-tenant RLS pentest, simulasi internet mati total, UAT lapangan H One - Theme Park, Backup/DR drill | Sprint 10 |

---

## 2. Detail Epics & Tasks

### Epic 1 — Foundation, Database RLS & Auth (M1)
- [ ] **E1-T01:** Finalisasi monorepo Turborepo + pnpm + Docker Compose (`Postgres 16`, `Redis 7`, `MinIO`, `Mailpit`).
- [ ] **E1-T02:** Implementasi seluruh schema Drizzle di `packages/database` + migration SQL `FORCE ROW LEVEL SECURITY` pada semua tabel tenant.
- [ ] **E1-T03:** Implementasi `withTenantContext(organizationId, fn)` wrapper di `apps/api` + automated cross-tenant isolation test suite.
- [ ] **E1-T04:** Implementasi Track 1 Auth (Email/Password `argon2id`, JWT + rotating refresh token) & Scoped RBAC Guards (`Org/Dest/Venue/Outlet`).
- [ ] **E1-T05:** Implementasi Track 2 Auth (Device Pairing flow, registrasi `venue_signing_keys` Ed25519, Staff PIN 6-digit `scrypt`, Supervisor PIN override token `TTL 60s`).
- [ ] **E1-T06:** Implementasi append-only `audit_logs` service & interceptor.
- [ ] **E1-T07:** Setup GitHub Actions CI (`typecheck`, `lint`, `unit/integration tests`, `SBOM & license check`).

### Epic 2 — Catalog, Dynamic Pricing, PBJT Engine & Capacity (M2)
- [ ] **E2-T01:** Implementasi fungsi murni `calculatePbjt()` & `allocateBundleRevenue()` (Largest Remainder Method, integer minor unit) di `packages/domain` dengan 100% unit test coverage.
- [ ] **E2-T02:** CRUD API & UI Admin untuk Destinations (NPWPD, PBJT default, admin fee mode), Venues, Zones, Attractions, Cost Centers, Tax Profiles.
- [ ] **E2-T03:** CRUD API & UI Admin untuk Products (`ENTRANCE`, `RIDE`, `BUNDLE`, `GROUP`, `ADDON`), Bundle Items (validasi sum weight = `10000` bps), Price Rules (`WEEKDAY`/`WEEKEND`/`HOLIDAY`), dan Promos.
- [ ] **E2-T04:** Engine `CapacityService` dengan row-level `SELECT ... FOR UPDATE`, adaptive Hold TTL (15m QRIS / 120m VA), dan BullMQ job pelepas expired holds tiap menit.
- [ ] **E2-T05:** Uji beban konkurensi (50 paralel request pada sisa kuota 10 → tepat 10 sukses, 0 overselling).

### Epic 3 — DOKU Payment Adapter, Online Storefront & Delivery (M3)
- [ ] **E3-T01:** Implementasi `DokuPaymentAdapter` di `packages/integrations` (DOKU Checkout, Dynamic QRIS, verifikasi webhook SHA-256 `Digest` + HMAC-SHA256 `Signature` via `timingSafeEqual`).
- [ ] **E3-T02:** Endpoint webhook DOKU dengan lookup aman lewat `payment_invoice_routing`, idempotensi penuh, dan state machine **`OVERBOOKED_REVIEW`** untuk late webhook.
- [ ] **E3-T03:** Implementasi `Ed25519TicketSigner` di `packages/domain` (`H1T1.<payload>.<sig>`) + penerbitan `tickets` & `ticket_entitlements` (mode `INDIVIDUAL` & `GROUP_MASTER`).
- [ ] **E3-T04:** Implementasi `apps/web-storefront`: middleware multi-domain (`tenant_domains`), katalog per tanggal, Guest Checkout + UU PDP privacy notice, DOKU redirect & halaman pass QR instan (Download PDF/PNG).
- [ ] **E3-T05:** Implementasi `NotificationAdapter` di BullMQ (Email SMTP + pluggable WhatsApp Adapter `waba`/`fonnte`/`wablas`) + tombol Resend Ticket di Admin.

### Epic 4 — Offline POS Terminal & Gate Scanner PWAs (M4)
- [ ] **E4-T01:** Implementasi Dexie.js local store & background sync engine (catalog, price rules, signing keys, outbox idempotent) di `apps/pos-terminal` & `apps/gate-scanner`.
- [ ] **E4-T02:** Implementasi WebCrypto non-extractable Ed25519 keygen saat Device Pairing di `pos-terminal` + offline ticket minting untuk Tunai/EDC/QRIS Statis.
- [ ] **E4-T03:** Implementasi alur transaksi POS Loket (touch-grid, DOKU Dynamic QRIS online, Rombongan Master/Split, Thermal ESC/POS 58/80mm print adapter).
- [ ] **E4-T04:** Implementasi `gate-scanner` PWA: kamera & USB HID scanner, verifikasi Ed25519 offline/online, pengecekan entitlement per Pos Tugas, mode parsial Group Master, anti-passback cooldown, feedback layar penuh ber-kontras tinggi + audio.
- [ ] **E4-T05:** Implementasi modal Supervisor PIN Override untuk manual entry di Gate & Void/Reprint (`REPRINT #n`) di POS.

### Epic 5 — Anti-Fraud, Blind Shift Closing & PBJT Finance (M5)
- [ ] **E5-T01:** Implementasi Shift Management dengan **Blind Shift Closing** (API kasir dilarang mengirim `expected_cash_minor` sebelum closing disubmit).
- [ ] **E5-T02:** Implementasi Refund (hanya `0` entitlement terpakai), Void, dan **Rain-Check Voucher** (untuk tiket terpakai sebagian akibat hujan/wahana tutup) dengan otorisasi Supervisor PIN.
- [ ] **E5-T03:** Implementasi Append-Only Financial Ledger (pemecahan Net Revenue per Cost Center, Liabilitas PBJT per kategori, Admin Fee terpisah) & Dashboard Rekonsiliasi Harian + DOKU Settlement.
- [ ] **E5-T04:** Implementasi Ekspor **CSV SPTPD PBJT** dengan sanitasi CSV Formula Injection.
- [ ] **E5-T05:** Implementasi resolusi antrean `OVERBOOKED_REVIEW` di Admin Console (Approve Override vs Trigger Refund).

### Epic 6 — Pilot Readiness & Verification (M6)
- [ ] **E6-T01:** End-to-End Automated Test (Playwright + Vitest/Jest) mencakup seluruh **AC-01 s/d AC-09** di `04-prd-mvp.md`.
- [ ] **E6-T02:** Simulasi lapangan *blackout* (cabut internet POS & Gate bersamaan, transaksi 50 tiket offline, scan di Gate offline, sambungkan kembali, verifikasi 0 duplikasi & 0 selisih kas).
- [ ] **E6-T03:** Backup & Restore Drill PostgreSQL + audit UU PDP + SBOM & verifikasi kepatuhan lisensi AGPL-3.0.
- [ ] **E6-T04:** UAT & Soft-Launch Pilot di H One - Theme Park (parallel run sebelum full cutover).

---

## 3. Definition of Done (DoD)

Sebuah task **belum dianggap selesai** sampai seluruh syarat berikut terpenuhi:
1. Kode lulus `pnpm typecheck`, `pnpm lint`, dan seluruh unit/integration test tanpa warning kritis.
2. Setiap endpoint/tabel baru memiliki test isolasi multi-tenant (PostgreSQL RLS) dan idempotensi (jika mutasi).
3. Tidak ada secret hardcoded, tidak ada PII di log/QR, dan perubahan finansial tercatat di `audit_logs`.
4. String UI baru terdaftar di dictionary `id-ID` dan `en-US`.
5. Setiap penambahan dependency baru lolos pemeriksaan kompatibilitas lisensi AGPL-3.0.
