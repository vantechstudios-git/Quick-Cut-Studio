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

export interface KeyframePrefabEntry {
  time: number; // seconds relative to clip start
  tNorm: number; // 0 .. 1 normalized to sourceDuration
  property: KeyframeProperty;
  value: number;
  easing: KeyframeEasing;
}

export interface KeyframePrefab {
  id: string;
  name: string;
  sourceDuration: number;
  properties: KeyframeProperty[];
  keyframes: KeyframePrefabEntry[];
  createdAt: string;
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
  denoise?: number; // 0 .. 1 (FFmpeg afftdn)
  deesser?: number; // 0 .. 1 (FFmpeg deesser)
  preset?: string;
}

export type ClipBlendMode =
  | 'source-over'
  | 'screen'
  | 'multiply'
  | 'overlay'
  | 'lighten'
  | 'darken'
  | 'color-dodge'
  | 'hard-light';

export type MaskShape = 'none' | 'rect' | 'circle' | 'ellipse' | 'linear';

export interface ClipMaskSettings {
  enabled: boolean;
  shape: MaskShape;
  xPct: number; // 0 .. 100
  yPct: number; // 0 .. 100
  widthPct: number; // 5 .. 150
  heightPct: number; // 5 .. 150
  feather: number; // 0 .. 1
  rotation: number; // -180 .. 180
  invert: boolean;
}

export interface ClipShadowSettings {
  enabled: boolean;
  color: string; // Hex color, e.g. '#000000'
  opacity: number; // 0 .. 1
  blur: number; // 0 .. 120 px at 1080p reference
  offsetX: number; // -150 .. 150 px at 1080p reference
  offsetY: number; // -150 .. 150 px at 1080p reference
  spread: number; // 0 .. 80 px at 1080p reference
}

export interface LutRef {
  id: string;
  name: string;
  serverFile: string;
  intensity: number; // 0 .. 1
  size?: number;
}

export type WorkspacePreset = 'edit' | 'color' | 'audio' | 'effects';
export type PreviewQuality = 1 | 0.5 | 0.25;

export type ExportFormat = 'mp4' | 'mov' | 'mkv' | 'webm';
export type ExportResolution = '480p' | '720p' | '1080p' | '1440p' | '2160p' | '4320p' | 'custom';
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

export type StudioMode = 'cut' | 'effects' | 'transitions';

export type ChromaKeyMode = 'green' | 'blue' | 'black' | 'custom';

export interface ChromaKeySettings {
  enabled: boolean;
  mode: ChromaKeyMode;
  colorHex: string;
  similarity: number; // 0.01 .. 1.0
  smoothness: number; // 0.0 .. 1.0
  spillSuppression: number; // 0.0 .. 1.0
  edgeFeather: number; // 0.0 .. 1.0
  invertMask: boolean;
  showMask: boolean;
}

export interface ColorWheelValues {
  r: number; // -1 .. 1
  g: number; // -1 .. 1
  b: number; // -1 .. 1
  master: number; // -1 .. 1
}

export interface ProColorGrade {
  enabled: boolean;
  exposure: number; // -2 .. 2
  temperature: number; // -1 .. 1 (cool .. warm)
  tint: number; // -1 .. 1 (green .. magenta)
  highlights: number; // -1 .. 1
  shadows: number; // -1 .. 1
  whites: number; // -1 .. 1
  blacks: number; // -1 .. 1
  vibrance: number; // -1 .. 1
  lift: ColorWheelValues;
  gamma: ColorWheelValues;
  gain: ColorWheelValues;
  curveBlack: number; // 0 .. 0.45
  curveMid: number; // 0.15 .. 0.85
  curveWhite: number; // 0.55 .. 1.0
}

export interface CropZoomRect {
  x: number; // 0 .. 1
  y: number; // 0 .. 1
  w: number; // 0.05 .. 1
  h: number; // 0.05 .. 1
}

export interface CropZoomSettings {
  enabled: boolean;
  cropLeft: number; // 0 .. 0.45
  cropRight: number; // 0 .. 0.45
  cropTop: number; // 0 .. 0.45
  cropBottom: number; // 0 .. 0.45
  cropSoftness: number; // 0 .. 1
  cornerRadius: number; // 0 .. 0.4
  dynamicZoomEnabled: boolean;
  dynamicZoomEasing: KeyframeEasing;
  startBox: CropZoomRect;
  endBox: CropZoomRect;
}

export type VolumeKeyframeMode = 'smooth' | 'cut';

export interface VolumeKeyframe {
  id: string;
  time: number; // local clip time in seconds
  volume: number; // 0 .. 2
  mode: VolumeKeyframeMode;
}

export type TimelineMarkerColor =
  | 'rose'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'pink'
  | 'cyan'
  | 'lime'
  | 'orange'
  | 'zinc';

export interface TimelineMarker {
  id: string;
  time: number;
  color: TimelineMarkerColor;
  label: string;
}

export type EffectBlendMode = 'screen' | 'lighter' | 'overlay' | 'normal';

export type EffectLayerType =
  | 'sun-flare'
  | 'lens-flare'
  | 'god-rays'
  | 'shockwave'
  | 'particles'
  | 'lightning'
  | 'audio-bars'
  | 'audio-ring'
  | 'audio-wave'
  | 'glow'
  | 'chromatic'
  | 'glitch'
  | 'vignette'
  | 'blur'
  | 'sharpen'
  | 'hue-shift'
  | 'shake'
  | 'pulse'
  | 'zoom'
  | 'flash'
  | 'grain'
  | 'tint'
  | 'pixelate'
  | 'posterize'
  | 'scanlines'
  | 'contrast-pop'
  | 'mirror-h';

