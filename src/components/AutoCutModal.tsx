import React, { useMemo, useState } from 'react';
import {
  AudioLines,
  Film,
  Loader2,
  Music2,
  Scissors,
  Sparkles,
  Volume2,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { getClipDuration } from '../catalog';
import type {
  AudioClip,
  ProjectState,
  TimelineClip,
  TimelineMarker,
  VideoClip,
} from '../types';

export type AutoCutMode = 'silence' | 'beats' | 'scenes' | 'rhythm' | 'audio-polish';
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

  const [mode, setMode] = useState<AutoCutMode>('silence');
  const [scope, setScope] = useState<AutoCutScope>(
    selectedClipIds.length > 0 ? 'selected' : hasRange ? 'range' : 'all'
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');

  // Silence params
  const [noiseDb, setNoiseDb] = useState(-32);
  const [minSilenceSec, setMinSilenceSec] = useState(0.45);
  const [paddingSec, setPaddingSec] = useState(0.08);
  const [rippleClose, setRippleClose] = useState(true);

  // Beat params
  const [beatSensitivity, setBeatSensitivity] = useState(1.25);
  const [beatMinInterval, setBeatMinInterval] = useState(0.45);
  const [beatSplitClips, setBeatSplitClips] = useState(true);
  const [beatAddMarkers, setBeatAddMarkers] = useState(true);
  const [beatEveryN, setBeatEveryN] = useState(2);

  // Scene params
  const [sceneThreshold, setSceneThreshold] = useState(0.32);
  const [sceneMinGap, setSceneMinGap] = useState(0.6);

  // Rhythm params
  const [rhythmInterval, setRhythmInterval] = useState(2.0);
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
    const nonAdj = project.clips.filter(
      (c) => !(c.kind === 'video' && c.isAdjustmentLayer)
    );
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

  if (!open) return null;

  const makeCloneId = () => `ac_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const runSilenceCut = async () => {
    const activeSet = new Set(targetClips.map((c) => c.id));
    const candidates = project.clips.filter(
      (c) => activeSet.has(c.id) && mediaMap.get(c.mediaId)?.hasAudio
    );
    if (candidates.length === 0) {
      throw new Error('Keine Clips mit Audiospur in der gewählten Sektion gefunden.');
    }

    const nextClips: TimelineClip[] = [];
    let removedCount = 0;
    let totalSavedSec = 0;
    const processedTrackShifts = new Map<string, Array<{ cutStart: number; cutDur: number }>>();

    const silenceCache = new Map<string, Array<{ start: number; end: number }>>();

    for (const clip of project.clips) {
      if (!activeSet.has(clip.id)) {
        nextClips.push(clip);
        continue;
      }
      const asset = mediaMap.get(clip.mediaId);
      if (!asset?.hasAudio) {
        nextClips.push(clip);
        continue;
      }
      setStatusMsg(`Analysiere Stille in „${clip.name}“…`);
      let silences = silenceCache.get(asset.serverFile);
      if (!silences) {
        const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/detect-silence`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ noiseDb, minDuration: minSilenceSec }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Stille-Erkennung fehlgeschlagen.');
        silences = (data.silences || []) as Array<{ start: number; end: number }>;
        silenceCache.set(asset.serverFile, silences);
      }

      const speed = Math.max(0.25, clip.speed || 1);
      const keepRanges: Array<{ ts: number; te: number }> = [];
      let cursor = clip.trimStart;

      for (const s of silences) {
        const sStart = Math.max(clip.trimStart, s.start + paddingSec);
        const sEnd = Math.min(clip.trimEnd, s.end - paddingSec);
        if (sEnd <= sStart + 0.12) continue;
        if (sStart > cursor + 0.12) {
          keepRanges.push({ ts: cursor, te: sStart });
        }
        removedCount++;
        totalSavedSec += (sEnd - sStart) / speed;
        cursor = Math.max(cursor, sEnd);
      }
      if (clip.trimEnd > cursor + 0.12) {
        keepRanges.push({ ts: cursor, te: clip.trimEnd });
      }
      if (keepRanges.length === 0) {
        nextClips.push(clip);
        continue;
      }

      let placeT = clip.start;
      for (const r of keepRanges) {
        const segDur = (r.te - r.ts) / speed;
        const startPos = rippleClose ? placeT : clip.start + (r.ts - clip.trimStart) / speed;
        nextClips.push({
          ...clip,
          id: r.ts === clip.trimStart ? clip.id : makeCloneId(),
          start: Math.round(startPos * 100) / 100,
          trimStart: Math.round(r.ts * 100) / 100,
          trimEnd: Math.round(r.te * 100) / 100,
        });
        placeT += segDur;
      }

      const origDur = getClipDuration(clip);
      const newEnd = rippleClose ? placeT : clip.start + origDur;
      if (rippleClose && origDur - (newEnd - clip.start) > 0.05) {
        const arr = processedTrackShifts.get(clip.trackId) ?? [];
        arr.push({ cutStart: clip.start + origDur, cutDur: origDur - (newEnd - clip.start) });
        processedTrackShifts.set(clip.trackId, arr);
      }
    }

    if (removedCount === 0) {
      throw new Error('Keine ausreichend langen Stillen gefunden. Probiere z.B. -26 dB oder kürzere Mindestdauer.');
    }

    onApplyAutoCut({
      clips: nextClips,
      summary: `${removedCount} Stillen entfernt (~${totalSavedSec.toFixed(1)}s gekürzt).`,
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

    const res = await fetch(`/api/media/${encodeURIComponent(asset.serverFile)}/detect-beats`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sensitivity: beatSensitivity, minInterval: beatMinInterval }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Beat-Erkennung fehlgeschlagen.');

    const speed = Math.max(0.25, audioCandidate.speed || 1);
    const rawBeats: number[] = (data.beats || [])
      .filter((b: number) => b >= audioCandidate.trimStart && b <= audioCandidate.trimEnd)
      .map((b: number) => audioCandidate.start + (b - audioCandidate.trimStart) / speed);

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
      summary: `${pickedBeats.length} Beats erkannt${data.bpm ? ` (~${data.bpm} BPM)` : ''}${splitCount ? ` · ${splitCount} Schnitte gesetzt` : ''}.`,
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
      throw new Error('Keine harten Szenenwechsel gefunden. Senke den Schwellenwert (z.B. 0.20).');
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
    setStatusMsg('Starte Automatisierung…');
    try {
      if (mode === 'silence') await runSilenceCut();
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
    { id: 'silence', label: 'Stille entfernen', desc: 'Sprechpausen automatisch rausschneiden', icon: <AudioLines className="h-4 w-4" /> },
    { id: 'beats', label: 'Beat-Sync Schnitt', desc: 'Beats finden & Clips taktsynchron schneiden', icon: <Music2 className="h-4 w-4" /> },
    { id: 'scenes', label: 'Szenenwechsel', desc: 'Rohmaterial an harten Cuts trennen', icon: <Film className="h-4 w-4" /> },
    { id: 'rhythm', label: 'Rhythmus / Jump-Cut', desc: 'Dynamische Cuts + Punch-In Zooms', icon: <Zap className="h-4 w-4" /> },
    { id: 'audio-polish', label: 'Audio-Polish', desc: 'Denoise, De-Esser & Sprach-Kompressor', icon: <Volume2 className="h-4 w-4" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="studio-panel flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#12121a] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--qc-accent)]/20 text-[var(--qc-accent)]">
              <Wand2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">Auto-Schnitt-Studio</h2>
              <p className="text-[11px] text-zinc-400">
                Ganze Videos oder Sektionen in einem Klick vorschneiden — danach frei nachjustieren.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="studio-btn rounded-lg p-1.5 text-zinc-400 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-[220px_1fr] gap-0">
          {/* Left mode list */}
          <div className="space-y-1 border-r border-white/8 bg-[#0e0e15] p-3">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  setError(null);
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

          {/* Right config panel */}
          <div className="space-y-4 p-5">
            {/* Scope selector */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Anwenden auf
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'selected', label: `Auswahl (${selectedClipIds.length})`, disabled: selectedClipIds.length === 0 },
                    { id: 'range', label: 'In/Out-Bereich', disabled: !hasRange },
                    { id: 'all', label: 'Ganze Timeline', disabled: false },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={s.disabled}
                    onClick={() => setScope(s.id)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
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
              <p className="text-[10px] text-zinc-500">
                {targetClips.length} Clip(s) betroffen · Alles kann mit Strg+Z sofort rückgängig gemacht werden.
              </p>
            </div>

            {mode === 'silence' && (
              <div className="space-y-3">
                <RangeRow label="Lautstärke-Schwelle" value={`${noiseDb} dB`} min={-60} max={-12} step={1} num={noiseDb} onChange={setNoiseDb} />
                <RangeRow label="Mindestdauer Stille" value={`${minSilenceSec.toFixed(2)} s`} min={0.15} max={2.0} step={0.05} num={minSilenceSec} onChange={setMinSilenceSec} />
                <RangeRow label="Sicherheits-Polster" value={`${Math.round(paddingSec * 1000)} ms`} min={0} max={0.3} step={0.01} num={paddingSec} onChange={setPaddingSec} />
                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input type="checkbox" checked={rippleClose} onChange={(e) => setRippleClose(e.target.checked)} className="accent-[var(--qc-accent)]" />
                  Lücken automatisch schließen (Ripple-Cut)
                </label>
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
                  Erkennt echte Bildsprünge per FFmpeg (`scene`-Score) — ideal für lange Kamera- oder Gameplay-Aufnahmen.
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

        <div className="flex items-center justify-between border-t border-white/8 bg-[#0e0e15] px-5 py-3">
          <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
            <Sparkles className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
            Echte FFmpeg-Analyse · 100% Undo-fähig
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
      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/10 accent-[var(--qc-accent)]"
    />
  </div>
);
