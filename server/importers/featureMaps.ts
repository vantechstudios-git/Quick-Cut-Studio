import crypto from 'crypto';
import type {
  AspectRatioId,
  ClipAnimationType,
  ColorPresetId,
  KeyframeEasing,
  PopupAnimationId,
  PopupTemplateId,
  PopupThemeId,
  TransitionType,
} from '../../src/types';
import type {
  ImportIssue,
  ImportIssueCategory,
  ImportIssueSeverity,
} from '../../src/types/projectImport';

export function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function round3(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 1000) / 1000;
}

export function clampSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 1;
  return Math.max(0.25, Math.min(20, round2(speed)));
}

export function clampVolume(vol: number): number {
  if (!Number.isFinite(vol)) return 1;
  return Math.max(0, Math.min(2, round2(vol)));
}

/**
 * Parses numbers and Camtasia-style rational strings like "2/1", "3/2", "1/4".
 */
export function parseRational(raw: unknown, fallback = 1): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    if (trimmed.includes('/')) {
      const [a, b] = trimmed.split('/').map((x) => Number(x.trim()));
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(b) > 1e-9) {
        return a / b;
      }
    }
    const n = Number(trimmed.replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

/**
 * Cross-OS basename extractor (handles Windows C:\... paths on Linux servers!).
 */
export function basenameAnyOs(filePath: string): string {
  const clean = String(filePath || '').trim().replace(/^file:\/\/\/?/i, '');
  if (!clean) return '';
  const parts = clean.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] || clean;
}

export function extnameLower(filePath: string): string {
  const base = basenameAnyOs(filePath);
  const idx = base.lastIndexOf('.');
  if (idx <= 0) return '';
  return base.slice(idx).toLowerCase();
}

export function stemLower(filePath: string): string {
  const base = basenameAnyOs(filePath);
  const idx = base.lastIndexOf('.');
  return (idx > 0 ? base.slice(0, idx) : base).toLowerCase();
}

