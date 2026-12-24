import type { AudioFxSettings } from '../types';

export function hasActiveAudioFx(fx?: AudioFxSettings): boolean {
  if (!fx) return false;
  return (
    Math.abs(fx.pan || 0) > 0.02 ||
    Math.abs(fx.bass || 0) > 0.15 ||
    Math.abs(fx.mid || 0) > 0.15 ||
    Math.abs(fx.treble || 0) > 0.15 ||
    Math.abs(fx.pitch || 0) > 0.1 ||
    Boolean(fx.compressor) ||
    Boolean(fx.voiceEnhance) ||
    Boolean(fx.highPass) ||
    (fx.echo || 0) > 0.02 ||
    (fx.reverb || 0) > 0.02 ||
    (fx.denoise || 0) > 0.02 ||
    (fx.deesser || 0) > 0.02
  );
}

/**
 * Generates a natural stereo room impulse response for algorithmic reverb
 * without external audio assets.
 */
function createImpulseResponse(ctx: AudioContext, durationSec = 1.6, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * durationSec));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.pow(1 - i / length, decay);
      // Lightly low-passed noise gives a warmer studio room tail
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.25 * white) / 1.25;
      data[i] = lastOut * env * 1.4;
    }
  }
  return buffer;
}

/**
 * Creates a looping sawtooth modulation buffer (0 -> 1 or 1 -> 0) and matching
 * cosine-squared Hann fade window for click-free dual-delay pitch shifting.
 */
function createPitchModBuffers(ctx: AudioContext, windowSec = 0.085): {
  rampUp: AudioBuffer;
  rampDown: AudioBuffer;
  hannA: AudioBuffer;
  hannB: AudioBuffer;
} {
  const rate = ctx.sampleRate;
  const len = Math.max(256, Math.floor(rate * windowSec));
  const rampUp = ctx.createBuffer(1, len, rate);
  const rampDown = ctx.createBuffer(1, len, rate);
  const hannA = ctx.createBuffer(1, len, rate);
  const hannB = ctx.createBuffer(1, len, rate);

  const upData = rampUp.getChannelData(0);
  const downData = rampDown.getChannelData(0);
  const aData = hannA.getChannelData(0);
  const bData = hannB.getChannelData(0);

  for (let i = 0; i < len; i++) {
    const p = i / len;
    const pB = (p + 0.5) % 1;
    upData[i] = p;
    downData[i] = 1 - p;
    // Hann crossfade envelope peaks in middle of each grain and hits 0 at wrap seam
    aData[i] = 0.5 * (1 - Math.cos(2 * Math.PI * p));
    bData[i] = 0.5 * (1 - Math.cos(2 * Math.PI * pB));
  }

  return { rampUp, rampDown, hannA, hannB };
}

interface ClipAudioChain {
  source: MediaElementAudioSourceNode;
  hp: BiquadFilterNode;
  denoiseHp: BiquadFilterNode;
  denoiseLp: BiquadFilterNode;
  bass: BiquadFilterNode;
  mid: BiquadFilterNode;
  treble: BiquadFilterNode;
  voiceCut: BiquadFilterNode;
  voiceBoost: BiquadFilterNode;
  deesser: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  compMakeup: GainNode;
  dryPitchGain: GainNode;
  wetPitchGain: GainNode;
  pitchDelayA: DelayNode;
  pitchDelayB: DelayNode;
  pitchModGainA: GainNode;
  pitchModGainB: GainNode;
  pitchFadeA: GainNode;
  pitchFadeB: GainNode;
  pitchBus: GainNode;
  echoDelay: DelayNode;
  echoFeedback: GainNode;
  echoWet: GainNode;
  reverbConvolver: ConvolverNode;
  reverbWet: GainNode;
  panner: StereoPannerNode;
  outGain: GainNode;
  analyser: AnalyserNode;
  pitchStarted: boolean;
  pitchRampSrc?: AudioBufferSourceNode;
  pitchRampSrcB?: AudioBufferSourceNode;
  pitchFadeSrcA?: AudioBufferSourceNode;
  pitchFadeSrcB?: AudioBufferSourceNode;
  lastPitchSemi: number;
  pitchDirection: 1 | -1 | 0;
  fftBuf: Uint8Array<ArrayBuffer>;
}

