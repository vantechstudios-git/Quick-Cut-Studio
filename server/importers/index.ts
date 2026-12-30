import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import yauzl from 'yauzl';
import type { MediaAsset } from '../../src/types';
import type {
  ImportSourceFormat,
  ProjectImportResult,
} from '../../src/types/projectImport';
import {
  ALLOWED_MEDIA_EXTENSIONS,
  AUDIO_EXTENSIONS,
  createThumbnail,
  MEDIA_DIR,
  needsBrowserProxy,
  probeMedia,
  resolveInside,
  TEMP_DIR,
  THUMBS_DIR,
} from '../ffmpegUtils';
import { parseCamtasiaCamproj, parseCamtasiaTscproj } from './camtasiaParser';
import {
  basenameAnyOs,
  extnameLower,
  normalizeFilenameKey,
  stemLower,
} from './featureMaps';
import { parseFilmoraArchive, type FilmoraArchiveEntry } from './filmoraParser';
import { parseShotcutMlt } from './shotcutParser';

const MAX_ZIP_ENTRIES = 50000;
const MAX_SINGLE_TEXT_BYTES = 128 * 1024 * 1024; // 128 MiB
const MAX_TOTAL_EXTRACT_BYTES = Number.MAX_SAFE_INTEGER; // Begrenzt nur durch freien Speicherplatz
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EMPTY_MAGIC = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const TEXT_EXTENSIONS = new Set([
  '.json',
  '.xml',
  '.tscproj',
  '.camproj',
  '.mlt',
  '.wve',
  '.ws',
  '.wsp',
  '.wsproj',
  '.ves',
  '.vep',
  '.fproj',
  '.tlp',
  '.tl',
  '.timeline',
  '.proj',
  '.project',
  '.fcpxml',
  '.edl',
  '.dat',
  '.cfg',
  '.info',
  '.srt',
  '.vtt',
  '.txt',
]);

interface ExtractedEmbeddedMedia {
  relPath: string;
  baseKey: string;
  stemKey: string;
  ext: string;
  tempPath: string;
  size: number;
}

function isSafeZipEntryPath(entryName: string): boolean {
  if (!entryName || entryName.includes('\0')) return false;
  if (entryName.startsWith('/') || entryName.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(entryName)) return false;
  const parts = entryName.split(/[\\/]+/);
  return !parts.some((p) => p === '..');
}

function isZipFile(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    const n = fs.readSync(fd, header, 0, 4, 0);
    if (n < 4) return false;
    return header.equals(ZIP_MAGIC) || header.equals(ZIP_EMPTY_MAGIC);
  } finally {
    fs.closeSync(fd);
  }
}

function readZipEntryBuffer(zip: yauzl.ZipFile, entry: yauzl.Entry, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err || new Error('ZIP-Eintrag konnte nicht geöffnet werden.'));
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      let aborted = false;
      stream.on('data', (chunk: Buffer) => {
        if (aborted) return;
        total += chunk.length;
        if (total > maxBytes) {
          aborted = true;
          stream.destroy();
          reject(new Error(`Datei im Archiv überschreitet ${Math.round(maxBytes / (1024 * 1024))} MiB.`));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', (sErr) => {
        if (!aborted) reject(sErr);
      });
      stream.on('end', () => {
        if (!aborted) resolve(Buffer.concat(chunks));
      });
    });
  });
}

function extractZipEntryToFile(
  zip: yauzl.ZipFile,
  entry: yauzl.Entry,
  destPath: string,
  remainingBudget: number
): Promise<number> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err || new Error('ZIP-Eintrag konnte nicht gestreamt werden.'));
        return;
      }
      const ws = fs.createWriteStream(destPath);
      let written = 0;
      let aborted = false;
      const fail = (e: Error) => {
        if (aborted) return;
        aborted = true;
        stream.destroy();
        ws.destroy();
        reject(e);
      };
      stream.on('data', (chunk: Buffer) => {
        if (aborted) return;
        written += chunk.length;
        if (written > remainingBudget) {
          fail(new Error('Zu wenig freier Speicherplatz zum Entpacken des Archivs.'));
        }
      });
      stream.on('error', (e) => fail(e));
      ws.on('error', (e) => fail(e));
      ws.on('finish', () => {
        if (!aborted) resolve(written);
      });
      stream.pipe(ws);
    });
  });
}

