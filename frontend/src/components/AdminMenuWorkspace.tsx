'use client';

import {
  useMemo,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AdminCategoryDiscountResponseSchema,
  AdminMenuCategoryViewSchema,
  AdminModifierGroupViewSchema,
  AllergenSchema,
  formatMoney,
  type AdminMenuCategoryView,
  type AdminMenuItemView,
  type AdminMenuResponse,
  type Allergen,
  type MediaStorageStatusResponse,
  type PrepStation,
} from '@shabankyo/shared';
import { ArtworkFrame } from '@/components/ArtworkFrame';
import { Icon } from '@/components/Icon';
import { apiFetch } from '@/lib/api-client';
import { compressImageDataUrl, uploadAdminMedia } from '@/lib/media-upload';

interface AdminMenuWorkspaceProps {
  menuData: AdminMenuResponse;
  currencySymbol: string;
  mediaStatus: MediaStorageStatusResponse | null;
  onReloadMenu: () => Promise<void>;
  onFlash: (msg: string) => void;
  onFail: (err: unknown) => void;
  onOpenPromosTab?: () => void;
}

type MenuSubTab = 'dishes' | 'categories' | 'deals';
type DishStatusFilter = 'all' | 'available' | '86' | 'offers' | 'combos';

const STATIONS: PrepStation[] = ['WOK', 'FRYER', 'COLD', 'GRILL', 'DESSERT', 'PASS'];
const ALL_ALLERGENS: Allergen[] = [...AllergenSchema.options];
const CREATE_COMBOS_CAT_SENTINEL = '__create_combos__';

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isComboItem(item: AdminMenuItemView): boolean {
  return (
    item.subgroup?.trim().toLowerCase() === 'combo' ||
    item.categoryKey === 'combos-deals' ||
    item.offerLabel?.trim().toLowerCase().includes('combo') === true
  );
}

function createEmptyDishForm(defaultCategoryId = '') {
  return {
    categoryId: defaultCategoryId,
    name: '',
    description: '',
    pricePounds: '',
    offerMode: 'NONE' as 'NONE' | 'PRICE' | 'PERCENT',
    offerPricePounds: '',
    offerPercentOff: '15',
    offerLabel: '',
    offerStartsAt: '',
    offerEndsAt: '',
    subgroup: '',
    sortOrder: '',
    stockRemaining: '',
    imageUrl: '',
    prepStation: 'WOK' as PrepStation,
    isAvailable: true,
    isSpecial: false,
    allergens: [] as Allergen[],
    modifierGroupIds: [] as string[],
    transJa: '',
    transZh: '',
    transTh: '',
  };
}

function createEmptyComboForm(categories: AdminMenuCategoryView[]) {
  const comboCat = categories.find(
    (c) => c.key === 'combos-deals' || c.name.toLowerCase().includes('combo'),
  );
  return {
    categoryId: comboCat?.id ?? CREATE_COMBOS_CAT_SENTINEL,
    name: '',
    description: '',
    comboPricePounds: '',
    offerLabel: 'Combo Deal',
    offerStartsAt: '',
    offerEndsAt: '',
    prepStation: 'PASS' as PrepStation,
    imageUrl: '',
    isAvailable: true,
    isSpecial: true,
    modifierGroupIds: [] as string[],
    includedItems: {} as Record<string, number>,
  };
}

