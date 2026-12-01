// HUD and windows (DOM). Reads the simulation, sends intents through the session.
import type { Session } from '../session.ts';
import type { Atlas } from '../render/assets.ts';
import { ITEMS, RECIPES, BLOCKS, DECOR, item, type ItemDef } from '../../sim/content.ts';
import { CLASSES, NODES, SPECS, HYBRIDS, HIDDEN, nodeById, type SkillId } from '../../sim/progression.ts';
import { TECHS, ERAS, techById } from '../../sim/tech.ts';
import { BLOODLINE_TRAITS } from '../../sim/realm.ts';
import { HOTBAR, count } from '../../sim/inventory.ts';
import { SPECIES } from '../../sim/species.ts';
import type { Player } from '../../sim/game.ts';
import type { Audio } from '../audio.ts';

const $ = (sel: string, root: ParentNode = document) => root.querySelector(sel) as HTMLElement;
export function h(tag: string, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : document.createTextNode(c));
  return e;
}
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));

export class Hud {
  root: HTMLElement; s: Session; at: Atlas; audio: Audio;
  win: string | null = null; tab = ''; drag: number | null = null;
  tip: HTMLElement; feedSeen = 0; toastT = 0; bannerT = 0;
  portrait: HTMLCanvasElement; mini: HTMLCanvasElement; miniT = 0; miniImg: ImageData | null = null;
  onClose: (() => void) | null = null;
  dialogNpc: number | null = null;
  chest: [number, number, number] | null = null;
  scale = 1; iconUrl = 'assets/icons.png';
  mode: () => string = () => 'adventure';

  constructor(root: HTMLElement, s: Session, at: Atlas, audio: Audio) {
    this.root = root; this.s = s; this.at = at; this.audio = audio;
    root.innerHTML = '';
    root.append(
      h('div', { id: 'status' }, h('div', { id: 'portrait' }, h('canvas', { width: 42, height: 42 }), h('div', { class: 'lvl' }, '1')),
        h('div', {}, h('div', { class: 'bars' }, bar('hp', '#e03a3a', '❤'), bar('st', '#f0c030', '⚡'), bar('hu', '#e08a30', '🍖'), bar('th', '#3a9ae0', '💧'), bar('wa', '#e8705a', '🔥')),
          h('div', { id: 'title' }), h('div', { id: 'buffs' }))),
      h('div', { id: 'clan', class: 'panel' }),
      h('div', { id: 'clock', class: 'panel' }),
      h('div', { id: 'menu' },
        ...[['inv', '🎒', 'Inventory & crafting (E)'], ['skills', '✦', 'Skills (K)'], ['civ', '🏛', 'Civilization (C)'], ['beasts', '🦖', 'Creatures (B)'], ['chron', '📜', 'Chronicle & legacy (J)'], ['set', '⚙', 'Settings']]
          .map(([id, g, t]) => h('button', { title: t, onclick: () => this.toggle(id) }, g, h('span', { class: 'badge hidden', id: 'badge-' + id })))),
      h('div', { id: 'minimap', class: 'panel' }, h('canvas', { width: 96, height: 96 }), h('div', { class: 'coords' })),
      h('div', { id: 'rightcol' }),
      h('div', { id: 'hotbar', class: 'panel' }),
      h('div', { id: 'hint', class: 'panel' }),
      h('div', { id: 'feed' }),
      h('div', { id: 'toast' }),
      h('div', { id: 'banner' }),
      h('div', { id: 'window', class: 'panel win hidden' }),
      h('div', { id: 'dialog', class: 'panel hidden' }),
    );
    this.tip = h('div', { class: 'panel tooltip hidden' }); document.body.append(this.tip);
    this.portrait = $('#portrait canvas', root) as HTMLCanvasElement;
    this.mini = $('#minimap canvas', root) as HTMLCanvasElement;
    $('#minimap', root).addEventListener('click', () => this.toggle('map'));
    this.buildHotbar();
  }

  get me(): Player | undefined { return this.s.game.players.get(this.s.me); }

  iconStyle(id: string, scale = 2): string {
    const f = this.at.get(id); if (!f) return '';
    return `background-image:url(${this.iconUrl});background-size:${512 * scale}px auto;background-position:-${f.x * scale}px -${f.y * scale}px;width:${f.w * scale}px;height:${f.h * scale}px`;
  }
  icon(id: string, scale = 2, cls = 'ico') { const e = h('span', { class: cls }); e.setAttribute('style', this.iconStyle(id, scale)); return e; }

  buildHotbar() {
    const hb = $('#hotbar', this.root); hb.innerHTML = '';
    for (let i = 0; i < HOTBAR; i++) {
      const sl = h('div', { class: 'slot', 'data-i': i }, h('span', { class: 'k' }, i < 9 ? String(i + 1) : i === 9 ? '0' : i === 10 ? '-' : '='));
      sl.addEventListener('click', () => { this.s.send({ t: 'select', slot: i }); this.audio.sfx('ui'); });
      this.slotEvents(sl, i);
      hb.append(sl);
    }
  }

