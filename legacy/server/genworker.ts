// Worker thread for world generation so the host loop and network stay responsive.
import { parentPort, workerData } from 'node:worker_threads';
import { ContentRegistry, type RegistryDTO } from '../shared/content/registry.ts';
import { generateWorld } from '../shared/worldgen.ts';
import { LAYERS, type WorldGenParams } from '../shared/world.ts';

const { params, registry, heightmap } = workerData as { params: WorldGenParams; registry: RegistryDTO; heightmap?: Uint8Array };
const reg = ContentRegistry.fromDTO(registry);
const { grid, report } = generateWorld(params, reg, {
  heightmap,
  onProgress: (stage, fraction) => parentPort!.postMessage({ type: 'progress', stage, fraction }),
});
const layers = LAYERS.map((l) => grid.layers[l]);
parentPort!.postMessage({ type: 'done', report, layers }, layers.map((l) => l.buffer as ArrayBuffer));
