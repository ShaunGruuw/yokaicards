/**
 * Sound: effects (the engine's own, packs and cards moving, are placeholders synthesised with Web
 * Audio, unless the game gives a file for them in GameDef.sounds; a game plays its own other sound
 * files with play()), spoken lines (voice()) and music
 * (audio/music.ts). Each has its own on/off and volume (Channel), set in Settings.
 */
import { game } from '@game';
import { storageKey } from '../services/storage';
import { assetUrl } from '../cards/faceRenderer';
import { RARITIES } from '../data/rarities';
import type { EngineSound } from '../data/game';

/** A volume with its own on/off, saved on the device: sound effects, voice or music. */
export class Channel {
  muted = false;
  /** 0–1, set in Settings. */
  volume = 1;
  /** Where this channel's sounds go, once audio is unlocked. */
  node: GainNode | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private muteKey: string,
    private volumeKey: string,
    /** Gain at full volume. */
    private full: number,
  ) {
    try {
      this.muted = localStorage.getItem(muteKey) === '1';
      const v = Number(localStorage.getItem(volumeKey) ?? '1');
      this.volume = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
    } catch {
      /* ignore */
    }
  }

  get gain() {
    return this.muted ? 0 : this.full * this.volume;
  }

  setMuted(m: boolean) {
    this.muted = m;
    this.save(this.muteKey, m ? '1' : '0');
  }

  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, v));
    this.save(this.volumeKey, String(this.volume));
  }

  /** Called on every change; returns the way to stop listening. */
  onChange(f: () => void): () => void {
    this.listeners.add(f);
    return () => this.listeners.delete(f);
  }

  private save(key: string, value: string) {
    if (this.node) this.node.gain.value = this.gain;
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
    for (const f of this.listeners) f();
  }
}

