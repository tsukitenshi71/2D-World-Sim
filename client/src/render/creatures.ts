// Creature illustrations. Each species is drawn as a layered vector illustration
// (Canvas 2D paths + gradients): silhouette outline, far/near legs, shaded body
// with darker back and lighter belly, fur strokes, neck, detailed head with eye
// highlight, nose and ears, plus species features (antlers, tusks, curled horns,
// manes, spots, bushy tails). Frames: 4-step walk cycle, grazing, resting.
// Drawn once per species at high resolution and cached as textures; content
// packs can later supply PNG sprite sheets instead.

export type CreatureFrame = 'walk0' | 'walk1' | 'walk2' | 'walk3' | 'graze' | 'rest';
export const FRAMES: CreatureFrame[] = ['walk0', 'walk1', 'walk2', 'walk3', 'graze', 'rest'];

export interface CreatureArt {
  /** body proportions in "units" (≈ pixels at scale 1) */
  bodyLen: number;
  bodyH: number;
  legLen: number;
  legW: number;
  feet: 'hoof' | 'paw';
  neckLen: number;
  neckW: number;
  neckUp: number; // radians above horizontal
  headLen: number;
  headH: number;
  snout: number; // 0 blunt .. 1 long muzzle
  ears: 'long' | 'pointed' | 'round' | 'small' | 'droopy';
  earSize: number;
  tail: 'short' | 'bushy' | 'tuft' | 'fluffy' | 'thin';
  tailLen: number;
  colors: { base: string; back: string; belly: string; accent: string; nose: string; outline: string };
  antlers?: boolean;
  tusks?: boolean;
  curledHorns?: boolean;
  horns?: boolean;
  mane?: boolean;
  hump?: number;
  spots?: boolean;
  stripe?: boolean;
  wool?: boolean;
  hop?: boolean;
}

export const CREATURE_ART: Record<string, CreatureArt> = {
  deer: {
    bodyLen: 62, bodyH: 26, legLen: 38, legW: 6, feet: 'hoof', neckLen: 26, neckW: 11, neckUp: 1.05, headLen: 24, headH: 12, snout: 0.7,
    ears: 'small', earSize: 11, tail: 'short', tailLen: 7, antlers: true, spots: false,
    colors: { base: '#a8693a', back: '#7a4a26', belly: '#e8d2b0', accent: '#f4efe6', nose: '#2a1d16', outline: '#2b1a10' },
  },
  rabbit: {
    bodyLen: 34, bodyH: 22, legLen: 10, legW: 7, feet: 'paw', neckLen: 4, neckW: 13, neckUp: 0.5, headLen: 17, headH: 14, snout: 0.2,
    ears: 'long', earSize: 22, tail: 'fluffy', tailLen: 8, hop: true,
    colors: { base: '#9b8468', back: '#6f5c46', belly: '#efe5d6', accent: '#ffffff', nose: '#c98a8a', outline: '#2e241b' },
  },
  fox: {
    bodyLen: 48, bodyH: 18, legLen: 20, legW: 5, feet: 'paw', neckLen: 12, neckW: 11, neckUp: 0.55, headLen: 22, headH: 12, snout: 0.85,
    ears: 'pointed', earSize: 12, tail: 'bushy', tailLen: 34,
    colors: { base: '#d0662a', back: '#a8461a', belly: '#f6eadb', accent: '#ffffff', nose: '#1a1210', outline: '#2c1408' },
  },
  wolf: {
    bodyLen: 62, bodyH: 26, legLen: 30, legW: 7, feet: 'paw', neckLen: 16, neckW: 16, neckUp: 0.45, headLen: 27, headH: 15, snout: 0.8,
    ears: 'pointed', earSize: 12, tail: 'bushy', tailLen: 30, mane: true,
    colors: { base: '#8e8a84', back: '#55524e', belly: '#d9d4cc', accent: '#3a3835', nose: '#141414', outline: '#1d1c1b' },
  },
  bear: {
    bodyLen: 78, bodyH: 42, legLen: 26, legW: 13, feet: 'paw', neckLen: 10, neckW: 24, neckUp: 0.25, headLen: 28, headH: 22, snout: 0.5,
    ears: 'round', earSize: 9, tail: 'short', tailLen: 5, hump: 8,
    colors: { base: '#6b4628', back: '#4a2f1a', belly: '#8a6040', accent: '#3a2414', nose: '#1a120c', outline: '#1f140b' },
  },
  boar: {
    bodyLen: 60, bodyH: 32, legLen: 16, legW: 8, feet: 'hoof', neckLen: 4, neckW: 26, neckUp: 0.0, headLen: 30, headH: 20, snout: 0.9,
    ears: 'pointed', earSize: 9, tail: 'thin', tailLen: 12, tusks: true, mane: true, hump: 5,
    colors: { base: '#5b4636', back: '#3a2b20', belly: '#7a6250', accent: '#2a1e16', nose: '#3a2a22', outline: '#1d140e' },
  },
  sheep: {
    bodyLen: 52, bodyH: 32, legLen: 20, legW: 5, feet: 'hoof', neckLen: 10, neckW: 14, neckUp: 0.5, headLen: 20, headH: 13, snout: 0.5,
    ears: 'droopy', earSize: 10, tail: 'short', tailLen: 6, wool: true, curledHorns: true,
    colors: { base: '#ece6d8', back: '#d6cdb8', belly: '#f6f2ea', accent: '#3a3029', nose: '#2a2420', outline: '#3a3226' },
  },
  bison: {
    bodyLen: 84, bodyH: 44, legLen: 28, legW: 11, feet: 'hoof', neckLen: 6, neckW: 30, neckUp: 0.1, headLen: 26, headH: 22, snout: 0.35,
    ears: 'small', earSize: 7, tail: 'tuft', tailLen: 18, horns: true, mane: true, hump: 16,
    colors: { base: '#5a3c25', back: '#3e2817', belly: '#6e4c32', accent: '#2a1a0e', nose: '#1a120c', outline: '#1a100a' },
  },
};

