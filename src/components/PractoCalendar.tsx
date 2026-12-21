import { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MessageCircle,
  Plus,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicProfileRecord,
  PatientRecord,
  StaffProfile,
} from '../types/clinic.ts';
import { CLINIC_TIME_SLOTS, getTodayYmd } from '../utils/clinicLogic.ts';

interface PractoCalendarProps {
  appointments: AppointmentRecord[];
  doctors: StaffProfile[];
  patients: PatientRecord[];
  activeProfile: ClinicProfileRecord | null;
  onCreateAppointment: (payload: {
    patientId: number;
    department: 'skin' | 'dental';
    doctorCode: string;
    appointmentDate: string;
    timeSlot: string;
    reason: string;
  }) => Promise<void>;
  onCheckInAppointment: (id: number) => Promise<void>;
  onCancelAppointment: (id: number) => Promise<void>;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

type ViewMode = 'day' | 'week' | 'month';

function addDays(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function getWeekDates(anchorYmd: string): string[] {
  const [y, m, d] = anchorYmd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0=Sun
  const start = addDays(anchorYmd, -dow);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function getMonthGrid(anchorYmd: string): string[] {
  const [y, m] = anchorYmd.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const startOffset = first.getDay();
  const firstYmd = `${y}-${String(m).padStart(2, '0')}-01`;
  const gridStart = addDays(firstYmd, -startOffset);
  return Array.from({ length: 35 }, (_, i) => addDays(gridStart, i));
}

function formatReadableDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatMonthLabel(ymd: string): string {
  const [y, m] = ymd.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

const STATUS_STYLE: Record<AppointmentRecord['status'], string> = {
  scheduled: 'bg-[#e8f6fd] border-[#199fd9] text-[#0c5d82]',
  checked_in: 'bg-emerald-50 border-emerald-500 text-emerald-900',
  cancelled: 'bg-slate-100 border-slate-300 text-slate-500 line-through',
};

export function PractoCalendar({
  appointments,
  doctors,
  patients,
  activeProfile,
  onCreateAppointment,
  onCheckInAppointment,
  onCancelAppointment,
  staffFetch,
}: PractoCalendarProps) {
  const today = getTodayYmd();
  const [view, setView] = useState<ViewMode>('day');
  const [selectedDate, setSelectedDate] = useState(today);
  const [doctorFilter, setDoctorFilter] = useState<string>('all');
  const [selectedAppt, setSelectedAppt] = useState<AppointmentRecord | null>(null);
  const [bookingSlot, setBookingSlot] = useState<{
    date: string;
    timeSlot: string;
    doctorCode: string;
  } | null>(null);
  const [bookingPatientId, setBookingPatientId] = useState<number>(patients[0]?.id ?? 0);
  const [bookingReason, setBookingReason] = useState('');
  const [patientSearch, setPatientSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const visibleDoctors = useMemo(
    () =>
      doctorFilter === 'all'
        ? doctors
        : doctors.filter((d) => d.code === doctorFilter),
    [doctors, doctorFilter],
  );

  const filteredPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients.slice(0, 30);
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.phone.includes(q) ||
          p.uhid.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [patients, patientSearch]);

  const apptsByKey = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const a of appointments) {
      if (doctorFilter !== 'all' && a.doctorCode !== doctorFilter) continue;
      const key = `${a.appointmentDate}|${a.doctorCode}|${a.timeSlot}`;
      const list = map.get(key) ?? [];
      list.push(a);
      map.set(key, list);
    }
    return map;
  }, [appointments, doctorFilter]);

  const apptsByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>();
    for (const a of appointments) {
      if (doctorFilter !== 'all' && a.doctorCode !== doctorFilter) continue;
      const list = map.get(a.appointmentDate) ?? [];
      list.push(a);
      map.set(a.appointmentDate, list);
    }
    return map;
  }, [appointments, doctorFilter]);

  const shiftDate = (dir: -1 | 1) => {
    if (view === 'day') setSelectedDate((d) => addDays(d, dir));
    else if (view === 'week') setSelectedDate((d) => addDays(d, dir * 7));
    else setSelectedDate((d) => addDays(d, dir * 30));
  };

  const openQuickBook = (date: string, timeSlot: string, doctorCode: string) => {
    setBookingSlot({ date, timeSlot, doctorCode });
    setBookingPatientId(patients[0]?.id ?? 0);
    setBookingReason('');
    setPatientSearch('');
  };

  const submitQuickBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingSlot || !bookingPatientId) return;
    const doc = doctors.find((d) => d.code === bookingSlot.doctorCode);
    setBusy(true);
    try {
      await onCreateAppointment({
        patientId: bookingPatientId,
        department: doc?.department === 'dental' ? 'dental' : 'skin',
        doctorCode: bookingSlot.doctorCode,
        appointmentDate: bookingSlot.date,
        timeSlot: bookingSlot.timeSlot,
        reason: bookingReason.trim() || 'Consultation',
      });
      setBookingSlot(null);
    } finally {
      setBusy(false);
    }
  };

  const sendWhatsAppReminder = async (a: AppointmentRecord) => {
    const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
    const cityLabel = activeProfile?.city ? ` (${activeProfile.city})` : '';
    const addressLine = activeProfile?.address ? `\nAddress: ${activeProfile.address}` : '';
    const msg = `Namaste ${a.patient.fullName},\nThis is a friendly reminder for your appointment at ${clinicName}${cityLabel} on ${a.appointmentDate} at ${a.timeSlot}.${addressLine}\nPlease reply if you need to reschedule.`;
    const digits = a.patient.phone.replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    await staffFetch('/api/communications', {
      method: 'POST',
      body: JSON.stringify({
        patientId: a.patientId,
        patientName: a.patient.fullName,
        phone: a.patient.phone,
        clinicProfileId: activeProfile?.id ?? null,
        channel: 'whatsapp',
        templateType: 'reminder',
        message: msg,
        status: 'sent',
      }),
    }).catch(() => undefined);
    if (waPhone) {
      window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const dayAppts = apptsByDate.get(selectedDate) ?? [];
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const monthDates = useMemo(() => getMonthGrid(selectedDate), [selectedDate]);
  const activeMonth = selectedDate.slice(0, 7);

  return (
    <div className="bg-white rounded-xl border border-[#e2e6ec] shadow-sm overflow-hidden">
      {/* Practo Calendar Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#e2e6ec] bg-white">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(today)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Today
          </button>
          <div className="flex items-center rounded-lg border border-slate-300 overflow-hidden">
            <button
              type="button"
              onClick={() => shiftDate(-1)}
              className="p-1.5 hover:bg-slate-50 text-slate-600"
              aria-label="Previous"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => shiftDate(1)}
              className="p-1.5 hover:bg-slate-50 text-slate-600 border-l border-slate-300"
              aria-label="Next"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 ml-1">
            <CalendarIcon className="h-4 w-4 text-[#199fd9]" />
            <span className="text-sm font-bold text-slate-800">
              {view === 'month' ? formatMonthLabel(selectedDate) : formatReadableDate(selectedDate)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-[#199fd9] focus:outline-none"
          >
            <option value="all">All Doctors ({doctors.length})</option>
            {doctors.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name} ({d.department === 'dental' ? 'Dental' : 'Skin'})
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg border border-slate-300 p-0.5 bg-slate-100">
            {(['day', 'week', 'month'] as ViewMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setView(m)}
                className={`px-3 py-1 rounded-md text-xs font-bold capitalize transition-colors ${
                  view === m
                    ? 'bg-[#199fd9] text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              openQuickBook(selectedDate, CLINIC_TIME_SLOTS[0], visibleDoctors[0]?.code ?? doctors[0]?.code ?? '')
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold"
          >
            <Plus className="h-3.5 w-3.5" /> Add Appointment
          </button>
        </div>
      </div>

      {/* Day View — Doctor Columns + Time Slots */}
      {view === 'day' && (
        <div className="overflow-x-auto">
          <div
            className="min-w-[680px]"
            style={{
              display: 'grid',
              gridTemplateColumns: `88px repeat(${Math.max(1, visibleDoctors.length)}, minmax(220px, 1fr))`,
            }}
          >
            {/* Header Row */}
            <div className="sticky top-0 z-10 bg-slate-50 border-b border-r border-[#e2e6ec] p-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
              <Clock className="h-3 w-3" /> Time
            </div>
            {visibleDoctors.map((doc) => {
              const docCount = dayAppts.filter((a) => a.doctorCode === doc.code && a.status !== 'cancelled').length;
              return (
                <div
                  key={doc.code}
                  className="sticky top-0 z-10 bg-slate-50 border-b border-r border-[#e2e6ec] px-3 py-2 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-bold text-[#28328c]">{doc.name}</div>
                    <div className="text-[10px] text-slate-500 capitalize">
                      {doc.department === 'dental' ? 'Dental Care' : 'Dermatology / Skin'}
                    </div>
                  </div>
                  <span className="rounded-full bg-[#e8f6fd] text-[#0c5d82] px-2 py-0.5 text-[10px] font-bold">
                    {docCount} appt
                  </span>
                </div>
              );
            })}

            {/* Time Slots */}
            {CLINIC_TIME_SLOTS.map((slot) => (
              <div key={slot} className="contents">
                <div className="border-b border-r border-[#e2e6ec] px-2.5 py-2.5 text-[11px] font-mono-tabular font-semibold text-slate-500 bg-slate-50/50">
                  {slot}
                </div>
                {visibleDoctors.map((doc) => {
                  const key = `${selectedDate}|${doc.code}|${slot}`;
                  const list = apptsByKey.get(key) ?? [];
                  return (
                    <div
                      key={key}
                      onClick={() => {
                        if (list.length === 0) openQuickBook(selectedDate, slot, doc.code);
                      }}
                      className="border-b border-r border-[#e2e6ec] p-1.5 min-h-[54px] hover:bg-[#f0f9ff] transition-colors cursor-pointer group"
                    >
                      {list.length === 0 ? (
                        <div className="h-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <span className="text-[10px] font-semibold text-[#199fd9] flex items-center gap-1">
                            <Plus className="h-3 w-3" /> Book
                          </span>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {list.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedAppt(a);
                              }}
                              className={`w-full text-left rounded-md border-l-4 px-2 py-1.5 text-[11px] transition-shadow hover:shadow-sm ${STATUS_STYLE[a.status]}`}
                            >
                              <div className="font-bold truncate">{a.patient.fullName}</div>
                              <div className="text-[10px] opacity-80 truncate">
                                {a.reason || 'Consultation'} · {a.status.replace('_', ' ')}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Week View */}
      {view === 'week' && (
        <div className="overflow-x-auto">
          <div className="grid grid-cols-7 min-w-[840px] divide-x divide-[#e2e6ec]">
            {weekDates.map((ymd) => {
              const list = (apptsByDate.get(ymd) ?? []).sort((a, b) => a.timeSlot.localeCompare(b.timeSlot));
              const isToday = ymd === today;
              const dt = new Date(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
              return (
                <div key={ymd} className="min-h-[380px] flex flex-col">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(ymd);
                      setView('day');
                    }}
                    className={`px-2 py-2.5 border-b border-[#e2e6ec] text-center hover:bg-slate-50 ${
                      isToday ? 'bg-[#e8f6fd]' : 'bg-slate-50/70'
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase text-slate-500">
                      {dt.toLocaleDateString('en-IN', { weekday: 'short' })}
                    </div>
                    <div
                      className={`text-sm font-extrabold mt-0.5 ${
                        isToday ? 'text-[#199fd9]' : 'text-slate-800'
                      }`}
                    >
                      {dt.getDate()}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400">
                      {list.filter((x) => x.status !== 'cancelled').length} appts
                    </div>
                  </button>
                  <div className="p-1.5 space-y-1.5 flex-1">
                    {list.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAppt(a)}
                        className={`w-full text-left rounded-md border-l-3 px-2 py-1.5 text-[11px] ${STATUS_STYLE[a.status]}`}
                      >
                        <div className="font-mono-tabular text-[10px] font-bold">{a.timeSlot}</div>
                        <div className="font-bold truncate">{a.patient.fullName}</div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Month View */}
      {view === 'month' && (
        <div>
          <div className="grid grid-cols-7 bg-slate-50 border-b border-[#e2e6ec] text-center text-[11px] font-bold text-slate-500 py-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-[#e2e6ec]">
            {monthDates.map((ymd) => {
              const list = apptsByDate.get(ymd) ?? [];
              const inMonth = ymd.slice(0, 7) === activeMonth;
              const isToday = ymd === today;
              return (
                <button
                  key={ymd}
                  type="button"
                  onClick={() => {
                    setSelectedDate(ymd);
                    setView('day');
                  }}
                  className={`min-h-[60px] sm:min-h-[88px] p-1 sm:p-2 text-left hover:bg-[#f0f9ff] transition-colors flex flex-col justify-between ${
                    inMonth ? 'bg-white' : 'bg-slate-50/70 text-slate-400'
                  }`}
                >
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                      isToday ? 'bg-[#199fd9] text-white' : 'text-slate-700'
                    }`}
                  >
                    {Number(ymd.slice(8, 10))}
                  </span>
                  {list.length > 0 && (
                    <div className="space-y-0.5 mt-1">
                      <span className="inline-block rounded-full bg-[#e8f6fd] text-[#0c5d82] px-2 py-0.5 text-[10px] font-bold">
                        {list.filter((x) => x.status !== 'cancelled').length} booked
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Selected Appointment Quick Drawer Modal */}
      {selectedAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-[#e2e6ec] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 bg-[#28328c] text-white">
              <div>
                <div className="text-sm font-bold">{selectedAppt.patient.fullName}</div>
                <div className="text-[11px] text-white/75">
                  {selectedAppt.appointmentDate} · {selectedAppt.timeSlot}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAppt(null)}
                className="p-1 hover:bg-white/15 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-lg p-3 border border-[#e2e6ec]">
                <div>
                  <span className="text-slate-500">UHID</span>
                  <div className="font-mono-tabular font-bold text-slate-800">{selectedAppt.patient.uhid}</div>
                </div>
                <div>
                  <span className="text-slate-500">Phone</span>
                  <div className="font-mono-tabular font-bold text-slate-800">{selectedAppt.patient.phone}</div>
                </div>
                <div>
                  <span className="text-slate-500">Doctor</span>
                  <div className="font-bold text-slate-800">
                    {doctors.find((d) => d.code === selectedAppt.doctorCode)?.name || selectedAppt.doctorCode}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Status</span>
                  <div className="font-bold capitalize text-slate-800">{selectedAppt.status.replace('_', ' ')}</div>
                </div>
                <div className="col-span-2">
                  <span className="text-slate-500">Reason</span>
                  <div className="font-semibold text-slate-800">{selectedAppt.reason || 'Consultation'}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {selectedAppt.status === 'scheduled' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onCheckInAppointment(selectedAppt.id);
                      setSelectedAppt(null);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Check In to Queue
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void sendWhatsAppReminder(selectedAppt)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white font-bold"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> Remind
                </button>
                {selectedAppt.status === 'scheduled' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onCancelAppointment(selectedAppt.id);
                      setSelectedAppt(null);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Book Modal */}
      {bookingSlot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={submitQuickBook}
            className="w-full max-w-md rounded-xl bg-white shadow-2xl border border-[#e2e6ec] overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 bg-[#28328c] text-white">
              <div>
                <div className="text-sm font-bold">Quick Book Appointment</div>
                <div className="text-[11px] text-white/75">
                  {bookingSlot.date} · {bookingSlot.timeSlot}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBookingSlot(null)}
                className="p-1 hover:bg-white/15 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-slate-600">Search Patient</span>
                <input
                  value={patientSearch}
                  onChange={(e) => setPatientSearch(e.target.value)}
                  placeholder="Name, phone, or UHID..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">Select Patient *</span>
                <select
                  required
                  value={bookingPatientId}
                  onChange={(e) => setBookingPatientId(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                >
                  {filteredPatients.length === 0 && <option value="">No patients found</option>}
                  {filteredPatients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} — {p.phone} ({p.uhid})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-600">Doctor</span>
                  <select
                    value={bookingSlot.doctorCode}
                    onChange={(e) =>
                      setBookingSlot((s) => (s ? { ...s, doctorCode: e.target.value } : null))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
                  >
                    {doctors.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-600">Time Slot</span>
                  <select
                    value={bookingSlot.timeSlot}
                    onChange={(e) =>
                      setBookingSlot((s) => (s ? { ...s, timeSlot: e.target.value } : null))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-2 text-xs focus:border-[#199fd9] focus:outline-none"
                  >
                    {CLINIC_TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="font-semibold text-slate-600">Reason / Chief Complaint</span>
                <input
                  value={bookingReason}
                  onChange={(e) => setBookingReason(e.target.value)}
                  placeholder="e.g. Acne follow-up, Tooth pain, Scaling..."
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#199fd9] focus:outline-none"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookingSlot(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !bookingPatientId}
                  className="px-4 py-2 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white font-bold disabled:opacity-60"
                >
                  {busy ? 'Booking...' : 'Confirm Booking'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
