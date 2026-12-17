import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import '@hone/ui/neumorphism.css';
import { DEMO_SUITE_URLS, formatIdr, readSavedLocale, saveLocale, tUi, type Locale } from '@hone/ui';
import {
  DEMO_ALL_IN_PRODUCT,
  DEMO_ALL_PRODUCTS,
  DEMO_ENTRANCE_PRODUCT,
  DEMO_GROUP_BUS_PRODUCT,
  DEMO_SINGLE_RIDE_PRODUCTS,
  DEMO_TERUSAN_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  DEMO_ZONES,
  generateWebCryptoEd25519KeyPair,
  quoteOrder,
  signQrPayloadWebCrypto,
  type DemoZoneCode,
  type QuoteLineInput,
} from '@hone/domain';
import { posDb, type LocalDeviceKeyRecord } from './db/local-db.ts';

type PosCategoryTab = 'BUNDLES' | 'ENTRANCE_GROUP' | DemoZoneCode;

const API_BASE = (
  ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL ??
    'http://localhost:4000/api/v1') as string
).replace(/\/+$/, '');

interface IssuedReceipt {
  orderNumber: string;
  paymentMethod: string;
  grossMinor: number;
  netDppMinor: number;
  taxMinor: number;
  entitlementCount: number;
  qrToken: string;
  qrDataUrl: string;
  signingKeyId: string;
  printCount: number;
  issuedOffline: boolean;
}

interface PendingSnapQris {
  invoiceNumber: string;
  referenceNo: string;
  amountMinor: number;
  qrContent: string;
  qrImageDataUrl: string;
  provider: string;
  dokuMode: string;
  status: string;
  notice?: string;
}

