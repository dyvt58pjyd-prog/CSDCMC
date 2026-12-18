import PDFDocument from 'pdfkit';
import type { InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatToken } from '../utils/clinicLogic.ts';

const CLINIC_NAME = 'Chaudhari Skin & Dental Care Multispeciality Clinic';
const CLINIC_SUBTITLE =
  'Khamgaon, Dist. Buldhana, Maharashtra  |  Skin & Cosmetology  |  Multispeciality Dental Care';

/**
 * Built-in PDFKit Helvetica fonts only support WinAnsi (Latin-1), so replace
 * unsupported symbols (like ₹) with ASCII-safe equivalents to avoid garbled glyphs.
 */
function safeText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/₹/g, 'Rs. ')
    .replace(/[·•]/g, ' | ')
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ')
    .trim();
}

function formatRs(amount: number): string {
  const rounded = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `Rs. ${rounded.toLocaleString('en-IN')}`;
}

function renderPdfToBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 42,
      info: {
        Creator: CLINIC_NAME,
        Author: CLINIC_NAME,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    build(doc);
    doc.end();
  });
}

function drawLetterhead(
  doc: PDFKit.PDFDocument,
  visit: VisitRecord,
  doctor: StaffProfile | undefined,
  badgeLabel: string,
): void {
  const pageWidth = doc.page.width;
  const left = doc.page.margins.left;
  const contentWidth = pageWidth - doc.page.margins.left - doc.page.margins.right;

  // Accent bar
  doc.rect(left, 34, contentWidth, 4).fill('#0f172a');

  const topY = 46;
  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor('#0f172a')
    .text(CLINIC_NAME, left, topY, { width: contentWidth * 0.65 });

  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#475569')
    .text(CLINIC_SUBTITLE, left, doc.y + 2, { width: contentWidth * 0.65 });

  const rightX = left + contentWidth * 0.66;
  const rightW = contentWidth * 0.34;
  doc
    .font('Helvetica-Bold')
    .fontSize(10)
    .fillColor('#0f172a')
    .text(safeText(doctor?.name ?? visit.doctorCode), rightX, topY, {
      width: rightW,
      align: 'right',
    });
  if (doctor?.credentials) {
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#475569')
      .text(safeText(doctor.credentials), rightX, doc.y + 1, {
        width: rightW,
        align: 'right',
      });
  }
  const sectionLabel = visit.department === 'skin' ? 'Skin Section' : 'Dental Section';
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#334155')
    .text(`${sectionLabel}  |  Token ${formatToken(visit.department, visit.tokenNumber)}`, rightX, doc.y + 2, {
      width: rightW,
      align: 'right',
    });

  const dividerY = Math.max(doc.y, 92) + 8;
  doc
    .moveTo(left, dividerY)
    .lineTo(left + contentWidth, dividerY)
    .lineWidth(1.2)
    .strokeColor('#0f172a')
    .stroke();

  // Document title badge
  doc
    .font('Helvetica-Bold')
    .fontSize(11)
    .fillColor('#0f172a')
    .text(badgeLabel, left, dividerY + 8, { width: contentWidth });

  // Patient metadata box
  const boxY = doc.y + 6;
  const boxHeight = 52;
  doc
    .roundedRect(left, boxY, contentWidth, boxHeight, 5)
    .fillAndStroke('#f8fafc', '#cbd5e1');

  const colW = contentWidth / 4;
  const locationText = [visit.patient.address, visit.patient.city].filter(Boolean).join(', ');
  const cells: Array<{ label: string; value: string }> = [
    { label: 'Patient Name', value: safeText(visit.patient.fullName) },
    {
      label: 'UHID / Age / Gender',
      value: safeText(`${visit.patient.uhid} | ${visit.patient.age}y / ${visit.patient.gender}`),
    },
    { label: 'Mobile', value: safeText(visit.patient.phone) },
    {
      label: 'Date / City',
      value: safeText(locationText ? `${visit.visitDate} | ${locationText}` : visit.visitDate),
    },
  ];

  cells.forEach((cell, i) => {
    const cx = left + i * colW + 8;
    doc
      .font('Helvetica')
      .fontSize(7)
      .fillColor('#64748b')
      .text(cell.label, cx, boxY + 9, { width: colW - 14, lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor('#0f172a')
      .text(cell.value, cx, boxY + 21, { width: colW - 14 });
  });

  doc.y = boxY + boxHeight + 14;
}

function drawFooter(doc: PDFKit.PDFDocument, doctor: StaffProfile | undefined): void {
  const left = doc.page.margins.left;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const footerY = doc.page.height - doc.page.margins.bottom - 42;

  doc
    .moveTo(left, footerY)
    .lineTo(left + contentWidth, footerY)
    .lineWidth(0.75)
    .strokeColor('#cbd5e1')
    .stroke();

  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#64748b')
    .text('Get well soon  |  Chaudhari Skin & Dental Care, Khamgaon', left, footerY + 10, {
      width: contentWidth * 0.65,
    });
  doc
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor('#0f172a')
    .text(safeText(doctor?.name ?? ''), left + contentWidth * 0.65, footerY + 8, {
      width: contentWidth * 0.35,
      align: 'right',
    });
  doc
    .font('Helvetica')
    .fontSize(7.5)
    .fillColor('#64748b')
    .text('Authorized Signatory', left + contentWidth * 0.65, footerY + 20, {
      width: contentWidth * 0.35,
      align: 'right',
    });
}

function ensureSpace(doc: PDFKit.PDFDocument, neededHeight: number): void {
  const maxY = doc.page.height - doc.page.margins.bottom - 60;
  if (doc.y + neededHeight > maxY) {
    doc.addPage();
    doc.y = doc.page.margins.top;
  }
}

export async function generatePrescriptionPdf(
  visit: VisitRecord,
  doctor?: StaffProfile,
): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawLetterhead(doc, visit, doctor, 'CLINICAL PRESCRIPTION (Rx)');

    // Allergies highlight if present
    if (visit.patient.allergies?.trim()) {
      ensureSpace(doc, 26);
      const ay = doc.y;
      doc
        .roundedRect(left, ay, contentWidth, 22, 4)
        .fillAndStroke('#fef2f2', '#fecaca');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#991b1b')
        .text(`Allergies: ${safeText(visit.patient.allergies)}`, left + 10, ay + 6, {
          width: contentWidth - 20,
        });
      doc.y = ay + 30;
    }

    // Complaints & Diagnosis
    if (visit.chiefComplaints.length > 0 || visit.diagnosis.length > 0) {
      ensureSpace(doc, 42);
      const startY = doc.y;
      const halfW = (contentWidth - 16) / 2;

      if (visit.chiefComplaints.length > 0) {
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Chief Complaints', left, startY);
        doc
          .font('Helvetica')
          .fontSize(9)
          .fillColor('#0f172a')
          .text(safeText(visit.chiefComplaints.join(', ')), left, startY + 12, { width: halfW });
      }
      const leftEnd = doc.y;

      if (visit.diagnosis.length > 0) {
        const dxX = left + halfW + 16;
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155').text('Clinical Diagnosis', dxX, startY);
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('#0f172a')
          .text(safeText(visit.diagnosis.join(', ')), dxX, startY + 12, { width: halfW });
      }
      doc.y = Math.max(leftEnd, doc.y) + 12;
    }

    // Skin findings
    const skinParts = [
      ...(visit.clinicalFindings?.bodyRegions ?? []),
      ...(visit.clinicalFindings?.morphologies ?? []),
    ];
    if (visit.department === 'skin' && skinParts.length > 0) {
      ensureSpace(doc, 26);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text('Dermatological Examination: ', left, doc.y, { continued: true })
        .font('Helvetica')
        .fillColor('#0f172a')
        .text(safeText(skinParts.join(', ')), { width: contentWidth });
      doc.y += 8;
    }

    // Dental findings
    const toothEntries = Object.entries(visit.clinicalFindings?.toothChart ?? {}).filter(
      ([, cond]) => cond && cond !== 'Healthy',
    );
    const odontogramSummary = visit.clinicalFindings?.odontogramSummary ?? [];
    const xrayNote = visit.clinicalFindings?.xrayReferenceNote ?? '';
    if (
      visit.department === 'dental' &&
      (odontogramSummary.length > 0 || toothEntries.length > 0 || xrayNote)
    ) {
      ensureSpace(doc, 38);
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text('Dental Odontogram Findings', left, doc.y);
      doc.y += 2;
      for (const line of odontogramSummary) {
        doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a').text(`- ${safeText(line)}`, left, doc.y, { width: contentWidth });
      }
      if (toothEntries.length > 0) {
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#334155')
          .text(safeText(toothEntries.map(([t, c]) => `#${t} (${c})`).join(', ')), left, doc.y, {
            width: contentWidth,
          });
      }
      if (xrayNote) {
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor('#334155')
          .text('X-Ray / RVG Reference: ', left, doc.y + 2, { continued: true })
          .font('Helvetica')
          .fillColor('#0f172a')
          .text(safeText(xrayNote));
      }
      doc.y += 10;
    }

    // Procedures
    if (visit.procedures.length > 0) {
      ensureSpace(doc, 28);
      const procText = visit.procedures
        .map((p) => (p.tooth ? `${p.name} (#${p.tooth})` : p.name))
        .join(', ');
      doc
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .fillColor('#334155')
        .text('Procedures Performed / Advised', left, doc.y);
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#0f172a')
        .text(safeText(procText), left, doc.y + 2, { width: contentWidth });
      doc.y += 12;
    }

    // Rx Table
    ensureSpace(doc, 54);
    doc
      .moveTo(left, doc.y)
      .lineTo(left + contentWidth, doc.y)
      .lineWidth(0.75)
      .strokeColor('#cbd5e1')
      .stroke();
    doc.y += 10;

    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor('#0f172a')
      .text('Rx  |  Prescribed Medicines', left, doc.y);
    doc.y += 8;

    if (visit.prescriptions.length === 0) {
      doc.font('Helvetica').fontSize(9).fillColor('#64748b').text('No medicines prescribed.', left, doc.y);
      doc.y += 14;
    } else {
      const colIdx = 26;
      const colMed = contentWidth * 0.34;
      const colDose = contentWidth * 0.22;
      const colDur = contentWidth * 0.14;
      const colInst = contentWidth - colIdx - colMed - colDose - colDur;

      const drawHeader = () => {
        const hy = doc.y;
        doc.rect(left, hy, contentWidth, 20).fill('#f1f5f9');
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155');
        doc.text('#', left + 6, hy + 6, { width: colIdx - 8 });
        doc.text('Medicine', left + colIdx, hy + 6, { width: colMed - 6 });
        doc.text('Dosage / Frequency', left + colIdx + colMed, hy + 6, { width: colDose - 6 });
        doc.text('Duration', left + colIdx + colMed + colDose, hy + 6, { width: colDur - 6 });
        doc.text('Instructions', left + colIdx + colMed + colDose + colDur, hy + 6, { width: colInst - 6 });
        doc.y = hy + 24;
      };

      drawHeader();

      visit.prescriptions.forEach((rx, idx) => {
        const med = safeText(rx.medicine);
        const dose = safeText([rx.dosage, rx.frequency].filter(Boolean).join(' | '));
        const dur = safeText(rx.duration);
        const inst = safeText(rx.instructions);

        const rowH = Math.max(
          20,
          doc.heightOfString(med, { width: colMed - 8 }) + 8,
          doc.heightOfString(dose, { width: colDose - 8 }) + 8,
          doc.heightOfString(inst, { width: colInst - 8 }) + 8,
        );

        const maxY = doc.page.height - doc.page.margins.bottom - 65;
        if (doc.y + rowH > maxY) {
          drawFooter(doc, doctor);
          doc.addPage();
          doc.y = doc.page.margins.top;
          drawHeader();
        }

        const ry = doc.y;
        doc.font('Helvetica').fontSize(8.5).fillColor('#64748b');
        doc.text(String(idx + 1), left + 6, ry + 3, { width: colIdx - 8 });

        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a');
        doc.text(med, left + colIdx, ry + 3, { width: colMed - 8 });

        doc.font('Helvetica').fontSize(8.5).fillColor('#0f172a');
        doc.text(dose, left + colIdx + colMed, ry + 3, { width: colDose - 8 });
        doc.text(dur, left + colIdx + colMed + colDose, ry + 3, { width: colDur - 8 });

        doc.fillColor('#475569');
        doc.text(inst, left + colIdx + colMed + colDose + colDur, ry + 3, { width: colInst - 8 });

        doc.y = ry + rowH;
        doc
          .moveTo(left, doc.y)
          .lineTo(left + contentWidth, doc.y)
          .lineWidth(0.5)
          .strokeColor('#e2e8f0')
          .stroke();
      });
      doc.y += 12;
    }

    // Advice & Follow-up
    if (visit.advice || visit.followUpDate) {
      ensureSpace(doc, 40);
      if (visit.advice) {
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor('#334155')
          .text('Advice: ', left, doc.y, { continued: true })
          .font('Helvetica')
          .fillColor('#0f172a')
          .text(safeText(visit.advice), { width: contentWidth });
        doc.y += 6;
      }
      if (visit.followUpDate) {
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#0f172a')
          .text(`Next Follow-Up Date: ${safeText(visit.followUpDate)}`, left, doc.y);
      }
    }

    drawFooter(doc, doctor);
  });
}

