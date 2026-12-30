import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Camera,
  FileSignature,
  FlaskConical,
  Plus,
  Printer,
  Stethoscope,
} from 'lucide-react';
import { BeforeAfterPhotosPanel } from './BeforeAfterPhotosPanel.tsx';
import type { VitalsPayload } from '../db/schema.ts';
import type {
  ClinicProfileRecord,
  ConsentFormRecord,
  LabOrderRecord,
} from '../types/clinic.ts';

interface EmrExtrasPanelProps {
  patientId: number;
  patientName: string;
  visitId: number;
  department: 'skin' | 'dental';
  vitals: VitalsPayload;
  clinicalNotes: string;
  treatmentPlan: string;
  onVitalsChange: (next: VitalsPayload) => void;
  onNotesChange: (next: string) => void;
  onTreatmentPlanChange: (next: string) => void;
  activeProfile: ClinicProfileRecord | null;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const COMMON_LAB_TESTS = {
  skin: ['CBC', 'TSH', 'HbA1c', 'Vitamin D3', 'Vitamin B12', 'Serum IgE', 'KOH Mount', 'Skin Biopsy', 'LFT / RFT'],
  dental: ['IOPA X-Ray', 'OPG Panoramic X-Ray', 'CBCT Scan', 'Blood Sugar (RBS)', 'CBC', 'BT / CT / PT-INR', 'Biopsy'],
};

const CONSENT_TEMPLATES = [
  {
    title: 'Dental Extraction Consent',
    procedure: 'Tooth Extraction',
    content:
      'I have been explained the indication, steps, anesthesia, risks (swelling, bleeding, temporary numbness, dry socket), and post-extraction care for tooth extraction. I consent to proceed with the procedure.',
  },
  {
    title: 'Root Canal Treatment (RCT) Consent',
    procedure: 'Root Canal Treatment',
    content:
      'I understand the nature of Root Canal Treatment, the possibility of multiple visits, post-operative sensitivity, need for a crown/cap afterward, and alternatives. I give my informed consent for treatment.',
  },
  {
    title: 'Dermatology Chemical Peel / Laser Consent',
    procedure: 'Chemical Peel / Laser Procedure',
    content:
      'I have been informed about the expected results, temporary redness/peeling, sun-protection requirements, and possible pigmentation changes. I consent to undergo the procedure.',
  },
  {
    title: 'Minor Surgical / Biopsy Consent',
    procedure: 'Minor Procedure / Biopsy',
    content:
      'I consent to local anesthesia and the minor surgical/biopsy procedure after understanding benefits, scar possibility, infection precautions, and follow-up instructions.',
  },
];

function computeBmi(weightKg?: string, heightCm?: string): string {
  const w = Number(weightKg);
  const h = Number(heightCm);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return '';
  const m = h / 100;
  return (w / (m * m)).toFixed(1);
}

export function EmrExtrasPanel({
  patientId,
  patientName,
  visitId,
  department,
  vitals,
  clinicalNotes,
  treatmentPlan,
  onVitalsChange,
  onNotesChange,
  onTreatmentPlanChange,
  activeProfile,
  staffFetch,
}: EmrExtrasPanelProps) {
  const [tab, setTab] = useState<'vitals' | 'photos' | 'labs' | 'consents'>('vitals');
  const [labs, setLabs] = useState<LabOrderRecord[]>([]);
  const [consents, setConsents] = useState<ConsentFormRecord[]>([]);
  const [testName, setTestName] = useState('');
  const [labName, setLabName] = useState('');
  const [consentIdx, setConsentIdx] = useState(0);
  const [signedBy, setSignedBy] = useState(patientName);
  const [saving, setSaving] = useState(false);

  const loadExtras = useCallback(async () => {
    const [labRes, conRes] = await Promise.all([
      staffFetch(`/api/lab-orders?patientId=${patientId}`),
      staffFetch(`/api/consent-forms?patientId=${patientId}`),
    ]);
    if (labRes.ok) {
      const d = (await labRes.json()) as { labOrders?: LabOrderRecord[] };
      setLabs(d.labOrders ?? []);
    }
    if (conRes.ok) {
      const d = (await conRes.json()) as { consentForms?: ConsentFormRecord[] };
      setConsents(d.consentForms ?? []);
    }
  }, [patientId, staffFetch]);

  useEffect(() => {
    setSignedBy(patientName);
    void loadExtras();
  }, [patientName, loadExtras]);

  const setVitalField = (key: keyof VitalsPayload, val: string) => {
    const next: VitalsPayload = { ...vitals, [key]: val };
    next.bmi = computeBmi(next.weight, next.height);
    onVitalsChange(next);
  };

  const addLabOrder = async (name: string) => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await staffFetch('/api/lab-orders', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          visitId,
          clinicProfileId: activeProfile?.id ?? null,
          testName: name.trim(),
          category: department === 'dental' ? 'Radiology / Dental' : 'Dermatology / Pathology',
          labName: labName.trim(),
        }),
      });
      if (res.ok) {
        setTestName('');
        await loadExtras();
      }
    } finally {
      setSaving(false);
    }
  };

  const updateLabStatus = async (id: number, status: LabOrderRecord['status']) => {
    await staffFetch(`/api/lab-orders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadExtras();
  };

  const saveConsent = async () => {
    const tpl = CONSENT_TEMPLATES[consentIdx];
    if (!tpl || !signedBy.trim()) return;
    setSaving(true);
    try {
      const res = await staffFetch('/api/consent-forms', {
        method: 'POST',
        body: JSON.stringify({
          patientId,
          visitId,
          clinicProfileId: activeProfile?.id ?? null,
          title: tpl.title,
          procedureName: tpl.procedure,
          content: tpl.content,
          signedBy: signedBy.trim(),
        }),
      });
      if (res.ok) {
        await loadExtras();
      }
    } finally {
      setSaving(false);
    }
  };

  const printConsent = (c: ConsentFormRecord) => {
    const win = window.open('', '_blank', 'width=720,height=640');
    if (!win) return;
    const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
    const city = activeProfile?.city || 'Khamgaon';
    const esc = (v: unknown) =>
      String(v ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    win.document.write(`
      <html><head><title>${esc(c.title)}</title></head>
      <body style="font-family:system-ui,sans-serif;padding:32px;color:#1e293b;">
        <h2 style="margin:0;color:#28328c;">${esc(clinicName)}</h2>
        <p style="margin:4px 0 20px;font-size:13px;color:#475569;">${esc(city)}${activeProfile?.address ? ' · ' + esc(activeProfile.address) : ''}</p>
        <hr style="border:none;border-top:1px solid #cbd5e1;margin-bottom:20px;"/>
        <h3>${esc(c.title)}</h3>
        <p><strong>Patient:</strong> ${esc(patientName)}</p>
        <p><strong>Procedure:</strong> ${esc(c.procedureName)}</p>
        <p style="line-height:1.7;margin:16px 0;white-space:pre-wrap;">${esc(c.content)}</p>
        <div style="margin-top:40px;display:flex;justify-content:space-between;">
          <div><strong>Signed By:</strong> ${esc(c.signedBy)}<br/><small>${esc(new Date(c.signedAt).toLocaleString('en-IN'))}</small></div>
          <div style="border-top:1px solid #334155;padding-top:4px;min-width:160px;text-align:center;">Signature</div>
        </div>
        <script>window.print();</script>
      </body></html>
    `);
    win.document.close();
  };

  return (
    <div className="rounded-xl border border-[#e2e6ec] bg-white overflow-hidden">
      <div className="flex items-center border-b border-[#e2e6ec] bg-slate-50 px-3 pt-2 gap-1 overflow-x-auto">
        {[
          { id: 'vitals' as const, label: 'Vitals & Notes', icon: Activity },
          { id: 'photos' as const, label: 'Before / After & Photos', icon: Camera },
          { id: 'labs' as const, label: `Lab Orders (${labs.length})`, icon: FlaskConical },
          { id: 'consents' as const, label: `Consents (${consents.length})`, icon: FileSignature },
        ].map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#199fd9] text-[#28328c] bg-white rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="p-4">
        {tab === 'vitals' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { key: 'bp' as const, label: 'BP (mmHg)', ph: '120/80' },
                { key: 'pulse' as const, label: 'Pulse (bpm)', ph: '72' },
                { key: 'temp' as const, label: 'Temp (°F)', ph: '98.6' },
                { key: 'spo2' as const, label: 'SpO2 (%)', ph: '98' },
                { key: 'weight' as const, label: 'Weight (kg)', ph: '68' },
                { key: 'height' as const, label: 'Height (cm)', ph: '168' },
                { key: 'bloodSugar' as const, label: 'Blood Sugar', ph: 'RBS mg/dL' },
              ].map((f) => (
                <label key={f.key} className="block">
                  <span className="text-[10px] font-bold uppercase text-slate-500">{f.label}</span>
                  <input
                    value={vitals[f.key] ?? ''}
                    onChange={(e) => setVitalField(f.key, e.target.value)}
                    placeholder={f.ph}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono-tabular focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
              ))}
              <div className="flex flex-col justify-end">
                <span className="text-[10px] font-bold uppercase text-slate-500">BMI (Auto)</span>
                <div className="mt-1 rounded-lg border border-[#e2e6ec] bg-[#e8f6fd]/60 px-2.5 py-1.5 text-xs font-mono-tabular font-bold text-[#28328c]">
                  {vitals.bmi || '—'}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] font-bold text-[#28328c] flex items-center gap-1">
                  <Stethoscope className="h-3.5 w-3.5 text-[#199fd9]" /> Important Examination Notes (Saved for Future Visits)
                </span>
                <textarea
                  rows={3}
                  value={clinicalNotes}
                  onChange={(e) => onNotesChange(e.target.value)}
                  placeholder="Key clinical findings, allergies, special observations, past response to medicines — saved with this visit for future reference..."
                  className="mt-1 w-full rounded-lg border border-[#199fd9]/40 bg-[#f8fcff] px-3 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-bold text-slate-600">Treatment Plan (Multi-Visit)</span>
                <textarea
                  rows={2}
                  value={treatmentPlan}
                  onChange={(e) => onTreatmentPlanChange(e.target.value)}
                  placeholder="Staged plan, crown/bridge timeline, peel sessions..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'photos' && (
          <BeforeAfterPhotosPanel
            patientId={patientId}
            department={department}
            staffFetch={staffFetch}
          />
        )}

        {tab === 'labs' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {COMMON_LAB_TESTS[department].map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={saving}
                  onClick={() => void addLabOrder(t)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#199fd9]/40 bg-[#e8f6fd]/70 hover:bg-[#e8f6fd] px-2.5 py-1 text-[11px] font-semibold text-[#0c5d82]"
                >
                  <Plus className="h-3 w-3" /> {t}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                value={testName}
                onChange={(e) => setTestName(e.target.value)}
                placeholder="Custom test / X-ray name"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-[#199fd9] focus:outline-none"
              />
              <input
                value={labName}
                onChange={(e) => setLabName(e.target.value)}
                placeholder="Lab name (optional)"
                className="w-40 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-[#199fd9] focus:outline-none"
              />
              <button
                type="button"
                disabled={saving || !testName.trim()}
                onClick={() => void addLabOrder(testName)}
                className="px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold disabled:opacity-50"
              >
                Order Test
              </button>
            </div>
            <div className="space-y-1.5">
              {labs.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">No lab or imaging orders for this patient yet.</p>
              ) : (
                labs.map((l) => (
                  <div
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e2e6ec] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{l.testName}</span>
                      {l.labName && <span className="text-slate-500"> · {l.labName}</span>}
                    </div>
                    <select
                      value={l.status}
                      onChange={(e) =>
                        void updateLabStatus(l.id, e.target.value as LabOrderRecord['status'])
                      }
                      className="rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold"
                    >
                      <option value="ordered">Ordered</option>
                      <option value="sample_collected">Sample Collected</option>
                      <option value="result_ready">Result Ready</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'consents' && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <select
                value={consentIdx}
                onChange={(e) => setConsentIdx(Number(e.target.value))}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
              >
                {CONSENT_TEMPLATES.map((c, idx) => (
                  <option key={c.title} value={idx}>
                    {c.title}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  value={signedBy}
                  onChange={(e) => setSignedBy(e.target.value)}
                  placeholder="Patient / Guardian Name"
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={saving || !signedBy.trim()}
                  onClick={() => void saveConsent()}
                  className="px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold disabled:opacity-50"
                >
                  Save Signed
                </button>
              </div>
            </div>
            <p className="rounded-lg bg-slate-50 border border-[#e2e6ec] p-2.5 text-[11px] text-slate-600 leading-relaxed">
              {CONSENT_TEMPLATES[consentIdx]?.content}
            </p>
            {consents.length > 0 && (
              <div className="space-y-1.5">
                {consents.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#e2e6ec] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-slate-800">{c.title}</span>
                      <span className="text-slate-500"> · Signed by {c.signedBy}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => printConsent(c)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50"
                    >
                      <Printer className="h-3 w-3" /> Print
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
