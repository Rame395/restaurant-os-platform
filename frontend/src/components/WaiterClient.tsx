'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthSessionResponseSchema,
  calculateTotalsMinor,
  formatMoney,
  KitchenOrdersResponseSchema,
  PublicMenuResponseSchema,
  PublicSettingsResponseSchema,
  StaffFloorResponseSchema,
  StaffOrderViewSchema,
  type AuthUser,
  type MenuCategoryPublic,
  type MenuItemPublic,
  type PublicSettingsResponse,
  type StaffFloorTable,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { ServiceCallsBanner } from '@/components/ServiceCallsBanner';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectRealtimeStream } from '@/lib/realtime';

interface DraftLine {
  key: string;
  menuItemId: string;
  name: string;
  unitPriceMinor: number;
  isAskPrice: boolean;
  askPricePounds: string;
  qty: number;
  selectedOptionIds: string[];
  modifierLabels: string[];
  kitchenNote: string;
}

type WaiterViewTab = 'tables' | 'menu' | 'review';

export function WaiterClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PublicSettingsResponse | null>(null);
  const [categories, setCategories] = useState<MenuCategoryPublic[]>([]);
  const [floorTables, setFloorTables] = useState<StaffFloorTable[]>([]);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);

  const [tab, setTab] = useState<WaiterViewTab>('tables');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [searchQ, setSearchQ] = useState('');

  // Active order draft state
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [expectedVersion, setExpectedVersion] = useState<number | null>(null);
  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>('DINE_IN');
  const [tableNumber, setTableNumber] = useState<number | null>(null);
  const [guestName, setGuestName] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [sending, setSending] = useState(false);

  // Dish modifier modal
  const [modalDish, setModalDish] = useState<MenuItemPublic | null>(null);
  const [modalOpts, setModalOpts] = useState<Record<string, string>>({});
  const [modalQty, setModalQty] = useState(1);
  const [modalNote, setModalNote] = useState('');
  const [modalAskPounds, setModalAskPounds] = useState('');

  // Pre-Bill + Merchant QR modal
  const [qrBillOpen, setQrBillOpen] = useState(false);

  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastOn(false), 2600);
  }, []);

  const refreshLive = useCallback(async () => {
    const [ordRes, floorRes] = await Promise.all([
      apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema }),
      apiFetch('/api/v1/floor', { schema: StaffFloorResponseSchema }),
    ]);
    setOrders(ordRes.orders);
    setFloorTables(floorRes.tables);
  }, []);

  useEffect(() => {
    let active = true;
    let cleanupSse: (() => void) | undefined;
    Promise.all([
      apiFetch('/api/v1/auth/session', { schema: AuthSessionResponseSchema }),
      apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema }),
      apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema }),
    ])
      .then(async ([authRes, setRes, menuRes]) => {
        if (!active) return;
        if (!authRes.user) {
          router.replace('/staff/login');
          return;
        }
        setUser(authRes.user);
        setSettings(setRes);
        setCategories(menuRes.categories);
        await refreshLive();

        if (!active) return;
        cleanupSse = connectRealtimeStream(['kitchen', 'floor', 'pos'], {
          onEvent: () => {
            void refreshLive().catch(() => null);
          },
        });
      })
      .catch(() => {
        if (active) router.replace('/staff/login');
      });

    return () => {
      active = false;
      cleanupSse?.();
    };
  }, [refreshLive, router]);

  const allItems = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  const openOrdersByTable = useMemo(() => {
    const map = new Map<number, StaffOrderView>();
    for (const o of orders) {
      if (
        o.type === 'DINE_IN' &&
        o.tableNumber != null &&
        !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status) &&
        !o.isPaid
      ) {
        map.set(o.tableNumber, o);
      }
    }
    return map;
  }, [orders]);

  const floorNames = useMemo(() => {
    const names = Array.from(new Set(floorTables.map((t) => t.floorName).filter(Boolean)));
    return names;
  }, [floorTables]);

  const visibleTables = useMemo(() => {
    if (floorFilter === 'ALL') return floorTables;
    return floorTables.filter((t) => t.floorName === floorFilter);
  }, [floorTables, floorFilter]);

  const filteredMenu = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return allItems.filter((item) => {
      if (!item.isAvailable) return false;
      if (!q && catFilter !== 'all' && item.categoryKey !== catFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allItems, catFilter, searchQ]);

  const mapExistingOrderToDraft = (o: StaffOrderView) => {
    const mapped: DraftLine[] = o.lines
      .filter((l) => l.menuItemId)
      .map((l) => {
        const menuItem = allItems.find((i) => i.id === l.menuItemId);
        const optionIds: string[] = [];
        if (menuItem) {
          for (const g of menuItem.modifierGroups) {
            for (const opt of g.options) {
              if (
                l.modifiers.some((m) => m === opt.label || m === `+ ${opt.label}`)
              ) {
                optionIds.push(opt.id);
              }
            }
          }
        }
        return {
          key: `${l.menuItemId}|${optionIds.join(',')}|${l.kitchenNote ?? ''}|${l.unitPriceMinor}`,
          menuItemId: l.menuItemId!,
          name: l.name,
          unitPriceMinor: l.unitPriceMinor,
          isAskPrice: l.isAskPrice,
          askPricePounds: l.isAskPrice ? (l.unitPriceMinor / 100).toFixed(2) : '',
          qty: l.qty,
          selectedOptionIds: optionIds,
          modifierLabels: l.modifiers,
          kitchenNote: l.kitchenNote ?? '',
        };
      });
    setOrderId(o.id);
    setOrderNumber(o.orderNumber);
    setExpectedVersion(o.version);
    setOrderType(o.type === 'DINE_IN' ? 'DINE_IN' : 'TAKEAWAY');
    setTableNumber(o.tableNumber);
    setGuestName('');
    setLines(mapped);
  };

  const selectTableForOrder = (tbNumber: number) => {
    const existing = openOrdersByTable.get(tbNumber);
    if (existing) {
      mapExistingOrderToDraft(existing);
      toast(`Loaded Table ${tbNumber} · Order #${existing.orderNumber} (add-on ready)`);
    } else {
      setOrderId(null);
      setOrderNumber(null);
      setExpectedVersion(null);
      setOrderType('DINE_IN');
      setTableNumber(tbNumber);
      setGuestName('');
      setLines([]);
    }
    setTab('menu');
  };

  const startTakeaway = () => {
    setOrderId(null);
    setOrderNumber(null);
    setExpectedVersion(null);
    setOrderType('TAKEAWAY');
    setTableNumber(null);
    setGuestName('');
    setLines([]);
    setTab('menu');
  };

  const openDishOptions = (dish: MenuItemPublic) => {
    const defaults: Record<string, string> = {};
    for (const g of dish.modifierGroups) {
      const def = g.options.find((o) => o.isDefault) ?? g.options[0];
      if (def) defaults[g.id] = def.id;
    }
    setModalDish(dish);
    setModalOpts(defaults);
    setModalQty(1);
    setModalNote('');
    setModalAskPounds('');
  };

  const addConfiguredLine = (
    dish: MenuItemPublic,
    selectedOptionIds: string[],
    modifierLabels: string[],
    unitPriceMinor: number,
    qty: number,
    note: string,
    isAsk: boolean,
    askPounds: string,
  ) => {
    const key = `${dish.id}|${selectedOptionIds.join(',')}|${note.trim()}|${unitPriceMinor}`;
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, qty: next[idx]!.qty + qty };
        return next;
      }
      return [
        ...prev,
        {
          key,
          menuItemId: dish.id,
          name: dish.name,
          unitPriceMinor,
          isAskPrice: isAsk,
          askPricePounds: askPounds,
          qty,
          selectedOptionIds,
          modifierLabels,
          kitchenNote: note.trim(),
        },
      ];
    });
  };

  const quickTapDish = (dish: MenuItemPublic) => {
    if (dish.modifierGroups.length > 0 || dish.priceMinor === null) {
      openDishOptions(dish);
      return;
    }
    addConfiguredLine(dish, [], [], dish.priceMinor, 1, '', false, '');
    toast(`+1 ${dish.name}`);
  };

  const confirmModalAdd = () => {
    if (!modalDish) return;
    const isAsk = modalDish.priceMinor === null;
    const parsedAsk = parseFloat(modalAskPounds);
    if (isAsk && (!Number.isFinite(parsedAsk) || parsedAsk <= 0)) {
      toast(`Set a valid price for ${modalDish.name}`);
      return;
    }
    const baseMinor = isAsk ? Math.round(parsedAsk * 100) : (modalDish.priceMinor ?? 0);
    const chosenIds: string[] = [];
    const labels: string[] = [];
    let extra = 0;
    for (const g of modalDish.modifierGroups) {
      const optId = modalOpts[g.id];
      const opt = g.options.find((o) => o.id === optId);
      if (opt) {
        chosenIds.push(opt.id);
        extra += opt.priceMinor;
        labels.push(g.key === 'base' && opt.priceMinor > 0 ? `+ ${opt.label}` : opt.label);
      }
    }
    addConfiguredLine(
      modalDish,
      chosenIds,
      labels,
      baseMinor + extra,
      modalQty,
      modalNote,
      isAsk,
      modalAskPounds,
    );
    setModalDish(null);
  };

  const totals = useMemo(() => {
    const vatRateBp = settings?.vatRateBp ?? 2000;
    const pricesIncludeVat = settings?.pricesIncludeVat ?? true;
    return calculateTotalsMinor(
      lines.map((l) => ({
        unitPriceMinor: l.isAskPrice
          ? Math.max(0, Math.round((parseFloat(l.askPricePounds) || 0) * 100))
          : l.unitPriceMinor,
        qty: l.qty,
      })),
      { vatRateBp, pricesIncludeVat },
    );
  }, [lines, settings]);

  const itemCount = useMemo(() => lines.reduce((s, l) => s + l.qty, 0), [lines]);

  const qtyByItemId = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of lines) {
      m.set(l.menuItemId, (m.get(l.menuItemId) ?? 0) + l.qty);
    }
    return m;
  }, [lines]);

  const sendOrderKot = async () => {
    if (lines.length === 0) return;
    if (orderType === 'DINE_IN' && tableNumber == null) {
      toast('Select a dining table first');
      setTab('tables');
      return;
    }

    setSending(true);
    try {
      const payload = {
        type: orderType,
        tableNumber: orderType === 'DINE_IN' ? tableNumber : null,
        guestName: guestName.trim() || undefined,
        lines: lines.map((l) => ({
          menuItemId: l.menuItemId,
          qty: l.qty,
          selectedOptionIds: l.selectedOptionIds,
          kitchenNote: l.kitchenNote || undefined,
          askPriceMinor: l.isAskPrice
            ? Math.round((parseFloat(l.askPricePounds) || 0) * 100)
            : undefined,
        })),
        discountPercentOff: 0,
        discountFixedMinor: 0,
        serviceChargeBp: 0,
        ...(expectedVersion != null ? { expectedVersion } : {}),
      };

      const saved = orderId
        ? await apiFetch(`/api/v1/pos/orders/${orderId}`, {
            method: 'PUT',
            body: payload,
            schema: StaffOrderViewSchema,
          })
        : await apiFetch('/api/v1/pos/orders', {
            method: 'POST',
            body: payload,
            schema: StaffOrderViewSchema,
          });

      setOrderId(saved.id);
      setOrderNumber(saved.orderNumber);
      setExpectedVersion(saved.version);
      await refreshLive();
      toast(
        orderId
          ? `Updated #${saved.orderNumber} · Delta KOT sent!`
          : `Order #${saved.orderNumber} sent to kitchen!`,
      );
      setTab('tables');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to send order');
    } finally {
      setSending(false);
    }
  };

  if (!user || !settings) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading Waiter Pad…
      </div>
    );
  }

  const sym = settings.currencySymbol;

  return (
    <div className="min-h-screen bg-canvas flex flex-col pb-20">
      <StaffBar
        user={user}
        rightSlot={
          <span className="px-2.5 py-1 rounded-[4px] bg-white text-ink text-[12px] font-bold">
            {orderType === 'DINE_IN'
              ? tableNumber != null
                ? `Table ${tableNumber}${orderNumber ? ` · #${orderNumber}` : ''}`
                : 'Pick Table'
              : `Takeaway${orderNumber ? ` · #${orderNumber}` : ''}`}
          </span>
        }
      />

      <ServiceCallsBanner />

      {/* Mobile Step Switcher */}
      <div className="bg-white border-b border-line px-3 py-2 sticky top-[56px] z-30">
        <div className="max-w-[780px] mx-auto grid grid-cols-3 gap-1.5">
          {(
            [
              ['tables', '1. Tables'],
              ['menu', '2. Menu'],
              ['review', `3. Ticket (${itemCount})`],
            ] as Array<[WaiterViewTab, string]>
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`h-[42px] rounded-[4px] border text-[13px] font-bold transition-colors ${
                tab === k
                  ? 'bg-ink border-ink text-white'
                  : 'bg-canvas border-line text-ink hover:bg-linen'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <main className="max-w-[780px] w-full mx-auto px-3 py-4 grid gap-4">
        {/* Step 1: Tables Grid */}
        {tab === 'tables' && (
          <section className="grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFloorFilter('ALL')}
                  className={`h-[34px] px-3 rounded-[4px] border text-[12px] font-bold ${
                    floorFilter === 'ALL'
                      ? 'bg-ink border-ink text-white'
                      : 'bg-white border-line text-ink'
                  }`}
                >
                  All Floors ({floorTables.length})
                </button>
                {floorNames.map((fn) => (
                  <button
                    key={fn}
                    type="button"
                    onClick={() => setFloorFilter(fn)}
                    className={`h-[34px] px-3 rounded-[4px] border text-[12px] font-bold ${
                      floorFilter === fn
                        ? 'bg-ink border-ink text-white'
                        : 'bg-white border-line text-ink'
                    }`}
                  >
                    {fn}
                  </button>
                ))}
              </div>
              <button type="button" className="btn dark sm" onClick={startTakeaway}>
                + Takeaway Order
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {visibleTables.map((tb) => {
                const openOrder = openOrdersByTable.get(tb.tableNumber);
                const isSelected = orderType === 'DINE_IN' && tableNumber === tb.tableNumber;
                const statusBg =
                  tb.status === 'OCCUPIED'
                    ? 'border-l-4 border-l-crimson'
                    : tb.status === 'RESERVED'
                      ? 'border-l-4 border-l-res'
                      : tb.status === 'NEEDS_CLEANING'
                        ? 'border-l-4 border-l-stone'
                        : 'border-l-4 border-l-ok';
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => selectTableForOrder(tb.tableNumber)}
                    className={`p-3.5 rounded-[6px] border text-left grid gap-1.5 transition-colors ${statusBg} ${
                      isSelected
                        ? 'bg-linen border-ink'
                        : 'bg-white border-line hover:bg-linen'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <b className="font-serif text-[20px] text-ink">T{tb.tableNumber}</b>
                      <span className="text-[11px] font-bold uppercase text-stone">
                        {tb.seats}p
                      </span>
                    </div>
                    <div className="text-[11.5px] font-bold uppercase tracking-[0.06em]">
                      {openOrder ? (
                        <span className="text-crimson">
                          #{openOrder.orderNumber} · {formatMoney(openOrder.totalMinor, sym)}
                        </span>
                      ) : (
                        <span
                          className={
                            tb.status === 'AVAILABLE'
                              ? 'text-ok'
                              : tb.status === 'RESERVED'
                                ? 'text-res'
                                : 'text-stone'
                          }
                        >
                          {tb.status.replace('_', ' ')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-stone truncate">{tb.zoneName}</div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Step 2: Fast Touch Menu */}
        {tab === 'menu' && (
          <section className="grid gap-3">
            <div className="relative">
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Quick search dishes (e.g. momo, pad thai, coke)…"
                aria-label="Search menu dishes"
                className="inp w-full"
                style={{ height: 46, paddingRight: 40 }}
              />
              {searchQ && (
                <button
                  type="button"
                  onClick={() => setSearchQ('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-[4px] bg-linen text-ink font-bold"
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCatFilter('all')}
                className={`h-[36px] px-3 rounded-[4px] border text-[12.5px] font-bold shrink-0 ${
                  catFilter === 'all'
                    ? 'bg-crimson border-crimson text-white'
                    : 'bg-white border-line text-ink'
                }`}
              >
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatFilter(c.key)}
                  className={`h-[36px] px-3 rounded-[4px] border text-[12.5px] font-bold shrink-0 ${
                    catFilter === c.key
                      ? 'bg-crimson border-crimson text-white'
                      : 'bg-white border-line text-ink'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {filteredMenu.map((item) => {
                const count = qtyByItemId.get(item.id) ?? 0;
                const hasOpts = item.modifierGroups.length > 0 || item.priceMinor === null;
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-[6px] border bg-white flex items-center justify-between gap-2 ${
                      count > 0 ? 'border-crimson bg-linen' : 'border-line'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => quickTapDish(item)}
                      className="flex-1 text-left min-w-0 py-1"
                    >
                      <div className="font-bold text-[15px] text-ink leading-snug">
                        {item.name}
                      </div>
                      <div className="text-[12.5px] font-semibold text-crimson mt-0.5 flex items-center gap-2">
                        <span>
                          {item.priceMinor == null
                            ? 'Ask price'
                            : formatMoney(item.priceMinor, sym)}
                        </span>
                        {hasOpts && (
                          <span className="px-1.5 py-0.2 rounded-[3px] bg-canvas border border-line text-[10.5px] text-stone">
                            Options
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {count > 0 && (
                        <span className="w-7 h-7 rounded-full bg-crimson text-white text-[13px] font-bold flex items-center justify-center">
                          {count}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => quickTapDish(item)}
                        className="w-11 h-11 rounded-[4px] bg-ink text-white font-bold text-[18px] flex items-center justify-center"
                        aria-label={`Add ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Step 3: Ticket Review & Send */}
        {tab === 'review' && (
          <section className="grid gap-3">
            <div className="panel grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <h1 className="h3" style={{ marginBottom: 0 }}>
                    {orderType === 'DINE_IN'
                      ? tableNumber != null
                        ? `Table ${tableNumber}`
                        : 'No Table Selected'
                      : 'Takeaway Order'}
                    {orderNumber ? ` · #${orderNumber}` : ' · New'}
                  </h1>
                  <p className="text-[12px] text-stone">
                    {orderId
                      ? 'Saving changes will send ONLY newly added / removed items to the kitchen (Delta KOT).'
                      : 'Sending creates an order on POS & Kitchen and queues a thermal KOT/BOT slip.'}
                  </p>
                </div>
                {orderType === 'DINE_IN' && (
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setTab('tables')}
                  >
                    Switch Table
                  </button>
                )}
              </div>

              <label className="field">
                <span>Guest Name (optional)</span>
                <input
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Guest name"
                />
              </label>

              {lines.length === 0 ? (
                <div className="py-6 text-center grid gap-2">
                  <p className="text-[14px] text-stone">No dishes on this ticket yet.</p>
                  <button type="button" className="btn dark mx-auto" onClick={() => setTab('menu')}>
                    Browse Menu
                  </button>
                </div>
              ) : (
                <div className="grid gap-2">
                  {lines.map((line, idx) => (
                    <div
                      key={line.key}
                      className="p-2.5 rounded-[4px] border border-line bg-canvas flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[14px] text-ink">{line.name}</div>
                        {line.modifierLabels.length > 0 && (
                          <div className="text-[12px] text-stone">
                            {line.modifierLabels.join(' · ')}
                          </div>
                        )}
                        {line.kitchenNote && (
                          <div className="text-[12px] font-bold text-res">
                            Note: {line.kitchenNote}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="qty">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() =>
                              setLines((prev) => {
                                const next = [...prev];
                                const cur = next[idx]!;
                                if (cur.qty <= 1) next.splice(idx, 1);
                                else next[idx] = { ...cur, qty: cur.qty - 1 };
                                return next;
                              })
                            }
                          >
                            <Icon name="minus" />
                          </button>
                          <span>{line.qty}</span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() =>
                              setLines((prev) => {
                                const next = [...prev];
                                next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
                                return next;
                              })
                            }
                          >
                            <Icon name="plus" />
                          </button>
                        </div>
                        <b className="text-[13.5px] min-w-[60px] text-right">
                          {formatMoney(
                            (line.isAskPrice
                              ? Math.round((parseFloat(line.askPricePounds) || 0) * 100)
                              : line.unitPriceMinor) * line.qty,
                            sym,
                          )}
                        </b>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between pt-2 border-t border-line text-[16px] font-bold">
                <span>Estimated Total</span>
                <span>{formatMoney(totals.totalMinor, sym)}</span>
              </div>

              <div className="grid gap-2">
                <button
                  type="button"
                  disabled={sending || lines.length === 0}
                  onClick={() => void sendOrderKot()}
                  className="btn w-full justify-center"
                  style={{ height: 50, fontSize: 16 }}
                >
                  {sending
                    ? 'Sending…'
                    : orderId
                      ? 'Send Add-On / Update KOT'
                      : 'Send Order & Print KOT'}
                </button>

                {orderId && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      className="btn dark"
                      onClick={async () => {
                        try {
                          const res = await apiFetch<{ jobs: Array<{ ticketNumber: string }> }>(
                            `/api/v1/print/orders/${orderId}/reprint`,
                            { method: 'POST' },
                          );
                          const nums = res.jobs.map((j) => j.ticketNumber).join(', ');
                          toast(nums ? `Sent ${nums} to printer` : 'Queued KOT reprint');
                        } catch (err) {
                          toast(err instanceof ApiClientError ? err.message : 'Reprint failed');
                        }
                      }}
                    >
                      Reprint KOT
                    </button>
                    <button
                      type="button"
                      className="btn ghost"
                      onClick={() => setQrBillOpen(true)}
                    >
                      Show Bill + QR
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Sticky Bottom Summary Bar on Tables/Menu steps */}
      {tab !== 'review' && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-ink text-white border-t border-line px-4 py-2.5">
          <div className="max-w-[780px] mx-auto flex items-center justify-between gap-3">
            <div>
              <div className="text-[12px] text-[#D9D3C8] font-semibold">
                {orderType === 'DINE_IN'
                  ? tableNumber != null
                    ? `Table ${tableNumber}${orderNumber ? ` · #${orderNumber}` : ''}`
                    : 'No table selected'
                  : 'Takeaway'}
              </div>
              <b className="text-[16px]">
                {itemCount} item{itemCount === 1 ? '' : 's'} · {formatMoney(totals.totalMinor, sym)}
              </b>
            </div>
            <button
              type="button"
              onClick={() => setTab('review')}
              className="btn"
              style={{ height: 42 }}
            >
              Review &amp; Send →
            </button>
          </div>
        </div>
      )}

      {/* Modifier Bottom Sheet / Modal */}
      {modalDish && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setModalDish(null)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>{modalDish.name}</h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setModalDish(null)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body form">
              {modalDish.priceMinor === null && (
                <label className="field">
                  <span>Custom Price ({sym}) *</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={modalAskPounds}
                    onChange={(e) => setModalAskPounds(e.target.value)}
                    placeholder="0.00"
                  />
                </label>
              )}
              {modalDish.modifierGroups.map((g) => (
                <div key={g.id}>
                  <span className="tk-lbl">{g.name}</span>
                  <div className="seg sm" style={{ flexWrap: 'wrap' }}>
                    {g.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={modalOpts[g.id] === opt.id ? 'active' : ''}
                        onClick={() => setModalOpts((prev) => ({ ...prev, [g.id]: opt.id }))}
                      >
                        {opt.label}
                        {opt.priceMinor > 0 ? ` (+${formatMoney(opt.priceMinor, sym)})` : ''}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="grid2">
                <label className="field">
                  <span>Quantity</span>
                  <div className="qty">
                    <button
                      type="button"
                      onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    >
                      <Icon name="minus" />
                    </button>
                    <span>{modalQty}</span>
                    <button type="button" onClick={() => setModalQty((q) => q + 1)}>
                      <Icon name="plus" />
                    </button>
                  </div>
                </label>
              </div>
              <label className="field">
                <span>Kitchen / Allergy Note</span>
                <input
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="e.g. No peanuts, less spicy…"
                />
              </label>
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn ghost flex-1"
                onClick={() => setModalDish(null)}
              >
                Cancel
              </button>
              <button type="button" className="btn flex-1" onClick={confirmModalAdd}>
                Add to Ticket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-Bill + Merchant QR Show-at-Table Modal */}
      {qrBillOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setQrBillOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true" style={{ width: 'min(420px, 100%)' }}>
            <div className="ov-head">
              <h2>
                {tableNumber ? `Table ${tableNumber} Bill` : 'Order Bill'} · #
                {orderNumber ?? 'Draft'}
              </h2>
              <button
                type="button"
                className="xbtn"
                onClick={() => setQrBillOpen(false)}
                aria-label="Close"
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body grid gap-4 text-center">
              <div className="p-4 rounded-[4px] bg-canvas border border-line">
                <div className="text-[12px] font-bold uppercase tracking-[0.1em] text-stone">
                  Amount Due
                </div>
                <div className="font-serif text-[32px] text-ink">
                  {formatMoney(totals.totalMinor, sym)}
                </div>
              </div>

              {settings.qrPayImageUrl ? (
                <div className="grid justify-items-center gap-2 p-3 border border-line rounded-[4px] bg-white">
                  <img
                    src={settings.qrPayImageUrl}
                    alt={settings.qrPayLabel ?? 'Merchant Payment QR'}
                    className="w-56 h-56 object-contain border border-line rounded-[4px]"
                  />
                  <p className="text-[13px] font-bold text-ink">
                    {settings.qrPayLabel ?? 'Scan to Pay (Fonepay / eSewa / QR)'}
                  </p>
                  <p className="text-[12px] text-stone">
                    Show this screen to the guest at the table; counter staff marks it paid under QR Pay.
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-stone">
                  No merchant QR image uploaded yet — add one under Admin → Settings &amp; Displays → Kitchen Printer &amp; KOT / BOT Settings.
                </p>
              )}
            </div>
            <div className="ov-foot" style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn dark flex-1"
                onClick={() => setQrBillOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`toast ${toastOn ? 'on' : ''}`} role="status">
        {toastMsg}
      </div>
    </div>
  );
}
