import { sql } from 'drizzle-orm';
import { db } from './index.ts';
import type {
  ClinicExpenseRecord,
  ClinicProfileRecord,
  ConsentFormRecord,
  LabOrderRecord,
  PatientCommunicationRecord,
} from '../types/clinic.ts';

let practoTablesPromise: Promise<void> | null = null;

function wrapError(op: string, error: unknown): Error {
  const msg = error instanceof Error ? error.message : String(error);
  return new Error(`[${op}] ${msg}`);
}

export async function ensurePractoTables(): Promise<void> {
  if (!practoTablesPromise) {
    practoTablesPromise = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS clinic_profiles (
          id serial PRIMARY KEY,
          name text NOT NULL,
          tagline text NOT NULL DEFAULT '',
          profile_type text NOT NULL DEFAULT 'visiting',
          city text NOT NULL DEFAULT '',
          address text NOT NULL DEFAULT '',
          phone text NOT NULL DEFAULT '',
          email text NOT NULL DEFAULT '',
          timings text NOT NULL DEFAULT '10:00 AM - 2:00 PM | 5:00 PM - 8:30 PM',
          default_fee integer NOT NULL DEFAULT 300,
          upi_id text NOT NULL DEFAULT '',
          footer_note text NOT NULL DEFAULT '',
          is_default boolean NOT NULL DEFAULT false,
          is_active boolean NOT NULL DEFAULT true,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS clinic_expenses (
          id serial PRIMARY KEY,
          clinic_profile_id integer,
          expense_date text NOT NULL,
          category text NOT NULL DEFAULT 'Supplies',
          title text NOT NULL,
          amount integer NOT NULL DEFAULT 0,
          payment_mode text NOT NULL DEFAULT 'Cash',
          notes text NOT NULL DEFAULT '',
          recorded_by text NOT NULL DEFAULT '',
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS lab_orders (
          id serial PRIMARY KEY,
          visit_id integer,
          patient_id integer NOT NULL,
          doctor_code text NOT NULL DEFAULT '',
          clinic_profile_id integer,
          test_name text NOT NULL,
          category text NOT NULL DEFAULT 'Pathology',
          lab_name text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'ordered',
          result_notes text NOT NULL DEFAULT '',
          ordered_at timestamp NOT NULL DEFAULT now(),
          updated_at timestamp NOT NULL DEFAULT now()
        )
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS consent_forms (
          id serial PRIMARY KEY,
          patient_id integer NOT NULL,
          visit_id integer,
          doctor_code text NOT NULL DEFAULT '',
          clinic_profile_id integer,
          title text NOT NULL,
          procedure_name text NOT NULL DEFAULT '',
          content text NOT NULL DEFAULT '',
          signed_by text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'signed',
          signed_at timestamp NOT NULL DEFAULT now()
        )
      `);

      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS patient_communications (
          id serial PRIMARY KEY,
          patient_id integer NOT NULL,
          patient_name text NOT NULL DEFAULT '',
          phone text NOT NULL DEFAULT '',
          clinic_profile_id integer,
          channel text NOT NULL DEFAULT 'whatsapp',
          template_type text NOT NULL DEFAULT 'custom',
          message text NOT NULL DEFAULT '',
          status text NOT NULL DEFAULT 'logged',
          rating integer,
          feedback_text text NOT NULL DEFAULT '',
          sent_by text NOT NULL DEFAULT '',
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);

      // Seed the primary clinic profile if none exists yet
      const existing = await db.execute(sql`SELECT id FROM clinic_profiles WHERE is_default = true ORDER BY id ASC LIMIT 1`);
      let primaryId: number | null = existing.rows?.[0] ? Number((existing.rows[0] as { id: number }).id) : null;
      if (!primaryId) {
        const anyRes = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM clinic_profiles`);
        const countRow = anyRes.rows?.[0] as { cnt?: number } | undefined;
        if (!countRow || Number(countRow.cnt ?? 0) === 0) {
          const inserted = await db.execute(sql`
            INSERT INTO clinic_profiles (
              name, tagline, profile_type, city, address, phone, email, timings, default_fee, footer_note, is_default, is_active
            ) VALUES (
              'Chaudhari Skin & Dental Care Clinic',
              'Multispeciality Dermatology & Dental Care',
              'primary',
              'Khamgaon',
              'Shriram Chowk, Farshi Road, near Dr. Chande Clinic, Shivalay Vihar, Khamgaon, Maharashtra 444303',
              '',
              '',
              '10:00 AM - 2:00 PM | 5:30 PM - 8:30 PM',
              300,
              'Thank you for visiting Chaudhari Skin & Dental Care Clinic.',
              true,
              true
            ) RETURNING id
          `);
          primaryId = inserted.rows?.[0] ? Number((inserted.rows[0] as { id: number }).id) : null;
        } else {
          const firstRes = await db.execute(sql`SELECT id FROM clinic_profiles ORDER BY id ASC LIMIT 1`);
          primaryId = firstRes.rows?.[0] ? Number((firstRes.rows[0] as { id: number }).id) : null;
        }
      }

      // Ensure clinic_profile_id exists on core tables for strict multi-profile isolation
      for (const tbl of ['patients', 'visits', 'invoices', 'appointments'] as const) {
        try {
          const colCheck = await db.execute(sql`
            SELECT 1 FROM information_schema.columns
            WHERE table_name = ${tbl} AND column_name = 'clinic_profile_id'
            LIMIT 1
          `);
          if (!colCheck.rows?.length) {
            await db.execute(sql.raw(`ALTER TABLE ${tbl} ADD COLUMN IF NOT EXISTS clinic_profile_id integer`));
            if (primaryId) {
              await db.execute(sql.raw(`UPDATE ${tbl} SET clinic_profile_id = ${primaryId} WHERE clinic_profile_id IS NULL`));
            }
          }
        } catch (err) {
          console.error(`ensurePractoTables migration warning on ${tbl}:`, err);
        }
      }
    })().catch((error) => {
      practoTablesPromise = null;
      throw wrapError('ensurePractoTables', error);
    });
  }
  return practoTablesPromise;
}

