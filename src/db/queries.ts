import { and, asc, desc, eq, ilike, lt, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  appointments,
  auditLogs,
  clinicAlerts,
  clinicBackups,
  clinicSettings,
  clinicalTemplates,
  invoices,
  patientAttachments,
  patients,
  staffProfiles,
  users,
  visits,
  whatsappLogs,
  type ClinicalFindingsPayload,
  type PrescriptionItem,
  type ProcedureItem,
} from './schema.ts';
import {
  calculateInvoiceTotals,
  computeFollowUpDate,
  findDuplicatePatientMatches,
  formatTitleCaseName,
  getTodayYmd,
} from '../utils/clinicLogic.ts';
import type { InvoicePaymentRecord } from '../types/clinic.ts';

function wrapDbError(context: string, error: unknown): Error {
  console.error(`${context}:`, error);
  const errObj = error as { code?: string; message?: string; cause?: { code?: string; message?: string; detail?: string } } | null;
  const code = errObj?.code || errObj?.cause?.code;
  const detail = errObj?.cause?.detail || errObj?.cause?.message || errObj?.message || '';
  const suffix = [code ? `code ${code}` : '', detail ? detail.slice(0, 140) : ''].filter(Boolean).join(': ');
  return new Error(`Database error in ${context}${suffix ? ` (${suffix})` : ''}.`, { cause: error });
}

export async function getOrCreateUser(uid: string, email: string, displayName: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, displayName })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName },
      })
      .returning();
    return result[0];
  } catch (error) {
    throw wrapDbError('getOrCreateUser', error);
  }
}

export async function listPublicStaffProfiles() {
  try {
    return await db
      .select({
        id: staffProfiles.id,
        code: staffProfiles.code,
        name: staffProfiles.name,
        credentials: staffProfiles.credentials,
        department: staffProfiles.department,
        role: staffProfiles.role,
        defaultFee: staffProfiles.defaultFee,
        isActive: staffProfiles.isActive,
      })
      .from(staffProfiles)
      .orderBy(asc(staffProfiles.id));
  } catch (error) {
    throw wrapDbError('listPublicStaffProfiles', error);
  }
}

export async function getStaffProfileByCode(code: string) {
  try {
    const rows = await db
      .select()
      .from(staffProfiles)
      .where(eq(staffProfiles.code, code))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('getStaffProfileByCode', error);
  }
}

export async function updateStaffProfile(
  code: string,
  updates: {
    pinHash?: string;
    defaultFee?: number;
    isActive?: boolean;
    name?: string;
    credentials?: string;
  },
) {
  try {
    const rows = await db
      .update(staffProfiles)
      .set({ ...updates, updatedAt: new Date() })
      .where(eq(staffProfiles.code, code))
      .returning({
        id: staffProfiles.id,
        code: staffProfiles.code,
        name: staffProfiles.name,
        credentials: staffProfiles.credentials,
        department: staffProfiles.department,
        role: staffProfiles.role,
        defaultFee: staffProfiles.defaultFee,
        isActive: staffProfiles.isActive,
      });
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('updateStaffProfile', error);
  }
}

export async function listPatients(search?: string, department?: 'skin' | 'dental') {
  try {
    const term = search?.trim();
    const deptFilter = department
      ? or(
          sql`exists (select 1 from ${visits} where ${visits.patientId} = ${patients.id} and ${visits.department} = ${department})`,
          sql`exists (select 1 from ${appointments} where ${appointments.patientId} = ${patients.id} and ${appointments.department} = ${department})`,
          sql`exists (select 1 from ${invoices} where ${invoices.patientId} = ${patients.id} and ${invoices.department} = ${department})`,
        )
      : undefined;

    if (term) {
      const pattern = `%${term}%`;
      const searchCond = or(
        ilike(patients.fullName, pattern),
        ilike(patients.phone, pattern),
        ilike(patients.uhid, pattern),
        ilike(patients.city, pattern),
        ilike(patients.address, pattern),
      );
      return await db
        .select()
        .from(patients)
        .where(deptFilter ? and(deptFilter, searchCond) : searchCond)
        .orderBy(desc(patients.id))
        .limit(200);
    }

    if (deptFilter) {
      return await db
        .select()
        .from(patients)
        .where(deptFilter)
        .orderBy(desc(patients.id))
        .limit(500);
    }

    return await db.select().from(patients).orderBy(desc(patients.id)).limit(500);
  } catch (error) {
    throw wrapDbError('listPatients', error);
  }
}

export async function createPatient(input: {
  fullName: string;
  age: number;
  gender: string;
  phone: string;
  address?: string;
  city?: string;
  allergies?: string;
  bloodGroup?: string;
  medicalHistory?: string;
}) {
  try {
    const cleanPhone = input.phone.trim();
    const digitsOnly = cleanPhone.replace(/\D/g, '');
    const tail = digitsOnly.length >= 6 ? digitsOnly.slice(-10) : cleanPhone;
    const candidates = tail
      ? await db
          .select()
          .from(patients)
          .where(ilike(patients.phone, `%${tail.slice(-6)}%`))
          .limit(30)
      : [];

    const { exactMatch } = findDuplicatePatientMatches(candidates, cleanPhone, input.fullName);
    if (exactMatch) {
      const enrichPatch: Partial<{
        address: string;
        allergies: string;
        medicalHistory: string;
      }> = {
        ...(input.address?.trim() && !exactMatch.address
          ? { address: input.address.trim() }
          : {}),
        ...(input.allergies?.trim() && !exactMatch.allergies
          ? { allergies: input.allergies.trim() }
          : {}),
        ...(input.medicalHistory?.trim() && !exactMatch.medicalHistory
          ? { medicalHistory: input.medicalHistory.trim() }
          : {}),
      };
      if (Object.keys(enrichPatch).length === 0) {
        return { patient: exactMatch, reusedExisting: true };
      }
      const enriched = await db
        .update(patients)
        .set(enrichPatch)
        .where(eq(patients.id, exactMatch.id))
        .returning();
      return { patient: enriched[0] ?? exactMatch, reusedExisting: true };
    }

    const countRes = await db
      .select({ maxId: sql<number>`coalesce(max(${patients.id}), 0)` })
      .from(patients);
    const nextNum = Number(countRes[0]?.maxId ?? 0) + 101;
    const year = Number(getTodayYmd().slice(0, 4)); // clinic year in IST, not server local time
    const cleanAge = Number.isFinite(Number(input.age))
      ? Math.max(0, Math.min(120, Math.round(Number(input.age))))
      : 0;
    const insertValues = (uhid: string) => ({
      uhid,
      fullName: formatTitleCaseName(input.fullName.trim()),
      age: cleanAge,
      gender: input.gender || 'Female',
      phone: cleanPhone,
      address: (input.address ?? '').trim(),
      city: (input.city ?? 'Khamgaon').trim() || 'Khamgaon',
      allergies: (input.allergies ?? '').trim(),
      bloodGroup: (input.bloodGroup ?? '').trim(),
      medicalHistory: (input.medicalHistory ?? '').trim(),
    });

    const uhid = `CSD-${year}-${String(nextNum).padStart(4, '0')}`;
    try {
      const rows = await db.insert(patients).values(insertValues(uhid)).returning();
      return { patient: rows[0], reusedExisting: false };
    } catch (insertErr) {
      const code = (insertErr as { code?: string; cause?: { code?: string } } | null)?.code
        ?? (insertErr as { cause?: { code?: string } } | null)?.cause?.code;
      if (code === '23505') {
        const suffix = Math.floor(100 + Math.random() * 900);
        const fallbackUhid = `CSD-${year}-${String(nextNum).padStart(4, '0')}-${suffix}`;
        const rows = await db.insert(patients).values(insertValues(fallbackUhid)).returning();
        return { patient: rows[0], reusedExisting: false };
      }
      throw insertErr;
    }
  } catch (error) {
    throw wrapDbError('createPatient', error);
  }
}

