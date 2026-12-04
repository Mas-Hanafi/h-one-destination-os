/**
 * Production PostgreSQL + Drizzle RLS Repository Functions.
 * Designed to run strictly inside `withTenantContext(db, organizationId, tx)`
 * with row-level `SELECT ... FOR UPDATE` concurrency guarantees.
 */

import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

export interface DrizzleLikeTx {
  execute(query: ReturnType<typeof sql>): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface PgCapacityHoldInput {
  organizationId: string;
  orderId: string;
  capacityInventoryId: string;
  quantity: number;
  ttlSeconds: number;
  now?: Date;
}

export interface PgCapacityHoldResult {
  holdId: string;
  expiresAtIso: string;
}

/**
 * Atomically acquires a capacity hold on PostgreSQL using `SELECT ... FOR UPDATE`.
 * Releases any expired holds on the locked inventory row first to maximize availability.
 */
export async function acquireCapacityHoldPg(
  tx: DrizzleLikeTx,
  input: PgCapacityHoldInput,
): Promise<PgCapacityHoldResult> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  // 1. Lock the inventory row exclusively (prevents concurrent overselling!)
  const locked = await tx.execute(sql`
    SELECT id, total_capacity, held_count, confirmed_count
    FROM capacity_inventories
    WHERE id = ${input.capacityInventoryId}::uuid
    FOR UPDATE
  `);
  const row = locked.rows[0];
  if (!row) {
    throw new Error(`Capacity inventory not found: ${input.capacityInventoryId}`);
  }

  // 2. Release expired holds for this locked inventory row
  const expiredRes = await tx.execute(sql`
    UPDATE capacity_holds
    SET status = 'EXPIRED'
    WHERE capacity_inventory_id = ${input.capacityInventoryId}::uuid
      AND status = 'ACTIVE'
      AND expires_at <= ${nowIso}::timestamptz
    RETURNING quantity
  `);
  const freedQty = expiredRes.rows.reduce((sum, r) => sum + Number(r.quantity ?? 0), 0);

  const totalCapacity = Number(row.total_capacity);
  const currentHeld = Math.max(0, Number(row.held_count) - freedQty);
  const confirmedCount = Number(row.confirmed_count);
  const remaining = totalCapacity - (currentHeld + confirmedCount);

  if (remaining < input.quantity) {
    if (freedQty > 0) {
      await tx.execute(sql`
        UPDATE capacity_inventories
        SET held_count = ${currentHeld}
        WHERE id = ${input.capacityInventoryId}::uuid
      `);
    }
    throw new Error(`Insufficient capacity: requested ${input.quantity}, remaining ${remaining}`);
  }

  const holdId = randomUUID();
  const expiresAtIso = new Date(now.getTime() + input.ttlSeconds * 1000).toISOString();

  await tx.execute(sql`
    UPDATE capacity_inventories
    SET held_count = ${currentHeld + input.quantity}
    WHERE id = ${input.capacityInventoryId}::uuid
  `);

  await tx.execute(sql`
    INSERT INTO capacity_holds (id, organization_id, order_id, capacity_inventory_id, quantity, status, expires_at)
    VALUES (
      ${holdId}::uuid,
      ${input.organizationId}::uuid,
      ${input.orderId}::uuid,
      ${input.capacityInventoryId}::uuid,
      ${input.quantity},
      'ACTIVE',
      ${expiresAtIso}::timestamptz
    )
  `);

  return { holdId, expiresAtIso };
}

/**
 * Confirms an active hold on verified DOKU payment OR safely attempts re-acquisition
 * when a late webhook arrives after expiry. Returns `OVERBOOKED` when quota is exhausted.
 */
export async function confirmHoldOrReacquirePg(
  tx: DrizzleLikeTx,
  holdId: string,
  now = new Date(),
): Promise<{ confirmed: true } | { confirmed: false; reason: 'OVERBOOKED' }> {
  const nowIso = now.toISOString();

  const holdRes = await tx.execute(sql`
    SELECT id, capacity_inventory_id, quantity, status, expires_at
    FROM capacity_holds
    WHERE id = ${holdId}::uuid
    FOR UPDATE
  `);
  const hold = holdRes.rows[0];
  if (!hold) throw new Error(`Capacity hold not found: ${holdId}`);

  if (hold.status === 'CONFIRMED') {
    return { confirmed: true };
  }

  const invId = String(hold.capacity_inventory_id);
  const qty = Number(hold.quantity);

  const invRes = await tx.execute(sql`
    SELECT total_capacity, held_count, confirmed_count
    FROM capacity_inventories
    WHERE id = ${invId}::uuid
    FOR UPDATE
  `);
  const inv = invRes.rows[0]!;

  let totalCapacity = Number(inv.total_capacity);
  let heldCount = Number(inv.held_count);
  let confirmedCount = Number(inv.confirmed_count);
  let holdStatus = String(hold.status);

  const expiresAtMs = new Date(String(hold.expires_at)).getTime();
  if (holdStatus === 'ACTIVE' && expiresAtMs <= now.getTime()) {
    holdStatus = 'EXPIRED';
    heldCount = Math.max(0, heldCount - qty);
    await tx.execute(sql`UPDATE capacity_holds SET status = 'EXPIRED' WHERE id = ${holdId}::uuid`);
    await tx.execute(sql`
      UPDATE capacity_inventories SET held_count = ${heldCount} WHERE id = ${invId}::uuid
    `);
  }

  if (holdStatus === 'ACTIVE') {
    await tx.execute(sql`
      UPDATE capacity_inventories
      SET held_count = GREATEST(0, held_count - ${qty}),
          confirmed_count = confirmed_count + ${qty}
      WHERE id = ${invId}::uuid
    `);
    await tx.execute(sql`UPDATE capacity_holds SET status = 'CONFIRMED' WHERE id = ${holdId}::uuid`);
    return { confirmed: true };
  }

  // Late webhook path: try re-acquiring remaining quota
  const remaining = totalCapacity - (heldCount + confirmedCount);
  if (remaining >= qty) {
    await tx.execute(sql`
      UPDATE capacity_inventories
      SET confirmed_count = confirmed_count + ${qty}
      WHERE id = ${invId}::uuid
    `);
    await tx.execute(sql`UPDATE capacity_holds SET status = 'CONFIRMED' WHERE id = ${holdId}::uuid`);
    return { confirmed: true };
  }

  void nowIso;
  return { confirmed: false, reason: 'OVERBOOKED' };
}

