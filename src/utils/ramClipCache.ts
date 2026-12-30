/**
 * In-memory Blob cache for active timeline clips ("Arbeitsspeicher / RAM" mode).
 * Streams media into RAM up to a configurable byte budget using LRU eviction,
 * returning object URLs (blob:) so scrubbing and seeking never hit the disk.
 */

interface CacheEntry {
  key: string;
  sourceUrl: string;
  objectUrl: string;
  sizeBytes: number;
  lastUsed: number;
}

interface LoadingEntry {
  controller: AbortController;
  progress: number; // 0..100
  promise: Promise<string | null>;
}

export interface RamCacheStats {
  count: number;
  totalBytes: number;
  loadingCount: number;
  loadingPct: number;
  skippedCount: number;
}

export interface SystemMemoryInfo {
  totalMb: number;
  freeMb: number;
}

export interface DynamicRamOption {
  mb: number;
  label: string;
  isHigh: boolean;
}

export interface DynamicRamConfig {
  totalMb: number;
  freeMb: number | null;
  source: 'server' | 'browser' | 'fallback';
  recommendedMb: number;
  maxManualMb: number;
  options: DynamicRamOption[];
}

export function formatRamMb(mb: number): string {
  const safe = Math.max(0, Math.round(mb));
  if (safe < 1024) return `${safe} MB`;
  const gb = safe / 1024;
  if (Math.abs(gb - Math.round(gb)) < 0.04) {
    return `${Math.round(gb)} GB`;
  }
  return `${gb.toFixed(1).replace('.', ',')} GB`;
}

export function computeDynamicRamConfig(systemMemory?: SystemMemoryInfo): DynamicRamConfig {
  let totalMb = 8192;
  let freeMb: number | null = null;
  let source: DynamicRamConfig['source'] = 'fallback';

  if (systemMemory && Number.isFinite(systemMemory.totalMb) && systemMemory.totalMb >= 512) {
    totalMb = Math.round(systemMemory.totalMb);
    freeMb =
      Number.isFinite(systemMemory.freeMb) && systemMemory.freeMb >= 0
        ? Math.round(systemMemory.freeMb)
        : null;
    source = 'server';
  } else if (typeof navigator !== 'undefined') {
    const devMemGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMemGb === 'number' && Number.isFinite(devMemGb) && devMemGb >= 0.5) {
      totalMb = Math.round(devMemGb * 1024);
      source = 'browser';
    }
  }

  // Use slight headroom on thresholds because real hardware/OS reports e.g. 64200 MB for 64 GB or 31900 MB for 32 GB.
  const isUpTo4 = totalMb <= 4400;
  const isUpTo8 = totalMb <= 8800;
  const isUpTo16 = totalMb <= 17400;
  const isUpTo32 = totalMb <= 34500;
  const isUpTo64 = totalMb <= 68500;

  // Reserve room for OS, GPU, browser/WebView and FFmpeg workers while letting 32/64/128 GB rigs shine.
  const ratio = isUpTo4
    ? 0.125
    : isUpTo8
      ? 0.15
      : isUpTo16
        ? 0.19
        : isUpTo32
          ? 0.25
          : isUpTo64
            ? 0.375
            : 0.4;
  const step = isUpTo8 ? 128 : isUpTo16 ? 256 : 1024;
  const recommendedMb = Math.max(
    256,
    Math.min(65536, Math.round((totalMb * ratio) / step) * step)
  );

  // Manual limit: conservative on <= 8 GB, generous on 32/64/128 GB while leaving OS headroom.
  const rawMaxManualMb = isUpTo8
    ? Math.floor((totalMb * 0.45) / 256) * 256
    : isUpTo32
      ? Math.floor((totalMb * 0.6) / 1024) * 1024
      : Math.floor(Math.min(totalMb * 0.75, totalMb - 12288) / 1024) * 1024;
  const maxManualMb = Math.min(131072, Math.max(512, rawMaxManualMb));

  const candidates = isUpTo4
    ? [256, 512, 768, 1024, 1536]
    : isUpTo8
      ? [256, 512, 1024, 2048, 3072]
      : isUpTo16
        ? [512, 1024, 2048, 3072, 4096, 6144, 8192]
        : isUpTo32
          ? [1024, 2048, 4096, 6144, 8192, 12288, 16384]
          : isUpTo64
            ? [2048, 4096, 8192, 16384, 24576, 32768, 40960, 49152]
            : [4096, 8192, 16384, 24576, 32768, 49152, 65536, 98304];

  const valid = candidates.filter((mb) => mb <= maxManualMb);
  const optionList = valid.length >= 2 ? valid : Array.from(new Set([256, Math.min(512, maxManualMb)]));

  const highThresholdRatio = isUpTo16 ? 0.35 : 0.5;
  const options: DynamicRamOption[] = optionList.map((mb) => {
    const isHigh = mb > totalMb * highThresholdRatio;
    return {
      mb,
      label: isHigh ? `${formatRamMb(mb)} (Hoch)` : formatRamMb(mb),
      isHigh,
    };
  });

  return {
    totalMb,
    freeMb,
    source,
    recommendedMb,
    maxManualMb,
    options,
  };
}

