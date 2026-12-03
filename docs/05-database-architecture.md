# 05 — Database Architecture (PostgreSQL 16 + Drizzle + RLS)

**Dokumen:** Arsitektur Basis Data, ERD & Kebijakan Multi-Tenant RLS  
**Produk:** H One — Destination OS  
**Tanggal:** 3 Desember 2026

---

## 1. Prinsip Desain Basis Data

1. **PostgreSQL-First & Multi-Tenant via Row-Level Security (RLS):** Seluruh tabel tenant menyimpan kolom wajib `organization_id UUID NOT NULL` dan dilindungi PostgreSQL RLS berbasis session variable `app.current_tenant_id`. Aplikasi runtime menggunakan role database non-superuser (`hone_app`) dengan `FORCE ROW LEVEL SECURITY` agar bahkan query yang lupa `WHERE organization_id = ...` tetap terisolasi di level engine DB.
2. **Integer Monetary Precision:** Semua nilai uang disimpan sebagai `BIGINT` minor unit (`IDR` dalam satuan Rupiah penuh, tanpa `FLOAT`/`DOUBLE`/`NUMERIC` ambigu) disertai `currency_code CHAR(3) DEFAULT 'IDR'`.
3. **Append-Only Financial & Audit Ledgers:** Tabel `payment_transactions`, `ledger_entries`, `admission_events`, dan `audit_logs` bersifat *append-only*. Tidak ada `DELETE` atau `UPDATE` saldo historis; koreksi selalu menggunakan entri pembalik (*reversal/contra entry*).
4. **Concurrency & Idempotency Native:** Menggunakan `UNIQUE (organization_id, idempotency_key)` untuk seluruh mutasi kritis dan `SELECT ... FOR UPDATE` pada baris `capacity_inventories` saat hold/alokasi kuota.
5. **UUIDv7 Primary Keys:** Menggunakan UUIDv7 (time-sortable) untuk menghindari fragmentasi B-Tree sekaligus mencegah enumerasi ID sekuensial.

---

## 2. Entity Relationship Diagram (ERD — MVP Core)

```mermaid
erDiagram
    organizations ||--o{ destinations : owns
    organizations ||--o{ tenant_domains : routes
    organizations ||--o{ users : has
    organizations ||--o{ tax_profiles : defines
    organizations ||--o{ cost_centers : defines

    destinations ||--o{ venues : contains
    destinations ||--o{ devices : registers
    destinations ||--o{ products : sells
    destinations ||--o{ capacity_inventories : tracks
    destinations ||--o{ orders : receives
    destinations ||--o{ shifts : operates

    venues ||--o{ zones : divides
    zones ||--o{ attractions : hosts
    venues ||--o{ outlets : hosts

    products ||--o{ product_bundle_items : composes
    products ||--o{ price_rules : prices
    attractions ||--o{ product_bundle_items : grants
    tax_profiles ||--o{ product_bundle_items : taxes
    cost_centers ||--o{ product_bundle_items : allocates

    orders ||--o{ order_items : contains
    orders ||--o{ capacity_holds : reserves
    orders ||--o{ payment_transactions : paid_by
    orders ||--o{ tickets : issues
    orders ||--o{ ledger_entries : books

    tickets ||--o{ ticket_entitlements : carries
    ticket_entitlements ||--o{ admission_events : consumed_by
    tickets ||--o{ rain_check_vouchers : compensates

    shifts ||--o{ orders : processes
    shifts ||--o{ shift_cash_counts : blind_closes
    devices ||--o{ venue_signing_keys : signs_with
```

---

## 3. Kamus Data Utama (Core Data Dictionary)

