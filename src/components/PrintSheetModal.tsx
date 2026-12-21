import { useState } from 'react';
import { Download, Loader2, MessageCircle, Printer, X } from 'lucide-react';
import type { ClinicProfileRecord, InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatInr, formatToken } from '../utils/clinicLogic.ts';
import { getDoctorDisplayInfo } from '../utils/doctorDirectory.ts';
import {
  buildPrescriptionWhatsAppMessage,
  buildReceiptWhatsAppMessage,
  normalizeWhatsAppPhone,
  openWhatsAppShare,
} from '../utils/whatsappShare.ts';
import { UpiQrCard } from './UpiQrCard.tsx';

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

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'rx' ? 'Prescription Print Preview' : 'Receipt Print Preview'}
    >
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90dvh] flex flex-col overflow-hidden animate-modal-pop">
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

        <div id="clinic-print-sheet" className="p-4 sm:p-8 overflow-y-auto space-y-5 text-slate-900 bg-white">
          {/* Top Brand Accent Bar */}
          <div className="h-1.5 w-full rounded-full bg-gradient-to-r from-[#28328c] via-[#199fd9] to-[#28328c]" />

          {/* Professional Medical Letterhead */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-[#28328c]">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#199fd9] mb-0.5">
                {visit.department === 'dental'
                  ? 'Dental Care Department'
                  : 'Dermatology & Cosmetology Department'}{' '}
                · {mode === 'rx' ? 'Medical Prescription' : 'Official Payment Receipt'}
              </div>
              <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#28328c] leading-tight">
                {activeProfile?.name || 'Chaudhari Skin & Dental Care Multispeciality Clinic'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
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
            <div className="text-left sm:text-right">
              <div className="text-sm font-extrabold text-slate-900">{doctorInfo.name}</div>
              <div className="text-xs font-semibold text-[#28328c]">{doctorInfo.credentials}</div>
              <div className="text-[11px] text-slate-600">
                {doctorInfo.marathiSpecialty || doctorInfo.specialty}
              </div>
              <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#e8f6fd] border border-[#199fd9]/30 px-2.5 py-0.5 text-[11px] font-bold font-mono-tabular text-[#0c5d82]">
                {visit.department === 'skin' ? 'Skin OPD' : 'Dental OPD'} · {formatToken(visit.department, visit.tokenNumber)}
              </div>
            </div>
          </div>

          {/* Patient Metadata Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-[#e2e6ec] rounded-xl p-3.5">
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">Patient Name</span>
              <span className="font-bold text-slate-900">{visit.patient.fullName}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">UHID / Age &amp; Sex</span>
              <span className="font-semibold font-mono-tabular text-slate-900">
                {visit.patient.uhid} · {visit.patient.age}y / {visit.patient.gender}
              </span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">WhatsApp / Mobile</span>
              <span className="font-semibold font-mono-tabular text-slate-900">{visit.patient.phone || '—'}</span>
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold tracking-wide text-slate-400 block">Date &amp; City</span>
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
                      <div className="font-semibold text-slate-700 mb-1">Chief Complaints</div>
                      <p className="text-slate-800">{visit.chiefComplaints.join(' · ')}</p>
                    </div>
                  )}
                  {visit.diagnosis.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-700 mb-1">Clinical Diagnosis</div>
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
                  <span className="text-sm font-extrabold text-[#28328c] tracking-tight">Prescribed Medicines</span>
                </div>
                {visit.prescriptions.length === 0 ? (
                  <p className="text-xs text-slate-500">No medicines prescribed.</p>
                ) : (
                  <div className="rounded-xl border border-[#e2e6ec] overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-[#e2e6ec] text-left text-slate-600 uppercase text-[10px] tracking-wide">
                          <th className="py-2.5 pl-3 pr-2 font-bold">#</th>
                          <th className="py-2.5 pr-3 font-bold">Medicine</th>
                          <th className="py-2.5 pr-3 font-bold">Dosage / Freq</th>
                          <th className="py-2.5 pr-3 font-bold">Duration</th>
                          <th className="py-2.5 pr-3 font-bold">Instructions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visit.prescriptions.map((rx, idx) => (
                          <tr
                            key={`${rx.medicine}-${idx}`}
                            className={`border-b border-slate-100 last:border-b-0 ${idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}`}
                          >
                            <td className="py-2.5 pl-3 pr-2 font-mono-tabular text-slate-400 font-semibold">{idx + 1}</td>
                            <td className="py-2.5 pr-3 font-bold text-slate-900">{rx.medicine}</td>
                            <td className="py-2.5 pr-3 text-slate-700">
                              {rx.dosage} · {rx.frequency}
                            </td>
                            <td className="py-2.5 pr-3 font-mono-tabular font-semibold text-slate-800">{rx.duration}</td>
                            <td className="py-2.5 pr-3 text-slate-600">{rx.instructions}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {(visit.advice || visit.followUpDate) && (
                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 text-xs">
                  <div>
                    {visit.advice && (
                      <>
                        <span className="font-semibold text-slate-700">Advice: </span>
                        <span>{visit.advice}</span>
                      </>
                    )}
                  </div>
                  {visit.followUpDate && (
                    <div className="font-semibold font-mono-tabular text-slate-900">
                      Next Follow-Up: {visit.followUpDate}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {invoice ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono-tabular font-bold text-[#28328c] text-sm">
                      Invoice #{invoice.invoiceNumber}
                    </span>
                    <span
                      className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider border ${
                        invoice.status === 'paid'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                          : invoice.status === 'partial'
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : 'bg-rose-50 text-rose-700 border-rose-300'
                      }`}
                    >
                      {invoice.status.toUpperCase()} · {invoice.paymentMode}
                    </span>
                  </div>
                  <div className="rounded-xl border border-[#e2e6ec] overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-slate-100 border-b border-[#e2e6ec] text-left text-slate-600 uppercase text-[10px] tracking-wide">
                          <th className="py-2.5 px-3 font-bold">Service / Procedure</th>
                          <th className="py-2.5 px-3 text-right font-bold">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoice.items.map((item, idx) => (
                          <tr
                            key={`${item.label}-${idx}`}
                            className={`border-b border-slate-100 last:border-b-0 ${idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}`}
                          >
                            <td className="py-2.5 px-3 text-slate-900 font-medium">{item.label}</td>
                            <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-slate-800">
                              {formatInr(item.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-[#e2e6ec] p-4 space-y-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono-tabular font-semibold">{formatInr(invoice.subtotal)}</span>
                    </div>
                    {invoice.discount > 0 && (
                      <div className="flex justify-between text-rose-600">
                        <span>Discount</span>
                        <span className="font-mono-tabular font-semibold">-{formatInr(invoice.discount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-extrabold text-[#28328c] pt-2 border-t border-slate-200">
                      <span>Net Total</span>
                      <span className="font-mono-tabular">{formatInr(invoice.total)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>Paid Amount ({invoice.paymentMode})</span>
                      <span className="font-mono-tabular">{formatInr(invoice.paidAmount)}</span>
                    </div>
                    {invoice.total > invoice.paidAmount && (
                      <div className="flex justify-between text-amber-700 font-bold">
                        <span>Balance Due</span>
                        <span className="font-mono-tabular">{formatInr(invoice.total - invoice.paidAmount)}</span>
                      </div>
                    )}
                  </div>
                  {invoice.status !== 'paid' && invoice.paymentMode === 'UPI' && invoice.total > invoice.paidAmount && (
                    <div className="pt-4 border-t border-slate-200 flex justify-center">
                      <UpiQrCard
                        amount={Math.max(0, invoice.total - invoice.paidAmount)}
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

          <div className="pt-6 border-t-2 border-slate-200 flex flex-wrap justify-between items-end gap-4 text-xs text-slate-500">
            <div>
              <div className="font-semibold text-slate-700">
                {activeProfile?.footerNote || `Get well soon · ${activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic'}, ${activeProfile?.city || 'Khamgaon'}`}
              </div>
              {activeProfile?.timings && (
                <div className="text-[11px] text-slate-400 mt-0.5">OPD Timings: {activeProfile.timings}</div>
              )}
            </div>
            <div className="text-right">
              <div className="h-8" />
              <div className="font-bold text-[#28328c] border-t border-slate-400 pt-1 min-w-[160px]">
                {doctorInfo.name}
              </div>
              <div className="text-[10px] text-slate-500">{doctorInfo.credentials}</div>
              <div className="text-[10px] text-slate-400">
                {doctorInfo.marathiSpecialty || doctorInfo.specialty}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