class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  /** Sound files by URL, decoded once. */
  private files = new Map<string, Promise<AudioBuffer | null>>();
  private lastPlayed = new Map<string, number>();
  /** The spoken line playing now, and a count that cancels lines still downloading. */
  private voiceSrc: AudioBufferSourceNode | null = null;
  private voiceAsked = 0;
  private voicePending = false;
  private voiceWaiters: (() => void)[] = [];
  /** Sound effects (the keys are the ones from before voice and music had their own). */
  readonly effects = new Channel(storageKey('muted'), storageKey('volume'), 0.6);
  readonly speech = new Channel(storageKey('voiceMuted'), storageKey('voiceVolume'), 1);
  readonly music = new Channel(storageKey('musicMuted'), storageKey('musicVolume'), 0.45);

  get muted() {
    return this.effects.muted;
  }
  get volume() {
    return this.effects.volume;
  }
  setMuted(m: boolean) {
    this.effects.setMuted(m);
  }
  setVolume(v: number) {
    this.effects.setVolume(v);
  }

  private get master() {
    return this.effects.node;
  }

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = (this.ctx = new Ctor());
    for (const ch of [this.effects, this.speech, this.music]) {
      ch.node = ctx.createGain();
      ch.node.gain.value = ch.gain;
      ch.node.connect(ctx.destination);
    }
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    // The game's files for the engine's moments: fetched now, so the first one isn't late.
    const { reveal = [], ...rest } = game.sounds ?? {};
    this.preload([...Object.values(rest), ...reveal].map((s) => assetUrl(s.file)));
  }

  /** Plays the game's file for one of the engine's moments (GameDef.sounds); false if it has none. */
  private gameSound(name: EngineSound): boolean {
    const s = game.sounds?.[name];
    if (!s) return false;
    this.play(assetUrl(s.file), s.gain ?? 1);
    return true;
  }

  /** Does the game have its own file for this moment? */
  has(name: EngineSound): boolean {
    return !!game.sounds?.[name];
  }

  /** One of the engine's moments: the game's file, or else `fallback` (a placeholder), or nothing. */
  cue(name: EngineSound, fallback?: () => void) {
    if (!this.gameSound(name)) fallback?.();
  }

  /** Sends an <audio> element through the music channel. Once per element; false if audio isn't unlocked. */
  connectMusic(el: HTMLMediaElement): boolean {
    const { ctx, music } = this;
    if (!ctx || !music.node) return false;
    ctx.createMediaElementSource(el).connect(music.node);
    return true;
  }

  private noiseBurst(opts: { dur: number; freq: number; q?: number; type?: BiquadFilterType; gain?: number; sweepTo?: number }) {
    const { ctx, noise, master } = this;
    if (!ctx || !noise || !master || this.muted) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(opts.freq, t);
    if (opts.sweepTo) filter.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
    filter.Q.value = opts.q ?? 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.5, t + Math.min(0.02, opts.dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
    src.connect(filter).connect(g).connect(master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + opts.dur + 0.05);
  }

  private tone(freq: number, start: number, dur: number, gain = 0.2, type: OscillatorType = 'sine') {
    const { ctx, master } = this;
    if (!ctx || !master || this.muted) return;
    const t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private load(url: string): Promise<AudioBuffer | null> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    let p = this.files.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((data) => ctx.decodeAudioData(data))
        .catch(() => {
          // Try again next time (offline for a moment, say).
          this.files.delete(url);
          return null;
        });
      this.files.set(url, p);
    }
    return p;
  }

  /** Fetches sound files ahead of time, so the first play isn't late. Needs unlock() first. */
  preload(urls: string[]) {
    for (const url of urls) void this.load(url);
  }

  /**
   * Plays a sound file (a game's own, by URL) through the same volume and mute as the rest.
   * `gain`: 0–1, this sound's own level.
   */
  play(url: string, gain = 1) {
    const { ctx, master } = this;
    if (!ctx || !master || this.muted) return;
    const asked = performance.now();
    void this.load(url).then((buffer) => {
      const now = performance.now();
      // Still downloading when its moment passed: a late sound is worse than none.
      if (!buffer || this.muted || now - asked > 400) return;
      // The same sound twice at once only gets louder.
      if (now - (this.lastPlayed.get(url) ?? -1e9) < 60) return;
      this.lastPlayed.set(url, now);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(master);
      src.start();
    });
  }

  /**
   * Plays a spoken line (a game's voice file, by URL) through the voice volume and mute. Only one
   * line at a time: a new one cuts off the last, and one still downloading when the next is asked
   * for, or stopVoice() is called, never plays.
   */
  voice(url: string, gain = 1) {
    this.cutVoice();
    const { ctx, speech } = this;
    const out = speech.node;
    if (!ctx || !out || speech.muted) return this.voiceEnded();
    const asked = this.voiceAsked;
    this.voicePending = true;
    void this.load(url).then((buffer) => {
      if (asked !== this.voiceAsked) return;
      if (!buffer || speech.muted) return this.voiceEnded();
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g).connect(out);
      src.onended = () => {
        if (this.voiceSrc !== src) return;
        this.voiceSrc = null;
        this.voiceEnded();
      };
      src.start();
      this.voiceSrc = src;
    });
  }

  stopVoice() {
    this.cutVoice();
    this.voiceEnded();
  }

  /** Is a line playing, or still downloading to play? */
  get speaking() {
    return this.voicePending;
  }

  /** Resolves once no line is playing or about to (a line that cuts in for the last one counts as still talking). */
  whenQuiet(): Promise<void> {
    return this.voicePending ? new Promise((resolve) => this.voiceWaiters.push(resolve)) : Promise.resolve();
  }

  private cutVoice() {
    this.voiceAsked++;
    try {
      this.voiceSrc?.stop();
    } catch {
      /* already stopped */
    }
    this.voiceSrc = null;
  }

  private voiceEnded() {
    this.voicePending = false;
    const waiters = this.voiceWaiters;
    this.voiceWaiters = [];
    for (const w of waiters) w();
  }

  /** Small crackle while the tear travels. */
  tearTick() {
    if (this.gameSound('tearTick')) return;
    this.noiseBurst({ dur: 0.05, freq: 3000 + Math.random() * 2500, q: 2, gain: 0.35 });
  }

  /** The seal coming off. */
  rip(gain = 0.6) {
    if (this.gameSound('rip')) return;
    this.noiseBurst({ dur: 0.28, freq: 5000, sweepTo: 1500, q: 0.8, gain });
  }

  whoosh() {
    if (this.gameSound('whoosh')) return;
    this.noiseBurst({ dur: 0.55, freq: 400, sweepTo: 2200, q: 1.5, gain: 0.35 });
  }

  flick() {
    if (this.gameSound('flick')) return;
    this.noiseBurst({ dur: 0.16, freq: 2400, sweepTo: 900, q: 1.2, gain: 0.4 });
  }

  /** Short sting when a card is revealed; higher rarity = more notes. */
  reveal(rarityOrder: number) {
    const file = (game.sounds?.reveal ?? [])
      .filter((s) => (RARITIES[s.from]?.order ?? Infinity) <= rarityOrder)
      .sort((a, b) => RARITIES[b.from].order - RARITIES[a.from].order)[0];
    if (file) return this.play(assetUrl(file.file), file.gain ?? 1);
    if (rarityOrder < 2) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568];
    for (let i = 0; i < Math.min(notes.length, rarityOrder + 1); i++) {
      this.tone(notes[i], i * 0.06, 0.5, 0.12, 'triangle');
    }
  }

  /** A card dropping into its gallery slot. */
  place() {
    if (this.gameSound('place')) return;
    this.tone(1318.5, 0, 0.22, 0.07);
    this.tone(1975.5, 0.04, 0.18, 0.04);
  }

  chime() {
    if (this.gameSound('chime')) return;
    [784, 988, 1175].forEach((f, i) => this.tone(f, i * 0.08, 0.7, 0.1));
  }
}

export const sfx = new Sfx();

export function haptic(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}
