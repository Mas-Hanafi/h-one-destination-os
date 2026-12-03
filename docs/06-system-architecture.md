# 06 — System Architecture & Security Design

**Dokumen:** Arsitektur Sistem, Offline Ed25519, DOKU Adapter & Threat Model  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Gambaran Besar Arsitektur (Modular Monolith)

H One Destination OS dibangun sebagai **Modular Monolith, API-First, PostgreSQL-First** dalam satu monorepo **Turborepo + pnpm**. Pendekatan ini menjaga kecepatan pengembangan dan integritas transaksi ACID lintas modul, namun tetap memiliki batas domain tegas agar siap di-scale horizontal (`api` stateless + `worker` BullMQ terpisah).

```mermaid
flowchart TB
    subgraph Clients["Client Applications"]
        ADMIN["web-admin\n(Next.js Back-Office)"]
        SF["web-storefront\n(Next.js Multi-Domain Storefront)"]
        POS["pos-terminal\n(Vite React PWA + Dexie.js + Ed25519)"]
        GATE["gate-scanner\n(Vite React PWA + Dexie.js + Ed25519)"]
    end

    subgraph Backend["apps/api (NestJS Modular Monolith)"]
        GW["HTTP / WebSocket Layer\n(Tenant Resolver · 3-Track Auth · Scoped RBAC · Rate Limit)"]
        MOD["Domain Modules\nCore · Catalog · Capacity · Orders · Ticketing · Admission · Shifts · Finance/PBJT · Audit"]
        ADP["Integration Adapters\nDOKU Adapter · Notification (SMTP/WA) · Hardware Spec"]
        WRK["BullMQ Workers\nHold Expiry · Ticket Delivery · DOKU Reconciliation · SPTPD Export"]
    end

    subgraph Infra["Data & Self-Hostable Infrastructure (Docker Compose)"]
        PG[("PostgreSQL 16\n(Drizzle ORM + RLS)")]
        RD[("Redis 7\n(BullMQ + Cache + Rate Limit)")]
        S3[("S3 / MinIO\n(PDF Tickets, Receipts, Assets)")]
        SMTP["SMTP / WhatsApp API"]
        DOKU["DOKU Payment Gateway"]
    end

    ADMIN --> GW
    SF --> GW
    POS --> GW
    GATE --> GW

    GW --> MOD
    MOD --> ADP
    MOD --> PG
    MOD --> RD
    WRK --> RD
    WRK --> PG
    WRK --> S3
    ADP --> DOKU
    WRK --> SMTP
```

---

## 2. Struktur Monorepo (`Turborepo + pnpm`)

```text
h-one-destination-os/
├── apps/
│   ├── api/                 # NestJS Modular Monolith + BullMQ Workers + OpenAPI
│   ├── web-admin/           # Next.js (App Router) Back-office & Analytics
│   ├── web-storefront/      # Next.js (App Router) Public Multi-Domain Storefront
│   ├── pos-terminal/        # Vite React 19 Offline-First PWA (Walk-in Box Office)
│   └── gate-scanner/        # Vite React 19 Offline-First PWA (Gate & Ride Scanner)
├── packages/
│   ├── domain/              # Pure TS domain models, Ed25519 QR codec, PBJT & bundle allocator
│   ├── database/            # Drizzle ORM schema, RLS SQL policies, seed & migration scripts
│   ├── integrations/        # PaymentAdapter (DOKU), NotificationAdapter (SMTP/WA), HardwareAdapter
│   ├── ui/                  # Shared Tailwind design tokens & accessible UI primitives
│   └── config/              # Shared tsconfig, env zod schemas, lint rules
├── infrastructure/
│   └── docker/              # docker-compose.yml (Postgres 16, Redis 7, MinIO, Mailpit) + init SQL
├── .github/workflows/       # CI pipeline (typecheck, test, RLS isolation test, SBOM/license check)
└── docs/                    # 01-product-charter.md s/d 08-development-backlog.md
```

---

## 3. Arsitektur Autentikasi 3 Jalur (3-Track Auth)

