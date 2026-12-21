import { useState } from 'react';
import { Download, Loader2, Printer, Send, X } from 'lucide-react';
import type { ClinicProfileRecord, InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatInr, formatToken } from '../utils/clinicLogic.ts';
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
  const [sendingWa, setSendingWa] = useState(false);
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

  const handleSendWhatsApp = async () => {
    if (!staffFetch || !invoice) return;
    setSendingWa(true);
    setWaStatus(null);
    try {
      const res = await staffFetch(`/api/invoices/${invoice.id}/send-whatsapp`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        whatsapp?: {
          configured?: boolean;
          phone?: string;
          sentCount?: number;
          totalCount?: number;
          results?: Array<{ docType: string; status: string; errorMessage?: string }>;
        };
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'WhatsApp send failed');
      }
      const wa = data.whatsapp;
      if (!wa?.configured) {
        setWaStatus({
          kind: 'warn',
          text: 'WhatsApp Cloud API not configured yet. Add credentials in Super Admin -> Settings.',
        });
      } else if ((wa.sentCount ?? 0) === 2) {
        setWaStatus({
          kind: 'ok',
          text: `Bill PDF & Rx PDF sent to WhatsApp (+${wa.phone}).`,
        });
      } else {
        const reason = wa.results?.find((r) => r.status !== 'sent')?.errorMessage || 'Check delivery log';
        setWaStatus({
          kind: 'err',
          text: `Sent ${wa.sentCount ?? 0}/2 PDFs: ${reason}`,
        });
      }
    } catch (error) {
      setWaStatus({
        kind: 'err',
        text: error instanceof Error ? error.message : 'WhatsApp send failed',
      });
    } finally {
      setSendingWa(false);
    }
  };

  const doctor = staffList.find((s) => s.code === visit.doctorCode);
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
            {staffFetch && invoice && (
              <button
                type="button"
                onClick={() => void handleSendWhatsApp()}
                disabled={sendingWa}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {sendingWa ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                Send Bill+Rx
              </button>
            )}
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

        <div id="clinic-print-sheet" className="p-4 sm:p-8 overflow-y-auto space-y-6 text-slate-900">
          {/* Letterhead */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-slate-900">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-[#28328c]">
                {activeProfile?.name || 'Chaudhari Skin & Dental Care Multispeciality Clinic'}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {activeProfile
                  ? `${activeProfile.address || activeProfile.city}${activeProfile.tagline ? ` · ${activeProfile.tagline}` : ''}${activeProfile.phone ? ` · ${activeProfile.phone}` : ''}`
                  : 'Khamgaon, Dist. Buldhana, Maharashtra · Skin & Cosmetology · Multispeciality Dental Care'}
              </p>
              {activeProfile?.profileType === 'visiting' && (
                <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700 mt-0.5">
                  Visiting Clinic — {activeProfile.city}{activeProfile.timings ? ` · ${activeProfile.timings}` : ''}
                </p>
              )}
            </div>
            <div className="text-right">
              <div className="text-sm font-bold text-slate-900">{doctor?.name ?? visit.doctorCode}</div>
              <div className="text-xs text-slate-600">{doctor?.credentials}</div>
              <div className="text-xs font-mono-tabular text-slate-500 mt-0.5">
                {visit.department === 'skin' ? 'Skin Section' : 'Dental Section'} · Token{' '}
                {formatToken(visit.department, visit.tokenNumber)}
              </div>
            </div>
          </div>

          {/* Patient Metadata */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div>
              <span className="text-slate-500 block">Patient Name</span>
              <span className="font-semibold text-slate-900">{visit.patient.fullName}</span>
            </div>
            <div>
              <span className="text-slate-500 block">UHID / Age & Gender</span>
              <span className="font-semibold font-mono-tabular text-slate-900">
                {visit.patient.uhid} · {visit.patient.age}y / {visit.patient.gender}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Mobile</span>
              <span className="font-semibold font-mono-tabular text-slate-900">{visit.patient.phone}</span>
            </div>
            <div>
              <span className="text-slate-500 block">Date & City</span>
              <span className="font-semibold text-slate-900">
                <span className="font-mono-tabular">{visit.visitDate}</span>
                {locationText ? ` · ${locationText}` : ''}
              </span>
            </div>
          </div>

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

              <div className="border-t border-slate-200 pt-4">
                <div className="text-sm font-bold text-slate-900 mb-2">Rx · Prescribed Medicines</div>
                {visit.prescriptions.length === 0 ? (
                  <p className="text-xs text-slate-500">No medicines prescribed.</p>
                ) : (
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-300 text-left text-slate-600">
                        <th className="py-2 pr-2 font-semibold">#</th>
                        <th className="py-2 pr-3 font-semibold">Medicine</th>
                        <th className="py-2 pr-3 font-semibold">Dosage / Freq</th>
                        <th className="py-2 pr-3 font-semibold">Duration</th>
                        <th className="py-2 font-semibold">Instructions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visit.prescriptions.map((rx, idx) => (
                        <tr key={`${rx.medicine}-${idx}`} className="border-b border-slate-100">
                          <td className="py-2 pr-2 font-mono-tabular text-slate-500">{idx + 1}</td>
                          <td className="py-2 pr-3 font-semibold text-slate-900">{rx.medicine}</td>
                          <td className="py-2 pr-3">
                            {rx.dosage} · {rx.frequency}
                          </td>
                          <td className="py-2 pr-3 font-mono-tabular">{rx.duration}</td>
                          <td className="py-2 text-slate-600">{rx.instructions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono-tabular font-semibold">
                      Invoice #{invoice.invoiceNumber}
                    </span>
                    <span className="font-semibold">
                      Status: {invoice.status.toUpperCase()} ({invoice.paymentMode})
                    </span>
                  </div>
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-300 text-left text-slate-600">
                        <th className="py-2 font-semibold">Service / Procedure</th>
                        <th className="py-2 text-right font-semibold">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoice.items.map((item, idx) => (
                        <tr key={`${item.label}-${idx}`} className="border-b border-slate-100">
                          <td className="py-2 text-slate-900">{item.label}</td>
                          <td className="py-2 text-right font-mono-tabular font-medium">
                            {formatInr(item.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="border-t border-slate-300 pt-3 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Subtotal</span>
                      <span className="font-mono-tabular">{formatInr(invoice.subtotal)}</span>
                    </div>
                    {invoice.discount > 0 && (
                      <div className="flex justify-between">
                        <span className="text-slate-600">Discount</span>
                        <span className="font-mono-tabular">-{formatInr(invoice.discount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-200">
                      <span>Net Total</span>
                      <span className="font-mono-tabular">{formatInr(invoice.total)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Paid Amount ({invoice.paymentMode})</span>
                      <span className="font-mono-tabular">{formatInr(invoice.paidAmount)}</span>
                    </div>
                  </div>
                  {invoice.paymentMode === 'UPI' && invoice.total > 0 && (
                    <div className="pt-4 border-t border-slate-200 flex justify-center">
                      <UpiQrCard amount={invoice.total} note={invoice.invoiceNumber} compact />
                    </div>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-500">Invoice not yet generated for this visit.</p>
              )}
            </div>
          )}

          <div className="pt-8 border-t border-slate-200 flex justify-between items-end text-xs text-slate-500">
            <span>Get well soon · Chaudhari Skin & Dental Care, Khamgaon</span>
            <div className="text-right">
              <div className="font-semibold text-slate-800">{doctor?.name ?? ''}</div>
              <div>Authorized Signatory</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
