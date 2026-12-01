# Balancing notes
Tool: `node tools/simrun.ts <days> <seed>` prints every 3 days: population, soldiers, techs, food, buildings, army power per clan.

Current reference (seed 2, 160², 120 s days, 3-day seasons, war every 2 years, one idle player):
- Day 21 (session 2, with starting camps): Riverstone 6 people / army 43 · Ashclaw 12/62 · Greenmoss 19/63 · Bluestone 14/54 · Goldfang 8/53.
- Observation: Riverstone's own villagers grow slowly without player help (by design: players are the multiplier). If playtests show this feels unfair, raise the human birth factor (0.8 in `daily()`).
- Idle humanity loses the first Great War (Greenmoss won) → reset. A player who contributes food/gear, tames 2–3 beasts and helps research wins.

Knobs (src/sim/realm.ts): `armyPower` (soldiers ×8, weapons ×4, beasts ×18, pop ×1.5, towers, tech and era multipliers, morale),
player contribution (8 + skill levels ×1.5 + gear ×0.5), birth chance 0.07 × growth personality, scholar research 1.0/h.
Creatures: `species.ts` hp/dmg/speed; taming efforts (feed 3–6, trust 10–25 over days, egg, rescue).
Progression: LEVEL_XP = 40·L^1.6; class levels at 1.5× that; diminishing returns 1/(1 + 0.04·recent) with a 30 s half-life.
Legacy: 3 active bloodline traits (`GameConfig.legacyTraitSlots`), heirlooms per title.
