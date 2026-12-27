import { useCallback, useRef, useState } from 'react';
import type React from 'react';
import { toast } from 'sonner';
import {
  analyzeBarcodeInput,
  findDuplicateProductBarcode,
  type BarcodeProductCandidate,
} from '@/lib/barcode';

export interface BarcodeFieldNotice {
  type: 'error' | 'warning';
  message: string;
}

interface UseBarcodeFieldGuardOptions {
  existingProducts: BarcodeProductCandidate[];
  excludeProductId?: string;
  setBarcodeValue: (value: string) => void;
}

// Guards product barcode inputs against doubled HID scans and existing catalog duplicates.
export function useBarcodeFieldGuard({
  existingProducts,
  excludeProductId,
  setBarcodeValue,
}: UseBarcodeFieldGuardOptions) {
  const [barcodeNotice, setBarcodeNotice] = useState<BarcodeFieldNotice | null>(null);
  const lastCommittedRef = useRef<string>('');

  const resetGuard = useCallback((initialCode = '') => {
    setBarcodeNotice(null);
    lastCommittedRef.current = initialCode.trim();
  }, []);

  const checkCatalogConflict = useCallback(
    (code: string) => findDuplicateProductBarcode(existingProducts, code, excludeProductId),
    [existingProducts, excludeProductId]
  );

  const handleBarcodeChange = useCallback(
    (rawValue: string, inputEl?: HTMLInputElement | null) => {
      const analysis = analyzeBarcodeInput(rawValue);

      if (analysis.status === 'empty') {
        setBarcodeNotice(null);
        lastCommittedRef.current = '';
        return;
      }

      if (analysis.status === 'duplicate_scan') {
        setBarcodeValue(analysis.code);
        lastCommittedRef.current = analysis.code;
        const match = checkCatalogConflict(analysis.code);
        const msg = match
          ? `Barcode "${analysis.code}" already exists for "${match.name}".`
          : `Barcode "${analysis.code}" was scanned twice. Kept single code.`;
        setBarcodeNotice({ type: 'error', message: msg });
        toast.error(msg);
        window.requestAnimationFrame(() => inputEl?.select());
        return;
      }

      if (analysis.status === 'concatenated_scan') {
        setBarcodeNotice({
          type: 'error',
          message:
            analysis.message ??
            'Multiple barcodes detected in one input. Clear and scan one barcode at a time.',
        });
        return;
      }

      if (analysis.status === 'valid') {
        const match = checkCatalogConflict(analysis.code);
        if (match) {
          setBarcodeNotice({
            type: 'error',
            message: `Barcode "${analysis.code}" already exists for "${match.name}".`,
          });
          return;
        }
      }

      setBarcodeNotice(null);
    },
    [checkCatalogConflict, setBarcodeValue]
  );

  const handleBarcodeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();

      const inputEl = e.currentTarget;
      const analysis = analyzeBarcodeInput(inputEl.value);

      if (analysis.status === 'empty') {
        setBarcodeNotice(null);
        lastCommittedRef.current = '';
        return;
      }

      if (analysis.status === 'duplicate_scan') {
        setBarcodeValue(analysis.code);
        lastCommittedRef.current = analysis.code;
        const match = checkCatalogConflict(analysis.code);
        const msg = match
          ? `Barcode "${analysis.code}" already exists for "${match.name}".`
          : `Barcode "${analysis.code}" was scanned twice. Kept single code.`;
        setBarcodeNotice({ type: 'error', message: msg });
        toast.error(msg);
        window.requestAnimationFrame(() => inputEl.select());
        return;
      }

      if (analysis.status === 'concatenated_scan' || analysis.status === 'invalid') {
        const msg = analysis.message ?? 'Invalid barcode format.';
        setBarcodeNotice({ type: 'error', message: msg });
        toast.error(msg);
        inputEl.select();
        return;
      }

      const match = checkCatalogConflict(analysis.code);
      if (match) {
        const msg = `Barcode "${analysis.code}" already exists for "${match.name}".`;
        setBarcodeNotice({ type: 'error', message: msg });
        toast.error(msg);
        lastCommittedRef.current = analysis.code;
        inputEl.select();
        return;
      }

      if (
        lastCommittedRef.current &&
        lastCommittedRef.current.toLowerCase() === analysis.code.toLowerCase()
      ) {
        const msg = `Barcode "${analysis.code}" is already entered in this field.`;
        setBarcodeNotice({ type: 'warning', message: msg });
        toast.warning(msg);
      } else {
        setBarcodeNotice(null);
        lastCommittedRef.current = analysis.code;
      }
      inputEl.select();
    },
    [checkCatalogConflict, setBarcodeValue]
  );

  const validateBeforeSubmit = useCallback(
    (rawValue: string): string | null => {
      const analysis = analyzeBarcodeInput(rawValue);
      if (analysis.status === 'empty') return null;
      if (analysis.status === 'duplicate_scan') {
        setBarcodeValue(analysis.code);
        const match = checkCatalogConflict(analysis.code);
        const msg = match
          ? `Barcode "${analysis.code}" already exists for "${match.name}".`
          : `Barcode "${analysis.code}" was scanned twice. Please confirm the single code before saving.`;
        setBarcodeNotice({ type: 'error', message: msg });
        return msg;
      }
      if (analysis.status !== 'valid') {
        const msg = analysis.message ?? 'Invalid barcode format.';
        setBarcodeNotice({ type: 'error', message: msg });
        return msg;
      }
      const match = checkCatalogConflict(analysis.code);
      if (match) {
        const msg = `Barcode "${analysis.code}" already exists for "${match.name}".`;
        setBarcodeNotice({ type: 'error', message: msg });
        return msg;
      }
      return null;
    },
    [checkCatalogConflict, setBarcodeValue]
  );

  return {
    barcodeNotice,
    resetGuard,
    handleBarcodeChange,
    handleBarcodeKeyDown,
    validateBeforeSubmit,
  };
}
