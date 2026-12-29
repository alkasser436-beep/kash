import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { FileSpreadsheet, Printer } from 'lucide-react';
import type { AppSettings, SaleRecord } from '../types';
import { STRINGS } from '../i18n/translations';
import { formatDateShort, formatDateTime, formatLbp, formatUsd } from '../utils/currency';

interface ReportsViewProps {
  sales: SaleRecord[];
  settings: AppSettings;
  onReprintSale: (sale: SaleRecord) => void;
  onExportExcel: () => void;
}

type RangeKey = 'today' | '7d' | '30d' | 'all';

function startOfTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  sales,
  settings,
  onReprintSale,
  onExportExcel,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const [range, setRange] = useState<RangeKey>('today');

  const filteredSales = useMemo(() => {
    const todayStart = startOfTodayMs();
    if (range === 'today') return sales.filter((s) => s.createdAt >= todayStart);
    if (range === '7d') return sales.filter((s) => s.createdAt >= todayStart - 6 * 86400000);
    if (range === '30d') return sales.filter((s) => s.createdAt >= todayStart - 29 * 86400000);
    return sales;
  }, [sales, range]);

  const metrics = useMemo(() => {
    let totalUsd = 0;
    let totalLbp = 0;
    let profitUsd = 0;
    let itemsSold = 0;

    for (const s of filteredSales) {
      totalUsd += s.totalUsd;
      totalLbp += s.totalLbp;
      profitUsd += s.profitUsd;
      itemsSold += s.itemCount;
    }

    const invoiceCount = filteredSales.length;
    const avgInvoiceUsd = invoiceCount > 0 ? totalUsd / invoiceCount : 0;

    return {
      totalUsd,
      totalLbp,
      profitUsd,
      profitLbp: profitUsd * settings.exchangeRate,
      invoiceCount,
      itemsSold,
      avgInvoiceUsd,
    };
  }, [filteredSales, settings.exchangeRate]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; quantity: number; revenueUsd: number }>();
    for (const sale of filteredSales) {
      for (const item of sale.items) {
        const key = `${item.name}${item.flavor ? ` (${item.flavor})` : ''}`;
        const prev = map.get(key) || { name: key, quantity: 0, revenueUsd: 0 };
        prev.quantity += item.quantity;
        prev.revenueUsd += item.lineTotalUsd;
        map.set(key, prev);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 7);
  }, [filteredSales]);

  const dailySeries = useMemo(() => {
    const map = new Map<string, { label: string; salesUsd: number; profitUsd: number; ts: number }>();
    for (const sale of filteredSales) {
      const d = new Date(sale.createdAt);
      d.setHours(0, 0, 0, 0);
      const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
      const existing = map.get(key) || {
        label: formatDateShort(d.getTime(), lang),
        salesUsd: 0,
        profitUsd: 0,
        ts: d.getTime(),
      };
      existing.salesUsd += sale.totalUsd;
      existing.profitUsd += sale.profitUsd;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => a.ts - b.ts)
      .map((row) => ({
        ...row,
        salesUsd: Number(row.salesUsd.toFixed(2)),
        profitUsd: Number(row.profitUsd.toFixed(2)),
      }));
  }, [filteredSales, lang]);

  const isDark = settings.theme === 'dark';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';

  return (
    <div className="max-w-[1440px] mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.reportsTitle}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {t.reportsSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'today', label: t.today },
                { id: '7d', label: t.last7d },
                { id: '30d', label: t.last30d },
                { id: 'all', label: t.all },
              ] as Array<{ id: RangeKey; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRange(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  range === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            <span>{t.exportReportExcel}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] divide-y lg:divide-y-0 lg:divide-x rtl:lg:divide-x-reverse divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.totalSales}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
            {formatUsd(metrics.totalUsd)}
          </div>
          <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
            {formatLbp(metrics.totalLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.netProfit}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
            {formatUsd(metrics.profitUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(metrics.profitLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.invoiceCount}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {metrics.invoiceCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {t.soldUnits} {metrics.itemsSold}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">{t.avgInvoice}</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
            {formatUsd(metrics.avgInvoiceUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(metrics.avgInvoiceUsd * settings.exchangeRate, settings.lbpRounding, lang)}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Top Products Chart */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
            {t.topProductsTitle}
          </h2>

          {topProducts.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              {t.noSalesPeriod}
            </div>
          ) : (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topProducts} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis type="number" tick={{ fill: axisColor, fontSize: 11 }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={130}
                    tick={{ fill: axisColor, fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(value) => [
                      `${value} ${t.pieces}`,
                      lang === 'ar' ? 'الكمية المباعة' : 'Units Sold',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: '8px',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="quantity" fill="#0F766E" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mb-4">
            {t.dailySummaryTitle}
          </h2>

          {dailySeries.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              {t.noSalesPeriod}
            </div>
          ) : (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailySeries} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: axisColor, fontSize: 11 }} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} />
                  <Tooltip
                    formatter={(value, name) => [
                      formatUsd(Number(value)),
                      name === 'salesUsd'
                        ? lang === 'ar'
                          ? 'المبيعات'
                          : 'Sales'
                        : lang === 'ar'
                        ? 'الربح'
                        : 'Profit',
                    ]}
                    contentStyle={{
                      backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                      borderColor: gridColor,
                      borderRadius: '8px',
                      color: isDark ? '#F1F5F9' : '#0F172A',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="salesUsd" fill="#0F766E" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="profitUsd" fill="#10B981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {t.invoiceHistory} ({filteredSales.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-3 px-4 text-start">{lang === 'ar' ? 'رقم الفاتورة' : 'Invoice #'}</th>
                <th className="py-3 px-4 text-start">{lang === 'ar' ? 'التاريخ والوقت' : 'Date & Time'}</th>
                <th className="py-3 px-4 text-center">{lang === 'ar' ? 'القطع' : 'Items'}</th>
                <th className="py-3 px-4 text-start">{lang === 'ar' ? 'الإجمالي ($)' : 'Total ($)'}</th>
                <th className="py-3 px-4 text-start">{lang === 'ar' ? 'الإجمالي (ل.ل)' : 'Total (LBP)'}</th>
                <th className="py-3 px-4 text-start">{lang === 'ar' ? 'الربح ($)' : 'Profit ($)'}</th>
                <th className="py-3 px-4 text-end">{t.reprint}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-sm">
              {filteredSales.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    {t.noSalesPeriod}
                  </td>
                </tr>
              ) : (
                filteredSales.map((sale) => (
                  <tr
                    key={sale.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                      {sale.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      {formatDateTime(sale.createdAt, lang)}
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs tabular-nums">
                      {sale.itemCount}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
                      {formatUsd(sale.totalUsd)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-teal-700 dark:text-teal-400 tabular-nums">
                      {formatLbp(sale.totalLbp, settings.lbpRounding, lang)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
                      {formatUsd(sale.profitUsd)}
                    </td>
                    <td className="py-3 px-4 text-end">
                      <button
                        type="button"
                        onClick={() => onReprintSale(sale)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>{t.reprint}</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
