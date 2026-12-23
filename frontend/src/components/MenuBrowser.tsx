'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoney, type MenuCategoryPublic, type MenuItemPublic } from '@shabankyo/shared';
import { ArtworkFrame } from './ArtworkFrame';
import { useBasket } from './BasketProvider';
import { Icon } from './Icon';

export function MenuBrowser({ categories }: { categories: MenuCategoryPublic[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const { openDish, quickAddDish, settings } = useBasket();
  const [activeCat, setActiveCat] = useState<string>('all');
  const [query, setQuery] = useState('');
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const [inkStyle, setInkStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const activeBtn = bar.querySelector<HTMLButtonElement>('button.active');
    if (activeBtn) {
      setInkStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
    }
  }, [activeCat, locale]);

  useEffect(() => {
    const onResize = () => {
      const bar = tabBarRef.current;
      const activeBtn = bar?.querySelector<HTMLButtonElement>('button.active');
      if (activeBtn) {
        setInkStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((c) => activeCat === 'all' || c.key === activeCat)
      .map((c) => {
        const catTitle = c.translations[locale] || c.name;
        const items = c.items.filter(
          (item) =>
            !q ||
            item.name.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q) ||
            catTitle.toLowerCase().includes(q),
        );
        return { ...c, items };
      })
      .filter((c) => c.items.length > 0);
  }, [categories, activeCat, query, locale]);

  const hintFor = (item: MenuItemPublic): string => {
    if (!item.isAvailable) return t('unavailable');
    const stockNote =
      item.stockRemaining != null && item.stockRemaining > 0 && item.stockRemaining <= 5
        ? `Only ${item.stockRemaining} left`
        : '';
    const keys = new Set(item.modifierGroups.map((g) => g.key));
    const modHint = keys.has('protein')
      ? t('hint_protein')
      : keys.has('spice')
        ? t('hint_spice')
        : '';
    return [modHint, stockNote].filter(Boolean).join(' · ');
  };

  const renderDishCard = (item: MenuItemPublic) => (
    <article
      key={item.id}
      className={`dish hov ${item.isAvailable ? '' : 'opacity-55 cursor-not-allowed'}`}
      tabIndex={0}
      role="button"
      aria-label={item.name}
      onClick={() => openDish(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDish(item);
        }
      }}
    >
      <ArtworkFrame
        artKey={item.slug}
        label={`${t('photo')} · ${item.name}`}
        imageUrl={item.imageUrl}
        isSpecial={item.isSpecial}
      />
      <h3>{item.name}</h3>
      <p className="hint">{hintFor(item)}</p>
      <div className="row">
        {item.priceMinor == null ? (
          <span className="askp">{t('ask')}</span>
        ) : (
          <span className="price">{formatMoney(item.priceMinor, settings.currencySymbol)}</span>
        )}
        <button
          type="button"
          className="addbtn"
          disabled={!item.isAvailable}
          aria-label={t('add_basket')}
          onClick={(e) => {
            e.stopPropagation();
            quickAddDish(item, t('added'));
          }}
        >
          <Icon name="plus" />
        </button>
      </div>
    </article>
  );

  return (
    <>
      <div className="mbar">
        <div className="wrap">
          <div className="tabs" ref={tabBarRef}>
            <button
              type="button"
              className={activeCat === 'all' ? 'active' : ''}
              onClick={() => setActiveCat('all')}
            >
              {t('cat_all')}
            </button>
            {categories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                className={activeCat === cat.key ? 'active' : ''}
                onClick={(e) => {
                  setActiveCat(cat.key);
                  e.currentTarget.scrollIntoView({
                    inline: 'center',
                    block: 'nearest',
                    behavior: 'smooth',
                  });
                }}
              >
                {cat.translations[locale] || cat.name}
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

          <label className="search">
            <Icon name="search" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('search_ph')}
              aria-label={t('search_ph')}
            />
          </label>
        </div>
      </div>

      <div className="wrap" style={{ paddingBottom: 96 }}>
        {filteredCategories.length === 0 ? (
          <p className="empty">{t('no_results')}</p>
        ) : (
          filteredCategories.map((cat) => {
            const catTitle = cat.translations[locale] || cat.name;
            const note = cat.noteKey ? t(cat.noteKey) : '';
            const subgroups = Array.from(
              new Set(cat.items.map((i) => i.subgroup).filter((s): s is string => Boolean(s))),
            );

            return (
              <section key={cat.key} className="mgroup">
                <div className="mgroup-head">
                  <h2 className="h2" style={{ fontSize: 'clamp(26px,3vw,36px)' }}>
                    {catTitle}
                  </h2>
                  {note && <p>{note}</p>}
                </div>

                <div className="dishes">
                  {subgroups.length > 0
                    ? subgroups.map((sub) => {
                        const groupItems = cat.items.filter((i) => i.subgroup === sub);
                        if (groupItems.length === 0) return null;
                        return (
                          <div key={sub} className="contents">
                            <div className="msub">{t(`sub_${sub}`)}</div>
                            {groupItems.map(renderDishCard)}
                          </div>
                        );
                      })
                    : cat.items.map(renderDishCard)}
                </div>
              </section>
            );
          })
        )}
      </div>
    </>
  );
}
