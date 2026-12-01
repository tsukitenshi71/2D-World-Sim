// Content Studio: create and edit items, recipes, creatures (with a behaviour editor), plants and
// structures, technologies and AI civilisations; import PNG sprites; preview; save as content packs
// that the game loads on start. No engine code changes needed for new content.
import './ui/style.css';
import { ITEMS, RECIPES, DECOR, type ItemDef, type RecipeDef } from '../sim/content.ts';
import { SPECIES, DEFAULT_PRIORITIES, type Species, type Behavior } from '../sim/species.ts';
import { TECHS } from '../sim/tech.ts';
import { CIV_DEFS } from '../sim/realm.ts';
import { loadAll } from './render/assets.ts';
import { animFrame } from './render/entities.ts';
import { loadPacks, savePacks, applyPacks, addSheet, type Pack } from './packs.ts';
import { h } from './ui/hud.ts';

document.title = 'Seventh Sun — Content Studio';
document.body.style.overflow = 'auto';
const atlas = await loadAll();
await applyPacks(atlas);
let packs = loadPacks();
if (!packs.length) packs = [{ name: 'my-pack', enabled: true, items: [], recipes: [], species: [], techs: [], decor: [], civs: [], sprites: {} }];
let cur = packs[0];
let tab = 'items';
const root = h('div', { style: { padding: '12px', maxWidth: '1280px', margin: 'auto' } });
document.body.append(root);
(window as unknown as { __ready: boolean }).__ready = true;

function persist(msg = 'Saved. Reload the game to use it.') { savePacks(packs); status(msg); }
let statusEl: HTMLElement;
function status(t: string) { if (statusEl) { statusEl.textContent = t; setTimeout(() => (statusEl.textContent = ''), 3000); } }
function field(label: string, value: unknown, on: (v: string) => void, type = 'text', opts?: string[]) {
  const input = opts ? h('select', {}, ...opts.map((o) => h('option', { value: o, selected: o === String(value) }, o))) : h('input', { type, value: value === undefined ? '' : String(value), style: { width: type === 'number' ? '80px' : '220px' } });
  input.addEventListener('change', () => on((input as HTMLInputElement).value));
  return h('div', { class: 'row', style: { display: 'flex', gap: '8px', alignItems: 'center', margin: '3px 0' } }, h('label', { style: { minWidth: '130px', fontSize: '13px' } }, label), input);
}
function iconCanvas(id: string, scale = 3) {
  const f = atlas.get(id); const c = h('canvas', { width: 16 * scale, height: 16 * scale, style: { imageRendering: 'pixelated', background: '#1a110e', border: '1px solid #7a5020' } }) as HTMLCanvasElement;
  if (f) { const x = c.getContext('2d')!; x.imageSmoothingEnabled = false; x.drawImage(f.img, f.x, f.y, f.w, f.h, 0, 0, f.w * scale, f.h * scale); }
  return c;
}

