// YouTube rejects open-ended ranges for some adaptive formats. Serve bounded chunks.
export function boundedMediaRange(value, length = 0, chunkSize = 1024 * 1024) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value || '');
  let start = Number(match?.[1] || 0), end = match?.[2] ? Number(match[2]) : Infinity;
  if (match && !match[1] && match[2] && length > 0) { start = Math.max(0, length - end); end = length - 1; }
  if (!Number.isSafeInteger(start) || start < 0) start = 0;
  end = Math.min(end, start + chunkSize - 1, length > start ? length - 1 : Infinity);
  return `bytes=${start}-${Math.max(start, end)}`;
}
