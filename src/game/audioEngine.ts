import { getSoundtrackTargetVolume } from './restorationLogic';
import type { GamePhase, ToolId } from './types';

export const SOUNDTRACK_URL =
  '/assets/aistudio/Y2Mate.is_-_Idle_Miner_Tycoon_NEW_OST_2__Ice_Continent_Theme_46bcce08.mp3';

export interface SurfaceAudioState {
  tool: ToolId;
  isDown: boolean;
  speedPxPerSec: number;
  /** 0..1 physical contact with the metal object (stays >0 even on 100% clean steel) */
  surfaceContact: number;
  /** 0..1 amount of crust/rust/tarnish/dots under the tool */
  rustRatio: number;
  /** 0..1 amount of exposed clean/whitish/polished steel under the tool */
  shineRatio: number;
  /** 0..1 hard dry crust resistance */
  resistanceRatio: number;
  /** 0..1 extra transient energy when actively removing corrosion */
  activeRemoval: number;
}

/**
 * Procedural ASMR Sound Engine built on the Web Audio API.
 * Uses 3 parallel synthesis layers (Rust Grit, Clean/Shiny Surface Body, and
 * Metallic Harmonic Resonance + Bristle/Laser Modulation) so every tool sounds
 * crisp and abrasive on heavy rust, then morphs smoothly into bold, metallic
 * clean-steel foley as the surface turns bright and shiny.
 */
