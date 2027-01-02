import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ExportSettings, MediaAsset, ProjectState, RenderJobStatus } from './src/types';
import {
  ALLOWED_MEDIA_EXTENSIONS,
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  createThumbnail,
  detectCapabilities,
  ensureDataDirs,
  MEDIA_DIR,
  needsBrowserProxy,
  probeMedia,
  PROJECTS_DIR,
  PROXY_DIR,
  registerLinkedMedia,
  RENDERS_DIR,
  resolveInside,
  resolveMediaFilePath,
  runProcess,
  SAFE_FILE_RE,
  SAFE_ID_RE,
  THUMBS_DIR,
  UPLOADS_DIR,
} from './server/ffmpegUtils';
import { buildRenderCommand } from './server/renderPipeline';
import {
  relinkProjectProxies,
  sanitizeProjectSlug,
  streamProjectArchive,
  unpackProjectArchive,
} from './server/projectArchive';
import { importExternalProject } from './server/importers';
import { registerProToolRoutes } from './server/proTools';
import { registerAudioRecorderRoutes } from './server/audioRecorder';
import { registerKeyframePrefabRoutes } from './server/keyframePrefabs';

ensureDataDirs();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MiB (proxy-safe for Web & Tauri)
const MAX_UPLOAD_BYTES = Number.MAX_SAFE_INTEGER; // Praktisch unbegrenzt (nur freier Speicherplatz limitiert)

function getFreeDiskBytes(targetDir: string): number | null {
  try {
    if (typeof fs.statfsSync !== 'function') return null;
    const stats = fs.statfsSync(targetDir);
    return Number(stats.bavail) * Number(stats.bsize);
  } catch {
    return null;
  }
}

function formatGiB(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
}

interface UploadSession {
  id: string;
  originalName: string;
  ext: string;
  mimeType: string;
  expectedSize: number;
  chunkSize: number;
  partPath: string;
  receivedBytes: number;
  receivedChunks: Set<number>;
  createdAt: number;
}

interface InternalRenderJob {
  status: RenderJobStatus;
  outputPath: string;
  outputDir?: string;
  filename: string;
  mimeType: string;
  tempFiles: string[];
  proc: ChildProcess | null;
  startedAt: number;
  totalDuration: number;
}

interface ProxyJob {
  filename: string;
  proxyFile: string;
  proxyPath: string;
  tempPath: string;
  status: 'generating' | 'ready' | 'error';
  progress: number;
  size: number;
  error?: string;
  proc: ChildProcess | null;
}

const uploadSessions = new Map<string, UploadSession>();
const renderJobs = new Map<string, InternalRenderJob>();
const proxyJobs = new Map<string, ProxyJob>();

const mimeByExt: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.opus': 'audio/opus',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
};

function sanitizeBaseName(name: string): string {
  const base = path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 120) || 'media';
}

function getSafeDownloadName(raw: string, format: 'mp4' | 'mov' | 'mkv' | 'webm' = 'mp4'): string {
  const allowedExts = ['.mp4', '.mov', '.mkv', '.webm'];
  const cleaned = path
    .basename(String(raw || `quick-cut-export.${format}`))
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  const lower = cleaned.toLowerCase();
  const matched = allowedExts.find((ext) => lower.endsWith(ext));
  const stem = matched ? cleaned.slice(0, -matched.length) : cleaned;
  return `${stem || 'quick-cut-export'}.${format}`;
}

const exportMimeByFormat: Record<'mp4' | 'mov' | 'mkv' | 'webm', string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
};

// Parse JSON for non-chunk / non-binary routes
app.use((req, res, next) => {
  if (
    (req.path.startsWith('/api/uploads/') && req.method === 'PUT') ||
    (req.path === '/api/project/import' && req.method === 'PUT') ||
    (req.path === '/api/project/import-external' && req.method === 'PUT')
  ) {
    next();
    return;
  }
  express.json({ limit: '36mb' })(req, res, next);
});

registerProToolRoutes(app);
registerAudioRecorderRoutes(app);
registerKeyframePrefabRoutes(app);

// ---- Capabilities & Health ----
app.get('/api/capabilities', async (_req: Request, res: Response) => {
  try {
    const caps = await detectCapabilities();
    res.json({
      ...caps,
      systemMemory: {
        totalMb: Math.round(os.totalmem() / (1024 * 1024)),
        freeMb: Math.round(os.freemem() / (1024 * 1024)),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Fehler bei Encoder-Erkennung.' });
  }
});

// ---- Chunked Uploads (unbegrenzte Dateigröße in 8-MiB-Chunks, begrenzt nur durch freien Speicherplatz) ----
app.post('/api/uploads/init', (req: Request, res: Response) => {
  const { filename, size, mimeType } = req.body ?? {};
  const originalName = typeof filename === 'string' ? filename.trim() : '';
  const expectedSize = Number(size);

  if (!originalName || !Number.isSafeInteger(expectedSize) || expectedSize <= 0) {
    res.status(400).json({ error: 'Ungültige Dateidaten für Upload.' });
    return;
  }
  const freeBytes = getFreeDiskBytes(UPLOADS_DIR);
  if (freeBytes !== null && expectedSize > freeBytes) {
    res.status(507).json({
      error: `Nicht genügend freier Speicherplatz (${formatGiB(freeBytes)} frei, benötigt ${formatGiB(expectedSize)}).`,
    });
    return;
  }

  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
    res.status(400).json({ error: `Dateiformat "${ext || 'unbekannt'}" wird nicht unterstützt.` });
    return;
  }

  const uploadId = `up_${crypto.randomBytes(10).toString('hex')}`;
  const partPath = resolveInside(UPLOADS_DIR, `${uploadId}.part`);
  if (!partPath) {
    res.status(400).json({ error: 'Ungültiger Upload-Pfad.' });
    return;
  }

  fs.writeFileSync(partPath, Buffer.alloc(0));

  uploadSessions.set(uploadId, {
    id: uploadId,
    originalName: sanitizeBaseName(originalName),
    ext,
    mimeType: typeof mimeType === 'string' && mimeType ? mimeType : mimeByExt[ext] || 'application/octet-stream',
    expectedSize,
    chunkSize: CHUNK_SIZE_BYTES,
    partPath,
    receivedBytes: 0,
    receivedChunks: new Set(),
    createdAt: Date.now(),
  });

  res.status(201).json({
    uploadId,
    chunkSize: CHUNK_SIZE_BYTES,
    maxBytes: MAX_UPLOAD_BYTES,
  });
});

app.put('/api/uploads/:uploadId/chunk', (req: Request, res: Response) => {
  const { uploadId } = req.params;
  if (!SAFE_ID_RE.test(uploadId)) {
    res.status(400).json({ error: 'Ungültige Upload-ID.' });
    return;
  }
  const session = uploadSessions.get(uploadId);
  if (!session) {
    res.status(404).json({ error: 'Upload-Sitzung nicht gefunden.' });
    return;
  }

  const chunkIndex = Number(req.query.index);
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    res.status(400).json({ error: 'Ungültiger Chunk-Index.' });
    return;
  }

  const offset = chunkIndex * session.chunkSize;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    res.status(413).json({ error: 'Chunk-Offset außerhalb des erlaubten Bereichs.' });
    return;
  }

  let chunkBytes = 0;
  let aborted = false;
  let responded = false;

  const fail = (status: number, message: string) => {
    if (aborted || responded) return;
    aborted = true;
    responded = true;
    ws.destroy();
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  };

  const ws = fs.createWriteStream(session.partPath, {
    flags: 'r+',
    start: offset,
    autoClose: true,
  });

  ws.on('error', (err) => {
    fail(500, err.message);
  });

  ws.on('finish', () => {
    if (aborted || responded) return;
    responded = true;
    session.receivedChunks.add(chunkIndex);
    session.receivedBytes += chunkBytes;
    res.json({ ok: true, index: chunkIndex, receivedBytes: chunkBytes });
  });

  req.on('data', (buf: Buffer) => {
    if (aborted) return;
    chunkBytes += buf.length;
    if (chunkBytes > session.chunkSize + 1024 * 1024) {
      fail(413, 'Chunk ist größer als erlaubt.');
      return;
    }
    if (!ws.write(buf)) {
      req.pause();
      ws.once('drain', () => {
        if (!aborted) req.resume();
      });
    }
  });

  req.on('end', () => {
    if (!aborted) ws.end();
  });

  req.on('error', (err) => {
    fail(500, err.message);
  });
});

