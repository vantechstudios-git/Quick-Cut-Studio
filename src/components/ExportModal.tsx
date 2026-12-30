import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  CheckCircle2,
  Cpu,
  Download,
  Film,
  FolderOpen,
  Gauge,
  HardDrive,
  Loader2,
  RotateCcw,
  Sliders,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { ASPECT_RATIOS, formatBytes, getProjectDuration, resolveExportDimensions } from '../catalog';
import { isDesktopApp } from '../utils/desktopWindow';
import type {
  AspectRatioId,
  EncoderAvailability,
  ExportAudioChannels,
  ExportAudioCodec,
  ExportAudioSampleRate,
  ExportCodec,
  ExportEncoder,
  ExportEncoderSpeed,
  ExportFormat,
  ExportFps,
  ExportPixelFormat,
  ExportPresetId,
  ExportQualityPreset,
  ExportRateControl,
  ExportResolution,
  ExportSettings,
  ProjectState,
  RenderJobStatus,
} from '../types';

interface DirectoryHandleLike {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<{
      write(data: Blob): Promise<void>;
      close(): Promise<void>;
    }>;
  }>;
}

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  capabilities: EncoderAvailability | null;
  defaultExportFolder?: string;
  onUpdateProject?: (patch: Partial<ProjectState>) => void;
  defaultSettings?: Partial<
    Pick<
      ExportSettings,
      'format' | 'resolution' | 'fps' | 'codec' | 'encoder' | 'qualityPreset'
    >
  >;
}

type ExportTab = 'video' | 'compression' | 'audio';

interface ExportPresetSpec {
  id: Exclude<ExportPresetId, 'custom'>;
  label: string;
  sub: string;
  patch: Partial<ExportSettings>;
}

const EXPORT_PRESETS: ExportPresetSpec[] = [
  {
    id: 'youtube-1080',
    label: 'YouTube HD',
    sub: '1080p · 30 fps · MP4',
    patch: {
      format: 'mp4',
      resolution: '1080p',
      fps: 30,
      codec: 'h264',
      qualityPreset: 'high',
      rateControl: 'crf',
      crf: 19,
      videoBitrateKbps: 12000,
      encoderSpeed: 'balanced',
      keyframeIntervalSec: 2,
      pixelFormat: 'yuv420p',
      includeAudio: true,
      audioCodec: 'aac',
      audioBitrateKbps: 192,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: true,
      fastStart: true,
    },
  },
  {
    id: 'youtube-4k',
    label: 'YouTube 4K',
    sub: '2160p · 60 fps · MP4',
    patch: {
      format: 'mp4',
      resolution: '2160p',
      fps: 60,
      codec: 'h265',
      qualityPreset: 'best',
      rateControl: 'vbr',
      crf: 18,
      videoBitrateKbps: 42000,
      encoderSpeed: 'balanced',
      keyframeIntervalSec: 2,
      pixelFormat: 'yuv420p10le',
      includeAudio: true,
      audioCodec: 'aac',
      audioBitrateKbps: 320,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: true,
      fastStart: true,
    },
  },
  {
    id: 'tiktok-reels',
    label: 'Reels / TikTok',
    sub: '1080p · 30 fps · H.264',
    patch: {
      format: 'mp4',
      resolution: '1080p',
      fps: 30,
      codec: 'h264',
      qualityPreset: 'high',
      rateControl: 'vbr',
      crf: 20,
      videoBitrateKbps: 10000,
      encoderSpeed: 'fast',
      keyframeIntervalSec: 2,
      pixelFormat: 'yuv420p',
      includeAudio: true,
      audioCodec: 'aac',
      audioBitrateKbps: 192,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: true,
      fastStart: true,
    },
  },
  {
    id: 'discord-compact',
    label: 'Kompakt / Share',
    sub: '720p · klein · H.265',
    patch: {
      format: 'mp4',
      resolution: '720p',
      fps: 30,
      codec: 'h265',
      qualityPreset: 'compact',
      rateControl: 'crf',
      crf: 28,
      videoBitrateKbps: 2800,
      encoderSpeed: 'slow',
      keyframeIntervalSec: 4,
      pixelFormat: 'yuv420p',
      includeAudio: true,
      audioCodec: 'aac',
      audioBitrateKbps: 128,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: false,
      fastStart: true,
    },
  },
  {
    id: 'archive-master',
    label: 'Master ProRes',
    sub: 'MOV · 10-Bit · PCM',
    patch: {
      format: 'mov',
      resolution: '1080p',
      fps: 30,
      codec: 'prores',
      qualityPreset: 'best',
      rateControl: 'crf',
      crf: 14,
      encoderSpeed: 'balanced',
      pixelFormat: 'yuv420p10le',
      includeAudio: true,
      audioCodec: 'pcm',
      audioBitrateKbps: 320,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: false,
      fastStart: true,
    },
  },
  {
    id: 'web-webm',
    label: 'WebM / VP9',
    sub: '1080p · Web · Opus',
    patch: {
      format: 'webm',
      resolution: '1080p',
      fps: 30,
      codec: 'vp9',
      qualityPreset: 'balanced',
      rateControl: 'crf',
      crf: 24,
      videoBitrateKbps: 6000,
      encoderSpeed: 'balanced',
      keyframeIntervalSec: 4,
      pixelFormat: 'yuv420p',
      includeAudio: true,
      audioCodec: 'opus',
      audioBitrateKbps: 160,
      audioSampleRate: 48000,
      audioChannels: 'stereo',
      normalizeAudio: false,
      fastStart: false,
    },
  },
];

const QUALITY_META: Array<{ id: ExportQualityPreset; label: string; crf: number; hint: string }> = [
  { id: 'best', label: 'Beste', crf: 17, hint: 'Nahezu verlustfrei' },
  { id: 'high', label: 'Hoch', crf: 20, hint: 'Empfohlen' },
  { id: 'balanced', label: 'Normal', crf: 23, hint: 'Gute Balance' },
  { id: 'compact', label: 'Kompakt', crf: 27, hint: 'Stark komprimiert' },
  { id: 'tiny', label: 'Minimal', crf: 31, hint: 'Kleinste Datei' },
];

