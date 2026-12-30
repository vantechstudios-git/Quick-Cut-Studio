import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import type { MediaAsset } from '../src/types';
import { MEDIA_DIR, probeMedia, resolveInside, runProcess } from './ffmpegUtils';

export type RecorderBackend = 'pulse' | 'alsa' | 'dshow' | 'avfoundation';
export type RecorderQualityId = 'voice' | 'standard' | 'high' | 'studio';

interface RecorderDevice {
  id: string;
  label: string;
  isDefault?: boolean;
}

interface QualitySpec {
  bitrate: string;
  sampleRate: number;
  ext: 'm4a' | 'wav';
  codecArgs: string[];
}

const QUALITY_MAP: Record<RecorderQualityId, QualitySpec> = {
  voice: {
    bitrate: '64k',
    sampleRate: 24000,
    ext: 'm4a',
    codecArgs: ['-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-ar', '24000', '-movflags', '+faststart'],
  },
  standard: {
    bitrate: '128k',
    sampleRate: 44100,
    ext: 'm4a',
    codecArgs: ['-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '44100', '-movflags', '+faststart'],
  },
  high: {
    bitrate: '192k',
    sampleRate: 48000,
    ext: 'm4a',
    codecArgs: ['-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart'],
  },
  studio: {
    bitrate: '320k',
    sampleRate: 48000,
    ext: 'm4a',
    codecArgs: ['-c:a', 'aac', '-b:a', '320k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart'],
  },
};

interface RecorderSession {
  id: string;
  backend: RecorderBackend;
  testOnly: boolean;
  proc: ChildProcess;
  outputFile: string | null;
  outputPath: string | null;
  displayName: string;
  startedAt: number;
  pausedAt: number | null;
  pausedTotalMs: number;
  isStopping: boolean;
  isCancelled: boolean;
  closed: Promise<void>;
  sseClients: Set<Response>;
  lastError: string;
}

const activeSessions = new Map<string, RecorderSession>();

function broadcastSse(session: RecorderSession, payload: Record<string, unknown>): void {
  const chunk = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of Array.from(session.sseClients)) {
    try {
      res.write(chunk);
    } catch {
      session.sseClients.delete(res);
    }
  }
}

async function detectLinuxPulseDevices(): Promise<RecorderDevice[] | null> {
  const shortRes = await runProcess('pactl', ['list', 'sources', 'short'], 4000);
  if (shortRes.code !== 0) return null;

  const defaultRes = await runProcess('pactl', ['get-default-source'], 3000);
  const defaultName = defaultRes.code === 0 ? defaultRes.stdout.trim() : '';

  const descMap = new Map<string, string>();
  const fullRes = await runProcess('pactl', ['list', 'sources'], 5000);
  if (fullRes.code === 0) {
    let curName = '';
    for (const line of fullRes.stdout.split('\n')) {
      const nameMatch = line.match(/^\s*Name:\s*(.+)$/);
      if (nameMatch) {
        curName = nameMatch[1].trim();
        continue;
      }
      const descMatch = line.match(/^\s*Description:\s*(.+)$/);
      if (descMatch && curName) {
        descMap.set(curName, descMatch[1].trim());
      }
    }
  }

  const devices: RecorderDevice[] = [];
  for (const line of shortRes.stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/\s+/);
    const name = cols[1];
    if (!name || name.endsWith('.monitor')) continue;
    devices.push({
      id: name,
      label: descMap.get(name) || name,
      isDefault: Boolean(defaultName && name === defaultName),
    });
  }

  return devices.length > 0 ? devices : null;
}

