// Classless progression: what you do raises activity skills; activity feeds class mastery; class mastery
// gives points for specialization trees. Specializations unlock mechanics (recipes, abilities, jobs),
// not just numbers. Hybrids and hidden specializations emerge from combinations and feats.
import type { Rng } from './rng.ts';

export type SkillId = 'gathering' | 'mining' | 'farming' | 'cooking' | 'hunting' | 'archery' | 'combat' | 'taming' | 'breeding' | 'crafting'
  | 'building' | 'healing' | 'survival' | 'fishing' | 'exploring' | 'leading' | 'trading';
export type ClassId = 'warrior' | 'hunter' | 'farmer' | 'engineer' | 'craftsman' | 'healer' | 'explorer' | 'leader';

export const CLASSES: { id: ClassId; name: string; skills: Partial<Record<SkillId, number>>; specs: string[]; color: string; icon: string }[] = [
  { id: 'warrior', name: 'Warrior', skills: { combat: 1, hunting: 0.3 }, specs: ['berserker', 'guardian', 'weapon_master'], color: '#e05a3a', icon: 'cls_warrior' },
  { id: 'hunter', name: 'Hunter', skills: { hunting: 1, archery: 1, taming: 0.5 }, specs: ['beast_tamer', 'marksman', 'tracker'], color: '#c8902a', icon: 'cls_hunter' },
  { id: 'farmer', name: 'Farmer', skills: { farming: 1, breeding: 1, cooking: 0.4 }, specs: ['botanist', 'animal_breeder', 'food_specialist'], color: '#78b040', icon: 'cls_farmer' },
  { id: 'engineer', name: 'Engineer', skills: { building: 1, mining: 0.4 }, specs: ['architect', 'siege_engineer', 'inventor'], color: '#7a8aa0', icon: 'cls_engineer' },
  { id: 'craftsman', name: 'Craftsman', skills: { crafting: 1, mining: 0.6 }, specs: ['weaponsmith', 'armorsmith', 'artificer'], color: '#b87040', icon: 'cls_craftsman' },
  { id: 'healer', name: 'Healer', skills: { healing: 1, cooking: 0.6, gathering: 0.2 }, specs: ['herbalist', 'medic', 'alchemist'], color: '#58c0a0', icon: 'cls_healer' },
  { id: 'explorer', name: 'Explorer', skills: { exploring: 1, survival: 1, fishing: 0.6, gathering: 0.4 }, specs: ['survivalist', 'archaeologist', 'treasure_hunter'], color: '#5a9ad0', icon: 'cls_explorer' },
  { id: 'leader', name: 'Leader', skills: { leading: 1, trading: 1 }, specs: ['commander', 'diplomat', 'economist'], color: '#d0a8e0', icon: 'cls_leader' },
];

