function allowAudioPermission({ permission, mainUrl, requestingUrl, isMainFrame, mediaTypes, mediaType }) {
  if (!['fullscreen', 'media', 'microphone', 'audioCapture', 'speaker-selection', 'local-network-access', 'local-network', 'loopback-network'].includes(permission) || isMainFrame === false) return false;
  if (permission === 'media' && Array.isArray(mediaTypes) && mediaTypes.some(type => type !== 'audio')) return false;
  if (permission === 'media' && mediaType && mediaType !== 'audio') return false;
  try {
    const main = new URL(mainUrl);
    if (main.protocol === 'file:' && requestingUrl === 'file://') return true;
    const request = new URL(requestingUrl || mainUrl);
    if (main.protocol === 'file:') return request.protocol === 'file:' && request.pathname === main.pathname;
    return request.origin === main.origin;
  } catch { return false; }
}
module.exports = { allowAudioPermission };
