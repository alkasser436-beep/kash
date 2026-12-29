import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanLine,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  PRODUCT_CATEGORIES,
  type AppSettings,
  type BarcodeFormat,
  type BarcodeStatus,
  type Currency,
  type PendingScan,
  type PriceHistoryEntry,
  type Product,
  type UnitType,
  type VisionProductResult,
} from '../types';
import { localizeCategory, STRINGS } from '../i18n/translations';
import { formatLbp, formatUsd, getDualPrices } from '../utils/currency';
import { generateUniqueBarcode, generateUniquePlu, normalizePluCode, roundQty3 } from '../utils/barcode';
import { detectBarcodeFromCanvas, detectBarcodeLocally } from '../utils/localBarcode';
import { playScanError, playScanSuccess } from '../utils/sound';
import { BarcodeSvg } from './BarcodeSvg';

interface ProductModalProps {
  isOpen: boolean;
  editingProduct: Product | null;
  existingBarcodes: Set<string>;
  existingPlus?: Set<string>;
  prefill?: { barcode?: string; name?: string } | null;
  initialPendingScan?: PendingScan | null;
  initialOpenVision?: boolean;
  initialUnitType?: UnitType;
  settings: AppSettings;
  isOnline: boolean;
  onClose: () => void;
  onSave: (product: Product, resolvedPendingScanId?: string) => Promise<void>;
  onSavePendingScan: (imageBase64: string, mimeType: string, note?: string) => Promise<void>;
}

function compressImageDataUrl(dataUrl: string, maxDim: number = 1280): Promise<{ base64: string; mimeType: string }> {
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
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        resolve({ base64: compressed, mimeType: 'image/jpeg' });
        return;
      }
      resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ base64: dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

