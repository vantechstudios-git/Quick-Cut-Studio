import type { MediaAsset, SubtitleItem } from '../types';

export interface UploadProgress {
  loaded: number;
  total: number;
  pct: number;
  chunkIndex: number;
  totalChunks: number;
}

export async function uploadFileInChunks(
  file: File,
  onProgress: (p: UploadProgress) => void,
  signal?: AbortSignal
): Promise<MediaAsset> {
  const initRes = await fetch('/api/uploads/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: file.name,
      size: file.size,
      mimeType: file.type,
    }),
    signal,
  });

  if (!initRes.ok) {
    const data = await initRes.json().catch(() => ({}));
    throw new Error(data.error || 'Upload konnte nicht gestartet werden.');
  }

  const { uploadId, chunkSize } = (await initRes.json()) as {
    uploadId: string;
    chunkSize: number;
  };

  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));
  let loaded = 0;

  try {
    for (let i = 0; i < totalChunks; i++) {
      if (signal?.aborted) {
        throw new DOMException('Upload abgebrochen', 'AbortError');
      }
      const start = i * chunkSize;
      const end = Math.min(file.size, start + chunkSize);
      const blob = file.slice(start, end);

      const chunkRes = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}/chunk?index=${i}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: blob,
        signal,
      });

      if (!chunkRes.ok) {
        const data = await chunkRes.json().catch(() => ({}));
        throw new Error(data.error || `Chunk ${i + 1}/${totalChunks} fehlgeschlagen.`);
      }

      loaded = end;
      onProgress({
        loaded,
        total: file.size,
        pct: Math.round((loaded / Math.max(1, file.size)) * 100),
        chunkIndex: i + 1,
        totalChunks,
      });
    }

    const completeRes = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}/complete`, {
      method: 'POST',
      signal,
    });
    if (!completeRes.ok) {
      const data = await completeRes.json().catch(() => ({}));
      throw new Error(data.error || 'Upload-Abschluss fehlgeschlagen.');
    }

    return (await completeRes.json()) as MediaAsset;
  } catch (err) {
    fetch(`/api/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE' }).catch(() => {});
    throw err;
  }
}

export function parseSrt(srtText: string): SubtitleItem[] {
  const blocks = srtText.replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  const items: SubtitleItem[] = [];

  const toSec = (tc: string): number => {
    const m = tc.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000;
  };

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) continue;
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx === -1) continue;
    const [startRaw, endRaw] = lines[timeLineIdx].split('-->');
    const start = toSec(startRaw);
    const end = toSec(endRaw);
    const text = lines.slice(timeLineIdx + 1).join('\n').trim();
    if (!text || end <= start) continue;
    items.push({
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      text,
    });
  }

  return items.sort((a, b) => a.start - b.start);
}

export function serializeSrt(items: SubtitleItem[]): string {
  const fmt = (sec: number): string => {
    const safe = Math.max(0, sec);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = Math.floor(safe % 60);
    const ms = Math.floor((safe % 1) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };

  return [...items]
    .sort((a, b) => a.start - b.start)
    .map((item, idx) => `${idx + 1}\n${fmt(item.start)} --> ${fmt(item.end)}\n${item.text}\n`)
    .join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
