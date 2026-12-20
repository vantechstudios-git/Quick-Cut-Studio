import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Pause, Play, Square, Upload, X } from 'lucide-react';
import { formatTimecode } from '../catalog';
import { uploadFileInChunks } from '../utils/upload';
import type { MediaAsset } from '../types';

interface StudioRecorderProps {
  playheadSec: number;
  onRecorded: (asset: MediaAsset, insertAtSec: number) => void;
  onClose: () => void;
}

export const StudioRecorder: React.FC<StudioRecorderProps> = ({
  playheadSec,
  onRecorded,
  onClose,
}) => {
  const [status, setStatus] = useState<'idle' | 'recording' | 'paused' | 'uploading' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploadPct, setUploadPct] = useState(0);
  const [insertAt] = useState(playheadSec);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startWallRef = useRef<number>(0);
  const accumulatedRef = useRef<number>(0);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    const analyser = analyserRef.current;
    if (!canvas || !analyser) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const data = new Uint8Array(analyser.fftSize);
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

      ctx.lineWidth = 2;
      ctx.strokeStyle =
        getComputedStyle(document.documentElement).getPropertyValue('--qc-accent').trim() || '#f43f5e';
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
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatus('error');
      setErrorMsg('Dein Browser unterstützt keine direkte Mikrofon-Aufnahme.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      analyserRef.current = analyser;
      drawWaveform();

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
      const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

      const recorder = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const finalSec = accumulatedRef.current + (Date.now() - startWallRef.current) / 1000;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        if (timerRef.current) window.clearInterval(timerRef.current);
        if (blob.size < 100) {
          setStatus('error');
          setErrorMsg('Aufnahme ist leer. Bitte Mikrofon prüfen.');
          return;
        }
        void uploadRecording(blob, Math.max(0.5, finalSec));
      };

      accumulatedRef.current = 0;
      startWallRef.current = Date.now();
      setElapsedSec(0);
      recorder.start(250);
      setStatus('recording');

      timerRef.current = window.setInterval(() => {
        if (mediaRecorderRef.current?.state === 'recording') {
          setElapsedSec(accumulatedRef.current + (Date.now() - startWallRef.current) / 1000);
        }
      }, 100);
    } catch (err) {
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

  const togglePause = () => {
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

  const stopAndInsert = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleClose = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
    }
    cleanup();
    onClose();
  };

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
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="studio-btn flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="studio-well relative overflow-hidden rounded-xl p-2">
            <canvas ref={canvasRef} width={380} height={84} className="block h-[84px] w-full" />
            <div className="mt-1 flex items-center justify-between px-1 text-[11px]">
              <span className="flex items-center gap-1.5 text-zinc-400">
                <span
                  className={`h-2 w-2 rounded-full ${
                    status === 'recording'
                      ? 'animate-pulse bg-rose-500'
                      : status === 'paused'
                        ? 'bg-amber-400'
                        : 'bg-zinc-600'
                  }`}
                />
                {status === 'recording'
                  ? 'Aufnahme läuft…'
                  : status === 'paused'
                    ? 'Pausiert'
                    : status === 'uploading'
                      ? `Speichere Aufnahme (${Math.round(uploadPct)}%)…`
                      : 'Bereit für Mikrofon-Aufnahme'}
              </span>
              <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                {formatTimecode(elapsedSec)}
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-center gap-2.5">
            {status === 'idle' || status === 'error' ? (
              <button
                type="button"
                onClick={startRecording}
                className="flex items-center gap-2 rounded-xl bg-[var(--qc-accent)] px-5 py-2.5 text-xs font-bold text-white shadow-lg transition hover:brightness-110"
              >
                <Mic className="h-4 w-4" />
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
                <button
                  type="button"
                  onClick={togglePause}
                  className="studio-btn flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-zinc-100"
                >
                  {status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                  {status === 'paused' ? 'Weiter' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={stopAndInsert}
                  className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-lg transition hover:bg-emerald-500"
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
