// Turns simulation entities into renderer Drawables (sprites, shadows, tags, health bars).
import { draw, type Atlas, type Frame } from './assets.ts';
import type { Drawable } from './renderer.ts';
import type { Player, Drop3, Projectile } from '../../sim/game.ts';
import type { Creature } from '../../sim/creatures.ts';
import type { Npc } from '../../sim/realm.ts';

const DIRS = ['e', 'se', 's', 'sw', 'w', 'nw', 'n', 'ne'];
const MIRROR: Record<string, string> = { sw: 'se', w: 'e', nw: 'ne' };

/** World facing angle -> 8-way screen direction name. */
export function dirOf(face: number): string {
  const c = Math.cos(face), s = Math.sin(face);
  const sx = c - s, sy = (c + s) / 2;
  const a = Math.atan2(sy, sx);
  return DIRS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
}

export function animFrame(at: Atlas, sprite: string, anim: string, face: number, t: number, oneShot = false): { f: Frame | undefined; flip: boolean } {
  const info = at.anims.get(sprite)?.[anim] ?? at.anims.get(sprite)?.idle;
  let dir = dirOf(face);
  const flip = dir in MIRROR;
  if (flip) dir = MIRROR[dir];
  let i = 0;
  if (info) {
    const total = info.ms.reduce((a, b) => a + b, 0);
    let ms = oneShot ? Math.min(total - 1, t * 1000) : (t * 1000) % total;
    while (i < info.n - 1 && ms >= info.ms[i]) { ms -= info.ms[i]; i++; }
  }
  const name = at.anims.get(sprite)?.[anim] ? anim : 'idle';
  return { f: at.get(`${sprite}_${name}_${dir}_${i}`), flip };
}

function hurtFlash(ctx: CanvasRenderingContext2D, f: Frame, x: number, y: number, flip: boolean) {
  ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55;
  draw(ctx, f, x, y, flip); draw(ctx, f, x, y, flip);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
}

function bar(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, frac: number, col: string) {
  ctx.fillStyle = '#1b1220'; ctx.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, w + 2, 4);
  ctx.fillStyle = '#4a2028'; ctx.fillRect(Math.round(x - w / 2), Math.round(y), w, 2);
  ctx.fillStyle = col; ctx.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * Math.max(0, frac)), 2);
}

export function tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, col = '#f4e8d0') {
  ctx.font = '8px "Pixel", monospace';
  const w = Math.ceil(ctx.measureText(text).width) + 4;
  ctx.fillStyle = 'rgba(20,12,16,0.72)'; ctx.fillRect(Math.round(x - w / 2), Math.round(y - 8), w, 9);
  ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, Math.round(x), Math.round(y - 1));
}

export function playerDrawable(at: Atlas, p: Player, me: boolean, gt: number, sprite: string, riding = false): Drawable {
  return {
    x: p.x, y: p.y, z: p.z, shadow: riding ? 0 : 7, silhouette: me,
    light: me ? { r: 72, color: '#ffc880', i: 0.8 } : undefined,
    draw(ctx, sx, sy, t) {
      if (p.hp <= 0) { ctx.globalAlpha = 0.5; }
      const anim = p.swing > 0 ? 'attack' : p.moving ? 'walk' : 'idle';
      const tt = p.swing > 0 ? (0.35 - p.swing) * 1.6 : t;
      const { f, flip } = animFrame(at, sprite, anim, p.face, tt, p.swing > 0);
      const yy = sy - (p.swimming ? -6 : 0) - (riding ? 2 : 0);
      if (f) {
        if (p.swimming) { ctx.save(); ctx.beginPath(); ctx.rect(sx - 40, yy - 80, 80, 76); ctx.clip(); draw(ctx, f, sx, yy, flip); ctx.restore(); }
        else draw(ctx, f, sx, yy, flip);
        if (p.hurt > 0) hurtFlash(ctx, f, sx, yy, flip);
      }
      ctx.globalAlpha = 1;
      if (!me) tag(ctx, p.name, sx, yy - 46, '#ffe9a8');
      void gt;
    },
  };
}

