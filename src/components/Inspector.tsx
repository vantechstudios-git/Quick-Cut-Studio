import React, { useMemo, useRef, useState } from 'react';
import {
  Diamond,
  Download,
  Film,
  Music,
  Plus,
  RotateCcw,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AUDIO_FX_PRESETS,
  CLIP_ANIMATIONS,
  COLOR_PRESETS,
  DEFAULT_AUDIO_FX,
  getClipDuration,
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
  ClipAnimationType,
  ClipKeyframe,
  KeyframeEasing,
  KeyframeProperty,
  PopupAnimationId,
  PopupItem,
  PopupThemeId,
  ProjectState,
  SubtitleItem,
  SubtitleStyleId,
  TimelineClip,
  TransitionCategory,
  TransitionType,
  VideoClip,
} from '../types';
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
}

const KF_PROPS: Array<{ id: KeyframeProperty; label: string; unit: string; min: number; max: number; step: number }> = [
  { id: 'xPct', label: 'Position X', unit: '%', min: -100, max: 200, step: 1 },
  { id: 'yPct', label: 'Position Y', unit: '%', min: -100, max: 200, step: 1 },
  { id: 'scale', label: 'Skalierung', unit: 'x', min: 0.1, max: 3.0, step: 0.01 },
  { id: 'rotation', label: 'Rotation', unit: '°', min: -180, max: 180, step: 1 },
  { id: 'opacity', label: 'Deckkraft', unit: '', min: 0.0, max: 1.0, step: 0.01 },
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
  step: number;
  value: number;
  onChange: (v: number) => void;
  onStart?: () => void;
}> = ({ label, valueLabel, min, max, step, value, onChange, onStart }) => (
  <div className="space-y-1.5">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-zinc-400">{label}</span>
      <span className="font-mono font-medium tabular-nums text-zinc-200">{valueLabel}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={onStart}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-range w-full"
    />
  </div>
);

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
}) => {
  const [transCat, setTransCat] = useState<TransitionCategory>('basis');
  const [kfProp, setKfProp] = useState<KeyframeProperty>('scale');
  const [kfEasing, setKfEasing] = useState<KeyframeEasing>('ease-in-out');
  const [showTemplates, setShowTemplates] = useState(true);
  const srtInputRef = useRef<HTMLInputElement | null>(null);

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
    switch (prop) {
      case 'xPct': return clip.xPct;
      case 'yPct': return clip.yPct;
      case 'scale': return clip.scale;
      case 'rotation': return clip.rotation;
      case 'opacity': return clip.opacity;
    }
  };

  const activeAudioFx = resolveAudioFx(selectedClip?.audioFx);
  const clipDuration = vClip ? getClipDuration(vClip) : 0;
  const clipLocalTime = vClip
    ? Math.max(0, Math.min(clipDuration, playheadTime - vClip.start))
    : 0;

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
                effectiveTab === tab.id
                  ? 'bg-[#242436] text-zinc-50 shadow-[0_3px_10px_rgba(0,0,0,0.45)]'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 pb-4 pt-1 space-y-3.5">
        {/* ---- CLIP TAB (Video only) ---- */}
        {effectiveTab === 'clip' && vClip && (
          <div className="space-y-3.5">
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
              <SliderRow
                label="Position X"
                valueLabel={`${vClip.xPct.toFixed(0)}%`}
                min={-100}
                max={200}
                step={1}
                value={vClip.xPct}
                onStart={onSnapshotHistory}
                onChange={(xPct) => onUpdateClip(vClip.id, { xPct }, false)}
              />
              <SliderRow
                label="Position Y"
                valueLabel={`${vClip.yPct.toFixed(0)}%`}
                min={-100}
                max={200}
                step={1}
                value={vClip.yPct}
                onStart={onSnapshotHistory}
                onChange={(yPct) => onUpdateClip(vClip.id, { yPct }, false)}
              />
              <SliderRow
                label="Skalierung"
                valueLabel={`${Math.round(vClip.scale * 100)}%`}
                min={0.1}
                max={3.0}
                step={0.01}
                value={vClip.scale}
                onStart={onSnapshotHistory}
                onChange={(scale) => onUpdateClip(vClip.id, { scale }, false)}
              />
              <SliderRow
                label="Rotation"
                valueLabel={`${vClip.rotation.toFixed(0)}°`}
                min={-180}
                max={180}
                step={1}
                value={vClip.rotation}
                onStart={onSnapshotHistory}
                onChange={(rotation) => onUpdateClip(vClip.id, { rotation }, false)}
              />
              <SliderRow
                label="Deckkraft"
                valueLabel={`${Math.round(vClip.opacity * 100)}%`}
                min={0.05}
                max={1.0}
                step={0.01}
                value={vClip.opacity}
                onStart={onSnapshotHistory}
                onChange={(opacity) => onUpdateClip(vClip.id, { opacity }, false)}
              />
            </div>

            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <SliderRow
                label="Geschwindigkeit"
                valueLabel={`${vClip.speed.toFixed(2)}x`}
                min={0.5}
                max={2.0}
                step={0.05}
                value={vClip.speed}
                onStart={onSnapshotHistory}
                onChange={(speed) => onUpdateClip(vClip.id, { speed }, false)}
              />
            </div>
          </div>
        )}

        {/* ---- KEYFRAMES TAB (Video only) ---- */}
        {effectiveTab === 'keyframes' && vClip && (
          <div className="space-y-3.5">
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <Diamond className="h-3.5 w-3.5" />
                  Keyframes
                </span>
                <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                  {clipLocalTime.toFixed(2)}s / {clipDuration.toFixed(2)}s
                </span>
              </div>

              {/* Property pills */}
              <div className="flex flex-wrap gap-1">
                {KF_PROPS.map((prop) => (
                  <button
                    key={prop.id}
                    type="button"
                    onClick={() => setKfProp(prop.id)}
                    className={`rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                      kfProp === prop.id ? 'studio-btn-active' : 'studio-well text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {prop.label}
                  </button>
                ))}
              </div>

              {/* Value slider for the active property */}
              {(() => {
                const spec = KF_PROPS.find((p) => p.id === kfProp)!;
                const val = getCurrentPropValue(vClip, kfProp);
                return (
                  <SliderRow
                    label={`Wert (${spec.label})`}
                    valueLabel={`${kfProp === 'scale' ? val.toFixed(2) : kfProp === 'opacity' ? `${Math.round(val * 100)}%` : val.toFixed(0)}${kfProp === 'opacity' ? '' : spec.unit}`}
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={val}
                    onStart={onSnapshotHistory}
                    onChange={(nextVal) => onUpdateClip(vClip.id, { [kfProp]: nextVal } as Partial<VideoClip>, false)}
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
                  return (
                    <button
                      key={kf.id}
                      type="button"
                      onClick={() => onSeek(vClip.start + kf.time)}
                      className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.85)] transition-transform hover:scale-125 cursor-pointer"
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
                  Gesetzte Keyframes ({vClip.keyframes?.length ?? 0})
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
                  Setze den Playhead an eine Stelle im Clip und füge Keyframes für fließende Zooms, Fahrten oder Blenden hinzu.
                </p>
              ) : (
                <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
                  {[...(vClip.keyframes ?? [])]
                    .sort((a, b) => a.time - b.time)
                    .map((kf) => {
                      const spec = KF_PROPS.find((p) => p.id === kf.property);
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
                              {kf.property === 'scale'
                                ? `${kf.value.toFixed(2)}x`
                                : kf.property === 'opacity'
                                  ? `${Math.round(kf.value * 100)}%`
                                  : `${kf.value.toFixed(0)}${spec?.unit ?? ''}`}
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
                step={0.05}
                value={vClip.transitionDuration}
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
                        ? 'bg-[#2a2a3c] text-zinc-50 shadow-[0_3px_10px_rgba(0,0,0,0.4)]'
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
                    onClick={() =>
                      onUpdateClip(vClip.id, { transitionIn: tr.id as TransitionType }, true)
                    }
                    className={`truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium cursor-pointer ${
                      vClip.transitionIn === tr.id ? 'studio-btn-active' : 'studio-btn'
                    }`}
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
                step={0.05}
                value={vClip.animDuration}
                onStart={onSnapshotHistory}
                onChange={(animDuration) => onUpdateClip(vClip.id, { animDuration }, false)}
              />
            </div>
          </div>
        )}

        {/* ---- FARBFILTER TAB (Video only) ---- */}
        {effectiveTab === 'color' && vClip && (
          <div className="space-y-3.5">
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
                    className={`truncate rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold cursor-pointer ${
                      vClip.colorPreset === preset.id ? 'studio-btn-active' : 'studio-btn'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <SliderRow
                label="Helligkeit"
                valueLabel={vClip.brightness.toFixed(2)}
                min={-0.5}
                max={0.5}
                step={0.01}
                value={vClip.brightness}
                onStart={onSnapshotHistory}
                onChange={(brightness) => onUpdateClip(vClip.id, { brightness }, false)}
              />
              <SliderRow
                label="Kontrast"
                valueLabel={vClip.contrast.toFixed(2)}
                min={0.5}
                max={2.0}
                step={0.02}
                value={vClip.contrast}
                onStart={onSnapshotHistory}
                onChange={(contrast) => onUpdateClip(vClip.id, { contrast }, false)}
              />
              <SliderRow
                label="Sättigung"
                valueLabel={vClip.saturation.toFixed(2)}
                min={0}
                max={2.5}
                step={0.02}
                value={vClip.saturation}
                onStart={onSnapshotHistory}
                onChange={(saturation) => onUpdateClip(vClip.id, { saturation }, false)}
              />
              <SliderRow
                label="Farbton"
                valueLabel={`${Math.round(vClip.hue ?? 0)}°`}
                min={-180}
                max={180}
                step={1}
                value={vClip.hue ?? 0}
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
                onStart={onSnapshotHistory}
                onChange={(sepia) => onUpdateClip(vClip.id, { sepia }, false)}
              />
              <SliderRow
                label="Schärfe"
                valueLabel={vClip.sharpness.toFixed(2)}
                min={0}
                max={2.0}
                step={0.05}
                value={vClip.sharpness}
                onStart={onSnapshotHistory}
                onChange={(sharpness) => onUpdateClip(vClip.id, { sharpness }, false)}
              />
              <SliderRow
                label="Vignette"
                valueLabel={`${Math.round(vClip.vignette * 100)}%`}
                min={0}
                max={1.0}
                step={0.02}
                value={vClip.vignette}
                onStart={onSnapshotHistory}
                onChange={(vignette) => onUpdateClip(vClip.id, { vignette }, false)}
              />
            </div>

            <div className="studio-surface space-y-3 rounded-xl p-3">
              <span className="text-xs font-semibold text-zinc-100">Video-Effekte</span>
              <SliderRow
                label="Weichzeichner (Blur)"
                valueLabel={`${(vClip.blur ?? 0).toFixed(1)} px`}
                min={0}
                max={20}
                step={0.5}
                value={vClip.blur ?? 0}
                onStart={onSnapshotHistory}
                onChange={(blur) => onUpdateClip(vClip.id, { blur }, false)}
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
                step={0.05}
                value={selectedClip.volume}
                onStart={onSnapshotHistory}
                onChange={(volume) => onUpdateClip(selectedClip.id, { volume }, false)}
              />
              <SliderRow
                label="Geschwindigkeit"
                valueLabel={`${selectedClip.speed.toFixed(2)}x`}
                min={0.5}
                max={2.0}
                step={0.05}
                value={selectedClip.speed}
                onStart={onSnapshotHistory}
                onChange={(speed) => onUpdateClip(selectedClip.id, { speed }, false)}
              />
              <SliderRow
                label="Audio Fade-In"
                valueLabel={`${selectedClip.fadeInSec.toFixed(1)}s`}
                min={0}
                max={4.0}
                step={0.1}
                value={selectedClip.fadeInSec}
                onStart={onSnapshotHistory}
                onChange={(fadeInSec) => onUpdateClip(selectedClip.id, { fadeInSec }, false)}
              />
              <SliderRow
                label="Audio Fade-Out"
                valueLabel={`${selectedClip.fadeOutSec.toFixed(1)}s`}
                min={0}
                max={4.0}
                step={0.1}
                value={selectedClip.fadeOutSec}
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
                    onClick={() =>
                      updateAudioFx({ ...DEFAULT_AUDIO_FX, ...preset.fx, preset: preset.id }, true)
                    }
                    className={`truncate rounded-lg px-2.5 py-1.5 text-left text-[11px] font-semibold cursor-pointer ${
                      activeAudioFx.preset === preset.id ? 'studio-btn-active' : 'studio-btn'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Band EQ + Pan + Pitch */}
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <span className="text-xs font-semibold text-zinc-100">Equalizer & Raum</span>
              <SliderRow
                label="Bass (120 Hz)"
                valueLabel={`${activeAudioFx.bass >= 0 ? '+' : ''}${activeAudioFx.bass.toFixed(1)} dB`}
                min={-12}
                max={12}
                step={0.5}
                value={activeAudioFx.bass}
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
              <p className="text-[10px] leading-snug text-zinc-500">
                Alle Audio-Effekte werden beim Export sauber über FFmpeg eingerechnet.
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
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => onAddPopup(tpl)}
                        className="studio-well group flex flex-col items-start gap-1 rounded-xl p-2 text-left transition-all hover:bg-[#1e1e2c] cursor-pointer"
                        title={tpl.desc}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: tpl.accentColor || th.accent }}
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

                  {/* Timing inputs (replaces removed Timeline lane) */}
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
                    step={1}
                    value={selectedPopup.xPct}
                    onChange={(xPct) => onUpdatePopup(selectedPopup.id, { xPct }, false)}
                  />
                  <SliderRow
                    label="Position Y"
                    valueLabel={`${Math.round(selectedPopup.yPct)}%`}
                    min={5}
                    max={95}
                    step={1}
                    value={selectedPopup.yPct}
                    onChange={(yPct) => onUpdatePopup(selectedPopup.id, { yPct }, false)}
                  />
                  <SliderRow
                    label="Schriftgröße"
                    valueLabel={`${selectedPopup.fontSize}px`}
                    min={14}
                    max={64}
                    step={1}
                    value={selectedPopup.fontSize}
                    onChange={(fontSize) => onUpdatePopup(selectedPopup.id, { fontSize }, false)}
                  />
                  <SliderRow
                    label="Animationsdauer"
                    valueLabel={`${selectedPopup.animDuration.toFixed(2)}s`}
                    min={0.15}
                    max={1.5}
                    step={0.05}
                    value={selectedPopup.animDuration}
                    onChange={(animDuration) => onUpdatePopup(selectedPopup.id, { animDuration }, false)}
                  />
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
                        ? 'bg-[#2a2a3c] text-zinc-50 shadow-[0_2px_6px_rgba(0,0,0,0.4)]'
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
                step={1}
                value={project.subtitles.fontSize}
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
