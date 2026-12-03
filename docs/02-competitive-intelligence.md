# 02 — Competitive Intelligence & Open Source Landscape

**Dokumen:** Analisis Kompetitor & Audit Lisensi Open Source  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Ringkasan Eksekutif

Pasar perangkat lunak destinasi wisata **bukan pasar kosong**. Di tingkat global terdapat pemain mapan seperti **ROLLER**, **accesso**, **Aluvii**, dan **Attractions.io**. Di pasar Indonesia sendiri sudah beroperasi beberapa penyedia spesialis seperti **Liburania Business**, **Goers GEM**, **Agathis Ticketing Engine**, **Xpress Ticket**, dan **HI-POS**.

Kesimpulan strategis utama:
- Kita **tidak bisa bersaing** hanya dengan menawarkan tiket online, QR scanner, POS kasir, atau dashboard penjualan standar.
- Celah pasar yang belum terisi secara meyakinkan adalah **platform Destination OS yang 100% Open Source (AGPL-3.0), self-hostable maupun managed cloud, modular, memiliki kepemilikan data penuh, offline-first POS→Gate terverifikasi kriptografi (Ed25519), serta built-in PBJT Indonesia + alokasi pendapatan bundling per cost center**.

---

## 2. Benchmark Kompetitor Internasional

| Kompetitor | Segmen Utama | Kekuatan Inti | Pelajaran untuk H One |
|---|---|---|---|
| **ROLLER** | Theme park, trampoline park, FEC, waterpark | Benchmark terbaik untuk alur booking, kapasitas/resource, POS, wristband, membership, multi-venue, dan dokumentasi API modern | Jadikan standar UX alur booking, resource allocation, dan kebersihan desain REST API |
| **accesso** | Theme park enterprise global (1.100+ venue) | Virtual queue (LoQueue), distribusi B2B luas, F&B, retail, digital waiver, payments & analytics | Bukti bahwa operasional wahana, antrean, dan distribusi B2B menjadi sumber nilai enterprise jangka panjang |
| **Aluvii** | Waterpark & recreation attractions | Ticketing waterpark, reservasi cabana, RFID cashless wristband, staffing, inventory, dan ekosistem hardware terpadu | Hardware compatibility (printer, RFID, jaringan kabel/LAN edge) wajib dirancang lewat Hardware Abstraction Layer sejak awal |
| **Attractions.io** | Guest experience & mobile park app (200+ venue) | Guest profile, live wait times, peta interaktif/wayfinding, mobile ordering, rekomendasi AI | Pengalaman pengunjung (*Guest Experience*) adalah diferensiator fase ekspansi (Phase 6–7) di atas data operasional yang solid |

---

## 3. Pemetaan Kompetitor Lokal Indonesia

| Kompetitor | Kekuatan Produk yang Terpetakan | Batasan / Celah Strategis |
|---|---|---|
| **Liburania Business** | Cakupan modul sangat luas: ticketing, tenant, F&B, retail, hotel, event, accounting, HR, warehouse | Proprietary / ekosistem tertutup; kustomisasi & integrasi bergantung pada vendor |
| **Goers GEM** | End-to-end ticketing, booking, gate validation, POS, reporting, settlement, serta jaringan distribusi/marketplace | Model komersial/proprietary tertutup; operator terikat pada platform & struktur fee vendor |
| **Agathis Ticketing Engine** | Online/offline sales, access gate, B2B sales, capacity, venue booking, analytics, validasi saat jaringan terganggu | Proprietary; bukan platform open-source yang bisa diaudit atau di-self-host penuh oleh operator |
| **Xpress Ticket** | Ticketing, group tickets, membership, F&B, retail, dan inventory | Tertutup secara kode sumber & arsitektur integrasi |
| **HI-POS** | Kuat di integrasi hardware lokal: POS, gate/turnstile, RFID/NFC, locker, wristband & reporting | Fokus kuat pada paket hardware/software proprietary; potensi lock-in perangkat tinggi |