export function creatureDrawable(at: Atlas, c: Creature, gt: number, myId: string, selected: boolean): Drawable {
  const baby = c.age < c.sp.adultDays;
  return {
    x: c.x, y: c.y, z: c.z, shadow: c.sp.flying || c.sp.aquatic ? 0 : Math.max(5, c.sp.size * 22) * (baby ? 0.6 : 1),
    light: c.sp.boss ? { r: 70, color: '#ff6a20', i: 0.7 } : undefined,
    draw(ctx, sx, sy, t) {
      const dead = c.hp <= 0;
      const anim = dead ? 'idle' : c.anim;
      const tt = c.anim === 'attack' ? gt - c.animT : t + c.id * 0.37;
      const { f, flip } = animFrame(at, c.sp.sprite, anim, c.face, tt, c.anim === 'attack');
      if (!f) return;
      if (dead) ctx.globalAlpha = Math.max(0, 1 - (gt - c.dead) / 3);
      if (baby) {
        ctx.save(); ctx.translate(Math.round(sx), Math.round(sy)); ctx.scale(flip ? -0.6 : 0.6, 0.6);
        ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -f.ax, -f.ay, f.w, f.h); ctx.restore();
      } else if (c.sp.aquatic) {
        // swims low: only the back, head and fin break the surface
        ctx.save(); ctx.beginPath(); ctx.rect(sx - 90, sy - 140, 180, 136); ctx.clip();
        draw(ctx, f, sx, sy + 6, flip); if (c.hurt > 0) hurtFlash(ctx, f, sx, sy + 6, flip);
        ctx.restore();
        ctx.fillStyle = 'rgba(228,248,255,0.55)'; ctx.fillRect(Math.round(sx - 14), Math.round(sy - 4), 28, 1);
      } else {
        draw(ctx, f, sx, sy, flip);
        if (c.hurt > 0) hurtFlash(ctx, f, sx, sy, flip);
      }
      ctx.globalAlpha = 1;
      const top = sy - f.ay * (baby ? 0.6 : 1) + 4;
      const named = !dead && (c.sp.boss || c.tamedBy || selected);
      if (!dead && (c.hp < c.maxHp || selected || c.sp.boss)) bar(ctx, sx, named ? top - 21 : top - 6, c.sp.boss ? 60 : 22, c.hp / c.maxHp, c.sp.boss ? '#ff7a20' : c.tamedBy ? '#58d070' : '#e03a3a');
      if (c.sp.boss && !dead) tag(ctx, `${c.name ?? c.sp.name}  ☠`, sx, top - 9, '#ffb070');
      else if (c.tamedBy && !dead) tag(ctx, `${c.name}${c.tamedBy === myId ? ' ♥' : ''}`, sx, top - 8, '#b8f0a0');
      else if (selected && !dead) tag(ctx, `${c.sp.name}${baby ? ' (young)' : ''}`, sx, top - 8);
      if (c.trust > 0 && !c.tamedBy && !dead) bar(ctx, sx, top - 2, 18, c.trust / c.sp.tameEffort, '#ff80b0');
    },
  };
}

export function npcDrawable(at: Atlas, n: Npc, sprite: string, gt: number, civColor: string, hostile: boolean): Drawable {
  const b = n.body!;
  return {
    x: b.x, y: b.y, z: b.z, shadow: 7,
    draw(ctx, sx, sy, t) {
      const tt = b.anim === 'attack' ? (gt - b.animT) % 0.9 : t + n.id * 0.31;
      const { f, flip } = animFrame(at, sprite, b.anim, b.face, tt, false);
      if (f) draw(ctx, f, sx, sy, flip);
      if (hostile) { bar(ctx, sx, sy - 48, 18, b.hp / 40, '#e03a3a'); tag(ctx, n.name.split(' ')[0], sx, sy - 50, '#ff9a8a'); }
      else if (n.famous) tag(ctx, n.name, sx, sy - 46, civColor);
    },
  };
}

export function dropDrawable(at: Atlas, d: Drop3): Drawable {
  return {
    x: d.x, y: d.y, z: d.z, shadow: 3,
    draw(ctx, sx, sy, t) {
      const f = at.get(d.item); if (!f) return;
      const bob = Math.round(Math.sin(t * 3 + d.id) * 1.5);
      draw(ctx, f, sx, sy - 9 + bob);
    },
  };
}

export function projectileDrawable(p: Projectile): Drawable {
  return {
    x: p.x, y: p.y, z: p.z - 1,
    draw(ctx, sx, sy) {
      const a = Math.atan2((p.vx + p.vy) / 2, p.vx - p.vy);
      ctx.strokeStyle = '#e8dcc0'; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(Math.round(sx), Math.round(sy - 16)); ctx.lineTo(Math.round(sx - Math.cos(a) * 6), Math.round(sy - 16 - Math.sin(a) * 6)); ctx.stroke();
    },
  };
}
