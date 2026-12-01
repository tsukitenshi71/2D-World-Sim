# Seventh Sun — Game Design

## Pitch
Survive and thrive in a lush prehistoric world made of blocks you can dig, build and reshape. You are one of
humanity's survivors; four AI clans (Ashclaw Horde — military, Greenmoss Kin — population & nature, Bluestone
Seers — technology, Goldfang League — economy & diplomacy) live in the same world by the same rules. Every
seven years all five clans fight the Great War. Humanity's victory advances the world to the next era; a rival's
victory resets the cycle to year zero of the current era.

## Loops
- **Moment to moment** (seconds): chop, dig, gather, fight, discover. Every action has particles, sound and loot pops.
- **Daily** (one 10-minute day): eat and drink, farm (hoe → seeds → water/season → harvest), feed creatures to build trust,
  answer villager requests (generated from real shortages, threats and research needs), research, explore ruins.
- **Yearly**: raise bloodlines (breeding, inherited genes, mutations), build the camp, unlock specializations, defeat bosses
  (Ash Tyrant: three telegraphed phases), push clan technology, scout rivals.
- **Cycle** (7 years): prepare for the Great War: soldiers, weapons, war beasts, watchtowers, morale. Raids hit the camp in real time.
- **Across cycles**: legacy titles, bloodline traits (3 active), heirlooms (eggs, seeds, weapons, maps, blueprints), the chronicle.

## Interconnection
Exploration finds seeds, eggs, amber and relic shards → farming makes better food → food fuels survival, taming and the
clan's growth → expeditions and hunting give hides, horns, scales → crafting at stations turns them into gear that
changes play (bleed, stagger, sweep, lifesteal, gliding, parry) → gear lets you face bosses → trophies and relics drive
research → research raises the clan's army and eras. Everything given to the clan stockpile feeds the war.

## Progression (classless)
Activities raise 17 skills → 8 classes (Warrior, Hunter, Farmer, Engineer, Craftsman, Healer, Explorer, Leader) →
24 specializations × 4 nodes (passives and actives, prerequisites, tiers gated by mastery). Specializations unlock
mechanics (recipes: saddles, fang weapons, hut kits, poultices, cloaks; abilities). Six hybrids appear automatically
(e.g. Dinosaur Knight = any warrior path + Beast Tamer). Hidden paths come from feats (Tyrant Bane, Lorekeeper, Sky Friend).
Repetition has diminishing returns (no XP farming by place/break loops).

## Creatures
8 species with diet, habitat, temper, social structure, lifespan, growth, reproduction, prey lists, taming method
(feed, trust over days, egg raising, rescue), jobs (mount, cargo, farm, guard, hunt, war, scout). Behaviour is an
ordered utility selector (orders → threat → hunt → thirst → hunger → sleep → breed → herd → wander) editable per
species in the Studio. Grazers eat plants (the land changes), predators hunt herbivores, herds follow leaders.

## Civilizations
Persistent villagers (name, age, family, job, skill, mood, memories, ambition, opinions) live, work, marry, have
children, migrate when unhappy, and die. Each clan's strategic planner turns personality × situation (food, housing,
war countdown, observed rival strength from imperfect scouting, past wars) into priorities → jobs → build orders →
research picks. Clans build real structures in the world, deplete forests around them, trade, and adapt between cycles.

## Eras
11 eras are defined; the Dinosaur Era is complete, Stone and Bronze Age have technologies and recipes, later eras
are planned (see ROADMAP.md). Era multiplies war strength and unlocks era-gated recipes.

## Modes
Adventure (default), Civilization (pan camera, council orders), Spectator (the world lives; follow creatures),
God (sandbox worlds only: terrain, paint, spawn — disabled in progression worlds).
