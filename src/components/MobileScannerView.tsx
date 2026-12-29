import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Globe,
  Loader2,
  Moon,
  PackageCheck,
  RefreshCw,
  Send,
  Sun,
  Upload,
  WifiOff,
} from 'lucide-react';
import type {
  BarcodeStatus,
  CatalogProductSummary,
  Currency,
  Language,
  SyncPresence,
  ThemeMode,
  VisionProductResult,
} from '../types';
import { STRINGS } from '../i18n/translations';
import { apiUrl, getApiBase, isNativePlatform, setApiBase } from '../utils/apiBase';
import { generateUniqueBarcode } from '../utils/barcode';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import {
  detectBarcodeFromCanvas,
  detectBarcodeLocally,
  findCatalogMatch,
} from '../utils/localBarcode';
import { playScanError, playScanSuccess } from '../utils/sound';
import { BarcodeSvg } from './BarcodeSvg';
import { PWAInstallButton } from './PWAInstallButton';

const OUTBOX_KEY = 'raseed_mobile_outbox';

interface OutboxEntry {
  clientEventId: string;
  room: string;
  product: {
    barcode: string;
    barcodeStatus?: BarcodeStatus;
    name: string;
    flavor: string;
    size: string;
    details?: string;
    category: string;
    stock: number;
    costPrice: number;
    costCurrency: Currency;
    salePrice: number;
    saleCurrency: Currency;
    matchedProductId?: string;
    keepPricing?: boolean;
  };
}

interface MobileScannerViewProps {
  initialRoomId: string;
  theme: ThemeMode;
  language: Language;
  exchangeRate: number;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
  onExitToDesktop: () => void;
}

