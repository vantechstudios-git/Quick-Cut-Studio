import {
  AspectRatioId,
  AudioFxSettings,
  ClipAnimationType,
  ColorPresetId,
  ExportResolution,
  PopupAnimationId,
  PopupTemplateId,
  PopupThemeId,
  SubtitleStyleId,
  TransitionCategory,
  TransitionType,
} from './types';

export interface AspectRatioSpec {
  id: AspectRatioId;
  label: string;
  previewWidth: number;
  previewHeight: number;
  ratio: number;
}

export const ASPECT_RATIOS: AspectRatioSpec[] = [
  { id: '16:9', label: '16:9', previewWidth: 960, previewHeight: 540, ratio: 16 / 9 },
  { id: '9:16', label: '9:16', previewWidth: 450, previewHeight: 800, ratio: 9 / 16 },
  { id: '1:1', label: '1:1', previewWidth: 640, previewHeight: 640, ratio: 1 },
  { id: '4:5', label: '4:5', previewWidth: 560, previewHeight: 700, ratio: 4 / 5 },
  { id: '21:9', label: '21:9', previewWidth: 960, previewHeight: 412, ratio: 21 / 9 },
];

export const getAspectRatioSpec = (id: AspectRatioId): AspectRatioSpec =>
  ASPECT_RATIOS.find((a) => a.id === id) ?? ASPECT_RATIOS[0];

const clampEvenDim = (n: number | undefined, fallback: number): number => {
  const num = Number.isFinite(n) && (n as number) > 0 ? (n as number) : fallback;
  const clamped = Math.max(160, Math.min(7680, Math.round(num)));
  return clamped % 2 === 0 ? clamped : clamped + 1;
};

export function resolveExportDimensions(
  aspectRatio: AspectRatioId,
  resolution: ExportResolution,
  customWidth?: number,
  customHeight?: number
): { width: number; height: number } {
  if (resolution === 'custom') {
    const def = aspectRatio === '9:16'
      ? { w: 1080, h: 1920 }
      : aspectRatio === '1:1'
        ? { w: 1080, h: 1080 }
        : aspectRatio === '4:5'
          ? { w: 1080, h: 1350 }
          : aspectRatio === '21:9'
            ? { w: 2560, h: 1080 }
            : { w: 1920, h: 1080 };
    return {
      width: clampEvenDim(customWidth, def.w),
      height: clampEvenDim(customHeight, def.h),
    };
  }

  const shortSideMap: Record<Exclude<ExportResolution, 'custom'>, number> = {
    '480p': 480,
    '720p': 720,
    '1080p': 1080,
    '1440p': 1440,
    '2160p': 2160,
    '4320p': 4320,
  };
  const base = shortSideMap[resolution] ?? 1080;

  let w = 1920;
  let h = 1080;
  switch (aspectRatio) {
    case '9:16':
      w = base;
      h = Math.round((base * 16) / 9);
      break;
    case '1:1':
      w = base;
      h = base;
      break;
    case '4:5':
      w = base;
      h = Math.round((base * 5) / 4);
      break;
    case '21:9':
      h = base;
      w = Math.round((base * 21) / 9);
      break;
    case '16:9':
    default:
      h = base;
      w = Math.round((base * 16) / 9);
      break;
  }

  return {
    width: w % 2 === 0 ? w : w + 1,
    height: h % 2 === 0 ? h : h + 1,
  };
}

export interface TransitionDef {
  id: TransitionType;
  label: string;
  category: TransitionCategory;
}

export const TRANSITION_CATEGORIES: { id: TransitionCategory; label: string }[] = [
  { id: 'basis', label: 'Basis' },
  { id: 'schieben', label: 'Schieben' },
  { id: 'wischen', label: 'Wischen & Form' },
  { id: 'effekte', label: 'Effekte' },
];

