import {
  AspectRatioId,
  ClipAnimationType,
  ColorPresetId,
  PopupAnimationId,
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
  { id: 'slide-up', label: 'Hochschieben' },
  { id: 'fade', label: 'Überblenden' },
  { id: 'zoom-pulse', label: 'Zoom-Puls' },
  { id: 'typewriter', label: 'Schreibmaschine' },
];

export const POPUP_THEMES: { id: PopupThemeId; label: string; bg: string; text: string; border: string }[] = [
  { id: 'inverted', label: 'Invertiert', bg: '#f4f4f5', text: '#09090b', border: '#18181b' },
  { id: 'dark-box', label: 'Dunkel', bg: 'rgba(15,15,18,0.9)', text: '#f4f4f5', border: '#27272a' },
  { id: 'clean-white', label: 'Weiß', bg: '#ffffff', text: '#111827', border: '#27272a' },
  { id: 'accent-red', label: 'Rot-Akzent', bg: '#dc2626', text: '#ffffff', border: '#991b1b' },
];

export const formatTimecode = (seconds: number): string => {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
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

export const getClipDuration = (clip: { trimStart: number; trimEnd: number; speed: number }): number => {
  const sourceLen = Math.max(0.1, clip.trimEnd - clip.trimStart);
  const speed = Math.max(0.25, Math.min(4, clip.speed || 1));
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
