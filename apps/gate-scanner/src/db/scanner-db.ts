import Dexie, { type Table } from 'dexie';

export interface SyncedVenueSigningKey {
  keyId: string;
  publicKeyEd25519: string;
  status: 'ACTIVE' | 'ROTATED' | 'REVOKED';
}

export interface LocalAdmissionOutboxItem {
  idempotencyKey: string;
  ticketId: string;
  qrToken?: string;
  currentDateYmd?: string;
  attractionCode: string;
  paxCount: number;
  result: string;
  scannedAtIso: string;
  syncStatus: 'PENDING' | 'SYNCED';
}

export class GateScannerDatabase extends Dexie {
  venueSigningKeys!: Table<SyncedVenueSigningKey, string>;
  admissionOutbox!: Table<LocalAdmissionOutboxItem, string>;

  constructor() {
    super('hone_gate_scanner_v1');
    this.version(1).stores({
      venueSigningKeys: 'keyId, status',
      admissionOutbox: 'idempotencyKey, ticketId, attractionCode, syncStatus',
    });
  }
}

export const scannerDb = new GateScannerDatabase();
