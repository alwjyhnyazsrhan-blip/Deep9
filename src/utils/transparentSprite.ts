import { useEffect, useState } from 'react';

const spriteCache = new Map<string, Promise<string>>();

/**
 * Removes solid white backgrounds and enclosed upper background gaps from
 * generated character artwork using an edge-seeded flood fill + safe interior
 * pocket cleanup, while preserving white sea-foam and facial details.
 */
export function removeWhiteBackground(src: string): Promise<string> {
  const existing = spriteCache.get(src);
  if (existing) return existing;

  const promise = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(src);
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(src);
          return;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;
        const total = w * h;
        const bgMask = new Uint8Array(total);

        const isNearWhiteBg = (idx4: number) => {
          const r = data[idx4];
          const g = data[idx4 + 1];
          const b = data[idx4 + 2];
          const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
          return r >= 230 && g >= 230 && b >= 230 && (max - min) <= 28;
        };

        const isPureNeutralWhite = (idx4: number) => {
          const r = data[idx4];
          const g = data[idx4 + 1];
          const b = data[idx4 + 2];
          const max = r > g ? (r > b ? r : b) : (g > b ? g : b);
          const min = r < g ? (r < b ? r : b) : (g < b ? g : b);
          return r >= 245 && g >= 245 && b >= 245 && (max - min) <= 10;
        };

        // 1. Edge-seeded BFS flood fill for all outer background pixels
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const seedIfBg = (x: number, y: number) => {
          const p = y * w + x;
          if (bgMask[p] === 0 && isNearWhiteBg(p * 4)) {
            bgMask[p] = 1;
            queue[tail++] = p;
          }
        };

        for (let x = 0; x < w; x++) {
          seedIfBg(x, 0);
          seedIfBg(x, h - 1);
        }
        for (let y = 1; y < h - 1; y++) {
          seedIfBg(0, y);
          seedIfBg(w - 1, y);
        }

        while (head < tail) {
          const p = queue[head++];
          const x = p % w;
          const y = (p - x) / w;

          if (x > 0) {
            const n = p - 1;
            if (bgMask[n] === 0 && isNearWhiteBg(n * 4)) {
              bgMask[n] = 1;
              queue[tail++] = n;
            }
          }
          if (x + 1 < w) {
            const n = p + 1;
            if (bgMask[n] === 0 && isNearWhiteBg(n * 4)) {
              bgMask[n] = 1;
              queue[tail++] = n;
            }
          }
          if (y > 0) {
            const n = p - w;
            if (bgMask[n] === 0 && isNearWhiteBg(n * 4)) {
              bgMask[n] = 1;
              queue[tail++] = n;
            }
          }
          if (y + 1 < h) {
            const n = p + w;
            if (bgMask[n] === 0 && isNearWhiteBg(n * 4)) {
              bgMask[n] = 1;
              queue[tail++] = n;
            }
          }
        }

        // 2. Clean enclosed white gaps between arms, fins, and tentacle curls (above lower sea foam)
        const foamCutoffY = Math.floor(h * 0.76);
        const headMinX = Math.floor(w * 0.46);
        const headMaxX = Math.floor(w * 0.66);
        const headMinY = Math.floor(h * 0.14);
        const headMaxY = Math.floor(h * 0.34);
        const visited = new Uint8Array(total);

        for (let y = 1; y < foamCutoffY; y++) {
          for (let x = 1; x < w - 1; x++) {
            const start = y * w + x;
            if (bgMask[start] !== 0 || visited[start] !== 0) continue;
            if (!isPureNeutralWhite(start * 4)) continue;

            // Flood-fill this enclosed white pocket
            const pocket: number[] = [start];
            visited[start] = 1;
            let pHead = 0;
            let insideHeadRegion = false;

            while (pHead < pocket.length) {
              const cur = pocket[pHead++];
              const cx = cur % w;
              const cy = (cur - cx) / w;
              if (cx >= headMinX && cx <= headMaxX && cy >= headMinY && cy <= headMaxY) {
                insideHeadRegion = true;
              }

              const neighbors = [
                cx > 0 ? cur - 1 : -1,
                cx + 1 < w ? cur + 1 : -1,
                cy > 0 ? cur - w : -1,
                cy + 1 < foamCutoffY ? cur + w : -1,
              ];
              for (let i = 0; i < 4; i++) {
                const nb = neighbors[i];
                if (nb >= 0 && bgMask[nb] === 0 && visited[nb] === 0 && isPureNeutralWhite(nb * 4)) {
                  visited[nb] = 1;
                  pocket.push(nb);
                }
              }
            }

            // Preserve tiny highlights on face/teeth/eyes; strip larger background loops
            if (!insideHeadRegion || pocket.length >= 90) {
              for (let i = 0; i < pocket.length; i++) {
                bgMask[pocket[i]] = 1;
              }
            }
          }
        }

        // 3. Apply transparency + 1px soft anti-aliased edge feathering
        for (let p = 0; p < total; p++) {
          if (bgMask[p] === 1) {
            data[p * 4 + 3] = 0;
            continue;
          }

          const x = p % w;
          const y = (p - x) / w;
          const touchesBg =
            (x > 0 && bgMask[p - 1] === 1) ||
            (x + 1 < w && bgMask[p + 1] === 1) ||
            (y > 0 && bgMask[p - w] === 1) ||
            (y + 1 < h && bgMask[p + w] === 1);

          if (touchesBg) {
            const idx4 = p * 4;
            const lum = (data[idx4] + data[idx4 + 1] + data[idx4 + 2]) / 3;
            if (lum > 185) {
              data[idx4 + 3] = Math.max(0, Math.min(255, Math.round((245 - lum) * 3.5)));
            }
          }
        }

        ctx.putImageData(imageData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src);
      }
    };

    img.onerror = () => resolve(src);
    img.src = src;
  });

  spriteCache.set(src, promise);
  return promise;
}

export function useCutoutSpriteUrl(src: string): string {
  const [cutoutUrl, setCutoutUrl] = useState<string>(src);

  useEffect(() => {
    let active = true;
    removeWhiteBackground(src).then((result) => {
      if (active) setCutoutUrl(result);
    });
    return () => {
      active = false;
    };
  }, [src]);

  return cutoutUrl;
}
