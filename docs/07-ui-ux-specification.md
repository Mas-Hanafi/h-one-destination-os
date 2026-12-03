# 07 — UI/UX Specification

**Dokumen:** Design System, Prinsip UX Lapangan & Alur Layar 4 Aplikasi  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Filosofi Desain: Tactile Neumorphism (Soft UI) + Kejelasan Operasional

Seluruh antarmuka **H One Destination OS** menggunakan gaya visual **Soft Neumorphism (Tactile Soft UI)** yang bersih, modern, dan terasa fisik (*extruded / embossed* untuk kartu & tombol, *inset* untuk input, keypad, dan status tray) di atas kanvas *cool soft slate* `#E8EEF3`.

Untuk menjamin **aksesibilitas WCAG & keterbacaan lapangan**, kita menerapkan 3 aturan ketat (*Neumorphism Guardrails*):
1. **Paired Dual Shadows + Subtle Crisp Edge:** Setiap permukaan terangkat memakai bayangan ganda lembut (cahaya atas-kiri `#FFFFFF` + bayangan bawah-kanan `#C5D0DC`) ditambah garis tipis `1px solid rgba(255,255,255,0.72)` agar batas komponen tetap tajam di layar murah maupun monitor kasir.
2. **Kontras Teks Tinggi:** Teks utama wajib `#0F172A` (rasio > 12:1 terhadap kanvas `#E8EEF3`), aksen aksi utama **Ocean Teal** `#0D6E6E` dengan teks putih bersih.
3. **Outdoor Sunlight Override pada Gate Scanner:** Layar idle Gate Scanner tetap memakai frame Neumorphism lembut, namun **full-screen overlay hasil scan** (`MASUK / DITOLAK / ROMBONGAN`) menggunakan warna solid kontras tinggi (WCAG AAA) agar terbaca jelas di bawah terik matahari pantai/taman hiburan.

### Design Tokens Utama (`packages/ui`)
- **Neumorphic Canvas & Surface:** Base `#E8EEF3` · Elevated Surface `#ECF1F6` · Pressed/Inset Well `#DFE7EE`
- **Neumorphic Shadows:**
  - `raised`: `8px 8px 16px #C5D0DC, -8px -8px 16px #FFFFFF`
  - `raisedSm`: `4px 4px 10px #C5D0DC, -4px -4px 10px #FFFFFF`
  - `inset`: `inset 5px 5px 10px #C5D0DC, inset -5px -5px 10px #FFFFFF`
  - `insetSm`: `inset 3px 3px 6px #C5D0DC, inset -3px -3px 6px #FFFFFF`
- **Brand Primary (Ocean Teal):** `#0D6E6E` (hover `#0A5555`, soft glow `rgba(13, 110, 110, 0.28)`, surface tint `#DCEEEC`)
- **Neutral Ink:** Primary `#0F172A` · Secondary `#475569` · Border Highlight `rgba(255, 255, 255, 0.72)`
- **Semantic Status (High-Contrast Outdoor Ready — WCAG AAA untuk Scanner):**
  - `SUCCESS / ADMITTED`: `#15803D` (full-screen flash `#16A34A`, teks putih tebal)
  - `DANGER / REJECTED`: `#B91C1C` (full-screen flash `#DC2626`, teks putih tebal)
  - `WARNING / GROUP CONFIRM / OFFLINE`: `#B45309` (amber `#F59E0B`, teks gelap `#0F172A`)
- **Typography:** `Plus Jakarta Sans` / `Inter` untuk UI; `JetBrains Mono` / tabular numerals (`font-variant-numeric: tabular-nums`) wajib untuk semua harga Rupiah, kuota, dan kode tiket.
- **Lokalisasi & Format:**
  - Bahasa default `id-ID` + switch `en-US` (semua label lewat kamus i18n).
  - Format uang: `Rp 75.000` (tanpa desimal untuk IDR, rata kanan di tabel finansial).
  - Zona waktu mengikuti `destination.timezone` (`WIB / WITA / WIT`).

---

## 2. Spesifikasi 4 Aplikasi

### 2.1 `apps/web-storefront` — Public Online Storefront (Mobile-First)
**Target:** Konversi cepat dalam `< 60 detik` di jaringan 4G seluler tanpa wajib daftar akun.

