import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import {
  Fraunces,
  Noto_Sans_JP,
  Noto_Sans_SC,
  Noto_Sans_Thai,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { fetchServerPublicSettings } from '@/lib/tenant-server';
import { PwaRegistrar } from '@/components/PwaRegistrar';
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
    title: {
      default: `${settings.name} — ${settings.tagline}`,
      template: `%s — ${settings.name}`,
    },
    description: `${settings.name}. ${settings.tagline}. Freshly prepared food. Order online or book a table.`,
    openGraph: {
      title: `${settings.name} — ${settings.tagline}`,
      description: `${settings.name}. ${settings.tagline}. Freshly prepared food.`,
      type: 'website',
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [settings, locale, messages] = await Promise.all([
    fetchServerPublicSettings(),
    getLocale(),
    getMessages(),
  ]);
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
      lang={locale}
      data-scroll-behavior="smooth"
      data-font={settings.siteConfig?.fontPairing ?? 'EDITORIAL_SERIF'}
      data-radius={settings.siteConfig?.cornerRadius ?? 'SOFT'}
      style={themeVars}
      className={`${fraunces.variable} ${jakarta.variable} ${notoJp.variable} ${notoSc.variable} ${notoTh.variable}`}
    >
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          <PwaRegistrar />
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
