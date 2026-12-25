import { recordingVersions } from './catalogRanking.mjs';
import { normalizeAndroidPlayback } from './androidPlaybackSource.mjs';
import { titleKey } from './recordingIdentity.mjs';

export function androidTrackCapabilities(track) {
  const playable = normalizeAndroidPlayback(track);
  switch (playable?.source || track?.source) {
    case 'apple':
      return { playback: 'catalog' };
    case 'youtube':
      return { playback: playable ? 'embed' : 'invalid', durationVerified: playable?.duration_ms > 0 };
    case 'audius':
      return playable ? { playback: 'full', download: track.providerDownloadable === true, dsp: true, background: true } : { playback: 'invalid' };
    case 'offline':
      return playable ? { playback: 'local', dsp: true, background: true } : { playback: 'invalid' };
    case 'spotify-import':
      return { playback: 'match' };
    default:
      return { playback: 'unknown' };
  }
}

const artistKey = value => titleKey(String(value || '').replace(/\s*[-–]\s*Topic$|\s*VEVO$/i, ''));
const creditedTitle = (value, artist) => {
  const raw = String(value || '').replace(/(?:\s*[[(]\s*(?:official(?: music)? (?:video|audio)|lyrics?|lyric video)\s*[\])])$/i, '');
  const prefix = /^(.+?)\s+[-–—]\s+(.+)$/.exec(raw);
  return titleKey(prefix && artistKey(prefix[1]) === artist ? prefix[2] : raw);
};

export function matchAndroidRecording(track, input) {
  const playback = normalizeAndroidPlayback(track);
  if (!playback?.playbackSource) return false;
  const artist = artistKey(input.artist), candidateArtist = artistKey(playback.artist);
  const title = creditedTitle(input.title, artist), candidateTitle = creditedTitle(playback.name, candidateArtist);
  const duration = Number(input.duration_ms), candidateDuration = playback.duration_ms;
  return !!title && !!artist && candidateTitle === title && candidateArtist === artist &&
    recordingVersions(playback.name).join() === recordingVersions(input.title).join() &&
    duration > 0 && candidateDuration > 0 &&
    Math.abs(candidateDuration - duration) <= Math.max(3000, Math.min(8000, duration * .03));
}
