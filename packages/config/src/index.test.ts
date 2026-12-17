import assert from 'node:assert/strict';
import test from 'node:test';
import { ADAPTIVE_HOLD_TTL_SECONDS } from './index.ts';

test('ADAPTIVE_HOLD_TTL_SECONDS enforces 15m instant channels and 120m Virtual Account hold', () => {
  assert.equal(ADAPTIVE_HOLD_TTL_SECONDS.QRIS, 900);
  assert.equal(ADAPTIVE_HOLD_TTL_SECONDS.E_WALLET, 900);
  assert.equal(ADAPTIVE_HOLD_TTL_SECONDS.CREDIT_CARD, 900);
  assert.equal(ADAPTIVE_HOLD_TTL_SECONDS.VIRTUAL_ACCOUNT, 7200);
});
