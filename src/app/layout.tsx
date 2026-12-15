import { Suspense } from 'react';
import { ClerkProvider } from '@clerk/nextjs';
import { shadcn } from '@clerk/ui/themes';
import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { headers } from 'next/headers';
import { Toaster } from 'sonner';
import { AuthSessionSync } from '@/components/auth/AuthSessionSync';
import { ThemeProvider } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import 'katex/dist/katex.min.css';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  display: 'swap',
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F5F0' },
    { media: '(prefers-color-scheme: dark)', color: '#0A0B0D' },
  ],
};

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL &&
  /^https?:\/\//.test(process.env.NEXT_PUBLIC_APP_URL)
    ? process.env.NEXT_PUBLIC_APP_URL
    : 'https://looma-ashy.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: {
    default: 'Looma — Every model. One loom.',
    template: '%s · Looma',
  },
  description:
    'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
  openGraph: {
    type: 'website',
    siteName: 'Looma',
    title: 'Looma — Every model. One loom.',
    description:
      'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Looma — Every model. One loom.',
    description:
      'Multi-model AI workspace and console uniting adaptive routing, side-by-side comparison, Living Canvas, and Kling Media Studio.',
  },
};

const SCROLL_CHOREO_SCRIPT =
  "(function(){try{var rm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;var sd=navigator.connection&&navigator.connection.saveData;if(!rm&&!sd){document.documentElement.dataset.scrollChoreo='ready';}}catch(e){}})();";

async function ScrollChoreoScript() {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <script
      nonce={nonce}
      dangerouslySetInnerHTML={{ __html: SCROLL_CHOREO_SCRIPT }}
    />
  );
}

async function NonceAwareAppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      nonce={nonce}
    >
      <ClerkProvider appearance={{ theme: shadcn }} nonce={nonce}>
        <Suspense fallback={null}>
          <AuthSessionSync />
        </Suspense>
        <TooltipProvider>
          {children}
          <Toaster
            richColors
            position="bottom-right"
            className="!z-[70]"
            style={{ zIndex: 70 }}
          />
        </TooltipProvider>
      </ClerkProvider>
    </ThemeProvider>
  );
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <Suspense fallback={null}>
          <ScrollChoreoScript />
        </Suspense>
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <Suspense fallback={null}>
          <NonceAwareAppShell>{children}</NonceAwareAppShell>
        </Suspense>
      </body>
    </html>
  );
}