app.post('/api/uploads/:uploadId/complete', async (req: Request, res: Response) => {
  const { uploadId } = req.params;
  if (!SAFE_ID_RE.test(uploadId)) {
    res.status(400).json({ error: 'Ungültige Upload-ID.' });
    return;
  }
  const session = uploadSessions.get(uploadId);
  if (!session) {
    res.status(404).json({ error: 'Upload-Sitzung nicht gefunden.' });
    return;
  }

  const mediaId = `m_${crypto.randomBytes(8).toString('hex')}`;
  const serverFile = `${mediaId}${session.ext}`;
  const finalPath = resolveInside(MEDIA_DIR, serverFile);
  if (!finalPath) {
    res.status(400).json({ error: 'Ungültiger Zielpfad.' });
    return;
  }

  try {
    fs.renameSync(session.partPath, finalPath);
    uploadSessions.delete(uploadId);

    const probe = await probeMedia(finalPath);
    const stat = fs.statSync(finalPath);
    const isImage = IMAGE_EXTENSIONS.has(session.ext);
    const isAudioOnly = !isImage && (AUDIO_EXTENSIONS.has(session.ext) || !probe.hasVideo);

    let thumbnailUrl: string | undefined;
    if (isImage) {
      const thumbFile = `${mediaId}.jpg`;
      const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
      if (thumbPath && (await createThumbnail(finalPath, thumbPath, 0))) {
        thumbnailUrl = `/api/thumbs/${thumbFile}`;
      } else {
        thumbnailUrl = `/api/media/${serverFile}`;
      }
    } else if (!isAudioOnly) {
      const thumbFile = `${mediaId}.jpg`;
      const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
      if (thumbPath && (await createThumbnail(finalPath, thumbPath, probe.duration))) {
        thumbnailUrl = `/api/thumbs/${thumbFile}`;
      }
    }

    const shouldProxy = !isImage && !isAudioOnly && needsBrowserProxy(session.ext, probe.videoCodec, probe.pixFmt);

    const asset: MediaAsset = {
      id: mediaId,
      name: session.originalName,
      type: isImage ? 'image' : isAudioOnly ? 'audio' : 'video',
      mimeType: session.mimeType,
      size: stat.size,
      duration: isImage ? 5 : Math.max(0.1, probe.duration),
      width: probe.width,
      height: probe.height,
      hasAudio: isImage ? false : probe.hasAudio,
      url: `/api/media/${serverFile}`,
      previewUrl: shouldProxy ? `/api/media/proxy/${serverFile}` : undefined,
      videoCodec: probe.videoCodec || undefined,
      pixFmt: probe.pixFmt || undefined,
      serverFile,
      thumbnailUrl,
    };

    res.json(asset);
  } catch (err) {
    try {
      if (fs.existsSync(session.partPath)) fs.unlinkSync(session.partPath);
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
    } catch {
      // ignore
    }
    uploadSessions.delete(uploadId);
    res.status(422).json({
      error: err instanceof Error ? err.message : 'Datei konnte nicht verarbeitet werden.',
    });
  }
});

function guessMimeFromExt(ext: string): string {
  switch (ext) {
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.mkv':
      return 'video/x-matroska';
    case '.webm':
      return 'video/webm';
    case '.avi':
      return 'video/x-msvideo';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.ogg':
      return 'audio/ogg';
    case '.m4a':
      return 'audio/mp4';
    case '.flac':
      return 'audio/flac';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return 'application/octet-stream';
  }
}

app.post('/api/media/import-paths', async (req: Request, res: Response) => {
  const rawPaths = Array.isArray(req.body?.paths) ? req.body.paths : [];
  const mode: 'copy' | 'reference' = req.body?.mode === 'reference' ? 'reference' : 'copy';
  if (rawPaths.length === 0) {
    res.status(400).json({ error: 'Keine Dateipfade übergeben.' });
    return;
  }

  const assets: MediaAsset[] = [];
  const errors: string[] = [];

  for (const raw of rawPaths) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.includes('\0')) continue;
    const sourcePath = path.resolve(trimmed);
    const baseName = path.basename(sourcePath);
    const ext = path.extname(baseName).toLowerCase();

    if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
      errors.push(`${baseName}: Dateityp nicht unterstützt.`);
      continue;
    }

    try {
      const st = fs.statSync(sourcePath);
      if (!st.isFile()) {
        errors.push(`${baseName}: Ist keine Datei.`);
        continue;
      }
    } catch {
      errors.push(`${baseName}: Datei nicht gefunden.`);
      continue;
    }

    const mediaId = `m_${crypto.randomBytes(8).toString('hex')}`;
    const serverFile = `${mediaId}${ext}`;
    const finalPath = resolveInside(MEDIA_DIR, serverFile);
    if (!finalPath) {
      errors.push(`${baseName}: Ungültiger Zielpfad.`);
      continue;
    }

    const isReference = mode === 'reference';
    const mediaDiskPath = isReference ? sourcePath : finalPath;

    try {
      if (isReference) {
        registerLinkedMedia(serverFile, sourcePath);
      } else {
        fs.copyFileSync(sourcePath, finalPath);
      }
      const probe = await probeMedia(mediaDiskPath);
      const stat = fs.statSync(mediaDiskPath);
      const isImage = IMAGE_EXTENSIONS.has(ext);
      const isAudioOnly = !isImage && (AUDIO_EXTENSIONS.has(ext) || !probe.hasVideo);

      let thumbnailUrl: string | undefined;
      if (isImage) {
        const thumbFile = `${mediaId}.jpg`;
        const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
        if (thumbPath && (await createThumbnail(mediaDiskPath, thumbPath, 0))) {
          thumbnailUrl = `/api/thumbs/${thumbFile}`;
        } else {
          thumbnailUrl = `/api/media/${serverFile}`;
        }
      } else if (!isAudioOnly) {
        const thumbFile = `${mediaId}.jpg`;
        const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
        if (thumbPath && (await createThumbnail(mediaDiskPath, thumbPath, probe.duration))) {
          thumbnailUrl = `/api/thumbs/${thumbFile}`;
        }
      }

      const shouldProxy = !isImage && !isAudioOnly && needsBrowserProxy(ext, probe.videoCodec, probe.pixFmt);

      assets.push({
        id: mediaId,
        name: baseName,
        type: isImage ? 'image' : isAudioOnly ? 'audio' : 'video',
        mimeType: guessMimeFromExt(ext),
        size: stat.size,
        duration: isImage ? 5 : Math.max(0.1, probe.duration),
        width: probe.width,
        height: probe.height,
        hasAudio: isImage ? false : probe.hasAudio,
        url: `/api/media/${serverFile}`,
        previewUrl: shouldProxy ? `/api/media/proxy/${serverFile}` : undefined,
        videoCodec: probe.videoCodec || undefined,
        pixFmt: probe.pixFmt || undefined,
        serverFile,
        thumbnailUrl,
        ...(isReference ? { isLinked: true, sourcePath } : {}),
      });
    } catch (err) {
      if (!isReference) {
        try {
          if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
        } catch {
          // ignore
        }
      }
      errors.push(`${baseName}: ${err instanceof Error ? err.message : 'Import fehlgeschlagen.'}`);
    }
  }

  res.json({ assets, errors });
});

