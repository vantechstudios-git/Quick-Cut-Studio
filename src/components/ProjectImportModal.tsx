import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileArchive,
  FileJson,
  FileText,
  Film,
  FolderOpen,
  Info,
  Link2,
  Loader2,
  Music,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { formatTimecode } from '../catalog';
import type { MediaAsset, ProjectState } from '../types';
import type {
  ImportIssue,
  ImportIssueCategory,
  ImportIssueSeverity,
  ImportMissingMedia,
  ProjectImportResult,
} from '../types/projectImport';
import { downloadTextFile, uploadFileInChunks } from '../utils/upload';

interface ProjectImportModalProps {
  open: boolean;
  onClose: () => void;
  existingMedia: MediaAsset[];
  initialReport?: ProjectImportResult | null;
  isReportViewOnly?: boolean;
  onApplyImport: (project: ProjectState, report: ProjectImportResult) => void;
  onJumpToTime?: (timeSec: number) => void;
}

const ACCEPTED_PROJECT_EXTS = '.mlt,.tscproj,.camproj,.cmproj,.wfp,.wfpbundle,.wve,.xml,.json,.zip';

const CATEGORY_LABELS: Record<ImportIssueCategory, string> = {
  media: 'Medien',
  effect: 'Effekte',
  transition: 'Übergänge',
  keyframe: 'Keyframes',
  speed: 'Geschwindigkeit',
  audio: 'Audio',
  text: 'Texte / Callouts',
  subtitle: 'Untertitel',
  structure: 'Struktur',
  color: 'Farbe',
  format: 'Format',
};

const FORMAT_LABELS: Record<string, string> = {
  'camtasia-tscproj': 'Camtasia (.tscproj)',
  'camtasia-camproj': 'Camtasia 8 (.camproj)',
  'camtasia-cmproj': 'Camtasia Bundle (.cmproj)',
  'filmora-wfp': 'Filmora (.wfp)',
  'filmora-wfpbundle': 'Filmora Bundle (.wfpbundle)',
  'filmora-wve': 'Filmora XML (.wve)',
  'filmora-json': 'Filmora JSON',
  'shotcut-mlt': 'Shotcut (.mlt)',
};

function normName(name: string): string {
  const parts = String(name || '').split(/[\\/]+/);
  return (parts[parts.length - 1] || name).toLowerCase().trim();
}

function normStem(name: string): string {
  const base = normName(name);
  const idx = base.lastIndexOf('.');
  return idx > 0 ? base.slice(0, idx) : base;
}

