import type { Metadata } from 'next';
import { PrintStationClient } from '@/components/PrintStationClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Print Station (KOT / BOT)',
  robots: { index: false, follow: false },
};

export default function PrintStationPage() {
  return <PrintStationClient />;
}
