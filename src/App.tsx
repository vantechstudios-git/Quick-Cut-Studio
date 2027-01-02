import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Expand,
  FileArchive,
  FileJson,
  FilePlus2,
  FileWarning,
  Film,
  FolderKanban,
  FolderOpen,
  HardDrive,
  Keyboard,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Minus,
  Music,
  Pause,
  Play,
  RotateCcw,
  Save,
  Settings,
  Share2,
  Shrink,
  Shuffle,
  SkipBack,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  ASPECT_RATIOS,
  AUDIO_FX_PRESETS,
  CLIP_ANIMATIONS,
  COLOR_PRESETS,
  DEFAULT_AUDIO_FX,
  formatTimecode,
  getAspectRatioSpec,
  getClipDuration,
  getProjectDuration,
  POPUP_TEMPLATES,
  resolveExportDimensions,
  type PopupTemplateDef,
} from './catalog';
import { AudioMixer, type AudioMeterSnapshot } from './components/AudioMixer';
import { AutoCutModal } from './components/AutoCutModal';
import { CropZoomModal } from './components/CropZoomModal';
import { DragGhost } from './components/DragGhost';
import { EffectCreator } from './components/EffectCreator';
import { ExportModal } from './components/ExportModal';
import { Inspector, type InspectorTab } from './components/Inspector';
import { MediaBin, type ActiveUpload } from './components/MediaBin';
import {
  MimicMenuBar,
  MimicResolveBottomNav,
  MimicResolveTopBar,
  MimicSidebarRail,
  type MediaBinTabId,
  type MimicActions,
} from './components/MimicChrome';
import { PreviewCanvas, type PreviewCanvasHandle } from './components/PreviewCanvas';
import { ProjectImportModal } from './components/ProjectImportModal';
import { SettingsView, type SettingsSection } from './components/SettingsView';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SplashIntro } from './components/SplashIntro';
import { StudioRecorder } from './components/StudioRecorder';
import { Timeline } from './components/Timeline';
import { TransitionCreator } from './components/TransitionCreator';
import { WooshOverlay } from './components/WooshOverlay';
import {
  BUILTIN_EFFECTS,
  BUILTIN_TRANSITIONS,
  loadUserEffects,
  loadUserTransitions,
  saveUserEffects,
  saveUserTransitions,
} from './studioLibrary';
import type { ProjectImportResult } from './types/projectImport';
import {
  applyDesignCssVars,
  DEFAULT_SETTINGS,
  formatHotkeyDisplay,
  getEffectiveFps,
  loadAppSettings,
  matchesHotkey,
  MIMIC_THEME_SPECS,
  resetSettingsToQuickCut,
  saveAppSettings,
  stepByFrames,
  stepByWorkflow,
  type AppSettings,
  type PanelKey,
} from './settings';
import type {
  AspectRatioId,
  AudioClip,
  ClipAnimationType,
  CropZoomSettings,
  CustomEffectDef,
  CustomTransitionDef,
  EncoderAvailability,
  ExportFps,
  ExportResolution,
  FitMode,
  KeyframePrefab,
  LutRef,
  MediaAsset,
  PopupItem,
  PreviewQuality,
  ProjectState,
  StudioMode,
  SubtitleItem,
  SubtitleStyleId,
  TimelineClip,
  TimelineMarker,
  TimelineMarkerColor,
  Track,
  TransitionType,
  VideoClip,
  WorkspacePreset,
} from './types';
import {
  extractDroppedFilePaths,
  getActiveDragPayload,
  isExternalFileDrag,
  type TemplateDragPayload,
} from './utils/dnd';
import {
  isDesktopApp,
  windowForceClose,
  windowIsFullscreen,
  windowIsMaximized,
  windowMinimize,
  windowSetFullscreen,
  windowStartDragging,
  windowToggleMaximize,
} from './utils/desktopWindow';
import { uploadFileInChunks } from './utils/upload';
import {
  applyKeyframePrefabToClip,
  buildKeyframePrefabPayload,
  createKeyframePrefabApi,
  deleteKeyframePrefabApi,
  fetchKeyframePrefabs,
  loadCachedKeyframePrefabs,
  renameKeyframePrefabApi,
  saveCachedKeyframePrefabs,
  type KeyframePrefabApplyMode,
} from './utils/keyframePrefabs';

const makeInitialProject = (defaults?: Pick<AppSettings['workflow'], 'defaultAspectRatio' | 'defaultFitMode'>): ProjectState => ({
  id: 'proj_main',
  name: 'Mein Projekt',
  aspectRatio: defaults?.defaultAspectRatio ?? '16:9',
  fitMode: defaults?.defaultFitMode ?? 'blur-bg',
  tracks: [
    { id: 'v1', name: 'Video 1', kind: 'video', order: 0, muted: false, solo: false, locked: false, visible: true },
    { id: 'v2', name: 'Video 2 (Overlay)', kind: 'video', order: 1, muted: false, solo: false, locked: false, visible: true },
    { id: 'a1', name: 'Audio 1', kind: 'audio', order: 0, muted: false, solo: false, locked: false, visible: true },
    { id: 'a2', name: 'Audio 2 (Musik)', kind: 'audio', order: 1, muted: false, solo: false, locked: false, visible: true },
  ],
  clips: [],
  subtitles: {
    enabled: true,
    style: 'classic',
    fontSize: 24,
    items: [],
  },
  popups: [],
  media: [],
});

const makeVideoClip = (asset: MediaAsset, trackId: string, start: number, isOverlay = false): VideoClip => ({
  id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  mediaId: asset.id,
  trackId,
  name: asset.name,
  kind: 'video',
  start: Math.round(start * 100) / 100,
  trimStart: 0,
  trimEnd: Math.max(0.5, asset.type === 'image' ? (asset.duration > 0.5 ? asset.duration : 5) : asset.duration),
  speed: 1,
  volume: 1,
  muted: asset.type === 'image',
  fadeInSec: 0,
  fadeOutSec: 0,
  xPct: isOverlay ? 80 : 50,
  yPct: isOverlay ? 24 : 50,
  scale: isOverlay ? 0.34 : 1,
  rotation: 0,
  opacity: 1,
  transitionIn: 'none',
  transitionDuration: 0.6,
  animIn: asset.type === 'image' ? 'none' : isOverlay ? 'pop-bounce' : 'none',
  animOut: 'none',
  animDuration: 0.45,
  colorPreset: 'none',
  brightness: 0,
  contrast: 1,
  saturation: 1,
  sharpness: 0,
  vignette: 0,
  blur: 0,
  hue: 0,
  sepia: 0,
  flipH: false,
  flipV: false,
  invert: false,
});

const makeAudioClip = (asset: MediaAsset, trackId: string, start: number): AudioClip => ({
  id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  mediaId: asset.id,
  trackId,
  name: asset.name,
  kind: 'audio',
  start: Math.round(start * 100) / 100,
  trimStart: 0,
  trimEnd: Math.max(0.5, asset.duration),
  speed: 1,
  volume: 0.85,
  muted: false,
  fadeInSec: 0.4,
  fadeOutSec: 0.8,
});