function render() {
  root.innerHTML = '';
  statusEl = h('span', { class: 'small', style: { color: '#7ad070' } });
  const packSel = h('select', {}, ...packs.map((p, i) => h('option', { value: i, selected: p === cur }, `${p.name}${p.enabled ? '' : ' (disabled)'}`))) as HTMLSelectElement;
  packSel.onchange = () => { cur = packs[Number(packSel.value)]; render(); };
  root.append(h('h1', { style: { color: '#f0c860', margin: '0 0 8px' } }, '🛠 Seventh Sun Content Studio'),
    h('div', { class: 'panel', style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, 'Pack:', packSel,
      h('button', { onclick: () => { const n = prompt('Pack name', 'new-pack'); if (n) { cur = { name: n, enabled: true, items: [], recipes: [], species: [], techs: [], decor: [], civs: [], sprites: {} }; packs.push(cur); persist(); render(); } } }, '+ New pack'),
      h('label', {}, h('input', { type: 'checkbox', checked: cur.enabled, onchange: (e: Event) => { cur.enabled = (e.target as HTMLInputElement).checked; persist(); } }), ' enabled in game'),
      h('button', { onclick: () => { const blob = new Blob([JSON.stringify(cur, null, 1)], { type: 'application/json' }); const a = h('a', { href: URL.createObjectURL(blob), download: cur.name + '.seventh.json' }) as HTMLAnchorElement; a.click(); } }, '⬇ Export'),
      (() => { const i = h('input', { type: 'file', accept: '.json' }) as HTMLInputElement; i.onchange = async () => { const f = i.files?.[0]; if (!f) return; const p = JSON.parse(await f.text()) as Pack; packs.push(p); cur = p; persist('Imported.'); render(); }; return h('label', {}, '⬆ Import ', i); })(),
      h('button', { class: 'primary', onclick: () => { persist(); open('/?quick&god&size=96&seed=' + Math.floor(Math.random() * 9999), '_blank'); } }, '▶ Test in a sandbox world'), statusEl));
  const tabs = h('div', { class: 'tabs', style: { marginTop: '8px' } });
  for (const [k, l] of [['items', 'Items & equipment'], ['recipes', 'Recipes'], ['species', 'Creatures & behaviour'], ['decor', 'Plants & structures'], ['techs', 'Technologies'], ['civs', 'Civilizations'], ['sprites', 'Sprites (PNG import)']]) tabs.append(h('button', { class: k === tab ? 'on' : '', onclick: () => { tab = k; render(); } }, l));
  root.append(tabs);
  const body = h('div', { class: 'panel' });
  root.append(body);
  ({ items: tabItems, recipes: tabRecipes, species: tabSpecies, decor: tabDecor, techs: tabTechs, civs: tabCivs, sprites: tabSprites } as Record<string, (b: HTMLElement) => void>)[tab](body);
}

function upsert<T extends { id: string }>(arr: T[], v: T) { const i = arr.findIndex((x) => x.id === v.id); if (i >= 0) arr[i] = v; else arr.push(v); }

function tabItems(b: HTMLElement) {
  cur.items ??= [];
  const list = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '4px', maxHeight: '220px', overflow: 'auto' } });
  const ed = h('div', { class: 'card', style: { marginTop: '8px' } });
  const edit = (base: ItemDef) => {
    const it: ItemDef = JSON.parse(JSON.stringify(base));
    ed.innerHTML = '';
    ed.append(h('h3', {}, iconCanvas(it.icon), ` ${it.name} `, h('span', { class: 'small' }, it.id)),
      field('id', it.id, (v) => (it.id = v)), field('name', it.name, (v) => (it.name = v)), field('icon (sprite)', it.icon, (v) => (it.icon = v)),
      field('kind', it.kind, (v) => (it.kind = v as ItemDef['kind']), 'text', ['material', 'tool', 'weapon', 'armor', 'food', 'block', 'decor', 'seed', 'ammo', 'trinket', 'egg', 'misc']),
      field('rarity', it.rarity, (v) => (it.rarity = v as ItemDef['rarity']), 'text', ['common', 'uncommon', 'rare', 'epic', 'legendary', 'unique']),
      field('stack size', it.stack, (v) => (it.stack = Number(v)), 'number'), field('description', it.desc, (v) => (it.desc = v)),
      field('weapon damage', it.weapon?.dmg, (v) => { it.weapon = { ...(it.weapon ?? { speed: 1, reach: 1.5 }), dmg: Number(v) }; }, 'number'),
      field('weapon special', it.weapon?.special, (v) => { if (it.weapon) it.weapon.special = v; }, 'text', ['', 'bleed', 'stagger', 'sweep', 'lifesteal', 'chain']),
      field('armor defence', it.armor?.def, (v) => { it.armor = { ...(it.armor ?? { slot: 'body' }), def: Number(v) }; }, 'number'),
      field('food: hunger', it.food?.hunger, (v) => { it.food = { ...(it.food ?? {}), hunger: Number(v) }; }, 'number'),
      h('div', { class: 'tabs' }, h('button', { class: 'primary', onclick: () => { upsert(cur.items!, it); persist(); render(); } }, 'Save to pack'), h('button', { onclick: () => { cur.items = cur.items!.filter((x) => x.id !== it.id); persist(); render(); } }, 'Remove from pack')));
  };
  for (const it of [...(cur.items ?? []), ...ITEMS.values()]) list.append(h('div', { class: 'recipe', style: { cursor: 'pointer' }, onclick: () => edit(it) }, iconCanvas(it.icon, 2), h('span', { class: cur.items!.includes(it) ? 'r-rare' : '' }, it.name)));
  b.append(h('p', { class: 'small' }, 'Pick an item to copy into your pack, or create a new one. Changing the id creates a new item.'), h('button', { onclick: () => edit({ id: 'new_item', name: 'New item', icon: 'amber', kind: 'material', stack: 99, rarity: 'common' }) }, '+ New item'), list, ed);
}

