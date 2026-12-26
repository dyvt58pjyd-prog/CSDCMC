import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { PatientRecord } from '../types/clinic.ts';
import {
  calculateInvoiceTotals,
  formatInr,
  formatTitleCaseName,
  getDoctorShortName,
  getTodayYmd,
} from '../utils/clinicLogic.ts';

interface PastEntriesModalProps {
  open: boolean;
  onClose: () => void;
  patients: PatientRecord[];
  lockedDepartment?: 'skin' | 'dental';
  receiptGenerationEnabled?: boolean;
  departmentFees?: { skin: number; dental: number };
  staffFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onEntrySaved?: (visitDate: string) => void;
}

interface ProcedureDraft {
  name: string;
  fee: string;
  tooth: string;
}

interface ParsedImportRow {
  rowNumber: number;
  visitDate: string;
  fullName: string;
  age: number;
  gender: string;
  phone: string;
  address: string;
  city: string;
  department: 'skin' | 'dental';
  doctorCode: string;
  diagnosis: string[];
  consultationFee: number;
  procedures: Array<{ name: string; fee: number }>;
  paymentMode: string;
  notes: string;
  error?: string;
}

const DOCTORS_BY_DEPT: Record<'skin' | 'dental', string[]> = {
  skin: ['dr_rajanikant'],
  dental: ['dr_shrutika', 'dr_priyanka'],
};

