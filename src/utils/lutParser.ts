export interface ParsedCubeLut {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  data: Float32Array; // size * size * size * 3 (R fastest, then G, then B)
}

const lutCache = new Map<string, ParsedCubeLut>();
const lutPending = new Map<string, Promise<ParsedCubeLut | null>>();

export function parseCubeLut(raw: string): ParsedCubeLut | null {
  const lines = raw.split(/\r?\n/);
  let title = 'Custom LUT';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      const m = line.match(/TITLE\s+"?([^"]*)"?/i);
      if (m && m[1]) title = m[1].trim();
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      const n = parseInt(line.split(/\s+/)[1] || '', 10);
      if (Number.isFinite(n) && n >= 2 && n <= 128) size = n;
      continue;
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }
    if (/^[A-Z_]+/.test(line)) continue;
    const nums = line.split(/\s+/);
    if (nums.length >= 3) {
      const r = Number(nums[0]);
      const g = Number(nums[1]);
      const b = Number(nums[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (size < 2 || values.length < size * size * size * 3) return null;
  return {
    title,
    size,
    domainMin,
    domainMax,
    data: Float32Array.from(values.slice(0, size * size * size * 3)),
  };
}

export function getCachedLut(serverFile: string): ParsedCubeLut | null {
  return lutCache.get(serverFile) ?? null;
}

export async function ensureLutLoaded(serverFile: string): Promise<ParsedCubeLut | null> {
  if (!serverFile) return null;
  const cached = lutCache.get(serverFile);
  if (cached) return cached;
  const inflight = lutPending.get(serverFile);
  if (inflight) return inflight;

  const p = fetch(`/api/luts/${encodeURIComponent(serverFile)}`)
    .then((r) => (r.ok ? r.text() : null))
    .then((txt) => {
      if (!txt) return null;
      const parsed = parseCubeLut(txt);
      if (parsed) lutCache.set(serverFile, parsed);
      return parsed;
    })
    .catch(() => null)
    .finally(() => {
      lutPending.delete(serverFile);
    });
  lutPending.set(serverFile, p);
  return p;
}

export function sampleCubeLut(
  lut: ParsedCubeLut,
  rIn: number,
  gIn: number,
  bIn: number
): [number, number, number] {
  const s = lut.size;
  const d = lut.data;
  const [minR, minG, minB] = lut.domainMin;
  const [maxR, maxG, maxB] = lut.domainMax;
  const nr = Math.max(0, Math.min(1, (rIn - minR) / Math.max(1e-6, maxR - minR)));
  const ng = Math.max(0, Math.min(1, (gIn - minG) / Math.max(1e-6, maxG - minG)));
  const nb = Math.max(0, Math.min(1, (bIn - minB) / Math.max(1e-6, maxB - minB)));

  const rx = nr * (s - 1);
  const gx = ng * (s - 1);
  const bx = nb * (s - 1);

  const r0 = Math.floor(rx);
  const g0 = Math.floor(gx);
  const b0 = Math.floor(bx);
  const r1 = Math.min(s - 1, r0 + 1);
  const g1 = Math.min(s - 1, g0 + 1);
  const b1 = Math.min(s - 1, b0 + 1);
  const fr = rx - r0;
  const fg = gx - g0;
  const fb = bx - b0;

  const idx = (ri: number, gi: number, bi: number) => ((bi * s + gi) * s + ri) * 3;
  const i000 = idx(r0, g0, b0);
  const i100 = idx(r1, g0, b0);
  const i010 = idx(r0, g1, b0);
  const i110 = idx(r1, g1, b0);
  const i001 = idx(r0, g0, b1);
  const i101 = idx(r1, g0, b1);
  const i011 = idx(r0, g1, b1);
  const i111 = idx(r1, g1, b1);

  const interp = (ch: number) => {
    const c00 = d[i000 + ch] + (d[i100 + ch] - d[i000 + ch]) * fr;
    const c10 = d[i010 + ch] + (d[i110 + ch] - d[i010 + ch]) * fr;
    const c01 = d[i001 + ch] + (d[i101 + ch] - d[i001 + ch]) * fr;
    const c11 = d[i011 + ch] + (d[i111 + ch] - d[i011 + ch]) * fr;
    const c0 = c00 + (c10 - c00) * fg;
    const c1 = c01 + (c11 - c01) * fg;
    return c0 + (c1 - c0) * fb;
  };

  return [
    Math.max(0, Math.min(1, interp(0))),
    Math.max(0, Math.min(1, interp(1))),
    Math.max(0, Math.min(1, interp(2))),
  ];
}

export function applyLutToImageData(
  img: ImageData,
  lut: ParsedCubeLut,
  intensity: number
): void {
  const k = Math.max(0, Math.min(1, intensity));
  if (k <= 0.005) return;
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const [lr, lg, lb] = sampleCubeLut(lut, r, g, b);
    data[i] = Math.round((r + (lr - r) * k) * 255);
    data[i + 1] = Math.round((g + (lg - g) * k) * 255);
    data[i + 2] = Math.round((b + (lb - b) * k) * 255);
  }
}
