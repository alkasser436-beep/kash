import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WifiOff, X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AppView,
  type BarcodeStatus,
  type CartItem,
  type CatalogProductSummary,
  type Currency,
  type Customer,
  type DebtTransaction,
  type LabelSettings,
  type PaperSize,
  type PendingScan,
  type PriceHistoryEntry,
  type Product,
  type SaleItem,
  type SaleRecord,
  type SyncPresence,
  type SyncProductPayload,
  type UnitType,
} from './types';
import { getInitialLanguage, persistLanguage, STRINGS } from './i18n/translations';
import {
  clearAllDataAndReset,
  deleteCustomerAndTransactions,
  deletePendingScan,
  deleteProductById,
  initializeDbAndLoad,
  mergeImportedProducts,
  recordDebtEntryAtomic,
  recordDebtSaleAtomic,
  recordSaleAtomic,
  replaceAllData,
  saveCustomer,
  savePendingScan,
  saveProduct,
  saveSettings,
} from './db/indexedDb';
import { useBarcodeScanner } from './hooks/useBarcodeScanner';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { isNativePlatform } from './utils/apiBase';
import { formatLbp, formatUsd, getDualPrices, roundLbp, toLbp, toUsd } from './utils/currency';
import {
  formatWeight,
  generateUniquePlu,
  normalizePluCode,
  parseWeightBarcode,
  roundQty3,
} from './utils/barcode';
import { exportExcelBackup, exportJsonBackup, parseExcelProducts, parseJsonBackup } from './utils/backup';
import { playMobileArrival, playSaleComplete, playScanError, playScanSuccess } from './utils/sound';
import { TopBar } from './components/TopBar';
import { HomeView } from './components/HomeView';
import { PosView } from './components/PosView';
import { DebtsView } from './components/DebtsView';
import { InventoryView } from './components/InventoryView';
import { ScaleView } from './components/ScaleView';
import { BarcodeLabelsView } from './components/BarcodeLabelsView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { ProductModal } from './components/ProductModal';
import { ReceiptModal } from './components/ReceiptModal';
import { PairMobileModal } from './components/PairMobileModal';
import { MobileScannerView } from './components/MobileScannerView';

const SYNC_ROOM_KEY = 'raseed_sync_room';
const PROCESSED_EVENTS_KEY = 'raseed_processed_mobile_events';

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'RS';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function getOrCreateDesktopRoom(): string {
  try {
    const saved = localStorage.getItem(SYNC_ROOM_KEY);
    if (saved && /^[A-Z0-9]{4,20}$/.test(saved)) return saved;
    const fresh = generateRoomCode();
    localStorage.setItem(SYNC_ROOM_KEY, fresh);
    return fresh;
  } catch {
    return generateRoomCode();
  }
}

function loadProcessedEventIds(): Set<string> {
  try {
    const raw = localStorage.getItem(PROCESSED_EVENTS_KEY);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    return new Set(Array.isArray(arr) ? arr.slice(-300) : []);
  } catch {
    return new Set();
  }
}