function tabRecipes(b: HTMLElement) {
  cur.recipes ??= [];
  const rs = [...cur.recipes, ...RECIPES.filter((r) => !cur.recipes!.some((x) => x.id === r.id))].slice(0, 300);
  const ed = h('div', { class: 'card' });
  const edit = (r0: RecipeDef) => {
    const r: RecipeDef = JSON.parse(JSON.stringify(r0));
    ed.innerHTML = '';
    ed.append(h('h3', {}, 'Recipe ' + r.id), field('id', r.id, (v) => (r.id = v)), field('output item', r.out[0], (v) => (r.out[0] = v)), field('output count', r.out[1], (v) => (r.out[1] = Number(v)), 'number'),
      field('inputs (id:n, …)', r.ins.map(([a, n]) => `${a}:${n}`).join(', '), (v) => (r.ins = v.split(',').map((x) => x.trim().split(':')).filter((x) => x[0]).map(([a, n]) => [a, Number(n) || 1]))),
      field('station', r.station ?? '', (v) => (r.station = v || undefined), 'text', ['', 'campfire', 'workbench', 'kiln', 'tanning', 'loom']), field('needs specialization', r.skill ?? '', (v) => (r.skill = v || undefined)), field('min era', r.era ?? '', (v) => (r.era = Number(v) || undefined), 'number'),
      h('button', { class: 'primary', onclick: () => { upsert(cur.recipes!, r); persist(); render(); } }, 'Save to pack'));
  };
  b.append(h('button', { onclick: () => edit({ id: 'my_recipe', out: ['stick', 1], ins: [['wood', 1]] }) }, '+ New recipe'), ed,
    h('table', {}, ...rs.map((r) => h('tr', { style: { cursor: 'pointer' }, onclick: () => edit(r) }, h('td', {}, iconCanvas(r.out[0], 1)), h('td', {}, `${ITEMS.get(r.out[0])?.name ?? r.out[0]} ×${r.out[1]}`), h('td', { class: 'small' }, r.ins.map(([a, n]) => `${n} ${a}`).join(', ')), h('td', { class: 'small' }, r.station ?? 'hand')))));
}

