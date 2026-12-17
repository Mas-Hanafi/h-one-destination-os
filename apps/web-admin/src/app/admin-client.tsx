'use client';

import { useState } from 'react';
import {
  DEMO_ALL_IN_PRODUCT,
  DEMO_RIDES,
  DEMO_TERUSAN_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  DEMO_ZONES,
  exportSptpdCsv,
  type DemoZoneCode,
} from '@hone/domain';
import { DEMO_SUITE_URLS, formatIdr, readSavedLocale, saveLocale, tUi, type Locale } from '@hone/ui';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');

type AdminTab = 'dashboard' | 'catalog' | 'capacity' | 'overbooked' | 'security';

export function AdminClient() {
  const [locale, setLocaleState] = useState<Locale>(() => readSavedLocale());
  const setLocale = (next: Locale) => { setLocaleState(next); saveLocale(next); };
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [selectedZone, setSelectedZone] = useState<DemoZoneCode>('THRILL');
  const [overbookedResolved, setOverbookedResolved] = useState<'PENDING' | 'APPROVED' | 'REFUNDED'>(
    'PENDING',
  );
  const [loginEmail, setLoginEmail] = useState('owner@h-one-themepark.local');
  const [loginPassword, setLoginPassword] = useState('DemoOwner#2026');
  const [authSession, setAuthSession] = useState<{
    id: string;
    fullName: string;
    roles: string[];
    accessToken: string;
  } | null>(null);
  const [authError, setAuthError] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [shiftApproved, setShiftApproved] = useState(false);
  const [customProducts, setCustomProducts] = useState<Array<{ sku: string; name: string; price: number }>>([]);
  const [newSku, setNewSku] = useState('HTP-RIDE-R31');
  const [newName, setNewName] = useState('Wahana Sky Glider');
  const [newPrice, setNewPrice] = useState('35000');
  const [crudMsg, setCrudMsg] = useState('');
  const [signingKeys, setSigningKeys] = useState<Array<{ keyId: string; status: string; deviceId?: string | null }>>([]);

  const ridesInZone = DEMO_RIDES.filter((r) => r.zoneCode === selectedZone);

  const handleDownloadSptpdCsv = async () => {
    let csvText = '';
    try {
      const res = await fetch(
        `${API_BASE}/orders/sptpd.csv?organizationId=${DEMO_THEME_PARK_IDS.organizationId}`,
      );
      if (res.ok) {
        const fetched = await res.text();
        if (fetched.split('\n').length > 1) csvText = fetched;
      }
    } catch {
      // fallback to demo summary rows when API is offline
    }

    if (!csvText) {
      csvText = exportSptpdCsv([
        {
          businessDate: '2026-12-05',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          destinationName: DEMO_THEME_PARK_IDS.destinationName,
          costCenterCode: 'ZONE-THRILL',
          taxType: 'PBJT_HIBURAN',
          netDppMinor: 21_400_000,
          taxMinor: 2_140_000,
        },
        {
          businessDate: '2026-12-05',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          destinationName: DEMO_THEME_PARK_IDS.destinationName,
          costCenterCode: 'ZONE-AQUA',
          taxType: 'PBJT_HIBURAN',
          netDppMinor: 17_850_000,
          taxMinor: 1_785_000,
        },
        {
          businessDate: '2026-12-05',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          destinationName: DEMO_THEME_PARK_IDS.destinationName,
          costCenterCode: 'ZONE-FAMILY',
          taxType: 'PBJT_HIBURAN',
          netDppMinor: 14_200_000,
          taxMinor: 1_420_000,
        },
        {
          businessDate: '2026-12-05',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          destinationName: DEMO_THEME_PARK_IDS.destinationName,
          costCenterCode: 'ZONE-KIDS',
          taxType: 'PBJT_HIBURAN',
          netDppMinor: 11_150_000,
          taxMinor: 1_115_000,
        },
        {
          businessDate: '2026-12-05',
          npwpd: DEMO_THEME_PARK_IDS.npwpd,
          destinationName: DEMO_THEME_PARK_IDS.destinationName,
          costCenterCode: 'ZONE-ADVENTURE',
          taxType: 'PBJT_HIBURAN',
          netDppMinor: 12_354_545,
          taxMinor: 1_235_455,
        },
      ]);
    }

    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SPTPD-PBJT-H-One-Theme-Park.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <main style={{ minHeight: '100vh', padding: '1.75rem', maxWidth: 1180, margin: '0 auto' }}>
      <div className="neu-well" style={{ padding: '0.45rem 0.65rem', marginBottom: '0.9rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.78rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <a href={DEMO_SUITE_URLS.storefront} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.storefront')}</a>
          <span className="neu-pill" style={{ background: 'var(--hone-primary)', color: '#fff' }}>{tUi(locale, 'nav.admin')}</span>
          <a href={DEMO_SUITE_URLS.pos} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.pos')}</a>
          <a href={DEMO_SUITE_URLS.gate} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.gate')}</a>
        </div>
        <div style={{ display: 'flex', gap: 4 }} role="group" aria-label={tUi(locale, 'common.language')}>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'en-US' ? 800 : 500, color: locale === 'en-US' ? 'var(--hone-primary)' : 'inherit' }} onClick={() => setLocale('en-US')}>EN (US)</button>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'id-ID' ? 800 : 500, color: locale === 'id-ID' ? 'var(--hone-primary)' : 'inherit' }} onClick={() => setLocale('id-ID')}>ID</button>
        </div>
      </div>
      <header
        className="neu-card"
        style={{
          padding: '1.5rem 2rem',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          marginBottom: '1.5rem',
        }}
      >
        <div>
          <span className="neu-pill" style={{ color: 'var(--hone-primary)' }}>
            AGPL-3.0 · Multi-Tenant PostgreSQL RLS · Soft Neumorphism
          </span>
          <h1 style={{ margin: '0.45rem 0 0.15rem', fontSize: '1.55rem' }}>
            H One Destination OS — {tUi(locale, 'admin.title')}
          </h1>
          <p style={{ margin: 0, color: 'var(--hone-muted)', fontSize: '0.9rem' }}>
            {tUi(locale, 'admin.subtitle')} · NPWPD: {DEMO_THEME_PARK_IDS.npwpd}
          </p>
        </div>
        <button className="neu-btn neu-btn-primary" type="button" onClick={handleDownloadSptpdCsv}>
          {locale === 'en-US' ? 'Export SPTPD PBJT CSV' : 'Ekspor CSV SPTPD PBJT'}
        </button>
      </header>

      <nav
        className="neu-well"
        style={{
          padding: '0.45rem',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.5rem',
          marginBottom: '1.5rem',
        }}
      >
        {(
          [
            ['dashboard', 'Ringkasan & PBJT'],
            ['catalog', 'Katalog (30 Wahana & 6 Paket)'],
            ['capacity', 'Kuota 5 Zona'],
            ['overbooked', `OVERBOOKED_REVIEW (${overbookedResolved === 'PENDING' ? 1 : 0})`],
            ['security', 'Auth & Device Pairing'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`neu-btn ${activeTab === id ? 'neu-btn-primary' : ''}`}
            style={{ flex: '1 1 180px', minHeight: 42 }}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeTab === 'dashboard' && (
        <section style={{ display: 'grid', gap: '1.25rem' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
              gap: '1.25rem',
            }}
          >
            {[
              { label: 'Gross Revenue Hari Ini', value: formatIdr(84_650_000), sub: 'Online DOKU + POS Loket' },
              { label: 'Penjualan Bersih (DPP)', value: formatIdr(76_954_545), sub: 'Teralokasi ke 31 Cost Center' },
              { label: 'Liabilitas PBJT Hiburan (10%)', value: formatIdr(7_695_455), sub: 'Siap ekspor CSV SPTPD' },
              { label: 'Validasi Gate & 30 Wahana', value: '1.248 pax', sub: '0 duplicate · Ed25519 verified' },
            ].map((kpi) => (
              <div key={kpi.label} className="neu-card-sm" style={{ padding: '1.25rem 1.4rem' }}>
                <div style={{ fontSize: '0.82rem', color: 'var(--hone-muted)', fontWeight: 600 }}>
                  {kpi.label}
                </div>
                <div
                  className="tabular-nums"
                  style={{ fontSize: '1.45rem', fontWeight: 800, margin: '0.5rem 0 0.25rem' }}
                >
                  {kpi.value}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--hone-muted)' }}>{kpi.sub}</div>
              </div>
            ))}
          </div>

          <div className="neu-card" style={{ padding: '1.5rem' }}>
            <h2 style={{ margin: '0 0 1rem', fontSize: '1.1rem' }}>
              Alokasi Pendapatan Bersih (DPP) per Zona — 30 Wahana &amp; 6 Paket
            </h2>
            <div style={{ display: 'grid', gap: '0.75rem' }}>
              {[
                { code: 'ZONE-THRILL', name: 'Thrill Zone (R01–R06)', dpp: 21_400_000, pbjt: 2_140_000 },
                { code: 'ZONE-AQUA', name: 'Aqua Zone (R07–R12)', dpp: 17_850_000, pbjt: 1_785_000 },
                { code: 'ZONE-FAMILY', name: 'Family Zone (R13–R18)', dpp: 14_200_000, pbjt: 1_420_000 },
                { code: 'ZONE-KIDS', name: 'Kids & Dino Zone (R19–R24)', dpp: 11_150_000, pbjt: 1_115_000 },
                { code: 'ZONE-ADVENTURE', name: 'Adventure & 4D Zone (R25–R30)', dpp: 12_354_545, pbjt: 1_235_455 },
              ].map((cc) => (
                <div
                  key={cc.code}
                  className="neu-well"
                  style={{
                    padding: '0.85rem 1.15rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div>
                    <strong>{cc.code}</strong> · {cc.name}
                  </div>
                  <div className="tabular-nums" style={{ fontSize: '0.9rem' }}>
                    DPP: <strong>{formatIdr(cc.dpp)}</strong> · PBJT: {formatIdr(cc.pbjt)}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1.1rem' }}>
                Rekonsiliasi Blind Shift Closing (Finance Manager)
              </h2>
              <span className="neu-pill" style={{ color: shiftApproved ? '#15803D' : '#B45309' }}>
                {shiftApproved ? 'APPROVED' : 'CLOSED_PENDING_APPROVAL'}
              </span>
            </div>
            <div className="neu-well" style={{ padding: '1rem 1.2rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <strong>Shift #103 · Loket 1 (Kasir Budi)</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--hone-muted)', marginTop: 4 }}>
                  Modal Awal {formatIdr(500_000)} + Penjualan Tunai {formatIdr(4_250_000)} · Non-Tunai {formatIdr(8_900_000)}
                </div>
              </div>
              <div className="tabular-nums" style={{ fontSize: '0.88rem', textAlign: 'right' }}>
                <div>Expected Kas: <strong>{formatIdr(4_750_000)}</strong></div>
                <div>Actual Kas Fisik: <strong>{formatIdr(4_745_000)}</strong></div>
                <div style={{ color: '#B91C1C', fontWeight: 700 }}>Variance: −{formatIdr(5_000)}</div>
              </div>
            </div>
            {!shiftApproved && (
              <div>
                <button
                  type="button"
                  className="neu-btn neu-btn-primary"
                  onClick={async () => {
                    if (authSession) {
                      await fetch(`${API_BASE}/shifts/0199a001-0000-7000-8000-000000000103/approve`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${authSession.accessToken}`,
                        },
                        body: JSON.stringify({ managerUserId: authSession.id }),
                      }).catch(() => {});
                    }
                    setShiftApproved(true);
                  }}
                >
                  Setujui Rekonsiliasi Shift #103
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {activeTab === 'catalog' && (
        <section style={{ display: 'grid', gap: '1.25rem' }}>
          <div className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '0.9rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.12rem' }}>
              1 Paket All-In &amp; 5 Paket Terusan (Semua Alokasi Cost Center = 10.000 bps)
            </h2>
            {[DEMO_ALL_IN_PRODUCT, ...DEMO_TERUSAN_PRODUCTS].map((bundle) => {
              const weekend = bundle.priceRules[0]?.overridePriceMinor ?? bundle.basePriceMinor;
              return (
                <div key={bundle.sku} className="neu-card-sm" style={{ padding: '1rem 1.2rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <span className="neu-pill" style={{ marginRight: 8, color: 'var(--hone-primary)' }}>
                        {bundle.sku}
                      </span>
                      <strong>{bundle.name}</strong>
                    </div>
                    <div className="tabular-nums" style={{ fontWeight: 700, color: 'var(--hone-primary)' }}>
                      Weekday {formatIdr(bundle.basePriceMinor)} · Weekend {formatIdr(weekend)}
                    </div>
                  </div>
                  <div style={{ marginTop: 6, fontSize: '0.82rem', color: 'var(--hone-muted)' }}>
                    {bundle.entitlements.length} Hak Akses · {bundle.bundleComponents?.length ?? 0}{' '}
                    Cost Center teralokasi (10.000 bps · 0 selisih PBJT)
                  </div>
                </div>
              );
            })}
          </div>

          <div className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: '1.12rem' }}>30 Wahana Satuan (5 Zona Tematik)</h2>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {DEMO_ZONES.map((z) => (
                  <button
                    key={z.code}
                    type="button"
                    className={`neu-pill ${selectedZone === z.code ? 'neu-btn-primary' : ''}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => setSelectedZone(z.code)}
                  >
                    {z.name}
                  </button>
                ))}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                gap: '0.85rem',
              }}
            >
              {ridesInZone.map((ride) => (
                <div key={ride.shortCode} className="neu-well" style={{ padding: '0.9rem 1rem' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--hone-primary)' }}>
                    {ride.shortCode} · {ride.costCenterId}
                  </div>
                  <div style={{ fontWeight: 700, margin: '0.2rem 0' }}>{ride.name}</div>
                  <div className="tabular-nums" style={{ fontSize: '0.84rem', color: 'var(--hone-muted)' }}>
                    Satuan: {formatIdr(ride.singleRidePriceMinor)} · Kuota {ride.dailyCapacityDefault}/hari
                  </div>
                </div>
              ))}
              {customProducts.map((cp) => (
                <div key={cp.sku} className="neu-well" style={{ padding: '0.9rem 1rem', borderLeft: '3px solid var(--hone-primary)' }}>
                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--hone-primary)' }}>
                    {cp.sku} · BARU
                  </div>
                  <div style={{ fontWeight: 700, margin: '0.2rem 0' }}>{cp.name}</div>
                  <div className="tabular-nums" style={{ fontSize: '0.84rem', color: 'var(--hone-muted)' }}>
                    Tarif: {formatIdr(cp.price)}
                  </div>
                </div>
              ))}
            </div>

            <div className="neu-card-sm" style={{ padding: '1rem 1.2rem', display: 'grid', gap: '0.75rem' }}>
              <strong style={{ fontSize: '0.95rem' }}>Tambah Produk / Wahana Baru (RBAC: catalog:write)</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.65rem' }}>
                <input className="neu-input" value={newSku} onChange={(e) => setNewSku(e.target.value)} placeholder="SKU" />
                <input className="neu-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={locale === 'id-ID' ? 'Nama Produk/Wahana' : 'Product / Ride Name'} />
                <input className="neu-input" type="number" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} placeholder={locale === 'id-ID' ? 'Harga IDR' : 'Price (IDR)'} />
                <button
                  type="button"
                  className="neu-btn neu-btn-primary"
                  onClick={async () => {
                    const priceNum = Number(newPrice) || 25_000;
                    if (authSession) {
                      const res = await fetch(`${API_BASE}/catalog/products`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${authSession.accessToken}`,
                        },
                        body: JSON.stringify({
                          sku: newSku,
                          name: newName,
                          productType: 'RIDE',
                          basePriceMinor: priceNum,
                        }),
                      }).catch(() => null);
                      setCrudMsg(res?.ok ? `Tersimpan di API (${newSku})` : `Ditambahkan lokal (${newSku})`);
                    } else {
                      setCrudMsg(`Ditambahkan lokal (${newSku}) — login di tab Auth untuk simpan via RBAC API`);
                    }
                    setCustomProducts((prev) => [...prev, { sku: newSku.toUpperCase(), name: newName, price: priceNum }]);
                  }}
                >
                  Simpan Produk
                </button>
              </div>
              {crudMsg && <div style={{ fontSize: '0.82rem', color: 'var(--hone-primary)', fontWeight: 700 }}>{crudMsg}</div>}
            </div>
          </div>
        </section>
      )}

      {activeTab === 'capacity' && (
        <section className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '0.9rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
            Matriks Kuota Harian — Gerbang Utama &amp; 5 Zona (30 Wahana)
          </h2>
          {[
            { scope: 'Gerbang Utama (Total Kawasan H One - Theme Park)', total: 5000, confirmed: 1248, held: 42 },
            ...DEMO_ZONES.map((z, idx) => {
              const zoneRides = DEMO_RIDES.filter((r) => r.zoneCode === z.code);
              const total = zoneRides.reduce((s, r) => s + r.dailyCapacityDefault, 0);
              return {
                scope: `${z.name} (${zoneRides.length} wahana: ${zoneRides[0]!.shortCode}–${zoneRides[zoneRides.length - 1]!.shortCode})`,
                total,
                confirmed: 920 - idx * 85,
                held: 24 - idx * 2,
              };
            }),
          ].map((row) => {
            const remaining = row.total - row.confirmed - row.held;
            return (
              <div key={row.scope} className="neu-well" style={{ padding: '0.95rem 1.2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, gap: 8, flexWrap: 'wrap' }}>
                  <span>{row.scope}</span>
                  <span className="tabular-nums">Sisa {remaining} / {row.total}</span>
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--hone-muted)', marginTop: 4 }}>
                  Confirmed: {row.confirmed} · Active Hold (QRIS 15m / VA 2j): {row.held}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {activeTab === 'overbooked' && (
        <section className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '1rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
            Antrean Eskalasi OVERBOOKED_REVIEW (Late DOKU Webhook)
          </h2>
          <div className="neu-card-sm" style={{ padding: '1.25rem', display: 'grid', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>INV-ORD-20261206-94F0A2</strong> · 1x Paket All-In 30 Wahana ({formatIdr(285_000)})
                <div style={{ fontSize: '0.84rem', color: 'var(--hone-muted)' }}>
                  Pembayaran DOKU SUCCESS masuk 3 menit setelah hold QRIS kedaluwarsa saat kuota 0.
                </div>
              </div>
              <span className="neu-pill" style={{ color: 'var(--hone-primary)' }}>
                Status: {overbookedResolved}
              </span>
            </div>
            {overbookedResolved === 'PENDING' && (
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="neu-btn neu-btn-primary"
                  onClick={() => setOverbookedResolved('APPROVED')}
                >
                  Approve Capacity Override &amp; Terbitkan QR
                </button>
                <button
                  type="button"
                  className="neu-btn"
                  onClick={() => setOverbookedResolved('REFUNDED')}
                >
                  Tolak &amp; Trigger Refund DOKU
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {activeTab === 'security' && (
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.25rem' }}>
          <div className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '0.85rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Track 1 — Login Back-Office (JWT + Scoped RBAC)</h2>
            <input
              className="neu-input"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder={locale === 'id-ID' ? 'Email staf' : 'Staff email'}
            />
            <input
              type="password"
              className="neu-input"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="Password"
            />
            <button
              type="button"
              className="neu-btn neu-btn-primary"
              onClick={async () => {
                setAuthError('');
                try {
                  const res = await fetch(`${API_BASE}/auth/login`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ email: loginEmail, password: loginPassword }),
                  });
                  if (!res.ok) throw new Error('Kredensial ditolak');
                  const data = (await res.json()) as {
                    accessToken: string;
                    user: { id: string; fullName: string; roles: string[] };
                  };
                  setAuthSession({ ...data.user, accessToken: data.accessToken });
                  // Immediately load live venue signing keys
                  const keysRes = await fetch(`${API_BASE}/admission/signing-keys`).catch(() => null);
                  if (keysRes?.ok) {
                    const kd = (await keysRes.json()) as {
                      keys?: Array<{ keyId: string; status: string; deviceId?: string | null }>;
                    };
                    setSigningKeys(kd.keys ?? []);
                  }
                } catch {
                  setAuthError('API lokal (:4000) belum menyala atau kredensial salah.');
                }
              }}
            >
              Masuk Back-Office
            </button>
            {authSession && (
              <div className="neu-well" style={{ padding: '0.85rem', fontSize: '0.85rem', color: 'var(--hone-primary)', fontWeight: 700 }}>
                Login sukses: {authSession.fullName} ({authSession.roles.join(', ')})
              </div>
            )}
            {authError && <div style={{ fontSize: '0.82rem', color: '#B91C1C' }}>{authError}</div>}
          </div>

          <div className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '0.85rem', alignContent: 'start' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Track 2 — Pairing Perangkat POS &amp; Gate (Ed25519)</h2>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--hone-muted)' }}>
              Buat kode pairing sekali pakai (berlaku 15 menit) untuk mendaftarkan perangkat POS Loket
              atau Gate Scanner dan kunci publik Ed25519-nya ke <code>venue_signing_keys</code>.
            </p>
            <button
              type="button"
              className="neu-btn neu-btn-primary"
              onClick={async () => {
                try {
                  const res = await fetch(`${API_BASE}/auth/devices/pairing-code`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      ...(authSession ? { Authorization: `Bearer ${authSession.accessToken}` } : {}),
                    },
                    body: JSON.stringify({}),
                  });
                  if (res.ok) {
                    const data = (await res.json()) as { pairingCode: string };
                    setPairingCode(data.pairingCode);
                    return;
                  }
                } catch {
                  // Offline demo code preview
                }
                setPairingCode(`DEMO-${Math.random().toString(36).slice(2, 6).toUpperCase()}`);
              }}
            >
              Buat Kode Pairing Perangkat
            </button>
            {pairingCode && (
              <div className="neu-well" style={{ padding: '1rem', textAlign: 'center' }}>
                <div style={{ fontSize: '0.78rem', color: 'var(--hone-muted)' }}>Kode Pairing Sekali Pakai</div>
                <div className="tabular-nums" style={{ fontSize: '1.6rem', fontWeight: 900, letterSpacing: '0.12em', color: 'var(--hone-primary)' }}>
                  {pairingCode}
                </div>
              </div>
            )}

            {signingKeys.length > 0 && (
              <div style={{ display: 'grid', gap: '0.5rem', marginTop: 8 }}>
                <strong style={{ fontSize: '0.9rem' }}>Active Venue Signing Keys (Ed25519)</strong>
                {signingKeys.map((k) => (
                  <div
                    key={k.keyId}
                    className="neu-well"
                    style={{ padding: '0.65rem 0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                  >
                    <div style={{ fontSize: '0.82rem' }}>
                      <strong>{k.keyId}</strong> · {k.deviceId ?? 'Server Key'} · <span>{k.status}</span>
                    </div>
                    {k.status === 'ACTIVE' && authSession && (
                      <button
                        type="button"
                        className="neu-pill"
                        style={{ cursor: 'pointer', color: '#B91C1C' }}
                        onClick={async () => {
                          await fetch(`${API_BASE}/admission/signing-keys/${k.keyId}/revoke`, {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${authSession.accessToken}`,
                            },
                            body: JSON.stringify({}),
                          }).catch(() => {});
                          setSigningKeys((prev) =>
                            prev.map((row) => (row.keyId === k.keyId ? { ...row, status: 'REVOKED' } : row)),
                          );
                        }}
                      >
                        Revoke Key
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
