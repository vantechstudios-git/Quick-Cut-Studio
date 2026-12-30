import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import type { LutRef, MediaAsset } from '../src/types';
import {
  createThumbnail,
  LUTS_DIR,
  MEDIA_DIR,
  probeMedia,
  registerLinkedMedia,
  resolveInside,
  resolveMediaFilePath,
  runProcess,
  SAFE_FILE_RE,
  TEMP_DIR,
  THUMBS_DIR,
} from './ffmpegUtils';

function sanitizeLutName(raw: string): string {
  const base = path.basename(raw || 'look.cube').replace(/[^a-zA-Z0-9._-]/g, '_');
  const stem = base.replace(/\.cube$/i, '').slice(0, 64) || 'look';
  return `${stem}.cube`;
}

function parseCubeHeader(raw: string): { title: string; size: number } | null {
  const lines = raw.split(/\r?\n/);
  let title = '';
  let size = 0;
  let dataCount = 0;
  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    if (t.startsWith('TITLE')) {
      const m = t.match(/TITLE\s+"?([^"]*)"?/i);
      if (m?.[1]) title = m[1].trim();
    } else if (t.startsWith('LUT_3D_SIZE')) {
      const n = parseInt(t.split(/\s+/)[1] || '', 10);
      if (Number.isFinite(n) && n >= 2 && n <= 128) size = n;
    } else if (/^-?\d/.test(t)) {
      dataCount++;
    }
  }
  if (size < 2 || dataCount < size * size * size) return null;
  return { title, size };
}

