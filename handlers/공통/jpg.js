// jpg.js — 순수 JS JPG 읽기(네이티브·외부 라이브러리 없음). 롤 챔피언 그림과 맵 결과 그림이 JPG 라서 쓴다.
// 읽는 것: 8비트 허프만 방식(기본·점진) 흑백·컬러, 색 정보를 줄인 것(4:2:0 등)과 재시작 표시 포함.
// 읽지 않는 것: 산술 부호화·무손실·CMYK → 오류를 던진다(호출부는 그림 없이 표시).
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
  let frame = null, restart = 0, off = 2, scans = 0;

  // ── 비트 읽기 ──
  let bits = 0, left = 0;
  const bit = () => {
    if (!left) {
      bits = buf[off++] ?? 0; left = 8;
      if (bits === 0xff) { if (buf[off] === 0) off++; else { off--; bits = 0; } } // 표시(마커)를 만나면 0으로 채운다
    }
    return (bits >> --left) & 1;
  };
  const take = n => { let v = 0; for (let i = 0; i < n; i++) v = (v << 1) | bit(); return v; };
  const signed = n => { const v = take(n); return n && v < 1 << (n - 1) ? v - (1 << n) + 1 : v; };
  const symbol = t => {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      code = (code << 1) | bit();
      const k = code - t.first[len];
      if (k >= 0 && k < t.counts[len - 1]) return t.values[t.index[len] + k];
    }
    return fail('깨진 자료');
  };

  // ── 훑기(scan) 하나 ── 기본 방식은 한 번에 다 오고, 점진 방식은 여러 번에 나눠 와서 계수(coef)에 쌓인다
  function scan(seg) {
    const parts = Array.from({ length: seg[0] }, (_, i) => {
      const part = frame?.parts.find(p => p.id === seg[1 + i * 2]);
      if (!part) fail('지원하지 않는 구성');
      part.dc = dc[seg[2 + i * 2] >> 4]; part.ac = ac[seg[2 + i * 2] & 15];
      return part;
    });
    const at = 1 + seg[0] * 2, from = seg[at], to = frame.progressive ? seg[at + 1] : 63, again = frame.progressive && seg[at + 2] >> 4, low = frame.progressive ? seg[at + 2] & 15 : 0, one = 1 << low;
    let skip = 0; // 앞으로 남은 "새 값 없음" 칸 수
    const refine = (c, z) => { if (bit() && !(c[z] & one)) c[z] += c[z] >= 0 ? one : -one; }; // 이미 있는 값에 아랫자리 한 자리를 더한다
    function block(part, bx, by) {
      const c = part.coef.subarray((by * part.cols + bx) * 64, (by * part.cols + bx + 1) * 64);
      let k = from;
      if (!k) {
        if (again) { if (bit()) c[0] |= one; } else { part.pred += signed(symbol(part.dc)); c[0] = part.pred << low; }
        if (frame.progressive) return;
        k = 1;
      }
      if (!again) {
        if (skip) { skip--; return; }
        for (; k <= to; k++) {
          const s = symbol(part.ac), run = s >> 4, size = s & 15;
          if (!size) { if (run < 15) { skip = (1 << run) - 1 + take(run); break; } k += 15; continue; }
          k += run;
          if (k > 63) break;
          c[ZIGZAG[k]] = signed(size) << low;
        }
        return;
      }
      if (!skip) for (; k <= to; k++) {
        const s = symbol(part.ac);
        let run = s >> 4, value = 0;
        if (s & 15) value = bit() ? one : -one;
        else if (run < 15) { skip = (1 << run) + take(run); break; }
        for (; k <= to; k++) { const z = ZIGZAG[k]; if (c[z]) refine(c, z); else if (--run < 0) break; }
        if (value && k <= to) c[ZIGZAG[k]] = value;
      }
      if (skip) { for (; k <= to; k++) if (c[ZIGZAG[k]]) refine(c, ZIGZAG[k]); skip--; }
    }

    const solo = parts.length === 1 ? parts[0] : null; // 색 하나만 오면 그림 크기에 딱 맞는 칸만 온다
    const cols = solo ? Math.ceil(Math.ceil(frame.w * solo.sx / frame.mx) / 8) : frame.cols, rows = solo ? Math.ceil(Math.ceil(frame.h * solo.sy / frame.my) / 8) : frame.rows;
    left = 0;
    for (const p of parts) p.pred = 0;
    for (let n = 0; n < cols * rows; n++) {
      if (restart && n && n % restart === 0) {
        left = 0; skip = 0;
        while (off < buf.length && !(buf[off] === 0xff && buf[off + 1] >= 0xd0 && buf[off + 1] <= 0xd7)) off++;
        off += 2;
        for (const p of parts) p.pred = 0;
      }
      const cx = n % cols, cy = Math.floor(n / cols);
      if (solo) block(solo, cx, cy);
      else for (const p of parts) for (let y = 0; y < p.sy; y++) for (let x = 0; x < p.sx; x++) block(p, cx * p.sx + x, cy * p.sy + y);
    }
    left = 0; scans++;
  }

  for (;;) {
    while (off < buf.length && !(buf[off] === 0xff && buf[off + 1] !== 0 && buf[off + 1] !== 0xff)) off++;
    const marker = buf[off + 1];
    off += 2;
    if (marker === undefined || marker === 0xd9) break;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    if (off + 2 > buf.length) break;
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
    else if (marker >= 0xc0 && marker <= 0xc2) {
      if (seg[0] !== 8 || (seg[5] !== 1 && seg[5] !== 3)) fail('지원하지 않는 색 형식');
      const h = seg.readUInt16BE(1), w = seg.readUInt16BE(3), parts = Array.from({ length: seg[5] }, (_, i) => ({ id: seg[6 + i * 3], sx: seg[7 + i * 3] >> 4, sy: seg[7 + i * 3] & 15, q: seg[8 + i * 3], pred: 0 }));
      const mx = Math.max(...parts.map(p => p.sx)), my = Math.max(...parts.map(p => p.sy)), cols = Math.ceil(w / (8 * mx)), rows = Math.ceil(h / (8 * my));
      for (const p of parts) { p.cols = cols * p.sx; p.rows = rows * p.sy; p.coef = new Int16Array(p.cols * p.rows * 64); }
      frame = { w, h, parts, mx, my, cols, rows, progressive: marker === 0xc2 };
    } else if (marker >= 0xc3 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc) fail('지원하지 않는 압축');
    else if (marker === 0xda) { if (!frame) fail('지원하지 않는 구성'); scan(seg); }
  }
  if (!frame || !scans) fail('그림 자료가 없음');

  // ── 계수 → 밝기 ──
  const { w, h, parts, mx, my } = frame;
  const half = new Float64Array(64);
  for (const p of parts) {
    const q = quant[p.q] ?? fail('깨진 자료'), stride = p.cols * 8;
    p.stride = stride;
    p.data = new Uint8ClampedArray(stride * p.rows * 8);
    for (let by = 0; by < p.rows; by++) for (let bx = 0; bx < p.cols; bx++) {
      const at = (by * p.cols + bx) * 64, c = p.coef, o = by * 8 * stride + bx * 8;
      let last = 0;
      for (let v = 0; v < 8; v++) {
        const r = at + v * 8;
        let top = 7;
        while (top >= 0 && !c[r + top]) top--;
        if (top >= 0) last = v;
        for (let x = 0; x < 8; x++) { let t = 0; for (let u = 0; u <= top; u++) t += c[r + u] * q[v * 8 + u] * COS[x][u]; half[v * 8 + x] = t; }
      }
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        let t = 128;
        for (let v = 0; v <= last; v++) t += half[v * 8 + x] * COS[y][v];
        p.data[o + y * stride + x] = t; // Uint8ClampedArray 가 0~255 로 반올림한다
      }
    }
    p.coef = null;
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