function tabSpecies(b: HTMLElement) {
  cur.species ??= [];
  const ed = h('div', { class: 'card' });
  const prev = h('canvas', { width: 360, height: 140, style: { background: '#2a3a22', imageRendering: 'pixelated', border: '1px solid #7a5020' } }) as HTMLCanvasElement;
  let previewSp = 'raptor', anim = 'walk', raf = 0;
  const loop = (t: number) => { const x = prev.getContext('2d')!; x.clearRect(0, 0, 360, 140); x.imageSmoothingEnabled = false; [0, Math.PI / 4, Math.PI / 2, Math.PI].forEach((face, i) => { const { f, flip } = animFrame(atlas, previewSp, anim, face - Math.PI / 4, t / 1000); if (f) { x.save(); x.translate(45 + i * 90, 120); if (flip) x.scale(-1, 1); x.drawImage(f.img, f.x, f.y, f.w, f.h, -f.ax, -f.ay, f.w, f.h); x.restore(); } }); raf = requestAnimationFrame(loop); };
  cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
  const edit = (s0: Species) => {
    const s: Species = JSON.parse(JSON.stringify(s0)); previewSp = s.sprite;
    const pr: Behavior[] = s.priorities ? [...s.priorities] : [...DEFAULT_PRIORITIES];
    const bt = h('div', {});
    const drawBT = () => {
      bt.innerHTML = '';
      bt.append(h('div', { class: 'small' }, 'Behaviour selector — evaluated top to bottom every half second; the first branch whose conditions hold runs. Drag order with the arrows.'));
      pr.forEach((p, i) => bt.append(h('div', { class: 'node', style: { width: '320px', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '6px', minHeight: '0' } },
        h('b', {}, `${i + 1}. ${p}`), h('span', { class: 'small', style: { flex: '1' } }, BEHAVIOR_DESC[p]),
        h('button', { onclick: () => { if (i > 0) { [pr[i - 1], pr[i]] = [pr[i], pr[i - 1]]; drawBT(); } } }, '▲'), h('button', { onclick: () => { if (i < pr.length - 1) { [pr[i + 1], pr[i]] = [pr[i], pr[i + 1]]; drawBT(); } } }, '▼'),
        h('button', { onclick: () => { pr.splice(i, 1); drawBT(); } }, '✕'))));
      const add = h('select', {}, h('option', {}, '+ add branch'), ...DEFAULT_PRIORITIES.filter((p) => !pr.includes(p)).map((p) => h('option', { value: p }, p))) as HTMLSelectElement;
      add.onchange = () => { if (add.value !== '+ add branch') { pr.push(add.value as Behavior); drawBT(); } };
      bt.append(add);
    };
    drawBT();
    ed.innerHTML = '';
    ed.append(h('h3', {}, `${s.name} (${s.id})`), prev, h('div', { class: 'tabs' }, ...['idle', 'walk', 'attack'].map((a) => h('button', { onclick: () => { anim = a; } }, a))),
      h('div', { class: 'cols' }, h('div', {},
        field('id', s.id, (v) => (s.id = v)), field('name', s.name, (v) => (s.name = v)), field('sprite', s.sprite, (v) => { s.sprite = v; previewSp = v; }, 'text', [...atlas.anims.keys()]),
        field('health', s.hp, (v) => (s.hp = Number(v)), 'number'), field('speed', s.speed, (v) => (s.speed = Number(v)), 'number'), field('damage', s.dmg, (v) => (s.dmg = Number(v)), 'number'),
        field('diet', s.diet, (v) => (s.diet = v as Species['diet']), 'text', ['herbivore', 'carnivore', 'omnivore', 'piscivore']),
        field('temper', s.temper, (v) => (s.temper = v as Species['temper']), 'text', ['skittish', 'passive', 'defensive', 'territorial', 'aggressive']),
        field('social', s.social, (v) => (s.social = v as Species['social']), 'text', ['solitary', 'pair', 'herd', 'pack', 'flock']),
        field('habitat biomes', s.habitat.join(','), (v) => (s.habitat = v.split(',').map((x) => x.trim()) as Species['habitat'])),
        field('spawn weight', s.rarity, (v) => (s.rarity = Number(v)), 'number'), field('sense radius', s.sense, (v) => (s.sense = Number(v)), 'number'),
        field('prey species', (s.prey ?? []).join(','), (v) => (s.prey = v ? v.split(',').map((x) => x.trim()) : undefined)),
        field('foods (taming)', s.foods.join(','), (v) => (s.foods = v.split(',').map((x) => x.trim()))),
        field('taming method', s.tame, (v) => (s.tame = v as Species['tame']), 'text', ['feed', 'trust', 'egg', 'rescue', 'none']), field('taming effort', s.tameEffort, (v) => (s.tameEffort = Number(v)), 'number'),
        field('jobs', s.jobs.join(','), (v) => (s.jobs = v.split(',').map((x) => x.trim()).filter(Boolean) as Species['jobs'])),
        field('loot (id:min:max,…)', s.drops.map((d) => d.slice(0, 3).join(':')).join(', '), (v) => (s.drops = v.split(',').map((x) => x.trim().split(':')).filter((x) => x[0]).map(([a, m, n]) => [a, Number(m) || 1, Number(n) || 1]))),
        field('lore', s.lore, (v) => (s.lore = v))), bt),
      h('button', { class: 'primary', onclick: () => { s.priorities = pr; upsert(cur.species!, s); persist(); render(); } }, 'Save creature to pack'));
  };
  b.append(h('div', { class: 'tabs' }, ...[...cur.species, ...SPECIES].map((s) => h('button', { onclick: () => edit(s) }, s.name))), ed);
  edit(SPECIES[1]);
}
const BEHAVIOR_DESC: Record<Behavior, string> = {
  orders: 'tamed: obey follow/stay/guard/work, defend owner', threat: 'flee or fight players and predators by temper', hunt: 'chase prey when hungry',
  thirst: 'walk to water when thirsty', hunger: 'graze plants (removes them) when hungry', sleep: 'sleep at night (diurnal species)', breed: 'find a mate when fed and grown',
  herd: 'stay close to the herd leader', wander: 'idle or roam (stays near its lair)',
};

