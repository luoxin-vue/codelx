/**
 * Procedural app-icon generator — zero dependencies.
 * Renders the Codelx mark (diamond ring + core on an indigo→violet
 * gradient rounded square) with SDF anti-aliasing, encodes PNG by hand
 * (zlib + CRC32) and wraps it into a Windows ICO.
 *
 * Outputs: build/icon.ico (256), build/icon.png (512)
 */
import { deflateSync } from 'zlib';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---------- color & math helpers ----------

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** 0→1 smooth edge over `aa` pixels around distance 0 (negative = inside). */
const coverage = (dist, aa = 1.4) => clamp01(0.5 - dist / aa);

function roundedRectSDF(x, y, halfW, halfH, r) {
  const qx = Math.abs(x) - (halfW - r);
  const qy = Math.abs(y) - (halfH - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/** L1 diamond: distance from the |x|+|y| = R contour, roughly in pixels. */
const diamondSDF = (x, y, R) => (Math.abs(x) + Math.abs(y) - R) / Math.SQRT2;

// gradient stops (sRGB)
const C_TOP = [0x4d, 0x6b, 0xfe]; // indigo
const C_BOT = [0x8b, 0x5c, 0xf6]; // violet

function render(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const rectHalf = size * 0.5;
  const cornerR = size * 0.225;

  const ringR = size * 0.252; // diamond ring radius
  const ringW = size * 0.052; // ring half-thickness
  const coreR = size * 0.1; // filled core diamond

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = px + 0.5 - half;
      const y = py + 0.5 - half;

      // background: rounded square with diagonal gradient + soft top sheen
      const bgDist = roundedRectSDF(x, y, rectHalf, rectHalf, cornerR);
      const bgA = coverage(bgDist);
      const t = clamp01((px + py) / (2 * size));
      let r = lerp(C_TOP[0], C_BOT[0], t);
      let g = lerp(C_TOP[1], C_BOT[1], t);
      let b = lerp(C_TOP[2], C_BOT[2], t);
      const sheen = 0.10 * clamp01(1 - (py / size) * 1.8);
      r = lerp(r, 255, sheen);
      g = lerp(g, 255, sheen);
      b = lerp(b, 255, sheen);

      // mark: diamond ring + core, white with a faint cool tint at the bottom
      const ring = Math.abs(diamondSDF(x, y, ringR)) - ringW;
      const core = diamondSDF(x, y, coreR);
      const markA = Math.max(coverage(ring), coverage(core));
      if (markA > 0) {
        const tint = clamp01((y / size + 0.5) * 0.12);
        const wr = lerp(255, 226, tint);
        const wg = lerp(255, 232, tint);
        const wb = lerp(255, 255, tint);
        r = lerp(r, wr, markA);
        g = lerp(g, wg, markA);
        b = lerp(b, wb, markA);
      }

      const i = (py * size + px) * 4;
      rgba[i] = Math.round(r);
      rgba[i + 1] = Math.round(g);
      rgba[i + 2] = Math.round(b);
      rgba[i + 3] = Math.round(bgA * 255);
    }
  }
  return rgba;
}

// ---------- PNG encoding ----------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}

function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  // scanlines with filter byte 0
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- ICO container (PNG-compressed entries, Vista+) ----------

function buildICO(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  const dirs = [];
  const blobs = [];
  let offset = 6 + entries.length * 16;
  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    blobs.push(png);
    offset += png.length;
  }
  return Buffer.concat([header, ...dirs, ...blobs]);
}

// ---------- run ----------

mkdirSync(join(root, 'build'), { recursive: true });

const icoSizes = [256, 64, 48, 32, 16];
const ico = buildICO(icoSizes.map((s) => ({ size: s, png: encodePNG(s, render(s)) })));
writeFileSync(join(root, 'build', 'icon.ico'), ico);

writeFileSync(join(root, 'build', 'icon.png'), encodePNG(512, render(512)));

console.log(`icon.ico (${(ico.length / 1024).toFixed(1)} KB, sizes: ${icoSizes.join('/')}) + icon.png written to build/`);
