import { useMemo, useState } from 'react';
import {
  FileBadge2,
  MessageCircle,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type {
  ClinicProfileRecord,
  PatientRecord,
  StaffProfile,
} from '../types/clinic.ts';
import { getTodayYmd } from '../utils/clinicLogic.ts';
import { getDoctorDisplayInfo } from '../utils/doctorDirectory.ts';
import { openWhatsAppShare } from '../utils/whatsappShare.ts';

type CertType = 'sick_leave' | 'fitness' | 'referral';

interface CertificatesModalProps {
  patients: PatientRecord[];
  activeStaff: StaffProfile;
  staffList: StaffProfile[];
  activeProfile: ClinicProfileRecord | null;
  onClose: () => void;
}

function diffDaysInclusive(from: string, to: string): number {
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 1;
  return Math.round((b - a) / 86400000) + 1;
}

function escHtml(v: string): string {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function CertificatesModal({
  patients,
  activeStaff,
  staffList,
  activeProfile,
  onClose,
}: CertificatesModalProps) {
  const today = getTodayYmd();
  const [certType, setCertType] = useState<CertType>('sick_leave');
  const [search, setSearch] = useState('');
  const [patientId, setPatientId] = useState<number>(patients[0]?.id ?? 0);
  const [doctorCode, setDoctorCode] = useState<string>(
    activeStaff.role === 'doctor'
      ? activeStaff.code
      : staffList.find((s) => s.role === 'doctor')?.code ?? activeStaff.code,
  );

  // Core & Detailed Clinical Fields
  const [issueDate, setIssueDate] = useState(today);
  const [regNo, setRegNo] = useState('');
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [resumeDate, setResumeDate] = useState('');
  const [chiefComplaints, setChiefComplaints] = useState('');
  const [clinicalFindings, setClinicalFindings] = useState('');
  const [condition, setCondition] = useState('');
  const [treatmentGiven, setTreatmentGiven] = useState('');
  const [vitalsBp, setVitalsBp] = useState('');
  const [vitalsPulse, setVitalsPulse] = useState('');
  const [vitalsTemp, setVitalsTemp] = useState('');
  const [vitalsSpo2, setVitalsSpo2] = useState('');
  const [purpose, setPurpose] = useState('joining work / college / travel');
  const [fitnessStatus, setFitnessStatus] = useState<'Medically Fit' | 'Temporarily Unfit' | 'Fit with Restrictions'>('Medically Fit');
  const [referredTo, setReferredTo] = useState('');
  const [referralUrgency, setReferralUrgency] = useState<'Routine' | 'Priority' | 'Urgent'>('Routine');
  const [investigations, setInvestigations] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [extraNote, setExtraNote] = useState('');

  const doctors = useMemo(
    () => staffList.filter((s) => s.role === 'doctor'),
    [staffList],
  );
  const doctor = useMemo(
    () => staffList.find((s) => s.code === doctorCode) ?? activeStaff,
    [staffList, doctorCode, activeStaff],
  );
  const doctorInfo = useMemo(
    () => getDoctorDisplayInfo(doctor.code, doctor),
    [doctor],
  );

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients.slice(0, 40);
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.phone.includes(q) ||
          p.uhid.toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [patients, search]);

  const patient = useMemo(
    () => patients.find((p) => p.id === patientId) ?? filteredPatients[0] ?? null,
    [patients, patientId, filteredPatients],
  );

  const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
  const clinicCity = activeProfile?.city || 'Khamgaon';
  const clinicAddress =
    activeProfile?.address && activeProfile.address !== 'Khamgaon, Buldhana District, Maharashtra'
      ? activeProfile.address
      : 'Shriram Chowk, Farshi Road, near Dr. Chande Clinic, Shivalay Vihar, Khamgaon, Maharashtra 444303';
  const clinicPhone = activeProfile?.phone || '';
  const daysCount = diffDaysInclusive(fromDate, toDate);
  const certRefNo = `CSDC/${issueDate.slice(0, 4)}/${(patient?.uhid || '0000').split('-').pop() || '0000'}`;

  const title =
    certType === 'sick_leave'
      ? 'Medical / Sick Leave Certificate'
      : certType === 'fitness'
        ? 'Medical Fitness Certificate'
        : 'Specialist Referral Letter';

  const vitalsSummary = useMemo(() => {
    const parts: string[] = [];
    if (vitalsBp.trim()) parts.push(`BP: ${vitalsBp.trim()} mmHg`);
    if (vitalsPulse.trim()) parts.push(`Pulse: ${vitalsPulse.trim()} bpm`);
    if (vitalsTemp.trim()) parts.push(`Temp: ${vitalsTemp.trim()} °F`);
    if (vitalsSpo2.trim()) parts.push(`SpO2: ${vitalsSpo2.trim()}%`);
    return parts.join('  ·  ');
  }, [vitalsBp, vitalsPulse, vitalsTemp, vitalsSpo2]);

  const clinicalRows = useMemo(() => {
    const rows: Array<{ label: string; value: string }> = [];
    if (chiefComplaints.trim()) rows.push({ label: 'Chief Complaints', value: chiefComplaints.trim() });
    if (clinicalFindings.trim()) rows.push({ label: 'Clinical Findings', value: clinicalFindings.trim() });
    if (condition.trim()) rows.push({ label: certType === 'referral' ? 'Provisional Diagnosis' : 'Diagnosis / Condition', value: condition.trim() });
    if (treatmentGiven.trim()) rows.push({ label: 'Treatment / Procedures', value: treatmentGiven.trim() });
    if (vitalsSummary) rows.push({ label: 'Vitals at Exam', value: vitalsSummary });
    if (certType === 'referral' && investigations.trim()) {
      rows.push({ label: 'Investigations Attached', value: investigations.trim() });
    }
    if (followUpDate) rows.push({ label: 'Follow-Up Date', value: followUpDate });
    return rows;
  }, [chiefComplaints, clinicalFindings, condition, treatmentGiven, vitalsSummary, certType, investigations, followUpDate]);

  const bodyText = useMemo(() => {
    const pName = patient
      ? `${patient.fullName} (${patient.age} Years / ${patient.gender}, UHID: ${patient.uhid})`
      : 'the patient';
    if (certType === 'sick_leave') {
      return `This is to certify that ${pName} was examined clinically at ${clinicName}, ${clinicCity} on ${issueDate} and diagnosed with ${condition.trim() || 'the medical/dental condition detailed below'}. He/She is advised rest and continued medical care for ${daysCount} day(s), from ${fromDate} to ${toDate}${resumeDate ? `, and is expected to be fit to resume normal duties on ${resumeDate}` : ''}.${extraNote.trim() ? `\n\nRecommendations: ${extraNote.trim()}` : ''}`;
    }
    if (certType === 'fitness') {
      return `This is to certify that ${pName} was examined clinically at ${clinicName}, ${clinicCity} on ${issueDate}. Based on the clinical examination and history available, the patient is found ${fitnessStatus.toUpperCase()} for ${purpose.trim() || 'routine duties'}.${extraNote.trim() ? `\n\nRemarks / Restrictions: ${extraNote.trim()}` : ''}`;
    }
    return `Respected ${referredTo.trim() || 'Colleague'},\n\nI am referring ${pName} (${referralUrgency.toUpperCase()} priority) for your expert evaluation and further management of ${condition.trim() || 'the clinical findings summarized below'}.${extraNote.trim() ? `\n\nSpecific Request / Notes: ${extraNote.trim()}` : ''}\n\nThank you for your kind consideration and prompt care.`;
  }, [certType, patient, clinicName, clinicCity, issueDate, condition, daysCount, fromDate, toDate, resumeDate, fitnessStatus, purpose, referredTo, referralUrgency, extraNote]);

  const handlePrint = () => {
    const win = window.open('', '_blank', 'width=860,height=920');
    if (!win) return;
    const deptLabel =
      doctor.department === 'dental'
        ? 'Dental Care'
        : doctor.department === 'skin'
          ? 'Dermatology & Cosmetology'
          : 'Multispeciality Clinic';
    win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escHtml(title)} — ${escHtml(patient?.fullName || 'Patient')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    color: #0f172a;
    margin: 0;
    padding: 0;
    background: #ffffff;
    -webkit-font-smoothing: antialiased;
  }
  .page {
    max-width: 720px;
    margin: 0 auto;
    padding: 36px 40px 32px;
    min-height: 920px;
    display: flex;
    flex-direction: column;
    border-top: 4px solid #28328c;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    padding-bottom: 20px;
    border-bottom: 1px solid #e2e8f0;
  }
  .clinic-dept {
    font-size: 11px;
    font-weight: 600;
    color: #199fd9;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    margin-bottom: 4px;
  }
  .clinic-name {
    margin: 0;
    font-size: 20px;
    font-weight: 800;
    color: #1e293b;
    letter-spacing: -0.02em;
    line-height: 1.25;
  }
  .clinic-info {
    font-size: 12px;
    color: #64748b;
    margin-top: 5px;
    line-height: 1.5;
  }
  .doctor-info {
    text-align: right;
    flex-shrink: 0;
  }
  .doctor-name {
    font-size: 14px;
    font-weight: 700;
    color: #1e293b;
  }
  .doctor-cred {
    font-size: 11.5px;
    color: #64748b;
    margin-top: 2px;
  }
  .ref-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 16px 0 28px;
    font-size: 11.5px;
    color: #64748b;
  }
  .ref-bar strong {
    color: #334155;
    font-weight: 600;
  }
  .doc-title {
    margin: 0 0 20px;
    font-size: 18px;
    font-weight: 700;
    color: #28328c;
    letter-spacing: -0.01em;
  }
  .meta-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px 20px;
    background: #f8fafc;
    border-radius: 10px;
    padding: 16px 20px;
    margin-bottom: 32px;
  }
  .meta-label {
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #94a3b8;
    margin-bottom: 3px;
  }
  .meta-value {
    font-size: 12.5px;
    font-weight: 600;
    color: #0f172a;
  }
  .body-content {
    font-size: 14.5px;
    line-height: 1.85;
    color: #334155;
    white-space: pre-wrap;
    flex: 1;
  }
  .sign-section {
    margin-top: 56px;
    display: flex;
    justify-content: flex-end;
  }
  .sign-block {
    text-align: right;
    min-width: 220px;
  }
  .sign-space {
    height: 48px;
  }
  .sign-name {
    border-top: 1px solid #cbd5e1;
    padding-top: 8px;
    font-size: 13.5px;
    font-weight: 700;
    color: #0f172a;
  }
  .sign-cred {
    font-size: 11px;
    color: #64748b;
    margin-top: 2px;
  }
  .footer {
    margin-top: 28px;
    padding-top: 12px;
    border-top: 1px solid #f1f5f9;
    display: flex;
    justify-content: space-between;
    font-size: 10.5px;
    color: #94a3b8;
  }
  @media print {
    .page { padding: 12px 4px; min-height: auto; }
  }