// 50 Video-Übergänge (8 + 11 + 19 + 12)
export const TRANSITIONS: TransitionDef[] = [
  // Basis (8)
  { id: 'none', label: 'Harter Schnitt', category: 'basis' },
  { id: 'fade', label: 'Überblenden', category: 'basis' },
  { id: 'fadeblack', label: 'Schwarzblende', category: 'basis' },
  { id: 'fadewhite', label: 'Weißblende', category: 'basis' },
  { id: 'dissolve', label: 'Auflösen', category: 'basis' },
  { id: 'hblur', label: 'Unschärfe', category: 'basis' },
  { id: 'fadegrays', label: 'Graustufen-Blende', category: 'basis' },
  { id: 'distance', label: 'Distanz', category: 'basis' },
  // Schieben (11)
  { id: 'slideleft', label: 'Schieben Links', category: 'schieben' },
  { id: 'slideright', label: 'Schieben Rechts', category: 'schieben' },
  { id: 'slideup', label: 'Schieben Oben', category: 'schieben' },
  { id: 'slidedown', label: 'Schieben Unten', category: 'schieben' },
  { id: 'smoothleft', label: 'Weich Links', category: 'schieben' },
  { id: 'smoothright', label: 'Weich Rechts', category: 'schieben' },
  { id: 'smoothup', label: 'Weich Oben', category: 'schieben' },
  { id: 'smoothdown', label: 'Weich Unten', category: 'schieben' },
  { id: 'coverleft', label: 'Überdecken Links', category: 'schieben' },
  { id: 'coverright', label: 'Überdecken Rechts', category: 'schieben' },
  { id: 'revealleft', label: 'Enthüllen Links', category: 'schieben' },
  // Wischen & Form (19)
  { id: 'wipeleft', label: 'Wischen Links', category: 'wischen' },
  { id: 'wiperight', label: 'Wischen Rechts', category: 'wischen' },
  { id: 'wipeup', label: 'Wischen Oben', category: 'wischen' },
  { id: 'wipedown', label: 'Wischen Unten', category: 'wischen' },
  { id: 'wipetl', label: 'Wischen OL', category: 'wischen' },
  { id: 'wipetr', label: 'Wischen OR', category: 'wischen' },
  { id: 'wipebl', label: 'Wischen UL', category: 'wischen' },
  { id: 'wipebr', label: 'Wischen UR', category: 'wischen' },
  { id: 'diagtl', label: 'Diagonal OL', category: 'wischen' },
  { id: 'diagtr', label: 'Diagonal OR', category: 'wischen' },
  { id: 'diagbl', label: 'Diagonal UL', category: 'wischen' },
  { id: 'diagbr', label: 'Diagonal UR', category: 'wischen' },
  { id: 'circleopen', label: 'Kreis öffnen', category: 'wischen' },
  { id: 'circleclose', label: 'Kreis schließen', category: 'wischen' },
  { id: 'horzopen', label: 'Horizontal öffnen', category: 'wischen' },
  { id: 'horzclose', label: 'Horizontal schließen', category: 'wischen' },
  { id: 'vertopen', label: 'Vertikal öffnen', category: 'wischen' },
  { id: 'vertclose', label: 'Vertikal schließen', category: 'wischen' },
  { id: 'radial', label: 'Radial', category: 'wischen' },
  // Effekte (12)
  { id: 'zoomin', label: 'Zoom-In', category: 'effekte' },
  { id: 'pixelize', label: 'Pixeln', category: 'effekte' },
  { id: 'squeezeh', label: 'Quetschen H', category: 'effekte' },
  { id: 'squeezev', label: 'Quetschen V', category: 'effekte' },
  { id: 'hlwind', label: 'Wind Links', category: 'effekte' },
  { id: 'hrwind', label: 'Wind Rechts', category: 'effekte' },
  { id: 'circlecrop', label: 'Kreis-Crop', category: 'effekte' },
  { id: 'rectcrop', label: 'Rechteck-Crop', category: 'effekte' },
  { id: 'hlslice', label: 'Streifen Links', category: 'effekte' },
  { id: 'hrslice', label: 'Streifen Rechts', category: 'effekte' },
  { id: 'vuslice', label: 'Streifen Oben', category: 'effekte' },
  { id: 'vdslice', label: 'Streifen Unten', category: 'effekte' },
];

export const getTransitionLabel = (id: TransitionType): string =>
  TRANSITIONS.find((t) => t.id === id)?.label ?? id;

export interface ClipAnimationDef {
  id: ClipAnimationType;
  label: string;
  group: 'Keine' | 'Einfliegen' | 'Sanft' | 'Dynamik';
}

