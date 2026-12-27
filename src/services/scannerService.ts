import type { ProductWithInventory } from '@/types/models';
import { repositories } from '@/data/repositories';
import { analyzeBarcodeInput } from '@/lib/barcode';

export interface ParsedScanPayload {
  valid: boolean;
  code: string;
  sourceType: 'barcode' | 'qr_json' | 'qr_key_value' | 'qr_gs1' | 'invalid';
  raw: string;
  errorMessage?: string;
}

export interface ScanLookupResult {
  status: 'found' | 'not_found' | 'inactive' | 'invalid';
  parsed: ParsedScanPayload;
  product?: ProductWithInventory;
  message: string;
}

const NON_PRODUCT_QR_PREFIXES = [
  'wifi:',
  'mailto:',
  'tel:',
  'sms:',
  'smsto:',
  'geo:',
  'begin:vcard',
  'begin:vevent',
  'bitcoin:',
];

// Parses and validates raw HID keyboard scanner output for retail barcodes and product QR codes.
export function parseScannerPayload(rawInput: string): ParsedScanPayload {
  const raw = rawInput.trim();
  if (!raw) {
    return {
      valid: false,
      code: '',
      sourceType: 'invalid',
      raw,
      errorMessage: 'Empty scan input.',
    };
  }

  const lower = raw.toLowerCase();

  // Reject well known non product QR schemes immediately.
  if (NON_PRODUCT_QR_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return {
      valid: false,
      code: '',
      sourceType: 'invalid',
      raw,
      errorMessage: 'Scanned QR payload is not a product barcode.',
    };
  }

  // Handle JSON encoded QR product payloads.
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const candidate =
        parsed.barcode ?? parsed.gtin ?? parsed.ean ?? parsed.upc ?? parsed.sku ?? parsed.code;
      if (typeof candidate === 'string' || typeof candidate === 'number') {
        const extracted = String(candidate).trim();
        if (isValidRetailCode(extracted)) {
          return { valid: true, code: extracted, sourceType: 'qr_json', raw };
        }
      }
      return {
        valid: false,
        code: '',
        sourceType: 'invalid',
        raw,
        errorMessage: 'JSON QR payload does not contain a valid barcode or SKU field.',
      };
    } catch {
      return {
        valid: false,
        code: '',
        sourceType: 'invalid',
        raw,
        errorMessage: 'Malformed JSON QR payload.',
      };
    }
  }

  // Handle HTTP URLs by accepting only GS1 Digital Link GTIN paths and rejecting arbitrary web URLs.
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    const gs1Match = raw.match(/\/01\/(\d{8,14})(?:\/|\?|$)/);
    if (gs1Match && gs1Match[1]) {
      const normalized = gs1Match[1].replace(/^0+(?=\d{12,13}$)/, '');
      return { valid: true, code: normalized, sourceType: 'qr_gs1', raw };
    }
    return {
      valid: false,
      code: '',
      sourceType: 'invalid',
      raw,
      errorMessage: 'Scanned URL QR code is not a GS1 product barcode.',
    };
  }

  // Handle key value product QR strings such as BARCODE:4800016644801 or SKU=BEV-001.
  const kvMatch = raw.match(/^(?:barcode|gtin|ean|upc|sku|code)\s*[:=]\s*([A-Za-z0-9._-]+)$/i);
  if (kvMatch && kvMatch[1] && isValidRetailCode(kvMatch[1])) {
    return { valid: true, code: kvMatch[1].trim(), sourceType: 'qr_key_value', raw };
  }

  // Validate plain retail barcode or SKU token and reject doubled or concatenated HID scans.
  const analysis = analyzeBarcodeInput(raw);
  if (analysis.status === 'valid') {
    return { valid: true, code: analysis.code, sourceType: 'barcode', raw };
  }

  if (analysis.status === 'duplicate_scan') {
    return {
      valid: false,
      code: '',
      sourceType: 'invalid',
      raw,
      errorMessage: `Duplicate scan detected ("${analysis.code}" scanned twice). Please scan once.`,
    };
  }

  if (analysis.status === 'concatenated_scan') {
    return {
      valid: false,
      code: '',
      sourceType: 'invalid',
      raw,
      errorMessage: 'Multiple barcodes detected in one scan. Please scan one item at a time.',
    };
  }

  return {
    valid: false,
    code: '',
    sourceType: 'invalid',
    raw,
    errorMessage: 'Invalid barcode format. Use 4 to 48 alphanumeric or dash characters.',
  };
}

function isValidRetailCode(value: string): boolean {
  if (value.length < 4 || value.length > 48) return false;
  return /^[A-Za-z0-9._-]+$/.test(value);
}

// Validates a scanner payload and resolves the matching product via the product repository.
export async function lookupScannedCode(rawInput: string): Promise<ScanLookupResult> {
  const parsed = parseScannerPayload(rawInput);
  if (!parsed.valid) {
    return {
      status: 'invalid',
      parsed,
      message: parsed.errorMessage ?? 'Invalid scan payload.',
    };
  }

  const byBarcode = await repositories.products.findByBarcode(parsed.code);
  const product = byBarcode ?? (await repositories.products.findBySku(parsed.code));

  if (!product) {
    return {
      status: 'not_found',
      parsed,
      message: `No registered product matched code "${parsed.code}".`,
    };
  }

  if (!product.isActive) {
    return {
      status: 'inactive',
      parsed,
      product,
      message: `Product "${product.name}" is inactive and cannot be sold.`,
    };
  }

  return {
    status: 'found',
    parsed,
    product,
    message: `Added ${product.name}`,
  };
}
