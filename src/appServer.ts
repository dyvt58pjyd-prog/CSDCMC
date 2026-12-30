import './services/loadEnv.ts';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { PrescriptionItem, ProcedureItem } from './db/schema.ts';
import {
  constantTimeEqual,
  hashPin,
  signStaffToken,
  verifyPin,
  verifyStaffToken,
  type StaffSessionPayload,
} from './services/pinAuth.ts';
import { encryptSecret } from './services/secretBox.ts';
import { ensureClinicSeeded } from './db/seedData.ts';
import {
  acknowledgeClinicAlert,
  createAppointment,
  createAuditLog,
  createClinicAlert,
  createClinicalTemplate,
  createPastVisitEntry,
  createPatient,
  createPatientAttachment,
  createVisitCheckIn,
  type PastVisitEntryInput,
  createWhatsAppLog,
  deleteClinicalTemplate,
  deletePatientAttachment,
  deletePatientCascade,
  getAppointmentById,
  getClinicBackupByDate,
  getClinicSettings,
  getInvoiceById,
  isPatientInDepartment,
  getPatientAttachment,
  getPatientFullRecord,
  getStaffProfileByCode,
  getVisitById,
  listAppointments,
  listAuditLogs,
  listClinicAlerts,
  listClinicBackups,
  listClinicalTemplates,
  listInvoices,
  listPatientAttachments,
  listPatients,
  listPublicStaffProfiles,
  listTodayVisitsForDisplay,
  listVisits,
  listWhatsAppLogs,
  mergePatients,
  runClinicBackup,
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
import { canStaffManageVisit, CLINIC_TIME_SLOTS, formatToken, getTodayYmd } from './utils/clinicLogic.ts';
import {
  generateInvoicePdf,
  generatePrescriptionPdf,
} from './services/pdfGenerator.ts';
import { registerPractoRoutes } from './services/practoRoutes.ts';
import {
  getPrimaryClinicProfileId,
  getProfileScopedIds,
  tagRecordProfile,
  transferPatientsToProfile,
} from './db/practoQueries.ts';
import {
  resolveWhatsAppConfig,
  sendBillAndPrescriptionOnWhatsApp,
} from './services/whatsapp.ts';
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

const requireStaffSession = async (
  req: StaffAuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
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
  // Check the staff profile on each request: deactivated staff and any staff
  // profile updated after the token was signed (e.g. PIN changed) lose access at once.
  try {
    const profile = await getStaffProfileByCode(verified.code);
    const updatedAtMs = profile?.updatedAt ? new Date(profile.updatedAt).getTime() : 0;
    if (!profile || !profile.isActive) {
      res.status(401).json({ error: 'This staff login is no longer active. Please sign in again.' });
      return;
    }
    if (verified.iat < updatedAtMs) {
      res.status(401).json({ error: 'Your login was changed. Please sign in again with your PIN.' });
      return;
    }
    req.staff = {
      ...verified,
      name: profile.name,
      role: profile.role,
      department: profile.department,
    };
    next();
  } catch (error) {
    console.error('[staff-session]', error);
    res.status(503).json({ error: 'Unable to verify staff session. Please try again.' });
  }
};

export function createClinicApp(options: ClinicAppOptions = {}): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "media-src 'self' data: blob:",
        "connect-src 'self' https: wss: ws:",
        "frame-src 'self' blob: data:",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; '),
    );
    next();
  });
  app.use(express.json({ limit: '12mb' }));

  const broadcastEvent = options.broadcastEvent ?? (() => { });
  const supportsWs = Boolean(options.supportsWs);

  const DEFAULT_TV_NOTICE_EN =
    'Welcome to Chaudhari Skin & Dental Care Clinic. Please keep your token ready and wait near the reception.';
  const DEFAULT_TV_NOTICE_MR =
    'चौधरी स्किन अँड डेंटल केअर क्लिनिकमध्ये आपले स्वागत आहे. कृपया तुमचे टोकन तयार ठेवा आणि रिसेप्शनजवळ थांबा.';

  // Write an audit trail entry (never breaks the main action).
  const logAudit = async (
    staff: { code: string; name: string; role: string; department: string } | null | undefined,
    action: string,
    entityType: string,
    entityId: string | number,
    summary: string,
  ): Promise<void> => {
    try {
      await createAuditLog({
        staffCode: staff?.code ?? 'system',
        staffName: staff?.name ?? 'System',
        staffRole: staff?.role ?? 'system',
        action,
        entityType,
        entityId: String(entityId ?? ''),
        summary,
      });
    } catch {
      // Audit must not break clinic workflows.
    }
  };

  const parseDoctorUpiMap = (
    settings: Record<string, string>,
  ): Record<string, { upiId: string; payeeName?: string }> => {
    const raw = settings['doctorUpiMap'];
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, { upiId: string; payeeName?: string }> = {};
      for (const [code, val] of Object.entries(parsed as Record<string, unknown>)) {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          const entry = val as { upiId?: unknown; payeeName?: unknown };
          const upiId = typeof entry.upiId === 'string' ? entry.upiId.trim() : '';
          const payeeName = typeof entry.payeeName === 'string' ? entry.payeeName.trim() : '';
          if (upiId || payeeName) {
            out[code] = { upiId, ...(payeeName ? { payeeName } : {}) };
          }
        }
      }
      return out;
    } catch {
      return {};
    }
  };

  const buildSettingsPayload = (settings: Record<string, string>) => {
    const wa = resolveWhatsAppConfig(settings);
    return {
      upiId: settings['upiId'] ?? '',
      payeeName: settings['payeeName'] ?? 'Chaudhari Skin & Dental Care Clinic',
      doctorUpiMap: parseDoctorUpiMap(settings),
      tvNotice: settings['tvNotice'] ?? '',
      tvNoticeMarathi: settings['tvNoticeMarathi'] ?? '',
      whatsappAutoSend: wa.autoSend,
      whatsappPhoneNumberId: settings['whatsappPhoneNumberId'] ?? '',
      whatsappCountryCode: wa.countryCode,
      whatsappAccessTokenSet: Boolean(settings['whatsappAccessToken']?.trim()),
      whatsappConfigured: wa.configured,
      whatsappSource: wa.source,
      receiptGenerationEnabled: settings['receiptGenerationEnabled'] === 'true',
      skinConsultationFee:
        settings['skinConsultationFee'] !== undefined && settings['skinConsultationFee'] !== ''
          ? Math.max(0, Math.round(Number(settings['skinConsultationFee']) || 0))
          : 400,
      dentalConsultationFee:
        settings['dentalConsultationFee'] !== undefined && settings['dentalConsultationFee'] !== ''
          ? Math.max(0, Math.round(Number(settings['dentalConsultationFee']) || 0))
          : 300,
    };
  };

  const resolveDepartmentConsultationFee = (
    department: 'skin' | 'dental',
    doctorDefaultFee: number,
    settings: Record<string, string>,
  ): number => {
    const raw =
      department === 'skin'
        ? settings['skinConsultationFee']
        : settings['dentalConsultationFee'];
    if (raw !== undefined && raw !== '') {
      const parsed = Math.round(Number(raw));
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return doctorDefaultFee;
  };

  const dispatchWhatsAppBundle = async (
    invoiceRecord: Awaited<ReturnType<typeof getInvoiceById>>,
    visitRecord: Awaited<ReturnType<typeof getVisitById>>,
    staff: StaffAuthRequest['staff'] | null | undefined,
  ) => {
    if (!invoiceRecord || !visitRecord) return null;
    try {
      const [settings, staffList] = await Promise.all([
        getClinicSettings(),
        listPublicStaffProfiles(),
      ]);
      const doctor = staffList.find((s) => s.code === visitRecord.doctorCode);
      const outcome = await sendBillAndPrescriptionOnWhatsApp({
        invoice: invoiceRecord as unknown as Parameters<typeof sendBillAndPrescriptionOnWhatsApp>[0]['invoice'],
        visit: visitRecord as unknown as Parameters<typeof sendBillAndPrescriptionOnWhatsApp>[0]['visit'],
        doctor: doctor as unknown as Parameters<typeof sendBillAndPrescriptionOnWhatsApp>[0]['doctor'],
        settings,
      });

      const savedLogs = await Promise.all(
        outcome.results.map((r) =>
          createWhatsAppLog({
            invoiceId: invoiceRecord.id,
            visitId: visitRecord.id,
            patientId: visitRecord.patient.id,
            patientName: visitRecord.patient.fullName,
            phone: r.phone || visitRecord.patient.phone,
            docType: r.docType,
            fileName: r.fileName,
            status: r.status,
            providerMessageId: r.providerMessageId,
            errorMessage: r.errorMessage,
          }),
        ),
      );
      broadcastEvent('whatsapp:updated', { invoiceId: invoiceRecord.id, logs: savedLogs });

      const sentCount = outcome.results.filter((r) => r.status === 'sent').length;
      const summary =
        sentCount === 2
          ? `WhatsApp sent Bill PDF + Rx PDF to ${outcome.phone} for ${visitRecord.patient.fullName} (Invoice ${invoiceRecord.invoiceNumber}).`
          : !outcome.configured
            ? `WhatsApp auto-send skipped for ${visitRecord.patient.fullName}: WhatsApp Business Cloud API credentials not configured.`
            : `WhatsApp delivery partial/failed (${sentCount}/2 sent) to ${outcome.phone} for ${visitRecord.patient.fullName}: ${outcome.results
              .filter((r) => r.status !== 'sent')
              .map((r) => `${r.docType}: ${r.errorMessage}`)
              .join('; ')}`;

      await logAudit(staff, 'whatsapp', 'invoice', invoiceRecord.id, summary);

      return {
        configured: outcome.configured,
        phone: outcome.phone,
        sentCount,
        totalCount: outcome.results.length,
        results: outcome.results,
      };
    } catch (error) {
      console.error('dispatchWhatsAppBundle:', error);
      return {
        configured: false,
        phone: visitRecord.patient.phone,
        sentCount: 0,
        totalCount: 2,
        results: [],
        error: 'WhatsApp dispatch failed',
      };
    }
  };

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
      const [staff, settings] = await Promise.all([
        listPublicStaffProfiles(),
        getClinicSettings(),
      ]);
      let photoMap: Record<string, string> = {};
      try {
        const raw = settings['doctorPhotos'];
        if (raw) photoMap = JSON.parse(raw) as Record<string, string>;
      } catch {
        photoMap = {};
      }
      res.json({
        clinic: {
          name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
          location: 'Khamgaon, Maharashtra',
          today: getTodayYmd(),
          supportsWs,
        },
        staff: staff.map((s) => ({
          ...s,
          ...(photoMap[s.code] ? { photoUrl: photoMap[s.code] } : {}),
        })),
      });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load staff profiles';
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
      const envAdminPin = process.env['SUPER_ADMIN_PIN']?.trim();
      const pinValid = !profile || !profile.isActive
        ? false
        : profile.code === 'super_admin' && envAdminPin && /^\d{4,6}$/.test(envAdminPin)
          ? constantTimeEqual(pin.trim(), envAdminPin)
          : verifyPin(pin.trim(), profile.pinHash);

      // Same answer for unknown/inactive code and wrong PIN, so staff codes cannot be enumerated.
      if (!profile || !profile.isActive || !pinValid) {
        res.status(401).json({ error: 'Incorrect staff profile or PIN. Please try again.' });
        return;
      }

      const staffToken = signStaffToken({
        code: profile.code,
        name: profile.name,
        role: profile.role,
        department: profile.department,
      });

      await logAudit(
        {
          code: profile.code,
          name: profile.name,
          role: profile.role,
          department: profile.department,
        },
        'login',
        'staff',
        profile.code,
        `${profile.name} signed in with PIN.`,
      );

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
      console.error('[api]', error);
      const message = 'PIN verification failed';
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
      console.error('[api]', error);
      const message = 'Neon Auth exchange failed';
      res.status(500).json({ error: message });
    }
  });

  const resolveRequestProfileId = async (req: Request): Promise<number | null> => {
    const raw = req.headers['x-clinic-profile-id'];
    const parsed = Number(Array.isArray(raw) ? raw[0] : raw);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
    return getPrimaryClinicProfileId();
  };

  const doctorDepartmentOf = (
    staff: StaffAuthRequest['staff'],
  ): 'skin' | 'dental' | undefined =>
    staff?.role === 'doctor' && (staff.department === 'skin' || staff.department === 'dental')
      ? staff.department
      : undefined;

  // Single-record access check: department rule for doctors + active branch scope for all staff.
  const enforceRecordAccess = async (
    req: StaffAuthRequest,
    res: Response,
    kind: 'patient' | 'visit' | 'invoice' | 'appointment',
    id: number,
    recordDepartment?: string,
  ): Promise<boolean> => {
    const dept = doctorDepartmentOf(req.staff);
    if (dept) {
      if (kind === 'patient') {
        const [inSkin, inDental] = await Promise.all([
          isPatientInDepartment(id, 'skin'),
          isPatientInDepartment(id, 'dental'),
        ]);
        const allowed = dept === 'skin' ? inSkin || !inDental : inDental || !inSkin;
        if (!allowed) {
          res.status(403).json({ error: 'You do not have access to this department record.' });
          return false;
        }
      } else if (recordDepartment && recordDepartment !== dept) {
        res.status(403).json({ error: 'You do not have access to this department record.' });
        return false;
      }
    }
    const activeProfileId = await resolveRequestProfileId(req);
    if (activeProfileId) {
      const scoped = await getProfileScopedIds(activeProfileId);
      const set =
        kind === 'patient'
          ? scoped.patientIds
          : kind === 'visit'
            ? scoped.visitIds
            : kind === 'invoice'
              ? scoped.invoiceIds
              : scoped.appointmentIds;
      if (!set.has(id)) {
        res.status(404).json({ error: 'Record not found.' });
        return false;
      }
    }
    return true;
  };

  // In-memory rate limiter (per client IP) for public write endpoints.
  const rateBuckets = new Map<string, { count: number; resetAt: number }>();
  const isRateLimited = (key: string, limit: number, windowMs: number): boolean => {
    const now = Date.now();
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) {
        if (v.resetAt <= now) rateBuckets.delete(k);
      }
    }
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return false;
    }
    bucket.count += 1;
    return bucket.count > limit;
  };

  // Authenticated Clinic Workspace Bootstrap
  app.get(
    '/api/clinic/workspace',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        await ensureClinicSeeded();
        const today = getTodayYmd();
        const activeProfileId = await resolveRequestProfileId(req);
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
          scopedIds,
        ] = await Promise.all([
          listPublicStaffProfiles(),
          listClinicalTemplates(),
          listVisits(today),
          listPatients(undefined, doctorDept),
          listInvoices(),
          listAppointments(),
          listClinicAlerts(),
          activeProfileId ? getProfileScopedIds(activeProfileId) : Promise.resolve(null),
        ]);

        const byProfileVisits = scopedIds
          ? todayVisits.filter((v) => scopedIds.visitIds.has(v.id))
          : todayVisits;
        const byProfilePatients = scopedIds
          ? patientList.filter((p) => scopedIds.patientIds.has(p.id))
          : patientList;
        const byProfileInvoices = scopedIds
          ? invoiceList.filter((i) => scopedIds.invoiceIds.has(i.id))
          : invoiceList;
        const byProfileAppointments = scopedIds
          ? appointmentList.filter((a) => scopedIds.appointmentIds.has(a.id))
          : appointmentList;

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
            ? byProfileVisits.filter((v) => v.department === doctorDept)
            : byProfileVisits,
          patients: byProfilePatients,
          invoices: doctorDept
            ? byProfileInvoices.filter((i) => i.department === doctorDept)
            : byProfileInvoices,
          appointments: doctorDept
            ? byProfileAppointments.filter((a) => a.department === doctorDept)
            : byProfileAppointments,
          alerts: alertList,
        });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to load clinic workspace';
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
        const { newPin, defaultFee, isActive, photoUrl } = req.body as {
          newPin?: string;
          defaultFee?: number;
          isActive?: boolean;
          photoUrl?: string;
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

        if (typeof photoUrl === 'string') {
          const trimmedPhoto = photoUrl.trim();
          if (trimmedPhoto.length > 700_000) {
            res.status(400).json({ error: 'Photo is too large. Please use a smaller image.' });
            return;
          }
          const settings = await getClinicSettings();
          let photoMap: Record<string, string> = {};
          try {
            if (settings['doctorPhotos']) {
              photoMap = JSON.parse(settings['doctorPhotos']) as Record<string, string>;
            }
          } catch {
            photoMap = {};
          }
          if (trimmedPhoto) {
            photoMap[targetCode] = trimmedPhoto;
          } else {
            delete photoMap[targetCode];
          }
          await saveClinicSettings({ doctorPhotos: JSON.stringify(photoMap) });
        }

        const updated = await updateStaffProfile(targetCode, updates);
        if (!updated) {
          res.status(404).json({ error: 'Staff profile not found.' });
          return;
        }

        broadcastEvent('staff:updated', updated);
        const staffChanges: string[] = [];
        if (newPin) staffChanges.push('PIN changed');
        if (typeof defaultFee === 'number') staffChanges.push(`fee set to ₹${updated.defaultFee}`);
        if (typeof isActive === 'boolean') staffChanges.push(isActive ? 'activated' : 'deactivated');
        await logAudit(
          req.staff,
          'update',
          'staff',
          targetCode,
          `Updated ${updated.name} (${targetCode}): ${staffChanges.join(', ') || 'no changes'}.`,
        );
        res.json({
          staff: {
            ...updated,
            ...(typeof photoUrl === 'string' ? { photoUrl: photoUrl.trim() } : {}),
          },
        });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to update staff profile';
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
      const activeProfileId = await resolveRequestProfileId(req);
      const [rows, scopedIds] = await Promise.all([
        listPatients(search, enforcedDept),
        activeProfileId ? getProfileScopedIds(activeProfileId) : Promise.resolve(null),
      ]);
      const filteredRows = scopedIds
        ? rows.filter((p) => scopedIds.patientIds.has(p.id))
        : rows;
      res.json({ patients: filteredRows });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to fetch patients';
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
        if (!(await enforceRecordAccess(req, res, 'patient', patientId))) return;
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
        console.error('[api]', error);
        const message = 'Failed to fetch patient history';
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
      if (!body.fullName?.trim()) {
        res.status(400).json({ error: 'Patient name is required.' });
        return;
      }

      const { patient, reusedExisting } = await createPatient({
        fullName: body.fullName,
        age: Number.isFinite(Number(body.age)) ? Number(body.age) : 0,
        gender: body.gender || 'Female',
        phone: (body.phone ?? '').trim(),
        address: body.address,
        city: body.city,
        allergies: body.allergies,
        bloodGroup: body.bloodGroup,
        medicalHistory: body.medicalHistory,
      });
      const activeProfileId = await resolveRequestProfileId(req);
      if (activeProfileId && !reusedExisting) {
        await tagRecordProfile('patients', patient.id, activeProfileId);
      }
      broadcastEvent(
        reusedExisting ? 'patient:updated' : 'patient:created',
        activeProfileId && !reusedExisting ? { ...patient, clinicProfileId: activeProfileId } : patient,
      );
      await logAudit(
        req.staff,
        reusedExisting ? 'update' : 'create',
        'patient',
        patient.id,
        reusedExisting
          ? `Existing patient ${patient.fullName} (${patient.uhid}) matched for new registration.`
          : `Registered new patient ${patient.fullName} (${patient.uhid}).`,
      );
      res.status(reusedExisting ? 200 : 201).json({ patient, reusedExisting });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to register patient';
      res.status(500).json({ error: message });
    }
  });

  // Merge duplicate patient records into a single primary patient
  app.post(
    '/api/patients/merge',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Only Doctors and Super Admin can merge patients.' });
          return;
        }
        const body = req.body as { primaryId?: number; duplicateId?: number };
        const primaryId = Number(body.primaryId);
        const duplicateId = Number(body.duplicateId);
        if (!Number.isInteger(primaryId) || primaryId <= 0 || !Number.isInteger(duplicateId) || duplicateId <= 0) {
          res.status(400).json({ error: 'Valid primaryId and duplicateId are required.' });
          return;
        }
        const result = await mergePatients(primaryId, duplicateId);
        broadcastEvent('patient:updated', result.primary);
        broadcastEvent('patient:deleted', { id: result.mergedId });
        await logAudit(
          req.staff,
          'update',
          'patient',
          primaryId,
          `Merged duplicate patient #${duplicateId} (${result.mergedUhid}) into ${result.primary.fullName} (${result.primary.uhid}).`,
        );
        res.json(result);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to merge patient records';
        res.status(500).json({ error: message });
      }
    },
  );

  // Transfer selected patients (and all their visits/invoices/appointments) to another clinic branch
  app.post(
    '/api/patients/transfer-branch',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Only Super Admin can transfer patients to another branch.' });
        return;
      }
      const body = req.body as {
          patientIds?: unknown[];
          targetProfileId?: number;
        };
        const patientIds = Array.isArray(body.patientIds)
          ? body.patientIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
          : [];
        const targetProfileId = Number(body.targetProfileId);
        if (patientIds.length === 0) {
          res.status(400).json({ error: 'Select at least one patient to transfer.' });
          return;
        }
        if (!Number.isInteger(targetProfileId) || targetProfileId <= 0) {
          res.status(400).json({ error: 'Select a valid target clinic branch.' });
          return;
        }

        const sourceProfileId = await resolveRequestProfileId(req);
        const result = await transferPatientsToProfile(patientIds, targetProfileId);

        broadcastEvent('patients:transferred', {
          patientIds,
          sourceProfileId,
          targetProfileId,
        });
        await logAudit(
          req.staff,
          'update',
          'patient',
          patientIds.join(','),
          `Transferred ${result.movedCount} patient(s) to branch "${result.targetProfile.name} (${result.targetProfile.city})".`,
        );
        res.json({
          ok: true,
          movedCount: result.movedCount,
          patientIds,
          targetProfile: result.targetProfile,
        });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to transfer patients to branch';
        res.status(500).json({ error: message });
      }
    },
  );

  // Per-doctor Favourite Medicines Quick-List
  app.get(
    '/api/doctor/favourite-medicines',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const code = req.staff?.code || 'default';
        const settings = await getClinicSettings();
        let items: PrescriptionItem[] = [];
        try {
          const raw = settings[`favMeds_${code}`];
          if (raw) items = JSON.parse(raw) as PrescriptionItem[];
        } catch {
          items = [];
        }
        res.json({ items: Array.isArray(items) ? items : [] });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to load favourite medicines';
        res.status(500).json({ error: message });
      }
    },
  );

  app.put(
    '/api/doctor/favourite-medicines',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const code = req.staff?.code || 'default';
        const body = req.body as { items?: PrescriptionItem[] };
        const cleanItems = (Array.isArray(body.items) ? body.items : [])
          .filter((m) => m && m.medicine?.trim())
          .slice(0, 60)
          .map((m) => ({
            medicine: m.medicine.trim(),
            dosage: (m.dosage ?? '').trim(),
            frequency: (m.frequency ?? '1-0-1').trim(),
            duration: (m.duration ?? '7 days').trim(),
            instructions: (m.instructions ?? '').trim(),
          }));
        await saveClinicSettings({ [`favMeds_${code}`]: JSON.stringify(cleanItems) });
        res.json({ items: cleanItems });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to save favourite medicines';
        res.status(500).json({ error: message });
      }
    },
  );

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
        if (!(await enforceRecordAccess(req, res, 'patient', id))) return;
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
        if (body.fullName !== undefined && !body.fullName.trim()) {
          res.status(400).json({ error: 'Patient name cannot be empty.' });
          return;
        }
        const updated = await updatePatient(id, body);
        if (!updated) {
          res.status(404).json({ error: 'Patient not found' });
          return;
        }
        broadcastEvent('patient:updated', updated);
        await logAudit(
          req.staff,
          'update',
          'patient',
          updated.id,
          `Updated patient ${updated.fullName} (${updated.uhid}): ${Object.keys(body).join(', ') || 'no fields'}.`,
        );
        res.json({ patient: updated });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to update patient';
        res.status(500).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/patients/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Only Doctors and Super Admin can delete patients.' });
          return;
        }
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid patient ID' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'patient', id))) return;
        const deleted = await deletePatientCascade(id);
        if (!deleted) {
          res.status(404).json({ error: 'Patient not found' });
          return;
        }
        broadcastEvent('patient:deleted', { id: deleted.id });
        await logAudit(
          req.staff,
          'delete',
          'patient',
          deleted.id,
          `Deleted patient ${deleted.fullName} (${deleted.uhid}) and associated records.`,
        );
        res.json({ ok: true, deletedId: deleted.id, patient: deleted });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to delete patient';
        res.status(500).json({ error: message });
      }
    },
  );

  // Visits & OPD Queue
  app.get('/api/visits', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const date = typeof req.query['date'] === 'string' ? req.query['date'] : getTodayYmd();
      const [rows, activeProfileId] = await Promise.all([
        listVisits(date),
        resolveRequestProfileId(req),
      ]);
      const scopedIds = activeProfileId ? await getProfileScopedIds(activeProfileId) : null;
      const doctorDept =
        req.staff?.role === 'doctor' &&
          (req.staff.department === 'skin' || req.staff.department === 'dental')
          ? req.staff.department
          : undefined;
      const filtered = rows.filter((v) => {
        if (scopedIds && !scopedIds.visitIds.has(v.id)) return false;
        if (doctorDept && v.department !== doctorDept) return false;
        return true;
      });
      res.json({ visits: filtered });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to fetch visits';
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
          directExamine?: boolean;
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
        if (!(await enforceRecordAccess(req, res, 'patient', Number(body.patientId)))) return;

        const directExamine = req.staff?.role === 'doctor' && body.directExamine !== false;

        if (directExamine) {
          const sameDayVisits = await listVisits(getTodayYmd());
          for (const other of sameDayVisits) {
            if (other.doctorCode === doctor.code && other.status === 'in_consultation') {
              const movedBack = await updateVisitConsultation(other.id, { status: 'waiting' });
              if (movedBack) {
                broadcastEvent('visit:updated', movedBack);
              }
            }
          }
        }

        const clinicSettingsMap = await getClinicSettings();
        const deptBaseFee = resolveDepartmentConsultationFee(
          body.department,
          doctor.defaultFee,
          clinicSettingsMap,
        );
        const visit = await createVisitCheckIn({
          patientId: Number(body.patientId),
          department: body.department,
          doctorCode: doctor.code,
          visitType: body.visitType || 'New',
          chiefComplaints: Array.isArray(body.chiefComplaints) ? body.chiefComplaints : [],
          consultationFee:
            body.visitType === 'Follow-up'
              ? Math.round(deptBaseFee * 0.5)
              : deptBaseFee,
          notes: body.notes,
          directExamine,
        });
        if (!visit) {
          res.status(500).json({ error: 'Failed to check in patient' });
          return;
        }

        const activeProfileId = await resolveRequestProfileId(req);
        if (activeProfileId) {
          await tagRecordProfile('visits', visit.id, activeProfileId);
        }
        broadcastEvent('visit:created', activeProfileId ? { ...visit, clinicProfileId: activeProfileId } : visit);
        await logAudit(
          req.staff,
          'create',
          'visit',
          visit.id,
          directExamine
            ? `Consultation started for ${visit.patient.fullName} (Token ${formatToken(visit.department, visit.tokenNumber)}, ${visit.doctorCode}, fee ₹${visit.consultationFee}).`
            : `Checked in token ${formatToken(visit.department, visit.tokenNumber)} for ${visit.patient.fullName} (${visit.doctorCode}, fee ₹${visit.consultationFee}).`,
        );
        res.status(201).json({ visit });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to check in patient';
        res.status(500).json({ error: message });
      }
    },
  );

  // Add a single backdated/notebook visit entry (with optional patient creation + paid invoice)
  app.post(
    '/api/past-visits',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const body = req.body as Partial<PastVisitEntryInput> & {
          visitDate?: string;
          department?: string;
        };

        if (!body.visitDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.visitDate)) {
          res.status(400).json({ error: 'Valid visitDate (YYYY-MM-DD) is required.' });
          return;
        }
        const department = body.department === 'dental' ? 'dental' : body.department === 'skin' ? 'skin' : null;
        if (!department) {
          res.status(400).json({ error: 'Department must be skin or dental.' });
          return;
        }
        if (
          req.staff?.role === 'doctor' &&
          (req.staff.department === 'skin' || req.staff.department === 'dental') &&
          req.staff.department !== department
        ) {
          res.status(403).json({ error: `You can only add past entries for ${req.staff.department} department.` });
          return;
        }

        const defaultDoctor = department === 'skin' ? 'dr_rajanikant' : 'dr_shrutika';
        const doctorCode = body.doctorCode?.trim() || defaultDoctor;

        const result = await createPastVisitEntry({
          visitDate: body.visitDate,
          patientId: body.patientId ? Number(body.patientId) : undefined,
          patient: body.patient,
          department,
          doctorCode,
          visitType: body.visitType || 'New',
          chiefComplaints: Array.isArray(body.chiefComplaints) ? body.chiefComplaints : [],
          diagnosis: Array.isArray(body.diagnosis) ? body.diagnosis : [],
          procedures: Array.isArray(body.procedures) ? body.procedures : [],
          prescriptions: Array.isArray(body.prescriptions) ? body.prescriptions : [],
          advice: body.advice ?? '',
          consultationFee: Number(body.consultationFee) || 0,
          discount: Number(body.discount) || 0,
          paymentMode: body.paymentMode || 'Cash',
          createPaidInvoice: body.createPaidInvoice !== false,
          notes: body.notes ?? '',
        });

        const activeProfileId = await resolveRequestProfileId(req);
        if (activeProfileId) {
          if (!result.reusedExistingPatient) {
            await tagRecordProfile('patients', result.patient.id, activeProfileId);
          }
          await tagRecordProfile('visits', result.visit.id, activeProfileId);
          if (result.invoice) {
            await tagRecordProfile('invoices', result.invoice.id, activeProfileId);
          }
        }

        if (!result.reusedExistingPatient) {
          broadcastEvent(
            'patient:created',
            activeProfileId ? { ...result.patient, clinicProfileId: activeProfileId } : result.patient,
          );
        }
        broadcastEvent('visit:created', activeProfileId ? { ...result.visit, clinicProfileId: activeProfileId } : result.visit);
        if (result.invoice) {
          broadcastEvent('invoice:paid', activeProfileId ? { ...result.invoice, clinicProfileId: activeProfileId } : result.invoice);
        }

        await logAudit(
          req.staff,
          'create',
          'visit',
          result.visit.id,
          `Added past notebook entry for ${result.patient.fullName} (${result.patient.uhid}) on ${result.visit.visitDate} (${department}).`,
        );

        res.status(201).json(result);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to save past entry';
        res.status(500).json({ error: message });
      }
    },
  );

  // Bulk import backdated/notebook visit entries (from CSV / Excel paste)
  app.post(
    '/api/past-visits/import',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const body = req.body as { rows?: Array<Partial<PastVisitEntryInput>> };
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (rows.length === 0) {
          res.status(400).json({ error: 'No rows provided for import.' });
          return;
        }
        if (rows.length > 500) {
          res.status(400).json({ error: 'Maximum 500 rows per import batch.' });
          return;
        }

        const activeProfileId = await resolveRequestProfileId(req);
        let importedCount = 0;
        let createdPatientsCount = 0;
        const errors: Array<{ row: number; message: string }> = [];

        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          const rowNum = i + 1;
          try {
            if (!r.visitDate || !/^\d{4}-\d{2}-\d{2}$/.test(r.visitDate)) {
              throw new Error('Invalid or missing visit_date (expected YYYY-MM-DD)');
            }
            const dept = r.department === 'dental' ? 'dental' : r.department === 'skin' ? 'skin' : null;
            if (!dept) {
              throw new Error('Department must be skin or dental');
            }
            if (
              req.staff?.role === 'doctor' &&
              (req.staff.department === 'skin' || req.staff.department === 'dental') &&
              req.staff.department !== dept
            ) {
              throw new Error(`Not authorized to import ${dept} records`);
            }

            const defaultDoctor = dept === 'skin' ? 'dr_rajanikant' : 'dr_shrutika';
            const result = await createPastVisitEntry({
              visitDate: r.visitDate,
              patientId: r.patientId ? Number(r.patientId) : undefined,
              patient: r.patient,
              department: dept,
              doctorCode: r.doctorCode?.trim() || defaultDoctor,
              visitType: r.visitType || 'New',
              chiefComplaints: Array.isArray(r.chiefComplaints) ? r.chiefComplaints : [],
              diagnosis: Array.isArray(r.diagnosis) ? r.diagnosis : [],
              procedures: Array.isArray(r.procedures) ? r.procedures : [],
              prescriptions: Array.isArray(r.prescriptions) ? r.prescriptions : [],
              advice: r.advice ?? '',
              consultationFee: Number(r.consultationFee) || 0,
              discount: Number(r.discount) || 0,
              paymentMode: r.paymentMode || 'Cash',
              createPaidInvoice: r.createPaidInvoice !== false,
              notes: r.notes ?? '',
            });

            if (activeProfileId) {
              if (!result.reusedExistingPatient) {
                await tagRecordProfile('patients', result.patient.id, activeProfileId);
              }
              await tagRecordProfile('visits', result.visit.id, activeProfileId);
              if (result.invoice) {
                await tagRecordProfile('invoices', result.invoice.id, activeProfileId);
              }
            }

            if (!result.reusedExistingPatient) {
              createdPatientsCount++;
              broadcastEvent(
                'patient:created',
                activeProfileId ? { ...result.patient, clinicProfileId: activeProfileId } : result.patient,
              );
            }
            broadcastEvent(
              'visit:created',
              activeProfileId ? { ...result.visit, clinicProfileId: activeProfileId } : result.visit,
            );
            if (result.invoice) {
              broadcastEvent(
                'invoice:paid',
                activeProfileId ? { ...result.invoice, clinicProfileId: activeProfileId } : result.invoice,
              );
            }
            importedCount++;
          } catch (rowErr) {
            errors.push({
              row: rowNum,
              message: rowErr instanceof Error ? rowErr.message : 'Row failed',
            });
          }
        }

        await logAudit(
          req.staff,
          'create',
          'visit',
          0,
          `Bulk imported ${importedCount} past notebook entries (${createdPatientsCount} new patients, ${errors.length} failed).`,
        );

        res.json({
          importedCount,
          createdPatientsCount,
          failedCount: errors.length,
          errors,
        });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Bulk import failed';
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
        if (!(await enforceRecordAccess(req, res, 'visit', sourceId, sourceVisit.department))) return;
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

        const clinicSettingsMap = await getClinicSettings();
        const referralVisit = await createVisitCheckIn({
          patientId: sourceVisit.patientId,
          department: body.targetDepartment,
          doctorCode: targetDoctor.code,
          visitType: 'Referral',
          chiefComplaints: body.reason ? [body.reason] : ['Cross-Department Referral'],
          consultationFee: resolveDepartmentConsultationFee(
            body.targetDepartment,
            targetDoctor.defaultFee,
            clinicSettingsMap,
          ),
          notes: `Referred by ${req.staff?.name ?? sourceVisit.doctorCode}`,
        });
        if (!referralVisit) {
          res.status(500).json({ error: 'Failed to create referral' });
          return;
        }

        broadcastEvent('visit:created', referralVisit);
        await logAudit(
          req.staff,
          'create',
          'visit',
          referralVisit.id,
          `Referred ${referralVisit.patient.fullName} to ${body.targetDepartment} (${targetDoctor.code}), token ${formatToken(referralVisit.department, referralVisit.tokenNumber)}.`,
        );
        res.status(201).json({ visit: referralVisit });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to create referral';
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
        if (!(await enforceRecordAccess(req, res, 'visit', visitId, existing.department))) return;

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
        const activeProfileId = await resolveRequestProfileId(req);

        // Only one patient can be at a cabin for a doctor at a time (scoped to active branch).
        // Reception sending a patient to cabin resets earlier cabin patients to waiting.
        // Doctor approval moves any earlier approved patient back to waiting.
        if (targetStatus === 'in_cabin' || targetStatus === 'in_consultation') {
          const targetDoctorCode = body.doctorCode ?? existing.doctorCode;
          const [sameDayVisits, scopedIds] = await Promise.all([
            listVisits(getTodayYmd()),
            activeProfileId ? getProfileScopedIds(activeProfileId) : Promise.resolve(null),
          ]);
          const conflictStatuses =
            targetStatus === 'in_cabin'
              ? ['in_cabin', 'in_consultation']
              : ['in_consultation'];
          for (const other of sameDayVisits) {
            if (scopedIds && !scopedIds.visitIds.has(other.id)) continue;
            if (
              other.id !== visitId &&
              other.doctorCode === targetDoctorCode &&
              conflictStatuses.includes(other.status)
            ) {
              const movedBack = await updateVisitConsultation(other.id, { status: 'waiting' });
              if (movedBack) {
                broadcastEvent(
                  'visit:updated',
                  activeProfileId ? { ...movedBack, clinicProfileId: activeProfileId } : movedBack,
                );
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

        if (!updatedVisit) {
          res.status(404).json({ error: 'Visit not found' });
          return;
        }

        let createdOrUpdatedInvoice = null;
        if (body.sendToBilling || targetStatus === 'billing_pending') {
          createdOrUpdatedInvoice = await upsertInvoiceForVisit(visitId);
          if (activeProfileId && createdOrUpdatedInvoice) {
            await tagRecordProfile('invoices', createdOrUpdatedInvoice.id, activeProfileId);
          }
          if (createdOrUpdatedInvoice) {
            broadcastEvent(
              'invoice:updated',
              activeProfileId
                ? { ...createdOrUpdatedInvoice, clinicProfileId: activeProfileId }
                : createdOrUpdatedInvoice,
            );
          }
        }

        broadcastEvent(
          'visit:updated',
          activeProfileId ? { ...updatedVisit, clinicProfileId: activeProfileId } : updatedVisit,
        );
        const changed: string[] = [];
        if (existing.status !== updatedVisit.status) {
          changed.push(`status ${existing.status} → ${updatedVisit.status}`);
        }
        if (body.diagnosis) {
          changed.push(`diagnosis: ${updatedVisit.diagnosis.join(', ') || 'none'}`);
        }
        if (body.prescriptions) {
          changed.push(`Rx ${updatedVisit.prescriptions.length} item(s)`);
        }
        if (body.procedures) {
          changed.push(`procedures ${updatedVisit.procedures.length}`);
        }
        if (
          body.consultationFee !== undefined &&
          existing.consultationFee !== updatedVisit.consultationFee
        ) {
          changed.push(`fee ₹${existing.consultationFee} → ₹${updatedVisit.consultationFee}`);
        }
        if (existing.doctorCode !== updatedVisit.doctorCode) {
          changed.push(`doctor ${existing.doctorCode} → ${updatedVisit.doctorCode}`);
        }
        await logAudit(
          req.staff,
          body.sendToBilling ? 'send_to_billing' : 'update',
          'visit',
          visitId,
          `Token ${formatToken(updatedVisit.department, updatedVisit.tokenNumber)} (${updatedVisit.patient.fullName}): ${changed.join('; ') || 'consultation saved'}.`,
        );
        res.json({ visit: updatedVisit, invoice: createdOrUpdatedInvoice });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to update consultation';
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
        if (!(await enforceRecordAccess(req, res, 'patient', Number(body.patientId)))) return;
        const created = await createAppointment({
          patientId: Number(body.patientId),
          department: body.department,
          doctorCode: body.doctorCode,
          appointmentDate: body.appointmentDate,
          timeSlot: body.timeSlot,
          reason: body.reason,
        });
        const activeProfileId = await resolveRequestProfileId(req);
        if (activeProfileId && created) {
          await tagRecordProfile('appointments', created.id, activeProfileId);
        }
        broadcastEvent(
          'appointment:created',
          activeProfileId && created ? { ...created, clinicProfileId: activeProfileId } : created,
        );
        await logAudit(
          req.staff,
          'create',
          'appointment',
          created?.id ?? '',
          `Booked appointment for ${created?.patient?.fullName ?? `patient #${body.patientId}`} on ${body.appointmentDate} ${body.timeSlot} (${body.department}, ${body.doctorCode}).`,
        );
        res.status(201).json({ appointment: created });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to book appointment';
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
        const existingAppt = await getAppointmentById(apptId);
        if (!existingAppt) {
          res.status(404).json({ error: 'Appointment not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'appointment', apptId, existingAppt.department))) return;
        const updatedAppt = await updateAppointmentStatus(apptId, 'checked_in');
        if (!updatedAppt) {
          res.status(404).json({ error: 'Appointment not found' });
          return;
        }
        const [doctor, clinicSettingsMap] = await Promise.all([
          getStaffProfileByCode(updatedAppt.doctorCode),
          getClinicSettings(),
        ]);
        const apptDept = (updatedAppt.department === 'dental' ? 'dental' : 'skin') as 'skin' | 'dental';
        const visit = await createVisitCheckIn({
          patientId: updatedAppt.patientId,
          department: apptDept,
          doctorCode: updatedAppt.doctorCode,
          visitType: 'Scheduled',
          chiefComplaints: updatedAppt.reason ? [updatedAppt.reason] : [],
          consultationFee: resolveDepartmentConsultationFee(
            apptDept,
            doctor?.defaultFee ?? 300,
            clinicSettingsMap,
          ),
        });
        if (!visit) {
          res.status(500).json({ error: 'Failed to check in appointment' });
          return;
        }
        const activeProfileId = await resolveRequestProfileId(req);
        if (activeProfileId) {
          await tagRecordProfile('visits', visit.id, activeProfileId);
          await tagRecordProfile('appointments', updatedAppt.id, activeProfileId);
        }
        broadcastEvent(
          'appointment:updated',
          activeProfileId ? { ...updatedAppt, clinicProfileId: activeProfileId } : updatedAppt,
        );
        broadcastEvent(
          'visit:created',
          activeProfileId ? { ...visit, clinicProfileId: activeProfileId } : visit,
        );
        await logAudit(
          req.staff,
          'update',
          'appointment',
          updatedAppt.id,
          `Checked in appointment for ${updatedAppt.patient?.fullName ?? `patient #${updatedAppt.patientId}`}, token ${formatToken(visit.department, visit.tokenNumber)}.`,
        );
        res.json({ appointment: updatedAppt, visit });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to check in appointment';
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
        const existingAppt = await getAppointmentById(apptId);
        if (!existingAppt) {
          res.status(404).json({ error: 'Appointment not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'appointment', apptId, existingAppt.department))) return;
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
        await logAudit(
          req.staff,
          'update',
          'appointment',
          updated.id,
          `Appointment for ${updated.patient?.fullName ?? `patient #${updated.patientId}`} marked ${status}.`,
        );
        res.json({ appointment: updated });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to update appointment';
        res.status(500).json({ error: message });
      }
    },
  );

  // Invoices & Billing
  app.get('/api/invoices', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const [rows, activeProfileId] = await Promise.all([
        listInvoices(),
        resolveRequestProfileId(req),
      ]);
      const scopedIds = activeProfileId ? await getProfileScopedIds(activeProfileId) : null;
      const doctorDept =
        req.staff?.role === 'doctor' &&
          (req.staff.department === 'skin' || req.staff.department === 'dental')
          ? req.staff.department
          : undefined;
      const filtered = rows.filter((inv) => {
        if (scopedIds && !scopedIds.invoiceIds.has(inv.id)) return false;
        if (doctorDept && inv.department !== doctorDept) return false;
        return true;
      });
      res.json({ invoices: filtered });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to fetch invoices';
      res.status(500).json({ error: message });
    }
  });

  app.post(
    '/api/invoices/:id/pay',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['receptionist', 'super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Only Reception, Doctor, or Super Admin can collect payments.' });
          return;
        }
        const invoiceId = Number(req.params['id']);
        if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
          res.status(400).json({ error: 'Invalid invoice ID' });
          return;
        }
        const existingInvoice = await getInvoiceById(invoiceId);
        if (!existingInvoice) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'invoice', invoiceId, existingInvoice.department))) return;
        const body = req.body as {
          discount?: number;
          paidAmount?: number;
          paymentMode?: string;
          note?: string;
        };
        const updatedInvoice = await settleInvoicePayment(invoiceId, {
          discount: Number(body.discount ?? 0),
          paidAmount: Number(body.paidAmount ?? 0),
          paymentMode: body.paymentMode || 'Cash',
          note: typeof body.note === 'string' ? body.note : undefined,
          receivedBy: req.staff?.name || req.staff?.code || '',
        });
        if (!updatedInvoice) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }

        const [updatedVisit, activeProfileId] = await Promise.all([
          getVisitById(updatedInvoice.visitId),
          resolveRequestProfileId(req),
        ]);
        broadcastEvent(
          'invoice:updated',
          activeProfileId ? { ...updatedInvoice, clinicProfileId: activeProfileId } : updatedInvoice,
        );
        if (updatedVisit) {
          broadcastEvent(
            'visit:updated',
            activeProfileId ? { ...updatedVisit, clinicProfileId: activeProfileId } : updatedVisit,
          );
        }
        await logAudit(
          req.staff,
          'payment',
          'invoice',
          updatedInvoice.id,
          `Invoice ${updatedInvoice.invoiceNumber} (${updatedInvoice.patient.fullName}): ₹${updatedInvoice.paidAmount} paid by ${updatedInvoice.paymentMode}, discount ₹${updatedInvoice.discount}, total ₹${updatedInvoice.total}, status ${updatedInvoice.status}.`,
        );

        res.json({ invoice: updatedInvoice, visit: updatedVisit, whatsapp: null });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to settle payment';
        res.status(500).json({ error: message });
      }
    },
  );

  // Server-generated Bill PDF download
  app.get(
    '/api/invoices/:id/bill.pdf',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const invoiceId = Number(req.params['id']);
        if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
          res.status(400).json({ error: 'Invalid invoice ID' });
          return;
        }
        const inv = await getInvoiceById(invoiceId);
        if (!inv) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }
        const visit = await getVisitById(inv.visitId);
        if (!visit) {
          res.status(404).json({ error: 'Visit not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'invoice', invoiceId, inv.department))) return;
        const staffList = await listPublicStaffProfiles();
        const doctor = staffList.find((s) => s.code === visit.doctorCode);
        const pdf = await generateInvoicePdf(
          inv as unknown as Parameters<typeof generateInvoicePdf>[0],
          visit as unknown as Parameters<typeof generateInvoicePdf>[1],
          doctor as unknown as Parameters<typeof generateInvoicePdf>[2],
        );
        const safeInv = inv.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="Bill-${safeInv}.pdf"`);
        res.send(pdf);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to generate bill PDF';
        res.status(500).json({ error: message });
      }
    },
  );

  // Server-generated Prescription PDF download
  app.get(
    '/api/visits/:id/prescription.pdf',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const visitId = Number(req.params['id']);
        if (!Number.isInteger(visitId) || visitId <= 0) {
          res.status(400).json({ error: 'Invalid visit ID' });
          return;
        }
        const visit = await getVisitById(visitId);
        if (!visit) {
          res.status(404).json({ error: 'Visit not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'visit', visitId, visit.department))) return;
        const staffList = await listPublicStaffProfiles();
        const doctor = staffList.find((s) => s.code === visit.doctorCode);
        const pdf = await generatePrescriptionPdf(
          visit as unknown as Parameters<typeof generatePrescriptionPdf>[0],
          doctor as unknown as Parameters<typeof generatePrescriptionPdf>[1],
        );
        const safeTok = formatToken(visit.department, visit.tokenNumber).replace(/[^a-zA-Z0-9_-]/g, '-');
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="Prescription-${safeTok}-${visit.visitDate}.pdf"`,
        );
        res.send(pdf);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to generate prescription PDF';
        res.status(500).json({ error: message });
      }
    },
  );

  // Manual send / retry Bill PDF + Prescription PDF via WhatsApp Business Cloud API
  app.post(
    '/api/invoices/:id/send-whatsapp',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        const invoiceId = Number(req.params['id']);
        if (!Number.isInteger(invoiceId) || invoiceId <= 0) {
          res.status(400).json({ error: 'Invalid invoice ID' });
          return;
        }
        const inv = await getInvoiceById(invoiceId);
        if (!inv) {
          res.status(404).json({ error: 'Invoice not found' });
          return;
        }
        const visit = await getVisitById(inv.visitId);
        if (!visit) {
          res.status(404).json({ error: 'Visit not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'invoice', invoiceId, inv.department))) return;
        const result = await dispatchWhatsAppBundle(inv, visit, req.staff);
        res.json({ whatsapp: result });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to send WhatsApp PDFs';
        res.status(500).json({ error: message });
      }
    },
  );

  // WhatsApp PDF delivery logs
  app.get('/api/whatsapp/logs', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const rawLimit = Number(req.query['limit'] ?? 60);
      const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.round(rawLimit))) : 60;
      const logs = await listWhatsAppLogs(limit);
      res.json({ logs });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load WhatsApp logs';
      res.status(500).json({ error: message });
    }
  });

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
        await logAudit(
          req.staff,
          'create',
          'template',
          created.id,
          `Added clinical template "${created.title}" (${created.department}, ${created.category}).`,
        );
        res.status(201).json({ template: created });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to create template';
        res.status(500).json({ error: message });
      }
    },
  );

  app.delete(
    '/api/templates/:id',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (!['super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Doctor or Super Admin access required to delete templates.' });
          return;
        }
        const id = Number(req.params['id']);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid template ID' });
          return;
        }
        const result = await deleteClinicalTemplate(id);
        broadcastEvent('template:updated', result);
        await logAudit(req.staff, 'delete', 'template', id, `Deleted clinical template #${id}.`);
        res.json(result);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to delete template';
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
      console.error('[api]', error);
      const message = 'Failed to send clinic alert';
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
        console.error('[api]', error);
        const message = 'Failed to acknowledge alert';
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
        console.error('[api]', error);
        const message = 'Failed to seal live query';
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
        console.error('[api]', error);
        const message = 'Failed to inspect Neon services';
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
        console.error('[api]', error);
        const message = 'Failed to invoke clinicpulse function';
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
        console.error('[api]', error);
        const message = 'Failed to load AI Gateway catalog';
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
        console.error('[api]', error);
        const message = 'Failed to generate care sheet';
        res.status(500).json({ error: message });
      }
    },
  );

  // Public waiting-room token display (no patient personal data)
  app.get('/api/public/token-display', async (_req: Request, res: Response) => {
    try {
      const [staff, todayVisits, settings] = await Promise.all([
        listPublicStaffProfiles(),
        listTodayVisitsForDisplay(),
        getClinicSettings(),
      ]);
      const today = getTodayYmd();
      const doctors = staff
        .filter((s) => s.role === 'doctor' && s.isActive)
        .map((doc) => {
          const docVisits = todayVisits.filter((v) => v.doctorCode === doc.code);
          const current = docVisits.find((v) => v.status === 'in_consultation') ?? null;
          const allWaiting = docVisits.filter((v) => v.status === 'waiting' && v.tokenNumber > 0);
          const waiting = allWaiting.slice(0, 6);
          const nameWords = (current?.patientName ?? '').trim().split(/\s+/).filter(Boolean);
          const initials = nameWords.length
            ? nameWords.map((w) => `${w[0].toUpperCase()}.`).join(' ')
            : null;
          const waitingCount = allWaiting.length;
          return {
            code: doc.code,
            name: doc.name,
            credentials: doc.credentials,
            department: doc.department,
            currentToken: current && current.tokenNumber > 0 ? current.tokenNumber : null,
            currentPatientName: initials,
            waitingTokens: waiting.map((v) => v.tokenNumber),
            waitingCount,
            estimatedWaitMinutes: waitingCount * 10,
          };
        });

      let announcement: Record<string, unknown> | null = null;
      try {
        const parsed = settings['tvCall'] ? (JSON.parse(settings['tvCall']) as Record<string, unknown>) : null;
        if (parsed && parsed.date === today) {
          announcement = parsed;
        }
      } catch {
        announcement = null;
      }

      res.json({
        clinic: {
          name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
          location: 'Khamgaon, Maharashtra',
        },
        today,
        generatedAt: new Date().toISOString(),
        doctors,
        announcement,
        ticker: {
          english: settings['tvNotice']?.trim() || DEFAULT_TV_NOTICE_EN,
          marathi: settings['tvNoticeMarathi']?.trim() || DEFAULT_TV_NOTICE_MR,
        },
      });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load token display';
      res.status(500).json({ error: message });
    }
  });

  // Public UPI details for payment QR (supports per-doctor ?doctorCode= override)
  app.get('/api/public/upi', async (req: Request, res: Response) => {
    try {
      const doctorCode =
        typeof req.query['doctorCode'] === 'string' ? req.query['doctorCode'].trim() : '';
      const settings = await getClinicSettings();
      const clinicUpiId = settings['upiId'] ?? '';
      const clinicPayeeName = settings['payeeName'] ?? 'Chaudhari Skin & Dental Care Clinic';
      if (doctorCode) {
        const doctorUpiMap = parseDoctorUpiMap(settings);
        const docEntry = doctorUpiMap[doctorCode];
        if (docEntry?.upiId) {
          let fallbackName = clinicPayeeName;
          if (!docEntry.payeeName) {
            const staffRow = await getStaffProfileByCode(doctorCode);
            if (staffRow?.name) fallbackName = staffRow.name;
          }
          res.json({
            upiId: docEntry.upiId,
            payeeName: docEntry.payeeName || fallbackName,
            doctorCode,
            isDoctorSpecific: true,
          });
          return;
        }
      }
      res.json({
        upiId: clinicUpiId,
        payeeName: clinicPayeeName,
        doctorCode: doctorCode || undefined,
        isDoctorSpecific: false,
      });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load UPI settings';
      res.status(500).json({ error: message });
    }
  });

  // Clinic settings: staff read, super admin write
  app.get('/api/settings', requireStaffSession, async (_req: StaffAuthRequest, res: Response) => {
    try {
      const settings = await getClinicSettings();
      res.json({ settings: buildSettingsPayload(settings) });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load settings';
      res.status(500).json({ error: message });
    }
  });

  app.put('/api/settings', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Super Admin access required.' });
        return;
      }
      const body = req.body as {
        upiId?: string;
        payeeName?: string;
        doctorUpiMap?: Record<string, { upiId?: string; payeeName?: string }>;
        tvNotice?: string;
        tvNoticeMarathi?: string;
        whatsappAutoSend?: boolean;
        whatsappPhoneNumberId?: string;
        whatsappCountryCode?: string;
        whatsappAccessToken?: string;
        receiptGenerationEnabled?: boolean;
        skinConsultationFee?: number;
        dentalConsultationFee?: number;
      };
      const current = await getClinicSettings();
      const updates: Record<string, string> = {};

      if (body.upiId !== undefined) {
        const upiId = body.upiId.trim();
        if (upiId && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,}$/.test(upiId)) {
          res.status(400).json({ error: 'Enter a valid UPI ID, for example clinic@upi.' });
          return;
        }
        updates['upiId'] = upiId;
      }
      if (body.payeeName !== undefined) {
        const payeeName =
          body.payeeName.trim() || 'Chaudhari Skin & Dental Care Clinic';
        if (payeeName.length > 80) {
          res.status(400).json({ error: 'Payee name must be 80 characters or less.' });
          return;
        }
        updates['payeeName'] = payeeName;
      }
      if (body.doctorUpiMap !== undefined) {
        if (
          !body.doctorUpiMap ||
          typeof body.doctorUpiMap !== 'object' ||
          Array.isArray(body.doctorUpiMap)
        ) {
          res.status(400).json({ error: 'Invalid doctor UPI settings format.' });
          return;
        }
        const cleanedMap: Record<string, { upiId: string; payeeName?: string }> = {};
        for (const [docCode, entry] of Object.entries(body.doctorUpiMap)) {
          if (!docCode.trim() || !entry || typeof entry !== 'object') continue;
          const docUpi = typeof entry.upiId === 'string' ? entry.upiId.trim() : '';
          const docPayee = typeof entry.payeeName === 'string' ? entry.payeeName.trim() : '';
          if (docUpi && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,}$/.test(docUpi)) {
            res.status(400).json({
              error: `Invalid UPI ID for ${docCode}. Example: doctorname@okaxis`,
            });
            return;
          }
          if (docPayee.length > 80) {
            res.status(400).json({
              error: `Payee name for ${docCode} must be 80 characters or less.`,
            });
            return;
          }
          if (docUpi || docPayee) {
            cleanedMap[docCode.trim()] = {
              upiId: docUpi,
              ...(docPayee ? { payeeName: docPayee } : {}),
            };
          }
        }
        updates['doctorUpiMap'] = JSON.stringify(cleanedMap);
      }
      if (body.tvNotice !== undefined) {
        const tvNotice = body.tvNotice.trim();
        if (tvNotice.length > 300) {
          res.status(400).json({ error: 'TV notice must be 300 characters or less.' });
          return;
        }
        updates['tvNotice'] = tvNotice;
      }
      if (body.tvNoticeMarathi !== undefined) {
        const tvNoticeMarathi = body.tvNoticeMarathi.trim();
        if (tvNoticeMarathi.length > 300) {
          res.status(400).json({ error: 'TV Marathi notice must be 300 characters or less.' });
          return;
        }
        updates['tvNoticeMarathi'] = tvNoticeMarathi;
      }
      if (body.whatsappAutoSend !== undefined) {
        updates['whatsappAutoSend'] = body.whatsappAutoSend ? 'true' : 'false';
      }
      if (body.whatsappPhoneNumberId !== undefined) {
        const pid = body.whatsappPhoneNumberId.trim();
        if (pid && !/^\d{6,32}$/.test(pid)) {
          res.status(400).json({ error: 'WhatsApp Phone Number ID should contain only digits.' });
          return;
        }
        updates['whatsappPhoneNumberId'] = pid;
      }
      if (body.whatsappCountryCode !== undefined) {
        const cc = body.whatsappCountryCode.replace(/\D/g, '') || '91';
        updates['whatsappCountryCode'] = cc.slice(0, 4);
      }
      if (typeof body.whatsappAccessToken === 'string' && body.whatsappAccessToken.trim() !== '') {
        updates['whatsappAccessToken'] = encryptSecret(body.whatsappAccessToken.trim());
      }
      if (body.receiptGenerationEnabled !== undefined) {
        updates['receiptGenerationEnabled'] = body.receiptGenerationEnabled ? 'true' : 'false';
      }
      if (body.skinConsultationFee !== undefined) {
        const fee = Math.max(0, Math.round(Number(body.skinConsultationFee) || 0));
        updates['skinConsultationFee'] = String(fee);
      }
      if (body.dentalConsultationFee !== undefined) {
        const fee = Math.max(0, Math.round(Number(body.dentalConsultationFee) || 0));
        updates['dentalConsultationFee'] = String(fee);
      }
      if (Object.keys(updates).length === 0) {
        res.json({ settings: buildSettingsPayload(current) });
        return;
      }
      const saved = await saveClinicSettings(updates);
      const payload = buildSettingsPayload(saved);
      broadcastEvent('settings:updated', payload);
      await logAudit(
        req.staff,
        'update',
        'settings',
        Object.keys(updates).join(','),
        `Updated clinic settings: ${Object.keys(updates)
          .map((k) => (k === 'whatsappAccessToken' ? 'whatsappAccessToken (masked)' : k))
          .join(', ')}.`,
      );
      res.json({ settings: payload });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to save settings';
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
        if (!(await enforceRecordAccess(req, res, 'patient', patientId))) return;
        const rows = await listPatientAttachments(patientId);
        const storageConfigured = isPatientStorageConfigured();
        const attachments = await Promise.all(
          rows.map(async (row) => {
            let url: string | null = null;
            if (row.storageKey.startsWith('data:')) {
              url = row.storageKey;
            } else if (storageConfigured) {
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
        console.error('[api]', error);
        const message = 'Failed to load attachments';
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
        if (!(await enforceRecordAccess(req, res, 'patient', patientId))) return;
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
        const allowedCategories = [
          'prescription',
          'report',
          'xray',
          'photo',
          'exam_photo',
          'before_skin',
          'after_skin',
          'before_dental',
          'after_dental',
          'other',
        ];
        const category = allowedCategories.includes(body.category ?? '')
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
        const storageConfigured = isPatientStorageConfigured();
        const storageKey = storageConfigured
          ? buildPatientFileKey(patientId, mimeType)
          : `data:${mimeType};base64,${rawBase64}`;
        if (storageConfigured) {
          await putPatientFile(storageKey, buffer, mimeType);
        }
        const row = await createPatientAttachment({
          patientId,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          category,
          storageKey,
          uploadedBy: req.staff?.name ?? req.staff?.code ?? '',
        });
        const url = storageConfigured
          ? await getPatientFileSignedUrl(storageKey).catch(() => null)
          : storageKey;
        await logAudit(
          req.staff,
          'create',
          'attachment',
          row.id,
          `Uploaded ${category} file "${fileName}" (${Math.round(buffer.length / 1024)} KB) for patient #${patientId}.`,
        );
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
        console.error('[api]', error);
        const message = 'Failed to upload attachment';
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
        if (!['super_admin', 'doctor'].includes(req.staff?.role ?? '')) {
          res.status(403).json({ error: 'Only Doctors and Super Admin can delete attachments.' });
          return;
        }
        const row = await getPatientAttachment(id);
        if (!row) {
          res.status(404).json({ error: 'Attachment not found' });
          return;
        }
        if (!(await enforceRecordAccess(req, res, 'patient', row.patientId))) return;
        if (!row.storageKey.startsWith('data:') && isPatientStorageConfigured()) {
          try {
            await deletePatientFile(row.storageKey);
          } catch (err) {
            console.error('Failed to delete stored object:', err);
          }
        }
        await deletePatientAttachment(id);
        await logAudit(
          req.staff,
          'delete',
          'attachment',
          id,
          `Deleted attachment "${row.fileName}" for patient #${row.patientId}.`,
        );
        res.json({ deletedId: id });
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to delete attachment';
        res.status(500).json({ error: message });
      }
    },
  );

  // Reception calls a token on the TV display (TV shows banner + speaks Marathi phrase).
  app.post('/api/tv-call', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      const body = req.body as {
        tokenNumber?: number;
        department?: string;
        doctorCode?: string;
        patientName?: string;
      };
      const tokenNumber = Number(body.tokenNumber);
      const department = body.department === 'dental' ? 'dental' : body.department === 'skin' ? 'skin' : null;
      if (!Number.isInteger(tokenNumber) || tokenNumber <= 0 || !department) {
        res.status(400).json({ error: 'Valid token number and department are required.' });
        return;
      }
      const staffList = await listPublicStaffProfiles();
      const doctors = staffList.filter((s) => s.role === 'doctor' && s.isActive);
      let doctor = body.doctorCode ? doctors.find((d) => d.code === body.doctorCode) : undefined;
      if (!doctor) {
        doctor = doctors.find((d) => d.department === department);
      }
      const doctorIndex = doctor ? doctors.findIndex((d) => d.code === doctor.code) : -1;
      const cabinNumber = doctorIndex >= 0 ? doctorIndex + 1 : 1;
      const tokenLabel = formatToken(department, tokenNumber);
      const spokenPrefix = department === 'skin' ? 'एस' : 'डी';
      const call = {
        id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        date: getTodayYmd(),
        tokenNumber,
        tokenLabel,
        department,
        doctorCode: doctor?.code ?? '',
        doctorName: doctor?.name ?? '',
        cabinNumber,
        englishText: `Token ${tokenLabel}, please go to Cabin ${cabinNumber}.`,
        marathiText: `टोकन ${spokenPrefix} ${tokenNumber}, कृपया केबिन क्रमांक ${cabinNumber} मध्ये जा.`,
        calledAt: new Date().toISOString(),
        calledBy: req.staff?.name ?? '',
      };
      await saveClinicSettings({ tvCall: JSON.stringify(call) });
      broadcastEvent('tv:call', call);
      await logAudit(
        req.staff,
        'call',
        'visit',
        call.tokenLabel,
        `Called token ${call.tokenLabel}${body.patientName ? ` (${body.patientName})` : ''} on TV for Cabin ${cabinNumber}${doctor ? ` (${doctor.name})` : ''
        }.`,
      );
      res.status(201).json({ call });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to call token on TV';
      res.status(500).json({ error: message });
    }
  });

  // Public online appointment booking options (doctors + time slots, no private data)
  app.get('/api/public/booking-options', async (_req: Request, res: Response) => {
    try {
      const staff = await listPublicStaffProfiles();
      const doctors = staff
        .filter((s) => s.role === 'doctor' && s.isActive)
        .map((d) => ({
          code: d.code,
          name: d.name,
          credentials: d.credentials,
          department: d.department,
        }));
      res.json({
        clinic: {
          name: 'Chaudhari Skin and Dental Care Multispeciality Clinic',
          location: 'Khamgaon, Maharashtra',
        },
        today: getTodayYmd(),
        timeSlots: [...CLINIC_TIME_SLOTS],
        doctors,
      });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load booking options';
      res.status(500).json({ error: message });
    }
  });

  // Public online appointment booking (creates or reuses patient, books appointment)
  app.post('/api/public/appointments', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        fullName?: string;
        age?: number | string;
        gender?: string;
        phone?: string;
        city?: string;
        department?: string;
        doctorCode?: string;
        appointmentDate?: string;
        timeSlot?: string;
        reason?: string;
      };
      const fullName = (body.fullName ?? '').trim();
      const phone = (body.phone ?? '').trim();
      const age = Number(body.age);
      const gender = ['Female', 'Male', 'Other'].includes(body.gender ?? '')
        ? (body.gender as string)
        : 'Other';
      const department =
        body.department === 'dental' ? 'dental' : body.department === 'skin' ? 'skin' : null;
      const doctorCode = (body.doctorCode ?? '').trim();
      const appointmentDate = (body.appointmentDate ?? '').trim();
      const timeSlot = (body.timeSlot ?? '').trim();

      const clientIp = req.ip || 'unknown';
      if (isRateLimited(`public-booking:${clientIp}`, 5, 10 * 60 * 1000)) {
        res.status(429).json({ error: 'Too many booking requests. Please try again in a few minutes.' });
        return;
      }

      if (!fullName || fullName.length > 100) {
        res.status(400).json({ error: 'Please enter the patient full name.' });
        return;
      }
      if (!/^\d{10}$/.test(phone.replace(/\D/g, '').slice(-10)) || phone.replace(/\D/g, '').length < 10) {
        res.status(400).json({ error: 'Please enter a valid 10-digit mobile number.' });
        return;
      }
      if (!Number.isFinite(age) || age < 0 || age > 120) {
        res.status(400).json({ error: 'Please enter a valid age.' });
        return;
      }
      if (!department || !doctorCode) {
        res.status(400).json({ error: 'Please select section and doctor.' });
        return;
      }
      const doctor = await getStaffProfileByCode(doctorCode);
      if (!doctor || !doctor.isActive || doctor.role !== 'doctor' || doctor.department !== department) {
        res.status(400).json({ error: 'Selected doctor is not available for this section.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate) || appointmentDate < getTodayYmd()) {
        res.status(400).json({ error: 'Please select today or a future date.' });
        return;
      }
      if (!(CLINIC_TIME_SLOTS as readonly string[]).includes(timeSlot)) {
        res.status(400).json({ error: 'Please select a clinic time slot.' });
        return;
      }

      const { patient, reusedExisting } = await createPatient({
        fullName,
        age: Math.round(age),
        gender,
        phone,
        city: (body.city ?? '').trim() || 'Khamgaon',
      });
      // Public bookings always belong to the primary clinic, never a header-selected branch.
      const activeProfileId = await getPrimaryClinicProfileId();
      if (activeProfileId && !reusedExisting) {
        await tagRecordProfile('patients', patient.id, activeProfileId);
      }
      broadcastEvent(
        reusedExisting ? 'patient:updated' : 'patient:created',
        activeProfileId && !reusedExisting ? { ...patient, clinicProfileId: activeProfileId } : patient,
      );

      const created = await createAppointment({
        patientId: patient.id,
        department,
        doctorCode: doctor.code,
        appointmentDate,
        timeSlot,
        reason: `Online booking${body.reason?.trim() ? `: ${body.reason.trim().slice(0, 160)}` : ''}`,
      });
      if (created && activeProfileId) {
        await tagRecordProfile('appointments', created.id, activeProfileId);
      }
      if (created) {
        broadcastEvent('appointment:created', created);
      }
      await logAudit(
        { code: 'online_booking', name: 'Online Booking', role: 'system', department: 'public' },
        'create',
        'appointment',
        created?.id ?? '',
        `Online booking: ${patient.fullName} (${patient.uhid}) on ${appointmentDate} ${timeSlot} with ${doctor.name} (${department}).`,
      );
      res.status(201).json({
        appointment: created
          ? {
            id: created.id,
            department: created.department,
            doctorCode: created.doctorCode,
            appointmentDate: created.appointmentDate,
            timeSlot: created.timeSlot,
            status: created.status,
          }
          : null,
        patient: { fullName: patient.fullName, ...(reusedExisting ? {} : { uhid: patient.uhid }) },
      });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to book appointment';
      res.status(500).json({ error: message });
    }
  });

  // Audit log viewer (Super Admin only)
  app.get('/api/audit-logs', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Super Admin access required.' });
        return;
      }
      const rawLimit = Number(req.query['limit'] ?? 100);
      const limit = Number.isFinite(rawLimit) ? Math.min(300, Math.max(1, Math.round(rawLimit))) : 100;
      const logs = await listAuditLogs(limit);
      res.json({ logs });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load audit logs';
      res.status(500).json({ error: message });
    }
  });

  // Daily backups (Super Admin manual control + download)
  app.get('/api/admin/backups', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Super Admin access required.' });
        return;
      }
      const backups = await listClinicBackups();
      res.json({ backups, today: getTodayYmd() });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Failed to load backups';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/admin/backups/run', requireStaffSession, async (req: StaffAuthRequest, res: Response) => {
    try {
      if (req.staff?.role !== 'super_admin') {
        res.status(403).json({ error: 'Super Admin access required.' });
        return;
      }
      const backup = await runClinicBackup();
      const totalRows = Object.values(backup.tableCounts ?? {}).reduce((sum, n) => sum + Number(n || 0), 0);
      await logAudit(
        req.staff,
        'create',
        'backup',
        backup.backupDate,
        `Clinic backup saved for ${backup.backupDate} (${totalRows} rows, ${Math.round(backup.sizeBytes / 1024)} KB).`,
      );
      res.status(201).json({ backup });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Backup failed';
      res.status(500).json({ error: message });
    }
  });

  app.get(
    '/api/admin/backups/:date/download',
    requireStaffSession,
    async (req: StaffAuthRequest, res: Response) => {
      try {
        if (req.staff?.role !== 'super_admin') {
          res.status(403).json({ error: 'Super Admin access required.' });
          return;
        }
        const date = String(req.params['date'] || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          res.status(400).json({ error: 'Invalid backup date.' });
          return;
        }
        const row = await getClinicBackupByDate(date);
        if (!row) {
          res.status(404).json({ error: 'Backup not found for this date.' });
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="csdcmc-backup-${date}.json"`,
        );
        res.send(row.payload);
      } catch (error) {
        console.error('[api]', error);
        const message = 'Failed to download backup';
        res.status(500).json({ error: message });
      }
    },
  );

  // Automatic daily backup endpoint (Vercel Cron, daily at 12:00 AM IST = 18:30 UTC)
  app.get('/api/cron/backup', async (req: Request, res: Response) => {
    try {
      const secret = process.env['CRON_SECRET']?.trim();
      const auth = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
      const bearer = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      let allowed = false;
      if (secret && bearer && constantTimeEqual(bearer, secret)) {
        allowed = true;
      } else if (bearer) {
        const staffToken = verifyStaffToken(bearer);
        const profile = staffToken ? await getStaffProfileByCode(staffToken.code).catch(() => null) : null;
        allowed = Boolean(
          staffToken?.role === 'super_admin' &&
            profile?.isActive &&
            profile.role === 'super_admin' &&
            staffToken.iat >= (profile.updatedAt ? new Date(profile.updatedAt).getTime() : 0),
        );
      }
      if (!allowed) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const backup = await runClinicBackup();
      const totalRows = Object.values(backup.tableCounts ?? {}).reduce((sum, n) => sum + Number(n || 0), 0);
      await logAudit(
        null,
        'create',
        'backup',
        backup.backupDate,
        `Automatic daily backup saved for ${backup.backupDate} (${totalRows} rows, ${Math.round(backup.sizeBytes / 1024)} KB).`,
      );
      res.json({ ok: true, backup });
    } catch (error) {
      console.error('[api]', error);
      const message = 'Automatic backup failed';
      res.status(500).json({ error: message });
    }
  });

  registerPractoRoutes(app, requireStaffSession, logAudit);

  return app;
}
