import type { Metadata } from 'next';
import { WaiterClient } from '@/components/WaiterClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Waiter Order Pad',
  robots: { index: false, follow: false },
};

export default function WaiterPage() {
  return <WaiterClient />;
}
