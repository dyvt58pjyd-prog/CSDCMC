import crypto from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const PATIENT_FILES_BUCKET = 'patient-files';

export function isPatientStorageConfigured(): boolean {
  return Boolean(
    process.env['AWS_ENDPOINT_URL_S3'] &&
      process.env['AWS_ACCESS_KEY_ID'] &&
      process.env['AWS_SECRET_ACCESS_KEY'],
  );
}

let cachedClient: S3Client | null = null;

function getClient(): S3Client {
  if (!cachedClient) {
    cachedClient = new S3Client({
      region: process.env['AWS_REGION'] || 'us-east-2',
      endpoint: process.env['AWS_ENDPOINT_URL_S3'],
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env['AWS_ACCESS_KEY_ID'] ?? '',
        secretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'] ?? '',
      },
    });
  }
  return cachedClient;
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
};

export function extensionForMime(mimeType: string): string {
  return MIME_EXTENSIONS[mimeType] ?? 'bin';
}

export function buildPatientFileKey(patientId: number, mimeType: string): string {
  const ext = extensionForMime(mimeType);
  return `patients/${patientId}/${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
}

export async function putPatientFile(key: string, body: Buffer, contentType: string) {
  await getClient().send(
    new PutObjectCommand({
      Bucket: PATIENT_FILES_BUCKET,
      Key: key,
      Body: body,
      ContentType: contentType,
    }),
  );
}

export async function getPatientFileSignedUrl(key: string, expiresIn = 3600): Promise<string> {
  return getSignedUrl(
    getClient(),
    new GetObjectCommand({ Bucket: PATIENT_FILES_BUCKET, Key: key }),
    { expiresIn },
  );
}

export async function deletePatientFile(key: string) {
  await getClient().send(
    new DeleteObjectCommand({ Bucket: PATIENT_FILES_BUCKET, Key: key }),
  );
}
