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

  // Fields
  const [issueDate, setIssueDate] = useState(today);
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [condition, setCondition] = useState('');
  const [purpose, setPurpose] = useState('joining work / college / travel');
  const [referredTo, setReferredTo] = useState('');
  const [extraNote, setExtraNote] = useState('');

  const doctors = useMemo(
    () => staffList.filter((s) => s.role === 'doctor'),
    [staffList],
  );
  const doctor = useMemo(
    () => staffList.find((s) => s.code === doctorCode) ?? activeStaff,
    [staffList, doctorCode, activeStaff],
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
  const clinicAddress = activeProfile?.address || `${clinicCity}, Maharashtra`;
  const clinicPhone = activeProfile?.phone || '';
  const daysCount = diffDaysInclusive(fromDate, toDate);
  const certRefNo = `CSDC/${issueDate.slice(0, 4)}/${(patient?.uhid || '0000').split('-').pop() || '0000'}`;

  const title =
    certType === 'sick_leave'
      ? 'Medical / Sick Leave Certificate'
      : certType === 'fitness'
        ? 'Medical Fitness Certificate'
        : 'Specialist Referral Letter';

  const bodyText = useMemo(() => {
    const pName = patient ? `${patient.fullName} (${patient.age}y / ${patient.gender}, UHID: ${patient.uhid})` : 'the patient';
    if (certType === 'sick_leave') {
      return `This is to certify that ${pName} was examined at ${clinicName}, ${clinicCity} on ${issueDate} and is suffering from ${condition.trim() || 'medical/dental condition'}. He/She is advised rest and medical care for ${daysCount} day(s), from ${fromDate} to ${toDate}.${extraNote.trim() ? ` ${extraNote.trim()}` : ''}`;
    }
    if (certType === 'fitness') {
      return `This is to certify that ${pName} has been examined clinically at ${clinicName}, ${clinicCity} on ${issueDate} and is found medically fit for ${purpose.trim() || 'routine duties'}.${extraNote.trim() ? ` ${extraNote.trim()}` : ''}`;
    }
    return `Respected ${referredTo.trim() || 'Colleague'},\n\nI am referring ${pName} for your expert evaluation and further management regarding ${condition.trim() || 'clinical findings'}.${extraNote.trim() ? `\n\nClinical Notes: ${extraNote.trim()}` : ''}\n\nThank you for your kind consideration.`;
  }, [certType, patient, clinicName, clinicCity, issueDate, condition, daysCount, fromDate, toDate, purpose, referredTo, extraNote]);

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
        <div class="doctor-name">${escHtml(doctor.name)}</div>
        <div class="doctor-cred">${escHtml(doctor.credentials)}</div>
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

    <div class="sign-section">
      <div class="sign-block">
        <div class="sign-space"></div>
        <div class="sign-name">${escHtml(doctor.name)}</div>
        <div class="sign-cred">${escHtml(doctor.credentials)}</div>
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
    const msg = `*${clinicName} (${clinicCity})*\n*${title.toUpperCase()}*\nDate: ${issueDate}\n\n${bodyText}\n\n— ${doctor.name}`;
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
          </div>

          {certType === 'sick_leave' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="block sm:col-span-1">
                <span className="font-semibold text-slate-600">Condition / Diagnosis</span>
                <input
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  placeholder="e.g. Acute viral / post-extraction"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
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
            </div>
          )}

          {certType === 'fitness' && (
            <label className="block text-xs">
              <span className="font-semibold text-slate-600">Fit For (Purpose)</span>
              <input
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="e.g. joining work / college / travel / sports"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          )}

          {certType === 'referral' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-600">Referred To (Doctor / Hospital)</span>
                <input
                  value={referredTo}
                  onChange={(e) => setReferredTo(e.target.value)}
                  placeholder="e.g. Dr. Deshmukh, ENT Specialist"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Reason / Provisional Diagnosis</span>
                <input
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  placeholder="e.g. Further evaluation / biopsy / imaging"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>
          )}

          <label className="block text-xs">
            <span className="font-semibold text-slate-600">Additional Clinical Note (Optional)</span>
            <input
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="Any extra advice, medication note, or remarks..."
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
                <div className="font-bold text-slate-900">{doctor.name}</div>
                <div>{doctor.credentials}</div>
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
