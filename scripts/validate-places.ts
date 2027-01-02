import { CONTINENTS } from '../src/continents';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { roads as sourceRoads } from '../data/source';
import { normalizeProse, parseContentDocument } from '../src/content-format';
import { assertMarkdownCoverage, collectClickableIds, type ClickableCollections } from './content-links';

const directory = resolve('content/places');

/** Checks the place texts and that every one of them belongs to something on the map, and the other way round. Returns their ids. */
export async function validatePlaces(collections: ClickableCollections): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const file of (await readdir(directory)).filter((name) => name.endsWith('.md'))) {
    const document = parseContentDocument(await readFile(resolve(directory, file), 'utf8'));
    assert.equal(`${document.metadata.id}.md`, file, `${file}: filename must match id`);
    assert.ok(normalizeProse(document.body).length > 0, `${file}: body must not be empty`);
    assert.ok(!ids.has(document.metadata.id), `duplicate content id ${document.metadata.id}`);
    // A continent is not touched itself; its countries are.
    if (!CONTINENTS[document.metadata.id]) ids.add(document.metadata.id);
  }
  const storyRoadIds = new Set(sourceRoads.filter((road) => road.roadClass === 'arterial' && road.name).map((road) => road.id));
  assertMarkdownCoverage(ids, collectClickableIds(collections, storyRoadIds));
  return ids;
}
