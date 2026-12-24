import type { TransitionType, VideoClip } from '../types';

const VERT_SRC = `#version 300 es
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// GPU color grading + pro wheels + curves + chroma key + vignette shader
const GRADE_FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_brightness;
uniform float u_contrast;
uniform float u_saturation;
uniform float u_sepia;
uniform float u_hueRad;
uniform float u_invert;
uniform float u_vignette;
uniform float u_opacity;

// Chroma Key uniforms
uniform int u_ckEnabled;
uniform int u_ckMode; // 0=green, 1=blue, 2=black, 3=custom
uniform vec3 u_ckColor;
uniform float u_ckSimilarity;
uniform float u_ckSmoothness;
uniform float u_ckSpill;
uniform float u_ckFeather;
uniform vec2 u_texelSize;
uniform int u_ckInvertMask;
uniform int u_ckShowMask;

// Pro Color Grading uniforms
uniform int u_pgEnabled;
uniform float u_pgExposure;
uniform float u_pgTemp;
uniform float u_pgTint;
uniform float u_pgHighlights;
uniform float u_pgShadows;
uniform float u_pgWhites;
uniform float u_pgBlacks;
uniform float u_pgVibrance;
uniform vec3 u_pgLift;
uniform vec3 u_pgGamma;
uniform vec3 u_pgGain;
uniform float u_pgCurveBlack;
uniform float u_pgCurveMid;
uniform float u_pgCurveWhite;

out vec4 outColor;

vec3 applyHue(vec3 col, float angle) {
  float cosA = cos(angle);
  float sinA = sin(angle);
  vec3 k = vec3(0.57735);
  return col * cosA + cross(k, col) * sinA + k * dot(k, col) * (1.0 - cosA);
}

vec2 rgbToCbCr(vec3 c) {
  float cb = -0.168736 * c.r - 0.331264 * c.g + 0.5 * c.b;
  float cr = 0.5 * c.r - 0.418688 * c.g - 0.081312 * c.b;
  return vec2(cb, cr);
}

float computeChromaMask(vec3 c) {
  if (u_ckMode == 2) {
    // Luma / Black screen key
    float lumaK = dot(c, vec3(0.2126, 0.7152, 0.0722));
    float lo = max(0.0, u_ckSimilarity * 0.85);
    float hi = lo + max(0.015, u_ckSmoothness * 0.65 + u_ckFeather * 0.2);
    return smoothstep(lo, hi, lumaK);
  }
  vec2 pixC = rgbToCbCr(c);
  vec2 keyC = rgbToCbCr(u_ckColor);
  float distC = length(pixC - keyC);
  float distRgb = length(c - u_ckColor) * 0.55;
  // Prioritize chrominance so shadowed/unevenly lit screens key evenly
  float dist = mix(distC, distRgb, 0.12);
  float lo = max(0.008, u_ckSimilarity * 0.55);
  float hi = lo + max(0.015, u_ckSmoothness * 0.45 + u_ckFeather * 0.18);
  return smoothstep(lo, hi, dist);
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  vec3 col = src.rgb;
  float alpha = src.a;

  // Chroma Key stage (on original camera colors before creative look)
  if (u_ckEnabled == 1) {
    float maskVal = computeChromaMask(col);

    // 4-tap edge feathering softens H.264 chroma-subsampled fringes
    if (u_ckFeather > 0.01) {
      vec2 stepUv = u_texelSize * (1.0 + u_ckFeather * 4.5);
      float m1 = computeChromaMask(texture(u_tex, clamp(v_uv + vec2(stepUv.x, stepUv.y), 0.0, 1.0)).rgb);
      float m2 = computeChromaMask(texture(u_tex, clamp(v_uv + vec2(-stepUv.x, stepUv.y), 0.0, 1.0)).rgb);
      float m3 = computeChromaMask(texture(u_tex, clamp(v_uv + vec2(stepUv.x, -stepUv.y), 0.0, 1.0)).rgb);
      float m4 = computeChromaMask(texture(u_tex, clamp(v_uv + vec2(-stepUv.x, -stepUv.y), 0.0, 1.0)).rgb);
      float avgMask = (maskVal * 2.0 + m1 + m2 + m3 + m4) / 6.0;
      maskVal = mix(maskVal, avgMask, clamp(u_ckFeather * 1.15, 0.0, 1.0));
    }

    if (u_ckInvertMask == 1) {
      maskVal = 1.0 - maskVal;
    }

    // Spill suppression (removes green/blue color cast on foreground edges)
    if (u_ckSpill > 0.01 && u_ckMode != 2) {
      if (u_ckMode == 0 || (u_ckMode == 3 && u_ckColor.g > u_ckColor.r && u_ckColor.g > u_ckColor.b)) {
        float avgRB = 0.5 * (col.r + col.b);
        float excess = max(0.0, col.g - avgRB);
        col.g -= excess * u_ckSpill * 0.88;
      } else if (u_ckMode == 1 || (u_ckMode == 3 && u_ckColor.b > u_ckColor.r && u_ckColor.b > u_ckColor.g)) {
        float avgRG = 0.5 * (col.r + col.g);
        float excess = max(0.0, col.b - avgRG);
        col.b -= excess * u_ckSpill * 0.88;
      }
    }

    if (u_ckShowMask == 1) {
      outColor = vec4(vec3(maskVal), 1.0);
      return;
    }
    alpha *= maskVal;
  }

  // Basic color adjustments
  col = col * (1.0 + u_brightness);
  col = (col - 0.5) * u_contrast + 0.5;

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, u_saturation);

  // Pro Color Grading stage
  if (u_pgEnabled == 1) {
    // Exposure (stops)
    col *= exp2(u_pgExposure);

    // White balance: Temperature & Tint
    col.r += u_pgTemp * 0.14;
    col.b -= u_pgTemp * 0.14;
    col.g -= u_pgTint * 0.10;
    col.r += u_pgTint * 0.05;
    col.b += u_pgTint * 0.05;

    // Tone zones: Blacks, Shadows, Highlights, Whites
    float lum = clamp(dot(col, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);
    float wBlack = pow(1.0 - lum, 3.0);
    float wShadow = pow(1.0 - lum, 1.6) * (1.0 - lum * 0.5);
    float wHigh = pow(lum, 1.6) * (0.5 + lum * 0.5);
    float wWhite = pow(lum, 3.0);
    col += u_pgBlacks * wBlack * 0.25;
    col += u_pgShadows * wShadow * 0.28;
    col += u_pgHighlights * wHigh * 0.28;
    col += u_pgWhites * wWhite * 0.25;

    // 3-Way Color Wheels: Lift (shadows), Gamma (mids), Gain (highlights)
    col = col + u_pgLift * (1.0 - lum) * 0.35;
    vec3 gammaExp = clamp(vec3(1.0) - u_pgGamma * 0.45, vec3(0.35), vec3(2.4));
    col = pow(max(col, vec3(0.0)), gammaExp);
    col = col * (vec3(1.0) + u_pgGain * 0.45);

    // Tone Curve (Black / Mid / White anchor points)
    col = clamp((col - u_pgCurveBlack) / max(0.1, u_pgCurveWhite - u_pgCurveBlack), 0.0, 1.0);
    float midExp = log(clamp(u_pgCurveMid, 0.15, 0.85)) / log(0.5);
    col = pow(max(col, vec3(0.0)), vec3(clamp(midExp, 0.4, 2.5)));

    // Vibrance (boost muted colors stronger than saturated ones)
    if (abs(u_pgVibrance) > 0.005) {
      float mx = max(col.r, max(col.g, col.b));
      float mn = min(col.r, min(col.g, col.b));
      float sat = mx - mn;
      float lumV = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lumV), col, 1.0 + u_pgVibrance * (1.0 - sat * 0.8));
    }
  }

  if (u_sepia > 0.005) {
    vec3 sep = vec3(
      dot(col, vec3(0.393, 0.769, 0.189)),
      dot(col, vec3(0.349, 0.686, 0.168)),
      dot(col, vec3(0.272, 0.534, 0.131))
    );
    col = mix(col, sep, u_sepia);
  }

  if (abs(u_hueRad) > 0.005) {
    col = applyHue(col, u_hueRad);
  }

  if (u_invert > 0.5) {
    col = 1.0 - col;
  }

  if (u_vignette > 0.02) {
    vec2 d = v_uv - 0.5;
    float r = length(d) * 1.45;
    float vig = smoothstep(0.35, 1.15, r);
    col *= (1.0 - vig * min(0.88, u_vignette * 0.88));
  }

  col = clamp(col, 0.0, 1.0);
  // Context uses premultipliedAlpha: true — output RGB MUST be premultiplied by final alpha
  // so keyed-out pixels become truly transparent instead of adding residual color onto dst.
  float outAlpha = clamp(alpha * u_opacity, 0.0, 1.0);
  outColor = vec4(col * outAlpha, outAlpha);
}
`;