function openZipEntries(
  zipPath: string,
  extractDir: string
): Promise<{
  textEntries: FilmoraArchiveEntry[];
  embeddedMedia: ExtractedEmbeddedMedia[];
}> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openErr, zip) => {
      if (openErr || !zip) {
        reject(openErr || new Error('ZIP-Archiv konnte nicht geöffnet werden.'));
        return;
      }

      const textEntries: FilmoraArchiveEntry[] = [];
      const embeddedMedia: ExtractedEmbeddedMedia[] = [];
      let entryCount = 0;
      let totalBytes = 0;
      let settled = false;

      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        try {
          zip.close();
        } catch {
          // ignore
        }
        reject(err);
      };

      zip.on('error', (e) => finishErr(e instanceof Error ? e : new Error(String(e))));
      zip.on('end', () => {
        if (!settled) {
          settled = true;
          resolve({ textEntries, embeddedMedia });
        }
      });

      zip.on('entry', (entry: yauzl.Entry) => {
        if (settled) return;
        entryCount++;
        if (entryCount > MAX_ZIP_ENTRIES) {
          finishErr(new Error(`Archiv enthält zu viele Dateien (> ${MAX_ZIP_ENTRIES}).`));
          return;
        }

        const relPath = entry.fileName.replace(/\\/g, '/');
        if (relPath.endsWith('/') || !isSafeZipEntryPath(relPath)) {
          zip.readEntry();
          return;
        }

        // Skip POSIX symlinks (Zip Slip protection)
        const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (unixMode === 0o120000) {
          zip.readEntry();
          return;
        }

        const ext = extnameLower(relPath);
        const lowerBase = basenameAnyOs(relPath).toLowerCase();

        // Embedded video/audio media inside .wfpbundle / .cmproj / .zip
        if (ALLOWED_MEDIA_EXTENSIONS.has(ext) && entry.uncompressedSize > 512) {
          const remaining = MAX_TOTAL_EXTRACT_BYTES - totalBytes;
          if (remaining <= 0) {
            zip.readEntry();
            return;
          }
          const safeTempName = `emb_${crypto.randomBytes(6).toString('hex')}${ext}`;
          const destPath = resolveInside(extractDir, safeTempName);
          if (!destPath) {
            zip.readEntry();
            return;
          }
          extractZipEntryToFile(zip, entry, destPath, remaining)
            .then((written) => {
              totalBytes += written;
              embeddedMedia.push({
                relPath,
                baseKey: normalizeFilenameKey(relPath),
                stemKey: stemLower(relPath),
                ext,
                tempPath: destPath,
                size: written,
              });
              zip.readEntry();
            })
            .catch(() => {
              try {
                if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
              } catch {
                // ignore
              }
              zip.readEntry();
            });
          return;
        }

        // Text-readable project / metadata / subtitle files (including extensionless Filmora data files)
        const isMediaBinary = /\.(jpg|jpeg|png|webp|gif|bmp|ico|pdf|mp4|mov|mkv|avi|mp3|wav|m4a|aac|ogg|flac|opus|dll|exe|so|dylib|bin|woff2?|ttf)$/i.test(lowerBase);
        const looksLikeText =
          !isMediaBinary &&
          (TEXT_EXTENSIONS.has(ext) ||
            ext === '' ||
            lowerBase === 'project_info.json' ||
            lowerBase.includes('project') ||
            lowerBase.includes('timeline') ||
            lowerBase.includes('media') ||
            lowerBase.endsWith('project.ws'));
        if (looksLikeText && entry.uncompressedSize > 0 && entry.uncompressedSize <= MAX_SINGLE_TEXT_BYTES) {
          readZipEntryBuffer(zip, entry, MAX_SINGLE_TEXT_BYTES)
            .then((buf) => {
              totalBytes += buf.length;
              // Detect SQLite header
              if (buf.length >= 16 && buf.subarray(0, 15).toString('ascii') === 'SQLite format 3') {
                textEntries.push({ relPath, isBinary: true, size: buf.length });
                zip.readEntry();
                return;
              }
              // Detect UTF-16LE / UTF-16BE BOM and decode cleanly
              let text: string | null = null;
              if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
                text = buf.subarray(2).toString('utf16le');
              } else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
                const swapped = Buffer.from(buf.subarray(2));
                swapped.swap16();
                text = swapped.toString('utf16le');
              } else {
                let nulls = 0;
                const checkLen = Math.min(buf.length, 4096);
                for (let i = 0; i < checkLen; i++) {
                  if (buf[i] === 0) nulls++;
                }
                if (!(checkLen > 0 && nulls / checkLen > 0.08)) {
                  text = buf.toString('utf8').replace(/^\uFEFF/, '');
                }
              }

              if (text !== null) {
                // Only keep extensionless/generic .dat files if they look like JSON, XML, SRT or key=value text
                const trimmed = text.trimStart();
                const isExplicit = ['.json', '.xml', '.tscproj', '.camproj', '.mlt', '.srt', '.vtt', '.ws', '.fcpxml', '.wve', '.tlp'].includes(ext);
                if (
                  isExplicit ||
                  trimmed.startsWith('{') ||
                  trimmed.startsWith('[') ||
                  trimmed.startsWith('<') ||
                  trimmed.includes('-->') ||
                  /"(tracks|clips|medias|media_list|timeline|file_path|resource_id|source_id)"/i.test(text.slice(0, 16000))
                ) {
                  textEntries.push({ relPath, textContent: text, size: buf.length });
                } else if (/(timeline|project|ws_project|\.wve|\.tlp|\.vep)/i.test(relPath)) {
                  textEntries.push({ relPath, isBinary: true, size: buf.length });
                }
              } else {
                textEntries.push({ relPath, isBinary: true, size: buf.length });
              }
              zip.readEntry();
            })
            .catch(() => {
              textEntries.push({ relPath, isBinary: true, size: entry.uncompressedSize });
              zip.readEntry();
            });
          return;
        }

        // Record potential binary timeline files so Filmora fallback reporting can name them
        if (
          /(timeline|project|ws_project|\.wve|\.tlp|\.vep|\.db|\.sqlite)/i.test(relPath) &&
          !/(thumb|cover|preview|cache|autosave)/i.test(relPath)
        ) {
          textEntries.push({ relPath, isBinary: true, size: entry.uncompressedSize });
        }

        zip.readEntry();
      });

      zip.readEntry();
    });
  });
}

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
};

