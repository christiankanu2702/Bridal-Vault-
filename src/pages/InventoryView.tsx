import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Copy, Layers, Plus, Printer, QrCode, Upload } from 'lucide-react';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import {
  batchImportItems,
  createBundle,
  createCatalogItem,
  deleteCatalogItem,
  saveQrLabelRecord,
  transitionItemState,
  updateCatalogItem,
} from '../services/inventoryService';
import { uploadShopPublicImage } from '../services/shopService';
import { compressImageFile } from '../lib/image';
import { CSV_IMPORT_TEMPLATE, parseInventoryPaste, type ParsedInventoryRow } from '../lib/csv';
import { formatMoney, generateDeterministicSku, humanizeLabel, majorToMinor } from '../lib/format';
import type { Bundle, CatalogItem, ItemState, ItemTrackingType, Role, Shop } from '../types/contracts';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface InventoryViewProps {
  shop: Shop;
  actorUid: string;
  role: Role;
  items: CatalogItem[];
  bundles: Bundle[];
  onRefresh: () => Promise<void>;
}

const ITEM_STATES: ItemState[] = [
  'available',
  'soft_hold',
  'reserved',
  'out',
  'cleaning',
  'alterations',
  'damaged',
  'retired',
];

export function InventoryView({ shop, actorUid, role, items, bundles, onRefresh }: InventoryViewProps) {
  const [subTab, setSubTab] = useState<'items' | 'intake' | 'csv' | 'bundles' | 'labels'>('items');
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | ItemState>('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Fast intake form
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Gowns');
  const [trackingType, setTrackingType] = useState<ItemTrackingType>('unique');
  const [size, setSize] = useState('UK 10');
  const [color, setColor] = useState('Ivory');
  const [quantityOnHand, setQuantityOnHand] = useState(1);
  const [rentalPrice, setRentalPrice] = useState('1200.00');
  const [depositPrice, setDepositPrice] = useState('600.00');
  const [isPublic, setIsPublic] = useState(true);
  const [showPublicPricing, setShowPublicPricing] = useState(true);
  const [isDraft, setIsDraft] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  // CSV paste import
  const [csvRaw, setCsvRaw] = useState('');
  const [csvPreview, setCsvPreview] = useState<{ headerError?: string; rows: ParsedInventoryRow[] } | null>(null);

  // Bundle creation
  const [bundleName, setBundleName] = useState('');
  const [bundleSku, setBundleSku] = useState('');
  const [bundleDesc, setBundleDesc] = useState('');
  const [bundleRental, setBundleRental] = useState('1500.00');
  const [bundleDeposit, setBundleDeposit] = useState('750.00');
  const [bundleSelectedIds, setBundleSelectedIds] = useState<string[]>([]);

  // QR print format
  const [labelFormat, setLabelFormat] = useState<'a4' | 'thermal'>(shop.printFormat);
  const [deleteTarget, setDeleteTarget] = useState<CatalogItem | null>(null);

  const canWrite = role === 'owner' || role === 'staff';
  const canDelete = role === 'owner';

  const activeItems = items.filter((i) => i.state !== 'retired');
  const atQuotaLimit = activeItems.length >= shop.quotas.maxActiveItems;

  const filteredItems = items.filter((i) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      i.name.toLowerCase().includes(q) ||
      i.sku.toLowerCase().includes(q) ||
      i.category.toLowerCase().includes(q);
    const matchState = stateFilter === 'all' || i.state === stateFilter;
    return matchSearch && matchState;
  });

  function clearFeedback() {
    setError('');
    setNotice('');
  }

  async function handleIntakeSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    clearFeedback();
    if (atQuotaLimit) {
      setError(`Active item quota reached (${shop.quotas.maxActiveItems}). Retire items or upgrade your plan.`);
      return;
    }
    const rentalMinor = majorToMinor(rentalPrice);
    const depositMinor = majorToMinor(depositPrice);
    if (rentalMinor === null || depositMinor === null) {
      setError('Enter valid decimal amounts for rental price and deposit (no currency symbol).');
      return;
    }

    setBusy(true);
    try {
      const photoUrls: string[] = [];
      for (const file of pendingFiles) {
        const compressed = await compressImageFile(file, 1400, 0.82);
        const url = await uploadShopPublicImage(shop.id, 'item', compressed.blob, compressed.mimeType);
        photoUrls.push(url);
      }

      const sku = generateDeterministicSku({
        category,
        name,
        size,
        sequence: items.length + 1,
      });

      await createCatalogItem(shop.id, actorUid, role, {
        sku,
        name: name.trim(),
        category: category.trim(),
        trackingType,
        size: size.trim(),
        color: color.trim(),
        quantityOnHand: trackingType === 'unique' ? 1 : Math.max(0, quantityOnHand),
        rentalPriceMinor: rentalMinor,
        depositMinor,
        currency: shop.currency,
        state: 'available',
        isDraft,
        isPublic,
        showPublicPricing,
        photoUrls,
      });

      setName('');
      setPendingFiles([]);
      setNotice(`Saved ${sku} (${isDraft ? 'draft' : 'active catalog item'}).`);
      await onRefresh();
      setSubTab('items');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save item.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDuplicateVariant(item: CatalogItem) {
    clearFeedback();
    setBusy(true);
    try {
      const nextSku = generateDeterministicSku({
        category: item.category,
        name: item.name,
        size: item.size,
        sequence: items.length + 1,
      });
      await createCatalogItem(shop.id, actorUid, role, {
        sku: nextSku,
        name: `${item.name} (Variant)`,
        category: item.category,
        trackingType: item.trackingType,
        size: item.size,
        color: item.color,
        quantityOnHand: item.trackingType === 'unique' ? 1 : item.quantityOnHand,
        rentalPriceMinor: item.rentalPriceMinor,
        depositMinor: item.depositMinor,
        currency: shop.currency,
        state: 'available',
        isDraft: true,
        isPublic: false,
        showPublicPricing: item.showPublicPricing,
        photoUrls: item.photoUrls,
      });
      setNotice(`Created draft variant ${nextSku}. Update size/color and publish when ready.`);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to duplicate variant.');
    } finally {
      setBusy(false);
    }
  }

  function handleValidateCsv() {
    clearFeedback();
    setCsvPreview(parseInventoryPaste(csvRaw));
  }

  async function handleCommitCsv() {
    if (!csvPreview || csvPreview.headerError) return;
    const validRows = csvPreview.rows.filter((r) => r.errors.length === 0 && r.data).map((r) => r.data!);
    if (validRows.length === 0) {
      setError('No valid rows to import. Resolve row errors first.');
      return;
    }
    if (activeItems.length + validRows.length > shop.quotas.maxActiveItems) {
      setError(`Importing ${validRows.length} rows exceeds active item quota (${shop.quotas.maxActiveItems}).`);
      return;
    }
    setBusy(true);
    try {
      const count = await batchImportItems(shop.id, shop.currency, actorUid, role, validRows);
      setNotice(`Imported ${count} validated inventory items.`);
      setCsvRaw('');
      setCsvPreview(null);
      await onRefresh();
      setSubTab('items');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBundle(e: FormEvent) {
    e.preventDefault();
    clearFeedback();
    const rentalMinor = majorToMinor(bundleRental);
    const depositMinor = majorToMinor(bundleDeposit);
    if (rentalMinor === null || depositMinor === null) {
      setError('Enter valid decimal rental and deposit amounts.');
      return;
    }
    if (bundleSelectedIds.length === 0) {
      setError('Select at least one component item for this bundle.');
      return;
    }
    const components = bundleSelectedIds
      .map((id) => items.find((i) => i.id === id))
      .filter((i): i is CatalogItem => Boolean(i))
      .map((i) => ({ itemId: i.id, sku: i.sku, name: i.name, quantity: 1 }));

    setBusy(true);
    try {
      const sku = bundleSku.trim().toUpperCase() || `BND-${String(bundles.length + 1).padStart(3, '0')}`;
      await createBundle(shop.id, actorUid, role, {
        sku,
        name: bundleName.trim(),
        description: bundleDesc.trim(),
        components,
        rentalPriceMinor: rentalMinor,
        depositMinor,
        currency: shop.currency,
        isPublic: true,
        showPublicPricing: true,
        photoUrls: components[0]?.itemId
          ? items.find((i) => i.id === components[0].itemId)?.photoUrls.slice(0, 1) || []
          : [],
      });
      setBundleName('');
      setBundleSku('');
      setBundleDesc('');
      setBundleSelectedIds([]);
      setNotice(`Bundle ${sku} created.`);
      await onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create bundle.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePrintLabels() {
    for (const item of filteredItems.slice(0, 24)) {
      await saveQrLabelRecord(shop.id, item.sku, item.id, labelFormat);
    }
    window.print();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DED4C5] pb-4 no-print">
        <div>
          <p className="text-xs text-[#8C6D38] font-medium">
            {activeItems.length} / {shop.quotas.maxActiveItems} active items · {bundles.length} bundles
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#211D19] mt-0.5">Inventory &amp; QR labels</h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3EDE3] border border-[#DED4C5]">
          {[
            { id: 'items', label: 'Catalog' },
            { id: 'intake', label: 'Fast intake' },
            { id: 'csv', label: 'CSV / TSV import' },
            { id: 'bundles', label: 'Bundles' },
            { id: 'labels', label: 'QR label sheet' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setSubTab(tab.id as typeof subTab);
                clearFeedback();
              }}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                subTab === tab.id ? 'bg-[#FFFFFF] text-[#211D19]' : 'text-[#6E6357] hover:text-[#211D19]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24] no-print" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 border border-[#8C6D38]/40 bg-[#FBF6EC] text-xs text-[#211D19] no-print" role="status">
          {notice}
        </div>
      )}

      {/* Catalog Table */}
      {subTab === 'items' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by SKU, name, or category..."
              className="flex-1 px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
            />
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value as 'all' | ItemState)}
              className="px-3.5 py-2 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
            >
              <option value="all">All states</option>
              {ITEM_STATES.map((s) => (
                <option key={s} value={s}>
                  {humanizeLabel(s)}
                </option>
              ))}
            </select>
            {canWrite && (
              <button
                onClick={() => setSubTab('intake')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add item
              </button>
            )}
          </div>

          <div className="border border-[#DED4C5] bg-[#FFFFFF] overflow-x-auto">
            {filteredItems.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm text-[#3E362E]">No matching inventory items found.</p>
                {canWrite && (
                  <button
                    onClick={() => setSubTab('intake')}
                    className="mt-4 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
                  >
                    Create first item
                  </button>
                )}
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-[#DED4C5] bg-[#F3EDE3]/60 text-xs text-[#6E6357]">
                    <th className="py-2.5 px-4 font-medium">Item</th>
                    <th className="py-2.5 px-4 font-medium">SKU</th>
                    <th className="py-2.5 px-4 font-medium">Tracking / Qty</th>
                    <th className="py-2.5 px-4 font-medium text-right">Rental</th>
                    <th className="py-2.5 px-4 font-medium text-right">Deposit</th>
                    <th className="py-2.5 px-4 font-medium">State</th>
                    <th className="py-2.5 px-4 font-medium">Gallery</th>
                    <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8DFD2]">
                  {filteredItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FAF7F2]">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-12 shrink-0 border border-[#DED4C5] overflow-hidden bg-[#F3EDE3]">
                            <ImageWithFallback
                              src={item.photoUrls[0]}
                              alt={item.name}
                              fallbackTitle={item.sku}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div>
                            <div className="font-medium text-[#211D19] leading-snug">{item.name}</div>
                            <div className="text-xs text-[#6E6357]">
                              {item.category} · {item.size} · {item.color}
                              {item.isDraft ? ' · Draft' : ''}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#211D19] whitespace-nowrap">{item.sku}</td>
                      <td className="py-3 px-4 text-xs text-[#3E362E] tabular-nums whitespace-nowrap">
                        {item.trackingType === 'unique' ? '1-of-1' : `Qty ${item.quantityOnHand}`}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums whitespace-nowrap">
                        {formatMoney(item.rentalPriceMinor, item.currency)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-right tabular-nums whitespace-nowrap">
                        {formatMoney(item.depositMinor, item.currency)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {canWrite ? (
                          <select
                            aria-label={`State for ${item.sku}`}
                            value={item.state}
                            onChange={(e) =>
                              void transitionItemState(
                                shop.id,
                                item.id,
                                e.target.value as ItemState,
                                actorUid,
                                role
                              ).then(onRefresh)
                            }
                            className="px-2 py-1 text-xs border border-[#DED4C5] bg-[#FAF7F2]"
                          >
                            {ITEM_STATES.map((s) => (
                              <option key={s} value={s}>
                                {humanizeLabel(s)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-[#3E362E]">{humanizeLabel(item.state)}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {canWrite ? (
                          <div className="flex flex-col gap-1">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#3E362E]">
                              <input
                                type="checkbox"
                                checked={item.isPublic}
                                onChange={(e) =>
                                  void updateCatalogItem(shop.id, item.id, actorUid, role, {
                                    isPublic: e.target.checked,
                                  }).then(onRefresh)
                                }
                                className="accent-[#211D19]"
                              />
                              Public
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#6E6357]">
                              <input
                                type="checkbox"
                                checked={item.showPublicPricing}
                                onChange={(e) =>
                                  void updateCatalogItem(shop.id, item.id, actorUid, role, {
                                    showPublicPricing: e.target.checked,
                                  }).then(onRefresh)
                                }
                                className="accent-[#211D19]"
                              />
                              Show price
                            </label>
                          </div>
                        ) : (
                          <span className="text-[#6E6357]">{item.isPublic ? 'Public' : 'Private'}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canWrite && (
                          <div className="inline-flex items-center gap-3 text-xs">
                            <button
                              onClick={() => void handleDuplicateVariant(item)}
                              title="Duplicate variant as draft"
                              className="inline-flex items-center gap-1 text-[#3E362E] hover:text-[#8C6D38] cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Variant
                            </button>
                            {canDelete && (
                              <button
                                onClick={() => setDeleteTarget(item)}
                                className="text-[#8F2D24] hover:underline underline-offset-4 cursor-pointer"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Fast Intake Form */}
      {subTab === 'intake' && (
        <form onSubmit={(e) => void handleIntakeSubmit(e)} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-5 max-w-3xl">
          <div>
            <h2 className="text-lg font-semibold text-[#211D19]">Fast intake &amp; multi-photo upload</h2>
            <p className="text-xs text-[#6E6357] mt-1">
              SKU is generated deterministically from category, title, size, and catalog sequence. Photos are compressed automatically in the browser before upload to Cloudinary.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Garment / item name *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Draped Duchess Satin Gown"
                className="w-full px-3.5 py-2 text-sm border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Category *</label>
              <input
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Gowns, Veils, Accessories"
                className="w-full px-3.5 py-2 text-sm border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Tracking type</label>
              <select
                value={trackingType}
                onChange={(e) => {
                  const next = e.target.value as ItemTrackingType;
                  setTrackingType(next);
                  if (next === 'unique') setQuantityOnHand(1);
                }}
                className="w-full px-3.5 py-2 text-sm border border-[#DED4C5] bg-[#FFFFFF]"
              >
                <option value="unique">Unique (1-of-1 serialized garment)</option>
                <option value="quantity">Quantity (veils, hangers, bags, pins)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Quantity on hand</label>
              <input
                type="number"
                min={trackingType === 'unique' ? 1 : 0}
                max={trackingType === 'unique' ? 1 : 10000}
                disabled={trackingType === 'unique'}
                value={quantityOnHand}
                onChange={(e) => setQuantityOnHand(Number(e.target.value))}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DED4C5] disabled:bg-[#F3EDE3]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Size *</label>
              <input
                required
                value={size}
                onChange={(e) => setSize(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Color *</label>
              <input
                required
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Rental price ({shop.currency}) *</label>
              <input
                required
                value={rentalPrice}
                onChange={(e) => setRentalPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DED4C5]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#3E362E] mb-1">Caution deposit ({shop.currency}) *</label>
              <input
                required
                value={depositPrice}
                onChange={(e) => setDepositPrice(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-[#DED4C5]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#3E362E] mb-1.5">
              Photos (JPEG, PNG, WebP — compressed automatically before upload)
            </label>
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#DED4C5] bg-[#FAF7F2] hover:bg-[#F3EDE3] cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Select photos ({pendingFiles.length} chosen)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setPendingFiles(Array.from(e.target.files ?? []))
                }
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-6 text-xs text-[#3E362E]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={isDraft} onChange={(e) => setIsDraft(e.target.checked)} className="accent-[#211D19]" />
              Save as draft item
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} className="accent-[#211D19]" />
              Visible in public /s/{shop.slug} gallery
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={showPublicPricing} onChange={(e) => setShowPublicPricing(e.target.checked)} className="accent-[#211D19]" />
              Show exact price (unchecked = quote only)
            </label>
          </div>

          <button
            type="submit"
            disabled={busy || !canWrite}
            className="px-6 py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Uploading & saving...' : 'Save catalog item'}
          </button>
        </form>
      )}

      {/* CSV / TSV Paste Import */}
      {subTab === 'csv' && (
        <div className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold text-[#211D19]">Strict CSV / TSV paste import</h2>
              <p className="text-xs text-[#6E6357] mt-0.5">
                Every row is validated before write. Missing columns or malformed amounts return row-level errors with zero silent defaults.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCsvRaw(CSV_IMPORT_TEMPLATE)}
              className="px-3 py-1.5 text-xs font-medium border border-[#DED4C5] hover:bg-[#F3EDE3] cursor-pointer"
            >
              Load header template
            </button>
          </div>

          <textarea
            rows={7}
            value={csvRaw}
            onChange={(e) => setCsvRaw(e.target.value)}
            placeholder="Paste tab-separated or comma-separated rows including header..."
            className="w-full px-3.5 py-2.5 text-xs font-mono border border-[#DED4C5] bg-[#FAF7F2]"
          />

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleValidateCsv}
              className="px-4 py-2 text-xs font-medium border border-[#211D19] text-[#211D19] hover:bg-[#F3EDE3] cursor-pointer"
            >
              Validate rows
            </button>
            {csvPreview && !csvPreview.headerError && csvPreview.rows.some((r) => r.errors.length === 0) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCommitCsv()}
                className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer disabled:opacity-50"
              >
                Import {csvPreview.rows.filter((r) => r.errors.length === 0).length} valid rows
              </button>
            )}
          </div>

          {csvPreview?.headerError && (
            <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]">
              {csvPreview.headerError}
            </div>
          )}

          {csvPreview && !csvPreview.headerError && csvPreview.rows.length > 0 && (
            <div className="border border-[#DED4C5] divide-y divide-[#E8DFD2] text-xs">
              {csvPreview.rows.map((r) => (
                <div key={r.rowNumber} className="px-4 py-2.5 flex items-center justify-between gap-4">
                  <span className="font-mono">Row {r.rowNumber}</span>
                  {r.errors.length > 0 ? (
                    <span className="text-[#8F2D24]">{r.errors.join('; ')}</span>
                  ) : (
                    <span className="text-[#211D19]">
                      Valid · {r.data!.sku} · {r.data!.name} ({r.data!.trackingType})
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bundles */}
      {subTab === 'bundles' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <form onSubmit={(e) => void handleCreateBundle(e)} className="border border-[#DED4C5] bg-[#FFFFFF] p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#8C6D38]" />
                <h2 className="text-base font-semibold text-[#211D19]">Create bundle</h2>
              </div>
              <input
                required
                value={bundleName}
                onChange={(e) => setBundleName(e.target.value)}
                placeholder="Complete Bridal Suite"
                className="w-full px-3 py-2 text-sm border border-[#DED4C5]"
              />
              <input
                value={bundleSku}
                onChange={(e) => setBundleSku(e.target.value)}
                placeholder="Optional SKU (e.g. BND-001)"
                className="w-full px-3 py-2 text-sm font-mono border border-[#DED4C5]"
              />
              <input
                value={bundleDesc}
                onChange={(e) => setBundleDesc(e.target.value)}
                placeholder="Includes gown, veil, garment bag..."
                className="w-full px-3 py-2 text-sm border border-[#DED4C5]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  value={bundleRental}
                  onChange={(e) => setBundleRental(e.target.value)}
                  placeholder="Rental price"
                  className="px-3 py-2 text-sm font-mono border border-[#DED4C5]"
                />
                <input
                  required
                  value={bundleDeposit}
                  onChange={(e) => setBundleDeposit(e.target.value)}
                  placeholder="Deposit"
                  className="px-3 py-2 text-sm font-mono border border-[#DED4C5]"
                />
              </div>
              <div className="max-h-44 overflow-y-auto border border-[#DED4C5] divide-y divide-[#E8DFD2]">
                {items.map((item) => (
                  <label key={item.id} className="flex items-center gap-2.5 px-3 py-2 text-xs cursor-pointer hover:bg-[#FAF7F2]">
                    <input
                      type="checkbox"
                      checked={bundleSelectedIds.includes(item.id)}
                      onChange={(e) =>
                        setBundleSelectedIds((prev) =>
                          e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)
                        )
                      }
                      className="accent-[#211D19]"
                    />
                    <span className="font-mono text-[#6E6357]">{item.sku}</span>
                    <span className="text-[#211D19] truncate">{item.name}</span>
                  </label>
                ))}
              </div>
              <button
                type="submit"
                disabled={busy || !canWrite}
                className="w-full py-2.5 text-sm font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50"
              >
                Save bundle
              </button>
            </form>
          </div>
          <div className="lg:col-span-7 space-y-3">
            {bundles.length === 0 ? (
              <div className="border border-[#DED4C5] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6357]">
                No bundles configured yet. Combine gowns with veils or garment bags for partial check-out and split returns.
              </div>
            ) : (
              bundles.map((b) => (
                <div key={b.id} className="border border-[#DED4C5] bg-[#FFFFFF] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-mono text-xs text-[#8C6D38]">{b.sku}</p>
                      <h3 className="font-medium text-[#211D19]">{b.name}</h3>
                      <p className="text-xs text-[#6E6357] mt-1">{b.description}</p>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div>Rental: {formatMoney(b.rentalPriceMinor, b.currency)}</div>
                      <div className="text-[#6E6357]">Deposit: {formatMoney(b.depositMinor, b.currency)}</div>
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-[#E8DFD2] text-xs text-[#3E362E]">
                    Components: {b.components.map((c) => `${c.sku} (${c.name})`).join(' · ')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Printable QR / SKU Label Sheet */}
      {subTab === 'labels' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2 text-xs">
              <QrCode className="w-4 h-4 text-[#8C6D38]" />
              <span className="text-[#3E362E]">Backup garment-bag SKU printed below every QR code</span>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={labelFormat}
                onChange={(e) => setLabelFormat(e.target.value as 'a4' | 'thermal')}
                className="px-3 py-1.5 text-xs border border-[#DED4C5] bg-[#FFFFFF]"
              >
                <option value="a4">A4 label grid</option>
                <option value="thermal">Thermal roll (80mm)</option>
              </select>
              <button
                onClick={() => void handlePrintLabels()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print labels
              </button>
            </div>
          </div>

          <div
            className={`print-sheet bg-[#FFFFFF] border border-[#DED4C5] p-6 ${
              labelFormat === 'thermal'
                ? 'print-thermal max-w-xs grid grid-cols-1 gap-4'
                : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4'
            }`}
          >
            {filteredItems.slice(0, 24).map((item) => (
              <div key={item.id} className="border border-[#DED4C5] p-3 flex flex-col items-center text-center break-inside-avoid">
                <span className="text-[10px] font-medium text-[#6E6357] tracking-wide truncate max-w-full">
                  {shop.name}
                </span>
                <div className="my-2">
                  <QrCodeDisplay value={`${window.location.origin}/s/${shop.slug}?sku=${item.sku}`} size={96} />
                </div>
                <span className="font-mono text-xs font-semibold text-[#211D19]">{item.sku}</span>
                <span className="text-[11px] text-[#3E362E] truncate max-w-full mt-0.5">{item.name}</span>
                <span className="text-[10px] text-[#6E6357]">
                  {item.size} · {item.color}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete catalog item?"
        description={`This permanently removes ${deleteTarget?.sku} (${deleteTarget?.name}) from active inventory and writes an audit record.`}
        confirmLabel="Delete item"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          void deleteCatalogItem(shop.id, deleteTarget.id, actorUid, role)
            .then(onRefresh)
            .finally(() => setDeleteTarget(null));
        }}
      />
    </div>
  );
}