function mapProfile(r: Record<string, unknown>): ClinicProfileRecord {
  return {
    id: Number(r.id),
    name: String(r.name ?? ''),
    tagline: String(r.tagline ?? ''),
    profileType: r.profile_type === 'primary' ? 'primary' : 'visiting',
    city: String(r.city ?? ''),
    address: String(r.address ?? ''),
    phone: String(r.phone ?? ''),
    email: String(r.email ?? ''),
    timings: String(r.timings ?? ''),
    defaultFee: Number(r.default_fee ?? 300),
    upiId: String(r.upi_id ?? ''),
    footerNote: String(r.footer_note ?? ''),
    isDefault: Boolean(r.is_default),
    isActive: r.is_active !== false,
    createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
  };
}

export async function listClinicProfiles(includeInactive = false): Promise<ClinicProfileRecord[]> {
  await ensurePractoTables();
  const res = includeInactive
    ? await db.execute(sql`SELECT * FROM clinic_profiles ORDER BY is_default DESC, profile_type ASC, id ASC`)
    : await db.execute(sql`SELECT * FROM clinic_profiles WHERE is_active = true ORDER BY is_default DESC, profile_type ASC, id ASC`);
  return (res.rows ?? []).map((row) => mapProfile(row as Record<string, unknown>));
}

