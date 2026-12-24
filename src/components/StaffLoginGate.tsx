import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Droplets,
  Eye,
  EyeOff,
  Lock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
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

function ToothIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7 3C4.8 3 3.5 4.8 3.5 7.2c0 2.5.9 4.2 1.6 6.8.6 2.2 1.2 5.5 2.6 6 .9.3 1.6-.6 2.1-2.2.4-1.3 1-2.3 2.2-2.3s1.8 1 2.2 2.3c.5 1.6 1.2 2.5 2.1 2.2 1.4-.5 2-3.8 2.6-6 .7-2.6 1.6-4.3 1.6-6.8C20.5 4.8 19.2 3 17 3c-1.8 0-3 .9-5 .9S8.8 3 7 3Z" />
    </svg>
  );
}

function getInitials(name: string): string {
  const cleaned = name.replace(/^Dr\.?\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function roleLabel(staff: StaffProfile): string {
  if (staff.role === 'super_admin') return 'Super Admin';
  if (staff.role === 'receptionist') return 'Reception Desk';
  return staff.department === 'dental' ? 'Dental Specialist' : 'Skin Specialist';
}

function DoctorRoundAvatar({
  staff,
  sizeClass = 'w-20 h-20',
  textSizeClass = 'text-xl',
}: {
  staff: StaffProfile;
  sizeClass?: string;
  textSizeClass?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = staff.photoUrl || `/doctors/${staff.code}.jpg`;
  const isDental = staff.department === 'dental';
  const ringClass = isDental
    ? 'ring-3 ring-indigo-500/80 bg-gradient-to-br from-indigo-600 to-[#28328c]'
    : 'ring-3 ring-teal-500/80 bg-gradient-to-br from-teal-500 to-cyan-700';

  return (
    <div className={`relative inline-flex shrink-0 ${sizeClass}`}>
      {!imgFailed ? (
        <img
          src={src}
          alt={staff.name}
          onError={() => setImgFailed(true)}
          className={`${sizeClass} rounded-full object-cover ${ringClass} shadow-md`}
        />
      ) : (
        <div
          className={`${sizeClass} rounded-full ${ringClass} text-white flex items-center justify-center font-extrabold ${textSizeClass} shadow-md`}
        >
          {getInitials(staff.name)}
        </div>
      )}
      <span
        className={`absolute -bottom-0.5 -right-0.5 w-7 h-7 rounded-full border-2 border-white flex items-center justify-center shadow-sm ${
          isDental ? 'bg-indigo-600 text-white' : 'bg-teal-600 text-white'
        }`}
        title={isDental ? 'Dental Department' : 'Skin Department'}
      >
        {isDental ? <ToothIcon className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
      </span>
    </div>
  );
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
  const doctorProfiles = useMemo(
    () => activeProfiles.filter((s) => s.role === 'doctor'),
    [activeProfiles],
  );
  const otherProfiles = useMemo(
    () => activeProfiles.filter((s) => s.role !== 'doctor'),
    [activeProfiles],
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
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-100 via-[#eef6fb] to-teal-50/60 flex flex-col">
      {/* Top Bar */}
      <header className="bg-white/95 backdrop-blur border-b border-[#e2e6ec] px-4 sm:px-8 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <ClinicLogo size={38} />
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-extrabold text-[#28328c] leading-tight truncate">
              Chaudhari Skin &amp; Dental Care Multispeciality Clinic
            </div>
            <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
              <MapPin className="w-3 h-3 text-teal-600 shrink-0" />
              {clinicLocation || 'Khamgaon, Maharashtra'}
            </div>
          </div>
        </div>
        <a
          href="/book"
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-lg border border-[#199fd9] text-[#199fd9] hover:bg-[#e8f6fd] text-[11px] sm:text-xs font-bold shrink-0"
        >
          <Calendar className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Patient Booking Page</span>
          <span className="sm:hidden">Book</span>
        </a>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-start sm:justify-center p-3 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] gap-3.5 sm:gap-5">
        {/* Big Clinic Banner */}
        <div className="w-full max-w-5xl rounded-2xl bg-gradient-to-r from-[#1f2978] via-[#28328c] to-[#0f6c8a] text-white px-4 py-4 sm:px-8 sm:py-7 shadow-lg relative overflow-hidden">
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 sm:gap-5">
            <div className="space-y-1.5 sm:space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/25 px-2.5 py-0.5 sm:px-3 sm:py-1 text-[10px] sm:text-[11px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#5ccbf7]" />
                Staff Portal · Khamgaon
              </div>
              <h1 className="text-[22px] sm:text-4xl font-black tracking-tight leading-snug sm:leading-tight">
                Chaudhari Skin and Dental Care
                <span className="block text-sm sm:text-2xl font-bold text-[#7dd3fc] mt-0.5">
                  Multispeciality Clinic, Khamgaon
                </span>
              </h1>
            </div>

            {/* Skin & Dental Related Icons Showcase */}
            <div className="grid grid-cols-2 gap-2 sm:gap-3 shrink-0">
              <div className="rounded-xl bg-white/10 border border-white/20 px-2.5 py-2 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-3 backdrop-blur-xs">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-teal-400/25 border border-teal-300/40 flex items-center justify-center text-teal-200 shrink-0">
                  <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-extrabold text-white flex items-center gap-1">
                    Skin Care
                    <Droplets className="w-3 h-3 text-teal-200 hidden sm:inline" />
                    <Sun className="w-3 h-3 text-amber-200 hidden sm:inline" />
                  </div>
                  <div className="text-[10px] text-white/80 truncate">Dermatology</div>
                </div>
              </div>

              <div className="rounded-xl bg-white/10 border border-white/20 px-2.5 py-2 sm:px-4 sm:py-3 flex items-center gap-2 sm:gap-3 backdrop-blur-xs">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-sky-400/25 border border-sky-300/40 flex items-center justify-center text-sky-200 shrink-0">
                  <ToothIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] sm:text-xs font-extrabold text-white">Dental Care</div>
                  <div className="text-[10px] text-white/80 truncate">Implants &amp; RCT</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Sign-In Card */}
        <div className="w-full max-w-5xl bg-white rounded-2xl border border-[#e2e6ec] shadow-sm p-4 sm:p-8">
          {!selectedStaff ? (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-xl font-extrabold text-slate-900">
                    Select Doctor or Staff to Sign In
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tap your photo card and enter your PIN to open your clinic desk.
                  </p>
                </div>
              </div>

              {activeProfiles.length === 0 ? (
                <div className="rounded-xl border border-[#e2e6ec] bg-slate-50 p-6 text-xs text-slate-500 text-center">
                  No active staff profiles found.
                </div>
              ) : (
                <>
                  {/* Doctors with Round Photos */}
                  {doctorProfiles.length > 0 && (
                    <div className="space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Doctors
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                        {doctorProfiles.map((doc) => {
                          const isDental = doc.department === 'dental';
                          return (
                            <button
                              key={doc.code}
                              type="button"
                              onClick={() => {
                                setSelectedCode(doc.code);
                                setPin('');
                                setError('');
                              }}
                              className={`group rounded-2xl border p-3.5 sm:p-5 flex flex-row sm:flex-col items-center text-left sm:text-center gap-3.5 sm:gap-3 transition-all cursor-pointer active:scale-[0.99] ${
                                isDental
                                  ? 'border-indigo-100 bg-indigo-50/30 hover:border-indigo-400 hover:bg-indigo-50/70 hover:shadow-md'
                                  : 'border-teal-100 bg-teal-50/30 hover:border-teal-400 hover:bg-teal-50/70 hover:shadow-md'
                              }`}
                            >
                              <DoctorRoundAvatar
                                staff={doc}
                                sizeClass="w-16 h-16 sm:w-24 sm:h-24"
                                textSizeClass="text-lg sm:text-2xl"
                              />
                              <div className="flex-1 min-w-0 flex flex-col sm:items-center gap-1">
                                <div className="text-sm font-extrabold text-slate-900 truncate w-full">
                                  {doc.name}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate w-full">
                                  {doc.credentials}
                                </div>
                                <span
                                  className={`mt-1 inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-0.5 sm:px-3 sm:py-1 text-[10px] font-bold border ${
                                    isDental
                                      ? 'bg-indigo-100/80 text-indigo-800 border-indigo-200'
                                      : 'bg-teal-100/80 text-teal-800 border-teal-200'
                                  }`}
                                >
                                  {isDental ? (
                                    <ToothIcon className="w-3 h-3" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  {roleLabel(doc)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Reception & Super Admin */}
                  {otherProfiles.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100">
                      <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Reception &amp; Administration
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {otherProfiles.map((staff) => (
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
                              <div className="w-11 h-11 rounded-full bg-slate-100 text-[#28328c] flex items-center justify-center shrink-0">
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
                            <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-bold text-slate-700">
                              {roleLabel(staff)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="max-w-md mx-auto space-y-5 py-2">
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

              <div className="flex items-center gap-4 rounded-2xl bg-slate-50 border border-[#e2e6ec] p-4">
                {selectedStaff.role === 'doctor' ? (
                  <DoctorRoundAvatar staff={selectedStaff} sizeClass="w-16 h-16" textSizeClass="text-lg" />
                ) : (
                  <div className="w-14 h-14 rounded-full bg-[#28328c] text-white flex items-center justify-center shrink-0">
                    <RoleIcon staff={selectedStaff} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-base font-extrabold text-slate-900 truncate">
                    {selectedStaff.name}
                  </div>
                  <div className="text-xs text-slate-500">{roleLabel(selectedStaff)}</div>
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
      </main>
    </div>
  );
}
