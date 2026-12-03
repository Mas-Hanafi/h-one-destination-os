# 04 — Product Requirements Document (PRD — MVP Phase 4)

**Dokumen:** PRD MVP Operasional  
**Produk:** H One — Destination OS  
**Target Pilot:** H One - Theme Park (Theme Park / Recreation Attraction)  
**Tanggal:** 3 Desember 2026

---

## 1. Tujuan MVP

MVP Phase 4 harus menyelesaikan **satu siklus operasional penuh yang siap produksi dan tahan gangguan lapangan**:

> `Pengunjung beli tiket (Online atau Walk-in POS) → Pembayaran terverifikasi (DOKU atau Tunai/EDC/QRIS Statis) → Tiket QR Ed25519 multi-entitlement terbit → Petugas validasi di Gerbang & Wahana (Online/Offline) → Kasir tutup shift (Blind Closing) → Laporan Penjualan, Settlement DOKU & PBJT SPTPD siap direkonsiliasi.`

---

## 2. Functional Requirements (FR)

### FR-01: Multi-Tenant Organization & Venue Setup
- Mendukung hierarki `Organization → Destination → Venue → Zone → Attraction / Outlet`.
- Setiap `Destination` menyimpan profil operasional: zona waktu (`Asia/Jakarta`), mata uang (`IDR`), NPWPD, konfigurasi tarif PBJT default, pengaturan biaya admin/MDR online, serta domain storefront (`tenant_domains`).

### FR-02: Ticket Catalog, Bundles & Dynamic Pricing
- Jenis produk tiket yang didukung di MVP:
  1. `ENTRANCE`: Tiket masuk gerbang utama.
  2. `RIDE`: Tiket wahana berbayar satuan (*pay-per-ride*).
  3. `BUNDLE`: Paket Terusan (*all-in* atau paket kombinasi beberapa entitlement).
  4. `GROUP`: Paket rombongan / B2B dengan minimal kuantitas & harga khusus.
  5. `ADDON`: Tambahan opsional (mis. voucher parkir/fasilitas).
- **Kalender Harga Dinamis:** Tarif dasar + aturan override berdasarkan `WEEKDAY`, `WEEKEND`, `HOLIDAY / HIGH_SEASON` (kalender tanggal libur nasional/khusus), serta kode promo/voucher (persentase atau nominal, batas kuota promo, periode berlaku).
- **Bundle Allocation Rule:** Setiap item di dalam `BUNDLE` wajib memiliki `allocation_weight` (atau `allocated_amount_minor`), `tax_profile_id`, dan `cost_center_id`.

### FR-03: Capacity Control, Adaptive Hold & `OVERBOOKED_REVIEW`
- Kuota dikelola pada level **Harian per Destinasi** dan **Harian per Produk/Wahana** (dengan kolom `time_slot_id` opsional untuk kompatibilitas fase berikutnya).
- **Adaptive Hold TTL** saat checkout online:
  - Metode cepat (`QRIS`, `E_WALLET`, `CREDIT_CARD`): hold **15 menit**.
  - Metode transfer (`VIRTUAL_ACCOUNT`): hold **120 menit (2 jam)**.
- Background job BullMQ melepaskan *expired holds* secara otomatis setiap menit.
- **Penanganan Late Payment Webhook:** Jika webhook `PAID` dari DOKU diterima setelah hold expired:
  - Jika kuota masih tersedia → sistem otomatis *re-acquire* kuota dan menerbitkan tiket normal.
  - Jika kuota sudah habis → order masuk status **`OVERBOOKED_REVIEW`** (pembayaran tetap tercatat aman, tiket belum diterbitkan otomatis, alert prioritas tinggi masuk ke Admin untuk memilih **Approve Capacity Override** atau **Trigger Refund**).

