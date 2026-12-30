import path from 'path';
import type {
  AudioClip,
  MediaAsset,
  PopupItem,
  ProjectState,
  Track,
  TransitionType,
  VideoClip,
} from '../../src/types';
import type {
  ImportMissingMedia,
  ImportStats,
  ProjectImportResult,
} from '../../src/types/projectImport';
import {
  basenameAnyOs,
  clampSpeed,
  clampVolume,
  createIssueBuilder,
  extnameLower,
  fmtSec,
  makeId,
  pickAspectRatio,
  round2,
  round3,
} from './featureMaps';
import {
  attrStr,
  childrenByTag,
  firstChild,
  parseXml,
  type XmlNode,
} from './xmlParser';

const AUDIO_EXT_SET = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus', '.wma']);
const IMAGE_EXT_SET = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.svg']);

function getProps(node: XmlNode | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!node) return map;
  for (const prop of childrenByTag(node, 'property')) {
    const name = attrStr(prop, 'name');
    if (!name) continue;
    map[name] = prop.text?.trim() ?? '';
  }
  return map;
}

/**
 * Parses MLT/Shotcut timecodes ("HH:MM:SS.mmm", "MM:SS.mmm", "SS.mmm", or integer frame counts).
 */
function parseMltTime(raw: string | undefined, fps: number): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;

  if (trimmed.includes(':')) {
    const parts = trimmed.split(':').map((p) => Number(p.replace(',', '.')));
    if (parts.some((n) => !Number.isFinite(n))) return undefined;
    if (parts.length === 3) {
      return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
    if (parts.length === 2) {
      return Math.max(0, parts[0] * 60 + parts[1]);
    }
    return undefined;
  }

  // Integer without decimal point is a frame count in MLT
  if (/^\d+$/.test(trimmed)) {
    const frames = Number(trimmed);
    return Number.isFinite(frames) ? Math.max(0, frames / Math.max(1, fps)) : undefined;
  }

  const num = Number(trimmed.replace(',', '.'));
  return Number.isFinite(num) ? Math.max(0, num) : undefined;
}

function parseMltDbOrLinearVolume(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const s = raw.trim().toLowerCase();
  if (!s) return undefined;
  // Keyframe expression: take first keyframe value if present
  const firstToken = s.split(';')[0]?.trim() || s;
  const valPart = firstToken.includes('=') ? firstToken.split('=').slice(1).join('=').trim() : firstToken;

  if (valPart.includes('db')) {
    const db = Number(valPart.replace('db', '').trim().replace(',', '.'));
    if (!Number.isFinite(db)) return undefined;
    return clampVolume(Math.pow(10, db / 20));
  }
  const num = Number(valPart.replace(',', '.'));
  if (!Number.isFinite(num)) return undefined;
  return clampVolume(num);
}

