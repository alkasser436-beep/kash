import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  BookOpenCheck,
  CheckCircle2,
  MinusCircle,
  PlusCircle,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { AppSettings, Currency, Customer, DebtTransaction } from '../types';
import { formatDateTime, formatLbp, formatUsd, roundLbp, toLbp, toUsd } from '../utils/currency';

interface DebtsViewProps {
  customers: Customer[];
  debtTransactions: DebtTransaction[];
  settings: AppSettings;
  onAddCustomer: (data: { name: string; phone?: string; notes?: string }) => Promise<void>;
  onDeleteCustomer: (customerId: string) => Promise<void>;
  onRecordEntry: (
    customerId: string,
    type: 'payment' | 'debt',
    entry: {
      amountUsd: number;
      amountLbp: number;
      inputAmount: number;
      inputCurrency: Currency;
      note?: string;
    }
  ) => Promise<void>;
}

export const DebtsView: React.FC<DebtsViewProps> = ({
  customers,
  debtTransactions,
  settings,
  onAddCustomer,
  onDeleteCustomer,
  onRecordEntry,
}) => {
  const lang = settings.language || 'ar';
  const isAr = lang === 'ar';

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'owing' | 'settled'>('all');

  // Add Customer modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [addError, setAddError] = useState('');

  // Partial payment / manual debt entry state
  const [entryMode, setEntryMode] = useState<'payment' | 'debt'>('payment');
  const [amountStr, setAmountStr] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [entryNote, setEntryNote] = useState('');
  const [entryError, setEntryError] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Delete confirmation
  const [confirmDelete, setConfirmDelete] = useState(false);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const summary = useMemo(() => {
    const totalDebtUsd = customers.reduce((acc, c) => acc + Math.max(0, c.balanceUsd), 0);
    const totalDebtLbp = roundLbp(toLbp(totalDebtUsd, 'USD', settings.exchangeRate), settings.lbpRounding);
    const debtorCount = customers.filter((c) => c.balanceUsd > 0.004).length;
    const totalPaidUsd = debtTransactions
      .filter((t) => t.type === 'payment')
      .reduce((acc, t) => acc + t.amountUsd, 0);
    return { totalDebtUsd, totalDebtLbp, debtorCount, totalPaidUsd };
  }, [customers, debtTransactions, settings.exchangeRate, settings.lbpRounding]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...customers]
      .filter((c) => {
        if (filter === 'owing' && c.balanceUsd <= 0.004) return false;
        if (filter === 'settled' && c.balanceUsd > 0.004) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (b.balanceUsd !== a.balanceUsd) return b.balanceUsd - a.balanceUsd;
        return b.updatedAt - a.updatedAt;
      });
  }, [customers, search, filter]);

  const customerTxs = useMemo(() => {
    if (!selectedCustomer) return [];
    return debtTransactions
      .filter((t) => t.customerId === selectedCustomer.id)
      .sort((a, b) => b.createdAt - a.createdAt);
  }, [debtTransactions, selectedCustomer]);

  const customerTotals = useMemo(() => {
    let debts = 0;
    let payments = 0;
    for (const tx of customerTxs) {
      if (tx.type === 'debt') debts += tx.amountUsd;
      else payments += tx.amountUsd;
    }
    return { debts, payments };
  }, [customerTxs]);

  // Live automatic calculation for partial payment / manual debt
  const rawInputAmount = Math.max(0, Number(amountStr.replace(/,/g, '')) || 0);
  const inputUsd =
    currency === 'USD'
      ? rawInputAmount
      : toUsd(rawInputAmount, 'LBP', settings.exchangeRate);
  const inputLbp =
    currency === 'LBP'
      ? Math.round(rawInputAmount)
      : roundLbp(toLbp(rawInputAmount, 'USD', settings.exchangeRate), settings.lbpRounding);

  const currentBalanceUsd = selectedCustomer?.balanceUsd || 0;
  const currentBalanceLbp = roundLbp(
    toLbp(currentBalanceUsd, 'USD', settings.exchangeRate),
    settings.lbpRounding
  );
  const projectedBalanceUsd =
    entryMode === 'payment'
      ? Math.max(0, currentBalanceUsd - inputUsd)
      : currentBalanceUsd + inputUsd;
  const cleanProjectedUsd = Math.abs(projectedBalanceUsd) < 0.005 ? 0 : projectedBalanceUsd;
  const projectedBalanceLbp = roundLbp(
    toLbp(cleanProjectedUsd, 'USD', settings.exchangeRate),
    settings.lbpRounding
  );
  const isOverpayment = entryMode === 'payment' && inputUsd > currentBalanceUsd + 0.009;

  const handleOpenCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setEntryMode('payment');
    setAmountStr('');
    setEntryNote('');
    setEntryError('');
    setConfirmDelete(false);
  };

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName) {
      setAddError(isAr ? 'يرجى إدخال اسم الزبون.' : 'Please enter customer name.');
      return;
    }
    await onAddCustomer({
      name: cleanName,
      phone: newPhone.trim() || undefined,
      notes: newNotes.trim() || undefined,
    });
    setNewName('');
    setNewPhone('');
    setNewNotes('');
    setAddError('');
    setAddModalOpen(false);
  };

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    setEntryError('');

    if (rawInputAmount <= 0) {
      setEntryError(
        isAr ? 'يرجى إدخال مبلغ أكبر من صفر.' : 'Please enter an amount greater than zero.'
      );
      return;
    }

    if (isOverpayment) {
      setEntryError(
        isAr
          ? `المبلغ أكبر من الرصيد المستحق (${formatUsd(currentBalanceUsd)}).`
          : `Amount exceeds current balance (${formatUsd(currentBalanceUsd)}).`
      );
      return;
    }

    setSavingEntry(true);
    try {
      await onRecordEntry(selectedCustomer.id, entryMode, {
        amountUsd: inputUsd,
        amountLbp: inputLbp,
        inputAmount: rawInputAmount,
        inputCurrency: currency,
        note: entryNote.trim() || undefined,
      });
      setAmountStr('');
      setEntryNote('');
    } finally {
      setSavingEntry(false);
    }
  };

  const handleSetFullBalance = () => {
    if (!selectedCustomer) return;
    if (currency === 'USD') {
      setAmountStr(currentBalanceUsd.toFixed(2));
    } else {
      setAmountStr(String(currentBalanceLbp));
    }
    setEntryError('');
  };

  const handleSetHalfBalance = () => {
    if (!selectedCustomer) return;
    if (currency === 'USD') {
      setAmountStr((currentBalanceUsd / 2).toFixed(2));
    } else {
      setAmountStr(String(roundLbp(currentBalanceLbp / 2, settings.lbpRounding)));
    }
    setEntryError('');
  };

  // --- Customer Statement Drill-Down Page ---
  if (selectedCustomer) {
    return (
      <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-5">
        {/* Back & Customer Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedCustomerId(null);
                setConfirmDelete(false);
              }}
              className="mt-0.5 flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              {isAr ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
              <span>{isAr ? 'العودة لقائمة الزبائن' : 'Back to Customers'}</span>
            </button>

            <div>
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                {selectedCustomer.name}
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedCustomer.phone && (
                  <span className="font-mono" dir="ltr">
                    {selectedCustomer.phone}
                  </span>
                )}
                {selectedCustomer.notes && <span>{selectedCustomer.notes}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#121A24] px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isAr ? 'حذف الزبون' : 'Delete Customer'}</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-2.5 py-1.5">
                <span className="text-xs font-semibold text-red-700 dark:text-red-300">
                  {isAr ? 'تأكيد الحذف؟' : 'Confirm delete?'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void onDeleteCustomer(selectedCustomer.id);
                    setSelectedCustomerId(null);
                    setConfirmDelete(false);
                  }}
                  className="rounded bg-red-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700 cursor-pointer"
                >
                  {isAr ? 'نعم' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded px-2 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Balance Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div
            className={`rounded-xl border p-4 ${
              currentBalanceUsd > 0
                ? 'border-amber-500/40 bg-amber-50/70 dark:bg-amber-950/20'
                : 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/20'
            }`}
          >
            <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
              {isAr ? 'الرصيد المتبقي الحالي' : 'Current Remaining Balance'}
            </div>
            <div
              className={`mt-1 font-mono text-3xl font-bold tabular-nums ${
                currentBalanceUsd > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
              dir="ltr"
            >
              {formatUsd(currentBalanceUsd)}
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
              {formatLbp(currentBalanceLbp, settings.lbpRounding, lang)}
            </div>
            {currentBalanceUsd === 0 && (
              <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{isAr ? 'الحساب مسدد بالكامل' : 'Account fully settled'}</span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الديون المسجلة' : 'Total Debts Recorded'}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums" dir="ltr">
              {formatUsd(customerTotals.debts)}
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatLbp(
                roundLbp(toLbp(customerTotals.debts, 'USD', settings.exchangeRate), settings.lbpRounding),
                settings.lbpRounding,
                lang
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {isAr ? 'إجمالي الدفعات المسددة' : 'Total Payments Received'}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
              {formatUsd(customerTotals.payments)}
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {formatLbp(
                roundLbp(toLbp(customerTotals.payments, 'USD', settings.exchangeRate), settings.lbpRounding),
                settings.lbpRounding,
                lang
              )}
            </div>
          </div>
        </div>

        {/* Partial Payment / Manual Debt Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={(e) => void handleSubmitEntry(e)}
            className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4 h-fit"
          >
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => {
                  setEntryMode('payment');
                  setEntryError('');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-bold transition-colors cursor-pointer ${
                  entryMode === 'payment'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <MinusCircle className="h-3.5 w-3.5" />
                <span>{isAr ? 'تنزيل دفعة' : 'Subtract Payment'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEntryMode('debt');
                  setEntryError('');
                }}
                className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-bold transition-colors cursor-pointer ${
                  entryMode === 'debt'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>{isAr ? 'إضافة دين' : 'Add Debt'}</span>
              </button>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {entryMode === 'payment'
                    ? isAr
                      ? 'المبلغ المدفوع من الزبون'
                      : 'Amount Paid by Customer'
                    : isAr
                    ? 'قيمة الدين المضاف'
                    : 'Debt Amount to Add'}
                </label>
                <div className="flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 p-0.5">
                  {(['USD', 'LBP'] as Currency[]).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      onClick={() => {
                        setCurrency(cur);
                        setAmountStr('');
                        setEntryError('');
                      }}
                      className={`rounded px-2.5 py-0.5 text-[11px] font-bold cursor-pointer ${
                        currency === cur
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
              </div>

              <input
                type="number"
                min="0"
                step="any"
                value={amountStr}
                onChange={(e) => {
                  setAmountStr(e.target.value);
                  setEntryError('');
                }}
                placeholder={currency === 'USD' ? '0.00' : '0'}
                dir="ltr"
                className="w-full rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-3 font-mono text-2xl font-bold text-center text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400 tabular-nums"
              />

              {entryMode === 'payment' && currentBalanceUsd > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={handleSetHalfBalance}
                    className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-600/60 cursor-pointer whitespace-nowrap"
                  >
                    {isAr ? 'نصف الحساب' : 'Half'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSetFullBalance}
                    className="flex-1 rounded-lg border border-teal-600/40 bg-teal-50 dark:bg-teal-950/30 px-2 py-1 text-[11px] font-bold text-teal-800 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950/50 cursor-pointer whitespace-nowrap"
                  >
                    {isAr ? 'تسديد كامل' : 'Full Balance'}
                  </button>
                  {(currency === 'USD' ? [5, 10, 20] : [100000, 500000, 1000000]).map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setAmountStr(String(val));
                        setEntryError('');
                      }}
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:border-teal-600/60 cursor-pointer tabular-nums"
                      dir="ltr"
                    >
                      {currency === 'USD' ? `$${val}` : val >= 1000000 ? '1M' : `${val / 1000}K`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                {isAr ? 'ملاحظة (اختياري)' : 'Note (optional)'}
              </label>
              <input
                type="text"
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                placeholder={
                  entryMode === 'payment'
                    ? isAr
                      ? 'مثال: دفعة نقدية جزئية'
                      : 'e.g. Partial cash payment'
                    : isAr
                    ? 'مثال: دين قديم أو حساب إضافي'
                    : 'e.g. Previous balance'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            {/* Automatic Live Result Calculation */}
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900/60 p-3.5 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>{isAr ? 'الرصيد الحالي:' : 'Current balance:'}</span>
                <span className="font-mono font-semibold" dir="ltr">
                  {formatUsd(currentBalanceUsd)}
                </span>
              </div>
              <div
                className={`flex justify-between font-semibold ${
                  entryMode === 'payment'
                    ? 'text-teal-700 dark:text-teal-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                <span>
                  {entryMode === 'payment'
                    ? isAr
                      ? '− الدفعة المدفوعة:'
                      : '− Payment:'
                    : isAr
                    ? '+ الدين المضاف:'
                    : '+ Added debt:'}
                </span>
                <span className="font-mono" dir="ltr">
                  {entryMode === 'payment' ? '−' : '+'}
                  {formatUsd(inputUsd)}{' '}
                  <span className="text-[11px] font-normal opacity-80">
                    ({formatLbp(inputLbp, settings.lbpRounding, lang)})
                  </span>
                </span>
              </div>
              <div className="flex justify-between items-baseline border-t border-slate-200 dark:border-slate-700 pt-2 text-sm font-bold">
                <span className="text-slate-900 dark:text-slate-100">
                  {isAr ? '= النتيجة (المتبقي تلقائياً):' : '= Remaining balance:'}
                </span>
                <span className="text-end">
                  <span
                    className={`font-mono text-base ${
                      isOverpayment
                        ? 'text-red-600 dark:text-red-400'
                        : cleanProjectedUsd === 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                    dir="ltr"
                  >
                    {isOverpayment ? '—' : formatUsd(cleanProjectedUsd)}
                  </span>
                  {!isOverpayment && (
                    <span className="block font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {formatLbp(projectedBalanceLbp, settings.lbpRounding, lang)}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {entryError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{entryError}</p>
            )}

            <button
              type="submit"
              disabled={savingEntry || rawInputAmount <= 0 || isOverpayment || (entryMode === 'payment' && currentBalanceUsd === 0)}
              className={`w-full flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white transition-colors cursor-pointer disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed ${
                entryMode === 'payment'
                  ? 'bg-teal-700 hover:bg-teal-800'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {entryMode === 'payment' ? (
                <Banknote className="h-4 w-4" />
              ) : (
                <PlusCircle className="h-4 w-4" />
              )}
              <span>
                {savingEntry
                  ? isAr
                    ? 'جاري الحفظ...'
                    : 'Saving...'
                  : entryMode === 'payment'
                  ? isAr
                    ? 'خصم الدفعة وتحديث الرصيد'
                    : 'Subtract Payment & Update'
                  : isAr
                  ? 'إضافة الدين للحساب'
                  : 'Add Debt to Account'}
              </span>
            </button>
          </form>

          {/* Customer Account Statement (Transactions Ledger) */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'كشف حساب الزبون' : 'Account Statement'}
              </h2>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {customerTxs.length} {isAr ? 'حركة' : 'entries'}
              </span>
            </div>

            {customerTxs.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-14 px-6 text-center">
                <BookOpenCheck className="h-9 w-9 text-slate-300 dark:text-slate-700 mb-2" />
                <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  {isAr ? 'لا توجد حركات مسجلة لهذا الزبون بعد.' : 'No transactions recorded yet.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-start border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4 font-semibold text-start">
                        {isAr ? 'التاريخ' : 'Date'}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-start">
                        {isAr ? 'النوع' : 'Type'}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-start">
                        {isAr ? 'البيان' : 'Details'}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-end">
                        {isAr ? 'المبلغ' : 'Amount'}
                      </th>
                      <th className="py-2.5 px-4 font-semibold text-end">
                        {isAr ? 'الرصيد بعد' : 'Balance After'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {customerTxs.map((tx) => {
                      const isPay = tx.type === 'payment';
                      return (
                        <tr
                          key={tx.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                        >
                          <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-400 tabular-nums">
                            {formatDateTime(tx.createdAt, lang)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                isPay
                                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              {isPay
                                ? isAr
                                  ? 'دفعة مسددة'
                                  : 'Payment'
                                : isAr
                                ? 'دين'
                                : 'Debt'}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                            {tx.invoiceNumber && (
                              <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100 me-1.5" dir="ltr">
                                {tx.invoiceNumber}
                              </span>
                            )}
                            <span>{tx.note || (tx.invoiceNumber ? (isAr ? 'فاتورة بيع بالدين' : 'Credit invoice') : isPay ? (isAr ? 'دفعة على الحساب' : 'Account payment') : (isAr ? 'دين يدوي' : 'Manual debt'))}</span>
                          </td>
                          <td className="py-3 px-3 text-end whitespace-nowrap tabular-nums">
                            <div
                              className={`font-mono font-bold ${
                                isPay
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                              dir="ltr"
                            >
                              {isPay ? '−' : '+'}
                              {formatUsd(tx.amountUsd)}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {formatLbp(tx.amountLbp, 1, lang)}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-end whitespace-nowrap tabular-nums">
                            <div className="font-mono font-bold text-slate-900 dark:text-slate-100" dir="ltr">
                              {formatUsd(tx.balanceAfterUsd)}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                              {formatLbp(
                                roundLbp(
                                  toLbp(tx.balanceAfterUsd, 'USD', settings.exchangeRate),
                                  settings.lbpRounding
                                ),
                                settings.lbpRounding,
                                lang
                              )}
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
        </div>
      </div>
    );
  }

  // --- Main Customers & Debts List Page ---
  return (
    <div className="p-4 lg:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {isAr ? 'دفتر الديون والزبائن' : 'Customer Debts Ledger'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAr
              ? 'اضغط على اسم أي زبون لعرض كشف حسابه وتسجيل دفعات جزئية مع تحديث الرصيد تلقائياً.'
              : 'Select any customer to view their statement and subtract partial payments automatically.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAddError('');
            setAddModalOpen(true);
          }}
          className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
        >
          <UserPlus className="h-4 w-4" />
          <span>{isAr ? 'إضافة زبون جديد' : 'Add Customer'}</span>
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-xl border border-amber-500/35 bg-white dark:bg-[#121A24] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي الديون المستحقة' : 'Total Outstanding Debt'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums" dir="ltr">
            {formatUsd(summary.totalDebtUsd)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(summary.totalDebtLbp, settings.lbpRounding, lang)}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'عدد الزبائن عليهم دين' : 'Customers With Balance'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {summary.debtorCount}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isAr ? `من أصل ${customers.length} زبون مسجل` : `of ${customers.length} total customers`}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {isAr ? 'إجمالي الدفعات المحصّلة' : 'Total Payments Collected'}
          </div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums" dir="ltr">
            {formatUsd(summary.totalPaidUsd)}
          </div>
          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatLbp(
              roundLbp(toLbp(summary.totalPaidUsd, 'USD', settings.exchangeRate), settings.lbpRounding),
              settings.lbpRounding,
              lang
            )}
          </div>
        </div>
      </div>

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isAr ? 'ابحث باسم الزبون أو رقم الهاتف...' : 'Search by name or phone...'}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] py-2 ps-9 pe-3 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
          />
        </div>

        <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-0.5 text-xs font-semibold">
          {(
            [
              { id: 'all', label: isAr ? 'الكل' : 'All' },
              { id: 'owing', label: isAr ? 'عليهم رصيد' : 'With Debt' },
              { id: 'settled', label: isAr ? 'مسددين' : 'Settled' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-md px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Customers Table / Empty State */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2">
            <Users className="h-10 w-10 text-slate-300 dark:text-slate-700 mx-auto" />
            <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
              {customers.length === 0
                ? isAr
                  ? 'لا يوجد زبائن في دفتر الديون بعد'
                  : 'No customers in debts ledger yet'
                : isAr
                ? 'لا توجد نتائج مطابقة للبحث أو التصفية'
                : 'No matching customers found'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {isAr
                ? 'أضف أول زبون من هنا أو اختر زر «دفع بالدين» من صفحة البيع لتسجيل فاتورة مباشرة.'
                : 'Add your first customer here or use the Credit/Debt button on the POS page.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-semibold text-start">
                    {isAr ? 'اسم الزبون' : 'Customer Name'}
                  </th>
                  <th className="py-3 px-4 font-semibold text-start">
                    {isAr ? 'الهاتف' : 'Phone'}
                  </th>
                  <th className="py-3 px-4 font-semibold text-end">
                    {isAr ? 'الرصيد ($)' : 'Balance ($)'}
                  </th>
                  <th className="py-3 px-4 font-semibold text-end">
                    {isAr ? 'الرصيد (ل.ل)' : 'Balance (LBP)'}
                  </th>
                  <th className="py-3 px-4 font-semibold text-center">
                    {isAr ? 'الحالة' : 'Status'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCustomers.map((customer) => {
                  const owing = customer.balanceUsd > 0.004;
                  const balLbp = roundLbp(
                    toLbp(customer.balanceUsd, 'USD', settings.exchangeRate),
                    settings.lbpRounding
                  );
                  return (
                    <tr
                      key={customer.id}
                      onClick={() => handleOpenCustomer(customer.id)}
                      className="hover:bg-teal-50/50 dark:hover:bg-teal-950/20 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {customer.name}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-500 dark:text-slate-400" dir="ltr">
                        {customer.phone || '—'}
                      </td>
                      <td
                        className={`py-3.5 px-4 text-end font-mono font-bold tabular-nums ${
                          owing
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                        dir="ltr"
                      >
                        {formatUsd(customer.balanceUsd)}
                      </td>
                      <td className="py-3.5 px-4 text-end font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        {formatLbp(balLbp, settings.lbpRounding, lang)}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span
                          className={`inline-flex rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                            owing
                              ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                          }`}
                        >
                          {owing ? (isAr ? 'مستحق' : 'Owing') : isAr ? 'مسدد' : 'Settled'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Customer Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={(e) => void handleCreateCustomer(e)}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {isAr ? 'إضافة زبون جديد' : 'Add New Customer'}
              </h2>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={isAr ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'اسم الزبون *' : 'Customer Name *'}
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    setAddError('');
                  }}
                  placeholder={isAr ? 'مثال: أبو محمد / خالد حسن' : 'e.g. Khaled Hassan'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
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
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? 'ملاحظات (اختياري)' : 'Notes (optional)'}
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder={isAr ? 'عنوان أو تفاصيل إضافية...' : 'Address or notes...'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>
              {addError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{addError}</p>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 dark:border-slate-800 px-5 py-3.5 bg-slate-50/70 dark:bg-[#0E151D]">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 cursor-pointer"
              >
                {isAr ? 'حفظ الزبون' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
