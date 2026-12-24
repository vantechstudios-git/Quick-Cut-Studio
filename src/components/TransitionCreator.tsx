import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Diamond,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  CustomTransitionBase,
  CustomTransitionDef,
  CustomTransitionDirection,
  KeyframeEasing,
  TransitionKeyframeProperty,
  TransitionParamKeyframe,
} from '../types';
import { evaluateTransitionProp, renderCustomTransitionFrame } from '../utils/animations';

interface TransitionCreatorProps {
  transitions: CustomTransitionDef[];
  onSaveTransition: (tr: CustomTransitionDef) => void;
  onDeleteTransition: (id: string) => void;
  onApplyToSelectedClip: (tr: CustomTransitionDef) => void;
  hasSelectedVideoClip: boolean;
  onNotify: (msg: string) => void;
}

const BASES: { id: CustomTransitionBase; label: string }[] = [
  { id: 'fade', label: 'Fade / Blende' },
  { id: 'slide', label: 'Slide / Schwenk' },
  { id: 'wipe', label: 'Wipe / Wischen' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'spin', label: 'Spin / Drehen' },
  { id: 'blur', label: 'Blur-Blende' },
  { id: 'flash', label: 'Lichtblitz / Flash' },
  { id: 'iris', label: 'Kreis / Iris' },
  { id: 'split', label: 'Vorhang / Split' },
  { id: 'glitch', label: 'Glitch-Tear' },
  { id: 'swirl', label: 'Swirl / Sog' },
];

const DIRECTIONS: { id: CustomTransitionDirection; label: string }[] = [
  { id: 'left', label: 'Links' },
  { id: 'right', label: 'Rechts' },
  { id: 'up', label: 'Oben' },
  { id: 'down', label: 'Unten' },
  { id: 'center', label: 'Mitte' },
];

const EASINGS: { id: KeyframeEasing; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'ease-in', label: 'Ease In' },
  { id: 'ease-out', label: 'Ease Out' },
  { id: 'ease-in-out', label: 'Smooth' },
];

const CATEGORIES: CustomTransitionDef['category'][] = [
  'Eigenes',
  'Sanft',
  'Dynamik',
  'Glitch',
  'Kino',
  'Licht',
];

const TR_PROP_META: Record<
  TransitionKeyframeProperty,
  { label: string; min: number; max: number; step: number; fmt: (v: number) => string }
