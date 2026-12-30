import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  IndianRupee,
  Megaphone,
  Printer,
  Search,
  Tv,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicalTemplate,
  Department,
  InvoiceRecord,
  PatientRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import {
  findDuplicatePatientMatches,
  formatInr,
  formatTitleCaseName,
  formatToken,
  getDoctorShortName,
  getStatusLabel,
  getTodayYmd,
} from '../utils/clinicLogic.ts';
import type { ReceptionPage } from '../utils/clinicRoutes.ts';
import { getInvoicePayments } from '../utils/billing.ts';
import { AppointmentsTab } from './AppointmentsTab.tsx';
import { PatientDirectoryTab } from './PatientDirectoryTab.tsx';
import { UpiQrCard } from './UpiQrCard.tsx';

interface ReceptionWorkspaceProps {
  staffList: StaffProfile[];
  patients: PatientRecord[];
  visits: VisitRecord[];
  invoices: InvoiceRecord[];
  appointments: AppointmentRecord[];
  templates: ClinicalTemplate[];
  activePage?: ReceptionPage;
  onNavigatePage?: (page: ReceptionPage) => void;
  onCreatePatient: (payload: {
    fullName: string;
    age: number;
    gender: string;
    phone: string;
    address: string;
    city: string;
    allergies: string;
    medicalHistory: string;
  }) => Promise<{ patient: PatientRecord; reusedExisting?: boolean }>;
  onUpdatePatient: (
    id: number,
    payload: {
      fullName?: string;
      age?: number;
      gender?: string;
      phone?: string;
      address?: string;
      city?: string;
      allergies?: string;
      bloodGroup?: string;
      medicalHistory?: string;
    },
  ) => Promise<PatientRecord>;
  onFetchPatientHistory: (patientId: number) => Promise<{
    visits: Omit<VisitRecord, 'patient'>[];
    invoices: InvoiceRecord[];
  }>;
  onCheckIn: (payload: {
    patientId: number;
    department: Department;
    doctorCode: string;
    visitType: string;
    chiefComplaints: string[];
    notes: string;
  }) => Promise<VisitRecord>;
  onSettleInvoice: (
    invoiceId: number,
    payload: { discount: number; paidAmount: number; paymentMode: string },
  ) => Promise<InvoiceRecord>;
  onBookAppointment: (payload: {
    patientId: number;
    department: Department;
    doctorCode: string;
    appointmentDate: string;
    timeSlot: string;
    reason?: string;
  }) => Promise<void>;
  onCheckInAppointment: (appointmentId: number) => Promise<void>;
  onCancelAppointment: (appointmentId: number) => Promise<void>;
  onSendAlert: (payload: {
    targetRole: string;
    targetCode?: string;
    alertType: 'call' | 'command' | 'urgent';
    message: string;
  }) => Promise<void>;
  onCallTv: (payload: {
    tokenNumber: number;
    department: Department;
    doctorCode: string;
    patientName?: string;
  }) => Promise<void>;
  onOpenPrintRx: (visit: VisitRecord) => void;
  onOpenPrintReceipt?: (visit: VisitRecord, invoice: InvoiceRecord) => void;
  receiptGenerationEnabled?: boolean;
  departmentFees?: { skin: number; dental: number };
}

