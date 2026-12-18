import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Copy, ExternalLink, Plus, X } from 'lucide-react';
import type {
  AppointmentRecord,
  Department,
  PatientRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import {
  CLINIC_TIME_SLOTS,
  formatToken,
  getDoctorShortName,
  getStatusLabel,
  getTodayYmd,
} from '../utils/clinicLogic.ts';

interface AppointmentsTabProps {
  staffList: StaffProfile[];
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  visits: VisitRecord[];
  restrictedDoctorCode?: string;
  onBookAppointment: (payload: {
    patientId: number;
    department: Department;
    doctorCode: string;
    appointmentDate: string;
    timeSlot: string;
    reason?: string;
  }) => Promise<void>;
  onCheckInAppointment: (appointmentId: number) => Promise<void>;
  onCancelAppointment: (appointmentId: number) => Promise<void>;
}

export function AppointmentsTab({
  staffList,
  patients,
  appointments,
  restrictedDoctorCode,
  onBookAppointment,
  onCheckInAppointment,
  onCancelAppointment,
}: AppointmentsTabProps) {
  const doctors = useMemo(
    () =>
      staffList.filter(
        (s) =>
          s.isActive &&
          s.role === 'doctor' &&
          (!restrictedDoctorCode || s.code === restrictedDoctorCode),
      ),
    [staffList, restrictedDoctorCode],
  );

  const initialDepartment: Department =
    doctors[0]?.department === 'dental' ? 'dental' : 'skin';

  const [patientId, setPatientId] = useState('');
  const [department, setDepartment] = useState<Department>(initialDepartment);
  const [doctorCode, setDoctorCode] = useState('');
  const [appointmentDate, setAppointmentDate] = useState(getTodayYmd());
  const [timeSlot, setTimeSlot] = useState<string>(CLINIC_TIME_SLOTS[0]);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [copiedBookingLink, setCopiedBookingLink] = useState(false);

  const bookingUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/book';
    return `${window.location.origin}/book`;
  }, []);

  const copyBookingLink = async () => {
    try {
      await navigator.clipboard.writeText(bookingUrl);
      setCopiedBookingLink(true);
      window.setTimeout(() => setCopiedBookingLink(false), 3000);
    } catch {
      setError('Copy failed. Please copy the link manually.');
    }
  };

  const deptDoctors = useMemo(
    () => doctors.filter((d) => d.department === department),
    [doctors, department],
  );
  const selectedDoctorCode = deptDoctors.some((d) => d.code === doctorCode)
    ? doctorCode
    : (deptDoctors[0]?.code ?? '');

  const sortedAppointments = useMemo(
    () =>
      [...appointments]
        .filter(
          (a) =>
            !restrictedDoctorCode || a.doctorCode === restrictedDoctorCode || a.department === department,
        )
        .sort((a, b) =>
          `${b.appointmentDate} ${b.timeSlot}`.localeCompare(`${a.appointmentDate} ${a.timeSlot}`),
        ),
    [appointments, restrictedDoctorCode, department],
  );

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || !selectedDoctorCode || !appointmentDate || !timeSlot) {
      setError('Select patient, doctor, date, and time slot.');
      return;
    }
    setError('');
    try {
      await onBookAppointment({
        patientId: Number(patientId),
        department,
        doctorCode: selectedDoctorCode,
        appointmentDate,
        timeSlot,
        reason: reason.trim() || undefined,
      });
      setPatientId('');
      setReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to book appointment');
    }
  };

  const runAction = async (id: number, fn: () => Promise<void>) => {
    setBusyId(id);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <section className="bg-teal-50 border border-teal-200 rounded-2xl p-4 space-y-2.5 text-xs">
        <div className="font-bold text-teal-900">Online Appointment Booking Link</div>
        <p className="text-teal-800">
          Share this link with patients on WhatsApp or SMS. New bookings from the link show up in
          this list automatically.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="px-3 py-2 bg-white border border-teal-200 rounded-xl font-mono-tabular text-teal-900 break-all">
            {bookingUrl}
          </code>
          <button
            type="button"
            onClick={() => void copyBookingLink()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            {copiedBookingLink ? 'Copied!' : 'Copy Link'}
          </button>
          <a
            href={bookingUrl}
            target="_blank"
            rel="noreferrer"
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-teal-300 bg-white hover:bg-teal-100 text-teal-900 font-semibold inline-flex items-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            Open
          </a>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-teal-700" aria-hidden="true" />
          <h2 className="text-base font-bold text-slate-900">Book Appointment</h2>
        </div>

        <form onSubmit={(e) => void handleBook(e)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
          <select
            aria-label="Appointment patient"
            required
            value={patientId}
            onChange={(e) => setPatientId(e.target.value)}
            className="lg:col-span-2 min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          >
            <option value="">Select patient...</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} · {p.uhid} · {p.phone}
              </option>
            ))}
          </select>

          <select
            aria-label="Appointment department"
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value as Department);
              setDoctorCode('');
            }}
            className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          >
            <option value="skin">Skin Section</option>
            <option value="dental">Dental Section</option>
          </select>

          <select
            aria-label="Appointment doctor"
            required
            value={selectedDoctorCode}
            onChange={(e) => setDoctorCode(e.target.value)}
            className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          >
            <option value="">Select doctor...</option>
            {deptDoctors.map((d) => (
              <option key={d.code} value={d.code}>
                {getDoctorShortName(d.code)}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Appointment date"
            required
            value={appointmentDate}
            onChange={(e) => setAppointmentDate(e.target.value)}
            className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          />

          <select
            aria-label="Appointment time slot"
            required
            value={timeSlot}
            onChange={(e) => setTimeSlot(e.target.value)}
            className="min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          >
            {CLINIC_TIME_SLOTS.map((slot) => (
              <option key={slot} value={slot}>
                {slot}
              </option>
            ))}
          </select>

          <input
            type="text"
            aria-label="Appointment reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason / follow-up note (optional)"
            className="lg:col-span-4 min-h-[40px] px-3 py-2 bg-white border border-slate-200 rounded-lg"
          />

          <button
            type="submit"
            className="lg:col-span-2 min-h-[40px] px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Book Appointment
          </button>
        </form>

        {error && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Scheduled Appointments</h2>
          <span className="text-xs text-slate-500">{sortedAppointments.length} total</span>
        </div>

        {sortedAppointments.length === 0 ? (
          <p className="px-5 py-8 text-xs text-slate-500 text-center">
            No appointments yet. Book a follow-up or scheduled visit above.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {sortedAppointments.map((appt) => (
              <div
                key={appt.id}
                className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">
                    {appt.patient?.fullName ?? `Patient #${appt.patientId}`}
                    <span className="ml-2 font-normal text-slate-500">
                      {appt.patient?.uhid ?? ''} · {appt.patient?.phone ?? ''}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      {appt.appointmentDate} · {appt.timeSlot}
                    </span>
                    <span>· {getDoctorShortName(appt.doctorCode)}</span>
                    <span>· {appt.department === 'skin' ? 'Skin' : 'Dental'}</span>
                    {appt.reason && <span>· {appt.reason}</span>}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      appt.status === 'checked_in'
                        ? 'bg-emerald-50 text-emerald-700'
                        : appt.status === 'cancelled'
                          ? 'bg-red-50 text-red-600'
                          : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {getStatusLabel(appt.status)}
                  </span>

                  {appt.status === 'scheduled' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === appt.id}
                        onClick={() => void runAction(appt.id, () => onCheckInAppointment(appt.id))}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Check In
                      </button>
                      <button
                        type="button"
                        disabled={busyId === appt.id}
                        onClick={() => void runAction(appt.id, () => onCancelAppointment(appt.id))}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
