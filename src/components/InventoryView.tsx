import React, { useMemo, useState } from 'react';
import {
  Barcode,
  Clock,
  FileSpreadsheet,
  History,
  Pencil,
  Plus,
  Scale,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  type AppSettings,
  type Product,
} from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import { formatDateTime, formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import { formatWeight, normalizePluCode } from '../utils/barcode';

interface InventoryViewProps {
  products: Product[];
  settings: AppSettings;
  onAddNew: (openVision?: boolean) => void;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  onAdjustStock: (product: Product, delta: number) => void;
  onPrintBarcode: (product: Product) => void;
  onWeighProduct?: (product: Product) => void;
  onExportExcel: () => void;
}

type StockFilter = 'all' | 'weight' | 'low' | 'out' | 'pending_barcode';

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  settings,
  onAddNew,
  onEdit,
  onDelete,
  onAdjustStock,
  onPrintBarcode,
  onWeighProduct,
  onExportExcel,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const allKey = '__ALL__';

  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>(allKey);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let pendingBarcodeCount = 0;
    let weightCount = 0;
    let totalRetailValueUsd = 0;

    for (const p of products) {
      totalUnits += p.stock;
      if (p.stock <= 0) outOfStockCount += 1;
      else if (p.stock < settings.lowStockThreshold) lowStockCount += 1;

      if (p.unitType === 'weight') {
        weightCount += 1;
      } else if (p.barcodeStatus === 'pending_barcode' || !p.barcode.trim()) {
        pendingBarcodeCount += 1;
      }

      const saleDual = getDualPrices(
        p.salePrice,
        p.saleCurrency,
        settings.exchangeRate,
        settings.lbpRounding
      );
      totalRetailValueUsd += saleDual.usd * p.stock;
    }

    return {
      skuCount: products.length,
      totalUnits: Math.round(totalUnits * 1000) / 1000,
      lowStockCount,
      outOfStockCount,
      pendingBarcodeCount,
      weightCount,
      totalRetailValueUsd,
      totalRetailValueLbp: totalRetailValueUsd * settings.exchangeRate,
    };
  }, [products, settings.exchangeRate, settings.lbpRounding, settings.lowStockThreshold]);

  const categories = useMemo(() => {
    const s = new Set<string>(PRODUCT_CATEGORIES);
    products.forEach((p) => {
      if (p.category) s.add(p.category);
    });
    return [allKey, ...Array.from(s)];
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'weight' && p.unitType !== 'weight') return false;
      if (stockFilter === 'low' && (p.stock <= 0 || p.stock >= settings.lowStockThreshold)) return false;
      if (stockFilter === 'out' && p.stock > 0) return false;
      if (
        stockFilter === 'pending_barcode' &&
        (p.unitType === 'weight' ||
          (p.barcodeStatus !== 'pending_barcode' && Boolean(p.barcode.trim())))
      ) {
        return false;
      }
      if (categoryFilter !== allKey && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.flavor.toLowerCase().includes(q) ||
        p.size.toLowerCase().includes(q) ||
        (p.details || '').toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.pluCode || '').toLowerCase().includes(q)
      );
    });
  }, [products, search, stockFilter, categoryFilter, settings.lowStockThreshold]);

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.inventoryTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.inventorySubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>{t.exportExcel}</span>
          </button>

          <button
            type="button"
            onClick={() => onAddNew(true)}
            className="flex items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-600/10 px-3.5 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ScanLine className="h-4 w-4" />
            <span>{t.scanWithImage}</span>
          </button>

          <button
            type="button"
            onClick={() => onAddNew(false)}
            className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.newProduct} (F2)</span>
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.skuCount}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.skuCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {t.totalUnits} {stats.totalUnits}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.inventoryValue}</div>
          <div
            className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums"
            dir="ltr"
          >
            {formatUsd(stats.totalRetailValueUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.totalRetailValueLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {t.lowStockLabel} {settings.lowStockThreshold})
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {stats.lowStockCount}
          </div>
          <button
            type="button"
            onClick={() => setStockFilter(stockFilter === 'low' ? 'all' : 'low')}
            className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {stockFilter === 'low' ? t.showAll : t.filterNow}
          </button>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.outOfStockCard}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-red-600 dark:text-red-400 tabular-nums">
            {stats.outOfStockCount}
          </div>
          <button
            type="button"
            onClick={() => setStockFilter(stockFilter === 'out' ? 'all' : 'out')}
            className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
          >
            {stockFilter === 'out' ? t.showAll : t.showOut}
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'بحث بالاسم، النكهة، أو الباركود...'
                  : 'Search by name, flavor, or barcode...'
              }
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] py-2 ps-9 pe-8 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3 py-2 text-sm text-slate-700 dark:text-slate-200 outline-none focus:border-teal-600"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat === allKey ? t.all : localizeCategory(cat, lang)}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 self-start">
          {(
            [
              { id: 'all', label: t.all },
              {
                id: 'weight',
                label:
                  stats.weightCount > 0
                    ? `${t.weightFilterTab} (${stats.weightCount})`
                    : t.weightFilterTab,
              },
              {
                id: 'low',
                label:
                  lang === 'ar'
                    ? `أقل من ${settings.lowStockThreshold}`
                    : `Under ${settings.lowStockThreshold}`,
              },
              { id: 'out', label: t.outTag },
              {
                id: 'pending_barcode',
                label:
                  stats.pendingBarcodeCount > 0
                    ? `${t.pendingBarcodeFilter} (${stats.pendingBarcodeCount})`
                    : t.pendingBarcodeFilter,
              },
            ] as Array<{ id: StockFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStockFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                stockFilter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Data Grid */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24]">
        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 text-start">{t.colProduct}</th>
                <th className="py-3 px-4 text-start">{t.colBarcode}</th>
                <th className="py-3 px-4 text-start">{t.colCategory}</th>
                <th className="py-3 px-4 text-center">{t.colQty}</th>
                <th className="py-3 px-4 text-start">{t.colCost}</th>
                <th className="py-3 px-4 text-start">{t.colSale}</th>
                <th className="py-3 px-4 text-start">{t.colProfit}</th>
                <th className="py-3 px-4 text-end">{t.colActions}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-12 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    {t.noFilterMatch}
                  </td>
                </tr>
              ) : (
                filtered.map((product) => {
                  const saleDual = getDualPrices(
                    product.salePrice,
                    product.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const costDual = getDualPrices(
                    product.costPrice,
                    product.costCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const profitUsd = product.costPrice > 0 ? saleDual.usd - costDual.usd : null;
                  const out = product.stock <= 0;
                  const low = !out && product.stock < settings.lowStockThreshold;
                  const isWeight = product.unitType === 'weight';
                  const isPendingBarcode =
                    !isWeight &&
                    (product.barcodeStatus === 'pending_barcode' || !product.barcode.trim());
                  const historyCount = product.priceHistory?.length || 0;

                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {product.name}
                        </div>
                        {(product.flavor || product.size || product.details) && (
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[260px]">
                            {[product.flavor, product.size, product.details]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-xs">
                        {isWeight ? (
                          <span
                            className="inline-flex items-center gap-1 font-mono font-semibold text-teal-800 dark:text-teal-300 whitespace-nowrap tabular-nums"
                            dir="ltr"
                          >
                            <Scale className="h-3.5 w-3.5 shrink-0" />
                            <span>PLU {normalizePluCode(product.pluCode || '00101')}</span>
                          </span>
                        ) : isPendingBarcode ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>{t.pendingBarcodeBadge}</span>
                          </span>
                        ) : (
                          <span
                            className="font-mono text-slate-600 dark:text-slate-400 tabular-nums"
                            dir="ltr"
                          >
                            {product.barcode}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {localizeCategory(product.category, lang)}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onAdjustStock(product, -1)}
                            disabled={product.stock <= 0}
                            className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer"
                            aria-label="Decrease stock"
                          >
                            -
                          </button>
                          <span
                            className={`min-w-[4.5rem] text-center font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
                              out
                                ? 'text-red-600 dark:text-red-400'
                                : low
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {isWeight ? formatWeight(product.stock, lang) : product.stock}
                            {out ? ` (${t.outTag})` : low ? ` (${t.lowTag})` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => onAdjustStock(product, 1)}
                            className="h-6 w-6 rounded border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            aria-label="Increase stock"
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {product.costPrice > 0 ? (
                          <div>
                            <div
                              className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums"
                              dir="ltr"
                            >
                              {formatUsd(costDual.usd)}
                              {isWeight ? t.perKgShort : ''}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {formatLbp(costDual.lbp, settings.lbpRounding, lang)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div
                          className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums"
                          dir="ltr"
                        >
                          {formatUsd(saleDual.usd)}
                          {isWeight && (
                            <span className="text-[10px] font-normal text-slate-500 ms-0.5">
                              {t.perKgShort}
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                          {formatLbp(saleDual.lbp, settings.lbpRounding, lang)}
                          {isWeight ? t.perKgShort : ''}
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {profitUsd !== null ? (
                          <span
                            className={
                              profitUsd >= 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                : 'text-red-600 dark:text-red-400 font-semibold'
                            }
                            dir="ltr"
                          >
                            {formatUsd(profitUsd)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {historyCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setHistoryProduct(product)}
                              className="rounded-lg p-1.5 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer relative"
                              title={t.priceHistoryBtn}
                              aria-label={t.priceHistoryBtn}
                            >
                              <History className="h-4 w-4" />
                            </button>
                          )}
                          {isWeight && onWeighProduct && (
                            <button
                              type="button"
                              onClick={() => onWeighProduct(product)}
                              className="rounded-lg p-1.5 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                              title={t.weighAndPrint}
                              aria-label={t.weighAndPrint}
                            >
                              <Scale className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPrintBarcode(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                            title={t.printLabels}
                            aria-label={t.printLabels}
                          >
                            <Barcode className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEdit(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                            title={t.edit}
                            aria-label={t.edit}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                            title={t.delete}
                            aria-label={t.delete}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Price Change History Modal */}
      {historyProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {t.priceHistoryTitle}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {historyProduct.name}
                  {historyProduct.flavor ? ` · ${historyProduct.flavor}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-5 divide-y divide-slate-100 dark:divide-slate-800">
              {!historyProduct.priceHistory || historyProduct.priceHistory.length === 0 ? (
                <p className="text-sm text-center text-slate-500 py-8">{t.noPriceHistory}</p>
              ) : (
                historyProduct.priceHistory.map((entry, idx) => (
                  <div key={`${entry.at}_${idx}`} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="tabular-nums">{formatDateTime(entry.at, lang)}</span>
                      <span className="font-medium text-teal-700 dark:text-teal-400">
                        {entry.source === 'mobile'
                          ? lang === 'ar'
                            ? 'من الموبايل'
                            : 'From Mobile'
                          : lang === 'ar'
                          ? 'من الكمبيوتر'
                          : 'From Desktop'}
                        {entry.addedStock ? ` · +${entry.addedStock}` : ''}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-900/60 rounded-lg p-2.5">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {t.colCost}
                        </span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {entry.oldCostPrice} {entry.oldCostCurrency} →{' '}
                          <strong className="text-slate-900 dark:text-slate-100">
                            {entry.newCostPrice} {entry.newCostCurrency}
                          </strong>
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {t.colSale}
                        </span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {entry.oldSalePrice} {entry.oldSaleCurrency} →{' '}
                          <strong className="text-teal-700 dark:text-teal-400">
                            {entry.newSalePrice} {entry.newSaleCurrency}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="flex justify-end border-t border-slate-200 dark:border-slate-800 px-5 py-3">
              <button
                type="button"
                onClick={() => setHistoryProduct(null)}
                className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 cursor-pointer"
              >
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
