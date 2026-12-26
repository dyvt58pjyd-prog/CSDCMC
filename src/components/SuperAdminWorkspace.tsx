import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Database,
  Download,
  History,
  Link2,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Tv,
  UserCog,
  Users,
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
import { formatInr, getDoctorShortName } from '../utils/clinicLogic.ts';
import type { AdminPage } from '../utils/clinicRoutes.ts';
import { PatientDirectoryTab } from './PatientDirectoryTab.tsx';

interface NeonServicesHealthPayload {
  branch?: string;
  postgres?: { status?: string; pooled?: boolean; error?: string };
  auth?: { configured?: boolean; baseUrl?: string };
  realtime?: { configured?: boolean; url?: string };
  functions?: {
    status?: string;
    helloResponse?: string;
    clinicPulse?: {
      metrics?: {
        registeredPatients?: number;
        todayVisits?: number;
        activeIntercomAlerts?: number;
      };
    };
    error?: string;
  };
  aiGateway?: {
    status?: string;
    catalogCount?: number;
    enabledCount?: number;
    recoveryUrl?: string | null;
    error?: string;
  };
}

interface ClinicBackupMeta {
  id: number;
  backupDate: string;
  sizeBytes: number;
  tableCounts: Record<string, number>;
  createdAt: string;
}

interface AuditLogRow {
  id: number;
  staffCode: string;
  staffName: string;
  staffRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: string;
}

function formatIstDateTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

interface SuperAdminWorkspaceProps {
  staffToken: string;
  staffList: StaffProfile[];
  patients: PatientRecord[];
  templates: ClinicalTemplate[];
  visits: VisitRecord[];
  invoices: InvoiceRecord[];
  appointments?: AppointmentRecord[];
  activePage?: AdminPage;
  onNavigatePage?: (page: AdminPage) => void;
  onUpdateStaff: (
    code: string,
    payload: { newPin?: string; defaultFee?: number; isActive?: boolean; photoUrl?: string },
  ) => Promise<void>;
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
  onFetchPatientHistory: (patientId: number) => Promise<{
    visits: Omit<VisitRecord, 'patient'>[];
    invoices: InvoiceRecord[];
  }>;
  onCreateTemplate: (payload: {
    department: Department;
    category: 'complaint' | 'diagnosis' | 'procedure' | 'rx_bundle';
    title: string;
    defaultFee?: number;
  }) => Promise<void>;
  onDeleteTemplate: (id: number) => Promise<void>;
  onOpenPrintRx: (visit: VisitRecord) => void;
  onOpenPrintReceipt: (visit: VisitRecord, invoice: InvoiceRecord) => void;
}

