import { useEffect, useState } from 'react';
import { formatInr } from '../utils/clinicLogic.ts';

interface UpiQrCardProps {
  amount: number;
  note?: string;
  compact?: boolean;
  doctorCode?: string;
}

export function UpiQrCard({ amount, note, compact = false, doctorCode }: UpiQrCardProps) {
  const [upi, setUpi] = useState<{
    upiId: string;
    payeeName: string;
    isDoctorSpecific?: boolean;
  } | null>(null);
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    const qs = doctorCode ? `?doctorCode=${encodeURIComponent(doctorCode)}` : '';
    (async () => {
      try {
        const res = await fetch(`/api/public/upi${qs}`);
        const data = (await res.json()) as {
          upiId?: string;
          payeeName?: string;
          isDoctorSpecific?: boolean;
          error?: string;
        };
        if (!res.ok) throw new Error(data.error || 'Unable to load UPI details');
        if (alive) {
          setUpi({
            upiId: data.upiId ?? '',
            payeeName: data.payeeName || 'Chaudhari Skin & Dental Care Clinic',
            isDoctorSpecific: Boolean(data.isDoctorSpecific),
          });
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'Unable to load UPI details');
      }
    })();
    return () => {
      alive = false;
    };
  }, [doctorCode]);

  useEffect(() => {
    let alive = true;
    const upiId = upi?.upiId ?? '';
    if (!upiId || amount <= 0) {
      setQr('');
      return;
    }
    const uri =
      `upi://pay?pa=${encodeURIComponent(upiId)}` +
      `&pn=${encodeURIComponent(upi?.payeeName || 'Clinic')}` +
      `&am=${amount.toFixed(2)}&cu=INR` +
      (note ? `&tn=${encodeURIComponent(note)}` : '');
    void (async () => {
      try {
        const QRCode = (await import('qrcode')).default;
        const url = await QRCode.toDataURL(uri, {
          width: 360,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (alive) setQr(url);
      } catch {
        if (alive) setQr('');
      }
    })();
    return () => {
      alive = false;
    };
  }, [upi, amount, note]);

  if (error) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-800 text-center">
        {error}
      </div>
    );
  }

  if (!upi) {
    return (
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-[11px] text-slate-500 text-center">
        Loading UPI QR...
      </div>
    );
  }

  if (!upi.upiId) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-[11px] text-amber-800 text-center">
        UPI ID is not set. Add it in Super Admin → Overview → UPI Payment Settings.
      </div>
    );
  }

  if (amount <= 0) {
    return null;
  }

  return (
    <div
      className={`bg-white border border-slate-200 rounded-2xl text-center space-y-1.5 ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      <div className="text-[11px] font-semibold text-slate-700 uppercase tracking-wide">
        Scan to pay via UPI
      </div>
      {qr ? (
        <img
          src={qr}
          alt={`UPI QR code for ${formatInr(amount)}`}
          className={`mx-auto rounded-xl border border-slate-200 bg-white ${
            compact ? 'w-32 h-32' : 'w-44 h-44'
          }`}
        />
      ) : (
        <div className="mx-auto w-40 h-40 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-center text-[11px] text-slate-500">
          Generating QR...
        </div>
      )}
      <div className="font-mono-tabular font-extrabold text-slate-900 text-lg leading-tight">
        {formatInr(amount)}
      </div>
      <div className="text-[11px] text-slate-600 font-mono-tabular break-all">{upi.upiId}</div>
      <div className="text-[10px] text-slate-500">Works with GPay, PhonePe, Paytm and any UPI app</div>
    </div>
  );
}
