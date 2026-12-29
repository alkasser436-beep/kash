import React, { useRef, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  ScanLine,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AppSettings, Language, PaperSize, PendingScan } from '../types';
import { STRINGS } from '../i18n/translations';
import { formatDateTime } from '../utils/currency';

interface SettingsViewProps {
  settings: AppSettings;
  pendingScans: PendingScan[];
  productCount: number;
  saleCount: number;
  isOnline: boolean;
  onSaveSettings: (next: AppSettings) => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onExportExcel: () => void;
  onImportExcel: (file: File) => void;
  onAnalyzePendingScan: (scan: PendingScan) => void;
  onDeletePendingScan: (id: string) => void;
  onResetAllData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  pendingScans,
  productCount,
  saleCount,
  isOnline,
  onSaveSettings,
  onExportJson,
  onImportJson,
  onExportExcel,
  onImportExcel,
  onAnalyzePendingScan,
  onDeletePendingScan,
  onResetAllData,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [savedFlag, setSavedFlag] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSettings({
      ...draft,
      exchangeRate: Math.max(1, Math.round(Number(draft.exchangeRate) || 89500)),
      lowStockThreshold: Math.max(1, Math.round(Number(draft.lowStockThreshold) || 5)),
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2200);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div>
        <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
          {t.settingsTitle}
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {lang === 'ar'
            ? `تُحفظ جميع بياناتك محلياً على هذا الجهاز (${productCount} منتج · ${saleCount} فاتورة).`
            : `All data is stored locally on this device (${productCount} products · ${saleCount} invoices).`}
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-5"
      >
        <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-3">
          {t.storeSection}
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.storeNameLabel}
            </label>
            <input
              type="text"
              value={draft.storeName}
              onChange={(e) => setDraft({ ...draft, storeName: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {lang === 'ar' ? 'لغة الواجهة والفواتير' : 'Interface & Receipt Language'}
            </label>
            <select
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value as Language })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.phoneLabel}
            </label>
            <input
              type="text"
              value={draft.storePhone}
              onChange={(e) => setDraft({ ...draft, storePhone: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
              dir="ltr"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.addressLabel}
            </label>
            <input
              type="text"
              value={draft.storeAddress}
              onChange={(e) => setDraft({ ...draft, storeAddress: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.footerLabel}
            </label>
            <input
              type="text"
              value={draft.receiptFooter}
              onChange={(e) => setDraft({ ...draft, receiptFooter: e.target.value })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.dailyRateInput}
            </label>
            <input
              type="number"
              min="1"
              step="100"
              value={draft.exchangeRate}
              onChange={(e) => setDraft({ ...draft, exchangeRate: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.paperSizeLabel}
            </label>
            <select
              value={draft.paperSize}
              onChange={(e) => setDraft({ ...draft, paperSize: e.target.value as PaperSize })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            >
              <option value="80mm">Thermal 80mm</option>
              <option value="58mm">Thermal 58mm</option>
              <option value="A5">A5</option>
              <option value="A4">A4</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.roundingLabel}
            </label>
            <select
              value={draft.lbpRounding}
              onChange={(e) => setDraft({ ...draft, lbpRounding: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
            >
              <option value={1000}>1,000 LBP</option>
              <option value={500}>500 LBP</option>
              <option value={0}>{lang === 'ar' ? 'بدون تقريب' : 'No rounding'}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t.lowStockInput}
            </label>
            <input
              type="number"
              min="1"
              max="100"
              value={draft.lowStockThreshold}
              onChange={(e) => setDraft({ ...draft, lowStockThreshold: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
              dir="ltr"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-2">
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.soundEnabled}
              onChange={(e) => setDraft({ ...draft, soundEnabled: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span>{t.soundToggleLabel}</span>
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoPrintOnSale}
              onChange={(e) => setDraft({ ...draft, autoPrintOnSale: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span>{t.autoPrintLabel}</span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
          {savedFlag && (
            <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              {t.savedOk}
            </span>
          )}
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
          >
            {t.saveSettings}
          </button>
        </div>
      </form>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <DatabaseBackup className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {t.backupTitle}
          </h2>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {t.backupDesc}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onExportJson}
            className="flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-sm font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{t.exportJson}</span>
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            <span>{t.restoreJson}</span>
          </button>

          <button
            type="button"
            onClick={onExportExcel}
            className="flex items-center justify-center gap-2 rounded-lg border border-emerald-700/30 bg-emerald-600/10 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>{t.exportExcelFull}</span>
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Upload className="h-4 w-4" />
            <span>{t.importExcel}</span>
          </button>
        </div>

        <input
          ref={jsonInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportJson(file);
            e.target.value = '';
          }}
        />
        <input
          ref={excelInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onImportExcel(file);
            e.target.value = '';
          }}
        />
      </div>

      {/* Pending Offline AI Vision Queue */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <ScanLine className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.pendingQueueTitle} ({pendingScans.length})
            </h2>
          </div>
        </div>

        {pendingScans.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t.pendingQueueEmpty}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pendingScans.map((scan) => (
              <div
                key={scan.id}
                className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 p-2.5"
              >
                <img
                  src={scan.imageBase64}
                  alt={scan.note || 'Pending scan'}
                  className="h-16 w-16 rounded-md object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {scan.note || (lang === 'ar' ? 'منتج غير محلل' : 'Unscanned item')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatDateTime(scan.createdAt, lang)}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!isOnline}
                      onClick={() => onAnalyzePendingScan(scan)}
                      className="rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800 disabled:opacity-40 cursor-pointer"
                    >
                      {t.analyzeAndAdd}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePendingScan(scan.id)}
                      className="rounded p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      aria-label={t.delete}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#121A24] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">
            {t.dangerTitle}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {t.dangerDesc}
          </p>
        </div>

        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="rounded-lg border border-red-300 dark:border-red-800 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
          >
            {t.clearAllBtn}
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                onResetAllData();
              }}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
            >
              {t.confirmClearBtn}
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              {t.cancel}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
