import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { EncoderAvailability, ExportEncoder } from '../src/types';

export const DATA_DIR = process.env.QUICKCUT_DATA_DIR
  ? path.resolve(process.env.QUICKCUT_DATA_DIR)
  : path.resolve(process.cwd(), '.quickcut-data');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const THUMBS_DIR = path.join(DATA_DIR, 'thumbs');
export const RENDERS_DIR = path.join(DATA_DIR, 'renders');
export const TEMP_DIR = path.join(DATA_DIR, 'temp');
export const PROXY_DIR = path.join(DATA_DIR, 'proxies');
export const LUTS_DIR = path.join(DATA_DIR, 'luts');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');

export const ALLOWED_MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
  '.mts',
  '.m2ts',
  '.mp3',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.opus',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.opus']);
export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

export const SAFE_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
export const SAFE_FILE_RE = /^[a-zA-Z0-9._-]{1,160}$/;

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, MEDIA_DIR, UPLOADS_DIR, THUMBS_DIR, RENDERS_DIR, TEMP_DIR, PROXY_DIR, LUTS_DIR, PROJECTS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function resolveInside(baseDir: string, name: string): string | null {
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) {
    return null;
  }
  const resolved = path.resolve(baseDir, name);
  const normalizedBase = path.resolve(baseDir);
  if (!resolved.startsWith(normalizedBase + path.sep)) {
    return null;
  }
  return resolved;
}

const LINKED_MEDIA_REGISTRY_FILE = path.join(DATA_DIR, 'linked-media.json');
let linkedMediaMapCache: Map<string, string> | null = null;

function loadLinkedMediaMap(): Map<string, string> {
  if (linkedMediaMapCache) return linkedMediaMapCache;
  const map = new Map<string, string>();
  try {
    if (fs.existsSync(LINKED_MEDIA_REGISTRY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LINKED_MEDIA_REGISTRY_FILE, 'utf8')) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (SAFE_FILE_RE.test(k) && typeof v === 'string' && v.trim() && !v.includes('\0')) {
            map.set(k, path.resolve(v.trim()));
          }
        }
      }
    }
  } catch {
    // ignore corrupt registry
  }
  linkedMediaMapCache = map;
  return map;
}

function saveLinkedMediaMap(map: Map<string, string>): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const obj: Record<string, string> = {};
    for (const [k, v] of map.entries()) obj[k] = v;
    fs.writeFileSync(LINKED_MEDIA_REGISTRY_FILE, JSON.stringify(obj, null, 2), 'utf8');
  } catch {
    // ignore disk write issues
  }
}

export function registerLinkedMedia(serverFile: string, absolutePath: string): void {
  if (!SAFE_FILE_RE.test(serverFile) || !absolutePath || absolutePath.includes('\0')) return;
  const map = loadLinkedMediaMap();
  const resolved = path.resolve(absolutePath.trim());
  if (map.get(serverFile) === resolved) return;
  map.set(serverFile, resolved);
  saveLinkedMediaMap(map);
}

export function unregisterLinkedMedia(serverFile: string): void {
  const map = loadLinkedMediaMap();
  if (!map.delete(serverFile)) return;
  saveLinkedMediaMap(map);
}

export function getLinkedMediaPath(serverFile: string): string | null {
  if (!SAFE_FILE_RE.test(serverFile)) return null;
  return loadLinkedMediaMap().get(serverFile) ?? null;
}

/**
 * Resolves a media asset's real path on disk, checking Quick Cut's internal MEDIA_DIR first
 * and falling back to any directly linked external file path registered in linked-media.json.
 */
export function resolveMediaFilePath(serverFile: string): string | null {
  const inside = resolveInside(MEDIA_DIR, serverFile);
  if (inside && fs.existsSync(inside)) return inside;
  const linked = getLinkedMediaPath(serverFile);
  if (linked && fs.existsSync(linked)) return linked;
  return inside;
}

