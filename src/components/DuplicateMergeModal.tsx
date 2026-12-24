import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, GitMerge, X } from 'lucide-react';
import type { PatientRecord } from '../types/clinic.ts';
import { normalizePatientName, normalizePhoneDigits } from '../utils/clinicLogic.ts';

interface DuplicateMergeModalProps {
  open: boolean;
  onClose: () => void;
  patients: PatientRecord[];
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onMerged?: () => void;
}

interface DuplicateGroup {
  key: string;
  reason: string;
  members: PatientRecord[];
}

export function DuplicateMergeModal({
  open,
  onClose,
  patients,
  staffFetch,
  onMerged,
}: DuplicateMergeModalProps) {
  const [selectedPrimaryByGroup, setSelectedPrimaryByGroup] = useState<Record<string, number>>({});
  const [mergingKey, setMergingKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const duplicateGroups = useMemo<DuplicateGroup[]>(() => {
    const byPhoneName = new Map<string, PatientRecord[]>();
    const byPhoneOnly = new Map<string, PatientRecord[]>();

    for (const p of patients) {
      const phone = normalizePhoneDigits(p.phone);
      const name = normalizePatientName(p.fullName);
      if (phone.length >= 6 && name) {
        const k = `pn:${phone}:${name}`;
        const list = byPhoneName.get(k) ?? [];
        list.push(p);
        byPhoneName.set(k, list);
      } else if (phone.length >= 10) {
        const k = `p:${phone}`;
        const list = byPhoneOnly.get(k) ?? [];
        list.push(p);
        byPhoneOnly.set(k, list);
      }
    }

    const groups: DuplicateGroup[] = [];
    const seenIds = new Set<number>();

    for (const [k, members] of byPhoneName.entries()) {
      if (members.length > 1) {
        members.forEach((m) => seenIds.add(m.id));
        groups.push({
          key: k,
          reason: `Same phone (${members[0].phone}) & name`,
          members: [...members].sort((a, b) => a.id - b.id),
        });
      }
    }

    for (const [k, members] of byPhoneOnly.entries()) {
      const ungrouped = members.filter((m) => !seenIds.has(m.id));
      if (ungrouped.length > 1) {
        groups.push({
          key: k,
          reason: `Same phone (${ungrouped[0].phone})`,
          members: [...ungrouped].sort((a, b) => a.id - b.id),
        });
      }
    }

    return groups;
  }, [patients]);

  if (!open) return null;

  const handleMergeGroup = async (group: DuplicateGroup) => {
    const primaryId = selectedPrimaryByGroup[group.key] ?? group.members[0]?.id;
    if (!primaryId) return;
    const duplicates = group.members.filter((m) => m.id !== primaryId);
    if (duplicates.length === 0) return;

    setMergingKey(group.key);
    setError('');
    setSuccess('');
    try {
      for (const dup of duplicates) {
        const res = await staffFetch('/api/patients/merge', {
          method: 'POST',
          body: JSON.stringify({ primaryId, duplicateId: dup.id }),
        });
        const data = (await res.json()) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Failed to merge ${dup.uhid}`);
        }
      }
      const primary = group.members.find((m) => m.id === primaryId);
      setSuccess(
        `Merged ${duplicates.length} duplicate(s) into ${primary?.fullName ?? 'primary'} (${primary?.uhid ?? ''}). All visits, Rx & bills preserved.`,
      );
      onMerged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Merge failed');
    } finally {
      setMergingKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-600 text-white">
              <GitMerge className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Duplicate Patient Auto-Merge
              </h2>
              <p className="text-xs text-slate-500">
                Safely combine duplicate records without losing any visits, prescriptions, bills, or photos.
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

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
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

          {duplicateGroups.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
              <div className="text-sm font-bold text-slate-900">No Duplicate Patients Found</div>
              <p className="text-xs text-slate-500">
                All {patients.length} patient records have unique phone &amp; name combinations.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-xs font-semibold text-slate-600">
                Found {duplicateGroups.length} potential duplicate group{duplicateGroups.length === 1 ? '' : 's'}. Select which UHID to keep as primary:
              </div>
              {duplicateGroups.map((group) => {
                const chosenPrimaryId =
                  selectedPrimaryByGroup[group.key] ?? group.members[0]?.id;
                return (
                  <div
                    key={group.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-amber-800 bg-amber-100 px-2.5 py-1 rounded-full">
                        {group.reason} · {group.members.length} records
                      </span>
                      <button
                        type="button"
                        disabled={mergingKey === group.key}
                        onClick={() => void handleMergeGroup(group)}
                        className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        <GitMerge className="w-3.5 h-3.5" />
                        {mergingKey === group.key ? 'Merging...' : 'Merge into Primary'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {group.members.map((m) => {
                        const isPrimary = m.id === chosenPrimaryId;
                        return (
                          <label
                            key={m.id}
                            className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs cursor-pointer transition ${
                              isPrimary
                                ? 'border-teal-500 bg-teal-50/70'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`primary-${group.key}`}
                              checked={isPrimary}
                              onChange={() =>
                                setSelectedPrimaryByGroup((prev) => ({
                                  ...prev,
                                  [group.key]: m.id,
                                }))
                              }
                              className="mt-0.5 text-teal-600 focus:ring-teal-500"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {m.fullName}{' '}
                                <span className="font-mono-tabular text-[11px] text-teal-700">
                                  ({m.uhid})
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {m.age}y/{m.gender} · {m.phone || 'No phone'} · {m.city}
                              </div>
                              {isPrimary && (
                                <span className="inline-block mt-1 text-[10px] font-bold text-teal-700">
                                  Primary (Keep)
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
