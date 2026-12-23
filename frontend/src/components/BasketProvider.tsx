'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type {
  CreateOnlineOrderResponse,
  MenuItemPublic,
  OnlineOrderType,
  PublicSettingsResponse,
  PublicTable,
} from '@shabankyo/shared';

export interface BasketLine {
  key: string;
  menuItemId: string;
  name: string;
  basePriceMinor: number;
  isAskPrice: boolean;
  unitPriceMinor: number;
  qty: number;
  selectedOptionIds: string[];
  modifierLabels: string[];
  kitchenNote: string;
}

export interface PersistedBasketState {
  type: OnlineOrderType;
  tableNumber: number | null;
  qrSig: string | null;
  lines: BasketLine[];
  promoCode: string;
  promoPercentOff: number;
  promoAmountOffMinor: number;
}

const DEFAULT_BASKET: PersistedBasketState = {
  type: 'DINE_IN',
  tableNumber: null,
  qrSig: null,
  lines: [],
  promoCode: '',
  promoPercentOff: 0,
  promoAmountOffMinor: 0,
};

const STORAGE_KEY = 'sbk_basket_v2';

interface BasketContextValue {
  settings: PublicSettingsResponse;
  tables: PublicTable[];
  basket: PersistedBasketState;
  itemCount: number;
  basketOpen: boolean;
  activeDish: MenuItemPublic | null;
  lastOrder: CreateOnlineOrderResponse | null;
  openBasket: () => void;
  closeBasket: () => void;
  openDish: (item: MenuItemPublic) => void;
  closeDish: () => void;
  quickAddDish: (item: MenuItemPublic, addedMessage: string) => void;
  addConfiguredLine: (line: BasketLine, addedMessage: string) => void;
  updateLineQty: (index: number, delta: number) => void;
  setOrderType: (type: OnlineOrderType) => void;
  setTableNumber: (tableNumber: number | null) => void;
  applyPromoState: (code: string, percentOff: number, amountOffMinor: number) => void;
  clearPromo: () => void;
  markOrderPlaced: (res: CreateOnlineOrderResponse) => void;
  clearLastOrder: () => void;
  showToast: (msg: string) => void;
}

const BasketContext = createContext<BasketContextValue | null>(null);

