# Roadmap

Each milestone ships a launchable build, green tests/playtest and an updated PROJECT_STATE.md.

1. **Block world & character ✅** — layered 3/4 world, character, mining, placing, collision, inventory, crafting basics, saving, local server.
2. **Living world** — shared AI framework (behaviour trees + utility scoring + blackboard + sensors + memory, data-driven profiles,
   decision inspector); animals ported from the earlier prototype (illustrated sprites in `client/src/render/creatures.ts`,
   behaviour notes in `legacy/shared/sim/animals.ts`); plants that grow/spread; farming (hoe, seeds, watering, growth stages,
   seasons, harvest, crop disease); domestication; cooking & preservation; liquid flow; weather.
3. **Combat & dungeons** — real-time melee/ranged/magic, armour, dodge/block, damage types, status effects; varied enemy AI;
   loot tables with rarity and modifiers; generated dungeons/ruins on cave levels; one complete multi-phase boss.
4. **Intelligent NPCs** — persistent identities (needs, personality, skills, memory, relationships, knowledge limited to what they
   observed), professions, GOAP for multi-step goals (e.g. build a house: gather → find site → construct), templated dialogue,
   simulation-driven quests, autonomous village construction with real resources.
5. **Civilizations** — strategic utility AI with profiles (agricultural, industrial, scientific, militaristic, diplomatic, nomadic,
   religious, isolationist, expansionist, environmentalist), influence maps, trade, diplomacy, expansion, war, collapse/rebuild;
   simulation LOD (full / reduced / abstract / dormant regions) with consistent identities.
6. **God & civilization modes + Content/AI Studio** — god powers, kingdom management, world overview, widget follow-cam, visual
   editors for all content, behaviour-tree & utility editors with a test sandbox, content-pack import/export.
7. **Multiplayer & polish** — LAN and private remote hosting UI, accounts/permissions per mode, PvP options, multiplayer bosses,
   performance work on measured hardware, more content, Claude Workshop integration.

## Core loop decisions (from the player, Dec 2026)

- **Time:** 1 in-game day = 15 real minutes; 1 year = 365 days (4 seasons), so the 7-year cycle lasts about 27 real days. Each era
  therefore needs enough creatures, plants, events and goals to stay interesting for a month of play.
- **Rivals:** besides animals and monsters, 4 AI rivals are born into the world like the player (conventional game AI only).
- **The 7-year war:** every 7 in-game years all 4 rivals attack the players and everyone else to take over the world.
  - Rivals win → the world is destroyed and resets to the first era.
  - Players win → the world advances to the next era / civilisation level.
- **Eras follow real Earth history, in order.** Each era sets the map shape and which creatures exist:
  1. **Age of Dinosaurs on Pangaea** — one supercontinent ringed by ocean; dinosaurs, early crocodilians, fish, shore life.
  2. **Continents split** — Pangaea breaks into drifting landmasses; later dinosaurs, then their extinction.
  3. **Ice Age** — near-modern continents with land bridges and ice sheets; mammoths, mastodons, sabre-tooth cats, dire wolves,
     giant sloths, bison, early horses.
  4. **First farming and villages** — modern animals and domesticated livestock; later eras continue through civilisation levels.
- **Art bar:** detailed pixel art "worth paying for"; nothing ships until it meets that bar. Players vet creatures with the
  swipe deck (artifact "Animal Draft"); characters are redesigned after animals.
- **Art sources under evaluation:** dinosaurs and Ice Age megafauna from the Cataclysm: DDA community tilesets
  (MShockXotto+, UltimateCataclysm; CC BY-SA 3.0), animals from Stendhal (CC BY / CC BY-SA / GPL, per-file credits),
  characters from the LPC generator (CC BY-SA 3.0 / GPL 3). Every shipped asset gets a CREDITS entry.
