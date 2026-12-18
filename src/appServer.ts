import './services/loadEnv.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { PrescriptionItem, ProcedureItem } from './db/schema.ts';
import {
  hashPin,
  signStaffToken,
  verifyPin,
  verifyStaffToken,
  type StaffSessionPayload,
} from './services/pinAuth.ts';
import { ensureClinicSeeded } from './db/seedData.ts';
import {
  acknowledgeClinicAlert,
  createAppointment,
  createClinicAlert,
  createClinicalTemplate,
  createPatient,
  createPatientAttachment,
  createVisitCheckIn,
  deleteClinicalTemplate,
  deletePatientAttachment,
  getClinicSettings,
  getPatientAttachment,
  getPatientFullRecord,
  getStaffProfileByCode,
  getVisitById,
  listAppointments,
  listClinicAlerts,
  listClinicalTemplates,
  listInvoices,
  listPatientAttachments,
  listPatients,
  listPublicStaffProfiles,
  listTodayVisitsForDisplay,
  listVisits,
  saveClinicSettings,
  settleInvoicePayment,
  updateAppointmentStatus,
  updatePatient,
  updateStaffProfile,
  updateVisitConsultation,
  upsertInvoiceForVisit,
} from './db/queries.ts';
import {
  buildPatientFileKey,
  deletePatientFile,
  getPatientFileSignedUrl,
  isPatientStorageConfigured,
  putPatientFile,
} from './services/storage.ts';
import { canStaffManageVisit, getTodayYmd } from './utils/clinicLogic.ts';
import {
  generatePatientCareSheet,
  getNeonServicesHealth,
  invokeClinicPulseFunction,
  listAiGatewayModels,
  sealClinicAlertsQuery,
  upsertNeonAuthUser,
  verifyNeonAuthJwt,
} from './services/neonServices.ts';

export interface StaffAuthRequest extends Request {
  staff?: StaffSessionPayload;
}

export interface ClinicAppOptions {
  broadcastEvent?: (type: string, payload: unknown) => void;
  supportsWs?: boolean;
}

const requireStaffSession = (
  req: StaffAuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  const authHeader = req.headers.authorization;
  const bearer =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
  const fallbackHeader =
    typeof req.headers['x-staff-token'] === 'string'
      ? req.headers['x-staff-token'].trim()
      : '';
  const token = bearer || fallbackHeader;

  if (!token) {
    res.status(401).json({ error: 'Staff PIN login required' });
    return;
  }
  const verified = verifyStaffToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired staff PIN session' });
    return;
  }
  req.staff = verified;
  next();
};

