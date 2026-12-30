import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Film,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Music,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Subtitles,
  Trash2,
  Upload,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import {
  AUDIO_FX_PRESETS,
  CLIP_ANIMATIONS,
  COLOR_PRESETS,
  formatBytes,
  formatDurationShort,
  POPUP_TEMPLATES,
  POPUP_THEMES,
  SUBTITLE_STYLES,
  TRANSITIONS,
  type PopupTemplateDef,
} from '../catalog';
import type { CustomEffectDef, CustomTransitionDef, MediaAsset } from '../types';
import {
  extractDroppedFilePaths,
  isExternalFileDrag,
  makeMediaDragPayload,
  startPointerDrag,
  type TemplateDragPayload,
} from '../utils/dnd';

export interface ActiveUpload {
  id: string;
  filename: string;
  pct: number;
  chunkIndex: number;
  totalChunks: number;
  error?: string;
}

type MediaFilter = 'all' | 'video' | 'audio' | 'image';
type MediaSort = 'recent' | 'name' | 'duration';
type MediaViewMode = 'list' | 'grid';
type BinTab = 'media' | 'effects' | 'templates';
const MEDIA_VIEW_STORAGE_KEY = 'quickcut.mediaViewMode.v1';
type TemplateCategory = 'popups' | 'subtitles' | 'color' | 'transitions' | 'audiofx' | 'anim';

interface MediaBinProps {
  media: MediaAsset[];
  uploads: ActiveUpload[];
  isGeneratingDemo: boolean;
  customEffects?: CustomEffectDef[];
  customTransitions?: CustomTransitionDef[];
  onFilesSelected: (files: File[]) => void;
  onPathsSelected?: (paths: string[]) => void;
  mediaImportMode?: 'copy' | 'reference';
  onPickLocalFiles?: () => Promise<boolean>;
  onAddMediaToTimeline: (asset: MediaAsset) => void;
  onDeleteMedia: (asset: MediaAsset) => void;
  onGenerateDemo: () => void;
  onOpenSubtitlesTab: () => void;
  onAddPopup: (template?: PopupTemplateDef) => void;
  onQuickApplyTemplate: (payload: Omit<TemplateDragPayload, 'type'>) => void;
  onGenerateProxy: (asset: MediaAsset) => void;
  onDeleteProxy: (asset: MediaAsset) => void;
  onOpenEffectCreator?: () => void;
  onOpenTransitionCreator?: () => void;
  onAddAdjustmentLayer?: () => void;
  onRelinkMedia?: (asset: MediaAsset, file: File) => void;
  onCheckAvailability?: () => void;
  isCheckingAvailability?: boolean;
  relinkingMediaId?: string | null;
  mediaUsageCounts?: Record<string, number>;
  onSelectClipsForMedia?: (asset: MediaAsset) => void;
  externalTab?: BinTab;
  onTabChange?: (tab: BinTab) => void;
}

const TEMPLATE_CATEGORIES: Array<{ id: TemplateCategory; label: string }> = [
  { id: 'popups', label: 'Pop-ups' },
  { id: 'subtitles', label: 'UT' },
  { id: 'color', label: 'Farbe' },
  { id: 'transitions', label: 'Überg.' },
  { id: 'audiofx', label: 'Audio' },
  { id: 'anim', label: 'Anim' },
];

