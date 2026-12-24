import PDFDocument from 'pdfkit';
import type { InvoiceRecord, StaffProfile, VisitRecord } from '../types/clinic.ts';
import { formatToken } from '../utils/clinicLogic.ts';

const CLINIC_NAME = 'Chaudhari Skin & Dental Care Multispeciality Clinic';
const CLINIC_ADDRESS =
  'Shriram Chowk, Farshi Road, near Dr. Chande Clinic, Shivalay Vihar, Khamgaon, Maharashtra 444303';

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

function amountInWordsInr(amount: number): string {
  const num = Math.max(0, Math.round(amount));
  if (num === 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const below1000 = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    if (n < 100) return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
    return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below1000(n % 100)}` : ''}`;
  };
  let n = num;
  const parts: string[] = [];
  if (n >= 10_000_000) {
    parts.push(`${below1000(Math.floor(n / 10_000_000))} Crore`);
    n %= 10_000_000;
  }
  if (n >= 100_000) {
    parts.push(`${below1000(Math.floor(n / 100_000))} Lakh`);
    n %= 100_000;
  }
  if (n >= 1000) {
    parts.push(`${below1000(Math.floor(n / 1000))} Thousand`);
    n %= 1000;
  }
  if (n > 0) parts.push(below1000(n));
  return `Rupees ${parts.join(' ')} Only`;
}

function getScheduleReadable(frequency: string): string {
  const clean = frequency.trim().toUpperCase();
  if (clean === 'SOS' || clean.includes('SOS')) return 'SOS (As needed)';
  const match = frequency.trim().match(/^([0-9/.]+)-([0-9/.]+)-([0-9/.]+)$/);
  if (!match) return safeText(frequency);
  const parts: string[] = [];
  if (match[1] !== '0' && match[1] !== '0.0') parts.push('Morning');
  if (match[2] !== '0' && match[2] !== '0.0') parts.push('Afternoon');
  if (match[3] !== '0' && match[3] !== '0.0') parts.push('Night');
  return parts.length > 0 ? `${frequency.trim()} (${parts.join(' + ')})` : frequency.trim();
}

function getDeptTheme(department: 'skin' | 'dental') {
  if (department === 'dental') {
    return {
      primary: '#28328c',
      accent: '#199fd9',
      softBg: '#e8f6fd',
      softBorder: '#bae6fd',
      label: 'DENTAL CARE & IMPLANTOLOGY',
    };
  }
  return {
    primary: '#0f766e',
    accent: '#14b8a6',
    softBg: '#f0fdfa',
    softBorder: '#99f6e4',
    label: 'DERMATOLOGY, SKIN & COSMETOLOGY',
  };
}

function drawDepartmentEmblem(
  doc: PDFKit.PDFDocument,
  department: 'skin' | 'dental',
  x: number,
  y: number,
  size: number,
  watermark = false,
): void {
  const theme = getDeptTheme(department);
  doc.save();
  if (watermark) {
    doc.opacity(0.05);
  }
  const s = size / 40;
  doc.translate(x, y).scale(s);

  if (!watermark) {
    doc.roundedRect(0, 0, 40, 40, 10).fill(theme.primary);
  }

  if (department === 'dental') {
    doc
      .path(
        'M12.5 11.5C16.5 9.5 23.5 9.5 27.5 11.5C29.8 12.6 30.5 15.6 29.6 18.7C28.8 21.4 27.2 24.4 26.2 27.8C25.7 29.4 24.3 30.2 23.2 29.6C22 29 21.6 26.8 20 26.8C18.4 26.8 18 29 16.8 29.6C15.7 30.2 14.3 29.4 13.8 27.8C12.8 24.4 11.2 21.4 10.4 18.7C9.5 15.6 10.2 12.6 12.5 11.5Z',
      )
      .lineWidth(2.2)
      .strokeColor(watermark ? theme.primary : '#7dd3fc')
      .stroke();
    doc
      .moveTo(20, 14.5)
      .lineTo(20, 21.5)
      .moveTo(16.5, 18)
      .lineTo(23.5, 18)
      .lineWidth(2.2)
      .strokeColor(watermark ? theme.primary : '#ffffff')
      .stroke();
  } else {
    doc
      .path('M20 7.5C14.5 13 11 17.8 11 22.8C11 27.8 15 31.8 20 31.8C25 31.8 29 27.8 29 22.8C29 17.8 25.5 13 20 7.5Z')
      .lineWidth(2.2)
      .strokeColor(watermark ? theme.primary : '#ccfbf1')
      .stroke();
    doc
      .moveTo(20, 14.5)
      .lineTo(20, 26.5)
      .moveTo(16.2, 20.5)
      .lineTo(20, 17.5)
      .moveTo(23.8, 22.5)
      .lineTo(20, 25.5)
      .lineWidth(2)
      .strokeColor(watermark ? theme.primary : '#5eead4')
      .stroke();
  }

  doc.restore();
}