// 20 Clip-Animationen
export const CLIP_ANIMATIONS: ClipAnimationDef[] = [
  { id: 'none', label: 'Keine', group: 'Keine' },
  { id: 'fly-left', label: 'Einfliegen Links', group: 'Einfliegen' },
  { id: 'fly-right', label: 'Einfliegen Rechts', group: 'Einfliegen' },
  { id: 'fly-top', label: 'Einfliegen Oben', group: 'Einfliegen' },
  { id: 'fly-bottom', label: 'Einfliegen Unten', group: 'Einfliegen' },
  { id: 'slide-fade-left', label: 'Slide-Fade Links', group: 'Sanft' },
  { id: 'slide-fade-right', label: 'Slide-Fade Rechts', group: 'Sanft' },
  { id: 'slide-fade-up', label: 'Slide-Fade Oben', group: 'Sanft' },
  { id: 'slide-fade-down', label: 'Slide-Fade Unten', group: 'Sanft' },
  { id: 'fade', label: 'Sanftes Einblenden', group: 'Sanft' },
  { id: 'pop-bounce', label: 'Pop-Bounce', group: 'Dynamik' },
  { id: 'zoom-in', label: 'Zoom-In', group: 'Dynamik' },
  { id: 'zoom-out', label: 'Zoom-Out', group: 'Dynamik' },
  { id: 'drop-in', label: 'Drop-In', group: 'Dynamik' },
  { id: 'spin-in', label: 'Spin-In', group: 'Dynamik' },
  { id: 'swing-in', label: 'Schwingen', group: 'Dynamik' },
  { id: 'elastic-in', label: 'Elastisch', group: 'Dynamik' },
  { id: 'shake-in', label: 'Wackeln', group: 'Dynamik' },
  { id: 'flip-h-in', label: 'Kippen H', group: 'Dynamik' },
  { id: 'tilt-in', label: 'Neigen', group: 'Dynamik' },
];

export interface ColorPresetDef {
  id: ColorPresetId;
  label: string;
  brightness: number;
  contrast: number;
  saturation: number;
  sharpness: number;
  vignette: number;
  sepia?: number;
  hue?: number;
  blur?: number;
}

export const COLOR_PRESETS: ColorPresetDef[] = [
  { id: 'none', label: 'Original', brightness: 0, contrast: 1, saturation: 1, sharpness: 0, vignette: 0, sepia: 0, hue: 0 },
  { id: 'noir', label: 'Noir', brightness: -0.04, contrast: 1.35, saturation: 0, sharpness: 0.3, vignette: 0.45, sepia: 0, hue: 0 },
  { id: 'cinema-warm', label: 'Kino Warm', brightness: 0.02, contrast: 1.12, saturation: 1.18, sharpness: 0.2, vignette: 0.28, sepia: 0.14, hue: -6 },
  { id: 'crisp-cool', label: 'Klar Kühl', brightness: 0.03, contrast: 1.14, saturation: 0.92, sharpness: 0.45, vignette: 0.12, sepia: 0, hue: 8 },
  { id: 'vintage', label: 'Vintage', brightness: 0.04, contrast: 0.95, saturation: 0.72, sharpness: 0, vignette: 0.5, sepia: 0.38, hue: 0 },
  { id: 'high-contrast', label: 'Kontraststark', brightness: -0.02, contrast: 1.4, saturation: 1.15, sharpness: 0.35, vignette: 0.18, sepia: 0, hue: 0 },
  { id: 'teal-orange', label: 'Teal & Orange', brightness: 0.01, contrast: 1.22, saturation: 1.28, sharpness: 0.25, vignette: 0.3, sepia: 0.1, hue: -12 },
  { id: 'pastel-dream', label: 'Pastell', brightness: 0.1, contrast: 0.86, saturation: 0.82, sharpness: 0, vignette: 0.08, sepia: 0.08, hue: 14 },
  { id: 'sunset-glow', label: 'Sonnenuntergang', brightness: 0.03, contrast: 1.1, saturation: 1.38, sharpness: 0.1, vignette: 0.32, sepia: 0.28, hue: -18 },
  { id: 'moody-dark', label: 'Moody Dunkel', brightness: -0.1, contrast: 1.28, saturation: 0.75, sharpness: 0.25, vignette: 0.6, sepia: 0.05, hue: 6 },
  { id: 'cyber-night', label: 'Nachtlicht', brightness: -0.04, contrast: 1.32, saturation: 1.45, sharpness: 0.4, vignette: 0.42, sepia: 0, hue: 36 },
  { id: 'bleach-bypass', label: 'Bleach Bypass', brightness: 0.02, contrast: 1.52, saturation: 0.42, sharpness: 0.55, vignette: 0.28, sepia: 0, hue: 0 },
];

