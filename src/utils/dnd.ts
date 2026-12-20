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

// Module-level fallback so dragover/drop always work reliably across iframes, WebView2 & browsers
let currentDragPayload: ActiveDragPayload | null = null;
let lastClearedAt = 0;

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

export function setMediaDragData(e: React.DragEvent, asset: MediaAsset): void {
  const payload: MediaDragPayload = {
    type: 'media',
    mediaId: asset.id,
    mediaKind: asset.type,
    name: asset.name,
    duration: Math.max(0.5, asset.duration || 4),
  };
  currentDragPayload = payload;
  try {
    e.dataTransfer.setData(QC_DND_MEDIA, asset.id);
    e.dataTransfer.setData(`application/x-quickcut-media-${asset.type}`, asset.id);
    e.dataTransfer.setData('text/plain', `${TEXT_MEDIA_PREFIX}${asset.id}`);
  } catch {
    // Some restricted sandboxes throw on custom MIME types; module fallback still works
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