function buildReportText(report: ProjectImportResult): string {
  const appLabel =
    report.sourceApp === 'camtasia'
      ? 'Camtasia'
      : report.sourceApp === 'shotcut'
        ? 'Shotcut'
        : 'Filmora';
  const lines: string[] = [
    `Quick Cut Studio – Import-Bericht (${appLabel})`,
    `================================================================`,
    `Projekt:       ${report.projectName}`,
    `Quelldatei:    ${report.fileName}`,
    `Format:        ${FORMAT_LABELS[report.sourceFormat] || report.sourceFormat}${report.sourceVersion ? ` (${report.sourceVersion})` : ''}`,
    `Auflösung:     ${report.originalWidth ?? '?'}x${report.originalHeight ?? '?'} -> ${report.aspectRatio}`,
    `FPS/Zeiteinheit: ${report.originalFps ?? '?'} fps / ${report.timeUnit ?? 'Sekunden'}`,
    `Dauer:         ${formatTimecode(report.totalDuration)}`,
    ``,
    `ZUSAMMENFASSUNG`,
    `- Spuren:         ${report.stats.tracksImported}`,
    `- Videoclips:     ${report.stats.videoClipsImported}`,
    `- Audioclips:     ${report.stats.audioClipsImported}`,
    `- Schnitte (Cuts): ${report.stats.cutsDetected}`,
    `- Übergänge:      ${report.stats.transitionsMapped}`,
    `- Keyframes:      ${report.stats.keyframesImported}`,
    `- Pop-ups/Texte:  ${report.stats.calloutsConverted}`,
    `- Untertitel:     ${report.stats.subtitlesImported}`,
    `- Farbeffekte:    ${report.stats.colorAdjustmentsMapped}`,
    `- Audio-FX:       ${report.stats.audioFxMapped}`,
    `- Eingebettet:    ${report.stats.mediaEmbedded}`,
    `- Aus Medienlager:${report.stats.mediaReused}`,
    `- Fehlend:        ${report.missingMedia.length}`,
    ``,
  ];

  if (report.missingMedia.length > 0) {
    lines.push(`FEHLENDE / NICHT VERKNÜPFTE MEDIEN (${report.missingMedia.length})`);
    lines.push(`------------------------------------------------`);
    for (const m of report.missingMedia) {
      lines.push(
        `• ${m.name} (${m.type}, ${m.usedInClips}x genutzt${m.firstStart !== undefined ? `, ab ${formatTimecode(m.firstStart)}` : ''}) – Pfad: ${m.originalPath}`
      );
    }
    lines.push('');
  }

  lines.push(`NICHT ÜBERNOMMENE FEATURES & HINWEISE (${report.issues.length})`);
  lines.push(`------------------------------------------------`);
  for (const iss of report.issues) {
    const loc = [
      iss.trackName ? `Spur: ${iss.trackName}` : null,
      iss.clipName ? `Clip: ${iss.clipName}` : null,
      iss.startTime !== undefined
        ? `${formatTimecode(iss.startTime)}${iss.endTime !== undefined ? `–${formatTimecode(iss.endTime)}` : ''}`
        : null,
    ]
      .filter(Boolean)
      .join(' | ');
    lines.push(
      `[${iss.severity.toUpperCase()}] [${CATEGORY_LABELS[iss.category] || iss.category}] ${iss.feature}`
    );
    if (loc) lines.push(`  Wo: ${loc}`);
    lines.push(`  Info: ${iss.message}`);
    if (iss.suggestion) lines.push(`  Tipp: ${iss.suggestion}`);
  }

  return lines.join('\n');
}

