import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Delete,
  KeyRound,
  Lock,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCog,
  Users,
} from 'lucide-react';
import clinicHeroImg from '../assets/images/clinic_lounge_hero_1797530315077.jpg';
import { neonAuthClient } from '../services/neonClient.ts';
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

type DeptFilter = 'all' | 'skin' | 'dental' | 'ops';

function getInitials(name: string): string {
  const cleaned = name
    .replace(/^Dr\.\s*/i, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function getDeptBadgeColors(dept: StaffProfile['department']): {
  avatar: string;
  hover: string;
  accentText: string;
  sectionLabel: string;
} {
  if (dept === 'skin') {
    return {
      avatar: 'bg-teal-700 text-white',
      hover: 'hover:border-teal-400 hover:bg-teal-50/60',
      accentText: 'text-teal-700',
      sectionLabel: 'Dermatology & Skin',
    };
  }
  if (dept === 'dental') {
    return {
      avatar: 'bg-indigo-700 text-white',
      hover: 'hover:border-indigo-400 hover:bg-indigo-50/60',
      accentText: 'text-indigo-700',
      sectionLabel: 'Dental & Oral Care',
    };
  }
  return {
    avatar: 'bg-slate-900 text-white',
    hover: 'hover:border-slate-400 hover:bg-slate-100/70',
    accentText: 'text-slate-700',
    sectionLabel: 'Clinic Operations',
  };
}

export function StaffLoginGate({
  staffProfiles,
  onVerifyPin,
  onNeonAuthExchange,
  clinicLocation,
  currentPath = '/login',
  onNavigate,
}: StaffLoginGateProps) {
  const [deptFilter, setDeptFilter] = useState<DeptFilter>('all');
  const [selectedProfile, setSelectedProfile] = useState<StaffProfile | null>(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [heroImgError, setHeroImgError] = useState(false);

  // Collapsible helpers so main canvas remains uncluttered
  const [showDemoPins, setShowDemoPins] = useState(false);
  const [showCloudLogin, setShowCloudLogin] = useState(false);
  const [cloudMode, setCloudMode] = useState<'signin' | 'signup'>('signin');
  const [cloudEmail, setCloudEmail] = useState('');
  const [cloudPassword, setCloudPassword] = useState('');
  const [cloudName, setCloudName] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState('');

  const activeProfiles = useMemo(
    () => staffProfiles.filter((s) => s.isActive),
    [staffProfiles],
  );

  // Keep selected profile synced with /login and /login/pin?desk=<code> on Back/Forward
  useEffect(() => {
    const [, query = ''] = currentPath.split('?');
    const deskCode = new URLSearchParams(query).get('desk');
    if (currentPath.startsWith('/login/pin') && deskCode) {
      const matched = activeProfiles.find((p) => p.code === deskCode) ?? null;
      if (matched && selectedProfile?.code !== matched.code) {
        setSelectedProfile(matched);
        setPin('');
        setError('');
      }
    } else if (selectedProfile && !currentPath.startsWith('/login/pin')) {
      setSelectedProfile(null);
      setPin('');
      setError('');
    }
  }, [currentPath, activeProfiles, selectedProfile]);

  const visibleProfiles = useMemo(() => {
    if (deptFilter === 'skin') return activeProfiles.filter((s) => s.department === 'skin');
    if (deptFilter === 'dental') return activeProfiles.filter((s) => s.department === 'dental');
    if (deptFilter === 'ops') {
      return activeProfiles.filter(
        (s) => s.department === 'reception' || s.department === 'admin',
      );
    }
    return activeProfiles;
  }, [activeProfiles, deptFilter]);

  const selectProfile = (profile: StaffProfile) => {
    unlockClinicAudio();
    setSelectedProfile(profile);
    setPin('');
    setError('');
    onNavigate?.(`/login/pin?desk=${encodeURIComponent(profile.code)}`);
  };

  const clearSelectedProfile = () => {
    setSelectedProfile(null);
    setPin('');
    setError('');
    onNavigate?.('/login');
  };

  const submitPin = async (code: string, candidatePin: string) => {
    if (candidatePin.length < 4 || verifying) return;
    unlockClinicAudio();
    setVerifying(true);
    setError('');
    try {
      await onVerifyPin(code, candidatePin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect PIN');
      setPin('');
      setShake(true);
      setTimeout(() => setShake(false), 360);
    } finally {
      setVerifying(false);
    }
  };

  const handleDigit = (digit: string) => {
    if (!selectedProfile || verifying) return;
    if (pin.length >= 6) return;
    unlockClinicAudio();
    const next = pin + digit;
    setPin(next);
    setError('');
    if (next.length === 4) {
      void submitPin(selectedProfile.code, next);
    }
  };

  const handleBackspace = () => {
    if (verifying) return;
    setPin((prev) => prev.slice(0, -1));
    setError('');
  };

  useEffect(() => {
    if (!selectedProfile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        e.preventDefault();
        void submitPin(selectedProfile.code, pin);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        clearSelectedProfile();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleCloudAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!neonAuthClient || cloudBusy) return;
    unlockClinicAudio();
    setCloudBusy(true);
    setCloudError('');
    try {
      if (cloudMode === 'signup') {
        const res = await neonAuthClient.signUp.email({
          email: cloudEmail.trim(),
          password: cloudPassword,
          name: cloudName.trim() || 'Clinic Director',
        });
        if (res.error) {
          throw new Error(res.error.message || 'Sign-up failed');
        }
      } else {
        const res = await neonAuthClient.signIn.email({
          email: cloudEmail.trim(),
          password: cloudPassword,
        });
        if (res.error) {
          throw new Error(res.error.message || 'Invalid email or password');
        }
      }

      const tokenRes = await neonAuthClient.token();
      const jwt = tokenRes?.data?.token;
      if (!jwt) {
        throw new Error(tokenRes?.error?.message || 'Unable to mint session token');
      }
      await onNeonAuthExchange(jwt);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Cloud sign-in failed');
    } finally {
      setCloudBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f4f6f8] text-slate-900 flex flex-col justify-between overflow-x-hidden">
      {/* Compact Architectural Top Bar */}
      <header className="bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 h-14 flex items-center sticky top-0 z-20">
        <div className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <ClinicLogo size={32} />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate">
                Chaudhari Skin & Dental Care
              </h1>
              <p className="text-[11px] text-slate-500 truncate">
                {clinicLocation} · Multispeciality Clinical Desk
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowDemoPins((v) => !v)}
              className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Demo PINs</span>
              <span className="sm:hidden">PINs</span>
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible Demo PIN Strip */}
      {showDemoPins && (
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 animate-panel-enter">
          <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span>
              Dr. Rajanikant <strong className="font-mono-tabular text-slate-900">1111</strong> · Dr.
              Shrutika <strong className="font-mono-tabular text-slate-900">2222</strong> · Dr.
              Priyanka <strong className="font-mono-tabular text-slate-900">3333</strong> · Reception{' '}
              <strong className="font-mono-tabular text-slate-900">4444</strong> · Super Admin{' '}
              <strong className="font-mono-tabular text-slate-900">0000</strong>
            </span>
            <button
              type="button"
              onClick={() => setShowDemoPins(false)}
              className="text-slate-500 hover:text-slate-900 font-medium cursor-pointer"
            >
              Hide
            </button>
          </div>
        </div>
      )}

      {/* Main Split Studio */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-8 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-7 items-stretch">
          {/* Left Studio Identity & Architectural Visual Panel */}
          <aside className="lg:col-span-5 flex flex-col gap-4">
            <div className="relative rounded-3xl overflow-hidden border border-slate-200/90 bg-slate-900 shadow-xs flex-1 min-h-[116px] lg:min-h-[340px] flex flex-col justify-end">
              {!heroImgError ? (
                <img
                  src={clinicHeroImg}
                  alt="Chaudhari Skin and Dental Care reception lounge"
                  onError={() => setHeroImgError(true)}
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
              ) : (
                <div
                  className="absolute inset-0 bg-gradient-to-br from-teal-900 via-slate-900 to-indigo-950"
                  aria-hidden="true"
                />
              )}
              <div
                className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/10"
                aria-hidden="true"
              />

              <div className="relative z-10 p-4 sm:p-7 text-white space-y-1.5 sm:space-y-2">
                <p className="text-[11px] font-medium tracking-wide text-teal-200 uppercase">
                  {clinicLocation} · Unified OPD & Billing
                </p>
                <h2 className="text-lg sm:text-2xl font-bold tracking-tight leading-snug text-balance">
                  Two Specialities. One Synchronized Desk.
                </h2>
                <p className="hidden sm:block text-xs text-slate-200/90 leading-relaxed max-w-sm">
                  Dermatology consultations, interactive FDI dental odontogram records, cabin
                  intercom alerts, and instant counter receipts.
                </p>
              </div>
            </div>

            {/* Department Credentials Summary (Desktop) */}
            <div className="hidden lg:grid grid-cols-2 gap-3">
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-800">
                  <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Skin Section</span>
                </div>
                <p className="text-xs font-semibold text-slate-900">Dr. Rajanikant Chaudhari</p>
                <p className="text-[11px] text-slate-500">MBBS, DDV (Mumbai)</p>
              </div>
              <div className="bg-white border border-slate-200/90 rounded-2xl p-4 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-800">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Dental Section</span>
                </div>
                <p className="text-xs font-semibold text-slate-900">
                  Dr. Shrutika · Dr. Priyanka
                </p>
                <p className="text-[11px] text-slate-500">MDS Orthodontics · BDS</p>
              </div>
            </div>

            {/* Optional Collapsible Director Cloud Sign-In (Neon Auth) */}
            {neonAuthClient && (
              <div className="hidden lg:block bg-white border border-slate-200/90 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCloudLogin((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
                    Director Cloud Sign-In
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                      showCloudLogin ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {showCloudLogin && (
                  <form
                    onSubmit={(e) => void handleCloudAuthSubmit(e)}
                    className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-2.5 text-xs animate-panel-enter"
                  >
                    <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setCloudMode('signin');
                          setCloudError('');
                        }}
                        className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer ${
                          cloudMode === 'signin'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Sign In
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCloudMode('signup');
                          setCloudError('');
                        }}
                        className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer ${
                          cloudMode === 'signup'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600'
                        }`}
                      >
                        Create Account
                      </button>
                    </div>

                    {cloudMode === 'signup' && (
                      <input
                        type="text"
                        required
                        value={cloudName}
                        onChange={(e) => setCloudName(e.target.value)}
                        placeholder="Full name"
                        aria-label="Director full name"
                        className="w-full min-h-[40px] px-3 py-2 border border-slate-200 rounded-xl"
                      />
                    )}
                    <input
                      type="email"
                      required
                      value={cloudEmail}
                      onChange={(e) => setCloudEmail(e.target.value)}
                      placeholder="Director email"
                      aria-label="Director email"
                      className="w-full min-h-[40px] px-3 py-2 border border-slate-200 rounded-xl"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={cloudPassword}
                      onChange={(e) => setCloudPassword(e.target.value)}
                      placeholder="Password (8+ chars)"
                      aria-label="Password"
                      className="w-full min-h-[40px] px-3 py-2 border border-slate-200 rounded-xl"
                    />
                    {cloudError && (
                      <p role="alert" className="text-red-600 font-medium">
                        {cloudError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={cloudBusy}
                      className="tap-chip w-full min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {cloudBusy
                        ? 'Authenticating...'
                        : cloudMode === 'signup'
                          ? 'Register & Open Director Console'
                          : 'Sign In to Director Console'}
                    </button>
                  </form>
                )}
              </div>
            )}
          </aside>

          {/* Right Interactive Staff Roster & PIN Vault */}
          <section className="lg:col-span-7 bg-white border border-slate-200/90 rounded-3xl p-4 sm:p-7 shadow-xs flex flex-col justify-center">
            {!selectedProfile ? (
              <div className="space-y-5 animate-panel-enter">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900">
                      Select your desk
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                      Tap your profile card to unlock with your 4-digit clinic PIN
                    </p>
                  </div>

                  {/* Clean Rectangular Department Switcher */}
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'skin', label: 'Skin' },
                        { id: 'dental', label: 'Dental' },
                        { id: 'ops', label: 'Desk & Admin' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setDeptFilter(tab.id)}
                        className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          deptFilter === tab.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Staff Roster Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  {visibleProfiles.map((profile) => {
                    const colors = getDeptBadgeColors(profile.department);
                    return (
                      <button
                        key={profile.code}
                        type="button"
                        onClick={() => selectProfile(profile)}
                        className={`tap-chip w-full min-h-[68px] sm:min-h-[76px] text-left p-3.5 sm:p-4 rounded-2xl border border-slate-200 bg-slate-50/50 ${colors.hover} flex items-center gap-3.5 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700`}
                      >
                        <div
                          className={`w-12 h-12 rounded-2xl ${colors.avatar} font-display font-bold text-sm flex items-center justify-center shrink-0`}
                        >
                          {profile.role === 'super_admin' ? (
                            <UserCog className="w-5 h-5" aria-hidden="true" />
                          ) : profile.role === 'receptionist' ? (
                            <Users className="w-5 h-5" aria-hidden="true" />
                          ) : (
                            getInitials(profile.name)
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className={`text-[11px] font-semibold ${colors.accentText}`}>
                            {colors.sectionLabel}
                          </div>
                          <div className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                            {profile.name}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {profile.credentials}
                          </div>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-slate-400 group-hover:text-slate-900 group-hover:translate-x-0.5 transition-transform shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Mobile Cloud Sign-In Accordion */}
                {neonAuthClient && (
                  <div className="lg:hidden border-t border-slate-100 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowCloudLogin((v) => !v)}
                      className="w-full min-h-[44px] flex items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
                        Director Cloud Sign-In
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                          showCloudLogin ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showCloudLogin && (
                      <form
                        onSubmit={(e) => void handleCloudAuthSubmit(e)}
                        className="pt-2 space-y-2.5 text-xs animate-panel-enter"
                      >
                        <input
                          type="email"
                          required
                          value={cloudEmail}
                          onChange={(e) => setCloudEmail(e.target.value)}
                          placeholder="Director email"
                          aria-label="Director email mobile"
                          className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={cloudPassword}
                          onChange={(e) => setCloudPassword(e.target.value)}
                          placeholder="Password"
                          aria-label="Director password mobile"
                          className="w-full min-h-[44px] px-3 py-2 border border-slate-200 rounded-xl"
                        />
                        {cloudError && (
                          <p role="alert" className="text-red-600 font-medium">
                            {cloudError}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={cloudBusy}
                          className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white font-semibold cursor-pointer"
                        >
                          {cloudBusy ? 'Signing In...' : 'Sign In to Director Console'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-sm w-full mx-auto py-2 animate-sheet-up">
                <div className="flex items-center justify-between gap-3 mb-5">
                  <button
                    type="button"
                    onClick={clearSelectedProfile}
                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    All Desks
                  </button>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    4-Digit PIN
                  </span>
                </div>

                {/* Selected Staff Card */}
                <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 mb-5">
                  <div
                    className={`w-12 h-12 rounded-2xl font-display font-bold text-sm flex items-center justify-center shrink-0 ${
                      getDeptBadgeColors(selectedProfile.department).avatar
                    }`}
                  >
                    {getInitials(selectedProfile.name)}
                  </div>
                  <div className="min-w-0">
                    <div
                      className={`text-[11px] font-semibold ${
                        getDeptBadgeColors(selectedProfile.department).accentText
                      }`}
                    >
                      {getDeptBadgeColors(selectedProfile.department).sectionLabel}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      {selectedProfile.name}
                    </h3>
                    <p className="text-xs text-slate-500 truncate">
                      {selectedProfile.credentials}
                    </p>
                  </div>
                </div>

                {/* Segmented Precision PIN Indicator */}
                <div className={`mb-5 ${shake ? 'animate-pin-shake' : ''}`}>
                  <div
                    id="staff-pin-display"
                    aria-label="PIN entry progress"
                    className="grid grid-cols-4 gap-3"
                  >
                    {[0, 1, 2, 3].map((slot) => {
                      const filled = slot < pin.length;
                      return (
                        <div
                          key={slot}
                          className={`h-14 rounded-2xl border flex items-center justify-center transition-colors duration-150 ${
                            filled
                              ? 'bg-slate-900 border-slate-900'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div
                            className={`w-3 h-3 rounded-full transition-transform duration-150 ${
                              filled ? 'bg-white scale-110' : 'bg-slate-300 scale-90'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>
                  {error && (
                    <p role="alert" className="mt-2.5 text-xs font-semibold text-red-600 text-center">
                      {error}
                    </p>
                  )}
                </div>

                {/* Tactile Ergonomic Numeric Pad */}
                <div className="grid grid-cols-3 gap-2.5">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                    <button
                      key={digit}
                      type="button"
                      disabled={verifying}
                      onClick={() => handleDigit(digit)}
                      className="tap-chip h-14 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-lg font-bold font-mono-tabular text-slate-900 cursor-pointer disabled:opacity-50"
                    >
                      {digit}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => {
                      setPin('');
                      setError('');
                    }}
                    className="tap-chip h-14 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={verifying}
                    onClick={() => handleDigit('0')}
                    className="tap-chip h-14 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-lg font-bold font-mono-tabular text-slate-900 cursor-pointer disabled:opacity-50"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    aria-label="Backspace PIN digit"
                    disabled={verifying}
                    onClick={handleBackspace}
                    className="tap-chip h-14 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                  >
                    <Delete className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={pin.length < 4 || verifying}
                  onClick={() => void submitPin(selectedProfile.code, pin)}
                  className="tap-chip mt-4 w-full min-h-[48px] py-3 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  {verifying ? 'Verifying...' : 'Unlock Workspace'}
                </button>
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="px-4 py-3 border-t border-slate-200/80 bg-white/80 text-xs text-slate-500 text-center">
        Chaudhari Skin and Dental Care Multispeciality Clinic · {clinicLocation}
      </footer>
    </div>
  );
}