// Save a full-resolution PNG screenshot from PreviewCanvas into MEDIA_DIR
app.post('/api/media/screenshot', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { dataUrl?: string; name?: string; width?: number; height?: number; duration?: number };
    const dataUrl = String(body.dataUrl || '');
    const m = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) {
      res.status(400).json({ error: 'Ungültige Bilddaten für Screenshot.' });
      return;
    }
    const ext = m[1] === 'jpeg' ? '.jpg' : `.${m[1]}`;
    const mimeType = m[1] === 'jpeg' ? 'image/jpeg' : `image/${m[1]}`;
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length < 32 || buffer.length > 40 * 1024 * 1024) {
      res.status(400).json({ error: 'Screenshot-Dateigröße außerhalb des erlaubten Bereichs.' });
      return;
    }

    const mediaId = `shot_${crypto.randomBytes(6).toString('hex')}`;
    const serverFile = `${mediaId}${ext}`;
    const finalPath = resolveInside(MEDIA_DIR, serverFile);
    if (!finalPath) {
      res.status(400).json({ error: 'Ungültiger Zielpfad.' });
      return;
    }

    fs.writeFileSync(finalPath, buffer);
    let width = Math.max(0, Math.round(Number(body.width) || 0));
    let height = Math.max(0, Math.round(Number(body.height) || 0));
    try {
      const probe = await probeMedia(finalPath);
      if (probe.width > 0) width = probe.width;
      if (probe.height > 0) height = probe.height;
    } catch {
      // keep client-reported dimensions
    }

    let thumbnailUrl = `/api/media/${serverFile}`;
    const thumbFile = `${mediaId}.jpg`;
    const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
    if (thumbPath && (await createThumbnail(finalPath, thumbPath, 0))) {
      thumbnailUrl = `/api/thumbs/${thumbFile}`;
    }

    const rawName = String(body.name || 'Screenshot').replace(/[^a-zA-Z0-9._\-\säöüÄÖÜß]/g, '').trim();
    const finalName = rawName.toLowerCase().endsWith(ext) ? rawName : `${rawName || 'Screenshot'}${ext}`;
    const duration = Math.max(1, Math.min(60, Number(body.duration) || 5));

    const asset: MediaAsset = {
      id: mediaId,
      name: finalName,
      type: 'image',
      mimeType,
      size: buffer.length,
      duration,
      width: width || 1920,
      height: height || 1080,
      hasAudio: false,
      url: `/api/media/${serverFile}`,
      serverFile,
      thumbnailUrl,
    };

    res.json(asset);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Screenshot konnte nicht gespeichert werden.',
    });
  }
});

app.delete('/api/uploads/:uploadId', (req: Request, res: Response) => {
  const { uploadId } = req.params;
  if (!SAFE_ID_RE.test(uploadId)) {
    res.status(400).json({ error: 'Ungültige Upload-ID.' });
    return;
  }
  const session = uploadSessions.get(uploadId);
  if (session) {
    try {
      if (fs.existsSync(session.partPath)) fs.unlinkSync(session.partPath);
    } catch {
      // ignore
    }
    uploadSessions.delete(uploadId);
  }
  res.json({ ok: true });
});

