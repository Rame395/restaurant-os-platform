import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('privacy_link'),
  };
}

export default async function PrivacyPage() {
  const [t, settings] = await Promise.all([getTranslations(), fetchServerPublicSettings()]);

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">UK GDPR</span>
          <h1>{t('privacy_link')}</h1>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap story-body">
          <p>
            {settings.name} respects your privacy and handles personal data in accordance with the
            UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018.
          </p>
          <p>
            <b>What we collect:</b> When you place an online order, book a table, or send an
            enquiry, we collect only the contact details needed to prepare and fulfil your request
            (name, telephone number, email address, and delivery address where applicable).
          </p>
          <p>
            <b>Public displays &amp; privacy:</b> Guest phone numbers, email addresses, and full
            delivery addresses are never exposed on public reservation views or hall screens.
            Marketing communications are sent only when you opt in explicitly.
          </p>
          <p>
            <b>Retention &amp; your rights:</b> Operational records are retained in line with our
            retention policy and you may request access, correction, export, or erasure of your
            personal data at any time by contacting{' '}
            <a className="underline" href={`mailto:${settings.email}`}>
              {settings.email}
            </a>
            .
          </p>
          <div style={{ marginTop: 28 }}>
            <Link href="/contact" className="btn ghost sm">
              {t('nav_contact')}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