// GPU transition shader (mode IDs mapped cleanly from TransitionType)
const TRANS_FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform float u_progress;
uniform float u_aspect;
uniform int u_mode;
out vec4 outColor;

float easeInOutSmooth(float p) {
  return p < 0.5 ? 4.0 * p * p * p : 1.0 - pow(-2.0 * p + 2.0, 3.0) / 2.0;
}

float easeInOutSine(float p) {
  return 0.5 - 0.5 * cos(p * 3.14159265);
}

vec4 sampleClamped(sampler2D tex, vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.035, 0.035, 0.043, 1.0);
  return texture(tex, uv);
}

void main() {
  float p = clamp(u_progress, 0.0, 1.0);
  float e = easeInOutSmooth(p);
  float s = easeInOutSine(p);
  vec2 uv = v_uv;
  vec4 a = texture(u_from, uv);
  vec4 b = texture(u_to, uv);

  // 0: fade / dissolve
  if (u_mode == 0) {
    outColor = mix(a, b, s);
    return;
  }
  // 1: fadeblack
  if (u_mode == 1) {
    float k = sin(p * 3.14159265);
    outColor = p < 0.5 ? mix(a, vec4(0.0, 0.0, 0.0, 1.0), k) : mix(b, vec4(0.0, 0.0, 0.0, 1.0), k);
    return;
  }
  // 2: fadewhite
  if (u_mode == 2) {
    float k = sin(p * 3.14159265);
    outColor = p < 0.5 ? mix(a, vec4(1.0), k) : mix(b, vec4(1.0), k);
    return;
  }
  // 3: fadegrays
  if (u_mode == 3) {
    vec4 mixC = mix(a, b, s);
    float gray = dot(mixC.rgb, vec3(0.2126, 0.7152, 0.0722));
    float amt = sin(p * 3.14159265);
    outColor = vec4(mix(mixC.rgb, vec3(gray), amt), 1.0);
    return;
  }
  // 4: slideleft / smoothleft
  if (u_mode == 4) {
    vec2 fUv = vec2(uv.x + e, uv.y);
    vec2 tUv = vec2(uv.x - (1.0 - e), uv.y);
    outColor = (uv.x < 1.0 - e) ? sampleClamped(u_from, fUv) : sampleClamped(u_to, tUv);
    return;
  }
  // 5: slideright / smoothright
  if (u_mode == 5) {
    vec2 fUv = vec2(uv.x - e, uv.y);
    vec2 tUv = vec2(uv.x + (1.0 - e), uv.y);
    outColor = (uv.x > e) ? sampleClamped(u_from, fUv) : sampleClamped(u_to, tUv);
    return;
  }
  // 6: slideup / smoothup
  if (u_mode == 6) {
    vec2 fUv = vec2(uv.x, uv.y + e);
    vec2 tUv = vec2(uv.x, uv.y - (1.0 - e));
    outColor = (uv.y < 1.0 - e) ? sampleClamped(u_from, fUv) : sampleClamped(u_to, tUv);
    return;
  }
  // 7: slidedown / smoothdown
  if (u_mode == 7) {
    vec2 fUv = vec2(uv.x, uv.y - e);
    vec2 tUv = vec2(uv.x, uv.y + (1.0 - e));
    outColor = (uv.y > e) ? sampleClamped(u_from, fUv) : sampleClamped(u_to, tUv);
    return;
  }
  // 8: wipeleft (soft feathered)
  if (u_mode == 8) {
    float edge = 1.0 - e;
    float mask = smoothstep(edge - 0.055, edge + 0.055, uv.x);
    outColor = mix(a, b, mask);
    return;
  }
  // 9: wiperight (soft feathered)
  if (u_mode == 9) {
    float mask = 1.0 - smoothstep(e - 0.055, e + 0.055, uv.x);
    outColor = mix(a, b, mask);
    return;
  }
  // 10: wipeup (soft feathered)
  if (u_mode == 10) {
    float edge = 1.0 - e;
    float mask = smoothstep(edge - 0.055, edge + 0.055, uv.y);
    outColor = mix(a, b, mask);
    return;
  }
  // 11: wipedown (soft feathered)
  if (u_mode == 11) {
    float mask = 1.0 - smoothstep(e - 0.055, e + 0.055, uv.y);
    outColor = mix(a, b, mask);
    return;
  }
  // 12: circleopen (soft feathered)
  if (u_mode == 12) {
    vec2 d = (uv - 0.5) * vec2(u_aspect, 1.0);
    float maxR = length(vec2(0.5 * u_aspect, 0.5)) * 1.1;
    float r = e * maxR;
    float mask = 1.0 - smoothstep(r - 0.06, r + 0.06, length(d));
    outColor = mix(a, b, mask);
    return;
  }
  // 13: circleclose (soft feathered)
  if (u_mode == 13) {
    vec2 d = (uv - 0.5) * vec2(u_aspect, 1.0);
    float maxR = length(vec2(0.5 * u_aspect, 0.5)) * 1.1;
    float r = (1.0 - e) * maxR;
    float mask = 1.0 - smoothstep(r - 0.06, r + 0.06, length(d));
    outColor = mix(b, a, mask);
    return;
  }
  // 14: radial (soft feathered)
  if (u_mode == 14) {
    vec2 d = uv - 0.5;
    float ang = atan(d.y, d.x) + 1.5707963;
    if (ang < 0.0) ang += 6.2831853;
    float frac = ang / 6.2831853;
    float mask = 1.0 - smoothstep(e - 0.035, e + 0.035, frac);
    outColor = mix(a, b, mask);
    return;
  }
  // 15: zoomin
  if (u_mode == 15) {
    float sA = 1.0 + e * 0.55;
    vec2 uvA = (uv - 0.5) / sA + 0.5;
    outColor = mix(sampleClamped(u_from, uvA), b, s);
    return;
  }
  // 16: pixelize (true GPU mosaic!)
  if (u_mode == 16) {
    float amt = sin(p * 3.14159265);
    float cells = mix(420.0, 22.0, amt);
    vec2 grid = vec2(cells * u_aspect, cells);
    vec2 puv = (floor(uv * grid) + 0.5) / grid;
    outColor = mix(texture(u_from, puv), texture(u_to, puv), s);
    return;
  }
  // 17: distance
  if (u_mode == 17) {
    vec2 uvA = (uv - 0.5) / max(0.2, 1.0 - e * 0.22) + 0.5;
    vec2 uvB = (uv - 0.5) / (1.22 - e * 0.22) + 0.5;
    outColor = mix(sampleClamped(u_from, uvA), sampleClamped(u_to, uvB), s);
    return;
  }
  // 18: horzopen (soft feathered)
  if (u_mode == 18) {
    float dist = abs(uv.x - 0.5) * 2.0;
    float mask = 1.0 - smoothstep(e - 0.055, e + 0.055, dist);
    outColor = mix(a, b, mask);
    return;
  }
  // 19: vertopen (soft feathered)
  if (u_mode == 19) {
    float dist = abs(uv.y - 0.5) * 2.0;
    float mask = 1.0 - smoothstep(e - 0.055, e + 0.055, dist);
    outColor = mix(a, b, mask);
    return;
  }

  outColor = mix(a, b, s);
}
`;

const GPU_TRANSITION_MODE: Partial<Record<TransitionType, number>> = {
  fade: 0,
  dissolve: 0,
  fadeblack: 1,
  fadewhite: 2,
  fadegrays: 3,
  slideleft: 4,
  smoothleft: 4,
  slideright: 5,
  smoothright: 5,
  slideup: 6,
  smoothup: 6,
  slidedown: 7,
  smoothdown: 7,
  wipeleft: 8,
  wiperight: 9,
  wipeup: 10,
  wipedown: 11,
  circleopen: 12,
  circleclose: 13,
  radial: 14,
  zoomin: 15,
  pixelize: 16,
  distance: 17,
  horzopen: 18,
  vertopen: 19,
};

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn('[WebGLCompositor] Shader compile failed:', gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function linkProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.warn('[WebGLCompositor] Program link failed:', gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export class WebGLCompositor {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private gradeProg: WebGLProgram | null = null;
  private transProg: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private texA: WebGLTexture | null = null;
  private texB: WebGLTexture | null = null;
  private ready = false;
  public rendererName = 'Canvas2D';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.init();
  }

  private init(): void {
    try {
      this.canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.ready = false;
      });
      this.canvas.addEventListener('webglcontextrestored', () => {
        this.init();
      });
      const gl = this.canvas.getContext('webgl2', {
        alpha: true,
        premultipliedAlpha: true,
        antialias: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      if (!gl) return;

      const gradeProg = linkProgram(gl, VERT_SRC, GRADE_FRAG_SRC);
      const transProg = linkProgram(gl, VERT_SRC, TRANS_FRAG_SRC);
      if (!gradeProg || !transProg) return;

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      const makeTex = () => {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        return t;
      };

      this.texA = makeTex();
      this.texB = makeTex();
      this.gl = gl;
      this.gradeProg = gradeProg;
      this.transProg = transProg;
      this.vao = vao;
      this.ready = true;

      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      this.rendererName = dbg
        ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'WebGL2 GPU')
        : 'WebGL2 GPU';
    } catch {
      this.ready = false;
    }
  }

  public isAvailable(): boolean {
    return this.ready && this.gl !== null && !this.gl.isContextLost();
  }

  public supportsTransition(type: TransitionType): boolean {
    return this.isAvailable() && GPU_TRANSITION_MODE[type] !== undefined;
  }

  public gradeSource(
    source: TexImageSource,
    w: number,
    h: number,
    clip: VideoClip
  ): HTMLCanvasElement | null {
    const gl = this.gl;
    if (!this.isAvailable() || !gl || !this.gradeProg || !this.texA || !this.vao) return null;
    if ((clip.blur ?? 0) > 0.1 && !clip.chromaKey?.enabled && !clip.proGrade?.enabled) return null;

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.gradeProg);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_tex'), 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_brightness'), clip.brightness || 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_contrast'), clip.contrast ?? 1);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_saturation'), clip.saturation ?? 1);
    gl.uniform1f(
      gl.getUniformLocation(this.gradeProg, 'u_sepia'),
      Math.max(0, Math.min(1, clip.sepia ?? (clip.colorPreset === 'vintage' ? 0.38 : 0)))
    );
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_hueRad'), ((clip.hue ?? 0) * Math.PI) / 180);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_invert'), clip.invert ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_vignette'), clip.vignette || 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_opacity'), 1);

    // Chroma Key uniforms
    const ck = clip.chromaKey;
    const { r: ckR, g: ckG, b: ckB } = parseChromaHex(ck?.colorHex);
    const ckMode = ck?.mode === 'blue' ? 1 : ck?.mode === 'black' ? 2 : ck?.mode === 'custom' ? 3 : 0;

    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_ckEnabled'), ck?.enabled ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_ckMode'), ckMode);
    gl.uniform3f(gl.getUniformLocation(this.gradeProg, 'u_ckColor'), ckR, ckG, ckB);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_ckSimilarity'), ck?.similarity ?? 0.34);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_ckSmoothness'), ck?.smoothness ?? 0.14);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_ckSpill'), ck?.spillSuppression ?? 0.55);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_ckFeather'), Math.max(0, Math.min(1, ck?.edgeFeather ?? 0.06)));
    gl.uniform2f(gl.getUniformLocation(this.gradeProg, 'u_texelSize'), 1 / Math.max(1, w), 1 / Math.max(1, h));
    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_ckInvertMask'), ck?.invertMask ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_ckShowMask'), ck?.showMask ? 1 : 0);

    // Pro Color Grading uniforms
    const pg = clip.proGrade;
    gl.uniform1i(gl.getUniformLocation(this.gradeProg, 'u_pgEnabled'), pg?.enabled ? 1 : 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgExposure'), pg?.exposure ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgTemp'), pg?.temperature ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgTint'), pg?.tint ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgHighlights'), pg?.highlights ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgShadows'), pg?.shadows ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgWhites'), pg?.whites ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgBlacks'), pg?.blacks ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgVibrance'), pg?.vibrance ?? 0);
    gl.uniform3f(
      gl.getUniformLocation(this.gradeProg, 'u_pgLift'),
      (pg?.lift.r ?? 0) + (pg?.lift.master ?? 0),
      (pg?.lift.g ?? 0) + (pg?.lift.master ?? 0),
      (pg?.lift.b ?? 0) + (pg?.lift.master ?? 0)
    );
    gl.uniform3f(
      gl.getUniformLocation(this.gradeProg, 'u_pgGamma'),
      (pg?.gamma.r ?? 0) + (pg?.gamma.master ?? 0),
      (pg?.gamma.g ?? 0) + (pg?.gamma.master ?? 0),
      (pg?.gamma.b ?? 0) + (pg?.gamma.master ?? 0)
    );
    gl.uniform3f(
      gl.getUniformLocation(this.gradeProg, 'u_pgGain'),
      (pg?.gain.r ?? 0) + (pg?.gain.master ?? 0),
      (pg?.gain.g ?? 0) + (pg?.gain.master ?? 0),
      (pg?.gain.b ?? 0) + (pg?.gain.master ?? 0)
    );
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgCurveBlack'), pg?.curveBlack ?? 0);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgCurveMid'), pg?.curveMid ?? 0.5);
    gl.uniform1f(gl.getUniformLocation(this.gradeProg, 'u_pgCurveWhite'), pg?.curveWhite ?? 1);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  public renderTransition(
    fromCanvas: HTMLCanvasElement,
    toCanvas: HTMLCanvasElement,
    w: number,
    h: number,
    type: TransitionType,
    progress: number
  ): HTMLCanvasElement | null {
    const gl = this.gl;
    const mode = GPU_TRANSITION_MODE[type];
    if (
      !this.isAvailable() ||
      mode === undefined ||
      !gl ||
      !this.transProg ||
      !this.texA ||
      !this.texB ||
      !this.vao
    ) {
      return null;
    }

    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }

    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.clearColor(0.035, 0.035, 0.043, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.transProg);
    gl.bindVertexArray(this.vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texA);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fromCanvas);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texB);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, toCanvas);

    gl.uniform1i(gl.getUniformLocation(this.transProg, 'u_from'), 0);
    gl.uniform1i(gl.getUniformLocation(this.transProg, 'u_to'), 1);
    gl.uniform1f(gl.getUniformLocation(this.transProg, 'u_progress'), Math.max(0, Math.min(1, progress)));
    gl.uniform1f(gl.getUniformLocation(this.transProg, 'u_aspect'), w / Math.max(1, h));
    gl.uniform1i(gl.getUniformLocation(this.transProg, 'u_mode'), mode);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return this.canvas;
  }

  public dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    if (this.gradeProg) gl.deleteProgram(this.gradeProg);
    if (this.transProg) gl.deleteProgram(this.transProg);
    if (this.texA) gl.deleteTexture(this.texA);
    if (this.texB) gl.deleteTexture(this.texB);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.gl = null;
    this.ready = false;
  }
}

export function parseChromaHex(hex?: string): { r: number; g: number; b: number } {
  const clean = (hex || '#00c853').replace(/[^0-9a-fA-F]/g, '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.length === 6 ? clean : '00c853';
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return { r: 0, g: 0.784, b: 0.325 };
  return { r: ((num >> 16) & 255) / 255, g: ((num >> 8) & 255) / 255, b: (num & 255) / 255 };
}

function smoothstepJS(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function computeChromaKeyMask(
  r: number,
  g: number,
  b: number,
  mode: 'green' | 'blue' | 'black' | 'custom',
  keyR: number,
  keyG: number,
  keyB: number,
  similarity: number,
  smoothness: number,
  edgeFeather: number
): number {
  if (mode === 'black') {
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lo = Math.max(0, similarity * 0.85);
    const hi = lo + Math.max(0.015, smoothness * 0.65 + edgeFeather * 0.2);
    return smoothstepJS(lo, hi, luma);
  }
  const pcb = -0.168736 * r - 0.331264 * g + 0.5 * b;
  const pcr = 0.5 * r - 0.418688 * g - 0.081312 * b;
  const kcb = -0.168736 * keyR - 0.331264 * keyG + 0.5 * keyB;
  const kcr = 0.5 * keyR - 0.418688 * keyG - 0.081312 * keyB;
  const distC = Math.hypot(pcb - kcb, pcr - kcr);
  const distRgb = Math.hypot(r - keyR, g - keyG, b - keyB) * 0.55;
  const dist = distC * 0.88 + distRgb * 0.12;
  const lo = Math.max(0.008, similarity * 0.55);
  const hi = lo + Math.max(0.015, smoothness * 0.45 + edgeFeather * 0.18);
  return smoothstepJS(lo, hi, dist);
}

export function applyCanvas2DChromaKey(
  source: CanvasImageSource,
  w: number,
  h: number,
  ck: NonNullable<VideoClip['chromaKey']>,
  scratchCanvas: HTMLCanvasElement
): HTMLCanvasElement | null {
  try {
    const cw = Math.max(1, Math.round(w));
    const ch = Math.max(1, Math.round(h));
    if (scratchCanvas.width !== cw || scratchCanvas.height !== ch) {
      scratchCanvas.width = cw;
      scratchCanvas.height = ch;
    }
    const sctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx) return null;
    sctx.clearRect(0, 0, cw, ch);
    sctx.drawImage(source, 0, 0, cw, ch);
    const img = sctx.getImageData(0, 0, cw, ch);
    const data = img.data;
    const mode = ck.mode || 'green';
    const { r: kr, g: kg, b: kb } = parseChromaHex(ck.colorHex);
    const sim = ck.similarity ?? 0.34;
    const smooth = ck.smoothness ?? 0.14;
    const feather = Math.max(0, Math.min(1, ck.edgeFeather ?? 0.06));
    const spill = ck.spillSuppression ?? 0.55;
    const invert = Boolean(ck.invertMask);
    const showMask = Boolean(ck.showMask);
    const isGreenSpill = mode === 'green' || (mode === 'custom' && kg > kr && kg > kb);
    const isBlueSpill = mode === 'blue' || (mode === 'custom' && kb > kr && kb > kg);

    const maskBuf = feather > 0.01 ? new Float32Array(cw * ch) : null;
    for (let p = 0; p < cw * ch; p++) {
      const i = p * 4;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      let m = computeChromaKeyMask(r, g, b, mode, kr, kg, kb, sim, smooth, feather);
      if (maskBuf) {
        maskBuf[p] = m;
      } else {
        if (invert) m = 1 - m;
        if (spill > 0.01 && mode !== 'black') {
          if (isGreenSpill) {
            const excess = Math.max(0, g - 0.5 * (r + b));
            data[i + 1] = Math.round(Math.max(0, Math.min(1, g - excess * spill * 0.88)) * 255);
          } else if (isBlueSpill) {
            const excess = Math.max(0, b - 0.5 * (r + g));
            data[i + 2] = Math.round(Math.max(0, Math.min(1, b - excess * spill * 0.88)) * 255);
          }
        }
        if (showMask) {
          const v = Math.round(m * 255);
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
          data[i + 3] = 255;
        } else {
          data[i + 3] = Math.round(data[i + 3] * m);
        }
      }
    }

    if (maskBuf) {
      const step = Math.max(1, Math.round(1 + feather * 4.5));
      const mixAmt = Math.min(1, feather * 1.15);
      for (let y = 0; y < ch; y++) {
        const y0 = Math.max(0, y - step) * cw;
        const y1 = Math.min(ch - 1, y + step) * cw;
        for (let x = 0; x < cw; x++) {
          const p = y * cw + x;
          const x0 = Math.max(0, x - step);
          const x1 = Math.min(cw - 1, x + step);
          const center = maskBuf[p];
          const avg = (center * 2 + maskBuf[y0 + x0] + maskBuf[y0 + x1] + maskBuf[y1 + x0] + maskBuf[y1 + x1]) / 6;
          let m = center + (avg - center) * mixAmt;
          if (invert) m = 1 - m;
          const i = p * 4;
          const r = data[i] / 255;
          const g = data[i + 1] / 255;
          const b = data[i + 2] / 255;
          if (spill > 0.01 && mode !== 'black') {
            if (isGreenSpill) {
              const excess = Math.max(0, g - 0.5 * (r + b));
              data[i + 1] = Math.round(Math.max(0, Math.min(1, g - excess * spill * 0.88)) * 255);
            } else if (isBlueSpill) {
              const excess = Math.max(0, b - 0.5 * (r + g));
              data[i + 2] = Math.round(Math.max(0, Math.min(1, b - excess * spill * 0.88)) * 255);
            }
          }
          if (showMask) {
            const v = Math.round(m * 255);
            data[i] = v;
            data[i + 1] = v;
            data[i + 2] = v;
            data[i + 3] = 255;
          } else {
            data[i + 3] = Math.round(data[i + 3] * m);
          }
        }
      }
    }

    sctx.putImageData(img, 0, 0);
    return scratchCanvas;
  } catch {
    return null;
  }
}

export function detectWebGL2Info(): { supported: boolean; renderer: string } {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return { supported: false, renderer: 'Nicht verfügbar (Canvas2D Fallback)' };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'WebGL2 GPU')
      : 'WebGL2 GPU';
    const loseExt = gl.getExtension('WEBGL_lose_context');
    loseExt?.loseContext();
    return { supported: true, renderer };
  } catch {
    return { supported: false, renderer: 'Nicht verfügbar (Canvas2D Fallback)' };
  }
}