function saveProcessedEventIds(set: Set<string>) {
  try {
    localStorage.setItem(PROCESSED_EVENTS_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    // Ignore quota errors
  }
}

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [loaded, setLoaded] = useState(false);
  const [activeView, setActiveView] = useState<AppView>('home');
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    language: getInitialLanguage(),
  }));
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [debtTransactions, setDebtTransactions] = useState<DebtTransaction[]>([]);
  const [pendingScans, setPendingScans] = useState<PendingScan[]>([]);

  // POS Cart state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCartIndex, setSelectedCartIndex] = useState<number | null>(null);
  const [completeTriggerCount, setCompleteTriggerCount] = useState(0);

  // Modals state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productPrefill, setProductPrefill] = useState<{ barcode?: string; name?: string } | null>(null);
  const [modalOpenVision, setModalOpenVision] = useState(false);
  const [modalPendingScan, setModalPendingScan] = useState<PendingScan | null>(null);
  const [modalInitialUnitType, setModalInitialUnitType] = useState<UnitType>('piece');

  const [receiptSale, setReceiptSale] = useState<SaleRecord | null>(null);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [labelTargetProductId, setLabelTargetProductId] = useState<string | null>(null);
  const [scaleTargetProductId, setScaleTargetProductId] = useState<string | null>(null);

  // Separate Mobile <-> Desktop Mode & Real-Time Sync State
  const initialParams = useMemo(() => {
    if (typeof window === 'undefined') return { mobile: false, explicitMode: false, room: '' };
    const sp = new URLSearchParams(window.location.search);
    const mode = sp.get('mode');
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const isMobileDevice = /android|iphone|ipad|ipod/i.test(window.navigator.userAgent || '');
    return {
      mobile: mode === 'mobile' || (!mode && isStandalone && isMobileDevice),
      explicitMode: Boolean(mode),
      room: (sp.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
    };
  }, []);

  const [isMobileMode, setIsMobileMode] = useState<boolean>(
    () => initialParams.mobile || isNativePlatform()
  );
  const [roomId, setRoomId] = useState<string>(() =>
    initialParams.room.length >= 4 ? initialParams.room : getOrCreateDesktopRoom()
  );
  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [syncConnected, setSyncConnected] = useState(false);
  const [syncPresence, setSyncPresence] = useState<SyncPresence>({ desktopCount: 1, mobileCount: 0 });
  const [mobileReceivedCount, setMobileReceivedCount] = useState(0);
  const processedEventsRef = useRef<Set<string>>(loadProcessedEventIds());
  const productsRef = useRef<Product[]>([]);
  productsRef.current = products;

  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback(
    (
      message: string,
      tone: 'info' | 'success' | 'error' = 'info',
      action?: { label: string; onClick: () => void }
    ) => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      setToast({
        id: Date.now(),
        message,
        tone,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, action ? 6000 : 3200);
    },
    []
  );

  // Initial IndexedDB Load
  useEffect(() => {
    initializeDbAndLoad()
      .then((data) => {
        setProducts(data.products);
        setSales(data.sales);
        setCustomers(data.customers);
        setDebtTransactions(data.debtTransactions);
        setSettings(data.settings);
        setPendingScans(data.pendingScans);
        setLoaded(true);
      })
      .catch((err) => {
        console.error('IndexedDB load failed:', err);
        setLoaded(true);
      });
  }, []);

  const lang = settings.language || 'ar';
  const t = STRINGS[lang];

  // Sync Tailwind dark class AND dynamic RTL/LTR direction on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    persistLanguage(lang);
  }, [lang]);

  // Process incoming product pushed from paired Mobile Scanner (idempotent!)
  const ingestMobileProduct = useCallback(
    async (incoming: SyncProductPayload) => {
      if (processedEventsRef.current.has(incoming.clientEventId)) {
        return false;
      }
      processedEventsRef.current.add(incoming.clientEventId);
      saveProcessedEventIds(processedEventsRef.current);

      const now = Date.now();
      const existing =
        (incoming.matchedProductId
          ? productsRef.current.find((p) => p.id === incoming.matchedProductId)
          : undefined) ||
        (incoming.barcode
          ? productsRef.current.find((p) => p.barcode && p.barcode === incoming.barcode)
          : undefined);

      const addedQty = Math.max(0, incoming.stock || 0);
      let priceUpdated = false;
      let savedProd: Product;

      if (existing) {
        const shouldKeep = incoming.keepPricing === true;
        const nextCostPrice = shouldKeep
          ? existing.costPrice
          : incoming.costPrice > 0
          ? incoming.costPrice
          : existing.costPrice;
        const nextCostCurrency = shouldKeep
          ? existing.costCurrency
          : incoming.costPrice > 0
          ? incoming.costCurrency
          : existing.costCurrency;
        const nextSalePrice = shouldKeep
          ? existing.salePrice
          : incoming.salePrice > 0
          ? incoming.salePrice
          : existing.salePrice;
        const nextSaleCurrency = shouldKeep
          ? existing.saleCurrency
          : incoming.salePrice > 0
          ? incoming.saleCurrency
          : existing.saleCurrency;

        priceUpdated =
          !shouldKeep &&
          (nextCostPrice !== existing.costPrice ||
            nextCostCurrency !== existing.costCurrency ||
            nextSalePrice !== existing.salePrice ||
            nextSaleCurrency !== existing.saleCurrency);

        const nextHistory: PriceHistoryEntry[] = existing.priceHistory
          ? [...existing.priceHistory]
          : [];
        if (priceUpdated) {
          nextHistory.unshift({
            at: now,
            exchangeRate: settings.exchangeRate,
            oldCostPrice: existing.costPrice,
            oldCostCurrency: existing.costCurrency,
            newCostPrice: nextCostPrice,
            newCostCurrency: nextCostCurrency,
            oldSalePrice: existing.salePrice,
            oldSaleCurrency: existing.saleCurrency,
            newSalePrice: nextSalePrice,
            newSaleCurrency: nextSaleCurrency,
            addedStock: addedQty,
            source: 'mobile',
          });
        }

        const resolvedBarcode = existing.barcode || incoming.barcode || '';
        const resolvedStatus: BarcodeStatus =
          existing.barcodeStatus && existing.barcode
            ? existing.barcodeStatus
            : resolvedBarcode
            ? incoming.barcodeStatus || 'verified'
            : 'pending_barcode';

        savedProd = {
          ...existing,
          barcode: resolvedBarcode,
          barcodeStatus: resolvedStatus,
          name: existing.name || incoming.name,
          flavor: existing.flavor || incoming.flavor,
          size: existing.size || incoming.size,
          details: incoming.details || existing.details,
          category: incoming.category || existing.category,
          stock: existing.stock + addedQty,
          costPrice: nextCostPrice,
          costCurrency: nextCostCurrency,
          salePrice: nextSalePrice,
          saleCurrency: nextSaleCurrency,
          priceHistory: nextHistory.length > 0 ? nextHistory.slice(0, 50) : undefined,
          updatedAt: now,
        };
      } else {
        const resolvedBarcode = (incoming.barcode || '').trim();
        const resolvedStatus: BarcodeStatus = resolvedBarcode
          ? incoming.barcodeStatus === 'generated'
            ? 'generated'
            : 'verified'
          : 'pending_barcode';

        savedProd = {
          id: `mob_${now}_${Math.random().toString(36).slice(2, 6)}`,
          barcode: resolvedBarcode,
          barcodeStatus: resolvedStatus,
          name: incoming.name,
          flavor: incoming.flavor,
          size: incoming.size,
          details: incoming.details || undefined,
          category: incoming.category || 'أخرى',
          stock: addedQty,
          costPrice: Math.max(0, incoming.costPrice || 0),
          costCurrency: incoming.costCurrency,
          salePrice: incoming.salePrice,
          saleCurrency: incoming.saleCurrency,
          createdAt: now,
          updatedAt: now,
        };
      }

      await saveProduct(savedProd);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === savedProd.id);
        if (exists) return prev.map((p) => (p.id === savedProd.id ? savedProd : p));
        return [savedProd, ...prev];
      });
      setMobileReceivedCount((c) => c + 1);
      playMobileArrival(settings.soundEnabled);

      showToast(
        existing
          ? lang === 'ar'
            ? `وارد من الموبايل: تم تحديث «${savedProd.name}» (+${addedQty})${priceUpdated ? ' وتحديث التسعير' : ''}`
            : `From Mobile: updated "${savedProd.name}" (+${addedQty})${priceUpdated ? ' with new pricing' : ''}`
          : lang === 'ar'
          ? `وارد من الموبايل: تمت إضافة «${savedProd.name}» (${addedQty})`
          : `From Mobile: added "${savedProd.name}" (${addedQty})`,
        'success',
        {
          label: lang === 'ar' ? 'عرض في المخزون' : 'View Inventory',
          onClick: () => setActiveView('inventory'),
        }
      );
      return true;
    },
    [lang, settings.exchangeRate, settings.soundEnabled, showToast]
  );

  // Subscribe desktop to real-time SSE room
  useEffect(() => {
    if (!loaded || isMobileMode || !roomId || roomId.length < 4) return;

    const es = new EventSource(`/api/sync/stream?room=${encodeURIComponent(roomId)}&role=desktop`);
    es.onopen = () => setSyncConnected(true);
    es.onerror = () => setSyncConnected(false);

    const ackIds = (eventIds: string[]) => {
      if (eventIds.length === 0) return;
      void fetch('/api/sync/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: roomId, eventIds }),
      }).catch(() => {});
    };

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          presence: SyncPresence;
          pendingProducts?: SyncProductPayload[];
        };
        setSyncConnected(true);
        setSyncPresence(data.presence);
        const pending = Array.isArray(data.pendingProducts) ? data.pendingProducts : [];
        if (pending.length > 0) {
          void (async () => {
            const ids: string[] = [];
            for (const p of pending) {
              await ingestMobileProduct(p);
              ids.push(p.clientEventId);
            }
            ackIds(ids);
          })();
        }
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as SyncPresence;
        setSyncPresence(data);
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('product:incoming', (ev) => {
      try {
        const incoming = JSON.parse((ev as MessageEvent).data) as SyncProductPayload;
        void ingestMobileProduct(incoming).then(() => {
          ackIds([incoming.clientEventId]);
        });
      } catch {
        // Ignore parse error
      }
    });

    const pollOnce = () => {
      void fetch(`/api/sync/poll?room=${encodeURIComponent(roomId)}&role=desktop`, {
        cache: 'no-store',
      })
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              presence?: SyncPresence;
              pendingProducts?: SyncProductPayload[];
            } | null
          ) => {
            if (!data) return;
            setSyncConnected(true);
            if (data.presence) setSyncPresence(data.presence);
            const pending = Array.isArray(data.pendingProducts) ? data.pendingProducts : [];
            if (pending.length > 0) {
              void (async () => {
                const ids: string[] = [];
                for (const p of pending) {
                  await ingestMobileProduct(p);
                  ids.push(p.clientEventId);
                }
                ackIds(ids);
              })();
            }
          }
        )
        .catch(() => {});
    };

    pollOnce();
    const pollTimer = window.setInterval(pollOnce, 1500);

    return () => {
      window.clearInterval(pollTimer);
      es.close();
      setSyncConnected(false);
    };
  }, [loaded, isMobileMode, roomId, ingestMobileProduct]);

  // Push Desktop product catalog summary to SSE room so Mobile can match existing items instantly
  useEffect(() => {
    if (!loaded || isMobileMode || !roomId || roomId.length < 4) return;
    const timer = window.setTimeout(() => {
      const catalog: CatalogProductSummary[] = products.map((p) => ({
        id: p.id,
        barcode: p.barcode,
        name: p.name,
        flavor: p.flavor,
        size: p.size,
        category: p.category,
        stock: p.stock,
        costPrice: p.costPrice,
        costCurrency: p.costCurrency,
        salePrice: p.salePrice,
        saleCurrency: p.saleCurrency,
        unitType: p.unitType,
        pluCode: p.pluCode,
      }));
      void fetch('/api/sync/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: roomId, catalog }),
      }).catch(() => {});
    }, 100);
    return () => window.clearTimeout(timer);
  }, [loaded, isMobileMode, roomId, products]);

  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    void saveSettings(next);
  }, []);

  const toggleLanguage = useCallback(() => {
    const nextLang = (settings.language || 'ar') === 'ar' ? 'en' : 'ar';
    updateSettings({ ...settings, language: nextLang });
  }, [settings, updateSettings]);

  const openNewProductModal = useCallback(
    (opts?: {
      barcode?: string;
      name?: string;
      openVision?: boolean;
      pendingScan?: PendingScan;
      unitType?: UnitType;
    }) => {
      setEditingProduct(null);
      setProductPrefill(opts?.barcode || opts?.name ? { barcode: opts?.barcode, name: opts?.name } : null);
      setModalOpenVision(Boolean(opts?.openVision));
      setModalPendingScan(opts?.pendingScan || null);
      setModalInitialUnitType(opts?.unitType || 'piece');
      setProductModalOpen(true);
    },
    []
  );

  const addWeightedItemToCart = useCallback(
    (product: Product, weightKg: number, labelBarcode?: string) => {
      const safeWeight = roundQty3(Math.max(0.001, weightKg));
      const addedGrams = Math.round(safeWeight * 1000);
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.productId === product.id);
        if (idx >= 0) {
          const nextQty = roundQty3(prev[idx].quantity + safeWeight);
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            quantity: nextQty,
            unitType: 'weight',
            isWeightItem: true,
            weightGrams: Math.round(nextQty * 1000),
          };
          setSelectedCartIndex(idx);
          return updated;
        }
        const nextItem: CartItem = {
          productId: product.id,
          barcode: labelBarcode || product.barcode,
          name: product.name,
          flavor: product.flavor,
          size: product.size,
          quantity: safeWeight,
          maxStock: product.stock,
          unitPrice: product.salePrice,
          unitCurrency: product.saleCurrency,
          unitCost: product.costPrice,
          costCurrency: product.costCurrency,
          unitType: 'weight',
          isWeightItem: true,
          weightGrams: addedGrams,
        };
        setSelectedCartIndex(prev.length);
        return [...prev, nextItem];
      });
      playScanSuccess(settings.soundEnabled);
    },
    [settings.soundEnabled]
  );

  const addProductToCart = useCallback(
    (product: Product) => {
      if (product.unitType === 'weight') {
        addWeightedItemToCart(product, 1);
        return;
      }
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.productId === product.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            quantity: updated[idx].quantity + 1,
          };
          setSelectedCartIndex(idx);
          return updated;
        }
        const nextItem: CartItem = {
          productId: product.id,
          barcode: product.barcode,
          name: product.name,
          flavor: product.flavor,
          size: product.size,
          quantity: 1,
          maxStock: product.stock,
          unitPrice: product.salePrice,
          unitCurrency: product.saleCurrency,
          unitCost: product.costPrice,
          costCurrency: product.costCurrency,
          unitType: 'piece',
          isWeightItem: false,
        };
        setSelectedCartIndex(prev.length);
        return [...prev, nextItem];
      });
      playScanSuccess(settings.soundEnabled);
    },
    [addWeightedItemToCart, settings.soundEnabled]
  );

  const handleBarcodeScanned = useCallback(
    (barcode: string) => {
      // If product modal is open, fill barcode directly into the product modal instead!
      if (productModalOpen) return;

      // 1) Check EAN-13 variable-weight scale barcode first (prefix 20 + 5-digit PLU + 5-digit grams + check digit)
      const parsedWeight = parseWeightBarcode(barcode);
      if (parsedWeight) {
        const weightMatch = products.find(
          (p) =>
            p.unitType === 'weight' &&
            normalizePluCode(p.pluCode || '') === parsedWeight.pluCode
        );
        if (weightMatch) {
          if (activeView !== 'pos') setActiveView('pos');
          addWeightedItemToCart(weightMatch, parsedWeight.weightKg, barcode);
          const dual = getDualPrices(
            weightMatch.salePrice,
            weightMatch.saleCurrency,
            settings.exchangeRate,
            settings.lbpRounding
          );
          const exactLbp = Math.round(dual.lbp * parsedWeight.weightKg);
          showToast(
            lang === 'ar'
              ? `${weightMatch.name} — ${formatWeight(parsedWeight.weightKg, lang)} = ${formatLbp(exactLbp, 1, lang)}`
              : `${weightMatch.name} — ${formatWeight(parsedWeight.weightKg, lang)} = ${formatLbp(exactLbp, 1, lang)}`,
            'success'
          );
          return;
        }
        playScanError(settings.soundEnabled);
        showToast(
          lang === 'ar'
            ? `لم يتم العثور على مادة موزونة برمز PLU ${parsedWeight.pluCode}`
            : `No weight item found for PLU ${parsedWeight.pluCode}`,
          'error',
          {
            label: lang === 'ar' ? 'إضافة مادة للميزان' : 'Add weight item',
            onClick: () => openNewProductModal({ unitType: 'weight' }),
          }
        );
        return;
      }

      // 2) Standard piece barcode lookup
      const match = products.find((p) => p.barcode && p.barcode === barcode);
      if (match) {
        if (activeView !== 'pos') setActiveView('pos');
        addProductToCart(match);
        showToast(
          lang === 'ar'
            ? `تمت إضافة «${match.name}» إلى الفاتورة`
            : `Added "${match.name}" to invoice`,
          'success'
        );
      } else {
        playScanError(settings.soundEnabled);
        showToast(
          lang === 'ar'
            ? `الباركود ${barcode} غير مسجل في المخزون`
            : `Barcode ${barcode} not found in inventory`,
          'error',
          {
            label: lang === 'ar' ? 'إضافته كمنتج جديد' : 'Add as new product',
            onClick: () => openNewProductModal({ barcode }),
          }
        );
      }
    },
    [
      products,
      activeView,
      productModalOpen,
      addProductToCart,
      addWeightedItemToCart,
      settings.exchangeRate,
      settings.lbpRounding,
      settings.soundEnabled,
      showToast,
      openNewProductModal,
      lang,
    ]
  );

  // Global USB / Bluetooth Barcode Scanner listener (desktop mode only)
  useBarcodeScanner(
    handleBarcodeScanned,
    !isMobileMode && !productModalOpen && !debtModalOpen && !receiptSale && !deleteTarget && !pairModalOpen
  );

  const handleUpdateCartQty = useCallback((productId: string, newQty: number) => {
    if (newQty <= 0) {
      setCart((prev) => prev.filter((c) => c.productId !== productId));
      setSelectedCartIndex(null);
      return;
    }
    setCart((prev) =>
      prev.map((c) => (c.productId === productId ? { ...c, quantity: newQty } : c))
    );
  }, []);

  const handleRemoveCartItem = useCallback((productId: string) => {
    setCart((prev) => {
      const next = prev.filter((c) => c.productId !== productId);
      setSelectedCartIndex(next.length > 0 ? Math.max(0, next.length - 1) : null);
      return next;
    });
  }, []);

  // Global Desktop Keyboard Shortcuts (F1, F2, F9, Delete)
  useEffect(() => {
    if (isMobileMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setActiveView('pos');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 40);
      } else if (e.key === 'F2') {
        e.preventDefault();
        openNewProductModal();
      } else if (e.key === 'F9') {
        if (activeView === 'pos' && cart.length > 0 && !productModalOpen && !debtModalOpen && !receiptSale) {
          e.preventDefault();
          setCompleteTriggerCount((c) => c + 1);
        }
      } else if (e.key === 'Delete') {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (activeView === 'pos' && cart.length > 0 && !productModalOpen && !debtModalOpen && !receiptSale) {
          e.preventDefault();
          const idx = selectedCartIndex !== null && cart[selectedCartIndex] ? selectedCartIndex : cart.length - 1;
          const item = cart[idx];
          if (item) handleRemoveCartItem(item.productId);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, cart, selectedCartIndex, productModalOpen, debtModalOpen, receiptSale, openNewProductModal, handleRemoveCartItem, isMobileMode]);

  const handleCompleteSale = useCallback(
    async (payment: {
      paidUsd: number;
      paidLbp: number;
      changeCurrency: Currency;
      changeUsd: number;
      changeLbp: number;
    }) => {
      if (cart.length === 0) return;

      const now = Date.now();
      const seq = String(sales.length + 1).padStart(4, '0');
      const datePart = new Date(now).toISOString().slice(2, 10).replace(/-/g, '');
      const invoiceNumber = `INV-${datePart}-${seq}`;

      let totalUsd = 0;
      let totalLbp = 0;
      let profitUsd = 0;
      let itemCount = 0;

      const saleItems: SaleItem[] = cart.map((item) => {
        const saleDual = getDualPrices(
          item.unitPrice,
          item.unitCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const costDual = getDualPrices(
          item.unitCost,
          item.costCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const isWeight = item.isWeightItem || item.unitType === 'weight';
        const lineUsd = saleDual.usd * item.quantity;
        const lineLbp = Math.round(saleDual.lbp * item.quantity);
        const lineProfit = item.unitCost > 0 ? (saleDual.usd - costDual.usd) * item.quantity : 0;

        totalUsd += lineUsd;
        totalLbp += lineLbp;
        profitUsd += lineProfit;
        itemCount += isWeight ? 1 : item.quantity;

        return {
          productId: item.productId,
          barcode: item.barcode,
          name: item.name,
          flavor: item.flavor,
          size: item.size,
          quantity: item.quantity,
          unitPriceUsd: saleDual.usd,
          unitPriceLbp: saleDual.lbp,
          lineTotalUsd: lineUsd,
          lineTotalLbp: lineLbp,
          lineProfitUsd: lineProfit,
          unitType: item.unitType,
          isWeightItem: isWeight,
          weightGrams: isWeight ? Math.round(item.quantity * 1000) : undefined,
        };
      });

      const roundedTotalLbp = roundLbp(totalLbp, settings.lbpRounding);
      const totalPaidUsd = payment.paidUsd + toUsd(payment.paidLbp, 'LBP', settings.exchangeRate);

      const saleRecord: SaleRecord = {
        id: `sale_${now}_${Math.random().toString(36).slice(2, 6)}`,
        invoiceNumber,
        items: saleItems,
        itemCount,
        totalUsd,
        totalLbp: roundedTotalLbp,
        profitUsd,
        exchangeRate: settings.exchangeRate,
        paidUsd: payment.paidUsd,
        paidLbp: payment.paidLbp,
        totalPaidUsd,
        changeCurrency: payment.changeCurrency,
        changeUsd: payment.changeUsd,
        changeLbp: roundLbp(
          payment.changeLbp || toLbp(payment.changeUsd, 'USD', settings.exchangeRate),
          settings.lbpRounding
        ),
        paymentMethod: 'cash',
        createdAt: now,
      };

      const updatedProducts = await recordSaleAtomic(
        saleRecord,
        cart.map((c) => ({ productId: c.productId, quantity: c.quantity }))
      );

      const updatedMap = new Map(updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      setSales((prev) => [saleRecord, ...prev]);
      setCart([]);
      setSelectedCartIndex(null);

      playSaleComplete(settings.soundEnabled);
      setReceiptAutoPrint(settings.autoPrintOnSale);
      setReceiptSale(saleRecord);
      showToast(
        lang === 'ar'
          ? `تم تسجيل الفاتورة النقدية ${invoiceNumber} وخصم الكمية من المخزون`
          : `Cash invoice ${invoiceNumber} recorded and stock updated`,
        'success'
      );
    },
    [cart, sales.length, settings, showToast, lang]
  );

  const handleCompleteDebtSale = useCallback(
    async (payload: {
      customer: { id?: string; name: string; phone?: string; note?: string };
      paidUsd: number;
      paidLbp: number;
      changeCurrency: Currency;
    }) => {
      if (cart.length === 0) return;

      const now = Date.now();
      const seq = String(sales.length + 1).padStart(4, '0');
      const datePart = new Date(now).toISOString().slice(2, 10).replace(/-/g, '');
      const invoiceNumber = `INV-${datePart}-${seq}`;

      let totalUsd = 0;
      let totalLbp = 0;
      let profitUsd = 0;
      let itemCount = 0;

      const saleItems: SaleItem[] = cart.map((item) => {
        const saleDual = getDualPrices(
          item.unitPrice,
          item.unitCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const costDual = getDualPrices(
          item.unitCost,
          item.costCurrency,
          settings.exchangeRate,
          settings.lbpRounding
        );
        const isWeight = item.isWeightItem || item.unitType === 'weight';
        const lineUsd = saleDual.usd * item.quantity;
        const lineLbp = Math.round(saleDual.lbp * item.quantity);
        const lineProfit = item.unitCost > 0 ? (saleDual.usd - costDual.usd) * item.quantity : 0;

        totalUsd += lineUsd;
        totalLbp += lineLbp;
        profitUsd += lineProfit;
        itemCount += isWeight ? 1 : item.quantity;

        return {
          productId: item.productId,
          barcode: item.barcode,
          name: item.name,
          flavor: item.flavor,
          size: item.size,
          quantity: item.quantity,
          unitPriceUsd: saleDual.usd,
          unitPriceLbp: saleDual.lbp,
          lineTotalUsd: lineUsd,
          lineTotalLbp: lineLbp,
          lineProfitUsd: lineProfit,
          unitType: item.unitType,
          isWeightItem: isWeight,
          weightGrams: isWeight ? Math.round(item.quantity * 1000) : undefined,
        };
      });

      const roundedTotalLbp = roundLbp(totalLbp, settings.lbpRounding);
      const totalPaidUsd = payload.paidUsd + toUsd(payload.paidLbp, 'LBP', settings.exchangeRate);
      const debtUsd = Math.max(0, totalUsd - totalPaidUsd);
      const debtLbp = roundLbp(
        Math.max(0, roundedTotalLbp - toLbp(totalPaidUsd, 'USD', settings.exchangeRate)),
        settings.lbpRounding
      );

      const customerId =
        payload.customer.id || `cust_${now}_${Math.random().toString(36).slice(2, 6)}`;
      const existingCustomer = customers.find((c) => c.id === customerId);
      const customerInput: Customer = existingCustomer
        ? {
            ...existingCustomer,
            name: payload.customer.name.trim(),
            phone: payload.customer.phone?.trim() || existingCustomer.phone,
          }
        : {
            id: customerId,
            name: payload.customer.name.trim(),
            phone: payload.customer.phone?.trim() || undefined,
            balanceUsd: 0,
            createdAt: now,
            updatedAt: now,
          };

      const saleRecord: SaleRecord = {
        id: `sale_${now}_${Math.random().toString(36).slice(2, 6)}`,
        invoiceNumber,
        items: saleItems,
        itemCount,
        totalUsd,
        totalLbp: roundedTotalLbp,
        profitUsd,
        exchangeRate: settings.exchangeRate,
        paidUsd: payload.paidUsd,
        paidLbp: payload.paidLbp,
        totalPaidUsd,
        changeCurrency: payload.changeCurrency,
        changeUsd: 0,
        changeLbp: 0,
        paymentMethod: 'debt',
        customerId: customerInput.id,
        customerName: customerInput.name,
        createdAt: now,
      };

      const { updatedProducts, updatedCustomer, transaction } = await recordDebtSaleAtomic(
        saleRecord,
        cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
        customerInput,
        {
          amountUsd: debtUsd,
          amountLbp: debtLbp,
          inputAmount: debtUsd,
          inputCurrency: 'USD',
          exchangeRate: settings.exchangeRate,
          note: payload.customer.note,
        }
      );

      const updatedMap = new Map(updatedProducts.map((p) => [p.id, p]));
      setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
      setSales((prev) => [saleRecord, ...prev]);
      setCustomers((prev) => {
        const exists = prev.some((c) => c.id === updatedCustomer.id);
        if (exists) return prev.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c));
        return [updatedCustomer, ...prev];
      });
      setDebtTransactions((prev) => [transaction, ...prev]);
      setCart([]);
      setSelectedCartIndex(null);

      playSaleComplete(settings.soundEnabled);
      setReceiptAutoPrint(settings.autoPrintOnSale);
      setReceiptSale(saleRecord);
      showToast(
        lang === 'ar'
          ? `تم تسجيل دين ${formatUsd(debtUsd)} على «${updatedCustomer.name}» (${invoiceNumber})`
          : `Recorded ${formatUsd(debtUsd)} debt for "${updatedCustomer.name}" (${invoiceNumber})`,
        'success'
      );
    },
    [cart, customers, sales.length, settings, showToast, lang]
  );

  const handleAddCustomer = useCallback(
    async (data: { name: string; phone?: string; notes?: string }) => {
      const now = Date.now();
      const customer: Customer = {
        id: `cust_${now}_${Math.random().toString(36).slice(2, 6)}`,
        name: data.name.trim(),
        phone: data.phone?.trim() || undefined,
        notes: data.notes?.trim() || undefined,
        balanceUsd: 0,
        createdAt: now,
        updatedAt: now,
      };
      await saveCustomer(customer);
      setCustomers((prev) => [customer, ...prev]);
      showToast(
        lang === 'ar' ? `تمت إضافة الزبون «${customer.name}»` : `Added customer "${customer.name}"`,
        'success'
      );
    },
    [showToast, lang]
  );

  const handleDeleteCustomer = useCallback(
    async (customerId: string) => {
      const target = customers.find((c) => c.id === customerId);
      await deleteCustomerAndTransactions(customerId);
      setCustomers((prev) => prev.filter((c) => c.id !== customerId));
      setDebtTransactions((prev) => prev.filter((t) => t.customerId !== customerId));
      showToast(
        lang === 'ar'
          ? `تم حذف الزبون «${target?.name || ''}» وسجل حسابه`
          : `Deleted customer "${target?.name || ''}"`,
        'info'
      );
    },
    [customers, showToast, lang]
  );

  const handleRecordDebtEntry = useCallback(
    async (
      customerId: string,
      type: 'payment' | 'debt',
      entry: {
        amountUsd: number;
        amountLbp: number;
        inputAmount: number;
        inputCurrency: Currency;
        note?: string;
      }
    ) => {
      const { updatedCustomer, transaction } = await recordDebtEntryAtomic(customerId, type, {
        ...entry,
        exchangeRate: settings.exchangeRate,
      });
      setCustomers((prev) => prev.map((c) => (c.id === updatedCustomer.id ? updatedCustomer : c)));
      setDebtTransactions((prev) => [transaction, ...prev]);
      playSaleComplete(settings.soundEnabled);
      showToast(
        type === 'payment'
          ? lang === 'ar'
            ? `تم خصم دفعة ${formatUsd(entry.amountUsd)} — المتبقي على «${updatedCustomer.name}»: ${formatUsd(updatedCustomer.balanceUsd)}`
            : `Payment ${formatUsd(entry.amountUsd)} subtracted — remaining for "${updatedCustomer.name}": ${formatUsd(updatedCustomer.balanceUsd)}`
          : lang === 'ar'
          ? `تمت إضافة دين ${formatUsd(entry.amountUsd)} — الرصيد الجديد لـ «${updatedCustomer.name}»: ${formatUsd(updatedCustomer.balanceUsd)}`
          : `Debt ${formatUsd(entry.amountUsd)} added — new balance for "${updatedCustomer.name}": ${formatUsd(updatedCustomer.balanceUsd)}`,
        'success'
      );
    },
    [settings.exchangeRate, settings.soundEnabled, showToast, lang]
  );

  const handleSaveProduct = useCallback(
    async (product: Product, resolvedPendingScanId?: string) => {
      await saveProduct(product);
      setProducts((prev) => {
        const exists = prev.some((p) => p.id === product.id);
        if (exists) return prev.map((p) => (p.id === product.id ? product : p));
        return [product, ...prev];
      });
      if (resolvedPendingScanId) {
        await deletePendingScan(resolvedPendingScanId);
        setPendingScans((prev) => prev.filter((ps) => ps.id !== resolvedPendingScanId));
      }
      showToast(
        lang === 'ar' ? `تم حفظ «${product.name}» بنجاح` : `Saved "${product.name}"`,
        'success'
      );
    },
    [showToast, lang]
  );

  const handleAdjustStock = useCallback(async (product: Product, delta: number) => {
    const next: Product = {
      ...product,
      stock: Math.max(0, product.stock + delta),
      updatedAt: Date.now(),
    };
    await saveProduct(next);
    setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  }, []);

  const handleConfirmDeleteProduct = useCallback(async () => {
    if (!deleteTarget) return;
    await deleteProductById(deleteTarget.id);
    setProducts((prev) => prev.filter((p) => p.id !== deleteTarget.id));
    setCart((prev) => prev.filter((c) => c.productId !== deleteTarget.id));
    showToast(
      lang === 'ar'
        ? `تم حذف «${deleteTarget.name}» من المخزون`
        : `Deleted "${deleteTarget.name}" from inventory`,
      'info'
    );
    setDeleteTarget(null);
  }, [deleteTarget, showToast, lang]);

  const handleSavePendingScan = useCallback(
    async (imageBase64: string, mimeType: string, note?: string) => {
      const scan: PendingScan = {
        id: `scan_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        imageBase64,
        mimeType,
        createdAt: Date.now(),
        note,
      };
      await savePendingScan(scan);
      setPendingScans((prev) => [scan, ...prev]);
      showToast(
        lang === 'ar'
          ? 'تم حفظ الصورة في قائمة الانتظار لتحليلها لاحقاً عند عودة الإنترنت'
          : 'Image saved to queue for later analysis when back online',
        'info'
      );
    },
    [showToast, lang]
  );

  const handleDeletePendingScan = useCallback(async (id: string) => {
    await deletePendingScan(id);
    setPendingScans((prev) => prev.filter((ps) => ps.id !== id));
  }, []);

  const handleExportJson = useCallback(() => {
    exportJsonBackup(products, sales, settings, pendingScans, customers, debtTransactions);
    showToast(
      lang === 'ar' ? 'تم تصدير النسخة الاحتياطية (JSON) بنجاح' : 'JSON backup exported',
      'success'
    );
  }, [products, sales, settings, pendingScans, customers, debtTransactions, showToast, lang]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const data = await parseJsonBackup(file);
        await replaceAllData(data);
        setProducts(data.products);
        setSales(data.sales);
        if (data.customers) setCustomers(data.customers);
        if (data.debtTransactions) setDebtTransactions(data.debtTransactions);
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.pendingScans) setPendingScans(data.pendingScans);
        showToast(
          lang === 'ar'
            ? `تمت استعادة ${data.products.length} منتج و ${data.sales.length} فاتورة`
            : `Restored ${data.products.length} products and ${data.sales.length} invoices`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : lang === 'ar'
            ? 'تعذر قراءة ملف النسخة الاحتياطية'
            : 'Could not read backup file',
          'error'
        );
      }
    },
    [showToast, lang]
  );

  const handleExportExcel = useCallback(() => {
    exportExcelBackup(products, sales, settings, customers);
    showToast(
      lang === 'ar' ? 'تم تصدير ملف Excel بنجاح' : 'Excel file exported',
      'success'
    );
  }, [products, sales, settings, customers, showToast, lang]);

  const handleImportExcel = useCallback(
    async (file: File) => {
      try {
        const incoming = await parseExcelProducts(file);
        const merged = await mergeImportedProducts(incoming);
        setProducts(merged);
        showToast(
          lang === 'ar'
            ? `تم استيراد ودمج ${incoming.length} منتج من ملف Excel`
            : `Imported and merged ${incoming.length} products from Excel`,
          'success'
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : lang === 'ar'
            ? 'تعذر استيراد ملف Excel'
            : 'Could not import Excel file',
          'error'
        );
      }
    },
    [showToast, lang]
  );

  const handleResetAllData = useCallback(async () => {
    await clearAllDataAndReset();
    setProducts([]);
    setSales([]);
    setCustomers([]);
    setDebtTransactions([]);
    setPendingScans([]);
    setCart([]);
    setSettings(DEFAULT_SETTINGS);
    showToast(
      lang === 'ar' ? 'تم مسح جميع البيانات المحلية وإعادة التهيئة' : 'All local data cleared and reset',
      'info'
    );
  }, [showToast, lang]);

  const lowStockCount = useMemo(
    () => products.filter((p) => p.stock < settings.lowStockThreshold).length,
    [products, settings.lowStockThreshold]
  );

  const debtorCount = useMemo(
    () => customers.filter((c) => c.balanceUsd > 0.004).length,
    [customers]
  );

  const existingBarcodes = useMemo(
    () => new Set(products.map((p) => p.barcode).filter(Boolean)),
    [products]
  );

  const existingPlus = useMemo(
    () =>
      new Set(
        products
          .filter((p) => p.unitType === 'weight' && p.pluCode)
          .map((p) => normalizePluCode(p.pluCode || ''))
      ),
    [products]
  );

  const handleConvertToWeight = useCallback(
    async (product: Product): Promise<Product> => {
      const nextPlu = product.pluCode
        ? normalizePluCode(product.pluCode)
        : generateUniquePlu(existingPlus);
      const next: Product = {
        ...product,
        unitType: 'weight',
        pluCode: nextPlu,
        barcodeStatus: 'verified',
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(
        lang === 'ar'
          ? `تم تحويل «${next.name}» إلى الميزان (PLU ${nextPlu})`
          : `Converted "${next.name}" to scale (PLU ${nextPlu})`,
        'success'
      );
      return next;
    },
    [existingPlus, showToast, lang]
  );

  const handleSaveProductBarcode = useCallback(
    async (product: Product, newBarcode: string) => {
      const next: Product = {
        ...product,
        barcode: newBarcode,
        barcodeStatus: 'generated',
        updatedAt: Date.now(),
      };
      await saveProduct(next);
      setProducts((prev) => prev.map((p) => (p.id === next.id ? next : p)));
      showToast(
        lang === 'ar'
          ? `تم توليد باركود جديد (${newBarcode}) للمنتج «${product.name}»`
          : `Generated barcode (${newBarcode}) for "${product.name}"`,
        'success'
      );
    },
    [showToast, lang]
  );

  const handleUpdateLabelSettings = useCallback(
    (nextLabelSettings: LabelSettings) => {
      updateSettings({ ...settings, labelSettings: nextLabelSettings });
    },
    [settings, updateSettings]
  );

  if (!loaded) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] dark:bg-[#0B1117]">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.brand}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'جاري تحميل قاعدة البيانات المحلية...' : 'Loading local database...'}
          </p>
        </div>
      </div>
    );
  }

  if (isMobileMode) {
    return (
      <MobileScannerView
        initialRoomId={roomId}
        theme={settings.theme}
        language={lang}
        exchangeRate={settings.exchangeRate}
        onToggleTheme={() =>
          updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
        }
        onToggleLanguage={toggleLanguage}
        onExitToDesktop={() => {
          setIsMobileMode(false);
          try {
            window.history.replaceState({}, '', '/');
          } catch {
            // Ignore history error
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      {activeView !== 'pos' && (
        <TopBar
          activeView={activeView}
          onViewChange={setActiveView}
          settings={settings}
          onUpdateExchangeRate={(rate) => {
            updateSettings({ ...settings, exchangeRate: rate });
            showToast(
              lang === 'ar'
                ? `تم تحديث سعر الصرف إلى 1$ = ${rate.toLocaleString('en-US')} ل.ل`
                : `Exchange rate updated to 1$ = ${rate.toLocaleString('en-US')} LBP`,
              'success'
            );
          }}
          onToggleTheme={() =>
            updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
          }
          onToggleSound={() =>
            updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
          }
          onToggleLanguage={toggleLanguage}
          onQuickBackupJson={handleExportJson}
          onOpenPairMobile={() => setPairModalOpen(true)}
          mobileConnectedCount={syncPresence.mobileCount}
          lowStockCount={lowStockCount}
          pendingScanCount={pendingScans.length}
          debtorCount={debtorCount}
          isOnline={isOnline}
        />
      )}

      <main className="flex-1 min-h-0">
        {activeView === 'home' && (
          <HomeView
            settings={settings}
            products={products}
            sales={sales}
            customers={customers}
            lowStockCount={lowStockCount}
            pendingScanCount={pendingScans.length}
            onNavigate={setActiveView}
          />
        )}

        {activeView === 'pos' && (
          <PosView
            products={products}
            customers={customers}
            cart={cart}
            selectedCartIndex={selectedCartIndex}
            onSelectCartIndex={setSelectedCartIndex}
            settings={settings}
            searchInputRef={searchInputRef}
            onAddProduct={addProductToCart}
            onBarcodeSubmit={handleBarcodeScanned}
            onUpdateCartQty={handleUpdateCartQty}
            onRemoveCartItem={handleRemoveCartItem}
            onClearCart={() => {
              setCart([]);
              setSelectedCartIndex(null);
            }}
            onOpenNewProduct={(prefill) => openNewProductModal(prefill)}
            onOpenVisionScan={() => openNewProductModal({ openVision: true })}
            onCompleteSale={(payment) => void handleCompleteSale(payment)}
            onCompleteDebtSale={handleCompleteDebtSale}
            onDebtModalOpenChange={setDebtModalOpen}
            onBackToHome={() => setActiveView('home')}
            onToggleTheme={() =>
              updateSettings({ ...settings, theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            onToggleSound={() =>
              updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
            }
            completeTriggerCount={completeTriggerCount}
          />
        )}

        {activeView === 'debts' && (
          <DebtsView
            customers={customers}
            debtTransactions={debtTransactions}
            settings={settings}
            onAddCustomer={handleAddCustomer}
            onDeleteCustomer={handleDeleteCustomer}
            onRecordEntry={handleRecordDebtEntry}
          />
        )}

        {activeView === 'inventory' && (
          <InventoryView
            products={products}
            settings={settings}
            onAddNew={(openVision) => openNewProductModal({ openVision })}
            onEdit={(product) => {
              setEditingProduct(product);
              setProductPrefill(null);
              setModalOpenVision(false);
              setModalPendingScan(null);
              setProductModalOpen(true);
            }}
            onDelete={(product) => setDeleteTarget(product)}
            onAdjustStock={(product, delta) => void handleAdjustStock(product, delta)}
            onPrintBarcode={(product) => {
              setLabelTargetProductId(product.id);
              setActiveView('labels');
            }}
            onWeighProduct={(product) => {
              setScaleTargetProductId(product.id);
              setActiveView('scale');
            }}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeView === 'scale' && (
          <ScaleView
            products={products}
            settings={settings}
            preselectedProductId={scaleTargetProductId}
            onAddNewWeightProduct={() => openNewProductModal({ unitType: 'weight' })}
            onConvertToWeight={handleConvertToWeight}
            onAddWeightedItemToCart={(product, weightKg, labelBarcode) => {
              addWeightedItemToCart(product, weightKg, labelBarcode);
              setActiveView('pos');
              showToast(
                lang === 'ar'
                  ? `تمت إضافة «${product.name}» (${formatWeight(weightKg, lang)}) إلى الكاشير`
                  : `Added "${product.name}" (${formatWeight(weightKg, lang)}) to POS`,
                'success'
              );
            }}
            onEditProduct={(product) => {
              setEditingProduct(product);
              setProductPrefill(null);
              setModalOpenVision(false);
              setModalPendingScan(null);
              setModalInitialUnitType('weight');
              setProductModalOpen(true);
            }}
          />
        )}

        {activeView === 'labels' && (
          <BarcodeLabelsView
            products={products}
            settings={settings}
            preselectedProductId={labelTargetProductId}
            onUpdateLabelSettings={handleUpdateLabelSettings}
            onSaveProductBarcode={handleSaveProductBarcode}
          />
        )}

        {activeView === 'reports' && (
          <ReportsView
            sales={sales}
            settings={settings}
            onReprintSale={(sale) => {
              setReceiptAutoPrint(false);
              setReceiptSale(sale);
            }}
            onExportExcel={handleExportExcel}
          />
        )}

        {activeView === 'settings' && (
          <SettingsView
            settings={settings}
            pendingScans={pendingScans}
            productCount={products.length}
            saleCount={sales.length}
            isOnline={isOnline}
            onSaveSettings={(next) => {
              updateSettings(next);
              showToast(
                lang === 'ar' ? 'تم حفظ الإعدادات بنجاح' : 'Settings saved',
                'success'
              );
            }}
            onExportJson={handleExportJson}
            onImportJson={(file) => void handleImportJson(file)}
            onExportExcel={handleExportExcel}
            onImportExcel={(file) => void handleImportExcel(file)}
            onAnalyzePendingScan={(scan) => openNewProductModal({ pendingScan: scan, openVision: true })}
            onDeletePendingScan={(id) => void handleDeletePendingScan(id)}
            onResetAllData={() => void handleResetAllData()}
          />
        )}
      </main>

      {/* Add/Edit Product + AI Vision Modal */}
      <ProductModal
        isOpen={productModalOpen}
        editingProduct={editingProduct}
        existingBarcodes={existingBarcodes}
        existingPlus={existingPlus}
        prefill={productPrefill}
        initialPendingScan={modalPendingScan}
        initialOpenVision={modalOpenVision}
        initialUnitType={modalInitialUnitType}
        settings={settings}
        isOnline={isOnline}
        onClose={() => {
          setProductModalOpen(false);
          setEditingProduct(null);
          setProductPrefill(null);
          setModalPendingScan(null);
          setModalOpenVision(false);
          setModalInitialUnitType('piece');
        }}
        onSave={handleSaveProduct}
        onSavePendingScan={handleSavePendingScan}
      />

      {/* Thermal Receipt Preview & Print Modal */}
      <ReceiptModal
        sale={receiptSale}
        settings={settings}
        autoPrint={receiptAutoPrint}
        onClose={() => {
          setReceiptSale(null);
          setReceiptAutoPrint(false);
        }}
        onPaperSizeChange={(size: PaperSize) => updateSettings({ ...settings, paperSize: size })}
      />

      {/* In-app Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-5 shadow-xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {lang === 'ar' ? 'تأكيد حذف المنتج' : 'Confirm Product Deletion'}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {lang === 'ar' ? (
                <>
                  هل تريد حذف <strong>«{deleteTarget.name}»</strong> نهائياً من المخزون؟ لا يمكن التراجع عن هذا الإجراء.
                </>
              ) : (
                <>
                  Delete <strong>"{deleteTarget.name}"</strong> permanently from inventory? This cannot be undone.
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteProduct()}
                className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                {t.delete}
              </button>
            </div>
          </div>
        </div>
      )}

      <PairMobileModal
        isOpen={pairModalOpen}
        roomId={roomId}
        language={lang}
        presence={syncPresence}
        syncConnected={syncConnected}
        receivedCount={mobileReceivedCount}
        onClose={() => setPairModalOpen(false)}
        onRegenerateRoom={() => {
          const fresh = generateRoomCode();
          setRoomId(fresh);
          try {
            localStorage.setItem(SYNC_ROOM_KEY, fresh);
          } catch {
            // Ignore
          }
          showToast(
            lang === 'ar' ? `تم إنشاء رمز ربط جديد: ${fresh}` : `New pairing code: ${fresh}`,
            'info'
          );
        }}
        onOpenMobilePreview={() => {
          setPairModalOpen(false);
          setIsMobileMode(true);
        }}
      />

      {/* Offline Floating Indicator */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white shadow-lg sm:hidden">
          <WifiOff className="h-3.5 w-3.5" />
          <span>{lang === 'ar' ? 'وضع عدم الاتصال — البيانات محفوظة محلياً' : 'Offline mode — data saved locally'}</span>
        </div>
      )}

      {/* Toast Notifications */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-lg max-w-md ${
            toast.tone === 'error'
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/90 text-red-800 dark:text-red-200'
              : toast.tone === 'success'
              ? 'border-teal-300 dark:border-teal-800 bg-white dark:bg-[#121A24] text-slate-900 dark:text-slate-100'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#121A24] text-slate-900 dark:text-slate-100'
          }`}
        >
          <span className="leading-snug">{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {toast.actionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label={t.close}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
