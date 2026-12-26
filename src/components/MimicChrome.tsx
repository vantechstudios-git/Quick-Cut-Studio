import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Circle,
  Copy,
  Crop,
  Download,
  Eye,
  FileArchive,
  Film,
  FolderOpen,
  Keyboard,
  Layers,
  Maximize2,
  Menu,
  Mic,
  Minus,
  MousePointer2,
  Music,
  Palette,
  RotateCcw,
  Save,
  Scissors,
  Settings,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Unlink,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { ASPECT_RATIOS } from '../catalog';
import type { NlePresetId } from '../settings';
import { MIMIC_THEME_SPECS } from '../settings';
import type { AspectRatioId, FitMode, StudioMode, WorkspacePreset } from '../types';
import type { InspectorTab } from './Inspector';

export type MediaBinTabId = 'media' | 'effects' | 'templates';

export interface MimicActions {
  onImportMedia: () => void;
  onSaveArchive: () => void;
  onOpenArchive: () => void;
  onOpenExternalImport: () => void;
  onExport: () => void;
  onGenerateDemo: () => void;
  onUndo: () => void;
  canUndo: boolean;
  onSplit: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onDetachAudio: () => void;
  onAddAdjustmentLayer: () => void;
  onAddPopup: () => void;
  onAddSubtitle: () => void;
  onOpenAutoCut: () => void;
  onOpenRecorder: () => void;
  onOpenCropZoomSelected: () => void;
  onTakeScreenshot: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
  onOpenMimicSettings: () => void;
  onResetToQuickCut: () => void;
  onToggleMedia: () => void;
  onToggleInspector: () => void;
  onToggleTimeline: () => void;
  onToggleMixer: () => void;
  onToggleFullscreen: () => void;
  onToggleRazor: () => void;
  onSwitchStudio: (mode: StudioMode) => void;
  onSwitchWorkspace: (ws: WorkspacePreset) => void;
  onSwitchMediaTab: (tab: MediaBinTabId) => void;
  onSwitchInspectorTab: (tab: InspectorTab) => void;
  onSetProjectName: (name: string) => void;
  onSetAspectRatio: (ar: AspectRatioId) => void;
  onSetFitMode: (fit: FitMode) => void;
  aspectRatio: AspectRatioId;
  fitMode: FitMode;
  razorMode: boolean;
  showMedia: boolean;
  showInspector: boolean;
  showTimeline: boolean;
  mixerOpen: boolean;
  studioMode: StudioMode;
  workspace: WorkspacePreset;
  mediaTab: MediaBinTabId;
  projectName: string;
  isDesktop?: boolean;
  isWinMaximized?: boolean;
  onWinMinimize?: () => void;
  onWinToggleMaximize?: () => void;
  onWinClose?: () => void;
  onHeaderPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onHeaderDoubleClick?: (e: React.MouseEvent<HTMLElement>) => void;
}

type MenuKey = 'file' | 'edit' | 'view' | 'tools' | 'studio';

