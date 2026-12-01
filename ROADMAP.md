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
