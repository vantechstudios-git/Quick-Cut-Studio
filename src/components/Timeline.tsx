import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Crop,
  Eye,
  EyeOff,
  Film,
  Flag,
  Group,
  Keyboard,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Mic,
  MousePointer2,
  Music,
  Pencil,
  Plus,
  RotateCcw,
  Scissors,
  Snowflake,
  Sparkles,
  Subtitles,
  Trash2,
  Undo2,
  Ungroup,
  Unlock,
  Unlink,
  Volume2,
  VolumeX,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatTimecode,
  getClipDuration,
  getProjectDuration,
  getTransitionLabel,
  TRANSITION_CATEGORIES,
  TRANSITIONS,
} from '../catalog';
import { getMarkerHex, MARKER_COLORS } from '../studioLibrary';
import type {
  PopupItem,
  ProjectState,
  SubtitleItem,
  TimelineClip,
  TimelineMarker,
  TimelineMarkerColor,
  Track,
  TransitionCategory,
  TransitionType,
  VideoClip,
  VolumeKeyframe,
} from '../types';
import type { NlePresetId } from '../settings';
import { KF_TIME_EPS } from '../utils/animations';
import {
  clearActiveDragPayload,
  getActiveDragPayload,
  isQuickCutInternalDrag,
  isTemplateTargetingClip,
  readMediaDragData,
  readTemplateDragData,
  subscribePointerDrag,
  type TemplateDragPayload,
} from '../utils/dnd';

interface TimelineProps {
  project: ProjectState;
  playheadRef: React.MutableRefObject<number>;
  playheadLineRef: React.RefObject<HTMLDivElement | null>;
  timecodeDisplayRef: React.RefObject<HTMLSpanElement | null>;
  pxPerSec: number;
  setPxPerSec: (v: number) => void;
  snapping: boolean;
  setSnapping: (v: boolean) => void;
  razorMode: boolean;
  setRazorMode: (v: boolean) => void;
  selectedClipIds: string[];
  selectedPopupId?: string | null;
  selectedPopupIds?: string[];
  selectedSubtitleId: string | null;
  selectedSubtitleIds?: string[];
  onSelectClip: (id: string, additive?: boolean) => void;
  onSelectPopup: (id: string | null, additive?: boolean) => void;
  onSelectSubtitle: (id: string | null, additive?: boolean) => void;
  onSelectUnified?: (sel: { clipIds: string[]; popupIds: string[]; subtitleIds: string[] }) => void;
  onSeek: (time: number) => void;
  onSnapshotHistory: () => void;
  onUpdateClipsBatch: (patches: Array<{ id: string; patch: Partial<TimelineClip> }>) => void;
  onUpdatePopup?: (id: string, patch: Partial<PopupItem>, recordHistory?: boolean) => void;
  onUpdatePopupsBatch?: (patches: Array<{ id: string; patch: Partial<PopupItem> }>) => void;
  onDeletePopup?: (id: string) => void;
  onUpdateTrack: (trackId: string, patch: Partial<Track>) => void;
  onReorderTrack: (trackId: string, direction: -1 | 1) => void;
  onDeleteTrack: (trackId: string) => void;
  onAddTrack: (kind: 'video' | 'audio') => void;
  onSplitAtPlayhead: (clipId?: string) => void;
  onDetachAudio: (clipId: string) => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onRippleDelete?: () => void;
  rippleMode?: boolean;
  onToggleRippleMode?: () => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onSetInOut?: (which: 'in' | 'out' | 'clear') => void;
  onFreezeFrame?: (clipId: string) => void;
  onReverseClip?: (clipId: string) => void;
  onStabilizeClip?: (clipId: string) => void;
  proTask?: { kind: 'freeze' | 'reverse' | 'stabilize'; clipId: string; label: string } | null;
  onOpenAutoCut?: () => void;
  onOpenShortcuts?: () => void;
  onToggleFade: (clipId: string) => void;
  onResetTransform: (clipId: string) => void;
  onUpdateSubtitleItem: (id: string, patch: Partial<SubtitleItem>) => void;
  onUpdateSubtitlesBatch?: (patches: Array<{ id: string; patch: Partial<SubtitleItem> }>) => void;
  onUpdateSubtitlesSettings: (patch: Partial<ProjectState['subtitles']>) => void;
  onDropMediaOnTrack: (mediaId: string, trackId: string, startTime: number) => void;
  onDropTemplateOnTimeline: (
    payload: TemplateDragPayload,
    ctx: { trackId?: string; clipId?: string; time: number }
  ) => void;
  onAddMarker?: (time: number, color: TimelineMarkerColor, label: string) => void;
  onUpdateMarker?: (id: string, patch: Partial<TimelineMarker>) => void;
  onDeleteMarker?: (id: string) => void;
  onOpenCropZoom?: (clipId: string) => void;
  onUndo?: () => void;
  canUndo?: boolean;
  onOpenRecorder?: () => void;
  onToggleMixer?: () => void;
  mixerOpen?: boolean;
  nleSkin?: NlePresetId;
  mimicButtonLayouts?: boolean;
  timecodeFormat?: 'centis' | 'frames';
  fps?: number;
  onStepFrame?: (deltaFrames: number) => void;
  onToggleTimecodeFormat?: () => void;
}

const TRACK_HEADER_W = 248;
const RULER_H = 28;
const VIDEO_ROW_H = 68;
const AUDIO_ROW_H = 58;
const SUB_ROW_H = 38;
const MIN_PX_PER_SEC = 0.2;
const MAX_PX_PER_SEC = 600;
const ZOOM_SLIDER_MAX = 1000;

function zoomToSlider(z: number): number {
  const clamped = Math.max(MIN_PX_PER_SEC, Math.min(MAX_PX_PER_SEC, z));
  const ratio = Math.log(clamped / MIN_PX_PER_SEC) / Math.log(MAX_PX_PER_SEC / MIN_PX_PER_SEC);
  return Math.round(ratio * ZOOM_SLIDER_MAX);
}

function sliderToZoom(val: number): number {
  const norm = Math.max(0, Math.min(1, val / ZOOM_SLIDER_MAX));
  const raw = MIN_PX_PER_SEC * Math.pow(MAX_PX_PER_SEC / MIN_PX_PER_SEC, norm);
  return raw < 10 ? Math.round(raw * 100) / 100 : Math.round(raw * 10) / 10;
}

function roundZoom(val: number): number {
  const clamped = Math.max(MIN_PX_PER_SEC, Math.min(MAX_PX_PER_SEC, val));
  return clamped < 10 ? Math.round(clamped * 100) / 100 : Math.round(clamped * 10) / 10;
}

interface ContextMenuState {
  x: number;
  y: number;
  clipId: string;
}

const ClampedFixedPopover: React.FC<{
  anchorX: number;
  anchorY: number;
  offsetX?: number;
  offsetY?: number;
  padding?: number;
  flipX?: boolean;
  flipY?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({
  anchorX,
  anchorY,
  offsetX = 0,
  offsetY = 0,
  padding = 8,
  flipX = true,
  flipY = true,
  className = '',
  children,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: Math.max(padding, anchorX + offsetX),
    top: Math.max(padding, anchorY + offsetY),
    ready: false,
  });

  useLayoutEffect(() => {
    const compute = () => {
      const el = ref.current;
      if (!el) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rect = el.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;

      let left = anchorX + offsetX;
      if (flipX && left + w > vw - padding && anchorX - w >= padding) {
        left = anchorX - w;
      }
      left = Math.max(padding, Math.min(vw - w - padding, left));

      let top = anchorY + offsetY;
      if (flipY && top + h > vh - padding && anchorY - h >= padding) {
        top = anchorY - h;
      }
      top = Math.max(padding, Math.min(vh - h - padding, top));

      setPos({ left, top, ready: true });
    };

    compute();
    window.addEventListener('resize', compute);
    return () => window.removeEventListener('resize', compute);
  }, [anchorX, anchorY, offsetX, offsetY, padding, flipX, flipY]);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        left: `${pos.left}px`,
        top: `${pos.top}px`,
        maxHeight: `calc(100vh - ${padding * 2}px)`,
        maxWidth: `calc(100vw - ${padding * 2}px)`,
        overflowY: 'auto',
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
};

interface MarkerMenuState {
  x: number;
  y: number;
  time: number;
  editingMarkerId?: string;
}

interface TransitionPickerState {
  x: number;
  y: number;
  clipId: string;
}

// Cached deterministic decorative waveform bars for audio clips
const waveformCache = new Map<string, number[]>();
function getWaveformBars(seed: string, widthPx: number): number[] {
  const count = Math.max(8, Math.min(96, Math.floor(widthPx / 5)));
  const key = `${seed}:${count}`;
  const cached = waveformCache.get(key);
  if (cached) return cached;

  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    hash ^= i * 131 + 17;
    hash = Math.imul(hash, 16777619);
    const r = ((hash >>> 0) % 1000) / 1000;
    const envelope = Math.sin((i / Math.max(1, count - 1)) * Math.PI);
    bars.push(0.22 + (0.28 + 0.5 * r) * (0.55 + 0.45 * envelope));
  }
  if (waveformCache.size > 400) {
    const firstKey = waveformCache.keys().next().value;
    if (firstKey !== undefined) waveformCache.delete(firstKey);
  }
  waveformCache.set(key, bars);
  return bars;
}

