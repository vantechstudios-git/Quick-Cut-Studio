import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AudioLines,
  Check,
  Film,
  Loader2,
  Music2,
  RefreshCw,
  Scissors,
  Sparkles,
  Volume2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { formatTimecode, getClipDuration } from '../catalog';
import type {
  AudioClip,
  ProjectState,
  TimelineClip,
  TimelineMarker,
  VideoClip,
} from '../types';

export type AutoCutMode = 'smart' | 'silence' | 'beats' | 'scenes' | 'rhythm' | 'audio-polish';
export type AutoCutScope = 'selected' | 'range' | 'all';

interface AutoCutModalProps {
  open: boolean;
  onClose: () => void;
  project: ProjectState;
  selectedClipIds: string[];
  onApplyAutoCut: (result: {
    clips: TimelineClip[];
    markers?: TimelineMarker[];
    summary: string;
  }) => void;
}

interface MediaAnalysis {
  duration: number;
  hasAudio: boolean;
  bins: number[];
  binsDb: number[];
  noiseFloorDb: number;
  peakDb: number;
  suggestedThresholdDb: number;
  beats: number[];
  bpm: number;
  scenes: number[];
}

interface DetectedRange {
  id: string;
  clipId: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  timelineEnd: number;
}

function computeSilenceRangesFromEnvelope(
  analysis: MediaAnalysis,
  trimStart: number,
  trimEnd: number,
  thresholdDb: number,
  minSilenceSec: number,
  paddingSec: number
): Array<{ start: number; end: number }> {
  const binsDb = analysis.binsDb;
  if (!binsDb.length || analysis.duration <= 0) return [];
  const binDur = analysis.duration / binsDb.length;

  const raw: Array<{ start: number; end: number }> = [];
  let inSilence = false;
  let sStart = 0;

  for (let i = 0; i < binsDb.length; i++) {
    const t0 = i * binDur;
    const t1 = Math.min(analysis.duration, (i + 1) * binDur);
    if (t1 <= trimStart || t0 >= trimEnd) {
      if (inSilence) {
        raw.push({ start: Math.max(trimStart, sStart), end: Math.min(trimEnd, t0) });
        inSilence = false;
      }
      continue;
    }
    const silent = binsDb[i] < thresholdDb;
    if (silent && !inSilence) {
      inSilence = true;
      sStart = Math.max(trimStart, t0);
    } else if (!silent && inSilence) {
      raw.push({ start: sStart, end: Math.min(trimEnd, t0) });
      inSilence = false;
    }
  }
  if (inSilence) {
    raw.push({ start: sStart, end: trimEnd });
  }

  const out: Array<{ start: number; end: number }> = [];
  for (const r of raw) {
    if (r.end - r.start < minSilenceSec) continue;
    const paddedStart = r.start + paddingSec;
    const paddedEnd = r.end - paddingSec;
    if (paddedEnd - paddedStart >= 0.14) {
      out.push({
        start: Number(paddedStart.toFixed(3)),
        end: Number(paddedEnd.toFixed(3)),
      });
    }
  }
  return out;
}

/**
 * Computes exact ripple shift for any timeline position given sorted removed gaps.
 */
function computeShiftedTime(
  time: number,
  gaps: Array<{ start: number; end: number }>
): number {
  let shift = 0;
  for (const g of gaps) {
    if (g.end <= time + 0.001) {
      shift += g.end - g.start;
    } else if (g.start < time) {
      shift += time - g.start;
    }
  }
  return Math.max(0, Math.round((time - shift) * 100) / 100);
}