function renderPdfToBuffer(build: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 34,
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
  const theme = getDeptTheme(visit.department);
  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const left = doc.page.margins.left;
  const contentWidth = pageWidth - doc.page.margins.left - doc.page.margins.right;

  // Faint centered background watermark emblem
  drawDepartmentEmblem(
    doc,
    visit.department,
    pageWidth / 2 - 120,
    pageHeight / 2 - 120,
    240,
    true,
  );

  // Subtle outer page border for a clean letterhead frame
  doc
    .roundedRect(22, 22, pageWidth - 44, pageHeight - 44, 6)
    .lineWidth(0.75)
    .strokeColor('#e2e8f0')
    .stroke();

  // Top dual-tone gradient bar
  doc.rect(left, 34, contentWidth * 0.65, 5).fill(theme.primary);
  doc.rect(left + contentWidth * 0.65, 34, contentWidth * 0.35, 5).fill(theme.accent);

  const topY = 48;
  // Department Emblem on the left
  drawDepartmentEmblem(doc, visit.department, left, topY, 38, false);

  const textX = left + 48;
  const leftW = contentWidth * 0.56 - 48;

  doc
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor(theme.accent)
    .text(`${theme.label}  |  ${badgeLabel}`, textX, topY, { width: leftW });

  const nameY = doc.y + 1;
  doc
    .font('Helvetica-Bold')
    .fontSize(13)
    .fillColor(theme.primary)
    .text(CLINIC_NAME, textX, nameY, { width: leftW, lineGap: 1 });

  doc
    .font('Helvetica')
    .fontSize(7.3)
    .fillColor('#64748b')
    .text(CLINIC_ADDRESS, textX, doc.y + 2, { width: leftW, lineGap: 1 });

  const leftBottomY = doc.y;

  // Right column: Doctor info + token pill
  const rightX = left + contentWidth * 0.58;
  const rightW = contentWidth * 0.42;

  doc
    .font('Helvetica-Bold')
    .fontSize(10.5)
    .fillColor('#0f172a')
    .text(safeText(doctor?.name ?? visit.doctorCode), rightX, topY, {
      width: rightW,
      align: 'right',
    });

  if (doctor?.credentials) {
    doc
      .font('Helvetica-Bold')
      .fontSize(7.8)
      .fillColor(theme.primary)
      .text(safeText(doctor.credentials), rightX, doc.y + 1, {
        width: rightW,
        align: 'right',
      });
  }

  const sectionLabel = visit.department === 'skin' ? 'Skin OPD' : 'Dental OPD';
  const tokenText =
    visit.tokenNumber > 0
      ? `${sectionLabel}  |  Token ${formatToken(visit.department, visit.tokenNumber)}`
      : `${sectionLabel}  |  Direct Walk-in`;
  const pillW = Math.min(rightW, 138);
  const pillX = rightX + rightW - pillW;
  const pillY = doc.y + 4;
  doc
    .roundedRect(pillX, pillY, pillW, 16, 8)
    .fillAndStroke(theme.softBg, theme.softBorder);
  doc
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor(theme.primary)
    .text(tokenText, pillX, pillY + 4.5, { width: pillW, align: 'center' });

  const rightBottomY = pillY + 16;

  // Divider placed safely below BOTH columns (fixes the overlapping text bug!)
  const dividerY = Math.max(leftBottomY, rightBottomY, topY + 44) + 10;
  doc
    .moveTo(left, dividerY)
    .lineTo(left + contentWidth, dividerY)
    .lineWidth(1.5)
    .strokeColor(theme.primary)
    .stroke();

  // Patient metadata card
  const boxY = dividerY + 10;
  const boxHeight = 46;
  doc
    .roundedRect(left, boxY, contentWidth, boxHeight, 5)
    .fillAndStroke('#f8fafc', '#cbd5e1');

  const colW = contentWidth / 4;
  const locationText = [visit.patient.address, visit.patient.city].filter(Boolean).join(', ');
  const cells: Array<{ label: string; value: string }> = [
    { label: 'PATIENT NAME', value: safeText(visit.patient.fullName) || '-' },
    {
      label: 'UHID / AGE / SEX',
      value: safeText(`${visit.patient.uhid} | ${visit.patient.age}y / ${visit.patient.gender}`),
    },
    { label: 'MOBILE', value: safeText(visit.patient.phone) || '-' },
    {
      label: 'DATE / CITY',
      value: safeText(locationText ? `${visit.visitDate} | ${locationText}` : visit.visitDate),
    },
  ];

  cells.forEach((cell, i) => {
    const cx = left + i * colW + 9;
    if (i > 0) {
      doc
        .moveTo(left + i * colW, boxY + 8)
        .lineTo(left + i * colW, boxY + boxHeight - 8)
        .lineWidth(0.5)
        .strokeColor('#e2e8f0')
        .stroke();
    }
    doc
      .font('Helvetica-Bold')
      .fontSize(6.5)
      .fillColor('#94a3b8')
      .text(cell.label, cx, boxY + 9, { width: colW - 14, lineBreak: false });
    doc
      .font('Helvetica-Bold')
      .fontSize(8.3)
      .fillColor('#0f172a')
      .text(cell.value, cx, boxY + 20, { width: colW - 14 });
  });

  doc.y = boxY + boxHeight + 12;
}

