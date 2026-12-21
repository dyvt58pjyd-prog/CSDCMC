import { useState } from 'react';
import {
  Building2,
  Check,
  Clock,
  MapPin,
  Pencil,
  Phone,
  Plane,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { ClinicProfileRecord } from '../types/clinic.ts';

interface ClinicProfilesModalProps {
  profiles: ClinicProfileRecord[];
  activeProfileId: number | null;
  onSelect: (profile: ClinicProfileRecord) => void;
  onClose: () => void;
  onSaved: (profiles: ClinicProfileRecord[], selectId?: number) => void;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const EMPTY_FORM = {
  name: '',
  tagline: 'Visiting Consultation Clinic',
  city: '',
  address: '',
  phone: '',
  email: '',
  timings: '10:00 AM - 2:00 PM | 5:00 PM - 8:00 PM',
  defaultFee: 400,
  upiId: '',
  footerNote: '',
};

export function ClinicProfilesModal({
  profiles,
  activeProfileId,
  onSelect,
  onClose,
  onSaved,
  staffFetch,
}: ClinicProfilesModalProps) {
  const [editingId, setEditingId] = useState<number | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startNew = () => {
    setError('');
    setForm(EMPTY_FORM);
    setEditingId('new');
  };

  const startEdit = (p: ClinicProfileRecord) => {
    setError('');
    setForm({
      name: p.name,
      tagline: p.tagline,
      city: p.city,
      address: p.address,
      phone: p.phone,
      email: p.email,
      timings: p.timings,
      defaultFee: p.defaultFee,
      upiId: p.upiId,
      footerNote: p.footerNote,
    });
    setEditingId(p.id);
  };

  const refreshAndNotify = async (selectId?: number) => {
    const res = await staffFetch('/api/clinic-profiles');
    if (res.ok) {
      const data = (await res.json()) as { profiles: ClinicProfileRecord[] };
      onSaved(data.profiles ?? [], selectId);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.city.trim()) {
      setError('Clinic name and city are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const isNew = editingId === 'new';
      const url = isNew ? '/api/clinic-profiles' : `/api/clinic-profiles/${editingId}`;
      const res = await staffFetch(url, {
        method: isNew ? 'POST' : 'PATCH',
        body: JSON.stringify(form),
      });
      const data = (await res.json()) as { profile?: ClinicProfileRecord; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save clinic profile');
      await refreshAndNotify(isNew ? data.profile?.id : undefined);
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: ClinicProfileRecord) => {
    if (p.isDefault) return;
    if (!window.confirm(`Delete visiting profile "${p.name} (${p.city})"?`)) return;
    setSaving(true);
    setError('');
    try {
      const res = await staffFetch(`/api/clinic-profiles/${p.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not delete profile');
      await refreshAndNotify();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5 backdrop-blur-[2px]">
      <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl border border-[#e2e6ec] overflow-hidden max-h-[92dvh] flex flex-col">
        {/* Practo-style Indigo header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#28328c] text-white">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-white/15 flex items-center justify-center">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Clinic Profiles & Visiting Cities</h2>
              <p className="text-xs text-white/75">
                Switch active location for prescriptions, bills, timings & WhatsApp messages
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-white/15 flex items-center justify-center transition-colors"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {editingId !== null ? (
            <form onSubmit={handleSave} className="space-y-3 bg-slate-50 p-4 rounded-xl border border-[#e2e6ec]">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800">
                  {editingId === 'new' ? 'New Visiting Clinic Profile' : 'Edit Clinic Profile'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Clinic Name *</span>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Chaudhari Clinic — Pune Camp"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">City *</span>
                  <input
                    required
                    value={form.city}
                    onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                    placeholder="e.g. Pune / Nagpur / Akola"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">Address</span>
                  <input
                    value={form.address}
                    onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Full clinic / hospital address for prescriptions & bills"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Phone / Reception</span>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="+91 98XXXXXXXX"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Consultation Fee (₹)</span>
                  <input
                    type="number"
                    min={0}
                    value={form.defaultFee}
                    onChange={(e) => setForm((f) => ({ ...f, defaultFee: Number(e.target.value) || 0 }))}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">OPD Timings</span>
                  <input
                    value={form.timings}
                    onChange={(e) => setForm((f) => ({ ...f, timings: e.target.value }))}
                    placeholder="e.g. Saturday 10:00 AM - 4:00 PM"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">UPI ID (Optional)</span>
                  <input
                    value={form.upiId}
                    onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))}
                    placeholder="clinic@upi"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-semibold text-slate-600">Tagline</span>
                  <input
                    value={form.tagline}
                    onChange={(e) => setForm((f) => ({ ...f, tagline: e.target.value }))}
                    placeholder="Visiting Dermatologist & Dental Care"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-[11px] font-semibold text-slate-600">Rx / Bill Footer Note</span>
                  <input
                    value={form.footerNote}
                    onChange={(e) => setForm((f) => ({ ...f, footerNote: e.target.value }))}
                    placeholder="e.g. Next visit in Pune: 1st Saturday of next month"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editingId === 'new' ? 'Create Visiting Profile' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={startNew}
              className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#199fd9]/50 bg-[#e8f6fd]/60 hover:bg-[#e8f6fd] text-[#1289be] py-3 text-sm font-bold transition-colors"
            >
              <Plus className="h-4 w-4" />
              Add Visiting City Profile (e.g., Akola, Nagpur, Pune)
            </button>
          )}

          <div className="space-y-2.5">
            {profiles.map((p) => {
              const isActive = p.id === activeProfileId || (activeProfileId === null && p.isDefault);
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-4 transition-all ${
                    isActive
                      ? 'border-[#199fd9] bg-[#e8f6fd]/50 ring-1 ring-[#199fd9]/30'
                      : 'border-[#e2e6ec] bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm">{p.name}</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            p.profileType === 'primary'
                              ? 'bg-[#28328c]/10 text-[#28328c]'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.profileType === 'primary' ? (
                            <Building2 className="h-3 w-3" />
                          ) : (
                            <Plane className="h-3 w-3" />
                          )}
                          {p.profileType === 'primary' ? 'Primary' : 'Visiting'}
                        </span>
                        {isActive && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-bold">
                            <Check className="h-3 w-3" /> Active
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-[#199fd9]" />
                          {p.city}{p.address ? ` — ${p.address}` : ''}
                        </span>
                        {p.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {p.phone}
                          </span>
                        )}
                        {p.timings && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3 text-slate-400" />
                            {p.timings}
                          </span>
                        )}
                        <span className="font-mono-tabular font-semibold text-slate-700">
                          Fee: ₹{p.defaultFee}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(p);
                            onClose();
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold"
                        >
                          Switch Here
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(p)}
                        className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600"
                        title="Edit profile"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {!p.isDefault && (
                        <button
                          type="button"
                          onClick={() => handleDelete(p)}
                          className="p-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600"
                          title="Delete visiting profile"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