export const SUBTITLE_STYLES: { id: SubtitleStyleId; label: string }[] = [
  { id: 'classic', label: 'Klassisch' },
  { id: 'box', label: 'Box' },
  { id: 'minimal', label: 'Minimal' },
];

export const POPUP_ANIMATIONS: { id: PopupAnimationId; label: string }[] = [
  { id: 'pop', label: 'Pop' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'slide-up', label: 'Hochschieben' },
  { id: 'slide-left', label: 'Links rein' },
  { id: 'slide-right', label: 'Rechts rein' },
  { id: 'fade', label: 'Überblenden' },
  { id: 'zoom-pulse', label: 'Zoom-Puls' },
  { id: 'typewriter', label: 'Schreibmaschine' },
];

export const POPUP_THEMES: { id: PopupThemeId; label: string; bg: string; text: string; border: string; accent: string }[] = [
  { id: 'inverted', label: 'Invertiert', bg: '#f4f4f5', text: '#09090b', border: 'rgba(24,24,27,0.2)', accent: '#f43f5e' },
  { id: 'dark-box', label: 'Dunkel', bg: 'rgba(15,15,20,0.92)', text: '#f4f4f5', border: 'rgba(255,255,255,0.12)', accent: '#f43f5e' },
  { id: 'glass-dark', label: 'Glas Dunkel', bg: 'rgba(18,18,28,0.68)', text: '#f4f4f8', border: 'rgba(255,255,255,0.2)', accent: '#818cf8' },
  { id: 'clean-white', label: 'Weiß', bg: '#ffffff', text: '#111827', border: 'rgba(17,24,39,0.15)', accent: '#2563eb' },
  { id: 'accent-red', label: 'Studio Rose', bg: '#e11d48', text: '#ffffff', border: 'rgba(255,255,255,0.22)', accent: '#fda4af' },
  { id: 'neon-cyan', label: 'Neon Cyan', bg: 'rgba(8,24,36,0.9)', text: '#ecfeff', border: 'rgba(34,211,238,0.65)', accent: '#22d3ee' },
  { id: 'sunset', label: 'Sonnenuntergang', bg: 'rgba(42,16,28,0.92)', text: '#fff1f2', border: 'rgba(251,146,60,0.6)', accent: '#fb923c' },
  { id: 'emerald', label: 'Smaragd', bg: 'rgba(9,32,26,0.92)', text: '#ecfdf5', border: 'rgba(52,211,153,0.55)', accent: '#34d399' },
  { id: 'gold', label: 'Gold Edition', bg: 'rgba(26,20,10,0.94)', text: '#fef3c7', border: 'rgba(251,191,36,0.65)', accent: '#fbbf24' },
];

export interface PopupTemplateDef {
  id: PopupTemplateId;
  label: string;
  desc: string;
  defaultText: string;
  defaultSubtitle?: string;
  xPct: number;
  yPct: number;
  fontSize: number;
  duration: number;
  animation: PopupAnimationId;
  theme: PopupThemeId;
  accentColor?: string;
}