// ---- Epic Showcase Demo-Projektgenerator (echte FFmpeg-Medien, parallel erzeugt) ----
app.post('/api/demo/generate', async (_req: Request, res: Response) => {
  try {
    const specs = [
      {
        file: 'epic_v2_space.mp4',
        thumb: 'epic_v2_space.jpg',
        name: '01_Deep_Space_Intro.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=30:maxiter=44:start_x=-0.745:start_y=0.112',
          '-f', 'lavfi', '-i', "aevalsrc='0.06*sin(2*PI*110*t)*exp(-0.25*t)':s=48000:d=7",
          '-t', '7',
          '-vf',
          'scale=1280:720:flags=bilinear,hue=h=210+18*t:s=1.25,eq=brightness=-0.22:contrast=1.38,gblur=sigma=2.5,drawbox=x=0:y=0:w=1280:h=58:color=black@0.88:t=fill,drawbox=x=0:y=662:w=1280:h=58:color=black@0.88:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_solar.mp4',
        thumb: 'epic_v2_solar.jpg',
        name: '02_Solar_Horizon.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=30:maxiter=38:start_x=-0.16:start_y=1.035',
          '-f', 'lavfi', '-i', "aevalsrc='0.05*sin(2*PI*146.83*t)*exp(-0.22*t)':s=48000:d=7.5",
          '-t', '7.5',
          '-vf',
          'scale=1280:720:flags=bilinear,hue=h=-24+10*t:s=1.38,eq=brightness=-0.16:contrast=1.34,gblur=sigma=3,drawbox=x=0:y=520:w=1280:h=200:color=#140704@0.65:t=fill,drawbox=x=0:y=520:w=1280:h=3:color=#f97316@0.8:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_cyber.mp4',
        thumb: 'epic_v2_cyber.jpg',
        name: '03_Cyber_Beat_Stage.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=7.5',
          '-f', 'lavfi', '-i', "aevalsrc='0.04*sin(2*PI*130.81*t)*exp(-0.3*t)':s=48000:d=7.5",
          '-t', '7.5',
          '-vf',
          'scale=1280:720:flags=bilinear,hue=h=190+32*t:s=1.15,eq=brightness=-0.38:contrast=1.65,gblur=sigma=14,drawbox=x=0:y=560:w=1280:h=160:color=#05060c@0.78:t=fill,drawbox=x=0:y=560:w=1280:h=3:color=#22d3ee@0.85:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_city.mp4',
        thumb: 'epic_v2_city.jpg',
        name: '04_Neon_Backdrop.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=30:maxiter=42:start_x=-0.7436:start_y=0.1318',
          '-f', 'lavfi', '-i', "aevalsrc='0.04*sin(2*PI*164.81*t)*exp(-0.25*t)':s=48000:d=7",
          '-t', '7',
          '-vf',
          'scale=1280:720:flags=bilinear,hue=h=135+16*t:s=0.95,eq=brightness=-0.22:contrast=1.35,gblur=sigma=3.5',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_finale.mp4',
        thumb: 'epic_v2_finale.jpg',
        name: '05_Supernova_Finale.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'mandelbrot=size=480x270:rate=30:maxiter=48:start_x=-1.25:start_y=0.02',
          '-f', 'lavfi', '-i', "aevalsrc='0.05*sin(2*PI*98*t)*exp(-0.2*t)':s=48000:d=7",
          '-t', '7',
          '-vf',
          'scale=1280:720:flags=bilinear,hue=h=-35+42*t:s=1.42,eq=brightness=-0.26:contrast=1.5,gblur=sigma=4,drawbox=x=0:y=0:w=1280:h=58:color=black@0.88:t=fill,drawbox=x=0:y=662:w=1280:h=58:color=black@0.88:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_chroma.mp4',
        thumb: 'epic_v2_chroma.jpg',
        name: '06_Greenscreen_Emblem.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=#00c853:s=640x360:r=30:d=6',
          '-vf',
          'drawbox=x=120:y=72:w=400:h=216:color=#0f172a@1:t=fill,drawbox=x=120:y=72:w=400:h=216:color=#38bdf8@1:t=5,drawbox=x=140:y=92:w=360:h=10:color=#f43f5e@1:t=fill,drawbox=x=156:y=124:w=110:h=110:color=#1e293b@1:t=fill,drawbox=x=176:y=144:w=70:h=70:color=#f43f5e@1:t=fill,drawbox=x=196:y=164:w=30:h=30:color=#ffffff@1:t=fill,drawbox=x=290:y=132:w=192:h=22:color=#ffffff@1:t=fill,drawbox=x=290:y=170:w=150:h=14:color=#38bdf8@1:t=fill,drawbox=x=290:y=200:w=172:h=12:color=#94a3b8@1:t=fill,drawbox=x=290:y=226:w=120:h=10:color=#f97316@1:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p',
          '-an', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_pip.mp4',
        thumb: 'epic_v2_pip.jpg',
        name: '07_Studio_HUD_PiP.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6.5',
          '-vf',
          'hue=h=-28*t:s=0.65,eq=brightness=-0.12:contrast=1.24,drawbox=x=0:y=0:w=640:h=360:color=#22d3ee@0.95:t=6,drawbox=x=22:y=22:w=20:h=20:color=#f43f5e@1:t=fill,drawbox=x=22:y=320:w=180:h=10:color=#22d3ee@0.9:t=fill',
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-an', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_soundtrack.m4a',
        thumb: '',
        name: '08_Epic_Synthwave_OST.m4a',
        type: 'audio' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi',
          '-i',
          "aevalsrc='0.24*sin(2*PI*56*t)*exp(-13*mod(t,0.5))+0.14*sin(2*PI*if(lt(mod(t,16),4),55,if(lt(mod(t,16),8),43.65,if(lt(mod(t,16),12),65.41,49)))*t)*(0.55+0.45*sin(2*PI*4*t))+0.09*(sin(2*PI*if(lt(mod(t,16),4),220,if(lt(mod(t,16),8),174.61,if(lt(mod(t,16),12),261.63,196)))*t)+0.55*sin(2*PI*if(lt(mod(t,16),4),329.63,if(lt(mod(t,16),8),261.63,if(lt(mod(t,16),12),392,293.66)))*t))+0.07*sin(2*PI*(440+110*floor(mod(t*8,4)))*t)*exp(-7*mod(t,0.125))|0.24*sin(2*PI*56*t)*exp(-13*mod(t,0.5))+0.14*sin(2*PI*if(lt(mod(t,16),4),55.2,if(lt(mod(t,16),8),43.8,if(lt(mod(t,16),12),65.6,49.2)))*t)*(0.55+0.45*cos(2*PI*4*t))+0.09*(sin(2*PI*if(lt(mod(t,16),4),220.6,if(lt(mod(t,16),8),175.1,if(lt(mod(t,16),12),262.3,196.6)))*t)+0.55*sin(2*PI*if(lt(mod(t,16),4),330.2,if(lt(mod(t,16),8),262.1,if(lt(mod(t,16),12),392.8,294.2)))*t))+0.07*sin(2*PI*(441+110*floor(mod(t*8+1,4)))*t)*exp(-7*mod(t,0.125))':s=48000:d=31",
          '-c:a', 'aac', '-b:a', '192k',
        ],
      },
      {
        file: 'epic_v2_sfx.m4a',
        thumb: '',
        name: '09_Riser_Impact_SFX.m4a',
        type: 'audio' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi',
          '-i',
          "aevalsrc='if(lt(t,1.5),0.22*(t/1.5)*sin(2*PI*(90+260*t*t)*t),0.42*sin(2*PI*52*(t-1.5))*exp(-2.6*(t-1.5))+0.12*sin(2*PI*104*(t-1.5))*exp(-4*(t-1.5)))|if(lt(t,1.5),0.22*(t/1.5)*sin(2*PI*(92+262*t*t)*t),0.42*sin(2*PI*52.4*(t-1.5))*exp(-2.6*(t-1.5))+0.12*sin(2*PI*105*(t-1.5))*exp(-4*(t-1.5)))':s=48000:d=3.5",
          '-c:a', 'aac', '-b:a', '160k',
        ],
      },
      {
        file: 'epic_v2_blackscreen.mp4',
        thumb: 'epic_v2_blackscreen.jpg',
        name: '10_Blackscreen_Teaser.mp4',
        type: 'video' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=3.6',
          '-f', 'lavfi', '-i', "aevalsrc='0.14*sin(2*PI*46*t)*exp(-0.55*t)':s=48000:d=3.6",
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
        ],
      },
      {
        file: 'epic_v2_seal_beat.m4a',
        thumb: '',
        name: '11_Seehunde_Phonk_Beat.m4a',
        type: 'audio' as const,
        args: [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi',
          '-i',
          "aevalsrc='0.34*tanh(2.4*sin(2*PI*(58+90*exp(-22*mod(t,0.444)))*t)*exp(-10*mod(t,0.444)))+0.18*tanh(1.8*sin(2*PI*if(lt(mod(t,3.555),1.777),55,if(lt(mod(t,3.555),2.666),65.41,49))*t))+0.14*sin(2*PI*if(lt(mod(t,0.888),0.222),587.33,if(lt(mod(t,0.888),0.444),698.46,if(lt(mod(t,0.888),0.666),880,659.25)))*t)*exp(-14*mod(t,0.222))+0.05*sin(2*PI*6200*t)*exp(-42*mod(t,0.111))|0.34*tanh(2.4*sin(2*PI*(58.3+90*exp(-22*mod(t,0.444)))*t)*exp(-10*mod(t,0.444)))+0.18*tanh(1.8*sin(2*PI*if(lt(mod(t,3.555),1.777),55.2,if(lt(mod(t,3.555),2.666),65.6,49.2))*t))+0.14*sin(2*PI*if(lt(mod(t,0.888),0.222),589,if(lt(mod(t,0.888),0.444),700,if(lt(mod(t,0.888),0.666),882,661)))*t)*exp(-14*mod(t,0.222))+0.05*sin(2*PI*6400*t)*exp(-42*mod(t,0.111))':s=48000:d=17",
          '-c:a', 'aac', '-b:a', '192k',
        ],
      },
    ];

    const assets: MediaAsset[] = await Promise.all(
      specs.map(async (spec) => {
        const target = resolveInside(MEDIA_DIR, spec.file)!;
        let needsGen = !fs.existsSync(target) || fs.statSync(target).size < 1024;
        if (!needsGen) {
          try {
            await probeMedia(target);
          } catch {
            needsGen = true;
          }
        }
        if (needsGen) {
          try {
            if (fs.existsSync(target)) fs.unlinkSync(target);
          } catch {
            // ignore
          }
          const result = await runProcess('ffmpeg', [...spec.args, target], 35000);
          if (result.code !== 0 || !fs.existsSync(target) || fs.statSync(target).size < 1024) {
            try {
              if (fs.existsSync(target)) fs.unlinkSync(target);
            } catch {
              // ignore
            }
            throw new Error(`Demo-Medium ${spec.name} konnte nicht erstellt werden (${result.stderr.slice(0, 160)}).`);
          }
        }
        const probe = await probeMedia(target);
        const stat = fs.statSync(target);
        let thumbnailUrl: string | undefined;
        if (spec.type === 'video' && spec.thumb) {
          const tp = resolveInside(THUMBS_DIR, spec.thumb)!;
          if (!fs.existsSync(tp)) {
            await createThumbnail(target, tp, probe.duration);
          }
          if (fs.existsSync(tp)) {
            thumbnailUrl = `/api/thumbs/${spec.thumb}`;
          }
        }

        return {
          id: `demo_${spec.file.replace(/[^a-z0-9]/gi, '_')}`,
          name: spec.name,
          type: spec.type,
          mimeType: spec.type === 'video' ? 'video/mp4' : 'audio/mp4',
          size: stat.size,
          duration: probe.duration,
          width: probe.width,
          height: probe.height,
          hasAudio: probe.hasAudio,
          url: `/api/media/${spec.file}`,
          serverFile: spec.file,
          thumbnailUrl,
        };
      })
    );

    // Copy bundled Seal / Seerobben clip into MEDIA_DIR so preview & FFmpeg export work seamlessly
    // Check dist/ and QUICKCUT_DIST_DIR too because exported Tauri/production builds don't ship public/.
    const sealFile = 'epic_v2_seals.mp4';
    const sealThumb = 'epic_v2_seals.jpg';
    const sealTarget = resolveInside(MEDIA_DIR, sealFile)!;
    const sealRelParts = ['assets', 'aistudio', 'schnittstudio_export_aacc5cde.mp4'] as const;
    const sealCandidates = [
      ...(process.env.QUICKCUT_DIST_DIR
        ? [path.resolve(process.env.QUICKCUT_DIST_DIR, ...sealRelParts)]
        : []),
      path.resolve(process.cwd(), 'dist', ...sealRelParts),
      path.resolve(process.cwd(), 'resources', 'dist', ...sealRelParts),
      path.resolve(process.cwd(), 'public', ...sealRelParts),
    ];
    const sealSrc = sealCandidates.find((p) => fs.existsSync(p));
    if (sealSrc) {
      const srcStat = fs.statSync(sealSrc);
      if (!fs.existsSync(sealTarget) || fs.statSync(sealTarget).size !== srcStat.size) {
        fs.copyFileSync(sealSrc, sealTarget);
      }
    }
    if (fs.existsSync(sealTarget)) {
      const probe = await probeMedia(sealTarget);
      const stat = fs.statSync(sealTarget);
      const tp = resolveInside(THUMBS_DIR, sealThumb)!;
      if (!fs.existsSync(tp)) {
        await createThumbnail(sealTarget, tp, Math.min(2, probe.duration));
      }
      assets.push({
        id: 'demo_epic_v2_seals_mp4',
        name: '12_Seerobben_Base.mp4',
        type: 'video',
        mimeType: 'video/mp4',
        size: stat.size,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        url: `/api/media/${sealFile}`,
        serverFile: sealFile,
        thumbnailUrl: fs.existsSync(tp) ? `/api/thumbs/${sealThumb}` : undefined,
      });
    } else {
      console.warn(
        '[Quick Cut] Seehund-Demo-Video nicht gefunden (gesucht in:',
        sealCandidates.join(', '),
        ').'
      );
    }

    res.json({ assets });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Demo-Projekt konnte nicht erzeugt werden.' });
  }
});

