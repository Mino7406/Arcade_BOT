// png.js — 순수 JS PNG 도구(네이티브 의존성 없음). 예전에는 그림판.js·오목.js·이모지그림.js·룰렛그림.js 에 똑같이 복사돼 있었다.
// crc32 · pngChunk: PNG 만들기(IHDR/IDAT/IEND 조각) · decodePng: PNG 읽기(8비트 이하, 인터레이스 없음. 디스코드 기본 프로필 그림 같은 팔레트 그림도 읽는다)
// decodePngSmall: 같은 PNG 를 조금씩 풀면서 바로 줄여 읽기(2048×1860 처럼 펼치면 수십 MB 인 원본용)
const zlib = require('zlib');
const { Readable } = require('stream');

let CRC_TABLE = null;
function crc32(buf) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      CRC_TABLE[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }; // 색 종류(흑백 · RGB · 팔레트 · 흑백+투명 · RGBA) → 한 칸의 값 개수
function parsePng(buf) {
  let off = 8, w = 0, h = 0, type = 0, depth = 8, interlace = 0, palette = null, trans = null;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (kind === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === 'PLTE') palette = data;
    else if (kind === 'tRNS') trans = data;
    else if (kind === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const n = CHANNELS[type];
  if (!n || interlace || depth > 8 || (type === 3 && !palette)) throw new Error(`읽을 수 없는 PNG(색 종류 ${type}, ${depth}비트${interlace ? ', 인터레이스' : ''})`);
  const bpp = Math.max(1, n * depth >> 3), stride = Math.ceil(w * n * depth / 8);
  if (n >= 3) return { w, h, idat, bpp, stride, px: bpp, row: line => line };
  // 팔레트·흑백은 한 줄씩 RGBA 로 펼쳐서 쓴다
  const out = Buffer.alloc(w * 4), max = (1 << depth) - 1;
  const row = line => {
    for (let x = 0; x < w; x++) {
      const o = x * 4, bit = x * depth;
      const v = type === 4 ? line[x * 2] : depth === 8 ? line[x] : (line[bit >> 3] >> (8 - depth - bit % 8)) & max;
      if (type === 3) { out[o] = palette[v * 3]; out[o + 1] = palette[v * 3 + 1]; out[o + 2] = palette[v * 3 + 2]; out[o + 3] = trans && v < trans.length ? trans[v] : 255; }
      else { out[o] = out[o + 1] = out[o + 2] = v * 255 / max; out[o + 3] = type === 4 ? line[x * 2 + 1] : trans && trans.readUInt16BE(0) === v ? 0 : 255; }
    }
    return out;
  };
  return { w, h, idat, bpp, stride, px: 4, row };
}

// 줄 필터(ft)를 풀어 cur 를 실제 값으로 바꾼다. prev 는 바로 윗줄.
function unfilter(ft, cur, prev, bpp) {
  for (let i = 0; i < cur.length; i++) {
    const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
    let v = cur[i];
    if (ft === 1) v += a;
    else if (ft === 2) v += b;
    else if (ft === 3) v += (a + b) >> 1;
    else if (ft === 4) { const pp = a + b - c, pa = Math.abs(pp - a), pb = Math.abs(pp - b), pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    cur[i] = v & 255;
  }
}

function decodePng(buf) {
  const { w, h, bpp, px, stride, row, idat } = parsePng(buf);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(w * h * 4);
  const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    raw.copy(cur, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    unfilter(raw[y * (stride + 1)], cur, prev, bpp);
    const line = row(cur);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, i = x * px;
      out[o] = line[i]; out[o + 1] = line[i + 1]; out[o + 2] = line[i + 2]; out[o + 3] = px === 4 ? line[i + 3] : 255;
    }
    cur.copy(prev);
  }
  return { w, h, data: out };
}

// 긴 변이 max 이하가 되게 줄여 읽는다(이미 작으면 그대로). 투명한 칸이 색을 번지게 하지 않도록 알파로 가중한다.
async function decodePngSmall(buf, max) {
  const { w, h, bpp, px, stride, row, idat } = parsePng(buf);
  if (Math.max(w, h) <= max) return decodePng(buf);
  const k = max / Math.max(w, h), ow = Math.max(1, Math.round(w * k)), oh = Math.max(1, Math.round(h * k));
  const sum = new Float32Array(ow * oh * 5); // r·a, g·a, b·a, a, 칸 수
  let cur = Buffer.alloc(stride), prev = Buffer.alloc(stride);
  let y = 0, filter = -1, filled = 0;
  const line = () => {
    unfilter(filter, cur, prev, bpp);
    const oy = Math.floor(y * oh / h) * ow, rgba = row(cur);
    for (let x = 0; x < w; x++) {
      const o = (oy + Math.floor(x * ow / w)) * 5, i = x * px, a = px === 4 ? rgba[i + 3] / 255 : 1;
      sum[o] += rgba[i] * a; sum[o + 1] += rgba[i + 1] * a; sum[o + 2] += rgba[i + 2] * a; sum[o + 3] += a; sum[o + 4]++;
    }
    [cur, prev] = [prev, cur];
    y++; filter = -1; filled = 0;
  };
  const inflate = zlib.createInflate();
  Readable.from(idat).pipe(inflate);
  for await (const part of inflate) {
    for (let i = 0; i < part.length && y < h;) {
      if (filter < 0) { filter = part[i++]; continue; }
      const n = Math.min(stride - filled, part.length - i);
      part.copy(cur, filled, i, i + n);
      i += n; filled += n;
      if (filled === stride) line();
    }
  }
  const data = Buffer.alloc(ow * oh * 4);
  for (let i = 0; i < ow * oh; i++) {
    const a = sum[i * 5 + 3];
    for (let c = 0; c < 3; c++) data[i * 4 + c] = a ? Math.round(sum[i * 5 + c] / a) : 0;
    data[i * 4 + 3] = Math.round(255 * a / sum[i * 5 + 4]);
  }
  return { w: ow, h: oh, data };
}

module.exports = { crc32, pngChunk, decodePng, decodePngSmall };
