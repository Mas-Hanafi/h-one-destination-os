'use client';

import { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  DEMO_ALL_ATTRACTIONS,
  DEMO_ALL_IN_PRODUCT,
  DEMO_ALL_PRODUCTS,
  DEMO_ENTRANCE_PRODUCT,
  DEMO_SINGLE_RIDE_PRODUCTS,
  DEMO_TERUSAN_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  DEMO_ZONES,
  quoteOrder,
  resolveUnitPriceMinor,
  type DemoZoneCode,
  type QuoteLineInput,
} from '@hone/domain';
import { DEMO_SUITE_URLS, formatIdr, readSavedLocale, saveLocale, tUi, type Locale } from '@hone/ui';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/+$/, '');

type StorefrontFilter = 'FEATURED' | 'ALL_IN' | 'TERUSAN' | 'ENTRANCE' | 'RIDES';

const ATTRACTION_NAME_BY_CODE = new Map(
  DEMO_ALL_ATTRACTIONS.map((a) => [a.shortCode, a.name]),
);

export function StorefrontClient() {
  const [locale, setLocaleState] = useState<Locale>(() => readSavedLocale());
  const setLocale = (next: Locale) => { setLocaleState(next); saveLocale(next); };
  const [visitDate, setVisitDate] = useState('2026-12-05'); // Weekend
  const [filter, setFilter] = useState<StorefrontFilter>('FEATURED');
  const [rideZone, setRideZone] = useState<DemoZoneCode>('THRILL');
  const [quantities, setQuantities] = useState<Record<string, number>>({
    [DEMO_ALL_IN_PRODUCT.id]: 1,
  });
  const [promoCode, setPromoCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'QRIS' | 'VIRTUAL_ACCOUNT'>('QRIS');
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestWa, setGuestWa] = useState('');
  const [pdpAgreed, setPdpAgreed] = useState(true);
  const [checkoutResult, setCheckoutResult] = useState<{
    orderNumber: string;
    invoiceNumber: string;
    qrPassDataUrl: string;
    apiBacked: boolean;
    dokuCheckoutUrl?: string;
    dokuMode?: 'LIVE_SANDBOX' | 'LIVE_PRODUCTION' | 'LOCAL_SIMULATION';
    dokuNotice?: string;
    emailDelivery?: {
      provider: string;
      status: string;
      to?: string;
      messageId?: string;
      reason?: string;
    };
  } | null>(null);

  const visibleProducts = useMemo(() => {
    if (filter === 'ALL_IN') return [DEMO_ALL_IN_PRODUCT];
    if (filter === 'TERUSAN') return [...DEMO_TERUSAN_PRODUCTS];
    if (filter === 'ENTRANCE') return [DEMO_ENTRANCE_PRODUCT];
    if (filter === 'RIDES') {
      return DEMO_SINGLE_RIDE_PRODUCTS.filter((p) => p.zoneCode === rideZone);
    }
    return [DEMO_ALL_IN_PRODUCT, ...DEMO_TERUSAN_PRODUCTS, DEMO_ENTRANCE_PRODUCT];
  }, [filter, rideZone]);

  const quote = useMemo(() => {
    const items: QuoteLineInput[] = DEMO_ALL_PRODUCTS.filter((p) => (quantities[p.id] ?? 0) > 0).map(
      (p) => ({
        productId: p.id,
        productName: p.name,
        quantity: quantities[p.id]!,
        basePriceMinor: p.basePriceMinor,
        priceRules: p.priceRules,
        taxProfile: p.taxProfile,
        costCenterId: p.costCenterId,
        bundleComponents: p.bundleComponents,
      }),
    );

    if (items.length === 0) return null;

    const normalizedPromo = promoCode.trim().toUpperCase();
    return quoteOrder({
      visitDate,
      items,
      promo:
        normalizedPromo === 'LIBURAN10'
          ? {
              code: 'LIBURAN10',
              discountType: 'PERCENT_BPS',
              discountValue: 1000,
              maxDiscountMinor: 50_000,
              minOrderMinor: 50_000,
            }
          : null,
    });
  }, [visitDate, quantities, promoCode]);

  const updateQty = (id: string, delta: number) => {
    setCheckoutResult(null);
    setQuantities((prev) => ({
      ...prev,
      [id]: Math.max(0, (prev[id] ?? 0) + delta),
    }));
  };

  const handleCreateCheckout = async () => {
    if (!quote) return;
    const selectedItems = DEMO_ALL_PRODUCTS.filter((p) => (quantities[p.id] ?? 0) > 0).map((p) => ({
      productId: p.id,
      quantity: quantities[p.id]!,
    }));

    let orderNumber = `ORD-${visitDate.replace(/-/g, '')}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    let invoiceNumber = `INV-${orderNumber}`;
    let apiBacked = false;
    let dokuCheckoutUrl: string | undefined;
    let dokuMode: 'LIVE_SANDBOX' | 'LIVE_PRODUCTION' | 'LOCAL_SIMULATION' | undefined;
    let dokuNotice: string | undefined;
    let emailDelivery:
      | { provider: string; status: string; to?: string; messageId?: string; reason?: string }
      | undefined;

    try {
      const res = await fetch(`${API_BASE}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: DEMO_THEME_PARK_IDS.organizationId,
          destinationId: DEMO_THEME_PARK_IDS.destinationId,
          visitDate,
          items: selectedItems,
          paymentMethod,
          promoCode: promoCode.trim() || undefined,
          customerName: guestName.trim() || undefined,
          customerEmail: guestEmail.trim() || undefined,
          customerPhone: guestWa.trim() || undefined,
          idempotencyKey: `sf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          orderNumber?: string;
          invoiceNumber?: string;
          dokuCheckoutUrl?: string;
          dokuMode?: 'LIVE_SANDBOX' | 'LIVE_PRODUCTION' | 'LOCAL_SIMULATION';
          dokuNotice?: string;
          emailDelivery?: {
            provider: string;
            status: string;
            to?: string;
            messageId?: string;
            reason?: string;
          };
        };
        if (data.orderNumber) orderNumber = data.orderNumber;
        if (data.invoiceNumber) invoiceNumber = data.invoiceNumber;
        dokuCheckoutUrl = data.dokuCheckoutUrl;
        dokuMode = data.dokuMode;
        dokuNotice = data.dokuNotice;
        emailDelivery = data.emailDelivery;
        apiBacked = true;
      }
    } catch {
      // Offline preview fallback
    }

    const qrPassDataUrl = await QRCode.toDataURL(
      dokuCheckoutUrl ?? `https://${DEMO_THEME_PARK_IDS.hostname}/order/${invoiceNumber}`,
      { errorCorrectionLevel: 'M', margin: 1, width: 220 },
    );
    setCheckoutResult({
      orderNumber,
      invoiceNumber,
      qrPassDataUrl,
      apiBacked,
      dokuCheckoutUrl,
      dokuMode,
      dokuNotice,
      emailDelivery,
    });
  };

  return (
    <main style={{ minHeight: '100vh', padding: '1.5rem 1rem 3rem', maxWidth: 640, margin: '0 auto' }}>
      <div className="neu-well" style={{ padding: '0.45rem 0.65rem', marginBottom: '0.9rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.76rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <span className="neu-pill" style={{ background: 'var(--hone-primary)', color: '#fff' }}>{tUi(locale, 'nav.storefront')}</span>
          <a href={DEMO_SUITE_URLS.admin} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.admin')}</a>
          <a href={DEMO_SUITE_URLS.pos} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.pos')}</a>
          <a href={DEMO_SUITE_URLS.gate} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.gate')}</a>
        </div>
        <div style={{ display: 'flex', gap: 4 }} role="group" aria-label={tUi(locale, 'common.language')}>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'en-US' ? 800 : 500, color: locale === 'en-US' ? 'var(--hone-primary)' : 'inherit' }} onClick={() => setLocale('en-US')}>EN (US)</button>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'id-ID' ? 800 : 500, color: locale === 'id-ID' ? 'var(--hone-primary)' : 'inherit' }} onClick={() => setLocale('id-ID')}>ID</button>
        </div>
      </div>
      <header className="neu-card" style={{ padding: '1.5rem', marginBottom: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span className="neu-pill" style={{ color: 'var(--hone-primary)' }}>
            {locale === 'en-US' ? 'Official Tickets · DOKU Verified' : 'Tiket Resmi · DOKU Verified'}
          </span>
          <span className="neu-pill">{locale === 'en-US' ? '30 Rides · 5 Bundles · 1 All-In' : '30 Wahana · 5 Terusan · 1 All-In'}</span>
        </div>
        <img
          src="/hero-themepark.svg"
          alt="H One Theme Park — 30 Rides Demo"
          style={{ width: '100%', borderRadius: 16, marginTop: '0.85rem', display: 'block' }}
        />
        <h1 style={{ margin: '0.75rem 0 0.25rem', fontSize: '1.5rem' }}>
          {DEMO_THEME_PARK_IDS.destinationName}
        </h1>
        <p style={{ margin: 0, color: 'var(--hone-muted)', fontSize: '0.9rem' }}>
          {tUi(locale, 'sf.subtitle')}
        </p>

        <div style={{ marginTop: '1.1rem' }}>
          <label
            htmlFor="visit-date"
            style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: 6 }}
          >
            {tUi(locale, 'sf.visitDateLabel')}
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', marginBottom: 8 }}>
            <button
              type="button"
              className={`neu-btn ${visitDate === '2026-12-03' ? 'neu-btn-primary' : ''}`}
              onClick={() => setVisitDate('2026-12-03')}
            >
              {tUi(locale, 'sf.weekdayBtn')}
            </button>
            <button
              type="button"
              className={`neu-btn ${visitDate === '2026-12-05' ? 'neu-btn-primary' : ''}`}
              onClick={() => setVisitDate('2026-12-05')}
            >
              {tUi(locale, 'sf.weekendBtn')}
            </button>
          </div>
          <input
            id="visit-date"
            type="date"
            className="neu-input"
            value={visitDate}
            onChange={(e) => setVisitDate(e.target.value)}
          />
        </div>
      </header>

      <nav
        className="neu-well"
        style={{
          padding: '0.4rem',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.45rem',
          marginBottom: '1rem',
        }}
      >
        {(
          [
            ['FEATURED', 'Paket Utama'],
            ['ALL_IN', 'All-In (1)'],
            ['TERUSAN', 'Paket Terusan (5)'],
            ['ENTRANCE', 'Tiket Masuk'],
            ['RIDES', 'Wahana Satuan (30)'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`neu-btn ${filter === id ? 'neu-btn-primary' : ''}`}
            style={{ flex: '1 1 110px', minHeight: 38, fontSize: '0.8rem', padding: '0.4rem 0.6rem' }}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {filter === 'RIDES' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '1rem' }}>
          {DEMO_ZONES.map((z) => (
            <button
              key={z.code}
              type="button"
              className={`neu-pill ${rideZone === z.code ? 'neu-btn-primary' : ''}`}
              style={{ cursor: 'pointer' }}
              onClick={() => setRideZone(z.code)}
            >
              {z.name} (6)
            </button>
          ))}
        </div>
      )}

      <section style={{ display: 'grid', gap: '1rem', marginBottom: '1.25rem' }}>
        {visibleProducts.map((product) => {
          const { unitPriceMinor, appliedRuleType } = resolveUnitPriceMinor(
            product.basePriceMinor,
            visitDate,
            product.priceRules,
          );
          const qty = quantities[product.id] ?? 0;
          const badge =
            product.bundleTier === 'ALL_IN'
              ? '★ BEST VALUE · 1 QR = GERBANG + 30 WAHANA'
              : product.bundleTier === 'TERUSAN'
                ? 'PAKET TERUSAN · 1 QR = GERBANG + 6 WAHANA'
                : product.productType === 'ENTRANCE'
                  ? 'TIKET MASUK REGULER'
                  : 'PAY-PER-RIDE SATUAN';

          const previewEntitlements = product.entitlements.slice(0, 4);
          const extraCount = product.entitlements.length - previewEntitlements.length;

          return (
            <article key={product.id} className="neu-card-sm" style={{ padding: '1.2rem 1.25rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'start' }}>
                <div>
                  <span style={{ fontSize: '0.73rem', fontWeight: 800, color: 'var(--hone-primary)' }}>
                    {badge}
                  </span>
                  <h2 style={{ margin: '0.2rem 0 0.35rem', fontSize: '1.05rem' }}>{product.name}</h2>
                </div>
                <span className="neu-pill" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                  {appliedRuleType === 'WEEKEND' ? 'Tarif Weekend' : 'Tarif Reguler'}
                </span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.85rem' }}>
                {previewEntitlements.map(([code]) => (
                  <span
                    key={code}
                    className="neu-well"
                    style={{ padding: '0.22rem 0.6rem', fontSize: '0.74rem', color: 'var(--hone-muted)' }}
                  >
                    {ATTRACTION_NAME_BY_CODE.get(code) ?? code}
                  </span>
                ))}
                {extraCount > 0 && (
                  <span
                    className="neu-pill"
                    style={{ fontSize: '0.74rem', color: 'var(--hone-primary)' }}
                  >
                    +{extraCount} wahana lainnya
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div className="tabular-nums" style={{ fontWeight: 800, fontSize: '1.15rem' }}>
                    {formatIdr(unitPriceMinor)}
                  </div>
                  <div style={{ fontSize: '0.73rem', color: 'var(--hone-muted)' }}>
                    Termasuk PBJT Hiburan 10%
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                  <button
                    type="button"
                    className="neu-btn"
                    style={{ minWidth: 44, padding: '0.4rem 0.75rem' }}
                    onClick={() => updateQty(product.id, -1)}
                    aria-label={`Kurangi ${product.name}`}
                  >
                    −
                  </button>
                  <span className="tabular-nums" style={{ minWidth: 24, textAlign: 'center', fontWeight: 800 }}>
                    {qty}
                  </span>
                  <button
                    type="button"
                    className="neu-btn neu-btn-primary"
                    style={{ minWidth: 44, padding: '0.4rem 0.75rem' }}
                    onClick={() => updateQty(product.id, 1)}
                    aria-label={`Tambah ${product.name}`}
                  >
                    +
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {quote && (
        <section className="neu-card" style={{ padding: '1.5rem', display: 'grid', gap: '1rem' }}>
          <h2 style={{ margin: 0, fontSize: '1.12rem' }}>Guest Checkout &amp; Rincian PBJT</h2>

          <div style={{ display: 'grid', gap: '0.75rem' }}>
            <input
              className="neu-input"
              placeholder={locale === 'id-ID' ? 'Nama Pengunjung' : 'Guest Name'}
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
            />
            <input
              type="email"
              className="neu-input"
              placeholder={
                locale === 'id-ID'
                  ? 'Email Pengunjung (terima Invoice PDF H ONE via Resend)'
                  : 'Guest Email (receive H ONE PDF Invoice)'
              }
              value={guestEmail}
              onChange={(e) => setGuestEmail(e.target.value)}
            />
            <input
              className="neu-input"
              placeholder={
                locale === 'id-ID'
                  ? 'Nomor WhatsApp (kirim tiket QR instan)'
                  : 'WhatsApp Number (instant QR delivery)'
              }
              value={guestWa}
              onChange={(e) => setGuestWa(e.target.value)}
            />
            <input
              className="neu-input"
              placeholder={locale === 'id-ID' ? 'Kode Promo (coba: LIBURAN10)' : 'Promo Code (try: LIBURAN10)'}
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <button
              type="button"
              className={`neu-btn ${paymentMethod === 'QRIS' ? 'neu-btn-primary' : ''}`}
              onClick={() => setPaymentMethod('QRIS')}
            >
              DOKU QRIS (Hold 15m)
            </button>
            <button
              type="button"
              className={`neu-btn ${paymentMethod === 'VIRTUAL_ACCOUNT' ? 'neu-btn-primary' : ''}`}
              onClick={() => setPaymentMethod('VIRTUAL_ACCOUNT')}
            >
              DOKU VA (Hold 2 Jam)
            </button>
          </div>

          <div className="neu-well" style={{ padding: '1rem', display: 'grid', gap: '0.45rem', fontSize: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Subtotal Tiket ({quote.lines.length} jenis)</span>
              <span className="tabular-nums">{formatIdr(quote.subtotalGrossMinor)}</span>
            </div>
            {quote.discountTotalMinor > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--hone-primary)' }}>
                <span>Diskon Promo ({promoCode.toUpperCase()})</span>
                <span className="tabular-nums">−{formatIdr(quote.discountTotalMinor)}</span>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--hone-muted)', fontSize: '0.82rem' }}>
              <span>Penjualan Bersih (DPP)</span>
              <span className="tabular-nums">{formatIdr(quote.netDppTotalMinor)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--hone-muted)', fontSize: '0.82rem' }}>
              <span>PBJT Hiburan 10% (UU HKPD)</span>
              <span className="tabular-nums">{formatIdr(quote.taxTotalMinor)}</span>
            </div>
            <hr style={{ border: 0, borderTop: '1px solid rgba(15,23,42,0.1)', margin: '0.25rem 0' }} />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.1rem' }}>
              <span>Total Bayar</span>
              <span className="tabular-nums">{formatIdr(quote.payableTotalMinor)}</span>
            </div>
          </div>

          <label style={{ display: 'flex', gap: '0.6rem', fontSize: '0.8rem', color: 'var(--hone-muted)', alignItems: 'start' }}>
            <input type="checkbox" checked={pdpAgreed} onChange={(e) => setPdpAgreed(e.target.checked)} />
            <span>
              Saya menyetujui pemrosesan data kontak untuk penerbitan tiket QR sesuai{' '}
              <strong>UU PDP No. 27/2022</strong> (tanpa data pribadi di dalam kode QR).
            </span>
          </label>

          <button
            type="button"
            className="neu-btn neu-btn-primary"
            disabled={!pdpAgreed}
            onClick={handleCreateCheckout}
            style={{ width: '100%', fontSize: '1rem' }}
          >
            Lanjut ke DOKU Checkout · {formatIdr(quote.payableTotalMinor)}
          </button>

          {checkoutResult && (
            <div
              className="neu-card-sm"
              style={{
                padding: '1rem',
                borderLeft: '4px solid var(--hone-primary)',
                fontSize: '0.85rem',
                display: 'grid',
                gap: '0.75rem',
                justifyItems: 'center',
                textAlign: 'center',
              }}
            >
              <div>
                <strong>Order #{checkoutResult.orderNumber} Dibuat</strong> (
                {checkoutResult.dokuMode === 'LIVE_SANDBOX'
                  ? 'DOKU Sandbox Live'
                  : checkoutResult.dokuMode === 'LIVE_PRODUCTION'
                    ? 'DOKU Production Live'
                    : checkoutResult.apiBacked
                      ? 'Tersimpan di API · Simulasi'
                      : 'Mode Preview'})
                <div style={{ color: 'var(--hone-muted)', marginTop: 4 }}>
                  Invoice DOKU: <strong>{checkoutResult.invoiceNumber}</strong> · Hold kuota{' '}
                  {paymentMethod === 'QRIS' ? '15 menit' : '2 jam'}
                </div>
                {checkoutResult.dokuNotice && (
                  <div style={{ color: '#B45309', fontSize: '0.76rem', marginTop: 6 }}>
                    {checkoutResult.dokuNotice}
                  </div>
                )}
                {checkoutResult.emailDelivery && (
                  <div
                    style={{
                      color:
                        checkoutResult.emailDelivery.status === 'SENT'
                          ? 'var(--hone-primary)'
                          : 'var(--hone-muted)',
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      marginTop: 6,
                    }}
                  >
                    {checkoutResult.emailDelivery.status === 'SENT'
                      ? `✓ Invoice PDF H ONE terkirim otomatis via Resend ke ${checkoutResult.emailDelivery.to}`
                      : `Email Invoice (${checkoutResult.emailDelivery.status}): ${checkoutResult.emailDelivery.reason ?? ''}`}
                  </div>
                )}
              </div>
              {checkoutResult.dokuCheckoutUrl && (
                <a
                  href={checkoutResult.dokuCheckoutUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="neu-btn neu-btn-primary"
                  style={{ textDecoration: 'none', width: '100%' }}
                >
                  Bayar Sekarang di Halaman DOKU Checkout →
                </a>
              )}
              {checkoutResult.apiBacked && (
                <a
                  href={`${API_BASE}/orders/${checkoutResult.invoiceNumber}/invoice.pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="neu-btn"
                  style={{ textDecoration: 'none', width: '100%' }}
                >
                  Lihat / Unduh Invoice H ONE (PDF)
                </a>
              )}
              <img
                src={checkoutResult.qrPassDataUrl}
                alt="QR Order Pass"
                style={{ width: 168, height: 168, borderRadius: 10, background: '#fff', padding: 6 }}
              />
              <a
                href={checkoutResult.qrPassDataUrl}
                download={`${checkoutResult.invoiceNumber}-QR-Pass.png`}
                className="neu-btn"
                style={{ textDecoration: 'none', width: '100%' }}
              >
                Download QR Order Pass (PNG)
              </a>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
