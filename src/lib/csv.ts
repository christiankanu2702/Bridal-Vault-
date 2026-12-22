import { z } from 'zod';
import { majorToMinor } from './format';

export interface ParsedInventoryRow {
  rowNumber: number;
  data?: {
    sku: string;
    name: string;
    category: string;
    trackingType: 'unique' | 'quantity';
    size: string;
    color: string;
    quantityOnHand: number;
    rentalPriceMinor: number;
    depositMinor: number;
    isPublic: boolean;
    showPublicPricing: boolean;
  };
  errors: string[];
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

const RowHeaderSchema = z.enum([
  'sku',
  'name',
  'category',
  'trackingType',
  'size',
  'color',
  'quantityOnHand',
  'rentalPrice',
  'deposit',
  'isPublic',
  'showPublicPricing',
]);

export function parseInventoryPaste(raw: string): {
  headerError?: string;
  rows: ParsedInventoryRow[];
} {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      headerError:
        'Paste a header row followed by at least one data row. Required columns: sku, name, category, trackingType, size, color, quantityOnHand, rentalPrice, deposit, isPublic, showPublicPricing',
      rows: [],
    };
  }

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rawHeaders = splitDelimitedLine(lines[0], delimiter);
  const requiredHeaders = [
    'sku',
    'name',
    'category',
    'trackingType',
    'size',
    'color',
    'quantityOnHand',
    'rentalPrice',
    'deposit',
  ];

  const missingHeaders = requiredHeaders.filter((h) => !rawHeaders.includes(h));
  if (missingHeaders.length > 0) {
    return {
      headerError: `Missing required columns: ${missingHeaders.join(', ')}. No silent defaults are applied during import.`,
      rows: [],
    };
  }

  const headerIndex = new Map<string, number>();
  rawHeaders.forEach((h, idx) => {
    const check = RowHeaderSchema.safeParse(h);
    if (check.success) headerIndex.set(check.data, idx);
  });

  const rows: ParsedInventoryRow[] = [];
  const seenSkus = new Set<string>();

  for (let i = 1; i < lines.length; i++) {
    const cols = splitDelimitedLine(lines[i], delimiter);
    const get = (k: string) => {
      const idx = headerIndex.get(k);
      return idx !== undefined ? (cols[idx] ?? '').trim() : '';
    };
    const errors: string[] = [];

    const sku = get('sku');
    if (!sku) errors.push('sku is required');
    else if (seenSkus.has(sku.toUpperCase())) errors.push(`duplicate sku "${sku}" in batch`);
    else seenSkus.add(sku.toUpperCase());

    const name = get('name');
    if (!name || name.length < 2) errors.push('name must be at least 2 characters');

    const category = get('category');
    if (!category) errors.push('category is required');

    const trackingRaw = get('trackingType');
    if (trackingRaw !== 'unique' && trackingRaw !== 'quantity') {
      errors.push('trackingType must be "unique" or "quantity"');
    }

    const size = get('size');
    if (!size) errors.push('size is required');

    const color = get('color');
    if (!color) errors.push('color is required');

    const qtyRaw = get('quantityOnHand');
    const qty = Number(qtyRaw);
    if (!qtyRaw || !Number.isInteger(qty) || qty < 0) {
      errors.push('quantityOnHand must be a non-negative integer');
    }
    if (trackingRaw === 'unique' && qty !== 1) {
      errors.push('unique items must have quantityOnHand = 1');
    }

    const rentalMinor = majorToMinor(get('rentalPrice'));
    if (rentalMinor === null) errors.push('rentalPrice must be a valid decimal amount (no currency symbol)');

    const depositMinor = majorToMinor(get('deposit'));
    if (depositMinor === null) errors.push('deposit must be a valid decimal amount (no currency symbol)');

    const isPublicRaw = get('isPublic').toLowerCase();
    if (isPublicRaw !== '' && isPublicRaw !== 'true' && isPublicRaw !== 'false') {
      errors.push('isPublic must be "true" or "false"');
    }

    const showPriceRaw = get('showPublicPricing').toLowerCase();
    if (showPriceRaw !== '' && showPriceRaw !== 'true' && showPriceRaw !== 'false') {
      errors.push('showPublicPricing must be "true" or "false"');
    }

    if (errors.length > 0) {
      rows.push({ rowNumber: i + 1, errors });
    } else {
      rows.push({
        rowNumber: i + 1,
        errors: [],
        data: {
          sku: sku.toUpperCase(),
          name,
          category,
          trackingType: trackingRaw as 'unique' | 'quantity',
          size,
          color,
          quantityOnHand: qty,
          rentalPriceMinor: rentalMinor!,
          depositMinor: depositMinor!,
          isPublic: isPublicRaw === 'true',
          showPublicPricing: showPriceRaw === 'true',
        },
      });
    }
  }

  return { rows };
}

export const CSV_IMPORT_TEMPLATE = [
  'sku,name,category,trackingType,size,color,quantityOnHand,rentalPrice,deposit,isPublic,showPublicPricing',
  'GWN-SILK-08-001,Duchess Satin Off-Shoulder Gown,Gowns,unique,UK 8,Ivory,1,1200.00,600.00,true,true',
  'ACC-VEIL-CAT-001,Cathedral Tulle Veil,Veils,quantity,3m,Ivory,6,180.00,100.00,true,false',
].join('\n');
