/**
 * The rules to look things up in: turns, ki, the cards, points, the weakness chart and every
 * condition. A dialog, opened from the Battle tab and from the ☰ menu in a battle (which waits under it).
 * The words are in i18n "rulesPage"; numbers come from battleRules and the chart from elements.json.
 * Realms and Ancient Yokai are only explained to players who can see such a card.
 */
import { CONDITIONS, type Condition } from '../../../engine/battle/types';
import { assetUrl } from '../../../engine/cards/faceRenderer';
import { CARDS } from '../../../engine/data/catalog';
import { openModal } from '../../../engine/ui/modal';
import { ELEMENTS, getElement } from '../elements';
import { html, local } from '../text';
import './rulesPage.css';
import { battleRules } from './cards';
import { conditionBadge } from './conditionArt';
import { conditionName } from './words';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const list = (items: string[], tag: 'ul' | 'ol' = 'ul') => `<${tag} class="modal-list">${items.map((x) => `<li>${x}</li>`).join('')}</${tag}>`;
const terms = (rows: [string, string][]) => `<dl>${rows.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join('')}</dl>`;

const element = (id: string) => {
  const e = getElement(id);
  return e ? `<span class="rp-el"><img src="${assetUrl(e.icon)}" alt="" draggable="false">${esc(e.name)}</span>` : '';
};

/** What a condition does, for no yokai in particular: the poisons start at 10. */
function conditionText(c: Condition): string {
  if (c === 'frostburned') return html('rulesPage.frostburned');
  return esc(local(`conditionInfo.${c}`, '').replace('{n}', '10'));
}

function weaknessChart(): string {
  const rows = ELEMENTS.map((e) => `<tr><th scope="row">${element(e.id)}</th><td>${e.weakAgainst.map(element).join('')}</td><td>${e.strongAgainst.map(element).join('')}</td></tr>`);
  return `<table class="rp-chart">
    <thead><tr><th scope="col">${html('rulesPage.element')}</th><th scope="col">${html('rulesPage.weakTo')}</th><th scope="col">${html('rulesPage.strongAgainst')}</th></tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table>`;
}

export function openRules() {
  const r = battleRules;
  const seen = CARDS.map((c) => r.cards[c.id]);
  const realms = seen.some((d) => d?.kind === 'realm');
  const ancient = seen.some((d) => d && 'points' in d && d.points >= 3);

  const sections: { id: string; title: string; body: string }[] = [
    {
      id: 'goal',
      title: html('rulesPage.goal'),
      body: list([
        html('rulesPage.goalWin', { n: r.pointsToWin }),
        html('rulesPage.goalPoints'),
        ...(ancient ? [html('rulesPage.goalAncient')] : []),
        html('rulesPage.goalEmpty', { n: r.pointsToWin }),
        html('rulesPage.goalNext'),
        html('rulesPage.goalLimit', { n: r.turnLimit }),
      ]),
    },
    {
      id: 'setup',
      title: html('rulesPage.setup'),
      body: list([
        html('rulesPage.setupDeck', { n: r.deckSize, copies: r.maxCopies }),
        html('rulesPage.setupHand', { n: r.openingHand }),
        html('rulesPage.setupFirst'),
        html('rulesPage.setupPlace', { n: r.benchSize }),
      ]),
    },
    {
      id: 'turn',
      title: html('rulesPage.turn'),
      body:
        list([html('rulesPage.turnDraw', { n: r.handLimit }), html('rulesPage.turnKi'), html('rulesPage.turnPlay'), html('rulesPage.turnRetreat'), html('rulesPage.turnAttack'), html('rulesPage.turnCheckup')], 'ol') +
        `<p class="modal-note">${html('rulesPage.turnFirst')}</p>`,
    },
    {
      id: 'ki',
      title: html('rulesPage.ki'),
      body: list([html('rulesPage.kiGet'), html('rulesPage.kiFades'), html('rulesPage.kiStays'), html('rulesPage.kiCost'), html('rulesPage.kiAny')]),
    },
    {
      id: 'cards',
      title: html('rulesPage.cards'),
      body: terms([
        [html('kind.yokai'), html('rulesPage.cardYokai')],
        [html('kind.item'), html('rulesPage.cardItem')],
        [html('kind.supply'), html('rulesPage.cardSupply')],
        [html('kind.gear'), html('rulesPage.cardGear')],
        ...(realms ? [[html('kind.realm'), html('rulesPage.cardRealm')] as [string, string]] : []),
      ]),
    },
    {
      id: 'clear',
      title: html('rulesPage.clear'),
      body: list([html('rulesPage.clearWhat'), html('rulesPage.clearOrder'), html('rulesPage.clearFits'), html('rulesPage.clearWhen'), html('rulesPage.clearKeeps')]),
    },
    {
      id: 'weakness',
      title: html('rulesPage.weakness'),
      body: `<p class="modal-note">${html('rulesPage.weaknessIntro', { n: r.weaknessBonus })}</p>${weaknessChart()}<p class="modal-note">${html('rulesPage.weaknessBench')}</p>`,
    },
    {
      id: 'conditions',
      title: html('rulesPage.conditions'),
      body:
        `<p class="modal-note">${html('rulesPage.conditionsIntro')}</p>` +
        terms(CONDITIONS.map((c): [string, string] => [`${conditionBadge(c)}${esc(conditionName(c))}`, conditionText(c)])) +
        `<p class="modal-note">${html('rulesPage.conditionsStack')}</p>`,
    },
  ];

  const { body } = openModal(local('rulesPage.title', 'Rules'), { className: 'rules-page' });
  body.innerHTML = `
    <nav class="rp-jump" aria-label="${html('rulesPage.jump')}">${sections.map((s) => `<button type="button" class="btn small" data-to="${s.id}">${s.title}</button>`).join('')}</nav>
    ${sections.map((s) => `<section data-section="${s.id}" tabindex="-1"><h3>${s.title}</h3>${s.body}</section>`).join('')}`;
  body.querySelector('.rp-jump')!.addEventListener('click', (e) => {
    const to = (e.target as HTMLElement).closest<HTMLElement>('[data-to]')?.dataset.to;
    const section = to && body.querySelector<HTMLElement>(`[data-section="${to}"]`);
    if (!section) return;
    section.scrollIntoView({ block: 'start' });
    section.focus({ preventScroll: true });
  });
}
