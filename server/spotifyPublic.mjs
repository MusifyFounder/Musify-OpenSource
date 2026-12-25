import { createHash } from 'node:crypto';
import { parseSpotifyEmbed as parse, fetchSpotifyPublic as fetchPublic } from '../shared/spotifyPublic.mjs';
export { spotifyReference } from '../shared/spotifyPublic.mjs';

const idForRow = (reference, item) => createHash('sha256').update(`${reference.type}:${reference.id}:${item.index}:${item.name}:${item.artist}`).digest('hex').slice(0, 24);
export const parseSpotifyEmbed = (html, reference) => parse(html, reference, idForRow);
export const fetchSpotifyPublic = (value, options) => fetchPublic(value, { ...options, idForRow });
