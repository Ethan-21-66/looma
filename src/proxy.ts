import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import {
  buildContentSecurityPolicy,
  generateCspNonce,
} from '@/lib/security/csp';

export default clerkMiddleware(async (_auth, req) => {
  const nonce = generateCspNonce();
  const csp = buildContentSecurityPolicy({
    nonce,
    isProd: process.env.NODE_ENV === 'production',
  });

  // Preserve legacy /?sharedArtifact=... deep links now that / renders the Showcase
  if (
    req.nextUrl.pathname === '/' &&
    req.nextUrl.searchParams.has('sharedArtifact')
  ) {
    const target = req.nextUrl.clone();
    target.pathname = '/workspace';
    const redirectResponse = NextResponse.redirect(target);
    redirectResponse.headers.set('Content-Security-Policy', csp);
    return redirectResponse;
  }

  const existingRequestId = req.headers.get('x-request-id')?.trim();
  const requestId =
    existingRequestId && /^[A-Za-z0-9._-]{8,64}$/.test(existingRequestId)
      ? existingRequestId
      : crypto.randomUUID();

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-request-id', requestId);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', csp);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set('x-request-id', requestId);
  response.headers.set('Content-Security-Policy', csp);
  return response;
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
    // Always run for Clerk-specific frontend API routes
    '/__clerk/(.*)',
  ],
};
