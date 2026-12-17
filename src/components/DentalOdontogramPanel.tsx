import { useEffect, useRef, useState } from 'react';
import {
  OdontogramShell,
  exportImage,
  getOdontogramSummary,
  getSelectedTeeth,
  getStatusChart,
  importStatus,
  onStateChange,
  openPerioOverlay,
  resetMouth,
} from 'react-advanced-odontogram';
import { Download, History, MonitorCheck, RotateCcw, SlidersHorizontal, Stethoscope } from 'lucide-react';

interface DentalOdontogramPanelProps {
  visitId: number;
  initialPayload?: Record<string, unknown>;
  previousVisitPayload?: Record<string, unknown> | null;
  previousVisitDate?: string;
  xrayReferenceNote: string;
  onChangeXrayNote: (note: string) => void;
  onChartSync: (data: {
    odontogramPayload: Record<string, unknown>;
    odontogramSummary: string[];
    selectedTooth: string | null;
  }) => void;
}

const QUICK_XRAY_NOTES = [
  'RVG / IOPA saved on X-Ray PC',
  'OPG reviewed on X-Ray software',
  'No X-Ray required today',
];

function extractSummaryLines(): string[] {
  const summary = getOdontogramSummary();
  const lines: string[] = [];
  for (const sec of summary.sections) {
    if (sec.items.length > 0) {
      lines.push(`${sec.heading}: ${sec.items.join('; ')}`);
    }
  }
  if (summary.implants?.text) {
    lines.push(`${summary.implants.heading}: ${summary.implants.text}`);
  }
  if (summary.periodontalHasFindings && summary.periodontalText) {
    lines.push(`${summary.periodontalTitle}: ${summary.periodontalText}`);
  }
  if (summary.individualNotes?.items?.length) {
    lines.push(`Tooth Notes: ${summary.individualNotes.items.join('; ')}`);
  }
  return lines;
}