export async function createClinicProfile(input: {
  name: string;
  tagline?: string;
  profileType?: 'primary' | 'visiting';
  city: string;
  address?: string;
  phone?: string;
  email?: string;
  timings?: string;
  defaultFee?: number;
  upiId?: string;
  footerNote?: string;
}): Promise<ClinicProfileRecord> {
  await ensurePractoTables();
  const res = await db.execute(sql`
    INSERT INTO clinic_profiles (
      name, tagline, profile_type, city, address, phone, email, timings, default_fee, upi_id, footer_note, is_default, is_active
    ) VALUES (
      ${input.name.trim()},
      ${(input.tagline ?? '').trim()},
      ${input.profileType === 'primary' ? 'primary' : 'visiting'},
      ${input.city.trim()},
      ${(input.address ?? '').trim()},
      ${(input.phone ?? '').trim()},
      ${(input.email ?? '').trim()},
      ${(input.timings ?? '10:00 AM - 2:00 PM | 5:00 PM - 8:00 PM').trim()},
      ${Math.max(0, Number(input.defaultFee ?? 300) || 300)},
      ${(input.upiId ?? '').trim()},
      ${(input.footerNote ?? '').trim()},
      false,
      true
    )
    RETURNING *
  `);
  return mapProfile(res.rows[0] as Record<string, unknown>);
}

export async function updateClinicProfile(
  id: number,
  input: Partial<{
    name: string;
    tagline: string;
    city: string;
    address: string;
    phone: string;
    email: string;
    timings: string;
    defaultFee: number;
    upiId: string;
    footerNote: string;
    isActive: boolean;
  }>,
): Promise<ClinicProfileRecord | null> {
  await ensurePractoTables();
  const existing = await db.execute(sql`SELECT * FROM clinic_profiles WHERE id = ${id}`);
  if (!existing.rows?.[0]) return null;
  const cur = existing.rows[0] as Record<string, unknown>;
  const res = await db.execute(sql`
    UPDATE clinic_profiles SET
      name = ${input.name !== undefined ? input.name.trim() : String(cur.name ?? '')},
      tagline = ${input.tagline !== undefined ? input.tagline.trim() : String(cur.tagline ?? '')},
      city = ${input.city !== undefined ? input.city.trim() : String(cur.city ?? '')},
      address = ${input.address !== undefined ? input.address.trim() : String(cur.address ?? '')},
      phone = ${input.phone !== undefined ? input.phone.trim() : String(cur.phone ?? '')},
      email = ${input.email !== undefined ? input.email.trim() : String(cur.email ?? '')},
      timings = ${input.timings !== undefined ? input.timings.trim() : String(cur.timings ?? '')},
      default_fee = ${input.defaultFee !== undefined ? Math.max(0, Number(input.defaultFee) || 0) : Number(cur.default_fee ?? 300)},
      upi_id = ${input.upiId !== undefined ? input.upiId.trim() : String(cur.upi_id ?? '')},
      footer_note = ${input.footerNote !== undefined ? input.footerNote.trim() : String(cur.footer_note ?? '')},
      is_active = ${input.isActive !== undefined ? Boolean(input.isActive) : cur.is_active !== false}
    WHERE id = ${id}
    RETURNING *
  `);
  return res.rows[0] ? mapProfile(res.rows[0] as Record<string, unknown>) : null;
}

export async function deleteClinicProfile(id: number): Promise<boolean> {
  await ensurePractoTables();
  const existing = await db.execute(sql`SELECT is_default FROM clinic_profiles WHERE id = ${id}`);
  const row = existing.rows?.[0] as { is_default?: boolean } | undefined;
  if (!row || row.is_default) return false;
  await db.execute(sql`DELETE FROM clinic_profiles WHERE id = ${id}`);
  return true;
}

// --- Expenses ---
function mapExpense(r: Record<string, unknown>): ClinicExpenseRecord {
  return {
    id: Number(r.id),
    clinicProfileId: r.clinic_profile_id != null ? Number(r.clinic_profile_id) : null,
    expenseDate: String(r.expense_date ?? ''),
    category: String(r.category ?? 'Supplies'),
    title: String(r.title ?? ''),
    amount: Number(r.amount ?? 0),
    paymentMode: String(r.payment_mode ?? 'Cash'),
    notes: String(r.notes ?? ''),
    recordedBy: String(r.recorded_by ?? ''),
    createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
  };
}