export async function updatePatient(
  id: number,
  updates: {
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
) {
  try {
    const cleanFullName =
      updates.fullName !== undefined ? formatTitleCaseName(updates.fullName.trim()) : undefined;
    if (updates.fullName !== undefined && !cleanFullName) {
      throw new Error('Patient name cannot be empty.');
    }
    const cleanAge =
      updates.age !== undefined && Number.isFinite(Number(updates.age))
        ? Math.max(0, Math.min(120, Math.round(Number(updates.age))))
        : undefined;
    const updatePatch = {
      ...(cleanFullName !== undefined ? { fullName: cleanFullName } : {}),
      ...(cleanAge !== undefined ? { age: cleanAge } : {}),
      ...(updates.gender !== undefined && updates.gender.trim()
        ? { gender: updates.gender.trim() }
        : {}),
      ...(updates.phone !== undefined ? { phone: updates.phone.trim() } : {}),
      ...(updates.address !== undefined ? { address: updates.address.trim() } : {}),
      ...(updates.city !== undefined ? { city: updates.city.trim() || 'Khamgaon' } : {}),
      ...(updates.allergies !== undefined ? { allergies: updates.allergies.trim() } : {}),
      ...(updates.bloodGroup !== undefined ? { bloodGroup: updates.bloodGroup.trim() } : {}),
      ...(updates.medicalHistory !== undefined
        ? { medicalHistory: updates.medicalHistory.trim() }
        : {}),
    };
    if (Object.keys(updatePatch).length === 0) {
      const existingRows = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
      return existingRows[0] ?? null;
    }
    const rows = await db
      .update(patients)
      .set(updatePatch)
      .where(eq(patients.id, id))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('updatePatient', error);
  }
}

export async function deletePatientCascade(id: number) {
  try {
    return await db.transaction(async (tx) => {
      const existingRows = await tx.select().from(patients).where(eq(patients.id, id)).limit(1);
      const existing = existingRows[0];
      if (!existing) return null;

      await tx.delete(invoices).where(eq(invoices.patientId, id));
      await tx.delete(visits).where(eq(visits.patientId, id));
      await tx.delete(appointments).where(eq(appointments.patientId, id));
      await tx.delete(patientAttachments).where(eq(patientAttachments.patientId, id));
      await tx.delete(whatsappLogs).where(eq(whatsappLogs.patientId, id));

      // Clean up optional tables created via practoQueries only if they exist
      // (Check to_regclass first so a missing table never aborts the Postgres transaction.)
      for (const table of ['lab_orders', 'consent_forms', 'patient_communications']) {
        const regRes = await tx.execute(sql.raw(`SELECT to_regclass('public.${table}') AS reg`));
        const regRow = (regRes as unknown as { rows?: Array<{ reg?: string | null }> }).rows?.[0];
        if (regRow?.reg) {
          await tx.execute(sql.raw(`DELETE FROM ${table} WHERE patient_id = ${Number(id)}`));
        }
      }

      const [deleted] = await tx.delete(patients).where(eq(patients.id, id)).returning();
      return deleted ?? existing;
    });
  } catch (error) {
    throw wrapDbError('deletePatientCascade', error);
  }
}

export async function mergePatients(primaryId: number, duplicateId: number) {
  try {
    if (primaryId === duplicateId) {
      throw new Error('Cannot merge a patient record into itself.');
    }
    return await db.transaction(async (tx) => {
      const [primaryRows, dupRows] = await Promise.all([
        tx.select().from(patients).where(eq(patients.id, primaryId)).limit(1),
        tx.select().from(patients).where(eq(patients.id, duplicateId)).limit(1),
      ]);
      const primary = primaryRows[0];
      const dup = dupRows[0];
      if (!primary || !dup) {
        throw new Error('One or both patient records were not found.');
      }

      const patch: Partial<{
        phone: string;
        address: string;
        allergies: string;
        bloodGroup: string;
        medicalHistory: string;
      }> = {
        ...(!primary.phone && dup.phone ? { phone: dup.phone } : {}),
        ...(!primary.address && dup.address ? { address: dup.address } : {}),
        ...(!primary.allergies && dup.allergies ? { allergies: dup.allergies } : {}),
        ...(!primary.bloodGroup && dup.bloodGroup ? { bloodGroup: dup.bloodGroup } : {}),
        ...(!primary.medicalHistory && dup.medicalHistory
          ? { medicalHistory: dup.medicalHistory }
          : {}),
      };

      let updatedPrimary = primary;
      if (Object.keys(patch).length > 0) {
        const res = await tx
          .update(patients)
          .set(patch)
          .where(eq(patients.id, primaryId))
          .returning();
        if (res[0]) updatedPrimary = res[0];
      }

      await tx.update(visits).set({ patientId: primaryId }).where(eq(visits.patientId, duplicateId));
      await tx.update(invoices).set({ patientId: primaryId }).where(eq(invoices.patientId, duplicateId));
      await tx
        .update(appointments)
        .set({ patientId: primaryId })
        .where(eq(appointments.patientId, duplicateId));
      await tx
        .update(patientAttachments)
        .set({ patientId: primaryId })
        .where(eq(patientAttachments.patientId, duplicateId));
      await tx
        .update(whatsappLogs)
        .set({ patientId: primaryId })
        .where(eq(whatsappLogs.patientId, duplicateId));

      for (const table of ['lab_orders', 'consent_forms', 'patient_communications']) {
        const regRes = await tx.execute(sql.raw(`SELECT to_regclass('public.${table}') AS reg`));
        const regRow = (regRes as unknown as { rows?: Array<{ reg?: string | null }> }).rows?.[0];
        if (regRow?.reg) {
          await tx.execute(
            sql.raw(
              `UPDATE ${table} SET patient_id = ${Number(primaryId)} WHERE patient_id = ${Number(duplicateId)}`,
            ),
          );
        }
      }

      await tx.delete(patients).where(eq(patients.id, duplicateId));
      return { primary: updatedPrimary, mergedId: duplicateId, mergedUhid: dup.uhid };
    });
  } catch (error) {
    throw wrapDbError('mergePatients', error);
  }
}

export async function listVisits(date?: string) {
  try {
    const targetDate = date || getTodayYmd();
    const rows = await db
      .select({
        visit: visits,
        patient: patients,
      })
      .from(visits)
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .where(eq(visits.visitDate, targetDate))
      .orderBy(asc(visits.tokenNumber), asc(visits.id));
    return rows.map((r) => ({ ...r.visit, patient: r.patient }));
  } catch (error) {
    throw wrapDbError('listVisits', error);
  }
}

export async function getPatientFullRecord(
  patientId: number,
  department?: 'skin' | 'dental',
) {
  try {
    const visitWhere = department
      ? and(eq(visits.patientId, patientId), eq(visits.department, department))
      : eq(visits.patientId, patientId);
    const invoiceWhere = department
      ? and(eq(invoices.patientId, patientId), eq(invoices.department, department))
      : eq(invoices.patientId, patientId);

    const [visitRows, invoiceRows] = await Promise.all([
      db
        .select()
        .from(visits)
        .where(visitWhere)
        .orderBy(desc(visits.visitDate), desc(visits.id))
        .limit(40),
      db
        .select({
          invoice: invoices,
          patient: patients,
          visit: visits,
        })
        .from(invoices)
        .innerJoin(patients, eq(invoices.patientId, patients.id))
        .innerJoin(visits, eq(invoices.visitId, visits.id))
        .where(invoiceWhere)
        .orderBy(desc(invoices.id))
        .limit(40),
    ]);

    return {
      visits: visitRows,
      invoices: invoiceRows.map((r) => ({
        ...r.invoice,
        patient: r.patient,
        visit: r.visit,
      })),
    };
  } catch (error) {
    throw wrapDbError('getPatientFullRecord', error);
  }
}

export async function getAppointmentById(appointmentId: number) {
  try {
    const rows = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, appointmentId))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('getAppointmentById', error);
  }
}

