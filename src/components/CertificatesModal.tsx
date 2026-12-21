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
    const win = window.open('', '_blank', 'width=820,height=720');
    if (!win) return;
    win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escHtml(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 36px; line-height: 1.7; }
  .bar { height: 6px; border-radius: 99px; background: linear-gradient(90deg, #28328c, #199fd9, #28328c); margin-bottom: 18px; }
  .head { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #28328c; padding-bottom: 14px; }
  h1 { margin: 0; font-size: 22px; color: #28328c; }
  .sub { font-size: 12px; color: #475569; margin-top: 3px; }
  .doc { text-align: right; font-size: 12px; }
  .doc strong { font-size: 14px; display: block; color: #0f172a; }
  .title { text-align: center; margin: 28px 0 22px; font-size: 16px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #28328c; text-decoration: underline; }
  .meta { display: flex; justify-content: space-between; font-size: 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; margin-bottom: 22px; }
  .body { font-size: 15px; white-space: pre-wrap; min-height: 180px; }
  .sign { margin-top: 56px; display: flex; justify-content: space-between; align-items: flex-end; font-size: 12px; color: #475569; }
  .sign-box { text-align: right; }
  .sign-line { border-top: 1px solid #334155; padding-top: 6px; min-width: 180px; font-weight: 700; color: #0f172a; }
  @media print { body { padding: 20px; } }
</style>
</head>
<body>
  <div class="bar"></div>
  <div class="head">
    <div>
      <h1>${escHtml(clinicName)}</h1>
      <div class="sub">${escHtml(clinicAddress)}${clinicPhone ? ` · Ph: ${escHtml(clinicPhone)}` : ''}</div>
    </div>
    <div class="doc">
      <strong>${escHtml(doctor.name)}</strong>
      <span>${escHtml(doctor.credentials)}</span>
    </div>
  </div>
  <div class="title">${escHtml(title)}</div>
  <div class="meta">
    <span><strong>Date:</strong> ${escHtml(issueDate)}</span>
    <span><strong>Patient:</strong> ${escHtml(patient?.fullName || '—')}</span>
    <span><strong>UHID:</strong> ${escHtml(patient?.uhid || '—')}</span>
  </div>
  <div class="body">${escHtml(bodyText)}</div>
  <div class="sign">
    <span>${escHtml(activeProfile?.timings ? `OPD: ${activeProfile.timings}` : clinicCity)}</span>
    <div class="sign-box">
      <div class="sign-line">${escHtml(doctor.name)}</div>
      <div>Signature &amp; Clinic Stamp</div>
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

          {/* Live Preview */}
          <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-4 space-y-2">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#28328c]">
              Live Preview — {title}
            </div>
            <p className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">{bodyText}</p>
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