function replaceExtension(filename: string, format: ExportFormat): string {
  const base = (filename || 'quick-cut-export').replace(/\.(mp4|mov|mkv|webm)$/i, '');
  return `${base || 'quick-cut-export'}.${format}`;
}

function estimateOutputBytes(durationSec: number, settings: ExportSettings): number {
  const dur = Math.max(1, durationSec);
  const resFactorMap: Record<ExportResolution, number> = {
    '480p': 0.25,
    '720p': 0.55,
    '1080p': 1.0,
    '1440p': 1.8,
    '2160p': 3.4,
    '4320p': 9.2,
    custom: 1.0,
  };
  let resFactor = resFactorMap[settings.resolution] ?? 1;
  if (settings.resolution === 'custom') {
    const px = Math.max(160, settings.customWidth || 1920) * Math.max(160, settings.customHeight || 1080);
    resFactor = Math.max(0.15, Math.min(14, px / (1920 * 1080)));
  }
  const codecEfficiencyMap: Record<ExportCodec, number> = {
    h264: 1.0,
    h265: 0.62,
    vp9: 0.6,
    av1: 0.45,
    prores: 14.5,
  };
  const fpsFactor = (settings.fps || 30) / 30;
  let videoKbps = 8000;

  if (settings.codec === 'prores') {
    videoKbps = 140000 * resFactor * Math.min(2, fpsFactor);
  } else if (settings.rateControl === 'vbr' || settings.rateControl === 'cbr') {
    videoKbps = settings.videoBitrateKbps ?? 10000;
  } else {
    const crf = settings.crf ?? 21;
    // Exponential curve matching typical x264/x265 bitrate response per 6 CRF
    const crfScale = Math.pow(2, (20 - crf) / 6);
    videoKbps =
      9500 *
      resFactor *
      (codecEfficiencyMap[settings.codec] ?? 1) *
      (0.65 + 0.35 * fpsFactor) *
      crfScale;
  }

  let audioKbps = 0;
  if (settings.includeAudio !== false) {
    if (settings.audioCodec === 'pcm') audioKbps = 1536;
    else if (settings.audioCodec === 'flac') audioKbps = 850;
    else audioKbps = settings.audioBitrateKbps ?? 192;
  }

  return Math.max(200_000, Math.round(((videoKbps + audioKbps) * 1000 * dur) / 8));
}

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  project,
  capabilities,
  defaultExportFolder,
  onUpdateProject,
  defaultSettings,
}) => {
  const initialFormat: ExportFormat =
    defaultSettings?.format ??
    (defaultSettings?.codec === 'prores'
      ? 'mov'
      : defaultSettings?.codec === 'vp9'
        ? 'webm'
        : 'mp4');

  const [tab, setTab] = useState<ExportTab>('video');
  const [settings, setSettings] = useState<ExportSettings>({
    preset: 'youtube-1080',
    format: initialFormat,
    resolution: project.resolution ?? defaultSettings?.resolution ?? '1080p',
    customWidth: project.customWidth ?? 1920,
    customHeight: project.customHeight ?? 1080,
    fps: project.fps ?? defaultSettings?.fps ?? 30,
    codec: defaultSettings?.codec ?? 'h264',
    encoder: defaultSettings?.encoder ?? 'auto',
    qualityPreset: defaultSettings?.qualityPreset ?? 'high',
    rateControl: 'crf',
    crf: 20,
    videoBitrateKbps: 12000,
    encoderSpeed: 'balanced',
    keyframeIntervalSec: 2,
    pixelFormat: 'yuv420p',
    includeAudio: true,
    audioCodec: initialFormat === 'webm' ? 'opus' : 'aac',
    audioBitrateKbps: 192,
    audioSampleRate: 48000,
    audioChannels: 'stereo',
    normalizeAudio: false,
    includeSubtitles: true,
    fastStart: true,
    rangeOnly: false,
    filename: replaceExtension(
      (project.name || 'quick-cut').replace(/[^a-zA-Z0-9_-]/g, '_'),
      initialFormat
    ),
    outputDir: defaultExportFolder ?? '',
  });

  const [job, setJob] = useState<RenderJobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [pickedFolderName, setPickedFolderName] = useState<string | null>(null);
  const [savedToPickedNote, setSavedToPickedNote] = useState<string | null>(null);
  const [savedToPickedOk, setSavedToPickedOk] = useState(false);
  const [detectedDesktopDir, setDetectedDesktopDir] = useState<string>('');
  const [pickingFolder, setPickingFolder] = useState(false);
  const isDesktop = useMemo(() => isDesktopApp(), []);
  const pickedDirHandleRef = useRef<DirectoryHandleLike | null>(null);
  const autoSavedJobIdRef = useRef<string | null>(null);
  const outputDirInputRef = useRef<HTMLInputElement | null>(null);
  const wasOpenRef = useRef(false);

  const effectiveDefaultDir = (defaultExportFolder ?? '').trim() || (isDesktop ? detectedDesktopDir : '');

  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    setError(null);
    setSavedToPickedNote(null);
    setSavedToPickedOk(false);
    const resolvedDims = resolveExportDimensions(
      project.aspectRatio,
      project.resolution ?? defaultSettings?.resolution ?? '1080p',
      project.customWidth,
      project.customHeight
    );
    const configuredDir = (defaultExportFolder ?? '').trim();
    setSettings((prev) => {
      const nextCodec = defaultSettings?.codec ?? prev.codec;
      const nextFormat = defaultSettings?.format ?? prev.format ?? 'mp4';
      const nextRes = project.resolution ?? defaultSettings?.resolution ?? prev.resolution;
      const nextFps = project.fps ?? defaultSettings?.fps ?? prev.fps;
      const nextOutDir = pickedDirHandleRef.current
        ? prev.outputDir
        : (prev.outputDir || configuredDir || (isDesktop ? detectedDesktopDir : ''));
      return {
        ...prev,
        format: nextFormat,
        resolution: nextRes,
        customWidth: project.customWidth ?? resolvedDims.width,
        customHeight: project.customHeight ?? resolvedDims.height,
        fps: nextFps,
        codec: nextCodec,
        encoder: defaultSettings?.encoder ?? prev.encoder,
        qualityPreset: defaultSettings?.qualityPreset ?? prev.qualityPreset,
        filename: replaceExtension(prev.filename, nextFormat),
        outputDir: nextOutDir,
      };
    });

    if (isDesktop && !configuredDir) {
      void (async () => {
        try {
          const resp = await fetch('/api/export/default-dir');
          if (!resp.ok) return;
          const data = (await resp.json()) as { path?: string | null };
          if (data.path) {
            setDetectedDesktopDir(data.path);
            setSettings((prev) => ({
              ...prev,
              outputDir: pickedDirHandleRef.current ? prev.outputDir : (prev.outputDir || data.path!),
            }));
          }
        } catch {
          // ignore
        }
      })();
    }
  }, [
    open,
    isDesktop,
    detectedDesktopDir,
    defaultSettings,
    defaultExportFolder,
    project.aspectRatio,
    project.resolution,
    project.customWidth,
    project.customHeight,
    project.fps,
  ]);

  useEffect(() => {
    if (!job || job.status !== 'running') return;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/render-jobs/${encodeURIComponent(job.id)}`);
        if (!res.ok) return;
        const next = (await res.json()) as RenderJobStatus;
        setJob(next);
      } catch {
        // ignore transient poll errors
      }
    }, 500);
    return () => clearInterval(timer);
  }, [job]);

  useEffect(() => {
    if (
      !job ||
      job.status !== 'completed' ||
      !job.downloadUrl ||
      !pickedDirHandleRef.current ||
      autoSavedJobIdRef.current === job.id
    ) {
      return;
    }
    autoSavedJobIdRef.current = job.id;
    const handle = pickedDirHandleRef.current;
    const targetName = replaceExtension(settings.filename, (settings.format ?? 'mp4') as ExportFormat);
    void (async () => {
      try {
        const resp = await fetch(job.downloadUrl!);
        if (!resp.ok) throw new Error('Download fehlgeschlagen');
        const blob = await resp.blob();
        const fileHandle = await handle.getFileHandle(targetName, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        setSavedToPickedOk(true);
        setSavedToPickedNote(`Direkt gespeichert in Ordner „${handle.name}“: ${targetName}`);
      } catch (err) {
        setSavedToPickedOk(false);
        setSavedToPickedNote(
          `Ordner-Speicherung fehlgeschlagen (${err instanceof Error ? err.message : 'Zugriff verweigert'}). Bitte Button unten nutzen.`
        );
      }
    })();
  }, [job, settings.filename, settings.format]);

  const hasInOutRange =
    project.inPoint != null && project.outPoint != null && project.outPoint > project.inPoint;
  const projectDuration = useMemo(() => getProjectDuration(project), [project]);
  const exportDuration = hasInOutRange && settings.rangeOnly
    ? Math.max(0.1, project.outPoint! - project.inPoint!)
    : projectDuration;
  const estimatedBytes = useMemo(
    () => estimateOutputBytes(exportDuration, settings),
    [exportDuration, settings]
  );

  if (!open) return null;

  const update = (patch: Partial<ExportSettings>) => {
    setSettings((prev) => {
      const next: ExportSettings = { ...prev, ...patch, preset: patch.preset ?? 'custom' };
      // Ensure valid container/codec combinations
      if (patch.codec === 'prores' && next.format !== 'mov' && next.format !== 'mkv') {
        next.format = 'mov';
      } else if (patch.codec === 'vp9' && next.format === 'mov') {
        next.format = 'webm';
      } else if (patch.format === 'webm' && (next.codec === 'h264' || next.codec === 'h265' || next.codec === 'prores')) {
        next.codec = 'vp9';
        next.audioCodec = 'opus';
      } else if (patch.format === 'mp4' && (next.audioCodec === 'pcm' || next.audioCodec === 'flac')) {
        next.audioCodec = 'aac';
      }
      if (next.format && next.format !== prev.format) {
        next.filename = replaceExtension(next.filename, next.format);
      }
      return next;
    });
  };

  const applyPreset = (p: ExportPresetSpec) => {
    setSettings((prev) => {
      const format = p.patch.format ?? prev.format ?? 'mp4';
      return {
        ...prev,
        ...p.patch,
        preset: p.id,
        format,
        filename: replaceExtension(prev.filename, format),
      };
    });
  };

  const startExport = async () => {
    setError(null);
    setSavedToPickedNote(null);
    setSavedToPickedOk(false);
    autoSavedJobIdRef.current = null;
    setStarting(true);
    try {
      const serverOutputDir = pickedDirHandleRef.current ? undefined : (settings.outputDir?.trim() || undefined);
      const dims = resolveExportDimensions(
        project.aspectRatio,
        settings.resolution,
        settings.customWidth,
        settings.customHeight
      );
      const payloadSettings: ExportSettings = {
        ...settings,
        customWidth: settings.resolution === 'custom' ? dims.width : settings.customWidth,
        customHeight: settings.resolution === 'custom' ? dims.height : settings.customHeight,
        outputDir: serverOutputDir,
        ...(hasInOutRange && settings.rangeOnly
          ? { rangeOnly: true, rangeStart: project.inPoint!, rangeEnd: project.outPoint! }
          : { rangeOnly: false, rangeStart: undefined, rangeEnd: undefined }),
      };
      const res = await fetch('/api/render-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, settings: payloadSettings }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Export konnte nicht gestartet werden.');
      }
      setJob({
        id: data.jobId,
        status: 'running',
        progress: 0,
        fps: 0,
        speed: '0.0x',
        etaSec: null,
        encoderUsed: data.encoderUsed,
        message: 'Render-Pipeline gestartet…',
        elapsedSec: 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unbekannter Fehler.');
    } finally {
      setStarting(false);
    }
  };

  const cancelExport = async () => {
    if (!job) return;
    try {
      await fetch(`/api/render-jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
    } catch {
      // ignore
    }
    setJob(null);
  };

  const encoders: Array<{
    id: ExportEncoder;
    label: string;
    detail: string;
    active: boolean;
    compiled?: boolean;
  }> = [
    {
      id: 'auto',
      label: 'Automatisch',
      detail: `Empfohlen (${(capabilities?.detectedDefault || 'cpu').toUpperCase()})`,
      active: true,
    },
    {
      id: 'nvenc',
      label: 'NVIDIA NVENC',
      detail: 'GeForce / RTX Hardware',
      active: Boolean(capabilities?.nvenc),
      compiled: capabilities?.compiledEncoders?.nvenc,
    },
    {
      id: 'amf',
      label: 'AMD AMF',
      detail: 'Radeon Hardware',
      active: Boolean(capabilities?.amf),
      compiled: capabilities?.compiledEncoders?.amf,
    },
    {
      id: 'vaapi',
      label: 'VAAPI (AMD/Intel)',
      detail: 'Linux GPU-Beschleunigung',
      active: Boolean(capabilities?.vaapi),
      compiled: capabilities?.compiledEncoders?.vaapi,
    },
    {
      id: 'qsv',
      label: 'Intel Quick Sync',
      detail: 'Intel iGPU / Arc',
      active: Boolean(capabilities?.qsv),
      compiled: capabilities?.compiledEncoders?.qsv,
    },
    {
      id: 'videotoolbox',
      label: 'VideoToolbox',
      detail: 'Apple M-Series / macOS',
      active: Boolean(capabilities?.videotoolbox),
      compiled: capabilities?.compiledEncoders?.videotoolbox,
    },
    {
      id: 'cpu',
      label: 'CPU Software',
      detail: 'x264 / x265 / VP9 / AV1 / ProRes',
      active: true,
    },
  ];

  const isRunning = job?.status === 'running';
  const currentFormat = settings.format ?? 'mp4';

  const tabs: Array<{ id: ExportTab; label: string; icon: React.ReactNode }> = [
    { id: 'video', label: 'Video & Encoder', icon: <Film className="h-3.5 w-3.5" /> },
    { id: 'compression', label: 'Kompression', icon: <Gauge className="h-3.5 w-3.5" /> },
    { id: 'audio', label: 'Audio & Extras', icon: <Volume2 className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/74 p-4 backdrop-blur-sm">
      <div className="studio-popover flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3.5 shrink-0">
          <div>
            <h2
              className="text-lg font-bold tracking-tight text-zinc-50"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Video exportieren
            </h2>
            <p className="font-mono text-[11px] tabular-nums text-zinc-400">
              {(() => {
                const dims = resolveExportDimensions(
                  project.aspectRatio,
                  settings.resolution,
                  settings.customWidth,
                  settings.customHeight
                );
                return `${project.aspectRatio} · ${dims.width}×${dims.height} px · ${settings.fps} fps · ${currentFormat.toUpperCase()} · ${settings.codec.toUpperCase()}`;
              })()}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!isRunning) onClose();
            }}
            className="studio-btn flex h-8 w-8 items-center justify-center rounded-xl cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-4 space-y-4">
          {/* 1-Click Presets */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
              <Sparkles className="h-3 w-3 qc-accent-text" />
              Schnell-Vorlagen
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {EXPORT_PRESETS.map((p) => {
                const active = settings.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() => applyPreset(p)}
                    className={`flex flex-col items-start rounded-xl px-2.5 py-2 text-left transition-all cursor-pointer disabled:opacity-45 ${
                      active ? 'studio-btn-active' : 'studio-btn'
                    }`}
                  >
                    <span className="text-[11px] font-semibold leading-tight">{p.label}</span>
                    <span className="mt-0.5 text-[9px] opacity-70 leading-tight">{p.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Filename + Format + Output Folder */}
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_130px]">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-zinc-400">Dateiname</label>
                <input
                  type="text"
                  value={settings.filename}
                  disabled={isRunning}
                  onChange={(e) => update({ filename: e.target.value })}
                  className="studio-well w-full rounded-xl px-3.5 py-2.5 font-mono text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)] disabled:opacity-50"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-zinc-400">Format</label>
                <select
                  value={currentFormat}
                  disabled={isRunning}
                  onChange={(e) => update({ format: e.target.value as ExportFormat })}
                  className="studio-well w-full rounded-xl px-3 py-2.5 font-mono text-xs font-semibold text-zinc-100 outline-none cursor-pointer"
                >
                  <option value="mp4" className="bg-[var(--qc-popover-bg)]">MP4</option>
                  <option value="mov" className="bg-[var(--qc-popover-bg)]">MOV</option>
                  <option value="mkv" className="bg-[var(--qc-popover-bg)]">MKV</option>
                  <option value="webm" className="bg-[var(--qc-popover-bg)]">WebM</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-semibold text-zinc-400">
                  Speicherordner
                  {effectiveDefaultDir ? (
                    <span className="ml-1.5 font-normal text-zinc-500">
                      {defaultExportFolder?.trim()
                        ? '(Standard aus Einstellungen)'
                        : '(Desktop Standard)'}
                    </span>
                  ) : null}
                </label>
                {(pickedFolderName || (settings.outputDir ?? '') !== effectiveDefaultDir) && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      pickedDirHandleRef.current = null;
                      setPickedFolderName(null);
                      update({ outputDir: effectiveDefaultDir });
                    }}
                    className="flex items-center gap-1 text-[10.5px] font-medium text-zinc-400 hover:text-zinc-100 cursor-pointer disabled:opacity-45"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Standard
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                {pickedFolderName ? (
                  <div className="studio-well flex min-w-0 flex-1 items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs text-teal-300">
                    <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate font-mono">{pickedFolderName}</span>
                    <span className="shrink-0 text-[10px] text-zinc-400">(Ordner-Auswahl)</span>
                  </div>
                ) : (
                  <input
                    ref={outputDirInputRef}
                    type="text"
                    value={settings.outputDir ?? ''}
                    disabled={isRunning}
                    placeholder={
                      isDesktop
                        ? 'Zielordner (z. B. /home/name/Videos)'
                        : 'Leer = Browser-Download (oder Pfad wie /home/name/Videos)'
                    }
                    onChange={(e) => update({ outputDir: e.target.value })}
                    className="studio-well min-w-0 flex-1 rounded-xl px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)] disabled:opacity-50"
                  />
                )}
                <button
                  type="button"
                  disabled={isRunning || pickingFolder}
                  onClick={async () => {
                    setPickingFolder(true);
                    try {
                      // 1) Try native OS folder dialog via local backend (works on Linux Tauri, Windows, macOS)
                      const resp = await fetch('/api/export/pick-folder', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ initialDir: settings.outputDir || effectiveDefaultDir || '' }),
                      });
                      if (resp.ok) {
                        const data = (await resp.json()) as { supported?: boolean; path?: string | null };
                        if (data.supported) {
                          if (data.path) {
                            pickedDirHandleRef.current = null;
                            setPickedFolderName(null);
                            update({ outputDir: data.path });
                            setError(null);
                          }
                          return;
                        }
                      }
                    } catch {
                      // fall back to browser picker / text input
                    } finally {
                      setPickingFolder(false);
                    }

                    // 2) Chromium Directory Picker fallback
                    const picker = (window as unknown as {
                      showDirectoryPicker?: (opts?: { mode?: 'readwrite' }) => Promise<DirectoryHandleLike>;
                    }).showDirectoryPicker;
                    if (typeof picker === 'function') {
                      try {
                        const dir = await picker({ mode: 'readwrite' });
                        pickedDirHandleRef.current = dir;
                        setPickedFolderName(dir.name);
                        setError(null);
                      } catch (err) {
                        if (err instanceof DOMException && err.name === 'AbortError') return;
                        outputDirInputRef.current?.focus();
                      }
                    } else {
                      pickedDirHandleRef.current = null;
                      setPickedFolderName(null);
                      outputDirInputRef.current?.focus();
                    }
                  }}
                  className="studio-btn flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
                  title="Zielordner für den Export auswählen"
                >
                  {pickingFolder ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FolderOpen className="h-3.5 w-3.5" />
                  )}
                  Ordner wählen…
                </button>
              </div>
            </div>
          </div>

          {/* Segmented Tabs */}
          <div className="studio-well grid grid-cols-3 gap-1 rounded-xl p-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all cursor-pointer ${
                  tab === t.id
                    ? 'bg-[var(--qc-btn-hover)] text-zinc-50 shadow-[0_3px_10px_rgba(0,0,0,0.45)]'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB 1: VIDEO & ENCODER */}
          {tab === 'video' && (
            <div className="qc-section-enter space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <label className="text-[11px] font-semibold text-zinc-400">Ausrichtung</label>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => {
                        if (settings.resolution === 'custom') {
                          const nextW = settings.customHeight ?? 1080;
                          const nextH = settings.customWidth ?? 1920;
                          update({ customWidth: nextW, customHeight: nextH });
                          onUpdateProject?.({ customWidth: nextW, customHeight: nextH });
                        } else {
                          const swapped: AspectRatioId =
                            project.aspectRatio === '9:16'
                              ? '16:9'
                              : project.aspectRatio === '16:9'
                                ? '9:16'
                                : project.aspectRatio === '21:9'
                                  ? '9:16'
                                  : project.aspectRatio === '4:5'
                                    ? '16:9'
                                    : '9:16';
                          onUpdateProject?.({ aspectRatio: swapped });
                        }
                      }}
                      className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-zinc-400 hover:bg-white/8 hover:text-zinc-100 cursor-pointer disabled:opacity-45"
                      title="Querformat / Hochformat tauschen"
                    >
                      <ArrowLeftRight className="h-3 w-3" />
                      Drehen
                    </button>
                  </div>
                  <select
                    value={project.aspectRatio}
                    disabled={isRunning}
                    onChange={(e) => {
                      const nextRatio = e.target.value as AspectRatioId;
                      onUpdateProject?.({ aspectRatio: nextRatio });
                    }}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs font-medium text-zinc-100 outline-none cursor-pointer"
                  >
                    {ASPECT_RATIOS.map((ar) => (
                      <option key={ar.id} value={ar.id} className="bg-[var(--qc-popover-bg)]">
                        {ar.label}{' '}
                        {ar.id === '16:9'
                          ? '(Querformat)'
                          : ar.id === '9:16'
                            ? '(Hochformat)'
                            : ar.id === '1:1'
                              ? '(Quadrat)'
                              : ar.id === '4:5'
                                ? '(Portrait)'
                                : '(Ultrawide)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Auflösung</label>
                  <select
                    value={settings.resolution}
                    disabled={isRunning}
                    onChange={(e) => {
                      const nextRes = e.target.value as ExportResolution;
                      if (nextRes === 'custom') {
                        const dims = resolveExportDimensions(
                          project.aspectRatio,
                          settings.resolution,
                          settings.customWidth,
                          settings.customHeight
                        );
                        update({ resolution: nextRes, customWidth: dims.width, customHeight: dims.height });
                      } else {
                        update({ resolution: nextRes });
                      }
                    }}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="480p" className="bg-[var(--qc-popover-bg)]">480p SD</option>
                    <option value="720p" className="bg-[var(--qc-popover-bg)]">720p HD</option>
                    <option value="1080p" className="bg-[var(--qc-popover-bg)]">1080p Full HD</option>
                    <option value="1440p" className="bg-[var(--qc-popover-bg)]">1440p 2K QHD</option>
                    <option value="2160p" className="bg-[var(--qc-popover-bg)]">2160p 4K UHD</option>
                    <option value="4320p" className="bg-[var(--qc-popover-bg)]">4320p 8K UHD</option>
                    <option value="custom" className="bg-[var(--qc-popover-bg)]">Benutzerdefiniert…</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Bildrate (FPS)</label>
                  <select
                    value={settings.fps}
                    disabled={isRunning}
                    onChange={(e) => update({ fps: Number(e.target.value) as ExportFps })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value={24} className="bg-[var(--qc-popover-bg)]">24 fps (Kino)</option>
                    <option value={25} className="bg-[var(--qc-popover-bg)]">25 fps (PAL)</option>
                    <option value={30} className="bg-[var(--qc-popover-bg)]">30 fps (Standard)</option>
                    <option value={50} className="bg-[var(--qc-popover-bg)]">50 fps (PAL flüssig)</option>
                    <option value={60} className="bg-[var(--qc-popover-bg)]">60 fps (Ultra-flüssig)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Video-Codec</label>
                  <select
                    value={settings.codec}
                    disabled={isRunning}
                    onChange={(e) => update({ codec: e.target.value as ExportCodec })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="h264" className="bg-[var(--qc-popover-bg)]">H.264 / AVC</option>
                    <option value="h265" className="bg-[var(--qc-popover-bg)]">H.265 / HEVC</option>
                    <option value="vp9" className="bg-[var(--qc-popover-bg)]">VP9 (Web)</option>
                    <option value="av1" className="bg-[var(--qc-popover-bg)]">AV1 (Max. Kompression)</option>
                    <option value="prores" className="bg-[var(--qc-popover-bg)]">Apple ProRes 422</option>
                  </select>
                </div>
              </div>

              {settings.resolution === 'custom' && (
                <div className="studio-surface flex flex-wrap items-end justify-between gap-3 rounded-xl p-3">
                  <div className="flex items-end gap-2">
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-semibold text-zinc-400">Breite (px)</label>
                      <input
                        type="number"
                        min={160}
                        max={7680}
                        step={2}
                        disabled={isRunning}
                        value={settings.customWidth ?? 1920}
                        onChange={(e) =>
                          update({ customWidth: Math.max(160, Math.min(7680, Number(e.target.value) || 1920)) })
                        }
                        className="studio-well w-28 rounded-lg px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
                      />
                    </div>
                    <span className="pb-1.5 font-mono text-xs text-zinc-500">×</span>
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-semibold text-zinc-400">Höhe (px)</label>
                      <input
                        type="number"
                        min={160}
                        max={7680}
                        step={2}
                        disabled={isRunning}
                        value={settings.customHeight ?? 1080}
                        onChange={(e) =>
                          update({ customHeight: Math.max(160, Math.min(7680, Number(e.target.value) || 1080)) })
                        }
                        className="studio-well w-28 rounded-lg px-2.5 py-1.5 font-mono text-xs tabular-nums text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-zinc-400">
                    <span>Wird automatisch auf gerade Pixel gerundet.</span>
                    <span className="font-mono font-semibold text-zinc-200">
                      Ausgabe: {resolveExportDimensions(project.aspectRatio, 'custom', settings.customWidth, settings.customHeight).width}×{resolveExportDimensions(project.aspectRatio, 'custom', settings.customWidth, settings.customHeight).height} px
                    </span>
                  </div>
                </div>
              )}

              {/* Hardware & CPU Encoder Grid */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="flex items-center gap-1.5 font-semibold text-zinc-400">
                    <Cpu className="h-3.5 w-3.5" />
                    Hardware- & Software-Encoder
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    Aktiv auf diesem Server: {(capabilities?.detectedDefault || 'cpu').toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {encoders.map((enc) => {
                    const selected = settings.encoder === enc.id;
                    return (
                      <button
                        key={enc.id}
                        type="button"
                        disabled={isRunning}
                        onClick={() => update({ encoder: enc.id })}
                        className={`flex flex-col items-start rounded-xl px-3 py-2.5 text-left transition-all cursor-pointer disabled:opacity-45 ${
                          selected ? 'studio-btn-active' : 'studio-surface hover:bg-[var(--qc-btn-hover)]'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-zinc-100">{enc.label}</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                              enc.active
                                ? 'bg-teal-400/18 text-teal-200'
                                : 'bg-zinc-500/18 text-zinc-400'
                            }`}
                          >
                            {enc.active ? 'Aktiv' : 'Fallback'}
                          </span>
                        </div>
                        <span className="mt-0.5 text-[10px] text-zinc-400">{enc.detail}</span>
                      </button>
                    );
                  })}
                </div>
                {(settings.encoder === 'nvenc' && !capabilities?.nvenc) ||
                (settings.encoder === 'amf' && !capabilities?.amf) ||
                (settings.encoder === 'qsv' && !capabilities?.qsv) ||
                (settings.encoder === 'vaapi' && !capabilities?.vaapi) ||
                (settings.encoder === 'videotoolbox' && !capabilities?.videotoolbox) ? (
                  <p className="rounded-xl bg-amber-400/12 px-3 py-2 text-[11px] text-amber-200">
                    Hinweis: Auf diesem Cloud-Server ist keine physische GPU durchgereicht – der gewählte Encoder wird sauber erkannt und nutzt automatisch den CPU-Fallback. Auf einem Rechner mit NVIDIA/AMD/Intel-GPU schaltet Quick Cut direkt auf Hardware-Encoding um.
                  </p>
                ) : null}
              </div>
            </div>
          )}

          {/* TAB 2: COMPRESSION */}
          {tab === 'compression' && (
            <div className="qc-section-enter space-y-4">
              {/* Quality Level Pills */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-400">
                  <Sliders className="h-3.5 w-3.5" />
                  Qualitäts- & Kompressionsstufe
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {QUALITY_META.map((q) => {
                    const active = settings.qualityPreset === q.id;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        disabled={isRunning}
                        onClick={() => update({ qualityPreset: q.id, crf: q.crf })}
                        className={`flex flex-col items-center rounded-xl px-2 py-2.5 text-center transition-all cursor-pointer disabled:opacity-45 ${
                          active ? 'studio-btn-active' : 'studio-btn'
                        }`}
                      >
                        <span className="text-xs font-semibold">{q.label}</span>
                        <span className="mt-0.5 text-[9px] opacity-70">{q.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rate Control Mode */}
              <div className="studio-surface rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">Bitraten-Steuerung (Rate Control)</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    ['crf', 'CRF / CQ (Qualität)', 'Beste Effizienz'],
                    ['vbr', 'VBR (Variabel)', 'Zielbitrate + Spitze'],
                    ['cbr', 'CBR (Konstant)', 'Feste Dateigröße'],
                  ] as Array<[ExportRateControl, string, string]>).map(([mode, label, desc]) => (
                    <button
                      key={mode}
                      type="button"
                      disabled={isRunning || settings.codec === 'prores'}
                      onClick={() => update({ rateControl: mode })}
                      className={`rounded-lg px-3 py-2 text-left transition-all cursor-pointer disabled:opacity-40 ${
                        settings.rateControl === mode ? 'studio-btn-active' : 'studio-btn'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">{label}</div>
                      <div className="text-[9px] opacity-70">{desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* CRF or Bitrate Slider */}
              {settings.codec !== 'prores' && (settings.rateControl === 'crf' || settings.rateControl === 'vbr') && (
                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">
                      Kompressionsstärke (CRF / CQ)
                    </span>
                    <span className="studio-well rounded-md px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-100">
                      CRF {settings.crf ?? 20}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={14}
                    max={36}
                    step={1}
                    disabled={isRunning}
                    value={settings.crf ?? 20}
                    onChange={(e) => update({ crf: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>14 · Höchste Qualität (groß)</span>
                    <span>23 · Standard</span>
                    <span>36 · Sehr kompakt</span>
                  </div>
                </div>
              )}

              {settings.codec !== 'prores' && (settings.rateControl === 'vbr' || settings.rateControl === 'cbr') && (
                <div className="studio-surface rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">Ziel-Bitrate</span>
                    <span className="studio-well rounded-md px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-100">
                      {((settings.videoBitrateKbps ?? 12000) / 1000).toFixed(1)} Mbps
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1000}
                    max={80000}
                    step={500}
                    disabled={isRunning}
                    value={settings.videoBitrateKbps ?? 12000}
                    onChange={(e) => update({ videoBitrateKbps: Number(e.target.value) })}
                    className="studio-range w-full"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>1 Mbps</span>
                    <span>15 Mbps (1080p)</span>
                    <span>80 Mbps (4K Master)</span>
                  </div>
                </div>
              )}

              {/* Speed, GOP & Bit Depth */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Encoding-Tempo</label>
                  <select
                    value={settings.encoderSpeed ?? 'balanced'}
                    disabled={isRunning}
                    onChange={(e) => update({ encoderSpeed: e.target.value as ExportEncoderSpeed })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="fast" className="bg-[var(--qc-popover-bg)]">Schnell (größer)</option>
                    <option value="balanced" className="bg-[var(--qc-popover-bg)]">Ausgewogen</option>
                    <option value="slow" className="bg-[var(--qc-popover-bg)]">Langsam (kleiner)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Keyframe-Intervall</label>
                  <select
                    value={settings.keyframeIntervalSec ?? 2}
                    disabled={isRunning}
                    onChange={(e) => update({ keyframeIntervalSec: Number(e.target.value) })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value={1} className="bg-[var(--qc-popover-bg)]">1 Sekunde</option>
                    <option value={2} className="bg-[var(--qc-popover-bg)]">2 Sekunden (Standard)</option>
                    <option value={4} className="bg-[var(--qc-popover-bg)]">4 Sekunden (kompakt)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Farbtiefe</label>
                  <select
                    value={settings.pixelFormat ?? 'yuv420p'}
                    disabled={isRunning || settings.codec === 'h264'}
                    onChange={(e) => update({ pixelFormat: e.target.value as ExportPixelFormat })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer disabled:opacity-45"
                  >
                    <option value="yuv420p" className="bg-[var(--qc-popover-bg)]">8-Bit (Standard)</option>
                    <option value="yuv420p10le" className="bg-[var(--qc-popover-bg)]">10-Bit (HDR / wenig Banding)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: AUDIO & EXTRAS */}
          {tab === 'audio' && (
            <div className="qc-section-enter space-y-4">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Audio-Codec</label>
                  <select
                    value={settings.audioCodec ?? 'aac'}
                    disabled={isRunning || settings.includeAudio === false}
                    onChange={(e) => update({ audioCodec: e.target.value as ExportAudioCodec })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer disabled:opacity-45"
                  >
                    <option value="aac" className="bg-[var(--qc-popover-bg)]">AAC</option>
                    <option value="opus" className="bg-[var(--qc-popover-bg)]">Opus</option>
                    <option value="mp3" className="bg-[var(--qc-popover-bg)]">MP3</option>
                    {currentFormat !== 'mp4' && <option value="flac" className="bg-[var(--qc-popover-bg)]">FLAC (verlustfrei)</option>}
                    {currentFormat !== 'mp4' && currentFormat !== 'webm' && (
                      <option value="pcm" className="bg-[var(--qc-popover-bg)]">PCM 16-Bit</option>
                    )}
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Audio-Bitrate</label>
                  <select
                    value={settings.audioBitrateKbps ?? 192}
                    disabled={
                      isRunning ||
                      settings.includeAudio === false ||
                      settings.audioCodec === 'flac' ||
                      settings.audioCodec === 'pcm'
                    }
                    onChange={(e) => update({ audioBitrateKbps: Number(e.target.value) })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer disabled:opacity-45"
                  >
                    <option value={96} className="bg-[var(--qc-popover-bg)]">96 kbps</option>
                    <option value={128} className="bg-[var(--qc-popover-bg)]">128 kbps</option>
                    <option value={192} className="bg-[var(--qc-popover-bg)]">192 kbps</option>
                    <option value={256} className="bg-[var(--qc-popover-bg)]">256 kbps</option>
                    <option value={320} className="bg-[var(--qc-popover-bg)]">320 kbps</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Sample-Rate</label>
                  <select
                    value={settings.audioSampleRate ?? 48000}
                    disabled={isRunning || settings.includeAudio === false}
                    onChange={(e) =>
                      update({ audioSampleRate: Number(e.target.value) as ExportAudioSampleRate })
                    }
                    className="studio-well w-full rounded-lg px-2.5 py-2 font-mono text-xs text-zinc-100 outline-none cursor-pointer disabled:opacity-45"
                  >
                    <option value={44100} className="bg-[var(--qc-popover-bg)]">44.1 kHz</option>
                    <option value={48000} className="bg-[var(--qc-popover-bg)]">48 kHz (Video)</option>
                  </select>
                </div>

                <div className="studio-surface rounded-xl p-3 space-y-1.5">
                  <label className="text-[11px] font-semibold text-zinc-400">Kanäle</label>
                  <select
                    value={settings.audioChannels ?? 'stereo'}
                    disabled={isRunning || settings.includeAudio === false}
                    onChange={(e) => update({ audioChannels: e.target.value as ExportAudioChannels })}
                    className="studio-well w-full rounded-lg px-2.5 py-2 text-xs text-zinc-100 outline-none cursor-pointer disabled:opacity-45"
                  >
                    <option value="stereo" className="bg-[var(--qc-popover-bg)]">Stereo (2.0)</option>
                    <option value="mono" className="bg-[var(--qc-popover-bg)]">Mono (1.0)</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                {([
                  ['includeAudio', 'Audio exportieren', 'Deaktivieren für ein komplett stummes Video.'],
                  ['normalizeAudio', 'Lautheit normalisieren (-14 LUFS)', 'YouTube-/Streaming-Standard (EBU R128).'],
                  ['includeSubtitles', 'Untertitel einbrennen', 'Rendert aktive Untertitel direkt ins Bild.'],
                  ['fastStart', 'Web FastStart (+faststart)', 'Schnelleres Starten beim Streaming (MP4/MOV).'],
                ] as const).map(([key, label, desc]) => {
                  const checked = settings[key] !== false && (key !== 'normalizeAudio' || Boolean(settings.normalizeAudio));
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isRunning}
                      onClick={() => update({ [key]: !checked })}
                      className={`studio-surface flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer disabled:opacity-45 ${
                        checked ? 'ring-1 ring-[var(--qc-accent-ring)]' : ''
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">{label}</div>
                        <div className="text-[10px] text-zinc-400">{desc}</div>
                      </div>
                      <span
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                          checked ? 'bg-[var(--qc-accent)]' : 'bg-[var(--qc-well-bg)]'
                        }`}
                      >
                        <span
                          className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                            checked ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  );
                })}
                {hasInOutRange && (
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => update({ rangeOnly: !settings.rangeOnly })}
                    className={`studio-surface flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer disabled:opacity-45 sm:col-span-2 ${
                      settings.rangeOnly ? 'ring-1 ring-sky-400/70' : ''
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-sky-200">
                        Nur In/Out-Bereich exportieren ({project.inPoint!.toFixed(1)}s – {project.outPoint!.toFixed(1)}s)
                      </div>
                      <div className="text-[10px] text-zinc-400">
                        Rendert nur den markierten Abschnitt ({(project.outPoint! - project.inPoint!).toFixed(1)}s).
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        settings.rangeOnly ? 'bg-sky-500' : 'bg-[var(--qc-well-bg)]'
                      }`}
                    >
                      <span
                        className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
                          settings.rangeOnly ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-300 shadow-[inset_0_0_0_1px_rgba(244,63,94,0.3)]">
              {error}
            </div>
          )}

          {job && (
            <div className="studio-surface space-y-2.5 rounded-xl p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-100">{job.message}</span>
                <span className="font-mono font-semibold tabular-nums text-zinc-100">
                  {job.progress.toFixed(1)}%
                </span>
              </div>
              <div className="studio-well h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    job.status === 'failed'
                      ? 'bg-rose-500'
                      : job.status === 'completed'
                        ? 'bg-teal-400'
                        : 'bg-gradient-to-r from-indigo-400 to-[var(--qc-accent)]'
                  }`}
                  style={{ width: `${Math.max(3, job.progress)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tabular-nums text-zinc-400">
                <span>Encoder: {job.encoderUsed}</span>
                <span>
                  {job.fps > 0 ? `${job.fps} fps · ` : ''}
                  {job.speed && job.speed !== '0.0x' ? `${job.speed} · ` : ''}
                  {job.etaSec !== null && job.status === 'running'
                    ? `ETA ${job.etaSec}s`
                    : `${job.elapsedSec}s`}
                </span>
              </div>
              {job.status === 'failed' && job.error && (
                <p className="text-[11px] text-rose-400">{job.error}</p>
              )}
              {job.status === 'completed' && (job.savedPath || savedToPickedNote) && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[11px] ${
                    job.savedPath || savedToPickedOk
                      ? 'bg-teal-500/12 text-teal-200'
                      : 'bg-amber-500/12 text-amber-200'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2">
                    <CheckCircle2
                      className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                        job.savedPath || savedToPickedOk ? 'text-teal-400' : 'text-amber-400'
                      }`}
                    />
                    <span className="break-all">
                      {savedToPickedNote || `Gespeichert unter: ${job.savedPath}`}
                      {job.outputSize ? ` (${formatBytes(job.outputSize)})` : ''}
                    </span>
                  </div>
                  {job.savedPath && (
                    <button
                      type="button"
                      onClick={() => {
                        void fetch('/api/export/open-folder', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ path: job.savedPath }),
                        }).catch(() => {});
                      }}
                      className="studio-btn flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      Ordner öffnen
                    </button>
                  )}
                </div>
              )}
              {job.status === 'completed' &&
                job.downloadUrl &&
                !(job.savedPath || savedToPickedOk) && (
                  <a
                    href={job.downloadUrl}
                    download={settings.filename}
                    className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-100 px-3 py-2.5 text-xs font-bold text-zinc-950 shadow-[0_6px_18px_rgba(0,0,0,0.45)] transition-transform hover:-translate-y-0.5 hover:bg-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {currentFormat.toUpperCase()} herunterladen{' '}
                    {job.outputSize ? `(${formatBytes(job.outputSize)})` : ''}
                  </a>
                )}
            </div>
          )}
        </div>

        {/* Sticky Footer with Live File Size Estimate */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--qc-well-bg)]/60 px-6 py-4 shrink-0">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <HardDrive className="h-3.5 w-3.5 qc-accent-text" />
            <span>Geschätzte Größe:</span>
            <span className="font-mono font-semibold tabular-nums text-zinc-100">
              ~ {formatBytes(estimatedBytes)}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {isRunning ? (
              <button
                type="button"
                onClick={cancelExport}
                className="studio-btn-active rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              >
                Export abbrechen
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="studio-btn rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Schließen
                </button>
                <button
                  type="button"
                  onClick={startExport}
                  disabled={starting || project.clips.length === 0}
                  className="studio-btn-primary flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {starting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Export starten
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