/** True when the patient has at least one visit or appointment in the department. */
export async function isPatientInDepartment(
  patientId: number,
  department: 'skin' | 'dental',
): Promise<boolean> {
  try {
    const visitRow = await db
      .select({ id: visits.id })
      .from(visits)
      .where(and(eq(visits.patientId, patientId), eq(visits.department, department)))
      .limit(1);
    if (visitRow[0]) return true;
    const apptRow = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(and(eq(appointments.patientId, patientId), eq(appointments.department, department)))
      .limit(1);
    return Boolean(apptRow[0]);
  } catch (error) {
    throw wrapDbError('isPatientInDepartment', error);
  }
}

export async function getVisitById(visitId: number) {
  try {
    const rows = await db
      .select({
        visit: visits,
        patient: patients,
      })
      .from(visits)
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .where(eq(visits.id, visitId))
      .limit(1);
    const first = rows[0];
    if (!first) return null;
    return { ...first.visit, patient: first.patient };
  } catch (error) {
    throw wrapDbError('getVisitById', error);
  }
}

export async function createVisitCheckIn(input: {
  patientId: number;
  department: 'skin' | 'dental';
  doctorCode: string;
  visitType: string;
  chiefComplaints?: string[];
  consultationFee: number;
  notes?: string;
  directExamine?: boolean;
}) {
  try {
    const today = getTodayYmd();
    // Serialize token allocation per day + department with a transaction-scoped advisory lock
    // so two simultaneous check-ins can never get the same token number.
    const inserted = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`visit-token:${today}:${input.department}`}))`,
      );
      const maxTokenRes = await tx
        .select({ maxTok: sql<number>`coalesce(max(${visits.tokenNumber}), 0)` })
        .from(visits)
        .where(and(eq(visits.visitDate, today), eq(visits.department, input.department)));

      const nextToken = Number(maxTokenRes[0]?.maxTok ?? 0) + 1;

      return tx
        .insert(visits)
        .values({
          tokenNumber: nextToken,
          visitDate: today,
          patientId: input.patientId,
          department: input.department,
          doctorCode: input.doctorCode,
          visitType: input.visitType || 'New',
          status: input.directExamine ? 'in_consultation' : 'waiting',
          chiefComplaints: input.chiefComplaints ?? [],
          clinicalFindings: {},
          diagnosis: [],
          procedures: [],
          prescriptions: [],
          consultationFee: Math.max(0, Math.round(input.consultationFee)),
          notes: (input.notes ?? '').trim(),
        })
        .returning();
    });

    return await getVisitById(inserted[0].id);
  } catch (error) {
    throw wrapDbError('createVisitCheckIn', error);
  }
}

export async function updateVisitConsultation(
  visitId: number,
  updates: {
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
  },
) {
  try {
    const existing = await getVisitById(visitId);
    if (!existing) return null;

    const followUpDays =
      updates.followUpDays === undefined ? existing.followUpDays : updates.followUpDays;
    const followUpDate =
      followUpDays && followUpDays > 0
        ? computeFollowUpDate(existing.visitDate, followUpDays)
        : '';

    const completedAt =
      updates.status === 'billing_pending' || updates.status === 'completed'
        ? existing.completedAt ?? new Date()
        : existing.completedAt;

    await db
      .update(visits)
      .set({
        ...(updates.status !== undefined ? { status: updates.status } : {}),
        ...(updates.doctorCode !== undefined ? { doctorCode: updates.doctorCode } : {}),
        ...(updates.chiefComplaints !== undefined
          ? { chiefComplaints: updates.chiefComplaints }
          : {}),
        ...(updates.clinicalFindings !== undefined
          ? { clinicalFindings: updates.clinicalFindings }
          : {}),
        ...(updates.diagnosis !== undefined ? { diagnosis: updates.diagnosis } : {}),
        ...(updates.procedures !== undefined ? { procedures: updates.procedures } : {}),
        ...(updates.prescriptions !== undefined
          ? { prescriptions: updates.prescriptions }
          : {}),
        ...(updates.advice !== undefined ? { advice: updates.advice } : {}),
        ...(updates.consultationFee !== undefined
          ? { consultationFee: Math.max(0, Math.round(updates.consultationFee)) }
          : {}),
        ...(updates.notes !== undefined ? { notes: updates.notes } : {}),
        followUpDays,
        followUpDate,
        completedAt,
      })
      .where(eq(visits.id, visitId));

    return await getVisitById(visitId);
  } catch (error) {
    throw wrapDbError('updateVisitConsultation', error);
  }
}

export async function listAppointments() {
  try {
    const rows = await db
      .select({
        appointment: appointments,
        patient: patients,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .orderBy(asc(appointments.appointmentDate), asc(appointments.id))
      .limit(100);
    return rows.map((r) => ({ ...r.appointment, patient: r.patient }));
  } catch (error) {
    throw wrapDbError('listAppointments', error);
  }
}

export async function createAppointment(input: {
  patientId: number;
  department: 'skin' | 'dental';
  doctorCode: string;
  appointmentDate: string;
  timeSlot: string;
  reason?: string;
}) {
  try {
    const inserted = await db
      .insert(appointments)
      .values({
        patientId: input.patientId,
        department: input.department,
        doctorCode: input.doctorCode,
        appointmentDate: input.appointmentDate,
        timeSlot: input.timeSlot,
        reason: (input.reason ?? '').trim(),
        status: 'scheduled',
      })
      .returning();

    const rows = await db
      .select({
        appointment: appointments,
        patient: patients,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(eq(appointments.id, inserted[0].id))
      .limit(1);

    const first = rows[0];
    return first ? { ...first.appointment, patient: first.patient } : null;
  } catch (error) {
    throw wrapDbError('createAppointment', error);
  }
}

export async function updateAppointmentStatus(
  appointmentId: number,
  status: 'scheduled' | 'checked_in' | 'cancelled',
) {
  try {
    const updated = await db
      .update(appointments)
      .set({ status })
      .where(eq(appointments.id, appointmentId))
      .returning();
    if (!updated[0]) return null;

    const rows = await db
      .select({
        appointment: appointments,
        patient: patients,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .where(eq(appointments.id, appointmentId))
      .limit(1);
    const first = rows[0];
    return first ? { ...first.appointment, patient: first.patient } : null;
  } catch (error) {
    throw wrapDbError('updateAppointmentStatus', error);
  }
}

function toInvoicePayment(r: Record<string, unknown>): InvoicePaymentRecord {
  const created = r['created_at'];
  return {
    id: Number(r['id']),
    invoiceId: Number(r['invoice_id']),
    amount: Number(r['amount'] ?? 0),
    paymentMode: String(r['payment_mode'] ?? 'Cash'),
    paidOn: String(r['paid_on'] ?? ''),
    receivedBy: String(r['received_by'] ?? ''),
    note: String(r['note'] ?? ''),
    createdAt:
      created instanceof Date ? created.toISOString() : String(created ?? ''),
  };
}

/** Payment history per invoice, so collections are summed by payment date and mode. */
async function paymentsForInvoices(
  invoiceIds: number[],
): Promise<Map<number, InvoicePaymentRecord[]>> {
  const map = new Map<number, InvoicePaymentRecord[]>();
  if (invoiceIds.length === 0) return map;
  await ensureOpsTables();
  const idList = sql.join(
    invoiceIds.map((id) => sql`${id}`),
    sql`, `,
  );
  const res = await db.execute(
    sql`SELECT * FROM invoice_payments WHERE invoice_id IN (${idList}) ORDER BY id ASC`,
  );
  for (const row of (res.rows ?? []) as Array<Record<string, unknown>>) {
    const p = toInvoicePayment(row);
    const list = map.get(p.invoiceId) ?? [];
    list.push(p);
    map.set(p.invoiceId, list);
  }
  return map;
}

export async function upsertInvoiceForVisit(visitId: number) {
  try {
    await ensureOpsTables();
    const visit = await getVisitById(visitId);
    if (!visit) return null;

    const totals = calculateInvoiceTotals(visit.consultationFee, visit.procedures, 0);
    const existingRows = await db
      .select()
      .from(invoices)
      .where(eq(invoices.visitId, visitId))
      .limit(1);

    if (existingRows[0]) {
      const prev = existingRows[0];
      const prevDiscount = Math.max(0, Math.round(prev.discount || 0));
      const newDiscount = Math.min(totals.subtotal, prevDiscount);
      const newTotal = Math.max(0, totals.subtotal - newDiscount);
      const newPaid = Math.min(prev.paidAmount, newTotal);
      const adjustment = newPaid - prev.paidAmount; // negative when total dropped below paid amount
      if (adjustment !== 0) {
        // Record the refund/adjustment in payment history so the ledger still equals paidAmount.
        await db.execute(sql`
          INSERT INTO invoice_payments (invoice_id, amount, payment_mode, paid_on, received_by, note)
          VALUES (${prev.id}, ${adjustment}, ${prev.paymentMode || 'Cash'}, ${getTodayYmd()}, 'system', 'Bill adjusted (total reduced)')
        `);
      }
      const newStatus = newPaid >= newTotal ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

      const updated = await db
        .update(invoices)
        .set({
          doctorCode: visit.doctorCode,
          items: totals.items,
          subtotal: totals.subtotal,
          discount: newDiscount,
          total: newTotal,
          paidAmount: newPaid,
          status: newStatus,
          paidAt: newStatus === 'paid' ? prev.paidAt ?? new Date() : null,
        })
        .where(eq(invoices.id, prev.id))
        .returning();
      return { ...updated[0], patient: visit.patient, visit };
    }

    const countRes = await db
      .select({ maxId: sql<number>`coalesce(max(${invoices.id}), 0)` })
      .from(invoices);
    const seq = Number(countRes[0]?.maxId ?? 0) + 1;
    const baseInvNum = `INV-${visit.visitDate.replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;

    const insertValues = (invNum: string) => ({
      invoiceNumber: invNum,
      visitId: visit.id,
      patientId: visit.patientId,
      department: visit.department,
      doctorCode: visit.doctorCode,
      items: totals.items,
      subtotal: totals.subtotal,
      discount: 0,
      total: totals.total,
      paidAmount: 0,
      paymentMode: 'Pending',
      status: 'unpaid' as const,
    });

    let inserted;
    try {
      const rows = await db.insert(invoices).values(insertValues(baseInvNum)).returning();
      inserted = rows[0];
    } catch (insertErr) {
      const code =
        (insertErr as { code?: string; cause?: { code?: string } } | null)?.code ??
        (insertErr as { code?: string; cause?: { code?: string } } | null)?.cause?.code;
      if (code === '23505') {
        const fallbackNum = `${baseInvNum}-${Math.floor(100 + Math.random() * 900)}`;
        const rows = await db.insert(invoices).values(insertValues(fallbackNum)).returning();
        inserted = rows[0];
      } else {
        throw insertErr;
      }
    }

    return { ...inserted, patient: visit.patient, visit };
  } catch (error) {
    throw wrapDbError('upsertInvoiceForVisit', error);
  }
}

