// Atlas loading. Each atlas is a PNG + JSON of frames {x,y,w,h,ax,ay} (ax/ay = pivot inside the frame).
export interface Frame { img: HTMLImageElement | HTMLCanvasElement; x: number; y: number; w: number; h: number; ax: number; ay: number; [k: string]: unknown }

export interface AnimInfo { n: number; ms: number[]; loop: boolean }
export class Atlas {
  frames = new Map<string, Frame>();
  anims = new Map<string, Record<string, AnimInfo>>();
  get(name: string): Frame | undefined { return this.frames.get(name); }
  has(name: string) { return this.frames.has(name); }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('failed ' + src)); im.src = src; });
}

export async function loadAtlas(into: Atlas, base: string, name: string) {
  const meta = await (await fetch(`${base}/${name}.json`)).json() as { image: string; frames: Record<string, Omit<Frame, 'img'>>; anims?: Record<string, Record<string, AnimInfo>> };
  for (const [k, v] of Object.entries(meta.anims ?? {})) into.anims.set(k, v);
  const img = await loadImage(`${base}/${meta.image}`);
  for (const [k, f] of Object.entries(meta.frames)) into.frames.set(k, { ...f, img } as Frame);
}

export async function loadAll(base = 'assets'): Promise<Atlas> {
  const at = new Atlas();
  const names = ['terrain', 'flora', 'props', 'creatures', 'characters', 'icons', 'fx'];
  await Promise.all(names.map((n) => loadAtlas(at, base, n).catch((e) => console.warn('atlas missing', n, e.message))));
  return at;
}

export function draw(ctx: CanvasRenderingContext2D, f: Frame, x: number, y: number, flip = false) {
  if (flip) {
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(-1, 1);
    ctx.drawImage(f.img, f.x, f.y, f.w, f.h, -(f.w - f.ax), -f.ay, f.w, f.h);
    ctx.restore();
  } else ctx.drawImage(f.img, f.x, f.y, f.w, f.h, Math.round(x - f.ax), Math.round(y - f.ay), f.w, f.h);
}
