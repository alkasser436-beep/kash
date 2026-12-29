import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Minus,
  Moon,
  Plus,
  Printer,
  ScanLine,
  Search,
  ShoppingCart,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, CartItem, Currency, Customer, Product } from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import { DebtCustomerModal } from './DebtCustomerModal';
import {
  formatLbp,
  formatRate,
  formatUsd,
  getDualPrices,
  roundLbp,
  toLbp,
  toUsd,
} from '../utils/currency';
import { formatWeight, normalizePluCode, parseWeightBarcode, roundQty3 } from '../utils/barcode';

interface PosViewProps {
  products: Product[];
  customers: Customer[];
  cart: CartItem[];
  selectedCartIndex: number | null;
  onSelectCartIndex: (idx: number | null) => void;
  settings: AppSettings;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  onAddProduct: (product: Product) => void;
  onBarcodeSubmit: (barcode: string) => void;
  onUpdateCartQty: (productId: string, newQty: number) => void;
  onRemoveCartItem: (productId: string) => void;
  onClearCart: () => void;
  onOpenNewProduct: (prefill?: { barcode?: string; name?: string }) => void;
  onOpenVisionScan: () => void;
  onCompleteSale: (payment: {
    paidUsd: number;
    paidLbp: number;
    changeCurrency: Currency;
    changeUsd: number;
    changeLbp: number;
  }) => void;
  onCompleteDebtSale: (payload: {
    customer: { id?: string; name: string; phone?: string; note?: string };
    paidUsd: number;
    paidLbp: number;
    changeCurrency: Currency;
  }) => Promise<void>;
  onDebtModalOpenChange?: (open: boolean) => void;
  onBackToHome: () => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  completeTriggerCount: number;
}

