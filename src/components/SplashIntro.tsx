import React, { useEffect, useRef, useState } from 'react';

interface SplashIntroProps {
  reducedMotion?: boolean;
  onRevealStart?: () => void;
  onFinish: () => void;
}

/**
 * Brief, skippable studio launch sequence:
 * Vantech Studios X Austrian Anime Productions lockup -> diagonal woosh sweep ->
 * obsidian shutters part smoothly to reveal Quick Cut Studio.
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

    const t1 = window.setTimeout(() => setPhase('woosh'), 300);
    const t2 = window.setTimeout(() => {
      onRevealStart?.();
      setPhase('reveal');
    }, 1150);
    const t3 = window.setTimeout(finish, 2050);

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
      aria-label="Vantech Studios X Austrian Anime Productions Intro"
    >
      {/* Top & bottom obsidian shutter panels */}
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

      {/* Ambient glow */}
      <div
        className={`pointer-events-none absolute left-1/2 top-1/2 h-[460px] w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-500 ${
          isReveal ? 'opacity-0' : 'opacity-100'
        }`}
        style={{
          background:
            'radial-gradient(ellipse at center, color-mix(in srgb, var(--qc-accent) 24%, transparent) 0%, rgba(16, 185, 129, 0.11) 46%, transparent 74%)',
          filter: 'blur(30px)',
        }}
      />

      {/* Fast diagonal woosh behind logos */}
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
        <div
          className={`qc-seam-flash absolute left-0 right-0 top-1/2 h-[2px] -translate-y-1/2 ${
            isWooshOrLater ? 'qc-seam-flash-run' : 'opacity-0'
          }`}
        />
      </div>

      {/* Dual Logo Collab Lockup */}
      <div
        className={`relative z-10 flex flex-col items-center gap-5 px-6 ${
          isReveal ? 'qc-vantech-out' : 'qc-vantech-in'
        }`}
      >
        <div className="flex items-center justify-center gap-5 sm:gap-8">
          <img
            src="/assets/aistudio/vantechstudios4_0776ccd6.png"
            alt="Vantech Studios Logo"
            className="h-24 w-24 sm:h-36 sm:w-36 object-contain select-none"
            style={{
              filter:
                'drop-shadow(0 0 2px rgba(255, 255, 255, 0.5)) drop-shadow(0 0 22px rgba(255, 255, 255, 0.16)) drop-shadow(0 16px 34px rgba(0, 0, 0, 0.72))',
            }}
            draggable={false}
          />

          <div className="flex flex-col items-center gap-1">
            <span
              className="text-3xl sm:text-5xl font-black tracking-tight text-white/90"
              style={{
                fontFamily: 'var(--font-display)',
                textShadow: '0 0 26px color-mix(in srgb, var(--qc-accent) 70%, transparent)',
              }}
            >
              ×
            </span>
          </div>

          <img
            src="/assets/aistudio/aap_logo.png"
            alt="Austrian Anime Productions Logo"
            className="h-24 w-24 sm:h-36 sm:w-36 object-contain select-none"
            style={{
              filter:
                'drop-shadow(0 0 2px rgba(255, 255, 255, 0.35)) drop-shadow(0 14px 32px rgba(0, 0, 0, 0.78))',
            }}
            draggable={false}
          />
        </div>

        <div className="flex flex-col items-center gap-2 text-center">
          <div
            className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-lg sm:text-2xl font-extrabold tracking-[0.16em] text-zinc-50 uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <span>Vantech Studios</span>
            <span className="text-[var(--qc-accent)] font-black">×</span>
            <span>Austrian Anime Productions</span>
          </div>
          <div className="flex items-center gap-2.5 text-[11px] font-semibold tracking-[0.22em] text-zinc-400 uppercase pl-[0.22em]">
            <span
              className="h-[1px] w-6 rounded-full"
              style={{ background: 'linear-gradient(90deg, transparent, var(--qc-accent))' }}
            />
            <span>Quick Cut Studio</span>
            <span
              className="h-[1px] w-6 rounded-full"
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
