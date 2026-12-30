import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Film,
  FolderOpen,
  HardDrive,
  Keyboard,
  Layers,
  LayoutPanelLeft,
  Link2,
  Loader2,
  MemoryStick,
  Palette,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ASPECT_RATIOS } from '../catalog';
import {
  ACCENT_SPECS,
  DEFAULT_HOTKEYS,
  DEFAULT_SETTINGS,
  DESIGN_STYLE_SPECS,
  formatHotkeyDisplay,
  getEffectiveFps,
  HOTKEY_META,
  LAYOUT_PRESETS,
  MIMIC_THEME_SPECS,
  NLE_LAYOUT_PRESETS,
  resetSettingsToQuickCut,
  serializeKeyboardEvent,
  SURFACE_SPECS,
  type AppSettings,
  type DesignStyleId,
  type HotkeyAction,
  type HotkeyCategory,
  type LayoutPreset,
  type MediaCacheMode,
  type MediaImportMode,
  type PanelKey,
  type PlaybackEndBehavior,
  type RadiusId,
  type ShadowDepthId,
  type StepMode,
  type TimecodeFormat,
} from '../settings';
import type {
  AspectRatioId,
  EncoderAvailability,
  ExportCodec,
  ExportEncoder,
  ExportFormat,
  ExportFps,
  ExportQualityPreset,
  ExportResolution,
  FitMode,
} from '../types';
import { detectWebGL2Info } from '../utils/webglCompositor';
import {
  computeDynamicRamConfig,
  formatRamMb,
  ramClipCache,
} from '../utils/ramClipCache';
import { ColorWheel } from './ColorWheel';

export type SettingsSection = 'hotkeys' | 'design' | 'mimic' | 'layout' | 'workflow' | 'export';

interface SettingsViewProps {
  settings: AppSettings;
  capabilities: EncoderAvailability | null;
  isClosing?: boolean;
  initialSection?: SettingsSection;
  onChange: (next: AppSettings) => void;
  onClose: () => void;
  onResetAll: () => void;
  onNotify: (msg: string, kind?: 'info' | 'error') => void;
  onThemeWoosh?: (label: string) => void;
}

