import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpenCheck, Search, UserPlus, Users, X } from 'lucide-react';
import type { AppSettings, Customer } from '../types';
import { formatLbp, formatUsd, roundLbp, toLbp } from '../utils/currency';

interface DebtCustomerModalProps {
  isOpen: boolean;
  customers: Customer[];
  invoiceTotalUsd: number;
  invoiceTotalLbp: number;
  downPaymentUsd: number;
  settings: AppSettings;
  onClose: () => void;
  onConfirmDebt: (customer: { id?: string; name: string; phone?: string; note?: string }) => Promise<void>;
}

export const DebtCustomerModal: React.FC<DebtCustomerModalProps> = ({
  isOpen,
  customers,
  invoiceTotalUsd,
  invoiceTotalLbp,
  downPaymentUsd,
  settings,
  onClose,
  onConfirmDebt,
}) => {
  const lang = settings.language || 'ar';
  const isAr = lang === 'ar';

  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const debtAmountUsd = Math.max(0, invoiceTotalUsd - Math.max(0, downPaymentUsd));
  const debtAmountLbp = roundLbp(
    Math.max(0, invoiceTotalLbp - toLbp(Math.max(0, downPaymentUsd), 'USD', settings.exchangeRate)),
    settings.lbpRounding
  );

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSearch('');
    setNote('');
    setNewName('');
    setNewPhone('');
    setSelectedId(null);
    const defaultMode = customers.length > 0 ? 'existing' : 'new';
    setMode(defaultMode);
    const timer = window.setTimeout(() => {
      if (defaultMode === 'existing') searchRef.current?.focus();
      else nameRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, customers.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...customers]
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [customers, search]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) || null,
    [customers, selectedId]
  );

  if (!isOpen) return null;

  const previousBalanceUsd = mode === 'existing' && selectedCustomer ? selectedCustomer.balanceUsd : 0;
  const newBalanceUsd = previousBalanceUsd + debtAmountUsd;
  const newBalanceLbp = roundLbp(toLbp(newBalanceUsd, 'USD', settings.exchangeRate), settings.lbpRounding);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (mode === 'existing') {
      if (!selectedCustomer) {
        setError(
          isAr
            ? 'يرجى اختيار اسم زبون من القائمة أو التبديل إلى إضافة زبون جديد.'
            : 'Please select a customer from the list or switch to Add New.'
        );
        return;
      }
      setSubmitting(true);
      try {
        await onConfirmDebt({
          id: selectedCustomer.id,
          name: selectedCustomer.name,
          phone: selectedCustomer.phone,
          note: note.trim() || undefined,
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanName = newName.trim();
    if (!cleanName) {
      setError(isAr ? 'يرجى إدخال اسم الزبون.' : 'Please enter the customer name.');
      nameRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      await onConfirmDebt({
        name: cleanName,
        phone: newPhone.trim() || undefined,
        note: note.trim() || undefined,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-400 shrink-0">
              <BookOpenCheck className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {isAr ? 'تسجيل الفاتورة بالدين' : 'Record Sale on Credit'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {isAr ? 'قيمة الدين:' : 'Debt amount:'}{' '}
                <strong className="font-mono text-amber-700 dark:text-amber-400" dir="ltr">
                  {formatUsd(debtAmountUsd)}
                </strong>{' '}
                ·{' '}
                <span className="font-mono">
                  {formatLbp(debtAmountLbp, settings.lbpRounding, lang)}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {downPaymentUsd > 0 && (
              <div className="rounded-lg border border-teal-600/30 bg-teal-50/70 dark:bg-teal-950/30 px-3.5 py-2 text-xs text-teal-900 dark:text-teal-200 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                <span>
                  {isAr ? 'تم احتساب دفعة مقدمة:' : 'Down payment applied:'}{' '}
                  <strong className="font-mono" dir="ltr">
                    {formatUsd(downPaymentUsd)}
                  </strong>
                </span>
                <span>
                  {isAr ? 'المتبقي للدين:' : 'Remaining debt:'}{' '}
                  <strong className="font-mono" dir="ltr">
                    {formatUsd(debtAmountUsd)}
                  </strong>
                </span>
              </div>
            )}

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('existing');
                  setError('');
                  window.setTimeout(() => searchRef.current?.focus(), 40);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'existing'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                <span>{isAr ? `اختيار زبون (${customers.length})` : `Existing (${customers.length})`}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('new');
                  setError('');
                  window.setTimeout(() => nameRef.current?.focus(), 40);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  mode === 'new'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة اسم جديد' : 'Add New Customer'}</span>
              </button>
            </div>

            {/* Existing Customer Picker */}
            {mode === 'existing' ? (
              <div className="space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    ref={searchRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={isAr ? 'ابحث باسم الزبون أو رقم الهاتف...' : 'Search by name or phone...'}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 py-2 ps-9 pe-3 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-amber-600 dark:focus:border-amber-400"
                  />
                </div>

                {filteredCustomers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {customers.length === 0
                        ? isAr
                          ? 'لا يوجد زبائن مسجلون بعد.'
                          : 'No customers saved yet.'
                        : isAr
                        ? 'لا يوجد زبون مطابق للبحث.'
                        : 'No matching customer found.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setNewName(search.trim());
                        setMode('new');
                        window.setTimeout(() => nameRef.current?.focus(), 40);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      <span>
                        {search.trim()
                          ? isAr
                            ? `إضافة «${search.trim()}»`
                            : `Add "${search.trim()}"`
                          : isAr
                          ? 'إضافة زبون جديد'
                          : 'Add new customer'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCustomers.map((customer) => {
                      const active = selectedId === customer.id;
                      return (
                        <button
                          key={customer.id}
                          type="button"
                          onClick={() => {
                            setSelectedId(customer.id);
                            setError('');
                          }}
                          className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-start transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                              : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold truncate">{customer.name}</div>
                            {customer.phone && (
                              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400" dir="ltr">
                                {customer.phone}
                              </div>
                            )}
                          </div>
                          <div className="text-end shrink-0 tabular-nums">
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isAr ? 'الرصيد الحالي' : 'Balance'}
                            </div>
                            <div
                              className={`font-mono text-xs font-bold ${
                                customer.balanceUsd > 0
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                              dir="ltr"
                            >
                              {formatUsd(customer.balanceUsd)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              /* Add New Customer Form */
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? 'اسم الزبون *' : 'Customer Name *'}
                  </label>
                  <input
                    ref={nameRef}
                    type="text"
                    value={newName}
                    onChange={(e) => {
                      setNewName(e.target.value);
                      setError('');
                    }}
                    placeholder={isAr ? 'مثال: أبو محمد / أحمد علي' : 'e.g. Ahmad Ali'}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-amber-600 dark:focus:border-amber-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? 'رقم الهاتف (اختياري)' : 'Phone (optional)'}
                  </label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="70 123 456"
                    dir="ltr"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-amber-600 dark:focus:border-amber-400"
                  />
                </div>
              </div>
            )}

            {/* Optional Note */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? 'ملاحظة على الفاتورة (اختياري)' : 'Note (optional)'}
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={isAr ? 'مثال: مشتريات يومية، يدفع آخر الشهر...' : 'e.g. Monthly tab...'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-amber-600 dark:focus:border-amber-400"
              />
            </div>

            {/* Live Balance Preview */}
            {(mode === 'new' || selectedCustomer) && (
              <div className="rounded-lg border border-amber-500/35 bg-amber-50/60 dark:bg-amber-950/20 p-3.5 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>{isAr ? 'الرصيد السابق:' : 'Previous balance:'}</span>
                  <span className="font-mono font-semibold" dir="ltr">
                    {formatUsd(previousBalanceUsd)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-800 dark:text-amber-300">
                  <span>{isAr ? '+ دين الفاتورة الحالية:' : '+ Current invoice debt:'}</span>
                  <span className="font-mono font-semibold" dir="ltr">
                    +{formatUsd(debtAmountUsd)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline border-t border-amber-500/30 pt-1.5 text-sm font-bold text-slate-900 dark:text-slate-100">
                  <span>{isAr ? '= الرصيد الجديد الإجمالي:' : '= New total balance:'}</span>
                  <span className="text-end">
                    <span className="font-mono text-amber-700 dark:text-amber-400" dir="ltr">
                      {formatUsd(newBalanceUsd)}
                    </span>
                    <span className="block font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {formatLbp(newBalanceLbp, settings.lbpRounding, lang)}
                    </span>
                  </span>
                </div>
              </div>
            )}

            {error && <p className="text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-slate-50/70 dark:bg-[#0E151D]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="flex items-center gap-1.5 rounded-lg bg-amber-600 px-5 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <BookOpenCheck className="h-4 w-4" />
              <span>
                {submitting
                  ? isAr
                    ? 'جاري التسجيل...'
                    : 'Saving...'
                  : isAr
                  ? 'تأكيد البيع بالدين'
                  : 'Confirm Credit Sale'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
