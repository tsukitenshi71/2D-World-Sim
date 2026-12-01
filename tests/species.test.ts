import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ContentRegistry } from '../shared/content/registry.ts';
import { registry } from './helpers.ts';

const core = JSON.parse(readFileSync('content/packs/core/pack.json', 'utf8'));

test('every species sprite exists, is a PNG and carries attribution', () => {
  const credits = readFileSync('content/packs/core/art/CREDITS.md', 'utf8');
  let n = 0;
  for (const s of registry.species) {
    if (!s.sprite) continue;
    n++;
    const file = `content/packs/core/${s.sprite.image}`;
    assert.ok(existsSync(file), `${s.id}: missing ${file}`);
    assert.deepEqual([...readFileSync(file).subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${s.id}: not a PNG`);
    assert.ok(s.sprite.credit && s.sprite.license, `${s.id}: sprite needs credit + license`);
    assert.ok(credits.includes(s.sprite.image.split('/').pop()!), `${s.id}: not listed in CREDITS.md`);
  }
  assert.ok(n >= 20, `expected the era 1 bestiary, got ${n} sprites`);
});

test('era 1 (Age of Dinosaurs) has a food web and one boss; later-era mammals stay out of it', () => {
  const era1 = registry.species.filter((s) => !s.eras || s.eras.includes(1));
  const ids = new Set(era1.map((s) => s.id));
  assert.ok(era1.some((s) => s.boss), 'era 1 needs a boss');
  assert.ok(era1.filter((s) => s.diet === 'herbivore').length >= 5);
  assert.ok(era1.filter((s) => s.diet === 'carnivore').length >= 5);
  for (const s of era1) for (const p of s.prey) assert.ok(ids.has(p), `${s.id} hunts ${p}, which is not in era 1`);
  for (const mammal of ['rabbit', 'deer', 'sheep', 'wolf', 'bear']) assert.ok(!ids.has(mammal), `${mammal} must not be in era 1`);
});

test('species cross-references are validated', () => {
  const bad = (patch: object) => ({ ...core, species: [{ ...core.species[0], ...patch }, ...core.species.slice(1)] });
  assert.throws(() => ContentRegistry.fromPacks([bad({ habitats: ['moon'] })]), /unknown biome "moon"/);
  assert.throws(() => ContentRegistry.fromPacks([bad({ prey: ['unicorn'] })]), /unknown species "unicorn"/);
  assert.throws(() => ContentRegistry.fromPacks([bad({ drops: [{ item: 'nope' }] })]), /unknown item "nope"/);
  assert.throws(() => ContentRegistry.fromPacks([bad({ sprite: { image: '../../etc/x.png', credit: 'a', license: 'b' } })]));
});
