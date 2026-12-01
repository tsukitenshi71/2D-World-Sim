// Client-side juice: particles, floating numbers, screen shake — driven by the simulation's fx events.
import { iso } from './renderer.ts';
import type { Atlas } from './assets.ts';
import { draw } from './assets.ts';

interface P { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; col: string; size: number; grav: number; kind?: string; text?: string; icon?: string }
export class Fx {
  ps: P[] = [];
  shake = 0;
  add(p: Partial<P> & { x: number; y: number; z: number }) { this.ps.push({ vx: 0, vy: 0, vz: 0, life: 1, col: '#fff', size: 1, grav: 10, ...p, max: p.life ?? 1 }); }
  burst(x: number, y: number, z: number, cols: string[], n: number, speed = 2, up = 3, life = 0.7, size = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed;
      this.add({ x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: up * (0.5 + Math.random()), life: life * (0.6 + Math.random() * 0.6), col: cols[i % cols.length], size });
    }
  }
  text(x: number, y: number, z: number, text: string, col: string, life = 1.1) { this.add({ x, y, z, vz: 1.6, grav: 0, life, col, kind: 'text', text }); }
  icon(x: number, y: number, z: number, icon: string, text: string) { this.add({ x, y, z, vz: 1.4, grav: 0, life: 1.2, col: '#f4e8d0', kind: 'icon', icon, text }); }
  step(dt: number) {
    for (const p of this.ps) { p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.grav * dt; p.life -= dt; if (p.kind !== 'text' && p.kind !== 'icon') { p.vx *= 0.96; p.vy *= 0.96; } }
    this.ps = this.ps.filter((p) => p.life > 0);
    this.shake = Math.max(0, this.shake - dt * 8);
  }
  draw(ctx: CanvasRenderingContext2D, ox: number, oy: number, at: Atlas) {
    for (const p of this.ps) {
      const s = iso(p.x, p.y, p.z);
      const x = Math.round(s.sx + ox), y = Math.round(s.sy + oy);
      const a = Math.min(1, p.life / p.max * 2);
      ctx.globalAlpha = a;
      if (p.kind === 'text' || p.kind === 'icon') {
        ctx.font = 'bold 8px "Pixel", monospace'; ctx.textAlign = 'center';
        if (p.icon) { const f = at.get(p.icon); if (f) draw(ctx, f, x - 10, y - 4); }
        ctx.fillStyle = '#1b1220'; ctx.fillText(p.text!, x + (p.icon ? 4 : 0) + 1, y + 1); ctx.fillStyle = p.col; ctx.fillText(p.text!, x + (p.icon ? 4 : 0), y);
      } else { ctx.fillStyle = p.col; ctx.fillRect(x, y, p.size, p.size); }
    }
    ctx.globalAlpha = 1;
  }
}