const PITCH_WINDOW_SEC = 0.085;

/**
 * Shared real-time Web Audio FX processor for HTMLMediaElement previews.
 * Only attaches to an element when AudioContext is genuinely running AND the clip
 * has active Audio FX, so native playback is never silenced by autoplay policies.
 */
export class LiveAudioFxManager {
  private ctx: AudioContext | null = null;
  private impulse: AudioBuffer | null = null;
  private pitchBuffers: ReturnType<typeof createPitchModBuffers> | null = null;
  private chains = new WeakMap<HTMLMediaElement, ClipAudioChain>();
  private activeChains = new Set<ClipAudioChain>();

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  public isRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  public isAttached(el: HTMLMediaElement): boolean {
    return this.chains.has(el);
  }

  private getOrCreateChain(el: HTMLMediaElement): ClipAudioChain | null {
    const existing = this.chains.get(el);
    if (existing) return existing;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return null;

    try {
      if (!this.impulse) this.impulse = createImpulseResponse(ctx, 1.5, 2.5);
      if (!this.pitchBuffers) this.pitchBuffers = createPitchModBuffers(ctx, PITCH_WINDOW_SEC);

      const source = ctx.createMediaElementSource(el);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 10;
      hp.Q.value = 0.7;

      const denoiseHp = ctx.createBiquadFilter();
      denoiseHp.type = 'highpass';
      denoiseHp.frequency.value = 10;
      denoiseHp.Q.value = 0.7;

      const denoiseLp = ctx.createBiquadFilter();
      denoiseLp.type = 'lowpass';
      denoiseLp.frequency.value = 20000;
      denoiseLp.Q.value = 0.65;

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 120;
      bass.gain.value = 0;

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1200;
      mid.Q.value = 1.0;
      mid.gain.value = 0;

      const treble = ctx.createBiquadFilter();
      treble.type = 'highshelf';
      treble.frequency.value = 7500;
      treble.gain.value = 0;

      const voiceCut = ctx.createBiquadFilter();
      voiceCut.type = 'peaking';
      voiceCut.frequency.value = 240;
      voiceCut.Q.value = 1.2;
      voiceCut.gain.value = 0;

      const voiceBoost = ctx.createBiquadFilter();
      voiceBoost.type = 'peaking';
      voiceBoost.frequency.value = 3200;
      voiceBoost.Q.value = 1.0;
      voiceBoost.gain.value = 0;

      const deesser = ctx.createBiquadFilter();
      deesser.type = 'peaking';
      deesser.frequency.value = 6500;
      deesser.Q.value = 2.6;
      deesser.gain.value = 0;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = 0;
      comp.knee.value = 12;
      comp.ratio.value = 1;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;

      const compMakeup = ctx.createGain();
      compMakeup.gain.value = 1;

      // Dual-delay pitch shifter (parallel with dry path)
      const dryPitchGain = ctx.createGain();
      dryPitchGain.gain.value = 1;
      const wetPitchGain = ctx.createGain();
      wetPitchGain.gain.value = 0;

      const pitchDelayA = ctx.createDelay(0.25);
      const pitchDelayB = ctx.createDelay(0.25);
      pitchDelayA.delayTime.value = 0.02;
      pitchDelayB.delayTime.value = 0.02;

      const pitchModGainA = ctx.createGain();
      const pitchModGainB = ctx.createGain();
      pitchModGainA.gain.value = 0;
      pitchModGainB.gain.value = 0;

      const pitchFadeA = ctx.createGain();
      const pitchFadeB = ctx.createGain();
      pitchFadeA.gain.value = 0;
      pitchFadeB.gain.value = 0;

      const pitchBus = ctx.createGain();
      pitchBus.gain.value = 1;

      // Echo & Reverb sends
      const echoDelay = ctx.createDelay(1.0);
      echoDelay.delayTime.value = 0.28;
      const echoFeedback = ctx.createGain();
      echoFeedback.gain.value = 0.36;
      const echoWet = ctx.createGain();
      echoWet.gain.value = 0;

      const reverbConvolver = ctx.createConvolver();
      reverbConvolver.buffer = this.impulse;
      const reverbWet = ctx.createGain();
      reverbWet.gain.value = 0;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      const outGain = ctx.createGain();
      outGain.gain.value = 1;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.72;

      // Serial EQ & Dynamics chain
      source.connect(hp);
      hp.connect(denoiseHp);
      denoiseHp.connect(denoiseLp);
      denoiseLp.connect(bass);
      bass.connect(mid);
      mid.connect(treble);
      treble.connect(voiceCut);
      voiceCut.connect(voiceBoost);
      voiceBoost.connect(deesser);
      deesser.connect(comp);
      comp.connect(compMakeup);

      // Dry / Pitch Shifter split
      compMakeup.connect(dryPitchGain);
      dryPitchGain.connect(pitchBus);

      compMakeup.connect(pitchDelayA);
      compMakeup.connect(pitchDelayB);
      pitchDelayA.connect(pitchFadeA);
      pitchDelayB.connect(pitchFadeB);
      pitchFadeA.connect(wetPitchGain);
      pitchFadeB.connect(wetPitchGain);
      wetPitchGain.connect(pitchBus);

      pitchModGainA.connect(pitchDelayA.delayTime);
      pitchModGainB.connect(pitchDelayB.delayTime);

      // Dry + Echo + Reverb -> Pan -> Gain -> Analyser -> Destination
      pitchBus.connect(panner);

      pitchBus.connect(echoDelay);
      echoDelay.connect(echoFeedback);
      echoFeedback.connect(echoDelay);
      echoDelay.connect(echoWet);
      echoWet.connect(panner);

      pitchBus.connect(reverbConvolver);
      reverbConvolver.connect(reverbWet);
      reverbWet.connect(panner);

      panner.connect(outGain);
      outGain.connect(analyser);
      analyser.connect(ctx.destination);

      const chain: ClipAudioChain = {
        source,
        hp,
        denoiseHp,
        denoiseLp,
        bass,
        mid,
        treble,
        voiceCut,
        voiceBoost,
        deesser,
        comp,
        compMakeup,
        dryPitchGain,
        wetPitchGain,
        pitchDelayA,
        pitchDelayB,
        pitchModGainA,
        pitchModGainB,
        pitchFadeA,
        pitchFadeB,
        pitchBus,
        echoDelay,
        echoFeedback,
        echoWet,
        reverbConvolver,
        reverbWet,
        panner,
        outGain,
        analyser,
        pitchStarted: false,
        lastPitchSemi: 0,
        pitchDirection: 0,
        fftBuf: new Uint8Array(analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>,
      };

      this.chains.set(el, chain);
      this.activeChains.add(chain);
      return chain;
    } catch {
      return null;
    }
  }

  private updatePitchModulator(chain: ClipAudioChain, semitones: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.pitchBuffers) return;
    const clamped = Math.max(-6, Math.min(6, semitones));
    const ratio = Math.pow(2, clamped / 12);
    const shiftRate = ratio - 1;
    const isActive = Math.abs(clamped) > 0.08;
    const now = ctx.currentTime;

    if (!isActive) {
      chain.dryPitchGain.gain.setTargetAtTime(1, now, 0.02);
      chain.wetPitchGain.gain.setTargetAtTime(0, now, 0.02);
      chain.lastPitchSemi = 0;
      return;
    }

    const dir: 1 | -1 = shiftRate > 0 ? -1 : 1; // delay decreasing raises pitch; increasing lowers pitch
    const speedHz = Math.abs(shiftRate) / PITCH_WINDOW_SEC;
    const playbackRate = Math.max(0.05, speedHz * PITCH_WINDOW_SEC);

    if (!chain.pitchStarted || chain.pitchDirection !== dir) {
      try {
        chain.pitchRampSrc?.stop();
        chain.pitchRampSrcB?.stop();
        chain.pitchFadeSrcA?.stop();
        chain.pitchFadeSrcB?.stop();
      } catch {
        // ignore
      }

      const rampSrc = ctx.createBufferSource();
      rampSrc.buffer = dir < 0 ? this.pitchBuffers.rampDown : this.pitchBuffers.rampUp;
      rampSrc.loop = true;
      rampSrc.playbackRate.value = playbackRate;

      const fadeSrcA = ctx.createBufferSource();
      fadeSrcA.buffer = this.pitchBuffers.hannA;
      fadeSrcA.loop = true;
      fadeSrcA.playbackRate.value = playbackRate;

      const fadeSrcB = ctx.createBufferSource();
      fadeSrcB.buffer = this.pitchBuffers.hannB;
      fadeSrcB.loop = true;
      fadeSrcB.playbackRate.value = playbackRate;

      try {
        chain.pitchModGainA.disconnect();
        chain.pitchModGainB.disconnect();
      } catch {
        // ignore
      }
      // Phase-offset B by reusing ramp buffer offset at half window
      rampSrc.connect(chain.pitchModGainA);
      chain.pitchModGainA.connect(chain.pitchDelayA.delayTime);
      chain.pitchModGainA.gain.value = PITCH_WINDOW_SEC;

      const rampSrcB = ctx.createBufferSource();
      rampSrcB.buffer = dir < 0 ? this.pitchBuffers.rampDown : this.pitchBuffers.rampUp;
      rampSrcB.loop = true;
      rampSrcB.playbackRate.value = playbackRate;
      rampSrcB.connect(chain.pitchModGainB);
      chain.pitchModGainB.connect(chain.pitchDelayB.delayTime);
      chain.pitchModGainB.gain.value = PITCH_WINDOW_SEC;

      chain.pitchFadeA.gain.value = 0;
      chain.pitchFadeB.gain.value = 0;
      fadeSrcA.connect(chain.pitchFadeA.gain);
      fadeSrcB.connect(chain.pitchFadeB.gain);

      const startAt = ctx.currentTime + 0.005;
      rampSrc.start(startAt, 0);
      rampSrcB.start(startAt, PITCH_WINDOW_SEC * 0.5);
      fadeSrcA.start(startAt, 0);
      fadeSrcB.start(startAt, 0);

      chain.pitchRampSrc = rampSrc;
      chain.pitchRampSrcB = rampSrcB;
      chain.pitchFadeSrcA = fadeSrcA;
      chain.pitchFadeSrcB = fadeSrcB;
      chain.pitchStarted = true;
      chain.pitchDirection = dir;
    } else if (Math.abs(chain.lastPitchSemi - clamped) > 0.05) {
      if (chain.pitchRampSrc) chain.pitchRampSrc.playbackRate.setTargetAtTime(playbackRate, now, 0.02);
      if (chain.pitchRampSrcB) chain.pitchRampSrcB.playbackRate.setTargetAtTime(playbackRate, now, 0.02);
      if (chain.pitchFadeSrcA) chain.pitchFadeSrcA.playbackRate.setTargetAtTime(playbackRate, now, 0.02);
      if (chain.pitchFadeSrcB) chain.pitchFadeSrcB.playbackRate.setTargetAtTime(playbackRate, now, 0.02);
    }

    chain.dryPitchGain.gain.setTargetAtTime(0, now, 0.02);
    chain.wetPitchGain.gain.setTargetAtTime(1.0, now, 0.02);
    chain.lastPitchSemi = clamped;
  }

