import { useState } from 'react';
import { AlertCircle, CheckCircle2, Pill, Plus, Sparkles, Trash2, X } from 'lucide-react';
import type { PrescriptionItem, ProcedureItem } from '../db/schema.ts';
import type { ClinicalTemplate, Department } from '../types/clinic.ts';
import { formatInr } from '../utils/clinicLogic.ts';

interface CustomTemplateModalProps {
  open: boolean;
  onClose: () => void;
  department: Department;
  doctorCode: string;
  existingTemplates: ClinicalTemplate[];
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onTemplateCreated: (tpl: ClinicalTemplate) => void;
  onTemplateDeleted: (id: number) => void;
}

const FREQ_PRESETS = ['1-0-1', '1-0-0', '0-0-1', '1-1-1', 'SOS'];
const DURATION_PRESETS = ['5 days', '7 days', '15 days', '1 month'];

export function CustomTemplateModal({
  open,
  onClose,
  department,
  doctorCode,
  existingTemplates,
  staffFetch,
  onTemplateCreated,
  onTemplateDeleted,
}: CustomTemplateModalProps) {
  const [title, setTitle] = useState('');
  const [advice, setAdvice] = useState('');
  const [procedures, setProcedures] = useState<Array<{ name: string; fee: string }>>([]);
  const [meds, setMeds] = useState<PrescriptionItem[]>([
    {
      medicine: '',
      dosage: '',
      frequency: '1-0-1',
      duration: '7 days',
      instructions: 'After food',
    },
  ]);

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!open) return null;

  const customDxTemplates = existingTemplates.filter(
    (t) =>
      t.department === department &&
      t.category === 'diagnosis' &&
      ((t.payload?.items?.length ?? 0) > 0 || (t.payload?.procedures?.length ?? 0) > 0),
  );

  const handleSave = async () => {
    setError('');
    setSuccess('');
    if (!title.trim()) {
      setError('Please enter a diagnosis name for this template.');
      return;
    }

    const cleanMeds = meds
      .filter((m) => m.medicine.trim())
      .map((m) => ({
        medicine: m.medicine.trim(),
        dosage: m.dosage.trim(),
        frequency: m.frequency.trim() || '1-0-1',
        duration: m.duration.trim() || '7 days',
        instructions: m.instructions.trim(),
      }));

    const cleanProcs: ProcedureItem[] = procedures
      .filter((p) => p.name.trim())
      .map((p) => ({
        name: p.name.trim(),
        fee: Math.max(0, Math.round(Number(p.fee) || 0)),
      }));

    if (cleanMeds.length === 0 && cleanProcs.length === 0) {
      setError('Add at least one medication or treatment/procedure to this template.');
      return;
    }

    setSaving(true);
    try {
      const res = await staffFetch('/api/templates', {
        method: 'POST',
        body: JSON.stringify({
          department,
          category: 'diagnosis',
          title: title.trim(),
          payload: {
            items: cleanMeds,
            procedures: cleanProcs,
            advice: advice.trim(),
            doctorCode,
          },
          defaultFee: cleanProcs.reduce((sum, p) => sum + p.fee, 0),
        }),
      });
      const data = (await res.json()) as { template?: ClinicalTemplate; error?: string };
      if (!res.ok || !data.template) {
        throw new Error(data.error || 'Failed to save template');
      }

      onTemplateCreated(data.template);
      setSuccess(`Saved "${data.template.title}" template!`);
      setTitle('');
      setAdvice('');
      setProcedures([]);
      setMeds([
        {
          medicine: '',
          dosage: '',
          frequency: '1-0-1',
          duration: '7 days',
          instructions: 'After food',
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save template');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    setError('');
    setDeletingId(id);
    try {
      const res = await staffFetch(`/api/templates/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to delete template');
      }
      onTemplateDeleted(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete template');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Custom Diagnosis, Treatment &amp; Rx Template Generator
              </h2>
              <p className="text-xs text-slate-500">
                Set your own medications &amp; treatments for any diagnosis — clicking the diagnosis chip will auto-fill them.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {/* Diagnosis Title */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Diagnosis Name *
            </label>
            <input
              type="text"
              placeholder="e.g. Acne Vulgaris (Grade 2), Melasma, Acute Pulpitis..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>

          {/* Preset Medications */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                <Pill className="h-3.5 w-3.5 text-teal-600" />
                Preset Medications (Rx)
              </span>
              <button
                type="button"
                onClick={() =>
                  setMeds((prev) => [
                    ...prev,
                    {
                      medicine: '',
                      dosage: '',
                      frequency: '1-0-1',
                      duration: '7 days',
                      instructions: 'After food',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Medicine
              </button>
            </div>

            <div className="space-y-3">
              {meds.map((med, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 space-y-2"
                >
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Medicine name (e.g. Tab Doxycycline 100mg)"
                      value={med.medicine}
                      onChange={(e) =>
                        setMeds((prev) =>
                          prev.map((m, i) => (i === idx ? { ...m, medicine: e.target.value } : m)),
                        )
                      }
                      className="col-span-7 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      placeholder="Dosage / Qty"
                      value={med.dosage}
                      onChange={(e) =>
                        setMeds((prev) =>
                          prev.map((m, i) => (i === idx ? { ...m, dosage: e.target.value } : m)),
                        )
                      }
                      className="col-span-4 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMeds((prev) =>
                          prev.length > 1
                            ? prev.filter((_, i) => i !== idx)
                            : [
                                {
                                  medicine: '',
                                  dosage: '',
                                  frequency: '1-0-1',
                                  duration: '7 days',
                                  instructions: 'After food',
                                },
                              ],
                        )
                      }
                      className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Remove medicine"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {FREQ_PRESETS.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() =>
                          setMeds((prev) =>
                            prev.map((m, i) => (i === idx ? { ...m, frequency: f } : m)),
                          )
                        }
                        className={`rounded-md px-2 py-0.5 font-semibold border cursor-pointer ${
                          med.frequency === f
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                    <span className="text-slate-300">|</span>
                    {DURATION_PRESETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setMeds((prev) =>
                            prev.map((m, i) => (i === idx ? { ...m, duration: d } : m)),
                          )
                        }
                        className={`rounded-md px-2 py-0.5 font-semibold border cursor-pointer ${
                          med.duration === d
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                    <input
                      type="text"
                      placeholder="Instructions (e.g. After food)"
                      value={med.instructions}
                      onChange={(e) =>
                        setMeds((prev) =>
                          prev.map((m, i) =>
                            i === idx ? { ...m, instructions: e.target.value } : m,
                          ),
                        )
                      }
                      className="flex-1 min-w-[140px] rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Preset Treatments / Procedures */}
          <div className="rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">
                Preset Treatments / Procedures (Optional)
              </span>
              <button
                type="button"
                onClick={() => setProcedures((prev) => [...prev, { name: '', fee: '' }])}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Treatment
              </button>
            </div>
            {procedures.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                Optional: attach procedures/treatments (e.g. Chemical Peel, RCT) to auto-add when this diagnosis is clicked.
              </p>
            ) : (
              <div className="space-y-2">
                {procedures.map((proc, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      placeholder="Treatment / procedure name"
                      value={proc.name}
                      onChange={(e) =>
                        setProcedures((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p)),
                        )
                      }
                      className="col-span-8 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Fee ₹"
                      value={proc.fee}
                      onChange={(e) =>
                        setProcedures((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, fee: e.target.value } : p)),
                        )
                      }
                      className="col-span-3 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setProcedures((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="col-span-1 flex justify-center p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Default Advice */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              Default Patient Advice (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. Apply sunscreen daily, avoid oily food..."
              value={advice}
              onChange={(e) => setAdvice(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-teal-500 focus:outline-none"
            />
          </div>

          {/* Existing Custom Templates */}
          {customDxTemplates.length > 0 && (
            <div className="border-t border-slate-200 pt-4 space-y-2">
              <h3 className="text-xs font-bold text-slate-800">
                Saved Diagnosis + Rx Templates ({customDxTemplates.length})
              </h3>
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {customDxTemplates.map((tpl) => {
                  const medCount = tpl.payload?.items?.length ?? 0;
                  const procCount = tpl.payload?.procedures?.length ?? 0;
                  const procTotal = (tpl.payload?.procedures ?? []).reduce(
                    (s, p) => s + (p.fee || 0),
                    0,
                  );
                  return (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{tpl.title}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {medCount > 0 && `${medCount} med(s)`}
                          {medCount > 0 && procCount > 0 && ' · '}
                          {procCount > 0 && `${procCount} treatment(s) (${formatInr(procTotal)})`}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={deletingId === tpl.id}
                        onClick={() => void handleDelete(tpl.id)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                        title="Delete template"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Diagnosis Template'}
          </button>
        </div>
      </div>
    </div>
  );
}
