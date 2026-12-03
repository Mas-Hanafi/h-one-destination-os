import {
  bigint,
  boolean,
  char,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// =============================================================================
// 1. Core Multi-Tenant, Domain Routing & Physical Venue Hierarchy
// =============================================================================

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  slug: varchar('slug', { length: 80 }).notNull().unique(),
  status: varchar('status', { length: 24 }).notNull().default('ACTIVE'),
  licenseTier: varchar('license_tier', { length: 24 }).notNull().default('COMMUNITY'),
  defaultCurrency: char('default_currency', { length: 3 }).notNull().default('IDR'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const destinations = pgTable(
  'destinations',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 80 }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Jakarta'),
    npwpd: varchar('npwpd', { length: 64 }),
    onlineAdminFeeMode: varchar('online_admin_fee_mode', { length: 24 })
      .notNull()
      .default('MERCHANT_ABSORBED'), // MERCHANT_ABSORBED | BUYER_PAID
    onlineAdminFeeMinor: bigint('online_admin_fee_minor', { mode: 'number' })
      .notNull()
      .default(0),
    dokuConfigEncrypted: text('doku_config_encrypted'),
    whatsappConfigEncrypted: text('whatsapp_config_encrypted'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('destinations_org_slug_uq').on(t.organizationId, t.slug)],
);

export const tenantDomains = pgTable('tenant_domains', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  hostname: varchar('hostname', { length: 255 }).notNull().unique(),
  pathSlug: varchar('path_slug', { length: 80 }).notNull(),
  isPrimary: boolean('is_primary').notNull().default(false),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venues = pgTable('venues', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  name: varchar('name', { length: 160 }).notNull(),
  code: varchar('code', { length: 32 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const zones = pgTable('zones', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  venueId: uuid('venue_id')
    .notNull()
    .references(() => venues.id),
  name: varchar('name', { length: 120 }).notNull(),
  code: varchar('code', { length: 32 }).notNull(),
});

export const attractions = pgTable(
  'attractions',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    zoneId: uuid('zone_id').references(() => zones.id),
    shortCode: varchar('short_code', { length: 32 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    attractionType: varchar('attraction_type', { length: 24 }).notNull(), // MAIN_GATE | RIDE | AQUA_SPLASH | SHOW
    antiPassbackMinutes: integer('anti_passback_minutes').notNull().default(0),
    dailyCapacityDefault: integer('daily_capacity_default'),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [uniqueIndex('attractions_dest_code_uq').on(t.destinationId, t.shortCode)],
);

export const outlets = pgTable('outlets', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  venueId: uuid('venue_id').references(() => venues.id),
  code: varchar('code', { length: 32 }).notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  outletType: varchar('outlet_type', { length: 24 }).notNull().default('BOX_OFFICE'), // BOX_OFFICE | FNB | RETAIL
});

// =============================================================================
// 2. Users, Scoped RBAC, Devices & Ed25519 Signing Keys
// =============================================================================

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    email: varchar('email', { length: 160 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    pinHash: text('pin_hash'), // 6-digit scrypt hash for Cashier / Gate Officer / Supervisor PIN override
    fullName: varchar('full_name', { length: 160 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('users_org_email_uq').on(t.organizationId, t.email)],
);

export const roleAssignments = pgTable('role_assignments', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  roleCode: varchar('role_code', { length: 32 }).notNull(),
  destinationId: uuid('destination_id').references(() => destinations.id),
  venueId: uuid('venue_id').references(() => venues.id),
  outletId: uuid('outlet_id').references(() => outlets.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const devices = pgTable('devices', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  outletId: uuid('outlet_id').references(() => outlets.id),
  assignedAttractionId: uuid('assigned_attraction_id').references(() => attractions.id),
  deviceType: varchar('device_type', { length: 24 }).notNull(), // POS_TERMINAL | GATE_SCANNER
  name: varchar('name', { length: 120 }).notNull(),
  pairingCodeHash: text('pairing_code_hash'),
  pairingExpiresAt: timestamp('pairing_expires_at', { withTimezone: true }),
  deviceTokenHash: text('device_token_hash'),
  status: varchar('status', { length: 24 }).notNull().default('PENDING_PAIRING'), // PENDING_PAIRING | ACTIVE | REVOKED
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const venueSigningKeys = pgTable(
  'venue_signing_keys',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    deviceId: uuid('device_id').references(() => devices.id), // null = server signing key
    keyId: varchar('key_id', { length: 16 }).notNull(),
    publicKeyEd25519: text('public_key_ed25519').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'), // ACTIVE | ROTATED | REVOKED
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('venue_signing_keys_org_kid_uq').on(t.organizationId, t.keyId)],
);

// =============================================================================
// 3. Tax Profiles (PBJT), Cost Centers, Catalog, Pricing & Capacity
// =============================================================================

export const taxProfiles = pgTable('tax_profiles', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  name: varchar('name', { length: 120 }).notNull(),
  taxType: varchar('tax_type', { length: 24 }).notNull(), // PBJT_HIBURAN | PBJT_FNB | PPN | NON_TAX
  rateBps: integer('rate_bps').notNull(),
  mode: varchar('mode', { length: 16 }).notNull().default('INCLUSIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const costCenters = pgTable(
  'cost_centers',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    code: varchar('code', { length: 32 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
  },
  (t) => [uniqueIndex('cost_centers_dest_code_uq').on(t.destinationId, t.code)],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    sku: varchar('sku', { length: 48 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    productType: varchar('product_type', { length: 24 }).notNull(), // ENTRANCE | RIDE | BUNDLE | GROUP | ADDON
    ticketModeDefault: varchar('ticket_mode_default', { length: 16 })
      .notNull()
      .default('INDIVIDUAL'),
    basePriceMinor: bigint('base_price_minor', { mode: 'number' }).notNull(),
    taxProfileId: uuid('tax_profile_id')
      .notNull()
      .references(() => taxProfiles.id),
    costCenterId: uuid('cost_center_id')
      .notNull()
      .references(() => costCenters.id),
    minQty: integer('min_qty').notNull().default(1),
    maxQty: integer('max_qty'),
    isOnlineEnabled: boolean('is_online_enabled').notNull().default(true),
    isPosEnabled: boolean('is_pos_enabled').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('products_dest_sku_uq').on(t.destinationId, t.sku)],
);

export const productBundleItems = pgTable('product_bundle_items', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  bundleProductId: uuid('bundle_product_id')
    .notNull()
    .references(() => products.id),
  attractionId: uuid('attraction_id').references(() => attractions.id),
  allocationWeightBps: integer('allocation_weight_bps').notNull(),
  taxProfileId: uuid('tax_profile_id')
    .notNull()
    .references(() => taxProfiles.id),
  costCenterId: uuid('cost_center_id')
    .notNull()
    .references(() => costCenters.id),
  maxUses: integer('max_uses').notNull().default(1),
  antiPassbackMinutes: integer('anti_passback_minutes').notNull().default(0),
});

export const priceRules = pgTable('price_rules', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  ruleType: varchar('rule_type', { length: 24 }).notNull(), // WEEKDAY | WEEKEND | HOLIDAY | DATE_RANGE
  startDate: varchar('start_date', { length: 10 }),
  endDate: varchar('end_date', { length: 10 }),
  overridePriceMinor: bigint('override_price_minor', { mode: 'number' }).notNull(),
  priority: integer('priority').notNull().default(10),
});

export const capacityInventories = pgTable('capacity_inventories', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  scopeType: varchar('scope_type', { length: 24 }).notNull(), // DESTINATION | PRODUCT | ATTRACTION
  scopeId: uuid('scope_id').notNull(),
  visitDate: varchar('visit_date', { length: 10 }).notNull(),
  timeSlotId: uuid('time_slot_id'),
  totalCapacity: integer('total_capacity').notNull(),
  heldCount: integer('held_count').notNull().default(0),
  confirmedCount: integer('confirmed_count').notNull().default(0),
});

// =============================================================================
// 4. Orders, Capacity Holds, DOKU Payments, Tickets & Admissions
// =============================================================================

export const shifts = pgTable('shifts', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  outletId: uuid('outlet_id')
    .notNull()
    .references(() => outlets.id),
  deviceId: uuid('device_id')
    .notNull()
    .references(() => devices.id),
  cashierUserId: uuid('cashier_user_id')
    .notNull()
    .references(() => users.id),
  status: varchar('status', { length: 32 }).notNull().default('OPEN'), // OPEN | CLOSED_PENDING_APPROVAL | APPROVED
  openingFloatMinor: bigint('opening_float_minor', { mode: 'number' }).notNull().default(0),
  expectedCashMinor: bigint('expected_cash_minor', { mode: 'number' }),
  actualCashMinor: bigint('actual_cash_minor', { mode: 'number' }),
  varianceMinor: bigint('variance_minor', { mode: 'number' }),
  openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    orderNumber: varchar('order_number', { length: 48 }).notNull(),
    channel: varchar('channel', { length: 24 }).notNull(),
    shiftId: uuid('shift_id').references(() => shifts.id),
    deviceId: uuid('device_id').references(() => devices.id),
    visitDate: varchar('visit_date', { length: 10 }).notNull(),
    guestName: varchar('guest_name', { length: 160 }),
    guestPhone: varchar('guest_phone', { length: 32 }),
    guestEmail: varchar('guest_email', { length: 160 }),
    status: varchar('status', { length: 24 }).notNull(),
    grossTotalMinor: bigint('gross_total_minor', { mode: 'number' }).notNull(),
    netDppTotalMinor: bigint('net_dpp_total_minor', { mode: 'number' }).notNull(),
    taxTotalMinor: bigint('tax_total_minor', { mode: 'number' }).notNull(),
    adminFeeMinor: bigint('admin_fee_minor', { mode: 'number' }).notNull().default(0),
    discountTotalMinor: bigint('discount_total_minor', { mode: 'number' }).notNull().default(0),
    currencyCode: char('currency_code', { length: 3 }).notNull().default('IDR'),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    offlineCreatedAt: timestamp('offline_created_at', { withTimezone: true }),
    syncedAt: timestamp('synced_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('orders_org_number_uq').on(t.organizationId, t.orderNumber),
    uniqueIndex('orders_org_idempotency_uq').on(t.organizationId, t.idempotencyKey),
  ],
);

export const orderItems = pgTable('order_items', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  productId: uuid('product_id')
    .notNull()
    .references(() => products.id),
  quantity: integer('quantity').notNull(),
  unitPriceMinor: bigint('unit_price_minor', { mode: 'number' }).notNull(),
  discountMinor: bigint('discount_minor', { mode: 'number' }).notNull().default(0),
  grossMinor: bigint('gross_minor', { mode: 'number' }).notNull(),
  netDppMinor: bigint('net_dpp_minor', { mode: 'number' }).notNull(),
  taxMinor: bigint('tax_minor', { mode: 'number' }).notNull(),
  taxProfileSnapshotJson: jsonb('tax_profile_snapshot_json').notNull(),
});

export const capacityHolds = pgTable('capacity_holds', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  capacityInventoryId: uuid('capacity_inventory_id')
    .notNull()
    .references(() => capacityInventories.id),
  quantity: integer('quantity').notNull(),
  status: varchar('status', { length: 16 }).notNull().default('ACTIVE'), // ACTIVE | CONFIRMED | RELEASED | EXPIRED
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const paymentTransactions = pgTable('payment_transactions', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  provider: varchar('provider', { length: 24 }).notNull(), // DOKU | CASH | EDC_MANUAL | STATIC_QRIS_MANUAL
  method: varchar('method', { length: 32 }).notNull(),
  providerInvoiceId: varchar('provider_invoice_id', { length: 128 }).notNull(),
  providerReferenceId: varchar('provider_reference_id', { length: 128 }),
  amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
  mdrFeeMinor: bigint('mdr_fee_minor', { mode: 'number' }).notNull().default(0),
  status: varchar('status', { length: 24 }).notNull().default('PENDING'),
  rawWebhookPayloadJson: jsonb('raw_webhook_payload_json'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentInvoiceRouting = pgTable(
  'payment_invoice_routing',
  {
    provider: varchar('provider', { length: 24 }).notNull(),
    providerInvoiceId: varchar('provider_invoice_id', { length: 128 }).notNull(),
    organizationId: uuid('organization_id').notNull(),
    orderId: uuid('order_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('payment_invoice_routing_pk').on(t.provider, t.providerInvoiceId)],
);

export const tickets = pgTable('tickets', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  orderItemId: uuid('order_item_id').references(() => orderItems.id),
  ticketCode: varchar('ticket_code', { length: 32 }).notNull().unique(),
  ticketMode: varchar('ticket_mode', { length: 16 }).notNull().default('INDIVIDUAL'),
  validDate: varchar('valid_date', { length: 10 }).notNull(),
  status: varchar('status', { length: 24 }).notNull().default('ACTIVE'),
  signingKeyId: varchar('signing_key_id', { length: 16 }).notNull(),
  qrTokenSigned: text('qr_token_signed').notNull(),
  printCount: integer('print_count').notNull().default(0),
  issuedOffline: boolean('issued_offline').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const ticketEntitlements = pgTable('ticket_entitlements', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  ticketId: uuid('ticket_id')
    .notNull()
    .references(() => tickets.id),
  attractionCode: varchar('attraction_code', { length: 32 }).notNull(),
  maxUses: integer('max_uses').notNull().default(1),
  usedCount: integer('used_count').notNull().default(0),
  antiPassbackMinutes: integer('anti_passback_minutes').notNull().default(0),
  lastAdmittedAt: timestamp('last_admitted_at', { withTimezone: true }),
});

export const admissionEvents = pgTable(
  'admission_events',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id),
    destinationId: uuid('destination_id')
      .notNull()
      .references(() => destinations.id),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => tickets.id),
    ticketEntitlementId: uuid('ticket_entitlement_id').references(() => ticketEntitlements.id),
    attractionId: uuid('attraction_id')
      .notNull()
      .references(() => attractions.id),
    deviceId: uuid('device_id').references(() => devices.id),
    officerUserId: uuid('officer_user_id').references(() => users.id),
    paxCount: integer('pax_count').notNull().default(1),
    result: varchar('result', { length: 40 }).notNull(),
    supervisorUserId: uuid('supervisor_user_id').references(() => users.id),
    overrideReason: varchar('override_reason', { length: 160 }),
    scannedOffline: boolean('scanned_offline').notNull().default(false),
    conflictDuplicateOffline: boolean('conflict_duplicate_offline').notNull().default(false),
    scannedAt: timestamp('scanned_at', { withTimezone: true }).notNull(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
  },
  (t) => [uniqueIndex('admission_events_org_idem_uq').on(t.organizationId, t.idempotencyKey)],
);

export const rainCheckVouchers = pgTable('rain_check_vouchers', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  sourceTicketId: uuid('source_ticket_id')
    .notNull()
    .references(() => tickets.id),
  voucherCode: varchar('voucher_code', { length: 32 }).notNull().unique(),
  remainingEntitlementsJson: jsonb('remaining_entitlements_json').notNull(),
  validUntil: varchar('valid_until', { length: 10 }).notNull(),
  issuedBySupervisorId: uuid('issued_by_supervisor_id')
    .notNull()
    .references(() => users.id),
  reasonCode: varchar('reason_code', { length: 64 }).notNull(),
  redeemedOrderId: uuid('redeemed_order_id').references(() => orders.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// =============================================================================
// 5. Append-Only Finance Ledger & Audit Logs
// =============================================================================

export const ledgerEntries = pgTable('ledger_entries', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id')
    .notNull()
    .references(() => destinations.id),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  paymentTransactionId: uuid('payment_transaction_id').references(() => paymentTransactions.id),
  costCenterId: uuid('cost_center_id').references(() => costCenters.id),
  taxProfileId: uuid('tax_profile_id').references(() => taxProfiles.id),
  entryType: varchar('entry_type', { length: 32 }).notNull(), // NET_REVENUE | TAX_PBJT_HIBURAN | TAX_PBJT_FNB | TAX_PPN | PAYMENT_ADMIN_FEE | REFUND_REVERSAL | VOID_REVERSAL
  amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
  businessDate: varchar('business_date', { length: 10 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id),
  destinationId: uuid('destination_id'),
  actorUserId: uuid('actor_user_id'),
  supervisorUserId: uuid('supervisor_user_id'),
  action: varchar('action', { length: 64 }).notNull(),
  entityType: varchar('entity_type', { length: 48 }).notNull(),
  entityId: uuid('entity_id').notNull(),
  reasonCode: varchar('reason_code', { length: 64 }),
  metadataJson: jsonb('metadata_json'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
