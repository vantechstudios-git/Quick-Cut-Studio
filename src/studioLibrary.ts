import type {
  ChromaKeySettings,
  CropZoomRect,
  CropZoomSettings,
  CustomEffectDef,
  CustomTransitionDef,
  EffectLayer,
  EffectLayerType,
  ProColorGrade,
  TimelineMarkerColor,
} from './types';

export const DEFAULT_CHROMA_KEY: ChromaKeySettings = {
  enabled: false,
  mode: 'green',
  colorHex: '#00c853',
  similarity: 0.34,
  smoothness: 0.14,
  spillSuppression: 0.55,
  edgeFeather: 0.06,
  invertMask: false,
  showMask: false,
};

export const CHROMA_PRESET_COLORS: Record<'green' | 'blue' | 'black', string> = {
  green: '#00c853',
  blue: '#1e5bff',
  black: '#000000',
};

export const DEFAULT_PRO_GRADE: ProColorGrade = {
  enabled: false,
  exposure: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  vibrance: 0,
  lift: { r: 0, g: 0, b: 0, master: 0 },
  gamma: { r: 0, g: 0, b: 0, master: 0 },
  gain: { r: 0, g: 0, b: 0, master: 0 },
  curveBlack: 0,
  curveMid: 0.5,
  curveWhite: 1,
};

export const DEFAULT_CROP_ZOOM: CropZoomSettings = {
  enabled: false,
  cropLeft: 0,
  cropRight: 0,
  cropTop: 0,
  cropBottom: 0,
  cropSoftness: 0,
  cornerRadius: 0,
  dynamicZoomEnabled: false,
  dynamicZoomEasing: 'ease-in-out',
  startBox: { x: 0.06, y: 0.06, w: 0.88, h: 0.88 } as CropZoomRect,
  endBox: { x: 0.16, y: 0.16, w: 0.68, h: 0.68 } as CropZoomRect,
};

export interface MarkerColorSpec {
  id: TimelineMarkerColor;
  label: string;
  hex: string;
}

export const MARKER_COLORS: MarkerColorSpec[] = [
  { id: 'rose', label: 'Rot', hex: '#f43f5e' },
  { id: 'amber', label: 'Gelb', hex: '#f59e0b' },
  { id: 'orange', label: 'Orange', hex: '#f97316' },
  { id: 'emerald', label: 'Grün', hex: '#10b981' },
  { id: 'lime', label: 'Limette', hex: '#84cc16' },
  { id: 'cyan', label: 'Cyan', hex: '#06b6d4' },
  { id: 'sky', label: 'Blau', hex: '#0ea5e9' },
  { id: 'violet', label: 'Violett', hex: '#8b5cf6' },
  { id: 'pink', label: 'Pink', hex: '#ec4899' },
  { id: 'zinc', label: 'Silber', hex: '#a1a1aa' },
];

export const getMarkerHex = (color: TimelineMarkerColor): string =>
  MARKER_COLORS.find((m) => m.id === color)?.hex ?? '#f43f5e';

export interface EffectLayerCatalogItem {
  type: EffectLayerType;
  label: string;
  desc: string;
  defaultColor?: string;
  defaultIntensity: number;
  defaultSpeed?: number;
}

