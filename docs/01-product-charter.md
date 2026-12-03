# 01 — Product Charter: H One Destination OS

**Dokumen:** Master Product Charter  
**Produk:** H One — Destination OS  
**Versi:** 1.0 (Baseline Terkunci)  
**Tanggal:** 3 Desember 2026  
**Lisensi Inti:** GNU AGPL-3.0 (100% Open Source Core)  
**Pilot & Referensi Domain:** H One - Theme Park (Indonesia)

---

## 1. Visi & Pernyataan Misi

**Positioning Statement:**  
> **The Open Operating System for Attractions** — satu platform terbuka untuk mengendalikan seluruh proses bisnis, transaksi, akses fisik, dan intelijen operasional destinasi wisata dengan kendali penuh atas data, arsitektur, integrasi, dan deployment.

**Misi Produk:**
1. Menghilangkan ketergantungan pengelola destinasi wisata pada sistem proprietary tertutup (vendor lock-in pada software, payment gateway, maupun hardware gate/POS).
2. Menyatukan seluruh alur kerja destinasi — mulai dari *online storefront*, *walk-in POS loket*, *multi-entitlement QR admission*, *wahana*, *F&B/tenant*, hingga *rekonsiliasi keuangan & pajak daerah PBJT* — dalam satu sumber kebenaran (*single source of truth*).
3. Menjadikan keandalan operasional lapangan (*offline-first POS & gate*, anti-fraud kasir/gerbang, anti-overselling) sebagai standar bawaan yang bisa diaudit secara terbuka oleh siapa saja.

---

## 2. Identitas & Batasan Produk

**H One Destination OS ADALAH:**
- Sistem operasi vertikal (*Vertical SaaS*) multi-tenant untuk pengelola destinasi wisata dan tempat rekreasi.
- **100% Native & Independen:** Seluruh modul (Ticketing, POS Loket, Admission, Operations, F&B/Retail, CRM, Finance & BI) dibangun native di dalam repositori `h-one-destination-os` tanpa ketergantungan runtime pada produk lain (termasuk `h-one-pos` atau `HOne Spend`), dengan tetap membuka webhook/API terbuka bagi sistem eksternal.
- **Self-Hostable & Cloud-Ready:** Dapat dijalankan mandiri via Docker Compose oleh destinasi/enterprise maupun sebagai Managed Cloud SaaS multi-tenant.

**H One Destination OS BUKAN:**
- Sekadar aplikasi *ticketing* online sederhana atau *QR scanner* lepas.
- *Marketplace* OTA publik (seperti Traveloka/Tiket.com) — meski di masa depan dapat terhubung ke OTA lewat API/reseller channel.
- *Full Accounting ERP* di tahap awal (Phase 4 fokus pada transaksi, settlement DOKU, rekonsiliasi kas, buku besar pendapatan & pajak PBJT/SPTPD; akuntansi general ledger penuh dapat terintegrasi di fase lanjutan).

---

## 3. Target Pasar & Strategi Pilot

### 3.1 Segmen Awal (Initial ICP — Phase 0–8)
- **Fokus Jenis Destinasi Pertama:** Theme Park, Waterpark, dan Recreation Attractions (ekspansi ke Zoo, Aquarium, Museum, Adventure Park, dan FEC setelah MVP teruji).
- **Profil Pelanggan Ideal (Independent & Mid-Market Operators — Indonesia):**
  - Mengoperasikan 1 hingga beberapa destinasi/wahana.
  - Memiliki penjualan tiket online & walk-in (lebih dari satu titik loket/wahana).
  - Menjual kombinasi tiket masuk, tiket wahana satuan (*pay-per-ride*), paket terusan (*bundling*), dan tiket rombongan/travel agent.
  - Memiliki outlet F&B, retail, parkir, atau tenant di dalam kawasan.
  - Wajib patuh pelaporan **PBJT Jasa Kesenian dan Hiburan (UU HKPD No. 1/2022)** ke Bapenda setempat.

### 3.2 Pilot Charter: H One - Theme Park
- **Peran H One - Theme Park:** Sumber observasi workflow riil (tiket masuk + wahana berbayar satuan + paket terusan + rombongan bus/sekolah + outlet F&B/tenant + kondisi sinyal kawasan pantai/wisata) dan kandidat **Pilot #1** dengan persetujuan pengelola.
- **Manfaat Strategis:** Seluruh arsitektur MVP (multi-entitlement QR, offline Ed25519 POS→Gate, DOKU, PBJT, blind shift closing) divalidasi langsung terhadap dinamika operasional nyata sebelum dipasarkan luas.

---

## 4. Model Lisensi Open Source & Monetisasi

