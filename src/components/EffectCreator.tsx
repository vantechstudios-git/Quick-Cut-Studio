import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { EFFECT_LAYER_CATALOG } from '../studioLibrary';
import type {
  CustomEffectDef,
  EffectLayer,
  EffectLayerKeyframe,
  EffectLayerType,
  KeyframeEasing,
} from '../types';
import { applyCustomEffectsOverlay } from '../utils/animations';

interface EffectCreatorProps {
  effects: CustomEffectDef[];
  onSaveEffect: (effect: CustomEffectDef) => void;
  onDeleteEffect: (effectId: string) => void;
  onApplyToSelectedClip: (effect: CustomEffectDef) => void;
  hasSelectedVideoClip: boolean;
  onNotify: (msg: string) => void;
  previewImageUrl?: string;
}

const CATEGORIES: CustomEffectDef['category'][] = [
  'Eigenes',
  'Kino',
  'Glow',
  'Glitch',
  'Retro',
  'Dynamik',
  'Farbe',
];

const makeEmptyEffect = (): CustomEffectDef => ({
  id: `fx_user_${Date.now()}`,
  name: 'Mein neuer Effekt',
  category: 'Eigenes',
  description: 'Eigener Modular-Effekt aus dem Effect Creator.',
  accentHex: '#f43f5e',
  isBuiltIn: false,
  layers: [
    {
      id: `lyr_${Date.now()}_1`,
      type: 'glow',
      label: 'Glow / Schein',
      enabled: true,
      intensity: 0.48,
      color: '#ff90b3',
      speed: 1,
      keyframes: [],
    },
    {
      id: `lyr_${Date.now()}_2`,
      type: 'vignette',
      label: 'Vignette',
      enabled: true,
      intensity: 0.42,
      color: '#000000',
      speed: 1,
      keyframes: [],
    },
  ],
  createdAt: Date.now(),
});

