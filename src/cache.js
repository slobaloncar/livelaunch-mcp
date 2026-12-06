/**
 * In-process TTL cache with in-flight de-duplication.
 * Values are response JSON only. Callers must not store the API key.
 */

export function createCache({ now = () => Date.now() } = {}) {
  const store = new Map();
  const inflight = new Map();

  function read(key) {
    const hit = store.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= now()) {
      store.delete(key);
      return null;
    }
    return hit;
  }

  return {
    async remember(key, ttlMs, fn) {
      const hit = read(key);
      if (hit) {
        return { value: hit.value, cached: true, fetchedAt: hit.fetchedAt };
      }
      const existing = inflight.get(key);
      if (existing) {
        const stored = await existing;
        return { value: stored.value, cached: true, fetchedAt: stored.fetchedAt };
      }
      const promise = (async () => {
        const value = await fn();
        const fetchedAt = new Date(now()).toISOString();
        const stored = { value, fetchedAt, expiresAt: now() + ttlMs };
        store.set(key, stored);
        return stored;
      })();
      inflight.set(key, promise);
      try {
        const stored = await promise;
        return { value: stored.value, cached: false, fetchedAt: stored.fetchedAt };
      } finally {
        inflight.delete(key);
      }
    },
  };
}
