import { useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Download,
  Loader2,
  MessageCircle,
  Moon,
  Printer,
  ShieldCheck,
  Sun,
  Sunrise,
  X,
} from 'lucide-react';
import type { ClinicProfileRecord, InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatInr, formatToken } from '../utils/clinicLogic.ts';
import { getDoctorDisplayInfo } from '../utils/doctorDirectory.ts';
import {
  buildPrescriptionWhatsAppMessage,
  buildReceiptWhatsAppMessage,
  normalizeWhatsAppPhone,
  openWhatsAppShare,
} from '../utils/whatsappShare.ts';
import { ClinicLogo } from './ClinicLogo.tsx';
import { UpiQrCard } from './UpiQrCard.tsx';

function amountInWordsInr(amount: number): string {
  const num = Math.max(0, Math.round(amount));
  if (num === 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const below1000 = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
    return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below1000(n % 100)}` : ''}`;
  };
  let n = num;
  const parts: string[] = [];
  if (n >= 10_000_000) {
    parts.push(`${below1000(Math.floor(n / 10_000_000))} Crore`);
    n %= 10_000_000;
  }
  if (n >= 100_000) {
    parts.push(`${below1000(Math.floor(n / 100_000))} Lakh`);
    n %= 100_000;
  }
  if (n >= 1000) {
    parts.push(`${below1000(Math.floor(n / 1000))} Thousand`);
    n %= 1000;
  }
  if (n > 0) parts.push(below1000(n));
  return `Rupees ${parts.join(' ')} Only`;
}

function DepartmentEmblem({ department, size = 40 }: { department: 'skin' | 'dental'; size?: number }) {
  if (department === 'skin') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="48" height="48" rx="14" fill="#0F766E" />
        <path
          d="M24 10C18 16 14 21.5 14 27C14 32.5 18.5 37 24 37C29.5 37 34 32.5 34 27C34 21.5 30 16 24 10Z"
          stroke="#CCFBF1"
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        <path
          d="M24 18V30M19.5 24.5C21.5 24.5 24 23 24 20.5M28.5 27C26.5 27 24 28.5 24 30.5"
          stroke="#5EEAD4"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="35" cy="13" r="2.2" fill="#99F6E4" />
      </svg>
    );
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="48" height="48" rx="14" fill="#28328C" />
      <path
        d="M15.5 14C19.8 11.8 28.2 11.8 32.5 14C35.4 15.5 36.2 19.3 35.1 23.2C34.1 26.8 32.2 30.7 31 35C30.4 37 28.6 38 27.3 37.2C25.9 36.4 25.5 33.4 24 33.4C22.5 33.4 22.1 36.4 20.7 37.2C19.4 38 17.6 37 17 35C15.8 30.7 13.9 26.8 12.9 23.2C11.8 19.3 12.6 15.5 15.5 14Z"
        stroke="#7DD3FC"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path d="M24 18V26M20 22H28" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function getScheduleMarathi(frequency: string): string {
  const clean = frequency.trim().toUpperCase();
  if (clean === 'SOS' || clean.includes('SOS')) return 'गरज पडल्यास';
  const match = frequency.trim().match(/^([0-9/.]+)-([0-9/.]+)-([0-9/.]+)$/);
  if (!match) return '';
  const parts: string[] = [];
  if (match[1] !== '0' && match[1] !== '0.0') parts.push('सकाळी');
  if (match[2] !== '0' && match[2] !== '0.0') parts.push('दुपारी');
  if (match[3] !== '0' && match[3] !== '0.0') parts.push('रात्री');
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} व ${parts[1]}`;
  return 'सकाळी, दुपारी, रात्री';
}

function formatDurationMarathi(duration: string): string {
  const d = duration.trim().toLowerCase();
  const dayMatch = d.match(/^(\d+)\s*(d|day|days)$/);
  if (dayMatch) return `${dayMatch[1]} दिवस`;
  const weekMatch = d.match(/^(\d+)\s*(w|week|weeks)$/);
  if (weekMatch) return `${weekMatch[1]} आठवडे`;
  const monthMatch = d.match(/^(\d+)\s*(m|mo|month|months)$/);
  if (monthMatch) return `${monthMatch[1]} महिना`;
  return '';
}

function ScheduleVisual({ frequency }: { frequency: string }) {
  const marathi = getScheduleMarathi(frequency);
  const match = frequency.trim().match(/^([0-9/.]+)-([0-9/.]+)-([0-9/.]+)$/);
  if (!match) {
    return (
      <div className="inline-flex flex-col gap-0.5">
        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 font-mono-tabular font-bold text-[11px] w-fit">
          {frequency || '—'}
        </span>
        {marathi && (
          <span className="text-[10px] font-semibold text-emerald-800">{marathi}</span>
        )}
      </div>
    );
  }
  const slots = [
    { label: 'M', val: match[1], Icon: Sunrise },
    { label: 'A', val: match[2], Icon: Sun },
    { label: 'N', val: match[3], Icon: Moon },
  ];
  return (
    <div className="inline-flex flex-col gap-0.5">
      <div className="inline-flex items-center gap-1.5 font-mono-tabular font-extrabold text-[12px] text-slate-900">
        {slots.map(({ label, val, Icon }, i) => {
          const active = val !== '0' && val !== '0.0';
          return (
            <span
              key={label}
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[11px] ${
                active
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-slate-50 border-slate-200 text-slate-300'
              }`}
              title={i === 0 ? 'Morning / सकाळी' : i === 1 ? 'Afternoon / दुपारी' : 'Night / रात्री'}
            >
              <Icon className="w-2.5 h-2.5" aria-hidden="true" />
              {val}
            </span>
          );
        })}
      </div>
      {marathi && (
        <span className="text-[10px] font-semibold text-emerald-800">{marathi}</span>
      )}
    </div>
  );
}

