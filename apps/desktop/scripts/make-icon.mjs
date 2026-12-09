// Generates assets/icon.ico (+ icon.png): the ClariPrompt mark (white prompt bubble on the brand gradient). No dependencies.
// Also writes the browser app's install icons (192 and 512 px) into apps/web/public/.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const SS = 4; // supersampling per axis (anti-aliasing)

const lerp = (a, b, t) => a + (b - a) * t;

/** Is point (x, y) in [0,1]² inside a rounded rectangle? */
function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

// Brand gradient along the diagonal: violet → blue → teal (same stops as the in-app logo).
const STOPS = [
  [0, [139, 123, 255]],
  [0.55, [95, 139, 255]],
  [1, [54, 208, 189]],
];
function gradient(t) {
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i];
    const [t0, c0] = STOPS[i - 1];
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return c0.map((c, j) => Math.round(lerp(c, c1[j], k)));
    }
  }
  return STOPS.at(-1)[1];
}

/** Is (x, y) inside the triangle a-b-c? */
function inTriangle(x, y, [ax, ay], [bx, by], [cx, cy]) {
  const s1 = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const s2 = (cx - bx) * (y - by) - (cy - by) * (x - bx);
  const s3 = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

/** Is (x, y) on a horizontal line from x0 to x1 at height y0 with round caps? */
const onLine = (x, y, x0, x1, y0, w) => {
  const cx = Math.min(Math.max(x, x0), x1);
  return (x - cx) ** 2 + (y - y0) ** 2 <= (w / 2) ** 2;
};

// Shapes in a 32-unit box, normalized (matches the Logo SVG in packages/app/src/ui/ui.tsx).
const u = (v) => v / 32;
const LINE_COLOR = [106, 92, 240];

function pixel(x, y) {
  if (!inRoundRect(x, y, 0, 0, 1, 1, u(9))) return [0, 0, 0, 0];
  if (onLine(x, y, u(12.6), u(19.4), u(12.6), u(1.9)) || onLine(x, y, u(12.6), u(16.8), u(15.6), u(1.9))) return [...LINE_COLOR, 255];
  const bubble =
    inRoundRect(x, y, u(8.5), u(8), u(23.5), u(20), u(3.5)) || inTriangle(x, y, [u(11.3), u(19)], [u(11.3), u(23.6)], [u(16), u(19)]);
  if (bubble) return [255, 255, 255, 255];
  return [...gradient((x + y) / 2), 255];
}

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const [pr, pg, pb, pa] = pixel((px + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size);
          r += pr * pa; g += pg * pa; b += pb * pa; a += pa;
        }
      }
      const o = (py * size + px) * 4;
      rgba[o] = a ? Math.round(r / a) : 0;
      rgba[o + 1] = a ? Math.round(g / a) : 0;
      rgba[o + 2] = a ? Math.round(b / a) : 0;
      rgba[o + 3] = Math.round(a / (SS * SS));
    }
  }
  return rgba;
}

function png(size, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const images = SIZES.map((s) => ({ size: s, data: png(s, render(s)) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // icon
header.writeUInt16LE(images.length, 4);
let offset = 6 + 16 * images.length;
const entries = images.map(({ size, data }) => {
  const e = Buffer.alloc(16);
  e[0] = size >= 256 ? 0 : size;
  e[1] = size >= 256 ? 0 : size;
  e.writeUInt16LE(1, 4); // planes
  e.writeUInt16LE(32, 6); // bpp
  e.writeUInt32LE(data.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += data.length;
  return e;
});

mkdirSync('assets', { recursive: true });
writeFileSync('assets/icon.ico', Buffer.concat([header, ...entries, ...images.map((i) => i.data)]));
writeFileSync('assets/icon.png', images.at(-1).data);
// The browser app, installed from Chrome or Edge, uses the same mark for its window and Start menu entry.
if (existsSync('../web/public')) for (const size of [192, 512]) writeFileSync(`../web/public/app-icon-${size}.png`, png(size, render(size)));

/** The mark, `markSize` px square, centred on a transparent `width`×`height` canvas (the tile colour shows around it). */
function tile(width, height, markSize) {
  const mark = render(markSize);
  const rgba = Buffer.alloc(width * height * 4);
  const left = Math.floor((width - markSize) / 2), top = Math.floor((height - markSize) / 2);
  for (let y = 0; y < markSize; y++) mark.copy(rgba, ((top + y) * width + left) * 4, y * markSize * 4, (y + 1) * markSize * 4);
  return png2(width, height, rgba);
}
/** png() for a non-square image. */
function png2(width, height, rgba) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// Microsoft Store (MSIX) package images, read by electron-builder from assets/appx/.
mkdirSync('assets/appx', { recursive: true });
writeFileSync('assets/appx/StoreLogo.png', tile(50, 50, 50));
writeFileSync('assets/appx/Square44x44Logo.png', tile(44, 44, 44));
writeFileSync('assets/appx/Square150x150Logo.png', tile(150, 150, 96));
writeFileSync('assets/appx/Wide310x150Logo.png', tile(310, 150, 96));
console.log(`assets/icon.ico (${SIZES.join(', ')} px), assets/icon.png, assets/appx/*.png and ../web/public/app-icon-{192,512}.png written`);
