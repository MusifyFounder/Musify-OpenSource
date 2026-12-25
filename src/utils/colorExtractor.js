import { getPalette } from 'colorthief';

/**
 * Lightweight canvas-based dominant HEX color extraction from image URLs (including ytimg.com).
 * Uses an offscreen canvas to sample vibrant pixels, avoiding dull blacks and whites.
 */
export async function extractDominantColor(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') return '#10b981';

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    const processImage = (imgElement) => {
      try {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve('#10b981');

        const size = 32;
        canvas.width = size;
        canvas.height = size;
        ctx.drawImage(imgElement, 0, 0, size, size);

        const imgData = ctx.getImageData(0, 0, size, size).data;
        let bestColor = null;
        let maxScore = -1;
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;

        for (let i = 0; i < imgData.length; i += 16) {
          const r = imgData[i];
          const g = imgData[i + 1];
          const b = imgData[i + 2];
          const a = imgData[i + 3];

          if (a < 128) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          const sat = max === min ? 0 : (max - min) / (lum > 127 ? 510 - max - min : max + min);

          // Focus on vibrant, luminous tones that provide a rich dynamic glow
          if (lum > 25 && lum < 235) {
            const score = sat * 3 + (lum > 50 && lum < 200 ? 1.5 : 0.5);
            if (score > maxScore) {
              maxScore = score;
              bestColor = [r, g, b];
            }
          }

          rSum += r;
          gSum += g;
          bSum += b;
          count++;
        }

        const [r, g, b] = bestColor || (count > 0 ? [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)] : [16, 185, 129]);
        const hex = '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
        resolve(hex);
      } catch (_err) {
        resolve('#10b981');
      }
    };

    img.onload = () => processImage(img);
    img.onerror = () => {
      // Fallback: Fetch via blob to bypass canvas security taint
      fetch(imageUrl, { mode: 'cors' })
        .then((res) => res.blob())
        .then((blob) => {
          const blobUrl = URL.createObjectURL(blob);
          const blobImg = new Image();
          blobImg.onload = () => {
            processImage(blobImg);
            URL.revokeObjectURL(blobUrl);
          };
          blobImg.onerror = () => {
            URL.revokeObjectURL(blobUrl);
            resolve('#10b981');
          };
          blobImg.src = blobUrl;
        })
        .catch(() => resolve('#10b981'));
    };

    img.src = imageUrl;
  });
}

/**
 * Safely extracts a 2 or 3-color palette from an image URL.
 * Includes CORS fallbacks via Blob URL and safe default colors.
 */
export async function extractPaletteFromImage(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') {
    return null;
  }

  // Attempt 1: Standard colorthief extraction
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imageUrl;

    if (!img.complete) {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
    }

    const palette = await getPalette(img, { colorCount: 3, quality: 5 });
    if (Array.isArray(palette) && palette.length >= 2) {
      return palette.slice(0, 3).map((c) => (typeof c.hex === 'function' ? c.hex() : c.toString()));
    }
  } catch (err) {
    // Attempt 2: Fetch image as blob to bypass tainted canvas in Electron
    try {
      const response = await fetch(imageUrl, { mode: 'cors' });
      if (response.ok) {
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob);
        const blobImg = new Image();
        blobImg.src = objectUrl;

        await new Promise((resolve, reject) => {
          blobImg.onload = resolve;
          blobImg.onerror = reject;
        });

        const palette = await getPalette(blobImg, { colorCount: 3, quality: 5 });
        URL.revokeObjectURL(objectUrl);

        if (Array.isArray(palette) && palette.length >= 2) {
          return palette.slice(0, 3).map((c) => (typeof c.hex === 'function' ? c.hex() : c.toString()));
        }
      }
    } catch (_blobErr) {
      // Fallback
    }
  }

  return null;
}

/**
 * Converts a hex color into an RGB string e.g. "16, 185, 129"
 */
export function hexToRgbString(hex) {
  if (!hex || typeof hex !== 'string') return '16, 185, 129';
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `${r}, ${g}, ${b}`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.substring(0, 2), 16);
    const g = parseInt(clean.substring(2, 4), 16);
    const b = parseInt(clean.substring(4, 6), 16);
    return `${r}, ${g}, ${b}`;
  }
  return '16, 185, 129';
}

/**
 * Adjusts color brightness (percentage: -100 to 100)
 */
export function adjustBrightness(hex, percent) {
  if (!hex || typeof hex !== 'string') return hex;
  const num = parseInt(hex.replace('#', ''), 16);
  if (isNaN(num)) return hex;
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, Math.max(0, (num >> 16) + amt));
  const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
}

/**
 * Returns a high-contrast foreground color ('#000000' or '#ffffff') for a given hex background.
 */
export function getContrastTextColor(hex) {
  const parts = hexToRgbString(hex)
    .split(',')
    .map((v) => parseInt(v.trim(), 10));
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '#ffffff';
  const [r, g, b] = parts.map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}
