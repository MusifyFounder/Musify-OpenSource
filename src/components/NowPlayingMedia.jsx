import { createPortal } from 'react-dom';
import { createHybridPlayer, youtubePlaybackError } from '../services/hybridPlayer.mjs';
import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Maximize, Minimize, Pause, Play } from 'lucide-react';
import { platform, platformBridge } from '../platform/platformBridge';
import { accountStorage } from '../utils/accountStorage';
import { attachVideoSync, chooseVideoStream } from '../services/videoPlayback.mjs';
import { usePlayerStore } from '../store/usePlayerStore';
const labels = ['1440p', '1080p', '720p', '480p', '360p'];
const timestamp = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
export default function NowPlayingMedia(props) {
  if (platform.isAndroid && props.track?.source === 'youtube') return <AndroidYouTubeStage {...props} />;
  return <VideoPlayback {...props} />;
}

function AndroidYouTubeStage({ track, audioElementRef }) {
  const stage = useRef(null);
  const [error, setError] = useState('');
  const id = track.videoId || track.id;
  useEffect(() => {
    const audio = audioElementRef.current;
    const detach = audio?.hybrid?.attachStage(stage.current);
    const failure = ({ detail }) => setError(youtubePlaybackError(detail).message);
    const needsGesture = () => setError('Tap Play on the YouTube player to start this recording.');
    const success = () => setError('');
    audio?.addEventListener('hybrid-error', failure);
    audio?.addEventListener('hybrid-user-gesture', needsGesture);
    audio?.addEventListener('playing', success);
    return () => {
      audio?.removeEventListener('hybrid-error', failure);
      audio?.removeEventListener('hybrid-user-gesture', needsGesture);
      audio?.removeEventListener('playing', success);
      detach?.();
    };
  }, [audioElementRef]);
  useEffect(() => { setError(''); }, [id]);
  return <div className="now-playing-media">
    <div ref={stage} className="android-youtube-stage" aria-label="YouTube player" />
    <p className="video-note">YouTube controls video quality. Equalizer, Remixer and background playback are unavailable for this source.</p>
    {error && <p className="video-note" role="status">{error}</p>}
    <a className="quiet-button" href={'https://www.youtube.com/watch?v=' + encodeURIComponent(id)}
      target="_blank" rel="noopener noreferrer">Open on YouTube</a>
  </div>;
}