export interface SkillNode {
  id: string; name: string; spec: string; tier: number; active?: boolean; desc: string;
  req?: string[]; bonus?: Record<string, number>; unlock?: string; era?: number;
}
type NodeSeed = [id: string, name: string, desc: string, bonus?: Record<string, number>, active?: boolean];
const SPEC_INFO: Record<string, { name: string; desc: string; nodes: NodeSeed[] }> = {
  berserker: { name: 'Berserker', desc: 'Trade safety for fury.', nodes: [
    ['bloodrush', 'Bloodrush', 'Each hit taken raises attack speed for a few seconds.', { attackSpeed: 0.1 }],
    ['rending', 'Rending Blows', 'Melee crits cause bleeding.', { crit: 0.06 }],
    ['war_cry', 'War Cry (active)', 'Roar: nearby wild beasts flee, allies hit harder.', { melee: 0.1 }, true],
    ['unbroken', 'Unbroken', 'Survive one lethal blow per day at 1 HP.', { melee: 0.1 }]] },
  guardian: { name: 'Guardian', desc: 'Shield wall for the clan.', nodes: [
    ['bulwark', 'Bulwark', 'Blocking costs less stamina.', { defense: 2 }],
    ['parry', 'Perfect Parry', 'Timed blocks reflect damage.', { defense: 2 }],
    ['taunt', 'Taunt (active)', 'Force nearby enemies to attack you.', { defense: 3 }, true],
    ['last_wall', 'Last Wall', 'Allies near you take 15% less damage.', { defense: 3 }]] },
  weapon_master: { name: 'Weapon Master', desc: 'Every weapon is an old friend.', nodes: [
    ['balance', 'Balance', 'All weapons swing faster.', { attackSpeed: 0.12 }],
    ['reach', 'Long Reach', 'Melee reach +0.4.', { reach: 0.4 }],
    ['flurry', 'Flurry (active)', 'Three rapid strikes.', { melee: 0.12 }, true],
    ['signature', 'Signature Weapon', 'Your favourite weapon never breaks.', { melee: 0.15 }]] },
  beast_tamer: { name: 'Beast Tamer', desc: 'Dinosaurs answer your call.', nodes: [
    ['soothing', 'Soothing Voice', 'Taming progress +40%.', { tame: 0.4 }],
    ['saddler', 'Saddler', 'Craft saddles (unlocks recipes).', { ride: 0.1 }],
    ['whistle', 'Whistle (active)', 'Call all your creatures to you.', { tame: 0.2 }, true],
    ['bond', 'Deep Bond', 'Your creatures share 20% of your defence.', { ride: 0.2 }]] },
  marksman: { name: 'Marksman', desc: 'Death at a distance.', nodes: [
    ['steady', 'Steady Aim', 'Ranged damage +15%.', { ranged: 0.15 }],
    ['bowyer', 'Bowyer', 'Craft bows and the Stormcaller atlatl.', { ranged: 0.05 }],
    ['volley', 'Volley (active)', 'Fire three projectiles at once.', { ranged: 0.15 }, true],
    ['headshot', 'Weak Spot', 'Ranged crits ignore armour.', { crit: 0.08 }]] },
  tracker: { name: 'Tracker', desc: 'Read the land like a story.', nodes: [
    ['spoor', 'Spoor', 'See creature tracks and their species on the map.', { luck: 0.05 }],
    ['ambush', 'Ambush', 'First hit on an unaware beast deals double.', { melee: 0.08 }],
    ['camouflage', 'Camouflage (active)', 'Creatures ignore you while still.', { speed: 0.05 }, true],
    ['apex', 'Apex Sense', 'Boss lairs and rare species appear on the map.', { luck: 0.1 }]] },
  botanist: { name: 'Botanist', desc: 'Green things grow for you.', nodes: [
    ['green_thumb', 'Green Thumb', 'Crops grow 25% faster near you.', { farm: 0.25 }],
    ['seed_saver', 'Seed Saver', 'Harvests return extra seeds.', { luck: 0.1 }],
    ['bloom', 'Bloom (active)', 'Instantly advance crops around you one stage.', { farm: 0.15 }, true],
    ['heirloom_seeds', 'Heirloom Strains', 'Discover rare crop variants.', { farm: 0.2 }]] },
  animal_breeder: { name: 'Animal Breeder', desc: 'Bloodlines are your legacy.', nodes: [
    ['matchmaker', 'Matchmaker', 'Tamed creatures breed twice as often.', { tame: 0.1 }],
    ['pedigree', 'Pedigree', 'See creature genes and traits.', { tame: 0.05 }],
    ['incubator', 'Incubator', 'Eggs hatch without a campfire.', { tame: 0.1 }],
    ['mutation_eye', 'Mutation Eye', 'Mutation chance tripled in your herds.', { tame: 0.1 }]] },
  food_specialist: { name: 'Food Specialist', desc: 'A full belly wins wars.', nodes: [
    ['seasoning', 'Seasoning', 'Food restores 25% more.', { food: 0.25 }],
    ['baker', 'Baker', 'Bake berry tarts and stews (recipes).', { food: 0.1 }],
    ['feast', 'Feast (active)', 'Cook a meal that buffs every nearby ally.', { food: 0.1 }, true],
    ['preserver', 'Preserver', 'Food in your chests never spoils.', { metabolism: 0.15 }]] },
  architect: { name: 'Architect', desc: 'Shelter is civilisation.', nodes: [
    ['planner', 'Planner', 'Craft hut and watchtower kits.', {}],
    ['sturdy', 'Sturdy Walls', 'Your buildings resist siege damage.', { defense: 1 }],
    ['blueprint', 'Blueprint (active)', 'Copy and paste a small structure (needs materials).', {}, true],
    ['master_builder', 'Master Builder', 'Structures cost 20% less.', {}]] },
  siege_engineer: { name: 'Siege Engineer', desc: 'Walls fall before you.', nodes: [
    ['sapper', 'Sapper', 'Mining is 30% faster.', { gather: 0.3 }],
    ['catapult', 'Stone Thrower', 'Build stone throwers for the great war.', {}, false],
    ['breach', 'Breach (active)', 'Your next hit on a wall destroys it.', { gather: 0.1 }, true],
    ['war_machines', 'War Machines', 'Siege engines deal +50% damage in wars.', {}]] },
  inventor: { name: 'Inventor', desc: 'Why not?', nodes: [
    ['tinker', 'Tinker', 'Tools last 50% longer.', { gather: 0.1 }],
    ['traps', 'Traps', 'Craft snare traps that hold beasts for taming.', {}],
    ['gadget', 'Gadget (active)', 'Throw a flash pot that stuns.', {}, true],
    ['eureka', 'Eureka', 'Research progresses faster for your clan.', {}]] },
  weaponsmith: { name: 'Weaponsmith', desc: 'Steel your people.', nodes: [
    ['temper', 'Tempering', 'Crafted weapons get higher quality.', { craft: 0.2 }],
    ['fangwork', 'Fangwork', 'Craft fang daggers, horn mauls and glaives.', { craft: 0.1 }],
    ['sharpen', 'Sharpen (active)', 'Your weapon deals +30% for a minute.', { melee: 0.05 }, true],
    ['masterwork', 'Masterwork', 'Chance for epic-quality weapons.', { craft: 0.2 }]] },
  armorsmith: { name: 'Armorsmith', desc: 'No one bleeds needlessly.', nodes: [
    ['padding', 'Padding', '+2 defence on armour you craft.', { defense: 1 }],
    ['scalework', 'Scalework', 'Craft scale vests, bone helms and frill shields.', { craft: 0.1 }],
    ['mend', 'Mend (active)', 'Repair armour in the field.', {}, true],
    ['bastion', 'Bastion', 'Heavy armour no longer slows you.', { defense: 2 }]] },
  artificer: { name: 'Artificer', desc: 'Trinkets with a will of their own.', nodes: [
    ['charms', 'Charms', 'Craft amber charms and glowcap lenses.', { luck: 0.05 }],
    ['feathercraft', 'Feathercraft', 'Craft feather cloaks (gliding).', {}],
    ['attune', 'Attune (active)', 'Swap a trinket\'s power for the day.', {}, true],
    ['relicwright', 'Relicwright', 'Relic shards empower crafted items.', { craft: 0.15 }]] },
  herbalist: { name: 'Herbalist', desc: 'The forest is a pharmacy.', nodes: [
    ['forage', 'Forager', 'Find extra herbs when harvesting plants.', { luck: 0.1 }],
    ['poultice', 'Poultice', 'Craft herb poultices.', { regen: 0.3 }],
    ['remedy', 'Remedy (active)', 'Cure poison and bleeding on an ally.', { regen: 0.2 }, true],
    ['wild_heart', 'Wild Heart', 'Regenerate faster outdoors.', { regen: 0.5 }]] },
  medic: { name: 'Medic', desc: 'Keep them standing.', nodes: [
    ['triage', 'Triage', 'Healing items work 30% better on others.', { regen: 0.2 }],
    ['revive', 'Revive (active)', 'Bring a downed ally back faster.', {}, true],
    ['field_hospital', 'Field Hospital', 'Beds near you heal the clan in wars.', { regen: 0.3 }],
    ['iron_will', 'Iron Will', 'Max health +20.', { maxHp: 20 }]] },
  alchemist: { name: 'Alchemist', desc: 'Strange brews.', nodes: [
    ['distill', 'Distill', 'Brew tonics from glowcaps and crystal.', {}],
    ['firepot', 'Firepot (active)', 'Throw burning resin.', {}, true],
    ['transmute', 'Transmute', 'Turn common ores into rarer ones.', { luck: 0.1 }],
    ['elixir', 'Elixir of Ages', 'One brew per cycle that grants a bloodline trait.', {}]] },
  survivalist: { name: 'Survivalist', desc: 'The wild cannot kill you.', nodes: [
    ['thick_skin', 'Thick Skin', 'Cold and heat hurt less.', { coldResist: 1 }],
    ['lean', 'Lean Living', 'Hunger and thirst drain 20% slower.', { metabolism: 0.2 }],
    ['shelter', 'Quick Shelter (active)', 'Raise a lean-to anywhere.', {}, true],
    ['endurance', 'Endurance', 'Stamina regenerates faster; +10 speed.', { speed: 0.1 }]] },
  archaeologist: { name: 'Archaeologist', desc: 'The past has teeth.', nodes: [
    ['excavate', 'Excavate', 'Ruins and fossils give relic shards.', { luck: 0.1 }],
    ['read_glyphs', 'Read Glyphs', 'Shrines reveal history and secrets.', {}],
    ['amber_dna', 'Amber DNA', 'Extract eggs of rare species from amber.', {}],
    ['curator', 'Curator', 'Your clan gains research from artifacts.', {}]] },
  treasure_hunter: { name: 'Treasure Hunter', desc: 'X marks the spot.', nodes: [
    ['lucky', 'Lucky Find', 'Rare drops +10%.', { luck: 0.1 }],
    ['map_reader', 'Map Reader', 'Treasure maps point exactly.', { luck: 0.05 }],
    ['dowsing', 'Dowsing (active)', 'Sense nearby ores through rock.', {}, true],
    ['hoard', 'Hoard', 'Your chests hold twice as much.', { luck: 0.1 }]] },
  commander: { name: 'Commander', desc: 'Lead them through fire.', nodes: [
    ['rally', 'Rally', 'Clan warriors near you fight 15% harder.', {}],
    ['formation', 'Formation (active)', 'Order nearby NPC soldiers to hold a line.', {}, true],
    ['drill', 'Drill', 'Soldiers train twice as fast.', {}],
    ['warlord', 'Warlord', 'Your army morale never breaks in the great war.', {}]] },
  diplomat: { name: 'Diplomat', desc: 'Words before spears.', nodes: [
    ['envoy', 'Envoy', 'Rival clans start more friendly to you.', {}],
    ['treaty', 'Treaty (active)', 'Propose non-aggression to a rival clan.', {}, true],
    ['sway', 'Sway', 'Convince rival villagers to defect.', {}],
    ['grand_alliance', 'Grand Alliance', 'Pull a rival into your side of the great war.', {}]] },
  economist: { name: 'Economist', desc: 'Surplus is power.', nodes: [
    ['haggle', 'Haggle', 'Better trade prices.', {}],
    ['markets', 'Markets', 'Build trade stalls that attract caravans.', {}],
    ['tax', 'Tithe (active)', 'Collect surplus from clan stockpiles into research.', {}, true],
    ['golden_age', 'Golden Age', 'Clan research +15% while stockpiles are full.', {}]] },
};