### FR-04: Multi-Entitlement QR & Mode Rombongan
- **Mode `INDIVIDUAL`:** 1 QR mewakili 1 pengunjung dengan daftar `entitlements[]` (masing-masing punya `attraction_id`/`gate_scope`, `max_uses`, `used_count`, `anti_passback_minutes`).
- **Mode `GROUP_MASTER`:** 1 Master QR mewakili `N` pengunjung (`max_uses = N`). Saat scan di gerbang, petugas dapat memvalidasi sekaligus `N` orang atau sebagian (parsial masuk) hingga `used_count == max_uses`.
- Kasir/B2B juga dapat memilih opsi **Cetak Pecahan (`INDIVIDUAL_SPLIT`)** untuk rombongan jika peserta ingin berpencar di wahana satuan.

### FR-05: Online Storefront (Guest Checkout + Multi-Domain)
- Dapat diakses via path (`/d/:slug`), subdomain (`themepark.domain.example`), custom domain (`tickets.h-one-themepark.example`), atau root domain (mode self-hosted single-tenant).
- **Guest Checkout tanpa wajib login/registrasi:** pengunjung hanya mengisi Nama, Nomor WhatsApp, Email (opsional/disarankan), dan persetujuan *Privacy Notice* (UU PDP).
- Mendukung **DOKU Checkout** (QRIS, VA, e-Wallet, Kartu).
- Halaman sukses menampilkan QR pass instan, tombol **Download PDF / PNG**, dan *signed magic link* untuk melihat kembali tiket.

### FR-06: Walk-in POS Terminal (Offline-First PWA + Ed25519)
- Antarmuka touch-grid cepat untuk kasir loket: pilih tiket masuk, wahana satuan, paket terusan, atau rombongan.
- Metode pembayaran di POS Loket:
  - **Tunai (Cash)** dengan hitung kembalian cepat.
  - **DOKU Dynamic QRIS** (tampil QR di layar/customer display, auto-paid via WebSocket/polling saat online).
  - **EDC Bank / QRIS Statis Manual** (dengan input nomor referensi/approval code).
- **Mode Offline Penuh:** Ketika internet putus, POS tetap dapat menjual dengan metode **Tunai / EDC / QRIS Statis**, menyimpan order ke IndexedDB (Dexie.js), menerbitkan token QR yang ditandatangani **per-device Ed25519 private key**, mencetak struk/tiket ke **Thermal Printer 58/80mm**, dan mengantrekan sinkronisasi ke Outbox idempotent.

### FR-07: Gate & Ride Admission Scanner (Offline-First PWA)
- Mendukung kamera HP/tablet dan USB/Bluetooth barcode scanner (mode HID keyboard).
- Petugas memilih **Pos Tugas** (mis. *Gerbang Utama*, *Wahana Sky Coaster*, *Aqua Splash*) saat memulai shift.
- **Alur Validasi (< 300ms online, < 100ms offline):**
  1. Decode token QR & verifikasi tanda tangan **Ed25519** (pakai server public key untuk tiket online, atau `venue_signing_keys[device_id]` untuk tiket POS offline).
  2. Validasi `organization_id`, `destination_id`, `valid_date`, dan status tiket (`ACTIVE`, bukan `VOID`/`REFUNDED`).
  3. Cari entitlement yang cocok dengan Pos Tugas scanner saat ini.
  4. Cek `used_count < max_uses` serta **Anti-Passback Cooldown** (untuk entitlement `UNLIMITED`/re-entry).
  5. Tampilkan umpan balik visual layar penuh ber-kontras tinggi (**HIJAU = MASUK**, **MERAH = DITOLAK + alasan spesifik**, **KUNING = PERLU KONFIRMASI JUMLAH PAX ROMBONGAN**) beserta bunyi beep berbeda.
- **Manual Entry diblokir secara default**; jika QR rusak fisik, hanya bisa diproses lewat **Override PIN Supervisor** + alasan tertulis.

### FR-08: Refund, Void, Reprint & Rain-Check
- **Full Refund / Void:** Hanya diizinkan jika `0` entitlement yang sudah digunakan. Wajib **PIN Supervisor** + `reason_code`.
- **Partial Usage (Hujan / Wahana Tutup):** Jika `>= 1` entitlement sudah digunakan, sistem **menolak full refund**; Supervisor dapat menerbitkan **Rain-Check / Compensation Voucher** (berlaku X hari untuk wahana yang belum terpakai) dengan PIN Supervisor + `reason_code`.
- **Reprint Tiket/Struk:** Wajib PIN Supervisor (atau dibatasi aturan organisasi), menaikkan `print_count`, dan otomatis mencetak watermark **`REPRINT #n`** agar tiket duplikat mudah dideteksi.