```text
┌─────────────────────────────────────┐
│ [Logo H One - Theme Park]       [ID | EN]   │
├─────────────────────────────────────┤
│ Pilih Tanggal Kunjungan             │
│ [Hari Ini] [Besok] [Sab 5 Des] [📅] │
│ Status: Tarif Weekend · Kuota Aman  │
├─────────────────────────────────────┤
│ KATEGORI: [Semua] [Terusan] [Masuk] │
│                                     │
│ ┌─────────────────────────────────┐ │
│ │ ★ Paket Terusan Seru            │ │
│ │ Masuk + Sky Coaster + Aqua Splash    │ │
│ │ Rp 75.000 (Sudah termasuk PBJT) │ │
│ │                      [-]  2  [+]│ │
│ └─────────────────────────────────┘ │
│ ┌─────────────────────────────────┐ │
│ │ Tiket Masuk Reguler             │ │
│ │ Akses Gerbang Utama             │ │
│ │ Rp 25.000            [-]  0  [+]│ │
│ └─────────────────────────────────┘ │
├─────────────────────────────────────┤
│ 2 Tiket · Total Rp 150.000 [Lanjut] │
└─────────────────────────────────────┘
```
- **Alur 3 Langkah:** (1) Pilih Tanggal & Tiket → (2) Guest Checkout (Nama, No. WhatsApp, Email opsional, Kode Promo, Checkbox Privacy Notice UU PDP, rincian subtotal + PBJT + biaya admin jika buyer-paid) → (3) Bayar via **DOKU Checkout** → Halaman Tiket QR Instan (tampil QR besar, tombol Download PDF/PNG, status kirim WA/Email).

### 2.2 `apps/pos-terminal` — Walk-in Box Office PWA (Tablet & Desktop Touch-Grid)
**Target:** Transaksi loket selesai dalam `< 10 detik`, 100% berfungsi offline.

```text
┌─────────────────────────────────────────────────────────────┐
│ H One - Theme Park · Loket 1 | Kasir: Budi | [● ONLINE / ⚠ OFFLINE] │
│ Shift #104 (08:00)   | [Tutup Shift (Blind)] [Riwayat/Reprint]│
├───────────────────────────────────┬─────────────────────────┤
│ [Terusan] [Masuk] [Wahana] [Grup] │ KERANJANG (#ORD-0142)   │
│                                   │                         │
│ ┌──────────┐ ┌──────────┐         │ 2x Paket Terusan Seru   │
│ │ Paket    │ │ Tiket    │         │    Rp 150.000           │
│ │ Terusan  │ │ Masuk    │         │ 1x Sky Coaster Satuan      │
│ │ Rp75.000 │ │ Rp25.000 │         │    Rp 20.000            │
│ └──────────┘ └──────────┘         │ ─────────────────────── │
│ ┌──────────┐ ┌──────────┐         │ Subtotal   Rp 170.000   │
│ │ Sky Coaster │ │ Aqua Splash│         │ Termasuk PBJT Rp 15.455 │
│ │ Rp20.000 │ │ Rp25.000 │         │                         │
│ └──────────┘ └──────────┘         │ [TUNAI] [DOKU QRIS]     │
│ ┌──────────┐                      │ [EDC / QRIS STATIS]     │
│ │ Rombongan│ (Mode: Master QR /   │                         │
│ │ >=20 pax │  Pecahan Per-Orang)  │ [  BAYAR & CETAK QR  ]  │
│ └──────────┘                      │                         │
└───────────────────────────────────┴─────────────────────────┘
```
- **Target Sentuh Minimum:** `56x56px` untuk tombol produk dan keypad nominal cepat (`Uang Pas`, `Rp 50rb`, `Rp 100rb`, `Rp 200rb`).
- **Status Offline Jelas:** Banner amber di top bar menampilkan jumlah antrean outbox (`Offline · 4 transaksi belum sinkron · Ed25519 Aktif`), otomatis menonaktifkan tombol *DOKU Dynamic QRIS* saat offline sambil membiarkan *Tunai / EDC / QRIS Statis* tetap aktif penuh.
- **Layar Blind Shift Closing:** Menampilkan input nominal uang fisik (opsional kalkulator pecahan lembar Rp 100rb–Rp 1rb) **tanpa** menampilkan expected cash sistem. Setelah klik *Submit Closing*, muncul ringkasan status *"Menunggu Persetujuan Finance/Manager"*.