interface PrintSheetModalProps {
  mode: 'rx' | 'receipt';
  visit: VisitRecord;
  invoice?: InvoiceRecord | null;
  staffList: StaffProfile[];
  staffFetch?: (url: string, init?: RequestInit) => Promise<Response>;
  activeProfile?: ClinicProfileRecord | null;
  onClose: () => void;
}

export function PrintSheetModal({
  mode,
  visit,
  invoice,
  staffList,
  staffFetch,
  activeProfile,
  onClose,
}: PrintSheetModalProps) {
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [waStatus, setWaStatus] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const handleDownloadPdf = async () => {
    if (!staffFetch) return;
    setDownloadingPdf(true);
    setWaStatus(null);
    try {
      const url =
        mode === 'receipt' && invoice
          ? `/api/invoices/${invoice.id}/bill.pdf`
          : `/api/visits/${visit.id}/prescription.pdf`;
      const res = await staffFetch(url);
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Could not generate PDF');
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download =
        mode === 'receipt' && invoice
          ? `Bill-${invoice.invoiceNumber}.pdf`
          : `Prescription-${formatToken(visit.department, visit.tokenNumber)}-${visit.visitDate}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
    } catch (error) {
      setWaStatus({
        kind: 'err',
        text: error instanceof Error ? error.message : 'PDF download failed',
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShareWhatsApp = () => {
    setWaStatus(null);
    const waPhone = normalizeWhatsAppPhone(visit.patient.phone);
    if (!waPhone) {
      setWaStatus({
        kind: 'warn',
        text: 'No mobile number found on this patient record. Please add a WhatsApp number first.',
      });
      return;
    }
    const doctorInfo = staffList.find((s) => s.code === visit.doctorCode);
    const message =
      mode === 'receipt' && invoice
        ? buildReceiptWhatsAppMessage({ visit, invoice, doctor: doctorInfo, activeProfile })
        : buildPrescriptionWhatsAppMessage({ visit, doctor: doctorInfo, activeProfile });
    const opened = openWhatsAppShare(visit.patient.phone, message);
    if (opened) {
      setWaStatus({
        kind: 'ok',
        text: `Opening WhatsApp for +${waPhone} with ${mode === 'receipt' ? 'Receipt' : 'Prescription'} details.`,
      });
    }
  };

  const doctor = staffList.find((s) => s.code === visit.doctorCode);
  const doctorInfo = getDoctorDisplayInfo(visit.doctorCode, doctor);
  const toothEntries = Object.entries(visit.clinicalFindings?.toothChart ?? {}).filter(
    ([, cond]) => cond && cond !== 'Healthy',
  );
  const odontogramSummary = visit.clinicalFindings?.odontogramSummary ?? [];
  const xrayNote = visit.clinicalFindings?.xrayReferenceNote ?? '';
  const locationText = [visit.patient.address, visit.patient.city].filter(Boolean).join(', ');

  const isDental = visit.department === 'dental';
  const accentText = isDental ? 'text-[#28328c]' : 'text-teal-800';
  const accentBorder = isDental ? 'border-[#28328c]' : 'border-teal-700';
  const accentBar = isDental
    ? 'from-[#28328c] via-[#199fd9] to-[#28328c]'
    : 'from-teal-800 via-emerald-500 to-teal-800';
  const accentChip = isDental
    ? 'bg-[#e8f6fd] border-[#199fd9]/35 text-[#0c5d82]'
    : 'bg-teal-50 border-teal-300 text-teal-900';

  const receiptDateTime = invoice?.paidAt || invoice?.createdAt || '';
  const formattedReceiptTime = receiptDateTime
    ? new Date(receiptDateTime).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : visit.visitDate;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'rx' ? 'Prescription Print Preview' : 'Receipt Print Preview'}
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden animate-modal-pop shadow-2xl">
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <h3 className="text-sm sm:text-base font-bold text-slate-900">
            {mode === 'rx' ? 'Clinical Prescription (Rx)' : 'Clinic Fee Receipt'}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {staffFetch && (mode === 'rx' || invoice) && (
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                disabled={downloadingPdf}
                className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {downloadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                PDF
              </button>
            )}
            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="px-3 py-2 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              title={`Share on WhatsApp (${visit.patient.phone || 'no number'})`}
            >
              <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Share on WhatsApp
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {waStatus && (
          <div
            className={`px-4 py-2 text-xs font-medium border-b ${
              waStatus.kind === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : waStatus.kind === 'warn'
                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            {waStatus.text}
          </div>
        )}

        <div
          id="clinic-print-sheet"
          className="relative p-4 sm:p-8 overflow-y-auto space-y-5 text-slate-900 bg-white"
        >
          {/* Subtle Background Watermark Emblem */}
          <div
            aria-hidden="true"
            className="print-watermark pointer-events-none select-none absolute inset-0 flex items-center justify-center opacity-[0.04] overflow-hidden"
          >
            <DepartmentEmblem department={visit.department} size={300} />
          </div>

          <div className="relative z-10 space-y-5">
            {/* Top Brand Accent Bar */}
            <div className={`h-2 w-full rounded-full bg-gradient-to-r ${accentBar}`} />

            {/* Professional Skin & Dental Medical Letterhead */}
            <div className={`flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 ${accentBorder}`}>
              <div className="flex items-start gap-3 min-w-0">
                <div className="flex flex-col items-center gap-1 shrink-0">
                  <DepartmentEmblem department={visit.department} size={46} />
                  <span className="hidden sm:inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                    <ClinicLogo size={12} />
                    Verified
                  </span>
                </div>
                <div className="min-w-0">
                  <div className={`inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] ${isDental ? 'text-[#199fd9]' : 'text-teal-700'} mb-0.5`}>
                    <span>
                      {isDental
                        ? 'Dental Care & Implantology'
                        : 'Dermatology, Skin & Cosmetology'}
                    </span>
                    <span>·</span>
                    <span>{mode === 'rx' ? 'Prescription / औषध चिठ्ठी (Rx)' : 'Official Receipt / अधिकृत फी पावती'}</span>
                  </div>
                  <h2 className={`text-lg sm:text-2xl font-extrabold tracking-tight leading-tight ${accentText}`}>
                    {activeProfile?.name || 'Chaudhari Skin & Dental Care Multispeciality Clinic'}
                  </h2>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {activeProfile?.address && activeProfile.address !== 'Khamgaon, Buldhana District, Maharashtra'
                      ? `${activeProfile.address}${activeProfile.phone ? ` · Ph: ${activeProfile.phone}` : ''}`
                      : `Shriram Chowk, Farshi Road, near Dr. Chande Clinic, Shivalay Vihar, Khamgaon, Maharashtra 444303${activeProfile?.phone ? ` · Ph: ${activeProfile.phone}` : ''}`}
                  </p>
                  {activeProfile?.profileType === 'visiting' && (
                    <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700 mt-0.5">
                      Visiting Clinic — {activeProfile.city}{activeProfile.timings ? ` · ${activeProfile.timings}` : ''}
                    </p>
                  )}
                </div>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-sm font-extrabold text-slate-900">{doctorInfo.name}</div>
                <div className={`text-xs font-bold ${accentText}`}>{doctorInfo.credentials}</div>
                <div className="text-[11px] text-slate-600">
                  {doctorInfo.specialty}
                </div>
                <div className={`mt-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold font-mono-tabular ${accentChip}`}>
                  {isDental ? 'Dental OPD' : 'Skin OPD'} · {formatToken(visit.department, visit.tokenNumber)}
                </div>
              </div>
            </div>

          {/* Patient Metadata Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-[#e2e6ec] rounded-xl p-3.5">
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">
                Patient Name / रुग्णाचे नाव
              </span>
              <span className="font-bold text-slate-900">{visit.patient.fullName}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">
                UHID / वय व लिंग
              </span>
              <span className="font-semibold font-mono-tabular text-slate-900">
                {visit.patient.uhid} · {visit.patient.age}y / {visit.patient.gender}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">
                Mobile / मोबाईल नं.
              </span>
              <span className="font-semibold font-mono-tabular text-slate-900">{visit.patient.phone || '—'}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">
                Date &amp; City / दिनांक व गाव
              </span>
              <span className="font-semibold text-slate-900">
                <span className="font-mono-tabular">{visit.visitDate}</span>
                {locationText ? ` · ${locationText}` : ''}
              </span>
            </div>
          </div>

          {/* Recorded Vitals Strip (auto-shown when available) */}
          {mode === 'rx' && visit.clinicalFindings?.vitals && Object.values(visit.clinicalFindings.vitals).some(Boolean) && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3.5 py-2 rounded-xl bg-[#f0f9ff] border border-[#bae6fd] text-[11px]">
              <span className="font-extrabold uppercase text-[#0c5d82] tracking-wide">Vitals:</span>
              {visit.clinicalFindings.vitals.bp && <span>BP: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.bp}</strong></span>}
              {visit.clinicalFindings.vitals.pulse && <span>Pulse: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.pulse} bpm</strong></span>}
              {visit.clinicalFindings.vitals.temp && <span>Temp: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.temp}°F</strong></span>}
              {visit.clinicalFindings.vitals.spo2 && <span>SpO2: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.spo2}%</strong></span>}
              {visit.clinicalFindings.vitals.weight && <span>Wt: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.weight} kg</strong></span>}
              {visit.clinicalFindings.vitals.bmi && <span>BMI: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.bmi}</strong></span>}
              {visit.clinicalFindings.vitals.bloodSugar && <span>Sugar: <strong className="font-mono-tabular">{visit.clinicalFindings.vitals.bloodSugar}</strong></span>}
            </div>
          )}

          {mode === 'rx' ? (
            <div className="space-y-5">
              {(visit.chiefComplaints.length > 0 || visit.diagnosis.length > 0) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  {visit.chiefComplaints.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-700 mb-1">
                        Chief Complaints / मुख्य तक्रारी
                      </div>
                      <p className="text-slate-800">{visit.chiefComplaints.join(' · ')}</p>
                    </div>
                  )}
                  {visit.diagnosis.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-700 mb-1">
                        Clinical Diagnosis / निदान
                      </div>
                      <p className="text-slate-900 font-medium">{visit.diagnosis.join(' · ')}</p>
                    </div>
                  )}
                </div>
              )}

              {visit.department === 'skin' &&
                ((visit.clinicalFindings?.bodyRegions?.length ?? 0) > 0 ||
                  (visit.clinicalFindings?.morphologies?.length ?? 0) > 0) && (
                  <div className="text-xs border-t border-slate-200 pt-3">
                    <span className="font-semibold text-slate-700">Dermatological Exam: </span>
                    <span>
                      {[
                        ...(visit.clinicalFindings?.bodyRegions ?? []),
                        ...(visit.clinicalFindings?.morphologies ?? []),
                      ].join(' · ')}
                    </span>
                  </div>
                )}

              {visit.department === 'dental' &&
                (odontogramSummary.length > 0 || toothEntries.length > 0 || xrayNote) && (
                  <div className="text-xs border-t border-slate-200 pt-3 space-y-1">
                    <div className="font-semibold text-slate-700">Dental Odontogram Chart Findings</div>
                    {odontogramSummary.map((line, i) => (
                      <div key={i} className="text-slate-800">
                        {line}
                      </div>
                    ))}
                    {toothEntries.length > 0 && (
                      <div className="font-mono-tabular text-slate-700">
                        {toothEntries.map(([tooth, cond]) => `#${tooth} (${cond})`).join(' · ')}
                      </div>
                    )}
                    {xrayNote && (
                      <div className="text-slate-700">
                        <span className="font-semibold">X-Ray / RVG Reference: </span>
                        {xrayNote}
                      </div>
                    )}
                  </div>
                )}

              {visit.procedures.length > 0 && (
                <div className="text-xs border-t border-slate-200 pt-3">
                  <div className="font-semibold text-slate-700 mb-1">Procedures Performed / Advised</div>
                  <p>{visit.procedures.map((p) => (p.tooth ? `${p.name} (#${p.tooth})` : p.name)).join(' · ')}</p>
                </div>
              )}

              <div className="border-t border-[#e2e6ec] pt-4">
                <div className="flex items-center gap-2 mb-2.5">
                  <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#28328c] text-white text-base font-extrabold">
                    ℞
                  </span>
                  <span className="text-sm font-extrabold text-[#28328c] tracking-tight">
                    Prescribed Medicines / दिलेली औषधे
                  </span>
                </div>
                {visit.prescriptions.length === 0 ? (
                  <p className="text-xs text-slate-500">No medicines prescribed. / कोणतेही औषध दिलेले नाही.</p>
                ) : (
                  <div className="rounded-xl border border-[#e2e6ec] overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-[#e2e6ec] text-left text-slate-600 uppercase text-[10px] tracking-wide">
                          <th className="py-2.5 pl-3 pr-2 font-bold">#</th>
                          <th className="py-2.5 pr-3 font-bold">Medicine / औषध</th>
                          <th className="py-2.5 pr-3 font-bold">Schedule / वेळ</th>
                          <th className="py-2.5 pr-3 font-bold">Days / दिवस</th>
                          <th className="py-2.5 pr-3 font-bold">Note / सूचना</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visit.prescriptions.map((rx, idx) => {
                          const mrDur = formatDurationMarathi(rx.duration);
                          return (
                            <tr
                              key={`${rx.medicine}-${idx}`}
                              className={`border-b border-slate-100 last:border-b-0 ${idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}`}
                            >
                              <td className="py-2.5 pl-3 pr-2 font-mono-tabular text-slate-400 font-semibold">{idx + 1}</td>
                              <td className="py-2.5 pr-3">
                                <div className="font-bold text-slate-900">{rx.medicine}</div>
                                {rx.dosage && <div className="text-[10px] text-slate-500">{rx.dosage}</div>}
                              </td>
                              <td className="py-2.5 pr-3">
                                <ScheduleVisual frequency={rx.frequency} />
                              </td>
                              <td className="py-2.5 pr-3 whitespace-nowrap">
                                <div className="font-mono-tabular font-bold text-slate-800">{rx.duration}</div>
                                {mrDur && (
                                  <div className="text-[10px] font-semibold text-slate-500">{mrDur}</div>
                                )}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600">{rx.instructions || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {(visit.advice || visit.followUpDate) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-200 text-xs">
                  <div className="sm:col-span-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
                    <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-500 mb-0.5">
                      Advice &amp; Care / सल्ला आणि काळजी
                    </div>
                    <p className="text-slate-800 leading-relaxed">
                      {visit.advice || 'Follow prescribed medicines on time. / औषधे वेळेवर घ्या.'}
                    </p>
                  </div>
                  {visit.followUpDate && (
                    <div className={`rounded-xl border p-3 ${isDental ? 'bg-[#e8f6fd] border-[#199fd9]/40 text-[#0c5d82]' : 'bg-teal-50 border-teal-300 text-teal-900'}`}>
                      <div className="text-[10px] font-extrabold uppercase tracking-wide inline-flex items-center gap-1">
                        <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        Follow-Up / पुढील तपासणी
                      </div>
                      <div className="font-extrabold font-mono-tabular text-sm mt-0.5">
                        {visit.followUpDate}
                      </div>
                      <div className="text-[10px] opacity-85 mt-0.5 leading-snug">
                        वेळेवर आल्यास फॉलो-अप फी लागू राहील.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {invoice ? (
                <>
                  {/* Receipt Header Bar with Invoice #, Date/Time & Official Stamp */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e2e6ec] bg-slate-50/80 px-4 py-3 text-xs">
                    <div className="space-y-0.5">
                      <div className={`font-mono-tabular font-extrabold text-sm ${accentText}`}>
                        Receipt #{invoice.invoiceNumber}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Date &amp; Time: <strong className="text-slate-700 font-mono-tabular">{formattedReceiptTime}</strong> · Visit Type: <strong className="text-slate-700">{visit.visitType || 'Consultation'}</strong>
                      </div>
                    </div>
                    <div
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-2 text-xs font-extrabold uppercase tracking-widest ${
                        invoice.status === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-600'
                          : invoice.status === 'partial'
                            ? 'bg-amber-50 text-amber-800 border-amber-500'
                            : 'bg-rose-50 text-rose-700 border-rose-500'
                      }`}
                    >
                      {invoice.status === 'paid' && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                      {invoice.status.toUpperCase()} · {invoice.paymentMode}
                    </div>
                  </div>

                  {/* Detailed Itemized Charges Table */}
                  <div className="rounded-xl border border-[#e2e6ec] overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className={`${isDental ? 'bg-[#28328c]' : 'bg-teal-800'} text-white text-left uppercase text-[10px] tracking-wide`}>
                          <th className="py-2.5 pl-3 pr-2 font-bold w-10">#</th>
                          <th className="py-2.5 pr-3 font-bold">Service / Procedure Description</th>
                          <th className="py-2.5 px-2 text-center font-bold w-14">Qty</th>
                          <th className="py-2.5 px-3 text-right font-bold">Amount (INR)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoice.items.map((item, idx) => (
                          <tr
                            key={`${item.label}-${idx}`}
                            className={`border-b border-slate-100 last:border-b-0 ${idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}`}
                          >
                            <td className="py-2.5 pl-3 pr-2 font-mono-tabular text-slate-400 font-semibold">{idx + 1}</td>
                            <td className="py-2.5 pr-3 text-slate-900 font-semibold">{item.label}</td>
                            <td className="py-2.5 px-2 text-center font-mono-tabular text-slate-600">1</td>
                            <td className="py-2.5 px-3 text-right font-mono-tabular font-bold text-slate-900">
                              {formatInr(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

          {/* Totals + Amount in Words */}
                  <div className="print-avoid-break grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl bg-slate-50 border border-[#e2e6ec] p-4 flex flex-col justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
                          Amount in Words / अक्षरी रक्कम
                        </div>
                        <div className="font-bold text-slate-800 mt-0.5 leading-snug">
                          {amountInWordsInr(invoice.paidAmount > 0 ? invoice.paidAmount : invoice.total)}
                        </div>
                      </div>
                      <div className="pt-2 border-t border-slate-200 text-[11px] text-slate-500 space-y-0.5">
                        <div>Payment Mode / पद्धत: <strong className="text-slate-800">{invoice.paymentMode}</strong></div>
                        <div>Department / विभाग: <strong className="text-slate-800">{isDental ? 'Dental / दंत विभाग' : 'Skin / त्वचा विभाग'}</strong></div>
                        <div className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          Verified Clinic Receipt / अधिकृत पावती
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl bg-slate-50 border border-[#e2e6ec] p-4 space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-600">Subtotal / एकूण</span>
                        <span className="font-mono-tabular font-semibold">{formatInr(invoice.subtotal)}</span>
                      </div>
                      {invoice.discount > 0 && (
                        <div className="flex justify-between text-rose-600">
                          <span>Discount / सवलत</span>
                          <span className="font-mono-tabular font-semibold">-{formatInr(invoice.discount)}</span>
                        </div>
                      )}
                      <div className={`flex justify-between text-sm font-extrabold ${accentText} pt-2 border-t border-slate-200`}>
                        <span>Net Total / देय रक्कम</span>
                        <span className="font-mono-tabular">{formatInr(invoice.total)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-bold">
                        <span>Paid Amount / जमा रक्कम</span>
                        <span className="font-mono-tabular">{formatInr(invoice.paidAmount)}</span>
                      </div>
                      {invoice.total > invoice.paidAmount && (
                        <div className="flex justify-between text-amber-700 font-bold">
                          <span>Balance Due / बाकी रक्कम</span>
                          <span className="font-mono-tabular">{formatInr(invoice.total - invoice.paidAmount)}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {invoice.status !== 'paid' && invoice.total > invoice.paidAmount && (
                    <div className="pt-3 border-t border-slate-200 flex justify-center">
                      <UpiQrCard
                        amount={Math.max(0, invoice.total - invoice.paidAmount)}
                        doctorCode={invoice.doctorCode}
                        note={invoice.invoiceNumber}
                        compact
                      />
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500">Invoice not yet generated for this visit.</p>
              )}
            </div>
          )}

          {/* Footer & Doctor Signature Block */}
          <div className="print-avoid-break pt-5 border-t-2 border-slate-200 flex flex-wrap justify-between items-end gap-4 text-xs text-slate-500">
            <div className="space-y-1">
              <div className="font-bold text-slate-800">
                {activeProfile?.footerNote || `Thank you! Get well soon · धन्यवाद, लवकर बरे व्हा!`}
              </div>
              {activeProfile?.timings && (
                <div className="text-[11px] text-slate-500">OPD Timings: {activeProfile.timings}</div>
              )}
              <div className="text-[10px] text-slate-400">
                Computer-generated {mode === 'rx' ? 'prescription' : 'payment receipt'} · Valid without physical stamp
              </div>
            </div>
            <div className="text-right">
              <div className="h-8" />
              <div className={`font-extrabold border-t-2 pt-1 min-w-[180px] ${accentText} ${accentBorder}`}>
                {doctorInfo.name}
              </div>
              <div className="text-[10px] font-semibold text-slate-600">{doctorInfo.credentials}</div>
              <div className="text-[10px] text-slate-400">{doctorInfo.specialty}</div>
            </div>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
