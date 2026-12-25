import type { InvoiceLineItem, PrescriptionItem, ProcedureItem } from '../db/schema.ts';

export const FDI_UPPER_RIGHT = ['18', '17', '16', '15', '14', '13', '12', '11'] as const;
export const FDI_UPPER_LEFT = ['21', '22', '23', '24', '25', '26', '27', '28'] as const;
export const FDI_LOWER_RIGHT = ['48', '47', '46', '45', '44', '43', '42', '41'] as const;
export const FDI_LOWER_LEFT = ['31', '32', '33', '34', '35', '36', '37', '38'] as const;

export const DENTAL_TOOTH_CONDITIONS = [
  'Healthy',
  'Caries',
  'Pulpitis / Pain',
  'RCT Advised',
  'RCT Done',
  'Crown',
  'Extraction Advised',
  'Missing',
  'Calculus',
] as const;

export const SKIN_BODY_REGIONS = [
  'Face & Cheeks',
  'Scalp',
  'Neck',
  'Chest & Trunk',
  'Back',
  'Arms & Forearms',
  'Hands & Nails',
  'Legs & Feet',
  'Flexures / Groin',
  'Generalized',
] as const;

export const SKIN_MORPHOLOGIES = [
  'Comedones & Papules',
  'Pustules / Nodules',
  'Erythematous Plaque',
  'Annular Scaling Border',
  'Hyperpigmented Macules',
  'Depigmented Patches',
  'Wheals / Urticaria',
  'Vesicles / Crusting',
  'Xerosis / Lichenification',
  'Alopecia Patch',
] as const;

export const FOLLOW_UP_INTERVALS = [
  { label: '3 Days', days: 3 },
  { label: '5 Days', days: 5 },
  { label: '7 Days', days: 7 },
  { label: '15 Days', days: 15 },
  { label: '1 Month', days: 30 },
] as const;

export const CLINIC_TIME_SLOTS = [
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '12:00 PM',
  '12:30 PM',
  '04:30 PM',
  '05:00 PM',
  '05:30 PM',
  '06:00 PM',
  '06:30 PM',
  '07:00 PM',
] as const;