export function SuperAdminWorkspace({
  staffToken,
  staffList,
  patients,
  templates,
  visits,
  invoices,
  appointments = [],
  activePage,
  onNavigatePage,
  onUpdateStaff,
  onUpdatePatient,
  onDeletePatient,
  onFetchPatientHistory,
  onCreateTemplate,
  onDeleteTemplate,
  onOpenPrintRx,
  onOpenPrintReceipt,
}: SuperAdminWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'staff' | 'templates' | 'patients'>(
    () => activePage ?? 'overview',
  );

  useEffect(() => {
    if (activePage) {
      setActiveTab(activePage);
    }
  }, [activePage]);

  const selectTab = useCallback(
    (tab: AdminPage) => {
      setActiveTab(tab);
      onNavigatePage?.(tab);
    },
    [onNavigatePage],
  );
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  const [pinEdits, setPinEdits] = useState<Record<string, string>>({});
  const [feeEdits, setFeeEdits] = useState<Record<string, string>>({});

  // Neon Services Live Health
  const [neonHealth, setNeonHealth] = useState<NeonServicesHealthPayload | null>(null);
  const [loadingHealth, setLoadingHealth] = useState(false);

  // UPI payment settings + TV display ticker settings
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('Chaudhari Skin & Dental Care Clinic');
  const [doctorUpiMap, setDoctorUpiMap] = useState<
    Record<string, { upiId: string; payeeName?: string }>
  >({});
  const [tvNotice, setTvNotice] = useState('');
  const [tvNoticeMarathi, setTvNoticeMarathi] = useState('');
  const [receiptGenerationEnabled, setReceiptGenerationEnabled] = useState(false);
  const [skinConsultationFee, setSkinConsultationFee] = useState('400');
  const [dentalConsultationFee, setDentalConsultationFee] = useState('300');
  const [whatsappAutoSend, setWhatsappAutoSend] = useState(true);
  const [whatsappPhoneNumberId, setWhatsappPhoneNumberId] = useState('');
  const [whatsappCountryCode, setWhatsappCountryCode] = useState('91');
  const [whatsappAccessToken, setWhatsappAccessToken] = useState('');
  const [whatsappConfigured, setWhatsappConfigured] = useState(false);
  const [whatsappSource, setWhatsappSource] = useState<'env' | 'settings' | 'none'>('none');
  const [whatsappTokenSet, setWhatsappTokenSet] = useState(false);
  const [whatsappLogs, setWhatsappLogs] = useState<
    Array<{
      id: number;
      patientName: string;
      phone: string;
      docType: 'bill' | 'rx';
      fileName: string;
      status: 'sent' | 'failed' | 'not_configured';
      errorMessage: string;
      createdAt: string;
    }>
  >([]);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiFeedback, setUpiFeedback] = useState('');
  const [upiError, setUpiError] = useState('');
  const [copiedLink, setCopiedLink] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');

  // Daily backups + audit log
  const [backups, setBackups] = useState<ClinicBackupMeta[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [runningBackup, setRunningBackup] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState('');
  const [backupError, setBackupError] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState('');

  // Add clinical template
  const [tplDept, setTplDept] = useState<Department>('skin');
  const [tplCategory, setTplCategory] = useState<'complaint' | 'diagnosis' | 'procedure'>('procedure');
  const [tplTitle, setTplTitle] = useState('');
  const [tplFee, setTplFee] = useState('500');
  const [addingTpl, setAddingTpl] = useState(false);

  const loadNeonHealth = async () => {
    if (!staffToken) return;
    setLoadingHealth(true);
    try {
      const res = await fetch('/api/neon/services-status', {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      if (res.ok) {
        setNeonHealth((await res.json()) as NeonServicesHealthPayload);
      }
    } finally {
      setLoadingHealth(false);
    }
  };

  useEffect(() => {
    void loadNeonHealth();
  }, [staffToken]);

  const loadSettings = async () => {
    if (!staffToken) return;
    setLoadingSettings(true);
    try {
      const res = await fetch('/api/settings', {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          settings?: {
            upiId?: string;
            payeeName?: string;
            doctorUpiMap?: Record<string, { upiId: string; payeeName?: string }>;
            tvNotice?: string;
            tvNoticeMarathi?: string;
            whatsappAutoSend?: boolean;
            whatsappPhoneNumberId?: string;
            whatsappCountryCode?: string;
            whatsappAccessTokenSet?: boolean;
            whatsappConfigured?: boolean;
            whatsappSource?: 'env' | 'settings' | 'none';
            receiptGenerationEnabled?: boolean;
            skinConsultationFee?: number;
            dentalConsultationFee?: number;
          };
        };
        setUpiId(data.settings?.upiId ?? '');
        setPayeeName(data.settings?.payeeName || 'Chaudhari Skin & Dental Care Clinic');
        setDoctorUpiMap(data.settings?.doctorUpiMap ?? {});
        setTvNotice(data.settings?.tvNotice ?? '');
        setTvNoticeMarathi(data.settings?.tvNoticeMarathi ?? '');
        setWhatsappAutoSend(data.settings?.whatsappAutoSend !== false);
        setWhatsappPhoneNumberId(data.settings?.whatsappPhoneNumberId ?? '');
        setWhatsappCountryCode(data.settings?.whatsappCountryCode || '91');
        setWhatsappTokenSet(Boolean(data.settings?.whatsappAccessTokenSet));
        setWhatsappConfigured(Boolean(data.settings?.whatsappConfigured));
        setWhatsappSource(data.settings?.whatsappSource ?? 'none');
        setReceiptGenerationEnabled(Boolean(data.settings?.receiptGenerationEnabled));
        setSkinConsultationFee(String(data.settings?.skinConsultationFee ?? 400));
        setDentalConsultationFee(String(data.settings?.dentalConsultationFee ?? 300));
      }
    } finally {
      setLoadingSettings(false);
    }
  };

  const loadBackups = async () => {
    if (!staffToken) return;
    setLoadingBackups(true);
    setBackupError('');
    try {
      const res = await fetch('/api/admin/backups', {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      const data = (await res.json()) as { backups?: ClinicBackupMeta[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not load backups');
      setBackups(data.backups ?? []);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not load backups');
    } finally {
      setLoadingBackups(false);
    }
  };

  const loadAuditLogs = async () => {
    if (!staffToken) return;
    setLoadingAudit(true);
    setAuditError('');
    try {
      const res = await fetch('/api/audit-logs?limit=100', {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      const data = (await res.json()) as { logs?: AuditLogRow[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not load audit log');
      setAuditLogs(data.logs ?? []);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Could not load audit log');
    } finally {
      setLoadingAudit(false);
    }
  };

  const loadWhatsAppLogs = async () => {
    if (!staffToken) return;
    try {
      const res = await fetch('/api/whatsapp/logs?limit=25', {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { logs?: typeof whatsappLogs };
        setWhatsappLogs(data.logs ?? []);
      }
    } catch {
      // Ignore silent log fetch failure
    }
  };

  useEffect(() => {
    void loadSettings();
    void loadBackups();
    void loadAuditLogs();
    void loadWhatsAppLogs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staffToken]);

  const handleRunBackup = async () => {
    if (runningBackup) return;
    setRunningBackup(true);
    setBackupError('');
    setBackupFeedback('');
    try {
      const res = await fetch('/api/admin/backups/run', {
        method: 'POST',
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      const data = (await res.json()) as { backup?: ClinicBackupMeta; error?: string };
      if (!res.ok || !data.backup) throw new Error(data.error || 'Backup failed');
      setBackupFeedback(
        `Backup saved for ${data.backup.backupDate} (${Math.round(data.backup.sizeBytes / 1024)} KB).`,
      );
      await loadBackups();
      await loadAuditLogs();
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setRunningBackup(false);
    }
  };

  const handleDownloadBackup = async (date: string) => {
    setBackupError('');
    try {
      const res = await fetch(`/api/admin/backups/${date}/download`, {
        headers: { Authorization: `Bearer ${staffToken}` },
      });
      if (!res.ok) throw new Error('Could not download backup');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `csdcmc-backup-${date}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not download backup');
    }
  };

  const copyClinicLink = async (path: string) => {
    try {
      const url = `${window.location.origin}${path}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(path);
      window.setTimeout(() => setCopiedLink(''), 3000);
    } catch {
      setUpiError('Could not copy link. Please copy it from the browser address bar.');
    }
  };

  const handleSaveUpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingUpi) return;
    setSavingUpi(true);
    setUpiError('');
    setUpiFeedback('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${staffToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          upiId: upiId.trim(),
          payeeName: payeeName.trim(),
          doctorUpiMap,
          tvNotice: tvNotice.trim(),
          tvNoticeMarathi: tvNoticeMarathi.trim(),
          whatsappAutoSend,
          whatsappPhoneNumberId: whatsappPhoneNumberId.trim(),
          whatsappCountryCode: whatsappCountryCode.trim() || '91',
          ...(whatsappAccessToken.trim() ? { whatsappAccessToken: whatsappAccessToken.trim() } : {}),
          receiptGenerationEnabled,
          skinConsultationFee: Math.max(0, Math.round(Number(skinConsultationFee) || 0)),
          dentalConsultationFee: Math.max(0, Math.round(Number(dentalConsultationFee) || 0)),
        }),
      });
      const data = (await res.json()) as {
        settings?: {
          upiId?: string;
          payeeName?: string;
          doctorUpiMap?: Record<string, { upiId: string; payeeName?: string }>;
          tvNotice?: string;
          tvNoticeMarathi?: string;
          whatsappAutoSend?: boolean;
          whatsappPhoneNumberId?: string;
          whatsappCountryCode?: string;
          whatsappAccessTokenSet?: boolean;
          whatsappConfigured?: boolean;
          whatsappSource?: 'env' | 'settings' | 'none';
          receiptGenerationEnabled?: boolean;
          skinConsultationFee?: number;
          dentalConsultationFee?: number;
        };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not save settings');
      setUpiId(data.settings?.upiId ?? '');
      setPayeeName(data.settings?.payeeName || 'Chaudhari Skin & Dental Care Clinic');
      setDoctorUpiMap(data.settings?.doctorUpiMap ?? {});
      setTvNotice(data.settings?.tvNotice ?? '');
      setTvNoticeMarathi(data.settings?.tvNoticeMarathi ?? '');
      setWhatsappAutoSend(data.settings?.whatsappAutoSend !== false);
      setWhatsappPhoneNumberId(data.settings?.whatsappPhoneNumberId ?? '');
      setWhatsappCountryCode(data.settings?.whatsappCountryCode || '91');
      setWhatsappTokenSet(Boolean(data.settings?.whatsappAccessTokenSet));
      setWhatsappConfigured(Boolean(data.settings?.whatsappConfigured));
      setWhatsappSource(data.settings?.whatsappSource ?? 'none');
      setReceiptGenerationEnabled(Boolean(data.settings?.receiptGenerationEnabled));
      setSkinConsultationFee(String(data.settings?.skinConsultationFee ?? 400));
      setDentalConsultationFee(String(data.settings?.dentalConsultationFee ?? 300));
      setWhatsappAccessToken('');
      setUpiFeedback('Settings saved. UPI QR, TV ticker, and WhatsApp auto-send updated.');
      void loadAuditLogs();
      void loadWhatsAppLogs();
    } catch (err) {
      setUpiError(err instanceof Error ? err.message : 'Could not save settings');
    } finally {
      setSavingUpi(false);
    }
  };

  const metrics = useMemo(() => {
    const paidInvoices = invoices.filter((i) => i.status === 'paid');
    const totalRevenue = paidInvoices.reduce((acc, i) => acc + i.paidAmount, 0);
    const skinRevenue = paidInvoices
      .filter((i) => i.department === 'skin')
      .reduce((acc, i) => acc + i.paidAmount, 0);
    const dentalRevenue = paidInvoices
      .filter((i) => i.department === 'dental')
      .reduce((acc, i) => acc + i.paidAmount, 0);
    const pendingTotal = invoices
      .filter((i) => i.status !== 'paid')
      .reduce((acc, i) => acc + (i.total - i.paidAmount), 0);

    return {
      totalRevenue,
      skinRevenue,
      dentalRevenue,
      pendingTotal,
      skinVisits: visits.filter((v) => v.department === 'skin').length,
      dentalVisits: visits.filter((v) => v.department === 'dental').length,
    };
  }, [invoices, visits]);

  const handleStaffPhotoUpload = async (
    member: StaffProfile,
    file: File | undefined,
  ) => {
    if (!file) return;
    setSavingCode(member.code);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        const reader = new FileReader();
        reader.onload = () => {
          img.onload = () => {
            const size = 240;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              reject(new Error('Canvas unsupported'));
              return;
            }
            const minDim = Math.min(img.width, img.height);
            const sx = (img.width - minDim) / 2;
            const sy = (img.height - minDim) / 2;
            ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
            resolve(canvas.toDataURL('image/jpeg', 0.85));
          };
          img.onerror = () => reject(new Error('Invalid image file'));
          img.src = String(reader.result);
        };
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.readAsDataURL(file);
      });
      await onUpdateStaff(member.code, { photoUrl: dataUrl });
    } finally {
      setSavingCode(null);
    }
  };

  const handleSaveStaff = async (member: StaffProfile) => {
    setSavingCode(member.code);
    setFeedback('');
    try {
      const newPin = pinEdits[member.code]?.trim();
      const rawFee = feeEdits[member.code];
      const defaultFee = rawFee !== undefined ? Number(rawFee) : member.defaultFee;
      await onUpdateStaff(member.code, {
        ...(newPin ? { newPin } : {}),
        ...(Number.isFinite(defaultFee) ? { defaultFee } : {}),
      });
      setPinEdits((prev) => ({ ...prev, [member.code]: '' }));
      setFeedback(`Updated settings for ${member.name}.`);
    } finally {
      setSavingCode(null);
    }
  };

  const handleAddTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplTitle.trim() || addingTpl) return;
    setAddingTpl(true);
    setFeedback('');
    try {
      await onCreateTemplate({
        department: tplDept,
        category: tplCategory,
        title: tplTitle.trim(),
        defaultFee: tplCategory === 'procedure' ? Number(tplFee) || 0 : 0,
      });
      setTplTitle('');
      setFeedback('Added clinical template.');
    } finally {
      setAddingTpl(false);
    }
  };

  return (
    <div className="space-y-5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:pb-6 animate-panel-enter">
      {/* Desktop Header Bar */}
      <div className="hidden lg:flex items-center justify-between gap-4">
        <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1">
          {(
            [
              { id: 'overview', label: 'Clinic Analytics & Neon Cloud' },
              { id: 'staff', label: 'Doctors & PIN Access' },
              { id: 'templates', label: 'Clinical Templates' },
              { id: 'patients', label: `Patient Records (${patients.length})` },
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
      </div>

      {feedback && (
        <div className="px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{feedback}</span>
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="space-y-5">
          {/* KPI Grid */}
          <section className="stagger-children grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="card-hover bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Collected Revenue</div>
              <div className="text-2xl font-extrabold font-mono-tabular text-slate-900 mt-1">
                {formatInr(metrics.totalRevenue)}
              </div>
              <div className="text-xs text-emerald-700 mt-1 font-medium">
                Skin {formatInr(metrics.skinRevenue)} · Dental {formatInr(metrics.dentalRevenue)}
              </div>
            </div>

            <div className="card-hover bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-medium text-slate-500">Today&apos;s Patient Visits</div>
              <div className="text-2xl font-extrabold font-mono-tabular text-slate-900 mt-1">
                {visits.length}
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Skin: {metrics.skinVisits} · Dental: {metrics.dentalVisits}
              </div>
            </div>

            <div className="card-hover bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-medium text-slate-500">Pending Collections</div>
              <div className="text-2xl font-extrabold font-mono-tabular text-amber-700 mt-1">
                {formatInr(metrics.pendingTotal)}
              </div>
              <div className="text-xs text-slate-600 mt-1">Across unpaid clinic invoices</div>
            </div>

            <div className="card-hover bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs font-medium text-slate-500">Registered Patients</div>
              <div className="text-2xl font-extrabold font-mono-tabular text-slate-900 mt-1">
                {patients.length}
              </div>
              <div className="text-xs text-slate-600 mt-1">Unified Khamgaon OPD directory</div>
            </div>
          </section>

          {/* UPI Payment Settings */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-teal-300 flex items-center justify-center">
                <QrCode className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">UPI Payment Settings</h2>
                <p className="text-xs text-slate-500">
                  This UPI ID is used to generate payment QR codes at the reception and on receipts.
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleSaveUpi(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="upi-id" className="block font-medium text-slate-700 mb-1">
                    Clinic UPI ID
                  </label>
                  <input
                    id="upi-id"
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="clinicname@upi"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Example: chaudhariclinic@okaxis. Leave empty to hide payment QR codes.
                  </p>
                </div>
                <div>
                  <label htmlFor="upi-payee" className="block font-medium text-slate-700 mb-1">
                    Default Payee Name (shown in UPI app)
                  </label>
                  <input
                    id="upi-payee"
                    type="text"
                    value={payeeName}
                    onChange={(e) => setPayeeName(e.target.value)}
                    maxLength={80}
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              {/* Per-Doctor UPI IDs */}
              <div className="border-t border-slate-100 pt-3 space-y-2.5 text-xs">
                <div>
                  <div className="font-bold text-slate-900">
                    Separate UPI ID per Doctor
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Each doctor&apos;s QR code will send money directly to their own UPI ID. If left blank, the default clinic UPI ID above is used.
                  </p>
                </div>
                <div className="space-y-2">
                  {staffList
                    .filter((s) => s.role === 'doctor')
                    .map((doc) => {
                      const entry = doctorUpiMap[doc.code] ?? { upiId: '', payeeName: '' };
                      return (
                        <div
                          key={doc.code}
                          className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center rounded-xl border border-slate-200 bg-slate-50/70 p-2.5"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{doc.name}</div>
                            <div className="text-[10px] uppercase text-slate-500">
                              {doc.department || 'doctor'}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={entry.upiId}
                            onChange={(e) =>
                              setDoctorUpiMap((prev) => ({
                                ...prev,
                                [doc.code]: {
                                  ...entry,
                                  upiId: e.target.value,
                                },
                              }))
                            }
                            placeholder={`${doc.code}@okaxis`}
                            aria-label={`UPI ID for ${doc.name}`}
                            autoCapitalize="off"
                            autoCorrect="off"
                            spellCheck={false}
                            className="w-full min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 rounded-lg font-mono-tabular"
                          />
                          <input
                            type="text"
                            value={entry.payeeName ?? ''}
                            onChange={(e) =>
                              setDoctorUpiMap((prev) => ({
                                ...prev,
                                [doc.code]: {
                                  ...entry,
                                  payeeName: e.target.value,
                                },
                              }))
                            }
                            placeholder="Payee name (optional)"
                            aria-label={`Payee name for ${doc.name}`}
                            maxLength={80}
                            className="w-full min-h-[38px] px-3 py-1.5 bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
                <div>
                  <label htmlFor="tv-notice-en" className="block font-medium text-slate-700 mb-1">
                    TV Ticker Message (English)
                  </label>
                  <input
                    id="tv-notice-en"
                    type="text"
                    value={tvNotice}
                    onChange={(e) => setTvNotice(e.target.value)}
                    maxLength={300}
                    placeholder="Health tip or clinic notice for the TV"
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="tv-notice-mr" className="block font-medium text-slate-700 mb-1">
                    TV Ticker Message (Marathi)
                  </label>
                  <input
                    id="tv-notice-mr"
                    type="text"
                    value={tvNoticeMarathi}
                    onChange={(e) => setTvNoticeMarathi(e.target.value)}
                    maxLength={300}
                    placeholder="टीव्हीसाठी मराठी संदेश"
                    className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Leave empty to use the default welcome message on the TV.
                  </p>
                </div>
              </div>

              {/* Department Consultation Fees */}
              <div className="pt-4 mt-2 border-t border-slate-200 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    Department Consultation Fees (Separate per Department)
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Default consultation fee charged at check-in, appointments, and past entries for each department (Follow-ups automatically apply 50%).
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="skin-consult-fee" className="block font-medium text-slate-700 mb-1">
                      Skin &amp; Cosmetology Consultation Fee (₹)
                    </label>
                    <input
                      id="skin-consult-fee"
                      type="number"
                      min={0}
                      value={skinConsultationFee}
                      onChange={(e) => setSkinConsultationFee(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                    />
                  </div>
                  <div>
                    <label htmlFor="dental-consult-fee" className="block font-medium text-slate-700 mb-1">
                      Dental Consultation Fee (₹)
                    </label>
                    <input
                      id="dental-consult-fee"
                      type="number"
                      min={0}
                      value={dentalConsultationFee}
                      onChange={(e) => setDentalConsultationFee(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border border-slate-200 rounded-xl font-mono-tabular"
                    />
                  </div>
                </div>
              </div>

              {/* Receipt Generation Setting */}
              <div className="pt-4 mt-2 border-t border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xs font-bold text-slate-900">
                      Receipt Generation (Bills &amp; Past Entry Receipts)
                    </h4>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Disabled by default. Enable this to allow printing receipts and creating paid receipts on past entries across Reception, Doctor, and Patient Directory.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={receiptGenerationEnabled}
                      onChange={(e) => setReceiptGenerationEnabled(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                        receiptGenerationEnabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {receiptGenerationEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </label>
                </div>
              </div>

              {/* WhatsApp Business Cloud API (Auto-send Bill PDF + Prescription PDF) */}
              <div className="pt-4 mt-2 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">
                      WhatsApp Auto-Send (Bill PDF + Prescription PDF)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Direct WhatsApp Sharing enabled — no Meta Business API required.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Direct Share Active
                  </span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Click <strong>Share on WhatsApp</strong> on any Receipt, Prescription (Rx), Appointment, or Follow-Up. The patient&apos;s mobile number is picked automatically from their record and opened directly in WhatsApp with the full formatted message.
                </p>
              </div>

              {upiFeedback && (
                <div className="px-3 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800">
                  {upiFeedback}
                </div>
              )}
              {upiError && (
                <div className="px-3 py-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
                  {upiError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={savingUpi || loadingSettings}
                  className="tap-chip min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer"
                >
                  {savingUpi ? 'Saving...' : 'Save Settings'}
                </button>
                {loadingSettings && (
                  <span className="text-xs text-slate-500">Loading saved settings...</span>
                )}
              </div>
            </form>
          </section>

          {/* TV Display + Online Booking Links */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-slate-900 text-amber-300 flex items-center justify-center">
                <Tv className="w-4 h-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">TV Display &amp; Online Booking Links</h2>
                <p className="text-xs text-slate-500">
                  Open the TV link on the waiting-room TV. Share the booking link with patients.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  Waiting-Room TV Display
                </div>
                <code className="block px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono-tabular text-slate-700 break-all">
                  {typeof window !== 'undefined' ? `${window.location.origin}/display` : '/display'}
                </code>
                <button
                  type="button"
                  onClick={() => void copyClinicLink('/display')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {copiedLink === '/display' ? 'Copied!' : 'Copy TV Link'}
                </button>
              </div>
              <div className="border border-slate-200 rounded-xl p-3.5 space-y-2">
                <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  Online Appointment Booking
                </div>
                <code className="block px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono-tabular text-slate-700 break-all">
                  {typeof window !== 'undefined' ? `${window.location.origin}/book` : '/book'}
                </code>
                <button
                  type="button"
                  onClick={() => void copyClinicLink('/book')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  {copiedLink === '/book' ? 'Copied!' : 'Copy Booking Link'}
                </button>
              </div>
            </div>
          </section>

          {/* Daily Automatic Backup */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-teal-300 flex items-center justify-center">
                  <Download className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Daily Automatic Backup</h2>
                  <p className="text-xs text-slate-500">
                    Clinic data is saved automatically every night at 12:00 AM (IST). Last 45 days are kept.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={runningBackup}
                  onClick={() => void handleRunBackup()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningBackup ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {runningBackup ? 'Backing up...' : 'Back Up Now'}
                </button>
                <button
                  type="button"
                  disabled={loadingBackups}
                  onClick={() => void loadBackups()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin' : ''}`} aria-hidden="true" />
                  Refresh
                </button>
              </div>
            </div>

            <div className="text-xs text-slate-600">
              {backups.length > 0
                ? `Last backup: ${backups[0].backupDate} (${Math.max(1, Math.round(backups[0].sizeBytes / 1024))} KB, ${Object.values(backups[0].tableCounts ?? {}).reduce((sum, n) => sum + Number(n || 0), 0)} rows)`
                : 'No backup saved yet. The first automatic backup runs tonight, or click Back Up Now.'}
            </div>

            {backupFeedback && (
              <div className="px-3 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800">
                {backupFeedback}
              </div>
            )}
            {backupError && (
              <div className="px-3 py-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
                {backupError}
              </div>
            )}

            {backups.length > 0 && (
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-64 overflow-y-auto text-xs">
                {backups.map((b) => (
                  <div key={b.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono-tabular font-bold text-slate-900">{b.backupDate}</span>
                      <span className="ml-2 text-slate-500">
                        {Math.max(1, Math.round(b.sizeBytes / 1024))} KB ·{' '}
                        {Object.values(b.tableCounts ?? {}).reduce((sum, n) => sum + Number(n || 0), 0)} rows ·{' '}
                        {formatIstDateTime(b.createdAt)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDownloadBackup(b.backupDate)}
                      className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Audit Log */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-indigo-300 flex items-center justify-center">
                  <History className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">Audit Log — Who Changed What</h2>
                  <p className="text-xs text-slate-500">
                    Every bill, patient, visit, appointment and setting change with staff name and time.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loadingAudit}
                onClick={() => void loadAuditLogs()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingAudit ? 'animate-spin' : ''}`} aria-hidden="true" />
                Refresh
              </button>
            </div>

            {auditError && (
              <div className="px-3 py-2.5 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-700">
                {auditError}
              </div>
            )}

            {auditLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                {loadingAudit ? 'Loading audit log...' : 'No audit entries yet.'}
              </p>
            ) : (
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-96 overflow-y-auto text-xs">
                {auditLogs.map((log) => (
                  <div key={log.id} className="px-3.5 py-2.5 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">
                        {log.summary}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        {log.staffName} ({log.staffRole}) · {log.entityType}
                        {log.entityId ? ` #${log.entityId}` : ''} · {log.action}
                      </div>
                    </div>
                    <span className="font-mono-tabular text-slate-500 shrink-0">
                      {formatIstDateTime(log.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Neon Cloud Services Live Health */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-900 text-teal-300 flex items-center justify-center">
                  <Database className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Neon Cloud Infrastructure ({neonHealth?.branch ?? 'production'})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Postgres, Managed Auth, Live SQL Realtime, Serverless Functions & AI Gateway
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={loadingHealth}
                onClick={() => void loadNeonHealth()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loadingHealth ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Refresh Status
              </button>
            </div>

            <div className="stagger-children grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                              <div className="card-hover p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                  Postgres
                </div>
                <div className="font-mono-tabular font-bold text-slate-900">
                  {neonHealth?.postgres?.status === 'connected' ? 'Connected (Pooled)' : 'Checking...'}
                </div>
              </div>

                              <div className="card-hover p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  Neon Auth
                </div>
                <div className="font-mono-tabular font-bold text-slate-900">
                  {neonHealth?.auth?.configured ? 'Better Auth Ready' : 'Not Configured'}
                </div>
              </div>

                              <div className="card-hover p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-indigo-700" aria-hidden="true" />
                  Neon Realtime
                </div>
                <div className="font-mono-tabular font-bold text-slate-900">
                  {neonHealth?.realtime?.configured ? 'Live SQL Active' : 'Not Configured'}
                </div>
              </div>

                              <div className="card-hover p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700">Serverless Functions</div>
                <div className="font-mono-tabular font-bold text-slate-900">
                  {neonHealth?.functions?.status === 'live'
                    ? `Live (${neonHealth.functions.clinicPulse?.metrics?.todayVisits ?? visits.length} OPD)`
                    : 'Checking...'}
                </div>
              </div>

                              <div className="card-hover p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-semibold text-slate-700">AI Gateway</div>
                <div className="font-mono-tabular font-bold text-slate-900">
                  {neonHealth?.aiGateway?.status === 'ready'
                    ? `Ready (${neonHealth.aiGateway.enabledCount} models)`
                    : neonHealth?.aiGateway?.status === 'credits_required'
                      ? 'Wired (Needs Credits)'
                      : 'Checking...'}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'staff' && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Clinic Staff, Default Fees & PINs
              </h2>
              <p className="text-xs text-slate-500">
                Manage 4-digit PIN credentials and consultation fees
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-teal-700" aria-hidden="true" />
          </div>

          {/* Mobile staff cards */}
          <div className="sm:hidden divide-y divide-slate-100">
            {staffList.map((member) => (
              <div key={member.code} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    {member.photoUrl ? (
                      <img
                        src={member.photoUrl}
                        alt={member.name}
                        className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-bold shrink-0">
                        {member.name.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 truncate">
                        {member.name}
                      </div>
                      <div className="text-xs text-slate-500 truncate">{member.credentials}</div>
                      <label className="inline-block mt-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer">
                        {member.photoUrl ? 'Change Photo' : 'Upload Photo'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            void handleStaffPhotoUpload(member, f);
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 capitalize shrink-0">
                    {member.department}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="text-[11px] font-medium text-slate-500 space-y-1">
                    <span>Consult Fee (INR)</span>
                    <input
                      type="number"
                      min={0}
                      aria-label={`Consultation fee for ${member.name}`}
                      value={feeEdits[member.code] ?? String(member.defaultFee)}
                      onChange={(e) =>
                        setFeeEdits((prev) => ({ ...prev, [member.code]: e.target.value }))
                      }
                      disabled={member.role !== 'doctor'}
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl font-mono-tabular disabled:bg-slate-100"
                    />
                  </label>
                  <label className="text-[11px] font-medium text-slate-500 space-y-1">
                    <span>New PIN (4 digits)</span>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="••••"
                      aria-label={`New PIN for ${member.name}`}
                      value={pinEdits[member.code] ?? ''}
                      onChange={(e) =>
                        setPinEdits((prev) => ({ ...prev, [member.code]: e.target.value }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-xl font-mono-tabular"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  disabled={savingCode === member.code}
                  onClick={() => void handleSaveStaff(member)}
                  className="tap-chip w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingCode === member.code ? 'Saving...' : `Save ${member.name}`}
                </button>
              </div>
            ))}
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="bg-slate-50 text-slate-600 text-left border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4 font-semibold">Staff / Doctor</th>
                  <th className="py-3 px-4 font-semibold">Department</th>
                  <th className="py-3 px-4 font-semibold">Consult Fee (INR)</th>
                  <th className="py-3 px-4 font-semibold">New PIN (4 digits)</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffList.map((member) => (
                  <tr key={member.code}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        {member.photoUrl ? (
                          <img
                            src={member.photoUrl}
                            alt={member.name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center text-xs font-bold shrink-0">
                            {member.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="font-semibold text-slate-900">{member.name}</div>
                          <div className="text-slate-500">{member.credentials}</div>
                          <label className="inline-block mt-1 text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer">
                            {member.photoUrl ? 'Change Photo' : 'Upload Photo'}
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handleStaffPhotoUpload(member, f);
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 capitalize text-slate-700">{member.department}</td>
                    <td className="py-3 px-4">
                      <input
                        type="number"
                        min={0}
                        aria-label={`Consultation fee for ${member.name}`}
                        value={feeEdits[member.code] ?? String(member.defaultFee)}
                        onChange={(e) =>
                          setFeeEdits((prev) => ({ ...prev, [member.code]: e.target.value }))
                        }
                        disabled={member.role !== 'doctor'}
                        className="w-24 min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-tabular disabled:bg-slate-100"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="••••"
                        aria-label={`New PIN for ${member.name}`}
                        value={pinEdits[member.code] ?? ''}
                        onChange={(e) =>
                          setPinEdits((prev) => ({ ...prev, [member.code]: e.target.value }))
                        }
                        className="w-28 min-h-[38px] px-2.5 py-1.5 border border-slate-200 rounded-lg font-mono-tabular"
                      />
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        disabled={savingCode === member.code}
                        onClick={() => void handleSaveStaff(member)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                      >
                        {savingCode === member.code ? 'Saving...' : 'Save'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'templates' && (
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">Clinical Templates</h2>
            <p className="text-xs text-slate-500">
              Saved options for Skin & Dental consultation desks
            </p>
          </div>

          <form
            onSubmit={(e) => void handleAddTemplate(e)}
            className="grid grid-cols-1 sm:grid-cols-5 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs"
          >
            <select
              aria-label="Template department"
              value={tplDept}
              onChange={(e) => setTplDept(e.target.value as Department)}
              className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
            >
              <option value="skin">Skin Section</option>
              <option value="dental">Dental Section</option>
            </select>
            <select
              aria-label="Template category"
              value={tplCategory}
              onChange={(e) =>
                setTplCategory(e.target.value as 'complaint' | 'diagnosis' | 'procedure')
              }
              className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
            >
              <option value="complaint">Chief Complaint</option>
              <option value="diagnosis">Diagnosis</option>
              <option value="procedure">Procedure</option>
            </select>
            <input
              type="text"
              required
              value={tplTitle}
              onChange={(e) => setTplTitle(e.target.value)}
              placeholder="Template title..."
              aria-label="Template title"
              className="sm:col-span-2 min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
            />
            <div className="flex gap-2">
              {tplCategory === 'procedure' && (
                <input
                  type="number"
                  min={0}
                  value={tplFee}
                  onChange={(e) => setTplFee(e.target.value)}
                  placeholder="Fee"
                  aria-label="Procedure fee"
                  className="w-20 min-h-[40px] px-2.5 py-2 bg-white border border-slate-200 rounded-lg font-mono-tabular"
                />
              )}
              <button
                type="submit"
                disabled={addingTpl}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {(['skin', 'dental'] as const).map((dept) => (
              <div key={dept} className="border border-slate-200 rounded-xl p-4 space-y-2.5">
                <div className="font-bold text-slate-900 capitalize">{dept} Templates</div>
                <div className="space-y-1.5 max-h-80 overflow-y-auto">
                  {templates
                    .filter((t) => t.department === dept)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 rounded-lg"
                      >
                        <div>
                          <span className="font-medium text-slate-900">{t.title}</span>
                          <span className="ml-2 text-slate-500 capitalize">
                            ({t.category.replace('_', ' ')})
                          </span>
                          {t.defaultFee > 0 && (
                            <span className="ml-2 font-mono-tabular text-teal-700 font-semibold">
                              {formatInr(t.defaultFee)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Delete template ${t.title}`}
                          onClick={() => void onDeleteTemplate(t.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-4 text-xs text-slate-500 flex flex-wrap gap-3">
            {staffList
              .filter((s) => s.role === 'doctor')
              .map((d) => (
                <span key={d.code}>
                  {getDoctorShortName(d.code)}: {formatInr(d.defaultFee)}
                </span>
              ))}
          </div>
        </section>
      )}

      {activeTab === 'patients' && (
        <PatientDirectoryTab
          patients={patients}
          visits={visits}
          appointments={appointments}
          onFetchPatientHistory={onFetchPatientHistory}
          onUpdatePatient={onUpdatePatient}
          onDeletePatient={onDeletePatient}
          onOpenPrintRx={onOpenPrintRx}
          onOpenPrintReceipt={onOpenPrintReceipt}
        />
      )}

      {activeTab === 'overview' && (
        <section className="rounded-2xl border-2 border-rose-200 bg-rose-50/70 p-5 space-y-3">
          <div>
            <h3 className="text-sm font-extrabold text-rose-900">Danger Zone · Start Fresh (Reset Test Data)</h3>
            <p className="text-xs text-rose-800/85 mt-0.5 leading-relaxed">
              Permanently deletes all patients, visits, invoices, appointments, clinical photos, expenses, and logs so you can start with a clean clinic. <strong>Staff PINs, clinical templates, settings, and clinic profiles are kept intact.</strong>
            </p>
          </div>
          {resetError && (
            <div className="rounded-lg bg-white border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-700">
              {resetError}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={resetConfirm}
              onChange={(e) => {
                setResetConfirm(e.target.value);
                setResetError('');
              }}
              placeholder="Type RESET CLINIC to unlock"
              className="flex-1 min-w-[200px] max-w-xs rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-mono-tabular focus:outline-none focus:border-rose-500"
            />
            <button
              type="button"
              disabled={resetBusy || resetConfirm.trim().toUpperCase() !== 'RESET CLINIC'}
              onClick={async () => {
                if (!window.confirm('Are you 100% sure you want to wipe ALL patient, visit, billing, appointment, and photo data? This cannot be undone.')) {
                  return;
                }
                setResetBusy(true);
                setResetError('');
                try {
                  const res = await fetch('/api/admin/reset-fresh', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${staffToken}`,
                    },
                    body: JSON.stringify({ confirmText: resetConfirm.trim() }),
                  });
                  const data = (await res.json().catch(() => ({}))) as { error?: string };
                  if (!res.ok) throw new Error(data.error || 'Reset failed');
                  // Clear all local workspace caches so every screen opens fresh
                  try {
                    Object.keys(window.localStorage)
                      .filter((k) => k.startsWith('clinic_workspace_cache'))
                      .forEach((k) => window.localStorage.removeItem(k));
                  } catch {
                    // Ignore storage errors
                  }
                  window.location.reload();
                } catch (err) {
                  setResetError(err instanceof Error ? err.message : 'Reset failed');
                } finally {
                  setResetBusy(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
            >
              {resetBusy ? 'Resetting...' : 'Reset Clinic Data'}
            </button>
          </div>
        </section>
      )}

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Admin mobile navigation"
        className="mobile-bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 pt-1.5 grid grid-cols-4 gap-1"
      >
        {(
          [
            { id: 'overview', label: 'Analytics', icon: BarChart3 },
            { id: 'staff', label: 'Staff PINs', icon: UserCog },
            { id: 'templates', label: 'Templates', icon: ClipboardCheck },
            { id: 'patients', label: 'Patients', icon: Users },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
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
    </div>
  );
}