export const CELL_W = 192;
export const CELL_H = 144;
const RES = 1; // drawing units → pixels (cells are already large)

type Ctx = CanvasRenderingContext2D;

function shadeGradient(ctx: Ctx, y0: number, y1: number, a: CreatureArt): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, a.colors.back);
  g.addColorStop(0.45, a.colors.base);
  g.addColorStop(0.8, a.colors.base);
  g.addColorStop(1, a.colors.belly);
  return g;
}

/** Tapered limb from (x,y) with two segments. */
function limbPath(x: number, y: number, a1: number, a2: number, l1: number, l2: number, w: number): { path: Path2D; fx: number; fy: number } {
  const kx = x + Math.sin(a1) * l1;
  const ky = y + Math.cos(a1) * l1;
  const fx = kx + Math.sin(a2) * l2;
  const fy = ky + Math.cos(a2) * l2;
  const p = new Path2D();
  const n1 = { x: Math.cos(a1), y: -Math.sin(a1) };
  const n2 = { x: Math.cos(a2), y: -Math.sin(a2) };
  const w0 = w;
  const wk = w * 0.62;
  const wf = w * 0.42;
  p.moveTo(x - n1.x * w0, y - n1.y * w0);
  p.quadraticCurveTo(kx - n1.x * wk * 1.15, ky - n1.y * wk * 1.15, fx - n2.x * wf, fy - n2.y * wf);
  p.lineTo(fx + n2.x * wf, fy + n2.y * wf);
  p.quadraticCurveTo(kx + n1.x * wk * 1.15, ky + n1.y * wk * 1.15, x + n1.x * w0, y + n1.y * w0);
  p.closePath();
  return { path: p, fx, fy };
}

interface Pose {
  legs: [number, number][]; // [upper, lower] angles for FL, FR(near), BL, BR(near)
  neckUp: number;
  bob: number;
  hopStretch: number;
  rest: boolean;
}

function poseFor(a: CreatureArt, frame: CreatureFrame): Pose {
  const s = 0.42;
  const walk = (ph: number): [number, number] => [Math.sin(ph) * s, Math.sin(ph) * s * 0.4 + (Math.cos(ph) > 0 ? -0.35 * Math.cos(ph) : 0)];
  const idx = frame.startsWith('walk') ? Number(frame.slice(4)) : -1;
  if (frame === 'rest') return { legs: [[1.35, -1.4], [1.25, -1.45], [-1.3, 1.5], [-1.2, 1.4]], neckUp: a.neckUp * 0.6, bob: 0, hopStretch: 0, rest: true };
  if (frame === 'graze') return { legs: [[0.05, 0], [-0.05, 0], [0.05, 0], [-0.08, 0]], neckUp: -0.9, bob: 0, hopStretch: 0, rest: false };
  const ph = (idx / 4) * Math.PI * 2;
  if (a.hop) {
    const st = Math.sin(ph);
    return { legs: [[0.5 * st, 0.2], [0.4 * st, 0.2], [-0.9 * st - 0.2, 0.8 * st], [-0.8 * st - 0.2, 0.7 * st]], neckUp: a.neckUp, bob: -Math.max(0, st) * 6, hopStretch: st * 0.12, rest: false };
  }
  return { legs: [walk(ph), walk(ph + Math.PI), walk(ph + Math.PI * 0.5), walk(ph + Math.PI * 1.5)], neckUp: a.neckUp, bob: Math.abs(Math.sin(ph)) * -1.5, hopStretch: 0, rest: false };
}