export const POPUP_TEMPLATES: PopupTemplateDef[] = [
  {
    id: 'badge',
    label: 'Badge',
    desc: 'Kompaktes Label',
    defaultText: 'HIGHLIGHT',
    xPct: 50,
    yPct: 80,
    fontSize: 22,
    duration: 3.2,
    animation: 'pop',
    theme: 'inverted',
  },
  {
    id: 'lower-third',
    label: 'Lower Third',
    desc: 'Name & Rolle links unten',
    defaultText: 'Max Mustermann',
    defaultSubtitle: 'Creator · Vantech Studios',
    xPct: 26,
    yPct: 82,
    fontSize: 22,
    duration: 4.5,
    animation: 'slide-left',
    theme: 'glass-dark',
    accentColor: '#f43f5e',
  },
  {
    id: 'subscribe',
    label: 'Abonnieren',
    desc: 'YouTube Call-to-Action',
    defaultText: 'ABONNIEREN',
    defaultSubtitle: 'Glocke aktivieren',
    xPct: 50,
    yPct: 82,
    fontSize: 20,
    duration: 4.0,
    animation: 'bounce',
    theme: 'accent-red',
  },
  {
    id: 'social',
    label: 'Social Handle',
    desc: '@username Einblendung',
    defaultText: '@vantechstudios',
    defaultSubtitle: 'Instagram · TikTok · X',
    xPct: 24,
    yPct: 16,
    fontSize: 18,
    duration: 4.0,
    animation: 'slide-right',
    theme: 'dark-box',
    accentColor: '#38bdf8',
  },
  {
    id: 'callout',
    label: 'Callout / Tipp',
    desc: 'Wichtiger Hinweis',
    defaultText: 'Pro-Tipp',
    defaultSubtitle: 'Hier klicken für mehr Details',
    xPct: 72,
    yPct: 24,
    fontSize: 19,
    duration: 3.8,
    animation: 'pop',
    theme: 'neon-cyan',
  },
  {
    id: 'chapter',
    label: 'Kapitel',
    desc: 'Abschnitt-Titelkarte',
    defaultText: 'Kapitel 01',
    defaultSubtitle: 'Einleitung & Setup',
    xPct: 50,
    yPct: 50,
    fontSize: 28,
    duration: 3.0,
    animation: 'fade',
    theme: 'glass-dark',
  },
  {
    id: 'breaking',
    label: 'Eilmeldung',
    desc: 'Markanter News-Banner',
    defaultText: 'NEU',
    defaultSubtitle: 'Großes Studio-Update ist live',
    xPct: 50,
    yPct: 86,
    fontSize: 20,
    duration: 4.5,
    animation: 'slide-up',
    theme: 'accent-red',
  },
  {
    id: 'quote',
    label: 'Zitat',
    desc: 'Edle Zitat-Karte',
    defaultText: '„Qualität steckt im Detail.“',
    defaultSubtitle: '— Vantech Studios',
    xPct: 50,
    yPct: 52,
    fontSize: 24,
    duration: 4.5,
    animation: 'fade',
    theme: 'gold',
  },
  {
    id: 'info-card',
    label: 'Info-Karte',
    desc: 'Fakten & Werte',
    defaultText: '4K · 60 FPS',
    defaultSubtitle: 'Hardware-beschleunigter Export',
    xPct: 76,
    yPct: 78,
    fontSize: 20,
    duration: 4.0,
    animation: 'slide-right',
    theme: 'dark-box',
    accentColor: '#34d399',
  },
  {
    id: 'countdown',
    label: 'Teaser / Timer',
    desc: 'Spannungselement',
    defaultText: '00:03',
    defaultSubtitle: 'GLEICH GEHTS LOS',
    xPct: 50,
    yPct: 48,
    fontSize: 38,
    duration: 3.0,
    animation: 'zoom-pulse',
    theme: 'sunset',
  },
  {
    id: 'cta-pill',
    label: 'Link / Promo',
    desc: 'Link in Beschreibung',
    defaultText: 'Link in der Beschreibung',
    xPct: 50,
    yPct: 84,
    fontSize: 18,
    duration: 4.0,
    animation: 'slide-up',
    theme: 'clean-white',
  },
  {
    id: 'sticker',
    label: 'Sticker',
    desc: 'Verspieltes Akzent-Badge',
    defaultText: 'WOAH!',
    xPct: 78,
    yPct: 22,
    fontSize: 24,
    duration: 2.4,
    animation: 'bounce',
    theme: 'emerald',
  },
];

export const DEFAULT_AUDIO_FX: AudioFxSettings = {
  pan: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  pitch: 0,
  compressor: false,
  voiceEnhance: false,
  highPass: false,
  echo: 0,
  reverb: 0,
  preset: 'original',
};

export function resolveAudioFx(fx?: Partial<AudioFxSettings>): AudioFxSettings {
  return { ...DEFAULT_AUDIO_FX, ...(fx ?? {}) };
}

export interface AudioFxPreset {
  id: string;
  label: string;
  fx: Partial<AudioFxSettings>;
}

