import { BasketDrawer } from '@/components/BasketDrawer';
import { BasketProvider } from '@/components/BasketProvider';
import { DishModal } from '@/components/DishModal';
import { MobileBasketBar } from '@/components/MobileBasketBar';
import { PublicFooter } from '@/components/PublicFooter';
import { PublicNavbar } from '@/components/PublicNavbar';
import { ScrollProgress } from '@/components/ScrollProgress';
import { fetchServerPublicMenu, fetchServerPublicSettings } from '@/lib/tenant-server';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export default async function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [settings, menu] = await Promise.all([
    fetchServerPublicSettings(),
    fetchServerPublicMenu(),
  ]);

  const cuisineTags = settings.siteConfig?.cuisineTags ?? [];
  const primaryImage = settings.siteConfig?.heroImageUrl || settings.siteConfig?.logoUrl;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: settings.name,
    description: settings.tagline,
    telephone: settings.phone,
    email: settings.email,
    ...(primaryImage && /^https?:\/\//i.test(primaryImage) ? { image: primaryImage } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress: settings.addressLine1,
      addressLocality: settings.cityPostcode,
      addressCountry: settings.country,
    },
    servesCuisine: cuisineTags.length > 0 ? cuisineTags : ['Japanese', 'Thai', 'Chinese'],
    acceptsReservations: settings.featureFlags.reservations,
    openingHoursSpecification: settings.openingHours
      .filter((h) => !h.isClosed)
      .map((h) => ({
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: DAY_NAMES[h.weekday] ?? 'Monday',
        opens: h.openTime,
        closes: h.closeTime,
      })),
  };

  return (
    <BasketProvider settings={settings} tables={menu.tables}>
      <a href="#app" className="skip-link">
        Skip to main content
      </a>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <ScrollProgress />
      <PublicNavbar />
      <main id="app">{children}</main>
      <PublicFooter settings={settings} />
      <DishModal />
      <MobileBasketBar />
      <BasketDrawer />
    </BasketProvider>
  );
}
