import { proxiedCoverUrl } from '../components/Artwork';

/**
 * Computes a muted ambient color from artwork URL or falls back to a deterministic hue.
 * Routes external covers via same-origin proxy so canvas pixel reading succeeds cleanly.
 */
export function hashToGlowColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 360;
  }
  const hue = Math.abs(hash);
  return `hsl(${hue} 52% 26%)`;
}

export function darkenHex(hex: string, factor = 0.65): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = Math.max(8, Math.round(parseInt(clean.slice(0, 2), 16) * factor));
  const g = Math.max(8, Math.round(parseInt(clean.slice(2, 4), 16) * factor));
  const b = Math.max(12, Math.round(parseInt(clean.slice(4, 6), 16) * factor));
  return `rgb(${r}, ${g}, ${b})`;
}

export function getAmbientColor(
  dominantColor?: string | null,
  fallbackSeed = 'fartsounds'
): string {
  if (dominantColor && dominantColor.startsWith('#')) {
    return darkenHex(dominantColor, 0.72);
  }
  return hashToGlowColor(fallbackSeed);
}

export function extractDominantColorFromImage(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let bestR = 45;
        let bestG = 35;
        let bestB = 65;
        let bestScore = -1;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          const lum = (r + g + b) / 3;
          const score = sat * 1.1 + (lum > 35 && lum < 210 ? 40 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestR = r;
            bestG = g;
            bestB = b;
          }
        }
        const toHex = (n: number) => n.toString(16).padStart(2, '0');
        resolve(`#${toHex(bestR)}${toHex(bestG)}${toHex(bestB)}`);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = proxiedCoverUrl(url) || url;
  });
}
