import { useEffect, useState } from 'react';
import { Stethoscope } from 'lucide-react';
import { formatToken } from '../utils/clinicLogic.ts';

interface DisplayDoctor {
  code: string;
  name: string;
  credentials: string;
  department: string;
  currentToken: number | null;
  currentPatientName: string | null;
  waitingTokens: number[];
}

interface TokenDisplayPayload {
  clinic: { name: string; location: string };
  today: string;
  generatedAt: string;
  doctors: DisplayDoctor[];
}

export function TokenDisplayScreen() {
  const [payload, setPayload] = useState<TokenDisplayPayload | null>(null);
  const [error, setError] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch('/api/public/token-display', { cache: 'no-store' });
        const data = (await res.json()) as TokenDisplayPayload & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Unable to load token display');
        if (alive) {
          setPayload(data);
          setError('');
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to load token display');
      }
    };
    void load();
    const dataTimer = window.setInterval(() => void load(), 5000);
    const clockTimer = window.setInterval(() => setNow(new Date()), 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      window.clearInterval(dataTimer);
      window.clearInterval(clockTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const clock = now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  const dateLabel = now.toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-white p-4 sm:p-6 flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="min-w-0">
          <div className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.2em] text-teal-300">
            Live OPD Token Display
            <span className="block normal-case tracking-normal font-medium text-[12px] sm:text-sm mt-0.5">
              थेट ओपीडी टोकन प्रदर्शन
            </span>
          </div>
          <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight mt-1">
            {payload?.clinic.name ?? 'Chaudhari Skin and Dental Care Multispeciality Clinic'}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {payload?.clinic.location ?? 'Khamgaon, Maharashtra'}
            <span className="block text-[12px]">खामगाव, महाराष्ट्र</span>
          </p>
        </div>
        <div className="text-left sm:text-right">
          <div className="font-mono-tabular text-2xl sm:text-4xl font-extrabold text-white leading-none">
            {clock}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-400 mt-1">{dateLabel}</div>
          <div className="text-[11px] text-teal-300 mt-1 inline-flex items-center gap-1.5">
            <span
              className={`inline-block w-2 h-2 rounded-full ${
                error ? 'bg-red-400' : 'bg-teal-400 animate-pulse'
              }`}
              aria-hidden="true"
            />
            {error ? 'Reconnecting... / पुन्हा जोडत आहे...' : 'Updates automatically every 5 seconds / प्रत्येक ५ सेकंदाला अपडेट'}
          </div>
        </div>
      </header>

      {error && !payload && (
        <div className="bg-red-500/10 border border-red-400/30 rounded-2xl p-4 text-sm text-red-200">
          {error}. Retrying automatically... / पुन्हा प्रयत्न सुरू आहे...
        </div>
      )}

      {!payload && !error && (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
          Loading today&apos;s OPD tokens... / आजचे ओपीडी टोकन लोड होत आहेत...
        </div>
      )}

      {payload && (
        <main className="flex-1 grid grid-cols-1 md:grid-cols-3 gap-4 content-start">
          {payload.doctors.length === 0 && (
            <div className="col-span-full text-center text-slate-400 py-16">
              No doctors are available for display right now. / सध्या कोणतेही डॉक्टर उपलब्ध नाहीत.
            </div>
          )}
          {payload.doctors.map((doc) => {
            const isDental = doc.department === 'dental';
            return (
              <section
                key={doc.code}
                className="rounded-3xl bg-white/[0.06] border border-white/10 p-4 sm:p-5 flex flex-col gap-4 backdrop-blur-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                        isDental ? 'bg-indigo-500/20 text-indigo-300' : 'bg-teal-500/20 text-teal-300'
                      }`}
                    >
                      <Stethoscope className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm sm:text-base font-bold leading-tight">{doc.name}</h2>
                      <p className="text-[11px] text-slate-400 leading-tight mt-0.5">
                        {doc.credentials || (isDental ? 'Dental Surgeon' : 'Dermatologist')}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 text-[10px] sm:text-xs font-bold uppercase tracking-wider px-3 py-1.5 rounded-full ${
                      isDental
                        ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/30'
                        : 'bg-teal-500/20 text-teal-200 border border-teal-400/30'
                    }`}
                  >
                    {isDental ? 'Dental / दंत' : 'Skin / त्वचा'}
                  </span>
                </div>

                <div className="text-center py-3 rounded-2xl bg-slate-950/60 border border-white/10">
                  <div className="text-[11px] sm:text-xs uppercase tracking-[0.25em] text-slate-400 font-semibold">
                    Now in Cabin
                    <span className="block normal-case tracking-normal text-[12px] mt-0.5">
                      आता केबिनमध्ये
                    </span>
                  </div>
                  {doc.currentToken != null ? (
                    <div
                      className={`font-mono-tabular font-extrabold text-5xl sm:text-6xl leading-none mt-2 ${
                        isDental ? 'text-indigo-300' : 'text-teal-300'
                      }`}
                    >
                      {formatToken(doc.department, doc.currentToken)}
                    </div>
                  ) : (
                    <>
                      <div className="font-mono-tabular font-extrabold text-4xl sm:text-5xl leading-none mt-2 text-slate-600">
                        --
                      </div>
                      <div className="text-xs text-slate-400 mt-2">
                        Cabin is free / केबिन रिकामी आहे
                      </div>
                    </>
                  )}
                  {doc.currentPatientName && (
                    <>
                      <div className="text-xl sm:text-3xl font-extrabold text-white mt-2 leading-tight break-words">
                        {doc.currentPatientName}
                      </div>
                      <div className="text-sm sm:text-lg text-slate-200 font-semibold mt-2">
                        Examining Doctor: {doc.name}
                        <span className="block text-xs sm:text-sm font-normal text-slate-400">
                          तपासणी करणारे डॉक्टर: {doc.name}
                        </span>
                      </div>
                      <div className="text-xs sm:text-sm text-slate-400 mt-1">
                        Patient is now in the cabin / रुग्ण आता केबिनमध्ये आहे
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <div className="text-[11px] sm:text-xs uppercase tracking-wider text-slate-400 font-semibold mb-2">
                    Up Next
                    <span className="block normal-case tracking-normal text-[12px] mt-0.5">
                      पुढील टोकन
                    </span>
                  </div>
                  {doc.waitingTokens.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      No waiting tokens. / प्रतीक्षेत टोकन नाहीत.
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {doc.waitingTokens.map((token, idx) => (
                        <span
                          key={token}
                          className={`font-mono-tabular font-bold text-sm sm:text-lg px-3.5 py-2 rounded-xl border ${
                            idx === 0
                              ? 'bg-white text-slate-900 border-white'
                              : 'bg-white/5 text-slate-200 border-white/10'
                          }`}
                        >
                          {formatToken(doc.department, token)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </main>
      )}

      <footer className="border-t border-white/10 pt-3 text-center text-[11px] sm:text-xs text-slate-400">
        Please keep your token ready and wait near the reception until your token is called.
        <span className="block text-[12px] mt-0.5">
          कृपया तुमचे टोकन तयार ठेवा आणि तुमचे टोकन बोलावले जाईपर्यंत रिसेप्शनजवळ थांबा.
        </span>
      </footer>
    </div>
  );
}
