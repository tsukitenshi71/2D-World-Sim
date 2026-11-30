# Roadmap

Each phase ends with a launchable build, green tests/playtest and updated PROJECT_STATE.md.

## Phase 1 — Foundation ✅
Launcher, host, persistence, procedural terrain, renderer, god terrain tools, timelines, three views.

## Phase 2 — Living ecosystem (next)
- Entity system: struct-of-arrays storage, spatial hash per chunk, simulation LOD (full detail near viewers / active
  chunks, statistical updates elsewhere).
- Species schema in content packs: lifespan, speed, habitat, diet, hunger/thirst, reproduction, maturation, health,
  predators/prey, grouping, migration, tolerance, disease susceptibility.
- Plants as populations per tile (growth, seeding, competition, climate response); fruit/food yield.
- Animal behaviour AI (utility scoring: eat, drink, flee, hunt, mate, migrate, rest), herds/packs, food chains.
- Ecosystem events: extinction, overpopulation, invasive species, collapse/recovery → history + notifications.
- Simulated weather & disasters (drought, flood, wildfire, eruption, blizzard) as systems; god powers to trigger them.
- Animated creature sprites (original pixel art), spawn tool, creature inspector, population charts on dashboard.
- Benchmarks at 10k / 50k / 100k animals.

## Phase 3 — Villagers & civilizations
Villagers (needs, jobs), settlement founding, buildings, farming/livestock, resource gathering, crafting/tools,
economy & trade, technology tree, governments/laws/culture/values, borders, diplomacy states, war/peace, migration,
instability/collapse/rebuild. Conventional strategic AI (Layer 3). Civilization panels, borders rendering.

## Phase 4 — Local AI
Provider abstraction (Ollama, llama.cpp server, OpenAI-compatible local servers; Claude/OpenAI/others optional and
disabled by default), **Local Only** switch, AI scheduler (single queue, one large model loaded at a time, model switching,
quantized defaults sized for 6 GB VRAM e.g. 3–8B Q4), compact per-agent summaries, structured JSON actions validated by
the engine, decision cache, intervals (per minute / 5 / 10 / per year / on events), memory summarisation, fallbacks,
GPU/CPU/RAM monitoring, AI management UI (assign model/personality per civilization/ruler/faction), cost display.

## Phase 5 — Content Creation Studio
Visual editors for every category (animals, plants, …, magic, custom events), PNG/sprite-sheet import and animation
setup, safe behaviour editor (block/rule based), recipes, spawning rules, rarity, duplication, pack import/export,
validation, versioning and save migrations; natural-language drafting with local AI + preview/approval.

## Phase 6 — Multiplayer & devices
Accounts/invite codes, roles (spectator/player/ruler/god/admin), permissions, chat, kingdom ownership, reconnection
state recovery, LAN mode, private remote access guide (Tailscale/WireGuard style; never exposing model or admin APIs),
PWA install, widget polish, optional browser extension/side panel.

## Phase 7 — Experiments & storytelling
Experiment mode (identical seeds/positions, controlled resources, repeated runs, comparisons of AI models/policies),
metrics (population, survival, wealth, military, tech, territory, happiness, environment, stability, diplomacy), charts
and reports, encyclopedia, AI-written chronicles/newspapers/biographies traceable to event records, Claude Workshop integration.