> = {
  softness: { label: 'Weichheit', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
  blur: { label: 'Bewegungs-Blur', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
  glow: { label: 'Licht / Glow', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
  zoom: { label: 'Zoom-Punch', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
  rotate: { label: 'Rotation', min: -1, max: 1, step: 0.05, fmt: (v) => `${Math.round(v * 180)}°` },
  shake: { label: 'Kamera-Shake', min: 0, max: 1, step: 0.02, fmt: (v) => `${Math.round(v * 100)}%` },
};

const makeEmptyTransition = (): CustomTransitionDef => ({
  id: `ct_user_${Date.now()}`,
  name: 'Mein neuer Übergang',
  category: 'Eigenes',
  description: 'Eigener Übergang aus Quick Transitions.',
  accentHex: '#f43f5e',
  isBuiltIn: false,
  base: 'zoom',
  direction: 'left',
  easing: 'ease-in-out',
  duration: 0.55,
  softness: 0.4,
  blur: 0.45,
  glow: 0.35,
  glowColor: '#f43f5e',
  zoom: 0.35,
  rotate: 0,
  shake: 0.15,
  createdAt: Date.now(),
});

function drawSceneA(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#1e1b4b');
  g.addColorStop(0.55, '#6b1d3f');
  g.addColorStop(1, '#111827');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(w * 0.25, h * 0.5, h * 0.34, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `800 ${Math.round(h * 0.2)}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CLIP A', w / 2, h * 0.48);
  ctx.font = `600 ${Math.round(h * 0.048)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.fillText('SZENE AUSGANG', w / 2, h * 0.65);
}

function drawSceneB(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#042f2e');
  g.addColorStop(0.5, '#075985');
  g.addColorStop(1, '#0f172a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(w * 0.14, h * 0.18, w * 0.72, h * 0.64);

  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.font = `800 ${Math.round(h * 0.2)}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('CLIP B', w / 2, h * 0.48);
  ctx.font = `600 ${Math.round(h * 0.048)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(186,230,253,0.82)';
  ctx.fillText('SZENE EINGANG', w / 2, h * 0.65);
}

export const TransitionCreator: React.FC<TransitionCreatorProps> = ({
  transitions,
  onSaveTransition,
  onDeleteTransition,
  onApplyToSelectedClip,
  hasSelectedVideoClip,
  onNotify,
}) => {
  const [draft, setDraft] = useState<CustomTransitionDef>(() =>
    structuredClone(transitions[0] ?? makeEmptyTransition())
  );
  const [isPlaying, setIsPlaying] = useState(true);
  const [progressPct, setProgressPct] = useState(50);
  const [filterCat, setFilterCat] = useState('Alle');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(performance.now());
  const progressRef = useRef<number>(0.5);

  const filtered = useMemo(
    () => (filterCat === 'Alle' ? transitions : transitions.filter((t) => t.category === filterCat)),
    [transitions, filterCat]
  );

  useEffect(() => {
    const loop = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          if (isPlaying) {
            const elapsed = (now - startRef.current) / 1000;
            const totalCycle = Math.max(0.8, draft.duration) + 1.1; // hold A + transition + hold B
            const phase = elapsed % totalCycle;
            let p = 0;
            if (phase < 0.45) p = 0;
            else if (phase < 0.45 + draft.duration) p = (phase - 0.45) / Math.max(0.1, draft.duration);
            else p = 1;
            progressRef.current = p;
            setProgressPct(Math.round(p * 100));
          }
          ctx.clearRect(0, 0, w, h);
          renderCustomTransitionFrame(
            ctx,
            w,
            h,
            draft,
            progressRef.current,
            (c) => drawSceneA(c, w, h),
            (c) => drawSceneB(c, w, h)
          );
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [draft, isPlaying]);

  const handleSave = (asCopy = false) => {
    const id = !asCopy && !draft.isBuiltIn ? draft.id : `ct_user_${Date.now()}`;
    const saved: CustomTransitionDef = {
      ...structuredClone(draft),
      id,
      name: draft.name.trim() || 'Eigener Übergang',
      isBuiltIn: false,
      createdAt: Date.now(),
    };
    setDraft(saved);
    onSaveTransition(saved);
    onNotify(`Übergang „${saved.name}“ gespeichert & im Medienlager verfügbar.`);
  };

  const getKfState = (prop: TransitionKeyframeProperty): 'none' | 'between' | 'on' => {
    const kfs = (draft.keyframes || []).filter((k) => k.property === prop);
    if (kfs.length === 0) return 'none';
    return kfs.some((k) => Math.abs(k.timePct - progressPct) <= 2) ? 'on' : 'between';
  };

  const togglePropKf = (prop: TransitionKeyframeProperty, currentVal: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => {
      const list = prev.keyframes || [];
      const hit = list.find((k) => k.property === prop && Math.abs(k.timePct - pct) <= 2);
      if (hit) {
        return { ...prev, keyframes: list.filter((k) => k.id !== hit.id) };
      }
      const next: TransitionParamKeyframe = {
        id: `tkf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        timePct: pct,
        property: prop,
        value: Math.round(currentVal * 1000) / 1000,
        easing: 'ease-in-out',
      };
      return { ...prev, keyframes: [...list, next].sort((a, b) => a.timePct - b.timePct) };
    });
  };

  const updatePropWithKf = (prop: TransitionKeyframeProperty, val: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => {
      const list = prev.keyframes || [];
      const hasProp = list.some((k) => k.property === prop);
      if (!hasProp) return { ...prev, [prop]: val };
      const idx = list.findIndex((k) => k.property === prop && Math.abs(k.timePct - pct) <= 2);
      const nextKfs =
        idx >= 0
          ? list.map((k, i) => (i === idx ? { ...k, value: val } : k))
          : [
              ...list,
              {
                id: `tkf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                timePct: pct,
                property: prop,
                value: val,
                easing: 'ease-in-out' as KeyframeEasing,
              },
            ].sort((a, b) => a.timePct - b.timePct);
      return { ...prev, [prop]: val, keyframes: nextKfs };
    });
  };

  return (
    <div className="flex min-h-0 flex-1 gap-2.5 overflow-hidden">
      {/* Left: Saved & Preset Transitions */}
      <aside className="studio-panel flex w-72 shrink-0 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Shuffle className="h-4 w-4 qc-accent-text" />
            <span className="text-xs font-bold text-zinc-100" style={{ fontFamily: 'var(--font-display)' }}>
              Übergänge ({transitions.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDraft(makeEmptyTransition())}
            className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            Neu
          </button>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b border-white/[0.06] px-2.5 py-2">
          {['Alle', ...CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCat(cat)}
              className={`shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                filterCat === cat ? 'studio-btn-active' : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          {filtered.map((tr) => {
            const active = draft.id === tr.id;
            return (
              <div
                key={tr.id}
                onClick={() => setDraft(structuredClone(tr))}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl p-2 transition-colors ${
                  active
                    ? 'bg-[var(--qc-accent-soft)] ring-1 ring-[var(--qc-accent-ring)]'
                    : 'bg-white/[0.025] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="h-6 w-2 shrink-0 rounded-full" style={{ background: tr.accentHex }} />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-zinc-100">{tr.name}</div>
                    <div className="truncate text-[9px] text-zinc-500">
                      {tr.base} · {tr.duration.toFixed(2)}s {!tr.isBuiltIn ? '· Eigen' : ''}
                    </div>
                  </div>
                </div>
                {!tr.isBuiltIn && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteTransition(tr.id);
                    }}
                    className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Center: Live A → B Preview */}
      <main className="flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <div className="studio-panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="color"
              value={draft.accentHex}
              onChange={(e) => setDraft((p) => ({ ...p, accentHex: e.target.value }))}
              className="h-7 w-7 cursor-pointer rounded bg-transparent"
            />
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              className="studio-well min-w-0 flex-1 max-w-xs rounded-lg px-2.5 py-1.5 text-xs font-semibold text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
            />
            <select
              value={draft.category}
              onChange={(e) =>
                setDraft((p) => ({ ...p, category: e.target.value as CustomTransitionDef['category'] }))
              }
              className="studio-btn rounded-lg px-2.5 py-1.5 text-[11px] font-medium outline-none cursor-pointer"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c} className="bg-[var(--qc-popover-bg)]">
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSave(true)}
              className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Kopie
            </button>
            <button
              type="button"
              onClick={() => handleSave(false)}
              className="studio-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              Speichern
            </button>
            {hasSelectedVideoClip && (
              <button
                type="button"
                onClick={() => {
                  if (!draft.isBuiltIn) onSaveTransition(draft);
                  onApplyToSelectedClip(draft);
                }}
                className="studio-btn-active flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Auf Clip
              </button>
            )}
          </div>
        </div>

        <div className="studio-panel relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#0c0c12] p-4">
          <canvas
            ref={canvasRef}
            width={768}
            height={432}
            className="max-h-full max-w-full rounded-sm bg-black shadow-[0_18px_46px_rgba(0,0,0,0.68)]"
          />
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded-xl bg-black/75 px-3.5 py-2 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                startRef.current = performance.now();
                setIsPlaying((p) => !p);
              }}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
            >
              {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={progressPct}
              onChange={(e) => {
                setIsPlaying(false);
                const pct = Number(e.target.value);
                progressRef.current = pct / 100;
                setProgressPct(pct);
              }}
              className="studio-range w-56"
            />
            <span className="w-12 text-right font-mono text-[10px] tabular-nums text-zinc-300">
              {progressPct}%
            </span>
          </div>
        </div>

        {/* Transition Keyframe Timeline */}
        <div className="studio-panel flex shrink-0 flex-col px-3.5 py-2.5 gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-zinc-200">
              Parameter-Keyframes ({draft.keyframes?.length ?? 0})
            </span>
            {(draft.keyframes?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, keyframes: [] }))}
                className="studio-btn flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] text-zinc-300 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Alle löschen
              </button>
            )}
          </div>
          <div className="relative h-6 rounded bg-black/45">
            <div
              className="pointer-events-none absolute inset-y-0 w-[1.5px] bg-white/60"
              style={{ left: `${progressPct}%` }}
            />
            {(draft.keyframes || []).map((kf) => (
              <button
                key={kf.id}
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  progressRef.current = kf.timePct / 100;
                  setProgressPct(kf.timePct);
                }}
                className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-white/80 bg-amber-400 shadow cursor-pointer"
                style={{ left: `${kf.timePct}%` }}
                title={`${TR_PROP_META[kf.property].label} · ${kf.timePct}% · ${TR_PROP_META[kf.property].fmt(kf.value)}`}
              />
            ))}
          </div>
        </div>
      </main>

      {/* Right: Transition Parameters */}
      <aside className="studio-panel flex w-80 shrink-0 flex-col overflow-hidden">
        <div className="border-b border-white/[0.06] px-3.5 py-2.5 text-xs font-bold text-zinc-100" style={{ fontFamily: 'var(--font-display)' }}>
          Übergangs-Parameter
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-semibold text-zinc-300">Grund-Typ</label>
            <div className="grid grid-cols-2 gap-1.5">
              {BASES.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setDraft((p) => ({ ...p, base: b.id }))}
                  className={`rounded-lg px-2 py-1.5 text-[10px] font-semibold cursor-pointer ${
                    draft.base === b.id ? 'studio-btn-active' : 'studio-btn text-zinc-400'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-zinc-400">Richtung</label>
              <select
                value={draft.direction}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, direction: e.target.value as CustomTransitionDirection }))
                }
                className="studio-btn w-full rounded-lg px-2 py-1.5 text-[11px] outline-none cursor-pointer"
              >
                {DIRECTIONS.map((d) => (
                  <option key={d.id} value={d.id} className="bg-[var(--qc-popover-bg)]">
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-semibold text-zinc-400">Kurve / Easing</label>
              <select
                value={draft.easing}
                onChange={(e) => setDraft((p) => ({ ...p, easing: e.target.value as KeyframeEasing }))}
                className="studio-btn w-full rounded-lg px-2 py-1.5 text-[11px] outline-none cursor-pointer"
              >
                {EASINGS.map((es) => (
                  <option key={es.id} value={es.id} className="bg-[var(--qc-popover-bg)]">
                    {es.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-zinc-400">Dauer</span>
              <span className="font-mono tabular-nums text-zinc-200">{draft.duration.toFixed(2)}s</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={2.5}
              step={0.05}
              value={draft.duration}
              onChange={(e) => setDraft((p) => ({ ...p, duration: Number(e.target.value) }))}
              className="studio-range w-full"
            />
          </div>

          {(['softness', 'blur', 'glow', 'zoom', 'rotate', 'shake'] as TransitionKeyframeProperty[]).map((prop) => {
            const meta = TR_PROP_META[prop];
            const kfState = getKfState(prop);
            const liveVal = evaluateTransitionProp(draft, prop, progressPct / 100);
            return (
              <div key={prop} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : 'text-zinc-400'}>
                    {meta.label}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono tabular-nums text-zinc-200">{meta.fmt(liveVal)}</span>
                    <button
                      type="button"
                      onClick={() => togglePropKf(prop, liveVal)}
                      className="flex h-4.5 w-4.5 items-center justify-center rounded transition-transform hover:scale-115 cursor-pointer"
                      title={
                        kfState === 'on'
                          ? `Keyframe für ${meta.label} hier entfernen`
                          : kfState === 'between'
                            ? `Keyframe für ${meta.label} hier hinzufügen`
                            : `Keying für ${meta.label} aktivieren & hier setzen`
                      }
                      aria-label={`Keyframe für ${meta.label}`}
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
                  </div>
                </div>
                <input
                  type="range"
                  min={meta.min}
                  max={meta.max}
                  step={meta.step}
                  value={liveVal}
                  onChange={(e) => updatePropWithKf(prop, Number(e.target.value))}
                  className="studio-range w-full"
                />
              </div>
            );
          })}

          <div className="flex items-center justify-between">
            <span className="text-[11px] text-zinc-400">Glow-Farbe</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={draft.glowColor}
                onChange={(e) => setDraft((p) => ({ ...p, glowColor: e.target.value }))}
                className="h-7 w-10 cursor-pointer rounded bg-transparent"
              />
              <span className="font-mono text-[10px] text-zinc-300">{draft.glowColor}</span>
            </div>
          </div>

          {(draft.keyframes?.length ?? 0) > 0 && (
            <div className="border-t border-white/[0.08] pt-3 space-y-1.5">
              <span className="text-[11px] font-bold text-zinc-200">
                Gesetzte Keyframes ({draft.keyframes?.length})
              </span>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                {(draft.keyframes || []).map((kf) => {
                  const meta = TR_PROP_META[kf.property];
                  return (
                    <div key={kf.id} className="studio-well rounded-lg px-2 py-1.5 flex items-center justify-between gap-2 text-[10px]">
                      <button
                        type="button"
                        onClick={() => {
                          setIsPlaying(false);
                          progressRef.current = kf.timePct / 100;
                          setProgressPct(kf.timePct);
                        }}
                        className="flex items-center gap-1.5 min-w-0 cursor-pointer"
                      >
                        <span className="font-mono text-amber-300">{kf.timePct}%</span>
                        <span className="truncate text-zinc-200">{meta.label}</span>
                        <span className="font-mono text-zinc-400">{meta.fmt(kf.value)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            keyframes: (p.keyframes || []).filter((k) => k.id !== kf.id),
                          }))
                        }
                        className="rounded p-0.5 text-zinc-500 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
