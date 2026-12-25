import { memo, useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Music } from 'lucide-react';
const LiveLyrics = memo(function LiveLyrics({ lyrics = [], currentTime = 0, audioElementRef, getCurrentTime, isLoading = false, isTranslating = false, showTranslation = true, onSeek, songTitle = '', instrumental = false, error = '', onManualSearch }) {
  const containerRef = useRef(null), lineRefs = useRef([]), [query, setQuery] = useState('');
  const queryId = useId();
  const liveClock = useEffectEvent(() => getCurrentTime?.() ?? audioElementRef?.current?.currentTime ?? currentTime);
  const synced = lyrics.some(line => Number.isFinite(line.time));
  const lines = useMemo(() => synced ? lyrics.filter(line => Number.isFinite(line.time)).slice().sort((a, b) => a.time - b.time) : lyrics, [lyrics, synced]);
  const [active, setActive] = useState(-1), activeRef = useRef(-1);
  const [following, setFollowing] = useState(true), resumeTimer = useRef();
  const center = useCallback((index, smooth = true) => {
    const container = containerRef.current, line = lineRefs.current[index];
    if (!container || !line || !synced) return;
    container.scrollTo({ top: Math.max(0, line.offsetTop - container.clientHeight / 2 + line.offsetHeight / 2), behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }, [synced]);
  useEffect(() => {
    if (!synced) return;
    let frame;
    const tick = () => {
      const time = liveClock();
      let low = 0, high = lines.length;
      while (low < high) { const middle = (low + high) >>> 1; if (lines[middle].time <= time + .08) low = middle + 1; else high = middle; }
      const index = low - 1;
      if (activeRef.current !== index) { activeRef.current = index; setActive(index); }
      frame = requestAnimationFrame(tick);
    };
    tick(); return () => cancelAnimationFrame(frame);
  }, [lines, synced]);
  useLayoutEffect(() => { if (following) center(active); }, [active, lines, following, showTranslation, center]);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || !synced) return;
    const resize = () => { container.style.setProperty('--lyric-edge', `${Math.max(16, container.clientHeight / 2 - 24)}px`); if (following) center(activeRef.current, false); };
    const observer = new ResizeObserver(resize); observer.observe(container); resize();
    return () => observer.disconnect();
  }, [synced, following, isLoading, lines, center]);
  useEffect(() => () => clearTimeout(resumeTimer.current), []);
  const resume = () => { clearTimeout(resumeTimer.current); setFollowing(true); center(activeRef.current); };
  const manualScroll = () => { if (!synced) return; setFollowing(false); clearTimeout(resumeTimer.current); resumeTimer.current = setTimeout(resume, 4000); };
  if (isLoading) return <div className="flex h-full min-h-40 items-center justify-center gap-3 text-sm text-neutral-400" role="status"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Finding lyrics…</div>;
  if (!lyrics.length) return <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3 px-4 text-center text-neutral-400">
    <Music className="size-5" aria-hidden="true" /><p className="text-sm text-neutral-200">{instrumental ? 'Instrumental track' : error || 'No lyrics found'}</p>
    <p className="text-xs">{instrumental ? 'This recording has no vocal lyrics.' : `Try the original title for ${songTitle || 'this recording'}.`}</p>
    {onManualSearch && <form className="grid w-full max-w-sm gap-2 text-left" onSubmit={event => { event.preventDefault(); if (query.trim()) onManualSearch(query.trim()); }}>
      <label htmlFor={queryId} className="text-xs text-neutral-400">Search Lyrics Manually</label>
      <div className="flex gap-2"><input id={queryId} value={query} onChange={event => setQuery(event.target.value)} maxLength={200} placeholder="Artist - Song name" className="h-11 min-w-0 flex-1 rounded-md border border-neutral-700 bg-neutral-950 px-3 text-sm text-neutral-100" /><button type="submit" disabled={!query.trim()} className="min-h-11 rounded-md border border-neutral-700 px-3 text-sm text-neutral-200 disabled:opacity-40">Search</button></div>
    </form>}
  </div>;
  return <section className="flex h-full min-h-0 flex-col" aria-label={synced ? 'Synced lyrics' : 'Unsynced lyrics'}>
    <p className="py-2 text-center text-xs text-neutral-500">{synced ? 'Synced lyrics · select a line to seek' : 'Plain Lyrics'}{isTranslating && ' · Translating…'}</p>
    {synced && !following && <button type="button" onClick={resume} className="mx-auto min-h-11 rounded-full border border-neutral-700 bg-neutral-900 px-4 text-xs text-white">Sync</button>}
    <div ref={containerRef} onWheel={manualScroll} onTouchMove={manualScroll} onPointerDown={event => { if (event.target === containerRef.current) manualScroll(); }} onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) manualScroll(); }} style={synced ? { paddingBlock: 'var(--lyric-edge, 1rem)' } : undefined} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-4">
      {lines.map((line, index) => synced ? <button type="button" key={index} ref={element => { lineRefs.current[index] = element; }} onClick={() => { activeRef.current = index; setActive(index); onSeek?.(line.time); resume(); }} aria-current={index === active ? 'true' : undefined} style={{ transform: `scale(${index === active ? 1.035 : 1})`, opacity: index === active ? 1 : .5, transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' }} className={`mb-2 flex min-h-11 w-full flex-col gap-1 rounded-md px-3 py-2 text-center text-base motion-reduce:transition-none hover:bg-neutral-800 focus-visible:outline focus-visible:outline-1 focus-visible:outline-neutral-400 ${index === active ? 'font-semibold text-white' : 'text-neutral-500'}`}>
        <span>{line.text}</span>{showTranslation && line.translation && <span className="text-sm font-normal text-neutral-400">{line.translation}</span>}
      </button> : <p key={index} className="mb-2 whitespace-pre-wrap text-center text-base leading-7 text-neutral-200">{line.text || '\u00a0'}</p>)}
    </div>
  </section>;
});
export default LiveLyrics;