// ---- 720p All-Intra Proxy Caching (instant frame-accurate scrubbing) ----
app.post('/api/media/:filename/proxy', async (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).json({ error: 'Ungültiger Dateiname.' });
    return;
  }
  const sourcePath = resolveMediaFilePath(filename);
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    res.status(404).json({ error: 'Medium nicht gefunden.' });
    return;
  }

  const cachedProxyName = `${path.parse(filename).name}_proxy.mp4`;
  const cachedProxyPath = resolveInside(PROXY_DIR, cachedProxyName);
  const tempProxyPath = resolveInside(PROXY_DIR, `${path.parse(filename).name}_proxy.tmp.mp4`);
  if (!cachedProxyPath || !tempProxyPath) {
    res.status(400).json({ error: 'Ungültiger Proxy-Pfad.' });
    return;
  }

  if (fs.existsSync(cachedProxyPath) && fs.statSync(cachedProxyPath).size > 4096) {
    const stat = fs.statSync(cachedProxyPath);
    res.json({
      status: 'ready',
      progress: 100,
      size: stat.size,
      url: `/api/media/proxy/${filename}`,
    });
    return;
  }

  const existing = proxyJobs.get(filename);
  if (existing && existing.status === 'generating') {
    res.status(202).json({
      status: 'generating',
      progress: existing.progress,
      size: 0,
      url: `/api/media/proxy/${filename}`,
    });
    return;
  }

  let totalDuration = 1;
  try {
    const probe = await probeMedia(sourcePath);
    totalDuration = Math.max(0.1, probe.duration);
  } catch {
    totalDuration = 1;
  }

  const job: ProxyJob = {
    filename,
    proxyFile: cachedProxyName,
    proxyPath: cachedProxyPath,
    tempPath: tempProxyPath,
    status: 'generating',
    progress: 0,
    size: 0,
    proc: null,
  };
  proxyJobs.set(filename, job);

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '0',
    '-i',
    sourcePath,
    '-vf',
    "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '24',
    '-g',
    '1',
    '-keyint_min',
    '1',
    '-bf',
    '0',
    '-sc_threshold',
    '0',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    tempProxyPath,
  ];

  const proc = spawn('ffmpeg', args, { shell: false });
  job.proc = proc;

  let progressBuf = '';
  let stderrBuf = '';

  proc.stdout.on('data', (chunk: Buffer) => {
    progressBuf += chunk.toString();
    const lines = progressBuf.split(/\r?\n/);
    progressBuf = lines.pop() ?? '';
    for (const line of lines) {
      const eq = line.indexOf('=');
      if (eq === -1) continue;
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      if (k === 'out_time_us' || k === 'out_time_ms') {
        const sec = Number(v) / 1_000_000;
        if (Number.isFinite(sec) && sec >= 0) {
          job.progress = Math.min(99, Math.round((sec / totalDuration) * 100));
        }
      } else if (k === 'progress' && v === 'end') {
        job.progress = 100;
      }
    }
  });

  proc.stderr.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString();
    if (stderrBuf.length > 2000) stderrBuf = stderrBuf.slice(-2000);
  });

  proc.on('close', (code) => {
    job.proc = null;
    if (code === 0 && fs.existsSync(tempProxyPath) && fs.statSync(tempProxyPath).size > 1024) {
      try {
        fs.renameSync(tempProxyPath, cachedProxyPath);
        job.status = 'ready';
        job.progress = 100;
        job.size = fs.statSync(cachedProxyPath).size;
      } catch (err) {
        job.status = 'error';
        job.error = err instanceof Error ? err.message : 'Proxy konnte nicht gespeichert werden.';
      }
    } else {
      try {
        if (fs.existsSync(tempProxyPath)) fs.unlinkSync(tempProxyPath);
      } catch {
        // ignore
      }
      if (proxyJobs.get(filename) === job) {
        job.status = 'error';
        job.error = stderrBuf.trim().split('\n').slice(-2).join(' ') || 'Proxy-Erstellung fehlgeschlagen.';
      }
    }
  });

  proc.on('error', (err) => {
    job.proc = null;
    job.status = 'error';
    job.error = err.message;
  });

  res.status(202).json({
    status: 'generating',
    progress: 0,
    size: 0,
    url: `/api/media/proxy/${filename}`,
  });
});

app.get('/api/media/:filename/proxy/status', (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).json({ error: 'Ungültiger Dateiname.' });
    return;
  }
  const cachedProxyName = `${path.parse(filename).name}_proxy.mp4`;
  const cachedProxyPath = resolveInside(PROXY_DIR, cachedProxyName);
  if (cachedProxyPath && fs.existsSync(cachedProxyPath) && fs.statSync(cachedProxyPath).size > 4096) {
    res.json({
      status: 'ready',
      progress: 100,
      size: fs.statSync(cachedProxyPath).size,
      url: `/api/media/proxy/${filename}`,
    });
    return;
  }
  const job = proxyJobs.get(filename);
  if (!job) {
    res.json({ status: 'none', progress: 0, size: 0 });
    return;
  }
  res.json({
    status: job.status,
    progress: job.progress,
    size: job.size,
    error: job.error,
    url: job.status === 'ready' ? `/api/media/proxy/${filename}` : undefined,
  });
});

app.delete('/api/media/:filename/proxy', (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).json({ error: 'Ungültiger Dateiname.' });
    return;
  }
  const job = proxyJobs.get(filename);
  if (job) {
    proxyJobs.delete(filename);
    if (job.proc) {
      try {
        job.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    try {
      if (fs.existsSync(job.tempPath)) fs.unlinkSync(job.tempPath);
    } catch {
      // ignore
    }
  }
  const cachedProxyName = `${path.parse(filename).name}_proxy.mp4`;
  const cachedProxyPath = resolveInside(PROXY_DIR, cachedProxyName);
  if (cachedProxyPath && fs.existsSync(cachedProxyPath)) {
    try {
      fs.unlinkSync(cachedProxyPath);
    } catch {
      // ignore
    }
  }
  res.json({ ok: true, status: 'none' });
});