async function detectLinuxAlsaDevices(): Promise<RecorderDevice[] | null> {
  const res = await runProcess('arecord', ['-l'], 4000);
  if (res.code !== 0) return null;

  const devices: RecorderDevice[] = [];
  for (const line of res.stdout.split('\n')) {
    const m = line.match(/^card\s+(\d+):\s*[^\[]+\[([^\]]+)\],\s*device\s+(\d+):\s*[^\[]+\[([^\]]+)\]/i);
    if (!m) continue;
    const cardIdx = m[1];
    const cardName = m[2].trim();
    const devIdx = m[3];
    const devName = m[4].trim();
    devices.push({
      id: `plughw:${cardIdx},${devIdx}`,
      label: `${cardName} – ${devName}`,
      isDefault: devices.length === 0,
    });
  }
  return devices.length > 0 ? devices : null;
}

async function detectWindowsDshowDevices(): Promise<RecorderDevice[] | null> {
  const res = await runProcess('ffmpeg', ['-hide_banner', '-list_devices', 'true', '-f', 'dshow', '-i', 'dummy'], 5000);
  const text = `${res.stdout}\n${res.stderr}`;
  const devices: RecorderDevice[] = [];
  let inAudioSection = false;
  for (const line of text.split('\n')) {
    if (/DirectShow audio devices/i.test(line)) {
      inAudioSection = true;
      continue;
    }
    if (/DirectShow video devices/i.test(line)) {
      inAudioSection = false;
      continue;
    }
    const isTaggedAudio = /\(audio\)\s*$/i.test(line.trim());
    if (!inAudioSection && !isTaggedAudio) continue;
    const m = line.match(/"([^"]+)"/);
    if (m && m[1] && !/Alternative name/i.test(line)) {
      const name = m[1].trim();
      if (!devices.some((d) => d.id === name)) {
        devices.push({
          id: name,
          label: name,
          isDefault: devices.length === 0,
        });
      }
    }
  }
  return devices.length > 0 ? devices : null;
}

async function detectMacAvfDevices(): Promise<RecorderDevice[] | null> {
  const res = await runProcess('ffmpeg', ['-hide_banner', '-f', 'avfoundation', '-list_devices', 'true', '-i', ''], 5000);
  const text = `${res.stdout}\n${res.stderr}`;
  const devices: RecorderDevice[] = [];
  let inAudio = false;
  for (const line of text.split('\n')) {
    if (/AVFoundation audio devices/i.test(line)) {
      inAudio = true;
      continue;
    }
    if (!inAudio) continue;
    const m = line.match(/\[(\d+)\]\s+(.+)$/);
    if (m) {
      const idx = m[1];
      const name = m[2].trim();
      devices.push({
        id: idx,
        label: name,
        isDefault: devices.length === 0,
      });
    }
  }
  return devices.length > 0 ? devices : null;
}

async function ffmpegSupportsInputFormat(fmt: RecorderBackend): Promise<boolean> {
  const res = await runProcess('ffmpeg', ['-hide_banner', '-devices'], 4000);
  if (res.code !== 0) return false;
  const re = new RegExp(`^\\s*D[E\\s]\\s+${fmt}\\b`, 'm');
  return re.test(`${res.stdout}\n${res.stderr}`);
}

export async function detectNativeAudioInputs(): Promise<{
  supported: boolean;
  backend: RecorderBackend | null;
  pauseSupported: boolean;
  devices: RecorderDevice[];
}> {
  const pauseSupported = process.platform !== 'win32';
  try {
    if (process.platform === 'linux') {
      if (await ffmpegSupportsInputFormat('pulse')) {
        const pulseDevs = await detectLinuxPulseDevices();
        if (pulseDevs && pulseDevs.length > 0) {
          return { supported: true, backend: 'pulse', pauseSupported, devices: pulseDevs };
        }
      }
      if (await ffmpegSupportsInputFormat('alsa')) {
        const alsaDevs = await detectLinuxAlsaDevices();
        if (alsaDevs && alsaDevs.length > 0) {
          return { supported: true, backend: 'alsa', pauseSupported, devices: alsaDevs };
        }
      }
      return { supported: false, backend: null, pauseSupported, devices: [] };
    }

    if (process.platform === 'win32') {
      if (await ffmpegSupportsInputFormat('dshow')) {
        const winDevs = await detectWindowsDshowDevices();
        if (winDevs && winDevs.length > 0) {
          return { supported: true, backend: 'dshow', pauseSupported: false, devices: winDevs };
        }
      }
      return { supported: false, backend: null, pauseSupported: false, devices: [] };
    }

    if (process.platform === 'darwin') {
      if (await ffmpegSupportsInputFormat('avfoundation')) {
        const macDevs = await detectMacAvfDevices();
        if (macDevs && macDevs.length > 0) {
          return { supported: true, backend: 'avfoundation', pauseSupported, devices: macDevs };
        }
      }
      return { supported: false, backend: null, pauseSupported, devices: [] };
    }
  } catch {
    // ignore detection errors
  }

  return { supported: false, backend: null, pauseSupported: false, devices: [] };
}

