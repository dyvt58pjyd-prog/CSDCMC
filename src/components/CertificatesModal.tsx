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
        ? 'Department of Dental Care'
        : doctor.department === 'skin'
          ? 'Department of Dermatology & Cosmetology'
          : 'Multispeciality Clinic';
    win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escHtml(title)} — ${escHtml(patient?.fullName || 'Patient')}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Georgia, "Times New Roman", serif;
    color: #0f172a;
    margin: 0;
    padding: 0;
    background: #ffffff;
  }
  .sheet {
    position: relative;
    max-width: 780px;
    margin: 0 auto;
    border: 1.5px solid #cbd5e1;
    border-top: 6px solid #28328c;
    border-bottom: 4px solid #199fd9;
    padding: 30px 36px 28px;
    min-height: 920px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .watermark {
    position: absolute;
    top: 48%;
    left: 50%;
    transform: translate(-50%, -50%) rotate(-32deg);
    font-family: system-ui, sans-serif;
    font-size: 42px;
    font-weight: 800;
    letter-spacing: 0.14em;
    color: rgba(40, 50, 140, 0.04);
    white-space: nowrap;
    pointer-events: none;
    text-transform: uppercase;
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 18px;
    padding-bottom: 14px;
    border-bottom: 2px solid #28328c;
    font-family: system-ui, -apple-system, sans-serif;
  }
  .eyebrow {
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: #199fd9;
    margin-bottom: 3px;
  }
  h1 {
    margin: 0;
    font-size: 23px;
    font-weight: 800;
    color: #28328c;
    line-height: 1.15;
  }
  .clinic-sub {
    font-size: 11.5px;
    color: #475569;
    margin-top: 4px;
    line-height: 1.45;
  }
  .doc-block {
    text-align: right;
    min-width: 190px;
  }
  .doc-name {
    font-size: 15px;
    font-weight: 800;
    color: #0f172a;
  }
  .doc-cred {
    font-size: 11px;
    color: #475569;
    margin-top: 2px;
  }
  .doc-dept {
    display: inline-block;
    margin-top: 5px;
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 2px 8px;
    border-radius: 99px;
    background: #e8f6fd;
    color: #0c5d82;
    border: 1px solid #bae6fd;
  }
  .ref-row {
    display: flex;
    justify-content: space-between;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    color: #475569;
    padding: 10px 0 4px;
  }
  .title-wrap {
    text-align: center;
    margin: 22px 0 22px;
  }
  .title {
    display: inline-block;
    font-family: system-ui, sans-serif;
    font-size: 17px;
    font-weight: 800;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: #28328c;
    padding: 6px 22px;
    border-top: 1.5px solid #28328c;
    border-bottom: 1.5px solid #28328c;
  }
  .patient-table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 26px;
    font-family: system-ui, sans-serif;
    font-size: 12px;
  }
  .patient-table td {
    border: 1px solid #e2e8f0;
    padding: 8px 12px;
    vertical-align: top;
  }
  .lbl {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #64748b;
    display: block;
    margin-bottom: 2px;
  }
  .val { font-weight: 700; color: #0f172a; }
  .body-text {
    font-size: 16px;
    line-height: 1.95;
    text-align: justify;
    white-space: pre-wrap;
    color: #1e293b;
    flex: 1;
    padding: 6px 4px;
  }
  .closing {
    margin-top: 44px;
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 24px;
    font-family: system-ui, sans-serif;
  }
  .stamp-box {
    width: 148px;
    height: 76px;
    border: 1.5px dashed #94a3b8;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 10px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #94a3b8;
    text-align: center;
  }
  .sign-box { text-align: right; min-width: 210px; }
  .sign-space { height: 46px; }
  .sign-line {
    border-top: 1.5px solid #0f172a;
    padding-top: 6px;
    font-size: 14px;
    font-weight: 800;
    color: #28328c;
  }
  .sign-sub { font-size: 11px; color: #475569; margin-top: 2px; }
  .footer {
    margin-top: 22px;
    padding-top: 10px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    justify-content: space-between;
    font-family: system-ui, sans-serif;
    font-size: 10px;
    color: #64748b;
  }
</style>
</head>
<body>
  <div class="sheet">
    <div class="watermark">${escHtml(clinicName)}</div>
    <div class="header">
      <div>
        <div class="eyebrow">${escHtml(deptLabel)}</div>
        <h1>${escHtml(clinicName)}</h1>
        <div class="clinic-sub">
          ${escHtml(clinicAddress)}${clinicPhone ? ` · Tel: ${escHtml(clinicPhone)}` : ''}
          ${activeProfile?.timings ? `<br>OPD Timings: ${escHtml(activeProfile.timings)}` : ''}
        </div>
      </div>
      <div class="doc-block">
        <div class="doc-name">${escHtml(doctor.name)}</div>
        <div class="doc-cred">${escHtml(doctor.credentials)}</div>
        <span class="doc-dept">${escHtml(clinicCity)}</span>
      </div>
    </div>

    <div class="ref-row">
      <span><strong>Ref No:</strong> ${escHtml(certRefNo)}</span>
      <span><strong>Date:</strong> ${escHtml(issueDate)}</span>
    </div>

    <div class="title-wrap">
      <span class="title">${escHtml(title)}</span>
    </div>

    <table class="patient-table">
      <tr>
        <td style="width:45%"><span class="lbl">Patient Full Name</span><span class="val">${escHtml(patient?.fullName || '—')}</span></td>
        <td style="width:28%"><span class="lbl">Age / Gender</span><span class="val">${escHtml(patient ? `${patient.age} Years / ${patient.gender}` : '—')}</span></td>
        <td style="width:27%"><span class="lbl">UHID</span><span class="val">${escHtml(patient?.uhid || '—')}</span></td>
      </tr>
      <tr>
        <td><span class="lbl">City / Address</span><span class="val">${escHtml(patient ? [patient.address, patient.city].filter(Boolean).join(', ') || clinicCity : clinicCity)}</span></td>
        <td><span class="lbl">Contact Number</span><span class="val">${escHtml(patient?.phone || '—')}</span></td>
        <td><span class="lbl">Date of Examination</span><span class="val">${escHtml(issueDate)}</span></td>
      </tr>
    </table>

    <div class="body-text">${escHtml(bodyText)}</div>

    <div class="closing">
      <div class="stamp-box">Official Clinic<br>Seal / Stamp</div>
      <div class="sign-box">
        <div class="sign-space"></div>
        <div class="sign-line">${escHtml(doctor.name)}</div>
        <div class="sign-sub">${escHtml(doctor.credentials)}</div>
        <div class="sign-sub">Authorized Medical Signatory</div>
      </div>
    </div>

    <div class="footer">
      <span>Computer-generated official document · ${escHtml(clinicName)}, ${escHtml(clinicCity)}</span>
      <span>Ref: ${escHtml(certRefNo)}</span>
    </div>
  </div>
  <script>window.print();</script>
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

          {/* Live Official Paper Preview */}
          <div className="rounded-lg border border-slate-300 border-t-4 border-t-[#28328c] border-b-2 border-b-[#199fd9] bg-white p-5 space-y-3 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[#28328c]">
              <div>
                <div className="text-[11px] font-extrabold text-[#28328c]">{clinicName}</div>
                <div className="text-[10px] text-slate-500">{clinicAddress}</div>
              </div>
              <div className="text-right text-[10px] text-slate-600">
                <div className="font-bold text-slate-900">{doctor.name}</div>
                <div className="font-mono-tabular">Ref: {certRefNo} · {issueDate}</div>
              </div>
            </div>
            <div className="text-center">
              <span className="inline-block border-y border-[#28328c] px-4 py-0.5 text-[11px] font-extrabold uppercase tracking-widest text-[#28328c]">
                {title}
              </span>
            </div>
            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed font-serif">
              {bodyText}
            </p>
            <div className="pt-3 flex items-end justify-between text-[10px] text-slate-400">
              <span className="border border-dashed border-slate-300 rounded px-3 py-1.5 uppercase font-bold">
                Clinic Stamp
              </span>
              <div className="text-right border-t border-slate-400 pt-1 min-w-[120px] text-slate-700 font-bold">
                {doctor.name}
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
