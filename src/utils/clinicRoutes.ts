import type { StaffRole } from '../types/clinic.ts';

export type DoctorPage = 'queue' | 'consult' | 'patients' | 'schedule';
export type ReceptionPage = 'desk' | 'billing' | 'appointments' | 'patients';
export type AdminPage = 'overview' | 'staff' | 'templates' | 'patients';

export interface ResolvedClinicRoute {
  path: string;
  pageTitle: string;
  section: 'login' | 'doctor' | 'reception' | 'admin';
  doctorPage: DoctorPage;
  receptionPage: ReceptionPage;
  adminPage: AdminPage;
}

export function getDefaultPathForRole(role: StaffRole): string {
  if (role === 'doctor') return '/doctor/queue';
  if (role === 'receptionist') return '/reception/desk';
  return '/admin/overview';
}

export function resolveClinicRoute(
  pathname: string,
  activeRole: StaffRole | null,
): ResolvedClinicRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';

  if (!activeRole) {
    return {
      path: clean.startsWith('/login') ? clean : '/login',
      pageTitle: 'Staff Login · Chaudhari Skin & Dental Care Clinic',
      section: 'login',
      doctorPage: 'queue',
      receptionPage: 'desk',
      adminPage: 'overview',
    };
  }

  if (activeRole === 'doctor') {
    let doctorPage: DoctorPage = 'queue';
    let title = 'OPD Queue · Doctor Cabin';
    if (clean === '/doctor/consult') {
      doctorPage = 'consult';
      title = 'Consultation & Chart · Doctor Cabin';
    } else if (clean === '/doctor/records') {
      doctorPage = 'patients';
      title = 'Patient Records & Receipts · Doctor Cabin';
    } else if (clean === '/doctor/schedule') {
      doctorPage = 'schedule';
      title = 'Appointments & Follow-Ups · Doctor Cabin';
    }
    const targetPath =
      doctorPage === 'patients'
        ? '/doctor/records'
        : doctorPage === 'schedule'
          ? '/doctor/schedule'
          : doctorPage === 'consult'
            ? '/doctor/consult'
            : '/doctor/queue';
    return {
      path: targetPath,
      pageTitle: `${title} · Chaudhari Clinic`,
      section: 'doctor',
      doctorPage,
      receptionPage: 'desk',
      adminPage: 'overview',
    };
  }

  if (activeRole === 'receptionist') {
    let receptionPage: ReceptionPage = 'desk';
    let title = 'OPD Check-In & Queue · Reception Desk';
    if (clean === '/reception/billing') {
      receptionPage = 'billing';
      title = 'Billing & Receipts · Reception Desk';
    } else if (clean === '/reception/appointments') {
      receptionPage = 'appointments';
      title = 'Appointments · Reception Desk';
    } else if (clean === '/reception/patients') {
      receptionPage = 'patients';
      title = 'Patients & Receipts · Reception Desk';
    }
    const targetPath =
      receptionPage === 'billing'
        ? '/reception/billing'
        : receptionPage === 'appointments'
          ? '/reception/appointments'
          : receptionPage === 'patients'
            ? '/reception/patients'
            : '/reception/desk';
    return {
      path: targetPath,
      pageTitle: `${title} · Chaudhari Clinic`,
      section: 'reception',
      doctorPage: 'queue',
      receptionPage,
      adminPage: 'overview',
    };
  }

  // super_admin
  let adminPage: AdminPage = 'overview';
  let title = 'Clinic Analytics & Neon Cloud · Super Admin';
  if (clean === '/admin/staff') {
    adminPage = 'staff';
    title = 'Doctors & PIN Access · Super Admin';
  } else if (clean === '/admin/templates') {
    adminPage = 'templates';
    title = 'Clinical Templates · Super Admin';
  } else if (clean === '/admin/patients') {
    adminPage = 'patients';
    title = 'Patient Records · Super Admin';
  }
  const targetPath =
    adminPage === 'staff'
      ? '/admin/staff'
      : adminPage === 'templates'
        ? '/admin/templates'
        : adminPage === 'patients'
          ? '/admin/patients'
          : '/admin/overview';
  return {
    path: targetPath,
    pageTitle: `${title} · Chaudhari Clinic`,
    section: 'admin',
    doctorPage: 'queue',
    receptionPage: 'desk',
    adminPage,
  };
}
