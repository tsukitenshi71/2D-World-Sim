// Worker thread for world generation so the host loop and network stay responsive.
import { parentPort, workerData } from 'node:worker_threads';
import { ContentRegistry, type RegistryDTO } from '../shared/content/registry.ts';
import { generateWorld } from '../shared/game/gen.ts';
import type { WorldGenParams } from '../shared/game/world.ts';

const { params, registry } = workerData as { params: WorldGenParams; registry: RegistryDTO };
const { world, report } = generateWorld(params, ContentRegistry.fromDTO(registry));
const arrays = [world.floor, world.block, world.liquid, world.liquidType, world.biome];
parentPort!.postMessage(
  { type: 'done', report, levels: world.levels, floor: world.floor, block: world.block, liquid: world.liquid, liquidType: world.liquidType, biome: world.biome },
  arrays.map((a) => a.buffer as ArrayBuffer),
);