async function ingestEmbeddedMedia(
  result: ProjectImportResult,
  embeddedMedia: ExtractedEmbeddedMedia[]
): Promise<void> {
  if (embeddedMedia.length === 0 || result.missingMedia.length === 0) return;

  const byBase = new Map<string, ExtractedEmbeddedMedia>();
  const byStem = new Map<string, ExtractedEmbeddedMedia>();
  for (const em of embeddedMedia) {
    if (!byBase.has(em.baseKey)) byBase.set(em.baseKey, em);
    if (!byStem.has(em.stemKey)) byStem.set(em.stemKey, em);
  }

  const stillMissing = [];
  const linkedByOldId = new Map<string, MediaAsset>();

  for (const miss of result.missingMedia) {
    const match =
      byBase.get(normalizeFilenameKey(miss.name)) ||
      byBase.get(normalizeFilenameKey(miss.originalPath)) ||
      byStem.get(stemLower(miss.name));

    if (!match || !fs.existsSync(match.tempPath)) {
      stillMissing.push(miss);
      continue;
    }

    const mediaId = `m_${crypto.randomBytes(8).toString('hex')}`;
    const safeExt = ALLOWED_MEDIA_EXTENSIONS.has(match.ext) ? match.ext : '.mp4';
    const serverFile = `${mediaId}${safeExt}`;
    const finalPath = resolveInside(MEDIA_DIR, serverFile);
    if (!finalPath) {
      stillMissing.push(miss);
      continue;
    }

    try {
      fs.renameSync(match.tempPath, finalPath);
      const probe = await probeMedia(finalPath);
      const stat = fs.statSync(finalPath);
      const isAudioOnly = AUDIO_EXTENSIONS.has(safeExt) || !probe.hasVideo;

      let thumbnailUrl: string | undefined;
      if (!isAudioOnly) {
        const thumbFile = `${mediaId}.jpg`;
        const thumbPath = resolveInside(THUMBS_DIR, thumbFile);
        if (thumbPath && (await createThumbnail(finalPath, thumbPath, probe.duration))) {
          thumbnailUrl = `/api/thumbs/${thumbFile}`;
        }
      }

      const shouldProxy =
        !isAudioOnly && needsBrowserProxy(safeExt, probe.videoCodec, probe.pixFmt);

      const asset: MediaAsset = {
        id: mediaId,
        name: miss.name,
        type: isAudioOnly ? 'audio' : 'video',
        mimeType: mimeByExt[safeExt] || 'application/octet-stream',
        size: stat.size,
        duration: probe.duration,
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        url: `/api/media/${serverFile}`,
        previewUrl: shouldProxy ? `/api/media/proxy/${serverFile}` : undefined,
        videoCodec: probe.videoCodec || undefined,
        pixFmt: probe.pixFmt || undefined,
        serverFile,
        thumbnailUrl,
      };

      linkedByOldId.set(miss.oldId, asset);
      result.embeddedFilesExtracted++;
      result.stats.mediaEmbedded++;
    } catch {
      try {
        if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
      } catch {
        // ignore
      }
      stillMissing.push(miss);
    }
  }

  if (linkedByOldId.size > 0) {
    result.project.media = result.project.media.map((m) => linkedByOldId.get(m.id) ?? m);
    result.project.clips = result.project.clips.map((c) => {
      const replacement = linkedByOldId.get(c.mediaId);
      return replacement ? { ...c, mediaId: replacement.id } : c;
    });
    result.missingMedia = stillMissing;
    result.stats.mediaMissing = stillMissing.length;
  }
}