### FR-09: PBJT Tax Engine (UU HKPD No. 1/2022) & Bundle Allocation
- Setiap `tax_profile` mendefinisikan `tax_type` (`PBJT_HIBURAN`, `PBJT_FNB`, `PPN`, `NON_TAX`), `rate_bps` (mis. `1000` = 10.00%, configurable per Pemda), dan `mode` (`INCLUSIVE` default atau `EXCLUSIVE`).
- **Rumus Deterministik (Integer Rupiah, tanpa floating-point):**
  - Mode `INCLUSIVE`: `dpp = round(gross * 10000 / (10000 + rate_bps))`, `tax = gross - dpp`.
  - Mode `EXCLUSIVE`: `dpp = base`, `tax = round(base * rate_bps / 10000)`, `gross = dpp + tax`.
  - **Alokasi Paket Terusan:** Total harga paket dipecah ke tiap komponen berdasarkan bobot menggunakan **Largest Remainder Method** sehingga `SUM(component_gross) === order_item_gross` persis hingga 0 Rupiah selisih; lalu tiap komponen dihitung DPP & PBJT-nya sesuai `tax_profile_id` dan dicatat ke `cost_center_id` masing-masing.
- Biaya admin/MDR yang dibebankan ke pembeli online dicatat pada pos terpisah (`PAYMENT_ADMIN_FEE`) di luar DPP PBJT.
- Struk thermal & PDF wajib mencantumkan **NPWPD** destinasi (jika diisi) dan rincian pajak transparan.
- Ekspor **CSV SPTPD** per periode tanggal/bulan memisahkan Penjualan Bersih (DPP) dan Liabilitas PBJT per kategori pajak.

### FR-10: Shift Kasir, Blind Closing & Rekonsiliasi Harian
- Kasir wajib membuka shift (`OPEN`) dengan modal awal (*opening float*) sebelum bertransaksi.
- **Blind Shift Closing:** Saat menutup shift, layar kasir **TIDAK menampilkan angka expected cash dari sistem**. Kasir wajib menghitung uang fisik laci kas dan memasukkan jumlahnya; barulah setelah submit sistem menghitung `variance = actual_cash - expected_cash` dan mengirim laporan X/Z-Report ke Finance Manager untuk persetujuan.
- **Rekonsiliasi Harian:** Membandingkan 4 sumber: (1) Total Order POS + Online, (2) Total Pembayaran Tunai/EDC/DOKU Settlement, (3) Total Refund/Void, dan (4) Total Pengunjung Tervalidasi di Gate.

### FR-11: Notification Adapter (Email & WhatsApp)
- Setelah tiket terbit, BullMQ memproses pengiriman lewat interface `NotificationAdapter`:
  - **Email:** SMTP standar (termasuk Mailpit untuk lokal).
  - **WhatsApp:** Adapter modular per tenant (`noop`, `waba` Official WhatsApp Cloud API, `fonnte`, `wablas`).
- Tersedia tombol **Resend Ticket** di Admin Console & POS (tercatat di audit log).

---

## 3. Matriks Role & Permission (Scoped RBAC)

Setiap assignment role memiliki scope eksplisit: `organization_id`, dan opsional `destination_id`, `venue_id`, atau `outlet_id`.

| Role | Jalur Login | Cakupan Kewenangan MVP |
|---|---|---|
| `PLATFORM_SUPER_ADMIN` | Email/Pass | Pengelolaan platform SaaS, provisioning tenant & monitoring |
| `ORG_OWNER` | Email/Pass | Penuh di seluruh destinasi dalam organisasinya |
| `DESTINATION_MANAGER` | Email/Pass + PIN Supervisor | Operasional destinasi, approve `OVERBOOKED_REVIEW`, approve closing shift, override Void/Refund/Rain-Check |
| `FINANCE_MANAGER` | Email/Pass | Laporan revenue, settlement DOKU, rekonsiliasi shift, ekspor CSV SPTPD PBJT, refund |
| `SALES_MANAGER` | Email/Pass | Katalog produk, bundle allocation, kalender harga, promo, kuota, order B2B/rombongan |
| `OPERATIONS_SUPERVISOR` | Email/Pass + PIN Supervisor | Otorisasi PIN Void/Reprint/Rain-Check/Manual Gate Override di lapangan |
| `CASHIER` | Device Pairing + PIN 6-digit | Buka/tutup shift (blind), jual tiket POS loket (online/offline), cetak struk |
| `GATE_OFFICER` | Device Pairing + PIN 6-digit | Scan & validasi QR gerbang/wahana (online/offline), konfirmasi headcount rombongan |

