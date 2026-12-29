import React, { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { AppSettings, PaperSize, SaleRecord } from '../types';
import { STRINGS } from '../i18n/translations';
import { formatDateTime, formatLbp, formatRate, formatUsd } from '../utils/currency';
import { formatWeight } from '../utils/barcode';

interface ReceiptModalProps {
  sale: SaleRecord | null;
  settings: AppSettings;
  onClose: () => void;
  onPaperSizeChange: (size: PaperSize) => void;
  autoPrint?: boolean;
}

const PAPER_CLASS: Record<PaperSize, string> = {
  '58mm': 'paper-58 max-w-[235px] text-[11px]',
  '80mm': 'paper-80 max-w-[320px] text-xs',
  A5: 'paper-a5 max-w-[520px] text-xs',
  A4: 'paper-a4 max-w-[680px] text-sm',
};

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  settings,
  onClose,
  onPaperSizeChange,
  autoPrint = false,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const isRtl = lang === 'ar';
  const [paper, setPaper] = useState<PaperSize>(settings.paperSize);

  useEffect(() => {
    setPaper(settings.paperSize);
  }, [settings.paperSize]);

  useEffect(() => {
    if (sale) {
      document.getElementById('dynamic-label-page-style')?.remove();
    }
    if (sale && autoPrint) {
      const timer = window.setTimeout(() => {
        window.print();
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [sale, autoPrint]);

  useEffect(() => {
    if (!sale) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sale, onClose]);

  if (!sale) return null;

  const handlePaper = (size: PaperSize) => {
    setPaper(size);
    onPaperSizeChange(size);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl">
        {/* Modal Header (not printed) */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {t.receiptTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {sale.invoiceNumber}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['80mm', '58mm', 'A5', 'A4'] as PaperSize[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => handlePaper(size)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    paper === size
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                document.getElementById('dynamic-label-page-style')?.remove();
                window.print();
              }}
              className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-4 w-4" />
              <span>{t.print}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label={t.close}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Printable Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-100 dark:bg-[#0B1117] p-6 flex justify-center">
          <div
            id="thermal-print-area"
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`w-full rounded-md border border-slate-200 bg-white text-black p-5 shadow-sm ${PAPER_CLASS[paper]}`}
          >
            {/* Store Header */}
            <div className="text-center border-b border-dashed border-slate-400 pb-3 mb-3">
              <h3 className="font-display text-base font-bold text-black">
                {settings.storeName || t.brand}
              </h3>
              {settings.storeAddress && (
                <p className="text-[11px] text-slate-700 mt-0.5">{settings.storeAddress}</p>
              )}
              {settings.storePhone && (
                <p className="text-[11px] text-slate-700 font-mono tabular-nums" dir="ltr">
                  {settings.storePhone}
                </p>
              )}
            </div>

            {/* Invoice Meta */}
            <div className="flex flex-wrap justify-between gap-1 text-[11px] border-b border-dashed border-slate-400 pb-2.5 mb-2.5">
              <span>
                {t.invoiceNo}{' '}
                <strong className="font-mono tabular-nums">{sale.invoiceNumber}</strong>
              </span>
              <span className="tabular-nums">{formatDateTime(sale.createdAt, lang)}</span>
              <span className="w-full text-slate-700 tabular-nums" dir="ltr">
                {t.exchangeRateLabel}: 1$ = {formatRate(sale.exchangeRate)} LBP
              </span>
              <span className="w-full flex justify-between text-slate-800 font-semibold">
                <span>
                  {t.paymentMethodLabel}{' '}
                  {sale.paymentMethod === 'debt' ? t.debtMethodLabel : t.cashMethodLabel}
                </span>
                {sale.customerName && (
                  <span>
                    {t.customerRowLabel} {sale.customerName}
                  </span>
                )}
              </span>
            </div>

            {/* Items Table */}
            <table className="w-full border-collapse text-start mb-3">
              <thead>
                <tr className="border-b border-black text-[11px]">
                  <th className="py-1 font-semibold text-start">{t.itemCol}</th>
                  <th className="py-1 font-semibold text-center">{t.qtyCol}</th>
                  <th className="py-1 font-semibold text-end">{t.totalColUsd}</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map((item, idx) => {
                  const isWeight = item.isWeightItem || item.unitType === 'weight';
                  return (
                    <tr
                      key={`${item.productId}_${idx}`}
                      className="border-b border-dotted border-slate-300 align-top"
                    >
                      <td className="py-1.5 pe-0.5">
                        <div className="font-medium leading-snug">{item.name}</div>
                        {(item.flavor || item.size) && (
                          <div className="text-[10px] text-slate-600">
                            {[item.flavor, item.size].filter(Boolean).join(' · ')}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-600 font-mono tabular-nums">
                          {isWeight
                            ? `${formatLbp(item.unitPriceLbp, 1, lang)}${t.perKgShort} × ${formatWeight(item.quantity, lang)} = ${formatLbp(item.lineTotalLbp, 1, lang)}`
                            : formatLbp(item.lineTotalLbp, 1, lang)}
                        </div>
                      </td>
                      <td className="py-1.5 text-center font-mono tabular-nums whitespace-nowrap">
                        {isWeight ? formatWeight(item.quantity, lang) : item.quantity}
                      </td>
                      <td
                        className="py-1.5 text-end font-mono font-semibold tabular-nums"
                        dir="ltr"
                      >
                        {formatUsd(item.lineTotalUsd)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Totals Breakdown */}
            <div className="border-t border-black pt-2.5 space-y-1.5">
              <div className="flex justify-between items-baseline font-bold">
                <span>{t.totalUsdLabel}</span>
                <span className="font-mono text-sm tabular-nums" dir="ltr">
                  {formatUsd(sale.totalUsd)}
                </span>
              </div>
              <div className="flex justify-between items-baseline font-bold">
                <span>{t.totalLbpLabel}</span>
                <span className="font-mono tabular-nums">
                  {formatLbp(sale.totalLbp, settings.lbpRounding, lang)}
                </span>
              </div>

              <div className="border-t border-dashed border-slate-400 pt-2 mt-2 space-y-1 text-[11px]">
                <div className="flex justify-between">
                  <span>{t.itemsCountLabel}</span>
                  <span className="font-mono tabular-nums">{sale.itemCount}</span>
                </div>
                {sale.paidUsd > 0 && (
                  <div className="flex justify-between">
                    <span>{t.paidUsd}</span>
                    <span className="font-mono tabular-nums" dir="ltr">
                      {formatUsd(sale.paidUsd)}
                    </span>
                  </div>
                )}
                {sale.paidLbp > 0 && (
                  <div className="flex justify-between">
                    <span>{t.paidLbp}</span>
                    <span className="font-mono tabular-nums">
                      {formatLbp(sale.paidLbp, 1, lang)}
                    </span>
                  </div>
                )}
                {sale.paymentMethod === 'debt' ? (
                  <>
                    {sale.totalPaidUsd > 0 && (
                      <div className="flex justify-between">
                        <span>{t.downPaymentRowLabel}</span>
                        <span className="font-mono tabular-nums" dir="ltr">
                          {formatUsd(sale.totalPaidUsd)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold pt-1 border-t border-dotted border-slate-400">
                      <span>{t.debtRecordedLabel}</span>
                      <span className="font-mono tabular-nums" dir="ltr">
                        {formatUsd(Math.max(0, sale.totalUsd - sale.totalPaidUsd))}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between font-semibold pt-1">
                    <span>
                      {t.changeRowLabel} ({sale.changeCurrency === 'USD' ? t.usdWord : t.lbpWord})
                    </span>
                    <span
                      className="font-mono tabular-nums"
                      dir={sale.changeCurrency === 'USD' || !isRtl ? 'ltr' : 'rtl'}
                    >
                      {sale.changeCurrency === 'USD'
                        ? formatUsd(sale.changeUsd)
                        : formatLbp(sale.changeLbp, settings.lbpRounding, lang)}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            {settings.receiptFooter && (
              <p className="text-center text-[10px] text-slate-600 border-t border-dashed border-slate-400 mt-4 pt-2.5 leading-relaxed">
                {settings.receiptFooter}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
