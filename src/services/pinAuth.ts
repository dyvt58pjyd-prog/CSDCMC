import crypto from 'node:crypto';

export interface StaffSessionPayload {
  code: string;
  name: string;
  role: string;
  department: string;
  iat: number;
  exp: number;
}

function resolveSessionSecret(): string {
  const explicit = process.env['STAFF_SESSION_SECRET']?.trim();
  if (explicit) return explicit;
  const seed = process.env['NEON_REALTIME_SECRET']?.trim();
  if (seed) {
    return crypto.createHmac('sha256', 'chaudhari-clinic-session-key').update(seed).digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

/** Constant-time string compare for secrets (PINs, cron secret). */
export function constantTimeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

const SESSION_SECRET = resolveSessionSecret();

export function hashPin(pin: string, providedSalt?: string): string {
  const salt = providedSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derivedBuffer = crypto.scryptSync(pin, salt, 32);
  const originalBuffer = Buffer.from(originalHex, 'hex');
  if (derivedBuffer.length !== originalBuffer.length) return false;
  return crypto.timingSafeEqual(derivedBuffer, originalBuffer);
}

export function signStaffToken(staff: {
  code: string;
  name: string;
  role: string;
  department: string;
}): string {
  const now = Date.now();
  const payload: StaffSessionPayload = {
    ...staff,
    iat: now,
    exp: now + 24 * 60 * 60 * 1000, // 24-hour session; PIN change or deactivation revokes it early
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyStaffToken(token: string): StaffSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encodedPayload, providedSig] = token.split('.');
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as StaffSessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
