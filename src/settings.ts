import type {
  AspectRatioId,
  ExportCodec,
  ExportEncoder,
  ExportFormat,
  ExportFps,
  ExportQualityPreset,
  ExportResolution,
  FitMode,
} from './types';

export type HotkeyAction =
  // Wiedergabe
  | 'playPause'
  | 'stepBack'
  | 'stepForward'
  | 'jumpStart'
  | 'jumpEnd'
  | 'toggleMasterMute'
  | 'toggleFullscreen'
  // Schnitt & Timeline
  | 'split'
  | 'razor'
  | 'delete'
  | 'duplicate'
  | 'undo'
  | 'selectAll'
  | 'detachAudio'
  | 'toggleFade'
  | 'openCropZoom'
  | 'resetTransform'
  | 'addMarker'
  | 'addVideoTrack'
  | 'addAudioTrack'
  // Werkzeuge & Overlays
  | 'takeScreenshot'
  | 'openRecorder'
  | 'toggleMixer'
  | 'addPopup'
  | 'addSubtitle'
  | 'openChromaKey'
  | 'openColorGrading'
  // Ansicht & Panels
  | 'toggleSnap'
  | 'zoomIn'
  | 'zoomOut'
  | 'toggleMediaPanel'
  | 'toggleInspectorPanel'
  | 'toggleTimelinePanel'
  // Studio & Projekt
  | 'switchStudioCut'
  | 'switchStudioEffects'
  | 'switchStudioTransitions'
  | 'saveProject'
  | 'quickSaveLocal'
  | 'openImport'
  | 'openExport'
  | 'openSettings';

export type AccentId = 'rose' | 'indigo' | 'teal' | 'amber' | 'sky' | 'violet' | 'custom';
export type SurfaceThemeId = 'midnight' | 'obsidian' | 'slate' | 'espresso' | 'custom';
export type RadiusId = 'sharp' | 'studio' | 'soft';
export type ShadowDepthId = 'subtle' | 'normal' | 'deep';
export type DesignStyleId =
  | 'round'
  | 'square'
  | 'compact'
  | 'futuristic'
  | 'win11'
  | 'win7'
  | 'macos'
  | 'industrial'
  | 'overprofessional';
export type PanelKey = 'media' | 'preview' | 'inspector';
export type PlaybackEndBehavior = 'stop-reset' | 'loop' | 'stop-end';

export interface DesignStyleSpec {
  id: DesignStyleId;
  label: string;
  shortDesc: string;
  badge: string;
}

export const DESIGN_STYLE_SPECS: DesignStyleSpec[] = [
  { id: 'round', label: 'Rund', shortDesc: 'Rahmenlose, schwebende Studio-Karten mit weichen Radien', badge: '22px' },
  { id: 'square', label: 'Eckig', shortDesc: '0px Präzisionskanten, hartes Raster & Offset-Schatten', badge: '0px' },
  { id: 'compact', label: 'Compact', shortDesc: 'Randlos ohne Außen- & Panel-Abstände, maximale Fläche', badge: '0px Gap' },
  { id: 'futuristic', label: 'Futuristisch', shortDesc: 'Abgeschrägte HUD-Panels, Cyber-Grid & Neon-Leuchten', badge: 'HUD' },
  { id: 'win11', label: 'Windows 11', shortDesc: 'Mica-Acryl, obere Lichtkanten & Fluent-Akzentlinien', badge: 'Fluent' },
  { id: 'win7', label: 'Windows 7', shortDesc: 'Aero-Glas, Aurora-Backdrop & Glanz-Buttons', badge: 'Aero' },
  { id: 'macos', label: 'MacOS', shortDesc: 'Randlose Vibrancy-Leisten, Hairlines & Pill-Controls', badge: 'Vibrancy' },
  { id: 'industrial', label: 'Industrial', shortDesc: 'Gebürsteter Stahl, Ecknieten, Hardware-Tasten & Mono', badge: 'Rack' },
  { id: 'overprofessional', label: 'Overprofessional', shortDesc: 'Randloses Mattgrau ohne Schatten à la DaVinci / Avid', badge: 'Broadcast' },
];

