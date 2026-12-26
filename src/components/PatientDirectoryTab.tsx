import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BookOpen,
  Building2,
  Calendar,
  Check,
  Copy,
  GitMerge,
  History,
  Lock,
  MapPin,
  Pencil,
  Phone,
  Printer,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicProfileRecord,
  InvoiceRecord,
  PatientRecord,
  VisitRecord,
} from '../types/clinic.ts';
import {
  filterRecordsByDepartment,
  formatInr,
  formatRxWhatsAppSummary,
  formatTitleCaseName,
  formatToken,
  getDoctorShortName,
  getStatusLabel,
  getTodayYmd,
} from '../utils/clinicLogic.ts';
import { DuplicateMergeModal } from './DuplicateMergeModal.tsx';
import { PastEntriesModal } from './PastEntriesModal.tsx';
const PatientAttachmentsPanel = lazy(() =>
  import('./PatientAttachmentsPanel.tsx').then((m) => ({
    default: m.PatientAttachmentsPanel,
  })),
);
const BeforeAfterPhotosPanel = lazy(() =>
  import('./BeforeAfterPhotosPanel.tsx').then((m) => ({
    default: m.BeforeAfterPhotosPanel,
  })),
);

function directoryStaffFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  try {
    const token =
      window.localStorage.getItem('clinic_staff_token') ??
      window.sessionStorage.getItem('clinic_staff_token') ??
      '';
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const profileId = window.localStorage.getItem('clinic_active_profile_id');
    if (profileId) headers.set('X-Clinic-Profile-Id', profileId);
  } catch {
    // Ignore storage access errors
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}

interface PatientFullRecord {
  visits: Omit<VisitRecord, 'patient'>[];
  invoices: InvoiceRecord[];
}

interface PatientDirectoryTabProps {
  patients: PatientRecord[];
  visits?: VisitRecord[];
  appointments?: AppointmentRecord[];
  lockedDepartment?: 'skin' | 'dental';
  receiptGenerationEnabled?: boolean;
  departmentFees?: { skin: number; dental: number };
  onFetchPatientHistory: (patientId: number) => Promise<PatientFullRecord>;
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
  onDeletePatient?: (id: number) => Promise<void>;
  onOpenPrintRx?: (visit: VisitRecord) => void;
  onOpenPrintReceipt?: (visit: VisitRecord, invoice: InvoiceRecord) => void;
  onEditVisitExamination?: (visit: VisitRecord) => void;
}

