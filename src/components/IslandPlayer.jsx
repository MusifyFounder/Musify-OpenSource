import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronUp, Download, Headphones, ListMusic, ListPlus, Mic, MoreHorizontal, Music2, Pause, Play, Radio, Repeat, RotateCcw, Search, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { platform, platformBridge } from '../platform/platformBridge';
import { ISLAND, threeBandLevels } from '../../shared/islandLayout.mjs';
import { useDebouncedSearch } from '../hooks/useDebouncedSearch';
import { useQueuedFeedback } from '../hooks/useQueuedFeedback';
import { downloadTrack } from './DownloadStatus';

const search = async (term, signal) => (await platformBridge.searchCatalog(term, { signal })).tracks.slice(0, 8);
const time = value => { const seconds = Math.floor(Math.max(0, value || 0)); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
function Art({ track, compact = false, listening }) {
  const image = track?.album_art || track?.thumbnail;
  return <span className={`island-art ${compact ? 'island-art-small' : ''}`}>{listening ? <Mic size={16} /> : image ? <><img className="island-art-ambient" src={image} alt=""/><img src={image} alt="" /></> : <Music2 size={18} />}</span>;
}

export default function IslandPlayer({ desktop = false, player, listening = false, onAction, readPosition, readLevels, analyserRef }) {
  const [expanded, setExpanded] = useState(false), [panel, setPanel] = useState('');
  const [query, setQuery] = useState(''), [menu, setMenu] = useState(null);
  const [viewport, setViewport] = useState({ height: window.visualViewport?.height || innerHeight, offset: 0 });
  const [queued, markQueued] = useQueuedFeedback();
  const { results, isSearching, searchFailed } = useDebouncedSearch(expanded ? query : '', search);
  const surface = useRef(), input = useRef(), seek = useRef(), elapsed = useRef(), remaining = useRef(), meter = useRef([]);
  const hoverTimer = useRef(), collapseTimer = useRef(), resizeTimer = useRef(), touchY = useRef(null), pinned = useRef(false), hoverSuppressed = useRef(false);
  const mouseHit = useRef();
  const latest = useRef(); latest.current = { player, expanded, readPosition, readLevels };
  const track = player.currentTrack, queue = player.userQueue || [];
  const searching = Boolean(query.trim()) && panel !== 'queue' && panel !== 'more';
  const extra = panel === 'queue' ? Math.min(ISLAND.panelHeight, Math.max(48, queue.length * 48)) : panel === 'more' ? 44 : searching ? Math.min(ISLAND.panelHeight, Math.max(48, results.length * 48)) : 0;
  const targetHeight = Math.min(ISLAND.baseHeight + (extra ? extra + 8 : 0), desktop ? window.screen.availHeight - 24 : Math.max(180, viewport.height - 36));

  const close = useCallback(() => {
    clearTimeout(hoverTimer.current); clearTimeout(collapseTimer.current);
    pinned.current = false; hoverSuppressed.current = true;
    mouseHit.current = undefined;
    if (surface.current?.contains(document.activeElement)) document.activeElement.blur();
    setExpanded(false); setMenu(null);
    if (desktop) platformBridge.collapseNotch?.();
  }, [desktop]);
  const open = (focus = false) => {
    clearTimeout(collapseTimer.current);
    if (focus) { pinned.current = true; mouseHit.current = true; platformBridge.focusNotch?.(); }
    setExpanded(true);
    if (focus && !desktop) requestAnimationFrame(() => surface.current?.querySelector('.island-header .island-icon')?.focus({ preventScroll: true }));
  };
  const action = (name, payload) => {
    onAction(name, payload);
    if (name === 'playTrack') setQuery('');
    if (name === 'setMediaMode' && payload === 'video' && !desktop) close();
  };

  useEffect(() => {
    const update = () => {
      setViewport({ height: window.visualViewport?.height || innerHeight, offset: window.visualViewport?.offsetTop || 0 });
      if (document.activeElement === input.current) requestAnimationFrame(() => input.current?.scrollIntoView({ block: 'nearest' }));
    };
    window.visualViewport?.addEventListener('resize', update); window.visualViewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => { window.visualViewport?.removeEventListener('resize', update); window.visualViewport?.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
  }, []);
  useEffect(() => {
    if (!desktop) return;
    const release = () => close();
    const move = event => {
      const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest('.hardware-body');
      if (!hit && !event.buttons) hoverSuppressed.current = false;
      const interactive = Boolean(hit || event.buttons);
      if (interactive !== mouseHit.current) { mouseHit.current = interactive; platformBridge.setNotchInteraction?.({ interactive, focus: false }); }
    };
    const unsubscribe = platformBridge.onNotchCollapse?.(release);
    window.addEventListener('mousemove', move); window.addEventListener('blur', release);
    return () => { unsubscribe?.(); window.removeEventListener('mousemove', move); window.removeEventListener('blur', release); };
  }, [desktop, close]);
  useLayoutEffect(() => {
    if (!desktop) return;
    clearTimeout(resizeTimer.current);
    const resize = () => platformBridge.resizeNotch?.({ width: (expanded ? ISLAND.width : ISLAND.compactWidth) + ISLAND.fillet * 2, height: expanded ? Math.ceil(targetHeight) + 8 : ISLAND.compactHeight });
    if (expanded) resize(); else resizeTimer.current = setTimeout(resize, ISLAND.motionMs + 30);
    return () => clearTimeout(resizeTimer.current);
  }, [desktop, expanded, targetHeight]);
  useEffect(() => {
    let frame, lastPaint = 0;
    const bins = new Uint8Array(32);
    const paint = now => {
      if (now - lastPaint >= 50) {
        const state = latest.current;
        let levels = state.readLevels?.() || [.12, .12, .12];
        if (analyserRef?.current && state.player.isPlaying) { analyserRef.current.getByteFrequencyData(bins); levels = threeBandLevels(bins); }
        meter.current.forEach((bar, index) => { if (bar) bar.style.transform = `scaleY(${state.player.isPlaying || listening ? levels[index] || .12 : .12})`; });
        if (state.expanded && seek.current) {
          const duration = (state.player.currentTrack?.duration_ms || 0) / 1000;
          const position = Math.min(duration, Math.max(0, state.readPosition?.() || 0));
          if (document.activeElement !== seek.current) seek.current.value = position;
          seek.current.style.setProperty('--played', `${duration ? position / duration * 100 : 0}%`);
          elapsed.current.textContent = time(position); remaining.current.textContent = time(duration);
        }
        lastPaint = now;
      }
      if (latest.current.player.isPlaying || latest.current.expanded || listening) frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, [analyserRef, listening, player.isPlaying, expanded]);
  useEffect(() => () => { clearTimeout(hoverTimer.current); clearTimeout(collapseTimer.current); }, []);
  useEffect(() => {
    const back = event => { if (latest.current.expanded) { event.stopImmediatePropagation(); close(); } };
    const dismiss = () => close();
    window.addEventListener('musify:back', back, true); window.addEventListener('musify:feature-lock', dismiss);
    return () => { window.removeEventListener('musify:back', back, true); window.removeEventListener('musify:feature-lock', dismiss); };
  }, [close]);

  const compactLabel = desktop ? 'Expand desktop player' : 'Expand Dynamic Island';
  const openMenu = (event, item) => { if ((!desktop && !platform.isAndroid) || !item) return; event.preventDefault(); setMenu(item); };
  return <>
    {!desktop && expanded && <button className="island-backdrop" aria-label="Collapse Dynamic Island" onClick={close} />}
    <div className={`hardware-host ${desktop ? 'hardware-desktop' : 'hardware-mobile'}`} style={{ '--viewport-offset': `${viewport.offset}px`, '--island-viewport-height': `${viewport.height}px` }}>
      <section ref={surface} className="hardware-surface" data-expanded={expanded} style={{ width: expanded ? 'var(--hub-width)' : ISLAND.compactWidth, height: expanded ? targetHeight : desktop ? ISLAND.compactHeight : 40 }} role={expanded && !desktop ? 'dialog' : 'region'} aria-modal={expanded && !desktop ? true : undefined} aria-label={desktop ? 'Musify desktop player' : 'Musify Dynamic Island'}
        onPointerEnter={event => { clearTimeout(collapseTimer.current); if (desktop && event.pointerType !== 'touch' && !hoverSuppressed.current) hoverTimer.current = setTimeout(() => open(false), 180); }}
        onPointerLeave={() => { hoverSuppressed.current = false; clearTimeout(hoverTimer.current); if (desktop && !pinned.current) collapseTimer.current = setTimeout(close, 220); }}
        onPointerDown={() => { if (desktop) { mouseHit.current = true; platformBridge.focusNotch?.(); } }}
        onTouchStart={event => { touchY.current = !event.target.closest('.island-header') && event.target.closest('input,button,[data-scroll]') ? null : event.touches[0]?.clientY; }}
        onTouchEnd={event => { if (touchY.current !== null && touchY.current - event.changedTouches[0]?.clientY > 45) { event.preventDefault(); close(); } touchY.current = null; }}
        onFocusCapture={() => { if (expanded) pinned.current = true; }}
        onKeyDown={event => {
          if (event.key === 'Escape') { event.stopPropagation(); if (menu) setMenu(null); else close(); }
          if (event.key === 'Tab' && expanded && !desktop) {
            const items = [...surface.current.querySelectorAll('button:not(:disabled),input:not(:disabled)')].filter(item => item.offsetParent && item.tabIndex >= 0);
            const first = items[0], last = items.at(-1);
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
            if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
          }
        }}>
        {desktop && <><svg className="notch-fillet notch-fillet-left" viewBox="0 0 12 12" aria-hidden="true"><path d="M0 0H12V12C12 5.373 6.627 0 0 0Z" fill="#000" /></svg><svg className="notch-fillet notch-fillet-right" viewBox="0 0 12 12" aria-hidden="true"><path d="M0 0H12V12C12 5.373 6.627 0 0 0Z" fill="#000" /></svg></>}
        <div className="hardware-body">
          <button className="island-compact" type="button" aria-label={compactLabel} aria-expanded={expanded} aria-hidden={expanded} tabIndex={expanded ? -1 : 0} onClick={() => open(true)}>
            {track || listening ? <><Art track={track} compact listening={listening} /><span className="island-meter" aria-hidden="true">{[0, 1, 2].map(index => <span key={index} ref={element => { meter.current[index] = element; }} />)}</span></> : <span className="island-mark">M</span>}
          </button>
          <div className="island-content" inert={!expanded} aria-hidden={!expanded}>
            <header className="island-header">
              <button className="island-track" onClick={() => action('focusMain')} onContextMenu={event => openMenu(event, track)}><Art track={track} listening={listening} /><span><strong>{listening ? 'Listening…' : track?.name || 'Musify'}</strong><small>{track?.artist || 'Your music, close at hand'}</small></span></button>
              <button className="island-icon" aria-label="Collapse player" onClick={close}><ChevronUp size={18} /></button>
            </header>
            <div className="island-progress"><span ref={elapsed}>0:00</span><input ref={seek} aria-label="Seek track" type="range" min="0" max={(track?.duration_ms || 0) / 1000} step="0.1" defaultValue="0" disabled={!track?.duration_ms} onChange={event => { const seconds = Number(event.target.value); action('seek', seconds * 1000); elapsed.current.textContent = time(seconds); event.target.style.setProperty('--played', `${seconds / ((track?.duration_ms || 1) / 1000) * 100}%`); }} /><span ref={remaining}>{time((track?.duration_ms || 0) / 1000)}</span></div>
            <div className="island-transport">
              <button className="island-icon" aria-label={`Queue (${queue.length})`} aria-expanded={panel === 'queue'} onClick={() => { setPanel(panel === 'queue' ? '' : 'queue'); setQuery(''); }}><ListMusic size={19}/></button>
              <div><button className="island-icon" aria-label="Previous track" onClick={() => action('prev')}><SkipBack size={19}/></button><button className="island-icon island-play" aria-label={player.isPlaying ? 'Pause' : 'Play'} disabled={!track} onClick={() => action('togglePlay')}>{player.isPlaying ? <Pause size={21} fill="currentColor"/> : <Play size={21} fill="currentColor"/>}</button><button className="island-icon" aria-label="Next track" onClick={() => action('next')}><SkipForward size={19}/></button></div>
              <button className="island-icon" aria-label="More audio controls" aria-expanded={panel === 'more'} onClick={() => { setPanel(panel === 'more' ? '' : 'more'); setQuery(''); }}><MoreHorizontal size={19}/></button>
            </div>
            <div className="island-volume"><button className="island-icon" aria-label={player.isMuted ? 'Unmute' : 'Mute'} onClick={() => action('toggleMute')}>{player.isMuted || !player.volume ? <VolumeX size={17}/> : <Volume2 size={17}/>}</button><input aria-label="Volume" type="range" min="0" max="1" step="0.01" value={player.isMuted ? 0 : player.volume ?? .8} onChange={event => action('volume', Number(event.target.value))}/><div className="island-view" role="group" aria-label="Playback view"><button aria-pressed={player.mediaMode !== 'video'} onClick={() => action('setMediaMode', 'song')}>Song</button><button aria-pressed={player.mediaMode === 'video'} disabled={!track || track.source === 'offline' || !/^[\w-]{11}$/.test(track.videoId || track.id)} onClick={() => action('setMediaMode', 'video')}>Video</button></div></div>
            <label className="island-search"><Search size={16}/><input ref={input} type="search" aria-label={desktop ? "Search YouTube" : "Search songs"} placeholder="Search songs" value={query} onFocus={() => { pinned.current = true; if (desktop) { platformBridge.focusNotch?.(); requestAnimationFrame(() => input.current?.focus()); } }} onChange={event => { setPanel(''); setQuery(event.target.value); }} onKeyDown={event => { if (event.key === 'Enter' && results.length) action('playTrack', results[0]); }}/>{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15}/></button>}</label>
            {panel === 'more' && <div className="island-more">{[['toggle8D', Headphones, '8D', player.is8DActive], ['toggleRepeat', Repeat, 'Loop', player.isRepeat], ['toggleAutoplay', Radio, 'Autoplay', player.infiniteAutoplay], ['seek', RotateCcw, 'Restart', false]].map(([name, Icon, label, active]) => <button key={name} aria-label={label === '8D' ? '8D audio' : label} aria-pressed={active} onClick={() => action(name, name === 'seek' ? 0 : undefined)}><Icon size={16}/>{label}</button>)}</div>}
            {panel === 'queue' && <div className="island-list" data-scroll aria-label="Upcoming tracks">{!queue.length && <p>Queue is empty</p>}{queue.map(item => <div key={item.queueId || item.id} onContextMenu={event => openMenu(event, item)}><button className="island-result" onClick={() => action('playQueued', item.queueId)}><Art track={item} compact/><span><strong>{item.name || item.title}</strong><small>{item.artist}</small></span></button>{platform.isAndroid && <button className="island-icon" aria-label={`More options for ${item.name}`} onClick={event => openMenu(event, item)}><MoreHorizontal size={16}/></button>}<button className="island-icon" aria-label={`Remove ${item.name}`} onClick={() => action('removeQueued', item.queueId)}><X size={16}/></button></div>)}</div>}
            {searching && <div className="island-list" data-scroll aria-label="Search results" aria-busy={isSearching}>{isSearching || !results.length ? <p role="status">{isSearching ? 'Searching…' : searchFailed ? 'Search unavailable. Try again.' : 'No matching tracks'}</p> : results.map(item => <div key={item.id} onContextMenu={event => openMenu(event, item)}><button className="island-result" onClick={() => action('playTrack', item)}><Art track={item} compact/><span><strong>{item.name}</strong><small>{item.artist}</small></span></button><button className="island-icon" aria-label={`${queued[item.id] ? 'Queued' : 'Queue'} ${item.name}`} disabled={queued[item.id]} onClick={() => { action('addToQueue', item); markQueued(item.id); }}>{queued[item.id] ? <Check size={16}/> : <ListPlus size={16}/>}</button></div>)}</div>}
          </div>
          {menu && <div className="island-menu" role="menu">{[['Play now', () => action(menu.queueId ? 'playQueued' : 'playTrack', menu.queueId || menu)], ['Add to queue', () => action('addToQueue', menu)], [desktop ? 'Download to PC' : 'Download to Phone', () => downloadTrack(menu)]].map(([label, callback]) => <button role="menuitem" key={label} onClick={() => { callback(); setMenu(null); }}>{label.startsWith('Download to') && <Download size={14}/>} {label}</button>)}<button role="menuitem" onClick={() => setMenu(null)}>Close menu</button></div>}
        </div>
      </section>
    </div>
  </>;
}
