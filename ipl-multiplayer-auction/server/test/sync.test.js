import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomSync, diff, MAX_PATCH_OPS } from '../src/services/sync.js';

test('first state is a snapshot, small changes become patches', () => {
  const sync = createRoomSync();
  const a = { status: 'active', currentBidPaise: 0, deadline: 'x', highestBidder: null };
  const first = sync.next('R1', a);
  assert.equal(first.kind, 'snapshot');
  const patch = sync.next('R1', { ...a, currentBidPaise: 5, highestBidder: { teamKey: 'mi' } });
  assert.equal(patch.kind, 'patch');
  assert.equal(patch.prev, first.seq);
  assert.equal(patch.seq, first.seq + 1);
  assert.deepEqual(patch.ops.map(o => o[0][0]).sort(), ['currentBidPaise', 'highestBidder']);
  assert.ok(patch.serverNow > 0);
});

test('an unchanged state sends nothing and does not burn a sequence number', () => {
  const sync = createRoomSync();
  const a = { n: 1 };
  const first = sync.next('R2', a);
  assert.equal(sync.next('R2', { n: 1 }), null);
  assert.equal(sync.next('R2', { n: 2 }).prev, first.seq);
});

test('a very large change falls back to a full snapshot', () => {
  const sync = createRoomSync();
  sync.next('R3', {});
  const big = Object.fromEntries(Array.from({ length: MAX_PATCH_OPS + 5 }, (_, i) => ['k' + i, i]));
  assert.equal(sync.next('R3', big).kind, 'snapshot');
});

test('rooms are numbered independently and diff handles removal', () => {
  const sync = createRoomSync();
  sync.next('A', { x: 1 }); sync.next('A', { x: 2 });
  assert.equal(sync.next('B', { x: 1 }).seq, 1);
  assert.deepEqual(diff({ a: 1, b: 2 }, { a: 1 }), [[['b']]]);
});
