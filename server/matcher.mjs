const words = value => String(value || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
const noise = new Set(['official', 'audio', 'video', 'lyrics', 'lyric', 'hd', 'hq', 'music', 'topic', 'feat', 'ft']);
const tokens = value => words(value).filter(word => !noise.has(word));
const overlap = (expected, actual) => expected.length ? expected.filter(word => actual.includes(word)).length / expected.length : 1;
export function rankTracks(candidates, query) {
  const target = typeof query === 'string' ? { title: query } : query;
  const requested = words(`${target.title} ${target.artist || ''}`).join(' ');
  return candidates.map(track => {
    const text = `${track.name} ${track.artist}`.toLowerCase();
    const unwanted = ['cover', 'karaoke', 'remix', 'sped up', 'slowed', 'live', 'reaction', 'loop', '8d'];
    if (unwanted.some(term => text.includes(term) && !requested.includes(term))) return null;
    const seconds = track.duration_ms / 1000;
    if ((seconds > 0 && seconds < 60 && !requested.includes('short')) || (seconds > 1200 && !/hour|loop|mix/.test(requested))) return null;
    const titleAccuracy = overlap(tokens(target.title), tokens(track.name));
    const artistAccuracy = overlap(tokens(target.artist), tokens(`${track.artist} ${track.name}`));
    const delta = target.duration_ms ? Math.abs(track.duration_ms - target.duration_ms) / 1000 : 0;
    const score = titleAccuracy * 65 + artistAccuracy * 25 + (/official audio|topic/i.test(text) ? 10 : /official/i.test(text) ? 6 : 0) - Math.min(30, delta / 2);
    return { ...track, matchScore: Math.round(score), matchConfidence: titleAccuracy >= .8 && artistAccuracy >= .8 && delta <= 15 ? 'high' : 'review' };
  }).filter(Boolean).sort((a, b) => b.matchScore - a.matchScore);
}
