import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CmsBlockView } from '@/components/HomeCustomBlocks';
import { fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const settings = await fetchServerPublicSettings();
  const page = (settings.siteConfig?.customPages ?? []).find(
    (p) => p.published && p.slug === slug,
  );
  if (!page) {
    return { title: settings.name };
  }
  return {
    title: page.title,
    description: page.seoDescription.trim() || page.subtitle.trim() || settings.tagline,
  };
}

export default async function CustomSitePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const settings = await fetchServerPublicSettings();
  const page = (settings.siteConfig?.customPages ?? []).find(
    (p) => p.published && p.slug === slug,
  );

  if (!page) {
    notFound();
  }

  const visibleSections = (page.sections ?? []).filter((s) => s.visible);
  const hasHeroImg = Boolean(page.heroImageUrl && page.heroImageUrl.trim());

  return (
    <section className="page show">
      <div className={`cms-page-hero${hasHeroImg ? ' has-img' : ''}`}>
        {hasHeroImg && (
          <>
            <img src={page.heroImageUrl!} alt={page.title} className="cms-page-hero-bg" />
            <div className="cms-page-hero-scrim" />
          </>
        )}
        <div className="wrap">
          {page.eyebrow.trim() && <span className="eyebrow">{page.eyebrow}</span>}
          <h1>{page.title}</h1>
          {page.subtitle.trim() && <p className="lead mt-3">{page.subtitle}</p>}
        </div>
      </div>

      {visibleSections.length > 0 ? (
        visibleSections.map((block) => (
          <CmsBlockView
            key={block.id}
            block={block}
            settings={settings}
            openingHours={settings.openingHours}
          />
        ))
      ) : (
        <div className="sec cms-pad-normal">
          <div className="wrap">
            <div className="p-6 border border-line bg-white rounded-[var(--ui-radius)] max-w-[60ch]">
              <p className="text-[15px] text-stone">
                This page does not have any published sections yet. Add content blocks inside{' '}
                <b>Admin → Website &amp; Theme</b>.
              </p>
              <Link href="/menu" className="btn sm mt-4">
                Browse Menu
              </Link>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