export function DentalOdontogramPanel({
  visitId,
  initialPayload,
  previousVisitPayload,
  previousVisitDate,
  xrayReferenceNote,
  onChangeXrayNote,
  onChartSync,
}: DentalOdontogramPanelProps) {
  const [numberingSystem, setNumberingSystem] = useState<'FDI' | 'UNIVERSAL' | 'PALMER'>('FDI');
  const [selectedToothLabel, setSelectedToothLabel] = useState<string | null>(null);
  const [carriedForwardMsg, setCarriedForwardMsg] = useState('');

  const shellWrapRef = useRef<HTMLDivElement | null>(null);
  const hydratingRef = useRef(true);
  const onChartSyncRef = useRef(onChartSync);
  onChartSyncRef.current = onChartSync;

  // Hydrate patient visit odontogram whenever visitId changes, waiting cleanly for #toothGrid mount
  useEffect(() => {
    hydratingRef.current = true;
    setCarriedForwardMsg('');

    let cancelled = false;
    let attempts = 0;
    let finishTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const tryHydrate = () => {
      if (cancelled) return;
      const gridReady = Boolean(shellWrapRef.current?.querySelector('.tooth-tile'));
      if (!gridReady && attempts < 12) {
        attempts += 1;
        retryTimer = setTimeout(tryHydrate, 80);
        return;
      }
      try {
        resetMouth();
        if (initialPayload && Object.keys(initialPayload).length > 0) {
          importStatus(initialPayload);
        }
        const teeth = getSelectedTeeth();
        setSelectedToothLabel(teeth.length > 0 ? String(teeth[teeth.length - 1]) : null);
      } catch {
        // Ignore transient mount frame
      } finally {
        finishTimer = setTimeout(() => {
          hydratingRef.current = false;
        }, 140);
      }
    };

    retryTimer = setTimeout(tryHydrate, 100);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (finishTimer) clearTimeout(finishTimer);
    };
  }, [visitId]);

  // Subscribe to odontogram mutations and sync straight back to visit draft state
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = onStateChange(() => {
      if (hydratingRef.current) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        try {
          const teeth = getSelectedTeeth();
          const lastTooth = teeth.length > 0 ? String(teeth[teeth.length - 1]) : null;
          setSelectedToothLabel(lastTooth);
          const payload = (getStatusChart() as Record<string, unknown>) ?? {};
          const summaryLines = extractSummaryLines();
          onChartSyncRef.current({
            odontogramPayload: payload,
            odontogramSummary: summaryLines,
            selectedTooth: lastTooth,
          });
        } catch {
          // Ignore transient read during teardown
        }
      }, 90);
    });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubscribe();
    };
  }, []);

  const handleCarryForward = () => {
    if (!previousVisitPayload) return;
    hydratingRef.current = true;
    try {
      importStatus(previousVisitPayload);
      const payload = (getStatusChart() as Record<string, unknown>) ?? {};
      const summaryLines = extractSummaryLines();
      onChartSyncRef.current({
        odontogramPayload: payload,
        odontogramSummary: summaryLines,
        selectedTooth: selectedToothLabel,
      });
      setCarriedForwardMsg(
        `Loaded chart from ${previousVisitDate || 'previous visit'}`,
      );
    } finally {
      setTimeout(() => {
        hydratingRef.current = false;
      }, 120);
    }
  };

  const handleOpenSettings = () => {
    const settingsBtn = shellWrapRef.current?.querySelector<HTMLButtonElement>(
      'header.topbar button[aria-label*="Settings" i], header.topbar button[title*="Settings" i]',
    );
    settingsBtn?.click();
  };

  const handleResetChart = () => {
    hydratingRef.current = true;
    try {
      resetMouth();
      setSelectedToothLabel(null);
      onChartSyncRef.current({
        odontogramPayload: {},
        odontogramSummary: [],
        selectedTooth: null,
      });
    } finally {
      setTimeout(() => {
        hydratingRef.current = false;
      }, 120);
    }
  };

  return (
    <div className="space-y-3">
      {/* Compact Clinic Toolbar above Odontogram */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5 sm:p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200 rounded-lg">
            {(['FDI', 'UNIVERSAL', 'PALMER'] as const).map((sys) => (
              <button
                key={sys}
                type="button"
                onClick={() => setNumberingSystem(sys)}
                className={`min-h-[34px] px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer transition-colors ${
                  numberingSystem === sys
                    ? 'bg-indigo-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {sys}
              </button>
            ))}
          </div>

          {selectedToothLabel ? (
            <span className="text-xs font-mono-tabular font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2.5 py-1.5">
              Active Tooth #{selectedToothLabel}
            </span>
          ) : (
            <span className="text-[11px] text-slate-500 px-1">
              Tap a tooth to chart caries, endo, fillings, or crowns
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {previousVisitPayload && Object.keys(previousVisitPayload).length > 0 && (
            <button
              type="button"
              onClick={handleCarryForward}
              className="tap-chip min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Load Previous Chart</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openPerioOverlay()}
            className="tap-chip min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Perio Chart</span>
          </button>
          <button
            type="button"
            onClick={() => void exportImage('png')}
            className="tap-chip min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            onClick={handleOpenSettings}
            title="Odontogram Settings"
            aria-label="Odontogram Settings"
            className="tap-chip min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </button>
          <button
            type="button"
            onClick={handleResetChart}
            aria-label="Reset tooth chart"
            className="tap-chip min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-red-50 hover:text-red-700 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      </div>

      {carriedForwardMsg && (
        <div className="text-xs font-medium text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">
          {carriedForwardMsg}
        </div>
      )}

      {/* Mobile horizontal arch guide */}
      <p className="md:hidden text-[11px] font-medium text-slate-500 px-1">
        Swipe left/right across the dental arch for molars (18–28 / 48–38). Double-tap a tooth to add a note.
      </p>

      {/* Full Interactive React Advanced Odontogram */}
      <div
        ref={shellWrapRef}
        className="clinic-odontogram-shell rounded-2xl border border-slate-200 bg-white p-1.5 sm:p-2"
      >
        <OdontogramShell
          language="en"
          numberingSystem={numberingSystem}
          onNumberingChange={(sys) => setNumberingSystem(sys)}
          darkMode={false}
          enableNotes={true}
          enableIcdas={true}
          fillingComplexity="complex"
          toothInfo={true}
          showOrthoCard={true}
          showStatusCard={true}
          screenToothSpacing="close"
          screenToothNumberSize="small"
          themeConfig={{
            colors: {
              background: '#f8fafc',
              panel: '#ffffff',
              card: '#ffffff',
              text: '#0f172a',
              muted: '#64748b',
              line: '#e2e8f0',
              accent: '#4338ca',
              accent2: '#0f766e',
            },
          }}
        />
      </div>

      {/* External RVG / X-Ray Camera Machine Log */}
      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
            <MonitorCheck className="w-4 h-4 text-indigo-700 shrink-0" aria-hidden="true" />
            <span>External RVG / X-Ray Camera Note</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_XRAY_NOTES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeXrayNote(preset)}
                className={`tap-chip min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                  xrayReferenceNote === preset
                    ? 'bg-indigo-700 text-white border-indigo-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
        <input
          type="text"
          value={xrayReferenceNote}
          onChange={(e) => onChangeXrayNote(e.target.value)}
          placeholder="Optional note referencing X-Ray software (e.g. RVG #36 periapical radiolucency noted on X-Ray PC)"
          aria-label="External RVG X-Ray Note"
          className="w-full min-h-[40px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
      </div>
    </div>
  );
}
