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
      aria-label="Vantech Studios Quick Cut Studio Intro"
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

      {/* Subtle ambient glow behind the Vantech Studios mark */}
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

      {/* Crisp fast woosh light sweep passing BEHIND the Vantech Studios logo */}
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

      {/* Foreground Vantech Studios Emblem & Wordmark */}
      <div
        className={`relative z-10 flex flex-col items-center gap-3 ${
          isReveal ? 'qc-vantech-out' : 'qc-vantech-in'
        }`}
      >
        <img
          src="/assets/aistudio/vantechstudios4_0776ccd6.png"
          alt="Vantech Studios Logo"
          className="h-36 w-36 sm:h-40 sm:w-40 object-contain select-none"
          style={{
            filter:
              'drop-shadow(0 0 2px rgba(255, 255, 255, 0.52)) drop-shadow(0 0 22px rgba(255, 255, 255, 0.18)) drop-shadow(0 16px 34px rgba(0, 0, 0, 0.72))',
          }}
          draggable={false}
        />

        <div className="flex flex-col items-center gap-1.5 text-center">
          <div className="flex items-baseline gap-2">
            <span
              className="text-[26px] font-extrabold tracking-[0.22em] text-zinc-50 pl-[0.22em]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              VANTECH STUDIOS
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
