import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, Monitor, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types';
import { STRINGS } from '../i18n/translations';

type PlatformTab = 'windows' | 'android' | 'ios';

interface PWAInstallButtonProps {
  language?: Language;
  showLabel?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language = 'ar',
  showLabel = false,
}) => {
  const t = STRINGS[language];
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [tab, setTab] = useState<PlatformTab>('windows');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isIOS) setTab('ios');
    else if (/android/i.test(navigator.userAgent)) setTab('android');
    else setTab('windows');
  }, [isIOS]);

  useEffect(() => {
    if (!showGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGuide]);

  if (isInstalled) return null;

  const appUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}${window.location.search}`
      : '';

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(appUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center gap-1.5 rounded-lg border border-teal-600/35 bg-teal-600/10 px-2.5 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-600/20 dark:border-teal-400/35 dark:bg-teal-400/15 dark:text-teal-300 dark:hover:bg-teal-400/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        title={t.installApp}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span className={showLabel ? 'inline' : 'hidden xl:inline'}>
          {showLabel ? (language === 'ar' ? 'تثبيت' : 'Install') : t.installApp}
        </span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Download className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {language === 'ar'
                    ? 'تثبيت رصيد POS كبرنامج مستقل'
                    : 'Install Raseed POS as a standalone app'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={t.close}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                <button
                  type="button"
                  onClick={() => setTab('windows')}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'windows'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Monitor className="h-3.5 w-3.5" />
                  <span>Windows</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('android')}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'android'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Android</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('ios')}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'ios'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>iPhone</span>
                </button>
              </div>

              {tab === 'windows' && (
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-decimal ps-5">
                  {language === 'ar' ? (
                    <>
                      <li>افتح رابط التطبيق مباشرة في متصفح <strong>Google Chrome</strong> أو <strong>Microsoft Edge</strong>.</li>
                      <li>اضغط أيقونة <strong>تثبيت التطبيق (Install)</strong> في شريط العنوان، أو من القائمة اختر <strong>تثبيت رصيد POS</strong>.</li>
                      <li>سيظهر البرنامج كأيقونة مستقلة على <strong>سطح المكتب</strong> ويعمل بدون إنترنت.</li>
                    </>
                  ) : (
                    <>
                      <li>Open the app URL directly in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.</li>
                      <li>Click the <strong>Install</strong> icon in the address bar or choose <strong>Install Raseed POS</strong> from the menu.</li>
                      <li>It launches as a standalone desktop app and works offline.</li>
                    </>
                  )}
                </ol>
              )}

              {tab === 'android' && (
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-decimal ps-5">
                  {language === 'ar' ? (
                    <>
                      <li>افتح رابط التطبيق في متصفح <strong>Chrome</strong> على هاتفك.</li>
                      <li>اضغط على قائمة النقاط الثلاث <strong>(⋮)</strong> أعلى المتصفح.</li>
                      <li>اختر <strong>تثبيت التطبيق (Install app)</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</li>
                    </>
                  ) : (
                    <>
                      <li>Open the app URL in <strong>Chrome</strong> on Android.</li>
                      <li>Tap the menu button <strong>(⋮)</strong>.</li>
                      <li>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
                    </>
                  )}
                </ol>
              )}

              {tab === 'ios' && (
                <ol className="space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed list-decimal ps-5">
                  {language === 'ar' ? (
                    <>
                      <li>افتح رابط التطبيق في متصفح <strong>Safari</strong>.</li>
                      <li>اضغط زر <strong>مشاركة (Share)</strong>.</li>
                      <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
                    </>
                  ) : (
                    <>
                      <li>Open the app URL in <strong>Safari</strong>.</li>
                      <li>Tap the <strong>Share</strong> button.</li>
                      <li>Select <strong>Add to Home Screen</strong>.</li>
                    </>
                  )}
                </ol>
              )}

              {appUrl && (
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {language === 'ar' ? 'رابط التطبيق المباشر:' : 'Direct app link:'}
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2">
                    <span className="flex-1 truncate font-mono text-[11px] text-slate-700 dark:text-slate-300" dir="ltr">
                      {appUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="flex items-center gap-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
                    >
                      {copied ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>
                        {copied ? (language === 'ar' ? 'تم النسخ' : 'Copied') : language === 'ar' ? 'نسخ' : 'Copy'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors cursor-pointer"
              >
                {language === 'ar' ? 'حسناً' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
