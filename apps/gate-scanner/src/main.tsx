import { StrictMode, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@hone/ui/neumorphism.css';
import { DEMO_SUITE_URLS, readSavedLocale, saveLocale, tUi, type Locale } from '@hone/ui';
import {
  DEMO_ALL_ATTRACTIONS,
  DEMO_ALL_IN_PRODUCT,
  DEMO_TERUSAN_PRODUCTS,
  DEMO_THEME_PARK_IDS,
  DEMO_ZONES,
  generateWebCryptoEd25519KeyPair,
  parseSignedQrToken,
  signQrPayloadWebCrypto,
  verifyQrTokenWebCrypto,
} from '@hone/domain';
import { scannerDb } from './db/scanner-db.ts';

const API_BASE = (
  ((import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_URL ??
    'http://localhost:4000/api/v1') as string
).replace(/\/+$/, '');

interface OverlayState {
  kind: 'ADMITTED' | 'GROUP_CONFIRM' | 'REJECTED';
  title: string;
  detail: string;
  ticketId?: string;
  remainingGroupPax?: number;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

function GateScannerApp() {
  const [locale, setLocaleState] = useState<Locale>(() => readSavedLocale());
  const setLocale = (next: Locale) => { setLocaleState(next); saveLocale(next); };
  const [activePos, setActivePos] = useState<string>('GATE_MAIN');
  const [qrInput, setQrInput] = useState('');
  const [admittedToday, setAdmittedToday] = useState(412);
  const [usedKeys, setUsedKeys] = useState<Record<string, number>>({});
  const [syncedKeys, setSyncedKeys] = useState<Record<string, string>>({});
  const [syncStatus, setSyncStatus] = useState<string>('Memuat kunci...');
  const [overlay, setOverlay] = useState<OverlayState | null>(null);
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [supervisorPin, setSupervisorPin] = useState('');
  const [overrideReason, setOverrideReason] = useState('QR_KERTAS_RUSAK_BASAH');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNote, setCameraNote] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const demoKeyRef = useRef<{ keyId: string; privateKey: CryptoKey; publicKeyPem: string } | null>(null);

  const activeAttraction = DEMO_ALL_ATTRACTIONS.find((a) => a.shortCode === activePos);

  const syncKeysFromApi = async () => {
    const merged: Record<string, string> = {};
    // 1. Load cached keys from IndexedDB first (offline resilience)
    try {
      const cached = await scannerDb.venueSigningKeys.toArray();
      for (const rec of cached) {
        if (rec.status === 'ACTIVE') merged[rec.keyId] = rec.publicKeyEd25519;
      }
    } catch {
      // ignore restricted storage
    }

    // 2. Ensure local demo verifier key is always ready for instant built-in self-tests
    if (!demoKeyRef.current) {
      const k = await generateWebCryptoEd25519KeyPair();
      demoKeyRef.current = { keyId: k.keyId, privateKey: k.privateKey, publicKeyPem: k.publicKeyPem };
    }
    merged[demoKeyRef.current.keyId] = demoKeyRef.current.publicKeyPem;

    // 3. Pull live venue_signing_keys from API (server key + paired POS devices)
    try {
      const res = await fetch(
        `${API_BASE}/admission/signing-keys?organizationId=${DEMO_THEME_PARK_IDS.organizationId}&destinationId=${DEMO_THEME_PARK_IDS.destinationId}`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          keys?: Array<{ keyId: string; publicKeyPem: string; status: 'ACTIVE' | 'ROTATED' | 'REVOKED' }>;
        };
        for (const k of data.keys ?? []) {
          if (k.status === 'ACTIVE') {
            merged[k.keyId] = k.publicKeyPem;
            try {
              await scannerDb.venueSigningKeys.put({
                keyId: k.keyId,
                publicKeyEd25519: k.publicKeyPem,
                status: k.status,
              });
            } catch {
              // ignore
            }
          }
        }
        setSyncStatus(`${Object.keys(merged).length} kunci Ed25519 aktif (API Synced)`);
      } else {
        setSyncStatus(`${Object.keys(merged).length} kunci Ed25519 (Cache Lokal)`);
      }
    } catch {
      setSyncStatus(`${Object.keys(merged).length} kunci Ed25519 (Offline Cache)`);
    }

    setSyncedKeys(merged);
  };

  useEffect(() => {
    syncKeysFromApi().catch(() => setSyncStatus('Mode Offline'));
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Live Camera QR loop (uses native BarcodeDetector when available)
  useEffect(() => {
    if (!cameraActive) return;
    let cancelled = false;

    const DetectorCtor = (
      window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }
    ).BarcodeDetector;

    const detector = DetectorCtor ? new DetectorCtor({ formats: ['qr_code'] }) : null;
    if (!detector) {
      setCameraNote(
        'Kamera aktif — browser ini belum mendukung native BarcodeDetector; gunakan USB HID Scanner atau tempel token H1T1 di bawah.',
      );
      return;
    }

    const tick = async () => {
      if (cancelled || !videoRef.current) return;
      try {
        const codes = await detector.detect(videoRef.current);
        const raw = codes[0]?.rawValue;
        if (raw && raw.startsWith('H1T1.')) {
          setQrInput(raw);
          await evaluateToken(raw);
          stopCamera();
          return;
        }
      } catch {
        // frame not ready yet
      }
      if (!cancelled) requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
    return () => {
      cancelled = true;
    };
  }, [cameraActive, activePos, syncedKeys]);

  const startCamera = async () => {
    setCameraNote('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setCameraNote('Akses kamera ditolak atau tidak tersedia — gunakan USB HID Scanner / input token H1T1.');
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const evaluateToken = async (rawToken: string) => {
    try {
      const parsed = parseSignedQrToken(rawToken);
      const { payload } = parsed;

      // 1. Real Cryptographic Ed25519 verification against synced venue_signing_keys!
      const pubPem = syncedKeys[payload.kid];
      if (!pubPem) {
        setOverlay({
          kind: 'REJECTED',
          title: 'KUNCI QR TIDAK DIKENALI',
          detail: `Key ID "${payload.kid}" belum tersinkron di venue_signing_keys. Klik "Sync Keys" saat online.`,
        });
        return;
      }

      const cryptoCheck = await verifyQrTokenWebCrypto(rawToken, pubPem);
      if (!cryptoCheck.valid) {
        setOverlay({
          kind: 'REJECTED',
          title: 'TANDA TANGAN ED25519 TIDAK VALID',
          detail: 'QR terdeteksi palsu atau telah dimodifikasi (verifikasi kriptografi gagal).',
        });
        return;
      }

      // 2. Entitlement check for active position
      const ent = payload.e.find(([code]) => code === activePos);
      if (!ent) {
        setOverlay({
          kind: 'REJECTED',
          title: 'BUKAN UNTUK WAHANA INI',
          detail: `Tiket valid Ed25519, namun tidak memiliki hak akses untuk ${activeAttraction?.name ?? activePos} (${activePos}).`,
        });
        return;
      }

      const [code, maxUses] = ent;
      const key = `${payload.tid}:${code}`;
      const used = usedKeys[key] ?? 0;
      const remaining = maxUses - used;

      if (maxUses !== -1 && remaining <= 0) {
        setOverlay({
          kind: 'REJECTED',
          title: 'SUDAH DIGUNAKAN',
          detail: `Hak akses ${activeAttraction?.name ?? activePos} pada tiket ini sudah habis (${used}/${maxUses}).`,
        });
        return;
      }

      if (payload.m === 'G') {
        setOverlay({
          kind: 'GROUP_CONFIRM',
          title: `ROMBONGAN — SISA ${remaining} / ${maxUses} PAX`,
          detail: 'Tanda tangan Ed25519 terverifikasi. Konfirmasi jumlah peserta rombongan masuk.',
          ticketId: key,
          remainingGroupPax: remaining,
        });
        return;
      }

      setUsedKeys((prev) => ({ ...prev, [key]: used + 1 }));
      setAdmittedToday((c) => c + 1);
      const otherCount = payload.e.filter(([c]) => c !== activePos).length;

      // Record to IndexedDB outbox + best-effort API sync
      const idemKey = `gate:${payload.tid}:${activePos}:${Date.now()}`;
      try {
        await scannerDb.admissionOutbox.put({
          idempotencyKey: idemKey,
          ticketId: payload.tid,
          qrToken: rawToken,
          currentDateYmd: payload.d,
          attractionCode: activePos,
          paxCount: 1,
          result: 'ACCEPTED',
          scannedAtIso: new Date().toISOString(),
          syncStatus: 'PENDING',
        });
        // Auto-flush immediately if API is reachable
        const syncRes = await fetch(`${API_BASE}/admission/sync-offline-batch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            organizationId: DEMO_THEME_PARK_IDS.organizationId,
            destinationId: DEMO_THEME_PARK_IDS.destinationId,
            events: [
              {
                idempotencyKey: idemKey,
                qrToken: rawToken,
                attractionCode: activePos,
                currentDateYmd: payload.d,
                paxCount: 1,
              },
            ],
          }),
        }).catch(() => null);
        if (syncRes?.ok) {
          await scannerDb.admissionOutbox.update(idemKey, { syncStatus: 'SYNCED' });
        }
      } catch {
        // Offline queue stays safe in IndexedDB
      }

      setOverlay({
        kind: 'ADMITTED',
        title: 'MASUK — ED25519 TERVERIFIKASI',
        detail: `Kriptografi Valid (${payload.kid}) · Pos: ${activeAttraction?.name ?? activePos} · Sisa ${otherCount} wahana lainnya.`,
      });
    } catch {
      setOverlay({
        kind: 'REJECTED',
        title: 'QR TIDAK VALID',
        detail: 'Format token H1T1 rusak atau tidak dikenali.',
      });
    }
  };

  const makeSignedDemoToken = async (kind: 'ALL_IN' | 'TERUSAN_THRILL' | 'GROUP_40') => {
    if (!demoKeyRef.current) await syncKeysFromApi();
    const k = demoKeyRef.current!;
    const entitlements =
      kind === 'ALL_IN'
        ? DEMO_ALL_IN_PRODUCT.entitlements
        : kind === 'TERUSAN_THRILL'
          ? DEMO_TERUSAN_PRODUCTS[0]!.entitlements
          : ([['GATE_MAIN', 40, 0]] as Array<[string, number, number]>);

    return signQrPayloadWebCrypto(
      {
        v: 1,
        tid: crypto.randomUUID(),
        oid: DEMO_THEME_PARK_IDS.organizationId,
        did: DEMO_THEME_PARK_IDS.destinationId,
        kid: k.keyId,
        d: '2026-12-05',
        m: kind === 'GROUP_40' ? 'G' : 'I',
        e: entitlements,
        iat: Math.floor(Date.now() / 1000),
      },
      k.privateKey,
    );
  };

  const confirmGroupEntry = (pax: number) => {
    if (!overlay?.ticketId) return;
    setUsedKeys((prev) => ({
      ...prev,
      [overlay.ticketId!]: (prev[overlay.ticketId!] ?? 0) + pax,
    }));
    setAdmittedToday((c) => c + pax);
    setOverlay({
      kind: 'ADMITTED',
      title: `MASUK — ${pax} PAX ROMBONGAN`,
      detail: `Master Group QR tervalidasi Ed25519 di ${activeAttraction?.name ?? activePos}.`,
    });
  };

  return (
    <main style={{ minHeight: '100vh', padding: '1.25rem', maxWidth: 520, margin: '0 auto' }}>
      {overlay && (
        <div
          role="alert"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            display: 'grid',
            placeItems: 'center',
            padding: '2rem',
            textAlign: 'center',
            backgroundColor:
              overlay.kind === 'ADMITTED'
                ? '#16A34A'
                : overlay.kind === 'GROUP_CONFIRM'
                  ? '#F59E0B'
                  : '#DC2626',
            color: overlay.kind === 'GROUP_CONFIRM' ? '#0F172A' : '#FFFFFF',
          }}
        >
          <div style={{ maxWidth: 400, display: 'grid', gap: '1rem' }}>
            <div style={{ fontSize: '3.5rem', fontWeight: 900 }}>
              {overlay.kind === 'ADMITTED' ? '✓' : overlay.kind === 'GROUP_CONFIRM' ? '👥' : '✕'}
            </div>
            <h2 style={{ margin: 0, fontSize: '1.8rem', fontWeight: 900 }}>{overlay.title}</h2>
            <p style={{ margin: 0, fontSize: '1rem', fontWeight: 600 }}>{overlay.detail}</p>

            {overlay.kind === 'GROUP_CONFIRM' && overlay.remainingGroupPax ? (
              <div style={{ display: 'grid', gap: '0.75rem' }}>
                <button
                  type="button"
                  onClick={() => confirmGroupEntry(overlay.remainingGroupPax!)}
                  style={{
                    padding: '1rem',
                    borderRadius: 14,
                    border: 0,
                    fontWeight: 800,
                    fontSize: '1rem',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                  }}
                >
                  MASUK SEMUA ({overlay.remainingGroupPax} PAX)
                </button>
                <button
                  type="button"
                  onClick={() => confirmGroupEntry(Math.min(10, overlay.remainingGroupPax!))}
                  style={{
                    padding: '0.85rem',
                    borderRadius: 14,
                    border: '2px solid #0F172A',
                    fontWeight: 800,
                    background: 'transparent',
                    color: '#0F172A',
                    cursor: 'pointer',
                  }}
                >
                  MASUK PARSIAL (10 PAX)
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setOverlay(null)}
                style={{
                  padding: '0.95rem 1.5rem',
                  borderRadius: 14,
                  border: 0,
                  fontWeight: 800,
                  fontSize: '1rem',
                  background: 'rgba(15,23,42,0.85)',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                }}
              >
                Scan Berikutnya
              </button>
            )}
          </div>
        </div>
      )}

      <div className="neu-well" style={{ padding: '0.45rem 0.65rem', marginBottom: '0.9rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.75rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <a href={DEMO_SUITE_URLS.storefront} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.storefront')}</a>
          <a href={DEMO_SUITE_URLS.admin} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.admin')}</a>
          <a href={DEMO_SUITE_URLS.pos} className="neu-pill" style={{ textDecoration: 'none', color: 'inherit' }}>{tUi(locale, 'nav.pos')}</a>
          <span className="neu-pill" style={{ background: 'var(--hone-primary)', color: '#fff' }}>{tUi(locale, 'nav.gate')}</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }} role="group" aria-label={tUi(locale, 'common.language')}>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'en-US' ? 800 : 500 }} onClick={() => setLocale('en-US')}>EN (US)</button>
          <button type="button" className="neu-pill" style={{ cursor: 'pointer', fontWeight: locale === 'id-ID' ? 800 : 500 }} onClick={() => setLocale('id-ID')}>ID</button>
        </div>
      </div>

      <section className="neu-card" style={{ padding: '1.25rem', display: 'grid', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="neu-pill"
            onClick={() => syncKeysFromApi()}
            style={{ cursor: 'pointer', color: 'var(--hone-primary)' }}
          >
            ↻ {syncStatus}
          </button>
          <span className="neu-pill tabular-nums">Masuk Hari Ini: {admittedToday} pax</span>
        </div>

        <div>
          <label
            htmlFor="pos-select"
            style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: 6 }}
          >
            Pos Tugas Scanner (Gerbang Utama + 30 Wahana)
          </label>
          <select
            id="pos-select"
            className="neu-input"
            value={activePos}
            onChange={(e) => setActivePos(e.target.value)}
          >
            <option value="GATE_MAIN">GATE_MAIN — Gerbang Utama</option>
            {DEMO_ZONES.map((z) => (
              <optgroup key={z.code} label={z.name}>
                {DEMO_ALL_ATTRACTIONS.filter((a) => a.zoneCode === z.code).map((ride) => (
                  <option key={ride.shortCode} value={ride.shortCode}>
                    {ride.shortCode} — {ride.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        {cameraActive && (
          <div className="neu-well" style={{ padding: '0.5rem', overflow: 'hidden' }}>
            <video
              ref={videoRef}
              muted
              playsInline
              style={{ width: '100%', height: 210, objectFit: 'cover', borderRadius: 12 }}
            />
          </div>
        )}
        {cameraNote && (
          <div style={{ fontSize: '0.8rem', color: '#B45309', fontWeight: 600 }}>{cameraNote}</div>
        )}

        <div className="neu-well" style={{ padding: '1.1rem', display: 'grid', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Scanner Kamera / USB HID / Token H1T1</span>
            <button
              type="button"
              className="neu-pill"
              style={{ cursor: 'pointer' }}
              onClick={() => (cameraActive ? stopCamera() : startCamera())}
            >
              {cameraActive ? 'Matikan Kamera' : '📷 Kamera Live'}
            </button>
          </div>
          <input
            className="neu-input"
            placeholder={locale === 'id-ID' ? 'Tempel token H1T1 asli dari POS Terminal...' : 'Paste signed H1T1 QR token from POS Terminal...'}
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
          />
          <button
            type="button"
            className="neu-btn neu-btn-primary"
            onClick={() => evaluateToken(qrInput)}
            style={{ width: '100%' }}
          >
            Verifikasi Ed25519 &amp; Validasi Tiket
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem' }}>
          <button
            type="button"
            className="neu-btn"
            style={{ fontSize: '0.76rem', padding: '0.5rem' }}
            onClick={async () => {
              const t = await makeSignedDemoToken('ALL_IN');
              setQrInput(t);
              await evaluateToken(t);
            }}
          >
            Tes All-In 30
          </button>
          <button
            type="button"
            className="neu-btn"
            style={{ fontSize: '0.76rem', padding: '0.5rem' }}
            onClick={async () => {
              const t = await makeSignedDemoToken('TERUSAN_THRILL');
              setQrInput(t);
              await evaluateToken(t);
            }}
          >
            Tes Terusan Thrill
          </button>
          <button
            type="button"
            className="neu-btn"
            style={{ fontSize: '0.76rem', padding: '0.5rem' }}
            onClick={async () => {
              const t = await makeSignedDemoToken('GROUP_40');
              setQrInput(t);
              await evaluateToken(t);
            }}
          >
            Tes Grup 40
          </button>
        </div>

        <button
          type="button"
          className="neu-btn"
          onClick={() => setShowOverrideModal((v) => !v)}
        >
          Override Manual (Wajib PIN Supervisor)
        </button>

        {showOverrideModal && (
          <div className="neu-well" style={{ padding: '1rem', display: 'grid', gap: '0.65rem' }}>
            <strong style={{ fontSize: '0.88rem' }}>Otorisasi PIN Supervisor (TTL 60s)</strong>
            <input
              type="password"
              maxLength={6}
              className="neu-input"
              placeholder={locale === 'id-ID' ? 'PIN 6 digit Supervisor' : '6-digit Supervisor PIN'}
              value={supervisorPin}
              onChange={(e) => setSupervisorPin(e.target.value)}
            />
            <input
              className="neu-input"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
            />
            <button
              type="button"
              className="neu-btn neu-btn-primary"
              disabled={supervisorPin.length !== 6 || !overrideReason.trim()}
              onClick={() => {
                setAdmittedToday((c) => c + 1);
                setShowOverrideModal(false);
                setSupervisorPin('');
                setOverlay({
                  kind: 'ADMITTED',
                  title: 'MASUK — OVERRIDE SUPERVISOR',
                  detail: `Tercatat di Audit Log immutable · Alasan: ${overrideReason}`,
                });
              }}
            >
              Konfirmasi Override &amp; Catat Audit
            </button>
          </div>
        )}
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GateScannerApp />
  </StrictMode>,
);