function drawDemoPreviewScene(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#13162b');
  g.addColorStop(0.5, '#3b1c40');
  g.addColorStop(1, '#0e2938');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Moving studio light orbs
  const cx1 = w * (0.3 + Math.sin(t * 0.9) * 0.08);
  const cy1 = h * (0.42 + Math.cos(t * 0.7) * 0.08);
  const r1 = ctx.createRadialGradient(cx1, cy1, 0, cx1, cy1, w * 0.32);
  r1.addColorStop(0, 'rgba(244, 63, 94, 0.75)');
  r1.addColorStop(1, 'rgba(244, 63, 94, 0)');
  ctx.fillStyle = r1;
  ctx.fillRect(0, 0, w, h);

  const cx2 = w * (0.72 + Math.cos(t * 0.8) * 0.07);
  const cy2 = h * (0.58 + Math.sin(t * 0.6) * 0.07);
  const r2 = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, w * 0.3);
  r2.addColorStop(0, 'rgba(56, 189, 248, 0.68)');
  r2.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = r2;
  ctx.fillRect(0, 0, w, h);

  // Horizon grid lines for checking chromatic / distortion / glitch clearly
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    const y = (h / 6) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let i = 1; i < 8; i++) {
    const x = (w / 8) * i;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  ctx.restore();

  // Sharp focal emblem
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.font = `800 ${Math.round(h * 0.14)}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('QUICK EFFECTS', w / 2, h * 0.48);
  ctx.font = `600 ${Math.round(h * 0.045)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.fillText('VORSCHAU · LIVE-ENGINE', w / 2, h * 0.62);
  ctx.restore();
}

export const EffectCreator: React.FC<EffectCreatorProps> = ({
  effects,
  onSaveEffect,
  onDeleteEffect,
  onApplyToSelectedClip,
  hasSelectedVideoClip,
  onNotify,
  previewImageUrl,
}) => {
  const [draft, setDraft] = useState<CustomEffectDef>(() => structuredClone(effects[0] ?? makeEmptyEffect()));
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(draft.layers[0]?.id ?? null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [progressPct, setProgressPct] = useState(0);
  const [filterCat, setFilterCat] = useState<string>('Alle');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(performance.now());
  const progressRef = useRef<number>(0);

  useEffect(() => {
    if (!previewImageUrl) {
      imgRef.current = null;
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
    };
    img.src = previewImageUrl;
  }, [previewImageUrl]);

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
            const cycle = (elapsed % 3.0) / 3.0;
            progressRef.current = cycle;
            setProgressPct(Math.round(cycle * 100));
          }
          const tSec = (now - startRef.current) / 1000;
          ctx.clearRect(0, 0, w, h);
          const img = imgRef.current;
          if (img && img.naturalWidth > 0) {
            const imgAspect = img.naturalWidth / img.naturalHeight;
            const canAspect = w / h;
            let dw = w;
            let dh = h;
            let dx = 0;
            let dy = 0;
            if (imgAspect > canAspect) {
              dw = h * imgAspect;
              dx = (w - dw) / 2;
            } else {
              dh = w / imgAspect;
              dy = (h - dh) / 2;
            }
            ctx.drawImage(img, dx, dy, dw, dh);
          } else {
            drawDemoPreviewScene(ctx, w, h, tSec);
          }
          applyCustomEffectsOverlay(ctx, w, h, draft.layers, progressRef.current, 1, tSec);
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [draft.layers, isPlaying]);

  const selectedLayer = useMemo(
    () => draft.layers.find((l) => l.id === selectedLayerId) ?? null,
    [draft.layers, selectedLayerId]
  );

  const filteredEffects = useMemo(
    () => (filterCat === 'Alle' ? effects : effects.filter((e) => e.category === filterCat)),
    [effects, filterCat]
  );

  const addLayer = (type: EffectLayerType) => {
    const meta = EFFECT_LAYER_CATALOG.find((c) => c.type === type);
    if (!meta) return;
    const layer: EffectLayer = {
      id: `lyr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      label: meta.label,
      enabled: true,
      intensity: meta.defaultIntensity,
      color: meta.defaultColor,
      speed: meta.defaultSpeed ?? 1,
      keyframes: [],
    };
    setDraft((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedLayerId(layer.id);
  };

  const updateLayer = (id: string, patch: Partial<EffectLayer>) => {
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    }));
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= draft.layers.length) return;
    setDraft((prev) => {
      const next = [...prev.layers];
      const [item] = next.splice(idx, 1);
      next.splice(nextIdx, 0, item);
      return { ...prev, layers: next };
    });
  };

  const addKeyframeToLayer = (layerId: string) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId) return l;
        const existing = l.keyframes.filter((k) => Math.abs(k.timePct - pct) > 2);
        const kf: EffectLayerKeyframe = {
          id: `ekf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timePct: pct,
          value: 1,
          easing: 'ease-in-out',
        };
        return {
          ...l,
          keyframes: [...existing, kf].sort((a, b) => a.timePct - b.timePct),
        };
      }),
    }));
  };

  const handleSave = (asCopy = false) => {
    const id = !asCopy && !draft.isBuiltIn ? draft.id : `fx_user_${Date.now()}`;
    const saved: CustomEffectDef = {
      ...structuredClone(draft),
      id,
      name: draft.name.trim() || 'Eigener Effekt',
      isBuiltIn: false,
      createdAt: Date.now(),
    };
    setDraft(saved);
    onSaveEffect(saved);
    onNotify(`Effekt „${saved.name}“ im Medienlager unter „Effekte“ gespeichert.`);
  };

  return (
    <div className="flex min-h-0 flex-1 gap-2.5 overflow-hidden">
      {/* Left column: Preset Library + Building Blocks */}
      <aside className="studio-panel flex w-72 shrink-0 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 qc-accent-text" />
            <span className="text-xs font-bold text-zinc-100" style={{ fontFamily: 'var(--font-display)' }}>
              Effekt-Vorlagen ({effects.length})
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const fresh = makeEmptyEffect();
              setDraft(fresh);
              setSelectedLayerId(fresh.layers[0]?.id ?? null);
            }}
            className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold cursor-pointer"
            title="Neuen Effekt starten"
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
          {filteredEffects.map((fx) => {
            const active = draft.id === fx.id;
            return (
              <div
                key={fx.id}
                onClick={() => {
                  const clone = structuredClone(fx);
                  setDraft(clone);
                  setSelectedLayerId(clone.layers[0]?.id ?? null);
                }}
                className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl p-2 transition-colors ${
                  active
                    ? 'bg-[var(--qc-accent-soft)] ring-1 ring-[var(--qc-accent-ring)]'
                    : 'bg-white/[0.025] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-6 w-2 shrink-0 rounded-full"
                    style={{ background: fx.accentHex }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-semibold text-zinc-100">{fx.name}</div>
                    <div className="truncate text-[9px] text-zinc-500">
                      {fx.category} · {fx.layers.length} Bausteine {!fx.isBuiltIn ? '· Eigen' : ''}
                    </div>
                  </div>
                </div>
                {!fx.isBuiltIn && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteEffect(fx.id);
                    }}
                    className="rounded p-1 text-zinc-500 opacity-0 transition-opacity hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100 cursor-pointer"
                    title="Effekt löschen"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {/* Modular Building Blocks Palette */}
        <div className="border-t border-white/[0.08] p-2.5">
          <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            Bausteine hinzufügen
          </div>
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto pr-0.5">
            {EFFECT_LAYER_CATALOG.map((item) => (
              <button
                key={item.type}
                type="button"
                onClick={() => addLayer(item.type)}
                className="studio-btn flex items-center gap-1 truncate rounded-lg px-2 py-1.5 text-left text-[10px] font-medium cursor-pointer"
                title={item.desc}
              >
                <Plus className="h-2.5 w-2.5 shrink-0 qc-accent-text" />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Center: Live Preview Stage + Keyframe Timeline */}
      <main className="flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden">
        <div className="studio-panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <input
              type="color"
              value={draft.accentHex}
              onChange={(e) => setDraft((p) => ({ ...p, accentHex: e.target.value }))}
              className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
              title="Karten-Akzentfarbe"
            />
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              className="studio-well min-w-0 flex-1 max-w-xs rounded-lg px-2.5 py-1.5 text-xs font-semibold text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
              placeholder="Effekt-Name…"
            />
            <select
              value={draft.category}
              onChange={(e) =>
                setDraft((p) => ({ ...p, category: e.target.value as CustomEffectDef['category'] }))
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
              title="Als Kopie speichern"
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
              Im Medienlager speichern
            </button>
            {hasSelectedVideoClip && (
              <button
                type="button"
                onClick={() => {
                  const toApply = { ...draft, id: draft.isBuiltIn ? draft.id : draft.id };
                  if (!draft.isBuiltIn) onSaveEffect(draft);
                  onApplyToSelectedClip(toApply);
                }}
                className="studio-btn-active flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
              >
                <Wand2 className="h-3.5 w-3.5" />
                Auf Clip
              </button>
            )}
          </div>
        </div>

        {/* Live Canvas Preview */}
        <div className="studio-panel relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#0c0c12] p-4">
          <canvas
            ref={canvasRef}
            width={768}
            height={432}
            className="max-h-full max-w-full rounded-sm bg-black shadow-[0_18px_46px_rgba(0,0,0,0.68)]"
          />
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-xl bg-black/75 px-3 py-1.5 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                startRef.current = performance.now() - progressRef.current * 3000;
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
              className="studio-range w-48"
            />
            <span className="w-10 text-right font-mono text-[10px] tabular-nums text-zinc-300">
              {progressPct}%
            </span>
          </div>
        </div>

        {/* Layer Keyframe Lane */}
        <div className="studio-panel flex h-44 shrink-0 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2">
            <span className="text-[11px] font-bold text-zinc-200">
              Effekt-Spuren & Keyframes ({draft.layers.length})
            </span>
            {selectedLayer && (
              <button
                type="button"
                onClick={() => addKeyframeToLayer(selectedLayer.id)}
                className="studio-btn flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer"
              >
                <Plus className="h-3 w-3 qc-accent-text" />
                Keyframe bei {progressPct}%
              </button>
            )}
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {draft.layers.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                Links einen Effekt-Baustein hinzufügen.
              </div>
            ) : (
              draft.layers.map((layer, idx) => {
                const isSel = layer.id === selectedLayerId;
                return (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedLayerId(layer.id)}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1.5 cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-[var(--qc-accent-soft)] ring-1 ring-[var(--qc-accent-ring)]'
                        : 'bg-white/[0.03] hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateLayer(layer.id, { enabled: !layer.enabled });
                      }}
                      className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
                      title="Ein-/Ausschalten"
                    >
                      {layer.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-40" />}
                    </button>
                    <span className="w-32 truncate text-[11px] font-semibold text-zinc-100">
                      {layer.label}
                    </span>
                    <div className="relative h-6 flex-1 rounded bg-black/45">
                      {/* Playhead indicator */}
                      <div
                        className="pointer-events-none absolute inset-y-0 w-[1.5px] bg-white/60"
                        style={{ left: `${progressPct}%` }}
                      />
                      {/* Base bar */}
                      <div
                        className="absolute inset-y-1 left-0 rounded-sm opacity-40"
                        style={{
                          width: '100%',
                          background: layer.enabled ? layer.color || draft.accentHex : '#52525b',
                        }}
                      />
                      {/* Keyframe diamonds */}
                      {layer.keyframes.map((kf) => (
                        <div
                          key={kf.id}
                          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-white/80 bg-amber-400 shadow"
                          style={{ left: `${kf.timePct}%` }}
                          title={`${kf.timePct}% · Stärke ${Math.round(kf.value * 100)}% (${kf.easing})`}
                        />
                      ))}
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(idx, -1);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.layers.length - 1}
                        onClick={(e) => {
                          e.stopPropagation();
                          moveLayer(idx, 1);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-white/10 disabled:opacity-25 cursor-pointer"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDraft((prev) => ({
                            ...prev,
                            layers: prev.layers.filter((l) => l.id !== layer.id),
                          }));
                          if (selectedLayerId === layer.id) setSelectedLayerId(null);
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </main>

      {/* Right column: Selected Layer Properties & Keyframes */}
      <aside className="studio-panel flex w-72 shrink-0 flex-col overflow-hidden">
        <div className="border-b border-white/[0.06] px-3.5 py-2.5 text-xs font-bold text-zinc-100" style={{ fontFamily: 'var(--font-display)' }}>
          Baustein-Einstellungen
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {!selectedLayer ? (
            <div className="text-xs text-zinc-500">
              Wähle unten einen Baustein aus, um Intensität, Farbe und Keyframes anzupassen.
            </div>
          ) : (
            <>
              <div>
                <div className="text-xs font-bold text-zinc-100">{selectedLayer.label}</div>
                <div className="text-[10px] text-zinc-500 font-mono">{selectedLayer.type}</div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Intensität</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {Math.round(selectedLayer.intensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={selectedLayer.intensity}
                  onChange={(e) => updateLayer(selectedLayer.id, { intensity: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px]">
                  <span className="text-zinc-400">Animations-Tempo</span>
                  <span className="font-mono tabular-nums text-zinc-200">
                    {(selectedLayer.speed ?? 1).toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={4}
                  step={0.1}
                  value={selectedLayer.speed ?? 1}
                  onChange={(e) => updateLayer(selectedLayer.id, { speed: Number(e.target.value) })}
                  className="studio-range w-full"
                />
              </div>

              {(selectedLayer.type === 'glow' ||
                selectedLayer.type === 'flash' ||
                selectedLayer.type === 'tint' ||
                selectedLayer.type === 'vignette') && (
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-400">Farbe</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={selectedLayer.color || '#ffffff'}
                      onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                      className="h-7 w-10 cursor-pointer rounded bg-transparent"
                    />
                    <span className="font-mono text-[10px] text-zinc-300">
                      {selectedLayer.color || '#ffffff'}
                    </span>
                  </div>
                </div>
              )}

              {/* Keyframe Editor for this layer */}
              <div className="border-t border-white/[0.08] pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-zinc-200">
                    Keyframes ({selectedLayer.keyframes.length})
                  </span>
                  <div className="flex gap-1">
                    {selectedLayer.keyframes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateLayer(selectedLayer.id, { keyframes: [] })}
                        className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100 cursor-pointer"
                        title="Alle Keyframes löschen"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => addKeyframeToLayer(selectedLayer.id)}
                      className="studio-btn rounded-md px-2 py-1 text-[10px] font-semibold cursor-pointer"
                    >
                      + Bei {progressPct}%
                    </button>
                  </div>
                </div>

                {selectedLayer.keyframes.length === 0 ? (
                  <p className="text-[10px] text-zinc-500">
                    Ohne Keyframes bleibt die Effektstärke konstant.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedLayer.keyframes.map((kf) => (
                      <div key={kf.id} className="studio-well rounded-lg p-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-mono text-amber-300">{kf.timePct}%</span>
                          <div className="flex items-center gap-1">
                            <select
                              value={kf.easing}
                              onChange={(e) =>
                                updateLayer(selectedLayer.id, {
                                  keyframes: selectedLayer.keyframes.map((k) =>
                                    k.id === kf.id ? { ...k, easing: e.target.value as KeyframeEasing } : k
                                  ),
                                })
                              }
                              className="rounded bg-black/40 px-1.5 py-0.5 text-[9px] text-zinc-200 outline-none"
                            >
                              <option value="linear">Linear</option>
                              <option value="ease-in">Ease In</option>
                              <option value="ease-out">Ease Out</option>
                              <option value="ease-in-out">Smooth</option>
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                updateLayer(selectedLayer.id, {
                                  keyframes: selectedLayer.keyframes.filter((k) => k.id !== kf.id),
                                })
                              }
                              className="rounded p-0.5 text-zinc-500 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 text-[9px] text-zinc-400">
                          <span className="w-8">Zeit</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={kf.timePct}
                            onChange={(e) =>
                              updateLayer(selectedLayer.id, {
                                keyframes: selectedLayer.keyframes
                                  .map((k) => (k.id === kf.id ? { ...k, timePct: Number(e.target.value) } : k))
                                  .sort((a, b) => a.timePct - b.timePct),
                              })
                            }
                            className="studio-range flex-1"
                          />
                        </div>
                        <div className="flex items-center gap-2 text-[9px] text-zinc-400">
                          <span className="w-8">{Math.round(kf.value * 100)}%</span>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={kf.value}
                            onChange={(e) =>
                              updateLayer(selectedLayer.id, {
                                keyframes: selectedLayer.keyframes.map((k) =>
                                  k.id === kf.id ? { ...k, value: Number(e.target.value) } : k
                                ),
                              })
                            }
                            className="studio-range flex-1"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
