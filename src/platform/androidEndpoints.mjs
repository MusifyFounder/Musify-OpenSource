// Android only accepts configured, public HTTPS service origins.
export function androidEndpoint(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
        !host.includes('.') || /^\d[\d.]*$/.test(host) || /\.(?:local|localhost|internal|lan)$/.test(host)) return '';
    return url.href.replace(/\/$/, '');
  } catch {
    return '';
  }
}
