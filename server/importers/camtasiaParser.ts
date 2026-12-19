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
  TransitionType,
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
  parseRational,
  pickAspectRatio,
  pickPopupThemeFromColor,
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

interface SourceEntry {
  oldId: string;
  srcPath: string;
  name: string;
  ext: string;
  duration: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
  isImage: boolean;
  isTrec: boolean;
  editRate?: number;
}

interface ParsedKeyframePair {
  keyframes: ClipKeyframe[];
  baseValue?: number;
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function extractParamScalar(param: unknown): number | undefined {
  if (typeof param === 'number' && Number.isFinite(param)) return param;
  if (typeof param === 'string') {
    const n = Number(param);
    return Number.isFinite(n) ? n : undefined;
  }
  const obj = asObj(param);
  if (!obj) return undefined;
  if (typeof obj.defaultValue === 'number' && Number.isFinite(obj.defaultValue)) return obj.defaultValue;
  if (typeof obj.value === 'number' && Number.isFinite(obj.value)) return obj.value;
  const kfs = asArr(obj.keyframes);
  if (kfs.length > 0) {
    const first = asObj(kfs[0]);
    if (first && typeof first.value === 'number' && Number.isFinite(first.value)) return first.value;
  }
  return undefined;
}

function extractCamtasiaKeyframes(
  param: unknown,
  property: KeyframeProperty,
  editRate: number,
  mediaStartSec: number,
  speed: number,
  clipDurationSec: number,
  transformValue: (raw: number) => number
): ParsedKeyframePair {
  const obj = asObj(param);
  if (!obj) {
    const direct = extractParamScalar(param);
    return { keyframes: [], baseValue: direct !== undefined ? transformValue(direct) : undefined };
  }
  const kfs = asArr(obj.keyframes);
  const baseRaw =
    typeof obj.defaultValue === 'number'
      ? obj.defaultValue
      : typeof obj.value === 'number'
        ? obj.value
        : undefined;
  const result: ClipKeyframe[] = [];

  for (const rawKf of kfs) {
    const kf = asObj(rawKf);
    if (!kf) continue;
    const rawVal = typeof kf.value === 'number' ? kf.value : undefined;
    if (rawVal === undefined || !Number.isFinite(rawVal)) continue;

    const rawTime = typeof kf.time === 'number' ? kf.time : 0;
    const timeSecRaw = rawTime / Math.max(1, editRate);
    // Camtasia stores animation keyframes relative to mediaStart or clip start depending on version
    const localT =
      mediaStartSec > 0 && timeSecRaw >= mediaStartSec - 0.05
        ? (timeSecRaw - mediaStartSec) / Math.max(0.25, speed)
        : timeSecRaw / Math.max(0.25, speed);
    const clampedT = round3(Math.max(0, Math.min(clipDurationSec, localT)));
    const easing = mapEasing(kf.interp ?? kf.easing);
    result.push({
      id: makeId('kf'),
      time: clampedT,
      property,
      value: round3(transformValue(rawVal)),
      easing,
    });
  }

  result.sort((a, b) => a.time - b.time);
  return {
    keyframes: result,
    baseValue:
      result.length > 0
        ? result[0].value
        : baseRaw !== undefined
          ? transformValue(baseRaw)
          : undefined,
  };
}

function defaultVideoClip(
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
    brightness: 1,
    contrast: 1,
    saturation: 1,
    sharpness: 0,
    vignette: 0,
    blur: 0,
    hue: 0,
    sepia: 0,
  };
}

