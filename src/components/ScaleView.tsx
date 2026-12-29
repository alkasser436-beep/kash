import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Plus,
  Printer,
  Scale,
  Search,
  ShoppingCart,
  X,
} from 'lucide-react';
import type { AppSettings, Product } from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import {
  encodeWeightBarcode,
  formatGrams,
  formatWeight,
  normalizePluCode,
  roundQty3,
} from '../utils/barcode';
import { formatDateShort, formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import { BarcodeSvg } from './BarcodeSvg';

interface ScaleViewProps {
  products: Product[];
  settings: AppSettings;
  preselectedProductId?: string | null;
  onAddNewWeightProduct: () => void;
  onConvertToWeight: (product: Product) => Promise<Product>;
  onAddWeightedItemToCart: (product: Product, weightKg: number, labelBarcode: string) => void;
  onEditProduct: (product: Product) => void;
}

interface LabelSizePreset {
  id: string;
  label: string;
  widthCm: number;
  heightCm: number;
  barcodeHeight: number;
}

const SCALE_LABEL_PRESETS: LabelSizePreset[] = [
  { id: '5.8x4', label: '5.8×4 سم', widthCm: 5.8, heightCm: 4, barcodeHeight: 40 },
  { id: '6x4', label: '6×4 سم', widthCm: 6, heightCm: 4, barcodeHeight: 42 },
  { id: '5x4', label: '5×4 سم', widthCm: 5, heightCm: 4, barcodeHeight: 38 },
  { id: '4x3', label: '4×3 سم', widthCm: 4, heightCm: 3, barcodeHeight: 28 },
];

const WEIGHT_PRESETS_GRAMS = [250, 500, 600, 1000, 1500, 2000];

export const ScaleView: React.FC<ScaleViewProps> = ({
  products,
  settings,
  preselectedProductId,
  onAddNewWeightProduct,
  onConvertToWeight,
  onAddWeightedItemToCart,
  onEditProduct,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const isRtl = lang === 'ar';

  const weightProducts = useMemo(
    () => products.filter((p) => p.unitType === 'weight'),
    [products]
  );
  const pieceProducts = useMemo(
    () => products.filter((p) => p.unitType !== 'weight'),
    [products]
  );

  const [selectedId, setSelectedId] = useState<string | null>(
    preselectedProductId || weightProducts[0]?.id || null
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [inputUnit, setInputUnit] = useState<'g' | 'kg'>('g');
  const [weightInput, setWeightInput] = useState('600');
  const [labelPresetId, setLabelPresetId] = useState<string>('5.8x4');
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [convertSearch, setConvertSearch] = useState('');
  const [convertingId, setConvertingId] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedProductId && weightProducts.some((p) => p.id === preselectedProductId)) {
      setSelectedId(preselectedProductId);
    } else if (!selectedId && weightProducts.length > 0) {
      setSelectedId(weightProducts[0].id);
    } else if (selectedId && !weightProducts.some((p) => p.id === selectedId)) {
      setSelectedId(weightProducts[0]?.id || null);
    }
  }, [preselectedProductId, weightProducts, selectedId]);

  const filteredWeightProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return weightProducts;
    return weightProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.pluCode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [weightProducts, searchQuery]);

  const filteredConvertCandidates = useMemo(() => {
    const q = convertSearch.trim().toLowerCase();
    if (!q) return pieceProducts;
    return pieceProducts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [pieceProducts, convertSearch]);

  const selectedProduct = useMemo(
    () => weightProducts.find((p) => p.id === selectedId) || null,
    [weightProducts, selectedId]
  );

  const labelPreset = useMemo(
    () => SCALE_LABEL_PRESETS.find((p) => p.id === labelPresetId) || SCALE_LABEL_PRESETS[0],
    [labelPresetId]
  );

  const weightGrams = useMemo(() => {
    const parsed = Number(weightInput.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    const rawGrams = inputUnit === 'kg' ? parsed * 1000 : parsed;
    return Math.min(99999, Math.max(0, Math.round(rawGrams)));
  }, [weightInput, inputUnit]);

  const weightKg = useMemo(() => roundQty3(weightGrams / 1000), [weightGrams]);

  const priceBreakdown = useMemo(() => {
    if (!selectedProduct) return null;
    const dualPerKg = getDualPrices(
      selectedProduct.salePrice,
      selectedProduct.saleCurrency,
      settings.exchangeRate,
      settings.lbpRounding
    );
    const totalUsd = dualPerKg.usd * weightKg;
    const totalLbp = Math.round(dualPerKg.lbp * weightKg);
    const plu = normalizePluCode(selectedProduct.pluCode || '00101');
    const barcode = weightGrams > 0 ? encodeWeightBarcode(plu, weightGrams) : '';
    return { dualPerKg, totalUsd, totalLbp, plu, barcode };
  }, [selectedProduct, settings.exchangeRate, settings.lbpRounding, weightKg, weightGrams]);

  // Keep dynamic @page and #scale-label-print-area dimensions synced for thermal label printers
  useEffect(() => {
    const styleId = 'dynamic-label-page-style';
    const existing = document.getElementById(styleId);
    if (existing) existing.remove();

    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = `
      @media print {
        @page {
          size: ${labelPreset.widthCm}cm ${labelPreset.heightCm}cm;
          margin: 0;
        }
        #scale-label-print-area {
          width: ${labelPreset.widthCm}cm !important;
          height: ${labelPreset.heightCm}cm !important;
          padding: 2mm !important;
        }
      }
    `;
    document.head.appendChild(styleEl);

    return () => {
      styleEl.remove();
    };
  }, [labelPreset]);

  const handleToggleUnit = (nextUnit: 'g' | 'kg') => {
    if (nextUnit === inputUnit) return;
    if (weightGrams > 0) {
      setWeightInput(nextUnit === 'kg' ? (weightGrams / 1000).toFixed(3) : String(weightGrams));
    }
    setInputUnit(nextUnit);
  };

  const handlePresetClick = (grams: number) => {
    setWeightInput(inputUnit === 'kg' ? (grams / 1000).toFixed(3) : String(grams));
  };

  const handlePrint = () => {
    if (!selectedProduct || !priceBreakdown?.barcode) return;
    window.print();
  };

  const handleConvert = async (product: Product) => {
    setConvertingId(product.id);
    try {
      const updated = await onConvertToWeight(product);
      setSelectedId(updated.id);
      setConvertModalOpen(false);
      setConvertSearch('');
    } finally {
      setConvertingId(null);
    }
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Scale className="h-5 w-5 text-teal-700 dark:text-teal-400" />
            <span>{t.scaleTitle}</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-2xl">
            {t.scaleSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setConvertModalOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowRightLeft className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>{t.convertToScale}</span>
          </button>

          <button
            type="button"
            onClick={onAddNewWeightProduct}
            className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>{t.addScaleProduct}</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {weightProducts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] py-16 px-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400">
            <Scale className="h-6 w-6" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {t.scaleEmptyTitle}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {t.scaleEmptyHint}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onAddNewWeightProduct}
              className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t.addScaleProduct}</span>
            </button>
            {pieceProducts.length > 0 && (
              <button
                type="button"
                onClick={() => setConvertModalOpen(true)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ArrowRightLeft className="h-4 w-4" />
                <span>{t.convertToScale}</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Step 1: Select Weighed Product */}
          <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t.selectScaleItem}
                </h2>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {weightProducts.length}
                </span>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.scaleSearchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-8 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute end-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[540px] overflow-y-auto">
              {filteredWeightProducts.length === 0 ? (
                <div className="py-10 px-4 text-center text-sm text-slate-500 dark:text-slate-400">
                  {t.noSearchMatch}
                </div>
              ) : (
                filteredWeightProducts.map((product) => {
                  const active = selectedId === product.id;
                  const dual = getDualPrices(
                    product.salePrice,
                    product.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  const plu = normalizePluCode(product.pluCode || '00101');

                  return (
                    <div
                      key={product.id}
                      onClick={() => setSelectedId(product.id)}
                      className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors cursor-pointer ${
                        active
                          ? 'bg-teal-50/80 dark:bg-teal-950/35 border-s-4 border-teal-700 dark:border-teal-400'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40 border-s-4 border-transparent'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {product.name}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-teal-800 dark:text-teal-300 tabular-nums shrink-0" dir="ltr">
                            PLU {plu}
                          </span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <span>{localizeCategory(product.category, lang)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {t.available} {formatWeight(product.stock, lang)}
                          </span>
                        </div>
                      </div>

                      <div className="text-end shrink-0">
                        <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                          {formatUsd(dual.usd)}
                          <span className="text-[10px] font-normal text-slate-500 ms-0.5">
                            {t.perKgShort}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                          {formatLbp(dual.lbp, settings.lbpRounding, lang)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Step 2: Weigh, Calculate & Print Label */}
          <section className="lg:col-span-7 space-y-5">
            {selectedProduct && priceBreakdown ? (
              <>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                          {selectedProduct.name}
                        </h2>
                        <span className="font-mono text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded tabular-nums" dir="ltr">
                          PLU {priceBreakdown.plu}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {t.pricePerKgLabel}:{' '}
                        <strong className="font-mono text-slate-900 dark:text-slate-100" dir="ltr">
                          {formatUsd(priceBreakdown.dualPerKg.usd)}
                        </strong>{' '}
                        ·{' '}
                        <strong className="font-mono text-teal-700 dark:text-teal-400">
                          {formatLbp(priceBreakdown.dualPerKg.lbp, settings.lbpRounding, lang)}
                        </strong>
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onEditProduct(selectedProduct)}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {t.edit}
                    </button>
                  </div>

                  {/* Weight Input + Unit Toggle */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {t.enterWeightStep}
                      </label>
                      <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                        <button
                          type="button"
                          onClick={() => handleToggleUnit('g')}
                          className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            inputUnit === 'g'
                              ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {t.gramUnit} (g)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUnit('kg')}
                          className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            inputUnit === 'kg'
                              ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {t.kgUnit} (kg)
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        max={inputUnit === 'kg' ? '99.999' : '99999'}
                        step={inputUnit === 'kg' ? '0.01' : '10'}
                        value={weightInput}
                        onChange={(e) => setWeightInput(e.target.value)}
                        onFocus={(e) => e.target.select()}
                        className="w-full rounded-xl border-2 border-teal-600/60 dark:border-teal-500/60 bg-slate-50 dark:bg-slate-900 px-4 py-3.5 pe-16 font-mono text-3xl font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-700 dark:focus:border-teal-400 tabular-nums"
                        dir="ltr"
                      />
                      <span className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 font-mono text-sm font-bold text-slate-500 dark:text-slate-400">
                        {inputUnit === 'kg' ? t.kgUnit : t.gramUnit}
                      </span>
                    </div>

                    {/* Quick Weight Presets */}
                    <div className="flex flex-wrap gap-1.5">
                      {WEIGHT_PRESETS_GRAMS.map((grams) => {
                        const isSelected = weightGrams === grams;
                        const label =
                          grams >= 1000
                            ? `${(grams / 1000).toString()} ${t.kgUnit}`
                            : `${grams} ${t.gramUnit}`;
                        return (
                          <button
                            key={grams}
                            type="button"
                            onClick={() => handlePresetClick(grams)}
                            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                              isSelected
                                ? 'border-teal-700 bg-teal-700 text-white'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-teal-600/60'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Live Calculation Summary */}
                  <div className="grid grid-cols-3 divide-x rtl:divide-x-reverse divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
                    <div className="p-3.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t.pricePerKgLabel}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatLbp(priceBreakdown.dualPerKg.lbp, settings.lbpRounding, lang)}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums" dir="ltr">
                        {formatUsd(priceBreakdown.dualPerKg.usd)}
                      </div>
                    </div>

                    <div className="p-3.5">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t.netWeightLabel}
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatWeight(weightKg, lang)}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatGrams(weightGrams, lang)}
                      </div>
                    </div>

                    <div className="p-3.5 bg-teal-50/60 dark:bg-teal-950/30">
                      <div className="text-[11px] font-medium text-teal-800 dark:text-teal-300">
                        {t.calculatedTotalLabel}
                      </div>
                      <div className="mt-1 font-mono text-base font-bold text-teal-900 dark:text-teal-200 tabular-nums">
                        {formatLbp(priceBreakdown.totalLbp, 1, lang)}
                      </div>
                      <div className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400 tabular-nums" dir="ltr">
                        {formatUsd(priceBreakdown.totalUsd)}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Printable Thermal Scale Label Preview */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t.scaleLivePreview}
                    </h3>

                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t.labelSizeLabel}
                      </span>
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                        {SCALE_LABEL_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setLabelPresetId(preset.id)}
                            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              labelPresetId === preset.id
                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {lang === 'ar' ? preset.label : `${preset.widthCm}×${preset.heightCm} cm`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Preview Canvas */}
                  <div className="flex justify-center rounded-xl bg-slate-100 dark:bg-[#0B1117] p-6">
                    <div
                      id="scale-label-print-area"
                      dir={isRtl ? 'rtl' : 'ltr'}
                      className="w-[260px] rounded-md border border-dashed border-slate-400 bg-white p-3 text-black shadow-sm flex flex-col justify-between gap-1.5"
                    >
                      {/* Store & Date */}
                      <div className="flex items-center justify-between text-[9px] text-slate-700 border-b border-black pb-0.5">
                        <span className="font-bold truncate">{settings.storeName || t.brand}</span>
                        <span className="font-mono tabular-nums shrink-0">
                          {formatDateShort(Date.now(), lang)}
                        </span>
                      </div>

                      {/* Product Name */}
                      <div className="text-center font-display text-sm font-extrabold leading-tight text-black truncate">
                        {selectedProduct.name}
                      </div>

                      {/* Weight / Price per kg / Total */}
                      <div className="grid grid-cols-3 gap-1 border-y border-dashed border-slate-400 py-1 text-center">
                        <div>
                          <div className="text-[8px] text-slate-600">{t.pricePerKgLabel}</div>
                          <div className="font-mono text-[9px] font-bold tabular-nums leading-tight">
                            {priceBreakdown.dualPerKg.lbp.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="border-x border-slate-300 px-1">
                          <div className="text-[8px] text-slate-600">{t.netWeightLabel}</div>
                          <div className="font-mono text-[10px] font-extrabold tabular-nums leading-tight">
                            {weightKg.toFixed(3)} {t.kgUnit}
                          </div>
                        </div>
                        <div>
                          <div className="text-[8px] text-slate-600">{t.calculatedTotalLabel}</div>
                          <div className="font-mono text-[10px] font-extrabold tabular-nums leading-tight">
                            {priceBreakdown.totalLbp.toLocaleString('en-US')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[9px] font-mono font-bold tabular-nums px-0.5">
                        <span>{formatGrams(weightGrams, lang)}</span>
                        <span dir="ltr">{formatUsd(priceBreakdown.totalUsd)}</span>
                      </div>

                      {/* EAN-13 Variable Weight Barcode */}
                      {priceBreakdown.barcode ? (
                        <div className="flex justify-center pt-0.5">
                          <BarcodeSvg
                            value={priceBreakdown.barcode}
                            format="EAN13"
                            height={labelPreset.barcodeHeight}
                            width={1.5}
                            fontSize={10}
                            margin={1}
                          />
                        </div>
                      ) : (
                        <div className="py-3 text-center text-[10px] text-red-600">
                          {lang === 'ar' ? 'أدخل وزناً أكبر من صفر' : 'Enter a weight above zero'}
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t.weightBarcodeHint}
                  </p>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={weightGrams <= 0}
                      onClick={handlePrint}
                      className="flex-1 min-w-[180px] flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Printer className="h-4 w-4" />
                      <span>{t.printScaleLabel}</span>
                    </button>

                    <button
                      type="button"
                      disabled={weightGrams <= 0}
                      onClick={() =>
                        onAddWeightedItemToCart(selectedProduct, weightKg, priceBreakdown.barcode)
                      }
                      className="flex items-center justify-center gap-2 rounded-xl border border-teal-700 dark:border-teal-500 px-4 py-3 text-sm font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <ShoppingCart className="h-4 w-4" />
                      <span>{t.sendToCartDirectly}</span>
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        </div>
      )}

      {/* Convert Existing Piece Product to Weight Modal */}
      {convertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {t.convertToScale}
              </h2>
              <button
                type="button"
                onClick={() => setConvertModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={convertSearch}
                  onChange={(e) => setConvertSearch(e.target.value)}
                  placeholder={t.posSearchPlaceholder}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-3 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {filteredConvertCandidates.length === 0 ? (
                <div className="py-12 px-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {pieceProducts.length === 0 ? t.scaleNoItemsToConvert : t.noSearchMatch}
                </div>
              ) : (
                filteredConvertCandidates.map((p) => {
                  const dual = getDualPrices(
                    p.salePrice,
                    p.saleCurrency,
                    settings.exchangeRate,
                    settings.lbpRounding
                  );
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {formatUsd(dual.usd)} · {formatLbp(dual.lbp, settings.lbpRounding, lang)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={convertingId === p.id}
                        onClick={() => void handleConvert(p)}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {t.convertAction}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
