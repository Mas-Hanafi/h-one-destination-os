import Dexie, { type Table } from 'dexie';

export interface LocalOrderOutboxItem {
  idempotencyKey: string;
  orderNumber: string;
  payloadJson: string;
  signedQrTokens: string[];
  syncStatus: 'PENDING' | 'SYNCED' | 'CONFLICT';
  createdAtIso: string;
}

export interface LocalDeviceKeyRecord {
  keyId: string;
  /** Non-extractable WebCrypto Ed25519 CryptoKey stored safely in IndexedDB */
  privateKey: CryptoKey;
  publicKeyB64Url: string;
}

export class PosLocalDatabase extends Dexie {
  orderOutbox!: Table<LocalOrderOutboxItem, string>;
  deviceKeys!: Table<LocalDeviceKeyRecord, string>;

  constructor() {
    super('hone_pos_terminal_v1');
    this.version(1).stores({
      orderOutbox: 'idempotencyKey, syncStatus, createdAtIso',
      deviceKeys: 'keyId',
    });
  }
}

export const posDb = new PosLocalDatabase();