export async function releaseExpiredHoldsPg(tx: DrizzleLikeTx, now = new Date()): Promise<number> {
  const nowIso = now.toISOString();
  const expired = await tx.execute(sql`
    UPDATE capacity_holds
    SET status = 'EXPIRED'
    WHERE status = 'ACTIVE' AND expires_at <= ${nowIso}::timestamptz
    RETURNING capacity_inventory_id, quantity
  `);

  const decrementByInv = new Map<string, number>();
  for (const r of expired.rows) {
    const id = String(r.capacity_inventory_id);
    decrementByInv.set(id, (decrementByInv.get(id) ?? 0) + Number(r.quantity));
  }

  for (const [invId, qty] of decrementByInv.entries()) {
    await tx.execute(sql`
      UPDATE capacity_inventories
      SET held_count = GREATEST(0, held_count - ${qty})
      WHERE id = ${invId}::uuid
    `);
  }

  return expired.rows.length;
}

export async function appendAuditLogPg(
  tx: DrizzleLikeTx,
  input: {
    organizationId: string;
    destinationId?: string | null;
    actorUserId?: string | null;
    supervisorUserId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    reasonCode?: string | null;
    metadataJson?: Record<string, unknown> | null;
  },
): Promise<string> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO audit_logs (
      id, organization_id, destination_id, actor_user_id, supervisor_user_id,
      action, entity_type, entity_id, reason_code, metadata_json
    ) VALUES (
      ${id}::uuid,
      ${input.organizationId}::uuid,
      ${input.destinationId ?? null}::uuid,
      ${input.actorUserId ?? null}::uuid,
      ${input.supervisorUserId ?? null}::uuid,
      ${input.action},
      ${input.entityType},
      ${input.entityId}::uuid,
      ${input.reasonCode ?? null},
      ${input.metadataJson ? JSON.stringify(input.metadataJson) : null}::jsonb
    )
  `);
  return id;
}

export async function upsertVenueSigningKeyPg(
  tx: DrizzleLikeTx,
  input: {
    organizationId: string;
    destinationId: string;
    deviceId?: string | null;
    keyId: string;
    publicKeyEd25519: string;
  },
): Promise<void> {
  const id = randomUUID();
  await tx.execute(sql`
    INSERT INTO venue_signing_keys (
      id, organization_id, destination_id, device_id, key_id, public_key_ed25519, status
    ) VALUES (
      ${id}::uuid,
      ${input.organizationId}::uuid,
      ${input.destinationId}::uuid,
      ${input.deviceId ?? null}::uuid,
      ${input.keyId},
      ${input.publicKeyEd25519},
      'ACTIVE'
    )
    ON CONFLICT (organization_id, key_id)
    DO UPDATE SET public_key_ed25519 = EXCLUDED.public_key_ed25519, status = 'ACTIVE', revoked_at = NULL
  `);
}

export async function revokeVenueSigningKeyPg(
  tx: DrizzleLikeTx,
  organizationId: string,
  keyId: string,
): Promise<boolean> {
  const res = await tx.execute(sql`
    UPDATE venue_signing_keys
    SET status = 'REVOKED', revoked_at = NOW()
    WHERE organization_id = ${organizationId}::uuid AND key_id = ${keyId}
    RETURNING key_id
  `);
  return res.rows.length > 0;
}

export async function insertOfflineOrderIdempotentPg(
  tx: DrizzleLikeTx,
  input: {
    organizationId: string;
    destinationId: string;
    orderNumber: string;
    visitDate: string;
    grossTotalMinor: number;
    netDppTotalMinor: number;
    taxTotalMinor: number;
    idempotencyKey: string;
    offlineCreatedAtIso?: string;
  },
): Promise<{ inserted: boolean; orderId: string }> {
  const orderId = randomUUID();
  const res = await tx.execute(sql`
    INSERT INTO orders (
      id, organization_id, destination_id, order_number, channel, visit_date, status,
      gross_total_minor, net_dpp_total_minor, tax_total_minor, idempotency_key,
      offline_created_at, synced_at
    ) VALUES (
      ${orderId}::uuid,
      ${input.organizationId}::uuid,
      ${input.destinationId}::uuid,
      ${input.orderNumber},
      'POS_WALKIN',
      ${input.visitDate},
      'PAID',
      ${input.grossTotalMinor},
      ${input.netDppTotalMinor},
      ${input.taxTotalMinor},
      ${input.idempotencyKey},
      ${input.offlineCreatedAtIso ?? new Date().toISOString()}::timestamptz,
      NOW()
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING
    RETURNING id
  `);
  return { inserted: res.rows.length > 0, orderId: String(res.rows[0]?.id ?? orderId) };
}

/**
 * Persists an online storefront order + DOKU invoice routing + full JSON snapshot
 * into PostgreSQL (RLS-protected) so serverless invocations & DOKU webhooks remain 100% durable.
 */
export async function persistOnlineOrderPg(
  tx: DrizzleLikeTx,
  input: {
    orderId: string;
    organizationId: string;
    destinationId: string;
    orderNumber: string;
    invoiceNumber: string;
    visitDate: string;
    customerName: string;
    customerEmail?: string;
    customerPhone?: string;
    paymentMethod: string;
    status: string;
    grossTotalMinor: number;
    netDppTotalMinor: number;
    taxTotalMinor: number;
    adminFeeMinor: number;
    discountTotalMinor: number;
    idempotencyKey: string;
    snapshotJson: Record<string, unknown>;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO orders (
      id, organization_id, destination_id, order_number, channel, visit_date,
      guest_name, guest_phone, guest_email, status,
      gross_total_minor, net_dpp_total_minor, tax_total_minor,
      admin_fee_minor, discount_total_minor, idempotency_key
    ) VALUES (
      ${input.orderId}::uuid,
      ${input.organizationId}::uuid,
      ${input.destinationId}::uuid,
      ${input.orderNumber},
      'ONLINE_STOREFRONT',
      ${input.visitDate},
      ${input.customerName},
      ${input.customerPhone ?? null},
      ${input.customerEmail ?? null},
      ${input.status},
      ${input.grossTotalMinor},
      ${input.netDppTotalMinor},
      ${input.taxTotalMinor},
      ${input.adminFeeMinor},
      ${input.discountTotalMinor},
      ${input.idempotencyKey}
    )
    ON CONFLICT (organization_id, idempotency_key) DO NOTHING
  `);

  await tx.execute(sql`
    INSERT INTO payment_invoice_routing (provider, provider_invoice_id, organization_id, order_id)
    VALUES ('DOKU', ${input.invoiceNumber}, ${input.organizationId}::uuid, ${input.orderId}::uuid)
    ON CONFLICT (provider, provider_invoice_id) DO NOTHING
  `);

  const txId = randomUUID();
  await tx.execute(sql`
    INSERT INTO payment_transactions (
      id, organization_id, order_id, provider, method, provider_invoice_id,
      amount_minor, status, raw_webhook_payload_json
    ) VALUES (
      ${txId}::uuid,
      ${input.organizationId}::uuid,
      ${input.orderId}::uuid,
      'DOKU',
      ${input.paymentMethod},
      ${input.invoiceNumber},
      ${input.grossTotalMinor},
      ${input.status === 'PAID' ? 'PAID' : 'PENDING'},
      ${JSON.stringify(input.snapshotJson)}::jsonb
    )
  `);
}