export function ReceptionWorkspace({
  staffList,
  patients,
  visits,
  invoices,
  appointments,
  activePage,
  onNavigatePage,
  onCreatePatient,
  onUpdatePatient,
  onFetchPatientHistory,
  onCheckIn,
  onSettleInvoice,
  onBookAppointment,
  onCheckInAppointment,
  onCancelAppointment,
  onCallTv,
  onOpenPrintRx,
  onOpenPrintReceipt,
  receiptGenerationEnabled = false,
  departmentFees,
}: ReceptionWorkspaceProps) {
  const doctors = useMemo(
    () => staffList.filter((s) => s.role === 'doctor' && s.isActive),
    [staffList],
  );

  const [activeTab, setActiveTab] = useState<'desk' | 'billing' | 'appointments' | 'patients'>(
    () => activePage ?? 'desk',
  );

  useEffect(() => {
    if (activePage) {
      setActiveTab(activePage);
    }
  }, [activePage]);

  const selectTab = useCallback(
    (tab: ReceptionPage) => {
      setActiveTab(tab);
      onNavigatePage?.(tab);
    },
    [onNavigatePage],
  );
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(null);
  const [department, setDepartment] = useState<Department>('skin');
  const [doctorCode, setDoctorCode] = useState<string>('dr_rajanikant');
  const [visitType, setVisitType] = useState<'New' | 'Follow-up' | 'Procedure'>('New');
  const [checkInNotes, setCheckInNotes] = useState('');
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkInSuccess, setCheckInSuccess] = useState('');

  // New Patient Registration Modal
  const [showNewPatient, setShowNewPatient] = useState(false);
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('28');
  const [gender, setGender] = useState<'Female' | 'Male' | 'Other'>('Female');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Khamgaon');
  const [allergies, setAllergies] = useState('');
  const [medicalHistory, setMedicalHistory] = useState('');
  const [savingPatient, setSavingPatient] = useState(false);
  const [patientError, setPatientError] = useState('');

  // TV call-on-token state
  const [callingVisitId, setCallingVisitId] = useState<number | null>(null);
  const [callNotice, setCallNotice] = useState('');
  const [callError, setCallError] = useState('');

  const handleCallOnTv = async (v: VisitRecord) => {
    if (callingVisitId) return;
    setCallingVisitId(v.id);
    setCallError('');
    setCallNotice('');
    try {
      await onCallTv({
        tokenNumber: v.tokenNumber,
        department: v.department,
        doctorCode: v.doctorCode,
        patientName: v.patient.fullName,
      });
      setCallNotice(
        `Called token ${formatToken(v.department, v.tokenNumber)} (${v.patient.fullName}) on TV with sound.`,
      );
      window.setTimeout(() => setCallNotice(''), 8000);
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Could not call token on TV');
    } finally {
      setCallingVisitId(null);
    }
  };

  // Billing Modal
  const [activeInvoice, setActiveInvoice] = useState<InvoiceRecord | null>(null);
  const [discountInput, setDiscountInput] = useState('0');
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'Cash' | 'Card'>('UPI');
  const [settling, setSettling] = useState(false);

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return [];
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.uhid.toLowerCase().includes(q) ||
          (p.city || '').toLowerCase().includes(q) ||
          (p.address || '').toLowerCase().includes(q),
      )
      .slice(0, 15);
  }, [patients, patientSearch]);

  const deptDoctors = doctors.filter((d) => d.department === department);

  const switchDepartment = (nextDept: Department) => {
    setDepartment(nextDept);
    const firstDoc = doctors.find((d) => d.department === nextDept);
    if (firstDoc) setDoctorCode(firstDoc.code);
  };

  const duplicateMatches = useMemo(
    () => findDuplicatePatientMatches(patients, phone, fullName),
    [patients, phone, fullName],
  );

  const selectExistingFromModal = (existing: PatientRecord) => {
    setSelectedPatient(existing);
    setPatientSearch(existing.fullName);
    setShowNewPatient(false);
    setFullName('');
    setPhone('');
    setAddress('');
    setCity('Khamgaon');
    setAllergies('');
    setMedicalHistory('');
    selectTab('desk');
    setCheckInSuccess(
      `Existing patient ${existing.fullName} (${existing.uhid}) selected — choose Skin or Dental below and issue token.`,
    );
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setPatientError('Full name is required.');
      return;
    }
    setSavingPatient(true);
    setPatientError('');
    try {
      const result = await onCreatePatient({
        fullName: fullName.trim(),
        age: Number(age) || 25,
        gender,
        phone: phone.trim(),
        address: address.trim(),
        city: city.trim() || 'Khamgaon',
        allergies: allergies.trim(),
        medicalHistory: medicalHistory.trim(),
      });
      setSelectedPatient(result.patient);
      setShowNewPatient(false);
      setFullName('');
      setPhone('');
      setAddress('');
      setCity('Khamgaon');
      setAllergies('');
      setMedicalHistory('');
      if (result.reusedExisting) {
        selectTab('desk');
        setCheckInSuccess(
          `Existing UHID ${result.patient.uhid} matched for ${result.patient.fullName} (no duplicate created). Choose Skin or Dental and issue token.`,
        );
      }
    } catch (err) {
      setPatientError(err instanceof Error ? err.message : 'Unable to register patient');
    } finally {
      setSavingPatient(false);
    }
  };

  const handleIssueToken = async () => {
    if (!selectedPatient || !doctorCode || checkingIn) return;
    setCheckingIn(true);
    setCheckInSuccess('');
    try {
      const created = await onCheckIn({
        patientId: selectedPatient.id,
        department,
        doctorCode,
        visitType,
        chiefComplaints: [],
        notes: checkInNotes.trim(),
      });
      setCheckInNotes('');
      setCheckInSuccess(
        `Token ${formatToken(created.department, created.tokenNumber)} assigned for ${created.patient.fullName}.`,
      );
    } finally {
      setCheckingIn(false);
    }
  };

  const pendingInvoices = invoices.filter((inv) => inv.status !== 'paid');
  const paidInvoices = invoices.filter((inv) => inv.status === 'paid');
  const today = getTodayYmd();
  // Today's collection = payments received today (by payment date), including partial payments.
  const todayCollected = invoices.reduce(
    (acc, inv) =>
      acc +
      getInvoicePayments(inv)
        .filter((payment) => payment.paidOn === today)
        .reduce((sum, payment) => sum + payment.amount, 0),
    0,
  );

  const openSettleModal = (inv: InvoiceRecord) => {
    setActiveInvoice(inv);
    setDiscountInput(String(inv.discount || 0));
    setPaymentMode(inv.paymentMode === 'Cash' || inv.paymentMode === 'Card' ? inv.paymentMode : 'UPI');
  };

  const handleSettle = async () => {
    if (!activeInvoice || settling) return;
    setSettling(true);
    try {
      const discount = Math.max(0, Math.round(Number(discountInput) || 0));
      const finalTotal = Math.max(0, activeInvoice.subtotal - discount);
      const updated = await onSettleInvoice(activeInvoice.id, {
        discount,
        paidAmount: finalTotal,
        paymentMode,
      });
      setActiveInvoice(null);
      if (receiptGenerationEnabled && onOpenPrintReceipt) {
        onOpenPrintReceipt({ ...updated.visit, patient: updated.patient }, updated);
      }
    } finally {
      setSettling(false);
    }
  };

  return (
    <div className="space-y-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-6 animate-panel-enter">
      {/* Desktop Top Navigation + Billing KPIs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="hidden lg:flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1">
          {(
            [
              { id: 'desk', label: 'OPD Check-In & Live Queue' },
              { id: 'billing', label: `Billing Counter (${pendingInvoices.length})` },
              { id: 'appointments', label: 'Appointments' },
              { id: 'patients', label: `Patients & Receipts (${patients.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs w-full lg:w-auto justify-between lg:justify-end">
          <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2 flex items-center gap-2">
            <IndianRupee className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span className="text-slate-500">Collected:</span>
            <span className="font-mono-tabular font-bold text-slate-900">{formatInr(todayCollected)}</span>
          </div>
          <button
            type="button"
            onClick={() => window.open('/display', '_blank', 'noopener')}
            className="tap-chip min-h-[42px] px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Tv className="w-3.5 h-3.5" aria-hidden="true" />
            TV Display
          </button>
          <button
            type="button"
            onClick={() => setShowNewPatient(true)}
            className="tap-chip min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            New Patient
          </button>
        </div>
      </div>

      {activeTab === 'desk' && (
        <div className="stagger-children grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Check-In Form */}
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">OPD Check-In</h2>
              <span className="text-xs text-slate-500">Skin & Dental</span>
            </div>

            {checkInSuccess && (
              <div className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{checkInSuccess}</span>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="reception-search" className="text-xs font-semibold text-slate-700">
                  Select Patient (Name, Mobile, or City)
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewPatient(true)}
                  className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  + Register New
                </button>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="reception-search"
                  type="search"
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Search patient name, mobile, UHID, or city..."
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {!patientSearch.trim() ? (
                  <p className="px-3 py-4 text-center text-xs text-slate-500">
                    Type patient name, mobile number, UHID, or city to see matching patients.
                  </p>
                ) : filteredPatients.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-slate-500">
                    No matching patient found. Use + Register New for a new patient.
                  </p>
                ) : filteredPatients.map((p) => {
                  const active = selectedPatient?.id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPatient(p)}
                      className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                        active ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{p.fullName}</div>
                        <div className={`truncate ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                          {p.uhid} · {p.age}y/{p.gender} · {[p.address, p.city].filter(Boolean).join(', ')}
                        </div>
                      </div>
                      <span className={`font-mono-tabular shrink-0 ${active ? 'text-teal-200' : 'text-slate-600'}`}>
                        {p.phone}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 block">Clinic Section</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => switchDepartment('skin')}
                  className={`tap-chip min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    department === 'skin'
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Skin Section
                </button>
                <button
                  type="button"
                  onClick={() => switchDepartment('dental')}
                  className={`tap-chip min-h-[44px] py-2.5 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                    department === 'dental'
                      ? 'bg-indigo-700 border-indigo-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Dental Section
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 block">Assign Doctor</span>
              <div className="space-y-1.5">
                {deptDoctors.map((doc) => {
                  const chosen = doctorCode === doc.code;
                  return (
                    <button
                      key={doc.code}
                      type="button"
                      onClick={() => setDoctorCode(doc.code)}
                      className={`tap-chip w-full min-h-[48px] text-left px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs cursor-pointer ${
                        chosen
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="font-semibold">{doc.name}</div>
                        <div className={chosen ? 'text-slate-300' : 'text-slate-500'}>
                          {doc.credentials}
                        </div>
                      </div>
                      <span className="font-mono-tabular font-bold">{formatInr(doc.defaultFee)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 block">Visit Type</span>
              <div className="grid grid-cols-3 gap-2">
                {(['New', 'Follow-up', 'Procedure'] as const).map((vt) => (
                  <button
                    key={vt}
                    type="button"
                    onClick={() => setVisitType(vt)}
                    className={`tap-chip min-h-[40px] py-2 px-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                      visitType === vt
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {vt}
                  </button>
                ))}
              </div>
            </div>

            <input
              type="text"
              value={checkInNotes}
              onChange={(e) => setCheckInNotes(e.target.value)}
              placeholder="Optional reception note (e.g. Urgent pain)"
              aria-label="Reception note"
              className="w-full min-h-[44px] px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />

            <button
              type="button"
              disabled={!selectedPatient || checkingIn}
              onClick={() => void handleIssueToken()}
              className="tap-chip w-full min-h-[48px] py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
            >
              {checkingIn
                ? 'Issuing Token...'
                : selectedPatient
                  ? `Issue Token for ${selectedPatient.fullName}`
                  : 'Select Patient Above'}
            </button>
          </section>

          {/* Live Today Queue Board */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Today&apos;s Live OPD Queue</h2>
                <p className="text-xs text-slate-500">
                  Real-time sync with Skin & Dental cabins
                </p>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-slate-700">
                {visits.length} visits
              </span>
            </div>

            {(callNotice || callError) && (
              <div
                className={`px-4 py-2.5 text-xs font-medium border-b ${
                  callError
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {callError || callNotice}
              </div>
            )}
            <div className="divide-y divide-slate-100">
              {visits.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  No patients checked in yet today.
                </p>
              ) : (
                visits.map((v) => {
                  const inv = invoices.find((i) => i.visitId === v.id);
                  return (
                    <div
                      key={v.id}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50/70"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`font-mono-tabular text-xs font-bold px-2.5 py-1 rounded-lg border shrink-0 ${
                            v.department === 'skin'
                              ? 'bg-teal-50 text-teal-800 border-teal-200'
                              : 'bg-indigo-50 text-indigo-800 border-indigo-200'
                          }`}
                        >
                          {formatToken(v.department, v.tokenNumber)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-900 truncate">
                              {v.patient.fullName}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                                v.visitType === 'Scheduled'
                                  ? 'bg-sky-100 text-sky-800'
                                  : v.visitType === 'Referral'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {v.visitType === 'Scheduled'
                                ? 'Booked'
                                : v.visitType === 'Referral'
                                  ? 'Referral'
                                  : 'Walk-In'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {getDoctorShortName(v.doctorCode)} · {v.patient.phone} · {v.patient.city}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap justify-end shrink-0">
                        <span className="text-xs font-semibold text-slate-700">
                          {getStatusLabel(v.status)}
                        </span>
                        {v.status === 'waiting' && (
                          <button
                            type="button"
                            disabled={callingVisitId === v.id}
                            onClick={() => void handleCallOnTv(v)}
                            className="tap-chip min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                            {callingVisitId === v.id ? 'Calling...' : 'Call on TV'}
                          </button>
                        )}
                        {v.status === 'billing_pending' && inv && (
                          <button
                            type="button"
                            onClick={() => openSettleModal(inv)}
                            className="tap-chip min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
                          >
                            Collect {formatInr(inv.total)}
                          </button>
                        )}
                        {(v.status === 'billing_pending' || v.status === 'completed') && (
                          <button
                            type="button"
                            onClick={() => onOpenPrintRx(v)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                            Rx
                          </button>
                        )}
                        {receiptGenerationEnabled && onOpenPrintReceipt && inv && inv.status === 'paid' && (
                          <button
                            type="button"
                            onClick={() => onOpenPrintReceipt(v, inv)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                            Receipt
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'billing' && (
        <div className="stagger-children grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900">
                Pending Payment ({pendingInvoices.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {pendingInvoices.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">All invoices settled.</p>
              ) : (
                pendingInvoices.map((inv) => (
                  <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {inv.invoiceNumber}
                      </div>
                      <div className="text-sm font-bold text-slate-900">{inv.patient.fullName}</div>
                      <div className="text-xs text-slate-600">
                        {getDoctorShortName(inv.doctorCode)} · {inv.items.length} line items
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openSettleModal(inv)}
                      className="tap-chip min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      Collect {formatInr(inv.total)}
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900">
                Paid Receipts ({paidInvoices.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-100">
              {paidInvoices.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">No paid receipts yet.</p>
              ) : (
                paidInvoices.map((inv) => (
                  <div key={inv.id} className="p-4 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {inv.invoiceNumber} · {inv.paymentMode}
                      </div>
                      <div className="text-sm font-bold text-slate-900">{inv.patient.fullName}</div>
                      <div className="text-xs font-mono-tabular text-emerald-700 font-semibold">
                        Paid {formatInr(inv.paidAmount)}
                      </div>
                    </div>
                    {receiptGenerationEnabled && onOpenPrintReceipt && (
                      <button
                        type="button"
                        onClick={() => onOpenPrintReceipt({ ...inv.visit, patient: inv.patient }, inv)}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Print Receipt
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'appointments' && (
        <AppointmentsTab
          staffList={staffList}
          patients={patients}
          appointments={appointments}
          visits={visits}
          onBookAppointment={onBookAppointment}
          onCheckInAppointment={onCheckInAppointment}
          onCancelAppointment={onCancelAppointment}
        />
      )}

      {activeTab === 'patients' && (
        <PatientDirectoryTab
          patients={patients}
          visits={visits}
          appointments={appointments}
          receiptGenerationEnabled={receiptGenerationEnabled}
          departmentFees={departmentFees}
          onFetchPatientHistory={onFetchPatientHistory}
          onUpdatePatient={onUpdatePatient}
          onOpenPrintRx={onOpenPrintRx}
          onOpenPrintReceipt={receiptGenerationEnabled ? onOpenPrintReceipt : undefined}
        />
      )}

      {/* Mobile Sticky Bottom Navigation */}
      <nav
        aria-label="Reception mobile navigation"
        className="mobile-bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 pt-1.5 grid grid-cols-5 gap-1"
      >
        {(
          [
            { id: 'desk', label: 'Queue', icon: ClipboardList },
            { id: 'new_pt', label: 'Register', icon: UserPlus },
            { id: 'billing', label: 'Bills', icon: CreditCard },
            { id: 'appointments', label: 'Appts', icon: Calendar },
            { id: 'patients', label: 'Records', icon: Users },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'new_pt') {
                  setShowNewPatient(true);
                } else {
                  selectTab(item.id);
                }
              }}
              aria-current={active ? "page" : undefined}
              className={`tap-chip min-h-[48px] px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] leading-tight font-semibold cursor-pointer ${
                active ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Register New Patient Modal (Name, Age, Address, City, Mobile Number) */}
      {showNewPatient && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Register New Patient"
        >
          <form
            onSubmit={(e) => void handleCreatePatient(e)}
            className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 animate-sheet-up max-h-[90dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Register New Patient</h3>
              <button
                type="button"
                aria-label="Close register patient dialog"
                onClick={() => setShowNewPatient(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {patientError && (
              <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {patientError}
              </p>
            )}

            {duplicateMatches.phoneMatches.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
                <div className="font-bold text-amber-950">
                  {duplicateMatches.exactMatch
                    ? 'Patient already registered — use existing UHID (no need to re-register)'
                    : 'Existing patient(s) on this mobile number — select if returning for Skin / Dental'}
                </div>
                <div className="space-y-1.5">
                  {duplicateMatches.phoneMatches.map((match) => (
                    <div
                      key={match.id}
                      className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          {match.fullName} ({match.uhid})
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-tabular">
                          {match.age}y/{match.gender} · {match.phone} · {match.city}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => selectExistingFromModal(match)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                      >
                        Use Existing Profile
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label htmlFor="np-name" className="block font-medium text-slate-700 mb-1">
                  Patient Full Name *
                </label>
                <input
                  id="np-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(formatTitleCaseName(e.target.value))}
                  placeholder="e.g. Pranav Deshmukh"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="np-age" className="block font-medium text-slate-700 mb-1">
                  Age *
                </label>
                <input
                  id="np-age"
                  type="number"
                  min={0}
                  max={120}
                  required
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="np-gender" className="block font-medium text-slate-700 mb-1">
                  Gender
                </label>
                <select
                  id="np-gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'Female' | 'Male' | 'Other')}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl bg-white"
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label htmlFor="np-phone" className="block font-medium text-slate-700 mb-1">
                  Mobile Number *
                </label>
                <input
                  id="np-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="10-digit mobile (optional)"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="np-city" className="block font-medium text-slate-700 mb-1">
                  City / Town *
                </label>
                <input
                  id="np-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Khamgaon"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="np-address" className="block font-medium text-slate-700 mb-1">
                  Address / Area
                </label>
                <input
                  id="np-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Sutala Budruk / Janata Nagar"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="np-allergy" className="block font-medium text-slate-700 mb-1">
                  Known Allergies
                </label>
                <input
                  id="np-allergy"
                  type="text"
                  value={allergies}
                  onChange={(e) => setAllergies(e.target.value)}
                  placeholder="Penicillin, Sulfa, etc."
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="np-history" className="block font-medium text-slate-700 mb-1">
                  Medical History
                </label>
                <input
                  id="np-history"
                  type="text"
                  value={medicalHistory}
                  onChange={(e) => setMedicalHistory(e.target.value)}
                  placeholder="Diabetes, BP, Thyroid"
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPatient}
              className="tap-chip w-full min-h-[48px] py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              {savingPatient ? 'Saving Patient...' : 'Register Patient & Select'}
            </button>
          </form>
        </div>
      )}

      {/* Collect Payment Modal */}
      {activeInvoice && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Collect Clinic Payment"
        >
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-sheet-up">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Collect Payment</h3>
                <p className="text-xs text-slate-500">
                  {activeInvoice.patient.fullName} · {activeInvoice.invoiceNumber}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close collect payment modal"
                onClick={() => setActiveInvoice(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 text-xs">
              {activeInvoice.items.map((it, i) => (
                <div key={i} className="flex justify-between">
                  <span className="text-slate-700">{it.label}</span>
                  <span className="font-mono-tabular font-semibold">{formatInr(it.amount)}</span>
                </div>
              ))}
              <div className="pt-2 border-t border-slate-200 flex justify-between font-bold text-slate-900">
                <span>Subtotal</span>
                <span className="font-mono-tabular">{formatInr(activeInvoice.subtotal)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="inv-discount" className="block font-medium text-slate-700 mb-1">
                  Discount (INR)
                </label>
                <input
                  id="inv-discount"
                  type="number"
                  min={0}
                  max={activeInvoice.subtotal}
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                />
              </div>
              <div>
                <span className="block font-medium text-slate-700 mb-1">Payment Mode</span>
                <div className="grid grid-cols-3 gap-1">
                  {(['UPI', 'Cash', 'Card'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMode(m)}
                      className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                        paymentMode === m
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {paymentMode === 'UPI' &&
              Math.max(0, activeInvoice.subtotal - Math.max(0, Math.round(Number(discountInput) || 0))) > 0 && (
                <UpiQrCard
                  amount={Math.max(
                    0,
                    activeInvoice.subtotal - Math.max(0, Math.round(Number(discountInput) || 0)),
                  )}
                  doctorCode={activeInvoice.doctorCode}
                  note={activeInvoice.invoiceNumber}
                />
              )}

            <button
              type="button"
              disabled={settling}
              onClick={() => void handleSettle()}
              className="tap-chip w-full min-h-[48px] py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
            >
              {settling
                ? 'Settling...'
                : receiptGenerationEnabled
                  ? `Confirm ${formatInr(Math.max(0, activeInvoice.subtotal - (Number(discountInput) || 0)))} (${paymentMode}) & Print Receipt`
                  : `Confirm ${formatInr(Math.max(0, activeInvoice.subtotal - (Number(discountInput) || 0)))} (${paymentMode})`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
