// The wheel: angle is hue, distance from the centre is depth (pale to dark).
// Everything is worked out in OKLab so "close" means close to the eye.
const lin = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function toLinear(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function maxChroma(L, ca, sa) {
  let lo = 0, hi = 0.34;
  for (let i = 0; i < 12; i++) {
    const c = (lo + hi) / 2;
    const [r, g, b] = toLinear(L, c * ca, c * sa);
    if (Math.min(r, g, b) >= 0 && Math.max(r, g, b) <= 1) lo = c; else hi = c;
  }
  return lo;
}

export function clampToDisc(x, y) {
  const r = Math.hypot(x, y);
  return r > 1 ? { x: x / r, y: y / r } : { x, y };
}

export function labAt(x, y) {
  const r = Math.min(1, Math.hypot(x, y));
  const h = Math.atan2(y, x);
  const L = 0.97 - 0.75 * r;
  const ca = Math.cos(h), sa = Math.sin(h);
  const c = maxChroma(L, ca, sa) * 0.94 * Math.min(1, r / 0.12);
  return [L, c * ca, c * sa];
}

export function rgbAt(x, y) {
  return toLinear(...labAt(x, y)).map((v) => Math.round(255 * lin(Math.min(1, Math.max(0, v)))));
}

export const cssAt = (p) => `rgb(${rgbAt(p.x, p.y).join(' ')})`;

export function distance(p, q) {
  const a = labAt(p.x, p.y), b = labAt(q.x, q.y);
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function paintWheel(canvas) {
  const n = canvas.width, ctx = canvas.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let j = 0, k = 0; j < n; j++) {
    for (let i = 0; i < n; i++, k += 4) {
      const x = ((i + 0.5) / n) * 2 - 1, y = ((j + 0.5) / n) * 2 - 1;
      if (x * x + y * y > 1.03) continue;
      const [r, g, b] = rgbAt(x, y);
      img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
