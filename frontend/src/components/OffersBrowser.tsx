'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { OfferPublic, OfferType } from '@shabankyo/shared';
import { OfferCard } from './OfferCard';

type OfferTab = 'ALL' | OfferType;

export function OffersBrowser({ offers }: { offers: OfferPublic[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const [tab, setTab] = useState<OfferTab>('ALL');
  const barRef = useRef<HTMLDivElement | null>(null);
  const [inkStyle, setInkStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  useEffect(() => {
    const bar = barRef.current;
    const active = bar?.querySelector<HTMLButtonElement>('button.active');
    if (active) {
      setInkStyle({ left: active.offsetLeft, width: active.offsetWidth });
    }
  }, [tab, locale]);

  const filtered = offers.filter((o) => tab === 'ALL' || o.type === tab);
  const tabs: Array<[OfferTab, string]> = [
    ['ALL', 'tab_all'],
    ['FOOD', 'tab_food'],
    ['EVENT', 'tab_events'],
    ['PROMO', 'tab_promos'],
  ];

  return (
    <>
      <div className="mbar">
        <div className="wrap">
          <div className="tabs" ref={barRef}>
            {tabs.map(([val, key]) => (
              <button
                key={val}
                type="button"
                className={tab === val ? 'active' : ''}
                onClick={() => setTab(val)}
              >
                {t(key)}
              </button>
            ))}
            <span
              className="ink"
              style={{
                width: `${inkStyle.width}px`,
                transform: `translateX(${inkStyle.left}px)`,
              }}
            />
          </div>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap">
          <div className="cards3">
            {filtered.map((offer) => (
              <OfferCard key={offer.id} offer={offer} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
