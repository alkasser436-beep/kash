import React, { useMemo } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Barcode,
  BookOpenCheck,
  Package,
  Scale,
  Settings,
  ShoppingCart,
} from 'lucide-react';
import type { AppSettings, AppView, Customer, Product, SaleRecord } from '../types';
import { formatLbp, formatUsd, roundLbp, toLbp } from '../utils/currency';

interface HomeViewProps {
  settings: AppSettings;
  products: Product[];
  sales: SaleRecord[];
  customers: Customer[];
  lowStockCount: number;
  pendingScanCount: number;
  onNavigate: (view: AppView) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  products,
  sales,
  customers,
  lowStockCount,
  pendingScanCount,
  onNavigate,
}) => {
  const lang = settings.language || 'ar';
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const stats = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todaySales = sales.filter((s) => s.createdAt >= startOfToday.getTime());
    const todayUsd = todaySales.reduce((acc, s) => acc + s.totalUsd, 0);
    const todayLbp = roundLbp(
      toLbp(todayUsd, 'USD', settings.exchangeRate),
      settings.lbpRounding
    );
    const totalDebtUsd = customers.reduce((acc, c) => acc + Math.max(0, c.balanceUsd), 0);
    const totalDebtLbp = roundLbp(
      toLbp(totalDebtUsd, 'USD', settings.exchangeRate),
      settings.lbpRounding
    );
    const debtorCount = customers.filter((c) => c.balanceUsd > 0.004).length;
    const weightCount = products.filter((p) => p.unitType === 'weight').length;

    return {
      todayCount: todaySales.length,
      todayUsd,
      todayLbp,
      totalDebtUsd,
      totalDebtLbp,
      debtorCount,
      weightCount,
    };
  }, [sales, customers, products, settings.exchangeRate, settings.lbpRounding]);

  const secondaryPages: Array<{
    id: AppView;
    title: string;
    subtitle: string;
    meta?: string;
    metaTone?: 'default' | 'amber' | 'teal';
    Icon: React.ComponentType<{ className?: string }>;
    accentBg: string;
  }> = [
    {
      id: 'debts',
      title: isAr ? 'دفتر الديون والزبائن' : 'Customer Debts',
      subtitle: isAr
        ? 'متابعة حسابات الزبائن وتنزيل الدفعات الجزئية تلقائياً'
        : 'Track customer tabs and subtract partial payments automatically',
      meta:
        stats.debtorCount > 0
          ? isAr
            ? `${stats.debtorCount} زبون · ${formatUsd(stats.totalDebtUsd)}`
            : `${stats.debtorCount} owing · ${formatUsd(stats.totalDebtUsd)}`
          : isAr
          ? `${customers.length} زبون مسجل`
          : `${customers.length} customers`,
      metaTone: stats.debtorCount > 0 ? 'amber' : 'default',
      Icon: BookOpenCheck,
      accentBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
    },
    {
      id: 'inventory',
      title: isAr ? 'المخزون والمنتجات' : 'Inventory',
      subtitle: isAr
        ? 'إضافة وتعديل المنتجات، الأسعار، الكميات، والمسح بالصورة'
        : 'Manage products, dual-currency pricing, stock, and photo scan',
      meta:
        lowStockCount > 0
          ? isAr
            ? `${products.length} صنف · ${lowStockCount} منخفض`
            : `${products.length} items · ${lowStockCount} low`
          : isAr
          ? `${products.length} صنف`
          : `${products.length} items`,
      metaTone: lowStockCount > 0 ? 'amber' : 'default',
      Icon: Package,
      accentBg: 'bg-teal-700/10 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300',
    },
    {
      id: 'scale',
      title: isAr ? 'الميزان الإلكتروني' : 'Weight Scale',
      subtitle: isAr
        ? 'وزن المواد وطباعة ملصقات باركود الوزن (EAN-13)'
        : 'Weigh items and print EAN-13 scale barcode labels',
      meta: isAr ? `${stats.weightCount} مادة موزونة` : `${stats.weightCount} weight items`,
      Icon: Scale,
      accentBg: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
    {
      id: 'labels',
      title: isAr ? 'طباعة الباركود' : 'Barcode Labels',
      subtitle: isAr
        ? 'توليد وطباعة ملصقات حرارية (Xprinter) أو ورق A4'
        : 'Generate and print thermal or A4 barcode sheets',
      Icon: Barcode,
      accentBg: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
    {
      id: 'reports',
      title: isAr ? 'التقارير والمبيعات' : 'Sales Reports',
      subtitle: isAr
        ? 'الأرباح اليومية، سجل الفواتير، وإعادة الطباعة'
        : 'Daily profit summaries, invoice history, and reprinting',
      meta: isAr ? `${stats.todayCount} فاتورة اليوم` : `${stats.todayCount} today`,
      Icon: BarChart3,
      accentBg: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
    {
      id: 'settings',
      title: isAr ? 'الإعدادات والنسخ الاحتياطي' : 'Settings & Backup',
      subtitle: isAr
        ? 'سعر الصرف، مقاس الطابعة، وتصدير/استعادة JSON و Excel'
        : 'Exchange rate, printer size, JSON & Excel backups',
      meta:
        pendingScanCount > 0
          ? isAr
            ? `${pendingScanCount} صور بالانتظار`
            : `${pendingScanCount} queued scans`
          : undefined,
      metaTone: pendingScanCount > 0 ? 'teal' : 'default',
      Icon: Settings,
      accentBg: 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    },
  ];

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header + Quick Daily Summary */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
            {settings.storeName || (isAr ? 'رصيد POS' : 'Raseed POS')}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'اختر القسم المطلوب — واجهة البيع تفتح في شاشة مستقلة بالكامل لسرعة الكاشير.'
              : 'Choose a section below — the POS sales interface opens as a dedicated full-screen workspace.'}
          </p>
        </div>
      </div>

      {/* Primary Hero Action Card: Independent Sales (POS) Interface */}
      <button
        type="button"
        onClick={() => onNavigate('pos')}
        className="w-full text-start rounded-2xl border border-teal-700/30 bg-teal-700 hover:bg-teal-800 text-white p-5 sm:p-6 transition-colors cursor-pointer shadow-sm group"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-white/15 shrink-0">
              <ShoppingCart className="h-7 w-7 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl sm:text-2xl font-bold">
                  {isAr ? 'واجهة البيع (نقطة البيع)' : 'Sales Interface (POS)'}
                </h2>
                <span className="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap">
                  {isAr ? 'شاشة مستقلة' : 'Standalone'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-teal-50/90 mt-1">
                {isAr
                  ? 'فتح الكاشير بشاشة مستقلة كاملة مع خيارات الدفع النقدي أو الدفع بالدين.'
                  : 'Open full-screen distraction-free checkout with Cash and Credit/Debt payment options.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-white text-teal-800 px-4 py-2.5 text-sm font-bold shrink-0 group-hover:bg-teal-50 transition-colors">
            <span>{isAr ? 'فتح البيع الآن' : 'Open POS'}</span>
            <ArrowIcon className="h-4 w-4" />
          </div>
        </div>
      </button>

      {/* Quick Daily KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'مبيعات اليوم' : "Today's Sales"}
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
            {formatUsd(stats.todayUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.todayLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('debts')}
          className="text-start rounded-xl border border-amber-500/35 bg-white dark:bg-[#121A24] hover:border-amber-500/60 p-4 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي الديون المستحقة' : 'Outstanding Debts'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums" dir="ltr">
            {formatUsd(stats.totalDebtUsd)}
          </div>
          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(stats.totalDebtLbp, settings.lbpRounding, lang)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-start rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] hover:border-teal-600/50 p-4 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'أصناف المخزون' : 'Inventory Items'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {products.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {lowStockCount > 0
              ? isAr
                ? `${lowStockCount} صنف منخفض المخزون`
                : `${lowStockCount} low stock`
              : isAr
              ? 'جميع الكميات جيدة'
              : 'Stock levels healthy'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-start rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] hover:border-teal-600/50 p-4 transition-colors cursor-pointer"
        >
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'فواتير اليوم' : "Today's Invoices"}
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.todayCount}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isAr ? `إجمالي السجل: ${sales.length} فاتورة` : `Total: ${sales.length} invoices`}
          </div>
        </button>
      </div>

      {/* Multi-Page Navigation Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
        {secondaryPages.map(({ id, title, subtitle, meta, metaTone, Icon, accentBg }) => (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            className="text-start rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] hover:border-teal-600/50 dark:hover:border-teal-400/50 p-4 flex flex-col justify-between gap-3 transition-colors cursor-pointer group"
          >
            <div className="flex items-start gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-lg shrink-0 ${accentBg}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 group-hover:text-teal-800 dark:group-hover:text-teal-300 transition-colors">
                  {title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  {subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 dark:border-slate-800/80">
              <span
                className={`text-[11px] font-semibold tabular-nums ${
                  metaTone === 'amber'
                    ? 'text-amber-700 dark:text-amber-400'
                    : metaTone === 'teal'
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {meta || (isAr ? 'فتح الصفحة' : 'Open page')}
              </span>
              <ArrowIcon className="h-3.5 w-3.5 text-slate-400 group-hover:text-teal-700 dark:group-hover:text-teal-400 transition-colors" />
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