interface MenuEntry {
  id: string;
  label: string;
  icon?: React.ReactNode;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

function buildMenuEntries(skin: NlePresetId, actions: MimicActions): Record<MenuKey, MenuEntry[]> {
  const spec = MIMIC_THEME_SPECS[skin];
  return {
    file: [
      { id: 'import', label: 'Medien importieren…', icon: <Upload className="h-3.5 w-3.5" />, hint: 'Strg+I', onClick: actions.onImportMedia },
      { id: 'demo', label: 'Testprojekt laden', icon: <Sparkles className="h-3.5 w-3.5" />, onClick: actions.onGenerateDemo },
      { id: 'save', label: 'Projekt speichern (.qcs)', icon: <Save className="h-3.5 w-3.5" />, hint: 'Strg+S', dividerBefore: true, onClick: actions.onSaveArchive },
      { id: 'open', label: 'Projekt öffnen (.qcs)…', icon: <FolderOpen className="h-3.5 w-3.5" />, onClick: actions.onOpenArchive },
      { id: 'ext', label: 'Filmora / Camtasia importieren…', icon: <FileArchive className="h-3.5 w-3.5" />, onClick: actions.onOpenExternalImport },
      { id: 'export', label: `${spec.exportLabel}…`, icon: <Download className="h-3.5 w-3.5" />, hint: 'Strg+E', dividerBefore: true, onClick: actions.onExport },
    ],
    edit: [
      { id: 'undo', label: 'Rückgängig', icon: <Undo2 className="h-3.5 w-3.5" />, hint: 'Strg+Z', disabled: !actions.canUndo, onClick: actions.onUndo },
      { id: 'split', label: 'Clip am Playhead teilen', icon: <Scissors className="h-3.5 w-3.5" />, hint: 'S', dividerBefore: true, onClick: actions.onSplit },
      { id: 'dup', label: 'Auswahl duplizieren', icon: <Copy className="h-3.5 w-3.5" />, hint: 'Strg+D', onClick: actions.onDuplicate },
      { id: 'detach', label: 'Audio & Video trennen', icon: <Unlink className="h-3.5 w-3.5" />, hint: 'Umschalt+D', onClick: actions.onDetachAudio },
      { id: 'del', label: 'Auswahl löschen', icon: <Trash2 className="h-3.5 w-3.5" />, hint: 'Entf', danger: true, dividerBefore: true, onClick: actions.onDelete },
    ],
    view: [
      { id: 'media', label: `${actions.showMedia ? '✓ ' : ''}Medienlager`, icon: <FolderOpen className="h-3.5 w-3.5" />, hint: 'Alt+1', onClick: actions.onToggleMedia },
      { id: 'insp', label: `${actions.showInspector ? '✓ ' : ''}Inspector`, icon: <SlidersHorizontal className="h-3.5 w-3.5" />, hint: 'Alt+2', onClick: actions.onToggleInspector },
      { id: 'tl', label: `${actions.showTimeline ? '✓ ' : ''}Spurenpanel`, icon: <Layers className="h-3.5 w-3.5" />, hint: 'Alt+3', onClick: actions.onToggleTimeline },
      { id: 'mix', label: `${actions.mixerOpen ? '✓ ' : ''}Audio-Mixer`, icon: <Music className="h-3.5 w-3.5" />, hint: 'X', onClick: actions.onToggleMixer },
      { id: 'fs', label: 'Vorschau Vollbild', icon: <Maximize2 className="h-3.5 w-3.5" />, hint: 'F', dividerBefore: true, onClick: actions.onToggleFullscreen },
      { id: 'reset', label: 'Zurück zu Quick Cut', icon: <RotateCcw className="h-3.5 w-3.5" />, dividerBefore: true, onClick: actions.onResetToQuickCut },
    ],
    tools: [
      { id: 'autocut', label: 'Auto-Schnitt-Studio…', icon: <Wand2 className="h-3.5 w-3.5" />, onClick: actions.onOpenAutoCut },
      { id: 'rec', label: 'Audio-Aufnahme…', icon: <Mic className="h-3.5 w-3.5" />, hint: 'R', onClick: actions.onOpenRecorder },
      { id: 'crop', label: 'Zuschneiden & Zoom…', icon: <Crop className="h-3.5 w-3.5" />, hint: 'C', onClick: actions.onOpenCropZoomSelected },
      { id: 'shot', label: 'Screenshot auf Timeline', icon: <Camera className="h-3.5 w-3.5" />, hint: 'Umschalt+S', onClick: actions.onTakeScreenshot },
      { id: 'adj', label: 'Einstellungsebene einfügen', icon: <Sparkles className="h-3.5 w-3.5" />, dividerBefore: true, onClick: actions.onAddAdjustmentLayer },
      { id: 'pop', label: 'Pop-up hinzufügen', icon: <Type className="h-3.5 w-3.5" />, hint: 'P', onClick: actions.onAddPopup },
      { id: 'sub', label: 'Untertitel hinzufügen', icon: <Subtitles className="h-3.5 w-3.5" />, hint: 'T', onClick: actions.onAddSubtitle },
      { id: 'hk', label: 'Tastenkürzel anzeigen', icon: <Keyboard className="h-3.5 w-3.5" />, dividerBefore: true, onClick: actions.onOpenShortcuts },
      { id: 'set', label: 'Einstellungen…', icon: <Settings className="h-3.5 w-3.5" />, hint: 'Strg+,', onClick: actions.onOpenSettings },
    ],
    studio: [
      { id: 'cut', label: `${actions.studioMode === 'cut' ? '✓ ' : ''}Quick Cut (Schnitt)`, icon: <Film className="h-3.5 w-3.5" />, onClick: () => actions.onSwitchStudio('cut') },
      { id: 'fx', label: `${actions.studioMode === 'effects' ? '✓ ' : ''}Quick Effects (VFX)`, icon: <Sparkles className="h-3.5 w-3.5" />, onClick: () => actions.onSwitchStudio('effects') },
      { id: 'tr', label: `${actions.studioMode === 'transitions' ? '✓ ' : ''}Quick Transitions`, icon: <Wand2 className="h-3.5 w-3.5" />, onClick: () => actions.onSwitchStudio('transitions') },
      { id: 'mimic', label: 'Mimic-Themes wechseln…', icon: <Palette className="h-3.5 w-3.5" />, dividerBefore: true, onClick: actions.onOpenMimicSettings },
      { id: 'reset', label: 'Zurück zu Quick Cut', icon: <RotateCcw className="h-3.5 w-3.5" />, onClick: actions.onResetToQuickCut },
    ],
  };
}

const WinButtonsRight: React.FC<{ actions: MimicActions }> = ({ actions }) =>
  actions.isDesktop ? (
    <div className="qc-win-group ml-1 flex items-center shrink-0" data-no-drag="true">
      <button type="button" onClick={actions.onWinMinimize} className="qc-win-btn qc-win-min" aria-label="Minimieren">
        <Minus className="h-3 w-3" />
      </button>
      <button type="button" onClick={actions.onWinToggleMaximize} className="qc-win-btn qc-win-max" aria-label="Maximieren">
        {actions.isWinMaximized ? <Copy className="h-2.5 w-2.5 -scale-x-100" /> : <Square className="h-2.5 w-2.5" />}
      </button>
      <button type="button" onClick={actions.onWinClose} className="qc-win-btn qc-win-close" aria-label="Schließen">
        <X className="h-3 w-3" />
      </button>
    </div>
  ) : null;

const WinTrafficLightsLeft: React.FC<{ actions: MimicActions }> = ({ actions }) =>
  actions.isDesktop ? (
    <div className="mr-2 flex items-center gap-1.5 pr-2 border-r border-white/10 shrink-0" data-no-drag="true">
      <button type="button" onClick={actions.onWinClose} title="Schließen" className="h-2.5 w-2.5 rounded-full bg-[#ff5f57] hover:brightness-110 cursor-pointer" />
      <button type="button" onClick={actions.onWinMinimize} title="Minimieren" className="h-2.5 w-2.5 rounded-full bg-[#febc2e] hover:brightness-110 cursor-pointer" />
      <button type="button" onClick={actions.onWinToggleMaximize} title="Maximieren" className="h-2.5 w-2.5 rounded-full bg-[#28c840] hover:brightness-110 cursor-pointer" />
    </div>
  ) : null;

const MenuDropdownList: React.FC<{
  entries: MenuEntry[];
  onClose: () => void;
}> = ({ entries, onClose }) => (
  <div className="studio-popover absolute left-0 top-full z-[95] mt-1 w-60 rounded-lg p-1 shadow-2xl">
    {entries.map((entry) => (
      <React.Fragment key={entry.id}>
        {entry.dividerBefore && <div className="my-1 border-t border-white/10" />}
        <button
          type="button"
          disabled={entry.disabled}
          onClick={() => {
            onClose();
            entry.onClick();
          }}
          className={`flex w-full items-center justify-between gap-2 rounded px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors disabled:opacity-35 cursor-pointer ${
            entry.danger
              ? 'text-rose-300 hover:bg-rose-500/20'
              : 'text-zinc-200 hover:bg-[var(--qc-accent-soft)] hover:text-white'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className="shrink-0 opacity-75">{entry.icon}</span>
            <span className="truncate">{entry.label}</span>
          </span>
          {entry.hint && <span className="shrink-0 font-mono text-[9.5px] text-zinc-500">{entry.hint}</span>}
        </button>
      </React.Fragment>
    ))}
  </div>
);

function useOutsideMenuClose(ref: React.RefObject<HTMLElement | null>, active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [active, onClose, ref]);
}

/* =========================================================================
 *  1. CAPCUT — Single sleek top bar (Menu ▾ left, Title dead-center, Shortcut + Cyan Export right)
 * ========================================================================= */
const MimicCapCutHeader: React.FC<{ actions: MimicActions }> = ({ actions }) => {
  const [openMenu, setOpenMenu] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useOutsideMenuClose(ref, openMenu, () => setOpenMenu(false));
  const entries = buildMenuEntries('capcut', actions);
  const combined: MenuEntry[] = [
    ...entries.file,
    { id: 'sep1', label: 'Rückgängig', icon: <Undo2 className="h-3.5 w-3.5" />, hint: 'Strg+Z', dividerBefore: true, disabled: !actions.canUndo, onClick: actions.onUndo },
    { id: 'autocut', label: 'Auto-Schnitt-Studio…', icon: <Wand2 className="h-3.5 w-3.5" />, onClick: actions.onOpenAutoCut },
    { id: 'rec', label: 'Audio-Aufnahme…', icon: <Mic className="h-3.5 w-3.5" />, hint: 'R', onClick: actions.onOpenRecorder },
    { id: 'mix', label: `${actions.mixerOpen ? '✓ ' : ''}Audio-Mixer`, icon: <Music className="h-3.5 w-3.5" />, hint: 'X', onClick: actions.onToggleMixer },
    { id: 'set', label: 'Einstellungen…', icon: <Settings className="h-3.5 w-3.5" />, hint: 'Strg+,', dividerBefore: true, onClick: actions.onOpenSettings },
    { id: 'mimic', label: 'Mimic-Themes…', icon: <Palette className="h-3.5 w-3.5" />, onClick: actions.onOpenMimicSettings },
    { id: 'reset', label: 'Zurück zu Quick Cut', icon: <RotateCcw className="h-3.5 w-3.5" />, onClick: actions.onResetToQuickCut },
  ];

  return (
    <header
      data-tauri-drag-region={actions.isDesktop ? '' : undefined}
      onPointerDown={actions.onHeaderPointerDown}
      onDoubleClick={actions.onHeaderDoubleClick}
      className="qc-header qc-mimic-capcut-header grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 select-none z-[80]"
    >
      <div className="flex items-center gap-2 min-w-0" data-no-drag="true">
        <button
          type="button"
          onClick={actions.onOpenSettings}
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#00c4d4] text-[10px] font-black text-[#04181b] shrink-0 cursor-pointer"
          title="Einstellungen öffnen"
        >
          QC
        </button>
        <div ref={ref} className="relative">
          <button
            type="button"
            onClick={() => setOpenMenu((v) => !v)}
            className="flex items-center gap-1 rounded-md bg-white/6 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/12 cursor-pointer"
          >
            <Menu className="h-3 w-3 opacity-80" />
            Menü
            <ChevronDown className="h-3 w-3 opacity-70" />
          </button>
          {openMenu && <MenuDropdownList entries={combined} onClose={() => setOpenMenu(false)} />}
        </div>
        <button
          type="button"
          onClick={actions.onUndo}
          disabled={!actions.canUndo}
          className="hidden sm:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:opacity-30 cursor-pointer"
          title="Rückgängig (Strg+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.onSaveArchive}
          className="hidden md:flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer"
          title="Projekt lokal speichern (.qcs)"
        >
          <Save className="h-3 w-3" />
          <span className="truncate">Gespeichert</span>
        </button>
      </div>

      <input
        type="text"
        value={actions.projectName}
        onChange={(e) => actions.onSetProjectName(e.target.value)}
        data-no-drag="true"
        className="w-48 sm:w-60 rounded-md bg-transparent px-2 py-1 text-center text-xs font-semibold text-zinc-100 outline-none hover:bg-white/5 focus:bg-[#0e0e11] focus:ring-1 focus:ring-[#00c4d4]/60"
        aria-label="Projektname"
      />

      <div className="flex items-center justify-end gap-1.5 shrink-0" data-no-drag="true">
        <button
          type="button"
          onClick={actions.onOpenMimicSettings}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded-md text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer"
          title="Mimic-Themes wechseln"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.onOpenShortcuts}
          className="flex items-center gap-1.5 rounded-md border border-white/10 bg-[#222228] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[#2b2b33] cursor-pointer"
        >
          <Keyboard className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Shortcut</span>
        </button>
        <button
          type="button"
          onClick={actions.onExport}
          className="flex items-center gap-1.5 rounded-md bg-[#00c4d4] px-3 py-1 text-[11px] font-bold text-[#04181b] hover:brightness-110 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Exportieren
        </button>
        <WinButtonsRight actions={actions} />
      </div>
    </header>
  );
};

/* =========================================================================
 *  2. CAMTASIA — Record left, Canvas Tool Strip dead-center, Lime "Teilen" right
 * ========================================================================= */
const MimicCamtasiaHeader: React.FC<{ actions: MimicActions }> = ({ actions }) => (
  <header
    data-tauri-drag-region={actions.isDesktop ? '' : undefined}
    onPointerDown={actions.onHeaderPointerDown}
    onDoubleClick={actions.onHeaderDoubleClick}
    className="qc-header qc-mimic-camtasia-header grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 select-none z-[80]"
  >
    <div className="flex items-center gap-2 min-w-0" data-no-drag="true">
      <button
        type="button"
        onClick={actions.onOpenRecorder}
        className="flex items-center gap-1.5 rounded-[3px] border border-[#444d5b] bg-[#2a3039] px-3 py-1 text-[11px] font-bold text-zinc-100 hover:border-rose-400 hover:bg-[#352629] cursor-pointer"
        title="Aufnahme starten (R)"
      >
        <Circle className="h-3 w-3 fill-rose-500 text-rose-500" />
        Aufnahme
      </button>
      <button
        type="button"
        onClick={actions.onSaveArchive}
        className="hidden sm:flex h-7 w-7 items-center justify-center rounded-[3px] text-zinc-300 hover:bg-white/10 cursor-pointer"
        title="Projekt speichern (.qcs)"
      >
        <Save className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={actions.onUndo}
        disabled={!actions.canUndo}
        className="hidden sm:flex h-7 w-7 items-center justify-center rounded-[3px] text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer"
        title="Rückgängig (Strg+Z)"
      >
        <Undo2 className="h-3.5 w-3.5" />
      </button>
      <input
        type="text"
        value={actions.projectName}
        onChange={(e) => actions.onSetProjectName(e.target.value)}
        className="hidden xl:block w-36 truncate rounded-[2px] bg-transparent px-1.5 py-0.5 text-[11px] font-medium text-zinc-400 outline-none focus:bg-[#14171a] focus:text-zinc-100"
        aria-label="Projektname"
      />
    </div>

    {/* Iconic Camtasia centered canvas tool strip */}
    <div className="flex items-center gap-1 rounded-[3px] bg-[#14171b] px-1.5 py-0.5 border border-[#2d333c]" data-no-drag="true">
      <button
        type="button"
        onClick={() => { if (actions.razorMode) actions.onToggleRazor(); }}
        className={`flex h-6 w-7 items-center justify-center rounded-[2px] cursor-pointer ${
          !actions.razorMode ? 'bg-[#8bc53f]/25 text-[#c8f084]' : 'text-zinc-400 hover:text-zinc-100'
        }`}
        title="Auswahl-Werkzeug (V)"
      >
        <MousePointer2 className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={actions.onOpenCropZoomSelected}
        className="flex h-6 w-7 items-center justify-center rounded-[2px] text-zinc-300 hover:bg-white/10 hover:text-white cursor-pointer"
        title="Zuschneiden & Zoom (C)"
      >
        <Crop className="h-3.5 w-3.5" />
      </button>
      <select
        value={actions.aspectRatio}
        onChange={(e) => actions.onSetAspectRatio(e.target.value as AspectRatioId)}
        className="h-6 rounded-[2px] bg-[#252a32] px-1.5 font-mono text-[10px] font-semibold text-zinc-200 outline-none cursor-pointer"
        title="Seitenverhältnis"
      >
        {ASPECT_RATIOS.map((ar) => (
          <option key={ar.id} value={ar.id} className="bg-[#1b1f25]">{ar.label}</option>
        ))}
      </select>
      <button
        type="button"
        onClick={actions.onTakeScreenshot}
        className="flex h-6 w-7 items-center justify-center rounded-[2px] text-zinc-300 hover:bg-white/10 cursor-pointer"
        title="Screenshot auf Timeline (Umschalt+S)"
      >
        <Camera className="h-3.5 w-3.5" />
      </button>
    </div>

    <div className="flex items-center justify-end gap-1.5 shrink-0" data-no-drag="true">
      <button
        type="button"
        onClick={actions.onOpenSettings}
        className="flex h-7 w-7 items-center justify-center rounded-[3px] text-zinc-300 hover:bg-white/10 cursor-pointer"
        title="Einstellungen"
      >
        <Settings className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={actions.onResetToQuickCut}
        className="hidden md:flex items-center gap-1 rounded-[3px] px-2 py-1 text-[10px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
        title="Zurück zu Quick Cut"
      >
        <RotateCcw className="h-3 w-3" />
        Quick Cut
      </button>
      <button
        type="button"
        onClick={actions.onExport}
        className="flex items-center gap-1.5 rounded-[3px] border border-[#a8e05c] bg-[#8bc53f] px-3 py-1 text-[11px] font-bold text-[#111b08] hover:brightness-105 cursor-pointer"
      >
        <Share2 className="h-3.5 w-3.5" />
        Teilen
      </button>
      <WinButtonsRight actions={actions} />
    </div>
  </header>
);

/* =========================================================================
 *  3. FILMORA — Single unified bar (Menus left, Title center, Mint Export right)
 * ========================================================================= */
const MimicFilmoraHeader: React.FC<{ actions: MimicActions }> = ({ actions }) => {
  const spec = MIMIC_THEME_SPECS.filmora;
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const ref = useRef<HTMLElement | null>(null);
  useOutsideMenuClose(ref, openMenu !== null, () => setOpenMenu(null));
  const menuEntries = buildMenuEntries('filmora', actions);

  return (
    <header
      ref={ref}
      data-tauri-drag-region={actions.isDesktop ? '' : undefined}
      onPointerDown={actions.onHeaderPointerDown}
      onDoubleClick={actions.onHeaderDoubleClick}
      className="qc-header qc-mimic-menubar grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 select-none z-[80]"
    >
      <div className="flex items-center gap-0.5 min-w-0" data-no-drag="true">
        <button
          type="button"
          onClick={actions.onOpenSettings}
          className="mr-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-gradient-to-br from-[#00e6c2] to-[#00a896] text-[9px] font-black text-[#04211d] shrink-0 cursor-pointer"
          title="Einstellungen"
        >
          F
        </button>
        {spec.menuLabels.map((key) => {
          const label = spec.menuDisplayNames?.[key] ?? key;
          const isOpen = openMenu === key;
          return (
            <div key={key} className="relative">
              <button
                type="button"
                onClick={() => setOpenMenu(isOpen ? null : key)}
                onMouseEnter={() => { if (openMenu) setOpenMenu(key); }}
                className={`rounded px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  isOpen ? 'bg-white/12 text-[#59f5db]' : 'text-zinc-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                {label}
              </button>
              {isOpen && <MenuDropdownList entries={menuEntries[key]} onClose={() => setOpenMenu(null)} />}
            </div>
          );
        })}
      </div>

      <input
        type="text"
        value={actions.projectName}
        onChange={(e) => actions.onSetProjectName(e.target.value)}
        data-no-drag="true"
        className="w-40 sm:w-52 rounded bg-transparent px-2 py-0.5 text-center text-[11.5px] font-medium text-zinc-200 outline-none hover:bg-white/5 focus:bg-[#10141a]"
        aria-label="Projektname"
      />

      <div className="flex items-center justify-end gap-1 shrink-0" data-no-drag="true">
        <button
          type="button"
          onClick={actions.onSaveArchive}
          className="hidden sm:flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/8 cursor-pointer"
          title="Speichern (.qcs)"
        >
          <Save className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.onOpenShortcuts}
          className="hidden md:flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/8 cursor-pointer"
          title="Tastenkürzel"
        >
          <Keyboard className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.onOpenMimicSettings}
          className="hidden lg:flex h-7 w-7 items-center justify-center rounded text-zinc-300 hover:bg-white/8 cursor-pointer"
          title="Mimic-Themes wechseln"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={actions.onExport}
          className="ml-1 flex items-center gap-1.5 rounded-md bg-gradient-to-r from-[#00e6c2] to-[#00bfa3] px-3 py-1 text-[11px] font-bold text-[#05211d] hover:brightness-105 cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" />
          Exportieren
        </button>
        <WinButtonsRight actions={actions} />
      </div>
    </header>
  );
};

