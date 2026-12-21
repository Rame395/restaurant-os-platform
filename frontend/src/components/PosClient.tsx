'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthResponseSchema,
  calculateTotalsMinor,
  formatMoney,
  HeldTicketsListResponseSchema,
  KitchenOrdersResponseSchema,
  PublicMenuResponseSchema,
  PublicSettingsResponseSchema,
  StaffOrderViewSchema,
  ValidatePromoResponseSchema,
  type AuthUser,
  type HeldTicket,
  type MenuCategoryPublic,
  type MenuItemPublic,
  type PosOrderType,
  type PublicSettingsResponse,
  type PublicTable,
  type StaffOrderView,
} from '@shabankyo/shared';
import { Icon } from '@/components/Icon';
import { StaffBar } from '@/components/StaffBar';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { connectRealtimeStream } from '@/lib/realtime';

interface TicketLine {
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

interface TicketState {
  orderId: string | null;
  orderNumber: number | null;
  expectedVersion: number | null;
  type: PosOrderType;
  tableNumber: number | null;
  guestName: string;
  lines: TicketLine[];
  pct: number;
  amtPounds: string;
  promoCode: string;
  promoPercentOff: number;
  promoFixedMinor: number;
  svcBp: number;
}

const emptyTicket = (): TicketState => ({
  orderId: null,
  orderNumber: null,
  expectedVersion: null,
  type: 'DINE_IN',
  tableNumber: null,
  guestName: '',
  lines: [],
  pct: 0,
  amtPounds: '',
  promoCode: '',
  promoPercentOff: 0,
  promoFixedMinor: 0,
  svcBp: 0,
});

export function PosClient() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PublicSettingsResponse | null>(null);
  const [categories, setCategories] = useState<MenuCategoryPublic[]>([]);
  const [tables, setTables] = useState<PublicTable[]>([]);
  const [orders, setOrders] = useState<StaffOrderView[]>([]);
  const [held, setHeld] = useState<HeldTicket[]>([]);

  const [posCat, setPosCat] = useState('all');
  const [posSearch, setPosSearch] = useState('');
  const [ticket, setTicket] = useState<TicketState>(emptyTicket);
  const [promoInput, setPromoInput] = useState('');
  const [askPricesMinor, setAskPricesMinor] = useState<Record<string, number>>({});

  // Dish modifier / Ask-us price modal
  const [modalDish, setModalDish] = useState<MenuItemPublic | null>(null);
  const [modalOpts, setModalOpts] = useState<Record<string, string>>({});
  const [modalQty, setModalQty] = useState(1);
  const [modalNote, setModalNote] = useState('');
  const [modalAskPounds, setModalAskPounds] = useState('');