| Jalur | Pengguna & Aplikasi | Mekanisme Teknis |
|---|---|---|
| **Track 1 — Back-Office** | Owner, Manager, Finance, Sales (`web-admin`) | Email + Password (`argon2id`), HTTP-only Secure Cookie / JWT Access (15m) + Rotating Refresh Token (7d) dengan revocation list di Redis. Scoped RBAC guard memvalidasi `organization_id`, `destination_id`, `venue_id`, `outlet_id`. |
| **Track 2 — Field Devices & Staff** | Cashier (`pos-terminal`), Gate Officer (`gate-scanner`) | **2-Lapis:** (a) **Device Pairing** sekali pakai oleh Manager menghasilkan `device_token` + registrasi `public_key_ed25519` perangkat ke `venue_signing_keys`; (b) **Staff PIN 6-digit** (`scrypt`) untuk ganti shift cepat di perangkat bersama. Aksi sensitif (*Void, Refund, Reprint, Rain-Check, Manual Gate Override*) wajib **Supervisor PIN Challenge** dengan token override sekali pakai (`TTL 60s`). |
| **Track 3 — Public Storefront** | Pengunjung Online (`web-storefront`) | **Guest Checkout** tanpa akun. Setelah order dibuat, pengunjung menerima **Signed Magic Order Token** (HMAC-SHA256 berbatas waktu) untuk melihat status pembayaran dan mengunduh pass QR tanpa mengekspos order milik orang lain. |

---

## 4. Multi-Mode Storefront Routing (`tenant_domains`)

`apps/web-storefront` menggunakan Next.js Middleware untuk mendeteksi konteks destinasi pada setiap request tanpa perlu konfigurasi ulang aplikasi:
1. **Self-Hosted Single-Tenant Mode:** Jika env `SELF_HOSTED_SINGLE_TENANT_SLUG` diisi, root domain langsung merender destinasi tersebut.
2. **Custom Domain Mode:** Lookup `Host` header (mis. `tickets.h-one-themepark.example`) di tabel `tenant_domains` (di-cache Redis 5 menit).
3. **Subdomain Mode:** Ekstrak `<slug>` dari `<slug>.<PLATFORM_BASE_DOMAIN>` (mis. `themepark.h-one.example`).
4. **Path Fallback Mode:** Route `/d/:slug` (berguna untuk preview, staging, dan demo sandbox).

---

## 5. Arsitektur Offline-First: POS Loket → Gate Scanner (Ed25519)

### 5.1 Wire Format Token QR (`H1T1.<payload_b64url>.<sig_b64url>`)
QR tidak pernah menyimpan nama/telepon/email pengunjung (patuh UU PDP). Payload JSON ringkas (atau CBOR compact) ditandatangani dengan **Ed25519**:

```json
{
  "v": 1,
  "tid": "0194f0a2-...",
  "oid": "0194a001-...",
  "did": "0194b001-...",
  "kid": "k8f2a9c1",
  "d": "2026-12-03",
  "m": "I",
  "e": [["att_gate", 1, 0], ["att_coaster", 1, 0], ["att_water", 1, 0]],
  "iat": 1796285400
}
```
- `kid`: merujuk ke `venue_signing_keys.key_id` (kunci server untuk tiket online, atau kunci lokal POS untuk tiket offline).
- `m`: `I` (`INDIVIDUAL`) atau `G` (`GROUP_MASTER`).
- `e`: array tuple `[attraction_short_code, max_uses, anti_passback_minutes]`.
- Ukuran total token `< 260 byte` → QR Version 10–11 dengan Error Correction `M` → mudah terbaca di layar HP retak maupun cetakan thermal 58mm!

### 5.2 Siklus Offline POS & Gate (Dexie.js / IndexedDB)
1. **Saat Online (Background Sync tiap 60 detik + saat buka shift):**
   - `pos-terminal` menyinkronkan katalog produk, price rules, tax profiles, bundle allocations, daftar PIN kasir/supervisor lokal (hash verifikasi terbatas untuk offline override), serta *flush* outbox order offline.
   - `gate-scanner` menyinkronkan `venue_signing_keys` (semua public key aktif POS + server), daftar tiket aktif hari ini, status revocation/void terbaru, serta *flush* outbox admission events.
2. **Saat Internet Putus:**
   - Kasir `pos-terminal` menjual tiket Tunai/EDC/QRIS Statis → menyimpan ke `local_orders` & `sync_outbox` di Dexie.js → menandatangani QR dengan **device Ed25519 private key** (tersimpan di WebCrypto `CryptoKey` non-extractable dalam IndexedDB!) → cetak struk thermal 58/80mm.
   - Pengunjung berjalan ke gerbang/wahana → `gate-scanner` membaca QR → memverifikasi `sig` menggunakan `venue_signing_keys[kid]` secara lokal (`< 20ms`) → mengecek local `local_admissions` untuk anti-duplicate & anti-passback → menerima pengunjung & menulis ke `admission_outbox`.