---

## 4. Non-Functional Requirements (NFR)

1. **Performa:** Validasi QR online `p95 <= 300ms`, validasi offline `p95 <= 100ms`, checkout API `p95 <= 500ms`.
2. **Konkurensi Kapasitas:** Transaksi pembelian terakhir di bawah 100 request paralel tidak boleh menyebabkan overselling (row-level locking PostgreSQL).
3. **Idempotensi:** Semua endpoint mutasi kritis (create order, DOKU webhook, offline POS sync, offline admission sync, refund) wajib menggunakan `Idempotency-Key` / unique constraint.
4. **Keamanan & UU PDP:** PostgreSQL RLS aktif di seluruh tabel tenant; seluruh secret dienkripsi; tidak ada PII di QR; audit log *append-only*; proteksi CSV formula injection & sanitasi struk HTML.
5. **i18n & Mata Uang:** Seluruh string UI memakai dictionary `id-ID` (default) dan `en-US`; seluruh nominal finansial bertipe integer (`BIGINT`) minor-unit (`IDR`).

---

## 5. Acceptance Criteria MVP (Syarat Wajib Lulus Sebelum Pilot)

- [ ] **AC-01 (Anti-Overselling):** Uji konkurensi 50 pembelian serentak pada sisa kuota 10 menghasilkan tepat 10 hold/order sukses dan 40 penolakan bersih.
- [ ] **AC-02 (Idempoten DOKU):** Pengiriman ulang webhook DOKU `PAID` sebanyak 5x hanya menerbitkan 1 set tiket dan 1 jurnal finansial; webhook dengan signature tidak valid ditolak `401`.
- [ ] **AC-03 (Late Webhook):** Webhook `PAID` masuk setelah hold expired saat kuota 0 otomatis memindahkan order ke `OVERBOOKED_REVIEW` tanpa kehilangan catatan pembayaran.
- [ ] **AC-04 (Multi-Entitlement & Group):** 1 QR Paket Terusan berhasil di-scan di Gerbang Utama dan di Wahana A secara independen, ditolak saat scan kedua di Wahana A; Master Group QR 40 pax menolak pax ke-41.
- [ ] **AC-05 (Offline POS → Offline Gate Ed25519):** Dengan koneksi internet diputus total pada POS & Gate Scanner, kasir berhasil mencetak tiket baru dan Gate Scanner langsung menerima tiket tersebut secara kriptografis, lalu seluruh order & admission tersinkron ke server tanpa duplikasi saat online kembali.
- [ ] **AC-06 (PBJT & Bundle Math):** Penjualan Paket Terusan 3 komponen menghasilkan total DPP + PBJT per cost center yang persis sama dengan total bayar (`0` selisih pembulatan) dan dapat diekspor ke CSV SPTPD.
- [ ] **AC-07 (Anti-Fraud):** Blind shift closing menyembunyikan expected cash; Void/Refund/Reprint/Manual Gate gagal tanpa PIN Supervisor; Reprint mencetak `REPRINT #1`; semua tercatat di `audit_logs`.
- [ ] **AC-08 (Cross-Tenant Isolation):** Automated test membuktikan token & session Tenant A tidak dapat membaca atau memodifikasi 1 baris pun data Tenant B di API maupun query langsung PostgreSQL RLS.
- [ ] **AC-09 (Backup & Restore Drill):** Backup PostgreSQL + restore ke instance bersih berhasil dan seluruh rekonsiliasi saldo cocok 100%.
