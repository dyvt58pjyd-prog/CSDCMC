import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  IndianRupee,
  MessageCircle,
  Printer,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ClinicProfileRecord,
  Department,
  InvoiceRecord,
  PatientRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import { formatInr, formatTitleCaseName, formatToken } from '../utils/clinicLogic.ts';
import { buildReceiptWhatsAppMessage, openWhatsAppShare } from '../utils/whatsappShare.ts';
import { UpiQrCard } from './UpiQrCard.tsx';

interface DoctorSelfDeskPanelProps {
  initialTab: 'register' | 'billing';
  focusInvoiceId?: number | null;
  doctor: StaffProfile;
  patients: PatientRecord[];
  invoices: InvoiceRecord[];
  visits: VisitRecord[];
  activeProfile?: ClinicProfileRecord | null;
  onClose: () => void;
  onCreatePatient: (payload: {
    fullName: string;
    age: number;
    gender: string;
    phone: string;
    address?: string;
    city?: string;
    allergies?: string;
    bloodGroup?: string;
    medicalHistory?: string;
  }) => Promise<{ patient: PatientRecord; reusedExisting: boolean }>;
  onCheckIn: (payload: {
    patientId: number;
    department: Department;
    doctorCode: string;
    visitType?: string;
    consultationFee?: number;
    directExamine?: boolean;
  }) => Promise<VisitRecord>;
  onVisitStarted?: (visit: VisitRecord) => void;
  onSettleInvoice: (
    invoiceId: number,
    payload: { discount: number; paidAmount: number; paymentMode: string },
  ) => Promise<InvoiceRecord>;
  onOpenPrintReceipt: (visit: VisitRecord, invoice: InvoiceRecord) => void;
  onOpenPrintRx: (visit: VisitRecord) => void;
}