</style>
</head>
<body>
  <div class="page">
    <div class="header">
      <div>
        <div class="clinic-dept">${escHtml(deptLabel)}</div>
        <h1 class="clinic-name">${escHtml(clinicName)}</h1>
        <div class="clinic-info">
          ${escHtml(clinicAddress)}${clinicPhone ? ` · ${escHtml(clinicPhone)}` : ''}
          ${activeProfile?.timings ? `<br>OPD: ${escHtml(activeProfile.timings)}` : ''}
        </div>
      </div>
      <div class="doctor-info">
        <div class="doctor-name">${escHtml(doctorInfo.name)}</div>
        <div class="doctor-cred">${escHtml(doctorInfo.credentials)}</div>
        <div class="doctor-cred">${escHtml(doctorInfo.marathiSpecialty || doctorInfo.specialty)}</div>
        ${regNo.trim() ? `<div class="doctor-cred">Reg. No: ${escHtml(regNo.trim())}</div>` : ''}
        <div class="doctor-cred">${escHtml(clinicCity)}</div>
      </div>
    </div>

    <div class="ref-bar">
      <span>Ref: <strong>${escHtml(certRefNo)}</strong></span>
      <span>Date: <strong>${escHtml(issueDate)}</strong></span>
    </div>

    <h2 class="doc-title">${escHtml(title)}</h2>

    <div class="meta-grid">
      <div>
        <div class="meta-label">Patient Name</div>
        <div class="meta-value">${escHtml(patient?.fullName || '—')}</div>
      </div>
      <div>
        <div class="meta-label">Age / Gender</div>
        <div class="meta-value">${escHtml(patient ? `${patient.age} Years · ${patient.gender}` : '—')}</div>
      </div>
      <div>
        <div class="meta-label">UHID</div>
        <div class="meta-value">${escHtml(patient?.uhid || '—')}</div>
      </div>
      <div>
        <div class="meta-label">Contact</div>
        <div class="meta-value">${escHtml(patient?.phone || '—')}</div>
      </div>
      <div>
        <div class="meta-label">City</div>
        <div class="meta-value">${escHtml(patient?.city || clinicCity)}</div>
      </div>
      <div>
        <div class="meta-label">Exam Date</div>
        <div class="meta-value">${escHtml(issueDate)}</div>
      </div>
    </div>

    <div class="body-content">${escHtml(bodyText)}</div>

    ${clinicalRows.length > 0 ? `
    <div style="margin-top:22px;background:#f8fafc;border-left:3px solid #199fd9;border-radius:0 8px 8px 0;padding:14px 18px;">
      <div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;color:#28328c;margin-bottom:10px;">Clinical Summary</div>
      ${clinicalRows.map((r) => `
        <div style="display:flex;gap:12px;font-size:12px;line-height:1.55;margin-bottom:6px;">
          <div style="min-width:165px;font-weight:600;color:#64748b;">${escHtml(r.label)}</div>
          <div style="color:#0f172a;font-weight:500;flex:1;">${escHtml(r.value)}</div>
        </div>`).join('')}
    </div>` : ''}

    <div style="margin-top:22px;font-size:10.5px;color:#64748b;line-height:1.5;">
      <strong>Declaration:</strong> This certificate is issued strictly on the basis of clinical examination conducted on ${escHtml(issueDate)} at the patient&apos;s request for official / medical purposes.
    </div>

    <div class="sign-section">
      <div class="sign-block">
        <div class="sign-space"></div>
        <div class="sign-name">${escHtml(doctorInfo.name)}</div>
        <div class="sign-cred">${escHtml(doctorInfo.credentials)}</div>
        <div class="sign-cred">${escHtml(doctorInfo.marathiSpecialty || doctorInfo.specialty)}</div>
        ${regNo.trim() ? `<div class="sign-cred">Reg. No: ${escHtml(regNo.trim())}</div>` : ''}
      </div>
    </div>

    <div class="footer">
      <span>${escHtml(clinicName)} · ${escHtml(clinicCity)}</span>
      <span>${escHtml(certRefNo)}</span>
    </div>
  </div>
  <script>
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () { window.print(); });
    } else {
      window.print();
    }
  </script>
