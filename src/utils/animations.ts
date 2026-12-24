import type {
  ClipAnimationType,
  ClipKeyframe,
  CropZoomRect,
  CropZoomSettings,
  CustomTransitionDef,
  EffectLayer,
  EffectLayerKeyframeProperty,
  KeyframeEasing,
  KeyframeProperty,
  PopupItem,
  TransitionKeyframeProperty,
  TransitionType,
  VideoClip,
  VolumeKeyframe,
} from '../types';

export interface AnimTransform {
  offsetX: number; // fraction of canvas width
  offsetY: number; // fraction of canvas height
  scale: number;
  scaleX: number;
  rotationDeg: number;
  opacity: number;
}

const IDENTITY_TRANSFORM: AnimTransform = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  scaleX: 1,
  rotationDeg: 0,
  opacity: 1,
};

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutElastic(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const c4 = (2 * Math.PI) / 3;
  return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
}

function evalSingleAnim(type: ClipAnimationType, p: number): AnimTransform {
  if (type === 'none' || p >= 1) return IDENTITY_TRANSFORM;
  const cp = Math.max(0, Math.min(1, p));
  const e = easeOutCubic(cp);
  const inv = 1 - e;

  switch (type) {
    case 'fly-left':
      return { offsetX: -1.1 * inv, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: 0, opacity: 1 };
    case 'fly-right':
      return { offsetX: 1.1 * inv, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: 0, opacity: 1 };
    case 'fly-top':
      return { offsetX: 0, offsetY: -1.1 * inv, scale: 1, scaleX: 1, rotationDeg: 0, opacity: 1 };
    case 'fly-bottom':
      return { offsetX: 0, offsetY: 1.1 * inv, scale: 1, scaleX: 1, rotationDeg: 0, opacity: 1 };
    case 'slide-fade-left':
      return { offsetX: -0.22 * inv, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'slide-fade-right':
      return { offsetX: 0.22 * inv, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'slide-fade-up':
      return { offsetX: 0, offsetY: 0.2 * inv, scale: 1, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'slide-fade-down':
      return { offsetX: 0, offsetY: -0.2 * inv, scale: 1, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'fade':
      return { offsetX: 0, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'pop-bounce': {
      const b = easeOutBack(cp);
      return { offsetX: 0, offsetY: 0, scale: 0.25 + 0.75 * b, scaleX: 1, rotationDeg: 0, opacity: Math.min(1, cp * 3) };
    }
    case 'zoom-in':
      return { offsetX: 0, offsetY: 0, scale: 0.55 + 0.45 * e, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'zoom-out':
      return { offsetX: 0, offsetY: 0, scale: 1.45 - 0.45 * e, scaleX: 1, rotationDeg: 0, opacity: e };
    case 'drop-in':
      return { offsetX: 0, offsetY: -0.45 * inv, scale: 1.15 - 0.15 * e, scaleX: 1, rotationDeg: 0, opacity: Math.min(1, cp * 2.5) };
    case 'spin-in':
      return { offsetX: 0, offsetY: 0, scale: 0.35 + 0.65 * e, scaleX: 1, rotationDeg: -140 * inv, opacity: e };
    case 'swing-in': {
      const swing = Math.sin(cp * Math.PI * 3) * (1 - cp) * 18;
      return { offsetX: 0, offsetY: -0.1 * inv, scale: 0.9 + 0.1 * e, scaleX: 1, rotationDeg: swing, opacity: Math.min(1, cp * 2.5) };
    }
    case 'elastic-in': {
      const el = easeOutElastic(cp);
      return { offsetX: 0, offsetY: 0, scale: 0.3 + 0.7 * el, scaleX: 1, rotationDeg: 0, opacity: Math.min(1, cp * 4) };
    }
    case 'shake-in': {
      const sh = Math.sin(cp * Math.PI * 6) * (1 - cp) * 0.04;
      return { offsetX: sh, offsetY: 0, scale: 1, scaleX: 1, rotationDeg: sh * 90, opacity: Math.min(1, cp * 3) };
    }
    case 'flip-h-in':
      return { offsetX: 0, offsetY: 0, scale: 1, scaleX: Math.max(0.05, e), rotationDeg: 0, opacity: e };
    case 'tilt-in':
      return { offsetX: -0.12 * inv, offsetY: 0.12 * inv, scale: 0.85 + 0.15 * e, scaleX: 1, rotationDeg: -14 * inv, opacity: e };
    default:
      return IDENTITY_TRANSFORM;
  }
}

export function computeClipAnimTransform(clip: VideoClip, localTime: number, clipDuration: number): AnimTransform {
  const dur = Math.max(0.15, Math.min(2.0, clip.animDuration || 0.4));
  const safeDur = Math.min(dur, clipDuration * 0.45);
  if (safeDur <= 0.02) return IDENTITY_TRANSFORM;

  let res = IDENTITY_TRANSFORM;
  if (clip.animIn !== 'none' && localTime < safeDur) {
    res = evalSingleAnim(clip.animIn, localTime / safeDur);
  }
  if (clip.animOut !== 'none' && localTime > clipDuration - safeDur) {
    const outProgress = (clipDuration - localTime) / safeDur;
    const outT = evalSingleAnim(clip.animOut, outProgress);
    res = {
      offsetX: res.offsetX + outT.offsetX,
      offsetY: res.offsetY + outT.offsetY,
      scale: res.scale * outT.scale,
      scaleX: res.scaleX * outT.scaleX,
      rotationDeg: res.rotationDeg + outT.rotationDeg,
      opacity: res.opacity * outT.opacity,
    };
  }
  return res;
}

export function buildCssFilter(
  clip: VideoClip,
  overrides?: Partial<Pick<VideoClip, 'brightness' | 'contrast' | 'saturation' | 'blur'>>
): string {
  const parts: string[] = [];
  const brightness = 1 + ((overrides?.brightness ?? clip.brightness) || 0);
  const contrast = overrides?.contrast ?? clip.contrast ?? 1;
  const saturation = overrides?.saturation ?? clip.saturation ?? 1;
  const sepia = Math.max(0, Math.min(1, clip.sepia ?? (clip.colorPreset === 'vintage' ? 0.38 : 0)));
  const hue = Number.isFinite(clip.hue) ? (clip.hue ?? 0) : 0;
  const blur = Math.max(0, Math.min(20, overrides?.blur ?? clip.blur ?? 0));

  if (Math.abs(brightness - 1) > 0.005) parts.push(`brightness(${brightness.toFixed(3)})`);
  if (Math.abs(contrast - 1) > 0.005) parts.push(`contrast(${contrast.toFixed(3)})`);
  if (Math.abs(saturation - 1) > 0.005) parts.push(`saturate(${saturation.toFixed(3)})`);
  if (sepia > 0.01) parts.push(`sepia(${sepia.toFixed(3)})`);
  if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${hue.toFixed(1)}deg)`);
  if (blur > 0.1) parts.push(`blur(${blur.toFixed(1)}px)`);
  if (clip.invert) parts.push('invert(1)');

  return parts.length > 0 ? parts.join(' ') : 'none';
}

function applyKfEasing(t: number, easing: KeyframeEasing): number {
  const c = Math.max(0, Math.min(1, t));
  if (easing === 'ease-in') return c * c * c;
  if (easing === 'ease-out') return 1 - Math.pow(1 - c, 3);
  if (easing === 'ease-in-out') return 0.5 - 0.5 * Math.cos(c * Math.PI);
  return c;
}

export const KF_TIME_EPS = 0.08;

export interface EvaluatedKeyframes {
  xPct: number;
  yPct: number;
  scale: number;
  rotation: number;
  opacity: number;
  brightness: number;
  contrast: number;
  saturation: number;
  vignette: number;
  blur: number;
}

export const ALL_KF_PROPS: KeyframeProperty[] = [
  'xPct',
  'yPct',
  'scale',
  'rotation',
  'opacity',
  'brightness',
  'contrast',
  'saturation',
  'vignette',
  'blur',
];

export const TRANSFORM_KF_PROPS: KeyframeProperty[] = [
  'xPct',
  'yPct',
  'scale',
  'rotation',
  'opacity',
];

export const COLOR_KF_PROPS: KeyframeProperty[] = [
  'brightness',
  'contrast',
  'saturation',
  'vignette',
  'blur',
];

export function evaluateClipKeyframes(
  clip: VideoClip,
  localTime: number
): EvaluatedKeyframes {
  const base: EvaluatedKeyframes = {
    xPct: clip.xPct,
    yPct: clip.yPct,
    scale: clip.scale,
    rotation: clip.rotation,
    opacity: clip.opacity ?? 1,
    brightness: clip.brightness ?? 0,
    contrast: clip.contrast ?? 1,
    saturation: clip.saturation ?? 1,
    vignette: clip.vignette ?? 0,
    blur: clip.blur ?? 0,
  };
  const kfs = clip.keyframes;
  if (!kfs || kfs.length === 0) return base;

  for (const prop of ALL_KF_PROPS) {
    const list = kfs.filter((k) => k.property === prop).sort((a, b) => a.time - b.time);
    if (list.length === 0) continue;
    if (localTime <= list[0].time) {
      base[prop] = list[0].value;
      continue;
    }
    if (localTime >= list[list.length - 1].time) {
      base[prop] = list[list.length - 1].value;
      continue;
    }
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i];
      const b = list[i + 1];
      if (localTime >= a.time && localTime <= b.time) {
        const span = Math.max(0.001, b.time - a.time);
        const t = applyKfEasing((localTime - a.time) / span, b.easing || 'ease-in-out');
        base[prop] = a.value + (b.value - a.value) * t;
        break;
      }
    }
  }
  return base;
}

export type KeyframeDiamondState = 'none' | 'on' | 'between';

export function getKeyframeState(
  clip: VideoClip,
  localTime: number,
  prop: KeyframeProperty
): KeyframeDiamondState {
  const list = (clip.keyframes ?? []).filter((k) => k.property === prop);
  if (list.length === 0) return 'none';
  if (list.some((k) => Math.abs(k.time - localTime) <= KF_TIME_EPS)) return 'on';
  return 'between';
}

export function getKeyframeTimes(clip: VideoClip, props?: KeyframeProperty[]): number[] {
  const kfs = clip.keyframes ?? [];
  const filtered = props ? kfs.filter((k) => props.includes(k.property)) : kfs;
  const sorted = filtered.map((k) => k.time).sort((a, b) => a - b);
  const unique: number[] = [];
  for (const t of sorted) {
    if (unique.length === 0 || Math.abs(t - unique[unique.length - 1]) > KF_TIME_EPS) {
      unique.push(t);
    }
  }
  return unique;
}

export function upsertKeyframeList(
  existing: ClipKeyframe[],
  time: number,
  property: KeyframeProperty,
  value: number,
  easing: KeyframeEasing = 'ease-in-out'
): ClipKeyframe[] {
  const roundedT = Math.round(Math.max(0, time) * 100) / 100;
  const idx = existing.findIndex(
    (k) => k.property === property && Math.abs(k.time - roundedT) <= KF_TIME_EPS
  );
  let next: ClipKeyframe[];
  if (idx >= 0) {
    next = existing.map((k, i) => (i === idx ? { ...k, time: roundedT, value, easing } : k));
  } else {
    next = [
      ...existing,
      {
        id: `kf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        time: roundedT,
        property,
        value,
        easing,
      },
    ];
  }
  next.sort((a, b) => a.time - b.time);
  return next;
}

export function toggleKeyframeList(
  existing: ClipKeyframe[],
  time: number,
  property: KeyframeProperty,
  value: number,
  easing: KeyframeEasing = 'ease-in-out'
): ClipKeyframe[] {
  const hasOn = existing.some(
    (k) => k.property === property && Math.abs(k.time - time) <= KF_TIME_EPS
  );
  if (hasOn) {
    return existing.filter(
      (k) => !(k.property === property && Math.abs(k.time - time) <= KF_TIME_EPS)
    );
  }
  return upsertKeyframeList(existing, time, property, value, easing);
}

/**
 * Filmora-style auto-keyframe patch builder:
 * If a property in `values` already has keyframes on `clip`, moving the slider or
 * dragging on the canvas updates/adds a keyframe at `localTime` instead of overwriting
 * the clip's static base value.
 */
export function buildAutoKeyframePatch(
  clip: VideoClip,
  localTime: number,
  values: Partial<Record<KeyframeProperty, number>>,
  easing: KeyframeEasing = 'ease-in-out'
): Partial<VideoClip> {
  const kfs = clip.keyframes ?? [];
  const patch: Partial<VideoClip> = {};
  let nextKfs = kfs;
  let kfsChanged = false;

  for (const [rawKey, val] of Object.entries(values)) {
    if (val === undefined) continue;
    const prop = rawKey as KeyframeProperty;
    const isAnimated = kfs.some((k) => k.property === prop);
    if (isAnimated) {
      nextKfs = upsertKeyframeList(nextKfs, localTime, prop, val, easing);
      kfsChanged = true;
    } else {
      (patch as Record<string, number>)[prop] = val;
    }
  }

  if (kfsChanged) {
    patch.keyframes = nextKfs;
  }
  return patch;
}

export function renderTransitionFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  type: TransitionType,
  rawProgress: number,
  drawFrom: (c: CanvasRenderingContext2D) => void,
  drawTo: (c: CanvasRenderingContext2D) => void
): void {
  const p = Math.max(0, Math.min(1, rawProgress));
  // Silky quintic/sine easing for smoother filmic transitions
  const ease = p < 0.5
    ? 4 * p * p * p
    : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const smoothSine = 0.5 - 0.5 * Math.cos(p * Math.PI);

  if (type === 'none') {
    drawTo(ctx);
    return;
  }

  switch (type) {
    case 'fade':
    case 'dissolve':
    case 'hlwind':
    case 'hrwind': {
      ctx.save();
      ctx.globalAlpha = 1 - smoothSine * 0.15;
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = smoothSine;
      if (type === 'hlwind') ctx.translate((1 - ease) * w * 0.06, 0);
      if (type === 'hrwind') ctx.translate(-(1 - ease) * w * 0.06, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'distance': {
      ctx.save();
      ctx.globalAlpha = 1 - smoothSine;
      ctx.translate(w / 2, h / 2);
      const sFrom = 1 - ease * 0.2;
      ctx.scale(sFrom, sFrom);
      ctx.translate(-w / 2, -h / 2);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = smoothSine;
      ctx.translate(w / 2, h / 2);
      const sTo = 1.2 - ease * 0.2;
      ctx.scale(sTo, sTo);
      ctx.translate(-w / 2, -h / 2);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'fadeblack': {
      if (p < 0.5) {
        const k = Math.sin(p * Math.PI);
        drawFrom(ctx);
        ctx.fillStyle = `rgba(0,0,0,${k.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        const k = Math.sin(p * Math.PI);
        drawTo(ctx);
        ctx.fillStyle = `rgba(0,0,0,${k.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'fadewhite': {
      const k = Math.sin(p * Math.PI);
      if (p < 0.5) {
        drawFrom(ctx);
        ctx.fillStyle = `rgba(255,255,255,${k.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      } else {
        drawTo(ctx);
        ctx.fillStyle = `rgba(255,255,255,${k.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }
    case 'hblur': {
      const blurPx = Math.sin(p * Math.PI) * 18;
      ctx.save();
      ctx.filter = blurPx > 0.4 ? `blur(${blurPx.toFixed(1)}px)` : 'none';
      ctx.globalAlpha = 1;
      drawFrom(ctx);
      ctx.globalAlpha = smoothSine;
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'fadegrays': {
      const gray = Math.sin(p * Math.PI) * 100;
      ctx.save();
      ctx.filter = `grayscale(${gray.toFixed(0)}%)`;
      drawFrom(ctx);
      ctx.globalAlpha = smoothSine;
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'slideleft':
    case 'smoothleft': {
      const t = ease;
      ctx.save();
      ctx.translate(-t * w, 0);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate((1 - t) * w, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'slideright':
    case 'smoothright': {
      const t = type === 'smoothright' ? ease : p;
      ctx.save();
      ctx.translate(t * w, 0);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate(-(1 - t) * w, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'slideup':
    case 'smoothup': {
      const t = type === 'smoothup' ? ease : p;
      ctx.save();
      ctx.translate(0, -t * h);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate(0, (1 - t) * h);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'slidedown':
    case 'smoothdown': {
      const t = type === 'smoothdown' ? ease : p;
      ctx.save();
      ctx.translate(0, t * h);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate(0, -(1 - t) * h);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'coverleft': {
      drawFrom(ctx);
      ctx.save();
      ctx.translate((1 - ease) * w, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'coverright': {
      drawFrom(ctx);
      ctx.save();
      ctx.translate(-(1 - ease) * w, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'revealleft': {
      drawTo(ctx);
      ctx.save();
      ctx.translate(-ease * w, 0);
      drawFrom(ctx);
      ctx.restore();
      break;
    }
    case 'wipeleft': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * (1 - p), 0, w * p, h);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wiperight': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * p, h);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipeup': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, h * (1 - p), w, h * p);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipedown': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h * p);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipetl': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * ease, h * ease);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipetr': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * (1 - ease), 0, w * ease, h * ease);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipebl': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, h * (1 - ease), w * ease, h * ease);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'wipebr': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * (1 - ease), h * (1 - ease), w * ease, h * ease);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'diagtl': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      const s = p * (w + h);
      ctx.moveTo(0, 0);
      ctx.lineTo(s, 0);
      ctx.lineTo(0, s);
      ctx.closePath();
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'diagtr': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      const s = p * (w + h);
      ctx.moveTo(w, 0);
      ctx.lineTo(w - s, 0);
      ctx.lineTo(w, s);
      ctx.closePath();
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'diagbl': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      const s = p * (w + h);
      ctx.moveTo(0, h);
      ctx.lineTo(s, h);
      ctx.lineTo(0, h - s);
      ctx.closePath();
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'diagbr': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      const s = p * (w + h);
      ctx.moveTo(w, h);
      ctx.lineTo(w - s, h);
      ctx.lineTo(w, h - s);
      ctx.closePath();
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'circleopen': {
      drawFrom(ctx);
      const maxR = Math.hypot(w / 2, h / 2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, ease * maxR, 0, Math.PI * 2);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'circleclose': {
      drawTo(ctx);
      const maxR = Math.hypot(w / 2, h / 2);
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, (1 - ease) * maxR, 0, Math.PI * 2);
      ctx.clip();
      drawFrom(ctx);
      ctx.restore();
      break;
    }
    case 'circlecrop': {
      const maxR = Math.hypot(w / 2, h / 2);
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.beginPath();
      const r = p < 0.5 ? (1 - p * 2) * maxR : (p - 0.5) * 2 * maxR;
      ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      ctx.clip();
      if (p < 0.5) drawFrom(ctx);
      else drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'rectcrop': {
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, w, h);
      const k = p < 0.5 ? 1 - p * 2 : (p - 0.5) * 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect((w - w * k) / 2, (h - h * k) / 2, w * k, h * k);
      ctx.clip();
      if (p < 0.5) drawFrom(ctx);
      else drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'horzopen': {
      drawFrom(ctx);
      const rw = w * ease;
      ctx.save();
      ctx.beginPath();
      ctx.rect((w - rw) / 2, 0, rw, h);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'horzclose': {
      drawTo(ctx);
      const rw = w * (1 - ease);
      ctx.save();
      ctx.beginPath();
      ctx.rect((w - rw) / 2, 0, rw, h);
      ctx.clip();
      drawFrom(ctx);
      ctx.restore();
      break;
    }
    case 'vertopen': {
      drawFrom(ctx);
      const rh = h * ease;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, (h - rh) / 2, w, rh);
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'vertclose': {
      drawTo(ctx);
      const rh = h * (1 - ease);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, (h - rh) / 2, w, rh);
      ctx.clip();
      drawFrom(ctx);
      ctx.restore();
      break;
    }
    case 'hlslice':
    case 'hrslice': {
      drawFrom(ctx);
      const slices = 8;
      const sh = h / slices;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < slices; i++) {
        const delay = (i / slices) * 0.35;
        const lp = Math.max(0, Math.min(1, (p - delay) / 0.65));
        const sw = w * lp;
        const sx = type === 'hlslice' ? w - sw : 0;
        ctx.rect(sx, i * sh, sw, sh + 1);
      }
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'vuslice':
    case 'vdslice': {
      drawFrom(ctx);
      const slices = 10;
      const sw = w / slices;
      ctx.save();
      ctx.beginPath();
      for (let i = 0; i < slices; i++) {
        const delay = (i / slices) * 0.35;
        const lp = Math.max(0, Math.min(1, (p - delay) / 0.65));
        const sh = h * lp;
        const sy = type === 'vuslice' ? h - sh : 0;
        ctx.rect(i * sw, sy, sw + 1, sh);
      }
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'radial': {
      drawFrom(ctx);
      const maxR = Math.hypot(w / 2, h / 2) * 1.1;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2);
      ctx.arc(w / 2, h / 2, maxR, -Math.PI / 2, -Math.PI / 2 + ease * Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'zoomin': {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      const s = 1 + ease * 0.55;
      ctx.scale(s, s);
      ctx.translate(-w / 2, -h / 2);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = ease;
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'pixelize': {
      const amt = Math.sin(p * Math.PI);
      const block = Math.max(1, Math.round(amt * 34));
      if (block <= 2) {
        if (p < 0.5) drawFrom(ctx);
        else drawTo(ctx);
      } else {
        const sw = Math.max(12, Math.round(w / block));
        const sh = Math.max(8, Math.round(h / block));
        const tmp = document.createElement('canvas');
        tmp.width = w;
        tmp.height = h;
        const tctx = tmp.getContext('2d');
        const small = document.createElement('canvas');
        small.width = sw;
        small.height = sh;
        const sctx = small.getContext('2d');
        if (tctx && sctx) {
          drawFrom(tctx);
          tctx.save();
          tctx.globalAlpha = ease;
          drawTo(tctx);
          tctx.restore();
          sctx.drawImage(tmp, 0, 0, sw, sh);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(small, 0, 0, sw, sh, 0, 0, w, h);
          ctx.restore();
        } else {
          if (p < 0.5) drawFrom(ctx);
          else drawTo(ctx);
        }
      }
      break;
    }
    case 'squeezeh': {
      ctx.save();
      ctx.translate(w / 2, 0);
      ctx.scale(Math.max(0.01, 1 - ease), 1);
      ctx.translate(-w / 2, 0);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate(w / 2, 0);
      ctx.scale(Math.max(0.01, ease), 1);
      ctx.translate(-w / 2, 0);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    case 'squeezev': {
      ctx.save();
      ctx.translate(0, h / 2);
      ctx.scale(1, Math.max(0.01, 1 - ease));
      ctx.translate(0, -h / 2);
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.translate(0, h / 2);
      ctx.scale(1, Math.max(0.01, ease));
      ctx.translate(0, -h / 2);
      drawTo(ctx);
      ctx.restore();
      break;
    }
    default: {
      drawFrom(ctx);
      ctx.save();
      ctx.globalAlpha = ease;
      drawTo(ctx);
      ctx.restore();
      break;
    }
  }
}

export function computePopupVisualState(popup: PopupItem, currentTime: number): {
  visibleText: string;
  opacity: number;
  scale: number;
  translateX: number;
  translateY: number;
} {
  const dur = Math.max(0.1, popup.end - popup.start);
  const localT = currentTime - popup.start;
  const animDur = Math.max(0.15, Math.min(dur * 0.45, popup.animDuration || 0.35));

  let opacity = 1;
  let scale = 1;
  let translateX = 0;
  let translateY = 0;
  let visibleText = popup.text;

  const inP = Math.max(0, Math.min(1, localT / animDur));
  const outP = Math.max(0, Math.min(1, (popup.end - currentTime) / animDur));
  const outE = easeOutCubic(outP);

  if (popup.animation === 'typewriter') {
    const chars = Math.max(1, Math.round(popup.text.length * Math.min(1, localT / Math.max(0.35, animDur * 1.8))));
    visibleText = popup.text.slice(0, chars);
    opacity = Math.min(1, outE * 1.4);
  } else if (popup.animation === 'pop') {
    const b = inP < 1 ? easeOutBack(inP) : 1;
    scale = (0.45 + 0.55 * b) * (outP < 1 ? 0.85 + 0.15 * outE : 1);
    opacity = Math.min(easeOutCubic(Math.min(1, inP * 1.6)), outE);
  } else if (popup.animation === 'bounce') {
    const el = inP < 1 ? easeOutElastic(inP) : 1;
    scale = (0.55 + 0.45 * el) * (outP < 1 ? 0.85 + 0.15 * outE : 1);
    translateY = (1 - Math.min(1, inP * 1.5)) * -14;
    opacity = Math.min(inP * 3, outE, 1);
  } else if (popup.animation === 'slide-up') {
    const e = easeOutCubic(inP);
    translateY = (1 - e) * 32 + (1 - outE) * -14;
    opacity = Math.min(e, outE);
  } else if (popup.animation === 'slide-left') {
    const e = easeOutCubic(inP);
    translateX = (1 - e) * -48 + (1 - outE) * -22;
    opacity = Math.min(e, outE);
  } else if (popup.animation === 'slide-right') {
    const e = easeOutCubic(inP);
    translateX = (1 - e) * 48 + (1 - outE) * 22;
    opacity = Math.min(e, outE);
  } else if (popup.animation === 'zoom-pulse') {
    const pulse = 1 + Math.sin(localT * 4.5) * 0.032;
    scale = (0.85 + 0.15 * easeOutCubic(inP)) * pulse;
    opacity = Math.min(inP * 2, outE, 1);
  } else {
    opacity = Math.min(easeOutCubic(inP), outE);
  }

  return { visibleText, opacity, scale, translateX, translateY };
}

/**
 * Evaluates effective audio gain for a clip (supports smooth and hard-cut volume keyframes
 * plus fadeInSec / fadeOutSec and clip base volume).
 */
export function evaluateVolumeKeyframes(
  clip: { volume: number; muted: boolean; fadeInSec: number; fadeOutSec: number; volumeKeyframes?: VolumeKeyframe[] },
  localTime: number,
  clipDuration: number
): number {
  if (clip.muted) return 0;
  let gain = Math.max(0, Math.min(2, Number.isFinite(clip.volume) ? clip.volume : 1));
  const kfs = clip.volumeKeyframes;
  if (kfs && kfs.length > 0) {
    const sorted = [...kfs].sort((a, b) => a.time - b.time);
    if (localTime <= sorted[0].time) {
      gain = sorted[0].volume;
    } else if (localTime >= sorted[sorted.length - 1].time) {
      gain = sorted[sorted.length - 1].volume;
    } else {
      for (let i = 0; i < sorted.length - 1; i++) {
        const a = sorted[i];
        const b = sorted[i + 1];
        if (localTime >= a.time && localTime <= b.time) {
          if (b.mode === 'cut') {
            gain = a.volume;
          } else if (b.mode === 'smooth') {
            const span = Math.max(0.001, b.time - a.time);
            const t = Math.max(0, Math.min(1, (localTime - a.time) / span));
            const s = 0.5 - 0.5 * Math.cos(t * Math.PI);
            gain = a.volume + (b.volume - a.volume) * s;
          } else {
            gain = a.volume;
          }
          break;
        }
      }
    }
  }
  const safeDur = Math.max(0.05, clipDuration);
  if (clip.fadeInSec > 0.01 && localTime < clip.fadeInSec) {
    gain *= Math.max(0, Math.min(1, localTime / clip.fadeInSec));
  }
  if (clip.fadeOutSec > 0.01 && localTime > safeDur - clip.fadeOutSec) {
    gain *= Math.max(0, Math.min(1, (safeDur - localTime) / clip.fadeOutSec));
  }
  return Math.max(0, Math.min(2, gain));
}

export function evaluateCropZoom(
  cropZoom: CropZoomSettings | undefined,
  localTime: number,
  clipDuration: number
): {
  cropLeft: number;
  cropRight: number;
  cropTop: number;
  cropBottom: number;
  cropSoftness: number;
  cornerRadius: number;
  zoomRect: CropZoomRect | null;
} {
  if (!cropZoom || !cropZoom.enabled) {
    return {
      cropLeft: 0,
      cropRight: 0,
      cropTop: 0,
      cropBottom: 0,
      cropSoftness: 0,
      cornerRadius: 0,
      zoomRect: null,
    };
  }
  let zoomRect: CropZoomRect | null = null;
  if (cropZoom.dynamicZoomEnabled) {
    const pRaw = clipDuration > 0.02 ? Math.max(0, Math.min(1, localTime / clipDuration)) : 0;
    const t = applyKfEasing(pRaw, cropZoom.dynamicZoomEasing || 'ease-in-out');
    const a = cropZoom.startBox;
    const b = cropZoom.endBox;
    zoomRect = {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      w: Math.max(0.05, a.w + (b.w - a.w) * t),
      h: Math.max(0.05, a.h + (b.h - a.h) * t),
    };
  }
  return {
    cropLeft: Math.max(0, Math.min(0.45, cropZoom.cropLeft || 0)),
    cropRight: Math.max(0, Math.min(0.45, cropZoom.cropRight || 0)),
    cropTop: Math.max(0, Math.min(0.45, cropZoom.cropTop || 0)),
    cropBottom: Math.max(0, Math.min(0.45, cropZoom.cropBottom || 0)),
    cropSoftness: Math.max(0, Math.min(1, cropZoom.cropSoftness || 0)),
    cornerRadius: Math.max(0, Math.min(0.4, cropZoom.cornerRadius || 0)),
    zoomRect,
  };
}

function interpolatePctKeyframes<T extends { timePct: number; value: number; easing: KeyframeEasing }>(
  kfs: T[],
  pct: number
): number | null {
  if (!kfs || kfs.length === 0) return null;
  const sorted = [...kfs].sort((a, b) => a.timePct - b.timePct);
  if (pct <= sorted[0].timePct) return sorted[0].value;
  if (pct >= sorted[sorted.length - 1].timePct) return sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (pct >= a.timePct && pct <= b.timePct) {
      const span = Math.max(0.001, b.timePct - a.timePct);
      const t = applyKfEasing((pct - a.timePct) / span, b.easing || 'ease-in-out');
      return a.value + (b.value - a.value) * t;
    }
  }
  return null;
}

export function evaluateEffectLayerIntensity(layer: EffectLayer, progress01: number): number {
  if (!layer.enabled) return 0;
  const base = Math.max(0, Math.min(1, layer.intensity));
  const kfs = (layer.keyframes || []).filter((k) => (k.property ?? 'intensity') === 'intensity');
  if (kfs.length === 0) return base;
  const pct = Math.max(0, Math.min(100, progress01 * 100));
  const interpolated = interpolatePctKeyframes(kfs, pct);
  return interpolated === null ? base : base * interpolated;
}

export function evaluateEffectLayerProp(
  layer: EffectLayer,
  property: Exclude<EffectLayerKeyframeProperty, 'intensity'>,
  progress01: number,
  fallback: number
): number {
  const kfs = (layer.keyframes || []).filter((k) => k.property === property);
  if (kfs.length === 0) return fallback;
  const pct = Math.max(0, Math.min(100, progress01 * 100));
  const interpolated = interpolatePctKeyframes(kfs, pct);
  return interpolated === null ? fallback : interpolated;
}

export function evaluateTransitionProp(
  def: CustomTransitionDef,
  property: TransitionKeyframeProperty,
  progress01: number
): number {
  const fallback = def[property];
  const kfs = (def.keyframes || []).filter((k) => k.property === property);
  if (kfs.length === 0) return fallback;
  const pct = Math.max(0, Math.min(100, progress01 * 100));
  const interpolated = interpolatePctKeyframes(kfs, pct);
  return interpolated === null ? fallback : interpolated;
}

export function renderCustomTransitionFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  def: CustomTransitionDef,
  rawProgress: number,
  drawFrom: (c: CanvasRenderingContext2D) => void,
  drawTo: (c: CanvasRenderingContext2D) => void
): void {
  const p = Math.max(0, Math.min(1, rawProgress));
  const e = applyKfEasing(p, def.easing || 'ease-in-out');
  const peak = Math.sin(p * Math.PI);
  const dir = def.direction || 'left';
  const softnessVal = Math.max(0, Math.min(1, evaluateTransitionProp(def, 'softness', p)));
  const blurVal = Math.max(0, Math.min(1, evaluateTransitionProp(def, 'blur', p)));
  const glowVal = Math.max(0, Math.min(1, evaluateTransitionProp(def, 'glow', p)));
  const zoomVal = Math.max(0, Math.min(1, evaluateTransitionProp(def, 'zoom', p)));
  const rotateVal = Math.max(-1, Math.min(1, evaluateTransitionProp(def, 'rotate', p)));
  const shakeVal = Math.max(0, Math.min(1, evaluateTransitionProp(def, 'shake', p)));
  const blurPx = peak * blurVal * 22;
  const shakeAmp = peak * shakeVal * 24;
  const shakeX = shakeAmp > 0.2 ? Math.sin(p * 62.8) * shakeAmp : 0;
  const shakeY = shakeAmp > 0.2 ? Math.cos(p * 47.1) * shakeAmp * 0.65 : 0;
  const zoomBoost = peak * zoomVal * 0.65;
  const rotRad = rotateVal * Math.PI * (p < 0.5 ? e * 2 : (1 - e) * -2) * 0.5;

  const drawWithFx = (target: CanvasRenderingContext2D, fn: (c: CanvasRenderingContext2D) => void, extraX = 0, extraY = 0, extraScale = 1, extraRot = 0, alpha = 1) => {
    target.save();
    target.globalAlpha = Math.max(0, Math.min(1, alpha));
    if (blurPx > 0.5) target.filter = `blur(${blurPx.toFixed(1)}px)`;
    target.translate(w / 2 + extraX + shakeX, h / 2 + extraY + shakeY);
    if (Math.abs(extraRot + rotRad) > 0.001) target.rotate(extraRot + rotRad);
    const sc = extraScale + zoomBoost;
    target.scale(sc, sc);
    target.translate(-w / 2, -h / 2);
    fn(target);
    target.restore();
  };

  switch (def.base) {
    case 'slide': {
      const dx = dir === 'left' ? -w : dir === 'right' ? w : 0;
      const dy = dir === 'up' ? -h : dir === 'down' ? h : 0;
      drawWithFx(ctx, drawFrom, dx * e, dy * e, 1, 0, 1);
      drawWithFx(ctx, drawTo, -dx * (1 - e), -dy * (1 - e), 1, 0, 1);
      break;
    }
    case 'wipe': {
      drawFrom(ctx);
      ctx.save();
      ctx.beginPath();
      if (dir === 'right') ctx.rect(0, 0, w * e, h);
      else if (dir === 'up') ctx.rect(0, h * (1 - e), w, h * e);
      else if (dir === 'down') ctx.rect(0, 0, w, h * e);
      else ctx.rect(w * (1 - e), 0, w * e, h);
      ctx.clip();
      drawWithFx(ctx, drawTo, 0, 0, 1, 0, softnessVal > 0.3 ? Math.min(1, e * 1.4) : 1);
      ctx.restore();
      break;
    }
    case 'zoom': {
      drawWithFx(ctx, drawFrom, 0, 0, 1 + e * (0.4 + zoomVal * 0.9), 0, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 0.72 + e * 0.28, 0, e);
      break;
    }
    case 'spin': {
      const spinAngle = (rotateVal || 0.7) * Math.PI * 1.4;
      drawWithFx(ctx, drawFrom, 0, 0, 1 + e * 0.3, e * spinAngle, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 0.8 + e * 0.2, -(1 - e) * spinAngle, e);
      break;
    }
    case 'swirl': {
      const ang = (rotateVal || 0.8) * Math.PI * 2;
      drawWithFx(ctx, drawFrom, 0, 0, Math.max(0.15, 1 - e * 0.65), e * ang, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 0.35 + e * 0.65, -(1 - e) * ang, e);
      break;
    }
    case 'iris': {
      drawFrom(ctx);
      const maxR = Math.hypot(w / 2, h / 2) * 1.05;
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.max(1, e * maxR), 0, Math.PI * 2);
      ctx.clip();
      drawWithFx(ctx, drawTo);
      ctx.restore();
      if (glowVal > 0.05) {
        ctx.save();
        ctx.strokeStyle = def.glowColor || '#ffffff';
        ctx.globalAlpha = peak * glowVal * 0.85;
        ctx.lineWidth = Math.max(2, 18 * softnessVal);
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, Math.max(1, e * maxR), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      break;
    }
    case 'split': {
      drawTo(ctx);
      ctx.save();
      ctx.beginPath();
      ctx.rect(-w * e * 0.52, 0, w * 0.5, h);
      ctx.clip();
      drawFrom(ctx);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * 0.5 + w * e * 0.52, 0, w * 0.5, h);
      ctx.clip();
      drawFrom(ctx);
      ctx.restore();
      break;
    }
    case 'glitch': {
      const fn = p < 0.5 ? drawFrom : drawTo;
      fn(ctx);
      const slices = 10;
      const sh = h / slices;
      for (let i = 0; i < slices; i++) {
        const offset = Math.sin(p * 40 + i * 7.1) * peak * (w * 0.09) * (0.4 + shakeVal);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, i * sh, w, sh + 1);
        ctx.clip();
        ctx.translate(offset, 0);
        if (i % 2 === 0 && p > 0.25 && p < 0.75) drawTo(ctx);
        else fn(ctx);
        ctx.restore();
      }
      break;
    }
    case 'blur': {
      drawWithFx(ctx, drawFrom, 0, 0, 1 + peak * 0.08, 0, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 1 + peak * 0.08, 0, e);
      break;
    }
    case 'flash': {
      if (p < 0.5) drawWithFx(ctx, drawFrom);
      else drawWithFx(ctx, drawTo);
      break;
    }
    case 'fade':
    default: {
      drawWithFx(ctx, drawFrom, 0, 0, 1, 0, 1 - e * 0.2);
      drawWithFx(ctx, drawTo, 0, 0, 1, 0, e);
      break;
    }
  }

  // Luminous accent glow overlay
  if (glowVal > 0.02 || def.base === 'flash') {
    const glowAmt = def.base === 'flash' ? peak * Math.max(0.55, glowVal) : peak * glowVal * 0.7;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.max(0, Math.min(1, glowAmt));
    const grad = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) * 0.55);
    grad.addColorStop(0, def.glowColor || '#ffffff');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = def.base === 'flash' ? (def.glowColor || '#ffffff') : grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export interface AudioReactiveFrame {
  level: number; // 0 .. 1 overall loudness
  bass: number; // 0 .. 1 low-frequency kick/sub punch
  spectrum: ArrayLike<number>; // typically 32 frequency bins (0 .. 1)
}

export type SyntheticAudioMode = 'edm' | 'cinematic' | 'ambient' | 'off';

/**
 * Generates a realistic rhythmic 32-band audio spectrum for live previews in EffectCreator
 * or paused-scrubbing previews in PreviewCanvas.
 */
export function generateSyntheticAudioFrame(
  timeSec: number,
  mode: SyntheticAudioMode = 'edm'
): AudioReactiveFrame {
  const bins = new Float32Array(32);
  if (mode === 'off') {
    return { level: 0, bass: 0, spectrum: bins };
  }

  const bpm = mode === 'edm' ? 128 : mode === 'cinematic' ? 96 : 72;
  const beatPos = (timeSec * (bpm / 60)) % 1;
  const halfBeat = (timeSec * (bpm / 120)) % 1;
  const kick = Math.exp(-beatPos * (mode === 'edm' ? 6.5 : 4.2));
  const snare = Math.exp(-(((beatPos + 0.5) % 1) * 9.0)) * (mode === 'ambient' ? 0.25 : 0.72);
  const sub = 0.35 + 0.65 * kick;

  let sum = 0;
  for (let i = 0; i < 32; i++) {
    const f = i / 31;
    let v = 0;
    if (i < 6) {
      // Sub & Kick bass
      const weight = 1 - i * 0.1;
      v = sub * weight * (0.78 + 0.22 * Math.sin(timeSec * 3.1 + i * 0.8));
    } else if (i < 18) {
      // Synth chords, vocals & snare mids
      const arp = 0.5 + 0.5 * Math.sin(timeSec * (mode === 'edm' ? 9.5 : 4.2) + i * 0.65);
      const wave = 0.5 + 0.5 * Math.cos(timeSec * 5.4 - i * 0.45);
      v = (0.28 + 0.48 * arp * wave + snare * 0.45) * (0.75 + 0.25 * Math.sin(halfBeat * Math.PI * 2));
    } else {
      // Hi-hats & air shimmer
      const shimmer = 0.5 + 0.5 * Math.sin(timeSec * 16.5 + i * 1.35);
      const hat = Math.exp(-(((beatPos * 2) % 1) * 11));
      v = (0.14 + 0.42 * shimmer * (0.4 + 0.6 * hat) + snare * 0.3) * (1 - (f - 0.55) * 0.6);
    }
    if (mode === 'ambient') v *= 0.62;
    const clamped = Math.max(0, Math.min(1, v));
    bins[i] = clamped;
    sum += clamped;
  }

  const bass = Math.min(1, (bins[0] + bins[1] + bins[2] + bins[3]) / 3.6);
  const level = Math.min(1, (sum / 32) * 1.35);
  return { level, bass, spectrum: bins };
}

function hexToRgb(hex?: string, fallback: [number, number, number] = [255, 255, 255]): [number, number, number] {
  if (!hex || typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return fallback;
}

function rgbaStr(hex: string | undefined, alpha: number, fallback: [number, number, number] = [255, 255, 255]): string {
  const [r, g, b] = hexToRgb(hex, fallback);
  return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function hash01(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function drawRegularPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  sides: number,
  rotRad: number
) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rotRad + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * radius;
    const y = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawLightningBranch(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  displacement: number,
  depth: number,
  seed: number,
  pts: Array<[number, number]>
) {
  if (depth <= 0) {
    pts.push([x2, y2]);
    return;
  }
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const offset = (hash01(seed * 13.7 + depth * 31.3) - 0.5) * 2 * displacement;
  const px = mx + nx * offset;
  const py = my + ny * offset;
  drawLightningBranch(ctx, x1, y1, px, py, displacement * 0.54, depth - 1, seed * 1.7 + 3.1, pts);
  drawLightningBranch(ctx, px, py, x2, y2, displacement * 0.54, depth - 1, seed * 2.3 + 7.9, pts);
}

function sampleSpectrum(audio: AudioReactiveFrame | undefined, normPos: number, fallbackTime: number): number {
  if (audio && audio.spectrum && audio.spectrum.length > 0) {
    const maxIdx = audio.spectrum.length - 1;
    const fIdx = Math.max(0, Math.min(maxIdx, normPos * maxIdx));
    const i0 = Math.floor(fIdx);
    const i1 = Math.min(maxIdx, i0 + 1);
    const frac = fIdx - i0;
    return (audio.spectrum[i0] ?? 0) * (1 - frac) + (audio.spectrum[i1] ?? 0) * frac;
  }
  // Subtle deterministic fallback wave when no audio frame was passed
  return 0.25 + 0.35 * Math.abs(Math.sin(fallbackTime * 3.8 + normPos * 10));
}

/**
 * Renders active modular Quick Effect & After-Effects procedural VFX layers onto a Canvas2D context
 * (shared between live PreviewCanvas and the EffectCreator preview stage).
 */
export function applyCustomEffectsOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  layers: EffectLayer[],
  progress01: number,
  globalIntensity = 1,
  timeSec = 0,
  audio?: AudioReactiveFrame
): void {
  const srcCanvas = ctx.canvas;
  const minDim = Math.min(w, h);
  const diag = Math.hypot(w, h);
  const audioBass = audio ? audio.bass : 0;
  const audioLevel = audio ? audio.level : 0;

  for (const layer of layers) {
    if (!layer.enabled) continue;
    const val = evaluateEffectLayerIntensity(layer, progress01) * globalIntensity;
    if (val <= 0.01) continue;
    const spd = evaluateEffectLayerProp(layer, 'speed', progress01, layer.speed ?? 1);
    const px = (evaluateEffectLayerProp(layer, 'posX', progress01, layer.posX ?? 50) / 100) * w;
    const py = (evaluateEffectLayerProp(layer, 'posY', progress01, layer.posY ?? 50) / 100) * h;
    const scl = Math.max(0.15, evaluateEffectLayerProp(layer, 'scale', progress01, layer.scale ?? 1));
    const rotRad = (evaluateEffectLayerProp(layer, 'rotation', progress01, layer.rotation ?? 0) * Math.PI) / 180;
    const blend = (layer.blendMode ?? 'lighter') as GlobalCompositeOperation;
    const sens = Math.max(0, evaluateEffectLayerProp(layer, 'audioSensitivity', progress01, layer.audioSensitivity ?? 1));
    const countOverride = (fallback: number) => evaluateEffectLayerProp(layer, 'count', progress01, layer.count ?? fallback);
    const bassBoost = layer.audioReactive ? audioBass * sens : 0;
    const levelBoost = layer.audioReactive ? audioLevel * sens : 0;

    switch (layer.type) {
      /* =====================================================================
         AFTER EFFECTS PROCEDURAL VFX & AUDIO VISUALIZERS
         ===================================================================== */
      case 'sun-flare': {
        const cCore = layer.color || '#fff6cc';
        const cOuter = layer.color2 || '#ff4d00';
        const pulse = 1 + Math.sin(timeSec * 3.6 * spd) * 0.055 + bassBoost * 0.32;
        const baseR = minDim * 0.135 * scl * pulse;
        const rays = Math.max(6, Math.min(48, Math.round(countOverride(14))));

        ctx.save();
        ctx.globalCompositeOperation = blend;

        // 1. Wide atmospheric solar heat bloom
        const bloomR = baseR * 5.2;
        const bloom = ctx.createRadialGradient(px, py, baseR * 0.2, px, py, bloomR);
        bloom.addColorStop(0, rgbaStr(cCore, Math.min(0.95, 0.72 * val), [255, 245, 200]));
        bloom.addColorStop(0.22, rgbaStr(cOuter, Math.min(0.88, 0.56 * val), [255, 90, 0]));
        bloom.addColorStop(0.55, rgbaStr(cOuter, 0.18 * val, [255, 70, 0]));
        bloom.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bloom;
        ctx.fillRect(0, 0, w, h);

        // 2. Flickering solar corona spikes & plasma prominences
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rotRad + timeSec * 0.22 * spd);
        for (let i = 0; i < rays; i++) {
          const angle = (i / rays) * Math.PI * 2;
          const flicker = 0.65 + 0.35 * Math.sin(timeSec * (2.6 + (i % 5) * 0.7) * spd + i * 2.1);
          const spikeLen = baseR * (1.8 + 1.45 * flicker + bassBoost * 0.85);
          const halfSpread = (Math.PI / rays) * (0.45 + 0.25 * (i % 2));

          ctx.save();
          ctx.rotate(angle);
          const rg = ctx.createLinearGradient(baseR * 0.4, 0, spikeLen, 0);
          rg.addColorStop(0, rgbaStr(cCore, 0.65 * val * flicker, [255, 244, 194]));
          rg.addColorStop(0.45, rgbaStr(cOuter, 0.35 * val * flicker, [255, 85, 0]));
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.moveTo(baseR * 0.35, -Math.sin(halfSpread) * baseR * 0.42);
          ctx.lineTo(spikeLen, 0);
          ctx.lineTo(baseR * 0.35, Math.sin(halfSpread) * baseR * 0.42);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();

        // 3. Boiling turbulent chromosphere ring
        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        const segs = 48;
        for (let i = 0; i <= segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const turb =
            Math.sin(a * 7 + timeSec * 4.2 * spd) * 0.06 +
            Math.cos(a * 13 - timeSec * 5.8 * spd) * 0.04;
          const r = baseR * (1.12 + turb + bassBoost * 0.14);
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const coronaGrad = ctx.createRadialGradient(0, 0, baseR * 0.3, 0, 0, baseR * 1.45);
        coronaGrad.addColorStop(0, rgbaStr('#ffffff', Math.min(1, 0.98 * val)));
        coronaGrad.addColorStop(0.52, rgbaStr(cCore, Math.min(0.96, 0.92 * val), [255, 240, 180]));
        coronaGrad.addColorStop(0.84, rgbaStr(cOuter, Math.min(0.85, 0.72 * val), [255, 80, 0]));
        coronaGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = coronaGrad;
        ctx.fill();
        ctx.restore();

        // 4. White-hot incandescent solar core + cinematic horizontal blaze streak
        const coreGrad = ctx.createRadialGradient(px, py, 0, px, py, baseR * 0.92);
        coreGrad.addColorStop(0, `rgba(255,255,255,${Math.min(1, val * 1.1).toFixed(3)})`);
        coreGrad.addColorStop(0.45, rgbaStr(cCore, Math.min(0.95, val * 0.95), [255, 245, 205]));
        coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(px, py, baseR * 0.92, 0, Math.PI * 2);
        ctx.fill();

        // Horizontal blazing flare streak
        const streakW = w * (0.52 + bassBoost * 0.35) * scl;
        const streakH = baseR * 0.22;
        const hg = ctx.createLinearGradient(px - streakW, py, px + streakW, py);
        hg.addColorStop(0, 'rgba(0,0,0,0)');
        hg.addColorStop(0.32, rgbaStr(cOuter, 0.25 * val, [255, 110, 20]));
        hg.addColorStop(0.5, rgbaStr('#ffffff', Math.min(0.95, 0.85 * val)));
        hg.addColorStop(0.68, rgbaStr(cOuter, 0.25 * val, [255, 110, 20]));
        hg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hg;
        ctx.beginPath();
        ctx.ellipse(px, py, streakW, streakH, rotRad, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
        break;
      }

      case 'god-rays': {
        const c1 = layer.color || '#ffd27d';
        const c2 = layer.color2 || '#ff7b00';
        const rayCount = Math.max(4, Math.min(48, Math.round(countOverride(16))));
        const reach = diag * 0.92 * scl * (1 + bassBoost * 0.22);

        ctx.save();
        ctx.globalCompositeOperation = (layer.blendMode ?? 'screen') as GlobalCompositeOperation;
        ctx.translate(px, py);
        ctx.rotate(rotRad + timeSec * 0.12 * spd);

        for (let i = 0; i < rayCount; i++) {
          const baseAngle = (i / rayCount) * Math.PI * 2;
          const shimmer = 0.5 + 0.5 * Math.sin(timeSec * (1.3 + (i % 4) * 0.45) * spd + i * 1.9);
          const alpha = val * (0.14 + 0.22 * shimmer) * (1 + bassBoost * 0.35);
          const halfAngle = (Math.PI / rayCount) * (0.28 + 0.38 * hash01(i * 19.3));
          const len = reach * (0.72 + 0.36 * hash01(i * 7.1));

          ctx.save();
          ctx.rotate(baseAngle);
          const grad = ctx.createLinearGradient(0, 0, len, 0);
          grad.addColorStop(0, rgbaStr(c1, Math.min(0.85, alpha * 1.6), [255, 220, 140]));
          grad.addColorStop(0.42, rgbaStr(c2, alpha * 0.72, [255, 125, 0]));
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(len, -Math.tan(halfAngle) * len);
          ctx.lineTo(len, Math.tan(halfAngle) * len);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        break;
      }

      case 'lens-flare': {
        const c1 = layer.color || '#7dd3fc';
        const c2 = layer.color2 || '#ff9e44';
        const ghosts = Math.max(2, Math.min(18, Math.round(countOverride(7))));
        const boost = 1 + bassBoost * 0.3;

        ctx.save();
        ctx.globalCompositeOperation = blend;

        // 1. Primary hot optical hotspot
        const hotR = minDim * 0.16 * scl * boost;
        const hot = ctx.createRadialGradient(px, py, 0, px, py, hotR);
        hot.addColorStop(0, `rgba(255,255,255,${Math.min(1, 0.95 * val).toFixed(3)})`);
        hot.addColorStop(0.3, rgbaStr(c1, 0.65 * val, [125, 211, 252]));
        hot.addColorStop(0.65, rgbaStr(c2, 0.22 * val, [255, 158, 68]));
        hot.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = hot;
        ctx.beginPath();
        ctx.arc(px, py, hotR, 0, Math.PI * 2);
        ctx.fill();

        // 2. Signature Anamorphic horizontal streak (wide + thin crisp core)
        const streakW = w * 0.85 * scl * boost;
        const sGrad = ctx.createLinearGradient(px - streakW, py, px + streakW, py);
        sGrad.addColorStop(0, 'rgba(0,0,0,0)');
        sGrad.addColorStop(0.28, rgbaStr(c1, 0.24 * val, [125, 211, 252]));
        sGrad.addColorStop(0.5, `rgba(255,255,255,${Math.min(0.95, 0.88 * val).toFixed(3)})`);
        sGrad.addColorStop(0.72, rgbaStr(c1, 0.24 * val, [125, 211, 252]));
        sGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sGrad;
        ctx.beginPath();
        ctx.ellipse(px, py, streakW, Math.max(2.5, minDim * 0.018 * scl), rotRad, 0, Math.PI * 2);
        ctx.fill();

        // Razor-thin core anamorphic line
        ctx.fillStyle = `rgba(255,255,255,${Math.min(0.9, 0.72 * val).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(px, py, streakW * 0.68, Math.max(1.2, minDim * 0.004 * scl), rotRad, 0, Math.PI * 2);
        ctx.fill();

        // 3. 6-point starburst glint
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rotRad + Math.sin(timeSec * 0.6 * spd) * 0.08);
        for (let s = 0; s < 3; s++) {
          ctx.rotate(Math.PI / 3);
          const len = minDim * 0.26 * scl * boost;
          const sg = ctx.createLinearGradient(-len, 0, len, 0);
          sg.addColorStop(0, 'rgba(0,0,0,0)');
          sg.addColorStop(0.5, rgbaStr('#ffffff', 0.65 * val));
          sg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = sg;
          ctx.fillRect(-len, -1.2, len * 2, 2.4);
        }
        ctx.restore();

        // 4. Optical Iris / Hexagonal Bokeh Ghosts along the lens axis through center
        const cx = w * 0.5;
        const cy = h * 0.5;
        const vx = cx - px;
        const vy = cy - py;
        for (let i = 0; i < ghosts; i++) {
          const factor = -0.3 + (i / Math.max(1, ghosts - 1)) * 2.45;
          const gx = px + vx * factor;
          const gy = py + vy * factor;
          const r = minDim * (0.025 + 0.075 * hash01(i * 11.3 + 4.1)) * scl;
          const useSecondary = i % 2 === 1;
          const gColor = useSecondary ? c2 : c1;
          const gAlpha = val * (0.14 + 0.24 * hash01(i * 5.7 + 1.2));

          if (i % 3 === 0) {
            // Luminous iris ring
            ctx.strokeStyle = rgbaStr(gColor, gAlpha * 1.4, [125, 211, 252]);
            ctx.lineWidth = Math.max(1.5, r * 0.14);
            ctx.beginPath();
            ctx.arc(gx, gy, r * 1.25, 0, Math.PI * 2);
            ctx.stroke();
          } else if (i % 3 === 1) {
            // Hexagonal aperture bokeh
            drawRegularPolygon(ctx, gx, gy, r, 6, rotRad + 0.3);
            ctx.fillStyle = rgbaStr(gColor, gAlpha * 0.72, [255, 158, 68]);
            ctx.fill();
            ctx.strokeStyle = rgbaStr(gColor, gAlpha * 1.25, [255, 158, 68]);
            ctx.lineWidth = 1.2;
            ctx.stroke();
          } else {
            // Soft circular optical orb
            const og = ctx.createRadialGradient(gx, gy, 0, gx, gy, r);
            og.addColorStop(0, rgbaStr(gColor, gAlpha * 0.2, [125, 211, 252]));
            og.addColorStop(0.75, rgbaStr(gColor, gAlpha * 0.85, [125, 211, 252]));
            og.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = og;
            ctx.beginPath();
            ctx.arc(gx, gy, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.restore();
        break;
      }

      case 'shockwave': {
        const c1 = layer.color || '#ff9e2c';
        const c2 = layer.color2 || '#38bdf8';
        const cycle = (timeSec * 0.52 * spd) % 1;
        const eased = 1 - Math.pow(1 - cycle, 3);
        const fade = Math.sin(Math.min(1, cycle) * Math.PI);
        const maxR = diag * 0.56 * scl;
        const radius = Math.max(8, eased * maxR);
        const thickness = Math.max(4, minDim * 0.045 * (1 - cycle * 0.55) * scl * (1 + bassBoost * 0.45));

        ctx.save();
        ctx.globalCompositeOperation = blend;

        // Chromatic outer leading ring (color2)
        ctx.strokeStyle = rgbaStr(c2, fade * val * 0.65, [56, 189, 248]);
        ctx.lineWidth = thickness * 0.65;
        ctx.beginPath();
        ctx.arc(px, py, radius + thickness * 0.45, 0, Math.PI * 2);
        ctx.stroke();

        // Main hot shockwave glow ring (color1)
        const ringGrad = ctx.createRadialGradient(
          px,
          py,
          Math.max(1, radius - thickness * 1.6),
          px,
          py,
          radius + thickness * 1.4
        );
        ringGrad.addColorStop(0, 'rgba(0,0,0,0)');
        ringGrad.addColorStop(0.45, rgbaStr(c1, fade * val * 0.42, [255, 158, 44]));
        ringGrad.addColorStop(0.68, rgbaStr('#ffffff', Math.min(0.95, fade * val * 0.92)));
        ringGrad.addColorStop(0.84, rgbaStr(c1, fade * val * 0.55, [255, 158, 44]));
        ringGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ringGrad;
        ctx.beginPath();
        ctx.arc(px, py, radius + thickness * 1.4, 0, Math.PI * 2);
        ctx.fill();

        // Secondary crisp inner echo ring on strong bass hits
        if (bassBoost > 0.25) {
          const bR = minDim * (0.14 + bassBoost * 0.24) * scl;
          ctx.strokeStyle = rgbaStr(c1, Math.min(0.85, bassBoost * val * 0.8), [255, 158, 44]);
          ctx.lineWidth = Math.max(2, thickness * 0.35);
          ctx.beginPath();
          ctx.arc(px, py, bR, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
        break;
      }

      case 'particles': {
        const c1 = layer.color || '#ffb74d';
        const c2 = layer.color2 || '#ff3d00';
        const count = Math.max(8, Math.min(180, Math.round(countOverride(56))));

        ctx.save();
        ctx.globalCompositeOperation = blend;
        for (let i = 0; i < count; i++) {
          const depth = 0.35 + hash01(i * 3.1 + 1.7) * 0.95;
          const speedMult = (0.28 + hash01(i * 9.7) * 0.72) * spd * (1 + bassBoost * 0.65);
          const seedX = hash01(i * 17.3 + 0.5);
          const seedY = hash01(i * 23.9 + 2.1);

          // Organic upward ember drift + gentle lateral sway around origin bias
          const driftX = (seedX + Math.sin(timeSec * (0.8 + depth) * spd + i * 1.7) * 0.045 + (px / w - 0.5) * 0.25) % 1;
          const rawY = seedY - timeSec * 0.14 * speedMult * depth;
          const driftY = ((rawY % 1) + 1) % 1;
          const x = ((driftX + 1) % 1) * w;
          const y = driftY * h;

          const twinkle = 0.45 + 0.55 * Math.sin(timeSec * (3.2 + (i % 7)) * spd + i * 4.3);
          const r = (1.5 + depth * 3.8) * scl * (0.85 + bassBoost * 0.45);
          const alpha = val * twinkle * (0.4 + depth * 0.6);
          const col = i % 3 === 0 ? c2 : c1;

          // Glow halo
          const pg = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2);
          pg.addColorStop(0, `rgba(255,255,255,${Math.min(1, alpha * 0.95).toFixed(3)})`);
          pg.addColorStop(0.32, rgbaStr(col, alpha * 0.85, [255, 183, 77]));
          pg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = pg;
          ctx.beginPath();
          ctx.arc(x, y, r * 3.2, 0, Math.PI * 2);
          ctx.fill();

          // Subtle motion streak on near fast embers
          if (depth > 0.92 && r > 3) {
            ctx.strokeStyle = rgbaStr(col, alpha * 0.45, [255, 183, 77]);
            ctx.lineWidth = r * 0.55;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x - Math.cos(timeSec + i) * 3, y + r * 4.5);
            ctx.stroke();
          }
        }
        ctx.restore();
        break;
      }

      case 'lightning': {
        const c1 = layer.color || '#e0f2fe';
        const c2 = layer.color2 || '#38bdf8';
        const bolts = Math.max(1, Math.min(16, Math.round(countOverride(5))));
        const step = Math.floor(timeSec * 14 * spd);
        const radius = diag * 0.46 * scl * (0.88 + bassBoost * 0.35);

        ctx.save();
        ctx.globalCompositeOperation = blend;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (let b = 0; b < bolts; b++) {
          const boltSeed = step * 37.3 + b * 19.1;
          const visibleGate = hash01(boltSeed + 0.7);
          if (visibleGate < 0.18 && bassBoost < 0.35) continue;

          const angle = rotRad + (b / bolts) * Math.PI * 2 + (hash01(boltSeed + 2.3) - 0.5) * 0.85;
          const len = radius * (0.65 + 0.45 * hash01(boltSeed + 4.9));
          const x2 = px + Math.cos(angle) * len;
          const y2 = py + Math.sin(angle) * len;

          const pts: Array<[number, number]> = [[px, py]];
          drawLightningBranch(ctx, px, py, x2, y2, minDim * 0.12 * scl, 4, boltSeed, pts);

          const tracePath = () => {
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
          };

          // Outer neon plasma aura
          tracePath();
          ctx.strokeStyle = rgbaStr(c2, val * 0.35, [56, 189, 248]);
          ctx.lineWidth = Math.max(4, 11 * scl);
          ctx.stroke();

          // Mid electric glow
          tracePath();
          ctx.strokeStyle = rgbaStr(c1, val * 0.78, [224, 242, 254]);
          ctx.lineWidth = Math.max(2, 4.5 * scl);
          ctx.stroke();

          // White-hot high-voltage core
          tracePath();
          ctx.strokeStyle = `rgba(255,255,255,${Math.min(1, val * 0.96).toFixed(3)})`;
          ctx.lineWidth = Math.max(1, 1.8 * scl);
          ctx.stroke();

          // Fork sub-branch from mid-point
          if (pts.length > 6) {
            const forkIdx = Math.floor(pts.length * 0.45);
            const [fx, fy] = pts[forkIdx];
            const forkAngle = angle + (hash01(boltSeed + 9.1) > 0.5 ? 0.55 : -0.55);
            const fx2 = fx + Math.cos(forkAngle) * len * 0.42;
            const fy2 = fy + Math.sin(forkAngle) * len * 0.42;
            const forkPts: Array<[number, number]> = [[fx, fy]];
            drawLightningBranch(ctx, fx, fy, fx2, fy2, minDim * 0.06 * scl, 3, boltSeed + 55.1, forkPts);
            ctx.beginPath();
            ctx.moveTo(forkPts[0][0], forkPts[0][1]);
            for (let i = 1; i < forkPts.length; i++) ctx.lineTo(forkPts[i][0], forkPts[i][1]);
            ctx.strokeStyle = rgbaStr(c2, val * 0.55, [56, 189, 248]);
            ctx.lineWidth = Math.max(1.5, 3 * scl);
            ctx.stroke();
            ctx.strokeStyle = `rgba(255,255,255,${Math.min(0.9, val * 0.75).toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        // Origin plasma flash node
        const nodeR = minDim * 0.08 * scl * (0.9 + bassBoost * 0.5);
        const ng = ctx.createRadialGradient(px, py, 0, px, py, nodeR);
        ng.addColorStop(0, `rgba(255,255,255,${Math.min(1, val * 0.95).toFixed(3)})`);
        ng.addColorStop(0.35, rgbaStr(c2, val * 0.7, [56, 189, 248]));
        ng.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = ng;
        ctx.beginPath();
        ctx.arc(px, py, nodeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        break;
      }

      case 'audio-bars': {
        const c1 = layer.color || '#06b6d4';
        const c2 = layer.color2 || '#f43f5e';
        const barCount = Math.max(8, Math.min(96, Math.round(countOverride(40))));
        const spanW = w * Math.min(0.94, 0.78 * scl);
        const maxBarH = h * 0.34 * scl;
        const startX = px - spanW * 0.5;
        const stepW = spanW / barCount;
        const barW = Math.max(2, stepW * 0.68);

        ctx.save();
        ctx.globalCompositeOperation = (layer.blendMode ?? 'screen') as GlobalCompositeOperation;

        // Subtle glowing baseline
        const lineGrad = ctx.createLinearGradient(startX, py, startX + spanW, py);
        lineGrad.addColorStop(0, 'rgba(0,0,0,0)');
        lineGrad.addColorStop(0.2, rgbaStr(c1, 0.55 * val, [6, 182, 212]));
        lineGrad.addColorStop(0.8, rgbaStr(c2, 0.55 * val, [244, 63, 94]));
        lineGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lineGrad;
        ctx.fillRect(startX, py - 1, spanW, 2);

        const barGrad = ctx.createLinearGradient(0, py, 0, py - maxBarH);
        barGrad.addColorStop(0, rgbaStr(c1, 0.95 * val, [6, 182, 212]));
        barGrad.addColorStop(0.62, rgbaStr(c2, 0.95 * val, [244, 63, 94]));
        barGrad.addColorStop(1, `rgba(255,255,255,${Math.min(1, 0.96 * val).toFixed(3)})`);

        const reflGrad = ctx.createLinearGradient(0, py, 0, py + maxBarH * 0.36);
        reflGrad.addColorStop(0, rgbaStr(c1, 0.34 * val, [6, 182, 212]));
        reflGrad.addColorStop(1, 'rgba(0,0,0,0)');

        for (let i = 0; i < barCount; i++) {
          // Symmetric center-bass or classic left-to-right distribution
          const norm = i / Math.max(1, barCount - 1);
          const sym = Math.abs(norm - 0.5) * 2; // 0 in center (bass), 1 at edges (treble)
          const rawSpec = sampleSpectrum(audio, sym * 0.85, timeSec * spd);
          const mag = Math.min(1.15, rawSpec * (layer.audioReactive === false ? 0.65 : sens));
          const bh = Math.max(4, mag * maxBarH * val);
          const bx = startX + i * stepW + (stepW - barW) * 0.5;

          // Soft neon bloom behind active bar
          ctx.fillStyle = rgbaStr(norm < 0.5 ? c1 : c2, Math.min(0.4, mag * 0.32 * val), [6, 182, 212]);
          ctx.fillRect(bx - 2, py - bh - 2, barW + 4, bh + 4);

          // Main spectrum column
          ctx.fillStyle = barGrad;
          ctx.beginPath();
          ctx.roundRect(bx, py - bh, barW, bh, [Math.min(4, barW * 0.5), Math.min(4, barW * 0.5), 1, 1]);
          ctx.fill();

          // Floating peak cap
          ctx.fillStyle = `rgba(255,255,255,${Math.min(0.95, (0.4 + mag * 0.6) * val).toFixed(3)})`;
          ctx.fillRect(bx, py - bh - 5, barW, 2.2);

          // Floor reflection
          const rh = bh * 0.32;
          ctx.fillStyle = reflGrad;
          ctx.fillRect(bx, py + 2, barW, rh);
        }
        ctx.restore();
        break;
      }

      case 'audio-ring': {
        const c1 = layer.color || '#22d3ee';
        const c2 = layer.color2 || '#a855f7';
        const bars = Math.max(16, Math.min(128, Math.round(countOverride(64))));
        const baseR = minDim * 0.19 * scl * (1 + bassBoost * 0.24);
        const maxBarLen = minDim * 0.18 * scl;

        ctx.save();
        ctx.globalCompositeOperation = blend;
        ctx.translate(px, py);

        // Ambient bass aura glow behind the ring
        const auraR = baseR * 2.15 + bassBoost * minDim * 0.12;
        const aura = ctx.createRadialGradient(0, 0, baseR * 0.55, 0, 0, auraR);
        aura.addColorStop(0, rgbaStr(c1, 0.16 * val, [34, 211, 238]));
        aura.addColorStop(0.45, rgbaStr(c2, (0.28 + bassBoost * 0.28) * val, [168, 85, 247]));
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.fill();

        // Concentric glowing base rings
        ctx.strokeStyle = rgbaStr(c1, Math.min(0.95, (0.65 + bassBoost * 0.35) * val), [34, 211, 238]);
        ctx.lineWidth = Math.max(2, 3.2 * scl);
        ctx.beginPath();
        ctx.arc(0, 0, baseR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgbaStr(c2, 0.5 * val, [168, 85, 247]);
        ctx.lineWidth = Math.max(1, 1.5 * scl);
        ctx.beginPath();
        ctx.arc(0, 0, baseR * 0.88, 0, Math.PI * 2);
        ctx.stroke();

        // Radial mirrored frequency bars (Trap Nation / After Effects Polar Coordinates look)
        ctx.rotate(rotRad + timeSec * 0.18 * spd);
        const barThickness = Math.max(2, ((2 * Math.PI * baseR) / bars) * 0.54);
        ctx.lineCap = 'round';

        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
          // Mirror around vertical axis for symmetrical punch
          const halfNorm = i <= bars / 2 ? i / (bars / 2) : (bars - i) / (bars / 2);
          const rawSpec = sampleSpectrum(audio, halfNorm * 0.9, timeSec * spd);
          const mag = Math.min(1.25, rawSpec * (layer.audioReactive === false ? 0.65 : sens));
          const len = Math.max(4, mag * maxBarLen * val);
          const innerIn = Math.min(baseR * 0.16, len * 0.22);

          const x0 = Math.cos(angle) * (baseR - innerIn);
          const y0 = Math.sin(angle) * (baseR - innerIn);
          const x1 = Math.cos(angle) * (baseR + len);
          const y1 = Math.sin(angle) * (baseR + len);

          const g = ctx.createLinearGradient(x0, y0, x1, y1);
          g.addColorStop(0, rgbaStr(c2, 0.72 * val, [168, 85, 247]));
          g.addColorStop(0.5, rgbaStr(c1, 0.95 * val, [34, 211, 238]));
          g.addColorStop(1, `rgba(255,255,255,${Math.min(1, (0.65 + mag * 0.35) * val).toFixed(3)})`);

          ctx.strokeStyle = g;
          ctx.lineWidth = barThickness;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
        ctx.restore();
        break;
      }

      case 'audio-wave': {
        const c1 = layer.color || '#34d399';
        const c2 = layer.color2 || '#38bdf8';
        const ptsCount = Math.max(24, Math.min(128, Math.round(countOverride(64))));
        const spanW = w * Math.min(1.0, 0.88 * scl);
        const startX = px - spanW * 0.5;
        const maxAmp = h * 0.22 * scl * val * (0.45 + levelBoost * 0.85 + bassBoost * 0.45);

        ctx.save();
        ctx.globalCompositeOperation = blend;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const drawWavePass = (
          phaseShift: number,
          ampScale: number,
          strokeStyle: string | CanvasGradient,
          lineWidth: number
        ) => {
          ctx.beginPath();
          for (let i = 0; i <= ptsCount; i++) {
            const norm = i / ptsCount;
            const env = Math.sin(norm * Math.PI); // Smooth tapered ends
            const spec = sampleSpectrum(audio, Math.abs(norm - 0.5) * 1.8, timeSec * spd);
            const harmonic =
              Math.sin(norm * Math.PI * 6 + timeSec * 5.2 * spd + phaseShift) * 0.55 +
              Math.cos(norm * Math.PI * 13 - timeSec * 7.4 * spd + phaseShift * 1.6) * 0.45;
            const y = py + env * harmonic * maxAmp * ampScale * (0.35 + spec * (layer.audioReactive === false ? 0.65 : sens));
            const x = startX + norm * spanW;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = strokeStyle;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
        };

        const grad = ctx.createLinearGradient(startX, py, startX + spanW, py);
        grad.addColorStop(0, rgbaStr(c1, 0.2, [52, 211, 153]));
        grad.addColorStop(0.25, rgbaStr(c1, 0.95 * val, [52, 211, 153]));
        grad.addColorStop(0.75, rgbaStr(c2, 0.95 * val, [56, 189, 248]));
        grad.addColorStop(1, rgbaStr(c2, 0.2, [56, 189, 248]));

        // Wide neon glow halo
        drawWavePass(0, 1.0, rgbaStr(c2, 0.28 * val, [56, 189, 248]), 12 * scl);
        // Secondary harmonic echo wave
        drawWavePass(1.8, 0.68, rgbaStr(c2, 0.55 * val, [56, 189, 248]), 2.6 * scl);
        // Primary crisp gradient wave
        drawWavePass(0, 1.0, grad, 3.8 * scl);
        // White-hot core filament
        drawWavePass(0, 0.96, `rgba(255,255,255,${Math.min(0.92, 0.8 * val).toFixed(3)})`, 1.4 * scl);

        ctx.restore();
        break;
      }

      /* =====================================================================
         CLASSIC FILTER & MOTION LAYERS
         ===================================================================== */
      case 'glow': {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.85, val * 0.65 * (1 + bassBoost * 0.35));
        ctx.filter = `blur(${(10 + val * 18).toFixed(1)}px)`;
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        if (layer.color && layer.color !== '#ffffff') {
          ctx.filter = 'none';
          ctx.globalAlpha = Math.min(0.35, val * 0.25);
          ctx.fillStyle = layer.color;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.restore();
        break;
      }
      case 'chromatic': {
        const shift = Math.max(1, val * 12 * (1 + bassBoost * 0.65));
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.45, val * 0.42);
        ctx.drawImage(srcCanvas, -shift, 0, w, h);
        ctx.drawImage(srcCanvas, shift, 0, w, h);
        ctx.fillStyle = 'rgba(255,40,80,0.08)';
        ctx.fillRect(-shift, 0, shift * 2, h);
        ctx.restore();
        break;
      }
      case 'glitch': {
        const bands = Math.max(2, Math.round(3 + val * 6));
        const bandH = h / (bands * 2.5);
        for (let i = 0; i < bands; i++) {
          const seed = Math.sin(timeSec * 14 * spd + i * 9.31);
          if (Math.abs(seed) < 0.35) continue;
          const y = ((Math.abs(Math.sin(timeSec * 6 * spd + i * 4.7)) * h) % Math.max(1, h - bandH));
          const xOff = seed * val * w * 0.08 * (1 + bassBoost * 0.5);
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, y, w, bandH);
          ctx.clip();
          ctx.drawImage(srcCanvas, xOff, 0, w, h);
          ctx.restore();
        }
        break;
      }
      case 'vignette': {
        ctx.save();
        const r = Math.hypot(w, h) * 0.52;
        const grad = ctx.createRadialGradient(w / 2, h / 2, r * 0.3, w / 2, h / 2, r);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.95, val * 0.92).toFixed(3)})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'blur': {
        ctx.save();
        ctx.filter = `blur(${(val * 12).toFixed(1)}px)`;
        ctx.globalAlpha = Math.min(0.92, 0.35 + val * 0.6);
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'contrast-pop': {
        ctx.save();
        ctx.filter = `contrast(${(1 + val * 0.55).toFixed(2)}) saturate(${(1 + val * 0.35).toFixed(2)})`;
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'sharpen': {
        ctx.save();
        ctx.globalCompositeOperation = 'overlay';
        ctx.globalAlpha = Math.min(0.32, val * 0.28);
        ctx.filter = 'contrast(1.35)';
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'hue-shift': {
        ctx.save();
        const deg = ((timeSec * 90 * spd + progress01 * 180) * val) % 360;
        ctx.filter = `hue-rotate(${deg.toFixed(1)}deg)`;
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'shake': {
        const amp = val * 18 * (1 + bassBoost * 0.7);
        const ox = Math.sin(timeSec * 29 * spd) * amp;
        const oy = Math.cos(timeSec * 23 * spd) * amp * 0.7;
        ctx.save();
        ctx.drawImage(srcCanvas, ox - amp * 0.5, oy - amp * 0.5, w + amp, h + amp);
        ctx.restore();
        break;
      }
      case 'pulse': {
        const s = 1 + (Math.abs(Math.sin(timeSec * 4.5 * spd)) * 0.14 + bassBoost * 0.12) * val;
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(s, s);
        ctx.translate(-w / 2, -h / 2);
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'zoom': {
        const s = 1 + progress01 * val * 0.38;
        ctx.save();
        ctx.translate(w / 2, h / 2);
        ctx.scale(s, s);
        ctx.translate(-w / 2, -h / 2);
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'flash': {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.95, val * 0.85 * (1 + bassBoost * 0.35));
        ctx.fillStyle = layer.color || '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'tint': {
        ctx.save();
        ctx.globalCompositeOperation = 'color';
        ctx.globalAlpha = Math.min(0.85, val * 0.65);
        ctx.fillStyle = layer.color || '#f43f5e';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'grain': {
        ctx.save();
        ctx.globalAlpha = Math.min(0.32, val * 0.25);
        const count = Math.round(90 + val * 180);
        for (let i = 0; i < count; i++) {
          const rx = ((Math.sin(i * 12.9898 + timeSec * 19.3) * 43758.5453) % 1 + 1) % 1;
          const ry = ((Math.sin(i * 78.233 + timeSec * 31.7) * 24634.6345) % 1 + 1) % 1;
          ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
          ctx.fillRect(rx * w, ry * h, 2, 2);
        }
        ctx.restore();
        break;
      }
      case 'scanlines': {
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${Math.min(0.55, val * 0.45).toFixed(3)})`;
        for (let y = 0; y < h; y += 4) {
          ctx.fillRect(0, y, w, 2);
        }
        ctx.restore();
        break;
      }
      case 'pixelate': {
        const block = Math.max(2, Math.round(2 + val * 18));
        const sw = Math.max(12, Math.round(w / block));
        const sh = Math.max(8, Math.round(h / block));
        const small = document.createElement('canvas');
        small.width = sw;
        small.height = sh;
        const sctx = small.getContext('2d');
        if (sctx) {
          sctx.drawImage(srcCanvas, 0, 0, sw, sh);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(small, 0, 0, sw, sh, 0, 0, w, h);
          ctx.restore();
        }
        break;
      }
      case 'posterize': {
        ctx.save();
        ctx.filter = `contrast(${(1 + val * 0.85).toFixed(2)}) saturate(${(1 + val * 0.4).toFixed(2)})`;
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      case 'mirror-h': {
        ctx.save();
        ctx.beginPath();
        ctx.rect(w / 2, 0, w / 2, h);
        ctx.clip();
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(srcCanvas, 0, 0, w, h);
        ctx.restore();
        break;
      }
      default:
        break;
    }
  }
}


