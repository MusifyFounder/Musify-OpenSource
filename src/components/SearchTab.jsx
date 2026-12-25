import { memo, useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { platform, platformBridge } from '../platform/platformBridge';
import { useSpotify } from '../context/SpotifyContext';
import { useDebouncedSearch } from '../hooks/useDebouncedSearch';
import TrackRow from './TrackRow';

const findTracks = (term, signal, cursor) => platformBridge.searchCatalog(term, { signal, cursor });

export default memo(function SearchTab({ searchRequest }) {
  const [query, setQuery] = useState(searchRequest?.term || '');
  useEffect(() => { if (searchRequest) setQuery(searchRequest.term); }, [searchRequest]);
  const { recentlyPlayed, prefetchVisibleTracks } = useSpotify();
  const { results, isSearching, searchFailed, searchError, providers, hasMore, loadingMore, loadMore } =
    useDebouncedSearch(query, findTracks, platform.isAndroid ? 520 : 280);
  useEffect(() => { if (!isSearching && results.length) return prefetchVisibleTracks(results); }, [results, isSearching, prefetchVisibleTracks]);
  const searching = Boolean(query.trim());
  const tracks = searching ? results : recentlyPlayed.filter(track => track.source !== 'apple').slice(0, 12);
  const serverUnavailable = providers?.youtube === 'unconfigured' || providers?.youtube === 'unavailable' || providers?.youtube === 'quota';
  const offline = providers?.audius === 'offline';
  const catalogOffline = providers?.audius === 'unavailable' && providers?.youtube !== 'ready';
  return <div className="workspace-page search-page">
    <header className="page-heading"><div><h1>{platform.isAndroid ? 'Musify Search' : 'Search & Browse'}</h1></div></header>
    <label className="search-field"><Search size={20} /><input type="search" aria-label="Search songs or artists" placeholder={platform.isAndroid ? 'Song, artist, or YouTube link' : 'Song, artist, or recording'} value={query} onChange={event => setQuery(event.target.value)} autoComplete="off" maxLength={platform.isAndroid ? 512 : 200} />{query && <button type="button" className="icon-button" aria-label="Clear search" onClick={() => setQuery('')}><X size={16} /></button>}</label>
    <section className="track-section" aria-label="Search results" aria-busy={isSearching || loadingMore}>
      <div className="section-heading"><h2>{searching ? 'Results' : 'Recently played'}</h2><span>{isSearching ? 'Searching…' : tracks.length + ' tracks'}</span></div>
      {tracks.length ? <div className="track-table">{tracks.map((track, index) => <TrackRow key={track.id || track.videoId} track={track} index={index} />)}</div> :
        <div className="empty-state" role="status"><Search size={24} /><h2>{isSearching ? 'Searching…' : searchFailed || catalogOffline ? 'Search could not connect' : searching ? 'No matching tracks' : 'Start with a song'}</h2>
          <p>{searchFailed ? searchError : offline ? 'Only songs saved on this phone are searchable offline.' : 'Use a song title and artist for the closest match.'}</p></div>}
      {searching && !isSearching && serverUnavailable && <p className="mt-3 text-sm text-zinc-400" role="status">Online YouTube title search is currently unavailable. You can still paste a YouTube link here.</p>}
      {tracks.length > 0 && searchError && <p className="mt-3 text-sm text-zinc-400" role="status">{searchError}</p>}
      {hasMore && <button type="button" className="quiet-button mt-4" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Loading…' : 'More results'}</button>}
    </section>
  </div>;
});
