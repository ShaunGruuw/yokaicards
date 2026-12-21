/**
 * Battle and menu sounds: files from 効果音ラボ in public/yokai/sfx/, under the names the site
 * gives them (docs/yokai/current code/yokai-sounds.md is the map and has the site's terms).
 */
import { sfx } from '../../../engine/audio/sfx';
import { assetUrl } from '../../../engine/cards/faceRenderer';
import { voiceLanguage } from '../../../engine/audio/voice';

/** Each moment: its files (one is picked at random) and how loud, 0–1. */
const SOUNDS = {
  hit: { files: ['打撃2', '軽いパンチ1', '軽いパンチ2'], gain: 0.8 },
  bigHit: { files: ['重いパンチ1', '重いパンチ2'], gain: 0.9 },
  knockOut: { files: ['重いパンチ3'], gain: 0.9 },
  lunge: { files: ['高速移動'], gain: 0.6 },
  fire: { files: ['火炎魔法1'], gain: 0.7 },
  ice: { files: ['氷魔法1'], gain: 0.7 },
  lightning: { files: ['雷魔法2'], gain: 0.7 },
  wind: { files: ['風魔法1'], gain: 0.7 },
  shadow: { files: ['暗黒魔法'], gain: 0.7 },
  light: { files: ['聖魔法'], gain: 0.7 },
  earth: { files: ['地震魔法1'], gain: 0.7 },
  poison: { files: ['毒魔法1'], gain: 0.7 },
  heal: { files: ['回復魔法1'], gain: 0.7 },
  cure: { files: ['ステータス治療1'], gain: 0.7 },
  clear: { files: ['ステータス上昇魔法2'], gain: 0.7 },
  ki: { files: ['パワーチャージ'], gain: 0.6 },
  versus: { files: ['対戦カード表示1'], gain: 0.8 },
  start: { files: ['ほら貝を吹き鳴らす'], gain: 0.7 },
  turn: { files: ['和太鼓でドン'], gain: 0.8 },
  point: { files: ['和太鼓でドドン'], gain: 0.9 },
  dice: { files: ['和太鼓でカカッ'], gain: 0.7 },
  win: { files: ['拍子木2'], gain: 0.8 },
  lose: { files: ['呪いの旋律'], gain: 0.8 },
  confirm: { files: ['決定ボタンを押す22'], gain: 0.6 },
  cancel: { files: ['キャンセル3'], gain: 0.6 },
  cant: { files: ['ビープ音1'], gain: 0.5 },
  menu: { files: ['メニューを開く4'], gain: 0.6 },
} satisfies Record<string, { files: string[]; gain: number }>;

export type SoundName = keyof typeof SOUNDS;

/** An attack's sound, by its yokai's element. */
const ELEMENT: Record<string, SoundName> = {
  Fire: 'fire',
  Water: 'ice',
  Ice: 'ice',
  Lightning: 'lightning',
  Wind: 'wind',
  Wood: 'wind',
  Shadow: 'shadow',
  Light: 'light',
  Earth: 'earth',
  Toxic: 'poison',
};

const url = (file: string) => assetUrl(`sfx/${encodeURIComponent(file)}.mp3`);

export function sound(name: SoundName) {
  const s = SOUNDS[name];
  sfx.play(url(s.files[Math.floor(Math.random() * s.files.length)]), s.gain);
}

export function elementSound(element: string | null) {
  const name = element ? ELEMENT[element] : undefined;
  if (name) sound(name);
}

/**
 * Kappa reading the tutorial coach's lines: public/yokai/voice/tutorial.<key>.<en|ja>.mp3, one per
 * `tutorial.*` text key, in the voice language chosen in Settings (docs/yokai/ideas/tutorial-voices.md).
 */
const VOICE_GAIN = 1;
const voiceUrl = (key: string) => assetUrl(`voice/tutorial.${key}.${voiceLanguage() ?? 'en'}.mp3`);

export function coachVoice(key: string) {
  sfx.voice(voiceUrl(key), VOICE_GAIN);
}

export function stopVoice() {
  sfx.stopVoice();
}

/** Is the coach talking (or about to)? */
export const coachTalking = () => sfx.speaking;

/** Resolves when the coach has finished her line; never waits more than 15 s, so a stuck clip can't stall the battle. */
export function coachDone(): Promise<void> {
  return Promise.race([sfx.whenQuiet(), new Promise<void>((resolve) => setTimeout(resolve, 15000))]);
}

/** Fetches the coach's lines ahead of time. Needs loadSounds() first. */
export function loadVoice(keys: string[]) {
  sfx.preload(keys.map(voiceUrl));
}

/** From a tap (browsers allow sound only then): fetches every file, so none plays late. */
export function loadSounds() {
  sfx.unlock();
  sfx.preload(Object.values(SOUNDS).flatMap((s) => s.files.map(url)));
}
