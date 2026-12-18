import type {
  ClinicalFindingsPayload,
  InvoiceLineItem,
  PrescriptionItem,
  ProcedureItem,
} from '../db/schema.ts';

export type Department = 'skin' | 'dental';
export type StaffRole = 'doctor' | 'receptionist' | 'super_admin';

export interface StaffProfile {
  id: number;
  code: string;
  name: string;
  credentials: string;
  department: 'skin' | 'dental' | 'reception' | 'admin';
  role: StaffRole;
  defaultFee: number;
  isActive: boolean;
}

export interface PatientRecord {
  id: number;
  uhid: string;
  fullName: string;
  age: number;
  gender: string;
  phone: string;
  address: string;
  city: string;
  allergies: string;
  bloodGroup: string;
  medicalHistory: string;
  createdAt: string;
}

export interface VisitRecord {
  id: number;
  tokenNumber: number;
  visitDate: string;
  patientId: number;
  department: Department;
  doctorCode: string;
  visitType: string;
  status: 'waiting' | 'in_cabin' | 'in_consultation' | 'billing_pending' | 'completed' | 'cancelled' | 'rejected';
  chiefComplaints: string[];
  clinicalFindings: ClinicalFindingsPayload;
  diagnosis: string[];
  procedures: ProcedureItem[];
  prescriptions: PrescriptionItem[];
  advice: string;
  followUpDays: number | null;
  followUpDate: string;
  consultationFee: number;
  notes: string;
  checkedInAt: string;
  completedAt: string | null;
  patient: PatientRecord;
}

export interface InvoiceRecord {
  id: number;
  invoiceNumber: string;
  visitId: number;
  patientId: number;
  department: Department;
  doctorCode: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discount: number;
  total: number;
  paidAmount: number;
  paymentMode: string;
  status: 'unpaid' | 'partial' | 'paid';
  createdAt: string;
  paidAt: string | null;
  patient: PatientRecord;
  visit: Omit<VisitRecord, 'patient'>;
}

export interface AppointmentRecord {
  id: number;
  patientId: number;
  department: Department;
  doctorCode: string;
  appointmentDate: string;
  timeSlot: string;
  reason: string;
  status: 'scheduled' | 'checked_in' | 'cancelled';
  createdAt: string;
  patient: PatientRecord;
}

export interface ClinicAlertRecord {
  id: number;
  senderCode: string;
  senderName: string;
  targetRole: string;
  targetCode: string;
  alertType: 'call' | 'command' | 'urgent';
  message: string;
  status: 'active' | 'acknowledged';
  acknowledgedBy: string;
  createdAt: string;
  acknowledgedAt: string | null;
}

export interface ClinicalTemplate {
  id: number;
  department: Department;
  category: 'complaint' | 'diagnosis' | 'procedure' | 'rx_bundle';
  title: string;
  payload: {
    items?: PrescriptionItem[];
  };
  defaultFee: number;
  sortOrder: number;
}

export interface WhatsAppLogRecord {
  id: number;
  invoiceId: number;
  visitId: number;
  patientId: number;
  patientName: string;
  phone: string;
  docType: 'bill' | 'rx';
  fileName: string;
  status: 'sent' | 'failed' | 'not_configured';
  providerMessageId: string;
  errorMessage: string;
  createdAt: string;
}

export interface ClinicBootstrapPayload {
  clinic: {
    name: string;
    location: string;
    today: string;
    supportsWs?: boolean;
  };
  staff: StaffProfile[];
  templates: ClinicalTemplate[];
  visits: VisitRecord[];
  patients: PatientRecord[];
  invoices: InvoiceRecord[];
  appointments: AppointmentRecord[];
  alerts: ClinicAlertRecord[];
}
