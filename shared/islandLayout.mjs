export const ISLAND = Object.freeze({ width: 400, compactWidth: 132, compactHeight: 36, baseHeight: 266, panelHeight: 208, fillet: 12, motionMs: 420 });
export function threeBandLevels(bins) {
  return [[1, 5], [5, 13], [13, 29]].map(([start, end]) => {
    let sum = 0;
    for (let i = start; i < Math.min(end, bins.length); i++) sum += bins[i];
    return Math.max(.12, Math.min(1, sum / Math.max(1, Math.min(end, bins.length) - start) / 255));
  });
}
