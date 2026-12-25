export const DEFAULT_SPOTIFY_REDIRECT_URI = 'http://127.0.0.1:8787/api/auth/spotify/callback';
export function spotifyRedirectURI(env) {
  const value = env.SPOTIFY_REDIRECT_URI || env.SPOTIFY_CALLBACK_URL || DEFAULT_SPOTIFY_REDIRECT_URI;
  let valid = false;
  try {
    const url = new URL(value);
    valid = value === value.trim() && !url.username && !url.password && !url.hash && !url.search && url.hostname !== 'localhost' &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname)));
  } catch {}
  if (!valid) throw Object.assign(new Error('SPOTIFY_REDIRECT_URI must be an exact HTTPS backend callback or explicit loopback-IP HTTP URL, without query/fragment/credentials. localhost is not allowed. Copy the URI from Musify Settings into Spotify Dashboard.'), { status: 503, expose: true });
  return value;
}
