import React, { useEffect, useRef } from 'react';
import { ChevronRight, ChevronUp, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import type { Track } from '../types';

export interface AudioMeterSnapshot {
  left: number; // 0..1
  right: number; // 0..1
  spectrum: Float32Array; // 0..1 normalized bins
  trackLevels: Record<string, number>; // trackId -> 0..1
}

interface AudioMixerProps {
  open: boolean;
  onToggleOpen: () => void;
  tracks: Track[];
  masterVolume: number;
  masterMuted: boolean;
  onMasterVolumeChange: (v: number) => void;
  onMasterMuteToggle: () => void;
  onTrackMuteToggle: (trackId: string) => void;
  meterRef: React.MutableRefObject<AudioMeterSnapshot>;
  isPlaying: boolean;
  toggleShortcutHint?: string;
  muteShortcutHint?: string;
}

function toDbLabel(gain: number, muted: boolean): string {
  if (muted || gain <= 0.001) return '-∞ dB';
  const db = 20 * Math.log10(gain);
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}

export const AudioMixer: React.FC<AudioMixerProps> = ({
  open,
  onToggleOpen,
  tracks,
  masterVolume,
  masterMuted,
  onMasterVolumeChange,
  onMasterMuteToggle,
  onTrackMuteToggle,
  meterRef,
  isPlaying,
  toggleShortcutHint,
  muteShortcutHint,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const leftBarRef = useRef<HTMLDivElement | null>(null);
  const rightBarRef = useRef<HTMLDivElement | null>(null);
  const trackBarsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const peakLRef = useRef(0);
  const peakRRef = useRef(0);

  useEffect(() => {
    let rafId = 0;
    const draw = () => {
      const snap = meterRef.current;
      const targetL = masterMuted ? 0 : Math.min(1, snap.left * masterVolume);
      const targetR = masterMuted ? 0 : Math.min(1, snap.right * masterVolume);
      peakLRef.current = targetL > peakLRef.current ? targetL : peakLRef.current * 0.88;
      peakRRef.current = targetR > peakRRef.current ? targetR : peakRRef.current * 0.88;

      if (leftBarRef.current) {
        leftBarRef.current.style.height = `${Math.round(peakLRef.current * 100)}%`;
      }
      if (rightBarRef.current) {
        rightBarRef.current.style.height = `${Math.round(peakRRef.current * 100)}%`;
      }

      for (const track of tracks) {
        const el = trackBarsRef.current.get(track.id);
        if (!el) continue;
        const lv = track.muted || masterMuted ? 0 : Math.min(1, (snap.trackLevels[track.id] ?? 0) * masterVolume);
        el.style.width = `${Math.round(lv * 100)}%`;
      }

      const canvas = canvasRef.current;
      if (canvas && open) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          // Subtle horizontal dB lines
          ctx.strokeStyle = 'rgba(255,255,255,0.06)';
          ctx.lineWidth = 1;
          for (let i = 1; i < 4; i++) {
            const y = Math.round((h * i) / 4) + 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          const bins = snap.spectrum;
          const barCount = Math.min(28, bins.length);
          const gap = 2;
          const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);

          const accent = getComputedStyle(document.documentElement)
            .getPropertyValue('--qc-accent')
            .trim() || '#f43f5e';

          for (let i = 0; i < barCount; i++) {
            const raw = masterMuted ? 0 : bins[i] * masterVolume;
            const val = Math.max(0.03, Math.min(1, raw));
            const bh = Math.round(val * (h - 6));
            const x = i * (barW + gap);
            const y = h - bh;

            const grad = ctx.createLinearGradient(0, h, 0, 0);
            grad.addColorStop(0, '#10b981');
            grad.addColorStop(0.65, '#f59e0b');
            grad.addColorStop(1, accent);
            ctx.fillStyle = isPlaying ? grad : 'rgba(161,161,170,0.22)';
            ctx.fillRect(x, y, barW, bh);
          }
        }
      }

      rafId = requestAnimationFrame(draw);
    };
    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [meterRef, masterMuted, masterVolume, open, tracks, isPlaying]);

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-[var(--qc-border)] bg-[var(--qc-panel-bg)]/95 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 shadow-[0_6px_18px_rgba(0,0,0,0.45)] backdrop-blur-sm transition hover:border-[var(--qc-accent)]/60 hover:bg-[var(--qc-btn-hover)] hover:text-white cursor-pointer"
        title={toggleShortcutHint ? `Audio Mixer einblenden (${toggleShortcutHint})` : 'Audio Mixer einblenden'}
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
        <span>Mixer</span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isPlaying && !masterMuted ? 'bg-emerald-400' : 'bg-zinc-600'
          }`}
        />
        <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
      </button>
    );
  }

  return (
    <aside
      aria-label="Audio Mixer"
      className="studio-panel flex h-full w-[280px] shrink-0 flex-col overflow-hidden"
    >
      {/* Header */}
      <button
        type="button"
        onClick={onToggleOpen}
        className="flex w-full shrink-0 items-center justify-between border-b border-white/[0.05] px-3.5 py-2.5 text-left transition hover:bg-white/[0.04] cursor-pointer"
        title={toggleShortcutHint ? `Audio Mixer einklappen (${toggleShortcutHint})` : 'Audio Mixer einklappen'}
      >
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--qc-accent)]" />
          <span className="text-xs font-bold text-zinc-100">Audio Mixer</span>
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPlaying && !masterMuted ? 'bg-emerald-400' : 'bg-zinc-600'
            }`}
          />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[10px] tabular-nums text-zinc-400">
            {toDbLabel(masterVolume, masterMuted)}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
        </div>
      </button>

      {/* Spectrum Visualizer + Stereo Peak Bars */}
      <div className="flex shrink-0 items-stretch gap-2.5 px-3 py-2.5">
        <div className="studio-well flex-1 overflow-hidden rounded-lg p-1.5">
          <canvas
            ref={canvasRef}
            width={200}
            height={68}
            className="block h-[68px] w-full"
          />
        </div>
        <div className="flex shrink-0 items-end gap-1.5">
          {(['L', 'R'] as const).map((ch) => (
            <div key={ch} className="flex flex-col items-center gap-1">
              <div className="relative h-[60px] w-3 overflow-hidden rounded-sm bg-zinc-900/90 border border-white/10">
                <div
                  ref={ch === 'L' ? leftBarRef : rightBarRef}
                  className="absolute inset-x-0 bottom-0 transition-[height] duration-75"
                  style={{
                    height: '0%',
                    background: 'linear-gradient(to top, #10b981 0%, #f59e0b 72%, #f43f5e 100%)',
                  }}
                />
              </div>
              <span className="font-mono text-[9px] text-zinc-500">{ch}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Master Fader */}
      <div className="shrink-0 space-y-1.5 border-t border-white/[0.05] px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onMasterMuteToggle}
            title={
              muteShortcutHint
                ? `Master-Ton umschalten (${muteShortcutHint})`
                : 'Master-Ton umschalten'
            }
            className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold transition cursor-pointer ${
              masterMuted
                ? 'bg-rose-500/20 text-rose-300'
                : 'bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700'
            }`}
          >
            {masterMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            Master
          </button>
          <span className="font-mono text-[11px] tabular-nums text-zinc-300">
            {Math.round((masterMuted ? 0 : masterVolume) * 100)}%
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={1.5}
          step={0.01}
          value={masterMuted ? 0 : masterVolume}
          onChange={(e) => onMasterVolumeChange(Number(e.target.value))}
          className="studio-range w-full"
        />
      </div>

      {/* Per-Track Meters (fills remaining height & scrolls smoothly) */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto border-t border-white/[0.05] px-3 py-2">
        {tracks.map((track) => (
          <div key={track.id} className="flex items-center gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => onTrackMuteToggle(track.id)}
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition cursor-pointer ${
                track.muted
                  ? 'bg-rose-500/25 text-rose-300'
                  : 'bg-zinc-800/80 text-zinc-400 hover:text-zinc-100'
              }`}
              title={track.muted ? 'Stummschaltung aufheben' : 'Spur stummschalten'}
            >
              {track.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
            </button>
            <span className="w-20 truncate text-zinc-300">{track.name}</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-900 border border-white/5">
              <div
                ref={(el) => {
                  if (el) trackBarsRef.current.set(track.id, el);
                  else trackBarsRef.current.delete(track.id);
                }}
                className="h-full rounded-full transition-[width] duration-75"
                style={{
                  width: '0%',
                  background: 'linear-gradient(90deg, #10b981, #f59e0b 75%, var(--qc-accent))',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
};
