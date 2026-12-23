/** The conditions' pictures: their badges on the mat, on a card's chips and on the rules page (`.bt3-status`, battle.css). */
import { assetUrl } from '../../../engine/cards/faceRenderer';
import type { Condition } from '../../../engine/battle/types';

/** A condition as one character, where a picture can't go (a choice's label). */
export const CONDITION_ICON: Record<string, string> = { poisoned: '☠', burned: '🔥', asleep: '💤', paralyzed: '⚡', confused: '💫', bleeding: '🩸', envenomed: '🐍', frozen: '❄', afraid: '😱', slowed: '🐢', drowsy: '😪', afflicted: '🕸', frostburned: '🧊' };

/** Yokai Idle's status icons (white line art, so each sits on a badge of its condition's colour). Confused's is ours, an SVG drawn in code (green, outlined in white). */
export const STATUS_ART: Partial<Record<Condition, string>> = {
  paralyzed: '01stun', asleep: '02sleep', afraid: '03fear', bleeding: '04bleed', envenomed: '05deadlypoison', frozen: '06freeze', slowed: '07slow',
  burned: '09burn', poisoned: '10poison', drowsy: '13drowsy', afflicted: '15affliction', frostburned: '16frostburn', confused: '17confused.svg',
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

/** A condition's round badge. */
export function conditionBadge(c: Condition): string {
  const art = STATUS_ART[c];
  return `<span class="bt3-status s-${c}">${art ? statusArt(art) : (CONDITION_ICON[c] ?? '?')}</span>`;
}
