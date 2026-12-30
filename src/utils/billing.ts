import type { InvoicePaymentRecord, InvoiceRecord } from '../types/clinic.ts';

export type PaymentBucket = 'cash' | 'upi' | 'card';

/** Single payment-mode rule used by every report and dashboard. */
export function classifyPaymentMode(mode?: string): PaymentBucket {
  const m = (mode || '').toLowerCase();
  if (m.includes('upi') || m.includes('gpay') || m.includes('phonepe') || m.includes('paytm')) {
    return 'upi';
  }
  if (m.includes('card')) return 'card';
  return 'cash';
}

export function paymentBucketLabel(bucket: PaymentBucket): 'Cash' | 'UPI' | 'Card' {
  return bucket === 'upi' ? 'UPI' : bucket === 'card' ? 'Card' : 'Cash';
}

/** YYYY-MM-DD in clinic time (IST) for a timestamp string. */
export function istDate(ts?: string | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts).slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Date the bill belongs to (visit date). Used for billed and pending amounts. */
export function getInvoiceDate(inv: InvoiceRecord): string {
  return inv.visit?.visitDate || istDate(inv.createdAt);
}

/**
 * All money-in rows for an invoice (negative rows are refunds/adjustments).
 * Uses the payment history; falls back to the invoice fields for old rows.
 */
export function getInvoicePayments(inv: InvoiceRecord): InvoicePaymentRecord[] {
  if (Array.isArray(inv.payments) && inv.payments.length > 0) return inv.payments;
  if (inv.paidAmount > 0) {
    return [
      {
        id: 0,
        invoiceId: inv.id,
        amount: inv.paidAmount,
        paymentMode: inv.paymentMode,
        paidOn: inv.paidAt ? istDate(inv.paidAt) : getInvoiceDate(inv),
        receivedBy: '',
        note: 'Legacy payment',
        createdAt: inv.paidAt || inv.createdAt,
      },
    ];
  }
  return [];
}