3. **Evolusi Phase 5 (Local Venue-Edge Server LAN):**
   - Container Docker ringan di mini-PC/NUC jaringan LAN destinasi berperan sebagai *local sync hub* bagi seluruh POS & Gate di lokasi tersebut sehingga anti-duplicate lintas gate tetap 100% real-time meski koneksi WAN/ISP mati berjam-jam.

---

## 6. Integration Adapter Layers

### 6.1 Payment Adapter Layer — DOKU First (`packages/integrations`)
Interface standar `PaymentProviderAdapter`:
- `createCheckoutSession(input)` → DOKU Checkout API (`/checkout/v1/payment`)
- `createDynamicQris(input)` → DOKU QRIS Direct API (untuk POS Loket)
- `verifyWebhook(headers, rawBody)` → Verifikasi ketat:
  1. Hitung `Digest = "SHA-256=" + base64(sha256(rawBody))` dan cocokkan dengan header `Digest`.
  2. Susun component signature (`Client-Id`, `Request-Id`, `Request-Timestamp`, `Request-Target`, `Digest`).
  3. Hitung `HMAC-SHA256(componentSignature, DOKU_SECRET_KEY)` dan cocokkan dengan header `Signature` memakai `crypto.timingSafeEqual`.
  4. Cek replay window `Request-Timestamp` (maksimal deviasi 5 menit).
- `getTransactionStatus(invoiceId)` → Rekonsiliasi polling / manual check.
- `initiateRefund(input)` → Refund teraudit.

### 6.2 Notification Adapter Layer
Interface `NotificationAdapter`:
- `EmailSmtpAdapter`: Nodemailer (Mailpit lokal, SES/Postmark/SMTP produksi).
- `WhatsAppAdapter`: Implementasi pluggable per tenant (`NoopWhatsAppAdapter`, `WabaCloudAdapter`, `FonnteAdapter`, `WablasAdapter`).
- Seluruh pengiriman berjalan asinkron di BullMQ dengan exponential backoff retry + dead-letter queue agar kegagalan gateway WA tidak pernah memblokir penerbitan tiket.

### 6.3 Hardware Abstraction Layer (MVP)
- **Thermal Printer (58mm / 80mm):** Generator ESC/POS netral merek mendukung 3 transport: Browser Print (CSS `@page` thermal), WebUSB/WebSerial (Chrome/Edge), dan Local Print Bridge agent (HTTP localhost opsional untuk kasir desktop).
- **Barcode/QR Scanner:** Mendukung kamera browser (`BarcodeDetector` / `zxing-wasm`) dan USB/Bluetooth HID scanner (keyboard wedge listener dengan timing heuristic agar tidak bentrok dengan input teks).

---

## 7. Security Threat Model & Kepatuhan UU PDP No. 27/2022

| Ancaman | Mitigasi Arsitektur |
|---|---|
| **Cross-Tenant Data Leak** | NestJS Tenant Guard + PostgreSQL `FORCE ROW LEVEL SECURITY` (`fail-closed`) + automated cross-tenant test di CI |
| **Pemalsuan Webhook DOKU** | Verifikasi `Digest` SHA-256 + `Signature` HMAC-SHA256 (`timingSafeEqual`) + raw body parsing + lookup via `payment_invoice_routing` |
| **Pemalsuan / Tebak QR Tiket** | Tanda tangan asimetris Ed25519 (tidak bisa dipalsukan meski public key diketahui Gate), tanpa ID sekuensial, tanpa PII |
| **Kunci Privat POS Dicuri** | WebCrypto `CryptoKey` (`extractable: false`) di IndexedDB + fitur **Revoke Device Key** instan di Admin Console |
| **Kecurangan Kasir / Gate** | Blind Shift Closing, Supervisor PIN (`scrypt`) wajib untuk Void/Refund/Reprint/Manual Gate, watermark `REPRINT #n`, append-only `audit_logs` |
| **Kebocoran Data Pribadi (UU PDP)** | Enkripsi kredensial tenant (AES-256-GCM), minimisasi PII guest checkout, privacy notice tercatat, retensi & penghapusan/anonimisasi data pengunjung, sanitasi XSS & CSV formula injection |