const entries = new Map<string, CacheEntry>();
const loading = new Map<string, LoadingEntry>();
const skippedKeys = new Set<string>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

function getTotalBytes(): number {
  let sum = 0;
  for (const entry of entries.values()) {
    sum += entry.sizeBytes;
  }
  return sum;
}

function evictToFit(incomingBytes: number, maxBytes: number, protectedKey?: string): boolean {
  let total = getTotalBytes();
  if (incomingBytes > maxBytes) return false;
  if (total + incomingBytes <= maxBytes) return true;

  const candidates = Array.from(entries.values())
    .filter((e) => e.key !== protectedKey)
    .sort((a, b) => a.lastUsed - b.lastUsed);

  for (const candidate of candidates) {
    if (total + incomingBytes <= maxBytes) break;
    entries.delete(candidate.key);
    try {
      URL.revokeObjectURL(candidate.objectUrl);
    } catch {
      // ignore
    }
    total -= candidate.sizeBytes;
  }

  return total + incomingBytes <= maxBytes;
}

export const ramClipCache = {
  getCachedUrl(key: string, sourceUrl: string): string | null {
    const entry = entries.get(key);
    if (!entry || entry.sourceUrl !== sourceUrl) return null;
    entry.lastUsed = Date.now();
    return entry.objectUrl;
  },

  isLoading(key: string): boolean {
    return loading.has(key);
  },

  getStats(): RamCacheStats {
    let sumPct = 0;
    for (const l of loading.values()) sumPct += l.progress;
    return {
      count: entries.size,
      totalBytes: getTotalBytes(),
      loadingCount: loading.size,
      loadingPct: loading.size > 0 ? Math.round(sumPct / loading.size) : 0,
      skippedCount: skippedKeys.size,
    };
  },

  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },

  ensureCached(
    key: string,
    sourceUrl: string,
    opts: { maxBytes: number; knownSizeBytes?: number }
  ): Promise<string | null> {
    const existing = entries.get(key);
    if (existing && existing.sourceUrl === sourceUrl) {
      existing.lastUsed = Date.now();
      return Promise.resolve(existing.objectUrl);
    }
    if (existing && existing.sourceUrl !== sourceUrl) {
      entries.delete(key);
      try {
        URL.revokeObjectURL(existing.objectUrl);
      } catch {
        // ignore
      }
      skippedKeys.delete(key);
    }

    const activeLoad = loading.get(key);
    if (activeLoad) return activeLoad.promise;

    const maxBytes = Math.max(64 * 1024 * 1024, opts.maxBytes);
    if (opts.knownSizeBytes && opts.knownSizeBytes > maxBytes) {
      skippedKeys.add(key);
      notify();
      return Promise.resolve(null);
    }

    const controller = new AbortController();
    const loadRec: LoadingEntry = {
      controller,
      progress: 0,
      promise: Promise.resolve(null),
    };

    const run = async (): Promise<string | null> => {
      try {
        const res = await fetch(sourceUrl, { signal: controller.signal });
        if (!res.ok) return null;

        const contentLenHeader = Number(res.headers.get('content-length') || 0);
        const expectedBytes = contentLenHeader > 0 ? contentLenHeader : opts.knownSizeBytes ?? 0;
        if (expectedBytes > maxBytes) {
          skippedKeys.add(key);
          return null;
        }

        let blob: Blob;
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          let lastNotifyAt = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            received += value.byteLength;
            if (received > maxBytes) {
              controller.abort();
              skippedKeys.add(key);
              return null;
            }
            chunks.push(value);
            const now = performance.now();
            if (expectedBytes > 0 && now - lastNotifyAt > 120) {
              loadRec.progress = Math.min(99, Math.round((received / expectedBytes) * 100));
              lastNotifyAt = now;
              notify();
            }
          }
          const mime = res.headers.get('content-type') || 'application/octet-stream';
          blob = new Blob(chunks as BlobPart[], { type: mime });
        } else {
          blob = await res.blob();
          if (blob.size > maxBytes) {
            skippedKeys.add(key);
            return null;
          }
        }

        if (controller.signal.aborted) return null;

        const fits = evictToFit(blob.size, maxBytes, key);
        if (!fits) {
          skippedKeys.add(key);
          return null;
        }

        const objectUrl = URL.createObjectURL(blob);
        entries.set(key, {
          key,
          sourceUrl,
          objectUrl,
          sizeBytes: blob.size,
          lastUsed: Date.now(),
        });
        skippedKeys.delete(key);
        return objectUrl;
      } catch {
        return null;
      } finally {
        if (loading.get(key) === loadRec) {
          loading.delete(key);
        }
        notify();
      }
    };

    loadRec.promise = run();
    loading.set(key, loadRec);
    notify();
    return loadRec.promise;
  },

  releaseUnused(activeKeys: Set<string>): void {
    let changed = false;
    for (const [key, entry] of Array.from(entries.entries())) {
      if (!activeKeys.has(key)) {
        entries.delete(key);
        try {
          URL.revokeObjectURL(entry.objectUrl);
        } catch {
          // ignore
        }
        changed = true;
      }
    }
    for (const [key, loadRec] of Array.from(loading.entries())) {
      if (!activeKeys.has(key)) {
        loadRec.controller.abort();
        loading.delete(key);
        changed = true;
      }
    }
    for (const key of Array.from(skippedKeys)) {
      if (!activeKeys.has(key)) {
        skippedKeys.delete(key);
        changed = true;
      }
    }
    if (changed) notify();
  },

  trimToMaxBytes(maxBytes: number): void {
    const safeMax = Math.max(64 * 1024 * 1024, maxBytes);
    let total = getTotalBytes();
    if (total <= safeMax) return;

    const candidates = Array.from(entries.values()).sort((a, b) => a.lastUsed - b.lastUsed);
    let changed = false;
    for (const candidate of candidates) {
      if (total <= safeMax) break;
      entries.delete(candidate.key);
      try {
        URL.revokeObjectURL(candidate.objectUrl);
      } catch {
        // ignore
      }
      total -= candidate.sizeBytes;
      changed = true;
    }
    if (changed) notify();
  },

  clearAll(): void {
    let changed = entries.size > 0 || loading.size > 0 || skippedKeys.size > 0;
    for (const loadRec of loading.values()) {
      loadRec.controller.abort();
    }
    loading.clear();
    for (const entry of entries.values()) {
      try {
        URL.revokeObjectURL(entry.objectUrl);
      } catch {
        // ignore
      }
    }
    entries.clear();
    skippedKeys.clear();
    if (changed) notify();
  },
};
