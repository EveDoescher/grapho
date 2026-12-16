import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createGraphoPng(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const scale = size / 128;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const nx = x / scale;
      const ny = y / scale;

      // Rounded dark slate square background
      const margin = 6;
      const inBox = nx >= margin && nx < 128 - margin && ny >= margin && ny < 128 - margin;
      if (!inBox) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      // Base slate #12161f
      let r = 18;
      let g = 22;
      let b = 31;

      // Subtle border
      if (nx < margin + 3 || nx >= 128 - margin - 3 || ny < margin + 3 || ny >= 128 - margin - 3) {
        r = 45;
        g = 58;
        b = 79;
      }

      // 3 connected structural nodes (left -> top-right & bottom-right)
      const d1 = Math.hypot(nx - 36, ny - 64);
      const d2 = Math.hypot(nx - 90, ny - 38);
      const d3 = Math.hypot(nx - 90, ny - 90);

      // Connector lines
      const onUpperEdge =
        nx >= 36 && nx <= 90 && Math.abs(ny - (64 - ((nx - 36) / 54) * 26)) < 3.2;
      const onLowerEdge =
        nx >= 36 && nx <= 90 && Math.abs(ny - (64 + ((nx - 36) / 54) * 26)) < 3.2;

      if (onUpperEdge || onLowerEdge) {
        r = 92;
        g = 138;
        b = 214;
      }

      if (d1 < 13) {
        r = 79;
        g = 140;
        b = 255;
      } else if (d2 < 11) {
        r = 56;
        g = 189;
        b = 148;
      } else if (d3 < 11) {
        r = 226;
        g = 160;
        b = 63;
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function createIcoFromPng(png32) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry[0] = 32; // width
  entry[1] = 32; // height
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(png32.length, 8);
  entry.writeUInt32LE(22, 12); // offset 6 + 16

  return Buffer.concat([header, entry, png32]);
}

const iconsDir = join(process.cwd(), "src-tauri", "icons");
mkdirSync(iconsDir, { recursive: true });

const png32 = createGraphoPng(32);
const png128 = createGraphoPng(128);
const ico = createIcoFromPng(png32);

writeFileSync(join(iconsDir, "32x32.png"), png32);
writeFileSync(join(iconsDir, "128x128.png"), png128);
writeFileSync(join(iconsDir, "icon.ico"), ico);
console.log("Generated Grapho icons successfully.");
