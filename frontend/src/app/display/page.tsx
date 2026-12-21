import type { Metadata } from 'next';
import { HallDisplayClient } from '@/components/HallDisplayClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Hall Display',
  robots: { index: false, follow: false },
};

export default function HallDisplayPage() {
  return <HallDisplayClient />;
}
