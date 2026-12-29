import { useEffect, useRef } from 'react';

/**
 * Listens globally for USB / Bluetooth HID barcode scanner bursts.
 * Hardware scanners type characters rapidly (< 45ms apart) and end with Enter.
 * Captures barcodes even when no input field is focused.
 */
export function useBarcodeScanner(onScan: (barcode: string) => void, enabled: boolean = true) {
  const callbackRef = useRef(onScan);
  callbackRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastKeyTime = 0;
    let resetTimer: number | null = null;

    const clearBuffer = () => {
      buffer = '';
      if (resetTimer !== null) {
        window.clearTimeout(resetTimer);
        resetTimer = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore modifier combos
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toLowerCase();
      const isTypingInForm =
        tagName === 'input' || tagName === 'textarea' || tagName === 'select' || Boolean(target?.isContentEditable);

      // Let focused inputs (e.g. POS search box or Product Modal barcode field) handle their own scanner input cleanly
      if (isTypingInForm) {
        clearBuffer();
        return;
      }

      const now = Date.now();
      const gap = now - lastKeyTime;

      if (e.key === 'Enter') {
        if (buffer.length >= 4 && gap < 150) {
          e.preventDefault();
          e.stopPropagation();
          const scanned = buffer.trim();
          clearBuffer();
          callbackRef.current(scanned);
          return;
        }
        clearBuffer();
        return;
      }

      if (e.key.length === 1 && /^[0-9A-Za-z\-_]$/.test(e.key)) {
        if (lastKeyTime > 0 && gap > 65) {
          // Human typing speed — restart buffer
          buffer = e.key;
        } else {
          buffer += e.key;
        }
        lastKeyTime = now;

        if (resetTimer !== null) window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          buffer = '';
        }, 120);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      clearBuffer();
    };
  }, [enabled]);
}
