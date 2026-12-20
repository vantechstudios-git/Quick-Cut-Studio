import React, { useEffect, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Music, Palette, Sparkles, Subtitles, Wand2 } from 'lucide-react';
import { subscribePointerDrag, type ActiveDragPayload } from '../utils/dnd';

export const DragGhost: React.FC = () => {
  const [payload, setPayload] = useState<ActiveDragPayload | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const posRef = useRef<{ x: number; y: number }>({ x: -999, y: -999 });

  useEffect(() => {
    return subscribePointerDrag((ev) => {
      posRef.current = { x: ev.clientX, y: ev.clientY };
      if (ev.phase === 'start') {
        setPayload(ev.payload);
      } else if (ev.phase === 'move') {
        if (ghostRef.current) {
          ghostRef.current.style.transform = `translate3d(${ev.clientX + 14}px, ${ev.clientY + 14}px, 0)`;
        }
      } else {
        setPayload(null);
      }
    });
  }, []);

  if (!payload) return null;

  const isMedia = payload.type === 'media';
  const label = isMedia ? payload.name : payload.label;
  const accent = isMedia
    ? payload.mediaKind === 'audio'
      ? '#2dd4bf'
      : payload.mediaKind === 'image'
        ? '#c084fc'
        : 'var(--qc-accent)'
    : payload.color || 'var(--qc-accent)';

  const renderIcon = () => {
    if (isMedia) {
      if (payload.mediaKind === 'audio') return <Music className="h-3.5 w-3.5" />;
      if (payload.mediaKind === 'image') return <ImageIcon className="h-3.5 w-3.5" />;
      return <Film className="h-3.5 w-3.5" />;
    }
    switch (payload.kind) {
      case 'color':
        return <Palette className="h-3.5 w-3.5" />;
      case 'transition':
      case 'custom-transition':
        return <Wand2 className="h-3.5 w-3.5" />;
      case 'audiofx':
        return <Music className="h-3.5 w-3.5" />;
      case 'subtitle':
        return <Subtitles className="h-3.5 w-3.5" />;
      default:
        return <Sparkles className="h-3.5 w-3.5" />;
    }
  };

  return (
    <div
      ref={ghostRef}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-[99999] flex max-w-[240px] items-center gap-2 rounded-xl border border-white/15 bg-[#161622]/95 px-2.5 py-1.5 text-xs font-semibold text-zinc-50 shadow-[0_14px_34px_rgba(0,0,0,0.72)] backdrop-blur-md"
      style={{
        transform: `translate3d(${posRef.current.x + 14}px, ${posRef.current.y + 14}px, 0)`,
        boxShadow: `0 14px 34px rgba(0,0,0,0.72), 0 0 0 1.5px ${accent}`,
      }}
    >
      <span
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-white"
        style={{ backgroundColor: accent }}
      >
        {renderIcon()}
      </span>
      <span className="truncate">{label}</span>
      {payload.duration ? (
        <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">
          {payload.duration.toFixed(1)}s
        </span>
      ) : null}
    </div>
  );
};
