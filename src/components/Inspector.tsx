import React, { useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import {
  CLIP_ANIMATIONS,
  COLOR_PRESETS,
  POPUP_ANIMATIONS,
  POPUP_THEMES,
  SUBTITLE_STYLES,
  TRANSITION_CATEGORIES,
  TRANSITIONS,
} from '../catalog';
import type {
  ClipAnimationType,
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

export type InspectorTab = 'clip' | 'fx' | 'color' | 'text';

interface InspectorProps {
  activeTab: InspectorTab;
  setActiveTab: (tab: InspectorTab) => void;
  project: ProjectState;
  selectedClip: TimelineClip | null;
  selectedClipCount: number;
  selectedPopupId: string | null;
  selectedSubtitleId: string | null;
  playheadTime: number;
  onSnapshotHistory: () => void;
  onUpdateClip: (id: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onResetTransform: (id: string) => void;
  onUpdateSubtitlesSettings: (patch: Partial<ProjectState['subtitles']>) => void;
  onAddSubtitleItem: () => void;
  onUpdateSubtitleItem: (id: string, patch: Partial<SubtitleItem>) => void;
  onDeleteSubtitleItem: (id: string) => void;
  onImportSubtitles: (items: SubtitleItem[]) => void;
  onAddPopup: () => void;
  onUpdatePopup: (id: string, patch: Partial<PopupItem>, recordHistory?: boolean) => void;
  onDeletePopup: (id: string) => void;
  onSelectPopup: (id: string | null) => void;
  onSelectSubtitle: (id: string | null) => void;
}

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
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  const isVideo = selectedClip?.kind === 'video';
  const vClip = isVideo ? (selectedClip as VideoClip) : null;

  const selectedPopup = project.popups.find((p) => p.id === selectedPopupId) ?? null;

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

  const tabs: { id: InspectorTab; label: string }[] = [
    { id: 'clip', label: 'Clip' },
    { id: 'fx', label: 'Übergang' },
    { id: 'color', label: 'Farbe' },
    { id: 'text', label: 'Text' },
  ];

  return (
    <aside className="studio-panel flex h-full w-full shrink-0 flex-col overflow-hidden select-none">
      {/* Recessed floating segmented tab bar */}
      <div className="p-3 pb-2">
        <div className="studio-well grid grid-cols-4 gap-1 rounded-xl p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg py-1.5 text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-[#222232] text-zinc-50 shadow-[0_3px_10px_rgba(0,0,0,0.45)]'
                  : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 pb-4 pt-1 space-y-4">
        {/* ---- CLIP TAB ---- */}
        {activeTab === 'clip' && (
          <>
            {!selectedClip ? (
              <div className="studio-well rounded-xl p-5 text-center text-xs text-zinc-500">
                Wähle einen Video- oder Audio-Clip in der Timeline aus.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="studio-surface flex items-center justify-between gap-2 rounded-xl p-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-100">{selectedClip.name}</p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {selectedClip.kind === 'video' ? 'Video-Clip' : 'Audio-Clip'}
                      {selectedClipCount > 1 ? ` · ${selectedClipCount} ausgewählt` : ''}
                    </p>
                  </div>
                  {vClip && (
                    <button
                      type="button"
                      onClick={() => onResetTransform(vClip.id)}
                      className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  )}
                </div>

                {vClip && (
                  <>
                    {/* PiP quick presets */}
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

                    <div className="studio-surface space-y-3.5 rounded-xl p-3">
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
                        min={0.1}
                        max={1.0}
                        step={0.01}
                        value={vClip.opacity}
                        onStart={onSnapshotHistory}
                        onChange={(opacity) => onUpdateClip(vClip.id, { opacity }, false)}
                      />
                    </div>
                  </>
                )}

                {/* Speed & Audio controls */}
                <div className="studio-surface space-y-3.5 rounded-xl p-3">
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

                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[11px] font-medium text-zinc-300">Ton</span>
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
              </div>
            )}
          </>
        )}

        {/* ---- ÜBERGANG & ANIMATION TAB ---- */}
        {activeTab === 'fx' && (
          <>
            {!vClip ? (
              <div className="studio-well rounded-xl p-5 text-center text-xs text-zinc-500">
                Wähle einen Video-Clip aus, um Übergänge und Animationen festzulegen.
              </div>
            ) : (
              <div className="space-y-4">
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

                {/* 20 Clip animations */}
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
          </>
        )}

        {/* ---- FARBFILTER TAB ---- */}
        {activeTab === 'color' && (
          <>
            {!vClip ? (
              <div className="studio-well rounded-xl p-5 text-center text-xs text-zinc-500">
                Wähle einen Video-Clip aus, um Farbfilter anzupassen.
              </div>
            ) : (
              <div className="space-y-4">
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

                <div className="studio-surface space-y-3.5 rounded-xl p-3">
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

                {/* Extra live video effects */}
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
          </>
        )}

        {/* ---- TEXT TAB (Untertitel & Pop-ups) ---- */}
        {activeTab === 'text' && (
          <div className="space-y-4">
            {/* Pop-ups section */}
            <div className="studio-surface space-y-2.5 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-rose-200">Pop-ups</span>
                <button
                  type="button"
                  onClick={onAddPopup}
                  className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  Neu
                </button>
              </div>

              {project.popups.length > 0 && (
                <div className="space-y-1.5 max-h-28 overflow-y-auto pr-0.5">
                  {project.popups.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => onSelectPopup(p.id)}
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
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-rose-500/40"
                    placeholder="Pop-up Text…"
                  />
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

            {/* Subtitles section */}
            <div className="studio-surface space-y-3 rounded-xl p-3">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={project.subtitles.enabled}
                    onChange={(e) => onUpdateSubtitlesSettings({ enabled: e.target.checked })}
                    className="accent-rose-500"
                  />
                  Untertitel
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

              <div className="space-y-2 max-h-56 overflow-y-auto pr-0.5">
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
