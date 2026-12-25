// Playback-owned requests and short-lived native stream leases; no persisted URLs.
export function createPlaybackResolution({ load, release = () => {}, cancel = async () => {}, now = Date.now, limit = 6 }) {
  const cache = new Map(), jobs = new Map();
  let activeId;
  const aborted = () => new DOMException('Playback superseded', 'AbortError');
  const remove = id => { const hit = cache.get(id); cache.delete(id); if (hit?.value.streamId) release(hit.value.streamId); };
  function peek(id) {
    const hit = cache.get(id);
    if (!hit) return;
    if (hit.expiresAt <= now()) { remove(id); return; }
    cache.delete(id); cache.set(id, hit); return hit.value;
  }
  function resolve(id, signal) {
    if (signal?.aborted) return Promise.reject(aborted());
    const hit = peek(id); if (hit) return Promise.resolve(hit);
    if (jobs.get(id)?.controller.signal.aborted) jobs.delete(id);
    let job = jobs.get(id);
    if (!job) {
      const controller = new AbortController(); job = { controller }; jobs.set(id, job);
      job.promise = Promise.resolve().then(() => { controller.signal.throwIfAborted(); return load(id, controller.signal); }).then(value => {
        if (controller.signal.aborted) {
          if (value?.streamId) void (async () => {
            let replacement = jobs.get(id);
            while (replacement && replacement !== job) { await replacement.promise.catch(() => {}); const next = jobs.get(id); if (next === replacement) break; replacement = next; }
            if (![...cache.values()].some(hit => hit.value.streamId === value.streamId)) release(value.streamId);
          })().catch(() => {});
          throw aborted();
        }
        if (!value?.success) throw Error(value?.error || 'This recording is unavailable.');
        let expiresAt = Math.min(now() + 1800000, value.expiresAt || Infinity);
        try { const expiry = Number(new URL(value.streamUrl).searchParams.get('expire')) * 1000; if (expiry > 0) expiresAt = Math.min(expiresAt, expiry - 60000); } catch {}
        cache.set(id, { value, expiresAt });
        while (cache.size > limit) { const oldest = [...cache.keys()].find(key => key !== activeId); if (!oldest) break; remove(oldest); }
        return value;
      }).finally(() => { if (jobs.get(id) === job) jobs.delete(id); });
      job.promise.catch(() => {});
    }
    return new Promise((accept, reject) => {
      const cancel = () => { job.controller.abort(); reject(aborted()); };
      signal?.addEventListener('abort', cancel, { once: true });
      job.promise.then(accept, reject).finally(() => signal?.removeEventListener('abort', cancel));
    });
  }
  return {
    peek, resolve,
    invalidate(id) { remove(id); },
    activate(id) { activeId = id; },
    begin(id) {
      activeId = id; for (const job of jobs.values()) job.controller.abort(); jobs.clear();
      return Promise.all([...cache.entries()].map(async ([id, hit]) => {
        const result = await cancel(hit.value);
        if (result?.releasedStreamId && result.releasedStreamId === hit.value.streamId && cache.get(id) === hit) remove(id);
      })).catch(() => {});
    },
    ownsLease(id) { return [...cache.values()].some(hit => hit.value.streamId === id); },
    stats() { return { entries: cache.size, bytes: [...cache.values()].reduce((sum, hit) => sum + (Number(hit.value.contentLength) || 0), 0) }; },
    clearInactive() { for (const id of [...cache.keys()]) if (id !== activeId) remove(id); },
    get busy() { return jobs.size > 0; },
    clear() { for (const job of jobs.values()) job.controller.abort(); jobs.clear(); for (const id of cache.keys()) remove(id); },
  };
}
