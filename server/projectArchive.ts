import crypto from 'crypto';
import type { Response } from 'express';
import fs from 'fs';
import path from 'path';
import type { MediaAsset, ProjectState } from '../src/types';
import {
  ALLOWED_MEDIA_EXTENSIONS,
  MEDIA_DIR,
  resolveInside,
  THUMBS_DIR,
} from './ffmpegUtils';

const MAGIC = Buffer.from('QCS1', 'ascii');
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024; // 16 MiB

export interface QcsMediaEntry {
  id: string;
  originalServerFile: string;
  ext: string;
  size: number;
  thumbSize: number;
}

export interface QcsManifest {
  format: 'QCS1';
  savedAt: string;
  project: ProjectState;
  mediaEntries: QcsMediaEntry[];
}

function sanitizeArchiveFileStem(name: string): string {
  const cleaned = String(name || 'projekt')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || 'projekt';
}

function pipeFileToWritable(filePath: string, target: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(filePath);
    rs.on('error', reject);
    rs.on('end', resolve);
    rs.pipe(target, { end: false });
  });
}

function copyFileSlice(
  archivePath: string,
  destPath: string,
  startByte: number,
  byteLength: number
): Promise<void> {
  if (byteLength <= 0) {
    fs.writeFileSync(destPath, Buffer.alloc(0));
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(archivePath, {
      start: startByte,
      end: startByte + byteLength - 1,
    });
    const ws = fs.createWriteStream(destPath);
    rs.on('error', (err) => {
      ws.destroy();
      reject(err);
    });
    ws.on('error', (err) => {
      rs.destroy();
      reject(err);
    });
    ws.on('finish', resolve);
    rs.pipe(ws);
  });
}

/**
 * Streams a compact zero-dependency .qcs archive containing the ProjectState
 * plus raw binary bytes of all required media files & thumbnails.
 */
export async function streamProjectArchive(
  res: Response,
  project: ProjectState,
  includeAllMedia = false
): Promise<void> {
  const usedMediaIds = new Set(project.clips.map((c) => c.mediaId));
  const selectedAssets = includeAllMedia
    ? project.media
    : project.media.filter((m) => usedMediaIds.has(m.id));

  const mediaEntries: QcsMediaEntry[] = [];
  const filePlans: Array<{
    mediaPath: string;
    thumbPath: string | null;
    entry: QcsMediaEntry;
  }> = [];

  for (const asset of selectedAssets) {
    const mediaPath = resolveInside(MEDIA_DIR, asset.serverFile);
    if (!mediaPath || !fs.existsSync(mediaPath)) continue;
    const stat = fs.statSync(mediaPath);
    if (!stat.isFile()) continue;

    const ext = path.extname(asset.serverFile).toLowerCase() || '.mp4';
    let thumbPath: string | null = null;
    let thumbSize = 0;

    if (asset.thumbnailUrl) {
      const thumbFile = path.basename(asset.thumbnailUrl.split('?')[0]);
      const candidate = resolveInside(THUMBS_DIR, thumbFile);
      if (candidate && fs.existsSync(candidate)) {
        const tStat = fs.statSync(candidate);
        if (tStat.isFile() && tStat.size > 0) {
          thumbPath = candidate;
          thumbSize = tStat.size;
        }
      }
    }

    const entry: QcsMediaEntry = {
      id: asset.id,
      originalServerFile: asset.serverFile,
      ext,
      size: stat.size,
      thumbSize,
    };
    mediaEntries.push(entry);
    filePlans.push({ mediaPath, thumbPath, entry });
  }

  const archivedProject: ProjectState = {
    ...project,
    media: selectedAssets.filter((m) => mediaEntries.some((e) => e.id === m.id)),
  };

  const manifest: QcsManifest = {
    format: 'QCS1',
    savedAt: new Date().toISOString(),
    project: archivedProject,
    mediaEntries,
  };

  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const headerLenBuf = Buffer.alloc(4);
  headerLenBuf.writeUInt32LE(manifestBuf.length, 0);

  const totalBytes =
    MAGIC.length +
    headerLenBuf.length +
    manifestBuf.length +
    filePlans.reduce((sum, p) => sum + p.entry.size + p.entry.thumbSize, 0);

  const filename = `${sanitizeArchiveFileStem(project.name)}.qcs`;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(totalBytes));
  res.setHeader('Cache-Control', 'no-store');

  res.write(MAGIC);
  res.write(headerLenBuf);
  res.write(manifestBuf);

  for (const plan of filePlans) {
    await pipeFileToWritable(plan.mediaPath, res);
    if (plan.thumbPath && plan.entry.thumbSize > 0) {
      await pipeFileToWritable(plan.thumbPath, res);
    }
  }

  res.end();
}