export class AsmrAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private pinkBuffer: AudioBuffer | null = null;
  private gritBuffer: AudioBuffer | null = null;

  // Bus 1: Rust / Grit / High-frequency abrasive layer
  private rustSource: AudioBufferSourceNode | null = null;
  private rustFilter: BiquadFilterNode | null = null;
  private rustGain: GainNode | null = null;

  // Bus 2: Bold Clean / Shiny surface friction body layer
  private shineSource: AudioBufferSourceNode | null = null;
  private shineFilter: BiquadFilterNode | null = null;
  private shineGain: GainNode | null = null;

  // Bus 3: Metallic resonance / brush-tine shimmer / laser hum oscillators
  private toneOsc1: OscillatorNode | null = null;
  private toneOsc2: OscillatorNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private toneGain: GainNode | null = null;

  // Sub-LFO for rhythmic wire-brush bristle shimmer & laser pulse
  private modOsc: OscillatorNode | null = null;
  private modDepthGain: GainNode | null = null;

  private muted = false;
  private lastBurstTime = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        mute ? 0 : 0.48,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  public ensureInitialized(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master warm compressor + gain so sounds stay bold yet velvet-smooth
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 16;
      compressor.ratio.value = 3.2;
      compressor.attack.value = 0.008;
      compressor.release.value = 0.14;
      this.compressor = compressor;

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.muted ? 0 : 0.48;

      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // 1. 3-second seamless warm pink-noise buffer (body, cloth, clean steel friction)
      const len = ctx.sampleRate * 3;
      const pinkBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const pinkData = pinkBuf.getChannelData(0);
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
      this.pinkBuffer = pinkBuf;

      // 2. 3-second seamless crisp micro-grit noise buffer (rust crunch, wire bristle zing)
      const gritBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const gritData = gritBuf.getChannelData(0);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        // Slight high-pass tilt + occasional grain spike for tactile crunch
        const spike = Math.random() < 0.035 ? (Math.random() - 0.5) * 0.95 : 0;
        gritData[i] = Math.max(-1, Math.min(1, (w - prev * 0.45) * 0.48 + spike));
        prev = w;
      }
      this.gritBuffer = gritBuf;

      // Bus 1: Rust / Grit source
      const rustSrc = ctx.createBufferSource();
      rustSrc.buffer = gritBuf;
      rustSrc.loop = true;
      const rustFilter = ctx.createBiquadFilter();
      rustFilter.type = 'bandpass';
      rustFilter.frequency.value = 1800;
      rustFilter.Q.value = 1.4;
      const rustGain = ctx.createGain();
      rustGain.gain.value = 0;
      rustSrc.connect(rustFilter);
      rustFilter.connect(rustGain);
      rustGain.connect(compressor);
      rustSrc.start();

      // Bus 2: Bold Clean / Shiny surface friction body
      const shineSrc = ctx.createBufferSource();
      shineSrc.buffer = pinkBuf;
      shineSrc.loop = true;
      const shineFilter = ctx.createBiquadFilter();
      shineFilter.type = 'bandpass';
      shineFilter.frequency.value = 540;
      shineFilter.Q.value = 1.8;
      const shineGain = ctx.createGain();
      shineGain.gain.value = 0;
      shineSrc.connect(shineFilter);
      shineFilter.connect(shineGain);
      shineGain.connect(compressor);
      shineSrc.start();

      // Bus 3: Harmonic metallic resonance (scraper glide, wire-brush steel shimmer, laser hum)
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.value = 320;
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 640;

      const toneFilter = ctx.createBiquadFilter();
      toneFilter.type = 'bandpass';
      toneFilter.frequency.value = 680;
      toneFilter.Q.value = 2.5;

      const toneGain = ctx.createGain();
      toneGain.gain.value = 0;

      osc1.connect(toneFilter);
      osc2.connect(toneFilter);
      toneFilter.connect(toneGain);
      toneGain.connect(compressor);
      osc1.start();
      osc2.start();

      // Modulation LFO for wire-brush bristle flutter & laser pulse
      const modOsc = ctx.createOscillator();
      modOsc.type = 'sine';
      modOsc.frequency.value = 28;
      const modDepth = ctx.createGain();
      modDepth.gain.value = 0;
      modOsc.connect(modDepth);
      modDepth.connect(shineFilter.frequency);
      modOsc.start();

      this.rustSource = rustSrc;
      this.rustFilter = rustFilter;
      this.rustGain = rustGain;
      this.shineSource = shineSrc;
      this.shineFilter = shineFilter;
      this.shineGain = shineGain;
      this.toneOsc1 = osc1;
      this.toneOsc2 = osc2;
      this.toneFilter = toneFilter;
      this.toneGain = toneGain;
      this.modOsc = modOsc;
      this.modDepthGain = modDepth;
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Modulates all 3 foley synthesis buses continuously from tool type, speed,
   * metal surface contact, and rusted vs clean/shiny surface state.
   */
  public updateToolTexture(state: SurfaceAudioState): void {
    if (
      !this.ctx ||
      !this.rustGain ||
      !this.rustFilter ||
      !this.shineGain ||
      !this.shineFilter ||
      !this.toneGain ||
      !this.toneFilter ||
      !this.toneOsc1 ||
      !this.toneOsc2 ||
      !this.modOsc ||
      !this.modDepthGain ||
      this.muted
    ) {
      return;
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const {
      tool,
      isDown,
      speedPxPerSec,
      surfaceContact,
      rustRatio,
      shineRatio,
      resistanceRatio,
      activeRemoval,
    } = state;

    if (!isDown || surfaceContact <= 0.02) {
      this.rustGain.gain.setTargetAtTime(0, now, 0.045);
      this.shineGain.gain.setTargetAtTime(0, now, 0.045);
      this.toneGain.gain.setTargetAtTime(0, now, 0.045);
      this.modDepthGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }

    const normSpeed = Math.min(1, speedPxPerSec / 680);
    const moving = Math.min(1, speedPxPerSec / 45); // smoothly activates even on gentle drags
    const contact = Math.max(0.25, Math.min(1, surfaceContact));

    // Blend weights: rustWeight dominates on corroded areas, shineWeight dominates on clean/whitish steel
    const rW = Math.min(1, rustRatio * 1.15);
    const sW = Math.min(1, shineRatio * 1.18 + (1 - rW) * 0.45);

    if (tool === 'lemon') {
      // Rusted: crisp effervescent citrus fizz (high-pitch)
      this.rustFilter.type = 'highpass';
      this.rustFilter.frequency.setTargetAtTime(2600 + normSpeed * 1100, now, 0.04);
      this.rustFilter.Q.setTargetAtTime(0.8, now, 0.05);
      const rGain = contact * (0.045 + normSpeed * 0.06 + activeRemoval * 0.04) * (0.25 + rW * 0.85);
      this.rustGain.gain.setTargetAtTime(rGain, now, 0.04);

      // Shiny surface: smooth warm wet liquid glide
      this.shineFilter.type = 'bandpass';
      this.shineFilter.frequency.setTargetAtTime(680 + normSpeed * 420, now, 0.05);
      this.shineFilter.Q.setTargetAtTime(1.1, now, 0.05);
      const sGain = contact * (0.03 + moving * normSpeed * 0.055) * sW;
      this.shineGain.gain.setTargetAtTime(sGain, now, 0.04);

      this.toneGain.gain.setTargetAtTime(0, now, 0.05);
      this.modDepthGain.gain.setTargetAtTime(0, now, 0.05);
    } else if (tool === 'razor') {
      // Rusted: high-pitch dry shear & flaky crunch
      this.rustFilter.type = 'bandpass';
      const rustBase = resistanceRatio > 0.35 ? 1550 : 2250;
      this.rustFilter.frequency.setTargetAtTime(rustBase + normSpeed * 950, now, 0.03);
      this.rustFilter.Q.setTargetAtTime(resistanceRatio > 0.35 ? 2.3 : 1.5, now, 0.04);
      const rGain = contact * moving * (0.06 + normSpeed * 0.13 + activeRemoval * 0.05) * rW;
      this.rustGain.gain.setTargetAtTime(rGain, now, 0.025);

      // Shiny surface: BOLD, grounded, weighty steel-blade-on-steel scrape!
      this.shineFilter.type = 'bandpass';
      this.shineFilter.frequency.setTargetAtTime(340 + normSpeed * 320, now, 0.025);
      this.shineFilter.Q.setTargetAtTime(2.6, now, 0.04);
      const sGain = contact * moving * (0.11 + normSpeed * 0.16) * (0.2 + sW * 0.95);
      this.shineGain.gain.setTargetAtTime(sGain, now, 0.025);

      // Bold metallic blade resonance harmonic
      this.toneOsc1.type = 'triangle';
      this.toneOsc2.type = 'sine';
      this.toneOsc1.frequency.setTargetAtTime(215 + normSpeed * 105, now, 0.03);
      this.toneOsc2.frequency.setTargetAtTime(430 + normSpeed * 210, now, 0.03);
      this.toneFilter.type = 'bandpass';
      this.toneFilter.frequency.setTargetAtTime(420 + normSpeed * 260, now, 0.03);
      this.toneFilter.Q.setTargetAtTime(3.2, now, 0.04);
      const tGain = contact * moving * (0.048 + normSpeed * 0.055) * sW;
      this.toneGain.gain.setTargetAtTime(tGain, now, 0.03);
      this.modDepthGain.gain.setTargetAtTime(0, now, 0.04);
    } else if (tool === 'brush') {
      // Rusted: high-pitch dry orange dust scrub
      this.rustFilter.type = 'bandpass';
      this.rustFilter.frequency.setTargetAtTime(1750 + normSpeed * 1450, now, 0.03);
      this.rustFilter.Q.setTargetAtTime(1.5, now, 0.04);
      const rGain = contact * moving * (0.055 + normSpeed * 0.12) * rW;
      this.rustGain.gain.setTargetAtTime(rGain, now, 0.03);

      // Shiny surface: unmistakable metallic wire-bristles-on-bare-steel shimmer & rapid bristle scrub!
      this.shineFilter.type = 'bandpass';
      this.shineFilter.frequency.setTargetAtTime(2450 + normSpeed * 1550, now, 0.03);
      this.shineFilter.Q.setTargetAtTime(3.6, now, 0.04);
      const sGain = contact * moving * (0.095 + normSpeed * 0.145) * (0.25 + sW * 0.9);
      this.shineGain.gain.setTargetAtTime(sGain, now, 0.025);

      // Rapid wire-tine bristle chatter modulation (28-44Hz) + bright brushed-steel ring
      this.modOsc.frequency.setTargetAtTime(26 + normSpeed * 18, now, 0.04);
      this.modDepthGain.gain.setTargetAtTime(moving * 340 * sW, now, 0.04);

      this.toneOsc1.type = 'sawtooth';
      this.toneOsc2.type = 'triangle';
      this.toneOsc1.frequency.setTargetAtTime(760 + normSpeed * 380, now, 0.03);
      this.toneOsc2.frequency.setTargetAtTime(1520 + normSpeed * 760, now, 0.03);
      this.toneFilter.type = 'bandpass';
      this.toneFilter.frequency.setTargetAtTime(2200 + normSpeed * 1200, now, 0.03);
      this.toneFilter.Q.setTargetAtTime(4.5, now, 0.04);
      const tGain = contact * moving * (0.032 + normSpeed * 0.042) * sW;
      this.toneGain.gain.setTargetAtTime(tGain, now, 0.03);
    } else if (tool === 'cloth') {
      // Tarnished: soft velvety lowpass cloth wipe
      this.rustFilter.type = 'lowpass';
      this.rustFilter.frequency.setTargetAtTime(640 + normSpeed * 520, now, 0.04);
      this.rustFilter.Q.setTargetAtTime(0.7, now, 0.05);
      const rGain = contact * moving * (0.04 + normSpeed * 0.075) * (0.35 + rW * 0.65);
      this.rustGain.gain.setTargetAtTime(rGain, now, 0.035);

      // Shiny surface: clean, airy buffing sheen + subtle squeaky-clean glass/chrome whisper
      this.shineFilter.type = 'bandpass';
      this.shineFilter.frequency.setTargetAtTime(1050 + normSpeed * 820, now, 0.035);
      this.shineFilter.Q.setTargetAtTime(1.6, now, 0.04);
      const sGain = contact * moving * (0.055 + normSpeed * 0.09) * sW;
      this.shineGain.gain.setTargetAtTime(sGain, now, 0.035);

      // Gentle squeaky-clean buffing sheen harmonic when moving briskly on polished steel
      this.toneOsc1.type = 'sine';
      this.toneOsc2.type = 'sine';
      this.toneOsc1.frequency.setTargetAtTime(1320 + normSpeed * 520, now, 0.04);
      this.toneOsc2.frequency.setTargetAtTime(1980 + normSpeed * 680, now, 0.04);
      this.toneFilter.type = 'bandpass';
      this.toneFilter.frequency.setTargetAtTime(1600 + normSpeed * 600, now, 0.04);
      this.toneFilter.Q.setTargetAtTime(5.0, now, 0.05);
      const tGain = contact * (normSpeed > 0.12 ? (normSpeed - 0.12) * 0.035 : 0) * sW;
      this.toneGain.gain.setTargetAtTime(tGain, now, 0.04);
      this.modDepthGain.gain.setTargetAtTime(0, now, 0.04);
    } else if (tool === 'laser') {
      // Active ablation on black dots / specks: crisp high-frequency sizzle
      const hasDotsOrGrit = activeRemoval > 0.05 || rW > 0.25;
      this.rustFilter.type = 'bandpass';
      this.rustFilter.frequency.setTargetAtTime(
        hasDotsOrGrit ? 3100 + normSpeed * 1100 : 1950,
        now,
        0.025,
      );
      this.rustFilter.Q.setTargetAtTime(hasDotsOrGrit ? 3.2 : 1.8, now, 0.04);
      const rGain = contact * (hasDotsOrGrit ? 0.075 + activeRemoval * 0.08 : 0.022);
      this.rustGain.gain.setTargetAtTime(rGain, now, 0.025);

      // Shiny surface: sleek warm fiber-laser optical beam hum & pulse!
      this.shineFilter.type = 'bandpass';
      this.shineFilter.frequency.setTargetAtTime(420 + normSpeed * 280, now, 0.04);
      this.shineFilter.Q.setTargetAtTime(2.8, now, 0.04);
      const sGain = contact * (0.045 + normSpeed * 0.04) * (0.35 + sW * 0.65);
      this.shineGain.gain.setTargetAtTime(sGain, now, 0.03);

      this.modOsc.frequency.setTargetAtTime(34, now, 0.04);
      this.modDepthGain.gain.setTargetAtTime(95, now, 0.04);

      this.toneOsc1.type = 'sine';
      this.toneOsc2.type = 'triangle';
      this.toneOsc1.frequency.setTargetAtTime(165 + normSpeed * 40, now, 0.03);
      this.toneOsc2.frequency.setTargetAtTime(330 + normSpeed * 80, now, 0.03);
      this.toneFilter.type = 'lowpass';
      this.toneFilter.frequency.setTargetAtTime(520, now, 0.04);
      this.toneFilter.Q.setTargetAtTime(1.4, now, 0.04);
      this.toneGain.gain.setTargetAtTime(contact * 0.055, now, 0.03);
    }
  }

  public silenceLoop(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.rustGain?.gain.setTargetAtTime(0, now, 0.03);
    this.shineGain?.gain.setTargetAtTime(0, now, 0.03);
    this.toneGain?.gain.setTargetAtTime(0, now, 0.03);
    this.modDepthGain?.gain.setTargetAtTime(0, now, 0.03);
  }

  /** Subtle crisp flake snap, fizz pop, laser zap, or wood table tap micro-accent */
  public playMicroAccent(
    kind: 'fizz' | 'flake' | 'zap' | 'toolSwitch' | 'tableTap',
  ): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    if (kind !== 'toolSwitch' && kind !== 'tableTap' && now - this.lastBurstTime < 0.045) return;
    this.lastBurstTime = now;

    if (kind === 'fizz' && this.gritBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.gritBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 3400 + Math.random() * 2400;
      bp.Q.value = 4.5;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.038, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 2, 0.045);
    } else if (kind === 'flake' && this.gritBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.gritBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1800 + Math.random() * 900;
      bp.Q.value = 2.2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(now, Math.random() * 2, 0.06);
    } else if (kind === 'zap') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880 + Math.random() * 260, now);
      osc.frequency.exponentialRampToValueAtTime(260, now + 0.034);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.042, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.036);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.04);
    } else if (kind === 'toolSwitch') {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.045);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.055);
    } else if (kind === 'tableTap') {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(78, now + 0.065);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.075, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.07);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.075);
    }
  }

  /** Warm, soothing acoustic harmonic chime when restoration hits 100% */
  public playCompletionChime(): void {
    if (this.muted || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6 warm major chord

    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const t = now + idx * 0.085;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.35);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.4);
    });
  }

  public dispose(): void {
    try {
      this.rustSource?.stop();
      this.shineSource?.stop();
      this.toneOsc1?.stop();
      this.toneOsc2?.stop();
      this.modOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore cleanup errors
    }
    this.ctx = null;
  }
}