export function registerProToolRoutes(app: Express): void {
  // ---- Batch check if media files exist on disk (for offline detection / relink) ----
  app.post('/api/media/check-availability', (req: Request, res: Response) => {
    const files = Array.isArray(req.body?.serverFiles) ? (req.body.serverFiles as unknown[]) : [];
    const sourcePaths =
      req.body?.sourcePaths && typeof req.body.sourcePaths === 'object'
        ? (req.body.sourcePaths as Record<string, unknown>)
        : {};
    const status: Record<string, boolean> = {};
    for (const f of files) {
      if (typeof f !== 'string' || !SAFE_FILE_RE.test(f)) continue;
      const hintPath = sourcePaths[f];
      if (typeof hintPath === 'string' && hintPath.trim() && !hintPath.includes('\0')) {
        const resolvedHint = path.resolve(hintPath.trim());
        if (fs.existsSync(resolvedHint)) {
          registerLinkedMedia(f, resolvedHint);
        }
      }
      const p = resolveMediaFilePath(f);
      status[f] = Boolean(p && fs.existsSync(p));
    }
    res.json({ status });
  });

  // ---- Freeze Frame (Standbild via FFmpeg PNG extraction) ----
  app.post('/api/media/freeze-frame', async (req: Request, res: Response) => {
    try {
      const { serverFile, timeSec, name } = (req.body ?? {}) as {
        serverFile?: string;
        timeSec?: number;
        name?: string;
      };
      if (!serverFile || !SAFE_FILE_RE.test(serverFile)) {
        res.status(400).json({ error: 'Ungültige Mediendatei.' });
        return;
      }
      const sourcePath = resolveMediaFilePath(serverFile);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        res.status(404).json({ error: 'Quelldatei nicht gefunden.' });
        return;
      }
      const safeTime = Math.max(0, Number(timeSec) || 0);
      const mediaId = `frz_${crypto.randomBytes(6).toString('hex')}`;
      const outFile = `${mediaId}.png`;
      const outPath = resolveInside(MEDIA_DIR, outFile)!;
      const thumbFile = `${mediaId}.jpg`;
      const thumbPath = resolveInside(THUMBS_DIR, thumbFile)!;

      const ff = await runProcess(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-ss',
          safeTime.toFixed(3),
          '-i',
          sourcePath,
          '-frames:v',
          '1',
          outPath,
        ],
        30000
      );
      if (ff.code !== 0 || !fs.existsSync(outPath)) {
        res.status(500).json({ error: 'Standbild konnte nicht extrahiert werden.' });
        return;
      }
      const probe = await probeMedia(outPath);
      const stat = fs.statSync(outPath);
      const hasThumb = await createThumbnail(outPath, thumbPath, 0);

      const asset: MediaAsset = {
        id: mediaId,
        name: (name || `Standbild_${safeTime.toFixed(1)}s.png`).slice(0, 100),
        type: 'image',
        mimeType: 'image/png',
        size: stat.size,
        duration: 3,
        width: probe.width || 1280,
        height: probe.height || 720,
        hasAudio: false,
        url: `/api/media/${outFile}`,
        serverFile: outFile,
        thumbnailUrl: hasThumb ? `/api/thumbs/${thumbFile}` : `/api/media/${outFile}`,
      };
      res.json(asset);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Standbild-Fehler.' });
    }
  });

  // ---- Reverse clip (real FFmpeg reverse + areverse into cached MP4) ----
  app.post('/api/media/:filename/reverse', async (req: Request, res: Response) => {
    try {
      const { filename } = req.params;
      if (!SAFE_FILE_RE.test(filename)) {
        res.status(400).json({ error: 'Ungültiger Dateiname.' });
        return;
      }
      const sourcePath = resolveMediaFilePath(filename);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        res.status(404).json({ error: 'Quelldatei nicht gefunden.' });
        return;
      }
      const probeSrc = await probeMedia(sourcePath);
      const trimStart = Math.max(0, Number(req.body?.trimStart) || 0);
      const trimEndRaw = Number(req.body?.trimEnd);
      const trimEnd =
        Number.isFinite(trimEndRaw) && trimEndRaw > trimStart + 0.05
          ? Math.min(probeSrc.duration || trimEndRaw, trimEndRaw)
          : probeSrc.duration || 10;

      const mediaId = `rev_${crypto.randomBytes(6).toString('hex')}`;
      const outFile = `${mediaId}.mp4`;
      const outPath = resolveInside(MEDIA_DIR, outFile)!;
      const thumbFile = `${mediaId}.jpg`;
      const thumbPath = resolveInside(THUMBS_DIR, thumbFile)!;

      const args = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        trimStart.toFixed(3),
        '-to',
        trimEnd.toFixed(3),
        '-i',
        sourcePath,
        '-vf',
        'reverse,setpts=PTS-STARTPTS',
      ];
      if (probeSrc.hasAudio) {
        args.push('-af', 'areverse,asetpts=PTS-STARTPTS', '-c:a', 'aac', '-b:a', '192k');
      } else {
        args.push('-an');
      }
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outPath);

      const ff = await runProcess('ffmpeg', args, 180000);
      if (ff.code !== 0 || !fs.existsSync(outPath)) {
        res.status(500).json({ error: `Rückwärts-Rendering fehlgeschlagen: ${ff.stderr.slice(0, 180)}` });
        return;
      }
      const probe = await probeMedia(outPath);
      const stat = fs.statSync(outPath);
      const hasThumb = await createThumbnail(outPath, thumbPath, probe.duration);
      const baseName = path.parse(String(req.body?.name || filename)).name;

      const asset: MediaAsset = {
        id: mediaId,
        name: `${baseName}_rev.mp4`.slice(0, 100),
        type: 'video',
        mimeType: 'video/mp4',
        size: stat.size,
        duration: Math.max(0.1, probe.duration),
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        url: `/api/media/${outFile}`,
        videoCodec: probe.videoCodec,
        pixFmt: probe.pixFmt,
        serverFile: outFile,
        thumbnailUrl: hasThumb ? `/api/thumbs/${thumbFile}` : undefined,
      };
      res.json(asset);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Rückwärts-Fehler.' });
    }
  });

  // ---- Video Stabilization (2-pass vidstabdetect + vidstabtransform, fallback deshake) ----
  app.post('/api/media/:filename/stabilize', async (req: Request, res: Response) => {
    try {
      const { filename } = req.params;
      if (!SAFE_FILE_RE.test(filename)) {
        res.status(400).json({ error: 'Ungültiger Dateiname.' });
        return;
      }
      const sourcePath = resolveMediaFilePath(filename);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        res.status(404).json({ error: 'Quelldatei nicht gefunden.' });
        return;
      }
      const smoothing = Math.max(5, Math.min(45, Math.round(Number(req.body?.smoothing) || 18)));
      const mediaId = `stb_${crypto.randomBytes(6).toString('hex')}`;
      const trfPath = resolveInside(TEMP_DIR, `${mediaId}.trf`)!;
      const outFile = `${mediaId}.mp4`;
      const outPath = resolveInside(MEDIA_DIR, outFile)!;
      const thumbFile = `${mediaId}.jpg`;
      const thumbPath = resolveInside(THUMBS_DIR, thumbFile)!;

      const probeSrc = await probeMedia(sourcePath);
      let stabilized = false;

      // Escape path safely for FFmpeg filter option
      const trfEsc = trfPath.replace(/\\/g, '/').replace(/:/g, '\\:');
      const pass1 = await runProcess(
        'ffmpeg',
        [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          sourcePath,
          '-vf',
          `vidstabdetect=shakiness=6:accuracy=12:result='${trfEsc}'`,
          '-f',
          'null',
          '-',
        ],
        240000
      );

      if (pass1.code === 0 && fs.existsSync(trfPath)) {
        const pass2Args = [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          sourcePath,
          '-vf',
          `vidstabtransform=input='${trfEsc}':smoothing=${smoothing}:optzoom=1:interpol=bicubic,unsharp=5:5:0.5:3:3:0.3`,
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '19',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        ];
        if (probeSrc.hasAudio) pass2Args.push('-c:a', 'copy');
        pass2Args.push(outPath);
        const pass2 = await runProcess('ffmpeg', pass2Args, 300000);
        stabilized = pass2.code === 0 && fs.existsSync(outPath);
      }

      try {
        if (fs.existsSync(trfPath)) fs.unlinkSync(trfPath);
      } catch {
        // ignore
      }

      if (!stabilized) {
        const fbArgs = [
          '-y',
          '-hide_banner',
          '-loglevel',
          'error',
          '-i',
          sourcePath,
          '-vf',
          'deshake=edge=mirror',
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '19',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        ];
        if (probeSrc.hasAudio) fbArgs.push('-c:a', 'copy');
        fbArgs.push(outPath);
        const fb = await runProcess('ffmpeg', fbArgs, 240000);
        stabilized = fb.code === 0 && fs.existsSync(outPath);
      }

      if (!stabilized) {
        res.status(500).json({ error: 'Videostabilisierung fehlgeschlagen.' });
        return;
      }

      const probe = await probeMedia(outPath);
      const stat = fs.statSync(outPath);
      const hasThumb = await createThumbnail(outPath, thumbPath, probe.duration);
      const baseName = path.parse(String(req.body?.name || filename)).name;

      const asset: MediaAsset = {
        id: mediaId,
        name: `${baseName}_stabil.mp4`.slice(0, 100),
        type: 'video',
        mimeType: 'video/mp4',
        size: stat.size,
        duration: Math.max(0.1, probe.duration),
        width: probe.width,
        height: probe.height,
        hasAudio: probe.hasAudio,
        url: `/api/media/${outFile}`,
        videoCodec: probe.videoCodec,
        pixFmt: probe.pixFmt,
        serverFile: outFile,
        thumbnailUrl: hasThumb ? `/api/thumbs/${thumbFile}` : undefined,
      };
      res.json(asset);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Stabilisierungs-Fehler.' });
    }
  });

  // ---- Auto-Cut: Silence Detection (FFmpeg silencedetect) ----
  app.post('/api/media/:filename/detect-silence', async (req: Request, res: Response) => {
    try {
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
      const noiseDb = Math.max(-70, Math.min(-5, Number(req.body?.noiseDb ?? -32)));
      const minDur = Math.max(0.12, Math.min(5, Number(req.body?.minDuration ?? 0.45)));
      const probe = await probeMedia(sourcePath);

      if (!probe.hasAudio) {
        res.json({ silences: [], duration: probe.duration, note: 'Keine Audiospur vorhanden.' });
        return;
      }

      const ff = await runProcess(
        'ffmpeg',
        [
          '-hide_banner',
          '-i',
          sourcePath,
          '-vn',
          '-af',
          `silencedetect=noise=${noiseDb}dB:d=${minDur.toFixed(2)}`,
          '-f',
          'null',
          '-',
        ],
        120000
      );

      const silences: Array<{ start: number; end: number }> = [];
      let curStart: number | null = null;
      for (const line of ff.stderr.split(/\r?\n/)) {
        const ms = line.match(/silence_start:\s*([0-9.]+)/);
        if (ms) {
          curStart = Math.max(0, Number(ms[1]));
          continue;
        }
        const me = line.match(/silence_end:\s*([0-9.]+)/);
        if (me && curStart !== null) {
          const end = Math.min(probe.duration, Number(me[1]));
          if (end > curStart + 0.05) {
            silences.push({ start: Number(curStart.toFixed(3)), end: Number(end.toFixed(3)) });
          }
          curStart = null;
        }
      }
      if (curStart !== null && probe.duration > curStart + 0.05) {
        silences.push({ start: Number(curStart.toFixed(3)), end: Number(probe.duration.toFixed(3)) });
      }
      res.json({ silences, duration: probe.duration });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Stille-Erkennung fehlgeschlagen.' });
    }
  });

  // ---- Auto-Cut: Scene Change Detection (FFmpeg select=gt(scene,T)) ----
  app.post('/api/media/:filename/detect-scenes', async (req: Request, res: Response) => {
    try {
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
      const threshold = Math.max(0.08, Math.min(0.85, Number(req.body?.threshold ?? 0.32)));
      const minGap = Math.max(0.25, Math.min(10, Number(req.body?.minGap ?? 0.6)));
      const probe = await probeMedia(sourcePath);

      const ff = await runProcess(
        'ffmpeg',
        [
          '-hide_banner',
          '-i',
          sourcePath,
          '-an',
          '-vf',
          `select='gt(scene,${threshold.toFixed(2)})',showinfo`,
          '-f',
          'null',
          '-',
        ],
        180000
      );

      const cuts: number[] = [];
      for (const line of ff.stderr.split(/\r?\n/)) {
        const m = line.match(/pts_time:\s*([0-9.]+)/);
        if (!m) continue;
        const t = Number(m[1]);
        if (!Number.isFinite(t) || t <= minGap || t >= probe.duration - 0.25) continue;
        if (cuts.length === 0 || t - cuts[cuts.length - 1] >= minGap) {
          cuts.push(Number(t.toFixed(3)));
        }
      }
      res.json({ cuts, duration: probe.duration });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Szenen-Erkennung fehlgeschlagen.' });
    }
  });

  // ---- Auto-Cut: Beat / Energy Onset Detection (FFmpeg PCM f32le 8kHz mono) ----
  app.post('/api/media/:filename/detect-beats', async (req: Request, res: Response) => {
    try {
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
      const sensitivity = Math.max(0.2, Math.min(2.5, Number(req.body?.sensitivity ?? 1.25)));
      const minInterval = Math.max(0.22, Math.min(4, Number(req.body?.minInterval ?? 0.38)));
      const probe = await probeMedia(sourcePath);
      if (!probe.hasAudio) {
        res.json({ beats: [], bpm: 0, duration: probe.duration });
        return;
      }

      const sr = 8000;
      const pcmPath = resolveInside(TEMP_DIR, `beats_${crypto.randomBytes(6).toString('hex')}.f32`)!;
      const ff = await runProcess(
        'ffmpeg',
        ['-y', '-hide_banner', '-loglevel', 'error', '-i', sourcePath, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', pcmPath],
        90000
      );
      if (ff.code !== 0 || !fs.existsSync(pcmPath)) {
        res.status(500).json({ error: 'Audiodaten für Beat-Erkennung konnten nicht gelesen werden.' });
        return;
      }

      const raw = fs.readFileSync(pcmPath);
      try {
        fs.unlinkSync(pcmPath);
      } catch {
        // ignore
      }
      const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
      const hop = Math.round(sr * 0.02); // 20 ms energy windows
      const winCount = Math.floor(samples.length / hop);
      const energy = new Float32Array(winCount);
      for (let w = 0; w < winCount; w++) {
        let sum = 0;
        const base = w * hop;
        for (let j = 0; j < hop; j++) {
          const v = samples[base + j];
          sum += v * v;
        }
        energy[w] = Math.sqrt(sum / hop);
      }

      // Spectral-like positive energy flux + adaptive local mean threshold
      const beats: number[] = [];
      const radius = 16; // ~320 ms local baseline
      let lastBeat = -minInterval;
      for (let w = 1; w < winCount - 1; w++) {
        const flux = Math.max(0, energy[w] - energy[w - 1]);
        let localSum = 0;
        let cnt = 0;
        for (let k = Math.max(0, w - radius); k < Math.min(winCount, w + radius); k++) {
          localSum += Math.max(0, energy[k] - (k > 0 ? energy[k - 1] : 0));
          cnt++;
        }
        const localMean = cnt > 0 ? localSum / cnt : 0;
        const thresh = Math.max(0.015, localMean * (2.6 / sensitivity));
        const t = w * 0.02;
        if (flux > thresh && flux >= Math.max(0, energy[w + 1] - energy[w]) && t - lastBeat >= minInterval && t < probe.duration - 0.1) {
          beats.push(Number(t.toFixed(3)));
          lastBeat = t;
        }
      }

      let bpm = 0;
      if (beats.length >= 3) {
        const diffs: number[] = [];
        for (let i = 1; i < beats.length; i++) {
          const d = beats[i] - beats[i - 1];
          if (d >= 0.25 && d <= 2.0) diffs.push(d);
        }
        if (diffs.length > 0) {
          diffs.sort((a, b) => a - b);
          const med = diffs[Math.floor(diffs.length / 2)];
          bpm = Math.round(60 / med);
        }
      }
      res.json({ beats, bpm, duration: probe.duration });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Beat-Erkennung fehlgeschlagen.' });
    }
  });

  // ---- Auto-Cut Studio: Combined Waveform Envelope + Adaptive Threshold + Beats + Scenes ----
  app.post('/api/media/:filename/analyze-autocut', async (req: Request, res: Response) => {
    try {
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

      const probe = await probeMedia(sourcePath);
      const totalDur = Math.max(0.1, probe.duration || 0.1);
      const includeScenes = Boolean(req.body?.includeScenes);
      const sceneThreshold = Math.max(0.08, Math.min(0.85, Number(req.body?.sceneThreshold ?? 0.28)));
      const sceneMinGap = Math.max(0.25, Math.min(10, Number(req.body?.sceneMinGap ?? 0.6)));
      const beatSensitivity = Math.max(0.2, Math.min(2.5, Number(req.body?.beatSensitivity ?? 1.25)));
      const beatMinInterval = Math.max(0.22, Math.min(4, Number(req.body?.beatMinInterval ?? 0.42)));

      const binCount = Math.max(120, Math.min(360, Math.round(totalDur * 6)));
      let bins: number[] = new Array(binCount).fill(0);
      let binsDb: number[] = new Array(binCount).fill(-68);
      let noiseFloorDb = -46;
      let peakDb = -6;
      let suggestedThresholdDb = -34;
      const beats: number[] = [];
      let bpm = 0;

      const audioTask = async () => {
        if (!probe.hasAudio) return;
        const sr = 8000;
        const pcmPath = resolveInside(TEMP_DIR, `ac_${crypto.randomBytes(6).toString('hex')}.f32`)!;
        const ff = await runProcess(
          'ffmpeg',
          ['-y', '-hide_banner', '-loglevel', 'error', '-i', sourcePath, '-vn', '-ac', '1', '-ar', String(sr), '-f', 'f32le', pcmPath],
          90000
        );
        if (ff.code !== 0 || !fs.existsSync(pcmPath)) return;

        const raw = fs.readFileSync(pcmPath);
        try {
          fs.unlinkSync(pcmPath);
        } catch {
          // ignore
        }

        const samples = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
        if (samples.length === 0) return;

        // 1. High-resolution waveform envelope (RMS & dB) across binCount bins
        const samplesPerBin = Math.max(1, samples.length / binCount);
        const rawRms: number[] = [];
        let maxRms = 0.0001;
        for (let b = 0; b < binCount; b++) {
          const i0 = Math.floor(b * samplesPerBin);
          const i1 = Math.min(samples.length, Math.floor((b + 1) * samplesPerBin));
          let sum = 0;
          let cnt = 0;
          for (let j = i0; j < i1; j++) {
            const v = samples[j];
            sum += v * v;
            cnt++;
          }
          const rms = cnt > 0 ? Math.sqrt(sum / cnt) : 0;
          rawRms.push(rms);
          if (rms > maxRms) maxRms = rms;
        }
        bins = rawRms.map((r) => Number(Math.min(1, r / maxRms).toFixed(3)));
        binsDb = rawRms.map((r) => {
          const db = r > 0.0001 ? 20 * Math.log10(r) : -70;
          return Number(Math.max(-70, Math.min(0, db)).toFixed(1));
        });

        // Adaptive noise floor & speech threshold via percentiles
        const sortedDb = [...binsDb].sort((a, b) => a - b);
        const p15 = sortedDb[Math.floor(sortedDb.length * 0.15)] ?? -50;
        const p50 = sortedDb[Math.floor(sortedDb.length * 0.5)] ?? -32;
        const p90 = sortedDb[Math.floor(sortedDb.length * 0.9)] ?? -12;
        noiseFloorDb = Number(p15.toFixed(1));
        peakDb = Number((sortedDb[sortedDb.length - 1] ?? -6).toFixed(1));
        // Blend between noise floor and median level for robust speech pause detection
        const dynamicRange = Math.max(4, p90 - p15);
        const suggested = Math.max(-52, Math.min(-16, p15 + dynamicRange * 0.28));
        suggestedThresholdDb = Number(Math.min(p50 - 1.5, suggested).toFixed(1));

        // 2. Beat / onset detection directly from the same PCM buffer
        const hop = Math.round(sr * 0.02); // 20 ms
        const winCount = Math.floor(samples.length / hop);
        const energy = new Float32Array(winCount);
        for (let w = 0; w < winCount; w++) {
          let sum = 0;
          const base = w * hop;
          for (let j = 0; j < hop; j++) {
            const v = samples[base + j];
            sum += v * v;
          }
          energy[w] = Math.sqrt(sum / hop);
        }
        const radius = 16;
        let lastBeat = -beatMinInterval;
        for (let w = 1; w < winCount - 1; w++) {
          const flux = Math.max(0, energy[w] - energy[w - 1]);
          let localSum = 0;
          let cnt = 0;
          for (let k = Math.max(0, w - radius); k < Math.min(winCount, w + radius); k++) {
            localSum += Math.max(0, energy[k] - (k > 0 ? energy[k - 1] : 0));
            cnt++;
          }
          const localMean = cnt > 0 ? localSum / cnt : 0;
          const thresh = Math.max(0.015, localMean * (2.6 / beatSensitivity));
          const t = w * 0.02;
          if (flux > thresh && flux >= Math.max(0, energy[w + 1] - energy[w]) && t - lastBeat >= beatMinInterval && t < totalDur - 0.1) {
            beats.push(Number(t.toFixed(3)));
            lastBeat = t;
          }
        }
        if (beats.length >= 3) {
          const diffs: number[] = [];
          for (let i = 1; i < beats.length; i++) {
            const d = beats[i] - beats[i - 1];
            if (d >= 0.25 && d <= 2.0) diffs.push(d);
          }
          if (diffs.length > 0) {
            diffs.sort((a, b) => a - b);
            bpm = Math.round(60 / diffs[Math.floor(diffs.length / 2)]);
          }
        }
      };

      const scenes: number[] = [];
      const sceneTask = async () => {
        if (!includeScenes || probe.width <= 0 || probe.height <= 0) return;
        const ff = await runProcess(
          'ffmpeg',
          [
            '-hide_banner',
            '-i',
            sourcePath,
            '-an',
            '-vf',
            `select='gt(scene,${sceneThreshold.toFixed(2)})',showinfo`,
            '-f',
            'null',
            '-',
          ],
          180000
        );
        for (const line of ff.stderr.split(/\r?\n/)) {
          const m = line.match(/pts_time:\s*([0-9.]+)/);
          if (!m) continue;
          const t = Number(m[1]);
          if (!Number.isFinite(t) || t <= sceneMinGap || t >= totalDur - 0.25) continue;
          if (scenes.length === 0 || t - scenes[scenes.length - 1] >= sceneMinGap) {
            scenes.push(Number(t.toFixed(3)));
          }
        }
      };

      await Promise.all([audioTask(), sceneTask()]);

      res.json({
        duration: totalDur,
        hasAudio: probe.hasAudio,
        bins,
        binsDb,
        noiseFloorDb,
        peakDb,
        suggestedThresholdDb,
        beats,
        bpm,
        scenes,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Auto-Cut-Analyse fehlgeschlagen.' });
    }
  });

  // ---- .cube 3D LUT Library ----
  app.get('/api/luts', (_req: Request, res: Response) => {
    try {
      const files = fs.readdirSync(LUTS_DIR).filter((f) => f.toLowerCase().endsWith('.cube') && SAFE_FILE_RE.test(f));
      const luts: LutRef[] = files.map((f) => ({
        id: `lut_${f.replace(/[^a-z0-9]/gi, '_')}`,
        name: f.replace(/^[a-f0-9]+_/, '').replace(/\.cube$/i, '').replace(/_/g, ' '),
        serverFile: f,
        intensity: 1,
      }));
      res.json({ luts });
    } catch {
      res.json({ luts: [] });
    }
  });

  app.post('/api/luts/upload', (req: Request, res: Response) => {
    try {
      const { filename, content } = (req.body ?? {}) as { filename?: string; content?: string };
      if (!content || typeof content !== 'string') {
        res.status(400).json({ error: 'Leere .cube LUT-Datei.' });
        return;
      }
      const parsed = parseCubeHeader(content);
      if (!parsed) {
        res.status(400).json({ error: 'Ungültige .cube Datei (LUT_3D_SIZE oder Farbdaten fehlen).' });
        return;
      }
      const safeName = sanitizeLutName(filename || `${parsed.title || 'look'}.cube`);
      const serverFile = `${crypto.randomBytes(4).toString('hex')}_${safeName}`;
      const target = resolveInside(LUTS_DIR, serverFile);
      if (!target) {
        res.status(400).json({ error: 'Ungültiger LUT-Dateiname.' });
        return;
      }
      fs.writeFileSync(target, content, 'utf8');
      const lut: LutRef = {
        id: `lut_${crypto.randomBytes(5).toString('hex')}`,
        name: parsed.title || safeName.replace(/\.cube$/i, '').replace(/_/g, ' '),
        serverFile,
        intensity: 1,
        size: parsed.size,
      };
      res.status(201).json({ lut });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'LUT-Upload fehlgeschlagen.' });
    }
  });

  app.get('/api/luts/:filename', (req: Request, res: Response) => {
    const { filename } = req.params;
    if (!SAFE_FILE_RE.test(filename) || !filename.toLowerCase().endsWith('.cube')) {
      res.status(400).end();
      return;
    }
    const target = resolveInside(LUTS_DIR, filename);
    if (!target || !fs.existsSync(target)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    fs.createReadStream(target).pipe(res);
  });

  app.delete('/api/luts/:filename', (req: Request, res: Response) => {
    const { filename } = req.params;
    if (!SAFE_FILE_RE.test(filename) || !filename.toLowerCase().endsWith('.cube')) {
      res.status(400).json({ error: 'Ungültiger Dateiname.' });
      return;
    }
    const target = resolveInside(LUTS_DIR, filename);
    if (target && fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
    res.json({ ok: true });
  });
}
