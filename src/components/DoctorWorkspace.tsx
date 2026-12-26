import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  History,
  IndianRupee,
  Printer,
  QrCode,
  Receipt,
  Sparkles,
  Star,
  Stethoscope,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import type {
  ClinicalFindingsPayload,
  PrescriptionItem,
  ProcedureItem,
} from '../db/schema.ts';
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
  SKIN_BODY_REGIONS,
  SKIN_MORPHOLOGIES,
  applyRxBundle,
  calculateInvoiceTotals,
  computeFollowUpDate,
  evaluateFollowUpEligibility,
  filterPatientsForDepartment,
  filterRecordsByDepartment,
  formatInr,
  formatRxWhatsAppSummary,
  formatToken,
  getDoctorShortName,
  getStatusLabel,
  toggleStringItem,
} from '../utils/clinicLogic.ts';
import type { DoctorPage } from '../utils/clinicRoutes.ts';
import { AppointmentsTab } from './AppointmentsTab.tsx';
const DentalOdontogramPanel = lazy(() =>
  import('./DentalOdontogramPanel.tsx').then((m) => ({ default: m.DentalOdontogramPanel })),
);
import { CustomTemplateModal } from './CustomTemplateModal.tsx';
import { PatientDirectoryTab } from './PatientDirectoryTab.tsx';
import { PrescriptionUploadsBox } from './PrescriptionUploadsBox.tsx';
import { EmrExtrasPanel } from './EmrExtrasPanel.tsx';
import { UpiQrCard } from './UpiQrCard.tsx';
import type { ClinicProfileRecord } from '../types/clinic.ts';

interface DoctorWorkspaceProps {
  staff: StaffProfile;
  staffList: StaffProfile[];
  visits: VisitRecord[];
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  templates: ClinicalTemplate[];
  activePage?: DoctorPage;
  activeProfile?: ClinicProfileRecord | null;
  staffFetch?: (input: string, init?: RequestInit) => Promise<Response>;
  onNavigatePage?: (page: DoctorPage) => void;
  onSaveVisit: (
    visitId: number,
    payload: {
      status?: string;
      doctorCode?: string;
      chiefComplaints?: string[];
      clinicalFindings?: ClinicalFindingsPayload;
      diagnosis?: string[];
      procedures?: ProcedureItem[];
      prescriptions?: PrescriptionItem[];
      advice?: string;
      followUpDays?: number | null;
      consultationFee?: number;
      notes?: string;
      sendToBilling?: boolean;
    },
  ) => Promise<VisitRecord>;
  onCompleteAndCollectPayment?: (
    visitId: number,
    visitPayload: {
      doctorCode?: string;
      chiefComplaints?: string[];
      clinicalFindings?: ClinicalFindingsPayload;
      diagnosis?: string[];
      procedures?: ProcedureItem[];
      prescriptions?: PrescriptionItem[];
      advice?: string;
      followUpDays?: number | null;
      consultationFee?: number;
      notes?: string;
    },
    paymentPayload: {
      discount: number;
      paidAmount: number;
      paymentMode: string;
    },
  ) => Promise<{ visit: VisitRecord; invoice: InvoiceRecord }>;
  onFetchPatientHistory: (patientId: number) => Promise<{
    visits: Omit<VisitRecord, 'patient'>[];
    invoices: InvoiceRecord[];
  }>;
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
  onReferPatient: (
    visitId: number,
    payload: { targetDepartment: Department; targetDoctorCode: string; reason: string },
  ) => Promise<void>;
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
  onGenerateCareSheet: (payload: {
    patientName: string;
    department: Department;
    diagnosis: string[];
    procedures: string[];
    medicines: string[];
  }) => Promise<{
    ok: boolean;
    model?: string;
    careSheet?: string;
    creditsRequired?: boolean;
    recoveryUrl?: string;
    error?: string;
  }>;
  onOpenPrintRx: (visit: VisitRecord) => void;
  onOpenPrintReceipt?: (visit: VisitRecord, invoice: InvoiceRecord) => void;
  receiptGenerationEnabled?: boolean;
  departmentFees?: { skin: number; dental: number };
  externalEditVisit?: VisitRecord | null;
  onClearExternalEditVisit?: () => void;
  focusVisitId?: number | null;
  onFocusVisitHandled?: () => void;
}