export function PatientDirectoryTab({
  patients,
  visits = [],
  appointments = [],
  lockedDepartment,
  receiptGenerationEnabled = false,
  departmentFees,
  onFetchPatientHistory,
  onUpdatePatient,
  onDeletePatient,
  onOpenPrintRx,
  onOpenPrintReceipt,
  onEditVisitExamination,
}: PatientDirectoryTabProps) {
  const [search, setSearch] = useState('');
  const todayYmd = useMemo(() => getTodayYmd(), []);
  const [visitDate, setVisitDate] = useState('');
  const [dateVisits, setDateVisits] = useState<VisitRecord[] | null>(null);
  const [loadingDateVisits, setLoadingDateVisits] = useState(false);
  const [dateError, setDateError] = useState('');
  const [deptFilter, setDeptFilter] = useState<'all' | 'skin' | 'dental'>(
    lockedDepartment ?? 'all',
  );
  const [selectedPatient, setSelectedPatient] = useState<PatientRecord | null>(null);
  const [recordTab, setRecordTab] = useState<'history' | 'receipts' | 'attachments'>('history');
  const [history, setHistory] = useState<Omit<VisitRecord, 'patient'>[]>([]);
  const [patientInvoices, setPatientInvoices] = useState<InvoiceRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [copiedVisitId, setCopiedVisitId] = useState<number | null>(null);

  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    age: '',
    gender: 'Female',
    phone: '',
    address: '',
    city: '',
    bloodGroup: '',
    allergies: '',
    medicalHistory: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PatientRecord | null>(null);
  const [deletingPatient, setDeletingPatient] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [pastModalOpen, setPastModalOpen] = useState(false);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [dateRefreshTick, setDateRefreshTick] = useState(0);

  // Multi-select & branch transfer state
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [branchProfiles, setBranchProfiles] = useState<ClinicProfileRecord[]>([]);
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [targetBranchId, setTargetBranchId] = useState<number | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [transferError, setTransferError] = useState('');
  const [transferBanner, setTransferBanner] = useState('');

  // Prune any selected IDs that are no longer in the current branch's patients list
  useEffect(() => {
    const validIds = new Set(patients.map((p) => p.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<number>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [patients]);

  const currentProfileId = (() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('clinic_active_profile_id') : null;
      const n = raw ? Number(raw) : NaN;
      return Number.isInteger(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  })();

  const toggleSelectPatient = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openTransferModal = async () => {
    if (selectedIds.size === 0) return;
    setTransferError('');
    setTransferModalOpen(true);
    setLoadingBranches(true);
    try {
      const res = await directoryStaffFetch('/api/clinic-profiles');
      const data = (await res.json()) as { profiles?: ClinicProfileRecord[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not load clinic branches');
      const all = (data.profiles ?? []).filter((p) => p.isActive);
      const effectiveCurrentId =
        currentProfileId ?? all.find((p) => p.isDefault)?.id ?? all[0]?.id ?? null;
      const others = all.filter((p) => p.id !== effectiveCurrentId);
      setBranchProfiles(others);
      setTargetBranchId(others[0]?.id ?? null);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Unable to load clinic branches.');
    } finally {
      setLoadingBranches(false);
    }
  };

  const handleConfirmTransfer = async () => {
    if (selectedIds.size === 0 || !targetBranchId || transferring) return;
    setTransferring(true);
    setTransferError('');
    try {
      const ids = Array.from(selectedIds);
      const res = await directoryStaffFetch('/api/patients/transfer-branch', {
        method: 'POST',
        body: JSON.stringify({ patientIds: ids, targetProfileId: targetBranchId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        movedCount?: number;
        targetProfile?: ClinicProfileRecord;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Transfer failed');
      window.dispatchEvent(
        new CustomEvent('clinic:patients-transferred', {
          detail: { patientIds: ids, targetProfileId: targetBranchId },
        }),
      );
      setSelectedIds(new Set());
      setTransferModalOpen(false);
      setTransferBanner(
        `Transferred ${data.movedCount ?? ids.length} patient(s) to ${data.targetProfile?.name ?? 'selected branch'} (${data.targetProfile?.city ?? ''}).`,
      );
      window.setTimeout(() => setTransferBanner(''), 6000);
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Failed to transfer patients.');
    } finally {
      setTransferring(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !onDeletePatient || deletingPatient) return;
    setDeletingPatient(true);
    setDeleteError('');
    try {
      await onDeletePatient(deleteTarget.id);
      if (selectedPatient?.id === deleteTarget.id) {
        setSelectedPatient(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete patient.');
    } finally {
      setDeletingPatient(false);
    }
  };

  const activeDepartment = lockedDepartment ?? deptFilter;

  useEffect(() => {
    if (!visitDate) {
      setDateVisits(null);
      setDateError('');
      setLoadingDateVisits(false);
      return;
    }
    let cancelled = false;
    setLoadingDateVisits(true);
    setDateError('');
    void directoryStaffFetch(`/api/visits?date=${encodeURIComponent(visitDate)}`)
      .then(async (res) => {
        const data = (await res.json()) as { visits?: VisitRecord[]; error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to load patient list for this date');
        if (!cancelled) setDateVisits(data.visits ?? []);
      })
      .catch((err) => {
        if (!cancelled) {
          setDateVisits([]);
          setDateError(err instanceof Error ? err.message : 'Unable to load patient list for this date');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingDateVisits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visitDate, dateRefreshTick]);

  const displayedVisits = useMemo(
    () => (visitDate ? dateVisits ?? [] : visits),
    [visitDate, dateVisits, visits],
  );

  const visitsByPatient = useMemo(() => {
    const map = new Map<number, VisitRecord[]>();
    for (const v of displayedVisits) {
      if (activeDepartment !== 'all' && v.department !== activeDepartment) continue;
      const list = map.get(v.patientId) ?? [];
      list.push(v);
      map.set(v.patientId, list);
    }
    return map;
  }, [displayedVisits, activeDepartment]);

  const patientDeptMap = useMemo(() => {
    const map = new Map<number, Set<'skin' | 'dental'>>();
    for (const v of visits) {
      if (v.department === 'skin' || v.department === 'dental') {
        const set = map.get(v.patientId) ?? new Set<'skin' | 'dental'>();
        set.add(v.department);
        map.set(v.patientId, set);
      }
    }
    for (const a of appointments) {
      if (a.department === 'skin' || a.department === 'dental') {
        const set = map.get(a.patientId) ?? new Set<'skin' | 'dental'>();
        set.add(a.department);
        map.set(a.patientId, set);
      }
    }
    return map;
  }, [visits, appointments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (visitDate) {
        const dayVisits = visitsByPatient.get(p.id) ?? [];
        if (dayVisits.length === 0) return false;
      } else if (activeDepartment !== 'all') {
        const depts = patientDeptMap.get(p.id);
        if (depts && !depts.has(activeDepartment)) {
          return false;
        }
        // When a doctor is viewing a locked department, ensure patients without a matching dept record
        // are hidden unless they were just loaded from the department-scoped server list.
        if (lockedDepartment && depts && depts.size > 0 && !depts.has(lockedDepartment)) {
          return false;
        }
      }
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.phone.toLowerCase().includes(q) ||
        p.uhid.toLowerCase().includes(q) ||
        (p.city || '').toLowerCase().includes(q) ||
        (p.address || '').toLowerCase().includes(q)
      );
    });
  }, [patients, search, activeDepartment, patientDeptMap, visitDate, visitsByPatient]);

  const scopedTimeline = useMemo(
    () =>
      filterRecordsByDepartment(
        history,
        patientInvoices,
        lockedDepartment ?? 'all',
      ),
    [history, patientInvoices, lockedDepartment],
  );

  const billingSummary = useMemo(() => {
    const scopedInvoices = scopedTimeline.invoices;
    const totalBilled = scopedInvoices.reduce((s, inv) => s + inv.total, 0);
    const totalPaid = scopedInvoices.reduce((s, inv) => s + inv.paidAmount, 0);
    return {
      totalBilled,
      totalPaid,
      balanceDue: Math.max(0, totalBilled - totalPaid),
    };
  }, [scopedTimeline.invoices]);

  const openTimeline = async (
    patient: PatientRecord,
    initialTab: 'history' | 'receipts' | 'attachments' = 'history',
  ) => {
    setSelectedPatient(patient);
    setRecordTab(initialTab);
    setHistory([]);
    setPatientInvoices([]);
    setLoadingHistory(true);
    try {
      const rec = await onFetchPatientHistory(patient.id);
      setHistory(rec.visits ?? []);
      setPatientInvoices(rec.invoices ?? []);
    } catch {
      setHistory([]);
      setPatientInvoices([]);
    } finally {
      setLoadingHistory(false);
    }
  };

  const openEdit = (patient: PatientRecord) => {
    setEditError('');
    setEditingPatient(patient);
    setEditForm({
      fullName: patient.fullName,
      age: String(patient.age ?? 0),
      gender: patient.gender || 'Female',
      phone: patient.phone,
      address: patient.address,
      city: patient.city || 'Khamgaon',
      bloodGroup: patient.bloodGroup || '',
      allergies: patient.allergies,
      medicalHistory: patient.medicalHistory,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPatient || savingEdit) return;
    const cleanName = formatTitleCaseName(editForm.fullName.trim());
    if (!cleanName) {
      setEditError('Patient name is required.');
      return;
    }
    setSavingEdit(true);
    setEditError('');
    try {
      const updated = await onUpdatePatient(editingPatient.id, {
        fullName: cleanName,
        age: Math.max(0, Math.min(120, Math.round(Number(editForm.age) || 0))),
        gender: editForm.gender || 'Female',
        phone: editForm.phone.trim(),
        city: editForm.city.trim() || 'Khamgaon',
        address: editForm.address.trim(),
        bloodGroup: editForm.bloodGroup.trim(),
        allergies: editForm.allergies.trim(),
        medicalHistory: editForm.medicalHistory.trim(),
      });
      if (selectedPatient?.id === updated.id) {
        setSelectedPatient(updated);
      }
      setEditingPatient(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save patient details.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCopyVisitRx = async (
    patient: PatientRecord,
    hv: Omit<VisitRecord, 'patient'>,
  ) => {
    const text = formatRxWhatsAppSummary({
      patientName: patient.fullName,
      doctorName: getDoctorShortName(hv.doctorCode),
      visitDate: hv.visitDate,
      diagnosis: hv.diagnosis,
      prescriptions: hv.prescriptions,
      advice: hv.advice,
      followUpDate: hv.followUpDate,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedVisitId(hv.id);
      setTimeout(() => setCopiedVisitId(null), 1600);
    } catch {
      // Ignore clipboard permissions
    }
  };

  return (
    <div className="space-y-4 animate-panel-enter">
      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              Patient Records, History & Receipts
            </h2>
            {lockedDepartment && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 capitalize">
                <Lock className="w-3 h-3" aria-hidden="true" />
                {lockedDepartment} Desk Only
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Instant access to past visits, odontogram charts, Rx copies & fee receipts ({filtered.length} patients)
            {visitDate ? ` · Visits on ${visitDate}` : ''}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full md:w-auto">
          {!lockedDepartment && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'skin', label: 'Skin' },
                  { id: 'dental', label: 'Dental' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDeptFilter(tab.id)}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    deptFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setVisitDate(todayYmd)}
              className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                visitDate === todayYmd
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              Today
            </button>
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              aria-label="Filter patients by visit date"
              className="min-h-[38px] px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl font-mono-tabular"
            />
            {visitDate && (
              <button
                type="button"
                onClick={() => setVisitDate('')}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                All Dates
              </button>
            )}
            <button
              type="button"
              onClick={() => setPastModalOpen(true)}
              className="min-h-[38px] px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
              Add Past Entry
            </button>
            <button
              type="button"
              onClick={() => setMergeModalOpen(true)}
              className="min-h-[38px] px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              title="Find and merge duplicate patient records"
            >
              <GitMerge className="w-3.5 h-3.5" aria-hidden="true" />
              Merge Duplicates
            </button>
            <button
              type="button"
              disabled={selectedIds.size === 0}
              onClick={() => void openTransferModal()}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                selectedIds.size > 0
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer'
                  : 'border border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
              }`}
              title={
                selectedIds.size > 0
                  ? `Transfer ${selectedIds.size} ticked patient(s) to another branch`
                  : 'Tick patients below to transfer to another branch'
              }
            >
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Transfer Branch{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, UHID, mobile, city..."
              aria-label="Search patient records"
              className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>
        </div>
      </div>

      {transferBanner && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-900 flex items-center justify-between gap-2">
          <span>{transferBanner}</span>
          <button
            type="button"
            onClick={() => setTransferBanner('')}
            className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
            aria-label="Dismiss transfer notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {selectedIds.size > 0 && (
        <div className="px-4 py-2.5 bg-indigo-50 border border-indigo-200 rounded-xl text-xs font-semibold text-indigo-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            {selectedIds.size} patient{selectedIds.size === 1 ? '' : 's'} ticked for branch transfer
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-100/60 text-indigo-800 cursor-pointer"
            >
              Clear Selection
            </button>
            <button
              type="button"
              onClick={() => void openTransferModal()}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Transfer to Branch
            </button>
          </div>
        </div>
      )}

      {dateError && (
        <div className="px-4 py-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
          {dateError}
        </div>
      )}
      {visitDate && (
        <div className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-xl text-xs font-medium text-teal-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            Day-wise patient list for <strong className="font-mono-tabular">{visitDate}</strong>
          </span>
          <span>{loadingDateVisits ? 'Loading visits...' : `${filtered.length} patients`}</span>
        </div>
      )}

      {/* Patient Cards on Mobile / Table on Desktop */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Mobile card list */}
        <div className="md:hidden divide-y divide-slate-100">
          {filtered.length > 0 && (
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id))}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedIds(new Set(filtered.map((p) => p.id)));
                    } else {
                      setSelectedIds(new Set());
                    }
                  }}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Select all ({filtered.length})
              </label>
              {selectedIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => void openTransferModal()}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowRightLeft className="w-3 h-3" aria-hidden="true" />
                  Transfer ({selectedIds.size})
                </button>
              )}
            </div>
          )}
          {filtered.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500">
              No matching patient records found.
            </p>
          ) : (
            filtered.map((p) => (
              <div
                key={p.id}
                className={`p-4 space-y-2.5 ${selectedIds.has(p.id) ? 'bg-indigo-50/40' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(p.id)}
                      onChange={() => toggleSelectPatient(p.id)}
                      aria-label={`Select ${p.fullName} for transfer`}
                      className="mt-1 w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-mono-tabular text-slate-500">
                        {p.uhid} · {p.age}y / {p.gender}
                      </div>
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {p.fullName}
                      </div>
                    </div>
                  </div>
                  {p.allergies && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-0.5 shrink-0">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                      Allergy
                    </span>
                  )}
                </div>

                <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1 font-mono-tabular">
                    <Phone className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    {p.phone || <span className="text-slate-400">No phone</span>}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-slate-400" aria-hidden="true" />
                    {[p.address, p.city].filter(Boolean).join(', ') || 'Khamgaon'}
                  </span>
                </div>

                {(visitsByPatient.get(p.id) ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {(visitsByPatient.get(p.id) ?? []).map((v) => (
                      <span
                        key={v.id}
                        className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700"
                      >
                        {v.visitDate} · {formatToken(v.department, v.tokenNumber)} ·{' '}
                        {getStatusLabel(v.status)}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void openTimeline(p, 'history')}
                    className="tap-chip flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" aria-hidden="true" />
                    History
                  </button>
                  <button
                    type="button"
                    onClick={() => void openTimeline(p, 'receipts')}
                    className="tap-chip flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                    Receipts
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(p)}
                    aria-label={`Edit ${p.fullName}`}
                    className="tap-chip min-h-[42px] min-w-[42px] px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  {onDeletePatient && (
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteError('');
                        setDeleteTarget(p);
                      }}
                      aria-label={`Delete ${p.fullName}`}
                      className="tap-chip min-h-[42px] min-w-[42px] px-2.5 py-2 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    aria-label="Select all visible patients for branch transfer"
                    checked={filtered.length > 0 && filtered.every((p) => selectedIds.has(p.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(new Set(filtered.map((p) => p.id)));
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                </th>
                <th className="py-3 px-4">UHID</th>
                <th className="py-3 px-4">Patient Name</th>
                <th className="py-3 px-4">Visit Date / Token</th>
                <th className="py-3 px-4">Age / Sex</th>
                <th className="py-3 px-4">Mobile Number</th>
                <th className="py-3 px-4">Address & City</th>
                <th className="py-3 px-4">Medical Alerts</th>
                <th className="py-3 px-4 text-right">Records & Receipts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No matching patient records found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr
                    key={p.id}
                    className={`hover:bg-slate-50/70 ${selectedIds.has(p.id) ? 'bg-indigo-50/45' : ''}`}
                  >
                    <td className="py-3 pl-4 pr-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p.id)}
                        onChange={() => toggleSelectPatient(p.id)}
                        aria-label={`Select ${p.fullName} for transfer`}
                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-600">{p.uhid}</td>
                    <td className="py-3 px-4 font-bold text-slate-900">{p.fullName}</td>
                    <td className="py-3 px-4">
                      {(visitsByPatient.get(p.id) ?? []).length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="flex flex-col gap-1 font-mono-tabular text-slate-700">
                          {(visitsByPatient.get(p.id) ?? []).map((v) => (
                            <span key={v.id} className="whitespace-nowrap">
                              {v.visitDate} · {formatToken(v.department, v.tokenNumber)} ·{' '}
                              {getStatusLabel(v.status)}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-700">
                      {p.age}y / {p.gender}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-slate-700">
                      {p.phone || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {[p.address, p.city].filter(Boolean).join(', ') || 'Khamgaon'}
                    </td>
                    <td className="py-3 px-4">
                      {p.allergies ? (
                        <span className="inline-flex items-center gap-1 text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5 font-medium">
                          <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                          {p.allergies}
                        </span>
                      ) : (
                        <span className="text-slate-400">None noted</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openTimeline(p, 'history')}
                          className="tap-chip px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" aria-hidden="true" />
                          History
                        </button>
                        <button
                          type="button"
                          onClick={() => void openTimeline(p, 'receipts')}
                          className="tap-chip px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                          Receipts
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          aria-label={`Edit ${p.fullName}`}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {onDeletePatient && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError('');
                              setDeleteTarget(p);
                            }}
                            aria-label={`Delete ${p.fullName}`}
                            title="Delete patient (Super Admin)"
                            className="p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unified Patient History + Fee Receipts Modal */}
      {selectedPatient && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Patient Clinical History and Receipts"
        >
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-3xl w-full max-h-[88dvh] flex flex-col overflow-hidden animate-sheet-up">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />

            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {selectedPatient.fullName} · {selectedPatient.uhid}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {selectedPatient.age}y / {selectedPatient.gender} · {selectedPatient.phone} ·{' '}
                  {[selectedPatient.address, selectedPatient.city].filter(Boolean).join(', ')}
                </p>
                {selectedPatient.medicalHistory && (
                  <p className="text-xs text-amber-800 mt-1">
                    <strong>Medical Hx:</strong> {selectedPatient.medicalHistory}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {onDeletePatient && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteTarget(selectedPatient);
                    }}
                    className="min-h-[38px] px-3 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Delete
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close patient record"
                  onClick={() => setSelectedPatient(null)}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Summary KPIs + Tab Toggle */}
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
                <button
                  type="button"
                  onClick={() => setRecordTab('history')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    recordTab === 'history'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Clinical History ({scopedTimeline.visits.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordTab('receipts')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    recordTab === 'receipts'
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bills & Receipts ({scopedTimeline.invoices.length})
                </button>
                <button
                  type="button"
                  onClick={() => setRecordTab('attachments')}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    recordTab === 'attachments'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Photos, Before/After &amp; Files
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs font-mono-tabular">
                <span className="text-slate-600">
                  Billed: <strong className="text-slate-900">{formatInr(billingSummary.totalBilled)}</strong>
                </span>
                <span className="text-emerald-700">
                  Paid: <strong>{formatInr(billingSummary.totalPaid)}</strong>
                </span>
                {billingSummary.balanceDue > 0 && (
                  <span className="text-amber-700">
                    Due: <strong>{formatInr(billingSummary.balanceDue)}</strong>
                  </span>
                )}
              </div>
            </div>

            {/* Timeline Body */}
            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              {loadingHistory ? (
                <p className="text-slate-500 py-8 text-center">Loading patient records...</p>
              ) : recordTab === 'attachments' ? (
                <Suspense
                  fallback={
                    <p className="text-slate-500 py-6 text-center">Loading clinical photos &amp; attachments...</p>
                  }
                >
                  <div className="space-y-5">
                    <div className="rounded-xl border border-[#e2e6ec] bg-slate-50/70 p-4">
                      <BeforeAfterPhotosPanel
                        patientId={selectedPatient.id}
                        department={
                          lockedDepartment ??
                          (scopedTimeline.visits[0]?.department === 'dental' ? 'dental' : 'skin')
                        }
                        staffFetch={directoryStaffFetch}
                      />
                    </div>
                    <PatientAttachmentsPanel patientId={selectedPatient.id} />
                  </div>
                </Suspense>
              ) : recordTab === 'history' ? (
                scopedTimeline.visits.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">
                    No prior OPD visits recorded for this department.
                  </p>
                ) : (
                  scopedTimeline.visits.map((hv) => {
                    const matchedInv = scopedTimeline.invoices.find((i) => i.visitId === hv.id);
                    const fullVisit: VisitRecord = { ...hv, patient: selectedPatient };
                    return (
                      <div
                        key={hv.id}
                        className="border border-slate-200 rounded-2xl p-4 space-y-2 bg-white"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-mono-tabular font-bold text-slate-900">
                              {hv.visitDate} · {formatToken(hv.department, hv.tokenNumber)} ·{' '}
                              {getDoctorShortName(hv.doctorCode)}
                            </div>
                            <div className="text-[11px] text-slate-500 capitalize">
                              {hv.department} Department · {hv.visitType}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyVisitRx(selectedPatient, hv)}
                              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedVisitId === hv.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              {copiedVisitId === hv.id ? 'Copied' : 'WhatsApp Rx'}
                            </button>
                            {onOpenPrintRx && (
                              <button
                                type="button"
                                onClick={() => onOpenPrintRx(fullVisit)}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                                Print Rx
                              </button>
                            )}
                            {onEditVisitExamination && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPatient(null);
                                  onEditVisitExamination(fullVisit);
                                }}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                Edit Exam
                              </button>
                            )}
                            {onOpenPrintReceipt && matchedInv && (
                              <button
                                type="button"
                                onClick={() => onOpenPrintReceipt(fullVisit, matchedInv)}
                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                                Receipt
                              </button>
                            )}
                          </div>
                        </div>

                        {hv.chiefComplaints.length > 0 && (
                          <div className="text-slate-700">
                            <strong>Complaints:</strong> {hv.chiefComplaints.join(', ')}
                          </div>
                        )}

                        {hv.diagnosis.length > 0 && (
                          <div className="text-slate-900">
                            <strong>Diagnosis:</strong> {hv.diagnosis.join(', ')}
                          </div>
                        )}

                        {(hv.clinicalFindings?.odontogramSummary?.length ?? 0) > 0 && (
                          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-2.5 space-y-1">
                            <div className="font-semibold text-indigo-900">Odontogram Chart Findings:</div>
                            {hv.clinicalFindings.odontogramSummary?.map((line, i) => (
                              <div key={i} className="text-indigo-950">
                                {line}
                              </div>
                            ))}
                          </div>
                        )}

                        {hv.clinicalFindings?.xrayReferenceNote && (
                          <div className="text-slate-700">
                            <strong>RVG / X-Ray PC Ref:</strong> {hv.clinicalFindings.xrayReferenceNote}
                          </div>
                        )}

                        {hv.procedures.length > 0 && (
                          <div className="text-slate-700">
                            <strong>Procedures:</strong>{' '}
                            {hv.procedures
                              .map((pr) => `${pr.name}${pr.tooth ? ` (#${pr.tooth})` : ''} ${formatInr(pr.fee)}`)
                              .join(', ')}
                          </div>
                        )}

                        {hv.prescriptions.length > 0 && (
                          <div className="text-slate-700">
                            <strong>Rx:</strong>{' '}
                            {hv.prescriptions
                              .map((rx) => `${rx.medicine} (${rx.frequency} × ${rx.duration})`)
                              .join(' · ')}
                          </div>
                        )}

                        {hv.followUpDate && (
                          <div className="text-teal-800 font-medium">
                            Follow-Up Scheduled: {hv.followUpDate}
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : scopedTimeline.invoices.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">
                  No fee receipts generated yet for this department.
                </p>
              ) : (
                scopedTimeline.invoices.map((inv) => {
                  const matchedVisit =
                    scopedTimeline.visits.find((v) => v.id === inv.visitId) ?? inv.visit;
                  const visitForReceipt: VisitRecord = matchedVisit
                    ? { ...matchedVisit, patient: selectedPatient }
                    : {
                        id: inv.visitId,
                        patientId: selectedPatient.id,
                        patient: selectedPatient,
                        department: inv.department,
                        doctorCode: inv.doctorCode,
                        tokenNumber: 1,
                        visitDate: inv.createdAt.slice(0, 10),
                        visitType: 'Follow-Up',
                        status: 'completed',
                        chiefComplaints: [],
                        clinicalFindings: {},
                        diagnosis: [],
                        procedures: [],
                        prescriptions: [],
                        advice: '',
                        followUpDays: null,
                        followUpDate: '',
                        consultationFee: 0,
                        notes: '',
                        checkedInAt: inv.createdAt,
                        completedAt: inv.paidAt,
                      };

                  return (
                    <div
                      key={inv.id}
                      className="border border-slate-200 rounded-2xl p-4 space-y-2.5 bg-white"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-mono-tabular font-bold text-slate-900">
                            {inv.invoiceNumber} · {getDoctorShortName(inv.doctorCode)}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono-tabular">
                            {inv.createdAt.slice(0, 10)} · {inv.paymentMode} ·{' '}
                            <span
                              className={
                                inv.status === 'paid'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-amber-700 font-semibold'
                              }
                            >
                              {inv.status === 'paid' ? 'PAID' : 'PAYMENT PENDING'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold font-mono-tabular text-slate-900">
                            {formatInr(inv.total)}
                          </span>
                          {onOpenPrintReceipt && (
                            <button
                              type="button"
                              onClick={() => onOpenPrintReceipt(visitForReceipt, inv)}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                              Print Receipt
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                        {inv.items.map((item, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between text-slate-700"
                          >
                            <span>{item.label}</span>
                            <span className="font-mono-tabular">{formatInr(item.amount)}</span>
                          </div>
                        ))}
                        {inv.discount > 0 && (
                          <div className="flex items-center justify-between text-emerald-700">
                            <span>Discount</span>
                            <span className="font-mono-tabular">-{formatInr(inv.discount)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Patient Demographics Modal */}
      {editingPatient && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Patient Details"
        >
          <form
            onSubmit={(e) => void handleSaveEdit(e)}
            className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 space-y-4 animate-sheet-up max-h-[90dvh] overflow-y-auto"
          >
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Edit · {editingPatient.fullName}
              </h3>
              <button
                type="button"
                aria-label="Close edit patient dialog"
                onClick={() => setEditingPatient(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="ed-fullname" className="block font-medium text-slate-700 mb-1">
                  Patient Full Name
                </label>
                <input
                  id="ed-fullname"
                  type="text"
                  required
                  value={editForm.fullName}
                  onChange={(e) =>
                    setEditForm((f) => ({
                      ...f,
                      fullName: formatTitleCaseName(e.target.value),
                    }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-semibold"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label htmlFor="ed-age" className="block font-medium text-slate-700 mb-1">
                    Age
                  </label>
                  <input
                    id="ed-age"
                    type="number"
                    min={0}
                    max={120}
                    value={editForm.age}
                    onChange={(e) => setEditForm((f) => ({ ...f, age: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                  />
                </div>
                <div>
                  <label htmlFor="ed-gender" className="block font-medium text-slate-700 mb-1">
                    Gender
                  </label>
                  <select
                    id="ed-gender"
                    value={editForm.gender}
                    onChange={(e) => setEditForm((f) => ({ ...f, gender: e.target.value }))}
                    className="w-full min-h-[44px] px-2.5 py-2 border border-slate-200 rounded-xl bg-white"
                  >
                    <option value="Female">Female</option>
                    <option value="Male">Male</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="ed-blood" className="block font-medium text-slate-700 mb-1">
                    Blood Group
                  </label>
                  <input
                    id="ed-blood"
                    type="text"
                    placeholder="e.g. O+"
                    value={editForm.bloodGroup}
                    onChange={(e) => setEditForm((f) => ({ ...f, bloodGroup: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ed-phone" className="block font-medium text-slate-700 mb-1">
                  Mobile Number
                </label>
                <input
                  id="ed-phone"
                  type="tel"
                  placeholder="Optional for past entries"
                  value={editForm.phone}
                  onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                />
              </div>

              <div>
                <label htmlFor="ed-city" className="block font-medium text-slate-700 mb-1">
                  City / Town
                </label>
                <input
                  id="ed-city"
                  type="text"
                  required
                  value={editForm.city}
                  onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="ed-address" className="block font-medium text-slate-700 mb-1">
                  Address / Area
                </label>
                <input
                  id="ed-address"
                  type="text"
                  value={editForm.address}
                  onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="ed-allergy" className="block font-medium text-slate-700 mb-1">
                  Known Allergies
                </label>
                <input
                  id="ed-allergy"
                  type="text"
                  value={editForm.allergies}
                  onChange={(e) => setEditForm((f) => ({ ...f, allergies: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>

              <div>
                <label htmlFor="ed-history" className="block font-medium text-slate-700 mb-1">
                  Medical History
                </label>
                <input
                  id="ed-history"
                  type="text"
                  value={editForm.medicalHistory}
                  onChange={(e) => setEditForm((f) => ({ ...f, medicalHistory: e.target.value }))}
                  className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                />
              </div>
            </div>

            {editError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {editError}
              </div>
            )}

            <button
              type="submit"
              disabled={savingEdit}
              className="tap-chip w-full min-h-[46px] py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
            >
              {savingEdit ? 'Saving Changes...' : 'Save Patient Details'}
            </button>
          </form>
        </div>
      )}

      {/* Super Admin Delete Patient Confirmation Modal */}
      {deleteTarget && onDeletePatient && (
        <div
          className="animate-backdrop-in fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete patient"
        >
          <div className="bg-white border border-red-200 rounded-2xl max-w-md w-full p-5 space-y-4 animate-modal-pop text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900">Delete Patient?</h3>
              </div>
              <button
                type="button"
                aria-label="Cancel delete"
                onClick={() => {
                  if (!deletingPatient) setDeleteTarget(null);
                }}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-slate-700 leading-relaxed">
              This will permanently delete <strong>{deleteTarget.fullName}</strong> ({deleteTarget.uhid}) along with all of their visits, prescriptions, bills, appointments, and attachments. This cannot be undone.
            </p>
            {deleteError && (
              <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-red-700 font-semibold">
                {deleteError}
              </div>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deletingPatient}
                onClick={() => setDeleteTarget(null)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingPatient}
                onClick={() => void handleConfirmDelete()}
                className="flex-1 min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                {deletingPatient ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PastEntriesModal
        open={pastModalOpen}
        onClose={() => setPastModalOpen(false)}
        patients={patients}
        lockedDepartment={lockedDepartment}
        receiptGenerationEnabled={receiptGenerationEnabled}
        departmentFees={departmentFees}
        staffFetch={directoryStaffFetch}
        onEntrySaved={(savedDate) => {
          if (visitDate === savedDate) {
            setDateRefreshTick((t) => t + 1);
          }
        }}
      />
      <DuplicateMergeModal
        open={mergeModalOpen}
        onClose={() => setMergeModalOpen(false)}
        patients={patients}
        staffFetch={directoryStaffFetch}
      />

      {transferModalOpen && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Transfer patients to another branch"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl animate-modal-pop">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700 shrink-0">
                  <ArrowRightLeft className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Transfer {selectedIds.size} Patient{selectedIds.size === 1 ? '' : 's'} to Branch
                  </h3>
                  <p className="text-xs text-slate-500">
                    Moves patient records, visits, bills & appointments out of this branch
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close transfer dialog"
                onClick={() => setTransferModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {transferError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700">
                {transferError}
              </div>
            )}

            {loadingBranches ? (
              <p className="text-xs text-slate-500 py-4 text-center">Loading clinic branches...</p>
            ) : branchProfiles.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                No other active clinic branches found. Create a visiting/branch profile first from
                the Clinic Profiles menu.
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Select Target Clinic Branch
                </label>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {branchProfiles.map((bp) => {
                    const selected = targetBranchId === bp.id;
                    return (
                      <button
                        key={bp.id}
                        type="button"
                        onClick={() => setTargetBranchId(bp.id)}
                        className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-2 cursor-pointer ${
                          selected
                            ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600/30'
                            : 'border-slate-200 hover:border-slate-300 bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                            <span className="truncate">{bp.name}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {bp.city}{bp.address ? ` · ${bp.address}` : ''}
                          </div>
                        </div>
                        {selected && <Check className="w-4 h-4 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={transferring}
                onClick={() => setTransferModalOpen(false)}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={transferring || loadingBranches || !targetBranchId}
                onClick={() => void handleConfirmTransfer()}
                className="flex-1 min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-bold cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                {transferring ? 'Transferring...' : 'Submit Transfer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