function VideoPlayback({ track, audioElementRef, togglePlay, seekTo, children }) {
  const mode = usePlayerStore(state => state.mediaMode), setMode = usePlayerStore(state => state.setMediaMode);
  const [quality, setQuality] = useState(() => { const saved = accountStorage.getItem('video-quality'); return labels.includes(saved) ? saved : 'auto'; });
  const [fallback, setFallback] = useState(false), [embeddedAudio, setEmbeddedAudio] = useState(false), [iframeHost, setIframeHost] = useState(null);
  const [streams, setStreams] = useState(null), [loading, setLoading] = useState(false), [error, setError] = useState('');
  const [frameReady, setFrameReady] = useState(false);
  const [clock, setClock] = useState({ time: 0, duration: 0, paused: true });
  const [fullscreen, setFullscreen] = useState(false), [controlsVisible, setControlsVisible] = useState(true);
  const [height, setHeight] = useState(720), [retry, setRetry] = useState(0);
  const videoRef = useRef(null), stageRef = useRef(null), controlsRef = useRef(null), hideTimer = useRef(), stallTimer = useRef(), fallbackTimer = useRef(), requestRef = useRef();
  const id = track?.videoId || String(track?.id || '').replace(/^youtube:video:/, '');
  const eligible = /^[\w-]{11}$/.test(id) && !track?.isAd && track?.source !== 'offline', active = mode === 'video' && eligible;
  const requestKey = `${id}:${quality}:${active}:${retry}`; requestRef.current = requestKey;
  const iframeView = active && !!iframeHost && (fallback || embeddedAudio && !frameReady);
  const fallbackToIframe = useCallback(async (key = requestRef.current) => {
    const audio = audioElementRef.current;
    if (!active || key !== requestRef.current || !audio) return;
    try {
      if (!audio.hybrid) createHybridPlayer(audio);
      setIframeHost(audio.hybrid.host); setFallback(true); setError('');
      if (!audio.hybrid.embedded && !audio.hybrid.videoOnly) await audio.hybrid.useVideoOnly(id);
      if (key !== requestRef.current) return;
      audio.hybrid.setQuality(quality);
      const ready = audio.hybrid.videoReady; setLoading(!ready);
      clearTimeout(fallbackTimer.current);
      if (!ready) fallbackTimer.current = setTimeout(() => { if (key === requestRef.current) { setLoading(false); setError('Video could not start from either source. Audio continues.'); } }, 10000);
    } catch (error) { if (key === requestRef.current && error.name !== 'AbortError') { setLoading(false); setError(error.message); } }
  }, [active, id, audioElementRef, quality]);
  useEffect(() => { accountStorage.setItem('video-quality', quality); }, [quality]);
  useEffect(() => {
    setFallback(!!audioElementRef.current?.hybrid?.videoOnly); setFrameReady(false); setStreams(null); setError('');
  }, [id, active, quality, retry, audioElementRef]);
  useEffect(() => () => audioElementRef.current?.hybrid?.stopVideoOnly(), [id, active, audioElementRef]);
  useEffect(() => {
    if (!active) return;
    const audio = audioElementRef.current;
    const update = () => {
      setEmbeddedAudio(!!audio?.hybrid?.embedded); setIframeHost(audio?.hybrid?.host || null);
      setClock({ time: audio?.currentTime || 0, duration: Number.isFinite(audio?.duration) ? audio.duration : track?.duration_ms / 1000 || 0, paused: audio?.paused ?? true });
    };
    update(); const timer = setInterval(update, 200); return () => clearInterval(timer);
  }, [active, id, audioElementRef, track?.duration_ms]);
  useEffect(() => {
    if (!active || !iframeView || !stageRef.current) return;
    return audioElementRef.current?.hybrid?.attachStage(stageRef.current);
  }, [active, iframeView, audioElementRef]);
  useEffect(() => { if (iframeView) audioElementRef.current?.hybrid?.setQuality(quality); }, [iframeView, quality, audioElementRef]);
  useEffect(() => {
    if (!active || (audioElementRef.current?.hybrid?.embedded && quality === 'auto')) { setLoading(false); return; }
    const controller = new AbortController(), key = requestKey; setLoading(!audioElementRef.current?.hybrid?.videoReady); setError('');
    const deadline = setTimeout(() => {
      const video = videoRef.current, audio = audioElementRef.current;
      if (!video || video.readyState < 2 || (!audio?.paused && video.paused)) void fallbackToIframe(key);
    }, 2500);
    platformBridge.getVideoStreams(id, { signal: controller.signal, quality }).then(result => {
      if (!controller.signal.aborted && key === requestRef.current) setStreams(result);
    }).catch(error => {
      if (controller.signal.aborted || key !== requestRef.current) return;
      void fallbackToIframe(key);
    });
    return () => { clearTimeout(deadline); controller.abort(); };
  }, [id, active, quality, retry, embeddedAudio, audioElementRef, fallbackToIframe]);
  const selected = useMemo(() => chooseVideoStream(streams?.videoId === id ? streams.qualities : null, quality, {
    canPlayType: mime => document.createElement('video').canPlayType(mime), height, saveData: navigator.connection?.saveData, downlink: navigator.connection?.downlink,
  }), [streams, quality, height, id]);
  const selectedUrl = selected?.streamUrl;
  useEffect(() => {
    if (active && streams && !selected && !iframeView) void fallbackToIframe();
  }, [active, streams, selected, loading, iframeView, fallbackToIframe, audioElementRef]);
  useEffect(() => {
    const stage = stageRef.current; if (!active || !stage) return;
    const observer = new ResizeObserver(() => setHeight(stage.clientHeight * Math.min(devicePixelRatio || 1, 2))); observer.observe(stage); return () => observer.disconnect();
  }, [active]);
  useEffect(() => {
    const video = videoRef.current, audio = audioElementRef.current;
    if (!active || !selectedUrl || !video || !audio) return;
    const key = requestKey; video.muted = true; video.defaultMuted = true; video.volume = 0; video.src = selectedUrl; video.load();
    const detach = attachVideoSync(audio, video, { onClock: setClock, onPlayError: () => { void fallbackToIframe(key); } });
    return () => { clearTimeout(stallTimer.current); detach(); video.removeAttribute('src'); video.load(); };
  }, [active, id, selectedUrl, audioElementRef, fallbackToIframe]);
  useEffect(() => {
    const stage = stageRef.current; if (!active || !stage) return;
    const update = () => setFullscreen(document.fullscreenElement === stage || document.fullscreenElement === document.documentElement);
    document.addEventListener('fullscreenchange', update); update();
    return () => { document.removeEventListener('fullscreenchange', update); if (document.fullscreenElement === stage || document.fullscreenElement === document.documentElement) document.exitFullscreen?.().catch(() => {}); };
  }, [active]);
  useEffect(() => () => { clearTimeout(hideTimer.current); clearTimeout(stallTimer.current); clearTimeout(fallbackTimer.current); }, []);
  const showControls = () => {
    setControlsVisible(true); clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!controlsRef.current?.contains(document.activeElement) || !document.activeElement.matches(':focus-visible')) setControlsVisible(false);
    }, 3000);
  };
  useEffect(() => {
    if (active && !clock.paused) showControls();
    else { clearTimeout(hideTimer.current); setControlsVisible(true); }
  }, [active, clock.paused]);

  useEffect(() => {
    const host = audioElementRef.current?.hybrid?.host;
    if (!iframeView || !host) return;
    host.classList.toggle('video-controls-hidden', !controlsVisible && !clock.paused);
    host.addEventListener('pointerenter', showControls); host.addEventListener('pointermove', showControls);
    return () => { host.removeEventListener('pointerenter', showControls); host.removeEventListener('pointermove', showControls); host.classList.remove('video-controls-hidden'); };
  }, [iframeView, controlsVisible, clock.paused, audioElementRef]);

  useEffect(() => {
    const audio = audioElementRef.current;
    const ready = () => { clearTimeout(stallTimer.current); clearTimeout(fallbackTimer.current); setLoading(false); setError(''); };
    const unavailable = event => { setLoading(false); setError(`YouTube video is unavailable (player error ${event.detail}).`); };
    if (active) { audio?.addEventListener('hybrid-error', unavailable); audio?.addEventListener('hybrid-video-playing', ready); }
    return () => { audio?.removeEventListener('hybrid-error', unavailable); audio?.removeEventListener('hybrid-video-playing', ready); clearTimeout(fallbackTimer.current); };
  }, [active, audioElementRef]);
  const retryVideo = () => {
    const audio = audioElementRef.current; setError('');
    if (audio?.hybrid?.embedded) { audio.hybrid.useEmbedded(id, audio.currentTime, true).catch(error => setError(error.message)); return; }
    audio?.hybrid?.stopVideoOnly(); setFallback(false); setRetry(value => value + 1);
  };

  const exitToSong = () => {
    if (document.fullscreenElement && stageRef.current) document.exitFullscreen?.().catch(() => {});
    setMode('song');
  };
  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (audioElementRef.current?.hybrid) await document.documentElement.requestFullscreen();
      else if (stageRef.current?.requestFullscreen) await stageRef.current.requestFullscreen();
      else setError('Fullscreen is unavailable in this browser.');
    } catch { setError('Fullscreen could not open. Try again from the fullscreen button.'); }
    showControls();
  };

  const status = <>{loading && <p className="video-message" role="status">Loading video…</p>}
        {(error || (!iframeView && !loading && streams && !selected)) && <div className="video-message" role="status"><p>{error || 'No supported video format is available on this device.'}</p><div className="video-message-actions"><button type="button" onClick={retryVideo}>Retry video</button><button type="button" onClick={exitToSong}>Return to Song</button></div></div>}</>;

  const controls = (<div ref={controlsRef} className="video-controls" onFocusCapture={showControls}>
          <input aria-label="Video playback position" type="range" min="0" max={clock.duration || 1} step="0.1" value={Math.min(clock.time, clock.duration || 0)} onChange={event => { seekTo(Number(event.target.value) * 1000); showControls(); }} />
          <div className="video-control-row">
            <button type="button" aria-label={clock.paused ? 'Play video playback' : 'Pause video playback'} onClick={() => { togglePlay(); showControls(); }}>{clock.paused ? <Play size={20} /> : <Pause size={20} />}</button>
            <span className="video-time">{timestamp(clock.time)} / {timestamp(clock.duration)}</span>
            <label className="video-quality"><span className="sr-only">Video quality</span><select aria-label="Video quality" title={iframeView ? "HD choices try direct video; YouTube controls fallback quality." : "Video quality"} value={quality} onChange={event => { setQuality(event.target.value); setFallback(false); setError(''); showControls(); }}><option value="auto">Auto{!iframeView && selected && quality === 'auto' ? ` (${selected.quality})` : ''}</option>{labels.map(label => <option key={label} value={label}>{label}</option>)}</select></label>
            <button type="button" aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen video'} onClick={toggleFullscreen}>{fullscreen ? <Minimize size={20} /> : <Maximize size={20} />}</button>
          </div>
        </div>);

  return <div className="now-playing-media">
    <div className="playback-mode" role="group" aria-label="Playback view">
      <button type="button" aria-pressed={!active} onClick={exitToSong}>Song</button>
      <button type="button" aria-pressed={active} disabled={!eligible} onClick={() => setMode('video')}>Video</button>
    </div>
    {!active ? <>{children}{!eligible && <p className="video-note">Video is available for online YouTube tracks.</p>}</> :
      <div ref={stageRef} className={`video-stage ${iframeView ? 'embed-stage' : ''} ${fullscreen && document.fullscreenElement === document.documentElement ? 'embed-fullscreen' : ''} ${controlsVisible || clock.paused ? '' : 'video-controls-hidden'}`} onPointerMove={showControls} onPointerDown={showControls} onKeyDown={event => { showControls(); if (event.code === 'Space' && event.target === stageRef.current) { event.preventDefault(); togglePlay(); } }} tabIndex={0} aria-label="Music video player">
        <video ref={videoRef} muted={true} playsInline preload="metadata" disablePictureInPicture aria-label={`${track?.name || 'Track'} video`} onLoadedData={() => { if (audioElementRef.current?.paused) { setFrameReady(true); setFallback(false); setLoading(false); setError(''); } }} onPlaying={() => { clearTimeout(stallTimer.current); clearTimeout(fallbackTimer.current); setFrameReady(true); setFallback(false); setLoading(false); setError(''); audioElementRef.current?.hybrid?.stopVideoOnly(); }} onWaiting={() => { if (audioElementRef.current?.hybrid && !audioElementRef.current?.paused) { clearTimeout(stallTimer.current); stallTimer.current = setTimeout(() => fallbackToIframe(), 2000); } }} onError={() => { void fallbackToIframe(); }} />
        {!iframeView && status}
        {iframeView && iframeHost ? createPortal(<>{status}{controls}</>, iframeHost) : controls}
      </div>}
  </div>;
}