export function DoctorSelfDeskPanel({
  initialTab,
  focusInvoiceId,
  doctor,
  patients,
  invoices,
  visits,
  activeProfile,
  onClose,
  onCreatePatient,
  onCheckIn,
  onVisitStarted,
  onSettleInvoice,
  onOpenPrintReceipt,
  onOpenPrintRx,
}: DoctorSelfDeskPanelProps) {
  const [tab, setTab] = useState<'register' | 'billing'>(initialTab);

  // Register state
  const [searchQuery, setSearchQuery] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Male');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState(activeProfile?.city || 'Khamgaon');
  const [allergies, setAllergies] = useState('');
  const [visitType, setVisitType] = useState('New');
  const [autoCheckIn, setAutoCheckIn] = useState(true);
  const [registerBusy, setRegisterBusy] = useState(false);
  const [registerMsg, setRegisterMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Billing state (scoped to the doctor's own department)
  const dept: Department = doctor.department === 'dental' ? 'dental' : 'skin';
  const pendingInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.status !== 'paid' && inv.department === dept)
        .sort((a, b) => (a.id === focusInvoiceId ? -1 : b.id === focusInvoiceId ? 1 : b.id - a.id)),
    [invoices, focusInvoiceId, dept],
  );
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(
    focusInvoiceId ?? pendingInvoices[0]?.id ?? null,
  );
  const selectedInvoice = useMemo(
    () =>
      pendingInvoices.find((i) => i.id === selectedInvoiceId) ??
      invoices.find((i) => i.id === selectedInvoiceId) ??
      pendingInvoices[0] ??
      null,
    [pendingInvoices, invoices, selectedInvoiceId],
  );
  const [discount, setDiscount] = useState('0');
  const [paymentMode, setPaymentMode] = useState<'Cash' | 'UPI' | 'Card' | 'Split'>('UPI');
  const [customPaid, setCustomPaid] = useState<string>('');
  const [payBusy, setPayBusy] = useState(false);
  const [payMsg, setPayMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [lastPaid, setLastPaid] = useState<{ invoice: InvoiceRecord; visit: VisitRecord | null } | null>(null);

  const matchingPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.phone.includes(q) ||
          p.uhid.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [patients, searchQuery]);

  const defaultFee = activeProfile?.defaultFee || doctor.defaultFee || 300;

  const handleRegisterAndCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setRegisterMsg({ kind: 'err', text: 'Patient name is required.' });
      return;
    }
    setRegisterBusy(true);
    setRegisterMsg(null);
    try {
      const { patient, reusedExisting } = await onCreatePatient({
        fullName: fullName.trim(),
        age: Math.max(0, Number(age) || 0),
        gender,
        phone: phone.trim(),
        city: city.trim() || 'Khamgaon',
        allergies: allergies.trim(),
      });
      if (autoCheckIn) {
        const visit = await onCheckIn({
          patientId: patient.id,
          department: dept,
          doctorCode: doctor.code,
          visitType,
          consultationFee: defaultFee,
          directExamine: true,
        });
        setFullName('');
        setAge('');
        setPhone('');
        setAllergies('');
        if (onVisitStarted) {
          onVisitStarted(visit);
          return;
        }
        setRegisterMsg({
          kind: 'ok',
          text: `${reusedExisting ? 'Found existing' : 'Registered'} ${patient.fullName} — opened directly for examination (no token).`,
        });
      } else {
        setRegisterMsg({
          kind: 'ok',
          text: `${reusedExisting ? 'Existing patient matched:' : 'Registered:'} ${patient.fullName} (${patient.uhid}).`,
        });
      }
      setFullName('');
      setAge('');
      setPhone('');
      setAllergies('');
    } catch (err) {
      setRegisterMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Registration failed.',
      });
    } finally {
      setRegisterBusy(false);
    }
  };

  const handleQuickCheckInExisting = async (p: PatientRecord) => {
    setRegisterBusy(true);
    setRegisterMsg(null);
    try {
      const visit = await onCheckIn({
        patientId: p.id,
        department: dept,
        doctorCode: doctor.code,
        visitType: 'Follow-up',
        consultationFee: defaultFee,
        directExamine: true,
      });
      setSearchQuery('');
      if (onVisitStarted) {
        onVisitStarted(visit);
        return;
      }
      setRegisterMsg({
        kind: 'ok',
        text: `Opened ${p.fullName} directly for examination (no token).`,
      });
    } catch (err) {
      setRegisterMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Check-in failed.',
      });
    } finally {
      setRegisterBusy(false);
    }
  };

  const discountNum = Math.max(0, Number(discount) || 0);
  const netPayable = selectedInvoice
    ? Math.max(0, selectedInvoice.subtotal - discountNum)
    : 0;
  const amountToCollect = customPaid.trim() === '' ? Math.max(0, netPayable - (selectedInvoice?.paidAmount ?? 0)) : Math.max(0, Number(customPaid) || 0);

  const handleCollectPayment = async () => {
    if (!selectedInvoice) return;
    setPayBusy(true);
    setPayMsg(null);
    try {
      const totalPaid = (selectedInvoice.paidAmount ?? 0) + amountToCollect;
      const updated = await onSettleInvoice(selectedInvoice.id, {
        discount: discountNum,
        paidAmount: totalPaid,
        paymentMode,
      });
      const linkedVisit = visits.find((v) => v.id === updated.visitId) ?? null;
      setLastPaid({ invoice: updated, visit: linkedVisit });
      setPayMsg({
        kind: 'ok',
        text: `Collected ${formatInr(amountToCollect)} (${paymentMode}) for ${updated.patient.fullName}! Invoice ${updated.invoiceNumber} is ${updated.status.toUpperCase()}.`,
      });
      setDiscount('0');
      setCustomPaid('');
    } catch (err) {
      setPayMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Payment collection failed.',
      });
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 backdrop-blur-[2px]">
      <div className="w-full max-w-3xl rounded-xl bg-white shadow-2xl border border-[#e2e6ec] overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#28328c] text-white">
          <div>
            <h2 className="text-base font-bold leading-tight">Doctor Self-Desk (Reception Mode)</h2>
            <p className="text-[11px] text-white/75">
              Register patients for direct examination (no token) and collect payments when reception is away
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[#e2e6ec] bg-slate-50 px-5 pt-2 gap-2">
          <button
            type="button"
            onClick={() => setTab('register')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border-b-2 transition-colors ${
              tab === 'register'
                ? 'border-[#199fd9] text-[#28328c] bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" /> Register & Check In Patient
          </button>
          <button
            type="button"
            onClick={() => setTab('billing')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold border-b-2 transition-colors ${
              tab === 'billing'
                ? 'border-[#199fd9] text-[#28328c] bg-white rounded-t-lg'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <IndianRupee className="h-3.5 w-3.5" /> Collect Bill
            {pendingInvoices.length > 0 && (
              <span className="ml-1 rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[10px] font-bold">
                {pendingInvoices.length}
              </span>
            )}
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {tab === 'register' && (
            <>
              {registerMsg && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold flex items-center gap-2 ${
                    registerMsg.kind === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  {registerMsg.kind === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                  {registerMsg.text}
                </div>
              )}

              {/* Quick Existing Patient Check-in */}
              <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-3.5 space-y-2.5">
                <label className="text-[11px] font-bold uppercase text-slate-500 flex items-center gap-1.5">
                  <Search className="h-3.5 w-3.5 text-[#199fd9]" /> Quick Check-In Existing Patient
                </label>
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Type name, mobile number, or UHID..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
                />
                {matchingPatients.length > 0 && (
                  <div className="divide-y divide-[#e2e6ec] rounded-lg border border-[#e2e6ec] bg-white overflow-hidden">
                    {matchingPatients.map((p) => (
                      <div key={p.id} className="flex items-center justify-between px-3 py-2 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">{p.fullName}</div>
                          <div className="text-[11px] text-slate-500 font-mono-tabular">
                            {p.uhid} · {p.phone} · {p.age}y/{p.gender}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={registerBusy}
                          onClick={() => void handleQuickCheckInExisting(p)}
                          className="px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white font-bold text-[11px]"
                        >
                          Examine Now
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* New Patient Form */}
              <form onSubmit={handleRegisterAndCheckIn} className="space-y-3">
                <div>
                  <h3 className="text-xs font-bold uppercase text-slate-500">Direct Examination / Register Patient</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Patients registered by the doctor go straight to examination without a token and are saved permanently.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Full Name *</span>
                    <input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(formatTitleCaseName(e.target.value))}
                      placeholder="Patient full name"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Mobile Number (Optional)</span>
                    <input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="10-digit WhatsApp number (optional)"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono-tabular focus:border-[#199fd9] focus:outline-none"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Age</span>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        value={age}
                        onChange={(e) => setAge(e.target.value)}
                        placeholder="Years"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-semibold text-slate-600">Gender</span>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                      >
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                      </select>
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">City / Village</span>
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Known Allergies (Optional)</span>
                    <input
                      value={allergies}
                      onChange={(e) => setAllergies(e.target.value)}
                      placeholder="e.g. Penicillin, Sulfa"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-semibold text-slate-600">Visit Type</span>
                    <select
                      value={visitType}
                      onChange={(e) => setVisitType(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                    >
                      <option value="New">New Consultation</option>
                      <option value="Follow-up">Follow-up</option>
                      <option value="Procedure">Procedure</option>
                    </select>
                  </label>
                </div>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={autoCheckIn}
                    onChange={(e) => setAutoCheckIn(e.target.checked)}
                    className="rounded border-slate-300 text-[#199fd9]"
                  />
                  Start examination directly (no token) &amp; save to records (Fee: ₹{defaultFee})
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={registerBusy}
                    className="px-5 py-2 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold disabled:opacity-60"
                  >
                    {registerBusy
                      ? 'Saving...'
                      : autoCheckIn
                        ? 'Register & Examine Now'
                        : 'Register Patient'}
                  </button>
                </div>
              </form>
            </>
          )}

          {tab === 'billing' && (
            <div className="space-y-4">
              {payMsg && (
                <div
                  className={`rounded-lg border px-3 py-2.5 text-xs font-semibold space-y-2 ${
                    payMsg.kind === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {payMsg.kind === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                    {payMsg.text}
                  </div>
                  {lastPaid && lastPaid.visit && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => onOpenPrintReceipt(lastPaid.visit!, lastPaid.invoice)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-emerald-300 text-emerald-800 font-bold"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPrintRx(lastPaid.visit!)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white border border-emerald-300 text-emerald-800 font-bold"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print Rx
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const msg = buildReceiptWhatsAppMessage({
                            visit: lastPaid.visit!,
                            invoice: lastPaid.invoice,
                            doctor,
                            activeProfile,
                          });
                          openWhatsAppShare(lastPaid.visit!.patient.phone, msg);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#25D366] text-white font-bold"
                      >
                        <MessageCircle className="h-3.5 w-3.5" /> Share Receipt on WhatsApp
                      </button>
                    </div>
                  )}
                </div>
              )}

              {pendingInvoices.length === 0 ? (
                <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-6 text-center text-xs text-slate-500">
                  All bills are settled! No pending payments right now.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                  {/* Invoice List */}
                  <div className="md:col-span-2 space-y-2 max-h-80 overflow-y-auto pr-1">
                    {pendingInvoices.map((inv) => {
                      const active = selectedInvoice?.id === inv.id;
                      const due = Math.max(0, inv.total - inv.paidAmount);
                      return (
                        <button
                          key={inv.id}
                          type="button"
                          onClick={() => {
                            setSelectedInvoiceId(inv.id);
                            setDiscount(String(inv.discount || 0));
                            setCustomPaid('');
                            setPayMsg(null);
                          }}
                          className={`w-full text-left rounded-xl border p-3 text-xs transition-all ${
                            active
                              ? 'border-[#199fd9] bg-[#e8f6fd]/70 ring-1 ring-[#199fd9]/30'
                              : 'border-[#e2e6ec] bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 truncate">{inv.patient.fullName}</span>
                            <span className="font-mono-tabular font-bold text-amber-700 shrink-0">
                              {formatInr(due)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono-tabular">
                            {inv.invoiceNumber} · {inv.status.toUpperCase()}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Collect Panel */}
                  {selectedInvoice && (
                    <div className="md:col-span-3 rounded-xl border border-[#e2e6ec] bg-slate-50 p-4 space-y-3 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-[#28328c]">
                            {selectedInvoice.patient.fullName}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-tabular">
                            {selectedInvoice.invoiceNumber} · {selectedInvoice.patient.phone}
                          </div>
                        </div>
                        <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold uppercase">
                          {selectedInvoice.status}
                        </span>
                      </div>

                      <div className="rounded-lg bg-white border border-[#e2e6ec] divide-y divide-slate-100">
                        {selectedInvoice.items.map((item, idx) => (
                          <div key={idx} className="flex justify-between px-3 py-1.5">
                            <span className="text-slate-700">{item.label}</span>
                            <span className="font-mono-tabular font-semibold">{formatInr(item.amount)}</span>
                          </div>
                        ))}
                        <div className="flex justify-between px-3 py-2 font-bold bg-slate-50">
                          <span>Subtotal</span>
                          <span className="font-mono-tabular">{formatInr(selectedInvoice.subtotal)}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="font-semibold text-slate-600">Discount (₹)</span>
                          <input
                            type="number"
                            min={0}
                            value={discount}
                            onChange={(e) => setDiscount(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-tabular"
                          />
                        </label>
                        <label className="block">
                          <span className="font-semibold text-slate-600">Collect Now (₹)</span>
                          <input
                            type="number"
                            min={0}
                            value={customPaid === '' ? String(amountToCollect) : customPaid}
                            onChange={(e) => setCustomPaid(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono-tabular font-bold"
                          />
                        </label>
                      </div>

                      <div>
                        <span className="font-semibold text-slate-600 block mb-1">Payment Mode</span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['UPI', 'Cash', 'Card', 'Split'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setPaymentMode(m)}
                              className={`py-1.5 rounded-lg border font-bold text-[11px] ${
                                paymentMode === m
                                  ? 'bg-[#199fd9] border-[#199fd9] text-white'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>

                      {paymentMode === 'UPI' && amountToCollect > 0 && (
                        <UpiQrCard
                          amount={amountToCollect}
                          doctorCode={selectedInvoice.doctorCode || doctor.code}
                          note={`${selectedInvoice.invoiceNumber} - ${selectedInvoice.patient.fullName}`}
                        />
                      )}

                      <button
                        type="button"
                        disabled={payBusy || amountToCollect <= 0}
                        onClick={() => void handleCollectPayment()}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 text-xs font-bold disabled:opacity-50"
                      >
                        <CreditCard className="h-4 w-4" />
                        {payBusy
                          ? 'Collecting...'
                          : `Collect ${formatInr(amountToCollect)} (${paymentMode}) & Complete`}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
