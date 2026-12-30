import crypto from 'node:crypto';

// AES-256-GCM encryption for secrets stored in the database (e.g. WhatsApp token).
// Key is derived from env secrets so it is stable across restarts and serverless instances.

function encryptionKey(): Buffer {
  const material =
    process.env['STAFF_SESSION_SECRET']?.trim() ||
    process.env['NEON_REALTIME_SECRET']?.trim() ||
    process.env['DATABASE_URL']?.trim() ||
    '';
  return crypto
    .createHash('sha256')
    .update(`csdcmc-secret-box:${material}`)
    .digest();
}

const PREFIX = 'enc:v1:';

export function encryptSecret(plain: string): string {
  if (!plain || plain.startsWith(PREFIX)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

export function decryptSecret(value: string): string {
  if (!value) return '';
  if (!value.startsWith(PREFIX)) return value; // legacy plaintext value
  try {
    const [ivPart, tagPart, dataPart] = value.slice(PREFIX.length).split('.');
    if (!ivPart || !tagPart || !dataPart) return '';
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      encryptionKey(),
      Buffer.from(ivPart, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    const out = Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]);
    return out.toString('utf8');
  } catch {
    return '';
  }
}