export function DoctorWorkspace({
  staff,
  staffList,
  visits,
  patients,
  appointments,
  templates,
  activePage,
  activeProfile,
  staffFetch,
  onNavigatePage,
  onSaveVisit,
  onCompleteAndCollectPayment,
  onFetchPatientHistory,
  onUpdatePatient,
  onDeletePatient,
  onReferPatient,
  onBookAppointment,
  onCheckInAppointment,
  onCancelAppointment,
  onSendAlert,
  onGenerateCareSheet,
  onOpenPrintRx,
  onOpenPrintReceipt,
  receiptGenerationEnabled = false,
  departmentFees,
  externalEditVisit,
  onClearExternalEditVisit,
  focusVisitId,
  onFocusVisitHandled,
}: DoctorWorkspaceProps) {
  const dept: Department = staff.department === 'dental' ? 'dental' : 'skin';
  const isDental = dept === 'dental';

  const [mainTab, setMainTab] = useState<'opd' | 'patients' | 'schedule'>(() =>
    activePage === 'patients' ? 'patients' : activePage === 'schedule' ? 'schedule' : 'opd',
  );
  const [mobileOpdPane, setMobileOpdPane] = useState<'queue' | 'consult'>(() =>
    activePage === 'consult' ? 'consult' : 'queue',
  );

  useEffect(() => {
    if (!activePage) return;
    if (activePage === 'queue' || activePage === 'consult') {
      setMainTab('opd');
      setMobileOpdPane(activePage);
    } else if (activePage === 'patients') {
      setMainTab('patients');
    } else if (activePage === 'schedule') {
      setMainTab('schedule');
    }
  }, [activePage]);

  const goToPage = useCallback(
    (page: DoctorPage) => {
      if (page === 'queue' || page === 'consult') {
        setMainTab('opd');
        setMobileOpdPane(page);
      } else if (page === 'patients') {
        setMainTab('patients');
      } else if (page === 'schedule') {
        setMainTab('schedule');
      }
      onNavigatePage?.(page);
    },
    [onNavigatePage],
  );

  const [queueFilter, setQueueFilter] = useState<'mine' | 'all_dept'>('mine');
  const [selectedVisitId, setSelectedVisitId] = useState<number | null>(null);
  const [editingPastVisit, setEditingPastVisit] = useState<VisitRecord | null>(null);

  useEffect(() => {
    if (!externalEditVisit) return;
    setEditingPastVisit(externalEditVisit);
    setSelectedVisitId(externalEditVisit.id);
    setMainTab('opd');
    setMobileOpdPane('consult');
    onClearExternalEditVisit?.();
  }, [externalEditVisit, onClearExternalEditVisit]);

  useEffect(() => {
    if (!focusVisitId) return;
    setSelectedVisitId(focusVisitId);
    setMainTab('opd');
    setMobileOpdPane('consult');
    onFocusVisitHandled?.();
  }, [focusVisitId, onFocusVisitHandled]);

  // Consultation Draft
  const [complaints, setComplaints] = useState<string[]>([]);
  const [findings, setFindings] = useState<ClinicalFindingsPayload>({});
  const [diagnosis, setDiagnosis] = useState<string[]>([]);
  const [procedures, setProcedures] = useState<ProcedureItem[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([]);
  const [advice, setAdvice] = useState('');
  const [followUpDays, setFollowUpDays] = useState<number | null>(null);
  const [consultationFee, setConsultationFee] = useState<number>(staff.defaultFee || 300);
  const [notes, setNotes] = useState('');
  const [activeToothFromChart, setActiveToothFromChart] = useState<string | null>(null);

  // Custom inline builders
  const [customDiagnosis, setCustomDiagnosis] = useState('');
  const [customProcedureName, setCustomProcedureName] = useState('');
  const [customProcedureFee, setCustomProcedureFee] = useState('');
  const [newMed, setNewMed] = useState<PrescriptionItem>({
    medicine: '',
    dosage: '',
    frequency: '1-0-1',
    duration: '5 days',
    instructions: '',
  });
  const [followUpFeeAmount, setFollowUpFeeAmount] = useState<number>(() =>
    Math.round((staff.defaultFee || 300) / 2),
  );

  // Previous visit odontogram carry-forward state
  const [patientHistoryVisits, setPatientHistoryVisits] = useState<Omit<VisitRecord, 'patient'>[]>([]);
  const [patientHistoryInvoices, setPatientHistoryInvoices] = useState<InvoiceRecord[]>([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  // Cross-department referral modal
  const [showReferModal, setShowReferModal] = useState(false);
  const [referReason, setReferReason] = useState('');
  const [referTargetDoc, setReferTargetDoc] = useState('');
  const [referring, setReferring] = useState(false);

  // AI Care Sheet modal
  const [careSheetModal, setCareSheetModal] = useState<{
    open: boolean;
    loading: boolean;
    ok?: boolean;
    model?: string;
    careSheet?: string;
    creditsRequired?: boolean;
    recoveryUrl?: string;
    error?: string;
  }>({ open: false, loading: false });

  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');
  const [copiedRx, setCopiedRx] = useState(false);

  // Direct payment collection by doctor
  const [paymentMode, setPaymentMode] = useState<'UPI' | 'Cash' | 'Card'>('UPI');
  const [discountAmount, setDiscountAmount] = useState('');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [showPayOptions, setShowPayOptions] = useState(false);
  const [showUpiQr, setShowUpiQr] = useState(false);
  const [showRxSection, setShowRxSection] = useState(false);
  const [showCustomTemplateModal, setShowCustomTemplateModal] = useState(false);
  const [localTemplates, setLocalTemplates] = useState<ClinicalTemplate[]>(templates);

  useEffect(() => {
    setLocalTemplates(templates);
  }, [templates]);

  const [favouriteMeds, setFavouriteMeds] = useState<PrescriptionItem[]>([]);
  const resolvedStaffFetch = useMemo(
    () =>
      staffFetch ??
      ((input: string, init: RequestInit = {}) => {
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
          // Ignore storage errors
        }
        if (init.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        return fetch(input, { ...init, headers });
      }),
    [staffFetch],
  );

  useEffect(() => {
    let cancelled = false;
    void resolvedStaffFetch('/api/doctor/favourite-medicines')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: PrescriptionItem[] } | null) => {
        if (!cancelled && data?.items) {
          setFavouriteMeds(data.items);
        }
      })
      .catch(() => {
        // Ignore load error
      });
    return () => {
      cancelled = true;
    };
  }, [resolvedStaffFetch]);

  const toggleFavouriteMed = useCallback(
    async (med: PrescriptionItem) => {
      if (!med.medicine.trim()) return;
      const key = med.medicine.trim().toLowerCase();
      const exists = favouriteMeds.some((f) => f.medicine.trim().toLowerCase() === key);
      const next = exists
        ? favouriteMeds.filter((f) => f.medicine.trim().toLowerCase() !== key)
        : [med, ...favouriteMeds].slice(0, 40);
      setFavouriteMeds(next);
      try {
        await resolvedStaffFetch('/api/doctor/favourite-medicines', {
          method: 'PUT',
          body: JSON.stringify({ items: next }),
        });
      } catch {
        // Ignore save error
      }
    },
    [favouriteMeds, resolvedStaffFetch],
  );
  const [lastCollected, setLastCollected] = useState<{
    visit: VisitRecord;
    invoice: InvoiceRecord;
  } | null>(null);

  // Doctor examine and reject actions
  const [rejectTarget, setRejectTarget] = useState<VisitRecord | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);

  const deptPatients = useMemo(
    () => filterPatientsForDepartment(patients, visits, appointments, dept),
    [patients, visits, appointments, dept],
  );

  const visibleQueue = useMemo(() => {
    const filtered = visits.filter((v) => {
      if (v.department !== dept) return false;
      if (
        v.status === 'rejected' ||
        v.status === 'cancelled' ||
        v.status === 'billing_pending' ||
        v.status === 'completed'
      ) {
        return false;
      }
      if (isDental && queueFilter === 'all_dept') return true;
      return v.doctorCode === staff.code;
    });

    const priorityRank = (v: VisitRecord): number => {
      if (v.status === 'in_consultation') return 0;
      if (v.status === 'in_cabin') return 1;
      if (v.visitType === 'Scheduled') return 2;
      if (v.visitType === 'Referral') return 3;
      return 4; // Walk-in (New / Follow-up)
    };

    return [...filtered].sort((a, b) => {
      const rankDiff = priorityRank(a) - priorityRank(b);
      if (rankDiff !== 0) return rankDiff;
      return (a.tokenNumber || a.id) - (b.tokenNumber || b.id);
    });
  }, [visits, dept, isDental, queueFilter, staff.code]);

  const completedToday = useMemo(() => {
    return visits.filter((v) => {
      if (v.department !== dept) return false;
      if (v.status !== 'completed' && v.status !== 'billing_pending') return false;
      if (isDental && queueFilter === 'all_dept') return true;
      return v.doctorCode === staff.code;
    });
  }, [visits, dept, isDental, queueFilter, staff.code]);

  const selectedVisit = useMemo(() => {
    if (editingPastVisit && (!selectedVisitId || editingPastVisit.id === selectedVisitId)) {
      return visits.find((v) => v.id === editingPastVisit.id) ?? editingPastVisit;
    }
    if (selectedVisitId) {
      const found =
        visibleQueue.find((v) => v.id === selectedVisitId) ??
        visits.find((v) => v.id === selectedVisitId);
      if (found) return found;
    }
    return (
      visibleQueue.find(
        (v) =>
          v.status === 'in_consultation' || v.status === 'in_cabin' || v.status === 'waiting',
      ) ??
      visibleQueue[0] ??
      null
    );
  }, [visibleQueue, visits, selectedVisitId, editingPastVisit]);

  useEffect(() => {
    if (!selectedVisit) return;
    setComplaints(selectedVisit.chiefComplaints ?? []);
    setFindings(selectedVisit.clinicalFindings ?? {});
    setDiagnosis(selectedVisit.diagnosis ?? []);
    setProcedures(selectedVisit.procedures ?? []);
    setPrescriptions(selectedVisit.prescriptions ?? []);
    setAdvice(selectedVisit.advice ?? '');
    setFollowUpDays(selectedVisit.followUpDays ?? null);
    setConsultationFee(selectedVisit.consultationFee ?? staff.defaultFee);
    setNotes(selectedVisit.notes ?? '');
    setActiveToothFromChart(null);
    setDiscountAmount('');
    setPaidAmountInput('');
    setShowPayOptions(false);
    setShowUpiQr(false);
    setShowRxSection((selectedVisit.prescriptions?.length ?? 0) > 0);

    let cancelled = false;
    void onFetchPatientHistory(selectedVisit.patientId).then((rec) => {
      if (cancelled) return;
      const scoped = filterRecordsByDepartment(rec.visits ?? [], rec.invoices ?? [], dept);
      setPatientHistoryVisits(scoped.visits);
      setPatientHistoryInvoices(scoped.invoices);
      if (selectedVisit.status !== 'completed') {
        const elig = evaluateFollowUpEligibility(
          selectedVisit.id,
          selectedVisit.visitDate,
          scoped.visits,
        );
        if (elig.status === 'on_time') {
          setConsultationFee(followUpFeeAmount);
        } else if (elig.status === 'late') {
          setConsultationFee(staff.defaultFee || 300);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedVisit?.id, dept]);

  const previousDentalVisit = useMemo(() => {
    if (!selectedVisit || !isDental) return null;
    return (
      patientHistoryVisits.find(
        (hv) =>
          hv.id !== selectedVisit.id &&
          hv.department === 'dental' &&
          hv.clinicalFindings?.odontogramPayload &&
          Object.keys(hv.clinicalFindings.odontogramPayload).length > 0,
      ) ?? null
    );
  }, [patientHistoryVisits, selectedVisit, isDental]);

  const followUpEligibility = useMemo(() => {
    if (!selectedVisit) {
      return { status: 'none' as const, previousVisitDate: null, dueDate: null, daysLate: 0 };
    }
    return evaluateFollowUpEligibility(
      selectedVisit.id,
      selectedVisit.visitDate,
      patientHistoryVisits,
    );
  }, [selectedVisit, patientHistoryVisits]);

  // Most recent past visit that has a saved prescription (for one-click reuse).
  const lastPrescriptionVisit = useMemo(() => {
    if (!selectedVisit) return null;
    return (
      patientHistoryVisits.find(
        (hv) => hv.id !== selectedVisit.id && (hv.prescriptions?.length ?? 0) > 0,
      ) ?? null
    );
  }, [patientHistoryVisits, selectedVisit]);

  const applyPastPrescription = (
    visit: Omit<VisitRecord, 'patient'> | VisitRecord,
    closeHistory = false,
  ) => {
    const items = visit.prescriptions ?? [];
    if (items.length === 0) return;
    setPrescriptions((prev) => applyRxBundle(prev, items));
    if (closeHistory) setShowHistoryModal(false);
    setToast(
      `Copied ${items.length} medicine${items.length === 1 ? '' : 's'} from the ${visit.visitDate} prescription.`,
    );
  };

  const deptTemplates = useMemo(
    () => localTemplates.filter((t) => t.department === dept),
    [localTemplates, dept],
  );
  const complaintChips = deptTemplates.filter((t) => t.category === 'complaint');
  const diagnosisChips = deptTemplates.filter((t) => t.category === 'diagnosis');
  const procedureChips = deptTemplates.filter((t) => t.category === 'procedure');

  const otherDeptDoctors = useMemo(() => {
    const targetDept: Department = dept === 'skin' ? 'dental' : 'skin';
    return staffList.filter((s) => s.role === 'doctor' && s.isActive && s.department === targetDept);
  }, [staffList, dept]);

  useEffect(() => {
    if (otherDeptDoctors[0] && !referTargetDoc) {
      setReferTargetDoc(otherDeptDoctors[0].code);
    }
  }, [otherDeptDoctors, referTargetDoc]);

  const handleChartSync = useCallback(
    (data: {
      odontogramPayload: Record<string, unknown>;
      odontogramSummary: string[];
      selectedTooth: string | null;
    }) => {
      setActiveToothFromChart(data.selectedTooth);
      setFindings((prev) => ({
        ...prev,
        odontogramPayload: data.odontogramPayload,
        odontogramSummary: data.odontogramSummary,
      }));
    },
    [],
  );

  const handleToggleDiagnosisChip = (chip: ClinicalTemplate) => {
    const alreadyPicked = diagnosis.includes(chip.title);
    setDiagnosis((prev) => toggleStringItem(prev, chip.title));
    if (alreadyPicked) return;

    const presetMeds = chip.payload?.items ?? [];
    if (presetMeds.length > 0) {
      setPrescriptions((prev) => applyRxBundle(prev, presetMeds));
      setShowRxSection(true);
    }

    const presetProcs = chip.payload?.procedures ?? [];
    if (presetProcs.length > 0) {
      setProcedures((prev) => {
        const next = [...prev];
        for (const proc of presetProcs) {
          if (!next.some((existing) => existing.name === proc.name)) {
            next.push({ ...proc });
          }
        }
        return next;
      });
    }

    if (chip.payload?.advice && !advice.trim()) {
      setAdvice(chip.payload.advice);
    }
  };

  const toggleProcedure = (chip: ClinicalTemplate) => {
    const toothLabel = isDental && activeToothFromChart ? activeToothFromChart : undefined;
    const exists = procedures.some(
      (p) => p.name === chip.title && (p.tooth ?? undefined) === toothLabel,
    );
    if (exists) {
      setProcedures((prev) =>
        prev.filter((p) => !(p.name === chip.title && (p.tooth ?? undefined) === toothLabel)),
      );
    } else {
      setProcedures((prev) => [
        ...prev,
        { name: chip.title, fee: chip.defaultFee, ...(toothLabel ? { tooth: toothLabel } : {}) },
      ]);
    }
  };

  const handleAddCustomMed = () => {
    if (!newMed.medicine.trim()) return;
    setPrescriptions((prev) => [
      ...prev,
      {
        medicine: newMed.medicine.trim(),
        dosage: newMed.dosage.trim(),
        frequency: newMed.frequency.trim() || '1-0-1',
        duration: newMed.duration.trim(),
        instructions: newMed.instructions.trim(),
      },
    ]);
    setNewMed((prev) => ({ ...prev, medicine: '', instructions: '' }));
  };

  const handleExaminePatient = async (visit: VisitRecord) => {
    if (reviewBusy) return;
    if (visit.status !== 'waiting' && visit.status !== 'in_cabin') {
      setToast('This patient is not waiting for examination.');
      return;
    }
    setReviewBusy(true);
    try {
      await onSaveVisit(visit.id, {
        status: 'in_consultation',
        doctorCode: staff.code,
      });
      setSelectedVisitId(visit.id);
      const label =
        visit.tokenNumber > 0
          ? `Token ${formatToken(visit.department, visit.tokenNumber)}`
          : visit.patient.fullName;
      setToast(
        visit.tokenNumber > 0
          ? `${label} is now in the cabin for examination. ${visit.patient.fullName.split(/\s+/)[0]} is shown on the TV display.`
          : `${label} is now in examination (direct walk-in).`,
      );
      goToPage('consult');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to start examination');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleRejectPatient = async () => {
    if (!rejectTarget || reviewBusy) return;
    setReviewBusy(true);
    try {
      const rejectedVisit = rejectTarget;
      await onSaveVisit(rejectedVisit.id, {
        status: 'rejected',
        doctorCode: staff.code,
      });
      if (selectedVisitId === rejectedVisit.id) {
        setSelectedVisitId(null);
      }
      setRejectTarget(null);
      const label =
        rejectedVisit.tokenNumber > 0
          ? `Token ${formatToken(rejectedVisit.department, rejectedVisit.tokenNumber)} (${rejectedVisit.patient.fullName})`
          : rejectedVisit.patient.fullName;
      setToast(`${label} rejected and removed from the waiting list.`);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to reject patient');
    } finally {
      setReviewBusy(false);
    }
  };

  const saveVisitDraft = async (sendToBilling: boolean) => {
    if (!selectedVisit || saving) return;
    setSaving(true);
    setToast('');
    try {
      const updated = await onSaveVisit(selectedVisit.id, {
        status: sendToBilling ? 'billing_pending' : 'in_consultation',
        doctorCode: staff.code,
        chiefComplaints: complaints,
        clinicalFindings: findings,
        diagnosis,
        procedures,
        prescriptions,
        advice,
        followUpDays,
        consultationFee,
        notes,
        sendToBilling,
      });
      const updatedLabel =
        updated.tokenNumber > 0
          ? `Token ${formatToken(updated.department, updated.tokenNumber)} (${updated.patient.fullName})`
          : updated.patient.fullName;
      if (sendToBilling) {
        setSelectedVisitId(null);
        try {
          await onSendAlert({
            targetRole: 'reception',
            alertType: 'urgent',
            message: `${updatedLabel} is sent to billing. Please send the next patient.`,
          });
        } catch {
          // Billing is already saved; alert failure must not undo it.
        }
      }
      setToast(
        sendToBilling
          ? `${updatedLabel} sent to Reception Billing!`
          : 'Consultation draft saved to Neon Postgres.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateAiCareSheet = async () => {
    if (!selectedVisit) return;
    setCareSheetModal({ open: true, loading: true });
    try {
      const res = await onGenerateCareSheet({
        patientName: selectedVisit.patient.fullName,
        department: dept,
        diagnosis,
        procedures: procedures.map((p) => (p.tooth ? `${p.name} (#${p.tooth})` : p.name)),
        medicines: prescriptions.map((r) => r.medicine),
      });
      setCareSheetModal({ open: true, loading: false, ...res });
    } catch (err) {
      setCareSheetModal({
        open: true,
        loading: false,
        error: err instanceof Error ? err.message : 'Unable to generate care sheet',
      });
    }
  };

  const handleCopyRx = async () => {
    if (!selectedVisit) return;
    const fDate =
      followUpDays && followUpDays > 0
        ? computeFollowUpDate(selectedVisit.visitDate, followUpDays)
        : selectedVisit.followUpDate;
    const text = formatRxWhatsAppSummary({
      patientName: selectedVisit.patient.fullName,
      doctorName: staff.name,
      visitDate: selectedVisit.visitDate,
      diagnosis,
      prescriptions,
      advice,
      followUpDate: fDate,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRx(true);
      setTimeout(() => setCopiedRx(false), 2000);
    } catch {
      // Clipboard unsupported
    }
  };

  const handleRefer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVisit || !referTargetDoc || referring) return;
    setReferring(true);
    try {
      const targetDept: Department = dept === 'skin' ? 'dental' : 'skin';
      await onReferPatient(selectedVisit.id, {
        targetDepartment: targetDept,
        targetDoctorCode: referTargetDoc,
        reason: referReason.trim() || `${dept.toUpperCase()} cross-consultation referral`,
      });
      setShowReferModal(false);
      setReferReason('');
      setToast(`Patient referred to ${getDoctorShortName(referTargetDoc)}.`);
    } finally {
      setReferring(false);
    }
  };

  const discountNum = Math.max(0, Number(discountAmount) || 0);
  const netPayable = calculateInvoiceTotals(consultationFee, procedures, discountNum).total;
  const collectedAmountNum =
    paidAmountInput.trim() === '' ? netPayable : Math.max(0, Number(paidAmountInput) || 0);

  const handleCompleteAndCollect = async () => {
    if (!selectedVisit || saving) return;
    if (!onCompleteAndCollectPayment) {
      await saveVisitDraft(true);
      return;
    }
    setSaving(true);
    setToast('');
    setLastCollected(null);
    try {
      const result = await onCompleteAndCollectPayment(
        selectedVisit.id,
        {
          doctorCode: staff.code,
          chiefComplaints: complaints,
          clinicalFindings: findings,
          diagnosis,
          procedures,
          prescriptions,
          advice,
          followUpDays,
          consultationFee,
          notes,
        },
        {
          discount: discountNum,
          paidAmount: collectedAmountNum,
          paymentMode,
        },
      );
      setLastCollected(result);
      setSelectedVisitId(null);
      setDiscountAmount('');
      setPaidAmountInput('');
      setShowPayOptions(false);
      setShowUpiQr(false);
      setMobileOpdPane('queue');
      setToast(
        `Collected ${formatInr(collectedAmountNum)} (${paymentMode}) from ${result.visit.patient.fullName}. Visit completed!`,
      );
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Unable to save and collect payment.');
    } finally {
      setSaving(false);
    }
  };

  const liveTotal = calculateInvoiceTotals(consultationFee, procedures, 0).total;

  return (
    <div className="space-y-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-6 animate-panel-enter">
      {/* Desktop View Switcher + Cabin Quick Intercom */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="hidden lg:flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1">
          {(
            [
              { id: 'opd', page: 'queue' as DoctorPage, label: `Today's OPD (${visibleQueue.length})` },
              {
                id: 'patients',
                page: 'patients' as DoctorPage,
                label: `${isDental ? 'Dental' : 'Skin'} Records (${deptPatients.length})`,
              },
              { id: 'schedule', page: 'schedule' as DoctorPage, label: 'Appointments & Follow-Ups' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => goToPage(tab.page)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                mainTab === tab.id
                  ? isDental
                    ? 'bg-indigo-700 text-white'
                    : 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
          <span>
            Cabin: <strong className="text-slate-900">{staff.name}</strong> ({dept.toUpperCase()})
          </span>
          <button
            type="button"
            onClick={() => window.open('/display', '_blank', 'noopener')}
            className="tap-chip min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Tv className="w-3.5 h-3.5" aria-hidden="true" />
            TV Display
          </button>
        </div>
      </div>

      {toast && (
        <div className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-hidden="true" />
            {toast}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {lastCollected && (
              <>
                {receiptGenerationEnabled && onOpenPrintReceipt && (
                  <button
                    type="button"
                    onClick={() => onOpenPrintReceipt(lastCollected.visit, lastCollected.invoice)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                    Print Receipt
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenPrintRx(lastCollected.visit)}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Print Rx
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setToast('');
                setLastCollected(null);
              }}
              className="text-emerald-700 hover:text-emerald-900 font-semibold cursor-pointer px-1"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {mainTab === 'opd' && (
        <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-white border border-slate-200 rounded-xl text-xs">
          <button
            type="button"
            onClick={() => goToPage('queue')}
            className={`min-h-[38px] rounded-lg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileOpdPane === 'queue'
                ? 'bg-[#28328c] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
            Queue ({visibleQueue.length})
          </button>
          <button
            type="button"
            onClick={() => goToPage('consult')}
            className={`min-h-[38px] rounded-lg font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileOpdPane === 'consult'
                ? 'bg-[#28328c] text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
            {selectedVisit ? selectedVisit.patient.fullName.split(' ')[0] : 'Examine'}
          </button>
        </div>
      )}

      {mainTab === 'opd' && (
        <div className="stagger-children grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Queue Pane */}
          <aside
            className={`lg:col-span-4 bg-white border border-slate-200 rounded-2xl overflow-hidden ${
              mobileOpdPane === 'queue' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="p-4 border-b border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Waiting & Active Tokens</h2>
                <span className="font-mono-tabular text-xs font-semibold text-slate-500">
                  {visibleQueue.length}
                </span>
              </div>
              {isDental && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl text-xs">
                  <button
                    type="button"
                    onClick={() => setQueueFilter('mine')}
                    className={`min-h-[34px] rounded-lg font-semibold cursor-pointer ${
                      queueFilter === 'mine' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    My Patients
                  </button>
                  <button
                    type="button"
                    onClick={() => setQueueFilter('all_dept')}
                    className={`min-h-[34px] rounded-lg font-semibold cursor-pointer ${
                      queueFilter === 'all_dept'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    All Dental
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-[65vh] overflow-y-auto">
              {visibleQueue.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">
                  No tokens queued yet today.
                </p>
              ) : (
                visibleQueue.map((v, queueIdx) => {
                  const active = selectedVisit?.id === v.id;
                  const isBooked = v.visitType === 'Scheduled';
                  const isReferral = v.visitType === 'Referral';
                  const waitingAhead = visibleQueue
                    .slice(0, queueIdx)
                    .filter((item) => item.status === 'waiting' || item.status === 'in_cabin').length;
                  const estWaitMins = v.status === 'waiting' ? Math.max(5, waitingAhead * 10) : 0;
                  return (
                    <div
                      key={v.id}
                      className={`p-3.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                        active
                          ? isDental
                            ? 'bg-indigo-50/90 border-l-4 border-l-indigo-700'
                            : 'bg-teal-50/90 border-l-4 border-l-teal-700'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPastVisit(null);
                          setSelectedVisitId(v.id);
                          goToPage('consult');
                        }}
                        className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono-tabular text-xs font-bold text-slate-900">
                              {formatToken(v.department, v.tokenNumber)}
                            </span>
                            <span className="text-xs font-bold text-slate-900 truncate">
                              {v.patient.fullName}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                isBooked
                                  ? 'bg-sky-100 text-sky-800'
                                  : isReferral
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {isBooked ? 'Booked' : isReferral ? 'Referral' : 'Walk-In'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {v.patient.age}y/{v.patient.gender} · {v.visitType} ·{' '}
                            {getStatusLabel(v.status)}
                            {estWaitMins > 0 && ` · ~${estWaitMins}m wait`}
                          </div>
                        </div>
                        <span className="text-[11px] font-mono-tabular text-slate-500 shrink-0">
                          {v.patient.city}
                        </span>
                      </button>
                      {(v.status === 'waiting' || v.status === 'in_cabin') && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={reviewBusy}
                            onClick={() => void handleExaminePatient(v)}
                            className={`min-h-[34px] px-2.5 rounded-lg text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              isDental
                                ? 'bg-indigo-700 hover:bg-indigo-800'
                                : 'bg-teal-700 hover:bg-teal-800'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            Examine
                          </button>
                          <button
                            type="button"
                            disabled={reviewBusy}
                            onClick={() => setRejectTarget(v)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Completed / Examined Today (Editable Anytime) */}
            {completedToday.length > 0 && (
              <div className="border-t border-slate-200 bg-slate-50/60">
                <div className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 flex items-center justify-between">
                  <span>Examined Today ({completedToday.length})</span>
                  <span className="text-[10px] font-normal text-slate-500">Editable anytime</span>
                </div>
                <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto">
                  {completedToday.map((v) => {
                    const active = selectedVisit?.id === v.id;
                    return (
                      <div
                        key={v.id}
                        className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                          active ? 'bg-amber-50 border-l-4 border-l-amber-500' : 'hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 truncate">
                            <span className="font-mono-tabular text-[11px] text-slate-500 mr-1.5">
                              {formatToken(v.department, v.tokenNumber)}
                            </span>
                            {v.patient.fullName}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {v.diagnosis.join(', ') || getStatusLabel(v.status)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPastVisit(v);
                            setSelectedVisitId(v.id);
                            goToPage('consult');
                          }}
                          className="shrink-0 min-h-[30px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                        >
                          Edit Exam
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>

          {/* Right Clinical Consultation Desk */}
          <section
            className={`lg:col-span-8 space-y-4 ${
              mobileOpdPane === 'consult' ? 'block' : 'hidden lg:block'
            }`}
          >
            {!selectedVisit ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                Select a patient token from the queue to begin clinical charting and prescribing.
              </div>
            ) : (
              <>
                {(selectedVisit.status === 'completed' || selectedVisit.status === 'billing_pending') && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Editing Completed Examination</strong> · Visit Date:{' '}
                      <span className="font-mono-tabular font-semibold">{selectedVisit.visitDate}</span>
                      {' '}— Make any changes below and click <strong>Save Examination Changes</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPastVisit(null);
                        setSelectedVisitId(visibleQueue[0]?.id ?? null);
                      }}
                      className="text-[11px] font-semibold text-amber-900 underline cursor-pointer"
                    >
                      Back to Active Queue
                    </button>
                  </div>
                )}

                {/* Patient Clinical Banner */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono-tabular text-xs font-bold px-2.5 py-1 rounded-lg ${
                            isDental ? 'bg-indigo-700 text-white' : 'bg-teal-700 text-white'
                          }`}
                        >
                          {formatToken(selectedVisit.department, selectedVisit.tokenNumber)}
                        </span>
                        <h2 className="text-lg font-bold text-slate-900">
                          {selectedVisit.patient.fullName}
                        </h2>
                        <span className="text-xs text-slate-500 font-mono-tabular">
                          {selectedVisit.patient.uhid}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        {selectedVisit.patient.age}y / {selectedVisit.patient.gender} · Mobile:{' '}
                        <span className="font-mono-tabular">{selectedVisit.patient.phone}</span> ·{' '}
                        {[selectedVisit.patient.address, selectedVisit.patient.city]
                          .filter(Boolean)
                          .join(', ')}
                      </p>
                      {selectedVisit.patient.allergies &&
                        !['none', 'none known'].includes(
                          selectedVisit.patient.allergies.toLowerCase(),
                        ) && (
                          <div className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            Allergy Alert: {selectedVisit.patient.allergies}
                          </div>
                        )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowHistoryModal(true)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" aria-hidden="true" />
                        {isDental ? 'Dental' : 'Skin'} History & Receipts ({patientHistoryVisits.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReferModal(true)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" />
                        Refer {isDental ? 'Skin' : 'Dental'}
                      </button>
                    </div>
                  </div>
                </div>

                {selectedVisit.status === 'in_consultation' &&
                selectedVisit.doctorCode !== staff.code ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
                    <span
                      className={`inline-flex items-center justify-center w-12 h-12 rounded-2xl ${
                        isDental ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'
                      }`}
                    >
                      <Stethoscope className="w-6 h-6" aria-hidden="true" />
                    </span>
                    <h3 className="text-base font-bold text-slate-900">
                      Being Examined by {getDoctorShortName(selectedVisit.doctorCode)}
                    </h3>
                    <p className="text-xs text-slate-600 max-w-md mx-auto">
                      This patient was approved by another doctor. Only the doctor who approved the
                      patient can examine the patient. The TV display shows that doctor&apos;s name.
                    </p>
                  </div>
                ) : selectedVisit.status !== 'in_consultation' &&
                selectedVisit.status !== 'billing_pending' &&
                selectedVisit.status !== 'completed' ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
                    <span
                      className={`inline-flex items-center justify-center w-12 h-12 rounded-2xl ${
                        isDental ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'
                      }`}
                    >
                      <Stethoscope className="w-6 h-6" aria-hidden="true" />
                    </span>
                    <>
                      <h3 className="text-base font-bold text-slate-900">
                        Confirm Patient Name
                      </h3>
                      <p className="text-xs text-slate-600 max-w-md mx-auto">
                        Ask the patient their name and check it in this token list. Click Examine if
                        the name matches. Click Reject if it does not match. No typing is needed.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={reviewBusy}
                          onClick={() => void handleExaminePatient(selectedVisit)}
                          className={`min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            isDental
                              ? 'bg-indigo-700 hover:bg-indigo-800'
                              : 'bg-teal-700 hover:bg-teal-800'
                          }`}
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                          Examine
                        </button>
                        <button
                          type="button"
                          disabled={reviewBusy}
                          onClick={() => setRejectTarget(selectedVisit)}
                          className="min-h-[42px] px-4 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                          Reject Patient
                        </button>
                      </div>
                    </>
                  </div>
                ) : (
                  <>
                {/* Dental Odontogram (Mounted ONCE) OR Skin Quick Exam */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Stethoscope
                        className={`w-4 h-4 ${isDental ? 'text-indigo-700' : 'text-teal-700'}`}
                        aria-hidden="true"
                      />
                      {isDental
                        ? 'Interactive Dental Odontogram & RVG Notes'
                        : 'Dermatology Body Region & Morphology'}
                    </h3>
                  </div>

                  {staffFetch && (
                    <EmrExtrasPanel
                      patientId={selectedVisit.patientId}
                      patientName={selectedVisit.patient.fullName}
                      visitId={selectedVisit.id}
                      department={selectedVisit.department}
                      vitals={findings.vitals ?? {}}
                      clinicalNotes={findings.clinicalNotes ?? ''}
                      treatmentPlan={findings.treatmentPlan ?? ''}
                      onVitalsChange={(next) => setFindings((prev) => ({ ...prev, vitals: next }))}
                      onNotesChange={(next) => setFindings((prev) => ({ ...prev, clinicalNotes: next }))}
                      onTreatmentPlanChange={(next) =>
                        setFindings((prev) => ({ ...prev, treatmentPlan: next }))
                      }
                      activeProfile={activeProfile ?? null}
                      staffFetch={staffFetch}
                    />
                  )}

                  {isDental ? (
                    <Suspense
                      fallback={
                        <p className="text-xs text-slate-500 py-4 text-center">
                          Loading dental chart...
                        </p>
                      }
                    >
                      <DentalOdontogramPanel
                        visitId={selectedVisit.id}
                        initialPayload={selectedVisit.clinicalFindings?.odontogramPayload}
                        previousVisitPayload={previousDentalVisit?.clinicalFindings?.odontogramPayload}
                        previousVisitDate={previousDentalVisit?.visitDate}
                        xrayReferenceNote={findings.xrayReferenceNote ?? ''}
                        onChangeXrayNote={(note) =>
                          setFindings((prev) => ({ ...prev, xrayReferenceNote: note }))
                        }
                        onChartSync={handleChartSync}
                      />
                    </Suspense>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <span className="text-xs font-semibold text-slate-700 block mb-1.5">
                          Affected Body Regions
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {SKIN_BODY_REGIONS.map((reg) => {
                            const active = (findings.bodyRegions ?? []).includes(reg);
                            return (
                              <button
                                key={reg}
                                type="button"
                                onClick={() =>
                                  setFindings((prev) => ({
                                    ...prev,
                                    bodyRegions: toggleStringItem(prev.bodyRegions ?? [], reg),
                                  }))
                                }
                                className={`tap-chip min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                                  active
                                    ? 'bg-teal-700 text-white border-teal-700'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {reg}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <span className="text-xs font-semibold text-slate-700 block mb-1.5">
                          Lesion Morphology
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {SKIN_MORPHOLOGIES.map((morph) => {
                            const active = (findings.morphologies ?? []).includes(morph);
                            return (
                              <button
                                key={morph}
                                type="button"
                                onClick={() =>
                                  setFindings((prev) => ({
                                    ...prev,
                                    morphologies: toggleStringItem(prev.morphologies ?? [], morph),
                                  }))
                                }
                                className={`tap-chip min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {morph}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Complaints, Diagnosis & Procedures */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="space-y-1.5">
                    <span className="text-xs font-bold text-slate-900 block">Chief Complaints</span>
                    <div className="flex flex-wrap gap-1.5">
                      {complaintChips.map((chip) => {
                        const picked = complaints.includes(chip.title);
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() =>
                              setComplaints((prev) => toggleStringItem(prev, chip.title))
                            }
                            className={`tap-chip min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                              picked
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {chip.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">Clinical Diagnosis</span>
                      <button
                        type="button"
                        onClick={() => setShowCustomTemplateModal(true)}
                        className="min-h-[30px] px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3 h-3" aria-hidden="true" />
                        + Custom Template (Dx + Rx)
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {diagnosisChips.map((chip) => {
                        const picked = diagnosis.includes(chip.title);
                        const hasPresetRx = (chip.payload?.items?.length ?? 0) > 0;
                        const hasPresetTx = (chip.payload?.procedures?.length ?? 0) > 0;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => handleToggleDiagnosisChip(chip)}
                            className={`tap-chip min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer ${
                              picked
                                ? isDental
                                  ? 'bg-indigo-700 text-white border-indigo-700'
                                  : 'bg-teal-700 text-white border-teal-700'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span>{chip.title}</span>
                            {(hasPresetRx || hasPresetTx) && (
                              <span
                                className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                  picked
                                    ? 'bg-white/20 text-white'
                                    : 'bg-teal-100 text-teal-800'
                                }`}
                              >
                                {hasPresetRx && hasPresetTx
                                  ? 'Tx+Rx'
                                  : hasPresetRx
                                    ? 'Rx'
                                    : 'Tx'}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={customDiagnosis}
                        onChange={(e) => setCustomDiagnosis(e.target.value)}
                        placeholder="Add custom diagnosis..."
                        aria-label="Custom diagnosis"
                        className="flex-1 min-h-[38px] px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customDiagnosis.trim()) return;
                          setDiagnosis((prev) =>
                            toggleStringItem(prev, customDiagnosis.trim()),
                          );
                          setCustomDiagnosis('');
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        Procedures Performed / Billable Services
                      </span>
                      {isDental && activeToothFromChart && (
                        <span className="text-[11px] font-mono-tabular font-semibold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-md">
                          Tagging Tooth #{activeToothFromChart}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {procedureChips.map((chip) => {
                        const toothLabel =
                          isDental && activeToothFromChart ? activeToothFromChart : undefined;
                        const active = procedures.some(
                          (p) => p.name === chip.title && (p.tooth ?? undefined) === toothLabel,
                        );
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            onClick={() => toggleProcedure(chip)}
                            className={`tap-chip min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {chip.title} ({formatInr(chip.defaultFee)})
                          </button>
                        );
                      })}
                    </div>
                    {procedures.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {procedures.map((proc, idx) => (
                          <div
                            key={`${proc.name}-${idx}`}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs"
                          >
                            <span className="font-semibold text-slate-900 min-w-0 flex-1">
                              {proc.tooth ? `${proc.name} (#${proc.tooth})` : proc.name}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[11px] font-semibold text-slate-500">₹</span>
                              <input
                                type="number"
                                min={0}
                                value={proc.fee}
                                aria-label={`Custom fee for ${proc.name}`}
                                onChange={(e) => {
                                  const nextFee = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  setProcedures((prev) =>
                                    prev.map((p, i) => (i === idx ? { ...p, fee: nextFee } : p)),
                                  );
                                }}
                                className="w-24 min-h-[34px] px-2.5 py-1 bg-white border border-slate-300 rounded-lg font-mono-tabular font-bold text-slate-900 text-right"
                              />
                              <button
                                type="button"
                                aria-label={`Remove procedure ${proc.name}`}
                                onClick={() =>
                                  setProcedures((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Add Custom Procedure with Custom Amount */}
                    <div className="flex flex-wrap sm:flex-nowrap gap-2 pt-1">
                      <input
                        type="text"
                        value={customProcedureName}
                        onChange={(e) => setCustomProcedureName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!customProcedureName.trim()) return;
                            const toothLabel =
                              isDental && activeToothFromChart ? activeToothFromChart : undefined;
                            setProcedures((prev) => [
                              ...prev,
                              {
                                name: customProcedureName.trim(),
                                fee: Math.max(0, Math.round(Number(customProcedureFee) || 0)),
                                ...(toothLabel ? { tooth: toothLabel } : {}),
                              },
                            ]);
                            setCustomProcedureName('');
                            setCustomProcedureFee('');
                          }
                        }}
                        placeholder="Add custom procedure..."
                        aria-label="Custom procedure name"
                        className="flex-1 min-w-[160px] min-h-[38px] px-3 py-1.5 text-xs border border-slate-200 rounded-xl"
                      />
                      <input
                        type="number"
                        min={0}
                        value={customProcedureFee}
                        onChange={(e) => setCustomProcedureFee(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!customProcedureName.trim()) return;
                            const toothLabel =
                              isDental && activeToothFromChart ? activeToothFromChart : undefined;
                            setProcedures((prev) => [
                              ...prev,
                              {
                                name: customProcedureName.trim(),
                                fee: Math.max(0, Math.round(Number(customProcedureFee) || 0)),
                                ...(toothLabel ? { tooth: toothLabel } : {}),
                              },
                            ]);
                            setCustomProcedureName('');
                            setCustomProcedureFee('');
                          }
                        }}
                        placeholder="Amount ₹"
                        aria-label="Custom procedure amount"
                        className="w-28 min-h-[38px] px-3 py-1.5 text-xs border border-slate-200 rounded-xl font-mono-tabular"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!customProcedureName.trim()) return;
                          const toothLabel =
                            isDental && activeToothFromChart ? activeToothFromChart : undefined;
                          setProcedures((prev) => [
                            ...prev,
                            {
                              name: customProcedureName.trim(),
                              fee: Math.max(0, Math.round(Number(customProcedureFee) || 0)),
                              ...(toothLabel ? { tooth: toothLabel } : {}),
                            },
                          ]);
                          setCustomProcedureName('');
                          setCustomProcedureFee('');
                        }}
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 hover:bg-slate-50 cursor-pointer shrink-0"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                </div>

                {/* Optional Rx Prescribing + Follow-Up + Direct Payment */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block">
                        Prescription (Rx)
                        {prescriptions.length > 0 && (
                          <span className="ml-1.5 rounded-full bg-indigo-100 text-[#28328c] px-2 py-0.5 text-[10px] font-extrabold">
                            {prescriptions.length}
                          </span>
                        )}
                      </span>
                      {!showRxSection && (
                        <span className="text-[11px] text-slate-500">
                          Skipped (using paper pad). Tap button to give digital Rx.
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {showRxSection && lastPrescriptionVisit && (
                        <button
                          type="button"
                          onClick={() => applyPastPrescription(lastPrescriptionVisit)}
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          title={`Copy medicines from ${lastPrescriptionVisit.visitDate} prescription`}
                        >
                          <History className="w-3.5 h-3.5" aria-hidden="true" />
                          Use Last Rx ({lastPrescriptionVisit.visitDate})
                        </button>
                      )}
                      {diagnosisChips.some((t) => (t.payload?.items?.length ?? 0) > 0) && (
                        <select
                          aria-label="Apply Rx template"
                          defaultValue=""
                          onChange={(e) => {
                            const id = Number(e.target.value);
                            if (!id) return;
                            const tpl = diagnosisChips.find((t) => t.id === id);
                            if (tpl) {
                              if (!diagnosis.includes(tpl.title)) {
                                handleToggleDiagnosisChip(tpl);
                              } else if (tpl.payload?.items?.length) {
                                setPrescriptions((prev) => applyRxBundle(prev, tpl.payload.items!));
                                setShowRxSection(true);
                              }
                            }
                            e.target.value = '';
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-xs font-semibold cursor-pointer"
                        >
                          <option value="">Apply Rx Template...</option>
                          {diagnosisChips
                            .filter((t) => (t.payload?.items?.length ?? 0) > 0)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.title} ({t.payload.items!.length} meds)
                              </option>
                            ))}
                        </select>
                      )}
                      {showRxSection && (
                        <button
                          type="button"
                          onClick={() => void handleGenerateAiCareSheet()}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                          AI Care Sheet
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowRxSection((v) => !v)}
                        className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                          showRxSection
                            ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                            : 'bg-[#28328c] text-white border-[#28328c] hover:bg-[#1d256b]'
                        }`}
                      >
                        {showRxSection ? 'No Rx / Hide' : '+ Give Prescription (Rx)'}
                      </button>
                    </div>
                  </div>

                  {/* Uploaded Paper Prescriptions (always accessible) */}
                  <PrescriptionUploadsBox patientId={selectedVisit.patientId} />

                  {/* Favourite Medicines Quick-List (1-tap add) */}
                  {favouriteMeds.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-900">
                        <span className="inline-flex items-center gap-1">
                          <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                          Favourite Medicines ({favouriteMeds.length})
                        </span>
                        <span className="font-normal text-amber-700">Tap to add to Rx</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {favouriteMeds.map((fav) => (
                          <button
                            key={fav.medicine}
                            type="button"
                            onClick={() => {
                              setPrescriptions((prev) => applyRxBundle(prev, [fav]));
                              setShowRxSection(true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white hover:bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-slate-800 cursor-pointer"
                            title={`${fav.frequency} · ${fav.duration}`}
                          >
                            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                            <span>{fav.medicine}</span>
                            <span className="text-[10px] text-slate-500 font-mono-tabular">
                              {fav.frequency}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {showRxSection && (
                  <>
                  {prescriptions.length > 0 && (
                    <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                      {prescriptions.map((rx, idx) => {
                        const isFav = favouriteMeds.some(
                          (f) => f.medicine.trim().toLowerCase() === rx.medicine.trim().toLowerCase(),
                        );
                        return (
                          <div
                            key={`${rx.medicine}-${idx}`}
                            className="p-3 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-slate-900">{rx.medicine}</span>
                              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-800 font-mono-tabular font-bold">
                                {rx.frequency}
                              </span>
                              {rx.duration && (
                                <span className="text-slate-500 font-medium">· {rx.duration}</span>
                              )}
                              {rx.instructions && (
                                <span className="text-slate-500">— {rx.instructions}</span>
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                aria-label={isFav ? `Unstar ${rx.medicine}` : `Star ${rx.medicine} as favourite`}
                                title={isFav ? 'Remove from Favourite Medicines' : 'Save to Favourite Medicines'}
                                onClick={() => void toggleFavouriteMed(rx)}
                                className="p-1.5 text-slate-400 hover:text-amber-500 cursor-pointer"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    isFav ? 'fill-amber-400 text-amber-500' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove medicine ${rx.medicine}`}
                                onClick={() =>
                                  setPrescriptions((prev) => prev.filter((_, i) => i !== idx))
                                }
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Super Simple Add Medicine: Name + 1-0-1 Schedule */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5 text-xs">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newMed.medicine}
                        onChange={(e) => setNewMed((m) => ({ ...m, medicine: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCustomMed();
                          }
                        }}
                        placeholder="Type medicine name (e.g. Tab Cetirizine 10mg)..."
                        aria-label="Medicine name"
                        className="flex-1 min-h-[42px] px-3 py-2 bg-white border border-slate-300 rounded-xl font-medium"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomMed}
                        className="min-h-[42px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0"
                      >
                        + Add
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600 mr-1">
                        Morn-Aft-Night:
                      </span>
                      {['1-0-0', '0-1-0', '0-0-1', '1-0-1', '1-1-1', '1-1-0', '0-1-1', 'SOS'].map(
                        (pattern) => (
                          <button
                            key={pattern}
                            type="button"
                            onClick={() => setNewMed((m) => ({ ...m, frequency: pattern }))}
                            className={`min-h-[32px] px-2.5 rounded-lg font-mono-tabular font-bold border cursor-pointer ${
                              newMed.frequency === pattern
                                ? 'bg-[#28328c] text-white border-[#28328c]'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {pattern}
                          </button>
                        ),
                      )}
                      <input
                        type="text"
                        value={newMed.frequency}
                        onChange={(e) => setNewMed((m) => ({ ...m, frequency: e.target.value }))}
                        aria-label="Custom schedule"
                        placeholder="e.g. 1/2-0-1"
                        className="w-24 min-h-[32px] px-2 bg-white border border-slate-200 rounded-lg font-mono-tabular text-[11px]"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600 mr-1">Days:</span>
                      {['3 days', '5 days', '7 days', '10 days', '15 days', '30 days'].map((dur) => (
                        <button
                          key={dur}
                          type="button"
                          onClick={() => setNewMed((m) => ({ ...m, duration: dur }))}
                          className={`min-h-[30px] px-2.5 rounded-lg font-semibold border cursor-pointer ${
                            newMed.duration === dur
                              ? 'bg-[#199fd9] text-white border-[#199fd9]'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {dur.replace(' days', 'd')}
                        </button>
                      ))}
                      <input
                        type="text"
                        value={newMed.duration}
                        onChange={(e) => setNewMed((m) => ({ ...m, duration: e.target.value }))}
                        aria-label="Duration"
                        placeholder="Duration"
                        className="w-24 min-h-[30px] px-2 bg-white border border-slate-200 rounded-lg text-[11px]"
                      />
                    </div>
                  </div>
                  </>
                  )}

                  {/* Next Follow-Up Scheduler */}
                  <div className="pt-2 border-t border-slate-100 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-slate-800 mr-1">Next Follow-Up:</span>
                      {[
                        { days: null, label: 'None' },
                        { days: 7, label: '7 days' },
                        { days: 15, label: '15 days' },
                        { days: 30, label: '1 Month (30d)' },
                      ].map((opt) => (
                        <button
                          key={String(opt.days)}
                          type="button"
                          onClick={() => setFollowUpDays(opt.days)}
                          className={`min-h-[32px] px-2.5 rounded-lg font-semibold border cursor-pointer ${
                            followUpDays === opt.days
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                      {followUpDays && followUpDays > 0 && (
                        <span className="text-[11px] font-semibold text-teal-800 ml-1">
                          Due by {computeFollowUpDate(selectedVisit.visitDate, followUpDays)}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Follow-Up Fee Eligibility Alert */}
                  {followUpEligibility.status === 'on_time' && (
                    <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-emerald-900">
                        <strong>On-Time Follow-Up</strong> · Due by{' '}
                        <span className="font-mono-tabular font-bold">
                          {followUpEligibility.dueDate}
                        </span>
                        . Eligible for Follow-Up Fee.
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConsultationFee(followUpFeeAmount)}
                          className={`min-h-[32px] px-2.5 rounded-lg font-bold border cursor-pointer ${
                            consultationFee === followUpFeeAmount
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                          }`}
                        >
                          Follow-Up ₹{followUpFeeAmount}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConsultationFee(staff.defaultFee || 300)}
                          className={`min-h-[32px] px-2.5 rounded-lg font-bold border cursor-pointer ${
                            consultationFee === (staff.defaultFee || 300)
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Normal ₹{staff.defaultFee || 300}
                        </button>
                      </div>
                    </div>
                  )}

                  {followUpEligibility.status === 'late' && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-amber-950">
                        <strong>Follow-Up Missed ({followUpEligibility.daysLate} day{followUpEligibility.daysLate === 1 ? '' : 's'} late)</strong>{' '}
                        · Was due{' '}
                        <span className="font-mono-tabular font-bold">
                          {followUpEligibility.dueDate}
                        </span>
                        . Normal registration fee applies.
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConsultationFee(staff.defaultFee || 300)}
                          className={`min-h-[32px] px-2.5 rounded-lg font-bold border cursor-pointer ${
                            consultationFee === (staff.defaultFee || 300)
                              ? 'bg-amber-700 text-white border-amber-700'
                              : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                          }`}
                        >
                          Apply Normal ₹{staff.defaultFee || 300}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConsultationFee(followUpFeeAmount)}
                          className={`min-h-[32px] px-2.5 rounded-lg font-semibold border cursor-pointer ${
                            consultationFee === followUpFeeAmount
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Override Follow-Up ₹{followUpFeeAmount}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Advice & Consult Fee */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-100">
                    <div>
                      <label htmlFor="doc-advice" className="block font-semibold text-slate-700 mb-1">
                        Clinical Advice
                      </label>
                      <input
                        id="doc-advice"
                        type="text"
                        value={advice}
                        onChange={(e) => setAdvice(e.target.value)}
                        placeholder="e.g. Sunscreen SPF 50 daily"
                        className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl"
                      />
                    </div>
                    <div>
                      <label htmlFor="doc-fee" className="block font-semibold text-slate-700 mb-1">
                        Consultation Fee (INR)
                      </label>
                      <input
                        id="doc-fee"
                        type="number"
                        min={0}
                        value={consultationFee}
                        onChange={(e) => setConsultationFee(Math.max(0, Number(e.target.value)))}
                        className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label htmlFor="doc-followup-fee" className="block font-semibold text-slate-700 mb-1">
                        Follow-Up Fee (INR)
                      </label>
                      <input
                        id="doc-followup-fee"
                        type="number"
                        min={0}
                        value={followUpFeeAmount}
                        onChange={(e) => setFollowUpFeeAmount(Math.max(0, Number(e.target.value)))}
                        className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                      />
                    </div>
                  </div>

                  {/* Direct Payment Collection Box */}
                  <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <IndianRupee className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div>
                          <div className="text-xs font-extrabold text-emerald-950">
                            Collect Payment Directly
                          </div>
                          <div className="text-[11px] text-emerald-800/80">
                            Bill total: <strong className="font-mono-tabular">{formatInr(netPayable)}</strong>
                            {discountNum > 0 ? ` (after ${formatInr(discountNum)} discount)` : ''}
                            {collectedAmountNum < netPayable ? ` · Partial (${formatInr(netPayable - collectedAmountNum)} due)` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowPayOptions((v) => !v)}
                        className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                      >
                        {showPayOptions ? 'Hide options' : 'Discount / Partial?'}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-emerald-900 mr-1">Mode:</span>
                      {(['UPI', 'Cash', 'Card'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setPaymentMode(mode);
                            if (mode !== 'UPI') setShowUpiQr(false);
                          }}
                          className={`min-h-[36px] px-3.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                            paymentMode === mode
                              ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                              : 'bg-white text-slate-700 border-emerald-200 hover:bg-emerald-50'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                      {paymentMode === 'UPI' && collectedAmountNum > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowUpiQr((v) => !v)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer ${
                            showUpiQr
                              ? 'bg-[#28328c] text-white border-[#28328c]'
                              : 'bg-white text-[#28328c] border-[#28328c]/30 hover:bg-indigo-50'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                          {showUpiQr ? 'Hide QR' : 'Show QR'}
                        </button>
                      )}
                    </div>

                    {paymentMode === 'UPI' && showUpiQr && collectedAmountNum > 0 && (
                      <div className="max-w-xs mx-auto sm:mx-0">
                        <UpiQrCard
                          amount={collectedAmountNum}
                          doctorCode={staff.code}
                          note={`${formatToken(selectedVisit.department, selectedVisit.tokenNumber)} ${selectedVisit.patient.fullName}`}
                          compact
                        />
                      </div>
                    )}

                    {showPayOptions && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                        <div>
                          <label htmlFor="doc-discount" className="block font-semibold text-emerald-900 mb-1">
                            Discount (INR)
                          </label>
                          <input
                            id="doc-discount"
                            type="number"
                            min={0}
                            max={liveTotal}
                            value={discountAmount}
                            onChange={(e) => setDiscountAmount(e.target.value)}
                            placeholder="0"
                            className="w-full min-h-[38px] px-3 py-1.5 bg-white border border-emerald-200 rounded-xl font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label htmlFor="doc-paid-now" className="block font-semibold text-emerald-900 mb-1">
                            Amount Received Now (INR)
                          </label>
                          <input
                            id="doc-paid-now"
                            type="number"
                            min={0}
                            value={paidAmountInput}
                            onChange={(e) => setPaidAmountInput(e.target.value)}
                            placeholder={String(netPayable)}
                            className="w-full min-h-[38px] px-3 py-1.5 bg-white border border-emerald-200 rounded-xl font-mono-tabular"
                          />
                        </div>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="pt-2 border-t border-emerald-200/80 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyRx()}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedRx ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {copiedRx ? 'Copied' : 'Copy Rx'}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenPrintRx({
                              ...selectedVisit,
                              chiefComplaints: complaints,
                              clinicalFindings: findings,
                              diagnosis,
                              procedures,
                              prescriptions,
                              advice,
                              consultationFee,
                            })
                          }
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                          Print Rx
                        </button>

                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void saveVisitDraft(false)}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          Save Draft
                        </button>
                      </div>

                      <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                        {selectedVisit.status === 'completed' ||
                        selectedVisit.status === 'billing_pending' ? (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void saveVisitDraft(false)}
                            className="tap-chip w-full sm:w-auto justify-center min-h-[48px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm sm:text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                          >
                            <Check className="w-4 h-4" aria-hidden="true" />
                            {saving ? 'Saving...' : 'Save Examination Changes'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleCompleteAndCollect()}
                            className="tap-chip w-full sm:w-auto justify-center min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm sm:text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                          >
                            <IndianRupee className="w-4 h-4" aria-hidden="true" />
                            {saving
                              ? 'Saving...'
                              : `Finish & Collect ${formatInr(collectedAmountNum)}`}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void saveVisitDraft(true)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                      >
                        Or send bill to reception desk instead
                      </button>
                    </div>
                  </div>
                </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {mainTab === 'patients' && (
        <PatientDirectoryTab
          patients={deptPatients}
          visits={visits}
          appointments={appointments}
          lockedDepartment={dept}
          receiptGenerationEnabled={receiptGenerationEnabled}
          departmentFees={departmentFees}
          onFetchPatientHistory={onFetchPatientHistory}
          onUpdatePatient={onUpdatePatient}
          onDeletePatient={onDeletePatient}
          onOpenPrintRx={onOpenPrintRx}
          onOpenPrintReceipt={receiptGenerationEnabled ? onOpenPrintReceipt : undefined}
          onEditVisitExamination={(visit) => {
            setEditingPastVisit(visit);
            setSelectedVisitId(visit.id);
            goToPage('consult');
          }}
        />
      )}

      {mainTab === 'schedule' && (
        <AppointmentsTab
          staffList={staffList}
          patients={deptPatients}
          appointments={appointments}
          visits={visits}
          restrictedDoctorCode={staff.code}
          onBookAppointment={onBookAppointment}
          onCheckInAppointment={onCheckInAppointment}
          onCancelAppointment={onCancelAppointment}
        />
      )}

      {/* Patient History & Receipts Quick Modal */}
      {showHistoryModal && selectedVisit && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Patient Clinical History and Receipts"
        >
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-2xl w-full max-h-[85dvh] flex flex-col overflow-hidden animate-sheet-up">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {selectedVisit.patient.fullName} · {isDental ? 'Dental' : 'Skin'} Records & Receipts
                </h3>
                <p className="text-xs text-slate-500">
                  {patientHistoryVisits.length} {isDental ? 'Dental' : 'Skin'} visits ·{' '}
                  {patientHistoryInvoices.length} receipts
                </p>
              </div>
              <button
                type="button"
                aria-label="Close history modal"
                onClick={() => setShowHistoryModal(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              {patientHistoryVisits.map((hv) => {
                const inv = patientHistoryInvoices.find((i) => i.visitId === hv.id);
                return (
                  <div key={hv.id} className="border border-slate-200 rounded-xl p-3.5 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900">
                      <span className="font-mono-tabular">
                        {hv.visitDate} · {formatToken(hv.department, hv.tokenNumber)} ·{' '}
                        {getDoctorShortName(hv.doctorCode)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {hv.id !== selectedVisit.id && (hv.prescriptions?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => applyPastPrescription(hv, true)}
                            className="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title={`Copy ${hv.prescriptions.length} medicine(s) into current prescription`}
                          >
                            <Copy className="w-3 h-3" aria-hidden="true" />
                            Use Rx
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPrintRx({ ...hv, patient: selectedVisit.patient })
                          }
                          className="px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3 h-3" aria-hidden="true" />
                          Rx
                        </button>
                        {receiptGenerationEnabled && onOpenPrintReceipt && inv && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPrintReceipt({ ...hv, patient: selectedVisit.patient }, inv)
                            }
                            className="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Receipt className="w-3 h-3" aria-hidden="true" />
                            Receipt
                          </button>
                        )}
                      </div>
                    </div>
                    {hv.diagnosis.length > 0 && (
                      <div>
                        <strong>Diagnosis:</strong> {hv.diagnosis.join(', ')}
                      </div>
                    )}
                    {(hv.prescriptions?.length ?? 0) > 0 && (
                      <div className="text-slate-600">
                        <strong>Rx:</strong>{' '}
                        {hv.prescriptions.map((rx) => rx.medicine).join(', ')}
                      </div>
                    )}
                    {(hv.clinicalFindings?.odontogramSummary?.length ?? 0) > 0 && (
                      <div className="text-indigo-900 bg-indigo-50/70 rounded-lg p-2">
                        {hv.clinicalFindings.odontogramSummary?.join(' · ')}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Reject Waiting Patient Modal */}
      {rejectTarget && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Reject waiting patient"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 animate-modal-pop text-xs">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">Reject Waiting Patient?</h3>
              <button
                type="button"
                aria-label="Close reject dialog"
                onClick={() => {
                  if (!reviewBusy) setRejectTarget(null);
                }}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <p className="text-slate-600">
              Token{' '}
              <strong className="font-mono-tabular text-slate-900">
                {formatToken(rejectTarget.department, rejectTarget.tokenNumber)}
              </strong>{' '}
              ({rejectTarget.patient.fullName}) will be rejected and removed from the waiting list.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                disabled={reviewBusy}
                className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 font-semibold text-slate-800 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleRejectPatient()}
                disabled={reviewBusy}
                className="flex-1 min-h-[42px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold cursor-pointer"
              >
                {reviewBusy ? 'Rejecting...' : 'Reject Patient'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cross-Department Referral Modal */}
      {showReferModal && selectedVisit && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Cross-Department Referral"
        >
          <form
            onSubmit={(e) => void handleRefer(e)}
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 space-y-4 animate-modal-pop text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Refer {selectedVisit.patient.fullName}
              </h3>
              <button
                type="button"
                aria-label="Close referral modal"
                onClick={() => setShowReferModal(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div>
              <label htmlFor="ref-doc" className="block font-medium text-slate-700 mb-1">
                Specialist Doctor
              </label>
              <select
                id="ref-doc"
                value={referTargetDoc}
                onChange={(e) => setReferTargetDoc(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl bg-white"
              >
                {otherDeptDoctors.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ref-reason" className="block font-medium text-slate-700 mb-1">
                Clinical Reason
              </label>
              <input
                id="ref-reason"
                type="text"
                value={referReason}
                onChange={(e) => setReferReason(e.target.value)}
                placeholder="e.g. Oral mucosal ulcer evaluation"
                className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl"
              />
            </div>
            <button
              type="submit"
              disabled={referring}
              className="w-full min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
            >
              {referring ? 'Referring...' : 'Send Cross-Department Token'}
            </button>
          </form>
        </div>
      )}

      {/* AI Patient Care Sheet Modal (Neon AI Gateway) */}
      {careSheetModal.open && (
        <div
          className="animate-backdrop-in fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="AI Patient Aftercare Sheet"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 space-y-4 animate-modal-pop text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 inline-flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-700" aria-hidden="true" />
                Patient Aftercare Sheet
              </h3>
              <button
                type="button"
                aria-label="Close AI Care Sheet"
                onClick={() => setCareSheetModal({ open: false, loading: false })}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            {careSheetModal.loading ? (
              <p className="text-slate-600 py-4">Drafting tailored patient instructions...</p>
            ) : careSheetModal.ok && careSheetModal.careSheet ? (
              <div className="space-y-3">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                  {careSheetModal.careSheet}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAdvice(careSheetModal.careSheet ?? '');
                    setCareSheetModal({ open: false, loading: false });
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                >
                  Copy Into Prescription Advice
                </button>
              </div>
            ) : (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2 text-amber-900">
                <p className="font-semibold">Neon AI Gateway Status</p>
                <p>{careSheetModal.error || 'AI Gateway credits required to enable models.'}</p>
              </div>
            )}
          </div>
        </div>
      )}
      <CustomTemplateModal
        open={showCustomTemplateModal}
        onClose={() => setShowCustomTemplateModal(false)}
        department={dept}
        doctorCode={staff.code}
        existingTemplates={localTemplates}
        staffFetch={
          staffFetch ??
          ((input, init = {}) => {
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
              // Ignore storage errors
            }
            if (init.body && !headers.has('Content-Type')) {
              headers.set('Content-Type', 'application/json');
            }
            return fetch(input, { ...init, headers });
          })
        }
        onTemplateCreated={(tpl) =>
          setLocalTemplates((prev) => [...prev, tpl])
        }
        onTemplateDeleted={(id) =>
          setLocalTemplates((prev) => prev.filter((t) => t.id !== id))
        }
      />
    </div>
  );
}
