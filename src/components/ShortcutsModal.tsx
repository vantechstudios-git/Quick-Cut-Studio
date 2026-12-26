import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'Wiedergabe & Shuttle',
    items: [
      ['Leertaste', 'Abspielen / Pause'],
      ['J / K / L', 'Rückwärts / Pause / Vorwärts (2x–4x)'],
      ['I / O', 'In-Punkt / Out-Punkt setzen'],
      ['Alt + X', 'In/Out-Bereich löschen'],
      ['← / →', 'Sprungschritt (Sekunden oder Frame)'],
      [', / .', 'Exakt 1 Frame zurück / vorwärts'],
    ],
  },
  {
    title: 'Schnitt & Auswahl',
    items: [
      ['S', 'Clip am Playhead teilen'],
      ['B', 'Rasierklingen-Modus umschalten'],
      ['Maus ziehen (leer)', 'Lasso-Auswahl über alle Spuren'],
      ['Shift + Klick', 'Video, Audio, Untertitel & Popups dazufügen'],
      ['Strg + G / Shift+G', 'Auswahl gruppieren / lösen'],
      ['Entf', 'Alle ausgewählten Elemente löschen'],
      ['Shift + Entf', 'Ripple-Löschen (Lücke schließen)'],
    ],
  },
  {
    title: 'Projekt & Ansicht',
    items: [
      ['Strg + Z / Strg + Y', 'Rückgängig / Wiederholen'],
      ['Strg + D', 'Auswahl duplizieren'],
      ['Strg + Mausrad', 'Timeline zoomen'],
      ['F', 'Vollbild-Vorschau'],
      ['?', 'Diese Übersicht öffnen'],
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-white/10 bg-[#12121a] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-[var(--qc-accent)]" />
            <h2 className="text-sm font-semibold text-zinc-100">Tastenkürzel</h2>
          </div>
          <button type="button" onClick={onClose} className="studio-btn rounded-lg p-1.5 text-zinc-400 hover:text-white cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-4 p-5">
          {GROUPS.map((g) => (
            <div key={g.title} className="space-y-1.5">
              <h3 className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{g.title}</h3>
              <div className="divide-y divide-white/5 rounded-xl border border-white/8 bg-[#0e0e15]">
                {g.items.map(([k, desc]) => (
                  <div key={k} className="flex items-center justify-between px-3 py-1.5 text-xs">
                    <span className="text-zinc-300">{desc}</span>
                    <kbd className="rounded-md border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-200">
                      {k}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
