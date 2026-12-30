import { sql } from 'drizzle-orm';
import type { Express, NextFunction, RequestHandler, Request, Response } from 'express';
import { db } from '../db/index.ts';
import {
  createClinicProfile,
  createCommunication,
  createConsentForm,
  createExpense,
  createLabOrder,
  deleteClinicProfile,
  deleteExpense,
  ensurePractoTables,
  listClinicProfiles,
  listCommunications,
  listConsentForms,
  listExpenses,
  listLabOrders,
  updateClinicProfile,
  updateLabOrder,
} from '../db/practoQueries.ts';
import type { StaffSessionPayload } from './pinAuth.ts';

interface StaffAuthRequest extends Request {
  staff?: StaffSessionPayload;
}

type LogAuditFn = (
  staff: StaffSessionPayload | null,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
) => Promise<void>;

export function registerPractoRoutes(
  app: Express,
  requireStaffSession: RequestHandler,
  logAudit: LogAuditFn,
): void {
  // Role gate for routes that must not be open to every logged-in staff member.
  const allowRoles =
    (roles: string[]): RequestHandler =>
    (req: Request, res: Response, next: NextFunction) => {
      const staff = (req as StaffAuthRequest).staff;
      if (!staff || !roles.includes(staff.role)) {
        res.status(403).json({ error: 'You do not have permission for this action.' });
        return;
      }
      next();
    };
  const adminOrDoctor = allowRoles(['super_admin', 'doctor']);
  const adminOnly = allowRoles(['super_admin']);
  const clinicalOrFrontDesk = allowRoles(['super_admin', 'doctor', 'receptionist']);
  // --- Clinic Profiles (Primary + Visiting Cities) ---
  app.get('/api/clinic-profiles', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const includeInactive = req.query.all === '1' && req.staff?.role === 'super_admin';
      const profiles = await listClinicProfiles(includeInactive);
      res.json({ profiles });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to load clinic profiles') });
    }
  });

  app.post('/api/clinic-profiles', requireStaffSession, adminOnly, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const name = String(body.name ?? '').trim();
      const city = String(body.city ?? '').trim();
      if (!name || !city) {
        res.status(400).json({ error: 'Clinic name and city are required' });
        return;
      }
      const profile = await createClinicProfile({
        name,
        city,
        tagline: typeof body.tagline === 'string' ? body.tagline : '',
        profileType: 'visiting',
        address: typeof body.address === 'string' ? body.address : '',
        phone: typeof body.phone === 'string' ? body.phone : '',
        email: typeof body.email === 'string' ? body.email : '',
        timings: typeof body.timings === 'string' ? body.timings : undefined,
        defaultFee: Number(body.defaultFee ?? 300) || 300,
        upiId: typeof body.upiId === 'string' ? body.upiId : '',
        footerNote: typeof body.footerNote === 'string' ? body.footerNote : '',
      });
      await logAudit(req.staff ?? null, 'create', 'clinic_profile', String(profile.id), `Created visiting clinic profile "${profile.name}" (${profile.city}).`);
      res.status(201).json({ profile });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to create clinic profile') });
    }
  });

  app.patch('/api/clinic-profiles/:id', requireStaffSession, adminOnly, async (req: StaffAuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid profile id' });
        return;
      }
      const body = req.body as Record<string, unknown>;
      const profile = await updateClinicProfile(id, {
        name: typeof body.name === 'string' ? body.name : undefined,
        tagline: typeof body.tagline === 'string' ? body.tagline : undefined,
        city: typeof body.city === 'string' ? body.city : undefined,
        address: typeof body.address === 'string' ? body.address : undefined,
        phone: typeof body.phone === 'string' ? body.phone : undefined,
        email: typeof body.email === 'string' ? body.email : undefined,
        timings: typeof body.timings === 'string' ? body.timings : undefined,
        defaultFee: body.defaultFee !== undefined ? Number(body.defaultFee) : undefined,
        upiId: typeof body.upiId === 'string' ? body.upiId : undefined,
        footerNote: typeof body.footerNote === 'string' ? body.footerNote : undefined,
        isActive: typeof body.isActive === 'boolean' ? body.isActive : undefined,
      });
      if (!profile) {
        res.status(404).json({ error: 'Clinic profile not found' });
        return;
      }
      await logAudit(req.staff ?? null, 'update', 'clinic_profile', String(id), `Updated clinic profile "${profile.name}" (${profile.city}).`);
      res.json({ profile });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to update clinic profile') });
    }
  });

  app.delete('/api/clinic-profiles/:id', requireStaffSession, adminOnly, async (req: StaffAuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid profile id' });
        return;
      }
      const deleted = await deleteClinicProfile(id);
      if (!deleted) {
        res.status(400).json({ error: 'Primary clinic profile cannot be deleted or profile not found.' });
        return;
      }
      await logAudit(req.staff ?? null, 'delete', 'clinic_profile', String(id), `Deleted visiting clinic profile #${id}.`);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to delete clinic profile') });
    }
  });

  // --- Expenses ---
  app.get('/api/expenses', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const from = typeof req.query.from === 'string' ? req.query.from : undefined;
      const to = typeof req.query.to === 'string' ? req.query.to : undefined;
      const expenses = await listExpenses(from, to);
      res.json({ expenses });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to load expenses') });
    }
  });

  app.post('/api/expenses', requireStaffSession, clinicalOrFrontDesk, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const title = String(body.title ?? '').trim();
      const amount = Number(body.amount ?? 0);
      const expenseDate = String(body.expenseDate ?? '').trim();
      if (!title || !expenseDate || !Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ error: 'Title, date, and positive amount are required' });
        return;
      }
      const expense = await createExpense({
        clinicProfileId: body.clinicProfileId != null ? Number(body.clinicProfileId) : null,
        expenseDate,
        category: typeof body.category === 'string' ? body.category : 'Supplies',
        title,
        amount,
        paymentMode: typeof body.paymentMode === 'string' ? body.paymentMode : 'Cash',
        notes: typeof body.notes === 'string' ? body.notes : '',
        recordedBy: req.staff?.name ?? '',
      });
      await logAudit(req.staff ?? null, 'create', 'expense', String(expense.id), `Recorded expense "${expense.title}" (₹${expense.amount}).`);
      res.status(201).json({ expense });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to create expense') });
    }
  });

  app.delete('/api/expenses/:id', requireStaffSession, adminOrDoctor, async (req: StaffAuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const ok = await deleteExpense(id);
      if (!ok) {
        res.status(404).json({ error: 'Expense not found' });
        return;
      }
      await logAudit(req.staff ?? null, 'delete', 'expense', String(id), `Deleted expense #${id}.`);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to delete expense') });
    }
  });

  // --- Lab Orders ---
  app.get('/api/lab-orders', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
      const labOrders = await listLabOrders(Number.isFinite(patientId) ? patientId : undefined);
      res.json({ labOrders });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to load lab orders') });
    }
  });

  app.post('/api/lab-orders', requireStaffSession, adminOrDoctor, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const patientId = Number(body.patientId);
      const testName = String(body.testName ?? '').trim();
      if (!Number.isFinite(patientId) || !testName) {
        res.status(400).json({ error: 'Patient and test name are required' });
        return;
      }
      const labOrder = await createLabOrder({
        visitId: body.visitId != null ? Number(body.visitId) : null,
        patientId,
        doctorCode: req.staff?.code ?? String(body.doctorCode ?? ''),
        clinicProfileId: body.clinicProfileId != null ? Number(body.clinicProfileId) : null,
        testName,
        category: typeof body.category === 'string' ? body.category : 'Pathology',
        labName: typeof body.labName === 'string' ? body.labName : '',
        resultNotes: typeof body.resultNotes === 'string' ? body.resultNotes : '',
      });
      await logAudit(req.staff ?? null, 'create', 'lab_order', String(labOrder.id), `Ordered "${labOrder.testName}" for patient #${patientId}.`);
      res.status(201).json({ labOrder });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to create lab order') });
    }
  });

  app.patch('/api/lab-orders/:id', requireStaffSession, adminOrDoctor, async (req: StaffAuthRequest, res: Response) => {
    try {
      const id = Number(req.params.id);
      const body = req.body as Record<string, unknown>;
      const status =
        body.status === 'ordered' ||
        body.status === 'sample_collected' ||
        body.status === 'result_ready' ||
        body.status === 'cancelled'
          ? body.status
          : undefined;
      const labOrder = await updateLabOrder(id, {
        status,
        resultNotes: typeof body.resultNotes === 'string' ? body.resultNotes : undefined,
        labName: typeof body.labName === 'string' ? body.labName : undefined,
      });
      if (!labOrder) {
        res.status(404).json({ error: 'Lab order not found' });
        return;
      }
      res.json({ labOrder });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to update lab order') });
    }
  });

  // --- Consent Forms ---
  app.get('/api/consent-forms', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
      const consentForms = await listConsentForms(Number.isFinite(patientId) ? patientId : undefined);
      res.json({ consentForms });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to load consent forms') });
    }
  });

  app.post('/api/consent-forms', requireStaffSession, adminOrDoctor, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const patientId = Number(body.patientId);
      const title = String(body.title ?? '').trim();
      const content = String(body.content ?? '').trim();
      const signedBy = String(body.signedBy ?? '').trim();
      if (!Number.isFinite(patientId) || !title || !content) {
        res.status(400).json({ error: 'Patient, title, and consent text are required' });
        return;
      }
      const consentForm = await createConsentForm({
        patientId,
        visitId: body.visitId != null ? Number(body.visitId) : null,
        doctorCode: req.staff?.code ?? String(body.doctorCode ?? ''),
        clinicProfileId: body.clinicProfileId != null ? Number(body.clinicProfileId) : null,
        title,
        procedureName: typeof body.procedureName === 'string' ? body.procedureName : '',
        content,
        signedBy,
      });
      await logAudit(req.staff ?? null, 'create', 'consent_form', String(consentForm.id), `Saved consent "${consentForm.title}" for patient #${patientId}.`);
      res.status(201).json({ consentForm });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to save consent form') });
    }
  });

  // --- Patient Communications & Feedback ---
  app.get('/api/communications', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const patientId = req.query.patientId ? Number(req.query.patientId) : undefined;
      const communications = await listCommunications(Number.isFinite(patientId) ? patientId : undefined);
      res.json({ communications });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to load communications') });
    }
  });

  app.post('/api/communications', requireStaffSession, clinicalOrFrontDesk, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as Record<string, unknown>;
      const patientId = Number(body.patientId);
      const message = String(body.message ?? '').trim();
      if (!Number.isFinite(patientId) || !message) {
        res.status(400).json({ error: 'Patient and message are required' });
        return;
      }
      const channel = body.channel === 'sms' || body.channel === 'in_app' ? body.channel : 'whatsapp';
      const templateType =
        body.templateType === 'reminder' || body.templateType === 'follow_up' || body.templateType === 'feedback'
          ? body.templateType
          : 'custom';
      const communication = await createCommunication({
        patientId,
        patientName: typeof body.patientName === 'string' ? body.patientName : '',
        phone: typeof body.phone === 'string' ? body.phone : '',
        clinicProfileId: body.clinicProfileId != null ? Number(body.clinicProfileId) : null,
        channel,
        templateType,
        message,
        status: body.status === 'logged' || body.status === 'failed' ? body.status : 'sent',
        rating: body.rating != null ? Number(body.rating) : null,
        feedbackText: typeof body.feedbackText === 'string' ? body.feedbackText : '',
        sentBy: req.staff?.name ?? '',
      });
      res.status(201).json({ communication });
    } catch (error) {
      res.status(500).json({ error: (console.error('[api]', error), 'Failed to save communication') });
    }
  });

  // --- Super Admin: Start Fresh (Reset all transactional/patient data) ---
  app.post('/api/admin/reset-fresh', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Admin can reset clinic data.' });
        return;
      }
      const body = req.body as { confirmText?: string };
      if (String(body.confirmText ?? '').trim().toUpperCase() !== 'RESET CLINIC') {
        res.status(400).json({ error: 'Please type RESET CLINIC to confirm.' });
        return;
      }
      await ensurePractoTables();
      await db.execute(sql`
        TRUNCATE TABLE
          invoice_payments,
          patient_communications,
          consent_forms,
          lab_orders,
          clinic_expenses,
          patient_attachments,
          whatsapp_logs,
          clinic_alerts,
          invoices,
          visits,
          appointments,
          audit_logs,
          patients
        RESTART IDENTITY CASCADE
      `);
      await logAudit(
        req.staff,
        'delete',
        'clinic',
        'reset_fresh',
        'Clinic data reset to fresh state (patients, visits, invoices, appointments, photos, expenses, and logs cleared; staff/templates/settings/profiles kept).',
      );
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({
        error: (console.error('[api]', error), 'Failed to reset clinic data'),
      });
    }
  });
}