export function BasketProvider({
  settings,
  tables,
  children,
}: {
  settings: PublicSettingsResponse;
  tables: PublicTable[];
  children: React.ReactNode;
}) {
  const [basket, setBasket] = useState<PersistedBasketState>(DEFAULT_BASKET);
  const [hydrated, setHydrated] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [activeDish, setActiveDish] = useState<MenuItemPublic | null>(null);
  const [lastOrder, setLastOrder] = useState<CreateOnlineOrderResponse | null>(null);
  const [toastMsg, setToastMsg] = useState<string>('');
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let nextState: PersistedBasketState = { ...DEFAULT_BASKET };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedBasketState>;
        if (parsed && Array.isArray(parsed.lines)) {
          nextState = {
            type: parsed.type ?? 'DINE_IN',
            tableNumber: typeof parsed.tableNumber === 'number' ? parsed.tableNumber : null,
            qrSig: typeof parsed.qrSig === 'string' ? parsed.qrSig : null,
            lines: parsed.lines,
            promoCode: typeof parsed.promoCode === 'string' ? parsed.promoCode : '',
            promoPercentOff: typeof parsed.promoPercentOff === 'number' ? parsed.promoPercentOff : 0,
            promoAmountOffMinor:
              typeof parsed.promoAmountOffMinor === 'number' ? parsed.promoAmountOffMinor : 0,
          };
        }
      }
      const params = new URLSearchParams(window.location.search);
      const qTable = Number(params.get('table'));
      const qSig = params.get('sig')?.trim() || null;
      if (Number.isInteger(qTable) && qTable > 0) {
        nextState = {
          ...nextState,
          type: 'DINE_IN',
          tableNumber: qTable,
          qrSig: qSig,
        };
      }
    } catch {
      // Ignore storage read errors
    }
    setBasket(nextState);
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(basket));
    } catch {
      // Ignore storage write errors
    }
  }, [basket, hydrated]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBasketOpen(false);
        setActiveDish(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setToastVisible(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastVisible(false), 2400);
  }, []);

  const addConfiguredLine = useCallback(
    (line: BasketLine, addedMessage: string) => {
      setLastOrder(null);
      setBasket((prev) => {
        const existingIdx = prev.lines.findIndex((l) => l.key === line.key);
        if (existingIdx !== -1) {
          const nextLines = [...prev.lines];
          const existing = nextLines[existingIdx]!;
          nextLines[existingIdx] = { ...existing, qty: existing.qty + line.qty };
          return { ...prev, lines: nextLines };
        }
        return { ...prev, lines: [...prev.lines, line] };
      });
      showToast(addedMessage);
    },
    [showToast],
  );

  const quickAddDish = useCallback(
    (item: MenuItemPublic, addedMessage: string) => {
      if (!item.isAvailable) return;
      if (item.modifierGroups.length > 0) {
        setActiveDish(item);
        return;
      }
      const isAskPrice = item.priceMinor === null;
      const unitPriceMinor = item.priceMinor ?? 0;
      addConfiguredLine(
        {
          key: `${item.id}|`,
          menuItemId: item.id,
          name: item.name,
          basePriceMinor: unitPriceMinor,
          isAskPrice,
          unitPriceMinor,
          qty: 1,
          selectedOptionIds: [],
          modifierLabels: [],
          kitchenNote: '',
        },
        addedMessage,
      );
    },
    [addConfiguredLine],
  );

  const updateLineQty = useCallback((index: number, delta: number) => {
    setBasket((prev) => {
      const next = [...prev.lines];
      const line = next[index];
      if (!line) return prev;
      const updatedQty = line.qty + delta;
      if (updatedQty < 1) {
        next.splice(index, 1);
      } else {
        next[index] = { ...line, qty: updatedQty };
      }
      return { ...prev, lines: next };
    });
  }, []);

  const itemCount = basket.lines.reduce((sum, l) => sum + l.qty, 0);

  return (
    <BasketContext.Provider
      value={{
        settings,
        tables,
        basket,
        itemCount,
        basketOpen,
        activeDish,
        lastOrder,
        openBasket: () => setBasketOpen(true),
        closeBasket: () => setBasketOpen(false),
        openDish: (item) => {
          if (item.isAvailable) setActiveDish(item);
        },
        closeDish: () => setActiveDish(null),
        quickAddDish,
        addConfiguredLine,
        updateLineQty,
        setOrderType: (type) => setBasket((prev) => ({ ...prev, type })),
        setTableNumber: (tableNumber) =>
          setBasket((prev) => ({
            ...prev,
            tableNumber,
            qrSig: tableNumber === prev.tableNumber ? prev.qrSig : null,
          })),
        applyPromoState: (promoCode, promoPercentOff, promoAmountOffMinor) =>
          setBasket((prev) => ({
            ...prev,
            promoCode,
            promoPercentOff,
            promoAmountOffMinor,
          })),
        clearPromo: () =>
          setBasket((prev) => ({
            ...prev,
            promoCode: '',
            promoPercentOff: 0,
            promoAmountOffMinor: 0,
          })),
        markOrderPlaced: (res) => {
          setLastOrder(res);
          setBasket((prev) => ({
            ...DEFAULT_BASKET,
            type: prev.type,
          }));
        },
        clearLastOrder: () => setLastOrder(null),
        showToast,
      }}
    >
      {children}
      <div className={`toast ${toastVisible ? 'on' : ''}`} role="status" aria-live="polite">
        {toastMsg}
      </div>
    </BasketContext.Provider>
  );
}

export function useBasket(): BasketContextValue {
  const ctx = useContext(BasketContext);
  if (!ctx) throw new Error('useBasket must be used inside BasketProvider');
  return ctx;
}
