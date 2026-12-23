import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, MessageSquare } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { QrCodeDisplay } from '../components/QrCodeDisplay';
import { resolvePublicShopBySlug } from '../services/shopService';
import { listPublicShopItems } from '../services/inventoryService';
import { formatMoney, todayInTimezone } from '../lib/format';
import type { CatalogItem, FulfillmentMode, Shop } from '../types/contracts';

interface PublicStorefrontProps {
  slug: string;
  onNavigate: (path: string) => void;
}

export function PublicStorefront({ slug, onNavigate }: PublicStorefrontProps) {
  const [state, setState] = useState<'loading' | 'found' | 'suspended' | 'not_found'>('loading');
  const [shop, setShop] = useState<Shop | null>(null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [selectedItem, setSelectedItem] = useState<CatalogItem | null>(null);

  // Date-first availability & request state
  const [kind, setKind] = useState<'rental' | 'fitting'>('rental');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>('pickup');
  const [humanCheck, setHumanCheck] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState('');
  const [reqReceipt, setReqReceipt] = useState<{ referenceCode: string; softHoldExpiresAt: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setState('loading');
      const res = await resolvePublicShopBySlug(slug);
      if (cancelled) return;
      if (res.state === 'redirect' && res.redirectToSlug) {
        onNavigate(`/s/${res.redirectToSlug}`);
        return;
      }
      if (res.state === 'suspended') {
        setState('suspended');
        return;
      }
      if (res.state === 'not_found' || !res.shop) {
        setState('not_found');
        return;
      }
      setShop(res.shop);
      const today = todayInTimezone(res.shop.timezone);
      setStartDate(today);
      setEndDate(today);
      setFulfillmentMode(res.shop.fulfillmentModes[0] || 'pickup');

      // Apply optional noindex meta tag
      if (res.shop.noindex) {
        let meta = document.querySelector('meta[name="robots"]');
        if (!meta) {
          meta = document.createElement('meta');
          meta.setAttribute('name', 'robots');
          document.head.appendChild(meta);
        }
        meta.setAttribute('content', 'noindex, nofollow');
      }

      const publicItems = await listPublicShopItems(res.shop.id).catch(() => [] as CatalogItem[]);
      if (!cancelled) {
        setItems(publicItems);
        setState('found');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [slug, onNavigate]);

  async function handleSubmitRequest(e: FormEvent) {
    e.preventDefault();
    if (!shop) return;
    setReqError('');
    setReqBusy(true);
    try {
      const resp = await fetch('/api/public/booking-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopId: shop.id,
          shopStatus: shop.status,
          customerName,
          customerPhone,
          customerEmail,
          kind,
          startDate,
          endDate,
          fulfillmentMode,
          honeypot,
          challengeToken: humanCheck ? `verified_${Date.now()}` : '',
          proofMeta: proofFile ? { mimeType: proofFile.type, sizeBytes: proofFile.size } : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not submit request.');
      setReqReceipt({
        referenceCode: data.referenceCode,
        softHoldExpiresAt: data.softHoldExpiresAt,
      });
    } catch (err: unknown) {
      setReqError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setReqBusy(false);
    }
  }

  if (state === 'loading') {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center">
        <div className="w-40 h-6 bg-[#E8DFD2] animate-pulse" />
      </div>
    );
  }

  // Non-leaking fallback for suspended or unpublished shops
  if (state === 'suspended' || state === 'not_found' || !shop) {
    return (
      <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-[#DED4C5] bg-[#FFFFFF] p-10 text-center space-y-4">
          <BrandLogo />
          <h1 className="font-display text-3xl font-semibold text-[#211D19]">Temporarily Unavailable</h1>
          <p className="text-sm text-[#6E6357]">
            This storefront gallery is currently unavailable. Please check back later or contact the boutique directly.
          </p>
          <button
            onClick={() => onNavigate('/')}
            className="mt-2 px-5 py-2 text-xs font-medium border border-[#DED4C5] hover:bg-[#F3EDE3] cursor-pointer"
          >
            Return to BridalVault
          </button>
        </div>
      </div>
    );
  }

  const publicUrl = `${window.location.origin}/s/${shop.slug}`;

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#211D19]">
      <header className="border-b border-[#DED4C5] bg-[#FAF7F2] sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <span className="font-display text-2xl font-semibold text-[#211D19] truncate">{shop.name}</span>
          {shop.whatsappNumber && (
            <a
              href={`https://wa.me/${shop.whatsappNumber.replace(/[^\d]/g, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#211D19] border border-[#DED4C5] px-3.5 py-2 hover:bg-[#F3EDE3] whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5 text-[#8C6D38]" />
              WhatsApp boutique
            </a>
          )}
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
        {/* Boutique Intro & Date-First Filter */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start border-b border-[#DED4C5] pb-10">
          <div className="lg:col-span-7 space-y-3">
            <p className="text-xs font-medium text-[#8C6D38]">
              {[shop.city, shop.regionState, shop.country].filter(Boolean).join(', ')} · Timezone: {shop.timezone}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold text-[#211D19] leading-tight">
              {shop.name}
            </h1>
            {shop.bio && <p className="text-sm text-[#3E362E] leading-relaxed max-w-xl">{shop.bio}</p>}
          </div>

          <div className="lg:col-span-5 border border-[#DED4C5] bg-[#FFFFFF] p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#211D19]">
              <Calendar className="w-4 h-4 text-[#8C6D38]" />
              Check dates ({shop.timezone})
            </div>
            <div className="flex border border-[#DED4C5] bg-[#FAF7F2]">
              {(['rental', 'fitting'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`flex-1 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                    kind === k ? 'bg-[#211D19] text-[#FAF7F2]' : 'text-[#6E6357]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-[#6E6357] mb-1">From</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full px-2.5 py-2 font-mono border border-[#DED4C5]" />
              </div>
              <div>
                <label className="block text-[#6E6357] mb-1">To</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full px-2.5 py-2 font-mono border border-[#DED4C5]" />
              </div>
            </div>
          </div>
        </div>

        {/* Public Projection Catalog Grid */}
        {items.length === 0 ? (
          <div className="border border-[#DED4C5] bg-[#FFFFFF] p-12 text-center text-sm text-[#6E6357]">
            No public catalog garments are currently listed.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((item) => (
              <article key={item.id} className="border border-[#DED4C5] bg-[#FFFFFF] flex flex-col">
                <div className="aspect-[3/4] overflow-hidden bg-[#F3EDE3] border-b border-[#DED4C5]">
                  <ImageWithFallback
                    src={item.photoUrls[0]}
                    alt={item.name}
                    fallbackTitle={item.sku}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-[11px] text-[#6E6357]">{item.category} · {item.size} · {item.color}</p>
                    <h2 className="mt-1 font-display text-xl font-semibold text-[#211D19]">{item.name}</h2>
                    <p className="mt-1 font-mono text-xs tabular-nums text-[#3E362E]">
                      {item.showPublicPricing
                        ? `${formatMoney(item.rentalPriceMinor, item.currency)} rental`
                        : 'Quote on request'}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedItem(item);
                      setReqReceipt(null);
                      setReqError('');
                    }}
                    className="w-full py-2.5 text-xs font-medium bg-[#211D19] text-[#FAF7F2] hover:bg-[#3E362E] cursor-pointer"
                  >
                    Request {kind}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}

        {/* Storefront QR Card */}
        <div className="border-t border-[#DED4C5] pt-8 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div className="text-xs text-[#6E6357] max-w-md">
            <p className="font-medium text-[#211D19]">Share this gallery</p>
            <p className="mt-1">
              Scan or download the QR card for window displays and fitting folios. Only published catalog items are displayed; customer bookings and internal pricing remain strictly private.
            </p>
          </div>
          <QrCodeDisplay value={publicUrl} size={110} label={`/s/${shop.slug}`} showDownload downloadName={`${shop.slug}-gallery-qr.png`} />
        </div>
      </main>

      {/* Public Request Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
          <div className="w-full max-w-md bg-[#FAF7F2] border border-[#DED4C5] p-6 my-8 space-y-4">
            <div>
              <p className="font-mono text-xs text-[#8C6D38]">{selectedItem.sku}</p>
              <h3 className="font-display text-2xl font-semibold text-[#211D19]">Request {selectedItem.name}</h3>
            </div>

            {reqReceipt ? (
              <div className="p-4 border border-[#8C6D38]/40 bg-[#FFFFFF] space-y-2 text-xs">
                <p className="font-semibold text-[#211D19]">Request submitted</p>
                <p>Reference: <span className="font-mono">{reqReceipt.referenceCode}</span></p>
                <p className="text-[#6E6357]">
                  Dates ({shop.timezone}): {startDate} → {endDate}. The boutique will confirm availability against buffer rules and follow up directly.
                </p>
                <button
                  onClick={() => setSelectedItem(null)}
                  className="mt-2 w-full py-2 bg-[#211D19] text-[#FAF7F2] cursor-pointer"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmitRequest(e)} className="space-y-3 text-xs">
                {/* Honeypot */}
                <input type="text" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} className="hidden" tabIndex={-1} autoComplete="off" aria-hidden="true" />
                <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Full name *" className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DED4C5]" />
                <input required value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Phone / WhatsApp *" className="w-full px-3 py-2 font-mono bg-[#FFFFFF] border border-[#DED4C5]" />
                <input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Email (optional)" className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DED4C5]" />
                <select value={fulfillmentMode} onChange={(e) => setFulfillmentMode(e.target.value as FulfillmentMode)} className="w-full px-3 py-2 bg-[#FFFFFF] border border-[#DED4C5]">
                  {shop.fulfillmentModes.map((m) => (
                    <option key={m} value={m}>
                      {m === 'pickup' ? 'In-shop pickup' : m === 'local_courier' ? 'Local courier' : 'Waybill dispatch'}
                    </option>
                  ))}
                </select>
                <div>
                  <label className="block text-[#6E6357] mb-1">Optional transfer proof (PDF/JPEG/PNG/WebP &lt;5MB)</label>
                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setProofFile(e.target.files?.[0] || null)} className="w-full text-[11px]" />
                  <p className="mt-1 text-[10px] text-[#6E6357]">
                    For privacy, share your full transfer receipt directly via WhatsApp with your booking code once submitted; boutique staff will file it privately.
                  </p>
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-[#3E362E]">
                  <input type="checkbox" checked={humanCheck} onChange={(e) => setHumanCheck(e.target.checked)} className="accent-[#211D19]" />
                  Confirm this is a genuine booking inquiry
                </label>

                {reqError && <div className="p-2.5 border border-[#8F2D24]/30 bg-[#FDF3F2] text-[#8F2D24]">{reqError}</div>}

                <div className="flex gap-2 pt-2">
                  <button type="button" onClick={() => setSelectedItem(null)} className="flex-1 py-2 border border-[#DED4C5] bg-[#FFFFFF] cursor-pointer">
                    Cancel
                  </button>
                  <button type="submit" disabled={reqBusy} className="flex-1 py-2 bg-[#211D19] text-[#FAF7F2] cursor-pointer disabled:opacity-50">
                    {reqBusy ? 'Sending...' : 'Send request'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
