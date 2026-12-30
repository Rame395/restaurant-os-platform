'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatMoney, type MenuCategoryPublic, type MenuItemPublic } from '@shabankyo/shared';
import { ArtworkFrame } from './ArtworkFrame';
import { useBasket } from './BasketProvider';
import { CallStaffSheet } from './CallStaffSheet';
import { Icon } from './Icon';

export function MenuBrowser({
  categories,
  initialCategory,
  initialQuery,
  initialDealsOnly,
}: {
  categories: MenuCategoryPublic[];
  initialCategory?: string;
  initialQuery?: string;
  initialDealsOnly?: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const { basket, tables, openDish, quickAddDish, settings } = useBasket();
  const validInitialCat =
    initialCategory && categories.some((c) => c.key === initialCategory) ? initialCategory : 'all';
  const [activeCat, setActiveCat] = useState<string>(validInitialCat);
  const [query, setQuery] = useState(initialQuery ?? '');
  const [specialsOnly, setSpecialsOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(Boolean(initialDealsOnly));
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [callStaffOpen, setCallStaffOpen] = useState(false);
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const [inkStyle, setInkStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  useEffect(() => {
    setActiveCat(
      initialCategory && categories.some((c) => c.key === initialCategory)
        ? initialCategory
        : 'all',
    );
  }, [initialCategory, categories]);

  useEffect(() => {
    if (initialQuery !== undefined) {
      setQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (initialDealsOnly !== undefined) {
      setDealsOnly(Boolean(initialDealsOnly));
    }
  }, [initialDealsOnly]);

  useEffect(() => {
    const bar = tabBarRef.current;
    if (!bar) return;
    const activeBtn = bar.querySelector<HTMLButtonElement>('button.active');
    if (activeBtn) {
      setInkStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
      activeBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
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

  const totalDishCount = useMemo(
    () => categories.reduce((sum, c) => sum + c.items.length, 0),
    [categories],
  );

  const hasAnySpecials = useMemo(
    () => categories.some((c) => c.items.some((i) => i.isSpecial)),
    [categories],
  );

  const dealsCount = useMemo(
    () =>
      categories.reduce(
        (sum, c) =>
          sum + c.items.filter((i) => Boolean(i.offerBadge && i.originalPriceMinor != null)).length,
        0,
      ),
    [categories],
  );

  const qtyByItemId = useMemo(() => {
    const map: Record<string, number> = {};
    for (const line of basket.lines) {
      map[line.menuItemId] = (map[line.menuItemId] ?? 0) + line.qty;
    }
    return map;
  }, [basket.lines]);

  const filteredCategories = useMemo(() => {
    const q = query.trim().toLowerCase();
    return categories
      .filter((c) => activeCat === 'all' || c.key === activeCat)
      .map((c) => {
        const catTitle = c.translations[locale] || c.name;
        const items = c.items.filter((item) => {
          if (specialsOnly && !item.isSpecial) return false;
          if (dealsOnly && !(item.offerBadge && item.originalPriceMinor != null)) return false;
          if (!q) return true;
          return (
            item.name.toLowerCase().includes(q) ||
            (item.description?.toLowerCase().includes(q) ?? false) ||
            c.name.toLowerCase().includes(q) ||
            catTitle.toLowerCase().includes(q)
          );
        });
        return { ...c, items };
      })
      .filter((c) => c.items.length > 0);
  }, [categories, activeCat, query, specialsOnly, dealsOnly, locale]);

  const visibleDishCount = useMemo(
    () => filteredCategories.reduce((sum, c) => sum + c.items.length, 0),
    [filteredCategories],
  );

  const isFiltered = Boolean(query.trim() || specialsOnly || dealsOnly || activeCat !== 'all');

  const resetFilters = () => {
    setActiveCat('all');
    setQuery('');
    setSpecialsOnly(false);
    setDealsOnly(false);
  };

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
    return [item.description?.trim() || '', modHint, stockNote].filter(Boolean).join(' · ');
  };

  const renderDishCard = (item: MenuItemPublic) => {
    const inBasketQty = qtyByItemId[item.id] ?? 0;
    return (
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
        <div className="dish-media">
          <ArtworkFrame
            artKey={item.slug}
            label={`${t('photo')} · ${item.name}`}
            imageUrl={item.imageUrl}
            isSpecial={item.isSpecial}
          />
        </div>
        <div className="dish-body">
          <div className="dish-title-row">
            <h3>{item.name}</h3>
            {(item.isSpecial || !item.isAvailable || item.offerBadge) && (
              <div className="dish-badges">
                {item.offerBadge && <span className="offer-chip">{item.offerBadge}</span>}
                {item.isSpecial && <span className="dish-badge special">Special</span>}
                {!item.isAvailable && <span className="dish-badge sold">{t('unavailable')}</span>}
              </div>
            )}
          </div>
          <p className="hint">{hintFor(item)}</p>
          <div className="row">
            {item.priceMinor == null ? (
              <span className="askp">{t('ask')}</span>
            ) : (
              <span className="price inline-flex items-baseline gap-1.5 flex-wrap">
                <span>{formatMoney(item.priceMinor, settings.currencySymbol)}</span>
                {item.originalPriceMinor != null && (
                  <span className="price-orig">
                    {formatMoney(item.originalPriceMinor, settings.currencySymbol)}
                  </span>
                )}
              </span>
            )}
            {settings.featureFlags.onlineOrdering && (
              <button
                type="button"
                className={`addbtn ${inBasketQty > 0 ? 'in-basket' : ''}`}
                disabled={!item.isAvailable}
                aria-label={
                  inBasketQty > 0 ? `${t('add_basket')} (${inBasketQty})` : t('add_basket')
                }
                onClick={(e) => {
                  e.stopPropagation();
                  quickAddDish(item, t('added'));
                }}
              >
                {inBasketQty > 0 ? <span className="num">{inBasketQty}</span> : <Icon name="plus" />}
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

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
              <span>{t('cat_all')}</span>
              <em className="tab-cnt num">{totalDishCount}</em>
            </button>
            {categories.map((cat) => (
              <button
                key={cat.key}
                type="button"
                className={activeCat === cat.key ? 'active' : ''}
                onClick={() => setActiveCat(cat.key)}
              >
                <span>{cat.translations[locale] || cat.name}</span>
                <em className="tab-cnt num">{cat.items.length}</em>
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

          <div className="mbar-tools">
            <label className="search">
              <Icon name="search" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('search_ph')}
                aria-label={t('search_ph')}
              />
              {query && (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear search"
                  onClick={() => setQuery('')}
                >
                  <Icon name="x" />
                </button>
              )}
            </label>

            {dealsCount > 0 && (
              <button
                type="button"
                className={`mfilter-pill ${dealsOnly ? 'active' : ''}`}
                aria-pressed={dealsOnly}
                onClick={() => setDealsOnly((v) => !v)}
              >
                Deals ({dealsCount})
              </button>
            )}

            {hasAnySpecials && (
              <button
                type="button"
                className={`mfilter-pill ${specialsOnly ? 'active' : ''}`}
                aria-pressed={specialsOnly}
                onClick={() => setSpecialsOnly((v) => !v)}
              >
                Specials
              </button>
            )}

            <button
              type="button"
              className="mcat-open-btn"
              onClick={() => setSectionsOpen(true)}
            >
              <span>Sections</span>
              <em className="num">{categories.length}</em>
            </button>

            {settings.featureFlags.serviceCalls && (
              <button
                type="button"
                className="mcall-btn"
                onClick={() => setCallStaffOpen(true)}
              >
                Call Staff
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="wrap" style={{ paddingBottom: 112 }}>
        {isFiltered && (
          <div className="mfilter-summary">
            <span>
              Showing <b className="num">{visibleDishCount}</b>{' '}
              {visibleDishCount === 1 ? 'dish' : 'dishes'}
              {dealsOnly ? ' · Deals' : ''}
              {specialsOnly ? ' · Specials' : ''}
              {query.trim() ? ` · “${query.trim()}”` : ''}
            </span>
            <button type="button" onClick={resetFilters}>
              Reset
            </button>
          </div>
        )}

        {filteredCategories.length === 0 ? (
          <div className="empty">
            <p>{t('no_results')}</p>
            {isFiltered && (
              <button type="button" className="btn sm ghost mt-4" onClick={resetFilters}>
                Show all dishes
              </button>
            )}
          </div>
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
                  <h2 className="h2" style={{ fontSize: 'clamp(24px,3vw,36px)' }}>
                    {catTitle}
                  </h2>
                  <span className="mgroup-count num">{cat.items.length}</span>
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

      {/* All Sections Jump Bottom-Sheet */}
      <div className={`ov ${sectionsOpen ? 'open' : ''}`} aria-hidden={!sectionsOpen}>
        <div className="ov-bg" onClick={() => setSectionsOpen(false)} />
        <div className="modal mcat-sheet" role="dialog" aria-modal="true" aria-label="Menu sections">
          <div className="ov-head">
            <h2>Browse Sections</h2>
            <button
              type="button"
              className="xbtn"
              onClick={() => setSectionsOpen(false)}
              aria-label={t('close')}
            >
              <Icon name="x" />
            </button>
          </div>
          <div className="ov-body">
            <div className="mcat-grid">
              <button
                type="button"
                className={`mcat-tile ${activeCat === 'all' ? 'active' : ''}`}
                onClick={() => {
                  setActiveCat('all');
                  setSectionsOpen(false);
                }}
              >
                <span>{t('cat_all')}</span>
                <em className="num">{totalDishCount}</em>
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  className={`mcat-tile ${activeCat === cat.key ? 'active' : ''}`}
                  onClick={() => {
                    setActiveCat(cat.key);
                    setSectionsOpen(false);
                  }}
                >
                  <span>{cat.translations[locale] || cat.name}</span>
                  <em className="num">{cat.items.length}</em>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <CallStaffSheet
        open={callStaffOpen}
        onClose={() => setCallStaffOpen(false)}
        tableNumber={basket.tableNumber}
        qrSig={basket.qrSig}
        tables={tables}
      />
    </>
  );
}