function PosApp() {
  const [locale, setLocaleState] = useState<Locale>(() => readSavedLocale());
  const setLocale = (next: Locale) => { setLocaleState(next); saveLocale(next); };
  const [isOffline, setIsOffline] = useState(false);
  const [activeTab, setActiveTab] = useState<PosCategoryTab>('BUNDLES');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'DOKU_QRIS' | 'EDC_MANUAL'>('CASH');
  const [outboxCount, setOutboxCount] = useState(0);
  const [syncNote, setSyncNote] = useState('');
  const [deviceKey, setDeviceKey] = useState<LocalDeviceKeyRecord | null>(null);
  const [keySyncStatus, setKeySyncStatus] = useState<'INIT' | 'SYNCED' | 'LOCAL_ONLY'>('INIT');
  const [pendingQris, setPendingQris] = useState<PendingSnapQris | null>(null);
  const [qrisLoading, setQrisLoading] = useState(false);
  const [lastReceipt, setLastReceipt] = useState<IssuedReceipt | null>(null);
  const [copiedMsg, setCopiedMsg] = useState('');
  const [showBlindClose, setShowBlindClose] = useState(false);
  const [countedCash, setCountedCash] = useState('');
  const [blindCloseSubmitted, setBlindCloseSubmitted] = useState(false);

  // Initialize non-extractable WebCrypto Ed25519 device key in IndexedDB & register public key to API
  useEffect(() => {
    let active = true;
    async function initKey() {
      let existing: LocalDeviceKeyRecord | undefined;
      try {
        existing = (await posDb.deviceKeys.toArray())[0];
      } catch {
        existing = undefined;
      }

      let record = existing;
      if (!record) {
        const generated = await generateWebCryptoEd25519KeyPair();
        record = {
          keyId: generated.keyId,
          privateKey: generated.privateKey,
          publicKeyB64Url: generated.publicKeyPem,
        };
        try {
          await posDb.deviceKeys.put(record);
        } catch {
          // Restricted storage fallback
        }
      }

      if (!active) return;
      setDeviceKey(record);

      // Register public key to API venue_signing_keys so Gate Scanners trust offline tickets immediately
      try {
        const res = await fetch(`${API_BASE}/admission/signing-keys`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            organizationId: DEMO_THEME_PARK_IDS.organizationId,
            destinationId: DEMO_THEME_PARK_IDS.destinationId,
            keyId: record.keyId,
            publicKeyPem: record.publicKeyB64Url,
            deviceId: 'pos-loket-01',
          }),
        });
        if (active) setKeySyncStatus(res.ok ? 'SYNCED' : 'LOCAL_ONLY');
      } catch {
        if (active) setKeySyncStatus('LOCAL_ONLY');
      }
    }

    initKey().catch(() => {
      if (active) setKeySyncStatus('LOCAL_ONLY');
    });

    const handleOnline = () => {
      setIsOffline(false);
      void flushPendingOutbox();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      active = false;
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const flushPendingOutbox = async () => {
    try {
      const pending = await posDb.orderOutbox.where('syncStatus').equals('PENDING').toArray();
      if (pending.length === 0) {
        setOutboxCount(0);
        return;
      }
      const res = await fetch(`${API_BASE}/orders/sync-offline-batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: DEMO_THEME_PARK_IDS.organizationId,
          destinationId: DEMO_THEME_PARK_IDS.destinationId,
          orders: pending.map((p) => {
            const q = JSON.parse(p.payloadJson) as {
              visitDate?: string;
              payableTotalMinor?: number;
              netDppTotalMinor?: number;
              taxTotalMinor?: number;
            };
            return {
              idempotencyKey: p.idempotencyKey,
              orderNumber: p.orderNumber,
              visitDate: q.visitDate ?? '2026-12-05',
              grossTotalMinor: q.payableTotalMinor ?? 0,
              netDppTotalMinor: q.netDppTotalMinor ?? 0,
              taxTotalMinor: q.taxTotalMinor ?? 0,
              createdAtIso: p.createdAtIso,
            };
          }),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { syncedKeys: string[] };
        for (const key of data.syncedKeys) {
          await posDb.orderOutbox.update(key, { syncStatus: 'SYNCED' });
        }
        const remaining = await posDb.orderOutbox.where('syncStatus').equals('PENDING').count();
        setOutboxCount(remaining);
        setSyncNote(`Auto-sync sukses (${data.syncedKeys.length} order tersinkron ke API)`);
      }
    } catch {
      setSyncNote('API belum terjangkau — outbox tetap aman di IndexedDB.');
    }
  };

  const visibleItems = useMemo(() => {
    if (activeTab === 'BUNDLES') return [DEMO_ALL_IN_PRODUCT, ...DEMO_TERUSAN_PRODUCTS];
    if (activeTab === 'ENTRANCE_GROUP') return [DEMO_ENTRANCE_PRODUCT, DEMO_GROUP_BUS_PRODUCT];
    return DEMO_SINGLE_RIDE_PRODUCTS.filter((p) => p.zoneCode === activeTab);
  }, [activeTab]);

  const quote = useMemo(() => {
    const items: QuoteLineInput[] = DEMO_ALL_PRODUCTS.filter((p) => (cart[p.id] ?? 0) > 0).map((p) => ({
      productId: p.id,
      productName: p.name,
      quantity: cart[p.id]!,
      basePriceMinor: p.basePriceMinor,
      priceRules: p.priceRules,
      taxProfile: p.taxProfile,
      costCenterId: p.costCenterId,
      bundleComponents: p.bundleComponents,
    }));
    if (items.length === 0) return null;
    return quoteOrder({ visitDate: '2026-12-05', items });
  }, [cart]);

  const addProduct = (productId: string, minQty: number) => {
    setCart((prev) => ({
      ...prev,
      [productId]: (prev[productId] ?? 0) + (prev[productId] ? 1 : minQty),
    }));
  };

  const issueSignedTicket = async (effectiveMethod: 'CASH' | 'DOKU_QRIS' | 'EDC_MANUAL') => {
    if (!quote || !deviceKey) return;
    const firstItem = DEMO_ALL_PRODUCTS.find((p) => (cart[p.id] ?? 0) > 0)!;
    const ticketId = crypto.randomUUID();
    const orderNumber = `HTP-261205-${ticketId.slice(0, 4).toUpperCase()}`;

    // Real WebCrypto Ed25519 cryptographic signature (100% offline capable!)
    const qrToken = await signQrPayloadWebCrypto(
      {
        v: 1,
        tid: ticketId,
        oid: DEMO_THEME_PARK_IDS.organizationId,
        did: DEMO_THEME_PARK_IDS.destinationId,
        kid: deviceKey.keyId,
        d: '2026-12-05',
        m: firstItem.ticketModeDefault === 'GROUP_MASTER' ? 'G' : 'I',
        e: firstItem.entitlements,
        iat: Math.floor(Date.now() / 1000),
      },
      deviceKey.privateKey,
    );

    const qrDataUrl = await QRCode.toDataURL(qrToken, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 220,
    });

    try {
      await posDb.orderOutbox.put({
        idempotencyKey: `pos-loket-1:${ticketId}`,
        orderNumber,
        payloadJson: JSON.stringify(quote),
        signedQrTokens: [qrToken],
        syncStatus: isOffline ? 'PENDING' : 'SYNCED',
        createdAtIso: new Date().toISOString(),
      });
    } catch {
      // Restricted storage fallback
    }

    if (isOffline) setOutboxCount((c) => c + 1);

    setLastReceipt({
      orderNumber,
      paymentMethod: effectiveMethod,
      grossMinor: quote.payableTotalMinor,
      netDppMinor: quote.netDppTotalMinor,
      taxMinor: quote.taxTotalMinor,
      entitlementCount: firstItem.entitlements.length,
      qrToken,
      qrDataUrl,
      signingKeyId: deviceKey.keyId,
      printCount: 1,
      issuedOffline: isOffline,
    });
    setPendingQris(null);
    setCart({});
    setCopiedMsg('');
  };

  const handleCheckout = async () => {
    if (!quote || !deviceKey) return;
    const effectiveMethod = isOffline && paymentMethod === 'DOKU_QRIS' ? 'CASH' : paymentMethod;

    // For online DOKU QRIS: call backend DOKU Direct API SNAP Dynamic QRIS MPM first!
    if (effectiveMethod === 'DOKU_QRIS' && !isOffline) {
      setQrisLoading(true);
      try {
        const invoiceNumber = `POS-QRIS-${Date.now()}`;
        const res = await fetch(`${API_BASE}/orders/pos-dynamic-qris`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            invoiceNumber,
            amountMinor: quote.payableTotalMinor,
            terminalId: 'POS-LOKET-01',
            expiryMinutes: 15,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            invoiceNumber: string;
            referenceNo: string;
            amountMinor: number;
            qrContent: string;
            provider: string;
            dokuMode: string;
            status: string;
            notice?: string;
          };
          const qrImageDataUrl = await QRCode.toDataURL(data.qrContent, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 220,
          });
          setPendingQris({
            ...data,
            qrImageDataUrl,
          });
          setQrisLoading(false);
          return;
        }
      } catch {
        // If API unreachable, fall through to offline/direct issuance
      } finally {
        setQrisLoading(false);
      }
    }

    await issueSignedTicket(effectiveMethod);
  };

  const handleCheckSnapQrisStatus = async () => {
    if (!pendingQris) return;
    try {
      const res = await fetch(`${API_BASE}/orders/pos-qris-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceNumber: pendingQris.invoiceNumber,
          referenceNo: pendingQris.referenceNo,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { status: string };
        setPendingQris((prev) => (prev ? { ...prev, status: data.status } : prev));
        if (data.status === 'PAID') {
          await issueSignedTicket('DOKU_QRIS');
        }
      }
    } catch {
      // Ignore transient query error
    }
  };

  return (
    <main style={{ minHeight: '100vh', padding: '1.25rem', maxWidth: 1240, margin: '0 auto' }}>
      <header
        className="neu-card-sm no-print"
        style={{
          padding: '1rem 1.4rem',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          marginBottom: '1.25rem',
        }}
      >
        <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8, fontSize: '0.75rem', alignItems: 'center' }}>
            <a href={DEMO_SUITE_URLS.storefront} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.storefront')}</a>
            <a href={DEMO_SUITE_URLS.admin} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.admin')}</a>
            <span className="neu-pill" style={{ background: 'var(--hone-primary)', color: '#fff' }}>{tUi(locale, 'nav.pos')}</span>
            <a href={DEMO_SUITE_URLS.gate} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.gate')}</a>
            <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'en-US' ? 800 : 500 }} onClick={() => setLocale('en-US')}>EN (US)</button>
            <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'id-ID' ? 800 : 500 }} onClick={() => setLocale('id-ID')}>ID</button>
          </div>
          <strong style={{ fontSize: '1.08rem' }}>
            {tUi(locale, 'pos.title')} · {DEMO_THEME_PARK_IDS.destinationName}
          </strong>
          <div style={{ fontSize: '0.8rem', color: 'var(--hone-muted)' }}>
            {tUi(locale, 'pos.subtitle')} · Ed25519 Key: <strong>{deviceKey?.keyId ?? '...'}</strong> ({keySyncStatus === 'SYNCED' ? 'API Synced' : 'Offline Local Mode'})
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.65rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="neu-pill"
            onClick={() => {
              const next = !isOffline;
              setIsOffline(next);
              if (next && paymentMethod === 'DOKU_QRIS') setPaymentMethod('CASH');
              if (!next) void flushPendingOutbox();
            }}
            style={{
              cursor: 'pointer',
              color: isOffline ? '#B45309' : 'var(--hone-primary)',
            }}
          >
            {isOffline
              ? `⚠ OFFLINE · Ed25519 Aktif · Outbox ${outboxCount}`
              : `● ONLINE · Outbox ${outboxCount}`}
          </button>
          {outboxCount > 0 && !isOffline && (
            <button
              type="button"
              className="neu-pill"
              style={{ cursor: 'pointer', color: 'var(--hone-primary)' }}
              onClick={() => void flushPendingOutbox()}
            >
              ↻ Sync Outbox ({outboxCount})
            </button>
          )}
          {syncNote && <span style={{ fontSize: '0.75rem', color: 'var(--hone-primary)', fontWeight: 700 }}>{syncNote}</span>}
          <button
            className="neu-btn"
            type="button"
            onClick={() => {
              setShowBlindClose((v) => !v);
              setBlindCloseSubmitted(false);
            }}
          >
            Tutup Shift (Blind)
          </button>
        </div>
      </header>

      {showBlindClose && (
        <section className="neu-card no-print" style={{ padding: '1.25rem', marginBottom: '1.25rem' }}>
          <h2 style={{ margin: '0 0 0.4rem', fontSize: '1.05rem' }}>
            Blind Shift Closing — Anti-Fraud Control
          </h2>
          <p style={{ margin: '0 0 0.85rem', fontSize: '0.85rem', color: 'var(--hone-muted)' }}>
            Hitung uang tunai fisik di laci kasir. Angka expected sistem sengaja disembunyikan dari
            layar kasir dan hanya ditampilkan ke Finance Manager saat rekonsiliasi.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <input
              type="number"
              className="neu-input"
              style={{ maxWidth: 280 }}
              placeholder={locale === 'id-ID' ? 'Masukkan total kas fisik (IDR)' : 'Enter counted physical cash (IDR)'}
              value={countedCash}
              onChange={(e) => setCountedCash(e.target.value)}
            />
            <button
              type="button"
              className="neu-btn neu-btn-primary"
              onClick={() => setBlindCloseSubmitted(true)}
            >
              Submit Hitungan Fisik
            </button>
          </div>
          {blindCloseSubmitted && (
            <div style={{ marginTop: 10, fontSize: '0.85rem', color: 'var(--hone-primary)', fontWeight: 700 }}>
              Shift #104 berstatus CLOSED_PENDING_APPROVAL · Menunggu persetujuan Finance Manager.
            </div>
          )}
        </section>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <section className="neu-card no-print" style={{ padding: '1.25rem', display: 'grid', gap: '1rem', alignContent: 'start' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            <button
              type="button"
              className={`neu-pill ${activeTab === 'BUNDLES' ? 'neu-btn-primary' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setActiveTab('BUNDLES')}
            >
              All-In &amp; Terusan (6)
            </button>
            <button
              type="button"
              className={`neu-pill ${activeTab === 'ENTRANCE_GROUP' ? 'neu-btn-primary' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setActiveTab('ENTRANCE_GROUP')}
            >
              Masuk &amp; Grup
            </button>
            {DEMO_ZONES.map((z) => (
              <button
                key={z.code}
                type="button"
                className={`neu-pill ${activeTab === z.code ? 'neu-btn-primary' : ''}`}
                style={{ cursor: 'pointer' }}
                onClick={() => setActiveTab(z.code)}
              >
                {z.name} (6)
              </button>
            ))}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))',
              gap: '0.85rem',
            }}
          >
            {visibleItems.map((item) => {
              const displayPrice = item.priceRules[0]?.overridePriceMinor ?? item.basePriceMinor;
              return (
                <button
                  key={item.id}
                  type="button"
                  className="neu-btn"
                  onClick={() => addProduct(item.id, item.minQty)}
                  style={{
                    minHeight: 108,
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    padding: '0.9rem',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ fontSize: '0.68rem', color: 'var(--hone-muted)' }}>
                    {item.bundleTier === 'ALL_IN'
                      ? 'ALL-IN · 31 HAK AKSES'
                      : item.bundleTier === 'TERUSAN'
                        ? 'TERUSAN · 7 HAK AKSES'
                        : item.sku}
                  </span>
                  <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{item.name}</span>
                  <span className="tabular-nums" style={{ color: 'var(--hone-primary)', fontWeight: 800 }}>
                    {formatIdr(displayPrice)}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <aside className="neu-card" style={{ padding: '1.25rem', display: 'grid', gap: '1rem', alignContent: 'start' }}>
          <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Keranjang Loket</h2>
            {quote && (
              <button type="button" className="neu-pill" onClick={() => setCart({})} style={{ cursor: 'pointer' }}>
                Reset
              </button>
            )}
          </div>

          <div className="neu-well no-print" style={{ padding: '0.95rem', minHeight: 120, display: 'grid', gap: '0.5rem' }}>
            {!quote ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--hone-muted)' }}>
                Sentuh paket All-In, Paket Terusan, atau salah satu dari 30 wahana satuan di kiri.
              </div>
            ) : (
              <>
                {quote.lines.map((l) => (
                  <div key={l.productId} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem', gap: 8 }}>
                    <span>
                      {l.quantity}x {l.productName}
                    </span>
                    <strong className="tabular-nums">{formatIdr(l.grossAfterDiscountMinor)}</strong>
                  </div>
                ))}
                <hr style={{ border: 0, borderTop: '1px solid rgba(15,23,42,0.1)', margin: '0.25rem 0' }} />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'var(--hone-muted)' }}>
                  <span>DPP / PBJT Hiburan (10%)</span>
                  <span className="tabular-nums">
                    {formatIdr(quote.netDppTotalMinor)} / {formatIdr(quote.taxTotalMinor)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.1rem' }}>
                  <span>Total Bayar</span>
                  <span className="tabular-nums">{formatIdr(quote.payableTotalMinor)}</span>
                </div>
              </>
            )}
          </div>

          <div className="no-print" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.6rem' }}>
            <button
              type="button"
              className={`neu-btn ${paymentMethod === 'CASH' ? 'neu-btn-primary' : ''}`}
              onClick={() => setPaymentMethod('CASH')}
            >
              Tunai
            </button>
            <button
              type="button"
              disabled={isOffline}
              className={`neu-btn ${paymentMethod === 'DOKU_QRIS' ? 'neu-btn-primary' : ''}`}
              onClick={() => setPaymentMethod('DOKU_QRIS')}
            >
              DOKU QRIS
            </button>
            <button
              type="button"
              className={`neu-btn ${paymentMethod === 'EDC_MANUAL' ? 'neu-btn-primary' : ''}`}
              onClick={() => setPaymentMethod('EDC_MANUAL')}
            >
              EDC/Statis
            </button>
          </div>

          <button
            type="button"
            className="neu-btn neu-btn-primary no-print"
            disabled={!quote || !deviceKey || qrisLoading}
            onClick={handleCheckout}
            style={{ width: '100%' }}
          >
            {qrisLoading
              ? 'Membuat QRIS Dinamis DOKU SNAP...'
              : paymentMethod === 'DOKU_QRIS' && !isOffline
                ? 'Tampilkan QRIS Dinamis (DOKU SNAP)'
                : 'Bayar & Cetak Tiket QR Ed25519'}
          </button>

          {pendingQris && (
            <div
              className="neu-card-sm no-print"
              style={{
                padding: '1rem',
                display: 'grid',
                gap: '0.65rem',
                justifyItems: 'center',
                textAlign: 'center',
                borderLeft: '4px solid var(--hone-primary)',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>
                QRIS Dinamis · {pendingQris.provider} ({pendingQris.dokuMode})
              </div>
              <div className="tabular-nums" style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--hone-primary)' }}>
                {formatIdr(pendingQris.amountMinor)}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--hone-muted)' }}>
                Ref: <strong>{pendingQris.referenceNo}</strong> · Status: <strong>{pendingQris.status}</strong>
              </div>
              <img
                src={pendingQris.qrImageDataUrl}
                alt="DOKU SNAP Dynamic QRIS"
                style={{ width: 184, height: 184, borderRadius: 10, background: '#fff', padding: 6 }}
              />
              {pendingQris.notice && (
                <div style={{ fontSize: '0.74rem', color: '#B45309' }}>{pendingQris.notice}</div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', width: '100%' }}>
                <button
                  type="button"
                  className="neu-btn"
                  style={{ minHeight: 38, fontSize: '0.76rem' }}
                  onClick={() => void handleCheckSnapQrisStatus()}
                >
                  Cek Status SNAP
                </button>
                <button
                  type="button"
                  className="neu-btn neu-btn-primary"
                  style={{ minHeight: 38, fontSize: '0.76rem' }}
                  onClick={() => void issueSignedTicket('DOKU_QRIS')}
                >
                  Lunas &amp; Cetak Tiket
                </button>
              </div>
            </div>
          )}

          {lastReceipt && (
            <div
              className="neu-well hone-thermal-receipt"
              style={{
                padding: '1rem',
                fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                fontSize: '0.78rem',
                lineHeight: 1.5,
              }}
            >
              <div style={{ textAlign: 'center', fontWeight: 800 }}>H ONE - THEME PARK</div>
              <div style={{ textAlign: 'center' }}>NPWPD: {DEMO_THEME_PARK_IDS.npwpd}</div>
              {lastReceipt.printCount > 1 && (
                <div style={{ textAlign: 'center', fontWeight: 800, color: '#B91C1C' }}>
                  ** REPRINT #{lastReceipt.printCount - 1} **
                </div>
              )}
              <div>Order : #{lastReceipt.orderNumber}</div>
              <div>Hak   : {lastReceipt.entitlementCount} entitlement(s)</div>
              <div>Key   : {lastReceipt.signingKeyId} ({lastReceipt.issuedOffline ? 'OFFLINE ED25519' : 'ONLINE ED25519'})</div>
              <div>Bayar : {lastReceipt.paymentMethod} · {formatIdr(lastReceipt.grossMinor)}</div>
              <div>DPP   : {formatIdr(lastReceipt.netDppMinor)} · PBJT 10%: {formatIdr(lastReceipt.taxMinor)}</div>

              <div style={{ textAlign: 'center', margin: '0.75rem 0' }}>
                <img
                  src={lastReceipt.qrDataUrl}
                  alt="Tiket QR Ed25519"
                  style={{ width: 170, height: 170, borderRadius: 8, background: '#fff', padding: 6 }}
                />
              </div>

              <div className="no-print" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: 6 }}>
                <button
                  type="button"
                  className="neu-btn neu-btn-primary"
                  style={{ minHeight: 38, fontSize: '0.76rem' }}
                  onClick={() => window.print()}
                >
                  Cetak Thermal 58mm
                </button>
                <button
                  type="button"
                  className="neu-btn"
                  style={{ minHeight: 38, fontSize: '0.76rem' }}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(lastReceipt.qrToken);
                      setCopiedMsg('Token H1T1 disalin — siap ditempel di Gate Scanner!');
                    } catch {
                      setCopiedMsg('Gagal akses clipboard.');
                    }
                  }}
                >
                  Salin Token H1T1
                </button>
              </div>
              <button
                type="button"
                className="neu-btn no-print"
                style={{ width: '100%', marginTop: 6, minHeight: 36, fontSize: '0.76rem' }}
                onClick={() =>
                  setLastReceipt((r) => (r ? { ...r, printCount: r.printCount + 1 } : r))
                }
              >
                Simulasi Reprint (PIN Supervisor)
              </button>
              {copiedMsg && (
                <div className="no-print" style={{ marginTop: 6, color: 'var(--hone-primary)', fontWeight: 700 }}>
                  {copiedMsg}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PosApp />
  </StrictMode>,
);