function tabDecor(b: HTMLElement) {
  cur.decor ??= [];
  b.append(h('p', { class: 'small' }, 'Plants, trees, crops and structures. Sprites come from the game atlases or your imported PNGs (name the frame <sprite>_0).'));
  const d: Omit<(typeof DECOR)[number], 'id'> = { name: 'my_plant', label: 'My plant', sprite: 'fern', variants: 1, solid: false, sway: 1, harvest: { tool: 'hand', hits: 1, drops: [['fiber', 1, 2]] } };
  b.append(field('name', d.name, (v) => (d.name = v)), field('label', d.label, (v) => (d.label = v)), field('sprite', d.sprite, (v) => (d.sprite = v)), field('solid (blocks movement)', String(d.solid), (v) => (d.solid = v === 'true'), 'text', ['false', 'true']),
    field('harvest tool', d.harvest!.tool, (v) => (d.harvest!.tool = v as 'hand')), field('drops (id:min:max)', 'fiber:1:2', (v) => (d.harvest!.drops = v.split(',').map((x) => x.trim().split(':')).map(([a, m, n]) => [a, Number(m) || 1, Number(n) || 1]))),
    field('light radius', '', (v) => (d.light = Number(v) || undefined), 'number'), field('grows into', '', (v) => (d.growth = v ? { next: v, days: 3 } : undefined)),
    h('button', { class: 'primary', onclick: () => { cur.decor!.push(JSON.parse(JSON.stringify(d))); persist(); render(); } }, 'Add to pack'),
    h('h3', {}, 'In this pack'), ...cur.decor.map((x) => h('div', { class: 'small' }, `${x.label} (${x.name}) sprite ${x.sprite}`)),
    h('h3', {}, 'Built-in'), h('div', { class: 'small' }, DECOR.slice(1).map((x) => x.label).join(' · ')));
}

