import { functionBaseUrl } from '@neon/env';
import { createRealtime, type SealedLiveQuery } from '@neon/realtime/server';
import { drizzleAdapter } from '@neon/realtime-drizzle';
import { desc, eq } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import OpenAI from 'openai';
import { db } from '../db/index.ts';
import { clinicAlerts, users } from '../db/schema.ts';
import { getTodayYmd } from '../utils/clinicLogic.ts';

export interface VerifiedNeonAuthUser {
  sub: string;
  email: string;
  name: string;
}

export interface LiveClinicAlertRow {
  id: number;
  sender_code: string;
  sender_name: string;
  target_role: string;
  target_code: string;
  alert_type: string;
  message: string;
  status: string;
  acknowledged_by: string;
  created_at: Date;
  acknowledged_at: Date | null;
}

export interface AiGatewayModelEntry {
  id: string;
  name: string;
  owned_by: string;
  enabled: boolean;
  unavailable_reason?: string;
  recovery_url?: string;
}

let cachedJwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  const jwksUrl = process.env['NEON_AUTH_JWKS_URL']?.trim();
  if (!jwksUrl) return null;
  if (!cachedJwks) {
    cachedJwks = createRemoteJWKSet(new URL(jwksUrl));
  }
  return cachedJwks;
}

export async function verifyNeonAuthJwt(token: string): Promise<VerifiedNeonAuthUser | null> {
  const authBaseUrl = process.env['NEON_AUTH_BASE_URL']?.trim();
  const jwks = getJwks();
  if (!authBaseUrl || !jwks) return null;

  try {
    const origin = new URL(authBaseUrl).origin;
    const { payload } = await jwtVerify(token, jwks, {
      issuer: origin,
      audience: origin,
    });
    if (!payload.sub) return null;
    return {
      sub: String(payload.sub),
      email: typeof payload['email'] === 'string' ? payload['email'] : '',
      name: typeof payload['name'] === 'string' ? payload['name'] : '',
    };
  } catch {
    return null;
  }
}

export async function upsertNeonAuthUser(user: VerifiedNeonAuthUser) {
  const existing = await db.select().from(users).where(eq(users.uid, user.sub)).limit(1);
  if (existing[0]) {
    if (
      (user.email && existing[0].email !== user.email) ||
      (user.name && existing[0].displayName !== user.name)
    ) {
      const [updated] = await db
        .update(users)
        .set({
          email: user.email || existing[0].email,
          displayName: user.name || existing[0].displayName,
        })
        .where(eq(users.id, existing[0].id))
        .returning();
      return updated;
    }
    return existing[0];
  }
  const [inserted] = await db
    .insert(users)
    .values({
      uid: user.sub,
      email: user.email || `${user.sub}@neon-auth.local`,
      displayName: user.name || user.email || 'Clinic Director',
    })
    .returning();
  return inserted;
}