export function runProcess(
  command: string,
  args: string[],
  timeoutMs = 30000
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;

    const proc = spawn(command, args, { shell: false });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        resolve({ code: -1, stdout, stderr: stderr + '\nTimeout' });
      }
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: -1, stdout, stderr: err.message });
      }
    });
    proc.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ code: code ?? -1, stdout, stderr });
      }
    });
  });
}

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string;
  pixFmt: string;
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  const res = await runProcess(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    20000
  );

  if (res.code !== 0) {
    throw new Error('Datei konnte nicht mit FFprobe analysiert werden.');
  }

  let data: {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      pix_fmt?: string;
      width?: number;
      height?: number;
      duration?: string;
    }>;
  };
  try {
    data = JSON.parse(res.stdout);
  } catch {
    throw new Error('Ungültige FFprobe-Ausgabe.');
  }

  const streams = data.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const duration = Number(data.format?.duration ?? videoStream?.duration ?? audioStream?.duration ?? 0);

  if (!videoStream && !audioStream) {
    throw new Error('Die Datei enthält weder Video- noch Audiospuren.');
  }

  return {
    duration: Number.isFinite(duration) && duration > 0 ? duration : 0.1,
    width: Number(videoStream?.width ?? 0),
    height: Number(videoStream?.height ?? 0),
    hasVideo: Boolean(videoStream),
    hasAudio: Boolean(audioStream),
    videoCodec: String(videoStream?.codec_name ?? '').toLowerCase(),
    pixFmt: String(videoStream?.pix_fmt ?? '').toLowerCase(),
  };
}

export function needsBrowserProxy(ext: string, videoCodec: string, pixFmt: string): boolean {
  const nativeContainer = ext === '.mp4' || ext === '.m4v' || ext === '.webm';
  const nativeCodec = videoCodec === 'h264' || videoCodec === 'vp8' || videoCodec === 'vp9';
  const nativePixFmt = !pixFmt || pixFmt === 'yuv420p' || pixFmt === 'yuvj420p';
  return !(nativeContainer && nativeCodec && nativePixFmt);
}

export async function createThumbnail(inputPath: string, thumbPath: string, duration: number): Promise<boolean> {
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  if (duration > 0.15) {
    const seekSec = Math.min(Math.max(0.1, duration * 0.15), 1.5);
    args.push('-ss', seekSec.toFixed(2));
  }
  args.push('-i', inputPath, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '5', thumbPath);
  const res = await runProcess('ffmpeg', args, 15000);
  return res.code === 0 && fs.existsSync(thumbPath);
}

let cachedCapabilities: EncoderAvailability | null = null;

async function testEncoder(encoderName: string): Promise<boolean> {
  const res = await runProcess(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=256x256:d=0.1:r=24',
      '-frames:v',
      '1',
      '-c:v',
      encoderName,
      '-f',
      'null',
      '-',
    ],
    6000
  );
  return res.code === 0;
}

export interface ResolvedVideoEncoderOptions {
  requested: ExportEncoder;
  codec: 'h264' | 'h265' | 'vp9' | 'av1' | 'prores';
  caps: EncoderAvailability;
  fps: number;
  qualityPreset?: 'best' | 'high' | 'balanced' | 'compact' | 'tiny';
  rateControl?: 'crf' | 'vbr' | 'cbr';
  crf?: number;
  videoBitrateKbps?: number;
  encoderSpeed?: 'fast' | 'balanced' | 'slow';
  keyframeIntervalSec?: number;
  pixelFormat?: 'yuv420p' | 'yuv420p10le';
}

