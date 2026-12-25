export const normalizeQuery = value => String(value || '').normalize('NFKC').trim().replace(/\s+/gu, ' ').slice(0, 200);
export const catalogWords = value => normalizeQuery(value).toLowerCase().normalize('NFD')
  .replace(/(\p{Script=Latin})\p{M}+/gu, '$1').match(/[\p{L}\p{M}\p{N}]+/gu) || [];

const generic = new Set(['music', 'song', 'songs', 'track', 'tracks']);
const versions = /\b(?:(?:super|ultra|mega|extra|extreme|slight(?:ly)?) )?(?:slowed(?: down)?|sped up|speed up)\b|\b(?:remix|reverb|cover|karaoke|instrumental|nightcore|live|mashup|flip|acoustic)\b/g;
export const recordingVersions = value => [...new Set((catalogWords(value).join(' ').match(versions) || [])
  .map(version => version.replace('speed up', 'sped up').replace('slowed down', 'slowed')))].sort();

function similar(word, candidate) {
  if (candidate === word || word.length >= 3 && candidate.startsWith(word)) return true;
  if (!/^[a-z]{5,}$/i.test(word) || !/^[a-z]{4,}$/i.test(candidate) || Math.abs(word.length - candidate.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < word.length && j < candidate.length) {
    if (word[i] === candidate[j]) { i++; j++; }
    else {
      if (++edits > 1) return false;
      if (word.length >= candidate.length) i++;
      if (candidate.length >= word.length) j++;
    }
  }
  return edits + word.length - i + candidate.length - j <= 1;
}

export function rankCatalog(tracks, query) {
  const original = catalogWords(query);
  const meaningful = original.filter(word => !generic.has(word));
  const words = meaningful.length ? meaningful : original, phrase = words.join(' ');
  const requested = recordingVersions(query);
  if (!words.length) return [];
  return tracks.map(track => {
    const title = catalogWords(track.name), artist = catalogWords(track.artist);
    const titleKey = title.join(' '), artistKey = artist.join(' ');
    const candidateVersions = recordingVersions(track.name);
    if (requested.some(version => !candidateVersions.includes(version))) return null;
    const genre = catalogWords(track.genre).filter(word => !generic.has(word)).join(' ');
    const tokens = genre === phrase ? words : words.filter(word => [...title, ...artist].some(token => similar(word, token)));
    if (tokens.length < (words.length <= 2 ? words.length : Math.ceil(words.length * .7))) return null;
    const exact = titleKey === phrase || artistKey === phrase;
    const prefix = titleKey.startsWith(phrase) || artistKey.startsWith(phrase);
    return { track, score: (exact ? 100 : prefix ? 45 : 0) + tokens.length / words.length * 40 +
      (track.source === 'offline' ? 10 : track.source === 'audius' ? 4 : 0) - (candidateVersions.length - requested.length) * 16 };
  }).filter(Boolean).sort((a,b) => b.score - a.score).map(entry => entry.track);
}

export function uniqueRecordings(tracks) {
  const entries = new Map();
  for (const track of tracks) {
    const key = track.videoId ? 'youtube:' + track.videoId : track.audiusId ? 'audius:' + track.audiusId : track.id;
    if (!key) continue;
    const previous = entries.get(key);
    if (!previous || track.source === 'offline') entries.set(key, track);
  }
  return [...entries.values()];
}