/**
 * Unpacks a streamed .qcs archive from disk back into MEDIA_DIR and THUMBS_DIR
 * with fresh safe filenames and returns the restored ProjectState.
 */
export async function unpackProjectArchive(archivePath: string): Promise<ProjectState> {
  const stat = fs.statSync(archivePath);
  if (stat.size < 16) {
    throw new Error('Die .qcs-Projektdatei ist leer oder beschädigt.');
  }

  const fd = fs.openSync(archivePath, 'r');
  let manifestBuf: Buffer;
  try {
    const preamble = Buffer.alloc(8);
    const readBytes = fs.readSync(fd, preamble, 0, 8, 0);
    if (readBytes < 8 || !preamble.subarray(0, 4).equals(MAGIC)) {
      throw new Error('Ungültiges Dateiformat (erwartet .qcs Archiv).');
    }
    const manifestLen = preamble.readUInt32LE(4);
    if (manifestLen <= 0 || manifestLen > MAX_MANIFEST_BYTES || 8 + manifestLen > stat.size) {
      throw new Error('Beschädigtes Projekt-Manifest in der .qcs-Datei.');
    }
    manifestBuf = Buffer.alloc(manifestLen);
    let offset = 0;
    while (offset < manifestLen) {
      const n = fs.readSync(fd, manifestBuf, offset, manifestLen - offset, 8 + offset);
      if (n <= 0) {
        throw new Error('Unerwartetes Dateiende beim Lesen des Projekt-Manifests.');
      }
      offset += n;
    }
  } finally {
    fs.closeSync(fd);
  }

  const manifest = JSON.parse(manifestBuf.toString('utf8')) as QcsManifest;
  if (manifest.format !== 'QCS1' || !manifest.project || !Array.isArray(manifest.mediaEntries)) {
    throw new Error('Inkompatible .qcs-Version.');
  }

  let cursor = 8 + manifestBuf.length;
  const restoredMediaByOldId = new Map<string, MediaAsset>();

  for (const entry of manifest.mediaEntries) {
    if (!Number.isFinite(entry.size) || entry.size < 0 || cursor + entry.size > stat.size) {
      throw new Error('Unvollständige Mediendaten in der .qcs-Datei.');
    }
    if (!Number.isFinite(entry.thumbSize) || entry.thumbSize < 0) {
      throw new Error('Ungültige Vorschaubild-Größe in der .qcs-Datei.');
    }
    const rawExt = path.extname(entry.ext || entry.originalServerFile || '.mp4').toLowerCase();
    const safeExt = ALLOWED_MEDIA_EXTENSIONS.has(rawExt) ? rawExt : '.mp4';
    const newId = `m_${crypto.randomBytes(8).toString('hex')}`;
    const newServerFile = `${newId}${safeExt}`;
    const destMediaPath = resolveInside(MEDIA_DIR, newServerFile);
    if (!destMediaPath) {
      throw new Error('Ungültiger Zielpfad beim Entpacken.');
    }

    await copyFileSlice(archivePath, destMediaPath, cursor, entry.size);
    cursor += entry.size;

    let thumbnailUrl: string | undefined;
    if (entry.thumbSize > 0) {
      if (cursor + entry.thumbSize > stat.size) {
        throw new Error('Beschädigtes Vorschaubild in der .qcs-Datei.');
      }
      const thumbFile = `${newId}.jpg`;
      const destThumbPath = resolveInside(THUMBS_DIR, thumbFile);
      if (destThumbPath) {
        await copyFileSlice(archivePath, destThumbPath, cursor, entry.thumbSize);
        thumbnailUrl = `/api/thumbs/${thumbFile}`;
      }
      cursor += entry.thumbSize;
    }

    const oldAsset = manifest.project.media.find((m) => m.id === entry.id);
    if (oldAsset) {
      restoredMediaByOldId.set(entry.id, {
        ...oldAsset,
        id: newId,
        serverFile: newServerFile,
        url: `/api/media/${newServerFile}`,
        previewUrl: undefined,
        thumbnailUrl,
        proxyStatus: 'none',
        proxyProgress: 0,
        size: entry.size,
      });
    }
  }

  const nextMedia = Array.from(restoredMediaByOldId.values());
  const nextClips = manifest.project.clips
    .map((clip) => {
      const mapped = restoredMediaByOldId.get(clip.mediaId);
      if (!mapped) return null;
      return { ...clip, mediaId: mapped.id };
    })
    .filter((c): c is ProjectState['clips'][number] => c !== null);

  return {
    ...manifest.project,
    media: nextMedia,
    clips: nextClips,
  };
}
