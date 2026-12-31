// GIF 만들기 테스트: node tests/움짤테스트.js
const assert = require('assert');
const path = require('path');
const { createGif, record, pickColors } = require(path.join(__dirname, '..', 'handlers', '공통', '움짤.js'));
const { readGif } = require('./움짤읽기.js');

let seed = 5;
const rand = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
const scene = (w, h, paint) => { const b = Buffer.alloc(w * h * 3); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b.set(paint(x, y), (y * w + x) * 3); return b; };
const far = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };

// 색이 적으면 한 칸도 틀리지 않는다. 사전이 여러 번 가득 차는 크기(잡음)와 한 색으로만 된 장면, 바뀐 곳이 조금뿐인 장면
{
  const inks = Array.from({ length: 200 }, (_, i) => [i % 8 * 32, (i >> 3) * 10, 255 - i]), W = 160, H = 120;
  const noise = scene(W, H, () => inks[rand(200)]), flat = scene(W, H, () => inks[3]), dot = Buffer.from(flat);
  dot.set(inks[90], (50 * W + 70) * 3); dot.set(inks[91], (52 * W + 75) * 3);
  const g = createGif(W, H);
  g.palette([noise, flat]);
  for (const [s, ms] of [[noise, 40], [flat, 50], [dot, 60], [dot, 70], [noise, 40]]) g.add(s, ms);
  const { w, h, loops, frames } = readGif(g.done());
  assert.deepStrictEqual([w, h, loops, frames.length], [W, H, false, 4], '한 번만 재생하고, 똑같은 장면은 앞 장면을 늘린다');
  [noise, flat, dot, noise].forEach((s, i) => assert.ok(far(frames[i].rgb, s) <= 4, `장면 ${i}`));
  assert.deepStrictEqual(frames.map(f => f.ms), [40, 50, 130, 60000], '마지막 장면은 오래 붙잡는다');
  assert.deepStrictEqual([frames[2].x, frames[2].y, frames[2].w, frames[2].h], [70, 50, 6, 3], '바뀐 곳만 담는다');
}
// 사진처럼 색이 많은 장면: 색을 골라 가까운 색으로 바꾸고, 중간에 색을 새로 골라도 이어진다. 갈음(lossy)하면 작아지되 크게 어긋나지 않는다
{
  const W = 200, H = 100, photo = k => scene(W, H, (x, y) => [(x + k) % 256, (y * 2 + rand(6)) % 256, (x * y / 90 + k) % 256]), dark = scene(W, H, (x, y) => [x / 8, y / 6, 20]);
  const make = lossy => { seed = 9; const g = createGif(W, H, { lossy }); g.palette([photo(0), photo(60)]); for (let k = 0; k <= 60; k += 20) g.add(photo(k), 40); g.palette([dark]); g.add(dark, 40); return g.done(500); };
  const plain = make(0), rough = make(2500), a = readGif(plain).frames, b = readGif(rough).frames;
  assert.strictEqual(a.length, 5);
  assert.ok(far(a[4].rgb, dark) <= 8 && far(b[4].rgb, dark) <= 30, '새로 고른 색으로 마지막 장면이 정확하다');
  assert.ok(rough.length < plain.length * 0.85, `갈음하면 작아진다(${plain.length} → ${rough.length})`);
  let sum = 0; for (let i = 0; i < a[1].rgb.length; i++) sum += Math.abs(a[1].rgb[i] - b[1].rgb[i]);
  assert.ok(sum / a[1].rgb.length < 12, '갈음해도 평균 차이가 작다');
}
// 세로 구역마다 색을 따로 쓰는 그림: 첫 장면은 통째로 나오고, 한 장면은 바뀐 구역만큼 나뉘어 담기되 전체 길이는 그대로다
{
  const W = 120, H = 40, cuts = [40, 80], tone = k => scene(W, H, (x, y) => (x < 40 ? [6 * x, 4 * y, k] : x < 80 ? [k, 6 * (x - 40), 4 * y] : [4 * y, k, 6 * (x - 80)]));
  const first = tone(0), all = tone(60), mid = Buffer.from(all), same = mid;
  for (let y = 10; y < 20; y++) for (let x = 50; x < 60; x++) mid.set([250, 250, 250], (y * W + x) * 3);
  const wide = Buffer.from(mid);
  for (const x of [5, 100]) for (let y = 0; y < H; y++) wide.set([0, 255, 0], (y * W + x) * 3);
  const make = zones => { const g = createGif(W, H, { cuts: zones }); g.palette([first, all, mid, wide]); for (const [s, ms] of [[first, 100], [all, 100], [mid, 100], [same, 100], [wide, 100], [first, 100]]) g.add(s, ms); return readGif(g.done()).frames; };
  const frames = make(cuts), box = f => [f.x, f.y, f.w, f.h], total = frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
  assert.deepStrictEqual(box(frames[0]), [0, 0, W, H], '첫 장면만 보이는 사람도 그림 전체를 본다');
  assert.ok(far(frames[3].rgb, first) <= 20, '첫 장면은 구역마다 고른 색으로 곧바로 또렷해진다');
  assert.ok(frames.every(f => f.ms >= 20), '간격이 20ms 보다 짧으면 브라우저가 느리게 재생한다');
  assert.ok(frames.slice(1).every(f => cuts.every(c => f.x >= c || f.x + f.w <= c)), '그 뒤로는 구역을 넘나드는 장면이 없다');
  const dot = frames.findIndex(f => f.w === 10 && f.h === 10);
  assert.deepStrictEqual([box(frames[dot]), frames[dot].ms], [[50, 10, 10, 10], 200], '한 구역만 바뀌면 한 번만 담고, 그대로인 장면은 앞 장면을 늘린다');
  assert.ok(far(frames[dot].rgb, mid) <= 20 && far(frames[dot + 2].rgb, wide) <= 20 && far(frames.at(-1).rgb, first) <= 20, '나눠 담아도 장면이 맞게 이어진다');
  assert.ok(Math.abs(total - (500 + 40)) <= 20, `나눠 담느라 길어지지 않는다(${total}ms)`);
  const spread = zones => { let sum = 0; const last = make(zones).at(-1).rgb; for (let i = 0; i < last.length; i++) sum += Math.abs(last[i] - first[i]); return sum / last.length; };
  assert.ok(spread(cuts) < spread([]) * 0.75, `구역을 나누면 더 선명하다(차이 ${spread([]).toFixed(1)} → ${spread(cuts).toFixed(1)})`);
}
// 토막 내 그리기: 토막을 이어 붙이면 온전한 GIF 한 장이고, 한 번에 그린 것과 장면·시간이 같다
for (const cuts of [[], [30, 70]]) {
  const W = 100, H = 50, early = k => scene(W, H, (x, y) => [x >> 4 << 5, y >> 4 << 6, k * 20]), late = k => scene(W, H, (x, y) => [k * 13, 200 - (x >> 4 << 5), y >> 4 << 6]);
  const shots = Array.from({ length: 20 }, (_, i) => [i === 7 ? 190 : 100, () => (i < 12 ? early(i) : late(i))]), looks = [[0, () => Array.from({ length: 12 }, (_, i) => early(i))], [12, () => Array.from({ length: 8 }, (_, i) => late(12 + i))]];
  const make = part => record(W, H, { cuts, part }, shots, looks), whole = readGif(make()).frames, time = frames => frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
  for (const n of [2, 3, 7]) {
    const { frames, w, h } = readGif(Buffer.concat(Array.from({ length: n }, (_, k) => make([k, n]))));
    assert.deepStrictEqual([w, h, time(frames), frames.at(-1).ms], [W, H, time(whole), whole.at(-1).ms], `${n}토막: 크기와 길이가 같다`);
    let t = 0; const at = ms => { let s = 0; return whole.find(f => (s += f.ms) > ms) ?? whole.at(-1); };
    for (const f of frames) { t += f.ms; if (f.ms > 40) assert.ok(far(f.rgb, at(t - 1).rgb) <= 40, `${n}토막: ${t}ms 의 장면이 같다`); }
    assert.ok(far(frames.at(-1).rgb, late(19)) <= 12, `${n}토막: 마지막 장면이 같다`);
  }
}
// 구역을 나누는 그림에서도 화면 전체가 움직이는 동안은 통째로 담아, 구역마다 어긋난 장면이 보이지 않는다
{
  const W = 90, H = 40, cuts = [30, 60], move = k => scene(W, H, (x, y) => [((x + k * 7) >> 3 << 4) & 255, y * 6, 90]), calm = scene(W, H, (x, y) => [x * 2, 40, y * 5]), shots = [0, 1, 2, 3, 4, 5].map(k => [40, () => move(k)]).concat([[200, () => calm], [40, () => calm]]), looks = [[0, () => [move(0), move(3), move(5)], true], [6, () => [calm]]];
  for (const n of [1, 2, 3]) {
    const { frames } = readGif(Buffer.concat(Array.from({ length: n }, (_, k) => record(W, H, { cuts, part: [k, n] }, shots, looks))));
    assert.deepStrictEqual(frames.slice(0, 6).map(f => [f.ms, f.w > 60]), Array(6).fill([40, true]), `${n}토막: 움직이는 동안은 한 장면이 한 번에 바뀐다`);
    for (let k = 0; k < 6; k++) assert.ok(far(frames[k].rgb, move(k)) <= 24, `${n}토막: ${k}번째 장면이 맞다`);
    assert.ok(frames.length === 9 && far(frames.at(-1).rgb, calm) <= 12, `${n}토막: 그 뒤로는 구역마다 색을 따로 쓴다`);
  }
}
assert.ok(pickColors([scene(64, 64, (x, y) => [x * 4, y * 4, 0])]).length === 255 && pickColors([scene(4, 4, () => [1, 2, 3])]).length === 1);
console.log('움짤 테스트 통과');
