// Draws the extension icon (white shield with a keyhole on an indigo tile) at
// every size Chrome asks for, using only Node's built in zlib. Run with
// `node extension/scripts/make-icons.mjs`; the PNGs are committed.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const OUT = new URL("../static/icons/", import.meta.url);
mkdirSync(OUT, { recursive: true });

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// Shapes in 0..1 coordinates.
const inTile = (x, y) => {
  const r = 0.22;
  const dx = Math.max(r - x, 0, x - (1 - r));
  const dy = Math.max(r - y, 0, y - (1 - r));
  return dx * dx + dy * dy <= r * r;
};
const inShield = (x, y) => {
  const top = 0.17, shoulder = 0.27, mid = 0.5, bottom = 0.84, half = 0.27;
  if (y < top || y > bottom) return false;
  if (y < shoulder) return Math.abs(x - 0.5) <= (half * (y - top)) / (shoulder - top) + 0.02;
  if (y <= mid) return Math.abs(x - 0.5) <= half;
  const t = (y - mid) / (bottom - mid);
  return Math.abs(x - 0.5) <= half * Math.sqrt(Math.max(0, 1 - t * t));
};
const inKeyhole = (x, y) => (x - 0.5) ** 2 + (y - 0.46) ** 2 <= 0.07 ** 2 || (Math.abs(x - 0.5) <= 0.028 + (y - 0.46) * 0.08 && y >= 0.46 && y <= 0.64);

const lerp = (a, b, t) => Math.round(a + (b - a) * t);
const FROM = [79, 70, 229]; // indigo 600
const TO = [124, 58, 237]; // violet 600

for (const size of [16, 32, 48, 128]) {
  const rgba = Buffer.alloc(size * size * 4);
  const S = 4; // 4x4 samples per pixel for smooth edges
  const keyhole = size >= 32;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let tile = 0, white = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const x = (px + (sx + 0.5) / S) / size;
          const y = (py + (sy + 0.5) / S) / size;
          if (!inTile(x, y)) continue;
          tile++;
          if (inShield(x, y) && !(keyhole && inKeyhole(x, y))) white++;
        }
      }
      const i = (py * size + px) * 4;
      if (!tile) continue;
      const t = (px + py) / (2 * size);
      const bg = FROM.map((c, k) => lerp(c, TO[k], t));
      const w = white / tile;
      rgba[i] = lerp(bg[0], 255, w);
      rgba[i + 1] = lerp(bg[1], 255, w);
      rgba[i + 2] = lerp(bg[2], 255, w);
      rgba[i + 3] = Math.round((tile / (S * S)) * 255);
    }
  }
  writeFileSync(new URL(`icon-${size}.png`, OUT), png(size, rgba));
}
console.log("icons written to", OUT.pathname);
