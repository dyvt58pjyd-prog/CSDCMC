import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Delete,
  Grid3x3,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCog,
  Users,
} from 'lucide-react';
import { neonAuthClient } from '../services/neonClient.ts';
import { unlockClinicAudio } from '../services/clinicAudio.ts';
import type { StaffProfile } from '../types/clinic.ts';
import { ClinicLogo } from './ClinicLogo.tsx';
import { SpatialMeshBackdrop, type SpatialAccent } from './SpatialMeshBackdrop.tsx';

interface StaffLoginGateProps {
  staffProfiles: StaffProfile[];
  onVerifyPin: (code: string, pin: string) => Promise<void>;
  onNeonAuthExchange: (jwtToken: string) => Promise<void>;
  clinicLocation: string;
  currentPath?: string;
  onNavigate?: (path: string, replace?: boolean) => void;
}

type DeptFilter = SpatialAccent;
type UnlockMode = 'pin' | 'pattern';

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
  dot: string;
  sectionLabel: string;
  glow: string;
} {
  if (dept === 'skin') {
    return {
      avatar: 'bg-gradient-to-br from-teal-400 to-teal-700 text-white shadow-[0_0_24px_-6px_rgba(45,212,191,0.65)]',
      hover: 'hover:border-teal-400/60 hover:bg-teal-500/10',
      accentText: 'text-teal-300',
      dot: 'bg-teal-400',
      sectionLabel: 'Dermatology & Skin',
      glow: 'rgba(45, 212, 191, 0.35)',
    };
  }
  if (dept === 'dental') {
    return {
      avatar: 'bg-gradient-to-br from-indigo-400 to-indigo-700 text-white shadow-[0_0_24px_-6px_rgba(129,140,248,0.65)]',
      hover: 'hover:border-indigo-400/60 hover:bg-indigo-500/10',
      accentText: 'text-indigo-300',
      dot: 'bg-indigo-400',
      sectionLabel: 'Dental & Oral Care',
      glow: 'rgba(129, 140, 248, 0.35)',
    };
  }
  return {
    avatar: 'bg-gradient-to-br from-slate-500 to-slate-800 text-white shadow-[0_0_24px_-6px_rgba(148,163,184,0.45)]',
    hover: 'hover:border-cyan-400/50 hover:bg-slate-400/10',
    accentText: 'text-slate-300',
    dot: 'bg-cyan-400',
    sectionLabel: 'Clinic Operations',
    glow: 'rgba(56, 189, 248, 0.3)',
  };
}