export const EFFECT_LAYER_CATALOG: EffectLayerCatalogItem[] = [
  { type: 'glow', label: 'Glow / Schein', desc: 'Weiches Kino-Leuchten', defaultColor: '#ffffff', defaultIntensity: 0.45 },
  { type: 'chromatic', label: 'Chromatic Split', desc: 'RGB-Farbsäume an Kanten', defaultIntensity: 0.4 },
  { type: 'glitch', label: 'Glitch-Störung', desc: 'Digitale Zeilenverschiebung', defaultIntensity: 0.45, defaultSpeed: 1.5 },
  { type: 'vignette', label: 'Vignette', desc: 'Abgedunkelte Bildecken', defaultColor: '#000000', defaultIntensity: 0.55 },
  { type: 'blur', label: 'Tiefen-Unschärfe', desc: 'Weicher Gauß-Fokus', defaultIntensity: 0.25 },
  { type: 'sharpen', label: 'Mikro-Schärfe', desc: 'Knackige Detailkanten', defaultIntensity: 0.5 },
  { type: 'hue-shift', label: 'Farbton-Drift', desc: 'Dynamische Farbrotation', defaultIntensity: 0.35, defaultSpeed: 1.0 },
  { type: 'shake', label: 'Kamera-Shake', desc: 'Energiegeladene Bewegung', defaultIntensity: 0.35, defaultSpeed: 2.0 },
  { type: 'pulse', label: 'Beat-Puls', desc: 'Rhythmisches Zoom-Pumpen', defaultIntensity: 0.35, defaultSpeed: 1.6 },
  { type: 'zoom', label: 'Slow Zoom', desc: 'Konstanter Ken-Burns-Sog', defaultIntensity: 0.3 },
  { type: 'flash', label: 'Lichtblitz', desc: 'Kurzer Weiß-Flash / Peak', defaultColor: '#ffffff', defaultIntensity: 0.55 },
  { type: 'grain', label: 'Filmkorn', desc: 'Analoges 35mm-Korn', defaultIntensity: 0.35 },
  { type: 'tint', label: 'Farb-Overlay', desc: 'Atmosphärischer Farbstich', defaultColor: '#f43f5e', defaultIntensity: 0.28 },
  { type: 'pixelate', label: 'Pixel-Mosaik', desc: 'Stilisierte Rasterung', defaultIntensity: 0.4 },
  { type: 'posterize', label: 'Posterize / Anime', desc: 'Reduzierte Farbstufen', defaultIntensity: 0.45 },
  { type: 'scanlines', label: 'CRT-Scanlines', desc: 'Retro-Monitor-Linien', defaultIntensity: 0.4 },
  { type: 'contrast-pop', label: 'Contrast Pop', desc: 'Satter Punch-Kontrast', defaultIntensity: 0.5 },
  { type: 'mirror-h', label: 'Spiegelung H', desc: 'Horizontale Spiegel-Kopie', defaultIntensity: 1.0 },
];

function mkLayer(
  id: string,
  type: EffectLayerType,
  intensity: number,
  opts?: Partial<Pick<EffectLayer, 'color' | 'speed' | 'keyframes'>>
): EffectLayer {
  const meta = EFFECT_LAYER_CATALOG.find((c) => c.type === type)!;
  return {
    id,
    type,
    label: meta.label,
    enabled: true,
    intensity,
    color: opts?.color ?? meta.defaultColor,
    speed: opts?.speed ?? meta.defaultSpeed ?? 1,
    keyframes: opts?.keyframes ?? [],
  };
}

