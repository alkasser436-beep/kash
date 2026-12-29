import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import type { BarcodeFormat } from '../types';
import { isValidEan13 } from '../utils/barcode';

interface BarcodeSvgProps {
  value: string;
  format?: BarcodeFormat;
  height?: number;
  width?: number;
  displayValue?: boolean;
  fontSize?: number;
  margin?: number;
  className?: string;
}

export const BarcodeSvg: React.FC<BarcodeSvgProps> = ({
  value,
  format = 'EAN13',
  height = 44,
  width = 1.6,
  displayValue = true,
  fontSize = 11,
  margin = 2,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const trimmed = (value || '').trim();
    if (!trimmed) {
      svg.innerHTML = '';
      return;
    }

    // Use EAN13 only when input is a valid 13-digit EAN13; otherwise gracefully render CODE128
    const effectiveFormat: BarcodeFormat =
      format === 'EAN13' && isValidEan13(trimmed) ? 'EAN13' : 'CODE128';

    try {
      JsBarcode(svg, trimmed, {
        format: effectiveFormat,
        width,
        height,
        displayValue,
        fontSize,
        font: 'IBM Plex Mono, monospace',
        textMargin: 2,
        margin,
        background: '#ffffff',
        lineColor: '#000000',
        valid: () => {},
      });
    } catch {
      try {
        JsBarcode(svg, trimmed, {
          format: 'CODE128',
          width,
          height,
          displayValue,
          fontSize,
          font: 'IBM Plex Mono, monospace',
          textMargin: 2,
          margin,
          background: '#ffffff',
          lineColor: '#000000',
        });
      } catch {
        svg.innerHTML = '';
      }
    }
  }, [value, format, height, width, displayValue, fontSize, margin]);

  if (!value?.trim()) return null;

  return (
    <svg
      ref={svgRef}
      className={`max-w-full h-auto block ${className}`}
      aria-label={`باركود ${value}`}
    />
  );
};