export async function listExpenses(from?: string, to?: string): Promise<ClinicExpenseRecord[]> {
  await ensurePractoTables();
  const res =
    from && to
      ? await db.execute(sql`SELECT * FROM clinic_expenses WHERE expense_date >= ${from} AND expense_date <= ${to} ORDER BY expense_date DESC, id DESC LIMIT 300`)
      : await db.execute(sql`SELECT * FROM clinic_expenses ORDER BY expense_date DESC, id DESC LIMIT 300`);
  return (res.rows ?? []).map((row) => mapExpense(row as Record<string, unknown>));
}

export async function createExpense(input: {
  clinicProfileId?: number | null;
  expenseDate: string;
  category: string;
  title: string;
  amount: number;
  paymentMode?: string;
  notes?: string;
  recordedBy?: string;
}): Promise<ClinicExpenseRecord> {
  await ensurePractoTables();
  const res = await db.execute(sql`
    INSERT INTO clinic_expenses (clinic_profile_id, expense_date, category, title, amount, payment_mode, notes, recorded_by)
    VALUES (
      ${input.clinicProfileId ?? null},
      ${input.expenseDate},
      ${input.category.trim() || 'Supplies'},
      ${input.title.trim()},
      ${Math.max(0, Math.round(Number(input.amount) || 0))},
      ${(input.paymentMode ?? 'Cash').trim()},
      ${(input.notes ?? '').trim()},
      ${(input.recordedBy ?? '').trim()}
    )
    RETURNING *
  `);
  return mapExpense(res.rows[0] as Record<string, unknown>);
}

export async function deleteExpense(id: number): Promise<boolean> {
  await ensurePractoTables();
  const res = await db.execute(sql`DELETE FROM clinic_expenses WHERE id = ${id} RETURNING id`);
  return (res.rows?.length ?? 0) > 0;
}

// --- Lab Orders ---
function mapLabOrder(r: Record<string, unknown>): LabOrderRecord {
  const statusRaw = String(r.status ?? 'ordered');
  const status: LabOrderRecord['status'] =
    statusRaw === 'sample_collected' || statusRaw === 'result_ready' || statusRaw === 'cancelled'
      ? statusRaw
      : 'ordered';
  return {
    id: Number(r.id),
    visitId: r.visit_id != null ? Number(r.visit_id) : null,
    patientId: Number(r.patient_id),
    doctorCode: String(r.doctor_code ?? ''),
    clinicProfileId: r.clinic_profile_id != null ? Number(r.clinic_profile_id) : null,
    testName: String(r.test_name ?? ''),
    category: String(r.category ?? 'Pathology'),
    labName: String(r.lab_name ?? ''),
    status,
    resultNotes: String(r.result_notes ?? ''),
    orderedAt: r.ordered_at ? new Date(String(r.ordered_at)).toISOString() : new Date().toISOString(),
    updatedAt: r.updated_at ? new Date(String(r.updated_at)).toISOString() : new Date().toISOString(),
  };
}

export async function listLabOrders(patientId?: number): Promise<LabOrderRecord[]> {
  await ensurePractoTables();
  const res = patientId
    ? await db.execute(sql`SELECT * FROM lab_orders WHERE patient_id = ${patientId} ORDER BY id DESC LIMIT 200`)
    : await db.execute(sql`SELECT * FROM lab_orders ORDER BY id DESC LIMIT 200`);
  return (res.rows ?? []).map((row) => mapLabOrder(row as Record<string, unknown>));
}

export async function createLabOrder(input: {
  visitId?: number | null;
  patientId: number;
  doctorCode?: string;
  clinicProfileId?: number | null;
  testName: string;
  category?: string;
  labName?: string;
  resultNotes?: string;
}): Promise<LabOrderRecord> {
  await ensurePractoTables();
  const res = await db.execute(sql`
    INSERT INTO lab_orders (visit_id, patient_id, doctor_code, clinic_profile_id, test_name, category, lab_name, status, result_notes)
    VALUES (
      ${input.visitId ?? null},
      ${input.patientId},
      ${(input.doctorCode ?? '').trim()},
      ${input.clinicProfileId ?? null},
      ${input.testName.trim()},
      ${(input.category ?? 'Pathology').trim()},
      ${(input.labName ?? '').trim()},
      'ordered',
      ${(input.resultNotes ?? '').trim()}
    )
    RETURNING *
  `);
  return mapLabOrder(res.rows[0] as Record<string, unknown>);
}

