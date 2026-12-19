import type React from 'react';
import type { MediaAsset } from '../types';

export const QC_DND_MEDIA = 'application/x-quickcut-media';
export const QC_DND_TEMPLATE = 'application/x-quickcut-template';

export type TemplateDragKind =
  | 'popup'
  | 'subtitle'
  | 'color'
  | 'transition'
  | 'audiofx'
  | 'anim';

export interface MediaDragPayload {
  type: 'media';
  mediaId: string;
  mediaKind: 'video' | 'audio';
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

// Module-level fallback so dragover can inspect metadata reliably across WebView2 / browsers
let currentDragPayload: ActiveDragPayload | null = null;

export function getActiveDragPayload(): ActiveDragPayload | null {
  return currentDragPayload;
}

export function clearActiveDragPayload(): void {
  currentDragPayload = null;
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
  e.dataTransfer.setData(QC_DND_MEDIA, asset.id);
  e.dataTransfer.setData(`application/x-quickcut-media-${asset.type}`, asset.id);
  e.dataTransfer.setData('text/plain', asset.name);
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
  e.dataTransfer.setData(QC_DND_TEMPLATE, JSON.stringify(payload));
  e.dataTransfer.setData(`application/x-quickcut-tpl-${tpl.kind}`, tpl.id);
  e.dataTransfer.setData('text/plain', tpl.label);
  e.dataTransfer.effectAllowed = 'copy';
}

export function readTemplateDragData(e: React.DragEvent): TemplateDragPayload | null {
  const raw = e.dataTransfer.getData(QC_DND_TEMPLATE);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as TemplateDragPayload;
      if (parsed && parsed.type === 'template' && parsed.kind && parsed.id) {
        return parsed;
      }
    } catch {
      // ignore malformed payload
    }
  }
  return currentDragPayload?.type === 'template' ? currentDragPayload : null;
}

export function readMediaDragData(e: React.DragEvent): string | null {
  const id = e.dataTransfer.getData(QC_DND_MEDIA);
  if (id) return id;
  return currentDragPayload?.type === 'media' ? currentDragPayload.mediaId : null;
}

export function isQuickCutInternalDrag(e: React.DragEvent): boolean {
  if (currentDragPayload !== null) return true;
  const types = Array.from(e.dataTransfer.types || []);
  return types.some((t) => t.startsWith('application/x-quickcut-'));
}

export function isTemplateTargetingClip(kind: TemplateDragKind): boolean {
  return kind === 'color' || kind === 'transition' || kind === 'audiofx' || kind === 'anim';
}
