// 맵 뽑기 모듈 테스트: node tests/맵테스트.js (실패하면 오류로 끝난다)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const maps = require(path.join(__dirname, '..', 'handlers', '매치', '맵.js'));
const { MAP_POOLS, hasMapPool, pickMap, mapName, mapImageFile, mapResultFile, SPIN, SPIN_MS } = maps;
const { readGif } = require('./움짤읽기.js');

// 풀 크기·이름·이미지 파일
assert.strictEqual(MAP_POOLS.valorant.length, 13, '발로란트는 13개');
assert.strictEqual(MAP_POOLS.overwatch.length, 31, '오버워치는 31개');
for (const game of ['valorant', 'overwatch']) {
  const keys = MAP_POOLS[game].map(m => m.key);
  assert.strictEqual(new Set(keys).size, keys.length, `${game} key 중복`);
  for (const m of MAP_POOLS[game]) {
    assert.ok(m.key && m.name, `${game} 항목에 key·name 이 있어야 함`);
    assert.ok(fs.existsSync(mapImageFile(game, m.key)), `${game}/${m.key} 이미지 파일이 없음`);
  }
}
for (const bad of ['place-lacroix', 'arena-victoriae', 'gogadoro', 'wuxing-university', 'redwood-dam']) {
  assert.ok(!MAP_POOLS.overwatch.some(m => m.key === bad), `스타디움 맵 ${bad} 는 풀에 없어야 함`);
}

// 추첨
assert.strictEqual(hasMapPool('valorant'), true);
assert.strictEqual(hasMapPool('overwatch'), true);
assert.strictEqual(hasMapPool('lol'), false);
assert.strictEqual(pickMap('valorant', () => 0).key, MAP_POOLS.valorant[0].key);
assert.strictEqual(pickMap('valorant', () => 0.999999).key, MAP_POOLS.valorant.at(-1).key);
assert.strictEqual(pickMap('lol'), null);
for (const game of ['valorant', 'overwatch']) { // 균등: 난수를 구간 가운데로 주면 모든 맵이 정확히 한 번씩
  const n = MAP_POOLS[game].length;
  const got = Array.from({ length: n }, (_, i) => pickMap(game, () => (i + 0.5) / n).key);
  assert.deepStrictEqual(got, MAP_POOLS[game].map(m => m.key), `${game} 균등 추첨`);
}

// 이름
assert.strictEqual(mapName('overwatch', 'grimsvotn'), '감시 기지: 그림스뵈튼');
assert.strictEqual(mapName('overwatch', 'esperanca'), '이스페란사');
assert.strictEqual(mapName('overwatch', 'neon-junction'), '네온 교차로');
assert.strictEqual(mapName('overwatch', 'nope'), '');

// 연출에 흘려 보낼 카드 줄
for (const game of ['valorant', 'overwatch']) {
  MAP_POOLS[game].forEach((x, idx) => {
    for (let t = 0; t < 3; t++) {
      let sd = idx * 7 + t + 1;
      const rnd = () => ((sd = (sd * 1103515245 + 12345) % 2147483648) / 2147483648);
      const { strip, stop, shift } = maps.reelPlan(game, x.key, rnd);
      assert.strictEqual(strip[stop], x.key, '당첨 맵이 멈추는 자리에 있어야 함');
      assert.ok(strip.length > stop + 3 && Math.abs(shift) < 1, '멈춘 뒤에도 오른쪽 카드가 보이고, 멈추는 척은 카드 한 장 안쪽');
      for (let k = 1; k < strip.length; k++) assert.notStrictEqual(strip[k], strip[k - 1], '이웃 카드는 달라야 함');
      assert.ok(strip.every(k => MAP_POOLS[game].some(m => m.key === k)), '카드 key 가 풀 안에 있어야 함');
      assert.ok(strip.filter(k => k === x.key).length === 1, '당첨 맵은 줄에 한 번만');
    }
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'assets', '맵', '카드', game, `${x.key}.png`)), `${game}/${x.key} 맵 카드 이미지가 없음`);
  });
}
// 연출 그림: 한 번만 도는 GIF 이고, 뽑을 때마다 카드가 다르게 섞이며, 이름이 박힌 결과 그림에서 멈춘다
{
  const { decodeJpg } = require('../handlers/공통/jpg'), reel = require('../handlers/매치/맵연출');
  assert.strictEqual(SPIN_MS, SPIN.roll + SPIN.lock + SPIN.show);
  assert.ok(maps.reelPlan('overwatch', 'busan').strip.join() !== maps.reelPlan('overwatch', 'busan').strip.join(), '뽑을 때마다 카드 순서가 달라야 함(랜덤)');
  for (const [game, key, shift] of [['overwatch', 'busan', 0], ['valorant', 'ascent', -0.62]]) {
    const gif = reel.spin(game, { ...maps.reelPlan(game, key), shift }), { w, h, loops, frames } = readGif(gif);
    assert.ok(!loops && gif.length < 4.5 * 1024 * 1024, `${game}: 한 번만 돌고 ${Math.round(gif.length / 1024)}KB`);
    const length = frames.slice(0, -1).reduce((t, f) => t + f.ms, 0);
    assert.ok(Math.abs(length - SPIN_MS) <= SPIN.step * 2, `${game}: 길이 ${length}ms`);
    const want = decodeJpg(fs.readFileSync(mapResultFile(game, key))), last = frames.at(-1).rgb;
    let off = 0;
    for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) { const a = (y * w + x) * 3, b = (Math.floor(y * want.h / h) * want.w + Math.floor(x * want.w / w)) * 4; off += Math.abs(last[a] - want.data[b]) + Math.abs(last[a + 1] - want.data[b + 1]) + Math.abs(last[a + 2] - want.data[b + 2]); }
    assert.ok(off / (w * h / 64) / 3 < 14, `${game}: 마지막 장면은 결과 그림(평균 차이 ${(off / (w * h / 64) / 3).toFixed(1)})`);
  }
}
// 이름이 박힌 결과 이미지(scripts/맵결과이미지.py 로 만든다): 모든 맵에 있고 400KB 이하
for (const game of ['valorant', 'overwatch']) {
  for (const x of MAP_POOLS[game]) {
    const f = mapResultFile(game, x.key);
    assert.ok(fs.existsSync(f), `${game}/${x.key} 결과 이미지가 없음`);
    assert.ok(fs.statSync(f).size < 400 * 1024, `${game}/${x.key} 결과 이미지가 400KB 를 넘음`);
  }
}
console.log('맵 테스트 통과');
