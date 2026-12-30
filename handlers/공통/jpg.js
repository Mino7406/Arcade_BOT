// jpg.js — 순수 JS JPG 읽기(네이티브·외부 라이브러리 없음). 롤 챔피언 그림이 JPG 로만 나와서 쓴다.
// 읽는 것: 8비트 기본 방식(baseline/extended, 허프만) 흑백·컬러, 색 정보를 줄인 것(4:2:0 등)과 재시작 표시 포함.
// 읽지 않는 것: 점진 방식(progressive)·산술 부호화·CMYK → 오류를 던진다(호출부는 그림 없이 표시).
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
// COS[x][u] = c(u)/2 · cos((2x+1)uπ/16)
const COS = Array.from({ length: 8 }, (_, x) => Float64Array.from({ length: 8 }, (_, u) => (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((2 * x + 1) * u * Math.PI / 16)));
const fail = why => { throw new Error(`JPG 를 읽지 못함: ${why}`); };

// 허프만 표: 길이별 첫 부호·첫 값 위치로 찾는다
function huffman(counts, values) {
  const first = new Int32Array(18), index = new Int32Array(18);
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) { first[len] = code; index[len] = k; code = (code + counts[len - 1]) << 1; k += counts[len - 1]; }
  return { counts, values, first, index };
}

function decodeJpg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) fail('JPG 파일이 아님');
  const quant = [], dc = [], ac = [];
  let frame = null, restart = 0, off = 2;
  for (;;) {
    while (off < buf.length && buf[off] !== 0xff) off++;
    while (buf[off] === 0xff) off++;
    const marker = buf[off++];
    if (marker === undefined || marker === 0xd9) fail('그림 자료가 없음');
    const len = buf.readUInt16BE(off), seg = buf.subarray(off + 2, off + len);
    off += len;
    if (marker === 0xdb) {
      for (let i = 0; i < seg.length;) {
        const wide = seg[i] >> 4, table = new Uint16Array(64);
        const id = seg[i++] & 15;
        for (let k = 0; k < 64; k++) { table[ZIGZAG[k]] = wide ? seg.readUInt16BE(i) : seg[i]; i += wide ? 2 : 1; }
        quant[id] = table;
      }
    } else if (marker === 0xc4) {
      for (let i = 0; i < seg.length;) {
        const head = seg[i], counts = seg.subarray(i + 1, i + 17), n = counts.reduce((a, b) => a + b, 0);
        (head >> 4 ? ac : dc)[head & 15] = huffman(counts, seg.subarray(i + 17, i + 17 + n));
        i += 17 + n;
      }
    } else if (marker === 0xdd) restart = seg.readUInt16BE(0);
    else if (marker === 0xc0 || marker === 0xc1) {
      if (seg[0] !== 8 || (seg[5] !== 1 && seg[5] !== 3)) fail('지원하지 않는 색 형식');
      frame = { h: seg.readUInt16BE(1), w: seg.readUInt16BE(3), parts: Array.from({ length: seg[5] }, (_, i) => ({ id: seg[6 + i * 3], sx: seg[7 + i * 3] >> 4, sy: seg[7 + i * 3] & 15, q: seg[8 + i * 3], pred: 0 })) };
    } else if (marker >= 0xc2 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc) fail('점진 방식 등 지원하지 않는 압축');
    else if (marker === 0xda) {
      if (!frame || seg[0] !== frame.parts.length) fail('지원하지 않는 구성');
      for (let i = 0; i < seg[0]; i++) {
        const part = frame.parts.find(p => p.id === seg[1 + i * 2]);
        part.dc = dc[seg[2 + i * 2] >> 4]; part.ac = ac[seg[2 + i * 2] & 15];
      }
      break;
    }
  }

  // ── 비트 읽기 ──
  let bits = 0, left = 0;
  const bit = () => {
    if (!left) {
      bits = buf[off++] ?? 0; left = 8;
      if (bits === 0xff) { if (buf[off] === 0) off++; else { off--; bits = 0; } } // 표시(마커)를 만나면 0으로 채운다
    }
    return (bits >> --left) & 1;
  };
  const symbol = t => {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      code = (code << 1) | bit();
      const k = code - t.first[len];
      if (k >= 0 && k < t.counts[len - 1]) return t.values[t.index[len] + k];
    }
    return fail('깨진 자료');
  };
  const signed = n => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(); return n && v < 1 << (n - 1) ? v - (1 << n) + 1 : v; };

  // ── 8×8 칸 하나 ──
  const coef = new Float64Array(64), half = new Float64Array(64);
  function block(part, bx, by) {
    const q = quant[part.q];
    coef.fill(0);
    part.pred += signed(symbol(part.dc));
    coef[0] = part.pred * q[0];
    for (let k = 1; k < 64; k++) {
      const s = symbol(part.ac), run = s >> 4, size = s & 15;
      if (!size) { if (run < 15) break; k += 15; continue; }
      k += run;
      if (k > 63) break;
      const z = ZIGZAG[k];
      coef[z] = signed(size) * q[z];
    }
    for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) { let t = 0; for (let u = 0; u < 8; u++) { const c = coef[v * 8 + u]; if (c) t += c * COS[x][u]; } half[v * 8 + x] = t; }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      let t = 128;
      for (let v = 0; v < 8; v++) t += half[v * 8 + x] * COS[y][v];
      part.data[(by * 8 + y) * part.stride + bx * 8 + x] = t; // Uint8ClampedArray 가 0~255 로 반올림한다
    }
  }

  const { w, h, parts } = frame;
  const mx = Math.max(...parts.map(p => p.sx)), my = Math.max(...parts.map(p => p.sy));
  const cols = Math.ceil(w / (8 * mx)), rows = Math.ceil(h / (8 * my));
  for (const p of parts) { p.stride = cols * p.sx * 8; p.data = new Uint8ClampedArray(p.stride * rows * p.sy * 8); }
  for (let n = 0; n < cols * rows; n++) {
    if (restart && n && n % restart === 0) {
      left = 0;
      while (off < buf.length && !(buf[off] === 0xff && buf[off + 1] >= 0xd0 && buf[off + 1] <= 0xd7)) off++;
      off += 2;
      for (const p of parts) p.pred = 0;
    }
    const cx = n % cols, cy = Math.floor(n / cols);
    for (const p of parts) for (let y = 0; y < p.sy; y++) for (let x = 0; x < p.sx; x++) block(p, cx * p.sx + x, cy * p.sy + y);
  }

  // ── 색 바꾸기(YCbCr → RGB) ──
  const rgba = new Uint8ClampedArray(w * h * 4);
  const at = (p, x, y) => p.data[Math.floor(y * p.sy / my) * p.stride + Math.floor(x * p.sx / mx)];
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const l = at(parts[0], x, y);
    const cb = parts[1] ? at(parts[1], x, y) - 128 : 0, cr = parts[2] ? at(parts[2], x, y) - 128 : 0;
    rgba[o] = l + 1.402 * cr; rgba[o + 1] = l - 0.344136 * cb - 0.714136 * cr; rgba[o + 2] = l + 1.772 * cb; rgba[o + 3] = 255;
  }
  return { w, h, data: Buffer.from(rgba.buffer) };
}

module.exports = { decodeJpg };
