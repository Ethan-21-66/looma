'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en" className="dark">
      <body className="flex min-h-screen flex-col items-center justify-center bg-[#0A0B0D] p-6 text-[#F3F2EE] antialiased">
        <div className="w-full max-w-md rounded-[14px] border border-[rgba(243,242,238,0.16)] bg-[#101216] p-8 text-center">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[#9B9A94]">
            ERROR · APPLICATION SHELL
          </p>
          <h1 className="mt-3 text-xl font-semibold tracking-tight text-[#F3F2EE]">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#C6C4BC]">
            An unexpected error occurred. The incident has been captured safely
            without exposing credentials.
          </p>
          {error.digest && (
            <p className="mt-3 font-mono text-[11px] tabular-nums text-[#9B9A94]">
              Ref: {error.digest}
            </p>
          )}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] bg-[#FF5630] px-4 text-sm font-medium text-[#0A0B0D] transition-colors hover:bg-[#FF6E4D]"
            >
              Reload Workspace
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[10px] border border-[rgba(243,242,238,0.16)] bg-[#0A0B0D] px-4 text-sm font-medium text-[#F3F2EE] transition-colors hover:bg-[#17191F]"
            >
              Back to Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
