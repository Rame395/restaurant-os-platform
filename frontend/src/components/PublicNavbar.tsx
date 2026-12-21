import Link from 'next/link';
import { BrandLogo } from './BrandLogo';

interface PublicNavbarProps {
  brandName: string;
  tagline: string;
}

export function PublicNavbar({ brandName, tagline }: PublicNavbarProps) {
  return (
    <header className="sticky top-0 z-50 h-[68px] bg-canvas border-b border-line">
      <div className="max-w-[1400px] mx-auto h-full px-6 flex items-center gap-7">
        <Link href="/" className="flex items-center gap-3 flex-none" aria-label={`${brandName} home`}>
          <BrandLogo className="w-10 h-10" />
          <span>
            <b className="block text-[18px] font-bold tracking-[0.08em] leading-none uppercase">
              {brandName}
            </b>
            <small className="hidden sm:block text-[8.5px] font-semibold tracking-[0.1em] text-stone mt-[5px] uppercase">
              {tagline}
            </small>
          </span>
        </Link>

        <nav className="hidden lg:flex gap-6 mx-auto text-[14px] font-semibold text-stone" aria-label="Main">
          <Link href="/" className="text-ink py-2 border-b-2 border-crimson">
            Home
          </Link>
          <span className="py-2 opacity-60 cursor-default" title="Available in Phase 2">
            Menu
          </span>
          <span className="py-2 opacity-60 cursor-default" title="Available in Phase 2">
            Offers
          </span>
          <span className="py-2 opacity-60 cursor-default" title="Available in Phase 3">
            Reservations
          </span>
          <span className="py-2 opacity-60 cursor-default" title="Available in Phase 2">
            Our Story
          </span>
          <span className="py-2 opacity-60 cursor-default" title="Available in Phase 2">
            Contact
          </span>
        </nav>

        <div className="ml-auto lg:ml-0 flex items-center gap-4 flex-none">
          <Link
            href="/staff/login"
            className="text-[12px] font-medium text-stone border-b border-line hover:text-ink hover:border-ink transition-colors"
          >
            Staff Portal
          </Link>
        </div>
      </div>
    </header>
  );
}