export const BUILTIN_EFFECTS: CustomEffectDef[] = [
  {
    id: 'fx_cinema_halation',
    name: 'Kino Halation',
    category: 'Kino',
    description: 'Warmes Licht-Leuchten mit sanfter Vignette & feinem 35mm-Korn.',
    accentHex: '#f59e0b',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'glow', 0.48, { color: '#ffae63' }),
      mkLayer('l2', 'vignette', 0.42),
      mkLayer('l3', 'grain', 0.28),
      mkLayer('l4', 'contrast-pop', 0.25),
    ],
    createdAt: 1,
  },
  {
    id: 'fx_anime_impact',
    name: 'Anime Impact Frame',
    category: 'Dynamik',
    description: 'Harter Kontrast-Pop, kurzer Kamera-Shake & RGB-Split zum Hit.',
    accentHex: '#f43f5e',
    isBuiltIn: true,
    animation: 'pop-bounce',
    layers: [
      mkLayer('l1', 'contrast-pop', 0.65, {
        keyframes: [
          { id: 'k1', timePct: 0, value: 0.9, easing: 'ease-out' },
          { id: 'k2', timePct: 28, value: 0.2, easing: 'ease-in-out' },
          { id: 'k3', timePct: 100, value: 0.1, easing: 'linear' },
        ],
      }),
      mkLayer('l2', 'shake', 0.55, {
        speed: 2.8,
        keyframes: [
          { id: 'k1', timePct: 0, value: 1, easing: 'ease-out' },
          { id: 'k2', timePct: 35, value: 0, easing: 'ease-out' },
        ],
      }),
      mkLayer('l3', 'chromatic', 0.55, {
        keyframes: [
          { id: 'k1', timePct: 0, value: 1, easing: 'ease-out' },
          { id: 'k2', timePct: 40, value: 0.15, easing: 'ease-in-out' },
        ],
      }),
      mkLayer('l4', 'flash', 0.42, {
        color: '#ffffff',
        keyframes: [
          { id: 'k1', timePct: 0, value: 1, easing: 'ease-out' },
          { id: 'k2', timePct: 16, value: 0, easing: 'ease-out' },
        ],
      }),
    ],
    createdAt: 2,
  },
  {
    id: 'fx_cyber_glitch',
    name: 'Cyberpunk Glitch',
    category: 'Glitch',
    description: 'Zitternde Scan-Störung mit cyan/magenta Chromatic-Aberration.',
    accentHex: '#06b6d4',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'glitch', 0.62, { speed: 2.2 }),
      mkLayer('l2', 'chromatic', 0.65),
      mkLayer('l3', 'scanlines', 0.48),
      mkLayer('l4', 'tint', 0.16, { color: '#06b6d4' }),
    ],
    createdAt: 3,
  },
  {
    id: 'fx_dream_glow',
    name: 'Dreamy Soft Glow',
    category: 'Glow',
    description: 'Verträumter Nebel-Schein mit pastelliger Wärme.',
    accentHex: '#ec4899',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'glow', 0.72, { color: '#ffd6eb' }),
      mkLayer('l2', 'blur', 0.22),
      mkLayer('l3', 'tint', 0.18, { color: '#f472b6' }),
    ],
    createdAt: 4,
  },
  {
    id: 'fx_vhs_retro',
    name: 'VHS 1998 Tape',
    category: 'Retro',
    description: 'Röhren-Scanlines, starkes Korn & analoger Farbversatz.',
    accentHex: '#a855f7',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'scanlines', 0.62),
      mkLayer('l2', 'chromatic', 0.48),
      mkLayer('l3', 'grain', 0.56),
      mkLayer('l4', 'vignette', 0.52),
      mkLayer('l5', 'tint', 0.14, { color: '#8b5cf6' }),
    ],
    createdAt: 5,
  },
  {
    id: 'fx_beat_pump',
    name: 'Beat-Drop Pump',
    category: 'Dynamik',
    description: 'Rhythmisches Zoom-Pumpen mit leichtem Flash auf dem Takt.',
    accentHex: '#10b981',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'pulse', 0.55, { speed: 2.0 }),
      mkLayer('l2', 'glow', 0.35, { color: '#6ee7b7' }),
      mkLayer('l3', 'contrast-pop', 0.32),
    ],
    createdAt: 6,
  },
  {
    id: 'fx_noir_spotlight',
    name: 'Noir Spotlight',
    category: 'Kino',
    description: 'Dramatische Tiefenvignette mit harter Zeichnung & Korn.',
    accentHex: '#94a3b8',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'vignette', 0.85),
      mkLayer('l2', 'contrast-pop', 0.68),
      mkLayer('l3', 'grain', 0.44),
    ],
    createdAt: 7,
  },
  {
    id: 'fx_neon_pulse',
    name: 'Neon Overdrive',
    category: 'Glow',
    description: 'Farbton-Rotation mit hellem Cyan-Glow für Edits & Music.',
    accentHex: '#22d3ee',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'hue-shift', 0.45, { speed: 1.4 }),
      mkLayer('l2', 'glow', 0.58, { color: '#22d3ee' }),
      mkLayer('l3', 'chromatic', 0.32),
    ],
    createdAt: 8,
  },
  {
    id: 'fx_action_cam',
    name: 'Action Handheld',
    category: 'Dynamik',
    description: 'Lebendige Kamerabewegung & knackige Schärfe.',
    accentHex: '#f97316',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'shake', 0.3, { speed: 1.4 }),
      mkLayer('l2', 'sharpen', 0.58),
      mkLayer('l3', 'contrast-pop', 0.25),
    ],
    createdAt: 9,
  },
  {
    id: 'fx_pixel_arcade',
    name: 'Pixel Arcade',
    category: 'Retro',
    description: '16-Bit Pixel-Look mit CRT-Zeilen & reduzierten Farben.',
    accentHex: '#84cc16',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'pixelate', 0.52),
      mkLayer('l2', 'posterize', 0.55),
      mkLayer('l3', 'scanlines', 0.38),
    ],
    createdAt: 10,
  },
  {
    id: 'fx_cel_anime',
    name: 'Cel Shading Pop',
    category: 'Farbe',
    description: 'Reduzierte Tonwerte & harte Kanten im Anime-Stil.',
    accentHex: '#e11d48',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'posterize', 0.4),
      mkLayer('l2', 'sharpen', 0.72),
      mkLayer('l3', 'contrast-pop', 0.44),
    ],
    createdAt: 11,
  },
  {
    id: 'fx_slow_zoom_drama',
    name: 'Drama Slow-Zoom',
    category: 'Kino',
    description: 'Spannungsgeladener langsamer Zoom mit subtiler Vignette.',
    accentHex: '#6366f1',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'zoom', 0.45, {
        keyframes: [
          { id: 'k1', timePct: 0, value: 0, easing: 'ease-in-out' },
          { id: 'k2', timePct: 100, value: 1, easing: 'ease-in-out' },
        ],
      }),
      mkLayer('l2', 'vignette', 0.48),
    ],
    createdAt: 12,
  },
  {
    id: 'fx_flash_intro',
    name: 'Weißer Flash-Drop',
    category: 'Glow',
    description: 'Knalliger Einstieg mit abklingendem Blitz & Glow.',
    accentHex: '#f8fafc',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'flash', 0.85, {
        color: '#ffffff',
        keyframes: [
          { id: 'k1', timePct: 0, value: 1, easing: 'ease-out' },
          { id: 'k2', timePct: 24, value: 0, easing: 'ease-out' },
        ],
      }),
      mkLayer('l2', 'glow', 0.45, {
        keyframes: [
          { id: 'k1', timePct: 0, value: 1, easing: 'ease-out' },
          { id: 'k2', timePct: 50, value: 0, easing: 'ease-in-out' },
        ],
      }),
    ],
    createdAt: 13,
  },
  {
    id: 'fx_cold_thriller',
    name: 'Kalter Thriller',
    category: 'Farbe',
    description: 'Eisblaue Schatten mit Kontrast-Anhebung.',
    accentHex: '#38bdf8',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'tint', 0.28, { color: '#0284c7' }),
      mkLayer('l2', 'contrast-pop', 0.48),
      mkLayer('l3', 'vignette', 0.56),
    ],
    createdAt: 14,
  },
  {
    id: 'fx_golden_hour',
    name: 'Goldene Stunde',
    category: 'Farbe',
    description: 'Sonniger Bernstein-Ton mit sanftem Glow.',
    accentHex: '#fbbf24',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'tint', 0.24, { color: '#f59e0b' }),
      mkLayer('l2', 'glow', 0.42, { color: '#fde68a' }),
    ],
    createdAt: 15,
  },
  {
    id: 'fx_chaos_tv',
    name: 'Signal-Verlust',
    category: 'Glitch',
    description: 'Starkes Rauschen, Pixel-Blöcke & Farbversatz.',
    accentHex: '#fb7185',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'glitch', 0.85, { speed: 3.0 }),
      mkLayer('l2', 'pixelate', 0.3),
      mkLayer('l3', 'grain', 0.7),
      mkLayer('l4', 'chromatic', 0.75),
    ],
    createdAt: 16,
  },
  {
    id: 'fx_mirror_edit',
    name: 'Spiegel-Symmetrie',
    category: 'Dynamik',
    description: 'Horizontale Spiegelung mit leichtem Glow.',
    accentHex: '#818cf8',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'mirror-h', 1.0),
      mkLayer('l2', 'glow', 0.25, { color: '#a5b4fc' }),
    ],
    createdAt: 17,
  },
  {
    id: 'fx_crisp_hdr',
    name: 'Crisp HDR-Look',
    category: 'Farbe',
    description: 'Maximal scharfe Konturen & satter Kontrast.',
    accentHex: '#2dd4bf',
    isBuiltIn: true,
    layers: [
      mkLayer('l1', 'sharpen', 0.75),
      mkLayer('l2', 'contrast-pop', 0.4),
    ],
    createdAt: 18,
  },
];

