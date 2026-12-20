import type {
  ClipAnimationType,
  ClipKeyframe,
  CropZoomRect,
  CropZoomSettings,
  CustomTransitionDef,
  EffectLayer,
  KeyframeEasing,
  KeyframeProperty,
  PopupItem,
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

export function evaluateEffectLayerIntensity(layer: EffectLayer, progress01: number): number {
  if (!layer.enabled) return 0;
  const base = Math.max(0, Math.min(1, layer.intensity));
  const kfs = layer.keyframes;
  if (!kfs || kfs.length === 0) return base;
  const pct = Math.max(0, Math.min(100, progress01 * 100));
  const sorted = [...kfs].sort((a, b) => a.timePct - b.timePct);
  if (pct <= sorted[0].timePct) return base * sorted[0].value;
  if (pct >= sorted[sorted.length - 1].timePct) return base * sorted[sorted.length - 1].value;
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (pct >= a.timePct && pct <= b.timePct) {
      const span = Math.max(0.001, b.timePct - a.timePct);
      const t = applyKfEasing((pct - a.timePct) / span, b.easing || 'ease-in-out');
      return base * (a.value + (b.value - a.value) * t);
    }
  }
  return base;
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
  const blurPx = peak * (def.blur || 0) * 22;
  const shakeAmp = peak * (def.shake || 0) * 24;
  const shakeX = shakeAmp > 0.2 ? Math.sin(p * 62.8) * shakeAmp : 0;
  const shakeY = shakeAmp > 0.2 ? Math.cos(p * 47.1) * shakeAmp * 0.65 : 0;
  const zoomBoost = peak * (def.zoom || 0) * 0.65;
  const rotRad = (def.rotate || 0) * Math.PI * (p < 0.5 ? e * 2 : (1 - e) * -2) * 0.5;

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
      drawWithFx(ctx, drawTo, 0, 0, 1, 0, def.softness > 0.3 ? Math.min(1, e * 1.4) : 1);
      ctx.restore();
      break;
    }
    case 'zoom': {
      drawWithFx(ctx, drawFrom, 0, 0, 1 + e * (0.4 + def.zoom * 0.9), 0, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 0.72 + e * 0.28, 0, e);
      break;
    }
    case 'spin': {
      const spinAngle = (def.rotate || 0.7) * Math.PI * 1.4;
      drawWithFx(ctx, drawFrom, 0, 0, 1 + e * 0.3, e * spinAngle, 1 - e);
      drawWithFx(ctx, drawTo, 0, 0, 0.8 + e * 0.2, -(1 - e) * spinAngle, e);
      break;
    }
    case 'swirl': {
      const ang = (def.rotate || 0.8) * Math.PI * 2;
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
      if (def.glow > 0.05) {
        ctx.save();
        ctx.strokeStyle = def.glowColor || '#ffffff';
        ctx.globalAlpha = peak * def.glow * 0.85;
        ctx.lineWidth = Math.max(2, 18 * def.softness);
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
        const offset = Math.sin(p * 40 + i * 7.1) * peak * (w * 0.09) * (0.4 + def.shake);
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
  if (def.glow > 0.02 || def.base === 'flash') {
    const glowAmt = def.base === 'flash' ? peak * Math.max(0.55, def.glow) : peak * def.glow * 0.7;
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

/**
 * Renders active modular Quick Effect layers onto a Canvas2D context (for both live PreviewCanvas
 * and the EffectCreator preview stage).
 */
export function applyCustomEffectsOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  layers: EffectLayer[],
  progress01: number,
  globalIntensity = 1,
  timeSec = 0
): void {
  const srcCanvas = ctx.canvas;
  for (const layer of layers) {
    if (!layer.enabled) continue;
    const val = evaluateEffectLayerIntensity(layer, progress01) * globalIntensity;
    if (val <= 0.01) continue;
    const spd = layer.speed ?? 1;

    switch (layer.type) {
      case 'glow': {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = Math.min(0.85, val * 0.65);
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
        const shift = Math.max(1, val * 12);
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
          const xOff = seed * val * w * 0.08;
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
        const amp = val * 18;
        const ox = Math.sin(timeSec * 29 * spd) * amp;
        const oy = Math.cos(timeSec * 23 * spd) * amp * 0.7;
        ctx.save();
        ctx.drawImage(srcCanvas, ox - amp * 0.5, oy - amp * 0.5, w + amp, h + amp);
        ctx.restore();
        break;
      }
      case 'pulse': {
        const s = 1 + Math.abs(Math.sin(timeSec * 4.5 * spd)) * val * 0.14;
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
        ctx.globalAlpha = Math.min(0.95, val * 0.85);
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