export const AUDIO_FX_PRESETS: AudioFxPreset[] = [
  { id: 'original', label: 'Original', fx: { ...DEFAULT_AUDIO_FX } },
  { id: 'podcast', label: 'Podcast', fx: { bass: 2.5, mid: 2, treble: 3, compressor: true, voiceEnhance: true, highPass: true, echo: 0, reverb: 0, pitch: 0 } },
  { id: 'radio', label: 'Radio', fx: { bass: -3, mid: 5, treble: 2, compressor: true, highPass: true, echo: 0, reverb: 0.08, pitch: 0 } },
  { id: 'bass-boost', label: 'Bass Boost', fx: { bass: 8, mid: -1, treble: 1, compressor: true, voiceEnhance: false, highPass: false, echo: 0, reverb: 0, pitch: 0 } },
  { id: 'warm', label: 'Warm Kino', fx: { bass: 3, mid: 0, treble: -2, compressor: false, reverb: 0.22, echo: 0, highPass: false, pitch: 0 } },
  { id: 'hall', label: 'Halle / Raum', fx: { bass: 1, mid: 0, treble: 1, reverb: 0.72, echo: 0.35, compressor: false, highPass: false, pitch: 0 } },
  { id: 'echo', label: 'Echo-FX', fx: { echo: 0.65, reverb: 0.25, bass: 0, mid: 0, treble: 1, compressor: false, highPass: false, pitch: 0 } },
  { id: 'deep', label: 'Tiefe Stimme', fx: { pitch: -3, bass: 3, mid: 1, treble: 0, compressor: true, highPass: false, echo: 0, reverb: 0.1 } },
];

export const formatTimecode = (
  seconds: number,
  mode: 'centis' | 'frames' = 'centis',
  fps = 30
): string => {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (mode === 'frames') {
    const safeFps = Math.max(1, Math.round(Number.isFinite(fps) ? fps : 30));
    const totalFrames = Math.max(0, Math.round(safe * safeFps));
    const frames = totalFrames % safeFps;
    const totalSecs = Math.floor(totalFrames / safeFps);
    const secs = totalSecs % 60;
    const totalMins = Math.floor(totalSecs / 60);
    const mins = totalMins % 60;
    const hours = Math.floor(totalMins / 60);
    const ff = String(frames).padStart(2, '0');
    const ss = String(secs).padStart(2, '0');
    const mm = String(mins).padStart(2, '0');
    return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}:${ff}` : `${mm}:${ss}:${ff}`;
  }
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
};

export const formatDurationShort = (seconds: number): string => {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (safe < 60) return `${safe.toFixed(1)}s`;
  const m = Math.floor(safe / 60);
  const s = Math.round(safe % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(value >= 100 || i === 0 ? 0 : 1)} ${units[i]}`;
};

export const MIN_CLIP_SPEED = 0.25;
export const MAX_CLIP_SPEED = 20;
export const MAX_PREVIEW_PLAYBACK_RATE = 16;
export const CLIP_SPEED_PRESETS = [0.5, 1, 2, 4, 8, 15, 20] as const;

export const clampClipSpeed = (speed: number): number => {
  const safe = Number.isFinite(speed) ? speed : 1;
  return Math.max(MIN_CLIP_SPEED, Math.min(MAX_CLIP_SPEED, safe));
};

export const getClipDuration = (clip: { trimStart: number; trimEnd: number; speed: number }): number => {
  const sourceLen = Math.max(0.1, clip.trimEnd - clip.trimStart);
  const speed = clampClipSpeed(clip.speed || 1);
  return sourceLen / speed;
};

export const getProjectDuration = (project: {
  clips: { start: number; trimStart: number; trimEnd: number; speed: number }[];
  subtitles: { items: { end: number }[] };
  popups: { end: number }[];
}): number => {
  let maxEnd = 0;
  for (const c of project.clips) {
    maxEnd = Math.max(maxEnd, c.start + getClipDuration(c));
  }
  for (const s of project.subtitles.items) {
    maxEnd = Math.max(maxEnd, s.end);
  }
  for (const p of project.popups) {
    maxEnd = Math.max(maxEnd, p.end);
  }
  return Math.max(0, maxEnd);
};