  slotEvents(el: HTMLElement, i: number) {
    el.addEventListener('mouseenter', (e) => this.showTip(e as MouseEvent, i));
    el.addEventListener('mouseleave', () => this.tip.classList.add('hidden'));
    el.addEventListener('mousedown', (e) => { if ((e as MouseEvent).button === 0 && this.win === 'inv') { this.drag = i; } });
    el.addEventListener('mouseup', () => { if (this.drag !== null && this.drag !== i) { this.s.send({ t: 'swap', a: this.drag, b: i }); this.audio.sfx('ui'); } this.drag = null; });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); const p = this.me; if (!p) return; const st = i >= 100 ? p.equip[(['head', 'body', 'legs', 'shield', 'trinket'] as const)[i - 100]] : p.inv[i]; if (!st) return; this.s.send({ t: 'use', slot: i }); });
  }

  fillSlot(el: HTMLElement, st: { id: string; n: number; dur?: number; q?: number } | null) {
    for (const c of [...el.querySelectorAll('.ico,.n,.dur')]) c.remove();
    el.className = el.className.replace(/ r-\w+/g, '');
    if (!st) return;
    const d = ITEMS.get(st.id);
    if (d?.rarity && d.rarity !== 'common') el.classList.add('r-' + d.rarity);
    el.append(this.icon(st.id, 2));
    if (st.n > 1) el.append(h('span', { class: 'n' }, String(st.n)));
    if (st.dur !== undefined && d?.durability) { const dd = h('div', { class: 'dur' }, h('i', { style: { width: `${(st.dur / d.durability) * 100}%` } })); el.append(dd); }
  }

  showTip(e: MouseEvent, i: number) {
    const p = this.me; if (!p) return;
    const st = i >= 100 ? p.equip[(['head', 'body', 'legs', 'shield', 'trinket'] as const)[i - 100]] : p.inv[i];
    if (!st) return;
    const d = item(st.id);
    this.tip.innerHTML = '';
    this.tip.append(h('div', { class: 't r-' + (d.rarity ?? 'common') }, d.name + (st.q ? ' ' + '★'.repeat(st.q) : '')), h('div', { class: 'small' }, `${d.rarity ?? 'common'} ${d.kind}`));
    if (d.weapon) this.tip.append(h('div', {}, `Damage ${d.weapon.dmg}${d.weapon.ranged ? ` · range ${d.weapon.reach}` : ''} · speed ${d.weapon.speed}`));
    if (d.tool) this.tip.append(h('div', {}, `${d.tool.type} tier ${d.tool.tier} · power ${d.tool.power}`));
    if (d.armor) this.tip.append(h('div', {}, `Defence ${d.armor.def} (${d.armor.slot})`));
    if (d.food) this.tip.append(h('div', {}, `Food +${d.food.hunger}${d.food.thirst ? ` · water +${d.food.thirst}` : ''}${d.food.hp ? ` · health ${d.food.hp > 0 ? '+' : ''}${d.food.hp}` : ''}`));
    if (d.weapon?.special || d.armor?.special) this.tip.append(h('div', { style: { color: '#c0a0ff' } }, '✦ ' + (d.weapon?.special ?? d.armor?.special)));
    if (d.desc) this.tip.append(h('div', { class: 'small' }, d.desc));
    this.tip.append(h('div', { class: 'small' }, i >= 100 ? 'Right-click: unequip' : d.food ? 'Right-click: eat' : d.armor ? 'Right-click: equip' : d.places ? 'Select and right-click the world to place' : ''));
    this.tip.style.left = e.clientX + 14 + 'px'; this.tip.style.top = e.clientY - 10 + 'px';
    this.tip.classList.remove('hidden');
  }

  toggle(id: string) { this.audio.sfx('ui'); if (this.win === id) this.close(); else this.open(id); }
  close() { this.win = null; $('#window', this.root).classList.add('hidden'); this.tip.classList.add('hidden'); this.onClose?.(); }
  open(id: string, tab = '') { this.win = id; this.tab = tab; this.renderWindow(); $('#window', this.root).classList.remove('hidden'); }

  // ------------------------------------------------------------------ per-frame update
  update(hover: string) {
    const g = this.s.game, p = this.me;
    if (!p) return;
    setBar('hp', p.hp, p.maxHp); setBar('st', p.stamina, 100); setBar('hu', p.hunger, 100); setBar('th', p.thirst, 100); setBar('wa', p.warmth, 100);
    const lv = CLASSES.reduce((t, c) => t + p.prog.classLevel(c.id), 0) + 1;
    $('#portrait .lvl', this.root).textContent = String(lv);
    $('#title', this.root).textContent = `${p.name} — ${p.prog.title()}`;
    $('#buffs', this.root).innerHTML = Object.keys(p.buffs).map((b) => `<span>${b.replace('_', ' ')}</span>`).join('');
    // hotbar
    const slots = this.root.querySelectorAll('#hotbar .slot');
    slots.forEach((el, i) => { el.classList.toggle('sel', i === p.sel); this.fillSlotCached(el as HTMLElement, p.inv[i], 'h' + i); });
    // clock
    const c = g.calendar();
    const hh = Math.floor(c.hour), mm = Math.floor((c.hour - hh) * 60);
    const wk = g.weather.kind;
    const temp = Math.round((g.world.biomeAt(Math.floor(p.x), Math.floor(p.y)) === 'snow' ? -6 : g.world.biomeAt(Math.floor(p.x), Math.floor(p.y)) === 'desert' ? 38 : 24) + [2, 6, -2, -10][c.season] + (g.daylight() - 0.5) * 8);
    const wtxt = wk === 'clear' ? (g.daylight() > 0.2 ? '☀ Clear' : '☾ Clear') : wk === 'rain' ? '🌧 Rain' : wk === 'storm' ? '⛈ Storm' : wk === 'fog' ? '🌫 Fog' : '❄ Snow';
    this.setHtml('#clock', `<span>${['🌱', '☀', '🍂', '❄'][c.season]} ${c.seasonName}, Day ${c.dayOfYear + 1} · Year ${(g.realm?.yearOfCycle(g) ?? c.year) + 1}</span><span class="sep"></span><span>${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}</span><span class="sep"></span><span>${wtxt} ${temp}°C</span>`);
    // hint
    this.setHtml('#hint', hover);
    // feed
    const feed = $('#feed', this.root);
    while (this.feedSeen < g.events.length) {
      const e = g.events[this.feedSeen++];
      if (e.kind === 'weather' && Math.random() < 0.5) continue;
      const d = h('div', { class: e.important ? 'imp' : '' }, e.text);
      feed.append(d); setTimeout(() => d.remove(), e.important ? 14000 : 8000);
      if (feed.children.length > 7) feed.firstElementChild?.remove();
      if (e.kind === 'war' || e.kind === 'era' || (e.kind === 'boss')) this.banner(e.text.replace(/^[^\w]+/, ''), e.kind === 'era' ? 'A new age begins' : '');
    }
    if (performance.now() > this.toastT) $('#toast', this.root).textContent = '';
    if (performance.now() > this.bannerT) $('#banner', this.root).innerHTML = '';
    this.slowT = (this.slowT ?? 0) + 1;
    if (this.slowT % 15 === 0) { this.updateSide(); if (this.win && this.win !== 'map' && this.win !== 'chron' && this.win !== 'set') this.renderWindow(true); }
    if (this.slowT % 6 === 0) this.drawPortrait(p);
    if (this.slowT % 30 === 1) this.drawMinimap(p);
  }
  slowT = 0;
  private cache = new Map<string, string>();
  setHtml(sel: string, html: string) { if (this.cache.get(sel) === html) return; this.cache.set(sel, html); $(sel, this.root).innerHTML = html; }
  fillSlotCached(el: HTMLElement, st: { id: string; n: number; dur?: number; q?: number } | null, key: string) {
    const sig = st ? `${st.id}:${st.n}:${st.dur}` : '';
    if (this.cache.get(key) === sig) return; this.cache.set(key, sig); this.fillSlot(el, st);
  }
  toast(text: string) { $('#toast', this.root).textContent = text; this.toastT = performance.now() + 2600; }
  banner(big: string, sub: string) { $('#banner', this.root).innerHTML = `<div class="big">${esc(big)}</div><div class="sub">${esc(sub)}</div>`; this.bannerT = performance.now() + 5000; }

  drawPortrait(p: Player) {
    const c = this.portrait.getContext('2d')!; c.imageSmoothingEnabled = false; c.clearRect(0, 0, 42, 42);
    const f = this.at.get(`${spriteFor(p)}_idle_s_0`); if (!f) return;
    c.drawImage(f.img, f.x + f.ax - 14, f.y + f.ay - 46, 28, 28, 0, 0, 42, 42);
  }

  drawMinimap(p: Player) {
    const g = this.s.game, w = g.world, c = this.mini.getContext('2d')!;
    const R = 48, img = c.createImageData(96, 96);
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      // rotate 45° so the minimap matches the isometric view (north-up = screen-up)
      const u = (x - 48) / 2, v = (y - 48) / 2;
      const wx = Math.floor(p.x + u + v), wy = Math.floor(p.y - u + v);
      const i = (y * 96 + x) * 4;
      if (!w.inside(wx, wy) || Math.hypot(x - 48, y - 48) > R) { img.data[i + 3] = 0; continue; }
      const z = w.surface(wx, wy), b = BLOCKS[w.get(wx, wy, z)];
      const col = parseInt(b.map.slice(1), 16);
      const sh = 0.55 + Math.min(1, z / w.H) * 0.7 - (w.surface(wx - 1, wy - 1) > z ? 0.15 : 0);
      const dec = w.decorAt(wx, wy, z + 1); const tree = dec && DECOR[dec].tall ? 0.7 : 1;
      img.data[i] = ((col >> 16) & 255) * sh * tree; img.data[i + 1] = ((col >> 8) & 255) * sh * (tree < 1 ? 0.9 : 1); img.data[i + 2] = (col & 255) * sh * tree; img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    const dot = (wx: number, wy: number, col: string, r = 1.5) => { const dx = wx - p.x, dy = wy - p.y; const x = 48 + (dx - dy), y = 48 + (dx + dy); if (Math.hypot(x - 48, y - 48) < R) { c.fillStyle = col; c.fillRect(x - r, y - r, r * 2, r * 2); } };
    for (const cr of g.creatures) if (cr.hp > 0) dot(cr.x, cr.y, cr.sp.boss ? '#ff3a1a' : cr.tamedBy ? '#80ff80' : cr.sp.temper === 'aggressive' ? '#ff8a5a' : '#f0e0a0', cr.sp.boss ? 2.5 : 1);
    for (const civ of g.realm?.civs ?? []) dot(civ.home[0], civ.home[1], civ.color, 2.5);
    for (const poi of w.meta.pois) if (poi.kind === 'ruin' || poi.kind === 'dungeon' || poi.kind === 'volcano') dot(poi.x, poi.y, poi.kind === 'dungeon' ? '#c060ff' : poi.kind === 'volcano' ? '#ff7a20' : '#a8a0c0', 2);
    for (const o of g.players.values()) if (o.online && o !== p) dot(o.x, o.y, '#60c0ff', 2);
    c.fillStyle = '#fff'; c.beginPath(); c.arc(48, 48, 2.5, 0, Math.PI * 2); c.fill();
    $('#minimap .coords', this.root).textContent = `${Math.floor(p.x)}, ${Math.floor(p.y)} · ${g.world.biomeAt(Math.floor(p.x), Math.floor(p.y))}`;
  }

  updateSide() {
    const g = this.s.game, r = g.realm, p = this.me;
    if (!r || !p) return;
    const civ = r.civs[p.civ];
    const members = r.npcs.filter((n) => n.alive && n.civ === civ.id);
    const jobs: Record<string, number> = {}; for (const n of members) jobs[n.job] = (jobs[n.job] ?? 0) + 1;
    const players = [...g.players.values()].filter((q) => q.online).length;
    this.setHtml('#clan', `<h3>🏠 ${esc(civ.name)}</h3><div class="row"><span>Population</span><span>${members.length} villagers + ${players} player${players > 1 ? 's' : ''}</span></div>
      <div class="row"><span>Morale</span><span style="color:${civ.morale > 50 ? '#6ac050' : '#e05a4a'}">${civ.morale > 70 ? '😊' : civ.morale > 40 ? '😐' : '😟'} ${Math.round(civ.morale)}%</span></div>
      <div class="row"><span>Food stores</span><span>${Math.floor(civ.stock.food ?? 0)} (${Math.floor((civ.stock.food ?? 0) / Math.max(1, members.length * 1.2))} days)</span></div>
      <div class="jobgrid">${Object.entries(jobs).sort((a, b) => b[1] - a[1]).map(([j, n]) => `<span>${jobIcon(j)} ${j}s</span><span>${n}</span>`).join('')}</div>`);
    const cd = r.warCountdownDays(g);
    const quests = r.quests.filter((q) => !q.done && q.civ === p.civ).slice(0, 3);
    const tamed = g.creatures.filter((c) => c.tamedBy === p.id && c.hp > 0);
    const tech = civ.researching ? techById.get(civ.researching) : null;
    const era = ERAS[r.era - 1];
    const myPow = r.armyPower(g, civ);
    const rivals = r.civs.filter((c) => c.id !== civ.id && c.alive).map((c) => civ.intel[c.id].seen >= 0 ? civ.intel[c.id].army : NaN);
    const known = rivals.filter((x) => !isNaN(x));
    const strongest = known.length ? Math.max(...known) : NaN;
    // First steps: guided objectives checked against real state; they vanish once done
    const has = (id: string, n = 1) => count(p.inv, id) >= n || p.inv.some((st) => st?.id === id && st.n >= n);
    const steps: [string, string, () => boolean][] = [
      ['wood', 'Chop a tree for 5 wood (click it with the axe)', () => has('wood', 5) || !!p.prog.feats.made_workbench],
      ['stone', 'Mine 2 stone (select the pick, hold on rock)', () => has('stone', 2) || !!p.prog.xp.mining || !!p.prog.feats.made_workbench],
      ['bench', 'Craft something at a workbench (E) — the camp has one', () => !!p.prog.feats.made_at_station],
      ['food', 'Find food: berries, nuts, or hunt and cook at a campfire', () => p.prog.skillLevel('survival') >= 1 || has('cooked_meat')],
      ['tame', 'Win a creature\'s trust: feed it its favourite food', () => g.creatures.some((c) => c.tamedBy === p.id)],
      ['skill', 'Learn a specialization node (K)', () => p.prog.learned.length > 0],
      ['clan', 'Give surplus to your clan (Inventory → Give)', () => !!p.prog.xp.leading],
    ];
    const todo = steps.filter((st) => !p.prog.feats['tut_' + st[0]]);
    for (const st of todo) if (st[2]()) { p.prog.feats['tut_' + st[0]] = 1; this.toast('✓ ' + st[1].split(' (')[0]); this.audio.sfx('levelup'); }
    const left = steps.filter((st) => !p.prog.feats['tut_' + st[0]]).slice(0, 3);
    const tut = left.length ? `<div class="panel"><h3>✦ First steps</h3>${left.map((st, i) => `<div class="qline"><span class="box"></span><span${i ? ' class="small"' : ''}>${st[1]}</span></div>`).join('')}</div>` : '';
    this.setHtml('#rightcol', tut + `
      <div class="panel"><h3>⚔ The Great War</h3>${r.war?.active ? `<div class="war-days">THE WAR IS ON — ${Math.max(0, Math.ceil(r.war.end - g.day))} days left</div>` : `<div>All clans march in <span class="war-days">${Math.max(0, Math.floor(cd))} days ${Math.floor((cd % 1) * 24)}h</span></div>`}
        <div class="small">Our strength ${Math.round(myPow)} · strongest rival ${isNaN(strongest) ? 'unknown (no scouts)' : '~' + Math.round(strongest)}</div>
        <div class="prog"><i style="width:${Math.min(100, (myPow / Math.max(1, isNaN(strongest) ? myPow : strongest)) * 50)}%"></i></div></div>
      ${quests.length ? `<div class="panel"><h3>📜 Requests</h3>${quests.map((q) => `<div class="qline"><span class="box"></span><span>${esc(q.text.split('“')[1]?.split('”')[0]?.slice(0, 90) ?? q.text)}${q.n ? ` <b>(${q.n} left)</b>` : ''}</span></div>`).join('')}</div>` : ''}
      ${tamed.length ? `<div class="panel"><h3>🦖 Companions</h3>${tamed.slice(0, 3).map((c) => `<div class="qline"><span>${esc(c.name ?? '')} — ${c.sp.name} <span class="small">${c.order}${c.age < c.sp.adultDays ? ' · young' : ''} · ${Math.round(c.hp)}/${Math.round(c.maxHp)}</span></span></div>`).join('')}</div>` : ''}
      <div class="panel"><h3>⚙ Progress & Technology</h3><div class="small">Current era: ${era.name} · cycle ${r.cycle}</div>
        <div class="eras">${ERAS.slice(Math.max(0, r.era - 2), r.era + 2).map((e) => `<span class="${e.n === r.era ? 'now' : ''}">${e.name.replace(' Era', '').replace(' Age', '')}</span>`).join('→')}</div>
        ${tech ? `<div class="small">Researching ${tech.name}</div><div class="prog"><i style="width:${Math.min(100, civ.research / tech.cost * 100)}%"></i></div>` : '<div class="small">No research possible — gather and contribute resources.</div>'}</div>`);
    const pts = p.prog.points();
    const b = $('#badge-skills', this.root); b.classList.toggle('hidden', pts <= 0); b.textContent = String(pts);
  }

  // ------------------------------------------------------------------ windows
  renderWindow(refresh = false) {
    const W = $('#window', this.root);
    if (refresh && this.drag !== null) return;
    const g = this.s.game, p = this.me; if (!p) return;
    const scroll = W.querySelector('.body')?.scrollTop ?? 0;
    W.innerHTML = '';
    const head = h('div', { class: 'head' }, h('h2', {}, { chest: 'Storage', inv: 'Inventory & Crafting', skills: 'Mastery & Skills', civ: 'Civilization', beasts: 'Creatures', chron: 'Chronicle & Legacy', set: 'Settings', map: 'World Map', help: 'How to play' }[this.win!] ?? ''), h('button', { onclick: () => this.close() }, '✕'));
    const body = h('div', { class: 'body' });
    W.append(head, body);
    if (this.win === 'inv') this.winInventory(body, p);
    else if (this.win === 'skills') this.winSkills(body, p);
    else if (this.win === 'civ') this.winCiv(body, p);
    else if (this.win === 'beasts') this.winBeasts(body, p);
    else if (this.win === 'chron') this.winChronicle(body, p);
    else if (this.win === 'set') this.winSettings(body);
    else if (this.win === 'map') this.winMap(body, p);
    else if (this.win === 'help') body.innerHTML = HELP;
    else if (this.win === 'chest') this.winChest(body, p);
    body.scrollTop = scroll;
    void g;
  }

  winInventory(body: HTMLElement, p: Player) {
    const eq = h('div', { class: 'card' }, h('h3', {}, 'Equipment'));
    const eqRow = h('div', { class: 'grid' });
    (['head', 'body', 'legs', 'shield', 'trinket'] as const).forEach((k, i) => { const sl = h('div', { class: 'slot', title: k }); this.fillSlot(sl, p.equip[k]); if (!p.equip[k]) sl.append(h('span', { class: 'small' }, k)); this.slotEvents(sl, 100 + i); eqRow.append(sl); });
    eq.append(eqRow, h('div', { class: 'small' }, `Defence ${this.s.game.defense(p).toFixed(0)} · Drag items between slots. Right-click to use/equip.`));
    const bag = h('div', { class: 'card' }, h('h3', {}, 'Backpack'));
    const grid = h('div', { class: 'grid' });
    p.inv.forEach((st, i) => { const sl = h('div', { class: 'slot' + (i < HOTBAR ? ' hb' : '') }); if (i < HOTBAR) sl.append(h('span', { class: 'k' }, '·')); this.fillSlot(sl, st); this.slotEvents(sl, i); grid.append(sl); });
    bag.append(grid, h('div', { class: 'row', style: { marginTop: '6px', display: 'flex', gap: '6px' } },
      h('button', { onclick: () => { const st = p.inv[p.sel]; if (st) this.s.send({ t: 'give', civ: p.civ, item: st.id, n: st.n }); } }, '🏛 Give selected to clan stockpile'),
      h('button', { onclick: () => this.s.send({ t: 'drop', slot: p.sel }) }, 'Drop selected')));
    // crafting
    const g = this.s.game;
    const stations = ['campfire', 'workbench', 'kiln', 'tanning', 'loom'].filter((st) => g.nearStation(p, st));
    const craft = h('div', { class: 'card' }, h('h3', {}, 'Crafting'), h('div', { class: 'small' }, `Stations nearby: ${stations.length ? stations.join(', ') : 'none (hand crafting only)'}`));
    const tabs = h('div', { class: 'tabs' });
    const cats = ['all', 'tools', 'weapons', 'armor', 'food', 'building', 'materials'];
    const cur = this.tab || 'all';
    for (const c of cats) tabs.append(h('button', { class: c === cur ? 'on' : '', onclick: () => { this.tab = c; this.renderWindow(); } }, c));
    craft.append(tabs);
    const catOf = (d: ItemDef) => d.kind === 'tool' ? 'tools' : d.kind === 'weapon' || d.kind === 'ammo' ? 'weapons' : d.kind === 'armor' ? 'armor' : d.kind === 'food' ? 'food' : d.kind === 'block' || d.kind === 'decor' ? 'building' : 'materials';
    const list = h('div', {});
    const recs = RECIPES.filter((r) => (cur === 'all' || catOf(item(r.out[0])) === cur) && (!r.era || (g.realm?.era ?? 1) >= r.era));
    recs.sort((a, b) => Number(this.canCraft(p, b)) - Number(this.canCraft(p, a)));
    for (const r of recs) {
      const ok = this.canCraft(p, r);
      const d = item(r.out[0]);
      const row = h('div', { class: 'recipe' + (ok ? '' : ' no'), title: d.desc ?? '' },
        this.icon(r.out[0], 2), h('div', { style: { flex: '1' } }, h('div', { class: 'r-' + (d.rarity ?? 'common') }, `${d.name}${r.out[1] > 1 ? ' ×' + r.out[1] : ''}`),
          h('div', { class: 'ins' }, ...r.ins.map(([id, n]) => h('span', { style: { color: count(p.inv, id) >= n ? '#c8e8a0' : '#e08a7a' } }, this.icon(id, 1, 'ico s'), `${n} ${item(id).name}`)),
            r.station ? h('span', { style: { color: stations.includes(r.station) ? '#c8e8a0' : '#e08a7a' } }, `@ ${r.station}`) : null, r.skill ? h('span', { style: { color: p.prog.knows(r.skill) ? '#c8e8a0' : '#c0a0ff' } }, `✦ ${SPECS[r.skill]?.name ?? r.skill}`) : null)),
        h('button', { disabled: !ok, onclick: () => { this.s.send({ t: 'craft', recipe: r.id, n: 1 }); this.audio.sfx('craft'); } }, 'Craft'),
        h('button', { disabled: !ok, onclick: () => { this.s.send({ t: 'craft', recipe: r.id, n: 10 }); this.audio.sfx('craft'); } }, '×10'));
      list.append(row);
    }
    craft.append(list);
    body.append(h('div', { class: 'cols' }, h('div', {}, eq, bag), craft));
  }
  canCraft(p: Player, r: (typeof RECIPES)[number]) {
    const g = this.s.game;
    return r.ins.every(([id, n]) => count(p.inv, id) >= n) && (!r.station || g.nearStation(p, r.station)) && (!r.skill || p.prog.knows(r.skill));
  }

  winChest(body: HTMLElement, p: Player) {
    const [x, y, z] = this.chest!; const g = this.s.game;
    const box = g.container(x, y, z);
    if (!box || !g.inReach(p, x, y, z, 0.5)) { this.close(); return; }
    const grid = (slots: (typeof p.inv), dir: 'put' | 'take', title: string) => {
      const c = h('div', { class: 'card' }, h('h3', {}, title, h('span', { class: 'small' }, ' — click to move')));
      const gr = h('div', { class: 'grid' });
      slots.forEach((st, i) => { const sl = h('div', { class: 'slot' }); this.fillSlot(sl, st); sl.addEventListener('click', () => { this.s.send({ t: 'store', x, y, z, slot: i, dir }); this.audio.sfx('pickup'); setTimeout(() => this.renderWindow(), 60); }); gr.append(sl); });
      c.append(gr); return c;
    };
    body.append(h('div', { class: 'cols' }, grid(box, 'take', 'Chest'), grid(p.inv, 'put', 'Backpack')));
  }

  winSkills(body: HTMLElement, p: Player) {
    const pr = p.prog;
    body.append(h('div', { class: 'small' }, `You are a Survivor shaped by what you do. Activity raises class mastery; each mastery level gives a skill point. Points available: `), h('b', { style: { color: '#f0c860', fontSize: '18px' } }, String(pr.points())));
    const sk = h('div', { class: 'card', style: { margin: '6px 0' } }, h('h3', {}, 'Activities'));
    const tbl = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: '2px 10px', fontSize: '13px' } });
    for (const s of ['gathering', 'mining', 'farming', 'cooking', 'hunting', 'archery', 'combat', 'taming', 'breeding', 'crafting', 'building', 'healing', 'survival', 'fishing', 'exploring', 'leading', 'trading'] as SkillId[]) tbl.append(h('span', {}, `${s} `, h('b', {}, String(pr.skillLevel(s)))));
    sk.append(tbl); body.append(sk);
    if (pr.hybrids().length || pr.hidden().length) body.append(h('div', { class: 'card' }, h('h3', {}, '✦ Hybrid & hidden paths'), ...pr.hybrids().map((x) => h('div', {}, h('b', {}, x.name), ' — ' + x.desc)), ...pr.hidden().map((x) => h('div', { style: { color: '#c0a0ff' } }, h('b', {}, x.name), ' — ' + x.desc))));
    for (const c of CLASSES) {
      const lvl = pr.classLevel(c.id);
      const card = h('div', { class: 'card', style: { margin: '6px 0' } }, h('h3', {}, h('span', { style: { color: c.color } }, c.name), h('span', { class: 'small' }, ` mastery ${lvl} · from ${Object.keys(c.skills).join(', ')}`)), h('div', { class: 'prog' }, h('i', { style: { width: `${pr.classProgress(c.id) * 100}%` } })));
      for (const sid of c.specs) {
        const sp = h('div', { class: 'spec' }, h('span', { class: 'nm' }, SPECS[sid].name), h('span', { class: 'small' }, ' — ' + SPECS[sid].desc), h('br'));
        for (const n of NODES.filter((x) => x.spec === sid)) {
          const have = pr.learned.includes(n.id), why = pr.canLearn(n.id);
          sp.append(h('div', { class: 'node' + (have ? ' have' : why === null ? ' can' : ''), title: why ?? 'Click to learn', onclick: () => { if (why === null) { this.s.send({ t: 'learn', skill: n.id }); this.audio.sfx('levelup'); } } },
            h('b', {}, `${n.tier}. ${n.name}`), h('span', {}, n.desc), h('span', { class: 'small' }, have ? 'learned' : why ?? 'learn (1 pt)')));
        }
        card.append(sp);
      }
      body.append(card);
    }
    body.append(h('div', { class: 'card' }, h('h3', {}, 'Known hybrids'), ...HYBRIDS.map((x) => h('div', { class: 'small' }, `${x.name}: ${x.needs.map((n) => n.startsWith('@') ? 'any ' + n.slice(1) + ' path' : SPECS[n].name).join(' + ')}`)), h('div', { class: 'small' }, `…and ${HIDDEN.length} hidden paths nobody has written down.`)));
    void nodeById;
  }

  winCiv(body: HTMLElement, p: Player) {
    const g = this.s.game, r = g.realm!; const civ = r.civs[p.civ];
    const tabs = h('div', { class: 'tabs' });
    const cur = this.tab || 'clans';
    for (const [k, l] of [['clans', 'Clans & diplomacy'], ['tech', 'Technology'], ['council', 'Council orders'], ['people', 'Villagers']]) tabs.append(h('button', { class: k === cur ? 'on' : '', onclick: () => { this.tab = k; this.renderWindow(); } }, l));
    body.append(tabs);
    if (cur === 'clans') {
      const rows = r.civs.map((c) => {
        const intel = civ.intel[c.id], mine = c.id === civ.id;
        const pop = mine ? r.pop(c) : intel.seen >= 0 ? '~' + Math.round(intel.pop) : '?';
        const army = mine ? Math.round(r.armyPower(g, c)) : intel.seen >= 0 ? '~' + Math.round(intel.army) : '?';
        const tech = mine ? c.techs.length : intel.seen >= 0 ? '~' + Math.round(intel.tech) : '?';
        const rel = mine ? '—' : `${Math.round(civ.relations[c.id])}`;
        const tend = c.id === 0 ? 'humanity' : (['', 'military', 'population & nature', 'technology', 'economy & diplomacy'][c.id]);
        return `<tr><td style="color:${c.color}">${c.alive ? '' : '☠ '}${esc(c.name)}</td><td>${tend}</td><td>${pop}</td><td>${army}</td><td>${tech}</td><td>${rel}</td><td>${mine ? 'now' : intel.seen >= 0 ? 'day ' + intel.seen : 'never'}</td></tr>`;
      }).join('');
      body.insertAdjacentHTML('beforeend', `<table><tr><th>Clan</th><th>Tendency</th><th>People</th><th>Army</th><th>Techs</th><th>Relation</th><th>Last scouted</th></tr>${rows}</table>
        <p class="small">Numbers about rivals come from scouts and traders and can be wrong or stale. AI clans obey the same rules: they gather, farm, breed, build and research with real resources.</p>`);
      if (r.war) body.insertAdjacentHTML('beforeend', `<div class="card"><h3>War reports</h3>${r.war.battles.slice(-8).reverse().map((b) => `<div class="small">Day ${b.day}: ${esc(b.text)}</div>`).join('')}</div>`);
    } else if (cur === 'tech') {
      for (const era of ERAS.filter((e) => TECHS.some((t) => t.era === e.n))) {
        const card = h('div', { class: 'card', style: { margin: '6px 0' } }, h('h3', {}, `${era.name} ${era.n > r.era ? '🔒' : ''}`));
        for (const t of TECHS.filter((x) => x.era === era.n)) {
          const have = civ.techs.includes(t.id), now = civ.researching === t.id;
          card.append(h('div', { class: 'node' + (have ? ' have' : now ? ' can' : ''), title: t.desc }, h('b', {}, t.name), h('span', { class: 'small' }, `${t.branch} · ${t.cost} research`), h('span', {}, t.res.map(([id, n]) => `${n} ${ITEMS.get(id)?.name ?? id}`).join(', ')), h('span', { class: 'small' }, have ? 'known' : now ? `researching ${Math.floor(civ.research)}/${t.cost}` : t.req.length ? 'needs ' + t.req.map((q) => techById.get(q)?.name).join(', ') : '')));
        }
        body.append(card);
      }
      body.append(h('div', { class: 'small' }, `Later eras (${ERAS.filter((e) => e.playable === 'planned').map((e) => e.name).join(', ')}) are on the roadmap.`));
    } else if (cur === 'council') {
      body.append(h('p', {}, 'Tell the clan council what to prioritise. Villagers pick jobs from these priorities and their own skills.'));
      const row = h('div', { class: 'tabs' });
      for (const [k, l] of [[null, 'Balanced'], ['food', 'Food'], ['growth', 'Growth'], ['military', 'Military'], ['research', 'Research'], ['build', 'Building'], ['trade', 'Trade'], ['beasts', 'Beasts']] as [string | null, string][])
        row.append(h('button', { class: civ.focus === k ? 'on' : '', onclick: () => { civ.focus = k; this.renderWindow(); } }, l));
      body.append(row, h('div', { class: 'card' }, h('h3', {}, 'Stockpile'), h('div', { class: 'small' }, Object.entries(civ.stock).filter(([, v]) => v >= 1).map(([k, v]) => `${ITEMS.get(k)?.name ?? k}: ${Math.floor(v)}`).join(' · ') || 'empty'),
        h('div', { class: 'small' }, 'Give items from your backpack (Inventory → “Give to clan”) to feed research, arm soldiers and fill the stores.')));
    } else {
      const people = r.npcs.filter((n) => n.alive && n.civ === civ.id).slice(0, 80);
      body.insertAdjacentHTML('beforeend', `<table><tr><th>Name</th><th>Age</th><th>Job</th><th>Mood</th><th>Family</th><th>Ambition</th><th>Memory</th></tr>${people.map((n) => `<tr><td>${esc(n.name)}</td><td>${Math.floor(r.ageYears(g, n))}</td><td>${jobIcon(n.job)} ${n.job}</td><td>${Math.round(n.mood)}</td><td>${n.partner ? '♥' : ''}${n.children.length ? ' ' + n.children.length + ' child' : ''}</td><td class="small">${esc(n.ambition)}</td><td class="small">${esc(n.memory[n.memory.length - 1] ?? '')}</td></tr>`).join('')}</table>`);
    }
  }

  winBeasts(body: HTMLElement, p: Player) {
    const g = this.s.game;
    const mine = g.creatures.filter((c) => c.tamedBy === p.id && c.hp > 0);
    if (!mine.length) body.append(h('p', {}, 'No companions yet. Feed wild creatures their favourite food (select it, then right-click the creature). Some need trust over days, some must be raised from eggs, some only follow someone who rescued them.'));
    for (const c of mine) {
      const card = h('div', { class: 'card', style: { margin: '6px 0' } }, h('h3', {}, `${c.name} — ${c.sp.name}`),
        h('div', { class: 'small' }, `HP ${Math.round(c.hp)}/${Math.round(c.maxHp)} · age ${c.age.toFixed(1)} days (${c.age < c.sp.adultDays ? 'young' : 'adult'}) · ${c.sex ? '♂' : '♀'} · generation ${c.genes.gen}`),
        h('div', { class: 'small' }, `Genes: size ${(c.genes.size * 100).toFixed(0)}% · speed ${(c.genes.speed * 100).toFixed(0)}% · vigor ${(c.genes.vigor * 100).toFixed(0)}%${c.genes.trait ? ' · trait: ' + c.genes.trait : ''}`),
        h('div', { class: 'small' }, `Jobs: ${c.sp.jobs.join(', ') || 'companion'} · Diet: ${c.sp.diet}`));
      const row = h('div', { class: 'tabs' });
      for (const cmd of ['follow', 'stay', 'guard', 'work'] as const) row.append(h('button', { class: c.order === cmd ? 'on' : '', onclick: () => this.s.send({ t: 'command', target: c.id, cmd }) }, cmd));
      if (c.sp.jobs.includes('mount')) row.append(h('button', { onclick: () => this.s.send({ t: 'mount', target: c.id }) }, 'Ride'));
      row.append(h('button', { onclick: () => this.s.send({ t: 'command', target: c.id, cmd: 'release' }) }, 'Release'));
      card.append(row); body.append(card);
    }
    body.append(h('div', { class: 'card' }, h('h3', {}, 'Bestiary'), ...SPECIES.map((s) => h('div', { class: 'small', style: { margin: '3px 0' } }, h('b', { style: { color: '#f4e8d0' } }, s.name), ` — ${s.diet}, ${s.temper}, ${s.social}. Taming: ${s.tame}${s.foods.length ? ' (' + s.foods.map((f) => item(f).name).join(', ') + ')' : ''}. ${s.lore}`))));
  }

  winChronicle(body: HTMLElement, p: Player) {
    const g = this.s.game, r = g.realm!;
    const tabs = h('div', { class: 'tabs' });
    const cur = this.tab || 'history';
    for (const [k, l] of [['history', 'History'], ['legacy', 'Legacy & bloodline'], ['help', 'How to play']]) tabs.append(h('button', { class: k === cur ? 'on' : '', onclick: () => { this.tab = k; this.renderWindow(); } }, l));
    body.append(tabs);
    if (cur === 'history') {
      const q = h('input', { placeholder: 'Search the chronicle (names, wars, discoveries…)', style: { width: '60%' } }) as HTMLInputElement;
      const list = h('div', { style: { marginTop: '6px' } });
      const show = () => { const es = (q.value ? r.history.search(q.value) : r.history.entries).slice(-200).reverse(); list.innerHTML = es.map((e) => `<div class="small" style="margin:2px 0"><b style="color:#f0c860">Era ${e.era} · Cycle ${e.cycle} · Year ${e.year + 1}, day ${e.day}</b> — ${esc(e.text)}</div>`).join('') || '<p>Nothing recorded yet.</p>'; };
      q.addEventListener('input', show); show();
      body.append(q, list);
    } else if (cur === 'legacy') {
      const L = r.legacy[p.id];
      body.append(h('p', {}, 'When a cycle ends, exceptional deeds earn permanent rewards. Defeat costs you your things — never your story.'));
      if (!L) body.append(h('p', { class: 'small' }, 'No legacy yet. Masters of a craft, great tamers, explorers and boss slayers are remembered.'));
      else {
        body.append(h('div', { class: 'card' }, h('h3', {}, 'Titles'), h('div', {}, L.titles.join(' · ') || '—')));
        const tr = h('div', { class: 'card' }, h('h3', {}, `Bloodline traits (active ${L.activeTraits.length}/${g.cfg.legacyTraitSlots})`));
        for (const t of L.traits) tr.append(h('div', {}, h('button', { class: L.activeTraits.includes(t) ? 'on' : '', onclick: () => { if (L.activeTraits.includes(t)) L.activeTraits = L.activeTraits.filter((x) => x !== t); else if (L.activeTraits.length < g.cfg.legacyTraitSlots) L.activeTraits.push(t); this.renderWindow(); } }, L.activeTraits.includes(t) ? '✓' : '+'), ' ' + (BLOODLINE_TRAITS[t] ?? t)));
        body.append(tr, h('div', { class: 'card' }, h('h3', {}, 'Heirlooms'), h('div', {}, L.heirlooms.map((x) => ITEMS.get(x)?.name ?? x).join(', ') || '—')),
          h('div', { class: 'card' }, h('h3', {}, 'Past cycles'), ...L.records.map((x) => h('div', { class: 'small' }, `Cycle ${x.cycle} (era ${x.era}): ${x.summary}`))));
      }
    } else body.innerHTML += HELP;
  }

  winSettings(body: HTMLElement) {
    const a = this.audio;
    const slider = (label: string, v: number, on: (x: number) => void, min = 0, max = 1, step = 0.05) => h('div', { class: 'row', style: { display: 'flex', gap: '8px', margin: '6px 0', alignItems: 'center' } }, h('label', { style: { minWidth: '140px' } }, label),
      (() => { const i = h('input', { type: 'range', min, max, step, value: v }) as HTMLInputElement; i.addEventListener('input', () => on(Number(i.value))); return i; })());
    body.append(
      slider('Master volume', a.vol.master, (x) => { a.vol.master = x; a.applyVolumes(); }),
      slider('Music', a.vol.music, (x) => { a.vol.music = x; a.applyVolumes(); }),
      slider('Effects', a.vol.sfx, (x) => { a.vol.sfx = x; a.applyVolumes(); }),
      slider('Ambience', a.vol.amb, (x) => { a.vol.amb = x; a.applyVolumes(); }),
      slider('Interface scale', this.scale, (x) => { this.scale = x; this.applyScale(); }, 0.7, 1.6, 0.05),
      h('p', { class: 'small' }, 'Zoom: mouse wheel or +/- · Graphics quality and accessibility options: press G to toggle low-effects mode (no weather particles, fewer lights).'),
      h('p', { class: 'small' }, `Session: ${this.s.status()} · Day length ${this.s.game.cfg.dayLengthSec}s · Great War every ${this.s.game.cfg.warEveryYears} years · ${this.s.game.daysPerYear} days per year`),
      h('div', { class: 'tabs' }, h('button', { onclick: () => { void this.s.save(); this.toast('Saved.'); } }, '💾 Save now'), h('button', { onclick: () => location.assign(location.pathname) }, '⏏ Main menu'), h('button', { onclick: () => window.open('widget.html', 'widget', 'width=380,height=560') }, '▣ Open live widget'), h('button', { onclick: () => window.open('dashboard.html', '_blank') }, '📊 Analytics dashboard'), h('button', { onclick: () => window.open('studio.html', '_blank') }, '🛠 Content Studio')),
    );
  }
  applyScale() { this.root.style.transform = `scale(${this.scale})`; this.root.style.width = `${100 / this.scale}%`; this.root.style.height = `${100 / this.scale}%`; }

  winMap(body: HTMLElement, p: Player) {
    const g = this.s.game, w = g.world;
    const S = Math.min(3, Math.floor(620 / w.W)) || 1;
    const c = h('canvas', { width: w.W, height: w.D, style: { width: `${w.W * S}px`, height: `${w.D * S}px`, imageRendering: 'pixelated' } }) as HTMLCanvasElement;
    const ctx = c.getContext('2d')!; const img = ctx.createImageData(w.W, w.D);
    for (let y = 0; y < w.D; y++) for (let x = 0; x < w.W; x++) { const z = w.surface(x, y), col = parseInt(BLOCKS[w.get(x, y, z)].map.slice(1), 16), sh = 0.55 + z / w.H * 0.7; const i = (y * w.W + x) * 4; img.data[i] = ((col >> 16) & 255) * sh; img.data[i + 1] = ((col >> 8) & 255) * sh; img.data[i + 2] = (col & 255) * sh; img.data[i + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    ctx.fillStyle = '#fff'; ctx.fillRect(Math.floor(p.x) - 1, Math.floor(p.y) - 1, 3, 3);
    const legend = h('div', { class: 'small' });
    for (const civ of g.realm?.civs ?? []) { ctx.fillStyle = civ.color; ctx.fillRect(civ.home[0] - 2, civ.home[1] - 2, 5, 5); legend.append(h('div', { style: { color: civ.color } }, `■ ${civ.name}`)); }
    for (const poi of w.meta.pois.filter((q) => q.kind !== 'civ_site' && q.kind !== 'human_camp')) { ctx.fillStyle = poi.kind === 'dungeon' ? '#c060ff' : poi.kind === 'volcano' ? '#ff5a1a' : '#d0c8e8'; ctx.fillRect(poi.x - 1, poi.y - 1, 3, 3); legend.append(h('div', {}, `◆ ${poi.name} (${poi.kind})`)); }
    body.append(h('div', { style: { display: 'flex', gap: '12px' } }, c, legend));
  }

  // ------------------------------------------------------------------ dialogue
  openDialog(npcId: number) {
    const g = this.s.game, p = this.me; if (!p || !g.realm) return;
    const n = g.realm.npcs.find((x) => x.id === npcId); if (!n) return;
    const lines = g.realm.dialogue(g, npcId, p);
    const civ = g.realm.civs[n.civ];
    const D = $('#dialog', this.root);
    D.innerHTML = '';
    D.append(h('h3', {}, h('span', { style: { color: civ.color } }, n.name), h('span', { class: 'small' }, ` · ${civ.adj} ${n.job}, age ${Math.floor(g.realm.ageYears(g, n))}`)), ...lines.map((l) => h('p', {}, l)),
      h('div', { class: 'tabs' }, h('button', { onclick: () => this.closeDialog() }, 'Farewell'), n.civ === p.civ ? h('button', { onclick: () => { const st = p.inv[p.sel]; if (st) { this.s.send({ t: 'give', civ: p.civ, item: st.id, n: st.n }); this.closeDialog(); this.toast(`Gave ${item(st.id).name} to the clan stores.`); } } }, 'Give selected item') : null));
    D.classList.remove('hidden'); this.dialogNpc = npcId;
  }
  closeDialog() { $('#dialog', this.root).classList.add('hidden'); this.dialogNpc = null; }
}

function bar(id: string, col: string, glyph: string) { return h('div', { class: 'bar', id: 'bar-' + id }, h('i', { style: { background: col } }), h('span', { class: 'glyph' }, glyph), h('b', {})); }
function setBar(id: string, v: number, max: number) {
  const e = document.getElementById('bar-' + id); if (!e) return;
  (e.firstElementChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, (v / max) * 100))}%`;
  const t = `${Math.ceil(v)}/${max}`; const b = e.lastElementChild as HTMLElement; if (b.textContent !== t) b.textContent = t;
}
export function spriteFor(p: Player) {
  // visible equipment: armour tiers replace the outfit
  const body = p.equip?.body?.id ?? '', head = p.equip?.head?.id ?? '';
  if (/bronze|copper/.test(body) || /bronze|copper/.test(head)) return 'armor_bronze';
  if (/scale|bone/.test(body) || /bone/.test(head)) return 'armor_bone';
  return ['survivor', 'survivor_b', 'survivor_c'][p.look?.outfit ?? 0] ?? 'survivor';
}
function jobIcon(j: string) { return ({ farmer: '🌾', gatherer: '🪵', hunter: '🏹', builder: '🔨', crafter: '⚒', soldier: '⚔', scholar: '📜', trader: '⚖', tamer: '🦖', child: '🧒', elder: '👴' } as Record<string, string>)[j] ?? '•'; }

const HELP = `<div class="cols"><div class="card"><h3>Controls</h3>
<div><kbd>WASD</kbd> move · <kbd>Shift</kbd> run · <kbd>Space</kbd> jump/swim up · <kbd>Q</kbd> dodge roll</div>
<div><kbd>Left mouse</kbd> mine / chop / attack (hold) · <kbd>Right mouse</kbd> place, use, eat, feed, talk</div>
<div><kbd>1-0 - =</kbd> or wheel+Ctrl: hotbar · <kbd>F</kbd> interact (drink, talk, beds, altars, gates)</div>
<div><kbd>E</kbd> inventory & crafting · <kbd>K</kbd> skills · <kbd>C</kbd> civilization · <kbd>B</kbd> creatures · <kbd>J</kbd> chronicle · <kbd>M</kbd> map</div>
<div><kbd>V</kbd> <kbd>X</kbd> use your first / second active specialization ability · <kbd>G</kbd> low-effects mode</div>
<div><kbd>T</kbd> feed/tame the creature under the cursor · <kbd>R</kbd> ride / dismount · <kbd>Right mouse hold</kbd> with a shield: block</div>
<div><kbd>Tab</kbd> switch mode (Adventure / Civilization / Spectator / God in sandbox worlds) · <kbd>Mouse wheel</kbd> zoom</div></div>
<div class="card"><h3>The cycle</h3><p>Humanity and four AI clans start in the Dinosaur Era. Every seven years the <b>Great War</b> begins and every clan marches.
If humanity wins, the world advances to the next era. If a rival wins, the land is torn back to its beginning — but legacies, bloodline traits and the chronicle remain.</p>
<p>Gather, farm and hunt; give surplus to the clan stores; tame and breed dinosaurs; craft gear; research technology; recruit and protect villagers. Everything you do raises mastery in classes — and some combinations reveal hidden paths.</p></div></div>`;