export const ProjectImportModal: React.FC<ProjectImportModalProps> = ({
  open,
  onClose,
  existingMedia,
  initialReport = null,
  isReportViewOnly = false,
  onApplyImport,
  onJumpToTime,
}) => {
  const projectFileRef = useRef<HTMLInputElement | null>(null);
  const batchMediaRef = useRef<HTMLInputElement | null>(null);
  const singleMediaRef = useRef<HTMLInputElement | null>(null);
  const [singleTargetOldId, setSingleTargetOldId] = useState<string | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [report, setReport] = useState<ProjectImportResult | null>(initialReport);
  const [isRelinking, setIsRelinking] = useState(false);
  const [relinkStatus, setRelinkStatus] = useState<string>('');
  const [skipUnlinkedClips, setSkipUnlinkedClips] = useState(true);

  const [sevFilter, setSevFilter] = useState<'all' | ImportIssueSeverity>('all');
  const [catFilter, setCatFilter] = useState<'all' | ImportIssueCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Keep local report synced when reopening in report view mode
  React.useEffect(() => {
    if (open) {
      setReport(initialReport);
      setParseError(null);
      setSevFilter('all');
      setCatFilter('all');
      setSearchQuery('');
    }
  }, [open, initialReport]);

  const applyExistingMediaMatches = (incoming: ProjectImportResult): ProjectImportResult => {
    if (existingMedia.length === 0 || incoming.missingMedia.length === 0) return incoming;
    const byName = new Map<string, MediaAsset>();
    const byStem = new Map<string, MediaAsset>();
    for (const m of existingMedia) {
      if (!m.url) continue;
      if (!byName.has(normName(m.name))) byName.set(normName(m.name), m);
      if (!byStem.has(normStem(m.name))) byStem.set(normStem(m.name), m);
    }

    const replacements = new Map<string, MediaAsset>();
    const remaining: ImportMissingMedia[] = [];

    for (const miss of incoming.missingMedia) {
      const hit =
        byName.get(normName(miss.name)) ||
        byName.get(normName(miss.originalPath)) ||
        byStem.get(normStem(miss.name));
      if (hit && !miss.isImage && !miss.isTrec) {
        replacements.set(miss.oldId, hit);
      } else {
        remaining.push(miss);
      }
    }

    if (replacements.size === 0) return incoming;

    const nextMediaMap = new Map<string, MediaAsset>();
    for (const m of incoming.project.media) {
      const rep = replacements.get(m.id);
      if (rep) {
        nextMediaMap.set(rep.id, rep);
      } else {
        nextMediaMap.set(m.id, m);
      }
    }

    const nextClips = incoming.project.clips.map((c) => {
      const rep = replacements.get(c.mediaId);
      return rep ? { ...c, mediaId: rep.id } : c;
    });

    return {
      ...incoming,
      project: {
        ...incoming.project,
        media: Array.from(nextMediaMap.values()),
        clips: nextClips,
      },
      missingMedia: remaining,
      stats: {
        ...incoming.stats,
        mediaReused: incoming.stats.mediaReused + replacements.size,
        mediaMissing: remaining.length,
      },
    };
  };

  const handleParseFile = async (file: File) => {
    setParseError(null);
    setIsParsing(true);
    try {
      const res = await fetch(
        `/api/project/import-external?filename=${encodeURIComponent(file.name)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.project) {
        throw new Error(data.error || 'Projektdatei konnte nicht analysiert werden.');
      }
      const matched = applyExistingMediaMatches(data as ProjectImportResult);
      setReport(matched);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Unbekannter Import-Fehler.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleRelinkFiles = async (files: FileList | File[], forcedOldId?: string | null) => {
    if (!report || report.missingMedia.length === 0) return;
    const fileArr = Array.from(files);
    if (fileArr.length === 0) return;

    setIsRelinking(true);
    setRelinkStatus('Ordne Dateien zu…');

    try {
      const targets: Array<{ miss: ImportMissingMedia; file: File }> = [];
      if (forcedOldId) {
        const miss = report.missingMedia.find((m) => m.oldId === forcedOldId);
        if (miss) targets.push({ miss, file: fileArr[0] });
      } else {
        const byBase = new Map<string, File>();
        const byStem = new Map<string, File>();
        for (const f of fileArr) {
          byBase.set(normName(f.name), f);
          if (!byStem.has(normStem(f.name))) byStem.set(normStem(f.name), f);
        }
        for (const miss of report.missingMedia) {
          const hit =
            byBase.get(normName(miss.name)) ||
            byBase.get(normName(miss.originalPath)) ||
            byStem.get(normStem(miss.name));
          if (hit) targets.push({ miss, file: hit });
        }
      }

      if (targets.length === 0) {
        setRelinkStatus('Keine passenden Dateinamen gefunden – nutze „Ersetzen“ pro Zeile.');
        return;
      }

      const uploadedByOldId = new Map<string, MediaAsset>();
      for (let i = 0; i < targets.length; i++) {
        const { miss, file } = targets[i];
        setRelinkStatus(`Lade (${i + 1}/${targets.length}): ${file.name}…`);
        const asset = await uploadFileInChunks(file, (p) => {
          setRelinkStatus(`Lade (${i + 1}/${targets.length}): ${file.name} (${p.pct}%)`);
        });
        uploadedByOldId.set(miss.oldId, asset);
      }

      const remaining = report.missingMedia.filter((m) => !uploadedByOldId.has(m.oldId));
      const nextMediaMap = new Map<string, MediaAsset>();
      for (const m of report.project.media) {
        const rep = uploadedByOldId.get(m.id);
        if (rep) nextMediaMap.set(rep.id, rep);
        else nextMediaMap.set(m.id, m);
      }
      const nextClips = report.project.clips.map((c) => {
        const rep = uploadedByOldId.get(c.mediaId);
        return rep ? { ...c, mediaId: rep.id } : c;
      });

      setReport({
        ...report,
        project: {
          ...report.project,
          media: Array.from(nextMediaMap.values()),
          clips: nextClips,
        },
        missingMedia: remaining,
        stats: {
          ...report.stats,
          mediaMissing: remaining.length,
        },
      });
      setRelinkStatus(`${uploadedByOldId.size} Medium/Medien erfolgreich verknüpft.`);
    } catch (err) {
      setRelinkStatus(err instanceof Error ? err.message : 'Verknüpfung fehlgeschlagen.');
    } finally {
      setIsRelinking(false);
      setSingleTargetOldId(null);
    }
  };

  const filteredIssues = useMemo(() => {
    if (!report) return [];
    const q = searchQuery.trim().toLowerCase();
    return report.issues.filter((iss) => {
      if (sevFilter !== 'all' && iss.severity !== sevFilter) return false;
      if (catFilter !== 'all' && iss.category !== catFilter) return false;
      if (q) {
        const hay = `${iss.feature} ${iss.message} ${iss.suggestion || ''} ${iss.trackName || ''} ${iss.clipName || ''} ${iss.rawPath || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [report, sevFilter, catFilter, searchQuery]);

  const unlinkedClipCount = useMemo(() => {
    if (!report) return 0;
    const validIds = new Set(report.project.media.filter((m) => Boolean(m.url)).map((m) => m.id));
    return report.project.clips.filter((c) => !validIds.has(c.mediaId)).length;
  }, [report]);

  const handleConfirmApply = () => {
    if (!report) return;
    const validMedia = report.project.media.filter((m) => Boolean(m.url));
    const validIds = new Set(validMedia.map((m) => m.id));
    const finalClips = skipUnlinkedClips
      ? report.project.clips.filter((c) => validIds.has(c.mediaId))
      : report.project.clips;

    const finalProject: ProjectState = {
      ...report.project,
      media: skipUnlinkedClips ? validMedia : report.project.media,
      clips: finalClips,
    };
    onApplyImport(finalProject, report);
    onClose();
  };

  if (!open) return null;

  const renderSeverityBadge = (sev: ImportIssueSeverity) => {
    if (sev === 'error') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 ring-1 ring-rose-500/30">
          <AlertCircle className="h-3 w-3" />
          Fehler
        </span>
      );
    }
    if (sev === 'warning') {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/30">
          <AlertTriangle className="h-3 w-3" />
          Warnung
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300 ring-1 ring-sky-500/30">
        <Info className="h-3 w-3" />
        Info
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="studio-popover flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300 ring-1 ring-indigo-400/30">
              <FileArchive className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2
                className="truncate text-sm font-bold text-zinc-100"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {isReportViewOnly
                  ? 'Import-Bericht'
                  : 'Filmora & Camtasia Projekt-Importer'}
              </h2>
              <p className="truncate text-[11px] text-zinc-400">
                {report
                  ? `${FORMAT_LABELS[report.sourceFormat] || report.sourceFormat}${report.sourceVersion ? ` · ${report.sourceVersion}` : ''} · ${report.fileName}`
                  : 'Cuts, Spuren, Übergänge, Keyframes, Farben, Audio-FX, Callouts & Untertitel übernehmen'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="studio-btn flex h-8 w-8 items-center justify-center rounded-lg cursor-pointer"
            aria-label="Schließen"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Hidden file inputs */}
        <input
          ref={projectFileRef}
          type="file"
          accept={ACCEPTED_PROJECT_EXTS}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleParseFile(f);
            e.target.value = '';
          }}
        />
        <input
          ref={batchMediaRef}
          type="file"
          multiple
          accept="video/*,audio/*,.mp4,.mov,.mkv,.webm,.avi,.m4v,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handleRelinkFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={singleMediaRef}
          type="file"
          accept="video/*,audio/*,.mp4,.mov,.mkv,.webm,.avi,.m4v,.mp3,.wav,.m4a,.aac,.ogg,.flac"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && singleTargetOldId) {
              void handleRelinkFiles(e.target.files, singleTargetOldId);
            }
            e.target.value = '';
          }}
        />

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Step 1: Dropzone */}
          {!report && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleParseFile(f);
                }}
                onClick={() => !isParsing && projectFileRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-10 text-center transition-colors ${
                  isDragging
                    ? 'border-indigo-400 bg-indigo-500/10'
                    : 'border-white/15 bg-white/[0.02] hover:border-indigo-400/50 hover:bg-white/[0.04]'
                }`}
              >
                {isParsing ? (
                  <>
                    <Loader2 className="h-9 w-9 animate-spin text-indigo-300" />
                    <div className="text-sm font-semibold text-zinc-100">
                      Analysiere Projektstruktur & eingebettete Medien…
                    </div>
                    <p className="text-xs text-zinc-400">
                      Spuren, Cuts, Übergänge, Keyframes, Texte und Effekte werden ausgewertet.
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="h-9 w-9 text-indigo-300" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-zinc-100">
                        Projektdatei hier ablegen oder auswählen
                      </p>
                      <p className="text-xs text-zinc-400">
                        Unterstützt werden Shotcut-, Filmora- und Camtasia-Projekte sowie gepackte Medien-Bundles
                      </p>
                    </div>
                    <div className="mt-1 flex flex-wrap justify-center gap-1.5">
                      {['.mlt', '.tscproj', '.camproj', '.cmproj', '.wfp', '.wfpbundle', '.wve', '.xml', '.json', '.zip'].map((ext) => (
                        <span
                          key={ext}
                          className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-300"
                        >
                          {ext}
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {parseError && (
                <div className="flex items-start gap-2.5 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-200 ring-1 ring-rose-500/30">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  <span>{parseError}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="studio-well rounded-xl p-3.5 space-y-1.5">
                  <div className="text-xs font-bold text-zinc-100">Shotcut Support</div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Shotcut / MLT (<span className="font-mono text-zinc-300">.mlt</span>). Übernimmt Spuren, Clips, Schnitte, Speed (Timewarp), Übergänge, Fades, Position/Skalierung, Farb-/Blur-Filter und Text-Overlays.
                  </p>
                </div>
                <div className="studio-well rounded-xl p-3.5 space-y-1.5">
                  <div className="text-xs font-bold text-zinc-100">Camtasia Support</div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Camtasia 9–2025 (<span className="font-mono text-zinc-300">.tscproj</span>), Bundles (<span className="font-mono text-zinc-300">.cmproj</span>) und Camtasia ≤8 (<span className="font-mono text-zinc-300">.camproj</span>). Übernimmt UnifiedMedia-Audio, Gruppen, Cuts, Speed, Keyframes, Callouts, Captions, Übergänge & Farbe.
                  </p>
                </div>
                <div className="studio-well rounded-xl p-3.5 space-y-1.5">
                  <div className="text-xs font-bold text-zinc-100">Filmora Support</div>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Filmora 8–15 (<span className="font-mono text-zinc-300">.wfp</span>, <span className="font-mono text-zinc-300">.wfpbundle</span>, <span className="font-mono text-zinc-300">.wve</span>, JSON/XML). Entpackt eingebettete Medien &amp; <span className="font-mono text-zinc-300">.srt</span>-Untertitel und listet binäre/nicht unterstützte Effekte exakt mit Timecode auf.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Report & Relink */}
          {report && (
            <>
              {/* Project Overview Header */}
              <div className="studio-surface flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-indigo-200">
                      {report.sourceApp === 'camtasia'
                        ? 'Camtasia'
                        : report.sourceApp === 'shotcut'
                          ? 'Shotcut'
                          : 'Filmora'}
                    </span>
                    <span className="truncate text-sm font-bold text-zinc-100">{report.projectName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-zinc-400">
                    <span>{report.originalWidth ?? '?'}×{report.originalHeight ?? '?'} → {report.aspectRatio}</span>
                    <span>{report.originalFps ?? '?'} fps</span>
                    <span>Dauer {formatTimecode(report.totalDuration)}</span>
                    {report.timeUnit && <span>Einheit: {report.timeUnit}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => downloadTextFile(`${report.projectName.replace(/[^a-zA-Z0-9._-]+/g, '_')}_import-bericht.txt`, buildReportText(report))}
                    className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer"
                  >
                    <FileText className="h-3 w-3" />
                    TXT
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${report.projectName.replace(/[^a-zA-Z0-9._-]+/g, '_')}_import-bericht.json`,
                        JSON.stringify({ ...report, project: undefined }, null, 2),
                        'application/json;charset=utf-8'
                      )
                    }
                    className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer"
                  >
                    <FileJson className="h-3 w-3" />
                    JSON
                  </button>
                  {!isReportViewOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        setReport(null);
                        setParseError(null);
                      }}
                      className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold cursor-pointer"
                    >
                      <FolderOpen className="h-3 w-3" />
                      Andere Datei
                    </button>
                  )}
                </div>
              </div>

              {/* KPI Strip */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                {[
                  { label: 'Spuren', value: report.stats.tracksImported, tone: 'text-zinc-100' },
                  { label: 'Video-Clips', value: report.stats.videoClipsImported, tone: 'text-zinc-100' },
                  { label: 'Audio-Clips', value: report.stats.audioClipsImported, tone: 'text-zinc-100' },
                  { label: 'Übergänge', value: report.stats.transitionsMapped, tone: 'text-indigo-300' },
                  { label: 'Keyframes', value: report.stats.keyframesImported, tone: 'text-amber-300' },
                  { label: 'Pop-ups', value: report.stats.calloutsConverted, tone: 'text-emerald-300' },
                  { label: 'Untertitel', value: report.stats.subtitlesImported, tone: 'text-teal-300' },
                  {
                    label: 'Hinweise',
                    value: report.issues.length,
                    tone: report.stats.errorsCount > 0 ? 'text-rose-300' : report.stats.warningsCount > 0 ? 'text-amber-300' : 'text-emerald-300',
                  },
                ].map((kpi) => (
                  <div key={kpi.label} className="studio-well rounded-xl px-2.5 py-2 text-center">
                    <div className={`font-mono text-base font-bold tabular-nums ${kpi.tone}`}>
                      {kpi.value}
                    </div>
                    <div className="text-[10px] text-zinc-500">{kpi.label}</div>
                  </div>
                ))}
              </div>

              {/* Missing media relinking panel */}
              {!isReportViewOnly && report.missingMedia.length > 0 && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Link2 className="h-4 w-4 text-amber-300" />
                      <span className="text-xs font-bold text-amber-100">
                        {report.missingMedia.length} externe Mediendatei(en) fehlen noch
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isRelinking}
                      onClick={() => batchMediaRef.current?.click()}
                      className="studio-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                    >
                      {isRelinking ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Dateien automatisch zuordnen…
                    </button>
                  </div>

                  {relinkStatus && (
                    <div className="rounded-lg bg-black/25 px-2.5 py-1.5 text-[11px] text-zinc-200">
                      {relinkStatus}
                    </div>
                  )}

                  <div className="max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {report.missingMedia.map((m) => (
                      <div
                        key={m.oldId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/25 px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {m.type === 'audio' ? (
                              <Music className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                            ) : (
                              <Film className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
                            )}
                            <span className="truncate font-semibold text-zinc-100">{m.name}</span>
                            {m.isTrec && (
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-200">
                                .trec → MP4 nötig
                              </span>
                            )}
                            {m.isImage && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                                Standbild
                              </span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[10px] text-zinc-500">
                            {m.usedInClips}× verwendet
                            {m.trackName ? ` · ${m.trackName}` : ''}
                            {m.firstStart !== undefined ? ` · ab ${formatTimecode(m.firstStart)}` : ''} · {m.originalPath}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isRelinking}
                          onClick={() => {
                            setSingleTargetOldId(m.oldId);
                            singleMediaRef.current?.click();
                          }}
                          className="studio-btn rounded-md px-2.5 py-1 text-[10px] font-semibold cursor-pointer"
                        >
                          Ersetzen
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* All embedded / linked indicator */}
              {!isReportViewOnly && report.missingMedia.length === 0 && report.project.media.length > 0 && (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 ring-1 ring-emerald-500/25">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>
                    Alle benötigten Mediendateien sind bereit
                    {report.stats.mediaEmbedded > 0 ? ` (${report.stats.mediaEmbedded} aus Bundle entpackt)` : ''}
                    {report.stats.mediaReused > 0 ? ` (${report.stats.mediaReused} aus Medienlager verknüpft)` : ''}.
                  </span>
                </div>
              )}

              {/* Detailed issues list */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `Alle (${report.issues.length})` },
                        { id: 'error', label: `Fehler (${report.stats.errorsCount})` },
                        { id: 'warning', label: `Warnungen (${report.stats.warningsCount})` },
                        { id: 'info', label: `Infos (${report.stats.infoCount})` },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setSevFilter(f.id)}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-semibold cursor-pointer ${
                          sevFilter === f.id ? 'studio-btn-active' : 'studio-btn'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      value={catFilter}
                      onChange={(e) => setCatFilter(e.target.value as 'all' | ImportIssueCategory)}
                      className="studio-well rounded-lg px-2 py-1 text-[10px] text-zinc-200 outline-none"
                    >
                      <option value="all">Alle Kategorien</option>
                      {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="studio-well flex items-center gap-1.5 rounded-lg px-2 py-1">
                      <Search className="h-3 w-3 text-zinc-500" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Suchen…"
                        className="w-28 bg-transparent text-[10px] text-zinc-200 outline-none placeholder:text-zinc-500"
                      />
                    </div>
                  </div>
                </div>

                {filteredIssues.length === 0 ? (
                  <div className="studio-well rounded-xl py-8 text-center text-xs text-zinc-400">
                    {report.issues.length === 0
                      ? 'Alles wurde sauber ohne Einschränkungen übernommen!'
                      : 'Keine Einträge für diesen Filter.'}
                  </div>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
                    {filteredIssues.map((iss: ImportIssue) => (
                      <div
                        key={iss.id}
                        className="studio-well space-y-1 rounded-xl px-3 py-2.5 text-[11px]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {renderSeverityBadge(iss.severity)}
                            <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-medium text-zinc-300">
                              {CATEGORY_LABELS[iss.category] || iss.category}
                            </span>
                            <span className="font-semibold text-zinc-100">{iss.feature}</span>
                          </div>
                          {(iss.trackName || iss.clipName || iss.startTime !== undefined) && (
                            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                              {iss.trackName && <span>{iss.trackName}</span>}
                              {iss.clipName && (
                                <span className="max-w-[140px] truncate text-zinc-300">
                                  · {iss.clipName}
                                </span>
                              )}
                              {iss.startTime !== undefined &&
                                (isReportViewOnly && onJumpToTime ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onJumpToTime(iss.startTime!);
                                      onClose();
                                    }}
                                    className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-1.5 py-0.5 text-indigo-200 hover:bg-indigo-500/30 cursor-pointer"
                                    title="Zu dieser Stelle springen"
                                  >
                                    <Clock className="h-2.5 w-2.5" />
                                    {formatTimecode(iss.startTime)}
                                    {iss.endTime !== undefined ? `–${formatTimecode(iss.endTime)}` : ''}
                                  </button>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded bg-white/[0.05] px-1.5 py-0.5 text-zinc-300">
                                    <Clock className="h-2.5 w-2.5" />
                                    {formatTimecode(iss.startTime)}
                                    {iss.endTime !== undefined ? `–${formatTimecode(iss.endTime)}` : ''}
                                  </span>
                                ))}
                            </div>
                          )}
                        </div>
                        <p className="text-[11px] leading-snug text-zinc-300">{iss.message}</p>
                        {iss.suggestion && (
                          <p className="text-[10px] leading-snug text-zinc-500">
                            Empfehlung: {iss.suggestion}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3">
          {!isReportViewOnly && report && unlinkedClipCount > 0 ? (
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={skipUnlinkedClips}
                onChange={(e) => setSkipUnlinkedClips(e.target.checked)}
                className="accent-[var(--qc-accent)]"
              />
              <span>
                {unlinkedClipCount} Clip(s) mit fehlender Datei überspringen (empfohlen)
              </span>
            </label>
          ) : (
            <div className="text-[11px] text-zinc-500">
              {isReportViewOnly
                ? 'Klicke auf einen Timecode, um direkt zu dieser Stelle in der Timeline zu springen.'
                : 'Das aktuelle Projekt bleibt im Undo-Verlauf erhalten.'}
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="studio-btn rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer"
            >
              {isReportViewOnly ? 'Schließen' : 'Abbrechen'}
            </button>
            {!isReportViewOnly && report && (
              <button
                type="button"
                disabled={isRelinking}
                onClick={handleConfirmApply}
                className="studio-btn-primary flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Projekt übernehmen
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
