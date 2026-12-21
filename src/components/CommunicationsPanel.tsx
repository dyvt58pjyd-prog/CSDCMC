import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  MessageCircle,
  Send,
  Star,
} from 'lucide-react';
import type {
  AppointmentRecord,
  ClinicProfileRecord,
  PatientCommunicationRecord,
  VisitRecord,
} from '../types/clinic.ts';
import { getTodayYmd } from '../utils/clinicLogic.ts';

interface CommunicationsPanelProps {
  visits: VisitRecord[];
  appointments: AppointmentRecord[];
  activeProfile: ClinicProfileRecord | null;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

export function CommunicationsPanel({
  visits,
  appointments,
  activeProfile,
  staffFetch,
}: CommunicationsPanelProps) {
  const today = getTodayYmd();
  const [tab, setTab] = useState<'followups' | 'reminders' | 'feedback' | 'history'>('followups');
  const [logs, setLogs] = useState<PatientCommunicationRecord[]>([]);
  const [ratingTarget, setRatingTarget] = useState<VisitRecord | null>(null);
  const [rating, setRating] = useState(5);
  const [feedbackText, setFeedbackText] = useState('');

  const clinicName = activeProfile?.name || 'Chaudhari Skin & Dental Care Clinic';
  const clinicCity = activeProfile?.city || 'Khamgaon';
  const clinicPhone = activeProfile?.phone || '';

  const loadLogs = useCallback(async () => {
    const res = await staffFetch('/api/communications');
    if (res.ok) {
      const d = (await res.json()) as { communications?: PatientCommunicationRecord[] };
      setLogs(d.communications ?? []);
    }
  }, [staffFetch]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const followUps = useMemo(
    () =>
      visits
        .filter((v) => v.followUpDate && v.followUpDate >= today)
        .sort((a, b) => a.followUpDate.localeCompare(b.followUpDate))
        .slice(0, 40),
    [visits, today],
  );

  const upcomingAppts = useMemo(
    () =>
      appointments
        .filter((a) => a.status === 'scheduled' && a.appointmentDate >= today)
        .sort((a, b) => a.appointmentDate.localeCompare(b.appointmentDate))
        .slice(0, 40),
    [appointments, today],
  );

  const completedVisits = useMemo(
    () => visits.filter((v) => v.status === 'completed').slice(0, 30),
    [visits],
  );

  const sendWhatsApp = async (params: {
    patientId: number;
    patientName: string;
    phone: string;
    templateType: 'reminder' | 'follow_up' | 'feedback';
    message: string;
  }) => {
    await staffFetch('/api/communications', {
      method: 'POST',
      body: JSON.stringify({
        patientId: params.patientId,
        patientName: params.patientName,
        phone: params.phone,
        clinicProfileId: activeProfile?.id ?? null,
        channel: 'whatsapp',
        templateType: params.templateType,
        message: params.message,
        status: 'sent',
      }),
    });
    const digits = params.phone.replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    if (waPhone) {
      window.open(
        `https://wa.me/${waPhone}?text=${encodeURIComponent(params.message)}`,
        '_blank',
        'noopener,noreferrer',
      );
    }
    await loadLogs();
  };

  const saveFeedback = async () => {
    if (!ratingTarget) return;
    await staffFetch('/api/communications', {
      method: 'POST',
      body: JSON.stringify({
        patientId: ratingTarget.patientId,
        patientName: ratingTarget.patient.fullName,
        phone: ratingTarget.patient.phone,
        clinicProfileId: activeProfile?.id ?? null,
        channel: 'in_app',
        templateType: 'feedback',
        message: `Patient rating: ${rating}/5`,
        rating,
        feedbackText,
        status: 'logged',
      }),
    });
    setRatingTarget(null);
    setFeedbackText('');
    setRating(5);
    await loadLogs();
  };

  return (
    <div className="bg-white rounded-xl border border-[#e2e6ec] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#e2e6ec] bg-slate-50">
        <div>
          <h3 className="text-sm font-bold text-[#28328c]">Patient Communication & Feedback</h3>
          <p className="text-[11px] text-slate-500">
            Messages use active profile: <strong>{clinicName} ({clinicCity})</strong>
          </p>
        </div>
        <div className="flex gap-1 overflow-x-auto">
          {[
            { id: 'followups' as const, label: `Follow-Ups (${followUps.length})` },
            { id: 'reminders' as const, label: `Reminders (${upcomingAppts.length})` },
            { id: 'feedback' as const, label: 'Feedback' },
            { id: 'history' as const, label: `History (${logs.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[#199fd9] text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        {tab === 'followups' && (
          <div className="space-y-2">
            {followUps.length === 0 ? (
              <p className="text-xs text-slate-400">No upcoming follow-ups scheduled yet.</p>
            ) : (
              followUps.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e2e6ec] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800">{v.patient.fullName}</div>
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <CalendarClock className="h-3 w-3 text-[#199fd9]" />
                      Follow-up: <strong>{v.followUpDate}</strong> · {v.patient.phone}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void sendWhatsApp({
                        patientId: v.patientId,
                        patientName: v.patient.fullName,
                        phone: v.patient.phone,
                        templateType: 'follow_up',
                        message: `Namaste ${v.patient.fullName}, your follow-up visit at ${clinicName} (${clinicCity}) is due on ${v.followUpDate}.${clinicPhone ? ` Call: ${clinicPhone}` : ''} Thank you!`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white font-bold"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Send Follow-Up
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'reminders' && (
          <div className="space-y-2">
            {upcomingAppts.length === 0 ? (
              <p className="text-xs text-slate-400">No upcoming scheduled appointments.</p>
            ) : (
              upcomingAppts.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e2e6ec] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800">{a.patient.fullName}</div>
                    <div className="text-[11px] text-slate-500">
                      {a.appointmentDate} · {a.timeSlot} · {a.patient.phone}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void sendWhatsApp({
                        patientId: a.patientId,
                        patientName: a.patient.fullName,
                        phone: a.patient.phone,
                        templateType: 'reminder',
                        message: `Namaste ${a.patient.fullName}, reminder for your appointment at ${clinicName} (${clinicCity}) on ${a.appointmentDate} at ${a.timeSlot}.${activeProfile?.address ? `\nAddress: ${activeProfile.address}` : ''}`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25D366] hover:bg-[#1fb858] text-white font-bold"
                  >
                    <Send className="h-3.5 w-3.5" /> Send Reminder
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'feedback' && (
          <div className="space-y-2">
            {ratingTarget && (
              <div className="rounded-xl bg-[#e8f6fd]/60 border border-[#199fd9]/30 p-3 space-y-2 text-xs mb-3">
                <div className="font-bold text-[#28328c]">
                  Record Feedback — {ratingTarget.patient.fullName}
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" onClick={() => setRating(n)}>
                      <Star
                        className={`h-5 w-5 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`}
                      />
                    </button>
                  ))}
                </div>
                <input
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Optional patient comment..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void saveFeedback()}
                    className="px-3 py-1.5 rounded-lg bg-[#199fd9] text-white font-bold"
                  >
                    Save Rating
                  </button>
                  <button
                    type="button"
                    onClick={() => setRatingTarget(null)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {completedVisits.length === 0 ? (
              <p className="text-xs text-slate-400">No completed visits yet.</p>
            ) : (
              completedVisits.map((v) => (
                <div
                  key={v.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e2e6ec] px-3 py-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-800">{v.patient.fullName}</div>
                    <div className="text-[11px] text-slate-500">
                      Visited {v.visitDate} · {v.patient.phone}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setRatingTarget(v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 font-bold"
                    >
                      <Star className="h-3.5 w-3.5" /> Record Rating
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void sendWhatsApp({
                          patientId: v.patientId,
                          patientName: v.patient.fullName,
                          phone: v.patient.phone,
                          templateType: 'feedback',
                          message: `Namaste ${v.patient.fullName}, thank you for visiting ${clinicName} (${clinicCity})! How was your experience? Reply 1-5 stars to share your feedback.`,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#25D366] text-white font-bold"
                    >
                      <MessageCircle className="h-3.5 w-3.5" /> Ask Feedback
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-1.5 max-h-80 overflow-y-auto">
            {logs.length === 0 ? (
              <p className="text-xs text-slate-400">No messages or feedback logged yet.</p>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="rounded-lg border border-[#e2e6ec] px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      {l.patientName || `Patient #${l.patientId}`}
                    </span>
                    <span className="text-[10px] font-bold uppercase rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">
                      {l.templateType} · {l.channel}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1">{l.message}</p>
                  {l.rating != null && (
                    <div className="mt-1 text-[11px] font-bold text-amber-600">
                      ★ {l.rating}/5 {l.feedbackText ? `— ${l.feedbackText}` : ''}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