export const BUILTIN_TRANSITIONS: CustomTransitionDef[] = [
  {
    id: 'ct_whip_left',
    name: 'Whip Pan Links',
    category: 'Dynamik',
    description: 'Schneller Peitschenschwenk mit Bewegungsunschärfe.',
    accentHex: '#f43f5e',
    isBuiltIn: true,
    base: 'slide',
    direction: 'left',
    easing: 'ease-in-out',
    duration: 0.45,
    softness: 0.35,
    blur: 0.75,
    glow: 0.15,
    glowColor: '#ffffff',
    zoom: 0.18,
    rotate: 0,
    shake: 0.2,
    createdAt: 1,
  },
  {
    id: 'ct_whip_right',
    name: 'Whip Pan Rechts',
    category: 'Dynamik',
    description: 'Dynamischer Schwenk nach rechts mit Blur.',
    accentHex: '#f97316',
    isBuiltIn: true,
    base: 'slide',
    direction: 'right',
    easing: 'ease-in-out',
    duration: 0.45,
    softness: 0.35,
    blur: 0.75,
    glow: 0.15,
    glowColor: '#ffffff',
    zoom: 0.18,
    rotate: 0,
    shake: 0.2,
    createdAt: 2,
  },
  {
    id: 'ct_flash_glow',
    name: 'Accent Flash',
    category: 'Licht',
    description: 'Energiegeladene Lichtblende mit Farbsaum.',
    accentHex: '#fbbf24',
    isBuiltIn: true,
    base: 'flash',
    direction: 'center',
    easing: 'ease-out',
    duration: 0.55,
    softness: 0.5,
    blur: 0.3,
    glow: 0.85,
    glowColor: '#fff5d6',
    zoom: 0.25,
    rotate: 0,
    shake: 0,
    createdAt: 3,
  },
  {
    id: 'ct_zoom_punch',
    name: 'Zoom-Punch',
    category: 'Dynamik',
    description: 'Druckvoller Zoom direkt in den nächsten Clip.',
    accentHex: '#ec4899',
    isBuiltIn: true,
    base: 'zoom',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.5,
    softness: 0.4,
    blur: 0.45,
    glow: 0.25,
    glowColor: '#f43f5e',
    zoom: 0.85,
    rotate: 0,
    shake: 0.28,
    createdAt: 4,
  },
  {
    id: 'ct_spin_blur',
    name: 'Spin Blur 360',
    category: 'Dynamik',
    description: 'Rotierender Übergang mit weicher Unschärfe.',
    accentHex: '#8b5cf6',
    isBuiltIn: true,
    base: 'spin',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.6,
    softness: 0.45,
    blur: 0.55,
    glow: 0.2,
    glowColor: '#a78bfa',
    zoom: 0.45,
    rotate: 0.75,
    shake: 0,
    createdAt: 5,
  },
  {
    id: 'ct_cyber_glitch',
    name: 'Glitch Tear',
    category: 'Glitch',
    description: 'Digitaler Bildabriss mit Shake & Neon-Glow.',
    accentHex: '#06b6d4',
    isBuiltIn: true,
    base: 'glitch',
    direction: 'left',
    easing: 'linear',
    duration: 0.4,
    softness: 0.2,
    blur: 0.2,
    glow: 0.55,
    glowColor: '#22d3ee',
    zoom: 0.15,
    rotate: 0,
    shake: 0.7,
    createdAt: 6,
  },
  {
    id: 'ct_dream_dissolve',
    name: 'Dream Blur-Fade',
    category: 'Sanft',
    description: 'Butterweiche Überblendung über Gauß-Unschärfe.',
    accentHex: '#a5b4fc',
    isBuiltIn: true,
    base: 'blur',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.9,
    softness: 0.75,
    blur: 0.85,
    glow: 0.3,
    glowColor: '#e0e7ff',
    zoom: 0.08,
    rotate: 0,
    shake: 0,
    createdAt: 7,
  },
  {
    id: 'ct_cinema_iris',
    name: 'Anime Iris',
    category: 'Kino',
    description: 'Kreisblende mit leuchtender Randkante.',
    accentHex: '#e11d48',
    isBuiltIn: true,
    base: 'iris',
    direction: 'center',
    easing: 'ease-out',
    duration: 0.7,
    softness: 0.4,
    blur: 0.15,
    glow: 0.45,
    glowColor: '#f43f5e',
    zoom: 0.2,
    rotate: 0,
    shake: 0,
    createdAt: 8,
  },
  {
    id: 'ct_curtain_split',
    name: 'Vorhang-Split',
    category: 'Kino',
    description: 'Teilt das Bild symmetrisch aus der Mitte.',
    accentHex: '#10b981',
    isBuiltIn: true,
    base: 'split',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.65,
    softness: 0.28,
    blur: 0.15,
    glow: 0.25,
    glowColor: '#34d399',
    zoom: 0.12,
    rotate: 0,
    shake: 0,
    createdAt: 9,
  },
  {
    id: 'ct_swirl_portal',
    name: 'Swirl Portal',
    category: 'Kino',
    description: 'Sog-Effekt mit Drehung & Lichtschein.',
    accentHex: '#38bdf8',
    isBuiltIn: true,
    base: 'swirl',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.75,
    softness: 0.6,
    blur: 0.5,
    glow: 0.55,
    glowColor: '#38bdf8',
    zoom: 0.6,
    rotate: 0.9,
    shake: 0.12,
    createdAt: 10,
  },
  {
    id: 'ct_soft_wipe_right',
    name: 'Weicher Wisch R',
    category: 'Sanft',
    description: 'Sanft auslaufender Horizontal-Wipe.',
    accentHex: '#2dd4bf',
    isBuiltIn: true,
    base: 'wipe',
    direction: 'right',
    easing: 'ease-in-out',
    duration: 0.7,
    softness: 0.85,
    blur: 0.12,
    glow: 0.2,
    glowColor: '#5eead4',
    zoom: 0,
    rotate: 0,
    shake: 0,
    createdAt: 11,
  },
  {
    id: 'ct_crimson_slice',
    name: 'Crimson Flash Cut',
    category: 'Licht',
    description: 'Schneller roter Lichtschnitt für AMV/Edits.',
    accentHex: '#f43f5e',
    isBuiltIn: true,
    base: 'flash',
    direction: 'left',
    easing: 'ease-out',
    duration: 0.35,
    softness: 0.35,
    blur: 0.25,
    glow: 0.9,
    glowColor: '#f43f5e',
    zoom: 0.38,
    rotate: 0,
    shake: 0.4,
    createdAt: 12,
  },
  {
    id: 'ct_vertical_drop',
    name: 'Drop Slam',
    category: 'Dynamik',
    description: 'Kraftvoller Fall von oben mit Erschütterung.',
    accentHex: '#f59e0b',
    isBuiltIn: true,
    base: 'slide',
    direction: 'down',
    easing: 'ease-out',
    duration: 0.45,
    softness: 0.2,
    blur: 0.55,
    glow: 0.1,
    glowColor: '#f59e0b',
    zoom: 0.1,
    rotate: 0,
    shake: 0.5,
    createdAt: 13,
  },
  {
    id: 'ct_silk_fade',
    name: 'Seiden-Blende',
    category: 'Sanft',
    description: 'Klassisch ruhige Kino-Überblendung.',
    accentHex: '#94a3b8',
    isBuiltIn: true,
    base: 'fade',
    direction: 'center',
    easing: 'ease-in-out',
    duration: 0.85,
    softness: 0.7,
    blur: 0.1,
    glow: 0,
    glowColor: '#ffffff',
    zoom: 0,
    rotate: 0,
    shake: 0,
    createdAt: 14,
  },
];

const EFFECTS_STORAGE_KEY = 'quickcut.customEffects.v1';
const TRANSITIONS_STORAGE_KEY = 'quickcut.customTransitions.v1';

export function loadUserEffects(): CustomEffectDef[] {
  try {
    const raw = window.localStorage.getItem(EFFECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserEffects(items: CustomEffectDef[]): void {
  try {
    window.localStorage.setItem(EFFECTS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}

export function loadUserTransitions(): CustomTransitionDef[] {
  try {
    const raw = window.localStorage.getItem(TRANSITIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserTransitions(items: CustomTransitionDef[]): void {
  try {
    window.localStorage.setItem(TRANSITIONS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
}