export const AutoCutModal: React.FC<AutoCutModalProps> = ({
  open,
  onClose,
  project,
  selectedClipIds,
  onApplyAutoCut,
}) => {
  const hasRange =
    project.inPoint != null &&
    project.outPoint != null &&
    project.outPoint > project.inPoint + 0.25;

  const [mode, setMode] = useState<AutoCutMode>('smart');
  const [scope, setScope] = useState<AutoCutScope>(
    selectedClipIds.length > 0 ? 'selected' : hasRange ? 'range' : 'all'
  );
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');

  // Cached per-file analysis
  const [analysisMap, setAnalysisMap] = useState<Record<string, MediaAnalysis>>({});
  // Individual cut IDs the user chose to KEEP instead of cut
  const [keptRangeIds, setKeptRangeIds] = useState<Set<string>>(() => new Set());

  // Smart / Silence params
  const [noiseDb, setNoiseDb] = useState(-32);
  const [minSilenceSec, setMinSilenceSec] = useState(0.38);
  const [paddingSec, setPaddingSec] = useState(0.07);
  const [minSpeechSec, setMinSpeechSec] = useState(0.25);
  const [rippleClose, setRippleClose] = useState(true);
  const [syncAllTracks, setSyncAllTracks] = useState(true);
  const [autoPunchZoom, setAutoPunchZoom] = useState(true);
  const [punchZoomScale, setPunchZoomScale] = useState(1.1);
  const [smoothFades, setSmoothFades] = useState(true);

  // Beat params
  const [beatSensitivity, setBeatSensitivity] = useState(1.25);
  const [beatMinInterval, setBeatMinInterval] = useState(0.42);
  const [beatSplitClips, setBeatSplitClips] = useState(true);
  const [beatAddMarkers, setBeatAddMarkers] = useState(true);
  const [beatEveryN, setBeatEveryN] = useState(2);

  // Scene params
  const [sceneThreshold, setSceneThreshold] = useState(0.28);
  const [sceneMinGap, setSceneMinGap] = useState(0.6);

  // Rhythm params
  const [rhythmInterval, setRhythmInterval] = useState(1.8);
  const [rhythmPattern, setRhythmPattern] = useState<'even' | 'accelerate' | 'reels'>('reels');
  const [rhythmPunchZoom, setRhythmPunchZoom] = useState(true);

  // Audio polish params
  const [polishDenoise, setPolishDenoise] = useState(0.45);
  const [polishDeesser, setPolishDeesser] = useState(0.35);
  const [polishVoiceBoost, setPolishVoiceBoost] = useState(true);
  const [polishCompressor, setPolishCompressor] = useState(true);
  const [polishHighPass, setPolishHighPass] = useState(true);

  const mediaMap = useMemo(() => new Map(project.media.map((m) => [m.id, m])), [project.media]);

  const targetClips = useMemo(() => {
    const nonAdj = project.clips.filter((c) => !(c.kind === 'video' && c.isAdjustmentLayer));
    if (scope === 'selected' && selectedClipIds.length > 0) {
      const idSet = new Set(selectedClipIds);
      return nonAdj.filter((c) => idSet.has(c.id));
    }
    if (scope === 'range' && hasRange) {
      const rStart = project.inPoint!;
      const rEnd = project.outPoint!;
      return nonAdj.filter((c) => c.start + getClipDuration(c) > rStart && c.start < rEnd);
    }
    return nonAdj;
  }, [project.clips, project.inPoint, project.outPoint, scope, selectedClipIds, hasRange]);

  // Primary clip used for interactive waveform inspection
  const primaryClip = useMemo(() => {
    if (mode === 'beats') {
      return (
        targetClips.find((c) => c.kind === 'audio' && mediaMap.get(c.mediaId)?.hasAudio) ??
        project.clips.find((c) => c.kind === 'audio' && mediaMap.get(c.mediaId)?.hasAudio) ??
        targetClips.find((c) => mediaMap.get(c.mediaId)?.hasAudio) ??
        targetClips[0]
      );
    }
    return (
      targetClips.find((c) => c.kind === 'video' && mediaMap.get(c.mediaId)?.hasAudio) ??
      targetClips.find((c) => mediaMap.get(c.mediaId)?.hasAudio) ??
      targetClips.find((c) => c.kind === 'video') ??
      targetClips[0]
    );
  }, [mode, targetClips, project.clips, mediaMap]);

  const primaryAsset = primaryClip ? mediaMap.get(primaryClip.mediaId) : undefined;
  const primaryAnalysis = primaryAsset ? analysisMap[primaryAsset.serverFile] : undefined;

  const analyzeAsset = useCallback(
    async (serverFile: string, includeScenes: boolean, autoApplyThreshold = false) => {
      setAnalyzing(true);
      setError(null);
      try {
        const res = await fetch(`/api/media/${encodeURIComponent(serverFile)}/analyze-autocut`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            includeScenes,
            sceneThreshold,
            sceneMinGap,
            beatSensitivity,
            beatMinInterval,
          }),
        });
        const data = (await res.json()) as MediaAnalysis & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Analyse fehlgeschlagen.');
        setAnalysisMap((prev) => ({ ...prev, [serverFile]: data }));
        if (autoApplyThreshold && data.hasAudio && Number.isFinite(data.suggestedThresholdDb)) {
          setNoiseDb(Math.round(data.suggestedThresholdDb));
        }
        return data;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Analyse fehlgeschlagen.');
        return null;
      } finally {
        setAnalyzing(false);
      }
    },
    [sceneThreshold, sceneMinGap, beatSensitivity, beatMinInterval]
  );

  // Auto-analyze primary clip when modal opens so user immediately gets live waveform & smart threshold!
  useEffect(() => {
    if (!open || !primaryAsset) return;
    if (!analysisMap[primaryAsset.serverFile]) {
      void analyzeAsset(primaryAsset.serverFile, mode === 'scenes', true);
    }
  }, [open, primaryAsset, analysisMap, analyzeAsset, mode]);

  // Reset user overrides when threshold/duration changes meaningfully
  useEffect(() => {
    setKeptRangeIds(new Set());
  }, [noiseDb, minSilenceSec, paddingSec]);

  // Live preview silence ranges across the primary clip (instant 60fps recalculation!)
  const primarySilenceRanges = useMemo<DetectedRange[]>(() => {
    if (!primaryClip || !primaryAnalysis || !primaryAnalysis.hasAudio) return [];
    const speed = Math.max(0.25, primaryClip.speed || 1);
    const silences = computeSilenceRangesFromEnvelope(
      primaryAnalysis,
      primaryClip.trimStart,
      primaryClip.trimEnd,
      noiseDb,
      minSilenceSec,
      paddingSec
    );
    return silences.map((s, idx) => ({
      id: `${primaryClip.id}_sil_${idx}`,
      clipId: primaryClip.id,
      sourceStart: s.start,
      sourceEnd: s.end,
      timelineStart: primaryClip.start + (s.start - primaryClip.trimStart) / speed,
      timelineEnd: primaryClip.start + (s.end - primaryClip.trimStart) / speed,
    }));
  }, [primaryClip, primaryAnalysis, noiseDb, minSilenceSec, paddingSec]);

  const activeCutRanges = useMemo(
    () => primarySilenceRanges.filter((r) => !keptRangeIds.has(r.id)),
    [primarySilenceRanges, keptRangeIds]
  );

  const previewStats = useMemo(() => {
    if (!primaryClip) return null;
    const origDur = getClipDuration(primaryClip);
    const saved = activeCutRanges.reduce((acc, r) => acc + Math.max(0, r.timelineEnd - r.timelineStart), 0);
    const pct = origDur > 0.01 ? Math.round((saved / origDur) * 100) : 0;
    return {
      origDur,
      newDur: Math.max(0, origDur - saved),
      saved,
      pct,
      cutCount: activeCutRanges.length,
    };
  }, [primaryClip, activeCutRanges]);

  if (!open) return null;

  const makeCloneId = () => `ac_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const toggleRangeKeep = (id: string) => {
    setKeptRangeIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runSmartOrSilenceCut = async (enableSmartExtras: boolean) => {
    const activeSet = new Set(targetClips.map((c) => c.id));
    const candidates = project.clips.filter(
      (c) => activeSet.has(c.id) && mediaMap.get(c.mediaId)?.hasAudio
    );
    if (candidates.length === 0) {
      throw new Error('Keine Clips mit Audiospur in der gewählten Sektion gefunden.');
    }

    // Ensure every candidate media file has an envelope analysis
    const localCache: Record<string, MediaAnalysis> = { ...analysisMap };
    for (const clip of candidates) {
      const asset = mediaMap.get(clip.mediaId)!;
      if (!localCache[asset.serverFile]) {
        setStatusMsg(`Analysiere Wellenform von „${clip.name}“…`);
        const analyzed = await analyzeAsset(asset.serverFile, false, false);
        if (analyzed) localCache[asset.serverFile] = analyzed;
      }
    }

    const removedGaps: Array<{ start: number; end: number }> = [];
    const nextClips: TimelineClip[] = [];
    let removedCount = 0;
    let totalSavedSec = 0;
    let punchCounter = 0;

    for (const clip of project.clips) {
      if (!activeSet.has(clip.id)) {
        nextClips.push(clip);
        continue;
      }
      const asset = mediaMap.get(clip.mediaId);
      const analysis = asset ? localCache[asset.serverFile] : undefined;
      if (!asset?.hasAudio || !analysis?.hasAudio) {
        nextClips.push(clip);
        continue;
      }

      const speed = Math.max(0.25, clip.speed || 1);
      const silences = computeSilenceRangesFromEnvelope(
        analysis,
        clip.trimStart,
        clip.trimEnd,
        noiseDb,
        minSilenceSec,
        paddingSec
      );

      // Build keep segments while respecting user overrides (keptRangeIds) and minSpeechSec
      const keepRanges: Array<{ ts: number; te: number }> = [];
      let cursor = clip.trimStart;

      silences.forEach((s, idx) => {
        const rangeId = `${clip.id}_sil_${idx}`;
        if (keptRangeIds.has(rangeId)) return; // user kept this pause!
        if (s.end <= s.start + 0.08) return;
        if (s.start > cursor + Math.max(0.08, minSpeechSec * speed)) {
          keepRanges.push({ ts: cursor, te: s.start });
        } else if (s.start > cursor) {
          // Very short blip before silence -> fold into previous segment if exists
          if (keepRanges.length > 0) keepRanges[keepRanges.length - 1].te = s.start;
          else keepRanges.push({ ts: cursor, te: s.start });
        }
        removedCount++;
        const tlS = clip.start + (s.start - clip.trimStart) / speed;
        const tlE = clip.start + (s.end - clip.trimStart) / speed;
        totalSavedSec += tlE - tlS;
        removedGaps.push({ start: tlS, end: tlE });
        cursor = Math.max(cursor, s.end);
      });

      if (clip.trimEnd > cursor + 0.08) {
        keepRanges.push({ ts: cursor, te: clip.trimEnd });
      }
      if (keepRanges.length === 0) {
        nextClips.push(clip);
        continue;
      }

      for (let i = 0; i < keepRanges.length; i++) {
        const r = keepRanges[i];
        const segStart = clip.start + (r.ts - clip.trimStart) / speed;
        const applyPunch =
          enableSmartExtras &&
          autoPunchZoom &&
          clip.kind === 'video' &&
          punchCounter % 2 === 1;
        if (clip.kind === 'video') punchCounter++;

        const fadeVal = smoothFades ? 0.035 : 0;
        const baseClip = {
          ...clip,
          id: i === 0 ? clip.id : makeCloneId(),
          start: Math.round(segStart * 100) / 100,
          trimStart: Math.round(r.ts * 100) / 100,
          trimEnd: Math.round(r.te * 100) / 100,
          fadeInSec: i > 0 ? Math.max(clip.fadeInSec || 0, fadeVal) : clip.fadeInSec,
          fadeOutSec: i < keepRanges.length - 1 ? Math.max(clip.fadeOutSec || 0, fadeVal) : clip.fadeOutSec,
        };

        if (applyPunch && clip.kind === 'video') {
          const v = baseClip as VideoClip;
          v.scale = Math.min(2.5, Math.round((v.scale || 1) * punchZoomScale * 100) / 100);
        }
        nextClips.push(baseClip);
      }
    }

    if (removedCount === 0) {
      throw new Error('Keine ausreichend langen Stillen gefunden. Klicke „Auto-Pegel“ oder schiebe den Schwellwert höher.');
    }

    // Properly ripple-shift subsequent clips (fixes the old unused processedTrackShifts bug!)
    let finalClips = nextClips;
    let finalMarkers = project.markers;
    if (rippleClose && removedGaps.length > 0) {
      // Merge overlapping gaps across tracks so we never double-shift
      const sortedGaps = [...removedGaps].sort((a, b) => a.start - b.start);
      const mergedGaps: Array<{ start: number; end: number }> = [];
      for (const g of sortedGaps) {
        if (mergedGaps.length === 0 || g.start > mergedGaps[mergedGaps.length - 1].end) {
          mergedGaps.push({ ...g });
        } else {
          mergedGaps[mergedGaps.length - 1].end = Math.max(mergedGaps[mergedGaps.length - 1].end, g.end);
        }
      }
      const editedTracks = new Set(candidates.map((c) => c.trackId));
      finalClips = nextClips.map((c) => {
        if (!syncAllTracks && !editedTracks.has(c.trackId)) return c;
        return {
          ...c,
          start: computeShiftedTime(c.start, mergedGaps),
        };
      });
      if (syncAllTracks && project.markers && project.markers.length > 0) {
        finalMarkers = project.markers.map((m) => ({
          ...m,
          time: computeShiftedTime(m.time, mergedGaps),
        }));
      }
    }

    const extras = [
      enableSmartExtras && autoPunchZoom ? 'Punch-Zooms' : null,
      smoothFades ? 'Anti-Klick-Fades' : null,
      rippleClose ? 'Ripple' : null,
    ].filter(Boolean);

    onApplyAutoCut({
      clips: finalClips,
      markers: finalMarkers,
      summary: `${removedCount} Pausen entfernt (−${totalSavedSec.toFixed(1)}s)${extras.length ? ` · ${extras.join(', ')}` : ''}.`,
    });
    onClose();
  };

  const runBeatCut = async () => {
    const audioCandidate =
      targetClips.find((c) => c.kind === 'audio' && mediaMap.get(c.mediaId)?.hasAudio) ??
      project.clips.find((c) => c.kind === 'audio' && mediaMap.get(c.mediaId)?.hasAudio) ??
      targetClips.find((c) => mediaMap.get(c.mediaId)?.hasAudio);
    if (!audioCandidate) {
      throw new Error('Keine Audiospur für die Beat-Erkennung gefunden.');
    }
    const asset = mediaMap.get(audioCandidate.mediaId)!;
    setStatusMsg(`Erkenne Beats in „${audioCandidate.name}“…`);

    const analysis = await analyzeAsset(asset.serverFile, false, false);
    if (!analysis) throw new Error('Beat-Erkennung fehlgeschlagen.');

    const speed = Math.max(0.25, audioCandidate.speed || 1);
    const rawBeats: number[] = (analysis.beats || [])
      .filter((b) => b >= audioCandidate.trimStart && b <= audioCandidate.trimEnd)
      .map((b) => audioCandidate.start + (b - audioCandidate.trimStart) / speed);

    const pickedBeats = rawBeats.filter((_b, idx) => idx % Math.max(1, beatEveryN) === 0);
    if (pickedBeats.length === 0) {
      throw new Error('Keine eindeutigen Beats erkannt. Erhöhe die Empfindlichkeit.');
    }

    const nextMarkers: TimelineMarker[] = beatAddMarkers
      ? [
          ...(project.markers ?? []),
          ...pickedBeats.slice(0, 80).map((t, i) => ({
            id: `mk_beat_${Date.now()}_${i}`,
            time: Math.round(t * 100) / 100,
            color: 'cyan' as const,
            label: `Beat ${i + 1}`,
          })),
        ]
      : project.markers ?? [];

    let nextClips = project.clips;
    let splitCount = 0;
    if (beatSplitClips) {
      const targetIds = new Set(targetClips.filter((c) => c.kind === 'video').map((c) => c.id));
      nextClips = [];
      for (const clip of project.clips) {
        if (clip.kind !== 'video' || !targetIds.has(clip.id)) {
          nextClips.push(clip);
          continue;
        }
        const dur = getClipDuration(clip);
        const cuts = pickedBeats.filter((b) => b > clip.start + 0.18 && b < clip.start + dur - 0.18);
        if (cuts.length === 0) {
          nextClips.push(clip);
          continue;
        }
        const points = [clip.start, ...cuts, clip.start + dur];
        const cSpeed = Math.max(0.25, clip.speed || 1);
        for (let i = 0; i < points.length - 1; i++) {
          const segStart = points[i];
          const segEnd = points[i + 1];
          const ts = clip.trimStart + (segStart - clip.start) * cSpeed;
          const te = clip.trimStart + (segEnd - clip.start) * cSpeed;
          nextClips.push({
            ...clip,
            id: i === 0 ? clip.id : makeCloneId(),
            start: Math.round(segStart * 100) / 100,
            trimStart: Math.round(ts * 100) / 100,
            trimEnd: Math.round(te * 100) / 100,
          });
          if (i > 0) splitCount++;
        }
      }
    }

    onApplyAutoCut({
      clips: nextClips,
      markers: nextMarkers,
      summary: `${pickedBeats.length} Beats erkannt${analysis.bpm ? ` (~${analysis.bpm} BPM)` : ''}${splitCount ? ` · ${splitCount} Schnitte gesetzt` : ''}.`,
    });
    onClose();
  };

  const runSceneCut = async () => {
    const activeSet = new Set(targetClips.filter((c) => c.kind === 'video').map((c) => c.id));
    if (activeSet.size === 0) {
      throw new Error('Keine Videoclips in der gewählten Sektion gefunden.');
    }
    const nextClips: TimelineClip[] = [];
    let splitCount = 0;

    for (const clip of project.clips) {
      if (clip.kind !== 'video' || !activeSet.has(clip.id)) {
        nextClips.push(clip);
        continue;
      }
      const asset = mediaMap.get(clip.mediaId);
      if (!asset || asset.type !== 'video') {
        nextClips.push(clip);
        continue;
      }
      setStatusMsg(`Suche Szenenwechsel in „${clip.name}“…`);
      const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/detect-scenes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ threshold: sceneThreshold, minGap: sceneMinGap }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Szenen-Erkennung fehlgeschlagen.');

      const rawCuts: number[] = (data.cuts || []).filter(
        (t: number) => t > clip.trimStart + 0.2 && t < clip.trimEnd - 0.2
      );
      if (rawCuts.length === 0) {
        nextClips.push(clip);
        continue;
      }
      const points = [clip.trimStart, ...rawCuts, clip.trimEnd];
      const speed = Math.max(0.25, clip.speed || 1);
      for (let i = 0; i < points.length - 1; i++) {
        const ts = points[i];
        const te = points[i + 1];
        nextClips.push({
          ...clip,
          id: i === 0 ? clip.id : makeCloneId(),
          start: Math.round((clip.start + (ts - clip.trimStart) / speed) * 100) / 100,
          trimStart: Math.round(ts * 100) / 100,
          trimEnd: Math.round(te * 100) / 100,
        });
        if (i > 0) splitCount++;
      }
    }

    if (splitCount === 0) {
      throw new Error('Keine harten Szenenwechsel gefunden. Senke den Schwellenwert (z.B. 0.18).');
    }

    onApplyAutoCut({
      clips: nextClips,
      summary: `${splitCount} automatische Szenenschnitte gesetzt.`,
    });
    onClose();
  };

  const runRhythmCut = () => {
    const activeSet = new Set(targetClips.filter((c) => c.kind === 'video').map((c) => c.id));
    if (activeSet.size === 0) {
      throw new Error('Keine Videoclips in der gewählten Sektion gefunden.');
    }
    const nextClips: TimelineClip[] = [];
    let splitCount = 0;

    for (const clip of project.clips) {
      if (clip.kind !== 'video' || !activeSet.has(clip.id)) {
        nextClips.push(clip);
        continue;
      }
      const dur = getClipDuration(clip);
      if (dur < 1.0) {
        nextClips.push(clip);
        continue;
      }
      const speed = Math.max(0.25, clip.speed || 1);
      const cutOffsets: number[] = [0];
      let t = 0;
      let stepIdx = 0;
      while (t < dur - 0.5) {
        let step = rhythmInterval;
        if (rhythmPattern === 'accelerate') {
          step = Math.max(0.55, rhythmInterval * Math.pow(0.84, stepIdx));
        } else if (rhythmPattern === 'reels') {
          const seq = [1.8, 1.1, 1.4, 0.9, 2.2];
          step = (seq[stepIdx % seq.length] * rhythmInterval) / 2.0;
        }
        t += step;
        if (t < dur - 0.35) {
          cutOffsets.push(t);
          stepIdx++;
        }
      }
      if (cutOffsets.length <= 1) {
        nextClips.push(clip);
        continue;
      }
      cutOffsets.push(dur);
      for (let i = 0; i < cutOffsets.length - 1; i++) {
        const s0 = cutOffsets[i];
        const s1 = cutOffsets[i + 1];
        const isPunch = rhythmPunchZoom && i % 2 === 1;
        const vClip = clip as VideoClip;
        nextClips.push({
          ...vClip,
          id: i === 0 ? vClip.id : makeCloneId(),
          start: Math.round((vClip.start + s0) * 100) / 100,
          trimStart: Math.round((vClip.trimStart + s0 * speed) * 100) / 100,
          trimEnd: Math.round((vClip.trimStart + s1 * speed) * 100) / 100,
          scale: isPunch ? Math.min(2.5, Math.round((vClip.scale || 1) * 1.12 * 100) / 100) : vClip.scale,
        });
        if (i > 0) splitCount++;
      }
    }

    onApplyAutoCut({
      clips: nextClips,
      summary: `${splitCount} Rhythmus-Schnitte${rhythmPunchZoom ? ' + Punch-In Zooms' : ''} erzeugt.`,
    });
    onClose();
  };

  const runAudioPolish = () => {
    const activeSet = new Set(targetClips.map((c) => c.id));
    let count = 0;
    const nextClips = project.clips.map((c) => {
      if (!activeSet.has(c.id)) return c;
      const asset = mediaMap.get(c.mediaId);
      if (!asset?.hasAudio) return c;
      count++;
      const existing = c.audioFx ?? {
        pan: 0,
        bass: 0,
        mid: 0,
        treble: 0,
        pitch: 0,
        compressor: false,
        voiceEnhance: false,
        highPass: false,
        echo: 0,
        reverb: 0,
      };
      return {
        ...c,
        audioFx: {
          ...existing,
          denoise: polishDenoise,
          deesser: polishDeesser,
          voiceEnhance: polishVoiceBoost,
          compressor: polishCompressor,
          highPass: polishHighPass,
          preset: 'auto-polish',
        },
      } as VideoClip | AudioClip;
    });
    if (count === 0) {
      throw new Error('Keine Audioclips in der gewählten Sektion gefunden.');
    }
    onApplyAutoCut({
      clips: nextClips,
      summary: `Sprach-Polish auf ${count} Clips angewendet (Denoise, De-Esser, Kompressor).`,
    });
    onClose();
  };

  const handleRun = async () => {
    setError(null);
    setBusy(true);
    setStatusMsg('Starte Studio-Schnitt…');
    try {
      if (mode === 'smart') await runSmartOrSilenceCut(true);
      else if (mode === 'silence') await runSmartOrSilenceCut(false);
      else if (mode === 'beats') await runBeatCut();
      else if (mode === 'scenes') await runSceneCut();
      else if (mode === 'rhythm') runRhythmCut();
      else runAudioPolish();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Automatisierung fehlgeschlagen.');
    } finally {
      setBusy(false);
      setStatusMsg('');
    }
  };

  const MODES: Array<{ id: AutoCutMode; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'smart', label: 'Smart-Cut', desc: 'Stille raus + Punch-Zooms + Fades', icon: <Sparkles className="h-4 w-4 text-amber-300" /> },
    { id: 'silence', label: 'Stille entfernen', desc: 'Nur Pausen sauber herausschneiden', icon: <AudioLines className="h-4 w-4" /> },
    { id: 'beats', label: 'Beat-Sync Schnitt', desc: 'Beats finden & taktsynchron schneiden', icon: <Music2 className="h-4 w-4" /> },
    { id: 'scenes', label: 'Szenenwechsel', desc: 'Rohmaterial an Bildsprüngen trennen', icon: <Film className="h-4 w-4" /> },
    { id: 'rhythm', label: 'Rhythmus / Jump-Cut', desc: 'Dynamische Cuts + Punch-In Zooms', icon: <Zap className="h-4 w-4" /> },
    { id: 'audio-polish', label: 'Audio-Polish', desc: 'Denoise, De-Esser & Sprach-Kompressor', icon: <Volume2 className="h-4 w-4" /> },
  ];

  const showWaveform = (mode === 'smart' || mode === 'silence' || mode === 'beats' || mode === 'scenes') && primaryClip;
  const clipSpan = primaryClip ? Math.max(0.1, primaryClip.trimEnd - primaryClip.trimStart) : 1;
  const dbNormY = (db: number) => Math.max(0, Math.min(100, ((0 - db) / 70) * 100));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="studio-panel flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12121a] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--qc-accent)]/20 text-[var(--qc-accent)]">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Auto-Schnitt-Studio</h2>
              <p className="text-[11px] text-zinc-400">
                Echte Wellenform-Vorschau, interaktive Schnittauswahl & synchroner Ripple-Schnitt.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="studio-btn rounded-lg p-1.5 text-zinc-400 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[210px_1fr] overflow-hidden">
          {/* Left mode sidebar */}
          <div className="space-y-1 overflow-y-auto border-r border-white/8 bg-[#0e0e15] p-3">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  setError(null);
                  if (m.id === 'scenes' && primaryAsset && !analysisMap[primaryAsset.serverFile]?.scenes?.length) {
                    void analyzeAsset(primaryAsset.serverFile, true, false);
                  }
                }}
                className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition cursor-pointer ${
                  mode === m.id ? 'studio-btn-active text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200'
                }`}
              >
                <span className="mt-0.5 shrink-0">{m.icon}</span>
                <span>
                  <span className="block text-xs font-semibold leading-tight">{m.label}</span>
                  <span className="block text-[10px] leading-snug text-zinc-500">{m.desc}</span>
                </span>
              </button>
            ))}
          </div>

          {/* Right studio workspace */}
          <div className="flex min-h-0 flex-col gap-3.5 overflow-y-auto p-5">
            {/* Scope & refresh bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: 'selected', label: `Auswahl (${selectedClipIds.length})`, disabled: selectedClipIds.length === 0 },
                    { id: 'range', label: 'In/Out', disabled: !hasRange },
                    { id: 'all', label: 'Alle Clips', disabled: false },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={s.disabled}
                    onClick={() => setScope(s.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      s.disabled
                        ? 'cursor-not-allowed bg-white/[0.02] text-zinc-600'
                        : scope === s.id
                          ? 'studio-btn-active cursor-pointer text-white'
                          : 'studio-btn cursor-pointer text-zinc-400'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {primaryAsset && (
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => void analyzeAsset(primaryAsset.serverFile, mode === 'scenes', true)}
                  className="studio-btn flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10.5px] font-semibold text-zinc-200 cursor-pointer disabled:opacity-50"
                >
                  {analyzing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                  {primaryAnalysis ? 'Neu analysieren' : 'Analysieren'}
                </button>
              )}
            </div>

            {/* Interactive Live Waveform & Cut Preview */}
            {showWaveform && (
              <div className="rounded-xl border border-white/10 bg-[#09090e] p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-semibold text-zinc-200 truncate max-w-xs">
                    Vorschau: {primaryClip.name}
                  </span>
                  {primaryAnalysis && (mode === 'smart' || mode === 'silence') && previewStats && (
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-zinc-400">
                        {formatTimecode(previewStats.origDur)} → <strong className="text-emerald-400">{formatTimecode(previewStats.newDur)}</strong>
                      </span>
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300 font-semibold">
                        −{previewStats.saved.toFixed(1)}s ({previewStats.pct}%)
                      </span>
                      <span className="text-zinc-400">{previewStats.cutCount} Schnitte</span>
                    </div>
                  )}
                  {primaryAnalysis && mode === 'beats' && (
                    <span className="font-mono text-cyan-300">
                      {primaryAnalysis.beats.length} Beats · ~{primaryAnalysis.bpm || '—'} BPM
                    </span>
                  )}
                  {primaryAnalysis && mode === 'scenes' && (
                    <span className="font-mono text-amber-300">
                      {primaryAnalysis.scenes.length} Szenenwechsel erkannt
                    </span>
                  )}
                </div>

                {analyzing && !primaryAnalysis ? (
                  <div className="flex h-24 items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--qc-accent)]" />
                    Analysiere echte Audiodaten per FFmpeg…
                  </div>
                ) : primaryAnalysis ? (
                  <>
                    <div className="relative h-24 w-full overflow-hidden rounded-lg bg-black/70 select-none">
                      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
                        {/* Cut vs Keep shaded regions */}
                        {(mode === 'smart' || mode === 'silence') &&
                          primarySilenceRanges.map((r) => {
                            const x0 = ((r.sourceStart - primaryClip.trimStart) / clipSpan) * 100;
                            const w = ((r.sourceEnd - r.sourceStart) / clipSpan) * 100;
                            const kept = keptRangeIds.has(r.id);
                            return (
                              <rect
                                key={r.id}
                                x={x0}
                                y={0}
                                width={Math.max(0.4, w)}
                                height={100}
                                fill={kept ? 'rgba(16,185,129,0.22)' : 'rgba(244,63,94,0.38)'}
                                className="cursor-pointer transition-colors hover:opacity-90"
                                onClick={() => toggleRangeKeep(r.id)}
                              >
                                <title>
                                  {kept ? 'Wird BEHALTEN' : 'Wird ENTFERNT'} ({(r.sourceEnd - r.sourceStart).toFixed(2)}s) — Klicken zum Umschalten
                                </title>
                              </rect>
                            );
                          })}

                        {/* Waveform energy bars */}
                        {primaryAnalysis.bins.map((amp, i) => {
                          const tMid = ((i + 0.5) / primaryAnalysis.bins.length) * primaryAnalysis.duration;
                          if (tMid < primaryClip.trimStart || tMid > primaryClip.trimEnd) return null;
                          const x = ((tMid - primaryClip.trimStart) / clipSpan) * 100;
                          const barH = Math.max(2, amp * 86);
                          const isBelow = (primaryAnalysis.binsDb[i] ?? -70) < noiseDb;
                          return (
                            <rect
                              key={i}
                              x={x}
                              y={50 - barH / 2}
                              width={0.45}
                              height={barH}
                              fill={
                                (mode === 'smart' || mode === 'silence') && isBelow
                                  ? 'rgba(244,63,94,0.55)'
                                  : 'rgba(161,161,170,0.85)'
                              }
                            />
                          );
                        })}

                        {/* Threshold guide line */}
                        {(mode === 'smart' || mode === 'silence') && (
                          <line
                            x1={0}
                            x2={100}
                            y1={dbNormY(noiseDb)}
                            y2={dbNormY(noiseDb)}
                            stroke="#fbbf24"
                            strokeWidth="0.7"
                            strokeDasharray="2 1.5"
                          />
                        )}

                        {/* Beat markers */}
                        {mode === 'beats' &&
                          primaryAnalysis.beats
                            .filter((b) => b >= primaryClip.trimStart && b <= primaryClip.trimEnd)
                            .map((b, i) => {
                              const x = ((b - primaryClip.trimStart) / clipSpan) * 100;
                              return (
                                <line
                                  key={i}
                                  x1={x}
                                  x2={x}
                                  y1={0}
                                  y2={100}
                                  stroke="#22d3ee"
                                  strokeWidth="0.55"
                                  opacity={i % Math.max(1, beatEveryN) === 0 ? 0.95 : 0.25}
                                />
                              );
                            })}

                        {/* Scene markers */}
                        {mode === 'scenes' &&
                          primaryAnalysis.scenes
                            .filter((s) => s >= primaryClip.trimStart && s <= primaryClip.trimEnd)
                            .map((s, i) => {
                              const x = ((s - primaryClip.trimStart) / clipSpan) * 100;
                              return (
                                <line
                                  key={i}
                                  x1={x}
                                  x2={x}
                                  y1={0}
                                  y2={100}
                                  stroke="#f59e0b"
                                  strokeWidth="0.8"
                                />
                              );
                            })}
                      </svg>
                    </div>

                    {/* Interactive silence cut chips */}
                    {(mode === 'smart' || mode === 'silence') && primarySilenceRanges.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1 max-h-20 overflow-y-auto pt-0.5">
                        {primarySilenceRanges.map((r, idx) => {
                          const kept = keptRangeIds.has(r.id);
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => toggleRangeKeep(r.id)}
                              className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] transition cursor-pointer ${
                                kept
                                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                                  : 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/30'
                              }`}
                              title="Klicken, um diese Pause zu behalten oder zu entfernen"
                            >
                              {kept ? <Check className="h-2.5 w-2.5" /> : <Scissors className="h-2.5 w-2.5" />}
                              #{idx + 1} {formatTimecode(r.sourceStart)} ({(r.sourceEnd - r.sourceStart).toFixed(1)}s)
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {(mode === 'smart' || mode === 'silence') && (
                      <div className="flex items-center justify-between text-[10px] text-zinc-500">
                        <span>Grundrauschen: {primaryAnalysis.noiseFloorDb} dB · Peak: {primaryAnalysis.peakDb} dB</span>
                        <span>Klicke auf rote Blöcke, um einzelne Pausen zu behalten</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex h-20 items-center justify-center text-xs text-zinc-500">
                    Klicke „Analysieren“, um die Wellenform zu laden.
                  </div>
                )}
              </div>
            )}

            {/* Controls for Smart & Silence */}
            {(mode === 'smart' || mode === 'silence') && (
              <div className="space-y-3">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <RangeRow label="Lautstärke-Schwelle (Stille unter)" value={`${noiseDb} dB`} min={-60} max={-12} step={1} num={noiseDb} onChange={setNoiseDb} />
                  </div>
                  {primaryAnalysis?.hasAudio && (
                    <button
                      type="button"
                      onClick={() => setNoiseDb(Math.round(primaryAnalysis.suggestedThresholdDb))}
                      className="studio-btn shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-semibold text-amber-300 cursor-pointer"
                      title="Automatisch anhand des Grundrauschens berechnen"
                    >
                      Auto ({Math.round(primaryAnalysis.suggestedThresholdDb)} dB)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <RangeRow label="Min. Pausenlänge" value={`${minSilenceSec.toFixed(2)}s`} min={0.15} max={2.0} step={0.05} num={minSilenceSec} onChange={setMinSilenceSec} />
                  <RangeRow label="Atempuffer" value={`${Math.round(paddingSec * 1000)}ms`} min={0} max={0.3} step={0.01} num={paddingSec} onChange={setPaddingSec} />
                  <RangeRow label="Min. Wortlänge" value={`${Math.round(minSpeechSec * 1000)}ms`} min={0.05} max={0.8} step={0.05} num={minSpeechSec} onChange={setMinSpeechSec} />
                </div>

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={rippleClose} onChange={(e) => setRippleClose(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Lücken schließen (Ripple)
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={syncAllTracks} onChange={(e) => setSyncAllTracks(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Alle Spuren & Marker mitschieben
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={smoothFades} onChange={(e) => setSmoothFades(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Mini-Audio-Fades (gegen Knackser)
                  </label>
                </div>

                {mode === 'smart' && (
                  <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-2.5 flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-amber-200 cursor-pointer">
                      <input type="checkbox" checked={autoPunchZoom} onChange={(e) => setAutoPunchZoom(e.target.checked)} className="accent-amber-400" />
                      Auto Punch-In Zoom bei jedem 2. Jump-Cut
                    </label>
                    {autoPunchZoom && (
                      <div className="w-40">
                        <RangeRow
                          label="Zoom-Stärke"
                          value={`+${Math.round((punchZoomScale - 1) * 100)}%`}
                          min={1.04}
                          max={1.3}
                          step={0.01}
                          num={punchZoomScale}
                          onChange={setPunchZoomScale}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {mode === 'beats' && (
              <div className="space-y-3">
                <RangeRow label="Beat-Empfindlichkeit" value={beatSensitivity.toFixed(2)} min={0.4} max={2.2} step={0.05} num={beatSensitivity} onChange={setBeatSensitivity} />
                <RangeRow label="Mindestabstand" value={`${beatMinInterval.toFixed(2)} s`} min={0.25} max={2.0} step={0.05} num={beatMinInterval} onChange={setBeatMinInterval} />
                <RangeRow label="Schnitt alle N Beats" value={`alle ${beatEveryN}`} min={1} max={8} step={1} num={beatEveryN} onChange={setBeatEveryN} />
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={beatAddMarkers} onChange={(e) => setBeatAddMarkers(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Beat-Marker setzen
                  </label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={beatSplitClips} onChange={(e) => setBeatSplitClips(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Videoclips schneiden
                  </label>
                </div>
              </div>
            )}

            {mode === 'scenes' && (
              <div className="space-y-3">
                <RangeRow label="Szenen-Empfindlichkeit" value={sceneThreshold.toFixed(2)} min={0.1} max={0.75} step={0.02} num={sceneThreshold} onChange={setSceneThreshold} />
                <RangeRow label="Min. Clip-Abstand" value={`${sceneMinGap.toFixed(2)} s`} min={0.25} max={4.0} step={0.05} num={sceneMinGap} onChange={setSceneMinGap} />
                <p className="text-[11px] text-zinc-400">
                  Erkennt echte Bildsprünge per FFmpeg — klicke oben auf „Neu analysieren“, um neue Empfindlichkeit sofort in der Vorschau zu sehen.
                </p>
              </div>
            )}

            {mode === 'rhythm' && (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'even', label: 'Gleichmäßig' },
                      { id: 'reels', label: 'Reels-Groove' },
                      { id: 'accelerate', label: 'Steigernd' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setRhythmPattern(p.id)}
                      className={`rounded-lg py-1.5 text-[11px] font-semibold cursor-pointer ${
                        rhythmPattern === p.id ? 'studio-btn-active text-white' : 'studio-btn text-zinc-400'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <RangeRow label="Basis-Intervall" value={`${rhythmInterval.toFixed(1)} s`} min={0.6} max={6.0} step={0.1} num={rhythmInterval} onChange={setRhythmInterval} />
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input type="checkbox" checked={rhythmPunchZoom} onChange={(e) => setRhythmPunchZoom(e.target.checked)} className="accent-[var(--qc-accent)]" />
                  Wechselnder Punch-In Zoom (+12%) für lebendige Jump-Cuts
                </label>
              </div>
            )}

            {mode === 'audio-polish' && (
              <div className="space-y-3">
                <RangeRow label="Rauschunterdrückung (Denoise)" value={`${Math.round(polishDenoise * 100)}%`} min={0} max={1} step={0.05} num={polishDenoise} onChange={setPolishDenoise} />
                <RangeRow label="De-Esser (S-Laute dämpfen)" value={`${Math.round(polishDeesser * 100)}%`} min={0} max={1} step={0.05} num={polishDeesser} onChange={setPolishDeesser} />
                <div className="flex flex-wrap gap-3 pt-1">
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={polishHighPass} onChange={(e) => setPolishHighPass(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    High-Pass (90 Hz)
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={polishVoiceBoost} onChange={(e) => setPolishVoiceBoost(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Sprach-Boost
                  </label>
                  <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={polishCompressor} onChange={(e) => setPolishCompressor(e.target.checked)} className="accent-[var(--qc-accent)]" />
                    Kompressor
                  </label>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            {busy && statusMsg && (
              <div className="flex items-center gap-2 text-xs text-zinc-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--qc-accent)]" />
                {statusMsg}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/8 bg-[#0e0e15] px-5 py-3">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Sparkles className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
            {targetClips.length} Clip(s) · 100% Undo-fähig (Strg+Z)
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="studio-btn rounded-lg px-3 py-1.5 text-xs font-semibold text-zinc-300 cursor-pointer">
              Abbrechen
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleRun}
              className="flex items-center gap-1.5 rounded-lg bg-[var(--qc-accent)] px-4 py-1.5 text-xs font-semibold text-white shadow hover:brightness-110 disabled:opacity-50 cursor-pointer"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
              Jetzt anwenden
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const RangeRow: React.FC<{
  label: string;
  value: string;
  min: number;
  max: number;
  step: number;
  num: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, num, onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-zinc-300">{label}</span>
      <span className="font-mono text-zinc-400">{value}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={num}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-range w-full"
    />
  </div>
);
