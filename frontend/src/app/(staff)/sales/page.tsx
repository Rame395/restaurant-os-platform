import type { Metadata } from 'next';
import { SalesClient } from '@/components/SalesClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Daily Sales & X-Read',
  robots: { index: false, follow: false },
};

export default function SalesPage() {
  return <SalesClient />;
}