export const ProductModal: React.FC<ProductModalProps> = ({
  isOpen,
  editingProduct,
  existingBarcodes,
  existingPlus = new Set(),
  prefill,
  initialPendingScan,
  initialOpenVision = false,
  initialUnitType = 'piece',
  settings,
  isOnline,
  onClose,
  onSave,
  onSavePendingScan,
}) => {
  const lang = settings.language || 'ar';
  const t = STRINGS[lang];
  const [name, setName] = useState('');
  const [flavor, setFlavor] = useState('');
  const [size, setSize] = useState('');
  const [details, setDetails] = useState('');
  const [barcode, setBarcode] = useState('');
  const [barcodeStatus, setBarcodeStatus] = useState<BarcodeStatus>('verified');
  const [barcodeFormat, setBarcodeFormat] = useState<BarcodeFormat>(
    settings.labelSettings?.barcodeFormat || 'EAN13'
  );
  const [unitType, setUnitType] = useState<UnitType>(initialUnitType);
  const [pluCode, setPluCode] = useState('');
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [stock, setStock] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [costCurrency, setCostCurrency] = useState<Currency>('USD');
  const [salePrice, setSalePrice] = useState('');
  const [saleCurrency, setSaleCurrency] = useState<Currency>('USD');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Vision scanner state
  const [showVision, setShowVision] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [autoCapture, setAutoCapture] = useState(true);
  const [autoProgress, setAutoProgress] = useState(0);
  const [autoStatus, setAutoStatus] = useState<'scanning' | 'holding' | 'detected'>('scanning');
  const [cameraError, setCameraError] = useState('');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string>('image/jpeg');
  const [analyzing, setAnalyzing] = useState(false);
  const [visionError, setVisionError] = useState('');
  const [visionSuccess, setVisionSuccess] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [savingOfflineQueue, setSavingOfflineQueue] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);
  const autoCapturingRef = useRef(false);
  const prevFrameRef = useRef<Uint8Array | null>(null);
  const steadyTicksRef = useRef(0);
  const scanTickRef = useRef(0);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setAutoProgress(0);
    setAutoStatus('scanning');
    prevFrameRef.current = null;
    steadyTicksRef.current = 0;
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }

    setFormError('');
    setVisionError('');
    setVisionSuccess('');
    setCameraError('');
    setQueuedNotice(false);
    setPreviewDataUrl(null);
    stopCamera();

    if (editingProduct) {
      setName(editingProduct.name);
      setFlavor(editingProduct.flavor);
      setSize(editingProduct.size);
      setDetails(editingProduct.details || '');
      setBarcode(editingProduct.barcode);
      setBarcodeStatus(
        editingProduct.barcodeStatus ||
          (editingProduct.barcode.trim() ? 'verified' : 'pending_barcode')
      );
      setUnitType(editingProduct.unitType || 'piece');
      setPluCode(editingProduct.pluCode || '');
      setCategory(editingProduct.category || PRODUCT_CATEGORIES[0]);
      setStock(String(editingProduct.stock));
      setCostPrice(editingProduct.costPrice > 0 ? String(editingProduct.costPrice) : '');
      setCostCurrency(editingProduct.costCurrency);
      setSalePrice(editingProduct.salePrice > 0 ? String(editingProduct.salePrice) : '');
      setSaleCurrency(editingProduct.saleCurrency);
      setShowVision(false);
    } else {
      setName(prefill?.name || '');
      setFlavor('');
      setSize('');
      setDetails('');
      setBarcode(prefill?.barcode || '');
      setBarcodeStatus(prefill?.barcode ? 'verified' : 'pending_barcode');
      setUnitType(initialUnitType);
      setPluCode(initialUnitType === 'weight' ? generateUniquePlu(existingPlus) : '');
      setCategory(PRODUCT_CATEGORIES[0]);
      setStock('');
      setCostPrice('');
      setCostCurrency('USD');
      setSalePrice('');
      setSaleCurrency('USD');
      setShowVision(initialOpenVision || Boolean(initialPendingScan));
    }

    const focusTimer = window.setTimeout(() => {
      if (editingProduct) {
        stockInputRef.current?.focus();
      } else if (!initialOpenVision && !initialPendingScan) {
        nameInputRef.current?.focus();
      }
    }, 80);

    return () => {
      window.clearTimeout(focusTimer);
      stopCamera();
    };
  }, [isOpen, editingProduct, prefill, initialPendingScan, initialOpenVision, initialUnitType, existingPlus]);

  // Auto-open live camera when modal is launched specifically for instant scanning
  useEffect(() => {
    if (!isOpen || !initialOpenVision || editingProduct || initialPendingScan) return;
    const timer = window.setTimeout(() => {
      void startCamera();
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialOpenVision, editingProduct, initialPendingScan]);

  // If opened from a queued offline image, auto-load & analyze when online
  useEffect(() => {
    if (!isOpen || !initialPendingScan) return;
    setPreviewDataUrl(initialPendingScan.imageBase64);
    setPreviewMime(initialPendingScan.mimeType || 'image/jpeg');
    void analyzeImage(initialPendingScan.imageBase64, initialPendingScan.mimeType || 'image/jpeg');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPendingScan]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const startCamera = async () => {
    setCameraError('');
    setVisionError('');
    setQueuedNotice(false);
    setPreviewDataUrl(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        lang === 'ar'
          ? 'الكاميرا غير مدعومة في هذا المتصفح. يمكنك رفع صورة من جهازك.'
          : 'Camera is not supported in this browser. You can upload an image instead.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 30);
    } catch {
      setCameraError(
        lang === 'ar'
          ? 'تعذر الوصول إلى الكاميرا. يرجى السماح بالصلاحية من المتصفح أو رفع صورة من الجهاز.'
          : 'Unable to access camera. Please grant browser permission or upload an image.'
      );
      setCameraActive(false);
    }
  };

  const captureSnapshot = async (preDetectedBarcode?: string) => {
    const video = videoRef.current;
    if (!video || autoCapturingRef.current) return;
    autoCapturingRef.current = true;
    try {
      const canvas = document.createElement('canvas');
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const scale = Math.min(1, 1280 / Math.max(vw, vh));
      canvas.width = Math.round(vw * scale);
      canvas.height = Math.round(vh * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      stopCamera();
      setPreviewDataUrl(dataUrl);
      setPreviewMime('image/jpeg');
      await analyzeImage(dataUrl, 'image/jpeg', preDetectedBarcode);
    } finally {
      autoCapturingRef.current = false;
    }
  };

  // Live instant auto-scan loop (reads barcode OR steady package automatically)
  useEffect(() => {
    if (!isOpen || !cameraActive || !autoCapture) {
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
              playScanSuccess(settings.soundEnabled);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, cameraActive, autoCapture]);

  const handleFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setVisionError(
        lang === 'ar'
          ? 'يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP).'
          : 'Please choose a valid image file (JPG, PNG, WEBP).'
      );
      return;
    }
    setVisionError('');
    setVisionSuccess('');
    setQueuedNotice(false);
    stopCamera();

    const reader = new FileReader();
    reader.onload = async () => {
      const rawUrl = String(reader.result || '');
      const { base64, mimeType } = await compressImageDataUrl(rawUrl, 1280);
      setPreviewDataUrl(base64);
      setPreviewMime(mimeType);
      await analyzeImage(base64, mimeType);
    };
    reader.readAsDataURL(file);
  };

  const analyzeImage = async (dataUrl: string, mimeType: string, preDetectedBarcode?: string) => {
    setAnalyzing(true);
    setVisionError('');
    setVisionSuccess('');
    setQueuedNotice(false);

    if (preDetectedBarcode) {
      setBarcode(preDetectedBarcode);
      setBarcodeStatus('verified');
    }

    try {
      const localBarcodePromise = preDetectedBarcode
        ? Promise.resolve(preDetectedBarcode)
        : detectBarcodeLocally(dataUrl);

      if (!isOnline) {
        const localBarcode = await localBarcodePromise;
        if (localBarcode) {
          setBarcode(localBarcode);
          setBarcodeStatus('verified');
          playScanSuccess(settings.soundEnabled);
          setVisionSuccess(
            lang === 'ar'
              ? `تمت قراءة الباركود محلياً (${localBarcode}). أنت غير متصل بالإنترنت — أدخل الاسم والوزن والسعر أو احفظ الصورة للتحليل لاحقاً.`
              : `Barcode read locally (${localBarcode}). You are offline — enter details or save the photo for later analysis.`
          );
        } else {
          playScanError(settings.soundEnabled);
          setVisionError(
            lang === 'ar'
              ? 'أنت غير متصل بالإنترنت حالياً. يمكنك حفظ الصورة لتحليلها لاحقاً أو إدخال البيانات يدوياً.'
              : 'You are offline. Save the image for later analysis or enter details manually.'
          );
        }
        return;
      }

      const [localBarcode, visionResult] = await Promise.all([
        localBarcodePromise,
        (async () => {
          try {
            const res = await fetch('/api/vision/scan-product', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
            });
            const payload = (await res.json()) as Partial<VisionProductResult> & { error?: string };
            return { ok: res.ok, payload };
          } catch {
            return {
              ok: false,
              payload: {
                error:
                  lang === 'ar'
                    ? 'تعذر الاتصال بخدمة تحليل الصور. يمكنك حفظ الصورة محلياً لتحليلها لاحقاً أو الإدخال يدوياً.'
                    : 'Could not reach image analysis service. Save locally for later or enter details manually.',
              },
            };
          }
        })(),
      ]);

      const payload = visionResult.ok ? visionResult.payload : {};
      const resolvedBarcode = (preDetectedBarcode || localBarcode || payload.barcode || '')
        .trim()
        .replace(/\s+/g, '');

      if (resolvedBarcode) {
        setBarcode(resolvedBarcode);
        setBarcodeStatus('verified');
      }

      if (!visionResult.ok) {
        if (resolvedBarcode) {
          playScanSuccess(settings.soundEnabled);
          setVisionSuccess(
            lang === 'ar'
              ? `تمت قراءة الباركود فوراً (${resolvedBarcode}).`
              : `Barcode read immediately (${resolvedBarcode}).`
          );
        } else {
          playScanError(settings.soundEnabled);
        }
        setVisionError(
          visionResult.payload.error ||
            (lang === 'ar'
              ? 'تعذر تحليل الصورة. يمكنك إدخال البيانات يدوياً أو إعادة المحاولة.'
              : 'Could not analyze image. You can enter details manually or try again.')
        );
        return;
      }

      if (payload.name) setName(payload.name);
      if (payload.flavor !== undefined) setFlavor(payload.flavor);
      if (payload.size !== undefined) setSize(payload.size);
      if (payload.details) setDetails(payload.details);
      if (payload.category) setCategory(payload.category);

      const parts = [
        payload.name ? `${lang === 'ar' ? 'المنتج' : 'Product'}: ${payload.name}` : '',
        payload.size ? `${lang === 'ar' ? 'الوزن/الحجم' : 'Weight/Size'}: ${payload.size}` : '',
        payload.flavor ? `${lang === 'ar' ? 'النكهة' : 'Flavor'}: ${payload.flavor}` : '',
        resolvedBarcode ? `${lang === 'ar' ? 'الباركود' : 'Barcode'}: ${resolvedBarcode}` : '',
        payload.details ? payload.details : '',
      ].filter(Boolean);

      playScanSuccess(settings.soundEnabled);
      setVisionSuccess(
        parts.length > 0
          ? lang === 'ar'
            ? `تمت قراءة المنتج فوراً (${parts.join(' · ')}). أكمل الكمية والسعر ثم اضغط Enter.`
            : `Product read immediately (${parts.join(' · ')}). Complete quantity & price, then press Enter.`
          : lang === 'ar'
          ? 'تم تحليل الصورة. يرجى مراجعة الحقول وإكمال الكمية والسعر.'
          : 'Image analyzed. Please review fields and fill in quantity & price.'
      );

      // Move cursor directly to stock quantity field (or name if missing) for rapid entry!
      window.setTimeout(() => {
        if (payload.name) {
          stockInputRef.current?.focus();
          stockInputRef.current?.select();
        } else {
          nameInputRef.current?.focus();
        }
      }, 100);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleQueueOffline = async () => {
    if (!previewDataUrl) return;
    setSavingOfflineQueue(true);
    try {
      await onSavePendingScan(previewDataUrl, previewMime, name.trim() || undefined);
      setQueuedNotice(true);
    } finally {
      setSavingOfflineQueue(false);
    }
  };

  const saleNum = Math.max(0, Number(salePrice) || 0);
  const costNum = Math.max(0, Number(costPrice) || 0);
  const saleDual = getDualPrices(saleNum, saleCurrency, settings.exchangeRate, settings.lbpRounding);
  const costDual = getDualPrices(costNum, costCurrency, settings.exchangeRate, settings.lbpRounding);
  const unitProfitUsd = costNum > 0 ? saleDual.usd - costDual.usd : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = name.trim();
    if (!cleanName) {
      setFormError(lang === 'ar' ? 'يرجى إدخال اسم المنتج.' : 'Please enter the product name.');
      nameInputRef.current?.focus();
      return;
    }

    if (saleNum <= 0) {
      setFormError(
        lang === 'ar' ? 'يرجى إدخال سعر بيع أكبر من صفر.' : 'Please enter a sale price greater than zero.'
      );
      return;
    }

    const stockNum =
      unitType === 'weight'
        ? Math.max(0, roundQty3(Number(stock) || 0))
        : Math.max(0, parseInt(stock, 10) || 0);
    const now = Date.now();
    const trimmedBarcode = barcode.trim();
    const nextPlu =
      unitType === 'weight'
        ? normalizePluCode(pluCode.trim() || generateUniquePlu(existingPlus))
        : undefined;
    const nextBarcodeStatus: BarcodeStatus =
      unitType === 'weight'
        ? 'verified'
        : trimmedBarcode
        ? barcodeStatus === 'generated'
          ? 'generated'
          : 'verified'
        : 'pending_barcode';

    let nextHistory: PriceHistoryEntry[] = editingProduct?.priceHistory
      ? [...editingProduct.priceHistory]
      : [];

    if (editingProduct) {
      const priceChanged =
        editingProduct.costPrice !== costNum ||
        editingProduct.costCurrency !== costCurrency ||
        editingProduct.salePrice !== saleNum ||
        editingProduct.saleCurrency !== saleCurrency;

      if (priceChanged) {
        nextHistory.unshift({
          at: now,
          exchangeRate: settings.exchangeRate,
          oldCostPrice: editingProduct.costPrice,
          oldCostCurrency: editingProduct.costCurrency,
          newCostPrice: costNum,
          newCostCurrency: costCurrency,
          oldSalePrice: editingProduct.salePrice,
          oldSaleCurrency: editingProduct.saleCurrency,
          newSalePrice: saleNum,
          newSaleCurrency: saleCurrency,
          source: 'desktop',
        });
      }
    }

    const product: Product = {
      id: editingProduct?.id || `prod_${now}_${Math.random().toString(36).slice(2, 7)}`,
      barcode: trimmedBarcode,
      barcodeStatus: nextBarcodeStatus,
      name: cleanName,
      flavor: flavor.trim(),
      size: size.trim(),
      details: details.trim() || undefined,
      category: category.trim() || 'أخرى',
      stock: stockNum,
      costPrice: costNum,
      costCurrency,
      salePrice: saleNum,
      saleCurrency,
      unitType,
      pluCode: nextPlu,
      priceHistory: nextHistory.length > 0 ? nextHistory.slice(0, 50) : undefined,
      createdAt: editingProduct?.createdAt || now,
      updatedAt: now,
    };

    setSaving(true);
    try {
      await onSave(product, initialPendingScan?.id);
      stopCamera();
      onClose();
    } catch {
      setFormError(
        lang === 'ar' ? 'حدث خطأ أثناء حفظ المنتج محلياً.' : 'Failed to save product locally.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#121A24] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {editingProduct
                ? lang === 'ar'
                  ? 'تعديل بيانات المنتج'
                  : 'Edit Product'
                : lang === 'ar'
                ? 'إضافة منتج جديد'
                : 'Add New Product'}
            </h2>
            {!editingProduct && (
              <button
                type="button"
                onClick={() => {
                  if (showVision) {
                    stopCamera();
                    setShowVision(false);
                  } else {
                    setShowVision(true);
                  }
                }}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showVision
                    ? 'bg-teal-700 text-white'
                    : 'bg-teal-600/10 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300 hover:bg-teal-600/20'
                }`}
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>{t.scanWithImage}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label={t.close}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* AI Vision Scanner Section */}
          {showVision && (
            <div className="rounded-xl border border-dashed border-teal-600/50 dark:border-teal-500/40 bg-teal-50/30 dark:bg-teal-950/15 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {lang === 'ar' ? 'قراءة بيانات العبوة بالصورة' : 'Read Package from Photo'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {lang === 'ar'
                      ? 'صوّر المنتج بالكاميرا أو ارفع صورة لاستخراج الاسم، النكهة، الحجم، والباركود تلقائياً.'
                      : 'Take a photo or upload an image to extract name, flavor, size, and barcode automatically.'}
                  </p>
                </div>

                {!isOnline && (
                  <span className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    <WifiOff className="h-3.5 w-3.5" />
                    <span>{lang === 'ar' ? 'بدون إنترنت' : 'Offline'}</span>
                  </span>
                )}
              </div>

              {/* Camera Live Feed with Instant Auto-Scan */}
              {cameraActive && (
                <div className="space-y-2">
                  <div className="relative overflow-hidden rounded-lg bg-black aspect-video max-h-64 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="h-full w-full object-contain"
                    />
                    <div className="pointer-events-none absolute inset-4 rounded-lg border-2 border-dashed border-white/55" />
                    <div className="pointer-events-none absolute top-2.5 inset-x-3 flex justify-center">
                      <span className="rounded-lg bg-black/70 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                        {!autoCapture
                          ? lang === 'ar'
                            ? 'وضع يدوي — اضغط زر الالتقاط'
                            : 'Manual mode — tap capture'
                          : autoStatus === 'detected'
                          ? lang === 'ar'
                            ? 'تم الرصد — جاري قراءة الباركود والتفاصيل...'
                            : 'Locked — reading barcode & details...'
                          : autoStatus === 'holding'
                          ? lang === 'ar'
                            ? 'ثبّت المنتج لحظة — جاري الالتقاط تلقائياً'
                            : 'Hold steady — capturing automatically'
                          : lang === 'ar'
                          ? 'وجّه الكاميرا على العبوة أو الباركود للقراءة الفورية...'
                          : 'Aim at product or barcode to read instantly...'}
                      </span>
                    </div>
                    {autoCapture && autoProgress > 0 && (
                      <div className="pointer-events-none absolute bottom-0 inset-x-0 h-1.5 bg-black/40">
                        <div
                          className={`h-full bg-teal-400 transition-all duration-200 ${
                            autoProgress >= 100
                              ? 'w-full'
                              : autoProgress >= 66
                              ? 'w-2/3'
                              : 'w-1/3'
                          }`}
                        />
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void captureSnapshot()}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 py-2 text-xs font-semibold text-white hover:bg-teal-800 cursor-pointer"
                    >
                      <Camera className="h-4 w-4" />
                      <span>{lang === 'ar' ? 'التقاط وقراءة الآن' : 'Capture & Read Now'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoCapture((v) => !v)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        autoCapture
                          ? 'border-teal-600/50 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {autoCapture
                        ? lang === 'ar'
                          ? 'تلقائي: مفعّل'
                          : 'Auto: ON'
                        : lang === 'ar'
                        ? 'يدوي'
                        : 'Manual'}
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {t.cancel}
                    </button>
                  </div>
                </div>
              )}

              {/* Upload / Dropzone or Preview */}
              {!cameraActive && (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFileSelected(file);
                  }}
                  className={`flex flex-col sm:flex-row items-center gap-4 rounded-lg border p-3.5 transition-colors ${
                    isDragging
                      ? 'border-teal-600 bg-teal-100/50 dark:bg-teal-900/30'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/70'
                  }`}
                >
                  {previewDataUrl ? (
                    <img
                      src={previewDataUrl}
                      alt={lang === 'ar' ? 'معاينة صورة المنتج' : 'Product image preview'}
                      className="h-24 w-24 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : null}

                  <div className="flex-1 text-center sm:text-start space-y-2">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <button
                        type="button"
                        onClick={() => void startCamera()}
                        className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-2 text-xs font-medium text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white cursor-pointer"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'التقاط بالكاميرا' : 'Use Camera'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'رفع صورة (Drag & Drop)' : 'Upload Image (Drag & Drop)'}</span>
                      </button>

                      {previewDataUrl && isOnline && !analyzing && (
                        <button
                          type="button"
                          onClick={() => void analyzeImage(previewDataUrl, previewMime)}
                          className="flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-medium text-white hover:bg-teal-800 cursor-pointer"
                        >
                          <ScanLine className="h-3.5 w-3.5" />
                          <span>{lang === 'ar' ? 'إعادة التحليل' : 'Re-analyze'}</span>
                        </button>
                      )}
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFileSelected(file);
                        e.target.value = '';
                      }}
                    />

                    {!previewDataUrl && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {lang === 'ar'
                          ? 'اسحب صورة العبوة وأفلتها هنا (كيس شيبس، عصير، معلبات...) أو افتح الكاميرا.'
                          : 'Drag & drop a package photo here (chips, juice, cans...) or open the camera.'}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Vision Status Messages */}
              {analyzing && (
                <div className="flex items-center gap-2 text-xs font-medium text-teal-800 dark:text-teal-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {lang === 'ar'
                      ? 'جاري تحليل صورة المنتج واستخراج البيانات...'
                      : 'Analyzing product image and extracting details...'}
                  </span>
                </div>
              )}

              {cameraError && (
                <p className="text-xs font-medium text-red-600 dark:text-red-400">{cameraError}</p>
              )}

              {visionSuccess && (
                <div className="flex items-start gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{visionSuccess}</span>
                </div>
              )}

              {visionError && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{visionError}</p>
                  {previewDataUrl && !queuedNotice && !initialPendingScan && (
                    <button
                      type="button"
                      disabled={savingOfflineQueue}
                      onClick={() => void handleQueueOffline()}
                      className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      {savingOfflineQueue
                        ? lang === 'ar'
                          ? 'جاري الحفظ...'
                          : 'Saving...'
                        : lang === 'ar'
                        ? 'حفظ الصورة للتحليل لاحقاً عند عودة الإنترنت'
                        : 'Save image to analyze later when online'}
                    </button>
                  )}
                  {queuedNotice && (
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      {lang === 'ar'
                        ? 'تم حفظ الصورة في قائمة الانتظار (الإعدادات) لتحليلها لاحقاً عند توفر الإنترنت.'
                        : 'Image saved to the offline queue (Settings) for later analysis.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Pricing Unit Type Selector (Piece vs Weight Scale) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              {t.unitTypeLabel}
            </span>
            <div className="inline-flex rounded-lg bg-slate-200/80 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setUnitType('piece')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  unitType === 'piece'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.unitPiece}
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnitType('weight');
                  if (!pluCode.trim()) setPluCode(generateUniquePlu(existingPlus));
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  unitType === 'weight'
                    ? 'bg-teal-700 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.unitWeight}
              </button>
            </div>
          </div>

          {unitType === 'weight' && (
            <div className="rounded-lg border border-teal-600/40 bg-teal-50/40 dark:bg-teal-950/20 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-teal-900 dark:text-teal-300">
                  {t.pluCodeLabel}
                </label>
                <button
                  type="button"
                  onClick={() => setPluCode(generateUniquePlu(existingPlus))}
                  className="inline-flex items-center gap-1 rounded-md border border-teal-600/40 bg-white dark:bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{lang === 'ar' ? 'توليد تلقائي' : 'Auto-assign'}</span>
                </button>
              </div>
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={pluCode}
                onChange={(e) => setPluCode(e.target.value.replace(/\D/g, '').slice(0, 5))}
                placeholder="00101"
                className="w-full rounded-lg border border-teal-600/40 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm font-bold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-700 tabular-nums"
                dir="ltr"
              />
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {t.weightBarcodeHint}
              </p>
            </div>
          )}

          {/* Main Product Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.productName} *
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  unitType === 'weight'
                    ? lang === 'ar'
                      ? 'مثال: بندورة، خيار، تفاح، جبنة عكاوي'
                      : 'e.g. Tomatoes, Apples, Cheese'
                    : lang === 'ar'
                    ? 'مثال: شيبس ماستر، عصير مراعي'
                    : 'e.g. Chips, Mango Juice'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.flavorLabel}
              </label>
              <input
                type="text"
                value={flavor}
                onChange={(e) => setFlavor(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: ملح وخل، مانجو' : 'e.g. Salt & Vinegar, Mango'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.sizeLabel}
              </label>
              <input
                type="text"
                value={size}
                onChange={(e) => setSize(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: 150غ، 1 لتر' : 'e.g. 150g, 1L, 330ml'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.detailsLabel}
              </label>
              <input
                type="text"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'تفاصيل إضافية (بلد المنشأ، المكونات...)'
                    : 'Extra details (origin, pack notes...)'
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              />
            </div>

            <div className="sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.barcodeLabel}
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    value={barcodeFormat}
                    onChange={(e) => setBarcodeFormat(e.target.value as BarcodeFormat)}
                    className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200 outline-none"
                    aria-label={t.barcodeType}
                  >
                    <option value="EAN13">EAN-13</option>
                    <option value="CODE128">Code128</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setBarcode(generateUniqueBarcode(barcodeFormat, existingBarcodes));
                      setBarcodeStatus('generated');
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-teal-600/40 bg-teal-600/10 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-600/20 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>{t.genAutoBarcode}</span>
                  </button>
                </div>
              </div>
              <input
                data-barcode-input="true"
                type="text"
                value={barcode}
                onChange={(e) => {
                  const val = e.target.value;
                  setBarcode(val);
                  setBarcodeStatus(val.trim() ? 'verified' : 'pending_barcode');
                }}
                placeholder="5283001001012"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400 tabular-nums"
                dir="ltr"
              />
              {!barcode.trim() && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                  {t.pendingBarcodeSavedNote}
                </p>
              )}
              {barcode.trim().length >= 4 && (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-2.5">
                  <BarcodeSvg
                    value={barcode.trim()}
                    format={barcodeFormat}
                    height={36}
                    width={1.5}
                    fontSize={11}
                    margin={2}
                  />
                  <span className="text-[11px] text-slate-500 text-end leading-snug">
                    {lang === 'ar' ? (
                      <>
                        جاهز للمسح
                        <br />
                        والطباعة
                      </>
                    ) : (
                      <>
                        Ready to scan
                        <br />& print
                      </>
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t.colCategory}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 dark:focus:border-teal-400"
              >
                {PRODUCT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {localizeCategory(cat, lang)}
                  </option>
                ))}
                {!PRODUCT_CATEGORIES.includes(category as typeof PRODUCT_CATEGORIES[number]) && (
                  <option value={category}>{localizeCategory(category, lang)}</option>
                )}
              </select>
            </div>
          </div>

          {/* Ready-to-type Stock & Dual Currency Pricing */}
          <div className="border-t border-slate-200 dark:border-slate-800 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-teal-800 dark:text-teal-300 mb-1">
                {unitType === 'weight'
                  ? lang === 'ar'
                    ? 'الكمية المتوفرة (كغ)'
                    : 'Available Stock (kg)'
                  : lang === 'ar'
                  ? 'الكمية المتوفرة (المخزون)'
                  : 'Available Quantity (Stock)'}
              </label>
              <input
                ref={stockInputRef}
                type="number"
                min="0"
                step={unitType === 'weight' ? 'any' : '1'}
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                placeholder="0"
                className="w-full rounded-lg border border-teal-600/50 dark:border-teal-500/50 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none focus:border-teal-600 tabular-nums"
                dir="ltr"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {unitType === 'weight'
                  ? lang === 'ar'
                    ? 'تكلفة الكيلو (اختياري)'
                    : 'Cost / kg (optional)'
                  : lang === 'ar'
                  ? 'سعر التكلفة (اختياري)'
                  : 'Cost Price (optional)'}
              </label>
              <div className="flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden focus-within:border-teal-600 dark:focus-within:border-teal-400">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  placeholder="0"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 outline-none tabular-nums"
                  dir="ltr"
                />
                <select
                  value={costCurrency}
                  onChange={(e) => setCostCurrency(e.target.value as Currency)}
                  className="border-s border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                </select>
              </div>
              {costNum > 0 && (
                <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {costCurrency === 'USD'
                    ? formatLbp(costDual.lbp, settings.lbpRounding, lang)
                    : formatUsd(costDual.usd)}
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
                {unitType === 'weight'
                  ? lang === 'ar'
                    ? 'سعر بيع الكيلو *'
                    : 'Sale Price / kg *'
                  : lang === 'ar'
                  ? 'سعر البيع *'
                  : 'Sale Price *'}
              </label>
              <div className="flex rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 overflow-hidden focus-within:border-teal-600 dark:focus-within:border-teal-400">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  placeholder="0"
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 outline-none tabular-nums"
                  dir="ltr"
                />
                <select
                  value={saleCurrency}
                  onChange={(e) => setSaleCurrency(e.target.value as Currency)}
                  className="border-s border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                >
                  <option value="USD">USD</option>
                  <option value="LBP">LBP</option>
                </select>
              </div>
              {saleNum > 0 && (
                <p className="mt-1 font-mono text-[11px] text-teal-700 dark:text-teal-400 tabular-nums">
                  {saleCurrency === 'USD'
                    ? formatLbp(saleDual.lbp, settings.lbpRounding, lang)
                    : formatUsd(saleDual.usd)}
                </p>
              )}
            </div>
          </div>

          {unitProfitUsd !== null && saleNum > 0 && (
            <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-2 tabular-nums">
              <span>
                {unitType === 'weight'
                  ? lang === 'ar'
                    ? 'صافي الربح للكيلو:'
                    : 'Profit per kg:'
                  : lang === 'ar'
                  ? 'صافي الربح للقطعة:'
                  : 'Unit profit:'}
              </span>
              <strong
                className={
                  unitProfitUsd >= 0
                    ? 'font-mono text-emerald-700 dark:text-emerald-400'
                    : 'font-mono text-red-600 dark:text-red-400'
                }
                dir="ltr"
              >
                {formatUsd(unitProfitUsd)}
              </strong>
              <span>·</span>
              <span className="font-mono">
                {formatLbp(unitProfitUsd * settings.exchangeRate, settings.lbpRounding, lang)}
              </span>
            </div>
          )}

          {formError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{formError}</p>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {saving
                ? lang === 'ar'
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : editingProduct
                ? lang === 'ar'
                  ? 'حفظ التعديلات'
                  : 'Save Changes'
                : lang === 'ar'
                ? 'حفظ المنتج (Enter)'
                : 'Save Product (Enter)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