// Normalized centers for the 3x3 pattern pad nodes (1–9)
const PATTERN_NODES = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id, idx) => ({
  id,
  col: idx % 3,
  row: Math.floor(idx / 3),
  x: ((idx % 3) * 2 + 1) * (100 / 6), // 16.67, 50, 83.33
  y: (Math.floor(idx / 3) * 2 + 1) * (100 / 6),
}));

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
  const [unlockMode, setUnlockMode] = useState<UnlockMode>('pin');
  const [pin, setPin] = useState('');
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(false);
  const [verifying, setVerifying] = useState(false);

  // Pattern lock gesture state
  const [patternNodes, setPatternNodes] = useState<number[]>([]);
  const [isDrawingPattern, setIsDrawingPattern] = useState(false);
  const [patternCursor, setPatternCursor] = useState<{ x: number; y: number } | null>(null);
  const patternSvgRef = useRef<SVGSVGElement | null>(null);

  // Subtle 3D tilt for the floating right vault panel
  const [vaultTilt, setVaultTilt] = useState({ rx: 0, ry: 0 });

  // Collapsible Director Cloud Sign-In (Neon Auth)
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
        setPatternNodes([]);
        setError('');
      }
    } else if (selectedProfile && !currentPath.startsWith('/login/pin')) {
      setSelectedProfile(null);
      setPin('');
      setPatternNodes([]);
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
    setPatternNodes([]);
    setError('');
    setVaultTilt({ rx: 0, ry: 0 });
    onNavigate?.(`/login/pin?desk=${encodeURIComponent(profile.code)}`);
  };

  const clearSelectedProfile = () => {
    setSelectedProfile(null);
    setPin('');
    setPatternNodes([]);
    setIsDrawingPattern(false);
    setPatternCursor(null);
    setError('');
    onNavigate?.('/login');
  };

  const flashKey = (digit: string) => {
    setPressedKey(digit);
    window.setTimeout(() => setPressedKey((prev) => (prev === digit ? null : prev)), 130);
  };

  const submitPin = useCallback(
    async (code: string, candidatePin: string) => {
      if (candidatePin.length < 4 || verifying) return;
      unlockClinicAudio();
      setVerifying(true);
      setError('');
      try {
        await onVerifyPin(code, candidatePin);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Incorrect PIN');
        setPin('');
        setPatternNodes([]);
        setShake(true);
        window.setTimeout(() => setShake(false), 380);
      } finally {
        setVerifying(false);
      }
    },
    [onVerifyPin, verifying],
  );

  const handleDigit = (digit: string) => {
    if (!selectedProfile || verifying) return;
    if (pin.length >= 6) return;
    unlockClinicAudio();
    flashKey(digit);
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
      if (unlockMode === 'pin' && e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (unlockMode === 'pin' && e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' && pin.length >= 4 && unlockMode === 'pin') {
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

  // Pointer helpers for the 3x3 3D pattern lock
  const getNormalizedPointer = (clientX: number, clientY: number) => {
    const svg = patternSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * 100,
      y: ((clientY - rect.top) / rect.height) * 100,
    };
  };

  const findHitNode = (x: number, y: number): number | null => {
    for (const node of PATTERN_NODES) {
      const dx = x - node.x;
      const dy = y - node.y;
      if (dx * dx + dy * dy <= 11.5 * 11.5) return node.id;
    }
    return null;
  };

  const handlePatternPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!selectedProfile || verifying) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    unlockClinicAudio();
    const pt = getNormalizedPointer(e.clientX, e.clientY);
    if (!pt) return;
    setError('');
    setIsDrawingPattern(true);
    setPatternCursor(pt);
    const hit = findHitNode(pt.x, pt.y);
    setPatternNodes(hit ? [hit] : []);
  };

  const handlePatternPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isDrawingPattern || verifying) return;
    const pt = getNormalizedPointer(e.clientX, e.clientY);
    if (!pt) return;
    setPatternCursor(pt);
    const hit = findHitNode(pt.x, pt.y);
    if (hit) {
      setPatternNodes((prev) => (prev.includes(hit) ? prev : [...prev, hit]));
    }
  };

  const finishPatternGesture = () => {
    if (!isDrawingPattern) return;
    setIsDrawingPattern(false);
    setPatternCursor(null);
    if (!selectedProfile) return;
    if (patternNodes.length >= 4) {
      const code = patternNodes.join('');
      setPin(code);
      void submitPin(selectedProfile.code, code);
    } else if (patternNodes.length > 0) {
      setError('Connect at least 4 nodes matching your desk PIN');
      setShake(true);
      window.setTimeout(() => {
        setShake(false);
        setPatternNodes([]);
      }, 380);
    }
  };

  const handleVaultMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setVaultTilt({ rx: -ny * 3.5, ry: nx * 3.5 });
  };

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

  const selectedColors = selectedProfile ? getDeptBadgeColors(selectedProfile.department) : null;

  return (
    <div className="relative min-h-[100dvh] text-slate-100 flex flex-col justify-between overflow-x-hidden">
      {/* Live WebGL 3D Liquid Mesh & Depth-of-Field Particle Field */}
      <SpatialMeshBackdrop accent={selectedProfile ? (selectedProfile.department === 'skin' ? 'skin' : selectedProfile.department === 'dental' ? 'dental' : 'ops') : deptFilter} />

      {/* Floating Spatial Header */}
      <header className="relative z-20 px-4 sm:px-6 h-16 flex items-center">
        <div className="max-w-6xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 px-3 py-1.5 rounded-2xl bg-slate-950/35 border border-white/10 backdrop-blur-md">
            <span className="animate-float shrink-0">
              <ClinicLogo size={32} />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-white truncate">
                Chaudhari Skin & Dental Care
              </h1>
              <p className="text-[11px] text-teal-200/80 truncate">
                {clinicLocation} · Spatial Clinical Desk
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-950/40 border border-white/12 backdrop-blur-md text-[11px] font-medium text-slate-200">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-live-dot" aria-hidden="true" />
            <span>3D Vault Ready</span>
          </div>
        </div>
      </header>

      {/* Main Spatial Split Studio */}
      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 flex items-center spatial-stage">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-7 items-stretch">
          {/* Left Identity & Live Ambient Showcase Panel */}
          <aside className="lg:col-span-5 flex flex-col gap-4 justify-between">
            <div className="spatial-glass-panel rounded-3xl p-5 sm:p-7 flex-1 min-h-[132px] lg:min-h-[300px] flex flex-col justify-between relative overflow-hidden">
              {/* Optical rim highlight */}
              <div
                className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-teal-400/20 blur-3xl"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute -bottom-24 -left-20 w-56 h-56 rounded-full bg-indigo-500/20 blur-3xl"
                aria-hidden="true"
              />

              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-teal-200">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  {clinicLocation} · Unified OPD
                </span>
                <span className="text-[11px] font-mono-tabular text-slate-300/80 hidden sm:inline">
                  PIN + PATTERN
                </span>
              </div>

              <div className="relative z-10 space-y-2 mt-6 lg:mt-10">
                <h2 className="text-xl sm:text-3xl font-bold tracking-tight leading-tight text-white text-balance">
                  Two Specialities. One Synchronized Desk.
                </h2>
                <p className="hidden sm:block text-xs sm:text-sm text-slate-200/80 leading-relaxed max-w-sm">
                  Dermatology consultations, interactive FDI dental odontogram records, live cabin
                  intercom alerts, and instant counter receipts.
                </p>
              </div>
            </div>

            {/* Department Credentials Glass Tiles (Desktop) */}
            <div className="hidden lg:grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setDeptFilter('skin');
                  if (selectedProfile) clearSelectedProfile();
                }}
                className="spatial-glass-panel spatial-tilt-card text-left rounded-2xl p-4 space-y-1 cursor-pointer hover:border-teal-400/50"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-300">
                  <Stethoscope className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Skin Section</span>
                </div>
                <p className="text-xs font-semibold text-white">Dr. Rajanikant Chaudhari</p>
                <p className="text-[11px] text-slate-300/80">MBBS, DDV (Mumbai)</p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeptFilter('dental');
                  if (selectedProfile) clearSelectedProfile();
                }}
                className="spatial-glass-panel spatial-tilt-card text-left rounded-2xl p-4 space-y-1 cursor-pointer hover:border-indigo-400/50"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Dental Section</span>
                </div>
                <p className="text-xs font-semibold text-white">Dr. Shrutika · Dr. Priyanka</p>
                <p className="text-[11px] text-slate-300/80">MDS Orthodontics · BDS</p>
              </button>
            </div>

            {/* Collapsible Director Cloud Sign-In (Neon Auth) */}
            {neonAuthClient && (
              <div className="hidden lg:block spatial-glass-panel rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowCloudLogin((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-slate-200 hover:bg-white/5 cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-teal-300" aria-hidden="true" />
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
                    className="px-4 pb-4 pt-2 border-t border-white/10 space-y-2.5 text-xs animate-panel-enter"
                  >
                    <div className="flex items-center gap-1 p-1 bg-slate-950/60 rounded-lg border border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          setCloudMode('signin');
                          setCloudError('');
                        }}
                        className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                          cloudMode === 'signin'
                            ? 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-slate-200'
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
                        className={`flex-1 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                          cloudMode === 'signup'
                            ? 'bg-white/15 text-white'
                            : 'text-slate-400 hover:text-slate-200'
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
                        className="w-full min-h-[40px] px-3 py-2 bg-slate-950/60 border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-teal-400"
                      />
                    )}
                    <input
                      type="email"
                      required
                      value={cloudEmail}
                      onChange={(e) => setCloudEmail(e.target.value)}
                      placeholder="Director email"
                      aria-label="Director email"
                      className="w-full min-h-[40px] px-3 py-2 bg-slate-950/60 border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-teal-400"
                    />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={cloudPassword}
                      onChange={(e) => setCloudPassword(e.target.value)}
                      placeholder="Password (8+ chars)"
                      aria-label="Password"
                      className="w-full min-h-[40px] px-3 py-2 bg-slate-950/60 border border-white/15 rounded-xl text-white placeholder:text-slate-400 focus:outline-none focus:border-teal-400"
                    />
                    {cloudError && (
                      <p role="alert" className="text-rose-300 font-medium">
                        {cloudError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={cloudBusy}
                      className="tap-chip w-full min-h-[40px] rounded-xl bg-gradient-to-r from-teal-500 to-indigo-500 hover:from-teal-400 hover:to-indigo-400 text-white font-semibold cursor-pointer disabled:opacity-50"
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

          {/* Right Floating 3D Staff Roster & Dual-Mode Unlock Vault */}
          <section
            onMouseMove={handleVaultMouseMove}
            onMouseLeave={() => setVaultTilt({ rx: 0, ry: 0 })}
            style={{
              transform: `rotateX(${vaultTilt.rx.toFixed(2)}deg) rotateY(${vaultTilt.ry.toFixed(2)}deg)`,
              transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="lg:col-span-7 spatial-glass-panel rounded-3xl p-4 sm:p-7 flex flex-col justify-center relative overflow-hidden"
          >
            {!selectedProfile ? (
              <div className="space-y-5 animate-panel-enter">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
                      Select your desk
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-300/85 mt-0.5">
                      Choose your profile to unlock via 3D PIN keypad or pattern lock
                    </p>
                  </div>

                  {/* Department Switcher — also shifts live WebGL mesh hue */}
                  <div className="flex items-center gap-1 p-1 bg-slate-950/55 border border-white/10 rounded-xl overflow-x-auto max-w-full">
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
                        className={`min-h-[34px] px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                          deptFilter === tab.id
                            ? 'bg-white/18 text-white shadow-[0_0_16px_-4px_rgba(45,212,191,0.5)]'
                            : 'text-slate-300/80 hover:text-white hover:bg-white/5'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Spatial Glass Staff Roster Cards */}
                <div className="stagger-children grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                  {visibleProfiles.map((profile) => {
                    const colors = getDeptBadgeColors(profile.department);
                    return (
                      <button
                        key={profile.code}
                        type="button"
                        onClick={() => selectProfile(profile)}
                        className={`spatial-tilt-card tap-chip w-full min-h-[70px] sm:min-h-[80px] text-left p-3.5 sm:p-4 rounded-2xl border border-white/12 bg-white/[0.06] ${colors.hover} flex items-center gap-3.5 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400`}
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
                          <div className={`text-[11px] font-semibold flex items-center gap-1.5 ${colors.accentText}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} aria-hidden="true" />
                            <span>{colors.sectionLabel}</span>
                          </div>
                          <div className="text-sm font-bold text-white leading-snug line-clamp-2">
                            {profile.name}
                          </div>
                          <div className="text-xs text-slate-300/75 truncate">
                            {profile.credentials}
                          </div>
                        </div>
                        <ArrowRight
                          className="w-4 h-4 text-slate-400 group-hover:text-teal-300 group-hover:translate-x-1 transition-all shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Mobile Cloud Sign-In Accordion */}
                {neonAuthClient && (
                  <div className="lg:hidden border-t border-white/10 pt-3">
                    <button
                      type="button"
                      onClick={() => setShowCloudLogin((v) => !v)}
                      className="w-full min-h-[44px] flex items-center justify-between text-xs font-semibold text-slate-200 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-teal-300" aria-hidden="true" />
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
                          className="w-full min-h-[44px] px-3 py-2 bg-slate-950/60 border border-white/15 rounded-xl text-white placeholder:text-slate-400"
                        />
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={cloudPassword}
                          onChange={(e) => setCloudPassword(e.target.value)}
                          placeholder="Password"
                          aria-label="Director password mobile"
                          className="w-full min-h-[44px] px-3 py-2 bg-slate-950/60 border border-white/15 rounded-xl text-white placeholder:text-slate-400"
                        />
                        {cloudError && (
                          <p role="alert" className="text-rose-300 font-medium">
                            {cloudError}
                          </p>
                        )}
                        <button
                          type="submit"
                          disabled={cloudBusy}
                          className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-teal-500 to-indigo-500 text-white font-semibold cursor-pointer"
                        >
                          {cloudBusy ? 'Signing In...' : 'Sign In to Director Console'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-sm w-full mx-auto py-1 animate-sheet-up">
                {/* Top Navigation & Mode Toggle */}
                <div className="flex items-center justify-between gap-2 mb-4">
                  <button
                    type="button"
                    onClick={clearSelectedProfile}
                    className="min-h-[40px] inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    All Desks
                  </button>

                  {/* Dual-Mode Switcher: 3D PIN vs Pattern Gesture */}
                  <div
                    role="tablist"
                    aria-label="Unlock mode"
                    className="flex items-center gap-1 p-1 rounded-xl bg-slate-950/65 border border-white/12"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={unlockMode === 'pin'}
                      onClick={() => {
                        setUnlockMode('pin');
                        setPatternNodes([]);
                        setError('');
                      }}
                      className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                        unlockMode === 'pin'
                          ? 'bg-teal-500/25 text-teal-200 border border-teal-400/40'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <KeyRound className="w-3 h-3" aria-hidden="true" />
                      PIN
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={unlockMode === 'pattern'}
                      onClick={() => {
                        setUnlockMode('pattern');
                        setPin('');
                        setError('');
                      }}
                      className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-all ${
                        unlockMode === 'pattern'
                          ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-400/40'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      <Grid3x3 className="w-3 h-3" aria-hidden="true" />
                      Pattern
                    </button>
                  </div>
                </div>

                {/* Selected Staff Glass Card */}
                <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.06] border border-white/12 mb-4">
                  <div
                    className={`w-12 h-12 rounded-2xl font-display font-bold text-sm flex items-center justify-center shrink-0 ${
                      selectedColors?.avatar ?? ''
                    }`}
                  >
                    {selectedProfile.role === 'super_admin' ? (
                      <UserCog className="w-5 h-5" aria-hidden="true" />
                    ) : selectedProfile.role === 'receptionist' ? (
                      <Users className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      getInitials(selectedProfile.name)
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-[11px] font-semibold ${selectedColors?.accentText ?? 'text-teal-300'}`}>
                      {selectedColors?.sectionLabel}
                    </div>
                    <h3 className="text-base font-bold text-white truncate">
                      {selectedProfile.name}
                    </h3>
                    <p className="text-xs text-slate-300/75 truncate">
                      {selectedProfile.credentials}
                    </p>
                  </div>
                  <Lock className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                </div>

                {unlockMode === 'pin' ? (
                  <>
                    {/* Glowing 3D PIN Slot Indicators */}
                    <div className={`mb-4 ${shake ? 'animate-pin-shake' : ''}`}>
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
                              className={`h-14 rounded-2xl border flex items-center justify-center transition-all duration-150 ${
                                filled
                                  ? 'bg-gradient-to-b from-teal-400/30 to-indigo-500/25 border-teal-300/70 shadow-[0_0_20px_-4px_rgba(45,212,191,0.55)]'
                                  : 'bg-slate-950/55 border-white/12 shadow-[inset_0_2px_6px_rgba(0,0,0,0.4)]'
                              }`}
                            >
                              <div
                                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                                  filled
                                    ? 'bg-white scale-110 shadow-[0_0_12px_rgba(255,255,255,0.95)]'
                                    : 'bg-slate-600/70 scale-90'
                                }`}
                              />
                            </div>
                          );
                        })}
                      </div>
                      {error && (
                        <p role="alert" className="mt-2.5 text-xs font-semibold text-rose-300 text-center">
                          {error}
                        </p>
                      )}
                    </div>

                    {/* Floating 3D Mechanical Numeric Keypad */}
                    <div className="grid grid-cols-3 gap-2.5">
                      {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                        <button
                          key={digit}
                          type="button"
                          disabled={verifying}
                          onClick={() => handleDigit(digit)}
                          className={`keycap-3d h-14 rounded-2xl text-lg font-bold font-mono-tabular text-white cursor-pointer disabled:opacity-50 ${
                            pressedKey === digit ? 'keycap-3d-pressed' : ''
                          }`}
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
                        className="keycap-3d-muted h-14 rounded-2xl text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={() => handleDigit('0')}
                        className={`keycap-3d h-14 rounded-2xl text-lg font-bold font-mono-tabular text-white cursor-pointer disabled:opacity-50 ${
                          pressedKey === '0' ? 'keycap-3d-pressed' : ''
                        }`}
                      >
                        0
                      </button>
                      <button
                        type="button"
                        aria-label="Backspace PIN digit"
                        disabled={verifying}
                        onClick={handleBackspace}
                        className="keycap-3d-muted h-14 rounded-2xl flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
                      >
                        <Delete className="w-5 h-5" aria-hidden="true" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={pin.length < 4 || verifying}
                      onClick={() => void submitPin(selectedProfile.code, pin)}
                      className="tap-chip mt-4 w-full min-h-[48px] py-3 px-4 rounded-2xl bg-gradient-to-r from-teal-500 to-indigo-500 hover:from-teal-400 hover:to-indigo-400 disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_12px_30px_-10px_rgba(45,212,191,0.55)] transition-all cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      {verifying ? 'Verifying...' : 'Unlock Workspace'}
                    </button>
                  </>
                ) : (
                  /* Interactive 3x3 3D Pattern Gesture Pad */
                  <div className={shake ? 'animate-pin-shake' : ''}>
                    <div className="flex items-center justify-between text-[11px] text-slate-300/85 mb-2 px-1">
                      <span>Trace your 4+ node PIN pattern (1–9)</span>
                      <span className="font-mono-tabular text-teal-300 font-semibold">
                        {patternNodes.length}/4+
                      </span>
                    </div>

                    <div className="relative rounded-2xl bg-slate-950/60 border border-white/12 p-3 shadow-[inset_0_2px_12px_rgba(0,0,0,0.5)]">
                      <svg
                        ref={patternSvgRef}
                        viewBox="0 0 100 100"
                        onPointerDown={handlePatternPointerDown}
                        onPointerMove={handlePatternPointerMove}
                        onPointerUp={finishPatternGesture}
                        onPointerCancel={finishPatternGesture}
                        role="application"
                        aria-label="3x3 pattern unlock grid"
                        className="w-full max-w-[260px] mx-auto aspect-square touch-none select-none cursor-crosshair"
                      >
                        {/* Active neon connector lines */}
                        {patternNodes.map((nodeId, idx) => {
                          if (idx === 0) return null;
                          const prev = PATTERN_NODES[patternNodes[idx - 1] - 1];
                          const curr = PATTERN_NODES[nodeId - 1];
                          return (
                            <line
                              key={`${prev.id}-${curr.id}`}
                              x1={prev.x}
                              y1={prev.y}
                              x2={curr.x}
                              y2={curr.y}
                              stroke="url(#patternGlowGrad)"
                              strokeWidth="2.8"
                              strokeLinecap="round"
                            />
                          );
                        })}

                        {/* Trailing line to active pointer */}
                        {isDrawingPattern && patternNodes.length > 0 && patternCursor && (() => {
                          const last = PATTERN_NODES[patternNodes[patternNodes.length - 1] - 1];
                          return (
                            <line
                              x1={last.x}
                              y1={last.y}
                              x2={patternCursor.x}
                              y2={patternCursor.y}
                              stroke="rgba(45,212,191,0.55)"
                              strokeWidth="1.8"
                              strokeDasharray="3 2"
                              strokeLinecap="round"
                            />
                          );
                        })()}

                        <defs>
                          <linearGradient id="patternGlowGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#2dd4bf" />
                            <stop offset="100%" stopColor="#818cf8" />
                          </linearGradient>
                        </defs>

                        {/* 3D Glass Nodes */}
                        {PATTERN_NODES.map((node) => {
                          const active = patternNodes.includes(node.id);
                          return (
                            <g key={node.id}>
                              {active && (
                                <circle
                                  cx={node.x}
                                  cy={node.y}
                                  r="9.5"
                                  fill="rgba(45,212,191,0.20)"
                                  stroke="rgba(45,212,191,0.75)"
                                  strokeWidth="0.9"
                                />
                              )}
                              <circle
                                cx={node.x}
                                cy={node.y}
                                r="7.2"
                                fill={active ? 'rgba(15,23,42,0.9)' : 'rgba(255,255,255,0.06)'}
                                stroke={active ? '#2dd4bf' : 'rgba(255,255,255,0.2)'}
                                strokeWidth="0.9"
                              />
                              <circle
                                cx={node.x}
                                cy={node.y}
                                r={active ? '2.8' : '1.9'}
                                fill={active ? '#ffffff' : 'rgba(226,232,240,0.65)'}
                              />
                              <text
                                x={node.x}
                                y={node.y + 11.4}
                                textAnchor="middle"
                                fontSize="3.4"
                                fill={active ? '#5eead4' : 'rgba(148,163,184,0.65)'}
                                className="font-mono-tabular pointer-events-none"
                              >
                                {node.id}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>

                    {error && (
                      <p role="alert" className="mt-2.5 text-xs font-semibold text-rose-300 text-center">
                        {error}
                      </p>
                    )}

                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verifying || patternNodes.length === 0}
                        onClick={() => {
                          setPatternNodes([]);
                          setError('');
                        }}
                        className="keycap-3d-muted flex-1 min-h-[44px] rounded-xl text-xs font-semibold text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Reset Pattern
                      </button>
                      <button
                        type="button"
                        disabled={verifying}
                        onClick={() => {
                          setUnlockMode('pin');
                          setPatternNodes([]);
                          setError('');
                        }}
                        className="keycap-3d flex-1 min-h-[44px] rounded-xl text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                        Use 3D Keypad
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="relative z-10 px-4 py-3 text-[11px] text-slate-300/75 text-center">
        Chaudhari Skin and Dental Care Multispeciality Clinic · {clinicLocation}
      </footer>
    </div>
  );
}
