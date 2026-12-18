import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellRing, Check, Lock, Volume2, VolumeX } from 'lucide-react';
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

function readStoredSession(): { token: string; staff: StaffProfile | null } {
  try {
    const token = window.sessionStorage.getItem(STORAGE_TOKEN_KEY) ?? '';
    const rawStaff = window.sessionStorage.getItem(STORAGE_STAFF_KEY);
    if (!token || !rawStaff) return { token: '', staff: null };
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
  const [clinicData, setClinicData] = useState<ClinicBootstrapPayload | null>(null);
  const [supportsWs, setSupportsWs] = useState<boolean>(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(Boolean(initialSession.token));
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

  const staffFetch = useCallback(
    async (input: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (staffToken) {
        headers.set('Authorization', `Bearer ${staffToken}`);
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
        window.sessionStorage.setItem(STORAGE_TOKEN_KEY, token);
        window.sessionStorage.setItem(STORAGE_STAFF_KEY, JSON.stringify(staff));
      } else {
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
    const onPopState = () => {
      setPathname(`${window.location.pathname}${window.location.search}`);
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
        const res = await fetch('/api/clinic/workspace', {
          headers: { Authorization: `Bearer ${tok}` },
        });
        if (res.status === 401) {
          persistSession('', null);
          setActiveStaff(null);
          setStaffToken('');
          setClinicData(null);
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
      } finally {
        if (!silent) {
          setLoadingWorkspace(false);
        }
      }
    },
    [staffToken, persistSession, navigateToPath, maybeChimeForAlert],
  );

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
    navigateToPath(getDefaultPathForRole(data.staff.role));
    await loadWorkspace(data.staffToken);
  };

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
      phone?: string;
      address?: string;
      city?: string;
      allergies?: string;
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

  const isRealtimeLive = wsConnected || neonRealtimeStatus === 'live';
  const syncLabel = wsConnected
    ? 'Neon Realtime Live'
    : neonRealtimeStatus === 'live'
      ? 'Neon Realtime Live'
      : !supportsWs
        ? 'Cloud Live Sync'
        : 'Sync Reconnecting';
  const syncHealthy = isRealtimeLive || !supportsWs;

  return (
    <div className="min-h-[100dvh] bg-slate-50 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center sticky top-0 z-30">
        <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="animate-float shrink-0">
              <ClinicLogo size={32} />
            </span>
            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
              Chaudhari Skin & Dental Care
            </span>
          </div>

          <div className="hidden md:flex items-center gap-3 text-xs text-slate-600 whitespace-nowrap">
            <span className="font-semibold text-slate-900">{activeStaff.name}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`inline-flex items-center gap-1.5 ${
                syncHealthy ? 'text-emerald-700 font-semibold' : 'text-amber-700'
              }`}
            >
              <span
                className={`inline-block w-1.5 h-1.5 rounded-full ${
                  syncHealthy ? 'bg-emerald-500 animate-live-dot' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              {syncLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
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
              className={`tap-chip min-h-[38px] px-2.5 rounded-xl border inline-flex items-center gap-1.5 cursor-pointer ${
                notificationPermission === 'granted'
                  ? 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <Bell
                className={`w-4 h-4 ${
                  notificationPermission === 'granted'
                    ? 'text-emerald-600'
                    : notificationPermission === 'denied'
                      ? 'text-slate-400'
                      : 'text-amber-600'
                }`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline text-xs font-semibold whitespace-nowrap">
                {notificationPermission === 'granted'
                  ? 'Notifications On'
                  : notificationPermission === 'denied'
                    ? 'Notifications Blocked'
                    : 'Enable Notifications'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                unlockClinicAudio();
                setSoundMuted((m) => !m);
              }}
              aria-label={soundMuted ? 'Unmute clinic alerts' : 'Mute clinic alerts'}
              className="tap-chip min-h-[38px] min-w-[38px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center justify-center cursor-pointer"
            >
              {soundMuted ? (
                <VolumeX className="w-4 h-4 text-slate-400" aria-hidden="true" />
              ) : (
                <Volume2 className="w-4 h-4 text-teal-700" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleLockSwitch}
              className="tap-chip min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Switch Desk
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-4">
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
        {activeStaff.role === 'doctor' && (
          <DoctorWorkspace
            staff={activeStaff}
            staffList={clinicData.staff}
            visits={clinicData.visits}
            patients={clinicData.patients}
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
            onFetchPatientHistory={fetchPatientHistory}
            onUpdatePatient={updatePatientRecord}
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
            onOpenPrintReceipt={(visit, invoice) =>
              setPrintState({ mode: 'receipt', visit, invoice })
            }
          />
        )}

        {activeStaff.role === 'receptionist' && (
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
            onOpenPrintReceipt={(visit, invoice) =>
              setPrintState({ mode: 'receipt', visit, invoice })
            }
          />
        )}

        {activeStaff.role === 'super_admin' && (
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

      {printState && (
        <Suspense fallback={null}>
          <PrintSheetModal
            mode={printState.mode}
            visit={printState.visit}
            invoice={printState.invoice}
            staffList={clinicData.staff}
            staffFetch={staffFetch}
            onClose={() => setPrintState(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
