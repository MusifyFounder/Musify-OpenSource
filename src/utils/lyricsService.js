import { api, platform, platformBridge } from '../platform/platformBridge';
import { lyricsView } from '../../shared/lyrics.mjs';
export { cleanTrackTitle, parseLrc } from '../../shared/lyrics.mjs';
export async function fetchLyricsFromLRCLIB(title, artist, durationMs, { signal, videoId } = {}) {
  if (platform.isAndroid) {
    return lyricsView(await platformBridge.localLyrics({
      title: String(title || ''), artist: String(artist || ''), duration: Math.max(0, Number(durationMs) || 0) / 1000, videoId,
    }, signal));
  }
  const params = new URLSearchParams({ title, artist: artist || '', duration: String(Math.max(0, Number(durationMs) || 0) / 1000) });
  if (/^[\w-]{11}$/.test(videoId || '')) params.set('videoId', videoId);
  return lyricsView(await api('/lyrics?' + params, undefined, undefined, { signal }));
}