### 2.3 `apps/gate-scanner` — Gate & Ride Admission PWA (Mobile/Handheld Outdoor)
**Target:** Terbaca jelas di bawah sinar matahari langsung, bisa dioperasikan 1 tangan, respons `< 100ms` offline.

- **Layar Idle:** Viewfinder kamera penuh (atau indikator *Ready USB Scanner*) + dropdown/badge besar **Pos Tugas Aktif** (mis. `POS: WAHANA SKY COASTER`) + indikator Online/Offline + counter masuk hari ini (`Masuk Hari Ini: 412`).
- **Feedback Hasil Scan (Full-Screen Overlay 1.8 detik, auto-ready):**
  - **HIJAU (ACCEPTED):** Ikon centang raksasa + `MASUK — PAKET TERUSAN` + sisa entitlement lain (`Sisa: Aqua Splash 1x`) + bunyi beep pendek naik.
  - **KUNING (GROUP MASTER):** `ROMBONGAN — SISA 40 / 40 PAX` + tombol besar `[MASUK SEMUA (40)]` dan input angka parsial `[KONFIRMASI PAX]`.
  - **MERAH (REJECTED):** Ikon silang raksasa + alasan tegas dalam huruf kapital (`SUDAH DIGUNAKAN · 10:14 WIB`, `SALAH TANGGAL`, `BUKAN UNTUK WAHANA INI`, `TANDA TANGAN QR TIDAK VALID`, `ANTI-PASSBACK (TUNGGU 5 MENIT)`) + bunyi buzzer ganda.
- **Tombol Darurat Terkunci:** `Override Manual` berada di menu pojok dan **selalu memunculkan modal PIN Supervisor + pilihan Reason Code**.

### 2.4 `apps/web-admin` — Back-Office & Management Console
Navigasi sidebar modular (siap berkembang ke 10 domain tanpa merombak struktur):
1. **Dashboard Hari Ini:** Live revenue (Online vs POS), live visitor count per gerbang/wahana, alert **`OVERBOOKED_REVIEW`** (jika ada), status sinkronisasi perangkat POS/Gate.
2. **Katalog & Harga:** Produk, Paket Terusan + pembobotan alokasi cost center, Kalender Harga Weekday/Weekend/Holiday, Promo.
3. **Kapasitas & Kuota:** Matriks kuota harian per destinasi & per wahana, monitor active holds.
4. **Order, Tiket & Rombongan:** Pencarian order, detail entitlements, tombol Resend WA/Email, Rain-Check Voucher, Void/Refund (ber-PIN), antrean `OVERBOOKED_REVIEW`.
5. **Keuangan & PBJT:** Persetujuan Blind Shift Closing (menampilkan `Expected vs Actual vs Variance`), Rekonsiliasi Settlement DOKU, Buku Besar Cost Center, **Ekspor CSV SPTPD PBJT**.
6. **Perangkat & Keamanan:** Pairing POS/Gate, manajemen `venue_signing_keys` (termasuk tombol *Revoke Key*), Staf & Scoped RBAC, Immutable Audit Log.
7. **Pengaturan Destinasi:** Profil & NPWPD, Tarif PBJT, Kredensial DOKU, Adapter WhatsApp/SMTP, Custom Domain (`tenant_domains`).

---

## 3. Struktur Struk Thermal (58mm / 80mm)

```text
         H ONE - THEME PARK
      NPWPD: P.0.0000000.00.00
    ================================
    ** REPRINT #1 (JIKA CETAK ULANG) **
    Order : #HTP-261203-0142
    Tgl   : 03 Des 2026 10:15 WIB
    Kasir : Budi (Loket 1)
    --------------------------------
    2x Paket Terusan Seru    150.000
    --------------------------------
    TOTAL BAYAR              150.000
    DPP (Penjualan Bersih)   136.364
    PBJT Hiburan (10%)        13.636
    Bayar: TUNAI             150.000
    ================================
           [  QR CODE ED25519  ]
       Kode: HTP-8K4P-92MX (1/2)
     Hak: Gerbang, Sky Coaster, Aqua Splash
       Berlaku: 03 Des 2026
    ================================
    Simpan struk sebagai bukti sah.
```
