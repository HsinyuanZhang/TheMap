import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { groundTile } from '../src/ground-tiles';
import { groundList } from '../scripts/map-data-plugin';

const index = JSON.parse(readFileSync('ground/index.json', 'utf8')) as Record<string, [string, string]>, ground = groundList(index, 'relief.json');

test('every painted tile is found under its own address, and none is missing', () => {
  let bytes = 0;
  for (const [id, [, mark]] of Object.entries(index)) {
    assert.ok(existsSync(`ground/${id}.webp`), id); bytes += statSync(`ground/${id}.webp`).size;
    if (id === 'first') continue;
    const [z, x, y] = id.split('/').map(Number);
    assert.deepEqual(groundTile(ground, z!, x!, y!), { url: `assets/ground/${z}-${x}-${y}-${mark}.webp` });
  }
  assert.ok(bytes < 90e6, `the ground weighs ${bytes} bytes`);
  assert.ok(JSON.stringify(ground).length < 60_000);
});
test('where there is no tile, a coarser one stands in or the ground is painted on the spot', () => {
  const small: typeof ground = { base: 'g/', first: 'f', relief: 'r', zooms: { 10: { x: 5, y: 7, columns: 2, marks: 'aaaaa.....' }, 14: { x: 100, y: 200, columns: 1, marks: 'bbbbb' } } };
  assert.deepEqual(groundTile(small, 10, 5, 7), { url: 'g/10-5-7-aaaaa.webp' });
  for (const [x, y] of [[6, 7], [4, 7], [7, 7], [5, 8], [5, 6]] as const) assert.equal(groundTile(small, 10, x, y), 'coarser');
  assert.equal(groundTile(small, 12, 20, 28), undefined); assert.equal(groundTile(small, 11, 20, 28), 'coarser');
  assert.equal(groundTile(small, 15, 201, 401), 'coarser');
  assert.equal(groundTile(small, 15, 202, 401), undefined);
});
