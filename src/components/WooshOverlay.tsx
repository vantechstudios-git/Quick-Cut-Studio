import React from 'react';

interface WooshOverlayProps {
  triggerKey: number;
  label?: string;
  reducedMotion?: boolean;
}

export const WooshOverlay: React.FC<WooshOverlayProps> = ({ triggerKey, label, reducedMotion }) => {
  if (triggerKey === 0 || reducedMotion) return null;

  return (
    <div
      key={triggerKey}
      className="pointer-events-none fixed inset-0 z-[120] overflow-hidden"
      aria-hidden="true"
    >
      {/* Soft radial pulse veil tinted with current accent color */}
      <div
        className="qc-woosh-veil absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--qc-accent) 42%, transparent), transparent 70%)',
        }}
      />
      {/* Diagonal luminous swoosh ribbon */}
      <div
        className="qc-woosh-band absolute -inset-y-12 left-0 w-[56%]"
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--qc-accent) 26%, transparent) 28%, rgba(255,255,255,0.42) 50%, color-mix(in srgb, var(--qc-accent) 34%, transparent) 72%, transparent 100%)',
          filter: 'blur(18px)',
        }}
      />
      {label && (
        <div
          className="qc-woosh-veil absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center"
        >
          <div
            className="rounded-full px-6 py-2 text-lg font-extrabold tracking-tight text-white shadow-[0_12px_40px_rgba(0,0,0,0.55)]"
            style={{
              fontFamily: 'var(--font-display)',
              background: 'color-mix(in srgb, var(--qc-panel-bg) 78%, var(--qc-accent) 22%)',
              border: '1px solid color-mix(in srgb, var(--qc-accent) 55%, rgba(255,255,255,0.22))',
              backdropFilter: 'blur(14px)',
            }}
          >
            {label}
          </div>
        </div>
      )}
    </div>
  );
};