### 3.1 Core Platform & Multi-Tenancy
| Tabel | Kolom Kunci & Catatan |
|---|---|
| `organizations` | `id`, `name`, `slug` (unique), `status`, `license_tier`, `default_currency`, `created_at` |
| `tenant_domains` | `id`, `organization_id`, `destination_id`, `hostname` (unique, mis. `tickets.h-one-themepark.example`), `path_slug`, `is_primary`, `verified_at` — *dipakai middleware lookup domain publik (bypass RLS via security-definer function khusus yang hanya mengembalikan `organization_id` & `destination_id`)* |
| `destinations` | `id`, `organization_id`, `name`, `slug`, `timezone`, `npwpd`, `default_tax_profile_id`, `online_admin_fee_mode` (`MERCHANT_ABSORBED` / `BUYER_PAID`), `online_admin_fee_minor`, `doku_config_encrypted`, `whatsapp_config_encrypted` |
| `venues`, `zones`, `attractions`, `outlets` | Hierarki fisik destinasi. `attractions` menyimpan `attraction_type` (`MAIN_GATE`, `RIDE`, `AQUA_SPLASH`, `SHOW`), `anti_passback_minutes`, `daily_capacity_default`. |
| `users` | `id`, `organization_id`, `email` (unique per org), `password_hash` (`argon2id`), `pin_hash` (`scrypt`, opsional untuk staf lapangan & supervisor), `full_name`, `is_active` |
| `role_assignments` | `id`, `organization_id`, `user_id`, `role_code`, `destination_id` (nullable), `venue_id` (nullable), `outlet_id` (nullable) |
| `devices` | `id`, `organization_id`, `destination_id`, `outlet_id`, `device_type` (`POS_TERMINAL`, `GATE_SCANNER`), `name`, `pairing_token_hash`, `assigned_attraction_id`, `status`, `last_seen_at` |
| `venue_signing_keys` | `id`, `organization_id`, `destination_id`, `device_id` (nullable = server key), `key_id` (short 8-char kid), `public_key_ed25519` (base64url), `status` (`ACTIVE`, `ROTATED`, `REVOKED`), `valid_from`, `revoked_at` |

### 3.2 Catalog, Pricing & Capacity
| Tabel | Kolom Kunci & Catatan |
|---|---|
| `tax_profiles` | `id`, `organization_id`, `name`, `tax_type` (`PBJT_HIBURAN`, `PBJT_FNB`, `PPN`, `NON_TAX`), `rate_bps` (`1000` = 10%), `mode` (`INCLUSIVE` / `EXCLUSIVE`) |
| `cost_centers` | `id`, `organization_id`, `destination_id`, `code`, `name` (mis. `CC-GATE`, `CC-COASTER`, `CC-SPLASH`) |
| `products` | `id`, `organization_id`, `destination_id`, `sku`, `name`, `product_type` (`ENTRANCE`, `RIDE`, `BUNDLE`, `GROUP`, `ADDON`), `ticket_mode_default` (`INDIVIDUAL` / `GROUP_MASTER`), `base_price_minor`, `tax_profile_id`, `cost_center_id`, `min_qty`, `max_qty`, `is_online_enabled`, `is_pos_enabled`, `is_active` |
| `product_bundle_items` | `id`, `organization_id`, `bundle_product_id`, `attraction_id` (nullable), `child_product_id` (nullable), `allocation_weight_bps` (total wajib = `10000` untuk bundle), `tax_profile_id`, `cost_center_id`, `max_uses` (`-1` = unlimited), `anti_passback_minutes` |
| `price_rules` | `id`, `organization_id`, `product_id`, `rule_type` (`WEEKDAY`, `WEEKEND`, `HOLIDAY`, `DATE_RANGE`), `start_date`, `end_date`, `override_price_minor`, `priority` |
| `promos` | `id`, `organization_id`, `destination_id`, `code`, `discount_type` (`PERCENT_BPS`, `FIXED_MINOR`), `discount_value`, `max_redemptions`, `used_redemptions`, `valid_from`, `valid_until` |
| `capacity_inventories` | `id`, `organization_id`, `destination_id`, `scope_type` (`DESTINATION`, `PRODUCT`, `ATTRACTION`), `scope_id`, `visit_date`, `time_slot_id` (nullable, siap fase berikutnya), `total_capacity`, `held_count`, `confirmed_count`, `UNIQUE(organization_id, scope_type, scope_id, visit_date, COALESCE(time_slot_id, '00000000-0000-0000-0000-000000000000'))` |
| `capacity_holds` | `id`, `organization_id`, `order_id`, `capacity_inventory_id`, `quantity`, `status` (`ACTIVE`, `CONFIRMED`, `RELEASED`, `EXPIRED`), `expires_at` |