// ---- Media Streaming with HTTP Range & Live H.264 Preview Proxy ----
app.get('/api/media/proxy/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).json({ error: 'Ungültiger Dateiname.' });
    return;
  }
  const sourcePath = resolveMediaFilePath(filename);
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    res.status(404).json({ error: 'Medium nicht gefunden.' });
    return;
  }

  // Serve cached MP4 proxy with full Range seeking if already generated
  const cachedProxyName = `${path.parse(filename).name}_proxy.mp4`;
  const cachedProxyPath = resolveInside(PROXY_DIR, cachedProxyName);
  if (cachedProxyPath && fs.existsSync(cachedProxyPath) && fs.statSync(cachedProxyPath).size > 4096) {
    const stat = fs.statSync(cachedProxyPath);
    const range = req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
        if (Number.isInteger(start) && Number.isInteger(end) && start <= end && start < stat.size) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(cachedProxyPath, { start, end }).pipe(res);
          return;
        }
      }
    }
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(cachedProxyPath).pipe(res);
    return;
  }

  // Otherwise stream real-time H.264 fragmented MP4 so HEVC/MKV/AVI preview plays immediately
  const startSec = Math.max(0, Number(req.query.start) || 0);
  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Cache-Control', 'no-store');

  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-threads',
    '0',
    ...(startSec > 0 ? ['-ss', startSec.toFixed(2)] : []),
    '-i',
    sourcePath,
    '-vf',
    "scale='min(960,iw)':-2,format=yuv420p",
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-tune',
    'zerolatency',
    '-crf',
    '27',
    '-g',
    '30',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    '-ar',
    '48000',
    '-f',
    'mp4',
    '-movflags',
    'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1',
  ];

  const proc = spawn('ffmpeg', args, { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
  proc.stdout.on('error', () => {
    // client closed connection
  });
  res.on('error', () => {
    try {
      proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  });
  proc.stdout.pipe(res);
  proc.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  res.on('close', () => {
    if (!res.writableEnded) {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
  });
});

app.get('/api/media/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).json({ error: 'Ungültiger Dateiname.' });
    return;
  }
  const filePath = resolveMediaFilePath(filename);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Medium nicht gefunden.' });
    return;
  }

  const stat = fs.statSync(filePath);
  const ext = path.extname(filename).toLowerCase();
  const contentType = mimeByExt[ext] || 'application/octet-stream';
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= stat.size) {
      res.status(416).setHeader('Content-Range', `bytes */${stat.size}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(filePath).pipe(res);
  }
});

app.get('/api/thumbs/:filename', (req: Request, res: Response) => {
  const { filename } = req.params;
  if (!SAFE_FILE_RE.test(filename)) {
    res.status(400).end();
    return;
  }
  const filePath = resolveInside(THUMBS_DIR, filename);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', 'image/jpeg');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  fs.createReadStream(filePath).pipe(res);
});

// ---- Server-seitige Projekt-Bibliothek (überschreibt gleichnamige Projekte sauber) ----
app.get('/api/projects', (_req: Request, res: Response) => {
  try {
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
    const files = fs.readdirSync(PROJECTS_DIR).filter((f) => f.endsWith('.json'));
    const projects = files
      .map((f) => {
        try {
          const full = path.join(PROJECTS_DIR, f);
          const stat = fs.statSync(full);
          const raw = JSON.parse(fs.readFileSync(full, 'utf8')) as {
            slug?: string;
            savedAt?: string;
            project?: ProjectState;
          };
          const proj = raw.project;
          if (!proj) return null;
          return {
            slug: raw.slug || f.replace(/\.json$/, ''),
            name: proj.name || 'Unbenannt',
            savedAt: raw.savedAt || stat.mtime.toISOString(),
            size: stat.size,
            clipCount: Array.isArray(proj.clips) ? proj.clips.length : 0,
            mediaCount: Array.isArray(proj.media) ? proj.media.length : 0,
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Projektliste konnte nicht gelesen werden.' });
  }
});

app.post('/api/projects/save', (req: Request, res: Response) => {
  const { project, name } = (req.body ?? {}) as { project?: ProjectState; name?: string };
  if (!project || !Array.isArray(project.clips) || !Array.isArray(project.tracks) || !Array.isArray(project.media)) {
    res.status(400).json({ error: 'Ungültige Projektdaten.' });
    return;
  }
  const targetName = (name ?? project.name ?? 'Mein Projekt').trim() || 'Mein Projekt';
  const slug = sanitizeProjectSlug(targetName);
  const filePath = resolveInside(PROJECTS_DIR, `${slug}.json`);
  if (!filePath) {
    res.status(400).json({ error: 'Ungültiger Projektname.' });
    return;
  }
  try {
    fs.mkdirSync(PROJECTS_DIR, { recursive: true });
    const existed = fs.existsSync(filePath);
    const savedAt = new Date().toISOString();
    const projectToSave: ProjectState = { ...project, name: targetName };
    fs.writeFileSync(
      filePath,
      JSON.stringify({ slug, savedAt, referenceOnly: true, project: projectToSave }, null, 2),
      'utf8'
    );
    res.json({ slug, name: targetName, savedAt, overwritten: existed });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Projekt konnte nicht gespeichert werden.' });
  }
});

app.get('/api/projects/:slug', (req: Request, res: Response) => {
  const slug = sanitizeProjectSlug(req.params.slug);
  const filePath = resolveInside(PROJECTS_DIR, `${slug}.json`);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Gespeichertes Projekt nicht gefunden.' });
    return;
  }
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as { project?: ProjectState };
    if (!raw.project) {
      res.status(422).json({ error: 'Projektdatei ist beschädigt.' });
      return;
    }
    res.json({ slug, project: relinkProjectProxies(raw.project) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Projekt konnte nicht geladen werden.' });
  }
});

app.delete('/api/projects/:slug', (req: Request, res: Response) => {
  const slug = sanitizeProjectSlug(req.params.slug);
  const filePath = resolveInside(PROJECTS_DIR, `${slug}.json`);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Projekt nicht gefunden.' });
    return;
  }
  try {
    fs.unlinkSync(filePath);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Projekt konnte nicht gelöscht werden.' });
  }
});

// ---- Kompaktes Projektarchiv (.qcs) Export & Import ----
app.post('/api/project/export', async (req: Request, res: Response) => {
  const { project, includeAllMedia, referenceOnly } = (req.body ?? {}) as {
    project?: ProjectState;
    includeAllMedia?: boolean;
    referenceOnly?: boolean;
  };
  if (!project || !Array.isArray(project.clips) || !Array.isArray(project.tracks) || !Array.isArray(project.media)) {
    res.status(400).json({ error: 'Ungültige Projektdaten für Archiv-Export.' });
    return;
  }
  try {
    await streamProjectArchive(res, project, Boolean(includeAllMedia), Boolean(referenceOnly));
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Projektarchiv konnte nicht erstellt werden.',
      });
    } else {
      res.end();
    }
  }
});

app.put('/api/project/import', (req: Request, res: Response) => {
  const tempArchiveName = `import_${crypto.randomBytes(8).toString('hex')}.qcs`;
  const tempArchivePath = resolveInside(UPLOADS_DIR, tempArchiveName);
  if (!tempArchivePath) {
    res.status(400).json({ error: 'Ungültiger Import-Pfad.' });
    return;
  }

  let totalBytes = 0;
  let aborted = false;
  const ws = fs.createWriteStream(tempArchivePath);

  const cleanup = () => {
    try {
      if (fs.existsSync(tempArchivePath)) fs.unlinkSync(tempArchivePath);
    } catch {
      // ignore
    }
  };

  ws.on('error', (err) => {
    if (aborted) return;
    aborted = true;
    cleanup();
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  });

  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_UPLOAD_BYTES) {
      aborted = true;
      ws.destroy();
      cleanup();
      if (!res.headersSent) {
        res.status(413).json({ error: 'Projektarchiv überschreitet den unterstützten Adressbereich.' });
      }
      return;
    }
    if (!ws.write(chunk)) {
      req.pause();
      ws.once('drain', () => {
        if (!aborted) req.resume();
      });
    }
  });

  req.on('end', () => {
    if (!aborted) ws.end();
  });

  req.on('error', (err) => {
    if (aborted) return;
    aborted = true;
    ws.destroy();
    cleanup();
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  });

  ws.on('finish', async () => {
    if (aborted) return;
    try {
      const restored = await unpackProjectArchive(tempArchivePath);
      cleanup();
      res.json({ project: restored });
    } catch (err) {
      cleanup();
      if (!res.headersSent) {
        res.status(422).json({
          error: err instanceof Error ? err.message : '.qcs-Datei konnte nicht geöffnet werden.',
        });
      }
    }
  });
});

// ---- Externer Projekt-Import: Filmora (.wfp, .wfpbundle, .wve, .xml, .json) & Camtasia (.tscproj, .camproj, .cmproj) ----
app.put('/api/project/import-external', (req: Request, res: Response) => {
  const MAX_EXTERNAL_IMPORT_BYTES = MAX_UPLOAD_BYTES;
  const rawName = typeof req.query.filename === 'string' ? req.query.filename : 'projekt';
  const safeOriginalName = sanitizeBaseName(rawName);
  const ext = path.extname(safeOriginalName).toLowerCase();
  const allowedProjectExts = new Set([
    '.tscproj',
    '.camproj',
    '.cmproj',
    '.wfp',
    '.wfpbundle',
    '.wve',
    '.xml',
    '.json',
    '.zip',
  ]);
  if (ext && !allowedProjectExts.has(ext)) {
    res.status(400).json({
      error: `Dateityp „${ext}“ wird nicht unterstützt. Bitte Camtasia- (.tscproj, .camproj, .cmproj) oder Filmora-Projekt (.wfp, .wfpbundle, .wve, .xml, .json, .zip) wählen.`,
    });
    return;
  }

  const tempName = `extimp_${crypto.randomBytes(8).toString('hex')}${ext || '.bin'}`;
  const tempPath = resolveInside(UPLOADS_DIR, tempName);
  if (!tempPath) {
    res.status(400).json({ error: 'Ungültiger Import-Pfad.' });
    return;
  }

  let totalBytes = 0;
  let aborted = false;
  const ws = fs.createWriteStream(tempPath);

  const cleanup = () => {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore
    }
  };

  ws.on('error', (err) => {
    if (aborted) return;
    aborted = true;
    cleanup();
    if (!res.headersSent) res.status(500).json({ error: err.message });
  });

  req.on('data', (chunk: Buffer) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_EXTERNAL_IMPORT_BYTES) {
      aborted = true;
      ws.destroy();
      cleanup();
      if (!res.headersSent) {
        res.status(413).json({ error: 'Projektdatei überschreitet den unterstützten Adressbereich.' });
      }
      return;
    }
    if (!ws.write(chunk)) {
      req.pause();
      ws.once('drain', () => {
        if (!aborted) req.resume();
      });
    }
  });

  req.on('end', () => {
    if (!aborted) ws.end();
  });

  req.on('error', (err) => {
    if (aborted) return;
    aborted = true;
    ws.destroy();
    cleanup();
    if (!res.headersSent) res.status(500).json({ error: err.message });
  });

  ws.on('finish', async () => {
    if (aborted) return;
    try {
      const result = await importExternalProject(tempPath, safeOriginalName);
      cleanup();
      res.json(result);
    } catch (err) {
      cleanup();
      if (!res.headersSent) {
        res.status(422).json({
          error:
            err instanceof Error
              ? err.message
              : 'Projektdatei konnte nicht analysiert werden.',
        });
      }
    }
  });
});

// ---- Asynchrone Render-Jobs ----
app.post('/api/render-jobs', async (req: Request, res: Response) => {
  const { project, settings } = req.body as { project?: ProjectState; settings?: ExportSettings };
  if (!project || !settings || !Array.isArray(project.clips) || !Array.isArray(project.tracks)) {
    res.status(400).json({ error: 'Ungültige Projekt- oder Exporteinstellungen.' });
    return;
  }

  const jobId = `job_${crypto.randomBytes(8).toString('hex')}`;
  const rawFormat = settings.format;
  const format: 'mp4' | 'mov' | 'mkv' | 'webm' =
    rawFormat === 'mov' || rawFormat === 'mkv' || rawFormat === 'webm'
      ? rawFormat
      : settings.codec === 'prores'
        ? 'mov'
        : settings.codec === 'vp9'
          ? 'webm'
          : 'mp4';
  const normalizedSettings: ExportSettings = { ...settings, format };
  const downloadName = getSafeDownloadName(settings.filename || `${project.name || 'quick-cut'}.${format}`, format);
  const outputPath = resolveInside(RENDERS_DIR, `${jobId}.${format}`);
  if (!outputPath) {
    res.status(400).json({ error: 'Ungültiger Export-Pfad.' });
    return;
  }

  let resolvedOutputDir: string | undefined;
  const rawOutputDir = typeof settings.outputDir === 'string' ? settings.outputDir.trim() : '';
  if (rawOutputDir) {
    if (rawOutputDir.includes('\0')) {
      res.status(400).json({ error: 'Ungültiger Speicherordner.' });
      return;
    }
    const candidate = path.resolve(rawOutputDir);
    try {
      const st = fs.statSync(candidate);
      if (!st.isDirectory()) {
        res.status(400).json({ error: `Speicherordner ist kein Verzeichnis: ${candidate}` });
        return;
      }
      resolvedOutputDir = candidate;
    } catch {
      res.status(400).json({ error: `Speicherordner wurde nicht gefunden: ${candidate}` });
      return;
    }
  }

  try {
    const caps = await detectCapabilities();

    // Verify true on-disk audio presence for every media item referenced on the timeline
    // so imported/reloaded projects never silently drop audio or fail on missing ':a' streams.
    const referencedMediaIds = new Set(project.clips.map((c) => c.mediaId));
    const hydratedMedia = await Promise.all(
      (project.media ?? []).map(async (asset) => {
        if (!referencedMediaIds.has(asset.id) || asset.type === 'image' || !asset.serverFile) {
          return asset;
        }
        const mediaPath = resolveMediaFilePath(asset.serverFile);
        if (!mediaPath || !fs.existsSync(mediaPath)) return asset;
        try {
          const probe = await probeMedia(mediaPath);
          return {
            ...asset,
            hasAudio: probe.hasAudio,
            duration: probe.duration > 0.05 ? probe.duration : asset.duration,
          };
        } catch {
          return asset;
        }
      })
    );
    const verifiedProject: ProjectState = {
      ...project,
      media: hydratedMedia,
    };

    const { args, totalDuration, encoderLabel, tempFiles, fallbackNote } = buildRenderCommand(
      jobId,
      verifiedProject,
      normalizedSettings,
      outputPath,
      caps
    );

    const job: InternalRenderJob = {
      status: {
        id: jobId,
        status: 'running',
        progress: 0,
        fps: 0,
        speed: '0.0x',
        etaSec: null,
        encoderUsed: encoderLabel,
        message: fallbackNote || 'Render-Pipeline gestartet…',
        elapsedSec: 0,
        mimeType: exportMimeByFormat[format],
      },
      outputPath,
      outputDir: resolvedOutputDir,
      filename: downloadName,
      mimeType: exportMimeByFormat[format],
      tempFiles,
      proc: null,
      startedAt: Date.now(),
      totalDuration,
    };

    renderJobs.set(jobId, job);

    const proc = spawn('ffmpeg', args, { shell: false });
    job.proc = proc;

    let stderrBuf = '';
    let progressBuf = '';
    let lastOutSec = 0;

    proc.stdout.on('data', (chunk: Buffer) => {
      progressBuf += chunk.toString();
      const lines = progressBuf.split(/\r?\n/);
      progressBuf = lines.pop() ?? '';

      for (const line of lines) {
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim();

        if (key === 'out_time_us' || key === 'out_time_ms') {
          const us = Number(val);
          if (Number.isFinite(us) && us >= 0) {
            lastOutSec = us / 1_000_000;
            const pct = Math.min(99, Math.max(0, (lastOutSec / job.totalDuration) * 100));
            job.status.progress = Math.round(pct * 10) / 10;
            const elapsed = (Date.now() - job.startedAt) / 1000;
            job.status.elapsedSec = Math.round(elapsed);
            if (lastOutSec > 0.25 && elapsed > 0.4) {
              const rate = lastOutSec / elapsed;
              job.status.etaSec = Math.max(0, Math.round((job.totalDuration - lastOutSec) / rate));
            }
          }
        } else if (key === 'fps') {
          const f = Number(val);
          if (Number.isFinite(f)) job.status.fps = Math.round(f * 10) / 10;
        } else if (key === 'speed') {
          job.status.speed = val || '0.0x';
        } else if (key === 'progress' && val === 'continue') {
          job.status.message = `Rendere mit ${encoderLabel}…`;
        } else if (key === 'progress' && val === 'end') {
          job.status.progress = 100;
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
      if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-8000);
    });

    proc.on('close', (code) => {
      job.proc = null;
      for (const tf of job.tempFiles) {
        try {
          if (fs.existsSync(tf)) fs.unlinkSync(tf);
        } catch {
          // ignore
        }
      }
      job.tempFiles = [];
      job.status.elapsedSec = Math.round((Date.now() - job.startedAt) / 1000);

      if (job.status.status === 'cancelled') {
        try {
          if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
        } catch {
          // ignore
        }
        return;
      }

      if (code === 0 && fs.existsSync(job.outputPath)) {
        const stat = fs.statSync(job.outputPath);
        job.status.status = 'completed';
        job.status.progress = 100;
        job.status.etaSec = 0;
        job.status.outputSize = stat.size;
        job.status.downloadUrl = `/api/render-jobs/${jobId}/file`;
        job.status.message = 'Export erfolgreich abgeschlossen.';
        if (job.outputDir) {
          try {
            const safeBase = path.basename(job.filename);
            const targetPath = path.join(job.outputDir, safeBase);
            if (path.dirname(targetPath) === job.outputDir) {
              fs.copyFileSync(job.outputPath, targetPath);
              job.status.savedPath = targetPath;
              job.status.message = `Export gespeichert unter: ${targetPath}`;
            }
          } catch (copyErr) {
            const reason = copyErr instanceof Error ? copyErr.message : 'Schreibfehler';
            job.status.message = `Export fertig (Ordner konnte nicht beschrieben werden: ${reason}).`;
          }
        }
      } else {
        job.status.status = 'failed';
        job.status.error = stderrBuf.trim().split('\n').slice(-4).join(' ') || `FFmpeg beendet mit Code ${code}`;
        job.status.message = 'Export fehlgeschlagen.';
      }
    });

    proc.on('error', (err) => {
      job.proc = null;
      job.status.status = 'failed';
      job.status.error = err.message;
      job.status.message = 'FFmpeg konnte nicht gestartet werden.';
    });

    res.status(201).json({ jobId, encoderUsed: encoderLabel });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Export konnte nicht gestartet werden.' });
  }
});

app.get('/api/export/default-dir', (_req: Request, res: Response) => {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Videos'),
    path.join(home, 'Movies'),
    path.join(home, 'Downloads'),
    home,
  ];
  for (const dir of candidates) {
    try {
      if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        res.json({ path: dir });
        return;
      }
    } catch {
      // skip inaccessible candidate
    }
  }
  res.json({ path: null });
});

function tryPickFolderCommand(
  cmd: string,
  args: string[]
): Promise<{ found: boolean; path: string | null }> {
  return new Promise((resolve) => {
    let stdout = '';
    let settled = false;
    const finish = (result: { found: boolean; path: string | null }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      const child = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.on('error', () => finish({ found: false, path: null }));
      child.on('close', (code) => {
        if (code === 0) {
          const picked = stdout.trim();
          finish({ found: true, path: picked || null });
        } else {
          // Non-zero exit when binary exists normally means user cancelled dialog
          finish({ found: true, path: null });
        }
      });
    } catch {
      finish({ found: false, path: null });
    }
  });
}

app.post('/api/export/pick-folder', async (req: Request, res: Response) => {
  const rawInitial = typeof req.body?.initialDir === 'string' ? req.body.initialDir.trim() : '';
  let initialDir = '';
  if (rawInitial && !rawInitial.includes('\0')) {
    try {
      const resolved = path.resolve(rawInitial);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        initialDir = resolved;
      }
    } catch {
      initialDir = '';
    }
  }

  if (process.platform === 'win32') {
    const escapedInit = initialDir.replace(/'/g, "''");
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$d.Description = 'Export-Speicherordner wählen'",
      escapedInit ? `$d.SelectedPath = '${escapedInit}'` : '',
      'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }',
    ]
      .filter(Boolean)
      .join('; ');
    const result = await tryPickFolderCommand('powershell', [
      '-NoProfile',
      '-STA',
      '-Command',
      psScript,
    ]);
    res.json({ supported: result.found, path: result.path });
    return;
  }

  if (process.platform === 'darwin') {
    const script = 'POSIX path of (choose folder with prompt "Export-Speicherordner wählen")';
    const result = await tryPickFolderCommand('osascript', ['-e', script]);
    res.json({ supported: result.found, path: result.path });
    return;
  }

  // Linux / BSD: prefer zenity, fallback to kdialog
  const zenityArgs = ['--file-selection', '--directory', '--title=Export-Speicherordner wählen'];
  if (initialDir) zenityArgs.push(`--filename=${initialDir.endsWith('/') ? initialDir : `${initialDir}/`}`);
  const zenityRes = await tryPickFolderCommand('zenity', zenityArgs);
  if (zenityRes.found) {
    res.json({ supported: true, path: zenityRes.path });
    return;
  }

  const kdialogArgs = ['--getexistingdirectory', initialDir || os.homedir(), '--title', 'Export-Speicherordner wählen'];
  const kdialogRes = await tryPickFolderCommand('kdialog', kdialogArgs);
  if (kdialogRes.found) {
    res.json({ supported: true, path: kdialogRes.path });
    return;
  }

  res.json({ supported: false, path: null });
});

app.post('/api/media/pick-files', async (req: Request, res: Response) => {
  const allowMultiple = req.body?.multiple !== false;
  const exts = Array.from(ALLOWED_MEDIA_EXTENSIONS);
  const parseLines = (raw: string | null): string[] =>
    raw
      ? raw
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter((s) => Boolean(s) && !s.includes('\0'))
      : [];

  if (process.platform === 'win32') {
    const winFilter = exts.map((e) => `*${e}`).join(';');
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$d = New-Object System.Windows.Forms.OpenFileDialog',
      "$d.Title = 'Mediendateien auswählen'",
      `$d.Multiselect = $${allowMultiple ? 'true' : 'false'}`,
      `$d.Filter = 'Medien (${winFilter})|${winFilter}|Alle Dateien (*.*)|*.*'`,
      'if ($d.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write(($d.FileNames -join "`n")) }',
    ].join('; ');
    const result = await tryPickFolderCommand('powershell', ['-NoProfile', '-STA', '-Command', psScript]);
    res.json({ supported: result.found, paths: parseLines(result.path) });
    return;
  }

  if (process.platform === 'darwin') {
    const script = allowMultiple
      ? 'set fs to choose file with prompt "Mediendateien auswählen" with multiple selections allowed\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nreturn out'
      : 'POSIX path of (choose file with prompt "Mediendatei auswählen")';
    const result = await tryPickFolderCommand('osascript', ['-e', script]);
    res.json({ supported: result.found, paths: parseLines(result.path) });
    return;
  }

  // Linux / BSD: prefer zenity, fallback to kdialog
  const zenityFilter = exts.map((e) => `*${e}`).join(' ');
  const zenityArgs = ['--file-selection', '--title=Mediendateien auswählen', `--file-filter=Medien | ${zenityFilter}`];
  if (allowMultiple) zenityArgs.push('--multiple', '--separator=\n');
  const zenityRes = await tryPickFolderCommand('zenity', zenityArgs);
  if (zenityRes.found) {
    res.json({ supported: true, paths: parseLines(zenityRes.path) });
    return;
  }

  const kdialogArgs = ['--getopenfilename', os.homedir(), `${zenityFilter} | Mediendateien`, '--title', 'Mediendateien auswählen'];
  if (allowMultiple) kdialogArgs.push('--multiple', '--separate-output');
  const kdialogRes = await tryPickFolderCommand('kdialog', kdialogArgs);
  if (kdialogRes.found) {
    res.json({ supported: true, paths: parseLines(kdialogRes.path) });
    return;
  }

  res.json({ supported: false, paths: [] });
});

