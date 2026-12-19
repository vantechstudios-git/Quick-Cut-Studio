import React, { useRef, useState } from 'react';
import { Film, Loader2, Music, Plus, Sparkles, Upload, Zap } from 'lucide-react';
import { formatBytes, formatDurationShort } from '../catalog';
import type { MediaAsset } from '../types';

export interface ActiveUpload {
  id: string;
  filename: string;
  pct: number;
  chunkIndex: number;
  totalChunks: number;
  error?: string;
}

interface MediaBinProps {
  media: MediaAsset[];
  uploads: ActiveUpload[];
  isGeneratingDemo: boolean;
  onFilesSelected: (files: File[]) => void;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onGenerateDemo: () => void;
  onOpenSubtitlesTab: () => void;
  onAddPopup: () => void;
  onGenerateProxy: (asset: MediaAsset) => void;
  onDeleteProxy: (asset: MediaAsset) => void;
}

export const MediaBin: React.FC<MediaBinProps> = ({
  media,
  uploads,
  isGeneratingDemo,
  onFilesSelected,
  onAddMediaToTimeline,
  onGenerateDemo,
  onOpenSubtitlesTab,
  onAddPopup,
  onGenerateProxy,
  onDeleteProxy,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      onFilesSelected(files);
    }
  };

  return (
    <aside
      className="studio-panel flex h-full w-full shrink-0 flex-col overflow-hidden select-none"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
        <span
          className="text-sm font-semibold tracking-tight text-zinc-100"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Medien
        </span>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="studio-btn flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="h-3 w-3" />
          Importieren
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="video/*,audio/*,.mkv,.mov,.avi,.m4v,.flac,.ogg,.opus"
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) onFilesSelected(list);
            e.target.value = '';
          }}
        />
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-3">
        {/* Soft recessed drop zone */}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-xl px-3 py-4 text-center transition-all cursor-pointer ${
            isDragging
              ? 'bg-rose-500/15 text-zinc-100 shadow-[inset_0_0_0_1.5px_rgba(244,63,94,0.55)]'
              : 'studio-well text-zinc-400 hover:text-zinc-100'
          }`}
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#181822] shadow-[0_4px_10px_rgba(0,0,0,0.45)]">
            <Upload className="h-4 w-4 text-zinc-300" />
          </div>
          <span className="mt-0.5 text-xs font-medium">Video oder Audio ablegen</span>
          <span className="text-[11px] text-zinc-500">Bis 16 GB · Chunked Upload</span>
        </button>

        {/* Active uploads progress */}
        {uploads.length > 0 && (
          <div className="space-y-2">
            {uploads.map((u) => (
              <div key={u.id} className="studio-surface rounded-xl p-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate font-medium text-zinc-200">{u.filename}</span>
                  <span className="font-mono tabular-nums text-zinc-300 shrink-0">{u.pct}%</span>
                </div>
                <div className="studio-well mt-2 h-2 w-full overflow-hidden rounded-full">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      u.error ? 'bg-rose-500' : 'bg-gradient-to-r from-indigo-400 to-rose-400'
                    }`}
                    style={{ width: `${Math.max(4, u.pct)}%` }}
                  />
                </div>
                {u.error ? (
                  <p className="mt-1.5 text-[10px] text-rose-400">{u.error}</p>
                ) : (
                  <p className="mt-1.5 font-mono text-[10px] tabular-nums text-zinc-500">
                    Chunk {u.chunkIndex}/{u.totalChunks}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Quick actions with track-matched subtle tints */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onAddPopup}
            className="studio-btn rounded-xl px-2.5 py-2 text-[11px] font-semibold text-rose-200 whitespace-nowrap cursor-pointer"
          >
            + Pop-up
          </button>
          <button
            type="button"
            onClick={onOpenSubtitlesTab}
            className="studio-btn rounded-xl px-2.5 py-2 text-[11px] font-semibold text-amber-200 whitespace-nowrap cursor-pointer"
          >
            Untertitel
          </button>
        </div>

        {/* Media list */}
        {media.length === 0 ? (
          <div className="studio-surface rounded-xl p-3.5 text-center space-y-3">
            <p className="text-xs leading-relaxed text-zinc-400">
              Starte direkt mit einem fertigen Beispielprojekt inkl. V1, PiP, Musik und Pop-up.
            </p>
            <button
              type="button"
              onClick={onGenerateDemo}
              disabled={isGeneratingDemo}
              className="studio-btn-primary flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {isGeneratingDemo ? 'Erstelle Demo…' : 'Demo-Projekt laden'}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {media.map((asset) => (
              <div
                key={asset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-quickcut-media', asset.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDoubleClick={() => onAddMediaToTimeline(asset)}
                className="studio-surface group flex cursor-pointer items-center gap-2.5 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5"
                title="Doppelklick oder auf die Timeline ziehen"
              >
                <div
                  className={`relative flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)] ${
                    asset.type === 'video' ? 'bg-[#171929]' : 'bg-[#122220]'
                  }`}
                >
                  {asset.thumbnailUrl ? (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.name}
                      className="h-full w-full object-cover"
                    />
                  ) : asset.type === 'video' ? (
                    <Film className="h-4 w-4 text-indigo-300/70" />
                  ) : (
                    <Music className="h-4 w-4 text-teal-300/80" />
                  )}
                  <span className="absolute bottom-1 right-1 rounded-md bg-black/75 px-1 font-mono text-[9px] tabular-nums text-zinc-100">
                    {formatDurationShort(asset.duration)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-zinc-100">{asset.name}</p>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    <p className="truncate font-mono text-[10px] tabular-nums text-zinc-500">
                      {asset.type === 'video' && asset.width > 0
                        ? `${asset.width}×${asset.height}`
                        : 'Audio'}
                      {' · '}
                      {formatBytes(asset.size)}
                    </p>
                  </div>
                  {asset.type === 'video' && (
                    <div className="mt-1 flex items-center gap-1.5">
                      {asset.proxyStatus === 'generating' ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-medium tabular-nums text-indigo-200">
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          Proxy {asset.proxyProgress ?? 0}%
                        </span>
                      ) : asset.proxyStatus === 'ready' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteProxy(asset);
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-300 hover:bg-rose-500/15 hover:text-rose-200 transition-colors cursor-pointer"
                          title="720p All-Intra Proxy aktiv (Klicken zum Löschen)"
                        >
                          <Zap className="h-2.5 w-2.5" />
                          Proxy aktiv
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onGenerateProxy(asset);
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-[#12121b] px-1.5 py-0.5 font-mono text-[9px] font-medium text-zinc-400 hover:bg-indigo-500/20 hover:text-indigo-200 transition-colors cursor-pointer"
                          title="720p All-Intra Proxy für blitzschnelles Scrubbing erzeugen"
                        >
                          <Zap className="h-2.5 w-2.5" />
                          All-I Proxy
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddMediaToTimeline(asset);
                  }}
                  className="studio-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-lg opacity-0 transition-opacity group-hover:opacity-100 cursor-pointer"
                  title="Zur Timeline hinzufügen"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {media.length > 0 && (
        <div className="p-3 pt-1">
          <button
            type="button"
            onClick={onGenerateDemo}
            disabled={isGeneratingDemo}
            className="studio-btn flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="h-3 w-3 text-rose-400" />
            {isGeneratingDemo ? 'Erstelle Demo…' : 'Demo-Projekt laden'}
          </button>
        </div>
      )}
    </aside>
  );
};
