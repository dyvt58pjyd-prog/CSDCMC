import { useEffect, useState } from 'react';
import {
  BarChart3,
  Building2,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileBadge2,
  Home,
  IndianRupee,
  LayoutDashboard,
  Lock,
  MessageSquareText,
  Monitor,
  Plane,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { ClinicProfileRecord, StaffProfile } from '../types/clinic.ts';

export type PractoViewId =
  | 'dashboard'
  | 'workspace'
  | 'calendar'
  | 'patients'
  | 'reports'
  | 'communications';

interface PractoSidebarProps {
  activeView: PractoViewId;
  onSelectView: (view: PractoViewId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeStaff: StaffProfile;
  activeProfile: ClinicProfileRecord | null;
  liveQueueCount: number;
  todayApptCount: number;
  patientCount: number;
  unpaidCount: number;
  syncLabel: string;
  syncHealthy: boolean;
  onOpenProfiles: () => void;
  onOpenCertificates?: () => void;
  onOpenDoctorDesk?: (tab: 'register' | 'billing') => void;
  onLockSwitch: () => void;
}

export function PractoSidebar({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  activeStaff,
  activeProfile,
  liveQueueCount,
  todayApptCount,
  patientCount,
  unpaidCount,
  syncLabel,
  syncHealthy,
  onOpenProfiles,
  onOpenCertificates,
  onOpenDoctorDesk,
  onLockSwitch,
}: PractoSidebarProps) {
  const [showMore, setShowMore] = useState(
    activeView === 'dashboard' || activeView === 'communications',
  );

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileOpen, onCloseMobile]);

  const selectAndClose = (fn: () => void) => {
    fn();
    onCloseMobile();
  };

  const renderNavContent = (isCompact: boolean, isMobile: boolean) => {
    const NavBtn = ({
      icon: Icon,
      label,
      active = false,
      badge,
      badgeTone = 'sky',
      onClick,
    }: {
      icon: typeof Home;
      label: string;
      active?: boolean;
      badge?: number | string;
      badgeTone?: 'sky' | 'amber' | 'indigo';
      onClick: () => void;
    }) => {
      const badgeClass =
        badgeTone === 'amber'
          ? 'bg-amber-100 text-amber-800'
          : badgeTone === 'indigo'
            ? 'bg-indigo-100 text-[#28328c]'
            : 'bg-[#199fd9] text-white';
      return (
        <button
          type="button"
          onClick={() => selectAndClose(onClick)}
          title={isCompact ? label : undefined}
          className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
            isCompact ? 'justify-center px-0' : ''
          } ${
            active
              ? 'bg-[#e8f6fd] text-[#0c5d82] shadow-[inset_3px_0_0_#199fd9]'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Icon className={`w-[18px] h-[18px] shrink-0 ${active ? 'text-[#199fd9]' : 'text-slate-500'}`} />
          {!isCompact && (
            <>
              <span className="truncate flex-1 text-left">{label}</span>
              {badge !== undefined && badge !== 0 && badge !== '0' && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${badgeClass}`}>
                  {badge}
                </span>
              )}
            </>
          )}
        </button>
      );
    };

    const ExtLink = ({
      icon: Icon,
      label,
      href,
    }: {
      icon: typeof Monitor;
      label: string;
      href: string;
    }) => (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        title={isCompact ? label : undefined}
        onClick={() => onCloseMobile()}
        className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors ${
          isCompact ? 'justify-center px-0' : ''
        }`}
      >
        <Icon className="w-[18px] h-[18px] shrink-0 text-slate-500" />
        {!isCompact && (
          <>
            <span className="truncate flex-1 text-left">{label}</span>
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
          </>
        )}
      </a>
    );

    return (
      <div className="flex flex-col h-full">
        {/* Top Row (Mobile Close or Desktop Collapse) */}
        <div
          className={`flex items-center ${isCompact ? 'justify-center' : 'justify-between'} px-3 py-2.5 border-b border-[#e2e6ec]`}
        >
          {!isCompact && (
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-[#28328c] truncate">Clinic Menu</div>
              <div className="text-[10px] text-slate-500 truncate">
                {activeProfile?.profileType === 'visiting'
                  ? `Visiting: ${activeProfile.city}`
                  : activeProfile?.city || 'Khamgaon'}
              </div>
            </div>
          )}
          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
            >
              {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Scrollable Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-1">
          {onOpenDoctorDesk && (
            <div className="pb-2">
              <button
                type="button"
                onClick={() => selectAndClose(() => onOpenDoctorDesk('register'))}
                title={isCompact ? 'New Patient' : undefined}
                className={`w-full min-h-[42px] flex items-center justify-center gap-2 rounded-xl bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-extrabold transition-colors cursor-pointer ${
                  isCompact ? 'px-0' : 'px-3'
                }`}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                {!isCompact && <span>New Patient</span>}
              </button>
            </div>
          )}

          <div className="space-y-0.5">
            <NavBtn
              icon={LayoutDashboard}
              label={
                activeStaff.role === 'doctor'
                  ? 'Patients Today'
                  : activeStaff.role === 'receptionist'
                    ? 'Reception Desk'
                    : 'Overview'
              }
              active={activeView === 'workspace'}
              badge={liveQueueCount}
              badgeTone="indigo"
              onClick={() => onSelectView('workspace')}
            />
            <NavBtn
              icon={CalendarIcon}
              label="Appointments"
              active={activeView === 'calendar'}
              badge={todayApptCount}
              badgeTone="sky"
              onClick={() => onSelectView('calendar')}
            />
            <NavBtn
              icon={Users}
              label="All Patients"
              active={activeView === 'patients'}
              badge={patientCount}
              badgeTone="indigo"
              onClick={() => onSelectView('patients')}
            />
            <NavBtn
              icon={BarChart3}
              label="Summary"
              active={activeView === 'reports'}
              onClick={() => onSelectView('reports')}
            />
          </div>

          {onOpenDoctorDesk && unpaidCount > 0 && (
            <div className="pt-2">
              <NavBtn
                icon={IndianRupee}
                label="Pending Bills"
                badge={unpaidCount}
                badgeTone="amber"
                onClick={() => onOpenDoctorDesk('billing')}
              />
            </div>
          )}

          {isCompact ? (
            <>
              <div className="my-2 mx-3 h-px bg-[#e2e6ec]" />
              <div className="space-y-0.5">
                <NavBtn
                  icon={Home}
                  label="Dashboard"
                  active={activeView === 'dashboard'}
                  onClick={() => onSelectView('dashboard')}
                />
                <NavBtn
                  icon={MessageSquareText}
                  label="Messages"
                  active={activeView === 'communications'}
                  onClick={() => onSelectView('communications')}
                />
                <NavBtn
                  icon={activeProfile?.profileType === 'visiting' ? Plane : Building2}
                  label="Clinic Profiles"
                  onClick={onOpenProfiles}
                />
                {onOpenCertificates && (
                  <NavBtn
                    icon={FileBadge2}
                    label="Certificates"
                    onClick={onOpenCertificates}
                  />
                )}
              </div>
            </>
          ) : (
            <div className="pt-3 mt-2 border-t border-[#e2e6ec]">
              <button
                type="button"
                onClick={() => setShowMore((prev) => !prev)}
                className="w-full px-3 py-2 flex items-center justify-between text-[11px] font-bold text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <span>More Tools</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`}
                />
              </button>
              {showMore && (
                <div className="space-y-0.5 mt-0.5">
                  <NavBtn
                    icon={Home}
                    label="Overview Dashboard"
                    active={activeView === 'dashboard'}
                    onClick={() => onSelectView('dashboard')}
                  />
                  <NavBtn
                    icon={MessageSquareText}
                    label="Messages & Follow-Ups"
                    active={activeView === 'communications'}
                    onClick={() => onSelectView('communications')}
                  />
                  <NavBtn
                    icon={activeProfile?.profileType === 'visiting' ? Plane : Building2}
                    label={
                      activeProfile?.profileType === 'visiting'
                        ? `Profiles (${activeProfile.city})`
                        : 'Clinic Profiles'
                    }
                    onClick={onOpenProfiles}
                  />
                  {onOpenCertificates && (
                    <NavBtn
                      icon={FileBadge2}
                      label="Certificates & Letters"
                      onClick={onOpenCertificates}
                    />
                  )}
                  <ExtLink icon={Monitor} label="Waiting TV Display" href="/display" />
                  <ExtLink icon={CalendarIcon} label="Online Booking Page" href="/book" />
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Bottom Staff & Sync Footer */}
        <div className="border-t border-[#e2e6ec] p-2.5 bg-slate-50/70 space-y-2">
          {!isCompact && (
            <div className="px-1">
              <div className="text-xs font-bold text-slate-900 truncate">{activeStaff.name}</div>
              <div className="text-[10px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    syncHealthy ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="truncate">{syncLabel}</span>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => selectAndClose(onLockSwitch)}
            title={isCompact ? 'Switch Desk' : undefined}
            className={`w-full flex items-center justify-center gap-1.5 rounded-lg bg-[#28328c] hover:bg-[#1d256b] text-white text-xs font-bold py-2 transition-colors cursor-pointer`}
          >
            <Lock className="w-3.5 h-3.5 shrink-0" />
            {!isCompact && <span>Switch Desk</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        className={`hidden md:block shrink-0 bg-white border-r border-[#e2e6ec] sticky top-14 h-[calc(100dvh-3.5rem)] transition-all duration-200 ${
          collapsed ? 'w-[70px]' : 'w-[236px]'
        }`}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Clinic navigation menu">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[2px] practo-backdrop-fade"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] bg-white h-[100dvh] shadow-2xl practo-drawer-left pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            {renderNavContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}