export const NODES: SkillNode[] = [];
for (const [spec, info] of Object.entries(SPEC_INFO)) info.nodes.forEach(([id, name, desc, bonus, active], i) => {
  NODES.push({ id, name, spec, tier: i + 1, desc, bonus, active, req: i === 0 ? [] : [info.nodes[i - 1][0]], unlock: spec });
});
export const SPECS = Object.fromEntries(Object.entries(SPEC_INFO).map(([k, v]) => [k, { name: v.name, desc: v.desc }]));
export const nodeById = new Map(NODES.map((n) => [n.id, n]));

export const HYBRIDS: { id: string; name: string; needs: string[]; desc: string; bonus: Record<string, number> }[] = [
  { id: 'dinosaur_knight', name: 'Dinosaur Knight', needs: ['@warrior', 'beast_tamer'], desc: 'Mounted strikes deal +40% and cannot be interrupted.', bonus: { ride: 0.3, melee: 0.15 } },
  { id: 'wilderness_ranger', name: 'Wilderness Ranger', needs: ['marksman', 'survivalist'], desc: 'No penalties from weather; ranged shots track prey.', bonus: { ranged: 0.15, coldResist: 1 } },
  { id: 'battlefield_protector', name: 'Battlefield Protector', needs: ['guardian', 'medic'], desc: 'Blocking heals allies behind you.', bonus: { defense: 3, regen: 0.4 } },
  { id: 'natural_healer', name: 'Natural Healer', needs: ['botanist', 'herbalist'], desc: 'Herbs you grow heal twice as much.', bonus: { regen: 0.5, farm: 0.2 } },
  { id: 'weapons_engineer', name: 'Weapons Engineer', needs: ['inventor', 'weaponsmith'], desc: 'Design war machines and repeating slings.', bonus: { craft: 0.25, ranged: 0.1 } },
  { id: 'beast_master', name: 'Beast Master', needs: ['animal_breeder', 'beast_tamer'], desc: 'Command a whole herd; bred creatures inherit two traits.', bonus: { tame: 0.5, ride: 0.2 } },
];
export const HIDDEN: { id: string; name: string; feat: string; desc: string; bonus: Record<string, number> }[] = [
  { id: 'tyrant_bane', name: 'Tyrant Bane', feat: 'boss_rex', desc: 'Huge beasts fear you; +25% damage against bosses.', bonus: { melee: 0.1, crit: 0.05 } },
  { id: 'lorekeeper', name: 'Lorekeeper', feat: 'all_ruins', desc: 'Remember the past: keep one extra heirloom on rebirth.', bonus: { luck: 0.1 } },
  { id: 'sky_friend', name: 'Sky Friend', feat: 'tame_para', desc: 'Herds no longer flee from you.', bonus: { tame: 0.2, speed: 0.05 } },
];

