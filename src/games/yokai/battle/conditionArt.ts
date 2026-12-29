/** The conditions' pictures: their badges on the mat, on a card's chips and on the rules page (`.bt3-status`, battle.css). */
import { assetUrl } from '../../../engine/cards/faceRenderer';
import type { Condition } from '../../../engine/battle/types';
import type { DieFace } from '../../../engine/scene/dice';

/** A condition as one character, where a picture can't go (a choice's label). */
export const CONDITION_ICON: Record<string, string> = { poisoned: '☠', burned: '🔥', asleep: '💤', paralyzed: '⚡', confused: '💫', bleeding: '🩸', envenomed: '🐍', frozen: '❄', afraid: '😱', slowed: '🐢', drowsy: '😪', afflicted: '🕸', frostburned: '🧊' };

/** Yokai Idle's status icons (white line art, so each sits on a badge of its condition's colour). Confused's is ours, an SVG drawn in code (green, outlined in white). */
export const STATUS_ART: Partial<Record<Condition, string>> = {
  paralyzed: '01stun', asleep: '02sleep', afraid: '03fear', bleeding: '04bleed', envenomed: '05deadlypoison', frozen: '06freeze', slowed: '07slow',
  burned: '09burn', poisoned: '10poison', drowsy: '13drowsy', afflicted: '15affliction', frostburned: '16frostburn', confused: '17confused.svg',
};
/** The colour of each condition's badge, and of its face on the Status Die. */
const STATUS_COLOR: Partial<Record<Condition, string>> = {
  poisoned: '#8a3fc0',
  burned: '#e0621c',
  asleep: '#4a6fd0',
  paralyzed: '#c79a10',
  confused: '#c45fb0',
  bleeding: '#b3202c',
  envenomed: '#3d7a2a',
  frozen: '#2f9fc8',
  afraid: '#4b3a78',
  slowed: '#7a6a4a',
  drowsy: '#6f86b8',
  afflicted: '#5a2a5e',
  frostburned: '#3a63b8',
};
export const IMMUNE_ART: Partial<Record<Condition, string>> = { paralyzed: '11immunestun', asleep: '12immunesleep', frozen: '13immunefreeze', afraid: '14immunefear' };
export const HEAL_ART = '08heal';
/** An icon's file: a name with no extension is one of Yokai Idle's PNGs. */
const iconUrl = (name: string) => assetUrl(`assets/icons/STATUSFX/icon_statusfx_${name.includes('.') ? name : `${name}.png`}`);
/** A status icon as a picture the 3D dice can draw (the Status Die's faces), loaded once. */
const images = new Map<string, HTMLImageElement>();
export function statusImage(name: string): HTMLImageElement {
  let img = images.get(name);
  if (!img) {
    img = new Image();
    img.src = iconUrl(name);
    images.set(name, img);
  }
  return img;
}

export const statusArt = (name: string) => `<img src="${iconUrl(name)}" alt="" draggable="false">`;

/** The Status Die's faces: each condition's picture on its badge's colour, or its emoji. */
export const statusFaces = (conditions: Condition[]): DieFace[] =>
  conditions.map((c) => {
    const color = STATUS_COLOR[c] ?? '#555555';
    const art = STATUS_ART[c];
    return art ? { color, image: statusImage(art) } : { color, text: CONDITION_ICON[c] ?? '?' };
  });

/** The turns left, on the bottom right of a badge: white with a black outline, as in Yokai Idle. */
export const turnsHtml = (n: number | null | undefined) => (n ? `<span class="bt3-turns">${n}</span>` : '');

/** A condition's round badge, with the turns it has left if it ends by itself. */
export function conditionBadge(c: Condition, turns?: number | null): string {
  const art = STATUS_ART[c];
  return `<span class="bt3-status"${STATUS_COLOR[c] ? ` style="--c: ${STATUS_COLOR[c]}"` : ''}>${art ? statusArt(art) : (CONDITION_ICON[c] ?? '?')}${turnsHtml(turns)}</span>`;
}
