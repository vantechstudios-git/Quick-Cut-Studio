import type React from 'react';
import type { MediaAsset } from '../types';

export const QC_DND_MEDIA = 'application/x-quickcut-media';
export const QC_DND_TEMPLATE = 'application/x-quickcut-template';
const TEXT_MEDIA_PREFIX = '__QC_MEDIA__:';
const TEXT_TEMPLATE_PREFIX = '__QC_TPL__:';

export type TemplateDragKind =
  | 'popup'
  | 'subtitle'
  | 'color'
  | 'transition'
  | 'custom-transition'
  | 'audiofx'
  | 'anim'
  | 'effect';

export interface MediaDragPayload {
  type: 'media';
  mediaId: string;
  mediaKind: 'video' | 'audio' | 'image';
  name: string;
  duration: number;
}

export interface TemplateDragPayload {
  type: 'template';
  kind: TemplateDragKind;
  id: string;
  label: string;
  duration?: number;
  color?: string;
}

export type ActiveDragPayload = MediaDragPayload | TemplateDragPayload;

export interface PointerDragEvent {
  phase: 'start' | 'move' | 'drop' | 'cancel';
  clientX: number;
  clientY: number;
  payload: ActiveDragPayload;
}

type PointerDragListener = (ev: PointerDragEvent) => void;

// Module-level state so dragover/drop & pointer-drag always work across iframes, WebView2, all CSS styles & browsers
let currentDragPayload: ActiveDragPayload | null = null;
let lastClearedAt = 0;
let suppressNextClickUntil = 0;
const pointerListeners = new Set<PointerDragListener>();

export function subscribePointerDrag(listener: PointerDragListener): () => void {
  pointerListeners.add(listener);
  return () => {
    pointerListeners.delete(listener);
  };
}

function emitPointerDrag(ev: PointerDragEvent): void {
  for (const listener of pointerListeners) {
    try {
      listener(ev);
    } catch {
      // keep other subscribers alive
    }
  }
}

export function makeMediaDragPayload(asset: MediaAsset): MediaDragPayload {
  return {
    type: 'media',
    mediaId: asset.id,
    mediaKind: asset.type,
    name: asset.name,
    duration: Math.max(0.5, asset.duration || 4),
  };
}

export function getActiveDragPayload(): ActiveDragPayload | null {
  return currentDragPayload;
}

export function clearActiveDragPayload(deferMs = 0): void {
  if (deferMs > 0) {
    const token = currentDragPayload;
    lastClearedAt = Date.now();
    window.setTimeout(() => {
      if (currentDragPayload === token) {
        currentDragPayload = null;
      }
    }, deferMs);
    return;
  }
  currentDragPayload = null;
  lastClearedAt = Date.now();
}

/**
 * Bulletproof pointer-driven drag-and-drop for internal studio items
 * (MediaBin clips, Effects, Transitions, Pop-ups, Subtitles, Inspector presets).
 * Works across all browsers, sandboxed iframes, Tauri WebView2, and CSS backdrop-filter/clip-path themes.
 */
