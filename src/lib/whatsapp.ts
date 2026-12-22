import type { Booking, LedgerEntry, Shop } from '../types/contracts';
import { formatMoney, humanizeLabel } from './format';

/**
 * Grounded WhatsApp Handover Summary Generator.
 * Strictly reads persisted Firestore records (zero invented terms, fees, or policies).
 */
export function buildWhatsAppHandoverSummary(params: {
  shop: Shop;
  booking: Booking;
  ledgerEntries: LedgerEntry[];
}): string {
  const { shop, booking, ledgerEntries } = params;
  const bookingEntries = ledgerEntries.filter((e) => e.bookingId === booking.id);

  const verifiedRental = bookingEntries
    .filter((e) => e.type === 'rental' && e.verificationStatus === 'verified')
    .reduce((sum, e) => sum + e.amountMinor, 0);
  const verifiedDeposit = bookingEntries
    .filter((e) => e.type === 'deposit' && e.verificationStatus === 'verified')
    .reduce((sum, e) => sum + e.amountMinor, 0);
  const totalRefunded = bookingEntries
    .filter((e) => e.type === 'refund' && e.verificationStatus !== 'rejected')
    .reduce((sum, e) => sum + e.amountMinor, 0);
  const totalForfeited = bookingEntries
    .filter((e) => e.type === 'forfeiture' && e.verificationStatus !== 'rejected')
    .reduce((sum, e) => sum + e.amountMinor, 0);

  const rentalExpected = booking.lineItems.reduce((s, li) => s + li.unitRentalMinor * li.quantity, 0);
  const depositExpected = booking.lineItems.reduce((s, li) => s + li.unitDepositMinor * li.quantity, 0);

  const lines: string[] = [
    `*${shop.name}* — Handover Summary`,
    `Reference: ${booking.bookingCode}`,
    `Client: ${booking.customerName}`,
    `Type: ${humanizeLabel(booking.kind)} | Status: ${humanizeLabel(booking.status)}`,
    `Dates (${booking.timezone}): ${booking.startDate} to ${booking.endDate}`,
    `Fulfillment: ${humanizeLabel(booking.fulfillmentMode)}`,
    '',
    '*Items:*',
  ];

  for (const li of booking.lineItems) {
    lines.push(
      `- [${li.sku}] ${li.name} x${li.quantity} (Rental ${formatMoney(li.unitRentalMinor * li.quantity, booking.currency)}, Deposit ${formatMoney(li.unitDepositMinor * li.quantity, booking.currency)}) — Return: ${humanizeLabel(li.returnState)}`
    );
  }

  lines.push('');
  lines.push('*Ledger Snapshot (Verified Persisted Records):*');
  lines.push(`Expected Rental: ${formatMoney(rentalExpected, booking.currency)} | Verified Paid: ${formatMoney(verifiedRental, booking.currency)}`);
  lines.push(`Expected Deposit: ${formatMoney(depositExpected, booking.currency)} | Verified Held: ${formatMoney(verifiedDeposit, booking.currency)}`);
  if (totalRefunded > 0) lines.push(`Deposit Refunded: ${formatMoney(totalRefunded, booking.currency)}`);
  if (totalForfeited > 0) lines.push(`Deposit Forfeited: ${formatMoney(totalForfeited, booking.currency)}`);

  if (booking.agreementVersion) {
    lines.push(`Agreement Version: v${booking.agreementVersion}`);
  }
  if (shop.whatsappFooter?.trim()) {
    lines.push('');
    lines.push(shop.whatsappFooter.trim());
  }

  return lines.join('\n');
}

export function buildWhatsAppHref(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