export interface DesignSettings {
  style: DesignStyleId;
  accent: AccentId;
  customAccentHex?: string;
  surface: SurfaceThemeId;
  customSurfaceHex?: string;
  radius: RadiusId;
  shadowDepth: ShadowDepthId;
  uiScale: number;
  reducedMotion: boolean;
  showShortcutHints: boolean;
}

export interface LayoutSettings {
  panelOrder: [PanelKey, PanelKey, PanelKey];
  headerPosition: 'top' | 'bottom';
  timelinePosition: 'bottom' | 'top';
  mediaWidth: number;
  inspectorWidth: number;
  timelineHeight: number;
  panelGap: number;
  showMedia: boolean;
  showInspector: boolean;
  showTimeline: boolean;
  showTransport: boolean;
}

export interface WorkflowSettings {
  defaultAspectRatio: AspectRatioId;
  defaultFitMode: FitMode;
  defaultPxPerSec: number;
  defaultSnapping: boolean;
  autoPlaceFirstImport: boolean;
  stepSeconds: number;
  playbackEndBehavior: PlaybackEndBehavior;
  defaultExportFormat: ExportFormat;
  defaultExportResolution: ExportResolution;
  defaultExportFps: ExportFps;
  defaultExportCodec: ExportCodec;
  defaultExportEncoder: ExportEncoder;
  defaultExportQuality: ExportQualityPreset;
  renderEngine: 'webgl2' | 'canvas2d';
  autoGenerateProxy: boolean;
}

export interface AppSettings {
  hotkeys: Record<HotkeyAction, string>;
  design: DesignSettings;
  layout: LayoutSettings;
  workflow: WorkflowSettings;
}

export const SETTINGS_STORAGE_KEY = 'quickcut.settings.v1';

export type HotkeyCategory = 'Wiedergabe' | 'Schnitt' | 'Werkzeuge' | 'Ansicht' | 'Studio';

export interface HotkeyMeta {
  id: HotkeyAction;
  label: string;
  description: string;
  category: HotkeyCategory;
}