export function normalizeFilenameKey(filePath: string): string {
  return basenameAnyOs(filePath).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function fmtSec(sec: number | undefined): string {
  if (sec === undefined || !Number.isFinite(sec)) return '00:00.00';
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function pickAspectRatio(
  width: number | undefined,
  height: number | undefined
): { ratio: AspectRatioId; exact: boolean } {
  if (!width || !height || width <= 0 || height <= 0) {
    return { ratio: '16:9', exact: true };
  }
  const actual = width / height;
  const candidates: Array<{ id: AspectRatioId; val: number }> = [
    { id: '16:9', val: 16 / 9 },
    { id: '9:16', val: 9 / 16 },
    { id: '1:1', val: 1 },
    { id: '4:5', val: 4 / 5 },
    { id: '21:9', val: 21 / 9 },
  ];
  let best = candidates[0];
  let bestDiff = Math.abs(actual - best.val);
  for (const c of candidates) {
    const diff = Math.abs(actual - c.val);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return { ratio: best.id, exact: bestDiff < 0.08 };
}

export interface IssueBuilder {
  list: ImportIssue[];
  add: (opts: {
    severity: ImportIssueSeverity;
    category: ImportIssueCategory;
    feature: string;
    message: string;
    suggestion?: string;
    trackName?: string;
    clipName?: string;
    startTime?: number;
    endTime?: number;
    rawPath?: string;
  }) => void;
}

export function createIssueBuilder(): IssueBuilder {
  const list: ImportIssue[] = [];
  const seen = new Set<string>();
  return {
    list,
    add(opts) {
      const dedupeKey = [
        opts.severity,
        opts.category,
        opts.feature,
        opts.trackName || '',
        opts.clipName || '',
        opts.startTime !== undefined ? opts.startTime.toFixed(1) : '',
        opts.rawPath || '',
      ].join('|');
      if (seen.has(dedupeKey)) return;
      seen.add(dedupeKey);
      list.push({
        id: makeId('imp_iss'),
        severity: opts.severity,
        category: opts.category,
        feature: opts.feature,
        message: opts.message,
        suggestion: opts.suggestion,
        trackName: opts.trackName,
        clipName: opts.clipName,
        startTime: opts.startTime !== undefined ? round2(Math.max(0, opts.startTime)) : undefined,
        endTime: opts.endTime !== undefined ? round2(Math.max(0, opts.endTime)) : undefined,
        rawPath: opts.rawPath,
      });
    },
  };
}

const TRANSITION_PATTERNS: Array<{ re: RegExp; type: TransitionType; exact?: boolean }> = [
  // Black / White fades
  { re: /fade.*black|through\s*black|dip.*black|schwarz/i, type: 'fadeblack', exact: true },
  { re: /fade.*white|through\s*white|dip.*white|flash|weiss|weiß/i, type: 'fadewhite', exact: true },
  { re: /gray|grey|grau|desaturat/i, type: 'fadegrays', exact: true },
  // Crossfades / dissolves
  { re: /dissolve|cross\s*dissolve|überblend|ueberblend/i, type: 'dissolve', exact: true },
  { re: /cross\s*fade|^fade$|blenden|ausblenden|einblenden/i, type: 'fade', exact: true },
  { re: /blur|unscharf|defocus|gaussian|hblur/i, type: 'hblur', exact: true },
  // Slides / pushes / covers
  { re: /smooth\s*left|push\s*left|glatt\s*links/i, type: 'smoothleft', exact: true },
  { re: /smooth\s*right|push\s*right|glatt\s*rechts/i, type: 'smoothright', exact: true },
  { re: /smooth\s*up|push\s*up|glatt\s*oben/i, type: 'smoothup', exact: true },
  { re: /smooth\s*down|push\s*down|glatt\s*unten/i, type: 'smoothdown', exact: true },
  { re: /cover\s*left/i, type: 'coverleft', exact: true },
  { re: /cover\s*right/i, type: 'coverright', exact: true },
  { re: /reveal\s*left/i, type: 'revealleft', exact: true },
  { re: /slide\s*left|schieben\s*links|left\s*slide/i, type: 'slideleft', exact: true },
  { re: /slide\s*right|schieben\s*rechts|right\s*slide/i, type: 'slideright', exact: true },
  { re: /slide\s*up|schieben\s*oben|push\s*up/i, type: 'slideup', exact: true },
  { re: /slide\s*down|schieben\s*unten|push\s*down/i, type: 'slidedown', exact: true },
  { re: /slide|push|schieben/i, type: 'slideleft', exact: false },
  // Wipes & diagonals
  { re: /wipe\s*left|wisch.*links/i, type: 'wipeleft', exact: true },
  { re: /wipe\s*right|wisch.*rechts/i, type: 'wiperight', exact: true },
  { re: /wipe\s*up|wisch.*oben/i, type: 'wipeup', exact: true },
  { re: /wipe\s*down|wisch.*unten/i, type: 'wipedown', exact: true },
  { re: /diag.*tl|diagonal.*1/i, type: 'diagtl', exact: true },
  { re: /diag.*tr|diagonal.*2/i, type: 'diagtr', exact: true },
  { re: /diag.*bl|diagonal.*3/i, type: 'diagbl', exact: true },
  { re: /diag.*br|diagonal.*4/i, type: 'diagbr', exact: true },
  { re: /wipe|wisch|linear|barn|blinds/i, type: 'wipeleft', exact: false },
  // Shapes / Iris / Radial
  { re: /circle\s*open|iris\s*open|kreis\s*auf|circle\s*in/i, type: 'circleopen', exact: true },
  { re: /circle\s*close|iris\s*close|kreis\s*zu|circle\s*out/i, type: 'circleclose', exact: true },
  { re: /circle|iris|round|kreis|ellipse/i, type: 'circleopen', exact: false },
  { re: /horz\s*open|horizontal\s*open|split\s*h|barn\s*open/i, type: 'horzopen', exact: true },
  { re: /horz\s*close|horizontal\s*close|barn\s*close/i, type: 'horzclose', exact: true },
  { re: /vert\s*open|vertical\s*open|split\s*v/i, type: 'vertopen', exact: true },
  { re: /vert\s*close|vertical\s*close/i, type: 'vertclose', exact: true },
  { re: /radial|clock|uhr|sweep|spin|rotate|dreh/i, type: 'radial', exact: false },
  // Zoom / Squeeze / Pixel / Slices
  { re: /zoom|warp|scale|punch|hyper/i, type: 'zoomin', exact: false },
  { re: /pixel|mosaic|glitch|rgb|digital/i, type: 'pixelize', exact: false },
  { re: /squeeze\s*h|stretch\s*h/i, type: 'squeezeh', exact: true },
  { re: /squeeze\s*v|stretch\s*v/i, type: 'squeezev', exact: true },
  { re: /slice|venetian|stripe|jalousie|page\s*turn|fold|cube|flip/i, type: 'hlslice', exact: false },
  { re: /wind|whip|swish|streak|motion/i, type: 'hlwind', exact: false },
];

export function mapTransitionName(rawName: string): {
  type: TransitionType;
  exact: boolean;
  matched: boolean;
} {
  const name = String(rawName || '').trim();
  if (!name || /^none$|^cut$|^kein/i.test(name)) {
    return { type: 'none', exact: true, matched: true };
  }
  for (const p of TRANSITION_PATTERNS) {
    if (p.re.test(name)) {
      return { type: p.type, exact: Boolean(p.exact), matched: true };
    }
  }
  return { type: 'fade', exact: false, matched: false };
}

export function mapColorPreset(rawName: string): ColorPresetId | null {
  const n = String(rawName || '').toLowerCase();
  if (!n) return null;
  if (/b\s*&\s*w|black.*white|noir|mono|schwarz.*wei/i.test(n)) return 'noir';
  if (/teal.*orange|blockbuster|hollywood/i.test(n)) return 'teal-orange';
  if (/vintage|retro|film|sepia|analog|old/i.test(n)) return 'vintage';
  if (/warm|cinema|golden|amber/i.test(n)) return 'cinema-warm';
  if (/cool|crisp|cold|ice|blue|kalt/i.test(n)) return 'crisp-cool';
  if (/sunset|glow|orange/i.test(n)) return 'sunset-glow';
  if (/pastel|dream|soft/i.test(n)) return 'pastel-dream';
  if (/cyber|neon|synth|night|nacht/i.test(n)) return 'cyber-night';
  if (/moody|dark|dramatic|dunkel/i.test(n)) return 'moody-dark';
  if (/bleach|bypass/i.test(n)) return 'bleach-bypass';
  if (/contrast|vivid|punch|hdr/i.test(n)) return 'high-contrast';
  return null;
}

export function mapClipAnimation(rawName: string): ClipAnimationType | null {
  const n = String(rawName || '').toLowerCase();
  if (!n || n === 'none') return null;
  if (/bounce|spring|elastic/i.test(n)) return 'pop-bounce';
  if (/zoom\s*out|shrink/i.test(n)) return 'zoom-out';
  if (/zoom|scale|grow|pop/i.test(n)) return 'zoom-in';
  if (/slide.*left|fly.*left/i.test(n)) return 'slide-fade-left';
  if (/slide.*right|fly.*right/i.test(n)) return 'slide-fade-right';
  if (/slide.*up|rise|fly.*bottom/i.test(n)) return 'slide-fade-up';
  if (/slide.*down|drop|fly.*top/i.test(n)) return 'slide-fade-down';
  if (/spin|rotate/i.test(n)) return 'spin-in';
  if (/swing|sway/i.test(n)) return 'swing-in';
  if (/shake|jitter/i.test(n)) return 'shake-in';
  if (/flip/i.test(n)) return 'flip-h-in';
  if (/tilt/i.test(n)) return 'tilt-in';
  if (/fade|dissolve|reveal/i.test(n)) return 'fade';
  return null;
}

export function mapPopupAnimation(rawName: string): PopupAnimationId {
  const n = String(rawName || '').toLowerCase();
  if (/typewriter|typing|type|schreib/i.test(n)) return 'typewriter';
  if (/bounce|spring|elastic/i.test(n)) return 'bounce';
  if (/pulse|zoom/i.test(n)) return 'zoom-pulse';
  if (/slide.*left|left/i.test(n)) return 'slide-left';
  if (/slide.*right|right/i.test(n)) return 'slide-right';
  if (/slide.*up|rise|bottom/i.test(n)) return 'slide-up';
  if (/fade|dissolve/i.test(n)) return 'fade';
  return 'pop';
}

export function mapEasing(raw: unknown): KeyframeEasing {
  const s = String(raw ?? '').toLowerCase();
  if (/ease[-_\s]*in[-_\s]*out|smooth|auto|bezier|cubic|sine/i.test(s)) return 'ease-in-out';
  if (/ease[-_\s]*in|accel|spring/i.test(s)) return 'ease-in';
  if (/ease[-_\s]*out|decel|expo/i.test(s)) return 'ease-out';
  return 'linear';
}

export function rgbToHex(r: number, g: number, b: number): string {
  const norm = (v: number) => {
    const val = v <= 1 ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, val)).toString(16).padStart(2, '0');
  };
  return `#${norm(r)}${norm(g)}${norm(b)}`;
}

export function pickPopupThemeFromColor(r?: number, g?: number, b?: number): {
  theme: PopupThemeId;
  accentColor?: string;
} {
  if (r === undefined || g === undefined || b === undefined) {
    return { theme: 'glass-dark' };
  }
  const rn = r <= 1 ? r : r / 255;
  const gn = g <= 1 ? g : g / 255;
  const bn = b <= 1 ? b : b / 255;
  const lum = 0.299 * rn + 0.587 * gn + 0.114 * bn;
  const hex = rgbToHex(rn, gn, bn);

  if (lum > 0.82) return { theme: 'clean-white', accentColor: undefined };
  if (lum < 0.18) return { theme: 'dark-box', accentColor: undefined };
  if (rn > 0.65 && gn < 0.35 && bn < 0.35) return { theme: 'accent-red', accentColor: hex };
  if (rn > 0.65 && gn > 0.45 && bn < 0.25) return { theme: 'gold', accentColor: hex };
  if (rn > 0.6 && gn > 0.25 && bn < 0.35) return { theme: 'sunset', accentColor: hex };
  if (gn > 0.55 && rn < 0.35) return { theme: 'emerald', accentColor: hex };
  if (bn > 0.55 && gn > 0.45 && rn < 0.35) return { theme: 'neon-cyan', accentColor: hex };
  return { theme: 'glass-dark', accentColor: hex };
}

export function detectPopupTemplate(text: string, subtitle?: string, shapeHint?: string): PopupTemplateId {
  const combined = `${text} ${subtitle || ''} ${shapeHint || ''}`.toLowerCase();
  if (/subscribe|abonnier|like|bell|glocke/i.test(combined)) return 'subscribe';
  if (/breaking|eilmeldung|alert|achtung|warning|warnung/i.test(combined)) return 'breaking';
  if (/chapter|kapitel|part\s*\d|teil\s*\d|intro|outro/i.test(combined)) return 'chapter';
  if (/lower|name|speaker|host|moderator|title/i.test(combined)) return 'lower-third';
  if (/@|instagram|tiktok|youtube|twitter|discord|twitch/i.test(combined)) return 'social';
  if (/quote|zitat|„|"/i.test(combined)) return 'quote';
  if (/countdown|timer|\b\d{1,2}:\d{2}\b/i.test(combined)) return 'countdown';
  if (/callout|arrow|pfeil|highlight|blur|pixelate|spotlight|sketch/i.test(combined)) return 'callout';
  if (subtitle) return 'lower-third';
  return 'badge';
}

export function buildMediaPlaceholder(params: {
  oldId: string;
  name: string;
  originalPath: string;
  duration: number;
  type: 'video' | 'audio';
  width?: number;
  height?: number;
  hasAudio?: boolean;
}) {
  return {
    id: params.oldId,
    name: params.name,
    type: params.type,
    mimeType: params.type === 'video' ? 'video/mp4' : 'audio/mpeg',
    size: 0,
    duration: Math.max(0.5, round2(params.duration || 5)),
    width: params.width || (params.type === 'video' ? 1920 : 0),
    height: params.height || (params.type === 'video' ? 1080 : 0),
    hasAudio: params.hasAudio ?? true,
    url: '',
    serverFile: '',
  };
}
