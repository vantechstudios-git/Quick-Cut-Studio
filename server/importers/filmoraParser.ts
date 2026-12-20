import type {
  AudioClip,
  AudioFxSettings,
  ClipKeyframe,
  KeyframeProperty,
  MediaAsset,
  PopupItem,
  ProjectState,
  SubtitleItem,
  TimelineClip,
  Track,
  VideoClip,
} from '../../src/types';
import type {
  ImportMissingMedia,
  ImportSourceFormat,
  ImportStats,
  ProjectImportResult,
} from '../../src/types/projectImport';
import {
  basenameAnyOs,
  buildMediaPlaceholder,
  clampSpeed,
  clampVolume,
  createIssueBuilder,
  detectPopupTemplate,
  extnameLower,
  fmtSec,
  makeId,
  mapClipAnimation,
  mapColorPreset,
  mapEasing,
  mapPopupAnimation,
  mapTransitionName,
  pickAspectRatio,
  round2,
  round3,
} from './featureMaps';
import {
  attrNum,
  attrStr,
  childrenByTag,
  findAllByTag,
  firstChild,
  parseXml,
  textOf,
  type XmlNode,
} from './xmlParser';

const DEFAULT_AUDIO_FX: AudioFxSettings = {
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
};

export interface FilmoraArchiveEntry {
  relPath: string;
  textContent?: string;
  isBinary?: boolean;
  size: number;
}

interface FilmoraSourceEntry {
  oldId: string;
  srcPath: string;
  name: string;
  ext: string;
  durationSec: number;
  width: number;
  height: number;
  isAudio: boolean;
  isImage: boolean;
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function pickNum(obj: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const n = Number(val.replace(',', '.'));
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function pickStr(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return undefined;
}

/**
 * Parses SRT subtitle text found inside Filmora .wfp archives.
 */
function parseSrtText(srt: string): SubtitleItem[] {
  const blocks = srt.replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  const items: SubtitleItem[] = [];
  const toSec = (tc: string): number => {
    const m = tc.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return (
      Number(m[1]) * 3600 +
      Number(m[2]) * 60 +
      Number(m[3]) +
      Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000
    );
  };
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    const tlIdx = lines.findIndex((l) => l.includes('-->'));
    if (tlIdx === -1) continue;
    const [sRaw, eRaw] = lines[tlIdx].split('-->');
    const start = toSec(sRaw);
    const end = toSec(eRaw);
    const text = lines.slice(tlIdx + 1).join('\n').trim();
    if (!text || end <= start) continue;
    items.push({
      id: makeId('sub'),
      start: round2(start),
      end: round2(end),
      text,
    });
  }
  return items;
}

/**
 * Infers Filmora timestamp divisor (100ns ticks 1e7, ns 1e9, ms 1e3, frames, or seconds).
 */
function detectTimeDivisor(
  declaredDurationSec: number | undefined,
  declaredTimebase: number | undefined,
  fps: number,
  sampleTimes: number[]
): { divisor: number; label: string } {
  if (declaredTimebase && declaredTimebase >= 1000) {
    if (declaredTimebase >= 5e8) return { divisor: 1e9, label: 'Nanosekunden (1e9/s)' };
    if (declaredTimebase >= 5e6) return { divisor: 1e7, label: '100-ns-Ticks (1e7/s)' };
    return { divisor: declaredTimebase, label: `${declaredTimebase} Ticks/s` };
  }

  const maxSample = sampleTimes.reduce((m, v) => (Number.isFinite(v) && v > m ? v : m), 0);
  if (declaredDurationSec && declaredDurationSec > 0.5 && maxSample > 0) {
    const ratio = maxSample / declaredDurationSec;
    if (ratio > 2e8) return { divisor: 1e9, label: 'Nanosekunden (auto)' };
    if (ratio > 2e6) return { divisor: 1e7, label: '100-ns-Ticks (auto)' };
    if (ratio > 300) return { divisor: 1000, label: 'Millisekunden (auto)' };
    if (ratio > fps * 0.5 && ratio < fps * 2.5) return { divisor: fps, label: `Frames (${fps} fps, auto)` };
    return { divisor: 1, label: 'Sekunden (auto)' };
  }

  if (maxSample > 1e10) return { divisor: 1e9, label: 'Nanosekunden (auto)' };
  if (maxSample > 1e7) return { divisor: 1e7, label: '100-ns-Ticks (auto)' };
  if (maxSample > 36000) return { divisor: 1000, label: 'Millisekunden (auto)' };
  return { divisor: 1, label: 'Sekunden (auto)' };
}

function collectSampleTimes(node: unknown, out: number[], depth = 0): void {
  if (depth > 8 || out.length > 300) return;
  if (Array.isArray(node)) {
    for (const item of node) collectSampleTimes(item, out, depth + 1);
    return;
  }
  const obj = asObj(node);
  if (!obj) return;
  for (const k of ['start', 'start_time', 'startTime', 'end', 'end_time', 'endTime', 'tl_start', 'tl_end', 'out_point', 'outPoint', 'trim_end', 'trimEnd', 'duration']) {
    const n = obj[k];
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) out.push(n);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') collectSampleTimes(val, out, depth + 1);
  }
}

function findNestedArraysByKeys(
  root: unknown,
  keySet: Set<string>,
  out: Array<{ key: string; items: unknown[] }>,
  depth = 0
): void {
  if (depth > 6) return;
  if (Array.isArray(root)) {
    for (const el of root) findNestedArraysByKeys(el, keySet, out, depth + 1);
    return;
  }
  const obj = asObj(root);
  if (!obj) return;
  for (const [k, v] of Object.entries(obj)) {
    if (keySet.has(k.toLowerCase()) && Array.isArray(v) && v.length > 0) {
      out.push({ key: k, items: v });
    } else if (v && typeof v === 'object') {
      findNestedArraysByKeys(v, keySet, out, depth + 1);
    }
  }
}

function inferFilmoraTrackKind(trackObj: Record<string, unknown>, keyHint: string): 'video' | 'audio' | 'text' | 'subtitle' | 'effect' {
  const rawType = String(
    trackObj.type ?? trackObj.track_type ?? trackObj.trackType ?? trackObj.kind ?? trackObj.media_type ?? ''
  ).toLowerCase();
  const name = String(trackObj.name ?? trackObj.title ?? '').toLowerCase();
  const hint = keyHint.toLowerCase();
  const combined = `${rawType} ${name} ${hint}`;
  if (/subtitle|caption|srt|untertitel/.test(combined)) return 'subtitle';
  if (/\btext\b|title|titel|callout|sticker|overlay_text/.test(combined)) return 'text';
  if (/\baudio\b|audio_track|music|musik|sound|voice|sprache|narration|\bton\b|bgm|sfx|^2$/.test(combined) && !/video_track|\bvideo\b/.test(rawType || hint)) return 'audio';
  if (/effect|effekt|filter|adjust|lut/.test(combined)) return 'effect';
  return 'video';
}

