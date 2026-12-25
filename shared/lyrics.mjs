const junk = /\b(?:official\s+(?:music\s+)?(?:video|audio)|lyric(?:s|\s+video)?|feat|ft|visuali[sz]er|\d+k|hd|hq|slowed(?:\s+down)?|reverb|sped\s+up)\b/gi;
export function cleanTrackTitle(value = '') {
  return String(value).split('|')[0].replace(/[([{]([^\])}]+)[\])}]/g, (whole, text) => new RegExp(junk.source, 'i').test(text) ? '' : whole)
    .replace(/\s*\b(?:feat\.?|ft\.?)\s+.*$/i, '').replace(junk, '').replace(/\s*[+&]\s*$/g, '').replace(/\s*[-–—]\s*$/g, '').replace(/\s+/g, ' ').trim();
}
export function cleanLyricsMetadata(title, artist = '') {
  const cleanArtist = value => String(value).replace(/\s*-\s*Topic\b|VEVO|\bOfficial\b/gi, '').replace(/\s+(?:feat\.?|ft\.?)\s+.*$/i, '').trim();
  const raw = String(title || '').split('|')[0].replace(/\s*-\s*Topic\s*$/i, ''), split = raw.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  const track = cleanTrackTitle(split ? split[2] : raw), name = cleanArtist(split ? split[1] : artist);
  return { title: track, artist: name };
}
export function parseLrc(raw) {
  if (typeof raw !== 'string') return [];
  const offset = Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000, result = [];
  for (const line of raw.split(/\r?\n/)) {
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    const text = line.replace(/\[[^\]]*\]/g, '').replace(/<\d+:\d+(?:\.\d+)?>/g, '').trim();
    for (const stamp of stamps) if (Number(stamp[2]) < 60) result.push({ time: Math.max(0, Number(stamp[1]) * 60 + Number(stamp[2]) + Number('0.' + (stamp[3] || '0')) + offset), text: text || '♪' });
  }
  return result.sort((a, b) => a.time - b.time);
}
export function lyricsView(data) {
  const synced = parseLrc(data?.syncedLyrics);
  if (synced.length) return { ...data, type: 'synced', lyrics: synced };
  if (data?.plainLyrics?.trim()) return { ...data, type: 'plain', lyrics: data.plainLyrics.split(/\r?\n/).map(text => ({ time: Infinity, text })) };
  return { ...data, type: data?.instrumental ? 'instrumental' : 'none', lyrics: [] };
}
