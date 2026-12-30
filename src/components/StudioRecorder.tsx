import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { formatTimecode } from '../catalog';
import { uploadFileInChunks } from '../utils/upload';
import type { MediaAsset } from '../types';

interface StudioRecorderProps {
  playheadSec: number;
  onRecorded: (asset: MediaAsset, insertAtSec: number) => void;
  onClose: () => void;
}

type RecorderQualityId = 'voice' | 'standard' | 'high' | 'studio';

interface RecorderQualityPreset {
  id: RecorderQualityId;
  label: string;
  desc: string;
  bitrate: number;
  sampleRate: number;
  voiceProcessing: boolean;
}

interface RecorderDeviceItem {
  id: string;
  label: string;
}

const QUALITY_PRESETS: RecorderQualityPreset[] = [
  {
    id: 'voice',
    label: 'Sprache (64 kbps · 24 kHz)',
    desc: 'Kleine Datei mit Sprachoptimierung',
    bitrate: 64_000,
    sampleRate: 24_000,
    voiceProcessing: true,
  },
  {
    id: 'standard',
    label: 'Standard (128 kbps · 44,1 kHz)',
    desc: 'Ausgewogene Qualität (Standard)',
    bitrate: 128_000,
    sampleRate: 44_100,
    voiceProcessing: true,
  },
  {
    id: 'high',
    label: 'Hoch (192 kbps · 48 kHz)',
    desc: 'Klarer Klang ohne Sprachfilter',
    bitrate: 192_000,
    sampleRate: 48_000,
    voiceProcessing: false,
  },
  {
    id: 'studio',
    label: 'Studio (320 kbps · 48 kHz)',
    desc: 'Maximale Bitrate für Profi-Mikrofone',
    bitrate: 320_000,
    sampleRate: 48_000,
    voiceProcessing: false,
  },
];

const RECORDER_PREFS_KEY = 'quickcut.recorderPrefs.v1';

interface RecorderPrefs {
  deviceId: string;
  qualityId: RecorderQualityId;
  inputGain: number; // 0..200 (%)
}

function loadRecorderPrefs(): RecorderPrefs {
  try {
    const raw = window.localStorage.getItem(RECORDER_PREFS_KEY);
    if (!raw) return { deviceId: '', qualityId: 'standard', inputGain: 100 };
    const parsed = JSON.parse(raw) as Partial<RecorderPrefs>;
    const validQuality = QUALITY_PRESETS.some((q) => q.id === parsed.qualityId)
      ? (parsed.qualityId as RecorderQualityId)
      : 'standard';
    const gain =
      typeof parsed.inputGain === 'number' && Number.isFinite(parsed.inputGain)
        ? Math.max(0, Math.min(200, Math.round(parsed.inputGain)))
        : 100;
    return {
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : '',
      qualityId: validQuality,
      inputGain: gain,
    };
  } catch {
    return { deviceId: '', qualityId: 'standard', inputGain: 100 };
  }
}