const PANEL_LABELS: Record<PanelKey, { label: string; tone: string }> = {
  media: { label: 'Medien', tone: 'bg-indigo-400/20 text-indigo-200' },
  preview: { label: 'Vorschau', tone: 'bg-zinc-100/10 text-zinc-100' },
  inspector: { label: 'Inspector', tone: 'bg-teal-400/20 text-teal-200' },
};

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (val: boolean) => void;
  disabled?: boolean;
  label: string;
  description?: string;
}> = ({ checked, onChange, disabled, label, description }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`studio-surface flex w-full items-center justify-between gap-4 rounded-xl px-4 py-3 text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
      checked ? 'ring-1 ring-[var(--qc-accent-ring)]' : ''
    }`}
  >
    <div className="min-w-0">
      <div className="text-xs font-semibold text-zinc-100">{label}</div>
      {description && <div className="mt-0.5 text-[11px] text-zinc-400">{description}</div>}
    </div>
    <span
      className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
        checked ? 'bg-[var(--qc-accent)]' : 'bg-[var(--qc-well-bg)] shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)]'
      }`}
    >
      <span
        className={`h-4.5 w-4.5 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,0.45)] transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0'
        }`}
      />
    </span>
  </button>
);

const RangeSetting: React.FC<{
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ label, valueLabel, min, max, step = 1, value, onChange }) => (
  <div className="studio-surface rounded-xl px-4 py-3 space-y-2">
    <div className="flex items-center justify-between text-xs">
      <span className="font-medium text-zinc-200">{label}</span>
      <span className="studio-well rounded-md px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-zinc-100">
        {valueLabel}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-range w-full"
    />
  </div>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  capabilities,
  isClosing = false,
  initialSection,
  onChange,
  onClose,
  onResetAll,
  onNotify,
  onThemeWoosh,
}) => {
  const [section, setSection] = useState<SettingsSection>(initialSection ?? 'hotkeys');
  const [recordingAction, setRecordingAction] = useState<HotkeyAction | null>(null);
  const [hotkeySearch, setHotkeySearch] = useState('');
  const [hotkeyCategoryFilter, setHotkeyCategoryFilter] = useState<'all' | HotkeyCategory>('all');
  const [applyPresetTheme, setApplyPresetTheme] = useState(true);
  const [pickingExportFolder, setPickingExportFolder] = useState(false);
  const [ramStats, setRamStats] = useState(() => ramClipCache.getStats());
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const gpuInfo = useMemo(() => detectWebGL2Info(), []);

  useEffect(() => {
    return ramClipCache.subscribe(() => setRamStats(ramClipCache.getStats()));
  }, []);

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  // Capture pressed key combo while recording a hotkey
  useEffect(() => {
    if (!recordingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingAction(null);
        return;
      }
      const combo = serializeKeyboardEvent(e);
      if (!combo) return;
      onChange({
        ...settings,
        hotkeys: {
          ...settings.hotkeys,
          [recordingAction]: combo,
        },
      });
      setRecordingAction(null);
      onNotify(`Tastenkürzel gespeichert: ${formatHotkeyDisplay(combo)}`);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingAction, settings, onChange, onNotify]);

  // Detect duplicate hotkey bindings
  const conflicts = useMemo(() => {
    const counts = new Map<string, HotkeyAction[]>();
    for (const meta of HOTKEY_META) {
      const val = (settings.hotkeys[meta.id] || '').toLowerCase();
      if (!val) continue;
      const list = counts.get(val) ?? [];
      list.push(meta.id);
      counts.set(val, list);
    }
    const map = new Map<HotkeyAction, string>();
    for (const [, actions] of counts) {
      if (actions.length > 1) {
        for (const id of actions) {
          const others = actions
            .filter((x) => x !== id)
            .map((x) => HOTKEY_META.find((m) => m.id === x)?.label ?? x);
          map.set(id, `Konflikt mit: ${others.join(', ')}`);
        }
      }
    }
    return map;
  }, [settings.hotkeys]);

  const movePanelOrder = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex > 2) return;
    const order = [...settings.layout.panelOrder] as [PanelKey, PanelKey, PanelKey];
    const tmp = order[index];
    order[index] = order[nextIndex];
    order[nextIndex] = tmp;
    onChange({ ...settings, layout: { ...settings.layout, panelOrder: order } });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'quick-cut-settings.json';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Einstellungen als JSON exportiert.');
  };

  const handleImportJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<AppSettings>;
      onChange({
        hotkeys: { ...DEFAULT_SETTINGS.hotkeys, ...(parsed.hotkeys ?? {}) },
        design: { ...DEFAULT_SETTINGS.design, ...(parsed.design ?? {}) },
        layout: { ...DEFAULT_SETTINGS.layout, ...(parsed.layout ?? {}) },
        workflow: { ...DEFAULT_SETTINGS.workflow, ...(parsed.workflow ?? {}) },
      });
      onNotify('Einstellungen importiert.');
    } catch {
      onNotify('JSON-Datei konnte nicht gelesen werden.', 'error');
    }
  };

  const navItems: { id: SettingsSection; label: string; desc: string; icon: React.ReactNode }[] = [
    { id: 'hotkeys', label: 'Tastenkürzel', desc: 'Hotkeys anpassen', icon: <Keyboard className="h-4 w-4" /> },
    { id: 'design', label: 'Design & Look', desc: 'Farben & Flächen', icon: <Palette className="h-4 w-4" /> },
    { id: 'mimic', label: 'Mimic-Themes', desc: 'Programm-Oberflächen', icon: <Layers className="h-4 w-4" /> },
    { id: 'layout', label: 'Panel-Layout', desc: 'Anordnung & Maße', icon: <LayoutPanelLeft className="h-4 w-4" /> },
    { id: 'workflow', label: 'Schnitt & Ablauf', desc: 'Wiedergabe & Raster', icon: <SlidersHorizontal className="h-4 w-4" /> },
    { id: 'export', label: 'Export & Daten', desc: 'Standards & Backup', icon: <Film className="h-4 w-4" /> },
  ];

  const categories: HotkeyCategory[] = [
    'Wiedergabe',
    'Schnitt',
    'Werkzeuge',
    'Ansicht',
    'Studio',
  ];

  const filteredHotkeys = useMemo(() => {
    const q = hotkeySearch.trim().toLowerCase();
    return HOTKEY_META.filter((m) => {
      if (hotkeyCategoryFilter !== 'all' && m.category !== hotkeyCategoryFilter) return false;
      if (!q) return true;
      const binding = formatHotkeyDisplay(settings.hotkeys[m.id] || '').toLowerCase();
      return (
        m.label.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        binding.includes(q)
      );
    });
  }, [hotkeyCategoryFilter, hotkeySearch, settings.hotkeys]);

  const { layout, design, workflow } = settings;

  return (
    <div
      className={`qc-settings-view flex min-h-0 flex-1 overflow-hidden ${
        isClosing ? 'qc-settings-exit' : 'qc-settings-enter'
      }`}
    >
      {/* Left Navigation Sidebar */}
      <aside className="studio-panel flex w-64 shrink-0 flex-col gap-1.5 overflow-y-auto p-3 select-none">
        <div className="px-2 pt-1 pb-2">
          <p
            className="text-sm font-bold tracking-tight text-zinc-100"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Einstellungen
          </p>
          <p className="text-[11px] text-zinc-500">Alle Änderungen werden lokal gespeichert.</p>
        </div>

        <nav className="flex flex-col gap-1.5">
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRecordingAction(null);
                  setSection(item.id);
                }}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all cursor-pointer ${
                  active ? 'studio-btn-active' : 'studio-btn text-zinc-300'
                }`}
              >
                <span className="shrink-0 opacity-90">{item.icon}</span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight">{item.label}</div>
                  <div className="text-[10px] opacity-70">{item.desc}</div>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto space-y-2 pt-4">
          <button
            type="button"
            onClick={onResetAll}
            className="studio-btn flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-zinc-300 hover:text-rose-300 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Alles zurücksetzen
          </button>
          <button
            type="button"
            onClick={onClose}
            className="studio-btn-primary flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Zurück zum Studio
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <section className="studio-panel min-h-0 flex-1 overflow-y-auto p-6">
        <div key={section} className="qc-section-enter mx-auto max-w-4xl space-y-6">
          {/* HOTKEYS */}
          {section === 'hotkeys' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h2
                      className="text-xl font-bold tracking-tight text-zinc-50"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Tastenkürzel anpassen
                    </h2>
                    <span className="studio-well rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-300">
                      {HOTKEY_META.length} Befehle
                    </span>
                    {conflicts.size > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-400/15 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                        <AlertTriangle className="h-3 w-3" />
                        {conflicts.size} Konflikte
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Klicke auf eine Taste und drücke deine Wunsch-Kombination (Esc bricht ab). Alle Studio-Funktionen sind frei belegbar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChange({ ...settings, hotkeys: { ...DEFAULT_HOTKEYS } });
                    onNotify('Standard-Tastenkürzel wiederhergestellt.');
                  }}
                  className="studio-btn flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Standard-Hotkeys
                </button>
              </div>

              {/* Search & Category Filter Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="studio-well relative flex min-w-[220px] flex-1 items-center rounded-xl px-3 py-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <input
                    type="text"
                    value={hotkeySearch}
                    onChange={(e) => setHotkeySearch(e.target.value)}
                    placeholder="Befehl, Kategorie oder Taste suchen…"
                    className="w-full bg-transparent px-2 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                  />
                  {hotkeySearch && (
                    <button
                      type="button"
                      onClick={() => setHotkeySearch('')}
                      className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      aria-label="Suche leeren"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setHotkeyCategoryFilter('all')}
                    className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                      hotkeyCategoryFilter === 'all' ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                    }`}
                  >
                    Alle ({HOTKEY_META.length})
                  </button>
                  {categories.map((cat) => {
                    const count = HOTKEY_META.filter((m) => m.category === cat).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setHotkeyCategoryFilter(cat)}
                        className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                          hotkeyCategoryFilter === cat ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {cat} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {filteredHotkeys.length === 0 && (
                <div className="studio-surface rounded-xl px-4 py-8 text-center text-xs text-zinc-400">
                  Keine Tastenkürzel für „{hotkeySearch}“ gefunden.
                </div>
              )}

              {categories.map((cat) => {
                const items = filteredHotkeys.filter((m) => m.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                        {cat}
                      </h3>
                      <span className="font-mono text-[10px] tabular-nums text-zinc-600">
                        {items.length}
                      </span>
                    </div>
                    <div className="grid gap-1.5">
                      {items.map((meta) => {
                        const isRec = recordingAction === meta.id;
                        const binding = settings.hotkeys[meta.id] ?? '';
                        const isCustom = binding !== DEFAULT_HOTKEYS[meta.id];
                        const conflict = conflicts.get(meta.id);
                        return (
                          <div
                            key={meta.id}
                            className={`studio-surface flex items-center justify-between gap-4 rounded-xl px-4 py-2.5 ${
                              conflict ? 'ring-1 ring-amber-400/50' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-zinc-100">{meta.label}</span>
                                {conflict && (
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                                    <AlertTriangle className="h-3 w-3" />
                                    {conflict}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-[11px] text-zinc-400">{meta.description}</p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setRecordingAction(isRec ? null : meta.id)}
                                className={`min-w-[126px] rounded-lg px-3 py-1.5 font-mono text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                                  isRec
                                    ? 'studio-btn-primary animate-pulse'
                                    : 'studio-well text-zinc-100 hover:bg-[var(--qc-btn-hover)]'
                                }`}
                              >
                                {isRec ? 'Taste drücken…' : formatHotkeyDisplay(binding)}
                              </button>
                              <button
                                type="button"
                                disabled={!binding}
                                onClick={() =>
                                  onChange({
                                    ...settings,
                                    hotkeys: {
                                      ...settings.hotkeys,
                                      [meta.id]: '',
                                    },
                                  })
                                }
                                className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-25 cursor-pointer"
                                title="Belegung entfernen"
                                aria-label="Belegung entfernen"
                              >
                                <X className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={!isCustom}
                                onClick={() =>
                                  onChange({
                                    ...settings,
                                    hotkeys: {
                                      ...settings.hotkeys,
                                      [meta.id]: DEFAULT_HOTKEYS[meta.id],
                                    },
                                  })
                                }
                                className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-25 cursor-pointer"
                                title="Auf Standard zurücksetzen"
                                aria-label="Auf Standard zurücksetzen"
                              >
                                <RotateCcw className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* DESIGN */}
          {section === 'design' && (
            <>
              <div>
                <h2
                  className="text-xl font-bold tracking-tight text-zinc-50"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Design & Erscheinungsbild
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Alle Farben, Schatten und Rundungen wirken sofort im gesamten Studio.
                </p>
              </div>

              {/* Live Preview Card */}
              <div className="studio-well rounded-2xl p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="qc-logo-tile relative flex h-10 w-10 items-center justify-center rounded-xl">
                      <span
                        className="text-sm font-extrabold text-zinc-50"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        QC
                      </span>
                    </div>
                    <div>
                      <div
                        className="text-sm font-bold text-zinc-100"
                        style={{ fontFamily: 'var(--font-display)' }}
                      >
                        Live-Vorschau
                      </div>
                      <div className="font-mono text-[11px] tabular-nums text-zinc-400">00:12.40 / 01:04.20</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="studio-btn rounded-lg px-3 py-1.5 text-xs font-semibold">Sekundär</span>
                    <span className="studio-btn-active rounded-lg px-3 py-1.5 text-xs font-semibold">Aktiv</span>
                    <span className="studio-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold">Export</span>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <div className="studio-panel p-3">
                    <div className="h-2.5 w-16 rounded-full bg-indigo-400/50" />
                    <div className="mt-2 h-5 rounded-md bg-indigo-400/15" />
                  </div>
                  <div className="studio-panel p-3">
                    <div className="h-2.5 w-20 rounded-full bg-[var(--qc-accent)] opacity-80" />
                    <div className="mt-2 h-5 rounded-md bg-[var(--qc-accent-soft)]" />
                  </div>
                  <div className="studio-panel p-3">
                    <div className="h-2.5 w-14 rounded-full bg-teal-400/50" />
                    <div className="mt-2 h-5 rounded-md bg-teal-400/15" />
                  </div>
                </div>
              </div>

              {/* 9 Visual Design Styles */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-zinc-200">Design-Stil (9 Themes)</h3>
                  <span className="text-[10px] text-zinc-500">Alle Stile passen sich dynamisch an deine Hauptfarbe an</span>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {DESIGN_STYLE_SPECS.map((st) => {
                    const selected = design.style === st.id;
                    const isEdgeToEdge =
                      st.id === 'compact' || st.id === 'overprofessional' || st.id === 'macos';
                    const previewRadius =
                      st.id === 'square' || st.id === 'compact' || st.id === 'industrial' || st.id === 'overprofessional'
                        ? 'rounded-none'
                        : st.id === 'win11' || st.id === 'win7'
                          ? 'rounded-md'
                          : 'rounded-xl';
                    const previewInnerRadius =
                      st.id === 'square' || st.id === 'compact' || st.id === 'industrial' || st.id === 'overprofessional'
                        ? 'rounded-none'
                        : st.id === 'macos'
                          ? 'rounded-full'
                          : st.id === 'win11' || st.id === 'win7'
                            ? 'rounded-[4px]'
                            : 'rounded-lg';
                    const previewShellStyle: React.CSSProperties =
                      st.id === 'win7'
                        ? {
                            background:
                              'linear-gradient(135deg, color-mix(in srgb, var(--qc-accent) 32%, #0c233a), #081320 60%, #102a44)',
                            border: '1px solid rgba(255,255,255,0.42)',
                            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.5)',
                          }
                        : st.id === 'futuristic'
                          ? {
                              background:
                                'radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--qc-accent) 26%, #070910), #070910)',
                              border: '1px solid var(--qc-accent)',
                              boxShadow: '0 0 12px var(--qc-accent-glow)',
                              clipPath:
                                'polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px)',
                            }
                          : st.id === 'industrial'
                            ? {
                                background: 'linear-gradient(180deg, #25282e, #15171b)',
                                border: '2px solid #353942',
                                borderTopColor: 'var(--qc-accent)',
                              }
                            : st.id === 'overprofessional'
                              ? {
                                  background: '#0d0d10',
                                  border: '1px solid #26262c',
                                }
                              : st.id === 'win11'
                                ? {
                                    background:
                                      'radial-gradient(ellipse at 25% 15%, color-mix(in srgb, var(--qc-accent) 28%, #151822), #101218)',
                                    border: '1px solid rgba(255,255,255,0.12)',
                                  }
                                : st.id === 'macos'
                                  ? {
                                      background:
                                        'linear-gradient(145deg, rgba(42,44,54,0.9), rgba(20,22,28,0.96))',
                                      border: '1px solid rgba(255,255,255,0.14)',
                                    }
                                  : st.id === 'square'
                                    ? {
                                        background: '#0d0d12',
                                        border: '1px solid color-mix(in srgb, var(--qc-accent) 45%, #333)',
                                      }
                                    : {
                                        background: '#0d0d14',
                                      };
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          onChange({
                            ...settings,
                            design: { ...design, style: st.id as DesignStyleId, nleSkin: undefined },
                          });
                          onThemeWoosh?.(`Design: ${st.label}`);
                        }}
                        className={`studio-surface flex flex-col gap-2 rounded-xl p-3 text-left transition-all cursor-pointer ${
                          selected ? 'ring-2 ring-[var(--qc-accent)]' : 'hover:scale-[1.01]'
                        }`}
                      >
                        <div
                          className={`flex h-12 w-full items-stretch overflow-hidden ${
                            isEdgeToEdge ? 'gap-[1px] p-0' : 'gap-1.5 p-1.5'
                          } ${previewRadius}`}
                          style={previewShellStyle}
                        >
                          <div
                            className={`h-full w-6 ${
                              isEdgeToEdge ? 'bg-white/[0.08]' : 'bg-white/10'
                            } ${isEdgeToEdge ? 'rounded-none' : previewInnerRadius}`}
                          />
                          <div
                            className={`flex-1 h-full flex flex-col justify-between p-1.5 ${
                              isEdgeToEdge ? 'bg-white/[0.04] rounded-none' : `bg-white/5 ${previewInnerRadius}`
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <div
                                className={`h-1.5 w-10 ${st.id === 'macos' ? 'rounded-full' : 'rounded-[1px]'}`}
                                style={{ backgroundColor: 'var(--qc-accent)' }}
                              />
                              {st.id === 'macos' && (
                                <div className="flex gap-0.5">
                                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400/90" />
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-400/90" />
                                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/90" />
                                </div>
                              )}
                            </div>
                            <div className="flex gap-1">
                              <div className={`h-2.5 flex-1 bg-white/15 ${previewInnerRadius}`} />
                              <div
                                className={`h-2.5 flex-1 opacity-85 ${previewInnerRadius}`}
                                style={{ backgroundColor: 'var(--qc-accent)' }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-zinc-100">{st.label}</span>
                              <span className="rounded bg-white/10 px-1 py-0.5 font-mono text-[9px] text-zinc-300">
                                {st.badge}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">{st.shortDesc}</p>
                          </div>
                          {selected && <Check className="h-4 w-4 shrink-0 qc-accent-text" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent Swatches */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Akzentfarbe</h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {ACCENT_SPECS.map((acc) => {
                    const selected = design.accent === acc.id;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          onChange({ ...settings, design: { ...design, accent: acc.id } });
                          onThemeWoosh?.(`Farbe: ${acc.label}`);
                        }}
                        className={`studio-surface flex items-center justify-between rounded-xl px-3.5 py-3 text-left transition-all cursor-pointer ${
                          selected ? 'ring-1 ring-[var(--qc-accent)]' : 'hover:scale-[1.01]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-5 w-5 rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.5)]"
                            style={{ backgroundColor: acc.swatch }}
                          />
                          <span className="text-xs font-semibold text-zinc-100">{acc.label}</span>
                        </div>
                        {selected && <Check className="h-3.5 w-3.5 qc-accent-text" />}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...settings,
                        design: {
                          ...design,
                          accent: 'custom',
                          customAccentHex: design.customAccentHex || '#f43f5e',
                        },
                      })
                    }
                    className={`studio-surface flex items-center justify-between rounded-xl px-3.5 py-3 text-left transition-all cursor-pointer ${
                      design.accent === 'custom' ? 'ring-1 ring-[var(--qc-accent)]' : 'hover:scale-[1.01]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="h-5 w-5 rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.5)]"
                        style={{
                          background:
                            design.accent === 'custom'
                              ? design.customAccentHex || '#f43f5e'
                              : 'conic-gradient(from 0deg, #f43f5e, #f59e0b, #10b981, #06b6d4, #6366f1, #d946ef, #f43f5e)',
                        }}
                      />
                      <span className="text-xs font-semibold text-zinc-100">Farbrad (Eigen)</span>
                    </div>
                    {design.accent === 'custom' && <Check className="h-3.5 w-3.5 qc-accent-text" />}
                  </button>
                </div>

                {design.accent === 'custom' && (
                  <div className="studio-surface rounded-2xl p-4">
                    <ColorWheel
                      label="Eigene Akzentfarbe wählen"
                      value={design.customAccentHex || '#f43f5e'}
                      minLightness={0.32}
                      maxLightness={0.74}
                      onChange={(hex) =>
                        onChange({
                          ...settings,
                          design: { ...design, accent: 'custom', customAccentHex: hex },
                        })
                      }
                    />
                  </div>
                )}
              </div>

              {/* Surface Theme */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Oberflächen-Stimmung</h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {SURFACE_SPECS.map((sf) => {
                    const selected = design.surface === sf.id;
                    return (
                      <button
                        key={sf.id}
                        type="button"
                        onClick={() => {
                          onChange({ ...settings, design: { ...design, surface: sf.id } });
                          onThemeWoosh?.(`Fläche: ${sf.label}`);
                        }}
                        className={`studio-surface flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer ${
                          selected ? 'ring-1 ring-[var(--qc-accent)]' : 'hover:scale-[1.01]'
                        }`}
                      >
                        <span
                          className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg shadow-[inset_0_1px_4px_rgba(0,0,0,0.65)]"
                          style={{ backgroundColor: sf.appBg }}
                        >
                          <span className="h-5 w-7 rounded-sm shadow-md" style={{ backgroundColor: sf.panelBg }} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-zinc-100">{sf.label}</div>
                          <div className="text-[11px] text-zinc-400">{sf.description}</div>
                        </div>
                        {selected && <Check className="h-4 w-4 shrink-0 qc-accent-text" />}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...settings,
                        design: {
                          ...design,
                          surface: 'custom',
                          customSurfaceHex: design.customSurfaceHex || '#121218',
                        },
                      })
                    }
                    className={`studio-surface flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer sm:col-span-2 ${
                      design.surface === 'custom' ? 'ring-1 ring-[var(--qc-accent)]' : 'hover:scale-[1.01]'
                    }`}
                  >
                    <span
                      className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg shadow-[inset_0_1px_4px_rgba(0,0,0,0.65)]"
                      style={{
                        background:
                          design.surface === 'custom'
                            ? design.customSurfaceHex || '#121218'
                            : 'conic-gradient(from 0deg, #1e1b4b, #172554, #052e16, #3f2e10, #3f1528, #1e1b4b)',
                      }}
                    >
                      <span
                        className="h-5 w-7 rounded-sm shadow-md"
                        style={{ backgroundColor: design.customSurfaceHex || '#121218' }}
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-100">Eigene Studio-Farbe (Farbrad)</div>
                      <div className="text-[11px] text-zinc-400">
                        Dunkler Grundton für Panels, Flächen und Kontrast-Tiefe.
                      </div>
                    </div>
                    {design.surface === 'custom' && <Check className="h-4 w-4 shrink-0 qc-accent-text" />}
                  </button>
                </div>

                {design.surface === 'custom' && (
                  <div className="studio-surface rounded-2xl p-4">
                    <ColorWheel
                      label="Grundton der Studio-Oberfläche"
                      value={design.customSurfaceHex || '#121218'}
                      minLightness={0.04}
                      maxLightness={0.2}
                      onChange={(hex) =>
                        onChange({
                          ...settings,
                          design: { ...design, surface: 'custom', customSurfaceHex: hex },
                        })
                      }
                    />
                  </div>
                )}
              </div>

              {/* Radius, Shadow & Scale */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-200">Ecken-Rundung</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([['sharp', 'Scharf'], ['studio', 'Studio'], ['soft', 'Weich']] as Array<[RadiusId, string]>).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onChange({ ...settings, design: { ...design, radius: id } })}
                        className={`rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                          design.radius === id ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-200">Schatten-Tiefe</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([['subtle', 'Dezent'], ['normal', 'Normal'], ['deep', 'Stark']] as Array<[ShadowDepthId, string]>).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => onChange({ ...settings, design: { ...design, shadowDepth: id } })}
                        className={`rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                          design.shadowDepth === id ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-200">UI-Größe</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([[0.92, '92%'], [1, '100%'], [1.08, '108%']] as Array<[number, string]>).map(([val, label]) => (
                      <button
                        key={label}
                        type="button"
                        onClick={() => onChange({ ...settings, design: { ...design, uiScale: val } })}
                        className={`rounded-lg py-1.5 font-mono text-[11px] font-semibold cursor-pointer ${
                          Math.abs(design.uiScale - val) < 0.01 ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <ToggleSwitch
                  checked={design.reducedMotion}
                  onChange={(v) => onChange({ ...settings, design: { ...design, reducedMotion: v } })}
                  label="Reduzierte Bewegung"
                  description="Deaktiviert Übergangs- und Hover-Animationen."
                />
                <ToggleSwitch
                  checked={design.showShortcutHints}
                  onChange={(v) => onChange({ ...settings, design: { ...design, showShortcutHints: v } })}
                  label="Hotkey-Hinweise anzeigen"
                  description="Zeigt aktive Kürzel kompakt in der Transportleiste."
                />
              </div>
            </>
          )}

          {/* MIMIC-THEMES */}
          {section === 'mimic' && (() => {
            const activeMimicId = design.nleSkin ?? layout.nlePresetId;
            const activePreset = activeMimicId
              ? NLE_LAYOUT_PRESETS.find((p) => p.nleId === activeMimicId)
              : undefined;
            const activeSpec = activeMimicId ? MIMIC_THEME_SPECS[activeMimicId] : undefined;

            const handleResetQuickCut = () => {
              onChange(resetSettingsToQuickCut(settings));
              onThemeWoosh?.('Quick Cut');
              onNotify('Zurück zum Standard-Design von Quick Cut gewechselt.');
            };

            return (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2
                      className="text-xl font-bold tracking-tight text-zinc-50"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Mimic-Themes
                    </h2>
                    <p className="mt-0.5 text-xs text-zinc-400">
                      Verwandelt Farben, Button-Anordnungen, Menüleisten und Arbeitsbereiche in das echte Gefühl bekannter Schnittprogramme.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetQuickCut}
                    disabled={!design.nleSkin && !layout.nlePresetId}
                    className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      design.nleSkin || layout.nlePresetId ? 'studio-btn-primary' : 'studio-btn'
                    }`}
                    title="Mimic-Theme beenden und das originale Quick-Cut-Layout samt Theme wiederherstellen"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Zurück zu Quick Cut
                  </button>
                </div>

                {/* Active Status Banner */}
                <div
                  className="studio-well rounded-2xl p-4"
                  style={
                    activePreset?.accentHex
                      ? { borderColor: `color-mix(in srgb, ${activePreset.accentHex} 45%, transparent)` }
                      : undefined
                  }
                >
                  {activePreset && activeSpec ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: activePreset.accentHex ?? '#f43f5e' }}
                          />
                          <div>
                            <div className="text-sm font-bold text-zinc-50">
                              Aktiv: {activePreset.label}
                            </div>
                            <div className="text-[11px] text-zinc-400">
                              {activeSpec.transportSummary}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleResetQuickCut}
                          className="studio-btn flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Deaktivieren
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {activeSpec.chromeFeatures.map((feat) => (
                          <span
                            key={feat}
                            className="rounded-md bg-white/6 px-2 py-1 text-[10.5px] font-medium text-zinc-200"
                          >
                            {feat}
                          </span>
                        ))}
                      </div>
                      <div className="text-[10.5px] text-zinc-500">
                        Timeline-Leiste: {activeSpec.toolbarSummary}
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="qc-logo-tile flex h-9 w-9 items-center justify-center rounded-xl text-xs font-extrabold text-zinc-50">
                          QC
                        </div>
                        <div>
                          <div className="text-sm font-bold text-zinc-100">Quick Cut Standard aktiv</div>
                          <div className="text-[11px] text-zinc-400">
                            Wähle unten ein Schnittprogramm, um Farben, Button-Layouts und Programm-Menüs zu übernehmen.
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 3 Depth-Tier Toggles */}
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <ToggleSwitch
                    checked={applyPresetTheme}
                    onChange={setApplyPresetTheme}
                    label="Farben & Stil"
                    description="Übernimmt Palette, Kanten und Clip-Farben."
                  />
                  <ToggleSwitch
                    checked={design.mimicButtonLayouts}
                    onChange={(v) =>
                      onChange({ ...settings, design: { ...design, mimicButtonLayouts: v } })
                    }
                    label="Button- & Toolbar-Layouts"
                    description="Teilen/Rendern, Transport, Premiere-Tools."
                  />
                  <ToggleSwitch
                    checked={design.mimicChrome}
                    onChange={(v) =>
                      onChange({ ...settings, design: { ...design, mimicChrome: v } })
                    }
                    label="Programm-Chrome & Menüs"
                    description="Top-Menüleisten, Rails & Resolve-Bars."
                  />
                </div>

                {/* 6 NLE Program Cards */}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {NLE_LAYOUT_PRESETS.map((preset: LayoutPreset) => {
                    const isActive = activeMimicId === preset.nleId;
                    const spec = preset.nleId ? MIMIC_THEME_SPECS[preset.nleId] : undefined;
                    const pOrder = preset.patch.panelOrder ?? ['media', 'preview', 'inspector'];
                    const pHeaderBottom = preset.patch.headerPosition === 'bottom';
                    const pTimelineTop = preset.patch.timelinePosition === 'top';
                    const pGap = (preset.patch.panelGap ?? 2) <= 2 ? 'gap-[1.5px]' : 'gap-1';
                    const pRad =
                      preset.nleId === 'vegas'
                        ? 'rounded-none'
                        : preset.nleId === 'premiere' || preset.nleId === 'resolve' || preset.nleId === 'camtasia'
                          ? 'rounded-[2px]'
                          : 'rounded-md';
                    const pAccent = preset.accentHex ?? '#f43f5e';
                    const pSurface = preset.surfaceHex ?? '#18181f';

                    const renderMiniBar = (label: string) => (
                      <div
                        className={`flex h-2.5 shrink-0 items-center justify-between px-1.5 ${pRad}`}
                        style={{
                          backgroundColor: pSurface,
                          borderBottom:
                            !pHeaderBottom && preset.nleId === 'camtasia'
                              ? `1.5px solid ${pAccent}`
                              : undefined,
                          borderTop:
                            pHeaderBottom && preset.nleId === 'resolve'
                              ? `1px solid ${pAccent}`
                              : undefined,
                        }}
                      >
                        <span className="h-1 w-4 rounded-full opacity-80" style={{ backgroundColor: pAccent }} />
                        <span className="text-[7px] font-mono uppercase tracking-wider text-zinc-500">
                          {label}
                        </span>
                      </div>
                    );

                    const renderMiniTimeline = () => {
                      const clip1 =
                        preset.nleId === 'filmora'
                          ? '#6f7ee8'
                          : preset.nleId === 'resolve'
                            ? '#d97828'
                            : preset.nleId === 'premiere'
                              ? '#4a7ea8'
                              : preset.nleId === 'vegas'
                                ? '#d6614d'
                                : preset.nleId === 'camtasia'
                                  ? '#495462'
                                  : '#1b6d78';
                      const clip2 =
                        preset.nleId === 'filmora'
                          ? '#3f76c9'
                          : preset.nleId === 'resolve'
                            ? '#3d8f75'
                            : preset.nleId === 'premiere'
                              ? '#4f9f6f'
                              : preset.nleId === 'vegas'
                                ? '#3b82d6'
                                : preset.nleId === 'camtasia'
                                  ? '#606d7d'
                                  : '#1d5687';
                      const phColor =
                        preset.nleId === 'capcut'
                          ? '#ffffff'
                          : preset.nleId === 'filmora'
                            ? '#f25f5c'
                            : preset.nleId === 'resolve'
                              ? '#e34d3f'
                              : preset.nleId === 'premiere'
                                ? '#2d8ceb'
                                : preset.nleId === 'camtasia'
                                  ? '#8bc53f'
                                  : '#e4e4ec';
                      return (
                        <div
                          className={`relative flex h-6 shrink-0 flex-col justify-center gap-[2px] px-1.5 ${pRad}`}
                          style={{ backgroundColor: pSurface }}
                        >
                          <div className="flex items-center gap-[2px]">
                            <span className="h-1.5 w-6 rounded-[1px]" style={{ backgroundColor: clip1 }} />
                            <span className="h-1.5 w-8 rounded-[1px]" style={{ backgroundColor: clip1, opacity: 0.78 }} />
                            <span className="h-1.5 flex-1 rounded-[1px] bg-white/10" />
                          </div>
                          <div className="flex items-center gap-[2px]">
                            <span className="h-1.5 w-10 rounded-[1px]" style={{ backgroundColor: clip2 }} />
                            <span className="h-1.5 w-5 rounded-[1px]" style={{ backgroundColor: clip2, opacity: 0.65 }} />
                          </div>
                          <span
                            className="pointer-events-none absolute top-0 bottom-0 left-[42%] w-[1.5px]"
                            style={{ backgroundColor: phColor }}
                          />
                        </div>
                      );
                    };

                    const renderMiniRow = () => (
                      <div className={`flex min-h-0 flex-1 ${pGap}`}>
                        {spec?.hasSidebarRail && (
                          <div
                            className={`flex w-2 shrink-0 flex-col items-center gap-[2px] py-1 ${pRad}`}
                            style={{ backgroundColor: pSurface }}
                          >
                            <span className="h-1 w-1 rounded-full" style={{ backgroundColor: pAccent }} />
                            <span className="h-1 w-1 rounded-full bg-white/25" />
                            <span className="h-1 w-1 rounded-full bg-white/20" />
                          </div>
                        )}
                        {pOrder.map((pk) => {
                          const isPrev = pk === 'preview';
                          const isFocused =
                            (preset.nleId === 'premiere' && pk === 'preview') ||
                            (preset.nleId === 'camtasia' && pk === 'inspector');
                          return (
                            <div
                              key={pk}
                              className={`flex flex-col items-center justify-center ${pRad}`}
                              style={{
                                flex: isPrev ? '1.5 1 0%' : '0.8 1 0%',
                                backgroundColor: isPrev ? '#0a0a0d' : pSurface,
                                border: isFocused
                                  ? `1px solid ${pAccent}`
                                  : '1px solid rgba(255,255,255,0.06)',
                              }}
                            >
                              {isPrev ? (
                                <div className="h-3.5 w-6 rounded-[1px] bg-white/12" />
                              ) : (
                                <div className="flex flex-col gap-[2px] w-full px-1">
                                  <div className="h-1 w-full rounded-[1px] bg-white/15" />
                                  <div className="h-1 w-3/4 rounded-[1px] bg-white/10" />
                                  <div
                                    className="h-1 w-1/2 rounded-[1px]"
                                    style={{ backgroundColor: pAccent, opacity: 0.65 }}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          const nextLayout = { ...layout, ...preset.patch };
                          const nextDesign =
                            applyPresetTheme && preset.designPatch
                              ? { ...design, ...preset.designPatch }
                              : { ...design, nleSkin: preset.nleId };
                          onChange({
                            ...settings,
                            layout: nextLayout,
                            design: nextDesign,
                          });
                          onThemeWoosh?.(preset.label);
                          onNotify(
                            applyPresetTheme
                              ? `Mimic-Theme „${preset.label}“ aktiviert.`
                              : `Mimic-Layout „${preset.label}“ aktiviert.`
                          );
                        }}
                        className={`studio-surface flex flex-col gap-2.5 rounded-xl p-3 text-left transition-all cursor-pointer ${
                          isActive ? 'ring-2' : 'hover:scale-[1.01]'
                        }`}
                        style={
                          isActive
                            ? ({ '--tw-ring-color': pAccent } as React.CSSProperties)
                            : undefined
                        }
                      >
                        {/* Mini NLE Wireframe */}
                        <div
                          className={`flex h-24 w-full flex-col p-1.5 ${pGap} ${pRad}`}
                          style={{
                            backgroundColor: '#09090b',
                            border: isActive
                              ? `1px solid ${pAccent}`
                              : '1px solid rgba(255,255,255,0.08)',
                          }}
                        >
                          {spec?.hasMenuBar && (
                            <div className="flex h-1.5 shrink-0 items-center gap-1 px-1" style={{ backgroundColor: pSurface }}>
                              <span className="h-0.5 w-2 rounded-full bg-white/40" />
                              <span className="h-0.5 w-2.5 rounded-full bg-white/30" />
                              <span className="h-0.5 w-2 rounded-full bg-white/25" />
                              <span className="h-0.5 w-2.5 rounded-full bg-white/20" />
                            </div>
                          )}
                          {!pHeaderBottom && renderMiniBar(preset.badge ?? preset.label)}
                          {pTimelineTop && renderMiniTimeline()}
                          {renderMiniRow()}
                          {!pTimelineTop && renderMiniTimeline()}
                          {pHeaderBottom && renderMiniBar('PAGES')}
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm"
                                style={{ backgroundColor: pAccent }}
                              />
                              <span className="text-xs font-bold text-zinc-100">{preset.label}</span>
                              {preset.badge && (
                                <span className="rounded bg-white/8 px-1 py-0.5 font-mono text-[9px] text-zinc-400">
                                  {preset.badge}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[10.5px] leading-snug text-zinc-400">
                              {preset.description}
                            </p>
                          </div>
                          {isActive && (
                            <Check className="h-4 w-4 shrink-0" style={{ color: pAccent }} />
                          )}
                        </div>

                        {spec && (
                          <div className="mt-auto flex flex-wrap gap-1 pt-1 border-t border-white/6">
                            {spec.chromeFeatures.slice(0, 3).map((feat) => (
                              <span
                                key={feat}
                                className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] text-zinc-400"
                              >
                                {feat}
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {/* LAYOUT & PANELS */}
          {section === 'layout' && (
            <>
              <div>
                <h2
                  className="text-xl font-bold tracking-tight text-zinc-50"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Panel-Anordnung & Größen
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Ordne jedes Studio-Panel frei an. Im Editor kannst du Lücken zwischen Panels zusätzlich direkt per Maus ziehen.
                </p>
              </div>

              {/* Live Mini Diagram */}
              <div className="studio-well rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Live-Schema deiner Arbeitsfläche</span>
                  <span className="font-mono tabular-nums text-zinc-500">
                    Gap {layout.panelGap}px · T {layout.timelineHeight}px
                  </span>
                </div>
                <div
                  className="flex h-44 flex-col rounded-xl bg-[var(--qc-app-bg)] p-2"
                  style={{ gap: `${Math.max(1, Math.round(layout.panelGap * 0.5))}px` }}
                >
                  {layout.headerPosition === 'top' && (
                    <div className="flex h-4 shrink-0 items-center justify-between rounded-md bg-[var(--qc-panel-bg)] px-2 text-[9px] font-semibold text-zinc-400">
                      <span>Kopfleiste</span>
                      <span>QC</span>
                    </div>
                  )}

                  {layout.timelinePosition === 'top' && layout.showTimeline && (
                    <div
                      className="flex shrink-0 items-center justify-center rounded-md bg-[var(--qc-panel-bg)] text-[10px] font-semibold text-amber-200/90"
                      style={{ height: `${Math.max(24, Math.round((layout.timelineHeight / 480) * 62))}px` }}
                    >
                      Timeline ({layout.timelineHeight}px)
                    </div>
                  )}

                  <div
                    className="flex min-h-0 flex-1"
                    style={{ gap: `${Math.max(1, Math.round(layout.panelGap * 0.5))}px` }}
                  >
                    {layout.panelOrder.map((key) => {
                      if (key === 'media' && !layout.showMedia) return null;
                      if (key === 'inspector' && !layout.showInspector) return null;
                      const flexGrow = key === 'preview' ? 1 : 0;
                      const basisPct =
                        key === 'media'
                          ? `${Math.round((layout.mediaWidth / 1280) * 100)}%`
                          : key === 'inspector'
                            ? `${Math.round((layout.inspectorWidth / 1280) * 100)}%`
                            : undefined;
                      return (
                        <div
                          key={key}
                          className={`flex flex-col items-center justify-center rounded-md px-1 text-[10px] font-semibold ${PANEL_LABELS[key].tone}`}
                          style={{
                            flex: flexGrow ? '1 1 0%' : `0 0 ${basisPct}`,
                            minWidth: key === 'preview' ? '30%' : '14%',
                          }}
                        >
                          <span>{PANEL_LABELS[key].label}</span>
                          {key === 'media' && <span className="font-mono text-[9px] opacity-75">{layout.mediaWidth}px</span>}
                          {key === 'inspector' && <span className="font-mono text-[9px] opacity-75">{layout.inspectorWidth}px</span>}
                          {key === 'preview' && layout.showTransport && (
                            <span className="mt-1 rounded bg-black/30 px-1.5 py-0.5 text-[8px] opacity-75">Transport</span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {layout.timelinePosition === 'bottom' && layout.showTimeline && (
                    <div
                      className="flex shrink-0 items-center justify-center rounded-md bg-[var(--qc-panel-bg)] text-[10px] font-semibold text-amber-200/90"
                      style={{ height: `${Math.max(24, Math.round((layout.timelineHeight / 480) * 62))}px` }}
                    >
                      Timeline ({layout.timelineHeight}px)
                    </div>
                  )}

                  {layout.headerPosition === 'bottom' && (
                    <div className="flex h-4 shrink-0 items-center justify-between rounded-md bg-[var(--qc-panel-bg)] px-2 text-[9px] font-semibold text-zinc-400">
                      <span>Kopfleiste</span>
                      <span>QC</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Compact Jump Banner to Mimic-Themes */}
              <div className="studio-surface flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--qc-accent-soft)] text-[var(--qc-accent-text)]">
                    <Layers className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-zinc-100">
                      Programm-Vorlagen wohnen jetzt in „Mimic-Themes“
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Camtasia, Filmora, Vegas Pro, DaVinci Resolve, Premiere Pro & CapCut inkl. echter Menüs, Rails und Button-Layouts.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSection('mimic')}
                  className="studio-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold shrink-0 cursor-pointer"
                >
                  Mimic-Themes öffnen
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Classic Quick Presets */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Weitere Schnell-Vorlagen</h3>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {LAYOUT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onChange({
                          ...settings,
                          layout: { ...layout, ...preset.patch, nlePresetId: undefined },
                        });
                        onNotify(`Layout „${preset.label}“ aktiviert.`);
                      }}
                      className="studio-surface flex flex-col items-start rounded-xl px-4 py-3 text-left transition-all hover:scale-[1.01] cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                        <Sparkles className="h-3.5 w-3.5 qc-accent-text" />
                        {preset.label}
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-zinc-400">{preset.description}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Exact Column Order */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-zinc-200">Spalten-Reihenfolge (Links → Rechts)</h3>
                <div className="grid grid-cols-3 gap-2.5">
                  {layout.panelOrder.map((panelKey, idx) => (
                    <div
                      key={panelKey}
                      className="studio-surface flex items-center justify-between gap-2 rounded-xl px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-mono text-zinc-500">Slot {idx + 1}</div>
                        <div className="text-xs font-semibold text-zinc-100">{PANEL_LABELS[panelKey].label}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => movePanelOrder(idx, -1)}
                          className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-25 cursor-pointer"
                          title="Nach links verschieben"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 2}
                          onClick={() => movePanelOrder(idx, 1)}
                          className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-25 cursor-pointer"
                          title="Nach rechts verschieben"
                        >
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Positions */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-200">Timeline-Position</div>
                  <div className="grid grid-cols-2 gap-2">
                    {([['bottom', 'Unten (Standard)'], ['top', 'Oben']] as const).map(([pos, label]) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => onChange({ ...settings, layout: { ...layout, timelinePosition: pos } })}
                        className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                          layout.timelinePosition === pos ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-200">Kopfleisten-Position</div>
                  <div className="grid grid-cols-2 gap-2">
                    {([['top', 'Oben (Standard)'], ['bottom', 'Unten']] as const).map(([pos, label]) => (
                      <button
                        key={pos}
                        type="button"
                        onClick={() => onChange({ ...settings, layout: { ...layout, headerPosition: pos } })}
                        className={`rounded-lg py-2 text-xs font-semibold cursor-pointer ${
                          layout.headerPosition === pos ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Exact Size Sliders */}
              <div className="grid gap-3 sm:grid-cols-2">
                <RangeSetting
                  label="Medien-Breite"
                  valueLabel={`${layout.mediaWidth} px`}
                  min={200}
                  max={460}
                  step={4}
                  value={layout.mediaWidth}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, mediaWidth: v } })}
                />
                <RangeSetting
                  label="Inspector-Breite"
                  valueLabel={`${layout.inspectorWidth} px`}
                  min={220}
                  max={480}
                  step={4}
                  value={layout.inspectorWidth}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, inspectorWidth: v } })}
                />
                <RangeSetting
                  label="Timeline-Höhe"
                  valueLabel={`${layout.timelineHeight} px`}
                  min={180}
                  max={480}
                  step={4}
                  value={layout.timelineHeight}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, timelineHeight: v } })}
                />
                <RangeSetting
                  label="Panel-Abstand (Gap)"
                  valueLabel={`${layout.panelGap} px`}
                  min={0}
                  max={20}
                  step={1}
                  value={layout.panelGap}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, panelGap: v } })}
                />
              </div>

              {/* Visibility toggles */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                <ToggleSwitch
                  checked={layout.showMedia}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, showMedia: v } })}
                  label="Medien-Panel anzeigen"
                />
                <ToggleSwitch
                  checked={layout.showInspector}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, showInspector: v } })}
                  label="Inspector-Panel anzeigen"
                />
                <ToggleSwitch
                  checked={layout.showTimeline}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, showTimeline: v } })}
                  label="Timeline anzeigen"
                />
                <ToggleSwitch
                  checked={layout.showTransport}
                  onChange={(v) => onChange({ ...settings, layout: { ...layout, showTransport: v } })}
                  label="Transportleiste anzeigen"
                />
              </div>
            </>
          )}

          {/* WORKFLOW & PLAYBACK */}
          {section === 'workflow' && (
            <>
              <div>
                <h2
                  className="text-xl font-bold tracking-tight text-zinc-50"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Schnitt & Wiedergabe
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Verhalten beim Importieren, Scrubben und Abspielen festlegen.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Seitenverhältnis</label>
                  <select
                    value={workflow.defaultAspectRatio}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: { ...workflow, defaultAspectRatio: e.target.value as AspectRatioId },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 font-mono text-xs outline-none cursor-pointer"
                  >
                    {ASPECT_RATIOS.map((ar) => (
                      <option key={ar.id} value={ar.id} className="bg-[var(--qc-popover-bg)]">
                        {ar.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Einpass-Modus</label>
                  <select
                    value={workflow.defaultFitMode}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: { ...workflow, defaultFitMode: e.target.value as FitMode },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="contain" className="bg-[var(--qc-popover-bg)]">Einpassen (Contain)</option>
                    <option value="cover" className="bg-[var(--qc-popover-bg)]">Ausfüllen (Cover)</option>
                    <option value="blur-bg" className="bg-[var(--qc-popover-bg)]">Blur-Hintergrund</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-zinc-200">Sprungschritt (Pfeiltasten)</label>
                    <span className="font-mono text-[10px] text-zinc-500">
                      1F: {formatHotkeyDisplay(settings.hotkeys.stepFrameBack)} / {formatHotkeyDisplay(settings.hotkeys.stepFrameForward)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/25 p-1">
                    {([
                      ['seconds', 'Sekunden'],
                      ['frame', 'Frame (genau)'],
                    ] as Array<[StepMode, string]>).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...settings,
                            workflow: { ...workflow, stepMode: mode },
                          })
                        }
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          workflow.stepMode === mode ? 'studio-tab-active' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {workflow.stepMode === 'frame' ? (
                    <div className="space-y-1.5">
                      <select
                        value={workflow.defaultExportFps}
                        onChange={(e) =>
                          onChange({
                            ...settings,
                            workflow: { ...workflow, defaultExportFps: Number(e.target.value) as ExportFps },
                          })
                        }
                        className="studio-btn w-full rounded-lg px-3 py-2 font-mono text-xs outline-none cursor-pointer"
                      >
                        {([24, 25, 30, 50, 60] as ExportFps[]).map((f) => (
                          <option key={f} value={f} className="bg-[var(--qc-popover-bg)]">
                            {f} fps (1 Frame = {(1000 / f).toFixed(1)} ms)
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] leading-snug text-zinc-500">
                        Basis: Projekt-/Export-Bildrate ({getEffectiveFps(workflow)} fps). Nutzt exakte Frame-Rasterung ohne Rundungsdrift.
                      </p>
                    </div>
                  ) : (
                    <select
                      value={workflow.stepSeconds}
                      onChange={(e) =>
                        onChange({
                          ...settings,
                          workflow: { ...workflow, stepSeconds: Number(e.target.value) },
                        })
                      }
                      className="studio-btn w-full rounded-lg px-3 py-2 font-mono text-xs outline-none cursor-pointer"
                    >
                      {[0.05, 0.1, 0.25, 0.5, 1].map((s) => (
                        <option key={s} value={s} className="bg-[var(--qc-popover-bg)]">
                          {s.toFixed(2)} Sekunden
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2.5">
                  <label className="text-xs font-semibold text-zinc-200">Timecode-Anzeige</label>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-black/25 p-1">
                    {([
                      ['centis', 'Hundertstel'],
                      ['frames', 'Frames (SMPTE)'],
                    ] as Array<[TimecodeFormat, string]>).map(([fmt, label]) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...settings,
                            workflow: { ...workflow, timecodeFormat: fmt },
                          })
                        }
                        className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          workflow.timecodeFormat === fmt ? 'studio-tab-active' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="font-mono text-[10px] text-zinc-500">
                    {workflow.timecodeFormat === 'frames'
                      ? `Format: MM:SS:FF @ ${getEffectiveFps(workflow)} fps · Scrubbing rastet auf Frames ein`
                      : 'Format: MM:SS.CC · Alt beim Scrubben rastet auf Frames ein · Klick auf Timecode schaltet um'}
                  </p>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Verhalten am Projektende</label>
                  <select
                    value={workflow.playbackEndBehavior}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          playbackEndBehavior: e.target.value as PlaybackEndBehavior,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="stop-reset" className="bg-[var(--qc-popover-bg)]">Stoppen & zum Anfang</option>
                    <option value="loop" className="bg-[var(--qc-popover-bg)]">Endlos wiederholen (Loop)</option>
                    <option value="stop-end" className="bg-[var(--qc-popover-bg)]">Am Ende stehen bleiben</option>
                  </select>
                </div>
              </div>

              <RangeSetting
                label="Standard-Timeline-Zoom"
                valueLabel={`${workflow.defaultPxPerSec} px/s`}
                min={20}
                max={160}
                step={4}
                value={workflow.defaultPxPerSec}
                onChange={(v) => onChange({ ...settings, workflow: { ...workflow, defaultPxPerSec: v } })}
              />

              <div className="grid gap-2.5 sm:grid-cols-2">
                <ToggleSwitch
                  checked={workflow.defaultSnapping}
                  onChange={(v) => onChange({ ...settings, workflow: { ...workflow, defaultSnapping: v } })}
                  label="Snapping standardmäßig aktiv"
                  description="Magnetisches Einrasten beim Start eingeschaltet."
                />
                <ToggleSwitch
                  checked={workflow.autoPlaceFirstImport}
                  onChange={(v) => onChange({ ...settings, workflow: { ...workflow, autoPlaceFirstImport: v } })}
                  label="Ersten Import direkt ablegen"
                  description="Legt die erste Mediendatei automatisch auf eine leere Timeline."
                />
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">Vorschau-Render-Engine (Performance)</div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">
                      GPU erkannt: <span className="font-mono text-zinc-300">{gpuInfo.renderer}</span>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...settings, workflow: { ...workflow, renderEngine: 'webgl2' } })
                      }
                      disabled={!gpuInfo.supported}
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer disabled:opacity-40 ${
                        workflow.renderEngine === 'webgl2' ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      WebGL2 (GPU)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({ ...settings, workflow: { ...workflow, renderEngine: 'canvas2d' } })
                      }
                      className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer ${
                        workflow.renderEngine === 'canvas2d' ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Canvas2D
                    </button>
                  </div>
                </div>
                <ToggleSwitch
                  checked={workflow.autoGenerateProxy}
                  onChange={(v) => onChange({ ...settings, workflow: { ...workflow, autoGenerateProxy: v } })}
                  label="720p All-Intra Proxy automatisch bei Import erzeugen"
                  description="Erstellt nach dem Import sofort eine flüssig scrollbare Intra-Frame-Kopie im Hintergrund."
                />
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Medien-Importmodus (Einkopieren vs. Eigene Ordner)</div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Entscheide, ob Quick Cut importierte Dateien in seinen eigenen Medienordner kopiert oder direkt aus deinen Originalordnern lädt.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        id: 'reference' as MediaImportMode,
                        title: 'Aus eigenem Ordner nutzen (Standard)',
                        desc: 'Kein Kopieren & null doppelter Speicherplatz. Wenn du eine Datei verschiebst oder löschst, muss sie neu verknüpft werden.',
                        Icon: Link2,
                      },
                      {
                        id: 'copy' as MediaImportMode,
                        title: 'In Quick Cut kopieren',
                        desc: 'Erstellt eine sichere Kopie im hauseigenen Ordner. Das Projekt funktioniert auch, wenn du die Originaldatei verschiebst.',
                        Icon: Copy,
                      },
                    ] as const
                  ).map(({ id, title, desc, Icon }) => {
                    const active = (workflow.mediaImportMode ?? 'reference') === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...settings,
                            workflow: { ...workflow, mediaImportMode: id },
                          })
                        }
                        className={`flex items-start gap-3 rounded-xl p-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--qc-accent-soft)] ring-1 ring-[var(--qc-accent-ring)]'
                            : 'studio-well hover:bg-white/[0.04]'
                        }`}
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            active ? 'bg-[var(--qc-accent)] text-white' : 'bg-white/[0.06] text-zinc-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100">{title}</div>
                          <div className="mt-0.5 text-[10.5px] leading-snug text-zinc-400">{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
                {(workflow.mediaImportMode ?? 'reference') === 'reference' && (
                  <p className="text-[10.5px] leading-snug text-zinc-400">
                    Hinweis: Beim Import per Drag &amp; Drop oder Dateiauswahl wird direkt auf deine Originaldatei verlinkt. Falls dein System keinen Dateipfad liefert (reiner Browser-Upload), kopiert Quick Cut die Datei automatisch sicher ein.
                  </p>
                )}
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-3">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Medien-Speichermodus (Festplatte vs. RAM)</div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    Lege fest, ob Clips immer direkt von der Festplatte gelesen oder für schnelleres Arbeiten in den Arbeitsspeicher geladen werden.
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {(
                    [
                      {
                        id: 'disk' as MediaCacheMode,
                        title: 'Festplatte (Standard)',
                        desc: 'Clips werden direkt gestreamt. Minimaler RAM-Verbrauch – ideal für schwächere PCs und große 4K-Dateien.',
                        Icon: HardDrive,
                      },
                      {
                        id: 'ram' as MediaCacheMode,
                        title: 'Arbeitsspeicher (RAM)',
                        desc: 'Aktive Timeline-Clips werden vollständig in den RAM geladen, damit Scrubbing und Wiedergabe besonders flüssig laufen.',
                        Icon: MemoryStick,
                      },
                    ] as const
                  ).map(({ id, title, desc, Icon }) => {
                    const active = workflow.mediaCacheMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...settings,
                            workflow: { ...workflow, mediaCacheMode: id },
                          })
                        }
                        className={`flex items-start gap-3 rounded-xl p-3 text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-[var(--qc-accent-soft)] ring-1 ring-[var(--qc-accent-ring)]'
                            : 'studio-well hover:bg-white/[0.04]'
                        }`}
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            active ? 'bg-[var(--qc-accent)] text-white' : 'bg-white/[0.06] text-zinc-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-100">{title}</div>
                          <div className="mt-0.5 text-[10.5px] leading-snug text-zinc-400">{desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {workflow.mediaCacheMode === 'ram' && (() => {
                  const ramCfg = computeDynamicRamConfig(capabilities?.systemMemory);
                  const isAuto = workflow.ramCacheAutoLimit !== false;
                  const effectiveLimitMb = isAuto
                    ? ramCfg.recommendedMb
                    : Math.max(256, Math.min(ramCfg.maxManualMb, workflow.ramCacheMaxMb || ramCfg.recommendedMb));
                  const usedMb = Math.round(ramStats.totalBytes / (1024 * 1024));
                  const fillPct = Math.min(100, Math.round((usedMb / Math.max(1, effectiveLimitMb)) * 100));
                  const hasSelectedOption = ramCfg.options.some((o) => o.mb === workflow.ramCacheMaxMb);
                  const selectValue = isAuto
                    ? 'auto'
                    : String(hasSelectedOption ? workflow.ramCacheMaxMb : effectiveLimitMb);
                  const sourceNote =
                    ramCfg.source === 'server'
                      ? `Erkannt: ${formatRamMb(ramCfg.totalMb)} PC-RAM`
                      : ramCfg.source === 'browser'
                        ? `Erkannt: ca. ${formatRamMb(ramCfg.totalMb)} Geräte-RAM`
                        : `Basis: ${formatRamMb(ramCfg.totalMb)} (geschätzt)`;

                  return (
                    <div className="studio-well space-y-2.5 rounded-xl px-3.5 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-semibold text-zinc-200">RAM-Limit:</span>
                          <select
                            value={selectValue}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'auto') {
                                onChange({
                                  ...settings,
                                  workflow: {
                                    ...workflow,
                                    ramCacheAutoLimit: true,
                                    ramCacheMaxMb: ramCfg.recommendedMb,
                                  },
                                });
                              } else {
                                onChange({
                                  ...settings,
                                  workflow: {
                                    ...workflow,
                                    ramCacheAutoLimit: false,
                                    ramCacheMaxMb: Number(val),
                                  },
                                });
                              }
                            }}
                            className="studio-btn rounded-lg px-2.5 py-1 font-mono text-[11px] outline-none cursor-pointer"
                          >
                            <option value="auto" className="bg-[var(--qc-popover-bg)]">
                              Automatisch ({formatRamMb(ramCfg.recommendedMb)})
                            </option>
                            {ramCfg.options.map((opt) => (
                              <option
                                key={opt.mb}
                                value={String(opt.mb)}
                                className="bg-[var(--qc-popover-bg)]"
                              >
                                {opt.label}
                              </option>
                            ))}
                            {!isAuto &&
                              !ramCfg.options.some((o) => o.mb === effectiveLimitMb) && (
                                <option
                                  value={String(effectiveLimitMb)}
                                  className="bg-[var(--qc-popover-bg)]"
                                >
                                  {formatRamMb(effectiveLimitMb)} (Benutzerdefiniert)
                                </option>
                              )}
                          </select>
                          <span className="text-[10.5px] text-zinc-400">
                            {sourceNote}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={ramStats.count === 0 && ramStats.loadingCount === 0}
                          onClick={() => {
                            ramClipCache.clearAll();
                            onNotify?.('RAM-Cache geleert.');
                          }}
                          className="studio-btn inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold text-zinc-300 disabled:opacity-40 cursor-pointer"
                          title="Alle zwischengespeicherten Clips sofort aus dem Arbeitsspeicher entfernen"
                        >
                          <Trash2 className="h-3 w-3" />
                          RAM leeren
                        </button>
                      </div>

                      <div className="space-y-1">
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full bg-[var(--qc-accent)] transition-all duration-300"
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-zinc-400">
                          <span className="flex items-center gap-1.5">
                            {ramStats.loadingCount > 0 && (
                              <Loader2 className="h-3 w-3 animate-spin text-[var(--qc-accent)]" />
                            )}
                            {ramStats.loadingCount > 0
                              ? `Lädt in RAM (${ramStats.loadingPct}%)…`
                              : `Belegt: ${formatRamMb(usedMb)} / ${formatRamMb(effectiveLimitMb)} · ${ramStats.count} ${ramStats.count === 1 ? 'Clip' : 'Clips'}`}
                          </span>
                          <span>
                            {ramStats.skippedCount > 0
                              ? `${ramStats.skippedCount} zu groß (von Festplatte)`
                              : `Auswahl angepasst bis ${formatRamMb(ramCfg.maxManualMb)}`}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </>
          )}

          {/* EXPORT & DATA */}
          {section === 'export' && (
            <>
              <div>
                <h2
                  className="text-xl font-bold tracking-tight text-zinc-50"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Export-Standards & Backup
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Voreinstellungen für den Export-Dialog sowie Sicherung deiner Konfiguration.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Format</label>
                  <select
                    value={workflow.defaultExportFormat}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportFormat: e.target.value as ExportFormat,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 font-mono text-xs outline-none cursor-pointer"
                  >
                    <option value="mp4" className="bg-[var(--qc-popover-bg)]">MP4</option>
                    <option value="mov" className="bg-[var(--qc-popover-bg)]">MOV</option>
                    <option value="mkv" className="bg-[var(--qc-popover-bg)]">MKV</option>
                    <option value="webm" className="bg-[var(--qc-popover-bg)]">WebM</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Auflösung</label>
                  <select
                    value={workflow.defaultExportResolution}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportResolution: e.target.value as ExportResolution,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="480p" className="bg-[var(--qc-popover-bg)]">480p (SD)</option>
                    <option value="720p" className="bg-[var(--qc-popover-bg)]">720p (HD)</option>
                    <option value="1080p" className="bg-[var(--qc-popover-bg)]">1080p (Full HD)</option>
                    <option value="1440p" className="bg-[var(--qc-popover-bg)]">1440p (2K QHD)</option>
                    <option value="2160p" className="bg-[var(--qc-popover-bg)]">2160p (4K UHD)</option>
                    <option value="4320p" className="bg-[var(--qc-popover-bg)]">4320p (8K UHD)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Bildrate</label>
                  <select
                    value={workflow.defaultExportFps}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportFps: Number(e.target.value) as ExportFps,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 font-mono text-xs outline-none cursor-pointer"
                  >
                    <option value={24} className="bg-[var(--qc-popover-bg)]">24 fps</option>
                    <option value={25} className="bg-[var(--qc-popover-bg)]">25 fps</option>
                    <option value={30} className="bg-[var(--qc-popover-bg)]">30 fps</option>
                    <option value={50} className="bg-[var(--qc-popover-bg)]">50 fps</option>
                    <option value={60} className="bg-[var(--qc-popover-bg)]">60 fps</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Codec</label>
                  <select
                    value={workflow.defaultExportCodec}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportCodec: e.target.value as ExportCodec,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="h264" className="bg-[var(--qc-popover-bg)]">H.264 / AVC (kompatibel)</option>
                    <option value="h265" className="bg-[var(--qc-popover-bg)]">H.265 / HEVC (kompakt)</option>
                    <option value="vp9" className="bg-[var(--qc-popover-bg)]">VP9 (Web)</option>
                    <option value="av1" className="bg-[var(--qc-popover-bg)]">AV1 (Max. Kompression)</option>
                    <option value="prores" className="bg-[var(--qc-popover-bg)]">Apple ProRes 422</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Qualität</label>
                  <select
                    value={workflow.defaultExportQuality}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportQuality: e.target.value as ExportQualityPreset,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="best" className="bg-[var(--qc-popover-bg)]">Beste (CRF 17)</option>
                    <option value="high" className="bg-[var(--qc-popover-bg)]">Hoch / Empfohlen (CRF 20)</option>
                    <option value="balanced" className="bg-[var(--qc-popover-bg)]">Ausgewogen (CRF 23)</option>
                    <option value="compact" className="bg-[var(--qc-popover-bg)]">Kompakt (CRF 27)</option>
                    <option value="tiny" className="bg-[var(--qc-popover-bg)]">Minimalgröße (CRF 31)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <label className="text-xs font-semibold text-zinc-200">Standard-Encoder</label>
                  <select
                    value={workflow.defaultExportEncoder}
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportEncoder: e.target.value as ExportEncoder,
                        },
                      })
                    }
                    className="studio-btn w-full rounded-lg px-3 py-2 text-xs outline-none cursor-pointer"
                  >
                    <option value="auto" className="bg-[var(--qc-popover-bg)]">Automatisch ({capabilities?.detectedDefault?.toUpperCase() || 'CPU'})</option>
                    <option value="nvenc" className="bg-[var(--qc-popover-bg)]">NVIDIA NVENC{!capabilities?.nvenc ? ' (Auto-Fallback)' : ''}</option>
                    <option value="amf" className="bg-[var(--qc-popover-bg)]">AMD AMF{!capabilities?.amf ? ' (Auto-Fallback)' : ''}</option>
                    <option value="vaapi" className="bg-[var(--qc-popover-bg)]">VAAPI AMD/Intel{!capabilities?.vaapi ? ' (Auto-Fallback)' : ''}</option>
                    <option value="qsv" className="bg-[var(--qc-popover-bg)]">Intel Quick Sync{!capabilities?.qsv ? ' (Auto-Fallback)' : ''}</option>
                    <option value="videotoolbox" className="bg-[var(--qc-popover-bg)]">Apple VideoToolbox{!capabilities?.videotoolbox ? ' (Auto-Fallback)' : ''}</option>
                    <option value="cpu" className="bg-[var(--qc-popover-bg)]">CPU (x264 / x265 / VP9 / AV1)</option>
                  </select>
                </div>
              </div>

              <div className="studio-surface rounded-xl p-4 space-y-2">
                <label className="text-xs font-semibold text-zinc-200">Standard-Speicherordner (Export)</label>
                <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                  <input
                    id="qc-default-export-folder"
                    type="text"
                    value={workflow.defaultExportFolder ?? ''}
                    placeholder="z. B. /home/name/Videos oder C:\Users\Name\Videos (Desktop: automatisch Videos-Ordner)"
                    onChange={(e) =>
                      onChange({
                        ...settings,
                        workflow: {
                          ...workflow,
                          defaultExportFolder: e.target.value,
                        },
                      })
                    }
                    className="studio-well min-w-0 flex-1 rounded-lg px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
                  />
                  <button
                    type="button"
                    disabled={pickingExportFolder}
                    onClick={async () => {
                      setPickingExportFolder(true);
                      try {
                        const resp = await fetch('/api/export/pick-folder', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ initialDir: workflow.defaultExportFolder || '' }),
                        });
                        if (resp.ok) {
                          const data = (await resp.json()) as { supported?: boolean; path?: string | null };
                          if (data.supported) {
                            if (data.path) {
                              onChange({
                                ...settings,
                                workflow: {
                                  ...workflow,
                                  defaultExportFolder: data.path,
                                },
                              });
                            }
                            return;
                          }
                        }
                      } catch {
                        // fall back to focusing input
                      } finally {
                        setPickingExportFolder(false);
                      }
                      document.getElementById('qc-default-export-folder')?.focus();
                    }}
                    className="studio-btn flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-55 cursor-pointer"
                    title="Permanenten Export-Ordner wählen"
                  >
                    {pickingExportFolder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5" />
                    )}
                    {pickingExportFolder ? 'Öffne…' : 'Ordner wählen…'}
                  </button>
                </div>
                <p className="text-[10.5px] leading-relaxed text-zinc-400">
                  Exporte werden direkt in diesen Ordner gespeichert (ohne extra Download-Button). Im Export-Dialog kannst du jederzeit einen anderen Ordner nur für den jeweiligen Export wählen.
                </p>
              </div>

              <div className="studio-surface rounded-2xl p-4 space-y-3">
                <div className="text-xs font-semibold text-zinc-200">Konfiguration sichern oder laden</div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="studio-btn flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Als JSON exportieren
                  </button>
                  <button
                    type="button"
                    onClick={() => importInputRef.current?.click()}
                    className="studio-btn flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    JSON importieren
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImportJson(f);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