export const MediaBin: React.FC<MediaBinProps> = ({
  media,
  uploads,
  isGeneratingDemo,
  customEffects = [],
  customTransitions = [],
  onFilesSelected,
  onPathsSelected,
  mediaImportMode = 'reference',
  onPickLocalFiles,
  onAddMediaToTimeline,
  onDeleteMedia,
  onGenerateDemo,
  onOpenSubtitlesTab,
  onAddPopup,
  onQuickApplyTemplate,
  onGenerateProxy,
  onDeleteProxy,
  onOpenEffectCreator,
  onOpenTransitionCreator,
  onAddAdjustmentLayer,
  onRelinkMedia,
  onCheckAvailability,
  isCheckingAvailability = false,
  relinkingMediaId = null,
  mediaUsageCounts,
  onSelectClipsForMedia,
  externalTab,
  onTabChange,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const relinkInputRef = useRef<HTMLInputElement | null>(null);
  const relinkTargetRef = useRef<MediaAsset | null>(null);
  const [internalTab, setInternalTab] = useState<BinTab>('media');
  const activeTab = externalTab ?? internalTab;
  const setActiveTab = (tab: BinTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };
  const [tplCat, setTplCat] = useState<TemplateCategory>('popups');
  const [effectCat, setEffectCat] = useState<string>('Alle');
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<MediaFilter>('all');
  const [sortBy, setSortBy] = useState<MediaSort>('recent');
  const [viewMode, setViewMode] = useState<MediaViewMode>(() => {
    try {
      return window.localStorage.getItem(MEDIA_VIEW_STORAGE_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const setMediaViewMode = (mode: MediaViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(MEDIA_VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!isExternalFileDrag(e)) {
      setIsDragging(false);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length === 0 && e.dataTransfer.items) {
      for (let i = 0; i < e.dataTransfer.items.length; i++) {
        const item = e.dataTransfer.items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
    }
    if (files.length > 0) {
      (e.nativeEvent as DragEvent & { __qcHandled?: boolean }).__qcHandled = true;
      onFilesSelected(files);
      return;
    }
    const paths = extractDroppedFilePaths(e);
    if (paths.length > 0 && onPathsSelected) {
      (e.nativeEvent as DragEvent & { __qcHandled?: boolean }).__qcHandled = true;
      onPathsSelected(paths);
    }
  };

  const cycleSort = () => {
    setSortBy((prev) => (prev === 'recent' ? 'name' : prev === 'name' ? 'duration' : 'recent'));
  };

  const sortLabel = sortBy === 'recent' ? 'Neu' : sortBy === 'name' ? 'A–Z' : 'Dauer';

  const videoCount = useMemo(() => media.filter((m) => m.type === 'video').length, [media]);
  const audioCount = useMemo(() => media.filter((m) => m.type === 'audio').length, [media]);
  const imageCount = useMemo(() => media.filter((m) => m.type === 'image').length, [media]);

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = media.filter((m) => {
      if (filter !== 'all' && m.type !== filter) return false;
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
    if (sortBy === 'name') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'de'));
    } else if (sortBy === 'duration') {
      list = [...list].sort((a, b) => b.duration - a.duration);
    } else {
      list = [...list].reverse();
    }
    return list;
  }, [media, filter, searchQuery, sortBy]);

  return (
    <aside
      className="studio-panel flex h-full w-full shrink-0 flex-col overflow-hidden select-none"
      onDragOver={(e) => {
        if (!isExternalFileDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'copy';
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragging(false);
        }
      }}
      onDrop={handleDrop}
    >
      {/* Header */}
      <div className="qc-mediabin-header flex items-center justify-between px-3 pt-3 pb-2 gap-1.5">
        <div className="qc-mediabin-tabs studio-well flex flex-1 items-center gap-0.5 rounded-xl p-0.5 min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('media')}
            className={`qc-mediabin-tab flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'media' ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            <Film className="qc-mediabin-tab-icon hidden h-3.5 w-3.5 shrink-0" />
            <span>Medien{media.length > 0 ? ` (${media.length})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('effects')}
            className={`qc-mediabin-tab flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'effects' ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="qc-mediabin-tab-icon hidden h-3.5 w-3.5 shrink-0" />
            <span>Effekte</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`qc-mediabin-tab flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'templates' ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            <Layers className="qc-mediabin-tab-icon hidden h-3.5 w-3.5 shrink-0" />
            <span>Vorlagen</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          title="Video, Audio oder Bild importieren"
        >
          <Plus className="h-3 w-3" />
          Import
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.mkv,.mov,.avi,.m4v,.flac,.ogg,.opus"
          className="hidden"
          onChange={(e) => {
            const list = e.target.files ? Array.from(e.target.files) : [];
            if (list.length > 0) {
              setActiveTab('media');
              onFilesSelected(list);
            }
            e.target.value = '';
          }}
        />
      </div>

      {activeTab === 'media' ? (
        <>
          {/* Search & filter controls when media exists */}
          {media.length > 0 && (
            <div className="px-3 pb-2.5 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Suchen…"
                  className="studio-well w-full rounded-lg py-1.5 pl-8 pr-7 text-[11px] text-zinc-100 placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-[var(--qc-accent-ring)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 cursor-pointer"
                    aria-label="Suche leeren"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <div className="studio-well flex items-center gap-0.5 rounded-lg p-0.5">
                  {(
                    [
                      ['all', `Alle`],
                      ['video', `V ${videoCount}`],
                      ['audio', `A ${audioCount}`],
                      ['image', `B ${imageCount}`],
                    ] as Array<[MediaFilter, string]>
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilter(id)}
                      className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        filter === id ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <div
                    className="studio-well flex items-center gap-0.5 rounded-lg p-0.5"
                    role="group"
                    aria-label="Medien-Ansicht"
                  >
                    <button
                      type="button"
                      onClick={() => setMediaViewMode('list')}
                      className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        viewMode === 'list' ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                      }`}
                      title="Listenansicht"
                      aria-label="Listenansicht"
                    >
                      <List className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMediaViewMode('grid')}
                      className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        viewMode === 'grid' ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                      }`}
                      title="Kachelansicht"
                      aria-label="Kachelansicht"
                    >
                      <LayoutGrid className="h-3 w-3" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={cycleSort}
                    className="studio-btn flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-semibold text-zinc-300 whitespace-nowrap shrink-0 cursor-pointer"
                    title="Sortierung wechseln"
                  >
                    <ArrowUpDown className="h-2.5 w-2.5" />
                    {sortLabel}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2.5">
            {/* Soft recessed drop zone */}
            <button
              type="button"
              onClick={() => {
                if (mediaImportMode === 'reference' && onPickLocalFiles) {
                  void onPickLocalFiles().then((handled) => {
                    if (!handled) inputRef.current?.click();
                  });
                } else {
                  inputRef.current?.click();
                }
              }}
              className={`flex w-full flex-col items-center justify-center gap-1 rounded-xl px-3 text-center transition-all cursor-pointer ${
                media.length === 0 ? 'py-5' : 'py-2.5'
              } ${
                isDragging
                  ? 'bg-[var(--qc-accent-soft)] text-zinc-100 shadow-[inset_0_0_0_1.5px_var(--qc-accent)]'
                  : 'studio-well text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <div
                className={`flex items-center justify-center rounded-xl bg-[#181822] shadow-[0_4px_10px_rgba(0,0,0,0.45)] ${
                  media.length === 0 ? 'h-9 w-9' : 'h-7 w-7'
                }`}
              >
                <Upload className={media.length === 0 ? 'h-4 w-4 text-zinc-300' : 'h-3.5 w-3.5 text-zinc-300'} />
              </div>
              <span className="mt-0.5 text-[11px] font-medium">
                {media.length === 0 ? 'Video oder Audio hier ablegen' : 'Weitere Dateien ablegen'}
              </span>
              {media.length === 0 && (
                <span className="text-[10px] text-zinc-500">
                  {mediaImportMode === 'reference'
                    ? 'Verknüpft direkt aus eigenem Ordner · MP4, MOV, MKV, MP3, WAV'
                    : 'Unbegrenzt (Chunk-Upload) · MP4, MOV, MKV, MP3, WAV'}
                </span>
              )}
            </button>

            {/* Active uploads progress */}
            {uploads.length > 0 && (
              <div className="space-y-2">
                {uploads.map((u) => (
                  <div key={u.id} className="studio-surface rounded-xl p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="flex min-w-0 items-center gap-1.5 font-medium text-zinc-200">
                        {!u.error && <Loader2 className="h-3 w-3 shrink-0 animate-spin text-[var(--qc-accent)]" />}
                        <span className="truncate">{u.filename}</span>
                      </span>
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

            {/* Quick actions */}
            <input
              ref={relinkInputRef}
              type="file"
              accept="video/*,audio/*,image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                const target = relinkTargetRef.current;
                if (file && target && onRelinkMedia) {
                  onRelinkMedia(target, file);
                }
                relinkTargetRef.current = null;
                e.target.value = '';
              }}
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onAddPopup()}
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
              {onAddAdjustmentLayer && (
                <button
                  type="button"
                  onClick={onAddAdjustmentLayer}
                  className="studio-btn flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[10px] font-semibold text-purple-200 whitespace-nowrap cursor-pointer"
                  title="Einstellungsebene über den Clips einfügen"
                >
                  <Sparkles className="h-3 w-3 text-purple-300" />
                  Einstellungsebene
                </button>
              )}
              {onCheckAvailability && media.length > 0 && (
                <button
                  type="button"
                  onClick={onCheckAvailability}
                  disabled={isCheckingAvailability}
                  className="studio-btn flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[10px] font-semibold text-zinc-300 whitespace-nowrap disabled:opacity-60 cursor-pointer"
                  title="Prüfen, ob alle Mediendateien noch auf dem Server vorhanden sind"
                >
                  {isCheckingAvailability ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  {isCheckingAvailability ? 'Prüfe…' : 'Prüfen'}
                </button>
              )}
            </div>

            {/* Media list */}
            {media.length === 0 ? (
              <div className="pt-2 text-center space-y-2">
                <p className="text-[11px] leading-relaxed text-zinc-500 px-2">
                  Ziehe eigene Clips rein oder nutze eine kurze Vorlage zum Testen.
                </p>
                <button
                  type="button"
                  onClick={onGenerateDemo}
                  disabled={isGeneratingDemo}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-zinc-500 hover:bg-white/[0.04] hover:text-zinc-200 transition-colors disabled:opacity-45 cursor-pointer"
                >
                  {isGeneratingDemo ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="h-3 w-3 opacity-70" />
                  )}
                  {isGeneratingDemo ? 'Erstelle Testprojekt…' : 'Testprojekt laden'}
                </button>
              </div>
            ) : filteredMedia.length === 0 ? (
              <div className="studio-well rounded-xl p-4 text-center text-[11px] text-zinc-500">
                Keine Treffer für diesen Filter.
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(122px,1fr))] gap-2">
                {filteredMedia.map((asset) => (
                  <div
                    key={asset.id}
                    draggable={false}
                    onPointerDown={(e) => startPointerDrag(e, makeMediaDragPayload(asset))}
                    onDoubleClick={() => onAddMediaToTimeline(asset)}
                    className="studio-surface group flex cursor-grab active:cursor-grabbing flex-col overflow-hidden rounded-xl transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                    title="In eine Timeline-Spur ziehen oder doppelklicken"
                  >
                    <div
                      className={`relative aspect-video w-full overflow-hidden flex items-center justify-center shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)] pointer-events-none ${
                        asset.type === 'video' ? 'bg-[#171929]' : asset.type === 'image' ? 'bg-[#2a1f2d]' : 'bg-[#122220]'
                      }`}
                    >
                      {asset.thumbnailUrl || asset.type === 'image' ? (
                        <img
                          src={asset.thumbnailUrl || asset.url}
                          alt={asset.name}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      ) : asset.type === 'video' ? (
                        <Film className="h-6 w-6 text-indigo-300/70" />
                      ) : (
                        <Music className="h-6 w-6 text-teal-300/80" />
                      )}
                      <span className="absolute bottom-1 right-1 rounded-md bg-black/75 px-1 font-mono text-[9px] tabular-nums text-zinc-100">
                        {asset.type === 'image' ? 'BILD' : formatDurationShort(asset.duration)}
                      </span>
                      <div className="pointer-events-auto absolute right-1 top-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddMediaToTimeline(asset);
                          }}
                          className="flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-zinc-100 hover:bg-black cursor-pointer"
                          title="Zur Timeline hinzufügen"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteMedia(asset);
                          }}
                          className="flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-zinc-300 hover:bg-black hover:text-rose-400 cursor-pointer"
                          title="Aus Medienlager entfernen"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="space-y-1 p-2">
                      <p className="truncate text-[11px] font-semibold text-zinc-100">{asset.name}</p>
                      <p className="truncate font-mono text-[9.5px] tabular-nums text-zinc-500">
                        {(asset.type === 'video' || asset.type === 'image') && asset.width > 0
                          ? `${asset.width}×${asset.height}`
                          : asset.type === 'image'
                            ? 'Bild'
                            : 'Audio'}
                        {' · '}
                        {formatBytes(asset.size)}
                      </p>
                      {asset.offline && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Offline
                          </span>
                          {onRelinkMedia && (
                            <button
                              type="button"
                              disabled={relinkingMediaId === asset.id}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                relinkTargetRef.current = asset;
                                relinkInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-60 cursor-pointer"
                              title="Fehlende Datei neu verknüpfen"
                            >
                              {relinkingMediaId === asset.id ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : (
                                <Link2 className="h-2.5 w-2.5" />
                              )}
                              {relinkingMediaId === asset.id ? 'Lädt…' : 'Link'}
                            </button>
                          )}
                        </div>
                      )}
                      {(() => {
                        const usedCount = mediaUsageCounts?.[asset.id] ?? 0;
                        const hasUsageBadge = mediaUsageCounts !== undefined;
                        const showProxy = !asset.offline && asset.type === 'video';
                        const showLinked = Boolean(asset.isLinked && !asset.offline);
                        if (!hasUsageBadge && !showProxy && !showLinked) return null;
                        return (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            {showLinked && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300"
                                title={asset.sourcePath ? `Verknüpft: ${asset.sourcePath}` : 'Direkt aus eigenem Ordner verknüpft'}
                              >
                                <Link2 className="h-2.5 w-2.5" />
                                Verknüpft
                              </span>
                            )}
                            {hasUsageBadge &&
                              (usedCount > 0 ? (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectClipsForMedia?.(asset);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                                  title={
                                    usedCount === 1
                                      ? 'Im Zeitstrahl genutzt – Klicken, um den Clip zu markieren'
                                      : `Im Zeitstrahl ${usedCount}× genutzt – Klicken, um alle ${usedCount} Clips zu markieren`
                                  }
                                >
                                  <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                                  {usedCount === 1 ? '1× im Zeitstrahl' : `${usedCount}× im Zeitstrahl`}
                                </button>
                              ) : (
                                <span
                                  className="inline-flex items-center rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-zinc-500"
                                  title="Aktuell nicht im Zeitstrahl verwendet"
                                >
                                  Ungenutzt
                                </span>
                              ))}
                            {showProxy &&
                              (asset.proxyStatus === 'generating' ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-medium tabular-nums text-indigo-200">
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  {asset.proxyProgress ?? 0}%
                                </span>
                              ) : asset.proxyStatus === 'ready' ? (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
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
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onGenerateProxy(asset);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-[#12121b] px-1.5 py-0.5 font-mono text-[9px] font-medium text-zinc-400 hover:bg-indigo-500/20 hover:text-indigo-200 transition-colors cursor-pointer"
                                  title="720p All-Intra Proxy erzeugen"
                                >
                                  <Zap className="h-2.5 w-2.5" />
                                  All-I Proxy
                                </button>
                              ))}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredMedia.map((asset) => (
                  <div
                    key={asset.id}
                    draggable={false}
                    onPointerDown={(e) => startPointerDrag(e, makeMediaDragPayload(asset))}
                    onDoubleClick={() => onAddMediaToTimeline(asset)}
                    className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                    title="In eine Timeline-Spur ziehen oder doppelklicken"
                  >
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition-colors group-hover:text-zinc-400" />
                    <div
                      className={`relative flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg shadow-[inset_0_2px_6px_rgba(0,0,0,0.6)] pointer-events-none ${
                        asset.type === 'video' ? 'bg-[#171929]' : asset.type === 'image' ? 'bg-[#2a1f2d]' : 'bg-[#122220]'
                      }`}
                    >
                      {asset.thumbnailUrl || asset.type === 'image' ? (
                        <img
                          src={asset.thumbnailUrl || asset.url}
                          alt={asset.name}
                          draggable={false}
                          className="h-full w-full object-cover"
                        />
                      ) : asset.type === 'video' ? (
                        <Film className="h-4 w-4 text-indigo-300/70" />
                      ) : (
                        <Music className="h-4 w-4 text-teal-300/80" />
                      )}
                      <span className="absolute bottom-1 right-1 rounded-md bg-black/75 px-1 font-mono text-[9px] tabular-nums text-zinc-100">
                        {asset.type === 'image' ? 'BILD' : formatDurationShort(asset.duration)}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-zinc-100">{asset.name}</p>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <p className="truncate font-mono text-[10px] tabular-nums text-zinc-500">
                          {(asset.type === 'video' || asset.type === 'image') && asset.width > 0
                            ? `${asset.width}×${asset.height}`
                            : asset.type === 'image'
                              ? 'Bild'
                              : 'Audio'}
                          {' · '}
                          {formatBytes(asset.size)}
                        </p>
                      </div>
                      {asset.offline && (
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            Offline
                          </span>
                          {onRelinkMedia && (
                            <button
                              type="button"
                              disabled={relinkingMediaId === asset.id}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                relinkTargetRef.current = asset;
                                relinkInputRef.current?.click();
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-60 cursor-pointer"
                              title="Fehlende Datei neu verknüpfen (alle Schnitte bleiben erhalten)"
                            >
                              {relinkingMediaId === asset.id ? (
                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                              ) : (
                                <Link2 className="h-2.5 w-2.5" />
                              )}
                              {relinkingMediaId === asset.id ? 'Lädt…' : 'Neu verknüpfen'}
                            </button>
                          )}
                        </div>
                      )}
                      {(() => {
                        const usedCount = mediaUsageCounts?.[asset.id] ?? 0;
                        const hasUsageBadge = mediaUsageCounts !== undefined;
                        const showProxy = !asset.offline && asset.type === 'video';
                        const showLinked = Boolean(asset.isLinked && !asset.offline);
                        if (!hasUsageBadge && !showProxy && !showLinked) return null;
                        return (
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            {showLinked && (
                              <span
                                className="inline-flex items-center gap-0.5 rounded-md bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300"
                                title={asset.sourcePath ? `Verknüpft: ${asset.sourcePath}` : 'Direkt aus eigenem Ordner verknüpft'}
                              >
                                <Link2 className="h-2.5 w-2.5" />
                                Verknüpft
                              </span>
                            )}
                            {hasUsageBadge &&
                              (usedCount > 0 ? (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectClipsForMedia?.(asset);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 ring-1 ring-emerald-400/25 hover:bg-emerald-500/25 transition-colors cursor-pointer"
                                  title={
                                    usedCount === 1
                                      ? 'Im Zeitstrahl genutzt – Klicken, um den Clip zu markieren'
                                      : `Im Zeitstrahl ${usedCount}× genutzt – Klicken, um alle ${usedCount} Clips zu markieren`
                                  }
                                >
                                  <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
                                  {usedCount === 1 ? '1× im Zeitstrahl' : `${usedCount}× im Zeitstrahl`}
                                </button>
                              ) : (
                                <span
                                  className="inline-flex items-center rounded-md bg-white/[0.04] px-1.5 py-0.5 text-[9px] font-medium text-zinc-500"
                                  title="Aktuell nicht im Zeitstrahl verwendet"
                                >
                                  Ungenutzt
                                </span>
                              ))}
                            {showProxy &&
                              (asset.proxyStatus === 'generating' ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[9px] font-medium tabular-nums text-indigo-200">
                                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                  Proxy {asset.proxyProgress ?? 0}%
                                </span>
                              ) : asset.proxyStatus === 'ready' ? (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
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
                                  onPointerDown={(e) => e.stopPropagation()}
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
                              ))}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="flex flex-col gap-1 shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddMediaToTimeline(asset);
                        }}
                        className="studio-btn flex h-6 w-6 items-center justify-center rounded-md cursor-pointer"
                        title="Zur Timeline hinzufügen"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteMedia(asset);
                        }}
                        className="studio-btn flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:text-rose-400 cursor-pointer"
                        title="Aus Medienlager entfernen"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Subtle footer test-project trigger when media list already has items */}
          {media.length > 0 && (
            <div className="flex items-center justify-center px-3 py-1.5">
              <button
                type="button"
                onClick={onGenerateDemo}
                disabled={isGeneratingDemo}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium text-zinc-600 hover:text-zinc-300 transition-colors disabled:opacity-40 cursor-pointer"
              >
                {isGeneratingDemo ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : (
                  <Sparkles className="h-2.5 w-2.5 opacity-60" />
                )}
                {isGeneratingDemo ? 'Erstelle Testprojekt…' : 'Testprojekt'}
              </button>
            </div>
          )}
        </>
      ) : activeTab === 'effects' ? (
        /* ---- QUICK EFFECTS TAB (Built-in + User-Created) ---- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="px-3 pb-2 space-y-2">
            {onOpenEffectCreator && (
              <button
                type="button"
                onClick={onOpenEffectCreator}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--qc-accent)] px-3 py-2 text-[11px] font-bold text-white shadow transition hover:brightness-110 cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                Eigenen Effekt bauen
              </button>
            )}
            <div className="flex flex-wrap gap-1">
              {['Alle', 'VFX', 'Audio', 'Eigenes', 'Kino', 'Glow', 'Glitch', 'Retro', 'Dynamik', 'Farbe'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setEffectCat(cat)}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                    effectCat === cat
                      ? 'bg-[var(--qc-accent-soft)] text-zinc-100 ring-1 ring-[var(--qc-accent)]/60'
                      : 'studio-well text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <p className="px-0.5 text-[10px] text-zinc-500">
              Auf einen Video-Clip ziehen oder doppelklicken.
            </p>
          </div>
          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
            {customEffects
              .filter((fx) => effectCat === 'Alle' || fx.category === effectCat || (effectCat === 'Eigenes' && !fx.isBuiltIn))
              .map((fx) => (
                <div
                  key={fx.id}
                  draggable={false}
                  onPointerDown={(e) =>
                    startPointerDrag(e, {
                      type: 'template',
                      kind: 'effect',
                      id: fx.id,
                      label: fx.name,
                      color: fx.accentHex || 'var(--qc-accent)',
                    })
                  }
                  onDoubleClick={() =>
                    onQuickApplyTemplate({
                      kind: 'effect',
                      id: fx.id,
                      label: fx.name,
                      color: fx.accentHex || 'var(--qc-accent)',
                    })
                  }
                  className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                  title={`${fx.description} · Ziehen oder doppelklicken`}
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                    style={{ backgroundColor: `${fx.accentHex}26`, color: fx.accentHex }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate text-[11px] font-semibold text-zinc-100">{fx.name}</p>
                      {!fx.isBuiltIn && (
                        <span className="shrink-0 rounded bg-[var(--qc-accent-soft)] px-1 text-[8px] font-bold uppercase text-[var(--qc-accent)]">
                          Neu
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[10px] text-zinc-500">
                      {fx.category} · {fx.layers.length} Ebenen
                    </p>
                  </div>
                </div>
              ))}
          </div>
        </div>
      ) : (
        /* ---- DRAGGABLE TEMPLATES LIBRARY ---- */
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="px-3 pb-2">
            <div className="studio-well flex flex-wrap items-center gap-0.5 rounded-xl p-1">
              {TEMPLATE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setTplCat(cat.id)}
                  className={`flex-1 rounded-lg px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    tplCat === cat.id ? 'studio-tab-active' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <p className="mt-2 px-0.5 text-[10px] text-zinc-500">
              {tplCat === 'popups' || tplCat === 'subtitles'
                ? 'Direkt an die gewünschte Stelle in eine Spur ziehen.'
                : 'Direkt auf einen passenden Clip in der Timeline ziehen.'}
            </p>
          </div>

          <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
            {tplCat === 'popups' &&
              POPUP_TEMPLATES.map((tpl) => {
                const th = POPUP_THEMES.find((x) => x.id === tpl.theme) ?? POPUP_THEMES[0];
                const accent = tpl.accentColor || th.accent;
                return (
                  <div
                    key={tpl.id}
                    draggable={false}
                    onPointerDown={(e) =>
                      startPointerDrag(e, {
                        type: 'template',
                        kind: 'popup',
                        id: tpl.id,
                        label: tpl.label,
                        duration: tpl.duration,
                        color: accent,
                      })
                    }
                    onDoubleClick={() => onAddPopup(tpl)}
                    className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                    title={`${tpl.desc} · Auf eine Spur ziehen oder doppelklicken`}
                  >
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                    <span
                      className="h-7 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: accent }}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-zinc-100">{tpl.label}</p>
                      <p className="truncate text-[10px] text-zinc-500">{tpl.defaultText}</p>
                    </div>
                    <span className="font-mono text-[9px] tabular-nums text-zinc-500 shrink-0">
                      {tpl.duration.toFixed(1)}s
                    </span>
                  </div>
                );
              })}

            {tplCat === 'subtitles' &&
              SUBTITLE_STYLES.map((st) => (
                <div
                  key={st.id}
                  draggable={false}
                  onPointerDown={(e) =>
                    startPointerDrag(e, {
                      type: 'template',
                      kind: 'subtitle',
                      id: st.id,
                      label: `Untertitel · ${st.label}`,
                      duration: 3,
                      color: '#f59e0b',
                    })
                  }
                  onDoubleClick={() =>
                    onQuickApplyTemplate({
                      kind: 'subtitle',
                      id: st.id,
                      label: `Untertitel · ${st.label}`,
                      duration: 3,
                      color: '#f59e0b',
                    })
                  }
                  className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2.5 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                  title="Auf die Untertitel-Spur (oder eine beliebige Spur) ziehen"
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-300">
                    <Subtitles className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-zinc-100">
                      Untertitel · {st.label}
                    </p>
                    <p className="truncate text-[10px] text-zinc-500">3.0s Block einfügen</p>
                  </div>
                </div>
              ))}

            {tplCat === 'color' &&
              COLOR_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  draggable={false}
                  onPointerDown={(e) =>
                    startPointerDrag(e, {
                      type: 'template',
                      kind: 'color',
                      id: preset.id,
                      label: preset.label,
                      color: '#a78bfa',
                    })
                  }
                  onDoubleClick={() =>
                    onQuickApplyTemplate({
                      kind: 'color',
                      id: preset.id,
                      label: preset.label,
                      color: '#a78bfa',
                    })
                  }
                  className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                  title="Auf einen Video-Clip in der Timeline ziehen"
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
                    <Palette className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-zinc-100">{preset.label}</p>
                    <p className="truncate text-[10px] text-zinc-500">Farbfilter-Preset</p>
                  </div>
                </div>
              ))}

            {tplCat === 'transitions' && (
              <>
                {onOpenTransitionCreator && (
                  <button
                    type="button"
                    onClick={onOpenTransitionCreator}
                    className="mb-1.5 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--qc-accent)] px-3 py-2 text-[11px] font-bold text-white shadow transition hover:brightness-110 cursor-pointer"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    Eigenen Übergang bauen
                  </button>
                )}
                {customTransitions.length > 0 && (
                  <div className="mb-2 space-y-1">
                    <div className="px-1 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
                      Quick Transitions ({customTransitions.length})
                    </div>
                    {customTransitions.map((ct) => (
                      <div
                        key={ct.id}
                        draggable={false}
                        onPointerDown={(e) =>
                          startPointerDrag(e, {
                            type: 'template',
                            kind: 'custom-transition',
                            id: ct.id,
                            label: ct.name,
                            duration: ct.duration,
                            color: ct.accentHex || 'var(--qc-accent)',
                          })
                        }
                        onDoubleClick={() =>
                          onQuickApplyTemplate({
                            kind: 'custom-transition',
                            id: ct.id,
                            label: ct.name,
                            duration: ct.duration,
                            color: ct.accentHex || 'var(--qc-accent)',
                          })
                        }
                        className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                        title={`${ct.description} · Auf einen Video-Clip ziehen`}
                      >
                        <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                        <div
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                          style={{ backgroundColor: `${ct.accentHex}26`, color: ct.accentHex }}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <p className="truncate text-[11px] font-semibold text-zinc-100">{ct.name}</p>
                            {!ct.isBuiltIn && (
                              <span className="rounded bg-[var(--qc-accent-soft)] px-1 text-[8px] font-bold uppercase text-[var(--qc-accent)]">
                                Eigen
                              </span>
                            )}
                          </div>
                          <p className="truncate text-[10px] text-zinc-500">
                            {ct.category} · {ct.duration.toFixed(2)}s
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {TRANSITIONS.map((tr) => (
                  <div
                    key={tr.id}
                    draggable={false}
                    onPointerDown={(e) =>
                      startPointerDrag(e, {
                        type: 'template',
                        kind: 'transition',
                        id: tr.id,
                        label: tr.label,
                        color: '#6366f1',
                      })
                    }
                    onDoubleClick={() =>
                      onQuickApplyTemplate({
                        kind: 'transition',
                        id: tr.id,
                        label: tr.label,
                        color: '#6366f1',
                      })
                    }
                    className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                    title="Auf einen Video-Clip in der Timeline ziehen"
                  >
                    <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
                      <Wand2 className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-zinc-100">{tr.label}</p>
                      <p className="truncate text-[10px] text-zinc-500 capitalize">{tr.category}</p>
                    </div>
                  </div>
                ))}
              </>
            )}

            {tplCat === 'audiofx' &&
              AUDIO_FX_PRESETS.map((preset) => (
                <div
                  key={preset.id}
                  draggable={false}
                  onPointerDown={(e) =>
                    startPointerDrag(e, {
                      type: 'template',
                      kind: 'audiofx',
                      id: preset.id,
                      label: preset.label,
                      color: '#2dd4bf',
                    })
                  }
                  onDoubleClick={() =>
                    onQuickApplyTemplate({
                      kind: 'audiofx',
                      id: preset.id,
                      label: preset.label,
                      color: '#2dd4bf',
                    })
                  }
                  className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                  title="Auf einen Video- oder Audio-Clip in der Timeline ziehen"
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-500/15 text-teal-300">
                    <Music className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-zinc-100">{preset.label}</p>
                    <p className="truncate text-[10px] text-zinc-500">Audio-Effekt-Preset</p>
                  </div>
                </div>
              ))}

            {tplCat === 'anim' &&
              CLIP_ANIMATIONS.map((anim) => (
                <div
                  key={anim.id}
                  draggable={false}
                  onPointerDown={(e) =>
                    startPointerDrag(e, {
                      type: 'template',
                      kind: 'anim',
                      id: anim.id,
                      label: anim.label,
                      color: '#f472b6',
                    })
                  }
                  onDoubleClick={() =>
                    onQuickApplyTemplate({
                      kind: 'anim',
                      id: anim.id,
                      label: anim.label,
                      color: '#f472b6',
                    })
                  }
                  className="studio-surface group flex cursor-grab active:cursor-grabbing items-center gap-2 rounded-xl p-2 transition-transform duration-150 hover:-translate-y-0.5 touch-none"
                  title="Auf einen Video-Clip in der Timeline ziehen"
                >
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-zinc-600 group-hover:text-zinc-400" />
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-pink-500/15 text-pink-300">
                    <Sparkles className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11px] font-semibold text-zinc-100">{anim.label}</p>
                    <p className="truncate text-[10px] text-zinc-500">{anim.group}</p>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}
    </aside>
  );
};
