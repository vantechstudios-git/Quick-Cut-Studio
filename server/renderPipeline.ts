import fs from 'fs';
import path from 'path';
import type {
  AudioClip,
  AudioFxSettings,
  EncoderAvailability,
  ExportSettings,
  FitMode,
  PopupItem,
  ProjectState,
  SubtitleSettings,
  VideoClip,
  VolumeKeyframe,
} from '../src/types';
import {
  atempoChain,
  LUTS_DIR,
  mapXfadeTransition,
  MEDIA_DIR,
  resolveAudioEncoderArgs,
  resolveInside,
  resolveMediaFilePath,
  resolveVideoEncoderArgs,
  TEMP_DIR,
} from './ffmpegUtils';

export interface ExportDimensions {
  width: number;
  height: number;
}

function clampEvenDimension(value: number | undefined, fallback: number): number {
  const num = Number.isFinite(value) && (value as number) > 0 ? (value as number) : fallback;
  const clamped = Math.max(160, Math.min(7680, Math.round(num)));
  return clamped % 2 === 0 ? clamped : clamped + 1;
}

export function getExportDimensions(
  aspectRatio: ProjectState['aspectRatio'],
  resolution: ExportSettings['resolution'],
  customWidth?: number,
  customHeight?: number
): ExportDimensions {
  if (resolution === 'custom') {
    const def = aspectRatio === '9:16'
      ? { w: 1080, h: 1920 }
      : aspectRatio === '1:1'
        ? { w: 1080, h: 1080 }
        : aspectRatio === '4:5'
          ? { w: 1080, h: 1350 }
          : aspectRatio === '21:9'
            ? { w: 2560, h: 1080 }
            : { w: 1920, h: 1080 };
    return {
      width: clampEvenDimension(customWidth, def.w),
      height: clampEvenDimension(customHeight, def.h),
    };
  }

  const shortSideMap: Record<Exclude<ExportSettings['resolution'], 'custom'>, number> = {
    '480p': 480,
    '720p': 720,
    '1080p': 1080,
    '1440p': 1440,
    '2160p': 2160,
    '4320p': 4320,
  };
  const base = shortSideMap[resolution] ?? 1080;

  let w = 1920;
  let h = 1080;
  switch (aspectRatio) {
    case '9:16':
      w = base;
      h = Math.round((base * 16) / 9);
      break;
    case '1:1':
      w = base;
      h = base;
      break;
    case '4:5':
      w = base;
      h = Math.round((base * 5) / 4);
      break;
    case '21:9':
      h = base;
      w = Math.round((base * 21) / 9);
      break;
    case '16:9':
    default:
      h = base;
      w = Math.round((base * 16) / 9);
      break;
  }

  // Ensure even dimensions for yuv420p
  return {
    width: w % 2 === 0 ? w : w + 1,
    height: h % 2 === 0 ? h : h + 1,
  };
}

function formatAssTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function escapeAssText(text: string): string {
  return String(text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

function buildAssFileContent(
  width: number,
  height: number,
  subtitles: SubtitleSettings,
  popups: PopupItem[]
): string {
  const scaleFactor = height / 540;
  const subFontSize = Math.max(14, Math.round((subtitles.fontSize || 24) * scaleFactor));
  const subMarginV = Math.round(height * 0.06);

  // ASS colors use &HAABBGGRR
  let subStyleLine = `Style: SubDefault,Manrope,${subFontSize},&H00FFFFFF,&H000000FF,&H0009090B,&H80000000,1,0,0,0,100,100,0,0,1,2.5,1,2,32,32,${subMarginV},1`;
  if (subtitles.style === 'box') {
    subStyleLine = `Style: SubDefault,Manrope,${subFontSize},&H00FFFFFF,&H000000FF,&H2009090B,&H2009090B,1,0,0,0,100,100,0,0,3,8,0,2,32,32,${subMarginV},1`;
  } else if (subtitles.style === 'minimal') {
    subStyleLine = `Style: SubDefault,Manrope,${subFontSize},&H00F4F4F5,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1.2,0.5,2,32,32,${subMarginV},1`;
  }

  const popupThemeStyles: Record<string, { primary: string; back: string; outline: string }> = {
    inverted: { primary: '&H000B0909', back: '&H00F5F4F4', outline: '&H00F5F4F4' },
    'dark-box': { primary: '&H00F5F4F4', back: '&H14120F0F', outline: '&H14120F0F' },
    'glass-dark': { primary: '&H00F8F4F4', back: '&H521C1212', outline: '&H33FFFFFF' },
    'clean-white': { primary: '&H00271811', back: '&H00FFFFFF', outline: '&H00FFFFFF' },
    'accent-red': { primary: '&H00FFFFFF', back: '&H00481DE1', outline: '&H00481DE1' },
    'neon-cyan': { primary: '&H00FFFEEC', back: '&H1A241808', outline: '&H00EED322' },
    sunset: { primary: '&H00F2F1FF', back: '&H141C102A', outline: '&H003C92FB' },
    emerald: { primary: '&H00F5FDEC', back: '&H141A2009', outline: '&H0099D334' },
    gold: { primary: '&H00C7F3FE', back: '&H100A141A', outline: '&H0024BFFB' },
  };

  const styles: string[] = [subStyleLine];
  for (const [key, col] of Object.entries(popupThemeStyles)) {
    styles.push(
      `Style: Pop_${key},Manrope,${Math.round(22 * scaleFactor)},${col.primary},&H000000FF,${col.outline},${col.back},1,0,0,0,100,100,0,0,3,${Math.round(10 * scaleFactor)},0,5,20,20,20,1`
    );
  }

  const events: string[] = [];

  if (subtitles.enabled && Array.isArray(subtitles.items)) {
    for (const item of subtitles.items) {
      if (!item.text?.trim() || item.end <= item.start) continue;
      events.push(
        `Dialogue: 1,${formatAssTime(item.start)},${formatAssTime(item.end)},SubDefault,,0,0,0,,${escapeAssText(item.text)}`
      );
    }
  }

  if (Array.isArray(popups)) {
    for (const p of popups) {
      if (!p.text?.trim() || p.end <= p.start) continue;
      const x = Math.round((Math.max(-100, Math.min(200, p.xPct)) / 100) * width);
      const y = Math.round((Math.max(-100, Math.min(200, p.yPct)) / 100) * height);
      const fsPx = Math.max(14, Math.round((p.fontSize || 24) * scaleFactor));
      const subFsPx = Math.max(11, Math.round(fsPx * 0.56));
      const fadeMs = Math.round(Math.min(5.0, Math.max(0, p.animDuration || 0.35)) * 1000);
      const styleName = popupThemeStyles[p.theme] ? `Pop_${p.theme}` : 'Pop_inverted';

      let tags = `\\pos(${x},${y})\\fs${fsPx}\\fad(${fadeMs},${fadeMs})`;
      if (p.animation === 'pop' || p.animation === 'bounce') {
        tags += `\\fscx70\\fscy70\\t(0,${Math.max(120, Math.round(fadeMs * 0.7))},\\fscx108\\fscy108)\\t(${Math.max(120, Math.round(fadeMs * 0.7))},${fadeMs},\\fscx100\\fscy100)`;
      } else if (p.animation === 'zoom-pulse') {
        tags += `\\fscx85\\fscy85\\t(0,${fadeMs},\\fscx100\\fscy100)`;
      } else if (p.animation === 'slide-up') {
        const startY = y + Math.round(32 * scaleFactor);
        tags = `\\move(${x},${startY},${x},${y},0,${fadeMs})\\fs${fsPx}\\fad(${fadeMs},${fadeMs})`;
      } else if (p.animation === 'slide-left') {
        const startX = x - Math.round(48 * scaleFactor);
        tags = `\\move(${startX},${y},${x},${y},0,${fadeMs})\\fs${fsPx}\\fad(${fadeMs},${fadeMs})`;
      } else if (p.animation === 'slide-right') {
        const startX = x + Math.round(48 * scaleFactor);
        tags = `\\move(${startX},${y},${x},${y},0,${fadeMs})\\fs${fsPx}\\fad(${fadeMs},${fadeMs})`;
      }

      const subLine = (p.subtitle ?? '').trim()
        ? `\\N{\\fs${subFsPx}}${escapeAssText(p.subtitle!)}`
        : '';

      if (p.shadow) {
        if (!p.shadow.enabled || (p.shadow.opacity ?? 0) <= 0.005) {
          tags += `\\shad0\\4a&HFF&`;
        } else {
          const refScale = Math.min(width, height) / 1080;
          const rawHex = (p.shadow.color || '#000000').replace('#', '').trim();
          const hexFull =
            rawHex.length === 3
              ? rawHex.split('').map((c) => c + c).join('')
              : rawHex.replace(/[^0-9a-fA-F]/g, '').padEnd(6, '0').slice(0, 6);
          const rH = hexFull.slice(0, 2).toUpperCase();
          const gH = hexFull.slice(2, 4).toUpperCase();
          const bH = hexFull.slice(4, 6).toUpperCase();
          const alphaHex = Math.max(0, Math.min(255, Math.round((1 - Math.max(0, Math.min(1, p.shadow.opacity ?? 0.65))) * 255)))
            .toString(16)
            .padStart(2, '0')
            .toUpperCase();
          const xSh = Math.round((p.shadow.offsetX ?? 0) * refScale);
          const ySh = Math.round((p.shadow.offsetY ?? 14) * refScale);
          const blurAss = Math.max(0, Math.min(40, Math.round((p.shadow.blur ?? 32) * refScale * 0.35)));
          tags += `\\xshad${xSh}\\yshad${ySh}\\4c&H${bH}${gH}${rH}&\\4a&H${alphaHex}&`;
          if (blurAss > 0) tags += `\\blur${blurAss}`;
        }
      }

      events.push(
        `Dialogue: 2,${formatAssTime(p.start)},${formatAssTime(p.end)},${styleName},,0,0,0,,{${tags}}${escapeAssText(p.text)}${subLine}`
      );
    }
  }

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
}

function buildVolumeExpr(baseVolume: number, kfs?: VolumeKeyframe[]): string {
  const safeBase = Math.max(0, Math.min(5, Number.isFinite(baseVolume) ? baseVolume : 1));
  if (!kfs || kfs.length === 0) return safeBase.toFixed(3);
  const sorted = [...kfs].sort((a, b) => a.time - b.time);
  const clampV = (v: number) => Math.max(0, Math.min(5, Number.isFinite(v) ? v : 1)).toFixed(3);
  if (sorted.length === 1) return clampV(sorted[0].volume);

  // Build nested if(lt(t, t1), expr0, ...) expression for FFmpeg volume eval=frame
  let expr = clampV(sorted[sorted.length - 1].volume);
  for (let i = sorted.length - 2; i >= 0; i--) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const span = Math.max(0.01, b.time - a.time);
    const vA = clampV(a.volume);
    const vB = clampV(b.volume);
    const segExpr =
      b.mode === 'cut'
        ? vA
        : `(${vA}+(${vB}-${vA})*(t-${a.time.toFixed(3)})/${span.toFixed(3)})`;
    expr = `if(lt(t,${b.time.toFixed(3)}),${segExpr},${expr})`;
  }
  return `if(lt(t,${sorted[0].time.toFixed(3)}),${clampV(sorted[0].volume)},${expr})`;
}

function getChromaKeyFilterSteps(clip: VideoClip): string[] {
  const ck = clip.chromaKey;
  if (!ck?.enabled) return [];
  const rawHex = (ck.mode === 'black' ? '000000' : ck.colorHex || '#00c853').replace(/[^0-9a-fA-F]/g, '');
  const hexClean =
    rawHex.length === 3
      ? rawHex
          .split('')
          .map((c) => c + c)
          .join('')
          .toLowerCase()
      : rawHex.length === 6
        ? rawHex.toLowerCase()
        : ck.mode === 'blue'
          ? '1e5bff'
          : '00c853';
  // Match WebGL2 shader scaling so dark foreground tones (e.g. navy) are not eaten by RGB distance
  const sim = Math.max(0.02, Math.min(0.85, (ck.similarity ?? 0.34) * 0.58)).toFixed(3);
  const rawBlend = (ck.smoothness ?? 0.14) + (ck.edgeFeather ?? 0) * 0.5;
  const blend = Math.max(0.0, Math.min(0.85, rawBlend * 0.55)).toFixed(3);
  const steps: string[] = ['format=rgba'];
  if (ck.mode === 'black') {
    steps.push(`colorkey=0x000000:${sim}:${blend}`);
  } else {
    steps.push(`colorkey=0x${hexClean}:${sim}:${blend}`);
    if ((ck.spillSuppression ?? 0) > 0.01) {
      const kr = parseInt(hexClean.slice(0, 2), 16);
      const kg = parseInt(hexClean.slice(2, 4), 16);
      const kb = parseInt(hexClean.slice(4, 6), 16);
      const despillType =
        ck.mode === 'blue' || (ck.mode === 'custom' && kb > kr && kb > kg)
          ? 'blue'
          : ck.mode === 'green' || (ck.mode === 'custom' && kg > kr && kg > kb)
            ? 'green'
            : null;
      if (despillType) {
        steps.push(`despill=type=${despillType}:mix=${Math.min(1, Math.max(0, ck.spillSuppression)).toFixed(2)}`);
      }
    }
  }
  if (ck.invertMask) {
    steps.push("lutrgb=a='negval'");
  }
  return steps;
}

function getColorFilterParts(clip: VideoClip): { pre: string[]; chroma: string[]; post: string[] } {
  const pre: string[] = [];
  const post: string[] = [];
  const brightness = Number.isFinite(clip.brightness) ? Math.max(-1.0, Math.min(1.0, clip.brightness)) : 0;
  const contrast = Number.isFinite(clip.contrast) ? Math.max(0.0, Math.min(5.0, clip.contrast)) : 1;
  const saturation = Number.isFinite(clip.saturation) ? Math.max(0, Math.min(5.0, clip.saturation)) : 1;
  const sharpness = Number.isFinite(clip.sharpness) ? Math.max(0, Math.min(5.0, clip.sharpness)) : 0;
  const vignette = Number.isFinite(clip.vignette) ? Math.max(0, Math.min(1.0, clip.vignette)) : 0;
  const blur = Number.isFinite(clip.blur) ? Math.max(0, Math.min(100, clip.blur ?? 0)) : 0;
  const hue = Number.isFinite(clip.hue) ? Math.max(-360, Math.min(360, clip.hue ?? 0)) : 0;
  const sepia = Number.isFinite(clip.sepia) ? Math.max(0, Math.min(1, clip.sepia ?? 0)) : 0;

  if (clip.flipH) pre.push('hflip');
  if (clip.flipV) pre.push('vflip');

  // Crop (DaVinci-style Zuschneiden)
  if (clip.cropZoom?.enabled) {
    const cz = clip.cropZoom;
    const cL = Math.max(0, Math.min(0.45, cz.cropLeft || 0));
    const cR = Math.max(0, Math.min(0.45, cz.cropRight || 0));
    const cT = Math.max(0, Math.min(0.45, cz.cropTop || 0));
    const cB = Math.max(0, Math.min(0.45, cz.cropBottom || 0));
    if (cL + cR + cT + cB > 0.005) {
      const keepW = Math.max(0.1, 1 - cL - cR);
      const keepH = Math.max(0.1, 1 - cT - cB);
      pre.push(
        `crop=iw*${keepW.toFixed(4)}:ih*${keepH.toFixed(4)}:iw*${cL.toFixed(4)}:ih*${cT.toFixed(4)}`
      );
    }
  }

  const chroma = getChromaKeyFilterSteps(clip);
  const filters = post;

  // Basic + Pro exposure/contrast/saturation
  const pg = clip.proGrade?.enabled ? clip.proGrade : null;
  const effBright = Math.max(-1.0, Math.min(1.0, brightness + (pg ? pg.exposure * 0.18 + pg.shadows * 0.06 + pg.highlights * 0.06 : 0)));
  const effContrast = Math.max(0.0, Math.min(5.0, contrast + (pg ? (pg.whites - pg.blacks) * 0.18 : 0)));
  const effSat = Math.max(0, Math.min(5.0, saturation + (pg ? pg.vibrance * 0.45 : 0)));

  if (
    Math.abs(effBright) > 0.005 ||
    Math.abs(effContrast - 1) > 0.005 ||
    Math.abs(effSat - 1) > 0.005
  ) {
    filters.push(`eq=brightness=${effBright.toFixed(3)}:contrast=${effContrast.toFixed(3)}:saturation=${effSat.toFixed(3)}`);
  }

  // Pro Color Balance (Lift/Gamma/Gain wheels + Temperature/Tint)
  if (pg) {
    const rs = Math.max(-1, Math.min(1, pg.lift.r + pg.lift.master + pg.temperature * 0.18 + pg.tint * 0.06));
    const gs = Math.max(-1, Math.min(1, pg.lift.g + pg.lift.master - pg.tint * 0.1));
    const bs = Math.max(-1, Math.min(1, pg.lift.b + pg.lift.master - pg.temperature * 0.18 + pg.tint * 0.06));
    const rm = Math.max(-1, Math.min(1, pg.gamma.r + pg.gamma.master + pg.temperature * 0.12));
    const gm = Math.max(-1, Math.min(1, pg.gamma.g + pg.gamma.master - pg.tint * 0.08));
    const bm = Math.max(-1, Math.min(1, pg.gamma.b + pg.gamma.master - pg.temperature * 0.12));
    const rh = Math.max(-1, Math.min(1, pg.gain.r + pg.gain.master + pg.temperature * 0.1));
    const gh = Math.max(-1, Math.min(1, pg.gain.g + pg.gain.master));
    const bh = Math.max(-1, Math.min(1, pg.gain.b + pg.gain.master - pg.temperature * 0.1));
    if (
      Math.abs(rs) + Math.abs(gs) + Math.abs(bs) + Math.abs(rm) + Math.abs(gm) + Math.abs(bm) + Math.abs(rh) + Math.abs(gh) + Math.abs(bh) >
      0.02
    ) {
      filters.push(
        `colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rm=${rm.toFixed(3)}:gm=${gm.toFixed(3)}:bm=${bm.toFixed(3)}:rh=${rh.toFixed(3)}:gh=${gh.toFixed(3)}:bh=${bh.toFixed(3)}`
      );
    }
    if (Math.abs(pg.curveBlack) > 0.01 || Math.abs(pg.curveMid - 0.5) > 0.02 || Math.abs(pg.curveWhite - 1) > 0.01) {
      const c0 = Math.max(0, Math.min(0.45, pg.curveBlack)).toFixed(2);
      const c1 = Math.max(0.15, Math.min(0.85, pg.curveMid)).toFixed(2);
      const c2 = Math.max(0.55, Math.min(1, pg.curveWhite)).toFixed(2);
      filters.push(`curves=master='${c0}/0 0.5/${c1} ${c2}/1'`);
    }
  }

  if (Math.abs(hue) > 0.5) {
    filters.push(`hue=h=${hue.toFixed(1)}`);
  }

  if (sepia > 0.05 || clip.colorPreset === 'vintage') {
    const k = sepia > 0.05 ? sepia : 0.38;
    const inv = 1 - k;
    filters.push(
      `colorchannelmixer=${(inv + k * 0.393).toFixed(3)}:${(k * 0.769).toFixed(3)}:${(k * 0.189).toFixed(3)}:0:${(k * 0.349).toFixed(3)}:${(inv + k * 0.686).toFixed(3)}:${(k * 0.168).toFixed(3)}:0:${(k * 0.272).toFixed(3)}:${(k * 0.534).toFixed(3)}:${(inv + k * 0.131).toFixed(3)}`
    );
  }

  if (clip.colorPreset === 'cinema-warm' || clip.colorPreset === 'sunset-glow') {
    filters.push('colorbalance=rs=0.05:gs=0.01:bs=-0.05');
  } else if (clip.colorPreset === 'crisp-cool') {
    filters.push('colorbalance=rs=-0.03:gs=0.01:bs=0.05');
  } else if (clip.colorPreset === 'teal-orange') {
    filters.push('colorbalance=rs=-0.04:gs=0.02:bs=0.06:rh=0.06:gh=0.01:bh=-0.05');
  } else if (clip.colorPreset === 'cyber-night') {
    filters.push('colorbalance=rs=0.03:gs=-0.02:bs=0.08');
  }

  if (clip.invert) {
    filters.push('negate');
  }

  if (blur > 0.2) {
    filters.push(`gblur=sigma=${Math.min(80, blur).toFixed(2)}`);
  }

  if (sharpness > 0.05) {
    const amount = Math.min(4.0, sharpness * 0.75);
    filters.push(`unsharp=5:5:${amount.toFixed(2)}:5:5:0.0`);
  }

  if (vignette > 0.05) {
    const angle = (Math.PI / 5) * (0.4 + vignette * 0.6);
    filters.push(`vignette=angle=${angle.toFixed(3)}`);
  }

  if (clip.lut?.serverFile && (clip.lut.intensity ?? 1) > 0.02) {
    const lutPath = resolveInside(LUTS_DIR, clip.lut.serverFile);
    if (lutPath && fs.existsSync(lutPath)) {
      const escaped = lutPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      filters.push(`lut3d=file='${escaped}':interp=trilinear`);
    }
  }

  return { pre, chroma, post };
}

function buildMaskAlphaFilter(clip: VideoClip): string | null {
  const mk = clip.mask;
  if (!mk?.enabled || mk.shape === 'none') return null;
  const cx = Math.max(0, Math.min(1, (mk.xPct ?? 50) / 100));
  const cy = Math.max(0, Math.min(1, (mk.yPct ?? 50) / 100));
  const rx = Math.max(0.03, (mk.widthPct ?? 60) / 200);
  const ry = Math.max(0.03, (mk.heightPct ?? 60) / 200);
  const feather = Math.max(0.005, Math.min(0.8, (mk.feather ?? 0.08) * 0.5));
  const rad = ((mk.rotation ?? 0) * Math.PI) / 180;
  const cosR = Math.cos(rad).toFixed(4);
  const sinR = Math.sin(rad).toFixed(4);
  const dx = `((X/W-${cx.toFixed(3)})*${cosR}+(Y/H-${cy.toFixed(3)})*${sinR})`;
  const dy = `(-(X/W-${cx.toFixed(3)})*${sinR}+(Y/H-${cy.toFixed(3)})*${cosR})`;

  let distExpr: string;
  if (mk.shape === 'circle') {
    const r = Math.min(rx, ry);
    distExpr = `hypot(${dx}*W/H,${dy})/${r.toFixed(3)}`;
  } else if (mk.shape === 'ellipse') {
    distExpr = `hypot(${dx}/${rx.toFixed(3)},${dy}/${ry.toFixed(3)})`;
  } else if (mk.shape === 'linear') {
    distExpr = `(0.5+${dy}/${Math.max(0.05, feather * 2).toFixed(3)})`;
  } else {
    distExpr = `max(abs(${dx})/${rx.toFixed(3)},abs(${dy})/${ry.toFixed(3)})`;
  }

  const f = Math.max(0.01, feather * 1.5);
  const insideExpr = `clip((1-${distExpr})/${f.toFixed(3)}+0.5,0,1)`;
  const alphaExpr = mk.invert ? `255*(1-${insideExpr})` : `255*${insideExpr}`;
  return `geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='${alphaExpr}'`;
}

function mapFfmpegBlendMode(mode?: VideoClip['blendMode']): string | null {
  switch (mode) {
    case 'screen':
      return 'screen';
    case 'multiply':
      return 'multiply';
    case 'overlay':
      return 'overlay';
    case 'lighten':
      return 'lighten';
    case 'darken':
      return 'darken';
    case 'color-dodge':
      return 'dodge';
    case 'hard-light':
      return 'hardlight';
    default:
      return null;
  }
}

/**
 * Emits filter-graph segments from `inLabel` to `outLabel` applying geometry,
 * chroma keying, and color grading. When chroma key AND post-key filters (like
 * `eq` which silently discards alpha in FFmpeg) are both active, alpha is
 * extracted before color grading and re-merged afterward via `alphamerge`.
 */
function appendClipVisualStage(
  filterParts: string[],
  inLabel: string,
  outLabel: string,
  headFilters: string[],
  clip: VideoClip,
  uid: string
): void {
  const { pre, chroma, post } = getColorFilterParts(clip);
  if (chroma.length === 0) {
    filterParts.push(`[${inLabel}]${[...headFilters, ...pre, ...post].join(',')}[${outLabel}]`);
    return;
  }
  const stageHead = [...headFilters, ...pre, ...chroma].join(',');
  if (post.length === 0) {
    filterParts.push(`[${inLabel}]${stageHead},format=yuva420p[${outLabel}]`);
    return;
  }
  filterParts.push(`[${inLabel}]${stageHead},split[${uid}_rgb][${uid}_a]`);
  filterParts.push(`[${uid}_a]alphaextract,format=gray[${uid}_mask]`);
  filterParts.push(`[${uid}_rgb]format=yuv420p,${post.join(',')},format=yuva420p[${uid}_col]`);
  filterParts.push(`[${uid}_col][${uid}_mask]alphamerge[${outLabel}]`);
}

function buildAudioFxFilters(fx?: AudioFxSettings): string[] {
  if (!fx) return [];
  const filters: string[] = [];

  if (fx.highPass) {
    filters.push('highpass=f=90');
  }
  if ((fx.denoise ?? 0) > 0.04) {
    const nf = Math.round(-40 + Math.min(1, fx.denoise!) * 22); // -40..-18 dB noise floor
    filters.push(`afftdn=nr=${Math.round(6 + Math.min(1, fx.denoise!) * 24)}:nf=${nf}`);
  }
  if ((fx.deesser ?? 0) > 0.04) {
    const intensity = Math.max(0.05, Math.min(1, fx.deesser!)).toFixed(2);
    filters.push(`deesser=i=${intensity}:m=0.5:f=0.5`);
  }
  if (Math.abs(fx.bass || 0) >= 0.25) {
    filters.push(`bass=g=${Math.max(-12, Math.min(12, fx.bass)).toFixed(1)}:f=120`);
  }
  if (Math.abs(fx.mid || 0) >= 0.25) {
    filters.push(`equalizer=f=1200:t=q:w=1.2:g=${Math.max(-12, Math.min(12, fx.mid)).toFixed(1)}`);
  }
  if (Math.abs(fx.treble || 0) >= 0.25) {
    filters.push(`treble=g=${Math.max(-12, Math.min(12, fx.treble)).toFixed(1)}:f=8000`);
  }
  if (fx.voiceEnhance) {
    filters.push('equalizer=f=3200:t=q:w=1.4:g=3.5');
  }
  if (fx.compressor) {
    filters.push('acompressor=threshold=-18dB:ratio=3:attack=15:release=180:makeup=2');
  }
  if (fx.pitch && Math.abs(fx.pitch) >= 1) {
    const ratio = Math.pow(2, Math.max(-6, Math.min(6, fx.pitch)) / 12);
    const inv = atempoChain(1 / ratio);
    filters.push(`asetrate=${Math.round(48000 * ratio)}`);
    filters.push('aresample=48000');
    if (inv) filters.push(inv);
  }
  if ((fx.reverb || 0) > 0.05) {
    const decay = Math.min(0.85, 0.25 + fx.reverb * 0.55).toFixed(2);
    filters.push(`aecho=0.8:0.88:45|90:${decay}|${(Number(decay) * 0.65).toFixed(2)}`);
  }
  if ((fx.echo || 0) > 0.05) {
    const decay = Math.min(0.8, 0.2 + fx.echo * 0.55).toFixed(2);
    filters.push(`aecho=0.8:0.75:260|520:${decay}|${(Number(decay) * 0.55).toFixed(2)}`);
  }
  if (Math.abs(fx.pan || 0) >= 0.04) {
    const p = Math.max(-1, Math.min(1, fx.pan));
    const lGain = p <= 0 ? 1 : Math.max(0, 1 - p);
    const rGain = p >= 0 ? 1 : Math.max(0, 1 + p);
    filters.push(`pan=stereo|c0=${lGain.toFixed(3)}*c0|c1=${rGain.toFixed(3)}*c1`);
  }

  return filters;
}

function buildFitFilter(
  inputLabel: string,
  outLabel: string,
  width: number,
  height: number,
  fitMode: FitMode,
  transparentBg = false
): string {
  if (fitMode === 'cover') {
    return `[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1[${outLabel}]`;
  }
  if (fitMode === 'blur-bg' && !transparentBg) {
    return [
      `[${inputLabel}]split=2[${inputLabel}_bg][${inputLabel}_fg]`,
      `[${inputLabel}_bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},gblur=sigma=22,setsar=1[${inputLabel}_bgb]`,
      `[${inputLabel}_fg]scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1[${inputLabel}_fgs]`,
      `[${inputLabel}_bgb][${inputLabel}_fgs]overlay=(W-w)/2:(H-h)/2,setsar=1[${outLabel}]`,
    ].join(';');
  }
  const padColor = transparentBg ? 'black@0' : 'black';
  return `[${inputLabel}]scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:${padColor},setsar=1[${outLabel}]`;
}

export function buildRenderCommand(
  jobId: string,
  project: ProjectState,
  settings: ExportSettings,
  outputPath: string,
  caps: EncoderAvailability
): { args: string[]; totalDuration: number; encoderLabel: string; tempFiles: string[]; fallbackNote?: string } {
  const { width, height } = getExportDimensions(
    project.aspectRatio,
    settings.resolution,
    settings.customWidth,
    settings.customHeight
  );
  const fps = [24, 25, 30, 50, 60].includes(settings.fps) ? settings.fps : 30;
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const tempFiles: string[] = [];

  const anySolo = project.tracks.some((t) => t.solo);
  const isTrackAudioActive = (trackId: string): boolean => {
    const tr = project.tracks.find((t) => t.id === trackId);
    if (!tr || tr.muted) return false;
    if (anySolo && !tr.solo) return false;
    return true;
  };
  const isTrackVideoVisible = (trackId: string): boolean => {
    const tr = project.tracks.find((t) => t.id === trackId);
    return Boolean(tr && tr.visible);
  };

  const getClipDur = (c: { trimStart: number; trimEnd: number; speed: number }) =>
    Math.max(0.1, (c.trimEnd - c.trimStart) / Math.max(0.25, Math.min(20, c.speed || 1)));

  let totalDuration = 0;
  for (const c of project.clips) {
    totalDuration = Math.max(totalDuration, c.start + getClipDur(c));
  }
  for (const s of project.subtitles.items) {
    totalDuration = Math.max(totalDuration, s.end);
  }
  for (const p of project.popups) {
    totalDuration = Math.max(totalDuration, p.end);
  }
  totalDuration = Math.max(1, totalDuration);

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-nostats'];
  const filterParts: string[] = [];

  // Separate base track (lowest order visible video track) and overlay tracks
  const visibleVideoTracks = project.tracks
    .filter((t) => t.kind === 'video' && t.visible)
    .sort((a, b) => a.order - b.order);

  // Add unique inputs for media clips
  const inputIndexByClip = new Map<string, number>();
  let nextInputIdx = 0;

  const hasAudibleVolume = (c: { volume?: number; volumeKeyframes?: VolumeKeyframe[] }): boolean => {
    if ((c.volume ?? 1) > 0.001) return true;
    return Boolean(c.volumeKeyframes?.some((k) => (k.volume ?? 0) > 0.001));
  };

  const validVideoClips = project.clips.filter(
    (c): c is VideoClip =>
      c.kind === 'video' &&
      !c.isAdjustmentLayer &&
      isTrackVideoVisible(c.trackId) &&
      Boolean(mediaMap.get(c.mediaId))
  );
  const adjustmentClips = project.clips
    .filter((c): c is VideoClip => c.kind === 'video' && Boolean(c.isAdjustmentLayer) && isTrackVideoVisible(c.trackId))
    .sort((a, b) => a.start - b.start);
  const audioVideoClips = project.clips.filter(
    (c): c is VideoClip => {
      if (c.kind !== 'video' || c.audioDetached || c.muted || !isTrackAudioActive(c.trackId)) {
        return false;
      }
      if (!hasAudibleVolume(c)) return false;
      const asset = mediaMap.get(c.mediaId);
      return Boolean(asset && asset.type !== 'image' && asset.hasAudio);
    }
  );
  const validAudioClips = project.clips.filter(
    (c): c is AudioClip =>
      c.kind === 'audio' &&
      isTrackAudioActive(c.trackId) &&
      !c.muted &&
      hasAudibleVolume(c) &&
      Boolean(mediaMap.get(c.mediaId))
  );

  const clipMediaPath = (mediaId: string): string | null => {
    const asset = mediaMap.get(mediaId);
    if (!asset) return null;
    return resolveMediaFilePath(asset.serverFile);
  };

  const uniqueInputClips: Array<VideoClip | AudioClip> = [];
  const seenClipIds = new Set<string>();
  for (const c of [...validVideoClips, ...audioVideoClips, ...validAudioClips]) {
    if (seenClipIds.has(c.id)) continue;
    seenClipIds.add(c.id);
    uniqueInputClips.push(c);
  }

  for (const c of uniqueInputClips) {
    const p = clipMediaPath(c.mediaId);
    if (!p || !fs.existsSync(p)) continue;
    const asset = mediaMap.get(c.mediaId);
    if (asset?.type === 'image') {
      const dur = getClipDur(c) + Math.max(0, c.trimStart) + 0.5;
      args.push('-loop', '1', '-t', dur.toFixed(3), '-i', p);
    } else {
      args.push('-i', p);
    }
    inputIndexByClip.set(c.id, nextInputIdx++);
  }

  // Fallback black base canvas covering full duration
  filterParts.push(`color=c=black:s=${width}x${height}:r=${fps}:d=${totalDuration.toFixed(3)},format=yuv420p,setsar=1,settb=AVTB[base_canvas]`);
  let currentVideo = 'base_canvas';

  // Build xfade chain for primary (order=0) video track if it has contiguous/overlapping clips
  const primaryTrack = visibleVideoTracks[0];
  const primaryClips = primaryTrack
    ? validVideoClips
        .filter((c) => c.trackId === primaryTrack.id && inputIndexByClip.has(c.id))
        .sort((a, b) => a.start - b.start)
    : [];

  if (primaryClips.length > 0) {
    // Prepare normalized streams for each primary clip
    const prepared: Array<{ label: string; clip: VideoClip; dur: number }> = [];
    for (let i = 0; i < primaryClips.length; i++) {
      const clip = primaryClips[i];
      const inIdx = inputIndexByClip.get(clip.id)!;
      const dur = getClipDur(clip);
      const speed = Math.max(0.25, Math.min(20, clip.speed || 1));
      const rawLabel = `p_raw_${i}`;
      const fitLabel = `p_fit_${i}`;
      const normLabel = `p_norm_${i}`;

      const hasChroma = Boolean(clip.chromaKey?.enabled);
      appendClipVisualStage(
        filterParts,
        `${inIdx}:v`,
        rawLabel,
        [
          `trim=start=${Math.max(0, clip.trimStart).toFixed(3)}:end=${Math.max(clip.trimStart + 0.1, clip.trimEnd).toFixed(3)}`,
          `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`,
          `fps=${fps}`,
        ],
        clip,
        `pck_${i}`
      );
      filterParts.push(buildFitFilter(rawLabel, fitLabel, width, height, project.fitMode, hasChroma));
      filterParts.push(
        `[${fitLabel}]format=${hasChroma ? 'yuva420p' : 'yuv420p'},setsar=1,settb=AVTB[${normLabel}]`
      );
      prepared.push({ label: normLabel, clip, dur });
    }

    // Check if clips can be chained cleanly via xfade (contiguous or overlapping, no chroma-keyed alpha clips)
    const canChain = prepared.length >= 2 && prepared.every((p) => !p.clip.chromaKey?.enabled);
    if (canChain) {
      let accLabel = prepared[0].label;
      let accDur = prepared[0].dur;
      const firstStart = Math.max(0, prepared[0].clip.start);
      let usedSimpleChain = true;

      for (let i = 1; i < prepared.length; i++) {
        const next = prepared[i];
        const prevEndTimeline = firstStart + accDur;
        const gap = next.clip.start - prevEndTimeline;
        const mappedXfade = mapXfadeTransition(next.clip.transitionIn, caps.supportedTransitions);

        if (gap > 0.25 || !mappedXfade) {
          usedSimpleChain = false;
          break;
        }
        const overlapFromTimeline = Math.max(0, prevEndTimeline - next.clip.start);
        const requestedDur = Math.max(0.15, Math.min(2.5, next.clip.transitionDuration || 0.6));
        const maxSafe = Math.min(accDur * 0.45, next.dur * 0.45);
        const transDur = Math.max(0.1, Math.min(maxSafe, overlapFromTimeline > 0.08 ? overlapFromTimeline : requestedDur));
        const offset = Math.max(0.05, accDur - transDur);
        const outLabel = `xf_${i}`;
        filterParts.push(
          `[${accLabel}][${next.label}]xfade=transition=${mappedXfade}:duration=${transDur.toFixed(3)}:offset=${offset.toFixed(3)},format=yuv420p,setsar=1,settb=AVTB[${outLabel}]`
        );
        accLabel = outLabel;
        accDur = offset + next.dur;
      }

      if (usedSimpleChain) {
        const chainOut = 'primary_out';
        filterParts.push(
          `[${currentVideo}][${accLabel}]overlay=0:0:enable='between(t,${firstStart.toFixed(3)},${(firstStart + accDur).toFixed(3)})':eof_action=pass,format=yuv420p,setsar=1,settb=AVTB[${chainOut}]`
        );
        currentVideo = chainOut;
      } else {
        // Fallback: overlay each primary clip individually with exact timeline placement & fade
        for (let i = 0; i < prepared.length; i++) {
          const item = prepared[i];
          const start = Math.max(0, item.clip.start);
          const end = start + item.dur;
          const outLabel = `p_ov_${i}`;
          const shiftedLabel = `p_sh_${i}`;
          const fadeDur = item.clip.transitionIn !== 'none' ? Math.min(0.6, item.clip.transitionDuration || 0.35, item.dur * 0.4) : 0;
          const fadeClause = fadeDur > 0.05 ? `,format=yuva420p,fade=t=in:st=0:d=${fadeDur.toFixed(3)}:alpha=1` : '';
          filterParts.push(`[${item.label}]setpts=PTS+${start.toFixed(3)}/TB${fadeClause}[${shiftedLabel}]`);
          filterParts.push(
            `[${currentVideo}][${shiftedLabel}]overlay=0:0:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${outLabel}]`
          );
          currentVideo = outLabel;
        }
      }
    } else {
      const item = prepared[0];
      const start = Math.max(0, item.clip.start);
      const end = start + item.dur;
      const shiftedLabel = 'p_single_sh';
      const outLabel = 'p_single_ov';
      filterParts.push(`[${item.label}]setpts=PTS+${start.toFixed(3)}/TB[${shiftedLabel}]`);
      filterParts.push(
        `[${currentVideo}][${shiftedLabel}]overlay=0:0:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${outLabel}]`
      );
      currentVideo = outLabel;
    }
  }

  // Overlay secondary video tracks (V2, V3, ...) with scale, x/y %, rotation, opacity, color filters
  for (let tIdx = 1; tIdx < visibleVideoTracks.length; tIdx++) {
    const track = visibleVideoTracks[tIdx];
    const clips = validVideoClips
      .filter((c) => c.trackId === track.id && inputIndexByClip.has(c.id))
      .sort((a, b) => a.start - b.start);

    for (let i = 0; i < clips.length; i++) {
      const clip = clips[i];
      const inIdx = inputIndexByClip.get(clip.id)!;
      const dur = getClipDur(clip);
      const speed = Math.max(0.25, Math.min(20, clip.speed || 1));
      const start = Math.max(0, clip.start);
      const end = start + dur;
      const scaleVal = Math.max(0.01, Math.min(20.0, clip.scale || 1));
      const rawTargetW = Math.max(16, Math.round((width * scaleVal) / 2) * 2);
      const opacity = Math.max(0.0, Math.min(1.0, clip.opacity ?? 1));
      const rotDeg = Math.max(-3600, Math.min(3600, clip.rotation || 0));
      const cx = (clip.xPct / 100) * width;
      const cy = (clip.yPct / 100) * height;

      const ovBaseLabel = `ov_base_${tIdx}_${i}`;
      const ovLabel = `ov_${tIdx}_${i}`;
      appendClipVisualStage(
        filterParts,
        `${inIdx}:v`,
        ovBaseLabel,
        [
          `trim=start=${Math.max(0, clip.trimStart).toFixed(3)}:end=${Math.max(clip.trimStart + 0.1, clip.trimEnd).toFixed(3)}`,
          `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`,
          `fps=${fps}`,
        ],
        clip,
        `sck_${tIdx}_${i}`
      );
      const chain: string[] = [];
      let overlayXExpr = `${cx.toFixed(1)}-w/2`;
      let overlayYExpr = `${cy.toFixed(1)}-h/2`;

      // Prevent FFmpeg OOM on extreme manual zoom (e.g., 500%–2000%) by pre-cropping
      // unrotated clips to the visible viewport slice before scaling.
      if (Math.abs(rotDeg) <= 0.5 && rawTargetW > 8192) {
        const u0 = Math.max(0, Math.min(0.999, 0.5 - cx / rawTargetW));
        const u1 = Math.max(u0 + 0.001, Math.min(1, 0.5 + (width - cx) / rawTargetW));
        const croppedW = Math.max(16, Math.round((rawTargetW * (u1 - u0)) / 2) * 2);
        const croppedCenterX = cx - rawTargetW / 2 + ((u0 + u1) / 2) * rawTargetW;
        chain.push(
          `crop=w=max(2\\,trunc(iw*${(u1 - u0).toFixed(6)}/2)*2):h=ih:x=trunc(iw*${u0.toFixed(6)}):y=0`
        );
        chain.push(`scale=${croppedW}:-2`);
        overlayXExpr = `${croppedCenterX.toFixed(1)}-w/2`;
      } else {
        const safeW = Math.min(8192, rawTargetW);
        chain.push(`scale=${safeW}:-2`);
      }
      chain.push('format=yuva420p');

      if (Math.abs(rotDeg) > 0.5) {
        const rad = (rotDeg * Math.PI) / 180;
        chain.push(`rotate=${rad.toFixed(4)}:ow=rotw(${rad.toFixed(4)}):oh=roth(${rad.toFixed(4)}):c=none`);
      }
      if (opacity < 0.995) {
        chain.push(`colorchannelmixer=aa=${opacity.toFixed(3)}`);
      }
      if (clip.animIn !== 'none') {
        const aDur = Math.min(dur * 0.45, Math.max(0.15, clip.animDuration || 0.4));
        chain.push(`fade=t=in:st=0:d=${aDur.toFixed(3)}:alpha=1`);
      }
      if (clip.animOut !== 'none') {
        const aDur = Math.min(dur * 0.45, Math.max(0.15, clip.animDuration || 0.4));
        chain.push(`fade=t=out:st=${Math.max(0, dur - aDur).toFixed(3)}:d=${aDur.toFixed(3)}:alpha=1`);
      }
      const maskFilter = buildMaskAlphaFilter(clip);
      if (maskFilter) {
        chain.push(maskFilter);
      }
      chain.push(`setpts=PTS+${start.toFixed(3)}/TB`);

      filterParts.push(`[${ovBaseLabel}]${chain.join(',')}[${ovLabel}]`);

      let fgLabel = ovLabel;
      const sh = clip.shadow;
      if (sh?.enabled && (sh.opacity ?? 0) > 0.005) {
        const shUid = `sh_${tIdx}_${i}`;
        const shBgLabel = `shbg_${tIdx}_${i}`;
        const refScale = Math.min(width, height) / 1080;
        const rawHex = (sh.color || '#000000').replace('#', '').trim();
        const hexFull =
          rawHex.length === 3
            ? rawHex.split('').map((c) => c + c).join('')
            : rawHex.replace(/[^0-9a-fA-F]/g, '').padEnd(6, '0').slice(0, 6);
        const shColorHex = `0x${hexFull}`;
        const shAlpha = Math.max(0, Math.min(1, sh.opacity ?? 0.65));
        const shBlur = Math.max(0, Math.min(160, (sh.blur ?? 32) * refScale));
        const shOffX = Math.round((sh.offsetX ?? 0) * refScale);
        const shOffY = Math.round((sh.offsetY ?? 14) * refScale);
        const shSpread = Math.max(0, Math.min(120, (sh.spread ?? 0) * refScale));
        const padPx = Math.max(4, Math.ceil((shBlur * 1.8 + shSpread + 8) / 2) * 2);

        const maskOps: string[] = ['alphaextract', 'format=gray'];
        if (shSpread >= 0.75) {
          const spSigma = Math.max(0.8, shSpread * 0.6);
          maskOps.push(`gblur=sigma=${spSigma.toFixed(2)}`);
          maskOps.push(`lut=y='clip((val-18)*5,0,255)'`);
        }
        if (shBlur >= 0.75) {
          const sigma = Math.max(0.5, shBlur * 0.5);
          maskOps.push(`gblur=sigma=${sigma.toFixed(2)}`);
        }

        filterParts.push(`[${ovLabel}]split=2[${shUid}_src][${shUid}_fg]`);
        filterParts.push(
          `[${shUid}_src]pad=iw+${padPx * 2}:ih+${padPx * 2}:${padPx}:${padPx}:color=black@0,format=yuva420p,split=2[${shUid}_colin][${shUid}_ain]`
        );
        filterParts.push(`[${shUid}_ain]${maskOps.join(',')}[${shUid}_mask]`);
        filterParts.push(
          `[${shUid}_colin]drawbox=x=0:y=0:w=iw:h=ih:color=${shColorHex}@1:t=fill,format=yuva420p[${shUid}_col]`
        );
        filterParts.push(
          `[${shUid}_col][${shUid}_mask]alphamerge,colorchannelmixer=aa=${shAlpha.toFixed(3)}[${shUid}_out]`
        );
        const shOffXStr = shOffX >= 0 ? `+${shOffX}` : `${shOffX}`;
        const shOffYStr = shOffY >= 0 ? `+${shOffY}` : `${shOffY}`;
        filterParts.push(
          `[${currentVideo}][${shUid}_out]overlay=x=${overlayXExpr}${shOffXStr}:y=${overlayYExpr}${shOffYStr}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${shBgLabel}]`
        );
        currentVideo = shBgLabel;
        fgLabel = `${shUid}_fg`;
      }

      const nextVideo = `mix_${tIdx}_${i}`;
      const blendMode = mapFfmpegBlendMode(clip.blendMode);
      if (blendMode) {
        const bb = `bb_${tIdx}_${i}`;
        const bo = `bo_${tIdx}_${i}`;
        filterParts.push(`[${currentVideo}]split=2[${bb}_a][${bb}_b]`);
        filterParts.push(
          `[${bb}_b][${fgLabel}]overlay=x=${overlayXExpr}:y=${overlayYExpr}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${bo}]`
        );
        filterParts.push(
          `[${bb}_a][${bo}]blend=all_mode=${blendMode}:all_opacity=${opacity.toFixed(2)}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'[${nextVideo}]`
        );
      } else {
        filterParts.push(
          `[${currentVideo}][${fgLabel}]overlay=x=${overlayXExpr}:y=${overlayYExpr}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${nextVideo}]`
        );
      }
      currentVideo = nextVideo;
    }
  }

  // Apply Adjustment Layers (color grade / LUT / blur / vignette affecting everything beneath)
  for (let aIdx = 0; aIdx < adjustmentClips.length; aIdx++) {
    const adj = adjustmentClips[aIdx];
    const start = Math.max(0, adj.start);
    const end = start + getClipDur(adj);
    const { post } = getColorFilterParts(adj);
    if (post.length === 0) continue;
    const baseA = `adj_base_${aIdx}`;
    const copyA = `adj_copy_${aIdx}`;
    const fxA = `adj_fx_${aIdx}`;
    const outA = `adj_out_${aIdx}`;
    filterParts.push(`[${currentVideo}]split=2[${baseA}][${copyA}]`);
    filterParts.push(`[${copyA}]${post.join(',')}[${fxA}]`);
    filterParts.push(
      `[${baseA}][${fxA}]overlay=0:0:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})':eof_action=pass[${outA}]`
    );
    currentVideo = outA;
  }

  // Resolve encoder early so we can attach any hwaccel preInputArgs or vfPost (e.g. VAAPI)
  const format = settings.format ?? (settings.codec === 'prores' ? 'mov' : settings.codec === 'vp9' ? 'webm' : 'mp4');
  const includeAudio = settings.includeAudio !== false;
  const includeSubtitles = settings.includeSubtitles !== false;
  const fastStart = settings.fastStart !== false && (format === 'mp4' || format === 'mov');

  const encoderSpec = resolveVideoEncoderArgs({
    requested: settings.encoder,
    codec: settings.codec,
    caps,
    fps,
    qualityPreset: settings.qualityPreset,
    rateControl: settings.rateControl,
    crf: settings.crf,
    videoBitrateKbps: settings.videoBitrateKbps,
    encoderSpeed: settings.encoderSpeed,
    keyframeIntervalSec: settings.keyframeIntervalSec,
    pixelFormat: settings.pixelFormat,
  });

  // Burn in subtitles & animated pop-ups via ASS
  const subSettings = includeSubtitles ? project.subtitles : { ...project.subtitles, enabled: false, items: [] };
  const hasSubs = subSettings.enabled && subSettings.items.some((s) => s.text?.trim());
  const visiblePopups = project.popups.filter((p) => {
    if (!p.text?.trim()) return false;
    if (!p.trackId) return true;
    return isTrackVideoVisible(p.trackId);
  });
  const hasPopups = visiblePopups.length > 0;
  const postFilters = encoderSpec.vfPost.length > 0 ? `,${encoderSpec.vfPost.join(',')}` : '';

  if (hasSubs || hasPopups) {
    const assContent = buildAssFileContent(width, height, subSettings, visiblePopups);
    const assPath = path.join(TEMP_DIR, `${jobId}.ass`);
    fs.writeFileSync(assPath, assContent, 'utf8');
    tempFiles.push(assPath);
    const escapedAss = assPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    filterParts.push(`[${currentVideo}]ass='${escapedAss}'${postFilters}[v_final]`);
    currentVideo = 'v_final';
  } else if (postFilters) {
    filterParts.push(`[${currentVideo}]${encoderSpec.vfPost.join(',')}[v_final]`);
    currentVideo = 'v_final';
  } else {
    filterParts.push(`[${currentVideo}]null[v_final]`);
    currentVideo = 'v_final';
  }

  // Audio mixing: include unmuted video clips with audio (even if video track is hidden) + standalone audio clips
  const audioStreamLabels: string[] = [];
  let audioIdx = 0;

  const appendClipAudio = (clip: VideoClip | AudioClip) => {
    const inIdx = inputIndexByClip.get(clip.id);
    if (inIdx === undefined) return;
    const asset = mediaMap.get(clip.mediaId);
    if (asset && asset.duration > 0.1 && clip.trimStart >= asset.duration - 0.05) return;

    const safeTrimStart = Math.max(0, clip.trimStart || 0);
    const safeTrimEnd = Math.max(safeTrimStart + 0.1, clip.trimEnd || (asset?.duration ?? safeTrimStart + 1));
    const dur = getClipDur({ ...clip, trimStart: safeTrimStart, trimEnd: safeTrimEnd });
    const delayMs = Math.max(0, Math.round((clip.start || 0) * 1000));
    const tempo = atempoChain(clip.speed || 1);
    const fadeIn = Math.max(0, Math.min(dur * 0.5, clip.fadeInSec || 0));
    const fadeOut = Math.max(0, Math.min(dur * 0.5, clip.fadeOutSec || 0));

    const volExpr = buildVolumeExpr(clip.volume ?? 1, clip.volumeKeyframes);
    const hasVolKf = Boolean(clip.volumeKeyframes && clip.volumeKeyframes.length > 0);
    const chain: string[] = [
      `atrim=start=${safeTrimStart.toFixed(3)}:end=${safeTrimEnd.toFixed(3)}`,
      'asetpts=PTS-STARTPTS',
      ...(tempo ? [tempo] : []),
      'aresample=48000',
      'aformat=sample_fmts=fltp:channel_layouts=stereo',
      ...buildAudioFxFilters(clip.audioFx),
      hasVolKf ? `volume='${volExpr}':eval=frame` : `volume=${volExpr}`,
      ...(fadeIn > 0.02 ? [`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`] : []),
      ...(fadeOut > 0.02 ? [`afade=t=out:st=${Math.max(0, dur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`] : []),
      ...(delayMs > 0 ? [`adelay=${delayMs}|${delayMs}`] : []),
    ];
    const lbl = `aud_${audioIdx++}`;
    filterParts.push(`[${inIdx}:a]${chain.join(',')}[${lbl}]`);
    audioStreamLabels.push(`[${lbl}]`);
  };

  for (const clip of audioVideoClips) {
    appendClipAudio(clip);
  }
  for (const clip of validAudioClips) {
    appendClipAudio(clip);
  }

  const audioSampleRate = settings.audioSampleRate === 44100 ? 44100 : 48000;
  const audioChannels = settings.audioChannels === 'mono' ? 'mono' : 'stereo';
  const audioCodec = settings.audioCodec ?? (format === 'webm' ? 'opus' : 'aac');
  const audioBitrateKbps = settings.audioBitrateKbps ?? 192;
  const normalizeFilter = settings.normalizeAudio
    ? totalDuration >= 3.0
      ? ',loudnorm=I=-14:TP=-1.5:LRA=11'
      : ',dynaudnorm=f=150:g=15:p=0.9'
    : '';

  if (includeAudio) {
    if (audioStreamLabels.length === 0) {
      filterParts.push(`anullsrc=r=48000:cl=stereo:d=${totalDuration.toFixed(3)}[a_final]`);
    } else if (audioStreamLabels.length === 1) {
      filterParts.push(
        `${audioStreamLabels[0]}apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)}${normalizeFilter}[a_final]`
      );
    } else {
      filterParts.push(
        `${audioStreamLabels.join('')}amix=inputs=${audioStreamLabels.length}:duration=longest:dropout_transition=0:normalize=0,alimiter=limit=0.95,apad=whole_dur=${totalDuration.toFixed(3)},atrim=0:${totalDuration.toFixed(3)}${normalizeFilter}[a_final]`
      );
    }
  }

  const audioArgs = includeAudio
    ? resolveAudioEncoderArgs(audioCodec, audioBitrateKbps, audioSampleRate, audioChannels, format, caps)
    : ['-an'];

  // Inject any hardware-device pre-input args (e.g. VAAPI) right after -loglevel/-progress
  if (encoderSpec.preInputArgs.length > 0) {
    const insertIdx = args.indexOf('-i');
    if (insertIdx > 0) {
      args.splice(insertIdx, 0, ...encoderSpec.preInputArgs);
    } else {
      args.unshift(...encoderSpec.preInputArgs);
    }
  }

  const rangeEnabled =
    Boolean(settings.rangeOnly) &&
    Number.isFinite(settings.rangeStart) &&
    Number.isFinite(settings.rangeEnd) &&
    (settings.rangeEnd as number) > (settings.rangeStart as number) + 0.1;
  const rangeStart = rangeEnabled ? Math.max(0, settings.rangeStart as number) : 0;
  const rangeEnd = rangeEnabled ? Math.min(totalDuration, settings.rangeEnd as number) : totalDuration;
  const exportDuration = Math.max(0.1, rangeEnd - rangeStart);

  args.push(
    '-filter_threads',
    '2',
    '-filter_complex_threads',
    '2',
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${currentVideo}]`,
    ...(includeAudio ? ['-map', '[a_final]'] : []),
    ...(rangeEnabled ? ['-ss', rangeStart.toFixed(3)] : []),
    '-t',
    exportDuration.toFixed(3),
    '-threads',
    '0',
    ...encoderSpec.args,
    '-r',
    String(fps),
    ...audioArgs,
    ...(fastStart ? ['-movflags', '+faststart'] : []),
    outputPath
  );

  return {
    args,
    totalDuration: exportDuration,
    encoderLabel: encoderSpec.encoderLabel,
    tempFiles,
    fallbackNote: encoderSpec.fallbackNote,
  };
}
