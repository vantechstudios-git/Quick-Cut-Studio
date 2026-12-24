import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Copy,
  Crosshair,
  Diamond,
  Eye,
  EyeOff,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { EFFECT_LAYER_CATALOG, type EffectLayerCatalogItem } from '../studioLibrary';
import type {
  CustomEffectDef,
  EffectBlendMode,
  EffectLayer,
  EffectLayerKeyframe,
  EffectLayerKeyframeProperty,
  EffectLayerType,
  KeyframeEasing,
} from '../types';
import {
  applyCustomEffectsOverlay,
  evaluateEffectLayerIntensity,
  evaluateEffectLayerProp,
  generateSyntheticAudioFrame,
  type SyntheticAudioMode,
} from '../utils/animations';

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
  'VFX',
  'Audio',
  'Eigenes',
  'Kino',
  'Glow',
  'Glitch',
  'Retro',
  'Dynamik',
  'Farbe',
];

const POSITIONAL_TYPES = new Set<EffectLayerType>([
  'sun-flare',
  'god-rays',
  'lens-flare',
  'shockwave',
  'particles',
  'lightning',
  'audio-bars',
  'audio-ring',
  'audio-wave',
]);

const DUAL_COLOR_TYPES = new Set<EffectLayerType>([
  'sun-flare',
  'god-rays',
  'lens-flare',
  'shockwave',
  'particles',
  'lightning',
  'audio-bars',
  'audio-ring',
  'audio-wave',
]);

const SINGLE_COLOR_TYPES = new Set<EffectLayerType>(['glow', 'flash', 'tint', 'vignette']);

const COUNT_CONFIG: Partial<Record<EffectLayerType, { label: string; min: number; max: number }>> = {
  'sun-flare': { label: 'Korona-Strahlen', min: 6, max: 36 },
  'god-rays': { label: 'Lichtstrahlen', min: 4, max: 40 },
  'lens-flare': { label: 'Bokeh-Reflexe', min: 2, max: 16 },
  particles: { label: 'Partikel-Menge', min: 10, max: 160 },
  lightning: { label: 'Blitz-Bögen', min: 1, max: 14 },
  'audio-bars': { label: 'Equalizer-Balken', min: 10, max: 92 },
  'audio-ring': { label: 'Ring-Segmente', min: 16, max: 120 },
  'audio-wave': { label: 'Wellen-Auflösung', min: 24, max: 120 },
};

const ROTATABLE_TYPES = new Set<EffectLayerType>([
  'sun-flare',
  'god-rays',
  'lens-flare',
  'lightning',
  'audio-ring',
]);

const AUDIO_CAPABLE_TYPES = new Set<EffectLayerType>([
  'sun-flare',
  'god-rays',
  'lens-flare',
  'shockwave',
  'particles',
  'lightning',
  'audio-bars',
  'audio-ring',
  'audio-wave',
  'glow',
  'chromatic',
  'glitch',
  'shake',
  'pulse',
  'flash',
]);

type BackdropMode = 'dark' | 'studio' | 'image';
type BlockGroupFilter = 'Alle' | EffectLayerCatalogItem['group'];

