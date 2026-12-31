// 움짤.js — 순수 JS 로 움직이는 그림(GIF)을 만든다. 맵 추첨·룰렛·레이드 연출을 메시지를 여러 번 고치는 대신 그림 한 장으로 보여 줄 때 쓴다.
// 한 번만 재생하고 마지막 장면에서 멈춘다: 반복 표시를 넣지 않고, 되풀이하는 앱에서도 멈춰 보이게 마지막 장면을 오래 붙잡아 둔다.
//
// 쓰는 법: const g = createGif(w, h); g.palette([대표 장면들]); g.add(장면, ms)...; g.done()   (장면은 그림판의 RGB 버퍼)
// 사진이 큰 그림은 cuts 로 세로 구역을 나누면 구역마다 색 255개를 따로 써서 훨씬 선명하다. 한 장면에서 구역 둘이 바뀌면 20ms 간격으로 두 번에 나눠 담긴다.
// 자동 재생을 끈 사람에게는 첫 장면만 보이므로, 구역을 나눠도 첫 장면은 통째로 한 번 담고 시작한다.
// 여러 일꾼이 한 장을 토막 내 그릴 때는 record 를 쓴다. 토막마다 첫 장면을 통째로 담으므로 그대로 이어 붙이면 한 장이 된다.
// 크기 줄이기: 앞 장면과 같은 칸은 투명으로 비워 두고, lossy 만큼 비슷한 색은 같은 색으로 갈음해 더 길게 묶는다(빠르게 움직이는 장면에서는 티가 나지 않는다).
const COLORS = 255, CLEAR_INK = 255; // 256칸 가운데 하나는 "앞 장면 그대로"
const HOLD_MS = 60_000;
const bin = (r, g, b) => (r >> 3) << 11 | (g >> 2) << 5 | b >> 3;   // 색을 셀 때의 칸
const fine = (r, g, b) => (r >> 2) << 12 | (g >> 2) << 6 | b >> 2;  // 가까운 색을 적어 둘 때의 칸
const WEIGHT = [3, 5, 2]; // 눈이 민감한 정도(빨강, 초록, 파랑)