export async function listInvoices() {
  try {
    await ensureOpsTables();
    const rows = await db
      .select({
        invoice: invoices,
        patient: patients,
        visit: visits,
      })
      .from(invoices)
      .innerJoin(patients, eq(invoices.patientId, patients.id))
      .innerJoin(visits, eq(invoices.visitId, visits.id))
      .orderBy(desc(invoices.id))
      .limit(5000);

    const paymentsMap = await paymentsForInvoices(rows.map((r) => r.invoice.id));
    return rows.map((r) => ({
      ...r.invoice,
      patient: r.patient,
      visit: r.visit,
      payments: paymentsMap.get(r.invoice.id) ?? [],
    }));
  } catch (error) {
    throw wrapDbError('listInvoices', error);
  }
}

export async function getInvoiceById(invoiceId: number) {
  try {
    const rows = await db
      .select({
        invoice: invoices,
        patient: patients,
        visit: visits,
      })
      .from(invoices)
      .innerJoin(patients, eq(invoices.patientId, patients.id))
      .innerJoin(visits, eq(invoices.visitId, visits.id))
      .where(eq(invoices.id, invoiceId))
      .limit(1);

    const r = rows[0];
    if (!r) return null;
    const paymentsMap = await paymentsForInvoices([r.invoice.id]);
    return {
      ...r.invoice,
      patient: r.patient,
      visit: r.visit,
      payments: paymentsMap.get(r.invoice.id) ?? [],
    };
  } catch (error) {
    throw wrapDbError('getInvoiceById', error);
  }
}