### 4.1 Kebijakan Lisensi (AGPL-3.0)
- **100% Core Open Source di bawah GNU AGPL-3.0:** Tidak ada fitur operasional inti yang disembunyikan ke repositori tertutup (*no crippled open-core*). AGPL-3.0 melindungi proyek dari vendor yang mem-fork kode untuk menjual SaaS tertutup tanpa mengembalikan perbaikan ke komunitas.
- **Clean-Room IP & SBOM Policy:**
  - Seluruh kode ditulis bersih (*clean-room*).
  - **Dilarang** menyalin kode dari proyek dengan *additional terms* pembatas SaaS (khususnya `pretix` dan `Hi.Events`).
  - Setiap dependency NPM/Docker wajib berlisensi kompatibel (MIT, Apache-2.0, BSD, ISC, PostgreSQL License) dan tercatat dalam SBOM otomatis pada pipeline CI.

### 4.2 Model Bisnis & Monetisasi
| Tier | Cakupan | Target |
|---|---|---|
| **Community (Free / Self-Hosted)** | Source code penuh AGPL-3.0, Docker Compose, dokumentasi & API terbuka | Developer, destinasi mandiri dengan tim IT |
| **Managed Cloud SaaS** | Hosting terkelola, auto-backup, monitoring, custom domain SSL, auto-upgrade | Operator independen & mid-market |
| **Professional Services** | Implementasi lapangan, integrasi hardware (printer/turnstile/RFID), migrasi data, pelatihan staf | Destinasi pilot & operator baru |
| **Enterprise** | Dedicated DB/cluster, SLA 99.9%, Local Venue-Edge appliance support, SSO/Keycloak, kustomisasi ERP/Bapenda | Grup destinasi multi-properti & BUMN/BUMD wisata |

---

## 5. Kepatuhan Hukum & Tata Kelola Data

1. **UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi (UU PDP):**
   - Minimisasi data pribadi pada *Guest Checkout* (hanya nama, nomor WhatsApp/email, dan riwayat transaksi yang relevan).
   - *Privacy notice* eksplisit & dasar pemrosesan saat checkout.
   - Tidak pernah menyematkan PII mentah ke dalam payload QR tiket.
   - Kebijakan retensi data, anonimisasi/penghapusan atas permintaan, kontrol akses berbasis tenant (PostgreSQL RLS), dan SOP respons insiden.
2. **UU No. 1 Tahun 2022 (HKPD) — PBJT:**
   - Pemisahan transparan antara **Penjualan Bersih (DPP)** dan **Liabilitas PBJT** (Hiburan / F&B) per konfigurasi Pemda.
   - Pencantuman identitas **NPWPD** di struk thermal/digital dan ekspor CSV siap lapor **SPTPD**.
3. **Integritas Keuangan & Anti-Fraud:**
   - Transaksi finansial & audit trail bersifat *append-only* (tidak pernah dihapus secara fisik).

---

## 6. Indikator Keberhasilan (Success Metrics)

Baseline aktual akan diukur terlebih dahulu saat observasi operasional pilot (tanpa mengarang target persentase sebelum data baseline ada):

| Kategori | Indikator | Cara Pengukuran |
|---|---|---|
| **Reliability** | Ticketing issuance reliability | `%` pembayaran terverifikasi DOKU yang menghasilkan tiket valid tanpa duplikasi |
| **Admission** | Kecepatan & akurasi validasi gate | Latensi scan (`p95 < 300ms` online, `< 100ms` offline) & `0` *duplicate admission* online |
| **Capacity** | Akurasi kapasitas & kuota | `0` kasus overselling akibat race condition pada transaksi serentak |
| **Finance** | Rekonsiliasi harian & DOKU | `0` selisih tak terlacak antara POS, Storefront, Settlement DOKU, dan Buku Besar PBJT |
| **Offline** | Kontinuitas saat internet putus | POS Loket tetap mencetak tiket Ed25519 & Gate tetap memvalidasi 100% tanpa henti |
| **Security** | Isolasi multi-tenant | `100%` lulus automated cross-tenant penetration & RLS test suite |

---

## 7. Pengendalian Risiko Utama

1. **Feature Creep:** Dibatasi ketat melalui pemisahan 10 domain ke dalam fase bertahap; Phase 4 MVP hanya mengunci 4 workflow inti + anti-fraud + DOKU + PBJT + offline Ed25519.
2. **Kompetisi Lokal yang Sudah Mapan:** Menang bukan lewat jumlah menu, melainkan lewat keterbukaan teknologi, kepemilikan data, arsitektur offline Ed25519, kepatuhan PBJT/bundle cost-center, dan tidak ada vendor lock-in.
3. **Kegagalan Operasional Lapangan:** Keandalan transaksi, konsistensi stok, dan validasi tiket diprioritaskan di atas fitur kosmetik atau AI dashboard.