const FX_PROP_META: Record<EffectLayerKeyframeProperty, { label: string; min: number; max: number; step: number; fmt: (v: number) => string }> = {
  intensity: { label: 'Intensität', min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  speed: { label: 'Tempo', min: 0.1, max: 4, step: 0.1, fmt: (v) => `${v.toFixed(1)}x` },
  posX: { label: 'Position X', min: 0, max: 100, step: 1, fmt: (v) => `${Math.round(v)}%` },
  posY: { label: 'Position Y', min: 0, max: 100, step: 1, fmt: (v) => `${Math.round(v)}%` },
  scale: { label: 'Skalierung', min: 0.25, max: 2.6, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
  rotation: { label: 'Rotation', min: -180, max: 180, step: 1, fmt: (v) => `${Math.round(v)}°` },
  count: { label: 'Menge', min: 1, max: 160, step: 1, fmt: (v) => `${Math.round(v)}` },
  audioSensitivity: { label: 'Bass-Reaktivität', min: 0.1, max: 2, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
};

const KfDiamondBtn: React.FC<{
  state: 'none' | 'between' | 'on';
  label: string;
  onClick: () => void;
}> = ({ state, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex h-4.5 w-4.5 items-center justify-center rounded transition-transform hover:scale-115 cursor-pointer"
    title={
      state === 'on'
        ? `Keyframe für ${label} hier entfernen`
        : state === 'between'
          ? `Keyframe für ${label} an aktueller Position hinzufügen`
          : `Keying für ${label} aktivieren & hier setzen`
    }
    aria-label={`Keyframe für ${label}`}
  >
    <Diamond
      className={`h-3 w-3 transition-colors ${
        state === 'on'
          ? 'fill-amber-300 text-amber-300 drop-shadow-[0_0_5px_rgba(251,191,36,0.9)]'
          : state === 'between'
            ? 'text-amber-300/80 hover:text-amber-200'
            : 'text-zinc-600 hover:text-zinc-300'
      }`}
    />
  </button>
);

const makeEmptyEffect = (): CustomEffectDef => ({
  id: `fx_user_${Date.now()}`,
  name: 'Mein VFX-Effekt',
  category: 'VFX',
  description: 'Eigener After-Effects-Effekt aus dem Effect Creator.',
  accentHex: '#ff7b00',
  isBuiltIn: false,
  layers: [
    {
      id: `lyr_${Date.now()}_1`,
      type: 'sun-flare',
      label: 'Knallende Sonne',
      enabled: true,
      intensity: 0.9,
      color: '#fff4c2',
      color2: '#ff5500',
      speed: 1.2,
      posX: 68,
      posY: 30,
      scale: 1.15,
      count: 14,
      blendMode: 'lighter',
      audioReactive: true,
      audioSensitivity: 0.9,
      keyframes: [],
    },
    {
      id: `lyr_${Date.now()}_2`,
      type: 'particles',
      label: 'Funken / Partikel',
      enabled: true,
      intensity: 0.72,
      color: '#ffd27d',
      color2: '#ff4d00',
      speed: 1.0,
      posX: 68,
      posY: 30,
      scale: 1.05,
      count: 48,
      blendMode: 'lighter',
      audioReactive: true,
      audioSensitivity: 0.6,
      keyframes: [],
    },
  ],
  createdAt: Date.now(),
});

function drawDarkVfxBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const g = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.hypot(w, h) * 0.65);
  g.addColorStop(0, '#131629');
  g.addColorStop(0.55, '#090a12');
  g.addColorStop(1, '#040407');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizon floor silhouette & subtle depth grid
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  const horizonY = h * 0.74;
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  ctx.lineTo(w, horizonY);
  ctx.stroke();

  for (let i = 1; i <= 5; i++) {
    const y = horizonY + ((h - horizonY) * i * i) / 25;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  const shift = (t * 24) % 80;
  for (let i = -8; i <= 8; i++) {
    ctx.beginPath();
    ctx.moveTo(w * 0.5 + i * 32, horizonY);
    ctx.lineTo(w * 0.5 + i * 145 + shift * 0.15, h);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStudioPreviewScene(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#13162b');
  g.addColorStop(0.5, '#3b1c40');
  g.addColorStop(1, '#0e2938');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const cx1 = w * (0.3 + Math.sin(t * 0.9) * 0.08);
  const cy1 = h * (0.42 + Math.cos(t * 0.7) * 0.08);
  const r1 = ctx.createRadialGradient(cx1, cy1, 0, cx1, cy1, w * 0.32);
  r1.addColorStop(0, 'rgba(244, 63, 94, 0.72)');
  r1.addColorStop(1, 'rgba(244, 63, 94, 0)');
  ctx.fillStyle = r1;
  ctx.fillRect(0, 0, w, h);

  const cx2 = w * (0.72 + Math.cos(t * 0.8) * 0.07);
  const cy2 = h * (0.58 + Math.sin(t * 0.6) * 0.07);
  const r2 = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, w * 0.3);
  r2.addColorStop(0, 'rgba(56, 189, 248, 0.64)');
  r2.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = r2;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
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

  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `800 ${Math.round(h * 0.13)}px Outfit, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VFX STUDIO', w / 2, h * 0.48);
  ctx.font = `600 ${Math.round(h * 0.042)}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fillText('LIVE ENGINE · AUDIO-REAKTIV', w / 2, h * 0.62);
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
  const [blockGroup, setBlockGroup] = useState<BlockGroupFilter>('Alle');
  const [beatMode, setBeatMode] = useState<SyntheticAudioMode>('edm');
  const [backdrop, setBackdrop] = useState<BackdropMode>('dark');
  const [showOriginGuide, setShowOriginGuide] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(performance.now());
  const progressRef = useRef<number>(0);
  const isDraggingOriginRef = useRef(false);

  const selectedLayer = useMemo(
    () => draft.layers.find((l) => l.id === selectedLayerId) ?? null,
    [draft.layers, selectedLayerId]
  );

  const selectedLayerRef = useRef<EffectLayer | null>(selectedLayer);
  selectedLayerRef.current = selectedLayer;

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
            const cycle = (elapsed % 4.0) / 4.0;
            progressRef.current = cycle;
            setProgressPct(Math.round(cycle * 100));
          }
          const tSec = isPlaying ? (now - startRef.current) / 1000 : progressRef.current * 4.0;
          ctx.clearRect(0, 0, w, h);

          const img = imgRef.current;
          if (backdrop === 'image' && img && img.naturalWidth > 0) {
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
          } else if (backdrop === 'studio') {
            drawStudioPreviewScene(ctx, w, h, tSec);
          } else {
            drawDarkVfxBackdrop(ctx, w, h, tSec);
          }

          const synthAudio = generateSyntheticAudioFrame(tSec, beatMode);
          applyCustomEffectsOverlay(ctx, w, h, draft.layers, progressRef.current, 1, tSec, synthAudio);

          // Optional draggable origin crosshair for selected positional layer
          const sel = selectedLayerRef.current;
          if (showOriginGuide && sel && sel.enabled && POSITIONAL_TYPES.has(sel.type)) {
            const ox = ((sel.posX ?? 50) / 100) * w;
            const oy = ((sel.posY ?? 50) / 100) * h;
            ctx.save();
            ctx.strokeStyle = 'rgba(255,255,255,0.75)';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(ox, oy, 12, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(ox - 18, oy);
            ctx.lineTo(ox - 6, oy);
            ctx.moveTo(ox + 6, oy);
            ctx.lineTo(ox + 18, oy);
            ctx.moveTo(ox, oy - 18);
            ctx.lineTo(ox, oy - 6);
            ctx.moveTo(ox, oy + 6);
            ctx.lineTo(ox, oy + 18);
            ctx.stroke();
            ctx.fillStyle = '#f43f5e';
            ctx.beginPath();
            ctx.arc(ox, oy, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [draft.layers, isPlaying, beatMode, backdrop, showOriginGuide]);

  const filteredEffects = useMemo(
    () => (filterCat === 'Alle' ? effects : effects.filter((e) => e.category === filterCat)),
    [effects, filterCat]
  );

  const filteredCatalog = useMemo(
    () => (blockGroup === 'Alle' ? EFFECT_LAYER_CATALOG : EFFECT_LAYER_CATALOG.filter((c) => c.group === blockGroup)),
    [blockGroup]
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
      color2: meta.defaultColor2,
      speed: meta.defaultSpeed ?? 1,
      posX: meta.defaultPosX,
      posY: meta.defaultPosY,
      scale: meta.defaultScale,
      count: meta.defaultCount,
      rotation: meta.defaultRotation,
      blendMode: meta.defaultBlendMode,
      audioReactive: meta.defaultAudioReactive,
      audioSensitivity: meta.defaultAudioSensitivity,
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

  const getLayerKfState = (
    layer: EffectLayer,
    prop: EffectLayerKeyframeProperty
  ): 'none' | 'between' | 'on' => {
    const kfs = (layer.keyframes || []).filter((k) => (k.property ?? 'intensity') === prop);
    if (kfs.length === 0) return 'none';
    return kfs.some((k) => Math.abs(k.timePct - progressPct) <= 2) ? 'on' : 'between';
  };

  const getLayerPropCurrent = (layer: EffectLayer, prop: EffectLayerKeyframeProperty): number => {
    const p01 = progressPct / 100;
    if (prop === 'intensity') {
      const kfs = (layer.keyframes || []).filter((k) => (k.property ?? 'intensity') === 'intensity');
      return kfs.length > 0 ? evaluateEffectLayerIntensity(layer, p01) : layer.intensity;
    }
    const fallback =
      prop === 'speed' ? layer.speed ?? 1
        : prop === 'posX' ? layer.posX ?? 50
          : prop === 'posY' ? layer.posY ?? 50
            : prop === 'scale' ? layer.scale ?? 1
              : prop === 'rotation' ? layer.rotation ?? 0
                : prop === 'count' ? layer.count ?? 16
                  : layer.audioSensitivity ?? 1;
    return evaluateEffectLayerProp(layer, prop, p01, fallback);
  };

  const toggleLayerPropKf = (layerId: string, prop: EffectLayerKeyframeProperty, rawValue: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId) return l;
        const propMatches = (k: EffectLayerKeyframe) => (k.property ?? 'intensity') === prop;
        const atNow = l.keyframes.find((k) => propMatches(k) && Math.abs(k.timePct - pct) <= 2);
        if (atNow) {
          return { ...l, keyframes: l.keyframes.filter((k) => k.id !== atNow.id) };
        }
        const storedVal =
          prop === 'intensity'
            ? l.intensity > 0.001
              ? Math.max(0, Math.min(1, rawValue / l.intensity))
              : 1
            : rawValue;
        const kf: EffectLayerKeyframe = {
          id: `ekf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timePct: pct,
          property: prop,
          value: Math.round(storedVal * 1000) / 1000,
          easing: 'ease-in-out',
        };
        return {
          ...l,
          keyframes: [...l.keyframes, kf].sort((a, b) => a.timePct - b.timePct),
        };
      }),
    }));
  };

  const updateLayerPropWithKf = (layerId: string, prop: EffectLayerKeyframeProperty, val: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId) return l;
        const propMatches = (k: EffectLayerKeyframe) => (k.property ?? 'intensity') === prop;
        const hasPropKfs = l.keyframes.some(propMatches);
        if (!hasPropKfs) {
          return { ...l, [prop]: val };
        }
        // When keying is active on this property, auto-update/insert keyframe at current %
        const storedVal =
          prop === 'intensity'
            ? l.intensity > 0.001
              ? Math.max(0, Math.min(1, val / l.intensity))
              : 1
            : val;
        const existingIdx = l.keyframes.findIndex((k) => propMatches(k) && Math.abs(k.timePct - pct) <= 2);
        let nextKfs: EffectLayerKeyframe[];
        if (existingIdx >= 0) {
          nextKfs = l.keyframes.map((k, i) =>
            i === existingIdx ? { ...k, value: Math.round(storedVal * 1000) / 1000 } : k
          );
        } else {
          nextKfs = [
            ...l.keyframes,
            {
              id: `ekf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              timePct: pct,
              property: prop,
              value: Math.round(storedVal * 1000) / 1000,
              easing: 'ease-in-out' as KeyframeEasing,
            },
          ].sort((a, b) => a.timePct - b.timePct);
        }
        return prop === 'intensity' ? { ...l, keyframes: nextKfs } : { ...l, [prop]: val, keyframes: nextKfs };
      }),
    }));
  };

  const addKeyframeToLayer = (layerId: string) => {
    const pct = Math.max(0, Math.min(100, Math.round(progressRef.current * 100)));
    setDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId) return l;
        const existing = l.keyframes.filter(
          (k) => !((k.property ?? 'intensity') === 'intensity' && Math.abs(k.timePct - pct) <= 2)
        );
        const kf: EffectLayerKeyframe = {
          id: `ekf_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          timePct: pct,
          property: 'intensity',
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

  const updateOriginFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const sel = selectedLayerRef.current;
    const canvas = canvasRef.current;
    if (!sel || !canvas || !POSITIONAL_TYPES.has(sel.type)) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const ny = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    updateLayer(sel.id, { posX: nx, posY: ny });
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

  const countMeta = selectedLayer ? COUNT_CONFIG[selectedLayer.type] : undefined;
  const isPositional = Boolean(selectedLayer && POSITIONAL_TYPES.has(selectedLayer.type));
  const isDualColor = Boolean(selectedLayer && DUAL_COLOR_TYPES.has(selectedLayer.type));
  const isSingleColor = Boolean(selectedLayer && SINGLE_COLOR_TYPES.has(selectedLayer.type));
  const isRotatable = Boolean(selectedLayer && ROTATABLE_TYPES.has(selectedLayer.type));
  const isAudioCapable = Boolean(selectedLayer && AUDIO_CAPABLE_TYPES.has(selectedLayer.type));

  return (
    <div className="flex min-h-0 flex-1 gap-2.5 overflow-hidden">
      {/* Left column: Preset Library + Building Blocks */}
      <aside className="studio-panel flex w-72 shrink-0 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-white/[0.06] px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 qc-accent-text" />
            <span className="text-xs font-bold text-zinc-100" style={{ fontFamily: 'var(--font-display)' }}>
              VFX & Effekte ({effects.length})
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

        {/* Modular Building Blocks Palette (Grouped: VFX & Licht, Audio, Filter) */}
        <div className="border-t border-white/[0.08] p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
              Bausteine hinzufügen
            </span>
          </div>
          <div className="mb-1.5 flex gap-1">
            {(['Alle', 'VFX & Licht', 'Audio', 'Filter'] as BlockGroupFilter[]).map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setBlockGroup(grp)}
                className={`rounded-md px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer ${
                  blockGroup === grp
                    ? 'bg-[var(--qc-accent-soft)] text-zinc-100 ring-1 ring-[var(--qc-accent-ring)]'
                    : 'text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200'
                }`}
              >
                {grp}
              </button>
            ))}
          </div>
          <div className="grid max-h-44 grid-cols-2 gap-1 overflow-y-auto pr-0.5">
            {filteredCatalog.map((item) => (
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
                  const toApply = { ...draft, id: draft.id };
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
        <div className="studio-panel relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#07070c] p-4">
          {/* Top-right Preview Controls: Backdrop & Position Crosshair */}
          <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5 rounded-xl bg-black/70 px-2 py-1 backdrop-blur-md">
            <div className="flex items-center gap-0.5">
              {(
                [
                  ['dark', 'Dunkel'],
                  ['studio', 'Studio'],
                  ...(previewImageUrl ? [['image', 'Clip']] : []),
                ] as Array<[BackdropMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setBackdrop(mode)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                    backdrop === mode ? 'studio-btn-active' : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {isPositional && (
              <button
                type="button"
                onClick={() => setShowOriginGuide((s) => !s)}
                className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                  showOriginGuide ? 'studio-btn-active' : 'text-zinc-400 hover:text-zinc-100'
                }`}
                title="Positionspunkt direkt im Bild verschieben"
              >
                <Crosshair className="h-3 w-3" />
                Anker
              </button>
            )}
          </div>

          <canvas
            ref={canvasRef}
            width={768}
            height={432}
            onPointerDown={(e) => {
              if (!isPositional) return;
              isDraggingOriginRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateOriginFromPointer(e);
            }}
            onPointerMove={(e) => {
              if (!isDraggingOriginRef.current) return;
              updateOriginFromPointer(e);
            }}
            onPointerUp={(e) => {
              if (isDraggingOriginRef.current) {
                isDraggingOriginRef.current = false;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }
            }}
            onPointerCancel={() => {
              isDraggingOriginRef.current = false;
            }}
            className={`max-h-full max-w-full rounded-sm bg-black shadow-[0_18px_46px_rgba(0,0,0,0.68)] ${
              isPositional ? 'cursor-crosshair' : ''
            }`}
          />

          {/* Bottom Floating Transport + Audio Beat Simulator */}
          <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded-xl bg-black/80 px-3 py-1.5 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                startRef.current = performance.now() - progressRef.current * 4000;
                setIsPlaying((p) => !p);
              }}
              className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg cursor-pointer"
              title={isPlaying ? 'Pause' : 'Abspielen'}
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
              className="studio-range w-40"
            />
            <span className="w-9 text-right font-mono text-[10px] tabular-nums text-zinc-300">
              {progressPct}%
            </span>
            <div className="h-4 w-px bg-white/15" />
            <div className="flex items-center gap-1" title="Beat-Simulator für Audio-Visualizer & audio-reaktive VFX">
              <Music className="h-3 w-3 qc-accent-text shrink-0" />
              <select
                value={beatMode}
                onChange={(e) => setBeatMode(e.target.value as SyntheticAudioMode)}
                className="rounded-md bg-white/[0.08] px-1.5 py-1 text-[10px] font-semibold text-zinc-200 outline-none cursor-pointer"
              >
                <option value="edm" className="bg-[#12121a]">Beat: EDM 128</option>
                <option value="cinematic" className="bg-[#12121a]">Beat: Episch</option>
                <option value="ambient" className="bg-[#12121a]">Beat: Ruhig</option>
                <option value="off" className="bg-[#12121a]">Beat: Aus</option>
              </select>
            </div>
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
                Links einen VFX- oder Effekt-Baustein hinzufügen.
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
                    <span className="w-32 truncate text-[11px] font-semibold text-zinc-100 flex items-center gap-1">
                      <span className="truncate">{layer.label}</span>
                      {layer.audioReactive && (
                        <span title="Audio-reaktiv" className="inline-flex shrink-0">
                          <Activity className="h-2.5 w-2.5 text-cyan-400" />
                        </span>
                      )}
                    </span>
                    <div className="relative h-6 flex-1 rounded bg-black/45">
                      <div
                        className="pointer-events-none absolute inset-y-0 w-[1.5px] bg-white/60"
                        style={{ left: `${progressPct}%` }}
                      />
                      <div
                        className="absolute inset-y-1 left-0 rounded-sm opacity-45"
                        style={{
                          width: '100%',
                          background: layer.enabled
                            ? layer.color2
                              ? `linear-gradient(90deg, ${layer.color || draft.accentHex}, ${layer.color2})`
                              : layer.color || draft.accentHex
                            : '#52525b',
                        }}
                      />
                      {layer.keyframes.map((kf) => {
                        const pKey = kf.property ?? 'intensity';
                        const isInt = pKey === 'intensity';
                        return (
                          <button
                            key={kf.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsPlaying(false);
                              setSelectedLayerId(layer.id);
                              progressRef.current = kf.timePct / 100;
                              setProgressPct(kf.timePct);
                            }}
                            className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[2px] border border-white/80 shadow cursor-pointer ${
                              isInt ? 'bg-amber-400' : 'bg-cyan-400'
                            }`}
                            style={{ left: `${kf.timePct}%` }}
                            title={`${FX_PROP_META[pKey].label} · ${kf.timePct}% · ${FX_PROP_META[pKey].fmt(kf.value)} (${kf.easing})`}
                          />
                        );
                      })}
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
      <aside className="studio-panel flex w-76 shrink-0 flex-col overflow-hidden">
        <div
          className="border-b border-white/[0.06] px-3.5 py-2.5 text-xs font-bold text-zinc-100"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Baustein-Einstellungen
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
          {!selectedLayer ? (
            <div className="text-xs text-zinc-500">
              Wähle unten einen Baustein aus, um Position, Farben, Audio-Reaktivität und Keyframes anzupassen.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-xs font-bold text-zinc-100">{selectedLayer.label}</div>
                  <div className="text-[10px] text-zinc-500 font-mono">{selectedLayer.type}</div>
                </div>
                {isPositional && (
                  <button
                    type="button"
                    onClick={() => updateLayer(selectedLayer.id, { posX: 50, posY: 50 })}
                    className="studio-btn rounded-md px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer"
                    title="Ankerpunkt zentrieren"
                  >
                    Zentrieren
                  </button>
                )}
              </div>

              {/* Intensity */}
              {(() => {
                const kfState = getLayerKfState(selectedLayer, 'intensity');
                const val = getLayerPropCurrent(selectedLayer, 'intensity');
                return (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : 'text-zinc-400'}>
                        Intensität
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono tabular-nums text-zinc-200">{Math.round(val * 100)}%</span>
                        <KfDiamondBtn
                          state={kfState}
                          label="Intensität"
                          onClick={() => toggleLayerPropKf(selectedLayer.id, 'intensity', val)}
                        />
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={val}
                      onChange={(e) => updateLayerPropWithKf(selectedLayer.id, 'intensity', Number(e.target.value))}
                      className="studio-range w-full"
                    />
                  </div>
                );
              })()}

              {/* Speed */}
              {(() => {
                const kfState = getLayerKfState(selectedLayer, 'speed');
                const val = getLayerPropCurrent(selectedLayer, 'speed');
                return (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : 'text-zinc-400'}>
                        Animations-Tempo
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono tabular-nums text-zinc-200">{val.toFixed(1)}x</span>
                        <KfDiamondBtn
                          state={kfState}
                          label="Animations-Tempo"
                          onClick={() => toggleLayerPropKf(selectedLayer.id, 'speed', val)}
                        />
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={4}
                      step={0.1}
                      value={val}
                      onChange={(e) => updateLayerPropWithKf(selectedLayer.id, 'speed', Number(e.target.value))}
                      className="studio-range w-full"
                    />
                  </div>
                );
              })()}

              {/* Position X/Y + Scale for Procedural VFX & Visualizers */}
              {isPositional && (
                <div className="studio-well rounded-xl p-2.5 space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-300">
                    <span>Position & Größe</span>
                    <span className="text-[9px] text-zinc-500">Im Bild ziehbar</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(['posX', 'posY'] as const).map((prop) => {
                      const kfState = getLayerKfState(selectedLayer, prop);
                      const val = getLayerPropCurrent(selectedLayer, prop);
                      return (
                        <div key={prop} className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : ''}>
                              {prop === 'posX' ? 'X' : 'Y'}
                            </span>
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-zinc-200">{Math.round(val)}%</span>
                              <KfDiamondBtn
                                state={kfState}
                                label={prop === 'posX' ? 'Position X' : 'Position Y'}
                                onClick={() => toggleLayerPropKf(selectedLayer.id, prop, val)}
                              />
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={val}
                            onChange={(e) => updateLayerPropWithKf(selectedLayer.id, prop, Number(e.target.value))}
                            className="studio-range w-full"
                          />
                        </div>
                      );
                    })}
                  </div>
                  {(() => {
                    const kfState = getLayerKfState(selectedLayer, 'scale');
                    const val = getLayerPropCurrent(selectedLayer, 'scale');
                    return (
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10px] text-zinc-400">
                          <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : ''}>Skalierung</span>
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-zinc-200">{Math.round(val * 100)}%</span>
                            <KfDiamondBtn
                              state={kfState}
                              label="Skalierung"
                              onClick={() => toggleLayerPropKf(selectedLayer.id, 'scale', val)}
                            />
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0.25}
                          max={2.6}
                          step={0.05}
                          value={val}
                          onChange={(e) => updateLayerPropWithKf(selectedLayer.id, 'scale', Number(e.target.value))}
                          className="studio-range w-full"
                        />
                      </div>
                    );
                  })()}
                  {isRotatable &&
                    (() => {
                      const kfState = getLayerKfState(selectedLayer, 'rotation');
                      const val = getLayerPropCurrent(selectedLayer, 'rotation');
                      return (
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : ''}>Rotation</span>
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-zinc-200">{Math.round(val)}°</span>
                              <KfDiamondBtn
                                state={kfState}
                                label="Rotation"
                                onClick={() => toggleLayerPropKf(selectedLayer.id, 'rotation', val)}
                              />
                            </div>
                          </div>
                          <input
                            type="range"
                            min={-180}
                            max={180}
                            step={1}
                            value={val}
                            onChange={(e) => updateLayerPropWithKf(selectedLayer.id, 'rotation', Number(e.target.value))}
                            className="studio-range w-full"
                          />
                        </div>
                      );
                    })()}
                </div>
              )}

              {/* Density / Count */}
              {countMeta &&
                (() => {
                  const kfState = getLayerKfState(selectedLayer, 'count');
                  const val = getLayerPropCurrent(selectedLayer, 'count');
                  return (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : 'text-zinc-400'}>
                          {countMeta.label}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono tabular-nums text-zinc-200">{Math.round(val)}</span>
                          <KfDiamondBtn
                            state={kfState}
                            label={countMeta.label}
                            onClick={() => toggleLayerPropKf(selectedLayer.id, 'count', val)}
                          />
                        </div>
                      </div>
                      <input
                        type="range"
                        min={countMeta.min}
                        max={countMeta.max}
                        step={1}
                        value={val}
                        onChange={(e) => updateLayerPropWithKf(selectedLayer.id, 'count', Number(e.target.value))}
                        className="studio-range w-full"
                      />
                    </div>
                  );
                })()}

              {/* Dual or Single Colors */}
              {isDualColor && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="studio-well flex items-center justify-between rounded-lg px-2 py-1.5">
                    <span className="text-[10px] text-zinc-400">Kern / 1</span>
                    <input
                      type="color"
                      value={selectedLayer.color || '#ffffff'}
                      onChange={(e) => updateLayer(selectedLayer.id, { color: e.target.value })}
                      className="h-6 w-8 cursor-pointer rounded bg-transparent"
                    />
                  </div>
                  <div className="studio-well flex items-center justify-between rounded-lg px-2 py-1.5">
                    <span className="text-[10px] text-zinc-400">Glow / 2</span>
                    <input
                      type="color"
                      value={selectedLayer.color2 || '#ff5500'}
                      onChange={(e) => updateLayer(selectedLayer.id, { color2: e.target.value })}
                      className="h-6 w-8 cursor-pointer rounded bg-transparent"
                    />
                  </div>
                </div>
              )}

              {isSingleColor && (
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

              {/* Blend Mode */}
              {isPositional && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">Mischmodus</span>
                  <select
                    value={selectedLayer.blendMode ?? 'lighter'}
                    onChange={(e) => updateLayer(selectedLayer.id, { blendMode: e.target.value as EffectBlendMode })}
                    className="studio-btn rounded-lg px-2 py-1 text-[10px] font-medium outline-none cursor-pointer"
                  >
                    <option value="lighter" className="bg-[var(--qc-popover-bg)]">Additiv (Glow)</option>
                    <option value="screen" className="bg-[var(--qc-popover-bg)]">Negativ mult. (Screen)</option>
                    <option value="overlay" className="bg-[var(--qc-popover-bg)]">Ineinanderkopieren</option>
                    <option value="normal" className="bg-[var(--qc-popover-bg)]">Normal</option>
                  </select>
                </div>
              )}

              {/* Audio Reactivity Controls */}
              {isAudioCapable && (
                <div className="studio-well rounded-xl p-2.5 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                      <Activity className="h-3.5 w-3.5 text-cyan-400" />
                      Audio-Reaktiv (Beat-Sync)
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedLayer.audioReactive)}
                      onChange={(e) => updateLayer(selectedLayer.id, { audioReactive: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[var(--qc-accent)] cursor-pointer"
                    />
                  </label>
                  {selectedLayer.audioReactive &&
                    (() => {
                      const kfState = getLayerKfState(selectedLayer, 'audioSensitivity');
                      const val = getLayerPropCurrent(selectedLayer, 'audioSensitivity');
                      return (
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between text-[10px] text-zinc-400">
                            <span className={kfState !== 'none' ? 'text-amber-100 font-medium' : ''}>
                              Bass-Reaktivität
                            </span>
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-zinc-200">{Math.round(val * 100)}%</span>
                              <KfDiamondBtn
                                state={kfState}
                                label="Bass-Reaktivität"
                                onClick={() => toggleLayerPropKf(selectedLayer.id, 'audioSensitivity', val)}
                              />
                            </div>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={2}
                            step={0.05}
                            value={val}
                            onChange={(e) =>
                              updateLayerPropWithKf(selectedLayer.id, 'audioSensitivity', Number(e.target.value))
                            }
                            className="studio-range w-full"
                          />
                        </div>
                      );
                    })()}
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
                    {selectedLayer.keyframes.map((kf) => {
                      const pKey = kf.property ?? 'intensity';
                      const meta = FX_PROP_META[pKey];
                      return (
                        <div key={kf.id} className="studio-well rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center justify-between text-[10px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setIsPlaying(false);
                                  progressRef.current = kf.timePct / 100;
                                  setProgressPct(kf.timePct);
                                }}
                                className="font-mono text-amber-300 hover:underline cursor-pointer"
                              >
                                {kf.timePct}%
                              </button>
                              <span
                                className={`truncate rounded px-1 py-0.5 text-[8.5px] font-semibold ${
                                  pKey === 'intensity'
                                    ? 'bg-amber-400/15 text-amber-200'
                                    : 'bg-cyan-400/15 text-cyan-200'
                                }`}
                              >
                                {meta.label}
                              </span>
                            </div>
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
                            <span className="w-10">Zeit</span>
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
                            <span className="w-10 font-mono tabular-nums">{meta.fmt(kf.value)}</span>
                            <input
                              type="range"
                              min={meta.min}
                              max={meta.max}
                              step={meta.step}
                              value={Math.max(meta.min, Math.min(meta.max, kf.value))}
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
                      );
                    })}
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