  // Overlays
  const [heldOpen, setHeldOpen] = useState(false);
  const [ordersOpen, setOrdersOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [toastMsg, setToastMsg] = useState('');
  const [toastOn, setToastOn] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabBarRef = useRef<HTMLDivElement | null>(null);
  const [ink, setInk] = useState({ left: 0, width: 0 });

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastOn(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastOn(false), 2400);
  }, []);

  const refreshLive = useCallback(async () => {
    const [ordRes, heldRes] = await Promise.all([
      apiFetch('/api/v1/orders', { schema: KitchenOrdersResponseSchema }),
      apiFetch('/api/v1/pos/held', { schema: HeldTicketsListResponseSchema }),
    ]);
    setOrders(ordRes.orders);
    setHeld(heldRes.held);
  }, []);

  useEffect(() => {
    Promise.all([
      apiFetch('/api/v1/auth/me', { schema: AuthResponseSchema }),
      apiFetch('/api/v1/settings/public', { schema: PublicSettingsResponseSchema }),
      apiFetch('/api/v1/menu', { schema: PublicMenuResponseSchema }),
    ])
      .then(async ([authRes, setRes, menuRes]) => {
        setUser(authRes.user);
        setSettings(setRes);
        setCategories(menuRes.categories);
        setTables(menuRes.tables);
        await refreshLive();
      })
      .catch(() => {
        router.replace('/staff/login');
      });
  }, [router, refreshLive]);

  useEffect(() => {
    if (!user) return;
    return connectRealtimeStream(['kitchen', 'floor'], {
      onEvent: () => {
        void refreshLive();
      },
    });
  }, [user, refreshLive]);

  useEffect(() => {
    const bar = tabBarRef.current;
    const active = bar?.querySelector<HTMLButtonElement>('button.active');
    if (active) setInk({ left: active.offsetLeft, width: active.offsetWidth });
  }, [posCat, categories]);

  const allItems = useMemo(() => categories.flatMap((c) => c.items), [categories]);

  const gridItems = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    return allItems.filter(
      (m) =>
        m.isAvailable &&
        (posCat === 'all' || m.categoryKey === posCat) &&
        (!q || m.name.toLowerCase().includes(q)),
    );
  }, [allItems, posCat, posSearch]);

  const fixedOffMinor = Math.max(0, Math.round((parseFloat(ticket.amtPounds) || 0) * 100));
  const totals = useMemo(() => {
    const vatRateBp = settings?.vatRateBp ?? 2000;
    return calculateTotalsMinor(
      ticket.lines.map((l) => {
        const askMinor = l.isAskPrice ? Math.round((parseFloat(l.askPricePounds) || 0) * 100) : 0;
        return {
          unitPriceMinor: l.isAskPrice ? askMinor : l.unitPriceMinor,
          qty: l.qty,
        };
      }),
      {
        promoPercentOff: ticket.promoPercentOff,
        discountPercentOff: ticket.pct,
        discountFixedMinor: fixedOffMinor + ticket.promoFixedMinor,
        serviceChargeBp: ticket.svcBp,
        vatRateBp,
        pricesIncludeVat: settings?.pricesIncludeVat ?? true,
      },
    );
  }, [ticket, fixedOffMinor, settings]);

  const addTicketLine = (line: TicketLine) => {
    setTicket((prev) => {
      const idx = prev.lines.findIndex((l) => l.key === line.key);
      if (idx !== -1) {
        const next = [...prev.lines];
        next[idx] = { ...next[idx]!, qty: next[idx]!.qty + line.qty };
        return { ...prev, lines: next };
      }
      return { ...prev, lines: [...prev.lines, line] };
    });
  };

  const openPosDish = (item: MenuItemPublic) => {
    const defaults: Record<string, string> = {};
    for (const g of item.modifierGroups) {
      const def = g.options.find((o) => o.isDefault) ?? g.options[0];
      if (def) defaults[g.id] = def.id;
    }
    setModalDish(item);
    setModalOpts(defaults);
    setModalQty(1);
    setModalNote('');
    const saved = askPricesMinor[item.id];
    setModalAskPounds(saved ? (saved / 100).toFixed(2) : '');
  };

  const handleDishTap = (item: MenuItemPublic) => {
    if (item.priceMinor === null || item.modifierGroups.length > 0) {
      openPosDish(item);
      return;
    }
    addTicketLine({
      key: `${item.id}|`,
      menuItemId: item.id,
      name: item.name,
      unitPriceMinor: item.priceMinor,
      isAskPrice: false,
      askPricePounds: '',
      qty: 1,
      selectedOptionIds: [],
      modifierLabels: [],
      kitchenNote: '',
    });
  };

  const confirmDishModal = () => {
    if (!modalDish) return;
    const chosen = modalDish.modifierGroups
      .map((g) => {
        const opt = g.options.find((o) => o.id === modalOpts[g.id]);
        return opt ? { groupKey: g.key, opt } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const extraMinor = chosen.reduce((s, x) => s + x.opt.priceMinor, 0);
    const askMinor =
      modalDish.priceMinor === null ? Math.round((parseFloat(modalAskPounds) || 0) * 100) : 0;
    if (modalDish.priceMinor === null && askMinor > 0) {
      setAskPricesMinor((prev) => ({ ...prev, [modalDish.id]: askMinor }));
    }

    const isStillAsk = modalDish.priceMinor === null && askMinor <= 0;
    const unitPriceMinor = (modalDish.priceMinor ?? askMinor) + extraMinor;
    const modLabels = chosen.map((x) =>
      x.groupKey === 'base' && x.opt.priceMinor > 0 ? `+ ${x.opt.label}` : x.opt.label,
    );
    const optIds = chosen.map((x) => x.opt.id);
    const note = modalNote.trim();

    addTicketLine({
      key: [modalDish.id, optIds.join(','), note, unitPriceMinor].join('|'),
      menuItemId: modalDish.id,
      name: modalDish.name,
      unitPriceMinor,
      isAskPrice: isStillAsk,
      askPricePounds: askMinor > 0 ? (askMinor / 100).toFixed(2) : '',
      qty: modalQty,
      selectedOptionIds: optIds,
      modifierLabels: modLabels,
      kitchenNote: note,
    });
    setModalDish(null);
  };

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    if (!code) {
      setTicket((p) => ({ ...p, promoCode: '', promoPercentOff: 0, promoFixedMinor: 0 }));
      setPromoInput('');
      return;
    }
    try {
      const res = await apiFetch('/api/v1/promos/validate', {
        method: 'POST',
        body: { code, subtotalMinor: totals.subtotalMinor },
        schema: ValidatePromoResponseSchema,
      });
      if (res.valid) {
        setTicket((p) => ({
          ...p,
          promoCode: res.code,
          promoPercentOff: res.percentOff,
          promoFixedMinor: res.amountOffMinor,
        }));
        setPromoInput(res.code);
        toast(`${res.code} applied`);
      } else {
        toast(res.reason || 'Promo code not recognised');
      }
    } catch {
      toast('Unable to validate promo code');
    }
  };

  const sendToKitchen = async () => {
    if (!ticket.lines.length) {
      toast('Ticket is empty');
      return;
    }
    const unpriced = ticket.lines.find(
      (l) => l.isAskPrice && (!parseFloat(l.askPricePounds) || parseFloat(l.askPricePounds) <= 0),
    );
    if (unpriced) {
      toast(`Set a price for "${unpriced.name}" first`);
      return;
    }

    setSending(true);
    try {
      const body = {
        type: ticket.type,
        tableNumber: ticket.type === 'DINE_IN' ? ticket.tableNumber : null,
        promoCode: ticket.promoCode || undefined,
        discountPercentOff: ticket.pct,
        discountFixedMinor: fixedOffMinor,
        serviceChargeBp: ticket.svcBp,
        guestName: ticket.guestName || undefined,
        expectedVersion: ticket.expectedVersion ?? undefined,
        lines: ticket.lines.map((l) => ({
          menuItemId: l.menuItemId,
          qty: l.qty,
          selectedOptionIds: l.selectedOptionIds,
          kitchenNote: l.kitchenNote || undefined,
          askPriceMinor: l.isAskPrice
            ? Math.round((parseFloat(l.askPricePounds) || 0) * 100)
            : undefined,
        })),
      };

      const saved = ticket.orderId
        ? await apiFetch(`/api/v1/pos/orders/${ticket.orderId}`, {
            method: 'PUT',
            body,
            schema: StaffOrderViewSchema,
          })
        : await apiFetch('/api/v1/pos/orders', {
            method: 'POST',
            body,
            schema: StaffOrderViewSchema,
          });

      toast(
        ticket.orderId
          ? `Order #${saved.orderNumber} updated in kitchen`
          : `Order #${saved.orderNumber} sent to kitchen`,
      );
      setTicket(emptyTicket());
      setPromoInput('');
      await refreshLive();
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Failed to send order');
    } finally {
      setSending(false);
    }
  };

  const holdCurrentTicket = async () => {
    if (!ticket.lines.length) {
      toast('Ticket is empty');
      return;
    }
    const label =
      ticket.type === 'DINE_IN' && ticket.tableNumber
        ? `Table ${ticket.tableNumber}`
        : ticket.type === 'DINE_IN'
          ? 'Dine-In'
          : ticket.type;

    await apiFetch('/api/v1/pos/held', {
      method: 'POST',
      body: {
        label,
        payload: ticket as unknown as Record<string, unknown>,
      },
    });
    setTicket(emptyTicket());
    setPromoInput('');
    toast('Order held');
    await refreshLive();
  };

  const recallHeld = async (h: HeldTicket) => {
    const recalled = h.payload as unknown as TicketState;
    setTicket({ ...emptyTicket(), ...recalled });
    setPromoInput(recalled.promoCode || '');
    await apiFetch(`/api/v1/pos/held/${h.id}`, { method: 'DELETE' });
    setHeldOpen(false);
    await refreshLive();
  };

  const loadOrderIntoTill = (o: StaffOrderView) => {
    const mappedLines: TicketLine[] = o.lines
      .filter((l) => l.menuItemId)
      .map((l) => {
        const item = allItems.find((m) => m.id === l.menuItemId);
        // Re-resolve modifier option IDs from label snapshots where possible
        const optionIds: string[] = [];
        if (item) {
          for (const g of item.modifierGroups) {
            for (const opt of g.options) {
              const expectedLabel =
                g.key === 'base' && opt.priceMinor > 0 ? `+ ${opt.label}` : opt.label;
              if (l.modifiers.includes(expectedLabel) || l.modifiers.includes(opt.label)) {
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
          askPricePounds: l.isAskPrice ? '' : (l.unitPriceMinor / 100).toFixed(2),
          qty: l.qty,
          selectedOptionIds: optionIds,
          modifierLabels: l.modifiers,
          kitchenNote: l.kitchenNote ?? '',
        };
      });

    setTicket({
      orderId: o.id,
      orderNumber: o.orderNumber,
      expectedVersion: o.version,
      type: o.type === 'COLLECTION' ? 'TAKEAWAY' : (o.type as PosOrderType),
      tableNumber: o.tableNumber,
      guestName: '',
      lines: mappedLines,
      pct: 0,
      amtPounds: '',
      promoCode: '',
      promoPercentOff: 0,
      promoFixedMinor: 0,
      svcBp: o.serviceChargeBp,
    });
    setOrdersOpen(false);
  };

  if (!user || !settings) {
    return (
      <div className="min-h-screen bg-linen flex items-center justify-center p-6 text-stone font-semibold">
        Loading POS till…
      </div>
    );
  }

  const sym = settings.currencySymbol;
  const openActiveOrders = orders.filter(
    (o) => !['COMPLETED', 'CANCELLED', 'VOIDED'].includes(o.status),
  );

  return (
    <div className="min-h-screen flex flex-col">
      <StaffBar
        user={user}
        rightSlot={
          <>
            <button type="button" className="sbtn" onClick={() => setHeldOpen(true)}>
              <span>Held</span>
              <i>{held.length}</i>
            </button>
            <button type="button" className="sbtn" onClick={() => setOrdersOpen(true)}>
              <span>Open Orders</span>
              <i>{openActiveOrders.length}</i>
            </button>
          </>
        }
      />

      <div className="pos">
        <div className="pos-left">
          <div className="pos-top">
            <div className="tabs" ref={tabBarRef}>
              <button
                type="button"
                className={posCat === 'all' ? 'active' : ''}
                onClick={() => setPosCat('all')}
              >
                All
              </button>
              {categories.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={posCat === c.key ? 'active' : ''}
                  onClick={() => setPosCat(c.key)}
                >
                  {c.name}
                </button>
              ))}
              <span
                className="ink"
                style={{ width: `${ink.width}px`, transform: `translateX(${ink.left}px)` }}
              />
            </div>

            <label className="search">
              <Icon name="search" />
              <input
                type="search"
                value={posSearch}
                onChange={(e) => setPosSearch(e.target.value)}
                placeholder="Search"
                aria-label="Search dishes"
              />
            </label>
          </div>

          <div className="pos-grid">
            {gridItems.length === 0 ? (
              <p className="tk-empty">No dishes found.</p>
            ) : (
              gridItems.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className="pbtn"
                  onClick={() => handleDishTap(m)}
                >
                  <b>{m.name}</b>
                  {m.priceMinor == null ? (
                    <span className="ask">
                      {askPricesMinor[m.id]
                        ? formatMoney(askPricesMinor[m.id]!, sym)
                        : 'Set price'}
                    </span>
                  ) : (
                    <span>{formatMoney(m.priceMinor, sym)}</span>
                  )}
                </button>
              ))
            )}
          </div>
        </div>

        <aside className="tk">
          <div className="tk-head">
            <h2>
              Ticket
              {ticket.orderNumber ? <span>#{ticket.orderNumber} · editing</span> : null}
            </h2>
            <button
              type="button"
              className="mini"
              onClick={() => {
                setTicket(emptyTicket());
                setPromoInput('');
              }}
            >
              Clear
            </button>
          </div>

          <div className="tk-scroll">
            <div className="seg">
              {(['DINE_IN', 'TAKEAWAY', 'DELIVERY'] as const).map((tp) => (
                <button
                  key={tp}
                  type="button"
                  className={ticket.type === tp ? 'active' : ''}
                  onClick={() => setTicket((p) => ({ ...p, type: tp }))}
                >
                  {tp === 'DINE_IN' ? 'Dine-In' : tp === 'TAKEAWAY' ? 'Takeaway' : 'Delivery'}
                </button>
              ))}
            </div>

            {ticket.type === 'DINE_IN' && (
              <div>
                <span className="tk-lbl">Table</span>
                <select
                  className="inp"
                  value={ticket.tableNumber ?? ''}
                  onChange={(e) =>
                    setTicket((p) => ({
                      ...p,
                      tableNumber: e.target.value ? Number(e.target.value) : null,
                    }))
                  }
                >
                  <option value="">No table</option>
                  {tables.map((tb) => (
                    <option key={tb.id} value={tb.tableNumber}>
                      Table {tb.tableNumber} · {tb.seats} seats
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="tk-lines">
              {ticket.lines.length === 0 ? (
                <p className="tk-empty">Tap a dish to start a ticket.</p>
              ) : (
                ticket.lines.map((l, idx) => (
                  <div key={l.key} className="tl">
                    <div>
                      <b>{l.name}</b>
                      {l.modifierLabels.length > 0 && (
                        <div className="tags">
                          {l.modifierLabels.map((m) => (
                            <span key={m} className="tagm">
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                      {l.kitchenNote && <div className="bnote">“{l.kitchenNote}”</div>}
                    </div>
                    <span className="qty">
                      <button
                        type="button"
                        aria-label="-"
                        onClick={() =>
                          setTicket((p) => {
                            const next = [...p.lines];
                            const cur = next[idx]!;
                            if (cur.qty <= 1) next.splice(idx, 1);
                            else next[idx] = { ...cur, qty: cur.qty - 1 };
                            return { ...p, lines: next };
                          })
                        }
                      >
                        <Icon name="minus" />
                      </button>
                      <span>{l.qty}</span>
                      <button
                        type="button"
                        aria-label="+"
                        onClick={() =>
                          setTicket((p) => {
                            const next = [...p.lines];
                            next[idx] = { ...next[idx]!, qty: next[idx]!.qty + 1 };
                            return { ...p, lines: next };
                          })
                        }
                      >
                        <Icon name="plus" />
                      </button>
                    </span>
                    {l.isAskPrice ? (
                      <input
                        className="lp"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={`${sym} price`}
                        value={l.askPricePounds}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTicket((p) => {
                            const next = [...p.lines];
                            next[idx] = { ...next[idx]!, askPricePounds: val };
                            return { ...p, lines: next };
                          });
                        }}
                      />
                    ) : (
                      <span className="p">{formatMoney(l.unitPriceMinor * l.qty, sym)}</span>
                    )}
                    <button
                      type="button"
                      className="del"
                      aria-label="Remove"
                      onClick={() =>
                        setTicket((p) => ({
                          ...p,
                          lines: p.lines.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div>
              <span className="tk-lbl">Discount</span>
              <div className="seg sm">
                {[0, 5, 10, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={ticket.pct === pct ? 'active' : ''}
                    onClick={() => setTicket((p) => ({ ...p, pct }))}
                  >
                    {pct === 0 ? 'None' : `${pct}%`}
                  </button>
                ))}
              </div>
              <div className="inline" style={{ marginTop: 8 }}>
                <input
                  className="inp"
                  placeholder="Promo code"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  autoCapitalize="characters"
                />
                <button
                  type="button"
                  className="btn dark sm"
                  style={{ height: 40 }}
                  onClick={() => void applyPromo()}
                >
                  Apply
                </button>
                <input
                  className="inp"
                  type="number"
                  min="0"
                  step="0.50"
                  placeholder={`${sym} off`}
                  value={ticket.amtPounds}
                  onChange={(e) => setTicket((p) => ({ ...p, amtPounds: e.target.value }))}
                  style={{ flex: '0 0 84px' }}
                />
              </div>
            </div>

            <div>
              <span className="tk-lbl">Service charge / tip</span>
              <div className="seg sm">
                {[
                  [0, '0%'],
                  [1000, '10%'],
                  [1250, '12.5%'],
                ].map(([bp, label]) => (
                  <button
                    key={bp}
                    type="button"
                    className={ticket.svcBp === bp ? 'active' : ''}
                    onClick={() => setTicket((p) => ({ ...p, svcBp: Number(bp) }))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sum">
              <div>
                <span>Subtotal</span>
                <span className="num">{formatMoney(totals.subtotalMinor, sym)}</span>
              </div>
              {totals.discountMinor > 0 && (
                <div style={{ color: 'var(--ok)' }}>
                  <span>Discount</span>
                  <span className="num">−{formatMoney(totals.discountMinor, sym)}</span>
                </div>
              )}
              {totals.serviceMinor > 0 && (
                <div>
                  <span>Service ({(ticket.svcBp / 100).toFixed(ticket.svcBp % 100 ? 1 : 0)}%)</span>
                  <span className="num">{formatMoney(totals.serviceMinor, sym)}</span>
                </div>
              )}
              <div className="tot">
                <span>Total</span>
                <span className="num">{formatMoney(totals.totalMinor, sym)}</span>
              </div>
              <small>
                VAT ({Math.round(settings.vatRateBp / 100)}% incl.) {formatMoney(totals.vatMinor, sym)}{' '}
                · Net {formatMoney(totals.exVatMinor, sym)}
              </small>
            </div>
          </div>

          <div className="tk-actions">
            <button
              type="button"
              className="btn send-full"
              disabled={sending}
              onClick={() => void sendToKitchen()}
            >
              {ticket.orderId ? 'Update Kitchen Order' : 'Send to Kitchen'}
            </button>
            <button type="button" className="btn ghost" onClick={() => void holdCurrentTicket()}>
              Hold Order
            </button>
            <button type="button" className="btn ghost" onClick={() => setOrdersOpen(true)}>
              Open Orders ({openActiveOrders.length})
            </button>
          </div>
        </aside>
      </div>

      {/* POS Dish Modifier / Ask-us Modal */}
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
            <div className="ov-body">
              {modalDish.modifierGroups.map((g) => (
                <div key={g.id} className="optg">
                  <span>{g.name}</span>
                  <div className="chips">
                    {g.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip ${modalOpts[g.id] === opt.id ? 'active' : ''}`}
                        onClick={() => setModalOpts((p) => ({ ...p, [g.id]: opt.id }))}
                      >
                        {opt.label}
                        {opt.priceMinor > 0 ? <small>+{formatMoney(opt.priceMinor, sym)}</small> : null}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {modalDish.priceMinor === null && (
                <div className="optg">
                  <label htmlFor="posAskPrice">Price ({sym})</label>
                  <input
                    id="posAskPrice"
                    className="inp"
                    type="number"
                    min="0"
                    step="0.01"
                    value={modalAskPounds}
                    onChange={(e) => setModalAskPounds(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
              )}
              <div className="optg" style={{ marginBottom: 0 }}>
                <label htmlFor="posDishNote">Kitchen notes</label>
                <div className="field">
                  <textarea
                    id="posDishNote"
                    value={modalNote}
                    onChange={(e) => setModalNote(e.target.value)}
                    placeholder="Allergies, extra chilli…"
                  />
                </div>
              </div>
            </div>
            <div className="ov-foot dm-foot">
              <span className="qty">
                <button type="button" onClick={() => setModalQty((q) => Math.max(1, q - 1))}>
                  <Icon name="minus" />
                </button>
                <span>{modalQty}</span>
                <button type="button" onClick={() => setModalQty((q) => Math.min(50, q + 1))}>
                  <Icon name="plus" />
                </button>
              </span>
              <button type="button" className="btn" onClick={confirmDishModal}>
                Add to ticket
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Held Orders Modal */}
      {heldOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setHeldOpen(false)} />
          <div className="modal" role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Held orders</h2>
              <button type="button" className="xbtn" onClick={() => setHeldOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              {held.length === 0 ? (
                <p className="tk-empty">No held orders.</p>
              ) : (
                <table className="hist">
                  <tbody>
                    {held.map((h) => (
                      <tr key={h.id}>
                        <td>
                          <b>{h.label}</b>
                        </td>
                        <td className="r">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => void recallHeld(h)}
                          >
                            Recall
                          </button>{' '}
                          <button
                            type="button"
                            className="mini"
                            onClick={async () => {
                              await apiFetch(`/api/v1/pos/held/${h.id}`, { method: 'DELETE' });
                              await refreshLive();
                            }}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Open Orders Modal (Edit-after-send) */}
      {ordersOpen && (
        <div className="ov open">
          <div className="ov-bg" onClick={() => setOrdersOpen(false)} />
          <div className="modal" style={{ width: 'min(680px, calc(100% - 32px))' }} role="dialog" aria-modal="true">
            <div className="ov-head">
              <h2>Open orders</h2>
              <button type="button" className="xbtn" onClick={() => setOrdersOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="ov-body">
              {openActiveOrders.length === 0 ? (
                <p className="tk-empty">No open orders.</p>
              ) : (
                <table className="hist">
                  <thead>
                    <tr>
                      <th>No.</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th className="r">Total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {openActiveOrders.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <b>#{o.orderNumber}</b>
                        </td>
                        <td>
                          {o.type}
                          {o.tableNumber ? ` · T${o.tableNumber}` : ''}
                        </td>
                        <td>{o.status}</td>
                        <td className="r">{formatMoney(o.totalMinor, sym)}</td>
                        <td className="r">
                          <button
                            type="button"
                            className="mini"
                            onClick={() => loadOrderIntoTill(o)}
                          >
                            Edit in till
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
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