export const HOTKEY_META: HotkeyMeta[] = [
  // Wiedergabe
  { id: 'playPause', label: 'Abspielen / Pause', description: 'Wiedergabe starten oder anhalten', category: 'Wiedergabe' },
  { id: 'stepBack', label: 'Schritt zurück', description: 'Playhead um einen kleinen Schritt zurück', category: 'Wiedergabe' },
  { id: 'stepForward', label: 'Schritt vorwärts', description: 'Playhead um einen kleinen Schritt vorwärts', category: 'Wiedergabe' },
  { id: 'jumpStart', label: 'Zum Anfang', description: 'Playhead direkt auf 00:00.00 setzen', category: 'Wiedergabe' },
  { id: 'jumpEnd', label: 'Zum Ende', description: 'Playhead ans Ende des Projekts setzen', category: 'Wiedergabe' },
  { id: 'toggleMasterMute', label: 'Master-Ton stummschalten', description: 'Gesamtausgabe im Studio stumm- oder lautschalten', category: 'Wiedergabe' },
  { id: 'toggleFullscreen', label: 'Vorschau Vollbild', description: 'Vorschau-Monitor im Vollbild öffnen oder beenden', category: 'Wiedergabe' },

  // Schnitt
  { id: 'split', label: 'Clip teilen', description: 'Ausgewählten Clip am Playhead schneiden', category: 'Schnitt' },
  { id: 'razor', label: 'Rasierklinge', description: 'Klingen-Werkzeug ein- oder ausschalten', category: 'Schnitt' },
  { id: 'delete', label: 'Auswahl löschen', description: 'Clips, Pop-up oder Untertitel entfernen', category: 'Schnitt' },
  { id: 'duplicate', label: 'Duplizieren', description: 'Ausgewählte Clips dahinter kopieren', category: 'Schnitt' },
  { id: 'undo', label: 'Rückgängig', description: 'Letzte Änderung zurücknehmen', category: 'Schnitt' },
  { id: 'selectAll', label: 'Alle Clips auswählen', description: 'Sämtliche Clips auf der Timeline markieren', category: 'Schnitt' },
  { id: 'detachAudio', label: 'Audio & Video trennen', description: 'Tonspur des ausgewählten Videos auf eine Audiospur lösen', category: 'Schnitt' },
  { id: 'toggleFade', label: 'Audio-Fade Ein / Aus', description: 'Weiches Ein- und Ausblenden für den ausgewählten Clip umschalten', category: 'Schnitt' },
  { id: 'openCropZoom', label: 'Zuschneiden & Zoomen', description: 'Zuschneiden- & Dynamischer-Zoom-Tool für den ausgewählten Clip öffnen', category: 'Schnitt' },
  { id: 'resetTransform', label: 'Transformation zurücksetzen', description: 'Position, Skalierung und Drehung des ausgewählten Clips zurücksetzen', category: 'Schnitt' },
  { id: 'addMarker', label: 'Markierung setzen', description: 'Neue farbige Timeline-Markierung am Playhead setzen', category: 'Schnitt' },
  { id: 'addVideoTrack', label: 'Neue Videospur', description: 'Zusätzliche Videospur in der Timeline anlegen', category: 'Schnitt' },
  { id: 'addAudioTrack', label: 'Neue Audiospur', description: 'Zusätzliche Audiospur in der Timeline anlegen', category: 'Schnitt' },

  // Werkzeuge
  { id: 'takeScreenshot', label: 'Screenshot auf Timeline', description: 'Aktuelles Vorschaubild in voller Projektauflösung als Clip einfügen', category: 'Werkzeuge' },
  { id: 'openRecorder', label: 'Audio-Aufnahme', description: 'Direkte Mikrofon-Aufnahme am aktuellen Playhead öffnen', category: 'Werkzeuge' },
  { id: 'toggleMixer', label: 'Audio Mixer', description: 'Audio Mixer rechts in der Timeline ein- oder ausklappen', category: 'Werkzeuge' },
  { id: 'addPopup', label: 'Pop-up einfügen', description: 'Neues Text-Pop-up am Playhead auf der Videospur anlegen', category: 'Werkzeuge' },
  { id: 'addSubtitle', label: 'Untertitel einfügen', description: 'Neuen Untertitel am aktuellen Playhead erstellen', category: 'Werkzeuge' },
  { id: 'openChromaKey', label: 'Chroma Key & Effekte', description: 'Inspector direkt im Effekte- & Chroma-Key-Reiter öffnen', category: 'Werkzeuge' },
  { id: 'openColorGrading', label: 'Color Grading', description: 'Inspector direkt im Profi-Color-Grading-Reiter öffnen', category: 'Werkzeuge' },

  // Ansicht
  { id: 'toggleSnap', label: 'Einrasten', description: 'Magnetisches Snapping umschalten', category: 'Ansicht' },
  { id: 'zoomIn', label: 'Reinzoomen', description: 'Timeline-Skala vergrößern', category: 'Ansicht' },
  { id: 'zoomOut', label: 'Rauszoomen', description: 'Timeline-Skala verkleinern', category: 'Ansicht' },
  { id: 'toggleMediaPanel', label: 'Medienlager umschalten', description: 'Medienlager-Panel ein- oder ausblenden', category: 'Ansicht' },
  { id: 'toggleInspectorPanel', label: 'Inspector umschalten', description: 'Inspector-Panel ein- oder ausblenden', category: 'Ansicht' },
  { id: 'toggleTimelinePanel', label: 'Spuren-Panel umschalten', description: 'Timeline-Bereich ein- oder ausblenden', category: 'Ansicht' },

  // Studio
  { id: 'switchStudioCut', label: 'Studio: Quick Cut', description: 'Zum Haupt-Schnittstudio wechseln', category: 'Studio' },
  { id: 'switchStudioEffects', label: 'Studio: Quick Effects', description: 'Zum Effekt-Baukasten wechseln', category: 'Studio' },
  { id: 'switchStudioTransitions', label: 'Studio: Quick Transitions', description: 'Zum Übergangs-Editor wechseln', category: 'Studio' },
  { id: 'saveProject', label: 'Projekt speichern (.qcs)', description: 'Projektarchiv inkl. Medien als .qcs herunterladen', category: 'Studio' },
  { id: 'quickSaveLocal', label: 'Lokal zwischenspeichern', description: 'Schnappschuss sofort im Browser-Speicher sichern', category: 'Studio' },
  { id: 'openImport', label: 'Projekt importieren', description: 'Filmora- oder Camtasia-Import öffnen', category: 'Studio' },
  { id: 'openExport', label: 'Export öffnen', description: 'Export-Dialog sofort aufrufen', category: 'Studio' },
  { id: 'openSettings', label: 'Einstellungen', description: 'Zwischen Studio und Settings wechseln', category: 'Studio' },
];

