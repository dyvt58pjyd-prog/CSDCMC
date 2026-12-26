import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  Building2,
  Calendar as CalendarIcon,
  Check,
  IndianRupee,
  LayoutDashboard,
  Lock,
  Menu,
  Plane,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { playClinicChime, unlockClinicAudio } from './services/clinicAudio.ts';
import {
  getBrowserNotificationState,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  type BrowserNotificationState,
} from './services/browserNotifications.ts';
import { formatToken } from './utils/clinicLogic.ts';
import type {
  AppointmentRecord,
  ClinicAlertRecord,
  ClinicBootstrapPayload,
  ClinicProfileRecord,
  ClinicalTemplate,
  Department,
  InvoiceRecord,
  PatientRecord,
  StaffProfile,
  VisitRecord,
} from './types/clinic.ts';
import { useClinicRealtime } from './hooks/useClinicRealtime.ts';
import { useNeonRealtimeAlerts } from './hooks/useNeonRealtimeAlerts.ts';
import { ClinicLogo } from './components/ClinicLogo.tsx';
import { StaffLoginGate } from './components/StaffLoginGate.tsx';
import { ClinicProfilesModal } from './components/ClinicProfilesModal.tsx';
import { CertificatesModal } from './components/CertificatesModal.tsx';
import { CustomTemplateModal } from './components/CustomTemplateModal.tsx';
import { DoctorSelfDeskPanel } from './components/DoctorSelfDeskPanel.tsx';
import { PractoCalendar } from './components/PractoCalendar.tsx';
import { PractoDashboard } from './components/PractoDashboard.tsx';
import { PractoSidebar } from './components/PractoSidebar.tsx';
const PatientDirectoryTab = lazy(() =>
  import('./components/PatientDirectoryTab.tsx').then((m) => ({
    default: m.PatientDirectoryTab,
  })),
);
import { ReportsAndExpensesPanel } from './components/ReportsAndExpensesPanel.tsx';
import { CommunicationsPanel } from './components/CommunicationsPanel.tsx';
const DoctorWorkspace = lazy(() =>
  import('./components/DoctorWorkspace.tsx').then((m) => ({ default: m.DoctorWorkspace })),
);
const ReceptionWorkspace = lazy(() =>
  import('./components/ReceptionWorkspace.tsx').then((m) => ({ default: m.ReceptionWorkspace })),
);
const SuperAdminWorkspace = lazy(() =>
  import('./components/SuperAdminWorkspace.tsx').then((m) => ({
    default: m.SuperAdminWorkspace,
  })),
);
const PrintSheetModal = lazy(() =>
  import('./components/PrintSheetModal.tsx').then((m) => ({ default: m.PrintSheetModal })),
);
const TokenDisplayScreen = lazy(() =>
  import('./components/TokenDisplayScreen.tsx').then((m) => ({ default: m.TokenDisplayScreen })),
);
import {
  getDefaultPathForRole,
  resolveClinicRoute,
  type AdminPage,
  type DoctorPage,
  type ReceptionPage,
} from './utils/clinicRoutes.ts';

const STORAGE_TOKEN_KEY = 'clinic_staff_token';
const STORAGE_STAFF_KEY = 'clinic_active_staff';

function getWorkspaceCacheKey(staffCode?: string | null, profileId?: number | null): string {
  return `clinic_workspace_cache_v4_${staffCode || 'anon'}_p${profileId ?? 'default'}`;
}