/* =========================================================================
 *  Classic Desktop Menu Bar (Vegas Pro & Adobe Premiere Pro)
 * ========================================================================= */
export const MimicMenuBar: React.FC<{
  skin: NlePresetId;
  actions: MimicActions;
}> = ({ skin, actions }) => {
  const spec = MIMIC_THEME_SPECS[skin];
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  useOutsideMenuClose(barRef, openMenu !== null, () => setOpenMenu(null));

  if (skin === 'capcut') return <MimicCapCutHeader actions={actions} />;
  if (skin === 'camtasia') return <MimicCamtasiaHeader actions={actions} />;
  if (skin === 'filmora') return <MimicFilmoraHeader actions={actions} />;
  if (!spec.hasMenuBar) return null;

  const menuEntries = buildMenuEntries(skin, actions);

  return (
    <div className="flex flex-col shrink-0 z-[80]">
      {/* Row 1: Classic OS Menu Bar */}
      <div
        ref={barRef}
        data-tauri-drag-region={actions.isDesktop ? '' : undefined}
        onPointerDown={actions.onHeaderPointerDown}
        onDoubleClick={actions.onHeaderDoubleClick}
        className="qc-mimic-menubar grid h-7 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2.5 text-[11px] select-none"
      >
        <div className="flex items-center gap-0.5 min-w-0" data-no-drag="true">
          {spec.windowControlsSide === 'left' && <WinTrafficLightsLeft actions={actions} />}
          <span
            className="mr-1.5 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold tracking-tight"
            style={{ color: 'var(--qc-accent-text)', backgroundColor: 'var(--qc-accent-soft)' }}
          >
            {spec.brandLabel}
          </span>
          {spec.menuLabels.map((key) => {
            const label = spec.menuDisplayNames?.[key] ?? key;
            const isOpen = openMenu === key;
            return (
              <div key={key} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu(isOpen ? null : key)}
                  onMouseEnter={() => { if (openMenu) setOpenMenu(key); }}
                  className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    isOpen ? 'bg-white/12 text-white' : 'text-zinc-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  {label}
                </button>
                {isOpen && <MenuDropdownList entries={menuEntries[key]} onClose={() => setOpenMenu(null)} />}
              </div>
            );
          })}
        </div>

        <div className="hidden md:flex items-center gap-1.5 text-[10.5px] font-medium text-zinc-400 truncate px-2">
          <span className="truncate">{actions.projectName}</span>
          <span className="text-zinc-600">—</span>
          <span className="text-zinc-500">{spec.brandLabel}</span>
        </div>

        <div className="flex items-center justify-end gap-1 shrink-0" data-no-drag="true">
          <button
            type="button"
            onClick={actions.onResetToQuickCut}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
            title="Zurück zu Quick Cut"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            <span className="hidden sm:inline">Quick Cut</span>
          </button>
          {spec.windowControlsSide === 'right' && <WinButtonsRight actions={actions} />}
        </div>
      </div>

      {/* Row 2: Slim authentic secondary strip (Premiere workspaces / Vegas toolbar) */}
      {skin === 'premiere' ? (
        <div className="qc-premiere-wsbar grid h-8 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-[#111] bg-[#232323] px-3 select-none">
          <div className="flex items-center gap-1" data-no-drag="true">
            <button type="button" onClick={actions.onSaveArchive} className="rounded px-1.5 py-0.5 text-[10.5px] text-zinc-300 hover:bg-white/10 cursor-pointer" title="Speichern">
              <Save className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onUndo} disabled={!actions.canUndo} className="rounded px-1.5 py-0.5 text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer" title="Rückgängig">
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onImportMedia} className="hidden sm:flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] text-zinc-300 hover:bg-white/10 cursor-pointer">
              <Upload className="h-3 w-3" /> Import
            </button>
          </div>
          <nav className="flex items-center gap-4 text-[11px] font-semibold" data-no-drag="true">
            {([
              ['edit', 'Schnitt'],
              ['color', 'Farbe'],
              ['effects', 'Effekte'],
              ['audio', 'Audio'],
            ] as Array<[WorkspacePreset, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => actions.onSwitchWorkspace(id)}
                className={`py-1 transition-colors cursor-pointer ${
                  actions.workspace === id
                    ? 'text-[#4aa3ff] border-b-2 border-[#2d8ceb]'
                    : 'text-zinc-400 hover:text-zinc-100 border-b-2 border-transparent'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="flex items-center justify-end gap-1.5" data-no-drag="true">
            <button type="button" onClick={actions.onOpenMimicSettings} className="rounded px-1.5 py-0.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer" title="Mimic-Themes">
              <Palette className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onExport} className="rounded-[2px] bg-[#2d8ceb] px-2.5 py-0.5 text-[10.5px] font-bold text-white hover:brightness-110 cursor-pointer">
              Exportieren
            </button>
          </div>
        </div>
      ) : (
        /* Vegas Pro slim flat utility toolbar */
        <div className="qc-vegas-toolbar flex h-8 shrink-0 items-center justify-between border-b border-[#0d0d0f] bg-[#26262a] px-2.5 select-none">
          <div className="flex items-center gap-0.5">
            <button type="button" onClick={actions.onOpenArchive} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-300 hover:bg-white/10 cursor-pointer" title="Projekt öffnen">
              <FolderOpen className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onSaveArchive} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-300 hover:bg-white/10 cursor-pointer" title="Projekt speichern">
              <Save className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onImportMedia} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-300 hover:bg-white/10 cursor-pointer" title="Medien importieren">
              <Upload className="h-3.5 w-3.5" />
            </button>
            <span className="mx-1 h-4 w-px bg-white/10" />
            <button type="button" onClick={actions.onUndo} disabled={!actions.canUndo} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-300 hover:bg-white/10 disabled:opacity-30 cursor-pointer" title="Rückgängig">
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onSplit} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-300 hover:bg-white/10 cursor-pointer" title="Teilen (S)">
              <Scissors className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onOpenAutoCut} className="flex h-6 items-center gap-1 rounded-[1px] px-1.5 text-[10px] font-semibold text-[#8ac4ff] hover:bg-white/10 cursor-pointer" title="Auto-Schnitt">
              <Wand2 className="h-3 w-3" /> Auto
            </button>
            <span className="mx-1 h-4 w-px bg-white/10" />
            <select
              value={actions.aspectRatio}
              onChange={(e) => actions.onSetAspectRatio(e.target.value as AspectRatioId)}
              className="h-6 rounded-[1px] border border-[#3a3a42] bg-[#18181b] px-1.5 font-mono text-[10px] text-zinc-200 outline-none cursor-pointer"
            >
              {ASPECT_RATIOS.map((ar) => (
                <option key={ar.id} value={ar.id}>{ar.label}</option>
              ))}
            </select>
            <select
              value={actions.fitMode}
              onChange={(e) => actions.onSetFitMode(e.target.value as FitMode)}
              className="hidden sm:block h-6 rounded-[1px] border border-[#3a3a42] bg-[#18181b] px-1.5 text-[10px] text-zinc-200 outline-none cursor-pointer"
            >
              <option value="contain">Einpassen</option>
              <option value="cover">Ausfüllen</option>
              <option value="blur-bg">Blur</option>
            </select>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={actions.onOpenMimicSettings} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer" title="Mimic-Themes">
              <Palette className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onOpenSettings} className="flex h-6 w-6 items-center justify-center rounded-[1px] text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer" title="Einstellungen">
              <Settings className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={actions.onExport} className="ml-1 flex h-6 items-center gap-1 rounded-[1px] border border-[#59adff] bg-[#2f7dd4] px-2.5 text-[10.5px] font-bold text-white hover:brightness-110 cursor-pointer">
              <Download className="h-3 w-3" />
              Rendern
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

/* =========================================================================
 *  Vertical Left Icon Rail (Camtasia Tool-Leiste & Filmora Kategorie-Rail)
 * ========================================================================= */
export const MimicSidebarRail: React.FC<{
  skin: NlePresetId;
  actions: MimicActions;
}> = ({ skin, actions }) => {
  if (skin !== 'camtasia' && skin !== 'filmora') return null;

  const isCamtasia = skin === 'camtasia';
  const items: Array<{
    id: string;
    label: string;
    icon: React.ReactNode;
    active?: boolean;
    onClick: () => void;
  }> = isCamtasia
    ? [
        { id: 'media', label: 'Medien', icon: <Film className="h-4 w-4" />, active: actions.mediaTab === 'media' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('media'); } },
        { id: 'popups', label: 'Anmerk.', icon: <Type className="h-4 w-4" />, onClick: actions.onAddPopup },
        { id: 'transitions', label: 'Überg.', icon: <Wand2 className="h-4 w-4" />, active: actions.mediaTab === 'templates' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('templates'); } },
        { id: 'effects', label: 'Effekte', icon: <Sparkles className="h-4 w-4" />, active: actions.mediaTab === 'effects' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('effects'); } },
        { id: 'subs', label: 'UT', icon: <Subtitles className="h-4 w-4" />, onClick: () => { actions.onAddSubtitle(); actions.onSwitchInspectorTab('subtitles'); } },
        { id: 'audio', label: 'Audio', icon: <Music className="h-4 w-4" />, active: actions.mixerOpen, onClick: actions.onToggleMixer },
        { id: 'record', label: 'Aufn.', icon: <Mic className="h-4 w-4 text-rose-400" />, onClick: actions.onOpenRecorder },
        { id: 'auto', label: 'Auto', icon: <Scissors className="h-4 w-4" />, onClick: actions.onOpenAutoCut },
      ]
    : [
        { id: 'media', label: 'Medien', icon: <FolderOpen className="h-4 w-4" />, active: actions.mediaTab === 'media' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('media'); } },
        { id: 'audio', label: 'Audio', icon: <Music className="h-4 w-4" />, active: actions.mixerOpen, onClick: actions.onToggleMixer },
        { id: 'titles', label: 'Titel', icon: <Type className="h-4 w-4" />, onClick: actions.onAddPopup },
        { id: 'transitions', label: 'Überg.', icon: <Wand2 className="h-4 w-4" />, active: actions.mediaTab === 'templates' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('templates'); } },
        { id: 'effects', label: 'Effekte', icon: <Sparkles className="h-4 w-4" />, active: actions.mediaTab === 'effects' && actions.showMedia, onClick: () => { if (!actions.showMedia) actions.onToggleMedia(); actions.onSwitchMediaTab('effects'); } },
        { id: 'color', label: 'Farbe', icon: <Palette className="h-4 w-4" />, onClick: () => actions.onSwitchWorkspace('color') },
      ];

  return (
    <nav
      className={`qc-mimic-rail flex shrink-0 flex-col items-center gap-0.5 py-2 select-none ${
        isCamtasia ? 'w-[58px]' : 'w-[54px]'
      }`}
      aria-label="Schnellzugriff"
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          onClick={item.onClick}
          title={item.label}
          className={`qc-mimic-rail-btn relative flex w-full flex-col items-center justify-center gap-1 py-2 text-[9px] font-semibold transition-colors cursor-pointer ${
            item.active ? 'is-active' : 'text-zinc-400 hover:text-zinc-100'
          }`}
        >
          {item.active && <span className="qc-mimic-rail-indicator" />}
          {item.icon}
          <span className="leading-none truncate max-w-[50px]">{item.label}</span>
        </button>
      ))}
      <div className="mt-auto flex w-full flex-col items-center gap-1 pt-2 border-t border-white/8">
        <button type="button" onClick={actions.onOpenMimicSettings} title="Mimic-Themes" className="flex w-full flex-col items-center justify-center gap-0.5 py-1.5 text-[8.5px] font-medium text-zinc-500 hover:text-zinc-100 cursor-pointer">
          <Eye className="h-3.5 w-3.5" />
          <span>Theme</span>
        </button>
        <button type="button" onClick={actions.onResetToQuickCut} title="Zurück zu Quick Cut" className="flex w-full flex-col items-center justify-center gap-0.5 py-1.5 text-[8.5px] font-medium text-zinc-500 hover:text-rose-300 cursor-pointer">
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      </div>
    </nav>
  );
};

/* =========================================================================
 *  DaVinci Resolve Top Utility Strip
 * ========================================================================= */
export const MimicResolveTopBar: React.FC<{ actions: MimicActions }> = ({ actions }) => (
  <div
    data-tauri-drag-region={actions.isDesktop ? '' : undefined}
    onPointerDown={actions.onHeaderPointerDown}
    onDoubleClick={actions.onHeaderDoubleClick}
    className="qc-resolve-topbar grid h-8 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 text-[11px] select-none"
  >
    <div className="flex items-center gap-1 shrink-0" data-no-drag="true">
      <button
        type="button"
        onClick={() => actions.onSwitchMediaTab('media')}
        className={`flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
          actions.mediaTab === 'media' && actions.showMedia ? 'text-white bg-white/10' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/6'
        }`}
      >
        <FolderOpen className="h-3 w-3" />
        Media Pool
      </button>
      <button
        type="button"
        onClick={() => actions.onSwitchMediaTab('effects')}
        className={`flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
          actions.mediaTab === 'effects' && actions.showMedia ? 'text-white bg-white/10' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/6'
        }`}
      >
        <Sparkles className="h-3 w-3" />
        Effects
      </button>
      <button type="button" onClick={actions.onOpenAutoCut} className="hidden sm:flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold text-zinc-400 hover:text-zinc-100 hover:bg-white/6 cursor-pointer">
        <Wand2 className="h-3 w-3" />
        Auto-Schnitt
      </button>
      <span className="mx-0.5 hidden md:block h-3.5 w-px bg-white/10" />
      <button type="button" onClick={actions.onSaveArchive} className="hidden md:flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer" title="Speichern (.qcs)">
        <Save className="h-3 w-3" />
      </button>
      <button type="button" onClick={actions.onUndo} disabled={!actions.canUndo} className="hidden md:flex h-6 w-6 items-center justify-center rounded text-zinc-400 hover:bg-white/8 hover:text-zinc-100 disabled:opacity-30 cursor-pointer" title="Rückgängig">
        <Undo2 className="h-3 w-3" />
      </button>
    </div>

    <div className="flex items-center gap-2 min-w-0 px-2">
      <input
        type="text"
        value={actions.projectName}
        onChange={(e) => actions.onSetProjectName(e.target.value)}
        data-no-drag="true"
        className="w-40 sm:w-52 rounded bg-transparent px-1.5 py-0.5 text-center text-[11.5px] font-semibold text-zinc-200 outline-none focus:bg-white/6"
        aria-label="Projektname"
      />
    </div>

    <div className="flex items-center justify-end gap-1 shrink-0" data-no-drag="true">
      <button type="button" onClick={actions.onExport} className="flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold text-zinc-200 hover:bg-white/10 cursor-pointer" title="Quick Export">
        <Download className="h-3 w-3 text-[#e34d3f]" />
        Quick Export
      </button>
      <button
        type="button"
        onClick={actions.onToggleMixer}
        className={`flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
          actions.mixerOpen ? 'text-[#e34d3f] bg-white/10' : 'text-zinc-400 hover:text-zinc-100'
        }`}
      >
        <Music className="h-3 w-3" />
        Mixer
      </button>
      <button
        type="button"
        onClick={actions.onToggleInspector}
        className={`flex items-center gap-1 rounded px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
          actions.showInspector ? 'text-white bg-white/10' : 'text-zinc-400 hover:text-zinc-100'
        }`}
      >
        <SlidersHorizontal className="h-3 w-3" />
        Inspector
      </button>
      <button type="button" onClick={actions.onResetToQuickCut} className="ml-1 flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer" title="Zurück zu Quick Cut">
        <RotateCcw className="h-2.5 w-2.5" />
        <span className="hidden lg:inline">Quick Cut</span>
      </button>
      <WinButtonsRight actions={actions} />
    </div>
  </div>
);

/* =========================================================================
 *  DaVinci Resolve Iconic Bottom Page Switcher
 * ========================================================================= */
export const MimicResolveBottomNav: React.FC<{ actions: MimicActions }> = ({ actions }) => {
  const pages: Array<{ id: string; label: string; icon: React.ReactNode; active: boolean; onClick: () => void }> = [
    { id: 'media', label: 'Medien', icon: <FolderOpen className="h-3.5 w-3.5" />, active: actions.studioMode === 'cut' && actions.mediaTab === 'media' && actions.workspace === 'edit' && !actions.showInspector, onClick: () => { actions.onSwitchStudio('cut'); actions.onSwitchMediaTab('media'); if (!actions.showMedia) actions.onToggleMedia(); } },
    { id: 'edit', label: 'Schnitt', icon: <Scissors className="h-3.5 w-3.5" />, active: actions.studioMode === 'cut' && actions.workspace === 'edit' && actions.showInspector, onClick: () => actions.onSwitchWorkspace('edit') },
    { id: 'fusion', label: 'Effekte', icon: <Sparkles className="h-3.5 w-3.5" />, active: actions.studioMode === 'effects' || actions.workspace === 'effects', onClick: () => actions.onSwitchStudio('effects') },
    { id: 'color', label: 'Farbe', icon: <Palette className="h-3.5 w-3.5" />, active: actions.studioMode === 'cut' && actions.workspace === 'color', onClick: () => actions.onSwitchWorkspace('color') },
    { id: 'fairlight', label: 'Audio', icon: <Music className="h-3.5 w-3.5" />, active: actions.studioMode === 'cut' && actions.workspace === 'audio', onClick: () => actions.onSwitchWorkspace('audio') },
    { id: 'deliver', label: 'Export', icon: <Download className="h-3.5 w-3.5" />, active: false, onClick: actions.onExport },
  ];

  return (
    <footer className="qc-resolve-bottomnav flex h-11 shrink-0 items-center justify-between px-4 select-none">
      <div className="flex items-center gap-2">
        <button type="button" onClick={actions.onOpenSettings} className="flex items-center gap-1.5 rounded px-2 py-1 text-[10px] font-semibold text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer" title="Einstellungen">
          <Settings className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Einstellungen</span>
        </button>
      </div>

      <nav className="flex h-full items-stretch gap-1" aria-label="Arbeitsbereiche">
        {pages.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={p.onClick}
            className={`relative flex flex-col items-center justify-center gap-0.5 px-4 text-[10px] font-semibold transition-colors cursor-pointer ${
              p.active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {p.icon}
            <span className="leading-none">{p.label}</span>
            {p.active && <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-[#e34d3f]" />}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-2">
        <button type="button" onClick={actions.onOpenMimicSettings} className="rounded px-2 py-1 text-[10px] font-semibold text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer">
          Mimic-Themes
        </button>
        <button type="button" onClick={actions.onResetToQuickCut} className="flex items-center gap-1 rounded px-2 py-1 text-[10px] font-semibold text-zinc-300 hover:bg-white/10 cursor-pointer" title="Zurück zu Quick Cut">
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">Quick Cut</span>
        </button>
      </div>
    </footer>
  );
};
