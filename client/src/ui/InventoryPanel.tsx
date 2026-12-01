import { useMemo, useState } from 'react';
import type { PlayerPrivate } from '../../../shared/game/game.ts';
import { HOTBAR_SIZE } from '../../../shared/game/player.ts';
import type { WorldClient } from '../net/client.ts';
import type { GameView } from '../render/GameView.ts';

/** Inventory grid (click two slots to swap) and crafting list. */
export function InventoryPanel({ client, view, me, station, onClose }: { client: WorldClient; view: GameView; me: PlayerPrivate; station: string | null; onClose: () => void }) {
  const reg = client.registry!;
  const [picked, setPicked] = useState<number | null>(null);
  const [tab, setTab] = useState<'all' | 'craftable'>('craftable');
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of me.inventory) if (s) m.set(s.item, (m.get(s.item) ?? 0) + s.count);
    return m;
  }, [me.inventory]);
  const nearby = useMemo(() => {
    const set = new Set<string>();
    if (station) set.add(station);
    const w = client.world;
    const p = view.me;
    if (w && p) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const x = Math.floor(p.x) + dx;
        const y = Math.floor(p.y) + dy;
        if (!w.inBounds(x, y, p.z)) continue;
        const st = reg.blocks[w.block[w.idx(x, y, p.z)]!]?.station;
        if (st) set.add(st);
      }
    }
    return set;
  }, [station, client.world, view.me, reg]);
  const era = client.state.realm?.era ?? 1;
  const recipes = reg.recipes.filter((r) => r.minEra <= era).map((r) => {
    const have = r.inputs.every((i) => (counts.get(i.item) ?? 0) >= i.count);
    const stationOk = !r.station || nearby.has(r.station);
    return { r, have, stationOk };
  });
  const shown = tab === 'craftable' ? recipes.filter((x) => x.have) : recipes;
  const itemName = (id: string) => reg.items[reg.itemIdx(id)!]?.name ?? id;
  const clickSlot = (k: number) => {
    if (picked === null) {
      if (me.inventory[k]) setPicked(k);
      return;
    }
    if (picked !== k) client.act({ type: 'swap', a: picked, b: k });
    setPicked(null);
  };
  const sel = me.inventory[me.selected];
  const selDef = sel ? reg.items[reg.itemIdx(sel.item)!] : undefined;
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide inventory" role="dialog" aria-label="Inventory">
        <header>
          <h2>Inventory {station && <span className="pill">{station}</span>}</h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="modal-body inv-body">
          <section>
            <div className="inv-grid">
              {me.inventory.map((s, k) => (
                <button key={k} className={`slot ${k < HOTBAR_SIZE ? 'hot' : ''} ${picked === k ? 'picked' : ''} ${me.selected === k ? 'on' : ''}`} onClick={() => clickSlot(k)} title={s ? `${itemName(s.item)} ×${s.count}` : 'Empty'}>
                  {s && <img src={view.iconUrl(s.item)} alt="" />}
                  {s && s.count > 1 && <span className="count">{s.count}</span>}
                </button>
              ))}
            </div>
            <p className="muted small">Top row is your hotbar. Tap an item, then another slot, to move or swap it. Select armour and press Wear.</p>
            <div className="worn">
              <span className="small">Worn: <b>{me.armor ? itemName(me.armor) : 'nothing'}</b> · defense {me.defense}</span>
              {me.armor && <button className="btn small" onClick={() => client.act({ type: 'unequip' })}>Take off</button>}
            </div>
            {nearby.has('hearth') && (
              <div className="hearth-box">
                <b>Alliance Hearth</b>
                <div className="muted small">Give wood, stone and materials to grow the alliance before the war.</div>
                <div className="row">
                  <button className="btn small primary" onClick={() => client.act({ type: 'deposit' })}>Give materials</button>
                  <button className="btn small" onClick={() => client.act({ type: 'deposit', food: true })}>Give materials + food</button>
                </div>
              </div>
            )}
            {selDef && (
              <div className="item-info">
                <b>{selDef.name}</b> <span className={`rarity r-${selDef.rarity}`}>{selDef.rarity}</span>
                <div className="muted small">{selDef.description || selDef.category}</div>
                {selDef.weapon && <div className="small">Weapon · {selDef.weapon.damage} damage · {selDef.weapon.speed} hits/s · reach {selDef.weapon.reach}</div>}
                {selDef.armor && <div className="small">Armour · defense {selDef.armor.defense}{selDef.armor.warmth ? ` · warmth ${selDef.armor.warmth}` : ''} <button className="btn small" onClick={() => client.act({ type: 'equip', slot: me.selected })}>Wear</button></div>}
                {selDef.tool && <div className="small">Tier {selDef.tool.tier} {selDef.tool.type} · power {selDef.tool.power} · {selDef.tool.speed} swings/s</div>}
                {selDef.food && <div className="small">Restores {selDef.food.hunger} hunger, {selDef.food.health} health <button className="btn small" onClick={() => client.act({ type: 'eat' })}>Eat</button></div>}
              </div>
            )}
          </section>
          <section className="craft">
            <div className="tabs">
              <button className={`tab ${tab === 'craftable' ? 'on' : ''}`} onClick={() => setTab('craftable')}>Can make</button>
              <button className={`tab ${tab === 'all' ? 'on' : ''}`} onClick={() => setTab('all')}>All recipes</button>
            </div>
            <ul className="recipes">
              {shown.map(({ r, have, stationOk }) => (
                <li key={r.id} className={have && stationOk ? '' : 'dim'}>
                  <img src={view.iconUrl(r.output.item)} alt="" />
                  <div className="rc-main">
                    <b>{itemName(r.output.item)}{r.output.count > 1 ? ` ×${r.output.count}` : ''}</b>
                    <div className="small muted">
                      {r.inputs.map((i) => <span key={i.item} className={(counts.get(i.item) ?? 0) >= i.count ? '' : 'missing'}>{i.count} {itemName(i.item)} </span>)}
                      {r.station && <span className={stationOk ? '' : 'missing'}>· at {r.station}</span>}
                    </div>
                  </div>
                  <button className="btn small primary" disabled={!have || !stationOk} onClick={() => client.act({ type: 'craft', recipe: r.id })}>Craft</button>
                </li>
              ))}
              {!shown.length && <li className="muted small">Nothing you can make yet — gather wood, stone and ore. Place a workbench to unlock more recipes.</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