export async function updateLabOrder(
  id: number,
  input: { status?: LabOrderRecord['status']; resultNotes?: string; labName?: string },
): Promise<LabOrderRecord | null> {
  await ensurePractoTables();
  const existing = await db.execute(sql`SELECT * FROM lab_orders WHERE id = ${id}`);
  if (!existing.rows?.[0]) return null;
  const cur = existing.rows[0] as Record<string, unknown>;
  const res = await db.execute(sql`
    UPDATE lab_orders SET
      status = ${input.status ?? String(cur.status ?? 'ordered')},
      result_notes = ${input.resultNotes !== undefined ? input.resultNotes.trim() : String(cur.result_notes ?? '')},
      lab_name = ${input.labName !== undefined ? input.labName.trim() : String(cur.lab_name ?? '')},
      updated_at = now()
    WHERE id = ${id}
    RETURNING *
  `);
  return res.rows[0] ? mapLabOrder(res.rows[0] as Record<string, unknown>) : null;
}

// --- Consent Forms ---
function mapConsent(r: Record<string, unknown>): ConsentFormRecord {
  return {
    id: Number(r.id),
    patientId: Number(r.patient_id),
    visitId: r.visit_id != null ? Number(r.visit_id) : null,
    doctorCode: String(r.doctor_code ?? ''),
    clinicProfileId: r.clinic_profile_id != null ? Number(r.clinic_profile_id) : null,
    title: String(r.title ?? ''),
    procedureName: String(r.procedure_name ?? ''),
    content: String(r.content ?? ''),
    signedBy: String(r.signed_by ?? ''),
    status: r.status === 'pending' ? 'pending' : 'signed',
    signedAt: r.signed_at ? new Date(String(r.signed_at)).toISOString() : new Date().toISOString(),
  };
}

export async function listConsentForms(patientId?: number): Promise<ConsentFormRecord[]> {
  await ensurePractoTables();
  const res = patientId
    ? await db.execute(sql`SELECT * FROM consent_forms WHERE patient_id = ${patientId} ORDER BY id DESC LIMIT 100`)
    : await db.execute(sql`SELECT * FROM consent_forms ORDER BY id DESC LIMIT 100`);
  return (res.rows ?? []).map((row) => mapConsent(row as Record<string, unknown>));
}

export async function createConsentForm(input: {
  patientId: number;
  visitId?: number | null;
  doctorCode?: string;
  clinicProfileId?: number | null;
  title: string;
  procedureName?: string;
  content: string;
  signedBy: string;
}): Promise<ConsentFormRecord> {
  await ensurePractoTables();
  const res = await db.execute(sql`
    INSERT INTO consent_forms (patient_id, visit_id, doctor_code, clinic_profile_id, title, procedure_name, content, signed_by, status)
    VALUES (
      ${input.patientId},
      ${input.visitId ?? null},
      ${(input.doctorCode ?? '').trim()},
      ${input.clinicProfileId ?? null},
      ${input.title.trim()},
      ${(input.procedureName ?? '').trim()},
      ${input.content.trim()},
      ${input.signedBy.trim()},
      ${input.signedBy.trim() ? 'signed' : 'pending'}
    )
    RETURNING *
  `);
  return mapConsent(res.rows[0] as Record<string, unknown>);
}

