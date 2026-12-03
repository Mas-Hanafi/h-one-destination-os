export interface RuntimeEnvConfig {
  nodeEnv: 'development' | 'test' | 'production';
  apiPort: number;
  databaseUrl: string;
  redisUrl: string;
  dokuEnv: 'sandbox' | 'production';
  dokuClientId?: string;
  dokuSecretKey?: string;
  platformBaseDomain: string;
  selfHostedSingleTenantSlug?: string;
}

export const ADAPTIVE_HOLD_TTL_SECONDS = {
  QRIS: 15 * 60,
  E_WALLET: 15 * 60,
  CREDIT_CARD: 15 * 60,
  VIRTUAL_ACCOUNT: 120 * 60,
} as const;