function defaultAudioClip(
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
 * Parses a Camtasia .tscproj JSON file (Camtasia 9 through 2025).
 */
export function parseCamtasiaTscproj(
  rawJson: string,
  fileName: string,
  sourceFormat: ImportSourceFormat = 'camtasia-tscproj'
): ProjectImportResult {
  const issues = createIssueBuilder();
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(rawJson) as Record<string, unknown>;
  } catch (err) {
    throw new Error(
      `Camtasia .tscproj konnte nicht als JSON gelesen werden: ${err instanceof Error ? err.message : 'Ungültiges JSON'}`
    );
  }

  const projectName =
    (typeof doc.title === 'string' && doc.title.trim()) ||
    basenameAnyOs(fileName).replace(/\.(tscproj|cmproj|zip)$/i, '') ||
    'Camtasia Import';

  const origWidth = typeof doc.width === 'number' && doc.width > 0 ? Math.round(doc.width) : 1920;
  const origHeight = typeof doc.height === 'number' && doc.height > 0 ? Math.round(doc.height) : 1080;
  const editRate =
    typeof doc.editRate === 'number' && doc.editRate > 0 ? doc.editRate : 30;
  const sourceVersion =
    typeof doc.version === 'string'
      ? `v${doc.version}`
      : typeof doc.version === 'number'
        ? `v${doc.version}`
        : undefined;

  const { ratio: aspectRatio, exact: exactRatio } = pickAspectRatio(origWidth, origHeight);
  if (!exactRatio) {
    issues.add({
      severity: 'info',
      category: 'format',
      feature: 'Seitenverhältnis',
      message: `Originalauflösung ${origWidth}×${origHeight} wurde auf das nächste unterstützte Format ${aspectRatio} abgebildet.`,
      suggestion: 'Bei Bedarf das Seitenverhältnis oben in der Kopfzeile manuell anpassen.',
    });
  }

  // Build sourceBin lookup
  const sourceMap = new Map<string, SourceEntry>();
  const sourceBin = asArr(doc.sourceBin);
  for (const rawSrc of sourceBin) {
    const src = asObj(rawSrc);
    if (!src) continue;
    const oldId = String(src.id ?? '');
    if (!oldId) continue;
    const srcPath = typeof src.src === 'string' ? src.src : '';
    const name = basenameAnyOs(srcPath) || `Quelle_${oldId}`;
    const ext = extnameLower(srcPath);
    const rect = asArr(src.rect);
    let width = rect.length >= 4 ? Number(rect[2]) || 0 : 0;
    let height = rect.length >= 4 ? Number(rect[3]) || 0 : 0;
    let duration = 0;
    let hasVideo = false;
    let hasAudio = false;
    let isImage = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.svg'].includes(ext);
    const isTrec = ext === '.trec';

    const tracksArr = asArr(src.sourceTracks);
    for (const rawSt of tracksArr) {
      const st = asObj(rawSt);
      if (!st) continue;
      const stType = Number(st.type);
      const stRate = typeof st.editRate === 'number' && st.editRate > 0 ? st.editRate : editRate;
      const range = asArr(st.range);
      if (range.length >= 2) {
        const lenSec = Math.max(0, Number(range[1]) - Number(range[0])) / stRate;
        duration = Math.max(duration, lenSec);
      }
      if (stType === 0) {
        hasVideo = true;
        const tr = asArr(st.trackRect);
        if (tr.length >= 4) {
          width = width || Number(tr[2]) || 0;
          height = height || Number(tr[3]) || 0;
        }
      } else if (stType === 1) {
        isImage = true;
      } else if (stType === 2) {
        hasAudio = true;
      }
    }

    if (!hasVideo && !hasAudio && !isImage) {
      if (['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus', '.wma'].includes(ext)) {
        hasAudio = true;
      } else {
        hasVideo = true;
      }
    }

    sourceMap.set(oldId, {
      oldId,
      srcPath,
      name,
      ext,
      duration: Math.max(0.5, round2(duration || 10)),
      width,
      height,
      hasVideo,
      hasAudio,
      isImage,
      isTrec,
      editRate,
    });
  }

  // Stats trackers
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

  const tracks: Track[] = [];
  const clips: TimelineClip[] = [];
  const popups: PopupItem[] = [];
  const subtitles: SubtitleItem[] = [];
  const missingByOldId = new Map<string, ImportMissingMedia>();
  const mediaPlaceholdersByOldId = new Map<string, MediaAsset>();
  const audioTracksByOrder = new Map<number, Track>();

  const ensureMediaPlaceholder = (
    srcEntry: SourceEntry,
    kind: 'video' | 'audio',
    startTime: number,
    trackName: string
  ): MediaAsset => {
    let placeholder = mediaPlaceholdersByOldId.get(srcEntry.oldId);
    if (!placeholder) {
      placeholder = buildMediaPlaceholder({
        oldId: srcEntry.oldId,
        name: srcEntry.name,
        originalPath: srcEntry.srcPath,
        duration: srcEntry.duration,
        type: kind,
        width: srcEntry.width,
        height: srcEntry.height,
        hasAudio: srcEntry.hasAudio,
      });
      mediaPlaceholdersByOldId.set(srcEntry.oldId, placeholder);
    }
    const existingMissing = missingByOldId.get(srcEntry.oldId);
    if (existingMissing) {
      existingMissing.usedInClips += 1;
      if (existingMissing.firstStart === undefined || startTime < existingMissing.firstStart) {
        existingMissing.firstStart = round2(startTime);
      }
    } else {
      missingByOldId.set(srcEntry.oldId, {
        oldId: srcEntry.oldId,
        name: srcEntry.name,
        originalPath: srcEntry.srcPath || srcEntry.name,
        ext: srcEntry.ext,
        expectedDuration: srcEntry.duration,
        type: kind,
        isTrec: srcEntry.isTrec || undefined,
        isImage: srcEntry.isImage || undefined,
        usedInClips: 1,
        firstStart: round2(startTime),
        trackName,
      });
    }
    return placeholder;
  };

  const getOrCreateAudioTrack = (indexHint: number): Track => {
    const existing = audioTracksByOrder.get(indexHint);
    if (existing) return existing;
    const track: Track = {
      id: makeId('tr_a'),
      name: `Audio ${audioTracksByOrder.size + 1}`,
      kind: 'audio',
      order: audioTracksByOrder.size,
      muted: false,
      solo: false,
      locked: false,
      visible: true,
    };
    audioTracksByOrder.set(indexHint, track);
    tracks.push(track);
    return track;
  };

  const applyCamtasiaEffects = (
    rawEffects: unknown,
    clip: TimelineClip,
    trackName: string,
    clipStart: number,
    clipEnd: number
  ) => {
    const effects = asArr(rawEffects);
    for (const rawEff of effects) {
      const eff = asObj(rawEff);
      if (!eff) continue;
      const name = String(eff.effectName ?? eff.name ?? eff._type ?? 'Unbekannter Effekt');
      const params = asObj(eff.parameters) ?? {};

      if (clip.kind === 'video') {
        if (/coloradjustment|colorcorrection/i.test(name)) {
          const b = extractParamScalar(params.brightness);
          const c = extractParamScalar(params.contrast);
          const s = extractParamScalar(params.saturation);
          if (b !== undefined) clip.brightness = round2(Math.max(0.2, Math.min(2, 1 + b * 0.5)));
          if (c !== undefined) clip.contrast = round2(Math.max(0.2, Math.min(2.2, 1 + c * 0.5)));
          if (s !== undefined) clip.saturation = round2(Math.max(0, Math.min(2.5, 1 + s)));
          stats.colorAdjustmentsMapped++;
          stats.effectsMapped++;
          continue;
        }
        if (/blur|gaussian/i.test(name)) {
          const intensity = extractParamScalar(params.intensity ?? params.amount ?? params.radius) ?? 0.3;
          clip.blur = round2(Math.max(0, Math.min(18, intensity > 1 ? intensity : intensity * 12)));
          stats.effectsMapped++;
          continue;
        }
        if (/sepia/i.test(name)) {
          const intensity = extractParamScalar(params.intensity ?? params.amount) ?? 0.6;
          clip.sepia = round2(Math.max(0, Math.min(1, intensity)));
          stats.effectsMapped++;
          continue;
        }
        if (/lut|colorize|tint/i.test(name)) {
          const preset = mapColorPreset(name);
          if (preset) {
            clip.colorPreset = preset;
            stats.colorAdjustmentsMapped++;
            stats.effectsMapped++;
          } else {
            issues.add({
              severity: 'warning',
              category: 'color',
              feature: `Effekt: ${name}`,
              message: `Camtasia-Farbeffekt „${name}“ konnte nicht 1:1 abgebildet werden.`,
              suggestion: 'Im Farbe-Reiter manuell mit Preset oder Farbrad nachjustieren.',
              trackName,
              clipName: clip.name,
              startTime: clipStart,
              endTime: clipEnd,
            });
          }
          continue;
        }
      }

      if (/compression|compressor/i.test(name)) {
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), compressor: true };
        stats.audioFxMapped++;
        stats.effectsMapped++;
        continue;
      }
      if (/noiseremoval|denoise/i.test(name)) {
        clip.audioFx = { ...(clip.audioFx ?? DEFAULT_AUDIO_FX), highPass: true };
        stats.audioFxMapped++;
        issues.add({
          severity: 'warning',
          category: 'audio',
          feature: 'Rauschunterdrückung (Noise Removal)',
          message: 'Nur als Hochpass-Filter angenähert; spektrale Camtasia-Rauschunterdrückung fehlt.',
          suggestion: 'Bei Bedarf EQ/Hochpass im Audio-Reiter verfeinern.',
          trackName,
          clipName: clip.name,
          startTime: clipStart,
          endTime: clipEnd,
        });
        continue;
      }
      if (/fadeinout|audiofade/i.test(name)) {
        const fin = extractParamScalar(params.fadeIn ?? params.inDuration);
        const fout = extractParamScalar(params.fadeOut ?? params.outDuration);
        if (fin !== undefined) clip.fadeInSec = round2(Math.max(0, fin / editRate));
        if (fout !== undefined) clip.fadeOutSec = round2(Math.max(0, fout / editRate));
        stats.audioFxMapped++;
        continue;
      }

      // Unsupported Camtasia effect — log clearly with exact location
      const isCursor = /cursor|mouse|click/i.test(name);
      const isKey = /chroma|removecolor|green\s*screen/i.test(name);
      issues.add({
        severity: 'warning',
        category: isKey ? 'effect' : /audio|volume|voice/i.test(name) ? 'audio' : 'effect',
        feature: `Camtasia-Effekt: ${name}`,
        message: isCursor
          ? `Maus-/Cursor-Effekt „${name}“ wird von Quick Cut nicht unterstützt.`
          : isKey
            ? `Chroma-Key / Hintergrundentfernung „${name}“ wird aktuell nicht unterstützt.`
            : `Der Effekt „${name}“ wurde nicht übernommen.`,
        suggestion: isKey
          ? 'Clip mit transparentem Hintergrund vorab in Camtasia rendern.'
          : 'Effekt bei Bedarf in Quick Cut durch einen ähnlichen Filter ersetzen.',
        trackName,
        clipName: clip.name,
        startTime: clipStart,
        endTime: clipEnd,
      });
    }
  };

  const applyVolumeAutomation = (
    volParam: unknown,
    clip: TimelineClip,
    clipDur: number,
    trackName: string,
    clipStart: number,
    clipEnd: number
  ) => {
    const obj = asObj(volParam);
    if (!obj) {
      const direct = extractParamScalar(volParam);
      if (direct !== undefined) clip.volume = clampVolume(direct);
      return;
    }
    const kfs = asArr(obj.keyframes);
    if (kfs.length === 0) {
      const direct = extractParamScalar(volParam);
      if (direct !== undefined) clip.volume = clampVolume(direct);
      return;
    }
    const pts = kfs
      .map((k) => asObj(k))
      .filter((k): k is Record<string, unknown> => Boolean(k))
      .map((k) => ({
        t: (typeof k.time === 'number' ? k.time : 0) / Math.max(1, editRate),
        v: typeof k.value === 'number' ? k.value : 1,
      }))
      .sort((a, b) => a.t - b.t);

    if (pts.length > 0) {
      const maxV = Math.max(...pts.map((p) => p.v));
      clip.volume = clampVolume(maxV > 0.01 ? maxV : 1);
      // Detect simple fade-in / fade-out
      if (pts[0].v < 0.05 && pts.length >= 2 && pts[1].v > 0.3) {
        clip.fadeInSec = round2(Math.min(clipDur * 0.5, Math.max(0.05, pts[1].t - pts[0].t)));
      }
      const last = pts[pts.length - 1];
      const prev = pts[pts.length - 2];
      if (prev && last.v < 0.05 && prev.v > 0.3) {
        clip.fadeOutSec = round2(Math.min(clipDur * 0.5, Math.max(0.05, last.t - prev.t)));
      }
      if (pts.length > 4) {
        issues.add({
          severity: 'warning',
          category: 'audio',
          feature: 'Lautstärke-Automation (Audio Points)',
          message: `${pts.length} Lautstärke-Punkte gefunden; nur Spitzenpegel und Fade-In/Out wurden übernommen.`,
          suggestion: 'Zwischenpegel bei Bedarf durch Clips teilen + Lautstärke anpassen.',
          trackName,
          clipName: clip.name,
          startTime: clipStart,
          endTime: clipEnd,
        });
      }
    }
  };

  const applyTransitionsFromMedia = (
    mediaObj: Record<string, unknown>,
    clip: VideoClip,
    trackName: string
  ) => {
    const transList = [
      ...asArr(mediaObj.transitions),
      ...asArr(mediaObj.leftTransitions),
    ];
    for (const rawT of transList) {
      const tObj = asObj(rawT);
      if (!tObj) continue;
      const name = String(tObj.name ?? tObj.type ?? '');
      const durTicks = Number(tObj.duration ?? 0);
      const durSec = durTicks > 0 ? durTicks / Math.max(1, editRate) : 0.6;
      const mapped = mapTransitionName(name);
      if (mapped.type === 'none') continue;
      clip.transitionIn = mapped.type;
      clip.transitionDuration = round2(Math.max(0.15, Math.min(2.5, durSec)));
      stats.transitionsMapped++;
      if (!mapped.exact) {
        issues.add({
          severity: 'info',
          category: 'transition',
          feature: `Übergang: ${name}`,
          message: `Camtasia-Übergang „${name}“ wurde auf „${mapped.type}“ angenähert.`,
          trackName,
          clipName: clip.name,
          startTime: clip.start,
          endTime: clip.start + durSec,
        });
      }
      break;
    }
  };

  const extractCalloutPopup = (
    mediaObj: Record<string, unknown>,
    startSec: number,
    durSec: number,
    trackName: string
  ) => {
    const def = asObj(mediaObj.def) ?? {};
    const textVal =
      (typeof def.text === 'string' && def.text.trim()) ||
      (typeof mediaObj.attributes === 'object' && mediaObj.attributes && typeof asObj(mediaObj.attributes)?.ident === 'string'
        ? String(asObj(mediaObj.attributes)!.ident)
        : '');
    const kind = String(def.kind ?? def.shape ?? 'callout');
    const cleanText = textVal.replace(/<[^>]+>/g, '').trim();

    if (!cleanText) {
      issues.add({
        severity: 'warning',
        category: 'text',
        feature: `Visuelles Callout / Form (${kind})`,
        message: `Grafik-/Form-Element „${kind}“ ohne Text konnte nicht als Pop-up übernommen werden.`,
        suggestion: 'Falls benötigt, in Quick Cut eine passende Callout-/Sticker-Vorlage platzieren.',
        trackName,
        startTime: startSec,
        endTime: startSec + durSec,
      });
      return;
    }

    const params = asObj(mediaObj.parameters) ?? {};
    const tx = extractParamScalar(params.translation0) ?? 0;
    const ty = extractParamScalar(params.translation1) ?? 0;
    const xPct = round2(Math.max(5, Math.min(95, 50 + (tx / Math.max(1, origWidth)) * 100)));
    // Camtasia Y axis points up from center
    const yPct = round2(Math.max(8, Math.min(92, 50 - (ty / Math.max(1, origHeight)) * 100)));

    const r = typeof def['fill-color-red'] === 'number' ? def['fill-color-red'] : undefined;
    const g = typeof def['fill-color-green'] === 'number' ? def['fill-color-green'] : undefined;
    const b = typeof def['fill-color-blue'] === 'number' ? def['fill-color-blue'] : undefined;
    const themeInfo = pickPopupThemeFromColor(r, g, b);

    const fontObj = asObj(def.font);
    const fontSize =
      fontObj && typeof fontObj.size === 'number' && fontObj.size > 0
        ? Math.max(16, Math.min(64, Math.round(fontObj.size * 0.5)))
        : 28;

    const lines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const mainText = lines[0] || cleanText;
    const subText = lines.length > 1 ? lines.slice(1).join(' ') : undefined;
    const animRaw = asArr(mediaObj.effects)
      .map((e) => String(asObj(e)?.effectName ?? ''))
      .find((n) => /behavior|fade|slide|pop|bounce|fly/i.test(n));

    popups.push({
      id: makeId('pop'),
      start: round2(startSec),
      end: round2(startSec + Math.max(0.5, durSec)),
      text: mainText,
      subtitle: subText,
      template: detectPopupTemplate(mainText, subText, kind),
      accentColor: themeInfo.accentColor,
      xPct,
      yPct,
      fontSize,
      animDuration: 0.35,
      animation: mapPopupAnimation(animRaw || ''),
      theme: themeInfo.theme,
    });
    stats.calloutsConverted++;

    if (/arrow|sketch|spotlight|blur|pixel|highlight|keystroke/i.test(kind)) {
      issues.add({
        severity: 'info',
        category: 'text',
        feature: `Callout-Form (${kind})`,
        message: `Text „${mainText.slice(0, 40)}“ wurde als Pop-up übernommen, die spezielle Vektorform „${kind}“ jedoch nicht.`,
        suggestion: 'Form oder Highlight bei Bedarf im Pop-ups-Reiter anpassen.',
        trackName,
        clipName: mainText.slice(0, 40),
        startTime: startSec,
        endTime: startSec + durSec,
      });
    }
  };

  const processVideoLikeMedia = (
    mediaObj: Record<string, unknown>,
    track: Track,
    timeOffsetSec: number,
    opts?: { audioDetached?: boolean; forcedName?: string; forcedDurationSec?: number }
  ): VideoClip | null => {
    const startSec = Math.max(0, timeOffsetSec + Number(mediaObj.start ?? 0) / editRate);
    const rawDurSec =
      opts?.forcedDurationSec ??
      Math.max(0.1, Number(mediaObj.duration ?? editRate * 5) / editRate);
    const mediaStartSec = Math.max(0, Number(mediaObj.mediaStart ?? 0) / editRate);
    const rawMediaDurSec = Number(mediaObj.mediaDuration ?? 0) / editRate;
    const scalar = parseRational(mediaObj.scalar, 1);

    let speed = 1;
    if (rawMediaDurSec > 0.05 && rawDurSec > 0.05) {
      speed = rawMediaDurSec / rawDurSec;
    } else if (scalar > 0.01 && Math.abs(scalar - 1) > 0.01) {
      speed = 1 / scalar;
    }
    const rawTrimEnd =
      rawMediaDurSec > 0.05 ? mediaStartSec + rawMediaDurSec : mediaStartSec + rawDurSec * speed;

    const srcKey = String(mediaObj.src ?? '');
    const srcEntry = sourceMap.get(srcKey);
    const attrs = asObj(mediaObj.attributes) ?? {};
    const clipName =
      opts?.forcedName ||
      (typeof attrs.ident === 'string' && attrs.ident.trim()) ||
      srcEntry?.name ||
      `Clip ${stats.videoClipsImported + 1}`;

    if (srcEntry?.isImage) {
      issues.add({
        severity: 'warning',
        category: 'media',
        feature: `Standbild (${srcEntry.ext || 'Bild'})`,
        message: `Standbild „${srcEntry.name}“ kann nicht direkt als Videoclip geladen werden.`,
        suggestion: 'Bild bei Bedarf in ein kurzes MP4-Video umwandeln und in Quick Cut einfügen.',
        trackName: track.name,
        clipName,
        startTime: startSec,
        endTime: startSec + rawDurSec,
        rawPath: srcEntry.srcPath,
      });
      return null;
    }

    const fallbackEntry: SourceEntry = srcEntry ?? {
      oldId: srcKey || makeId('src'),
      srcPath: srcKey,
      name: clipName,
      ext: extnameLower(srcKey),
      duration: Math.max(rawTrimEnd, 5),
      width: origWidth,
      height: origHeight,
      hasVideo: true,
      hasAudio: true,
      isImage: false,
      isTrec: extnameLower(srcKey) === '.trec',
    };

    const asset = ensureMediaPlaceholder(fallbackEntry, 'video', startSec, track.name);
    if (fallbackEntry.isTrec) {
      issues.add({
        severity: 'error',
        category: 'media',
        feature: 'Camtasia Bildschirmaufnahme (.trec)',
        message: `„${fallbackEntry.name}“ nutzt das proprietäre Camtasia-.trec-Format.`,
        suggestion: 'In Camtasia per Rechtsklick → „Exportieren als MP4“ umwandeln und hier neu verknüpfen.',
        trackName: track.name,
        clipName,
        startTime: startSec,
        endTime: startSec + rawDurSec,
        rawPath: fallbackEntry.srcPath,
      });
    }

    const clip = defaultVideoClip(
      asset.id,
      track.id,
      clipName,
      startSec,
      mediaStartSec,
      rawTrimEnd,
      speed
    );
    clip.audioDetached = Boolean(opts?.audioDetached);

    if (Math.abs(speed - 1) > 0.02) {
      stats.speedChangesImported++;
      if (speed > 20) {
        issues.add({
          severity: 'warning',
          category: 'speed',
          feature: 'Geschwindigkeit > 20x',
          message: `Clip-Geschwindigkeit ${speed.toFixed(1)}x wurde auf das Quick-Cut-Maximum 20x begrenzt.`,
          trackName: track.name,
          clipName,
          startTime: startSec,
          endTime: startSec + rawDurSec,
        });
      }
    }

    // Parameters & Keyframes
    const params = asObj(mediaObj.parameters) ?? {};
    const kfs: ClipKeyframe[] = [];

    const kfX = extractCamtasiaKeyframes(
      params.translation0,
      'xPct',
      editRate,
      mediaStartSec,
      clip.speed,
      rawDurSec,
      (v) => Math.max(-100, Math.min(200, 50 + (v / Math.max(1, origWidth)) * 100))
    );
    if (kfX.baseValue !== undefined) clip.xPct = round2(kfX.baseValue);
    kfs.push(...kfX.keyframes);

    const kfY = extractCamtasiaKeyframes(
      params.translation1,
      'yPct',
      editRate,
      mediaStartSec,
      clip.speed,
      rawDurSec,
      (v) => Math.max(-100, Math.min(200, 50 - (v / Math.max(1, origHeight)) * 100))
    );
    if (kfY.baseValue !== undefined) clip.yPct = round2(kfY.baseValue);
    kfs.push(...kfY.keyframes);

    const kfScale = extractCamtasiaKeyframes(
      params.scale0,
      'scale',
      editRate,
      mediaStartSec,
      clip.speed,
      rawDurSec,
      (v) => Math.max(0.1, Math.min(3, v))
    );
    if (kfScale.baseValue !== undefined) clip.scale = round2(kfScale.baseValue);
    kfs.push(...kfScale.keyframes);

    const kfRot = extractCamtasiaKeyframes(
      params.rotation2,
      'rotation',
      editRate,
      mediaStartSec,
      clip.speed,
      rawDurSec,
      (v) => Math.max(-180, Math.min(180, (v * 180) / Math.PI))
    );
    if (kfRot.baseValue !== undefined) {
      // Camtasia stores rotation2 in radians if small, degrees if large
      const rawR = extractParamScalar(params.rotation2) ?? 0;
      const deg = Math.abs(rawR) > 6.5 ? rawR : (rawR * 180) / Math.PI;
      clip.rotation = round2(Math.max(-180, Math.min(180, deg)));
    }
    kfs.push(...kfRot.keyframes);

    const kfOp = extractCamtasiaKeyframes(
      params.opacity,
      'opacity',
      editRate,
      mediaStartSec,
      clip.speed,
      rawDurSec,
      (v) => Math.max(0, Math.min(1, v))
    );
    if (kfOp.baseValue !== undefined) clip.opacity = round2(kfOp.baseValue);
    kfs.push(...kfOp.keyframes);

    if (kfs.length > 0) {
      clip.keyframes = kfs;
      stats.keyframesImported += kfs.length;
    }

    // Check unsupported crop/shear params
    const hasCrop =
      ['cropLeft', 'cropRight', 'cropTop', 'cropBottom'].some(
        (k) => Math.abs(extractParamScalar(params[k]) ?? 0) > 0.005
      );
    if (hasCrop) {
      issues.add({
        severity: 'warning',
        category: 'effect',
        feature: 'Crop / Zuschnitt',
        message: 'Clip-Zuschnitt (Crop) aus Camtasia wurde nicht automatisch übertragen.',
        suggestion: 'Bei Bedarf in Quick Cut über Skalierung/Position annähern.',
        trackName: track.name,
        clipName,
        startTime: startSec,
        endTime: startSec + rawDurSec,
      });
    }

    if (params.volume !== undefined) {
      applyVolumeAutomation(params.volume, clip, rawDurSec, track.name, startSec, startSec + rawDurSec);
    }

    applyTransitionsFromMedia(mediaObj, clip, track.name);
    applyCamtasiaEffects(mediaObj.effects, clip, track.name, startSec, startSec + rawDurSec);

    clips.push(clip);
    stats.videoClipsImported++;
    if (mediaStartSec > 0.05) stats.cutsDetected++;
    return clip;
  };

  const processAudioLikeMedia = (
    mediaObj: Record<string, unknown>,
    track: Track,
    timeOffsetSec: number,
    forcedName?: string
  ): AudioClip | null => {
    const startSec = Math.max(0, timeOffsetSec + Number(mediaObj.start ?? 0) / editRate);
    const rawDurSec = Math.max(0.1, Number(mediaObj.duration ?? editRate * 5) / editRate);
    const mediaStartSec = Math.max(0, Number(mediaObj.mediaStart ?? 0) / editRate);
    const rawMediaDurSec = Number(mediaObj.mediaDuration ?? 0) / editRate;
    const scalar = parseRational(mediaObj.scalar, 1);

    let speed = 1;
    if (rawMediaDurSec > 0.05 && rawDurSec > 0.05) speed = rawMediaDurSec / rawDurSec;
    else if (scalar > 0.01 && Math.abs(scalar - 1) > 0.01) speed = 1 / scalar;
    const rawTrimEnd =
      rawMediaDurSec > 0.05 ? mediaStartSec + rawMediaDurSec : mediaStartSec + rawDurSec * speed;

    const srcKey = String(mediaObj.src ?? '');
    const srcEntry = sourceMap.get(srcKey);
    const attrs = asObj(mediaObj.attributes) ?? {};
    const clipName =
      forcedName ||
      (typeof attrs.ident === 'string' && attrs.ident.trim()) ||
      srcEntry?.name ||
      `Audio ${stats.audioClipsImported + 1}`;

    const fallbackEntry: SourceEntry = srcEntry ?? {
      oldId: srcKey || makeId('src_a'),
      srcPath: srcKey,
      name: clipName,
      ext: extnameLower(srcKey),
      duration: Math.max(rawTrimEnd, 5),
      width: 0,
      height: 0,
      hasVideo: false,
      hasAudio: true,
      isImage: false,
      isTrec: extnameLower(srcKey) === '.trec',
    };

    const asset = ensureMediaPlaceholder(
      fallbackEntry,
      fallbackEntry.hasVideo ? 'video' : 'audio',
      startSec,
      track.name
    );

    const clip = defaultAudioClip(asset.id, track.id, clipName, startSec, mediaStartSec, rawTrimEnd, speed);
    if (Math.abs(speed - 1) > 0.02) stats.speedChangesImported++;

    const params = asObj(mediaObj.parameters) ?? {};
    applyVolumeAutomation(params.volume, clip, rawDurSec, track.name, startSec, startSec + rawDurSec);
    applyCamtasiaEffects(mediaObj.effects, clip, track.name, startSec, startSec + rawDurSec);

    clips.push(clip);
    stats.audioClipsImported++;
    if (mediaStartSec > 0.05) stats.cutsDetected++;
    return clip;
  };

  // Walk scene tracks
  const timeline = asObj(doc.timeline) ?? {};
  const sceneTrack = asObj(timeline.sceneTrack) ?? {};
  const scenes = asArr(sceneTrack.scenes);
  const firstScene = asObj(scenes[0]) ?? {};
  const csml = asObj(firstScene.csml) ?? {};
  const rawTracks = asArr(csml.tracks);

  const processTrackMediaItem = (
    item: Record<string, unknown>,
    track: Track,
    offsetSec: number
  ) => {
    const type = String(item._type ?? '');
    const itemStartSec = Math.max(0, offsetSec + Number(item.start ?? 0) / editRate);
    const itemDurSec = Math.max(0.1, Number(item.duration ?? 0) / editRate);

    if (type === 'UnifiedMedia') {
      const videoObj = asObj(item.video);
      const audioObj = asObj(item.audio);
      const attrs = asObj(item.attributes) ?? {};
      const ident = typeof attrs.ident === 'string' ? attrs.ident : undefined;

      if (videoObj) {
        processVideoLikeMedia(
          { ...videoObj, start: item.start, duration: item.duration },
          track,
          offsetSec,
          { audioDetached: Boolean(audioObj), forcedName: ident }
        );
      }
      if (audioObj) {
        const audioTrack = getOrCreateAudioTrack(track.order);
        processAudioLikeMedia(
          { ...audioObj, start: item.start, duration: item.duration },
          audioTrack,
          offsetSec,
          ident ? `${ident} (Audio)` : undefined
        );
      }
      return;
    }

    if (type === 'VMFile' || type === 'ScreenVMFile') {
      processVideoLikeMedia(item, track, offsetSec);
      return;
    }

    if (type === 'AMFile') {
      const audioTrack = track.kind === 'audio' ? track : getOrCreateAudioTrack(track.order);
      processAudioLikeMedia(item, audioTrack, offsetSec);
      return;
    }

    if (type === 'IMFile') {
      const srcEntry = sourceMap.get(String(item.src ?? ''));
      issues.add({
        severity: 'warning',
        category: 'media',
        feature: `Standbild (${srcEntry?.ext || 'Bild'})`,
        message: `Standbild „${srcEntry?.name || item.src}“ wird in Quick Cut nicht direkt unterstützt.`,
        suggestion: 'Bei Bedarf als kurzes MP4-Video exportieren und einfügen.',
        trackName: track.name,
        clipName: srcEntry?.name,
        startTime: itemStartSec,
        endTime: itemStartSec + itemDurSec,
        rawPath: srcEntry?.srcPath,
      });
      return;
    }

    if (type === 'Callout') {
      extractCalloutPopup(item, itemStartSec, itemDurSec, track.name);
      return;
    }

    if (type === 'Caption') {
      const text =
        (typeof asObj(item.captionAttributes)?.text === 'string'
          ? String(asObj(item.captionAttributes)!.text)
          : '') || textFromObj(item);
      if (text.trim()) {
        subtitles.push({
          id: makeId('sub'),
          start: round2(itemStartSec),
          end: round2(itemStartSec + Math.max(0.2, itemDurSec)),
          text: text.trim(),
        });
        stats.subtitlesImported++;
      }
      return;
    }

    if (type === 'Group') {
      const nestedMedias = asArr(item.medias);
      issues.add({
        severity: 'info',
        category: 'structure',
        feature: 'Gruppe (Compound Clip)',
        message: `Camtasia-Gruppe mit ${nestedMedias.length} Element(en) wurde flach aufgelöst.`,
        trackName: track.name,
        clipName: typeof asObj(item.attributes)?.ident === 'string' ? String(asObj(item.attributes)!.ident) : 'Gruppe',
        startTime: itemStartSec,
        endTime: itemStartSec + itemDurSec,
      });
      for (const child of nestedMedias) {
        const childObj = asObj(child);
        if (childObj) processTrackMediaItem(childObj, track, itemStartSec);
      }
      return;
    }

    if (type === 'StitchMedia' || type === 'StitchedMedia') {
      const inner = asArr(item.medias);
      for (const child of inner) {
        const childObj = asObj(child);
        if (childObj) processTrackMediaItem(childObj, track, itemStartSec);
      }
      return;
    }

    if (type) {
      issues.add({
        severity: 'warning',
        category: 'structure',
        feature: `Unbekanntes Element: ${type}`,
        message: `Camtasia-Element vom Typ „${type}“ konnte nicht übersetzt werden.`,
        trackName: track.name,
        startTime: itemStartSec,
        endTime: itemStartSec + itemDurSec,
      });
    }
  };

  rawTracks.forEach((rawTr, idx) => {
    const trObj = asObj(rawTr);
    if (!trObj) return;
    const medias = asArr(trObj.medias);
    const hasOnlyAudio =
      medias.length > 0 &&
      medias.every((m) => asObj(m)?._type === 'AMFile');

    const attrs = asObj(trObj.attributes) ?? {};
    const trackName =
      (typeof attrs.ident === 'string' && attrs.ident.trim()) ||
      (hasOnlyAudio ? `Audio ${idx + 1}` : `Spur ${idx + 1}`);

    const track: Track = {
      id: makeId(hasOnlyAudio ? 'tr_a' : 'tr_v'),
      name: trackName,
      kind: hasOnlyAudio ? 'audio' : 'video',
      order: idx,
      muted: Boolean(attrs.audioMuted),
      solo: false,
      locked: Boolean(attrs.trackLocked),
      visible: attrs.hidden !== true,
    };

    tracks.push(track);
    if (hasOnlyAudio) {
      audioTracksByOrder.set(idx, track);
    }

    // Track-level transitions mapped onto adjacent clips later
    const pendingTrackTransitions: Array<{ timeSec: number; name: string; durSec: number }> = [];
    for (const rawTrans of asArr(trObj.transitions)) {
      const tObj = asObj(rawTrans);
      if (!tObj) continue;
      pendingTrackTransitions.push({
        timeSec: Number(tObj.start ?? 0) / editRate,
        name: String(tObj.name ?? tObj.type ?? ''),
        durSec: Number(tObj.duration ?? editRate * 0.6) / editRate,
      });
    }

    for (const rawM of medias) {
      const mObj = asObj(rawM);
      if (mObj) processTrackMediaItem(mObj, track, 0);
    }

    // Attach track-level transitions to closest video clip start
    for (const pt of pendingTrackTransitions) {
      const mapped = mapTransitionName(pt.name);
      if (mapped.type === 'none') continue;
      const target = clips.find(
        (c): c is VideoClip =>
          c.kind === 'video' && c.trackId === track.id && Math.abs(c.start - pt.timeSec) < 0.75
      );
      if (target) {
        target.transitionIn = mapped.type;
        target.transitionDuration = round2(Math.max(0.15, Math.min(2.5, pt.durSec)));
        stats.transitionsMapped++;
        if (!mapped.exact) {
          issues.add({
            severity: 'info',
            category: 'transition',
            feature: `Übergang: ${pt.name}`,
            message: `Übergang „${pt.name}“ wurde auf „${mapped.type}“ angenähert.`,
            trackName: track.name,
            clipName: target.name,
            startTime: pt.timeSec,
            endTime: pt.timeSec + pt.durSec,
          });
        }
      } else {
        issues.add({
          severity: 'warning',
          category: 'transition',
          feature: `Übergang: ${pt.name}`,
          message: `Übergang „${pt.name}“ konnte keinem Schnittpunkt zugeordnet werden.`,
          trackName: track.name,
          startTime: pt.timeSec,
          endTime: pt.timeSec + pt.durSec,
        });
      }
    }
  });

  // Top-level timeline captions (Camtasia caption track)
  const timelineParams = asObj(timeline.parameters) ?? {};
  const captionsObj = asObj(timelineParams.captions);
  if (captionsObj) {
    const capKfs = asArr(captionsObj.keyframes);
    for (const rawCk of capKfs) {
      const ck = asObj(rawCk);
      if (!ck) continue;
      const val = asObj(ck.value) ?? {};
      const text = typeof val.text === 'string' ? val.text.trim() : '';
      if (!text) continue;
      const startSec = Number(ck.time ?? 0) / editRate;
      const durSec = Number(ck.duration ?? editRate * 2) / editRate;
      subtitles.push({
        id: makeId('sub'),
        start: round2(Math.max(0, startSec)),
        end: round2(Math.max(startSec + 0.3, startSec + durSec)),
        text,
      });
      stats.subtitlesImported++;
    }
  }

  // Timeline markers & quizzes (log clearly so nothing is silently lost)
  const markersArr = asArr(timelineParams.timelineMarkers ?? doc.markers);
  for (const rawMk of markersArr) {
    const mk = asObj(rawMk);
    if (!mk) continue;
    const tSec = Number(mk.time ?? 0) / editRate;
    const label = String(mk.name ?? mk.ident ?? mk.title ?? 'Marker');
    issues.add({
      severity: 'info',
      category: 'structure',
      feature: `Timeline-Marker: ${label}`,
      message: `Marker „${label}“ bei ${fmtSec(tSec)} wurde im Bericht vermerkt (Quick Cut hat keine Marker-Spur).`,
      startTime: tSec,
    });
  }

  const quizzes = asArr(timelineParams.quizzes ?? doc.quizzes);
  if (quizzes.length > 0) {
    issues.add({
      severity: 'warning',
      category: 'structure',
      feature: `Interaktive Quizze / Hotspots (${quizzes.length})`,
      message: 'Interaktive Camtasia-Quizze/Hotspots werden im MP4-Videoschnitt nicht unterstützt.',
    });
  }

  // Guarantee at least one video and one audio track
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

  // Remove empty unused auto-created tracks only if we have clips elsewhere, keep order clean
  const vTracks = tracks.filter((t) => t.kind === 'video');
  const aTracks = tracks.filter((t) => t.kind === 'audio');
  vTracks.forEach((t, i) => {
    t.order = i;
  });
  aTracks.forEach((t, i) => {
    t.order = i;
  });
  const orderedTracks = [...vTracks, ...aTracks];
  stats.tracksImported = orderedTracks.length;

  const missingMedia = Array.from(missingByOldId.values());
  stats.mediaMissing = missingMedia.length;

  // Compute total duration
  let totalDuration = 0;
  for (const c of clips) {
    const dur = Math.max(0.1, (c.trimEnd - c.trimStart) / Math.max(0.25, c.speed));
    totalDuration = Math.max(totalDuration, c.start + dur);
  }
  for (const p of popups) totalDuration = Math.max(totalDuration, p.end);
  for (const s of subtitles) totalDuration = Math.max(totalDuration, s.end);

  // Tally issues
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
    sourceApp: 'camtasia',
    sourceFormat,
    sourceVersion,
    projectName,
    aspectRatio,
    originalWidth: origWidth,
    originalHeight: origHeight,
    originalFps: editRate,
    timeUnit: `${editRate} Ticks/s`,
    totalDuration: round2(totalDuration),
    project,
    missingMedia,
    issues: issues.list,
    stats,
    embeddedFilesExtracted: 0,
    fileName,
  };
}