function buildInputArgs(backend: RecorderBackend, deviceId: string): string[] {
  switch (backend) {
    case 'pulse':
      return ['-f', 'pulse', '-i', deviceId || 'default'];
    case 'alsa':
      return ['-f', 'alsa', '-i', deviceId || 'default'];
    case 'dshow':
      return ['-f', 'dshow', '-i', `audio=${deviceId}`];
    case 'avfoundation':
      return ['-f', 'avfoundation', '-i', `:${deviceId || '0'}`];
  }
}

function cleanupSession(session: RecorderSession): void {
  for (const res of session.sseClients) {
    try {
      res.end();
    } catch {
      // ignore
    }
  }
  session.sseClients.clear();
  activeSessions.delete(session.id);
}

function stopChildGracefully(session: RecorderSession): Promise<void> {
  if (session.isStopping) return session.closed;
  session.isStopping = true;

  // Ensure paused POSIX process can receive 'q' and finalize container
  if (session.pausedAt !== null && process.platform !== 'win32') {
    try {
      session.proc.kill('SIGCONT');
    } catch {
      // ignore
    }
    session.pausedTotalMs += Date.now() - session.pausedAt;
    session.pausedAt = null;
  }

  try {
    session.proc.stdin?.write('q\n');
    session.proc.stdin?.end();
  } catch {
    // ignore
  }

  const fallback = setTimeout(() => {
    try {
      session.proc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }, 2500);
  fallback.unref?.();

  const hardKill = setTimeout(() => {
    try {
      session.proc.kill('SIGKILL');
    } catch {
      // ignore
    }
  }, 4500);
  hardKill.unref?.();

  return session.closed.finally(() => {
    clearTimeout(fallback);
    clearTimeout(hardKill);
  });
}

export function registerAudioRecorderRoutes(app: Express): void {
  app.get('/api/recorder/devices', async (_req: Request, res: Response) => {
    const info = await detectNativeAudioInputs();
    res.json(info);
  });

  app.post('/api/recorder/start', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as {
      deviceId?: string;
      qualityId?: RecorderQualityId;
      gainPct?: number;
      testOnly?: boolean;
    };

    const detected = await detectNativeAudioInputs();
    if (!detected.supported || !detected.backend) {
      res.status(409).json({
        error: 'Kein natives System-Mikrofon verfügbar.',
        supported: false,
      });
      return;
    }

    // Abort any stale active session before starting a fresh one
    for (const prev of Array.from(activeSessions.values())) {
      prev.isCancelled = true;
      await stopChildGracefully(prev);
      if (prev.outputPath && fs.existsSync(prev.outputPath)) {
        try {
          fs.unlinkSync(prev.outputPath);
        } catch {
          // ignore
        }
      }
      cleanupSession(prev);
    }

    const testOnly = Boolean(body.testOnly);
    const qualityId: RecorderQualityId =
      body.qualityId && body.qualityId in QUALITY_MAP ? body.qualityId : 'standard';
    const spec = QUALITY_MAP[qualityId];
    const gainPct = Math.max(0, Math.min(200, Number.isFinite(body.gainPct) ? Number(body.gainPct) : 100));
    const gainLinear = (gainPct / 100).toFixed(3);

    const requestedDevice = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
    const validDevice = requestedDevice && detected.devices.some((d) => d.id === requestedDevice)
      ? requestedDevice
      : (detected.devices.find((d) => d.isDefault) ?? detected.devices[0])?.id ?? '';

    if (detected.backend === 'dshow' && !validDevice) {
      res.status(400).json({ error: 'Kein Windows-Mikrofon gefunden.' });
      return;
    }

    const sessionId = `recs_${crypto.randomBytes(8).toString('hex')}`;
    const mediaId = `rec_${crypto.randomBytes(6).toString('hex')}`;
    const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '-');
    const displayName = `Aufnahme_${stamp}.${spec.ext}`;
    const outputFile = testOnly ? null : `${mediaId}.${spec.ext}`;
    const outputPath = outputFile ? resolveInside(MEDIA_DIR, outputFile) : null;

    if (!testOnly && !outputPath) {
      res.status(500).json({ error: 'Ungültiger Zielpfad für Aufnahme.' });
      return;
    }

    const args: string[] = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      ...buildInputArgs(detected.backend, validDevice),
    ];

    if (!testOnly && outputPath) {
      args.push('-map', '0:a:0', '-af', `volume=${gainLinear}`, ...spec.codecArgs, outputPath);
    }

    // Live PCM stream for level meter & waveform over SSE (always present, zero WebView mic needed)
    args.push(
      '-map',
      '0:a:0',
      '-af',
      `volume=${gainLinear}`,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      's16le',
      'pipe:1'
    );

    const proc = spawn('ffmpeg', args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let resolveClosed!: () => void;
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });

    const session: RecorderSession = {
      id: sessionId,
      backend: detected.backend,
      testOnly,
      proc,
      outputFile,
      outputPath,
      displayName,
      startedAt: Date.now(),
      pausedAt: null,
      pausedTotalMs: 0,
      isStopping: false,
      isCancelled: false,
      closed,
      sseClients: new Set(),
      lastError: '',
    };

    activeSessions.set(sessionId, session);

    let pcmAccum: Buffer = Buffer.alloc(0);
    const frameBytes = 1600; // 50 ms at 16 kHz mono s16le (800 samples)
    let clipHoldUntil = 0;

    proc.stdout?.on('data', (chunk: Buffer) => {
      pcmAccum = Buffer.concat([pcmAccum, chunk]);
      while (pcmAccum.length >= frameBytes) {
        const frame = pcmAccum.subarray(0, frameBytes);
        pcmAccum = pcmAccum.subarray(frameBytes);

        const sampleCount = frame.length / 2;
        let peak = 0;
        let sumSq = 0;
        const waveform: number[] = [];
        const step = Math.max(1, Math.floor(sampleCount / 48));

        for (let i = 0; i < sampleCount; i++) {
          const val = frame.readInt16LE(i * 2) / 32768;
          const abs = Math.abs(val);
          if (abs > peak) peak = abs;
          sumSq += val * val;
          if (i % step === 0 && waveform.length < 48) {
            waveform.push(Math.round(val * 100) / 100);
          }
        }

        const now = Date.now();
        if (peak >= 0.96) clipHoldUntil = now + 900;
        const rms = Math.sqrt(sumSq / sampleCount);
        const level = Math.min(100, Math.round(Math.max(peak * 100, rms * 165)));
        const elapsedMs = Math.max(
          0,
          now - session.startedAt - session.pausedTotalMs - (session.pausedAt ? now - session.pausedAt : 0)
        );

        broadcastSse(session, {
          type: 'meter',
          level,
          clipping: now < clipHoldUntil,
          waveform,
          elapsedSec: elapsedMs / 1000,
        });
      }
    });

    proc.stderr?.on('data', (chunk: Buffer) => {
      const msg = chunk.toString().trim();
      if (msg) session.lastError = msg.slice(-400);
    });

    proc.on('error', (err) => {
      session.lastError = err.message;
      broadcastSse(session, { type: 'error', error: err.message });
      resolveClosed();
    });

    proc.on('close', () => {
      broadcastSse(session, { type: 'closed' });
      resolveClosed();
    });

    res.status(201).json({
      sessionId,
      backend: detected.backend,
      pauseSupported: detected.pauseSupported,
      deviceId: validDevice,
    });
  });

  app.get('/api/recorder/stream/:sessionId', (req: Request, res: Response) => {
    const session = activeSessions.get(req.params.sessionId);
    if (!session) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'ready' })}\n\n`);

    session.sseClients.add(res);
    req.on('close', () => {
      session.sseClients.delete(res);
    });
  });

  app.post('/api/recorder/pause', (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const session = activeSessions.get(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Aufnahme nicht gefunden.' });
      return;
    }
    if (process.platform === 'win32') {
      res.status(501).json({ error: 'Pause wird unter Windows bei nativer Aufnahme nicht unterstützt.' });
      return;
    }
    if (session.pausedAt === null) {
      try {
        session.proc.kill('SIGSTOP');
        session.pausedAt = Date.now();
        res.json({ paused: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Pause fehlgeschlagen.' });
      }
    } else {
      try {
        session.proc.kill('SIGCONT');
        session.pausedTotalMs += Date.now() - session.pausedAt;
        session.pausedAt = null;
        res.json({ paused: false });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Fortsetzen fehlgeschlagen.' });
      }
    }
  });

  app.post('/api/recorder/cancel', async (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const session = activeSessions.get(sessionId);
    if (!session) {
      res.json({ ok: true });
      return;
    }
    session.isCancelled = true;
    await stopChildGracefully(session);
    if (session.outputPath && fs.existsSync(session.outputPath)) {
      try {
        fs.unlinkSync(session.outputPath);
      } catch {
        // ignore
      }
    }
    cleanupSession(session);
    res.json({ ok: true });
  });

  app.post('/api/recorder/stop', async (req: Request, res: Response) => {
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId : '';
    const session = activeSessions.get(sessionId);
    if (!session) {
      res.status(404).json({ error: 'Aufnahme nicht gefunden.' });
      return;
    }

    const fallbackDurationSec = Math.max(
      0.2,
      (Date.now() - session.startedAt - session.pausedTotalMs - (session.pausedAt ? Date.now() - session.pausedAt : 0)) / 1000
    );

    await stopChildGracefully(session);
    const { outputFile, outputPath, displayName, lastError, testOnly } = session;
    cleanupSession(session);

    if (testOnly || !outputFile || !outputPath) {
      res.json({ ok: true });
      return;
    }

    if (!fs.existsSync(outputPath)) {
      res.status(500).json({ error: lastError || 'Aufnahme konnte nicht gespeichert werden.' });
      return;
    }

    const stat = fs.statSync(outputPath);
    if (stat.size < 256) {
      try {
        fs.unlinkSync(outputPath);
      } catch {
        // ignore
      }
      res.status(400).json({ error: lastError || 'Aufnahme ist leer. Bitte Mikrofon prüfen.' });
      return;
    }

    const probe = await probeMedia(outputPath);
    const mediaId = outputFile.replace(/\.[^.]+$/, '');
    const asset: MediaAsset = {
      id: mediaId,
      name: displayName,
      type: 'audio',
      mimeType: 'audio/mp4',
      size: stat.size,
      duration: probe.duration > 0.2 ? probe.duration : fallbackDurationSec,
      width: 0,
      height: 0,
      hasAudio: true,
      url: `/api/media/${outputFile}`,
      serverFile: outputFile,
    };

    res.json({ asset });
  });
}
