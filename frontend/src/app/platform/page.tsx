import type { Metadata } from 'next';
import { PlatformAdminClient } from '@/components/PlatformAdminClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Platform Super-Admin — Shabankyo SaaS Control Plane',
  robots: { index: false, follow: false },
};

export default function PlatformAdminPage() {
  return <PlatformAdminClient />;
}
