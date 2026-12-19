import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('build');
const SIZE = 256;

const BAYER_4X4 = [
  0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5,
];

// Precompute CRC32 table for valid PNG chunks.
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  let c = i;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: ICO
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  for (let i = 0; i < count; i += 1) {
    const { size, png } = entries[i];
    const base = 6 + i * 16;
    header[base] = size >= 256 ? 0 : size;
    header[base + 1] = size >= 256 ? 0 : size;
    header[base + 2] = 0;
    header[base + 3] = 0;
    header.writeUInt16LE(1, base + 4); // planes
    header.writeUInt16LE(32, base + 6); // bpp
    header.writeUInt32LE(png.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

function downsampleRgba(src, srcSize, dstSize) {
  const dst = new Uint8Array(dstSize * dstSize * 4);
  const ratio = srcSize / dstSize;
  for (let y = 0; y < dstSize; y += 1) {
    const sy0 = Math.floor(y * ratio);
    const sy1 = Math.min(srcSize, Math.ceil((y + 1) * ratio));
    for (let x = 0; x < dstSize; x += 1) {
      const sx0 = Math.floor(x * ratio);
      const sx1 = Math.min(srcSize, Math.ceil((x + 1) * ratio));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        for (let sx = sx0; sx < sx1; sx += 1) {
          const idx = (sy * srcSize + sx) * 4;
          r += src[idx];
          g += src[idx + 1];
          b += src[idx + 2];
          a += src[idx + 3];
          n += 1;
        }
      }
      const outIdx = (y * dstSize + x) * 4;
      dst[outIdx] = Math.round(r / n);
      dst[outIdx + 1] = Math.round(g / n);
      dst[outIdx + 2] = Math.round(b / n);
      dst[outIdx + 3] = Math.round(a / n);
    }
  }
  return dst;
}

function clampByte(v) {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq)) : 0;
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function buildHorrorIcon() {
  const buf = new Uint8Array(SIZE * SIZE * 4);

  // Sharp crimson ECG waveform points across lower third (readable at 32x32).
  const ecgPoints = [
    [16, 194],
    [68, 194],
    [82, 182],
    [94, 194],
    [108, 194],
    [118, 210],
    [131, 134],
    [146, 224],
    [160, 178],
    [172, 194],
    [194, 194],
    [206, 184],
    [216, 194],
    [240, 194],
  ];

  const leftEye = { x: 105, y: 102 };
  const rightEye = { x: 151, y: 100 };

  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const nx = (x - 127.5) / 127.5;
      const ny = (y - 127.5) / 127.5;
      const radial = Math.hypot(nx * 0.96, ny * 0.96);
      const bayer = (BAYER_4X4[(y & 3) * 4 + (x & 3)] - 7.5) / 16;

      // Dark void-blue corridor gradient with cold haze behind head.
      const bgGlow = Math.max(0, 1 - Math.hypot(nx * 0.9, (ny + 0.16) * 1.15));
      let r = 7 + bgGlow * 16;
      let g = 10 + bgGlow * 22;
      let b = 15 + bgGlow * 32;

      // Vignette + faint rust-red dread tint around outer edges.
      const vig = Math.max(0, Math.min(1, (radial - 0.55) / 0.65));
      r = r * (1 - vig * 0.5) + vig * 24;
      g = g * (1 - vig * 0.72);
      b = b * (1 - vig * 0.72);

      // Shadowy hunched Stalker silhouette (shoulders + neck + elongated skull).
      const headField = Math.hypot((x - 128) / 42, (y - 98) / 56);
      const jawField = Math.hypot((x - 128) / 31, (y - 134) / 38);
      const neckField = Math.hypot((x - 128) / 22, (y - 166) / 32);
      const shoulderField = Math.hypot((x - 128) / 104, (y - 210) / 68);
      const inSilhouette =
        headField <= 1 || jawField <= 1 || neckField <= 1 || shoulderField <= 1;

      if (inSilhouette) {
        r = 6;
        g = 6;
        b = 8;
        // Cold eerie rim-light on crown & outer edges so silhouette reads at 32x32.
        const rimHead = headField > 0.84 && headField <= 1.0 && ny < 0.1;
        const rimShoulders =
          shoulderField > 0.88 && shoulderField <= 1.0 && y < 228;
        if (rimHead || rimShoulders) {
          r += 26;
          g += 34;
          b += 46;
        }
      }

      // Hollow dark eye sockets.
      const dSocketL = Math.hypot((x - leftEye.x) / 15, (y - leftEye.y) / 11);
      const dSocketR = Math.hypot((x - rightEye.x) / 15, (y - rightEye.y) / 12);
      if (dSocketL <= 1 || dSocketR <= 1) {
        r = 2;
        g = 2;
        b = 3;
      }

      // Glowing crimson/bone pinprick eyes readable even at 32x32.
      const dEyeL = Math.hypot(x - leftEye.x, y - leftEye.y);
      const dEyeR = Math.hypot(x - rightEye.x, y - rightEye.y);
      const eyeDist = Math.min(dEyeL, dEyeR);
      if (eyeDist < 22) {
        const halo = Math.exp(-(eyeDist * eyeDist) / 90) * 0.95;
        const core = Math.exp(-(eyeDist * eyeDist) / 14);
        r += halo * 220 + core * 255;
        g += halo * 28 + core * 215;
        b += halo * 34 + core * 205;
      }

      // Subtle rust-metal visor frame border with chamfered corner ticks.
      const edge = Math.min(x, y, SIZE - 1 - x, SIZE - 1 - y);
      if (edge < 12) {
        const frameFade = edge < 5 ? 0.95 : 0.45;
        r = r * (1 - frameFade) + 64 * frameFade;
        g = g * (1 - frameFade) + 28 * frameFade;
        b = b * (1 - frameFade) + 26 * frameFade;
        if (edge === 11 || edge === 5) {
          r += 34;
          g += 14;
          b += 14;
        }
        // Highlighted crimson visor corner brackets.
        const inCorner =
          (x < 42 || x > SIZE - 43) && (y < 42 || y > SIZE - 43);
        if (inCorner && edge < 7) {
          r += 96;
          g += 20;
          b += 20;
        }
      }

      // Sharp glowing crimson ECG heartbeat spike cutting across the lower third.
      let minSeg = Infinity;
      for (let i = 0; i < ecgPoints.length - 1; i += 1) {
        const d = pointToSegmentDist(
          x,
          y,
          ecgPoints[i][0],
          ecgPoints[i][1],
          ecgPoints[i + 1][0],
          ecgPoints[i + 1][1],
        );
        if (d < minSeg) minSeg = d;
      }
      if (minSeg < 14) {
        const glow = Math.exp(-(minSeg * minSeg) / 28) * 0.9;
        const core = minSeg < 2.9 ? 1 : Math.exp(-(minSeg * minSeg) / 5.5);
        r += glow * 215 + core * 145;
        g += glow * 22 + core * 135;
        b += glow * 32 + core * 130;
      }

      // Subtle CRT scanlines + PS1 Bayer ordered dither.
      const scan = (y & 3) === 0 ? 0.86 : 1.0;
      r = r * scan + bayer * 9;
      g = g * scan + bayer * 9;
      b = b * scan + bayer * 9;

      // Round outer icon corners cleanly.
      const cornerDistX = Math.max(0, 26 - Math.min(x, SIZE - 1 - x));
      const cornerDistY = Math.max(0, 26 - Math.min(y, SIZE - 1 - y));
      const outside = Math.hypot(cornerDistX, cornerDistY) > 26;

      const idx = (y * SIZE + x) * 4;
      buf[idx] = clampByte(r);
      buf[idx + 1] = clampByte(g);
      buf[idx + 2] = clampByte(b);
      buf[idx + 3] = outside ? 0 : 255;
    }
  }

  return buf;
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const rgba256 = buildHorrorIcon();
const rgba48 = downsampleRgba(rgba256, 256, 48);
const rgba32 = downsampleRgba(rgba256, 256, 32);

const png256 = encodePng(256, 256, rgba256);
const png48 = encodePng(48, 48, rgba48);
const png32 = encodePng(32, 32, rgba32);

const ico = encodeIco([
  { size: 256, png: png256 },
  { size: 48, png: png48 },
  { size: 32, png: png32 },
]);

fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), png256);
fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), ico);
console.log(
  `Generated build/icon.png (${png256.length} B) and build/icon.ico (${ico.length} B)`,
);