app.post('/api/export/open-folder', (req: Request, res: Response) => {
  const rawPath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
  if (!rawPath || rawPath.includes('\0')) {
    res.status(400).json({ error: 'Ungültiger Ordnerpfad.' });
    return;
  }
  const resolved = path.resolve(rawPath);
  let targetDir = resolved;
  try {
    const st = fs.statSync(resolved);
    if (!st.isDirectory()) {
      targetDir = path.dirname(resolved);
    }
  } catch {
    res.status(404).json({ error: 'Ordner wurde nicht gefunden.' });
    return;
  }

  try {
    const cmd =
      process.platform === 'win32'
        ? 'explorer'
        : process.platform === 'darwin'
          ? 'open'
          : 'xdg-open';
    const child = spawn(cmd, [targetDir], { shell: false, detached: true, stdio: 'ignore' });
    child.on('error', () => {
      // ignore if OS opener is unavailable
    });
    child.unref();
    res.json({ ok: true, dir: targetDir });
  } catch {
    res.status(500).json({ error: 'Ordner konnte nicht geöffnet werden.' });
  }
});

app.get('/api/render-jobs/:jobId', (req: Request, res: Response) => {
  const { jobId } = req.params;
  if (!SAFE_ID_RE.test(jobId)) {
    res.status(400).json({ error: 'Ungültige Job-ID.' });
    return;
  }
  const job = renderJobs.get(jobId);
  if (!job) {
    res.status(404).json({ error: 'Render-Job nicht gefunden.' });
    return;
  }
  res.json(job.status);
});

