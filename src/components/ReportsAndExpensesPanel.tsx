import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  IndianRupee,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  ClinicExpenseRecord,
  ClinicProfileRecord,
  InvoiceRecord,
  StaffProfile,
} from '../types/clinic.ts';
import { getTodayYmd } from '../utils/clinicLogic.ts';

interface ReportsAndExpensesPanelProps {
  invoices: InvoiceRecord[];
  staff: StaffProfile[];
  activeStaff: StaffProfile;
  activeProfile: ClinicProfileRecord | null;
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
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

export function ReportsAndExpensesPanel({
  invoices,
  staff,
  activeStaff,
  activeProfile,
  staffFetch,
}: ReportsAndExpensesPanelProps) {
  const lockedDept: 'skin' | 'dental' | null =
    activeStaff.role === 'doctor' &&
    (activeStaff.department === 'skin' || activeStaff.department === 'dental')
      ? activeStaff.department
      : null;
  const today = getTodayYmd();
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('today');
  const [deptFilter, setDeptFilter] = useState<'all' | 'skin' | 'dental'>(lockedDept ?? 'all');
  const effectiveDept: 'all' | 'skin' | 'dental' = lockedDept ?? deptFilter;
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

  const fromDate = useMemo(() => {
    if (range === 'today') return today;
    if (range === '7d') return subtractDays(today, 6);
    if (range === '30d') return subtractDays(today, 29);
    return '0000-01-01';
  }, [range, today]);

  const dateInvoices = useMemo(
    () =>
      invoices.filter((inv) => {
        const d = inv.visit?.visitDate || inv.createdAt.slice(0, 10);
        return d >= fromDate && d <= today;
      }),
    [invoices, fromDate, today],
  );

  const filteredInvoices = useMemo(
    () =>
      effectiveDept === 'all'
        ? dateInvoices
        : dateInvoices.filter((inv) => inv.department === effectiveDept),
    [dateInvoices, effectiveDept],
  );

  const deptTotals = useMemo(() => {
    const skin = { billed: 0, collected: 0, pending: 0, count: 0 };
    const dental = { billed: 0, collected: 0, pending: 0, count: 0 };
    for (const inv of dateInvoices) {
      const bucket = inv.department === 'dental' ? dental : skin;
      bucket.count += 1;
      bucket.billed += inv.total;
      bucket.collected += inv.paidAmount;
      bucket.pending += Math.max(0, inv.total - inv.paidAmount);
    }
    return { skin, dental };
  }, [dateInvoices]);

  const filteredExpenses = useMemo(
    () => expenses.filter((e) => e.expenseDate >= fromDate && e.expenseDate <= today),
    [expenses, fromDate, today],
  );

  const summary = useMemo(() => {
    let billed = 0;
    let collected = 0;
    let pending = 0;
    const byMode: Record<string, number> = {};
    const byDept: Record<string, number> = { skin: 0, dental: 0 };
    const byDoctor: Record<string, number> = {};

    for (const inv of filteredInvoices) {
      billed += inv.total;
      collected += inv.paidAmount;
      pending += Math.max(0, inv.total - inv.paidAmount);
      if (inv.paidAmount > 0) {
        const mode = inv.paymentMode || 'Cash';
        byMode[mode] = (byMode[mode] ?? 0) + inv.paidAmount;
      }
      byDept[inv.department] = (byDept[inv.department] ?? 0) + inv.paidAmount;
      byDoctor[inv.doctorCode] = (byDoctor[inv.doctorCode] ?? 0) + inv.paidAmount;
    }

    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
    return {
      billed,
      collected,
      pending,
      totalExpenses,
      net: collected - totalExpenses,
      byMode,
      byDept,
      byDoctor,
    };
  }, [filteredInvoices, filteredExpenses]);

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
      ['Type', 'Date', 'Department', 'Title / Invoice', 'Category / Mode', 'Amount (INR)'],
      ...filteredInvoices.map((i) => [
        'Income',
        i.visit?.visitDate || i.createdAt.slice(0, 10),
        i.department.toUpperCase(),
        `${i.invoiceNumber} - ${i.patient.fullName}`,
        i.paymentMode,
        String(i.paidAmount),
      ]),
      ...(deptFilter === 'all'
        ? filteredExpenses.map((e) => [
            'Expense',
            e.expenseDate,
            'CLINIC',
            e.title,
            e.category,
            `-${e.amount}`,
          ])
        : []),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clinic-report-${deptFilter}-${range}-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Range & Independent Department Revenue Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-[#e2e6ec]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
            {[
              { id: 'today' as const, label: 'Today' },
              { id: '7d' as const, label: '7 Days' },
              { id: '30d' as const, label: '30 Days' },
              { id: 'all' as const, label: 'All Time' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRange(opt.id)}
                className={`px-3 py-1 rounded-md text-xs font-bold ${
                  range === opt.id ? 'bg-[#199fd9] text-white shadow-sm' : 'text-slate-600'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {lockedDept ? (
            <span className="inline-flex items-center px-3 py-1.5 rounded-lg bg-[#28328c] text-white text-xs font-bold">
              {lockedDept === 'skin' ? 'Skin Department Only' : 'Dental Department Only'}
            </span>
          ) : (
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5">
              {[
                { id: 'all' as const, label: 'Combined' },
                { id: 'skin' as const, label: 'Skin Only' },
                { id: 'dental' as const, label: 'Dental Only' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDeptFilter(opt.id)}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${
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
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      {/* Independent Department Revenue Cards */}
      <div className={`grid grid-cols-1 ${lockedDept ? '' : 'sm:grid-cols-2'} gap-3`}>
        {(!lockedDept || lockedDept === 'skin') && (
        <div
          onClick={() => {
            if (!lockedDept) setDeptFilter(deptFilter === 'skin' ? 'all' : 'skin');
          }}
          className={`${lockedDept ? '' : 'cursor-pointer'} rounded-xl border p-4 transition-all ${
            effectiveDept === 'skin'
              ? 'border-[#199fd9] bg-[#e8f6fd] ring-2 ring-[#199fd9]/30'
              : 'border-[#e2e6ec] bg-white hover:border-[#199fd9]/50'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#0c5d82]">
              Dermatology / Skin Revenue (Independent)
            </span>
            <span className="text-[10px] font-bold rounded-full bg-white px-2 py-0.5 border border-[#bae6fd] text-[#0c5d82]">
              {deptTotals.skin.count} bills
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular text-[#0c5d82]">
            ₹{deptTotals.skin.collected.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5">
            Billed: ₹{deptTotals.skin.billed.toLocaleString('en-IN')} · Pending: ₹{deptTotals.skin.pending.toLocaleString('en-IN')}
          </div>
        </div>
        )}

        {(!lockedDept || lockedDept === 'dental') && (
        <div
          onClick={() => {
            if (!lockedDept) setDeptFilter(deptFilter === 'dental' ? 'all' : 'dental');
          }}
          className={`${lockedDept ? '' : 'cursor-pointer'} rounded-xl border p-4 transition-all ${
            effectiveDept === 'dental'
              ? 'border-[#28328c] bg-indigo-50 ring-2 ring-[#28328c]/25'
              : 'border-[#e2e6ec] bg-white hover:border-[#28328c]/40'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#28328c]">
              Dental Care Revenue (Independent)
            </span>
            <span className="text-[10px] font-bold rounded-full bg-white px-2 py-0.5 border border-indigo-200 text-[#28328c]">
              {deptTotals.dental.count} bills
            </span>
          </div>
          <div className="mt-1.5 text-2xl font-extrabold font-mono-tabular text-[#28328c]">
            ₹{deptTotals.dental.collected.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-600 mt-0.5">
            Billed: ₹{deptTotals.dental.billed.toLocaleString('en-IN')} · Pending: ₹{deptTotals.dental.pending.toLocaleString('en-IN')}
          </div>
        </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: 'Total Collected',
            value: `₹${summary.collected.toLocaleString('en-IN')}`,
            sub: `Billed: ₹${summary.billed.toLocaleString('en-IN')}`,
            icon: IndianRupee,
            tone: 'text-emerald-700 bg-emerald-50 border-emerald-200',
          },
          {
            label: 'Pending Dues',
            value: `₹${summary.pending.toLocaleString('en-IN')}`,
            sub: `${filteredInvoices.filter((i) => i.status !== 'paid').length} unpaid/partial`,
            icon: Wallet,
            tone: 'text-amber-700 bg-amber-50 border-amber-200',
          },
          {
            label: 'Total Expenses',
            value: `₹${summary.totalExpenses.toLocaleString('en-IN')}`,
            sub: `${filteredExpenses.length} entries`,
            icon: TrendingDown,
            tone: 'text-rose-700 bg-rose-50 border-rose-200',
          },
          {
            label: 'Net Collection',
            value: `₹${summary.net.toLocaleString('en-IN')}`,
            sub: 'Collected − Expenses',
            icon: TrendingUp,
            tone: 'text-[#28328c] bg-[#e8f6fd] border-[#199fd9]/30',
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className={`rounded-xl border p-4 ${kpi.tone}`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide opacity-80">
                  {kpi.label}
                </span>
                <Icon className="h-4 w-4 opacity-80" />
              </div>
              <div className="mt-1.5 text-xl font-extrabold font-mono-tabular">{kpi.value}</div>
              <div className="text-[11px] opacity-75 mt-0.5">{kpi.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-[#e2e6ec] p-4">
          <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">By Payment Mode</h4>
          <div className="space-y-1.5 text-xs">
            {Object.keys(summary.byMode).length === 0 ? (
              <p className="text-slate-400">No payments in range.</p>
            ) : (
              Object.entries(summary.byMode).map(([mode, amt]) => (
                <div key={mode} className="flex justify-between">
                  <span className="font-semibold text-slate-700">{mode}</span>
                  <span className="font-mono-tabular font-bold text-slate-900">
                    ₹{amt.toLocaleString('en-IN')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#e2e6ec] p-4">
          <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">By Department</h4>
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-slate-700">Dermatology / Skin</span>
              <span className="font-mono-tabular font-bold text-slate-900">
                ₹{(summary.byDept.skin ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="font-semibold text-slate-700">Dental Care</span>
              <span className="font-mono-tabular font-bold text-slate-900">
                ₹{(summary.byDept.dental ?? 0).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-[#e2e6ec] p-4">
          <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">By Doctor</h4>
          <div className="space-y-1.5 text-xs">
            {Object.keys(summary.byDoctor).length === 0 ? (
              <p className="text-slate-400">No doctor collections in range.</p>
            ) : (
              Object.entries(summary.byDoctor).map(([code, amt]) => (
                <div key={code} className="flex justify-between">
                  <span className="font-semibold text-slate-700">
                    {staff.find((s) => s.code === code)?.name || code}
                  </span>
                  <span className="font-mono-tabular font-bold text-slate-900">
                    ₹{amt.toLocaleString('en-IN')}
                  </span>
                </div>
              ))
            )}
          </div>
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