export function getTodayYmd(now: Date = new Date()): string {
  // Clinic operates in India; keep the date correct on UTC servers (Vercel) too.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function formatToken(department: string, tokenNumber: number): string {
  if (!tokenNumber || tokenNumber <= 0) return '—';
  const prefix = department === 'skin' ? 'S' : 'D';
  return `${prefix}-${String(tokenNumber).padStart(2, '0')}`;
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function computeFollowUpDate(baseDateYmd: string, days: number): string {
  if (!Number.isFinite(days) || days <= 0) return '';
  const parts = baseDateYmd.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  date.setUTCDate(date.getUTCDate() + Math.round(days));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toggleStringItem(list: string[], item: string): string[] {
  if (list.includes(item)) {
    return list.filter((entry) => entry !== item);
  }
  return [...list, item];
}

export function applyRxBundle(
  currentRx: PrescriptionItem[],
  bundleRx: PrescriptionItem[],
): PrescriptionItem[] {
  const merged = [...currentRx];
  for (const item of bundleRx) {
    const exists = merged.some(
      (existing) => existing.medicine.trim().toLowerCase() === item.medicine.trim().toLowerCase(),
    );
    if (!exists) {
      merged.push({ ...item });
    }
  }
  return merged;
}

export function calculateInvoiceTotals(
  consultationFee: number,
  procedures: ProcedureItem[],
  discount: number = 0,
): {
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  total: number;
} {
  const items: InvoiceLineItem[] = [];
  const cleanConsultFee = Math.max(0, Math.round(consultationFee || 0));
  if (cleanConsultFee > 0) {
    items.push({
      label: 'Specialist Consultation',
      amount: cleanConsultFee,
      category: 'consultation',
    });
  }

  for (const proc of procedures) {
    const fee = Math.max(0, Math.round(proc.fee || 0));
    const label = proc.tooth ? `${proc.name} (Tooth #${proc.tooth})` : proc.name;
    items.push({
      label,
      amount: fee,
      category: 'procedure',
    });
  }

  const subtotal = items.reduce((acc, item) => acc + item.amount, 0);
  const clampedDiscount = Math.min(subtotal, Math.max(0, Math.round(discount || 0)));
  const total = Math.max(0, subtotal - clampedDiscount);

  return {
    items,
    subtotal,
    discount: clampedDiscount,
    total,
  };
}

export function canStaffManageVisit(
  staffRole: string,
  staffDepartment: string,
  staffCode: string,
  visitDepartment: string,
  visitDoctorCode: string,
): boolean {
  if (staffRole === 'super_admin') return true;
  if (staffRole === 'receptionist') return true;
  if (staffRole === 'doctor') {
    if (staffDepartment === 'skin' && visitDepartment === 'skin') {
      return staffCode === visitDoctorCode;
    }
    if (staffDepartment === 'dental' && visitDepartment === 'dental') {
      return true;
    }
  }
  return false;
}

export function getDoctorShortName(code: string): string {
  switch (code) {
    case 'dr_rajanikant':
      return 'Dr. Rajanikant Chaudhari';
    case 'dr_shrutika':
      return 'Dr. Shrutika Tulaskar';
    case 'dr_priyanka':
      return 'Dr. Priyanka Chaudhari';
    default:
      return code;
  }
}

export function getStatusLabel(status: string): string {
  switch (status) {
    case 'waiting':
      return 'Waiting';
    case 'in_cabin':
      return 'Sent to Cabin';
    case 'in_consultation':
      return 'In Cabin';
    case 'billing_pending':
      return 'At Billing';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'rejected':
      return 'Rejected';
    default:
      return status;
  }
}

export function formatRxWhatsAppSummary(input: {
  patientName: string;
  doctorName: string;
  visitDate: string;
  diagnosis: string[];
  prescriptions: PrescriptionItem[];
  advice: string;
  followUpDate: string;
}): string {
  const lines: string[] = [
    `*Chaudhari Skin & Dental Care Clinic, Khamgaon*`,
    `Patient: ${input.patientName} | Date: ${input.visitDate}`,
    `Doctor: ${input.doctorName}`,
  ];
  if (input.diagnosis.length > 0) {
    lines.push(`Diagnosis: ${input.diagnosis.join(', ')}`);
  }
  if (input.prescriptions.length > 0) {
    lines.push('', '*Prescribed Medicines:*');
    input.prescriptions.forEach((rx, idx) => {
      lines.push(
        `${idx + 1}. ${rx.medicine} — ${rx.dosage}, ${rx.frequency} for ${rx.duration}${
          rx.instructions ? ` (${rx.instructions})` : ''
        }`,
      );
    });
  }
  if (input.advice) {
    lines.push('', `Advice: ${input.advice}`);
  }
  if (input.followUpDate) {
    lines.push(`Next Follow-Up: ${input.followUpDate}`);
  }
  return lines.join('\n');
}

export function filterPatientsForDepartment<
  TPatient extends { id: number },
  TVisit extends { patientId: number; department: string },
  TAppt extends { patientId: number; department: string },
>(
  patients: TPatient[],
  visits: TVisit[],
  appointments: TAppt[],
  department: 'skin' | 'dental' | 'all',
): TPatient[] {
  if (department === 'all') return patients;
  const memberIds = new Set<number>();
  for (const v of visits) {
    if (v.department === department) {
      memberIds.add(v.patientId);
    }
  }
  for (const a of appointments) {
    if (a.department === department) {
      memberIds.add(a.patientId);
    }
  }
  return patients.filter((p) => memberIds.has(p.id));
}

export function filterRecordsByDepartment<
  TVisit extends { department: string },
  TInvoice extends { department: string },
>(
  visits: TVisit[],
  invoices: TInvoice[],
  department: 'skin' | 'dental' | 'all',
): { visits: TVisit[]; invoices: TInvoice[] } {
  if (department === 'all') {
    return { visits, invoices };
  }
  return {
    visits: visits.filter((v) => v.department === department),
    invoices: invoices.filter((inv) => inv.department === department),
  };
}

export function normalizePhoneDigits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function normalizePatientName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function formatTitleCaseName(value: string): string {
  return value.replace(/(^|\s+)(\S)/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
}

export function findDuplicatePatientMatches<
  TPatient extends { id: number; fullName: string; phone: string },
>(
  patients: TPatient[],
  phoneInput: string,
  nameInput: string,
): {
  exactMatch: TPatient | null;
  phoneMatches: TPatient[];
} {
  const normPhone = normalizePhoneDigits(phoneInput);
  const normName = normalizePatientName(nameInput);

  const phoneMatches =
    normPhone.length >= 6
      ? patients.filter((p) => normalizePhoneDigits(p.phone).includes(normPhone) || normalizePhoneDigits(p.phone) === normPhone)
      : [];

  const exactByPhoneAndName =
    normPhone.length >= 10 && normName.length >= 2
      ? patients.find(
          (p) =>
            normalizePhoneDigits(p.phone) === normPhone &&
            normalizePatientName(p.fullName) === normName,
        ) ?? null
      : null;

  return {
    exactMatch: exactByPhoneAndName,
    phoneMatches,
  };
}

export interface FollowUpEligibility {
  status: 'on_time' | 'late' | 'none';
  previousVisitDate: string | null;
  dueDate: string | null;
  daysLate: number;
}

function parseYmdUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * Checks whether a returning patient arrived on or before their last scheduled
 * follow-up date. On-time patients qualify for the follow-up fee; patients who
 * missed their scheduled follow-up date are charged the normal registration fee.
 */
export function evaluateFollowUpEligibility<
  TVisit extends {
    id: number;
    visitDate: string;
    followUpDate?: string | null;
    followUpDays?: number | null;
  },
>(currentVisitId: number, currentVisitDate: string, historyVisits: TVisit[]): FollowUpEligibility {
  const candidates = historyVisits
    .filter((v) => v.id !== currentVisitId && v.visitDate <= currentVisitDate)
    .map((v) => {
      const due =
        v.followUpDate && v.followUpDate.trim()
          ? v.followUpDate.trim()
          : v.followUpDays && v.followUpDays > 0
            ? computeFollowUpDate(v.visitDate, v.followUpDays)
            : '';
      return { visitDate: v.visitDate, dueDate: due };
    })
    .filter((c) => Boolean(c.dueDate))
    .sort((a, b) => b.visitDate.localeCompare(a.visitDate));

  if (candidates.length === 0) {
    return { status: 'none', previousVisitDate: null, dueDate: null, daysLate: 0 };
  }

  const latest = candidates[0];
  const diffDays = Math.round(
    (parseYmdUtcMs(currentVisitDate) - parseYmdUtcMs(latest.dueDate)) / 86_400_000,
  );
  if (diffDays <= 0) {
    return {
      status: 'on_time',
      previousVisitDate: latest.visitDate,
      dueDate: latest.dueDate,
      daysLate: 0,
    };
  }
  return {
    status: 'late',
    previousVisitDate: latest.visitDate,
    dueDate: latest.dueDate,
    daysLate: diffDays,
  };
}