export function AdminMenuWorkspace({
  menuData,
  currencySymbol,
  mediaStatus,
  onReloadMenu,
  onFlash,
  onFail,
  onOpenPromosTab,
}: AdminMenuWorkspaceProps) {
  const [subTab, setSubTab] = useState<MenuSubTab>('dishes');

  // Filter states
  const [menuQ, setMenuQ] = useState('');
  const [menuCatFilter, setMenuCatFilter] = useState('all');
  const [menuStationFilter, setMenuStationFilter] = useState<'all' | PrepStation>('all');
  const [menuAvailFilter, setMenuAvailFilter] = useState<DishStatusFilter>('all');

  // Dish Slide-Over Drawer
  const [dishDrawerOpen, setDishDrawerOpen] = useState(false);
  const [editingDishId, setEditingDishId] = useState<string | null>(null);
  const [dishForm, setDishForm] = useState(() =>
    createEmptyDishForm(menuData.categories[0]?.id ?? ''),
  );
  const [savingDish, setSavingDish] = useState(false);
  const [photoDragging, setPhotoDragging] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);

  // Inline new category inside dish drawer + standalone category tab
  const [showInlineCat, setShowInlineCat] = useState(false);
  const [catForm, setCatForm] = useState({ name: '', key: '', sortOrder: '20' });
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [catEditForm, setCatEditForm] = useState({ name: '', sortOrder: '20' });
  const [deleteCatModal, setDeleteCatModal] = useState<AdminMenuCategoryView | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState('');
  const [deletingCat, setDeletingCat] = useState(false);

  // Inline modifier group inside dish drawer
  const [showNewMod, setShowNewMod] = useState(false);
  const [modForm, setModForm] = useState({
    name: '',
    required: false,
    multiSelect: false,
    options: [
      { label: '', pricePounds: '0', isDefault: true },
      { label: '', pricePounds: '0', isDefault: false },
    ],
  });

  // Combo Builder Slide-Over Drawer
  const [comboDrawerOpen, setComboDrawerOpen] = useState(false);
  const [comboForm, setComboForm] = useState(() => createEmptyComboForm(menuData.categories));
  const [comboPickerQ, setComboPickerQ] = useState('');
  const [comboDescriptionTouched, setComboDescriptionTouched] = useState(false);
  const [savingCombo, setSavingCombo] = useState(false);
  const [comboPhotoUploading, setComboPhotoUploading] = useState(false);

  // Deals / Bulk Discount tab controls
  const [quickDiscountItemId, setQuickDiscountItemId] = useState('');
  const [bulkCatId, setBulkCatId] = useState(() => menuData.categories[0]?.id ?? '');
  const [bulkPercentOff, setBulkPercentOff] = useState('15');
  const [bulkOfferLabel, setBulkOfferLabel] = useState('');
  const [bulkStartsAt, setBulkStartsAt] = useState('');
  const [bulkEndsAt, setBulkEndsAt] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const categoryItemCounts = useMemo(() => {
    const map = new Map<string, AdminMenuItemView[]>();
    for (const c of menuData.categories) map.set(c.id, []);
    for (const item of menuData.items) {
      const arr = map.get(item.categoryId);
      if (arr) arr.push(item);
      else map.set(item.categoryId, [item]);
    }
    return map;
  }, [menuData.categories, menuData.items]);

  const modifierGroupMap = useMemo(
    () => new Map(menuData.modifierGroups.map((g) => [g.id, g])),
    [menuData.modifierGroups],
  );

  const existingSubgroups = useMemo(
    () =>
      Array.from(
        new Set(
          menuData.items.map((i) => i.subgroup?.trim()).filter((x): x is string => Boolean(x)),
        ),
      ).sort(),
    [menuData.items],
  );

  const stats = useMemo(() => {
    let available = 0;
    let eightySix = 0;
    let discounted = 0;
    let combos = 0;
    for (const item of menuData.items) {
      if (item.isAvailable) available += 1;
      else eightySix += 1;
      if (isComboItem(item)) combos += 1;
      if (item.offerPriceMinor != null || item.offerPercentOff != null) discounted += 1;
    }
    const dealsTotal = menuData.items.filter(
      (i) => isComboItem(i) || i.offerPriceMinor != null || i.offerPercentOff != null,
    ).length;
    return {
      total: menuData.items.length,
      available,
      eightySix,
      discounted,
      combos,
      dealsTotal,
      categories: menuData.categories.length,
    };
  }, [menuData.items, menuData.categories.length]);

  const filteredDishes = useMemo(() => {
    const q = menuQ.trim().toLowerCase();
    return menuData.items.filter((i) => {
      if (menuCatFilter !== 'all' && i.categoryKey !== menuCatFilter) return false;
      if (menuStationFilter !== 'all' && i.prepStation !== menuStationFilter) return false;
      if (menuAvailFilter === 'available' && !i.isAvailable) return false;
      if (menuAvailFilter === '86' && i.isAvailable) return false;
      if (menuAvailFilter === 'offers' && i.offerPriceMinor == null && i.offerPercentOff == null) {
        return false;
      }
      if (menuAvailFilter === 'combos' && !isComboItem(i)) return false;
      if (q) {
        const hit =
          i.name.toLowerCase().includes(q) ||
          i.slug.includes(q) ||
          (i.description?.toLowerCase().includes(q) ?? false);
        if (!hit) return false;
      }
      return true;
    });
  }, [menuData.items, menuQ, menuCatFilter, menuStationFilter, menuAvailFilter]);

  const comboDishes = useMemo(() => menuData.items.filter(isComboItem), [menuData.items]);

  const discountedDishes = useMemo(
    () =>
      menuData.items.filter(
        (i) => !isComboItem(i) && (i.offerPriceMinor != null || i.offerPercentOff != null),
      ),
    [menuData.items],
  );

  const nonDiscountedDishes = useMemo(
    () =>
      menuData.items.filter(
        (i) =>
          !isComboItem(i) &&
          i.priceMinor != null &&
          i.priceMinor > 0 &&
          i.offerPriceMinor == null &&
          i.offerPercentOff == null,
      ),
    [menuData.items],
  );

  const comboSelectedLines = useMemo(() => {
    const itemMap = new Map(menuData.items.map((i) => [i.id, i]));
    const rows: Array<{ item: AdminMenuItemView; qty: number }> = [];
    for (const [id, qty] of Object.entries(comboForm.includedItems)) {
      const item = itemMap.get(id);
      if (item && qty > 0) rows.push({ item, qty });
    }
    return rows;
  }, [comboForm.includedItems, menuData.items]);

  const comboRegularMinor = useMemo(
    () =>
      comboSelectedLines.reduce(
        (sum, row) => sum + (row.item.priceMinor ?? 0) * row.qty,
        0,
      ),
    [comboSelectedLines],
  );

  const openNewDishDrawer = () => {
    setEditingDishId(null);
    setShowInlineCat(false);
    setShowNewMod(false);
    setDishForm(createEmptyDishForm(menuData.categories[0]?.id ?? ''));
    setDishDrawerOpen(true);
  };

  const openDishDrawerForItem = (
    item: AdminMenuItemView,
    opts?: { asDuplicate?: boolean; presetPercentOffer?: boolean },
  ) => {
    const asDuplicate = opts?.asDuplicate ?? false;
    setEditingDishId(asDuplicate ? null : item.id);
    setShowInlineCat(false);
    setShowNewMod(false);
    const offerMode: 'NONE' | 'PRICE' | 'PERCENT' =
      item.offerPriceMinor != null
        ? 'PRICE'
        : item.offerPercentOff != null
          ? 'PERCENT'
          : opts?.presetPercentOffer
            ? 'PERCENT'
            : 'NONE';

    setDishForm({
      categoryId: item.categoryId,
      name: asDuplicate ? `${item.name} (Copy)` : item.name,
      description: item.description ?? '',
      pricePounds: item.priceMinor != null ? (item.priceMinor / 100).toFixed(2) : '',
      offerMode,
      offerPricePounds:
        item.offerPriceMinor != null ? (item.offerPriceMinor / 100).toFixed(2) : '',
      offerPercentOff: item.offerPercentOff != null ? String(item.offerPercentOff) : '15',
      offerLabel: item.offerLabel ?? '',
      offerStartsAt: toDatetimeLocalValue(item.offerStartsAt),
      offerEndsAt: toDatetimeLocalValue(item.offerEndsAt),
      subgroup: item.subgroup ?? '',
      sortOrder: asDuplicate ? '' : String(item.sortOrder),
      stockRemaining: item.stockRemaining != null ? String(item.stockRemaining) : '',
      imageUrl: item.imageUrl ?? '',
      prepStation: item.prepStation,
      isAvailable: item.isAvailable,
      isSpecial: item.isSpecial,
      allergens: [...item.allergens],
      modifierGroupIds: [...item.modifierGroupIds],
      transJa: item.translations.ja ?? '',
      transZh: item.translations.zh ?? '',
      transTh: item.translations.th ?? '',
    });
    setDishDrawerOpen(true);
  };

  const openComboDrawer = () => {
    setComboForm(createEmptyComboForm(menuData.categories));
    setComboPickerQ('');
    setComboDescriptionTouched(false);
    setComboDrawerOpen(true);
  };

  const toggle86 = async (item: AdminMenuItemView) => {
    try {
      await apiFetch(`/api/v1/admin/menu/items/${item.id}/availability`, {
        method: 'PATCH',
        body: { isAvailable: !item.isAvailable },
      });
      onFlash(`${item.name} marked ${!item.isAvailable ? 'Available' : "86'd"}`);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    }
  };

  const deleteDish = async (item: AdminMenuItemView) => {
    try {
      await apiFetch(`/api/v1/admin/menu/items/${item.id}`, { method: 'DELETE' });
      if (editingDishId === item.id) {
        setDishDrawerOpen(false);
        setEditingDishId(null);
      }
      onFlash(`Deleted "${item.name}"`);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    }
  };

  const clearDishOffer = async (item: AdminMenuItemView) => {
    try {
      await apiFetch(`/api/v1/admin/menu/items/${item.id}`, {
        method: 'PUT',
        body: {
          categoryId: item.categoryId,
          name: item.name,
          description: item.description,
          priceMinor: item.priceMinor,
          offerPriceMinor: null,
          offerPercentOff: null,
          offerLabel: null,
          offerStartsAt: null,
          offerEndsAt: null,
          subgroup: item.subgroup,
          imageUrl: item.imageUrl,
          sortOrder: item.sortOrder,
          hasProtein: item.hasProtein,
          hasBase: item.hasBase,
          hasSpice: item.hasSpice,
          isAvailable: item.isAvailable,
          isSpecial: item.isSpecial,
          stockRemaining: item.stockRemaining ?? null,
          prepStation: item.prepStation,
          allergens: item.allergens,
          translations: item.translations,
          modifierGroupIds: item.modifierGroupIds,
        },
      });
      onFlash(`Removed discount from "${item.name}"`);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    }
  };

  const processPhoto = async (
    file: File,
    onDone: (url: string) => void,
    setBusy: (b: boolean) => void,
  ) => {
    if (!file.type.startsWith('image/')) {
      onFail(new Error('Please select an image file (PNG, JPG, WebP, GIF)'));
      return;
    }
    setBusy(true);
    try {
      const uploaded = await uploadAdminMedia(file, 'dishes');
      if (uploaded) {
        onDone(uploaded.url);
        onFlash(`Uploaded "${file.name}" to cloud media storage`);
        return;
      }
      const dataUrl = await compressImageDataUrl(file);
      onDone(dataUrl);
      onFlash(`Loaded photo "${file.name}"`);
    } catch (err) {
      onFail(err);
    } finally {
      setBusy(false);
    }
  };

  const submitCategory = async () => {
    if (!catForm.name.trim()) {
      onFail(new Error('Enter a category name first'));
      return;
    }
    try {
      const derivedKey = (
        catForm.key.trim() ||
        catForm.name
          .toLowerCase()
          .replace(/&/g, 'and')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
      ).slice(0, 40);
      const created = await apiFetch('/api/v1/admin/menu/categories', {
        method: 'POST',
        schema: AdminMenuCategoryViewSchema,
        body: {
          key: derivedKey || 'category',
          name: catForm.name.trim(),
          sortOrder: Number(catForm.sortOrder) || 20,
          isActive: true,
        },
      });
      onFlash(`Created category "${created.name}"`);
      setCatForm({ name: '', key: '', sortOrder: '20' });
      setShowInlineCat(false);
      await onReloadMenu();
      setDishForm((f) => ({ ...f, categoryId: created.id }));
    } catch (err) {
      onFail(err);
    }
  };

  const saveCategoryRename = async (categoryId: string) => {
    if (catEditForm.name.trim().length < 2) {
      onFail(new Error('Category name must be at least 2 characters'));
      return;
    }
    try {
      const updated = await apiFetch(`/api/v1/admin/menu/categories/${categoryId}`, {
        method: 'PUT',
        schema: AdminMenuCategoryViewSchema,
        body: {
          name: catEditForm.name.trim(),
          sortOrder: Number(catEditForm.sortOrder) || 0,
        },
      });
      setEditingCategoryId(null);
      onFlash(`Updated category "${updated.name}"`);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    }
  };

  const openDeleteCategoryModal = (cat: AdminMenuCategoryView) => {
    const others = menuData.categories.filter((c) => c.id !== cat.id);
    setReassignTargetId(others[0]?.id ?? '');
    setDeleteCatModal(cat);
  };

  const confirmDeleteCategory = async (withReassign: boolean) => {
    if (!deleteCatModal) return;
    setDeletingCat(true);
    try {
      const qs =
        withReassign && reassignTargetId
          ? `?reassignToCategoryId=${encodeURIComponent(reassignTargetId)}`
          : '';
      await apiFetch(`/api/v1/admin/menu/categories/${deleteCatModal.id}${qs}`, {
        method: 'DELETE',
      });
      const deletedName = deleteCatModal.name;
      setDeleteCatModal(null);
      if (menuCatFilter === deleteCatModal.key) {
        setMenuCatFilter('all');
      }
      onFlash(
        withReassign
          ? `Moved dishes and deleted category "${deletedName}"`
          : `Deleted category "${deletedName}"`,
      );
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    } finally {
      setDeletingCat(false);
    }
  };

  const submitModifierGroup = async () => {
    try {
      const cleanOptions = modForm.options
        .filter((o) => o.label.trim().length > 0)
        .map((o) => {
          const pounds = parseFloat(o.pricePounds);
          return {
            label: o.label.trim(),
            priceMinor: Number.isFinite(pounds) && pounds > 0 ? Math.round(pounds * 100) : 0,
            isDefault: o.isDefault,
          };
        });
      const created = await apiFetch('/api/v1/admin/menu/modifier-groups', {
        method: 'POST',
        schema: AdminModifierGroupViewSchema,
        body: {
          name: modForm.name.trim(),
          required: modForm.required,
          multiSelect: modForm.multiSelect,
          options: cleanOptions,
        },
      });
      onFlash(`Created modifier group "${created.name}"`);
      setModForm({
        name: '',
        required: false,
        multiSelect: false,
        options: [
          { label: '', pricePounds: '0', isDefault: true },
          { label: '', pricePounds: '0', isDefault: false },
        ],
      });
      setShowNewMod(false);
      await onReloadMenu();
      setDishForm((f) => ({
        ...f,
        modifierGroupIds: Array.from(new Set([...f.modifierGroupIds, created.id])),
      }));
    } catch (err) {
      onFail(err);
    }
  };

  const submitDish = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDish(true);
    try {
      const pricePounds = parseFloat(dishForm.pricePounds);
      const parsedOfferPrice = parseFloat(dishForm.offerPricePounds);
      const parsedOfferPct = parseInt(dishForm.offerPercentOff, 10);
      const parsedSort = parseInt(dishForm.sortOrder, 10);
      const parsedStock = parseInt(dishForm.stockRemaining, 10);
      const translations: Record<string, string> = {};
      if (dishForm.transJa.trim()) translations.ja = dishForm.transJa.trim();
      if (dishForm.transZh.trim()) translations.zh = dishForm.transZh.trim();
      if (dishForm.transTh.trim()) translations.th = dishForm.transTh.trim();

      const offerPriceMinor =
        dishForm.offerMode === 'PRICE' &&
        dishForm.offerPricePounds.trim() &&
        Number.isFinite(parsedOfferPrice)
          ? Math.round(parsedOfferPrice * 100)
          : null;
      const offerPercentOff =
        dishForm.offerMode === 'PERCENT' &&
        Number.isFinite(parsedOfferPct) &&
        parsedOfferPct >= 1 &&
        parsedOfferPct <= 90
          ? parsedOfferPct
          : null;
      const startDate =
        dishForm.offerMode !== 'NONE' && dishForm.offerStartsAt.trim()
          ? new Date(dishForm.offerStartsAt)
          : null;
      const endDate =
        dishForm.offerMode !== 'NONE' && dishForm.offerEndsAt.trim()
          ? new Date(dishForm.offerEndsAt)
          : null;

      const body = {
        categoryId: dishForm.categoryId,
        name: dishForm.name.trim(),
        description: dishForm.description.trim() || null,
        priceMinor:
          dishForm.pricePounds.trim() && Number.isFinite(pricePounds)
            ? Math.round(pricePounds * 100)
            : null,
        offerPriceMinor,
        offerPercentOff,
        offerLabel: dishForm.offerMode !== 'NONE' ? dishForm.offerLabel.trim() || null : null,
        offerStartsAt:
          startDate && !Number.isNaN(startDate.getTime()) ? startDate.toISOString() : null,
        offerEndsAt:
          endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : null,
        subgroup: dishForm.subgroup.trim() || null,
        imageUrl: dishForm.imageUrl.trim() || null,
        stockRemaining:
          dishForm.stockRemaining.trim() && Number.isFinite(parsedStock) && parsedStock >= 0
            ? parsedStock
            : null,
        ...(dishForm.sortOrder.trim() && Number.isFinite(parsedSort) && parsedSort >= 0
          ? { sortOrder: parsedSort }
          : {}),
        prepStation: dishForm.prepStation,
        isAvailable: dishForm.isAvailable,
        isSpecial: dishForm.isSpecial,
        allergens: dishForm.allergens,
        translations,
        modifierGroupIds: dishForm.modifierGroupIds,
      };
      if (editingDishId) {
        await apiFetch(`/api/v1/admin/menu/items/${editingDishId}`, { method: 'PUT', body });
        onFlash(`Updated "${dishForm.name}"`);
      } else {
        await apiFetch('/api/v1/admin/menu/items', { method: 'POST', body });
        onFlash(`Added "${dishForm.name}"`);
      }
      setDishDrawerOpen(false);
      setEditingDishId(null);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    } finally {
      setSavingDish(false);
    }
  };

  const updateComboItemQty = (item: AdminMenuItemView, delta: number) => {
    setComboForm((prev) => {
      const nextMap = { ...prev.includedItems };
      const nextQty = Math.max(0, (nextMap[item.id] ?? 0) + delta);
      if (nextQty === 0) delete nextMap[item.id];
      else nextMap[item.id] = nextQty;

      let nextDescription = prev.description;
      if (!comboDescriptionTouched) {
        const parts: string[] = [];
        const itemLookup = new Map(menuData.items.map((x) => [x.id, x]));
        for (const [id, q] of Object.entries(nextMap)) {
          const entry = itemLookup.get(id);
          if (entry && q > 0) parts.push(`${q}× ${entry.name}`);
        }
        nextDescription = parts.length > 0 ? `Includes: ${parts.join(' + ')}` : '';
      }
      return { ...prev, includedItems: nextMap, description: nextDescription };
    });
  };

  const submitCombo = async (e: FormEvent) => {
    e.preventDefault();
    const parsedPrice = parseFloat(comboForm.comboPricePounds);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      onFail(new Error('Enter a valid combo price'));
      return;
    }
    setSavingCombo(true);
    try {
      let targetCategoryId = comboForm.categoryId;
      if (targetCategoryId === CREATE_COMBOS_CAT_SENTINEL) {
        const existingComboCat = menuData.categories.find((c) => c.key === 'combos-deals');
        if (existingComboCat) {
          targetCategoryId = existingComboCat.id;
        } else {
          const createdCat = await apiFetch('/api/v1/admin/menu/categories', {
            method: 'POST',
            schema: AdminMenuCategoryViewSchema,
            body: {
              key: 'combos-deals',
              name: 'Combos & Meal Deals',
              sortOrder: 1,
              isActive: true,
            },
          });
          targetCategoryId = createdCat.id;
        }
      }

      const comboPriceMinor = Math.round(parsedPrice * 100);
      const hasDiscountOverRegular =
        comboRegularMinor > 0 && comboRegularMinor > comboPriceMinor;
      const priceMinor = hasDiscountOverRegular ? comboRegularMinor : comboPriceMinor;
      const offerPriceMinor = hasDiscountOverRegular ? comboPriceMinor : null;
      const offerLabel = hasDiscountOverRegular
        ? comboForm.offerLabel.trim() || 'Combo Deal'
        : null;

      const allergens = Array.from(
        new Set<Allergen>(comboSelectedLines.flatMap((line) => line.item.allergens)),
      );

      const startDate = comboForm.offerStartsAt.trim()
        ? new Date(comboForm.offerStartsAt)
        : null;
      const endDate = comboForm.offerEndsAt.trim() ? new Date(comboForm.offerEndsAt) : null;

      await apiFetch('/api/v1/admin/menu/items', {
        method: 'POST',
        body: {
          categoryId: targetCategoryId,
          name: comboForm.name.trim(),
          description: comboForm.description.trim() || null,
          priceMinor,
          offerPriceMinor,
          offerPercentOff: null,
          offerLabel,
          offerStartsAt:
            startDate && !Number.isNaN(startDate.getTime()) ? startDate.toISOString() : null,
          offerEndsAt:
            endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : null,
          subgroup: 'Combo',
          imageUrl: comboForm.imageUrl.trim() || null,
          prepStation: comboForm.prepStation,
          isAvailable: comboForm.isAvailable,
          isSpecial: comboForm.isSpecial,
          allergens,
          modifierGroupIds: comboForm.modifierGroupIds,
        },
      });
      onFlash(`Published combo "${comboForm.name.trim()}"`);
      setComboDrawerOpen(false);
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    } finally {
      setSavingCombo(false);
    }
  };

  const applyBulkCategoryDiscount = async (mode: 'PERCENT' | 'CLEAR') => {
    const targetId = bulkCatId || menuData.categories[0]?.id;
    if (!targetId) return;
    setBulkBusy(true);
    try {
      const pct = parseInt(bulkPercentOff, 10);
      if (mode === 'PERCENT' && (!Number.isFinite(pct) || pct < 1 || pct > 90)) {
        throw new Error('Discount % must be between 1 and 90');
      }
      const startDate =
        mode === 'PERCENT' && bulkStartsAt.trim() ? new Date(bulkStartsAt) : null;
      const endDate = mode === 'PERCENT' && bulkEndsAt.trim() ? new Date(bulkEndsAt) : null;

      const res = await apiFetch(`/api/v1/admin/menu/categories/${targetId}/discount`, {
        method: 'POST',
        schema: AdminCategoryDiscountResponseSchema,
        body: {
          mode,
          ...(mode === 'PERCENT'
            ? {
                offerPercentOff: pct,
                offerLabel: bulkOfferLabel.trim() || null,
                offerStartsAt:
                  startDate && !Number.isNaN(startDate.getTime())
                    ? startDate.toISOString()
                    : null,
                offerEndsAt:
                  endDate && !Number.isNaN(endDate.getTime()) ? endDate.toISOString() : null,
              }
            : {}),
        },
      });
      const catName =
        menuData.categories.find((c) => c.id === targetId)?.name ?? 'category';
      onFlash(
        mode === 'PERCENT'
          ? `Applied ${pct}% discount to ${res.updatedCount} dishes in "${catName}"`
          : `Cleared discounts on ${res.updatedCount} dishes in "${catName}"`,
      );
      await onReloadMenu();
    } catch (err) {
      onFail(err);
    } finally {
      setBulkBusy(false);
    }
  };

  const hasActiveFilter =
    Boolean(menuQ.trim()) ||
    menuCatFilter !== 'all' ||
    menuStationFilter !== 'all' ||
    menuAvailFilter !== 'all';

  return (
    <div className="grid gap-5">
      {/* Top KPI Summary Strip */}
      <div className="admin-kpi-strip" aria-label="Menu inventory summary">
        <button
          type="button"
          className={`admin-kpi-card ${subTab === 'dishes' && menuAvailFilter === 'all' ? 'active' : ''}`}
          onClick={() => {
            setSubTab('dishes');
            setMenuAvailFilter('all');
          }}
        >
          <small>Total dishes</small>
          <b>{stats.total}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card ${subTab === 'dishes' && menuAvailFilter === 'available' ? 'active' : ''}`}
          onClick={() => {
            setSubTab('dishes');
            setMenuAvailFilter('available');
          }}
        >
          <small>Available now</small>
          <b style={{ color: 'var(--ok)' }}>{stats.available}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card ${subTab === 'dishes' && menuAvailFilter === '86' ? 'active' : ''}`}
          onClick={() => {
            setSubTab('dishes');
            setMenuAvailFilter('86');
          }}
        >
          <small>Sold out (86&apos;d)</small>
          <b style={{ color: stats.eightySix > 0 ? 'var(--crimson)' : '#18181B' }}>
            {stats.eightySix}
          </b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card ${subTab === 'deals' ? 'active' : ''}`}
          onClick={() => setSubTab('deals')}
        >
          <small>Offers &amp; combos</small>
          <b>{stats.dealsTotal}</b>
        </button>
        <button
          type="button"
          className={`admin-kpi-card ${subTab === 'categories' ? 'active' : ''}`}
          onClick={() => setSubTab('categories')}
        >
          <small>Categories</small>
          <b>{stats.categories}</b>
        </button>
      </div>

      {/* Sub-navigation + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="admin-subtabs" role="tablist" aria-label="Menu workspace sections">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'dishes'}
            className={`admin-subtab ${subTab === 'dishes' ? 'active' : ''}`}
            onClick={() => setSubTab('dishes')}
          >
            Dishes &amp; 86 ({menuData.items.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'categories'}
            className={`admin-subtab ${subTab === 'categories' ? 'active' : ''}`}
            onClick={() => setSubTab('categories')}
          >
            Categories ({menuData.categories.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'deals'}
            className={`admin-subtab ${subTab === 'deals' ? 'active' : ''}`}
            onClick={() => setSubTab('deals')}
          >
            Offers, Discounts &amp; Combos ({stats.dealsTotal})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn ghost sm" onClick={openComboDrawer}>
            + New Combo / Deal
          </button>
          <button type="button" className="btn sm" onClick={openNewDishDrawer}>
            + Add Dish
          </button>
        </div>
      </div>

      {/* SUBTAB 1: FULL-WIDTH DISHES & 86 */}
      {subTab === 'dishes' && (
        <div className="panel grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="h3">Menu &amp; 86 availability ({filteredDishes.length})</h2>
            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              <input
                className="inp"
                placeholder="Search dish name or ingredient…"
                value={menuQ}
                onChange={(e) => setMenuQ(e.target.value)}
                style={{ minWidth: 210, maxWidth: 280, flex: '1 1 210px' }}
              />
              <select
                className="inp"
                aria-label="Filter category"
                value={menuCatFilter}
                onChange={(e) => setMenuCatFilter(e.target.value)}
                style={{ width: 175 }}
              >
                <option value="all">All categories</option>
                {menuData.categories.map((c) => (
                  <option key={c.id} value={c.key}>
                    {c.name} ({categoryItemCounts.get(c.id)?.length ?? 0})
                  </option>
                ))}
              </select>
              <select
                className="inp"
                aria-label="Filter prep station"
                value={menuStationFilter}
                onChange={(e) => setMenuStationFilter(e.target.value as 'all' | PrepStation)}
                style={{ width: 145 }}
              >
                <option value="all">All stations</option>
                {STATIONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                className="inp"
                aria-label="Filter availability"
                value={menuAvailFilter}
                onChange={(e) => setMenuAvailFilter(e.target.value as DishStatusFilter)}
                style={{ width: 165 }}
              >
                <option value="all">All status</option>
                <option value="available">Available only</option>
                <option value="86">86&apos;d (Sold out)</option>
                <option value="offers">On offer / discount</option>
                <option value="combos">Combos &amp; deals</option>
              </select>
              {hasActiveFilter && (
                <button
                  type="button"
                  className="mini"
                  onClick={() => {
                    setMenuQ('');
                    setMenuCatFilter('all');
                    setMenuStationFilter('all');
                    setMenuAvailFilter('all');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="hist">
              <thead>
                <tr>
                  <th>Dish</th>
                  <th>Category</th>
                  <th>Station</th>
                  <th className="r">Price</th>
                  <th>Status (86)</th>
                  <th className="r">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDishes.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-stone">
                      No dishes match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredDishes.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="flex items-start gap-3">
                          {item.imageUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={item.imageUrl} alt={item.name} className="admin-thumb" />
                          ) : (
                            <span className="w-10 h-10 rounded-[6px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] text-[13px] font-bold flex items-center justify-center shrink-0">
                              {item.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <b className="text-[14.5px]">{item.name}</b>
                              {isComboItem(item) && (
                                <span className="offer-chip">COMBO</span>
                              )}
                              {item.isSpecial && <span className="k-st">SPECIAL</span>}
                              {item.stockRemaining != null && (
                                <span className="k-st">{item.stockRemaining} left</span>
                              )}
                            </div>
                            {item.description && (
                              <small className="text-[12px] text-stone block truncate max-w-[340px]">
                                {item.description}
                              </small>
                            )}
                            {(item.allergens.length > 0 || item.modifierGroupIds.length > 0) && (
                              <div className="flex flex-wrap gap-1 mt-1">
                                {item.modifierGroupIds.map((gid) => {
                                  const g = modifierGroupMap.get(gid);
                                  return g ? (
                                    <span key={gid} className="k-st">
                                      {g.name}
                                    </span>
                                  ) : null;
                                })}
                                {item.allergens.map((a) => (
                                  <span key={a} className="admin-tag-allergy">
                                    {a}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="font-medium">{item.categoryName}</span>
                        {item.subgroup && (
                          <small className="block text-[11.5px] text-stone">{item.subgroup}</small>
                        )}
                      </td>
                      <td>
                        <span className="k-st">{item.prepStation}</span>
                      </td>
                      <td className="r">
                        {item.priceMinor == null ? (
                          'Ask us'
                        ) : item.hasActiveOffer && item.effectivePriceMinor != null ? (
                          <div className="inline-flex flex-col items-end gap-0.5">
                            <span className="text-crimson font-semibold num">
                              {formatMoney(item.effectivePriceMinor, currencySymbol)}
                            </span>
                            <div className="inline-flex items-center gap-1">
                              <span className="price-orig num">
                                {formatMoney(item.priceMinor, currencySymbol)}
                              </span>
                              {item.offerBadge && (
                                <span className="offer-chip">{item.offerBadge}</span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="num font-medium">
                              {formatMoney(item.priceMinor, currencySymbol)}
                            </span>
                            {(item.offerPriceMinor != null || item.offerPercentOff != null) && (
                              <small className="block text-[11px] text-stone">
                                Scheduled offer
                              </small>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          data-testid={`toggle-86-${item.slug}`}
                          onClick={() => void toggle86(item)}
                          className={`pill ${item.isAvailable ? 'paid' : 'unpaid'}`}
                          style={{ cursor: 'pointer', background: 'var(--white)' }}
                        >
                          {item.isAvailable ? 'AVAILABLE' : "86'D"}
                        </button>
                      </td>
                      <td className="r" style={{ whiteSpace: 'nowrap' }}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            className="mini"
                            onClick={() =>
                              openDishDrawerForItem(item, { presetPercentOffer: true })
                            }
                            title="Add or edit discount on this dish"
                          >
                            Offer
                          </button>
                          <button
                            type="button"
                            className="mini"
                            onClick={() => openDishDrawerForItem(item)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="mini"
                            onClick={() =>
                              openDishDrawerForItem(item, { asDuplicate: true })
                            }
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            className="mini"
                            style={{ color: 'var(--crimson)' }}
                            onClick={() => void deleteDish(item)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUBTAB 2: CATEGORIES & MODIFIER GROUPS */}
      {subTab === 'categories' && (
        <div className="grid gap-5">
          <div className="panel grid gap-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="h3">Menu Categories ({menuData.categories.length})</h2>
                <p className="text-[13px] text-stone mt-0.5">
                  Create, rename, reorder, or safely delete categories. Categories with dishes alert
                  you first and let you move dishes or inspect them before removing.
                </p>
              </div>
            </div>

            <div className="admin-subpanel">
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_180px_110px_auto] gap-3 items-end">
                <label className="field">
                  <span>New category name *</span>
                  <input
                    value={catForm.name}
                    onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Ramen Bowls"
                  />
                </label>
                <label className="field">
                  <span>Slug key (optional)</span>
                  <input
                    value={catForm.key}
                    onChange={(e) => setCatForm((f) => ({ ...f, key: e.target.value }))}
                    placeholder="ramen-bowls"
                  />
                </label>
                <label className="field">
                  <span>Sort order</span>
                  <input
                    type="number"
                    min="0"
                    max="999"
                    value={catForm.sortOrder}
                    onChange={(e) => setCatForm((f) => ({ ...f, sortOrder: e.target.value }))}
                  />
                </label>
                <button
                  type="button"
                  className="btn sm"
                  style={{ height: 46 }}
                  onClick={() => void submitCategory()}
                >
                  + Add Category
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="hist">
                <thead>
                  <tr>
                    <th>Category name</th>
                    <th>Key</th>
                    <th className="r">Sort</th>
                    <th className="r">Dishes</th>
                    <th className="r">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {menuData.categories.map((cat) => {
                    const count = categoryItemCounts.get(cat.id)?.length ?? 0;
                    const isEditing = editingCategoryId === cat.id;
                    return (
                      <tr key={cat.id}>
                        <td>
                          {isEditing ? (
                            <input
                              className="inp"
                              aria-label="Edit category name"
                              value={catEditForm.name}
                              onChange={(e) =>
                                setCatEditForm((f) => ({ ...f, name: e.target.value }))
                              }
                            />
                          ) : (
                            <b className="text-[14.5px]">{cat.name}</b>
                          )}
                        </td>
                        <td>
                          <span className="font-mono text-[12.5px] text-stone">{cat.key}</span>
                        </td>
                        <td className="r">
                          {isEditing ? (
                            <input
                              type="number"
                              className="inp"
                              style={{ width: 84 }}
                              value={catEditForm.sortOrder}
                              onChange={(e) =>
                                setCatEditForm((f) => ({ ...f, sortOrder: e.target.value }))
                              }
                            />
                          ) : (
                            <span className="num">{cat.sortOrder}</span>
                          )}
                        </td>
                        <td className="r">
                          <span
                            className={`pill ${count > 0 ? 'paid' : 'unpaid'}`}
                            style={{ background: 'var(--white)' }}
                          >
                            {count === 0 ? 'Empty' : `${count} dish${count === 1 ? '' : 'es'}`}
                          </span>
                        </td>
                        <td className="r" style={{ whiteSpace: 'nowrap' }}>
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                className="btn sm"
                                onClick={() => void saveCategoryRename(cat.id)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="mini"
                                onClick={() => setEditingCategoryId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              {count > 0 && (
                                <button
                                  type="button"
                                  className="mini"
                                  onClick={() => {
                                    setMenuCatFilter(cat.key);
                                    setSubTab('dishes');
                                  }}
                                >
                                  View dishes
                                </button>
                              )}
                              <button
                                type="button"
                                className="mini"
                                onClick={() => {
                                  setEditingCategoryId(cat.id);
                                  setCatEditForm({
                                    name: cat.name,
                                    sortOrder: String(cat.sortOrder),
                                  });
                                }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                className="mini"
                                style={{ color: 'var(--crimson)' }}
                                data-testid={`delete-category-${cat.key}`}
                                onClick={() => openDeleteCategoryModal(cat)}
                              >
                                Delete
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel grid gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="h3">Modifier &amp; Add-on Groups ({menuData.modifierGroups.length})</h3>
              <button
                type="button"
                className="mini"
                onClick={() => setShowNewMod((v) => !v)}
              >
                {showNewMod ? 'Close' : '+ New Modifier Group'}
              </button>
            </div>
            {showNewMod && (
              <div className="admin-subpanel">
                <label className="field">
                  <span>Group name (e.g. Broth, Toppings, Choose Drink)</span>
                  <input
                    value={modForm.name}
                    onChange={(e) => setModForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Choose Drink"
                  />
                </label>
                <div className="flex flex-wrap gap-4 text-[12.5px] font-semibold">
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={modForm.required}
                      onChange={(e) =>
                        setModForm((f) => ({ ...f, required: e.target.checked }))
                      }
                    />
                    Required choice
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={modForm.multiSelect}
                      onChange={(e) =>
                        setModForm((f) => ({ ...f, multiSelect: e.target.checked }))
                      }
                    />
                    Allow multiple selections
                  </label>
                </div>
                <div className="grid gap-2">
                  {modForm.options.map((opt, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-[1fr_92px_auto_auto] gap-2 items-center"
                    >
                      <input
                        className="inp"
                        placeholder={`Option ${idx + 1} label`}
                        value={opt.label}
                        onChange={(e) =>
                          setModForm((f) => {
                            const next = [...f.options];
                            next[idx] = { ...next[idx]!, label: e.target.value };
                            return { ...f, options: next };
                          })
                        }
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="inp"
                        title="Extra price"
                        value={opt.pricePounds}
                        onChange={(e) =>
                          setModForm((f) => {
                            const next = [...f.options];
                            next[idx] = { ...next[idx]!, pricePounds: e.target.value };
                            return { ...f, options: next };
                          })
                        }
                      />
                      <label className="text-[12px] flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={opt.isDefault}
                          onChange={(e) =>
                            setModForm((f) => {
                              const next = [...f.options];
                              next[idx] = { ...next[idx]!, isDefault: e.target.checked };
                              return { ...f, options: next };
                            })
                          }
                        />
                        Default
                      </label>
                      {modForm.options.length > 1 && (
                        <button
                          type="button"
                          className="mini"
                          onClick={() =>
                            setModForm((f) => ({
                              ...f,
                              options: f.options.filter((_, i) => i !== idx),
                            }))
                          }
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="mini"
                    onClick={() =>
                      setModForm((f) => ({
                        ...f,
                        options: [...f.options, { label: '', pricePounds: '0', isDefault: false }],
                      }))
                    }
                  >
                    + Add option
                  </button>
                  <button
                    type="button"
                    className="btn sm ml-auto"
                    onClick={() => void submitModifierGroup()}
                  >
                    Create group
                  </button>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {menuData.modifierGroups.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-2 p-3 border border-[#D4D4D8] rounded-[8px] bg-[#FAFAFA] text-[13px]"
                >
                  <div className="min-w-0">
                    <b>{g.name}</b>{' '}
                    <small className="text-stone block">
                      {g.options.map((o) => o.label).join(' · ')}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="mini"
                    onClick={async () => {
                      try {
                        await apiFetch(`/api/v1/admin/menu/modifier-groups/${g.id}`, {
                          method: 'DELETE',
                        });
                        onFlash(`Deleted modifier group "${g.name}"`);
                        await onReloadMenu();
                      } catch (err) {
                        onFail(err);
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: OFFERS, DISCOUNTS & COMBOS */}
      {subTab === 'deals' && (
        <div className="grid gap-5">
          {/* Combos & Meal Deals Section */}
          <div className="panel grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="h3">Combos &amp; Meal Deals ({comboDishes.length})</h2>
                <p className="text-[13px] text-stone mt-0.5">
                  Bundle dishes into fixed-price meal deals with automatic regular-value savings
                  shown across Online Menu, POS Till, Waiter Pad, and Kitchen KDS.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {onOpenPromosTab && (
                  <button type="button" className="btn ghost sm" onClick={onOpenPromosTab}>
                    Cart Promo Codes &amp; Events →
                  </button>
                )}
                <button type="button" className="btn sm" onClick={openComboDrawer}>
                  + Create Combo / Meal Deal
                </button>
              </div>
            </div>

            {comboDishes.length === 0 ? (
              <div className="admin-subpanel text-center py-6">
                <p className="text-[14px] font-semibold text-ink">No combo meal deals created yet</p>
                <p className="text-[13px] text-stone mt-1">
                  Create bundles like &ldquo;Momo + Drink Combo&rdquo; or &ldquo;Lunch Set for 2&rdquo; to
                  increase average order value.
                </p>
                <div className="mt-3">
                  <button type="button" className="btn sm" onClick={openComboDrawer}>
                    + Create First Combo
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {comboDishes.map((combo) => {
                  const saleMinor = combo.effectivePriceMinor ?? combo.priceMinor;
                  const origMinor = combo.priceMinor;
                  const savingsMinor =
                    origMinor != null && saleMinor != null && origMinor > saleMinor
                      ? origMinor - saleMinor
                      : 0;
                  return (
                    <div
                      key={combo.id}
                      className="border border-[#D4D4D8] rounded-[10px] p-4 bg-white grid gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {combo.imageUrl && (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={combo.imageUrl} alt={combo.name} className="admin-thumb" />
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <b className="text-[15px]">{combo.name}</b>
                              {combo.offerBadge && (
                                <span className="offer-chip">{combo.offerBadge}</span>
                              )}
                            </div>
                            <small className="text-[12px] text-stone block mt-0.5">
                              {combo.categoryName} · {combo.prepStation}
                            </small>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggle86(combo)}
                          className={`pill ${combo.isAvailable ? 'paid' : 'unpaid'}`}
                          style={{ cursor: 'pointer', background: 'var(--white)' }}
                        >
                          {combo.isAvailable ? 'AVAILABLE' : "86'D"}
                        </button>
                      </div>

                      {combo.description && (
                        <p className="text-[13px] text-stone leading-snug">{combo.description}</p>
                      )}

                      <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-[#E4E4E7]">
                        <div className="flex items-baseline gap-2">
                          <b className="text-[17px] text-crimson num">
                            {saleMinor != null ? formatMoney(saleMinor, currencySymbol) : 'Ask us'}
                          </b>
                          {savingsMinor > 0 && origMinor != null && (
                            <span className="price-orig num">
                              {formatMoney(origMinor, currencySymbol)}
                            </span>
                          )}
                        </div>
                        {savingsMinor > 0 && (
                          <span className="text-[12px] font-semibold text-ok num">
                            Saves {formatMoney(savingsMinor, currencySymbol)}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          className="mini"
                          onClick={() => openDishDrawerForItem(combo)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="mini"
                          style={{ color: 'var(--crimson)' }}
                          onClick={() => void deleteDish(combo)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Individual Dish Discounts Section */}
          <div className="panel grid gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="h3">Discounted Dishes ({discountedDishes.length})</h2>
                <p className="text-[13px] text-stone mt-0.5">
                  Manage sale prices (`£`) and percentage discounts (`% Off`) on individual dishes.
                </p>
              </div>
              {nonDiscountedDishes.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    className="inp"
                    aria-label="Select dish to discount"
                    value={quickDiscountItemId}
                    onChange={(e) => setQuickDiscountItemId(e.target.value)}
                    style={{ width: 220 }}
                  >
                    <option value="">Pick a dish to discount…</option>
                    {nonDiscountedDishes.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({formatMoney(d.priceMinor ?? 0, currencySymbol)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={!quickDiscountItemId}
                    onClick={() => {
                      const target = menuData.items.find((i) => i.id === quickDiscountItemId);
                      if (target) openDishDrawerForItem(target, { presetPercentOffer: true });
                    }}
                  >
                    Add Discount
                  </button>
                </div>
              )}
            </div>

            {discountedDishes.length === 0 ? (
              <p className="text-[13px] text-stone py-2">
                No individual dishes currently have an active or scheduled discount. Pick a dish
                above or use Bulk Category Discount below.
              </p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="hist">
                  <thead>
                    <tr>
                      <th>Dish</th>
                      <th>Offer badge</th>
                      <th className="r">Regular</th>
                      <th className="r">Offer price</th>
                      <th>Schedule</th>
                      <th className="r">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {discountedDishes.map((item) => {
                      const saleMinor = item.effectivePriceMinor ?? item.offerPriceMinor;
                      return (
                        <tr key={item.id}>
                          <td>
                            <b>{item.name}</b>
                            <small className="block text-[11.5px] text-stone">
                              {item.categoryName}
                            </small>
                          </td>
                          <td>
                            {item.offerBadge ? (
                              <span className="offer-chip">{item.offerBadge}</span>
                            ) : item.offerPercentOff ? (
                              <span className="offer-chip">{item.offerPercentOff}% OFF</span>
                            ) : (
                              'Sale'
                            )}
                          </td>
                          <td className="r num text-stone">
                            {item.priceMinor != null
                              ? formatMoney(item.priceMinor, currencySymbol)
                              : '—'}
                          </td>
                          <td className="r num font-semibold text-crimson">
                            {saleMinor != null
                              ? formatMoney(saleMinor, currencySymbol)
                              : '—'}
                          </td>
                          <td className="text-[12px] text-stone">
                            {item.offerStartsAt || item.offerEndsAt
                              ? `${item.offerStartsAt ? new Date(item.offerStartsAt).toLocaleDateString('en-GB') : 'Now'} → ${item.offerEndsAt ? new Date(item.offerEndsAt).toLocaleDateString('en-GB') : 'Ongoing'}`
                              : 'Always active'}
                          </td>
                          <td className="r" style={{ whiteSpace: 'nowrap' }}>
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                className="mini"
                                onClick={() => openDishDrawerForItem(item)}
                              >
                                Edit offer
                              </button>
                              <button
                                type="button"
                                className="mini"
                                style={{ color: 'var(--crimson)' }}
                                onClick={() => void clearDishOffer(item)}
                              >
                                Remove offer
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Bulk Category Discount Section */}
          <div className="panel grid gap-4">
            <div>
              <h2 className="h3">Bulk Category Discount (Happy Hour / Category Sale)</h2>
              <p className="text-[13px] text-stone mt-0.5">
                Apply or clear a percentage discount across every priced dish in a category at once.
              </p>
            </div>

            <div className="admin-subpanel grid gap-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="field">
                  <span>Target Category</span>
                  <select
                    value={bulkCatId || menuData.categories[0]?.id || ''}
                    onChange={(e) => setBulkCatId(e.target.value)}
                  >
                    {menuData.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({categoryItemCounts.get(c.id)?.length ?? 0} dishes)
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>Discount % (1–90)</span>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={bulkPercentOff}
                    onChange={(e) => setBulkPercentOff(e.target.value)}
                  />
                </label>

                <label className="field">
                  <span>Offer Badge Label (optional)</span>
                  <input
                    maxLength={40}
                    value={bulkOfferLabel}
                    onChange={(e) => setBulkOfferLabel(e.target.value)}
                    placeholder="e.g. Happy Hour, Lunch Deal"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[12.5px] font-medium text-stone">Quick %:</span>
                {[10, 15, 20, 25, 30].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={`h-[32px] px-3 rounded-[6px] border text-[12.5px] font-semibold ${
                      bulkPercentOff === String(pct)
                        ? 'bg-ink border-ink text-white'
                        : 'bg-white border-line text-ink hover:border-ink'
                    }`}
                    onClick={() => setBulkPercentOff(String(pct))}
                  >
                    {pct}% off
                  </button>
                ))}
              </div>

              <div className="grid2">
                <label className="field">
                  <span>Starts at (optional)</span>
                  <input
                    type="datetime-local"
                    value={bulkStartsAt}
                    onChange={(e) => setBulkStartsAt(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Ends at (optional)</span>
                  <input
                    type="datetime-local"
                    value={bulkEndsAt}
                    onChange={(e) => setBulkEndsAt(e.target.value)}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={bulkBusy}
                  onClick={() => void applyBulkCategoryDiscount('CLEAR')}
                >
                  Clear Category Discounts
                </button>
                <button
                  type="button"
                  className="btn sm"
                  disabled={bulkBusy}
                  onClick={() => void applyBulkCategoryDiscount('PERCENT')}
                >
                  Apply {bulkPercentOff || '0'}% Discount to Category
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SLIDE-OVER DRAWER: ADD / EDIT DISH */}
      {dishDrawerOpen && (
        <div
          className="admin-drawer-ov"
          role="dialog"
          aria-modal="true"
          aria-label={editingDishId ? 'Edit dish' : 'Add dish'}
          onClick={() => setDishDrawerOpen(false)}
        >
          <form
            className="admin-drawer"
            onSubmit={(e) => void submitDish(e)}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-drawer-head">
              <div>
                <h2 className="h3">{editingDishId ? 'Edit Dish' : 'Add New Dish'}</h2>
                <p className="text-[12.5px] text-stone">
                  Updates sync immediately to Menu, POS Till, Waiter Pad, and Kitchen KDS.
                </p>
              </div>
              <button
                type="button"
                className="w-9 h-9 rounded-[8px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] flex items-center justify-center"
                onClick={() => setDishDrawerOpen(false)}
                aria-label="Close dish drawer"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            <div className="admin-drawer-body">
              <label className="field">
                <span>Dish Name *</span>
                <input
                  required
                  value={dishForm.name}
                  onChange={(e) => setDishForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Spicy Mango Crispy Duck"
                />
              </label>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[13px] font-semibold">Category</span>
                  <button
                    type="button"
                    className="mini"
                    onClick={() => setShowInlineCat((v) => !v)}
                  >
                    {showInlineCat ? 'Close' : '+ New Category'}
                  </button>
                </div>
                <label className="field">
                  <select
                    aria-label="Category"
                    value={dishForm.categoryId}
                    onChange={(e) => setDishForm((f) => ({ ...f, categoryId: e.target.value }))}
                  >
                    {menuData.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                {showInlineCat && (
                  <div className="admin-subpanel mt-2">
                    <div className="grid2">
                      <label className="field">
                        <span>Category name</span>
                        <input
                          value={catForm.name}
                          onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                          placeholder="e.g. Ramen Bowls"
                        />
                      </label>
                      <label className="field">
                        <span>Key (optional)</span>
                        <input
                          value={catForm.key}
                          onChange={(e) => setCatForm((f) => ({ ...f, key: e.target.value }))}
                          placeholder="ramen-bowls"
                        />
                      </label>
                    </div>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => void submitCategory()}
                    >
                      Add category
                    </button>
                  </div>
                )}
              </div>

              <label className="field">
                <span>Description (shown on menu)</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={dishForm.description}
                  onChange={(e) => setDishForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Ingredients, cooking style, portion notes…"
                />
              </label>

              <div className="grid2">
                <label className="field">
                  <span>Price ({currencySymbol}, blank = Ask us)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={dishForm.pricePounds}
                    onChange={(e) => setDishForm((f) => ({ ...f, pricePounds: e.target.value }))}
                    placeholder="9.99"
                  />
                </label>
                <label className="field">
                  <span>Prep Station</span>
                  <select
                    value={dishForm.prepStation}
                    onChange={(e) =>
                      setDishForm((f) => ({ ...f, prepStation: e.target.value as PrepStation }))
                    }
                  >
                    {STATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Dish Discount / Offer */}
              <div className="admin-subpanel grid gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold">
                    Dish Discount / Offer (Optional)
                  </span>
                  {dishForm.offerMode !== 'NONE' && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() =>
                        setDishForm((f) => ({
                          ...f,
                          offerMode: 'NONE',
                          offerPricePounds: '',
                          offerLabel: '',
                          offerStartsAt: '',
                          offerEndsAt: '',
                        }))
                      }
                    >
                      Clear offer
                    </button>
                  )}
                </div>

                <div className="seg sm">
                  {(
                    [
                      ['NONE', 'No offer'],
                      ['PRICE', `Sale price (${currencySymbol})`],
                      ['PERCENT', '% Off'],
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      className={dishForm.offerMode === mode ? 'active' : ''}
                      onClick={() => setDishForm((f) => ({ ...f, offerMode: mode }))}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {dishForm.offerMode !== 'NONE' &&
                  (() => {
                    const baseP = parseFloat(dishForm.pricePounds);
                    const baseMinor =
                      dishForm.pricePounds.trim() && Number.isFinite(baseP) && baseP > 0
                        ? Math.round(baseP * 100)
                        : null;
                    const saleP = parseFloat(dishForm.offerPricePounds);
                    const pctNum = parseInt(dishForm.offerPercentOff, 10);
                    const previewSaleMinor =
                      dishForm.offerMode === 'PRICE'
                        ? dishForm.offerPricePounds.trim() && Number.isFinite(saleP)
                          ? Math.round(saleP * 100)
                          : null
                        : baseMinor != null &&
                            Number.isFinite(pctNum) &&
                            pctNum >= 1 &&
                            pctNum <= 90
                          ? Math.round((baseMinor * (100 - pctNum)) / 100)
                          : null;

                    return (
                      <div className="grid gap-3 pt-1">
                        {dishForm.offerMode === 'PRICE' ? (
                          <div className="grid2">
                            <label className="field">
                              <span>Sale price ({currencySymbol})</span>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={dishForm.offerPricePounds}
                                onChange={(e) =>
                                  setDishForm((f) => ({
                                    ...f,
                                    offerPricePounds: e.target.value,
                                  }))
                                }
                                placeholder="7.99"
                              />
                            </label>
                            <label className="field">
                              <span>Offer badge label</span>
                              <input
                                maxLength={40}
                                value={dishForm.offerLabel}
                                onChange={(e) =>
                                  setDishForm((f) => ({ ...f, offerLabel: e.target.value }))
                                }
                                placeholder="e.g. Lunch Deal, Happy Hour"
                              />
                            </label>
                          </div>
                        ) : (
                          <div className="grid gap-2">
                            <div className="flex flex-wrap gap-1.5">
                              {[10, 15, 20, 25, 30].map((pct) => (
                                <button
                                  key={pct}
                                  type="button"
                                  className={`h-[30px] px-2.5 rounded-[6px] border text-[12px] font-semibold ${
                                    dishForm.offerPercentOff === String(pct)
                                      ? 'bg-ink border-ink text-white'
                                      : 'bg-white border-line text-ink hover:border-ink'
                                  }`}
                                  onClick={() =>
                                    setDishForm((f) => ({ ...f, offerPercentOff: String(pct) }))
                                  }
                                >
                                  {pct}% off
                                </button>
                              ))}
                            </div>
                            <div className="grid2">
                              <label className="field">
                                <span>Discount % (1–90)</span>
                                <input
                                  type="number"
                                  min="1"
                                  max="90"
                                  step="1"
                                  value={dishForm.offerPercentOff}
                                  onChange={(e) =>
                                    setDishForm((f) => ({
                                      ...f,
                                      offerPercentOff: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              <label className="field">
                                <span>Offer badge label</span>
                                <input
                                  maxLength={40}
                                  value={dishForm.offerLabel}
                                  onChange={(e) =>
                                    setDishForm((f) => ({ ...f, offerLabel: e.target.value }))
                                  }
                                  placeholder="e.g. Lunch Deal, Happy Hour"
                                />
                              </label>
                            </div>
                          </div>
                        )}

                        {baseMinor != null &&
                          previewSaleMinor != null &&
                          previewSaleMinor < baseMinor && (
                            <div className="text-[12.5px] font-semibold text-ok">
                              Customer pays {formatMoney(previewSaleMinor, currencySymbol)} (regular{' '}
                              <span className="line-through text-stone">
                                {formatMoney(baseMinor, currencySymbol)}
                              </span>{' '}
                              · saves {formatMoney(baseMinor - previewSaleMinor, currencySymbol)})
                            </div>
                          )}

                        <div className="grid2">
                          <label className="field">
                            <span>Starts at (optional)</span>
                            <input
                              type="datetime-local"
                              value={dishForm.offerStartsAt}
                              onChange={(e) =>
                                setDishForm((f) => ({ ...f, offerStartsAt: e.target.value }))
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Ends at (optional)</span>
                            <input
                              type="datetime-local"
                              value={dishForm.offerEndsAt}
                              onChange={(e) =>
                                setDishForm((f) => ({ ...f, offerEndsAt: e.target.value }))
                              }
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })()}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="field">
                  <span>Subgroup (optional)</span>
                  <input
                    list="admin-subgroups"
                    value={dishForm.subgroup}
                    onChange={(e) => setDishForm((f) => ({ ...f, subgroup: e.target.value }))}
                    placeholder="e.g. curries"
                  />
                  <datalist id="admin-subgroups">
                    {existingSubgroups.map((sg) => (
                      <option key={sg} value={sg} />
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  <span>Sort Order</span>
                  <input
                    type="number"
                    min="0"
                    max="9999"
                    value={dishForm.sortOrder}
                    onChange={(e) => setDishForm((f) => ({ ...f, sortOrder: e.target.value }))}
                    placeholder="Auto"
                  />
                </label>
                <label className="field">
                  <span>Portions Left (Auto-86)</span>
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    value={dishForm.stockRemaining}
                    onChange={(e) =>
                      setDishForm((f) => ({ ...f, stockRemaining: e.target.value }))
                    }
                    placeholder="Unlimited"
                  />
                </label>
              </div>

              {/* Photo */}
              <div className="admin-subpanel grid gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold">Dish Photo</span>
                  <div className="flex items-center gap-2">
                    {mediaStatus && (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-[4px] border ${
                          mediaStatus.configured
                            ? 'border-ok text-ok bg-white'
                            : 'border-line text-stone bg-white'
                        }`}
                      >
                        {mediaStatus.configured ? 'Cloud S3 CDN' : 'Local inline'}
                      </span>
                    )}
                    {dishForm.imageUrl && (
                      <button
                        type="button"
                        className="mini"
                        onClick={() => setDishForm((f) => ({ ...f, imageUrl: '' }))}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <input
                  className="inp"
                  value={dishForm.imageUrl}
                  onChange={(e) => setDishForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  placeholder="https://… or upload below"
                />
                <div
                  className={`admin-dropzone ${photoDragging ? 'is-drag' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPhotoDragging(true);
                  }}
                  onDragLeave={() => setPhotoDragging(false)}
                  onDrop={(e: DragEvent<HTMLDivElement>) => {
                    e.preventDefault();
                    setPhotoDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) {
                      void processPhoto(
                        file,
                        (url) => setDishForm((f) => ({ ...f, imageUrl: url })),
                        setPhotoUploading,
                      );
                    }
                  }}
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[12px] text-stone">
                      {photoUploading ? 'Uploading photo…' : 'Drop an image here or upload'}
                    </span>
                    <label className="mini inline-flex items-center cursor-pointer">
                      <span>{photoUploading ? 'Uploading…' : 'Upload Photo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={photoUploading}
                        className="hidden"
                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          if (file) {
                            void processPhoto(
                              file,
                              (url) => setDishForm((f) => ({ ...f, imageUrl: url })),
                              setPhotoUploading,
                            );
                          }
                        }}
                      />
                    </label>
                  </div>
                  <div className="dish hov" style={{ maxWidth: 210 }}>
                    <ArtworkFrame
                      artKey={
                        dishForm.name
                          .toLowerCase()
                          .replace(/&/g, 'and')
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-|-$/g, '') || 'rice'
                      }
                      label={dishForm.name || 'Dish preview'}
                      imageUrl={dishForm.imageUrl.trim() || null}
                      isSpecial={dishForm.isSpecial}
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-5 text-[13.5px] font-semibold">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dishForm.isAvailable}
                    onChange={(e) =>
                      setDishForm((f) => ({ ...f, isAvailable: e.target.checked }))
                    }
                  />
                  Available on menu
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dishForm.isSpecial}
                    onChange={(e) => setDishForm((f) => ({ ...f, isSpecial: e.target.checked }))}
                  />
                  House Special
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[13px] font-semibold">
                    Allergens (14 UK · {dishForm.allergens.length} selected)
                  </span>
                  {dishForm.allergens.length > 0 && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() => setDishForm((f) => ({ ...f, allergens: [] }))}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="admin-allergens">
                  {ALL_ALLERGENS.map((al) => {
                    const active = dishForm.allergens.includes(al);
                    return (
                      <button
                        key={al}
                        type="button"
                        className={`admin-chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setDishForm((f) => ({
                            ...f,
                            allergens: active
                              ? f.allergens.filter((x) => x !== al)
                              : [...f.allergens, al],
                          }))
                        }
                      >
                        {al}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[13px] font-semibold">
                    Modifiers &amp; Add-ons ({dishForm.modifierGroupIds.length} active)
                  </span>
                </div>
                <div className="grid gap-1.5">
                  {menuData.modifierGroups.map((g) => {
                    const checked = dishForm.modifierGroupIds.includes(g.id);
                    return (
                      <label key={g.id} className={`admin-mod-card ${checked ? 'active' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const on = e.target.checked;
                            setDishForm((f) => ({
                              ...f,
                              modifierGroupIds: on
                                ? [...f.modifierGroupIds, g.id]
                                : f.modifierGroupIds.filter((id) => id !== g.id),
                            }));
                          }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <b className="text-[13px]">{g.name}</b>
                            {g.required && <span className="k-st">Required</span>}
                            {g.multiSelect && <span className="k-st">Multi</span>}
                          </div>
                          <small className="text-[11.5px] text-stone block truncate">
                            {g.options
                              .map((o) =>
                                o.priceMinor > 0
                                  ? `${o.label} (+${formatMoney(o.priceMinor, currencySymbol)})`
                                  : o.label,
                              )
                              .join(' · ')}
                          </small>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <details className="admin-subpanel">
                <summary className="text-[13px] font-semibold cursor-pointer">
                  Multi-language Dish Names (Optional)
                </summary>
                <div className="grid gap-2 pt-2">
                  <label className="field">
                    <span>Japanese (ja)</span>
                    <input
                      value={dishForm.transJa}
                      onChange={(e) => setDishForm((f) => ({ ...f, transJa: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Chinese (zh)</span>
                    <input
                      value={dishForm.transZh}
                      onChange={(e) => setDishForm((f) => ({ ...f, transZh: e.target.value }))}
                    />
                  </label>
                  <label className="field">
                    <span>Thai (th)</span>
                    <input
                      value={dishForm.transTh}
                      onChange={(e) => setDishForm((f) => ({ ...f, transTh: e.target.value }))}
                    />
                  </label>
                </div>
              </details>
            </div>

            <div className="admin-drawer-foot">
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setDishDrawerOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn sm" disabled={savingDish}>
                {savingDish ? 'Saving…' : editingDishId ? 'Save Changes' : 'Add Dish to Menu'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SLIDE-OVER DRAWER: COMBO / MEAL DEAL BUILDER */}
      {comboDrawerOpen && (
        <div
          className="admin-drawer-ov"
          role="dialog"
          aria-modal="true"
          aria-label="Create Combo or Meal Deal"
          onClick={() => setComboDrawerOpen(false)}
        >
          <form
            className="admin-drawer"
            onSubmit={(e) => void submitCombo(e)}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-drawer-head">
              <div>
                <h2 className="h3">Create Combo / Meal Deal</h2>
                <p className="text-[12.5px] text-stone">
                  Pick dishes to bundle, set the combo deal price, and publish with automatic
                  savings.
                </p>
              </div>
              <button
                type="button"
                className="w-9 h-9 rounded-[8px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] flex items-center justify-center"
                onClick={() => setComboDrawerOpen(false)}
                aria-label="Close combo drawer"
              >
                <Icon name="x" className="ic w-4 h-4" />
              </button>
            </div>

            <div className="admin-drawer-body">
              <label className="field">
                <span>Combo Deal Name *</span>
                <input
                  required
                  value={comboForm.name}
                  onChange={(e) => setComboForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="e.g. Chicken Momo & Soft Drink Combo"
                />
              </label>

              <div className="grid2">
                <label className="field">
                  <span>Category</span>
                  <select
                    value={comboForm.categoryId}
                    onChange={(e) => setComboForm((f) => ({ ...f, categoryId: e.target.value }))}
                  >
                    {!menuData.categories.some((c) => c.key === 'combos-deals') && (
                      <option value={CREATE_COMBOS_CAT_SENTINEL}>
                        + Create &amp; use &ldquo;Combos &amp; Meal Deals&rdquo;
                      </option>
                    )}
                    {menuData.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="field">
                  <span>Prep Station</span>
                  <select
                    value={comboForm.prepStation}
                    onChange={(e) =>
                      setComboForm((f) => ({ ...f, prepStation: e.target.value as PrepStation }))
                    }
                  >
                    {STATIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Pick dishes to include */}
              <div className="admin-subpanel grid gap-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold">
                    Included Menu Dishes ({comboSelectedLines.reduce((s, r) => s + r.qty, 0)}{' '}
                    selected)
                  </span>
                  {comboRegularMinor > 0 && (
                    <span className="text-[12.5px] font-semibold text-ink num">
                      Regular Value: {formatMoney(comboRegularMinor, currencySymbol)}
                    </span>
                  )}
                </div>

                <input
                  className="inp"
                  placeholder="Search dishes to add to combo…"
                  value={comboPickerQ}
                  onChange={(e) => setComboPickerQ(e.target.value)}
                />

                <div className="max-h-[200px] overflow-y-auto grid gap-1.5 pr-1">
                  {menuData.items
                    .filter(
                      (i) =>
                        !isComboItem(i) &&
                        (!comboPickerQ.trim() ||
                          i.name.toLowerCase().includes(comboPickerQ.trim().toLowerCase())),
                    )
                    .map((item) => {
                      const qty = comboForm.includedItems[item.id] ?? 0;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[8px] border text-[13px] ${
                            qty > 0
                              ? 'bg-white border-ink'
                              : 'bg-white border-[#E4E4E7]'
                          }`}
                        >
                          <div className="min-w-0">
                            <b className="block truncate">{item.name}</b>
                            <small className="text-stone num">
                              {item.priceMinor != null
                                ? formatMoney(item.priceMinor, currencySymbol)
                                : 'Ask us'}
                            </small>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              className="mini"
                              onClick={() => updateComboItemQty(item, -1)}
                              disabled={qty === 0}
                            >
                              −
                            </button>
                            <span className="w-6 text-center font-semibold num">{qty}</span>
                            <button
                              type="button"
                              className="mini"
                              onClick={() => updateComboItemQty(item, 1)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="grid2">
                <label className="field">
                  <span>Combo Deal Price ({currencySymbol}) *</span>
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={comboForm.comboPricePounds}
                    onChange={(e) =>
                      setComboForm((f) => ({ ...f, comboPricePounds: e.target.value }))
                    }
                    placeholder="8.99"
                  />
                </label>
                <label className="field">
                  <span>Combo Badge Label</span>
                  <input
                    maxLength={40}
                    value={comboForm.offerLabel}
                    onChange={(e) => setComboForm((f) => ({ ...f, offerLabel: e.target.value }))}
                    placeholder="Combo Deal"
                  />
                </label>
              </div>

              {(() => {
                const p = parseFloat(comboForm.comboPricePounds);
                const comboMinor = Number.isFinite(p) && p >= 0 ? Math.round(p * 100) : null;
                if (
                  comboMinor != null &&
                  comboRegularMinor > 0 &&
                  comboMinor < comboRegularMinor
                ) {
                  const pct = Math.round(
                    ((comboRegularMinor - comboMinor) / comboRegularMinor) * 100,
                  );
                  return (
                    <div className="p-3 rounded-[8px] bg-ok/10 border border-ok/30 text-ok text-[13px] font-semibold">
                      Customer pays {formatMoney(comboMinor, currencySymbol)} · Regular combined
                      value {formatMoney(comboRegularMinor, currencySymbol)} · Saves{' '}
                      {formatMoney(comboRegularMinor - comboMinor, currencySymbol)} ({pct}% off)
                    </div>
                  );
                }
                return null;
              })()}

              <label className="field">
                <span>What&apos;s Included (Menu Description)</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={comboForm.description}
                  onChange={(e) => {
                    setComboDescriptionTouched(true);
                    setComboForm((f) => ({ ...f, description: e.target.value }));
                  }}
                  placeholder="Includes: 1× Chicken Momo + 1× Soft Drink"
                />
              </label>

              {menuData.modifierGroups.length > 0 && (
                <div>
                  <span className="text-[13px] font-semibold block mb-1.5">
                    Optional Choice Add-ons (e.g. Choose Drink / Spice)
                  </span>
                  <div className="grid gap-1.5">
                    {menuData.modifierGroups.map((g) => {
                      const checked = comboForm.modifierGroupIds.includes(g.id);
                      return (
                        <label
                          key={g.id}
                          className={`admin-mod-card ${checked ? 'active' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const on = e.target.checked;
                              setComboForm((f) => ({
                                ...f,
                                modifierGroupIds: on
                                  ? [...f.modifierGroupIds, g.id]
                                  : f.modifierGroupIds.filter((id) => id !== g.id),
                              }));
                            }}
                          />
                          <div className="min-w-0 flex-1">
                            <b className="text-[13px]">{g.name}</b>
                            <small className="text-[11.5px] text-stone block truncate">
                              {g.options.map((o) => o.label).join(' · ')}
                            </small>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid2">
                <label className="field">
                  <span>Starts at (optional)</span>
                  <input
                    type="datetime-local"
                    value={comboForm.offerStartsAt}
                    onChange={(e) =>
                      setComboForm((f) => ({ ...f, offerStartsAt: e.target.value }))
                    }
                  />
                </label>
                <label className="field">
                  <span>Ends at (optional)</span>
                  <input
                    type="datetime-local"
                    value={comboForm.offerEndsAt}
                    onChange={(e) => setComboForm((f) => ({ ...f, offerEndsAt: e.target.value }))}
                  />
                </label>
              </div>

              <div className="admin-subpanel grid gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold">Combo Photo (Optional)</span>
                  <label className="mini inline-flex items-center cursor-pointer">
                    <span>{comboPhotoUploading ? 'Uploading…' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={comboPhotoUploading}
                      className="hidden"
                      onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) {
                          void processPhoto(
                            file,
                            (url) => setComboForm((f) => ({ ...f, imageUrl: url })),
                            setComboPhotoUploading,
                          );
                        }
                      }}
                    />
                  </label>
                </div>
                <input
                  className="inp"
                  value={comboForm.imageUrl}
                  onChange={(e) => setComboForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  placeholder="https://… or upload above"
                />
              </div>
            </div>

            <div className="admin-drawer-foot">
              <button
                type="button"
                className="btn ghost sm"
                onClick={() => setComboDrawerOpen(false)}
              >
                Cancel
              </button>
              <button type="submit" className="btn sm" disabled={savingCombo}>
                {savingCombo ? 'Publishing…' : 'Publish Combo Deal'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: CATEGORY DELETE ALERT & SAFE REASSIGNMENT */}
      {deleteCatModal && (() => {
        const itemsInCat = categoryItemCounts.get(deleteCatModal.id) ?? [];
        const otherCats = menuData.categories.filter((c) => c.id !== deleteCatModal.id);
        return (
          <div
            className="admin-modal-ov"
            role="alertdialog"
            aria-modal="true"
            aria-label={`Delete category ${deleteCatModal.name}`}
          >
            <div className="admin-modal-card">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="h3">
                    {itemsInCat.length > 0
                      ? `Cannot delete "${deleteCatModal.name}" directly`
                      : `Delete "${deleteCatModal.name}"?`}
                  </h3>
                </div>
                <button
                  type="button"
                  className="w-8 h-8 rounded-[8px] border border-[#D4D4D8] bg-[#FAFAFA] text-[#52525B] hover:text-[#18181B] flex items-center justify-center"
                  onClick={() => setDeleteCatModal(null)}
                  aria-label="Close alert"
                >
                  <Icon name="x" className="ic w-4 h-4" />
                </button>
              </div>

              {itemsInCat.length > 0 ? (
                <>
                  <div className="p-3.5 rounded-[10px] bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-[13.5px] font-semibold">
                    This category currently contains {itemsInCat.length}{' '}
                    {itemsInCat.length === 1 ? 'dish' : 'dishes'} (
                    {itemsInCat
                      .slice(0, 4)
                      .map((i) => i.name)
                      .join(', ')}
                    {itemsInCat.length > 4 ? `, +${itemsInCat.length - 4} more` : ''}). Move or
                    remove them before deleting.
                  </div>

                  {otherCats.length > 0 ? (
                    <div className="admin-subpanel grid gap-2.5">
                      <label className="field">
                        <span>Move all {itemsInCat.length} dishes to another category &amp; delete</span>
                        <select
                          value={reassignTargetId}
                          onChange={(e) => setReassignTargetId(e.target.value)}
                        >
                          {otherCats.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button
                        type="button"
                        className="btn sm"
                        disabled={deletingCat || !reassignTargetId}
                        onClick={() => void confirmDeleteCategory(true)}
                      >
                        {deletingCat
                          ? 'Moving dishes…'
                          : `Move ${itemsInCat.length} dishes & delete "${deleteCatModal.name}"`}
                      </button>
                    </div>
                  ) : (
                    <p className="text-[13px] text-stone">
                      Create another category first if you want to move these dishes, or delete the
                      dishes inside this category first.
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => {
                        setMenuCatFilter(deleteCatModal.key);
                        setDeleteCatModal(null);
                        setSubTab('dishes');
                      }}
                    >
                      View {itemsInCat.length} dishes
                    </button>
                    <button
                      type="button"
                      className="mini"
                      onClick={() => setDeleteCatModal(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[14px] text-stone">
                    &ldquo;{deleteCatModal.name}&rdquo; is empty and safe to remove permanently.
                  </p>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      className="btn ghost sm"
                      onClick={() => setDeleteCatModal(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      disabled={deletingCat}
                      onClick={() => void confirmDeleteCategory(false)}
                    >
                      {deletingCat ? 'Deleting…' : 'Delete Category'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
