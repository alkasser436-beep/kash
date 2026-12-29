import React, { useEffect, useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Barcode,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AppSettings,
  BarcodeFormat,
  LabelAlign,
  LabelSettings,
  Product,
} from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import { generateUniqueBarcode } from '../utils/barcode';
import { BarcodeSvg } from './BarcodeSvg';

interface PrintQueueItem {
  productId: string;
  name: string;
  flavor: string;
  size: string;
  barcode: string;
  priceUsd: number;
  priceLbp: number;
  copies: number;
}

interface BarcodeLabelsViewProps {
  products: Product[];
  settings: AppSettings;
  preselectedProductId?: string | null;
  onUpdateLabelSettings: (next: LabelSettings) => void;
  onSaveProductBarcode: (product: Product, newBarcode: string) => Promise<void>;
}

const SIZE_PRESETS: Array<{ label: string; w: number; h: number }> = [
  { label: '4 × 3 سم', w: 4, h: 3 },
  { label: '5 × 2.5 سم', w: 5, h: 2.5 },
  { label: '5 × 3 سم', w: 5, h: 3 },
  { label: '5.8 × 4 سم', w: 5.8, h: 4 },
  { label: '3.8 × 2.5 سم', w: 3.8, h: 2.5 },
];

export const BarcodeLabelsView: React.FC<BarcodeLabelsViewProps> = ({
  products,
  settings,
  preselectedProductId,
  onUpdateLabelSettings,
  onSaveProductBarcode,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const isRtl = lang === 'ar';
  const ls = settings.labelSettings;
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(
    preselectedProductId || products[0]?.id || ''
  );
  const [copies, setCopies] = useState<number>(6);
  const [queue, setQueue] = useState<PrintQueueItem[]>([]);
  const [generating, setGenerating] = useState(false);

  // When routed here via Inventory row "Print Barcode Label" button
  useEffect(() => {
    if (preselectedProductId) {
      setSelectedId(preselectedProductId);
    }
  }, [preselectedProductId]);

  // Fallback if selected product was deleted
  useEffect(() => {
    if (!selectedId && products.length > 0) {
      setSelectedId(products[0].id);
    }
  }, [products, selectedId]);

  useEffect(() => {
    return () => {
      document.getElementById('dynamic-label-page-style')?.remove();
    };
  }, []);

  const existingBarcodes = useMemo(
    () => new Set(products.map((p) => p.barcode).filter(Boolean)),
    [products]
  );

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedId) || products[0] || null,
    [products, selectedId]
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.flavor.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q)
    );
  }, [products, search]);

  const selectedDual = useMemo(() => {
    if (!selectedProduct) return { usd: 0, lbp: 0 };
    return getDualPrices(
      selectedProduct.salePrice,
      selectedProduct.saleCurrency,
      settings.exchangeRate,
      settings.lbpRounding
    );
  }, [selectedProduct, settings.exchangeRate, settings.lbpRounding]);

  const updateLs = (patch: Partial<LabelSettings>) => {
    onUpdateLabelSettings({ ...ls, ...patch });
  };

  const handleGenerateBarcodeForSelected = async () => {
    if (!selectedProduct) return;
    setGenerating(true);
    try {
      const code = generateUniqueBarcode(ls.barcodeFormat, existingBarcodes);
      await onSaveProductBarcode(selectedProduct, code);
    } finally {
      setGenerating(false);
    }
  };

  const buildActiveItem = (): PrintQueueItem | null => {
    if (!selectedProduct) return null;
    const code = selectedProduct.barcode?.trim();
    if (!code) return null;
    return {
      productId: selectedProduct.id,
      name: selectedProduct.name,
      flavor: selectedProduct.flavor,
      size: selectedProduct.size,
      barcode: code,
      priceUsd: selectedDual.usd,
      priceLbp: selectedDual.lbp,
      copies: Math.max(1, Math.min(500, copies || 1)),
    };
  };

  const handleAddToQueue = () => {
    const item = buildActiveItem();
    if (!item) return;
    setQueue((prev) => {
      const idx = prev.findIndex((q) => q.productId === item.productId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...item, copies: next[idx].copies + item.copies };
        return next;
      }
      return [...prev, item];
    });
  };

  // Items that will actually be printed (either queue, or active selected product)
  const effectiveItems = useMemo<PrintQueueItem[]>(() => {
    if (queue.length > 0) return queue;
    const active = buildActiveItem();
    return active ? [active] : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, selectedProduct, selectedDual.usd, selectedDual.lbp, copies]);

  const expandedLabels = useMemo(() => {
    const out: Array<PrintQueueItem & { copyIndex: number }> = [];
    for (const item of effectiveItems) {
      for (let i = 0; i < item.copies; i++) {
        out.push({ ...item, copyIndex: i });
      }
    }
    return out;
  }, [effectiveItems]);

  const handlePrint = async () => {
    if (expandedLabels.length === 0) return;

    // Dynamically set exact @page dimensions for thermal label printers vs A4 sheet
    const styleId = 'dynamic-label-page-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }

    const w = Math.max(2, Math.min(20, ls.widthCm));
    const h = Math.max(1.5, Math.min(20, ls.heightCm));

    if (ls.printMode === 'thermal') {
      styleEl.textContent = `@media print { @page { size: ${w}cm ${h}cm; margin: 0; } }`;
    } else {
      styleEl.textContent = `@media print { @page { size: A4 portrait; margin: 5mm; } }`;
    }

    window.setTimeout(() => {
      window.print();
    }, 100);
  };

  const alignClass =
    ls.align === 'right'
      ? 'items-start text-right'
      : ls.align === 'left'
      ? 'items-end text-left'
      : 'items-center text-center';

  const barcodeWidthFactor = ls.widthCm <= 3.8 ? 1.15 : ls.widthCm <= 4.5 ? 1.35 : 1.6;

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.labelsTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.labelsSubtitle}
          </p>
        </div>

        <button
          type="button"
          disabled={expandedLabels.length === 0}
          onClick={() => void handlePrint()}
          className="flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Printer className="h-4 w-4" />
          <span>
            {t.printLabels} ({expandedLabels.length})
          </span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden flex flex-col max-h-[calc(100vh-12rem)]">
          <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.selectProductStep}
            </h2>
            <div className="relative">
              <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  lang === 'ar' ? 'بحث بالاسم أو الباركود...' : 'Search name or barcode...'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-3 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {filteredProducts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد منتجات مطابقة.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const isSelected = selectedProduct?.id === p.id;
                const noCode = !p.barcode?.trim();
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full text-start px-3.5 py-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/80 dark:bg-teal-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </span>
                      <span
                        className={`font-mono text-[10px] shrink-0 tabular-nums ${
                          noCode ? 'text-amber-700 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                        dir="ltr"
                      >
                        {noCode ? t.noBarcode : p.barcode}
                      </span>
                    </div>
                    {(p.flavor || p.size) && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {[p.flavor, p.size].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Print Queue Summary */}
          {queue.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {t.printQueue} ({expandedLabels.length})
                </span>
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                >
                  {t.clearQueue}
                </button>
              </div>
              <div className="max-h-32 overflow-y-auto space-y-1.5">
                {queue.map((q) => (
                  <div
                    key={q.productId}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-slate-700 dark:text-slate-300">{q.name}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono font-semibold text-teal-700 dark:text-teal-400 tabular-nums">
                        ×{q.copies}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((x) => x.productId !== q.productId))}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                        aria-label="إزالة"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* LEFT PANEL (8 cols): Settings & Live Preview */}
        <section className="lg:col-span-8 space-y-5">
          {/* Active Product Actions (Generate Barcode + Copies) */}
          {selectedProduct && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {selectedProduct.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {[selectedProduct.flavor, selectedProduct.size].filter(Boolean).join(' · ') ||
                    localizeCategory(selectedProduct.category, lang)}
                  {' · '}
                  <span className="font-mono tabular-nums" dir="ltr">
                    {selectedProduct.barcode || t.noBarcode}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={generating}
                  onClick={() => void handleGenerateBarcodeForSelected()}
                  className="flex items-center gap-1.5 rounded-lg border border-teal-600/40 bg-teal-600/10 px-3 py-2 text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
                  <span>{selectedProduct.barcode ? t.genNewBarcode : t.genAutoBarcode}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  <label className="text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {t.copiesLabel}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="500"
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 py-1.5 text-center font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                    dir="ltr"
                  />
                </div>

                <button
                  type="button"
                  disabled={!selectedProduct.barcode?.trim()}
                  onClick={handleAddToQueue}
                  className="flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{t.addToQueue}</span>
                </button>
              </div>
            </div>
          )}

          {/* Label Settings Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {t.labelSettingsStep}
              </h2>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => updateLs({ printMode: 'thermal' })}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    ls.printMode === 'thermal'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.thermalMode}
                </button>
                <button
                  type="button"
                  onClick={() => updateLs({ printMode: 'a4-grid' })}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    ls.printMode === 'a4-grid'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {t.a4GridMode}
                </button>
              </div>
            </div>

            {/* Dimensions & Quick Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.widthCm}
                </label>
                <input
                  type="number"
                  min="2"
                  max="15"
                  step="0.1"
                  value={ls.widthCm}
                  onChange={(e) => updateLs({ widthCm: Math.max(2, Number(e.target.value) || 4) })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.heightCm}
                </label>
                <input
                  type="number"
                  min="1.5"
                  max="15"
                  step="0.1"
                  value={ls.heightCm}
                  onChange={(e) => updateLs({ heightCm: Math.max(1.5, Number(e.target.value) || 3) })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.marginsMm}
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.5"
                  value={ls.marginMm}
                  onChange={(e) => updateLs({ marginMm: Math.max(0, Math.min(10, Number(e.target.value) || 0)) })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t.barcodeType}
                </label>
                <select
                  value={ls.barcodeFormat}
                  onChange={(e) => updateLs({ barcodeFormat: e.target.value as BarcodeFormat })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                >
                  <option value="EAN13">EAN-13</option>
                  <option value="CODE128">Code128</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">{t.presets}</span>
              {SIZE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updateLs({ widthCm: preset.w, heightCm: preset.h })}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer tabular-nums ${
                    ls.widthCm === preset.w && ls.heightCm === preset.h
                      ? 'border-teal-600 bg-teal-600/10 text-teal-800 dark:text-teal-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-teal-600/50'
                  }`}
                >
                  {preset.w} × {preset.h} cm
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.alignLabel}
                </label>
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                  {(
                    [
                      { id: 'right', label: t.alignRight, icon: AlignRight },
                      { id: 'center', label: t.alignCenter, icon: AlignCenter },
                      { id: 'left', label: t.alignLeft, icon: AlignLeft },
                    ] as Array<{ id: LabelAlign; label: string; icon: React.ComponentType<{ className?: string }> }>
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => updateLs({ align: id })}
                      className={`flex-1 flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        ls.align === id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t.barcodeHeight}
                  </label>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">{ls.barcodeHeightPx}px</span>
                </div>
                <input
                  type="range"
                  min="22"
                  max="70"
                  value={ls.barcodeHeightPx}
                  onChange={(e) => updateLs({ barcodeHeightPx: Number(e.target.value) })}
                  className="w-full accent-teal-700 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t.fontSize}
                  </label>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">{ls.fontSizePt}pt</span>
                </div>
                <input
                  type="range"
                  min="6"
                  max="14"
                  step="0.5"
                  value={ls.fontSizePt}
                  onChange={(e) => updateLs({ fontSizePt: Number(e.target.value) })}
                  className="w-full accent-teal-700 cursor-pointer"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showName}
                  onChange={(e) => updateLs({ showName: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showName}</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showFlavor}
                  onChange={(e) => updateLs({ showFlavor: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showFlavor}</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showPriceUsd}
                  onChange={(e) => updateLs({ showPriceUsd: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showPriceUsd}</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showPriceLbp}
                  onChange={(e) => updateLs({ showPriceLbp: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showPriceLbp}</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showBarcodeNumber}
                  onChange={(e) => updateLs({ showBarcodeNumber: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showBarcodeNum}</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ls.showStoreName}
                  onChange={(e) => updateLs({ showStoreName: e.target.checked })}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{t.showStoreName}</span>
              </label>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#0E151D] p-6 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Barcode className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <span>{t.livePreview}</span>
              </div>
              <span className="font-mono tabular-nums" dir="ltr">
                {ls.widthCm} cm × {ls.heightCm} cm · margin {ls.marginMm}mm
              </span>
            </div>

            {!selectedProduct ? (
              <div className="py-12 text-center text-sm text-slate-500">
                {lang === 'ar'
                  ? 'اختر منتجاً من القائمة لعرض معاينة الملصق.'
                  : 'Select a product from the list to preview its label.'}
              </div>
            ) : !selectedProduct.barcode?.trim() ? (
              <div className="py-10 text-center space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  {lang === 'ar'
                    ? 'هذا المنتج لا يحتوي على رقم باركود بعد.'
                    : 'This product does not have a barcode yet.'}
                </p>
                <button
                  type="button"
                  onClick={() => void handleGenerateBarcodeForSelected()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{t.genBarcodeNow}</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-center py-4 overflow-x-auto">
                {/* Scaled 1.35x on screen for crisp inspection; exact cm in print */}
                <div
                  className="bg-white text-black rounded-[3px] border border-dashed border-slate-400 shadow-sm flex flex-col justify-center overflow-hidden"
                  style={{
                    width: `${ls.widthCm}cm`,
                    height: `${ls.heightCm}cm`,
                    padding: `${ls.marginMm}mm`,
                    transform: 'scale(1.35)',
                    transformOrigin: 'center center',
                    margin: `${Math.max(18, ls.heightCm * 6)}px 0`,
                  }}
                >
                  <div className={`flex flex-col w-full h-full justify-center leading-tight gap-[1px] ${alignClass}`}>
                    {ls.showStoreName && settings.storeName && (
                      <div
                        className="font-semibold text-slate-700 truncate max-w-full"
                        style={{ fontSize: `${Math.max(5.5, ls.fontSizePt - 2)}pt` }}
                      >
                        {settings.storeName}
                      </div>
                    )}

                    {ls.showName && (
                      <div
                        className="font-bold text-black truncate max-w-full"
                        style={{ fontSize: `${ls.fontSizePt}pt` }}
                      >
                        {selectedProduct.name}
                      </div>
                    )}

                    {ls.showFlavor && (selectedProduct.flavor || selectedProduct.size) && (
                      <div
                        className="text-slate-700 truncate max-w-full"
                        style={{ fontSize: `${Math.max(5.5, ls.fontSizePt - 1.5)}pt` }}
                      >
                        {[selectedProduct.flavor, selectedProduct.size].filter(Boolean).join(' · ')}
                      </div>
                    )}

                    {(ls.showPriceUsd || ls.showPriceLbp) && (
                      <div
                        className="flex flex-wrap items-baseline gap-1.5 font-mono font-bold text-black tabular-nums"
                        style={{
                          fontSize: `${Math.max(6, ls.fontSizePt - 0.5)}pt`,
                          justifyContent:
                            ls.align === 'right'
                              ? 'flex-start'
                              : ls.align === 'left'
                              ? 'flex-end'
                              : 'center',
                        }}
                      >
                        {ls.showPriceUsd && <span dir="ltr">{formatUsd(selectedDual.usd)}</span>}
                        {ls.showPriceUsd && ls.showPriceLbp && <span className="font-normal text-slate-500">·</span>}
                        {ls.showPriceLbp && <span>{formatLbp(selectedDual.lbp, settings.lbpRounding, lang)}</span>}
                      </div>
                    )}

                    <div className="w-full flex mt-[1px]" style={{ justifyContent: ls.align === 'right' ? 'flex-start' : ls.align === 'left' ? 'flex-end' : 'center' }}>
                      <BarcodeSvg
                        value={selectedProduct.barcode}
                        format={ls.barcodeFormat}
                        height={ls.barcodeHeightPx}
                        width={barcodeWidthFactor}
                        displayValue={ls.showBarcodeNumber}
                        fontSize={Math.max(8, Math.round(ls.fontSizePt + 1))}
                        margin={1}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      <div
        id="label-print-area"
        className={`hidden print:block ${ls.printMode === 'a4-grid' ? 'mode-a4-grid' : 'mode-thermal'}`}
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        {expandedLabels.map((item) => (
          <div
            key={`${item.productId}_${item.copyIndex}`}
            className="barcode-label-item bg-white text-black flex flex-col justify-center overflow-hidden box-border"
            style={{
              width: `${ls.widthCm}cm`,
              height: `${ls.heightCm}cm`,
              padding: `${ls.marginMm}mm`,
            }}
          >
            <div className={`flex flex-col w-full h-full justify-center leading-tight gap-[1px] ${alignClass}`}>
              {ls.showStoreName && settings.storeName && (
                <div
                  className="font-semibold text-black truncate max-w-full"
                  style={{ fontSize: `${Math.max(5.5, ls.fontSizePt - 2)}pt` }}
                >
                  {settings.storeName}
                </div>
              )}

              {ls.showName && (
                <div
                  className="font-bold text-black truncate max-w-full"
                  style={{ fontSize: `${ls.fontSizePt}pt` }}
                >
                  {item.name}
                </div>
              )}

              {ls.showFlavor && (item.flavor || item.size) && (
                <div
                  className="text-black truncate max-w-full"
                  style={{ fontSize: `${Math.max(5.5, ls.fontSizePt - 1.5)}pt` }}
                >
                  {[item.flavor, item.size].filter(Boolean).join(' · ')}
                </div>
              )}

              {(ls.showPriceUsd || ls.showPriceLbp) && (
                <div
                  className="flex flex-wrap items-baseline gap-1 font-mono font-bold text-black tabular-nums"
                  style={{
                    fontSize: `${Math.max(6, ls.fontSizePt - 0.5)}pt`,
                    justifyContent:
                      ls.align === 'right'
                        ? 'flex-start'
                        : ls.align === 'left'
                        ? 'flex-end'
                        : 'center',
                  }}
                >
                  {ls.showPriceUsd && <span dir="ltr">{formatUsd(item.priceUsd)}</span>}
                  {ls.showPriceUsd && ls.showPriceLbp && <span>·</span>}
                  {ls.showPriceLbp && <span>{formatLbp(item.priceLbp, settings.lbpRounding, lang)}</span>}
                </div>
              )}

              <div
                className="w-full flex mt-[1px]"
                style={{
                  justifyContent:
                    ls.align === 'right'
                      ? 'flex-start'
                      : ls.align === 'left'
                      ? 'flex-end'
                      : 'center',
                }}
              >
                <BarcodeSvg
                  value={item.barcode}
                  format={ls.barcodeFormat}
                  height={ls.barcodeHeightPx}
                  width={barcodeWidthFactor}
                  displayValue={ls.showBarcodeNumber}
                  fontSize={Math.max(8, Math.round(ls.fontSizePt + 1))}
                  margin={1}
                />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
