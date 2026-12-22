import { useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { ImageWithFallback } from '../components/ImageWithFallback';
import { formatMoney, humanizeLabel } from '../lib/format';
import { computeDepositBalance } from '../services/ledgerService';
import type { Booking, LedgerEntry, PrintFormat, Shop } from '../types/contracts';

interface PrintReceiptViewProps {
  shop: Shop;
  booking: Booking;
  ledgerEntries: LedgerEntry[];
  onClose: () => void;
}

export function PrintReceiptView({ shop, booking, ledgerEntries, onClose }: PrintReceiptViewProps) {
  const [format, setFormat] = useState<PrintFormat>(shop.printFormat);
  const [includePhotos, setIncludePhotos] = useState<boolean>(shop.receiptIncludePhotosDefault);

  const summary = computeDepositBalance(ledgerEntries, booking.id);
  const rentalExpected = booking.lineItems.reduce((s, li) => s + li.unitRentalMinor * li.quantity, 0);
  const depositExpected = booking.lineItems.reduce((s, li) => s + li.unitDepositMinor * li.quantity, 0);

  return (
    <div className="min-h-screen bg-[#FAF7F2] py-8 px-4">
      {/* Screen-only toolbar */}
      <div className="max-w-3xl mx-auto mb-6 flex flex-wrap items-center justify-between gap-4 no-print border-b border-[#DED4C5] pb-4">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#3E362E] hover:text-[#211D19] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to bookings
        </button>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-xs text-[#211D19] cursor-pointer">
            <input
              type="checkbox"
              checked={includePhotos}
              onChange={(e) => setIncludePhotos(e.target.checked)}
              className="accent-[#211D19]"
            />
            Include item photos
          </label>
          <div className="inline-flex border border-[#DED4C5] bg-[#FFFFFF]">
            <button
              onClick={() => setFormat('a4')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                format === 'a4' ? 'bg-[#211D19] text-[#FAF7F2]' : 'text-[#3E362E]'
              }`}
            >
              A4 / PDF
            </button>
            <button
              onClick={() => setFormat('thermal')}
              className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                format === 'thermal' ? 'bg-[#211D19] text-[#FAF7F2]' : 'text-[#3E362E]'
              }`}
            >
              Thermal 80mm
            </button>
          </div>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#211D19] text-[#FAF7F2] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print receipt
          </button>
        </div>
      </div>

      {/* Printable Sheet */}
      <article
        className={`print-sheet mx-auto bg-[#FFFFFF] border border-[#DED4C5] text-[#211D19] ${
          format === 'thermal' ? 'print-thermal max-w-[300px] p-4 text-xs' : 'max-w-3xl p-8 sm:p-10 text-sm'
        }`}
      >
        <div className={`border-b border-[#211D19] pb-4 ${format === 'thermal' ? 'text-center' : 'flex items-start justify-between gap-4'}`}>
          <div>
            <h1 className={`font-display font-semibold ${format === 'thermal' ? 'text-xl' : 'text-3xl'}`}>{shop.name}</h1>
            <p className="text-xs text-[#6E6357] mt-0.5">
              {[shop.city, shop.regionState, shop.country].filter(Boolean).join(', ')}
            </p>
            {shop.whatsappNumber && <p className="font-mono text-xs text-[#3E362E]">{shop.whatsappNumber}</p>}
          </div>
          <div className={format === 'thermal' ? 'mt-3' : 'text-right'}>
            <p className="font-mono text-xs font-semibold">{booking.bookingCode}</p>
            <p className="text-xs text-[#6E6357]">Rental Receipt · {humanizeLabel(booking.status)}</p>
            <p className="text-[11px] text-[#6E6357] font-mono">
              {booking.startDate} → {booking.endDate} ({booking.timezone})
            </p>
          </div>
        </div>

        <div className="py-4 border-b border-[#DED4C5] grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <span className="text-[#6E6357]">Client:</span>{' '}
            <strong className="text-[#211D19]">{booking.customerName}</strong>
          </div>
          <div>
            <span className="text-[#6E6357]">Contact:</span>{' '}
            <span className="font-mono">{booking.customerPhone}</span>
          </div>
          <div>
            <span className="text-[#6E6357]">Fulfillment:</span> {humanizeLabel(booking.fulfillmentMode)}
          </div>
          <div>
            <span className="text-[#6E6357]">Booking type:</span> {humanizeLabel(booking.kind)}
          </div>
        </div>

        {/* Itemized Lines */}
        <div className="py-4 border-b border-[#DED4C5]">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[#6E6357] mb-3">Itemized garments</h2>
          <div className="divide-y divide-[#E8DFD2]">
            {booking.lineItems.map((li, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {includePhotos && (
                    <div className="w-12 h-14 shrink-0 border border-[#DED4C5] overflow-hidden bg-[#F3EDE3]">
                      <ImageWithFallback
                        src={li.imageUrl}
                        alt={li.name}
                        fallbackTitle={li.sku}
                        crossOrigin="anonymous"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div>
                    <p className="font-medium text-[#211D19] leading-snug">{li.name}</p>
                    <p className="font-mono text-[11px] text-[#6E6357]">
                      {li.sku} · Qty {li.quantity} · Return: {humanizeLabel(li.returnState)}
                    </p>
                  </div>
                </div>
                <div className="text-right font-mono text-xs tabular-nums shrink-0">
                  <div>{formatMoney(li.unitRentalMinor * li.quantity, booking.currency)}</div>
                  <div className="text-[11px] text-[#6E6357]">
                    Dep: {formatMoney(li.unitDepositMinor * li.quantity, booking.currency)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Split Ledger Summary */}
        <div className="py-4 border-b border-[#DED4C5] space-y-1.5 text-xs font-mono tabular-nums">
          <div className="flex justify-between">
            <span className="font-sans text-[#6E6357]">Expected rental total</span>
            <span>{formatMoney(rentalExpected, booking.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-sans text-[#6E6357]">Verified rental paid</span>
            <span>{formatMoney(summary.verifiedRentalMinor, booking.currency)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-[#E8DFD2]">
            <span className="font-sans text-[#6E6357]">Expected caution deposit</span>
            <span>{formatMoney(depositExpected, booking.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-sans text-[#6E6357]">Verified deposit held</span>
            <span>{formatMoney(summary.verifiedDepositMinor, booking.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-sans text-[#6E6357]">Deposit refunded</span>
            <span>{formatMoney(summary.refundedMinor, booking.currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="font-sans text-[#6E6357]">Deposit forfeited / fees</span>
            <span>{formatMoney(summary.forfeitedMinor + summary.feesMinor, booking.currency)}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-[#211D19] font-semibold">
            <span className="font-sans text-[#211D19]">Remaining deposit balance</span>
            <span>{formatMoney(Math.max(0, summary.availableDepositMinor), booking.currency)}</span>
          </div>
        </div>

        {/* Agreement Snapshot */}
        <div className="py-4 border-b border-[#DED4C5]">
          <p className="text-[11px] font-semibold text-[#6E6357] mb-1">
            Agreement snapshot (v{booking.agreementVersion})
            {booking.consentTimestamp ? ` · Accepted ${booking.consentTimestamp.slice(0, 10)}` : ''}
          </p>
          <p className="text-[11px] text-[#3E362E] whitespace-pre-line leading-relaxed">
            {booking.agreementSnapshot || shop.agreementTemplate}
          </p>
        </div>

        {/* Signature Lines */}
        <div className={`pt-10 grid gap-8 text-xs text-[#6E6357] ${format === 'thermal' ? 'grid-cols-1' : 'grid-cols-2'}`}>
          <div>
            <div className="border-b border-[#211D19] h-8 mb-1.5" />
            <span>Client signature &amp; date</span>
          </div>
          <div>
            <div className="border-b border-[#211D19] h-8 mb-1.5" />
            <span>Boutique staff signature &amp; date</span>
          </div>
        </div>
      </article>
    </div>
  );
}
