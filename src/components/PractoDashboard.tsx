import { useMemo } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  Building2,
  Calendar as CalendarIcon,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileBadge2,
  IndianRupee,
  LayoutDashboard,
  MessageCircle,
  MessageSquareText,
  Monitor,
  Plane,
  Printer,
  Sparkles,
  Stethoscope,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicProfileRecord,
  InvoiceRecord,
  PatientRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import { formatInr, formatToken, getTodayYmd } from '../utils/clinicLogic.ts';
import { classifyPaymentMode, getInvoicePayments, paymentBucketLabel } from '../utils/billing.ts';
import { openWhatsAppShare } from '../utils/whatsappShare.ts';

interface PractoDashboardProps {
  activeStaff: StaffProfile;
  staffList: StaffProfile[];
  patients: PatientRecord[];
  visits: VisitRecord[];
  invoices: InvoiceRecord[];
  appointments: AppointmentRecord[];
  activeProfile: ClinicProfileRecord | null;
  onGoView: (view: 'workspace' | 'calendar' | 'patients' | 'reports' | 'communications') => void;
  onOpenProfiles: () => void;
  onOpenCertificates?: () => void;
  onOpenDoctorDesk?: (tab: 'register' | 'billing') => void;
  onOpenCustomTemplates?: () => void;
  onOpenPrintRx: (visit: VisitRecord) => void;
}