export const Timeline: React.FC<TimelineProps> = ({
  project,
  playheadRef,
  playheadLineRef,
  timecodeDisplayRef,
  pxPerSec,
  setPxPerSec,
  snapping,
  setSnapping,
  razorMode,
  setRazorMode,
  selectedClipIds,
  selectedPopupId = null,
  selectedPopupIds,
  selectedSubtitleId,
  selectedSubtitleIds,
  onSelectClip,
  onSelectPopup,
  onSelectSubtitle,
  onSelectUnified,
  onSeek,
  onSnapshotHistory,
  onUpdateClipsBatch,
  onUpdatePopup,
  onUpdatePopupsBatch,
  onDeletePopup,
  onUpdateTrack,
  onReorderTrack,
  onDeleteTrack,
  onAddTrack,
  onSplitAtPlayhead,
  onDetachAudio,
  onDuplicateSelected,
  onDeleteSelected,
  onRippleDelete,
  rippleMode = false,
  onToggleRippleMode,
  onGroupSelected,
  onUngroupSelected,
  onSetInOut,
  onFreezeFrame,
  onReverseClip,
  onStabilizeClip,
  proTask = null,
  onOpenAutoCut,
  onOpenShortcuts,
  onToggleFade,
  onResetTransform,
  onUpdateSubtitleItem,
  onUpdateSubtitlesBatch,
  onUpdateSubtitlesSettings,
  onDropMediaOnTrack,
  onDropTemplateOnTimeline,
  onAddMarker,
  onUpdateMarker,
  onDeleteMarker,
  onOpenCropZoom,
  onUndo,
  canUndo,
  onOpenRecorder,
  onToggleMixer,
  mixerOpen,
  nleSkin,
  mimicButtonLayouts = true,
  timecodeFormat = 'centis',
  fps = 30,
  onStepFrame,
  onToggleTimecodeFormat,
}) => {
  const safeFps = Math.max(1, Math.round(Number.isFinite(fps) ? fps : 30));
  const activeMimicToolbar = mimicButtonLayouts ? nleSkin : undefined;
  const showPremiereToolStrip = activeMimicToolbar === 'premiere';
  const effectivePopupIds = useMemo(
    () => (selectedPopupIds ? selectedPopupIds : selectedPopupId ? [selectedPopupId] : []),
    [selectedPopupIds, selectedPopupId]
  );
  const effectiveSubtitleIds = useMemo(
    () => (selectedSubtitleIds ? selectedSubtitleIds : selectedSubtitleId ? [selectedSubtitleId] : []),
    [selectedSubtitleIds, selectedSubtitleId]
  );
  const totalSelectedCount = selectedClipIds.length + effectivePopupIds.length + effectiveSubtitleIds.length;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [markerMenu, setMarkerMenu] = useState<MarkerMenuState | null>(null);
  const [markerLabelDraft, setMarkerLabelDraft] = useState('');
  const [transPicker, setTransPicker] = useState<TransitionPickerState | null>(null);
  const [transCat, setTransCat] = useState<TransitionCategory>('basis');
  const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);
  const [dropTargetClipId, setDropTargetClipId] = useState<string | null>(null);
  const [dropPreview, setDropPreview] = useState<{
    trackId: string;
    time: number;
    duration: number;
    label: string;
    color: string;
  } | null>(null);
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [trackNameDraft, setTrackNameDraft] = useState('');
  const [viewportBand, setViewportBand] = useState<{ left: number; width: number }>({ left: 0, width: 1600 });

  const dragRef = useRef<{
    type:
      | 'clip-move'
      | 'clip-trim-l'
      | 'clip-trim-r'
      | 'popup-move'
      | 'popup-trim-l'
      | 'popup-trim-r'
      | 'sub-move'
      | 'sub-trim-r'
      | 'scrub'
      | 'kf-move'
      | 'vol-line'
      | 'vol-kf'
      | 'marquee';
    startX: number;
    startY?: number;
    targetId: string;
    targetKind?: 'video' | 'audio';
    initialTrackIds: Map<string, string>;
    initialStarts: Map<string, number>;
    initialTrimStarts: Map<string, number>;
    initialTrimEnds: Map<string, number>;
    initialEnd: number;
    mediaDur: number;
    speed: number;
    initialPopupStarts?: Map<string, { start: number; end: number; trackId?: string }>;
    initialSubStarts?: Map<string, { start: number; end: number }>;
    marqueeOriginClientX?: number;
    marqueeOriginClientY?: number;
    marqueeMoved?: boolean;
    marqueeAdditive?: boolean;
    kfIds?: string[];
    kfInitTime?: number;
    kfClipDur?: number;
    kfBaseKeyframes?: VideoClip['keyframes'];
    volInit?: number;
    volKfId?: string;
    volBaseKfs?: VolumeKeyframe[];
    volLaneHeight?: number;
  } | null>(null);

  const projectRef = useRef(project);
  projectRef.current = project;

  const mediaMap = useMemo(() => new Map(project.media.map((m) => [m.id, m])), [project.media]);

  const videoTracks = useMemo(
    () => project.tracks.filter((t) => t.kind === 'video').sort((a, b) => b.order - a.order),
    [project.tracks]
  );
  const audioTracks = useMemo(
    () => project.tracks.filter((t) => t.kind === 'audio').sort((a, b) => a.order - b.order),
    [project.tracks]
  );

  const showSubtitleTrack = project.subtitles.showTrack !== false;

  const totalDur = useMemo(() => Math.max(20, Math.ceil(getProjectDuration(project) + 8)), [project]);
  const timelineWidth = Math.max(800, Math.ceil(totalDur * pxPerSec));

  const getSnapPoints = (excludeIds: Set<string>): number[] => {
    const pts: number[] = [0, playheadRef.current];
    for (const c of projectRef.current.clips) {
      if (excludeIds.has(c.id)) continue;
      pts.push(c.start, c.start + getClipDuration(c));
    }
    return pts;
  };

  const snapTime = (t: number, excludeIds: Set<string>): { value: number; snapped: boolean } => {
    if (!snapping) return { value: Math.max(0, t), snapped: false };
    const threshSec = 8 / Math.max(12, pxPerSec);
    let best = Math.max(0, t);
    let bestDist = threshSec;
    let snapped = false;
    for (const pt of getSnapPoints(excludeIds)) {
      const d = Math.abs(t - pt);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
        snapped = true;
      }
    }
    return { value: Math.max(0, best), snapped };
  };

  const getTimeFromClientX = (clientX: number): number => {
    const scroller = scrollRef.current;
    if (!scroller) return 0;
    const rect = scroller.getBoundingClientRect();
    const x = clientX - rect.left + scroller.scrollLeft - TRACK_HEADER_W;
    return Math.max(0, x / pxPerSec);
  };

  const beginScrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t = Math.min(totalDur, getTimeFromClientX(e.clientX));
    onSeek(t);
    dragRef.current = {
      type: 'scrub',
      startX: e.clientX,
      targetId: '',
      initialTrackIds: new Map(),
      initialStarts: new Map(),
      initialTrimStarts: new Map(),
      initialTrimEnds: new Map(),
      initialEnd: 0,
      mediaDur: 0,
      speed: 1,
    };
  };

  const beginLanePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || razorMode) return;
    dragRef.current = {
      type: 'marquee',
      startX: e.clientX,
      startY: e.clientY,
      targetId: '',
      initialTrackIds: new Map(),
      initialStarts: new Map(),
      initialTrimStarts: new Map(),
      initialTrimEnds: new Map(),
      initialEnd: 0,
      mediaDur: 0,
      speed: 1,
      marqueeOriginClientX: e.clientX,
      marqueeOriginClientY: e.clientY,
      marqueeMoved: false,
      marqueeAdditive: e.shiftKey,
    };
  };

  const expandWithGroups = (seedClips: string[], seedPopups: string[], seedSubs: string[]) => {
    const p = projectRef.current;
    const cSet = new Set(seedClips);
    const popSet = new Set(seedPopups);
    const subSet = new Set(seedSubs);
    const groups = new Set<string>();
    for (const c of p.clips) if (cSet.has(c.id) && c.groupId) groups.add(c.groupId);
    for (const pop of p.popups) if (popSet.has(pop.id) && pop.groupId) groups.add(pop.groupId);
    for (const sub of p.subtitles.items) if (subSet.has(sub.id) && sub.groupId) groups.add(sub.groupId);
    if (groups.size > 0) {
      for (const c of p.clips) if (c.groupId && groups.has(c.groupId)) cSet.add(c.id);
      for (const pop of p.popups) if (pop.groupId && groups.has(pop.groupId)) popSet.add(pop.id);
      for (const sub of p.subtitles.items) if (sub.groupId && groups.has(sub.groupId)) subSet.add(sub.id);
    }
    return { clipIds: Array.from(cSet), popupIds: Array.from(popSet), subtitleIds: Array.from(subSet) };
  };

  const buildMultiDragMaps = (clipIds: string[], popupIds: string[], subtitleIds: string[]) => {
    const p = projectRef.current;
    const initialTrackIds = new Map<string, string>();
    const initialStarts = new Map<string, number>();
    const initialTrimStarts = new Map<string, number>();
    const initialTrimEnds = new Map<string, number>();
    const initialPopupStarts = new Map<string, { start: number; end: number; trackId?: string }>();
    const initialSubStarts = new Map<string, { start: number; end: number }>();

    for (const id of clipIds) {
      const c = p.clips.find((x) => x.id === id);
      if (!c) continue;
      initialTrackIds.set(id, c.trackId);
      initialStarts.set(id, c.start);
      initialTrimStarts.set(id, c.trimStart);
      initialTrimEnds.set(id, c.trimEnd);
    }
    for (const id of popupIds) {
      const pop = p.popups.find((x) => x.id === id);
      if (!pop) continue;
      initialPopupStarts.set(id, { start: pop.start, end: pop.end, trackId: pop.trackId });
    }
    for (const id of subtitleIds) {
      const sub = p.subtitles.items.find((x) => x.id === id);
      if (!sub) continue;
      initialSubStarts.set(id, { start: sub.start, end: sub.end });
    }
    return { initialTrackIds, initialStarts, initialTrimStarts, initialTrimEnds, initialPopupStarts, initialSubStarts };
  };

  // Track visible horizontal scroll band (relative to lane area)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      const bandLeft = Math.floor(Math.max(0, el.scrollLeft) / 120) * 120;
      const bandWidth = Math.ceil((el.clientWidth || 1200) / 120) * 120;
      setViewportBand((prev) =>
        prev.left === bandLeft && prev.width === bandWidth ? prev : { left: bandLeft, width: bandWidth }
      );
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };
    sync();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const close = () => {
      setContextMenu(null);
      setTransPicker(null);
      setMarkerMenu(null);
    };
    const clearDnd = () => {
      setDragOverTrackId(null);
      setDropTargetClipId(null);
      setDropPreview(null);
      clearActiveDragPayload(60);
    };
    window.addEventListener('click', close);
    window.addEventListener('dragend', clearDnd);
    window.addEventListener('drop', clearDnd);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('dragend', clearDnd);
      window.removeEventListener('drop', clearDnd);
    };
  }, []);

  // Zoom anchored smoothly around the playhead (Zeitstrahl) position
  const pxPerSecRef = useRef(pxPerSec);
  pxPerSecRef.current = pxPerSec;

  const zoomAroundPlayhead = useMemo(() => {
    return (rawNextZoom: number, preferCenterIfOutside = true) => {
      const oldZoom = Math.max(MIN_PX_PER_SEC, pxPerSecRef.current);
      const nextZoom = roundZoom(rawNextZoom);
      if (Math.abs(nextZoom - oldZoom) < 0.005) return;

      const el = scrollRef.current;
      if (!el) {
        setPxPerSec(nextZoom);
        return;
      }

      const visibleLaneW = Math.max(80, el.clientWidth - TRACK_HEADER_W);
      const playheadSec = Math.max(0, playheadRef.current);
      const playheadOldX = playheadSec * oldZoom;
      const playheadViewportX = playheadOldX - el.scrollLeft;

      let anchorX: number;
      if (playheadViewportX >= 0 && playheadViewportX <= visibleLaneW) {
        // Playhead is visible: keep it pinned at the exact same screen X while zooming
        anchorX = playheadViewportX;
      } else if (preferCenterIfOutside) {
        // Playhead is outside the viewport: bring it smoothly into the center
        anchorX = visibleLaneW * 0.5;
      } else {
        anchorX = visibleLaneW * 0.5;
      }

      setPxPerSec(nextZoom);
      requestAnimationFrame(() => {
        if (scrollRef.current) {
          scrollRef.current.scrollLeft = Math.max(0, playheadSec * nextZoom - anchorX);
        }
      });
    };
  }, [playheadRef, setPxPerSec]);

  const handleFitTimeline = () => {
    const el = scrollRef.current;
    const laneW = Math.max(240, (el ? el.clientWidth : 900) - TRACK_HEADER_W - 40);
    const contentDur = Math.max(5, getProjectDuration(project));
    const fitZoom = roundZoom(laneW / (contentDur * 1.06));
    setPxPerSec(fitZoom);
    requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollLeft = 0;
      }
    });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const oldZoom = pxPerSecRef.current;
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      zoomAroundPlayhead(oldZoom * factor, true);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAroundPlayhead]);

  const clearDropState = () => {
    setDragOverTrackId(null);
    setDropTargetClipId(null);
    setDropPreview(null);
  };

  const isClipCompatibleWithTemplate = (clip: TimelineClip, kind: TemplateDragPayload['kind']) => {
    if (kind === 'audiofx') return true;
    if (kind === 'color' || kind === 'transition' || kind === 'custom-transition' || kind === 'anim' || kind === 'effect') {
      return clip.kind === 'video';
    }
    return false;
  };

  const handleTrackLaneDragOver = (
    e: React.DragEvent,
    trackId: string,
    locked: boolean
  ) => {
    if (locked || !isQuickCutInternalDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';

    const payload = getActiveDragPayload();
    const dropT = snapTime(getTimeFromClientX(e.clientX), new Set());

    if (payload?.type === 'template' && isTemplateTargetingClip(payload.kind)) {
      // Clip-targeted templates rely on clip onDragOver/onDrop
      setDragOverTrackId(trackId);
      setDropPreview(null);
      return;
    }

    setDropTargetClipId(null);
    setDragOverTrackId(trackId);

    if (payload?.type === 'media') {
      setDropPreview({
        trackId,
        time: dropT.value,
        duration: payload.duration,
        label: payload.name,
        color: payload.mediaKind === 'audio' ? '#2dd4bf' : 'var(--qc-accent)',
      });
    } else if (payload?.type === 'template') {
      setDropPreview({
        trackId,
        time: dropT.value,
        duration: payload.duration ?? 3.5,
        label: payload.label,
        color: payload.color ?? (payload.kind === 'subtitle' ? '#f59e0b' : '#f43f5e'),
      });
    } else {
      setDropPreview({
        trackId,
        time: dropT.value,
        duration: 3.5,
        label: 'Hier ablegen',
        color: 'var(--qc-accent)',
      });
    }
  };

  const handleTrackLaneDrop = (
    e: React.DragEvent,
    trackId: string,
    locked: boolean
  ) => {
    const mediaId = readMediaDragData(e);
    const tpl = readTemplateDragData(e);
    clearDropState();
    clearActiveDragPayload();
    if (locked || (!mediaId && !tpl)) return;
    e.preventDefault();
    e.stopPropagation();

    const dropT = snapTime(getTimeFromClientX(e.clientX), new Set()).value;
    if (tpl) {
      onDropTemplateOnTimeline(tpl, { trackId, time: dropT });
      return;
    }
    if (mediaId) {
      onDropMediaOnTrack(mediaId, trackId, dropT);
    }
  };

  const findTrackAtPointer = (clientX: number, clientY: number, kind?: 'video' | 'audio'): Track | null => {
    if (!kind) return null;
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      if (!(el instanceof HTMLElement)) continue;
      const tid = el.dataset.trackId;
      const tkind = el.dataset.trackKind;
      if (tid && tkind === kind) {
        const found = projectRef.current.tracks.find((tr) => tr.id === tid);
        if (found && !found.locked) return found;
      }
    }
    return null;
  };

  // Pointer-driven internal drag-and-drop receiver (MediaBin & Inspector -> Timeline)
  const pointerDropCtxRef = useRef({
    pxPerSec,
    snapping,
    videoTracks,
    audioTracks,
    onDropMediaOnTrack,
    onDropTemplateOnTimeline,
  });
  pointerDropCtxRef.current = {
    pxPerSec,
    snapping,
    videoTracks,
    audioTracks,
    onDropMediaOnTrack,
    onDropTemplateOnTimeline,
  };

  useEffect(() => {
    const computeTime = (clientX: number): number => {
      const scroller = scrollRef.current;
      if (!scroller) return 0;
      const rect = scroller.getBoundingClientRect();
      const x = clientX - rect.left + scroller.scrollLeft - TRACK_HEADER_W;
      const raw = Math.max(0, x / pointerDropCtxRef.current.pxPerSec);
      if (!pointerDropCtxRef.current.snapping) return raw;
      const threshSec = 8 / Math.max(12, pointerDropCtxRef.current.pxPerSec);
      const pts: number[] = [0, playheadRef.current];
      for (const c of projectRef.current.clips) {
        pts.push(c.start, c.start + getClipDuration(c));
      }
      let best = raw;
      let bestDist = threshSec;
      for (const pt of pts) {
        const d = Math.abs(raw - pt);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      return Math.max(0, best);
    };

    return subscribePointerDrag((ev) => {
      if (ev.phase === 'cancel') {
        setDragOverTrackId(null);
        setDropTargetClipId(null);
        setDropPreview(null);
        return;
      }
      if (ev.phase !== 'move' && ev.phase !== 'drop') return;

      const els = document.elementsFromPoint(ev.clientX, ev.clientY);
      let clipId: string | null = null;
      let trackLaneId: string | null = null;
      let trackHeaderId: string | null = null;
      let inTimelineZone = false;

      for (const el of els) {
        if (!(el instanceof HTMLElement)) continue;
        if (!clipId && el.dataset.clipId) clipId = el.dataset.clipId;
        if (!trackLaneId && el.dataset.trackLaneId) trackLaneId = el.dataset.trackLaneId;
        if (!trackHeaderId && el.dataset.trackHeaderId) trackHeaderId = el.dataset.trackHeaderId;
        if (el.dataset.timelineDropzone === 'true') inTimelineZone = true;
      }

      if (!inTimelineZone && !trackLaneId && !trackHeaderId && !clipId) {
        setDragOverTrackId(null);
        setDropTargetClipId(null);
        setDropPreview(null);
        return;
      }

      const payload = ev.payload;
      const ctx = pointerDropCtxRef.current;

      // 1. Clip-targeted templates (effects, color, transitions, audiofx, animations)
      if (payload.type === 'template' && isTemplateTargetingClip(payload.kind)) {
        const targetClip = clipId
          ? projectRef.current.clips.find((c) => c.id === clipId)
          : undefined;
        const targetTrack = targetClip
          ? projectRef.current.tracks.find((tr) => tr.id === targetClip.trackId)
          : undefined;
        const compatible =
          Boolean(targetClip && targetTrack && !targetTrack.locked) &&
          isClipCompatibleWithTemplate(targetClip!, payload.kind);

        if (ev.phase === 'move') {
          setDropPreview(null);
          if (compatible && targetClip && targetTrack) {
            setDropTargetClipId(targetClip.id);
            setDragOverTrackId(targetTrack.id);
          } else {
            setDropTargetClipId(null);
            setDragOverTrackId(trackLaneId && trackLaneId !== 'subtitles' ? trackLaneId : null);
          }
          return;
        }

        // drop
        setDragOverTrackId(null);
        setDropTargetClipId(null);
        setDropPreview(null);
        if (compatible && targetClip && targetTrack) {
          ctx.onDropTemplateOnTimeline(payload, {
            trackId: targetTrack.id,
            clipId: targetClip.id,
            time: computeTime(ev.clientX),
          });
        }
        return;
      }

      // 2. Media & Timeline templates (pop-ups, subtitles)
      let resolvedTrackId: string | null = null;
      let dropTime = computeTime(ev.clientX);

      if (trackLaneId === 'subtitles') {
        if (payload.type === 'template' && (payload.kind === 'subtitle' || payload.kind === 'popup')) {
          resolvedTrackId = 'subtitles';
        }
      } else if (trackLaneId) {
        const tr = projectRef.current.tracks.find((t) => t.id === trackLaneId);
        if (tr && !tr.locked) resolvedTrackId = tr.id;
      } else if (trackHeaderId) {
        const tr = projectRef.current.tracks.find((t) => t.id === trackHeaderId);
        if (tr && !tr.locked) {
          resolvedTrackId = tr.id;
          dropTime = playheadRef.current;
        }
      } else if (inTimelineZone) {
        if (payload.type === 'template' && payload.kind === 'subtitle') {
          resolvedTrackId = 'subtitles';
        } else if (payload.type === 'media' && payload.mediaKind === 'audio') {
          const fallback = ctx.audioTracks.find((t) => !t.locked) ?? ctx.audioTracks[0];
          if (fallback && !fallback.locked) resolvedTrackId = fallback.id;
        } else {
          const fallback =
            ctx.videoTracks.find((t) => !t.locked) ?? ctx.videoTracks[ctx.videoTracks.length - 1];
          if (fallback && !fallback.locked) resolvedTrackId = fallback.id;
        }
      }

      if (ev.phase === 'move') {
        setDropTargetClipId(null);
        if (!resolvedTrackId) {
          setDragOverTrackId(null);
          setDropPreview(null);
          return;
        }
        setDragOverTrackId(resolvedTrackId);
        if (payload.type === 'media') {
          setDropPreview({
            trackId: resolvedTrackId,
            time: dropTime,
            duration: payload.duration,
            label: payload.name,
            color: payload.mediaKind === 'audio' ? '#2dd4bf' : 'var(--qc-accent)',
          });
        } else {
          setDropPreview({
            trackId: resolvedTrackId,
            time: dropTime,
            duration: payload.duration ?? 3.5,
            label: payload.label,
            color: payload.color ?? (payload.kind === 'subtitle' ? '#f59e0b' : '#f43f5e'),
          });
        }
        return;
      }

      // drop
      setDragOverTrackId(null);
      setDropTargetClipId(null);
      setDropPreview(null);
      if (!resolvedTrackId) return;

      if (payload.type === 'template') {
        ctx.onDropTemplateOnTimeline(payload, { trackId: resolvedTrackId, time: dropTime });
      } else {
        ctx.onDropMediaOnTrack(payload.mediaId, resolvedTrackId, dropTime);
      }
    });
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;

      if (d.type === 'scrub') {
        const rawT = Math.min(totalDur, getTimeFromClientX(e.clientX));
        const nextT =
          timecodeFormat === 'frames' || e.altKey
            ? Math.max(0, Math.min(totalDur, Math.round(rawT * safeFps) / safeFps))
            : rawT;
        onSeek(nextT);
        return;
      }

      if (d.type === 'marquee') {
        const ox = d.marqueeOriginClientX ?? d.startX;
        const oy = d.marqueeOriginClientY ?? (d.startY ?? e.clientY);
        const dist = Math.hypot(e.clientX - ox, e.clientY - oy);
        if (!d.marqueeMoved && dist < 5) return;
        d.marqueeMoved = true;

        const scroller = scrollRef.current;
        if (!scroller) return;
        const sRect = scroller.getBoundingClientRect();
        const x1 = Math.min(ox, e.clientX);
        const x2 = Math.max(ox, e.clientX);
        const y1 = Math.min(oy, e.clientY);
        const y2 = Math.max(oy, e.clientY);

        setMarqueeRect({
          left: x1 - sRect.left + scroller.scrollLeft,
          top: y1 - sRect.top + scroller.scrollTop,
          width: Math.max(2, x2 - x1),
          height: Math.max(2, y2 - y1),
        });

        const hits = (el: Element) => {
          const r = el.getBoundingClientRect();
          return r.right >= x1 && r.left <= x2 && r.bottom >= y1 && r.top <= y2;
        };

        const hitClips: string[] = [];
        const hitPopups: string[] = [];
        const hitSubs: string[] = [];
        scroller.querySelectorAll('[data-clip-id]').forEach((el) => {
          const id = (el as HTMLElement).dataset.clipId;
          if (id && hits(el)) hitClips.push(id);
        });
        scroller.querySelectorAll('[data-popup-id]').forEach((el) => {
          const id = (el as HTMLElement).dataset.popupId;
          if (id && hits(el)) hitPopups.push(id);
        });
        scroller.querySelectorAll('[data-subtitle-id]').forEach((el) => {
          const id = (el as HTMLElement).dataset.subtitleId;
          if (id && hits(el)) hitSubs.push(id);
        });

        const baseClips = d.marqueeAdditive ? [...selectedClipIds, ...hitClips] : hitClips;
        const basePopups = d.marqueeAdditive ? [...effectivePopupIds, ...hitPopups] : hitPopups;
        const baseSubs = d.marqueeAdditive ? [...effectiveSubtitleIds, ...hitSubs] : hitSubs;
        const expanded = expandWithGroups(baseClips, basePopups, baseSubs);
        if (onSelectUnified) {
          onSelectUnified(expanded);
        } else if (expanded.clipIds.length > 0) {
          onSelectClip(expanded.clipIds[0], false);
        }
        return;
      }

      const deltaSec = (e.clientX - d.startX) / pxPerSec;

      if (d.type === 'clip-move') {
        const primaryInit = d.initialStarts.get(d.targetId) ?? 0;
        const exclude = new Set(d.initialStarts.keys());
        const res = snapTime(primaryInit + deltaSec, exclude);
        setSnapLineTime(res.snapped ? res.value : null);
        // Clamp delta so no selected item goes below 0s
        let minAllowedDelta = -Infinity;
        for (const s of d.initialStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -s);
        if (d.initialPopupStarts) {
          for (const v of d.initialPopupStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        if (d.initialSubStarts) {
          for (const v of d.initialSubStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        const appliedDelta = Math.max(minAllowedDelta === -Infinity ? -primaryInit : minAllowedDelta, res.value - primaryInit);

        const targetTrack = findTrackAtPointer(e.clientX, e.clientY, d.targetKind);
        const nextTrackId = targetTrack?.id ?? null;
        setDragOverTrackId(nextTrackId);

        const patches: Array<{ id: string; patch: Partial<TimelineClip> }> = [];
        const totalMoved =
          d.initialStarts.size + (d.initialPopupStarts?.size ?? 0) + (d.initialSubStarts?.size ?? 0);
        const isSingleMove = totalMoved === 1;
        for (const [id, initStart] of d.initialStarts.entries()) {
          const patch: Partial<TimelineClip> = {
            start: Math.max(0, Math.round((initStart + appliedDelta) * 100) / 100),
          };
          if (nextTrackId && (isSingleMove || id === d.targetId)) {
            patch.trackId = nextTrackId;
          }
          patches.push({ id, patch });
        }
        if (patches.length > 0) onUpdateClipsBatch(patches);

        if (d.initialPopupStarts && d.initialPopupStarts.size > 0) {
          const pPatches = Array.from(d.initialPopupStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
            },
          }));
          if (onUpdatePopupsBatch) {
            onUpdatePopupsBatch(pPatches);
          } else if (onUpdatePopup) {
            for (const pp of pPatches) onUpdatePopup(pp.id, pp.patch, false);
          }
        }
        if (d.initialSubStarts && d.initialSubStarts.size > 0) {
          const sPatches = Array.from(d.initialSubStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
            },
          }));
          if (onUpdateSubtitlesBatch) {
            onUpdateSubtitlesBatch(sPatches);
          } else {
            for (const sp of sPatches) onUpdateSubtitleItem(sp.id, sp.patch);
          }
        }
      } else if (d.type === 'clip-trim-l') {
        const initStart = d.initialStarts.get(d.targetId) ?? 0;
        const initTS = d.initialTrimStarts.get(d.targetId) ?? 0;
        const initTE = d.initialTrimEnds.get(d.targetId) ?? d.mediaDur;
        const maxTrimDelta = (initTE - initTS - 0.15) / d.speed;
        const clampedDelta = Math.max(-initTS / d.speed, Math.min(maxTrimDelta, deltaSec));
        const nextStart = Math.max(0, initStart + clampedDelta);
        const actualDelta = nextStart - initStart;
        onUpdateClipsBatch([
          {
            id: d.targetId,
            patch: {
              start: Math.round(nextStart * 100) / 100,
              trimStart: Math.round((initTS + actualDelta * d.speed) * 100) / 100,
            },
          },
        ]);
      } else if (d.type === 'clip-trim-r') {
        const initTS = d.initialTrimStarts.get(d.targetId) ?? 0;
        const initTE = d.initialTrimEnds.get(d.targetId) ?? d.mediaDur;
        const nextTE = Math.max(initTS + 0.15, Math.min(d.mediaDur, initTE + deltaSec * d.speed));
        onUpdateClipsBatch([{ id: d.targetId, patch: { trimEnd: Math.round(nextTE * 100) / 100 } }]);
      } else if (d.type === 'popup-move' && (onUpdatePopup || onUpdatePopupsBatch)) {
        const initPopup = d.initialPopupStarts?.get(d.targetId);
        const initStart = initPopup?.start ?? d.initialStarts.get(d.targetId) ?? 0;
        const res = snapTime(initStart + deltaSec, new Set(d.initialStarts.keys()));
        setSnapLineTime(res.snapped ? res.value : null);
        let minAllowedDelta = -initStart;
        for (const s of d.initialStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -s);
        if (d.initialPopupStarts) {
          for (const v of d.initialPopupStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        if (d.initialSubStarts) {
          for (const v of d.initialSubStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        const appliedDelta = Math.max(minAllowedDelta, res.value - initStart);
        const totalMoved =
          d.initialStarts.size + (d.initialPopupStarts?.size ?? 0) + (d.initialSubStarts?.size ?? 0);
        const targetTrack = totalMoved === 1 ? findTrackAtPointer(e.clientX, e.clientY, 'video') : null;
        setDragOverTrackId(targetTrack?.id ?? null);

        if (d.initialPopupStarts && d.initialPopupStarts.size > 0) {
          const pPatches = Array.from(d.initialPopupStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
              ...(id === d.targetId && targetTrack ? { trackId: targetTrack.id } : {}),
            },
          }));
          if (onUpdatePopupsBatch) onUpdatePopupsBatch(pPatches);
          else if (onUpdatePopup) for (const pp of pPatches) onUpdatePopup(pp.id, pp.patch, false);
        }
        if (d.initialStarts.size > 0) {
          onUpdateClipsBatch(
            Array.from(d.initialStarts.entries()).map(([id, s]) => ({
              id,
              patch: { start: Math.max(0, Math.round((s + appliedDelta) * 100) / 100) },
            }))
          );
        }
        if (d.initialSubStarts && d.initialSubStarts.size > 0) {
          const sPatches = Array.from(d.initialSubStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
            },
          }));
          if (onUpdateSubtitlesBatch) onUpdateSubtitlesBatch(sPatches);
          else for (const sp of sPatches) onUpdateSubtitleItem(sp.id, sp.patch);
        }
      } else if (d.type === 'popup-trim-l' && onUpdatePopup) {
        const initStart = d.initialStarts.get(d.targetId) ?? 0;
        const nextStart = Math.max(0, Math.min(d.initialEnd - 0.3, Math.round((initStart + deltaSec) * 100) / 100));
        onUpdatePopup(d.targetId, { start: nextStart }, false);
      } else if (d.type === 'popup-trim-r' && onUpdatePopup) {
        const initStart = d.initialStarts.get(d.targetId) ?? 0;
        const nextEnd = Math.max(initStart + 0.3, Math.round((d.initialEnd + deltaSec) * 100) / 100);
        onUpdatePopup(d.targetId, { end: nextEnd }, false);
      } else if (d.type === 'sub-move') {
        const initSub = d.initialSubStarts?.get(d.targetId);
        const initStart = initSub?.start ?? d.initialStarts.get(d.targetId) ?? 0;
        const res = snapTime(initStart + deltaSec, new Set(d.initialStarts.keys()));
        setSnapLineTime(res.snapped ? res.value : null);
        let minAllowedDelta = -initStart;
        for (const s of d.initialStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -s);
        if (d.initialPopupStarts) {
          for (const v of d.initialPopupStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        if (d.initialSubStarts) {
          for (const v of d.initialSubStarts.values()) minAllowedDelta = Math.max(minAllowedDelta, -v.start);
        }
        const appliedDelta = Math.max(minAllowedDelta, res.value - initStart);

        if (d.initialSubStarts && d.initialSubStarts.size > 0) {
          const sPatches = Array.from(d.initialSubStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
            },
          }));
          if (onUpdateSubtitlesBatch) onUpdateSubtitlesBatch(sPatches);
          else for (const sp of sPatches) onUpdateSubtitleItem(sp.id, sp.patch);
        } else {
          const dur = d.initialEnd - initStart;
          const nextStart = Math.max(0, Math.round((initStart + appliedDelta) * 100) / 100);
          onUpdateSubtitleItem(d.targetId, { start: nextStart, end: Math.round((nextStart + dur) * 100) / 100 });
        }
        if (d.initialStarts.size > 0) {
          onUpdateClipsBatch(
            Array.from(d.initialStarts.entries()).map(([id, s]) => ({
              id,
              patch: { start: Math.max(0, Math.round((s + appliedDelta) * 100) / 100) },
            }))
          );
        }
        if (d.initialPopupStarts && d.initialPopupStarts.size > 0) {
          const pPatches = Array.from(d.initialPopupStarts.entries()).map(([id, init]) => ({
            id,
            patch: {
              start: Math.max(0, Math.round((init.start + appliedDelta) * 100) / 100),
              end: Math.max(0.3, Math.round((init.end + appliedDelta) * 100) / 100),
            },
          }));
          if (onUpdatePopupsBatch) onUpdatePopupsBatch(pPatches);
          else if (onUpdatePopup) for (const pp of pPatches) onUpdatePopup(pp.id, pp.patch, false);
        }
      } else if (d.type === 'sub-trim-r') {
        const initStart = d.initialStarts.get(d.targetId) ?? 0;
        const nextEnd = Math.max(initStart + 0.3, Math.round((d.initialEnd + deltaSec) * 100) / 100);
        onUpdateSubtitleItem(d.targetId, { end: nextEnd });
      } else if (d.type === 'kf-move' && d.kfIds && d.kfBaseKeyframes) {
        const maxDur = Math.max(0.1, d.kfClipDur ?? 1);
        const initT = d.kfInitTime ?? 0;
        const nextT = Math.round(Math.max(0, Math.min(maxDur, initT + deltaSec)) * 100) / 100;
        const idSet = new Set(d.kfIds);
        const nextKfs = d.kfBaseKeyframes
          .map((kf) => (idSet.has(kf.id) ? { ...kf, time: nextT } : kf))
          .sort((a, b) => a.time - b.time);
        onUpdateClipsBatch([{ id: d.targetId, patch: { keyframes: nextKfs } }]);
      } else if (d.type === 'vol-line') {
        const laneH = Math.max(18, d.volLaneHeight ?? 40);
        const deltaY = (d.startY ?? e.clientY) - e.clientY;
        const nextVol = Math.round(Math.max(0, Math.min(2, (d.volInit ?? 1) + (deltaY / laneH) * 2)) * 100) / 100;
        onUpdateClipsBatch([{ id: d.targetId, patch: { volume: nextVol, muted: nextVol <= 0.001 } }]);
      } else if (d.type === 'vol-kf' && d.volKfId && d.volBaseKfs) {
        const laneH = Math.max(18, d.volLaneHeight ?? 40);
        const maxDur = Math.max(0.1, d.kfClipDur ?? 1);
        const deltaY = (d.startY ?? e.clientY) - e.clientY;
        const nextT = Math.round(Math.max(0, Math.min(maxDur, (d.kfInitTime ?? 0) + deltaSec)) * 100) / 100;
        const nextVol = Math.round(Math.max(0, Math.min(2, (d.volInit ?? 1) + (deltaY / laneH) * 2)) * 100) / 100;
        const nextKfs = d.volBaseKfs
          .map((k) => (k.id === d.volKfId ? { ...k, time: nextT, volume: nextVol } : k))
          .sort((a, b) => a.time - b.time);
        onUpdateClipsBatch([{ id: d.targetId, patch: { volumeKeyframes: nextKfs } }]);
      }
    };

    const onUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (d?.type === 'marquee' && !d.marqueeMoved) {
        // Simple click on empty track lane -> seek playhead and clear selection (unless shift held)
        const nextT = Math.min(totalDur, getTimeFromClientX(e.clientX));
        onSeek(nextT);
        if (!d.marqueeAdditive && onSelectUnified) {
          onSelectUnified({ clipIds: [], popupIds: [], subtitleIds: [] });
        }
      }
      dragRef.current = null;
      setMarqueeRect(null);
      setSnapLineTime(null);
      setDragOverTrackId(null);
    };

    const onBlur = () => {
      dragRef.current = null;
      setMarqueeRect(null);
      setSnapLineTime(null);
      setDragOverTrackId(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    pxPerSec,
    totalDur,
    snapping,
    project.tracks,
    selectedClipIds,
    effectivePopupIds,
    effectiveSubtitleIds,
    onSeek,
    onSelectClip,
    onSelectUnified,
    onUpdateClipsBatch,
    onUpdatePopup,
    onUpdatePopupsBatch,
    onUpdateSubtitleItem,
    onUpdateSubtitlesBatch,
    timecodeFormat,
    safeFps,
  ]);

  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: 'clip-move' | 'clip-trim-l' | 'clip-trim-r',
    track: Track
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (track.locked) return;

    if (razorMode && mode === 'clip-move') {
      const clickT = getTimeFromClientX(e.clientX);
      onSeek(clickT);
      onSelectClip(clip.id, false);
      setTimeout(() => onSplitAtPlayhead(clip.id), 0);
      return;
    }

    const alreadySelected = selectedClipIds.includes(clip.id);
    if (e.shiftKey) {
      const nextClips = alreadySelected
        ? selectedClipIds.filter((x) => x !== clip.id)
        : [...selectedClipIds, clip.id];
      const expanded = expandWithGroups(nextClips, effectivePopupIds, effectiveSubtitleIds);
      if (onSelectUnified) onSelectUnified(expanded);
      else onSelectClip(clip.id, true);
    } else if (!alreadySelected) {
      const expanded = expandWithGroups([clip.id], [], []);
      if (onSelectUnified) onSelectUnified(expanded);
      else {
        onSelectClip(clip.id, false);
        onSelectPopup(null);
        onSelectSubtitle(null);
      }
    }
    onSnapshotHistory();

    const activeSel =
      mode === 'clip-move' && alreadySelected && !e.shiftKey
        ? expandWithGroups(selectedClipIds, effectivePopupIds, effectiveSubtitleIds)
        : expandWithGroups([clip.id], [], []);
    const maps = buildMultiDragMaps(activeSel.clipIds, activeSel.popupIds, activeSel.subtitleIds);

    const mediaDur = mediaMap.get(clip.mediaId)?.duration ?? clip.trimEnd;
    dragRef.current = {
      type: mode,
      startX: e.clientX,
      targetId: clip.id,
      targetKind: clip.kind,
      ...maps,
      initialEnd: clip.start + getClipDuration(clip),
      mediaDur,
      speed: clip.speed || 1,
    };
  };

  const commitTrackRename = (trackId: string | 'subtitles') => {
    const trimmed = trackNameDraft.trim();
    if (trimmed) {
      if (trackId === 'subtitles') {
        onUpdateSubtitlesSettings({ trackName: trimmed });
      } else {
        onUpdateTrack(trackId, { name: trimmed });
      }
    }
    setEditingTrackId(null);
    setTrackNameDraft('');
  };

  const startTrackRename = (trackId: string | 'subtitles', currentName: string) => {
    setEditingTrackId(trackId);
    setTrackNameDraft(currentName);
  };

  const cullMinPx = viewportBand.left - 360;
  const cullMaxPx = viewportBand.left + viewportBand.width + 360;
  const isRangeVisible = (leftPx: number, widthPx: number) =>
    leftPx + widthPx >= cullMinPx && leftPx <= cullMaxPx;

  const majorStep =
    pxPerSec >= 180
      ? 0.5
      : pxPerSec >= 90
        ? 1
        : pxPerSec >= 45
          ? 2
          : pxPerSec >= 20
            ? 5
            : pxPerSec >= 9
              ? 10
              : pxPerSec >= 4
                ? 20
                : pxPerSec >= 1.8
                  ? 30
                  : pxPerSec >= 0.9
                    ? 60
                    : pxPerSec >= 0.45
                      ? 120
                      : pxPerSec >= 0.25
                        ? 300
                        : 600;
  const ticks: number[] = [];
  for (let s = 0; s <= totalDur; s += majorStep) {
    const rounded = Math.round(s * 10) / 10;
    const x = rounded * pxPerSec;
    if (x >= cullMinPx - 80 && x <= cullMaxPx + 80) {
      ticks.push(rounded);
    }
  }

  const contextClip = contextMenu ? project.clips.find((c) => c.id === contextMenu.clipId) : null;
  const pickerClip = transPicker
    ? project.clips.find((c): c is VideoClip => c.id === transPicker.clipId && c.kind === 'video')
    : null;

  const renderTrackHeader = (track: Track, listIdx: number, listLen: number) => {
    const isVideo = track.kind === 'video';
    const isEditing = editingTrackId === track.id;
    const isDropTarget = dragOverTrackId === track.id;
    const canDelete = listLen > 1;
    // In video list, visual top is highest order (+1 moves up); in audio list, visual top is lowest order (-1 moves up)
    const canMoveUp = listIdx > 0;
    const canMoveDown = listIdx < listLen - 1;
    const upDir: -1 | 1 = isVideo ? 1 : -1;
    const downDir: -1 | 1 = isVideo ? -1 : 1;

    return (
      <div
        data-track-header-id={track.id}
        className={`qc-tl-header sticky left-0 z-40 flex shrink-0 flex-col justify-center gap-1 px-2.5 transition-colors ${
          isDropTarget ? 'ring-1 ring-inset ring-[var(--qc-accent)] bg-[var(--qc-accent-soft)]' : ''
        }`}
        style={{ width: TRACK_HEADER_W }}
        onDragOver={(e) => {
          if (track.locked || !isQuickCutInternalDrag(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          setDragOverTrackId(track.id);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDragOverTrackId((prev) => (prev === track.id ? null : prev));
          }
        }}
        onDrop={(e) => {
          const mediaId = readMediaDragData(e);
          const tpl = readTemplateDragData(e);
          clearDropState();
          clearActiveDragPayload();
          if (track.locked || (!mediaId && !tpl)) return;
          e.preventDefault();
          e.stopPropagation();
          const dropT = playheadRef.current;
          if (tpl) {
            onDropTemplateOnTimeline(tpl, { trackId: track.id, time: dropT });
          } else if (mediaId) {
            onDropMediaOnTrack(mediaId, track.id, dropT);
          }
        }}
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className={`qc-tl-badge inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                isVideo ? 'qc-tl-badge-v' : 'qc-tl-badge-a'
              }`}
              title={isVideo ? 'Video-Spur' : 'Audio-Spur'}
            >
              {isVideo ? <Film className="h-2.5 w-2.5" /> : <Music className="h-2.5 w-2.5" />}
              {isVideo ? 'V' : 'A'}
            </span>

            {isEditing ? (
              <input
                type="text"
                autoFocus
                value={trackNameDraft}
                onChange={(e) => setTrackNameDraft(e.target.value)}
                onBlur={() => commitTrackRename(track.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTrackRename(track.id);
                  if (e.key === 'Escape') {
                    setEditingTrackId(null);
                    setTrackNameDraft('');
                  }
                }}
                onClick={(e) => e.stopPropagation()}
                className="w-full min-w-0 rounded-md bg-[#0b0b11] px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100 outline-none ring-1 ring-[var(--qc-accent)]"
              />
            ) : (
              <button
                type="button"
                onDoubleClick={() => startTrackRename(track.id, track.name)}
                className="group/name flex min-w-0 flex-1 items-center gap-1 text-left cursor-text"
                title="Doppelklick zum Umbenennen"
              >
                <span className="truncate text-[11px] font-semibold text-zinc-200">{track.name}</span>
                <Pencil
                  onClick={(e) => {
                    e.stopPropagation();
                    startTrackRename(track.id, track.name);
                  }}
                  className="h-2.5 w-2.5 shrink-0 text-zinc-600 opacity-0 group-hover/name:opacity-100 hover:text-zinc-200 cursor-pointer"
                />
              </button>
            )}
          </div>

          {/* Reorder & Delete tiny actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() => onReorderTrack(track.id, upDir)}
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-[#1f1f2d] hover:text-zinc-100 disabled:opacity-20 cursor-pointer"
              title="Spur nach oben"
            >
              <ArrowUp className="h-2.5 w-2.5" />
            </button>
            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() => onReorderTrack(track.id, downDir)}
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-[#1f1f2d] hover:text-zinc-100 disabled:opacity-20 cursor-pointer"
              title="Spur nach unten"
            >
              <ArrowDown className="h-2.5 w-2.5" />
            </button>
            <button
              type="button"
              disabled={!canDelete}
              onClick={() => onDeleteTrack(track.id)}
              className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-20 cursor-pointer"
              title={canDelete ? 'Spur löschen' : 'Letzte Spur kann nicht gelöscht werden'}
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {isVideo && (
            <button
              type="button"
              onClick={() => onUpdateTrack(track.id, { visible: !track.visible })}
              className={`flex h-5 items-center gap-1 rounded px-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                track.visible
                  ? 'text-zinc-400 hover:bg-[#1f1f2d] hover:text-zinc-100'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
              title={track.visible ? 'Spur ausblenden' : 'Spur einblenden'}
            >
              {track.visible ? <Eye className="h-2.5 w-2.5" /> : <EyeOff className="h-2.5 w-2.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => onUpdateTrack(track.id, { muted: !track.muted })}
            className={`flex h-5 w-5 items-center justify-center rounded font-mono text-[9px] font-semibold transition-colors cursor-pointer ${
              track.muted
                ? 'bg-rose-500/20 text-rose-300'
                : 'text-zinc-400 hover:bg-[#1f1f2d] hover:text-zinc-100'
            }`}
            title="Stumm schalten (Mute)"
          >
            M
          </button>
          <button
            type="button"
            onClick={() => onUpdateTrack(track.id, { solo: !track.solo })}
            className={`flex h-5 w-5 items-center justify-center rounded font-mono text-[9px] font-semibold transition-colors cursor-pointer ${
              track.solo
                ? 'bg-amber-400/20 text-amber-200'
                : 'text-zinc-400 hover:bg-[#1f1f2d] hover:text-zinc-100'
            }`}
            title="Solo"
          >
            S
          </button>
          <button
            type="button"
            onClick={() => onUpdateTrack(track.id, { locked: !track.locked })}
            className={`flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
              track.locked
                ? 'bg-[#2a2a3b] text-zinc-100'
                : 'text-zinc-500 hover:bg-[#1f1f2d] hover:text-zinc-100'
            }`}
            title={track.locked ? 'Spur entsperren' : 'Spur sperren'}
          >
            {track.locked ? <Lock className="h-2.5 w-2.5" /> : <Unlock className="h-2.5 w-2.5" />}
          </button>
        </div>
      </div>
    );
  };

  const renderTrackRow = (track: Track, listIdx: number, listLen: number, height: number) => {
    const trackClips = project.clips
      .filter((c) => c.trackId === track.id)
      .sort((a, b) => a.start - b.start);
    const defaultPopupTrackId = videoTracks[0]?.id;
    const trackPopups =
      track.kind === 'video'
        ? project.popups.filter((p) => {
            if (p.trackId && videoTracks.some((vt) => vt.id === p.trackId)) {
              return p.trackId === track.id;
            }
            return track.id === defaultPopupTrackId;
          })
        : [];
    const isDropTarget = dragOverTrackId === track.id;

    return (
      <div
        key={track.id}
        data-track-row-kind={track.kind}
        className="qc-tl-row flex items-stretch"
        style={{ height, width: TRACK_HEADER_W + timelineWidth }}
      >
        {renderTrackHeader(track, listIdx, listLen)}

        <div
          data-track-id={track.id}
          data-track-lane-id={track.id}
          data-track-kind={track.kind}
          className={`relative z-0 shrink-0 overflow-hidden transition-colors ${track.locked ? 'opacity-65' : ''} ${
            isDropTarget ? 'bg-[var(--qc-accent-soft)] shadow-[inset_0_0_0_1.5px_var(--qc-accent)]' : ''
          }`}
          style={{ width: timelineWidth, height }}
          onPointerDown={beginLanePointerDown}
          onDragOver={(e) => handleTrackLaneDragOver(e, track.id, track.locked)}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setDragOverTrackId((prev) => (prev === track.id ? null : prev));
              setDropPreview((prev) => (prev?.trackId === track.id ? null : prev));
            }
          }}
          onDrop={(e) => handleTrackLaneDrop(e, track.id, track.locked)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!onAddMarker) return;
            setContextMenu(null);
            setTransPicker(null);
            setMarkerLabelDraft('');
            setMarkerMenu({ x: e.clientX, y: e.clientY, time: getTimeFromClientX(e.clientX) });
          }}
        >
          {/* Ghost drop preview bar */}
          {dropPreview && dropPreview.trackId === track.id && (
            <div
              className="pointer-events-none absolute top-1.5 bottom-1.5 z-30 flex items-center overflow-hidden rounded-lg px-2 text-[10px] font-semibold text-white shadow-[0_6px_20px_rgba(0,0,0,0.55)]"
              style={{
                left: dropPreview.time * pxPerSec,
                width: Math.max(44, dropPreview.duration * pxPerSec),
                backgroundColor: dropPreview.color,
                opacity: 0.42,
                boxShadow: `inset 0 0 0 1.5px ${dropPreview.color}`,
              }}
            >
              <span className="truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                + {dropPreview.label}
              </span>
            </div>
          )}

          {trackClips.map((clip, idx) => {
            const dur = getClipDuration(clip);
            const leftPx = clip.start * pxPerSec;
            const widthPx = Math.max(20, dur * pxPerSec);
            const isSelected = selectedClipIds.includes(clip.id);
            if (!isSelected && !isRangeVisible(leftPx, widthPx)) return null;
            const isVideo = clip.kind === 'video';
            const prevClip = idx > 0 ? trackClips[idx - 1] : null;
            const prevEnd = prevClip ? prevClip.start + getClipDuration(prevClip) : -10;
            const hasAdjacentPrev = isVideo && prevClip && Math.abs(clip.start - prevEnd) < 2.6;

            const hasAnim = isVideo && (clip.animIn !== 'none' || clip.animOut !== 'none');
            const hasCustomScale = isVideo && Math.abs(clip.scale - 1) > 0.02;
            const hasTransition = isVideo && clip.transitionIn !== 'none';
            const hasKeyframes = isVideo && (clip.keyframes?.length ?? 0) > 0;
            const waveformBars = !isVideo ? getWaveformBars(clip.id + clip.name, widthPx) : [];

            return (
              <React.Fragment key={clip.id}>
                <div
                  data-clip-id={clip.id}
                  data-clip-kind={clip.kind}
                  data-selected={isSelected ? 'true' : undefined}
                  data-adj={isVideo && clip.isAdjustmentLayer ? 'true' : undefined}
                  className={`qc-tl-clip group absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded-lg select-none transition-shadow ${
                    isSelected
                      ? isVideo && clip.isAdjustmentLayer
                        ? 'qc-tl-clip-adj is-selected z-20'
                        : isVideo
                          ? 'qc-tl-clip-video is-selected z-20'
                          : 'qc-tl-clip-audio is-selected z-20'
                      : isVideo && clip.isAdjustmentLayer
                        ? 'qc-tl-clip-adj z-10'
                        : isVideo
                          ? 'qc-tl-clip-video z-10'
                          : 'qc-tl-clip-audio z-10'
                  } ${razorMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
                  style={{ left: leftPx, width: widthPx }}
                  onPointerDown={(e) => startClipDrag(e, clip, 'clip-move', track)}
                  onDragOver={(e) => {
                    if (track.locked) return;
                    const payload = getActiveDragPayload();
                    if (
                      payload?.type === 'template' &&
                      isTemplateTargetingClip(payload.kind) &&
                      isClipCompatibleWithTemplate(clip, payload.kind)
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = 'copy';
                      setDropTargetClipId(clip.id);
                      setDragOverTrackId(track.id);
                      setDropPreview(null);
                    } else if (isQuickCutInternalDrag(e)) {
                      // Allow media drags over existing clips to pass straight to track lane!
                      handleTrackLaneDragOver(e, track.id, track.locked);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDropTargetClipId((prev) => (prev === clip.id ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    const tpl = readTemplateDragData(e);
                    if (
                      !track.locked &&
                      tpl &&
                      isTemplateTargetingClip(tpl.kind) &&
                      isClipCompatibleWithTemplate(clip, tpl.kind)
                    ) {
                      e.preventDefault();
                      e.stopPropagation();
                      clearDropState();
                      clearActiveDragPayload(60);
                      const dropT = snapTime(getTimeFromClientX(e.clientX), new Set()).value;
                      onDropTemplateOnTimeline(tpl, {
                        trackId: track.id,
                        clipId: clip.id,
                        time: dropT,
                      });
                      return;
                    }
                    // Otherwise treat as lane drop (e.g. dropping media directly over a clip)
                    handleTrackLaneDrop(e, track.id, track.locked);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selectedClipIds.includes(clip.id)) {
                      onSelectClip(clip.id, false);
                    }
                    setTransPicker(null);
                    setContextMenu({ x: e.clientX, y: e.clientY, clipId: clip.id });
                  }}
                >
                  {dropTargetClipId === clip.id && (() => {
                    const active = getActiveDragPayload();
                    return (
                      <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-lg bg-[var(--qc-accent-soft)] ring-2 ring-inset ring-[var(--qc-accent)]">
                        <span className="rounded-md bg-black/80 px-2 py-0.5 text-[10px] font-semibold text-white shadow">
                          {active?.type === 'template' ? `+ ${active.label}` : 'Anwenden'}
                        </span>
                      </div>
                    );
                  })()}
                  {proTask && proTask.clipId === clip.id && (
                    <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-1 rounded-lg bg-black/65 px-2 backdrop-blur-[1px]">
                      <div className="flex max-w-full items-center gap-1 text-[9.5px] font-semibold text-amber-200">
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin text-amber-300" />
                        <span className="truncate">
                          {proTask.kind === 'reverse'
                            ? 'Reverse…'
                            : proTask.kind === 'stabilize'
                              ? 'Stabilisiere…'
                              : 'Standbild…'}
                        </span>
                      </div>
                      <div className="h-1 w-full max-w-[110px] overflow-hidden rounded-full bg-white/15">
                        <div className="qc-progress-indeterminate h-full rounded-full bg-gradient-to-r from-sky-400 via-[var(--qc-accent)] to-amber-300" />
                      </div>
                    </div>
                  )}
                  {/* Audio waveform decorative pattern */}
                  {!isVideo && (
                    <div className="pointer-events-none absolute inset-x-1 bottom-1 top-1 flex items-center justify-between gap-[2px] opacity-50">
                      {waveformBars.map((amp, bIdx) => (
                        <span
                          key={bIdx}
                          className="qc-tl-wave w-[2.5px] rounded-full"
                          style={{ height: `${Math.round(amp * 100)}%` }}
                        />
                      ))}
                    </div>
                  )}

                  {/* Left / Right subtle fade gradients */}
                  {clip.fadeInSec > 0.05 && (
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0 bg-gradient-to-r from-black/65 to-transparent"
                      style={{ width: Math.min(widthPx * 0.45, clip.fadeInSec * pxPerSec) }}
                    />
                  )}
                  {clip.fadeOutSec > 0.05 && (
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 bg-gradient-to-l from-black/65 to-transparent"
                      style={{ width: Math.min(widthPx * 0.45, clip.fadeOutSec * pxPerSec) }}
                    />
                  )}

                  {/* Thumbnail accent strip for video */}
                  {isVideo && mediaMap.get(clip.mediaId)?.thumbnailUrl && (
                    <img
                      src={mediaMap.get(clip.mediaId)!.thumbnailUrl}
                      alt=""
                      className="pointer-events-none h-full w-11 shrink-0 object-cover opacity-80"
                    />
                  )}

                  <div className="relative z-10 min-w-0 flex-1 px-2.5">
                    <div className="flex items-center gap-1.5">
                      {clip.groupId && (
                        <span
                          className="inline-flex h-2 w-2 shrink-0 rounded-full bg-fuchsia-400 shadow-[0_0_6px_rgba(232,121,249,0.85)]"
                          title="Teil einer Gruppe"
                        />
                      )}
                      {isVideo && clip.isAdjustmentLayer && (
                        <Sparkles className="h-3 w-3 shrink-0 text-purple-300" />
                      )}
                      {isVideo && clip.isFreezeFrame && (
                        <Snowflake className="h-2.5 w-2.5 shrink-0 text-sky-300" />
                      )}
                      <span className="truncate text-[11px] font-semibold text-zinc-50 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                        {isVideo && clip.isAdjustmentLayer ? clip.name || 'Einstellungsebene' : clip.name}
                      </span>
                      {clip.muted && <VolumeX className="h-3 w-3 shrink-0 text-rose-300" />}
                      {isVideo && clip.audioDetached && <Unlink className="h-2.5 w-2.5 shrink-0 text-indigo-200/80" />}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 overflow-hidden text-[9px] font-mono tabular-nums text-zinc-300/80">
                      <span>{dur.toFixed(1)}s</span>
                      {Math.abs(clip.speed - 1) > 0.02 && <span>· {clip.speed.toFixed(2)}x</span>}
                      {hasCustomScale && <span>· {Math.round(clip.scale * 100)}%</span>}
                      {isVideo && clip.isReversed && <span className="text-sky-300">· ◀</span>}
                      {isVideo && clip.mask?.enabled && clip.mask.shape !== 'none' && (
                        <span className="text-emerald-300">· Maske</span>
                      )}
                      {isVideo && clip.lut && <span className="text-amber-200">· LUT</span>}
                      {isVideo && clip.blendMode && clip.blendMode !== 'source-over' && (
                        <span className="text-violet-300">· {clip.blendMode}</span>
                      )}
                      {hasKeyframes && <span className="text-amber-300">· ◆{clip.keyframes!.length}</span>}
                      {hasAnim && <span className="text-amber-300">· Anim</span>}
                      {hasTransition && (
                        <span className="truncate text-indigo-200">· {getTransitionLabel(clip.transitionIn)}</span>
                      )}
                    </div>
                  </div>

                  {/* Interactive Audio Volume Automation Strip (Audio clips + Video clips with audio) */}
                  {(() => {
                    const asset = mediaMap.get(clip.mediaId);
                    const hasClipAudio = !isVideo || (Boolean(asset?.hasAudio) && !clip.audioDetached);
                    if (!hasClipAudio) return null;
                    const vKfs = [...(clip.volumeKeyframes ?? [])].sort((a, b) => a.time - b.time);
                    const laneH = isVideo ? 18 : 34;
                    const volToY = (vol: number) => Math.max(2, Math.min(laneH - 2, laneH - (Math.max(0, Math.min(2, vol)) / 2) * laneH));
                    const baseY = volToY(clip.muted ? 0 : clip.volume);

                    const polylinePts: string[] = [];
                    if (vKfs.length > 0) {
                      const firstY = volToY(vKfs[0].volume);
                      polylinePts.push(`0,${firstY}`);
                      for (let i = 0; i < vKfs.length; i++) {
                        const kf = vKfs[i];
                        const x = Math.max(0, Math.min(widthPx, (kf.time / Math.max(0.05, dur)) * widthPx));
                        const y = volToY(kf.volume);
                        if (i > 0 && kf.mode === 'cut') {
                          const prevY = volToY(vKfs[i - 1].volume);
                          polylinePts.push(`${x},${prevY}`);
                        }
                        polylinePts.push(`${x},${y}`);
                      }
                      polylinePts.push(`${widthPx},${volToY(vKfs[vKfs.length - 1].volume)}`);
                    } else {
                      polylinePts.push(`0,${baseY}`, `${widthPx},${baseY}`);
                    }

                    return (
                      <div
                        className={`absolute inset-x-0 bottom-0 z-20 ${
                          isVideo ? 'border-t border-teal-400/30 bg-[#0d1f1d]/70' : ''
                        }`}
                        style={{ height: laneH }}
                        onDoubleClick={(e) => {
                          if (track.locked) return;
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const localT = Math.round(Math.max(0, Math.min(dur, ((e.clientX - rect.left) / rect.width) * dur)) * 100) / 100;
                          const volVal = Math.round(Math.max(0, Math.min(2, (1 - (e.clientY - rect.top) / rect.height) * 2)) * 100) / 100;
                          onSnapshotHistory();
                          const next: VolumeKeyframe[] = [
                            ...vKfs,
                            {
                              id: `vkf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                              time: localT,
                              volume: volVal,
                              mode: 'smooth' as const,
                            },
                          ].sort((a, b) => a.time - b.time);
                          onUpdateClipsBatch([{ id: clip.id, patch: { volumeKeyframes: next } }]);
                        }}
                        title="Lautstärke-Linie ziehen · Doppelklick für Lautstärke-Keyframe (Smooth / Cut)"
                      >
                        <svg className="pointer-events-none h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${widthPx} ${laneH}`}>
                          <polyline
                            fill="none"
                            stroke={clip.muted ? 'rgba(244,63,94,0.65)' : '#2dd4bf'}
                            strokeWidth={isVideo ? '1.5' : '2'}
                            points={polylinePts.join(' ')}
                          />
                        </svg>
                        {/* Direct drag handle along base line when no keyframes */}
                        {!track.locked && vKfs.length === 0 && (
                          <div
                            className="absolute inset-x-0 h-2.5 -translate-y-1/2 cursor-ns-resize"
                            style={{ top: baseY }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectClip(clip.id, false);
                              onSnapshotHistory();
                              dragRef.current = {
                                type: 'vol-line',
                                startX: e.clientX,
                                startY: e.clientY,
                                targetId: clip.id,
                                initialTrackIds: new Map(),
                                initialStarts: new Map(),
                                initialTrimStarts: new Map(),
                                initialTrimEnds: new Map(),
                                initialEnd: 0,
                                mediaDur: dur,
                                speed: 1,
                                volInit: clip.volume,
                                volLaneHeight: laneH,
                              };
                            }}
                          />
                        )}
                        {/* Volume Keyframe nodes */}
                        {vKfs.map((kf) => {
                          const leftP = Math.max(1, Math.min(99, (kf.time / Math.max(0.05, dur)) * 100));
                          const topPx = volToY(kf.volume);
                          return (
                            <button
                              key={kf.id}
                              type="button"
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                if (track.locked) return;
                                onSelectClip(clip.id, false);
                                onSnapshotHistory();
                                dragRef.current = {
                                  type: 'vol-kf',
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  targetId: clip.id,
                                  initialTrackIds: new Map(),
                                  initialStarts: new Map(),
                                  initialTrimStarts: new Map(),
                                  initialTrimEnds: new Map(),
                                  initialEnd: 0,
                                  mediaDur: dur,
                                  speed: 1,
                                  kfInitTime: kf.time,
                                  kfClipDur: dur,
                                  volInit: kf.volume,
                                  volKfId: kf.id,
                                  volBaseKfs: vKfs,
                                  volLaneHeight: laneH,
                                };
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (track.locked || Math.abs(e.movementX) > 2 || Math.abs(e.movementY) > 2) return;
                                const next = vKfs.map((x) =>
                                  x.id === kf.id ? { ...x, mode: x.mode === 'smooth' ? 'cut' : 'smooth' } : x
                                ) as VolumeKeyframe[];
                                onUpdateClipsBatch([{ id: clip.id, patch: { volumeKeyframes: next } }]);
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (track.locked) return;
                                onSnapshotHistory();
                                onUpdateClipsBatch([
                                  { id: clip.id, patch: { volumeKeyframes: vKfs.filter((x) => x.id !== kf.id) } },
                                ]);
                              }}
                              className={`absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 cursor-move border border-black ${
                                kf.mode === 'cut' ? 'rounded-none bg-amber-300' : 'rotate-45 rounded-[1px] bg-teal-300'
                              }`}
                              style={{ left: `${leftP}%`, top: topPx }}
                              title={`${Math.round(kf.volume * 100)}% · ${kf.time.toFixed(2)}s · ${kf.mode === 'smooth' ? 'Smooth' : 'Hard Cut'} (Klick: Modus wechseln, Rechtsklick: löschen)`}
                            />
                          );
                        })}
                      </div>
                    );
                  })()}

                  {/* Interactive Filmora-style keyframe diamond handles along upper-bottom of video clip */}
                  {isVideo && hasKeyframes && (() => {
                    const sorted = [...clip.keyframes!].sort((a, b) => a.time - b.time);
                    const groups: Array<{ time: number; ids: string[]; labels: string[] }> = [];
                    for (const kf of sorted) {
                      const last = groups[groups.length - 1];
                      if (last && Math.abs(kf.time - last.time) <= KF_TIME_EPS) {
                        last.ids.push(kf.id);
                        last.labels.push(kf.property);
                      } else {
                        groups.push({ time: kf.time, ids: [kf.id], labels: [kf.property] });
                      }
                    }
                    const firstPct = Math.max(2, Math.min(98, (groups[0].time / Math.max(0.1, dur)) * 100));
                    const lastPct = Math.max(2, Math.min(98, (groups[groups.length - 1].time / Math.max(0.1, dur)) * 100));
                    const localPlayhead = playheadRef.current - clip.start;

                    return (
                      <div className="absolute inset-x-0 bottom-[18px] z-20 h-3">
                        {groups.length >= 2 && (
                          <div
                            className="pointer-events-none absolute top-1/2 h-[1px] -translate-y-1/2 bg-amber-300/45"
                            style={{ left: `${firstPct}%`, width: `${Math.max(0, lastPct - firstPct)}%` }}
                          />
                        )}
                        {groups.map((grp) => {
                          const pct = Math.max(2, Math.min(98, (grp.time / Math.max(0.1, dur)) * 100));
                          const isAtPlayhead = Math.abs(localPlayhead - grp.time) <= KF_TIME_EPS;
                          return (
                            <button
                              key={`${clip.id}_kf_${grp.ids[0]}`}
                              type="button"
                              disabled={track.locked}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                if (track.locked) return;
                                onSelectClip(clip.id, false);
                                onSeek(clip.start + grp.time);
                                onSnapshotHistory();
                                dragRef.current = {
                                  type: 'kf-move',
                                  startX: e.clientX,
                                  targetId: clip.id,
                                  initialTrackIds: new Map(),
                                  initialStarts: new Map(),
                                  initialTrimStarts: new Map(),
                                  initialTrimEnds: new Map(),
                                  initialEnd: 0,
                                  mediaDur: dur,
                                  speed: 1,
                                  kfIds: grp.ids,
                                  kfInitTime: grp.time,
                                  kfClipDur: dur,
                                  kfBaseKeyframes: clip.keyframes!,
                                };
                              }}
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                if (track.locked) return;
                                onSnapshotHistory();
                                const rm = new Set(grp.ids);
                                const nextKfs = clip.keyframes!.filter((k) => !rm.has(k.id));
                                onUpdateClipsBatch([{ id: clip.id, patch: { keyframes: nextKfs } }]);
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (track.locked) return;
                                onSnapshotHistory();
                                const rm = new Set(grp.ids);
                                const nextKfs = clip.keyframes!.filter((k) => !rm.has(k.id));
                                onUpdateClipsBatch([{ id: clip.id, patch: { keyframes: nextKfs } }]);
                              }}
                              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 cursor-ew-resize transition-transform hover:scale-135 ${
                                isAtPlayhead
                                  ? 'h-2.5 w-2.5 bg-amber-200 ring-1 ring-white shadow-[0_0_8px_rgba(251,191,36,1)]'
                                  : 'h-2 w-2 bg-amber-300 shadow-[0_0_5px_rgba(251,191,36,0.9)]'
                              }`}
                              style={{ left: `${pct}%` }}
                              title={`Keyframe (${grp.time.toFixed(2)}s · ${grp.labels.join(', ')}) – Ziehen zum Verschieben, Doppel-/Rechtsklick zum Löschen`}
                            />
                          );
                        })}
                      </div>
                    );
                  })()}

                  {/* Generous tactile trim handles (wide invisible hit zone + crisp grip bar) */}
                  {!track.locked && (
                    <>
                      <div
                        className="group/handle absolute inset-y-0 left-0 z-20 flex w-3.5 max-w-[30%] cursor-ew-resize items-center justify-start pl-0.5"
                        title="Anfang trimmen (kürzer oder länger ziehen)"
                        onPointerDown={(e) => startClipDrag(e, clip, 'clip-trim-l', track)}
                      >
                        <span className="h-[68%] w-[3px] rounded-full bg-white/0 transition-all duration-100 group-hover:bg-white/40 group-hover/handle:!h-[82%] group-hover/handle:!w-1.5 group-hover/handle:!bg-[var(--qc-accent)] group-hover/handle:shadow-[0_0_8px_var(--qc-accent)]" />
                      </div>
                      <div
                        className="group/handle absolute inset-y-0 right-0 z-20 flex w-3.5 max-w-[30%] cursor-ew-resize items-center justify-end pr-0.5"
                        title="Ende trimmen (kürzer oder länger ziehen)"
                        onPointerDown={(e) => startClipDrag(e, clip, 'clip-trim-r', track)}
                      >
                        <span className="h-[68%] w-[3px] rounded-full bg-white/0 transition-all duration-100 group-hover:bg-white/40 group-hover/handle:!h-[82%] group-hover/handle:!w-1.5 group-hover/handle:!bg-[var(--qc-accent)] group-hover/handle:shadow-[0_0_8px_var(--qc-accent)]" />
                      </div>
                    </>
                  )}
                </div>

                {/* Clickable transition handle on cut edge */}
                {isVideo && hasAdjacentPrev && !track.locked && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setContextMenu(null);
                      setTransPicker({ x: e.clientX, y: e.clientY, clipId: clip.id });
                    }}
                    style={{ left: Math.max(4, leftPx - 16) }}
                    className={`absolute top-1/2 z-30 flex h-5 -translate-y-1/2 items-center justify-center rounded-md px-1.5 font-mono text-[9px] font-semibold tabular-nums shadow-[0_4px_12px_rgba(0,0,0,0.65)] transition-transform hover:scale-110 cursor-pointer ${
                      clip.transitionIn !== 'none'
                        ? 'bg-[var(--qc-accent)] text-white'
                        : 'w-5 bg-[#262638] text-zinc-200 hover:bg-[var(--qc-accent)] hover:text-white'
                    }`}
                    title="Übergang wählen"
                  >
                    {clip.transitionIn !== 'none' ? `${clip.transitionDuration.toFixed(1)}s` : '+'}
                  </button>
                )}
              </React.Fragment>
            );
          })}

          {/* Pop-ups living directly on this video track */}
          {trackPopups.map((popup) => {
            const pDur = Math.max(0.3, popup.end - popup.start);
            const leftPx = popup.start * pxPerSec;
            const widthPx = Math.max(28, pDur * pxPerSec);
            const isSel = effectivePopupIds.includes(popup.id);
            if (!isSel && !isRangeVisible(leftPx, widthPx)) return null;
            const accent = popup.accentColor || '#f43f5e';
            const overlapsClip = trackClips.some(
              (c) => popup.start < c.start + getClipDuration(c) && popup.end > c.start
            );

            return (
              <div
                key={`pop_${popup.id}`}
                data-popup-id={popup.id}
                className={`group absolute flex items-center overflow-hidden rounded-lg select-none transition-shadow ${
                  overlapsClip ? 'top-1 h-6 z-[25]' : 'top-1.5 bottom-1.5 z-[18]'
                } ${
                  isSel
                    ? 'shadow-[0_6px_18px_rgba(0,0,0,0.6),0_0_0_1.5px_#fbbf24]'
                    : 'shadow-[0_4px_12px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.2)] hover:brightness-110'
                }`}
                style={{
                  left: leftPx,
                  width: widthPx,
                  background: `linear-gradient(90deg, color-mix(in srgb, ${accent} 78%, #18181b), color-mix(in srgb, ${accent} 52%, #18181b))`,
                  cursor: track.locked ? 'not-allowed' : 'grab',
                }}
                title={`Pop-up: ${popup.text || 'Hinweis'} (${popup.start.toFixed(1)}–${popup.end.toFixed(1)}s) · Shift+Klick für Mehrfachauswahl · Ziehen zum Verschieben`}
                onPointerDown={(e) => {
                  if (e.button !== 0 || track.locked) return;
                  e.stopPropagation();
                  const alreadySelected = effectivePopupIds.includes(popup.id);
                  if (e.shiftKey) {
                    const nextPopups = alreadySelected
                      ? effectivePopupIds.filter((x) => x !== popup.id)
                      : [...effectivePopupIds, popup.id];
                    const expanded = expandWithGroups(selectedClipIds, nextPopups, effectiveSubtitleIds);
                    if (onSelectUnified) onSelectUnified(expanded);
                    else onSelectPopup(alreadySelected ? null : popup.id);
                  } else if (!alreadySelected) {
                    const expanded = expandWithGroups([], [popup.id], []);
                    if (onSelectUnified) onSelectUnified(expanded);
                    else onSelectPopup(popup.id);
                  }
                  onSnapshotHistory();
                  const activeSel =
                    alreadySelected && !e.shiftKey
                      ? expandWithGroups(selectedClipIds, effectivePopupIds, effectiveSubtitleIds)
                      : expandWithGroups([], [popup.id], []);
                  const maps = buildMultiDragMaps(activeSel.clipIds, activeSel.popupIds, activeSel.subtitleIds);
                  dragRef.current = {
                    type: 'popup-move',
                    startX: e.clientX,
                    targetId: popup.id,
                    targetKind: 'video',
                    ...maps,
                    initialEnd: popup.end,
                    mediaDur: pDur,
                    speed: 1,
                  };
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (track.locked || !onDeletePopup) return;
                  onDeletePopup(popup.id);
                }}
              >
                {/* Left trim handle */}
                {!track.locked && (
                  <div
                    className="group/handle flex h-full w-3 max-w-[30%] shrink-0 cursor-ew-resize items-center justify-start pl-0.5"
                    title="Anfang trimmen"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      onSelectPopup(popup.id);
                      onSnapshotHistory();
                      dragRef.current = {
                        type: 'popup-trim-l',
                        startX: e.clientX,
                        targetId: popup.id,
                        targetKind: 'video',
                        initialTrackIds: new Map(),
                        initialStarts: new Map([[popup.id, popup.start]]),
                        initialTrimStarts: new Map(),
                        initialTrimEnds: new Map(),
                        initialEnd: popup.end,
                        mediaDur: pDur,
                        speed: 1,
                      };
                    }}
                  >
                    <span className="h-[65%] w-[3px] rounded-full bg-white/0 transition-all duration-100 group-hover/handle:h-[82%] group-hover/handle:w-1 group-hover/handle:bg-white" />
                  </div>
                )}
                <div className="flex min-w-0 flex-1 items-center gap-1 px-1 text-[10px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.75)]">
                  {popup.groupId && (
                    <span
                      className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-fuchsia-300 shadow-[0_0_5px_rgba(232,121,249,0.9)]"
                      title="Teil einer Gruppe"
                    />
                  )}
                  <Sparkles className="h-2.5 w-2.5 shrink-0 text-amber-200" />
                  <span className="truncate">{popup.text || 'Pop-up'}</span>
                </div>
                {/* Right trim handle */}
                {!track.locked && (
                  <div
                    className="group/handle flex h-full w-3 max-w-[30%] shrink-0 cursor-ew-resize items-center justify-end pr-0.5"
                    title="Ende trimmen"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.stopPropagation();
                      onSelectPopup(popup.id);
                      onSnapshotHistory();
                      dragRef.current = {
                        type: 'popup-trim-r',
                        startX: e.clientX,
                        targetId: popup.id,
                        targetKind: 'video',
                        initialTrackIds: new Map(),
                        initialStarts: new Map([[popup.id, popup.start]]),
                        initialTrimStarts: new Map(),
                        initialTrimEnds: new Map(),
                        initialEnd: popup.end,
                        mediaDur: pDur,
                        speed: 1,
                      };
                    }}
                  >
                    <span className="h-[65%] w-[3px] rounded-full bg-white/0 transition-all duration-100 group-hover/handle:h-[82%] group-hover/handle:w-1 group-hover/handle:bg-white" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <section
      className="qc-timeline-panel studio-panel flex h-full shrink-0 flex-col overflow-hidden select-none"
      data-mimic-toolbar={activeMimicToolbar}
    >
      {/* Timeline toolbar */}
      <div className="qc-tl-toolbar flex h-11 shrink-0 items-center justify-between px-3.5 gap-2 overflow-x-auto">
        <div className="qc-tl-group-cut flex items-center gap-1.5 shrink-0">
          {activeMimicToolbar && (
            <button
              type="button"
              onClick={() => setRazorMode(false)}
              className={`qc-tl-select flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                !razorMode ? 'studio-btn-active' : 'studio-btn text-zinc-400'
              }`}
              title="Auswahl-Werkzeug (V)"
            >
              <MousePointer2 className="h-3 w-3" />
            </button>
          )}
          {onUndo && activeMimicToolbar && (
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              className="qc-tl-undo studio-btn flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-35 cursor-pointer"
              title="Rückgängig (Strg+Z)"
            >
              <Undo2 className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setRazorMode(!razorMode)}
            className={`qc-tl-razor flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
              razorMode ? 'studio-btn-active' : 'studio-btn'
            }`}
            title="Rasierklingen-Werkzeug (B)"
          >
            <Scissors className="h-3 w-3" />
            <span className="qc-tl-lbl">Rasierklinge</span>
          </button>
          <button
            type="button"
            onClick={() => onSplitAtPlayhead()}
            className="qc-tl-split studio-btn rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            title="Am Playhead teilen (S)"
          >
            Teilen
          </button>
          <button
            type="button"
            onClick={() => setSnapping(!snapping)}
            className={`qc-tl-snap flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
              snapping ? 'studio-btn-active' : 'studio-btn text-zinc-500'
            }`}
            title="Magnetisches Einrasten"
          >
            <Magnet className="h-3 w-3" />
            <span className="qc-tl-lbl">Einrasten</span>
          </button>

          <button
            type="button"
            onClick={onDuplicateSelected}
            disabled={totalSelectedCount === 0}
            className="qc-tl-dup studio-btn ml-1.5 flex h-7 w-7 items-center justify-center rounded-lg disabled:opacity-35 cursor-pointer"
            title="Auswahl duplizieren (Strg+D)"
          >
            <Copy className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={totalSelectedCount === 0}
            className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg hover:text-rose-400 disabled:opacity-35 cursor-pointer"
            title="Löschen (Entf · Umschalt+Entf = Ripple)"
          >
            <Trash2 className="h-3 w-3" />
          </button>

          {onToggleRippleMode && (
            <button
              type="button"
              onClick={onToggleRippleMode}
              className={`flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold whitespace-nowrap cursor-pointer ${
                rippleMode ? 'studio-btn-active' : 'studio-btn text-zinc-400'
              }`}
              title="Ripple-Löschen: Lücken beim Löschen automatisch schließen"
            >
              Ripple
            </button>
          )}
          {onGroupSelected && totalSelectedCount >= 2 && (
            <button
              type="button"
              onClick={onGroupSelected}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-fuchsia-300 cursor-pointer"
              title="Auswahl gruppieren (Strg+G)"
            >
              <Group className="h-3 w-3" />
            </button>
          )}
          {onUngroupSelected && totalSelectedCount >= 1 && (
            <button
              type="button"
              onClick={onUngroupSelected}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300 cursor-pointer"
              title="Gruppe lösen (Strg+Umschalt+G)"
            >
              <Ungroup className="h-3 w-3" />
            </button>
          )}
          {onSetInOut && (
            <div className="flex items-center gap-0.5 ml-0.5">
              <button
                type="button"
                onClick={() => onSetInOut('in')}
                className={`studio-btn flex h-7 items-center rounded-l-lg px-1.5 font-mono text-[10px] font-bold cursor-pointer ${
                  project.inPoint != null ? 'text-sky-300' : 'text-zinc-400'
                }`}
                title="In-Punkt am Playhead setzen (I)"
              >
                I
              </button>
              <button
                type="button"
                onClick={() => onSetInOut('out')}
                className={`studio-btn flex h-7 items-center px-1.5 font-mono text-[10px] font-bold cursor-pointer ${
                  project.outPoint != null ? 'text-sky-300' : 'text-zinc-400'
                }`}
                title="Out-Punkt am Playhead setzen (O)"
              >
                O
              </button>
              {(project.inPoint != null || project.outPoint != null) && (
                <button
                  type="button"
                  onClick={() => onSetInOut('clear')}
                  className="studio-btn flex h-7 items-center rounded-r-lg px-1.5 font-mono text-[10px] font-bold text-rose-300 cursor-pointer"
                  title="In/Out-Bereich löschen (Alt+X)"
                >
                  ×
                </button>
              )}
            </div>
          )}

          {totalSelectedCount > 1 && (
            <span className="rounded-md bg-[var(--qc-accent)]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--qc-accent)]">
              {totalSelectedCount} gewählt
            </span>
          )}
        </div>

        <div className="qc-tl-group-tracks flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onAddTrack('video')}
            className="studio-btn qc-tl-add-video rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            + Video
          </button>
          <button
            type="button"
            onClick={() => onAddTrack('audio')}
            className="studio-btn qc-tl-add-audio rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
          >
            + Audio
          </button>
          {!showSubtitleTrack && (
            <button
              type="button"
              onClick={() => onUpdateSubtitlesSettings({ showTrack: true })}
              className="studio-btn qc-tl-add-sub rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
            >
              + Untertitel
            </button>
          )}
        </div>

        <div className="qc-tl-group-right flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1">
            {onStepFrame && (
              <button
                type="button"
                onClick={() => onStepFrame(-1)}
                className="studio-btn flex h-6 items-center justify-center rounded-md px-1.5 font-mono text-[9px] font-bold text-zinc-300 cursor-pointer"
                title={`1 Frame zurück @ ${safeFps} fps (,)`}
                aria-label="1 Frame zurück"
              >
                ‹1F
              </button>
            )}
            {onToggleTimecodeFormat ? (
              <button
                type="button"
                onClick={onToggleTimecodeFormat}
                className="qc-tl-timecode studio-well flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-zinc-200 hover:text-white cursor-pointer"
                title={
                  timecodeFormat === 'frames'
                    ? `Frame-Timecode (MM:SS:FF @ ${safeFps} fps) · Klicken für Hundertstel`
                    : `Hundertstel-Timecode (MM:SS.CC) · Klicken für Frames (${safeFps} fps)`
                }
              >
                <span ref={timecodeDisplayRef}>{formatTimecode(playheadRef.current, timecodeFormat, safeFps)}</span>
                {timecodeFormat === 'frames' && (
                  <span className="rounded bg-[var(--qc-accent)]/20 px-1 text-[8px] font-bold text-[var(--qc-accent)]">
                    F
                  </span>
                )}
              </button>
            ) : (
              <span
                ref={timecodeDisplayRef}
                className="qc-tl-timecode studio-well rounded-lg px-2.5 py-1 font-mono text-xs font-medium tabular-nums text-zinc-200"
              >
                {formatTimecode(playheadRef.current, timecodeFormat, safeFps)}
              </span>
            )}
            {onStepFrame && (
              <button
                type="button"
                onClick={() => onStepFrame(1)}
                className="studio-btn flex h-6 items-center justify-center rounded-md px-1.5 font-mono text-[9px] font-bold text-zinc-300 cursor-pointer"
                title={`1 Frame vorwärts @ ${safeFps} fps (.)`}
                aria-label="1 Frame vorwärts"
              >
                1F›
              </button>
            )}
          </div>
          <div className="qc-tl-zoom flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => zoomAroundPlayhead(pxPerSec / 1.4)}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
              title="Herauszoomen um den Zeitstrahl (Strg + Mausrad)"
            >
              <ZoomOut className="h-3 w-3" />
            </button>
            <input
              type="range"
              min={0}
              max={ZOOM_SLIDER_MAX}
              value={zoomToSlider(pxPerSec)}
              onChange={(e) => zoomAroundPlayhead(sliderToZoom(Number(e.target.value)))}
              className="studio-range w-24"
              title={`Zoom: ${pxPerSec < 10 ? pxPerSec.toFixed(1) : Math.round(pxPerSec)} px/s (um Zeitstrahl zentriert)`}
            />
            <button
              type="button"
              onClick={() => zoomAroundPlayhead(pxPerSec * 1.4)}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
              title="Hineinzoomen um den Zeitstrahl (Strg + Mausrad)"
            >
              <ZoomIn className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={handleFitTimeline}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
              title="Gesamte Timeline einpassen"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
          {onAddMarker && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setMarkerLabelDraft('');
                setMarkerMenu({ x: rect.left - 180, y: rect.top - 180, time: playheadRef.current });
              }}
              className="studio-btn flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-zinc-200 cursor-pointer"
              title="Markierung am Playhead setzen"
            >
              <Flag className="h-3 w-3 text-amber-400" />
              <span className="qc-tl-lbl">Marker</span>
            </button>
          )}
          {onOpenAutoCut && (
            <button
              type="button"
              onClick={onOpenAutoCut}
              className="studio-btn flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-amber-200 hover:text-amber-100 cursor-pointer"
              title="Auto-Schnitt-Studio öffnen"
            >
              <Wand2 className="h-3 w-3" />
              <span className="qc-tl-lbl">Auto</span>
            </button>
          )}
          {onOpenRecorder && activeMimicToolbar && (
            <button
              type="button"
              onClick={onOpenRecorder}
              className="qc-tl-rec studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-200 cursor-pointer"
              title="Audio-Aufnahme am Zeitstrahl starten (R)"
            >
              <Mic className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
            </button>
          )}
          {onToggleMixer && activeMimicToolbar === 'resolve' && (
            <button
              type="button"
              onClick={onToggleMixer}
              className={`qc-tl-mixer flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer ${
                mixerOpen ? 'studio-btn-active' : 'studio-btn text-zinc-300'
              }`}
              title="Audio-Mixer umschalten (X)"
            >
              <Music className="h-3.5 w-3.5" />
            </button>
          )}
          {onOpenShortcuts && (
            <button
              type="button"
              onClick={onOpenShortcuts}
              className="qc-tl-hk studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-300 cursor-pointer"
              title="Tastenkürzel anzeigen (?)"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Unified scrollable track grid: sticky left track headers stay glued while scrolling horizontally */}
      <div className="qc-tl-scroll-wrap flex min-h-0 flex-1 overflow-hidden px-2.5 pb-2.5">
        {showPremiereToolStrip && (
          <aside
            className="qc-premiere-toolstrip flex w-8 shrink-0 flex-col items-center gap-1 border-r border-[#121212] bg-[#1e1e1e] py-1.5"
            aria-label="Schnitt-Werkzeuge"
          >
            <button
              type="button"
              onClick={() => setRazorMode(false)}
              className={`flex h-6 w-6 items-center justify-center rounded-[2px] cursor-pointer ${
                !razorMode ? 'bg-[#2d8ceb] text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
              title="Auswahl-Werkzeug (V)"
            >
              <MousePointer2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setRazorMode(!razorMode)}
              className={`flex h-6 w-6 items-center justify-center rounded-[2px] cursor-pointer ${
                razorMode ? 'bg-[#2d8ceb] text-white' : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
              title="Rasierklinge (B)"
            >
              <Scissors className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSnapping(!snapping)}
              className={`flex h-6 w-6 items-center justify-center rounded-[2px] cursor-pointer ${
                snapping ? 'text-[#59a8ff] bg-[#2d8ceb]/20' : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
              title="Einrasten (N)"
            >
              <Magnet className="h-3.5 w-3.5" />
            </button>
            {onToggleRippleMode && (
              <button
                type="button"
                onClick={onToggleRippleMode}
                className={`flex h-6 w-6 items-center justify-center rounded-[2px] font-mono text-[9px] font-bold cursor-pointer ${
                  rippleMode ? 'text-[#59a8ff] bg-[#2d8ceb]/20' : 'text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
                }`}
                title="Ripple-Löschen"
              >
                R
              </button>
            )}
            {onOpenCropZoom && selectedClipIds[0] && (
              <button
                type="button"
                onClick={() => onOpenCropZoom(selectedClipIds[0])}
                className="flex h-6 w-6 items-center justify-center rounded-[2px] text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                title="Zuschneiden & Zoomen"
              >
                <Crop className="h-3.5 w-3.5" />
              </button>
            )}
            {onAddMarker && (
              <button
                type="button"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setMarkerLabelDraft('');
                  setMarkerMenu({ x: rect.right + 6, y: rect.top, time: playheadRef.current });
                }}
                className="flex h-6 w-6 items-center justify-center rounded-[2px] text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                title="Markierung setzen"
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={handleFitTimeline}
              className="mt-auto flex h-6 w-6 items-center justify-center rounded-[2px] text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
              title="Gesamte Timeline einpassen"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </aside>
        )}
        <div
          ref={scrollRef}
          data-timeline-dropzone="true"
          className="qc-tl-scroll studio-well relative flex-1 overflow-auto rounded-xl"
          onDragOver={(e) => {
            if (!isQuickCutInternalDrag(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            const mediaId = readMediaDragData(e);
            const tpl = readTemplateDragData(e);
            clearDropState();
            clearActiveDragPayload();
            if (!mediaId && !tpl) return;
            e.preventDefault();
            const dropT = snapTime(getTimeFromClientX(e.clientX), new Set()).value;
            if (tpl) {
              onDropTemplateOnTimeline(tpl, { time: dropT });
            } else if (mediaId) {
              const asset = mediaMap.get(mediaId);
              const fallbackTrack =
                asset?.type === 'audio' ? audioTracks[0] : videoTracks[videoTracks.length - 1];
              if (fallbackTrack) {
                onDropMediaOnTrack(mediaId, fallbackTrack.id, dropT);
              }
            }
          }}
        >
          <div className="relative" style={{ width: TRACK_HEADER_W + timelineWidth, minHeight: '100%' }}>
            {/* Time ruler row with sticky corner */}
            <div
              className="qc-tl-ruler sticky top-0 z-30 flex items-stretch"
              style={{ height: RULER_H, width: TRACK_HEADER_W + timelineWidth }}
            >
              <div
                className="qc-tl-corner sticky left-0 z-50 flex shrink-0 items-center justify-between px-3 text-[10px] font-semibold uppercase tracking-wider text-zinc-400"
                style={{ width: TRACK_HEADER_W }}
              >
                <span>Spuren</span>
                <span className="font-mono text-[9px] text-zinc-500">
                  {videoTracks.length}V · {audioTracks.length}A
                </span>
              </div>
              <div
                className="relative z-0 shrink-0 overflow-hidden cursor-pointer"
                style={{ width: timelineWidth, height: RULER_H }}
                onPointerDown={beginScrub}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!onAddMarker) return;
                  setContextMenu(null);
                  setTransPicker(null);
                  setMarkerLabelDraft('');
                  setMarkerMenu({ x: e.clientX, y: e.clientY, time: getTimeFromClientX(e.clientX) });
                }}
              >
                {ticks.map((s) => (
                  <div
                    key={s}
                    className="pointer-events-none absolute bottom-0 flex flex-col items-start pl-1.5"
                    style={{ left: s * pxPerSec, height: 14 }}
                  >
                    <span className="-mt-2 font-mono text-[9px] font-medium tabular-nums text-zinc-500">
                      {s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`}
                    </span>
                    <span className="h-1.5 w-[1px] rounded-full bg-zinc-700/70" />
                  </div>
                ))}
                {/* In/Out range bar on ruler */}
                {(project.inPoint != null || project.outPoint != null) && (() => {
                  const rIn = project.inPoint ?? 0;
                  const rOut = project.outPoint ?? totalDur;
                  const left = Math.min(rIn, rOut) * pxPerSec;
                  const w = Math.max(2, Math.abs(rOut - rIn) * pxPerSec);
                  return (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 z-10 border-x-2 border-sky-400 bg-sky-400/20"
                      style={{ left, width: w }}
                    >
                      <span className="absolute left-0.5 top-0 font-mono text-[8px] font-bold text-sky-200">I</span>
                      <span className="absolute right-0.5 top-0 font-mono text-[8px] font-bold text-sky-200">O</span>
                    </div>
                  );
                })()}
                {/* Colored marker flags on ruler */}
                {(project.markers ?? []).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onSeek(m.time);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setMarkerLabelDraft(m.label);
                      setMarkerMenu({ x: e.clientX, y: e.clientY, time: m.time, editingMarkerId: m.id });
                    }}
                    style={{ left: m.time * pxPerSec, backgroundColor: getMarkerHex(m.color) }}
                    className="absolute top-0.5 z-20 flex h-4.5 items-center gap-0.5 rounded-r rounded-bl px-1 text-[8px] font-bold text-zinc-950 shadow cursor-pointer hover:brightness-110"
                    title={`${m.label || 'Markierung'} (${formatTimecode(m.time, timecodeFormat, safeFps)}) – Rechtsklick zum Bearbeiten`}
                  >
                    <Flag className="h-2.5 w-2.5" />
                    {m.label && <span className="max-w-[70px] truncate">{m.label}</span>}
                  </button>
                ))}
              </div>
            </div>

            {/* Deletable & editable Subtitle track */}
            {showSubtitleTrack && (
              <div
                data-track-row-kind="subtitle"
                className="qc-tl-row flex items-stretch"
                style={{ height: SUB_ROW_H, width: TRACK_HEADER_W + timelineWidth }}
              >
                <div
                  className="qc-tl-header sticky left-0 z-40 flex shrink-0 items-center justify-between gap-1.5 px-2.5"
                  style={{ width: TRACK_HEADER_W }}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                    <span className="qc-tl-badge qc-tl-badge-sub inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider">
                      <Subtitles className="h-2.5 w-2.5" />
                      UT
                    </span>
                    {editingTrackId === 'subtitles' ? (
                      <input
                        type="text"
                        autoFocus
                        value={trackNameDraft}
                        onChange={(e) => setTrackNameDraft(e.target.value)}
                        onBlur={() => commitTrackRename('subtitles')}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitTrackRename('subtitles');
                          if (e.key === 'Escape') {
                            setEditingTrackId(null);
                            setTrackNameDraft('');
                          }
                        }}
                        className="w-full min-w-0 rounded-md bg-[#0b0b11] px-1.5 py-0.5 text-[11px] font-semibold text-zinc-100 outline-none ring-1 ring-amber-400"
                      />
                    ) : (
                      <button
                        type="button"
                        onDoubleClick={() =>
                          startTrackRename('subtitles', project.subtitles.trackName || 'Untertitel')
                        }
                        className="group/name flex min-w-0 flex-1 items-center gap-1 text-left cursor-text"
                        title="Doppelklick zum Umbenennen"
                      >
                        <span className="truncate text-[11px] font-semibold text-amber-100/90">
                          {project.subtitles.trackName || 'Untertitel'}
                        </span>
                        <Pencil
                          onClick={(e) => {
                            e.stopPropagation();
                            startTrackRename('subtitles', project.subtitles.trackName || 'Untertitel');
                          }}
                          className="h-2.5 w-2.5 shrink-0 text-zinc-600 opacity-0 group-hover/name:opacity-100 hover:text-zinc-200 cursor-pointer"
                        />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUpdateSubtitlesSettings({ enabled: !project.subtitles.enabled })}
                      className={`flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
                        project.subtitles.enabled
                          ? 'text-zinc-400 hover:bg-[#1f1f2d] hover:text-zinc-100'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                      title={project.subtitles.enabled ? 'Untertitel ausblenden' : 'Untertitel einblenden'}
                    >
                      {project.subtitles.enabled ? <Eye className="h-2.5 w-2.5" /> : <EyeOff className="h-2.5 w-2.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSnapshotHistory();
                        onUpdateSubtitlesSettings({ showTrack: false, enabled: false });
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded text-zinc-500 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                      title="Untertitel-Spur entfernen"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                </div>

                <div
                  data-track-lane-id="subtitles"
                  data-track-kind="subtitles"
                  className={`relative shrink-0 transition-colors ${
                    dragOverTrackId === 'subtitles'
                      ? 'bg-amber-500/15 shadow-[inset_0_0_0_1.5px_rgba(245,158,11,0.85)]'
                      : ''
                  }`}
                  style={{ width: timelineWidth, height: SUB_ROW_H }}
                  onPointerDown={beginLanePointerDown}
                  onDragOver={(e) => {
                    const payload = getActiveDragPayload();
                    if (
                      payload?.type === 'template' &&
                      (payload.kind === 'subtitle' || payload.kind === 'popup')
                    ) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      const dropT = snapTime(getTimeFromClientX(e.clientX), new Set());
                      setDragOverTrackId('subtitles');
                      setDropPreview({
                        trackId: 'subtitles',
                        time: dropT.value,
                        duration: payload.duration ?? 3,
                        label: payload.label,
                        color: payload.color ?? (payload.kind === 'subtitle' ? '#f59e0b' : '#f43f5e'),
                      });
                    }
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverTrackId((prev) => (prev === 'subtitles' ? null : prev));
                      setDropPreview((prev) => (prev?.trackId === 'subtitles' ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    const tpl = readTemplateDragData(e);
                    if (tpl && (tpl.kind === 'subtitle' || tpl.kind === 'popup')) {
                      e.preventDefault();
                      e.stopPropagation();
                      clearDropState();
                      clearActiveDragPayload();
                      const dropT = snapTime(getTimeFromClientX(e.clientX), new Set()).value;
                      onDropTemplateOnTimeline(tpl, { trackId: 'subtitles', time: dropT });
                    }
                  }}
                >
                  {dropPreview && dropPreview.trackId === 'subtitles' && (
                    <div
                      className="pointer-events-none absolute top-1 bottom-1 z-30 flex items-center overflow-hidden rounded-lg px-2 text-[10px] font-semibold text-white"
                      style={{
                        left: dropPreview.time * pxPerSec,
                        width: Math.max(44, dropPreview.duration * pxPerSec),
                        backgroundColor: dropPreview.color,
                        opacity: 0.45,
                        boxShadow: `inset 0 0 0 1.5px ${dropPreview.color}`,
                      }}
                    >
                      <span className="truncate">+ {dropPreview.label}</span>
                    </div>
                  )}
                  {project.subtitles.items.map((sub) => {
                    const leftPx = sub.start * pxPerSec;
                    const widthPx = Math.max(24, (sub.end - sub.start) * pxPerSec);
                    const selected = effectiveSubtitleIds.includes(sub.id);
                    if (!selected && !isRangeVisible(leftPx, widthPx)) return null;
                    return (
                      <div
                        key={sub.id}
                        data-subtitle-id={sub.id}
                        data-selected={selected ? 'true' : undefined}
                        className={`qc-tl-clip qc-tl-clip-sub group absolute top-1 bottom-1 flex cursor-grab items-center gap-1 overflow-hidden rounded-lg px-2.5 text-[10px] font-semibold transition-shadow ${
                          selected ? 'is-selected z-20' : 'z-10'
                        }`}
                        style={{ left: leftPx, width: widthPx }}
                        title={`${sub.text || 'Untertitel'} · Shift+Klick für Mehrfachauswahl · Ziehen zum Verschieben`}
                        onPointerDown={(e) => {
                          if (e.button !== 0) return;
                          e.stopPropagation();
                          const alreadySelected = effectiveSubtitleIds.includes(sub.id);
                          if (e.shiftKey) {
                            const nextSubs = alreadySelected
                              ? effectiveSubtitleIds.filter((x) => x !== sub.id)
                              : [...effectiveSubtitleIds, sub.id];
                            const expanded = expandWithGroups(selectedClipIds, effectivePopupIds, nextSubs);
                            if (onSelectUnified) onSelectUnified(expanded);
                            else onSelectSubtitle(alreadySelected ? null : sub.id);
                          } else if (!alreadySelected) {
                            const expanded = expandWithGroups([], [], [sub.id]);
                            if (onSelectUnified) onSelectUnified(expanded);
                            else onSelectSubtitle(sub.id);
                          }
                          onSnapshotHistory();
                          const activeSel =
                            alreadySelected && !e.shiftKey
                              ? expandWithGroups(selectedClipIds, effectivePopupIds, effectiveSubtitleIds)
                              : expandWithGroups([], [], [sub.id]);
                          const maps = buildMultiDragMaps(activeSel.clipIds, activeSel.popupIds, activeSel.subtitleIds);
                          dragRef.current = {
                            type: 'sub-move',
                            startX: e.clientX,
                            targetId: sub.id,
                            ...maps,
                            initialEnd: sub.end,
                            mediaDur: 0,
                            speed: 1,
                          };
                        }}
                      >
                        {sub.groupId && (
                          <span
                            className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-fuchsia-400 shadow-[0_0_5px_rgba(232,121,249,0.85)]"
                            title="Teil einer Gruppe"
                          />
                        )}
                        <span className="truncate">{sub.text || 'Untertitel'}</span>
                        <div
                          className="group/handle absolute inset-y-0 right-0 flex w-3 max-w-[30%] cursor-ew-resize items-center justify-end pr-0.5"
                          title="Ende trimmen"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onSelectSubtitle(sub.id);
                            onSnapshotHistory();
                            dragRef.current = {
                              type: 'sub-trim-r',
                              startX: e.clientX,
                              targetId: sub.id,
                              initialTrackIds: new Map(),
                              initialStarts: new Map([[sub.id, sub.start]]),
                              initialTrimStarts: new Map(),
                              initialTrimEnds: new Map(),
                              initialEnd: sub.end,
                              mediaDur: 0,
                              speed: 1,
                            };
                          }}
                        >
                          <span className="h-[65%] w-[3px] rounded-full bg-white/0 transition-all duration-100 group-hover:bg-white/35 group-hover/handle:!h-[82%] group-hover/handle:!w-1 group-hover/handle:!bg-[var(--qc-accent)]" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Video tracks */}
            {videoTracks.map((tr, i) => renderTrackRow(tr, i, videoTracks.length, VIDEO_ROW_H))}

            {/* Audio tracks */}
            {audioTracks.map((tr, i) => renderTrackRow(tr, i, audioTracks.length, AUDIO_ROW_H))}

            {/* Magnetic snap alignment pulse line */}
            {snapLineTime !== null && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] bg-indigo-300/80 shadow-[0_0_12px_rgba(165,180,252,0.85)]"
                style={{ left: TRACK_HEADER_W + snapLineTime * pxPerSec }}
              />
            )}

            {/* Colored vertical marker guide lines */}
            {(project.markers ?? []).map((m) => (
              <div
                key={`line_${m.id}`}
                className="pointer-events-none absolute top-0 bottom-0 z-20 w-[1.5px] opacity-65"
                style={{
                  left: TRACK_HEADER_W + m.time * pxPerSec,
                  backgroundColor: getMarkerHex(m.color),
                }}
              />
            ))}

            {/* Dimmed regions outside In/Out range */}
            {project.inPoint != null && project.inPoint > 0 && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-10 bg-black/45"
                style={{ left: TRACK_HEADER_W, width: Math.max(0, project.inPoint * pxPerSec) }}
              />
            )}
            {project.outPoint != null && project.outPoint < totalDur && (
              <div
                className="pointer-events-none absolute top-0 bottom-0 z-10 bg-black/45"
                style={{
                  left: TRACK_HEADER_W + project.outPoint * pxPerSec,
                  width: Math.max(0, (totalDur - project.outPoint) * pxPerSec),
                }}
              />
            )}

            {/* Marquee (rubber-band) selection box */}
            {marqueeRect && (
              <div
                className="pointer-events-none absolute z-40 rounded border border-[var(--qc-accent)] bg-[var(--qc-accent)]/15 shadow-[0_0_12px_rgba(0,0,0,0.35)]"
                style={{
                  left: marqueeRect.left,
                  top: marqueeRect.top,
                  width: marqueeRect.width,
                  height: marqueeRect.height,
                }}
              />
            )}

            {/* 60fps DOM-controlled Playhead line anchored to lane origin */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30"
              style={{ left: TRACK_HEADER_W }}
            >
              <div
                ref={playheadLineRef}
                className="qc-tl-playhead absolute top-0 bottom-0 w-[2px]"
                style={{ transform: `translateX(${playheadRef.current * pxPerSec}px)` }}
              >
                <div className="qc-tl-playhead-cap -ml-[5px] h-3 w-3" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right-click context menu */}
      {contextMenu && contextClip && (
        <ClampedFixedPopover
          anchorX={contextMenu.x}
          anchorY={contextMenu.y}
          className="studio-popover fixed z-50 min-w-[225px] rounded-xl p-1.5"
        >
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
            onClick={() => {
              onSplitAtPlayhead(contextClip.id);
              setContextMenu(null);
            }}
          >
            <Scissors className="h-3.5 w-3.5 text-zinc-400" />
            Am Playhead schneiden
          </button>
          {contextClip.kind === 'video' &&
            mediaMap.get(contextClip.mediaId)?.hasAudio &&
            !contextClip.audioDetached && (
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
                onClick={() => {
                  onDetachAudio(contextClip.id);
                  setContextMenu(null);
                }}
              >
                <Unlink className="h-3.5 w-3.5 text-teal-400" />
                Audio und Video trennen
              </button>
            )}
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
            onClick={() => {
              onToggleFade(contextClip.id);
              setContextMenu(null);
            }}
          >
            <Plus className="h-3.5 w-3.5 text-zinc-400" />
            {contextClip.fadeInSec > 0 ? 'Fade deaktivieren' : 'Fade aktivieren (0.6s)'}
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
            onClick={() => {
              onSnapshotHistory();
              onUpdateClipsBatch([{ id: contextClip.id, patch: { muted: !contextClip.muted } }]);
              setContextMenu(null);
            }}
          >
            {contextClip.muted ? (
              <Volume2 className="h-3.5 w-3.5 text-zinc-400" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-zinc-400" />
            )}
            {contextClip.muted ? 'Ton einschalten' : 'Stumm schalten'}
          </button>
          {contextClip.kind === 'video' && onOpenCropZoom && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
              onClick={() => {
                onOpenCropZoom(contextClip.id);
                setContextMenu(null);
              }}
            >
              <Crop className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
              Zuschneiden &amp; Zoomen
            </button>
          )}
          {contextClip.kind === 'video' && !contextClip.isAdjustmentLayer && onFreezeFrame && (
            <button
              type="button"
              disabled={Boolean(proTask)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-sky-200 hover:bg-[#222232] disabled:opacity-45 cursor-pointer"
              onClick={() => {
                onFreezeFrame(contextClip.id);
                setContextMenu(null);
              }}
            >
              {proTask?.kind === 'freeze' && proTask.clipId === contextClip.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              ) : (
                <Snowflake className="h-3.5 w-3.5 text-sky-400" />
              )}
              Standbild (Freeze Frame)
            </button>
          )}
          {contextClip.kind === 'video' && !contextClip.isAdjustmentLayer && onReverseClip && (
            <button
              type="button"
              disabled={Boolean(proTask)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] disabled:opacity-45 cursor-pointer"
              onClick={() => {
                onReverseClip(contextClip.id);
                setContextMenu(null);
              }}
            >
              {proTask?.kind === 'reverse' && proTask.clipId === contextClip.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5 text-sky-400" />
              )}
              Rückwärts abspielen (Reverse)
            </button>
          )}
          {contextClip.kind === 'video' && !contextClip.isAdjustmentLayer && onStabilizeClip && (
            <button
              type="button"
              disabled={Boolean(proTask)}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] disabled:opacity-45 cursor-pointer"
              onClick={() => {
                onStabilizeClip(contextClip.id);
                setContextMenu(null);
              }}
            >
              {proTask?.kind === 'stabilize' && proTask.clipId === contextClip.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              ) : (
                <Wand2 className="h-3.5 w-3.5 text-emerald-400" />
              )}
              Video stabilisieren
            </button>
          )}
          {contextClip.kind === 'video' && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
              onClick={() => {
                onResetTransform(contextClip.id);
                setContextMenu(null);
              }}
            >
              <RotateCcw className="h-3.5 w-3.5 text-zinc-400" />
              Position &amp; Größe zurücksetzen
            </button>
          )}
          {onGroupSelected && totalSelectedCount >= 2 && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-fuchsia-200 hover:bg-[#222232] cursor-pointer"
              onClick={() => {
                onGroupSelected();
                setContextMenu(null);
              }}
            >
              <Group className="h-3.5 w-3.5 text-fuchsia-400" />
              Auswahl gruppieren (Strg+G)
            </button>
          )}
          {onUngroupSelected && (contextClip.groupId || totalSelectedCount >= 1) && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
              onClick={() => {
                onUngroupSelected();
                setContextMenu(null);
              }}
            >
              <Ungroup className="h-3.5 w-3.5 text-zinc-400" />
              Gruppe lösen
            </button>
          )}
          {onAddMarker && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
              onClick={() => {
                const t = contextClip.start;
                const pos = { x: contextMenu.x, y: contextMenu.y };
                setContextMenu(null);
                setMarkerLabelDraft('');
                setMarkerMenu({ x: pos.x, y: pos.y, time: t });
              }}
            >
              <Flag className="h-3.5 w-3.5 text-amber-400" />
              Markierung setzen…
            </button>
          )}
          <div className="my-1" />
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-200 hover:bg-[#222232] cursor-pointer"
            onClick={() => {
              onDuplicateSelected();
              setContextMenu(null);
            }}
          >
            <Copy className="h-3.5 w-3.5 text-zinc-400" />
            Duplizieren
          </button>
          {onRippleDelete && (
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-amber-200 hover:bg-amber-500/15 cursor-pointer"
              onClick={() => {
                onRippleDelete();
                setContextMenu(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Ripple löschen (Lücke schließen)
            </button>
          )}
          <button
            type="button"
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-rose-300 hover:bg-rose-500/15 cursor-pointer"
            onClick={() => {
              onDeleteSelected();
              setContextMenu(null);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Löschen
          </button>
        </ClampedFixedPopover>
      )}

      {/* Transition picker popover */}
      {transPicker && pickerClip && (
        <ClampedFixedPopover
          anchorX={transPicker.x}
          anchorY={transPicker.y}
          offsetX={-168}
          offsetY={-320}
          padding={12}
          flipX={false}
          flipY={false}
          className="studio-popover fixed z-50 w-84 rounded-2xl p-3.5"
        >
          <div className="flex items-center justify-between pb-2.5">
            <span
              className="text-xs font-bold text-zinc-100"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Übergang wählen
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-300">
              {pickerClip.transitionDuration.toFixed(2)}s
            </span>
          </div>

          <input
            type="range"
            min={0.15}
            max={2.5}
            step={0.05}
            value={pickerClip.transitionDuration}
            onChange={(e) => {
              onUpdateClipsBatch([
                { id: pickerClip.id, patch: { transitionDuration: Number(e.target.value) } },
              ]);
            }}
            className="studio-range mb-3 w-full"
          />

          <div className="mb-2.5 flex gap-1.5 overflow-x-auto pb-1">
            {TRANSITION_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setTransCat(cat.id)}
                className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap cursor-pointer ${
                  transCat === cat.id
                    ? 'bg-[#2a2a3c] text-zinc-50 shadow-[0_3px_10px_rgba(0,0,0,0.4)]'
                    : 'studio-well text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
            {TRANSITIONS.filter((tr) => tr.category === transCat).map((tr) => {
              const active = pickerClip.transitionIn === tr.id;
              return (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => {
                    onSnapshotHistory();
                    onUpdateClipsBatch([
                      { id: pickerClip.id, patch: { transitionIn: tr.id as TransitionType } },
                    ]);
                    setTransPicker(null);
                  }}
                  className={`truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium cursor-pointer ${
                    active ? 'studio-btn-active' : 'studio-btn'
                  }`}
                >
                  {tr.label}
                </button>
              );
            })}
          </div>
        </ClampedFixedPopover>
      )}

      {/* Colored Timeline Marker dropdown popover */}
      {markerMenu && (onAddMarker || onUpdateMarker) && (
        <ClampedFixedPopover
          anchorX={markerMenu.x}
          anchorY={markerMenu.y}
          padding={12}
          className="studio-popover fixed z-50 w-64 rounded-xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-zinc-100">
              <Flag className="h-3.5 w-3.5 text-amber-400" />
              {markerMenu.editingMarkerId ? 'Markierung bearbeiten' : 'Markierung setzen'}
            </span>
            <span className="font-mono text-[10px] tabular-nums text-zinc-400">
              {formatTimecode(markerMenu.time, timecodeFormat, safeFps)}
            </span>
          </div>
          <input
            type="text"
            value={markerLabelDraft}
            onChange={(e) => setMarkerLabelDraft(e.target.value)}
            placeholder="Optionaler Titel (z.B. Beat Drop)…"
            className="studio-well w-full rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent)]"
          />
          <div className="grid grid-cols-5 gap-1.5">
            {MARKER_COLORS.map((mc) => (
              <button
                key={mc.id}
                type="button"
                onClick={() => {
                  if (markerMenu.editingMarkerId && onUpdateMarker) {
                    onUpdateMarker(markerMenu.editingMarkerId, {
                      color: mc.id,
                      label: markerLabelDraft.trim(),
                    });
                  } else if (onAddMarker) {
                    onAddMarker(markerMenu.time, mc.id, markerLabelDraft.trim());
                  }
                  setMarkerMenu(null);
                }}
                style={{ backgroundColor: mc.hex }}
                className="flex h-7 items-center justify-center rounded-lg border border-black/40 transition-transform hover:scale-110 cursor-pointer"
                title={mc.label}
              >
                <Flag className="h-3 w-3 text-zinc-950/80" />
              </button>
            ))}
          </div>
          {markerMenu.editingMarkerId && onDeleteMarker && (
            <button
              type="button"
              onClick={() => {
                onDeleteMarker(markerMenu.editingMarkerId!);
                setMarkerMenu(null);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-500/15 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              Markierung löschen
            </button>
          )}
        </ClampedFixedPopover>
      )}
    </section>
  );
};
