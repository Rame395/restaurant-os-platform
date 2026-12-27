import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="max-w-[480px] w-full bg-white border border-line rounded-[6px] p-8 flex flex-col gap-4">
        <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-crimson">
          404 · Page not found
        </span>
        <h1 className="font-serif text-[30px] leading-tight font-semibold text-ink m-0">
          We couldn&apos;t find that page
        </h1>
        <p className="text-[14px] text-stone m-0">
          The link may have moved or expired. Explore our menu, view live offers, or reserve a table.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-2">
          <Link href="/" className="btn">
            Home
          </Link>
          <Link href="/menu" className="btn ghost">
            Menu
          </Link>
          <Link href="/reservations" className="btn ghost">
            Book a table
          </Link>
        </div>
      </div>
    </div>
  );
}