export const DEFAULT_HOTKEYS: Record<HotkeyAction, string> = {
  // Wiedergabe
  playPause: 'Space',
  stepBack: 'ArrowLeft',
  stepForward: 'ArrowRight',
  jumpStart: 'Home',
  jumpEnd: 'End',
  toggleMasterMute: 'M',
  toggleFullscreen: 'F',

  // Schnitt
  split: 'S',
  razor: 'B',
  delete: 'Delete',
  duplicate: 'Ctrl+D',
  undo: 'Ctrl+Z',
  selectAll: 'Ctrl+A',
  detachAudio: 'Shift+D',
  toggleFade: 'Shift+F',
  openCropZoom: 'C',
  resetTransform: 'Shift+R',
  addMarker: 'Shift+M',
  addVideoTrack: 'Ctrl+Shift+V',
  addAudioTrack: 'Ctrl+Shift+A',

  // Werkzeuge
  takeScreenshot: 'Shift+S',
  openRecorder: 'R',
  toggleMixer: 'X',
  addPopup: 'P',
  addSubtitle: 'T',
  openChromaKey: 'K',
  openColorGrading: 'G',

  // Ansicht
  toggleSnap: 'N',
  zoomIn: '=',
  zoomOut: '-',
  toggleMediaPanel: 'Alt+1',
  toggleInspectorPanel: 'Alt+2',
  toggleTimelinePanel: 'Alt+3',

  // Studio
  switchStudioCut: 'Shift+1',
  switchStudioEffects: 'Shift+2',
  switchStudioTransitions: 'Shift+3',
  saveProject: 'Ctrl+S',
  quickSaveLocal: 'Alt+S',
  openImport: 'Ctrl+I',
  openExport: 'Ctrl+E',
  openSettings: 'Ctrl+,',
};

export const DEFAULT_SETTINGS: AppSettings = {
  hotkeys: { ...DEFAULT_HOTKEYS },
  design: {
    style: 'round',
    accent: 'rose',
    customAccentHex: '#f43f5e',
    surface: 'midnight',
    customSurfaceHex: '#121218',
    radius: 'studio',
    shadowDepth: 'normal',
    uiScale: 1,
    reducedMotion: false,
    showShortcutHints: true,
  },
  layout: {
    panelOrder: ['media', 'preview', 'inspector'],
    headerPosition: 'top',
    timelinePosition: 'bottom',
    mediaWidth: 272,
    inspectorWidth: 336,
    timelineHeight: 288,
    panelGap: 10,
    showMedia: true,
    showInspector: true,
    showTimeline: true,
    showTransport: true,
  },
  workflow: {
    defaultAspectRatio: '16:9',
    defaultFitMode: 'blur-bg',
    defaultPxPerSec: 72,
    defaultSnapping: true,
    autoPlaceFirstImport: true,
    stepSeconds: 0.1,
    playbackEndBehavior: 'stop-reset',
    defaultExportFormat: 'mp4',
    defaultExportResolution: '1080p',
    defaultExportFps: 30,
    defaultExportCodec: 'h264',
    defaultExportEncoder: 'auto',
    defaultExportQuality: 'high',
    renderEngine: 'webgl2',
    autoGenerateProxy: false,
  },
};

export interface AccentSpec {
  id: AccentId;
  label: string;
  swatch: string;
  strong: string;
  soft: string;
  text: string;
  glow: string;
  ring: string;
}

