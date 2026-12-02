import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { interleave } from './interleave';

describe('interleave', () => {
  it('inserts one extra after every two base items', () => {
    assert.deepEqual(interleave(['m1', 'm2', 'm3', 'm4', 'm5'], ['b1', 'b2']), [
      'm1',
      'm2',
      'b1',
      'm3',
      'm4',
      'b2',
      'm5',
    ]);
  });

  it('appends remaining extras', () => {
    assert.deepEqual(interleave(['m1', 'm2'], ['b1', 'b2', 'b3']), [
      'm1',
      'm2',
      'b1',
      'b2',
      'b3',
    ]);
  });

  it('keeps the base order and is stable as extras arrive', () => {
    const base = ['m1', 'm2', 'm3', 'm4'];
    const result = interleave(base, ['b1']);

    assert.deepEqual(
      result.filter((item) => item.startsWith('m')),
      base
    );
    assert.deepEqual(interleave(base, []), base);
    assert.deepEqual(interleave([], ['b1', 'b2']), ['b1', 'b2']);
  });

  it('supports a custom interval', () => {
    assert.deepEqual(interleave(['m1', 'm2', 'm3'], ['b1', 'b2'], 1), [
      'm1',
      'b1',
      'm2',
      'b2',
      'm3',
    ]);
  });
});