/** Draw one creature frame facing right into ctx, ground line at y = CELL_H - 14. */
export function drawCreature(ctx: Ctx, a: CreatureArt, frame: CreatureFrame, ox = 0, oy = 0): void {
  const pose = poseFor(a, frame);
  const ground = oy + CELL_H - 16;
  const cx = ox + CELL_W / 2 - 4;
  const L = a.bodyLen * (1 + pose.hopStretch);
  const H = a.bodyH;
  const legL = pose.rest ? a.legLen * 0.35 : a.legLen;
  const bodyY = ground - legL - H * 0.42 + pose.bob + (pose.rest ? H * 0.15 : 0);
  const hipX = cx - L * 0.36;
  const shX = cx + L * 0.34;
  const outline = a.colors.outline;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // ground shadow
  const sh = ctx.createRadialGradient(cx, ground + 2, 2, cx, ground + 2, L * 0.75);
  sh.addColorStop(0, 'rgba(0,0,0,0.38)');
  sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(cx, ground + 2, L * 0.75, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  const legTop = bodyY + H * 0.28;
  const l1 = legL * 0.52;
  const l2 = legL * 0.55;
  const mkLeg = (i: number, x: number) => {
    const [u, d] = pose.legs[i]!;
    return limbPath(x, legTop, u, u + d, l1, l2, a.legW);
  };
  const legs = [mkLeg(0, shX - 4), mkLeg(1, shX + 2), mkLeg(2, hipX - 2), mkLeg(3, hipX + 4)];

  // neck / head geometry
  const neckBaseX = cx + L * 0.4;
  const neckBaseY = bodyY - H * 0.15;
  const nUp = pose.neckUp;
  const headX = neckBaseX + Math.cos(nUp) * a.neckLen;
  const headY = neckBaseY - Math.sin(nUp) * a.neckLen + (frame === 'graze' ? a.legLen * 0.45 : 0);
  const headAng = frame === 'graze' ? 1.0 : pose.rest ? 0.1 : 0.32 - nUp * 0.3;

  const drawFoot = (fx: number, fy: number, near: boolean) => {
    ctx.fillStyle = a.feet === 'hoof' ? '#2a211c' : near ? a.colors.accent : a.colors.back;
    ctx.beginPath();
    if (a.feet === 'hoof') ctx.ellipse(fx + 1, fy - 1.5, a.legW * 0.5, 2.6, 0, 0, Math.PI * 2);
    else ctx.ellipse(fx + 2, fy - 1.5, a.legW * 0.62, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  };

  // ---------------- silhouette outline pass (stroke everything thick in outline colour)
  const bodyPath = new Path2D();
  bodyPath.ellipse(cx, bodyY, L / 2, H / 2, 0, 0, Math.PI * 2);
  if (a.hump) bodyPath.ellipse(cx + L * 0.18, bodyY - H * 0.32, L * 0.28, a.hump, -0.1, 0, Math.PI * 2);
  const neckPath = new Path2D();
  {
    const nx = Math.cos(nUp);
    const ny = -Math.sin(nUp);
    const px = -ny;
    const py = nx;
    const w0 = a.neckW;
    const w1 = a.neckW * 0.62;
    const bx = neckBaseX - nx * 8;
    const by = neckBaseY - ny * 8 + 4;
    const mx = (bx + headX) / 2;
    const my = (by + headY) / 2;
    neckPath.moveTo(bx - px * w0, by - py * w0);
    neckPath.quadraticCurveTo(mx - px * w0 * 0.75, my - py * w0 * 0.75, headX - px * w1, headY - py * w1);
    neckPath.lineTo(headX + px * w1, headY + py * w1);
    neckPath.quadraticCurveTo(mx + px * w0 * 0.95, my + py * w0 * 0.95, bx + px * w0, by + py * w0);
    neckPath.closePath();
  }
  const headPath = new Path2D();
  const hx = headX;
  const hy = headY;
  const cosA = Math.cos(headAng);
  const sinA = Math.sin(headAng);
  const at = (u: number, v: number): [number, number] => [hx + u * cosA - v * sinA, hy + u * sinA + v * cosA];
  {
    // skull ellipse + muzzle
    headPath.ellipse(...at(a.headLen * 0.25, 0), a.headLen * 0.42, a.headH * 0.55, headAng, 0, Math.PI * 2);
    const mL = a.headLen * (0.45 + a.snout * 0.35);
    headPath.ellipse(...at(a.headLen * 0.25 + mL * 0.6, a.headH * 0.12), mL * 0.55, a.headH * (0.42 - a.snout * 0.12), headAng, 0, Math.PI * 2);
  }
  const tailBase: [number, number] = [cx - L * 0.48, bodyY - H * 0.2];

  ctx.strokeStyle = outline;
  ctx.lineWidth = 3.2;
  for (const lg of legs) ctx.stroke(lg.path);
  ctx.stroke(bodyPath);
  ctx.stroke(neckPath);
  ctx.stroke(headPath);

  // ---------------- far legs (darker)
  ctx.fillStyle = a.colors.back;
  ctx.fill(legs[0]!.path);
  ctx.fill(legs[2]!.path);
  if (!pose.rest) {
    drawFoot(legs[0]!.fx, legs[0]!.fy, false);
    drawFoot(legs[2]!.fx, legs[2]!.fy, false);
  }

  // ---------------- tail (behind body)
  drawTail(ctx, a, tailBase, frame);

  // ---------------- body
  ctx.fillStyle = shadeGradient(ctx, bodyY - H / 2 - (a.hump ?? 0), bodyY + H / 2, a);
  ctx.fill(bodyPath);
  // rump / shoulder muscle highlights
  const hl = ctx.createRadialGradient(cx - L * 0.1, bodyY - H * 0.3, 2, cx - L * 0.1, bodyY - H * 0.3, L * 0.45);
  hl.addColorStop(0, 'rgba(255,240,220,0.22)');
  hl.addColorStop(1, 'rgba(255,240,220,0)');
  ctx.fillStyle = hl;
  ctx.fill(bodyPath);
  if (a.spots) {
    ctx.fillStyle = 'rgba(255,248,235,0.8)';
    for (let k = 0; k < 9; k++) {
      ctx.beginPath();
      ctx.arc(cx - L * 0.3 + (k % 5) * L * 0.13, bodyY - H * 0.15 + Math.floor(k / 5) * 5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (a.wool) drawWool(ctx, a, cx, bodyY, L, H);
  else drawFur(ctx, a, cx, bodyY, L, H);
  if (a.mane) {
    const mg = ctx.createRadialGradient(cx + L * 0.32, bodyY - H * 0.3, 1, cx + L * 0.3, bodyY - H * 0.2, L * 0.24);
    mg.addColorStop(0, a.colors.back);
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.clip(bodyPath);
    ctx.fillStyle = mg;
    ctx.globalAlpha = 0.7;
    ctx.fillRect(cx, bodyY - H, L * 0.6, H * 1.5);
    ctx.globalAlpha = 1;
    drawStrokes(ctx, cx + L * 0.3, bodyY - H * 0.2, L * 0.2, H * 0.4, a.colors.back, 26, 0.6);
    ctx.restore();
  }

  // ---------------- near legs
  const legGrad = ctx.createLinearGradient(0, legTop, 0, ground);
  legGrad.addColorStop(0, a.colors.base);
  legGrad.addColorStop(1, a.feet === 'paw' ? a.colors.back : a.colors.base);
  ctx.fillStyle = legGrad;
  ctx.fill(legs[1]!.path);
  ctx.fill(legs[3]!.path);
  if (!pose.rest) {
    drawFoot(legs[1]!.fx, legs[1]!.fy, true);
    drawFoot(legs[3]!.fx, legs[3]!.fy, true);
  }
  // haunch and shoulder muscles blend the legs into the body
  for (const [mx, rx, ry, rot, tilt] of [[hipX + 2, L * 0.2, H * 0.42, 0.25, pose.legs[3]![0]], [shX, L * 0.15, H * 0.36, -0.15, pose.legs[1]![0]]] as const) {
    const mg = ctx.createRadialGradient(mx - 3, bodyY - 2, 1, mx, bodyY + 2, rx * 1.2);
    mg.addColorStop(0, 'rgba(255,235,205,0.16)');
    mg.addColorStop(0.75, 'rgba(0,0,0,0)');
    mg.addColorStop(0.95, 'rgba(0,0,0,0.14)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.globalAlpha = a.wool ? 0 : 1;
    ctx.beginPath();
    ctx.ellipse(mx + Math.sin(tilt) * 4, bodyY + H * 0.12, rx, ry, rot - tilt * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ---------------- neck
  {
    const ng = ctx.createLinearGradient(neckBaseX, neckBaseY, headX, headY);
    ng.addColorStop(0, a.colors.base);
    ng.addColorStop(1, a.wool ? a.colors.base : a.colors.base);
    ctx.fillStyle = ng;
    ctx.fill(neckPath);
    // throat lighter, crest darker
    ctx.save();
    ctx.clip(neckPath);
    ctx.strokeStyle = a.colors.back;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = a.neckW * 0.5;
    ctx.beginPath();
    ctx.moveTo(neckBaseX - Math.sin(nUp) * a.neckW * 0.7, neckBaseY - Math.cos(nUp) * a.neckW * 0.7);
    ctx.lineTo(headX - Math.sin(nUp) * a.neckW * 0.5, headY - Math.cos(nUp) * a.neckW * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  if (a.wool) {
    ctx.save();
    ctx.clip(neckPath);
    drawWool(ctx, a, (neckBaseX + headX) / 2, (neckBaseY + headY) / 2, a.neckLen + 10, a.neckW * 2);
    ctx.restore();
  }

  // ---------------- head
  const hg = ctx.createLinearGradient(...at(0, -a.headH * 0.6), ...at(0, a.headH * 0.6));
  hg.addColorStop(0, a.colors.back);
  hg.addColorStop(0.5, a.wool ? a.colors.accent : a.colors.base);
  hg.addColorStop(1, a.wool ? a.colors.accent : a.colors.belly);
  ctx.fillStyle = hg;
  ctx.fill(headPath);
  // muzzle lighter (canids, deer)
  if (a.snout > 0.6 && !a.wool) {
    ctx.fillStyle = a.colors.belly;
    ctx.globalAlpha = 0.75;
    const mL = a.headLen * (0.45 + a.snout * 0.35);
    ctx.beginPath();
    ctx.ellipse(...at(a.headLen * 0.3 + mL * 0.62, a.headH * 0.22), mL * 0.42, a.headH * 0.18, headAng, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // nose
  const mL = a.headLen * (0.45 + a.snout * 0.35);
  const [nxp, nyp] = at(a.headLen * 0.25 + mL * 1.1, a.headH * 0.02);
  ctx.fillStyle = a.colors.nose;
  ctx.beginPath();
  ctx.ellipse(nxp, nyp, a.tusks ? 4.5 : 2.8, a.tusks ? 4 : 2.2, headAng, 0, Math.PI * 2);
  ctx.fill();
  // mouth line
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(...at(a.headLen * 0.25 + mL * 1.0, a.headH * 0.28));
  ctx.quadraticCurveTo(...at(a.headLen * 0.25 + mL * 0.7, a.headH * 0.38), ...at(a.headLen * 0.25 + mL * 0.45, a.headH * 0.3));
  ctx.stroke();
  if (a.tusks) {
    ctx.fillStyle = '#f3ecd8';
    ctx.strokeStyle = outline;
    ctx.lineWidth = 1;
    const [tx, ty] = at(a.headLen * 0.25 + mL * 0.8, a.headH * 0.3);
    ctx.beginPath();
    ctx.moveTo(tx - 2, ty);
    ctx.quadraticCurveTo(tx + 3, ty + 1, tx + 2, ty - 7);
    ctx.lineTo(tx, ty - 1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // eye with highlight
  const [ex, ey] = at(a.headLen * 0.32, -a.headH * 0.12);
  ctx.fillStyle = '#120c08';
  ctx.beginPath();
  ctx.ellipse(ex, ey, pose.rest ? 2.6 : 2.4, pose.rest ? 0.8 : 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  if (!pose.rest) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(ex + 0.8, ey - 0.9, 0.9, 0, Math.PI * 2);
    ctx.fill();
  }
  // ears
  drawEars(ctx, a, at, headAng);
  if (a.antlers && frame !== 'rest') drawAntlers(ctx, a, at);
  if (a.curledHorns) drawCurledHorn(ctx, a, at);
  if (a.horns) drawHorns(ctx, a, at);
  ctx.restore();
}

function drawStrokes(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string, n: number, alpha: number): void {
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd());
    const px = x + Math.cos(a) * rx * r;
    const py = y + Math.sin(a) * ry * r;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - 3 - rnd() * 2, py + 1.5 + rnd() * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawFur(ctx: Ctx, a: CreatureArt, cx: number, by: number, L: number, H: number): void {
  // fur strokes along the back and flank
  ctx.save();
  const clip = new Path2D();
  clip.ellipse(cx, by, L / 2, H / 2, 0, 0, Math.PI * 2);
  ctx.clip(clip);
  drawStrokes(ctx, cx, by - H * 0.15, L * 0.46, H * 0.3, a.colors.back, Math.round(L * 0.7), 0.45);
  drawStrokes(ctx, cx, by + H * 0.25, L * 0.4, H * 0.15, a.colors.belly, Math.round(L * 0.35), 0.35);
  if (a.stripe) {
    ctx.fillStyle = a.colors.back;
    ctx.fillRect(cx - L / 2, by - H / 2, L, H * 0.18);
  }
  ctx.restore();
}

function drawWool(ctx: Ctx, a: CreatureArt, cx: number, by: number, L: number, H: number): void {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < L * 0.9; k++) {
    const px = cx + (rnd() - 0.5) * L * 0.92;
    const py = by + (rnd() - 0.5) * H * 0.85;
    const r = 3 + rnd() * 3;
    const g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, 0.5, px, py, r);
    g.addColorStop(0, a.colors.belly);
    g.addColorStop(0.7, a.colors.base);
    g.addColorStop(1, a.colors.back);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTail(ctx: Ctx, a: CreatureArt, [tx, ty]: [number, number], frame: CreatureFrame): void {
  const wag = frame === 'walk1' || frame === 'walk3' ? 0.15 : 0;
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(-wag);
  ctx.strokeStyle = a.colors.outline;
  ctx.lineWidth = 2.5;
  const len = a.tailLen;
  const p = new Path2D();
  switch (a.tail) {
    case 'bushy': {
      p.moveTo(2, -3);
      p.bezierCurveTo(-len * 0.4, -6, -len * 0.8, 2, -len, 10);
      p.bezierCurveTo(-len * 0.85, 16, -len * 0.4, 12, 2, 5);
      p.closePath();
      ctx.stroke(p);
      const g = ctx.createLinearGradient(0, 0, -len, 10);
      g.addColorStop(0, a.colors.base);
      g.addColorStop(0.75, a.colors.back);
      g.addColorStop(0.86, a.colors.accent);
      g.addColorStop(1, a.colors.accent);
      ctx.fillStyle = g;
      ctx.fill(p);
      break;
    }
    case 'fluffy':
      ctx.fillStyle = a.colors.accent;
      ctx.beginPath();
      ctx.arc(-2, 0, len * 0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
      break;
    case 'tuft':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-len * 0.5, 4, -len * 0.6, len);
      ctx.stroke();
      ctx.fillStyle = a.colors.accent;
      ctx.beginPath();
      ctx.ellipse(-len * 0.6, len, 3, 5, 0.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'thin':
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-len * 0.5, -2, -len * 0.5, len * 0.6, -len * 0.3, len * 0.9);
      ctx.stroke();
      break;
    default:
      p.ellipse(-len * 0.3, -1, len * 0.6, len * 0.42, -0.6, 0, Math.PI * 2);
      ctx.stroke(p);
      ctx.fillStyle = a.colors.accent;
      ctx.fill(p);
  }
  ctx.restore();
}

function drawEars(ctx: Ctx, a: CreatureArt, at: (u: number, v: number) => [number, number], ang: number): void {
  const s = a.earSize;
  ctx.strokeStyle = a.colors.outline;
  ctx.lineWidth = 1.8;
  const ear = (u: number, tilt: number, inner: boolean) => {
    const [bx, by] = at(u, -a.headH * 0.4);
    const p = new Path2D();
    switch (a.ears) {
      case 'long':
        p.ellipse(bx - 2, by - s * 0.5, s * 0.2, s * 0.55, ang - 0.35 + tilt, 0, Math.PI * 2);
        break;
      case 'pointed':
        p.moveTo(bx - s * 0.35, by + 1);
        p.lineTo(bx + Math.sin(ang - 0.2 + tilt) * s * 0.2 - s * 0.1, by - s);
        p.lineTo(bx + s * 0.35, by + 1);
        p.closePath();
        break;
      case 'round':
        p.arc(bx, by - s * 0.3, s * 0.5, 0, Math.PI * 2);
        break;
      case 'droopy':
        p.ellipse(bx - s * 0.4, by + s * 0.2, s * 0.55, s * 0.22, ang + 0.5, 0, Math.PI * 2);
        break;
      default:
        p.ellipse(bx - s * 0.2, by - s * 0.35, s * 0.25, s * 0.5, ang - 0.7 + tilt, 0, Math.PI * 2);
    }
    ctx.stroke(p);
    ctx.fillStyle = inner ? a.colors.base : a.colors.back;
    ctx.fill(p);
    if (inner && a.ears !== 'droopy') {
      ctx.save();
      ctx.clip(p);
      ctx.fillStyle = 'rgba(240,190,170,0.55)';
      ctx.beginPath();
      ctx.ellipse(bx, by - s * 0.35, s * 0.14, s * 0.35, ang - 0.5 + tilt, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };
  ear(a.headLen * 0.05, -0.2, false);
  ear(a.headLen * 0.18, 0.1, true);
}

function drawAntlers(ctx: Ctx, a: CreatureArt, at: (u: number, v: number) => [number, number]): void {
  const [bx, by] = at(a.headLen * 0.12, -a.headH * 0.5);
  ctx.strokeStyle = a.colors.outline;
  ctx.lineCap = 'round';
  const branch = (x: number, y: number, ang: number, len: number, depth: number, w: number) => {
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    ctx.lineWidth = w + 2;
    ctx.strokeStyle = a.colors.outline;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    ctx.lineWidth = w;
    ctx.strokeStyle = '#d8c7a4';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(ex, ey);
    ctx.stroke();
    if (depth > 0) {
      branch(ex, ey, ang - 0.5, len * 0.7, depth - 1, w * 0.75);
      branch(x + (ex - x) * 0.55, y + (ey - y) * 0.55, ang + 0.55, len * 0.55, depth - 1, w * 0.7);
    }
  };
  branch(bx, by, -1.75, 14, 2, 3);
  branch(bx - 4, by + 1, -2.15, 12, 2, 2.6);
}

function drawCurledHorn(ctx: Ctx, a: CreatureArt, at: (u: number, v: number) => [number, number]): void {
  const [bx, by] = at(a.headLen * 0.1, -a.headH * 0.15);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = a.colors.outline;
  const spiral = (w: number, col: string) => {
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.beginPath();
    for (let k = 0; k <= 30; k++) {
      const t = (k / 30) * Math.PI * 1.7;
      const r = 9 - t * 2.2;
      const x = bx - 3 + Math.cos(t + 3.6) * r;
      const y = by - 2 + Math.sin(t + 3.6) * r;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  spiral(6, a.colors.outline);
  spiral(4, '#bfae8c');
}

function drawHorns(ctx: Ctx, a: CreatureArt, at: (u: number, v: number) => [number, number]): void {
  const [bx, by] = at(a.headLen * 0.12, -a.headH * 0.45);
  for (const [w, c] of [[5, a.colors.outline], [3, '#2b2622']] as const) {
    ctx.lineWidth = w;
    ctx.strokeStyle = c;
    ctx.beginPath();
    ctx.moveTo(bx, by + 2);
    ctx.quadraticCurveTo(bx - 6, by - 2, bx - 2, by - 9);
    ctx.stroke();
  }
}

/** Render every frame of a species into one sprite-sheet canvas (frames in a row). */
export function renderSheet(art: CreatureArt, scale = 2): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = CELL_W * FRAMES.length * scale * RES;
  cv.height = CELL_H * scale * RES;
  const ctx = cv.getContext('2d')!;
  ctx.scale(scale * RES, scale * RES);
  FRAMES.forEach((f, k) => drawCreature(ctx, art, f, k * CELL_W, 0));
  return cv;
}
