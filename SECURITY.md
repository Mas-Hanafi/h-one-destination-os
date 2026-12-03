# Security Policy

## Reporting a Vulnerability

Because **H One Destination OS** handles financial transactions, payment webhooks, cryptographic ticket tokens, and visitor personal data (under Indonesia UU PDP No. 27/2022), we treat security disclosures with the highest priority.

**Do NOT open a public GitHub issue for security vulnerabilities.**

Instead, please report vulnerabilities privately to the maintainers with:
- A clear description of the vulnerability and affected module/app.
- Reproduction steps or proof-of-concept.
- Potential impact (especially cross-tenant data access, payment forgery, QR replay/forgery, or PII exposure).

## Security Invariants

1. **Tenant Isolation:** Server-verified tenant context enforced at both NestJS Guard and PostgreSQL RLS (`app.current_tenant_id`).
2. **Payment Verification:** Tickets are NEVER issued from browser redirects; only verified server-side webhooks (DOKU HMAC-SHA256 `Digest` + `Signature`) or authenticated POS shift transactions trigger issuance.
3. **Cryptographic Tickets:** All QR tokens are Ed25519-signed payloads; sequential IDs and raw visitor PII are never encoded in QR codes.
4. **Immutable Audit Trail:** Financial adjustments, voids, refunds, reprints, and manual gate overrides require supervisor PIN authorization and write to append-only audit tables.
5. **Personal Data Protection (UU PDP No. 27/2022):** Minimal PII collection, encrypted secrets at rest, retention schedules, and explicit privacy notices on guest checkout.