// --- Patient Communications & Feedback ---
function mapComm(r: Record<string, unknown>): PatientCommunicationRecord {
  const ch = String(r.channel ?? 'whatsapp');
  const channel: PatientCommunicationRecord['channel'] = ch === 'sms' || ch === 'in_app' ? ch : 'whatsapp';
  const tt = String(r.template_type ?? 'custom');
  const templateType: PatientCommunicationRecord['templateType'] =
    tt === 'reminder' || tt === 'follow_up' || tt === 'feedback' ? tt : 'custom';
  const st = String(r.status ?? 'logged');
  const status: PatientCommunicationRecord['status'] = st === 'sent' || st === 'failed' ? st : 'logged';
  return {
    id: Number(r.id),
    patientId: Number(r.patient_id),
    patientName: String(r.patient_name ?? ''),
    phone: String(r.phone ?? ''),
    clinicProfileId: r.clinic_profile_id != null ? Number(r.clinic_profile_id) : null,
    channel,
    templateType,
    message: String(r.message ?? ''),
    status,
    rating: r.rating != null ? Number(r.rating) : null,
    feedbackText: String(r.feedback_text ?? ''),
    sentBy: String(r.sent_by ?? ''),
    createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
  };
}

export async function listCommunications(patientId?: number): Promise<PatientCommunicationRecord[]> {
  await ensurePractoTables();
  const res = patientId
    ? await db.execute(sql`SELECT * FROM patient_communications WHERE patient_id = ${patientId} ORDER BY id DESC LIMIT 200`)
    : await db.execute(sql`SELECT * FROM patient_communications ORDER BY id DESC LIMIT 200`);
  return (res.rows ?? []).map((row) => mapComm(row as Record<string, unknown>));
}

export async function createCommunication(input: {
  patientId: number;
  patientName?: string;
  phone?: string;
  clinicProfileId?: number | null;
  channel?: 'whatsapp' | 'sms' | 'in_app';
  templateType?: 'reminder' | 'follow_up' | 'feedback' | 'custom';
  message: string;
  status?: 'sent' | 'logged' | 'failed';
  rating?: number | null;
  feedbackText?: string;
  sentBy?: string;
}): Promise<PatientCommunicationRecord> {
  await ensurePractoTables();
  const ratingVal =
    input.rating != null && input.rating >= 1 && input.rating <= 5 ? Math.round(input.rating) : null;
  const res = await db.execute(sql`
    INSERT INTO patient_communications (
      patient_id, patient_name, phone, clinic_profile_id, channel, template_type, message, status, rating, feedback_text, sent_by
    ) VALUES (
      ${input.patientId},
      ${(input.patientName ?? '').trim()},
      ${(input.phone ?? '').trim()},
      ${input.clinicProfileId ?? null},
      ${input.channel ?? 'whatsapp'},
      ${input.templateType ?? 'custom'},
      ${input.message.trim()},
      ${input.status ?? 'sent'},
      ${ratingVal},
      ${(input.feedbackText ?? '').trim()},
      ${(input.sentBy ?? '').trim()}
    )
    RETURNING *
  `);
  return mapComm(res.rows[0] as Record<string, unknown>);
}

export async function getPrimaryClinicProfileId(): Promise<number | null> {
  await ensurePractoTables();
  const res = await db.execute(
    sql`SELECT id FROM clinic_profiles ORDER BY is_default DESC, id ASC LIMIT 1`,
  );
  return res.rows?.[0] ? Number((res.rows[0] as { id: number }).id) : null;
}

