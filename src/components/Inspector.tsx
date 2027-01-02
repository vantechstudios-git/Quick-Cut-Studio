import React, { useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Crop,
  Diamond,
  Download,
  Eye,
  EyeOff,
  Film,
  Layers,
  Loader2,
  Magnet,
  Music,
  Pencil,
  Plus,
  RotateCcw,
  Snowflake,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import {
  AUDIO_FX_PRESETS,
  clampClipSpeed,
  CLIP_ANIMATIONS,
  CLIP_SPEED_PRESETS,
  COLOR_PRESETS,
  DEFAULT_AUDIO_FX,
  getClipDuration,
  MAX_CLIP_SPEED,
  MAX_PREVIEW_PLAYBACK_RATE,
  MIN_CLIP_SPEED,
  POPUP_ANIMATIONS,
  POPUP_TEMPLATES,
  POPUP_THEMES,
  resolveAudioFx,
  SUBTITLE_STYLES,
  TRANSITION_CATEGORIES,
  TRANSITIONS,
  type PopupTemplateDef,
} from '../catalog';
import type {
  AudioFxSettings,
  ChromaKeyMode,
  ChromaKeySettings,
  ClipAnimationType,
  ClipBlendMode,
  ClipKeyframe,
  ClipMaskSettings,
  ClipShadowSettings,
  ColorWheelValues,
  CustomEffectDef,
  KeyframeEasing,
  KeyframePrefab,
  KeyframeProperty,
  LutRef,
  MaskShape,
  PopupAnimationId,
  PopupItem,
  PopupThemeId,
  ProColorGrade,
  ProjectState,
  SubtitleItem,
  SubtitleStyleId,
  TimelineClip,
  TransitionCategory,
  TransitionType,
  VideoClip,
} from '../types';
import {
  CHROMA_PRESET_COLORS,
  CLIP_SHADOW_PRESETS,
  DEFAULT_CHROMA_KEY,
  DEFAULT_CLIP_SHADOW,
  DEFAULT_PRO_GRADE,
} from '../studioLibrary';
import { ColorWheel } from './ColorWheel';
import {
  buildAutoKeyframePatch,
  COLOR_KF_PROPS,
  evaluateClipKeyframes,
  getKeyframeState,
  getKeyframeTimes,
  KF_TIME_EPS,
  toggleKeyframeList,
  TRANSFORM_KF_PROPS,
  upsertKeyframeList,
  type KeyframeDiamondState,
} from '../utils/animations';
import { startPointerDrag } from '../utils/dnd';
import {
  KEYFRAME_PROPERTY_LABELS,
  type KeyframePrefabApplyMode,
} from '../utils/keyframePrefabs';
import { downloadTextFile, parseSrt, serializeSrt } from '../utils/upload';

export type InspectorTab =
  | 'clip'
  | 'keyframes'
  | 'fx'
  | 'color'
  | 'audio'
  | 'popups'
  | 'subtitles';

interface InspectorProps {
  activeTab: InspectorTab;
  setActiveTab: (tab: InspectorTab) => void;
  project: ProjectState;
  selectedClip: TimelineClip | null;
  selectedClipCount: number;
  selectedPopupId: string | null;
  selectedSubtitleId: string | null;
  playheadTime: number;
  onSeek: (t: number) => void;
  onSnapshotHistory: () => void;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onResetTransform: (id: string) => void;
  onUpdateSubtitlesSettings: (patch: Partial<ProjectState['subtitles']>) => void;
  onAddSubtitleItem: () => void;
  onUpdateSubtitleItem: (id: string, patch: Partial<SubtitleItem>) => void;
  onDeleteSubtitleItem: (id: string) => void;
  onImportSubtitles: (items: SubtitleItem[]) => void;
  onAddPopup: (template?: PopupTemplateDef) => void;
  onUpdatePopup: (id: string, patch: Partial<PopupItem>, recordHistory?: boolean) => void;
  onDeletePopup: (id: string) => void;
  onSelectPopup: (id: string | null) => void;
  onSelectSubtitle: (id: string | null) => void;
  customEffects?: CustomEffectDef[];
  luts?: LutRef[];
  keyframePrefabs?: KeyframePrefab[];
  onSaveKeyframePrefab?: (clipId: string, name: string) => Promise<boolean>;
  onApplyKeyframePrefab?: (prefab: KeyframePrefab, mode: KeyframePrefabApplyMode) => void;
  onRenameKeyframePrefab?: (id: string, name: string) => Promise<boolean>;
  onDeleteKeyframePrefab?: (id: string) => Promise<void>;
  proBusy?: boolean;
  proTask?: { kind: 'freeze' | 'reverse' | 'stabilize'; clipId: string; label: string } | null;
  onUploadLut?: (file: File) => void;
  onFreezeFrame?: (clipId: string) => void;
  onReverseClip?: (clipId: string) => void;
  onStabilizeClip?: (clipId: string) => void;
  onOpenCropZoom?: (clipId: string) => void;
  onOpenEffectCreator?: () => void;
}

function hexToRgbNorm(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return { r: 0.5, g: 0.5, b: 0.5 };
  return {
    r: parseInt(full.slice(0, 2), 16) / 255,
    g: parseInt(full.slice(2, 4), 16) / 255,
    b: parseInt(full.slice(4, 6), 16) / 255,
  };
}

function rgbNormToHex(r: number, g: number, b: number): string {
  const toH = (v: number) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

function wheelToHex(w: ColorWheelValues): string {
  const base = 0.5 + (w.master || 0) * 0.22;
  return rgbNormToHex(base + w.r * 0.35, base + w.g * 0.35, base + w.b * 0.35);
}

function hexToWheel(hex: string, prevMaster: number): ColorWheelValues {
  const { r, g, b } = hexToRgbNorm(hex);
  const avg = (r + g + b) / 3;
  return {
    r: Math.max(-1, Math.min(1, (r - avg) * 2.8)),
    g: Math.max(-1, Math.min(1, (g - avg) * 2.8)),
    b: Math.max(-1, Math.min(1, (b - avg) * 2.8)),
    master: prevMaster,
  };
}

const KF_PROPS: Array<{
  id: KeyframeProperty;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  inputMin?: number;
  inputMax?: number;
}> = [
  { id: 'xPct', label: 'Position X', unit: '%', min: -100, max: 200, step: 1, inputMin: -500, inputMax: 500 },
  { id: 'yPct', label: 'Position Y', unit: '%', min: -100, max: 200, step: 1, inputMin: -500, inputMax: 500 },
  { id: 'scale', label: 'Skalierung', unit: 'x', min: 0.1, max: 4.0, step: 0.01, inputMin: 0.01, inputMax: 20.0 },
  { id: 'rotation', label: 'Rotation', unit: '°', min: -180, max: 180, step: 1, inputMin: -3600, inputMax: 3600 },
  { id: 'opacity', label: 'Deckkraft', unit: '%', min: 0.0, max: 1.0, step: 0.01 },
  { id: 'brightness', label: 'Helligkeit', unit: '', min: -0.5, max: 0.5, step: 0.01, inputMin: -1.0, inputMax: 1.0 },
  { id: 'contrast', label: 'Kontrast', unit: '', min: 0.5, max: 2.0, step: 0.02, inputMin: 0.0, inputMax: 5.0 },
  { id: 'saturation', label: 'Sättigung', unit: '', min: 0, max: 2.5, step: 0.02, inputMin: 0.0, inputMax: 5.0 },
  { id: 'vignette', label: 'Vignette', unit: '%', min: 0, max: 1.0, step: 0.02 },
  { id: 'blur', label: 'Blur', unit: 'px', min: 0, max: 20, step: 0.5, inputMin: 0, inputMax: 100 },
];

const KF_EASINGS: Array<{ id: KeyframeEasing; label: string }> = [
  { id: 'ease-in-out', label: 'Sanft (In-Out)' },
  { id: 'ease-out', label: 'Abbremsen (Out)' },
  { id: 'ease-in', label: 'Anlaufen (In)' },
  { id: 'linear', label: 'Linear' },
];

const SliderRow: React.FC<{
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  inputMin?: number;
  inputMax?: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onStart?: () => void;
  kfState?: KeyframeDiamondState;
  onToggleKf?: () => void;
  snapPoints?: number[];
  snapEnabled?: boolean;
  snapTolerance?: number;
  displayScale?: number;
  unit?: string;
  precision?: number;
}> = ({
  label,
  valueLabel,
  min,
  max,
  inputMin,
  inputMax,
  step,
  value,
  onChange,
  onStart,
  kfState,
  onToggleKf,
  snapPoints,
  snapEnabled = true,
  snapTolerance,
  displayScale = 1,
  unit = '',
  precision,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const altHeldRef = useRef(false);

  const allowOutOfBounds = inputMin !== undefined || inputMax !== undefined;
  const effectiveMin = inputMin ?? min;
  const effectiveMax = inputMax ?? max;
  const isOutOfBounds = value < min - 0.0001 || value > max + 0.0001;

  const computedPrecision =
    precision ??
    (() => {
      const scaledStep = step * displayScale;
      if (scaledStep >= 1) return 0;
      if (scaledStep >= 0.1) return 1;
      return 2;
    })();

  const commitDraft = (raw: string) => {
    setEditing(false);
    const cleaned = raw.replace(',', '.').replace(/[^0-9.+-]/g, '');
    if (!cleaned) return;
    const parsedDisplay = Number(cleaned);
    if (!Number.isFinite(parsedDisplay)) return;
    const rawVal = parsedDisplay / displayScale;
    const clamped = Math.min(effectiveMax, Math.max(effectiveMin, rawVal));
    onStart?.();
    onChange(Number(clamped.toFixed(4)));
  };

  const handleRangeChange = (raw: number) => {
    if (snapEnabled && snapPoints && snapPoints.length > 0 && !altHeldRef.current) {
      const tol = snapTolerance ?? (max - min) * 0.032;
      let best: number | null = null;
      let bestDist = Infinity;
      for (const sp of snapPoints) {
        if (sp < min || sp > max) continue;
        const d = Math.abs(raw - sp);
        if (d <= tol && d < bestDist) {
          best = sp;
          bestDist = d;
        }
      }
      if (best !== null) {
        onChange(best);
        return;
      }
    }
    onChange(raw);
  };

  const rangeSpan = Math.max(0.0001, max - min);
  const showTicks = Boolean(snapEnabled && snapPoints && snapPoints.length > 0);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={kfState && kfState !== 'none' ? 'text-amber-100 font-medium' : 'text-zinc-400'}>
          {label}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {editing ? (
            <div className="flex items-center gap-0.5 rounded bg-black/50 px-1.5 py-0.5 ring-1 ring-[var(--qc-accent)]">
              <input
                type="text"
                inputMode="decimal"
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => commitDraft(draft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur();
                  } else if (e.key === 'Escape') {
                    setEditing(false);
                  }
                }}
                className="w-14 bg-transparent text-right font-mono text-[11px] font-medium tabular-nums text-zinc-100 outline-none"
                aria-label={`${label} Wert eingeben`}
              />
              {unit && <span className="font-mono text-[10px] text-zinc-400">{unit}</span>}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraft((value * displayScale).toFixed(computedPrecision));
                setEditing(true);
              }}
              className={`rounded px-1.5 py-0.5 font-mono font-medium tabular-nums transition-colors cursor-text ${
                isOutOfBounds
                  ? 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/25'
                  : 'text-zinc-200 hover:bg-white/10 hover:text-white'
              }`}
              title={
                allowOutOfBounds
                  ? 'Klicken, um einen exakten Wert einzugeben (auch über Reglergrenzen hinaus)'
                  : 'Klicken, um einen exakten Wert einzugeben'
              }
            >
              {valueLabel}
            </button>
          )}
          {onToggleKf && kfState && (
            <button
              type="button"
              onClick={onToggleKf}
              className="flex h-4.5 w-4.5 items-center justify-center rounded transition-transform hover:scale-115 cursor-pointer"
              title={
                kfState === 'on'
                  ? 'Keyframe an dieser Stelle entfernen'
                  : kfState === 'between'
                    ? 'Keyframe an aktueller Position hinzufügen'
                    : 'Keyframe aktivieren & hier setzen'
              }
              aria-label={`Keyframe für ${label}`}
            >
              <Diamond
                className={`h-3 w-3 transition-colors ${
                  kfState === 'on'
                    ? 'fill-amber-300 text-amber-300 drop-shadow-[0_0_5px_rgba(251,191,36,0.9)]'
                    : kfState === 'between'
                      ? 'text-amber-300/80 hover:text-amber-200'
                      : 'text-zinc-600 hover:text-zinc-300'
                }`}
              />
            </button>
          )}
        </div>
      </div>
      <div className="relative flex items-center">
        {showTicks &&
          snapPoints!.map((sp) => {
            if (sp < min || sp > max) return null;
            const pct = ((sp - min) / rangeSpan) * 100;
            const isActive = Math.abs(value - sp) < 0.0005;
            return (
              <span
                key={sp}
                aria-hidden="true"
                className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors ${
                  isActive
                    ? 'h-2.5 w-0.5 bg-[var(--qc-accent)]'
                    : 'h-2 w-px bg-white/30'
                }`}
                style={{ left: `${pct}%` }}
              />
            );
          })}
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.max(min, Math.min(max, value))}
          onPointerDown={(e) => {
            altHeldRef.current = e.altKey;
            onStart?.();
          }}
          onPointerMove={(e) => {
            altHeldRef.current = e.altKey;
          }}
          onChange={(e) => handleRangeChange(Number(e.target.value))}
          className="studio-range relative z-10 w-full"
        />
      </div>
    </div>
  );
};

export const Inspector: React.FC<InspectorProps> = ({
  activeTab,
  setActiveTab,
  project,
  selectedClip,
  selectedClipCount,
  selectedPopupId,
  selectedSubtitleId,
  playheadTime,
  onSeek,
  onSnapshotHistory,
  onUpdateClip,
  onResetTransform,
  onUpdateSubtitlesSettings,
  onAddSubtitleItem,
  onUpdateSubtitleItem,
  onDeleteSubtitleItem,
  onImportSubtitles,
  onAddPopup,
  onUpdatePopup,
  onDeletePopup,
  onSelectPopup,
  onSelectSubtitle,
  customEffects = [],
  luts = [],
  keyframePrefabs = [],
  onSaveKeyframePrefab,
  onApplyKeyframePrefab,
  onRenameKeyframePrefab,
  onDeleteKeyframePrefab,
  proBusy = false,
  proTask = null,
  onUploadLut,
  onFreezeFrame,
  onReverseClip,
  onStabilizeClip,
  onOpenCropZoom,
  onOpenEffectCreator,
}) => {
  const [transCat, setTransCat] = useState<TransitionCategory>('basis');
  const [kfProp, setKfProp] = useState<KeyframeProperty>('scale');
  const [kfEasing, setKfEasing] = useState<KeyframeEasing>('ease-in-out');
  const [prefabNameDraft, setPrefabNameDraft] = useState('');
  const [prefabApplyMode, setPrefabApplyMode] = useState<KeyframePrefabApplyMode>('scale');
  const [prefabBusy, setPrefabBusy] = useState(false);
  const [editingPrefabId, setEditingPrefabId] = useState<string | null>(null);
  const [editingPrefabName, setEditingPrefabName] = useState('');
  const [showTemplates, setShowTemplates] = useState(true);
  const [colorSubTab, setColorSubTab] = useState<'basic' | 'chroma' | 'pro'>('basic');
  const [sliderSnapEnabled, setSliderSnapEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('quickcut.inspector.snap');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleSliderSnap = () => {
    setSliderSnapEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('quickcut.inspector.snap', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const lutInputRef = useRef<HTMLInputElement | null>(null);

  const isVideo = selectedClip?.kind === 'video';
  const isAudio = selectedClip?.kind === 'audio';
  const vClip = isVideo ? (selectedClip as VideoClip) : null;
  const selectedPopup = project.popups.find((p) => p.id === selectedPopupId) ?? null;

  // Context-aware tabs tailored to the selected item type
  const tabs = useMemo<Array<{ id: InspectorTab; label: string }>>(() => {
    if (isVideo) {
      return [
        { id: 'clip', label: 'Clip' },
        { id: 'keyframes', label: 'Keys' },
        { id: 'fx', label: 'FX' },
        { id: 'color', label: 'Farbe' },
        { id: 'audio', label: 'Audio' },
        { id: 'popups', label: 'Pop-ups' },
      ];
    }
    if (isAudio) {
      return [
        { id: 'audio', label: 'Audio' },
        { id: 'popups', label: 'Pop-ups' },
        { id: 'subtitles', label: 'UT' },
      ];
    }
    if (selectedPopupId) {
      return [
        { id: 'popups', label: 'Pop-ups' },
        { id: 'subtitles', label: 'UT' },
      ];
    }
    if (selectedSubtitleId) {
      return [
        { id: 'subtitles', label: 'Untertitel' },
        { id: 'popups', label: 'Pop-ups' },
      ];
    }
    return [
      { id: 'popups', label: 'Pop-ups' },
      { id: 'subtitles', label: 'Untertitel' },
    ];
  }, [isVideo, isAudio, selectedPopupId, selectedSubtitleId]);

  // If the current tab isn't in the context tab set, fall back gracefully to the first available tab
  const effectiveTab: InspectorTab = tabs.some((t) => t.id === activeTab)
    ? activeTab
    : tabs[0].id;

  const contextHeader = useMemo(() => {
    if (vClip) {
      if (vClip.isAdjustmentLayer) {
        return {
          icon: <Sparkles className="h-3.5 w-3.5 text-purple-300" />,
          title: vClip.name || 'Einstellungsebene',
          subtitle: `Einstellungsebene${selectedClipCount > 1 ? ` · ${selectedClipCount} ausgewählt` : ''}`,
          badge: 'bg-purple-500/20 text-purple-200',
        };
      }
      return {
        icon: <Film className="h-3.5 w-3.5 text-indigo-300" />,
        title: vClip.name,
        subtitle: `Video-Clip${selectedClipCount > 1 ? ` · ${selectedClipCount} ausgewählt` : ''}`,
        badge: 'bg-indigo-500/20 text-indigo-200',
      };
    }
    if (isAudio && selectedClip) {
      return {
        icon: <Music className="h-3.5 w-3.5 text-teal-300" />,
        title: selectedClip.name,
        subtitle: `Audio-Clip${selectedClipCount > 1 ? ` · ${selectedClipCount} ausgewählt` : ''}`,
        badge: 'bg-teal-500/20 text-teal-200',
      };
    }
    if (selectedPopup) {
      return {
        icon: <Sparkles className="h-3.5 w-3.5 text-rose-300" />,
        title: selectedPopup.text || 'Pop-up',
        subtitle: 'Pop-up Vorlage',
        badge: 'bg-rose-500/20 text-rose-200',
      };
    }
    if (selectedSubtitleId) {
      return {
        icon: <Subtitles className="h-3.5 w-3.5 text-amber-300" />,
        title: project.subtitles.trackName || 'Untertitel',
        subtitle: 'Untertitel-Element',
        badge: 'bg-amber-500/20 text-amber-200',
      };
    }
    return {
      icon: <Sparkles className="h-3.5 w-3.5 text-zinc-400" />,
      title: 'Vorlagen & Overlays',
      subtitle: 'Kein Clip ausgewählt',
      badge: 'bg-zinc-500/15 text-zinc-300',
    };
  }, [vClip, isAudio, selectedClip, selectedClipCount, selectedPopup, selectedSubtitleId, project.subtitles.trackName]);

  const applyPipPreset = (preset: 'tr' | 'br' | 'tl') => {
    if (!vClip) return;
    onSnapshotHistory();
    const pos =
      preset === 'tr'
        ? { xPct: 80, yPct: 22 }
        : preset === 'br'
          ? { xPct: 80, yPct: 78 }
          : { xPct: 20, yPct: 22 };
    onUpdateClip(vClip.id, { ...pos, scale: 0.34, rotation: 0 }, false);
  };

  const updateAudioFx = (patch: Partial<AudioFxSettings>, recordHistory = false) => {
    if (!selectedClip) return;
    const current = resolveAudioFx(selectedClip.audioFx);
    onUpdateClip(
      selectedClip.id,
      { audioFx: { ...current, ...patch } },
      recordHistory
    );
  };

  const addOrUpdateKeyframe = (prop: KeyframeProperty, value: number) => {
    if (!vClip) return;
    const clipDur = getClipDuration(vClip);
    const localTime = Math.round(Math.max(0, Math.min(clipDur, playheadTime - vClip.start)) * 100) / 100;
    const existing = vClip.keyframes ?? [];
    const matchIdx = existing.findIndex(
      (k) => k.property === prop && Math.abs(k.time - localTime) < 0.08
    );
    let next: ClipKeyframe[];
    if (matchIdx >= 0) {
      next = existing.map((k, idx) =>
        idx === matchIdx ? { ...k, value, easing: kfEasing } : k
      );
    } else {
      next = [
        ...existing,
        {
          id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time: localTime,
          property: prop,
          value,
          easing: kfEasing,
        },
      ];
    }
    next.sort((a, b) => a.time - b.time);
    onUpdateClip(vClip.id, { keyframes: next }, true);
  };

  const getCurrentPropValue = (clip: VideoClip, prop: KeyframeProperty): number => {
    const localT = Math.max(0, Math.min(getClipDuration(clip), playheadTime - clip.start));
    const ev = evaluateClipKeyframes(clip, localT);
    return ev[prop];
  };

  const activeAudioFx = resolveAudioFx(selectedClip?.audioFx);
  const clipDuration = vClip ? getClipDuration(vClip) : 0;
  const clipLocalTime = vClip
    ? Math.max(0, Math.min(clipDuration, playheadTime - vClip.start))
    : 0;
  const evaluated = vClip ? evaluateClipKeyframes(vClip, clipLocalTime) : null;

  const toggleSingleKeyframe = (prop: KeyframeProperty) => {
    if (!vClip || !evaluated) return;
    const next = toggleKeyframeList(
      vClip.keyframes ?? [],
      clipLocalTime,
      prop,
      evaluated[prop],
      kfEasing
    );
    onUpdateClip(vClip.id, { keyframes: next }, true);
  };

  const updateAnimatedSlider = (prop: KeyframeProperty, value: number) => {
    if (!vClip) return;
    const patch = buildAutoKeyframePatch(vClip, clipLocalTime, { [prop]: value }, kfEasing);
    onUpdateClip(vClip.id, patch, false);
  };

  const toggleGroupKeyframes = (props: KeyframeProperty[]) => {
    if (!vClip || !evaluated) return;
    const existing = vClip.keyframes ?? [];
    const allOn = props.every((prop) =>
      existing.some((k) => k.property === prop && Math.abs(k.time - clipLocalTime) <= KF_TIME_EPS)
    );
    let next = existing;
    if (allOn) {
      next = existing.filter(
        (k) => !(props.includes(k.property) && Math.abs(k.time - clipLocalTime) <= KF_TIME_EPS)
      );
    } else {
      for (const prop of props) {
        next = upsertKeyframeList(next, clipLocalTime, prop, evaluated[prop], kfEasing);
      }
    }
    onUpdateClip(vClip.id, { keyframes: next }, true);
  };

  const jumpKeyframe = (direction: -1 | 1, props?: KeyframeProperty[]) => {
    if (!vClip) return;
    const times = getKeyframeTimes(vClip, props);
    if (times.length === 0) return;
    if (direction < 0) {
      const prev = [...times].reverse().find((t) => t < clipLocalTime - KF_TIME_EPS);
      if (prev !== undefined) onSeek(vClip.start + prev);
    } else {
      const next = times.find((t) => t > clipLocalTime + KF_TIME_EPS);
      if (next !== undefined) onSeek(vClip.start + next);
    }
  };

  const applyKeyframePreset = (preset: 'ken-burns-in' | 'ken-burns-out' | 'fade-in' | 'pan-lr') => {
    if (!vClip) return;
    const endT = Math.round(clipDuration * 100) / 100;
    let kfs: ClipKeyframe[] = [];
    if (preset === 'ken-burns-in') {
      kfs = [
        { id: `kf_${Date.now()}_1`, time: 0, property: 'scale', value: 1.0, easing: 'ease-in-out' },
        { id: `kf_${Date.now()}_2`, time: endT, property: 'scale', value: 1.18, easing: 'ease-in-out' },
      ];
    } else if (preset === 'ken-burns-out') {
      kfs = [
        { id: `kf_${Date.now()}_1`, time: 0, property: 'scale', value: 1.2, easing: 'ease-in-out' },
        { id: `kf_${Date.now()}_2`, time: endT, property: 'scale', value: 1.0, easing: 'ease-in-out' },
      ];
    } else if (preset === 'fade-in') {
      const mid = Math.min(1.0, Math.max(0.3, endT * 0.35));
      kfs = [
        { id: `kf_${Date.now()}_1`, time: 0, property: 'opacity', value: 0, easing: 'ease-out' },
        { id: `kf_${Date.now()}_2`, time: Math.round(mid * 100) / 100, property: 'opacity', value: 1, easing: 'ease-out' },
      ];
    } else {
      kfs = [
        { id: `kf_${Date.now()}_1`, time: 0, property: 'scale', value: 1.16, easing: 'ease-in-out' },
        { id: `kf_${Date.now()}_2`, time: 0, property: 'xPct', value: 44, easing: 'ease-in-out' },
        { id: `kf_${Date.now()}_3`, time: endT, property: 'xPct', value: 56, easing: 'ease-in-out' },
      ];
    }
    const propSet = new Set(kfs.map((k) => k.property));
    const kept = (vClip.keyframes ?? []).filter((k) => !propSet.has(k.property));
    const merged = [...kept, ...kfs].sort((a, b) => a.time - b.time);
    onUpdateClip(vClip.id, { keyframes: merged }, true);
  };

  const renderKeyframeNavBar = (props: KeyframeProperty[], label: string) => {
    if (!vClip) return null;
    const times = getKeyframeTimes(vClip, props);
    const hasPrev = times.some((t) => t < clipLocalTime - KF_TIME_EPS);
    const hasNext = times.some((t) => t > clipLocalTime + KF_TIME_EPS);
    const hasOn = times.some((t) => Math.abs(t - clipLocalTime) <= KF_TIME_EPS);
    const hasAny = times.length > 0;

    return (
      <div className="studio-surface flex items-center justify-between gap-2 rounded-xl px-2.5 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => jumpKeyframe(-1, props)}
            className="studio-btn flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-25 cursor-pointer"
            title="Vorheriger Keyframe"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => toggleGroupKeyframes(props)}
            className={`flex h-6 items-center gap-1 rounded-md px-2 text-[10px] font-semibold transition-all cursor-pointer ${
              hasOn
                ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-300/60'
                : hasAny
                  ? 'studio-btn text-amber-200/80'
                  : 'studio-btn text-zinc-300'
            }`}
            title={`Alle ${label}-Keyframes bei ${clipLocalTime.toFixed(2)}s umschalten`}
          >
            <Diamond className={`h-2.5 w-2.5 ${hasOn ? 'fill-amber-300 text-amber-300' : ''}`} />
            {hasOn ? 'Entfernen' : 'Keyframe'}
          </button>
          <button
            type="button"
            disabled={!hasNext}
            onClick={() => jumpKeyframe(1, props)}
            className="studio-btn flex h-6 w-6 items-center justify-center rounded-md disabled:opacity-25 cursor-pointer"
            title="Nächster Keyframe"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <span className="font-mono text-[10px] tabular-nums text-zinc-400 shrink-0">
          {clipLocalTime.toFixed(2)}s
        </span>
      </div>
    );
  };

  return (
    <aside className="studio-panel flex h-full w-full shrink-0 flex-col overflow-hidden select-none">
      {/* Context badge header */}
      <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${contextHeader.badge}`}>
          {contextHeader.icon}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-zinc-100">{contextHeader.title}</p>
          <p className="text-[10px] text-zinc-500">{contextHeader.subtitle}</p>
        </div>
        {vClip && (
          <button
            type="button"
            onClick={() => onResetTransform(vClip.id)}
            className="studio-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-300 cursor-pointer"
            title="Position & Größe zurücksetzen"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        )}
      </div>

      {/* Context-aware segmented tab bar */}
      <div className="px-3 pb-2">
        <div className="studio-well flex items-center gap-0.5 overflow-x-auto rounded-xl p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                effectiveTab === tab.id ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 pb-4 pt-1 space-y-3.5">
        {/* ---- CLIP TAB (Video only — Filmora-style inline keyframes) ---- */}
        {effectiveTab === 'clip' && vClip && evaluated && (
          <div className="space-y-3">
            {renderKeyframeNavBar(TRANSFORM_KF_PROPS, 'Transform')}

            <div className="space-y-2">
              <span className="text-[11px] font-semibold text-zinc-300">Bild-in-Bild Presets</span>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: 'tr', label: 'Oben-R' },
                  { id: 'br', label: 'Unten-R' },
                  { id: 'tl', label: 'Oben-L' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyPipPreset(p.id as 'tr' | 'br' | 'tl')}
                    className="studio-btn rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => onResetTransform(vClip.id)}
                  className="studio-btn rounded-lg py-1.5 text-[10px] font-semibold text-zinc-400 cursor-pointer"
                >
                  Voll
                </button>
              </div>
            </div>

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between gap-2 pb-0.5">
                <span className="text-[11px] font-semibold text-zinc-200">Transformation</span>
                <button
                  type="button"
                  onClick={toggleSliderSnap}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                    sliderSnapEnabled ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                  }`}
                  title="Regler an Standardwerten einrasten (Alt halten zum vorübergehenden Umgehen)"
                >
                  <Magnet className="h-3 w-3" />
                  {sliderSnapEnabled ? 'Einrasten an' : 'Einrasten aus'}
                </button>
              </div>
              <SliderRow
                label="Position X"
                valueLabel={`${evaluated.xPct.toFixed(0)}%`}
                min={-100}
                max={200}
                inputMin={-500}
                inputMax={500}
                step={1}
                value={evaluated.xPct}
                snapPoints={[0, 50, 100]}
                snapEnabled={sliderSnapEnabled}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(v) => updateAnimatedSlider('xPct', v)}
                kfState={getKeyframeState(vClip, clipLocalTime, 'xPct')}
                onToggleKf={() => toggleSingleKeyframe('xPct')}
              />
              <SliderRow
                label="Position Y"
                valueLabel={`${evaluated.yPct.toFixed(0)}%`}
                min={-100}
                max={200}
                inputMin={-500}
                inputMax={500}
                step={1}
                value={evaluated.yPct}
                snapPoints={[0, 50, 100]}
                snapEnabled={sliderSnapEnabled}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(v) => updateAnimatedSlider('yPct', v)}
                kfState={getKeyframeState(vClip, clipLocalTime, 'yPct')}
                onToggleKf={() => toggleSingleKeyframe('yPct')}
              />
              <SliderRow
                label="Skalierung"
                valueLabel={`${Math.round(evaluated.scale * 100)}%`}
                min={0.1}
                max={4.0}
                inputMin={0.01}
                inputMax={20.0}
                step={0.01}
                value={evaluated.scale}
                snapPoints={[0.5, 1.0, 1.5, 2.0, 3.0, 4.0]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(v) => updateAnimatedSlider('scale', v)}
                kfState={getKeyframeState(vClip, clipLocalTime, 'scale')}
                onToggleKf={() => toggleSingleKeyframe('scale')}
              />
              <SliderRow
                label="Rotation"
                valueLabel={`${evaluated.rotation.toFixed(0)}°`}
                min={-180}
                max={180}
                inputMin={-3600}
                inputMax={3600}
                step={1}
                value={evaluated.rotation}
                snapPoints={[-180, -90, -45, 0, 45, 90, 180]}
                snapEnabled={sliderSnapEnabled}
                unit="°"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(v) => updateAnimatedSlider('rotation', v)}
                kfState={getKeyframeState(vClip, clipLocalTime, 'rotation')}
                onToggleKf={() => toggleSingleKeyframe('rotation')}
              />
              <SliderRow
                label="Deckkraft"
                valueLabel={`${Math.round(evaluated.opacity * 100)}%`}
                min={0.0}
                max={1.0}
                step={0.01}
                value={evaluated.opacity}
                snapPoints={[0, 0.25, 0.5, 0.75, 1.0]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(v) => updateAnimatedSlider('opacity', v)}
                kfState={getKeyframeState(vClip, clipLocalTime, 'opacity')}
                onToggleKf={() => toggleSingleKeyframe('opacity')}
              />
              <p className="pt-0.5 text-[10px] leading-snug text-zinc-500">
                Wert rechts anklicken zum direkten Eintippen · <span className="text-amber-300">◆</span> für Keyframes · <span className="text-zinc-300">Alt</span> umgeht Einrasten.
              </p>
            </div>

            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <SpeedControl
                value={vClip.speed}
                onStart={onSnapshotHistory}
                onChange={(speed) => onUpdateClip(vClip.id, { speed }, false)}
                onCommit={(speed) => onUpdateClip(vClip.id, { speed }, true)}
              />
            </div>

            {onOpenCropZoom && !vClip.isAdjustmentLayer && (
              <button
                type="button"
                onClick={() => onOpenCropZoom(vClip.id)}
                className="studio-btn flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold text-zinc-100 hover:ring-1 hover:ring-[var(--qc-accent)] cursor-pointer"
              >
                <Crop className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                Zuschneiden &amp; Dynamischer Zoom
              </button>
            )}

            {!vClip.isAdjustmentLayer && (() => {
              const shadow: ClipShadowSettings = {
                ...DEFAULT_CLIP_SHADOW,
                ...(vClip.shadow ?? {}),
              };
              const updateShadow = (patch: Partial<ClipShadowSettings>, record = false) =>
                onUpdateClip(vClip.id, { shadow: { ...shadow, ...patch } }, record);
              const activePresetId = shadow.enabled
                ? CLIP_SHADOW_PRESETS.find(
                    (p) =>
                      p.settings.color.toLowerCase() === shadow.color.toLowerCase() &&
                      Math.abs(p.settings.opacity - shadow.opacity) < 0.02 &&
                      Math.abs(p.settings.blur - shadow.blur) < 1 &&
                      Math.abs(p.settings.offsetX - shadow.offsetX) < 1 &&
                      Math.abs(p.settings.offsetY - shadow.offsetY) < 1 &&
                      Math.abs(p.settings.spread - shadow.spread) < 1
                  )?.id
                : undefined;

              return (
                <div className="studio-surface space-y-2.5 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                      <span className="text-xs font-semibold text-zinc-100">Schattierung</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {shadow.enabled && (
                        <button
                          type="button"
                          onClick={() => {
                            onSnapshotHistory();
                            onUpdateClip(vClip.id, { shadow: { ...DEFAULT_CLIP_SHADOW, enabled: true } }, true);
                          }}
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                          title="Schattierung auf Standardwerte zurücksetzen"
                        >
                          Reset
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onSnapshotHistory();
                          updateShadow({ enabled: !shadow.enabled }, true);
                        }}
                        className={`rounded-md px-2.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                          shadow.enabled ? 'bg-[var(--qc-accent)] text-white' : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {shadow.enabled ? 'Aktiv' : 'Aus'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1">
                    {CLIP_SHADOW_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          onSnapshotHistory();
                          onUpdateClip(
                            vClip.id,
                            { shadow: { enabled: true, ...preset.settings } },
                            true
                          );
                        }}
                        className={`rounded-lg px-1 py-1.5 text-[10px] font-semibold transition cursor-pointer ${
                          activePresetId === preset.id ? 'studio-btn-active' : 'studio-btn text-zinc-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {shadow.enabled && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-zinc-300">Farbe</span>
                        <div className="flex items-center gap-1.5">
                          {['#000000', '#0f172a', '#ffffff', '#38bdf8', '#f59e0b'].map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => {
                                onSnapshotHistory();
                                updateShadow({ color: hex }, true);
                              }}
                              className={`h-5 w-5 rounded-md border transition cursor-pointer ${
                                shadow.color.toLowerCase() === hex
                                  ? 'border-white ring-1 ring-[var(--qc-accent)]'
                                  : 'border-white/20 hover:border-white/50'
                              }`}
                              style={{ backgroundColor: hex }}
                              title={hex}
                            />
                          ))}
                          <input
                            type="color"
                            value={shadow.color}
                            onChange={(e) => updateShadow({ color: e.target.value }, false)}
                            onBlur={(e) => updateShadow({ color: e.target.value }, true)}
                            className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                            title="Eigene Schattenfarbe wählen"
                          />
                        </div>
                      </div>

                      <SliderRow
                        label="Deckkraft"
                        valueLabel={`${Math.round(shadow.opacity * 100)}%`}
                        min={0}
                        max={1}
                        step={0.01}
                        value={shadow.opacity}
                        onStart={onSnapshotHistory}
                        onChange={(opacity) => updateShadow({ opacity }, false)}
                      />
                      <SliderRow
                        label="Weichheit"
                        valueLabel={`${Math.round(shadow.blur)} px`}
                        min={0}
                        max={120}
                        step={1}
                        value={shadow.blur}
                        onStart={onSnapshotHistory}
                        onChange={(blur) => updateShadow({ blur }, false)}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <SliderRow
                          label="Versatz X"
                          valueLabel={`${Math.round(shadow.offsetX)} px`}
                          min={-150}
                          max={150}
                          step={1}
                          value={shadow.offsetX}
                          onStart={onSnapshotHistory}
                          onChange={(offsetX) => updateShadow({ offsetX }, false)}
                        />
                        <SliderRow
                          label="Versatz Y"
                          valueLabel={`${Math.round(shadow.offsetY)} px`}
                          min={-150}
                          max={150}
                          step={1}
                          value={shadow.offsetY}
                          onStart={onSnapshotHistory}
                          onChange={(offsetY) => updateShadow({ offsetY }, false)}
                        />
                      </div>
                      <SliderRow
                        label="Ausbreitung"
                        valueLabel={`${Math.round(shadow.spread)} px`}
                        min={0}
                        max={80}
                        step={1}
                        value={shadow.spread}
                        onStart={onSnapshotHistory}
                        onChange={(spread) => updateShadow({ spread }, false)}
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {!vClip.isAdjustmentLayer && (onFreezeFrame || onReverseClip || onStabilizeClip) && (
              <div className="studio-surface space-y-2 rounded-xl p-3">
                <span className="text-[11px] font-semibold text-zinc-300">Pro-Clip-Aktionen</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {onFreezeFrame && (
                    <button
                      type="button"
                      disabled={proBusy}
                      onClick={() => onFreezeFrame(vClip.id)}
                      className="studio-btn flex flex-col items-center gap-1 rounded-lg py-2 px-1 text-[10px] font-semibold text-sky-200 disabled:opacity-45 cursor-pointer"
                      title="Standbild am Playhead erzeugen"
                    >
                      {proTask?.kind === 'freeze' && proTask.clipId === vClip.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                      ) : (
                        <Snowflake className="h-3.5 w-3.5 text-sky-400" />
                      )}
                      Standbild
                    </button>
                  )}
                  {onReverseClip && (
                    <button
                      type="button"
                      disabled={proBusy}
                      onClick={() => onReverseClip(vClip.id)}
                      className="studio-btn flex flex-col items-center gap-1 rounded-lg py-2 px-1 text-[10px] font-semibold text-zinc-200 disabled:opacity-45 cursor-pointer"
                      title="Clip rückwärts berechnen (FFmpeg)"
                    >
                      {proTask?.kind === 'reverse' && proTask.clipId === vClip.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5 text-sky-300" />
                      )}
                      Rückwärts
                    </button>
                  )}
                  {onStabilizeClip && (
                    <button
                      type="button"
                      disabled={proBusy}
                      onClick={() => onStabilizeClip(vClip.id)}
                      className="studio-btn flex flex-col items-center gap-1 rounded-lg py-2 px-1 text-[10px] font-semibold text-emerald-200 disabled:opacity-45 cursor-pointer"
                      title="Verwackeltes Video stabilisieren (FFmpeg vidstab/deshake)"
                    >
                      {proTask?.kind === 'stabilize' && proTask.clipId === vClip.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      Stabilisieren
                    </button>
                  )}
                </div>
                {proBusy && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center gap-1.5 text-[10px] font-medium text-amber-200">
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-300" />
                      <span className="truncate">{proTask?.label || 'FFmpeg berechnet den Clip…'}</span>
                    </div>
                    <div className="studio-well h-1.5 w-full overflow-hidden rounded-full">
                      <div className="qc-progress-indeterminate h-full rounded-full bg-gradient-to-r from-sky-400 via-[var(--qc-accent)] to-amber-300" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ---- KEYFRAMES TAB (Manager, Quick Presets & Easing) ---- */}
        {effectiveTab === 'keyframes' && vClip && evaluated && (
          <div className="space-y-3">
            {renderKeyframeNavBar(TRANSFORM_KF_PROPS, 'Transform')}

            {/* Quick Filmora-style motion presets */}
            <div className="studio-surface space-y-2 rounded-xl p-3">
              <span className="text-[11px] font-semibold text-zinc-200">Schnell-Presets</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyKeyframePreset('ken-burns-in')}
                  className="studio-btn rounded-lg px-2 py-1.5 text-[10px] font-semibold cursor-pointer"
                >
                  Ken Burns Rein
                </button>
                <button
                  type="button"
                  onClick={() => applyKeyframePreset('ken-burns-out')}
                  className="studio-btn rounded-lg px-2 py-1.5 text-[10px] font-semibold cursor-pointer"
                >
                  Ken Burns Raus
                </button>
                <button
                  type="button"
                  onClick={() => applyKeyframePreset('fade-in')}
                  className="studio-btn rounded-lg px-2 py-1.5 text-[10px] font-semibold cursor-pointer"
                >
                  Sanft Einblenden
                </button>
                <button
                  type="button"
                  onClick={() => applyKeyframePreset('pan-lr')}
                  className="studio-btn rounded-lg px-2 py-1.5 text-[10px] font-semibold cursor-pointer"
                >
                  Schwenk L → R
                </button>
              </div>
            </div>

            {/* Cross-project user Keyframe-Prefabs (no built-in templates) */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                  <Bookmark className="h-3.5 w-3.5 text-amber-300" />
                  Keyframe-Prefabs
                  {keyframePrefabs.length > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                      ({keyframePrefabs.length})
                    </span>
                  )}
                </span>
                {keyframePrefabs.length > 0 && (
                  <div className="studio-well flex items-center rounded-lg p-0.5 text-[9px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setPrefabApplyMode('scale')}
                      className={`rounded-md px-1.5 py-0.5 cursor-pointer ${
                        prefabApplyMode === 'scale'
                          ? 'bg-zinc-700/90 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                      title="Keyframes proportional auf die Ziel-Clip-Länge skalieren"
                    >
                      Skalieren
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrefabApplyMode('exact')}
                      className={`rounded-md px-1.5 py-0.5 cursor-pointer ${
                        prefabApplyMode === 'exact'
                          ? 'bg-zinc-700/90 text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                      title="Originale Zeitabstände in Sekunden übernehmen"
                    >
                      Original
                    </button>
                  </div>
                )}
              </div>

              {/* Save current clip's keyframes as a reusable prefab */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={prefabNameDraft}
                  maxLength={80}
                  onChange={(e) => setPrefabNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !prefabBusy &&
                      prefabNameDraft.trim() &&
                      (vClip.keyframes?.length ?? 0) > 0 &&
                      onSaveKeyframePrefab
                    ) {
                      e.preventDefault();
                      setPrefabBusy(true);
                      void onSaveKeyframePrefab(vClip.id, prefabNameDraft).then((ok) => {
                        if (ok) setPrefabNameDraft('');
                        setPrefabBusy(false);
                      });
                    }
                  }}
                  placeholder="Prefab-Name…"
                  className="studio-well min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-[var(--qc-accent)]"
                  aria-label="Name für neues Keyframe-Prefab"
                />
                <button
                  type="button"
                  disabled={
                    prefabBusy ||
                    !prefabNameDraft.trim() ||
                    (vClip.keyframes?.length ?? 0) === 0 ||
                    !onSaveKeyframePrefab
                  }
                  onClick={() => {
                    if (!onSaveKeyframePrefab) return;
                    setPrefabBusy(true);
                    void onSaveKeyframePrefab(vClip.id, prefabNameDraft).then((ok) => {
                      if (ok) setPrefabNameDraft('');
                      setPrefabBusy(false);
                    });
                  }}
                  className="studio-btn shrink-0 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                  title={
                    (vClip.keyframes?.length ?? 0) === 0
                      ? 'Setze zuerst mindestens einen Keyframe auf diesem Clip'
                      : `Alle ${vClip.keyframes?.length ?? 0} Keyframes projektübergreifend speichern`
                  }
                >
                  Speichern
                </button>
              </div>

              {keyframePrefabs.length === 0 ? (
                <p className="text-[10.5px] leading-relaxed text-zinc-500">
                  Noch keine Prefabs gespeichert. Deine gespeicherten Keyframes stehen hier projektübergreifend bereit.
                </p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {keyframePrefabs.map((prefab) => {
                    const isEditing = editingPrefabId === prefab.id;
                    const propSummary = prefab.properties
                      .map((p) => KEYFRAME_PROPERTY_LABELS[p] ?? p)
                      .join(', ');
                    return (
                      <div
                        key={prefab.id}
                        className="studio-well rounded-lg px-2.5 py-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          {isEditing ? (
                            <div className="flex min-w-0 flex-1 items-center gap-1">
                              <input
                                type="text"
                                autoFocus
                                maxLength={80}
                                value={editingPrefabName}
                                onChange={(e) => setEditingPrefabName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && editingPrefabName.trim() && onRenameKeyframePrefab) {
                                    e.preventDefault();
                                    void onRenameKeyframePrefab(prefab.id, editingPrefabName).then((ok) => {
                                      if (ok) setEditingPrefabId(null);
                                    });
                                  } else if (e.key === 'Escape') {
                                    setEditingPrefabId(null);
                                  }
                                }}
                                className="min-w-0 flex-1 rounded bg-black/50 px-1.5 py-0.5 text-[11px] text-zinc-100 outline-none ring-1 ring-[var(--qc-accent)]"
                                aria-label="Prefab umbenennen"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (!editingPrefabName.trim() || !onRenameKeyframePrefab) return;
                                  void onRenameKeyframePrefab(prefab.id, editingPrefabName).then((ok) => {
                                    if (ok) setEditingPrefabId(null);
                                  });
                                }}
                                className="text-emerald-400 hover:text-emerald-300 cursor-pointer p-0.5"
                                title="Name speichern"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPrefabId(null)}
                                className="text-zinc-500 hover:text-zinc-300 cursor-pointer p-0.5"
                                title="Abbrechen"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[11px] font-semibold text-zinc-100">
                                  {prefab.name}
                                </div>
                                <div className="truncate text-[9.5px] text-zinc-400">
                                  {prefab.keyframes.length} Keys · {propSummary} ·{' '}
                                  <span className="font-mono tabular-nums">
                                    {prefab.sourceDuration.toFixed(1)}s
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onApplyKeyframePrefab?.(prefab, prefabApplyMode)}
                                  className="studio-btn rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer"
                                  title={
                                    selectedClipCount > 1
                                      ? `Auf ${selectedClipCount} ausgewählte Clips anwenden`
                                      : 'Auf ausgewählten Clip anwenden (überschreibt nur die enthaltenen Eigenschaften)'
                                  }
                                >
                                  Anwenden
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPrefabId(prefab.id);
                                    setEditingPrefabName(prefab.name);
                                  }}
                                  className="rounded p-1 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                                  title="Umbenennen"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void onDeleteKeyframePrefab?.(prefab.id)}
                                  className="rounded p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                                  title="Prefab löschen"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <Diamond className="h-3.5 w-3.5" />
                  Manuell setzen
                </span>
                <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                  {clipLocalTime.toFixed(2)}s / {clipDuration.toFixed(2)}s
                </span>
              </div>

              {/* Property pills */}
              <div className="flex flex-wrap gap-1">
                {KF_PROPS.map((prop) => {
                  const st = getKeyframeState(vClip, clipLocalTime, prop.id);
                  return (
                    <button
                      key={prop.id}
                      type="button"
                      onClick={() => setKfProp(prop.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                        kfProp === prop.id ? 'studio-btn-active' : 'studio-well text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {st !== 'none' && (
                        <span
                          className={`h-1.5 w-1.5 rotate-45 ${
                            st === 'on' ? 'bg-amber-300' : 'bg-amber-300/50'
                          }`}
                        />
                      )}
                      {prop.label}
                    </button>
                  );
                })}
              </div>

              {/* Value slider for the active property */}
              {(() => {
                const spec = KF_PROPS.find((p) => p.id === kfProp)!;
                const val = getCurrentPropValue(vClip, kfProp);
                const isPct = spec.unit === '%';
                const displayVal =
                  kfProp === 'scale'
                    ? `${val.toFixed(2)}x`
                    : isPct && kfProp !== 'xPct' && kfProp !== 'yPct'
                      ? `${Math.round(val * 100)}%`
                      : kfProp === 'brightness' || kfProp === 'contrast' || kfProp === 'saturation'
                        ? val.toFixed(2)
                        : `${val.toFixed(kfProp === 'blur' ? 1 : 0)}${spec.unit}`;
                return (
                  <SliderRow
                    label={spec.label}
                    valueLabel={displayVal}
                    min={spec.min}
                    max={spec.max}
                    inputMin={spec.inputMin}
                    inputMax={spec.inputMax}
                    step={spec.step}
                    value={val}
                    onStart={onSnapshotHistory}
                    onChange={(nextVal) => updateAnimatedSlider(kfProp, nextVal)}
                    kfState={getKeyframeState(vClip, clipLocalTime, kfProp)}
                    onToggleKf={() => toggleSingleKeyframe(kfProp)}
                  />
                );
              })()}

              {/* Easing selector */}
              <div className="space-y-1">
                <label className="text-[10px] text-zinc-400">Bewegungskurve (Easing)</label>
                <select
                  value={kfEasing}
                  onChange={(e) => setKfEasing(e.target.value as KeyframeEasing)}
                  className="studio-well w-full rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 outline-none"
                >
                  {KF_EASINGS.map((e) => (
                    <option key={e.id} value={e.id} className="bg-[#16161f]">
                      {e.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => addOrUpdateKeyframe(kfProp, getCurrentPropValue(vClip, kfProp))}
                className="studio-btn-primary flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold cursor-pointer"
              >
                <Diamond className="h-3 w-3 fill-current" />
                Keyframe bei {clipLocalTime.toFixed(2)}s setzen
              </button>

              {/* Mini Keyframe track bar */}
              <div className="studio-well relative h-7 rounded-lg px-2">
                <div className="absolute inset-x-2 top-1/2 h-[2px] -translate-y-1/2 rounded-full bg-zinc-800" />
                <div
                  className="absolute top-0.5 bottom-0.5 w-[2px] bg-[var(--qc-accent)]"
                  style={{ left: `${Math.max(2, Math.min(98, (clipLocalTime / Math.max(0.1, clipDuration)) * 100))}%` }}
                />
                {(vClip.keyframes ?? []).map((kf) => {
                  const pct = Math.max(2, Math.min(98, (kf.time / Math.max(0.1, clipDuration)) * 100));
                  const isAtPlayhead = Math.abs(kf.time - clipLocalTime) <= KF_TIME_EPS;
                  return (
                    <button
                      key={kf.id}
                      type="button"
                      onClick={() => onSeek(vClip.start + kf.time)}
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 transition-transform hover:scale-125 cursor-pointer ${
                        isAtPlayhead
                          ? 'h-3 w-3 bg-amber-200 shadow-[0_0_10px_rgba(251,191,36,1)]'
                          : 'h-2 w-2 bg-amber-400/80 shadow-[0_0_6px_rgba(251,191,36,0.7)]'
                      }`}
                      style={{ left: `${pct}%` }}
                      title={`${kf.property} · ${kf.time.toFixed(2)}s`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Keyframe list */}
            <div className="studio-surface space-y-2 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-200">
                  Alle Keyframes ({vClip.keyframes?.length ?? 0})
                </span>
                {(vClip.keyframes?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => onUpdateClip(vClip.id, { keyframes: [] }, true)}
                    className="text-[10px] text-zinc-500 hover:text-rose-400 cursor-pointer"
                  >
                    Alle löschen
                  </button>
                )}
              </div>

              {(vClip.keyframes?.length ?? 0) === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  Nutze die <span className="text-amber-300">◆</span> Symbole direkt neben den Reglern in <b>Clip</b> oder <b>Farbe</b> – oder ziehe Keyframes direkt auf dem Clip in der Timeline.
                </p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {[...(vClip.keyframes ?? [])]
                    .sort((a, b) => a.time - b.time)
                    .map((kf) => {
                      const spec = KF_PROPS.find((p) => p.id === kf.property);
                      const isPct = kf.property === 'opacity' || kf.property === 'vignette';
                      const formattedVal =
                        kf.property === 'scale'
                          ? `${kf.value.toFixed(2)}x`
                          : isPct
                            ? `${Math.round(kf.value * 100)}%`
                            : kf.property === 'brightness' || kf.property === 'contrast' || kf.property === 'saturation'
                              ? kf.value.toFixed(2)
                              : `${kf.value.toFixed(kf.property === 'blur' ? 1 : 0)}${spec?.unit ?? ''}`;
                      return (
                        <div
                          key={kf.id}
                          className="studio-well flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]"
                        >
                          <button
                            type="button"
                            onClick={() => onSeek(vClip.start + kf.time)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                          >
                            <span className="h-2 w-2 shrink-0 rotate-45 bg-amber-300" />
                            <span className="truncate font-medium text-zinc-200">
                              {spec?.label ?? kf.property}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                              {formattedVal}
                            </span>
                          </button>
                          <span className="font-mono text-[10px] tabular-nums text-zinc-500 shrink-0">
                            {kf.time.toFixed(2)}s
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = (vClip.keyframes ?? []).filter((x) => x.id !== kf.id);
                              onUpdateClip(vClip.id, { keyframes: next }, true);
                            }}
                            className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                            title="Keyframe löschen"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---- ÜBERGANG & ANIMATION TAB ---- */}
        {effectiveTab === 'fx' && vClip && (
          <div className="space-y-3.5">
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Übergang (50)</span>
                <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                  {vClip.transitionDuration.toFixed(2)}s
                </span>
              </div>

              <SliderRow
                label="Dauer"
                valueLabel={`${vClip.transitionDuration.toFixed(2)}s`}
                min={0.15}
                max={2.5}
                inputMin={0.05}
                inputMax={10.0}
                step={0.05}
                value={vClip.transitionDuration}
                unit="s"
                precision={2}
                onStart={onSnapshotHistory}
                onChange={(transitionDuration) =>
                  onUpdateClip(vClip.id, { transitionDuration }, false)
                }
              />

              <div className="flex flex-wrap gap-1.5">
                {TRANSITION_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTransCat(cat.id)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold cursor-pointer ${
                      transCat === cat.id
                        ? 'studio-tab-active'
                        : 'studio-well text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {TRANSITIONS.filter((tr) => tr.category === transCat).map((tr) => (
                  <button
                    key={tr.id}
                    type="button"
                    draggable={false}
                    onPointerDown={(e) =>
                      startPointerDrag(
                        e,
                        {
                          type: 'template',
                          kind: 'transition',
                          id: tr.id,
                          label: tr.label,
                          color: '#6366f1',
                        },
                        { allowFromButton: true }
                      )
                    }
                    onClick={() =>
                      onUpdateClip(vClip.id, { transitionIn: tr.id as TransitionType }, true)
                    }
                    className={`truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium cursor-grab active:cursor-grabbing touch-none ${
                      vClip.transitionIn === tr.id ? 'studio-btn-active' : 'studio-btn'
                    }`}
                    title="Klicken oder auf einen Video-Clip ziehen"
                  >
                    {tr.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <span className="text-xs font-semibold text-zinc-100">Clip-Animationen (20)</span>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Einblendung (In)</label>
                <select
                  value={vClip.animIn}
                  onChange={(e) =>
                    onUpdateClip(vClip.id, { animIn: e.target.value as ClipAnimationType }, true)
                  }
                  className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                >
                  {CLIP_ANIMATIONS.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[#16161f]">
                      {a.group !== 'Keine' ? `${a.group} · ` : ''}
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Ausblendung (Out)</label>
                <select
                  value={vClip.animOut}
                  onChange={(e) =>
                    onUpdateClip(vClip.id, { animOut: e.target.value as ClipAnimationType }, true)
                  }
                  className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                >
                  {CLIP_ANIMATIONS.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[#16161f]">
                      {a.group !== 'Keine' ? `${a.group} · ` : ''}
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>

              <SliderRow
                label="Animationsdauer"
                valueLabel={`${vClip.animDuration.toFixed(2)}s`}
                min={0.15}
                max={2.0}
                inputMin={0.05}
                inputMax={10.0}
                step={0.05}
                value={vClip.animDuration}
                unit="s"
                precision={2}
                onStart={onSnapshotHistory}
                onChange={(animDuration) => onUpdateClip(vClip.id, { animDuration }, false)}
              />
            </div>

            {/* Applied Quick Effects */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Layers className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                  Angewendete Effekte ({vClip.appliedEffects?.length ?? 0})
                </span>
                {onOpenEffectCreator && (
                  <button
                    type="button"
                    onClick={onOpenEffectCreator}
                    className="studio-btn rounded-md px-2 py-0.5 text-[10px] font-semibold text-[var(--qc-accent)] cursor-pointer"
                  >
                    + Baukasten
                  </button>
                )}
              </div>

              {(vClip.appliedEffects?.length ?? 0) === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  Ziehe einen Effekt aus dem Tab <b>Effekte</b> im Medienlager auf diesen Clip.
                </p>
              ) : (
                <div className="space-y-2">
                  {(vClip.appliedEffects ?? []).map((inst) => {
                    const fxDef = customEffects.find((f) => f.id === inst.effectId);
                    return (
                      <div key={inst.id} className="studio-well rounded-lg p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: fxDef?.accentHex ?? 'var(--qc-accent)' }}
                            />
                            <span className="truncate text-[11px] font-semibold text-zinc-100">{inst.name}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const next = (vClip.appliedEffects ?? []).map((x) =>
                                  x.id === inst.id ? { ...x, enabled: !x.enabled } : x
                                );
                                onUpdateClip(vClip.id, { appliedEffects: next }, true);
                              }}
                              className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                              title={inst.enabled ? 'Deaktivieren' : 'Aktivieren'}
                            >
                              {inst.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 opacity-50" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = (vClip.appliedEffects ?? []).filter((x) => x.id !== inst.id);
                                onUpdateClip(vClip.id, { appliedEffects: next }, true);
                              }}
                              className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                              title="Effekt entfernen"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <SliderRow
                          label="Stärke"
                          valueLabel={`${Math.round(inst.intensity * 100)}%`}
                          min={0}
                          max={1}
                          step={0.02}
                          value={inst.intensity}
                          onStart={onSnapshotHistory}
                          onChange={(intensity) => {
                            const next = (vClip.appliedEffects ?? []).map((x) =>
                              x.id === inst.id ? { ...x, intensity } : x
                            );
                            onUpdateClip(vClip.id, { appliedEffects: next }, false);
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---- FARBFILTER, CHROMA KEY & PRO GRADING TAB ---- */}
        {effectiveTab === 'color' && vClip && evaluated && (
          <div className="space-y-3">
            {/* Sub-tab switcher */}
            <div className="studio-well grid grid-cols-3 gap-0.5 rounded-xl p-1">
              {(
                [
                  { id: 'basic', label: 'Basis' },
                  { id: 'chroma', label: 'Chroma Key' },
                  { id: 'pro', label: 'Pro Grading' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setColorSubTab(st.id)}
                  className={`rounded-lg py-1.5 text-[10px] font-semibold transition-all cursor-pointer ${
                    colorSubTab === st.id ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {colorSubTab === 'basic' && (
              <>
                {renderKeyframeNavBar(COLOR_KF_PROPS, 'Farb')}

                <div className="studio-surface space-y-2.5 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">Filter-Presets (12)</span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateClip(
                          vClip.id,
                          {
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
                          },
                          true
                        )
                      }
                      className="studio-btn rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        draggable={false}
                        onPointerDown={(e) =>
                          startPointerDrag(
                            e,
                            {
                              type: 'template',
                              kind: 'color',
                              id: preset.id,
                              label: preset.label,
                              color: '#a78bfa',
                            },
                            { allowFromButton: true }
                          )
                        }
                        onClick={() =>
                          onUpdateClip(
                            vClip.id,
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
                          )
                        }
                        className={`truncate rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold cursor-grab active:cursor-grabbing ${
                          vClip.colorPreset === preset.id ? 'studio-btn-active' : 'studio-btn'
                        }`}
                        title="Klicken oder auf einen Video-Clip ziehen"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="studio-surface space-y-3 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2 pb-0.5">
                    <span className="text-[11px] font-semibold text-zinc-200">Farbwerte</span>
                    <button
                      type="button"
                      onClick={toggleSliderSnap}
                      className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                        sliderSnapEnabled ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                      }`}
                      title="Regler an Standardwerten einrasten"
                    >
                      <Magnet className="h-3 w-3" />
                      {sliderSnapEnabled ? 'Einrasten' : 'Frei'}
                    </button>
                  </div>
                  <SliderRow
                    label="Helligkeit"
                    valueLabel={evaluated.brightness.toFixed(2)}
                    min={-0.5}
                    max={0.5}
                    inputMin={-1.0}
                    inputMax={1.0}
                    step={0.01}
                    value={evaluated.brightness}
                    snapPoints={[0]}
                    snapEnabled={sliderSnapEnabled}
                    precision={2}
                    onStart={onSnapshotHistory}
                    onChange={(v) => updateAnimatedSlider('brightness', v)}
                    kfState={getKeyframeState(vClip, clipLocalTime, 'brightness')}
                    onToggleKf={() => toggleSingleKeyframe('brightness')}
                  />
                  <SliderRow
                    label="Kontrast"
                    valueLabel={evaluated.contrast.toFixed(2)}
                    min={0.5}
                    max={2.0}
                    inputMin={0.0}
                    inputMax={5.0}
                    step={0.02}
                    value={evaluated.contrast}
                    snapPoints={[1.0]}
                    snapEnabled={sliderSnapEnabled}
                    precision={2}
                    onStart={onSnapshotHistory}
                    onChange={(v) => updateAnimatedSlider('contrast', v)}
                    kfState={getKeyframeState(vClip, clipLocalTime, 'contrast')}
                    onToggleKf={() => toggleSingleKeyframe('contrast')}
                  />
                  <SliderRow
                    label="Sättigung"
                    valueLabel={evaluated.saturation.toFixed(2)}
                    min={0}
                    max={2.5}
                    inputMin={0.0}
                    inputMax={5.0}
                    step={0.02}
                    value={evaluated.saturation}
                    snapPoints={[0, 1.0]}
                    snapEnabled={sliderSnapEnabled}
                    precision={2}
                    onStart={onSnapshotHistory}
                    onChange={(v) => updateAnimatedSlider('saturation', v)}
                    kfState={getKeyframeState(vClip, clipLocalTime, 'saturation')}
                    onToggleKf={() => toggleSingleKeyframe('saturation')}
                  />
                  <SliderRow
                    label="Farbton"
                    valueLabel={`${Math.round(vClip.hue ?? 0)}°`}
                    min={-180}
                    max={180}
                    inputMin={-360}
                    inputMax={360}
                    step={1}
                    value={vClip.hue ?? 0}
                    snapPoints={[-90, 0, 90]}
                    snapEnabled={sliderSnapEnabled}
                    unit="°"
                    precision={0}
                    onStart={onSnapshotHistory}
                    onChange={(hue) => onUpdateClip(vClip.id, { hue }, false)}
                  />
                  <SliderRow
                    label="Sepia"
                    valueLabel={`${Math.round((vClip.sepia ?? 0) * 100)}%`}
                    min={0}
                    max={1.0}
                    step={0.02}
                    value={vClip.sepia ?? 0}
                    snapPoints={[0, 0.5, 1.0]}
                    snapEnabled={sliderSnapEnabled}
                    displayScale={100}
                    unit="%"
                    precision={0}
                    onStart={onSnapshotHistory}
                    onChange={(sepia) => onUpdateClip(vClip.id, { sepia }, false)}
                  />
                  <SliderRow
                    label="Schärfe"
                    valueLabel={vClip.sharpness.toFixed(2)}
                    min={0}
                    max={2.0}
                    inputMin={0}
                    inputMax={5.0}
                    step={0.05}
                    value={vClip.sharpness}
                    snapPoints={[0, 1.0]}
                    snapEnabled={sliderSnapEnabled}
                    precision={2}
                    onStart={onSnapshotHistory}
                    onChange={(sharpness) => onUpdateClip(vClip.id, { sharpness }, false)}
                  />
                  <SliderRow
                    label="Vignette"
                    valueLabel={`${Math.round(evaluated.vignette * 100)}%`}
                    min={0}
                    max={1.0}
                    step={0.02}
                    value={evaluated.vignette}
                    snapPoints={[0, 0.5, 1.0]}
                    snapEnabled={sliderSnapEnabled}
                    displayScale={100}
                    unit="%"
                    precision={0}
                    onStart={onSnapshotHistory}
                    onChange={(v) => updateAnimatedSlider('vignette', v)}
                    kfState={getKeyframeState(vClip, clipLocalTime, 'vignette')}
                    onToggleKf={() => toggleSingleKeyframe('vignette')}
                  />
                </div>

                <div className="studio-surface space-y-3 rounded-xl p-3">
                  <span className="text-xs font-semibold text-zinc-100">Video-Effekte</span>
                  <SliderRow
                    label="Weichzeichner (Blur)"
                    valueLabel={`${evaluated.blur.toFixed(1)} px`}
                    min={0}
                    max={20}
                    inputMin={0}
                    inputMax={100}
                    step={0.5}
                    value={evaluated.blur}
                    snapPoints={[0]}
                    snapEnabled={sliderSnapEnabled}
                    unit=" px"
                    precision={1}
                    onStart={onSnapshotHistory}
                    onChange={(v) => updateAnimatedSlider('blur', v)}
                    kfState={getKeyframeState(vClip, clipLocalTime, 'blur')}
                    onToggleKf={() => toggleSingleKeyframe('blur')}
                  />
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => onUpdateClip(vClip.id, { flipH: !vClip.flipH }, true)}
                      className={`rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                        vClip.flipH ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Spiegeln H
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateClip(vClip.id, { flipV: !vClip.flipV }, true)}
                      className={`rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                        vClip.flipV ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Spiegeln V
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateClip(vClip.id, { invert: !vClip.invert }, true)}
                      className={`rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                        vClip.invert ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Invertieren
                    </button>
                  </div>
                </div>

                {/* Mischmodus (Blend Mode) */}
                <div className="studio-surface space-y-2 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">Mischmodus (Blend)</span>
                  </div>
                  <select
                    value={vClip.blendMode ?? 'source-over'}
                    onChange={(e) => {
                      onSnapshotHistory();
                      onUpdateClip(vClip.id, { blendMode: e.target.value as ClipBlendMode }, true);
                    }}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="source-over" className="bg-[var(--qc-popover-bg)]">Normal</option>
                    <option value="screen" className="bg-[var(--qc-popover-bg)]">Negativ multiplizieren (Screen)</option>
                    <option value="multiply" className="bg-[var(--qc-popover-bg)]">Multiplizieren (Multiply)</option>
                    <option value="overlay" className="bg-[var(--qc-popover-bg)]">Ineinanderkopieren (Overlay)</option>
                    <option value="lighten" className="bg-[var(--qc-popover-bg)]">Aufhellen (Lighten)</option>
                    <option value="darken" className="bg-[var(--qc-popover-bg)]">Abdunkeln (Darken)</option>
                    <option value="color-dodge" className="bg-[var(--qc-popover-bg)]">Farbig abwedeln (Dodge)</option>
                    <option value="hard-light" className="bg-[var(--qc-popover-bg)]">Hartes Licht (Hard Light)</option>
                  </select>
                </div>

                {/* 3D LUT (.cube) */}
                <div className="studio-surface space-y-2.5 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">3D LUT (.cube)</span>
                    {onUploadLut && (
                      <>
                        <input
                          ref={lutInputRef}
                          type="file"
                          accept=".cube"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) onUploadLut(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => lutInputRef.current?.click()}
                          className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-amber-200 cursor-pointer"
                        >
                          <Upload className="h-3 w-3" />
                          Importieren
                        </button>
                      </>
                    )}
                  </div>
                  <select
                    value={vClip.lut?.serverFile ?? ''}
                    onChange={(e) => {
                      const sf = e.target.value;
                      onSnapshotHistory();
                      if (!sf) {
                        onUpdateClip(vClip.id, { lut: undefined }, true);
                      } else {
                        const found = (project.luts ?? luts).find((l) => l.serverFile === sf)
                          ?? luts.find((l) => l.serverFile === sf);
                        if (found) {
                          onUpdateClip(
                            vClip.id,
                            { lut: { ...found, intensity: vClip.lut?.intensity ?? 1 } },
                            true
                          );
                        }
                      }
                    }}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="" className="bg-[var(--qc-popover-bg)]">Keine LUT</option>
                    {[...(project.luts ?? []), ...luts.filter((l) => !(project.luts ?? []).some((p) => p.serverFile === l.serverFile))].map((l) => (
                      <option key={l.serverFile} value={l.serverFile} className="bg-[var(--qc-popover-bg)]">
                        {l.name}
                      </option>
                    ))}
                  </select>
                  {vClip.lut && (
                    <SliderRow
                      label="LUT-Intensität"
                      valueLabel={`${Math.round((vClip.lut.intensity ?? 1) * 100)}%`}
                      min={0}
                      max={1}
                      step={0.02}
                      value={vClip.lut.intensity ?? 1}
                      onStart={onSnapshotHistory}
                      onChange={(intensity) =>
                        onUpdateClip(vClip.id, { lut: { ...vClip.lut!, intensity } }, false)
                      }
                    />
                  )}
                </div>

                {/* Form-Maske */}
                {(() => {
                  const mask: ClipMaskSettings = {
                    enabled: false,
                    shape: 'none',
                    xPct: 50,
                    yPct: 50,
                    widthPct: 70,
                    heightPct: 70,
                    feather: 0.08,
                    rotation: 0,
                    invert: false,
                    ...(vClip.mask ?? {}),
                  };
                  const updateMask = (patch: Partial<ClipMaskSettings>, record = false) =>
                    onUpdateClip(vClip.id, { mask: { ...mask, ...patch } }, record);
                  return (
                    <div className="studio-surface space-y-2.5 rounded-xl p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-100">Form-Maske</span>
                        <button
                          type="button"
                          onClick={() => updateMask({ enabled: !mask.enabled, shape: mask.shape === 'none' ? 'circle' : mask.shape }, true)}
                          className={`rounded-md px-2.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                            mask.enabled && mask.shape !== 'none'
                              ? 'bg-[var(--qc-accent)] text-white'
                              : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {mask.enabled && mask.shape !== 'none' ? 'Aktiv' : 'Aus'}
                        </button>
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {([
                          ['none', 'Aus'],
                          ['rect', 'Recht.'],
                          ['circle', 'Kreis'],
                          ['ellipse', 'Oval'],
                          ['linear', 'Linear'],
                        ] as Array<[MaskShape, string]>).map(([shape, label]) => (
                          <button
                            key={shape}
                            type="button"
                            onClick={() =>
                              updateMask({ shape, enabled: shape !== 'none' }, true)
                            }
                            className={`rounded-lg py-1.5 text-[9px] font-semibold cursor-pointer ${
                              mask.shape === shape && (shape === 'none' || mask.enabled)
                                ? 'studio-btn-active'
                                : 'studio-btn'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      {mask.enabled && mask.shape !== 'none' && (
                        <div className="space-y-2.5 pt-1">
                          <SliderRow
                            label="Position X"
                            valueLabel={`${Math.round(mask.xPct)}%`}
                            min={0}
                            max={100}
                            step={1}
                            value={mask.xPct}
                            onStart={onSnapshotHistory}
                            onChange={(xPct) => updateMask({ xPct })}
                          />
                          <SliderRow
                            label="Position Y"
                            valueLabel={`${Math.round(mask.yPct)}%`}
                            min={0}
                            max={100}
                            step={1}
                            value={mask.yPct}
                            onStart={onSnapshotHistory}
                            onChange={(yPct) => updateMask({ yPct })}
                          />
                          {mask.shape !== 'linear' && (
                            <>
                              <SliderRow
                                label="Breite"
                                valueLabel={`${Math.round(mask.widthPct)}%`}
                                min={5}
                                max={160}
                                step={1}
                                value={mask.widthPct}
                                onStart={onSnapshotHistory}
                                onChange={(widthPct) => updateMask({ widthPct })}
                              />
                              <SliderRow
                                label="Höhe"
                                valueLabel={`${Math.round(mask.heightPct)}%`}
                                min={5}
                                max={160}
                                step={1}
                                value={mask.heightPct}
                                onStart={onSnapshotHistory}
                                onChange={(heightPct) => updateMask({ heightPct })}
                              />
                            </>
                          )}
                          <SliderRow
                            label="Weiche Kante"
                            valueLabel={`${Math.round(mask.feather * 100)}%`}
                            min={0}
                            max={0.5}
                            step={0.01}
                            value={mask.feather}
                            onStart={onSnapshotHistory}
                            onChange={(feather) => updateMask({ feather })}
                          />
                          <SliderRow
                            label="Rotation"
                            valueLabel={`${Math.round(mask.rotation)}°`}
                            min={-180}
                            max={180}
                            step={1}
                            value={mask.rotation}
                            onStart={onSnapshotHistory}
                            onChange={(rotation) => updateMask({ rotation })}
                          />
                          <button
                            type="button"
                            onClick={() => updateMask({ invert: !mask.invert }, true)}
                            className={`w-full rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                              mask.invert ? 'studio-btn-active' : 'studio-btn'
                            }`}
                          >
                            {mask.invert ? 'Maske invertiert (Außen sichtbar)' : 'Maske invertieren'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </>
            )}

            {colorSubTab === 'chroma' && (() => {
              const ck: ChromaKeySettings = { ...DEFAULT_CHROMA_KEY, ...(vClip.chromaKey ?? {}) };
              const updateCk = (patch: Partial<ChromaKeySettings>, record = false) =>
                onUpdateClip(vClip.id, { chromaKey: { ...ck, ...patch } }, record);
              return (
                <div className="studio-surface space-y-3 rounded-xl p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">Chroma Key</span>
                    <button
                      type="button"
                      onClick={() => updateCk({ enabled: !ck.enabled }, true)}
                      className={`rounded-md px-2.5 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                        ck.enabled ? 'bg-[var(--qc-accent)] text-white' : 'bg-zinc-800 text-zinc-400'
                      }`}
                    >
                      {ck.enabled ? 'Aktiv' : 'Aus'}
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'green', label: 'Green', color: '#00c853' },
                        { id: 'blue', label: 'Blue', color: '#1e5bff' },
                        { id: 'black', label: 'Black', color: '#09090b' },
                        { id: 'custom', label: 'Eigen', color: ck.colorHex },
                      ] as Array<{ id: ChromaKeyMode; label: string; color: string }>
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          updateCk(
                            {
                              enabled: true,
                              mode: m.id,
                              colorHex: m.id === 'custom' ? ck.colorHex : CHROMA_PRESET_COLORS[m.id],
                            },
                            true
                          )
                        }
                        className={`flex flex-col items-center gap-1 rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                          ck.mode === m.id ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-white/25"
                          style={{ backgroundColor: m.color }}
                        />
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--qc-well-bg)] px-2.5 py-1.5">
                    <span className="text-[11px] text-zinc-400">Key-Farbe</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-zinc-200">{ck.colorHex}</span>
                      <input
                        type="color"
                        value={ck.colorHex}
                        onChange={(e) => updateCk({ enabled: true, mode: 'custom', colorHex: e.target.value }, false)}
                        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                    </div>
                  </div>

                  <SliderRow
                    label="Ähnlichkeit (Toleranz)"
                    valueLabel={`${Math.round(ck.similarity * 100)}%`}
                    min={0.01}
                    max={1}
                    step={0.01}
                    value={ck.similarity}
                    onStart={onSnapshotHistory}
                    onChange={(similarity) => updateCk({ enabled: true, similarity })}
                  />
                  <SliderRow
                    label="Weichheit (Kanten)"
                    valueLabel={`${Math.round(ck.smoothness * 100)}%`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={ck.smoothness}
                    onStart={onSnapshotHistory}
                    onChange={(smoothness) => updateCk({ enabled: true, smoothness })}
                  />
                  <SliderRow
                    label="Spill-Unterdrückung"
                    valueLabel={`${Math.round(ck.spillSuppression * 100)}%`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={ck.spillSuppression}
                    onStart={onSnapshotHistory}
                    onChange={(spillSuppression) => updateCk({ enabled: true, spillSuppression })}
                  />
                  <SliderRow
                    label="Kanten-Feder"
                    valueLabel={`${Math.round(ck.edgeFeather * 100)}%`}
                    min={0}
                    max={1}
                    step={0.01}
                    value={ck.edgeFeather}
                    onStart={onSnapshotHistory}
                    onChange={(edgeFeather) => updateCk({ enabled: true, edgeFeather })}
                  />

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => updateCk({ invertMask: !ck.invertMask }, true)}
                      className={`rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                        ck.invertMask ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Maske invertieren
                    </button>
                    <button
                      type="button"
                      onClick={() => updateCk({ showMask: !ck.showMask }, true)}
                      className={`rounded-lg py-1.5 text-[10px] font-semibold cursor-pointer ${
                        ck.showMask ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      Alpha-Maske zeigen
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => onUpdateClip(vClip.id, { chromaKey: { ...DEFAULT_CHROMA_KEY } }, true)}
                    className="studio-btn flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[10px] font-semibold text-zinc-400 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Chroma Key zurücksetzen
                  </button>
                </div>
              );
            })()}

            {colorSubTab === 'pro' && (() => {
              const pg: ProColorGrade = {
                ...DEFAULT_PRO_GRADE,
                ...(vClip.proGrade ?? {}),
                lift: { ...DEFAULT_PRO_GRADE.lift, ...(vClip.proGrade?.lift ?? {}) },
                gamma: { ...DEFAULT_PRO_GRADE.gamma, ...(vClip.proGrade?.gamma ?? {}) },
                gain: { ...DEFAULT_PRO_GRADE.gain, ...(vClip.proGrade?.gain ?? {}) },
              };
              const updatePg = (patch: Partial<ProColorGrade>, record = false) =>
                onUpdateClip(vClip.id, { proGrade: { ...pg, enabled: true, ...patch } }, record);

              return (
                <div className="space-y-3">
                  <div className="studio-surface space-y-3 rounded-xl p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-100">Pro Color Grading</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateClip(vClip.id, { proGrade: { ...pg, enabled: !pg.enabled } }, true)
                          }
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                            pg.enabled ? 'bg-[var(--qc-accent)] text-white' : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          {pg.enabled ? 'An' : 'Aus'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateClip(vClip.id, { proGrade: { ...DEFAULT_PRO_GRADE } }, true)}
                          className="studio-btn rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                    </div>

                    <SliderRow
                      label="Belichtung (EV)"
                      valueLabel={`${pg.exposure >= 0 ? '+' : ''}${pg.exposure.toFixed(2)}`}
                      min={-2}
                      max={2}
                      inputMin={-5}
                      inputMax={5}
                      step={0.05}
                      value={pg.exposure}
                      snapPoints={[-1, 0, 1]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(exposure) => updatePg({ exposure })}
                    />
                    <SliderRow
                      label="Temperatur"
                      valueLabel={pg.temperature.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.temperature}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(temperature) => updatePg({ temperature })}
                    />
                    <SliderRow
                      label="Farbstich (Tint)"
                      valueLabel={pg.tint.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.tint}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(tint) => updatePg({ tint })}
                    />
                    <SliderRow
                      label="Lichter (Highlights)"
                      valueLabel={pg.highlights.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.highlights}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(highlights) => updatePg({ highlights })}
                    />
                    <SliderRow
                      label="Schatten (Shadows)"
                      valueLabel={pg.shadows.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.shadows}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(shadows) => updatePg({ shadows })}
                    />
                    <SliderRow
                      label="Weißwerte"
                      valueLabel={pg.whites.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.whites}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(whites) => updatePg({ whites })}
                    />
                    <SliderRow
                      label="Schwarzwerte"
                      valueLabel={pg.blacks.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.blacks}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(blacks) => updatePg({ blacks })}
                    />
                    <SliderRow
                      label="Dynamik (Vibrance)"
                      valueLabel={pg.vibrance.toFixed(2)}
                      min={-1}
                      max={1}
                      step={0.02}
                      value={pg.vibrance}
                      snapPoints={[0]}
                      snapEnabled={sliderSnapEnabled}
                      precision={2}
                      onStart={onSnapshotHistory}
                      onChange={(vibrance) => updatePg({ vibrance })}
                    />
                  </div>

                  {/* 3-Way Color Wheels */}
                  <div className="studio-surface space-y-3 rounded-xl p-3">
                    <span className="text-xs font-semibold text-zinc-100">3-Wege-Farbräder</span>
                    {(
                      [
                        { key: 'lift', label: 'Lift (Tiefen)' },
                        { key: 'gamma', label: 'Gamma (Mitten)' },
                        { key: 'gain', label: 'Gain (Lichter)' },
                      ] as const
                    ).map(({ key, label }) => {
                      const wheel = pg[key];
                      return (
                        <div key={key} className="studio-well rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-zinc-200">{label}</span>
                            <button
                              type="button"
                              onClick={() => updatePg({ [key]: { r: 0, g: 0, b: 0, master: 0 } }, true)}
                              className="text-[10px] text-zinc-500 hover:text-zinc-200 cursor-pointer"
                            >
                              Reset
                            </button>
                          </div>
                          <ColorWheel
                            size={86}
                            value={wheelToHex(wheel)}
                            minLightness={0.25}
                            maxLightness={0.78}
                            onChange={(hex) => updatePg({ [key]: hexToWheel(hex, wheel.master) })}
                          />
                          <SliderRow
                            label="Master"
                            valueLabel={wheel.master.toFixed(2)}
                            min={-1}
                            max={1}
                            step={0.02}
                            value={wheel.master}
                            onStart={onSnapshotHistory}
                            onChange={(master) => updatePg({ [key]: { ...wheel, master } })}
                          />
                        </div>
                      );
                    })}
                  </div>

                  {/* Tone Curve Sliders */}
                  <div className="studio-surface space-y-2.5 rounded-xl p-3">
                    <span className="text-xs font-semibold text-zinc-100">Tonwertkurve (3-Punkt)</span>
                    <SliderRow
                      label="Schwarzpunkt"
                      valueLabel={pg.curveBlack.toFixed(2)}
                      min={0}
                      max={0.45}
                      step={0.01}
                      value={pg.curveBlack}
                      onStart={onSnapshotHistory}
                      onChange={(curveBlack) => updatePg({ curveBlack })}
                    />
                    <SliderRow
                      label="Mittelton"
                      valueLabel={pg.curveMid.toFixed(2)}
                      min={0.15}
                      max={0.85}
                      step={0.01}
                      value={pg.curveMid}
                      onStart={onSnapshotHistory}
                      onChange={(curveMid) => updatePg({ curveMid })}
                    />
                    <SliderRow
                      label="Weißpunkt"
                      valueLabel={pg.curveWhite.toFixed(2)}
                      min={0.55}
                      max={1}
                      step={0.01}
                      value={pg.curveWhite}
                      onStart={onSnapshotHistory}
                      onChange={(curveWhite) => updatePg({ curveWhite })}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* ---- AUDIO & FX TAB (Video & Audio clips) ---- */}
        {effectiveTab === 'audio' && selectedClip && (
          <div className="space-y-3.5">
            {/* Pegel & Fades */}
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-teal-200">Pegel & Fades</span>
                <button
                  type="button"
                  onClick={() => onUpdateClip(selectedClip.id, { muted: !selectedClip.muted }, true)}
                  className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] font-semibold cursor-pointer ${
                    selectedClip.muted ? 'studio-btn-active' : 'studio-btn'
                  }`}
                >
                  {selectedClip.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
                  {selectedClip.muted ? 'Stumm' : 'Aktiv'}
                </button>
              </div>

              <SliderRow
                label="Lautstärke"
                valueLabel={`${Math.round(selectedClip.volume * 100)}%`}
                min={0}
                max={2.0}
                inputMin={0}
                inputMax={5.0}
                step={0.05}
                value={selectedClip.volume}
                snapPoints={[0, 0.5, 1.0, 1.5, 2.0]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(volume) => onUpdateClip(selectedClip.id, { volume }, false)}
              />
              <div className="pt-0.5">
                <SpeedControl
                  value={selectedClip.speed}
                  onStart={onSnapshotHistory}
                  onChange={(speed) => onUpdateClip(selectedClip.id, { speed }, false)}
                  onCommit={(speed) => onUpdateClip(selectedClip.id, { speed }, true)}
                />
              </div>
              <SliderRow
                label="Audio Fade-In"
                valueLabel={`${selectedClip.fadeInSec.toFixed(1)}s`}
                min={0}
                max={4.0}
                inputMin={0}
                inputMax={30.0}
                step={0.1}
                value={selectedClip.fadeInSec}
                snapPoints={[0, 0.5, 1.0, 2.0]}
                snapEnabled={sliderSnapEnabled}
                unit="s"
                precision={1}
                onStart={onSnapshotHistory}
                onChange={(fadeInSec) => onUpdateClip(selectedClip.id, { fadeInSec }, false)}
              />
              <SliderRow
                label="Audio Fade-Out"
                valueLabel={`${selectedClip.fadeOutSec.toFixed(1)}s`}
                min={0}
                max={4.0}
                inputMin={0}
                inputMax={30.0}
                step={0.1}
                value={selectedClip.fadeOutSec}
                snapPoints={[0, 0.5, 1.0, 2.0]}
                snapEnabled={sliderSnapEnabled}
                unit="s"
                precision={1}
                onStart={onSnapshotHistory}
                onChange={(fadeOutSec) => onUpdateClip(selectedClip.id, { fadeOutSec }, false)}
              />
            </div>

            {/* Audio FX Presets */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-100">Sound-Presets</span>
                <button
                  type="button"
                  onClick={() => updateAudioFx({ ...DEFAULT_AUDIO_FX }, true)}
                  className="studio-btn rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {AUDIO_FX_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    draggable={false}
                    onPointerDown={(e) =>
                      startPointerDrag(
                        e,
                        {
                          type: 'template',
                          kind: 'audiofx',
                          id: preset.id,
                          label: preset.label,
                          color: '#2dd4bf',
                        },
                        { allowFromButton: true }
                      )
                    }
                    onClick={() =>
                      updateAudioFx({ ...DEFAULT_AUDIO_FX, ...preset.fx, preset: preset.id }, true)
                    }
                    className={`truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold cursor-grab active:cursor-grabbing touch-none ${
                      activeAudioFx.preset === preset.id ? 'studio-btn-active' : 'studio-btn'
                    }`}
                    title="Klicken oder auf einen Clip ziehen"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Band EQ + Pan + Pitch */}
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-100">Equalizer & Raum</span>
                <button
                  type="button"
                  onClick={toggleSliderSnap}
                  className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                    sliderSnapEnabled ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                  }`}
                  title="Regler an Standardwerten einrasten"
                >
                  <Magnet className="h-3 w-3" />
                  {sliderSnapEnabled ? 'Einrasten' : 'Frei'}
                </button>
              </div>
              <SliderRow
                label="Bass (120 Hz)"
                valueLabel={`${activeAudioFx.bass >= 0 ? '+' : ''}${activeAudioFx.bass.toFixed(1)} dB`}
                min={-12}
                max={12}
                step={0.5}
                value={activeAudioFx.bass}
                snapPoints={[-6, 0, 6]}
                snapEnabled={sliderSnapEnabled}
                unit=" dB"
                precision={1}
                onStart={onSnapshotHistory}
                onChange={(bass) => updateAudioFx({ bass, preset: 'custom' })}
              />
              <SliderRow
                label="Mitten (1.2 kHz)"
                valueLabel={`${activeAudioFx.mid >= 0 ? '+' : ''}${activeAudioFx.mid.toFixed(1)} dB`}
                min={-12}
                max={12}
                step={0.5}
                value={activeAudioFx.mid}
                snapPoints={[-6, 0, 6]}
                snapEnabled={sliderSnapEnabled}
                unit=" dB"
                precision={1}
                onStart={onSnapshotHistory}
                onChange={(mid) => updateAudioFx({ mid, preset: 'custom' })}
              />
              <SliderRow
                label="Höhen (8 kHz)"
                valueLabel={`${activeAudioFx.treble >= 0 ? '+' : ''}${activeAudioFx.treble.toFixed(1)} dB`}
                min={-12}
                max={12}
                step={0.5}
                value={activeAudioFx.treble}
                snapPoints={[-6, 0, 6]}
                snapEnabled={sliderSnapEnabled}
                unit=" dB"
                precision={1}
                onStart={onSnapshotHistory}
                onChange={(treble) => updateAudioFx({ treble, preset: 'custom' })}
              />
              <SliderRow
                label="Panorama (L / R)"
                valueLabel={
                  Math.abs(activeAudioFx.pan) < 0.05
                    ? 'Mitte'
                    : activeAudioFx.pan < 0
                      ? `L ${Math.round(Math.abs(activeAudioFx.pan) * 100)}%`
                      : `R ${Math.round(activeAudioFx.pan * 100)}%`
                }
                min={-1}
                max={1}
                step={0.05}
                value={activeAudioFx.pan}
                snapPoints={[-1, -0.5, 0, 0.5, 1]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(pan) => updateAudioFx({ pan, preset: 'custom' })}
              />
              <SliderRow
                label="Tonhöhe (Pitch)"
                valueLabel={`${activeAudioFx.pitch >= 0 ? '+' : ''}${activeAudioFx.pitch} HT`}
                min={-6}
                max={6}
                step={1}
                value={activeAudioFx.pitch}
                snapPoints={[0]}
                snapEnabled={sliderSnapEnabled}
                unit=" HT"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(pitch) => updateAudioFx({ pitch, preset: 'custom' })}
              />
              <SliderRow
                label="Echo"
                valueLabel={`${Math.round(activeAudioFx.echo * 100)}%`}
                min={0}
                max={1}
                step={0.05}
                value={activeAudioFx.echo}
                snapPoints={[0, 0.5, 1]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(echo) => updateAudioFx({ echo, preset: 'custom' })}
              />
              <SliderRow
                label="Hall (Reverb)"
                valueLabel={`${Math.round(activeAudioFx.reverb * 100)}%`}
                min={0}
                max={1}
                step={0.05}
                value={activeAudioFx.reverb}
                snapPoints={[0, 0.5, 1]}
                snapEnabled={sliderSnapEnabled}
                displayScale={100}
                unit="%"
                precision={0}
                onStart={onSnapshotHistory}
                onChange={(reverb) => updateAudioFx({ reverb, preset: 'custom' })}
              />
            </div>

            {/* Dynamics switches */}
            <div className="studio-surface space-y-2 rounded-xl p-3">
              <span className="text-xs font-semibold text-zinc-100">Sprache & Dynamik</span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    ['compressor', 'Kompressor (Ausgleich)'],
                    ['voiceEnhance', 'Stimm-Verstärkung (Klarheit)'],
                    ['highPass', 'Hochpassfilter (Rumpeln raus)'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => updateAudioFx({ [key]: !activeAudioFx[key], preset: 'custom' }, true)}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-[11px] font-medium cursor-pointer ${
                      activeAudioFx[key] ? 'studio-btn-active' : 'studio-well text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span>{label}</span>
                    <span className="font-mono text-[10px]">
                      {activeAudioFx[key] ? 'AN' : 'AUS'}
                    </span>
                  </button>
                ))}
              </div>
              <div className="space-y-2.5 pt-2">
                <SliderRow
                  label="Rauschunterdrückung (Denoise)"
                  valueLabel={`${Math.round((activeAudioFx.denoise ?? 0) * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={activeAudioFx.denoise ?? 0}
                  onStart={onSnapshotHistory}
                  onChange={(denoise) => updateAudioFx({ denoise, preset: 'custom' })}
                />
                <SliderRow
                  label="De-Esser (Zischlaute)"
                  valueLabel={`${Math.round((activeAudioFx.deesser ?? 0) * 100)}%`}
                  min={0}
                  max={1}
                  step={0.02}
                  value={activeAudioFx.deesser ?? 0}
                  onStart={onSnapshotHistory}
                  onChange={(deesser) => updateAudioFx({ deesser, preset: 'custom' })}
                />
              </div>
              <p className="text-[10px] leading-snug text-zinc-500">
                Rauschunterdrückung (afftdn), De-Esser &amp; alle Audio-Effekte werden beim Export sauber über FFmpeg eingerechnet.
              </p>
            </div>
          </div>
        )}

        {/* ---- POP-UPS & TEMPLATES TAB ---- */}
        {effectiveTab === 'popups' && (
          <div className="space-y-3.5">
            {/* Template Gallery (12 templates) */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setShowTemplates((s) => !s)}
                  className="text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  Vorlagen ({POPUP_TEMPLATES.length})
                </button>
                <button
                  type="button"
                  onClick={() => onAddPopup()}
                  className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Leer
                </button>
              </div>

              {showTemplates && (
                <div className="grid grid-cols-2 gap-1.5">
                  {POPUP_TEMPLATES.map((tpl) => {
                    const th = POPUP_THEMES.find((x) => x.id === tpl.theme) ?? POPUP_THEMES[0];
                    const accent = tpl.accentColor || th.accent;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        draggable={false}
                        onPointerDown={(e) =>
                          startPointerDrag(
                            e,
                            {
                              type: 'template',
                              kind: 'popup',
                              id: tpl.id,
                              label: tpl.label,
                              duration: tpl.duration,
                              color: accent,
                            },
                            { allowFromButton: true }
                          )
                        }
                        onClick={() => onAddPopup(tpl)}
                        className="studio-well group flex flex-col items-start gap-1 rounded-xl p-2 text-left transition-all hover:bg-[#1e1e2c] cursor-grab active:cursor-grabbing touch-none"
                        title={`${tpl.desc} · Klicken oder in die Timeline ziehen`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: accent }}
                          />
                          <span className="truncate text-[10px] font-semibold text-zinc-100 flex-1">
                            {tpl.label}
                          </span>
                          <Plus className="h-2.5 w-2.5 text-zinc-500 opacity-0 group-hover:opacity-100" />
                        </div>
                        <span className="w-full truncate text-[9px] text-zinc-500">
                          {tpl.defaultText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Existing pop-ups list */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-200">
                  Aktive Pop-ups ({project.popups.length})
                </span>
              </div>

              {project.popups.length === 0 ? (
                <p className="text-[11px] text-zinc-500">
                  Wähle oben eine Vorlage aus, um ein Pop-up am aktuellen Playhead einzufügen.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                  {project.popups.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => {
                        onSelectPopup(p.id);
                        onSeek(Math.min(p.end, p.start + 0.15));
                      }}
                      className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px] transition-colors ${
                        selectedPopupId === p.id
                          ? 'bg-rose-500/20 text-zinc-50 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.45)]'
                          : 'studio-well text-zinc-300 hover:text-zinc-100'
                      }`}
                    >
                      <span className="truncate font-medium">{p.text || 'Pop-up'}</span>
                      <span className="font-mono text-[10px] tabular-nums text-zinc-400 shrink-0">
                        {p.start.toFixed(1)}–{p.end.toFixed(1)}s
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {selectedPopup && (
                <div className="space-y-2.5 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-zinc-400">Bearbeiten</span>
                    <button
                      type="button"
                      onClick={() => onDeletePopup(selectedPopup.id)}
                      className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                      title="Pop-up löschen"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={selectedPopup.text}
                    onChange={(e) => onUpdatePopup(selectedPopup.id, { text: e.target.value }, false)}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs font-semibold text-zinc-100 outline-none focus:ring-1 focus:ring-rose-500/40"
                    placeholder="Haupttext…"
                  />
                  <input
                    type="text"
                    value={selectedPopup.subtitle ?? ''}
                    onChange={(e) =>
                      onUpdatePopup(selectedPopup.id, { subtitle: e.target.value }, false)
                    }
                    className="studio-well w-full rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 outline-none focus:ring-1 focus:ring-rose-500/40"
                    placeholder="Untertitel-Zeile (optional)…"
                  />

                  {/* Timing inputs & video track assignment */}
                  <div className="space-y-1">
                    <label className="text-[10px] text-zinc-500">Videospur</label>
                    <select
                      value={
                        selectedPopup.trackId &&
                        project.tracks.some((t) => t.id === selectedPopup.trackId && t.kind === 'video')
                          ? selectedPopup.trackId
                          : project.tracks
                              .filter((t) => t.kind === 'video')
                              .sort((a, b) => b.order - a.order)[0]?.id ?? ''
                      }
                      onChange={(e) =>
                        onUpdatePopup(selectedPopup.id, { trackId: e.target.value }, true)
                      }
                      className="studio-well w-full rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 outline-none cursor-pointer"
                    >
                      {project.tracks
                        .filter((t) => t.kind === 'video')
                        .sort((a, b) => b.order - a.order)
                        .map((t) => (
                          <option key={t.id} value={t.id} className="bg-[var(--qc-popover-bg)] text-zinc-100">
                            {t.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] text-zinc-500">Start (Sek.)</label>
                      <input
                        type="number"
                        step={0.1}
                        min={0}
                        value={selectedPopup.start}
                        onChange={(e) => {
                          const start = Math.max(0, Number(e.target.value));
                          onUpdatePopup(
                            selectedPopup.id,
                            { start, end: Math.max(start + 0.3, selectedPopup.end) },
                            false
                          );
                        }}
                        className="studio-well w-full rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] text-zinc-500">Ende (Sek.)</label>
                      <input
                        type="number"
                        step={0.1}
                        min={0.3}
                        value={selectedPopup.end}
                        onChange={(e) =>
                          onUpdatePopup(
                            selectedPopup.id,
                            { end: Math.max(selectedPopup.start + 0.3, Number(e.target.value)) },
                            false
                          )
                        }
                        className="studio-well w-full rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="text-[10px] text-zinc-500">Animation</label>
                      <select
                        value={selectedPopup.animation}
                        onChange={(e) =>
                          onUpdatePopup(
                            selectedPopup.id,
                            { animation: e.target.value as PopupAnimationId },
                            true
                          )
                        }
                        className="studio-well w-full rounded-lg px-2 py-1.5 text-[11px] text-zinc-200 outline-none"
                      >
                        {POPUP_ANIMATIONS.map((a) => (
                          <option key={a.id} value={a.id} className="bg-[#16161f]">
                            {a.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] text-zinc-500">Theme</label>
                      <select
                        value={selectedPopup.theme}
                        onChange={(e) =>
                          onUpdatePopup(
                            selectedPopup.id,
                            { theme: e.target.value as PopupThemeId },
                            true
                          )
                        }
                        className="studio-well w-full rounded-lg px-2 py-1.5 text-[11px] text-zinc-200 outline-none"
                      >
                        {POPUP_THEMES.map((t) => (
                          <option key={t.id} value={t.id} className="bg-[#16161f]">
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10px] text-zinc-400">Akzent-Balkenfarbe</span>
                    <div className="flex items-center gap-1.5">
                      {['#f43f5e', '#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#ffffff'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => onUpdatePopup(selectedPopup.id, { accentColor: hex }, true)}
                          className={`h-4 w-4 rounded-full cursor-pointer ${
                            selectedPopup.accentColor === hex ? 'ring-2 ring-white scale-110' : ''
                          }`}
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  </div>

                  <SliderRow
                    label="Position X"
                    valueLabel={`${Math.round(selectedPopup.xPct)}%`}
                    min={5}
                    max={95}
                    inputMin={-100}
                    inputMax={200}
                    step={1}
                    value={selectedPopup.xPct}
                    unit="%"
                    precision={0}
                    onChange={(xPct) => onUpdatePopup(selectedPopup.id, { xPct }, false)}
                  />
                  <SliderRow
                    label="Position Y"
                    valueLabel={`${Math.round(selectedPopup.yPct)}%`}
                    min={5}
                    max={95}
                    inputMin={-100}
                    inputMax={200}
                    step={1}
                    value={selectedPopup.yPct}
                    unit="%"
                    precision={0}
                    onChange={(yPct) => onUpdatePopup(selectedPopup.id, { yPct }, false)}
                  />
                  <SliderRow
                    label="Schriftgröße"
                    valueLabel={`${selectedPopup.fontSize}px`}
                    min={14}
                    max={64}
                    inputMin={6}
                    inputMax={300}
                    step={1}
                    value={selectedPopup.fontSize}
                    unit="px"
                    precision={0}
                    onChange={(fontSize) => onUpdatePopup(selectedPopup.id, { fontSize }, false)}
                  />
                  <SliderRow
                    label="Animationsdauer"
                    valueLabel={`${selectedPopup.animDuration.toFixed(2)}s`}
                    min={0.15}
                    max={1.5}
                    inputMin={0}
                    inputMax={10}
                    step={0.05}
                    value={selectedPopup.animDuration}
                    unit="s"
                    precision={2}
                    onChange={(animDuration) => onUpdatePopup(selectedPopup.id, { animDuration }, false)}
                  />

                  {/* Pop-up Schattierung */}
                  {(() => {
                    const pShadow: ClipShadowSettings = {
                      ...DEFAULT_CLIP_SHADOW,
                      ...(selectedPopup.shadow ?? {}),
                    };
                    const updatePopupShadow = (patch: Partial<ClipShadowSettings>, record = false) =>
                      onUpdatePopup(selectedPopup.id, { shadow: { ...pShadow, ...patch } }, record);
                    const activePresetId = pShadow.enabled
                      ? CLIP_SHADOW_PRESETS.find(
                          (pr) =>
                            pr.settings.color.toLowerCase() === pShadow.color.toLowerCase() &&
                            Math.abs(pr.settings.opacity - pShadow.opacity) < 0.02 &&
                            Math.abs(pr.settings.blur - pShadow.blur) < 1 &&
                            Math.abs(pr.settings.offsetX - pShadow.offsetX) < 1 &&
                            Math.abs(pr.settings.offsetY - pShadow.offsetY) < 1 &&
                            Math.abs(pr.settings.spread - pShadow.spread) < 1
                        )?.id
                      : undefined;
                    return (
                      <div className="space-y-2.5 border-t border-white/10 pt-2.5">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                            <Layers className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                            Schattierung
                          </span>
                          <div className="flex items-center gap-1.5">
                            {pShadow.enabled && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdatePopup(selectedPopup.id, { shadow: { ...DEFAULT_CLIP_SHADOW, enabled: true } }, true)
                                }
                                className="rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 cursor-pointer"
                                title="Schatten auf Standardwerte zurücksetzen"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => updatePopupShadow({ enabled: !pShadow.enabled }, true)}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer ${
                                pShadow.enabled ? 'bg-[var(--qc-accent)] text-white' : 'bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {pShadow.enabled ? 'Aktiv' : 'Aus'}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-5 gap-1">
                          {CLIP_SHADOW_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() =>
                                onUpdatePopup(
                                  selectedPopup.id,
                                  { shadow: { enabled: true, ...preset.settings } },
                                  true
                                )
                              }
                              className={`rounded-lg px-1 py-1 text-[10px] font-semibold transition cursor-pointer ${
                                activePresetId === preset.id ? 'studio-btn-active' : 'studio-btn text-zinc-300'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>

                        {pShadow.enabled && (
                          <div className="space-y-2 pt-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-zinc-300">Farbe</span>
                              <div className="flex items-center gap-1.5">
                                {['#000000', '#0f172a', '#ffffff', '#38bdf8', '#f59e0b'].map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    onClick={() => updatePopupShadow({ color: hex }, true)}
                                    className={`h-4.5 w-4.5 rounded-md border transition cursor-pointer ${
                                      pShadow.color.toLowerCase() === hex
                                        ? 'border-white ring-1 ring-[var(--qc-accent)]'
                                        : 'border-white/20 hover:border-white/50'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                    title={hex}
                                  />
                                ))}
                                <input
                                  type="color"
                                  value={pShadow.color}
                                  onChange={(e) => updatePopupShadow({ color: e.target.value }, false)}
                                  onBlur={(e) => updatePopupShadow({ color: e.target.value }, true)}
                                  className="h-5 w-6 cursor-pointer rounded border border-white/15 bg-transparent p-0"
                                  title="Eigene Schattenfarbe wählen"
                                />
                              </div>
                            </div>

                            <SliderRow
                              label="Deckkraft"
                              valueLabel={`${Math.round(pShadow.opacity * 100)}%`}
                              min={0}
                              max={1}
                              step={0.01}
                              value={pShadow.opacity}
                              onStart={onSnapshotHistory}
                              onChange={(opacity) => updatePopupShadow({ opacity }, false)}
                            />
                            <SliderRow
                              label="Weichheit"
                              valueLabel={`${Math.round(pShadow.blur)} px`}
                              min={0}
                              max={120}
                              step={1}
                              value={pShadow.blur}
                              onStart={onSnapshotHistory}
                              onChange={(blur) => updatePopupShadow({ blur }, false)}
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <SliderRow
                                label="Versatz X"
                                valueLabel={`${Math.round(pShadow.offsetX)} px`}
                                min={-150}
                                max={150}
                                step={1}
                                value={pShadow.offsetX}
                                onStart={onSnapshotHistory}
                                onChange={(offsetX) => updatePopupShadow({ offsetX }, false)}
                              />
                              <SliderRow
                                label="Versatz Y"
                                valueLabel={`${Math.round(pShadow.offsetY)} px`}
                                min={-150}
                                max={150}
                                step={1}
                                value={pShadow.offsetY}
                                onStart={onSnapshotHistory}
                                onChange={(offsetY) => updatePopupShadow({ offsetY }, false)}
                              />
                            </div>
                            <SliderRow
                              label="Ausbreitung"
                              valueLabel={`${Math.round(pShadow.spread)} px`}
                              min={0}
                              max={80}
                              step={1}
                              value={pShadow.spread}
                              onStart={onSnapshotHistory}
                              onChange={(spread) => updatePopupShadow({ spread }, false)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---- SUBTITLES TAB ---- */}
        {effectiveTab === 'subtitles' && (
          <div className="space-y-3.5">
            {project.subtitles.showTrack === false && (
              <div className="studio-surface flex items-center justify-between gap-2 rounded-xl p-3">
                <span className="text-[11px] text-zinc-400">Untertitel-Spur ist ausgeblendet.</span>
                <button
                  type="button"
                  onClick={() => onUpdateSubtitlesSettings({ showTrack: true, enabled: true })}
                  className="studio-btn rounded-lg px-2.5 py-1 text-[10px] font-semibold text-amber-200 cursor-pointer"
                >
                  Wiederherstellen
                </button>
              </div>
            )}

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.subtitles.enabled}
                    onChange={(e) => onUpdateSubtitlesSettings({ enabled: e.target.checked })}
                    className="accent-rose-500"
                  />
                  Untertitel anzeigen
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => srtInputRef.current?.click()}
                    className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                    title="SRT importieren"
                  >
                    <Upload className="h-3 w-3" />
                    SRT
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${project.name || 'untertitel'}.srt`,
                        serializeSrt(project.subtitles.items)
                      )
                    }
                    disabled={project.subtitles.items.length === 0}
                    className="studio-btn flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] disabled:opacity-40 cursor-pointer"
                    title="SRT exportieren"
                  >
                    <Download className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={onAddSubtitleItem}
                    className="studio-btn flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10px] cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <input
                    ref={srtInputRef}
                    type="file"
                    accept=".srt,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      f.text().then((txt) => {
                        const parsed = parseSrt(txt);
                        if (parsed.length > 0) onImportSubtitles(parsed);
                      });
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              <div className="studio-well grid grid-cols-3 gap-1 rounded-lg p-1">
                {SUBTITLE_STYLES.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => onUpdateSubtitlesSettings({ style: st.id as SubtitleStyleId })}
                    className={`rounded-md py-1 text-[10px] font-semibold cursor-pointer ${
                      project.subtitles.style === st.id
                        ? 'studio-tab-active'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>

              <SliderRow
                label="Schriftgröße"
                valueLabel={`${project.subtitles.fontSize}px`}
                min={14}
                max={48}
                inputMin={6}
                inputMax={300}
                step={1}
                value={project.subtitles.fontSize}
                unit="px"
                precision={0}
                onChange={(fontSize) => onUpdateSubtitlesSettings({ fontSize })}
              />

              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {project.subtitles.items.map((item) => {
                  const selected = selectedSubtitleId === item.id;
                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectSubtitle(item.id)}
                      className={`space-y-1.5 rounded-xl p-2.5 transition-colors ${
                        selected
                          ? 'bg-amber-500/15 shadow-[inset_0_0_0_1px_rgba(245,158,11,0.4)]'
                          : 'studio-well'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-zinc-400">
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step={0.1}
                            min={0}
                            value={item.start}
                            onChange={(e) =>
                              onUpdateSubtitleItem(item.id, { start: Math.max(0, Number(e.target.value)) })
                            }
                            className="w-12 rounded-md bg-[#16161f] px-1.5 py-0.5 text-zinc-200 outline-none"
                          />
                          <span>–</span>
                          <input
                            type="number"
                            step={0.1}
                            min={0.1}
                            value={item.end}
                            onChange={(e) =>
                              onUpdateSubtitleItem(item.id, {
                                end: Math.max(item.start + 0.2, Number(e.target.value)),
                              })
                            }
                            className="w-12 rounded-md bg-[#16161f] px-1.5 py-0.5 text-zinc-200 outline-none"
                          />
                          <span>s</span>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteSubtitleItem(item.id);
                          }}
                          className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={item.text}
                        onChange={(e) => onUpdateSubtitleItem(item.id, { text: e.target.value })}
                        className="w-full resize-none rounded-lg bg-[#16161f] px-2 py-1.5 text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-amber-400/40"
                        placeholder="Untertitel-Text…"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

interface SpeedControlProps {
  value: number;
  onStart: () => void;
  onChange: (speed: number) => void;
  onCommit: (speed: number) => void;
}

const speedToLogPos = (speed: number): number => {
  const clamped = clampClipSpeed(speed);
  const ratio = MAX_CLIP_SPEED / MIN_CLIP_SPEED;
  return Math.round((Math.log(clamped / MIN_CLIP_SPEED) / Math.log(ratio)) * 1000);
};

const logPosToSpeed = (pos: number): number => {
  const t = Math.max(0, Math.min(1, pos / 1000));
  const raw = MIN_CLIP_SPEED * Math.pow(MAX_CLIP_SPEED / MIN_CLIP_SPEED, t);
  if (raw < 2) return Math.round(raw * 20) / 20;
  if (raw < 10) return Math.round(raw * 10) / 10;
  return Math.round(raw * 2) / 2;
};

const formatSpeedLabel = (speed: number): string => {
  const clamped = clampClipSpeed(speed);
  if (Number.isInteger(clamped)) return `${clamped}`;
  if (Math.abs(clamped * 10 - Math.round(clamped * 10)) < 0.01) return clamped.toFixed(1);
  return clamped.toFixed(2);
};

const SpeedControl: React.FC<SpeedControlProps> = ({ value, onStart, onChange, onCommit }) => {
  const safeVal = clampClipSpeed(value || 1);
  const [draft, setDraft] = useState<string>(() => formatSpeedLabel(safeVal));
  const [editing, setEditing] = useState(false);

  const commitDraft = () => {
    setEditing(false);
    const parsed = Number(draft.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraft(formatSpeedLabel(safeVal));
      return;
    }
    const next = Math.round(clampClipSpeed(parsed) * 100) / 100;
    setDraft(formatSpeedLabel(next));
    if (Math.abs(next - safeVal) > 0.001) {
      onCommit(next);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-zinc-400">Geschwindigkeit</span>
        <div className="flex items-center gap-1.5">
          {Math.abs(safeVal - 1) > 0.01 && (
            <button
              type="button"
              onClick={() => {
                setDraft('1');
                onCommit(1);
              }}
              className="rounded px-1 py-0.5 font-mono text-[9px] text-zinc-500 hover:bg-white/5 hover:text-zinc-200 cursor-pointer"
              title="Auf 1x zurücksetzen"
            >
              Reset
            </button>
          )}
          <label className="flex items-center gap-0.5 rounded-md bg-[#12121a] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-100 ring-1 ring-white/10 focus-within:ring-rose-400/50">
            <input
              type="number"
              min={MIN_CLIP_SPEED}
              max={MAX_CLIP_SPEED}
              step={0.05}
              value={editing ? draft : formatSpeedLabel(safeVal)}
              onFocus={() => {
                setEditing(true);
                setDraft(formatSpeedLabel(safeVal));
              }}
              onChange={(e) => {
                setDraft(e.target.value);
                const parsed = Number(e.target.value.replace(',', '.'));
                if (Number.isFinite(parsed) && parsed >= MIN_CLIP_SPEED && parsed <= MAX_CLIP_SPEED) {
                  onChange(Math.round(parsed * 100) / 100);
                }
              }}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  (e.currentTarget as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  setEditing(false);
                  setDraft(formatSpeedLabel(safeVal));
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              aria-label="Geschwindigkeit in x"
              className="w-11 bg-transparent text-right text-[10px] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <span className="text-zinc-500">x</span>
          </label>
        </div>
      </div>

      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={speedToLogPos(safeVal)}
        onPointerDown={onStart}
        onChange={(e) => onChange(logPosToSpeed(Number(e.target.value)))}
        className="w-full cursor-pointer"
        aria-label="Geschwindigkeit Slider"
      />

      <div className="grid grid-cols-7 gap-1">
        {CLIP_SPEED_PRESETS.map((preset) => {
          const active = Math.abs(safeVal - preset) < 0.02;
          return (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setDraft(formatSpeedLabel(preset));
                onCommit(preset);
              }}
              className={`rounded-md py-1 font-mono text-[9px] font-semibold tabular-nums transition-colors cursor-pointer ${
                active
                  ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-400/50'
                  : 'bg-[#12121a] text-zinc-400 hover:bg-[#1e1e2b] hover:text-zinc-100'
              }`}
            >
              {preset}x
            </button>
          );
        })}
      </div>

      {safeVal > MAX_PREVIEW_PLAYBACK_RATE && (
        <p className="text-[10px] leading-snug text-amber-300/80">
          Vorschau max. {MAX_PREVIEW_PLAYBACK_RATE}x · Export rendert exakt {formatSpeedLabel(safeVal)}x
        </p>
      )}
    </div>
  );
};