function tabTechs(b: HTMLElement) {
  cur.techs ??= [];
  const t = { id: 'my_tech', name: 'New technology', era: 1, branch: 'science' as const, cost: 50, res: [['wood', 10]] as [string, number][], req: [] as string[], effect: { research: 0.1 } as Record<string, number>, desc: '' };
  b.append(field('id', t.id, (v) => (t.id = v)), field('name', t.name, (v) => (t.name = v)), field('era', t.era, (v) => (t.era = Number(v)), 'number'),
    field('branch', t.branch, (v) => ((t as { branch: string }).branch = v), 'text', ['agriculture', 'warfare', 'medicine', 'domestication', 'construction', 'manufacturing', 'transport', 'economy', 'science']),
    field('research cost', t.cost, (v) => (t.cost = Number(v)), 'number'), field('requires techs', '', (v) => (t.req = v.split(',').map((x) => x.trim()).filter(Boolean))),
    field('effect (key=value,…)', 'research=0.1', (v) => (t.effect = Object.fromEntries(v.split(',').map((x) => x.split('=')).map(([k, n]) => [k.trim(), Number(n)])))), field('description', '', (v) => (t.desc = v)),
    h('button', { class: 'primary', onclick: () => { cur.techs!.push(JSON.parse(JSON.stringify(t))); persist(); render(); } }, 'Add technology'),
    h('table', {}, ...[...cur.techs, ...TECHS].map((x) => h('tr', {}, h('td', {}, x.name), h('td', { class: 'small' }, `era ${x.era} · ${x.branch} · ${x.cost}`), h('td', { class: 'small' }, x.desc)))));
}

function tabCivs(b: HTMLElement) {
  cur.civs ??= [];
  b.append(h('p', { class: 'small' }, 'Strategic tendencies of each clan (utility weights). The AI still adapts to resources, threats, observed player strategy and past wars.'));
  CIV_DEFS.forEach((c, i) => {
    const ov = cur.civs!.find((x) => x.index === i) ?? { index: i, personality: {} };
    const card = h('div', { class: 'card', style: { margin: '6px 0' } }, h('h3', { style: { color: c.color } }, c.name));
    card.append(field('name', ov.name ?? c.name, (v) => (ov.name = v)), field('colour', ov.color ?? c.color, (v) => (ov.color = v), 'color'));
    for (const k of ['military', 'growth', 'tech', 'economy'] as const) card.append(field(k, ov.personality?.[k] ?? c.personality[k], (v) => { ov.personality = { ...(ov.personality ?? {}), [k]: Number(v) }; }, 'number'));
    card.append(h('button', { onclick: () => { cur.civs = cur.civs!.filter((x) => x.index !== i).concat([ov]); persist(); } }, 'Save'));
    b.append(card);
  });
}

function tabSprites(b: HTMLElement) {
  cur.sprites ??= {};
  const file = h('input', { type: 'file', accept: 'image/png' }) as HTMLInputElement;
  const fw = h('input', { type: 'number', value: 32, style: { width: '60px' } }) as HTMLInputElement, fh = h('input', { type: 'number', value: 32, style: { width: '60px' } }) as HTMLInputElement;
  const names = h('input', { value: 'my_plant_0', style: { width: '320px' } }) as HTMLInputElement;
  const prev = h('div', {});
  b.append(h('p', { class: 'small' }, 'Import a PNG (single sprite or a sheet). Frames are read left-to-right; give one name per frame, comma separated. The pivot is the bottom centre (feet / tile centre). Follow ART_DIRECTION.md: 1 art pixel = 1 game pixel, light from the upper left.'),
    h('div', { class: 'row' }, file, ' frame ', fw, '×', fh, ' names ', names),
    h('button', { class: 'primary', onclick: async () => {
      const f = file.files?.[0]; if (!f) return;
      const dataUrl = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(f); });
      const sh = { dataUrl, fw: Number(fw.value), fh: Number(fh.value), ax: Math.floor(Number(fw.value) / 2), ay: Number(fh.value) - 2, names: names.value.split(',').map((x) => x.trim()) };
      cur.sprites![f.name] = sh; await addSheet(atlas, sh); persist('Sprite imported.'); render();
    } }, 'Import'), prev);
  for (const [k, sh] of Object.entries(cur.sprites)) b.append(h('div', { class: 'card' }, h('b', {}, k), ` ${sh.names.join(', ')} `, h('img', { src: sh.dataUrl, style: { imageRendering: 'pixelated', height: '64px', background: '#2a3a22' } })));
}

render();
void ITEMS;