const LEVEL_XP = (lvl: number) => Math.floor(40 * Math.pow(lvl, 1.6));

export class Progression {
  xp: Partial<Record<SkillId, number>> = {};
  learned: string[] = [];         // node ids
  spent = 0;
  feats: Record<string, number> = {};
  recent: Record<string, number> = {}; // diminishing returns window
  titles: string[] = [];
  lastLevels: Record<string, number> = {};

  static from(o: Partial<Progression>): Progression { return Object.assign(new Progression(), o); }

  skillLevel(s: SkillId) { const x = this.xp[s] ?? 0; let l = 0; while (x >= LEVEL_XP(l + 1) && l < 99) l++; return l; }
  classXp(c: ClassId) { const cl = CLASSES.find((k) => k.id === c)!; let t = 0; for (const [s, w] of Object.entries(cl.skills)) t += (this.xp[s as SkillId] ?? 0) * (w as number); return t; }
  classLevel(c: ClassId) { const x = this.classXp(c); let l = 0; while (x >= LEVEL_XP(l + 1) * 1.5 && l < 50) l++; return l; }
  classProgress(c: ClassId) { const l = this.classLevel(c), x = this.classXp(c); const a = LEVEL_XP(l) * 1.5, b = LEVEL_XP(l + 1) * 1.5; return l === 0 ? x / b : (x - a) / (b - a); }
  points() { return CLASSES.reduce((t, c) => t + this.classLevel(c.id), 0) - this.spent; }
  primaryClass(): ClassId { let best: ClassId = 'warrior', bl = -1; for (const c of CLASSES) { const l = this.classXp(c.id); if (l > bl) { bl = l; best = c.id; } } return best; }
  title(): string {
    const h = this.hybrids()[0]; if (h) return h.name;
    const hid = this.hidden()[0]; if (hid) return hid.name;
    const specs = this.specs(); if (specs.length) return SPECS[specs[0]].name;
    const c = CLASSES.find((k) => k.id === this.primaryClass())!;
    return this.classLevel(c.id) >= 2 ? c.name : 'Survivor';
  }

