import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { useAuth } from '../hooks/useAuth';
import { createShopWithOwner } from '../services/shopService';
import { slugify } from '../lib/format';
import {
  CURRENCY_ALLOWLIST,
  TIMEZONE_OPTIONS,
  isShopReadyToPublish,
  type FulfillmentMode,
  type PrintFormat,
  type Shop,
} from '../types/contracts';

interface OnboardingWizardProps {
  onComplete: (shopId: string) => void;
  onCancel?: () => void;
  onPreviewGallery?: (slug: string) => void;
  onOpenHub?: () => void;
}

const DEFAULT_AGREEMENT = `1. The Client acknowledges receiving all listed garments and accessories in inspected condition.
2. The refundable caution deposit is held separately from the rental fee and returned after post-return inspection, less any confirmed repair or replacement charges.
3. Late returns beyond the agreed date in the shop timezone may incur daily holding fees.`;

export function OnboardingWizard({ onComplete, onCancel, onPreviewGallery, onOpenHub }: OnboardingWizardProps) {
  const { user, registerCreatedShop, joinShopById, enterShop, incompleteShops } = useAuth();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [country, setCountry] = useState('Nigeria');
  const [regionState, setRegionState] = useState('Lagos');
  const [city, setCity] = useState('Victoria Island');
  const [fulfillmentModes, setFulfillmentModes] = useState<FulfillmentMode[]>(['pickup', 'local_courier']);
  const [timezone, setTimezone] = useState<string>(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos'
  );
  const [currency, setCurrency] = useState('NGN');
  const [bufferDaysBefore, setBufferDaysBefore] = useState(1);
  const [bufferDaysAfter, setBufferDaysAfter] = useState(2);
  const [softHoldMinutes, setSoftHoldMinutes] = useState(60);
  const [defaultDepositRate, setDefaultDepositRate] = useState(50);
  const [agreementTemplate, setAgreementTemplate] = useState(DEFAULT_AGREEMENT);
  const [whatsappFooter, setWhatsappFooter] = useState('Please bring your booking reference on pickup day.');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [receiptIncludePhotosDefault, setReceiptIncludePhotosDefault] = useState(true);
  const [printFormat, setPrintFormat] = useState<PrintFormat>('a4');
  const [joinShopId, setJoinShopId] = useState('');
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [createdShop, setCreatedShop] = useState<Shop | null>(null);
  const [copiedShopId, setCopiedShopId] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const readiness = isShopReadyToPublish({
    name,
    slug,
    timezone,
    currency,
    bufferDaysBefore,
    bufferDaysAfter,
    agreementTemplate,
  });

  function toggleFulfillment(mode: FulfillmentMode) {
    setFulfillmentModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setError('');
    if (fulfillmentModes.length === 0) {
      setError('Select at least one fulfillment mode.');
      return;
    }
    if (!readiness.ready) {
      setError(`Complete required defaults: ${readiness.missing.join(', ')}.`);
      return;
    }
    setBusy(true);
    try {
      const shop = await createShopWithOwner({
        ownerUid: user.uid,
        ownerEmail: user.email || '',
        ownerName: user.displayName || user.email || 'Owner',
        name,
        slug,
        country,
        regionState,
        city,
        fulfillmentModes,
        timezone,
        currency,
        bufferDaysBefore,
        bufferDaysAfter,
        softHoldMinutes,
        defaultDepositRate: defaultDepositRate / 100,
        agreementTemplate,
        whatsappFooter,
        whatsappNumber,
        receiptIncludePhotosDefault,
        printFormat,
      });
      registerCreatedShop(shop);
      setCreatedShop(shop);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create shop.');
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenExistingShop() {
    setJoinError('');
    setJoinBusy(true);
    try {
      const res = await joinShopById(joinShopId);
      if (!res.ok || !res.shopId) {
        setJoinError(res.error || 'Unable to open that boutique.');
        return;
      }
      onComplete(res.shopId);
    } finally {
      setJoinBusy(false);
    }
  }

  async function handleCopyCreatedId(shopId: string) {
    try {
      await navigator.clipboard.writeText(shopId);
      setCopiedShopId(true);
      window.setTimeout(() => setCopiedShopId(false), 1800);
    } catch {
      // Clipboard may be restricted
    }
  }

  if (createdShop) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] text-[#211D19] flex flex-col">
        <header className="border-b border-[#DED4C5] bg-[#FAF7F2]">
          <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
            <BrandLogo />
            {onOpenHub && (
              <button
                type="button"
                onClick={onOpenHub}
                className="text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer whitespace-nowrap"
              >
                My boutiques
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-6 py-12 sm:py-16 flex flex-col justify-center">
          <div className="border border-[#DED4C5] bg-[#FFFFFF] p-8 sm:p-10">
            <div className="w-10 h-10 bg-[#211D19] text-[#FAF7F2] flex items-center justify-center mb-6">
              <Check className="w-5 h-5" />
            </div>
            <p className="text-xs font-medium text-[#8C6D38] mb-2">Boutique created</p>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#211D19] [text-wrap:balance]">
              {createdShop.name} is ready
            </h1>
            <p className="mt-3 text-sm text-[#6E6357] leading-relaxed">
              Your workspace, owner membership, and default rules are saved. Enter your boutique below to add inventory, take bookings, and record ledger entries.
            </p>

            <div className="mt-6 border-t border-b border-[#E8DFD2] divide-y divide-[#E8DFD2] text-sm">
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs text-[#6E6357]">Shop ID (share with invited staff)</span>
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-xs text-[#211D19] truncate">{createdShop.id}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopyCreatedId(createdShop.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6D38] hover:text-[#211D19] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedShopId ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="text-xs text-[#6E6357]">Defaults</span>
                <span className="text-xs text-[#211D19]">
                  <span className="font-mono tabular-nums">{createdShop.currency}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{createdShop.timezone}</span>
                  <span aria-hidden="true"> · </span>
                  <span className="tabular-nums">
                    {createdShop.bufferDaysBefore}d before / {createdShop.bufferDaysAfter}d after
                  </span>
                </span>
              </div>
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <span className="text-xs text-[#6E6357]">Public gallery URL</span>
                <span className="text-xs text-[#211D19] font-mono">
                  /s/{createdShop.slug}{' '}
                  <span className="font-sans text-[#6E6357]">(unpublished until enabled in Settings)</span>
                </span>
              </div>
            </div>

            <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  enterShop(createdShop.id);
                  onComplete(createdShop.id);
                }}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap"
              >
                Enter boutique workspace
                <ArrowRight className="w-4 h-4" />
              </button>
              {onPreviewGallery && (
                <button
                  type="button"
                  onClick={() => onPreviewGallery(createdShop.slug)}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-3 text-sm font-medium border border-[#DED4C5] text-[#211D19] hover:bg-[#F3EDE3] transition-colors cursor-pointer whitespace-nowrap"
                >
                  Preview gallery
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-[#E8DFD2] flex flex-wrap items-center justify-between gap-3 text-xs text-[#6E6357]">
              <span>You can switch or return to all your boutiques anytime from the workspace sidebar.</span>
              <button
                type="button"
                onClick={() => {
                  setCreatedShop(null);
                  setName('');
                  setSlug('');
                  setSlugTouched(false);
                }}
                className="text-[#211D19] underline underline-offset-4 hover:text-[#8C6D38] cursor-pointer whitespace-nowrap"
              >
                Create another boutique
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2]">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <BrandLogo />
          {onCancel && (
            <button
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6357] hover:text-[#211D19] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to workspace
            </button>
          )}
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-10">
        <p className="text-xs font-medium text-[#8C6D38] mb-2">Shop onboarding</p>
        <h1 className="font-display text-4xl font-semibold text-[#211D19]">
          Configure your boutique defaults
        </h1>
        <p className="mt-2 text-sm text-[#6E6357] max-w-2xl">
          Every rental, ledger entry, receipt, and public gallery under <code className="font-mono text-xs">/s/&#123;slug&#125;</code> inherits these persisted shop settings. Currency is locked per ledger entry at write time.
        </p>

        {/* Incomplete owned boutique alert if any */}
        {incompleteShops.length > 0 && onOpenHub && (
          <div className="mt-6 p-4 border border-[#8C6D38]/50 bg-[#F3EDE3]/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#3E362E]">
              <span className="font-semibold text-[#211D19]">
                {incompleteShops.length === 1
                  ? `We found an unfinished boutique: ${incompleteShops[0].name}.`
                  : `We found ${incompleteShops.length} unfinished boutiques under your account.`}
              </span>{' '}
              You can finish setting it up and enter right away instead of creating a duplicate.
            </div>
            <button
              type="button"
              onClick={onOpenHub}
              className="px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              View my boutiques
            </button>
          </div>
        )}

        {/* Join existing shop ID option for invited staff */}
        <div className="mt-6 p-4 border border-[#DED4C5] bg-[#F3EDE3]/60">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div className="flex-1">
              <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="join-shop-id">
                Invited to an existing boutique? Enter its Shop ID
              </label>
              <input
                id="join-shop-id"
                type="text"
                value={joinShopId}
                onChange={(e) => {
                  setJoinShopId(e.target.value);
                  if (joinError) setJoinError('');
                }}
                placeholder="shop_maison_elara_..."
                className="w-full px-3 py-2 text-sm bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] font-mono"
              />
            </div>
            <button
              type="button"
              disabled={joinBusy || !joinShopId.trim()}
              onClick={() => void handleOpenExistingShop()}
              className="px-4 py-2 text-sm font-medium border border-[#211D19] text-[#211D19] hover:bg-[#FFFFFF] cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {joinBusy ? 'Checking access...' : 'Verify & open shop'}
            </button>
          </div>
          {joinError && (
            <div className="mt-3 p-2.5 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
              {joinError}
            </div>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-8 space-y-8">
          <section className="border-t border-[#DED4C5] pt-6">
            <h2 className="text-base font-semibold text-[#211D19] mb-4">01. Boutique identity &amp; location</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-name">
                  Boutique name *
                </label>
                <input
                  id="shop-name"
                  required
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (!slugTouched) setSlug(slugify(e.target.value));
                  }}
                  placeholder="Maison Aurelia Bridal"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-slug">
                  Public gallery slug *
                </label>
                <div className="flex items-stretch">
                  <span className="px-3 flex items-center text-xs font-mono bg-[#F3EDE3] border border-r-0 border-[#DED4C5] text-[#6E6357]">
                    /s/
                  </span>
                  <input
                    id="shop-slug"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(slugify(e.target.value));
                    }}
                    placeholder="maison-aurelia"
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FFFFFF] border border-[#DED4C5]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-country">
                  Country
                </label>
                <input
                  id="shop-country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-region">
                  Region / State
                </label>
                <input
                  id="shop-region"
                  value={regionState}
                  onChange={(e) => setRegionState(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-city">
                  City
                </label>
                <input
                  id="shop-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-whatsapp">
                  WhatsApp handover phone
                </label>
                <input
                  id="shop-whatsapp"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="+2348012345678"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
            </div>
          </section>

          <section className="border-t border-[#DED4C5] pt-6">
            <h2 className="text-base font-semibold text-[#211D19] mb-4">02. Timezone, currency &amp; buffer rules</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-tz">
                  IANA timezone *
                </label>
                <select
                  id="shop-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                >
                  {Array.from(new Set([timezone, ...TIMEZONE_OPTIONS])).map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-currency">
                  Currency allowlist *
                </label>
                <select
                  id="shop-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                >
                  {CURRENCY_ALLOWLIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-deposit">
                  Default deposit rate (%)
                </label>
                <input
                  id="shop-deposit"
                  type="number"
                  min={0}
                  max={100}
                  value={defaultDepositRate}
                  onChange={(e) => setDefaultDepositRate(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-buf-before">
                  Buffer days before event *
                </label>
                <input
                  id="shop-buf-before"
                  type="number"
                  min={0}
                  max={30}
                  value={bufferDaysBefore}
                  onChange={(e) => setBufferDaysBefore(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-buf-after">
                  Buffer days after event *
                </label>
                <input
                  id="shop-buf-after"
                  type="number"
                  min={0}
                  max={30}
                  value={bufferDaysAfter}
                  onChange={(e) => setBufferDaysAfter(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-hold">
                  Soft hold expiry (minutes)
                </label>
                <input
                  id="shop-hold"
                  type="number"
                  min={10}
                  max={1440}
                  value={softHoldMinutes}
                  onChange={(e) => setSoftHoldMinutes(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
            </div>

            <div className="mt-5">
              <span className="block text-xs font-medium text-[#3E362E] mb-2">Fulfillment modes</span>
              <div className="flex flex-wrap gap-3">
                {(['pickup', 'local_courier', 'waybill'] as FulfillmentMode[]).map((m) => {
                  const active = fulfillmentModes.includes(m);
                  return (
                    <button
                      type="button"
                      key={m}
                      onClick={() => toggleFulfillment(m)}
                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#211D19] text-[#FAF7F2] border-[#211D19]'
                          : 'bg-[#FFFFFF] text-[#3E362E] border-[#DED4C5] hover:bg-[#F3EDE3]'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5" />}
                      {m === 'pickup' ? 'In-shop pickup' : m === 'local_courier' ? 'Local courier' : 'Waybill dispatch'}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="border-t border-[#DED4C5] pt-6">
            <h2 className="text-base font-semibold text-[#211D19] mb-4">03. Agreement snapshot &amp; print format</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-agreement">
                  Rental agreement template * (versioned onto each booking)
                </label>
                <textarea
                  id="shop-agreement"
                  rows={5}
                  required
                  value={agreementTemplate}
                  onChange={(e) => setAgreementTemplate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5] leading-relaxed"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#3E362E] mb-1" htmlFor="shop-wa-footer">
                  WhatsApp handover footer
                </label>
                <input
                  id="shop-wa-footer"
                  value={whatsappFooter}
                  onChange={(e) => setWhatsappFooter(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFFFF] border border-[#DED4C5]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <label className="inline-flex items-center gap-2 text-sm text-[#3E362E] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={receiptIncludePhotosDefault}
                    onChange={(e) => setReceiptIncludePhotosDefault(e.target.checked)}
                    className="accent-[#211D19]"
                  />
                  Include item photos on receipts by default
                </label>

                <div className="inline-flex items-center border border-[#DED4C5] bg-[#FFFFFF]">
                  {(['a4', 'thermal'] as PrintFormat[]).map((fmt) => (
                    <button
                      type="button"
                      key={fmt}
                      onClick={() => setPrintFormat(fmt)}
                      className={`px-4 py-1.5 text-xs font-medium cursor-pointer ${
                        printFormat === fmt ? 'bg-[#211D19] text-[#FAF7F2]' : 'text-[#3E362E]'
                      }`}
                    >
                      {fmt === 'a4' ? 'A4 / PDF receipts' : 'Thermal 80mm slip'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <div className="border-t border-[#DED4C5] pt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-[#6E6357]">
              {readiness.ready ? (
                <span className="text-[#211D19] font-medium">Readiness check passed — ready to publish once created.</span>
              ) : (
                <span>Required to publish /s/&#123;slug&#125;: {readiness.missing.join(', ')}</span>
              )}
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-3 text-sm font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Creating boutique...' : 'Create shop workspace'}
            </button>
          </div>

          {error && (
            <div className="p-3 border border-[#8F2D24]/30 bg-[#FDF3F2] text-xs text-[#8F2D24]" role="alert">
              {error}
            </div>
          )}
        </form>
      </main>
    </div>
  );
}