export async function generateInvoicePdf(
  invoice: InvoiceRecord,
  visit: VisitRecord,
  doctor?: StaffProfile,
): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawLetterhead(doc, visit, doctor, 'FEE RECEIPT / INVOICE');

    // Invoice meta row
    const metaY = doc.y;
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor('#0f172a')
      .text(`Invoice #: ${safeText(invoice.invoiceNumber)}`, left, metaY, {
        width: contentWidth * 0.5,
      });

    const statusText = `Status: ${invoice.status.toUpperCase()} (${safeText(invoice.paymentMode)})`;
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .fillColor(invoice.status === 'paid' ? '#047857' : '#b45309')
      .text(statusText, left + contentWidth * 0.5, metaY, {
        width: contentWidth * 0.5,
        align: 'right',
      });
    doc.y = metaY + 20;

    // Items table header
    const colLabel = contentWidth * 0.68;
    const colCat = contentWidth * 0.14;
    const colAmt = contentWidth - colLabel - colCat;

    const hy = doc.y;
    doc.rect(left, hy, contentWidth, 22).fill('#f1f5f9');
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text('Service / Procedure', left + 8, hy + 7, { width: colLabel - 10 });
    doc.text('Type', left + colLabel, hy + 7, { width: colCat - 6 });
    doc.text('Amount', left + colLabel + colCat, hy + 7, { width: colAmt - 8, align: 'right' });
    doc.y = hy + 26;

    invoice.items.forEach((item) => {
      ensureSpace(doc, 26);
      const ry = doc.y;
      const label = safeText(item.label);
      const rowH = Math.max(20, doc.heightOfString(label, { width: colLabel - 12 }) + 8);
      doc.font('Helvetica').fontSize(9).fillColor('#0f172a');
      doc.text(label, left + 8, ry + 3, { width: colLabel - 12 });
      doc.fontSize(8).fillColor('#64748b');
      doc.text(safeText(item.category), left + colLabel, ry + 4, { width: colCat - 6 });
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a');
      doc.text(formatRs(item.amount), left + colLabel + colCat, ry + 3, {
        width: colAmt - 8,
        align: 'right',
      });
      doc.y = ry + rowH;
      doc
        .moveTo(left, doc.y)
        .lineTo(left + contentWidth, doc.y)
        .lineWidth(0.5)
        .strokeColor('#e2e8f0')
        .stroke();
    });

    doc.y += 12;

    // Totals box aligned right
    ensureSpace(doc, 90);
    const boxW = 230;
    const boxX = left + contentWidth - boxW;
    const drawTotalRow = (label: string, value: string, bold = false, color = '#0f172a') => {
      const y = doc.y;
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 10 : 9)
        .fillColor(bold ? color : '#475569')
        .text(label, boxX, y, { width: boxW * 0.56 });
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 10 : 9)
        .fillColor(color)
        .text(value, boxX + boxW * 0.56, y, { width: boxW * 0.44, align: 'right' });
      doc.y = y + (bold ? 18 : 15);
    };

    drawTotalRow('Subtotal', formatRs(invoice.subtotal));
    if (invoice.discount > 0) {
      drawTotalRow('Discount', `- ${formatRs(invoice.discount)}`, false, '#b45309');
    }
    doc
      .moveTo(boxX, doc.y)
      .lineTo(boxX + boxW, doc.y)
      .lineWidth(0.8)
      .strokeColor('#cbd5e1')
      .stroke();
    doc.y += 6;
    drawTotalRow('Net Total', formatRs(invoice.total), true, '#0f172a');
    drawTotalRow(`Paid (${safeText(invoice.paymentMode)})`, formatRs(invoice.paidAmount), true, '#047857');

    const balance = Math.max(0, invoice.total - invoice.paidAmount);
    if (balance > 0) {
      drawTotalRow('Balance Due', formatRs(balance), true, '#b91c1c');
    }

    drawFooter(doc, doctor);
  });
}
