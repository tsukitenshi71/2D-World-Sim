// The content registry merges validated packs into indexed tables. Block,
// wall and liquid indices are what the world stores per tile (0 = empty);
// worlds keep a palette of ids so packs can change between sessions.
import type { z } from 'zod';
import {
  ContentPackSchema, type BlockDef, type ContentPack, type FloorDef, type ItemDef, type LiquidDef, type RecipeDef, type SpeciesDef,
  type SurfaceBiomeDef, type SkillDef,
} from './schemas.ts';

export interface RegistryDTO {
  packs: { id: string; name: string; version: string }[];
  blocks: BlockDef[];
  floors: FloorDef[];
  liquids: LiquidDef[];
  items: ItemDef[];
  recipes: RecipeDef[];
  biomes: SurfaceBiomeDef[];
  species: SpeciesDef[];
  skills: SkillDef[];
  worldgen: NonNullable<ContentPack['worldgen']>;
  starterKit: NonNullable<ContentPack['starterKit']>;
}

const AIR: BlockDef = {
  id: 'air', name: 'Air', description: '', style: 'glass', color: '#000000', colorAlt: '#000000', solid: false, opacity: 0, light: 0,
  lightColor: '#ffffff', durability: 1, tool: 'any', minTier: 0, unbreakable: true, height: 0,
};
const VOID: FloorDef = { id: 'void', name: 'Void', style: 'cave', color: '#000000', colorAlt: '#000000', durability: 1, tool: 'any', speed: 1, natural: true };
const NO_LIQUID: LiquidDef = { id: 'no_liquid', name: 'None', color: '#000000', alpha: 0, light: 0, damage: 0, drag: 0 };

class Table<T extends { id: string }> {
  readonly list: T[] = [];
  private index = new Map<string, number>();
  constructor(first?: T) {
    if (first) this.add(first);
  }
  add(def: T, max = 65535): void {
    const existing = this.index.get(def.id);
    if (existing !== undefined) {
      this.list[existing] = def; // later packs override
      return;
    }
    if (this.list.length >= max) throw new Error(`Too many entries (max ${max})`);
    this.index.set(def.id, this.list.length);
    this.list.push(def);
  }
  idx(id: string): number | undefined {
    return this.index.get(id);
  }
}

export class ContentRegistry {
  readonly packs: { id: string; name: string; version: string }[] = [];
  private blockT = new Table<BlockDef>(AIR);
  private floorT = new Table<FloorDef>(VOID);
  private liquidT = new Table<LiquidDef>(NO_LIQUID);
  private itemT = new Table<ItemDef>();
  private recipeT = new Table<RecipeDef>();
  private biomeT = new Table<SurfaceBiomeDef>();
  private speciesT = new Table<SpeciesDef>();
  private skillT = new Table<SkillDef>();
  worldgen!: NonNullable<ContentPack['worldgen']>;
  starterKit: NonNullable<ContentPack['starterKit']> = [];

  // fast per-block tables
  solid = new Uint8Array(0);
  opacity = new Float32Array(0);
  emission = new Float32Array(0);
  /** item index dropped by default for each block / wall (-1 none) */
  blockItem = new Int32Array(0);
  floorItem = new Int32Array(0);
  floorSpeed = new Float32Array(0);

  get blocks(): BlockDef[] {
    return this.blockT.list;
  }
  get floors(): FloorDef[] {
    return this.floorT.list;
  }
  get liquids(): LiquidDef[] {
    return this.liquidT.list;
  }
  get items(): ItemDef[] {
    return this.itemT.list;
  }
  get recipes(): RecipeDef[] {
    return this.recipeT.list;
  }
  get biomes(): SurfaceBiomeDef[] {
    return this.biomeT.list;
  }
  get species(): SpeciesDef[] {
    return this.speciesT.list;
  }

  get skills(): SkillDef[] {
    return this.skillT.list;
  }

  skillIdx(id: string): number | undefined {
    return this.skillT.idx(id);
  }

  blockIdx(id: string): number | undefined {
    return this.blockT.idx(id);
  }
  floorIdx(id: string): number | undefined {
    return this.floorT.idx(id);
  }
  liquidIdx(id: string): number | undefined {
    return this.liquidT.idx(id);
  }
  itemIdx(id: string): number | undefined {
    return this.itemT.idx(id);
  }
  recipeIdx(id: string): number | undefined {
    return this.recipeT.idx(id);
  }
  speciesIdx(id: string): number | undefined {
    return this.speciesT.idx(id);
  }

  /** Index lookup that throws a clear error for unknown references. */
  req(kind: 'block' | 'floor' | 'liquid' | 'item' | 'biome' | 'species', id: string, where: string): number {
    const t: { idx(id: string): number | undefined } =
      kind === 'block' ? this.blockT : kind === 'floor' ? this.floorT : kind === 'liquid' ? this.liquidT : kind === 'biome' ? this.biomeT : kind === 'species' ? this.speciesT : this.itemT;
    const v = t.idx(id);
    if (v === undefined) throw new Error(`${where} references unknown ${kind} "${id}"`);
    return v;
  }

  static fromPacks(rawPacks: unknown[]): ContentRegistry {
    const reg = new ContentRegistry();
    for (const raw of rawPacks) reg.addPack(ContentPackSchema.parse(raw));
    reg.finalize();
    return reg;
  }