  /**
   * Applies live Audio FX settings & volume gain to an HTMLMediaElement.
   * Returns true if the element is routed through Web Audio (so native el.volume should stay 1).
   */
  public apply(
    el: HTMLMediaElement,
    fx: AudioFxSettings | undefined,
    linearVolume: number,
    muted: boolean
  ): boolean {
    const needsFx = hasActiveAudioFx(fx);
    const alreadyAttached = this.chains.has(el);

    if (!alreadyAttached && !needsFx) {
      return false;
    }

    if (!alreadyAttached && !muted) {
      this.unlock();
    }

    const chain = alreadyAttached ? this.chains.get(el)! : this.getOrCreateChain(el);
    if (!chain || !this.ctx) {
      return false;
    }

    const now = this.ctx.currentTime;
    const f = fx;

    chain.hp.frequency.setTargetAtTime(f?.highPass ? 105 : 10, now, 0.02);

    const dn = Math.max(0, Math.min(1, f?.denoise || 0));
    chain.denoiseHp.frequency.setTargetAtTime(dn > 0.02 ? 80 + dn * 120 : 10, now, 0.03);
    chain.denoiseLp.frequency.setTargetAtTime(dn > 0.02 ? 19000 - dn * 11000 : 20000, now, 0.03);

    chain.bass.gain.setTargetAtTime(Math.max(-12, Math.min(12, f?.bass || 0)), now, 0.02);
    chain.mid.gain.setTargetAtTime(Math.max(-12, Math.min(12, f?.mid || 0)), now, 0.02);
    chain.treble.gain.setTargetAtTime(Math.max(-12, Math.min(12, f?.treble || 0)), now, 0.02);

    chain.voiceCut.gain.setTargetAtTime(f?.voiceEnhance ? -3.2 : 0, now, 0.02);
    chain.voiceBoost.gain.setTargetAtTime(f?.voiceEnhance ? 5.2 : 0, now, 0.02);

    const ds = Math.max(0, Math.min(1, f?.deesser || 0));
    chain.deesser.gain.setTargetAtTime(ds > 0.02 ? -ds * 11 : 0, now, 0.02);

    if (f?.compressor) {
      chain.comp.threshold.setTargetAtTime(-22, now, 0.02);
      chain.comp.ratio.setTargetAtTime(5.5, now, 0.02);
      chain.compMakeup.gain.setTargetAtTime(1.42, now, 0.02);
    } else {
      chain.comp.threshold.setTargetAtTime(0, now, 0.02);
      chain.comp.ratio.setTargetAtTime(1, now, 0.02);
      chain.compMakeup.gain.setTargetAtTime(1, now, 0.02);
    }

    this.updatePitchModulator(chain, f?.pitch || 0);

    const echoAmt = Math.max(0, Math.min(1, f?.echo || 0));
    chain.echoWet.gain.setTargetAtTime(echoAmt * 0.62, now, 0.025);
    chain.echoFeedback.gain.setTargetAtTime(echoAmt > 0.02 ? 0.25 + echoAmt * 0.35 : 0, now, 0.025);

    const revAmt = Math.max(0, Math.min(1, f?.reverb || 0));
    chain.reverbWet.gain.setTargetAtTime(revAmt * 0.85, now, 0.03);

    chain.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, f?.pan || 0)), now, 0.02);
    chain.outGain.gain.setTargetAtTime(muted ? 0 : Math.max(0, Math.min(3, linearVolume)), now, 0.015);

    return true;
  }

  /**
   * Returns a live RMS level (0..1) if the given element is routed through Web Audio FX.
   */
  public getLiveLevel(el: HTMLMediaElement): number | null {
    const chain = this.chains.get(el);
    if (!chain || !this.isRunning()) return null;
    chain.analyser.getByteFrequencyData(chain.fftBuf);
    let sum = 0;
    for (let i = 0; i < chain.fftBuf.length; i++) sum += chain.fftBuf[i];
    return Math.min(1, (sum / Math.max(1, chain.fftBuf.length)) / 140);
  }

  public dispose(): void {
    this.activeChains.forEach((chain) => {
      try {
        chain.pitchRampSrc?.stop();
        chain.pitchRampSrcB?.stop();
        chain.pitchFadeSrcA?.stop();
        chain.pitchFadeSrcB?.stop();
        chain.source.disconnect();
        chain.outGain.disconnect();
        chain.analyser.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeChains.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.impulse = null;
    this.pitchBuffers = null;
  }
}