function drawFooter(
  doc: PDFKit.PDFDocument,
  visit: VisitRecord,
  doctor: StaffProfile | undefined,
  docType: 'Prescription' | 'Receipt',
): void {
  const theme = getDeptTheme(visit.department);
  const left = doc.page.margins.left;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const footerY = doc.page.height - 92;

  doc
    .moveTo(left, footerY)
    .lineTo(left + contentWidth, footerY)
    .lineWidth(1)
    .strokeColor('#cbd5e1')
    .stroke();

  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor('#334155')
    .text('Thank you for visiting! Get well soon  |  Chaudhari Skin & Dental Care, Khamgaon', left, footerY + 10, {
      width: contentWidth * 0.62,
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor('#94a3b8')
    .text(
      `Computer-generated ${docType.toLowerCase()} | Valid without physical stamp`,
      left,
      footerY + 22,
      { width: contentWidth * 0.62, lineBreak: false },
    );

  // Signature block
  const sigW = 180;
  const sigX = left + contentWidth - sigW;
  doc
    .moveTo(sigX, footerY + 20)
    .lineTo(sigX + sigW, footerY + 20)
    .lineWidth(1.2)
    .strokeColor(theme.primary)
    .stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(8.5)
    .fillColor(theme.primary)
    .text(safeText(doctor?.name ?? visit.doctorCode), sigX, footerY + 24, {
      width: sigW,
      align: 'right',
      lineBreak: false,
    });
  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor('#64748b')
    .text(safeText(doctor?.credentials || 'Authorized Signatory'), sigX, footerY + 35, {
      width: sigW,
      align: 'right',
      lineBreak: false,
    });
}

export async function generatePrescriptionPdf(
  visit: VisitRecord,
  doctor?: StaffProfile,
): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    const theme = getDeptTheme(visit.department);
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawLetterhead(doc, visit, doctor, 'CLINICAL PRESCRIPTION (Rx)');

    // Allergies highlight if present
    if (visit.patient.allergies?.trim()) {
      const ay = doc.y;
      doc
        .roundedRect(left, ay, contentWidth, 20, 4)
        .fillAndStroke('#fef2f2', '#fca5a5');
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#991b1b')
        .text(`ALLERGIES: ${safeText(visit.patient.allergies)}`, left + 10, ay + 6, {
          width: contentWidth - 20,
        });
      doc.y = ay + 28;
    }

    // Complaints & Diagnosis side by side
    if (visit.chiefComplaints.length > 0 || visit.diagnosis.length > 0) {
      const startY = doc.y;
      const halfW = (contentWidth - 14) / 2;
      let leftEnd = startY;
      let rightEnd = startY;

      if (visit.chiefComplaints.length > 0) {
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('CHIEF COMPLAINTS', left, startY);
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#0f172a')
          .text(safeText(visit.chiefComplaints.join('  |  ')), left, startY + 11, { width: halfW });
        leftEnd = doc.y;
      }

      if (visit.diagnosis.length > 0) {
        const dxX = left + halfW + 14;
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748b').text('CLINICAL DIAGNOSIS', dxX, startY);
        doc
          .font('Helvetica-Bold')
          .fontSize(8.5)
          .fillColor(theme.primary)
          .text(safeText(visit.diagnosis.join('  |  ')), dxX, startY + 11, { width: halfW });
        rightEnd = doc.y;
      }
      doc.y = Math.max(leftEnd, rightEnd) + 10;
    }

    // Skin findings
    const skinParts = [
      ...(visit.clinicalFindings?.bodyRegions ?? []),
      ...(visit.clinicalFindings?.morphologies ?? []),
    ];
    if (visit.department === 'skin' && skinParts.length > 0) {
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#334155')
        .text('Dermatological Examination: ', left, doc.y, { continued: true })
        .font('Helvetica')
        .fillColor('#0f172a')
        .text(safeText(skinParts.join(', ')), { width: contentWidth });
      doc.y += 6;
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
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155').text('Dental Findings:', left, doc.y);
      doc.y += 2;
      for (const line of odontogramSummary) {
        doc.font('Helvetica').fontSize(8).fillColor('#0f172a').text(`- ${safeText(line)}`, left, doc.y, { width: contentWidth });
      }
      if (toothEntries.length > 0) {
        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#334155')
          .text(safeText(toothEntries.map(([t, c]) => `#${t} (${c})`).join(', ')), left, doc.y, { width: contentWidth });
      }
      if (xrayNote) {
        doc
          .font('Helvetica-Bold')
          .fontSize(8)
          .fillColor('#334155')
          .text('X-Ray / RVG: ', left, doc.y + 1, { continued: true })
          .font('Helvetica')
          .fillColor('#0f172a')
          .text(safeText(xrayNote));
      }
      doc.y += 8;
    }

    // Procedures
    if (visit.procedures.length > 0) {
      const procText = visit.procedures
        .map((p) => (p.tooth ? `${p.name} (#${p.tooth})` : p.name))
        .join('  |  ');
      doc
        .font('Helvetica-Bold')
        .fontSize(8)
        .fillColor('#334155')
        .text('Procedures: ', left, doc.y, { continued: true })
        .font('Helvetica')
        .fillColor('#0f172a')
        .text(safeText(procText), { width: contentWidth });
      doc.y += 8;
    }

    // Rx Heading Bar
    doc.y += 2;
    const rxBadgeY = doc.y;
    doc.roundedRect(left, rxBadgeY, 22, 18, 4).fill(theme.primary);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#ffffff')
      .text('Rx', left, rxBadgeY + 4, { width: 22, align: 'center' });
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(theme.primary)
      .text('Prescribed Medicines', left + 28, rxBadgeY + 3.5);
    doc.y = rxBadgeY + 25;

    if (visit.prescriptions.length === 0) {
      doc
        .font('Helvetica')
        .fontSize(8.5)
        .fillColor('#64748b')
        .text('No medicines prescribed.', left, doc.y);
      doc.y += 14;
    } else {
      const colIdx = 24;
      const colMed = contentWidth * 0.34;
      const colDose = contentWidth * 0.28;
      const colDur = contentWidth * 0.13;
      const colInst = contentWidth - colIdx - colMed - colDose - colDur;

      const hy = doc.y;
      doc.rect(left, hy, contentWidth, 20).fill(theme.primary);
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
      doc.text('#', left + 6, hy + 6.5, { width: colIdx - 6 });
      doc.text('MEDICINE', left + colIdx, hy + 6.5, { width: colMed - 6 });
      doc.text('SCHEDULE (M-A-N)', left + colIdx + colMed, hy + 6.5, { width: colDose - 6 });
      doc.text('DAYS', left + colIdx + colMed + colDose, hy + 6.5, { width: colDur - 6 });
      doc.text('INSTRUCTIONS', left + colIdx + colMed + colDose + colDur, hy + 6.5, { width: colInst - 6 });
      doc.y = hy + 20;

      visit.prescriptions.forEach((rx, idx) => {
        const med = safeText(rx.medicine);
        const dose = getScheduleReadable(rx.frequency || rx.dosage || '');
        const dur = safeText(rx.duration);
        const inst = safeText(rx.instructions || '-');

        const rowH = Math.max(
          20,
          doc.heightOfString(med, { width: colMed - 8 }) + 8,
          doc.heightOfString(dose, { width: colDose - 8 }) + 8,
          doc.heightOfString(inst, { width: colInst - 8 }) + 8,
        );

        const ry = doc.y;
        if (idx % 2 === 1) {
          doc.rect(left, ry, contentWidth, rowH).fill('#f8fafc');
        }

        doc.font('Helvetica-Bold').fontSize(8).fillColor('#94a3b8');
        doc.text(String(idx + 1), left + 6, ry + 5, { width: colIdx - 6 });
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#0f172a');
        doc.text(med, left + colIdx, ry + 5, { width: colMed - 8 });
        doc.font('Helvetica-Bold').fontSize(8).fillColor(theme.primary);
        doc.text(dose, left + colIdx + colMed, ry + 5, { width: colDose - 8 });
        doc.font('Helvetica-Bold').fontSize(8).fillColor('#0f172a');
        doc.text(dur, left + colIdx + colMed + colDose, ry + 5, { width: colDur - 8 });
        doc.font('Helvetica').fontSize(8).fillColor('#475569');
        doc.text(inst, left + colIdx + colMed + colDose + colDur, ry + 5, { width: colInst - 8 });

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

    // Advice & Next Follow-Up Card
    if (visit.advice || visit.followUpDate) {
      const cardY = doc.y;
      const adviceW = visit.followUpDate ? contentWidth * 0.66 : contentWidth;
      doc.roundedRect(left, cardY, adviceW, 44, 5).fillAndStroke('#f8fafc', '#cbd5e1');
      doc.font('Helvetica-Bold').fontSize(7).fillColor('#64748b').text('ADVICE & CARE INSTRUCTIONS', left + 10, cardY + 8);
      doc
        .font('Helvetica')
        .fontSize(8.3)
        .fillColor('#0f172a')
        .text(safeText(visit.advice || 'Follow prescribed medicines on time.'), left + 10, cardY + 19, {
          width: adviceW - 20,
          height: 20,
        });

      if (visit.followUpDate) {
        const fuX = left + adviceW + 10;
        const fuW = contentWidth - adviceW - 10;
        doc.roundedRect(fuX, cardY, fuW, 44, 5).fillAndStroke(theme.softBg, theme.softBorder);
        doc.font('Helvetica-Bold').fontSize(7).fillColor(theme.primary).text('NEXT FOLLOW-UP', fuX + 10, cardY + 8);
        doc.font('Helvetica-Bold').fontSize(10.5).fillColor(theme.primary).text(safeText(visit.followUpDate), fuX + 10, cardY + 19);
        doc.font('Helvetica').fontSize(6.5).fillColor('#475569').text('On-time visit gets follow-up fee', fuX + 10, cardY + 32);
      }
      doc.y = cardY + 54;
    }

    drawFooter(doc, visit, doctor, 'Prescription');
  });
}

export async function generateInvoicePdf(
  invoice: InvoiceRecord,
  visit: VisitRecord,
  doctor?: StaffProfile,
): Promise<Buffer> {
  return renderPdfToBuffer((doc) => {
    const theme = getDeptTheme(visit.department);
    const left = doc.page.margins.left;
    const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawLetterhead(doc, visit, doctor, 'OFFICIAL FEE RECEIPT');

    // Receipt meta bar with status stamp box
    const metaY = doc.y;
    const metaH = 40;
    doc.roundedRect(left, metaY, contentWidth, metaH, 5).fillAndStroke('#f8fafc', '#cbd5e1');

    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .fillColor(theme.primary)
      .text(`Receipt #: ${safeText(invoice.invoiceNumber)}`, left + 12, metaY + 8, {
        width: contentWidth * 0.6,
      });

    const dateTimeStr = invoice.paidAt || invoice.createdAt || visit.visitDate;
    const parsed = new Date(dateTimeStr);
    const readableTime = Number.isNaN(parsed.getTime())
      ? visit.visitDate
      : parsed.toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
    doc
      .font('Helvetica')
      .fontSize(7.5)
      .fillColor('#64748b')
      .text(
        `Date & Time: ${safeText(readableTime)}  |  Visit Type: ${safeText(visit.visitType || 'Consultation')}`,
        left + 12,
        metaY + 23,
        { width: contentWidth * 0.62 },
      );

    // Stamp badge on the right
    const stampW = 136;
    const stampX = left + contentWidth - stampW - 10;
    const stampY = metaY + 9;
    const isPaid = invoice.status === 'paid';
    const stampColor = isPaid ? '#047857' : '#b45309';
    const stampBg = isPaid ? '#ecfdf5' : '#fffbeb';
    doc
      .roundedRect(stampX, stampY, stampW, 22, 4)
      .lineWidth(1.5)
      .fillAndStroke(stampBg, stampColor);
    doc
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .fillColor(stampColor)
      .text(`${invoice.status.toUpperCase()}  |  ${safeText(invoice.paymentMode).toUpperCase()}`, stampX, stampY + 6.5, {
        width: stampW,
        align: 'center',
      });

    doc.y = metaY + metaH + 14;

    // Detailed Itemized Table
    const colIdx = 28;
    const colLabel = contentWidth * 0.62;
    const colQty = 40;
    const colAmt = contentWidth - colIdx - colLabel - colQty;

    const hy = doc.y;
    doc.rect(left, hy, contentWidth, 24).fill(theme.primary);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#ffffff');
    doc.text('#', left + 8, hy + 8, { width: colIdx - 8 });
    doc.text('SERVICE / PROCEDURE DESCRIPTION', left + colIdx, hy + 8, { width: colLabel - 10 });
    doc.text('QTY', left + colIdx + colLabel, hy + 8, { width: colQty - 6, align: 'center' });
    doc.text('AMOUNT (INR)', left + colIdx + colLabel + colQty, hy + 8, { width: colAmt - 10, align: 'right' });
    doc.y = hy + 24;

    invoice.items.forEach((item, idx) => {
      const ry = doc.y;
      const label = safeText(item.label);
      const rowH = Math.max(24, doc.heightOfString(label, { width: colLabel - 12 }) + 10);
      if (idx % 2 === 1) {
        doc.rect(left, ry, contentWidth, rowH).fill('#f8fafc');
      }

      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#94a3b8');
      doc.text(String(idx + 1), left + 8, ry + 7, { width: colIdx - 8 });

      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a');
      doc.text(label, left + colIdx, ry + 7, { width: colLabel - 12 });

      doc.font('Helvetica').fontSize(8.5).fillColor('#475569');
      doc.text('1', left + colIdx + colLabel, ry + 7, { width: colQty - 6, align: 'center' });

      doc.font('Helvetica-Bold').fontSize(9).fillColor('#0f172a');
      doc.text(formatRs(item.amount), left + colIdx + colLabel + colQty, ry + 7, {
        width: colAmt - 10,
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

    doc.y += 14;

    // Two-column bottom cards: Amount in Words (left) + Totals Summary (right)
    const cardsY = doc.y;
    const leftCardW = contentWidth * 0.52;
    const rightCardW = contentWidth - leftCardW - 14;
    const cardsH = 92;

    doc.roundedRect(left, cardsY, leftCardW, cardsH, 6).fillAndStroke('#f8fafc', '#cbd5e1');
    doc
      .font('Helvetica-Bold')
      .fontSize(7)
      .fillColor('#94a3b8')
      .text('AMOUNT IN WORDS', left + 12, cardsY + 10);
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#0f172a')
      .text(
        amountInWordsInr(invoice.paidAmount > 0 ? invoice.paidAmount : invoice.total),
        left + 12,
        cardsY + 22,
        { width: leftCardW - 24 },
      );

    doc
      .moveTo(left + 12, cardsY + 48)
      .lineTo(left + leftCardW - 12, cardsY + 48)
      .lineWidth(0.5)
      .strokeColor('#e2e8f0')
      .stroke();

    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#475569')
      .text(`Payment Mode: ${safeText(invoice.paymentMode)}`, left + 12, cardsY + 56)
      .text(
        `Department: ${visit.department === 'dental' ? 'Dental Care' : 'Skin & Cosmetology'}`,
        left + 12,
        cardsY + 68,
      );
    doc
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .fillColor('#047857')
      .text('Verified Clinic Receipt', left + 12, cardsY + 80);

    // Right totals box
    const rightCardX = left + leftCardW + 14;
    doc.roundedRect(rightCardX, cardsY, rightCardW, cardsH, 6).fillAndStroke('#f8fafc', '#cbd5e1');

    let ty = cardsY + 12;
    const drawTotalRow = (label: string, value: string, bold = false, color = '#0f172a') => {
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 9.5 : 8.5)
        .fillColor(bold ? color : '#475569')
        .text(label, rightCardX + 12, ty, { width: rightCardW * 0.52 });
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(bold ? 9.5 : 8.5)
        .fillColor(color)
        .text(value, rightCardX + rightCardW * 0.52, ty, {
          width: rightCardW * 0.48 - 12,
          align: 'right',
        });
      ty += bold ? 18 : 15;
    };

    drawTotalRow('Subtotal', formatRs(invoice.subtotal));
    if (invoice.discount > 0) {
      drawTotalRow('Discount', `- ${formatRs(invoice.discount)}`, false, '#b45309');
    }
    doc
      .moveTo(rightCardX + 12, ty)
      .lineTo(rightCardX + rightCardW - 12, ty)
      .lineWidth(0.75)
      .strokeColor('#cbd5e1')
      .stroke();
    ty += 6;
    drawTotalRow('Net Total', formatRs(invoice.total), true, theme.primary);
    drawTotalRow(`Paid (${safeText(invoice.paymentMode)})`, formatRs(invoice.paidAmount), true, '#047857');

    const balance = Math.max(0, invoice.total - invoice.paidAmount);
    if (balance > 0) {
      drawTotalRow('Balance Due', formatRs(balance), true, '#b91c1c');
    }

    drawFooter(doc, visit, doctor, 'Receipt');
  });
}
