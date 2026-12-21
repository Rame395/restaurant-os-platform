import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import {
  Fraunces,
  Noto_Sans_JP,
  Noto_Sans_SC,
  Noto_Sans_Thai,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import { fetchServerPublicSettings } from '@/lib/tenant-server';
import './globals.css';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-fraunces',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const notoJp = Noto_Sans_JP({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-noto-jp',
  display: 'swap',
});

const notoSc = Noto_Sans_SC({
  subsets: ['latin'],
  weight: ['400', '600'],
  variable: '--font-noto-sc',
  display: 'swap',
});

const notoTh = Noto_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '600'],
  variable: '--font-noto-th',
  display: 'swap',
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await fetchServerPublicSettings();
  return {
    title: `${settings.name} — ${settings.tagline}`,
    description: `${settings.name}. ${settings.tagline}. Freshly prepared food. Order online or book a table.`,
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await fetchServerPublicSettings();
  const t = settings.themeTokens;

  const themeVars = {
    '--canvas': t.canvas,
    '--linen': t.linen,
    '--white': t.white,
    '--crimson': t.crimson,
    '--crimson-d': t.crimsonDark,
    '--ink': t.ink,
    '--stone': t.stone,
    '--line': t.line,
    '--ok': t.ok,
    '--res': t.reserved,
    '--occ': t.occupied,
    '--ready': t.ready,
  } as CSSProperties;

  return (
    <html
      lang="en"
      style={themeVars}
      className={`${fraunces.variable} ${jakarta.variable} ${notoJp.variable} ${notoSc.variable} ${notoTh.variable}`}
    >
      <body className="min-h-screen bg-canvas text-ink antialiased">{children}</body>
    </html>
  );
}