function makeDefaultVideoClip(
  mediaId: string,
  trackId: string,
  name: string,
  start: number,
  trimStart: number,
  trimEnd: number,
  speed: number
): VideoClip {
  return {
    id: makeId('clip_v'),
    mediaId,
    trackId,
    name,
    kind: 'video',
    start: round3(Math.max(0, start)),
    trimStart: round3(Math.max(0, trimStart)),
    trimEnd: round3(Math.max(trimStart + 0.1, trimEnd)),
    speed: clampSpeed(speed),
    volume: 1,
    muted: false,
    fadeInSec: 0,
    fadeOutSec: 0,
    xPct: 50,
    yPct: 50,
    scale: 1,
    rotation: 0,
    opacity: 1,
    transitionIn: 'none',
    transitionDuration: 0.5,
    animIn: 'none',
    animOut: 'none',
    animDuration: 0.4,
    colorPreset: 'none',
    brightness: 0,
    contrast: 1,
    saturation: 1,
    sharpness: 0,
    vignette: 0,
    blur: 0,
    hue: 0,
    sepia: 0,
  };
}

function makeDefaultAudioClip(
  mediaId: string,
  trackId: string,
  name: string,
  start: number,
  trimStart: number,
  trimEnd: number,
  speed: number
): AudioClip {
  return {
    id: makeId('clip_a'),
    mediaId,
    trackId,
    name,
    kind: 'audio',
    start: round3(Math.max(0, start)),
    trimStart: round3(Math.max(0, trimStart)),
    trimEnd: round3(Math.max(trimStart + 0.1, trimEnd)),
    speed: clampSpeed(speed),
    volume: 1,
    muted: false,
    fadeInSec: 0,
    fadeOutSec: 0,
  };
}

/**
 * Parses a Filmora project extracted from a .wfp/.wfpbundle ZIP archive,
 * raw JSON timeline, or legacy .wve/.xml file.
 */
