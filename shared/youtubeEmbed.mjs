export const APP_REFERER = 'https://com.reyansh.musify/';
const isYouTube = value => { try { return /(^|\.)youtube(?:-nocookie)?\.com$/.test(new URL(value).hostname); } catch { return false; } };
export function youtubeEmbedHeaders(details) {
  const headers = { ...details.requestHeaders };
  if (/^https?:\/\/(?:[^/]+\.)?googlevideo\.com\//i.test(details.url)) {
    for (const key of Object.keys(headers)) if (['referer', 'origin'].includes(key.toLowerCase())) delete headers[key];
    return { ...headers, Referer: 'https://www.youtube.com/', Origin: 'https://www.youtube.com' };
  }
  if (!isYouTube(details.url)) return headers;
  // Identify Musify at the app boundary; preserve nested player/ad-frame CORS identity.
  if (isYouTubePlayerRequest(details)) return headers;
  for (const key of Object.keys(headers)) if (key.toLowerCase() === 'referer') delete headers[key];
  return { ...headers, Referer: APP_REFERER };
}

export function isYouTubePlayerRequest(details) {
  if (isYouTube(details.referrer)) return true;
  try { for (let frame = details.frame; frame; frame = frame.parent) if (isYouTube(frame.url)) return true; } catch { /* Navigating/disposed frames are not classified as player traffic. */ }
  return false;
}
