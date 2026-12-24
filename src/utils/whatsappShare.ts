import type {
  ClinicProfileRecord,
  InvoiceRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import { formatInr, formatToken } from './clinicLogic.ts';

export function normalizeWhatsAppPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function buildPrescriptionWhatsAppMessage(params: {
  visit: VisitRecord;
  doctor?: StaffProfile;
  activeProfile?: ClinicProfileRecord | null;
}): string {
  const { visit, doctor, activeProfile } = params;
  const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
  const clinicCity = activeProfile?.city || 'Khamgaon';
  const clinicPhone = activeProfile?.phone || '';
  const clinicAddress = activeProfile?.address || '';

  const lines: string[] = [
    `*${clinicName}* (${clinicCity})`,
    ...(clinicAddress ? [clinicAddress] : []),
    ...(clinicPhone ? [`Phone: ${clinicPhone}`] : []),
    '',
    `*PRESCRIPTION (Rx)*`,
    `Patient: ${visit.patient.fullName} (${visit.patient.age}y/${visit.patient.gender})`,
    visit.tokenNumber > 0
      ? `UHID: ${visit.patient.uhid} | Token: ${formatToken(visit.department, visit.tokenNumber)}`
      : `UHID: ${visit.patient.uhid} | Direct Walk-in`,
    `Date: ${visit.visitDate}`,
    ...(doctor ? [`Doctor: ${doctor.name}`] : []),
  ];

  if (visit.chiefComplaints?.length) {
    lines.push('', `Complaints: ${visit.chiefComplaints.join(', ')}`);
  }
  if (visit.diagnosis?.length) {
    lines.push(`Diagnosis: ${visit.diagnosis.join(', ')}`);
  }

  if (visit.prescriptions?.length) {
    lines.push('', '*Medicines:*');
    visit.prescriptions.forEach((rx, idx) => {
      const parts = [rx.medicine, rx.dosage, rx.frequency, rx.duration, rx.instructions]
        .filter(Boolean)
        .join(' · ');
      lines.push(`${idx + 1}. ${parts}`);
    });
  }

  if (visit.advice?.trim()) {
    lines.push('', `Advice: ${visit.advice.trim()}`);
  }
  if (visit.followUpDate) {
    lines.push(`Next Follow-up: ${visit.followUpDate}`);
  }
  if (activeProfile?.footerNote) {
    lines.push('', activeProfile.footerNote);
  }
  return lines.join('\n');
}

export function buildReceiptWhatsAppMessage(params: {
  visit: VisitRecord;
  invoice: InvoiceRecord;
  doctor?: StaffProfile;
  activeProfile?: ClinicProfileRecord | null;
}): string {
  const { visit, invoice, doctor, activeProfile } = params;
  const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
  const clinicCity = activeProfile?.city || 'Khamgaon';
  const clinicPhone = activeProfile?.phone || '';

  const lines: string[] = [
    `*${clinicName}* (${clinicCity})`,
    ...(clinicPhone ? [`Phone: ${clinicPhone}`] : []),
    '',
    `*PAYMENT RECEIPT*`,
    `Invoice: ${invoice.invoiceNumber}`,
    `Patient: ${visit.patient.fullName} (${visit.patient.uhid})`,
    `Date: ${visit.visitDate}`,
    ...(doctor ? [`Doctor: ${doctor.name}`] : []),
    '',
    '*Charges:*',
    ...invoice.items.map((item) => `- ${item.label}: ${formatInr(item.amount)}`),
  ];

  if (invoice.discount > 0) {
    lines.push(`Discount: -${formatInr(invoice.discount)}`);
  }
  lines.push(
    `*Total: ${formatInr(invoice.total)}*`,
    `Paid: ${formatInr(invoice.paidAmount)} (${invoice.paymentMode})`,
    `Status: ${invoice.status.toUpperCase()}`,
  );
  if (invoice.total > invoice.paidAmount) {
    lines.push(`Balance Due: ${formatInr(invoice.total - invoice.paidAmount)}`);
  }
  lines.push('', 'Thank you for visiting!');
  return lines.join('\n');
}

export function openWhatsAppShare(phone: string, message: string): boolean {
  const waPhone = normalizeWhatsAppPhone(phone);
  if (!waPhone) return false;
  window.open(
    `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`,
    '_blank',
    'noopener,noreferrer',
  );
  return true;
}
