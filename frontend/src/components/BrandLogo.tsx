'use client';

import { useEffect, useState } from 'react';

interface BrandLogoProps {
  className?: string;
  inverted?: boolean;
  logoUrl?: string | null;
  alt?: string;
}

export function BrandLogo({
  className = 'w-10 h-10',
  inverted = false,
  logoUrl = null,
  alt = 'Restaurant logo',
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  if (logoUrl && !imgFailed) {
    return (
      <span
        className={`inline-flex shrink-0 overflow-hidden rounded-[10px] border ${
          inverted ? 'border-white bg-white' : 'border-line bg-white'
        } ${className}`.trim()}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={logoUrl}
          alt={alt}
          className="w-full h-full object-cover"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  const bg = inverted ? '#FFFFFF' : 'var(--crimson, #9E1B1B)';
  const fg = inverted ? 'var(--crimson, #9E1B1B)' : '#FFFFFF';

  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect width="48" height="48" rx="10" fill={bg} />
      <g
        fill="none"
        stroke={fg}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 27h30c0 6-6 10-15 10S9 33 9 27z" />
        <path d="M18 40h12" />
        <path d="M14 27c0-4 3-6.5 6.5-6.5 2 0 3.2 1 4 2.2 1-1.2 2.8-1.8 4.6-1.2 2.3.8 3.4 3 3.4 5.5" />
        <path d="M22.5 22 35 8.5M27 22.5 39.5 12" />
      </g>
    </svg>
  );
}
