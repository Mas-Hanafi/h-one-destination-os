import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_SUITE_URLS, UI_DICTIONARY, formatIdr, tUi } from './index.ts';

test('UI dictionary keeps identical keys across en-US and id-ID', () => {
  const enKeys = Object.keys(UI_DICTIONARY['en-US']).sort();
  const idKeys = Object.keys(UI_DICTIONARY['id-ID']).sort();
  assert.deepEqual(enKeys, idKeys);
  assert.equal(tUi('en-US', 'nav.storefront'), 'Storefront');
  assert.equal(tUi('id-ID', 'sf.tabTerusan'), 'Paket Terusan (5)');
});

test('formatIdr formats Rupiah cleanly and demo suite URLs are HTTPS', () => {
  assert.match(formatIdr(150000, 'en-US'), /150,000/);
  for (const url of Object.values(DEMO_SUITE_URLS)) {
    assert.match(url, /^https:\/\/hone-destination-/);
  }
});