/**
 * Unified importer for Camtasia (.tscproj, .camproj, .cmproj) and Filmora
 * (.wfp, .wfpbundle, .wve, .xml, .json, .zip) project files.
 */
export async function importExternalProject(
  uploadedPath: string,
  originalFileName: string
): Promise<ProjectImportResult> {
  const safeName = basenameAnyOs(originalFileName) || 'projekt';
  const ext = extnameLower(safeName);
  const extractDir = path.join(TEMP_DIR, `imp_${crypto.randomBytes(8).toString('hex')}`);
  fs.mkdirSync(extractDir, { recursive: true });

  try {
    // 1. Archive format (.wfp, .wfpbundle, .cmproj, .zip, or any ZIP magic bytes)
    if (isZipFile(uploadedPath)) {
      const { textEntries, embeddedMedia } = await openZipEntries(uploadedPath, extractDir);

      // Check if archive contains a Camtasia .tscproj or .camproj inside (.cmproj bundle!)
      const tscprojEntry = textEntries.find((e) => e.relPath.toLowerCase().endsWith('.tscproj') && e.textContent);
      if (tscprojEntry?.textContent) {
        const res = parseCamtasiaTscproj(tscprojEntry.textContent, safeName, 'camtasia-cmproj');
        await ingestEmbeddedMedia(res, embeddedMedia);
        return res;
      }

      const camprojEntry = textEntries.find((e) => e.relPath.toLowerCase().endsWith('.camproj') && e.textContent);
      if (camprojEntry?.textContent) {
        const res = parseCamtasiaCamproj(camprojEntry.textContent, safeName);
        res.sourceFormat = 'camtasia-cmproj';
        await ingestEmbeddedMedia(res, embeddedMedia);
        return res;
      }

      const mltEntry = textEntries.find((e) => e.relPath.toLowerCase().endsWith('.mlt') && e.textContent);
      if (mltEntry?.textContent) {
        const res = parseShotcutMlt(mltEntry.textContent, safeName);
        await ingestEmbeddedMedia(res, embeddedMedia);
        return res;
      }

      // Otherwise treat as Filmora .wfp / .wfpbundle archive
      const format: ImportSourceFormat =
        ext === '.wfpbundle' || embeddedMedia.length > 0 ? 'filmora-wfpbundle' : 'filmora-wfp';
      const res = parseFilmoraArchive(textEntries, safeName, format);
      await ingestEmbeddedMedia(res, embeddedMedia);
      return res;
    }

    // 2. Plain text file (JSON or XML)
    const stat = fs.statSync(uploadedPath);
    if (stat.size > MAX_SINGLE_TEXT_BYTES) {
      throw new Error('Projektdatei ist größer als 32 MiB (für große Medienpakete bitte .wfpbundle oder .zip nutzen).');
    }
    const rawText = fs.readFileSync(uploadedPath, 'utf8').replace(/^\uFEFF/, '');
    const trimmed = rawText.trim();

    if (!trimmed) {
      throw new Error('Die hochgeladene Projektdatei ist leer.');
    }

    // XML detection (.mlt, .camproj, .wve, .xml)
    if (trimmed.startsWith('<')) {
      const looksShotcut =
        ext === '.mlt' || /<mlt[\s>]/i.test(trimmed.slice(0, 4000));
      if (looksShotcut) {
        return parseShotcutMlt(rawText, safeName);
      }
      const looksCamtasia =
        ext === '.camproj' || /<csproject|<generictrack|<vmfile|<screenvmfile|<sourcebin/i.test(trimmed.slice(0, 8000));
      if (looksCamtasia) {
        return parseCamtasiaCamproj(rawText, safeName);
      }
      return parseFilmoraArchive(
        [{ relPath: safeName, textContent: rawText, size: stat.size }],
        safeName,
        'filmora-wve'
      );
    }

    // JSON detection (.tscproj or Filmora JSON)
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      let parsed: Record<string, unknown> | null = null;
      try {
        const x = JSON.parse(trimmed);
        parsed = x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : null;
      } catch (err) {
        throw new Error(
          `Ungültiges JSON in „${safeName}“: ${err instanceof Error ? err.message : 'Syntaxfehler'}`
        );
      }

      const looksCamtasia =
        ext === '.tscproj' ||
        Boolean(parsed && ('sourceBin' in parsed || 'sceneTrack' in ((parsed.timeline as Record<string, unknown>) ?? {}) || 'editRate' in parsed));
      if (looksCamtasia) {
        return parseCamtasiaTscproj(rawText, safeName, 'camtasia-tscproj');
      }

      return parseFilmoraArchive(
        [{ relPath: safeName, textContent: rawText, size: stat.size }],
        safeName,
        'filmora-json'
      );
    }

    throw new Error(
      `Dateiformat „${ext || 'unbekannt'}“ wurde nicht erkannt. Unterstützt: Shotcut (.mlt), Camtasia (.tscproj, .camproj, .cmproj) und Filmora (.wfp, .wfpbundle, .wve, .xml, .json, .zip).`
    );
  } finally {
    try {
      fs.rmSync(extractDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}