// 장면들에 나오는 색을 고르게 대표하는 색을 n 개까지 고른다 → [[r, g, b], ...]
function pickColors(samples, n = COLORS) {
  const count = new Float64Array(65536), sum = [0, 1, 2].map(() => new Float64Array(65536));
  for (const s of samples) for (let i = 0; i + 2 < s.length; i += 3) {
    const k = bin(s[i], s[i + 1], s[i + 2]);
    count[k]++; sum[0][k] += s[i]; sum[1][k] += s[i + 1]; sum[2][k] += s[i + 2];
  }
  const used = [];
  for (let k = 0; k < 65536; k++) if (count[k]) used.push(k);
  const m = used.length, at = sum.map(s => Float64Array.from(used, k => s[k] / count[k]));
  const weight = Float64Array.from(used, k => count[k] ** 0.6); // 넓은 바탕이 색을 다 가져가지 않게 누른다
  const order = Int32Array.from({ length: m }, (_, i) => i);

  // 가장 넓게 퍼진 무리를 평균에서 둘로 가르기를 되풀이한다
  const measure = (from, to) => {
    let w = 0;
    const mean = [0, 0, 0], spread = [0, 0, 0];
    for (let i = from; i < to; i++) { const k = order[i]; w += weight[k]; for (let c = 0; c < 3; c++) mean[c] += at[c][k] * weight[k]; }
    for (let c = 0; c < 3; c++) mean[c] /= w;
    for (let i = from; i < to; i++) { const k = order[i]; for (let c = 0; c < 3; c++) spread[c] += (at[c][k] - mean[c]) ** 2 * weight[k] * WEIGHT[c]; }
    const axis = spread.indexOf(Math.max(...spread));
    return { from, to, mean, axis, spread: spread[0] + spread[1] + spread[2] };
  };
  const groups = m ? [measure(0, m)] : [];
  while (groups.length && groups.length < n) {
    const g = groups.reduce((a, b) => (b.spread > a.spread ? b : a));
    if (g.spread < 1e-6) break;
    const v = at[g.axis], mid = g.mean[g.axis];
    let i = g.from, j = g.to - 1;
    for (;;) {
      while (i <= j && v[order[i]] <= mid) i++;
      while (i <= j && v[order[j]] > mid) j--;
      if (i >= j) break;
      const t = order[i]; order[i] = order[j]; order[j] = t;
    }
    if (i === g.from || i === g.to) { g.spread = 0; continue; }
    groups[groups.indexOf(g)] = measure(g.from, i);
    groups.push(measure(i, g.to));
  }
  let colors = groups.map(g => g.mean);
  for (let round = 0; round < 3; round++) { // 가까운 색끼리 다시 모아 대표 색을 다듬는다
    const near = finder(colors), acc = colors.map(() => [0, 0, 0, 0]);
    for (let k = 0; k < m; k++) { const a = acc[near(at[0][k], at[1][k], at[2][k])], w = weight[k]; a[0] += at[0][k] * w; a[1] += at[1][k] * w; a[2] += at[2][k] * w; a[3] += w; }
    colors = colors.map((c, i) => (acc[i][3] ? [acc[i][0] / acc[i][3], acc[i][1] / acc[i][3], acc[i][2] / acc[i][3]] : c));
  }
  return colors.map(c => c.map(v => Math.max(0, Math.min(255, Math.round(v)))));
}
// 가장 가까운 색의 번호를 찾는 함수
function finder(colors) {
  const n = colors.length, [R, G, B] = [0, 1, 2].map(c => Float64Array.from(colors, v => v[c]));
  return (r, g, b) => {
    let best = 0, low = Infinity;
    for (let i = 0; i < n; i++) {
      const dr = R[i] - r, dg = G[i] - g, db = B[i] - b, d = dr * dr * WEIGHT[0] + dg * dg * WEIGHT[1] + db * db * WEIGHT[2];
      if (d < low) { low = d; best = i; }
    }
    return best;
  };
}

// 늘어나는 바이트 통
function bytes(size = 1 << 16) {
  let buf = Buffer.alloc(size), n = 0;
  const room = k => { if (n + k > buf.length) { const next = Buffer.alloc(Math.max(buf.length * 2, n + k)); buf.copy(next, 0, 0, n); buf = next; } };
  return {
    byte(v) { room(1); buf[n++] = v; },
    word(v) { room(2); buf.writeUInt16LE(v, n); n += 2; },
    put(src) { room(src.length); buf.set(src, n); n += src.length; },
    at: () => n,
    patch: (pos, v) => buf.writeUInt16LE(v, pos),
    out: () => Buffer.from(buf.subarray(0, n)),
  };
}

// LZW 로 묶기에 쓰는 사전. 칸마다 "몇 번째 판의 것인지"를 같이 적어, 비울 때 지우지 않고 판 번호만 올린다.
const dict = { table: new Int32Array(4096 * 256), head: new Int32Array(4096), next: new Int32Array(4096), ink: new Uint8Array(4096), round: 0 };
function lzw(out, ink, n, dist, limit) {
  const { table, head, next, ink: tail } = dict;
  let code, size, acc = 0, bits = 0;
  const block = Buffer.alloc(255);
  let fill = 0;
  const flush = () => { out.byte(fill); out.put(block.subarray(0, fill)); fill = 0; };
  const emit = v => {
    acc |= v << bits; bits += size;
    while (bits >= 8) { block[fill++] = acc & 255; if (fill === 255) flush(); acc >>>= 8; bits -= 8; }
  };
  const reset = () => { if (++dict.round >= 1 << 19) { table.fill(0); dict.round = 1; } head.fill(0); code = 258; size = 9; };
  out.byte(8);
  size = 9; emit(256); reset();
  let cur = ink[0];
  for (let i = 1; i < n; i++) {
    const c = ink[i], hit = table[cur << 8 | c];
    if (hit >>> 12 === dict.round) { cur = hit & 4095; continue; }
    if (limit && c !== CLEAR_INK) { // 똑같은 색은 없어도 거의 같은 색으로 이어진 것이 사전에 있으면 그것으로 갈음한다
      let best = 0, low = limit;
      for (let k = head[cur]; k; k = next[k]) { const d = dist[tail[k] << 8 | c]; if (d < low) { low = d; best = k; } }
      if (best) { ink[i] = tail[best]; cur = best; continue; }
    }
    emit(cur);
    if (code === 4096) { emit(256); reset(); } else {
      if (code >= 1 << size) size++;
      table[cur << 8 | c] = dict.round << 12 | code;
      tail[code] = c; next[code] = head[cur]; head[cur] = code++;
    }
    cur = c;
  }
  emit(cur);
  if (code >= 1 << size && size < 12) size++;
  emit(257);
  if (bits) { block[fill++] = acc & 255; if (fill === 255) flush(); }
  if (fill) flush();
  out.byte(0);
}