/**
 * Manages looping background soundtrack playback balanced beneath ASMR tool foley
 * and synced with mute state and game phase transitions.
 */
export class SoundtrackPlayer {
  private audio: HTMLAudioElement | null = null;
  private muted = false;
  private phase: GamePhase = 'title';
  private playing = false;

  public isPlaying(): boolean {
    return this.playing && this.audio !== null && !this.audio.paused;
  }

  public ensureStarted(): void {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
    if (!this.audio) {
      const el = new Audio(SOUNDTRACK_URL);
      el.loop = true;
      el.preload = 'auto';
      el.muted = this.muted;
      el.volume = getSoundtrackTargetVolume(this.phase, this.muted);
      el.addEventListener('playing', () => {
        this.playing = true;
      });
      el.addEventListener('pause', () => {
        this.playing = false;
      });
      this.audio = el;
    }

    if (this.audio.paused) {
      const playPromise = this.audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            this.playing = true;
          })
          .catch(() => {
            // Browser requires a user gesture before audio playback; next gesture retries
          });
      }
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.audio) {
      this.audio.muted = muted;
      this.audio.volume = getSoundtrackTargetVolume(this.phase, muted);
      if (!muted && this.audio.paused) {
        this.ensureStarted();
      }
    }
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    if (this.audio) {
      this.audio.volume = getSoundtrackTargetVolume(phase, this.muted);
    }
  }

  public dispose(): void {
    if (!this.audio) return;
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch {
      // ignore cleanup errors
    }
    this.audio = null;
    this.playing = false;
  }
}

