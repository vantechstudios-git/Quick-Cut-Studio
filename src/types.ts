export type AspectRatioId = '16:9' | '9:16' | '1:1' | '4:5' | '21:9';
export type FitMode = 'contain' | 'cover' | 'blur-bg';

export type TransitionCategory = 'basis' | 'schieben' | 'wischen' | 'effekte';

export type TransitionType =
  // Basis (8)
  | 'none'
  | 'fade'
  | 'fadeblack'
  | 'fadewhite'
  | 'dissolve'
  | 'hblur'
  | 'fadegrays'
  | 'distance'
  // Schieben (11)
  | 'slideleft'
  | 'slideright'
  | 'slideup'
  | 'slidedown'
  | 'smoothleft'
  | 'smoothright'
  | 'smoothup'
  | 'smoothdown'
  | 'coverleft'
  | 'coverright'
  | 'revealleft'
  // Wischen & Form (19)
  | 'wipeleft'
  | 'wiperight'
  | 'wipeup'
  | 'wipedown'
  | 'wipetl'
  | 'wipetr'
  | 'wipebl'
  | 'wipebr'
  | 'diagtl'
  | 'diagtr'
  | 'diagbl'
  | 'diagbr'
  | 'circleopen'
  | 'circleclose'
  | 'horzopen'
  | 'horzclose'
  | 'vertopen'
  | 'vertclose'
  | 'radial'
  // Effekte (12)
  | 'zoomin'
  | 'pixelize'
  | 'squeezeh'
  | 'squeezev'
  | 'hlwind'
  | 'hrwind'
  | 'circlecrop'
  | 'rectcrop'
  | 'hlslice'
  | 'hrslice'
  | 'vuslice'
  | 'vdslice';

export type ClipAnimationType =
  | 'none'
  | 'fly-left'
  | 'fly-right'
  | 'fly-top'
  | 'fly-bottom'
  | 'slide-fade-left'
  | 'slide-fade-right'
  | 'slide-fade-up'
  | 'slide-fade-down'
  | 'fade'
  | 'pop-bounce'
  | 'zoom-in'
  | 'zoom-out'
  | 'drop-in'
  | 'spin-in'
  | 'swing-in'
  | 'elastic-in'
  | 'shake-in'
  | 'flip-h-in'
  | 'tilt-in';

export type ColorPresetId =
  | 'none'
  | 'noir'
  | 'cinema-warm'
  | 'crisp-cool'
  | 'vintage'
  | 'high-contrast'
  | 'teal-orange'
  | 'pastel-dream'
  | 'sunset-glow'
  | 'moody-dark'
  | 'cyber-night'
  | 'bleach-bypass';

export type SubtitleStyleId = 'classic' | 'box' | 'minimal';
export type PopupAnimationId =
  | 'pop'
  | 'slide-up'
  | 'slide-left'
  | 'slide-right'
  | 'fade'
  | 'zoom-pulse'
  | 'bounce'
  | 'typewriter';
export type PopupThemeId =
  | 'inverted'
  | 'dark-box'
  | 'clean-white'
  | 'accent-red'
  | 'glass-dark'
  | 'neon-cyan'
  | 'sunset'
  | 'emerald'
  | 'gold';
export type PopupTemplateId =
  | 'badge'
  | 'lower-third'
  | 'callout'
  | 'subscribe'
  | 'social'
  | 'quote'
  | 'chapter'
  | 'breaking'
  | 'info-card'
  | 'countdown'
  | 'cta-pill'
  | 'sticker';

export type KeyframeProperty =
  | 'xPct'
  | 'yPct'
  | 'scale'
  | 'rotation'
  | 'opacity'
  | 'brightness'
  | 'contrast'
  | 'saturation'
  | 'vignette'
  | 'blur';
export type KeyframeEasing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out';

export interface ClipKeyframe {
  id: string;
  time: number; // local clip time in seconds
  property: KeyframeProperty;
  value: number;
  easing: KeyframeEasing;
}

export interface AudioFxSettings {
  pan: number; // -1 (L) .. 1 (R)
  bass: number; // -12 .. +12 dB
  mid: number; // -12 .. +12 dB
  treble: number; // -12 .. +12 dB
  pitch: number; // -6 .. +6 semitones
  compressor: boolean;
  voiceEnhance: boolean;
  highPass: boolean;
  echo: number; // 0 .. 1
  reverb: number; // 0 .. 1
  preset?: string;
}