export const ACCENT_SPECS: AccentSpec[] = [
  {
    id: 'rose',
    label: 'Studio Rose',
    swatch: '#f43f5e',
    strong: '#e11d48',
    soft: 'rgba(244, 63, 94, 0.18)',
    text: '#fda4af',
    glow: 'rgba(244, 63, 94, 0.36)',
    ring: 'rgba(244, 63, 94, 0.32)',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    swatch: '#6366f1',
    strong: '#4f46e5',
    soft: 'rgba(99, 102, 241, 0.18)',
    text: '#a5b4fc',
    glow: 'rgba(99, 102, 241, 0.36)',
    ring: 'rgba(99, 102, 241, 0.34)',
  },
  {
    id: 'teal',
    label: 'Smaragd',
    swatch: '#14b8a6',
    strong: '#0d9488',
    soft: 'rgba(20, 184, 166, 0.18)',
    text: '#5eead4',
    glow: 'rgba(20, 184, 166, 0.34)',
    ring: 'rgba(20, 184, 166, 0.34)',
  },
  {
    id: 'amber',
    label: 'Bernstein',
    swatch: '#f59e0b',
    strong: '#d97706',
    soft: 'rgba(245, 158, 11, 0.18)',
    text: '#fcd34d',
    glow: 'rgba(245, 158, 11, 0.34)',
    ring: 'rgba(245, 158, 11, 0.34)',
  },
  {
    id: 'sky',
    label: 'Himmel',
    swatch: '#0ea5e9',
    strong: '#0284c7',
    soft: 'rgba(14, 165, 233, 0.18)',
    text: '#7dd3fc',
    glow: 'rgba(14, 165, 233, 0.34)',
    ring: 'rgba(14, 165, 233, 0.34)',
  },
  {
    id: 'violet',
    label: 'Violett',
    swatch: '#8b5cf6',
    strong: '#7c3aed',
    soft: 'rgba(139, 92, 246, 0.18)',
    text: '#c4b5fd',
    glow: 'rgba(139, 92, 246, 0.36)',
    ring: 'rgba(139, 92, 246, 0.34)',
  },
];

export interface SurfaceSpec {
  id: SurfaceThemeId;
  label: string;
  description: string;
  appBg: string;
  panelBg: string;
  surfaceBg: string;
  wellBg: string;
  btnBg: string;
  btnHover: string;
  popoverBg: string;
}

export const SURFACE_SPECS: SurfaceSpec[] = [
  {
    id: 'midnight',
    label: 'Mitternacht',
    description: 'Kühles Studio-Schwarzblau',
    appBg: '#0b0b10',
    panelBg: '#121218',
    surfaceBg: '#181822',
    wellBg: '#0d0d13',
    btnBg: '#1b1b26',
    btnHover: '#232332',
    popoverBg: '#16161f',
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Tiefdunkler OLED-Kontrast',
    appBg: '#060608',
    panelBg: '#0d0d10',
    surfaceBg: '#141419',
    wellBg: '#07070a',
    btnBg: '#18181f',
    btnHover: '#22222c',
    popoverBg: '#121217',
  },
  {
    id: 'slate',
    label: 'Schiefer',
    description: 'Sanftes Blau-Grau',
    appBg: '#0a1019',
    panelBg: '#111a27',
    surfaceBg: '#172233',
    wellBg: '#0b121d',
    btnBg: '#1b283b',
    btnHover: '#24344c',
    popoverBg: '#141e2d',
  },
  {
    id: 'espresso',
    label: 'Graphit Warm',
    description: 'Warmes dunkles Atelier',
    appBg: '#0f0d0c',
    panelBg: '#171412',
    surfaceBg: '#201c19',
    wellBg: '#0d0b0a',
    btnBg: '#24201c',
    btnHover: '#2e2924',
    popoverBg: '#1c1816',
  },
];

export interface LayoutPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<LayoutSettings>;
}

