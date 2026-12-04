'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';
import { formatIdr } from '@hone/ui';

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(
  /\/+$/,
  '',
);

interface OrderPassData {
  orderNumber: string;
  invoiceNumber: string;
  visitDate: string;
  status: string;
  paymentMethod: string;
  customerName: string;
  payableTotalMinor: number;
  dokuCheckoutUrl?: string;
  tickets: Array<{
    ticketCode: string;
    ticketMode: string;
    validDate: string;
    qrTokenSigned: string;
    entitlementCount: number;
  }>;
}

export function OrderPassClient({ token }: { token: string }) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [order, setOrder] = useState<OrderPassData | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      let qrSource = `https://${DEMO_THEME_PARK_IDS.hostname}/order/${token}`;
      try {
        const res = await fetch(`${API_BASE}/orders/by-invoice/${encodeURIComponent(token)}`);
        if (res.ok) {
          const data = (await res.json()) as OrderPassData;
          if (active) setOrder(data);
          qrSource =
            data.tickets[0]?.qrTokenSigned ??
            data.dokuCheckoutUrl ??
            qrSource;
        }
      } catch {
        // Offline / demo token fallback
      }

      try {
        const url = await QRCode.toDataURL(qrSource, {
          errorCorrectionLevel: 'M',
          margin: 1,
          width: 240,
        });
        if (active) setQrUrl(url);
      } catch {
        // Ignore QR render errors
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <main style={{ minHeight: '100vh', padding: '2rem 1rem', maxWidth: 480, margin: '0 auto' }}>
      <section
        className="neu-card"
        style={{ padding: '1.75rem', display: 'grid', gap: '1rem', textAlign: 'center' }}
      >
        <span className="neu-pill" style={{ margin: '0 auto', color: 'var(--hone-primary)' }}>
          {order?.status === 'PAID'
            ? 'LUNAS · E-Ticket Ed25519 Aktif'
            : order?.status
              ? `Status: ${order.status}`
              : 'Guest Magic Order Pass · Ed25519'}
        </span>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>{DEMO_THEME_PARK_IDS.destinationName}</h1>
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--hone-muted)' }}>
          {order?.status === 'PAID'
            ? 'Tiket Anda sudah lunas! Tunjukkan QR Ed25519 di bawah ke petugas Gerbang Utama & wahana.'
            : 'Tunjukkan QR Pass ini kepada petugas di Gerbang Utama atau selesaikan pembayaran via DOKU.'}
        </p>

        <div
          className="neu-well"
          style={{ padding: '1.25rem', display: 'grid', justifyItems: 'center', gap: '0.75rem' }}
        >
          <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Referensi Order: {token}</div>
          {order && (
            <div style={{ fontSize: '0.82rem', color: 'var(--hone-muted)' }}>
              <strong>{order.customerName}</strong> · Kunjungan {order.visitDate} ·{' '}
              <strong className="tabular-nums">{formatIdr(order.payableTotalMinor)}</strong>
            </div>
          )}
          {qrUrl && (
            <img
              src={qrUrl}
              alt="Guest Ticket QR Pass"
              style={{ width: 210, height: 210, borderRadius: 12, background: '#fff', padding: 8 }}
            />
          )}
          <div style={{ fontSize: '0.76rem', color: 'var(--hone-muted)' }}>
            NPWPD: {DEMO_THEME_PARK_IDS.npwpd} · Tanpa data pribadi (PII) di dalam kode QR (UU PDP)
          </div>
        </div>

        {order && order.status !== 'PAID' && order.dokuCheckoutUrl && (
          <a
            href={order.dokuCheckoutUrl}
            target="_blank"
            rel="noreferrer"
            className="neu-btn neu-btn-primary"
            style={{ textDecoration: 'none', width: '100%' }}
          >
            Bayar Sekarang di DOKU Checkout →
          </a>
        )}

        {order && (
          <a
            href={`${API_BASE}/orders/${encodeURIComponent(order.invoiceNumber)}/invoice.pdf`}
            target="_blank"
            rel="noreferrer"
            className="neu-btn"
            style={{ textDecoration: 'none', width: '100%' }}
          >
            Lihat / Unduh Invoice H ONE (PDF)
          </a>
        )}

        {qrUrl && (
          <a
            href={qrUrl}
            download={`Ticket-Pass-${token}.png`}
            className={`neu-btn ${order?.status === 'PAID' || !order?.dokuCheckoutUrl ? 'neu-btn-primary' : ''}`}
            style={{ textDecoration: 'none', width: '100%' }}
          >
            Download QR Pass (PNG)
          </a>
        )}
      </section>
    </main>
  );
}