### 3.3 Orders, Payments & Multi-Entitlement Tickets
| Tabel | Kolom Kunci & Catatan |
|---|---|
| `orders` | `id`, `organization_id`, `destination_id`, `order_number` (unique per org), `channel` (`ONLINE_STOREFRONT`, `POS_WALKIN`, `B2B_GROUP`), `shift_id` (nullable), `device_id` (nullable), `visit_date`, `guest_name`, `guest_phone`, `guest_email`, `status` (`PENDING_PAYMENT`, `PAID`, `OVERBOOKED_REVIEW`, `CANCELLED`, `REFUNDED`, `VOIDED`), `gross_total_minor`, `net_dpp_total_minor`, `tax_total_minor`, `admin_fee_minor`, `discount_total_minor`, `currency_code`, `idempotency_key`, `offline_created_at`, `synced_at` |
| `order_items` | `id`, `organization_id`, `order_id`, `product_id`, `quantity`, `unit_price_minor`, `discount_minor`, `gross_minor`, `net_dpp_minor`, `tax_minor`, `tax_profile_snapshot_json` |
| `payment_transactions` | `id`, `organization_id`, `order_id`, `provider` (`DOKU`, `CASH`, `EDC_MANUAL`, `STATIC_QRIS_MANUAL`), `method` (`DOKU_CHECKOUT`, `DOKU_QRIS`, `DOKU_VA`, `CASH`, `EDC`, `STATIC_QRIS`), `provider_invoice_id` (unique per provider), `provider_reference_id`, `amount_minor`, `mdr_fee_minor`, `status` (`PENDING`, `PAID`, `FAILED`, `EXPIRED`, `REFUNDED`), `raw_webhook_payload_json`, `paid_at`, `settled_at` |
| `payment_invoice_routing` | **Tabel index lintas-tenant khusus webhook (tanpa PII):** `provider`, `provider_invoice_id` (PK), `organization_id`, `order_id`, `created_at` — memungkinkan DOKU webhook menemukan `organization_id` secara aman sebelum menetapkan `SET LOCAL app.current_tenant_id`! |
| `tickets` | `id`, `organization_id`, `destination_id`, `order_id`, `order_item_id`, `ticket_code` (public human-readable code), `ticket_mode` (`INDIVIDUAL`, `GROUP_MASTER`), `valid_date`, `status` (`ACTIVE`, `PARTIALLY_USED`, `FULLY_USED`, `VOIDED`, `REFUNDED`), `signing_key_id`, `qr_token_signed`, `print_count` (default `0`), `issued_offline` (`BOOLEAN`) |
| `ticket_entitlements` | `id`, `organization_id`, `ticket_id`, `attraction_id`, `max_uses` (`-1` = unlimited), `used_count` (default `0`), `anti_passback_minutes`, `last_admitted_at` |
| `admission_events` | **Append-only:** `id`, `organization_id`, `destination_id`, `ticket_id`, `ticket_entitlement_id`, `attraction_id`, `device_id`, `officer_user_id`, `pax_count` (default `1`, `>1` untuk Group Master), `result` (`ACCEPTED`, `REJECTED_ALREADY_USED`, `REJECTED_EXPIRED`, `REJECTED_WRONG_ATTRACTION`, `REJECTED_INVALID_SIG`, `REJECTED_ANTIPASSBACK`, `ACCEPTED_SUPERVISOR_OVERRIDE`), `supervisor_user_id` (nullable), `override_reason`, `scanned_offline` (`BOOLEAN`), `scanned_at`, `synced_at`, `idempotency_key` |
| `rain_check_vouchers` | `id`, `organization_id`, `destination_id`, `source_ticket_id`, `voucher_code`, `remaining_entitlements_json`, `valid_until`, `issued_by_supervisor_id`, `reason_code`, `redeemed_order_id` |

