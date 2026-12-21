import Link from 'next/link';
import { HealthResponseSchema, type HealthResponse } from '@shabankyo/shared';
import { HealthBadge } from '@/components/HealthBadge';
import { PublicNavbar } from '@/components/PublicNavbar';
import { apiFetch } from '@/lib/api-client';
import { fetchServerPublicSettings, getForwardedTenantHost } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const settings = await fetchServerPublicSettings();
  const tenantHost = await getForwardedTenantHost();

  let initialHealth: HealthResponse | null = null;
  let initialError: string | null = null;

  try {
    initialHealth = await apiFetch('/api/v1/health', {
      schema: HealthResponseSchema,
      tenantHost,
    });
  } catch (err) {
    initialError = err instanceof Error ? err.message : 'Backend API unavailable';
  }

  return (
    <div className="min-h-screen flex flex-col">
      <PublicNavbar brandName={settings.name} tagline={settings.tagline} />

      <main className="flex-1">
        <section className="bg-ink text-white py-20 px-6">
          <div className="max-w-[1240px] mx-auto">
            <span className="text-[12px] font-semibold tracking-[0.14em] uppercase text-white">
              Shanghai · Bangkok · Tokyo
            </span>
            <h1 className="font-serif font-semibold text-[clamp(44px,7.4vw,88px)] leading-[0.98] tracking-[-0.02em] mt-4 mb-5 max-w-[12ch]">
              Three cities. One table.
            </h1>
            <p className="text-[18px] text-[#E9E4DA] max-w-[46ch]">
              {settings.tagline}. Freshly prepared, and yours to eat your way.
            </p>
            <div className="flex flex-wrap gap-3 mt-8">
              <Link
                href="/staff/login"
                className="inline-flex items-center justify-center h-[46px] px-[22px] rounded-[4px] bg-crimson border border-crimson text-white font-semibold text-[15px] hover:bg-crimson-d hover:border-crimson-d transition-colors"
              >
                Staff Portal Login
              </Link>
              <Link
                href="/pos"
                className="inline-flex items-center justify-center h-[46px] px-[22px] rounded-[4px] border border-white text-white font-semibold text-[15px] hover:bg-white hover:text-ink transition-colors"
              >
                Open POS Shell
              </Link>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 border-b border-line bg-canvas">
          <div className="p-8 border-b md:border-b-0 md:border-r border-line">
            <i className="not-italic text-[12px] font-semibold tracking-[0.14em] text-crimson">01</i>
            <h2 className="font-serif text-[30px] font-semibold my-1.5">Shanghai</h2>
            <p className="text-stone text-[15px]">Savoury depth and the smoky heat of the wok.</p>
          </div>
          <div className="p-8 border-b md:border-b-0 md:border-r border-line">
            <i className="not-italic text-[12px] font-semibold tracking-[0.14em] text-crimson">02</i>
            <h2 className="font-serif text-[30px] font-semibold my-1.5">Bangkok</h2>
            <p className="text-stone text-[15px]">Sweet, sour, salty and spicy, held in balance.</p>
          </div>
          <div className="p-8">
            <i className="not-italic text-[12px] font-semibold tracking-[0.14em] text-crimson">03</i>
            <h2 className="font-serif text-[30px] font-semibold my-1.5">Tokyo</h2>
            <p className="text-stone text-[15px]">Rich broths and comforting rice and noodle bowls.</p>
          </div>
        </section>

        <section className="py-14 px-6 bg-linen">
          <div className="max-w-[1240px] mx-auto">
            <HealthBadge initialHealth={initialHealth} initialError={initialError} />
          </div>
        </section>
      </main>
    </div>
  );
}
