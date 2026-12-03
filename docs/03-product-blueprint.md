# 03 — Product Blueprint (10 Domain & Roadmap)

**Dokumen:** Arsitektur Domain & Peta Jalan Produk  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Peta 10 Domain Bisnis

Seluruh platform **H One Destination OS** dibagi menjadi **10 domain berbatas tegas** (*bounded contexts*) yang berjalan sebagai modul terpisah di dalam arsitektur Modular Monolith:

| No. | Domain | Tanggung Jawab Utama | Fase Target |
|---|---|---|---|
| **01** | **Core Platform** | Multi-tenancy (`Organization → Destination → Venue → Zone/Attraction/Outlet`), RBAC scoped, Device Pairing, 3-track Auth, `tenant_domains`, Audit Log, Settings, i18n | **Phase 3 (Foundation)** |
| **02** | **Ticketing & Admission** | Product catalog (Entrance, Ride, Bundle/Terusan, Add-on, Group), Dynamic Price Calendar, Capacity Hold, Ed25519 Signed QR, Multi-Entitlement tracking, Gate/Ride Validation, Rain-Check/Refund | **Phase 4 (MVP)** |
| **03** | **Sales & Commerce** | Public Online Storefront (Guest Checkout), Walk-in POS Terminal (Offline-first), Payment Adapter (DOKU Checkout + Dynamic QRIS + Cash/EDC/Static QRIS), Promo/Voucher, B2B/Group Sales, Shift Cash Register | **Phase 4 (MVP)** |
| **04** | **Attraction Operations** | Katalog wahana operasional, jadwal buka/tutup wahana, status cuaca/downtime, live capacity/antrean, penugasan operator, safety checklist harian | **Phase 5** |
| **05** | **Resource & Facility** | Manajemen zona, loker, gazebo/cabana, peralatan, asset registry, preventive maintenance, work order, laporan insiden, Local Venue-Edge Server (LAN) | **Phase 5** |
| **06** | **F&B & Retail (Native)** | Native F&B POS & KDS, menu/resep/BOM, food costing/HPP, retail merchandise, inventori, transfer stok, stok opname, supplier & purchasing | **Phase 6** |
| **07** | **Guest Experience & CRM** | Profil pengunjung, histori kunjungan lintas destinasi, membership tahunan, loyalty points, digital waiver, survei/komplain, segmentasi & notifikasi | **Phase 6** |
| **08** | **Venue & Tenant Management** | Pengelolaan tenant kawasan, kontrak sewa & bagi hasil (*revenue sharing*), sewa venue/event, utilitas, manajemen parkir & bus rombongan | **Phase 6** |
| **09** | **Workforce & Admin** | Data karyawan, departemen, jadwal shift lintas wahana/loket, absensi, penugasan harian, SOP & checklist operasional | **Phase 5–6** |
| **10** | **Finance & Intelligence** | **MVP:** PBJT Tax Engine (UU HKPD), Bundle Cost-Center Allocation, Blind Shift Reconciliation, DOKU Settlement Reconciliation, Daily Revenue Dashboard, SPTPD Export. **Phase 7:** RevPV, outlet profitability, demand forecasting, utilization analytics | **Phase 4 (Core Finance) & Phase 7 (Full BI)** |

---

## 2. Diagram Ketergantungan Antar-Domain

```mermaid
flowchart TD
    D1["01. Core Platform\n(Tenant, Auth, RBAC, Devices, Audit)"]
    D2["02. Ticketing & Admission\n(Catalog, Pricing, Capacity, Ed25519 QR, Entitlements)"]
    D3["03. Sales & Commerce\n(Storefront, Offline POS, DOKU, Shifts)"]
    D10A["10A. Core Finance (MVP)\n(PBJT Tax Engine, Cost-Center Ledger, Reconciliation)"]

    D4["04. Attraction Operations\n(Rides, Downtime, Safety)"]
    D5["05. Resource & Facility\n(Lockers, Cabana, Maintenance, Edge LAN)"]
    D9["09. Workforce & Admin\n(Staff Shifts, SOP, Tasks)"]

    D6["06. Native F&B & Retail\n(Menu, BOM, Inventory, Retail POS)"]
    D7["07. Guest CRM & Membership\n(Profiles, Loyalty, Waiver)"]
    D8["08. Venue & Tenant\n(Tenants, Revenue Share, Parking)"]
    D10B["10B. Business Intelligence (Phase 7)\n(RevPV, Utilization, Forecasting)"]

    D1 --> D2
    D1 --> D3
    D1 --> D10A
    D2 <--> D3
    D3 --> D10A
    D2 --> D10A

    D1 --> D4
    D2 --> D4
    D1 --> D5
    D4 --> D5
    D1 --> D9

    D3 --> D6
    D6 --> D10A
    D2 --> D7
    D3 --> D7
    D1 --> D8
    D8 --> D10A

    D10A --> D10B
    D4 --> D10B
    D6 --> D10B
    D7 --> D10B
```

---

## 3. Model Inti: Multi-Entitlement & Group Ticketing (Studi Kasus H One - Theme Park)

Di destinasi wisata Indonesia seperti **H One - Theme Park**, satu transaksi dapat melibatkan beberapa hak akses (*entitlements*) dan beberapa pusat pendapatan (*cost centers*). Model H One memisahkan **Order → Ticket → TicketEntitlement → AdmissionEvent**:

