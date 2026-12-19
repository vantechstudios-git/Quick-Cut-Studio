import React, { useCallback, useEffect, useRef, useState } from 'react';

interface ColorWheelProps {
  value: string;
  onChange: (hex: string) => void;
  size?: number;
  maxLightness?: number;
  minLightness?: number;
  label?: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hslToHex(h: number, s: number, l: number): string {
  const sn = clamp(s, 0, 1);
  const ln = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c; g = x; b = 0;
  } else if (h < 120) {
    r = x; g = c; b = 0;
  } else if (h < 180) {
    r = 0; g = c; b = x;
  } else if (h < 240) {
    r = 0; g = x; b = c;
  } else if (h < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }
  const toHex = (n: number) =>
    Math.round(clamp((n + m) * 255, 0, 255))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return { h: 350, s: 0.85, l: 0.6 };
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d !== 0) {
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        break;
      case g:
        h = ((b - r) / d + 2) * 60;
        break;
      default:
        h = ((r - g) / d + 4) * 60;
        break;
    }
  }
  return { h, s, l };
}

export const ColorWheel: React.FC<ColorWheelProps> = ({
  value,
  onChange,
  size = 152,
  minLightness = 0.25,
  maxLightness = 0.78,
  label,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const [hsl, setHsl] = useState(() => hexToHsl(value));
  const [hexDraft, setHexDraft] = useState(value);

  useEffect(() => {
    setHexDraft(value);
    const parsed = hexToHsl(value);
    setHsl((prev) => {
      if (
        Math.abs(prev.h - parsed.h) < 1 &&
        Math.abs(prev.s - parsed.s) < 0.02 &&
        Math.abs(prev.l - parsed.l) < 0.02
      ) {
        return prev;
      }
      return parsed;
    });
  }, [value]);

  // Draw the smooth HSL wheel onto the canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const radius = size / 2;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const drawL = clamp(hsl.l, Math.max(0.08, minLightness), Math.min(0.85, maxLightness));
    // Soft radial hue slices
    for (let deg = 0; deg < 360; deg += 1) {
      const startAngle = ((deg - 0.8) * Math.PI) / 180;
      const endAngle = ((deg + 0.8) * Math.PI) / 180;
      const grad = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
      grad.addColorStop(0, `hsl(${deg}, 0%, ${Math.round(drawL * 100)}%)`);
      grad.addColorStop(1, `hsl(${deg}, 100%, ${Math.round(drawL * 100)}%)`);
      ctx.beginPath();
      ctx.moveTo(radius, radius);
      ctx.arc(radius, radius, radius, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }, [size, hsl.l, minLightness, maxLightness]);

  const emitFromPoint = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const radius = rect.width / 2;
      const dx = clientX - (rect.left + radius);
      const dy = clientY - (rect.top + radius);
      const dist = Math.min(radius, Math.hypot(dx, dy));
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg < 0) deg += 360;
      const s = clamp(dist / radius, 0, 1);
      const l = clamp(hsl.l, minLightness, maxLightness);
      setHsl({ h: deg, s, l });
      const nextHex = hslToHex(deg, s, l);
      setHexDraft(nextHex);
      onChange(nextHex);
    },
    [hsl.l, maxLightness, minLightness, onChange]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    emitFromPoint(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draggingRef.current) return;
    emitFromPoint(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const thumbRadius = (size / 2) * clamp(hsl.s, 0, 1);
  const thumbAngle = (hsl.h * Math.PI) / 180;
  const thumbX = size / 2 + Math.cos(thumbAngle) * thumbRadius;
  const thumbY = size / 2 + Math.sin(thumbAngle) * thumbRadius;

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-4">
      <div
        className="relative shrink-0 rounded-full shadow-[inset_0_2px_10px_rgba(0,0,0,0.6),0_8px_22px_rgba(0,0,0,0.5)]"
        style={{ width: size, height: size }}
      >
        <canvas
          ref={canvasRef}
          style={{ width: size, height: size }}
          className="block rounded-full cursor-crosshair touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        <span
          className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_2px_8px_rgba(0,0,0,0.75)]"
          style={{
            left: `${thumbX}px`,
            top: `${thumbY}px`,
            backgroundColor: value,
          }}
        />
      </div>

      <div className="w-full min-w-0 flex-1 space-y-3">
        {label && <div className="text-xs font-semibold text-zinc-200">{label}</div>}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-400">
            <span>Helligkeit</span>
            <span className="font-mono tabular-nums text-zinc-200">{Math.round(hsl.l * 100)}%</span>
          </div>
          <input
            type="range"
            min={minLightness}
            max={maxLightness}
            step={0.01}
            value={clamp(hsl.l, minLightness, maxLightness)}
            onChange={(e) => {
              const nextL = Number(e.target.value);
              const nextHex = hslToHex(hsl.h, hsl.s, nextL);
              setHsl((prev) => ({ ...prev, l: nextL }));
              setHexDraft(nextHex);
              onChange(nextHex);
            }}
            className="studio-range w-full"
          />
        </div>

        <div className="flex items-center gap-2">
          <span
            className="h-8 w-8 shrink-0 rounded-lg shadow-[0_4px_12px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.2)]"
            style={{ backgroundColor: value }}
          />
          <input
            type="text"
            value={hexDraft}
            onChange={(e) => {
              const next = e.target.value;
              setHexDraft(next);
              if (/^#[0-9a-fA-F]{6}$/.test(next.trim())) {
                const parsed = hexToHsl(next.trim());
                setHsl(parsed);
                onChange(next.trim().toLowerCase());
              }
            }}
            className="studio-well w-full rounded-lg px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
            placeholder="#f43f5e"
            aria-label="Hex-Farbwert"
          />
        </div>
      </div>
    </div>
  );
};