function textFromObj(obj: Record<string, unknown>): string {
  if (typeof obj.text === 'string') return obj.text;
  const def = asObj(obj.def);
  if (def && typeof def.text === 'string') return def.text;
  return '';
}

/**
 * Parses a legacy Camtasia 8 (.camproj) XML project file.
 */
export function parseCamtasiaCamproj(rawXml: string, fileName: string): ProjectImportResult {
  const issues = createIssueBuilder();
  const root = parseXml(rawXml);
  const projectName = basenameAnyOs(fileName).replace(/\.camproj$/i, '') || 'Camtasia 8 Import';

  // Detect resolution & editRate
  const editRateNode = findAllByTag(root, 'EditRate')[0];
  const editRate = Math.max(1, Number(textOf(editRateNode)) || attrNum(root.children[0], 'editRate') || 30);
  const projW = attrNum(findAllByTag(root, 'Dimension')[0], 'width') || 1920;
  const projH = attrNum(findAllByTag(root, 'Dimension')[0], 'height') || 1080;
  const { ratio: aspectRatio } = pickAspectRatio(projW, projH);

  // Build sourceBin
  const sourceMap = new Map<string, SourceEntry>();
  for (const srcNode of findAllByTag(root, 'Source')) {
    const id = attrStr(srcNode, 'id') || makeId('src');
    const srcPath = attrStr(srcNode, 'src') || textOf(srcNode, 'Path') || '';
    const ext = extnameLower(srcPath);
    const durRaw = attrNum(srcNode, 'duration') || Number(textOf(srcNode, 'Duration')) || 0;
    const isImage = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'].includes(ext);
    const isAudio = ['.mp3', '.wav', '.m4a', '.aac', '.wma', '.ogg'].includes(ext);
    sourceMap.set(id, {
      oldId: id,
      srcPath,
      name: basenameAnyOs(srcPath) || `Quelle_${id}`,
      ext,
      duration: Math.max(0.5, round2(durRaw > 1000 ? durRaw / editRate : durRaw || 10)),
      width: projW,
      height: projH,
      hasVideo: !isAudio,
      hasAudio: true,
      isImage,
      isTrec: ext === '.trec' || ext === '.camrec',
    });
  }

  const tracks: Track[] = [];
  const clips: TimelineClip[] = [];
  const popups: PopupItem[] = [];
  const subtitles: SubtitleItem[] = [];
  const missingByOldId = new Map<string, ImportMissingMedia>();
  const mediaPlaceholdersByOldId = new Map<string, MediaAsset>();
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

  const trackNodes = findAllByTag(root, 'GenericTrack');
  const legacyTracks = trackNodes.length > 0 ? trackNodes : findAllByTag(root, 'Track');

  const registerMissing = (src: SourceEntry, kind: 'video' | 'audio', start: number, trackName: string) => {
    if (!mediaPlaceholdersByOldId.has(src.oldId)) {
      mediaPlaceholdersByOldId.set(
        src.oldId,
        buildMediaPlaceholder({
          oldId: src.oldId,
          name: src.name,
          originalPath: src.srcPath,
          duration: src.duration,
          type: kind,
          width: src.width,
          height: src.height,
        })
      );
    }
    const prev = missingByOldId.get(src.oldId);
    if (prev) {
      prev.usedInClips++;
    } else {
      missingByOldId.set(src.oldId, {
        oldId: src.oldId,
        name: src.name,
        originalPath: src.srcPath || src.name,
        ext: src.ext,
        expectedDuration: src.duration,
        type: kind,
        isTrec: src.isTrec || undefined,
        isImage: src.isImage || undefined,
        usedInClips: 1,
        firstStart: round2(start),
        trackName,
      });
    }
  };

  const timeToSec = (v: number | undefined, fallback = 0): number => {
    if (v === undefined || !Number.isFinite(v)) return fallback;
    // Camtasia 8 stores frames/ticks (typically editRate=30 or 10000000)
    return v / editRate;
  };

  legacyTracks.forEach((trNode, idx) => {
    const mediaNodes = [
      ...childrenByTag(trNode, 'VMFile'),
      ...childrenByTag(trNode, 'AMFile'),
      ...childrenByTag(trNode, 'ScreenVMFile'),
      ...childrenByTag(trNode, 'IMFile'),
      ...childrenByTag(trNode, 'Callout'),
      ...childrenByTag(trNode, 'Caption'),
    ];
    const mediasContainer = firstChild(trNode, 'Medias');
    if (mediasContainer) {
      mediaNodes.push(
        ...mediasContainer.children.filter((c) =>
          ['vmfile', 'amfile', 'screenvmfile', 'imfile', 'callout', 'caption'].includes(c.tag.toLowerCase())
        )
      );
    }

    const isAudioOnly =
      mediaNodes.length > 0 && mediaNodes.every((n) => n.tag.toLowerCase() === 'amfile');
    const trackName =
      attrStr(trNode, 'name', 'ident') || (isAudioOnly ? `Audio ${idx + 1}` : `Spur ${idx + 1}`);
    const track: Track = {
      id: makeId(isAudioOnly ? 'tr_a' : 'tr_v'),
      name: trackName,
      kind: isAudioOnly ? 'audio' : 'video',
      order: idx,
      muted: attrStr(trNode, 'muted') === '1' || attrStr(trNode, 'muted') === 'true',
      solo: false,
      locked: attrStr(trNode, 'locked') === '1',
      visible: attrStr(trNode, 'hidden') !== '1',
    };
    tracks.push(track);

    for (const mNode of mediaNodes) {
      const tag = mNode.tag.toLowerCase();
      const start = Math.max(0, timeToSec(attrNum(mNode, 'start'), 0));
      const dur = Math.max(0.1, timeToSec(attrNum(mNode, 'duration'), 5));
      const mediaStart = Math.max(0, timeToSec(attrNum(mNode, 'mediaStart'), 0));
      const mediaDur = timeToSec(attrNum(mNode, 'mediaDuration'), dur);
      const speed = dur > 0.05 && mediaDur > 0.05 ? mediaDur / dur : 1;

      if (tag === 'callout') {
        const text = textOf(mNode, 'Text') || attrStr(mNode, 'text') || '';
        const clean = text.replace(/<[^>]+>/g, '').trim();
        if (clean) {
          popups.push({
            id: makeId('pop'),
            start: round2(start),
            end: round2(start + Math.max(0.5, dur)),
            text: clean,
            template: detectPopupTemplate(clean),
            xPct: 50,
            yPct: 80,
            fontSize: 28,
            animDuration: 0.35,
            animation: 'pop',
            theme: 'glass-dark',
          });
          stats.calloutsConverted++;
        } else {
          issues.add({
            severity: 'warning',
            category: 'text',
            feature: 'Legacy Callout',
            message: 'Textfreies Camtasia-8-Callout konnte nicht übernommen werden.',
            trackName,
            startTime: start,
            endTime: start + dur,
          });
        }
        continue;
      }

      if (tag === 'caption') {
        const text = textOf(mNode, 'Text') || attrStr(mNode, 'text') || '';
        if (text.trim()) {
          subtitles.push({
            id: makeId('sub'),
            start: round2(start),
            end: round2(start + Math.max(0.2, dur)),
            text: text.trim(),
          });
          stats.subtitlesImported++;
        }
        continue;
      }

      const srcId = attrStr(mNode, 'src') || textOf(mNode, 'Source') || makeId('src');
      const srcEntry: SourceEntry = sourceMap.get(srcId) ?? {
        oldId: srcId,
        srcPath: srcId,
        name: basenameAnyOs(srcId) || `Clip_${srcId}`,
        ext: extnameLower(srcId),
        duration: Math.max(mediaStart + mediaDur, 5),
        width: projW,
        height: projH,
        hasVideo: tag !== 'amfile',
        hasAudio: true,
        isImage: tag === 'imfile',
        isTrec: tag === 'screenvmfile',
      };

      if (tag === 'imfile' || srcEntry.isImage) {
        issues.add({
          severity: 'warning',
          category: 'media',
          feature: 'Standbild (IMFile)',
          message: `Standbild „${srcEntry.name}“ wird nicht direkt unterstützt.`,
          trackName,
          startTime: start,
          endTime: start + dur,
          rawPath: srcEntry.srcPath,
        });
        continue;
      }

      if (tag === 'amfile') {
        registerMissing(srcEntry, 'audio', start, trackName);
        const clip = defaultAudioClip(
          srcEntry.oldId,
          track.id,
          srcEntry.name,
          start,
          mediaStart,
          mediaStart + mediaDur,
          speed
        );
        clips.push(clip);
        stats.audioClipsImported++;
        if (mediaStart > 0.05) stats.cutsDetected++;
      } else {
        registerMissing(srcEntry, 'video', start, trackName);
        if (srcEntry.isTrec) {
          issues.add({
            severity: 'error',
            category: 'media',
            feature: `Camtasia Aufnahme (${srcEntry.ext || '.camrec/.trec'})`,
            message: `„${srcEntry.name}“ nutzt ein proprietäres Camtasia-Aufnahmeformat.`,
            suggestion: 'Als MP4 exportieren und im Import-Dialog neu verknüpfen.',
            trackName,
            startTime: start,
            endTime: start + dur,
            rawPath: srcEntry.srcPath,
          });
        }
        const clip = defaultVideoClip(
          srcEntry.oldId,
          track.id,
          srcEntry.name,
          start,
          mediaStart,
          mediaStart + mediaDur,
          speed
        );
        const transNode = firstChild(mNode, 'Transition');
        if (transNode) {
          const tName = attrStr(transNode, 'name', 'type') || 'fade';
          const mapped = mapTransitionName(tName);
          clip.transitionIn = mapped.type as TransitionType;
          clip.transitionDuration = round2(
            Math.max(0.15, Math.min(2.5, timeToSec(attrNum(transNode, 'duration'), 0.6)))
          );
          stats.transitionsMapped++;
        }
        clips.push(clip);
        stats.videoClipsImported++;
        if (mediaStart > 0.05) stats.cutsDetected++;
        if (Math.abs(speed - 1) > 0.02) stats.speedChangesImported++;
      }
    }
  });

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
  tracks.filter((t) => t.kind === 'video').forEach((t, i) => (t.order = i));
  tracks.filter((t) => t.kind === 'audio').forEach((t, i) => (t.order = i));

  stats.tracksImported = tracks.length;
  const missingMedia = Array.from(missingByOldId.values());
  stats.mediaMissing = missingMedia.length;

  let totalDuration = 0;
  for (const c of clips) {
    totalDuration = Math.max(totalDuration, c.start + (c.trimEnd - c.trimStart) / Math.max(0.25, c.speed));
  }
  for (const p of popups) totalDuration = Math.max(totalDuration, p.end);
  for (const s of subtitles) totalDuration = Math.max(totalDuration, s.end);

  issues.add({
    severity: 'info',
    category: 'format',
    feature: 'Camtasia 8 (.camproj) XML',
    message: 'Älteres XML-Projektformat erkannt; einige Zoom-n-Pan-Kurven und Effekte sollten kurz geprüft werden.',
  });

  for (const iss of issues.list) {
    if (iss.severity === 'error') stats.errorsCount++;
    else if (iss.severity === 'warning') stats.warningsCount++;
    else stats.infoCount++;
  }

  return {
    sourceApp: 'camtasia',
    sourceFormat: 'camtasia-camproj',
    sourceVersion: 'Camtasia ≤8 (XML)',
    projectName,
    aspectRatio,
    originalWidth: projW,
    originalHeight: projH,
    originalFps: editRate,
    timeUnit: `${editRate} Ticks/s`,
    totalDuration: round2(totalDuration),
    project: {
      id: makeId('proj'),
      name: projectName,
      aspectRatio,
      fitMode: 'blur-bg',
      tracks,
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
    },
    missingMedia,
    issues: issues.list,
    stats,
    embeddedFilesExtracted: 0,
    fileName,
  };
}