function loadOutbox(): OutboxEntry[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function saveOutbox(items: OutboxEntry[]) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function loadCachedCatalog(roomId: string): CatalogProductSummary[] {
  try {
    const raw = localStorage.getItem(`raseed_mobile_catalog_${roomId}`);
    return raw ? (JSON.parse(raw) as CatalogProductSummary[]) : [];
  } catch {
    return [];
  }
}

function saveCachedCatalog(roomId: string, items: CatalogProductSummary[]) {
  try {
    localStorage.setItem(`raseed_mobile_catalog_${roomId}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function compressImageDataUrl(
  dataUrl: string,
  maxDim: number = 1280
): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, width, height);
        resolve({ base64: canvas.toDataURL('image/jpeg', 0.85), mimeType: 'image/jpeg' });
        return;
      }
      resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

export const MobileScannerView: React.FC<MobileScannerViewProps> = ({
  initialRoomId,
  theme,
  language,
  exchangeRate,
  onToggleTheme,
  onToggleLanguage,
  onExitToDesktop,
}) => {
  const t = STRINGS[language];
  const isRtl = language === 'ar';

  const [roomId, setRoomId] = useState(() => {
    const cleanInitial = initialRoomId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try {
      const hasUrlRoom = new URLSearchParams(window.location.search).get('room');
      if (hasUrlRoom && cleanInitial.length >= 4) {
        localStorage.setItem('raseed_mobile_room', cleanInitial);
        return cleanInitial;
      }
      const saved = (localStorage.getItem('raseed_mobile_room') || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      if (saved.length >= 4) return saved;
    } catch {
      // Ignore storage errors
    }
    return cleanInitial;
  });
  const [editingRoom, setEditingRoom] = useState(false);
  const [roomDraft, setRoomDraft] = useState(roomId);
  const [serverUrl, setServerUrl] = useState<string>(() => getApiBase());
  const [serverDraft, setServerDraft] = useState<string>(() => getApiBase());
  const isNative = isNativePlatform();
  const [presence, setPresence] = useState<SyncPresence>({ desktopCount: 0, mobileCount: 1 });
  const [connected, setConnected] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [catalog, setCatalog] = useState<CatalogProductSummary[]>(() =>
    loadCachedCatalog(roomId)
  );

  // Camera & analysis state
  const [cameraActive, setCameraActive] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [autoProgress, setAutoProgress] = useState(0);
  const [autoStatus, setAutoStatus] = useState<'scanning' | 'holding' | 'detected'>('scanning');
  const [showFlavorField, setShowFlavorField] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [visionNote, setVisionNote] = useState('');
  const [visionError, setVisionError] = useState('');
  const [nameUnclear, setNameUnclear] = useState(false);

  // Match detection state
  const [matchedProduct, setMatchedProduct] = useState<CatalogProductSummary | null>(null);
  const [matchType, setMatchType] = useState<'barcode' | 'attributes' | null>(null);
  const [keepPricing, setKeepPricing] = useState<boolean>(true);

  // Form fields
  const [name, setName] = useState('');
  const [flavor, setFlavor] = useState('');
  const [size, setSize] = useState('');
  const [details, setDetails] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState<BarcodeStatus>('verified');
  const [category, setCategory] = useState('أخرى');

  const [stock, setStock] = useState('1');
  const [costPrice, setCostPrice] = useState('');
  const [costCurrency, setCostCurrency] = useState<Currency>('USD');
  const [salePrice, setSalePrice] = useState('');
  const [saleCurrency, setSaleCurrency] = useState<Currency>('USD');

  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sentBanner, setSentBanner] = useState('');
  const [sentCount, setSentCount] = useState(0);
  const [outboxCount, setOutboxCount] = useState<number>(() => loadOutbox().length);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const autoCapturingRef = useRef(false);
  const autoSubmittingRef = useRef(false);
  const prevFrameRef = useRef<Uint8Array | null>(null);
  const steadyTicksRef = useRef(0);
  const scanTickRef = useRef(0);
  const autoStartCameraDoneRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setAutoProgress(0);
    setAutoStatus('scanning');
    prevFrameRef.current = null;
    steadyTicksRef.current = 0;
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    setVisionError('');
    setSendError('');
    setPreviewUrl(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        language === 'ar'
          ? 'اضغط زر رفع صورة أو افتح الكاميرا من المتصفح.'
          : 'Tap the upload button to take or pick a photo.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 40);
    } catch {
      setCameraError(
        language === 'ar'
          ? 'تعذر فتح الكاميرا مباشرة. استخدم زر «رفع صورة / كاميرا الهاتف».'
          : 'Could not open camera directly. Use the photo upload button below.'
      );
      setCameraActive(false);
    }
  }, [language]);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Auto-open the live camera immediately when launching Mobile Scanner mode
  useEffect(() => {
    if (autoStartCameraDoneRef.current) return;
    if (isNative && !serverUrl) return;
    autoStartCameraDoneRef.current = true;
    const timer = window.setTimeout(() => {
      void startCamera();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [isNative, serverUrl, startCamera]);

  // Flush offline outbox when reconnected
  const flushOutbox = useCallback(async () => {
    const items = loadOutbox();
    if (items.length === 0) return;

    const remaining: OutboxEntry[] = [];
    for (const entry of items) {
      try {
        const res = await fetch(apiUrl('/api/sync/products', serverUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
        });
        if (res.ok) {
          setSentCount((c) => c + 1);
        } else {
          remaining.push(entry);
        }
      } catch {
        remaining.push(entry);
      }
    }
    saveOutbox(remaining);
    setOutboxCount(remaining.length);
  }, [serverUrl]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void flushOutbox();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOutbox]);

  // Subscribe to SSE room presence & live desktop catalog updates
  useEffect(() => {
    if (!roomId || roomId.length < 4) return;
    if (isNative && !serverUrl) return;
    setCatalog(loadCachedCatalog(roomId));

    const es = new EventSource(
      apiUrl(`/api/sync/stream?room=${encodeURIComponent(roomId)}&role=mobile`, serverUrl)
    );

    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);

    es.addEventListener('init', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          presence: SyncPresence;
          catalog?: CatalogProductSummary[];
        };
        setPresence(data.presence);
        setConnected(true);
        if (Array.isArray(data.catalog)) {
          setCatalog(data.catalog);
          saveCachedCatalog(roomId, data.catalog);
        }
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('presence', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as SyncPresence;
        setPresence(data);
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('catalog:updated', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          catalog?: CatalogProductSummary[];
        };
        if (Array.isArray(data.catalog)) {
          setCatalog(data.catalog);
          saveCachedCatalog(roomId, data.catalog);
        }
      } catch {
        // Ignore parse error
      }
    });

    const pollOnce = () => {
      void fetch(
        apiUrl(`/api/sync/poll?room=${encodeURIComponent(roomId)}&role=mobile`, serverUrl),
        { cache: 'no-store' }
      )
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              presence?: SyncPresence;
              catalog?: CatalogProductSummary[];
            } | null
          ) => {
            if (!data) return;
            setConnected(true);
            if (data.presence) setPresence(data.presence);
            if (Array.isArray(data.catalog)) {
              setCatalog(data.catalog);
              saveCachedCatalog(roomId, data.catalog);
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
      setConnected(false);
    };
  }, [roomId, serverUrl, isNative]);

  const applyCatalogMatch = useCallback(
    (found: { match: CatalogProductSummary; matchType: 'barcode' | 'attributes' } | null) => {
      if (found) {
        setMatchedProduct(found.match);
        setMatchType(found.matchType);
        setKeepPricing(true);
        setName(found.match.name);
        setFlavor(found.match.flavor || '');
        setSize(found.match.size || '');
        setBarcode(found.match.barcode || '');
        setBarcodeStatus(found.match.barcode ? 'verified' : 'pending_barcode');
        setCategory(found.match.category || 'أخرى');
        setCostPrice(found.match.costPrice > 0 ? String(found.match.costPrice) : '');
        setCostCurrency(found.match.costCurrency);
        setSalePrice(found.match.salePrice > 0 ? String(found.match.salePrice) : '');
        setSaleCurrency(found.match.saleCurrency);
        setNameUnclear(false);
      } else {
        setMatchedProduct(null);
        setMatchType(null);
        setKeepPricing(false);
      }
    },
    []
  );

  // Reusable auto-submit helper (kept inside component hooks, NOT inside JSX)
  const autoSubmitProduct = useCallback(
    async (payload: {
      barcode: string;
      barcodeStatus: BarcodeStatus;
      name: string;
      flavor?: string;
      size?: string;
      details?: string;
      category: string;
      matchedProduct?: CatalogProductSummary | null;
    }) => {
      if (autoSubmittingRef.current) return false;
      const cleanName = (payload.matchedProduct?.name || payload.name || '').trim();
      if (!cleanName) return false;

      autoSubmittingRef.current = true;
      const matched = payload.matchedProduct;
      const numericSalePrice = Number(salePrice);
      const entry: OutboxEntry = {
        clientEventId: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        room: roomId,
        product: {
          barcode: payload.barcode.trim(),
          barcodeStatus: payload.barcodeStatus,
          name: cleanName,
          flavor: (matched?.flavor || payload.flavor || '').trim(),
          size: (matched?.size || payload.size || '').trim(),
          details: (payload.details || '').trim() || undefined,
          category: matched?.category || payload.category || 'أخرى',
          stock: 1,
          costPrice: matched ? matched.costPrice : 0,
          costCurrency: matched ? matched.costCurrency : costCurrency,
          salePrice: matched
            ? matched.salePrice
            : Number.isFinite(numericSalePrice)
            ? numericSalePrice
            : 0,
          saleCurrency: matched ? matched.saleCurrency : saleCurrency,
          matchedProductId: matched?.id,
          keepPricing: Boolean(matched),
        },
      };

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 25000);

      try {
        const res = await fetch(apiUrl('/api/sync/products', serverUrl), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Sync failed');
        playScanSuccess(true);
        setSentCount((c) => c + 1);
        setSentBanner(
          language === 'ar'
            ? `تمت قراءة وإضافة "${cleanName}" فوراً.`
            : `"${cleanName}" scanned and added.`
        );
        return true;
      } catch {
        const next = [...loadOutbox(), entry];
        saveOutbox(next);
        setOutboxCount(next.length);
        setSentBanner(
          language === 'ar'
            ? `تعذر الإرسال الفوري؛ تم حفظ "${cleanName}" للمزامنة لاحقاً.`
            : `Offline/retry: saved "${cleanName}" to outbox.`
        );
        return false;
      } finally {
        window.clearTimeout(timeoutId);
        autoSubmittingRef.current = false;
      }
    },
    [roomId, serverUrl, costCurrency, salePrice, saleCurrency, language]
  );

  const analyzeImage = useCallback(
    async (dataUrl: string, mimeType: string, preDetectedBarcode?: string) => {
      setVisionError('');
      setVisionNote('');
      setMatchedProduct(null);
      setMatchType(null);
      setNameUnclear(false);

      if (preDetectedBarcode) {
        setBarcode(preDetectedBarcode);
        setBarcodeStatus('verified');
        const instantHit = findCatalogMatch(catalog, { barcode: preDetectedBarcode });
        if (instantHit) {
          applyCatalogMatch(instantHit);
          setShowFlavorField(Boolean(instantHit.match.flavor));
          setVisionNote(
            language === 'ar'
              ? 'تمت المطابقة فوراً عبر الباركود.'
              : 'Matched instantly by barcode.'
          );
          playScanSuccess(true);
          window.setTimeout(() => {
            formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            stockInputRef.current?.focus();
            stockInputRef.current?.select();
          }, 60);
          return;
        }
      }

      setAnalyzing(true);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 25000);

      try {
        const endpoint = apiUrl('/api/vision/scan-product', serverUrl);
        const [localBarcode, visionPayload] = await Promise.all([
          preDetectedBarcode
            ? Promise.resolve(preDetectedBarcode)
            : detectBarcodeLocally(dataUrl),
          (async () => {
            if (isNative && !serverUrl) {
              return {
                ok: false,
                json: {
                  error:
                    language === 'ar'
                      ? 'عنوان السيرفر (serverUrl) غير مضبوط في نسخة الموبايل.'
                      : 'Server URL is not configured on mobile.',
                },
              };
            }

            try {
              const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
                signal: controller.signal,
              });
              const text = await res.text();
              let json: Partial<VisionProductResult> & { error?: string } = {};
              try {
                json = JSON.parse(text) as Partial<VisionProductResult> & { error?: string };
              } catch {
                json = { error: text || `HTTP ${res.status}` };
              }
              return { ok: res.ok, json };
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Network error';
              return {
                ok: false,
                json: {
                  error:
                    language === 'ar'
                      ? `تعذر الوصول إلى السيرفر (${endpoint}): ${msg}`
                      : `Cannot reach server (${endpoint}): ${msg}`,
                },
              };
            }
          })(),
        ]);

        const vData = visionPayload.ok ? visionPayload.json : {};
        const resolvedBarcode = (preDetectedBarcode || localBarcode || vData.barcode || '')
          .trim()
          .replace(/\s+/g, '');
        const resolvedName = (vData.name || '').trim();
        const resolvedFlavor = (vData.flavor || '').trim();
        const resolvedSize = (vData.size || '').trim();
        const resolvedDetails = (vData.details || vData.notes || '').trim();
        const resolvedCategory = vData.category || 'أخرى';

        const catalogHit = findCatalogMatch(catalog, {
          barcode: resolvedBarcode,
          name: resolvedName,
          flavor: resolvedFlavor,
          size: resolvedSize,
        });

        if (catalogHit) {
          applyCatalogMatch(catalogHit);
          if (resolvedDetails) setDetails(resolvedDetails);
          setShowFlavorField(Boolean(catalogHit.match.flavor));
          setVisionNote(
            language === 'ar'
              ? catalogHit.matchType === 'barcode'
                ? 'تم العثور على هذه المادة مسبقاً عبر الباركود.'
                : 'تم العثور على مادة مطابقة بالاسم والوزن.'
              : catalogHit.matchType === 'barcode'
              ? 'Matched existing product by barcode.'
              : 'Matched existing product by name & weight.'
          );
          playScanSuccess(true);
          window.setTimeout(() => {
            formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            stockInputRef.current?.focus();
            stockInputRef.current?.select();
          }, 120);
          return;
        }

        setName(resolvedName);
        setFlavor(resolvedFlavor);
        setShowFlavorField(Boolean(resolvedFlavor));
        setSize(resolvedSize);
        setDetails(resolvedDetails);
        setCategory(resolvedCategory);
        setBarcode(resolvedBarcode);
        setBarcodeStatus(resolvedBarcode ? 'verified' : 'pending_barcode');
        setNameUnclear(visionPayload.ok && !resolvedName);

        if (!visionPayload.ok) {
          setVisionError(
            visionPayload.json.error ||
              (language === 'ar'
                ? 'تعذر تحليل الصورة تلقائياً. أدخل بيانات المادة يدوياً.'
                : 'Could not auto-read photo. Enter product details manually.')
          );
          if (localBarcode) {
            setVisionNote(
              language === 'ar'
                ? `تمت قراءة الباركود محلياً (${localBarcode}).`
                : `Barcode read locally (${localBarcode}).`
            );
            playScanSuccess(true);
          } else {
            playScanError(true);
          }
        } else {
          const summaryParts = [
            resolvedName ? `${language === 'ar' ? 'الاسم' : 'Name'}: ${resolvedName}` : '',
            resolvedSize ? `${language === 'ar' ? 'الوزن/الحجم' : 'Size'}: ${resolvedSize}` : '',
            resolvedBarcode ? `${language === 'ar' ? 'الباركود' : 'Barcode'}: ${resolvedBarcode}` : '',
            resolvedFlavor ? `${language === 'ar' ? 'النكهة' : 'Flavor'}: ${resolvedFlavor}` : '',
            resolvedDetails ? resolvedDetails : '',
          ].filter(Boolean);
          setVisionNote(
            resolvedBarcode
              ? language === 'ar'
                ? `تمت القراءة فوراً (${summaryParts.join(' · ')}).`
                : `Read immediately (${summaryParts.join(' · ')}).`
              : summaryParts.length > 0
              ? language === 'ar'
                ? `تم استخراج البيانات (${summaryParts.join(' · ')}) — لم يظهر باركود في الصورة.`
                : `Extracted (${summaryParts.join(' · ')}) — no barcode visible.`
              : language === 'ar'
              ? 'لم يظهر باركود في الصورة — يمكنك توليده تلقائياً أو حفظه بانتظار الباركود.'
              : 'No barcode visible — auto-generate one or save as pending barcode.'
          );
          playScanSuccess(true);
        }

        window.setTimeout(() => {
          formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          if (!resolvedName) {
            nameInputRef.current?.focus();
          } else {
            stockInputRef.current?.focus();
            stockInputRef.current?.select();
          }
        }, 120);
      } finally {
        window.clearTimeout(timeoutId);
        setAnalyzing(false);
      }
    },
    [serverUrl, isNative, catalog, applyCatalogMatch, language]
  );

  // Live barcode match check if user edits barcode manually
  useEffect(() => {
    if (matchedProduct || barcode.trim().length < 6) return;
    const hit = findCatalogMatch(catalog, { barcode: barcode.trim() });
    if (hit) {
      applyCatalogMatch(hit);
    }
  }, [barcode, catalog, matchedProduct, applyCatalogMatch]);

  const captureSnapshot = useCallback(
    async (preDetectedBarcode?: string) => {
      const video = videoRef.current;
      if (!video || autoCapturingRef.current) return;
      autoCapturingRef.current = true;
      try {
        const vw = video.videoWidth || 1280;
        const vh = video.videoHeight || 720;
        const scale = Math.min(1, 1280 / Math.max(vw, vh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vw * scale);
        canvas.height = Math.round(vh * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        stopCamera();
        setPreviewUrl(dataUrl);
        await analyzeImage(dataUrl, 'image/jpeg', preDetectedBarcode);
      } finally {
        autoCapturingRef.current = false;
      }
    },
    [stopCamera, analyzeImage]
  );

  // Live Auto-Capture Loop
  useEffect(() => {
    if (!cameraActive || !autoCapture) {
      setAutoProgress(0);
      setAutoStatus('scanning');
      prevFrameRef.current = null;
      steadyTicksRef.current = 0;
      return;
    }

    let cancelled = false;
    let busy = false;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 48;
    sampleCanvas.height = 36;
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

    const detectCanvas = document.createElement('canvas');
    const detectCtx = detectCanvas.getContext('2d');

    const interval = window.setInterval(() => {
      if (cancelled || busy || autoCapturingRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

      busy = true;
      scanTickRef.current += 1;

      void (async () => {
        try {
          const dScale = Math.min(1, 1024 / Math.max(video.videoWidth, video.videoHeight));
          detectCanvas.width = Math.round(video.videoWidth * dScale);
          detectCanvas.height = Math.round(video.videoHeight * dScale);
          if (detectCtx) {
            detectCtx.drawImage(video, 0, 0, detectCanvas.width, detectCanvas.height);
            const liveBarcode = await detectBarcodeFromCanvas(
              detectCanvas,
              scanTickRef.current % 2 === 0
            );
            if (!cancelled && liveBarcode) {
              setAutoStatus('detected');
              setAutoProgress(100);
              playScanSuccess(true);
              await captureSnapshot(liveBarcode);
              return;
            }
          }

          if (sampleCtx) {
            sampleCtx.drawImage(video, 0, 0, 48, 36);
            const data = sampleCtx.getImageData(0, 0, 48, 36).data;
            const total = 48 * 36;
            const gray = new Uint8Array(total);
            let sum = 0;
            for (let i = 0; i < total; i++) {
              const g = Math.round(
                data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114
              );
              gray[i] = g;
              sum += g;
            }
            const mean = sum / total;
            let variance = 0;
            for (let i = 0; i < total; i++) {
              const d = gray[i] - mean;
              variance += d * d;
            }
            const stdDev = Math.sqrt(variance / total);

            let diff = 99;
            if (prevFrameRef.current) {
              let diffSum = 0;
              for (let i = 0; i < total; i++) {
                diffSum += Math.abs(gray[i] - prevFrameRef.current[i]);
              }
              diff = diffSum / total;
            }
            prevFrameRef.current = gray;

            if (mean > 24 && stdDev > 16 && diff < 16) {
              steadyTicksRef.current += 1;
              const pct = Math.min(100, Math.round((steadyTicksRef.current / 3) * 100));
              setAutoStatus('holding');
              setAutoProgress(pct);
              if (steadyTicksRef.current >= 3 && !cancelled) {
                setAutoStatus('detected');
                await captureSnapshot();
                return;
              }
            } else {
              steadyTicksRef.current = 0;
              setAutoStatus('scanning');
              setAutoProgress(0);
            }
          }
        } finally {
          busy = false;
        }
      })();
    }, 180);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [cameraActive, autoCapture, captureSnapshot]);

  const handleFileChange = async (file: File) => {
    if (!file.type.startsWith('image/')) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = async () => {
      const { base64, mimeType } = await compressImageDataUrl(String(reader.result || ''), 1280);
      setPreviewUrl(base64);
      await analyzeImage(base64, mimeType);
    };
    reader.readAsDataURL(file);
  };

  const resetFormAndReopenCamera = () => {
    setPreviewUrl(null);
    setName('');
    setFlavor('');
    setSize('');
    setDetails('');
    setBarcode('');
    setBarcodeStatus('verified');
    setCategory('أخرى');
    setStock('1');
    setCostPrice('');
    setSalePrice('');
    setVisionNote('');
    setVisionError('');
    setSendError('');
    setNameUnclear(false);
    setShowFlavorField(false);
    setMatchedProduct(null);
    setMatchType(null);
    setKeepPricing(true);
    void startCamera();
  };

  const handleSendToDesktop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendError('');
    setSentBanner('');

    const cleanName = (matchedProduct ? matchedProduct.name : name).trim();
    if (!cleanName) {
      setNameUnclear(true);
      nameInputRef.current?.focus();
      setSendError(
        language === 'ar'
          ? 'صوّر المنتج أولاً أو أدخل اسمه قبل الإرسال.'
          : 'Scan a product or enter its name before sending.'
      );
      return;
    }

    const qtyNum = Math.max(1, parseInt(stock, 10) || 1);
    const useExistingPrices = Boolean(matchedProduct && keepPricing);

    const finalCostPrice = useExistingPrices
      ? matchedProduct!.costPrice
      : Math.max(0, Number(costPrice) || 0);
    const finalCostCurrency = useExistingPrices ? matchedProduct!.costCurrency : costCurrency;
    const finalSalePrice = useExistingPrices
      ? matchedProduct!.salePrice
      : Number(salePrice);
    const finalSaleCurrency = useExistingPrices ? matchedProduct!.saleCurrency : saleCurrency;

    if (!Number.isFinite(finalSalePrice) || finalSalePrice <= 0) {
      setSendError(
        language === 'ar' ? 'أدخل سعر البيع أولاً.' : 'Please enter a valid sale price.'
      );
      return;
    }

    const trimmedBarcode = barcode.trim();
    const effectiveBarcodeStatus: BarcodeStatus = trimmedBarcode
      ? barcodeStatus === 'generated'
        ? 'generated'
        : 'verified'
      : 'pending_barcode';

    const entry: OutboxEntry = {
      clientEventId: `mob_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      room: roomId,
      product: {
        barcode: trimmedBarcode,
        barcodeStatus: effectiveBarcodeStatus,
        name: cleanName,
        flavor: (matchedProduct ? matchedProduct.flavor : flavor).trim(),
        size: (matchedProduct ? matchedProduct.size : size).trim(),
        details: details.trim() || undefined,
        category,
        stock: qtyNum,
        costPrice: finalCostPrice,
        costCurrency: finalCostCurrency,
        salePrice: finalSalePrice,
        saleCurrency: finalSaleCurrency,
        matchedProductId: matchedProduct?.id,
        keepPricing: matchedProduct ? keepPricing : false,
      },
    };

    setSending(true);
    try {
      const res = await fetch(apiUrl('/api/sync/products', serverUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        deliveredToDesktop?: boolean;
      };
      if (!res.ok) {
        setSendError(
          data.error ||
            (language === 'ar' ? 'تعذر الإرسال إلى الكمبيوتر.' : 'Failed to send to desktop.')
        );
        return;
      }

      playScanSuccess(true);
      setSentCount((c) => c + 1);
      setSentBanner(
        matchedProduct
          ? language === 'ar'
            ? `تمت إضافة +${qtyNum} إلى «${cleanName}»${keepPricing ? ' بنفس التسعير' : ' بتسعير محدث'}`
            : `Added +${qtyNum} to "${cleanName}"${keepPricing ? ' (same pricing)' : ' (updated pricing)'}`
          : data.deliveredToDesktop
          ? language === 'ar'
            ? `تم إرسال «${cleanName}» مباشرة إلى الكمبيوتر`
            : `Sent "${cleanName}" directly to desktop`
          : language === 'ar'
          ? `تم حفظ «${cleanName}» وسيصل للكمبيوتر فور اتصاله`
          : `Saved "${cleanName}" — will arrive when desktop connects`
      );
      window.setTimeout(() => setSentBanner(''), 3600);
      resetFormAndReopenCamera();
    } catch {
      const next = [...loadOutbox(), entry];
      saveOutbox(next);
      setOutboxCount(next.length);
      setSentBanner(
        language === 'ar'
          ? `تم حفظ «${cleanName}» مؤقتاً وسيُرسل فور عودة الإنترنت`
          : `Queued "${cleanName}" offline — will sync automatically`
      );
      window.setTimeout(() => setSentBanner(''), 4000);
      resetFormAndReopenCamera();
    } finally {
      setSending(false);
    }
  };

  // Precomputed dual prices for existing match banner
  const matchedCostDual = matchedProduct
    ? getDualPrices(matchedProduct.costPrice, matchedProduct.costCurrency, exchangeRate, 1000)
    : null;
  const matchedSaleDual = matchedProduct
    ? getDualPrices(matchedProduct.salePrice, matchedProduct.saleCurrency, exchangeRate, 1000)
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      {/* Minimal Mobile Top Bar */}
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="font-display text-sm font-bold leading-tight truncate">
            {t.mobileBrand}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
            {!editingRoom ? (
              <button
                type="button"
                onClick={() => {
                  setRoomDraft(roomId);
                  setEditingRoom(true);
                }}
                className="font-mono font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                dir="ltr"
              >
                {roomId}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = roomDraft.toUpperCase().replace(/[^A-Z0-9]/g, '');
                  if (clean.length >= 4) {
                    setRoomId(clean);
                    try {
                      localStorage.setItem('raseed_mobile_room', clean);
                      window.history.replaceState(
                        {},
                        '',
                        `/?mode=mobile&room=${encodeURIComponent(clean)}`
                      );
                    } catch {
                      // Ignore
                    }
                  }
                  setEditingRoom(false);
                }}
                className="flex items-center gap-1"
              >
                <input
                  type="text"
                  value={roomDraft}
                  onChange={(e) => setRoomDraft(e.target.value)}
                  className="w-20 rounded border border-teal-600 bg-transparent px-1 font-mono text-[11px] outline-none"
                  dir="ltr"
                  autoFocus
                />
                <button
                  type="submit"
                  className="rounded bg-teal-700 px-1.5 py-0.5 text-[10px] text-white cursor-pointer"
                >
                  {language === 'ar' ? 'ربط' : 'Link'}
                </button>
              </form>
            )}
            <span>·</span>
            <span
              className={
                presence.desktopCount > 0
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : 'text-amber-700 dark:text-amber-400'
              }
            >
              {presence.desktopCount > 0
                ? t.connectedToPc
                : connected
                ? t.waitingPc
                : t.connecting}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <PWAInstallButton language={language} showLabel />

          <button
            type="button"
            onClick={onToggleLanguage}
            className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            title={language === 'ar' ? 'Switch to English' : 'التبديل للعربية'}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>{language === 'ar' ? 'EN' : 'عربي'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onExitToDesktop}
            className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            {isRtl ? <ArrowRight className="h-3.5 w-3.5" /> : <ArrowLeft className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{t.backToPc}</span>
          </button>
        </div>
      </header>

      {/* Single Focused Mobile Screen: Camera + Quantity + Pricing Only */}
      <main className="flex-1 w-full max-w-lg mx-auto px-4 py-4 space-y-4">
        {isNative && !serverUrl && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = setApiBase(serverDraft);
              if (clean) setServerUrl(clean);
            }}
            className="rounded-xl border border-teal-500/40 bg-teal-50/70 dark:bg-teal-950/30 p-3.5 space-y-2"
          >
            <p className="text-xs font-semibold text-teal-900 dark:text-teal-200">
              {language === 'ar'
                ? 'أدخل عنوان الكمبيوتر على شبكة Wi-Fi (مثال: http://192.168.1.25:3000)'
                : 'Enter your PC Wi-Fi address (e.g. http://192.168.1.25:3000)'}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={serverDraft}
                onChange={(e) => setServerDraft(e.target.value)}
                placeholder="http://192.168.1.25:3000"
                dir="ltr"
                className="min-w-0 flex-1 rounded-lg border border-teal-600/40 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-xs outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
              >
                {language === 'ar' ? 'حفظ' : 'Save'}
              </button>
            </div>
          </form>
        )}

        {isNative && serverUrl && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] px-3 py-1.5 text-[11px]">
            <span className="font-mono text-slate-600 dark:text-slate-300 truncate" dir="ltr">
              {serverUrl}
            </span>
            <button
              type="button"
              onClick={() => {
                setServerDraft(serverUrl);
                setApiBase('');
                setServerUrl('');
              }}
              className="text-teal-700 dark:text-teal-400 font-semibold shrink-0 cursor-pointer"
            >
              {language === 'ar' ? 'تغيير' : 'Change'}
            </button>
          </div>
        )}

        {!isOnline && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-400/50 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t.offlineBannerMobile}</span>
          </div>
        )}

        {sentBanner && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{sentBanner}</span>
          </div>
        )}

        {/* Camera Stage */}
        <section className="space-y-2.5">
          {cameraActive ? (
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-2xl bg-black aspect-[4/3] border border-slate-800 flex items-center justify-center">
                <video ref={videoRef} playsInline muted className="h-full w-full object-cover" />
                <div className="pointer-events-none absolute inset-6 rounded-xl border-2 border-dashed border-white/55" />

                <div className="pointer-events-none absolute top-3 inset-x-3 flex justify-center">
                  <span className="rounded-lg bg-black/65 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                    {!autoCapture
                      ? language === 'ar'
                        ? 'وضع يدوي — اضغط زر الالتقاط'
                        : 'Manual mode — tap capture'
                      : autoStatus === 'detected'
                      ? language === 'ar'
                        ? 'تم الرصد — جاري قراءة التفاصيل...'
                        : 'Locked — reading details...'
                      : autoStatus === 'holding'
                      ? language === 'ar'
                        ? 'ثبّت الهاتف لحظة — سيتم الالتقاط تلقائياً'
                        : 'Hold steady — capturing automatically'
                      : language === 'ar'
                      ? 'وجّه الكاميرا على العبوة أو الباركود...'
                      : 'Aim at product or barcode...'}
                  </span>
                </div>

                {autoCapture && autoProgress > 0 && (
                  <div className="pointer-events-none absolute bottom-0 inset-x-0 h-1.5 bg-black/40">
                    <div
                      className={`h-full bg-teal-400 transition-all duration-300 ${
                        autoProgress >= 100
                          ? 'w-full'
                          : autoProgress >= 80
                          ? 'w-4/5'
                          : autoProgress >= 60
                          ? 'w-3/5'
                          : autoProgress >= 40
                          ? 'w-2/5'
                          : 'w-1/5'
                      }`}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void captureSnapshot()}
                  className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white hover:bg-teal-800 active:scale-[0.98] transition-all cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>{t.captureBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoCapture((v) => !v)}
                  className={`rounded-xl border px-3 py-3.5 text-xs font-bold whitespace-nowrap cursor-pointer ${
                    autoCapture
                      ? 'border-teal-600/50 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {autoCapture
                    ? language === 'ar'
                      ? 'تلقائي: مفعّل'
                      : 'Auto: ON'
                    : language === 'ar'
                    ? 'يدوي'
                    : 'Manual'}
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] px-3 py-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {t.close}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {previewUrl && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-2.5 flex items-center gap-3">
                  <img
                    src={previewUrl}
                    alt={t.productName}
                    className="h-20 w-20 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                  />
                  <div className="min-w-0 flex-1 text-xs">
                    {analyzing ? (
                      <div className="flex items-center gap-2 font-semibold text-teal-700 dark:text-teal-400">
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                        <span>{t.analyzingBoth}</span>
                      </div>
                    ) : visionError ? (
                      <div className="space-y-1">
                        {visionNote && (
                          <p className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {visionNote}
                          </p>
                        )}
                        <p className="text-amber-700 dark:text-amber-400 font-medium break-words">
                          {visionError}
                        </p>
                      </div>
                    ) : (
                      <p className="text-emerald-700 dark:text-emerald-400 font-medium">
                        {visionNote}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => void startCamera()}
                className="w-full flex items-center justify-center gap-3 rounded-2xl bg-slate-900 dark:bg-slate-100 py-5 text-base sm:text-lg font-bold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white active:scale-[0.99] transition-all shadow-sm cursor-pointer"
              >
                <Camera className="h-6 w-6 shrink-0" />
                <span>{previewUrl ? t.retakePhoto : t.scanBackBtn}</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#121A24] py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Upload className="h-4 w-4 shrink-0" />
                <span>{t.uploadOrCamera}</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileChange(file);
                  e.target.value = '';
                }}
              />

              {cameraError && (
                <p className="text-xs text-center text-amber-700 dark:text-amber-400">
                  {cameraError}
                </p>
              )}
            </div>
          )}
        </section>

        {/* Immediate Entry Card */}
        <form
          ref={formRef}
          onSubmit={(e) => void handleSendToDesktop(e)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] p-4 space-y-4"
        >
          {matchedProduct && matchedCostDual && matchedSaleDual ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-sm">
                    <PackageCheck className="h-4 w-4 shrink-0" />
                    <span>{t.existingBadge}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMatchedProduct(null);
                      setMatchType(null);
                      setKeepPricing(false);
                    }}
                    className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:underline cursor-pointer"
                  >
                    {language === 'ar' ? 'ليست نفس المادة؟' : 'Not same item?'}
                  </button>
                </div>

                <div>
                  <div className="font-bold text-base text-slate-900 dark:text-slate-100">
                    {matchedProduct.name}
                  </div>
                  {(matchedProduct.flavor || matchedProduct.size) && (
                    <div className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {[matchedProduct.flavor, matchedProduct.size].filter(Boolean).join(' · ')}
                    </div>
                  )}
                  <div className="mt-1 flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    <span>
                      {t.currentStock}{' '}
                      <strong className="font-mono text-slate-900 dark:text-slate-100">
                        {matchedProduct.stock}
                      </strong>
                    </span>
                    {matchedProduct.barcode && (
                      <span className="font-mono text-[11px] text-slate-500" dir="ltr">
                        {matchedProduct.barcode}
                      </span>
                    )}
                    {matchType === 'attributes' && (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                        {language === 'ar' ? 'مطابقة بالاسم والحجم' : 'Matched by attributes'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-emerald-500/25 grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.purchasePrice}</div>
                    <div
                      className="font-mono font-bold text-slate-800 dark:text-slate-200 tabular-nums mt-0.5"
                      dir="ltr"
                    >
                      {formatUsd(matchedCostDual.usd)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatLbp(matchedCostDual.lbp, 1000, language)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">{t.salePrice}</div>
                    <div
                      className="font-mono font-bold text-teal-800 dark:text-teal-300 tabular-nums mt-0.5"
                      dir="ltr"
                    >
                      {formatUsd(matchedSaleDual.usd)}
                    </div>
                    <div className="font-mono text-[11px] text-teal-700/80 dark:text-teal-400/80 tabular-nums">
                      {formatLbp(matchedSaleDual.lbp, 1000, language)}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                  {t.addedQtyLabel}
                </label>
                <input
                  ref={stockInputRef}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full rounded-xl border-2 border-teal-600/60 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-2xl font-bold text-center text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setKeepPricing(true)}
                  className={`rounded-xl border-2 px-3 py-3 text-xs font-bold transition-all cursor-pointer ${
                    keepPricing
                      ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-emerald-500/60'
                  }`}
                >
                  {t.keepPricing}
                </button>
                <button
                  type="button"
                  onClick={() => setKeepPricing(false)}
                  className={`rounded-xl border-2 px-3 py-3 text-xs font-bold transition-all cursor-pointer ${
                    !keepPricing
                      ? 'border-amber-600 bg-amber-600 text-white shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500/60'
                  }`}
                >
                  {t.changePricing}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t.productName} *
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (e.target.value.trim()) setNameUnclear(false);
                  }}
                  placeholder={
                    language === 'ar'
                      ? 'مثال: علبة قهوة، سكر، أرز — يُملأ تلقائياً'
                      : 'e.g. Coffee jar, sugar, rice — auto-filled'
                  }
                  className={`w-full rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none transition-colors ${
                    nameUnclear
                      ? 'border-2 border-amber-500 bg-amber-50/70 dark:bg-amber-950/25 focus:border-amber-600'
                      : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:border-teal-600'
                  }`}
                />
                {nameUnclear && (
                  <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{t.productNameHintMissing}</span>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t.sizeLabel}
                </label>
                <input
                  type="text"
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  placeholder={
                    language === 'ar'
                      ? 'مثال: 200غ، 500مل، 1كغ، 12 قطعة'
                      : 'e.g. 200g, 500ml, 1kg, 12 pcs'
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {t.detailsLabel}
                </label>
                <input
                  type="text"
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={
                    language === 'ar'
                      ? 'نوع التحميص، بلد المنشأ، تفاصيل العبوة...'
                      : 'Roast type, origin, pack notes...'
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                />
              </div>

              {showFlavorField || flavor.trim() ? (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    {t.flavorLabel}
                  </label>
                  <input
                    type="text"
                    value={flavor}
                    onChange={(e) => setFlavor(e.target.value)}
                    placeholder={language === 'ar' ? 'اختياري (إن وجدت)' : 'Optional (if applicable)'}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowFlavorField(true)}
                  className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {language === 'ar' ? '+ إضافة نكهة (اختياري)' : '+ Add flavor (optional)'}
                </button>
              )}

              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                  {t.barcodeLabel}
                </label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBarcode(v);
                    setBarcodeStatus(v.trim() ? 'verified' : 'pending_barcode');
                  }}
                  placeholder={
                    language === 'ar'
                      ? 'يُقرأ تلقائياً أو اختر إجراءً أدناه'
                      : 'Auto-read or choose an option below'
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />

                {!barcode.trim() && (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setBarcode(generateUniqueBarcode('EAN13'));
                        setBarcodeStatus('generated');
                      }}
                      className="flex items-center justify-center gap-1 rounded-lg border border-teal-600/40 bg-teal-50/70 dark:bg-teal-950/30 px-2.5 py-2 text-[11px] font-semibold text-teal-800 dark:text-teal-300 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                      <span>{t.genAutoBarcode}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBarcode('');
                        setBarcodeStatus('pending_barcode');
                      }}
                      className={`flex items-center justify-center gap-1 rounded-lg border px-2.5 py-2 text-[11px] font-semibold cursor-pointer ${
                        barcodeStatus === 'pending_barcode'
                          ? 'border-amber-500 bg-amber-100/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0" />
                      <span>{t.savePendingBarcode}</span>
                    </button>
                  </div>
                )}

                {!barcode.trim() && barcodeStatus === 'pending_barcode' && (
                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                    {t.pendingBarcodeSavedNote}
                  </p>
                )}

                {barcode.trim().length >= 4 && (
                  <div className="mt-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2 flex justify-center">
                    <BarcodeSvg
                      value={barcode.trim()}
                      format="EAN13"
                      height={34}
                      width={1.4}
                      fontSize={11}
                      margin={1}
                    />
                  </div>
                )}
              </div>

              <div className="pt-2">
                <label className="block text-sm font-bold text-slate-900 dark:text-slate-100 mb-1.5">
                  {t.qtyLabel}
                </label>
                <input
                  ref={stockInputRef}
                  type="number"
                  inputMode="numeric"
                  min="1"
                  value={stock}
                  onChange={(e) => setStock(e.target.value)}
                  className="w-full rounded-xl border-2 border-teal-600/50 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-xl font-bold text-center text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>
            </div>
          )}

          {(!matchedProduct || !keepPricing) && (
            <div className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t.purchasePrice} ({language === 'ar' ? 'اختياري' : 'optional'})
                  </label>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                    {(['USD', 'LBP'] as Currency[]).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setCostCurrency(cur)}
                        className={`rounded-md px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                          costCurrency === cur
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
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
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder={costCurrency === 'USD' ? '0.00' : '0'}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {t.salePrice} *
                  </label>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                    {(['USD', 'LBP'] as Currency[]).map((cur) => (
                      <button
                        key={cur}
                        type="button"
                        onClick={() => setSaleCurrency(cur)}
                        className={`rounded-md px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                          saleCurrency === cur
                            ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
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
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  placeholder={saleCurrency === 'USD' ? '0.00' : '0'}
                  className="w-full rounded-xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-3 font-mono text-xl font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                  dir="ltr"
                />
              </div>
            </div>
          )}

          {sendError && (
            <p className="text-xs font-semibold text-red-600 dark:text-red-400 text-center">
              {sendError}
            </p>
          )}

          <button
            type="submit"
            disabled={sending || analyzing}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-teal-700 py-4 text-base font-bold text-white hover:bg-teal-800 disabled:opacity-50 active:scale-[0.99] transition-all cursor-pointer"
          >
            {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
            <span>{sending ? t.sending : t.sendToPc}</span>
          </button>

          {(sentCount > 0 || outboxCount > 0) && (
            <div className="flex items-center justify-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {sentCount > 0 && (
                <span>
                  {t.sentCountLabel} {sentCount}
                </span>
              )}
              {outboxCount > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {t.queuedOutboxLabel} {outboxCount}
                </span>
              )}
            </div>
          )}
        </form>
      </main>
    </div>
  );
};
