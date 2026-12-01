import { SKILL_BRANCHES, type SkillBranch } from '../../../shared/content/schemas.ts';
import { skillLevel, xpForLevel, type PlayerPrivate } from '../../../shared/game/game.ts';
import type { WorldClient } from '../net/client.ts';

const BRANCH: Record<SkillBranch, { label: string; icon: string; how: string }> = {
  gathering: { label: 'Gathering', icon: '⛏', how: 'mine rock and chop trees' },
  hunting: { label: 'Hunting', icon: '🗡', how: 'kill creatures' },
  crafting: { label: 'Crafting', icon: '🔨', how: 'craft items' },
  building: { label: 'Building', icon: '🏠', how: 'place blocks and give to the alliance' },
  survival: { label: 'Survival', icon: '❤', how: 'stay alive and eat' },
};

/** Skill tree: five branches; XP from doing things gives points to spend on perks. */
export function SkillsPanel({ client, me, onClose }: { client: WorldClient; me: PlayerPrivate; onClose: () => void }) {
  const reg = client.registry!;
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide skills" role="dialog" aria-label="Skills">
        <header>
          <h2>Skills <span className={`pill ${me.points ? 'accent' : 'dim'}`}>{me.points} point{me.points === 1 ? '' : 's'} to spend</span></h2>
          <button className="btn icon ghost" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="modal-body skill-tree">
          {SKILL_BRANCHES.map((b) => {
            const xp = me.xp[b] ?? 0;
            const lv = skillLevel(xp);
            const next = xpForLevel(lv + 1);
            const prev = xpForLevel(lv);
            const nodes = reg.skills.filter((s) => s.branch === b).sort((x, y) => x.tier - y.tier || x.level - y.level);
            return (
              <section key={b} className="branch">
                <h3>{BRANCH[b].icon} {BRANCH[b].label} <span className="muted small">level {lv}</span></h3>
                <div className="xpbar" title={`${xp} / ${next} XP`}><i style={{ width: `${((xp - prev) / Math.max(1, next - prev)) * 100}%` }} /></div>
                <div className="muted small">Earn XP: {BRANCH[b].how}</div>
                <ul>
                  {nodes.map((n) => {
                    const owned = me.perks.includes(n.id);
                    const reqOk = n.requires.every((r) => me.perks.includes(r));
                    const lvOk = lv >= n.level;
                    const can = !owned && reqOk && lvOk && me.points >= n.cost;
                    return (
                      <li key={n.id} className={`node ${owned ? 'owned' : can ? 'can' : 'locked'}`} style={{ marginLeft: n.tier * 10 }}>
                        <div>
                          <b>{n.name}</b> <span className="muted small">{n.cost} pt · lv {n.level}</span>
                          <div className="small muted">{n.description}</div>
                          {!reqOk && <div className="small missing">Needs {n.requires.map((r) => reg.skills[reg.skillIdx(r)!]?.name).join(', ')}</div>}
                        </div>
                        {owned ? <span className="pill">learned</span> : <button className="btn small primary" disabled={!can} onClick={() => client.act({ type: 'unlock', skill: n.id })}>Learn</button>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
