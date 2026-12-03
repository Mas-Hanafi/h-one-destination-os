'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { DEMO_THEME_PARK_IDS } from '@hone/domain';

export function OrderPassClient({ token }: { token: string }) {
  const [qrUrl, setQrUrl] = useState<string>('');

  useEffect(() => {
    QRCode.toDataURL(`https://${DEMO_THEME_PARK_IDS.hostname}/order/${token}`, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 240,
    })
      .then(setQrUrl)
      .catch(() => {});
  }, [token]);

  return (
    <main style={{ minHeight: '100vh', padding: '2rem 1rem', maxWidth: 480, margin: '0 auto' }}>
      <section className="neu-card" style={{ padding: '1.75rem', display: 'grid', gap: '1rem', textAlign: 'center' }}>
        <span className="neu-pill" style={{ margin: '0 auto', color: 'var(--hone-primary)' }}>
          Guest Magic Order Pass · Ed25519
        </span>
        <h1 style={{ margin: 0, fontSize: '1.4rem' }}>{DEMO_THEME_PARK_IDS.destinationName}</h1>
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--hone-muted)' }}>
          Tunjukkan QR Pass ini kepada petugas di Gerbang Utama dan wahana tujuan Anda.
        </p>

        <div className="neu-well" style={{ padding: '1.25rem', display: 'grid', justifyItems: 'center', gap: '0.75rem' }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 700 }}>Referensi Order: {token}</div>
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

        {qrUrl && (
          <a
            href={qrUrl}
            download={`Ticket-Pass-${token}.png`}
            className="neu-btn neu-btn-primary"
            style={{ textDecoration: 'none', width: '100%' }}
          >
            Download QR Pass (PNG)
          </a>
        )}
      </section>
    </main>
  );
}