  specs(): string[] { return [...new Set(this.learned.map((n) => nodeById.get(n)?.spec).filter(Boolean) as string[])]; }
  knows(specOrNode: string) { return this.specs().includes(specOrNode) || this.learned.includes(specOrNode) || this.hybrids().some((h) => h.id === specOrNode); }
  hybrids() {
    const sp = this.specs();
    return HYBRIDS.filter((h) => h.needs.every((n) => n.startsWith('@') ? CLASSES.find((c) => c.id === n.slice(1))!.specs.some((s) => sp.includes(s)) : sp.includes(n)));
  }
  hidden() { return HIDDEN.filter((h) => this.feats[h.feat]); }

  canLearn(id: string): string | null {
    const n = nodeById.get(id); if (!n) return 'unknown';
    if (this.learned.includes(id)) return 'already learned';
    if (this.points() < 1) return 'no points';
    if (n.req?.some((r) => !this.learned.includes(r))) return 'requires ' + n.req.map((r) => nodeById.get(r)?.name).join(', ');
    const cls = CLASSES.find((c) => c.specs.includes(n.spec))!;
    if (this.classLevel(cls.id) < n.tier + 1) return `${cls.name} level ${n.tier + 1} needed`;
    return null;
  }
  learn(id: string) { if (this.canLearn(id) === null) { this.learned.push(id); this.spent++; return true; } return false; }