function saveRecorderPrefs(prefs: RecorderPrefs): void {
  try {
    window.localStorage.setItem(RECORDER_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export const StudioRecorder: React.FC<StudioRecorderProps> = ({
  playheadSec,
  onRecorded,
  onClose,
}) => {
  const initialPrefs = useRef<RecorderPrefs>(loadRecorderPrefs()).current;

  const [mode, setMode] = useState<'detecting' | 'native' | 'browser'>('detecting');
  const [nativePauseSupported, setNativePauseSupported] = useState(true);
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'uploading' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploadPct, setUploadPct] = useState(0);
  const [insertAt] = useState(playheadSec);

  const [devices, setDevices] = useState<RecorderDeviceItem[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(initialPrefs.deviceId);
  const [qualityId, setQualityId] = useState<RecorderQualityId>(initialPrefs.qualityId);
  const [inputGain, setInputGain] = useState<number>(initialPrefs.inputGain);
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [meterLevel, setMeterLevel] = useState(0); // 0..100
  const [isClipping, setIsClipping] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startWallRef = useRef<number>(0);
  const accumulatedRef = useRef<number>(0);
  const clipHoldUntilRef = useRef<number>(0);

  // Native FFmpeg session refs
  const nativeSessionRef = useRef<string | null>(null);
  const nativeSseRef = useRef<EventSource | null>(null);

  const activePreset = QUALITY_PRESETS.find((q) => q.id === qualityId) ?? QUALITY_PRESETS[1];

  useEffect(() => {
    saveRecorderPrefs({
      deviceId: selectedDeviceId,
      qualityId,
      inputGain,
    });
  }, [selectedDeviceId, qualityId, inputGain]);

  // Apply input gain changes immediately to active browser recording or test stream
  useEffect(() => {
    const node = gainNodeRef.current;
    const ctx = audioCtxRef.current;
    if (node && ctx) {
      node.gain.setTargetAtTime(inputGain / 100, ctx.currentTime, 0.015);
    }
  }, [inputGain]);

  const drawNativeWaveform = useCallback((samples: number[], clipping: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.strokeStyle = clipping
      ? '#f43f5e'
      : getComputedStyle(document.documentElement).getPropertyValue('--qc-accent').trim() || '#f43f5e';
    ctx.beginPath();
    const len = Math.max(1, samples.length - 1);
    for (let i = 0; i < samples.length; i++) {
      const x = (i / len) * w;
      const y = h / 2 - samples[i] * (h / 2) * 0.92;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }, []);

  const refreshBrowserDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          id: d.deviceId,
          label: d.label || `Mikrofon ${idx + 1}`,
        }));
      setDevices(inputs);
      setSelectedDeviceId((prev) => {
        if (!prev) return '';
        return inputs.some((d) => d.id === prev) ? prev : '';
      });
    } catch {
      // ignore
    }
  }, []);

  const refreshDevices = useCallback(async (forceMode?: 'native' | 'browser') => {
    const checkNative = forceMode !== 'browser';
    if (checkNative) {
      try {
        const res = await fetch('/api/recorder/devices');
        if (res.ok) {
          const data = (await res.json()) as {
            supported?: boolean;
            pauseSupported?: boolean;
            devices?: RecorderDeviceItem[];
          };
          if (data.supported && Array.isArray(data.devices) && data.devices.length > 0) {
            setMode('native');
            setNativePauseSupported(Boolean(data.pauseSupported));
            setDevices(data.devices);
            setSelectedDeviceId((prev) => {
              if (!prev) return '';
              return data.devices!.some((d) => d.id === prev) ? prev : '';
            });
            return;
          }
        }
      } catch {
        // fall through to browser mode
      }
    }
    setMode('browser');
    await refreshBrowserDevices();
  }, [refreshBrowserDevices]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  useEffect(() => {
    if (mode !== 'browser') return;
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const onChange = () => void refreshBrowserDevices();
    md.addEventListener('devicechange', onChange);
    return () => md.removeEventListener('devicechange', onChange);
  }, [mode, refreshBrowserDevices]);

  const stopNativeSse = useCallback(() => {
    if (nativeSseRef.current) {
      nativeSseRef.current.close();
      nativeSseRef.current = null;
    }
  }, []);

  const cancelNativeSession = useCallback(async () => {
    stopNativeSse();
    const sid = nativeSessionRef.current;
    nativeSessionRef.current = null;
    if (sid) {
      try {
        await fetch('/api/recorder/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sid }),
        });
      } catch {
        // ignore
      }
    }
    setMeterLevel(0);
    setIsClipping(false);
    setIsTestingMic(false);
  }, [stopNativeSse]);

  const stopBrowserGraph = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    gainNodeRef.current = null;
    analyserRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMeterLevel(0);
    setIsClipping(false);
    setIsTestingMic(false);
  }, []);

  const cleanup = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    stopBrowserGraph();
    void cancelNativeSession();
  }, [cancelNativeSession, stopBrowserGraph]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const startNativeSession = useCallback(
    async (testOnly: boolean) => {
      await cancelNativeSession();
      const res = await fetch('/api/recorder/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId: selectedDeviceId || undefined,
          qualityId,
          gainPct: inputGain,
          testOnly,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sessionId?: string;
        pauseSupported?: boolean;
        error?: string;
      };
      if (!res.ok || !data.sessionId) {
        throw new Error(data.error || 'System-Aufnahme konnte nicht gestartet werden.');
      }

      const sid = data.sessionId;
      nativeSessionRef.current = sid;
      if (typeof data.pauseSupported === 'boolean') {
        setNativePauseSupported(data.pauseSupported);
      }

      const sse = new EventSource(`/api/recorder/stream/${encodeURIComponent(sid)}`);
      nativeSseRef.current = sse;
      sse.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type?: string;
            level?: number;
            clipping?: boolean;
            waveform?: number[];
            elapsedSec?: number;
            error?: string;
          };
          if (msg.type === 'meter') {
            if (typeof msg.level === 'number') setMeterLevel(msg.level);
            setIsClipping(Boolean(msg.clipping));
            if (Array.isArray(msg.waveform) && msg.waveform.length > 0) {
              drawNativeWaveform(msg.waveform, Boolean(msg.clipping));
            }
            if (!testOnly && typeof msg.elapsedSec === 'number') {
              setElapsedSec(msg.elapsedSec);
            }
          } else if (msg.type === 'error' && msg.error) {
            setErrorMsg(msg.error);
          }
        } catch {
          // ignore malformed event
        }
      };
    },
    [cancelNativeSession, drawNativeWaveform, inputGain, qualityId, selectedDeviceId]
  );

  const drawBrowserWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = new Uint8Array(analyser.fftSize);
    let lastMeterUpdate = 0;

    const loop = () => {
      analyser.getByteTimeDomainData(data);
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();

      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < data.length; i++) {
        const centered = (data[i] - 128) / 128;
        const abs = Math.abs(centered);
        if (abs > peak) peak = abs;
        sumSq += centered * centered;
      }

      const now = performance.now();
      if (now - lastMeterUpdate > 45) {
        const rms = Math.sqrt(sumSq / data.length);
        const pct = Math.min(100, Math.round(Math.max(peak * 100, rms * 165)));
        setMeterLevel(pct);
        if (peak >= 0.96) {
          clipHoldUntilRef.current = now + 900;
        }
        setIsClipping(now < clipHoldUntilRef.current);
        lastMeterUpdate = now;
      }

      ctx.lineWidth = 2;
      ctx.strokeStyle =
        peak >= 0.96
          ? '#f43f5e'
          : getComputedStyle(document.documentElement).getPropertyValue('--qc-accent').trim() || '#f43f5e';
      ctx.beginPath();
      const slice = w / data.length;
      for (let i = 0; i < data.length; i++) {
        const v = data[i] / 128;
        const y = (v * h) / 2;
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(i * slice, y);
      }
      ctx.stroke();
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, []);

  const openBrowserMicGraph = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Dein Browser unterstützt keine direkte Mikrofon-Aufnahme.');
    }

    const audioConstraints: MediaTrackConstraints = {
      sampleRate: { ideal: activePreset.sampleRate },
      echoCancellation: activePreset.voiceProcessing,
      noiseSuppression: activePreset.voiceProcessing,
      autoGainControl: activePreset.voiceProcessing,
    };
    if (selectedDeviceId) {
      audioConstraints.deviceId = { exact: selectedDeviceId };
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    } catch (err) {
      if (selectedDeviceId && err instanceof Error && (err.name === 'OverconstrainedError' || err.name === 'NotFoundError')) {
        const fallbackConstraints: MediaTrackConstraints = {
          sampleRate: { ideal: activePreset.sampleRate },
          echoCancellation: activePreset.voiceProcessing,
          noiseSuppression: activePreset.voiceProcessing,
          autoGainControl: activePreset.voiceProcessing,
        };
        stream = await navigator.mediaDevices.getUserMedia({ audio: fallbackConstraints });
        setSelectedDeviceId('');
      } else {
        throw err;
      }
    }

    streamRef.current = stream;
    void refreshBrowserDevices();

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const audioCtx = new AudioCtx();
    audioCtxRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const gainNode = audioCtx.createGain();
    gainNode.gain.value = inputGain / 100;
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    const dest = audioCtx.createMediaStreamDestination();

    source.connect(gainNode);
    gainNode.connect(analyser);
    gainNode.connect(dest);

    gainNodeRef.current = gainNode;
    analyserRef.current = analyser;
    drawBrowserWaveform();

    return { recordStream: dest.stream };
  }, [activePreset, drawBrowserWaveform, inputGain, refreshBrowserDevices, selectedDeviceId]);

  const toggleMicTest = async () => {
    if (status === 'recording' || status === 'paused' || status === 'uploading' || mode === 'detecting') return;
    setErrorMsg('');
    if (isTestingMic) {
      if (mode === 'native') await cancelNativeSession();
      else stopBrowserGraph();
      return;
    }
    try {
      if (mode === 'native') {
        await startNativeSession(true);
      } else {
        await openBrowserMicGraph();
      }
      setIsTestingMic(true);
    } catch (err) {
      if (mode === 'native') await cancelNativeSession();
      else stopBrowserGraph();
      setStatus('error');
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Mikrofon-Zugriff verweigert. Bitte erlaube den Zugriff im Browser.'
          : err instanceof Error
            ? err.message
            : 'Mikrofon konnte nicht geöffnet werden.'
      );
    }
  };

  // Restart live mic test when switching device, quality (or gain in native mode)
  useEffect(() => {
    if (!isTestingMic || status === 'recording' || status === 'paused') return;
    let cancelled = false;
    if (mode === 'native') {
      const t = window.setTimeout(() => {
        if (cancelled) return;
        startNativeSession(true)
          .then(() => {
            if (!cancelled) setIsTestingMic(true);
          })
          .catch(() => {
            if (!cancelled) setIsTestingMic(false);
          });
      }, 180);
      return () => {
        cancelled = true;
        window.clearTimeout(t);
      };
    }
    stopBrowserGraph();
    openBrowserMicGraph()
      .then(() => {
        if (!cancelled) setIsTestingMic(true);
      })
      .catch(() => {
        if (!cancelled) setIsTestingMic(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDeviceId, qualityId, mode === 'native' ? inputGain : 0]);

  const uploadRecording = useCallback(
    async (blob: Blob, durationHint: number) => {
      setStatus('uploading');
      setUploadPct(0);
      try {
        const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm';
        const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '-');
        const fileName = `Aufnahme_${stamp}.${ext}`;
        const file = new File([blob], fileName, { type: blob.type || 'audio/webm' });

        const asset = await uploadFileInChunks(file, (p) => setUploadPct(p.pct));
        const normalized: MediaAsset = {
          ...asset,
          type: 'audio',
          hasAudio: true,
          duration: asset.duration > 0.2 ? asset.duration : Math.max(0.5, durationHint),
        };
        onRecorded(normalized, insertAt);
        onClose();
      } catch (err) {
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'Upload der Aufnahme fehlgeschlagen.');
      }
    },
    [insertAt, onClose, onRecorded]
  );

  const startRecording = async () => {
    setErrorMsg('');
    setElapsedSec(0);

    if (mode === 'native') {
      try {
        setIsTestingMic(false);
        await startNativeSession(false);
        setStatus('recording');
      } catch (err) {
        await cancelNativeSession();
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'Mikrofon konnte nicht gestartet werden.');
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatus('error');
      setErrorMsg('Dein Browser unterstützt keine direkte Mikrofon-Aufnahme.');
      return;
    }

    try {
      stopBrowserGraph();
      const { recordStream } = await openBrowserMicGraph();

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

      const recOptions: MediaRecorderOptions = {
        audioBitsPerSecond: activePreset.bitrate,
      };
      if (chosenMime) recOptions.mimeType = chosenMime;

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(recordStream, recOptions);
      } catch {
        recorder = chosenMime ? new MediaRecorder(recordStream, { mimeType: chosenMime }) : new MediaRecorder(recordStream);
      }

      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalSec = accumulatedRef.current + (Date.now() - startWallRef.current) / 1000;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stopBrowserGraph();
        if (blob.size < 100) {
          setStatus('error');
          setErrorMsg('Aufnahme ist leer. Bitte Mikrofon & Eingangspegel prüfen.');
          return;
        }
        void uploadRecording(blob, Math.max(0.5, finalSec));
      };

      accumulatedRef.current = 0;
      startWallRef.current = Date.now();
      recorder.start(250);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          setElapsedSec(accumulatedRef.current + (Date.now() - startWallRef.current) / 1000);
        }
      }, 100);
    } catch (err) {
      stopBrowserGraph();
      setStatus('error');
      setErrorMsg(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Mikrofon-Zugriff verweigert. Bitte erlaube den Zugriff im Browser.'
          : err instanceof Error
            ? err.message
            : 'Mikrofon konnte nicht gestartet werden.'
      );
    }
  };

  const togglePause = async () => {
    if (mode === 'native') {
      const sid = nativeSessionRef.current;
      if (!sid) return;
      try {
        const res = await fetch('/api/recorder/pause', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sid }),
        });
        const data = (await res.json().catch(() => ({}))) as { paused?: boolean; error?: string };
        if (!res.ok) {
          setErrorMsg(data.error || 'Pause fehlgeschlagen.');
          return;
        }
        setStatus(data.paused ? 'paused' : 'recording');
      } catch {
        setErrorMsg('Pause fehlgeschlagen.');
      }
      return;
    }

    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      accumulatedRef.current += (Date.now() - startWallRef.current) / 1000;
      rec.pause();
      setStatus('paused');
    } else if (rec.state === 'paused') {
      startWallRef.current = Date.now();
      rec.resume();
      setStatus('recording');
    }
  };

  const stopAndInsert = async () => {
    if (mode === 'native') {
      const sid = nativeSessionRef.current;
      if (!sid) return;
      stopNativeSse();
      setStatus('uploading');
      setUploadPct(60);
      try {
        const res = await fetch('/api/recorder/stop', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: sid }),
        });
        nativeSessionRef.current = null;
        const data = (await res.json().catch(() => ({}))) as { asset?: MediaAsset; error?: string };
        if (!res.ok || !data.asset) {
          throw new Error(data.error || 'Aufnahme konnte nicht gespeichert werden.');
        }
        setUploadPct(100);
        onRecorded(data.asset, insertAt);
        onClose();
      } catch (err) {
        setStatus('error');
        setErrorMsg(err instanceof Error ? err.message : 'Speichern der Aufnahme fehlgeschlagen.');
      }
      return;
    }

    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleClose = () => {
    cleanup();
    onClose();
  };

  const settingsLocked = status === 'recording' || status === 'paused' || status === 'uploading' || mode === 'detecting';
  const gainLocked = mode === 'native' && (status === 'recording' || status === 'paused' || status === 'uploading');

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="studio-surface w-full max-w-md overflow-hidden rounded-2xl border border-[var(--qc-border)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--qc-border)] px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--qc-accent-soft)] text-[var(--qc-accent)]">
              <Mic className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-100">Audio-Aufnahme</h3>
              <p className="text-[11px] text-zinc-400">
                Einfügen bei <span className="font-mono tabular-nums text-zinc-200">{formatTimecode(insertAt)}</span>
                {mode === 'native' && ' · System-Direktaufnahme'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 cursor-pointer"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3.5 p-4">
          {/* Waveform + Live Level Meter */}
          <div className="studio-well relative overflow-hidden rounded-xl p-2">
            <canvas ref={canvasRef} width={380} height={80} className="block h-[80px] w-full" />
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={`h-full rounded-full transition-[width] duration-75 ${
                  isClipping || meterLevel >= 92
                    ? 'bg-rose-500'
                    : meterLevel >= 72
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${meterLevel}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between px-1 text-[11px]">
              <span className="flex items-center gap-1.5 text-zinc-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    status === 'recording'
                      ? 'animate-pulse bg-rose-500'
                      : status === 'paused'
                        ? 'bg-amber-400'
                        : isTestingMic
                          ? 'animate-pulse bg-emerald-400'
                          : 'bg-zinc-600'
                  }`}
                />
                {mode === 'detecting'
                  ? 'Suche Mikrofone…'
                  : status === 'recording'
                    ? 'Aufnahme läuft…'
                    : status === 'paused'
                      ? 'Pausiert'
                      : status === 'uploading'
                        ? mode === 'native'
                          ? 'Finalisiere Aufnahme…'
                          : `Speichere Aufnahme (${Math.round(uploadPct)}%)…`
                        : isTestingMic
                          ? 'Pegel-Test aktiv'
                          : 'Bereit für Mikrofon-Aufnahme'}
              </span>
              <span className="flex items-center gap-2">
                {isClipping && (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-300">
                    Übersteuert
                  </span>
                )}
                <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                  {formatTimecode(elapsedSec)}
                </span>
              </span>
            </div>
          </div>

          {/* Microphone, Quality & Input Gain Settings */}
          <div className="studio-well space-y-2.5 rounded-xl p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
                Aufnahme-Einstellungen
              </span>
              {mode !== 'detecting' && status !== 'recording' && status !== 'paused' && status !== 'uploading' && (
                <button
                  type="button"
                  onClick={() => void toggleMicTest()}
                  className={`studio-btn rounded-lg px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                    isTestingMic ? 'text-emerald-300' : 'text-zinc-300'
                  }`}
                >
                  {isTestingMic ? 'Test stoppen' : 'Pegel testen'}
                </button>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-[10.5px] font-medium text-zinc-400">Mikrofon</label>
              <div className="flex items-center gap-1.5">
                <select
                  value={selectedDeviceId}
                  disabled={settingsLocked}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  className="studio-btn min-w-0 flex-1 rounded-lg px-2.5 py-1.5 text-[11px] outline-none disabled:opacity-50 cursor-pointer"
                >
                  <option value="" className="bg-[var(--qc-popover-bg)]">
                    System-Standardmikrofon
                  </option>
                  {devices.map((d, idx) => (
                    <option
                      key={d.id || `mic-${idx}`}
                      value={d.id}
                      className="bg-[var(--qc-popover-bg)]"
                    >
                      {d.label || `Mikrofon ${idx + 1}`}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={settingsLocked}
                  onClick={() => void refreshDevices()}
                  className="studio-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 disabled:opacity-40 cursor-pointer"
                  title="Mikrofonliste aktualisieren"
                  aria-label="Mikrofonliste aktualisieren"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[10.5px] font-medium text-zinc-400">Qualität</label>
              <select
                value={qualityId}
                disabled={settingsLocked}
                onChange={(e) => setQualityId(e.target.value as RecorderQualityId)}
                className="studio-btn w-full rounded-lg px-2.5 py-1.5 text-[11px] outline-none disabled:opacity-50 cursor-pointer"
              >
                {QUALITY_PRESETS.map((q) => (
                  <option key={q.id} value={q.id} className="bg-[var(--qc-popover-bg)]">
                    {q.label}
                  </option>
                ))}
              </select>
              <p className="text-[10px] text-zinc-500">
                {activePreset.desc}
                {mode === 'native' && ' · Ohne Browser-Mikrofonfreigabe'}
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <label className="flex items-center gap-1 font-medium text-zinc-400">
                  <Volume2 className="h-3 w-3" />
                  Input-Lautstärke
                </label>
                <span className="flex items-center gap-2">
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      inputGain > 140 ? 'text-amber-300' : 'text-zinc-200'
                    }`}
                  >
                    {inputGain}%
                  </span>
                  {inputGain !== 100 && !gainLocked && (
                    <button
                      type="button"
                      onClick={() => setInputGain(100)}
                      className="text-[10px] text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    >
                      100%
                    </button>
                  )}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                disabled={gainLocked}
                value={inputGain}
                onChange={(e) => setInputGain(Number(e.target.value))}
                className="qc-slider w-full accent-[var(--qc-accent)] disabled:opacity-50 cursor-pointer"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-center gap-2.5 pt-0.5">
            {status === 'idle' || status === 'error' ? (
              <button
                type="button"
                disabled={mode === 'detecting'}
                onClick={() => void startRecording()}
                className="flex items-center gap-2 rounded-xl bg-[var(--qc-accent)] px-5 py-2.5 text-xs font-bold text-white shadow-lg transition hover:brightness-110 disabled:opacity-50 cursor-pointer"
              >
                {mode === 'detecting' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
                Aufnahme starten
              </button>
            ) : status === 'uploading' ? (
              <div className="flex items-center gap-2 text-xs text-zinc-300">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--qc-accent)]" />
                <Upload className="h-4 w-4 text-zinc-400" />
                <span>Wird auf die Spur gelegt…</span>
              </div>
            ) : (
              <>
                {(mode === 'browser' || nativePauseSupported) && (
                  <button
                    type="button"
                    onClick={() => void togglePause()}
                    className="studio-btn flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-zinc-100 cursor-pointer"
                  >
                    {status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                    {status === 'paused' ? 'Weiter' : 'Pause'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void stopAndInsert()}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-500 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stopp &amp; einfügen
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