app.get('/api/render-jobs/:jobId/file', (req: Request, res: Response) => {
  const { jobId } = req.params;
  if (!SAFE_ID_RE.test(jobId)) {
    res.status(400).json({ error: 'Ungültige Job-ID.' });
    return;
  }
  const job = renderJobs.get(jobId);
  if (!job || job.status.status !== 'completed' || !fs.existsSync(job.outputPath)) {
    res.status(404).json({ error: 'Exportierte Datei ist noch nicht verfügbar.' });
    return;
  }
  const stat = fs.statSync(job.outputPath);
  res.setHeader('Content-Type', job.mimeType || 'video/mp4');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Content-Disposition', `attachment; filename="${job.filename}"`);
  fs.createReadStream(job.outputPath).pipe(res);
});

app.delete('/api/render-jobs/:jobId', (req: Request, res: Response) => {
  const { jobId } = req.params;
  if (!SAFE_ID_RE.test(jobId)) {
    res.status(400).json({ error: 'Ungültige Job-ID.' });
    return;
  }
  const job = renderJobs.get(jobId);
  if (!job) {
    res.status(404).json({ error: 'Render-Job nicht gefunden.' });
    return;
  }
  if (job.proc && job.status.status === 'running') {
    job.status.status = 'cancelled';
    job.status.message = 'Export abgebrochen.';
    try {
      job.proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  for (const tf of job.tempFiles) {
    try {
      if (fs.existsSync(tf)) fs.unlinkSync(tf);
    } catch {
      // ignore
    }
  }
  try {
    if (fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
  } catch {
    // ignore
  }
  renderJobs.delete(jobId);
  res.json({ ok: true });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.QUICKCUT_DIST_DIR
      ? path.resolve(process.env.QUICKCUT_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Quick Cut Server läuft auf Port ${PORT}`);
  });
  // Disable request timeout so huge multi-hour uploads/exports never abort midway
  server.requestTimeout = 0;
  server.timeout = 0;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 70_000;
}

startServer().catch((err) => {
  console.error('Server-Start fehlgeschlagen:', err);
  process.exit(1);
});
