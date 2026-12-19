import React, { useEffect, useRef, useState } from 'react';

interface SplashIntroProps {
  reducedMotion?: boolean;
  onRevealStart?: () => void;
  onFinish: () => void;
}

/**
 * Brief, skippable studio launch sequence:
 * Vantech mark centers on obsidian -> fast diagonal woosh sweeps behind it ->
 * top/bottom shutters part smoothly to reveal the Quick Cut Studio workspace.
 */
export const SplashIntro: React.FC<SplashIntroProps> = ({
  reducedMotion = false,
  onRevealStart,
  onFinish,
}) => {
  const [phase, setPhase] = useState<'enter' | 'woosh' | 'reveal' | 'done'>('enter');
  const finishedRef = useRef(false);

  const finish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onRevealStart?.();
    setPhase('done');
    onFinish();
  };

  useEffect(() => {
    if (reducedMotion || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const id = window.setTimeout(finish, 220);
      return () => window.clearTimeout(id);
    }

    const t1 = window.setTimeout(() => setPhase('woosh'), 260);
    const t2 = window.setTimeout(() => {
      onRevealStart?.();
      setPhase('reveal');
    }, 980);
    const t3 = window.setTimeout(finish, 1850);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reducedMotion]);

  if (phase === 'done') return null;

  const isWooshOrLater = phase === 'woosh' || phase === 'reveal';
  const isReveal = phase === 'reveal';

  return (
    <div
      className={`qc-splash fixed inset-0 z-[100] flex items-center justify-center overflow-hidden select-none cursor-pointer ${
        isReveal ? 'qc-splash-exiting' : ''
      }`}
      onClick={finish}
      role="presentation"
      aria-label="Vantech Quick Cut Studio Intro"
    >
      {/* Top & bottom obsidian shutter panels that glide apart to reveal the live studio */}
      <div
        className={`qc-shutter-top absolute inset-x-0 top-0 h-1/2 bg-[#08080d] ${
          isReveal ? 'qc-shutter-top-open' : ''
        }`}
      />
      <div
        className={`qc-shutter-bottom absolute inset-x-0 bottom-0 h-1/2 bg-[#08080d] ${
          isReveal ? 'qc-shutter-bottom-open' : ''
        }`}
      />

      {/* Subtle ambient glow behind the Vantech mark */}
      <div
        className={`pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[620px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-500 ${
          isReveal ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--qc-accent) 22%, transparent) 0%, rgba(99, 102, 241, 0.10) 42%, transparent 72%)',
          filter: 'blur(26px)',
        }}
      />

      {/* Crisp fast woosh light sweep passing BEHIND the Vantech logo */}
      <div
        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-300 ${
          isReveal ? 'opacity-0' : 'opacity-100'
        }`}
      >
        <div
          className={`qc-woosh-beam absolute -inset-y-16 w-[46vw] min-w-[280px] ${
            isWooshOrLater ? 'qc-woosh-beam-run' : 'opacity-0'
          }`}
        />
        <div
          className={`qc-woosh-trail absolute -inset-y-12 w-[68vw] min-w-[380px] ${
            isWooshOrLater ? 'qc-woosh-trail-run' : 'opacity-0'
          }`}
        />
        {/* Crisp horizontal seam flare right where the screen parts */}
        <div
          className={`qc-seam-flash absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 ${
            isWooshOrLater ? 'qc-seam-flash-run' : 'opacity-0'
          }`}
        />
      </div>

      {/* Foreground Vantech Emblem & Wordmark */}
      <div
        className={`relative z-10 flex flex-col items-center gap-4 ${
          isReveal ? 'qc-vantech-out' : 'qc-vantech-in'
        }`}
      >
        <div className="relative flex h-20 w-20 items-center justify-center">
          {/* Outer soft ring pulse during woosh */}
          <div
            className={`absolute inset-0 rounded-[24px] transition-all duration-700 ${
              isWooshOrLater ? 'scale-125 opacity-0' : 'scale-100 opacity-50'
            }`}
            style={{
              boxShadow: '0 0 0 1.5px var(--qc-accent-ring), 0 0 32px var(--qc-accent-glow)',
            }}
          />
          <div
            className="flex h-20 w-20 items-center justify-center rounded-[22px] bg-[#12121a]/95"
            style={{
              boxShadow:
                '0 22px 48px rgba(0,0,0,0.75), 0 4px 14px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.1)',
            }}
          >
            {/* Geometric Vantech V-Blade Logo */}
            <svg
              viewBox="0 0 64 64"
              className="h-12 w-12"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M11 14L27.2 50H34.5L19.8 14H11Z"
                fill="url(#vt_left)"
              />
              <path
                d="M53 14L35.4 50H28.4L44.2 14H53Z"
                fill="url(#vt_right)"
              />
              <path
                d="M32 34L40.5 14H46.2L34.4 41.2L32 34Z"
                fill="var(--qc-accent)"
                opacity="0.92"
              />
              <defs>
                <linearGradient id="vt_left" x1="11" y1="14" x2="34.5" y2="50" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#FFFFFF" />
                  <stop offset="1" stopColor="#A1A1B5" />
                </linearGradient>
                <linearGradient id="vt_right" x1="53" y1="14" x2="28.4" y2="50" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#E4E4F0" />
                  <stop offset="1" stopColor="#7C7C96" />
                </linearGradient>
              </defs>
            </svg>
          </div>
        </div>

        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex items-baseline gap-2">
            <span
              className="text-[28px] font-extrabold tracking-[0.26em] text-zinc-50 pl-[0.26em]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              VANTECH
            </span>
          </div>
          <div className="flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.22em] text-zinc-400 uppercase pl-[0.22em]">
            <span
              className="h-[1px] w-5 rounded-full"
              style={{ background: 'linear-gradient(90deg, transparent, var(--qc-accent))' }}
            />
            <span>Quick Cut Studio</span>
            <span
              className="h-[1px] w-5 rounded-full"
              style={{ background: 'linear-gradient(90deg, var(--qc-accent), transparent)' }}
            />
          </div>
        </div>
      </div>

      {/* Tiny unobtrusive skip hint */}
      <span
        className={`pointer-events-none absolute bottom-7 left-1/2 -translate-x-1/2 font-mono text-[10px] tracking-[0.14em] text-zinc-500 uppercase transition-opacity duration-300 ${
          isReveal ? 'opacity-0' : 'opacity-70'
        }`}
      >
        Klicken zum Überspringen
      </span>
    </div>
  );
};
