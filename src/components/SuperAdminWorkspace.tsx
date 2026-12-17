import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Database,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Trash2,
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
    payload: { newPin?: string; defaultFee?: number; isActive?: boolean },
  ) => Promise<void>;
  onUpdatePatient: (
    id: number,
    payload: {
      phone?: string;
      address?: string;
      city?: string;
      allergies?: string;
      medicalHistory?: string;
    },
  ) => Promise<PatientRecord>;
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

  // UPI payment settings
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('Chaudhari Skin & Dental Care Clinic');
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiFeedback, setUpiFeedback] = useState('');
  const [upiError, setUpiError] = useState('');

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
          settings?: { upiId?: string; payeeName?: string };
        };
        setUpiId(data.settings?.upiId ?? '');
        setPayeeName(data.settings?.payeeName || 'Chaudhari Skin & Dental Care Clinic');
      }
    } finally {
      setLoadingSettings(false);
    }
  };

  useEffect(() => {
    void loadSettings();
  }, [staffToken]);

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
        body: JSON.stringify({ upiId: upiId.trim(), payeeName: payeeName.trim() }),
      });
      const data = (await res.json()) as {
        settings?: { upiId?: string; payeeName?: string };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not save UPI settings');
      setUpiId(data.settings?.upiId ?? '');
      setPayeeName(data.settings?.payeeName || 'Chaudhari Skin & Dental Care Clinic');
      setUpiFeedback('UPI payment details saved. Payment QR codes will use this UPI ID.');
    } catch (err) {
      setUpiError(err instanceof Error ? err.message : 'Could not save UPI settings');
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
      setFeedback('Added 1-tap clinical template.');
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
                    Payee Name (shown in UPI app)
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
                  {savingUpi ? 'Saving...' : 'Save UPI Settings'}
                </button>
                {loadingSettings && (
                  <span className="text-xs text-slate-500">Loading saved settings...</span>
                )}
              </div>
            </form>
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
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {member.name}
                    </div>
                    <div className="text-xs text-slate-500">{member.credentials}</div>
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
                      <div className="font-semibold text-slate-900">{member.name}</div>
                      <div className="text-slate-500">{member.credentials}</div>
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
            <h2 className="text-base font-bold text-slate-900">1-Tap Clinical Templates</h2>
            <p className="text-xs text-slate-500">
              Instant chips across Skin & Dental consultation desks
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
          onOpenPrintRx={onOpenPrintRx}
          onOpenPrintReceipt={onOpenPrintReceipt}
        />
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