const GAP = 2; // 한 장면을 구역마다 나눠 담을 때의 간격(1/100초). 더 짧으면 브라우저가 0.1초로 늘려 버린다

// head · tail: 그림의 첫머리와 끝을 담을지(토막 낸 그림의 가운데 토막은 둘 다 없다)
function createGif(w, h, { lossy = 0, cuts = [], head = true, tail = true } = {}) {
  const out = bytes(), shown = new Uint8Array(w * h), ink = new Uint8Array(w * h);
  const zoneOf = (from, to, local) => ({ from, to, table: null, look: null, near: null, dist: null, local, fresh: true });
  const split = [0, ...cuts].map((from, i) => zoneOf(from, cuts[i] ?? w, cuts.length > 0 || !head));
  let zones = split;
  let started = !head, delayAt = 0, last = 0, owed = 0;

  // 이 뒤의 장면이 쓸 색을 정한다. 장면 분위기가 크게 바뀔 때(번쩍임 등) 다시 부르면 그때부터 새 색을 쓴다.
  // whole 이면 구역을 나누지 않고 통째로 담는다: 화면 전체가 한꺼번에 움직이는 장면이 구역마다 어긋나 보이지 않는다
  function palette(samples, whole = false) {
    zones = whole && cuts.length ? [zoneOf(0, w, false)] : split;
    for (const z of zones) {
      ink255(z, zones.length > 1 ? samples.map(s => column(s, z)) : samples);
      if (started) z.local = true;
      z.fresh = true;
    }
  }
  function ink255(z, samples) {
    const colors = pickColors(samples);
    z.table = Buffer.alloc(768);
    colors.forEach((c, i) => z.table.set(c, i * 3));
    z.look = new Int16Array(1 << 18).fill(-1);
    z.near = finder(colors);
    z.dist = new Float32Array(65536).fill(Infinity);
    colors.forEach((a, i) => {
      const dark = 1 + 4 * Math.max(0, 1 - (a[0] * 0.3 + a[1] * 0.59 + a[2] * 0.11) / 90); // 어두운 바탕에서는 조금만 달라도 잡티로 보여 엄하게 잰다
      colors.forEach((b, j) => { z.dist[j << 8 | i] = dark * ((a[0] - b[0]) ** 2 * WEIGHT[0] + (a[1] - b[1]) ** 2 * WEIGHT[1] + (a[2] - b[2]) ** 2 * WEIGHT[2]); });
    });
  }
  function column(rgb, { from, to }) {
    const bw = to - from, part = Buffer.allocUnsafe(bw * h * 3);
    for (let y = 0; y < h; y++) rgb.copy(part, y * bw * 3, (y * w + from) * 3, (y * w + to) * 3);
    return part;
  }

  // 구역에서 앞 장면과 달라진 칸을 ink 에 적고, 그 칸들을 둘러싼 네모를 돌려준다(없으면 null)
  function changed(rgb, { from, to, look, near, dist, fresh }) {
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = from, i = y * w + from, o = i * 3; x < to; x++, i++, o += 3) {
      const k = fine(rgb[o], rgb[o + 1], rgb[o + 2]);
      let c = look[k];
      if (c < 0) c = look[k] = near(rgb[o], rgb[o + 1], rgb[o + 2]);
      if (!fresh && (shown[i] === c || dist[shown[i] << 8 | c] < lossy / 4)) { ink[i] = CLEAR_INK; continue; }
      ink[i] = c;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y;
    }
    return x1 < 0 ? null : { x0, y0, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
  }
  function put(z, { x0, y0, bw, bh }, delay) {
    const part = new Uint8Array(bw * bh);
    for (let y = 0; y < bh; y++) part.set(ink.subarray((y0 + y) * w + x0, (y0 + y) * w + x0 + bw), y * bw);
    out.put([0x21, 0xf9, 4, 0x05]); delayAt = out.at(); out.word(delay); out.byte(CLEAR_INK); out.byte(0);
    out.byte(0x2c); out.word(x0); out.word(y0); out.word(bw); out.word(bh); out.byte(z.local ? 0x87 : 0);
    if (z.local) out.put(z.table);
    lzw(out, part, part.length, z.dist, lossy);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { const c = part[y * bw + x]; if (c !== CLEAR_INK) shown[(y0 + y) * w + x0 + x] = c; } // 갈음한 색까지 그대로 기억해 다음 장면과 견준다
    last = delay; z.fresh = false;
  }

  function add(rgb, ms) {
    if (!zones[0].table) palette([rgb]);
    if (!started) {
      started = true;
      const whole = zones.length > 1 ? zoneOf(0, w, false) : zones[0];
      if (zones.length > 1) ink255(whole, [rgb]);
      out.put(Buffer.from('GIF89a', 'latin1')); out.word(w); out.word(h); out.byte(0xf7); out.byte(0); out.byte(0); out.put(whole.table);
      if (zones.length > 1) { put(whole, changed(rgb, whole), GAP); owed = GAP; }
    }
    const moved = zones.map(z => [z, changed(rgb, z)]).filter(([, box]) => box), want = Math.max(GAP, Math.round(ms / 10));
    if (!moved.length) { last += want; out.patch(delayAt, Math.min(65535, last)); return; } // 바뀐 것이 없으면 앞 장면을 더 오래 보여 준다
    const rest = Math.max(GAP, want - owed - GAP * (moved.length - 1)); // 나눠 담느라 늦어진 만큼은 다음 장면에서 줄인다
    owed += rest + GAP * (moved.length - 1) - want;
    moved.forEach(([z, box], i) => put(z, box, i === moved.length - 1 ? rest : GAP));
  }

  function done(hold = HOLD_MS) {
    if (!tail) return out.out();
    out.patch(delayAt, Math.min(65535, Math.max(last, Math.round(hold / 10))));
    out.byte(0x3b);
    return out.out();
  }
  return { palette, add, done };
}