export const LAYOUT_PRESETS: LayoutPreset[] = [
  {
    id: 'standard',
    label: 'Standard',
    description: 'Medien links, Vorschau mittig, Inspector rechts',
    patch: {
      panelOrder: ['media', 'preview', 'inspector'],
      headerPosition: 'top',
      timelinePosition: 'bottom',
      mediaWidth: 272,
      inspectorWidth: 320,
      timelineHeight: 292,
      panelGap: 10,
      showMedia: true,
      showInspector: true,
      showTimeline: true,
      showTransport: true,
    },
  },
  {
    id: 'right-media',
    label: 'Inspector links',
    description: 'Bearbeitung links, Vorschau mittig, Medien rechts',
    patch: {
      panelOrder: ['inspector', 'preview', 'media'],
      headerPosition: 'top',
      timelinePosition: 'bottom',
      mediaWidth: 268,
      inspectorWidth: 320,
      timelineHeight: 280,
      panelGap: 10,
      showMedia: true,
      showInspector: true,
      showTimeline: true,
      showTransport: true,
    },
  },
  {
    id: 'reels',
    label: 'Hochformat / Reels',
    description: 'Medien & Inspector links neben großer Vorschau',
    patch: {
      panelOrder: ['media', 'inspector', 'preview'],
      headerPosition: 'top',
      timelinePosition: 'bottom',
      mediaWidth: 240,
      inspectorWidth: 290,
      timelineHeight: 240,
      panelGap: 10,
      showMedia: true,
      showInspector: true,
      showTimeline: true,
      showTransport: true,
    },
  },
  {
    id: 'timeline-top',
    label: 'Timeline oben',
    description: 'Schnittspuren direkt oben, Vorschau darunter',
    patch: {
      panelOrder: ['media', 'preview', 'inspector'],
      headerPosition: 'top',
      timelinePosition: 'top',
      mediaWidth: 260,
      inspectorWidth: 300,
      timelineHeight: 250,
      panelGap: 10,
      showMedia: true,
      showInspector: true,
      showTimeline: true,
      showTransport: true,
    },
  },
  {
    id: 'cinema',
    label: 'Kino-Fokus',
    description: 'Maximale Vorschau mit kompakter Timeline',
    patch: {
      panelOrder: ['media', 'preview', 'inspector'],
      headerPosition: 'top',
      timelinePosition: 'bottom',
      mediaWidth: 224,
      inspectorWidth: 264,
      timelineHeight: 205,
      panelGap: 8,
      showMedia: false,
      showInspector: true,
      showTimeline: true,
      showTransport: true,
    },
  },
];

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (!Number.isFinite(num) || full.length !== 6) return [244, 63, 94];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function shiftHex([r, g, b]: [number, number, number], delta: number): string {
  return `#${[r, g, b]
    .map((c) => clampByte(c + delta).toString(16).padStart(2, '0'))
    .join('')}`;
}