function readCachedWorkspace(
  staffCode?: string | null,
  profileId?: number | null,
): ClinicBootstrapPayload | null {
  if (!staffCode) return null;
  try {
    const raw = window.localStorage.getItem(getWorkspaceCacheKey(staffCode, profileId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ClinicBootstrapPayload;
    return parsed?.clinic ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedWorkspace(
  staffCode: string | undefined,
  profileId: number | null,
  data: ClinicBootstrapPayload,
): void {
  if (!staffCode) return;
  try {
    window.localStorage.setItem(getWorkspaceCacheKey(staffCode, profileId), JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function readStoredSession(): { token: string; staff: StaffProfile | null } {
  try {
    const token =
      window.localStorage.getItem(STORAGE_TOKEN_KEY) ??
      window.sessionStorage.getItem(STORAGE_TOKEN_KEY) ??
      '';
    const rawStaff =
      window.localStorage.getItem(STORAGE_STAFF_KEY) ??
      window.sessionStorage.getItem(STORAGE_STAFF_KEY);
    if (!token || !rawStaff) return { token: '', staff: null };
    // Keep sessionStorage synced for child attachment/photo panels
    window.sessionStorage.setItem(STORAGE_TOKEN_KEY, token);
    window.sessionStorage.setItem(STORAGE_STAFF_KEY, rawStaff);
    return { token, staff: JSON.parse(rawStaff) as StaffProfile };
  } catch {
    return { token: '', staff: null };
  }
}

export default function App() {
  const initialSession = useMemo(() => readStoredSession(), []);
  const [staffRoster, setStaffRoster] = useState<StaffProfile[]>([]);
  const [clinicLocation, setClinicLocation] = useState('Khamgaon, Maharashtra');
  const [rosterLoading, setRosterLoading] = useState(true);
  const [rosterError, setRosterError] = useState('');

  const [staffToken, setStaffToken] = useState(initialSession.token);
  const [activeStaff, setActiveStaff] = useState<StaffProfile | null>(initialSession.staff);
  const [clinicData, setClinicData] = useState<ClinicBootstrapPayload | null>(() =>
    initialSession.token ? readCachedWorkspace(initialSession.staff?.code) : null,
  );
  const [supportsWs, setSupportsWs] = useState<boolean>(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(
    Boolean(initialSession.token) && !readCachedWorkspace(initialSession.staff?.code),
  );
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/login',
  );

  const [soundMuted, setSoundMuted] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<BrowserNotificationState>(
    () => getBrowserNotificationState(),
  );
  const [printState, setPrintState] = useState<{
    mode: 'rx' | 'receipt';
    visit: VisitRecord;
    invoice?: InvoiceRecord | null;
  } | null>(null);
  const [clinicProfiles, setClinicProfiles] = useState<ClinicProfileRecord[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<number | null>(() => {
    try {
      const raw = window.localStorage.getItem('clinic_active_profile_id');
      return raw ? Number(raw) : null;
    } catch {
      return null;
    }
  });
  const activeProfileIdRef = useRef<number | null>(activeProfileId);
  activeProfileIdRef.current = activeProfileId;
  const [showProfilesModal, setShowProfilesModal] = useState(false);
  const [showCertificatesModal, setShowCertificatesModal] = useState(false);
  const [showDashboardTemplatesModal, setShowDashboardTemplatesModal] = useState(false);
  const [doctorDeskTab, setDoctorDeskTab] = useState<'register' | 'billing' | null>(null);
  const [focusDoctorVisitId, setFocusDoctorVisitId] = useState<number | null>(null);
  const [externalEditVisit, setExternalEditVisit] = useState<VisitRecord | null>(null);
  const [receiptGenerationEnabled, setReceiptGenerationEnabled] = useState(false);
  const [departmentFees, setDepartmentFees] = useState<{ skin: number; dental: number }>({
    skin: 400,
    dental: 300,
  });
  const [practoView, setPractoView] = useState<'dashboard' | 'workspace' | 'calendar' | 'patients' | 'reports' | 'communications'>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('clinic_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const seenAlertIdsRef = useRef<Set<number>>(new Set());
  const seenVisitIdsRef = useRef<Set<number>>(new Set());
  const seenBillingInvoiceIdsRef = useRef<Set<number>>(new Set());
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;
  const activeStaffRef = useRef(activeStaff);
  activeStaffRef.current = activeStaff;

  const loadRoster = useCallback(async () => {
    setRosterLoading(true);
    setRosterError('');
    try {
      const res = await fetch('/api/staff/profiles');
      const data = (await res.json()) as {
        clinic?: { location: string; supportsWs?: boolean };
        staff?: StaffProfile[];
        error?: string;
      };
      if (!res.ok || !data.staff) {
        throw new Error(data.error || 'Unable to connect to clinic server');
      }
      setStaffRoster(data.staff);
      if (data.clinic?.location) {
        setClinicLocation(data.clinic.location);
      }
      if (typeof data.clinic?.supportsWs === 'boolean') {
        setSupportsWs(data.clinic.supportsWs);
      }
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to reach clinic server');
    } finally {
      setRosterLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  useEffect(() => {
    if (!staffToken) {
      setReceiptGenerationEnabled(false);
      return;
    }
    let cancelled = false;
    void fetch('/api/settings', {
      headers: { Authorization: `Bearer ${staffToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: {
        settings?: {
          receiptGenerationEnabled?: boolean;
          skinConsultationFee?: number;
          dentalConsultationFee?: number;
        };
      } | null) => {
        if (!cancelled && data?.settings) {
          setReceiptGenerationEnabled(Boolean(data.settings.receiptGenerationEnabled));
          setDepartmentFees({
            skin: data.settings.skinConsultationFee ?? 400,
            dental: data.settings.dentalConsultationFee ?? 300,
          });
        }
      })
      .catch(() => {
        // Ignore settings load error; keep default false
      });
    return () => {
      cancelled = true;
    };
  }, [staffToken]);

  useEffect(() => {
    if (!staffToken) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch('/api/clinic-profiles', {
          headers: { Authorization: `Bearer ${staffToken}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as { profiles?: ClinicProfileRecord[] };
        if (!cancelled && Array.isArray(data.profiles)) {
          setClinicProfiles(data.profiles);
        }
      } catch {
        // Ignore transient profile load errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [staffToken]);

  const activeClinicProfile = useMemo<ClinicProfileRecord | null>(() => {
    if (clinicProfiles.length === 0) return null;
    return (
      clinicProfiles.find((p) => p.id === activeProfileId) ??
      clinicProfiles.find((p) => p.isDefault) ??
      clinicProfiles[0]
    );
  }, [clinicProfiles, activeProfileId]);

  useEffect(() => {
    if (activeProfileId === null && activeClinicProfile?.id) {
      activeProfileIdRef.current = activeClinicProfile.id;
      setActiveProfileId(activeClinicProfile.id);
      try {
        window.localStorage.setItem('clinic_active_profile_id', String(activeClinicProfile.id));
      } catch {
        // Ignore storage errors
      }
    }
  }, [activeProfileId, activeClinicProfile]);

  const handleSelectClinicProfile = useCallback((profile: ClinicProfileRecord) => {
    activeProfileIdRef.current = profile.id;
    setActiveProfileId(profile.id);
    try {
      window.localStorage.setItem('clinic_active_profile_id', String(profile.id));
    } catch {
      // Ignore storage errors
    }
    const cached = readCachedWorkspace(activeStaffRef.current?.code, profile.id);
    if (cached) {
      setClinicData(cached);
    } else {
      setClinicData((prev) =>
        prev
          ? { ...prev, patients: [], visits: [], invoices: [], appointments: [] }
          : prev,
      );
    }
  }, []);

  const staffFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (staffToken) {
        headers.set('Authorization', `Bearer ${staffToken}`);
      }
      if (activeProfileIdRef.current) {
        headers.set('X-Clinic-Profile-Id', String(activeProfileIdRef.current));
      }
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      return fetch(input, { ...init, headers });
    },
    [staffToken],
  );

  const persistSession = useCallback((token: string, staff: StaffProfile | null) => {
    try {
      if (token && staff) {
        const serialized = JSON.stringify(staff);
        window.localStorage.setItem(STORAGE_TOKEN_KEY, token);
        window.localStorage.setItem(STORAGE_STAFF_KEY, serialized);
        window.sessionStorage.setItem(STORAGE_TOKEN_KEY, token);
        window.sessionStorage.setItem(STORAGE_STAFF_KEY, serialized);
      } else {
        window.localStorage.removeItem(STORAGE_TOKEN_KEY);
        window.localStorage.removeItem(STORAGE_STAFF_KEY);
        window.sessionStorage.removeItem(STORAGE_TOKEN_KEY);
        window.sessionStorage.removeItem(STORAGE_STAFF_KEY);
      }
    } catch {
      // Ignore storage errors in restricted environments
    }
  }, []);

  const navigateToPath = useCallback((nextPath: string, replace = false) => {
    if (typeof window === 'undefined') return;
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== nextPath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const goPractoView = useCallback(
    (nextView: 'dashboard' | 'workspace' | 'calendar' | 'patients' | 'reports' | 'communications') => {
      setPractoView((cur) => {
        if (cur !== nextView && typeof window !== 'undefined') {
          try {
            window.history.pushState(
              { ...(window.history.state || {}), practoView: nextView },
              '',
              window.location.href,
            );
          } catch {
            // Ignore history errors in restricted browsers
          }
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return nextView;
      });
    },
    [],
  );

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      setPathname(`${window.location.pathname}${window.location.search}`);
      const st = event.state as { practoView?: string } | null;
      const pv = st?.practoView;
      if (
        pv === 'dashboard' ||
        pv === 'workspace' ||
        pv === 'calendar' ||
        pv === 'patients' ||
        pv === 'reports' ||
        pv === 'communications'
      ) {
        setPractoView(pv);
      } else {
        setPractoView('dashboard');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const purePath = useMemo(() => pathname.split('?')[0] || '/', [pathname]);
  const resolvedRoute = useMemo(
    () => resolveClinicRoute(purePath, activeStaff && staffToken ? activeStaff.role : null),
    [purePath, activeStaff, staffToken],
  );

  // Keep browser URL & document title aligned with active route and RBAC guard
  useEffect(() => {
    if (purePath === '/display') {
      document.title = 'Live Token Display — Chaudhari Skin & Dental Care Clinic';
      return;
    }
    document.title = resolvedRoute.pageTitle;
    if (resolvedRoute.section === 'login') {
      if (!purePath.startsWith('/login')) {
        navigateToPath('/login', true);
      }
    } else if (purePath !== resolvedRoute.path) {
      navigateToPath(resolvedRoute.path, true);
    }
  }, [resolvedRoute, purePath, navigateToPath]);

  const isAlertRelevantForStaff = useCallback(
    (alert: ClinicAlertRecord, staff: StaffProfile | null) => {
      if (!staff) return false;
      if (alert.senderCode === staff.code) return false;
      if (alert.targetRole === 'all') return true;
      if (alert.targetCode && alert.targetCode === staff.code) return true;
      if (alert.targetRole === 'reception' && staff.role === 'receptionist') return true;
      if (alert.targetRole === 'doctor' && staff.role === 'doctor' && !alert.targetCode) return true;
      return staff.role === 'super_admin';
    },
    [],
  );

  const maybeChimeForAlert = useCallback(
    (alert: ClinicAlertRecord) => {
      if (seenAlertIdsRef.current.has(alert.id)) return;
      seenAlertIdsRef.current.add(alert.id);
      if (
        alert.status === 'active' &&
        isAlertRelevantForStaff(alert, activeStaffRef.current)
      ) {
        playClinicChime(
          alert.alertType === 'urgent' ? 'urgent' : 'call',
          soundMutedRef.current,
        );
        showBrowserNotification(`Alert from ${alert.senderName}`, {
          body: alert.message,
          tag: `clinic-alert-${alert.id}`,
        });
      }
    },
    [isAlertRelevantForStaff],
  );

  const loadWorkspace = useCallback(
    async (overrideToken?: string, silent = false) => {
      const tok = overrideToken ?? staffToken;
      if (!tok) return;
      if (!silent) {
        setLoadingWorkspace(true);
      }
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 12000);
        const reqHeaders: Record<string, string> = { Authorization: `Bearer ${tok}` };
        if (activeProfileIdRef.current) {
          reqHeaders['X-Clinic-Profile-Id'] = String(activeProfileIdRef.current);
        }
        const res = await fetch('/api/clinic/workspace', {
          headers: reqHeaders,
          signal: controller.signal,
        });
        window.clearTimeout(timer);
        if (res.status === 401) {
          persistSession('', null);
          setActiveStaff(null);
          setStaffToken('');
          setClinicData(null);
          try {
            window.localStorage.removeItem(
              getWorkspaceCacheKey(activeStaffRef.current?.code, activeProfileIdRef.current),
            );
          } catch {
            // Ignore storage errors
          }
          navigateToPath('/login', true);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as ClinicBootstrapPayload;
        if (typeof data.clinic?.supportsWs === 'boolean') {
          setSupportsWs(data.clinic.supportsWs);
        }

        const st = activeStaffRef.current;
        if (silent) {
          (data.alerts ?? []).forEach(maybeChimeForAlert);
          for (const v of data.visits ?? []) {
            if (!seenVisitIdsRef.current.has(v.id)) {
              seenVisitIdsRef.current.add(v.id);
              if (st?.role === 'doctor' && v.department === st.department) {
                playClinicChime('checkin', soundMutedRef.current);
                showBrowserNotification('New patient in queue', {
                  body: `${formatToken(v.department, v.tokenNumber)} · ${v.patient.fullName}`,
                  tag: `visit-${v.id}`,
                });
              }
            }
          }
          for (const inv of data.invoices ?? []) {
            if (inv.status === 'unpaid' && !seenBillingInvoiceIdsRef.current.has(inv.id)) {
              seenBillingInvoiceIdsRef.current.add(inv.id);
              if (st?.role === 'receptionist') {
                playClinicChime('billing', soundMutedRef.current);
                showBrowserNotification('Patient ready for billing', {
                  body: `${inv.patient.fullName} is waiting at the billing counter.`,
                  tag: `invoice-${inv.id}`,
                });
              }
            }
          }
        } else {
          seenAlertIdsRef.current = new Set((data.alerts ?? []).map((a) => a.id));
          seenVisitIdsRef.current = new Set((data.visits ?? []).map((v) => v.id));
          seenBillingInvoiceIdsRef.current = new Set(
            (data.invoices ?? []).filter((i) => i.status === 'unpaid').map((i) => i.id),
          );
        }
        setClinicData(data);
        writeCachedWorkspace(activeStaffRef.current?.code, activeProfileIdRef.current, data);
      } catch {
        // Keep displaying cached data on poor/offline connection
      } finally {
        if (!silent) {
          setLoadingWorkspace(false);
        }
      }
    },
    [staffToken, persistSession, navigateToPath, maybeChimeForAlert],
  );

  // Remove transferred patients immediately from current branch state
  useEffect(() => {
    const onTransferred = (ev: Event) => {
      const detail = (ev as CustomEvent<{ patientIds?: number[]; targetProfileId?: number }>).detail;
      const movedIds = new Set(detail?.patientIds ?? []);
      if (movedIds.size === 0) return;
      if (
        activeProfileIdRef.current != null &&
        detail?.targetProfileId === activeProfileIdRef.current
      ) {
        return;
      }
      setClinicData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          patients: prev.patients.filter((p) => !movedIds.has(p.id)),
          visits: prev.visits.filter((v) => !movedIds.has(v.patientId)),
          invoices: prev.invoices.filter((inv) => !movedIds.has(inv.patientId)),
          appointments: prev.appointments.filter((a) => !movedIds.has(a.patientId)),
        };
      });
    };
    const onMerged = (ev: Event) => {
      const detail = (ev as CustomEvent<{ primary?: PatientRecord; mergedId?: number }>).detail;
      if (!detail?.primary || !detail?.mergedId) return;
      const { primary, mergedId } = detail;
      setClinicData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          patients: prev.patients
            .filter((p) => p.id !== mergedId)
            .map((p) => (p.id === primary.id ? primary : p)),
          visits: prev.visits.map((v) =>
            v.patientId === mergedId || v.patientId === primary.id
              ? { ...v, patientId: primary.id, patient: primary }
              : v,
          ),
          invoices: prev.invoices.map((inv) =>
            inv.patientId === mergedId || inv.patientId === primary.id
              ? { ...inv, patientId: primary.id, patient: primary }
              : inv,
          ),
          appointments: prev.appointments.map((a) =>
            a.patientId === mergedId || a.patientId === primary.id
              ? { ...a, patientId: primary.id, patient: primary }
              : a,
          ),
        };
      });
    };
    const onWorkspaceRefresh = () => {
      void loadWorkspace(undefined, true);
    };
    window.addEventListener('clinic:patients-transferred', onTransferred);
    window.addEventListener('clinic:patient-merged', onMerged);
    window.addEventListener('clinic:workspace-refresh', onWorkspaceRefresh);
    return () => {
      window.removeEventListener('clinic:patients-transferred', onTransferred);
      window.removeEventListener('clinic:patient-merged', onMerged);
      window.removeEventListener('clinic:workspace-refresh', onWorkspaceRefresh);
    };
  }, [loadWorkspace]);

  // Reload workspace strictly scoped whenever the active Clinic Profile changes
  useEffect(() => {
    if (!staffToken || !activeProfileId) return;
    void loadWorkspace(undefined, false);
  }, [activeProfileId, staffToken, loadWorkspace]);

  // Hydrate workspace automatically when returning with a saved shift in sessionStorage
  useEffect(() => {
    if (staffToken && activeStaff && !clinicData) {
      void loadWorkspace(staffToken);
    }
  }, [staffToken, activeStaff, clinicData, loadWorkspace]);

  // Mobile background/foreground resync + serverless periodic sync when /ws is disabled
  useEffect(() => {
    if (!staffToken) return;
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void loadWorkspace(undefined, true);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    const pollTimer = !supportsWs
      ? setInterval(() => {
          if (document.visibilityState === 'visible') {
            void loadWorkspace(undefined, true);
          }
        }, 15000)
      : null;

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [staffToken, supportsWs, loadWorkspace]);

  // Neon Realtime Live SQL subscription on clinic_alerts
  const handleNeonAlertsSnapshot = useCallback(
    (rows: ClinicAlertRecord[]) => {
      rows.forEach(maybeChimeForAlert);
      setClinicData((prev) => (prev ? { ...prev, alerts: rows } : prev));
    },
    [maybeChimeForAlert],
  );

  const { neonRealtimeStatus } = useNeonRealtimeAlerts(
    staffToken,
    handleNeonAlertsSnapshot,
  );

  // Express WebSocket instant broadcast for visits, patients, invoices, appointments & alerts
  const handleRealtimeEvent = useCallback(
    (event: { type: string; payload: unknown }) => {
      if (!event.payload) return;
      const eventProfileId = (event.payload as { clinicProfileId?: number | null }).clinicProfileId;
      if (
        eventProfileId != null &&
        activeProfileIdRef.current != null &&
        eventProfileId !== activeProfileIdRef.current
      ) {
        return;
      }
      if (event.type === 'settings:updated') {
        const s = event.payload as {
          receiptGenerationEnabled?: boolean;
          skinConsultationFee?: number;
          dentalConsultationFee?: number;
        };
        setReceiptGenerationEnabled(Boolean(s.receiptGenerationEnabled));
        setDepartmentFees({
          skin: s.skinConsultationFee ?? 400,
          dental: s.dentalConsultationFee ?? 300,
        });
        return;
      }
      if (event.type === 'visit:created' || event.type === 'visit:updated') {
        const updatedVisit = event.payload as VisitRecord;
        const st = activeStaffRef.current;
        if (st?.role === 'doctor' && updatedVisit.department !== st.department) {
          return;
        }
        if (event.type === 'visit:created') {
          if (
            st?.role === 'doctor' &&
            updatedVisit.department === st.department
          ) {
            const isNewVisit = !seenVisitIdsRef.current.has(updatedVisit.id);
            seenVisitIdsRef.current.add(updatedVisit.id);
            if (isNewVisit) {
              playClinicChime('checkin', soundMutedRef.current);
              showBrowserNotification('New patient in queue', {
                body: `${formatToken(updatedVisit.department, updatedVisit.tokenNumber)} · ${updatedVisit.patient.fullName}`,
                tag: `visit-${updatedVisit.id}`,
              });
            }
          }
        }
        setClinicData((prev) => {
          if (!prev) return prev;
          const exists = prev.visits.some((v) => v.id === updatedVisit.id);
          const nextVisits = exists
            ? prev.visits.map((v) => (v.id === updatedVisit.id ? updatedVisit : v))
            : [...prev.visits, updatedVisit];
          const patientKnown = prev.patients.some((p) => p.id === updatedVisit.patientId);
          const nextPatients = patientKnown
            ? prev.patients
            : [updatedVisit.patient, ...prev.patients];
          return { ...prev, visits: nextVisits, patients: nextPatients };
        });
      } else if (event.type === 'patient:created') {
        if (activeStaffRef.current?.role === 'doctor') {
          // Doctors only receive patients once checked in or booked in their own department
          return;
        }
        const createdPatient = event.payload as PatientRecord;
        setClinicData((prev) => {
          if (!prev) return prev;
          if (prev.patients.some((p) => p.id === createdPatient.id)) return prev;
          return { ...prev, patients: [createdPatient, ...prev.patients] };
        });
      } else if (event.type === 'patient:updated') {
        const updatedPatient = event.payload as PatientRecord;
        setClinicData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            patients: prev.patients.map((p) =>
              p.id === updatedPatient.id ? updatedPatient : p,
            ),
            visits: prev.visits.map((v) =>
              v.patientId === updatedPatient.id ? { ...v, patient: updatedPatient } : v,
            ),
            invoices: prev.invoices.map((inv) =>
              inv.patientId === updatedPatient.id ? { ...inv, patient: updatedPatient } : inv,
            ),
            appointments: prev.appointments.map((a) =>
              a.patientId === updatedPatient.id ? { ...a, patient: updatedPatient } : a,
            ),
          };
        });
      } else if (event.type === 'patients:transferred') {
        const payload = event.payload as {
          patientIds?: number[];
          targetProfileId?: number;
        };
        const movedIds = new Set(payload.patientIds ?? []);
        if (movedIds.size === 0) return;
        if (
          activeProfileIdRef.current != null &&
          payload.targetProfileId === activeProfileIdRef.current
        ) {
          void loadWorkspace(undefined, true);
          return;
        }
        setClinicData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            patients: prev.patients.filter((p) => !movedIds.has(p.id)),
            visits: prev.visits.filter((v) => !movedIds.has(v.patientId)),
            invoices: prev.invoices.filter((inv) => !movedIds.has(inv.patientId)),
            appointments: prev.appointments.filter((a) => !movedIds.has(a.patientId)),
          };
        });
      } else if (event.type === 'patient:deleted') {
        const { id } = event.payload as { id: number };
        setClinicData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            patients: prev.patients.filter((p) => p.id !== id),
            visits: prev.visits.filter((v) => v.patientId !== id),
            invoices: prev.invoices.filter((inv) => inv.patientId !== id),
            appointments: prev.appointments.filter((a) => a.patientId !== id),
          };
        });
      } else if (event.type === 'invoice:updated' || event.type === 'invoice:created') {
        const updatedInv = event.payload as InvoiceRecord;
        const st = activeStaffRef.current;
        if (st?.role === 'doctor' && updatedInv.department !== st.department) {
          return;
        }
        if (
          updatedInv.status === 'unpaid' &&
          st?.role === 'receptionist' &&
          !seenBillingInvoiceIdsRef.current.has(updatedInv.id)
        ) {
          seenBillingInvoiceIdsRef.current.add(updatedInv.id);
          playClinicChime('billing', soundMutedRef.current);
          showBrowserNotification('Patient ready for billing', {
            body: `${updatedInv.patient.fullName} is waiting at the billing counter.`,
            tag: `invoice-${updatedInv.id}`,
          });
        }
        setClinicData((prev) => {
          if (!prev) return prev;
          const exists = prev.invoices.some((i) => i.id === updatedInv.id);
          const nextInvoices = exists
            ? prev.invoices.map((i) => (i.id === updatedInv.id ? updatedInv : i))
            : [updatedInv, ...prev.invoices];
          return { ...prev, invoices: nextInvoices };
        });
      } else if (event.type === 'appointment:created' || event.type === 'appointment:updated') {
        const appt = event.payload as AppointmentRecord;
        const st = activeStaffRef.current;
        if (st?.role === 'doctor' && appt.department !== st.department) {
          return;
        }
        setClinicData((prev) => {
          if (!prev) return prev;
          const exists = prev.appointments.some((a) => a.id === appt.id);
          const nextAppts = exists
            ? prev.appointments.map((a) => (a.id === appt.id ? appt : a))
            : [appt, ...prev.appointments];
          const patientKnown = prev.patients.some((p) => p.id === appt.patientId);
          const nextPatients = patientKnown ? prev.patients : [appt.patient, ...prev.patients];
          return { ...prev, appointments: nextAppts, patients: nextPatients };
        });
      } else if (event.type === 'alert:created' || event.type === 'alert:updated') {
        const alert = event.payload as ClinicAlertRecord;
        if (event.type === 'alert:created') {
          maybeChimeForAlert(alert);
        } else {
          playClinicChime('ack', soundMutedRef.current);
        }
        setClinicData((prev) => {
          if (!prev) return prev;
          const exists = prev.alerts.some((a) => a.id === alert.id);
          const nextAlerts = exists
            ? prev.alerts.map((a) => (a.id === alert.id ? alert : a))
            : [alert, ...prev.alerts];
          return { ...prev, alerts: nextAlerts };
        });
      } else if (event.type === 'staff:updated') {
        const updatedStaff = event.payload as StaffProfile;
        setClinicData((prev) =>
          prev
            ? {
                ...prev,
                staff: prev.staff.map((s) =>
                  s.code === updatedStaff.code ? updatedStaff : s,
                ),
              }
            : prev,
        );
      } else if (event.type === 'template:updated') {
        void loadWorkspace();
      }
    },
    [loadWorkspace, maybeChimeForAlert],
  );

  const { connected: wsConnected } = useClinicRealtime(
    staffToken,
    handleRealtimeEvent,
    () => void loadWorkspace(undefined, true),
    supportsWs,
  );

  const handleVerifyPin = async (code: string, pin: string) => {
    unlockClinicAudio();
    const res = await fetch('/api/staff/verify-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, pin }),
    });
    const data = (await res.json()) as {
      staff?: StaffProfile;
      staffToken?: string;
      error?: string;
    };
    if (!res.ok || !data.staff || !data.staffToken) {
      throw new Error(data.error || 'Incorrect PIN');
    }
    persistSession(data.staffToken, data.staff);
    setActiveStaff(data.staff);
    setStaffToken(data.staffToken);
    setPractoView('dashboard');
    navigateToPath(getDefaultPathForRole(data.staff.role));
    await loadWorkspace(data.staffToken);
  };

  const handleNeonAuthExchange = async (jwtToken: string) => {
    unlockClinicAudio();
    const res = await fetch('/api/auth/neon-exchange', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${jwtToken}`,
      },
    });
    const data = (await res.json()) as {
      staff?: StaffProfile;
      staffToken?: string;
      error?: string;
    };
    if (!res.ok || !data.staff || !data.staffToken) {
      throw new Error(data.error || 'Neon Auth sign-in exchange failed');
    }
    persistSession(data.staffToken, data.staff);
    setActiveStaff(data.staff);
    setStaffToken(data.staffToken);
    setPractoView('dashboard');
    navigateToPath(getDefaultPathForRole(data.staff.role));
    await loadWorkspace(data.staffToken);
  };

  // Automatically unlock alert audio & request browser notification permission on first interaction
  useEffect(() => {
    const activate = () => {
      unlockClinicAudio();
      if (getBrowserNotificationState() === 'default') {
        void requestBrowserNotificationPermission().then((result) => {
          setNotificationPermission(result);
        });
      }
      window.removeEventListener('pointerdown', activate);
      window.removeEventListener('keydown', activate);
    };
    window.addEventListener('pointerdown', activate, { passive: true });
    window.addEventListener('keydown', activate, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', activate);
      window.removeEventListener('keydown', activate);
    };
  }, []);

  const handleEnableNotifications = async () => {
    unlockClinicAudio();
    const result = await requestBrowserNotificationPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      showBrowserNotification('Live notifications are on', {
        body: 'You will get alerts for new tokens, billing, and doctor messages.',
        tag: 'csdmc-notifications-on',
      });
    }
  };

  const handleLockSwitch = () => {
    persistSession('', null);
    setActiveStaff(null);
    setStaffToken('');
    setClinicData(null);
    navigateToPath('/login');
  };

  const activeAlertsForBanner = useMemo(() => {
    if (!clinicData || !activeStaff) return [];
    return clinicData.alerts.filter(
      (a) =>
        a.status === 'active' &&
        (a.senderCode === activeStaff.code || isAlertRelevantForStaff(a, activeStaff)),
    );
  }, [clinicData, activeStaff, isAlertRelevantForStaff]);

  const handleAckAlert = async (alertId: number) => {
    const res = await staffFetch(`/api/alerts/${alertId}/ack`, { method: 'POST' });
    if (!res.ok) return;
    const data = (await res.json()) as { alert?: ClinicAlertRecord };
    if (data.alert) {
      playClinicChime('ack', soundMuted);
      setClinicData((prev) =>
        prev
          ? {
              ...prev,
              alerts: prev.alerts.map((a) => (a.id === data.alert!.id ? data.alert! : a)),
            }
          : prev,
      );
    }
  };

  // Shared Workspace Action Handlers
  const fetchPatientHistory = async (patientId: number) => {
    const res = await staffFetch(`/api/patients/${patientId}/visits`);
    const data = (await res.json()) as {
      visits?: Omit<VisitRecord, 'patient'>[];
      invoices?: InvoiceRecord[];
    };
    return {
      visits: data.visits ?? [],
      invoices: data.invoices ?? [],
    };
  };

  const updatePatientRecord = async (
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
  ) => {
    const res = await staffFetch(`/api/patients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { patient?: PatientRecord; error?: string };
    if (!res.ok || !data.patient) throw new Error(data.error || 'Failed to update patient');
    const updated = data.patient;
    setClinicData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        patients: prev.patients.map((p) => (p.id === updated.id ? updated : p)),
        visits: prev.visits.map((v) =>
          v.patientId === updated.id ? { ...v, patient: updated } : v,
        ),
        invoices: prev.invoices.map((inv) =>
          inv.patientId === updated.id ? { ...inv, patient: updated } : inv,
        ),
        appointments: prev.appointments.map((a) =>
          a.patientId === updated.id ? { ...a, patient: updated } : a,
        ),
      };
    });
    return updated;
  };

  const deletePatientRecord = async (id: number) => {
    const res = await staffFetch(`/api/patients/${id}`, {
      method: 'DELETE',
    });
    const data = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok) throw new Error(data.error || 'Failed to delete patient');
    setClinicData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        patients: prev.patients.filter((p) => p.id !== id),
        visits: prev.visits.filter((v) => v.patientId !== id),
        invoices: prev.invoices.filter((inv) => inv.patientId !== id),
        appointments: prev.appointments.filter((a) => a.patientId !== id),
      };
    });
  };

  const sendClinicAlert = async (payload: {
    targetRole: string;
    targetCode?: string;
    alertType: 'call' | 'command' | 'urgent';
    message: string;
  }) => {
    const res = await staffFetch('/api/alerts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { alert?: ClinicAlertRecord; error?: string };
    if (!res.ok || !data.alert) throw new Error(data.error || 'Failed to send alert');
    seenAlertIdsRef.current.add(data.alert.id);
    setClinicData((prev) =>
      prev
        ? {
            ...prev,
            alerts: prev.alerts.some((a) => a.id === data.alert!.id)
              ? prev.alerts
              : [data.alert!, ...prev.alerts],
          }
        : prev,
    );
  };

  const bookAppointment = async (payload: {
    patientId: number;
    department: Department;
    doctorCode: string;
    appointmentDate: string;
    timeSlot: string;
    reason?: string;
  }) => {
    const res = await staffFetch('/api/appointments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { appointment?: AppointmentRecord; error?: string };
    if (!res.ok || !data.appointment) throw new Error(data.error || 'Booking failed');
    setClinicData((prev) =>
      prev
        ? {
            ...prev,
            appointments: prev.appointments.some((a) => a.id === data.appointment!.id)
              ? prev.appointments
              : [data.appointment!, ...prev.appointments],
          }
        : prev,
    );
  };

  const checkInAppointment = async (appointmentId: number) => {
    const res = await staffFetch(`/api/appointments/${appointmentId}/checkin`, { method: 'POST' });
    const data = (await res.json()) as {
      appointment?: AppointmentRecord;
      visit?: VisitRecord;
      error?: string;
    };
    if (!res.ok || !data.appointment || !data.visit) {
      throw new Error(data.error || 'Check-in failed');
    }
    setClinicData((prev) =>
      prev
        ? {
            ...prev,
            appointments: prev.appointments.map((a) =>
              a.id === data.appointment!.id ? data.appointment! : a,
            ),
            visits: prev.visits.some((v) => v.id === data.visit!.id)
              ? prev.visits
              : [...prev.visits, data.visit!],
          }
        : prev,
    );
  };

  const cancelAppointment = async (appointmentId: number) => {
    const res = await staffFetch(`/api/appointments/${appointmentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
    const data = (await res.json()) as { appointment?: AppointmentRecord; error?: string };
    if (!res.ok || !data.appointment) throw new Error(data.error || 'Cancel failed');
    setClinicData((prev) =>
      prev
        ? {
            ...prev,
            appointments: prev.appointments.map((a) =>
              a.id === data.appointment!.id ? data.appointment! : a,
            ),
          }
        : prev,
    );
  };

  if (purePath === '/display') {
    return (
      <Suspense
        fallback={
          <div className="min-h-[100dvh] bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
            Loading token display...
          </div>
        }
      >
        <TokenDisplayScreen />
      </Suspense>
    );
  }

  if (rosterLoading && staffRoster.length === 0) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm font-medium text-slate-600">Connecting to clinic database...</div>
      </div>
    );
  }

  if (rosterError && staffRoster.length === 0) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 max-w-md w-full space-y-4 text-center">
          <h2 className="text-base font-bold text-slate-900">Unable to connect to Neon Postgres</h2>
          <p className="text-xs text-red-700">{rosterError}</p>
          <button
            type="button"
            onClick={() => void loadRoster()}
            className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (!activeStaff || !staffToken) {
    return (
      <StaffLoginGate
        staffProfiles={staffRoster}
        onVerifyPin={handleVerifyPin}
        onNeonAuthExchange={handleNeonAuthExchange}
        clinicLocation={clinicLocation}
        currentPath={pathname}
        onNavigate={navigateToPath}
      />
    );
  }

  if (loadingWorkspace && !clinicData) {
    return (
      <div className="min-h-[100dvh] bg-slate-50 flex items-center justify-center p-6 animate-backdrop-in">
        <div className="bg-white border border-slate-200 rounded-2xl px-6 py-5 text-sm text-slate-700 inline-flex items-center gap-3 shadow-sm animate-modal-pop">
          <span
            className="w-4 h-4 rounded-full border-2 border-slate-200 border-t-teal-700 animate-spin-clinic"
            aria-hidden="true"
          />
          Loading {activeStaff.name}&apos;s clinical desk...
        </div>
      </div>
    );
  }

  if (!clinicData) return null;

  const isRealtimeLive = isOnline && (wsConnected || neonRealtimeStatus === 'live');
  const syncLabel = !isOnline
    ? 'Offline (Cached Data)'
    : wsConnected || neonRealtimeStatus === 'live'
      ? 'Live Sync'
      : !supportsWs
        ? 'Cloud Sync Ready'
        : 'Reconnecting...';
  const syncHealthy = isOnline && (isRealtimeLive || !supportsWs);

  return (
    <div className="min-h-[100dvh] bg-[#f0f2f5] flex flex-col">
      {/* Practo Ray Top Utility Bar */}
      <header className="bg-[#28328c] text-white px-3 sm:px-5 pt-[env(safe-area-inset-top)] sticky top-0 z-30 shadow-sm">
        <div className="w-full h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open clinic menu"
              className="md:hidden p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="shrink-0 bg-white rounded-lg p-0.5">
              <ClinicLogo size={28} />
            </span>
            <div className="min-w-0 hidden sm:block">
              <div className="text-sm font-extrabold tracking-tight leading-tight truncate">
                {activeClinicProfile?.name || 'Chaudhari Skin & Dental Care'}
              </div>
              <div className="text-[10px] text-white/75 flex items-center gap-1.5 leading-tight">
                <span className={syncHealthy ? 'text-emerald-300 font-semibold' : 'text-amber-300'}>
                  {syncLabel}
                </span>
              </div>
            </div>
            {/* Active Clinic / Visiting City Profile Switcher */}
            <button
              type="button"
              onClick={() => setShowProfilesModal(true)}
              className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 px-2.5 py-1 text-[11px] font-bold text-white transition-colors cursor-pointer shrink-0"
              title="Switch clinic profile or add a Visiting city"
            >
              {activeClinicProfile?.profileType === 'visiting' ? (
                <Plane className="w-3.5 h-3.5 text-amber-300" />
              ) : (
                <Building2 className="w-3.5 h-3.5 text-[#5ccbf7]" />
              )}
              <span className="max-w-[120px] sm:max-w-[180px] truncate">
                {activeClinicProfile
                  ? `${activeClinicProfile.profileType === 'visiting' ? 'Visiting: ' : ''}${activeClinicProfile.city}`
                  : 'Khamgaon'}
              </span>
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-2 text-xs text-white/85 whitespace-nowrap">
            <span className="font-semibold text-white">{activeStaff.name}</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {activeStaff.role === 'doctor' && (
              <>
                <button
                  type="button"
                  onClick={() => setDoctorDeskTab('register')}
                  className="tap-chip min-h-[36px] px-2.5 sm:px-3 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  title="Register & check in a new patient"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">New Patient</span>
                </button>
                {clinicData.invoices.filter((i) => i.status !== 'paid').length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDoctorDeskTab('billing')}
                    className="tap-chip min-h-[36px] px-2.5 sm:px-3 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    title="Collect pending bills"
                  >
                    <IndianRupee className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">Pending</span>
                    <span className="rounded-full bg-white text-emerald-700 px-1.5 py-0.2 text-[10px] font-extrabold">
                      {clinicData.invoices.filter((i) => i.status !== 'paid').length}
                    </span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => void handleEnableNotifications()}
              aria-label={
                notificationPermission === 'granted'
                  ? 'Live notifications are on'
                  : notificationPermission === 'denied'
                    ? 'Notifications are blocked in browser settings'
                    : 'Enable live notifications'
              }
              title={
                notificationPermission === 'granted'
                  ? 'Live notifications are on'
                  : notificationPermission === 'denied'
                    ? 'Notifications are blocked in browser settings'
                    : 'Enable live notifications'
              }
              className={`tap-chip min-h-[36px] px-2.5 rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                notificationPermission === 'granted'
                  ? 'border-emerald-300/40 bg-emerald-500/20 text-emerald-100'
                  : 'border-white/20 bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              <span className="hidden xl:inline text-xs font-semibold whitespace-nowrap">
                {notificationPermission === 'granted'
                  ? 'Alerts On'
                  : notificationPermission === 'denied'
                    ? 'Blocked'
                    : 'Enable Alerts'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockClinicAudio();
                setSoundMuted((m) => !m);
              }}
              aria-label={soundMuted ? 'Unmute clinic alerts' : 'Mute clinic alerts'}
              className="hidden sm:inline-flex tap-chip min-h-[36px] min-w-[36px] px-2 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 text-white items-center justify-center cursor-pointer"
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-white/60" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-[#5ccbf7]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleLockSwitch}
              className="hidden sm:inline-flex tap-chip min-h-[36px] px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Switch Desk</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <PractoSidebar
          activeView={practoView}
          onSelectView={goPractoView}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => {
            setSidebarCollapsed((prev) => {
              const next = !prev;
              try {
                window.localStorage.setItem('clinic_sidebar_collapsed', next ? '1' : '0');
              } catch {
                // Ignore storage errors
              }
              return next;
            });
          }}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          activeStaff={activeStaff}
          activeProfile={activeClinicProfile}
          liveQueueCount={
            clinicData.visits.filter(
              (v) =>
                v.visitDate === clinicData.clinic.today &&
                (v.status === 'waiting' || v.status === 'in_cabin' || v.status === 'in_consultation'),
            ).length
          }
          todayApptCount={
            clinicData.appointments.filter(
              (a) => a.appointmentDate === clinicData.clinic.today && a.status !== 'cancelled',
            ).length
          }
          patientCount={clinicData.patients.length}
          unpaidCount={clinicData.invoices.filter((i) => i.status !== 'paid').length}
          syncLabel={syncLabel}
          syncHealthy={syncHealthy}
          onOpenProfiles={() => setShowProfilesModal(true)}
          onOpenCertificates={() => setShowCertificatesModal(true)}
          onOpenDoctorDesk={
            activeStaff.role === 'doctor' ? (tab) => setDoctorDeskTab(tab) : undefined
          }
          onLockSwitch={handleLockSwitch}
        />

        <main className="flex-1 min-w-0 max-w-[1440px] w-full mx-auto px-3 sm:px-5 pt-4 pb-24 md:pb-6 space-y-4">
        {/* Live Intercom Alert Banner */}
        {activeAlertsForBanner.length > 0 && (
          <div className="space-y-2 animate-panel-enter" role="region" aria-label="Live clinic intercom alerts">
            {activeAlertsForBanner.map((alert) => {
              const isUrgent = alert.alertType === 'urgent';
              return (
                <div
                  key={alert.id}
                  className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                    isUrgent
                      ? 'bg-red-50 border-red-300 text-red-950 animate-alert-urgent'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  <div className="flex items-start gap-2.5 text-xs">
                    <BellRing
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        isUrgent ? 'text-red-700' : 'text-amber-700'
                      }`}
                      aria-hidden="true"
                    />
                    <div>
                      <span className="font-bold">{alert.senderName}: </span>
                      <span className="font-medium">{alert.message}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleAckAlert(alert.id)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Acknowledge
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <Suspense
          fallback={
            <div className="min-h-[40dvh] flex items-center justify-center text-xs text-slate-500">
              Loading workspace...
            </div>
          }
        >
        {practoView === 'dashboard' && (
          <PractoDashboard
            activeStaff={activeStaff}
            staffList={clinicData.staff}
            patients={clinicData.patients}
            visits={clinicData.visits}
            invoices={clinicData.invoices}
            appointments={clinicData.appointments}
            activeProfile={activeClinicProfile}
            onGoView={(view) => goPractoView(view)}
            onOpenProfiles={() => setShowProfilesModal(true)}
          onOpenCertificates={() => setShowCertificatesModal(true)}
            onOpenDoctorDesk={
              activeStaff.role === 'doctor' ? (tab) => setDoctorDeskTab(tab) : undefined
            }
            onOpenCustomTemplates={
              activeStaff.role === 'doctor' || activeStaff.role === 'super_admin'
                ? () => setShowDashboardTemplatesModal(true)
                : undefined
            }
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
          />
        )}

        {practoView === 'calendar' && (
          <PractoCalendar
            appointments={clinicData.appointments}
            doctors={clinicData.staff.filter((s) => s.role === 'doctor' && s.isActive)}
            patients={clinicData.patients}
            activeProfile={activeClinicProfile}
            onCreateAppointment={async (payload) => {
              await bookAppointment(payload);
            }}
            onCheckInAppointment={async (id) => {
              await checkInAppointment(id);
            }}
            onCancelAppointment={async (id) => {
              await cancelAppointment(id);
            }}
            staffFetch={staffFetch}
          />
        )}

        {practoView === 'patients' && (
          <PatientDirectoryTab
            patients={clinicData.patients}
            visits={clinicData.visits}
            appointments={clinicData.appointments}
            lockedDepartment={
              activeStaff.role === 'doctor' &&
              (activeStaff.department === 'skin' || activeStaff.department === 'dental')
                ? activeStaff.department
                : undefined
            }
            receiptGenerationEnabled={receiptGenerationEnabled}
            departmentFees={departmentFees}
            onFetchPatientHistory={fetchPatientHistory}
            onUpdatePatient={updatePatientRecord}
            onDeletePatient={
              activeStaff.role === 'super_admin' || activeStaff.role === 'doctor'
                ? deletePatientRecord
                : undefined
            }
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
            onOpenPrintReceipt={
              receiptGenerationEnabled
                ? (visit, invoice) => setPrintState({ mode: 'receipt', visit, invoice })
                : undefined
            }
            onEditVisitExamination={
              activeStaff.role === 'doctor'
                ? (visit) => {
                    setExternalEditVisit(visit);
                    setPractoView('workspace');
                  }
                : undefined
            }
          />
        )}

        {practoView === 'reports' && (
          <ReportsAndExpensesPanel
            invoices={clinicData.invoices}
            staff={clinicData.staff}
            activeStaff={activeStaff}
            activeProfile={activeClinicProfile}
            staffFetch={staffFetch}
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
            onOpenPrintReceipt={(visit, invoice) =>
              setPrintState({ mode: 'receipt', visit, invoice })
            }
            onUpdatePaymentMode={async (invoice, nextMode) => {
              const res = await staffFetch(`/api/invoices/${invoice.id}/pay`, {
                method: 'POST',
                body: JSON.stringify({
                  discount: invoice.discount,
                  paidAmount: invoice.paidAmount,
                  paymentMode: nextMode,
                }),
              });
              const data = (await res.json()) as {
                invoice?: InvoiceRecord;
                visit?: VisitRecord;
                error?: string;
              };
              if (!res.ok || !data.invoice) {
                throw new Error(data.error || 'Failed to update payment mode');
              }
              setClinicData((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  invoices: prev.invoices.map((i) =>
                    i.id === data.invoice!.id ? data.invoice! : i,
                  ),
                  visits: data.visit
                    ? prev.visits.map((v) => (v.id === data.visit!.id ? data.visit! : v))
                    : prev.visits,
                };
              });
            }}
          />
        )}

        {practoView === 'communications' && (
          <CommunicationsPanel
            visits={clinicData.visits}
            appointments={clinicData.appointments}
            activeProfile={activeClinicProfile}
            staffFetch={staffFetch}
          />
        )}

        {practoView === 'workspace' && activeStaff.role === 'doctor' && (
          <DoctorWorkspace
            staff={activeStaff}
            staffList={clinicData.staff}
            visits={clinicData.visits}
            patients={clinicData.patients}
            activeProfile={activeClinicProfile}
            staffFetch={staffFetch}
            appointments={clinicData.appointments}
            templates={clinicData.templates}
            activePage={resolvedRoute.doctorPage}
            onNavigatePage={(page: DoctorPage) => {
              const routeMap: Record<DoctorPage, string> = {
                queue: '/doctor/queue',
                consult: '/doctor/consult',
                patients: '/doctor/records',
                schedule: '/doctor/schedule',
              };
              navigateToPath(routeMap[page]);
            }}
            onSaveVisit={async (visitId, payload) => {
              const res = await staffFetch(`/api/visits/${visitId}`, {
                method: 'PATCH',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as {
                visit?: VisitRecord;
                invoice?: InvoiceRecord | null;
                error?: string;
              };
              if (!res.ok || !data.visit) {
                throw new Error(data.error || 'Failed to save consultation');
              }
              setClinicData((prev) => {
                if (!prev) return prev;
                const nextVisits = prev.visits.map((v) =>
                  v.id === data.visit!.id ? data.visit! : v,
                );
                let nextInvoices = prev.invoices;
                if (data.invoice) {
                  const invExists = prev.invoices.some((i) => i.id === data.invoice!.id);
                  nextInvoices = invExists
                    ? prev.invoices.map((i) => (i.id === data.invoice!.id ? data.invoice! : i))
                    : [data.invoice!, ...prev.invoices];
                }
                return { ...prev, visits: nextVisits, invoices: nextInvoices };
              });
              return data.visit;
            }}
            onCompleteAndCollectPayment={async (visitId, visitPayload, paymentPayload) => {
              // Step 1: Save examination and create/update invoice
              const visitRes = await staffFetch(`/api/visits/${visitId}`, {
                method: 'PATCH',
                body: JSON.stringify({ ...visitPayload, status: 'billing_pending', sendToBilling: true }),
              });
              const visitData = (await visitRes.json()) as {
                visit?: VisitRecord;
                invoice?: InvoiceRecord | null;
                error?: string;
              };
              if (!visitRes.ok || !visitData.visit) {
                throw new Error(visitData.error || 'Failed to save examination');
              }
              if (!visitData.invoice) {
                throw new Error('Could not generate bill for this visit');
              }

              // Step 2: Doctor directly collects payment and marks visit completed
              const payRes = await staffFetch(`/api/invoices/${visitData.invoice.id}/pay`, {
                method: 'POST',
                body: JSON.stringify(paymentPayload),
              });
              const payData = (await payRes.json()) as {
                invoice?: InvoiceRecord;
                visit?: VisitRecord;
                error?: string;
              };
              if (!payRes.ok || !payData.invoice) {
                throw new Error(payData.error || 'Visit saved, but payment failed to record');
              }

              const finalVisit = payData.visit ?? { ...visitData.visit, status: 'completed' };
              const finalInvoice = payData.invoice;

              setClinicData((prev) => {
                if (!prev) return prev;
                const invExists = prev.invoices.some((i) => i.id === finalInvoice.id);
                const nextInvoices = invExists
                  ? prev.invoices.map((i) => (i.id === finalInvoice.id ? finalInvoice : i))
                  : [finalInvoice, ...prev.invoices];
                return {
                  ...prev,
                  visits: prev.visits.map((v) => (v.id === finalVisit.id ? finalVisit : v)),
                  invoices: nextInvoices,
                };
              });

              return { visit: finalVisit, invoice: finalInvoice };
            }}
            onFetchPatientHistory={fetchPatientHistory}
            onUpdatePatient={updatePatientRecord}
            onDeletePatient={deletePatientRecord}
            onReferPatient={async (visitId, payload) => {
              const res = await staffFetch(`/api/visits/${visitId}/refer`, {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as { visit?: VisitRecord; error?: string };
              if (!res.ok || !data.visit) {
                throw new Error(data.error || 'Referral failed');
              }
            }}
            onBookAppointment={bookAppointment}
            onCheckInAppointment={checkInAppointment}
            onCancelAppointment={cancelAppointment}
            onSendAlert={sendClinicAlert}
            onGenerateCareSheet={async (payload) => {
              const res = await staffFetch('/api/ai/patient-handout', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              return (await res.json()) as {
                ok: boolean;
                model?: string;
                careSheet?: string;
                creditsRequired?: boolean;
                recoveryUrl?: string;
                error?: string;
              };
            }}
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
            onOpenPrintReceipt={
              receiptGenerationEnabled
                ? (visit, invoice) => setPrintState({ mode: 'receipt', visit, invoice })
                : undefined
            }
            receiptGenerationEnabled={receiptGenerationEnabled}
            departmentFees={departmentFees}
            externalEditVisit={externalEditVisit}
            onClearExternalEditVisit={() => setExternalEditVisit(null)}
            focusVisitId={focusDoctorVisitId}
            onFocusVisitHandled={() => setFocusDoctorVisitId(null)}
          />
        )}

        {practoView === 'workspace' && activeStaff.role === 'receptionist' && (
          <ReceptionWorkspace
            staffList={clinicData.staff}
            patients={clinicData.patients}
            visits={clinicData.visits}
            invoices={clinicData.invoices}
            appointments={clinicData.appointments}
            templates={clinicData.templates}
            activePage={resolvedRoute.receptionPage}
            onNavigatePage={(page: ReceptionPage) => {
              const routeMap: Record<ReceptionPage, string> = {
                desk: '/reception/desk',
                billing: '/reception/billing',
                appointments: '/reception/appointments',
                patients: '/reception/patients',
              };
              navigateToPath(routeMap[page]);
            }}
            onCreatePatient={async (payload) => {
              const res = await staffFetch('/api/patients', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as {
                patient?: PatientRecord;
                reusedExisting?: boolean;
                error?: string;
              };
              if (!res.ok || !data.patient) {
                throw new Error(data.error || 'Failed to register patient');
              }
              const saved = data.patient;
              setClinicData((prev) => {
                if (!prev) return prev;
                const exists = prev.patients.some((p) => p.id === saved.id);
                return {
                  ...prev,
                  patients: exists
                    ? prev.patients.map((p) => (p.id === saved.id ? saved : p))
                    : [saved, ...prev.patients],
                };
              });
              return { patient: saved, reusedExisting: Boolean(data.reusedExisting) };
            }}
            onUpdatePatient={updatePatientRecord}
            onFetchPatientHistory={fetchPatientHistory}
            onCheckIn={async (payload) => {
              const res = await staffFetch('/api/visits/checkin', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as { visit?: VisitRecord; error?: string };
              if (!res.ok || !data.visit) {
                throw new Error(data.error || 'Check-in failed');
              }
              setClinicData((prev) => {
                if (!prev) return prev;
                if (prev.visits.some((v) => v.id === data.visit!.id)) return prev;
                return { ...prev, visits: [...prev.visits, data.visit!] };
              });
              return data.visit;
            }}
            onSettleInvoice={async (invoiceId, payload) => {
              const res = await staffFetch(`/api/invoices/${invoiceId}/pay`, {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as {
                invoice?: InvoiceRecord;
                visit?: VisitRecord;
                error?: string;
              };
              if (!res.ok || !data.invoice) {
                throw new Error(data.error || 'Payment failed');
              }
              setClinicData((prev) => {
                if (!prev) return prev;
                return {
                  ...prev,
                  invoices: prev.invoices.map((i) =>
                    i.id === data.invoice!.id ? data.invoice! : i,
                  ),
                  visits: data.visit
                    ? prev.visits.map((v) => (v.id === data.visit!.id ? data.visit! : v))
                    : prev.visits,
                };
              });
              return data.invoice;
            }}
            onBookAppointment={bookAppointment}
            onCheckInAppointment={checkInAppointment}
            onCancelAppointment={cancelAppointment}
            onSendAlert={sendClinicAlert}
            onCallTv={async (payload) => {
              const res = await staffFetch('/api/tv-call', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as { error?: string };
              if (!res.ok) throw new Error(data.error || 'Failed to call token on TV');
            }}
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
            onOpenPrintReceipt={
              receiptGenerationEnabled
                ? (visit, invoice) => setPrintState({ mode: 'receipt', visit, invoice })
                : undefined
            }
            receiptGenerationEnabled={receiptGenerationEnabled}
            departmentFees={departmentFees}
          />
        )}

        {practoView === 'workspace' && activeStaff.role === 'super_admin' && (
          <SuperAdminWorkspace
            staffToken={staffToken}
            staffList={clinicData.staff}
            patients={clinicData.patients}
            templates={clinicData.templates}
            visits={clinicData.visits}
            invoices={clinicData.invoices}
            appointments={clinicData.appointments}
            activePage={resolvedRoute.adminPage}
            onNavigatePage={(page: AdminPage) => {
              const routeMap: Record<AdminPage, string> = {
                overview: '/admin/overview',
                staff: '/admin/staff',
                templates: '/admin/templates',
                patients: '/admin/patients',
              };
              navigateToPath(routeMap[page]);
            }}
            onUpdateStaff={async (code, payload) => {
              const res = await staffFetch(`/api/staff/${code}`, {
                method: 'PATCH',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as { staff?: StaffProfile; error?: string };
              if (!res.ok || !data.staff) {
                throw new Error(data.error || 'Update failed');
              }
              setClinicData((prev) =>
                prev
                  ? {
                      ...prev,
                      staff: prev.staff.map((s) =>
                        s.code === data.staff!.code ? data.staff! : s,
                      ),
                    }
                  : prev,
              );
            }}
            onUpdatePatient={updatePatientRecord}
            onDeletePatient={deletePatientRecord}
            onFetchPatientHistory={fetchPatientHistory}
            onCreateTemplate={async (payload) => {
              const res = await staffFetch('/api/templates', {
                method: 'POST',
                body: JSON.stringify(payload),
              });
              const data = (await res.json()) as { template?: ClinicalTemplate; error?: string };
              if (!res.ok || !data.template) {
                throw new Error(data.error || 'Failed to add template');
              }
              setClinicData((prev) =>
                prev ? { ...prev, templates: [...prev.templates, data.template!] } : prev,
              );
            }}
            onDeleteTemplate={async (id) => {
              const res = await staffFetch(`/api/templates/${id}`, { method: 'DELETE' });
              if (!res.ok) throw new Error('Failed to delete template');
              setClinicData((prev) =>
                prev
                  ? { ...prev, templates: prev.templates.filter((t) => t.id !== id) }
                  : prev,
              );
            }}
            onOpenPrintRx={(visit) => setPrintState({ mode: 'rx', visit })}
            onOpenPrintReceipt={(visit, invoice) =>
              setPrintState({ mode: 'receipt', visit, invoice })
            }
          />
        )}
        </Suspense>
      </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (Native App Feel) */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-[#e2e6ec] mobile-bottom-nav"
      >
        <div className="grid grid-cols-4">
          {[
            { id: 'workspace' as const, label: 'Today', icon: LayoutDashboard },
            { id: 'calendar' as const, label: 'Calendar', icon: CalendarIcon },
            { id: 'patients' as const, label: 'Patients', icon: Users },
            { id: 'reports' as const, label: 'Summary', icon: BarChart3 },
          ].map((item) => {
            const Icon = item.icon;
            const active = practoView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  goPractoView(item.id);
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold transition-colors ${
                  active ? 'text-[#199fd9]' : 'text-slate-500'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-[#199fd9]" />
                )}
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {doctorDeskTab && activeStaff.role === 'doctor' && (
        <DoctorSelfDeskPanel
          initialTab={doctorDeskTab}
          doctor={activeStaff}
          patients={clinicData.patients}
          invoices={clinicData.invoices}
          visits={clinicData.visits}
          activeProfile={activeClinicProfile}
          onClose={() => setDoctorDeskTab(null)}
          onCreatePatient={async (payload) => {
            const res = await staffFetch('/api/patients', {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            const data = (await res.json()) as {
              patient?: PatientRecord;
              reusedExisting?: boolean;
              error?: string;
            };
            if (!res.ok || !data.patient) {
              throw new Error(data.error || 'Failed to register patient');
            }
            const saved = data.patient;
            setClinicData((prev) => {
              if (!prev) return prev;
              const exists = prev.patients.some((p) => p.id === saved.id);
              return {
                ...prev,
                patients: exists
                  ? prev.patients.map((p) => (p.id === saved.id ? saved : p))
                  : [saved, ...prev.patients],
              };
            });
            return { patient: saved, reusedExisting: Boolean(data.reusedExisting) };
          }}
          onCheckIn={async (payload) => {
            const res = await staffFetch('/api/visits/checkin', {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            const data = (await res.json()) as { visit?: VisitRecord; error?: string };
            if (!res.ok || !data.visit) {
              throw new Error(data.error || 'Check-in failed');
            }
            setClinicData((prev) => {
              if (!prev) return prev;
              const nextVisits = prev.visits.map((v) =>
                v.id !== data.visit!.id &&
                v.doctorCode === data.visit!.doctorCode &&
                data.visit!.status === 'in_consultation' &&
                v.status === 'in_consultation'
                  ? { ...v, status: 'waiting' as const }
                  : v,
              );
              if (nextVisits.some((v) => v.id === data.visit!.id)) return { ...prev, visits: nextVisits };
              return { ...prev, visits: [...nextVisits, data.visit!] };
            });
            return data.visit;
          }}
          onVisitStarted={(visit) => {
            setFocusDoctorVisitId(visit.id);
            setDoctorDeskTab(null);
            setPractoView('workspace');
            navigateToPath('/doctor/consult');
          }}
          onSettleInvoice={async (invoiceId, payload) => {
            const res = await staffFetch(`/api/invoices/${invoiceId}/pay`, {
              method: 'POST',
              body: JSON.stringify(payload),
            });
            const data = (await res.json()) as {
              invoice?: InvoiceRecord;
              visit?: VisitRecord;
              error?: string;
            };
            if (!res.ok || !data.invoice) {
              throw new Error(data.error || 'Payment failed');
            }
            setClinicData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                invoices: prev.invoices.map((i) =>
                  i.id === data.invoice!.id ? data.invoice! : i,
                ),
                visits: data.visit
                  ? prev.visits.map((v) => (v.id === data.visit!.id ? data.visit! : v))
                  : prev.visits,
              };
            });
            return data.invoice;
          }}
          onOpenPrintRx={(visit) => {
            setDoctorDeskTab(null);
            setPrintState({ mode: 'rx', visit });
          }}
          onOpenPrintReceipt={(visit, invoice) => {
            setDoctorDeskTab(null);
            setPrintState({ mode: 'receipt', visit, invoice });
          }}
        />
      )}

      {showCertificatesModal && (
        <CertificatesModal
          patients={clinicData.patients}
          activeStaff={activeStaff}
          staffList={clinicData.staff}
          activeProfile={activeClinicProfile}
          onClose={() => setShowCertificatesModal(false)}
        />
      )}

      {showProfilesModal && (
        <ClinicProfilesModal
          profiles={clinicProfiles}
          activeProfileId={activeClinicProfile?.id ?? null}
          onSelect={handleSelectClinicProfile}
          onClose={() => setShowProfilesModal(false)}
          onSaved={(profiles, selectId) => {
            setClinicProfiles(profiles);
            if (selectId) {
              activeProfileIdRef.current = selectId;
              setActiveProfileId(selectId);
              try {
                window.localStorage.setItem('clinic_active_profile_id', String(selectId));
              } catch {
                // Ignore storage errors
              }
              setClinicData((prev) =>
                prev
                  ? { ...prev, patients: [], visits: [], invoices: [], appointments: [] }
                  : prev,
              );
            }
          }}
          staffFetch={staffFetch}
        />
      )}

      {printState && (
        <Suspense fallback={null}>
          <PrintSheetModal
            mode={printState.mode}
            visit={printState.visit}
            invoice={printState.invoice}
            staffList={clinicData.staff}
            staffFetch={staffFetch}
            activeProfile={activeClinicProfile}
            onClose={() => setPrintState(null)}
          />
        </Suspense>
      )}
      {showDashboardTemplatesModal && (
        <CustomTemplateModal
          open={showDashboardTemplatesModal}
          onClose={() => setShowDashboardTemplatesModal(false)}
          department={activeStaff.department === 'dental' ? 'dental' : 'skin'}
          doctorCode={activeStaff.code}
          existingTemplates={clinicData.templates}
          staffFetch={staffFetch}
          onTemplateCreated={(tpl) =>
            setClinicData((prev) =>
              prev ? { ...prev, templates: [...prev.templates, tpl] } : prev,
            )
          }
          onTemplateDeleted={(id) =>
            setClinicData((prev) =>
              prev
                ? { ...prev, templates: prev.templates.filter((t) => t.id !== id) }
                : prev,
            )
          }
        />
      )}
    </div>
  );
}
