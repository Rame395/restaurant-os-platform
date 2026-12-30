import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import {
  Cormorant_Garamond,
  DM_Sans,
  Fraunces,
  Inter,
  Lora,
  Noto_Sans_JP,
  Noto_Sans_SC,
  Noto_Sans_Thai,
  Oswald,
  Outfit,
  Playfair_Display,
  Plus_Jakarta_Sans,
  Space_Grotesk,
} from 'next/font/google';
import { resolveEffectiveFonts } from '@shabankyo/shared';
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

const playfair = Playfair_Display({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-playfair',
  display: 'swap',
});

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-cormorant',
  display: 'swap',
});

const lora = Lora({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-lora',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-space-grotesk',
  display: 'swap',
});

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-outfit',
  display: 'swap',
});

const oswald = Oswald({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-oswald',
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

  const { headingFont, bodyFont } = resolveEffectiveFonts(settings.siteConfig);

  return (
    <html
      lang={locale}
      data-scroll-behavior="smooth"
      data-font={settings.siteConfig?.fontPairing ?? 'EDITORIAL_SERIF'}
      data-hfont={headingFont}
      data-bfont={bodyFont}
      data-scale={settings.siteConfig?.typeScale ?? 'STANDARD'}
      data-btn={settings.siteConfig?.buttonStyle ?? 'SOLID'}
      data-radius={settings.siteConfig?.cornerRadius ?? 'SOFT'}
      style={themeVars}
      className={`${fraunces.variable} ${playfair.variable} ${cormorant.variable} ${lora.variable} ${jakarta.variable} ${inter.variable} ${dmSans.variable} ${spaceGrotesk.variable} ${outfit.variable} ${oswald.variable} ${notoJp.variable} ${notoSc.variable} ${notoTh.variable}`}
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