/**
 * Settle or adjust a bill. `paidAmount` is the cumulative paid total for the invoice.
 * The difference against money already recorded is written as a payment (or refund) row
 * in invoice_payments with today's clinic date, so collection reports stay exact.
 */
export async function settleInvoicePayment(
  invoiceId: number,
  input: {
    discount: number;
    paidAmount: number;
    paymentMode: string;
    note?: string;
    receivedBy?: string;
  },
) {
  try {
    await ensureOpsTables();
    const modeRaw = (input.paymentMode || 'Cash').trim() || 'Cash';
    const paidOn = getTodayYmd();
    const receivedBy = (input.receivedBy ?? '').trim();
    const note = (input.note ?? '').trim().slice(0, 200);

    await db.transaction(async (tx) => {
      const locked = await tx.execute(
        sql`SELECT * FROM invoices WHERE id = ${invoiceId} FOR UPDATE`,
      );
      const row = (locked.rows?.[0] ?? null) as Record<string, unknown> | null;
      if (!row) return;

      const subtotal = Number(row['subtotal'] ?? 0);
      const visitId = Number(row['visit_id']);
      const prevPaid = Number(row['paid_amount'] ?? 0);
      const prevMode = String(row['payment_mode'] ?? 'Pending');
      const prevPaidAt = row['paid_at'] ? new Date(String(row['paid_at'])) : null;

      const cleanDiscount = Math.min(subtotal, Math.max(0, Math.round(input.discount || 0)));
      const total = Math.max(0, subtotal - cleanDiscount);
      const targetPaid = Math.min(total, Math.max(0, Math.round(input.paidAmount || 0)));
      const delta = targetPaid - prevPaid;

      if (delta !== 0) {
        await tx.execute(sql`
          INSERT INTO invoice_payments (invoice_id, amount, payment_mode, paid_on, received_by, note)
          VALUES (
            ${invoiceId},
            ${delta},
            ${delta < 0 ? prevMode : modeRaw},
            ${paidOn},
            ${receivedBy},
            ${delta < 0 ? note || 'Refund / adjustment' : note}
          )
        `);
      } else if (targetPaid > 0 && modeRaw !== prevMode && prevMode !== 'Split') {
        // Mode correction for money already recorded (no new money).
        await tx.execute(sql`
          UPDATE invoice_payments SET payment_mode = ${modeRaw} WHERE invoice_id = ${invoiceId}
        `);
      }

      const modesRes = await tx.execute(sql`
        SELECT DISTINCT payment_mode FROM invoice_payments
        WHERE invoice_id = ${invoiceId} AND amount > 0
      `);
      const modes = ((modesRes.rows ?? []) as Array<Record<string, unknown>>).map((m) =>
        String(m['payment_mode'] ?? ''),
      );
      const paymentMode =
        targetPaid <= 0
          ? 'Pending'
          : modes.length > 1
            ? 'Split'
            : modes[0] || modeRaw;
      const status = targetPaid >= total ? 'paid' : targetPaid > 0 ? 'partial' : 'unpaid';
      const paidAt = status === 'paid' ? prevPaidAt ?? new Date() : null;

      await tx.execute(sql`
        UPDATE invoices
        SET discount = ${cleanDiscount},
            total = ${total},
            paid_amount = ${targetPaid},
            payment_mode = ${paymentMode},
            status = ${status},
            paid_at = ${paidAt}
        WHERE id = ${invoiceId}
      `);

      if (status === 'paid') {
        await tx
          .update(visits)
          .set({ status: 'completed', completedAt: new Date() })
          .where(eq(visits.id, visitId));
      }
    });

    return await getInvoiceById(invoiceId);
  } catch (error) {
    throw wrapDbError('settleInvoicePayment', error);
  }
}

export async function listClinicalTemplates() {
  try {
    return await db
      .select()
      .from(clinicalTemplates)
      .orderBy(
        asc(clinicalTemplates.department),
        asc(clinicalTemplates.category),
        asc(clinicalTemplates.sortOrder),
        asc(clinicalTemplates.id),
      );
  } catch (error) {
    throw wrapDbError('listClinicalTemplates', error);
  }
}

