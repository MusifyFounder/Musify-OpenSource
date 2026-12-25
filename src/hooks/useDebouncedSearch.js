import { useEffect, useRef, useState } from 'react';

export function useDebouncedSearch(query, search, delay = 300) {
  const [completed, setCompleted] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const pending = useRef(null);
  const term = query.trim();

  useEffect(() => {
    setLoadingMore(false);
    if (!term) return;
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(async () => {
      try {
        const result = await search(term, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]));
        if (!controller.signal.aborted) setCompleted({ term, search, ...(Array.isArray(result) ? { tracks: result } : result) });
      } catch (error) {
        if (!controller.signal.aborted) setCompleted({ term, search, tracks: [], error: error.name === 'TimeoutError' ? 'Search timed out.' : error.message });
      }
    }, delay);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [term, search, delay]);

  const match = completed?.term === term && completed.search === search ? completed : null;
  const loadMore = async () => {
    const controller = pending.current;
    if (!match?.next || loadingMore || controller?.signal.aborted) return;
    setLoadingMore(true);
    try {
      const page = await search(term, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), match.next);
      if (controller.signal.aborted) return;
      const known = new Set(match.tracks.map(track => track.id));
      setCompleted({ ...match, ...page, tracks: [...match.tracks, ...page.tracks.filter(track => !known.has(track.id))] });
    } catch (error) {
      if (!controller.signal.aborted) setCompleted({ ...match, error: error.name === 'TimeoutError' ? 'Search timed out.' : error.message });
    } finally {
      if (!controller.signal.aborted) setLoadingMore(false);
    }
  };
  return {
    results: match?.tracks ?? [],
    providers: match?.providers,
    isSearching: Boolean(term && !match),
    searchFailed: Boolean(match?.error),
    searchError: match?.error || '',
    hasMore: Boolean(match?.next),
    loadingMore,
    loadMore,
  };
}
