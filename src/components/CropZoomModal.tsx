import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Crop,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { CropZoomRect, CropZoomSettings, KeyframeEasing, MediaAsset, VideoClip } from '../types';
import { DEFAULT_CROP_ZOOM } from '../studioLibrary';
import { evaluateCropZoom } from '../utils/animations';
import { formatTimecode, getClipDuration } from '../catalog';

interface CropZoomModalProps {
  clip: VideoClip;
  asset?: MediaAsset;
  playheadTime?: number;
  fallbackFrameUrl?: string;
  onApply: (next: CropZoomSettings) => void;
  onClose: () => void;
}

type DragTarget =
  | null
  | { box: 'start' | 'end'; mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; origX: number; origY: number; origBox: CropZoomRect };

const EASING_OPTIONS: { id: KeyframeEasing; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'ease-in', label: 'Ease-In' },
  { id: 'ease-out', label: 'Ease-Out' },
  { id: 'ease-in-out', label: 'Smooth (In-Out)' },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const CropZoomModal: React.FC<CropZoomModalProps> = ({
  clip,
  asset,
  playheadTime,
  fallbackFrameUrl,
  onApply,
  onClose,
}) => {
  const [settings, setSettings] = useState<CropZoomSettings>(() => ({
    ...DEFAULT_CROP_ZOOM,
    ...(clip.cropZoom ?? {}),
    enabled: true,
    startBox: { ...(clip.cropZoom?.startBox ?? DEFAULT_CROP_ZOOM.startBox) },
    endBox: { ...(clip.cropZoom?.endBox ?? DEFAULT_CROP_ZOOM.endBox) },
  }));
  const clipDuration = useMemo(() => Math.max(0.2, getClipDuration(clip)), [clip]);
  const initialProgress = useMemo(() => {
    if (typeof playheadTime !== 'number') return 0;
    const localT = playheadTime - clip.start;
    if (localT >= 0 && localT <= clipDuration) {
      return clamp(localT / clipDuration, 0, 1);
    }
    return 0;
  }, [playheadTime, clip.start, clipDuration]);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(initialProgress);
  const [activeBox, setActiveBox] = useState<'start' | 'end'>('start');
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<DragTarget>(null);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  const speed = Math.max(0.1, clip.speed || 1);
  const sourceStart = Math.max(0, clip.trimStart || 0);
  const sourceEnd = useMemo(() => {
    const rawEnd = clip.trimEnd > sourceStart ? clip.trimEnd : sourceStart + clipDuration * speed;
    return asset?.duration ? Math.min(asset.duration, rawEnd) : rawEnd;
  }, [clip.trimEnd, sourceStart, clipDuration, speed, asset?.duration]);

  const mediaSrc = asset ? asset.previewUrl || asset.url : '';
  const fallbackSrc = fallbackFrameUrl || asset?.thumbnailUrl || '';
  const isImage = asset?.type === 'image';

  const seekVideoToProgress = useCallback(
    (p: number) => {
      const v = videoRef.current;
      if (!v || isImage) return;
      const target = clamp(sourceStart + p * (sourceEnd - sourceStart), sourceStart, Math.max(sourceStart, sourceEnd - 0.03));
      if (v.readyState >= 1 && Math.abs(v.currentTime - target) > 0.03) {
        try {
          v.currentTime = target;
        } catch {
          // ignore transient seek rejection
        }
      }
    },
    [isImage, sourceStart, sourceEnd]
  );

  useEffect(() => {
    setVideoReady(false);
    setVideoError(false);
  }, [mediaSrc]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
      return;
    }
    const tick = (ts: number) => {
      if (lastTsRef.current == null) lastTsRef.current = ts;
      const dt = (ts - lastTsRef.current) / 1000;
      lastTsRef.current = ts;
      setProgress((prev) => {
        const next = prev + dt / Math.max(0.5, clipDuration);
        const wrapped = next >= 1 ? 0 : next;
        seekVideoToProgress(wrapped);
        return wrapped;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, clipDuration, seekVideoToProgress]);

  useEffect(() => {
    if (!playing) {
      seekVideoToProgress(progress);
    }
  }, [progress, playing, seekVideoToProgress]);

  const handlePointerDown = (
    e: React.PointerEvent,
    box: 'start' | 'end',
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setActiveBox(box);
    setPlaying(false);
    const currentBox = box === 'start' ? settings.startBox : settings.endBox;
    dragRef.current = {
      box,
      mode,
      origX: e.clientX,
      origY: e.clientY,
      origBox: { ...currentBox },
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    const drag = dragRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = (e.clientX - drag.origX) / rect.width;
    const dy = (e.clientY - drag.origY) / rect.height;
    const b = drag.origBox;
    const minSize = 0.1;

    let x = b.x;
    let y = b.y;
    let w = b.w;
    let h = b.h;

    if (drag.mode === 'move') {
      x = clamp(b.x + dx, 0, 1 - b.w);
      y = clamp(b.y + dy, 0, 1 - b.h);
    } else {
      if (drag.mode.includes('w')) {
        const nextX = clamp(b.x + dx, 0, b.x + b.w - minSize);
        w = b.w - (nextX - b.x);
        x = nextX;
      }
      if (drag.mode.includes('e')) {
        w = clamp(b.w + dx, minSize, 1 - b.x);
      }
      if (drag.mode.includes('n')) {
        const nextY = clamp(b.y + dy, 0, b.y + b.h - minSize);
        h = b.h - (nextY - b.y);
        y = nextY;
      }
      if (drag.mode.includes('s')) {
        h = clamp(b.h + dy, minSize, 1 - b.y);
      }
    }

    const updated: CropZoomRect = {
      x: Math.round(x * 1000) / 1000,
      y: Math.round(y * 1000) / 1000,
      w: Math.round(w * 1000) / 1000,
      h: Math.round(h * 1000) / 1000,
    };

    setSettings((prev) => ({
      ...prev,
      dynamicZoomEnabled: true,
      [drag.box === 'start' ? 'startBox' : 'endBox']: updated,
    }));
  }, []);

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const swapBoxes = () => {
    setSettings((prev) => ({
      ...prev,
      dynamicZoomEnabled: true,
      startBox: { ...prev.endBox },
      endBox: { ...prev.startBox },
    }));
  };

  const resetAll = () => {
    setSettings({
      ...DEFAULT_CROP_ZOOM,
      enabled: false,
      startBox: { ...DEFAULT_CROP_ZOOM.startBox },
      endBox: { ...DEFAULT_CROP_ZOOM.endBox },
    });
    setPlaying(false);
    setProgress(0);
  };

  const liveCrop = evaluateCropZoom(settings, progress * clipDuration, clipDuration);
  const clipInsetStyle: React.CSSProperties = {
    clipPath: `inset(${(settings.cropTop * 100).toFixed(2)}% ${(settings.cropRight * 100).toFixed(2)}% ${(settings.cropBottom * 100).toFixed(2)}% ${(settings.cropLeft * 100).toFixed(2)}% round ${(settings.cornerRadius * 100).toFixed(1)}%)`,
  };

  const zoomRect = liveCrop.zoomRect;
  const zoomTransformStyle: React.CSSProperties =
    playing && settings.dynamicZoomEnabled && zoomRect
      ? {
          transformOrigin: `${((zoomRect.x + zoomRect.w / 2) * 100).toFixed(2)}% ${((zoomRect.y + zoomRect.h / 2) * 100).toFixed(2)}%`,
          transform: `scale(${Math.min(6, 1 / Math.max(0.1, Math.min(zoomRect.w, zoomRect.h))).toFixed(4)})`,
        }
      : {};

  const renderBox = (which: 'start' | 'end', box: CropZoomRect) => {
    const isStart = which === 'start';
    const color = isStart ? '#10b981' : '#f43f5e';
    const isActive = activeBox === which;
    return (
      <div
        key={which}
        onPointerDown={(e) => handlePointerDown(e, which, 'move')}
        style={{
          left: `${box.x * 100}%`,
          top: `${box.y * 100}%`,
          width: `${box.w * 100}%`,
          height: `${box.h * 100}%`,
          borderColor: color,
          boxShadow: isActive ? `0 0 0 1px ${color}, 0 0 24px ${color}40` : `0 0 0 1px ${color}80`,
        }}
        className={`absolute cursor-move border-2 transition-shadow ${isActive ? 'z-20' : 'z-10'}`}
      >
        <div
          style={{ backgroundColor: color }}
          className="pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-950 rounded-t"
        >
          {isStart ? 'Start' : 'Ende'}
        </div>
        {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
          const posClass =
            corner === 'nw'
              ? '-left-1.5 -top-1.5 cursor-nwse-resize'
              : corner === 'ne'
                ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                : corner === 'sw'
                  ? '-left-1.5 -bottom-1.5 cursor-nesw-resize'
                  : '-right-1.5 -bottom-1.5 cursor-nwse-resize';
          return (
            <div
              key={corner}
              onPointerDown={(e) => handlePointerDown(e, which, corner)}
              style={{ backgroundColor: color }}
              className={`absolute h-3 w-3 rounded-sm border border-zinc-950 ${posClass}`}
            />
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="studio-surface flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--qc-border)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--qc-accent-soft)] text-[var(--qc-accent)]">
              <Crop className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-100">Zuschneiden &amp; Dynamischer Zoom</h2>
              <p className="text-[11px] text-zinc-400 truncate max-w-md">{clip.name}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-5 lg:grid-cols-[1fr_310px]">
          {/* Interactive Stage */}
          <div className="flex flex-col gap-3">
            <div
              ref={stageRef}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="relative aspect-video w-full overflow-hidden rounded-xl bg-black select-none touch-none border border-[var(--qc-border)]"
            >
              <div className="absolute inset-0 overflow-hidden" style={zoomTransformStyle}>
                <div className="relative h-full w-full" style={clipInsetStyle}>
                  {isImage ? (
                    <img
                      src={mediaSrc}
                      alt={clip.name}
                      className="h-full w-full object-contain pointer-events-none"
                      draggable={false}
                    />
                  ) : (
                    <>
                      {fallbackSrc && (!videoReady || videoError) && (
                        <img
                          src={fallbackSrc}
                          alt={clip.name}
                          className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                          draggable={false}
                        />
                      )}
                      {mediaSrc && !videoError ? (
                        <video
                          ref={videoRef}
                          src={mediaSrc}
                          muted
                          playsInline
                          preload="auto"
                          poster={fallbackSrc || undefined}
                          onLoadedMetadata={() => {
                            seekVideoToProgress(progress);
                          }}
                          onLoadedData={(e) => {
                            const v = e.currentTarget;
                            if (v.readyState >= 2 && v.videoWidth > 0) setVideoReady(true);
                          }}
                          onSeeked={(e) => {
                            const v = e.currentTarget;
                            if (v.readyState >= 2 && v.videoWidth > 0) setVideoReady(true);
                          }}
                          onError={() => {
                            setVideoError(true);
                          }}
                          className={`relative h-full w-full object-contain pointer-events-none transition-opacity duration-150 ${
                            videoReady ? 'opacity-100' : fallbackSrc ? 'opacity-0' : 'opacity-100'
                          }`}
                        />
                      ) : !fallbackSrc ? (
                        <div className="flex h-full w-full items-center justify-center text-xs text-zinc-500">
                          Keine Vorschau verfügbar
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>

              {/* Clip range badge */}
              <div className="pointer-events-none absolute left-2.5 bottom-2.5 z-30 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] text-zinc-200 backdrop-blur-sm">
                Clip-Ausschnitt: {formatTimecode(sourceStart)} – {formatTimecode(sourceEnd)} ({clipDuration.toFixed(1)}s)
              </div>

              {/* Dynamic Zoom Box Overlays */}
              {settings.dynamicZoomEnabled && !playing && (
                <>
                  {renderBox('start', settings.startBox)}
                  {renderBox('end', settings.endBox)}
                  {/* Arrow connector */}
                  <svg className="pointer-events-none absolute inset-0 h-full w-full z-10">
                    <line
                      x1={`${(settings.startBox.x + settings.startBox.w / 2) * 100}%`}
                      y1={`${(settings.startBox.y + settings.startBox.h / 2) * 100}%`}
                      x2={`${(settings.endBox.x + settings.endBox.w / 2) * 100}%`}
                      y2={`${(settings.endBox.y + settings.endBox.h / 2) * 100}%`}
                      stroke="rgba(255,255,255,0.7)"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                  </svg>
                </>
              )}

              {/* Subtle grid overlay */}
              <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3 opacity-20">
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="border border-white/25" />
                ))}
              </div>
            </div>

            {/* Clip-local scrubber & Playback preview strip */}
            <div className="space-y-2">
              <div className="flex items-center gap-2.5 rounded-lg bg-[var(--qc-well-bg)] px-3 py-1.5 border border-[var(--qc-border)]">
                <span className="font-mono text-[10px] tabular-nums text-zinc-300 w-12">
                  {formatTimecode(progress * clipDuration)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.005}
                  value={progress}
                  onChange={(e) => {
                    setPlaying(false);
                    const nextP = Number(e.target.value);
                    setProgress(nextP);
                    seekVideoToProgress(nextP);
                  }}
                  className="studio-range flex-1"
                  title="Position innerhalb dieses Timeline-Clips"
                />
                <span className="font-mono text-[10px] tabular-nums text-zinc-500 w-12 text-right">
                  {formatTimecode(clipDuration)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className="studio-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-100"
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {playing ? 'Stopp' : 'Zoom-Vorschau'}
                  </button>
                  <button
                    type="button"
                    onClick={swapBoxes}
                    className="studio-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-zinc-200"
                    title="Start- und End-Rahmen tauschen"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    Tauschen
                  </button>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                    Start-Rahmen
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                    End-Rahmen
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Controls Sidebar */}
          <div className="flex flex-col gap-4 rounded-xl bg-[var(--qc-well-bg)] p-4 border border-[var(--qc-border)]">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                <Crop className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                Zuschnitt (Crop)
              </div>

              {(
                [
                  { key: 'cropLeft', label: 'Links', max: 0.45 },
                  { key: 'cropRight', label: 'Rechts', max: 0.45 },
                  { key: 'cropTop', label: 'Oben', max: 0.45 },
                  { key: 'cropBottom', label: 'Unten', max: 0.45 },
                  { key: 'cropSoftness', label: 'Weiche Kante', max: 1 },
                  { key: 'cornerRadius', label: 'Eckenradius', max: 0.4 },
                ] as const
              ).map(({ key, label, max }) => (
                <div key={key} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">{label}</span>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {Math.round(settings[key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={max}
                    step={0.01}
                    value={settings[key]}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        enabled: true,
                        [key]: Number(e.target.value),
                      }))
                    }
                    className="studio-range w-full"
                  />
                </div>
              ))}
            </div>

            <div className="h-px bg-[var(--qc-border)]" />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                  <Maximize2 className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
                  Dynamischer Zoom
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      enabled: true,
                      dynamicZoomEnabled: !prev.dynamicZoomEnabled,
                    }))
                  }
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase transition ${
                    settings.dynamicZoomEnabled
                      ? 'bg-[var(--qc-accent)] text-white'
                      : 'bg-zinc-800 text-zinc-400'
                  }`}
                >
                  {settings.dynamicZoomEnabled ? 'An' : 'Aus'}
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] text-zinc-400">Geschwindigkeitskurve</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {EASING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({
                          ...prev,
                          enabled: true,
                          dynamicZoomEnabled: true,
                          dynamicZoomEasing: opt.id,
                        }))
                      }
                      className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition border ${
                        settings.dynamicZoomEasing === opt.id
                          ? 'border-[var(--qc-accent)] bg-[var(--qc-accent-soft)] text-zinc-100'
                          : 'border-transparent bg-zinc-800/70 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 text-[10px] text-zinc-400">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      enabled: true,
                      dynamicZoomEnabled: true,
                      startBox: { x: 0, y: 0, w: 1, h: 1 },
                      endBox: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
                    }))
                  }
                  className="studio-btn rounded-lg px-2 py-1.5 text-zinc-300"
                >
                  Langsam rein
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({
                      ...prev,
                      enabled: true,
                      dynamicZoomEnabled: true,
                      startBox: { x: 0.12, y: 0.12, w: 0.76, h: 0.76 },
                      endBox: { x: 0, y: 0, w: 1, h: 1 },
                    }))
                  }
                  className="studio-btn rounded-lg px-2 py-1.5 text-zinc-300"
                >
                  Langsam raus
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-[var(--qc-border)] px-5 py-3">
          <button
            type="button"
            onClick={resetAll}
            className="studio-btn flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-zinc-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Zurücksetzen
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="studio-btn rounded-lg px-4 py-1.5 text-xs text-zinc-300"
            >
              Abbrechen
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(settings);
                onClose();
              }}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--qc-accent)] px-4 py-1.5 text-xs font-semibold text-white shadow-lg transition hover:brightness-110"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Anwenden
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