function getProjectDirtySignature(p: ProjectState): string {
  return JSON.stringify({
    id: p.id,
    name: p.name,
    aspectRatio: p.aspectRatio,
    fitMode: p.fitMode,
    resolution: p.resolution,
    customWidth: p.customWidth,
    customHeight: p.customHeight,
    fps: p.fps,
    tracks: p.tracks,
    clips: p.clips,
    subtitles: p.subtitles,
    popups: p.popups,
    markers: p.markers,
    inPoint: p.inPoint,
    outPoint: p.outPoint,
    luts: p.luts,
    media: p.media.map((m) => ({
      id: m.id,
      name: m.name,
      serverFile: m.serverFile,
      type: m.type,
      duration: m.duration,
      isLinked: m.isLinked,
      sourcePath: m.sourcePath,
    })),
  });
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSection | undefined>(undefined);
  const [settingsClosing, setSettingsClosing] = useState(false);
  const [returnedFromSettings, setReturnedFromSettings] = useState(false);
  const [mediaBinTab, setMediaBinTab] = useState<MediaBinTabId>('media');
  const [showSplash, setShowSplash] = useState(true);
  const [splashRevealing, setSplashRevealing] = useState(false);
  const [seekVersion, setSeekVersion] = useState(0);
  const settingsCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent || navigator.platform || '')) {
      document.documentElement.dataset.platform = 'linux';
    }
  }, []);

  const [project, setProject] = useState<ProjectState>(() =>
    makeInitialProject({
      defaultAspectRatio: settings.workflow.defaultAspectRatio,
      defaultFitMode: settings.workflow.defaultFitMode,
    })
  );
  const historyRef = useRef<ProjectState[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  const [capabilities, setCapabilities] = useState<EncoderAvailability | null>(null);
  const [uploads, setUploads] = useState<ActiveUpload[]>([]);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);
  const [isCheckingAvailability, setIsCheckingAvailability] = useState(false);
  const [relinkingMediaId, setRelinkingMediaId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);

  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [selectedPopupIds, setSelectedPopupIds] = useState<string[]>([]);
  const [selectedSubtitleIds, setSelectedSubtitleIds] = useState<string[]>([]);
  const [selectedPopupId, setSelectedPopupId] = useState<string | null>(null);
  const [selectedSubtitleId, setSelectedSubtitleId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('clip');
  const [workspace, setWorkspace] = useState<WorkspacePreset>('edit');
  const [previewQuality, setPreviewQuality] = useState<PreviewQuality>(1);
  const [rippleMode, setRippleMode] = useState(false);
  const [autoCutOpen, setAutoCutOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [luts, setLuts] = useState<LutRef[]>([]);
  const [keyframePrefabs, setKeyframePrefabs] = useState<KeyframePrefab[]>(() =>
    loadCachedKeyframePrefabs()
  );
  const [proBusy, setProBusy] = useState(false);
  const [proTask, setProTask] = useState<{
    kind: 'freeze' | 'reverse' | 'stabilize';
    clipId: string;
    label: string;
    startedAt: number;
  } | null>(null);
  const [proElapsedSec, setProElapsedSec] = useState(0);
  const shuttleRateRef = useRef(1);

  const [pxPerSec, setPxPerSec] = useState(() => settings.workflow.defaultPxPerSec);
  const [snapping, setSnapping] = useState(() => settings.workflow.defaultSnapping);
  const [razorMode, setRazorMode] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [renderVersion, setRenderVersion] = useState(0);
  const [draggingGutter, setDraggingGutter] = useState<string | null>(null);
  const [isPreviewFullscreen, setIsPreviewFullscreen] = useState(false);
  const [isAppFullscreen, setIsAppFullscreen] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [loadMenuOpen, setLoadMenuOpen] = useState(false);
  const [includeAllMediaOnSave, setIncludeAllMediaOnSave] = useState(false);
  const [isArchivingProject, setIsArchivingProject] = useState(false);
  const [isImportingArchive, setIsImportingArchive] = useState(false);
  const [isSavingLibrary, setIsSavingLibrary] = useState(false);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [savedProjects, setSavedProjects] = useState<
    Array<{
      slug: string;
      name: string;
      savedAt: string;
      size: number;
      clipCount: number;
      mediaCount: number;
    }>
  >([]);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsMode, setSaveAsMode] = useState<'archive' | 'refs'>('refs');
  const [newProjectConfirmOpen, setNewProjectConfirmOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const savedSignatureRef = useRef<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;
  const [externalImportOpen, setExternalImportOpen] = useState(false);
  const [reportViewOnly, setReportViewOnly] = useState(false);
  const [lastImportReport, setLastImportReport] = useState<ProjectImportResult | null>(null);
  const [studioMode, setStudioMode] = useState<StudioMode>('cut');
  const [studioMenuOpen, setStudioMenuOpen] = useState(false);
  const [propsMenuOpen, setPropsMenuOpen] = useState(false);
  const [wooshState, setWooshState] = useState<{ key: number; label: string }>({ key: 0, label: '' });
  const [userEffects, setUserEffects] = useState<CustomEffectDef[]>(() => loadUserEffects());
  const [userTransitions, setUserTransitions] = useState<CustomTransitionDef[]>(() => loadUserTransitions());
  const [cropZoomClipId, setCropZoomClipId] = useState<string | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [mixerOpen, setMixerOpen] = useState(false);
  const [masterVolume, setMasterVolume] = useState(1);
  const [masterMuted, setMasterMuted] = useState(false);
  const [capturingScreenshot, setCapturingScreenshot] = useState(false);
  const previewStageRef = useRef<HTMLDivElement | null>(null);
  const previewRef = useRef<PreviewCanvasHandle | null>(null);
  const saveMenuRef = useRef<HTMLDivElement | null>(null);
  const loadMenuRef = useRef<HTMLDivElement | null>(null);
  const propsMenuRef = useRef<HTMLDivElement | null>(null);
  const studioMenuRef = useRef<HTMLDivElement | null>(null);
  const projectFileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const [isGlobalFileDrag, setIsGlobalFileDrag] = useState(false);
  const meterRef = useRef<AudioMeterSnapshot>({
    left: 0,
    right: 0,
    spectrum: new Float32Array(32),
    trackLevels: {},
  });

  const allEffects = useMemo(
    () => [...userEffects, ...BUILTIN_EFFECTS],
    [userEffects]
  );
  const allTransitions = useMemo(
    () => [...userTransitions, ...BUILTIN_TRANSITIONS],
    [userTransitions]
  );

  const triggerWoosh = useCallback((label: string) => {
    setWooshState((prev) => ({ key: prev.key + 1, label }));
  }, []);

  const switchStudioMode = useCallback(
    (next: StudioMode) => {
      setStudioMenuOpen(false);
      if (settingsOpen && !settingsClosing) {
        setSettingsOpen(false);
        setSettingsClosing(false);
      }
      if (next === studioMode) return;
      setIsPlaying(false);
      setStudioMode(next);
      const label =
        next === 'effects'
          ? 'Quick Effects'
          : next === 'transitions'
            ? 'Quick Transitions'
            : 'Quick Cut';
      triggerWoosh(label);
    },
    [settingsClosing, settingsOpen, studioMode, triggerWoosh]
  );

  useEffect(() => {
    saveUserEffects(userEffects);
  }, [userEffects]);

  useEffect(() => {
    saveUserTransitions(userTransitions);
  }, [userTransitions]);

  const isDesktop = useMemo(() => isDesktopApp(), []);
  const [isWinMaximized, setIsWinMaximized] = useState(false);

  // Keep fullscreen states synced with browser/Esc exits
  useEffect(() => {
    const onFsChange = () => {
      setIsPreviewFullscreen(document.fullscreenElement === previewStageRef.current);
      if (!isDesktop) {
        setIsAppFullscreen(document.fullscreenElement === document.documentElement);
      } else if (document.fullscreenElement === document.documentElement) {
        setIsAppFullscreen(true);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [isDesktop]);

  // Live elapsed timer for running pro clip jobs (Reverse, Freeze Frame, Stabilize)
  useEffect(() => {
    if (!proTask) {
      setProElapsedSec(0);
      return;
    }
    const update = () => {
      setProElapsedSec(Math.max(0, Math.floor((Date.now() - proTask.startedAt) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [proTask]);

  // Close save, load, studio & properties menus on outside click
  useEffect(() => {
    if (!saveMenuOpen && !loadMenuOpen && !studioMenuOpen && !propsMenuOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (saveMenuOpen && saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
      }
      if (loadMenuOpen && loadMenuRef.current && !loadMenuRef.current.contains(e.target as Node)) {
        setLoadMenuOpen(false);
      }
      if (studioMenuOpen && studioMenuRef.current && !studioMenuRef.current.contains(e.target as Node)) {
        setStudioMenuOpen(false);
      }
      if (propsMenuOpen && propsMenuRef.current && !propsMenuRef.current.contains(e.target as Node)) {
        setPropsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClickOutside);
    return () => window.removeEventListener('mousedown', onClickOutside);
  }, [saveMenuOpen, loadMenuOpen, studioMenuOpen, propsMenuOpen]);

  const togglePreviewFullscreen = useCallback(() => {
    const el = previewStageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void el.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const toggleAppFullscreen = useCallback(async () => {
    const next = !isAppFullscreen;
    if (isDesktop) {
      const ok = await windowSetFullscreen(next);
      if (ok) {
        setIsAppFullscreen(next);
        return;
      }
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsAppFullscreen(false);
      } else {
        await document.documentElement.requestFullscreen();
        setIsAppFullscreen(true);
      }
    } catch {
      // Fallback: ignore if browser denies fullscreen
    }
  }, [isAppFullscreen, isDesktop]);

  useEffect(() => {
    if (!isDesktop) return;
    let active = true;
    const syncMax = () => {
      void windowIsMaximized().then((max) => {
        if (active) setIsWinMaximized(max);
      });
      void windowIsFullscreen().then((fs) => {
        if (active) setIsAppFullscreen(fs);
      });
    };
    syncMax();
    window.addEventListener('resize', syncMax);
    return () => {
      active = false;
      window.removeEventListener('resize', syncMax);
    };
  }, [isDesktop]);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!isDesktop || e.button !== 0 || e.detail > 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, select, option, a, [data-no-drag="true"]')) return;
      void windowStartDragging();
    },
    [isDesktop]
  );

  const handleHeaderDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (!isDesktop) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, select, option, a, [data-no-drag="true"]')) return;
      void windowToggleMaximize().then(() => windowIsMaximized().then(setIsWinMaximized));
    },
    [isDesktop]
  );

  // Apply design CSS variables & persist settings locally
  useEffect(() => {
    applyDesignCssVars(settings.design);
    saveAppSettings(settings);
  }, [settings]);

  // Pause playback when entering Settings screen and animate open/close smoothly
  const openSettings = useCallback((section?: SettingsSection) => {
    if (settingsCloseTimerRef.current !== null) {
      window.clearTimeout(settingsCloseTimerRef.current);
      settingsCloseTimerRef.current = null;
    }
    setSettingsInitialSection(section);
    setSettingsClosing(false);
    setReturnedFromSettings(false);
    setIsPlaying(false);
    setSettingsOpen(true);
  }, []);

  const openMimicSettings = useCallback(() => {
    openSettings('mimic');
  }, [openSettings]);

  const closeSettings = useCallback(() => {
    if (!settingsOpen || settingsClosing) return;
    setSettingsClosing(true);
    if (settingsCloseTimerRef.current !== null) {
      window.clearTimeout(settingsCloseTimerRef.current);
    }
    settingsCloseTimerRef.current = window.setTimeout(() => {
      settingsCloseTimerRef.current = null;
      setSettingsOpen(false);
      setSettingsClosing(false);
      setReturnedFromSettings(true);
    }, 180);
  }, [settingsClosing, settingsOpen]);

  const toggleSettings = useCallback(() => {
    if (settingsOpen && !settingsClosing) {
      closeSettings();
    } else {
      openSettings();
    }
  }, [closeSettings, openSettings, settingsClosing, settingsOpen]);

  useEffect(() => {
    return () => {
      if (settingsCloseTimerRef.current !== null) {
        window.clearTimeout(settingsCloseTimerRef.current);
      }
    };
  }, []);

  // 60fps DOM-controlled playhead (no full React re-render during playback/scrubbing)
  const playheadRef = useRef(0);
  const primaryPlaybackStateRef = useRef<'idle' | 'playing' | 'buffering'>('idle');
  const playheadLineRef = useRef<HTMLDivElement | null>(null);
  const timecodeDisplayRef = useRef<HTMLSpanElement | null>(null);
  const transportTimeRef = useRef<HTMLSpanElement | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;
  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;

  const showToast = useCallback((msg: string, kind: 'info' | 'error' = 'info') => {
    setToast({ msg, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3400);
  }, []);

  const resetToQuickCut = useCallback(() => {
    setSettings((prev) => resetSettingsToQuickCut(prev));
    setPropsMenuOpen(false);
    triggerWoosh('Quick Cut');
    showToast('Zurück zum Standard-Design von Quick Cut gewechselt.');
  }, [showToast, triggerWoosh]);

  const syncPlayheadDom = useCallback((t: number) => {
    if (playheadLineRef.current) {
      playheadLineRef.current.style.transform = `translateX(${t * pxPerSecRef.current}px)`;
    }
    const wf = settingsRef.current.workflow;
    const activeFps = projectRef.current.fps ?? getEffectiveFps(wf);
    const formatted = formatTimecode(t, wf.timecodeFormat, activeFps);
    if (timecodeDisplayRef.current) {
      timecodeDisplayRef.current.textContent = formatted;
    }
    if (transportTimeRef.current) {
      transportTimeRef.current.textContent = formatted;
    }
  }, []);

  useEffect(() => {
    syncPlayheadDom(playheadRef.current);
  }, [settings.workflow.timecodeFormat, settings.workflow.defaultExportFps, project.fps, syncPlayheadDom]);

  const handlePlayheadSync = useCallback(
    (t: number) => {
      const clamped = Math.max(0, t);
      playheadRef.current = clamped;
      syncPlayheadDom(clamped);
    },
    [syncPlayheadDom]
  );

  const seekTo = useCallback(
    (t: number) => {
      const clamped = Math.max(0, t);
      playheadRef.current = clamped;
      syncPlayheadDom(clamped);
      setSeekVersion((v) => v + 1);
      setRenderVersion((v) => v + 1);
    },
    [syncPlayheadDom]
  );

  const stepFrame = useCallback(
    (deltaFrames: number) => {
      setIsPlaying(false);
      shuttleRateRef.current = 1;
      const fps = projectRef.current.fps ?? getEffectiveFps(settingsRef.current.workflow);
      seekTo(stepByFrames(playheadRef.current, deltaFrames, fps));
    },
    [seekTo]
  );

  const toggleTimecodeFormat = useCallback(() => {
    setSettings((prev) => {
      const nextFmt = prev.workflow.timecodeFormat === 'frames' ? 'centis' : 'frames';
      return {
        ...prev,
        workflow: { ...prev.workflow, timecodeFormat: nextFmt },
      };
    });
  }, []);

  // Sync playhead position visually when zoom changes
  useEffect(() => {
    syncPlayheadDom(playheadRef.current);
  }, [pxPerSec, syncPlayheadDom]);

  // Fetch FFmpeg encoder capabilities & saved 3D LUTs once on boot
  useEffect(() => {
    fetch('/api/capabilities')
      .then((r) => (r.ok ? r.json() : null))
      .then((caps) => {
        if (caps) setCapabilities(caps);
      })
      .catch(() => {});
    fetch('/api/luts')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (Array.isArray(data?.luts)) setLuts(data.luts);
      })
      .catch(() => {});
    void fetchKeyframePrefabs().then((list) => {
      if (list) setKeyframePrefabs(list);
    });
  }, []);

  // Playback RAF clock: yields to PreviewCanvas master video/audio element when playing or buffering
  useEffect(() => {
    if (!isPlaying) {
      primaryPlaybackStateRef.current = 'idle';
      return;
    }
    let raf = 0;
    let lastTs = performance.now();

    const handleEndReached = () => {
      const behavior = settingsRef.current.workflow.playbackEndBehavior;
      if (behavior === 'loop') {
        playheadRef.current = 0;
        syncPlayheadDom(0);
        setSeekVersion((v) => v + 1);
        setRenderVersion((v) => v + 1);
      } else if (behavior === 'stop-end') {
        const endT = getProjectDuration(projectRef.current);
        playheadRef.current = endT;
        syncPlayheadDom(endT);
        setIsPlaying(false);
        setSeekVersion((v) => v + 1);
        setRenderVersion((v) => v + 1);
      } else {
        playheadRef.current = 0;
        syncPlayheadDom(0);
        setIsPlaying(false);
        setSeekVersion((v) => v + 1);
        setRenderVersion((v) => v + 1);
      }
    };

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const proj = projectRef.current;
      const total = getProjectDuration(proj);
      const hasRange = proj.inPoint != null && proj.outPoint != null && proj.outPoint > proj.inPoint;
      const rangeStart = hasRange ? proj.inPoint! : 0;
      const rangeEnd = hasRange ? proj.outPoint! : total;
      const rate = shuttleRateRef.current || 1;

      if (rate !== 1 || primaryPlaybackStateRef.current === 'idle') {
        const next = playheadRef.current + dt * rate;
        if (rate < 0 && next <= rangeStart) {
          playheadRef.current = rangeStart;
          syncPlayheadDom(rangeStart);
          shuttleRateRef.current = 1;
          setIsPlaying(false);
          setSeekVersion((v) => v + 1);
          setRenderVersion((v) => v + 1);
          return;
        }
        if (rangeEnd > 0 && next >= rangeEnd) {
          if (hasRange && settingsRef.current.workflow.playbackEndBehavior === 'loop') {
            playheadRef.current = rangeStart;
            syncPlayheadDom(rangeStart);
            setSeekVersion((v) => v + 1);
            setRenderVersion((v) => v + 1);
            raf = requestAnimationFrame(step);
            return;
          }
          if (hasRange) {
            playheadRef.current = rangeEnd;
            syncPlayheadDom(rangeEnd);
            shuttleRateRef.current = 1;
            setIsPlaying(false);
            setSeekVersion((v) => v + 1);
            setRenderVersion((v) => v + 1);
            return;
          }
          handleEndReached();
          if (settingsRef.current.workflow.playbackEndBehavior === 'loop') {
            raf = requestAnimationFrame(step);
          }
          return;
        }
        playheadRef.current = Math.max(0, next);
        syncPlayheadDom(playheadRef.current);
        if (rate !== 1) {
          setRenderVersion((v) => v + 1);
        }
      } else if (rangeEnd > 0 && playheadRef.current >= rangeEnd) {
        if (hasRange) {
          playheadRef.current = settingsRef.current.workflow.playbackEndBehavior === 'loop' ? rangeStart : rangeEnd;
          syncPlayheadDom(playheadRef.current);
          if (settingsRef.current.workflow.playbackEndBehavior !== 'loop') {
            setIsPlaying(false);
          }
          setSeekVersion((v) => v + 1);
          setRenderVersion((v) => v + 1);
          if (settingsRef.current.workflow.playbackEndBehavior === 'loop') {
            raf = requestAnimationFrame(step);
          }
          return;
        }
        handleEndReached();
        if (settingsRef.current.workflow.playbackEndBehavior === 'loop') {
          raf = requestAnimationFrame(step);
        }
        return;
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, syncPlayheadDom]);

  const snapshotHistory = useCallback(() => {
    historyRef.current.push(structuredClone(projectRef.current));
    if (historyRef.current.length > 40) historyRef.current.shift();
    setCanUndo(true);
  }, []);

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    setProject(prev);
    setCanUndo(historyRef.current.length > 0);
    setRenderVersion((v) => v + 1);
  }, []);

  const handleUnifiedSelect = useCallback(
    (next: { clipIds: string[]; popupIds: string[]; subtitleIds: string[] }) => {
      setSelectedClipIds(next.clipIds);
      setSelectedPopupIds(next.popupIds);
      setSelectedSubtitleIds(next.subtitleIds);
      setSelectedPopupId(next.popupIds[0] ?? null);
      setSelectedSubtitleId(next.subtitleIds[0] ?? null);
      if (next.clipIds.length > 0) {
        const first = projectRef.current.clips.find((c) => c.id === next.clipIds[0]);
        if (first?.kind === 'audio') setInspectorTab('audio');
        else if (first) setInspectorTab((prev) => (prev === 'popups' || prev === 'subtitles' ? 'clip' : prev));
      } else if (next.popupIds.length > 0) {
        setInspectorTab('popups');
      } else if (next.subtitleIds.length > 0) {
        setInspectorTab('subtitles');
      }
    },
    []
  );

  const selectClip = useCallback((id: string, additive = false) => {
    setSelectedClipIds((prev) => {
      if (additive) {
        return prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      }
      return [id];
    });
    const clicked = projectRef.current.clips.find((c) => c.id === id);
    if (clicked) {
      if (!additive) {
        setSelectedPopupIds([]);
        setSelectedSubtitleIds([]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
      }
      if (clicked.kind === 'audio') {
        setInspectorTab('audio');
      } else {
        setInspectorTab((prev) => (prev === 'popups' || prev === 'subtitles' ? 'clip' : prev));
      }
    }
  }, []);

  const updateClip = useCallback(
    (id: string, patch: Partial<TimelineClip>, recordHistory = false) => {
      if (recordHistory) snapshotHistory();
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => (c.id === id ? ({ ...c, ...patch } as TimelineClip) : c)),
      }));
      setRenderVersion((v) => v + 1);
    },
    [snapshotHistory]
  );

  const updateClipsBatch = useCallback(
    (patches: Array<{ id: string; patch: Partial<TimelineClip> }>) => {
      if (patches.length === 0) return;
      const patchMap = new Map(patches.map((p) => [p.id, p.patch]));
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          const p = patchMap.get(c.id);
          return p ? ({ ...c, ...p } as TimelineClip) : c;
        }),
      }));
      setRenderVersion((v) => v + 1);
    },
    []
  );

  const updateTrack = useCallback(
    (trackId: string, patch: Partial<Track>) => {
      snapshotHistory();
      setProject((prev) => ({
        ...prev,
        tracks: prev.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)),
      }));
      setRenderVersion((v) => v + 1);
    },
    [snapshotHistory]
  );

  const addTrack = useCallback(
    (kind: 'video' | 'audio') => {
      snapshotHistory();
      setProject((prev) => {
        const sameKind = prev.tracks.filter((t) => t.kind === kind);
        const order = sameKind.length;
        const label = kind === 'video' ? `Video ${order + 1}` : `Audio ${order + 1}`;
        const newTrack: Track = {
          id: `${kind[0]}_${Date.now()}`,
          name: label,
          kind,
          order,
          muted: false,
          solo: false,
          locked: false,
          visible: true,
        };
        return { ...prev, tracks: [...prev.tracks, newTrack] };
      });
    },
    [snapshotHistory]
  );

  const reorderTrack = useCallback(
    (trackId: string, direction: -1 | 1) => {
      snapshotHistory();
      setProject((prev) => {
        const target = prev.tracks.find((t) => t.id === trackId);
        if (!target) return prev;
        const sameKind = prev.tracks
          .filter((t) => t.kind === target.kind)
          .sort((a, b) => a.order - b.order);
        const idx = sameKind.findIndex((t) => t.id === trackId);
        const swapIdx = idx + direction;
        if (swapIdx < 0 || swapIdx >= sameKind.length) return prev;
        const copy = [...sameKind];
        const tmp = copy[idx];
        copy[idx] = copy[swapIdx];
        copy[swapIdx] = tmp;
        const orderMap = new Map(copy.map((tr, i) => [tr.id, i]));
        return {
          ...prev,
          tracks: prev.tracks.map((tr) =>
            orderMap.has(tr.id) ? { ...tr, order: orderMap.get(tr.id)! } : tr
          ),
        };
      });
      setRenderVersion((v) => v + 1);
    },
    [snapshotHistory]
  );

  const deleteTrack = useCallback(
    (trackId: string) => {
      const target = projectRef.current.tracks.find((t) => t.id === trackId);
      if (!target) return;
      const sameKind = projectRef.current.tracks.filter((t) => t.kind === target.kind);
      if (sameKind.length <= 1) {
        showToast('Mindestens eine Spur dieses Typs muss erhalten bleiben.', 'info');
        return;
      }
      snapshotHistory();
      setProject((prev) => {
        const remaining = prev.tracks.filter((t) => t.id !== trackId);
        const reorderedSame = remaining
          .filter((t) => t.kind === target.kind)
          .sort((a, b) => a.order - b.order)
          .map((t, i) => ({ ...t, order: i }));
        const orderMap = new Map(reorderedSame.map((t) => [t.id, t.order]));
        return {
          ...prev,
          tracks: remaining.map((t) => (orderMap.has(t.id) ? { ...t, order: orderMap.get(t.id)! } : t)),
          clips: prev.clips.filter((c) => c.trackId !== trackId),
          popups: prev.popups.filter((p) => p.trackId !== trackId),
        };
      });
      setSelectedClipIds([]);
      setRenderVersion((v) => v + 1);
      showToast(`Spur „${target.name}“ gelöscht.`);
    },
    [showToast, snapshotHistory]
  );

  const deleteMedia = useCallback(
    (asset: MediaAsset) => {
      snapshotHistory();
      setProject((prev) => ({
        ...prev,
        media: prev.media.filter((m) => m.id !== asset.id),
        clips: prev.clips.filter((c) => c.mediaId !== asset.id),
      }));
      setRenderVersion((v) => v + 1);
      showToast(`„${asset.name}“ aus dem Medienlager entfernt.`);
    },
    [showToast, snapshotHistory]
  );

  const proxyPollTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const timers = proxyPollTimersRef.current;
    return () => {
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
    };
  }, []);

  const pollProxyStatus = useCallback(
    (assetId: string, serverFile: string) => {
      const prevTimer = proxyPollTimersRef.current.get(assetId);
      if (prevTimer) window.clearTimeout(prevTimer);

      const tick = async () => {
        try {
          const res = await fetch(`/api/media/${encodeURIComponent(serverFile)}/proxy/status`);
          if (!res.ok) return;
          const data = (await res.json()) as {
            status: 'none' | 'generating' | 'ready' | 'error';
            progress: number;
            size: number;
            url?: string;
            error?: string;
          };
          setProject((prev) => ({
            ...prev,
            media: prev.media.map((m) =>
              m.id === assetId
                ? {
                    ...m,
                    proxyStatus: data.status,
                    proxyProgress: data.progress,
                    proxySize: data.size,
                    ...(data.status === 'ready' && data.url ? { previewUrl: data.url } : {}),
                  }
                : m
            ),
          }));
          if (data.status === 'generating') {
            const id = window.setTimeout(tick, 600);
            proxyPollTimersRef.current.set(assetId, id);
          } else {
            proxyPollTimersRef.current.delete(assetId);
            if (data.status === 'ready') {
              showToast('720p All-Intra Proxy bereit.');
            } else if (data.status === 'error' && data.error) {
              showToast(data.error, 'error');
            }
          }
        } catch {
          proxyPollTimersRef.current.delete(assetId);
        }
      };
      tick();
    },
    [showToast]
  );

  const handleGenerateProxy = useCallback(
    async (asset: MediaAsset) => {
      if (asset.type !== 'video') return;
      setProject((prev) => ({
        ...prev,
        media: prev.media.map((m) =>
          m.id === asset.id ? { ...m, proxyStatus: 'generating', proxyProgress: 0 } : m
        ),
      }));
      try {
        const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/proxy`, {
          method: 'POST',
        });
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          throw new Error(d.error || 'Proxy konnte nicht gestartet werden.');
        }
        pollProxyStatus(asset.id, asset.serverFile);
      } catch (err) {
        setProject((prev) => ({
          ...prev,
          media: prev.media.map((m) => (m.id === asset.id ? { ...m, proxyStatus: 'error' } : m)),
        }));
        showToast(err instanceof Error ? err.message : 'Proxy-Fehler.', 'error');
      }
    },
    [pollProxyStatus, showToast]
  );

  const handleDeleteProxy = useCallback(
    async (asset: MediaAsset) => {
      const prevTimer = proxyPollTimersRef.current.get(asset.id);
      if (prevTimer) {
        window.clearTimeout(prevTimer);
        proxyPollTimersRef.current.delete(asset.id);
      }
      try {
        await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/proxy`, {
          method: 'DELETE',
        });
        setProject((prev) => ({
          ...prev,
          media: prev.media.map((m) =>
            m.id === asset.id
              ? { ...m, proxyStatus: 'none', proxyProgress: 0, proxySize: 0, previewUrl: undefined }
              : m
          ),
        }));
        showToast('Proxy-Datei entfernt.');
      } catch {
        showToast('Proxy konnte nicht gelöscht werden.', 'error');
      }
    },
    [showToast]
  );

  const registerImportedAsset = useCallback(
    (
      asset: MediaAsset,
      dropTarget?: { trackId?: string; time?: number },
      placeStart?: number
    ): string | null => {
      let autoPlacedId: string | null = null;
      setProject((prev) => {
        const nextMedia = [...prev.media, asset];
        if (dropTarget?.trackId) {
          const videoTracks = prev.tracks
            .filter((t) => t.kind === 'video')
            .sort((a, b) => a.order - b.order);
          const audioTracks = prev.tracks
            .filter((t) => t.kind === 'audio')
            .sort((a, b) => a.order - b.order);
          let targetTrack = prev.tracks.find((t) => t.id === dropTarget.trackId && !t.locked);
          if (targetTrack && asset.type === 'audio' && targetTrack.kind === 'video') {
            targetTrack = audioTracks.find((t) => !t.locked) ?? audioTracks[0];
          } else if (
            targetTrack &&
            (asset.type === 'video' || asset.type === 'image') &&
            targetTrack.kind === 'audio' &&
            !asset.hasAudio
          ) {
            targetTrack = videoTracks.find((t) => !t.locked) ?? videoTracks[0];
          }
          if (!targetTrack) {
            targetTrack = asset.type === 'audio' ? audioTracks[0] : videoTracks[0];
          }
          if (targetTrack) {
            const start = Math.max(0, placeStart ?? playheadRef.current);
            const newClip =
              targetTrack.kind === 'audio' || asset.type === 'audio'
                ? makeAudioClip(asset, targetTrack.id, start)
                : makeVideoClip(asset, targetTrack.id, start, targetTrack.order > 0);
            autoPlacedId = newClip.id;
            return { ...prev, media: nextMedia, clips: [...prev.clips, newClip] };
          }
        }
        if (prev.clips.length === 0 && settingsRef.current.workflow.autoPlaceFirstImport) {
          const targetTrack =
            asset.type === 'audio'
              ? prev.tracks.filter((t) => t.kind === 'audio').sort((a, b) => a.order - b.order)[0]
              : prev.tracks.filter((t) => t.kind === 'video').sort((a, b) => a.order - b.order)[0];
          if (targetTrack) {
            const autoClip =
              asset.type === 'audio'
                ? makeAudioClip(asset, targetTrack.id, 0)
                : makeVideoClip(asset, targetTrack.id, 0, false);
            autoPlacedId = autoClip.id;
            return { ...prev, media: nextMedia, clips: [autoClip] };
          }
        }
        return { ...prev, media: nextMedia };
      });

      if (autoPlacedId) {
        setSelectedClipIds([autoPlacedId]);
        setRenderVersion((v) => v + 1);
        if (!dropTarget?.trackId) {
          seekTo(0.05);
        }
      }

      if (asset.type === 'video' && settingsRef.current.workflow.autoGenerateProxy) {
        void handleGenerateProxy(asset);
      }

      showToast(
        autoPlacedId
          ? `„${asset.name}“ importiert & auf die Timeline gelegt.`
          : `„${asset.name}“ importiert.`
      );
      return autoPlacedId;
    },
    [handleGenerateProxy, seekTo, showToast]
  );

  const handleFilesSelected = useCallback(
    async (files: File[], dropTarget?: { trackId?: string; time?: number }) => {
      let nextTime = dropTarget?.time;
      for (const file of files) {
        const upId = `up_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        setUploads((prev) => [
          ...prev,
          { id: upId, filename: file.name, pct: 0, chunkIndex: 0, totalChunks: 1 },
        ]);

        try {
          const asset = await uploadFileInChunks(file, (p) => {
            setUploads((prev) =>
              prev.map((u) =>
                u.id === upId
                  ? { ...u, pct: p.pct, chunkIndex: p.chunkIndex, totalChunks: p.totalChunks }
                  : u
              )
            );
          });
          const placedId = registerImportedAsset(asset, dropTarget, nextTime);
          if (placedId && nextTime !== undefined) {
            nextTime += Math.max(0.5, asset.duration || 4);
          }
          setUploads((prev) => prev.filter((u) => u.id !== upId));
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Upload fehlgeschlagen.';
          setUploads((prev) =>
            prev.map((u) => (u.id === upId ? { ...u, error: msg } : u))
          );
          showToast(msg, 'error');
        }
      }
    },
    [registerImportedAsset, showToast]
  );

  const handlePathsSelected = useCallback(
    async (paths: string[], dropTarget?: { trackId?: string; time?: number }) => {
      if (paths.length === 0) return;
      const upId = `up_path_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const label = paths.length === 1 ? (paths[0].split(/[\\/]/).pop() || paths[0]) : `${paths.length} Dateien`;
      setUploads((prev) => [
        ...prev,
        { id: upId, filename: label, pct: 25, chunkIndex: 1, totalChunks: 1 },
      ]);
      try {
        const importMode = settings.workflow.mediaImportMode ?? 'reference';
        const res = await fetch('/api/media/import-paths', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paths, mode: importMode }),
        });
        const data = (await res.json()) as { assets?: MediaAsset[]; errors?: string[]; error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Import fehlgeschlagen.');
        }
        let nextTime = dropTarget?.time;
        for (const asset of data.assets ?? []) {
          const placedId = registerImportedAsset(asset, dropTarget, nextTime);
          if (placedId && nextTime !== undefined) {
            nextTime += Math.max(0.5, asset.duration || 4);
          }
        }
        for (const errMsg of data.errors ?? []) {
          showToast(errMsg, 'error');
        }
        setUploads((prev) => prev.filter((u) => u.id !== upId));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Dateien konnten nicht importiert werden.';
        setUploads((prev) => prev.map((u) => (u.id === upId ? { ...u, error: msg } : u)));
        showToast(msg, 'error');
      }
    },
    [registerImportedAsset, settings.workflow.mediaImportMode, showToast]
  );

  const handlePickLocalFiles = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/media/pick-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ multiple: true }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { supported?: boolean; paths?: string[] };
      if (!data.supported) return false;
      if (Array.isArray(data.paths) && data.paths.length > 0) {
        await handlePathsSelected(data.paths);
      }
      return true;
    } catch {
      return false;
    }
  }, [handlePathsSelected]);

  // Global OS external file drop handler: prevents accidental browser navigation and supports dropping files anywhere
  const handleFilesSelectedRef = useRef(handleFilesSelected);
  handleFilesSelectedRef.current = handleFilesSelected;
  const handlePathsSelectedRef = useRef(handlePathsSelected);
  handlePathsSelectedRef.current = handlePathsSelected;
  const externalImportOpenRef = useRef(externalImportOpen);
  externalImportOpenRef.current = externalImportOpen;
  const pxPerSecForDropRef = useRef(pxPerSec);
  pxPerSecForDropRef.current = pxPerSec;

  useEffect(() => {
    let dragDepth = 0;

    // Capture-phase guard for Linux/WebKit2GTK: ALWAYS prevent the WebView from
    // navigating to a dropped file and turning Quick Cut into a fullscreen media player.
    const onCaptureDragOver = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      );
      if (inEditable && !e.dataTransfer?.files?.length) return;
      if (!getActiveDragPayload() || (e.dataTransfer?.files && e.dataTransfer.files.length > 0)) {
        e.preventDefault();
        if (e.dataTransfer && isExternalFileDrag(e)) {
          e.dataTransfer.dropEffect = 'copy';
        }
      }
    };

    const onCaptureDrop = (e: DragEvent) => {
      const hasExternal = isExternalFileDrag(e) || Boolean(e.dataTransfer?.files?.length);
      if (hasExternal || !getActiveDragPayload()) {
        // Prevent browser navigation immediately; bubble handler below still runs import
        e.preventDefault();
      }
    };

    const onDragEnter = (e: DragEvent) => {
      if (externalImportOpenRef.current || !isExternalFileDrag(e)) return;
      e.preventDefault();
      dragDepth += 1;
      setIsGlobalFileDrag(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (externalImportOpenRef.current || !isExternalFileDrag(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setIsGlobalFileDrag(true);
    };

    const onDragLeave = (e: DragEvent) => {
      if (!isExternalFileDrag(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0 || (e.clientX === 0 && e.clientY === 0)) {
        dragDepth = 0;
        setIsGlobalFileDrag(false);
      }
    };

    const resolveDropTarget = (clientX: number, clientY: number): { trackId: string; time: number } | undefined => {
      const els = document.elementsFromPoint(clientX, clientY);
      let trackId: string | undefined;
      let scroller: HTMLElement | null = null;
      for (const el of els) {
        if (!(el instanceof HTMLElement)) continue;
        if (!trackId && el.dataset.trackLaneId && el.dataset.trackLaneId !== 'subtitles') {
          trackId = el.dataset.trackLaneId;
        }
        if (!scroller && el.dataset.timelineDropzone === 'true') {
          scroller = el;
        }
      }
      if (trackId && scroller) {
        const rect = scroller.getBoundingClientRect();
        const x = clientX - rect.left + scroller.scrollLeft - 248;
        const dropTime = Math.max(0, Math.round((x / pxPerSecForDropRef.current) * 100) / 100);
        return { trackId, time: dropTime };
      }
      return undefined;
    };

    const onDrop = (e: DragEvent) => {
      dragDepth = 0;
      setIsGlobalFileDrag(false);
      if (externalImportOpenRef.current) return;
      // Note: capture handler already called preventDefault(), so only check if a
      // dedicated child dropzone already imported these files via custom marker.
      if ((e as DragEvent & { __qcHandled?: boolean }).__qcHandled) return;

      const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
      if (files.length === 0 && e.dataTransfer?.items) {
        for (let i = 0; i < e.dataTransfer.items.length; i++) {
          const item = e.dataTransfer.items[i];
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      }

      const dropTarget = resolveDropTarget(e.clientX, e.clientY);
      if (files.length > 0) {
        e.preventDefault();
        void handleFilesSelectedRef.current(files, dropTarget);
        return;
      }

      // Linux WebKit2GTK fallback: OS drops often expose text/uri-list instead of dataTransfer.files
      const paths = extractDroppedFilePaths(e);
      if (paths.length > 0) {
        e.preventDefault();
        void handlePathsSelectedRef.current(paths, dropTarget);
      }
    };

    // Native Tauri v2 OS drag-drop bridge (bulletproof on Linux X11/Wayland/WebKit2GTK)
    const onNativeDrag = (ev: Event) => {
      if (externalImportOpenRef.current) return;
      const phase = (ev as CustomEvent<{ phase?: string }>).detail?.phase;
      if (phase === 'over') {
        setIsGlobalFileDrag(true);
      } else if (phase === 'leave') {
        dragDepth = 0;
        setIsGlobalFileDrag(false);
      }
    };

    const onNativeDrop = (ev: Event) => {
      dragDepth = 0;
      setIsGlobalFileDrag(false);
      if (externalImportOpenRef.current) return;
      const detail = (ev as CustomEvent<{ paths?: string[]; x?: number; y?: number }>).detail;
      const paths = Array.isArray(detail?.paths) ? detail.paths.filter((p) => typeof p === 'string' && p.length > 0) : [];
      if (paths.length === 0) return;
      const dropTarget =
        typeof detail?.x === 'number' && typeof detail?.y === 'number'
          ? resolveDropTarget(detail.x, detail.y)
          : undefined;
      void handlePathsSelectedRef.current(paths, dropTarget);
    };

    window.addEventListener('dragover', onCaptureDragOver, true);
    window.addEventListener('drop', onCaptureDrop, true);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('qc-native-drag', onNativeDrag);
    window.addEventListener('qc-native-drop', onNativeDrop);
    return () => {
      window.removeEventListener('dragover', onCaptureDragOver, true);
      window.removeEventListener('drop', onCaptureDrop, true);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('qc-native-drag', onNativeDrag);
      window.removeEventListener('qc-native-drop', onNativeDrop);
    };
  }, []);

  const addMediaToTimeline = useCallback(
    (asset: MediaAsset, targetTrackId?: string, startOverride?: number) => {
      let createdId: string | null = null;
      let redirectedNote: string | null = null;
      snapshotHistory();
      setProject((prev) => {
        const videoTracks = prev.tracks
          .filter((t) => t.kind === 'video')
          .sort((a, b) => a.order - b.order);
        const audioTracks = prev.tracks
          .filter((t) => t.kind === 'audio')
          .sort((a, b) => a.order - b.order);

        let targetTrack = targetTrackId
          ? prev.tracks.find((t) => t.id === targetTrackId)
          : undefined;

        if (!targetTrack) {
          targetTrack = asset.type === 'audio' ? audioTracks[0] : videoTracks[0];
        } else if (asset.type === 'audio' && targetTrack.kind === 'video') {
          const fallback = audioTracks.find((t) => !t.locked) ?? audioTracks[0];
          if (fallback) {
            targetTrack = fallback;
            redirectedNote = `Audio wurde auf „${fallback.name}“ abgelegt.`;
          }
        }
        if (!targetTrack) return prev;

        if ((asset.type === 'video' || asset.type === 'image') && targetTrack.kind === 'audio' && !asset.hasAudio) {
          const fallback = videoTracks.find((t) => !t.locked) ?? videoTracks[0];
          if (fallback) {
            targetTrack = fallback;
            redirectedNote = `${asset.type === 'image' ? 'Bild' : 'Clip ohne Tonspur'} – auf „${fallback.name}“ abgelegt.`;
          }
        }

        const existingOnTrack = prev.clips.filter((c) => c.trackId === targetTrack!.id);
        const defaultStart =
          existingOnTrack.length > 0
            ? Math.max(...existingOnTrack.map((c) => c.start + getClipDuration(c)))
            : 0;
        const start = startOverride !== undefined ? startOverride : defaultStart;

        const newClip =
          targetTrack.kind === 'audio' || asset.type === 'audio'
            ? makeAudioClip(asset, targetTrack.id, start)
            : makeVideoClip(asset, targetTrack.id, start, targetTrack.order > 0);

        createdId = newClip.id;
        return { ...prev, clips: [...prev.clips, newClip] };
      });
      if (createdId) {
        setSelectedClipIds([createdId]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
      }
      if (redirectedNote) {
        showToast(redirectedNote, 'info');
      }
      setRenderVersion((v) => v + 1);
    },
    [showToast, snapshotHistory]
  );

  const handleDropMediaOnTrack = useCallback(
    (mediaId: string, trackId: string, startTime: number) => {
      const asset = projectRef.current.media.find((m) => m.id === mediaId);
      if (!asset) return;
      addMediaToTimeline(asset, trackId, startTime);
    },
    [addMediaToTimeline]
  );

  const handleGenerateDemo = useCallback(async () => {
    setIsGeneratingDemo(true);
    try {
      const res = await fetch('/api/demo/generate', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Demo-Projekt konnte nicht erstellt werden.');
      const assets = data.assets as MediaAsset[];
      const [space, solar, cyber, city, finale, chroma, pip, soundtrack, sfx, blackScreen, sealBeat] = assets;
      const seals = assets.find((a) => a.id === 'demo_epic_v2_seals_mp4') ?? assets[11];

      snapshotHistory();
      const ts = Date.now();

      // ---- ACT 1 (0.0s .. 6.5s): Deep Space Intro + Dynamic Zoom + Sternenstaub & Anamorpher Flare ----
      const cSpace = makeVideoClip(space, 'v1', 0, false);
      cSpace.trimEnd = Math.min(space.duration, 6.5);
      cSpace.volume = 0.25;
      cSpace.cropZoom = {
        enabled: true,
        cropLeft: 0,
        cropRight: 0,
        cropTop: 0,
        cropBottom: 0,
        cropSoftness: 0,
        cornerRadius: 0,
        dynamicZoomEnabled: true,
        dynamicZoomEasing: 'ease-in-out',
        startBox: { x: 0, y: 0, w: 1, h: 1 },
        endBox: { x: 0.08, y: 0.08, w: 0.84, h: 0.84 },
      };
      cSpace.appliedEffects = [
        { id: `afx_${ts}_1`, effectId: 'fx_stardust_embers', name: 'Sternenstaub & Funken', intensity: 0.9, enabled: true },
        { id: `afx_${ts}_2`, effectId: 'fx_anamorphic_flare', name: 'Anamorpher Lens Flare', intensity: 0.72, enabled: true },
      ];

      // ---- ACT 2 (5.9s .. 13.0s): Solar Horizon + KNALLENDE SONNE + Pro Color Grade + Flash-Übergang ----
      const cSolar = makeVideoClip(solar, 'v1', 5.9, false);
      cSolar.trimEnd = Math.min(solar.duration, 7.1);
      cSolar.volume = 0.2;
      cSolar.transitionIn = 'fadewhite';
      cSolar.customTransitionId = 'ct_flash_glow';
      cSolar.transitionDuration = 0.65;
      cSolar.proGrade = {
        enabled: true,
        exposure: 0.14,
        temperature: 0.28,
        tint: 0.05,
        highlights: 0.22,
        shadows: -0.1,
        whites: 0.15,
        blacks: -0.08,
        vibrance: 0.32,
        lift: { r: 0.02, g: 0, b: -0.04, master: 0 },
        gamma: { r: 0.04, g: 0.01, b: -0.03, master: 0 },
        gain: { r: 0.08, g: 0.03, b: -0.02, master: 0.04 },
        curveBlack: 0.04,
        curveMid: 0.52,
        curveWhite: 0.96,
      };
      cSolar.appliedEffects = [
        { id: `afx_${ts}_3`, effectId: 'fx_solar_flare', name: 'Knallende Sonne', intensity: 1.0, enabled: true },
      ];

      // ---- ACT 3 (12.4s .. 19.6s): Cyber Beat Stage + RADIAL AUDIO-HALO + NEON AUDIO-SPEKTRUM ----
      const cCyber = makeVideoClip(cyber, 'v1', 12.4, false);
      cCyber.trimEnd = Math.min(cyber.duration, 7.2);
      cCyber.volume = 0.18;
      cCyber.transitionIn = 'zoomin';
      cCyber.customTransitionId = 'ct_zoom_punch';
      cCyber.transitionDuration = 0.55;
      cCyber.appliedEffects = [
        { id: `afx_${ts}_4`, effectId: 'fx_audio_radial', name: 'Radial Audio-Halo', intensity: 1.0, enabled: true },
        { id: `afx_${ts}_5`, effectId: 'fx_audio_spectrum', name: 'Neon Audio-Spektrum', intensity: 0.95, enabled: true },
      ];

      // Floating animated PiP HUD on Video 2 with real Motion Keyframes
      const cPip = makeVideoClip(pip, 'v2', 13.2, true);
      cPip.trimEnd = Math.min(pip.duration, 5.6);
      cPip.xPct = 82;
      cPip.yPct = 22;
      cPip.scale = 0.28;
      cPip.animIn = 'pop-bounce';
      cPip.animOut = 'fade';
      cPip.animDuration = 0.45;
      cPip.keyframes = [
        { id: `kf_${ts}_1`, time: 0, property: 'xPct', value: 84, easing: 'ease-in-out' },
        { id: `kf_${ts}_2`, time: 2.6, property: 'xPct', value: 18, easing: 'ease-in-out' },
        { id: `kf_${ts}_3`, time: 5.0, property: 'xPct', value: 82, easing: 'ease-in-out' },
        { id: `kf_${ts}_4`, time: 0, property: 'yPct', value: 22, easing: 'ease-in-out' },
        { id: `kf_${ts}_5`, time: 2.6, property: 'yPct', value: 25, easing: 'ease-in-out' },
        { id: `kf_${ts}_6`, time: 5.0, property: 'yPct', value: 22, easing: 'ease-in-out' },
      ];

      // ---- ACT 4 (19.0s .. 25.0s): Neon Backdrop + LIVE CHROMA KEY (Greenscreen) on Video 3 ----
      const cCity = makeVideoClip(city, 'v1', 19.0, false);
      cCity.trimEnd = Math.min(city.duration, 6.0);
      cCity.volume = 0.18;
      cCity.transitionIn = 'smoothleft';
      cCity.customTransitionId = 'ct_whip_left';
      cCity.transitionDuration = 0.5;
      cCity.appliedEffects = [
        { id: `afx_${ts}_6`, effectId: 'fx_audio_wave', name: 'Cyber Waveform', intensity: 0.85, enabled: true },
      ];

      const cChroma = makeVideoClip(chroma, 'v3', 19.6, true);
      cChroma.trimEnd = Math.min(chroma.duration, 5.0);
      cChroma.xPct = 50;
      cChroma.yPct = 44;
      cChroma.scale = 0.68;
      cChroma.animIn = 'elastic-in';
      cChroma.animOut = 'zoom-out';
      cChroma.animDuration = 0.5;
      cChroma.chromaKey = {
        enabled: true,
        mode: 'green',
        colorHex: '#00c853',
        similarity: 0.36,
        smoothness: 0.14,
        spillSuppression: 0.65,
        edgeFeather: 0.08,
        invertMask: false,
        showMask: false,
      };
      cChroma.keyframes = [
        { id: `kf_${ts}_c1`, time: 0, property: 'rotation', value: -4, easing: 'ease-in-out' },
        { id: `kf_${ts}_c2`, time: 2.5, property: 'rotation', value: 4, easing: 'ease-in-out' },
        { id: `kf_${ts}_c3`, time: 4.8, property: 'rotation', value: 0, easing: 'ease-in-out' },
      ];

      // ---- ACT 5 (24.4s .. 30.8s): SUPERNOVA FINALE + PLASMA-BLITZE + Glitch Tear Transition ----
      const cFinale = makeVideoClip(finale, 'v1', 24.4, false);
      cFinale.trimEnd = Math.min(finale.duration, 6.4);
      cFinale.volume = 0.2;
      cFinale.transitionIn = 'pixelize';
      cFinale.customTransitionId = 'ct_cyber_glitch';
      cFinale.transitionDuration = 0.45;
      cFinale.appliedEffects = [
        { id: `afx_${ts}_7`, effectId: 'fx_supernova', name: 'Supernova Explosion', intensity: 0.96, enabled: true },
        { id: `afx_${ts}_8`, effectId: 'fx_plasma_lightning', name: 'Plasma-Blitze', intensity: 0.85, enabled: true },
      ];

      // ---- AUDIO 1: 30.8s Synthwave Soundtrack (ends cleanly on Black Screen cut!) ----
      const cMusic = makeAudioClip(soundtrack, 'a1', 0);
      cMusic.trimEnd = Math.min(soundtrack.duration, 30.8);
      cMusic.volume = 0.82;
      cMusic.fadeInSec = 1.0;
      cMusic.fadeOutSec = 0.9;
      cMusic.volumeKeyframes = [
        { id: `vkf_${ts}_1`, time: 0.0, volume: 0.55, mode: 'smooth' },
        { id: `vkf_${ts}_2`, time: 5.5, volume: 0.82, mode: 'smooth' },
        { id: `vkf_${ts}_3`, time: 11.8, volume: 0.48, mode: 'smooth' },
        { id: `vkf_${ts}_4`, time: 12.4, volume: 1.05, mode: 'cut' },
        { id: `vkf_${ts}_5`, time: 19.2, volume: 0.72, mode: 'smooth' },
        { id: `vkf_${ts}_6`, time: 24.4, volume: 1.08, mode: 'cut' },
        { id: `vkf_${ts}_7`, time: 29.8, volume: 0.9, mode: 'smooth' },
      ];

      // ---- AUDIO 2: Cinematic Riser & Bass-Drop Impacts ----
      const cSfxDrop1 = makeAudioClip(sfx, 'a2', 10.9);
      cSfxDrop1.volume = 0.9;
      const cSfxDrop2 = makeAudioClip(sfx, 'a2', 22.9);
      cSfxDrop2.volume = 0.95;

      const allClips: TimelineClip[] = [cSpace, cSolar, cCyber, cPip, cCity, cChroma, cFinale, cMusic, cSfxDrop1, cSfxDrop2];

      // ---- STYLED POP-UPS ON VIDEO TRACKS ----
      const demoPopups: PopupItem[] = [
        {
          id: `pop_demo_${ts}_1`,
          trackId: 'v2',
          start: 0.6,
          end: 5.2,
          text: 'QUICK CUT STUDIO',
          subtitle: 'EPIC VFX & TIMELINE SHOWCASE',
          template: 'chapter',
          xPct: 50,
          yPct: 50,
          fontSize: 32,
          animDuration: 0.45,
          animation: 'zoom-pulse',
          theme: 'glass-dark',
        },
        {
          id: `pop_demo_${ts}_2`,
          trackId: 'v2',
          start: 6.6,
          end: 11.6,
          text: 'KNALLENDE SONNE',
          subtitle: 'Prozedurale Korona · Lichtstrahlen · Lens Flare',
          template: 'lower-third',
          xPct: 28,
          yPct: 80,
          fontSize: 24,
          animDuration: 0.4,
          animation: 'slide-right',
          theme: 'sunset',
        },
        {
          id: `pop_demo_${ts}_3`,
          trackId: 'v3',
          start: 13.0,
          end: 18.6,
          text: 'AUDIO VISUALIZER',
          subtitle: 'Radial Halo + Neon-Spektrum live im Takt',
          template: 'badge',
          xPct: 50,
          yPct: 16,
          fontSize: 22,
          animDuration: 0.35,
          animation: 'pop',
          theme: 'neon-cyan',
        },
        {
          id: `pop_demo_${ts}_4`,
          trackId: 'v2',
          start: 19.8,
          end: 24.0,
          text: 'CHROMA KEY LIVE',
          subtitle: 'Echter Greenscreen sauber freigestellt',
          template: 'callout',
          xPct: 26,
          yPct: 82,
          fontSize: 22,
          animDuration: 0.38,
          animation: 'slide-up',
          theme: 'emerald',
        },
        {
          id: `pop_demo_${ts}_5`,
          trackId: 'v2',
          start: 25.0,
          end: 30.2,
          text: 'SUPERNOVA + BLITZE',
          subtitle: 'Im Effekt-Studio eigene VFX-Presets bauen',
          template: 'chapter',
          xPct: 50,
          yPct: 76,
          fontSize: 28,
          animDuration: 0.45,
          animation: 'bounce',
          theme: 'gold',
        },
      ];

      // ---- SYNCHRONIZED SUBTITLES ----
      const demoSubs: SubtitleItem[] = [
        { id: `sub_demo_${ts}_1`, start: 0.4, end: 5.4, text: 'Akt 1 · Dynamic Zoom, Sternenstaub & Anamorpher Lens Flare.' },
        { id: `sub_demo_${ts}_2`, start: 6.2, end: 11.8, text: 'Akt 2 · „Knallende Sonne“ mit volumetrischen Lichtstrahlen & Pro Color Grade.' },
        { id: `sub_demo_${ts}_3`, start: 12.6, end: 18.7, text: 'Akt 3 · Audio-reaktiver Radial-Halo, Neon-Spektrum & Keyframe-PiP.' },
        { id: `sub_demo_${ts}_4`, start: 19.3, end: 24.1, text: 'Akt 4 · Echtzeit-Chroma-Key auf Videospur 3 + Cyber-Waveform.' },
        { id: `sub_demo_${ts}_5`, start: 24.7, end: 30.2, text: 'Akt 5 · Supernova-Schockwelle, Plasma-Blitze & Volume-Automation.' },
      ];

      // ---- COLORED TIMELINE MARKERS ----
      const demoMarkers: TimelineMarker[] = [
        { id: `mk_${ts}_1`, time: 0.0, color: 'violet', label: '01 · Space Intro' },
        { id: `mk_${ts}_2`, time: 5.9, color: 'amber', label: '02 · Knallende Sonne' },
        { id: `mk_${ts}_3`, time: 12.4, color: 'cyan', label: '03 · Audio Visualizer' },
        { id: `mk_${ts}_4`, time: 19.0, color: 'emerald', label: '04 · Chroma Key' },
        { id: `mk_${ts}_5`, time: 24.4, color: 'rose', label: '05 · Supernova Finale' },
      ];

      // ---- ACT 6 (30.8s .. 34.2s): BLACK SCREEN TEASER + ACT 7 (34.2s .. 49.4s): KRASSES SEEHUNDE-EDIT ----
      if (blackScreen) {
        const cBlack = makeVideoClip(blackScreen, 'v1', 30.8, false);
        cBlack.trimEnd = Math.min(blackScreen.duration, 3.4);
        cBlack.transitionIn = 'fadeblack';
        cBlack.transitionDuration = 0.45;
        cBlack.volume = 0.7;
        allClips.push(cBlack);

        demoPopups.push({
          id: `pop_demo_${ts}_black`,
          trackId: 'v2',
          start: 31.15,
          end: 34.05,
          text: 'Und jetzt, ein Edit über Seehunde',
          template: 'chapter',
          xPct: 50,
          yPct: 50,
          fontSize: 30,
          animDuration: 0.45,
          animation: 'typewriter',
          theme: 'clean-white',
        });

        demoMarkers.push({ id: `mk_${ts}_6`, time: 30.8, color: 'zinc', label: '06 · Black Screen' });
      }

      if (seals) {
        // Riser SFX building out of the black screen straight into the 34.2s drop!
        const cSfxSealDrop = makeAudioClip(sfx, 'a2', 32.7);
        cSfxSealDrop.volume = 1.0;
        allClips.push(cSfxSealDrop);

        // Cut 1 (34.2s .. 36.2s): Fish Chomp Slow-Mo Impact Drop!
        const s1 = makeVideoClip(seals, 'v1', 34.2, false);
        s1.name = 'Seehund 01 · Fisch-Drop';
        s1.trimStart = 0.0;
        s1.trimEnd = 1.45;
        s1.speed = 0.72;
        s1.volume = 0.65;
        s1.transitionIn = 'fadewhite';
        s1.customTransitionId = 'ct_flash_glow';
        s1.transitionDuration = 0.45;
        s1.cropZoom = {
          enabled: true,
          cropLeft: 0,
          cropRight: 0,
          cropTop: 0,
          cropBottom: 0,
          cropSoftness: 0,
          cornerRadius: 0,
          dynamicZoomEnabled: true,
          dynamicZoomEasing: 'ease-out',
          startBox: { x: 0.02, y: 0.02, w: 0.96, h: 0.96 },
          endBox: { x: 0.14, y: 0.1, w: 0.72, h: 0.72 },
        };
        s1.appliedEffects = [
          { id: `afx_${ts}_s1a`, effectId: 'fx_anime_impact', name: 'Anime Impact Frame', intensity: 0.9, enabled: true },
          { id: `afx_${ts}_s1b`, effectId: 'fx_stardust_embers', name: 'Sternenstaub & Funken', intensity: 0.75, enabled: true },
        ];

        // Cut 2 (36.2s .. 38.6s): ICONIC BELLY SLAP HYPER-RAMP (1.55x Speed + Beat Pump + Spectrum!)
        const s2 = makeVideoClip(seals, 'v1', 36.2, false);
        s2.name = 'Seehund 02 · Bauchklatscher';
        s2.trimStart = 2.75;
        s2.trimEnd = 6.47;
        s2.speed = 1.55;
        s2.volume = 0.95;
        s2.transitionIn = 'zoomin';
        s2.customTransitionId = 'ct_zoom_punch';
        s2.transitionDuration = 0.32;
        s2.appliedEffects = [
          { id: `afx_${ts}_s2a`, effectId: 'fx_beat_pump', name: 'Beat-Drop Pump', intensity: 0.92, enabled: true },
          { id: `afx_${ts}_s2b`, effectId: 'fx_audio_spectrum', name: 'Neon Audio-Spektrum', intensity: 0.95, enabled: true },
        ];
        s2.keyframes = [
          { id: `kf_${ts}_s2_1`, time: 0, property: 'scale', value: 1.0, easing: 'ease-out' },
          { id: `kf_${ts}_s2_2`, time: 1.2, property: 'scale', value: 1.14, easing: 'ease-in-out' },
          { id: `kf_${ts}_s2_3`, time: 2.3, property: 'scale', value: 1.04, easing: 'ease-in-out' },
        ];

        // Cut 3 (38.6s .. 40.5s): "HI! BYE! YEAH!" High-Energy 1.95x Squad Montage
        const s3 = makeVideoClip(seals, 'v1', 38.6, false);
        s3.name = 'Seehund 03 · Hi Bye Yeah';
        s3.trimStart = 12.1;
        s3.trimEnd = 15.8;
        s3.speed = 1.95;
        s3.volume = 0.9;
        s3.transitionIn = 'smoothleft';
        s3.customTransitionId = 'ct_whip_left';
        s3.transitionDuration = 0.3;
        s3.appliedEffects = [
          { id: `afx_${ts}_s3a`, effectId: 'fx_neon_pulse', name: 'Neon Overdrive', intensity: 0.65, enabled: true },
          { id: `afx_${ts}_s3b`, effectId: 'fx_anamorphic_flare', name: 'Anamorpher Lens Flare', intensity: 0.78, enabled: true },
        ];
        s3.keyframes = [
          { id: `kf_${ts}_s3_1`, time: 0, property: 'rotation', value: -5, easing: 'ease-in-out' },
          { id: `kf_${ts}_s3_2`, time: 0.95, property: 'rotation', value: 5, easing: 'ease-in-out' },
          { id: `kf_${ts}_s3_3`, time: 1.85, property: 'rotation', value: 0, easing: 'ease-out' },
        ];

        // Cut 4 (40.5s .. 42.3s): THE LEGENDARY SEAL ROAR ("AAAAAH!") + PLASMA LIGHTNING!
        const s4 = makeVideoClip(seals, 'v1', 40.5, false);
        s4.name = 'Seehund 04 · Giga-Schrei';
        s4.trimStart = 18.85;
        s4.trimEnd = 20.65;
        s4.speed = 1.0;
        s4.volume = 1.05;
        s4.transitionIn = 'pixelize';
        s4.customTransitionId = 'ct_cyber_glitch';
        s4.transitionDuration = 0.28;
        s4.appliedEffects = [
          { id: `afx_${ts}_s4a`, effectId: 'fx_plasma_lightning', name: 'Plasma-Blitze', intensity: 0.95, enabled: true },
          { id: `afx_${ts}_s4b`, effectId: 'fx_anime_impact', name: 'Anime Impact Frame', intensity: 0.95, enabled: true },
        ];

        // Cut 5 (42.3s .. 44.2s): SIGMA STARE + RING ATTACK + KNALLENDE SONNE!
        const s5 = makeVideoClip(seals, 'v1', 42.3, false);
        s5.name = 'Seehund 05 · Sigma Stare';
        s5.trimStart = 21.0;
        s5.trimEnd = 23.3;
        s5.speed = 1.21;
        s5.volume = 0.85;
        s5.transitionIn = 'radial';
        s5.customTransitionId = 'ct_spin_blur';
        s5.transitionDuration = 0.34;
        s5.proGrade = {
          enabled: true,
          exposure: 0.12,
          temperature: 0.22,
          tint: 0.04,
          highlights: 0.25,
          shadows: -0.14,
          whites: 0.18,
          blacks: -0.12,
          vibrance: 0.36,
          lift: { r: -0.02, g: 0, b: 0.04, master: 0 },
          gamma: { r: 0.03, g: 0.01, b: -0.02, master: 0 },
          gain: { r: 0.08, g: 0.04, b: 0, master: 0.04 },
          curveBlack: 0.06,
          curveMid: 0.5,
          curveWhite: 0.95,
        };
        s5.appliedEffects = [
          { id: `afx_${ts}_s5a`, effectId: 'fx_solar_flare', name: 'Knallende Sonne', intensity: 0.92, enabled: true },
        ];
        s5.keyframes = [
          { id: `kf_${ts}_s5_1`, time: 0, property: 'scale', value: 1.0, easing: 'ease-out' },
          { id: `kf_${ts}_s5_2`, time: 1.8, property: 'scale', value: 1.22, easing: 'ease-in-out' },
        ];

        // Cut 6 (44.2s .. 46.5s): TONGUE-OUT RASPBERRY SLOW-MO + RADIAL AUDIO-HALO!
        const s6 = makeVideoClip(seals, 'v1', 44.2, false);
        s6.name = 'Seehund 06 · Zungen-Chill';
        s6.trimStart = 26.2;
        s6.trimEnd = 28.25;
        s6.speed = 0.89;
        s6.volume = 1.0;
        s6.transitionIn = 'fadewhite';
        s6.customTransitionId = 'ct_flash_glow';
        s6.transitionDuration = 0.34;
        s6.appliedEffects = [
          { id: `afx_${ts}_s6a`, effectId: 'fx_audio_radial', name: 'Radial Audio-Halo', intensity: 0.95, enabled: true },
          { id: `afx_${ts}_s6b`, effectId: 'fx_cinema_halation', name: 'Kino Halation', intensity: 0.65, enabled: true },
        ];

        // Cut 7 (46.5s .. 49.4s): SHOCKED BABY SEAL FINALE + SUPERNOVA + AUDIO SPEKTRUM!
        const s7 = makeVideoClip(seals, 'v1', 46.5, false);
        s7.name = 'Seehund 07 · Finale';
        s7.trimStart = 34.4;
        s7.trimEnd = Math.min(seals.duration, 38.9);
        s7.speed = 1.55;
        s7.volume = 0.72;
        s7.transitionIn = 'zoomin';
        s7.customTransitionId = 'ct_zoom_punch';
        s7.transitionDuration = 0.35;
        s7.appliedEffects = [
          { id: `afx_${ts}_s7a`, effectId: 'fx_supernova', name: 'Supernova Explosion', intensity: 0.88, enabled: true },
          { id: `afx_${ts}_s7b`, effectId: 'fx_audio_spectrum', name: 'Neon Audio-Spektrum', intensity: 0.95, enabled: true },
        ];

        // Bonus Belly-Slap Reaction PiP Overlay on Video 2!
        const sPip = makeVideoClip(seals, 'v2', 38.7, true);
        sPip.name = 'Seehund PiP · Slap-Cam';
        sPip.trimStart = 6.5;
        sPip.trimEnd = 10.6;
        sPip.speed = 1.35;
        sPip.muted = true;
        sPip.xPct = 82;
        sPip.yPct = 24;
        sPip.scale = 0.27;
        sPip.animIn = 'pop-bounce';
        sPip.animOut = 'zoom-out';
        sPip.animDuration = 0.35;
        sPip.cropZoom = {
          enabled: true,
          cropLeft: 0.16,
          cropRight: 0.16,
          cropTop: 0.02,
          cropBottom: 0.02,
          cropSoftness: 0.06,
          cornerRadius: 0.18,
          dynamicZoomEnabled: false,
          dynamicZoomEasing: 'ease-in-out',
          startBox: { x: 0, y: 0, w: 1, h: 1 },
          endBox: { x: 0, y: 0, w: 1, h: 1 },
        };

        allClips.push(s1, s2, s3, s4, s5, s6, s7, sPip);

        // Hard-Hitting Phonk Beat on Audio 1 synced to the 34.2s Seal Edit Drop!
        if (sealBeat) {
          const cSealBeat = makeAudioClip(sealBeat, 'a1', 34.2);
          cSealBeat.trimEnd = Math.min(sealBeat.duration, 15.2);
          cSealBeat.volume = 0.88;
          cSealBeat.fadeInSec = 0.08;
          cSealBeat.fadeOutSec = 1.2;
          cSealBeat.volumeKeyframes = [
            { id: `vkf_${ts}_sb1`, time: 0.0, volume: 0.95, mode: 'cut' },
            { id: `vkf_${ts}_sb2`, time: 6.1, volume: 0.52, mode: 'smooth' },
            { id: `vkf_${ts}_sb3`, time: 8.1, volume: 0.96, mode: 'cut' },
            { id: `vkf_${ts}_sb4`, time: 10.0, volume: 0.56, mode: 'smooth' },
            { id: `vkf_${ts}_sb5`, time: 12.3, volume: 1.05, mode: 'cut' },
          ];
          allClips.push(cSealBeat);
        }

        // Hype Seal Edit Pop-ups
        demoPopups.push(
          {
            id: `pop_demo_${ts}_seal1`,
            trackId: 'v2',
            start: 36.3,
            end: 38.5,
            text: 'BAUCHKLATSCHER-MODUS',
            subtitle: '1.55x Speed Ramp + Beat-Pump',
            template: 'badge',
            xPct: 50,
            yPct: 16,
            fontSize: 22,
            animDuration: 0.25,
            animation: 'bounce',
            theme: 'accent-red',
          },
          {
            id: `pop_demo_${ts}_seal2`,
            trackId: 'v2',
            start: 40.55,
            end: 42.2,
            text: 'GIGA-ROBBEN-SCHREI',
            subtitle: 'Plasma-Blitze + Impact Frame',
            template: 'callout',
            xPct: 50,
            yPct: 82,
            fontSize: 24,
            animDuration: 0.22,
            animation: 'pop',
            theme: 'neon-cyan',
          },
          {
            id: `pop_demo_${ts}_seal3`,
            trackId: 'v2',
            start: 44.3,
            end: 46.3,
            text: 'MAXIMALE CHILL-ROBBE',
            subtitle: 'Slow-Mo + Radial Audio-Halo',
            template: 'lower-third',
            xPct: 28,
            yPct: 82,
            fontSize: 22,
            animDuration: 0.3,
            animation: 'slide-right',
            theme: 'gold',
          },
          {
            id: `pop_demo_${ts}_seal4`,
            trackId: 'v2',
            start: 46.65,
            end: 49.25,
            text: '10/10 SEEHUNDE-EDIT',
            subtitle: 'GESCHNITTEN IN QUICK CUT STUDIO',
            template: 'chapter',
            xPct: 50,
            yPct: 24,
            fontSize: 28,
            animDuration: 0.35,
            animation: 'zoom-pulse',
            theme: 'sunset',
          }
        );

        demoSubs.push(
          { id: `sub_demo_${ts}_6`, start: 34.3, end: 38.5, text: 'BONUS-AKT · Beat-Sync Seehunde-Edit mit Speed-Ramps & Bauchklatscher-Drop!' },
          { id: `sub_demo_${ts}_7`, start: 40.5, end: 49.2, text: 'Plasma-Schrei, Sigma-Sonne, Zungen-Slow-Mo & Supernova-Robben-Finale!' }
        );

        demoMarkers.push({ id: `mk_${ts}_7`, time: 34.2, color: 'pink', label: '07 · SEEHUNDE EDIT' });
      }

      setProject({
        id: 'proj_epic_showcase',
        name: seals ? 'Quick Cut Epic Showcase + Seehunde Edit' : 'Quick Cut Epic Showcase',
        aspectRatio: '16:9',
        fitMode: 'cover',
        tracks: [
          { id: 'v1', name: 'Video 1 (Hauptspur)', kind: 'video', order: 0, muted: false, solo: false, locked: false, visible: true },
          { id: 'v2', name: 'Video 2 (Overlay & PiP)', kind: 'video', order: 1, muted: false, solo: false, locked: false, visible: true },
          { id: 'v3', name: 'Video 3 (Chroma & VFX)', kind: 'video', order: 2, muted: false, solo: false, locked: false, visible: true },
          { id: 'a1', name: 'Audio 1 (Musik & Phonk)', kind: 'audio', order: 0, muted: false, solo: false, locked: false, visible: true },
          { id: 'a2', name: 'Audio 2 (SFX & Drops)', kind: 'audio', order: 1, muted: false, solo: false, locked: false, visible: true },
        ],
        clips: allClips,
        subtitles: {
          enabled: true,
          style: 'box',
          fontSize: 20,
          items: demoSubs,
        },
        popups: demoPopups,
        media: assets,
        markers: demoMarkers,
      });

      setSelectedClipIds([cSolar.id]);
      setSelectedPopupId(null);
      seekTo(30.8);
      if (seals) {
        showToast('Epic Showcase + Seehunde-Edit (~49s · 7 Akte) erstellt — Leertaste zum Abspielen!');
      } else {
        showToast(
          'Epic Showcase erstellt — Seehunde-Edit fehlt (schnittstudio_export_aacc5cde.mp4 nicht vorhanden).',
          'info'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Fehler beim Demo-Projekt.', 'error');
    } finally {
      setIsGeneratingDemo(false);
    }
  }, [seekTo, showToast, snapshotHistory]);

  const splitAtPlayhead = useCallback(
    (explicitClipId?: string) => {
      const t = playheadRef.current;
      const targetIds = explicitClipId ? [explicitClipId] : selectedClipIds;

      const clip = projectRef.current.clips.find((c) => {
        if (targetIds.length > 0 && !targetIds.includes(c.id)) return false;
        const d = getClipDuration(c);
        return t > c.start + 0.12 && t < c.start + d - 0.12;
      });
      if (!clip) {
        showToast('Playhead auf einen Clip setzen, um zu schneiden.', 'info');
        return;
      }

      const speed = clip.speed || 1;
      const splitSourceTime = clip.trimStart + (t - clip.start) * speed;
      const secondId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      snapshotHistory();
      setProject((prev) => {
        const first: TimelineClip = { ...clip, trimEnd: Math.round(splitSourceTime * 100) / 100 };
        const second: TimelineClip = {
          ...clip,
          id: secondId,
          start: Math.round(t * 100) / 100,
          trimStart: Math.round(splitSourceTime * 100) / 100,
          ...(clip.kind === 'video' ? { transitionIn: 'none' as const } : {}),
        };
        return {
          ...prev,
          clips: prev.clips.flatMap((c) => (c.id === clip.id ? [first, second] : [c])),
        };
      });
      setSelectedClipIds([secondId]);
      setRenderVersion((v) => v + 1);
    },
    [selectedClipIds, showToast, snapshotHistory]
  );

  const detachAudio = useCallback(
    (clipId: string) => {
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === clipId && c.kind === 'video');
      if (!clip || clip.audioDetached) return;
      const asset = projectRef.current.media.find((m) => m.id === clip.mediaId);
      if (!asset?.hasAudio) return;

      const audioTrack = projectRef.current.tracks
        .filter((t) => t.kind === 'audio')
        .sort((a, b) => a.order - b.order)[0];
      if (!audioTrack) return;

      snapshotHistory();
      const extracted: AudioClip = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mediaId: clip.mediaId,
        trackId: audioTrack.id,
        name: `${clip.name} (Audio)`,
        kind: 'audio',
        start: clip.start,
        trimStart: clip.trimStart,
        trimEnd: clip.trimEnd,
        speed: clip.speed,
        volume: clip.volume,
        muted: clip.muted,
        fadeInSec: clip.fadeInSec,
        fadeOutSec: clip.fadeOutSec,
      };

      setProject((prev) => ({
        ...prev,
        clips: [
          ...prev.clips.map((c) =>
            c.id === clipId && c.kind === 'video' ? { ...c, audioDetached: true } : c
          ),
          extracted,
        ],
      }));
      setSelectedClipIds([extracted.id]);
      showToast('Audio auf eigene Spur getrennt.');
    },
    [showToast, snapshotHistory]
  );

  const handleUpdatePopupsBatch = useCallback(
    (updates: Array<{ id: string; patch: Partial<PopupItem> }>) => {
      if (updates.length === 0) return;
      const map = new Map(updates.map((u) => [u.id, u.patch]));
      setProject((prev) => ({
        ...prev,
        popups: prev.popups.map((p) => {
          const patch = map.get(p.id);
          return patch ? { ...p, ...patch } : p;
        }),
      }));
      setRenderVersion((v) => v + 1);
    },
    []
  );

  const handleUpdateSubtitlesBatch = useCallback(
    (updates: Array<{ id: string; patch: Partial<SubtitleItem> }>) => {
      if (updates.length === 0) return;
      const map = new Map(updates.map((u) => [u.id, u.patch]));
      setProject((prev) => ({
        ...prev,
        subtitles: {
          ...prev.subtitles,
          items: prev.subtitles.items.map((s) => {
            const patch = map.get(s.id);
            return patch ? { ...s, ...patch } : s;
          }),
        },
      }));
      setRenderVersion((v) => v + 1);
    },
    []
  );

  const duplicateSelected = useCallback(() => {
    const hasPop = selectedPopupIds.length > 0 || Boolean(selectedPopupId);
    const hasSub = selectedSubtitleIds.length > 0 || Boolean(selectedSubtitleId);
    if (selectedClipIds.length === 0 && !hasPop && !hasSub) return;
    snapshotHistory();
    const popIds = selectedPopupIds.length > 0 ? selectedPopupIds : selectedPopupId ? [selectedPopupId] : [];
    const subIds = selectedSubtitleIds.length > 0 ? selectedSubtitleIds : selectedSubtitleId ? [selectedSubtitleId] : [];
    const newClipIds: string[] = [];
    const newPopIds: string[] = [];
    const newSubIds: string[] = [];
    setProject((prev) => {
      const clipCopies: TimelineClip[] = [];
      for (const id of selectedClipIds) {
        const orig = prev.clips.find((c) => c.id === id);
        if (!orig) continue;
        const copyId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        newClipIds.push(copyId);
        clipCopies.push({
          ...orig,
          id: copyId,
          groupId: undefined,
          start: Math.round((orig.start + getClipDuration(orig) + 0.1) * 100) / 100,
        });
      }
      const popCopies: PopupItem[] = [];
      for (const id of popIds) {
        const orig = prev.popups.find((p) => p.id === id);
        if (!orig) continue;
        const dur = Math.max(0.3, orig.end - orig.start);
        const copyId = `pop_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        newPopIds.push(copyId);
        popCopies.push({
          ...orig,
          id: copyId,
          groupId: undefined,
          start: Math.round((orig.end + 0.1) * 100) / 100,
          end: Math.round((orig.end + 0.1 + dur) * 100) / 100,
        });
      }
      const subCopies: SubtitleItem[] = [];
      for (const id of subIds) {
        const orig = prev.subtitles.items.find((s) => s.id === id);
        if (!orig) continue;
        const dur = Math.max(0.3, orig.end - orig.start);
        const copyId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        newSubIds.push(copyId);
        subCopies.push({
          ...orig,
          id: copyId,
          groupId: undefined,
          start: Math.round((orig.end + 0.1) * 100) / 100,
          end: Math.round((orig.end + 0.1 + dur) * 100) / 100,
        });
      }
      return {
        ...prev,
        clips: [...prev.clips, ...clipCopies],
        popups: [...prev.popups, ...popCopies],
        subtitles: { ...prev.subtitles, items: [...prev.subtitles.items, ...subCopies] },
      };
    });
    handleUnifiedSelect({ clipIds: newClipIds, popupIds: newPopIds, subtitleIds: newSubIds });
    setRenderVersion((v) => v + 1);
  }, [handleUnifiedSelect, selectedClipIds, selectedPopupId, selectedPopupIds, selectedSubtitleId, selectedSubtitleIds, snapshotHistory]);

  const deleteSelected = useCallback(
    (explicitRipple?: boolean) => {
      const popIds = selectedPopupIds.length > 0 ? selectedPopupIds : selectedPopupId ? [selectedPopupId] : [];
      const subIds = selectedSubtitleIds.length > 0 ? selectedSubtitleIds : selectedSubtitleId ? [selectedSubtitleId] : [];
      if (selectedClipIds.length === 0 && popIds.length === 0 && subIds.length === 0) return;

      const doRipple = explicitRipple ?? rippleMode;
      snapshotHistory();
      const rmClips = new Set(selectedClipIds);
      const rmPops = new Set(popIds);
      const rmSubs = new Set(subIds);

      setProject((prev) => {
        let nextClips = prev.clips.filter((c) => !rmClips.has(c.id));
        if (doRipple && rmClips.size > 0) {
          // Close gaps left by deleted clips per track
          const removedByTrack = new Map<string, Array<{ start: number; dur: number }>>();
          for (const c of prev.clips) {
            if (!rmClips.has(c.id)) continue;
            const list = removedByTrack.get(c.trackId) ?? [];
            list.push({ start: c.start, dur: getClipDuration(c) });
            removedByTrack.set(c.trackId, list);
          }
          nextClips = nextClips.map((c) => {
            const gaps = removedByTrack.get(c.trackId);
            if (!gaps) return c;
            const shift = gaps
              .filter((g) => g.start < c.start)
              .reduce((acc, g) => acc + g.dur, 0);
            if (shift <= 0) return c;
            return { ...c, start: Math.max(0, Math.round((c.start - shift) * 100) / 100) };
          });
        }
        return {
          ...prev,
          clips: nextClips,
          popups: prev.popups.filter((p) => !rmPops.has(p.id)),
          subtitles: {
            ...prev.subtitles,
            items: prev.subtitles.items.filter((s) => !rmSubs.has(s.id)),
          },
        };
      });
      setSelectedClipIds([]);
      setSelectedPopupIds([]);
      setSelectedSubtitleIds([]);
      setSelectedPopupId(null);
      setSelectedSubtitleId(null);
      setRenderVersion((v) => v + 1);
      if (doRipple && rmClips.size > 0) {
        showToast('Ripple gelöscht – Lücke geschlossen.');
      }
    },
    [rippleMode, selectedClipIds, selectedPopupId, selectedPopupIds, selectedSubtitleId, selectedSubtitleIds, showToast, snapshotHistory]
  );

  const handleGroupSelected = useCallback(() => {
    const popIds = selectedPopupIds.length > 0 ? selectedPopupIds : selectedPopupId ? [selectedPopupId] : [];
    const subIds = selectedSubtitleIds.length > 0 ? selectedSubtitleIds : selectedSubtitleId ? [selectedSubtitleId] : [];
    const total = selectedClipIds.length + popIds.length + subIds.length;
    if (total < 2) {
      showToast('Mindestens 2 Elemente auswählen zum Gruppieren.', 'info');
      return;
    }
    const gid = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cSet = new Set(selectedClipIds);
    const pSet = new Set(popIds);
    const sSet = new Set(subIds);
    snapshotHistory();
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (cSet.has(c.id) ? { ...c, groupId: gid } : c)),
      popups: prev.popups.map((p) => (pSet.has(p.id) ? { ...p, groupId: gid } : p)),
      subtitles: {
        ...prev.subtitles,
        items: prev.subtitles.items.map((s) => (sSet.has(s.id) ? { ...s, groupId: gid } : s)),
      },
    }));
    showToast(`${total} Elemente gruppiert.`);
  }, [selectedClipIds, selectedPopupId, selectedPopupIds, selectedSubtitleId, selectedSubtitleIds, showToast, snapshotHistory]);

  const handleUngroupSelected = useCallback(() => {
    const popIds = selectedPopupIds.length > 0 ? selectedPopupIds : selectedPopupId ? [selectedPopupId] : [];
    const subIds = selectedSubtitleIds.length > 0 ? selectedSubtitleIds : selectedSubtitleId ? [selectedSubtitleId] : [];
    const cSet = new Set(selectedClipIds);
    const pSet = new Set(popIds);
    const sSet = new Set(subIds);
    const gids = new Set<string>();
    const proj = projectRef.current;
    proj.clips.forEach((c) => { if (cSet.has(c.id) && c.groupId) gids.add(c.groupId); });
    proj.popups.forEach((p) => { if (pSet.has(p.id) && p.groupId) gids.add(p.groupId); });
    proj.subtitles.items.forEach((s) => { if (sSet.has(s.id) && s.groupId) gids.add(s.groupId); });
    if (gids.size === 0) return;
    snapshotHistory();
    setProject((prev) => ({
      ...prev,
      clips: prev.clips.map((c) => (c.groupId && gids.has(c.groupId) ? { ...c, groupId: undefined } : c)),
      popups: prev.popups.map((p) => (p.groupId && gids.has(p.groupId) ? { ...p, groupId: undefined } : p)),
      subtitles: {
        ...prev.subtitles,
        items: prev.subtitles.items.map((s) => (s.groupId && gids.has(s.groupId) ? { ...s, groupId: undefined } : s)),
      },
    }));
    showToast('Gruppe gelöst.');
  }, [selectedClipIds, selectedPopupId, selectedPopupIds, selectedSubtitleId, selectedSubtitleIds, showToast, snapshotHistory]);

  const handleSetInOut = useCallback(
    (action: 'in' | 'out' | 'clear') => {
      const t = Math.round(playheadRef.current * 100) / 100;
      if (action === 'clear') {
        setProject((prev) => ({ ...prev, inPoint: undefined, outPoint: undefined }));
        showToast('In/Out-Bereich entfernt.');
        return;
      }
      if (action === 'in') {
        setProject((prev) => ({
          ...prev,
          inPoint: t,
          outPoint: prev.outPoint != null && prev.outPoint <= t ? undefined : prev.outPoint,
        }));
        showToast(`In-Punkt bei ${formatTimecode(t)} gesetzt.`);
      } else {
        setProject((prev) => ({
          ...prev,
          outPoint: t,
          inPoint: prev.inPoint != null && prev.inPoint >= t ? undefined : prev.inPoint,
        }));
        showToast(`Out-Punkt bei ${formatTimecode(t)} gesetzt.`);
      }
    },
    [showToast]
  );

  const handleCheckAvailability = useCallback(async (opts?: { silentIfOk?: boolean; mediaOverride?: MediaAsset[] }) => {
    const mediaList = opts?.mediaOverride ?? projectRef.current.media;
    if (mediaList.length === 0) return;
    setIsCheckingAvailability(true);
    try {
      const sourcePaths: Record<string, string> = {};
      for (const m of mediaList) {
        if (m.serverFile && m.sourcePath) {
          sourcePaths[m.serverFile] = m.sourcePath;
        }
      }
      const res = await fetch('/api/media/check-availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          serverFiles: mediaList.map((m) => m.serverFile).filter(Boolean),
          sourcePaths,
        }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { status?: Record<string, boolean> };
      const statusMap = data.status ?? {};
      let missingCount = 0;
      setProject((prev) => ({
        ...prev,
        media: prev.media.map((m) => {
          const isMissing = Boolean(m.serverFile && statusMap[m.serverFile] === false);
          if (isMissing) missingCount++;
          return { ...m, offline: isMissing };
        }),
      }));
      if (missingCount > 0) {
        showToast(`${missingCount} Mediendatei(en) fehlen – bitte neu verknüpfen.`, 'error');
      } else if (!opts?.silentIfOk) {
        showToast('Alle Mediendateien sind verfügbar.');
      }
    } catch {
      // silent
    } finally {
      setIsCheckingAvailability(false);
    }
  }, [showToast]);

  const handleRelinkMedia = useCallback(
    async (asset: MediaAsset, file: File) => {
      setRelinkingMediaId(asset.id);
      try {
        showToast(`Verknüpfe „${asset.name}“ neu…`);
        const uploaded = await uploadFileInChunks(file, () => {});
        setProject((prev) => ({
          ...prev,
          media: prev.media.map((m) =>
            m.id === asset.id
              ? {
                  ...m,
                  name: uploaded.name || m.name,
                  url: uploaded.url,
                  serverFile: uploaded.serverFile,
                  thumbnailUrl: uploaded.thumbnailUrl ?? m.thumbnailUrl,
                  width: uploaded.width || m.width,
                  height: uploaded.height || m.height,
                  duration: uploaded.duration || m.duration,
                  size: uploaded.size || m.size,
                  hasAudio: uploaded.hasAudio,
                  offline: false,
                  isLinked: false,
                  sourcePath: undefined,
                }
              : m
          ),
        }));
        setRenderVersion((v) => v + 1);
        showToast(`„${asset.name}“ erfolgreich neu verknüpft.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Neuverknüpfung fehlgeschlagen.', 'error');
      } finally {
        setRelinkingMediaId(null);
      }
    },
    [showToast]
  );

  const handleAddAdjustmentLayer = useCallback(() => {
    snapshotHistory();
    const start = Math.round(playheadRef.current * 100) / 100;
    const videoTracks = projectRef.current.tracks
      .filter((t) => t.kind === 'video')
      .sort((a, b) => b.order - a.order);
    const targetTrack = videoTracks.find((t) => !t.locked) ?? videoTracks[0];
    if (!targetTrack) return;
    const adj: VideoClip = {
      id: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mediaId: '',
      trackId: targetTrack.id,
      name: 'Einstellungsebene',
      kind: 'video',
      isAdjustmentLayer: true,
      start,
      trimStart: 0,
      trimEnd: 5,
      speed: 1,
      volume: 0,
      muted: true,
      fadeInSec: 0,
      fadeOutSec: 0,
      xPct: 50,
      yPct: 50,
      scale: 1,
      rotation: 0,
      opacity: 1,
      transitionIn: 'none',
      transitionDuration: 0.5,
      animIn: 'none',
      animOut: 'none',
      animDuration: 0.4,
      colorPreset: 'none',
      brightness: 0,
      contrast: 1,
      saturation: 1,
      sharpness: 0,
      vignette: 0,
      blur: 0,
      hue: 0,
      sepia: 0,
      flipH: false,
      flipV: false,
      invert: false,
    };
    setProject((prev) => ({ ...prev, clips: [...prev.clips, adj] }));
    handleUnifiedSelect({ clipIds: [adj.id], popupIds: [], subtitleIds: [] });
    setInspectorTab('color');
    setRenderVersion((v) => v + 1);
    showToast('Einstellungsebene eingefügt – Farbe & LUTs gelten für alle Spuren darunter.');
  }, [handleUnifiedSelect, showToast, snapshotHistory]);

  const handleUploadLut = useCallback(
    async (file: File) => {
      try {
        const content = await file.text();
        const res = await fetch('/api/luts/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: file.name, content }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'LUT-Import fehlgeschlagen.');
        const lut = data.lut as LutRef;
        setLuts((prev) => [lut, ...prev.filter((l) => l.serverFile !== lut.serverFile)]);
        setProject((prev) => ({
          ...prev,
          luts: [lut, ...(prev.luts ?? []).filter((l) => l.serverFile !== lut.serverFile)],
        }));
        const cid = selectedClipIds[0];
        if (cid) {
          updateClip(cid, { lut: { ...lut, intensity: 1 } } as Partial<TimelineClip>, true);
        }
        showToast(`3D LUT „${lut.name}“ importiert.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'LUT-Import fehlgeschlagen.', 'error');
      }
    },
    [selectedClipIds, showToast, updateClip]
  );

  const handleSaveKeyframePrefab = useCallback(
    async (clipId: string, name: string): Promise<boolean> => {
      const cleanName = name.trim();
      if (!cleanName) {
        showToast('Bitte gib einen Namen für das Prefab ein.', 'error');
        return false;
      }
      const clip = projectRef.current.clips.find(
        (c): c is VideoClip => c.id === clipId && c.kind === 'video'
      );
      if (!clip || (clip.keyframes?.length ?? 0) === 0) {
        showToast('Dieser Clip hat noch keine Keyframes zum Speichern.', 'error');
        return false;
      }
      try {
        const payload = buildKeyframePrefabPayload(clip, cleanName);
        const created = await createKeyframePrefabApi(payload);
        setKeyframePrefabs((prev) => {
          const next = [created, ...prev.filter((p) => p.id !== created.id)];
          saveCachedKeyframePrefabs(next);
          return next;
        });
        showToast(`Keyframe-Prefab „${created.name}“ gespeichert.`);
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Keyframe-Prefab konnte nicht gespeichert werden.',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const handleApplyKeyframePrefab = useCallback(
    (prefab: KeyframePrefab, mode: KeyframePrefabApplyMode) => {
      const targetSet = new Set(selectedClipIds);
      const targets = projectRef.current.clips.filter(
        (c): c is VideoClip => c.kind === 'video' && targetSet.has(c.id)
      );
      if (targets.length === 0) {
        showToast('Bitte wähle zuerst mindestens einen Video- oder Bild-Clip aus.', 'error');
        return;
      }
      snapshotHistory();
      setProject((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.kind !== 'video' || !targetSet.has(c.id)) return c;
          return {
            ...c,
            keyframes: applyKeyframePrefabToClip(c, prefab, mode),
          };
        }),
      }));
      setRenderVersion((v) => v + 1);
      showToast(
        targets.length === 1
          ? `Prefab „${prefab.name}“ angewendet.`
          : `Prefab „${prefab.name}“ auf ${targets.length} Clips angewendet.`
      );
    },
    [selectedClipIds, showToast, snapshotHistory]
  );

  const handleRenameKeyframePrefab = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      const cleanName = name.trim();
      if (!cleanName) return false;
      try {
        const updated = await renameKeyframePrefabApi(id, cleanName);
        setKeyframePrefabs((prev) => {
          const next = prev.map((p) => (p.id === id ? updated : p));
          saveCachedKeyframePrefabs(next);
          return next;
        });
        return true;
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Prefab konnte nicht umbenannt werden.',
          'error'
        );
        return false;
      }
    },
    [showToast]
  );

  const handleDeleteKeyframePrefab = useCallback(
    async (id: string): Promise<void> => {
      const target = keyframePrefabs.find((p) => p.id === id);
      try {
        await deleteKeyframePrefabApi(id);
        setKeyframePrefabs((prev) => {
          const next = prev.filter((p) => p.id !== id);
          saveCachedKeyframePrefabs(next);
          return next;
        });
        if (target) showToast(`Prefab „${target.name}“ gelöscht.`);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Prefab konnte nicht gelöscht werden.',
          'error'
        );
      }
    },
    [keyframePrefabs, showToast]
  );

  const handleFreezeFrame = useCallback(
    async (clipId: string) => {
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === clipId && c.kind === 'video');
      if (!clip || clip.isAdjustmentLayer) return;
      const asset = projectRef.current.media.find((m) => m.id === clip.mediaId);
      if (!asset?.serverFile) return;
      const relT = Math.max(0, Math.min(getClipDuration(clip), playheadRef.current - clip.start));
      const sourceTime = clip.trimStart + relT * (clip.speed || 1);
      setProBusy(true);
      setProTask({
        kind: 'freeze',
        clipId: clip.id,
        label: `Standbild wird aus „${clip.name}“ erstellt…`,
        startedAt: Date.now(),
      });
      try {
        const res = await fetch('/api/media/freeze-frame', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serverFile: asset.serverFile, timeSec: sourceTime, name: `${clip.name} (Standbild)` }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Standbild fehlgeschlagen.');
        const newAsset = (data.asset ?? data) as MediaAsset;
        snapshotHistory();
        const freezeClip = makeVideoClip(newAsset, clip.trackId, playheadRef.current, false);
        freezeClip.isFreezeFrame = true;
        freezeClip.trimEnd = 3;
        freezeClip.xPct = clip.xPct;
        freezeClip.yPct = clip.yPct;
        freezeClip.scale = clip.scale;
        freezeClip.rotation = clip.rotation;
        setProject((prev) => ({
          ...prev,
          media: [...prev.media, newAsset],
          clips: [...prev.clips, freezeClip],
        }));
        handleUnifiedSelect({ clipIds: [freezeClip.id], popupIds: [], subtitleIds: [] });
        setRenderVersion((v) => v + 1);
        showToast('Standbild (3s) am Playhead eingefügt.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Standbild fehlgeschlagen.', 'error');
      } finally {
        setProBusy(false);
        setProTask(null);
      }
    },
    [handleUnifiedSelect, showToast, snapshotHistory]
  );

  const handleReverseClip = useCallback(
    async (clipId: string) => {
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === clipId && c.kind === 'video');
      if (!clip || clip.isAdjustmentLayer) return;
      const asset = projectRef.current.media.find((m) => m.id === clip.mediaId);
      if (!asset?.serverFile) return;
      setProBusy(true);
      setProTask({
        kind: 'reverse',
        clipId: clip.id,
        label: `Rückwärts-Video wird für „${clip.name}“ berechnet…`,
        startedAt: Date.now(),
      });
      try {
        const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/reverse`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            trimStart: clip.trimStart,
            trimEnd: clip.trimEnd,
            name: clip.name,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Reverse fehlgeschlagen.');
        const newAsset = (data.asset ?? data) as MediaAsset;
        snapshotHistory();
        setProject((prev) => ({
          ...prev,
          media: [...prev.media, newAsset],
          clips: prev.clips.map((c) =>
            c.id === clip.id
              ? ({
                  ...c,
                  mediaId: newAsset.id,
                  trimStart: 0,
                  trimEnd: Math.max(0.2, newAsset.duration),
                  isReversed: true,
                } as VideoClip)
              : c
          ),
        }));
        setRenderVersion((v) => v + 1);
        showToast('Clip wird jetzt rückwärts abgespielt.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Reverse fehlgeschlagen.', 'error');
      } finally {
        setProBusy(false);
        setProTask(null);
      }
    },
    [showToast, snapshotHistory]
  );

  const handleStabilizeClip = useCallback(
    async (clipId: string) => {
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === clipId && c.kind === 'video');
      if (!clip || clip.isAdjustmentLayer) return;
      const asset = projectRef.current.media.find((m) => m.id === clip.mediaId);
      if (!asset?.serverFile) return;
      setProBusy(true);
      setProTask({
        kind: 'stabilize',
        clipId: clip.id,
        label: `Video „${clip.name}“ wird stabilisiert…`,
        startedAt: Date.now(),
      });
      try {
        const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/stabilize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ smoothing: 18, name: clip.name }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Stabilisierung fehlgeschlagen.');
        const newAsset = (data.asset ?? data) as MediaAsset;
        snapshotHistory();
        setProject((prev) => ({
          ...prev,
          media: [...prev.media, newAsset],
          clips: prev.clips.map((c) =>
            c.id === clip.id
              ? ({ ...c, mediaId: newAsset.id, stabilizedFrom: asset.id } as VideoClip)
              : c
          ),
        }));
        setRenderVersion((v) => v + 1);
        showToast('Video erfolgreich stabilisiert.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Stabilisierung fehlgeschlagen.', 'error');
      } finally {
        setProBusy(false);
        setProTask(null);
      }
    },
    [showToast, snapshotHistory]
  );

  const handleApplyAutoCut = useCallback(
    (result: { clips: TimelineClip[]; markers?: TimelineMarker[]; summary: string }) => {
      snapshotHistory();
      setProject((prev) => ({
        ...prev,
        clips: result.clips,
        markers: result.markers ?? prev.markers,
      }));
      setRenderVersion((v) => v + 1);
      showToast(result.summary);
    },
    [showToast, snapshotHistory]
  );

  const applyWorkspacePreset = useCallback((preset: WorkspacePreset) => {
    setWorkspace(preset);
    if (studioMode !== 'cut') setStudioMode('cut');
    if (preset === 'edit') {
      setSettings((prev) => ({ ...prev, layout: { ...prev.layout, showMedia: true, showInspector: true, showTimeline: true } }));
      setInspectorTab('clip');
    } else if (preset === 'color') {
      setSettings((prev) => ({ ...prev, layout: { ...prev.layout, showMedia: false, showInspector: true, showTimeline: true } }));
      setInspectorTab('color');
    } else if (preset === 'audio') {
      setSettings((prev) => ({ ...prev, layout: { ...prev.layout, showMedia: false, showInspector: true, showTimeline: true } }));
      setInspectorTab('audio');
      setMixerOpen(true);
    } else if (preset === 'effects') {
      setSettings((prev) => ({ ...prev, layout: { ...prev.layout, showMedia: true, showInspector: true, showTimeline: true } }));
      setInspectorTab('fx');
    }
  }, [studioMode]);

  const toggleFade = useCallback(
    (clipId: string) => {
      const c = projectRef.current.clips.find((x) => x.id === clipId);
      if (!c) return;
      const enable = c.fadeInSec <= 0.01 && c.fadeOutSec <= 0.01;
      updateClip(clipId, { fadeInSec: enable ? 0.6 : 0, fadeOutSec: enable ? 0.6 : 0 }, true);
    },
    [updateClip]
  );

  const resetTransform = useCallback(
    (clipId: string) => {
      updateClip(clipId, { xPct: 50, yPct: 50, scale: 1, rotation: 0, opacity: 1 }, true);
    },
    [updateClip]
  );

  // Subtitles & Pop-ups helpers
  const addSubtitleItem = useCallback((styleOverride?: SubtitleStyleId, startOverride?: number) => {
    snapshotHistory();
    const start = Math.round((startOverride !== undefined ? startOverride : playheadRef.current) * 100) / 100;
    const item: SubtitleItem = {
      id: `sub_${Date.now()}`,
      start,
      end: Math.round((start + 3) * 100) / 100,
      text: 'Neuer Untertitel',
    };
    setProject((prev) => ({
      ...prev,
      subtitles: {
        ...prev.subtitles,
        enabled: true,
        showTrack: true,
        ...(styleOverride ? { style: styleOverride } : {}),
        items: [...prev.subtitles.items, item],
      },
    }));
    setSelectedClipIds([]);
    setSelectedPopupId(null);
    setSelectedSubtitleId(item.id);
    setInspectorTab('subtitles');
    if (startOverride !== undefined) seekTo(start + 0.15);
    setRenderVersion((v) => v + 1);
  }, [seekTo, snapshotHistory]);

  const addPopup = useCallback(
    (template?: PopupTemplateDef, startOverride?: number, targetTrackId?: string) => {
      snapshotHistory();
      const start = Math.round((startOverride !== undefined ? startOverride : playheadRef.current) * 100) / 100;
      const videoTracks = projectRef.current.tracks
        .filter((t) => t.kind === 'video')
        .sort((a, b) => b.order - a.order);
      const requestedTrack = targetTrackId
        ? videoTracks.find((t) => t.id === targetTrackId && !t.locked)
        : undefined;
      const resolvedTrack =
        requestedTrack ?? videoTracks.find((t) => !t.locked) ?? videoTracks[0];

      const item: PopupItem = template
        ? {
            id: `pop_${Date.now()}`,
            trackId: resolvedTrack?.id,
            start,
            end: Math.round((start + template.duration) * 100) / 100,
            text: template.defaultText,
            subtitle: template.defaultSubtitle,
            template: template.id,
            accentColor: template.accentColor,
            xPct: template.xPct,
            yPct: template.yPct,
            fontSize: template.fontSize,
            animDuration: 0.4,
            animation: template.animation,
            theme: template.theme,
          }
        : {
            id: `pop_${Date.now()}`,
            trackId: resolvedTrack?.id,
            start,
            end: Math.round((start + 3.5) * 100) / 100,
            text: 'Hinweis',
            template: 'badge',
            xPct: 50,
            yPct: 78,
            fontSize: 24,
            animDuration: 0.4,
            animation: 'pop',
            theme: 'inverted',
          };
      setProject((prev) => ({ ...prev, popups: [...prev.popups, item] }));
      setSelectedClipIds([]);
      setSelectedSubtitleId(null);
      setSelectedPopupId(item.id);
      setInspectorTab('popups');
      if (startOverride !== undefined) seekTo(start + 0.15);
      setRenderVersion((v) => v + 1);
      return resolvedTrack;
    },
    [seekTo, snapshotHistory]
  );

  const handleDropTemplateOnTimeline = useCallback(
    (payload: TemplateDragPayload, ctx: { trackId?: string; clipId?: string; time: number }) => {
      if (payload.kind === 'popup') {
        const tpl = POPUP_TEMPLATES.find((p) => p.id === payload.id);
        const placedTrack = addPopup(tpl, ctx.time, ctx.trackId);
        showToast(
          `Pop-up „${tpl?.label ?? payload.label}“ auf „${placedTrack?.name ?? 'Videospur'}“ bei ${formatTimecode(ctx.time)} eingefügt.`
        );
        return;
      }

      if (payload.kind === 'subtitle') {
        addSubtitleItem(payload.id as SubtitleStyleId, ctx.time);
        showToast(`Untertitel (${payload.label}) bei ${formatTimecode(ctx.time)} eingefügt.`);
        return;
      }

      const targetClipId = ctx.clipId ?? selectedClipIds[0];
      const clip = targetClipId
        ? projectRef.current.clips.find((c) => c.id === targetClipId)
        : undefined;
      if (!clip) {
        showToast('Ziehe diese Vorlage direkt auf einen passenden Clip.', 'info');
        return;
      }

      if (payload.kind === 'color') {
        if (clip.kind !== 'video') {
          showToast('Farbfilter können nur auf Video-Clips angewendet werden.', 'info');
          return;
        }
        const preset = COLOR_PRESETS.find((p) => p.id === payload.id);
        if (!preset) return;
        updateClip(
          clip.id,
          {
            colorPreset: preset.id,
            brightness: preset.brightness,
            contrast: preset.contrast,
            saturation: preset.saturation,
            sharpness: preset.sharpness,
            vignette: preset.vignette,
            sepia: preset.sepia ?? 0,
            hue: preset.hue ?? 0,
            blur: preset.blur ?? 0,
          },
          true
        );
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('color');
        showToast(`Farbfilter „${preset.label}“ angewendet.`);
        return;
      }

      if (payload.kind === 'transition') {
        if (clip.kind !== 'video') {
          showToast('Übergänge können nur auf Video-Clips angewendet werden.', 'info');
          return;
        }
        updateClip(clip.id, { transitionIn: payload.id as TransitionType }, true);
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('fx');
        showToast(`Übergang „${payload.label}“ angewendet.`);
        return;
      }

      if (payload.kind === 'anim') {
        if (clip.kind !== 'video') {
          showToast('Animationen können nur auf Video-Clips angewendet werden.', 'info');
          return;
        }
        const anim = CLIP_ANIMATIONS.find((a) => a.id === payload.id);
        if (!anim) return;
        updateClip(clip.id, { animIn: anim.id as ClipAnimationType }, true);
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('fx');
        showToast(`Animation „${anim.label}“ angewendet.`);
        return;
      }

      if (payload.kind === 'effect') {
        if (clip.kind !== 'video') {
          showToast('Effekte können nur auf Video-Clips angewendet werden.', 'info');
          return;
        }
        const def = allEffects.find((e) => e.id === payload.id);
        if (!def) return;
        const existing = clip.appliedEffects ?? [];
        const nextInst = {
          id: `afi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          effectId: def.id,
          name: def.name,
          enabled: true,
          intensity: 1,
        };
        updateClip(clip.id, { appliedEffects: [...existing, nextInst] }, true);
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('fx');
        showToast(`Effekt „${def.name}“ angewendet.`);
        return;
      }

      if (payload.kind === 'custom-transition') {
        if (clip.kind !== 'video') {
          showToast('Übergänge können nur auf Video-Clips angewendet werden.', 'info');
          return;
        }
        const def = allTransitions.find((t) => t.id === payload.id);
        if (!def) return;
        updateClip(
          clip.id,
          {
            customTransitionId: def.id,
            transitionIn: 'fade',
            transitionDuration: def.duration || 0.6,
          },
          true
        );
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('fx');
        showToast(`Übergang „${def.name}“ angewendet.`);
        return;
      }

      if (payload.kind === 'audiofx') {
        const preset = AUDIO_FX_PRESETS.find((p) => p.id === payload.id);
        if (!preset) return;
        updateClip(
          clip.id,
          { audioFx: { ...DEFAULT_AUDIO_FX, ...preset.fx, preset: preset.id } },
          true
        );
        setSelectedClipIds([clip.id]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setInspectorTab('audio');
        showToast(`Audio-Preset „${preset.label}“ angewendet.`);
      }
    },
    [addPopup, addSubtitleItem, allEffects, allTransitions, selectedClipIds, showToast, updateClip]
  );

  const handleAddMarker = useCallback(
    (time: number, color: TimelineMarkerColor, label: string) => {
      snapshotHistory();
      const marker: TimelineMarker = {
        id: `mk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        time: Math.max(0, Math.round(time * 100) / 100),
        color,
        label: label.trim() || 'Markierung',
      };
      setProject((prev) => ({
        ...prev,
        markers: [...(prev.markers ?? []), marker],
      }));
      showToast(`Markierung „${marker.label}“ bei ${formatTimecode(marker.time)} gesetzt.`);
    },
    [showToast, snapshotHistory]
  );

  const handleUpdateMarker = useCallback((id: string, patch: Partial<TimelineMarker>) => {
    setProject((prev) => ({
      ...prev,
      markers: (prev.markers ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }));
  }, []);

  const handleDeleteMarker = useCallback(
    (id: string) => {
      snapshotHistory();
      setProject((prev) => ({
        ...prev,
        markers: (prev.markers ?? []).filter((m) => m.id !== id),
      }));
    },
    [snapshotHistory]
  );

  const handleCaptureScreenshot = useCallback(async () => {
    if (capturingScreenshot) return;
    if (!previewRef.current) return;
    const shot = previewRef.current.captureScreenshot();
    if (!shot) {
      showToast('Kein Vorschaubild verfügbar.', 'error');
      return;
    }
    setCapturingScreenshot(true);
    try {
      const res = await fetch('/api/media/screenshot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: shot.dataUrl,
          width: shot.width,
          height: shot.height,
          name: `Screenshot_${formatTimecode(playheadRef.current).replace(/[:.]/g, '-')}.png`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const rawAsset = (data?.asset ?? data) as MediaAsset | undefined;
      if (!res.ok || !rawAsset?.id || !rawAsset?.url) {
        throw new Error(data?.error || 'Screenshot konnte nicht gespeichert werden.');
      }
      const asset = rawAsset;
      const insertAt = Math.round(playheadRef.current * 100) / 100;
      snapshotHistory();
      setProject((prev) => {
        const videoTracks = prev.tracks
          .filter((t) => t.kind === 'video')
          .sort((a, b) => a.order - b.order);
        const overlayTrack = videoTracks.find((t) => t.order > 0 && !t.locked) ?? videoTracks[0];
        if (!overlayTrack) {
          return { ...prev, media: [...prev.media, asset] };
        }
        const stillClip = makeVideoClip(asset, overlayTrack.id, insertAt, false);
        stillClip.trimEnd = 4;
        return {
          ...prev,
          media: [...prev.media, asset],
          clips: [...prev.clips, stillClip],
        };
      });
      setRenderVersion((v) => v + 1);
      showToast(`Screenshot (${shot.width}×${shot.height}) als Clip eingefügt.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Screenshot fehlgeschlagen.', 'error');
    } finally {
      setCapturingScreenshot(false);
    }
  }, [capturingScreenshot, showToast, snapshotHistory]);

  const handleSaveCustomEffect = useCallback(
    (def: CustomEffectDef) => {
      setUserEffects((prev) => {
        const idx = prev.findIndex((e) => e.id === def.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...def, isBuiltIn: false };
          return next;
        }
        return [{ ...def, isBuiltIn: false }, ...prev];
      });
      setRenderVersion((v) => v + 1);
    },
    []
  );

  const handleDeleteCustomEffect = useCallback((id: string) => {
    setUserEffects((prev) => prev.filter((e) => e.id !== id));
    setRenderVersion((v) => v + 1);
  }, []);

  const handleSaveCustomTransition = useCallback((def: CustomTransitionDef) => {
    setUserTransitions((prev) => {
      const idx = prev.findIndex((t) => t.id === def.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...def, isBuiltIn: false };
        return next;
      }
      return [{ ...def, isBuiltIn: false }, ...prev];
    });
    setRenderVersion((v) => v + 1);
  }, []);

  const handleDeleteCustomTransition = useCallback((id: string) => {
    setUserTransitions((prev) => prev.filter((t) => t.id !== id));
    setRenderVersion((v) => v + 1);
  }, []);

  const handleApplyEffectFromCreator = useCallback(
    (def: CustomEffectDef) => {
      const selId = selectedClipIds[0];
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === selId && c.kind === 'video');
      if (!clip) {
        showToast('Bitte zuerst einen Video-Clip im Schnittbereich auswählen.', 'info');
        return;
      }
      handleSaveCustomEffect(def);
      const nextInst = {
        id: `afi_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        effectId: def.id,
        name: def.name,
        enabled: true,
        intensity: 1,
      };
      updateClip(clip.id, { appliedEffects: [...(clip.appliedEffects ?? []), nextInst] }, true);
      showToast(`Effekt „${def.name}“ auf „${clip.name}“ angewendet.`);
      switchStudioMode('cut');
      setInspectorTab('fx');
    },
    [handleSaveCustomEffect, selectedClipIds, showToast, switchStudioMode, updateClip]
  );

  const handleApplyTransitionFromCreator = useCallback(
    (def: CustomTransitionDef) => {
      const selId = selectedClipIds[0];
      const clip = projectRef.current.clips.find((c): c is VideoClip => c.id === selId && c.kind === 'video');
      if (!clip) {
        showToast('Bitte zuerst einen Video-Clip im Schnittbereich auswählen.', 'info');
        return;
      }
      handleSaveCustomTransition(def);
      updateClip(
        clip.id,
        {
          customTransitionId: def.id,
          transitionIn: 'fade',
          transitionDuration: def.duration || 0.6,
        },
        true
      );
      showToast(`Übergang „${def.name}“ auf „${clip.name}“ angewendet.`);
      switchStudioMode('cut');
      setInspectorTab('fx');
    },
    [handleSaveCustomTransition, selectedClipIds, showToast, switchStudioMode, updateClip]
  );

  const handleQuickApplyTemplate = useCallback(
    (payload: Omit<TemplateDragPayload, 'type'>) => {
      handleDropTemplateOnTimeline({ type: 'template', ...payload }, { time: playheadRef.current });
    },
    [handleDropTemplateOnTimeline]
  );

  // Re-attach existing server-side All-I proxies after loading any project
  const reconcileProxies = useCallback(
    async (loadedProject: ProjectState) => {
      const videoAssets = loadedProject.media.filter(
        (m) => m.type === 'video' && Boolean(m.serverFile)
      );
      if (videoAssets.length === 0) return;

      const updates = new Map<
        string,
        {
          proxyStatus: 'none' | 'generating' | 'ready' | 'error';
          proxyProgress: number;
          proxySize: number;
          previewUrl?: string;
        }
      >();
      const generating: Array<{ id: string; serverFile: string }> = [];

      await Promise.all(
        videoAssets.map(async (asset) => {
          try {
            const res = await fetch(
              `/api/media/${encodeURIComponent(asset.serverFile)}/proxy/status`
            );
            if (!res.ok) return;
            const data = (await res.json()) as {
              status: 'none' | 'generating' | 'ready' | 'error';
              progress: number;
              size: number;
              url?: string;
            };
            if (data.status === 'ready' || data.status === 'generating') {
              updates.set(asset.id, {
                proxyStatus: data.status,
                proxyProgress: data.progress,
                proxySize: data.size,
                previewUrl: data.status === 'ready' ? data.url : undefined,
              });
              if (data.status === 'generating') {
                generating.push({ id: asset.id, serverFile: asset.serverFile });
              }
            }
          } catch {
            // ignore network hiccup during proxy reconciliation
          }
        })
      );

      if (updates.size > 0) {
        setProject((prev) => ({
          ...prev,
          media: prev.media.map((m) => {
            const u = updates.get(m.id);
            if (!u) return m;
            return {
              ...m,
              proxyStatus: u.proxyStatus,
              proxyProgress: u.proxyProgress,
              proxySize: u.proxySize,
              ...(u.previewUrl ? { previewUrl: u.previewUrl } : {}),
            };
          }),
        }));
      }
      for (const g of generating) {
        pollProxyStatus(g.id, g.serverFile);
      }
    },
    [pollProxyStatus]
  );

  // Server-side Project Library (overwrite by name/slug — zero duplicates)
  const fetchSavedProjects = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      const res = await fetch('/api/projects');
      if (!res.ok) return;
      const data = (await res.json()) as {
        projects?: Array<{
          slug: string;
          name: string;
          savedAt: string;
          size: number;
          clipCount: number;
          mediaCount: number;
        }>;
      };
      if (Array.isArray(data.projects)) {
        setSavedProjects(data.projects);
      }
    } catch {
      // ignore offline hiccup
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    if (loadMenuOpen) {
      void fetchSavedProjects();
    }
  }, [loadMenuOpen, fetchSavedProjects]);

  const markProjectSaved = useCallback((p: ProjectState) => {
    savedSignatureRef.current = getProjectDirtySignature(p);
    isDirtyRef.current = false;
    setIsDirty(false);
  }, []);

  // Initialize baseline signature once on mount and update isDirty whenever project changes
  useEffect(() => {
    const sig = getProjectDirtySignature(project);
    if (savedSignatureRef.current === null) {
      savedSignatureRef.current = sig;
      setIsDirty(false);
      return;
    }
    const dirty = sig !== savedSignatureRef.current;
    isDirtyRef.current = dirty;
    setIsDirty(dirty);
  }, [project]);

  const handleRequestAppClose = useCallback(() => {
    if (isDirtyRef.current) {
      setCloseConfirmOpen(true);
      return;
    }
    if (isDesktopApp()) {
      void windowForceClose();
    } else {
      window.close();
    }
  }, []);

  // Guard browser unload/reload & native Tauri OS window close when there are unsaved changes
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isDirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onTauriCloseRequested = () => {
      handleRequestAppClose();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('qc-close-requested', onTauriCloseRequested);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('qc-close-requested', onTauriCloseRequested);
    };
  }, [handleRequestAppClose]);

  const executeNewProject = useCallback(() => {
    const fresh = makeInitialProject(settingsRef.current.workflow);
    fresh.id = `proj_${Date.now()}`;
    snapshotHistory();
    setProject(fresh);
    markProjectSaved(fresh);
    setSelectedClipIds([]);
    setSelectedPopupId(null);
    setSelectedSubtitleId(null);
    setIsPlaying(false);
    setNewProjectConfirmOpen(false);
    setSaveMenuOpen(false);
    setLoadMenuOpen(false);
    seekTo(0);
    showToast('Neues Projekt erstellt.');
  }, [markProjectSaved, seekTo, showToast, snapshotHistory]);

  const handleNewProject = useCallback(() => {
    setSaveMenuOpen(false);
    setLoadMenuOpen(false);
    const hasContent =
      projectRef.current.clips.length > 0 || projectRef.current.media.length > 0;
    if (hasContent) {
      setNewProjectConfirmOpen(true);
    } else {
      executeNewProject();
    }
  }, [executeNewProject]);

  const handleSaveProjectToLibrary = useCallback(
    async (overrideName?: string): Promise<boolean> => {
      const targetName = (overrideName ?? projectRef.current.name).trim() || 'Mein Projekt';
      setIsSavingLibrary(true);
      try {
        const nextProject =
          targetName !== projectRef.current.name
            ? { ...projectRef.current, name: targetName }
            : projectRef.current;
        const res = await fetch('/api/projects/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ project: nextProject, name: targetName }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          slug?: string;
          name?: string;
          overwritten?: boolean;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Projekt konnte nicht gespeichert werden.');
        }
        if (targetName !== projectRef.current.name) {
          setProject((prev) => ({ ...prev, name: targetName }));
        }
        markProjectSaved(nextProject);
        setSaveMenuOpen(false);
        setSaveAsOpen(false);
        void fetchSavedProjects();
        showToast(
          data.overwritten
            ? `Projekt „${targetName}“ überschrieben.`
            : `Projekt „${targetName}“ gespeichert.`
        );
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.', 'error');
        return false;
      } finally {
        setIsSavingLibrary(false);
      }
    },
    [fetchSavedProjects, markProjectSaved, showToast]
  );

  const handleOpenLibraryProject = useCallback(
    async (slug: string) => {
      setIsImportingArchive(true);
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`);
        const data = (await res.json().catch(() => ({}))) as {
          project?: ProjectState;
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error || 'Projekt konnte nicht geladen werden.');
        }
        snapshotHistory();
        setProject(data.project);
        markProjectSaved(data.project);
        setSelectedClipIds([]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setSaveMenuOpen(false);
        setLoadMenuOpen(false);
        seekTo(0);
        void reconcileProxies(data.project);
        void handleCheckAvailability({ silentIfOk: true, mediaOverride: data.project.media });
        showToast(`Projekt „${data.project.name || slug}“ geladen.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Laden fehlgeschlagen.', 'error');
      } finally {
        setIsImportingArchive(false);
      }
    },
    [handleCheckAvailability, markProjectSaved, reconcileProxies, seekTo, showToast, snapshotHistory]
  );

  const handleDeleteLibraryProject = useCallback(
    async (slug: string, name: string) => {
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(slug)}`, {
          method: 'DELETE',
        });
        if (!res.ok) throw new Error('Projekt konnte nicht gelöscht werden.');
        setSavedProjects((prev) => prev.filter((p) => p.slug !== slug));
        showToast(`Projekt „${name}“ entfernt.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Löschen fehlgeschlagen.', 'error');
      }
    },
    [showToast]
  );

  // Compact .qcs project archive save (with media OR reference-only) / open / local snapshot
  const handleSaveProjectArchive = useCallback(
    async (opts?: { referenceOnly?: boolean; customName?: string; usePicker?: boolean }) => {
      const referenceOnly = opts?.referenceOnly ?? true;
      const effectiveName = (opts?.customName ?? projectRef.current.name).trim() || 'projekt';
      setIsArchivingProject(true);
      try {
        const exportProject =
          effectiveName !== projectRef.current.name
            ? { ...projectRef.current, name: effectiveName }
            : projectRef.current;
        const res = await fetch('/api/project/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            project: exportProject,
            includeAllMedia: includeAllMediaOnSave,
            referenceOnly,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Projektarchiv konnte nicht erstellt werden.');
        }
        const blob = await res.blob();
        const safeStem =
          effectiveName.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'projekt';
        const filename = referenceOnly ? `${safeStem}.refs.qcs` : `${safeStem}.qcs`;

        let savedViaPicker = false;
        const winWithPicker = window as Window & {
          showSaveFilePicker?: (options?: {
            suggestedName?: string;
            types?: Array<{ description: string; accept: Record<string, string[]> }>;
          }) => Promise<{
            createWritable: () => Promise<{
              write: (data: Blob) => Promise<void>;
              close: () => Promise<void>;
            }>;
          }>;
        };
        if (opts?.usePicker && typeof winWithPicker.showSaveFilePicker === 'function') {
          try {
            const handle = await winWithPicker.showSaveFilePicker({
              suggestedName: filename,
              types: [
                {
                  description: referenceOnly
                    ? 'Quick Cut Projekt (nur Referenzen)'
                    : 'Quick Cut Projektarchiv',
                  accept: { 'application/octet-stream': ['.qcs'] },
                },
              ],
            });
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            savedViaPicker = true;
          } catch (pickerErr) {
            if ((pickerErr as Error)?.name === 'AbortError') {
              return;
            }
          }
        }
        if (!savedViaPicker) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
        }
        if (effectiveName !== projectRef.current.name) {
          const renamed = { ...projectRef.current, name: effectiveName };
          setProject(renamed);
          markProjectSaved(renamed);
        } else {
          markProjectSaved(projectRef.current);
        }
        setSaveMenuOpen(false);
        setSaveAsOpen(false);
        showToast(
          referenceOnly
            ? `Referenz-Projekt „${filename}“ gespeichert (ohne Videodaten).`
            : `Projekt „${filename}“ inkl. Medien gespeichert.`
        );
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.', 'error');
      } finally {
        setIsArchivingProject(false);
      }
    },
    [includeAllMediaOnSave, markProjectSaved, showToast]
  );

  const handleImportProjectArchive = useCallback(
    async (file: File) => {
      setIsImportingArchive(true);
      try {
        const res = await fetch('/api/project/import', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.project) {
          throw new Error(data.error || '.qcs-Datei konnte nicht geladen werden.');
        }
        const loaded = data.project as ProjectState;
        snapshotHistory();
        setProject(loaded);
        markProjectSaved(loaded);
        setSelectedClipIds([]);
        setSelectedPopupId(null);
        setSelectedSubtitleId(null);
        setSaveMenuOpen(false);
        setLoadMenuOpen(false);
        seekTo(0);
        void reconcileProxies(loaded);
        void handleCheckAvailability({ silentIfOk: true, mediaOverride: loaded.media });
        showToast(`Projekt „${loaded.name || file.name}“ geladen.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Laden fehlgeschlagen.', 'error');
      } finally {
        setIsImportingArchive(false);
      }
    },
    [handleCheckAvailability, markProjectSaved, reconcileProxies, seekTo, showToast, snapshotHistory]
  );

  const handleSaveProjectJsonOnly = useCallback(() => {
    const safeStem =
      (projectRef.current.name || 'projekt')
        .replace(/[^a-zA-Z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'projekt';
    const blob = new Blob([JSON.stringify(projectRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeStem}.qcsmeta.json`;
    a.click();
    URL.revokeObjectURL(url);
    markProjectSaved(projectRef.current);
    setSaveMenuOpen(false);
    showToast(`Projektdatei „${safeStem}.qcsmeta.json“ gespeichert.`);
  }, [markProjectSaved, showToast]);

  const handleQuickSaveLocal = useCallback(() => {
    try {
      localStorage.setItem('quickcut.project.snapshot.v1', JSON.stringify(projectRef.current));
      setSaveMenuOpen(false);
      showToast('Projekt lokal zwischengespeichert.');
    } catch {
      showToast('Lokaler Speicher voll – bitte als .qcs speichern.', 'error');
    }
  }, [showToast]);

  const handleLoadLocalSnapshot = useCallback(() => {
    try {
      const raw = localStorage.getItem('quickcut.project.snapshot.v1');
      if (!raw) {
        showToast('Kein lokaler Zwischenstand gefunden.', 'info');
        return;
      }
      const parsed = JSON.parse(raw) as ProjectState;
      if (!parsed || !Array.isArray(parsed.tracks)) {
        throw new Error('Ungültiger Zwischenstand.');
      }
      snapshotHistory();
      setProject(parsed);
      markProjectSaved(parsed);
      setSaveMenuOpen(false);
      setLoadMenuOpen(false);
      seekTo(0);
      void reconcileProxies(parsed);
      showToast(`Zwischenstand „${parsed.name}“ geladen.`);
    } catch {
      showToast('Zwischenstand konnte nicht gelesen werden.', 'error');
    }
  }, [markProjectSaved, reconcileProxies, seekTo, showToast, snapshotHistory]);

  // Global customizable keyboard shortcuts (all studio features)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );
      if (showSplash) return;

      if (e.key === 'F11') {
        e.preventDefault();
        void toggleAppFullscreen();
        return;
      }

      if (inInput) return;

      const hk = settingsRef.current.hotkeys;

      if (matchesHotkey(e, hk.openSettings)) {
        e.preventDefault();
        toggleSettings();
        return;
      }

      if (settingsOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeSettings();
        }
        return;
      }

      const getActiveClipId = (kind?: 'video' | 'audio'): string | null => {
        const proj = projectRef.current;
        const selId = selectedClipIds[0];
        if (selId) {
          const found = proj.clips.find((c) => c.id === selId);
          if (found && (!kind || found.kind === kind)) return found.id;
        }
        const t = playheadRef.current;
        const under = proj.clips.find((c) => {
          if (kind && c.kind !== kind) return false;
          const d = getClipDuration(c);
          return t >= c.start && t <= c.start + d;
        });
        return under?.id ?? null;
      };

      // Pro Shortcuts: ?, J/K/L Shuttle, I/O/Alt+X, Ctrl+G / Ctrl+Shift+G, Shift+Del
      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'j' || e.key === 'J')) {
        e.preventDefault();
        const cur = shuttleRateRef.current;
        const next = cur <= -4 ? -4 : cur <= -2 ? -4 : cur <= -1 ? -2 : -1;
        shuttleRateRef.current = next;
        setIsPlaying(true);
        showToast(`Shuttle ${next}x`);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        shuttleRateRef.current = 1;
        setIsPlaying(false);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'l' || e.key === 'L')) {
        e.preventDefault();
        const cur = shuttleRateRef.current;
        const next = !isPlaying ? 1 : cur >= 4 ? 4 : cur >= 2 ? 4 : 2;
        shuttleRateRef.current = next;
        setIsPlaying(true);
        showToast(`Shuttle ${next}x`);
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'i' || e.key === 'I')) {
        e.preventDefault();
        handleSetInOut('in');
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        handleSetInOut('out');
        return;
      }
      if (e.altKey && (e.key === 'x' || e.key === 'X')) {
        e.preventDefault();
        handleSetInOut('clear');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        if (e.shiftKey) handleUngroupSelected();
        else handleGroupSelected();
        return;
      }
      if (e.shiftKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        deleteSelected(true);
        return;
      }

      // Wiedergabe
      if (matchesHotkey(e, hk.playPause)) {
        e.preventDefault();
        shuttleRateRef.current = 1;
        setIsPlaying((p) => !p);
      } else if (matchesHotkey(e, hk.stepBack)) {
        e.preventDefault();
        const wf = settingsRef.current.workflow;
        if (wf.stepMode === 'frame') {
          stepFrame(-1);
        } else {
          seekTo(stepByWorkflow(playheadRef.current, -1, wf));
        }
      } else if (matchesHotkey(e, hk.stepForward)) {
        e.preventDefault();
        const wf = settingsRef.current.workflow;
        if (wf.stepMode === 'frame') {
          stepFrame(1);
        } else {
          seekTo(stepByWorkflow(playheadRef.current, 1, wf));
        }
      } else if (matchesHotkey(e, hk.stepFrameBack)) {
        e.preventDefault();
        stepFrame(-1);
      } else if (matchesHotkey(e, hk.stepFrameForward)) {
        e.preventDefault();
        stepFrame(1);
      } else if (matchesHotkey(e, hk.jumpStart)) {
        e.preventDefault();
        seekTo(0);
      } else if (matchesHotkey(e, hk.jumpEnd)) {
        e.preventDefault();
        seekTo(getProjectDuration(projectRef.current));
      } else if (matchesHotkey(e, hk.toggleMasterMute)) {
        e.preventDefault();
        setMasterMuted((m) => {
          const next = !m;
          showToast(next ? 'Master-Ton stummgeschaltet.' : 'Master-Ton aktiviert.');
          return next;
        });
      } else if (matchesHotkey(e, hk.toggleFullscreen)) {
        e.preventDefault();
        togglePreviewFullscreen();
      }
      // Schnitt & Timeline
      else if (matchesHotkey(e, hk.split)) {
        e.preventDefault();
        splitAtPlayhead();
      } else if (matchesHotkey(e, hk.razor)) {
        e.preventDefault();
        setRazorMode((r) => !r);
      } else if (matchesHotkey(e, hk.delete)) {
        e.preventDefault();
        deleteSelected();
      } else if (matchesHotkey(e, hk.duplicate)) {
        e.preventDefault();
        duplicateSelected();
      } else if (matchesHotkey(e, hk.undo)) {
        e.preventDefault();
        undo();
      } else if (matchesHotkey(e, hk.selectAll)) {
        e.preventDefault();
        const allClips = projectRef.current.clips.map((c) => c.id);
        const allPops = projectRef.current.popups.map((p) => p.id);
        const allSubs = projectRef.current.subtitles.items.map((s) => s.id);
        handleUnifiedSelect({ clipIds: allClips, popupIds: allPops, subtitleIds: allSubs });
        const n = allClips.length + allPops.length + allSubs.length;
        if (n > 0) showToast(`${n} Elemente ausgewählt.`);
      } else if (matchesHotkey(e, hk.detachAudio)) {
        e.preventDefault();
        const cid = getActiveClipId('video');
        if (cid) detachAudio(cid);
        else showToast('Bitte zuerst einen Videoclip mit Ton auswählen.', 'info');
      } else if (matchesHotkey(e, hk.toggleFade)) {
        e.preventDefault();
        const cid = getActiveClipId();
        if (cid) toggleFade(cid);
        else showToast('Bitte zuerst einen Clip auswählen.', 'info');
      } else if (matchesHotkey(e, hk.openCropZoom)) {
        e.preventDefault();
        const cid = getActiveClipId('video');
        if (cid) {
          setSelectedClipIds([cid]);
          setCropZoomClipId(cid);
        } else {
          showToast('Bitte zuerst einen Videoclip auswählen.', 'info');
        }
      } else if (matchesHotkey(e, hk.resetTransform)) {
        e.preventDefault();
        const cid = getActiveClipId('video');
        if (cid) {
          resetTransform(cid);
          showToast('Clip-Transformation zurückgesetzt.');
        } else {
          showToast('Bitte zuerst einen Videoclip auswählen.', 'info');
        }
      } else if (matchesHotkey(e, hk.addMarker)) {
        e.preventDefault();
        handleAddMarker(playheadRef.current, 'rose', 'Markierung');
      } else if (matchesHotkey(e, hk.addVideoTrack)) {
        e.preventDefault();
        addTrack('video');
      } else if (matchesHotkey(e, hk.addAudioTrack)) {
        e.preventDefault();
        addTrack('audio');
      }
      // Werkzeuge & Overlays
      else if (matchesHotkey(e, hk.takeScreenshot)) {
        e.preventDefault();
        void handleCaptureScreenshot();
      } else if (matchesHotkey(e, hk.openRecorder)) {
        e.preventDefault();
        setIsPlaying(false);
        setRecorderOpen((o) => !o);
      } else if (matchesHotkey(e, hk.toggleMixer)) {
        e.preventDefault();
        setMixerOpen((o) => !o);
      } else if (matchesHotkey(e, hk.addPopup)) {
        e.preventDefault();
        if (POPUP_TEMPLATES[0]) addPopup(POPUP_TEMPLATES[0]);
      } else if (matchesHotkey(e, hk.addSubtitle)) {
        e.preventDefault();
        addSubtitleItem();
      } else if (matchesHotkey(e, hk.openChromaKey)) {
        e.preventDefault();
        const cid = getActiveClipId('video');
        if (cid) setSelectedClipIds([cid]);
        setSettings((prev) =>
          prev.layout.showInspector ? prev : { ...prev, layout: { ...prev.layout, showInspector: true } }
        );
        setInspectorTab('fx');
      } else if (matchesHotkey(e, hk.openColorGrading)) {
        e.preventDefault();
        const cid = getActiveClipId('video');
        if (cid) setSelectedClipIds([cid]);
        setSettings((prev) =>
          prev.layout.showInspector ? prev : { ...prev, layout: { ...prev.layout, showInspector: true } }
        );
        setInspectorTab('color');
      }
      // Ansicht & Panels
      else if (matchesHotkey(e, hk.toggleSnap)) {
        e.preventDefault();
        setSnapping((s) => !s);
      } else if (matchesHotkey(e, hk.zoomIn)) {
        e.preventDefault();
        setPxPerSec((z) => {
          const next = Math.min(600, z * 1.25);
          return next < 10 ? Math.round(next * 100) / 100 : Math.round(next * 10) / 10;
        });
      } else if (matchesHotkey(e, hk.zoomOut)) {
        e.preventDefault();
        setPxPerSec((z) => {
          const next = Math.max(0.2, z / 1.25);
          return next < 10 ? Math.round(next * 100) / 100 : Math.round(next * 10) / 10;
        });
      } else if (matchesHotkey(e, hk.toggleMediaPanel)) {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          layout: { ...prev.layout, showMedia: !prev.layout.showMedia },
        }));
      } else if (matchesHotkey(e, hk.toggleInspectorPanel)) {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          layout: { ...prev.layout, showInspector: !prev.layout.showInspector },
        }));
      } else if (matchesHotkey(e, hk.toggleTimelinePanel)) {
        e.preventDefault();
        setSettings((prev) => ({
          ...prev,
          layout: { ...prev.layout, showTimeline: !prev.layout.showTimeline },
        }));
      }
      // Studio & Projekt
      else if (matchesHotkey(e, hk.switchStudioCut)) {
        e.preventDefault();
        switchStudioMode('cut');
      } else if (matchesHotkey(e, hk.switchStudioEffects)) {
        e.preventDefault();
        switchStudioMode('effects');
      } else if (matchesHotkey(e, hk.switchStudioTransitions)) {
        e.preventDefault();
        switchStudioMode('transitions');
      } else if (matchesHotkey(e, hk.saveProject)) {
        e.preventDefault();
        void handleSaveProjectToLibrary();
      } else if (matchesHotkey(e, hk.quickSaveLocal)) {
        e.preventDefault();
        handleQuickSaveLocal();
      } else if (matchesHotkey(e, hk.openImport)) {
        e.preventDefault();
        setReportViewOnly(false);
        setExternalImportOpen(true);
      } else if (matchesHotkey(e, hk.openExport)) {
        e.preventDefault();
        setExportOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    addPopup,
    addSubtitleItem,
    addTrack,
    closeSettings,
    deleteSelected,
    detachAudio,
    duplicateSelected,
    handleAddMarker,
    handleCaptureScreenshot,
    handleGroupSelected,
    handleQuickSaveLocal,
    handleSaveProjectToLibrary,
    handleSetInOut,
    handleUngroupSelected,
    handleUnifiedSelect,
    toggleAppFullscreen,
    isPlaying,
    resetTransform,
    seekTo,
    selectedClipIds,
    settingsOpen,
    showSplash,
    showToast,
    splitAtPlayhead,
    stepFrame,
    switchStudioMode,
    toggleFade,
    togglePreviewFullscreen,
    toggleSettings,
    undo,
  ]);

  // Live drag resizing for studio panel gutters (allows narrow preview around portrait videos)
  const startColumnResize = useCallback(
    (e: React.PointerEvent, panelKey: 'media' | 'inspector', growDirection: 1 | -1) => {
      e.preventDefault();
      const startX = e.clientX;
      const initWidth =
        panelKey === 'media'
          ? settingsRef.current.layout.mediaWidth
          : settingsRef.current.layout.inspectorWidth;
      const otherWidth =
        panelKey === 'media'
          ? settingsRef.current.layout.inspectorWidth
          : settingsRef.current.layout.mediaWidth;

      const stageRect = previewStageRef.current?.getBoundingClientRect();
      const rowRect = previewStageRef.current?.parentElement?.parentElement?.getBoundingClientRect();
      const rowW = rowRect?.width || window.innerWidth - 24;
      const stageH = stageRect?.height || 520;
      const spec = getAspectRatioSpec(projectRef.current.aspectRatio);
      const idealFrameW = Math.ceil(Math.max(120, stageH - 32) * (spec.previewWidth / spec.previewHeight)) + 32;
      const minPreviewW =
        spec.ratio < 1
          ? Math.max(190, Math.min(480, idealFrameW))
          : spec.ratio === 1
            ? Math.max(220, Math.min(560, idealFrameW))
            : Math.max(300, Math.min(520, idealFrameW));
      const baseMax = panelKey === 'media' ? 460 : 480;
      const availableMax = Math.floor(rowW - otherWidth - minPreviewW - 24);
      const max = Math.max(baseMax, Math.min(900, availableMax));

      setDraggingGutter(panelKey);

      const onMove = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) * growDirection;
        const min = panelKey === 'media' ? 200 : 220;
        const nextW = Math.round(Math.max(min, Math.min(max, initWidth + dx)));
        setSettings((prev) => ({
          ...prev,
          layout:
            panelKey === 'media'
              ? { ...prev.layout, mediaWidth: nextW }
              : { ...prev.layout, inspectorWidth: nextW },
        }));
      };
      const onUp = () => {
        setDraggingGutter(null);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    []
  );

  const startTimelineResize = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const isTop = settingsRef.current.layout.timelinePosition === 'top';
    const initH = settingsRef.current.layout.timelineHeight;
    setDraggingGutter('timeline');

    const onMove = (ev: PointerEvent) => {
      const dy = (ev.clientY - startY) * (isTop ? 1 : -1);
      const nextH = Math.round(Math.max(180, Math.min(480, initH + dy)));
      setSettings((prev) => ({
        ...prev,
        layout: { ...prev.layout, timelineHeight: nextH },
      }));
    };
    const onUp = () => {
      setDraggingGutter(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const selectedClip = useMemo(() => {
    const id = selectedClipIds[0];
    return id ? project.clips.find((c) => c.id === id) ?? null : null;
  }, [selectedClipIds, project.clips]);

  const totalProjectDuration = useMemo(() => getProjectDuration(project), [project]);

  const { layout, design, hotkeys } = settings;
  const activeMimic = design.nleSkin;
  const mimicSpec = activeMimic ? MIMIC_THEME_SPECS[activeMimic] : null;
  const showMimicChrome = Boolean(activeMimic && design.mimicChrome && !settingsOpen && studioMode === 'cut');
  const mimicBtnLayout = activeMimic && design.mimicButtonLayouts ? activeMimic : undefined;
  const mimicExportLabel = mimicBtnLayout && mimicSpec ? mimicSpec.exportLabel : 'Exportieren';
  const showResolveChrome = Boolean(showMimicChrome && mimicSpec?.hasResolveTopBar);
  const showHeaderWinControls =
    isDesktop &&
    !(showResolveChrome || (showMimicChrome && mimicSpec?.hasMenuBar && mimicSpec.windowControlsSide === 'left'));

  const mimicActions: MimicActions = {
    onImportMedia: () => mediaFileInputRef.current?.click(),
    onSaveArchive: () => void handleSaveProjectArchive(),
    onOpenArchive: () => projectFileInputRef.current?.click(),
    onOpenExternalImport: () => {
      setReportViewOnly(false);
      setExternalImportOpen(true);
    },
    onExport: () => setExportOpen(true),
    onGenerateDemo: () => void handleGenerateDemo(),
    onUndo: undo,
    canUndo,
    onSplit: () => splitAtPlayhead(),
    onDuplicate: duplicateSelected,
    onDelete: () => deleteSelected(),
    onDetachAudio: () => {
      const targetId = selectedClipIds[0];
      if (targetId) detachAudio(targetId);
      else showToast('Bitte zuerst einen Video-Clip auswählen.', 'error');
    },
    onAddAdjustmentLayer: handleAddAdjustmentLayer,
    onAddPopup: () => addPopup(),
    onAddSubtitle: () => addSubtitleItem(),
    onOpenAutoCut: () => setAutoCutOpen(true),
    onOpenRecorder: () => {
      setIsPlaying(false);
      setRecorderOpen(true);
    },
    onOpenCropZoomSelected: () => {
      const targetId = selectedClipIds.find((id) =>
        projectRef.current.clips.some((c) => c.id === id && c.kind === 'video')
      );
      if (targetId) setCropZoomClipId(targetId);
      else showToast('Bitte zuerst einen Video-Clip auswählen.', 'error');
    },
    onTakeScreenshot: () => void handleCaptureScreenshot(),
    onOpenShortcuts: () => setShortcutsOpen(true),
    onOpenSettings: () => openSettings(),
    onOpenMimicSettings: openMimicSettings,
    onResetToQuickCut: resetToQuickCut,
    onToggleMedia: () =>
      setSettings((prev) => ({
        ...prev,
        layout: { ...prev.layout, showMedia: !prev.layout.showMedia },
      })),
    onToggleInspector: () =>
      setSettings((prev) => ({
        ...prev,
        layout: { ...prev.layout, showInspector: !prev.layout.showInspector },
      })),
    onToggleTimeline: () =>
      setSettings((prev) => ({
        ...prev,
        layout: { ...prev.layout, showTimeline: !prev.layout.showTimeline },
      })),
    onToggleMixer: () => setMixerOpen((o) => !o),
    onToggleFullscreen: togglePreviewFullscreen,
    onToggleRazor: () => setRazorMode((r) => !r),
    onSwitchStudio: switchStudioMode,
    onSwitchWorkspace: applyWorkspacePreset,
    onSwitchMediaTab: setMediaBinTab,
    onSwitchInspectorTab: setInspectorTab,
    onSetProjectName: (name) => setProject((prev) => ({ ...prev, name })),
    onSetAspectRatio: (ar) => {
      snapshotHistory();
      setProject((prev) => ({ ...prev, aspectRatio: ar }));
    },
    onSetFitMode: (fit) => {
      snapshotHistory();
      setProject((prev) => ({ ...prev, fitMode: fit }));
    },
    aspectRatio: project.aspectRatio,
    fitMode: project.fitMode,
    razorMode,
    showMedia: layout.showMedia,
    showInspector: layout.showInspector,
    showTimeline: layout.showTimeline,
    mixerOpen,
    studioMode,
    workspace,
    mediaTab: mediaBinTab,
    projectName: project.name,
    isDesktop,
    isWinMaximized,
    onWinMinimize: () => void windowMinimize(),
    onWinToggleMaximize: () =>
      void windowToggleMaximize().then(() => windowIsMaximized().then(setIsWinMaximized)),
    onWinClose: () => handleRequestAppClose(),
    onHeaderPointerDown: handleHeaderPointerDown,
    onHeaderDoubleClick: handleHeaderDoubleClick,
  };

  const visiblePanels = layout.panelOrder.filter((key) => {
    if (key === 'media') return layout.showMedia;
    if (key === 'inspector') return layout.showInspector;
    return true;
  });
  const previewOrderIdx = visiblePanels.indexOf('preview');

  const headerBar = (
    <header
      data-tauri-drag-region={isDesktop ? '' : undefined}
      data-mimic-header={mimicBtnLayout}
      onPointerDown={handleHeaderPointerDown}
      onDoubleClick={handleHeaderDoubleClick}
      className="qc-header studio-panel flex h-13 shrink-0 items-center justify-between gap-4 px-4 select-none"
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {/* Playful QC Logo Tile: morphs into a Settings Gear on hover & toggles SettingsView */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            data-no-drag="true"
            onClick={toggleSettings}
            title={
              settingsOpen
                ? `Zurück zum Studio (${formatHotkeyDisplay(hotkeys.openSettings)})`
                : `Einstellungen (${formatHotkeyDisplay(hotkeys.openSettings)})`
            }
            aria-label={settingsOpen ? 'Zurück zum Studio' : 'Einstellungen öffnen'}
            className={`group qc-logo-tile relative flex h-8 w-8 items-center justify-center rounded-xl cursor-pointer ${
              settingsOpen ? 'ring-1 ring-[var(--qc-accent)]' : ''
            }`}
          >
            {/* Default QC letters */}
            <span
              className={`absolute text-[13px] font-extrabold tracking-tight text-zinc-50 transition-all duration-200 ${
                settingsOpen
                  ? 'scale-50 -rotate-45 opacity-0'
                  : 'scale-100 rotate-0 opacity-100 group-hover:scale-50 group-hover:-rotate-45 group-hover:opacity-0'
              }`}
              style={{ fontFamily: 'var(--font-display)' }}
            >
              QC
            </span>
            {/* Hover / Active Settings Gear */}
            <Settings
              className={`h-4 w-4 transition-all duration-200 ${
                settingsOpen
                  ? 'scale-100 rotate-0 opacity-100 qc-accent-text group-hover:scale-50 group-hover:opacity-0'
                  : 'scale-50 rotate-45 opacity-0 qc-accent-text group-hover:scale-100 group-hover:rotate-90 group-hover:opacity-100'
              }`}
            />
            {/* Back arrow when hovering while already in Settings */}
            {settingsOpen && (
              <ArrowLeft className="absolute h-4 w-4 scale-50 opacity-0 text-zinc-100 transition-all duration-200 group-hover:scale-100 group-hover:opacity-100" />
            )}
          </button>
          <div ref={studioMenuRef} className="relative" data-no-drag="true">
            <button
              type="button"
              onClick={() => setStudioMenuOpen((o) => !o)}
              className="group flex items-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-white/8 cursor-pointer"
              title="Studio wechseln (Quick Cut / Quick Effects / Quick Transitions)"
            >
              <span
                className="text-[15px] font-bold tracking-tight text-zinc-50 whitespace-nowrap"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {studioMode === 'effects'
                  ? 'Quick Effects'
                  : studioMode === 'transitions'
                    ? 'Quick Transitions'
                    : 'Quick Cut'}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-150 ${
                  studioMenuOpen ? 'rotate-180 qc-accent-text' : 'group-hover:text-zinc-200'
                }`}
              />
            </button>

            {studioMenuOpen && (
              <div
                className={`studio-popover absolute left-0 z-[70] w-64 rounded-2xl p-2 space-y-1 ${
                  layout.headerPosition === 'bottom' ? 'bottom-full mb-2' : 'top-full mt-2'
                }`}
              >
                <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Studio wechseln
                </div>
                {(
                  [
                    {
                      id: 'cut' as StudioMode,
                      title: 'Quick Cut',
                      desc: 'Timeline, Schnitt, Audio & Color Grading',
                      shortcut: formatHotkeyDisplay(hotkeys.switchStudioCut),
                      Icon: Film,
                    },
                    {
                      id: 'effects' as StudioMode,
                      title: 'Quick Effects',
                      desc: 'Modularer Effekt-Baukasten mit Keyframes',
                      shortcut: formatHotkeyDisplay(hotkeys.switchStudioEffects),
                      Icon: Sparkles,
                    },
                    {
                      id: 'transitions' as StudioMode,
                      title: 'Quick Transitions',
                      desc: 'Eigene Übergänge mit Live A→B Vorschau',
                      shortcut: formatHotkeyDisplay(hotkeys.switchStudioTransitions),
                      Icon: Shuffle,
                    },
                  ] as const
                ).map(({ id, title, desc, shortcut, Icon }) => {
                  const active = studioMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => switchStudioMode(id)}
                      title={`${title} (${shortcut})`}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active ? 'studio-btn-active' : 'hover:bg-white/6 text-zinc-200'
                      }`}
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/6">
                        <Icon className={`h-4 w-4 ${active ? 'qc-accent-text' : 'text-zinc-300'}`} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold leading-tight">{title}</div>
                        <div className="truncate text-[10px] text-zinc-400">{desc}</div>
                      </div>
                      {active ? (
                        <Check className="h-3.5 w-3.5 shrink-0 qc-accent-text" />
                      ) : (
                        <span className="shrink-0 font-mono text-[9px] text-zinc-500">{shortcut}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 min-w-0">
          {mimicBtnLayout === 'camtasia' && !settingsOpen && (
            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setRecorderOpen(true);
              }}
              className="qc-camtasia-rec studio-btn flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-bold text-zinc-100 whitespace-nowrap shrink-0 cursor-pointer"
              title={`Audio-Aufnahme starten (${formatHotkeyDisplay(hotkeys.openRecorder)})`}
            >
              <Circle className="h-2.5 w-2.5 fill-rose-500 text-rose-500" />
              Aufnahme
            </button>
          )}
          <input
            type="text"
            value={project.name}
            onChange={(e) => setProject((prev) => ({ ...prev, name: e.target.value }))}
            className="qc-project-title studio-well w-44 rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-200 outline-none transition-shadow focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
            aria-label="Projektname"
          />

          {/* Instant Quick-Save Icon Button + Split Speichern & Laden Menus */}
          <input
            ref={projectFileInputRef}
            type="file"
            accept=".qcs,application/octet-stream"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleImportProjectArchive(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            data-no-drag="true"
            disabled={isSavingLibrary}
            onClick={() => void handleSaveProjectToLibrary()}
            className="studio-btn relative flex h-8 w-8 items-center justify-center rounded-lg shrink-0 disabled:opacity-50 cursor-pointer"
            title={
              isDirty
                ? `Ungespeicherte Änderungen – Sofort speichern (${formatHotkeyDisplay(hotkeys.saveProject)})`
                : `Sofort speichern (${formatHotkeyDisplay(hotkeys.saveProject)})`
            }
            aria-label="Projekt sofort speichern"
          >
            {isSavingLibrary ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {isDirty && !isSavingLibrary && (
              <span
                className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400 ring-1 ring-black/60"
                title="Ungespeicherte Änderungen"
              />
            )}
          </button>

          {/* Speichern Menu */}
          <div ref={saveMenuRef} className="relative" data-no-drag="true">
            <button
              type="button"
              onClick={() => {
                setLoadMenuOpen(false);
                setSaveMenuOpen((o) => !o);
              }}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                saveMenuOpen ? 'studio-btn-active' : 'studio-btn'
              }`}
              title={`Speicher-Optionen (${formatHotkeyDisplay(hotkeys.saveProject)})`}
            >
              <Save className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Speichern</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {saveMenuOpen && (
              <div
                className={`studio-popover absolute left-0 z-[120] w-72 rounded-2xl p-2.5 space-y-1.5 ${
                  layout.headerPosition === 'bottom' ? 'bottom-full mb-2' : 'top-full mt-2'
                }`}
              >
                <div className="px-2 pb-0.5">
                  <div className="text-[11px] font-bold text-zinc-100">Speichern</div>
                  <div className="text-[10px] text-zinc-500">
                    Überschreibt gleichnamige Projekte direkt
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSavingLibrary}
                  onClick={() => void handleSaveProjectToLibrary()}
                  className="studio-btn-primary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isSavingLibrary ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : (
                    <Save className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate">
                      {isSavingLibrary ? 'Speichere…' : 'Speichern'}
                    </div>
                    <div className="truncate text-[9px] font-normal opacity-80">
                      „{project.name || 'Mein Projekt'}“ überschreiben (Strg+S)
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSaveAsName(project.name || 'Mein Projekt');
                    setSaveAsMode('archive');
                    setSaveMenuOpen(false);
                    setSaveAsOpen(true);
                  }}
                  className="studio-btn flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold cursor-pointer"
                >
                  <Save className="h-3 w-3 text-sky-300" />
                  Speichern unter…
                </button>

                <label className="studio-well flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[10.5px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={includeAllMediaOnSave}
                    onChange={(e) => setIncludeAllMediaOnSave(e.target.checked)}
                    className="accent-[var(--qc-accent)]"
                  />
                  <span>Alle Lager-Medien in .qcs packen</span>
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isArchivingProject}
                    onClick={() => void handleSaveProjectArchive({ referenceOnly: true })}
                    className="studio-btn flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold disabled:opacity-50 cursor-pointer"
                    title="Sehr kleine Datei – nur Videoreferenzen ohne eingebettete Medien (Standard)"
                  >
                    <FileJson className="h-3 w-3 text-emerald-300" />
                    Nur Referenzen
                  </button>
                  <button
                    type="button"
                    disabled={isArchivingProject}
                    onClick={() => void handleSaveProjectArchive({ referenceOnly: false })}
                    className="studio-btn flex items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold disabled:opacity-50 cursor-pointer"
                    title="Komplettes Archiv inkl. Videodateien herunterladen"
                  >
                    {isArchivingProject ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Download className="h-3 w-3 text-zinc-300" />
                    )}
                    .qcs inkl. Medien
                  </button>
                </div>

                <div className="pt-0.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleQuickSaveLocal}
                    className="studio-btn flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                    title="Metadaten lokal zwischenspeichern"
                  >
                    <HardDrive className="h-3 w-3 text-teal-300" />
                    Lokal sichern
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveProjectJsonOnly}
                    className="studio-btn flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-[10px] font-semibold cursor-pointer"
                    title="Nur Projektstruktur als JSON sichern"
                  >
                    <FileJson className="h-3 w-3 text-amber-300" />
                    JSON
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Laden Menu */}
          <div ref={loadMenuRef} className="relative" data-no-drag="true">
            <button
              type="button"
              onClick={() => {
                setSaveMenuOpen(false);
                setLoadMenuOpen((o) => !o);
              }}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                loadMenuOpen ? 'studio-btn-active' : 'studio-btn'
              }`}
              title="Projekt öffnen, neu starten oder importieren"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Laden</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {loadMenuOpen && (
              <div
                className={`studio-popover absolute left-0 z-[120] w-80 rounded-2xl p-2.5 space-y-1.5 ${
                  layout.headerPosition === 'bottom' ? 'bottom-full mb-2' : 'top-full mt-2'
                }`}
              >
                <div className="flex items-center justify-between px-2 pb-0.5">
                  <div>
                    <div className="text-[11px] font-bold text-zinc-100">Laden &amp; Import</div>
                    <div className="text-[10px] text-zinc-500">
                      Projekte öffnen, starten oder importieren
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleNewProject}
                    className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-zinc-200 cursor-pointer"
                    title="Neues leeres Projekt starten"
                  >
                    <FilePlus2 className="h-3 w-3 text-emerald-300" />
                    Neu
                  </button>
                </div>

                {/* Saved Projects Library */}
                <div className="studio-well rounded-xl p-2 space-y-1">
                  <div className="flex items-center justify-between px-1">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                      <FolderKanban className="h-3 w-3" />
                      Gespeicherte Projekte
                    </span>
                    {loadingLibrary && <Loader2 className="h-3 w-3 animate-spin text-zinc-500" />}
                  </div>
                  {savedProjects.length === 0 ? (
                    <div className="px-1 py-2 text-[10px] text-zinc-500">
                      Noch keine gespeicherten Projekte.
                    </div>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                      {savedProjects.map((sp) => (
                        <div
                          key={sp.slug}
                          className="group flex items-center gap-1 rounded-lg bg-white/[0.03] px-2 py-1.5 hover:bg-white/[0.07]"
                        >
                          <button
                            type="button"
                            onClick={() => void handleOpenLibraryProject(sp.slug)}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                            title={`${sp.clipCount} Clips · ${sp.mediaCount} Medien`}
                          >
                            <div className="truncate text-[11px] font-semibold text-zinc-100">
                              {sp.name}
                            </div>
                            <div className="text-[9px] text-zinc-500">
                              {sp.clipCount} Clips · {sp.mediaCount} Medien
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLibraryProject(sp.slug, sp.name)}
                            className="rounded p-1 text-zinc-500 opacity-60 hover:bg-rose-500/20 hover:text-rose-300 hover:opacity-100 cursor-pointer"
                            title={`„${sp.name}“ löschen`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isImportingArchive}
                    onClick={() => projectFileInputRef.current?.click()}
                    className="studio-btn flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {isImportingArchive ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <FolderOpen className="h-3 w-3 text-indigo-300" />
                    )}
                    .qcs öffnen
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadLocalSnapshot}
                    className="studio-btn flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold cursor-pointer"
                    title="Letzten lokalen Zwischenstand laden"
                  >
                    <HardDrive className="h-3 w-3 text-teal-300" />
                    Lokaler Stand
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setLoadMenuOpen(false);
                    setReportViewOnly(false);
                    setExternalImportOpen(true);
                  }}
                  className="studio-btn flex w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[11px] font-semibold cursor-pointer"
                >
                  <FileArchive className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <div className="min-w-0">
                    <div>Projekt importieren…</div>
                    <div className="text-[9px] font-normal text-zinc-500">
                      .mlt, .tscproj, .camproj, .wfp
                    </div>
                  </div>
                </button>

                {lastImportReport && (
                  <button
                    type="button"
                    onClick={() => {
                      setLoadMenuOpen(false);
                      setReportViewOnly(true);
                      setExternalImportOpen(true);
                    }}
                    className="studio-btn flex w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-[11px] font-semibold text-amber-200 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <FileWarning className="h-3.5 w-3.5 shrink-0" />
                      Letzter Import-Bericht
                    </span>
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px]">
                      {lastImportReport.issues.length}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {lastImportReport && (
            <button
              type="button"
              onClick={() => {
                setReportViewOnly(true);
                setExternalImportOpen(true);
              }}
              className="studio-btn hidden lg:flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 whitespace-nowrap cursor-pointer"
              title="Import-Bericht anzeigen & zu Stellen springen"
            >
              <FileWarning className="h-3.5 w-3.5 text-amber-300" />
              <span>Bericht ({lastImportReport.issues.length})</span>
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {settingsOpen && !settingsClosing ? (
          <button
            type="button"
            onClick={closeSettings}
            className="studio-btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Zurück zum Studio
          </button>
        ) : (
          <>
            {/* Workspace Presets */}
            <div className="qc-workspace-group studio-well hidden xl:flex items-center gap-0.5 rounded-lg p-0.5">
              {([
                ['edit', 'Schnitt'],
                ['color', 'Farbe'],
                ['audio', 'Audio'],
                ['effects', 'Effekte'],
              ] as Array<[WorkspacePreset, string]>).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => applyWorkspacePreset(id)}
                  className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                    workspace === id ? 'studio-tab-active' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Projekt-Eigenschaften Popover (ersetzt Layout-Button in der Header-Bar) */}
            <div ref={propsMenuRef} className="relative" data-no-drag="true">
              {(() => {
                const effRes: ExportResolution = project.resolution ?? settings.workflow.defaultExportResolution ?? '1080p';
                const effFps: ExportFps = project.fps ?? (settings.workflow.defaultExportFps || 30);
                const effDims = resolveExportDimensions(
                  project.aspectRatio,
                  effRes,
                  project.customWidth,
                  project.customHeight
                );
                const shortResLabel = effRes === 'custom' ? `${effDims.width}×${effDims.height}` : effRes;
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => setPropsMenuOpen((o) => !o)}
                      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        propsMenuOpen ? 'studio-btn-active' : 'studio-btn'
                      }`}
                      title="Projekt-Eigenschaften (Auflösung, Ausrichtung, FPS, Einpass-Modus) — gelten auch für den Export"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 qc-accent-text" />
                      <span>Eigenschaften</span>
                      <span className="hidden xl:inline font-mono text-[10px] font-normal text-zinc-400">
                        {shortResLabel} · {effFps}
                      </span>
                      <ChevronDown
                        className={`h-3 w-3 opacity-70 transition-transform ${
                          propsMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {propsMenuOpen && (
                      <div
                        className={`studio-popover absolute right-0 z-[70] w-80 rounded-2xl p-3.5 space-y-3 ${
                          layout.headerPosition === 'bottom' ? 'bottom-full mb-2' : 'top-full mt-2'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/8">
                          <div>
                            <div className="text-xs font-bold text-zinc-100">Projekt-Eigenschaften</div>
                            <div className="text-[10px] text-zinc-400">
                              Werden automatisch in den Export übernommen
                            </div>
                          </div>
                          <span className="rounded-md bg-white/6 px-2 py-0.5 font-mono text-[10px] tabular-nums text-zinc-200">
                            {effDims.width}×{effDims.height}
                          </span>
                        </div>

                        {/* Seitenverhältnis / Ausrichtung */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label className="text-[10.5px] font-semibold text-zinc-400">
                              Seitenverhältnis & Ausrichtung
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                snapshotHistory();
                                if (effRes === 'custom') {
                                  setProject((prev) => ({
                                    ...prev,
                                    customWidth: effDims.height,
                                    customHeight: effDims.width,
                                  }));
                                } else {
                                  const swapped: AspectRatioId =
                                    project.aspectRatio === '9:16'
                                      ? '16:9'
                                      : project.aspectRatio === '16:9'
                                        ? '9:16'
                                        : project.aspectRatio === '21:9'
                                          ? '9:16'
                                          : project.aspectRatio === '4:5'
                                            ? '16:9'
                                            : '9:16';
                                  setProject((prev) => ({ ...prev, aspectRatio: swapped }));
                                }
                              }}
                              className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 hover:bg-white/8 cursor-pointer"
                              title="Querformat / Hochformat tauschen"
                            >
                              <ArrowLeftRight className="h-3 w-3" />
                              Drehen
                            </button>
                          </div>
                          <select
                            value={project.aspectRatio}
                            onChange={(e) => {
                              snapshotHistory();
                              setProject((prev) => ({ ...prev, aspectRatio: e.target.value as AspectRatioId }));
                            }}
                            className="studio-well w-full rounded-lg px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none cursor-pointer"
                          >
                            {ASPECT_RATIOS.map((ar) => (
                              <option key={ar.id} value={ar.id} className="bg-[var(--qc-popover-bg)] text-zinc-100">
                                {ar.label}{' '}
                                {ar.id === '16:9'
                                  ? '(Querformat)'
                                  : ar.id === '9:16'
                                    ? '(Hochformat)'
                                    : ar.id === '1:1'
                                      ? '(Quadrat)'
                                      : ar.id === '4:5'
                                        ? '(Portrait)'
                                        : '(Ultrawide)'}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Einpass-Modus */}
                        <div className="space-y-1.5">
                          <label className="text-[10.5px] font-semibold text-zinc-400">Einpass-Modus</label>
                          <select
                            value={project.fitMode}
                            onChange={(e) => {
                              snapshotHistory();
                              setProject((prev) => ({ ...prev, fitMode: e.target.value as FitMode }));
                            }}
                            className="studio-well w-full rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 outline-none cursor-pointer"
                          >
                            <option value="contain" className="bg-[var(--qc-popover-bg)] text-zinc-100">
                              Einpassen (Contain)
                            </option>
                            <option value="cover" className="bg-[var(--qc-popover-bg)] text-zinc-100">
                              Ausfüllen (Cover)
                            </option>
                            <option value="blur-bg" className="bg-[var(--qc-popover-bg)] text-zinc-100">
                              Blur-Hintergrund
                            </option>
                          </select>
                        </div>

                        {/* Auflösung + FPS */}
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1.5">
                            <label className="text-[10.5px] font-semibold text-zinc-400">Auflösung</label>
                            <select
                              value={effRes}
                              onChange={(e) => {
                                const nextRes = e.target.value as ExportResolution;
                                snapshotHistory();
                                setProject((prev) => {
                                  if (nextRes === 'custom') {
                                    return {
                                      ...prev,
                                      resolution: 'custom',
                                      customWidth: prev.customWidth ?? effDims.width,
                                      customHeight: prev.customHeight ?? effDims.height,
                                    };
                                  }
                                  return { ...prev, resolution: nextRes };
                                });
                              }}
                              className="studio-well w-full rounded-lg px-2 py-1.5 text-xs text-zinc-100 outline-none cursor-pointer"
                            >
                              <option value="480p" className="bg-[var(--qc-popover-bg)] text-zinc-100">480p SD</option>
                              <option value="720p" className="bg-[var(--qc-popover-bg)] text-zinc-100">720p HD</option>
                              <option value="1080p" className="bg-[var(--qc-popover-bg)] text-zinc-100">1080p FHD</option>
                              <option value="1440p" className="bg-[var(--qc-popover-bg)] text-zinc-100">1440p 2K</option>
                              <option value="2160p" className="bg-[var(--qc-popover-bg)] text-zinc-100">2160p 4K</option>
                              <option value="4320p" className="bg-[var(--qc-popover-bg)] text-zinc-100">4320p 8K</option>
                              <option value="custom" className="bg-[var(--qc-popover-bg)] text-zinc-100">Custom…</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            <label className="text-[10.5px] font-semibold text-zinc-400">Bildrate (FPS)</label>
                            <select
                              value={effFps}
                              onChange={(e) => {
                                const nextFps = Number(e.target.value) as ExportFps;
                                snapshotHistory();
                                setProject((prev) => ({ ...prev, fps: nextFps }));
                              }}
                              className="studio-well w-full rounded-lg px-2 py-1.5 font-mono text-xs text-zinc-100 outline-none cursor-pointer"
                            >
                              <option value={24} className="bg-[var(--qc-popover-bg)] text-zinc-100">24 fps</option>
                              <option value={25} className="bg-[var(--qc-popover-bg)] text-zinc-100">25 fps</option>
                              <option value={30} className="bg-[var(--qc-popover-bg)] text-zinc-100">30 fps</option>
                              <option value={50} className="bg-[var(--qc-popover-bg)] text-zinc-100">50 fps</option>
                              <option value={60} className="bg-[var(--qc-popover-bg)] text-zinc-100">60 fps</option>
                            </select>
                          </div>
                        </div>

                        {effRes === 'custom' && (
                          <div className="flex items-center gap-2 rounded-xl bg-white/4 p-2">
                            <input
                              type="number"
                              min={160}
                              max={7680}
                              step={2}
                              value={project.customWidth ?? effDims.width}
                              onChange={(e) =>
                                setProject((prev) => ({
                                  ...prev,
                                  customWidth: Math.max(160, Math.min(7680, Number(e.target.value) || 1920)),
                                }))
                              }
                              className="studio-well w-full rounded-lg px-2 py-1 font-mono text-xs tabular-nums text-zinc-100 outline-none"
                              title="Breite in Pixeln"
                            />
                            <span className="font-mono text-xs text-zinc-500">×</span>
                            <input
                              type="number"
                              min={160}
                              max={7680}
                              step={2}
                              value={project.customHeight ?? effDims.height}
                              onChange={(e) =>
                                setProject((prev) => ({
                                  ...prev,
                                  customHeight: Math.max(160, Math.min(7680, Number(e.target.value) || 1080)),
                                }))
                              }
                              className="studio-well w-full rounded-lg px-2 py-1 font-mono text-xs tabular-nums text-zinc-100 outline-none"
                              title="Höhe in Pixeln"
                            />
                            <span className="shrink-0 font-mono text-[10px] text-zinc-500">px</span>
                          </div>
                        )}

                        <div className="rounded-xl bg-white/4 px-2.5 py-2 text-[10.5px] text-zinc-400">
                          <div className="flex items-center justify-between gap-2">
                            <span>Export-Ordner</span>
                            <span className="truncate font-mono text-[10px] text-zinc-200 max-w-[160px]">
                              {settings.workflow.defaultExportFolder?.trim() || 'Browser-Download'}
                            </span>
                          </div>
                        </div>

                        <div className="border-t border-white/8 pt-2 space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setPropsMenuOpen(false);
                              setExportOpen(true);
                            }}
                            className="studio-btn-active flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Export öffnen…
                          </button>
                          <div className="flex items-center gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPropsMenuOpen(false);
                                openMimicSettings();
                              }}
                              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-[10.5px] font-semibold text-zinc-300 hover:bg-white/8 cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3 qc-accent-text" />
                              Layout & Mimic…
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPropsMenuOpen(false);
                                openSettings('workflow');
                              }}
                              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-[10.5px] font-semibold text-zinc-400 hover:bg-white/6 hover:text-zinc-100 cursor-pointer"
                            >
                              <Settings className="h-3 w-3" />
                              Standards…
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <button
              type="button"
              data-no-drag="true"
              onClick={undo}
              disabled={!canUndo}
              className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-35 cursor-pointer"
              title={`Rückgängig (${formatHotkeyDisplay(hotkeys.undo)})`}
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>

            {mimicBtnLayout === 'capcut' && (
              <button
                type="button"
                data-no-drag="true"
                onClick={() => setShortcutsOpen(true)}
                className="qc-capcut-shortcut studio-btn hidden md:flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
                title="Tastenkürzel anzeigen (?)"
              >
                <Keyboard className="h-3.5 w-3.5" />
                Shortcut
              </button>
            )}

            <button
              type="button"
              data-no-drag="true"
              onClick={() => setExportOpen(true)}
              className="qc-export-btn studio-btn-primary ml-1 flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {mimicBtnLayout === 'camtasia' ? (
                <Share2 className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {mimicExportLabel}
            </button>
          </>
        )}

        <button
          type="button"
          data-no-drag="true"
          onClick={() => void toggleAppFullscreen()}
          title={isAppFullscreen ? 'Vollbild beenden (F11)' : 'Quick Cut Vollbild (F11)'}
          aria-label={isAppFullscreen ? 'Vollbild beenden' : 'Quick Cut Vollbild'}
          className={`flex h-8 w-8 items-center justify-center rounded-lg shrink-0 cursor-pointer ${
            isAppFullscreen ? 'studio-btn-active' : 'studio-btn'
          }`}
        >
          {isAppFullscreen ? (
            <Shrink className="h-3.5 w-3.5" />
          ) : (
            <Expand className="h-3.5 w-3.5" />
          )}
        </button>

        {showHeaderWinControls && (
          <div
            data-no-drag="true"
            className="qc-win-group studio-well ml-1.5 flex items-center gap-1 rounded-xl p-1 shrink-0"
            aria-label="Fenstersteuerung"
          >
            <button
              type="button"
              onClick={() => void windowMinimize()}
              title="Minimieren"
              aria-label="Fenster minimieren"
              className="qc-win-btn qc-win-min"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                void windowToggleMaximize().then(() =>
                  windowIsMaximized().then(setIsWinMaximized)
                )
              }
              title={isWinMaximized ? 'Wiederherstellen' : 'Maximieren'}
              aria-label={isWinMaximized ? 'Fenster wiederherstellen' : 'Fenster maximieren'}
              className="qc-win-btn qc-win-max"
            >
              {isWinMaximized ? (
                <Copy className="h-3 w-3 -scale-x-100" />
              ) : (
                <Square className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleRequestAppClose()}
              title="Schließen"
              aria-label="Fenster schließen"
              className="qc-win-btn qc-win-close"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );

  const mediaUsageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of project.clips) {
      if (!c.mediaId) continue;
      counts[c.mediaId] = (counts[c.mediaId] ?? 0) + 1;
    }
    return counts;
  }, [project.clips]);

  const handleSelectClipsForMedia = useCallback(
    (asset: MediaAsset) => {
      const clipIds = projectRef.current.clips
        .filter((c) => c.mediaId === asset.id)
        .map((c) => c.id);
      if (clipIds.length === 0) return;
      handleUnifiedSelect({ clipIds, popupIds: [], subtitleIds: [] });
      showToast(
        clipIds.length === 1
          ? `1 Clip mit „${asset.name}“ markiert`
          : `${clipIds.length} Clips mit „${asset.name}“ markiert`
      );
    },
    [handleUnifiedSelect, showToast]
  );

  const renderPanel = (key: PanelKey) => {
    if (key === 'media') {
      return (
        <div
          className="h-full shrink-0"
          style={{ width: `${layout.mediaWidth}px`, maxWidth: '52vw' }}
        >
          <MediaBin
            media={project.media}
            uploads={uploads}
            isGeneratingDemo={isGeneratingDemo}
            customEffects={allEffects}
            customTransitions={allTransitions}
            externalTab={mediaBinTab}
            onTabChange={setMediaBinTab}
            onFilesSelected={handleFilesSelected}
            onPathsSelected={(paths) => void handlePathsSelected(paths)}
            mediaImportMode={settings.workflow.mediaImportMode}
            onPickLocalFiles={handlePickLocalFiles}
            onAddMediaToTimeline={(asset) => addMediaToTimeline(asset)}
            onDeleteMedia={deleteMedia}
            onGenerateDemo={handleGenerateDemo}
            onOpenSubtitlesTab={() => {
              setSelectedClipIds([]);
              setSelectedPopupId(null);
              setInspectorTab('subtitles');
            }}
            onAddPopup={(tpl) => addPopup(tpl)}
            onQuickApplyTemplate={handleQuickApplyTemplate}
            onGenerateProxy={handleGenerateProxy}
            onDeleteProxy={handleDeleteProxy}
            onOpenEffectCreator={() => switchStudioMode('effects')}
            onOpenTransitionCreator={() => switchStudioMode('transitions')}
            onAddAdjustmentLayer={handleAddAdjustmentLayer}
            onRelinkMedia={(asset, file) => void handleRelinkMedia(asset, file)}
            onCheckAvailability={() => void handleCheckAvailability()}
            isCheckingAvailability={isCheckingAvailability}
            relinkingMediaId={relinkingMediaId}
            mediaUsageCounts={mediaUsageCounts}
            onSelectClipsForMedia={handleSelectClipsForMedia}
          />
        </div>
      );
    }

    if (key === 'inspector') {
      return (
        <div
          className="h-full shrink-0"
          style={{ width: `${layout.inspectorWidth}px`, maxWidth: '52vw' }}
        >
          <Inspector
            activeTab={inspectorTab}
            setActiveTab={setInspectorTab}
            project={project}
            selectedClip={selectedClip}
            selectedClipCount={selectedClipIds.length}
            selectedPopupId={selectedPopupId}
            selectedSubtitleId={selectedSubtitleId}
            playheadTime={playheadRef.current}
            onSeek={seekTo}
            onSnapshotHistory={snapshotHistory}
            onUpdateClip={updateClip}
            onResetTransform={resetTransform}
            onUpdateSubtitlesSettings={(patch) => {
              snapshotHistory();
              setProject((prev) => ({
                ...prev,
                subtitles: { ...prev.subtitles, ...patch },
              }));
              setRenderVersion((v) => v + 1);
            }}
            onAddSubtitleItem={addSubtitleItem}
            onUpdateSubtitleItem={(id, patch) => {
              setProject((prev) => ({
                ...prev,
                subtitles: {
                  ...prev.subtitles,
                  items: prev.subtitles.items.map((s) => (s.id === id ? { ...s, ...patch } : s)),
                },
              }));
              setRenderVersion((v) => v + 1);
            }}
            onDeleteSubtitleItem={(id) => {
              snapshotHistory();
              setProject((prev) => ({
                ...prev,
                subtitles: {
                  ...prev.subtitles,
                  items: prev.subtitles.items.filter((s) => s.id !== id),
                },
              }));
              if (selectedSubtitleId === id) setSelectedSubtitleId(null);
              setRenderVersion((v) => v + 1);
            }}
            onImportSubtitles={(items) => {
              snapshotHistory();
              setProject((prev) => ({
                ...prev,
                subtitles: { ...prev.subtitles, enabled: true, items },
              }));
              showToast(`${items.length} Untertitel importiert.`);
              setRenderVersion((v) => v + 1);
            }}
            onAddPopup={addPopup}
            onUpdatePopup={(id, patch, rec) => {
              if (rec) snapshotHistory();
              setProject((prev) => ({
                ...prev,
                popups: prev.popups.map((p) => (p.id === id ? { ...p, ...patch } : p)),
              }));
              setRenderVersion((v) => v + 1);
            }}
            onDeletePopup={(id) => {
              snapshotHistory();
              setProject((prev) => ({
                ...prev,
                popups: prev.popups.filter((p) => p.id !== id),
              }));
              if (selectedPopupId === id) setSelectedPopupId(null);
              setRenderVersion((v) => v + 1);
            }}
            onSelectPopup={setSelectedPopupId}
            onSelectSubtitle={setSelectedSubtitleId}
            customEffects={allEffects}
            luts={luts}
            keyframePrefabs={keyframePrefabs}
            onSaveKeyframePrefab={handleSaveKeyframePrefab}
            onApplyKeyframePrefab={handleApplyKeyframePrefab}
            onRenameKeyframePrefab={handleRenameKeyframePrefab}
            onDeleteKeyframePrefab={handleDeleteKeyframePrefab}
            proBusy={proBusy}
            proTask={proTask}
            onUploadLut={(f) => void handleUploadLut(f)}
            onFreezeFrame={(id) => void handleFreezeFrame(id)}
            onReverseClip={(id) => void handleReverseClip(id)}
            onStabilizeClip={(id) => void handleStabilizeClip(id)}
            onOpenCropZoom={(id) => setCropZoomClipId(id)}
            onOpenEffectCreator={() => switchStudioMode('effects')}
          />
        </div>
      );
    }

    return (
      <main
        className="qc-preview-col flex min-w-0 flex-1 flex-col overflow-hidden"
      >
        <div
          ref={previewStageRef}
          className="qc-preview-stage studio-panel min-h-0 flex-1 overflow-hidden"
        >
          <PreviewCanvas
            ref={previewRef}
            project={project}
            playheadRef={playheadRef}
            isPlaying={isPlaying}
            selectedClipIds={selectedClipIds}
            selectedPopupId={selectedPopupId}
            selectedSubtitleId={selectedSubtitleId}
            onSelectClip={selectClip}
            onSelectPopup={(id) => {
              setSelectedPopupId(id);
              setSelectedPopupIds(id ? [id] : []);
              if (id) {
                setSelectedClipIds([]);
                setSelectedSubtitleId(null);
                setSelectedSubtitleIds([]);
                setInspectorTab('popups');
              }
            }}
            onSelectSubtitle={(id) => {
              setSelectedSubtitleId(id);
              setSelectedSubtitleIds(id ? [id] : []);
              if (id) {
                setSelectedClipIds([]);
                setSelectedPopupId(null);
                setSelectedPopupIds([]);
                setInspectorTab('subtitles');
              }
            }}
            onClearSelection={() => {
              setSelectedClipIds([]);
              setSelectedPopupId(null);
              setSelectedPopupIds([]);
              setSelectedSubtitleId(null);
              setSelectedSubtitleIds([]);
            }}
            onUpdateClip={updateClip}
            onUpdatePopup={(id, patch, rec) => {
              if (rec) snapshotHistory();
              setProject((prev) => ({
                ...prev,
                popups: prev.popups.map((p) => (p.id === id ? { ...p, ...patch } : p)),
              }));
              setRenderVersion((v) => v + 1);
            }}
            onSnapshotHistory={snapshotHistory}
            onPlayheadSync={handlePlayheadSync}
            primaryPlaybackStateRef={primaryPlaybackStateRef}
            renderVersion={renderVersion}
            seekVersion={seekVersion}
            renderEngine={settings.workflow.renderEngine}
            previewQuality={previewQuality}
            mediaCacheMode={settings.workflow.mediaCacheMode}
            ramCacheAutoLimit={settings.workflow.ramCacheAutoLimit}
            ramCacheMaxMb={settings.workflow.ramCacheMaxMb}
            systemMemory={capabilities?.systemMemory}
            isFullscreen={isPreviewFullscreen}
            onToggleFullscreen={togglePreviewFullscreen}
            customEffects={allEffects}
            customTransitions={allTransitions}
            masterVolume={masterVolume}
            masterMuted={masterMuted}
            meterRef={meterRef}
          />
        </div>

        {layout.showTransport && (() => {
          const stopPlayback = () => {
            setIsPlaying(false);
            seekTo(0);
          };
          const tcMode = settings.workflow.timecodeFormat;
          const tcFps = project.fps ?? getEffectiveFps(settings.workflow);
          const isFrameStep = settings.workflow.stepMode === 'frame';
          const timecodeEl = (cls = '') => (
            <button
              type="button"
              onClick={toggleTimecodeFormat}
              title={
                tcMode === 'frames'
                  ? `Frame-Timecode (MM:SS:FF @ ${tcFps} fps) · Klicken für Hundertstel`
                  : `Hundertstel-Timecode (MM:SS.CC) · Klicken für Frames (${tcFps} fps)`
              }
              className={`qc-tr-time studio-well flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs tabular-nums text-zinc-400 hover:text-zinc-200 cursor-pointer ${cls}`}
            >
              <span ref={transportTimeRef} className="font-medium text-zinc-100">
                {formatTimecode(playheadRef.current, tcMode, tcFps)}
              </span>
              <span className="mx-0.5 text-zinc-600">/</span>
              <span>{formatTimecode(totalProjectDuration, tcMode, tcFps)}</span>
              {tcMode === 'frames' && (
                <span className="ml-0.5 rounded bg-[var(--qc-accent)]/20 px-1 text-[9px] font-bold text-[var(--qc-accent)]">
                  {tcFps}F
                </span>
              )}
            </button>
          );
          const qualityEl = (
            <div className="qc-quality-group studio-well hidden sm:flex items-center gap-0.5 rounded-lg p-0.5" title="Vorschau-Qualität">
              {([
                [1, 'Voll'],
                [0.5, '1/2'],
                [0.25, '1/4'],
              ] as Array<[PreviewQuality, string]>).map(([q, label]) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setPreviewQuality(q)}
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold cursor-pointer ${
                    previewQuality === q ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          );
          const fsBtn = (
            <button
              type="button"
              onClick={togglePreviewFullscreen}
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                isPreviewFullscreen ? 'studio-btn-active' : 'studio-btn'
              }`}
              title={
                isPreviewFullscreen
                  ? `Vollbild beenden (Esc / ${formatHotkeyDisplay(hotkeys.toggleFullscreen)})`
                  : `Vorschau im Vollbild (${formatHotkeyDisplay(hotkeys.toggleFullscreen)})`
              }
              aria-label={isPreviewFullscreen ? 'Vollbild beenden' : 'Vorschau im Vollbild'}
            >
              {isPreviewFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          );
          const shotBtn = (
            <button
              type="button"
              onClick={() => void handleCaptureScreenshot()}
              disabled={capturingScreenshot}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-50 cursor-pointer"
              title={`Screenshot auf Timeline (${formatHotkeyDisplay(hotkeys.takeScreenshot)})`}
            >
              {capturingScreenshot ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
            </button>
          );
          const mixerBtn = (
            <button
              type="button"
              onClick={() => setMixerOpen((o) => !o)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                mixerOpen ? 'studio-btn-active' : 'studio-btn'
              }`}
              title={`Audio-Mixer (${formatHotkeyDisplay(hotkeys.toggleMixer)})`}
            >
              <Music className="h-3.5 w-3.5" />
            </button>
          );
          const arSelect = (
            <select
              value={project.aspectRatio}
              onChange={(e) => {
                snapshotHistory();
                setProject((prev) => ({ ...prev, aspectRatio: e.target.value as AspectRatioId }));
              }}
              className="studio-btn h-7 rounded-md px-1.5 font-mono text-[10px] font-semibold outline-none cursor-pointer"
              title="Seitenverhältnis"
            >
              {ASPECT_RATIOS.map((ar) => (
                <option key={ar.id} value={ar.id} className="bg-[var(--qc-popover-bg)] text-zinc-100">{ar.label}</option>
              ))}
            </select>
          );
          const transportDeck = (showStop = false, bigRoundPlay = false) => (
            <div className="qc-tr-controls flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => seekTo(0)}
                className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
                title={`Zum Anfang (${formatHotkeyDisplay(hotkeys.jumpStart)})`}
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              {!isFrameStep && (
                <button
                  type="button"
                  onClick={() => stepFrame(-1)}
                  className="studio-btn flex h-7 items-center justify-center rounded-lg px-1.5 font-mono text-[9px] font-bold text-zinc-300 cursor-pointer"
                  title={`1 Frame zurück @ ${tcFps} fps (${formatHotkeyDisplay(hotkeys.stepFrameBack)})`}
                  aria-label="1 Frame zurück"
                >
                  ‹1F
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  isFrameStep
                    ? stepFrame(-1)
                    : seekTo(stepByWorkflow(playheadRef.current, -1, settings.workflow))
                }
                className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
                title={
                  isFrameStep
                    ? `1 Frame zurück @ ${tcFps} fps (${formatHotkeyDisplay(hotkeys.stepBack)})`
                    : `${settings.workflow.stepSeconds.toFixed(2)} s zurück (${formatHotkeyDisplay(hotkeys.stepBack)})`
                }
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className={`flex items-center justify-center cursor-pointer ${
                  bigRoundPlay ? 'h-9 w-9 rounded-full' : 'h-8 w-10 rounded-lg'
                } ${isPlaying ? 'studio-btn-primary' : 'studio-btn'}`}
                title={`Abspielen / Pause (${formatHotkeyDisplay(hotkeys.playPause)})`}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
              </button>
              {showStop && (
                <button
                  type="button"
                  onClick={stopPlayback}
                  className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
                  title="Stopp & zum Anfang"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  isFrameStep
                    ? stepFrame(1)
                    : seekTo(stepByWorkflow(playheadRef.current, 1, settings.workflow))
                }
                className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
                title={
                  isFrameStep
                    ? `1 Frame vorwärts @ ${tcFps} fps (${formatHotkeyDisplay(hotkeys.stepForward)})`
                    : `${settings.workflow.stepSeconds.toFixed(2)} s vorwärts (${formatHotkeyDisplay(hotkeys.stepForward)})`
                }
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {!isFrameStep && (
                <button
                  type="button"
                  onClick={() => stepFrame(1)}
                  className="studio-btn flex h-7 items-center justify-center rounded-lg px-1.5 font-mono text-[9px] font-bold text-zinc-300 cursor-pointer"
                  title={`1 Frame vorwärts @ ${tcFps} fps (${formatHotkeyDisplay(hotkeys.stepFrameForward)})`}
                  aria-label="1 Frame vorwärts"
                >
                  1F›
                </button>
              )}
            </div>
          );

          if (mimicBtnLayout === 'capcut') {
            return (
              <div data-mimic-transport="capcut" className="qc-transport studio-panel grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 select-none">
                <div className="flex items-center gap-2 min-w-0">
                  {timecodeEl()}
                  {mixerBtn}
                </div>
                {transportDeck(false)}
                <div className="flex items-center justify-end gap-1.5">
                  {qualityEl}
                  {arSelect}
                  {fsBtn}
                </div>
              </div>
            );
          }

          if (mimicBtnLayout === 'camtasia') {
            return (
              <div data-mimic-transport="camtasia" className="qc-transport studio-panel grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 select-none">
                <div className="flex items-center gap-1.5 min-w-0">
                  {timecodeEl('hidden sm:block')}
                </div>
                {transportDeck(false, true)}
                <div className="flex items-center justify-end gap-1.5">
                  {qualityEl}
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({
                        ...prev,
                        layout: { ...prev.layout, showInspector: !prev.layout.showInspector },
                      }))
                    }
                    className={`flex h-7 items-center gap-1.5 rounded-[3px] px-2.5 text-[11px] font-semibold cursor-pointer ${
                      layout.showInspector ? 'studio-btn-active' : 'studio-btn'
                    }`}
                    title="Eigenschaften-Panel (Inspector) umschalten"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Eigenschaften
                  </button>
                </div>
              </div>
            );
          }

          if (mimicBtnLayout === 'filmora') {
            return (
              <div data-mimic-transport="filmora" className="qc-transport studio-panel flex h-11 shrink-0 items-center justify-between gap-2 px-3 select-none">
                {transportDeck(true)}
                <div className="flex items-center gap-2">
                  {qualityEl}
                  {timecodeEl()}
                </div>
                <div className="flex items-center gap-1.5">
                  {shotBtn}
                  {mixerBtn}
                  {fsBtn}
                </div>
              </div>
            );
          }

          if (mimicBtnLayout === 'vegas') {
            return (
              <div data-mimic-transport="vegas" className="qc-transport studio-panel grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2.5 select-none">
                <div className="flex items-center gap-1">
                  {qualityEl}
                </div>
                {transportDeck(true)}
                <div className="flex items-center justify-end gap-1.5">
                  {timecodeEl()}
                  {fsBtn}
                </div>
              </div>
            );
          }

          if (mimicBtnLayout === 'resolve') {
            return (
              <div data-mimic-transport="resolve" className="qc-transport studio-panel grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 select-none">
                <div className="flex items-center gap-1.5">
                  {arSelect}
                  {qualityEl}
                </div>
                {transportDeck(true)}
                <div className="flex items-center justify-end gap-1.5">
                  {timecodeEl('hidden lg:block')}
                  {shotBtn}
                  {fsBtn}
                </div>
              </div>
            );
          }

          if (mimicBtnLayout === 'premiere') {
            return (
              <div data-mimic-transport="premiere" className="qc-transport studio-panel grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center px-3 select-none">
                <div className="flex items-center gap-2">
                  {timecodeEl()}
                  {arSelect}
                </div>
                {transportDeck(true)}
                <div className="flex items-center justify-end gap-1.5">
                  {qualityEl}
                  {shotBtn}
                  {fsBtn}
                </div>
              </div>
            );
          }

          return (
            <div className="qc-transport studio-panel flex h-12 shrink-0 items-center justify-between px-4 select-none">
              {timecodeEl()}
              <div className="qc-tr-controls flex items-center gap-2">
                {transportDeck(false)}
                <button
                  type="button"
                  onClick={togglePreviewFullscreen}
                  className={`ml-1 flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer ${
                    isPreviewFullscreen ? 'studio-btn-active' : 'studio-btn'
                  }`}
                  title={
                    isPreviewFullscreen
                      ? `Vollbild beenden (Esc / ${formatHotkeyDisplay(hotkeys.toggleFullscreen)})`
                      : `Vorschau im Vollbild (${formatHotkeyDisplay(hotkeys.toggleFullscreen)})`
                  }
                  aria-label={isPreviewFullscreen ? 'Vollbild beenden' : 'Vorschau im Vollbild'}
                >
                  {isPreviewFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                </button>
              </div>
              <div className="qc-tr-tools flex items-center gap-1.5 shrink-0">
                {qualityEl}
                <button
                  type="button"
                  onClick={() => setAutoCutOpen(true)}
                  className="studio-btn qc-autocut-btn flex h-8 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold cursor-pointer"
                  title="Auto-Schnitt-Studio öffnen"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Auto-Schnitt</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg text-zinc-300 cursor-pointer"
                  title="Tastenkürzel (?)"
                >
                  <Keyboard className="h-3.5 w-3.5" />
                </button>
                {shotBtn}
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setRecorderOpen(true);
                  }}
                  className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer"
                  title={`Eigene Audio-Aufnahme am Zeitstrahl starten (${formatHotkeyDisplay(hotkeys.openRecorder)})`}
                  aria-label="Audio-Aufnahme starten"
                >
                  <Mic className="qc-recorder-icon h-3.5 w-3.5 text-[var(--qc-accent)]" />
                </button>
              </div>
            </div>
          );
        })()}
      </main>
    );
  };

  const audioMixerNode = (
    <AudioMixer
      open={mixerOpen}
      onToggleOpen={() => setMixerOpen((o) => !o)}
      tracks={project.tracks}
      masterVolume={masterVolume}
      masterMuted={masterMuted}
      onMasterVolumeChange={setMasterVolume}
      onMasterMuteToggle={() => setMasterMuted((m) => !m)}
      onTrackMuteToggle={(trackId) => {
        const tr = project.tracks.find((t) => t.id === trackId);
        if (tr) updateTrack(trackId, { muted: !tr.muted });
      }}
      meterRef={meterRef}
      isPlaying={isPlaying}
      toggleShortcutHint={formatHotkeyDisplay(hotkeys.toggleMixer)}
      muteShortcutHint={formatHotkeyDisplay(hotkeys.toggleMasterMute)}
    />
  );

  const timelineSection = layout.showTimeline ? (
    <div
      className="qc-timeline-row flex w-full shrink-0"
      style={{ height: `${layout.timelineHeight}px` }}
    >
      <div className="relative h-full min-w-0 flex-1">
        <Timeline
        project={project}
        playheadRef={playheadRef}
        playheadLineRef={playheadLineRef}
        timecodeDisplayRef={timecodeDisplayRef}
        pxPerSec={pxPerSec}
        setPxPerSec={setPxPerSec}
        snapping={snapping}
        setSnapping={setSnapping}
        razorMode={razorMode}
        setRazorMode={setRazorMode}
        selectedClipIds={selectedClipIds}
        selectedPopupId={selectedPopupId}
        selectedSubtitleId={selectedSubtitleId}
        selectedPopupIds={selectedPopupIds}
        selectedSubtitleIds={selectedSubtitleIds}
        onSelectClip={selectClip}
        onSelectUnified={handleUnifiedSelect}
        onSelectPopup={(id) => {
          setSelectedPopupId(id);
          setSelectedPopupIds(id ? [id] : []);
          if (id) {
            setSelectedClipIds([]);
            setSelectedSubtitleId(null);
            setSelectedSubtitleIds([]);
            setInspectorTab('popups');
          }
        }}
        onSelectSubtitle={(id) => {
          setSelectedSubtitleId(id);
          setSelectedSubtitleIds(id ? [id] : []);
          if (id) {
            setSelectedClipIds([]);
            setSelectedPopupId(null);
            setSelectedPopupIds([]);
            setInspectorTab('subtitles');
          }
        }}
        onSeek={seekTo}
        onSnapshotHistory={snapshotHistory}
        onUpdateClipsBatch={updateClipsBatch}
        onUpdatePopupsBatch={handleUpdatePopupsBatch}
        onUpdateSubtitlesBatch={handleUpdateSubtitlesBatch}
        onUpdatePopup={(id, patch, rec) => {
          if (rec) snapshotHistory();
          setProject((prev) => ({
            ...prev,
            popups: prev.popups.map((p) => (p.id === id ? { ...p, ...patch } : p)),
          }));
          setRenderVersion((v) => v + 1);
        }}
        onDeletePopup={(id) => {
          snapshotHistory();
          setProject((prev) => ({
            ...prev,
            popups: prev.popups.filter((p) => p.id !== id),
          }));
          if (selectedPopupId === id) setSelectedPopupId(null);
          setSelectedPopupIds((prev) => prev.filter((x) => x !== id));
          setRenderVersion((v) => v + 1);
        }}
        onUpdateTrack={updateTrack}
        onReorderTrack={reorderTrack}
        onDeleteTrack={deleteTrack}
        onAddTrack={addTrack}
        onSplitAtPlayhead={splitAtPlayhead}
        onDetachAudio={detachAudio}
        onDuplicateSelected={duplicateSelected}
        onDeleteSelected={() => deleteSelected()}
        onToggleFade={toggleFade}
        onResetTransform={resetTransform}
        onUpdateSubtitleItem={(id, patch) => {
          setProject((prev) => ({
            ...prev,
            subtitles: {
              ...prev.subtitles,
              items: prev.subtitles.items.map((s) => (s.id === id ? { ...s, ...patch } : s)),
            },
          }));
          setRenderVersion((v) => v + 1);
        }}
        onUpdateSubtitlesSettings={(patch) => {
          snapshotHistory();
          setProject((prev) => ({
            ...prev,
            subtitles: { ...prev.subtitles, ...patch },
          }));
          setRenderVersion((v) => v + 1);
        }}
        onDropMediaOnTrack={handleDropMediaOnTrack}
        onDropTemplateOnTimeline={handleDropTemplateOnTimeline}
        onAddMarker={handleAddMarker}
        onUpdateMarker={handleUpdateMarker}
        onDeleteMarker={handleDeleteMarker}
        onOpenCropZoom={(clipId) => setCropZoomClipId(clipId)}
        rippleMode={rippleMode}
        onToggleRippleMode={() => setRippleMode((r) => !r)}
        onRippleDelete={() => deleteSelected(true)}
        onGroupSelected={handleGroupSelected}
        onUngroupSelected={handleUngroupSelected}
        onSetInOut={handleSetInOut}
        onFreezeFrame={(id) => void handleFreezeFrame(id)}
        onReverseClip={(id) => void handleReverseClip(id)}
        onStabilizeClip={(id) => void handleStabilizeClip(id)}
        proTask={proTask}
        onOpenAutoCut={() => setAutoCutOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onUndo={undo}
        canUndo={canUndo}
        onOpenRecorder={() => {
          setIsPlaying(false);
          setRecorderOpen(true);
        }}
        onToggleMixer={() => setMixerOpen((o) => !o)}
        mixerOpen={mixerOpen}
        nleSkin={activeMimic}
        mimicButtonLayouts={design.mimicButtonLayouts}
        timecodeFormat={settings.workflow.timecodeFormat}
        fps={project.fps ?? getEffectiveFps(settings.workflow)}
        onStepFrame={stepFrame}
        onToggleTimecodeFormat={toggleTimecodeFormat}
      />
        {!mixerOpen && (
          <div className="pointer-events-none absolute bottom-2.5 right-2.5 z-40">
            {audioMixerNode}
          </div>
        )}
      </div>
      {mixerOpen && audioMixerNode}
    </div>
  ) : null;

  const mainRow = (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {showMimicChrome && mimicSpec?.hasSidebarRail && activeMimic && (
        <MimicSidebarRail skin={activeMimic} actions={mimicActions} />
      )}
      {visiblePanels.map((panelKey, idx) => {
        const nextKey = visiblePanels[idx + 1];
        const showGutter = Boolean(nextKey);
        // Determine which sidebar panel this gutter resizes
        let gutterPanel: 'media' | 'inspector' | null = null;
        let growDir: 1 | -1 = 1;
        if (showGutter) {
          if (panelKey === 'media' || panelKey === 'inspector') {
            gutterPanel = panelKey;
            growDir = idx < previewOrderIdx ? 1 : -1;
          } else if (nextKey === 'media' || nextKey === 'inspector') {
            gutterPanel = nextKey;
            growDir = idx + 1 > previewOrderIdx ? -1 : 1;
          }
        }
        return (
          <React.Fragment key={panelKey}>
            {renderPanel(panelKey)}
            {showGutter && (
              <div
                onPointerDown={
                  gutterPanel ? (e) => startColumnResize(e, gutterPanel!, growDir) : undefined
                }
                data-dragging={gutterPanel && draggingGutter === gutterPanel ? 'true' : undefined}
                className={`qc-resize-gutter qc-resize-gutter-x ${
                  gutterPanel ? 'cursor-col-resize' : ''
                }`}
                title={gutterPanel ? 'Ziehen, um Panel-Breite anzupassen' : undefined}
              />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );

  return (
    <>
      <div
        className={`qc-app-shell flex h-screen w-screen flex-col overflow-hidden bg-[var(--qc-app-bg)] text-zinc-100 ${
          splashRevealing ? 'qc-ui-reveal' : ''
        }`}
        style={
          {
            '--qc-user-gap': `${layout.panelGap}px`,
          } as React.CSSProperties
        }
      >
        <input
          ref={mediaFileInputRef}
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.mkv,.mov,.avi,.m4v,.flac,.ogg,.opus"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) handleFilesSelected(files);
            e.target.value = '';
          }}
        />

        {showMimicChrome && activeMimic ? (
          showResolveChrome ? (
            <MimicResolveTopBar actions={mimicActions} />
          ) : (
            <MimicMenuBar skin={activeMimic} actions={mimicActions} />
          )
        ) : (
          layout.headerPosition === 'top' && headerBar
        )}

        {settingsOpen ? (
          <SettingsView
            settings={settings}
            capabilities={capabilities}
            isClosing={settingsClosing}
            initialSection={settingsInitialSection}
            onChange={setSettings}
            onClose={closeSettings}
            onThemeWoosh={(label) => triggerWoosh(label)}
            onResetAll={() => {
              setSettings(structuredClone(DEFAULT_SETTINGS));
              setPxPerSec(DEFAULT_SETTINGS.workflow.defaultPxPerSec);
              setSnapping(DEFAULT_SETTINGS.workflow.defaultSnapping);
              triggerWoosh('Standard-Design');
              showToast('Alle Einstellungen zurückgesetzt.');
            }}
            onNotify={showToast}
          />
        ) : studioMode === 'effects' ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <EffectCreator
              effects={allEffects}
              onSaveEffect={handleSaveCustomEffect}
              onDeleteEffect={handleDeleteCustomEffect}
              onApplyToSelectedClip={handleApplyEffectFromCreator}
              hasSelectedVideoClip={Boolean(selectedClip && selectedClip.kind === 'video')}
              onNotify={(msg) => showToast(msg)}
              previewImageUrl={project.media.find((m) => m.thumbnailUrl || m.type === 'image')?.thumbnailUrl ?? project.media.find((m) => m.type === 'image')?.url}
            />
          </div>
        ) : studioMode === 'transitions' ? (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <TransitionCreator
              transitions={allTransitions}
              onSaveTransition={handleSaveCustomTransition}
              onDeleteTransition={handleDeleteCustomTransition}
              onApplyToSelectedClip={handleApplyTransitionFromCreator}
              hasSelectedVideoClip={Boolean(selectedClip && selectedClip.kind === 'video')}
              onNotify={(msg) => showToast(msg)}
            />
          </div>
        ) : layout.timelinePosition === 'top' ? (
          <div
            className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
              returnedFromSettings ? 'qc-editor-enter' : ''
            }`}
          >
            {timelineSection}
            {layout.showTimeline && (
              <div
                onPointerDown={startTimelineResize}
                data-dragging={draggingGutter === 'timeline' ? 'true' : undefined}
                className="qc-resize-gutter qc-resize-gutter-y cursor-row-resize"
                title="Ziehen, um Timeline-Höhe anzupassen"
              />
            )}
            {mainRow}
          </div>
        ) : (
          <div
            className={`flex min-h-0 flex-1 flex-col overflow-hidden ${
              returnedFromSettings ? 'qc-editor-enter' : ''
            }`}
          >
            {mainRow}
            {layout.showTimeline && (
              <div
                onPointerDown={startTimelineResize}
                data-dragging={draggingGutter === 'timeline' ? 'true' : undefined}
                className="qc-resize-gutter qc-resize-gutter-y cursor-row-resize"
                title="Ziehen, um Timeline-Höhe anzupassen"
              />
            )}
            {timelineSection}
          </div>
        )}

        {showResolveChrome ? (
          <MimicResolveBottomNav actions={mimicActions} />
        ) : (
          !showMimicChrome && layout.headerPosition === 'bottom' && headerBar
        )}

        <ExportModal
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          project={project}
          capabilities={capabilities}
          defaultExportFolder={settings.workflow.defaultExportFolder}
          onUpdateProject={(patch) => {
            snapshotHistory();
            setProject((prev) => ({ ...prev, ...patch }));
          }}
          defaultSettings={{
            format: settings.workflow.defaultExportFormat,
            resolution: project.resolution ?? settings.workflow.defaultExportResolution,
            fps: project.fps ?? settings.workflow.defaultExportFps,
            codec: settings.workflow.defaultExportCodec,
            encoder: settings.workflow.defaultExportEncoder,
            qualityPreset: settings.workflow.defaultExportQuality,
          }}
        />

        <ProjectImportModal
          open={externalImportOpen}
          onClose={() => setExternalImportOpen(false)}
          existingMedia={project.media}
          initialReport={reportViewOnly ? lastImportReport : null}
          isReportViewOnly={reportViewOnly}
          onApplyImport={(importedProject, report) => {
            snapshotHistory();
            const topVideoTrackId = importedProject.tracks
              .filter((t) => t.kind === 'video')
              .sort((a, b) => b.order - a.order)[0]?.id;
            const normalizedProject: ProjectState = {
              ...importedProject,
              popups: importedProject.popups.map((p) => ({
                ...p,
                trackId:
                  p.trackId && importedProject.tracks.some((t) => t.id === p.trackId && t.kind === 'video')
                    ? p.trackId
                    : topVideoTrackId,
              })),
            };
            setProject(normalizedProject);
            setLastImportReport(report);
            setSelectedClipIds([]);
            setSelectedPopupId(null);
            setSelectedSubtitleId(null);
            setRenderVersion((v) => v + 1);
            seekTo(0);
            showToast(
              `„${importedProject.name}“ importiert (${importedProject.clips.length} Clips, ${report.issues.length} Hinweise im Bericht).`
            );
          }}
          onJumpToTime={(timeSec) => seekTo(timeSec)}
        />

        {/* Crop & Dynamic Zoom Modal */}
        {(() => {
          const czClip = cropZoomClipId
            ? project.clips.find((c): c is VideoClip => c.id === cropZoomClipId && c.kind === 'video')
            : undefined;
          if (!czClip) return null;
          const czAsset = project.media.find((m) => m.id === czClip.mediaId);
          const curTime = playheadRef.current;
          const isPlayheadInsideClip = curTime >= czClip.start && curTime <= czClip.start + getClipDuration(czClip);
          const capturedUrl = isPlayheadInsideClip ? previewRef.current?.captureScreenshot()?.dataUrl : undefined;
          return (
            <CropZoomModal
              clip={czClip}
              asset={czAsset}
              playheadTime={curTime}
              fallbackFrameUrl={capturedUrl || czAsset?.thumbnailUrl}
              onApply={(next: CropZoomSettings) => {
                updateClip(czClip.id, { cropZoom: next }, true);
                setCropZoomClipId(null);
                showToast('Zuschneiden & Dynamischer Zoom angewendet.');
              }}
              onClose={() => setCropZoomClipId(null)}
            />
          );
        })()}

        {/* Studio Audio Recorder Modal */}
        {recorderOpen && (
          <StudioRecorder
            playheadSec={playheadRef.current}
            onRecorded={(asset, insertAtSec) => {
              snapshotHistory();
              setProject((prev) => {
                const audioTracks = prev.tracks
                  .filter((t) => t.kind === 'audio')
                  .sort((a, b) => a.order - b.order);
                const targetTrack = audioTracks.find((t) => !t.locked) ?? audioTracks[0];
                const nextMedia = [...prev.media, asset];
                if (!targetTrack) return { ...prev, media: nextMedia };
                const newClip = makeAudioClip(asset, targetTrack.id, insertAtSec);
                newClip.volume = 1;
                newClip.fadeInSec = 0;
                newClip.fadeOutSec = 0;
                return { ...prev, media: nextMedia, clips: [...prev.clips, newClip] };
              });
              setRenderVersion((v) => v + 1);
              showToast(`Aufnahme „${asset.name}“ bei ${formatTimecode(insertAtSec)} eingefügt.`);
            }}
            onClose={() => setRecorderOpen(false)}
          />
        )}

        <AutoCutModal
          open={autoCutOpen}
          onClose={() => setAutoCutOpen(false)}
          project={project}
          selectedClipIds={selectedClipIds}
          onApplyAutoCut={handleApplyAutoCut}
        />

        <ShortcutsModal
          open={shortcutsOpen}
          onClose={() => setShortcutsOpen(false)}
        />

        {/* Save As Modal */}
        {saveAsOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
            <div className="studio-popover w-full max-w-md rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-zinc-100">Projekt speichern unter…</h2>
                  <p className="text-[11px] text-zinc-400">
                    Gleichnamige Projekte in der Bibliothek werden sauber überschrieben.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSaveAsOpen(false)}
                  className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-zinc-300">Projektname</label>
                <input
                  type="text"
                  autoFocus
                  value={saveAsName}
                  onChange={(e) => setSaveAsName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      void handleSaveProjectToLibrary(saveAsName);
                    } else if (e.key === 'Escape') {
                      setSaveAsOpen(false);
                    }
                  }}
                  placeholder="Mein Projekt"
                  className="studio-well w-full rounded-xl px-3 py-2 text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-zinc-300">Datei-Export-Modus</div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSaveAsMode('refs')}
                    className={`rounded-xl px-3 py-2.5 text-left text-[11px] cursor-pointer ${
                      saveAsMode === 'refs' ? 'studio-btn-active' : 'studio-btn'
                    }`}
                  >
                    <div className="font-semibold">Nur Referenzen</div>
                    <div className="text-[9.5px] opacity-75">Standard · sehr klein</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaveAsMode('archive')}
                    className={`rounded-xl px-3 py-2.5 text-left text-[11px] cursor-pointer ${
                      saveAsMode === 'archive' ? 'studio-btn-active' : 'studio-btn'
                    }`}
                  >
                    <div className="font-semibold">Mit Medien (.qcs)</div>
                    <div className="text-[9.5px] opacity-75">Portabel, größere Datei</div>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSaveAsOpen(false)}
                  className="studio-btn rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  disabled={isArchivingProject || !saveAsName.trim()}
                  onClick={() =>
                    void handleSaveProjectArchive({
                      referenceOnly: saveAsMode === 'refs',
                      customName: saveAsName,
                      usePicker: true,
                    })
                  }
                  className="studio-btn flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isArchivingProject ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Als Datei speichern
                </button>
                <button
                  type="button"
                  disabled={isSavingLibrary || !saveAsName.trim()}
                  onClick={() => void handleSaveProjectToLibrary(saveAsName)}
                  className="studio-btn-primary flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isSavingLibrary ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  In Bibliothek speichern
                </button>
              </div>
            </div>
          </div>
        )}

        {/* New Project Confirmation Modal */}
        {newProjectConfirmOpen && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
            <div className="studio-popover w-full max-w-sm rounded-2xl p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-zinc-100">Neues Projekt starten?</h2>
                <p className="text-[11px] text-zinc-400">
                  Das aktuelle Projekt „{project.name}“ enthält Medien oder Clips. Möchtest du es vorher speichern oder direkt ein leeres Projekt starten?
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNewProjectConfirmOpen(false)}
                  className="studio-btn rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await handleSaveProjectToLibrary();
                    executeNewProject();
                  }}
                  className="studio-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
                >
                  Speichern &amp; Neu
                </button>
                <button
                  type="button"
                  onClick={executeNewProject}
                  className="studio-btn-primary rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Ohne Speichern neu
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Unsaved Changes Close Confirmation Modal */}
        {closeConfirmOpen && (
          <div className="fixed inset-0 z-[210] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
            <div className="studio-popover w-full max-w-sm rounded-2xl p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-bold text-zinc-100">Ungespeicherte Änderungen</h2>
                <p className="text-[11px] text-zinc-400">
                  Das Projekt „{project.name}“ enthält ungespeicherte Änderungen. Möchtest du sie vor dem Schließen speichern?
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCloseConfirmOpen(false)}
                  className="studio-btn rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCloseConfirmOpen(false);
                    isDirtyRef.current = false;
                    setIsDirty(false);
                    if (isDesktopApp()) {
                      void windowForceClose();
                    } else {
                      window.close();
                    }
                  }}
                  className="studio-btn rounded-xl px-3 py-1.5 text-xs font-semibold text-rose-300 cursor-pointer"
                >
                  Nicht speichern
                </button>
                <button
                  type="button"
                  disabled={isSavingLibrary}
                  onClick={async () => {
                    const ok = await handleSaveProjectToLibrary();
                    if (ok) {
                      setCloseConfirmOpen(false);
                      if (isDesktopApp()) {
                        void windowForceClose();
                      } else {
                        window.close();
                      }
                    }
                  }}
                  className="studio-btn-primary rounded-xl px-3 py-1.5 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isSavingLibrary ? 'Speichert…' : 'Speichern & Schließen'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Soft Floating Toast */}
        {proTask && (
          <div
            className={`studio-popover fixed z-50 w-72 space-y-2 rounded-xl px-3.5 py-2.5 shadow-2xl ${
              !settingsOpen && studioMode === 'cut'
                ? toast
                  ? 'bottom-28 right-4'
                  : 'bottom-16 right-4'
                : toast
                  ? 'bottom-16 right-5'
                  : 'bottom-5 right-5'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-100">
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--qc-accent)]" />
                <span className="truncate">{proTask.label}</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
                {proElapsedSec}s
              </span>
            </div>
            <div className="studio-well h-1.5 w-full overflow-hidden rounded-full">
              <div className="qc-progress-indeterminate h-full rounded-full bg-gradient-to-r from-sky-400 via-[var(--qc-accent)] to-amber-300" />
            </div>
          </div>
        )}

        {toast && (
          <div
            className={`studio-popover fixed z-50 rounded-xl px-4 py-2.5 text-xs font-medium ${
              !settingsOpen && studioMode === 'cut' ? 'bottom-16 right-4' : 'bottom-5 right-5'
            } ${toast.kind === 'error' ? 'text-rose-300' : 'text-zinc-100'}`}
          >
            {toast.msg}
          </div>
        )}
      </div>

      {/* Floating pointer-drag preview pill */}
      <DragGhost />

      {/* Global external OS file drop indicator */}
      {isGlobalFileDrag && !externalImportOpen && (
        <div className="pointer-events-none fixed inset-3 z-[99990] flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--qc-accent)] bg-[#0b0b12]/70 backdrop-blur-[2px]">
          <div className="flex items-center gap-3 rounded-2xl bg-[#161622]/95 px-5 py-3.5 shadow-[0_20px_60px_rgba(0,0,0,0.8)] ring-1 ring-[var(--qc-accent)]/60">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--qc-accent)] text-white">
              <Upload className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-bold text-zinc-50">Dateien hier ablegen zum Importieren</p>
              <p className="text-[11px] text-zinc-400">
                Direkt auf eine Timeline-Spur oder ins Medienlager ziehen
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Smooth Woosh transition overlay for Studio & Theme switches */}
      <WooshOverlay
        triggerKey={wooshState.key}
        label={wooshState.label}
        reducedMotion={design.reducedMotion}
      />

      {showSplash && (
        <SplashIntro
          reducedMotion={design.reducedMotion}
          onRevealStart={() => setSplashRevealing(true)}
          onFinish={() => setShowSplash(false)}
        />
      )}
    </>
  );
}
