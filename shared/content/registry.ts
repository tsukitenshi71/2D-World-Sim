// The content registry merges validated packs into compact indexed tables the
// simulation uses at runtime (Uint8 biome/resource indices on tiles).
import { ContentPackSchema, type BiomeDef, type ContentPack, type ResourceDef, type SpeciesDef } from './schemas.ts';
import type { z } from 'zod';

export interface GeneratorIds {
  shallowWater: number;
  deepWater: number;
  river: number;
  lake: number;
  beach: number;
  volcanic: number;
  fallbackLand: number;
}

/** Serializable form sent to clients so they never need a rebuild for new content. */
export interface RegistryDTO {
  packs: { id: string; name: string; version: string }[];
  biomes: BiomeDef[];
  resources: ResourceDef[];
  species?: SpeciesDef[];
  generator: NonNullable<ContentPack['generator']>;
}

export class ContentRegistry {
  readonly biomes: BiomeDef[] = [];
  readonly resources: ResourceDef[] = [];
  readonly species: SpeciesDef[] = [];
  private speciesIndex = new Map<string, number>();
  readonly packs: { id: string; name: string; version: string }[] = [];
  private biomeIndex = new Map<string, number>();
  private resourceIndex = new Map<string, number>();
  gen!: GeneratorIds;
  /** Classified land biomes sorted by priority (desc). */
  landRules: number[] = [];

  static fromPacks(rawPacks: unknown[]): ContentRegistry {
    const reg = new ContentRegistry();
    for (const raw of rawPacks) reg.addPack(ContentPackSchema.parse(raw));
    reg.finalize();
    return reg;
  }

  static fromDTO(dto: RegistryDTO): ContentRegistry {
    const reg = new ContentRegistry();
    reg.packs.push(...dto.packs);
    for (const b of dto.biomes) reg.addBiome(b);
    for (const r of dto.resources) reg.addResource(r);
    for (const sp of dto.species ?? []) reg.addSpecies(sp);
    reg.generatorSpec = dto.generator;
    reg.finalize();
    return reg;
  }

  private generatorSpec?: ContentPack['generator'];

  addPack(pack: ContentPack): void {
    this.packs.push({ id: pack.id, name: pack.name, version: pack.version });
    for (const b of pack.biomes) this.addBiome(b);
    for (const r of pack.resources) this.addResource(r);
    for (const sp of pack.species) this.addSpecies(sp);
    if (pack.generator) this.generatorSpec = pack.generator;
  }

  private addBiome(b: BiomeDef): void {
    const existing = this.biomeIndex.get(b.id);
    if (existing !== undefined) {
      this.biomes[existing] = b; // later packs override earlier definitions
      return;
    }
    if (this.biomes.length >= 255) throw new Error('Too many biomes (max 255)');
    this.biomeIndex.set(b.id, this.biomes.length);
    this.biomes.push(b);
  }

  private addResource(r: ResourceDef): void {
    const existing = this.resourceIndex.get(r.id);
    if (existing !== undefined) {
      this.resources[existing] = r;
      return;
    }
    if (this.resources.length >= 254) throw new Error('Too many resources (max 254)');
    this.resourceIndex.set(r.id, this.resources.length);
    this.resources.push(r);
  }

  private addSpecies(sp: SpeciesDef): void {
    const existing = this.speciesIndex.get(sp.id);
    if (existing !== undefined) {
      this.species[existing] = sp;
      return;
    }
    if (this.species.length >= 250) throw new Error('Too many species (max 250)');
    this.speciesIndex.set(sp.id, this.species.length);
    this.species.push(sp);
  }

  speciesIdx(id: string): number | undefined {
    return this.speciesIndex.get(id);
  }

  finalize(): void {
    const g = this.generatorSpec;
    if (!g) throw new Error('No content pack defines a world generator mapping');
    const req = (key: keyof NonNullable<typeof g>) => {
      const idx = this.biomeIndex.get(g[key]);
      if (idx === undefined) throw new Error(`Generator references unknown biome "${g[key]}" (${key})`);
      return idx;
    };
    this.gen = {
      shallowWater: req('shallowWater'),
      deepWater: req('deepWater'),
      river: req('river'),
      lake: req('lake'),
      beach: req('beach'),
      volcanic: req('volcanic'),
      fallbackLand: req('fallbackLand'),
    };
    this.landRules = this.biomes
      .map((b, i) => ({ b, i }))
      .filter(({ b }) => b.kind === 'land' && b.placement === 'classified')
      .sort((x, y) => y.b.priority - x.b.priority)
      .map(({ i }) => i);
  }

  biomeIdx(id: string): number | undefined {
    return this.biomeIndex.get(id);
  }

  resourceIdx(id: string): number | undefined {
    return this.resourceIndex.get(id);
  }

  isWater(biomeIdx: number): boolean {
    return this.biomes[biomeIdx]?.kind === 'water';
  }

  /** Pick a land biome from climate inputs (all 0..1). */
  classifyLand(height: number, temperature: number, rainfall: number): number {
    for (const i of this.landRules) {
      const r = this.biomes[i]!.rules;
      if (r.height && (height < r.height[0] || height > r.height[1])) continue;
      if (r.temperature && (temperature < r.temperature[0] || temperature > r.temperature[1])) continue;
      if (r.rainfall && (rainfall < r.rainfall[0] || rainfall > r.rainfall[1])) continue;
      return i;
    }
    return this.gen.fallbackLand;
  }

  toDTO(): RegistryDTO {
    return {
      packs: [...this.packs],
      biomes: [...this.biomes],
      resources: [...this.resources],
      species: [...this.species],
      generator: this.generatorSpec!,
    };
  }
}

/** Format zod issues for display in the UI / logs. */
export function formatIssues(err: z.ZodError): string {
  return err.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ');
}
