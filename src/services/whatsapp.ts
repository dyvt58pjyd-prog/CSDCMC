import type { InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatToken } from '../utils/clinicLogic.ts';
import { generateInvoicePdf, generatePrescriptionPdf } from './pdfGenerator.ts';
import { decryptSecret } from './secretBox.ts';

export interface WhatsAppConfig {
  configured: boolean;
  autoSend: boolean;
  phoneNumberId: string;
  accessToken: string;
  apiVersion: string;
  countryCode: string;
  source: 'env' | 'settings' | 'none';
}

export interface WhatsAppDocSendResult {
  docType: 'bill' | 'rx';
  fileName: string;
  status: 'sent' | 'failed' | 'not_configured';
  phone: string;
  providerMessageId: string;
  errorMessage: string;
}

export function normalizeWhatsAppPhone(rawPhone: string, defaultCountryCode = '91'): string | null {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;
  const cc = (defaultCountryCode || '91').replace(/\D/g, '') || '91';
  if (digits.length === 10) {
    return `${cc}${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `${cc}${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function resolveWhatsAppConfig(settings: Record<string, string>): WhatsAppConfig {
  const envToken = process.env['WHATSAPP_ACCESS_TOKEN']?.trim() ?? '';
  const envPhoneId = process.env['WHATSAPP_PHONE_NUMBER_ID']?.trim() ?? '';
  const dbToken = decryptSecret(settings['whatsappAccessToken']?.trim() ?? '').trim();
  const dbPhoneId = settings['whatsappPhoneNumberId']?.trim() ?? '';

  const accessToken = envToken || dbToken;
  const phoneNumberId = envPhoneId || dbPhoneId;
  const apiVersion = (process.env['WHATSAPP_API_VERSION']?.trim() || 'v21.0').replace(/^\/+|\/+$/g, '');
  const countryCode =
    (process.env['WHATSAPP_COUNTRY_CODE']?.trim() || settings['whatsappCountryCode']?.trim() || '91').replace(
      /\D/g,
      '',
    ) || '91';

  const autoSendSetting = settings['whatsappAutoSend'];
  const autoSend =
    autoSendSetting !== undefined && autoSendSetting !== ''
      ? autoSendSetting === 'true'
      : process.env['WHATSAPP_AUTO_SEND'] !== 'false';

  const source: WhatsAppConfig['source'] =
    envToken && envPhoneId ? 'env' : dbToken && dbPhoneId ? 'settings' : 'none';

  return {
    configured: Boolean(accessToken && phoneNumberId),
    autoSend,
    phoneNumberId,
    accessToken,
    apiVersion,
    countryCode,
    source,
  };
}

async function uploadMediaToWhatsApp(
  config: WhatsAppConfig,
  pdfBuffer: Buffer,
  fileName: string,
): Promise<{ mediaId?: string; error?: string }> {
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/media`;
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  const blob = new Blob([new Uint8Array(pdfBuffer)], { type: 'application/pdf' });
  form.append('file', blob, fileName);

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
    },
    body: form,
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string };
  };
  if (!res.ok || !data.id) {
    return {
      error: data.error?.message || `WhatsApp media upload failed (HTTP ${res.status})`,
    };
  }
  return { mediaId: data.id };
}

async function sendDocumentMessage(
  config: WhatsAppConfig,
  to: string,
  mediaId: string,
  fileName: string,
  caption: string,
): Promise<{ messageId?: string; error?: string }> {
  const url = `https://graph.facebook.com/${config.apiVersion}/${config.phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'document',
      document: {
        id: mediaId,
        filename: fileName,
        caption,
      },
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = (await res.json().catch(() => ({}))) as {
    messages?: Array<{ id?: string }>;
    error?: { message?: string };
  };
  if (!res.ok || !data.messages?.[0]?.id) {
    return {
      error: data.error?.message || `WhatsApp message send failed (HTTP ${res.status})`,
    };
  }
  return { messageId: data.messages[0].id };
}

export async function sendBillAndPrescriptionOnWhatsApp(params: {
  invoice: InvoiceRecord;
  visit: VisitRecord;
  doctor?: StaffProfile;
  settings: Record<string, string>;
}): Promise<{
  configured: boolean;
  phone: string;
  results: WhatsAppDocSendResult[];
}> {
  const { invoice, visit, doctor, settings } = params;
  const config = resolveWhatsAppConfig(settings);
  const normalizedPhone = normalizeWhatsAppPhone(visit.patient.phone, config.countryCode);
  const tokenLabel = formatToken(visit.department, visit.tokenNumber);
  const safeInv = invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '-');
  const safeTok = tokenLabel.replace(/[^a-zA-Z0-9_-]/g, '-');

  const billFileName = `Bill-${safeInv}.pdf`;
  const rxFileName = `Prescription-${safeTok}-${visit.visitDate}.pdf`;

  if (!normalizedPhone) {
    const err = `Invalid patient mobile number: "${visit.patient.phone || ''}"`;
    return {
      configured: config.configured,
      phone: visit.patient.phone || '',
      results: [
        { docType: 'bill', fileName: billFileName, status: 'failed', phone: '', providerMessageId: '', errorMessage: err },
        { docType: 'rx', fileName: rxFileName, status: 'failed', phone: '', providerMessageId: '', errorMessage: err },
      ],
    };
  }

  if (!config.configured) {
    const err =
      'WhatsApp Business Cloud API credentials are not configured. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID (or configure them in Super Admin -> Settings).';
    return {
      configured: false,
      phone: normalizedPhone,
      results: [
        {
          docType: 'bill',
          fileName: billFileName,
          status: 'not_configured',
          phone: normalizedPhone,
          providerMessageId: '',
          errorMessage: err,
        },
        {
          docType: 'rx',
          fileName: rxFileName,
          status: 'not_configured',
          phone: normalizedPhone,
          providerMessageId: '',
          errorMessage: err,
        },
      ],
    };
  }

  const [billBuffer, rxBuffer] = await Promise.all([
    generateInvoicePdf(invoice, visit, doctor),
    generatePrescriptionPdf(visit, doctor),
  ]);

  const sendOne = async (
    docType: 'bill' | 'rx',
    buffer: Buffer,
    fileName: string,
    caption: string,
  ): Promise<WhatsAppDocSendResult> => {
    try {
      const uploaded = await uploadMediaToWhatsApp(config, buffer, fileName);
      if (!uploaded.mediaId) {
        return {
          docType,
          fileName,
          status: 'failed',
          phone: normalizedPhone,
          providerMessageId: '',
          errorMessage: uploaded.error || 'Media upload failed',
        };
      }
      const sent = await sendDocumentMessage(config, normalizedPhone, uploaded.mediaId, fileName, caption);
      if (!sent.messageId) {
        return {
          docType,
          fileName,
          status: 'failed',
          phone: normalizedPhone,
          providerMessageId: '',
          errorMessage: sent.error || 'Message send failed',
        };
      }
      return {
        docType,
        fileName,
        status: 'sent',
        phone: normalizedPhone,
        providerMessageId: sent.messageId,
        errorMessage: '',
      };
    } catch (error) {
      return {
        docType,
        fileName,
        status: 'failed',
        phone: normalizedPhone,
        providerMessageId: '',
        errorMessage: error instanceof Error ? error.message : 'Unexpected WhatsApp error',
      };
    }
  };

  const billCaption = `Fee Receipt #${invoice.invoiceNumber} - ${visit.patient.fullName} | Rs. ${invoice.paidAmount} paid (${invoice.paymentMode}). Chaudhari Skin & Dental Care Clinic, Khamgaon.`;
  const rxCaption = `Prescription (Token ${tokenLabel}, ${visit.visitDate}) - ${visit.patient.fullName}${doctor?.name ? ` | ${doctor.name}` : ''}. Get well soon! Chaudhari Skin & Dental Care Clinic, Khamgaon.`;

  // Send sequentially so Bill always arrives first, then Prescription.
  const billResult = await sendOne('bill', billBuffer, billFileName, billCaption);
  const rxResult = await sendOne('rx', rxBuffer, rxFileName, rxCaption);

  return {
    configured: true,
    phone: normalizedPhone,
    results: [billResult, rxResult],
  };
}