function parseDatabaseName(): string {
  const raw = process.env['DATABASE_URL']?.trim();
  if (!raw) return 'neondb';
  try {
    const parsed = new URL(raw);
    return parsed.pathname.replace(/^\//, '') || 'neondb';
  } catch {
    return 'neondb';
  }
}

let realtimeInstance: ReturnType<typeof createRealtime> | null = null;

export function getNeonRealtimeServer() {
  const secret = process.env['NEON_REALTIME_SECRET']?.trim();
  if (!secret) return null;
  if (!realtimeInstance) {
    realtimeInstance = createRealtime({
      secret,
      db: parseDatabaseName(),
      adapter: drizzleAdapter(),
      debugMode: process.env['NODE_ENV'] !== 'production',
    });
  }
  return realtimeInstance;
}

export async function sealClinicAlertsQuery(): Promise<SealedLiveQuery<LiveClinicAlertRow> | null> {
  const rt = getNeonRealtimeServer();
  if (!rt) return null;

  // Keys MUST match exact Postgres column names (snake_case) for @neon/realtime-drizzle
  const query = db
    .select({
      id: clinicAlerts.id,
      sender_code: clinicAlerts.senderCode,
      sender_name: clinicAlerts.senderName,
      target_role: clinicAlerts.targetRole,
      target_code: clinicAlerts.targetCode,
      alert_type: clinicAlerts.alertType,
      message: clinicAlerts.message,
      status: clinicAlerts.status,
      acknowledged_by: clinicAlerts.acknowledgedBy,
      created_at: clinicAlerts.createdAt,
      acknowledged_at: clinicAlerts.acknowledgedAt,
    })
    .from(clinicAlerts)
    .orderBy(desc(clinicAlerts.id))
    .limit(25);

  return (await rt.seal({ query })) as SealedLiveQuery<LiveClinicAlertRow>;
}

export async function listAiGatewayModels(): Promise<{
  configured: boolean;
  baseUrl: string;
  models: AiGatewayModelEntry[];
  enabledCount: number;
  recoveryUrl?: string;
  unavailableReason?: string;
}> {
  const baseUrl = process.env['NEON_AI_GATEWAY_BASE_URL']?.trim() ?? '';
  const token = process.env['NEON_AI_GATEWAY_TOKEN']?.trim() ?? '';
  if (!baseUrl || !token) {
    return { configured: false, baseUrl: '', models: [], enabledCount: 0 };
  }

  const res = await fetch(`${baseUrl}/v1/models`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw new Error(`AI Gateway /v1/models returned HTTP ${res.status}`);
  }

  const json = (await res.json()) as { data?: AiGatewayModelEntry[] };
  const models = Array.isArray(json.data) ? json.data : [];
  const enabledModels = models.filter((m) => m.enabled);
  const firstDisabled = models.find((m) => !m.enabled);

  return {
    configured: true,
    baseUrl,
    models,
    enabledCount: enabledModels.length,
    recoveryUrl: firstDisabled?.recovery_url,
    unavailableReason: enabledModels.length === 0 ? firstDisabled?.unavailable_reason : undefined,
  };
}

export async function generatePatientCareSheet(input: {
  patientName: string;
  department: 'skin' | 'dental';
  doctorName: string;
  diagnosis: string[];
  procedures: string[];
  medicines: string[];
}): Promise<{
  ok: boolean;
  model?: string;
  careSheet?: string;
  creditsRequired?: boolean;
  recoveryUrl?: string;
  error?: string;
}> {
  const catalog = await listAiGatewayModels();
  if (!catalog.configured) {
    return { ok: false, error: 'Neon AI Gateway credentials are not configured.' };
  }
  const activeModel = catalog.models.find((m) => m.enabled);
  if (!activeModel) {
    return {
      ok: false,
      creditsRequired: true,
      recoveryUrl: catalog.recoveryUrl,
      error:
        'Neon AI Gateway is wired, but no models are enabled until AI Gateway credits are added on Neon Billing.',
    };
  }

  const client = new OpenAI({
    apiKey: process.env['NEON_AI_GATEWAY_TOKEN']!,
    baseURL: `${catalog.baseUrl}/v1`,
  });

  const prompt = [
    `Draft a concise, reassuring 4-bullet patient aftercare sheet in simple English for ${input.patientName}.`,
    `Clinic: Chaudhari Skin and Dental Care Multispeciality Clinic, Khamgaon.`,
    `Department: ${input.department === 'skin' ? 'Dermatology & Skin' : 'Dental & Oral Care'} (${input.doctorName}).`,
    input.diagnosis.length ? `Diagnosis: ${input.diagnosis.join(', ')}.` : '',
    input.procedures.length ? `Procedures performed: ${input.procedures.join(', ')}.` : '',
    input.medicines.length ? `Prescribed: ${input.medicines.join('; ')}.` : '',
    `Keep it practical for an Indian clinic patient (diet/sunscreen/hygiene precautions).`,
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const completion = await client.chat.completions.create({
      model: activeModel.id,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 300,
    });

    const text = completion.choices[0]?.message?.content?.trim() ?? '';
    return { ok: true, model: activeModel.id, careSheet: text };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI Gateway request failed';
    return {
      ok: false,
      creditsRequired: message.includes('paid_plan_required') || message.includes('403'),
      recoveryUrl: catalog.recoveryUrl,
      error: message,
    };
  }
}

export async function invokeClinicPulseFunction(date?: string) {
  const pulseUrl = functionBaseUrl('clinicpulse');
  const secret = process.env['CLINIC_PULSE_SECRET']?.trim() ?? '';
  const targetDate = date || getTodayYmd();

  const res = await fetch(`${pulseUrl}?date=${encodeURIComponent(targetDate)}`, {
    headers: secret ? { 'X-Clinic-Secret': secret } : {},
  });
  const body = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(String(body['error'] ?? `clinicpulse HTTP ${res.status}`));
  }
  return { url: pulseUrl, ...body };
}

export async function getNeonServicesHealth() {
  const health: Record<string, unknown> = {
    branch: process.env['NEON_BRANCH'] ?? 'production',
    branchId: process.env['NEON_BRANCH_ID'] ?? '',
  };

  // 1. Postgres
  try {
    await db.execute('SELECT 1');
    health['postgres'] = { status: 'connected', pooled: Boolean(process.env['DATABASE_URL']?.includes('-pooler')) };
  } catch (err) {
    health['postgres'] = {
      status: 'error',
      error: err instanceof Error ? err.message : 'Connection failed',
    };
  }

  // 2. Neon Auth
  health['auth'] = {
    configured: Boolean(process.env['NEON_AUTH_BASE_URL'] && process.env['NEON_AUTH_JWKS_URL']),
    baseUrl: process.env['NEON_AUTH_BASE_URL'] ?? '',
  };

  // 3. Neon Realtime
  health['realtime'] = {
    configured: Boolean(process.env['NEON_REALTIME_URL'] && process.env['NEON_REALTIME_SECRET']),
    url: process.env['NEON_REALTIME_URL'] ?? '',
  };

  // 4. Neon Functions
  try {
    const helloUrl = functionBaseUrl('hello');
    const helloRes = await fetch(helloUrl);
    const helloText = await helloRes.text();
    const pulse = await invokeClinicPulseFunction();
    health['functions'] = {
      status: 'live',
      helloUrl,
      helloResponse: helloText.trim(),
      clinicPulse: pulse,
    };
  } catch (err) {
    health['functions'] = {
      status: 'error',
      error: err instanceof Error ? err.message : 'Function invocation failed',
    };
  }

  // 5. Neon AI Gateway
  try {
    const gw = await listAiGatewayModels();
    health['aiGateway'] = {
      status: gw.enabledCount > 0 ? 'ready' : 'credits_required',
      baseUrl: gw.baseUrl,
      catalogCount: gw.models.length,
      enabledCount: gw.enabledCount,
      unavailableReason: gw.unavailableReason ?? null,
      recoveryUrl: gw.recoveryUrl ?? null,
    };
  } catch (err) {
    health['aiGateway'] = {
      status: 'error',
      error: err instanceof Error ? err.message : 'Gateway check failed',
    };
  }

  return health;
}
