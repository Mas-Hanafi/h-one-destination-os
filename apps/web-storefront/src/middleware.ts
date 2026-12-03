import { NextResponse, type NextRequest } from 'next/server';

/**
 * Multi-Mode Storefront Tenant Resolver:
 * 1. Self-hosted single-tenant env override (SELF_HOSTED_SINGLE_TENANT_SLUG)
 * 2. Custom domain lookup (e.g., tickets.h-one-themepark.example -> tenant_domains)
 * 3. Subdomain routing (e.g., themepark.h-one.example)
 * 4. Path fallback (/d/:slug)
 */
export function middleware(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  const singleTenantSlug = process.env.SELF_HOSTED_SINGLE_TENANT_SLUG;
  const response = NextResponse.next();

  if (singleTenantSlug) {
    response.headers.set('x-hone-tenant-mode', 'single-tenant');
    response.headers.set('x-hone-tenant-slug', singleTenantSlug);
    return response;
  }

  response.headers.set('x-hone-tenant-host', host);
  return response;
}
