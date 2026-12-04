// Room synchronisation helpers (server side).
//
// Model, borrowed from crickauction's Durable Object rooms:
//  * the server owns the only copy of the room state and stamps every message with `serverNow`;
//  * a client gets a full snapshot when it joins or asks to resync;
//  * after that it only receives small path-based patches ("ops"), numbered with an epoch + seq
//    so a gap is noticed immediately and repaired with a fresh snapshot.
import { randomUUID } from 'node:crypto';

// Changes every time the server process starts, so clients never apply a patch from an older run.
export const EPOCH = randomUUID().slice(0, 8);
export const MAX_PATCH_OPS = 40;

// op = [path] removes a key, op = [path, value] sets it. Shorter arrays are sent whole.
export function diff(before, after, path = [], ops = []) {
  if (before === after) return ops;
  const bothObjects = before && after && typeof before === 'object' && typeof after === 'object'
    && Array.isArray(before) === Array.isArray(after);
  if (!bothObjects) { ops.push([path, after]); return ops; }
  if (Array.isArray(after) && after.length !== before.length) { ops.push([path, after]); return ops; }
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!(key in after)) ops.push([[...path, key]]);
    else diff(before[key], after[key], [...path, key], ops);
  }
  return ops;
}

// Per-room bookkeeping: last public state sent and its sequence number.
export function createRoomSync() {
  const rooms = new Map(); // code -> { seq, state }
  return {
    // Record a new public state and say how to send it.
    next(code, state) {
      const prev = rooms.get(code);
      const seq = (prev?.seq || 0) + 1;
      const snapshot = JSON.parse(JSON.stringify(state)); // detach from later mutation
      rooms.set(code, { seq, state: snapshot });
      if (!prev) return { kind: 'snapshot', epoch: EPOCH, seq, serverNow: Date.now(), state: snapshot };
      const ops = diff(prev.state, snapshot);
      if (!ops.length) { rooms.set(code, { seq: prev.seq, state: snapshot }); return null; }
      if (ops.length > MAX_PATCH_OPS) return { kind: 'snapshot', epoch: EPOCH, seq, serverNow: Date.now(), state: snapshot };
      return { kind: 'patch', epoch: EPOCH, prev: prev.seq, seq, serverNow: Date.now(), ops };
    },
    // Current sequence for a joining client; a room nobody changed since boot starts at 0.
    current(code, state) {
      let r = rooms.get(code);
      if (!r) { r = { seq: 0, state: JSON.parse(JSON.stringify(state)) }; rooms.set(code, r); }
      return { epoch: EPOCH, seq: r.seq, serverNow: Date.now(), state: r.state };
    },
    drop(code) { rooms.delete(code); }
  };
}
