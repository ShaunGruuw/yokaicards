# Yokai Clear attack audit

Source: `src/games/yokai/cards.json`.

## Rule used

For each Clear card, I matched its `fits.yokai` IDs to the corresponding basic cards (`kind: "yokai"`) and compared every basic attack with the Clear card's attack:

- Flag a Clear attack when a basic attack deals the same or more damage and the Clear attack adds no effect that is absent from the basic attack.
- Equal damage counts as no improvement when no new effect is added.
- A lower-damage Clear attack is not flagged when its attack text adds an effect that the basic attack does not have.
- Attack text is included in the comparison, including text that deals damage when the `damage` field is empty. Attack costs are not part of this damage-and-effect check.

## Cards flagged

None. No Stage 1 or Stage 2 Clear attack is equal to or lower in damage than a matched basic attack without adding a new effect.

Coverage: 107 yokai cards; 108 Clear cards (82 Stage 1 and 26 Stage 2); 113 Clear-to-yokai matches. One other Clear fit points to Straw Decoy, which is an Item that can be played as a yokai and has no basic attack to compare.

Clear attacks with an empty `damage` field were checked by their text. For example, Sky Lance (Tengu), Stream Shot (Amabie), and Falling Stars (Yamata no Orochi) add damage effects that are not on their respective basic attacks, so they are not redundant under this rule.

Snapshot of 20 December 2026.
