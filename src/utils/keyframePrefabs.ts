import { getClipDuration } from '../catalog';
import type {
  ClipKeyframe,
  KeyframePrefab,
  KeyframePrefabEntry,
  KeyframeProperty,
  VideoClip,
} from '../types';

export const KEYFRAME_PREFABS_STORAGE_KEY = 'quickcut.keyframePrefabs.v1';

export type KeyframePrefabApplyMode = 'scale' | 'exact';

export const KEYFRAME_PROPERTY_LABELS: Record<KeyframeProperty, string> = {
  xPct: 'Pos X',
  yPct: 'Pos Y',
  scale: 'Scale',
  rotation: 'Drehung',
  opacity: 'Opazität',
  brightness: 'Hell.',
  contrast: 'Kontr.',
  saturation: 'Sätt.',
  vignette: 'Vignette',
  blur: 'Blur',
};

export function loadCachedKeyframePrefabs(): KeyframePrefab[] {
  try {
    const raw = localStorage.getItem(KEYFRAME_PREFABS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as KeyframePrefab[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedKeyframePrefabs(prefabs: KeyframePrefab[]): void {
  try {
    localStorage.setItem(KEYFRAME_PREFABS_STORAGE_KEY, JSON.stringify(prefabs));
  } catch {
    // ignore storage errors
  }
}

export function buildKeyframePrefabPayload(
  clip: VideoClip,
  name: string
): Omit<KeyframePrefab, 'id' | 'createdAt'> {
  const sourceDuration = Math.max(0.05, Math.round(getClipDuration(clip) * 1000) / 1000);
  const rawKfs = [...(clip.keyframes ?? [])].sort((a, b) => a.time - b.time);
  const keyframes: KeyframePrefabEntry[] = rawKfs.map((kf) => {
    const clampedTime = Math.max(0, Math.min(sourceDuration, kf.time));
    return {
      time: Math.round(clampedTime * 1000) / 1000,
      tNorm: Math.max(0, Math.min(1, Math.round((clampedTime / sourceDuration) * 10000) / 10000)),
      property: kf.property,
      value: kf.value,
      easing: kf.easing,
    };
  });
  const properties = Array.from(new Set(keyframes.map((k) => k.property)));
  return {
    name: name.trim().replace(/\s+/g, ' ').slice(0, 80),
    sourceDuration,
    properties,
    keyframes,
  };
}

export function applyKeyframePrefabToClip(
  clip: VideoClip,
  prefab: KeyframePrefab,
  mode: KeyframePrefabApplyMode
): ClipKeyframe[] {
  const targetDuration = Math.max(0.05, getClipDuration(clip));
  const prefabProps = new Set(prefab.properties);
  const kept = (clip.keyframes ?? []).filter((kf) => !prefabProps.has(kf.property));
  const stamp = Date.now();
  const applied: ClipKeyframe[] = prefab.keyframes.map((entry, idx) => {
    const rawTime =
      mode === 'scale'
        ? entry.tNorm * targetDuration
        : entry.time;
    const clamped = Math.max(0, Math.min(targetDuration, Math.round(rawTime * 100) / 100));
    return {
      id: `kf_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      time: clamped,
      property: entry.property,
      value: entry.value,
      easing: entry.easing,
    };
  });
  return [...kept, ...applied].sort((a, b) => a.time - b.time);
}

export async function fetchKeyframePrefabs(): Promise<KeyframePrefab[] | null> {
  try {
    const res = await fetch('/api/keyframe-prefabs');
    if (!res.ok) return null;
    const data = (await res.json()) as { prefabs?: KeyframePrefab[] };
    if (!Array.isArray(data.prefabs)) return null;
    saveCachedKeyframePrefabs(data.prefabs);
    return data.prefabs;
  } catch {
    return null;
  }
}

export async function createKeyframePrefabApi(
  payload: Omit<KeyframePrefab, 'id' | 'createdAt'>
): Promise<KeyframePrefab> {
  const res = await fetch('/api/keyframe-prefabs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { prefab?: KeyframePrefab; error?: string };
  if (!res.ok || !data.prefab) {
    throw new Error(data.error || 'Keyframe-Prefab konnte nicht gespeichert werden.');
  }
  return data.prefab;
}

export async function renameKeyframePrefabApi(
  id: string,
  name: string
): Promise<KeyframePrefab> {
  const res = await fetch(`/api/keyframe-prefabs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  const data = (await res.json().catch(() => ({}))) as { prefab?: KeyframePrefab; error?: string };
  if (!res.ok || !data.prefab) {
    throw new Error(data.error || 'Keyframe-Prefab konnte nicht umbenannt werden.');
  }
  return data.prefab;
}

export async function deleteKeyframePrefabApi(id: string): Promise<void> {
  const res = await fetch(`/api/keyframe-prefabs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Keyframe-Prefab konnte nicht gelöscht werden.');
  }
}