### 3.4 Shifts, Finance Ledger & Audit
| Tabel | Kolom Kunci & Catatan |
|---|---|
| `shifts` | `id`, `organization_id`, `destination_id`, `outlet_id`, `device_id`, `cashier_user_id`, `status` (`OPEN`, `CLOSED_PENDING_APPROVAL`, `APPROVED`), `opening_float_minor`, `expected_cash_minor` *(disembunyikan dari API kasir sebelum submit blind close!)*, `actual_cash_minor`, `variance_minor`, `opened_at`, `closed_at`, `approved_by_user_id`, `approved_at` |
| `ledger_entries` | **Append-only:** `id`, `organization_id`, `destination_id`, `order_id`, `payment_transaction_id`, `cost_center_id`, `tax_profile_id`, `entry_type` (`NET_REVENUE`, `TAX_PBJT_HIBURAN`, `TAX_PBJT_FNB`, `TAX_PPN`, `PAYMENT_ADMIN_FEE`, `REFUND_REVERSAL`, `VOID_REVERSAL`), `amount_minor` (signed `BIGINT`), `business_date`, `created_at` |
| `audit_logs` | **Append-only:** `id`, `organization_id`, `destination_id`, `actor_user_id`, `supervisor_user_id`, `action` (mis. `ORDER_VOID`, `TICKET_REPRINT`, `GATE_MANUAL_OVERRIDE`, `RAIN_CHECK_ISSUE`, `OVERBOOKED_APPROVE`, `SHIFT_APPROVE`), `entity_type`, `entity_id`, `reason_code`, `before_json`, `after_json`, `ip_address`, `device_id`, `created_at` |

---

## 4. Kebijakan PostgreSQL Row-Level Security (RLS)

### Pola Transaksi Wajib di NestJS + Drizzle
Setiap request API terautentikasi, public storefront request (setelah domain lookup), webhook DOKU (setelah `payment_invoice_routing` lookup), dan BullMQ job **wajib** mengeksekusi query di dalam wrapper `withTenantContext(organizationId, async (tx) => { ... })`:

```sql
-- Di dalam transaksi Drizzle:
SELECT set_config('app.current_tenant_id', $1, true); -- true = LOCAL ke transaksi ini saja!
```

### Contoh Policy Standar (Diterapkan ke Semua Tabel Tenant)
```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_orders ON orders
  USING (organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
```

- Jika `app.current_tenant_id` tidak di-set (kosong), `NULLIF(..., '')` menghasilkan `NULL` dan PostgreSQL **menolak seluruh baris (fail-closed)** — mencegah kebocoran data lintas tenant akibat bug pemrograman.
- Tabel non-PII untuk bootstrapping lookup (`tenant_domains`, `payment_invoice_routing`) diakses hanya lewat fungsi PostgreSQL `SECURITY DEFINER` ber-scope sangat sempit (hanya mengembalikan `organization_id` + `destination_id` / `order_id`).

---

## 5. Aturan Transaksional Kritis

1. **Capacity Acquisition (Anti-Overselling):**
   - Kunci baris `capacity_inventories` dengan `SELECT ... FOR UPDATE` (urut berdasarkan `id` untuk mencegah deadlock saat order punya beberapa produk/wahana).
   - Verifikasi `total_capacity - (held_count + confirmed_count) >= requested_qty`.
   - Increment `held_count` (online) atau `confirmed_count` (POS walk-in lunas) dalam transaksi yang sama.
2. **DOKU Webhook Confirmation (Idempotent & Late-Safe):**
   - Lock `payment_transactions` dengan `SELECT ... FOR UPDATE`.
   - Jika `status = 'PAID'`, langsung kembalikan `200 OK` (idempotent no-op).
   - Cek `capacity_holds`: jika `ACTIVE` → ubah ke `CONFIRMED`, pindahkan `held_count → confirmed_count`, terbitkan tiket + jurnal ledger.
   - Jika `EXPIRED` → coba `re-acquire` kuota dengan `FOR UPDATE`; jika kuota cukup → konfirmasi & terbitkan tiket; jika kuota `0` → ubah `orders.status = 'OVERBOOKED_REVIEW'`, tetap catat `payment_transactions.status = 'PAID'`, dan kirim notifikasi eskalasi admin!
3. **Offline Sync Conflict Handling:**
   - Offline POS order menggunakan `idempotency_key` buatan perangkat (`device_id:local_seq`). Saat sync, jika kapasitas sudah terlampaui karena transaksi offline, order tetap diterima (uang tunai sudah diterima di loket & pengunjung sudah masuk) namun menandai `capacity_warning = true` untuk visibilitas manajemen.
   - Offline Gate admission menggunakan `idempotency_key` (`device_id:ticket_id:entitlement_id:scanned_at_ms`). Jika dua gate offline terpisah menerima QR yang sama saat internet mati, server mencatat keduanya di `admission_events` dan menandai event kedua dengan `conflict_duplicate_offline = true` untuk audit (dan diatasi secara real-time di Phase 5 via Local Venue-Edge Server LAN).