export function parseFilmoraArchive(
  entries: FilmoraArchiveEntry[],
  fileName: string,
  sourceFormat: ImportSourceFormat
): ProjectImportResult {
  const issues = createIssueBuilder();
  const stats: ImportStats = {
    tracksImported: 0,
    videoClipsImported: 0,
    audioClipsImported: 0,
    cutsDetected: 0,
    transitionsMapped: 0,
    keyframesImported: 0,
    calloutsConverted: 0,
    subtitlesImported: 0,
    effectsMapped: 0,
    colorAdjustmentsMapped: 0,
    speedChangesImported: 0,
    audioFxMapped: 0,
    mediaEmbedded: 0,
    mediaMissing: 0,
    mediaReused: 0,
    warningsCount: 0,
    errorsCount: 0,
    infoCount: 0,
  };

  let projectName =
    basenameAnyOs(fileName).replace(/\.(wfp|wfpbundle|wve|xml|json|zip)$/i, '') || 'Filmora Import';
  let sourceVersion: string | undefined;
  let origWidth = 1920;
  let origHeight = 1080;
  let origFps = 30;
  let declaredDurationSec: number | undefined;
  let declaredTimebase: number | undefined;

  const jsonDocs: Array<{ relPath: string; data: unknown }> = [];
  const xmlDocs: Array<{ relPath: string; root: XmlNode }> = [];
  const subtitles: SubtitleItem[] = [];
  const binaryTimelineFiles: string[] = [];

  for (const entry of entries) {
    const lower = entry.relPath.toLowerCase();
    if (lower.endsWith('.srt') && entry.textContent) {
      const parsed = parseSrtText(entry.textContent);
      subtitles.push(...parsed);
      stats.subtitlesImported += parsed.length;
      continue;
    }

    if (entry.textContent) {
      const trimmed = entry.textContent.trim();
      const jsonStart = Math.min(
        trimmed.indexOf('{') === -1 ? Infinity : trimmed.indexOf('{'),
        trimmed.indexOf('[') === -1 ? Infinity : trimmed.indexOf('[')
      );
      if (lower.endsWith('.json') || lower.endsWith('.ws') || lower.endsWith('.wsp') || lower.endsWith('.ves') || lower.endsWith('.dat') || jsonStart === 0) {
        try {
          const parsed = JSON.parse(trimmed);
          jsonDocs.push({ relPath: entry.relPath, data: parsed });
          continue;
        } catch {
          // Try extracting first valid embedded JSON object in case of prefix/header bytes
          if (jsonStart !== Infinity && jsonStart < 1024) {
            try {
              const lastBrace = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'));
              if (lastBrace > jsonStart) {
                const parsed = JSON.parse(trimmed.slice(jsonStart, lastBrace + 1));
                jsonDocs.push({ relPath: entry.relPath, data: parsed });
                continue;
              }
            } catch {
              // fall through
            }
          }
        }
      }
      if (lower.endsWith('.xml') || lower.endsWith('.wve') || lower.endsWith('.tlp') || lower.endsWith('.fcpxml') || trimmed.startsWith('<?xml') || trimmed.startsWith('<')) {
        const xmlIdx = trimmed.indexOf('<');
        if (xmlIdx >= 0 && xmlIdx < 512) {
          xmlDocs.push({ relPath: entry.relPath, root: parseXml(trimmed.slice(xmlIdx)) });
          continue;
        }
      }
    }

    if (
      entry.isBinary &&
      /(timeline|project|ws_project|\.wve|\.tlp|\.vep|\.db|\.sqlite)/i.test(lower) &&
      !/(project_info\.json|thumb|cover|preview)/i.test(lower)
    ) {
      binaryTimelineFiles.push(entry.relPath);
    }
  }

  // 1. Read project metadata from project_info.json (Filmora 9-15 standard!)
  const infoDoc = jsonDocs.find((d) => /project_info\.json$/i.test(d.relPath));
  if (infoDoc) {
    const obj = asObj(infoDoc.data);
    if (obj) {
      const name = pickStr(obj, 'project_name', 'name', 'title', 'ProjectName');
      if (name) projectName = name;
      const ver = pickStr(obj, 'app_version', 'version', 'product_version', 'filmora_version');
      if (ver) sourceVersion = `Filmora ${ver}`;
      const res = asObj(obj.resolution ?? obj.canvas_size);
      origWidth = pickNum(obj, 'width', 'video_width', 'res_width') ?? (res ? pickNum(res, 'width', 'w') : undefined) ?? origWidth;
      origHeight = pickNum(obj, 'height', 'video_height', 'res_height') ?? (res ? pickNum(res, 'height', 'h') : undefined) ?? origHeight;
      const fpsRaw = pickNum(obj, 'fps', 'frame_rate', 'framerate', 'video_fps');
      if (fpsRaw && fpsRaw > 0 && fpsRaw <= 240) origFps = fpsRaw;
      const durRaw = pickNum(obj, 'duration', 'project_duration', 'total_duration');
      if (durRaw && durRaw > 0) {
        declaredDurationSec = durRaw > 1e6 ? durRaw / 1e7 : durRaw > 3600 ? durRaw / 1000 : durRaw;
      }
      const tb = pickNum(obj, 'timebase', 'time_base', 'ticks_per_second');
      if (tb && tb > 0) declaredTimebase = tb;
    }
  }

  // Fallback metadata from other JSON docs
  for (const doc of jsonDocs) {
    const obj = asObj(doc.data);
    if (!obj) continue;
    if (!sourceVersion) {
      const v = pickStr(obj, 'app_version', 'filmora_version', 'version');
      if (v) sourceVersion = `Filmora ${v}`;
    }
    const w = pickNum(obj, 'width', 'canvasWidth', 'projectWidth', 'video_width');
    const h = pickNum(obj, 'height', 'canvasHeight', 'projectHeight', 'video_height');
    if (w && h && w > 100 && h > 100) {
      origWidth = w;
      origHeight = h;
    }
    const tb = pickNum(obj, 'timebase', 'time_base', 'timeBase', 'ticksPerSecond');
    if (tb && tb > 0) declaredTimebase = tb;
  }

  const { ratio: aspectRatio, exact: exactRatio } = pickAspectRatio(origWidth, origHeight);
  if (!exactRatio) {
    issues.add({
      severity: 'info',
      category: 'format',
      feature: 'Seitenverhältnis',
      message: `Filmora-Auflösung ${origWidth}×${origHeight} wurde auf ${aspectRatio} abgebildet.`,
    });
  }

  // 2. Build media dictionary from ALL JSON docs
  const sourceMap = new Map<string, FilmoraSourceEntry>();
  const mediaKeys = new Set([
    'medias',
    'media',
    'media_list',
    'medialist',
    'mediainfos',
    'media_infos',
    'res_infos',
    'resource_infos',
    'resources',
    'resource_list',
    'resourcelist',
    'sources',
    'source_list',
    'assets',
    'media_items',
    'items_media',
    'file_list',
    'files',
    'timeline_media',
  ]);

  // Also unwrap nested stringified JSON payloads (common in Filmora 12–15)
  const unwrapStringified = (val: unknown, depth = 0): unknown => {
    if (depth > 4 || val === null || val === undefined) return val;
    if (typeof val === 'string') {
      const t = val.trim();
      if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
        try {
          return unwrapStringified(JSON.parse(t), depth + 1);
        } catch {
          return val;
        }
      }
      return val;
    }
    if (Array.isArray(val)) return val.map((item) => unwrapStringified(item, depth + 1));
    if (typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        out[k] = unwrapStringified(v, depth + 1);
      }
      return out;
    }
    return val;
  };
  for (const d of jsonDocs) {
    d.data = unwrapStringified(d.data);
  }

  const sampleTimes: number[] = [];
  for (const d of jsonDocs) collectSampleTimes(d.data, sampleTimes);
  const { divisor: timeDivisor, label: timeUnit } = detectTimeDivisor(
    declaredDurationSec,
    declaredTimebase,
    origFps,
    sampleTimes
  );

  const toSec = (raw: number | undefined, fallback = 0): number => {
    if (raw === undefined || !Number.isFinite(raw)) return fallback;
    if (raw <= 0) return 0;
    return raw / timeDivisor;
  };

  for (const doc of jsonDocs) {
    const found: Array<{ key: string; items: unknown[] }> = [];
    findNestedArraysByKeys(doc.data, mediaKeys, found);
    for (const group of found) {
      for (const rawItem of group.items) {
        const obj = asObj(rawItem);
        if (!obj) continue;
        const srcPath =
          pickStr(
            obj,
            'path',
            'file_path',
            'filePath',
            'absolute_path',
            'real_path',
            'resource_path',
            'src',
            'source_path',
            'sourcePath',
            'url',
            'location',
            'filename',
            'file_name',
            'origin_path',
            'local_path'
          ) || '';
        const id =
          pickStr(obj, 'id', 'media_id', 'mediaId', 'file_id', 'res_id', 'guid', 'uid', 'resource_id', 'source_id', 'md5') ??
          (typeof obj.id === 'number' ? String(obj.id) : undefined) ??
          (typeof obj.res_id === 'number' ? String(obj.res_id) : undefined) ??
          (srcPath ? basenameAnyOs(srcPath) : undefined);
        if (!id || (!srcPath && !pickStr(obj, 'name', 'title', 'display_name'))) continue;
        const name = pickStr(obj, 'name', 'title', 'display_name') || basenameAnyOs(srcPath) || `Medium_${id}`;
        const ext = extnameLower(srcPath || name);
        const rawType = String(obj.type ?? obj.media_type ?? obj.mediaType ?? '').toLowerCase();
        const isImage =
          /image|photo|pic|still/.test(rawType) ||
          ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.svg'].includes(ext);
        const isAudio =
          /audio|sound|music/.test(rawType) ||
          ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus', '.wma'].includes(ext);
        const rawDur = pickNum(obj, 'duration', 'media_duration', 'length', 'total_duration');
        const durationSec = Math.max(0.5, round2(rawDur ? toSec(rawDur, 10) : 10));
        const width = pickNum(obj, 'width', 'video_width') ?? (isAudio ? 0 : origWidth);
        const height = pickNum(obj, 'height', 'video_height') ?? (isAudio ? 0 : origHeight);

        if (!sourceMap.has(id)) {
          sourceMap.set(id, {
            oldId: id,
            srcPath: srcPath || name,
            name,
            ext,
            durationSec,
            width,
            height,
            isAudio,
            isImage,
          });
        }
        // Also index by basename for resilient cross-file matching
        if (srcPath) {
          const bn = basenameAnyOs(srcPath).toLowerCase();
          if (bn && !sourceMap.has(bn)) {
            sourceMap.set(bn, sourceMap.get(id)!);
          }
        }
      }
    }
  }

  // 3. Collect media placeholders, tracks, clips, popups
  const tracks: Track[] = [];
  const clips: TimelineClip[] = [];
  const popups: PopupItem[] = [];
  const missingByOldId = new Map<string, ImportMissingMedia>();
  const mediaPlaceholdersByOldId = new Map<string, MediaAsset>();

  const registerMedia = (
    src: FilmoraSourceEntry,
    kind: 'video' | 'audio',
    startTime: number,
    trackName: string
  ): MediaAsset => {
    let placeholder = mediaPlaceholdersByOldId.get(src.oldId);
    if (!placeholder) {
      placeholder = buildMediaPlaceholder({
        oldId: src.oldId,
        name: src.name,
        originalPath: src.srcPath,
        duration: src.durationSec,
        type: kind,
        width: src.width,
        height: src.height,
        hasAudio: true,
      });
      mediaPlaceholdersByOldId.set(src.oldId, placeholder);
    }
    const existing = missingByOldId.get(src.oldId);
    if (existing) {
      existing.usedInClips++;
      if (existing.firstStart === undefined || startTime < existing.firstStart) {
        existing.firstStart = round2(startTime);
      }
    } else {
      missingByOldId.set(src.oldId, {
        oldId: src.oldId,
        name: src.name,
        originalPath: src.srcPath || src.name,
        ext: src.ext,
        expectedDuration: src.durationSec,
        type: kind,
        isImage: src.isImage || undefined,
        usedInClips: 1,
        firstStart: round2(startTime),
        trackName,
      });
    }
    return placeholder;
  };

  const applyFilmoraEffects = (
    clipObj: Record<string, unknown>,
    clip: TimelineClip,
    trackName: string,
    startSec: number,
    endSec: number
  ) => {
    const effs = [
      ...asArr(clipObj.effects),
      ...asArr(clipObj.filters),
      ...asArr(clipObj.video_effects),
      ...asArr(clipObj.audio_effects),
      ...asArr(clipObj.effect_list),
    ];

    for (const rawEff of effs) {
      const eff = asObj(rawEff);
      if (!eff) continue;
      const name = pickStr(eff, 'name', 'title', 'effect_name', 'id', 'type') || 'Effekt';
      const params = asObj(eff.parameters ?? eff.params ?? eff.properties) ?? eff;

      if (clip.kind === 'video') {
        if (/color|adjust|bright|contrast|sat|hue|light/i.test(name)) {
          const b = pickNum(params, 'brightness', 'exposure');
          const c = pickNum(params, 'contrast');
          const s = pickNum(params, 'saturation', 'saturate');
          const h = pickNum(params, 'hue');
          const vig = pickNum(params, 'vignette');
          const sh = pickNum(params, 'sharpness', 'sharpen');
          if (b !== undefined) clip.brightness = round2(Math.max(-0.5, Math.min(0.5, Math.abs(b) > 1 ? b / 100 : b)));
          if (c !== undefined) clip.contrast = round2(Math.max(0.2, Math.min(2.2, c > 2.2 || c < 0 ? 1 + c / 100 : c)));
          if (s !== undefined) clip.saturation = round2(Math.max(0, Math.min(2.5, s > 2.5 || s < 0 ? 1 + s / 100 : s)));
          if (h !== undefined) clip.hue = round2(Math.max(-180, Math.min(180, h)));
          if (vig !== undefined) clip.vignette = round2(Math.max(0, Math.min(1, vig > 1 ? vig / 100 : vig)));
          if (sh !== undefined) clip.sharpness = round2(Math.max(0, Math.min(2, sh > 2 ? sh / 100 : sh)));
          stats.colorAdjustmentsMapped++;
          stats.effectsMapped++;
          continue;
        }
        if (/lut/i.test(name)) {
          const preset = mapColorPreset(name);
          if (preset) {
            clip.colorPreset = preset;
            stats.colorAdjustmentsMapped++;
            stats.effectsMapped++;
          } else {
            issues.add({
              severity: 'warning',
              category: 'color',
              feature: `Benutzerdefinierte 3D-LUT: ${name}`,
              message: `Filmora-LUT „${name}“ konnte keinem Quick-Cut-Preset zugeordnet werden.`,
              suggestion: 'Im Farbe-Reiter ein passendes Preset wählen.',
              trackName,
              clipName: clip.name,
              startTime: startSec,
              endTime: endSec,
            });
          }
          continue;
        }
        if (/blur|defocus|mosaic/i.test(name)) {
          const amt = pickNum(params, 'amount', 'strength', 'radius', 'intensity') ?? 0.35;
          clip.blur = round2(Math.max(0, Math.min(18, amt > 1 ? amt : amt * 14)));
          stats.effectsMapped++;
          continue;
        }
        if (/vignette/i.test(name)) {
          const amt = pickNum(params, 'amount', 'strength', 'intensity') ?? 0.4;
          clip.vignette = round2(Math.max(0, Math.min(1, amt > 1 ? amt / 100 : amt)));
          stats.colorAdjustmentsMapped++;
          continue;
        }
        if (/sepia|vintage/i.test(name)) {
          clip.sepia = 0.65;
          stats.colorAdjustmentsMapped++;
          continue;
        }
        if (/invert/i.test(name)) {
          clip.invert = true;
          stats.effectsMapped++;
          continue;
        }
      }

      // Audio FX mappings
      if (/compress/i.test(name)) {
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), compressor: true };
        stats.audioFxMapped++;
        stats.effectsMapped++;
        continue;
      }
      if (/voice.*enhance|enhance.*voice|vocal/i.test(name)) {
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), voiceEnhance: true };
        stats.audioFxMapped++;
        stats.effectsMapped++;
        continue;
      }
      if (/reverb|hall/i.test(name)) {
        const amt = pickNum(params, 'amount', 'wet', 'mix', 'level') ?? 0.35;
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), reverb: round2(Math.max(0, Math.min(1, amt > 1 ? amt / 100 : amt))) };
        stats.audioFxMapped++;
        continue;
      }
      if (/echo|delay/i.test(name)) {
        const amt = pickNum(params, 'amount', 'wet', 'mix', 'level') ?? 0.3;
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), echo: round2(Math.max(0, Math.min(1, amt > 1 ? amt / 100 : amt))) };
        stats.audioFxMapped++;
        continue;
      }
      if (/pitch/i.test(name)) {
        const semi = pickNum(params, 'pitch', 'semitones', 'value') ?? 0;
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), pitch: round2(Math.max(-6, Math.min(6, semi))) };
        stats.audioFxMapped++;
        continue;
      }
      if (/denoise|noise\s*reduct/i.test(name)) {
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), highPass: true };
        stats.audioFxMapped++;
        issues.add({
          severity: 'warning',
          category: 'audio',
          feature: `Rauschunterdrückung: ${name}`,
          message: 'Nur als Hochpass-Filter angenähert; KI-Rauschunterdrückung aus Filmora fehlt.',
          trackName,
          clipName: clip.name,
          startTime: startSec,
          endTime: endSec,
        });
        continue;
      }

      // Report unsupported Filmora effects clearly
      const isAi = /ai|smart|cutout|portrait|background|vocal\s*remov|ducking|beat|motion\s*track|stabiliz/i.test(name);
      issues.add({
        severity: 'warning',
        category: /audio|voice|duck|beat/i.test(name) ? 'audio' : 'effect',
        feature: isAi ? `Filmora KI-/Spezialeffekt: ${name}` : `Filmora-Effekt: ${name}`,
        message: `Effekt „${name}“ wird in Quick Cut nicht nativ unterstützt.`,
        suggestion: isAi
          ? 'Clip mit Effekt in Filmora vorrendern und hier als MP4 ersetzen.'
          : 'Effekt bei Bedarf manuell durch Quick-Cut-Filter ersetzen.',
        trackName,
        clipName: clip.name,
        startTime: startSec,
        endTime: endSec,
      });
    }
  };

  const applyFilmoraKeyframes = (
    clipObj: Record<string, unknown>,
    clip: VideoClip,
    clipDurSec: number
  ) => {
    const rawKfs = [
      ...asArr(clipObj.keyframes),
      ...asArr(clipObj.keyframe_list),
      ...asArr(asObj(clipObj.transform)?.keyframes),
    ];
    if (rawKfs.length === 0) return;

    const mapped: ClipKeyframe[] = [];
    const propMap: Record<string, KeyframeProperty> = {
      x: 'xPct',
      pos_x: 'xPct',
      posx: 'xPct',
      position_x: 'xPct',
      y: 'yPct',
      pos_y: 'yPct',
      posy: 'yPct',
      position_y: 'yPct',
      scale: 'scale',
      scale_x: 'scale',
      zoom: 'scale',
      rotation: 'rotation',
      rotate: 'rotation',
      angle: 'rotation',
      opacity: 'opacity',
      alpha: 'opacity',
      brightness: 'brightness',
      contrast: 'contrast',
      saturation: 'saturation',
      blur: 'blur',
      vignette: 'vignette',
    };

    for (const rawK of rawKfs) {
      const k = asObj(rawK);
      if (!k) continue;
      const tRaw = pickNum(k, 'time', 'offset', 'timestamp', 'frame', 'tl_time');
      const localT = round3(Math.max(0, Math.min(clipDurSec, toSec(tRaw, 0))));
      const easing = mapEasing(k.easing ?? k.interpolation ?? k.curve);

      const propName = pickStr(k, 'property', 'prop', 'name', 'type')?.toLowerCase();
      const val = pickNum(k, 'value', 'val');
      if (propName && propMap[propName] && val !== undefined) {
        const target = propMap[propName];
        const normVal =
          target === 'xPct'
            ? Math.max(-100, Math.min(200, val > 100 || val < -50 ? 50 + (val / origWidth) * 100 : val <= 1 && val >= -1 ? 50 + val * 50 : val))
            : target === 'yPct'
              ? Math.max(-100, Math.min(200, val > 100 || val < -50 ? 50 + (val / origHeight) * 100 : val <= 1 && val >= -1 ? 50 + val * 50 : val))
              : target === 'scale'
                ? Math.max(0.1, Math.min(3, val > 5 ? val / 100 : val))
                : target === 'opacity'
                  ? Math.max(0, Math.min(1, val > 1.05 ? val / 100 : val))
                  : val;
        mapped.push({ id: makeId('kf'), time: localT, property: target, value: round3(normVal), easing });
        continue;
      }

      // Compound transform keyframe object { time, x, y, scale, rotation, opacity }
      for (const [kField, targetProp] of Object.entries(propMap)) {
        const fv = pickNum(k, kField);
        if (fv === undefined) continue;
        const normVal =
          targetProp === 'xPct' || targetProp === 'yPct'
            ? Math.max(-100, Math.min(200, Math.abs(fv) <= 1 ? 50 + fv * 50 : fv))
            : targetProp === 'scale'
              ? Math.max(0.1, Math.min(3, fv > 5 ? fv / 100 : fv))
              : targetProp === 'opacity'
                ? Math.max(0, Math.min(1, fv > 1.05 ? fv / 100 : fv))
                : fv;
        mapped.push({ id: makeId('kf'), time: localT, property: targetProp, value: round3(normVal), easing });
      }
    }

    if (mapped.length > 0) {
      mapped.sort((a, b) => a.time - b.time);
      clip.keyframes = mapped;
      stats.keyframesImported += mapped.length;
    }
  };

  // 4. Parse all tracks from JSON docs
  const trackKeys = new Set([
    'tracks',
    'track_list',
    'tracklist',
    'track_infos',
    'tl_tracks',
    'sub_tracks',
    'timeline_tracks',
    'video_tracks',
    'audio_tracks',
    'text_tracks',
    'subtitle_tracks',
    'overlay_tracks',
    'effect_tracks',
    'filter_tracks',
    'render_list',
    'timeline_list',
  ]);

  const seenTrackFingerprints = new Set<string>();

  for (const doc of jsonDocs) {
    if (/project_info\.json$/i.test(doc.relPath)) continue;
    const trackGroups: Array<{ key: string; items: unknown[] }> = [];
    findNestedArraysByKeys(doc.data, trackKeys, trackGroups);

    for (const group of trackGroups) {
      group.items.forEach((rawTr, trIdx) => {
        const trObj = asObj(rawTr);
        if (!trObj) return;
        const kind = inferFilmoraTrackKind(trObj, group.key);
        const clipList = [
          ...asArr(trObj.clips),
          ...asArr(trObj.clip_list),
          ...asArr(trObj.clip_infos),
          ...asArr(trObj.items),
          ...asArr(trObj.timeline_items),
          ...asArr(trObj.segments),
          ...asArr(trObj.elements),
          ...asArr(trObj.children),
          ...asArr(trObj.nodes),
        ];
        if (clipList.length === 0) return;

        const trackName =
          pickStr(trObj, 'name', 'title', 'label') ||
          (kind === 'audio'
            ? `Audio ${tracks.filter((t) => t.kind === 'audio').length + 1}`
            : kind === 'text'
              ? `Text ${trIdx + 1}`
              : kind === 'subtitle'
                ? `Untertitel ${trIdx + 1}`
                : `Video ${tracks.filter((t) => t.kind === 'video').length + 1}`);

        const fp = `${doc.relPath}|${group.key}|${trIdx}|${trackName}|${clipList.length}`;
        if (seenTrackFingerprints.has(fp)) return;
        seenTrackFingerprints.add(fp);

        if (kind === 'effect') {
          issues.add({
            severity: 'warning',
            category: 'effect',
            feature: `Effekt- / Adjustment-Spur: ${trackName}`,
            message: `Eigene Effektspur mit ${clipList.length} Element(en) wird in Quick Cut nicht als globale Spur unterstützt.`,
            suggestion: 'Farblooks/Filter direkt auf die jeweiligen Videoclips anwenden.',
            trackName,
          });
          return;
        }

        const trackObj: Track | null =
          kind === 'video' || kind === 'audio'
            ? {
                id: makeId(kind === 'audio' ? 'tr_a' : 'tr_v'),
                name: trackName,
                kind,
                order: tracks.filter((t) => t.kind === kind).length,
                muted: Boolean(trObj.muted ?? trObj.is_mute ?? trObj.mute),
                solo: Boolean(trObj.solo),
                locked: Boolean(trObj.locked ?? trObj.is_locked ?? trObj.lock),
                visible: trObj.visible !== false && trObj.hidden !== true,
              }
            : null;
        if (trackObj) tracks.push(trackObj);

        for (const rawClip of clipList) {
          const cObj = asObj(rawClip);
          if (!cObj) continue;

          const startSec = toSec(
            pickNum(cObj, 'start', 'start_time', 'startTime', 'tl_start', 'tl_start_time', 'timeline_start', 'timeline_start_time', 'position', 'begin_pos'),
            0
          );
          const inSec = toSec(
            pickNum(cObj, 'trimStart', 'trim_start', 'in_point', 'inPoint', 'in_pos', 'media_start', 'src_start', 'source_start', 'clip_in'),
            0
          );
          const outRaw = pickNum(cObj, 'trimEnd', 'trim_end', 'out_point', 'outPoint', 'out_pos', 'media_end', 'src_end', 'source_end', 'clip_out');
          const durRaw = pickNum(cObj, 'duration', 'tl_duration', 'timeline_duration', 'length', 'clip_len');
          const durSec = durRaw !== undefined && durRaw > 0 ? toSec(durRaw, 5) : 5;
          const endSec = startSec + durSec;
          const clipName = pickStr(cObj, 'name', 'title', 'label', 'clip_name', 'display_name') || `Clip`;

          // Subtitle track item
          if (kind === 'subtitle' || cObj.is_subtitle) {
            const text = pickStr(cObj, 'text', 'content', 'caption', 'subtitle_text', 'title') || '';
            if (text) {
              subtitles.push({
                id: makeId('sub'),
                start: round2(startSec),
                end: round2(Math.max(startSec + 0.3, endSec)),
                text,
              });
              stats.subtitlesImported++;
            }
            continue;
          }

          // Text / Title / Callout track item
          if (kind === 'text' || /text|title|callout/i.test(String(cObj.type ?? cObj.clip_type ?? ''))) {
            const text = pickStr(cObj, 'text', 'content', 'title_text', 'name', 'title') || '';
            const subtitle = pickStr(cObj, 'subtitle', 'subtext', 'description');
            const clean = text.replace(/<[^>]+>/g, '').trim();
            if (clean) {
              const animRaw = pickStr(cObj, 'animation', 'anim_in', 'preset') || '';
              const tr = asObj(cObj.transform) ?? cObj;
              const xRaw = pickNum(tr, 'x', 'pos_x', 'xPct');
              const yRaw = pickNum(tr, 'y', 'pos_y', 'yPct');
              const xPct = xRaw !== undefined ? round2(Math.max(5, Math.min(95, Math.abs(xRaw) <= 1 ? 50 + xRaw * 50 : xRaw))) : 50;
              const yPct = yRaw !== undefined ? round2(Math.max(8, Math.min(92, Math.abs(yRaw) <= 1 ? 50 + yRaw * 50 : yRaw))) : 78;
              popups.push({
                id: makeId('pop'),
                start: round2(startSec),
                end: round2(Math.max(startSec + 0.5, endSec)),
                text: clean,
                subtitle,
                template: detectPopupTemplate(clean, subtitle, pickStr(cObj, 'template', 'style')),
                xPct,
                yPct,
                fontSize: Math.max(16, Math.min(64, Math.round(pickNum(cObj, 'font_size', 'fontSize') ?? 28))),
                animDuration: 0.35,
                animation: mapPopupAnimation(animRaw),
                theme: 'glass-dark',
              });
              stats.calloutsConverted++;
            }
            continue;
          }

          // Reverse playback warning
          if (cObj.reverse === true || cObj.is_reverse === true || cObj.reversed === true) {
            issues.add({
              severity: 'warning',
              category: 'speed',
              feature: 'Rückwärts-Wiedergabe (Reverse)',
              message: `Clip „${clipName}“ lief in Filmora rückwärts; Quick Cut importiert ihn vorwärts.`,
              suggestion: 'Bei Bedarf den Clip vorab rückwärts exportieren.',
              trackName,
              clipName,
              startTime: startSec,
              endTime: endSec,
            });
          }

          // Speed & speed ramp
          let speed = pickNum(cObj, 'speed', 'playback_rate', 'speed_ratio', 'rate') ?? 1;
          const speedRamp = asArr(cObj.speed_ramp ?? cObj.speed_points ?? cObj.speedCurve);
          if (speedRamp.length > 0) {
            const vals = speedRamp
              .map((p) => pickNum(asObj(p) ?? {}, 'speed', 'value', 'y'))
              .filter((n): n is number => n !== undefined && n > 0);
            if (vals.length > 0) {
              speed = vals.reduce((a, b) => a + b, 0) / vals.length;
            }
            issues.add({
              severity: 'warning',
              category: 'speed',
              feature: 'Speed-Ramp-Kurve',
              message: `Variable Geschwindigkeit (${speedRamp.length} Punkte) wurde auf Durchschnitt ${speed.toFixed(2)}x geglättet.`,
              suggestion: 'Für exakte Rampen den Clip an den Übergängen teilen und pro Segment Tempo setzen.',
              trackName,
              clipName,
              startTime: startSec,
              endTime: endSec,
            });
          }
          const safeSpeed = clampSpeed(speed);
          if (Math.abs(safeSpeed - 1) > 0.02) stats.speedChangesImported++;

          // Resolve source media across all common Filmora ref keys
          const refId =
            pickStr(cObj, 'media_id', 'mediaId', 'source_id', 'sourceId', 'resource_id', 'file_id', 'res_id', 'guid', 'src', 'ref_id', 'md5') ??
            (typeof cObj.media_id === 'number' ? String(cObj.media_id) : undefined) ??
            (typeof cObj.res_id === 'number' ? String(cObj.res_id) : undefined) ??
            (typeof cObj.file_id === 'number' ? String(cObj.file_id) : undefined) ??
            (pickStr(cObj, 'file_path', 'path', 'absolute_path', 'real_path', 'resource_path')
              ? basenameAnyOs(pickStr(cObj, 'file_path', 'path', 'absolute_path', 'real_path', 'resource_path')!).toLowerCase()
              : undefined);
          const directPath = pickStr(cObj, 'file_path', 'path', 'absolute_path', 'real_path', 'resource_path', 'source_path', 'url') || '';
          const matchedSource =
            (refId ? sourceMap.get(refId) : undefined) ||
            (directPath ? sourceMap.get(basenameAnyOs(directPath).toLowerCase()) : undefined);

          const srcEntry: FilmoraSourceEntry = matchedSource ?? {
            oldId: refId || makeId('src'),
            srcPath: directPath || clipName,
            name: basenameAnyOs(directPath) || clipName,
            ext: extnameLower(directPath || clipName),
            durationSec: Math.max(durSec * safeSpeed + inSec, 5),
            width: kind === 'audio' ? 0 : origWidth,
            height: kind === 'audio' ? 0 : origHeight,
            isAudio: kind === 'audio',
            isImage: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'].includes(extnameLower(directPath || clipName)),
          };

          const trimEndSec =
            outRaw !== undefined && outRaw > 0
              ? toSec(outRaw, inSec + durSec * safeSpeed)
              : inSec + durSec * safeSpeed;

          const asset = registerMedia(srcEntry, kind === 'audio' ? 'audio' : 'video', startSec, trackName);
          const targetTrack = trackObj!;

          if (kind === 'audio') {
            const clip = makeDefaultAudioClip(asset.id, targetTrack.id, clipName, startSec, inSec, trimEndSec, safeSpeed);
            const vol = pickNum(cObj, 'volume', 'gain', 'audio_volume');
            if (vol !== undefined) clip.volume = clampVolume(vol > 2 ? vol / 100 : vol);
            clip.muted = Boolean(cObj.muted ?? cObj.is_mute);
            const fi = pickNum(cObj, 'fade_in', 'fadeIn', 'audio_fade_in');
            const fo = pickNum(cObj, 'fade_out', 'fadeOut', 'audio_fade_out');
            if (fi !== undefined) clip.fadeInSec = round2(Math.min(durSec * 0.5, toSec(fi, 0)));
            if (fo !== undefined) clip.fadeOutSec = round2(Math.min(durSec * 0.5, toSec(fo, 0)));
            applyFilmoraEffects(cObj, clip, trackName, startSec, endSec);
            clips.push(clip);
            stats.audioClipsImported++;
            if (inSec > 0.05) stats.cutsDetected++;
          } else {
            const clip = makeDefaultVideoClip(asset.id, targetTrack.id, clipName, startSec, inSec, trimEndSec, safeSpeed);
            const vol = pickNum(cObj, 'volume', 'gain', 'audio_volume');
            if (vol !== undefined) clip.volume = clampVolume(vol > 2 ? vol / 100 : vol);
            clip.muted = Boolean(cObj.muted ?? cObj.is_mute);

            // Transform
            const tr = asObj(cObj.transform) ?? cObj;
            const sc = pickNum(tr, 'scale', 'scale_x', 'scaleX');
            if (sc !== undefined) clip.scale = round2(Math.max(0.1, Math.min(3, sc > 5 ? sc / 100 : sc)));
            const rot = pickNum(tr, 'rotation', 'rotate', 'angle');
            if (rot !== undefined) clip.rotation = round2(Math.max(-180, Math.min(180, rot)));
            const op = pickNum(tr, 'opacity', 'alpha');
            if (op !== undefined) clip.opacity = round2(Math.max(0, Math.min(1, op > 1.05 ? op / 100 : op)));
            const flipH = tr.flip_h ?? tr.flipH ?? tr.mirror_h;
            const flipV = tr.flip_v ?? tr.flipV ?? tr.mirror_v;
            if (flipH === true) clip.flipH = true;
            if (flipV === true) clip.flipV = true;

            // Transitions
            const transObj = asObj(cObj.transition_in ?? cObj.transitionIn ?? cObj.transition);
            const transName =
              (transObj ? pickStr(transObj, 'name', 'title', 'type', 'id') : undefined) ||
              pickStr(cObj, 'transition_name', 'transitionName');
            if (transName) {
              const mapped = mapTransitionName(transName);
              if (mapped.type !== 'none') {
                clip.transitionIn = mapped.type;
                const tDur = transObj ? pickNum(transObj, 'duration') : undefined;
                clip.transitionDuration = round2(Math.max(0.15, Math.min(2.5, tDur ? toSec(tDur, 0.6) : 0.6)));
                stats.transitionsMapped++;
                if (!mapped.exact) {
                  issues.add({
                    severity: 'info',
                    category: 'transition',
                    feature: `Übergang: ${transName}`,
                    message: `Filmora-Übergang „${transName}“ wurde auf „${mapped.type}“ angenähert.`,
                    trackName,
                    clipName,
                    startTime: startSec,
                    endTime: startSec + clip.transitionDuration,
                  });
                }
              }
            }

            // Clip animation
            const animInRaw = pickStr(cObj, 'anim_in', 'animation_in', 'animation');
            if (animInRaw) {
              const mappedAnim = mapClipAnimation(animInRaw);
              if (mappedAnim) clip.animIn = mappedAnim;
            }

            // Motion tracking / Mask / Stabilization warnings
            if (cObj.mask || cObj.masks) {
              issues.add({
                severity: 'warning',
                category: 'effect',
                feature: 'Clip-Maske',
                message: 'Masken-Form aus Filmora wird in Quick Cut nicht unterstützt.',
                trackName,
                clipName,
                startTime: startSec,
                endTime: endSec,
              });
            }
            if (cObj.stabilization || cObj.stabilized) {
              issues.add({
                severity: 'warning',
                category: 'effect',
                feature: 'Videostabilisierung',
                message: 'Stabilisierung wurde nicht übernommen.',
                trackName,
                clipName,
                startTime: startSec,
                endTime: endSec,
              });
            }
            if (cObj.motion_track || cObj.motionTracking) {
              issues.add({
                severity: 'warning',
                category: 'effect',
                feature: 'Motion Tracking',
                message: 'Bewegungsverfolgung aus Filmora wird nicht unterstützt.',
                trackName,
                clipName,
                startTime: startSec,
                endTime: endSec,
              });
            }

            applyFilmoraKeyframes(cObj, clip, durSec);
            applyFilmoraEffects(cObj, clip, trackName, startSec, endSec);
            clips.push(clip);
            stats.videoClipsImported++;
            if (inSec > 0.05) stats.cutsDetected++;
          }
        }
      });
    }
  }

  // 5. Fallback: Parse XML docs (legacy Filmora 8 .wve / XML timelines)
  if (clips.length === 0 && xmlDocs.length > 0) {
    for (const xDoc of xmlDocs) {
      const xmlSources = new Map<string, FilmoraSourceEntry>();
      for (const mNode of findAllByTag(xDoc.root, 'Media')) {
        const id = attrStr(mNode, 'id', 'guid') || makeId('xmlm');
        const p = attrStr(mNode, 'path', 'src', 'filename') || textOf(mNode, 'Path') || '';
        const ext = extnameLower(p);
        xmlSources.set(id, {
          oldId: id,
          srcPath: p,
          name: basenameAnyOs(p) || `Medium_${id}`,
          ext,
          durationSec: Math.max(0.5, attrNum(mNode, 'duration') || 10),
          width: attrNum(mNode, 'width') || origWidth,
          height: attrNum(mNode, 'height') || origHeight,
          isAudio: ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'].includes(ext),
          isImage: ['.png', '.jpg', '.jpeg', '.webp'].includes(ext),
        });
      }

      const xmlTracks = findAllByTag(xDoc.root, 'Track');
      xmlTracks.forEach((trNode, idx) => {
        const kindRaw = (attrStr(trNode, 'type', 'kind') || 'video').toLowerCase();
        const isAudio = /audio|sound|music/.test(kindRaw);
        const trackName = attrStr(trNode, 'name') || (isAudio ? `Audio ${idx + 1}` : `Video ${idx + 1}`);
        const tr: Track = {
          id: makeId(isAudio ? 'tr_a' : 'tr_v'),
          name: trackName,
          kind: isAudio ? 'audio' : 'video',
          order: tracks.filter((t) => t.kind === (isAudio ? 'audio' : 'video')).length,
          muted: attrStr(trNode, 'muted') === '1' || attrStr(trNode, 'muted') === 'true',
          solo: false,
          locked: attrStr(trNode, 'locked') === '1',
          visible: true,
        };
        tracks.push(tr);

        const cNodes = [...childrenByTag(trNode, 'Clip'), ...childrenByTag(trNode, 'Item')];
        for (const cNode of cNodes) {
          const start = Math.max(0, attrNum(cNode, 'start', 'tlStart') || 0);
          const dur = Math.max(0.1, attrNum(cNode, 'duration', 'dur') || 5);
          const trimStart = Math.max(0, attrNum(cNode, 'in', 'trimStart', 'mediaStart') || 0);
          const trimEnd = attrNum(cNode, 'out', 'trimEnd') || trimStart + dur;
          const speed = clampSpeed(attrNum(cNode, 'speed') || 1);
          const ref = attrStr(cNode, 'mediaId', 'src', 'path') || makeId('src');
          const src = xmlSources.get(ref) ?? {
            oldId: ref,
            srcPath: ref,
            name: basenameAnyOs(ref) || `Clip_${ref}`,
            ext: extnameLower(ref),
            durationSec: Math.max(trimEnd, 5),
            width: origWidth,
            height: origHeight,
            isAudio,
            isImage: false,
          };
          const asset = registerMedia(src, isAudio ? 'audio' : 'video', start, trackName);
          if (isAudio) {
            clips.push(makeDefaultAudioClip(asset.id, tr.id, src.name, start, trimStart, trimEnd, speed));
            stats.audioClipsImported++;
          } else {
            const clip = makeDefaultVideoClip(asset.id, tr.id, src.name, start, trimStart, trimEnd, speed);
            const tNode = firstChild(cNode, 'Transition');
            if (tNode) {
              const mapped = mapTransitionName(attrStr(tNode, 'name', 'type') || 'fade');
              clip.transitionIn = mapped.type;
              stats.transitionsMapped++;
            }
            clips.push(clip);
            stats.videoClipsImported++;
          }
          if (trimStart > 0.05) stats.cutsDetected++;
        }
      });
    }
  }

  // 5b. Heuristic deep-scan fallback for non-standard Filmora 9–15 JSON layouts
  if (clips.length === 0 && jsonDocs.length > 0) {
    const discovered: Record<string, unknown>[] = [];
    const seenObjs = new Set<object>();
    const walk = (node: unknown, depth: number) => {
      if (depth > 10 || !node || typeof node !== 'object') return;
      if (seenObjs.has(node as object)) return;
      seenObjs.add(node as object);
      if (Array.isArray(node)) {
        for (const item of node) walk(item, depth + 1);
        return;
      }
      const o = node as Record<string, unknown>;
      const pathVal = pickStr(o, 'file_path', 'path', 'absolute_path', 'real_path', 'resource_path', 'source_path', 'origin_path');
      const refVal = pickStr(o, 'media_id', 'mediaId', 'resource_id', 'source_id', 'file_id', 'res_id');
      const extFromPath = pathVal ? extnameLower(pathVal) : '';
      const isMediaFile = /\.(mp4|mov|mkv|avi|webm|m4v|mp3|wav|m4a|aac|ogg|flac|png|jpg|jpeg|webp)$/i.test(extFromPath);
      const hasTiming =
        pickNum(o, 'start', 'start_time', 'tl_start', 'tl_start_time', 'timeline_start', 'duration', 'tl_duration', 'in_pos', 'out_pos') !==
        undefined;
      if ((pathVal && isMediaFile && hasTiming) || (refVal && sourceMap.has(refVal) && hasTiming)) {
        discovered.push(o);
        return;
      }
      for (const v of Object.values(o)) walk(v, depth + 1);
    };
    for (const d of jsonDocs) {
      if (/project_info\.json$/i.test(d.relPath)) continue;
      walk(d.data, 0);
    }

    if (discovered.length > 0) {
      const vTr: Track = { id: makeId('tr_v'), name: 'Video 1', kind: 'video', order: 0, muted: false, solo: false, locked: false, visible: true };
      const aTr: Track = { id: makeId('tr_a'), name: 'Audio 1', kind: 'audio', order: 0, muted: false, solo: false, locked: false, visible: true };
      let vCursor = 0;
      let aCursor = 0;
      let addedV = false;
      let addedA = false;
      for (const cObj of discovered) {
        const directPath = pickStr(cObj, 'file_path', 'path', 'absolute_path', 'real_path', 'resource_path', 'source_path', 'origin_path') || '';
        const refId = pickStr(cObj, 'media_id', 'mediaId', 'resource_id', 'source_id', 'file_id', 'res_id') ?? (directPath ? basenameAnyOs(directPath).toLowerCase() : undefined);
        const matched = (refId ? sourceMap.get(refId) : undefined) || (directPath ? sourceMap.get(basenameAnyOs(directPath).toLowerCase()) : undefined);
        const ext = extnameLower(directPath || matched?.srcPath || '');
        const isAud = matched?.isAudio || ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus'].includes(ext);
        const isImg = matched?.isImage || ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
        const rawStart = pickNum(cObj, 'start', 'start_time', 'tl_start', 'tl_start_time', 'timeline_start');
        const durSec = Math.max(0.5, toSec(pickNum(cObj, 'duration', 'tl_duration', 'timeline_duration', 'length'), 5));
        const inSec = toSec(pickNum(cObj, 'in_pos', 'in_point', 'trimStart', 'trim_start'), 0);
        const startSec = rawStart !== undefined ? toSec(rawStart, 0) : (isAud ? aCursor : vCursor);
        const name = matched?.name || basenameAnyOs(directPath) || pickStr(cObj, 'name', 'title') || 'Clip';

        const srcEntry: FilmoraSourceEntry = matched ?? {
          oldId: refId || makeId('src'),
          srcPath: directPath || name,
          name,
          ext,
          durationSec: Math.max(durSec + inSec, 5),
          width: isAud ? 0 : origWidth,
          height: isAud ? 0 : origHeight,
          isAudio: Boolean(isAud),
          isImage: Boolean(isImg),
        };
        const asset = registerMedia(srcEntry, isAud ? 'audio' : 'video', startSec, isAud ? aTr.name : vTr.name);
        if (isAud) {
          clips.push(makeDefaultAudioClip(asset.id, aTr.id, name, startSec, inSec, inSec + durSec, 1));
          aCursor = Math.max(aCursor, startSec + durSec);
          addedA = true;
          stats.audioClipsImported++;
        } else {
          clips.push(makeDefaultVideoClip(asset.id, vTr.id, name, startSec, inSec, inSec + durSec, 1));
          vCursor = Math.max(vCursor, startSec + durSec);
          addedV = true;
          stats.videoClipsImported++;
        }
      }
      if (addedV) tracks.push(vTr);
      if (addedA) tracks.push(aTr);
    }
  }

  // 6. If modern Filmora obfuscated/serialized its timeline in binary format, report honestly!
  if (clips.length === 0 && binaryTimelineFiles.length > 0) {
    issues.add({
      severity: 'error',
      category: 'format',
      feature: 'Proprietäre Filmora-Binär-Timeline',
      message: `Diese Filmora-Datei speichert die Schnittdaten in einem binären/verschlüsselten Format (${binaryTimelineFiles.slice(0, 3).map((p) => basenameAnyOs(p)).join(', ')}). Projektinfos${sourceMap.size > 0 ? ', Medienliste' : ''}${subtitles.length > 0 ? ' & Untertitel' : ''} wurden dennoch ausgelesen.`,
      suggestion:
        'In Filmora über „Datei → Projekt exportieren → FCPXML / XML“ oder als Filmora-Archiv (.wfpbundle) speichern, damit alle Schnitte lesbar sind.',
    });
  } else if (clips.length === 0 && popups.length === 0 && subtitles.length === 0) {
    issues.add({
      severity: 'warning',
      category: 'structure',
      feature: 'Keine Timeline-Clips erkannt',
      message: 'Im Projektarchiv wurden keine lesbaren Video- oder Audio-Clips gefunden.',
      suggestion:
        'Prüfe, ob es sich um eine gespeicherte Filmora-Projektdatei (.wfp/.wfpbundle) oder Timeline-JSON/XML handelt.',
    });
  }

  // Ensure default tracks exist
  if (!tracks.some((t) => t.kind === 'video')) {
    tracks.unshift({
      id: makeId('tr_v'),
      name: 'Video 1',
      kind: 'video',
      order: 0,
      muted: false,
      solo: false,
      locked: false,
      visible: true,
    });
  }
  if (!tracks.some((t) => t.kind === 'audio')) {
    tracks.push({
      id: makeId('tr_a'),
      name: 'Audio 1',
      kind: 'audio',
      order: 0,
      muted: false,
      solo: false,
      locked: false,
      visible: true,
    });
  }
  const vTracks = tracks.filter((t) => t.kind === 'video');
  const aTracks = tracks.filter((t) => t.kind === 'audio');
  vTracks.forEach((t, i) => (t.order = i));
  aTracks.forEach((t, i) => (t.order = i));
  const orderedTracks = [...vTracks, ...aTracks];
  stats.tracksImported = orderedTracks.length;

  const missingMedia = Array.from(missingByOldId.values());
  stats.mediaMissing = missingMedia.length;

  let totalDuration = declaredDurationSec || 0;
  for (const c of clips) {
    totalDuration = Math.max(totalDuration, c.start + (c.trimEnd - c.trimStart) / Math.max(0.25, c.speed));
  }
  for (const p of popups) totalDuration = Math.max(totalDuration, p.end);
  for (const s of subtitles) totalDuration = Math.max(totalDuration, s.end);

  // Add helpful summary info if binary timeline files were skipped
  if (binaryTimelineFiles.length > 0 && clips.length > 0) {
    issues.add({
      severity: 'info',
      category: 'format',
      feature: 'Zusätzliche Binärdateien im Archiv',
      message: `${binaryTimelineFiles.length} binäre Zusatzdatei(en) im .wfp-Archiv wurden übersprungen (${binaryTimelineFiles.slice(0, 2).map(basenameAnyOs).join(', ')}).`,
    });
  }

  for (const iss of issues.list) {
    if (iss.severity === 'error') stats.errorsCount++;
    else if (iss.severity === 'warning') stats.warningsCount++;
    else stats.infoCount++;
  }

  const project: ProjectState = {
    id: makeId('proj'),
    name: projectName,
    aspectRatio,
    fitMode: 'blur-bg',
    tracks: orderedTracks,
    clips,
    subtitles: {
      enabled: subtitles.length > 0,
      style: 'box',
      fontSize: 24,
      items: subtitles.sort((a, b) => a.start - b.start),
      showTrack: subtitles.length > 0,
      trackName: 'Untertitel',
    },
    popups: popups.sort((a, b) => a.start - b.start),
    media: Array.from(mediaPlaceholdersByOldId.values()),
  };

  return {
    sourceApp: 'filmora',
    sourceFormat,
    sourceVersion,
    projectName,
    aspectRatio,
    originalWidth: origWidth,
    originalHeight: origHeight,
    originalFps: origFps,
    timeUnit,
    totalDuration: round2(totalDuration),
    project,
    missingMedia,
    issues: issues.list,
    stats,
    embeddedFilesExtracted: 0,
    fileName,
  };
}