export function applyDesignCssVars(design: DesignSettings): void {
  const root = document.documentElement;
  const presetAccent = ACCENT_SPECS.find((a) => a.id === design.accent) ?? ACCENT_SPECS[0];
  const presetSurface = SURFACE_SPECS.find((s) => s.id === design.surface) ?? SURFACE_SPECS[0];
  const radiusPx = design.radius === 'sharp' ? 8 : design.radius === 'soft' ? 22 : 16;
  const shadowAlpha = design.shadowDepth === 'subtle' ? 0.34 : design.shadowDepth === 'deep' ? 0.78 : 0.56;

  let surface = presetSurface;
  if (design.surface === 'custom' && design.customSurfaceHex) {
    const rgb = hexToRgbTuple(design.customSurfaceHex);
    // Keep custom surfaces comfortably dark for studio contrast
    const maxC = Math.max(...rgb, 1);
    const scale = maxC > 52 ? 52 / maxC : 1;
    const base: [number, number, number] = [rgb[0] * scale, rgb[1] * scale, rgb[2] * scale];
    surface = {
      id: 'obsidian',
      label: 'Eigene Farbe',
      description: 'Individuell',
      appBg: shiftHex(base, -10),
      panelBg: shiftHex(base, 0),
      surfaceBg: shiftHex(base, 10),
      wellBg: shiftHex(base, -7),
      btnBg: shiftHex(base, 14),
      btnHover: shiftHex(base, 24),
      popoverBg: shiftHex(base, 6),
    };
  }

  let accent = presetAccent;
  if (design.accent === 'custom' && design.customAccentHex) {
    const rgb = hexToRgbTuple(design.customAccentHex);
    const [r, g, b] = rgb;
    accent = {
      id: 'rose',
      label: 'Eigene Farbe',
      swatch: design.customAccentHex,
      strong: shiftHex(rgb, -28),
      soft: `rgba(${r}, ${g}, ${b}, 0.2)`,
      text: shiftHex(rgb, 75),
      glow: `rgba(${r}, ${g}, ${b}, 0.36)`,
      ring: `rgba(${r}, ${g}, ${b}, 0.34)`,
    };
  }

  root.style.setProperty('--qc-app-bg', surface.appBg);
  root.style.setProperty('--qc-panel-bg', surface.panelBg);
  root.style.setProperty('--qc-surface-bg', surface.surfaceBg);
  root.style.setProperty('--qc-well-bg', surface.wellBg);
  root.style.setProperty('--qc-btn-bg', surface.btnBg);
  root.style.setProperty('--qc-btn-hover', surface.btnHover);
  root.style.setProperty('--qc-popover-bg', surface.popoverBg);

  root.style.setProperty('--qc-accent', accent.swatch);
  root.style.setProperty('--qc-accent-strong', accent.strong);
  root.style.setProperty('--qc-accent-soft', accent.soft);
  root.style.setProperty('--qc-accent-text', accent.text);
  root.style.setProperty('--qc-accent-glow', accent.glow);
  root.style.setProperty('--qc-accent-ring', accent.ring);

  root.style.setProperty('--qc-radius', `${radiusPx}px`);
  root.style.setProperty('--qc-shadow-alpha', String(shadowAlpha));
  root.style.fontSize = `${Math.round(design.uiScale * 100)}%`;

  const validStyle: DesignStyleId = DESIGN_STYLE_SPECS.some((s) => s.id === design.style)
    ? design.style
    : 'round';
  root.dataset.designStyle = validStyle;

  if (design.reducedMotion) {
    root.dataset.reducedMotion = 'true';
  } else {
    delete root.dataset.reducedMotion;
  }
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const mergedOrder: PanelKey[] = Array.isArray(parsed.layout?.panelOrder)
      ? parsed.layout!.panelOrder.filter(
          (k): k is PanelKey => k === 'media' || k === 'preview' || k === 'inspector'
        )
      : [];
    const validOrder: [PanelKey, PanelKey, PanelKey] =
      mergedOrder.length === 3 && new Set(mergedOrder).size === 3
        ? [mergedOrder[0], mergedOrder[1], mergedOrder[2]]
        : ['media', 'preview', 'inspector'];

    return {
      hotkeys: { ...DEFAULT_HOTKEYS, ...(parsed.hotkeys ?? {}) },
      design: {
        style: DESIGN_STYLE_SPECS.some((s) => s.id === parsed.design?.style)
          ? (parsed.design!.style as DesignStyleId)
          : DEFAULT_SETTINGS.design.style,
        accent: parsed.design?.accent ?? DEFAULT_SETTINGS.design.accent,
        customAccentHex: parsed.design?.customAccentHex ?? DEFAULT_SETTINGS.design.customAccentHex,
        surface: parsed.design?.surface ?? DEFAULT_SETTINGS.design.surface,
        customSurfaceHex: parsed.design?.customSurfaceHex ?? DEFAULT_SETTINGS.design.customSurfaceHex,
        radius: parsed.design?.radius ?? DEFAULT_SETTINGS.design.radius,
        shadowDepth: parsed.design?.shadowDepth ?? DEFAULT_SETTINGS.design.shadowDepth,
        uiScale:
          typeof parsed.design?.uiScale === 'number'
            ? Math.max(0.88, Math.min(1.12, parsed.design.uiScale))
            : DEFAULT_SETTINGS.design.uiScale,
        reducedMotion: Boolean(parsed.design?.reducedMotion),
        showShortcutHints: parsed.design?.showShortcutHints ?? true,
      },
      layout: {
        panelOrder: validOrder,
        headerPosition: parsed.layout?.headerPosition === 'bottom' ? 'bottom' : 'top',
        timelinePosition: parsed.layout?.timelinePosition === 'top' ? 'top' : 'bottom',
        mediaWidth:
          typeof parsed.layout?.mediaWidth === 'number'
            ? Math.max(200, Math.min(460, parsed.layout.mediaWidth))
            : DEFAULT_SETTINGS.layout.mediaWidth,
        inspectorWidth:
          typeof parsed.layout?.inspectorWidth === 'number'
            ? Math.max(220, Math.min(480, parsed.layout.inspectorWidth))
            : DEFAULT_SETTINGS.layout.inspectorWidth,
        timelineHeight:
          typeof parsed.layout?.timelineHeight === 'number'
            ? Math.max(180, Math.min(480, parsed.layout.timelineHeight))
            : DEFAULT_SETTINGS.layout.timelineHeight,
        panelGap:
          typeof parsed.layout?.panelGap === 'number'
            ? Math.max(4, Math.min(20, parsed.layout.panelGap))
            : DEFAULT_SETTINGS.layout.panelGap,
        showMedia: parsed.layout?.showMedia ?? true,
        showInspector: parsed.layout?.showInspector ?? true,
        showTimeline: parsed.layout?.showTimeline ?? true,
        showTransport: parsed.layout?.showTransport ?? true,
      },
      workflow: {
        ...DEFAULT_SETTINGS.workflow,
        ...(parsed.workflow ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveAppSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota/private mode errors
  }
}

export function serializeKeyboardEvent(e: KeyboardEvent): string | null {
  const rawKey = e.key;
  if (rawKey === 'Control' || rawKey === 'Shift' || rawKey === 'Alt' || rawKey === 'Meta') {
    return null;
  }

  const isDigitCode = /^Digit[0-9]$/.test(e.code);
  const isLetterCode = /^Key[A-Z]$/.test(e.code);
  const isLetterKey = /^[a-zA-Z]$/.test(rawKey);
  const hasPrimaryMod = e.ctrlKey || e.metaKey || e.altKey;

  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (
    e.shiftKey &&
    (rawKey.length > 1 || hasPrimaryMod || isLetterKey || isLetterCode || isDigitCode)
  ) {
    parts.push('Shift');
  }

  let keyName = rawKey;
  if (e.code === 'Space' || rawKey === ' ') {
    keyName = 'Space';
  } else if (isDigitCode && (e.shiftKey || hasPrimaryMod)) {
    keyName = e.code.slice(5);
  } else if (isLetterKey) {
    keyName = rawKey.toUpperCase();
  } else if (isLetterCode && hasPrimaryMod) {
    keyName = e.code.slice(3).toUpperCase();
  } else if (rawKey.length === 1) {
    keyName = rawKey.toUpperCase();
  }

  parts.push(keyName);
  return parts.join('+');
}

export function matchesHotkey(e: KeyboardEvent, binding: string): boolean {
  if (!binding) return false;
  const pressed = serializeKeyboardEvent(e);
  if (!pressed) return false;
  if (pressed.toLowerCase() === binding.toLowerCase()) return true;
  // Treat Backspace as secondary alias for Delete when Delete is bound
  if (binding === 'Delete' && pressed === 'Backspace') return true;
  // Treat '+' as natural alias for '=' on German QWERTZ keyboards when '=' is bound
  if (binding === '=' && (pressed === '+' || (e.key === '+' && !e.ctrlKey && !e.metaKey && !e.altKey))) {
    return true;
  }
  return false;
}

export function formatHotkeyDisplay(binding: string): string {
  if (!binding) return '—';
  return binding
    .replace(/\bSpace\b/g, 'Leertaste')
    .replace(/\bDelete\b/g, 'Entf')
    .replace(/\bArrowLeft\b/g, '←')
    .replace(/\bArrowRight\b/g, '→')
    .replace(/\bArrowUp\b/g, '↑')
    .replace(/\bArrowDown\b/g, '↓')
    .replace(/\bHome\b/g, 'Pos1')
    .replace(/\bEnd\b/g, 'Ende')
    .replace(/\bCtrl\b/g, 'Strg');
}
