import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Resolution, resolutions } from '../src/resolution';

const moving = (time: number): number[] => [...Array<number>(40).fill(time), 400, 90];
test('the map is never drawn finer than the screen, nor coarser than need be', () => {
  assert.deepEqual([1, 1.5, 2, 2.6, 3].map(resolutions), [[1], [1.5], [2, 1.5], [2.5, 2, 1.5], [2.5, 2, 1.5]]);
});
test('a phone that keeps up goes on drawing as finely as it can', () => {
  const phone = new Resolution([2.5, 2, 1.5]);
  for (const time of [16.7, 8.3, 40, 16.7, 40, 16.7]) assert.equal(phone.judge(moving(time)), 2.5);
  assert.equal(phone.judge([60, 60, 60]), 2.5, 'a short nudge says nothing');
});
test('a slow phone draws fewer pixels, for as long as that helps', () => {
  const phone = new Resolution([2.5, 2, 1.5]);
  assert.deepEqual([40, 40, 30, 30, 20, 20].map((time) => phone.judge(moving(time))), [2.5, 2, 2, 1.5, 1.5, 1.5]);
});
test('where fewer pixels make no difference, the fine picture comes back for good', () => {
  const saver = new Resolution([2.5, 2, 1.5]);
  assert.deepEqual([33.3, 33.3, 33.3, 33.3, 33.3, 33.3].map((time) => saver.judge(moving(time))), [2.5, 2, 2.5, 2.5, 2.5, 2.5]);
});