export async function detectCapabilities(): Promise<EncoderAvailability> {
  if (cachedCapabilities) return cachedCapabilities;

  const verRes = await runProcess('ffmpeg', ['-version'], 5000);
  const firstLine = (verRes.stdout || '').split('\n')[0] || 'ffmpeg';

  const xfadeRes = await runProcess('ffmpeg', ['-hide_banner', '-h', 'filter=xfade'], 5000);
  const supportedTransitions: string[] = [];
  const xfadeText = xfadeRes.stdout || '';
  for (const line of xfadeText.split('\n')) {
    const m = line.match(/^\s{4,}([a-z][a-z0-9]+)\s+(-?\d+)\s+\.\.FV\./);
    if (m && m[1] !== 'custom') {
      supportedTransitions.push(m[1]);
    }
  }

  const encodersRes = await runProcess('ffmpeg', ['-hide_banner', '-encoders'], 5000);
  const encList = encodersRes.stdout || '';

  const compiledEncoders = {
    nvenc: encList.includes('h264_nvenc') || encList.includes('hevc_nvenc'),
    amf: encList.includes('h264_amf') || encList.includes('hevc_amf'),
    vaapi: encList.includes('h264_vaapi') || encList.includes('hevc_vaapi'),
    qsv: encList.includes('h264_qsv') || encList.includes('hevc_qsv'),
    videotoolbox: encList.includes('h264_videotoolbox') || encList.includes('hevc_videotoolbox'),
    vp9: encList.includes('libvpx-vp9'),
    av1: encList.includes('libaom-av1'),
    prores: encList.includes('prores_ks'),
    opus: encList.includes('libopus'),
    mp3: encList.includes('libmp3lame'),
    flac: encList.includes('flac'),
  };

  const hasDriDevice = fs.existsSync('/dev/dri/renderD128');

  const testVaapi = async (): Promise<boolean> => {
    if (!compiledEncoders.vaapi || !hasDriDevice) return false;
    const res = await runProcess(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-vaapi_device',
        '/dev/dri/renderD128',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=256x256:d=0.1:r=24',
        '-vf',
        'format=nv12,hwupload',
        '-frames:v',
        '1',
        '-c:v',
        'h264_vaapi',
        '-f',
        'null',
        '-',
      ],
      6000
    );
    return res.code === 0;
  };

  const [nvenc, amf, qsv, videotoolbox, vaapi] = await Promise.all([
    compiledEncoders.nvenc ? testEncoder('h264_nvenc') : Promise.resolve(false),
    compiledEncoders.amf ? testEncoder('h264_amf') : Promise.resolve(false),
    compiledEncoders.qsv ? testEncoder('h264_qsv') : Promise.resolve(false),
    compiledEncoders.videotoolbox ? testEncoder('h264_videotoolbox') : Promise.resolve(false),
    testVaapi(),
  ]);

  let detectedDefault: EncoderAvailability['detectedDefault'] = 'cpu';
  if (nvenc) detectedDefault = 'nvenc';
  else if (amf) detectedDefault = 'amf';
  else if (videotoolbox) detectedDefault = 'videotoolbox';
  else if (qsv) detectedDefault = 'qsv';
  else if (vaapi) detectedDefault = 'vaapi';

  cachedCapabilities = {
    auto: true,
    cpu: true,
    nvenc,
    amf,
    vaapi,
    qsv,
    videotoolbox,
    compiledEncoders,
    detectedDefault,
    supportedTransitions,
    ffmpegVersion: firstLine.trim(),
  };

  return cachedCapabilities;
}

