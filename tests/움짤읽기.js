// 움짤읽기.js — 테스트가 만든 GIF 를 장면마다 RGB 로 되읽는다(규격대로 읽어, 만든 쪽의 실수를 잡는다).
// readGif(buf) → { w, h, loops(반복 표시가 있는지), frames: [{ rgb, ms, x, y, w, h, table }] }
// 장면이 수백 장인 그림은 readGif(buf, each) 로 읽는다: 장면마다 each({ rgb, ms, … }, 번호) 를 부르고 rgb 를 쌓아 두지 않는다(rgb 는 그때만 쓸 수 있다).
function readGif(buf, each) {
  if (buf.toString('latin1', 0, 6) !== 'GIF89a') throw new Error('GIF 가 아님');
  const w = buf.readUInt16LE(6), h = buf.readUInt16LE(8), screen = Buffer.alloc(w * h * 3), frames = [];
  let off = 13, globalTable = null, loops = false, ctl = { ms: 0, clear: -1, dispose: 0 };
  const colorTable = flags => { if (!(flags & 0x80)) return null; const size = 3 * (2 << (flags & 7)), t = buf.subarray(off, off + size); off += size; return t; };
  globalTable = colorTable(buf[10]);
  for (;;) {
    const kind = buf[off++];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = buf[off++];
      if (label === 0xf9) ctl = { dispose: buf[off + 1] >> 2 & 7, clear: buf[off + 1] & 1 ? buf[off + 4] : -1, ms: buf.readUInt16LE(off + 2) * 10 };
      if (label === 0xff && buf.toString('latin1', off + 1, off + 9) === 'NETSCAPE') loops = true;
      while (buf[off]) off += buf[off] + 1;
      off++;
    } else if (kind === 0x2c) {
      const [x, y, fw, fh] = [0, 2, 4, 6].map(k => buf.readUInt16LE(off + k)), flags = buf[off + 8];
      off += 9;
      if (x + fw > w || y + fh > h) throw new Error('장면이 그림 밖으로 나감');
      const table = colorTable(flags) ?? globalTable, min = buf[off++], parts = [];
      while (buf[off]) { parts.push(buf.subarray(off + 1, off + 1 + buf[off])); off += buf[off] + 1; }
      off++;
      const ink = unpack(Buffer.concat(parts), min, fw * fh);
      for (let i = 0; i < ink.length; i++) if (ink[i] !== ctl.clear) table.copy(screen, ((y + Math.floor(i / fw)) * w + x + i % fw) * 3, ink[i] * 3, ink[i] * 3 + 3);
      if (ctl.dispose !== 1) throw new Error('앞 장면을 남겨 두지 않음');
      const frame = { ms: ctl.ms, x, y, w: fw, h: fh, table };
      if (each) each({ ...frame, rgb: screen }, frames.length); else frame.rgb = Buffer.from(screen);
      frames.push(frame);
    } else throw new Error(`모르는 조각 ${kind} (${off - 1})`);
  }
  if (off !== buf.length) throw new Error('끝 뒤에 남은 자료가 있음');
  return { w, h, loops, frames };
}
function unpack(data, min, n) {
  const clear = 1 << min, out = [];
  let dict, size, prev, pos = 0, acc = 0, bits = 0;
  const reset = () => { dict = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : null)); size = min + 1; prev = null; };
  reset();
  for (;;) {
    while (bits < size) { if (pos >= data.length) throw new Error('자료가 모자람'); acc |= data[pos++] << bits; bits += 8; }
    const code = acc & (1 << size) - 1;
    acc >>>= size; bits -= size;
    if (code === clear) { reset(); continue; }
    if (code === clear + 1) break;
    let item = dict[code];
    if (!item) { if (code !== dict.length || !prev) throw new Error(`깨진 부호 ${code}`); item = [...prev, prev[0]]; }
    for (const v of item) out.push(v);
    if (prev && dict.length < 4096) { dict.push([...prev, item[0]]); if (dict.length === 1 << size && size < 12) size++; }
    prev = item;
  }
  if (out.length !== n) throw new Error(`칸 수가 다름(${out.length} ≠ ${n})`);
  return out;
}

module.exports = { readGif };
