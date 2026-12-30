import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar as CalendarIcon,
  Download,
  IndianRupee,
  Plus,
  Printer,
  Receipt,
  Search,
  Smartphone,
  Trash2,
  TrendingDown,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  ClinicExpenseRecord,
  ClinicProfileRecord,
  InvoicePaymentRecord,
  InvoiceRecord,
  StaffProfile,
  VisitRecord,
} from '../types/clinic.ts';
import { formatToken, getTodayYmd } from '../utils/clinicLogic.ts';
import { classifyPaymentMode, getInvoiceDate, getInvoicePayments } from '../utils/billing.ts';

interface ReportsAndExpensesPanelProps {
  invoices: InvoiceRecord[];
  staff: StaffProfile[];
  activeStaff: StaffProfile;
  activeProfile: ClinicProfileRecord | null;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onOpenPrintRx?: (visit: VisitRecord) => void;
  onOpenPrintReceipt?: (visit: VisitRecord, invoice: InvoiceRecord) => void;
  onUpdatePaymentMode?: (
    invoice: InvoiceRecord,
    nextMode: 'Cash' | 'UPI' | 'Card',
  ) => Promise<void>;
}

const EXPENSE_CATEGORIES = [
  'Supplies',
  'Medicines / Pharmacy',
  'Lab Fees',
  'Staff Salary',
  'Rent / Maintenance',
  'Electricity / Internet',
  'Visiting Travel / Stay',
  'Equipment',
  'Misc',
];

function subtractDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d - days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatReadableDate(ymd: string, today: string, yesterday: string): string {
  if (ymd === today) return `Today (${ymd})`;
  if (ymd === yesterday) return `Yesterday (${ymd})`;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function ReportsAndExpensesPanel({
  invoices,
  staff,
  activeStaff,
  activeProfile,
  staffFetch,
  onOpenPrintRx,
  onOpenPrintReceipt,
  onUpdatePaymentMode,
}: ReportsAndExpensesPanelProps) {
  const lockedDept: 'skin' | 'dental' | null =
    activeStaff.role === 'doctor' &&
    (activeStaff.department === 'skin' || activeStaff.department === 'dental')
      ? activeStaff.department
      : null;
  const today = getTodayYmd();
  const yesterday = useMemo(() => subtractDays(today, 1), [today]);

  const [range, setRange] = useState<'today' | 'yesterday' | 'custom' | '7d' | '30d' | 'all'>('today');
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [deptFilter, setDeptFilter] = useState<'all' | 'skin' | 'dental'>(lockedDept ?? 'all');
  const effectiveDept: 'all' | 'skin' | 'dental' = lockedDept ?? deptFilter;

  const [dayVisits, setDayVisits] = useState<VisitRecord[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);
  const [patientSearch, setPatientSearch] = useState('');
  const [updatingModeId, setUpdatingModeId] = useState<number | null>(null);
  const [modeError, setModeError] = useState('');

  const [expenses, setExpenses] = useState<ClinicExpenseRecord[]>([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [amount, setAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [expenseDate, setExpenseDate] = useState(today);
  const [busy, setBusy] = useState(false);

  const loadExpenses = useCallback(async () => {
    const res = await staffFetch('/api/expenses');
    if (res.ok) {
      const data = (await res.json()) as { expenses?: ClinicExpenseRecord[] };
      setExpenses(data.expenses ?? []);
    }
  }, [staffFetch]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  // Fetch the patient visit list for the currently selected date
  useEffect(() => {
    let cancelled = false;
    setLoadingVisits(true);
    void (async () => {
      try {
        const res = await staffFetch(`/api/visits?date=${encodeURIComponent(selectedDate)}`);
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { visits?: VisitRecord[] };
          setDayVisits(data.visits ?? []);
        }
      } catch {
        if (!cancelled) setDayVisits([]);
      } finally {
        if (!cancelled) setLoadingVisits(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedDate, staffFetch]);

  const selectRange = (next: 'today' | 'yesterday' | '7d' | '30d' | 'all') => {
    setRange(next);
    if (next === 'today') setSelectedDate(today);
    else if (next === 'yesterday') setSelectedDate(yesterday);
  };

  const { fromDate, toDate } = useMemo(() => {
    if (range === 'today') return { fromDate: today, toDate: today };
    if (range === 'yesterday') return { fromDate: yesterday, toDate: yesterday };
    if (range === 'custom') return { fromDate: selectedDate, toDate: selectedDate };
    if (range === '7d') return { fromDate: subtractDays(today, 6), toDate: today };
    if (range === '30d') return { fromDate: subtractDays(today, 29), toDate: today };
    return { fromDate: '0000-01-01', toDate: '9999-12-31' };
  }, [range, today, yesterday, selectedDate]);

  const deptScopedInvoices = useMemo(
    () =>
      effectiveDept === 'all'
        ? invoices
        : invoices.filter((inv) => inv.department === effectiveDept),
    [invoices, effectiveDept],
  );

  const filteredInvoices = useMemo(
    () =>
      deptScopedInvoices.filter((inv) => {
        const d = getInvoiceDate(inv);
        return d >= fromDate && d <= toDate;
      }),
    [deptScopedInvoices, fromDate, toDate],
  );

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => e.expenseDate >= fromDate && e.expenseDate <= toDate),
    [expenses, fromDate, toDate],
  );

  // Money-in rows (payment history) whose payment date falls in the selected range.
  const filteredPayments = useMemo(() => {
    const entries: Array<{ inv: InvoiceRecord; payment: InvoicePaymentRecord }> = [];
    for (const inv of deptScopedInvoices) {
      for (const payment of getInvoicePayments(inv)) {
        if (payment.paidOn >= fromDate && payment.paidOn <= toDate) {
          entries.push({ inv, payment });
        }
      }
    }
    return entries;
  }, [deptScopedInvoices, fromDate, toDate]);

  const summary = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let pending = 0;
    let cash = 0;
    let upi = 0;
    let card = 0;

    // Billed and pending follow the bill (visit) date.
    for (const inv of filteredInvoices) {
      billed += inv.total;
      pending += Math.max(0, inv.total - inv.paidAmount);
    }
    // Collections follow the payment date and each payment's own mode.
    for (const { payment } of filteredPayments) {
      collected += payment.amount;
      const bucket = classifyPaymentMode(payment.paymentMode);
      if (bucket === 'upi') upi += payment.amount;
      else if (bucket === 'card') card += payment.amount;
      else cash += payment.amount;
    }

    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
    const cashExpenses = filteredExpenses
      .filter((e) => classifyPaymentMode(e.paymentMode) === 'cash')
      .reduce((sum, e) => sum + e.amount, 0);
    return {
      billed,
      collected,
      pending,
      cash,
      upi,
      card,
      totalExpenses,
      cashExpenses,
      netCashInDrawer: cash - cashExpenses,
      net: collected - totalExpenses,
    };
  }, [filteredInvoices, filteredPayments, filteredExpenses]);

  // Day-wise collection table: rows come from payment dates; pending comes from bill dates.
  const dayWiseRows = useMemo(() => {
    const map = new Map<
      string,
      { date: string; count: number; cash: number; upi: number; card: number; total: number; pending: number }
    >();
    const singleDay = range === 'today' || range === 'yesterday' || range === 'custom';
    const recentStart = subtractDays(today, 13);
    const windowFrom = singleDay ? (selectedDate < recentStart ? selectedDate : recentStart) : fromDate;
    const windowTo = singleDay ? (selectedDate > today ? selectedDate : today) : toDate;
    const ensureRow = (date: string) => {
      let row = map.get(date);
      if (!row) {
        row = { date, count: 0, cash: 0, upi: 0, card: 0, total: 0, pending: 0 };
        map.set(date, row);
      }
      return row;
    };

    for (const inv of deptScopedInvoices) {
      for (const payment of getInvoicePayments(inv)) {
        if (payment.paidOn < windowFrom || payment.paidOn > windowTo) continue;
        const row = ensureRow(payment.paidOn);
        row.count += 1;
        row.total += payment.amount;
        const bucket = classifyPaymentMode(payment.paymentMode);
        if (bucket === 'upi') row.upi += payment.amount;
        else if (bucket === 'card') row.card += payment.amount;
        else row.cash += payment.amount;
      }
    }
    const pendingSource = singleDay ? deptScopedInvoices : filteredInvoices;
    for (const inv of pendingSource) {
      const date = getInvoiceDate(inv);
      if (date < windowFrom || date > windowTo) continue;
      const due = Math.max(0, inv.total - inv.paidAmount);
      if (due > 0) ensureRow(date).pending += due;
    }

    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [deptScopedInvoices, filteredInvoices, range, today, selectedDate, fromDate, toDate]);

  // Patient list for selectedDate merged with their invoice/payment status
  const selectedDayPatients = useMemo(() => {
    const scopedVisits = dayVisits.filter(
      (v) =>
        (effectiveDept === 'all' || v.department === effectiveDept) &&
        v.status !== 'cancelled' &&
        v.status !== 'rejected',
    );
    const invByVisitId = new Map<number, InvoiceRecord>();
    for (const inv of deptScopedInvoices) {
      if (getInvoiceDate(inv) === selectedDate) {
        invByVisitId.set(inv.visitId, inv);
      }
    }

    const q = patientSearch.trim().toLowerCase();
    return scopedVisits
      .map((visit) => ({
        visit,
        invoice: invByVisitId.get(visit.id) ?? null,
      }))
      .filter(({ visit }) => {
        if (!q) return true;
        return (
          visit.patient.fullName.toLowerCase().includes(q) ||
          visit.patient.phone.toLowerCase().includes(q) ||
          formatToken(visit.department, visit.tokenNumber).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.visit.tokenNumber - b.visit.tokenNumber);
  }, [dayVisits, deptScopedInvoices, effectiveDept, selectedDate, patientSearch]);

  const handleModeChange = async (
    invoice: InvoiceRecord,
    nextMode: 'Cash' | 'UPI' | 'Card',
  ) => {
    if (!onUpdatePaymentMode || updatingModeId === invoice.id) return;
    setUpdatingModeId(invoice.id);
    setModeError('');
    try {
      await onUpdatePaymentMode(invoice, nextMode);
    } catch (err) {
      setModeError(err instanceof Error ? err.message : 'Unable to update payment mode');
    } finally {
      setUpdatingModeId(null);
    }
  };

  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || Number(amount) <= 0) return;
    setBusy(true);
    try {
      const res = await staffFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          clinicProfileId: activeProfile?.id ?? null,
          expenseDate,
          category,
          title: title.trim(),
          amount: Number(amount),
          paymentMode,
        }),
      });
      if (res.ok) {
        setTitle('');
        setAmount('');
        await loadExpenses();
      }
    } finally {
      setBusy(false);
    }
  };

  const removeExpense = async (id: number) => {
    await staffFetch(`/api/expenses/${id}`, { method: 'DELETE' });
    await loadExpenses();
  };

  const exportCsv = () => {
    const rows = [
      ['Payment Date', 'Bill Date', 'Invoice No', 'Patient Name', 'Department', 'Doctor', 'Payment Mode', 'Amount Received (INR)', 'Note'],
      ...filteredPayments.flatMap(({ inv, payment }) => {
        const bucket = classifyPaymentMode(payment.paymentMode);
        const modeLabel = bucket === 'upi' ? 'UPI' : bucket === 'card' ? 'Card' : 'Cash';
        return [
          [
            payment.paidOn,
            getInvoiceDate(inv),
            inv.invoiceNumber,
            inv.patient.fullName,
            inv.department.toUpperCase(),
            staff.find((s) => s.code === inv.doctorCode)?.name || inv.doctorCode,
            modeLabel,
            String(payment.amount),
            payment.note || '',
          ],
        ];
      }),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `collection-report-${effectiveDept}-${range === 'custom' ? selectedDate : range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Simple Date & Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-[#e2e6ec]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 flex-wrap">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: '7d', label: '7 Days' },
                { id: '30d', label: '30 Days' },
                { id: 'all', label: 'All Time' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => selectRange(opt.id)}
                className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  range === opt.id ? 'bg-[#199fd9] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
            <CalendarIcon className="h-3.5 w-3.5 text-slate-500" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (!e.target.value) return;
                setSelectedDate(e.target.value);
                setRange('custom');
              }}
              aria-label="Pick specific date"
              className="text-xs font-semibold text-slate-800 bg-transparent outline-none cursor-pointer"
            />
          </label>

          {!lockedDept && (
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'skin', label: 'Skin' },
                  { id: 'dental', label: 'Dental' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDeptFilter(opt.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                    deptFilter === opt.id ? 'bg-[#28328c] text-white shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={exportCsv}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      {/* Total Collection + Cash + UPI Separated KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">
              Total Collection
            </span>
            <IndianRupee className="h-4 w-4 opacity-80" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular">
            ₹{summary.collected.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] opacity-75 mt-0.5">
            {filteredInvoices.length} bills · Billed ₹{summary.billed.toLocaleString('en-IN')}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">
              Cash Collection
            </span>
            <Banknote className="h-4 w-4 opacity-80" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular">
            ₹{summary.cash.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] opacity-75 mt-0.5">
            {summary.collected > 0 ? `${Math.round((summary.cash / summary.collected) * 100)}% of total` : 'No cash yet'}
          </div>
        </div>

        <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sky-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">
              UPI Collection
            </span>
            <Smartphone className="h-4 w-4 opacity-80" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular">
            ₹{summary.upi.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] opacity-75 mt-0.5">
            {summary.card > 0
              ? `Card: ₹${summary.card.toLocaleString('en-IN')}`
              : summary.collected > 0
                ? `${Math.round((summary.upi / summary.collected) * 100)}% of total`
                : 'No UPI yet'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Pending / Expenses
            </span>
            <Wallet className="h-4 w-4 text-slate-400" />
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular text-amber-700">
            ₹{summary.pending.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 inline-flex items-center gap-1">
            <TrendingDown className="h-3 w-3 text-rose-500" />
            Expenses: ₹{summary.totalExpenses.toLocaleString('en-IN')}
          </div>
        </div>
      </div>

      {/* End-of-Day Cash & UPI Closing Tally */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div>
            <h3 className="text-sm font-bold text-[#28328c]">
              End-of-Day Cash &amp; UPI Closing Tally
            </h3>
            <p className="text-[11px] text-slate-500">
              {fromDate === toDate
                ? `Closing register for ${fromDate}`
                : `Closing register from ${fromDate} to ${toDate}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Tally
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-2.5">
            <div className="text-[10px] font-bold uppercase text-amber-800">Cash In</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold text-amber-950">
              ₹{summary.cash.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-lg bg-rose-50/70 border border-rose-200 p-2.5">
            <div className="text-[10px] font-bold uppercase text-rose-800">Cash Expenses</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold text-rose-900">
              -₹{summary.cashExpenses.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50 border border-emerald-300 p-2.5">
            <div className="text-[10px] font-bold uppercase text-emerald-800">Net Cash Drawer</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold text-emerald-950">
              ₹{summary.netCashInDrawer.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-lg bg-sky-50/70 border border-sky-200 p-2.5">
            <div className="text-[10px] font-bold uppercase text-sky-800">UPI + Card</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold text-sky-950">
              ₹{(summary.upi + summary.card).toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div className="text-[10px] font-bold uppercase text-slate-600">All Expenses</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold text-slate-900">
              ₹{summary.totalExpenses.toLocaleString('en-IN')}
            </div>
          </div>
          <div className="rounded-lg bg-[#28328c] text-white p-2.5">
            <div className="text-[10px] font-bold uppercase text-white/80">Net Closing</div>
            <div className="mt-1 font-mono-tabular text-sm font-extrabold">
              ₹{summary.net.toLocaleString('en-IN')}
            </div>
          </div>
        </div>
      </div>

      {/* Date-Wise Collection Table (Cash vs UPI Separated) */}
      <div className="bg-white rounded-xl border border-[#e2e6ec] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e2e6ec] bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#28328c]">
            Day-Wise Collection (Cash &amp; UPI)
          </h3>
          <span className="text-[11px] text-slate-500">
            Tap any date to see its patient list below
          </span>
        </div>
        {/* Mobile Card View for Day-Wise Collection */}
        <div className="md:hidden divide-y divide-[#e2e6ec]">
          {dayWiseRows.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-400">
              No collections recorded yet.
            </p>
          ) : (
            dayWiseRows.map((row) => {
              const isSelected = row.date === selectedDate;
              return (
                <button
                  key={row.date}
                  type="button"
                  onClick={() => {
                    setSelectedDate(row.date);
                    if (row.date === today) setRange('today');
                    else if (row.date === yesterday) setRange('yesterday');
                    else setRange('custom');
                  }}
                  className={`w-full text-left p-3.5 space-y-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#e8f6fd]' : 'bg-white active:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900">
                      {formatReadableDate(row.date, today, yesterday)}
                    </span>
                    <span className="text-sm font-extrabold font-mono-tabular text-emerald-700">
                      ₹{row.total.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-800 font-mono-tabular">
                      Cash ₹{row.cash.toLocaleString('en-IN')}
                    </span>
                    <span className="rounded-md bg-sky-50 border border-sky-200 px-2 py-0.5 text-sky-800 font-mono-tabular">
                      UPI ₹{row.upi.toLocaleString('en-IN')}
                    </span>
                    {row.card > 0 && (
                      <span className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-indigo-800 font-mono-tabular">
                        Card ₹{row.card.toLocaleString('en-IN')}
                      </span>
                    )}
                    <span className="text-slate-500 ml-auto">{row.count} payments</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
        {/* Desktop Table View for Day-Wise Collection */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50/70 text-[11px] uppercase text-slate-500 border-b border-[#e2e6ec]">
              <tr>
                <th className="px-4 py-2.5 font-bold">Date</th>
                <th className="px-3 py-2.5 font-bold text-right">Patients</th>
                <th className="px-3 py-2.5 font-bold text-right text-amber-700">Cash</th>
                <th className="px-3 py-2.5 font-bold text-right text-sky-700">UPI</th>
                <th className="px-3 py-2.5 font-bold text-right">Card</th>
                <th className="px-4 py-2.5 font-bold text-right text-emerald-700">Total</th>
                <th className="px-4 py-2.5 font-bold text-right text-slate-500">Pending</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e6ec]">
              {dayWiseRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    No collections recorded yet.
                  </td>
                </tr>
              ) : (
                dayWiseRows.map((row) => {
                  const isSelected = row.date === selectedDate;
                  return (
                    <tr
                      key={row.date}
                      onClick={() => {
                        setSelectedDate(row.date);
                        if (row.date === today) setRange('today');
                        else if (row.date === yesterday) setRange('yesterday');
                        else setRange('custom');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#e8f6fd]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-bold text-slate-900 whitespace-nowrap">
                        {formatReadableDate(row.date, today, yesterday)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-700">
                        {row.count}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-amber-800">
                        ₹{row.cash.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-sky-800">
                        ₹{row.upi.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-600">
                        ₹{row.card.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular font-extrabold text-emerald-700">
                        ₹{row.total.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-tabular text-slate-500">
                        {row.pending > 0 ? `₹${row.pending.toLocaleString('en-IN')}` : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Patient List for Selected Date (Today / Yesterday / Any Date) */}
      <div className="bg-white rounded-xl border border-[#e2e6ec] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e2e6ec] bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#28328c] inline-flex items-center gap-2">
            <Users className="h-4 w-4 text-[#199fd9]" />
            Patients on {formatReadableDate(selectedDate, today, yesterday)}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs">
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                placeholder="Search name, phone, token..."
                aria-label="Search patients on selected date"
                className="w-40 sm:w-48 text-xs text-slate-800 bg-transparent outline-none"
              />
            </label>
            <span className="text-xs font-bold text-slate-600">
              {selectedDayPatients.length} patient{selectedDayPatients.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>
        {modeError && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs font-semibold text-red-700">
            {modeError}
          </div>
        )}
        {/* Mobile Card View for Date-Wise Patient List */}
        <div className="md:hidden divide-y divide-[#e2e6ec]">
          {loadingVisits ? (
            <p className="px-4 py-6 text-center text-xs text-slate-400">
              Loading patients for {selectedDate}...
            </p>
          ) : selectedDayPatients.length === 0 ? (
            <p className="px-4 py-6 text-center text-xs text-slate-400">
              {patientSearch.trim()
                ? `No patients match "${patientSearch.trim()}" on ${formatReadableDate(selectedDate, today, yesterday)}.`
                : `No patients visited on ${formatReadableDate(selectedDate, today, yesterday)}.`}
            </p>
          ) : (
            selectedDayPatients.map(({ visit, invoice }) => {
              const paid = invoice?.paidAmount ?? 0;
              const bucket = paid > 0 ? classifyPaymentMode(invoice?.paymentMode) : null;
              const currentModeLabel: 'Cash' | 'UPI' | 'Card' =
                bucket === 'upi' ? 'UPI' : bucket === 'card' ? 'Card' : 'Cash';
              const docName =
                staff.find((s) => s.code === visit.doctorCode)?.name || visit.doctorCode;
              return (
                <div key={visit.id} className="p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        <span className="font-mono-tabular text-[#28328c] mr-1.5">
                          {formatToken(visit.department, visit.tokenNumber)}
                        </span>
                        {visit.patient.fullName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {docName} · {visit.patient.age}y / {visit.patient.gender}
                        {visit.patient.phone ? ` · ${visit.patient.phone}` : ''}
                      </div>
                    </div>
                    <span className="text-sm font-extrabold font-mono-tabular text-slate-900 shrink-0">
                      ₹{paid.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {invoice && paid > 0 && onUpdatePaymentMode ? (
                      <select
                        aria-label={`Change payment mode for ${visit.patient.fullName}`}
                        value={currentModeLabel}
                        disabled={updatingModeId === invoice.id}
                        onChange={(e) =>
                          void handleModeChange(
                            invoice,
                            e.target.value as 'Cash' | 'UPI' | 'Card',
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold outline-none ${
                          currentModeLabel === 'UPI'
                            ? 'bg-sky-100 border-sky-300 text-sky-900'
                            : currentModeLabel === 'Cash'
                              ? 'bg-amber-100 border-amber-300 text-amber-900'
                              : 'bg-indigo-100 border-indigo-300 text-indigo-900'
                        }`}
                      >
                        <option value="UPI">UPI</option>
                        <option value="Cash">Cash</option>
                        <option value="Card">Card</option>
                      </select>
                    ) : (
                      <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                        {bucket === 'upi'
                          ? 'UPI'
                          : bucket === 'cash'
                            ? 'Cash'
                            : bucket === 'card'
                              ? 'Card'
                              : visit.status === 'completed'
                                ? '₹0 / Free'
                                : 'Unpaid'}
                      </span>
                    )}
                    <div className="flex items-center gap-1.5">
                      {onOpenPrintRx && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintRx(visit)}
                          className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Rx
                        </button>
                      )}
                      {onOpenPrintReceipt && invoice && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintReceipt(visit, invoice)}
                          className="min-h-[36px] px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Receipt
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {/* Desktop Table View for Date-Wise Patient List */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50/70 text-[11px] uppercase text-slate-500 border-b border-[#e2e6ec]">
              <tr>
                <th className="px-4 py-2.5 font-bold">Token</th>
                <th className="px-3 py-2.5 font-bold">Patient</th>
                <th className="px-3 py-2.5 font-bold">Doctor</th>
                <th className="px-3 py-2.5 font-bold">Payment Mode</th>
                <th className="px-3 py-2.5 font-bold text-right">Amount Paid</th>
                {(onOpenPrintRx || onOpenPrintReceipt) && (
                  <th className="px-4 py-2.5 font-bold text-right">Print</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e2e6ec]">
              {loadingVisits ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    Loading patients for {selectedDate}...
                  </td>
                </tr>
              ) : selectedDayPatients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                    {patientSearch.trim()
                      ? `No patients match "${patientSearch.trim()}" on ${formatReadableDate(selectedDate, today, yesterday)}.`
                      : `No patients visited on ${formatReadableDate(selectedDate, today, yesterday)}.`}
                  </td>
                </tr>
              ) : (
                selectedDayPatients.map(({ visit, invoice }) => {
                  const paid = invoice?.paidAmount ?? 0;
                  const bucket = paid > 0 ? classifyPaymentMode(invoice?.paymentMode) : null;
                  const currentModeLabel: 'Cash' | 'UPI' | 'Card' =
                    bucket === 'upi' ? 'UPI' : bucket === 'card' ? 'Card' : 'Cash';
                  const docName =
                    staff.find((s) => s.code === visit.doctorCode)?.name || visit.doctorCode;
                  return (
                    <tr key={visit.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono-tabular font-bold text-slate-700 whitespace-nowrap">
                        {formatToken(visit.department, visit.tokenNumber)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{visit.patient.fullName}</div>
                        <div className="text-[11px] text-slate-500">
                          {visit.patient.age}y · {visit.patient.gender}
                          {visit.patient.phone ? ` · ${visit.patient.phone}` : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{docName}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {invoice && paid > 0 && onUpdatePaymentMode ? (
                          <select
                            aria-label={`Change payment mode for ${visit.patient.fullName}`}
                            value={currentModeLabel}
                            disabled={updatingModeId === invoice.id}
                            onChange={(e) =>
                              void handleModeChange(
                                invoice,
                                e.target.value as 'Cash' | 'UPI' | 'Card',
                              )
                            }
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-bold cursor-pointer outline-none ${
                              currentModeLabel === 'UPI'
                                ? 'bg-sky-100 border-sky-300 text-sky-900'
                                : currentModeLabel === 'Cash'
                                  ? 'bg-amber-100 border-amber-300 text-amber-900'
                                  : 'bg-indigo-100 border-indigo-300 text-indigo-900'
                            }`}
                          >
                            <option value="UPI">UPI</option>
                            <option value="Cash">Cash</option>
                            <option value="Card">Card</option>
                          </select>
                        ) : bucket === 'upi' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800">
                            UPI
                          </span>
                        ) : bucket === 'cash' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">
                            Cash
                          </span>
                        ) : bucket === 'card' ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800">
                            Card
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500">
                            {visit.status === 'completed' ? '₹0 / Free' : 'Unpaid'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono-tabular font-bold text-slate-900 whitespace-nowrap">
                        ₹{paid.toLocaleString('en-IN')}
                      </td>
                      {(onOpenPrintRx || onOpenPrintReceipt) && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {onOpenPrintRx && (
                              <button
                                type="button"
                                onClick={() => onOpenPrintRx(visit)}
                                className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="Print Prescription"
                              >
                                <Printer className="w-3 h-3" />
                                Rx
                              </button>
                            )}
                            {onOpenPrintReceipt && invoice && (
                              <button
                                type="button"
                                onClick={() => onOpenPrintReceipt(visit, invoice)}
                                className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                title="Print Receipt"
                              >
                                <Receipt className="w-3 h-3" />
                                Receipt
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Expense Entry & Ledger */}
      <div className="bg-white rounded-xl border border-[#e2e6ec] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#e2e6ec] bg-slate-50">
          <h3 className="text-sm font-bold text-[#28328c]">Clinic Expenses Ledger</h3>
        </div>
        <form onSubmit={addExpense} className="p-4 border-b border-[#e2e6ec] grid grid-cols-1 sm:grid-cols-6 gap-2">
          <input
            type="date"
            value={expenseDate}
            onChange={(e) => setExpenseDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Expense description"
            className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            required
            type="number"
            min={1}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="Amount ₹"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono-tabular"
          />
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#199fd9] hover:bg-[#1289be] text-white text-xs font-bold px-3 py-1.5 disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>
          <div className="sm:col-span-6 flex items-center gap-2 text-[11px] text-slate-500">
            <span>Mode:</span>
            {['Cash', 'UPI', 'Card', 'Bank Transfer'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMode(m)}
                className={`px-2 py-0.5 rounded-full border font-semibold ${
                  paymentMode === m
                    ? 'bg-[#e8f6fd] border-[#199fd9] text-[#0c5d82]'
                    : 'border-slate-200 text-slate-500'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </form>
        <div className="divide-y divide-[#e2e6ec] max-h-64 overflow-y-auto">
          {filteredExpenses.length === 0 ? (
            <p className="p-4 text-xs text-slate-400">No expenses recorded in this period.</p>
          ) : (
            filteredExpenses.map((e) => (
              <div key={e.id} className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-slate-50">
                <div>
                  <div className="font-bold text-slate-800">{e.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {e.expenseDate} · {e.category} · {e.paymentMode}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono-tabular font-bold text-rose-700">
                    ₹{e.amount.toLocaleString('en-IN')}
                  </span>
                  <button
                    type="button"
                    onClick={() => void removeExpense(e.id)}
                    className="p-1 text-slate-400 hover:text-rose-600"
                    title="Delete expense"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
