import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Minimize2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import {
  clampClipSpeed,
  getAspectRatioSpec,
  getClipDuration,
  MAX_PREVIEW_PLAYBACK_RATE,
  POPUP_THEMES,
} from '../catalog';
import type {
  AspectRatioId,
  AudioClip,
  ClipMaskSettings,
  CustomEffectDef,
  CustomTransitionDef,
  MediaAsset,
  PopupItem,
  PreviewQuality,
  ProjectState,
  VideoClip,
} from '../types';
import {
  applyCustomEffectsOverlay,
  type AudioReactiveFrame,
  buildAutoKeyframePatch,
  buildCssFilter,
  computeClipAnimTransform,
  computePopupVisualState,
  evaluateClipKeyframes,
  evaluateCropZoom,
  evaluateVolumeKeyframes,
  generateSyntheticAudioFrame,
  renderCustomTransitionFrame,
  renderTransitionFrame,
} from '../utils/animations';
import { applyLutToImageData, ensureLutLoaded, getCachedLut } from '../utils/lutParser';
import { LiveAudioFxManager } from '../utils/liveAudioFx';
import { applyCanvas2DChromaKey, WebGLCompositor } from '../utils/webglCompositor';
import type { AudioMeterSnapshot } from './AudioMixer';

const FS_MIN_ZOOM = 1;
const FS_MAX_ZOOM = 5;
const FS_ZOOM_STEP = 0.25;

export interface PreviewCanvasHandle {
  captureScreenshot: () => { dataUrl: string; width: number; height: number } | null;
}

