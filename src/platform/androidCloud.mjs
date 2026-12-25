// Only retry the readiness probe. Login, refresh and library writes may already have committed.
export function createAndroidCloudReadiness(origin, { fetcher = fetch, budgetMs = 90000, probeMs = 12000, retryMs = 1200 } = {}) {
  let pending;
  return function waitForCloud() {
    if (pending) return pending;
    pending = (async () => {
      const deadline = Date.now() + budgetMs;
      while (Date.now() < deadline) {
        try {
          const response = await fetcher(origin + '/health', {
            cache: 'no-store', redirect: 'error',
            signal: AbortSignal.timeout(Math.min(probeMs, Math.max(1, deadline - Date.now()))),
          });
          const health = response.ok ? await response.json() : null;
          if (health?.status === 'ok' && health.database === 'ready') return;
        } catch { /* A cold instance may time out or return an edge response. */ }
        await new Promise(resolve => setTimeout(resolve, Math.max(0, Math.min(retryMs, deadline - Date.now()))));
      }
      throw Object.assign(Error('Musify cloud did not become ready. Try again in a moment.'), { code: 'CLOUD_STARTUP_TIMEOUT' });
    })().finally(() => { pending = null; });
    return pending;
  };
}