export function PractoDashboard({
  activeStaff,
  staffList,
  patients,
  visits,
  invoices,
  appointments,
  activeProfile,
  onGoView,
  onOpenProfiles,
  onOpenCertificates,
  onOpenDoctorDesk,
  onOpenCustomTemplates,
  onOpenPrintRx,
}: PractoDashboardProps) {
  const today = getTodayYmd();

  const lockedDept: 'skin' | 'dental' | null =
    activeStaff.role === 'doctor' &&
    (activeStaff.department === 'skin' || activeStaff.department === 'dental')
      ? activeStaff.department
      : null;

  const stats = useMemo(() => {
    const todayAppts = appointments.filter(
      (a) => a.appointmentDate === today && (!lockedDept || a.department === lockedDept),
    );
    const scheduledAppts = todayAppts.filter((a) => a.status === 'scheduled').length;
    const checkedInAppts = todayAppts.filter((a) => a.status === 'checked_in').length;

    const todayVisits = visits.filter(
      (v) => v.visitDate === today && (!lockedDept || v.department === lockedDept),
    );
    const waiting = todayVisits.filter((v) => v.status === 'waiting').length;
    const inCabin = todayVisits.filter((v) => v.status === 'in_cabin' || v.status === 'in_consultation').length;
    const billingPending = todayVisits.filter((v) => v.status === 'billing_pending').length;
    const completed = todayVisits.filter((v) => v.status === 'completed').length;

    const deptInvoices = lockedDept ? invoices.filter((i) => i.department === lockedDept) : invoices;
    // Today's collections = payments received today (by payment date and mode).
    let collectedToday = 0;
    const byMode: Record<string, number> = { UPI: 0, Cash: 0, Card: 0 };
    const deptRev: Record<'skin' | 'dental', number> = { skin: 0, dental: 0 };
    for (const inv of deptInvoices) {
      for (const payment of getInvoicePayments(inv)) {
        if (payment.paidOn !== today) continue;
        collectedToday += payment.amount;
        byMode[paymentBucketLabel(classifyPaymentMode(payment.paymentMode))] += payment.amount;
        deptRev[inv.department] += payment.amount;
      }
    }
    const pendingDues = deptInvoices
      .filter((i) => i.status !== 'paid')
      .reduce((s, i) => s + Math.max(0, i.total - i.paidAmount), 0);
    const unpaidCount = deptInvoices.filter((i) => i.status !== 'paid').length;

    const skinVisits = todayVisits.filter((v) => v.department === 'skin').length;
    const dentalVisits = todayVisits.filter((v) => v.department === 'dental').length;
    const skinRev = deptRev.skin;
    const dentalRev = deptRev.dental;

    const followUpsDue = visits
      .filter((v) => v.followUpDate && v.followUpDate >= today)
      .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate))
      .slice(0, 5);

    return {
      todayApptsCount: todayAppts.filter((a) => a.status !== 'cancelled').length,
      scheduledAppts,
      checkedInAppts,
      todayVisits,
      waiting,
      inCabin,
      billingPending,
      completed,
      collectedToday,
      pendingDues,
      unpaidCount,
      byMode,
      skinVisits,
      dentalVisits,
      skinRev,
      dentalRev,
      followUpsDue,
    };
  }, [appointments, visits, invoices, today, lockedDept]);

  const greetingHour = new Date().getHours();
  const greeting = greetingHour < 12 ? 'Good morning' : greetingHour < 17 ? 'Good afternoon' : 'Good evening';
  const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
  const clinicCity = activeProfile?.city || 'Khamgaon';
  const totalDeptVisits = Math.max(1, stats.skinVisits + stats.dentalVisits);
  const totalModeAmt = Math.max(1, stats.collectedToday);

  const quickActions = [
    {
      label: 'Calendar',
      sub: 'Day / Week / Month',
      icon: CalendarIcon,
      color: 'bg-sky-50 text-[#199fd9] border-sky-200',
      onClick: () => onGoView('calendar'),
    },
    {
      label: 'OPD Queue',
      sub: `${stats.waiting + stats.inCabin} active`,
      icon: Stethoscope,
      color: 'bg-indigo-50 text-[#28328c] border-indigo-200',
      onClick: () => onGoView('workspace'),
    },
    ...(onOpenDoctorDesk
      ? [
          {
            label: 'Register Patient',
            sub: 'Quick check-in',
            icon: UserPlus,
            color: 'bg-teal-50 text-teal-700 border-teal-200',
            onClick: () => onOpenDoctorDesk('register'),
          },
          {
            label: 'Collect Bill',
            sub: `${stats.unpaidCount} pending`,
            icon: IndianRupee,
            color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
            onClick: () => onOpenDoctorDesk('billing'),
          },
        ]
      : []),
    ...(onOpenCustomTemplates
      ? [
          {
            label: 'Custom Templates',
            sub: 'Dx + Rx presets',
            icon: Sparkles,
            color: 'bg-amber-50 text-amber-700 border-amber-200',
            onClick: onOpenCustomTemplates,
          },
        ]
      : []),
    {
      label: 'Reports & Ledger',
      sub: 'Income & expenses',
      icon: BarChart3,
      color: 'bg-violet-50 text-violet-700 border-violet-200',
      onClick: () => onGoView('reports'),
    },
    {
      label: 'Messages',
      sub: 'WhatsApp & feedback',
      icon: MessageSquareText,
      color: 'bg-amber-50 text-amber-700 border-amber-200',
      onClick: () => onGoView('communications'),
    },
    {
      label: 'Clinic Profiles',
      sub: activeProfile?.profileType === 'visiting' ? `Visiting: ${clinicCity}` : clinicCity,
      icon: activeProfile?.profileType === 'visiting' ? Plane : Building2,
      color: 'bg-rose-50 text-rose-700 border-rose-200',
      onClick: onOpenProfiles,
    },
    ...(onOpenCertificates
      ? [
          {
            label: 'Certificates',
            sub: 'Leave, Fitness, Ref',
            icon: FileBadge2,
            color: 'bg-cyan-50 text-cyan-700 border-cyan-200',
            onClick: onOpenCertificates,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Practo Ray Hero Welcome Bar */}
      <div
        className="practo-tile-enter rounded-2xl bg-gradient-to-r from-[#28328c] via-[#2d3da6] to-[#199fd9] text-white p-5 sm:p-6 shadow-md flex flex-wrap items-center justify-between gap-4"
        style={{ animationDelay: '0ms' }}
      >
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 border border-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 practo-pulse-ring" />
            {clinicName} · {clinicCity}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            {greeting}, {activeStaff.name}
          </h1>
          <p className="text-xs text-white/80">
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
            {activeProfile?.timings ? ` · OPD: ${activeProfile.timings}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenDoctorDesk && (
            <button
              type="button"
              onClick={() => onOpenDoctorDesk('register')}
              className="practo-btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#28328c] hover:bg-sky-50 text-xs font-extrabold shadow-sm cursor-pointer"
            >
              <UserPlus className="w-4 h-4 text-[#199fd9]" />
              New Patient
            </button>
          )}
          <button
            type="button"
            onClick={() => onGoView('calendar')}
            className="practo-btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold cursor-pointer"
          >
            <CalendarIcon className="w-4 h-4" />
            Open Calendar
          </button>
          <a
            href="/book"
            target="_blank"
            rel="noopener noreferrer"
            className="practo-btn-press inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Booking Link
          </a>
        </div>
      </div>

      {/* Signature Practo 4-Tile KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            title: "Today's Appointments",
            value: stats.todayApptsCount,
            meta: `${stats.scheduledAppts} scheduled · ${stats.checkedInAppts} arrived`,
            icon: CalendarIcon,
            iconBg: 'bg-[#e8f6fd] text-[#199fd9]',
            accent: 'border-t-4 border-t-[#199fd9]',
            onClick: () => onGoView('calendar'),
          },
          {
            title: 'Live OPD Queue',
            value: stats.waiting + stats.inCabin,
            meta: `${stats.waiting} waiting · ${stats.inCabin} in cabin · ${stats.completed} done`,
            icon: Activity,
            iconBg: 'bg-indigo-50 text-[#28328c]',
            accent: 'border-t-4 border-t-[#28328c]',
            onClick: () => onGoView('workspace'),
          },
          {
            title: "Today's Collection",
            value: formatInr(stats.collectedToday),
            meta: `${formatInr(stats.pendingDues)} pending (${stats.unpaidCount} bills)`,
            icon: IndianRupee,
            iconBg: 'bg-emerald-50 text-emerald-600',
            accent: 'border-t-4 border-t-emerald-500',
            onClick: () => (onOpenDoctorDesk ? onOpenDoctorDesk('billing') : onGoView('reports')),
          },
          {
            title: 'Registered Patients',
            value: patients.length,
            meta: `${stats.followUpsDue.length} upcoming follow-ups`,
            icon: Users,
            iconBg: 'bg-amber-50 text-amber-600',
            accent: 'border-t-4 border-t-amber-500',
            onClick: () => onGoView('patients'),
          },
        ].map((kpi, idx) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.title}
              type="button"
              onClick={kpi.onClick}
              style={{ animationDelay: `${60 + idx * 55}ms` }}
              className={`practo-tile-enter practo-card practo-btn-press ${kpi.accent} p-4 text-left cursor-pointer group`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  {kpi.title}
                </span>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${kpi.iconBg}`}>
                  <Icon className="w-4.5 h-4.5" />
                </div>
              </div>
              <div className="mt-2 text-2xl font-extrabold text-slate-900 font-mono-tabular">
                {kpi.value}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                <span className="truncate">{kpi.meta}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#199fd9] group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
            </button>
          );
        })}
      </div>

      {/* Practo Horizontal Quick-Action Launcher */}
      <div
        className="practo-tile-enter bg-white rounded-xl border border-[#e2e6ec] p-3.5"
        style={{ animationDelay: '220ms' }}
      >
        <div className="flex items-center justify-between mb-2.5 px-1">
          <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#28328c] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#199fd9]" /> Quick Actions
          </h2>
          <a
            href="/display"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] font-bold text-[#199fd9] hover:underline inline-flex items-center gap-1"
          >
            <Monitor className="w-3.5 h-3.5" /> Launch TV Display
          </a>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {quickActions.map((act) => {
            const Icon = act.icon;
            return (
              <button
                key={act.label}
                type="button"
                onClick={act.onClick}
                className="practo-btn-press rounded-xl border border-[#e2e6ec] hover:border-[#199fd9]/60 bg-slate-50/70 hover:bg-[#f0f9ff] p-2.5 text-left transition-colors cursor-pointer"
              >
                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center mb-2 ${act.color}`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="text-xs font-bold text-slate-900 leading-tight">{act.label}</div>
                <div className="text-[10px] text-slate-500 mt-0.5 truncate">{act.sub}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-Column Practo Dashboard Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left: Live OPD Queue Snapshot & Department Split */}
        <div className="lg:col-span-2 space-y-4">
          <div
            className="practo-tile-enter practo-card overflow-hidden"
            style={{ animationDelay: '280ms' }}
          >
            <div className="px-4 py-3 border-b border-[#e2e6ec] bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#28328c] flex items-center gap-2">
                <LayoutDashboard className="w-4 h-4 text-[#199fd9]" />
                Today&apos;s OPD Queue
              </h3>
              <button
                type="button"
                onClick={() => onGoView('workspace')}
                className="text-xs font-bold text-[#199fd9] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                Open Full Desk <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-[#e2e6ec] max-h-[340px] overflow-y-auto">
              {stats.todayVisits.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Clock className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="text-xs font-semibold text-slate-600">No patients checked in today yet.</div>
                  {onOpenDoctorDesk && (
                    <button
                      type="button"
                      onClick={() => onOpenDoctorDesk('register')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#199fd9] text-white text-xs font-bold cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" /> Register First Patient
                    </button>
                  )}
                </div>
              ) : (
                stats.todayVisits.slice(0, 10).map((v) => {
                  const docName = staffList.find((s) => s.code === v.doctorCode)?.name || v.doctorCode;
                  const statusTone =
                    v.status === 'completed'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : v.status === 'in_cabin' || v.status === 'in_consultation'
                        ? 'bg-[#e8f6fd] text-[#0c5d82] border-[#199fd9]/40'
                        : v.status === 'billing_pending'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200';
                  return (
                    <div
                      key={v.id}
                      className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-[#f8fbff] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-12 text-center rounded-lg bg-[#28328c] text-white font-mono-tabular text-[11px] font-extrabold py-1 shrink-0">
                          {formatToken(v.department, v.tokenNumber)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {v.patient.fullName}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {v.patient.age}y/{v.patient.gender} · {docName} ·{' '}
                            <span className="capitalize">{v.department}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${statusTone}`}
                        >
                          {v.status.replace('_', ' ')}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenPrintRx(v)}
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                          title="Print / Share Rx"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Department Split Progress Bars */}
          <div
            className="practo-tile-enter practo-card p-4 space-y-3"
            style={{ animationDelay: '330ms' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#28328c]">Department Performance (Today)</h3>
              <span className="text-[11px] font-semibold text-slate-500">Skin vs Dental</span>
            </div>
            {[
              {
                id: 'skin',
                label: 'Dermatology / Skin',
                visits: stats.skinVisits,
                rev: stats.skinRev,
                pct: Math.round((stats.skinVisits / totalDeptVisits) * 100),
                bar: 'bg-[#199fd9]',
              },
              {
                id: 'dental',
                label: 'Dental Care',
                visits: stats.dentalVisits,
                rev: stats.dentalRev,
                pct: Math.round((stats.dentalVisits / totalDeptVisits) * 100),
                bar: 'bg-[#28328c]',
              },
            ]
              .filter((d) => !lockedDept || d.id === lockedDept)
              .map((d) => (
              <div key={d.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-700">{d.label}</span>
                  <span className="font-mono-tabular text-slate-600">
                    {d.visits} visits · <strong className="text-slate-900">{formatInr(d.rev)}</strong>
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-700 ${d.bar}`}
                    style={{ width: `${Math.max(d.visits > 0 ? 8 : 0, d.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right: Collection Pulse + Upcoming Follow-Ups */}
        <div className="space-y-4">
          <div
            className="practo-tile-enter practo-card p-4 space-y-3"
            style={{ animationDelay: '310ms' }}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#28328c] flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-600" />
                Collection Pulse
              </h3>
              <button
                type="button"
                onClick={() => onGoView('reports')}
                className="text-[11px] font-bold text-[#199fd9] hover:underline cursor-pointer"
              >
                Full Report
              </button>
            </div>
            <div className="text-2xl font-extrabold font-mono-tabular text-slate-900">
              {formatInr(stats.collectedToday)}
            </div>
            <div className="space-y-2 text-xs pt-1">
              {[
                { label: 'UPI', amount: stats.byMode.UPI ?? 0, color: 'bg-[#199fd9]' },
                { label: 'Cash', amount: stats.byMode.Cash ?? 0, color: 'bg-emerald-500' },
                { label: 'Card', amount: stats.byMode.Card ?? 0, color: 'bg-[#28328c]' },
              ].map((m) => (
                <div key={m.label} className="space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-slate-600">{m.label}</span>
                    <span className="font-mono-tabular font-bold text-slate-800">{formatInr(m.amount)}</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-700 ${m.color}`}
                      style={{ width: `${Math.round((m.amount / totalModeAmt) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Upcoming Follow-Ups */}
          <div
            className="practo-tile-enter practo-card overflow-hidden"
            style={{ animationDelay: '360ms' }}
          >
            <div className="px-4 py-3 border-b border-[#e2e6ec] bg-slate-50 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#28328c] flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-amber-600" />
                Upcoming Follow-Ups
              </h3>
              <button
                type="button"
                onClick={() => onGoView('communications')}
                className="text-[11px] font-bold text-[#199fd9] hover:underline cursor-pointer"
              >
                View All
              </button>
            </div>
            <div className="divide-y divide-[#e2e6ec]">
              {stats.followUpsDue.length === 0 ? (
                <div className="p-4 text-xs text-slate-400 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  All caught up — no follow-ups due yet.
                </div>
              ) : (
                stats.followUpsDue.map((v) => (
                  <div key={v.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 truncate">{v.patient.fullName}</div>
                      <div className="text-[11px] text-slate-500 font-mono-tabular">
                        Due: {v.followUpDate}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openWhatsAppShare(
                          v.patient.phone,
                          `Namaste ${v.patient.fullName}, your follow-up visit at ${clinicName} (${clinicCity}) is due on ${v.followUpDate}. Thank you!`,
                        )
                      }
                      className="practo-btn-press inline-flex items-center gap-1 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white px-2.5 py-1 text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      <MessageCircle className="w-3 h-3" /> Remind
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
