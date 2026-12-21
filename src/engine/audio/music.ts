/**
 * Background music: the game's tracks (GameDef.music) in order, each played once, then quiet.
 * Starts on the first tap or key press (browsers allow sound only then), goes through the music
 * channel's volume and mute, and pauses while the music is off. On a phone or tablet it also pauses while
 * the game is in the background; on a computer it keeps playing when you switch to another window
 * (browsers there call a covered window hidden too).
 */
import { game } from '@game';
import { assetUrl } from '../cards/faceRenderer';
import { sfx } from './sfx';

/** A touch screen with no mouse: a phone or tablet, where a game in the background should be quiet. */
const QUIET_IN_BACKGROUND = matchMedia('(pointer: coarse) and (hover: none)').matches;

class Music {
  private el: HTMLAudioElement | null = null;
  private next = 0;
  private finished = false;
  /** No Web Audio: the element's own volume stands in for the channel. */
  private direct = false;

  start() {
    const tracks = game.music;
    if (this.el || !tracks?.length) return;
    sfx.unlock();
    const el = new Audio();
    el.preload = 'auto';
    this.el = el;
    this.direct = !sfx.connectMusic(el);
    el.addEventListener('ended', () => this.playNext());
    sfx.music.onChange(() => this.update());
    document.addEventListener('visibilitychange', () => this.update());
    this.playNext();
  }

  private playNext() {
    const tracks = game.music ?? [];
    if (!this.el) return;
    if (this.next >= tracks.length) {
      this.finished = true;
      return;
    }
    this.el.src = assetUrl(tracks[this.next++]);
    this.update();
  }

  private update() {
    const el = this.el;
    if (!el || this.finished) return;
    if (this.direct) el.volume = Math.min(1, sfx.music.gain);
    const on = !sfx.music.muted && sfx.music.volume > 0 && !(QUIET_IN_BACKGROUND && document.hidden);
    if (on) void el.play().catch(() => undefined);
    else el.pause();
  }
}

const music = new Music();

/** Starts the music on the first tap or key press anywhere. */
export function startMusicOnFirstTap() {
  if (!game.music?.length) return;
  const go = () => {
    window.removeEventListener('pointerdown', go, true);
    window.removeEventListener('keydown', go, true);
    music.start();
  };
  window.addEventListener('pointerdown', go, true);
  window.addEventListener('keydown', go, true);
}