</body>
</html>`);
    win.document.close();
  };

  const handleWhatsApp = () => {
    if (!patient?.phone) {
      window.alert('No mobile number saved for this patient.');
      return;
    }
    const detailsText = clinicalRows.map((r) => `• ${r.label}: ${r.value}`).join('\n');
    const msg = `*${clinicName} (${clinicCity})*\n*${title.toUpperCase()}*\nRef: ${certRefNo} | Date: ${issueDate}\n\n${bodyText}${detailsText ? `\n\n*Clinical Summary:*\n${detailsText}` : ''}\n\n— ${doctor.name}${regNo.trim() ? ` (Reg: ${regNo.trim()})` : ''}`;
    openWhatsAppShare(patient.phone, msg);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 backdrop-blur-[2px]">
      <div className="w-full max-w-3xl rounded-xl bg-white shadow-2xl border border-[#e2e6ec] overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#28328c] text-white">
          <div className="flex items-center gap-2.5">
            <FileBadge2 className="w-5 h-5 text-[#5ccbf7]" />
            <div>
              <h2 className="text-base font-bold leading-tight">Medical Certificates &amp; Referral Letters</h2>
              <p className="text-[11px] text-white/75">Uses active clinic profile: {clinicName} ({clinicCity})</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-white/15 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {/* Template Tabs */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'sick_leave' as const, label: 'Sick Leave' },
              { id: 'fitness' as const, label: 'Fitness Certificate' },
              { id: 'referral' as const, label: 'Referral Letter' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCertType(t.id)}
                className={`py-2 px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                  certType === t.id
                    ? 'bg-[#199fd9] border-[#199fd9] text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="block">
              <span className="font-semibold text-slate-600 flex items-center gap-1">
                <Search className="w-3 h-3 text-[#199fd9]" /> Search Patient
              </span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, phone, or UHID..."
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600">Select Patient *</span>
              <select
                value={patient?.id ?? ''}
                onChange={(e) => setPatientId(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
              >
                {filteredPatients.length === 0 && <option value="">No patients found</option>}
                {filteredPatients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.uhid})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600">Issuing Doctor</span>
              <select
                value={doctorCode}
                onChange={(e) => setDoctorCode(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
              >
                {doctors.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-600">Issue Date</span>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="font-semibold text-slate-600">Doctor Reg. No. (MMC / State Dental Council — Optional)</span>
              <input
                value={regNo}
                onChange={(e) => setRegNo(e.target.value)}
                placeholder="e.g. MMC-2019/04/1234 or A-12345"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          {certType === 'sick_leave' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-600">Rest From</span>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Rest To ({daysCount} day{daysCount > 1 ? 's' : ''})</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Fit to Resume On</span>
                <input
                  type="date"
                  value={resumeDate}
                  onChange={(e) => setResumeDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>
          )}

          {certType === 'fitness' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-600">Fitness Status</span>
                <select
                  value={fitnessStatus}
                  onChange={(e) => setFitnessStatus(e.target.value as typeof fitnessStatus)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="Medically Fit">Medically Fit</option>
                  <option value="Fit with Restrictions">Fit with Restrictions</option>
                  <option value="Temporarily Unfit">Temporarily Unfit</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Fit For (Purpose)</span>
                <input
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. joining work / college / travel / sports"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>
          )}

          {certType === 'referral' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="block sm:col-span-2">
                <span className="font-semibold text-slate-600">Referred To (Doctor / Hospital / City)</span>
                <input
                  value={referredTo}
                  onChange={(e) => setReferredTo(e.target.value)}
                  placeholder="e.g. Dr. Deshmukh, ENT Specialist, Akola"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Priority / Urgency</span>
                <select
                  value={referralUrgency}
                  onChange={(e) => setReferralUrgency(e.target.value as typeof referralUrgency)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold"
                >
                  <option value="Routine">Routine</option>
                  <option value="Priority">Priority</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </label>
            </div>
          )}

          {/* Detailed Clinical Section */}
          <div className="rounded-xl border border-[#e2e6ec] bg-slate-50/70 p-3.5 space-y-3 text-xs">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#28328c]">
              Detailed Clinical Information
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-600">Chief Complaints / Symptoms</span>
                <input
                  value={chiefComplaints}
                  onChange={(e) => setChiefComplaints(e.target.value)}
                  placeholder="e.g. Pain & swelling in lower molar for 3 days"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">
                  {certType === 'referral' ? 'Provisional Diagnosis' : 'Diagnosis / Condition'}
                </span>
                <input
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  placeholder="e.g. Acute apical periodontitis / Allergic dermatitis"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Clinical Findings / Examination</span>
                <input
                  value={clinicalFindings}
                  onChange={(e) => setClinicalFindings(e.target.value)}
                  placeholder="e.g. Tenderness on percussion #46, mild edema"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Treatment / Procedures Given</span>
                <input
                  value={treatmentGiven}
                  onChange={(e) => setTreatmentGiven(e.target.value)}
                  placeholder="e.g. Access opening, antibiotics & analgesics"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <input value={vitalsBp} onChange={(e) => setVitalsBp(e.target.value)} placeholder="BP (120/80)" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
              <input value={vitalsPulse} onChange={(e) => setVitalsPulse(e.target.value)} placeholder="Pulse (72 bpm)" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
              <input value={vitalsTemp} onChange={(e) => setVitalsTemp(e.target.value)} placeholder="Temp (98.6 °F)" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
              <input value={vitalsSpo2} onChange={(e) => setVitalsSpo2(e.target.value)} placeholder="SpO2 (98%)" className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {certType === 'referral' && (
                <label className="block">
                  <span className="font-semibold text-slate-600">Investigations Attached</span>
                  <input
                    value={investigations}
                    onChange={(e) => setInvestigations(e.target.value)}
                    placeholder="e.g. OPG X-ray, CBC, HbA1c"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </label>
              )}
              <label className="block">
                <span className="font-semibold text-slate-600">Next Follow-Up Date</span>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </label>
            </div>
          </div>

          <label className="block text-xs">
            <span className="font-semibold text-slate-600">Additional Advice / Remarks (Optional)</span>
            <input
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="Any restrictions, dietary advice, or specific remarks..."
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </label>

          {/* Clean Modern Live Preview */}
          <div className="rounded-xl border border-slate-200 border-t-4 border-t-[#28328c] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200">
              <div>
                <div className="text-sm font-extrabold text-slate-900 tracking-tight">{clinicName}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{clinicAddress}</div>
              </div>
              <div className="text-left sm:text-right text-[11px] text-slate-500">
                <div className="font-bold text-slate-900">{doctorInfo.name}</div>
                <div className="font-medium text-[#28328c]">{doctorInfo.credentials}</div>
                <div className="text-[10px]">{doctorInfo.marathiSpecialty || doctorInfo.specialty}</div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Ref: <strong className="text-slate-700">{certRefNo}</strong></span>
              <span>Date: <strong className="text-slate-700">{issueDate}</strong></span>
            </div>

            <div className="text-sm font-bold text-[#28328c]">{title}</div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-lg bg-slate-50 p-3 text-[11px]">
              <div>
                <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Patient</div>
                <div className="font-semibold text-slate-900">{patient?.fullName || '—'}</div>
              </div>
              <div>
                <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">Age / Gender</div>
                <div className="font-semibold text-slate-900">
                  {patient ? `${patient.age}y · ${patient.gender}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[9px] font-semibold uppercase tracking-wide text-slate-400">UHID</div>
                <div className="font-semibold text-slate-900">{patient?.uhid || '—'}</div>
              </div>
            </div>

            <p className="text-xs sm:text-[13px] text-slate-700 whitespace-pre-wrap leading-relaxed">
              {bodyText}
            </p>

            {clinicalRows.length > 0 && (
              <div className="rounded-r-lg border-l-3 border-l-[#199fd9] bg-slate-50 p-3 space-y-1.5 text-[11px]">
                <div className="text-[9px] font-bold uppercase tracking-wider text-[#28328c]">
                  Clinical Summary
                </div>
                {clinicalRows.map((r) => (
                  <div key={r.label} className="flex flex-col sm:flex-row sm:gap-3">
                    <span className="font-semibold text-slate-500 sm:min-w-[140px]">{r.label}:</span>
                    <span className="text-slate-800">{r.value}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-4 flex justify-end">
              <div className="text-right border-t border-slate-300 pt-1.5 min-w-[160px]">
                <div className="text-xs font-bold text-slate-900">{doctor.name}</div>
                <div className="text-[10px] text-slate-500">{doctor.credentials}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-[#e2e6ec] bg-slate-50 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleWhatsApp}
            disabled={!patient}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <MessageCircle className="w-3.5 h-3.5" /> Share on WhatsApp
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!patient}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#28328c] hover:bg-[#1d256b] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Print Certificate
          </button>
        </div>
      </div>
    </div>
  );
}