export function resolveVideoEncoderArgs(
  optsOrRequested: ResolvedVideoEncoderOptions | ExportEncoder,
  legacyCodec?: 'h264' | 'h265',
  legacyCaps?: EncoderAvailability
): { encoderLabel: string; preInputArgs: string[]; vfPost: string[]; args: string[]; fallbackNote?: string } {
  const opts: ResolvedVideoEncoderOptions =
    typeof optsOrRequested === 'string'
      ? {
          requested: optsOrRequested,
          codec: legacyCodec ?? 'h264',
          caps: legacyCaps!,
          fps: 30,
          qualityPreset: 'high',
          rateControl: 'crf',
          crf: legacyCodec === 'h265' ? 24 : 21,
          videoBitrateKbps: 12000,
          encoderSpeed: 'fast',
          keyframeIntervalSec: 2,
          pixelFormat: 'yuv420p',
        }
      : optsOrRequested;

  const { requested, codec, caps } = opts;
  const presetCrfMap: Record<string, number> = {
    best: 17,
    high: 20,
    balanced: 23,
    compact: 27,
    tiny: 31,
  };
  const baseCrf =
    typeof opts.crf === 'number' && Number.isFinite(opts.crf)
      ? Math.max(12, Math.min(40, Math.round(opts.crf)))
      : (presetCrfMap[opts.qualityPreset ?? 'high'] ?? 21);
  const rateControl = opts.rateControl ?? 'crf';
  const bitrateKbps = Math.max(500, Math.min(120000, Math.round(opts.videoBitrateKbps ?? 12000)));
  const maxrateKbps = Math.round(bitrateKbps * 1.4);
  const bufsizeKbps = Math.round(bitrateKbps * 2);
  const speed = opts.encoderSpeed ?? 'balanced';
  const gop = Math.max(12, Math.round((opts.keyframeIntervalSec ?? 2) * (opts.fps || 30)));
  const want10Bit = opts.pixelFormat === 'yuv420p10le' && (codec === 'h265' || codec === 'av1' || codec === 'prores' || codec === 'vp9');
  const pixFmt = want10Bit ? 'yuv420p10le' : 'yuv420p';

  let chosen: ExportEncoder = requested === 'auto' ? caps.detectedDefault : requested;
  let fallbackNote: string | undefined;

  // Software-only codecs always use CPU unless VP9 QSV/VAAPI is available
  if (codec === 'av1' || codec === 'prores') {
    if (chosen !== 'cpu' && requested !== 'auto') {
      fallbackNote = `${codec.toUpperCase()} läuft über CPU-Encoder.`;
    }
    chosen = 'cpu';
  } else if (codec === 'vp9') {
    if (chosen !== 'cpu' && chosen !== 'qsv' && chosen !== 'vaapi') {
      chosen = 'cpu';
    }
    if (chosen === 'qsv' && !caps.qsv) chosen = 'cpu';
    if (chosen === 'vaapi' && !caps.vaapi) chosen = 'cpu';
  } else {
    if (chosen === 'nvenc' && !caps.nvenc) {
      if (requested === 'nvenc') fallbackNote = 'NVIDIA NVENC nicht aktiv – Fallback auf CPU.';
      chosen = 'cpu';
    }
    if (chosen === 'amf' && !caps.amf) {
      // On Linux with AMD GPU, automatically try VAAPI if available
      if (caps.vaapi) {
        chosen = 'vaapi';
        if (requested === 'amf') fallbackNote = 'AMD AMF nicht verfügbar – nutze Linux VAAPI.';
      } else {
        if (requested === 'amf') fallbackNote = 'AMD AMF nicht aktiv – Fallback auf CPU.';
        chosen = 'cpu';
      }
    }
    if (chosen === 'vaapi' && !caps.vaapi) {
      if (requested === 'vaapi') fallbackNote = 'VAAPI nicht aktiv – Fallback auf CPU.';
      chosen = 'cpu';
    }
    if (chosen === 'qsv' && !caps.qsv) {
      if (requested === 'qsv') fallbackNote = 'Intel QSV nicht aktiv – Fallback auf CPU.';
      chosen = 'cpu';
    }
    if (chosen === 'videotoolbox' && !caps.videotoolbox) {
      if (requested === 'videotoolbox') fallbackNote = 'VideoToolbox nicht aktiv – Fallback auf CPU.';
      chosen = 'cpu';
    }
  }

  const isH265 = codec === 'h265';

  // ---- NVIDIA NVENC ----
  if (chosen === 'nvenc') {
    const nvPreset = speed === 'fast' ? 'p2' : speed === 'slow' ? 'p6' : 'p4';
    const rcArgs =
      rateControl === 'cbr'
        ? ['-rc', 'cbr', '-b:v', `${bitrateKbps}k`, '-maxrate', `${bitrateKbps}k`, '-bufsize', `${bufsizeKbps}k`]
        : rateControl === 'vbr'
          ? ['-rc', 'vbr', '-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`, '-cq', String(baseCrf)]
          : ['-rc', 'vbr', '-cq', String(isH265 ? Math.min(40, baseCrf + 2) : baseCrf), '-b:v', '0'];
    return {
      encoderLabel: isH265 ? 'NVIDIA HEVC (NVENC)' : 'NVIDIA H.264 (NVENC)',
      preInputArgs: [],
      vfPost: [],
      args: [
        '-c:v',
        isH265 ? 'hevc_nvenc' : 'h264_nvenc',
        '-preset',
        nvPreset,
        '-tune',
        'hq',
        '-spatial_aq',
        '1',
        '-g',
        String(gop),
        ...rcArgs,
        '-pix_fmt',
        want10Bit ? 'p010le' : 'yuv420p',
        ...(isH265 ? ['-tag:v', 'hvc1'] : ['-profile:v', 'high']),
      ],
      fallbackNote,
    };
  }

  // ---- AMD AMF ----
  if (chosen === 'amf') {
    const amfQuality = speed === 'fast' ? 'speed' : speed === 'slow' ? 'quality' : 'balanced';
    const qpVal = Math.max(12, Math.min(40, isH265 ? baseCrf + 2 : baseCrf));
    const rcArgs =
      rateControl === 'cbr'
        ? ['-rc', 'cbr', '-b:v', `${bitrateKbps}k`, '-maxrate', `${bitrateKbps}k`, '-bufsize', `${bufsizeKbps}k`]
        : rateControl === 'vbr'
          ? ['-rc', 'vbr_peak', '-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`]
          : ['-rc', 'cqp', '-qp_i', String(qpVal), '-qp_p', String(qpVal), '-qp_b', String(Math.min(42, qpVal + 2))];
    return {
      encoderLabel: isH265 ? 'AMD HEVC (AMF)' : 'AMD H.264 (AMF)',
      preInputArgs: [],
      vfPost: [],
      args: [
        '-c:v',
        isH265 ? 'hevc_amf' : 'h264_amf',
        '-quality',
        amfQuality,
        '-g',
        String(gop),
        ...rcArgs,
        '-pix_fmt',
        'yuv420p',
        ...(isH265 ? ['-tag:v', 'hvc1'] : ['-profile:v', 'high']),
      ],
      fallbackNote,
    };
  }

  // ---- Linux AMD/Intel VAAPI ----
  if (chosen === 'vaapi') {
    const encName = codec === 'vp9' ? 'vp9_vaapi' : isH265 ? 'hevc_vaapi' : 'h264_vaapi';
    const rcArgs =
      rateControl === 'crf'
        ? ['-rc_mode', 'CQP', '-qp', String(Math.max(14, Math.min(40, isH265 ? baseCrf + 2 : baseCrf)))]
        : ['-rc_mode', rateControl === 'cbr' ? 'CBR' : 'VBR', '-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`];
    return {
      encoderLabel: codec === 'vp9' ? 'VAAPI VP9 (GPU)' : isH265 ? 'VAAPI HEVC (GPU)' : 'VAAPI H.264 (GPU)',
      preInputArgs: ['-vaapi_device', '/dev/dri/renderD128'],
      vfPost: ['format=nv12', 'hwupload'],
      args: ['-c:v', encName, '-g', String(gop), ...rcArgs, ...(isH265 ? ['-tag:v', 'hvc1'] : [])],
      fallbackNote,
    };
  }

  // ---- Intel Quick Sync (QSV) ----
  if (chosen === 'qsv') {
    const encName = codec === 'vp9' ? 'vp9_qsv' : isH265 ? 'hevc_qsv' : 'h264_qsv';
    const qsvPreset = speed === 'fast' ? 'veryfast' : speed === 'slow' ? 'slow' : 'medium';
    const rcArgs =
      rateControl === 'crf'
        ? ['-global_quality', String(isH265 ? Math.min(40, baseCrf + 2) : baseCrf)]
        : ['-b:v', `${bitrateKbps}k`, '-maxrate', `${rateControl === 'cbr' ? bitrateKbps : maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`];
    return {
      encoderLabel: codec === 'vp9' ? 'Intel VP9 (QSV)' : isH265 ? 'Intel HEVC (QSV)' : 'Intel H.264 (QSV)',
      preInputArgs: [],
      vfPost: [],
      args: ['-c:v', encName, '-preset', qsvPreset, '-g', String(gop), ...rcArgs, '-pix_fmt', 'nv12', ...(isH265 ? ['-tag:v', 'hvc1'] : [])],
      fallbackNote,
    };
  }

  // ---- Apple VideoToolbox ----
  if (chosen === 'videotoolbox') {
    const qualityScore = Math.max(25, Math.min(90, Math.round(100 - baseCrf * 1.9)));
    const rcArgs =
      rateControl === 'crf'
        ? ['-q:v', String(qualityScore)]
        : ['-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`];
    return {
      encoderLabel: isH265 ? 'Apple HEVC (VideoToolbox)' : 'Apple H.264 (VideoToolbox)',
      preInputArgs: [],
      vfPost: [],
      args: ['-c:v', isH265 ? 'hevc_videotoolbox' : 'h264_videotoolbox', '-g', String(gop), ...rcArgs, '-pix_fmt', 'yuv420p', ...(isH265 ? ['-tag:v', 'hvc1'] : [])],
      fallbackNote,
    };
  }

  // ---- Software CPU Encoders ----
  if (codec === 'prores') {
    const profile = opts.qualityPreset === 'compact' || opts.qualityPreset === 'tiny' ? '1' : opts.qualityPreset === 'balanced' ? '2' : '3';
    return {
      encoderLabel: 'Apple ProRes 422 (CPU)',
      preInputArgs: [],
      vfPost: [],
      args: ['-c:v', 'prores_ks', '-profile:v', profile, '-vendor', 'apl0', '-bits_per_mb', '8000', '-pix_fmt', 'yuv422p10le'],
      fallbackNote,
    };
  }

  if (codec === 'vp9') {
    const cpuUsed = speed === 'fast' ? '4' : speed === 'slow' ? '1' : '2';
    const crfVp9 = Math.max(15, Math.min(50, baseCrf + 8));
    const rcArgs =
      rateControl === 'cbr'
        ? ['-b:v', `${bitrateKbps}k`, '-minrate', `${bitrateKbps}k`, '-maxrate', `${bitrateKbps}k`]
        : rateControl === 'vbr'
          ? ['-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`]
          : ['-crf', String(crfVp9), '-b:v', '0'];
    return {
      encoderLabel: 'VP9 (libvpx CPU)',
      preInputArgs: [],
      vfPost: [],
      args: ['-c:v', 'libvpx-vp9', '-row-mt', '1', '-cpu-used', cpuUsed, '-deadline', 'good', '-g', String(gop), ...rcArgs, '-pix_fmt', pixFmt],
      fallbackNote,
    };
  }

  if (codec === 'av1') {
    const cpuUsed = speed === 'fast' ? '8' : speed === 'slow' ? '4' : '6';
    const crfAv1 = Math.max(18, Math.min(48, baseCrf + 6));
    const rcArgs =
      rateControl === 'crf'
        ? ['-crf', String(crfAv1), '-b:v', '0']
        : ['-b:v', `${bitrateKbps}k`, '-maxrate', `${rateControl === 'cbr' ? bitrateKbps : maxrateKbps}k`];
    return {
      encoderLabel: 'AV1 (libaom CPU)',
      preInputArgs: [],
      vfPost: [],
      args: ['-c:v', 'libaom-av1', '-row-mt', '1', '-tiles', '2x2', '-cpu-used', cpuUsed, '-g', String(gop), ...rcArgs, '-pix_fmt', pixFmt],
      fallbackNote,
    };
  }

  const xPreset = speed === 'fast' ? 'veryfast' : speed === 'slow' ? 'medium' : 'faster';
  const effectiveCrf = isH265 ? Math.min(40, baseCrf + 3) : baseCrf;
  const rcArgs =
    rateControl === 'cbr'
      ? ['-b:v', `${bitrateKbps}k`, '-minrate', `${bitrateKbps}k`, '-maxrate', `${bitrateKbps}k`, '-bufsize', `${bufsizeKbps}k`, ...(isH265 ? [] : ['-x264-params', 'nal-hrd=cbr'])]
      : rateControl === 'vbr'
        ? ['-b:v', `${bitrateKbps}k`, '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`]
        : ['-crf', String(effectiveCrf)];

  return {
    encoderLabel: isH265 ? 'H.265 / libx265 (CPU)' : 'H.264 / libx264 (CPU)',
    preInputArgs: [],
    vfPost: [],
    args: [
      '-c:v',
      isH265 ? 'libx265' : 'libx264',
      '-preset',
      xPreset,
      '-g',
      String(gop),
      ...rcArgs,
      '-pix_fmt',
      pixFmt,
      ...(isH265 ? ['-tag:v', 'hvc1'] : ['-profile:v', 'high']),
    ],
    fallbackNote,
  };
}

export function resolveAudioEncoderArgs(
  audioCodec: 'aac' | 'opus' | 'mp3' | 'flac' | 'pcm',
  bitrateKbps: number,
  sampleRate: 44100 | 48000,
  channels: 'stereo' | 'mono',
  format: 'mp4' | 'mov' | 'mkv' | 'webm',
  caps: EncoderAvailability
): string[] {
  const ch = channels === 'mono' ? '1' : '2';
  const br = `${Math.max(64, Math.min(320, Math.round(bitrateKbps || 192)))}k`;

  // Enforce container compatibility
  let effective = audioCodec;
  if (format === 'webm') {
    effective = caps.compiledEncoders?.opus !== false ? 'opus' : 'aac';
  } else if (format === 'mp4' && (effective === 'pcm' || effective === 'flac')) {
    effective = 'aac';
  }

  switch (effective) {
    case 'opus':
      return ['-c:a', 'libopus', '-b:a', br, '-ar', '48000', '-ac', ch];
    case 'mp3':
      return ['-c:a', 'libmp3lame', '-b:a', br, '-ar', String(sampleRate), '-ac', ch];
    case 'flac':
      return ['-c:a', 'flac', '-ar', String(sampleRate), '-ac', ch];
    case 'pcm':
      return ['-c:a', 'pcm_s16le', '-ar', String(sampleRate), '-ac', ch];
    case 'aac':
    default:
      return ['-c:a', 'aac', '-b:a', br, '-ar', String(sampleRate), '-ac', ch];
  }
}

export function mapXfadeTransition(requested: string, supported: string[]): string | null {
  if (requested === 'none') return null;
  if (supported.length === 0 || supported.includes(requested)) return requested;

  const fallbacks: Record<string, string> = {
    coverleft: 'smoothleft',
    coverright: 'smoothright',
    revealleft: 'wipeleft',
    zoomin: 'circleopen',
    hlwind: 'hlslice',
    hrwind: 'hrslice',
  };
  const fb = fallbacks[requested];
  if (fb && supported.includes(fb)) return fb;
  return supported.includes('fade') ? 'fade' : null;
}

export function atempoChain(speed: number): string {
  let s = Math.max(0.25, Math.min(20.0, Number.isFinite(speed) ? speed : 1));
  const parts: string[] = [];
  while (s < 0.5) {
    parts.push('atempo=0.5');
    s /= 0.5;
  }
  while (s > 2.0) {
    parts.push('atempo=2.0');
    s /= 2.0;
  }
  if (Math.abs(s - 1) > 0.001) {
    parts.push(`atempo=${s.toFixed(4)}`);
  }
  return parts.join(',');
}
