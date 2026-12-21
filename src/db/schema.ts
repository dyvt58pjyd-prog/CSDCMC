import {
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface ProcedureItem {
  name: string;
  fee: number;
  tooth?: string;
}

export interface PrescriptionItem {
  medicine: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface InvoiceLineItem {
  label: string;
  amount: number;
  category: 'consultation' | 'procedure' | 'pharmacy';
}

export interface VitalsPayload {
  bp?: string;
  pulse?: string;
  temp?: string;
  weight?: string;
  height?: string;
  spo2?: string;
  bmi?: string;
  bloodSugar?: string;
}

export interface ClinicalFindingsPayload {
  // Skin-specific quick-tap findings
  bodyRegions?: string[];
  morphologies?: string[];
  // Dental-specific findings (legacy quick tags + full React-Advanced-Odontogram state)
  toothChart?: Record<string, string>;
  odontogramPayload?: Record<string, unknown>;
  odontogramSummary?: string[];
  xrayReferenceNote?: string;
  oralHygiene?: string;
  // Practo-style EMR extensions
  vitals?: VitalsPayload;
  clinicalNotes?: string;
  treatmentPlan?: string;
  clinicProfileId?: number;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const staffProfiles = pgTable('staff_profiles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  credentials: text('credentials').notNull(),
  department: text('department').notNull(), // 'skin' | 'dental' | 'reception' | 'admin'
  role: text('role').notNull(), // 'doctor' | 'receptionist' | 'super_admin'
  pinHash: text('pin_hash').notNull(),
  defaultFee: integer('default_fee').notNull().default(300),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const patients = pgTable('patients', {
  id: serial('id').primaryKey(),
  uhid: text('uhid').notNull().unique(),
  fullName: text('full_name').notNull(),
  age: integer('age').notNull(),
  gender: text('gender').notNull(),
  phone: text('phone').notNull(),
  address: text('address').notNull().default(''),
  city: text('city').notNull().default('Khamgaon'),
  allergies: text('allergies').notNull().default(''),
  bloodGroup: text('blood_group').notNull().default(''),
  medicalHistory: text('medical_history').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const visits = pgTable('visits', {
  id: serial('id').primaryKey(),
  tokenNumber: integer('token_number').notNull(),
  visitDate: text('visit_date').notNull(), // YYYY-MM-DD
  patientId: integer('patient_id')
    .references(() => patients.id)
    .notNull(),
  department: text('department').notNull(), // 'skin' | 'dental'
  doctorCode: text('doctor_code').notNull(),
  visitType: text('visit_type').notNull().default('New'), // 'New' | 'Follow-up' | 'Procedure' | 'Referral' | 'Scheduled'
  status: text('status').notNull().default('waiting'), // 'waiting' | 'in_cabin' | 'in_consultation' | 'billing_pending' | 'completed' | 'cancelled' | 'rejected'
  chiefComplaints: jsonb('chief_complaints').$type<string[]>().notNull().default([]),
  clinicalFindings: jsonb('clinical_findings').$type<ClinicalFindingsPayload>().notNull().default({}),
  diagnosis: jsonb('diagnosis').$type<string[]>().notNull().default([]),
  procedures: jsonb('procedures').$type<ProcedureItem[]>().notNull().default([]),
  prescriptions: jsonb('prescriptions').$type<PrescriptionItem[]>().notNull().default([]),
  advice: text('advice').notNull().default(''),
  followUpDays: integer('follow_up_days'),
  followUpDate: text('follow_up_date').notNull().default(''),
  consultationFee: integer('consultation_fee').notNull().default(300),
  notes: text('notes').notNull().default(''),
  checkedInAt: timestamp('checked_in_at').defaultNow().notNull(),
  completedAt: timestamp('completed_at'),
});

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  visitId: integer('visit_id')
    .references(() => visits.id)
    .notNull()
    .unique(),
  patientId: integer('patient_id')
    .references(() => patients.id)
    .notNull(),
  department: text('department').notNull(),
  doctorCode: text('doctor_code').notNull(),
  items: jsonb('items').$type<InvoiceLineItem[]>().notNull().default([]),
  subtotal: integer('subtotal').notNull().default(0),
  discount: integer('discount').notNull().default(0),
  total: integer('total').notNull().default(0),
  paidAmount: integer('paid_amount').notNull().default(0),
  paymentMode: text('payment_mode').notNull().default('Pending'), // 'Pending' | 'Cash' | 'UPI' | 'Card' | 'Split'
  status: text('status').notNull().default('unpaid'), // 'unpaid' | 'partial' | 'paid'
  createdAt: timestamp('created_at').defaultNow().notNull(),
  paidAt: timestamp('paid_at'),
});

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id)
    .notNull(),
  department: text('department').notNull(), // 'skin' | 'dental'
  doctorCode: text('doctor_code').notNull(),
  appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
  timeSlot: text('time_slot').notNull(),
  reason: text('reason').notNull().default(''),
  status: text('status').notNull().default('scheduled'), // 'scheduled' | 'checked_in' | 'cancelled'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clinicalTemplates = pgTable('clinical_templates', {
  id: serial('id').primaryKey(),
  department: text('department').notNull(), // 'skin' | 'dental'
  category: text('category').notNull(), // 'complaint' | 'diagnosis' | 'procedure' | 'rx_bundle'
  title: text('title').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
  defaultFee: integer('default_fee').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const patientAttachments = pgTable('patient_attachments', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => patients.id)
    .notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  category: text('category').notNull().default('other'), // 'report' | 'xray' | 'photo' | 'other'
  storageKey: text('storage_key').notNull(),
  uploadedBy: text('uploaded_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clinicSettings = pgTable('clinic_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  staffCode: text('staff_code').notNull().default(''),
  staffName: text('staff_name').notNull().default(''),
  staffRole: text('staff_role').notNull().default(''),
  action: text('action').notNull(), // 'create' | 'update' | 'delete' | 'payment' | 'login' | ...
  entityType: text('entity_type').notNull(), // 'patient' | 'visit' | 'invoice' | 'appointment' | 'staff' | 'settings' | 'template' | 'attachment' | 'backup'
  entityId: text('entity_id').notNull().default(''),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clinicBackups = pgTable('clinic_backups', {
  id: serial('id').primaryKey(),
  backupDate: text('backup_date').notNull().unique(), // YYYY-MM-DD (IST)
  payload: text('payload').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  tableCounts: jsonb('table_counts').$type<Record<string, number>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const clinicAlerts = pgTable('clinic_alerts', {
  id: serial('id').primaryKey(),
  senderCode: text('sender_code').notNull(),
  senderName: text('sender_name').notNull(),
  targetRole: text('target_role').notNull().default('reception'), // 'reception' | 'doctor' | 'all'
  targetCode: text('target_code').notNull().default(''),
  alertType: text('alert_type').notNull().default('call'), // 'call' | 'command' | 'urgent'
  message: text('message').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'acknowledged'
  acknowledgedBy: text('acknowledged_by').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  acknowledgedAt: timestamp('acknowledged_at'),
});

export const whatsappLogs = pgTable('whatsapp_logs', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().default(0),
  visitId: integer('visit_id').notNull().default(0),
  patientId: integer('patient_id').notNull().default(0),
  patientName: text('patient_name').notNull().default(''),
  phone: text('phone').notNull().default(''),
  docType: text('doc_type').notNull(), // 'bill' | 'rx'
  fileName: text('file_name').notNull().default(''),
  status: text('status').notNull(), // 'sent' | 'failed' | 'not_configured'
  providerMessageId: text('provider_message_id').notNull().default(''),
  errorMessage: text('error_message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