export function startPointerDrag(
  e: React.PointerEvent,
  payload: ActiveDragPayload,
  options?: { allowFromButton?: boolean }
): void {
  if (e.button !== 0) return;

  const target = e.target as HTMLElement | null;
  if (target) {
    const interactive = target.closest('input, select, textarea, a, [data-no-drag="true"]');
    if (interactive) return;
    if (!options?.allowFromButton) {
      const btn = target.closest('button');
      if (btn && btn !== e.currentTarget) return;
    }
  }

  const startX = e.clientX;
  const startY = e.clientY;
  const pointerId = e.pointerId;
  let active = false;

  const cleanup = () => {
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onUp, true);
    window.removeEventListener('pointercancel', onCancel, true);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('keydown', onKeyDown, true);
    delete document.documentElement.dataset.qcDragging;
  };

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const dist = Math.hypot(ev.clientX - startX, ev.clientY - startY);
    if (!active) {
      if (dist < 6) return;
      active = true;
      currentDragPayload = payload;
      document.documentElement.dataset.qcDragging = 'true';
      window.getSelection()?.removeAllRanges();
      emitPointerDrag({
        phase: 'start',
        clientX: ev.clientX,
        clientY: ev.clientY,
        payload,
      });
    }
    ev.preventDefault();
    emitPointerDrag({
      phase: 'move',
      clientX: ev.clientX,
      clientY: ev.clientY,
      payload,
    });
  };

  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    cleanup();
    if (!active) return;

    // Suppress the synthetic click that follows pointerup on draggable buttons
    suppressNextClickUntil = Date.now() + 180;
    const suppressClick = (clickEv: MouseEvent) => {
      if (Date.now() <= suppressNextClickUntil) {
        clickEv.preventDefault();
        clickEv.stopPropagation();
      }
      window.removeEventListener('click', suppressClick, true);
    };
    window.addEventListener('click', suppressClick, true);
    window.setTimeout(() => window.removeEventListener('click', suppressClick, true), 200);

    emitPointerDrag({
      phase: 'drop',
      clientX: ev.clientX,
      clientY: ev.clientY,
      payload,
    });
    clearActiveDragPayload();
  };

  const cancelDrag = (clientX = startX, clientY = startY) => {
    cleanup();
    if (!active) return;
    emitPointerDrag({
      phase: 'cancel',
      clientX,
      clientY,
      payload,
    });
    clearActiveDragPayload();
  };

  const onCancel = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    cancelDrag(ev.clientX, ev.clientY);
  };

  const onBlur = () => cancelDrag();

  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      cancelDrag();
    }
  };

  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', onCancel, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('keydown', onKeyDown, true);
}

export function isExternalFileDrag(e: DragEvent | React.DragEvent): boolean {
  if (currentDragPayload !== null) return false;
  const dt = e.dataTransfer;
  if (!dt) return false;
  const types = Array.from(dt.types || []);
  if (types.some((t) => t.startsWith('application/x-quickcut-'))) return false;
  if (types.includes('Files') || types.includes('application/x-moz-file')) {
    return true;
  }
  if (dt.files && dt.files.length > 0) {
    return true;
  }
  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      if (dt.items[i].kind === 'file') return true;
    }
  }
  // WebKit2GTK on Linux sometimes exposes OS file drops as text/uri-list during dragover
  if (types.includes('text/uri-list')) {
    return true;
  }
  return false;
}

/**
 * Extracts local filesystem paths from HTML5 drag events where `dataTransfer.files`
 * is empty (common on Linux WebKit2GTK 4.1 when dragging from Nautilus/Thunar/Dolphin).
 */
