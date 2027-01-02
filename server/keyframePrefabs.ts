import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import type {
  KeyframeEasing,
  KeyframePrefab,
  KeyframePrefabEntry,
  KeyframeProperty,
} from '../src/types';
import { DATA_DIR, SAFE_ID_RE } from './ffmpegUtils';

const PREFABS_FILE = path.join(DATA_DIR, 'keyframe-prefabs.json');
const MAX_PREFABS = 200;
const MAX_KEYFRAMES_PER_PREFAB = 500;

const VALID_PROPERTIES = new Set<KeyframeProperty>([
  'xPct',
  'yPct',
  'scale',
  'rotation',
  'opacity',
  'brightness',
  'contrast',
  'saturation',
  'vignette',
  'blur',
]);

const VALID_EASINGS = new Set<KeyframeEasing>([
  'linear',
  'ease-in',
  'ease-out',
  'ease-in-out',
]);

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 80);
}

function sanitizeEntries(rawList: unknown, sourceDuration: number): KeyframePrefabEntry[] {
  if (!Array.isArray(rawList)) return [];
  const entries: KeyframePrefabEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const property = obj.property as KeyframeProperty;
    const easing = obj.easing as KeyframeEasing;
    const time = Number(obj.time);
    const value = Number(obj.value);
    if (!VALID_PROPERTIES.has(property)) continue;
    if (!VALID_EASINGS.has(easing)) continue;
    if (!Number.isFinite(time) || !Number.isFinite(value)) continue;
    const safeTime = Math.max(0, Math.round(time * 1000) / 1000);
    const rawNorm = Number(obj.tNorm);
    const tNorm = Number.isFinite(rawNorm)
      ? Math.max(0, Math.min(1, Math.round(rawNorm * 10000) / 10000))
      : Math.max(0, Math.min(1, Math.round((safeTime / sourceDuration) * 10000) / 10000));
    entries.push({
      time: safeTime,
      tNorm,
      property,
      value: Math.round(value * 10000) / 10000,
      easing,
    });
    if (entries.length >= MAX_KEYFRAMES_PER_PREFAB) break;
  }
  entries.sort((a, b) => a.time - b.time);
  return entries;
}

function sanitizePrefab(raw: unknown): KeyframePrefab | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && SAFE_ID_RE.test(obj.id) ? obj.id : null;
  const name = sanitizeName(obj.name);
  const rawDur = Number(obj.sourceDuration);
  const sourceDuration = Number.isFinite(rawDur) && rawDur > 0.05 ? Math.round(rawDur * 1000) / 1000 : 1;
  const keyframes = sanitizeEntries(obj.keyframes, sourceDuration);
  if (!id || !name || keyframes.length === 0) return null;
  const properties = Array.from(new Set(keyframes.map((k) => k.property)));
  const createdAt =
    typeof obj.createdAt === 'string' && obj.createdAt.trim()
      ? obj.createdAt.trim()
      : new Date().toISOString();
  return {
    id,
    name,
    sourceDuration,
    properties,
    keyframes,
    createdAt,
  };
}

function readPrefabsFromDisk(): KeyframePrefab[] {
  try {
    if (!fs.existsSync(PREFABS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(PREFABS_FILE, 'utf8')) as unknown;
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { prefabs?: unknown[] }).prefabs)
        ? (parsed as { prefabs: unknown[] }).prefabs
        : [];
    const out: KeyframePrefab[] = [];
    for (const item of rawList) {
      const valid = sanitizePrefab(item);
      if (valid) out.push(valid);
    }
    return out.slice(0, MAX_PREFABS);
  } catch {
    return [];
  }
}

function writePrefabsToDisk(prefabs: KeyframePrefab[]): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${PREFABS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify({ prefabs }, null, 2), 'utf8');
  fs.renameSync(tmpFile, PREFABS_FILE);
}

export function registerKeyframePrefabRoutes(app: Express): void {
  app.get('/api/keyframe-prefabs', (_req: Request, res: Response) => {
    try {
      res.json({ prefabs: readPrefabsFromDisk() });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Keyframe-Prefabs konnten nicht geladen werden.',
      });
    }
  });

  app.post('/api/keyframe-prefabs', (req: Request, res: Response) => {
    const name = sanitizeName(req.body?.name);
    if (!name) {
      res.status(400).json({ error: 'Bitte gib einen Namen für das Prefab ein.' });
      return;
    }

    const rawDur = Number(req.body?.sourceDuration);
    const sourceDuration =
      Number.isFinite(rawDur) && rawDur > 0.05 ? Math.round(rawDur * 1000) / 1000 : 1;
    const keyframes = sanitizeEntries(req.body?.keyframes, sourceDuration);
    if (keyframes.length === 0) {
      res.status(400).json({ error: 'Keine gültigen Keyframes zum Speichern vorhanden.' });
      return;
    }

    const prefabs = readPrefabsFromDisk();
    if (prefabs.length >= MAX_PREFABS) {
      res.status(400).json({ error: `Maximal ${MAX_PREFABS} Keyframe-Prefabs erlaubt.` });
      return;
    }

    const prefab: KeyframePrefab = {
      id: `kfp_${crypto.randomBytes(6).toString('hex')}`,
      name,
      sourceDuration,
      properties: Array.from(new Set(keyframes.map((k) => k.property))),
      keyframes,
      createdAt: new Date().toISOString(),
    };

    const next = [prefab, ...prefabs];
    try {
      writePrefabsToDisk(next);
      res.status(201).json({ prefab });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Keyframe-Prefab konnte nicht gespeichert werden.',
      });
    }
  });

  app.patch('/api/keyframe-prefabs/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!SAFE_ID_RE.test(id)) {
      res.status(400).json({ error: 'Ungültige Prefab-ID.' });
      return;
    }
    const name = sanitizeName(req.body?.name);
    if (!name) {
      res.status(400).json({ error: 'Bitte gib einen gültigen Namen ein.' });
      return;
    }

    const prefabs = readPrefabsFromDisk();
    const idx = prefabs.findIndex((p) => p.id === id);
    if (idx < 0) {
      res.status(404).json({ error: 'Keyframe-Prefab nicht gefunden.' });
      return;
    }

    const updated: KeyframePrefab = { ...prefabs[idx], name };
    prefabs[idx] = updated;
    try {
      writePrefabsToDisk(prefabs);
      res.json({ prefab: updated });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Keyframe-Prefab konnte nicht aktualisiert werden.',
      });
    }
  });

  app.delete('/api/keyframe-prefabs/:id', (req: Request, res: Response) => {
    const { id } = req.params;
    if (!SAFE_ID_RE.test(id)) {
      res.status(400).json({ error: 'Ungültige Prefab-ID.' });
      return;
    }
    const prefabs = readPrefabsFromDisk();
    const next = prefabs.filter((p) => p.id !== id);
    if (next.length === prefabs.length) {
      res.status(404).json({ error: 'Keyframe-Prefab nicht gefunden.' });
      return;
    }
    try {
      writePrefabsToDisk(next);
      res.json({ ok: true, id });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Keyframe-Prefab konnte nicht gelöscht werden.',
      });
    }
  });
}