/**
 * 장면 목록을 그림 한 장으로 담는다. part [k, n] 을 주면 n 토막 가운데 k 번째만 담고, 0 번부터 이어 붙이면 온전한 GIF 가 된다.
 * @param {Array<[number, () => Buffer]>} shots   [보여 주는 시간(ms), 장면을 그리는 함수]. 어느 장면부터 그려도 같은 그림이 나와야 한다
 * @param {Array<[number, () => Buffer[], boolean?]>} looks [이 번호의 장면부터, 색을 고를 대표 장면들, 구역을 나누지 않을지]. 첫 번째는 0 번부터
 */
function record(w, h, { part: [k, n] = [0, 1], ...options }, shots, looks) {
  const cut = i => Math.round(shots.length * i / n), from = cut(k), to = cut(k + 1), gif = createGif(w, h, { ...options, head: k === 0, tail: k === n - 1 });
  const [, first, whole] = looks.findLast(([at]) => at <= from);
  gif.palette(first(), whole);
  for (let i = from; i < to; i++) {
    const look = i > from && looks.find(([at]) => at === i);
    if (look) gif.palette(look[1](), look[2]);
    gif.add(shots[i][1](), shots[i][0]);
  }
  return gif.done();
}

module.exports = { createGif, record, pickColors };