function parseNumericProp(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const firstToken = raw.split(';')[0]?.trim() || raw.trim();
  const valPart = firstToken.includes('=') ? firstToken.split('=').slice(1).join('=').trim() : firstToken;
  const n = Number(valPart.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

function parseAffineRect(
  raw: string | undefined,
  projW: number,
  projH: number
): { xPct?: number; yPct?: number; scale?: number } | null {
  if (!raw) return null;
  const firstToken = raw.split(';')[0]?.trim() || raw.trim();
  const valPart = firstToken.includes('=') ? firstToken.split('=').slice(1).join('=').trim() : firstToken;
  const parts = valPart.split(/[\s,]+/).filter(Boolean);
  if (parts.length < 4) return null;

  const isPct = parts.some((p) => p.endsWith('%'));
  const toNum = (tok: string, ref: number) => {
    const cleaned = tok.replace('%', '');
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return NaN;
    return tok.endsWith('%') ? (n / 100) * ref : n;
  };

  const x = toNum(parts[0], projW);
  const y = toNum(parts[1], projH);
  const w = toNum(parts[2], projW);
  const h = toNum(parts[3], projH);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;

  const scale = round2(Math.max(0.05, Math.min(20, w / Math.max(1, projW))));
  const cx = x + w / 2;
  const cy = y + h / 2;
  const xPct = round2(((cx - projW / 2) / Math.max(1, projW)) * 100);
  const yPct = round2(((cy - projH / 2) / Math.max(1, projH)) * 100);

  if (isPct || Math.abs(scale - 1) > 0.01 || Math.abs(xPct) > 0.2 || Math.abs(yPct) > 0.2) {
    return { xPct, yPct, scale };
  }
  return { xPct: 0, yPct: 0, scale: 1 };
}

function stripTimewarpPrefix(resource: string): { path: string; speed: number } {
  const trimmed = resource.trim();
  const m = trimmed.match(/^(-?\d+(?:\.\d+)?):(.+)$/);
  // Avoid matching Windows drive letters like "C:\..."
  if (m && !/^[a-zA-Z]$/.test(m[1])) {
    const spd = Number(m[1]);
    if (Number.isFinite(spd) && Math.abs(spd) > 0.01) {
      return { path: m[2].trim(), speed: Math.abs(spd) };
    }
  }
  return { path: trimmed, speed: 1 };
}

function resolveResourcePath(rawResource: string, rootDir: string): string {
  const cleaned = rawResource.trim().replace(/^file:\/\/\/?/i, '');
  if (!cleaned) return '';
  // Keep Windows absolute paths intact on Linux
  if (/^[a-zA-Z]:[\\/]/.test(cleaned) || cleaned.startsWith('/')) {
    return cleaned;
  }
  if (rootDir) {
    return path.posix.join(rootDir.replace(/\\/g, '/'), cleaned.replace(/\\/g, '/'));
  }
  return cleaned;
}

function mapShotcutTransition(resource: string): TransitionType {
  const lower = resource.toLowerCase();
  if (!lower || lower.includes('dissolve') || lower.includes('mix')) return 'fade';
  if (lower.includes('bar-h') || lower.includes('left') || lower.includes('right')) return 'wipeleft';
  if (lower.includes('bar-v') || lower.includes('top') || lower.includes('bottom')) return 'wipeup';
  if (lower.includes('circle') || lower.includes('iris')) return 'circleopen';
  if (lower.includes('slide')) return 'slideleft';
  return 'fade';
}

function makeDefaultVideoClip(params: {
  mediaId: string;
  trackId: string;
  name: string;
  start: number;
  trimStart: number;
  trimEnd: number;
  speed: number;
}): VideoClip {
  return {
    id: makeId('vc'),
    mediaId: params.mediaId,
    trackId: params.trackId,
    name: params.name,
    kind: 'video',
    start: round2(Math.max(0, params.start)),
    trimStart: round2(Math.max(0, params.trimStart)),
    trimEnd: round2(Math.max(params.trimStart + 0.05, params.trimEnd)),
    speed: clampSpeed(params.speed),
    volume: 1,
    muted: false,
    fadeInSec: 0,
    fadeOutSec: 0,
    xPct: 0,
    yPct: 0,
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
  };
}

/**
 * Parses a Shotcut / MLT XML project file (.mlt).
 */
export function parseShotcutMlt(rawXml: string, fileName: string): ProjectImportResult {
  const doc = parseXml(rawXml);
  const mlt = firstChild(doc, 'mlt');
  if (!mlt) {
    throw new Error('Die Datei enthält kein gültiges Shotcut/MLT-Wurzelelement (<mlt>).');
  }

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

  const mltTitle = attrStr(mlt, 'title') || '';
  const sourceVersion = attrStr(mlt, 'version');
  const rootDir = attrStr(mlt, 'root') || '';
  const projectName =
    mltTitle.trim() || basenameAnyOs(fileName).replace(/\.mlt$/i, '') || 'Shotcut Import';

  // Profile (resolution & FPS)
  const profile = firstChild(mlt, 'profile');
  const origWidth = Number(attrStr(profile, 'width') || 1920) || 1920;
  const origHeight = Number(attrStr(profile, 'height') || 1080) || 1080;
  const fpsNum = Number(attrStr(profile, 'frame_rate_num') || 30) || 30;
  const fpsDen = Number(attrStr(profile, 'frame_rate_den') || 1) || 1;
  const fps = Math.max(1, round3(fpsNum / Math.max(0.001, fpsDen)));
  const { ratio: aspectRatio, exact: arExact } = pickAspectRatio(origWidth, origHeight);

  if (!arExact) {
    issues.add({
      severity: 'info',
      category: 'format',
      feature: 'Seitenverhältnis',
      message: `Originalauflösung ${origWidth}×${origHeight} wurde auf „${aspectRatio}“ abgebildet.`,
    });
  }

  // Index producers, chains, playlists, and tractors by id
  const producerNodes = new Map<string, XmlNode>();
  const playlistNodes = new Map<string, XmlNode>();
  const tractorNodes = new Map<string, XmlNode>();
  const allTractors: XmlNode[] = [];

  for (const ch of mlt.children) {
    const tag = ch.tag.toLowerCase();
    const id = attrStr(ch, 'id');
    if (!id) continue;
    if (tag === 'producer' || tag === 'chain') {
      producerNodes.set(id, ch);
    } else if (tag === 'playlist') {
      playlistNodes.set(id, ch);
    } else if (tag === 'tractor') {
      tractorNodes.set(id, ch);
      allTractors.push(ch);
    }
  }

  // Pick main multitrack tractor (Shotcut sets property shotcut="1" on the timeline tractor)
  const mainTractor =
    allTractors.find((t) => {
      const p = getProps(t);
      return p['shotcut'] === '1' && Boolean(firstChild(t, 'multitrack'));
    }) ??
    [...allTractors].reverse().find((t) => Boolean(firstChild(t, 'multitrack')));

  // Build media assets & missing-media entries lazily per referenced producer
  const mediaByProducerId = new Map<string, MediaAsset>();
  const missingByOldId = new Map<string, ImportMissingMedia>();

  const registerMediaForProducer = (
    producerId: string,
    trackName: string,
    clipStart: number,
    clipDur: number
  ): { asset: MediaAsset; speedFromProducer: number } | null => {
    const node = producerNodes.get(producerId);
    if (!node) return null;
    const props = getProps(node);
    const service = (props['mlt_service'] || '').toLowerCase();
    const rawRes = props['warp_resource'] || props['resource'] || '';

    // Skip Shotcut black/color generators unless they are text overlays (handled separately)
    if (service === 'color' || rawRes === 'black' || rawRes === '0' || !rawRes || rawRes.startsWith('#')) {
      return null;
    }

    const stripped = stripTimewarpPrefix(rawRes);
    const warpSpeed = Number(props['warp_speed']);
    const speedFromProducer =
      Number.isFinite(warpSpeed) && Math.abs(warpSpeed) > 0.01 ? Math.abs(warpSpeed) : stripped.speed;
    const resolvedPath = resolveResourcePath(stripped.path, rootDir);
    const name = props['shotcut:caption']?.trim() || basenameAnyOs(resolvedPath) || producerId;
    const ext = extnameLower(resolvedPath) || '.mp4';
    const isImage = IMAGE_EXT_SET.has(ext) || service === 'qimage' || service === 'pixbuf';
    const isAudio = !isImage && (AUDIO_EXT_SET.has(ext) || props['video_index'] === '-1');
    const prodLen = parseMltTime(props['length'], fps) ?? parseMltTime(attrStr(node, 'out'), fps) ?? clipDur;
    const expectedDur = Math.max(0.5, prodLen || clipDur || 5);
    const hasAudio = isImage ? false : props['audio_index'] !== '-1';

    let asset = mediaByProducerId.get(producerId);
    if (!asset) {
      const oldId = `sc_${producerId}`;
      asset = {
        id: oldId,
        name,
        type: isImage ? 'image' : isAudio ? 'audio' : 'video',
        mimeType: isImage ? 'image/png' : isAudio ? 'audio/mpeg' : 'video/mp4',
        size: 0,
        duration: isImage ? Math.max(5, expectedDur) : expectedDur,
        width: isImage || !isAudio ? origWidth : 0,
        height: isImage || !isAudio ? origHeight : 0,
        hasAudio,
        url: '',
        serverFile: '',
        offline: true,
        isLinked: true,
        sourcePath: resolvedPath || undefined,
      };
      mediaByProducerId.set(producerId, asset);
      missingByOldId.set(oldId, {
        oldId,
        name,
        originalPath: resolvedPath || name,
        ext,
        expectedDuration: asset.duration,
        type: isAudio ? 'audio' : 'video',
        isImage,
        usedInClips: 1,
        firstStart: round2(clipStart),
        trackName,
      });
    } else {
      const miss = missingByOldId.get(asset.id);
      if (miss) {
        miss.usedInClips += 1;
        if (asset.duration < expectedDur) {
          asset.duration = expectedDur;
          miss.expectedDuration = expectedDur;
        }
      }
    }

    return { asset, speedFromProducer };
  };

  // Apply MLT <filter> nodes onto a video clip (and collect dynamictext callouts)
  const applyFiltersToVideoClip = (
    filters: XmlNode[],
    clip: VideoClip,
    trackName: string,
    clipEnd: number,
    outPopups: PopupItem[]
  ) => {
    for (const flt of filters) {
      const props = getProps(flt);
      if (props['disable'] === '1') continue;
      const service = (props['mlt_service'] || '').toLowerCase();
      const shotcutFilter = (props['shotcut:filter'] || '').toLowerCase();
      const fIn = parseMltTime(attrStr(flt, 'in'), fps) ?? 0;
      const fOut = parseMltTime(attrStr(flt, 'out'), fps);
      const filterDur = fOut !== undefined ? Math.max(0.05, fOut - fIn) : undefined;

      if (service === 'volume' || shotcutFilter === 'volume') {
        const vol = parseMltDbOrLinearVolume(props['level']);
        if (vol !== undefined) {
          clip.volume = vol;
          stats.audioFxMapped++;
        }
        continue;
      }

      if (service === 'fadeinvolume' || shotcutFilter === 'fadeinvolume') {
        clip.fadeInSec = round2(Math.max(clip.fadeInSec, filterDur ?? 1));
        stats.audioFxMapped++;
        continue;
      }

      if (service === 'fadeoutvolume' || shotcutFilter === 'fadeoutvolume') {
        clip.fadeOutSec = round2(Math.max(clip.fadeOutSec, filterDur ?? 1));
        stats.audioFxMapped++;
        continue;
      }

      if (service === 'fadeinbrightness' || shotcutFilter === 'fadeinvideo') {
        clip.transitionIn = 'fadeblack';
        clip.transitionDuration = round2(Math.max(0.1, Math.min(5, filterDur ?? 0.8)));
        stats.transitionsMapped++;
        continue;
      }

      if (service === 'fadeoutbrightness' || shotcutFilter === 'fadeoutvideo') {
        clip.animOut = 'fade';
        clip.animDuration = round2(Math.max(0.1, Math.min(5, filterDur ?? 0.8)));
        stats.transitionsMapped++;
        continue;
      }

      if (service === 'brightness' || shotcutFilter === 'brightness') {
        const level = parseNumericProp(props['level']);
        if (level !== undefined) {
          clip.brightness = round2(Math.max(0.1, Math.min(4, level)));
          stats.colorAdjustmentsMapped++;
        }
        continue;
      }

      if (service.includes('saturation') || shotcutFilter.includes('saturation')) {
        const sat = parseNumericProp(props['saturation'] || props['level'] || props['0']);
        if (sat !== undefined) {
          clip.saturation = round2(Math.max(0, Math.min(4, sat)));
          stats.colorAdjustmentsMapped++;
        }
        continue;
      }

      if (service.includes('contrast') || shotcutFilter.includes('contrast')) {
        const val = parseNumericProp(props['contrast'] || props['level'] || props['0']);
        if (val !== undefined) {
          const mapped = val > 2 ? val / 50 : val;
          clip.contrast = round2(Math.max(0.1, Math.min(4, mapped)));
          stats.colorAdjustmentsMapped++;
        }
        continue;
      }

      if (service === 'affinesizeposition' || service === 'affine' || shotcutFilter === 'affinesizeposition') {
        const rect = parseAffineRect(props['transition.rect'], origWidth, origHeight);
        if (rect) {
          if (rect.xPct !== undefined) clip.xPct = rect.xPct;
          if (rect.yPct !== undefined) clip.yPct = rect.yPct;
          if (rect.scale !== undefined) clip.scale = rect.scale;
          stats.effectsMapped++;
        }
        const rot = parseNumericProp(props['transition.fix_rotate_x']);
        if (rot !== undefined && Math.abs(rot) > 0.1) {
          clip.rotation = round2(rot);
          stats.effectsMapped++;
        }
        continue;
      }

      if (service.includes('blur') || shotcutFilter.includes('blur')) {
        const amt = parseNumericProp(props['sigma'] || props['0'] || props['amount'] || props['hblur']);
        clip.blur = round2(Math.max(0.5, Math.min(40, amt !== undefined ? amt * 0.5 : 4)));
        stats.effectsMapped++;
        continue;
      }

      if (service.includes('sharp') || service === 'unsharp' || shotcutFilter.includes('sharp')) {
        const amt = parseNumericProp(props['amount'] || props['luma_amount'] || props['0']);
        clip.sharpness = round2(Math.max(0.1, Math.min(2, amt !== undefined ? amt : 0.6)));
        stats.effectsMapped++;
        continue;
      }

      if (service.includes('vignette') || shotcutFilter.includes('vignette')) {
        clip.vignette = 0.45;
        stats.effectsMapped++;
        continue;
      }

      if (service === 'dynamictext' || service === 'qtext' || shotcutFilter.includes('dynamictext')) {
        const txt = (props['argument'] || props['text'] || '').trim();
        if (txt) {
          outPopups.push({
            id: makeId('pop'),
            trackId: clip.trackId,
            start: round2(clip.start),
            end: round2(Math.max(clip.start + 0.5, clipEnd)),
            text: txt.slice(0, 120),
            xPct: 0,
            yPct: 35,
            fontSize: 32,
            animDuration: 0.35,
            animation: 'fade',
            theme: 'dark-box',
          });
          stats.calloutsConverted++;
        }
        continue;
      }

      if (service === 'frei0r.greenscreen' || service.includes('chroma') || service.includes('colorkey')) {
        issues.add({
          severity: 'info',
          category: 'effect',
          feature: 'Chroma Key',
          message: `Shotcut Chroma-Key (${service}) erkannt – bitte in Quick Cut im Effekte-Tab feinjustieren.`,
          trackName,
          clipName: clip.name,
          startTime: clip.start,
        });
        continue;
      }

      if (service.includes('crop') || shotcutFilter.includes('crop')) {
        issues.add({
          severity: 'warning',
          category: 'effect',
          feature: 'Zuschneiden (Crop)',
          message: `Shotcut Crop-Filter erkannt – bitte über „Zuschneiden & Zoomen“ in Quick Cut nachstellen.`,
          trackName,
          clipName: clip.name,
          startTime: clip.start,
        });
        continue;
      }

      // Skip internal Shotcut metadata/helper filters
      if (
        service === 'audiolevel' ||
        service === 'mix' ||
        service === 'panner' ||
        !service
      ) {
        continue;
      }

      issues.add({
        severity: 'warning',
        category: 'effect',
        feature: shotcutFilter || service,
        message: `Shotcut-Filter „${shotcutFilter || service}“ wird nicht direkt unterstützt (${fmtSec(clip.start)}).`,
        trackName,
        clipName: clip.name,
        startTime: clip.start,
      });
    }
  };

  const applyFiltersToAudioClip = (filters: XmlNode[], clip: AudioClip) => {
    for (const flt of filters) {
      const props = getProps(flt);
      if (props['disable'] === '1') continue;
      const service = (props['mlt_service'] || '').toLowerCase();
      const shotcutFilter = (props['shotcut:filter'] || '').toLowerCase();
      const fIn = parseMltTime(attrStr(flt, 'in'), fps) ?? 0;
      const fOut = parseMltTime(attrStr(flt, 'out'), fps);
      const filterDur = fOut !== undefined ? Math.max(0.05, fOut - fIn) : undefined;

      if (service === 'volume' || shotcutFilter === 'volume') {
        const vol = parseMltDbOrLinearVolume(props['level']);
        if (vol !== undefined) {
          clip.volume = vol;
          stats.audioFxMapped++;
        }
      } else if (service === 'fadeinvolume' || shotcutFilter === 'fadeinvolume') {
        clip.fadeInSec = round2(Math.max(clip.fadeInSec, filterDur ?? 1));
        stats.audioFxMapped++;
      } else if (service === 'fadeoutvolume' || shotcutFilter === 'fadeoutvolume') {
        clip.fadeOutSec = round2(Math.max(clip.fadeOutSec, filterDur ?? 1));
        stats.audioFxMapped++;
      }
    }
  };

  // Determine ordered track refs from main tractor (or fallback to all non-bin playlists)
  const trackRefs: Array<{ playlistId: string; hide: string }> = [];
  if (mainTractor) {
    const mt = firstChild(mainTractor, 'multitrack');
    for (const tr of childrenByTag(mt, 'track')) {
      const prodId = attrStr(tr, 'producer');
      if (!prodId || prodId === 'background' || prodId === 'main_bin') continue;
      if (!playlistNodes.has(prodId)) continue;
      trackRefs.push({ playlistId: prodId, hide: (attrStr(tr, 'hide') || '').toLowerCase() });
    }
  }
  if (trackRefs.length === 0) {
    for (const [id] of playlistNodes) {
      if (id === 'main_bin' || id === 'background') continue;
      trackRefs.push({ playlistId: id, hide: '' });
    }
  }

  const tracks: Track[] = [];
  const clips: Array<VideoClip | AudioClip> = [];
  const popups: PopupItem[] = [];
  const seenMediaIdsOnTimeline = new Set<string>();
  let vCount = 0;
  let aCount = 0;

  for (let tIdx = 0; tIdx < trackRefs.length; tIdx++) {
    const { playlistId, hide } = trackRefs[tIdx];
    const pl = playlistNodes.get(playlistId);
    if (!pl) continue;
    const plProps = getProps(pl);
    const isAudioTrack = plProps['shotcut:audio'] === '1' && plProps['shotcut:video'] !== '1';
    const plHide = plProps['hide'] || '';
    const trackName =
      plProps['shotcut:name']?.trim() ||
      (isAudioTrack ? `Audio ${++aCount}` : `Video ${++vCount}`);

    if (isAudioTrack && !plProps['shotcut:name']) {
      // counter already incremented
    } else if (!isAudioTrack && !plProps['shotcut:name']) {
      // counter already incremented
    } else {
      if (isAudioTrack) aCount++;
      else vCount++;
    }

    const trackId = makeId('tr');
    const track: Track = {
      id: trackId,
      name: trackName,
      kind: isAudioTrack ? 'audio' : 'video',
      order: tIdx,
      muted: hide === 'audio' || hide === 'both' || plHide === '2' || plHide === '3',
      solo: false,
      locked: plProps['shotcut:lockTrack'] === '1',
      visible: !(hide === 'video' || hide === 'both' || plHide === '1' || plHide === '3'),
    };
    tracks.push(track);

    let cursorSec = 0;
    let pendingTransition: { type: TransitionType; duration: number } | null = null;
    const playlistFilters = childrenByTag(pl, 'filter');

    for (const item of pl.children) {
      const tag = item.tag.toLowerCase();

      if (tag === 'blank') {
        const len = parseMltTime(attrStr(item, 'length'), fps) ?? 0;
        cursorSec += Math.max(0, len);
        continue;
      }

      if (tag !== 'entry') continue;

      const prodId = attrStr(item, 'producer') || '';
      const rawIn = attrStr(item, 'in');
      const rawOut = attrStr(item, 'out');
      const inSec = parseMltTime(rawIn, fps) ?? 0;
      const outSec = parseMltTime(rawOut, fps);
      const isFrameCount = Boolean(rawOut && /^\d+$/.test(rawOut.trim()));
      const entryDur =
        outSec !== undefined
          ? Math.max(0.05, outSec - inSec + (isFrameCount ? 1 / fps : 0))
          : 5;

      // Detect nested Shotcut transition tractor (shotcut:transition="lumaMix")
      const nestedTractor = tractorNodes.get(prodId);
      if (nestedTractor) {
        const tProps = getProps(nestedTractor);
        if (tProps['shotcut:transition']) {
          const transNodes = childrenByTag(nestedTractor, 'transition');
          const lumaNode = transNodes.find((tn) => {
            const tp = getProps(tn);
            return (tp['mlt_service'] || '').toLowerCase() === 'luma';
          });
          const lumaProps = getProps(lumaNode);
          const transType = mapShotcutTransition(lumaProps['resource'] || tProps['shotcut:transition']);
          pendingTransition = {
            type: transType,
            duration: round2(Math.max(0.1, Math.min(5, entryDur))),
          };
          stats.transitionsMapped++;
          cursorSec += entryDur;
          continue;
        }
      }

      // Handle text/color generator producers directly (create PopupItem)
      const prodNode = producerNodes.get(prodId);
      const entryFilters = [
        ...playlistFilters,
        ...childrenByTag(prodNode, 'filter'),
        ...childrenByTag(item, 'filter'),
      ];

      const reg = registerMediaForProducer(prodId, trackName, cursorSec, entryDur);
      if (!reg) {
        // Check if it's a Shotcut Text: Simple clip on a transparent/color generator
        for (const flt of entryFilters) {
          const fp = getProps(flt);
          const svc = (fp['mlt_service'] || '').toLowerCase();
          if ((svc === 'dynamictext' || svc === 'qtext') && fp['argument']?.trim()) {
            popups.push({
              id: makeId('pop'),
              trackId,
              start: round2(cursorSec),
              end: round2(cursorSec + entryDur),
              text: fp['argument'].trim().slice(0, 120),
              xPct: 0,
              yPct: 0,
              fontSize: 36,
              animDuration: 0.35,
              animation: 'fade',
              theme: 'dark-box',
            });
            stats.calloutsConverted++;
          }
        }
        cursorSec += entryDur;
        continue;
      }

      const { asset, speedFromProducer } = reg;
      if (seenMediaIdsOnTimeline.has(asset.id)) {
        stats.cutsDetected++;
      } else {
        seenMediaIdsOnTimeline.add(asset.id);
      }

      const speed = clampSpeed(speedFromProducer);
      if (Math.abs(speed - 1) > 0.01) {
        stats.speedChangesImported++;
      }

      const trimStart = round2(inSec * speed);
      const trimEnd = round2(trimStart + entryDur * speed);

      if (isAudioTrack || asset.type === 'audio') {
        const audioClip: AudioClip = {
          id: makeId('ac'),
          mediaId: asset.id,
          trackId,
          name: asset.name,
          kind: 'audio',
          start: round2(cursorSec),
          trimStart,
          trimEnd: Math.max(trimStart + 0.05, trimEnd),
          speed,
          volume: 1,
          muted: false,
          fadeInSec: 0,
          fadeOutSec: 0,
        };
        applyFiltersToAudioClip(entryFilters, audioClip);
        clips.push(audioClip);
        stats.audioClipsImported++;
      } else {
        const videoClip = makeDefaultVideoClip({
          mediaId: asset.id,
          trackId,
          name: asset.name,
          start: cursorSec,
          trimStart,
          trimEnd,
          speed,
        });
        if (pendingTransition) {
          videoClip.transitionIn = pendingTransition.type;
          videoClip.transitionDuration = pendingTransition.duration;
          pendingTransition = null;
        }
        applyFiltersToVideoClip(entryFilters, videoClip, trackName, cursorSec + entryDur, popups);
        clips.push(videoClip);
        stats.videoClipsImported++;
      }

      cursorSec += entryDur;
    }
  }

  stats.tracksImported = tracks.length;
  const missingMedia = Array.from(missingByOldId.values());
  stats.mediaMissing = missingMedia.length;

  let totalDuration = 0;
  for (const c of clips) {
    const dur = Math.max(0.1, (c.trimEnd - c.trimStart) / Math.max(0.25, c.speed));
    totalDuration = Math.max(totalDuration, c.start + dur);
  }
  for (const p of popups) {
    totalDuration = Math.max(totalDuration, p.end);
  }

  if (tracks.length === 0 || (clips.length === 0 && popups.length === 0)) {
    issues.add({
      severity: 'warning',
      category: 'structure',
      feature: 'Leere Timeline',
      message: 'In der Shotcut .mlt-Datei wurden keine Timeline-Clips gefunden.',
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
    tracks,
    clips,
    subtitles: {
      enabled: false,
      style: 'box',
      fontSize: 24,
      items: [],
      showTrack: false,
      trackName: 'Untertitel',
    },
    popups: popups.sort((a, b) => a.start - b.start),
    media: Array.from(mediaByProducerId.values()),
  };

  return {
    sourceApp: 'shotcut',
    sourceFormat: 'shotcut-mlt',
    sourceVersion,
    projectName,
    aspectRatio,
    originalWidth: origWidth,
    originalHeight: origHeight,
    originalFps: fps,
    timeUnit: `MLT (${fps} fps)`,
    totalDuration: round2(totalDuration),
    project,
    missingMedia,
    issues: issues.list,
    stats,
    embeddedFilesExtracted: 0,
    fileName,
  };
}