  bonus(key: string): number {
    let b = 0;
    for (const id of this.learned) b += nodeById.get(id)?.bonus?.[key] ?? 0;
    for (const h of this.hybrids()) b += h.bonus[key] ?? 0;
    for (const h of this.hidden()) b += h.bonus[key] ?? 0;
    if (key === 'gather') b += this.skillLevel('gathering') * 0.02 + this.skillLevel('mining') * 0.01;
    if (key === 'melee') b += this.skillLevel('combat') * 0.02;
    if (key === 'tame') b += this.skillLevel('taming') * 0.03;
    if (key === 'farm') b += this.skillLevel('farming') * 0.02;
    return b;
  }

  /** Grant XP with diminishing returns for repetitive actions (anti-exploit). */
  gain(s: SkillId, amount: number, g?: { fx: { kind: string; x: number; y: number; z: number; t: number; data?: unknown }[]; t: number }, p?: { id: string; x: number; y: number; z: number }) {
    const r = this.recent[s] ?? 0;
    const k = 1 / (1 + r * 0.04);
    this.recent[s] = r + 1;
    const before = this.skillLevel(s);
    const beforeCls = CLASSES.map((c) => this.classLevel(c.id));
    this.xp[s] = (this.xp[s] ?? 0) + amount * k;
    if (g && p) {
      if (this.skillLevel(s) > before) g.fx.push({ kind: 'levelup', x: p.x, y: p.y, z: p.z + 2, t: g.t, data: { to: p.id, text: `${s[0].toUpperCase() + s.slice(1)} ${this.skillLevel(s)}` } });
      CLASSES.forEach((c, i) => { if (this.classLevel(c.id) > beforeCls[i]) g.fx.push({ kind: 'classup', x: p.x, y: p.y, z: p.z + 2.5, t: g.t, data: { to: p.id, text: `${c.name} mastery ${this.classLevel(c.id)} — +1 skill point` } }); });
    }
  }
  feat(id: string, g?: { fx: { kind: string; x: number; y: number; z: number; t: number; data?: unknown }[]; t: number }, p?: { id: string; x: number; y: number; z: number }) {
    const first = !this.feats[id];
    this.feats[id] = (this.feats[id] ?? 0) + 1;
    const hid = HIDDEN.find((h) => h.feat === id);
    if (first && hid && g && p) g.fx.push({ kind: 'secret', x: p.x, y: p.y, z: p.z + 2.5, t: g.t, data: { to: p.id, text: `Hidden path discovered: ${hid.name}` } });
  }
  tick(dt: number) { for (const k in this.recent) { this.recent[k] *= Math.pow(0.5, dt / 30); if (this.recent[k] < 0.05) delete this.recent[k]; } }
  craftQuality(rng: Rng): number {
    const c = this.skillLevel('crafting') * 0.02 + this.bonus('craft');
    const r = rng.next();
    return r < c * 0.15 ? 3 : r < c * 0.5 ? 2 : r < 0.2 + c ? 1 : 0;
  }
}