export async function getProfileScopedIds(profileId: number): Promise<{
  patientIds: Set<number>;
  visitIds: Set<number>;
  invoiceIds: Set<number>;
  appointmentIds: Set<number>;
}> {
  await ensurePractoTables();
  const primaryId = await getPrimaryClinicProfileId();
  const isPrimary = primaryId === profileId;
  const [pRes, vRes, iRes, aRes] = await Promise.all([
    isPrimary
      ? db.execute(sql`SELECT id FROM patients WHERE clinic_profile_id = ${profileId} OR clinic_profile_id IS NULL`)
      : db.execute(sql`SELECT id FROM patients WHERE clinic_profile_id = ${profileId}`),
    isPrimary
      ? db.execute(sql`SELECT id, patient_id FROM visits WHERE clinic_profile_id = ${profileId} OR clinic_profile_id IS NULL`)
      : db.execute(sql`SELECT id, patient_id FROM visits WHERE clinic_profile_id = ${profileId}`),
    isPrimary
      ? db.execute(sql`SELECT id, patient_id FROM invoices WHERE clinic_profile_id = ${profileId} OR clinic_profile_id IS NULL`)
      : db.execute(sql`SELECT id, patient_id FROM invoices WHERE clinic_profile_id = ${profileId}`),
    isPrimary
      ? db.execute(sql`SELECT id, patient_id FROM appointments WHERE clinic_profile_id = ${profileId} OR clinic_profile_id IS NULL`)
      : db.execute(sql`SELECT id, patient_id FROM appointments WHERE clinic_profile_id = ${profileId}`),
  ]);
  const patientIds = new Set((pRes.rows ?? []).map((r) => Number((r as { id: number }).id)));
  for (const r of (vRes.rows ?? []) as Array<{ patient_id?: number }>) {
    if (r.patient_id) patientIds.add(Number(r.patient_id));
  }
  for (const r of (iRes.rows ?? []) as Array<{ patient_id?: number }>) {
    if (r.patient_id) patientIds.add(Number(r.patient_id));
  }
  for (const r of (aRes.rows ?? []) as Array<{ patient_id?: number }>) {
    if (r.patient_id) patientIds.add(Number(r.patient_id));
  }
  return {
    patientIds,
    visitIds: new Set((vRes.rows ?? []).map((r) => Number((r as { id: number }).id))),
    invoiceIds: new Set((iRes.rows ?? []).map((r) => Number((r as { id: number }).id))),
    appointmentIds: new Set((aRes.rows ?? []).map((r) => Number((r as { id: number }).id))),
  };
}

export async function tagRecordProfile(
  table: 'patients' | 'visits' | 'invoices' | 'appointments',
  id: number,
  profileId: number,
): Promise<void> {
  await ensurePractoTables();
  if (table === 'patients') {
    await db.execute(sql`UPDATE patients SET clinic_profile_id = ${profileId} WHERE id = ${id}`);
  } else if (table === 'visits') {
    await db.execute(sql`UPDATE visits SET clinic_profile_id = ${profileId} WHERE id = ${id}`);
  } else if (table === 'invoices') {
    await db.execute(sql`UPDATE invoices SET clinic_profile_id = ${profileId} WHERE id = ${id}`);
  } else if (table === 'appointments') {
    await db.execute(sql`UPDATE appointments SET clinic_profile_id = ${profileId} WHERE id = ${id}`);
  }
}

export async function transferPatientsToProfile(
  patientIds: number[],
  targetProfileId: number,
): Promise<{ movedCount: number; targetProfile: ClinicProfileRecord }> {
  await ensurePractoTables();
  const cleanIds = Array.from(
    new Set(patientIds.filter((id) => Number.isInteger(id) && id > 0)),
  );
  if (cleanIds.length === 0) {
    throw new Error('Select at least one valid patient to transfer.');
  }

  const targetRes = await db.execute(
    sql`SELECT * FROM clinic_profiles WHERE id = ${targetProfileId} AND is_active = true LIMIT 1`,
  );
  if (!targetRes.rows?.length) {
    throw new Error('Target clinic branch not found or inactive.');
  }
  const targetProfile = mapProfile(targetRes.rows[0] as Record<string, unknown>);
  const idListSql = sql.join(
    cleanIds.map((id) => sql`${id}`),
    sql`, `,
  );

  await Promise.all([
    db.execute(sql`UPDATE patients SET clinic_profile_id = ${targetProfileId} WHERE id IN (${idListSql})`),
    db.execute(sql`UPDATE visits SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
    db.execute(sql`UPDATE invoices SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
    db.execute(sql`UPDATE appointments SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
    db.execute(sql`UPDATE lab_orders SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
    db.execute(sql`UPDATE consent_forms SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
    db.execute(sql`UPDATE patient_communications SET clinic_profile_id = ${targetProfileId} WHERE patient_id IN (${idListSql})`),
  ]);

  return { movedCount: cleanIds.length, targetProfile };
}