export type ExportFormat = 'mp4' | 'mov' | 'mkv' | 'webm';
export type ExportResolution = '480p' | '720p' | '1080p' | '1440p' | '2160p';
export type ExportFps = 24 | 25 | 30 | 50 | 60;
export type ExportCodec = 'h264' | 'h265' | 'vp9' | 'av1' | 'prores';
export type ExportEncoder = 'auto' | 'nvenc' | 'amf' | 'vaapi' | 'qsv' | 'videotoolbox' | 'cpu';
export type ExportQualityPreset = 'best' | 'high' | 'balanced' | 'compact' | 'tiny';
export type ExportRateControl = 'crf' | 'vbr' | 'cbr';
export type ExportEncoderSpeed = 'fast' | 'balanced' | 'slow';
export type ExportPixelFormat = 'yuv420p' | 'yuv420p10le';
export type ExportAudioCodec = 'aac' | 'opus' | 'mp3' | 'flac' | 'pcm';
export type ExportAudioSampleRate = 44100 | 48000;
export type ExportAudioChannels = 'stereo' | 'mono';
export type ExportPresetId =
  | 'custom'
  | 'youtube-1080'
  | 'youtube-4k'
  | 'tiktok-reels'
  | 'discord-compact'
  | 'archive-master'
  | 'web-webm';

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'audio';
  mimeType: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  url: string;
  previewUrl?: string;
  videoCodec?: string;
  pixFmt?: string;
  serverFile: string;
  thumbnailUrl?: string;
  proxyStatus?: 'none' | 'generating' | 'ready' | 'error';
  proxyProgress?: number;
  proxySize?: number;
}

export interface Track {
  id: string;
  name: string;
  kind: 'video' | 'audio';
  order: number;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  visible: boolean;
}

export interface VideoClip {
  id: string;
  mediaId: string;
  trackId: string;
  name: string;
  kind: 'video';
  start: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
  volume: number;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  xPct: number;
  yPct: number;
  scale: number;
  rotation: number;
  opacity: number;
  transitionIn: TransitionType;
  transitionDuration: number;
  animIn: ClipAnimationType;
  animOut: ClipAnimationType;
  animDuration: number;
  colorPreset: ColorPresetId;
  brightness: number;
  contrast: number;
  saturation: number;
  sharpness: number;
  vignette: number;
  blur?: number;
  hue?: number;
  sepia?: number;
  flipH?: boolean;
  flipV?: boolean;
  invert?: boolean;
  audioDetached?: boolean;
  keyframes?: ClipKeyframe[];
  audioFx?: AudioFxSettings;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  trackId: string;
  name: string;
  kind: 'audio';
  start: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
  volume: number;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  audioFx?: AudioFxSettings;
}

export type TimelineClip = VideoClip | AudioClip;

export interface SubtitleItem {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface SubtitleSettings {
  enabled: boolean;
  style: SubtitleStyleId;
  fontSize: number;
  items: SubtitleItem[];
  showTrack?: boolean;
  trackName?: string;
}

export interface PopupItem {
  id: string;
  start: number;
  end: number;
  text: string;
  subtitle?: string;
  template?: PopupTemplateId;
  accentColor?: string;
  xPct: number;
  yPct: number;
  fontSize: number;
  animDuration: number;
  animation: PopupAnimationId;
  theme: PopupThemeId;
}

export interface ProjectState {
  id: string;
  name: string;
  aspectRatio: AspectRatioId;
  fitMode: FitMode;
  tracks: Track[];
  clips: TimelineClip[];
  subtitles: SubtitleSettings;
  popups: PopupItem[];
  media: MediaAsset[];
}

export interface ExportSettings {
  preset?: ExportPresetId;
  format?: ExportFormat;
  resolution: ExportResolution;
  fps: ExportFps;
  codec: ExportCodec;
  encoder: ExportEncoder;
  qualityPreset?: ExportQualityPreset;
  rateControl?: ExportRateControl;
  crf?: number;
  videoBitrateKbps?: number;
  encoderSpeed?: ExportEncoderSpeed;
  keyframeIntervalSec?: number;
  pixelFormat?: ExportPixelFormat;
  includeAudio?: boolean;
  audioCodec?: ExportAudioCodec;
  audioBitrateKbps?: number;
  audioSampleRate?: ExportAudioSampleRate;
  audioChannels?: ExportAudioChannels;
  normalizeAudio?: boolean;
  includeSubtitles?: boolean;
  fastStart?: boolean;
  filename: string;
}

export interface EncoderAvailability {
  auto: boolean;
  cpu: boolean;
  nvenc: boolean;
  amf: boolean;
  vaapi: boolean;
  qsv: boolean;
  videotoolbox: boolean;
  compiledEncoders?: {
    nvenc: boolean;
    amf: boolean;
    vaapi: boolean;
    qsv: boolean;
    videotoolbox: boolean;
    vp9: boolean;
    av1: boolean;
    prores: boolean;
    opus: boolean;
    mp3: boolean;
    flac: boolean;
  };
  detectedDefault: 'nvenc' | 'amf' | 'vaapi' | 'qsv' | 'videotoolbox' | 'cpu';
  supportedTransitions: string[];
  ffmpegVersion: string;
}

export interface RenderJobStatus {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  fps: number;
  speed: string;
  etaSec: number | null;
  encoderUsed: string;
  message: string;
  error?: string;
  downloadUrl?: string;
  outputSize?: number;
  elapsedSec: number;
  mimeType?: string;
}
