import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Eye,
  EyeOff,
  FileText,
  Lock,
  ShieldCheck,
  Stethoscope,
  UserCog,
  Users,
} from 'lucide-react';
import { unlockClinicAudio } from '../services/clinicAudio.ts';
import type { StaffProfile } from '../types/clinic.ts';
import { ClinicLogo } from './ClinicLogo.tsx';

interface StaffLoginGateProps {
  staffProfiles: StaffProfile[];
  onVerifyPin: (code: string, pin: string) => Promise<void>;
  onNeonAuthExchange: (jwtToken: string) => Promise<void>;
  clinicLocation: string;
  currentPath?: string;
  onNavigate?: (path: string, replace?: boolean) => void;
}

function roleLabel(staff: StaffProfile): string {
  if (staff.role === 'super_admin') return 'Super Admin';
  if (staff.role === 'receptionist') return 'Reception Desk';
  return staff.department === 'dental' ? 'Dental Specialist' : 'Skin Specialist';
}

function roleBadgeClass(staff: StaffProfile): string {
  if (staff.role === 'super_admin') return 'bg-slate-100 text-slate-700 border-slate-200';
  if (staff.role === 'receptionist') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (staff.department === 'dental') return 'bg-indigo-50 text-[#28328c] border-indigo-200';
  return 'bg-[#e8f6fd] text-[#0c5d82] border-[#bae6fd]';
}

function RoleIcon({ staff }: { staff: StaffProfile }) {
  if (staff.role === 'super_admin') return <UserCog className="w-4 h-4" />;
  if (staff.role === 'receptionist') return <Users className="w-4 h-4" />;
  return <Stethoscope className="w-4 h-4" />;
}

export function StaffLoginGate({
  staffProfiles,
  onVerifyPin,
  clinicLocation,
}: StaffLoginGateProps) {
  const activeProfiles = useMemo(
    () => staffProfiles.filter((s) => s.isActive),
    [staffProfiles],
  );
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const selectedStaff = useMemo(
    () => activeProfiles.find((s) => s.code === selectedCode) ?? null,
    [activeProfiles, selectedCode],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;
    if (!pin.trim()) {
      setError('Please enter your PIN.');
      return;
    }
    unlockClinicAudio();
    setSubmitting(true);
    setError('');
    try {
      await onVerifyPin(selectedStaff.code, pin.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid PIN. Please try again.');
      setPin('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#f0f2f5] flex flex-col">
      {/* Clean Practo Top Strip */}
      <header className="bg-white border-b border-[#e2e6ec] px-4 sm:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <ClinicLogo size={34} />
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-extrabold text-[#28328c] leading-tight truncate">
              Chaudhari Skin &amp; Dental Care Clinic
            </div>
            <div className="text-[11px] text-slate-500 truncate">{clinicLocation}</div>
          </div>
        </div>
        <a
          href="/book"
          className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#199fd9] text-[#199fd9] hover:bg-[#e8f6fd] text-xs font-bold"
        >
          <Calendar className="w-3.5 h-3.5" />
          Patient Booking Page
        </a>
      </header>

      {/* Centered Two-Column Practo Login Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-4xl bg-white rounded-2xl border border-[#e2e6ec] shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-12">
          {/* Left Branding Panel (Desktop) */}
          <div className="hidden md:flex md:col-span-5 bg-[#28328c] text-white p-8 flex-col justify-between">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/20 px-3 py-1 text-[10px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5 text-[#5ccbf7]" />
                Secure Staff Portal
              </div>
              <h1 className="text-2xl font-extrabold leading-snug tracking-tight">
                Multispeciality Clinic Management ERP
              </h1>
              <p className="text-xs text-white/80 leading-relaxed">
                Fast, reliable daily workflow for Dermatology, Dental Care, Reception, and Admin.
              </p>
            </div>

            <div className="space-y-3 text-xs text-white/90 pt-6 border-t border-white/15">
              <div className="flex items-start gap-2.5">
                <Stethoscope className="w-4 h-4 text-[#5ccbf7] shrink-0 mt-0.5" />
                <span>Department-isolated EMR, Odontogram &amp; Before/After photos</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-[#5ccbf7] shrink-0 mt-0.5" />
                <span>Smart OPD Queue, Appointment Calendar &amp; TV Token Display</span>
              </div>
              <div className="flex items-start gap-2.5">
                <FileText className="w-4 h-4 text-[#5ccbf7] shrink-0 mt-0.5" />
                <span>Professional Rx &amp; Receipts with instant WhatsApp sharing</span>
              </div>
            </div>
          </div>

          {/* Right Sign-In Form */}
          <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
            {!selectedStaff ? (
              <div className="space-y-5">
                <div>
                  <h2 className="text-xl font-extrabold text-slate-900">Sign In</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Select your profile to access your clinic desk. You will stay signed in until you click Logout.
                  </p>
                </div>

                {activeProfiles.length === 0 ? (
                  <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-5 text-xs text-slate-500 text-center">
                    No active staff profiles found.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {activeProfiles.map((staff) => (
                      <button
                        key={staff.code}
                        type="button"
                        onClick={() => {
                          setSelectedCode(staff.code);
                          setPin('');
                          setError('');
                        }}
                        className="w-full text-left rounded-xl border border-[#e2e6ec] hover:border-[#199fd9] hover:bg-[#f7fcff] p-3.5 flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-lg bg-[#e8f6fd] text-[#28328c] flex items-center justify-center shrink-0">
                            <RoleIcon staff={staff} />
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {staff.name}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {staff.credentials}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${roleBadgeClass(staff)}`}
                        >
                          {roleLabel(staff)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCode('');
                    setPin('');
                    setError('');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#199fd9] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Change Profile
                </button>

                <div className="flex items-center gap-3 rounded-xl bg-slate-50 border border-[#e2e6ec] p-3.5">
                  <div className="w-10 h-10 rounded-lg bg-[#28328c] text-white flex items-center justify-center shrink-0">
                    <RoleIcon staff={selectedStaff} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {selectedStaff.name}
                    </div>
                    <div className="text-[11px] text-slate-500">{roleLabel(selectedStaff)}</div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="staff-pin-input"
                    className="block text-xs font-bold text-slate-700 mb-1.5"
                  >
                    Enter Staff PIN
                  </label>
                  <div className="relative">
                    <input
                      id="staff-pin-input"
                      type={showPin ? 'text' : 'password'}
                      inputMode="numeric"
                      autoFocus
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
                        setError('');
                      }}
                      placeholder="••••"
                      className="w-full min-h-[48px] rounded-lg border border-slate-300 bg-white px-4 pr-11 text-lg font-mono-tabular tracking-[0.25em] focus:border-[#199fd9] focus:outline-none focus:ring-2 focus:ring-[#199fd9]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((s) => !s)}
                      aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || !pin.trim()}
                  className="w-full min-h-[48px] rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  {submitting ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