export type EffectLayerKeyframeProperty =
  | 'intensity'
  | 'speed'
  | 'posX'
  | 'posY'
  | 'scale'
  | 'rotation'
  | 'count'
  | 'audioSensitivity';

export interface EffectLayerKeyframe {
  id: string;
  timePct: number; // 0 .. 100
  value: number; // For 'intensity' (legacy/default): multiplier 0 .. 1; for other props: absolute value
  easing: KeyframeEasing;
  property?: EffectLayerKeyframeProperty;
}

export interface EffectLayer {
  id: string;
  type: EffectLayerType;
  label: string;
  enabled: boolean;
  intensity: number; // 0 .. 1
  color?: string;
  color2?: string;
  speed?: number; // 0.1 .. 4
  posX?: number; // 0 .. 100 (%)
  posY?: number; // 0 .. 100 (%)
  scale?: number; // 0.2 .. 3.0
  count?: number; // bars / particles / rays / bolts
  rotation?: number; // -180 .. 180 deg
  blendMode?: EffectBlendMode;
  audioReactive?: boolean;
  audioSensitivity?: number; // 0 .. 2
  keyframes: EffectLayerKeyframe[];
}

export interface CustomEffectDef {
  id: string;
  name: string;
  category: 'VFX' | 'Audio' | 'Kino' | 'Glow' | 'Glitch' | 'Retro' | 'Dynamik' | 'Farbe' | 'Eigenes';
  description: string;
  accentHex: string;
  isBuiltIn?: boolean;
  animation?: ClipAnimationType;
  durationHint?: number;
  layers: EffectLayer[];
  createdAt: number;
}

export interface AppliedEffectInstance {
  id: string;
  effectId: string;
  name: string;
  intensity: number; // 0 .. 1
  enabled: boolean;
}

export type CustomTransitionBase =
  | 'fade'
  | 'slide'
  | 'wipe'
  | 'zoom'
  | 'spin'
  | 'blur'
  | 'flash'
  | 'iris'
  | 'split'
  | 'glitch'
  | 'swirl';

export type CustomTransitionDirection = 'left' | 'right' | 'up' | 'down' | 'center';

export type TransitionKeyframeProperty = 'softness' | 'blur' | 'glow' | 'zoom' | 'rotate' | 'shake';

export interface TransitionParamKeyframe {
  id: string;
  timePct: number; // 0 .. 100
  property: TransitionKeyframeProperty;
  value: number;
  easing: KeyframeEasing;
}

export interface CustomTransitionDef {
  id: string;
  name: string;
  category: 'Sanft' | 'Dynamik' | 'Glitch' | 'Kino' | 'Licht' | 'Eigenes';
  description: string;
  accentHex: string;
  isBuiltIn?: boolean;
  base: CustomTransitionBase;
  direction: CustomTransitionDirection;
  easing: KeyframeEasing;
  duration: number; // 0.2 .. 3.0
  softness: number; // 0 .. 1
  blur: number; // 0 .. 1
  glow: number; // 0 .. 1
  glowColor: string;
  zoom: number; // 0 .. 1
  rotate: number; // -1 .. 1
  shake: number; // 0 .. 1
  keyframes?: TransitionParamKeyframe[];
  createdAt: number;
}

export interface MediaAsset {
  id: string;
  name: string;
  type: 'video' | 'audio' | 'image';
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
  offline?: boolean;
  isLinked?: boolean;
  sourcePath?: string;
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
  customTransitionId?: string;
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
  volumeKeyframes?: VolumeKeyframe[];
  audioFx?: AudioFxSettings;
  chromaKey?: ChromaKeySettings;
  proGrade?: ProColorGrade;
  cropZoom?: CropZoomSettings;
  appliedEffects?: AppliedEffectInstance[];
  groupId?: string;
  isAdjustmentLayer?: boolean;
  blendMode?: ClipBlendMode;
  mask?: ClipMaskSettings;
  shadow?: ClipShadowSettings;
  lut?: LutRef;
  isReversed?: boolean;
  isFreezeFrame?: boolean;
  stabilizedFrom?: string;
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
  volumeKeyframes?: VolumeKeyframe[];
  groupId?: string;
}

export type TimelineClip = VideoClip | AudioClip;

export interface SubtitleItem {
  id: string;
  start: number;
  end: number;
  text: string;
  groupId?: string;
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
  trackId?: string;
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
  shadow?: ClipShadowSettings;
  groupId?: string;
}

export interface ProjectState {
  id: string;
  name: string;
  aspectRatio: AspectRatioId;
  fitMode: FitMode;
  resolution?: ExportResolution;
  customWidth?: number;
  customHeight?: number;
  fps?: ExportFps;
  tracks: Track[];
  clips: TimelineClip[];
  subtitles: SubtitleSettings;
  popups: PopupItem[];
  media: MediaAsset[];
  markers?: TimelineMarker[];
  inPoint?: number | null;
  outPoint?: number | null;
  luts?: LutRef[];
}

export interface ExportSettings {
  preset?: ExportPresetId;
  format?: ExportFormat;
  resolution: ExportResolution;
  customWidth?: number;
  customHeight?: number;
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
  rangeOnly?: boolean;
  rangeStart?: number;
  rangeEnd?: number;
  filename: string;
  outputDir?: string;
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
  systemMemory?: {
    totalMb: number;
    freeMb: number;
  };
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
  savedPath?: string;
  outputSize?: number;
  elapsedSec: number;
  mimeType?: string;
}
