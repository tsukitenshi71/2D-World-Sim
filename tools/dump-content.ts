// Dumps item/decor ids for the Python art pipeline (art/content_items.json).
import { writeFileSync } from 'node:fs';
import { ITEMS } from '../src/sim/content.ts';
const items = [...ITEMS.values()].map((i) => ({ id: i.id, kind: i.kind, tool: i.tool?.type, slot: i.armor?.slot, decor: i.places?.decor, block: i.places?.block }));
writeFileSync('art/content_items.json', JSON.stringify(items, null, 0));
console.log(items.length, 'items');
