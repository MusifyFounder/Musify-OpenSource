import { audiusStreamUrl } from './audiusCatalog.mjs';
import { titleKey } from './recordingIdentity.mjs';

const videoID = /^[A-Za-z0-9_-]{11}$/;
const audiusID = /^[A-Za-z0-9]{3,32}$/;
const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'www.youtube-nocookie.com']);
export function youtubeReference(value, bare = false) {
  if (typeof value !== 'string') return null;
  const text = value.trim(), explicit = /^youtube:(?:video:)?([A-Za-z0-9_-]{11})$/.exec(text);
  if (explicit) return explicit[1];
  if (bare && videoID.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
    const id = url.hostname === 'youtu.be' ? url.pathname.slice(1)
      : youtubeHosts.has(url.hostname) ? url.pathname === '/watch' ? url.searchParams.get('v')
        : /^\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{11})\/?$/.exec(url.pathname)?.[1] : null;
    return typeof id === 'string' && videoID.test(id) ? id : null;
  } catch { return null; }
}

export function normalizeAndroidPlayback(track) {
  if (!track || track.isAd || track.id === 'musify-sponsor-ad') return null;
  if (track.source === 'offline') {
    return /^https:\/\/localhost\/_capacitor_(?:file|content)_\//.test(track.audio_stream || '') ? track : null;
  }
  const binding = track.playbackSource;
  const links = [track.uri, track.youtubeUrl, track.providerUrl, track.url];
  const videoIds = new Set([
    youtubeReference(binding?.provider === 'youtube' ? binding.id : null, true),
    youtubeReference(track.videoId, true),
    youtubeReference(track.id),
    ...links.map(value => youtubeReference(value)),
  ].filter(Boolean));
  if (!videoIds.size && track.source === 'youtube') {
    const fallback = youtubeReference(track.id, true);
    if (fallback) videoIds.add(fallback);
  }
  const audiusIds = new Set([
    binding?.provider === 'audius' ? binding.id : null,
    track.audiusId,
    typeof track.id === 'string' && track.id.match(/^audius:([A-Za-z0-9]+)$/)?.[1],
    ...(track.source === 'audius' && !track.audiusId && !binding ? [track.id?.match?.(/^[A-Za-z0-9]{3,32}$/)?.[0]] : []),
  ].filter(value => typeof value === 'string' && audiusID.test(value)));
  if (videoIds.size + audiusIds.size !== 1) return null;
  const [videoId] = videoIds, [audiusId] = audiusIds;
  if (videoId && track.source === 'audius' || audiusId && track.source === 'youtube') return null;
  const source = videoId ? 'youtube' : 'audius';
  const id = videoId || audiusId;
  const duration = Number(track.duration_ms) || Number(track.duration) * 1000;
  const metadata = { ...track };
  delete metadata.videoId;
  delete metadata.audiusId;
  delete metadata.audio_stream;
  delete metadata.preview_url;
  return {
    ...metadata, id: track.id || id, source,
    ...(videoId ? { videoId } : { audiusId, audio_stream: audiusStreamUrl(audiusId) }),
    name: track.name || track.title || (videoId ? 'Shared YouTube video' : 'Audius recording'),
    artist: track.artist || track.channel || (videoId ? 'YouTube' : ''),
    duration_ms: Number.isFinite(duration) && duration > 0 ? duration : 0,
    playbackSource: { provider: source, id },
  };
}

export function savedPlaybackTracks(state) {
  const tracks = [...(state.likedSongs || []), ...(state.playlists || []).flatMap(playlist => playlist.tracks || []),
    ...(state.recentlyPlayed || [])];
  return tracks.map(normalizeAndroidPlayback).filter(track => track?.playbackSource && track.source !== 'offline' && titleKey(track.name) !== 'shared youtube video');
}