function getFullProjectResolution(ar: AspectRatioId): { width: number; height: number } {
  switch (ar) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '21:9':
      return { width: 2520, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

interface PreviewCanvasProps {
  project: ProjectState;
  playheadRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  selectedClipIds: string[];
  selectedPopupId: string | null;
  onSelectClip: (id: string, additive?: boolean) => void;
  onSelectPopup: (id: string | null) => void;
  onUpdateClip: (id: string, patch: Partial<VideoClip>, recordHistory?: boolean) => void;
  onUpdatePopup: (id: string, patch: Partial<PopupItem>, recordHistory?: boolean) => void;
  onSnapshotHistory: () => void;
  onPlayheadSync: (t: number) => void;
  primaryPlaybackStateRef: React.MutableRefObject<'idle' | 'playing' | 'buffering'>;
  renderVersion: number;
  seekVersion: number;
  renderEngine?: 'webgl2' | 'canvas2d';
  previewQuality?: PreviewQuality;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  customEffects?: CustomEffectDef[];
  customTransitions?: CustomTransitionDef[];
  masterVolume?: number;
  masterMuted?: boolean;
  meterRef?: React.MutableRefObject<AudioMeterSnapshot>;
}

interface ClipBox {
  clipId: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
}

const PREWARM_LEAD_SEC = 0.4;
const SECONDARY_DRIFT_COOLDOWN_MS = 1500;
const SECONDARY_DRIFT_TOLERANCE_SEC = 0.65;
const SNAP_THRESHOLD_PCT = 2.0;

function isMediaSeekableAt(el: HTMLMediaElement, targetTime: number): boolean {
  if (el.readyState < 1) return false;
  if (!Number.isFinite(el.duration) || el.duration <= 0) return false;
  try {
    const sk = el.seekable;
    if (!sk || sk.length === 0) return false;
    const clamped = Math.max(0, Math.min(el.duration, targetTime));
    for (let i = 0; i < sk.length; i++) {
      if (clamped >= sk.start(i) - 0.1 && clamped <= sk.end(i) + 0.1) {
        return sk.end(i) > 0.5 || targetTime <= 0.5;
      }
    }
  } catch {
    return false;
  }
  return false;
}

function isLiveProxyStream(el: HTMLMediaElement, useProxy: boolean): boolean {
  if (!useProxy) return false;
  if (!Number.isFinite(el.duration) || el.duration <= 0) return true;
  try {
    return el.seekable.length === 0 || el.seekable.end(el.seekable.length - 1) <= 0.5;
  } catch {
    return true;
  }
}

export const PreviewCanvas = React.forwardRef<PreviewCanvasHandle, PreviewCanvasProps>(({
  project,
  playheadRef,
  isPlaying,
  selectedClipIds,
  selectedPopupId,
  onSelectClip,
  onSelectPopup,
  onUpdateClip,
  onUpdatePopup,
  onSnapshotHistory,
  onPlayheadSync,
  primaryPlaybackStateRef,
  renderVersion,
  seekVersion,
  renderEngine = 'webgl2',
  previewQuality = 1,
  isFullscreen = false,
  onToggleFullscreen,
  customEffects = [],
  customTransitions = [],
  masterVolume = 1,
  masterMuted = false,
  meterRef,
}, ref) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fsZoom, setFsZoom] = useState(1);
  const [fsPan, setFsPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const fsZoomRef = useRef(1);
  fsZoomRef.current = fsZoom;
  const fsPanRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  fsPanRef.current = fsPan;
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    initPanX: number;
    initPanY: number;
  } | null>(null);

  const videoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const lastGoodFrameRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const lastGoodFrameTimeRef = useRef<Map<string, number>>(new Map());
  const transFromCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const transToCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chromaScratchRef = useRef<HTMLCanvasElement | null>(null);
  const lutScratchRef = useRef<HTMLCanvasElement | null>(null);
  const maskScratchRef = useRef<HTMLCanvasElement | null>(null);
  const maskShapeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const adjScratchRef = useRef<HTMLCanvasElement | null>(null);
  const lastGoodCompositeRef = useRef<HTMLCanvasElement | null>(null);
  const lastGoodCompositeHasContentRef = useRef<boolean>(false);
  const audioFxRef = useRef<LiveAudioFxManager | null>(null);
  if (!audioFxRef.current && typeof window !== 'undefined') {
    audioFxRef.current = new LiveAudioFxManager();
  }
  const webglRef = useRef<WebGLCompositor | null>(null);
  const renderEngineRef = useRef<'webgl2' | 'canvas2d'>(renderEngine);
  renderEngineRef.current = renderEngine;
  const previewQualityRef = useRef<PreviewQuality>(previewQuality);
  previewQualityRef.current = previewQuality;
  const lastSeekTimeRef = useRef<Map<string, number>>(new Map());
  const lastDriftFixRef = useRef<Map<string, number>>(new Map());
  const pendingSeekRef = useRef<Map<string, { target: number; issuedAt: number; retries?: number }>>(new Map());
  const masterBufferWatchRef = useRef<{ clipId: string | null; since: number; lastTime: number; rekicked: boolean }>({
    clipId: null,
    since: 0,
    lastTime: -1,
    rekicked: false,
  });
  const masterSyncLockRef = useRef<{ clipId: string | null; locked: boolean }>({
    clipId: null,
    locked: false,
  });
  const lastHandledSeekVersionRef = useRef<number>(seekVersion);
  const prevIsPlayingRef = useRef<boolean>(isPlaying);
  const seekVersionRef = useRef<number>(seekVersion);
  seekVersionRef.current = seekVersion;
  const clipBoxesRef = useRef<Map<string, ClipBox>>(new Map());

  const projectRef = useRef(project);
  projectRef.current = project;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [activeOverlayBoxes, setActiveOverlayBoxes] = useState<ClipBox[]>([]);
  const [proxyFallbackIds, setProxyFallbackIds] = useState<Set<string>>(() => new Set());
  const [proxyStartByClip, setProxyStartByClip] = useState<Record<string, number>>({});
  const proxyStartRef = useRef<Record<string, number>>({});
  proxyStartRef.current = proxyStartByClip;
  const proxyFallbackRef = useRef<Set<string>>(proxyFallbackIds);
  proxyFallbackRef.current = proxyFallbackIds;
  const proxyReloadTimerRef = useRef<Map<string, number>>(new Map());
  const lastProxyReloadTargetRef = useRef<Map<string, number>>(new Map());
  const thumbImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const imageAssetCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const customEffectsRef = useRef<CustomEffectDef[]>(customEffects);
  customEffectsRef.current = customEffects;
  const customTransitionsRef = useRef<CustomTransitionDef[]>(customTransitions);
  customTransitionsRef.current = customTransitions;
  const masterVolumeRef = useRef<number>(masterVolume);
  masterVolumeRef.current = masterVolume;
  const masterMutedRef = useRef<boolean>(masterMuted);
  masterMutedRef.current = masterMuted;
  const meterRefHolder = useRef(meterRef);
  meterRefHolder.current = meterRef;
  const meterPhaseRef = useRef<number>(0);
  const lastBoxesKeyRef = useRef('');
  const onPlayheadSyncRef = useRef(onPlayheadSync);
  onPlayheadSyncRef.current = onPlayheadSync;
  const playBlockedRef = useRef<Set<string>>(new Set());
  const dragRef = useRef<{
    mode: 'move-clip' | 'scale-clip' | 'move-popup';
    id: string;
    startX: number;
    startY: number;
    initXPct: number;
    initYPct: number;
    initScale: number;
    initDist: number;
    rectW: number;
    rectH: number;
    boxCx: number;
    boxCy: number;
  } | null>(null);

  const spec = useMemo(() => getAspectRatioSpec(project.aspectRatio), [project.aspectRatio]);
  const mediaMap = useMemo(() => new Map<string, MediaAsset>(project.media.map((m) => [m.id, m])), [project.media]);

  const videoClips = useMemo(
    () => project.clips.filter((c): c is VideoClip => c.kind === 'video'),
    [project.clips]
  );
  const audioClips = useMemo(
    () => project.clips.filter((c): c is AudioClip => c.kind === 'audio'),
    [project.clips]
  );

  // Clean up orphaned media elements when clips are removed
  useEffect(() => {
    const vIds = new Set(videoClips.map((c) => c.id));
    for (const [id, el] of videoElsRef.current.entries()) {
      if (!vIds.has(id)) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        videoElsRef.current.delete(id);
        lastGoodFrameRef.current.delete(id);
        lastGoodFrameTimeRef.current.delete(id);
        pendingSeekRef.current.delete(id);
      }
    }
    const aIds = new Set(audioClips.map((c) => c.id));
    for (const [id, el] of audioElsRef.current.entries()) {
      if (!aIds.has(id)) {
        el.pause();
        el.removeAttribute('src');
        el.load();
        audioElsRef.current.delete(id);
        pendingSeekRef.current.delete(id);
      }
    }
  }, [videoClips, audioClips]);

  // Reset live-stream proxy offsets as soon as a cached seekable MP4 proxy is ready
  useEffect(() => {
    setProxyStartByClip((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const clip of videoClips) {
        const asset = mediaMap.get(clip.mediaId);
        if (asset?.proxyStatus === 'ready' && (next[clip.id] ?? 0) > 0) {
          next[clip.id] = 0;
          lastProxyReloadTargetRef.current.set(clip.id, 0);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [videoClips, mediaMap]);

  // Clear drift & play-blocked bookkeeping when playback toggles
  useEffect(() => {
    lastDriftFixRef.current.clear();
    playBlockedRef.current.clear();
    if (!isPlaying) {
      primaryPlaybackStateRef.current = 'idle';
      masterSyncLockRef.current = { clipId: null, locked: false };
    }
  }, [isPlaying, primaryPlaybackStateRef]);

  // Cleanup pending proxy reload timers, WebGL2 and Web Audio resources on unmount
  useEffect(() => {
    const unlockAudio = () => {
      audioFxRef.current?.unlock();
    };
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    const timers = proxyReloadTimerRef.current;
    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
      for (const id of timers.values()) {
        window.clearTimeout(id);
      }
      timers.clear();
      webglRef.current?.dispose();
      webglRef.current = null;
      audioFxRef.current?.dispose();
      audioFxRef.current = null;
    };
  }, []);

  // Draw single video clip onto target context using fitMode, transforms, filters, and offscreen lastGoodFrame cache
  const drawSingleVideoClip = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      clip: VideoClip,
      t: number,
      cw: number,
      ch: number,
      isPrimaryTrack: boolean
    ) => {
      const asset = mediaMap.get(clip.mediaId);
      let source: CanvasImageSource | null = null;
      let sw = 0;
      let sh = 0;

      if (asset?.type === 'image') {
        let img = imageAssetCacheRef.current.get(asset.url);
        if (!img) {
          img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = asset.url;
          img.onload = () => renderFrameRef.current?.();
          imageAssetCacheRef.current.set(asset.url, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          source = img;
          sw = img.naturalWidth;
          sh = img.naturalHeight;
        }
      } else {
        const el = videoElsRef.current.get(clip.id);
        if (!el) return;

        const cache = lastGoodFrameRef.current.get(clip.id);

        if (el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0 && (!el.seeking || !cache)) {
          let frameCanvas = cache;
          if (!frameCanvas) {
            frameCanvas = document.createElement('canvas');
            lastGoodFrameRef.current.set(clip.id, frameCanvas);
          }
          if (frameCanvas.width !== el.videoWidth || frameCanvas.height !== el.videoHeight) {
            frameCanvas.width = el.videoWidth;
            frameCanvas.height = el.videoHeight;
          }
          const fctx = frameCanvas.getContext('2d');
          if (fctx) {
            try {
              fctx.drawImage(el, 0, 0, frameCanvas.width, frameCanvas.height);
              lastGoodFrameTimeRef.current.set(clip.id, el.currentTime);
            } catch {
              // Keep previously cached valid frame on transient decode error
            }
          }
          if (frameCanvas.width > 0 && frameCanvas.height > 0) {
            source = frameCanvas;
            sw = frameCanvas.width;
            sh = frameCanvas.height;
          }
        } else if (cache && cache.width > 0 && cache.height > 0) {
          source = cache;
          sw = cache.width;
          sh = cache.height;
        } else if (asset?.thumbnailUrl) {
          // Draw clip thumbnail immediately while the browser decodes the first video frame
          let thumb = thumbImgCacheRef.current.get(asset.id);
          if (!thumb) {
            thumb = new Image();
            thumb.src = asset.thumbnailUrl;
            thumb.onload = () => renderFrameRef.current?.();
            thumbImgCacheRef.current.set(asset.id, thumb);
          }
          if (thumb.complete && thumb.naturalWidth > 0) {
            source = thumb;
            sw = thumb.naturalWidth;
            sh = thumb.naturalHeight;
          }
        }
      }

      if (!source || sw === 0 || sh === 0) return;

      const clipDur = getClipDuration(clip);
      const localT = Math.max(0, Math.min(clipDur, t - clip.start));
      const kf = evaluateClipKeyframes(clip, localT);
      const anim = computeClipAnimTransform(clip, localT, clipDur);
      const cropEval = evaluateCropZoom(clip.cropZoom, localT, clipDur);
      const cssFilter = buildCssFilter(clip, {
        brightness: kf.brightness,
        contrast: kf.contrast,
        saturation: kf.saturation,
        blur: kf.blur,
      });

      const fit = projectRef.current.fitMode;
      const baseScale = kf.scale || 1;
      const combinedScale = baseScale * anim.scale;

      ctx.save();
      ctx.globalAlpha *= Math.max(0, Math.min(1, (kf.opacity ?? 1) * anim.opacity));

      const cx = (kf.xPct / 100) * cw + anim.offsetX * cw;
      const cy = (kf.yPct / 100) * ch + anim.offsetY * ch;
      const totalRot = ((kf.rotation || 0) + anim.rotationDeg) * (Math.PI / 180);

      let drawW = cw;
      let drawH = ch;

      if (isPrimaryTrack) {
        const mediaAspect = sw / sh;
        const canvasAspect = cw / ch;

        if (fit === 'blur-bg' && !clip.chromaKey?.enabled && Math.abs(mediaAspect - canvasAspect) > 0.03) {
          ctx.save();
          ctx.filter = `${cssFilter === 'none' ? '' : cssFilter + ' '}blur(24px) brightness(0.75)`.trim();
          const bgScale = Math.max(cw / sw, ch / sh) * 1.12;
          const bw = sw * bgScale;
          const bh = sh * bgScale;
          ctx.drawImage(source, (cw - bw) / 2, (ch - bh) / 2, bw, bh);
          ctx.restore();
        }

        if (fit === 'cover') {
          const s = Math.max(cw / sw, ch / sh);
          drawW = sw * s;
          drawH = sh * s;
        } else {
          const s = Math.min(cw / sw, ch / sh);
          drawW = sw * s;
          drawH = sh * s;
        }
      } else {
        drawW = cw;
        drawH = (sh / sw) * cw;
      }

      const finalW = drawW * combinedScale;
      const finalH = drawH * combinedScale;

      ctx.translate(cx, cy);
      ctx.rotate(totalRot);
      const sx = (clip.flipH ? -1 : 1) * (anim.scaleX ?? 1);
      const sy = clip.flipV ? -1 : 1;
      if (sx !== 1 || sy !== 1) {
        ctx.scale(sx, sy);
      }

      const hasChromaKey = Boolean(clip.chromaKey?.enabled);
      const hasProGrade = Boolean(clip.proGrade?.enabled);
      const hasBasicGpuGrade =
        (kf.blur ?? 0) <= 0.1 &&
        (Math.abs(kf.brightness || 0) > 0.005 ||
          Math.abs((kf.contrast ?? 1) - 1) > 0.005 ||
          Math.abs((kf.saturation ?? 1) - 1) > 0.005 ||
          (clip.sepia ?? 0) > 0.01 ||
          clip.colorPreset === 'vintage' ||
          Math.abs(clip.hue ?? 0) > 0.5 ||
          Boolean(clip.invert) ||
          (kf.vignette || 0) > 0.02);

      const hasGpuGrade =
        hasChromaKey ||
        hasProGrade ||
        (renderEngineRef.current === 'webgl2' && hasBasicGpuGrade);

      let gpuGraded: HTMLCanvasElement | null = null;
      if (hasGpuGrade) {
        if (!webglRef.current) {
          webglRef.current = new WebGLCompositor();
        }
        if (webglRef.current.isAvailable()) {
          try {
            gpuGraded = webglRef.current.gradeSource(source as TexImageSource, sw, sh, {
              ...clip,
              brightness: kf.brightness,
              contrast: kf.contrast,
              saturation: kf.saturation,
              vignette: kf.vignette,
              blur: kf.blur,
            });
          } catch {
            gpuGraded = null;
          }
        }
      }

      let cpuKeyed: HTMLCanvasElement | null = null;
      if (hasChromaKey && !gpuGraded && clip.chromaKey) {
        if (!chromaScratchRef.current) {
          chromaScratchRef.current = document.createElement('canvas');
        }
        cpuKeyed = applyCanvas2DChromaKey(source, sw, sh, clip.chromaKey, chromaScratchRef.current);
      }

      const activeSource: CanvasImageSource = gpuGraded ?? cpuKeyed ?? source;
      const srcW = gpuGraded ? gpuGraded.width : cpuKeyed ? cpuKeyed.width : sw;
      const srcH = gpuGraded ? gpuGraded.height : cpuKeyed ? cpuKeyed.height : sh;

      // Apply dynamic zoom rect as sub-rectangle crop on the source media
      let sxCrop = 0;
      let syCrop = 0;
      let swCrop = srcW;
      let shCrop = srcH;
      if (cropEval.zoomRect) {
        sxCrop = Math.max(0, Math.min(srcW - 1, cropEval.zoomRect.x * srcW));
        syCrop = Math.max(0, Math.min(srcH - 1, cropEval.zoomRect.y * srcH));
        swCrop = Math.max(1, Math.min(srcW - sxCrop, cropEval.zoomRect.w * srcW));
        shCrop = Math.max(1, Math.min(srcH - syCrop, cropEval.zoomRect.h * srcH));
      }

      // Optional .cube 3D LUT processing (lazy loaded from /api/luts)
      let lutAppliedSource: CanvasImageSource = activeSource;
      let lutSx = sxCrop;
      let lutSy = syCrop;
      let lutSw = swCrop;
      let lutSh = shCrop;
      if (clip.lut?.serverFile && (clip.lut.intensity ?? 1) > 0.01) {
        const cachedLut = getCachedLut(clip.lut.serverFile);
        if (!cachedLut) {
          void ensureLutLoaded(clip.lut.serverFile).then((loaded) => {
            if (loaded) renderFrameRef.current?.();
          });
        } else {
          const maxDim = 640;
          const scaleFactor = Math.min(1, maxDim / Math.max(1, Math.max(swCrop, shCrop)));
          const lw = Math.max(1, Math.round(swCrop * scaleFactor));
          const lh = Math.max(1, Math.round(shCrop * scaleFactor));
          const lCanvas = getOrCreateBuffer(lutScratchRef, lw, lh);
          const lCtx = lCanvas.getContext('2d', { willReadFrequently: true });
          if (lCtx) {
            lCtx.clearRect(0, 0, lw, lh);
            lCtx.drawImage(activeSource, sxCrop, syCrop, swCrop, shCrop, 0, 0, lw, lh);
            const imgData = lCtx.getImageData(0, 0, lw, lh);
            applyLutToImageData(imgData, cachedLut, clip.lut.intensity ?? 1);
            lCtx.putImageData(imgData, 0, 0);
            lutAppliedSource = lCanvas;
            lutSx = 0;
            lutSy = 0;
            lutSw = lw;
            lutSh = lh;
          }
        }
      }

      // Optional blend mode
      const blendMode = clip.blendMode && clip.blendMode !== 'source-over' ? clip.blendMode : 'source-over';
      ctx.globalCompositeOperation = blendMode as GlobalCompositeOperation;

      // Apply edge crop & corner radius clip path
      const hasEdgeCrop =
        cropEval.cropLeft > 0.001 ||
        cropEval.cropRight > 0.001 ||
        cropEval.cropTop > 0.001 ||
        cropEval.cropBottom > 0.001 ||
        cropEval.cornerRadius > 0.001;

      if (hasEdgeCrop) {
        const cl = -finalW / 2 + finalW * cropEval.cropLeft;
        const ct = -finalH / 2 + finalH * cropEval.cropTop;
        const cwid = Math.max(1, finalW * (1 - cropEval.cropLeft - cropEval.cropRight));
        const chei = Math.max(1, finalH * (1 - cropEval.cropTop - cropEval.cropBottom));
        const cr = Math.min(cwid, chei) * 0.5 * cropEval.cornerRadius;
        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(cl, ct, cwid, chei, cr);
        } else {
          ctx.rect(cl, ct, cwid, chei);
        }
        ctx.clip();
      }

      const mask: ClipMaskSettings | undefined = clip.mask;
      const hasShapeMask = Boolean(mask?.enabled && mask.shape !== 'none');

      const drawGradedInto = (targetCtx: CanvasRenderingContext2D, dx: number, dy: number, dw: number, dh: number) => {
        if (gpuGraded) {
          targetCtx.filter = (kf.blur ?? 0) > 0.1 ? `blur(${(kf.blur ?? 0).toFixed(1)}px)` : 'none';
          targetCtx.drawImage(lutAppliedSource, lutSx, lutSy, lutSw, lutSh, dx, dy, dw, dh);
          targetCtx.filter = 'none';
        } else {
          targetCtx.filter = cssFilter;
          targetCtx.drawImage(lutAppliedSource, lutSx, lutSy, lutSw, lutSh, dx, dy, dw, dh);
          targetCtx.filter = 'none';

          if (kf.vignette > 0.04) {
            const grad = targetCtx.createRadialGradient(
              dx + dw / 2,
              dy + dh / 2,
              Math.min(dw, dh) * 0.25,
              dx + dw / 2,
              dy + dh / 2,
              Math.max(dw, dh) * 0.72
            );
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, kf.vignette * 0.85).toFixed(3)})`);
            targetCtx.fillStyle = grad;
            targetCtx.fillRect(dx, dy, dw, dh);
          }
        }
      };

      if (hasShapeMask && mask) {
        const mw = Math.max(2, Math.round(finalW));
        const mh = Math.max(2, Math.round(finalH));
        const mBuf = getOrCreateBuffer(maskScratchRef, mw, mh);
        const sBuf = getOrCreateBuffer(maskShapeCanvasRef, mw, mh);
        const mCtx = mBuf.getContext('2d');
        const sCtx = sBuf.getContext('2d');
        if (mCtx && sCtx) {
          mCtx.save();
          mCtx.setTransform(1, 0, 0, 1, 0, 0);
          mCtx.globalCompositeOperation = 'source-over';
          mCtx.clearRect(0, 0, mw, mh);
          drawGradedInto(mCtx, 0, 0, mw, mh);

          sCtx.save();
          sCtx.setTransform(1, 0, 0, 1, 0, 0);
          sCtx.clearRect(0, 0, mw, mh);
          const featherPx = Math.max(0, (mask.feather ?? 0) * Math.min(mw, mh) * 0.25);
          sCtx.filter = featherPx > 0.5 ? `blur(${featherPx.toFixed(1)}px)` : 'none';
          sCtx.fillStyle = '#ffffff';
          const mcx = ((mask.xPct ?? 50) / 100) * mw;
          const mcy = ((mask.yPct ?? 50) / 100) * mh;
          const mrx = Math.max(2, ((mask.widthPct ?? 60) / 100) * mw * 0.5);
          const mry = Math.max(2, ((mask.heightPct ?? 60) / 100) * mh * 0.5);
          sCtx.translate(mcx, mcy);
          if (mask.rotation) sCtx.rotate((mask.rotation * Math.PI) / 180);
          if (mask.shape === 'rect') {
            sCtx.fillRect(-mrx, -mry, mrx * 2, mry * 2);
          } else if (mask.shape === 'circle') {
            const rad = Math.min(mrx, mry);
            sCtx.beginPath();
            sCtx.arc(0, 0, rad, 0, Math.PI * 2);
            sCtx.fill();
          } else if (mask.shape === 'ellipse') {
            sCtx.beginPath();
            sCtx.ellipse(0, 0, mrx, mry, 0, 0, Math.PI * 2);
            sCtx.fill();
          } else if (mask.shape === 'linear') {
            sCtx.filter = 'none';
            const fade = Math.max(1, featherPx * 2);
            const g = sCtx.createLinearGradient(-mw, -fade / 2, -mw, fade / 2);
            g.addColorStop(0, 'rgba(255,255,255,1)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            sCtx.fillStyle = g;
            sCtx.fillRect(-mw * 1.5, -mh * 1.5, mw * 3, mh * 1.5 + fade / 2);
          }
          sCtx.restore();

          mCtx.globalCompositeOperation = mask.invert ? 'destination-out' : 'destination-in';
          mCtx.drawImage(sBuf, 0, 0, mw, mh);
          mCtx.restore();

          ctx.drawImage(mBuf, -finalW / 2, -finalH / 2, finalW, finalH);
        } else {
          drawGradedInto(ctx, -finalW / 2, -finalH / 2, finalW, finalH);
        }
      } else {
        drawGradedInto(ctx, -finalW / 2, -finalH / 2, finalW, finalH);
      }

      ctx.restore();

      // Apply enabled modular Quick Effects & After-Effects VFX stacked on this clip
      if (clip.appliedEffects && clip.appliedEffects.length > 0) {
        const fxDefs = customEffectsRef.current;
        const progress01 = clipDur > 0.01 ? Math.max(0, Math.min(1, localT / clipDur)) : 0;
        const snap = meterRefHolder.current?.current;
        let audioFrame: AudioReactiveFrame;
        if (isPlayingRef.current && snap && (snap.left > 0.015 || snap.right > 0.015)) {
          const bass = Math.min(
            1,
            ((snap.spectrum[0] ?? 0) + (snap.spectrum[1] ?? 0) + (snap.spectrum[2] ?? 0) + (snap.spectrum[3] ?? 0)) / 3.4
          );
          audioFrame = {
            level: Math.max(snap.left, snap.right),
            bass,
            spectrum: snap.spectrum,
          };
        } else {
          // Deterministic musical preview frame while paused/scrubbing so visualizers remain inspectable
          audioFrame = generateSyntheticAudioFrame(playheadRef.current, 'cinematic');
        }
        for (const inst of clip.appliedEffects) {
          if (!inst.enabled) continue;
          const def = fxDefs.find((d) => d.id === inst.effectId);
          if (!def || def.layers.length === 0) continue;
          ctx.save();
          try {
            applyCustomEffectsOverlay(ctx, cw, ch, def.layers, progress01, inst.intensity ?? 1, localT, audioFrame);
          } catch {
            // Never let a single VFX layer crash playback rendering into blackscreen
          } finally {
            ctx.filter = 'none';
            ctx.restore();
          }
        }
      }

      clipBoxesRef.current.set(clip.id, {
        clipId: clip.id,
        cx,
        cy,
        w: finalW,
        h: finalH,
        rotation: (kf.rotation || 0) + anim.rotationDeg,
      });
    },
    [mediaMap]
  );

  const renderFrameRef = useRef<(() => void) | null>(null);

  const getOrCreateBuffer = (ref: React.MutableRefObject<HTMLCanvasElement | null>, w: number, h: number) => {
    let c = ref.current;
    if (!c) {
      c = document.createElement('canvas');
      ref.current = c;
    }
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    return c;
  };

  // Sync media elements: explicit user seeks always take precedence so playback never jumps to an old position
  const syncMediaAtTime = useCallback((t: number, playing: boolean) => {
    const proj = projectRef.current;
    const anySolo = proj.tracks.some((tr) => tr.solo);
    const now = performance.now();

    const isExplicitSeek = seekVersionRef.current !== lastHandledSeekVersionRef.current;
    if (isExplicitSeek) {
      lastHandledSeekVersionRef.current = seekVersionRef.current;
    }
    const justStartedPlaying = playing && !prevIsPlayingRef.current;
    prevIsPlayingRef.current = playing;

    const isTrackActive = (trackId: string) => {
      const tr = proj.tracks.find((x) => x.id === trackId);
      if (!tr || tr.muted) return false;
      if (anySolo && !tr.solo) return false;
      return true;
    };

    const getUseProxy = (clipId: string, mediaId: string) => {
      const asset = proj.media.find((m) => m.id === mediaId);
      return Boolean(asset?.previewUrl) || proxyFallbackRef.current.has(clipId);
    };

    const scheduleProxyReload = (clipId: string, targetSourceTime: number, immediate: boolean) => {
      const rounded = Math.max(0, Math.round(targetSourceTime * 10) / 10);
      const prevTarget = lastProxyReloadTargetRef.current.get(clipId) ?? (proxyStartRef.current[clipId] ?? 0);
      if (Math.abs(rounded - prevTarget) < 0.35 && !immediate) return;
      const existingTimer = proxyReloadTimerRef.current.get(clipId);
      if (existingTimer) window.clearTimeout(existingTimer);
      if (immediate) {
        proxyReloadTimerRef.current.delete(clipId);
        lastProxyReloadTargetRef.current.set(clipId, rounded);
        setProxyStartByClip((prev) => (prev[clipId] === rounded ? prev : { ...prev, [clipId]: rounded }));
      } else {
        const timerId = window.setTimeout(() => {
          proxyReloadTimerRef.current.delete(clipId);
          lastProxyReloadTargetRef.current.set(clipId, rounded);
          setProxyStartByClip((prev) => (prev[clipId] === rounded ? prev : { ...prev, [clipId]: rounded }));
        }, 120);
        proxyReloadTimerRef.current.set(clipId, timerId);
      }
    };

    const issueSeek = (clipId: string, el: HTMLMediaElement, targetElTime: number, force: boolean) => {
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : targetElTime + 1;
      const clamped = Math.max(0, Math.min(dur - 0.005, targetElTime));
      if (force) {
        const prevPending = pendingSeekRef.current.get(clipId);
        pendingSeekRef.current.set(clipId, {
          target: clamped,
          issuedAt: now,
          retries: prevPending && Math.abs(prevPending.target - clamped) < 0.05 ? (prevPending.retries ?? 0) + 1 : 0,
        });
      }
      if (!isMediaSeekableAt(el, clamped)) {
        return false;
      }
      const diff = Math.abs(el.currentTime - clamped);
      if (diff <= 0.025) {
        pendingSeekRef.current.delete(clipId);
        return false;
      }
      if (!force && el.seeking) {
        return false;
      }
      const lastSeek = lastSeekTimeRef.current.get(clipId) ?? 0;
      if (!force && now - lastSeek < 45) {
        return false;
      }
      try {
        el.currentTime = clamped;
        lastSeekTimeRef.current.set(clipId, now);
        const prevPending = pendingSeekRef.current.get(clipId);
        pendingSeekRef.current.set(clipId, {
          target: clamped,
          issuedAt: now,
          retries: prevPending && Math.abs(prevPending.target - clamped) < 0.05 ? (prevPending.retries ?? 0) : 0,
        });
        return true;
      } catch {
        return false;
      }
    };

    // Identify master clip (primary visible video track first, else first active audio clip)
    let masterClipId: string | null = null;
    const primaryVideoTrack = proj.tracks
      .filter((tr) => tr.kind === 'video' && tr.visible)
      .sort((a, b) => a.order - b.order)[0];

    // Identify any outgoing adjacent clip that must stay warm/seeked during an incoming transition
    const transitionOutgoingTarget = new Map<string, number>();

    if (primaryVideoTrack) {
      const primaryClips = proj.clips
        .filter((c): c is VideoClip => c.kind === 'video' && c.trackId === primaryVideoTrack.id)
        .sort((a, b) => a.start - b.start);

      const activeOnPrimary = primaryClips.filter((c) => {
        const d = getClipDuration(c);
        return t >= c.start && t < c.start + d;
      });
      if (activeOnPrimary.length > 0) {
        const mainClip = activeOnPrimary[activeOnPrimary.length - 1];
        masterClipId = mainClip.id;

        if (activeOnPrimary.length === 1 && mainClip.transitionIn !== 'none') {
          const mainIdx = primaryClips.findIndex((c) => c.id === mainClip.id);
          const prevClip = mainIdx > 0 ? primaryClips[mainIdx - 1] : null;
          const tDur = Math.max(0.15, Math.min(2.5, mainClip.transitionDuration || 0.6));
          if (
            prevClip &&
            t - mainClip.start < tDur &&
            Math.abs(prevClip.start + getClipDuration(prevClip) - mainClip.start) < 0.25
          ) {
            transitionOutgoingTarget.set(prevClip.id, Math.max(prevClip.trimStart, prevClip.trimEnd - 0.04));
          }
        }
      }
    }

    if (!masterClipId) {
      const firstActiveAudio = proj.clips.find((c) => {
        if (c.kind !== 'audio') return false;
        const d = getClipDuration(c);
        return t >= c.start && t < c.start + d && isTrackActive(c.trackId) && !c.muted;
      });
      if (firstActiveAudio) {
        masterClipId = firstActiveAudio.id;
      }
    }

    let nextPrimaryState: 'idle' | 'playing' | 'buffering' = 'idle';

    // Reset master sync lock on explicit user seek, fresh play start, or master clip handoff
    if (isExplicitSeek || justStartedPlaying || masterSyncLockRef.current.clipId !== masterClipId) {
      masterSyncLockRef.current = { clipId: masterClipId, locked: false };
      if (isExplicitSeek) {
        pendingSeekRef.current.clear();
      }
    }

    // Determine upfront whether the master clip is currently buffering / converging to the playhead
    // so secondary clips pause cleanly instead of playing forward and drift-seeking backward in a loop.
    let masterIsBuffering = false;
    if (playing && masterClipId) {
      const mClip = proj.clips.find((c) => c.id === masterClipId);
      const mEl = mClip
        ? mClip.kind === 'video'
          ? videoElsRef.current.get(mClip.id)
          : audioElsRef.current.get(mClip.id)
        : undefined;
      if (mClip && mEl && !mEl.error && !playBlockedRef.current.has(mClip.id)) {
        const mAsset = proj.media.find((m) => m.id === mClip.mediaId);
        const mUseProxy = mClip.kind === 'video' && getUseProxy(mClip.id, mClip.mediaId);
        const mLiveNonSeekable = mAsset?.proxyStatus !== 'ready' && isLiveProxyStream(mEl, mUseProxy);
        const mProxyOffset = mLiveNonSeekable ? (proxyStartRef.current[mClip.id] ?? 0) : 0;
        const mSpeed = clampClipSpeed(mClip.speed || 1);
        const mTargetSource = Math.max(mClip.trimStart, Math.min(mClip.trimEnd, mClip.trimStart + (t - mClip.start) * mSpeed));
        const mTargetElTime = Math.max(0, mTargetSource - mProxyOffset);
        const mFarFromPlayhead = Math.abs(mEl.currentTime - mTargetElTime) > 0.25;

        const bw = masterBufferWatchRef.current;
        const mStuck =
          pendingSeekRef.current.has(mClip.id) ||
          mEl.seeking ||
          mEl.readyState < 3 ||
          !masterSyncLockRef.current.locked ||
          mFarFromPlayhead ||
          (mEl.paused && !mEl.ended);
        if (mStuck && !isExplicitSeek) {
          if (bw.clipId !== mClip.id || Math.abs(mEl.currentTime - bw.lastTime) > 0.04) {
            bw.clipId = mClip.id;
            bw.since = now;
            bw.lastTime = mEl.currentTime;
            bw.rekicked = false;
          }
          const stalledMs = now - bw.since;
          if (stalledMs > 700 && !bw.rekicked && mEl.readyState >= 2 && !mFarFromPlayhead) {
            bw.rekicked = true;
            mEl.play().catch(() => {});
          }
          masterIsBuffering = stalledMs <= 1800 || mFarFromPlayhead;
        } else {
          bw.clipId = mClip.id;
          bw.since = now;
          bw.lastTime = mEl.currentTime;
          bw.rekicked = false;
          masterIsBuffering = isExplicitSeek;
        }
      }
    }

    for (const clip of proj.clips) {
      const dur = getClipDuration(clip);
      const start = clip.start;
      const end = start + dur;
      const inActiveWindow = t >= start && t < end;
      const inPrewarmWindow = !inActiveWindow && t >= start - PREWARM_LEAD_SEC && t < start;
      const forcedOutgoingSource = transitionOutgoingTarget.get(clip.id);

      const el =
        clip.kind === 'video'
          ? videoElsRef.current.get(clip.id)
          : audioElsRef.current.get(clip.id);
      if (!el) continue;

      const asset = proj.media.find((m) => m.id === clip.mediaId);
      const useProxy = clip.kind === 'video' && getUseProxy(clip.id, clip.mediaId);
      // Cached MP4 proxies ignore ?start= on the server and always start at byte/time 0!
      // Only treat proxyStart as a time offset when streaming a live non-seekable transcode.
      const liveNonSeekable = asset?.proxyStatus !== 'ready' && isLiveProxyStream(el, useProxy);
      const proxyOffset = liveNonSeekable ? (proxyStartRef.current[clip.id] ?? 0) : 0;
      const isMaster = clip.id === masterClipId;

      const speed = clampClipSpeed(clip.speed || 1);
      const safeRate = Math.max(0.25, Math.min(MAX_PREVIEW_PLAYBACK_RATE, speed));
      if (Math.abs(el.playbackRate - safeRate) > 0.01) {
        try {
          el.playbackRate = safeRate;
        } catch {
          // ignore unsupported browser playbackRate limits
        }
      }

      const targetSourceTime =
        forcedOutgoingSource !== undefined
          ? forcedOutgoingSource
          : inPrewarmWindow
            ? Math.max(0, clip.trimStart)
            : Math.max(clip.trimStart, Math.min(clip.trimEnd, clip.trimStart + (t - start) * speed));
      const targetElTime = Math.max(0, targetSourceTime - proxyOffset);

      if (inActiveWindow) {
        const localT = t - start;
        const evalGain = evaluateVolumeKeyframes(clip, localT, dur);
        const masterGain = masterMutedRef.current ? 0 : Math.max(0, Math.min(2, masterVolumeRef.current));
        const linearVol = Math.max(0, Math.min(3, evalGain * masterGain));
        const vol = Math.max(0, Math.min(1, linearVol));
        const detached = clip.kind === 'video' && clip.audioDetached;
        const shouldMute = !isTrackActive(clip.trackId) || clip.muted || detached || !playing || masterMutedRef.current;

        const fxMgr = audioFxRef.current;
        if (playing && !shouldMute) {
          fxMgr?.unlock();
        }
        const routedViaWebAudio = fxMgr ? fxMgr.apply(el, clip.audioFx, linearVol, shouldMute) : false;
        el.muted = shouldMute;
        if (!shouldMute) {
          el.volume = routedViaWebAudio ? 1 : vol;
        }

        // Only clear pending seek once the element actually reached target (or re-issue if it stalled)
        const pending = pendingSeekRef.current.get(clip.id);
        if (pending) {
          const errDist = Math.abs(el.currentTime - pending.target);
          if (!el.seeking && errDist <= 0.14) {
            pendingSeekRef.current.delete(clip.id);
          } else if (!liveNonSeekable && !el.seeking && now - pending.issuedAt > 650 && (pending.retries ?? 0) < 3) {
            issueSeek(clip.id, el, pending.target, true);
          } else if (now - pending.issuedAt > 3500) {
            // Hard safety cap: never snap playhead to the wrong spot; clear and let drift guard decide
            pendingSeekRef.current.delete(clip.id);
          }
        }

        if (playing) {
          if (isExplicitSeek || justStartedPlaying) {
            playBlockedRef.current.delete(clip.id);
          }

          if (isMaster) {
            const currentSourceTime = proxyOffset + el.currentTime;
            const currentTimelineTime = start + (currentSourceTime - clip.trimStart) / speed;
            const elDistanceFromTarget = Math.abs(el.currentTime - targetElTime);
            const timelineDrift = Math.abs(currentTimelineTime - t);

            if (playBlockedRef.current.has(clip.id) || el.error) {
              nextPrimaryState = 'idle';
            } else if (isExplicitSeek) {
              // User explicitly jumped while playing: pause first, seek immediately, hold playhead at target!
              masterSyncLockRef.current = { clipId: clip.id, locked: false };
              if (liveNonSeekable) {
                if (Math.abs(targetSourceTime - currentSourceTime) > 0.35) {
                  if (!el.paused) el.pause();
                  scheduleProxyReload(clip.id, targetSourceTime, true);
                  nextPrimaryState = 'buffering';
                } else {
                  if (el.paused) {
                    el.play().catch(() => playBlockedRef.current.add(clip.id));
                  }
                  nextPrimaryState = el.readyState >= 3 ? 'playing' : 'buffering';
                }
              } else {
                if (!el.paused && elDistanceFromTarget > 0.12) {
                  el.pause();
                }
                const issued = issueSeek(clip.id, el, targetElTime, true);
                if (!issued && elDistanceFromTarget <= 0.14 && el.paused) {
                  el.play().catch(() => playBlockedRef.current.add(clip.id));
                }
                nextPrimaryState = issued || el.seeking || el.readyState < 3 || elDistanceFromTarget > 0.14 ? 'buffering' : 'playing';
              }
            } else if (pendingSeekRef.current.has(clip.id)) {
              // Wait for the requested seek to FINISH before calling play() or trusting el.currentTime!
              const pSeek = pendingSeekRef.current.get(clip.id)!;
              const pDist = Math.abs(el.currentTime - pSeek.target);
              if (!liveNonSeekable && el.readyState >= 1 && !el.seeking && pDist > 0.14) {
                issueSeek(clip.id, el, pSeek.target, true);
              }
              if (pDist <= 0.14 && !el.seeking && el.paused) {
                el.play().catch(() => playBlockedRef.current.add(clip.id));
              } else if (pDist > 0.25 && !el.paused) {
                // Prevent browser/WebKit from playing old frame audio while seek is pending
                el.pause();
              }
              nextPrimaryState = 'buffering';
            } else if (el.paused) {
              // Initial start or clip handoff during playback
              if (liveNonSeekable) {
                if (Math.abs(targetSourceTime - currentSourceTime) > 0.4) {
                  scheduleProxyReload(clip.id, targetSourceTime, true);
                  nextPrimaryState = 'buffering';
                } else {
                  masterSyncLockRef.current = { clipId: clip.id, locked: true };
                  el.play().catch(() => playBlockedRef.current.add(clip.id));
                  nextPrimaryState = el.readyState >= 3 ? 'playing' : 'buffering';
                }
              } else {
                const seekableNow = isMediaSeekableAt(el, targetElTime);
                if (seekableNow && elDistanceFromTarget > 0.16) {
                  // Seek FIRST, wait for onSeeked/convergence before calling el.play()!
                  masterSyncLockRef.current = { clipId: clip.id, locked: false };
                  issueSeek(clip.id, el, targetElTime, true);
                  nextPrimaryState = 'buffering';
                } else if (!seekableNow && targetElTime > 0.12) {
                  // Metadata/range not ready yet; remember desired target and NEVER play from 0!
                  masterSyncLockRef.current = { clipId: clip.id, locked: false };
                  pendingSeekRef.current.set(clip.id, { target: targetElTime, issuedAt: now, retries: 0 });
                  nextPrimaryState = 'buffering';
                } else {
                  masterSyncLockRef.current = { clipId: clip.id, locked: true };
                  el.play().catch(() => playBlockedRef.current.add(clip.id));
                  nextPrimaryState = el.readyState >= 3 && !el.seeking ? 'playing' : 'buffering';
                }
              }
            } else if (!masterSyncLockRef.current.locked || timelineDrift > 0.65) {
              // Playhead-authority guard: NEVER let a rogue/stale el.currentTime yank the timeline!
              if (liveNonSeekable) {
                if (Math.abs(targetSourceTime - currentSourceTime) > 0.65) {
                  if (!el.paused) el.pause();
                  scheduleProxyReload(clip.id, targetSourceTime, true);
                  nextPrimaryState = 'buffering';
                } else {
                  masterSyncLockRef.current = { clipId: clip.id, locked: true };
                  nextPrimaryState = el.readyState >= 3 ? 'playing' : 'buffering';
                }
              } else if (elDistanceFromTarget > 0.22) {
                masterSyncLockRef.current = { clipId: clip.id, locked: false };
                if (!el.paused) el.pause();
                issueSeek(clip.id, el, targetElTime, true);
                nextPrimaryState = 'buffering';
              } else {
                masterSyncLockRef.current = { clipId: clip.id, locked: true };
                nextPrimaryState = el.seeking || el.readyState < 3 ? 'buffering' : 'playing';
              }
            } else if (el.seeking || el.readyState < 3) {
              // Buffering or completing seek: hold playhead briefly, pause before falling back to RAF clock
              const bw = masterBufferWatchRef.current;
              const stalledMs = bw.clipId === clip.id ? now - bw.since : 0;
              if (stalledMs > 1800 && !el.seeking) {
                if (!el.paused) el.pause();
                masterSyncLockRef.current = { clipId: clip.id, locked: false };
                nextPrimaryState = 'idle';
              } else {
                nextPrimaryState = 'buffering';
              }
            } else if (el.ended || currentTimelineTime >= end - 0.02) {
              if (!el.paused) el.pause();
              nextPrimaryState = 'idle';
              onPlayheadSyncRef.current(end);
            } else {
              // Master clock is locked and matches playhead: drive the playhead smoothly!
              nextPrimaryState = 'playing';
              const clampedTimeline = Math.max(start, Math.min(end, currentTimelineTime));
              onPlayheadSyncRef.current(clampedTimeline);
            }
          } else {
            // Secondary clip (overlay video or background audio)
            if (masterIsBuffering && !isExplicitSeek) {
              // Pause secondary clips while the master seeks/buffers so audio never loops or plays out of sync!
              if (!el.paused) el.pause();
            } else {
              if (isExplicitSeek && !liveNonSeekable) {
                issueSeek(clip.id, el, targetElTime, true);
              } else if (isExplicitSeek && liveNonSeekable) {
                const currentSourceTime = proxyOffset + el.currentTime;
                if (Math.abs(targetSourceTime - currentSourceTime) > 0.85) {
                  scheduleProxyReload(clip.id, targetSourceTime, true);
                }
              }
              if (el.paused && !el.ended) {
                if (
                  !liveNonSeekable &&
                  isMediaSeekableAt(el, targetElTime) &&
                  Math.abs(el.currentTime - targetElTime) > 0.18
                ) {
                  issueSeek(clip.id, el, targetElTime, justStartedPlaying || isExplicitSeek);
                } else {
                  el.play().catch(() => {});
                }
              } else if (!el.seeking && el.readyState >= 3 && !liveNonSeekable && isMediaSeekableAt(el, targetElTime)) {
                const drift = Math.abs(el.currentTime - targetElTime);
                const lastFix = lastDriftFixRef.current.get(clip.id) ?? 0;
                if (drift > SECONDARY_DRIFT_TOLERANCE_SEC && now - lastFix > SECONDARY_DRIFT_COOLDOWN_MS) {
                  issueSeek(clip.id, el, targetElTime, false);
                  lastDriftFixRef.current.set(clip.id, now);
                }
              }
            }
          }
        } else {
          // Paused / scrubbing
          if (!el.paused) el.pause();
          if (liveNonSeekable) {
            const currentSourceTime = proxyOffset + el.currentTime;
            if (Math.abs(targetSourceTime - currentSourceTime) > (isExplicitSeek ? 0.8 : 1.3)) {
              scheduleProxyReload(clip.id, targetSourceTime, false);
            }
          } else {
            issueSeek(clip.id, el, targetElTime, isExplicitSeek);
          }
        }
      } else if (forcedOutgoingSource !== undefined) {
        // Outgoing adjacent clip during an incoming transition: keep it parked at its end frame if not cached near end
        el.muted = true;
        if (!el.paused) el.pause();
        const cachedAt = lastGoodFrameTimeRef.current.get(clip.id);
        const liveNonSeekable = isLiveProxyStream(el, useProxy);
        if (!liveNonSeekable && (cachedAt === undefined || Math.abs(cachedAt - targetElTime) > 0.35)) {
          issueSeek(clip.id, el, targetElTime, isExplicitSeek);
        }
      } else if (inPrewarmWindow) {
        el.muted = true;
        if (!el.paused) el.pause();
        pendingSeekRef.current.delete(clip.id);
        const liveNonSeekable = isLiveProxyStream(el, useProxy);
        if (!liveNonSeekable && !el.seeking && isMediaSeekableAt(el, targetElTime)) {
          const lastSeek = lastSeekTimeRef.current.get(clip.id) ?? 0;
          if (Math.abs(el.currentTime - targetElTime) > 0.08 && now - lastSeek > 180) {
            issueSeek(clip.id, el, targetElTime, false);
          }
        }
      } else {
        el.muted = true;
        if (!el.paused) el.pause();
        pendingSeekRef.current.delete(clip.id);
      }
    }

    // Feed live AudioMeterSnapshot for collapsible AudioMixer
    const mRef = meterRefHolder.current;
    if (mRef?.current) {
      const snap = mRef.current;
      const trackLevels: Record<string, number> = {};
      let activeSum = 0;

      if (playing && !masterMutedRef.current) {
        // Compute AudioMixer levels from active unmuted clips without hijacking native
        // HTMLMediaElement audio output via createMediaElementSource (which silences
        // playback in Chromium/WebView2 when AudioContext is suspended or streamed).
        meterPhaseRef.current += 0.14;
        const ph = meterPhaseRef.current;

        for (const clip of proj.clips) {
          const d = getClipDuration(clip);
          if (t < clip.start || t >= clip.start + d) continue;
          const detached = clip.kind === 'video' && clip.audioDetached;
          if (!isTrackActive(clip.trackId) || clip.muted || detached) continue;
          const asset = proj.media.find((m) => m.id === clip.mediaId);
          if (clip.kind === 'video' && asset && !asset.hasAudio) continue;
          const el =
            clip.kind === 'video'
              ? videoElsRef.current.get(clip.id)
              : audioElsRef.current.get(clip.id);
          const liveLv = el && audioFxRef.current ? audioFxRef.current.getLiveLevel(el) : null;
          const gain = evaluateVolumeKeyframes(clip, t - clip.start, d);
          const lv = liveLv !== null ? Math.min(1, liveLv * 1.15) : Math.min(1, gain * 0.65);
          trackLevels[clip.trackId] = Math.min(1, (trackLevels[clip.trackId] ?? 0) + lv);
          activeSum += lv;
        }

        if (activeSum > 0.01) {
          const base = Math.min(1.0, activeSum * 1.15);
          const beatPos = (t * 2) % 1; // 120 BPM rhythmic kick envelope
          const kick = Math.exp(-beatPos * 5.2);
          const wobbleL = 0.72 + 0.28 * Math.abs(Math.sin(ph * 1.7 + t * 5.2));
          const wobbleR = 0.7 + 0.3 * Math.abs(Math.cos(ph * 1.4 + t * 4.7));
          snap.left = Math.min(1, base * (0.68 + 0.32 * kick) * wobbleL);
          snap.right = Math.min(1, base * (0.68 + 0.32 * kick) * wobbleR);
          for (let i = 0; i < snap.spectrum.length; i++) {
            const norm = i / Math.max(1, snap.spectrum.length - 1);
            const bassPunch = i < 6 ? 0.45 + 0.55 * kick : 1;
            const rolloff = 1 - norm * 0.58;
            const wave = 0.35 + 0.65 * Math.abs(Math.sin(ph * (1.1 + i * 0.17) + t * (2.5 + i * 0.22) + i * 0.8));
            snap.spectrum[i] = Math.min(1, base * bassPunch * rolloff * wave);
          }
        } else {
          snap.left *= 0.78;
          snap.right *= 0.78;
          for (let i = 0; i < snap.spectrum.length; i++) snap.spectrum[i] *= 0.78;
        }
      } else {
        snap.left *= 0.78;
        snap.right *= 0.78;
        for (let i = 0; i < snap.spectrum.length; i++) snap.spectrum[i] *= 0.78;
      }
      snap.trackLevels = trackLevels;
    }

    primaryPlaybackStateRef.current = playing ? nextPrimaryState : 'idle';
  }, [primaryPlaybackStateRef]);

  const renderFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const proj = projectRef.current;
    const q = previewQualityRef.current || 1;
    const cw = spec.previewWidth;
    const ch = spec.previewHeight;
    const targetW = Math.max(160, Math.round(cw * q));
    const targetH = Math.max(90, Math.round(ch * q));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const t = playheadRef.current;

    syncMediaAtTime(t, isPlayingRef.current);

    ctx.save();
    ctx.setTransform(q, 0, 0, q, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, cw, ch);

    clipBoxesRef.current.clear();

    const visibleVideoTracks = proj.tracks
      .filter((tr) => tr.kind === 'video' && tr.visible)
      .sort((a, b) => a.order - b.order);

    let hasAnyActiveVideoClip = false;
    let drewAnyClipFrame = false;

    visibleVideoTracks.forEach((track, trackIdx) => {
      const isPrimary = trackIdx === 0;
      const trackClips = proj.clips
        .filter((c): c is VideoClip => c.kind === 'video' && c.trackId === track.id)
        .sort((a, b) => a.start - b.start);

      const active = trackClips.filter((c) => {
        const d = getClipDuration(c);
        return t >= c.start && t < c.start + d;
      });

      if (active.length === 0) return;
      if (active.some((c) => !c.isAdjustmentLayer)) {
        hasAnyActiveVideoClip = true;
      }

      const drawPairTransition = (
        fromClip: VideoClip | null,
        fromTime: number,
        toClip: VideoClip,
        progress: number
      ) => {
        const fromBuf = getOrCreateBuffer(transFromCanvasRef, cw, ch);
        const toBuf = getOrCreateBuffer(transToCanvasRef, cw, ch);
        const fctx = fromBuf.getContext('2d');
        const tctx = toBuf.getContext('2d');

        if (!fctx || !tctx) {
          drawSingleVideoClip(ctx, toClip, t, cw, ch, true);
          return;
        }

        fctx.save();
        fctx.setTransform(1, 0, 0, 1, 0, 0);
        fctx.globalAlpha = 1;
        fctx.filter = 'none';
        fctx.fillStyle = '#09090b';
        fctx.fillRect(0, 0, cw, ch);
        if (fromClip) {
          drawSingleVideoClip(fctx, fromClip, fromTime, cw, ch, true);
        }
        fctx.restore();

        tctx.save();
        tctx.setTransform(1, 0, 0, 1, 0, 0);
        tctx.globalAlpha = 1;
        tctx.filter = 'none';
        tctx.fillStyle = '#09090b';
        tctx.fillRect(0, 0, cw, ch);
        drawSingleVideoClip(tctx, toClip, t, cw, ch, true);
        tctx.restore();

        // Custom Quick Transition check first
        if (toClip.customTransitionId) {
          const customDef = customTransitionsRef.current.find((d) => d.id === toClip.customTransitionId);
          if (customDef) {
            renderCustomTransitionFrame(
              ctx,
              cw,
              ch,
              customDef,
              progress,
              (c) => c.drawImage(fromBuf, 0, 0, cw, ch),
              (c) => c.drawImage(toBuf, 0, 0, cw, ch)
            );
            return;
          }
        }

        // Use WebGL2 GPU shader transition when available and supported
        if (renderEngineRef.current === 'webgl2') {
          if (!webglRef.current) {
            webglRef.current = new WebGLCompositor();
          }
          if (webglRef.current.supportsTransition(toClip.transitionIn)) {
            const gpuOut = webglRef.current.renderTransition(
              fromBuf,
              toBuf,
              cw,
              ch,
              toClip.transitionIn,
              progress
            );
            if (gpuOut) {
              ctx.drawImage(gpuOut, 0, 0, cw, ch);
              return;
            }
          }
        }

        renderTransitionFrame(
          ctx,
          cw,
          ch,
          toClip.transitionIn,
          progress,
          (c) => c.drawImage(fromBuf, 0, 0, cw, ch),
          (c) => c.drawImage(toBuf, 0, 0, cw, ch)
        );
      };

      // Overlapping transition on same track
      if (isPrimary && active.length >= 2) {
        const fromClip = active[active.length - 2];
        const toClip = active[active.length - 1];
        const fromEnd = fromClip.start + getClipDuration(fromClip);
        const overlapDur = Math.max(0.1, fromEnd - toClip.start);
        const progress = (t - toClip.start) / overlapDur;

        if (toClip.transitionIn !== 'none' && progress >= 0 && progress <= 1) {
          ctx.save();
          try {
            drawPairTransition(fromClip, t, toClip, progress);
            drewAnyClipFrame = true;
          } catch {
            // fallback below on next tick / last good frame
          } finally {
            ctx.filter = 'none';
            ctx.restore();
          }
          return;
        }
      }

      // Single active clip, check incoming transition from adjacent previous clip
      const mainClip = active[active.length - 1];
      if (isPrimary && (mainClip.transitionIn !== 'none' || Boolean(mainClip.customTransitionId))) {
        const mainIdx = trackClips.findIndex((c) => c.id === mainClip.id);
        const prevClip = mainIdx > 0 ? trackClips[mainIdx - 1] : null;
        const tDur = Math.max(0.15, Math.min(2.5, mainClip.transitionDuration || 0.6));
        const localT = t - mainClip.start;

        if (localT < tDur) {
          const progress = localT / tDur;
          const adjacent =
            prevClip && Math.abs(prevClip.start + getClipDuration(prevClip) - mainClip.start) < 0.25
              ? prevClip
              : null;
          ctx.save();
          try {
            drawPairTransition(
              adjacent,
              adjacent ? adjacent.start + getClipDuration(adjacent) - 0.04 : 0,
              mainClip,
              progress
            );
            drewAnyClipFrame = true;
          } catch {
            // protect canvas from transition failures
          } finally {
            ctx.filter = 'none';
            ctx.restore();
          }
          return;
        }
      }

      for (const clip of active) {
        if (clip.isAdjustmentLayer) {
          const clipDur = getClipDuration(clip);
          const localT = Math.max(0, Math.min(clipDur, t - clip.start));
          const kf = evaluateClipKeyframes(clip, localT);
          const cssFilter = buildCssFilter(clip, {
            brightness: kf.brightness,
            contrast: kf.contrast,
            saturation: kf.saturation,
            blur: kf.blur,
          });
          const adjBuf = getOrCreateBuffer(adjScratchRef, canvas.width, canvas.height);
          const aCtx = adjBuf.getContext('2d', { willReadFrequently: Boolean(clip.lut?.serverFile) });
          if (aCtx) {
            try {
              aCtx.save();
              aCtx.setTransform(1, 0, 0, 1, 0, 0);
              aCtx.clearRect(0, 0, adjBuf.width, adjBuf.height);
              aCtx.filter = cssFilter;
              aCtx.drawImage(canvas, 0, 0);
              aCtx.filter = 'none';
              if (clip.lut?.serverFile && (clip.lut.intensity ?? 1) > 0.01) {
                const lut = getCachedLut(clip.lut.serverFile);
                if (!lut) {
                  void ensureLutLoaded(clip.lut.serverFile).then((loaded) => {
                    if (loaded) renderFrameRef.current?.();
                  });
                } else {
                  const imgData = aCtx.getImageData(0, 0, adjBuf.width, adjBuf.height);
                  applyLutToImageData(imgData, lut, clip.lut.intensity ?? 1);
                  aCtx.putImageData(imgData, 0, 0);
                }
              }
              if ((kf.vignette ?? 0) > 0.04) {
                const grad = aCtx.createRadialGradient(
                  adjBuf.width / 2,
                  adjBuf.height / 2,
                  Math.min(adjBuf.width, adjBuf.height) * 0.25,
                  adjBuf.width / 2,
                  adjBuf.height / 2,
                  Math.max(adjBuf.width, adjBuf.height) * 0.72
                );
                grad.addColorStop(0, 'rgba(0,0,0,0)');
                grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, kf.vignette * 0.85).toFixed(3)})`);
                aCtx.fillStyle = grad;
                aCtx.fillRect(0, 0, adjBuf.width, adjBuf.height);
              }
              aCtx.restore();

              ctx.save();
              ctx.setTransform(1, 0, 0, 1, 0, 0);
              ctx.globalAlpha = Math.max(0, Math.min(1, kf.opacity ?? 1));
              ctx.globalCompositeOperation = 'source-over';
              ctx.drawImage(adjBuf, 0, 0);
              ctx.restore();
            } catch {
              aCtx.filter = 'none';
              ctx.filter = 'none';
            }
          }
          continue;
        }
        ctx.save();
        try {
          const prevBoxCount = clipBoxesRef.current.size;
          drawSingleVideoClip(ctx, clip, t, cw, ch, isPrimary);
          if (clipBoxesRef.current.size > prevBoxCount || clipBoxesRef.current.has(clip.id)) {
            drewAnyClipFrame = true;
          }
        } catch {
          // Guard against transient GPU/decode/effect errors wiping the canvas
        } finally {
          ctx.filter = 'none';
          ctx.restore();
        }
      }
    });

    // Blackscreen shield: if an active video clip exists at time t but momentarily
    // returned no frame (decode stall / seek under heavy load / WebGL reset), keep
    // the last valid composited video frame instead of flashing pure black.
    if (hasAnyActiveVideoClip && !drewAnyClipFrame && lastGoodCompositeHasContentRef.current && lastGoodCompositeRef.current) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
      ctx.drawImage(lastGoodCompositeRef.current, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    } else if (drewAnyClipFrame) {
      const snapBuf = getOrCreateBuffer(lastGoodCompositeRef, canvas.width, canvas.height);
      const sCtx = snapBuf.getContext('2d');
      if (sCtx) {
        try {
          sCtx.setTransform(1, 0, 0, 1, 0, 0);
          sCtx.globalCompositeOperation = 'source-over';
          sCtx.globalAlpha = 1;
          sCtx.filter = 'none';
          sCtx.drawImage(canvas, 0, 0);
          lastGoodCompositeHasContentRef.current = true;
        } catch {
          // ignore snapshot error
        }
      }
    } else if (!hasAnyActiveVideoClip) {
      lastGoodCompositeHasContentRef.current = false;
    }

    // Subtitles
    if (proj.subtitles.enabled && proj.subtitles.items.length > 0) {
      const activeSub = proj.subtitles.items.find((s) => t >= s.start && t <= s.end);
      if (activeSub && activeSub.text.trim()) {
        const fontSize = Math.max(12, proj.subtitles.fontSize || 24);
        ctx.save();
        ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';

        const lines = activeSub.text.split('\n');
        const lineHeight = fontSize * 1.28;
        const baseY = ch - ch * 0.065;

        lines.forEach((line, idx) => {
          const y = baseY - (lines.length - 1 - idx) * lineHeight;
          const metrics = ctx.measureText(line);
          if (proj.subtitles.style === 'box') {
            const padX = 14;
            const padY = 6;
            ctx.fillStyle = 'rgba(9, 9, 11, 0.86)';
            ctx.fillRect(cw / 2 - metrics.width / 2 - padX, y - fontSize - padY / 2, metrics.width + padX * 2, fontSize + padY * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(line, cw / 2, y);
          } else if (proj.subtitles.style === 'minimal') {
            ctx.shadowColor = 'rgba(0,0,0,0.85)';
            ctx.shadowBlur = 8;
            ctx.fillStyle = '#f4f4f5';
            ctx.fillText(line, cw / 2, y);
          } else {
            ctx.lineWidth = Math.max(3, fontSize * 0.16);
            ctx.strokeStyle = '#09090b';
            ctx.lineJoin = 'round';
            ctx.strokeText(line, cw / 2, y);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(line, cw / 2, y);
          }
        });
        ctx.restore();
      }
    }

    // Pop-ups (rich templates with optional subtitle & accent bar)
    for (const p of proj.popups) {
      if (t < p.start || t > p.end || !p.text.trim()) continue;
      if (p.trackId) {
        const pTrack = proj.tracks.find((tr) => tr.id === p.trackId);
        if (pTrack && !pTrack.visible) continue;
      }
      const state = computePopupVisualState(p, t);
      const theme = POPUP_THEMES.find((th) => th.id === p.theme) ?? POPUP_THEMES[0];
      const accentColor = p.accentColor || theme.accent;
      const fsPx = Math.max(12, p.fontSize || 24);
      const subText = (p.subtitle ?? '').trim();
      const subFsPx = Math.max(10, Math.round(fsPx * 0.56));
      const x = (p.xPct / 100) * cw + (state.translateX ?? 0);
      const y = (p.yPct / 100) * ch + state.translateY;
      const isLeftAccent =
        p.template === 'lower-third' ||
        p.template === 'callout' ||
        p.template === 'info-card' ||
        p.template === 'breaking' ||
        p.template === 'social';
      const isPill =
        p.template === 'cta-pill' ||
        p.template === 'subscribe' ||
        p.template === 'sticker';

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, state.opacity));
      ctx.translate(x, y);
      ctx.scale(state.scale, state.scale);

      ctx.font = `700 ${fsPx}px "Outfit", "Plus Jakarta Sans", sans-serif`;
      const mainMetrics = ctx.measureText(state.visibleText);
      let subWidth = 0;
      if (subText) {
        ctx.font = `500 ${subFsPx}px "Plus Jakarta Sans", sans-serif`;
        subWidth = ctx.measureText(subText).width;
      }

      const contentW = Math.max(mainMetrics.width, subWidth);
      const padX = Math.max(16, fsPx * 0.78);
      const padY = Math.max(9, fsPx * 0.42);
      const accentBarW = isLeftAccent ? Math.max(4, Math.round(fsPx * 0.2)) : 0;
      const gapY = subText ? Math.max(4, fsPx * 0.2) : 0;
      const boxW = contentW + padX * 2 + (isLeftAccent ? accentBarW + 6 : 0);
      const boxH = fsPx + (subText ? gapY + subFsPx : 0) + padY * 2;
      const r = isPill ? boxH / 2 : 10;

      // Soft studio drop shadow
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;

      ctx.beginPath();
      ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, r);
      ctx.fillStyle = theme.bg;
      ctx.fill();

      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.border;
      ctx.stroke();

      if (isLeftAccent) {
        ctx.beginPath();
        ctx.roundRect(-boxW / 2 + 5, -boxH / 2 + 6, accentBarW, boxH - 12, accentBarW / 2);
        ctx.fillStyle = accentColor;
        ctx.fill();
      }

      const textAlignLeft = isLeftAccent;
      const textX = textAlignLeft ? -boxW / 2 + 5 + accentBarW + 11 : 0;
      ctx.textAlign = textAlignLeft ? 'left' : 'center';
      ctx.textBaseline = 'middle';

      const mainY = subText ? -(subFsPx + gapY) / 2 : 1;
      ctx.font = `700 ${fsPx}px "Outfit", "Plus Jakarta Sans", sans-serif`;
      ctx.fillStyle = theme.text;
      ctx.fillText(state.visibleText, textX, mainY);

      if (subText) {
        ctx.font = `500 ${subFsPx}px "Plus Jakarta Sans", sans-serif`;
        ctx.globalAlpha = Math.max(0, Math.min(1, state.opacity * 0.82));
        ctx.fillStyle = theme.text;
        ctx.fillText(subText, textX, mainY + fsPx * 0.56 + gapY + subFsPx * 0.3);
      }

      ctx.restore();
    }

    ctx.restore();

    const nextBoxes = Array.from(clipBoxesRef.current.values());
    const nextKey = nextBoxes
      .map((b) => `${b.clipId}:${b.cx.toFixed(1)},${b.cy.toFixed(1)},${b.w.toFixed(1)},${b.h.toFixed(1)},${b.rotation.toFixed(1)}`)
      .join('|');
    if (nextKey !== lastBoxesKeyRef.current) {
      lastBoxesKeyRef.current = nextKey;
      setActiveOverlayBoxes(nextBoxes);
    }
  }, [drawSingleVideoClip, playheadRef, spec.previewHeight, spec.previewWidth, syncMediaAtTime]);

  renderFrameRef.current = renderFrame;

  // Expose full-resolution screenshot capture handle to parent App
  useImperativeHandle(
    ref,
    () => ({
      captureScreenshot: () => {
        const proj = projectRef.current;
        const dims = getFullProjectResolution(proj.aspectRatio);
        const off = document.createElement('canvas');
        off.width = dims.width;
        off.height = dims.height;
        const octx = off.getContext('2d');
        if (!octx) return null;

        const cw = dims.width;
        const ch = dims.height;
        const t = playheadRef.current;
        const previewScale = cw / Math.max(1, spec.previewWidth);

        octx.fillStyle = '#09090b';
        octx.fillRect(0, 0, cw, ch);

        const visibleVideoTracks = proj.tracks
          .filter((tr) => tr.kind === 'video' && tr.visible)
          .sort((a, b) => a.order - b.order);

        visibleVideoTracks.forEach((track, trackIdx) => {
          const isPrimary = trackIdx === 0;
          const trackClips = proj.clips
            .filter((c): c is VideoClip => c.kind === 'video' && c.trackId === track.id)
            .sort((a, b) => a.start - b.start);
          const active = trackClips.filter((c) => {
            const d = getClipDuration(c);
            return t >= c.start && t < c.start + d;
          });
          for (const clip of active) {
            drawSingleVideoClip(octx, clip, t, cw, ch, isPrimary);
          }
        });

        // Subtitles at full resolution
        if (proj.subtitles.enabled && proj.subtitles.items.length > 0) {
          const activeSub = proj.subtitles.items.find((s) => t >= s.start && t <= s.end);
          if (activeSub && activeSub.text.trim()) {
            const fontSize = Math.max(12, Math.round((proj.subtitles.fontSize || 24) * previewScale));
            octx.save();
            octx.font = `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
            octx.textAlign = 'center';
            octx.textBaseline = 'bottom';
            const lines = activeSub.text.split('\n');
            const lineHeight = fontSize * 1.28;
            const baseY = ch - ch * 0.065;
            lines.forEach((line, idx) => {
              const y = baseY - (lines.length - 1 - idx) * lineHeight;
              const metrics = octx.measureText(line);
              if (proj.subtitles.style === 'box') {
                const padX = Math.round(14 * previewScale);
                const padY = Math.round(6 * previewScale);
                octx.fillStyle = 'rgba(9, 9, 11, 0.86)';
                octx.fillRect(cw / 2 - metrics.width / 2 - padX, y - fontSize - padY / 2, metrics.width + padX * 2, fontSize + padY * 2);
                octx.fillStyle = '#ffffff';
                octx.fillText(line, cw / 2, y);
              } else if (proj.subtitles.style === 'minimal') {
                octx.shadowColor = 'rgba(0,0,0,0.85)';
                octx.shadowBlur = Math.round(8 * previewScale);
                octx.fillStyle = '#f4f4f5';
                octx.fillText(line, cw / 2, y);
              } else {
                octx.lineWidth = Math.max(3, fontSize * 0.16);
                octx.strokeStyle = '#09090b';
                octx.lineJoin = 'round';
                octx.strokeText(line, cw / 2, y);
                octx.fillStyle = '#ffffff';
                octx.fillText(line, cw / 2, y);
              }
            });
            octx.restore();
          }
        }

        // Re-render current preview frame to ensure overlay bounding boxes stay calibrated to preview resolution
        renderFrameRef.current?.();
        return { dataUrl: off.toDataURL('image/png'), width: cw, height: ch };
      },
    }),
    [drawSingleVideoClip, playheadRef, spec.previewWidth]
  );

  // Continuous render loop while playing, or triggered on explicit updates/scrubs
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      renderFrame();
      if (isPlayingRef.current) {
        raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, renderVersion, seekVersion, project, previewQuality, renderFrame]);

  // Reset fullscreen zoom & pan whenever exiting fullscreen
  useEffect(() => {
    if (!isFullscreen) {
      setFsZoom(1);
      setFsPan({ x: 0, y: 0 });
      setIsPanning(false);
      panDragRef.current = null;
    }
  }, [isFullscreen]);

  const clampFsPan = useCallback((pan: { x: number; y: number }, zoom: number) => {
    if (zoom <= 1.001) return { x: 0, y: 0 };
    const stage = containerRef.current;
    const outer = outerRef.current;
    const w = stage?.offsetWidth || outer?.clientWidth || 1280;
    const h = stage?.offsetHeight || outer?.clientHeight || 720;
    const maxX = Math.max(80, (w * zoom - (outer?.clientWidth ?? w) * 0.4) / 2);
    const maxY = Math.max(80, (h * zoom - (outer?.clientHeight ?? h) * 0.4) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, pan.x)),
      y: Math.max(-maxY, Math.min(maxY, pan.y)),
    };
  }, []);

  const applyFsZoom = useCallback(
    (rawNextZoom: number, anchorClientX?: number, anchorClientY?: number) => {
      const nextZoom = Math.round(Math.max(FS_MIN_ZOOM, Math.min(FS_MAX_ZOOM, rawNextZoom)) * 100) / 100;
      const prevZoom = fsZoomRef.current;
      if (nextZoom <= 1.001) {
        setFsZoom(1);
        setFsPan({ x: 0, y: 0 });
        return;
      }
      if (
        anchorClientX !== undefined &&
        anchorClientY !== undefined &&
        outerRef.current &&
        Math.abs(nextZoom - prevZoom) > 0.001
      ) {
        const rect = outerRef.current.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const dx = anchorClientX - cx;
        const dy = anchorClientY - cy;
        const ratio = nextZoom / prevZoom;
        const prevPan = fsPanRef.current;
        const nextPan = {
          x: dx - (dx - prevPan.x) * ratio,
          y: dy - (dy - prevPan.y) * ratio,
        };
        setFsZoom(nextZoom);
        setFsPan(clampFsPan(nextPan, nextZoom));
      } else {
        setFsZoom(nextZoom);
        setFsPan(clampFsPan(fsPanRef.current, nextZoom));
      }
    },
    [clampFsPan]
  );

  // Non-passive wheel listener for smooth fullscreen zoom toward cursor
  useEffect(() => {
    const el = outerRef.current;
    if (!el || !isFullscreen) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const absDelta = Math.abs(e.deltaY);
      const factor = absDelta < 40 ? (e.deltaY < 0 ? 1.08 : 1 / 1.08) : e.deltaY < 0 ? 1.18 : 1 / 1.18;
      applyFsZoom(fsZoomRef.current * factor, e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [isFullscreen, applyFsZoom]);

  const startFsPan = (e: React.PointerEvent) => {
    if (!isFullscreen || fsZoomRef.current <= 1.001) return;
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault();
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initPanX: fsPanRef.current.x,
      initPanY: fsPanRef.current.y,
    };
    setIsPanning(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    if (!isFullscreen) return;
    if (fsZoomRef.current > 1.05) {
      applyFsZoom(1);
    } else {
      applyFsZoom(2, e.clientX, e.clientY);
    }
  };

  // Pointer handlers for direct canvas manipulation
  const startMoveClip = (e: React.PointerEvent, clip: VideoClip, box: ClipBox) => {
    if (isFullscreen && fsZoomRef.current > 1.001) return;
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSelectClip(clip.id, e.shiftKey);
    onSelectPopup(null);
    onSnapshotHistory();
    const localT = Math.max(0, Math.min(getClipDuration(clip), playheadRef.current - clip.start));
    const kf = evaluateClipKeyframes(clip, localT);
    dragRef.current = {
      mode: 'move-clip',
      id: clip.id,
      startX: e.clientX,
      startY: e.clientY,
      initXPct: kf.xPct,
      initYPct: kf.yPct,
      initScale: kf.scale,
      initDist: 1,
      rectW: rect.width,
      rectH: rect.height,
      boxCx: box.cx,
      boxCy: box.cy,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const startScaleClip = (e: React.PointerEvent, clip: VideoClip, box: ClipBox) => {
    if (isFullscreen && fsZoomRef.current > 1.001) return;
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSnapshotHistory();
    const localT = Math.max(0, Math.min(getClipDuration(clip), playheadRef.current - clip.start));
    const kf = evaluateClipKeyframes(clip, localT);
    const centerScreenX = rect.left + (box.cx / spec.previewWidth) * rect.width;
    const centerScreenY = rect.top + (box.cy / spec.previewHeight) * rect.height;
    const initDist = Math.max(12, Math.hypot(e.clientX - centerScreenX, e.clientY - centerScreenY));
    dragRef.current = {
      mode: 'scale-clip',
      id: clip.id,
      startX: e.clientX,
      startY: e.clientY,
      initXPct: kf.xPct,
      initYPct: kf.yPct,
      initScale: kf.scale,
      initDist,
      rectW: rect.width,
      rectH: rect.height,
      boxCx: centerScreenX,
      boxCy: centerScreenY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const startMovePopup = (e: React.PointerEvent, popup: PopupItem) => {
    if (isFullscreen && fsZoomRef.current > 1.001) return;
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    onSelectPopup(popup.id);
    onSnapshotHistory();
    dragRef.current = {
      mode: 'move-popup',
      id: popup.id,
      startX: e.clientX,
      startY: e.clientY,
      initXPct: popup.xPct,
      initYPct: popup.yPct,
      initScale: 1,
      initDist: 1,
      rectW: rect.width,
      rectH: rect.height,
      boxCx: 0,
      boxCy: 0,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const panDrag = panDragRef.current;
    if (panDrag) {
      const next = {
        x: panDrag.initPanX + (e.clientX - panDrag.startX),
        y: panDrag.initPanY + (e.clientY - panDrag.startY),
      };
      setFsPan(clampFsPan(next, fsZoomRef.current));
      return;
    }

    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === 'move-clip' || drag.mode === 'move-popup') {
      const dxPct = ((e.clientX - drag.startX) / drag.rectW) * 100;
      const dyPct = ((e.clientY - drag.startY) / drag.rectH) * 100;
      let nextX = Math.max(-100, Math.min(200, drag.initXPct + dxPct));
      let nextY = Math.max(-100, Math.min(200, drag.initYPct + dyPct));
      let sx = false;
      let sy = false;

      if (Math.abs(nextX - 50) < SNAP_THRESHOLD_PCT) {
        nextX = 50;
        sx = true;
      }
      if (Math.abs(nextY - 50) < SNAP_THRESHOLD_PCT) {
        nextY = 50;
        sy = true;
      }
      setSnapGuide({ x: sx, y: sy });

      if (drag.mode === 'move-clip') {
        const clip = projectRef.current.clips.find(
          (c): c is VideoClip => c.id === drag.id && c.kind === 'video'
        );
        const rx = Math.round(nextX * 10) / 10;
        const ry = Math.round(nextY * 10) / 10;
        if (clip) {
          const localT = Math.max(0, Math.min(getClipDuration(clip), playheadRef.current - clip.start));
          onUpdateClip(drag.id, buildAutoKeyframePatch(clip, localT, { xPct: rx, yPct: ry }), false);
        } else {
          onUpdateClip(drag.id, { xPct: rx, yPct: ry }, false);
        }
      } else {
        onUpdatePopup(drag.id, { xPct: Math.round(nextX * 10) / 10, yPct: Math.round(nextY * 10) / 10 }, false);
      }
    } else if (drag.mode === 'scale-clip') {
      const dist = Math.max(8, Math.hypot(e.clientX - drag.boxCx, e.clientY - drag.boxCy));
      const nextScale = Math.round(Math.max(0.1, Math.min(3.0, drag.initScale * (dist / drag.initDist))) * 100) / 100;
      const clip = projectRef.current.clips.find(
        (c): c is VideoClip => c.id === drag.id && c.kind === 'video'
      );
      if (clip) {
        const localT = Math.max(0, Math.min(getClipDuration(clip), playheadRef.current - clip.start));
        onUpdateClip(drag.id, buildAutoKeyframePatch(clip, localT, { scale: nextScale }), false);
      } else {
        onUpdateClip(drag.id, { scale: nextScale }, false);
      }
    }
  };

  const onPointerUp = () => {
    panDragRef.current = null;
    setIsPanning(false);
    dragRef.current = null;
    setSnapGuide({ x: false, y: false });
  };

  const selectedVideoBox = useMemo(() => {
    const selId = selectedClipIds[0];
    if (!selId) return null;
    const clip = videoClips.find((c) => c.id === selId);
    const box = activeOverlayBoxes.find((b) => b.clipId === selId);
    if (!clip || !box) return null;
    return { clip, box };
  }, [selectedClipIds, videoClips, activeOverlayBoxes]);

  const activeSelectedPopup = useMemo(() => {
    if (!selectedPopupId) return null;
    const p = project.popups.find((x) => x.id === selectedPopupId);
    if (!p) return null;
    const t = playheadRef.current;
    if (t < p.start || t > p.end) return null;
    return p;
  }, [selectedPopupId, project.popups, playheadRef, renderVersion]);

  const hasAnyClips = project.clips.length > 0 || project.popups.length > 0 || project.subtitles.items.length > 0;

  const isFsZoomed = isFullscreen && fsZoom > 1.001;

  return (
    <div
      ref={outerRef}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-[#121218] p-4 select-none ${
        isFsZoomed ? (isPanning ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
      onPointerDown={startFsPan}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={handleStageDoubleClick}
    >
      {/* Hidden media elements kept inside the viewport with minimal opacity so Chromium always decodes frames */}
      <div className="pointer-events-none absolute bottom-1 right-1 z-0 h-2 w-2 overflow-hidden opacity-[0.005]">
        {videoClips.map((clip) => {
          const asset = mediaMap.get(clip.mediaId);
          if (!asset || asset.type === 'image') return null;
          const useProxy = Boolean(asset.previewUrl) || proxyFallbackIds.has(clip.id);
          const isCachedProxy = asset.proxyStatus === 'ready';
          const baseProxyUrl = asset.previewUrl || `/api/media/proxy/${asset.serverFile}`;
          const proxyStart = isCachedProxy ? 0 : (proxyStartByClip[clip.id] ?? 0);
          const videoSrc = useProxy
            ? (!isCachedProxy && proxyStart > 0.5 ? `${baseProxyUrl}?start=${proxyStart.toFixed(2)}` : baseProxyUrl)
            : asset.url;
          return (
            <video
              key={`${clip.id}_${useProxy ? (isCachedProxy ? 'px_cached' : `px_${proxyStart}`) : 'orig'}`}
              ref={(el) => {
                if (el) videoElsRef.current.set(clip.id, el);
                else videoElsRef.current.delete(clip.id);
              }}
              src={videoSrc}
              muted
              preload="auto"
              playsInline
              onLoadedMetadata={(e) => {
                const vid = e.currentTarget;
                const liveStream = !isCachedProxy && isLiveProxyStream(vid, useProxy);
                const pending = pendingSeekRef.current.get(clip.id);
                const t = playheadRef.current;
                const dur = getClipDuration(clip);
                const speed = clampClipSpeed(clip.speed || 1);
                const activeTarget =
                  t >= clip.start && t < clip.start + dur
                    ? Math.max(clip.trimStart, Math.min(clip.trimEnd, clip.trimStart + (t - clip.start) * speed))
                    : Math.max(0.02, clip.trimStart);
                const desired = pending ? pending.target : Math.max(0, activeTarget - (liveStream ? proxyStart : 0));
                if (!liveStream && isMediaSeekableAt(vid, desired) && Math.abs(vid.currentTime - desired) > 0.04) {
                  try {
                    vid.currentTime = desired;
                  } catch {
                    // ignore
                  }
                }
                renderFrameRef.current?.();
              }}
              onLoadedData={() => renderFrameRef.current?.()}
              onCanPlay={() => renderFrameRef.current?.()}
              onSeeked={(e) => {
                const vid = e.currentTarget;
                const liveStream = !isCachedProxy && isLiveProxyStream(vid, useProxy);
                const pending = pendingSeekRef.current.get(clip.id);
                if (pending) {
                  if (!liveStream && Math.abs(vid.currentTime - pending.target) > 0.14 && isMediaSeekableAt(vid, pending.target)) {
                    try {
                      vid.currentTime = pending.target;
                    } catch {
                      pendingSeekRef.current.delete(clip.id);
                    }
                  } else {
                    pendingSeekRef.current.delete(clip.id);
                  }
                }
                renderFrameRef.current?.();
              }}
              onError={() => {
                if (!useProxy) {
                  setProxyFallbackIds((prev) => {
                    const next = new Set(prev);
                    next.add(clip.id);
                    return next;
                  });
                }
              }}
            />
          );
        })}
        {audioClips.map((clip) => {
          const asset = mediaMap.get(clip.mediaId);
          if (!asset) return null;
          return (
            <audio
              key={clip.id}
              ref={(el) => {
                if (el) audioElsRef.current.set(clip.id, el);
                else audioElsRef.current.delete(clip.id);
              }}
              src={asset.url}
              preload="auto"
              onLoadedMetadata={(e) => {
                const aud = e.currentTarget;
                const pending = pendingSeekRef.current.get(clip.id);
                const t = playheadRef.current;
                const dur = getClipDuration(clip);
                const speed = clampClipSpeed(clip.speed || 1);
                const activeTarget =
                  t >= clip.start && t < clip.start + dur
                    ? Math.max(clip.trimStart, Math.min(clip.trimEnd, clip.trimStart + (t - clip.start) * speed))
                    : clip.trimStart;
                const desired = pending ? pending.target : activeTarget;
                if (isMediaSeekableAt(aud, desired) && Math.abs(aud.currentTime - desired) > 0.04) {
                  try {
                    aud.currentTime = desired;
                  } catch {
                    // ignore
                  }
                }
              }}
              onSeeked={(e) => {
                const aud = e.currentTarget;
                const pending = pendingSeekRef.current.get(clip.id);
                if (pending) {
                  if (Math.abs(aud.currentTime - pending.target) > 0.08 && isMediaSeekableAt(aud, pending.target)) {
                    try {
                      aud.currentTime = pending.target;
                    } catch {
                      pendingSeekRef.current.delete(clip.id);
                    }
                  } else {
                    pendingSeekRef.current.delete(clip.id);
                  }
                }
              }}
            />
          );
        })}
      </div>

      {/* Aspect-locked sharp unrounded stage */}
      <div
        ref={containerRef}
        className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-none bg-black shadow-[0_18px_48px_rgba(0,0,0,0.68),0_4px_14px_rgba(0,0,0,0.5)]"
        style={{
          aspectRatio: `${spec.previewWidth} / ${spec.previewHeight}`,
          transform: isFullscreen
            ? `translate3d(${fsPan.x}px, ${fsPan.y}px, 0) scale(${fsZoom})`
            : undefined,
          transformOrigin: 'center center',
          transition: isPanning ? 'none' : 'transform 120ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        }}
        onClick={() => {
          if (!isFsZoomed) onSelectPopup(null);
        }}
      >
        <canvas
          ref={canvasRef}
          width={Math.max(160, Math.round(spec.previewWidth * previewQuality))}
          height={Math.max(90, Math.round(spec.previewHeight * previewQuality))}
          className="block h-full w-full"
        />

        {/* Empty hint when timeline has no media yet */}
        {!hasAnyClips && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#0e0e15] text-center">
            <div className="qc-logo-tile relative flex h-14 w-14 items-center justify-center rounded-2xl">
              <span
                className="text-lg font-extrabold tracking-tight text-zinc-100"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                QC
              </span>
              <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.7)]" />
            </div>
            <div className="space-y-1">
              <p
                className="text-sm font-semibold text-zinc-200"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Noch keine Clips auf der Timeline
              </p>
              <p className="max-w-xs text-xs text-zinc-500">
                Medien links ablegen oder das Demo-Projekt starten.
              </p>
            </div>
          </div>
        )}

        {/* Magnetic center snap guides */}
        {snapGuide.x && (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[2px] -translate-x-1/2 bg-rose-400/80 shadow-[0_0_10px_rgba(244,63,94,0.75)]" />
        )}
        {snapGuide.y && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 bg-rose-400/80 shadow-[0_0_10px_rgba(244,63,94,0.75)]" />
        )}

        {/* Direct manipulation bounding box & 4 corner scale handles */}
        {selectedVideoBox && !isFsZoomed && (
          <div
            className="absolute cursor-move rounded-md border border-rose-400/80 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
            style={{
              left: `${(selectedVideoBox.box.cx / spec.previewWidth) * 100}%`,
              top: `${(selectedVideoBox.box.cy / spec.previewHeight) * 100}%`,
              width: `${(selectedVideoBox.box.w / spec.previewWidth) * 100}%`,
              height: `${(selectedVideoBox.box.h / spec.previewHeight) * 100}%`,
              transform: `translate(-50%, -50%) rotate(${selectedVideoBox.box.rotation}deg)`,
            }}
            onPointerDown={(e) => startMoveClip(e, selectedVideoBox.clip, selectedVideoBox.box)}
          >
            {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
              <div
                key={corner}
                className={`absolute h-3 w-3 rounded-full bg-zinc-50 shadow-[0_2px_6px_rgba(0,0,0,0.75)] ${
                  corner === 'tl'
                    ? '-left-1.5 -top-1.5 cursor-nwse-resize'
                    : corner === 'tr'
                      ? '-right-1.5 -top-1.5 cursor-nesw-resize'
                      : corner === 'bl'
                        ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                        : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                }`}
                onPointerDown={(e) => startScaleClip(e, selectedVideoBox.clip, selectedVideoBox.box)}
              />
            ))}
          </div>
        )}

        {/* Direct drag handle for active selected popup */}
        {activeSelectedPopup && !isFsZoomed && (
          <div
            className={`absolute min-w-[140px] -translate-x-1/2 -translate-y-1/2 cursor-move rounded-lg border border-rose-400/80 bg-rose-500/10 ${
              activeSelectedPopup.subtitle ? 'h-16 px-4' : 'h-11 px-3'
            }`}
            style={{
              left: `${activeSelectedPopup.xPct}%`,
              top: `${activeSelectedPopup.yPct}%`,
            }}
            onPointerDown={(e) => startMovePopup(e, activeSelectedPopup)}
          />
        )}
      </div>

      {/* Subtle floating fullscreen zoom & exit bar */}
      {isFullscreen && (
        <div
          className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-white/10 bg-[#101017]/85 p-1.5 shadow-[0_12px_36px_rgba(0,0,0,0.7)] backdrop-blur-md"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          role="toolbar"
          aria-label="Vollbild-Zoom"
        >
          <button
            type="button"
            disabled={fsZoom <= FS_MIN_ZOOM + 0.001}
            onClick={() => applyFsZoom(fsZoom - FS_ZOOM_STEP)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
            title="Herauszoomen (Mausrad)"
            aria-label="Herauszoomen"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => applyFsZoom(1)}
            className="min-w-[48px] rounded-lg px-2 py-1 font-mono text-[11px] font-semibold tabular-nums text-zinc-100 transition-colors hover:bg-white/10 cursor-pointer"
            title="Zoom zurücksetzen (100%)"
          >
            {Math.round(fsZoom * 100)}%
          </button>
          <button
            type="button"
            disabled={fsZoom >= FS_MAX_ZOOM - 0.001}
            onClick={() => applyFsZoom(fsZoom + FS_ZOOM_STEP)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-200 transition-colors hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
            title="Hineinzoomen (Mausrad)"
            aria-label="Hineinzoomen"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {isFsZoomed && (
            <button
              type="button"
              onClick={() => applyFsZoom(1)}
              className="flex h-7 items-center gap-1 rounded-lg px-2 text-[10px] font-semibold text-zinc-300 transition-colors hover:bg-white/10 hover:text-zinc-50 cursor-pointer"
              title="Zoom und Position zurücksetzen"
            >
              <RotateCcw className="h-3 w-3" />
              Reset
            </button>
          )}
          {onToggleFullscreen && (
            <>
              <div className="mx-0.5 h-4 w-px bg-white/15" />
              <button
                type="button"
                onClick={onToggleFullscreen}
                className="flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold text-zinc-200 transition-colors hover:bg-white/10 hover:text-zinc-50 cursor-pointer"
                title="Vollbild beenden (Esc)"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                Vollbild beenden
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
});

PreviewCanvas.displayName = 'PreviewCanvas';