export function createClinicApp(options: ClinicAppOptions = {}): express.Express {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  const broadcastEvent = options.broadcastEvent ?? (() => {});
  const supportsWs = Boolean(options.supportsWs);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      clinic: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
      supportsWs,
      neonRealtime: Boolean(process.env['NEON_REALTIME_URL']),
    });
  });

  // Public staff picker directory (non-sensitive profile names & departments only; no PII or PINs)
  app.get('/api/staff/profiles', async (_req: Request, res: Response) => {
    try {
      await ensureClinicSeeded();
      const staff = await listPublicStaffProfiles();
      res.json({
        clinic: {
          name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
          location: 'Khamgaon, Maharashtra',
          today: getTodayYmd(),
          supportsWs,
        },
        staff,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load staff profiles';
      res.status(500).json({ error: message });
    }
  });

  // Pre-configured Profile + 4-Digit PIN Login (Zero Firebase)
  app.post('/api/staff/verify-pin', async (req: Request, res: Response) => {
    try {
      const { code, pin } = req.body as { code?: string; pin?: string };
      if (!code || typeof pin !== 'string' || !/^\d{4,6}$/.test(pin.trim())) {
        res.status(400).json({ error: 'Please enter a valid 4-digit PIN.' });
        return;
      }
      await ensureClinicSeeded();
      const profile = await getStaffProfileByCode(code);
      if (!profile || !profile.isActive) {
        res.status(404).json({ error: 'Staff profile not found or inactive.' });
        return;
      }

      const envAdminPin = process.env['SUPER_ADMIN_PIN']?.trim();
      const pinValid =
        profile.code === 'super_admin' && envAdminPin && /^\d{4,6}$/.test(envAdminPin)
          ? pin.trim() === envAdminPin
          : verifyPin(pin.trim(), profile.pinHash);

      if (!pinValid) {
        res.status(401).json({ error: 'Incorrect PIN. Please try again.' });
        return;
      }

      const staffToken = signStaffToken({
        code: profile.code,
        name: profile.name,
        role: profile.role,
        department: profile.department,
      });

      res.json({
        staffToken,
        staff: {
          id: profile.id,
          code: profile.code,
          name: profile.name,
          credentials: profile.credentials,
          department: profile.department,
          role: profile.role,
          defaultFee: profile.defaultFee,
          isActive: profile.isActive,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'PIN verification failed';
      res.status(500).json({ error: message });
    }
  });

  // Neon Auth (Managed Better Auth) Cloud SSO -> Clinic Director Session Exchange
  app.post('/api/auth/neon-exchange', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization;
      const bearer =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : '';
      const bodyToken =
        typeof (req.body as { token?: unknown })?.token === 'string'
          ? String((req.body as { token: string }).token).trim()
          : '';
      const jwt = bearer || bodyToken;
      if (!jwt) {
        res.status(401).json({ error: 'Neon Auth JWT required' });
        return;
      }

      const verifiedUser = await verifyNeonAuthJwt(jwt);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Invalid or expired Neon Auth token' });
        return;
      }

      await ensureClinicSeeded();
      const dbUser = await upsertNeonAuthUser(verifiedUser);
      const adminProfile = await getStaffProfileByCode('super_admin');
      if (!adminProfile || !adminProfile.isActive) {
        res.status(404).json({ error: 'Clinic Director profile unavailable' });
        return;
      }

      const staffToken = signStaffToken({
        code: adminProfile.code,
        name: adminProfile.name,
        role: adminProfile.role,
        department: adminProfile.department,
      });

      res.json({
        staffToken,
        neonUser: {
          id: dbUser.id,
          uid: dbUser.uid,
          email: dbUser.email,
          displayName: dbUser.displayName,
        },
        staff: {
          id: adminProfile.id,
          code: adminProfile.code,
          name: adminProfile.name,
          credentials: `${adminProfile.credentials} · ${dbUser.email}`,
          department: adminProfile.department,
          role: adminProfile.role,
          defaultFee: adminProfile.defaultFee,
          isActive: adminProfile.isActive,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Neon Auth exchange failed';
      res.status(500).json({ error: message });
    }
  });

  // Authenticated Clinic Workspace Bootstrap
  app.get(
    '/api/clinic/workspace',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        await ensureClinicSeeded();
        const today = getTodayYmd();
        const doctorDept =
          req.staff?.role === 'doctor' &&
          (req.staff.department === 'skin' || req.staff.department === 'dental')
            ? req.staff.department
            : undefined;

        const [
          staff,
          templateList,
          todayVisits,
          patientList,
          invoiceList,
          appointmentList,
          alertList,
        ] = await Promise.all([
          listPublicStaffProfiles(),
          listClinicalTemplates(),
          listVisits(today),
          listPatients(undefined, doctorDept),
          listInvoices(),
          listAppointments(),
          listClinicAlerts(),
        ]);

        res.json({
          clinic: {
            name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
            location: 'Khamgaon, Maharashtra',
            today,
            supportsWs,
          },
          staff,
          templates: doctorDept
            ? templateList.filter((t) => t.department === doctorDept)
            : templateList,
          visits: doctorDept
            ? todayVisits.filter((v) => v.department === doctorDept)
            : todayVisits,
          patients: patientList,
          invoices: doctorDept
            ? invoiceList.filter((i) => i.department === doctorDept)
            : invoiceList,
          appointments: doctorDept
            ? appointmentList.filter((a) => a.department === doctorDept)
            : appointmentList,
          alerts: alertList,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load clinic workspace';
        res.status(500).json({ error: message });
      }
    },
  );

  // Super Admin: Update Staff PIN / Fee / Active state
  app.patch(
    '/api/staff/:code',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (req.staff?.role !== 'super_admin') {
          res.status(403).json({ error: 'Super Admin access required.' });
          return;
        }
        const targetCode = String(req.params['code'] || '');
        const { newPin, defaultFee, isActive } = req.body as {
          newPin?: string;
          defaultFee?: number;
          isActive?: boolean;
        };

        const updates: {
          pinHash?: string;
          defaultFee?: number;
          isActive?: boolean;
        } = {};

        if (typeof newPin === 'string' && newPin.trim().length > 0) {
          if (!/^\d{4,6}$/.test(newPin.trim())) {
            res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
            return;
          }
          updates.pinHash = hashPin(newPin.trim());
        }
        if (typeof defaultFee === 'number' && Number.isFinite(defaultFee)) {
          updates.defaultFee = Math.max(0, Math.round(defaultFee));
        }
        if (typeof isActive === 'boolean') {
          updates.isActive = isActive;
        }

        const updated = await updateStaffProfile(targetCode, updates);
        if (!updated) {
          res.status(404).json({ error: 'Staff profile not found.' });
          return;
        }

        broadcastEvent('staff:updated', updated);
        res.json({ staff: updated });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update staff profile';
        res.status(500).json({ error: message });
      }
    },
  );

  // Patients
  app.get('/api/patients', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const search = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
      const queryDept =
        req.query['department'] === 'skin' || req.query['department'] === 'dental'
          ? req.query['department']
          : undefined;
      const enforcedDept =
        req.staff?.role === 'doctor' &&
        (req.staff.department === 'skin' || req.staff.department === 'dental')
          ? req.staff.department
          : queryDept;
      const rows = await listPatients(search, enforcedDept);
      res.json({ patients: rows });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch patients';
      res.status(500).json({ error: message });
    }
  });

  app.get(
    '/api/patients/:id/visits',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const patientId = Number(req.params['id']);
        if (!Number.isInteger(patientId) || patientId <= 0) {
          res.status(400).json({ error: 'Invalid patient ID' });
          return;
        }
        const queryDept =
          req.query['department'] === 'skin' || req.query['department'] === 'dental'
            ? req.query['department']
            : undefined;
        const enforcedDept =
          req.staff?.role === 'doctor' &&
          (req.staff.department === 'skin' || req.staff.department === 'dental')
            ? req.staff.department
            : queryDept;
        const record = await getPatientFullRecord(patientId, enforcedDept);
        res.json({ visits: record.visits, invoices: record.invoices });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to fetch patient history';
        res.status(500).json({ error: message });
      }
    },
  );

  app.post('/api/patients', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as {
        fullName?: string;
        age?: number;
        gender?: string;
        phone?: string;
        address?: string;
        city?: string;
        allergies?: string;
        bloodGroup?: string;
        medicalHistory?: string;
      };
      if (!body.fullName?.trim() || !body.phone?.trim() || !Number.isFinite(Number(body.age))) {
        res.status(400).json({ error: 'Patient name, age, and phone number are required.' });
        return;
      }

      const { patient, reusedExisting } = await createPatient({
        fullName: body.fullName,
        age: Number(body.age),
        gender: body.gender || 'Female',
        phone: body.phone,
        address: body.address,
        city: body.city,
        allergies: body.allergies,
        bloodGroup: body.bloodGroup,
        medicalHistory: body.medicalHistory,
      });
      broadcastEvent(reusedExisting ? 'patient:updated' : 'patient:created', patient);
      res.status(reusedExisting ? 200 : 201).json({ patient, reusedExisting });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to register patient';
      res.status(500).json({ error: message });
    }
  });

  app.patch(
    '/api/patients/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid patient ID' });
          return;
        }
        const body = req.body as {
          phone?: string;
          address?: string;
          city?: string;
          allergies?: string;
          bloodGroup?: string;
          medicalHistory?: string;
        };
        const updated = await updatePatient(id, body);
        if (!updated) {
          res.status(404).json({ error: 'Patient not found' });
          return;
        }
        broadcastEvent('patient:updated', updated);
        res.json({ patient: updated });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update patient';
        res.status(500).json({ error: message });
      }
    },
  );

  // Visits & OPD Queue
  app.get('/api/visits', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const date = typeof req.query['date'] === 'string' ? req.query['date'] : getTodayYmd();
      const rows = await listVisits(date);
      res.json({ visits: rows });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch visits';
      res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/visits/checkin',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['receptionist', 'super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const body = req.body as {
          patientId?: number;
          department?: 'skin' | 'dental';
          doctorCode?: string;
          visitType?: string;
          chiefComplaints?: string[];
          notes?: string;
        };

        if (!body.patientId || !body.department || !body.doctorCode) {
          res.status(400).json({ error: 'Patient, section, and doctor selection are required.' });
          return;
        }

        const doctor = await getStaffProfileByCode(body.doctorCode);
        if (!doctor || doctor.department !== body.department) {
          res.status(400).json({ error: 'Selected doctor does not match department.' });
          return;
        }

        const visit = await createVisitCheckIn({
          patientId: Number(body.patientId),
          department: body.department,
          doctorCode: doctor.code,
          visitType: body.visitType || 'New',
          chiefComplaints: Array.isArray(body.chiefComplaints) ? body.chiefComplaints : [],
          consultationFee:
            body.visitType === 'Follow-up'
              ? Math.round(doctor.defaultFee * 0.5)
              : doctor.defaultFee,
          notes: body.notes,
        });

        broadcastEvent('visit:created', visit);
        res.status(201).json({ visit });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to check in patient';
        res.status(500).json({ error: message });
      }
    },
  );

  // Inter-department 1-tap referral (Skin <-> Dental)
  app.post(
    '/api/visits/:id/refer',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const sourceId = Number(req.params['id']);
        const sourceVisit = await getVisitById(sourceId);
        if (!sourceVisit) {
          res.status(404).json({ error: 'Source visit not found' });
          return;
        }
        const body = req.body as {
          targetDepartment?: 'skin' | 'dental';
          targetDoctorCode?: string;
          reason?: string;
        };
        if (!body.targetDepartment || !body.targetDoctorCode) {
          res.status(400).json({ error: 'Target department and doctor are required.' });
          return;
        }
        const targetDoctor = await getStaffProfileByCode(body.targetDoctorCode);
        if (!targetDoctor || targetDoctor.department !== body.targetDepartment) {
          res.status(400).json({ error: 'Invalid target doctor.' });
          return;
        }

        const referralVisit = await createVisitCheckIn({
          patientId: sourceVisit.patientId,
          department: body.targetDepartment,
          doctorCode: targetDoctor.code,
          visitType: 'Referral',
          chiefComplaints: body.reason ? [body.reason] : ['Cross-Department Referral'],
          consultationFee: targetDoctor.defaultFee,
          notes: `Referred by ${req.staff?.name ?? sourceVisit.doctorCode}`,
        });

        broadcastEvent('visit:created', referralVisit);
        res.status(201).json({ visit: referralVisit });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to create referral';
        res.status(500).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/visits/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const visitId = Number(req.params['id']);
        if (!Number.isInteger(visitId) || visitId <= 0) {
          res.status(400).json({ error: 'Invalid visit ID' });
          return;
        }

        const existing = await getVisitById(visitId);
        if (!existing) {
          res.status(404).json({ error: 'Visit not found' });
          return;
        }

        const staff = req.staff!;
        if (
          !canStaffManageVisit(
            staff.role,
            staff.department,
            staff.code,
            existing.department,
            existing.doctorCode,
          )
        ) {
          res.status(403).json({ error: 'You do not have access to this department visit.' });
          return;
        }

        const body = req.body as {
          status?: string;
          doctorCode?: string;
          chiefComplaints?: string[];
          clinicalFindings?: Record<string, unknown>;
          diagnosis?: string[];
          procedures?: ProcedureItem[];
          prescriptions?: PrescriptionItem[];
          advice?: string;
          followUpDays?: number | null;
          consultationFee?: number;
          notes?: string;
          sendToBilling?: boolean;
        };

        const targetStatus = body.sendToBilling ? 'billing_pending' : body.status;

        // Only one patient can be at a cabin for a doctor at a time.
        // Reception sending a patient to cabin resets earlier cabin patients to waiting.
        // Doctor approval moves any earlier approved patient back to waiting.
        if (targetStatus === 'in_cabin' || targetStatus === 'in_consultation') {
          const targetDoctorCode = body.doctorCode ?? existing.doctorCode;
          const sameDayVisits = await listVisits(getTodayYmd());
          const conflictStatuses =
            targetStatus === 'in_cabin'
              ? ['in_cabin', 'in_consultation']
              : ['in_consultation'];
          for (const other of sameDayVisits) {
            if (
              other.id !== visitId &&
              other.doctorCode === targetDoctorCode &&
              conflictStatuses.includes(other.status)
            ) {
              const movedBack = await updateVisitConsultation(other.id, { status: 'waiting' });
              if (movedBack) {
                broadcastEvent('visit:updated', movedBack);
              }
            }
          }
        }

        const updatedVisit = await updateVisitConsultation(visitId, {
          status: targetStatus,
          doctorCode: body.doctorCode,
          chiefComplaints: body.chiefComplaints,
          clinicalFindings: body.clinicalFindings,
          diagnosis: body.diagnosis,
          procedures: body.procedures,
          prescriptions: body.prescriptions,
          advice: body.advice,
          followUpDays: body.followUpDays,
          consultationFee: body.consultationFee,
          notes: body.notes,
        });

        let createdOrUpdatedInvoice = null;
        if (body.sendToBilling || targetStatus === 'billing_pending') {
          createdOrUpdatedInvoice = await upsertInvoiceForVisit(visitId);
          if (createdOrUpdatedInvoice) {
            broadcastEvent('invoice:updated', createdOrUpdatedInvoice);
          }
        }

        broadcastEvent('visit:updated', updatedVisit);
        res.json({ visit: updatedVisit, invoice: createdOrUpdatedInvoice });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update consultation';
        res.status(500).json({ error: message });
      }
    },
  );

  // Appointments & Follow-up Scheduling
  app.post(
    '/api/appointments',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const body = req.body as {
          patientId?: number;
          department?: 'skin' | 'dental';
          doctorCode?: string;
          appointmentDate?: string;
          timeSlot?: string;
          reason?: string;
        };
        if (
          !body.patientId ||
          !body.department ||
          !body.doctorCode ||
          !body.appointmentDate ||
          !body.timeSlot
        ) {
          res.status(400).json({ error: 'Patient, doctor, date, and time slot are required.' });
          return;
        }
        const created = await createAppointment({
          patientId: Number(body.patientId),
          department: body.department,
          doctorCode: body.doctorCode,
          appointmentDate: body.appointmentDate,
          timeSlot: body.timeSlot,
          reason: body.reason,
        });
        broadcastEvent('appointment:created', created);
        res.status(201).json({ appointment: created });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to book appointment';
        res.status(500).json({ error: message });
      }
    },
  );

  app.post(
    '/api/appointments/:id/checkin',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const apptId = Number(req.params['id']);
        const updatedAppt = await updateAppointmentStatus(apptId, 'checked_in');
        if (!updatedAppt) {
          res.status(404).json({ error: 'Appointment not found' });
          return;
        }
        const doctor = await getStaffProfileByCode(updatedAppt.doctorCode);
        const visit = await createVisitCheckIn({
          patientId: updatedAppt.patientId,
          department: updatedAppt.department as 'skin' | 'dental',
          doctorCode: updatedAppt.doctorCode,
          visitType: 'Scheduled',
          chiefComplaints: updatedAppt.reason ? [updatedAppt.reason] : [],
          consultationFee: doctor?.defaultFee ?? 300,
        });
        broadcastEvent('appointment:updated', updatedAppt);
        broadcastEvent('visit:created', visit);
        res.json({ appointment: updatedAppt, visit });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to check in appointment';
        res.status(500).json({ error: message });
      }
    },
  );

  app.patch(
    '/api/appointments/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const apptId = Number(req.params['id']);
        const { status } = req.body as { status?: 'scheduled' | 'checked_in' | 'cancelled' };
        if (!status) {
          res.status(400).json({ error: 'Status is required.' });
          return;
        }
        const updated = await updateAppointmentStatus(apptId, status);
        if (!updated) {
          res.status(404).json({ error: 'Appointment not found' });
          return;
        }
        broadcastEvent('appointment:updated', updated);
        res.json({ appointment: updated });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to update appointment';
        res.status(500).json({ error: message });
      }
    },
  );

  // Invoices & Billing
  app.get('/api/invoices', requireStaffSession, async (_req: StaffAuthRequest, res: Response) => {
    try {
      const rows = await listInvoices();
      res.json({ invoices: rows });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch invoices';
      res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/invoices/:id/pay',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['receptionist', 'super_admin'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Only Reception or Super Admin can collect payments.' });
          return;
        }
        const invoiceId = Number(req.params['id']);
        if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
          res.status(400).json({ error: 'Invalid invoice ID' });
          return;
        }
        const body = req.body as {
          discount?: number;
          paidAmount?: number;
          paymentMode?: string;
        };
        const updatedInvoice = await settleInvoicePayment(invoiceId, {
          discount: Number(body.discount ?? 0),
          paidAmount: Number(body.paidAmount ?? 0),
          paymentMode: body.paymentMode || 'Cash',
        });
        if (!updatedInvoice) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }

        const updatedVisit = await getVisitById(updatedInvoice.visitId);
        broadcastEvent('invoice:updated', updatedInvoice);
        if (updatedVisit) {
          broadcastEvent('visit:updated', updatedVisit);
        }
        res.json({ invoice: updatedInvoice, visit: updatedVisit });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to settle payment';
        res.status(500).json({ error: message });
      }
    },
  );

  // Quick-Tap Clinical Templates
  app.post(
    '/api/templates',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const body = req.body as {
          department?: 'skin' | 'dental';
          category?: 'complaint' | 'diagnosis' | 'procedure' | 'rx_bundle';
          title?: string;
          payload?: Record<string, unknown>;
          defaultFee?: number;
        };
        if (!body.department || !body.category || !body.title?.trim()) {
          res.status(400).json({ error: 'Department, category, and title are required.' });
          return;
        }
        const created = await createClinicalTemplate({
          department: body.department,
          category: body.category,
          title: body.title,
          payload: body.payload,
          defaultFee: body.defaultFee,
        });
        broadcastEvent('template:updated', created);
        res.status(201).json({ template: created });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to create template';
        res.status(500).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/templates/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (req.staff?.role !== 'super_admin') {
          res.status(403).json({ error: 'Super Admin access required to delete templates.' });
          return;
        }
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid template ID' });
          return;
        }
        const result = await deleteClinicalTemplate(id);
        broadcastEvent('template:updated', result);
        res.json(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to delete template';
        res.status(500).json({ error: message });
      }
    },
  );

  // Real-Time Cabin Call & Desk Intercom Commands
  app.post('/api/alerts', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as {
        targetRole?: string;
        targetCode?: string;
        alertType?: 'call' | 'command' | 'urgent';
        message?: string;
      };
      if (!body.message?.trim()) {
        res.status(400).json({ error: 'Command or alert message is required.' });
        return;
      }
      const staff = req.staff!;
      const created = await createClinicAlert({
        senderCode: staff.code,
        senderName: staff.name,
        targetRole: body.targetRole || 'reception',
        targetCode: body.targetCode || '',
        alertType: body.alertType || 'call',
        message: body.message,
      });
      broadcastEvent('alert:created', created);
      res.status(201).json({ alert: created });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to send clinic alert';
      res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/alerts/:id/ack',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid alert ID' });
          return;
        }
        const updated = await acknowledgeClinicAlert(id, req.staff!.name);
        if (!updated) {
          res.status(404).json({ error: 'Alert not found' });
          return;
        }
        broadcastEvent('alert:updated', updated);
        res.json({ alert: updated });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to acknowledge alert';
        res.status(500).json({ error: message });
      }
    },
  );

  // Neon Realtime: Seal live SQL query for clinic_alerts
  app.post(
    '/api/realtime/live-alerts',
    requireStaffSession,
    async (_req: StaffAuthRequest, res: Response) => {
      try {
        const sealed = await sealClinicAlertsQuery();
        if (!sealed) {
          res.status(503).json({ error: 'Neon Realtime is not configured.' });
          return;
        }
        res.json(sealed);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to seal live query';
        res.status(500).json({ error: message });
      }
    },
  );

  // Neon Services Live Health & Functions Pulse
  app.get(
    '/api/neon/services-status',
    requireStaffSession,
    async (_req: StaffAuthRequest, res: Response) => {
      try {
        const status = await getNeonServicesHealth();
        res.json(status);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to inspect Neon services';
        res.status(500).json({ error: message });
      }
    },
  );

  app.get(
    '/api/neon/clinic-pulse',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const date = typeof req.query['date'] === 'string' ? req.query['date'] : undefined;
        const pulse = await invokeClinicPulseFunction(date);
        res.json(pulse);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to invoke clinicpulse function';
        res.status(500).json({ error: message });
      }
    },
  );

  // Neon AI Gateway: Catalog & Patient Care Sheet Assistant
  app.get(
    '/api/ai/models',
    requireStaffSession,
    async (_req: StaffAuthRequest, res: Response) => {
      try {
        const catalog = await listAiGatewayModels();
        res.json(catalog);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load AI Gateway catalog';
        res.status(500).json({ error: message });
      }
    },
  );

  app.post(
    '/api/ai/patient-handout',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const body = req.body as {
          patientName?: string;
          department?: 'skin' | 'dental';
          diagnosis?: string[];
          procedures?: string[];
          medicines?: string[];
        };
        if (!body.patientName?.trim() || !body.department) {
          res.status(400).json({ error: 'Patient name and department are required.' });
          return;
        }
        const result = await generatePatientCareSheet({
          patientName: body.patientName.trim(),
          department: body.department,
          doctorName: req.staff?.name ?? 'Consultant Doctor',
          diagnosis: Array.isArray(body.diagnosis) ? body.diagnosis : [],
          procedures: Array.isArray(body.procedures) ? body.procedures : [],
          medicines: Array.isArray(body.medicines) ? body.medicines : [],
        });
        if (!result.ok) {
          res.status(result.creditsRequired ? 402 : 502).json(result);
          return;
        }
        res.json(result);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to generate care sheet';
        res.status(500).json({ error: message });
      }
    },
  );

  // Public waiting-room token display (no patient personal data)
  app.get('/api/public/token-display', async (_req: Request, res: Response) => {
    try {
      const [staff, todayVisits] = await Promise.all([
        listPublicStaffProfiles(),
        listTodayVisitsForDisplay(),
      ]);
      const doctors = staff
        .filter((s) => s.role === 'doctor' && s.isActive)
        .map((doc) => {
          const docVisits = todayVisits.filter((v) => v.doctorCode === doc.code);
          const current = docVisits.find((v) => v.status === 'in_consultation') ?? null;
          const waiting = docVisits.filter((v) => v.status === 'waiting').slice(0, 6);
          const firstName = (current?.patientName ?? '').trim().split(/\s+/)[0] || null;
          return {
            code: doc.code,
            name: doc.name,
            credentials: doc.credentials,
            department: doc.department,
            currentToken: current?.tokenNumber ?? null,
            currentPatientName: firstName,
            waitingTokens: waiting.map((v) => v.tokenNumber),
          };
        });
      res.json({
        clinic: {
          name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
          location: 'Khamgaon, Maharashtra',
        },
        today: getTodayYmd(),
        generatedAt: new Date().toISOString(),
        doctors,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load token display';
      res.status(500).json({ error: message });
    }
  });

  // Public UPI details for payment QR
  app.get('/api/public/upi', async (_req: Request, res: Response) => {
    try {
      const settings = await getClinicSettings();
      res.json({
        upiId: settings['upiId'] ?? '',
        payeeName: settings['payeeName'] ?? 'Chaudhari Skin & Dental Care Clinic',
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load UPI settings';
      res.status(500).json({ error: message });
    }
  });

  // Clinic settings: staff read, super admin write
  app.get('/api/settings', requireStaffSession, async (_req: StaffAuthRequest, res: Response) => {
    try {
      const settings = await getClinicSettings();
      res.json({
        settings: {
          upiId: settings['upiId'] ?? '',
          payeeName: settings['payeeName'] ?? 'Chaudhari Skin & Dental Care Clinic',
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load settings';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/settings', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Super Admin access required.' });
        return;
      }
      const body = req.body as { upiId?: string; payeeName?: string };
      const upiId = (body.upiId ?? '').trim();
      const payeeName = (body.payeeName ?? '').trim() || 'Chaudhari Skin & Dental Care Clinic';
      if (upiId && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,}$/.test(upiId)) {
        res.status(400).json({ error: 'Enter a valid UPI ID, for example clinic@upi.' });
        return;
      }
      if (payeeName.length > 80) {
        res.status(400).json({ error: 'Payee name must be 80 characters or less.' });
        return;
      }
      const saved = await saveClinicSettings({ upiId, payeeName });
      res.json({
        settings: {
          upiId: saved['upiId'] ?? '',
          payeeName: saved['payeeName'] ?? payeeName,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save settings';
      res.status(500).json({ error: message });
    }
  });

  // Patient attachments (lab reports, X-rays, photos)
  app.get(
    '/api/patients/:id/attachments',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const patientId = Number(req.params['id']);
        if (!Number.isInteger(patientId) || patientId <= 0) {
          res.status(400).json({ error: 'Invalid patient ID' });
          return;
        }
        const rows = await listPatientAttachments(patientId);
        const storageConfigured = isPatientStorageConfigured();
        const attachments = await Promise.all(
          rows.map(async (row) => {
            let url: string | null = null;
            if (storageConfigured) {
              try {
                url = await getPatientFileSignedUrl(row.storageKey);
              } catch {
                url = null;
              }
            }
            return {
              id: row.id,
              patientId: row.patientId,
              fileName: row.fileName,
              mimeType: row.mimeType,
              sizeBytes: row.sizeBytes,
              category: row.category,
              uploadedBy: row.uploadedBy,
              createdAt: row.createdAt,
              url,
            };
          }),
        );
        res.json({ attachments, storageConfigured });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to load attachments';
        res.status(500).json({ error: message });
      }
    },
  );

  app.post(
    '/api/patients/:id/attachments',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const patientId = Number(req.params['id']);
        if (!Number.isInteger(patientId) || patientId <= 0) {
          res.status(400).json({ error: 'Invalid patient ID' });
          return;
        }
        if (!isPatientStorageConfigured()) {
          res.status(503).json({ error: 'File storage is not configured.' });
          return;
        }
        const body = req.body as {
          fileName?: string;
          mimeType?: string;
          dataBase64?: string;
          category?: string;
        };
        const mimeType = (body.mimeType ?? '').trim().toLowerCase();
        const allowedMimes = [
          'image/jpeg',
          'image/png',
          'image/webp',
          'image/gif',
          'image/heic',
          'image/heif',
          'application/pdf',
        ];
        if (!allowedMimes.includes(mimeType)) {
          res.status(400).json({ error: 'Only images and PDF files are allowed.' });
          return;
        }
        const category = ['report', 'xray', 'photo', 'other'].includes(body.category ?? '')
          ? (body.category as string)
          : 'other';
        const rawBase64 = (body.dataBase64 ?? '').replace(/^data:[^;]+;base64,/, '');
        const buffer = Buffer.from(rawBase64, 'base64');
        if (buffer.length === 0) {
          res.status(400).json({ error: 'File is empty.' });
          return;
        }
        if (buffer.length > 8 * 1024 * 1024) {
          res.status(400).json({ error: 'File is too large. Maximum size is 8 MB.' });
          return;
        }
        const fileName = (body.fileName ?? 'attachment').trim().slice(0, 160) || 'attachment';
        const storageKey = buildPatientFileKey(patientId, mimeType);
        await putPatientFile(storageKey, buffer, mimeType);
        const row = await createPatientAttachment({
          patientId,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          category,
          storageKey,
          uploadedBy: req.staff?.name ?? req.staff?.code ?? '',
        });
        const url = await getPatientFileSignedUrl(storageKey).catch(() => null);
        res.status(201).json({
          attachment: {
            id: row.id,
            patientId: row.patientId,
            fileName: row.fileName,
            mimeType: row.mimeType,
            sizeBytes: row.sizeBytes,
            category: row.category,
            uploadedBy: row.uploadedBy,
            createdAt: row.createdAt,
            url,
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to upload attachment';
        res.status(500).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/attachments/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid attachment ID' });
          return;
        }
        const row = await getPatientAttachment(id);
        if (!row) {
          res.status(404).json({ error: 'Attachment not found' });
          return;
        }
        if (isPatientStorageConfigured()) {
          try {
            await deletePatientFile(row.storageKey);
          } catch (err) {
            console.error('Failed to delete stored object:', err);
          }
        }
        await deletePatientAttachment(id);
        res.json({ deletedId: id });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to delete attachment';
        res.status(500).json({ error: message });
      }
    },
  );

  return app;
}