export const PosView: React.FC<PosViewProps> = ({
  products,
  customers,
  cart,
  selectedCartIndex,
  onSelectCartIndex,
  settings,
  searchInputRef,
  onAddProduct,
  onBarcodeSubmit,
  onUpdateCartQty,
  onRemoveCartItem,
  onClearCart,
  onOpenNewProduct,
  onOpenVisionScan,
  onCompleteSale,
  onCompleteDebtSale,
  onDebtModalOpenChange,
  onBackToHome,
  onToggleTheme,
  onToggleSound,
  completeTriggerCount,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const allKey = '__ALL__';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>(allKey);
  const [paidUsdStr, setPaidUsdStr] = useState('');
  const [paidLbpStr, setPaidLbpStr] = useState('');
  const [changeCurrency, setChangeCurrency] = useState<Currency>('LBP');
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const lastTriggerRef = useRef(completeTriggerCount);

  useEffect(() => {
    onDebtModalOpenChange?.(debtModalOpen);
  }, [debtModalOpen, onDebtModalOpenChange]);

  useEffect(() => {
    return () => {
      onDebtModalOpenChange?.(false);
    };
  }, [onDebtModalOpenChange]);

  const categories = useMemo(() => {
    const unique = new Set<string>();
    products.forEach((p) => {
      if (p.category) unique.add(p.category);
    });
    return [allKey, ...Array.from(unique)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== allKey && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.flavor.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.pluCode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, selectedCategory]);

  // Dual-currency totals for current invoice
  const totals = useMemo(() => {
    let totalUsd = 0;
    let totalLbp = 0;
    let itemCount = 0;
    for (const item of cart) {
      const dual = getDualPrices(
        item.unitPrice,
        item.unitCurrency,
        settings.exchangeRate,
        settings.lbpRounding
      );
      totalUsd += dual.usd * item.quantity;
      totalLbp += dual.lbp * item.quantity;
      itemCount += item.isWeightItem || item.unitType === 'weight' ? 1 : item.quantity;
    }
    return {
      totalUsd,
      totalLbp: roundLbp(totalLbp, settings.lbpRounding),
      itemCount,
    };
  }, [cart, settings.exchangeRate, settings.lbpRounding]);

  const paidUsd = Math.max(0, Number(paidUsdStr) || 0);
  const paidLbp = Math.max(0, Number(paidLbpStr.replace(/,/g, '')) || 0);
  const totalPaidUsd = paidUsd + toUsd(paidLbp, 'LBP', settings.exchangeRate);
  const diffUsd = totalPaidUsd - totals.totalUsd;
  const hasEnteredPayment = paidUsd > 0 || paidLbp > 0;
  const isShortPayment = hasEnteredPayment && diffUsd < -0.009;

  const effectivePaidUsd = hasEnteredPayment
    ? paidUsd
    : changeCurrency === 'USD'
    ? Number(totals.totalUsd.toFixed(2))
    : 0;
  const effectivePaidLbp = hasEnteredPayment
    ? paidLbp
    : changeCurrency === 'LBP'
    ? totals.totalLbp
    : 0;
  const changeUsd = diffUsd > 0 ? diffUsd : 0;
  const changeLbp =
    diffUsd > 0
      ? roundLbp(toLbp(diffUsd, 'USD', settings.exchangeRate), settings.lbpRounding)
      : 0;

  const handleCheckout = () => {
    if (cart.length === 0 || isShortPayment) return;
    onCompleteSale({
      paidUsd: effectivePaidUsd,
      paidLbp: effectivePaidLbp,
      changeCurrency,
      changeUsd: hasEnteredPayment ? changeUsd : 0,
      changeLbp: hasEnteredPayment ? changeLbp : 0,
    });
    setPaidUsdStr('');
    setPaidLbpStr('');
  };

  const downPaymentUsd = hasEnteredPayment && isShortPayment ? totalPaidUsd : 0;

  const handleConfirmDebtSale = async (customer: {
    id?: string;
    name: string;
    phone?: string;
    note?: string;
  }) => {
    await onCompleteDebtSale({
      customer,
      paidUsd: downPaymentUsd > 0 ? paidUsd : 0,
      paidLbp: downPaymentUsd > 0 ? paidLbp : 0,
      changeCurrency,
    });
    setDebtModalOpen(false);
    setPaidUsdStr('');
    setPaidLbpStr('');
  };

  useEffect(() => {
    if (completeTriggerCount !== lastTriggerRef.current) {
      lastTriggerRef.current = completeTriggerCount;
      handleCheckout();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [completeTriggerCount]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (cart.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next =
          selectedCartIndex === null ? 0 : Math.min(cart.length - 1, selectedCartIndex + 1);
        onSelectCartIndex(next);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const next =
          selectedCartIndex === null ? cart.length - 1 : Math.max(0, selectedCartIndex - 1);
        onSelectCartIndex(next);
      } else if (e.key === '+' || e.key === '=') {
        if (selectedCartIndex !== null && cart[selectedCartIndex]) {
          e.preventDefault();
          const item = cart[selectedCartIndex];
          const step = item.isWeightItem || item.unitType === 'weight' ? 0.1 : 1;
          onUpdateCartQty(item.productId, roundQty3(item.quantity + step));
        }
      } else if (e.key === '-') {
        if (selectedCartIndex !== null && cart[selectedCartIndex]) {
          e.preventDefault();
          const item = cart[selectedCartIndex];
          const step = item.isWeightItem || item.unitType === 'weight' ? 0.1 : 1;
          onUpdateCartQty(item.productId, roundQty3(item.quantity - step));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cart, selectedCartIndex, onSelectCartIndex, onUpdateCartQty]);

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;

    if (parseWeightBarcode(q)) {
      onBarcodeSubmit(q);
      setSearchQuery('');
      return;
    }

    const byBarcode = products.find((p) => p.barcode && p.barcode === q);
    if (byBarcode) {
      onAddProduct(byBarcode);
      setSearchQuery('');
      return;
    }

    if (/^\d{4,}$/.test(q)) {
      onBarcodeSubmit(q);
      setSearchQuery('');
      return;
    }

    if (filteredProducts.length === 1) {
      onAddProduct(filteredProducts[0]);
      setSearchQuery('');
    }
  };

  const BackIcon = lang === 'ar' ? ArrowRight : ArrowLeft;

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:overflow-hidden bg-[#F6F7F9] dark:bg-[#0B1117]">
      {/* Standalone POS Header — clean, distraction-free */}
      <header className="sticky top-0 z-20 h-13 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBackToHome}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <BackIcon className="h-3.5 w-3.5" />
            <span>{lang === 'ar' ? 'الرئيسية' : 'Home'}</span>
          </button>

          <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 shrink-0" />

          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-700 text-white shrink-0">
              <ShoppingCart className="h-3.5 w-3.5" />
            </span>
            <span className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {settings.storeName || t.navPos}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 font-mono text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap"
            dir="ltr"
          >
            1$ = {formatRate(settings.exchangeRate)} LBP
          </span>

          <button
            type="button"
            onClick={onToggleSound}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Toggle sound"
          >
            {settings.soundEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4 text-slate-400" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Toggle theme"
          >
            {settings.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
      {/* Start pane (Right in RTL, Left in LTR): Products Search, Categories & Grid */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#F6F7F9] dark:bg-[#0B1117] border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800">
        <div className="p-4 pb-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                ref={searchInputRef}
                data-barcode-input="true"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t.posSearchPlaceholder}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2.5 ps-10 pe-9 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-600 dark:focus:border-teal-400 focus:bg-white dark:focus:bg-slate-900 outline-none transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenVisionScan}
              className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2.5 text-sm font-medium text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title={lang === 'ar' ? 'قراءة منتج فوراً بالكاميرا أو الصورة' : 'Scan product immediately with camera or photo'}
            >
              <ScanLine className="h-4 w-4" />
              <span className="hidden sm:inline">{lang === 'ar' ? 'مسح منتج' : 'Scan Product'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenNewProduct()}
              className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3.5 py-2.5 text-sm font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t.newProduct}</span>
              <span className="hidden sm:inline font-mono text-[11px] opacity-70">(F2)</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-teal-700 text-white dark:bg-teal-600'
                      : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                  }`}
                >
                  {cat === allKey ? t.all : localizeCategory(cat, lang)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Product Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {searchQuery.trim() ? `${t.noSearchMatch} "${searchQuery}"` : t.emptyStockTitle}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {t.emptyStockHint}
              </p>
              <button
                type="button"
                onClick={() => {
                  const trimmed = searchQuery.trim();
                  if (/^\d{4,}$/.test(trimmed)) {
                    onOpenNewProduct({ barcode: trimmed });
                  } else {
                    onOpenNewProduct({ name: trimmed });
                  }
                }}
                className="mt-4 flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>{searchQuery.trim() ? t.addAsNewProduct : t.addFirstProduct}</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              {filteredProducts.map((product) => {
                const dual = getDualPrices(
                  product.salePrice,
                  product.saleCurrency,
                  settings.exchangeRate,
                  settings.lbpRounding
                );
                const outOfStock = product.stock <= 0;
                const lowStock = !outOfStock && product.stock < settings.lowStockThreshold;
                const inCartQty = cart.find((c) => c.productId === product.id)?.quantity || 0;
                const isWeight = product.unitType === 'weight';

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => onAddProduct(product)}
                    className={`group relative flex flex-col justify-between text-start rounded-xl border p-3.5 transition-all cursor-pointer active:scale-[0.98] ${
                      inCartQty > 0
                        ? 'border-teal-600/60 dark:border-teal-500/60 bg-teal-50/40 dark:bg-teal-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] hover:border-teal-600/50 dark:hover:border-teal-500/50'
                    } ${outOfStock ? 'opacity-65' : ''}`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug line-clamp-2">
                          {product.name}
                        </h3>
                        {inCartQty > 0 && (
                          <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-300 tabular-nums shrink-0 whitespace-nowrap">
                            {isWeight ? formatWeight(inCartQty, lang) : `×${inCartQty}`}
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {isWeight
                          ? `PLU ${normalizePluCode(product.pluCode || '00101')} · ${t.unitWeight}`
                          : [product.flavor, product.size].filter(Boolean).join(' · ') ||
                            localizeCategory(product.category, lang)}
                      </p>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums"
                          dir="ltr"
                        >
                          {formatUsd(dual.usd)}
                          {isWeight && (
                            <span className="text-[10px] font-normal text-slate-500 ms-0.5">
                              {t.perKgShort}
                            </span>
                          )}
                        </span>
                        <span
                          className={`text-[11px] font-medium tabular-nums whitespace-nowrap ${
                            outOfStock
                              ? 'text-red-600 dark:text-red-400'
                              : lowStock
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {outOfStock
                            ? t.outOfStock
                            : `${t.available} ${isWeight ? formatWeight(product.stock, lang) : product.stock}`}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatLbp(dual.lbp, settings.lbpRounding, lang)}
                        {isWeight ? t.perKgShort : ''}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Quiet Shortcut Legend Bar */}
        <div className="hidden md:flex items-center gap-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            <strong className="font-mono text-slate-700 dark:text-slate-300">F1</strong>{' '}
            {t.shortcutSearch}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-mono text-slate-700 dark:text-slate-300">F2</strong>{' '}
            {t.shortcutNew}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-mono text-slate-700 dark:text-slate-300">F9</strong>{' '}
            {t.shortcutPay}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-mono text-slate-700 dark:text-slate-300">↑ ↓</strong>{' '}
            {t.shortcutNav}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="font-mono text-slate-700 dark:text-slate-300">Delete</strong>{' '}
            {t.shortcutDelete}
          </span>
          <span aria-hidden="true">·</span>
          <span>{t.scannerReady}</span>
        </div>
      </section>

      {/* End pane (Left in RTL, Right in LTR): Active Invoice & Mixed Currency Payment */}
      <aside className="w-full lg:w-[400px] xl:w-[430px] flex flex-col bg-white dark:bg-[#121A24] shrink-0">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.currentInvoice}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              · {totals.itemCount} {t.pieces}
            </span>
          </div>

          {cart.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              {t.clearCart}
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 min-h-[160px]">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full px-6 py-10 text-center">
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                {t.emptyCartTitle}
              </p>
              <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                {t.emptyCartHint}
              </p>
            </div>
          ) : (
            cart.map((item, idx) => {
              const dual = getDualPrices(
                item.unitPrice,
                item.unitCurrency,
                settings.exchangeRate,
                settings.lbpRounding
              );
              const lineUsd = dual.usd * item.quantity;
              const lineLbp = Math.round(dual.lbp * item.quantity);
              const isSelected = selectedCartIndex === idx;
              const isWeight = item.isWeightItem || item.unitType === 'weight';
              const qtyStep = isWeight ? 0.1 : 1;

              return (
                <div
                  key={item.productId}
                  onClick={() => onSelectCartIndex(idx)}
                  className={`flex items-start justify-between gap-2 px-4 py-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-teal-50/80 dark:bg-teal-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.name}
                      </span>
                      <span
                        className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums shrink-0"
                        dir="ltr"
                      >
                        {formatUsd(lineUsd)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="truncate tabular-nums">
                        {isWeight
                          ? `${formatLbp(dual.lbp, 1, lang)}${t.perKgShort} × ${formatWeight(item.quantity, lang)}`
                          : [item.flavor, item.size].filter(Boolean).join(' · ') ||
                            (lang === 'ar' ? 'وحدة' : 'Unit')}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums shrink-0">
                        {formatLbp(lineLbp, 1, lang)}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between">
                      <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateCartQty(item.productId, roundQty3(item.quantity - qtyStep));
                          }}
                          className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="number"
                          min={isWeight ? '0.001' : '1'}
                          step={isWeight ? '0.01' : '1'}
                          value={isWeight ? Number(item.quantity.toFixed(3)) : item.quantity}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const raw = Number(e.target.value);
                            if (isWeight) {
                              if (Number.isFinite(raw) && raw > 0) {
                                onUpdateCartQty(item.productId, roundQty3(raw));
                              }
                            } else {
                              const val = Math.max(1, parseInt(e.target.value, 10) || 1);
                              onUpdateCartQty(item.productId, val);
                            }
                          }}
                          className={`${isWeight ? 'w-16' : 'w-10'} text-center bg-transparent font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 outline-none tabular-nums`}
                          aria-label={t.qtyLabel}
                          dir="ltr"
                        />
                        {isWeight && (
                          <span className="text-[10px] font-semibold text-slate-500 pe-1">
                            {t.kgUnit}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onUpdateCartQty(item.productId, roundQty3(item.quantity + qtyStep));
                          }}
                          className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveCartItem(item.productId);
                        }}
                        className="rounded p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                        title={t.shortcutDelete}
                        aria-label={t.delete}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E151D] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{t.totalDue}</div>
              <div
                className="font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums leading-tight"
                dir="ltr"
              >
                {formatUsd(totals.totalUsd)}
              </div>
            </div>
            <div className="text-end">
              <div className="text-xs text-slate-500 dark:text-slate-400">{t.inLbp}</div>
              <div className="font-mono text-lg font-bold text-teal-800 dark:text-teal-400 tabular-nums leading-tight">
                {formatLbp(totals.totalLbp, settings.lbpRounding, lang)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {t.paidUsd}
                </label>
                {totals.totalUsd > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaidUsdStr(totals.totalUsd.toFixed(2));
                      setPaidLbpStr('');
                    }}
                    className="text-[10px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    {t.exactAmount}
                  </button>
                )}
              </div>
              <input
                type="number"
                min="0"
                step="0.5"
                value={paidUsdStr}
                onChange={(e) => setPaidUsdStr(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400 tabular-nums"
                dir="ltr"
              />
              <div className="mt-1 flex gap-1">
                {[5, 10, 20, 50].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPaidUsdStr(String(val))}
                    className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300 hover:border-teal-600/60 cursor-pointer tabular-nums"
                    dir="ltr"
                  >
                    ${val}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {t.paidLbp}
                </label>
                {totals.totalLbp > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPaidLbpStr(String(totals.totalLbp));
                      setPaidUsdStr('');
                    }}
                    className="text-[10px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    {t.exactAmount}
                  </button>
                )}
              </div>
              <input
                type="number"
                min="0"
                step="1000"
                value={paidLbpStr}
                onChange={(e) => setPaidLbpStr(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400 tabular-nums"
                dir="ltr"
              />
              <div className="mt-1 flex gap-1">
                {[100000, 500000, 1000000].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPaidLbpStr(String(val))}
                    className="flex-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-0.5 font-mono text-[10px] text-slate-600 dark:text-slate-300 hover:border-teal-600/60 cursor-pointer tabular-nums"
                    dir="ltr"
                  >
                    {val >= 1000000 ? '1M' : `${val / 1000}K`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setChangeCurrency('USD')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  changeCurrency === 'USD'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.changeUsdBtn}
              </button>
              <button
                type="button"
                onClick={() => setChangeCurrency('LBP')}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  changeCurrency === 'LBP'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.changeLbpBtn}
              </button>
            </div>

            {hasEnteredPayment ? (
              isShortPayment ? (
                <div className="text-end font-medium text-red-600 dark:text-red-400 tabular-nums">
                  {t.remainingDue} {formatUsd(Math.abs(diffUsd))} ·{' '}
                  {formatLbp(
                    Math.abs(toLbp(diffUsd, 'USD', settings.exchangeRate)),
                    settings.lbpRounding,
                    lang
                  )}
                </div>
              ) : (
                <div className="text-end">
                  <span className="text-slate-500 dark:text-slate-400 me-1">{t.changeLabel}</span>
                  <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {changeCurrency === 'USD'
                      ? `${formatUsd(changeUsd)} (${formatLbp(changeLbp, settings.lbpRounding, lang)})`
                      : `${formatLbp(changeLbp, settings.lbpRounding, lang)} (${formatUsd(changeUsd)})`}
                  </span>
                </div>
              )
            ) : (
              <span className="text-slate-400 dark:text-slate-500 text-[11px]">
                {t.defaultFullCash}
              </span>
            )}
          </div>

          {hasEnteredPayment && isShortPayment && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
              {t.debtDownPaymentHint}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={cart.length === 0 || isShortPayment}
              onClick={handleCheckout}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-teal-700 py-3 px-2 text-sm font-bold text-white hover:bg-teal-800 disabled:bg-teal-700/10 dark:disabled:bg-teal-500/10 disabled:text-teal-800/60 dark:disabled:text-teal-300/60 disabled:border disabled:border-teal-700/25 dark:disabled:border-teal-400/25 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Printer className="h-4 w-4 shrink-0" />
              <span className="truncate">{t.payCashBtn}</span>
            </button>

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setDebtModalOpen(true)}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 py-3 px-2 text-sm font-bold text-white hover:bg-amber-700 disabled:bg-amber-600/10 dark:disabled:bg-amber-500/10 disabled:text-amber-800/65 dark:disabled:text-amber-300/65 disabled:border disabled:border-amber-600/30 dark:disabled:border-amber-400/25 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <BookOpenCheck className="h-4 w-4 shrink-0" />
              <span className="truncate">{t.payDebtBtn}</span>
            </button>
          </div>
        </div>
      </aside>

      <DebtCustomerModal
        isOpen={debtModalOpen}
        customers={customers}
        invoiceTotalUsd={totals.totalUsd}
        invoiceTotalLbp={totals.totalLbp}
        downPaymentUsd={downPaymentUsd}
        settings={settings}
        onClose={() => setDebtModalOpen(false)}
        onConfirmDebt={handleConfirmDebtSale}
      />
      </div>
    </div>
  );
};