### Contoh Kasus A — Pengunjung Individu Beli "Paket Terusan Seru" (Rp 75.000 Tax-Inclusive)
- Sistem menerbitkan **1 Tiket QR** (`mode = INDIVIDUAL`, ditandatangani Ed25519).
- Tiket tersebut membawa **3 Entitlements**:
  1. `Gerbang Utama` (`max_uses = 1`, `used_count = 0`) — Cost Center: *Main Gate*, Pajak: PBJT Hiburan 10%.
  2. `Wahana Sky Coaster` (`max_uses = 1`, `used_count = 0`) — Cost Center: *Sky Coaster*, Pajak: PBJT Hiburan 10%.
  3. `Aqua Splash` (`max_uses = 1`, `used_count = 0`) — Cost Center: *Aqua Splash*, Pajak: PBJT Hiburan 10%.
- **Saat scan di Gerbang Utama:** hanya entitlement #1 berubah `used_count = 1`. Entitlement #2 dan #3 tetap aktif.
- **Saat hujan turun sebelum naik Aqua Splash:** tiket sudah terpakai sebagian → sistem menolak *full refund*, namun Supervisor dapat menerbitkan **Rain-Check Voucher** (dengan PIN otorisasi + reason code) yang tercatat di audit log.

### Contoh Kasus B — Rombongan Bus Sekolah 40 Orang
- Kasir / B2B Admin membuat 1 order untuk 40 pax (diskon grup / tarif rombongan).
- Pilihan penerbitan QR:
  - **Mode `GROUP_MASTER` (Default Rombongan):** 1 Master QR dengan `entitlement.max_uses = 40`. Petugas gerbang scan sekali, input/konfirmasi jumlah rombongan masuk (misal 38 orang masuk dulu, sisa 2 menyusul → `used_count = 38/40`).
  - **Mode `INDIVIDUAL_SPLIT`:** mencetak/mengirim 40 QR individual (misal jika peserta berpencar bebas ke wahana satuan).

---

## 4. End-to-End Visitor & Operational Journey (MVP)

```mermaid
sequenceDiagram
    actor Visitor as Pengunjung
    participant SF as Online Storefront / POS Loket
    participant API as NestJS Core API
    participant DOKU as DOKU Gateway
    participant NOTIF as WA / Email Adapter
    participant GATE as Gate / Ride Scanner PWA
    participant FIN as Finance & PBJT Ledger

    Visitor->>SF: Pilih tanggal, tiket/terusan & jumlah
    SF->>API: Buat Order + Capacity Hold (15m QRIS / 2h VA)
    API->>DOKU: Create DOKU Checkout / Dynamic QRIS
    DOKU-->>Visitor: Bayar via QRIS / VA / e-Wallet / Kartu
    DOKU->>API: Webhook PAID (HMAC-SHA256 verified, idempotent)
    API->>API: Konfirmasi kuota, pecah PBJT & cost center, terbitkan Ed25519 QR
    API->>FIN: Catat Jurnal Penjualan + Liabilitas PBJT (append-only)
    API->>NOTIF: Kirim QR Pass (Halaman Sukses + Email + WhatsApp)
    Visitor->>GATE: Tunjukkan QR di Gerbang Utama / Wahana
    GATE->>GATE: Verifikasi Ed25519 + Tanggal + Entitlement + Anti-Passback
    GATE->>API: Sync Admission Event (online langsung / outbox saat offline)
    API->>FIN: Update Visitor Utilization & Daily Closing Dashboard
```

---

## 5. Peta Jalan Pengembangan Bertahap (Phase 0–9)

| Fase | Nama Fase | Fokus & Keluaran Utama |
|---|---|---|
| **Phase 0** | Product Discovery | Validasi workflow riil di H One - Theme Park, audit lapangan hardware/jaringan, baseline metrik |
| **Phase 1** | Blueprint & PRD | **Selesai (Dokumen 01–04)** — Charter, Competitive, Blueprint 10 domain, PRD MVP |
| **Phase 2** | System & DB Architecture | **Selesai (Dokumen 05–08)** — ERD+RLS, System Architecture, UI/UX Spec, Backlog |
| **Phase 3** | Platform Foundation | Monorepo Turborepo, Drizzle+RLS migrations, 3-track Auth, Scoped RBAC, Device Pairing, CI/CD, Docker Compose |
| **Phase 4** | **Revenue & Admission MVP** | Catalog, Dynamic Pricing, Capacity Hold + `OVERBOOKED_REVIEW`, Storefront, Offline POS (Ed25519), DOKU Adapter, Gate Scanner PWA, PBJT Engine, Anti-Fraud Blind Shift Closing, WA/Email Adapter |
| **Phase 5** | Operational Modules | Attraction Ops, Safety & Maintenance, Locker/Cabana, Local Venue-Edge Server (LAN), Hardware Turnstile & RFID/NFC Adapters |
| **Phase 6** | Native Commerce & Guest | Native F&B POS + KDS + BOM/HPP, Retail & Inventory, Tenant & Revenue Sharing, Parking, Guest CRM, Membership & Digital Waiver |
| **Phase 7** | Business Intelligence | RevPV, Channel & Outlet Profitability, Queue/Utilization Analytics, Demand Forecasting |
| **Phase 8** | Pilot & Production Hardening | Load testing, cross-tenant security pentest, simulasi internet mati total, UAT lapangan H One - Theme Park, Backup/DR drill |
| **Phase 9** | Open Source & SaaS Launch | Rilis publik GitHub (AGPL-3.0), dokumentasi self-hosting, demo sandbox, SaaS onboarding & subscription billing |