  static fromDTO(dto: RegistryDTO): ContentRegistry {
    const reg = new ContentRegistry();
    reg.packs.push(...dto.packs);
    for (const b of dto.blocks.slice(1)) reg.blockT.add(b);
    for (const f of dto.floors.slice(1)) reg.floorT.add(f);
    for (const l of dto.liquids.slice(1)) reg.liquidT.add(l);
    for (const i of dto.items) reg.itemT.add(i);
    for (const r of dto.recipes) reg.recipeT.add(r);
    for (const b of dto.biomes) reg.biomeT.add(b);
    for (const s of dto.species) reg.speciesT.add(s);
    for (const s of dto.skills ?? []) reg.skillT.add(s);
    reg.worldgen = dto.worldgen;
    reg.starterKit = dto.starterKit;
    reg.finalize();
    return reg;
  }

  addPack(pack: ContentPack): void {
    this.packs.push({ id: pack.id, name: pack.name, version: pack.version });
    for (const b of pack.blocks) this.blockT.add(b);
    for (const f of pack.floors) this.floorT.add(f);
    for (const l of pack.liquids) this.liquidT.add(l);
    for (const i of pack.items) this.itemT.add(i);
    for (const r of pack.recipes) this.recipeT.add(r);
    for (const b of pack.biomes) this.biomeT.add(b);
    for (const s of pack.species) this.speciesT.add(s);
    for (const s of pack.skills) this.skillT.add(s);
    if (pack.worldgen) this.worldgen = pack.worldgen;
    if (pack.starterKit) this.starterKit = pack.starterKit;
  }

  /** Cross-reference validation + lookup tables. */
  finalize(): void {
    if (!this.worldgen) throw new Error('No content pack defines `worldgen`');
    const B = this.blocks;
    this.solid = new Uint8Array(B.map((b) => (b.solid ? 1 : 0)));
    this.opacity = new Float32Array(B.map((b) => b.opacity));
    this.emission = new Float32Array(B.map((b) => b.light));
    this.blockItem = new Int32Array(B.map((b) => (this.itemT.idx(b.id) ?? -1)));
    this.floorItem = new Int32Array(this.floors.map((f) => (this.itemT.idx(f.id) ?? -1)));
    this.floorSpeed = new Float32Array(this.floors.map((f) => f.speed));
    for (const b of B) for (const d of b.drops ?? []) this.req('item', d.item, `Block "${b.id}" drop`);
    for (const f of this.floors) for (const d of f.drops ?? []) this.req('item', d.item, `Floor "${f.id}" drop`);
    for (const it of this.items) {
      if (it.places) this.req('block', it.places, `Item "${it.id}" places`);
      if (it.placesFloor) this.req('floor', it.placesFloor, `Item "${it.id}" placesFloor`);
    }
    for (const r of this.recipes) {
      this.req('item', r.output.item, `Recipe "${r.id}" output`);
      for (const i of r.inputs) this.req('item', i.item, `Recipe "${r.id}" input`);
    }
    for (const b of this.biomes) {
      this.req('floor', b.floor, `Biome "${b.id}" floor`);
      for (const f of b.features) this.req('block', f.block, `Biome "${b.id}" feature`);
    }
    const g = this.worldgen;
    this.req('liquid', g.water, 'worldgen.water');
    if (g.lava) this.req('liquid', g.lava, 'worldgen.lava');
    for (const k of ['shore', 'riverbed', 'mountainFloor'] as const) this.req('floor', g[k], `worldgen.${k}`);
    for (const k of ['mountainRock', 'bedrock', 'stairsDown', 'stairsUp'] as const) this.req('block', g[k], `worldgen.${k}`);
    g.caves.forEach((c, n) => {
      this.req('floor', c.floor, `cave level ${n + 1} floor`);
      this.req('block', c.rock, `cave level ${n + 1} rock`);
      for (const o of c.ores) this.req('block', o.block, `cave level ${n + 1} ore`);
      for (const f of c.features) this.req('block', f.block, `cave level ${n + 1} feature`);
      if (c.liquid) this.req('liquid', c.liquid.id, `cave level ${n + 1} liquid`);
    });
    for (const k of this.starterKit) this.req('item', k.item, 'starterKit');
    for (const s of this.species) {
      for (const h of s.habitats) this.req('biome', h, `Species "${s.id}" habitat`);
      for (const p of s.prey) this.req('species', p, `Species "${s.id}" prey`);
      for (const d of s.drops) this.req('item', d.item, `Species "${s.id}" drop`);
      if (s.group[0] > s.group[1]) throw new Error(`Species "${s.id}" group min must be <= max`);
    }
    for (const k of this.skills) for (const r of k.requires) if (this.skillT.idx(r) === undefined) throw new Error(`Skill "${k.id}" requires unknown skill "${r}"`);
  }

  /** Items dropped when a block (or floor) breaks: explicit drops, else its own item. */
  dropsOf(block: number, rand: () => number, floor = false): { item: number; count: number }[] {
    const def = floor ? this.floors[block] : this.blocks[block];
    if (!def) return [];
    if (def.drops) {
      const out: { item: number; count: number }[] = [];
      for (const d of def.drops) {
        if (rand() > d.chance) continue;
        const n = d.count[0] + Math.floor(rand() * (d.count[1] - d.count[0] + 1));
        if (n > 0) out.push({ item: this.itemIdx(d.item)!, count: n });
      }
      return out;
    }
    const it = (floor ? this.floorItem : this.blockItem)[block]!;
    return it >= 0 ? [{ item: it, count: 1 }] : [];
  }

  toDTO(): RegistryDTO {
    return {
      packs: [...this.packs], blocks: [...this.blocks], floors: [...this.floors], liquids: [...this.liquids], items: [...this.items],
      recipes: [...this.recipes], biomes: [...this.biomes], species: [...this.species], skills: [...this.skills], worldgen: this.worldgen, starterKit: this.starterKit,
    };
  }
}

export function formatIssues(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}