export async function updateOnlineOrderSnapshotPg(
  tx: DrizzleLikeTx,
  input: {
    orderId: string;
    invoiceNumber: string;
    status: string;
    snapshotJson: Record<string, unknown>;
  },
): Promise<void> {
  await tx.execute(sql`
    UPDATE orders
    SET status = ${input.status}
    WHERE id = ${input.orderId}::uuid
  `);

  await tx.execute(sql`
    UPDATE payment_transactions
    SET status = ${input.status === 'PAID' ? 'PAID' : input.status},
        paid_at = CASE WHEN ${input.status} = 'PAID' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
        raw_webhook_payload_json = ${JSON.stringify(input.snapshotJson)}::jsonb
    WHERE order_id = ${input.orderId}::uuid AND provider_invoice_id = ${input.invoiceNumber}
  `);
}

export async function loadOrderSnapshotByOrderIdPg(
  tx: DrizzleLikeTx,
  orderId: string,
  invoiceNumber: string,
): Promise<Record<string, unknown> | null> {
  const res = await tx.execute(sql`
    SELECT raw_webhook_payload_json
    FROM payment_transactions
    WHERE order_id = ${orderId}::uuid AND provider_invoice_id = ${invoiceNumber}
    ORDER BY created_at DESC
    LIMIT 1
  `);
  const payload = res.rows[0]?.raw_webhook_payload_json;
  if (!payload || typeof payload !== 'object') return null;
  return payload as Record<string, unknown>;
}
