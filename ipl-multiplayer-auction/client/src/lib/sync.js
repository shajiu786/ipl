// Room synchronisation helpers (browser side). See server/src/services/sync.js for the model.

// Apply one op ([path] = delete, [path, value] = set) without mutating the old object.
function applyOp(obj, path, index, op) {
  const next = Array.isArray(obj) ? [...obj] : { ...obj };
  const key = path[index];
  if (index + 1 < path.length) next[key] = applyOp(next[key], path, index + 1, op);
  else if (op.length === 1) { if (Array.isArray(next)) next.splice(Number(key), 1); else delete next[key]; }
  else next[key] = op[1];
  return next;
}
export function applyOps(state, ops) {
  let out = state;
  for (const op of ops) out = applyOp(out, op[0], 0, op);
  return out;
}

// Keeps a running estimate of (server clock - local clock).
// Each sample is: ask the server for its time, measure the round trip, assume the reply took half of it.
// The sample with the smallest round trip is the most trustworthy, so it wins.
export function createClock() {
  let offset = 0;
  const samples = [];
  return {
    now: () => Date.now() + offset,
    get offset() { return offset; },
    reset() { samples.length = 0; },
    sample(sentAt, receivedAt, serverNow) {
      const rtt = receivedAt - sentAt;
      if (!(rtt >= 0)) return;
      samples.push({ rtt, offset: serverNow - (sentAt + receivedAt) / 2 });
      if (samples.length > 8) samples.shift();
      offset = samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
    }
  };
}

// Ask the server for its time a few times; resolves when done.
export function syncClock(socket, clock, tries = 4) {
  return new Promise(resolve => {
    let left = tries;
    const once = () => {
      const sentAt = Date.now();
      socket.timeout(3000).emit('clock:sync', {}, (err, res) => {
        if (!err && res?.serverNow) clock.sample(sentAt, Date.now(), res.serverNow);
        if (--left > 0) setTimeout(once, 120); else resolve();
      });
    };
    once();
  });
}