export async function createClinicalTemplate(input: {
  department: 'skin' | 'dental';
  category: 'complaint' | 'diagnosis' | 'procedure' | 'rx_bundle';
  title: string;
  payload?: Record<string, unknown>;
  defaultFee?: number;
}) {
  try {
    const rows = await db
      .insert(clinicalTemplates)
      .values({
        department: input.department,
        category: input.category,
        title: input.title.trim(),
        payload: input.payload ?? {},
        defaultFee: Math.max(0, Math.round(input.defaultFee ?? 0)),
        sortOrder: 99,
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('createClinicalTemplate', error);
  }
}

export async function deleteClinicalTemplate(id: number) {
  try {
    await db.delete(clinicalTemplates).where(eq(clinicalTemplates.id, id));
    return { deletedId: id };
  } catch (error) {
    throw wrapDbError('deleteClinicalTemplate', error);
  }
}

export async function listClinicAlerts() {
  try {
    return await db
      .select()
      .from(clinicAlerts)
      .orderBy(desc(clinicAlerts.id))
      .limit(25);
  } catch (error) {
    throw wrapDbError('listClinicAlerts', error);
  }
}

export async function createClinicAlert(input: {
  senderCode: string;
  senderName: string;
  targetRole: string;
  targetCode?: string;
  alertType?: 'call' | 'command' | 'urgent';
  message: string;
}) {
  try {
    const rows = await db
      .insert(clinicAlerts)
      .values({
        senderCode: input.senderCode,
        senderName: input.senderName,
        targetRole: input.targetRole || 'reception',
        targetCode: input.targetCode || '',
        alertType: input.alertType || 'call',
        message: input.message.trim(),
        status: 'active',
        acknowledgedBy: '',
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('createClinicAlert', error);
  }
}

export async function acknowledgeClinicAlert(id: number, acknowledgedBy: string) {
  try {
    const rows = await db
      .update(clinicAlerts)
      .set({
        status: 'acknowledged',
        acknowledgedBy,
        acknowledgedAt: new Date(),
      })
      .where(eq(clinicAlerts.id, id))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('acknowledgeClinicAlert', error);
  }
}

export async function getClinicSettings(): Promise<Record<string, string>> {
  try {
    const rows = await db.select().from(clinicSettings);
    const out: Record<string, string> = {};
    for (const row of rows) {
      out[row.key] = row.value;
    }
    return out;
  } catch (error) {
    throw wrapDbError('getClinicSettings', error);
  }
}

export async function saveClinicSettings(values: Record<string, string>) {
  try {
    for (const [key, value] of Object.entries(values)) {
      await db
        .insert(clinicSettings)
        .values({ key, value, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: clinicSettings.key,
          set: { value, updatedAt: new Date() },
        });
    }
    return await getClinicSettings();
  } catch (error) {
    throw wrapDbError('saveClinicSettings', error);
  }
}

export async function listPatientAttachments(patientId: number) {
  try {
    return await db
      .select()
      .from(patientAttachments)
      .where(eq(patientAttachments.patientId, patientId))
      .orderBy(desc(patientAttachments.id))
      .limit(100);
  } catch (error) {
    throw wrapDbError('listPatientAttachments', error);
  }
}

export async function createPatientAttachment(input: {
  patientId: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  category: string;
  storageKey: string;
  uploadedBy: string;
}) {
  try {
    const rows = await db
      .insert(patientAttachments)
      .values({
        patientId: input.patientId,
        fileName: input.fileName,
        mimeType: input.mimeType,
        sizeBytes: Math.max(0, Math.round(input.sizeBytes)),
        category: input.category,
        storageKey: input.storageKey,
        uploadedBy: input.uploadedBy,
      })
      .returning();
    return rows[0];
  } catch (error) {
    throw wrapDbError('createPatientAttachment', error);
  }
}

export async function getPatientAttachment(id: number) {
  try {
    const rows = await db
      .select()
      .from(patientAttachments)
      .where(eq(patientAttachments.id, id))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('getPatientAttachment', error);
  }
}

export async function deletePatientAttachment(id: number) {
  try {
    const rows = await db
      .delete(patientAttachments)
      .where(eq(patientAttachments.id, id))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('deletePatientAttachment', error);
  }
}

let opsTablesPromise: Promise<void> | null = null;

export async function ensureOpsTables(): Promise<void> {
  if (!opsTablesPromise) {
    opsTablesPromise = (async () => {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS audit_logs (
          id serial PRIMARY KEY,
          staff_code text NOT NULL DEFAULT '',
          staff_name text NOT NULL DEFAULT '',
          staff_role text NOT NULL DEFAULT '',
          action text NOT NULL,
          entity_type text NOT NULL,
          entity_id text NOT NULL DEFAULT '',
          summary text NOT NULL,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS clinic_backups (
          id serial PRIMARY KEY,
          backup_date text NOT NULL UNIQUE,
          payload text NOT NULL,
          size_bytes integer NOT NULL DEFAULT 0,
          table_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS whatsapp_logs (
          id serial PRIMARY KEY,
          invoice_id integer NOT NULL DEFAULT 0,
          visit_id integer NOT NULL DEFAULT 0,
          patient_id integer NOT NULL DEFAULT 0,
          patient_name text NOT NULL DEFAULT '',
          phone text NOT NULL DEFAULT '',
          doc_type text NOT NULL,
          file_name text NOT NULL DEFAULT '',
          status text NOT NULL,
          provider_message_id text NOT NULL DEFAULT '',
          error_message text NOT NULL DEFAULT '',
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      // Payment history: one row per money-in (positive) or refund/adjustment (negative).
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS invoice_payments (
          id serial PRIMARY KEY,
          invoice_id integer NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
          amount integer NOT NULL,
          payment_mode text NOT NULL DEFAULT 'Cash',
          paid_on text NOT NULL,
          received_by text NOT NULL DEFAULT '',
          note text NOT NULL DEFAULT '',
          created_at timestamp NOT NULL DEFAULT now()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS invoice_payments_invoice_idx ON invoice_payments(invoice_id)
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS invoice_payments_paid_on_idx ON invoice_payments(paid_on)
      `);
      // One-time backfill: old paid invoices get one payment row on their paid date (IST).
      await db.execute(sql`
        INSERT INTO invoice_payments (invoice_id, amount, payment_mode, paid_on, received_by, note)
        SELECT
          i.id,
          i.paid_amount,
          COALESCE(NULLIF(i.payment_mode, ''), 'Cash'),
          to_char((COALESCE(i.paid_at, i.created_at) AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD'),
          'Migration',
          'Opening balance migrated'
        FROM invoices i
        WHERE i.paid_amount > 0
          AND NOT EXISTS (SELECT 1 FROM invoice_payments p WHERE p.invoice_id = i.id)
      `);
    })().catch((error) => {
      opsTablesPromise = null;
      throw wrapDbError('ensureOpsTables', error);
    });
  }
  return opsTablesPromise;
}

export interface AuditLogRecord {
  id: number;
  staffCode: string;
  staffName: string;
  staffRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt: Date | string;
}

export async function createAuditLog(input: {
  staffCode: string;
  staffName: string;
  staffRole: string;
  action: string;
  entityType: string;
  entityId?: string;
  summary: string;
}): Promise<AuditLogRecord | null> {
  try {
    await ensureOpsTables();
    const rows = await db
      .insert(auditLogs)
      .values({
        staffCode: input.staffCode || 'system',
        staffName: input.staffName || 'System',
        staffRole: input.staffRole || 'system',
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? '',
        summary: input.summary,
      })
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    // Audit logging must never break the main clinic action.
    console.error('createAuditLog:', error);
    return null;
  }
}

export async function listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
  try {
    await ensureOpsTables();
    const safeLimit = Math.min(500, Math.max(1, Math.round(limit)));
    return await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.id))
      .limit(safeLimit);
  } catch (error) {
    throw wrapDbError('listAuditLogs', error);
  }
}

const BACKUP_TABLES = [
  'patients',
  'visits',
  'invoices',
  'invoicePayments',
  'appointments',
  'clinicalTemplates',
  'patientAttachments',
  'clinicSettings',
  'clinicAlerts',
  'staffProfiles',
] as const;

export async function buildClinicBackupSnapshot() {
  await ensureOpsTables();
  const [
    patientRows,
    visitRows,
    invoiceRows,
    appointmentRows,
    templateRows,
    attachmentRows,
    settingRows,
    alertRows,
    staffRows,
    paymentRes,
  ] = await Promise.all([
    db.select().from(patients),
    db.select().from(visits),
    db.select().from(invoices),
    db.select().from(appointments),
    db.select().from(clinicalTemplates),
    db.select().from(patientAttachments),
    db.select().from(clinicSettings),
    db.select().from(clinicAlerts),
    db.select().from(staffProfiles),
    db.execute(sql`SELECT * FROM invoice_payments ORDER BY id ASC`),
  ]);
  const tables: Record<string, unknown[]> = {
    patients: patientRows,
    visits: visitRows,
    invoices: invoiceRows,
    invoicePayments: (paymentRes.rows ?? []) as unknown[],
    appointments: appointmentRows,
    clinicalTemplates: templateRows,
    patientAttachments: attachmentRows,
    clinicSettings: settingRows,
    clinicAlerts: alertRows,
    staffProfiles: staffRows,
  };
  const counts: Record<string, number> = {};
  for (const name of BACKUP_TABLES) {
    counts[name] = tables[name]?.length ?? 0;
  }
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    backupDate: getTodayYmd(),
    clinic: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
    tables,
    counts,
  };
}

export interface ClinicBackupMeta {
  id: number;
  backupDate: string;
  sizeBytes: number;
  tableCounts: Record<string, number>;
  createdAt: Date | string;
}

export async function runClinicBackup(): Promise<ClinicBackupMeta> {
  try {
    await ensureOpsTables();
    const snapshot = await buildClinicBackupSnapshot();
    const payload = JSON.stringify(snapshot);
    const sizeBytes = Buffer.byteLength(payload, 'utf8');
    const backupDate = snapshot.backupDate;
    const metaSelect = {
      id: clinicBackups.id,
      backupDate: clinicBackups.backupDate,
      sizeBytes: clinicBackups.sizeBytes,
      tableCounts: clinicBackups.tableCounts,
      createdAt: clinicBackups.createdAt,
    };
    const rows = await db
      .insert(clinicBackups)
      .values({
        backupDate,
        payload,
        sizeBytes,
        tableCounts: snapshot.counts,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: clinicBackups.backupDate,
        set: { payload, sizeBytes, tableCounts: snapshot.counts, createdAt: new Date() },
      })
      .returning(metaSelect);

    // Keep the last 45 daily backups and prune older ones.
    const cutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const cutoffYmd = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(cutoff);
    await db.delete(clinicBackups).where(lt(clinicBackups.backupDate, cutoffYmd));

    return rows[0];
  } catch (error) {
    throw wrapDbError('runClinicBackup', error);
  }
}

export async function listClinicBackups(): Promise<ClinicBackupMeta[]> {
  try {
    await ensureOpsTables();
    return await db
      .select({
        id: clinicBackups.id,
        backupDate: clinicBackups.backupDate,
        sizeBytes: clinicBackups.sizeBytes,
        tableCounts: clinicBackups.tableCounts,
        createdAt: clinicBackups.createdAt,
      })
      .from(clinicBackups)
      .orderBy(desc(clinicBackups.backupDate))
      .limit(45);
  } catch (error) {
    throw wrapDbError('listClinicBackups', error);
  }
}

export async function getClinicBackupByDate(backupDate: string) {
  try {
    await ensureOpsTables();
    const rows = await db
      .select()
      .from(clinicBackups)
      .where(eq(clinicBackups.backupDate, backupDate))
      .limit(1);
    return rows[0] ?? null;
  } catch (error) {
    throw wrapDbError('getClinicBackupByDate', error);
  }
}

export async function listTodayVisitsForDisplay() {
  try {
    return await db
      .select({
        id: visits.id,
        tokenNumber: visits.tokenNumber,
        department: visits.department,
        doctorCode: visits.doctorCode,
        status: visits.status,
        patientName: patients.fullName,
      })
      .from(visits)
      .innerJoin(patients, eq(visits.patientId, patients.id))
      .where(eq(visits.visitDate, getTodayYmd()))
      .orderBy(asc(visits.tokenNumber), asc(visits.id));
  } catch (error) {
    throw wrapDbError('listTodayVisitsForDisplay', error);
  }
}

export async function createWhatsAppLog(input: {
  invoiceId: number;
  visitId: number;
  patientId: number;
  patientName: string;
  phone: string;
  docType: 'bill' | 'rx';
  fileName: string;
  status: 'sent' | 'failed' | 'not_configured';
  providerMessageId?: string;
  errorMessage?: string;
}) {
  try {
    await ensureOpsTables();
    const rows = await db
      .insert(whatsappLogs)
      .values({
        invoiceId: input.invoiceId,
        visitId: input.visitId,
        patientId: input.patientId,
        patientName: input.patientName,
        phone: input.phone,
        docType: input.docType,
        fileName: input.fileName,
        status: input.status,
        providerMessageId: input.providerMessageId ?? '',
        errorMessage: input.errorMessage ?? '',
      })
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    console.error('createWhatsAppLog:', error);
    return null;
  }
}

export async function listWhatsAppLogs(limit = 60) {
  try {
    await ensureOpsTables();
    const capped = Math.min(200, Math.max(1, Math.round(limit)));
    return await db
      .select()
      .from(whatsappLogs)
      .orderBy(desc(whatsappLogs.id))
      .limit(capped);
  } catch (error) {
    throw wrapDbError('listWhatsAppLogs', error);
  }
}

export interface PastVisitEntryInput {
  visitDate: string; // YYYY-MM-DD
  patientId?: number;
  patient?: {
    fullName: string;
    age: number;
    gender: string;
    phone: string;
    address?: string;
    city?: string;
    allergies?: string;
    bloodGroup?: string;
    medicalHistory?: string;
  };
  department: 'skin' | 'dental';
  doctorCode: string;
  visitType?: string;
  chiefComplaints?: string[];
  diagnosis?: string[];
  procedures?: ProcedureItem[];
  prescriptions?: PrescriptionItem[];
  advice?: string;
  consultationFee: number;
  discount?: number;
  paymentMode?: string;
  createPaidInvoice?: boolean;
  notes?: string;
}

export async function createPastVisitEntry(input: PastVisitEntryInput) {
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.visitDate)) {
      throw new Error('Visit date must be in YYYY-MM-DD format.');
    }

    let resolvedPatient: typeof patients.$inferSelect | undefined;
    let reusedExistingPatient = true;

    if (input.patientId && Number.isInteger(input.patientId) && input.patientId > 0) {
      const rows = await db
        .select()
        .from(patients)
        .where(eq(patients.id, input.patientId))
        .limit(1);
      resolvedPatient = rows[0];
      if (!resolvedPatient) {
        throw new Error(`Patient #${input.patientId} not found.`);
      }
    } else if (input.patient && input.patient.fullName.trim()) {
      const created = await createPatient({
        fullName: input.patient.fullName,
        age: Number.isFinite(Number(input.patient.age)) ? Number(input.patient.age) : 0,
        gender: input.patient.gender || 'Female',
        phone: (input.patient.phone ?? '').trim(),
        address: input.patient.address,
        city: input.patient.city,
        allergies: input.patient.allergies,
        bloodGroup: input.patient.bloodGroup,
        medicalHistory: input.patient.medicalHistory,
      });
      resolvedPatient = created.patient;
      reusedExistingPatient = created.reusedExisting;
    } else {
      throw new Error('Either an existing patientId or patient details with fullName is required.');
    }

    const pastTimestamp = new Date(`${input.visitDate}T12:00:00+05:30`);
    const cleanProcedures: ProcedureItem[] = (input.procedures ?? [])
      .filter((p) => p && p.name.trim())
      .map((p) => ({
        name: p.name.trim(),
        fee: Math.max(0, Math.round(Number(p.fee) || 0)),
        ...(p.tooth?.trim() ? { tooth: p.tooth.trim() } : {}),
      }));
    const cleanDiagnosis = (input.diagnosis ?? []).map((d) => d.trim()).filter(Boolean);
    const cleanComplaints = (input.chiefComplaints ?? []).map((c) => c.trim()).filter(Boolean);
    const cleanConsultFee = Math.max(0, Math.round(Number(input.consultationFee) || 0));

    const insertedVisitRows = await db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`visit-token:${input.visitDate}:${input.department}`}))`,
      );
      const maxTokenRes = await tx
        .select({ maxTok: sql<number>`coalesce(max(${visits.tokenNumber}), 0)` })
        .from(visits)
        .where(and(eq(visits.visitDate, input.visitDate), eq(visits.department, input.department)));
      const nextToken = Number(maxTokenRes[0]?.maxTok ?? 0) + 1;
      return tx
        .insert(visits)
        .values({
          tokenNumber: nextToken,
          visitDate: input.visitDate,
          patientId: resolvedPatient.id,
          department: input.department,
          doctorCode: input.doctorCode,
          visitType: input.visitType || 'New',
          status: 'completed',
          chiefComplaints: cleanComplaints,
          clinicalFindings: {},
          diagnosis: cleanDiagnosis,
          procedures: cleanProcedures,
          prescriptions: input.prescriptions ?? [],
          advice: (input.advice ?? '').trim(),
          followUpDays: null,
          followUpDate: '',
          consultationFee: cleanConsultFee,
          notes: (input.notes ?? '').trim(),
          checkedInAt: pastTimestamp,
          completedAt: pastTimestamp,
        })
        .returning();
    });

    const visit = await getVisitById(insertedVisitRows[0].id);
    if (!visit) {
      throw new Error('Failed to load created past visit.');
    }

    let invoice = null;
    const totals = calculateInvoiceTotals(cleanConsultFee, cleanProcedures, input.discount ?? 0);
    const shouldCreateInvoice = input.createPaidInvoice !== false && totals.subtotal > 0;

    if (shouldCreateInvoice) {
      const countRes = await db
        .select({ maxId: sql<number>`coalesce(max(${invoices.id}), 0)` })
        .from(invoices);
      const seq = Number(countRes[0]?.maxId ?? 0) + 1;
      const baseInvNum = `INV-${input.visitDate.replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
      const paymentMode = (input.paymentMode ?? 'Cash').trim() || 'Cash';

      const insertInvoiceValues = (invNum: string) => ({
        invoiceNumber: invNum,
        visitId: visit.id,
        patientId: resolvedPatient.id,
        department: visit.department,
        doctorCode: visit.doctorCode,
        items: totals.items,
        subtotal: totals.subtotal,
        discount: totals.discount,
        total: totals.total,
        paidAmount: totals.total,
        paymentMode,
        status: 'paid' as const,
        createdAt: pastTimestamp,
        paidAt: pastTimestamp,
      });

      let invRow;
      try {
        const invRows = await db.insert(invoices).values(insertInvoiceValues(baseInvNum)).returning();
        invRow = invRows[0];
      } catch (invErr) {
        const code = (invErr as { code?: string; cause?: { code?: string } } | null)?.code
          ?? (invErr as { cause?: { code?: string } } | null)?.cause?.code;
        if (code === '23505') {
          const fallbackInvNum = `${baseInvNum}-${Math.floor(100 + Math.random() * 900)}`;
          const invRows = await db.insert(invoices).values(insertInvoiceValues(fallbackInvNum)).returning();
          invRow = invRows[0];
        } else {
          throw invErr;
        }
      }

      if (invRow) {
        await ensureOpsTables();
        await db.execute(sql`
          INSERT INTO invoice_payments (invoice_id, amount, payment_mode, paid_on, received_by, note)
          VALUES (${invRow.id}, ${invRow.paidAmount}, ${paymentMode}, ${input.visitDate}, 'Past entry', 'Backdated paid bill')
        `);
        invoice = { ...invRow, patient: visit.patient, visit };
      }
    }

    return {
      visit,
      patient: resolvedPatient,
      reusedExistingPatient,
      invoice,
    };
  } catch (error) {
    throw wrapDbError('createPastVisitEntry', error);
  }
}