> **Catatan Verifikasi:** Pemetaan ini disusun dari informasi publik produk masing-masing vendor. Sebelum meluncurkan klaim pemasaran publik, seluruh perbandingan fitur akan diverifikasi ulang melalui demo produk dan wawancara calon pelanggan (*Phase 0 Discovery*).

---

## 4. Audit Ekosistem Open Source & Risiko Lisensi

Kita mengevaluasi proyek open-source ticketing yang ada agar tidak melanggar lisensi maupun mengulang kesalahan arsitektur:

| Proyek OSS | Lisensi Aktual | Risiko / Catatan Penting | Keputusan H One |
|---|---|---|---|
| **pretix** | AGPL-3.0 + *Additional Terms* | *Additional terms* secara eksplisit membatasi penyediaan layanan SaaS komersial atas fungsi inti pretix tanpa izin tertulis | **HINDARI REUSE.** Pelajari konsep teknis offline devices-nya saja secara konseptual; jangan salin kode |
| **Hi.Events** | AGPL-3.0 + *Additional Terms* | Fokus event konser/konferensi (bukan destinasi permanen/wahana) + pembatasan komersial tambahan | **HINDARI REUSE.** Jangan jadikan dependency atau basis kode |
| **Eventyay** | Apache-2.0 | Fokus konferensi/event (FOSSASIA), bukan operasional wahana harian & multi-entitlement destinasi | **REFERENSI SAJA.** Domain model terlalu berbeda |
| **PostgreSQL** | PostgreSQL License | Database relasional enterprise-grade dengan Row-Level Security (RLS) native | **GUNAKAN** sebagai database transaksional utama |
| **NestJS / Next.js / Vite / Drizzle / BullMQ / Dexie.js** | MIT / Apache-2.0 | Kompatibel penuh dengan AGPL-3.0, ekosistem aktif, tanpa pembatasan SaaS | **GUNAKAN** sebagai fondasi stack |
| **Keycloak** | Apache-2.0 | Kuat untuk enterprise SSO/OIDC, namun terlalu berat untuk MVP awal | **EVALUASI FASE LANJUTAN** (Enterprise SSO opsional) |

---

## 5. Matriks Diferensiasi H One Destination OS

| Dimensi | Kompetitor Proprietary Umum | Arah & Keunggulan H One Destination OS |
|---|---|---|
| **Keterbukaan & Kepemilikan Data** | Kode tertutup, database di server vendor, ekspor terbatas | **100% Open Source (AGPL-3.0)**, skema PostgreSQL terbuka, OpenAPI lengkap, bisa *self-host* via Docker |
| **Arsitektur Offline Lapangan** | Umumnya butuh internet stabil untuk cetak loket, atau offline hanya di gate tertentu | **Offline POS Loket → Offline Gate via Ed25519**: tiket yang baru dicetak loket saat internet mati tetap langsung tervalidasi kriptografi di gate offline |
| **Model Tiket & Bundling** | Sering kaku (1 tiket = 1 scan atau bundling tidak memecah revenue per wahana) | **1 QR Multi-Entitlement + Master Group QR** dengan pemecahan alokasi revenue & pajak per komponen wahana/cost center |
| **Kepatuhan Pajak Indonesia (PBJT)** | Sering hanya laporan penjualan bruto; rekonsiliasi Bapenda manual | **Built-in PBJT Tax Engine (UU HKPD No. 1/2022)**: inclusive/exclusive per Pemda, NPWPD di struk, buku besar terpisah & ekspor CSV SPTPD |
| **Anti-Fraud Kasir & Gate** | Sebagian besar masih menampilkan total sistem saat tutup shift | **Blind Shift Closing**, Supervisor PIN override untuk Void/Refund/Reprint (`REPRINT #n`), anti-passback cooldown & audit log immutable |
| **Payment & Hardware Freedom** | Sering terkunci pada 1 payment gateway atau 1 merek mesin/turnstile | **Adapter Layer Modular**: DOKU aktif pertama (siap tambah Xendit/Midtrans), WhatsApp adapter pluggable, Hardware Abstraction Layer lintas merek |