export function extractDroppedFilePaths(e: DragEvent | React.DragEvent): string[] {
  const dt = e.dataTransfer;
  if (!dt || currentDragPayload !== null) return [];
  const rawChunks: string[] = [];
  try {
    const uriList = dt.getData('text/uri-list');
    if (uriList) rawChunks.push(uriList);
  } catch {
    // ignore
  }
  if (rawChunks.length === 0) {
    try {
      const plain = dt.getData('text/plain');
      if (plain && (plain.includes('file://') || plain.startsWith('/'))) {
        rawChunks.push(plain);
      }
    } catch {
      // ignore
    }
  }

  const out: string[] = [];
  const seen = new Set<string>();
  for (const chunk of rawChunks) {
    for (const rawLine of chunk.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      let filePath = '';
      if (line.startsWith('file://')) {
        try {
          const url = new URL(line);
          filePath = decodeURIComponent(url.pathname);
          // Windows file:///C:/... -> C:/...
          if (/^\/[A-Za-z]:\//.test(filePath)) {
            filePath = filePath.slice(1);
          }
        } catch {
          try {
            filePath = decodeURIComponent(line.replace(/^file:\/\//, ''));
          } catch {
            filePath = line.replace(/^file:\/\//, '');
          }
        }
      } else if (line.startsWith('/') || /^[A-Za-z]:[\\/]/.test(line)) {
        filePath = line;
      }
      if (filePath && !seen.has(filePath)) {
        seen.add(filePath);
        out.push(filePath);
      }
    }
  }
  return out;
}

export function setMediaDragData(e: React.DragEvent, asset: MediaAsset): void {
  const payload = makeMediaDragPayload(asset);
  currentDragPayload = payload;
  try {
    e.dataTransfer.setData(QC_DND_MEDIA, asset.id);
    e.dataTransfer.setData(`application/x-quickcut-media-${asset.type}`, asset.id);
    e.dataTransfer.setData('text/plain', `${TEXT_MEDIA_PREFIX}${asset.id}`);
  } catch {
    try {
      e.dataTransfer.setData('text/plain', `${TEXT_MEDIA_PREFIX}${asset.id}`);
    } catch {
      // ignore
    }
  }
  e.dataTransfer.effectAllowed = 'copy';
}

export function setTemplateDragData(
  e: React.DragEvent,
  tpl: Omit<TemplateDragPayload, 'type'>
): void {
  const payload: TemplateDragPayload = {
    type: 'template',
    ...tpl,
  };
  currentDragPayload = payload;
  const serialized = JSON.stringify(payload);
  try {
    e.dataTransfer.setData(QC_DND_TEMPLATE, serialized);
    e.dataTransfer.setData(`application/x-quickcut-tpl-${tpl.kind}`, tpl.id);
    e.dataTransfer.setData('text/plain', `${TEXT_TEMPLATE_PREFIX}${serialized}`);
  } catch {
    try {
      e.dataTransfer.setData('text/plain', `${TEXT_TEMPLATE_PREFIX}${serialized}`);
    } catch {
      // ignore
    }
  }
  e.dataTransfer.effectAllowed = 'copy';
}

export function readTemplateDragData(e: React.DragEvent): TemplateDragPayload | null {
  try {
    const raw = e.dataTransfer.getData(QC_DND_TEMPLATE);
    if (raw) {
      const parsed = JSON.parse(raw) as TemplateDragPayload;
      if (parsed && parsed.type === 'template' && parsed.kind && parsed.id) {
        return parsed;
      }
    }
  } catch {
    // ignore malformed payload
  }
  try {
    const plain = e.dataTransfer.getData('text/plain');
    if (plain && plain.startsWith(TEXT_TEMPLATE_PREFIX)) {
      const parsed = JSON.parse(plain.slice(TEXT_TEMPLATE_PREFIX.length)) as TemplateDragPayload;
      if (parsed && parsed.type === 'template' && parsed.kind && parsed.id) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return currentDragPayload?.type === 'template' ? currentDragPayload : null;
}

export function readMediaDragData(e: React.DragEvent): string | null {
  try {
    const id = e.dataTransfer.getData(QC_DND_MEDIA);
    if (id) return id;
  } catch {
    // ignore
  }
  try {
    const plain = e.dataTransfer.getData('text/plain');
    if (plain && plain.startsWith(TEXT_MEDIA_PREFIX)) {
      const id = plain.slice(TEXT_MEDIA_PREFIX.length).trim();
      if (id) return id;
    }
  } catch {
    // ignore
  }
  return currentDragPayload?.type === 'media' ? currentDragPayload.mediaId : null;
}

export function isQuickCutInternalDrag(e: React.DragEvent): boolean {
  if (currentDragPayload !== null) return true;
  if (Date.now() - lastClearedAt < 120) return false;
  const types = Array.from(e.dataTransfer?.types || []);
  return (
    types.some((t) => t.startsWith('application/x-quickcut-')) ||
    types.includes('text/plain')
  );
}

export function isTemplateTargetingClip(kind: TemplateDragKind): boolean {
  return (
    kind === 'color' ||
    kind === 'transition' ||
    kind === 'custom-transition' ||
    kind === 'audiofx' ||
    kind === 'anim' ||
    kind === 'effect'
  );
}