function normalizeImportDate(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const [, dd, mm, yyyy] = dmy;
    return `${yyyy}-${mm.padStart(2, '0')}-${dd.padStart(2, '0')}`;
  }
  return '';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseBulkText(
  text: string,
  lockedDepartment?: 'skin' | 'dental',
): ParsedImportRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t') ? '\t' : ',';
  const headerCols = splitDelimitedLine(firstLine, delimiter).map((h) =>
    h.toLowerCase().replace(/[\s\-]+/g, '_'),
  );

  const hasHeader =
    headerCols.includes('visit_date') ||
    headerCols.includes('date') ||
    headerCols.includes('full_name') ||
    headerCols.includes('patient_name') ||
    headerCols.includes('name');

  const dataLines = hasHeader ? lines.slice(1) : lines;
  const colIndex = (names: string[], fallbackIdx: number) => {
    if (!hasHeader) return fallbackIdx;
    for (const n of names) {
      const idx = headerCols.indexOf(n);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxDate = colIndex(['visit_date', 'date'], 0);
  const idxName = colIndex(['full_name', 'patient_name', 'name'], 1);
  const idxAge = colIndex(['age'], 2);
  const idxGender = colIndex(['gender', 'sex'], 3);
  const idxPhone = colIndex(['phone', 'mobile', 'contact'], 4);
  const idxAddress = colIndex(['address'], 5);
  const idxCity = colIndex(['city'], 6);
  const idxDept = colIndex(['department', 'dept'], 7);
  const idxDoctor = colIndex(['doctor_code', 'doctor'], 8);
  const idxDiagnosis = colIndex(['diagnosis', 'dx'], 9);
  const idxConsultFee = colIndex(['consultation_fee', 'consult_fee', 'opd_fee'], 10);
  const idxProcName = colIndex(['procedure_name', 'procedure'], 11);
  const idxProcFee = colIndex(['procedure_fee', 'proc_fee'], 12);
  const idxPayMode = colIndex(['payment_mode', 'mode'], 13);
  const idxNotes = colIndex(['notes', 'remarks'], 14);

  return dataLines.map((line, i) => {
    const cols = splitDelimitedLine(line, delimiter);
    const get = (idx: number) => (idx >= 0 && idx < cols.length ? cols[idx].trim() : '');

    const rawDate = get(idxDate);
    const visitDate = normalizeImportDate(rawDate);
    const fullName = get(idxName);
    const age = Number(get(idxAge)) || 0;
    const rawGender = get(idxGender);
    const gender =
      rawGender.toLowerCase().startsWith('m')
        ? 'Male'
        : rawGender.toLowerCase().startsWith('o')
          ? 'Other'
          : 'Female';
    const phone = get(idxPhone);
    const address = get(idxAddress);
    const city = get(idxCity) || 'Khamgaon';

    const rawDept = get(idxDept).toLowerCase();
    const department: 'skin' | 'dental' =
      lockedDepartment ?? (rawDept === 'dental' ? 'dental' : 'skin');

    const defaultDoctor = department === 'skin' ? 'dr_rajanikant' : 'dr_shrutika';
    const rawDoc = get(idxDoctor).toLowerCase();
    const doctorCode = rawDoc.includes('priyanka')
      ? 'dr_priyanka'
      : rawDoc.includes('shrutika')
        ? 'dr_shrutika'
        : rawDoc.includes('rajanikant')
          ? 'dr_rajanikant'
          : defaultDoctor;

    const diagnosis = get(idxDiagnosis)
      .split(/[;|,]/)
      .map((d) => d.trim())
      .filter(Boolean);

    const consultationFee = Math.max(0, Math.round(Number(get(idxConsultFee)) || 0));
    const procName = get(idxProcName);
    const procFee = Math.max(0, Math.round(Number(get(idxProcFee)) || 0));
    const procedures =
      procName || procFee > 0
        ? [{ name: procName || 'Procedure', fee: procFee }]
        : [];

    const paymentMode = get(idxPayMode) || 'Cash';
    const notes = get(idxNotes);

    let error: string | undefined;
    if (!visitDate) {
      error = `Invalid date "${rawDate || '(empty)'}"`;
    } else if (!fullName) {
      error = 'Missing patient name';
    } else if (lockedDepartment && rawDept && rawDept !== lockedDepartment) {
      error = `Department "${rawDept}" locked to ${lockedDepartment}`;
    }

    return {
      rowNumber: i + 1,
      visitDate,
      fullName,
      age,
      gender,
      phone,
      address,
      city,
      department,
      doctorCode,
      diagnosis,
      consultationFee,
      procedures,
      paymentMode,
      notes,
      error,
    };
  });
}

export function PastEntriesModal({
  open,
  onClose,
  patients,
  lockedDepartment,
  receiptGenerationEnabled = false,
  departmentFees = { skin: 400, dental: 300 },
  staffFetch,
  onEntrySaved,
}: PastEntriesModalProps) {
  const todayYmd = useMemo(() => getTodayYmd(), []);
  const [activeTab, setActiveTab] = useState<'single' | 'import'>('single');

  // Single Entry State
  const [visitDate, setVisitDate] = useState(todayYmd);
  const [department, setDepartment] = useState<'skin' | 'dental'>(lockedDepartment ?? 'skin');
  const [doctorCode, setDoctorCode] = useState<string>(
    (lockedDepartment ?? 'skin') === 'skin' ? 'dr_rajanikant' : 'dr_shrutika',
  );
  const [patientMode, setPatientMode] = useState<'new' | 'existing'>('new');
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState<number | null>(null);

  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Female');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Khamgaon');

  const [diagnosisInput, setDiagnosisInput] = useState('');
  const [diagnosisList, setDiagnosisList] = useState<string[]>([]);
  const [consultationFee, setConsultationFee] = useState(
    String(departmentFees[lockedDepartment ?? 'skin']),
  );
  const [procedures, setProcedures] = useState<ProcedureDraft[]>([
    { name: '', fee: '', tooth: '' },
  ]);
  const [discount, setDiscount] = useState('0');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [createPaidInvoice, setCreatePaidInvoice] = useState(receiptGenerationEnabled);

  useEffect(() => {
    setCreatePaidInvoice(receiptGenerationEnabled);
  }, [receiptGenerationEnabled]);
  const [notes, setNotes] = useState('');

  const [savingSingle, setSavingSingle] = useState(false);
  const [singleError, setSingleError] = useState('');
  const [singleSuccess, setSingleSuccess] = useState('');

  // Bulk Import State
  const [rawImportText, setRawImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    createdPatientsCount: number;
    failedCount: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const matchingPatients = useMemo(() => {
    const q = patientSearch.trim().toLowerCase();
    if (!q) return patients.slice(0, 8);
    return patients
      .filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          p.uhid.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [patients, patientSearch]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId],
  );

  const parsedProcedures = useMemo(
    () =>
      procedures
        .filter((p) => p.name.trim() || Number(p.fee) > 0)
        .map((p) => ({
          name: p.name.trim() || 'Procedure',
          fee: Math.max(0, Math.round(Number(p.fee) || 0)),
          ...(p.tooth.trim() ? { tooth: p.tooth.trim() } : {}),
        })),
    [procedures],
  );

  const liveTotals = useMemo(
    () =>
      calculateInvoiceTotals(
        Number(consultationFee) || 0,
        parsedProcedures,
        Number(discount) || 0,
      ),
    [consultationFee, parsedProcedures, discount],
  );

  const parsedImportRows = useMemo(
    () => parseBulkText(rawImportText, lockedDepartment),
    [rawImportText, lockedDepartment],
  );

  const validImportRows = useMemo(
    () => parsedImportRows.filter((r) => !r.error),
    [parsedImportRows],
  );

  if (!open) return null;

  const handleDepartmentChange = (nextDept: 'skin' | 'dental') => {
    setDepartment(nextDept);
    if (!DOCTORS_BY_DEPT[nextDept].includes(doctorCode)) {
      setDoctorCode(DOCTORS_BY_DEPT[nextDept][0]);
    }
    setConsultationFee(String(departmentFees[nextDept]));
  };

  const handleAddDiagnosis = () => {
    const items = diagnosisInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    setDiagnosisList((prev) => Array.from(new Set([...prev, ...items])));
    setDiagnosisInput('');
  };

  const resetForNextEntry = () => {
    setSelectedPatientId(null);
    setPatientSearch('');
    setFullName('');
    setAge('');
    setPhone('');
    setAddress('');
    setDiagnosisInput('');
    setDiagnosisList([]);
    setProcedures([{ name: '', fee: '', tooth: '' }]);
    setDiscount('0');
    setNotes('');
  };

  const handleSaveSingle = async (keepOpen: boolean) => {
    setSingleError('');
    setSingleSuccess('');

    if (!visitDate) {
      setSingleError('Please select a visit date.');
      return;
    }
    if (patientMode === 'existing' && !selectedPatientId) {
      setSingleError('Please select an existing patient.');
      return;
    }
    if (patientMode === 'new' && !fullName.trim()) {
      setSingleError('Please enter the patient name.');
      return;
    }

    const pendingDx = diagnosisInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const finalDiagnosis = Array.from(new Set([...diagnosisList, ...pendingDx]));

    setSavingSingle(true);
    try {
      const payload = {
        visitDate,
        ...(patientMode === 'existing'
          ? { patientId: selectedPatientId }
          : {
              patient: {
                fullName: fullName.trim(),
                age: Number(age) || 0,
                gender,
                phone: phone.trim(),
                address: address.trim(),
                city: city.trim() || 'Khamgaon',
              },
            }),
        department,
        doctorCode,
        visitType: 'New',
        diagnosis: finalDiagnosis,
        procedures: parsedProcedures,
        consultationFee: Math.max(0, Math.round(Number(consultationFee) || 0)),
        discount: Math.max(0, Math.round(Number(discount) || 0)),
        paymentMode,
        createPaidInvoice: receiptGenerationEnabled ? createPaidInvoice : false,
        notes: notes.trim(),
      };

      const res = await staffFetch('/api/past-visits', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        error?: string;
        patient?: PatientRecord;
        visit?: { visitDate: string };
        invoice?: { invoiceNumber: string; total: number } | null;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save past entry');
      }

      window.dispatchEvent(new CustomEvent('clinic:workspace-refresh'));
      onEntrySaved?.(visitDate);

      if (keepOpen) {
        const invMsg = data.invoice
          ? ` · Receipt ${data.invoice.invoiceNumber} (${formatInr(data.invoice.total)})`
          : '';
        setSingleSuccess(
          `Saved ${data.patient?.fullName ?? 'patient'} (${data.patient?.uhid ?? ''}) for ${visitDate}${invMsg}`,
        );
        resetForNextEntry();
      } else {
        resetForNextEntry();
        onClose();
      }
    } catch (err) {
      setSingleError(err instanceof Error ? err.message : 'Failed to save past entry');
    } finally {
      setSavingSingle(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = [
      'visit_date,full_name,age,gender,phone,address,city,department,doctor_code,diagnosis,consultation_fee,procedure_name,procedure_fee,payment_mode,notes',
      '2025-11-15,Asha Deshmukh,32,Female,9822011223,Main Road,Khamgaon,skin,dr_rajanikant,Melasma,300,Chemical Peel,1200,Cash,Notebook entry',
      '2025-11-16,Ramesh Kulkarni,45,Male,9823044556,Station Road,Khamgaon,dental,dr_shrutika,Dental Caries #36,200,RCT,3500,UPI,Notebook entry',
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'csd_past_entries_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setRawImportText(String(reader.result ?? ''));
      setImportResult(null);
      setImportError('');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunImport = async () => {
    if (validImportRows.length === 0) return;
    setImporting(true);
    setImportError('');
    setImportResult(null);
    try {
      const payloadRows = validImportRows.map((r) => ({
        visitDate: r.visitDate,
        patient: {
          fullName: r.fullName,
          age: r.age,
          gender: r.gender,
          phone: r.phone,
          address: r.address,
          city: r.city,
        },
        department: r.department,
        doctorCode: r.doctorCode,
        diagnosis: r.diagnosis,
        consultationFee: r.consultationFee,
        procedures: r.procedures,
        paymentMode: r.paymentMode,
        createPaidInvoice: receiptGenerationEnabled,
        notes: r.notes,
      }));

      const res = await staffFetch('/api/past-visits/import', {
        method: 'POST',
        body: JSON.stringify({ rows: payloadRows }),
      });
      const data = (await res.json()) as {
        error?: string;
        importedCount: number;
        createdPatientsCount: number;
        failedCount: number;
        errors: Array<{ row: number; message: string }>;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Import failed');
      }
      setImportResult(data);
      window.dispatchEvent(new CustomEvent('clinic:workspace-refresh'));
      if (validImportRows[0]?.visitDate) {
        onEntrySaved?.(validImportRows[0].visitDate);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Bulk import failed');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-600 text-white">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Add Past / Notebook Entries
              </h2>
              <p className="text-xs text-slate-500">
                Record backdated patient visits, custom diagnosis, procedure fees &amp; receipts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex border-b border-slate-200 bg-white px-6">
          <button
            type="button"
            onClick={() => setActiveTab('single')}
            className={`border-b-2 px-4 py-3 text-sm font-medium transition ${
              activeTab === 'single'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            Single Notebook Entry
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('import')}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium transition ${
              activeTab === 'import'
                ? 'border-teal-600 text-teal-700'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Bulk CSV / Excel Import
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {activeTab === 'single' ? (
            <div className="space-y-5">
              {singleError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{singleError}</span>
                </div>
              )}
              {singleSuccess && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{singleSuccess}</span>
                </div>
              )}

              {/* Row 1: Date, Department, Doctor */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Visit Date *
                  </label>
                  <input
                    type="date"
                    max={todayYmd}
                    value={visitDate}
                    onChange={(e) => setVisitDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Department *
                  </label>
                  <select
                    value={department}
                    disabled={Boolean(lockedDepartment)}
                    onChange={(e) =>
                      handleDepartmentChange(e.target.value as 'skin' | 'dental')
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none disabled:bg-slate-100"
                  >
                    <option value="skin">Skin &amp; Cosmetology</option>
                    <option value="dental">Dental</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Doctor *
                  </label>
                  <select
                    value={doctorCode}
                    onChange={(e) => setDoctorCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  >
                    {DOCTORS_BY_DEPT[department].map((code) => (
                      <option key={code} value={code}>
                        {getDoctorShortName(code)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Patient Section */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    Patient Details
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPatientMode('new')}
                      className={`rounded-md px-3 py-1 font-medium transition ${
                        patientMode === 'new'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      New / Walk-in Patient
                    </button>
                    <button
                      type="button"
                      onClick={() => setPatientMode('existing')}
                      className={`rounded-md px-3 py-1 font-medium transition ${
                        patientMode === 'existing'
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Existing Patient
                    </button>
                  </div>
                </div>

                {patientMode === 'new' ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Full Name *
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Asha Deshmukh"
                        value={fullName}
                        onChange={(e) => setFullName(formatTitleCaseName(e.target.value))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-1">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Age
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        placeholder="32"
                        value={age}
                        onChange={(e) => setAge(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Gender
                      </label>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      >
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Phone
                      </label>
                      <input
                        type="tel"
                        placeholder="10-digit mobile"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Address
                      </label>
                      <input
                        type="text"
                        placeholder="Area / Street"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        City
                      </label>
                      <input
                        type="text"
                        placeholder="Khamgaon"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        placeholder="Search by patient name, phone, or UHID..."
                        value={patientSearch}
                        onChange={(e) => setPatientSearch(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm focus:border-teal-500 focus:outline-none"
                      />
                    </div>
                    {selectedPatient && (
                      <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900">
                        <span>
                          <strong>{selectedPatient.fullName}</strong> ({selectedPatient.uhid} ·{' '}
                          {selectedPatient.age}y/{selectedPatient.gender} · {selectedPatient.phone || 'No phone'})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedPatientId(null)}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Change
                        </button>
                      </div>
                    )}
                    {!selectedPatient && (
                      <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                        {matchingPatients.length === 0 ? (
                          <p className="p-3 text-xs text-slate-500">
                            No matching patients found. Switch to &ldquo;New / Walk-in Patient&rdquo; to add them.
                          </p>
                        ) : (
                          matchingPatients.map((p) => (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setSelectedPatientId(p.id)}
                              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-slate-50"
                            >
                              <span className="font-medium text-slate-800">{p.fullName}</span>
                              <span className="text-xs text-slate-500">
                                {p.uhid} · {p.phone || 'No phone'}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Custom Diagnosis */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Custom Diagnosis (type and press Enter or Add)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="e.g. Melasma, Acne Vulgaris, Dental Caries #36..."
                    value={diagnosisInput}
                    onChange={(e) => setDiagnosisInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddDiagnosis();
                      }
                    }}
                    className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddDiagnosis}
                    className="rounded-xl border border-slate-200 bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
                  >
                    Add
                  </button>
                </div>
                {diagnosisList.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {diagnosisList.map((dx) => (
                      <span
                        key={dx}
                        className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-3 py-1 text-xs font-medium text-teal-800 ring-1 ring-teal-200"
                      >
                        {dx}
                        <button
                          type="button"
                          onClick={() =>
                            setDiagnosisList((prev) => prev.filter((item) => item !== dx))
                          }
                          className="text-teal-600 hover:text-teal-900"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Consultation & Procedure Fees */}
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-800">
                    Consultation &amp; Procedure Fees
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setProcedures((prev) => [...prev, { name: '', fee: '', tooth: '' }])
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Procedure
                  </button>
                </div>

                <div className="space-y-2.5">
                  {procedures.map((proc, idx) => (
                    <div key={idx} className="grid grid-cols-12 items-center gap-2">
                      <input
                        type="text"
                        placeholder="Procedure name (e.g. Chemical Peel, RCT, Extraction)"
                        value={proc.name}
                        onChange={(e) =>
                          setProcedures((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, name: e.target.value } : item,
                            ),
                          )
                        }
                        className={`${
                          department === 'dental' ? 'col-span-6' : 'col-span-8'
                        } rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none`}
                      />
                      {department === 'dental' && (
                        <input
                          type="text"
                          placeholder="Tooth #"
                          value={proc.tooth}
                          onChange={(e) =>
                            setProcedures((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, tooth: e.target.value } : item,
                              ),
                            )
                          }
                          className="col-span-2 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                        />
                      )}
                      <input
                        type="number"
                        min={0}
                        placeholder="Fee ₹"
                        value={proc.fee}
                        onChange={(e) =>
                          setProcedures((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, fee: e.target.value } : item,
                            ),
                          )
                        }
                        className="col-span-3 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProcedures((prev) =>
                            prev.length > 1
                              ? prev.filter((_, i) => i !== idx)
                              : [{ name: '', fee: '', tooth: '' }],
                          )
                        }
                        className="col-span-1 flex justify-center rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="Remove procedure"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Consultation Fee (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={consultationFee}
                      onChange={(e) => setConsultationFee(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Discount (₹)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Card">Card</option>
                    </select>
                  </div>
                  <div className="flex flex-col justify-end rounded-xl bg-slate-50 px-3 py-2">
                    <span className="text-[11px] text-slate-500">Total Paid</span>
                    <span className="font-mono-tabular text-base font-bold text-slate-900">
                      {formatInr(liveTotals.total)}
                    </span>
                  </div>
                </div>

                {receiptGenerationEnabled ? (
                  <label className="mt-3 flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={createPaidInvoice}
                      onChange={(e) => setCreatePaidInvoice(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    Record as paid receipt / invoice on {visitDate}
                  </label>
                ) : (
                  <p className="mt-3 text-[11px] text-slate-500">
                    Receipt generation is currently disabled (can be enabled in SuperAdmin Settings).
                  </p>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Notebook Remarks / Advice (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Notebook page #14, follow-up advised..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">
                    Upload CSV or Paste from Excel / Google Sheets
                  </h3>
                  <p className="text-xs text-slate-500">
                    Dates can be <code className="font-mono">YYYY-MM-DD</code> or{' '}
                    <code className="font-mono">DD/MM/YYYY</code>. Existing patients with matching phone &amp; name are linked automatically.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download CSV Template
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-2 text-xs font-medium text-white hover:bg-teal-700">
                    <Upload className="h-3.5 w-3.5" />
                    Upload CSV File
                    <input
                      type="file"
                      accept=".csv,.tsv,.txt"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Or paste rows directly from Excel / Google Sheets:
                </label>
                <textarea
                  rows={5}
                  placeholder="Paste CSV or Excel rows here..."
                  value={rawImportText}
                  onChange={(e) => {
                    setRawImportText(e.target.value);
                    setImportResult(null);
                    setImportError('');
                  }}
                  className="w-full rounded-xl border border-slate-200 p-3 font-mono text-xs focus:border-teal-500 focus:outline-none"
                />
              </div>

              {importError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {importResult && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <p className="font-semibold">
                    Imported {importResult.importedCount} past entries ({importResult.createdPatientsCount} new patients created
                    {importResult.failedCount > 0 ? `, ${importResult.failedCount} failed` : ''}).
                  </p>
                  {importResult.errors.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-xs text-rose-700">
                      {importResult.errors.slice(0, 10).map((err) => (
                        <li key={err.row}>
                          Row {err.row}: {err.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {parsedImportRows.length > 0 && (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex items-center justify-between bg-slate-50 px-4 py-2 text-xs font-medium text-slate-600">
                    <span>
                      Preview: {parsedImportRows.length} rows ({validImportRows.length} valid)
                    </span>
                  </div>
                  <div className="max-h-56 overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-100 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Date</th>
                          <th className="px-3 py-2">Patient</th>
                          <th className="px-3 py-2">Phone</th>
                          <th className="px-3 py-2">Dept</th>
                          <th className="px-3 py-2">Diagnosis</th>
                          <th className="px-3 py-2">Fees</th>
                          <th className="px-3 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {parsedImportRows.slice(0, 50).map((r) => {
                          const total =
                            r.consultationFee +
                            r.procedures.reduce((acc, p) => acc + p.fee, 0);
                          return (
                            <tr key={r.rowNumber} className={r.error ? 'bg-rose-50/70' : ''}>
                              <td className="px-3 py-2 text-slate-400">{r.rowNumber}</td>
                              <td className="px-3 py-2 font-mono">{r.visitDate || '—'}</td>
                              <td className="px-3 py-2 font-medium text-slate-800">
                                {r.fullName || '—'}
                              </td>
                              <td className="px-3 py-2">{r.phone || '—'}</td>
                              <td className="px-3 py-2 capitalize">{r.department}</td>
                              <td className="px-3 py-2">{r.diagnosis.join(', ') || '—'}</td>
                              <td className="px-3 py-2 font-mono">{formatInr(total)}</td>
                              <td className="px-3 py-2">
                                {r.error ? (
                                  <span className="text-rose-600">{r.error}</span>
                                ) : (
                                  <span className="text-emerald-600">Ready</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
          {activeTab === 'single' ? (
            <>
              <button
                type="button"
                disabled={savingSingle}
                onClick={() => void handleSaveSingle(true)}
                className="rounded-xl border border-teal-600 bg-white px-4 py-2 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
              >
                {savingSingle ? 'Saving...' : 'Save & Add Another'}
              </button>
              <button
                type="button"
                disabled={savingSingle}
                onClick={() => void handleSaveSingle(false)}
                className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingSingle ? 'Saving...' : 'Save Past Entry'}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={importing || validImportRows.length === 0}
              onClick={() => void handleRunImport()}
              className="rounded-xl bg-teal-600 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {importing
                ? 'Importing...'
                : `Import ${validImportRows.length} Valid Row${validImportRows.length === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
