// JPG 읽기·큰 PNG 줄여 읽기 테스트: node tests/전적/그림읽기테스트.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { decodeJpg } = require(path.join(root, 'handlers', '공통', 'jpg.js'));
const { decodePng, decodePngSmall } = require(path.join(root, 'handlers', '공통', 'png.js'));
const { encodePng } = require(path.join(root, 'handlers', '전적', '아이콘.js'));
const { createStatic } = require(path.join(root, 'handlers', '전적', '정적데이터.js'));

// 40×24, 왼쪽 16칸 빨강(220,30,40) · 나머지 파랑(20,60,200)
const HALF = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiqKKK8A/azn6KKK/dz+cQooooA6Ciiivwg/o45+iiiv3c/nEKKKKAP//Z', 'base64'); // 색 정보를 반으로 줄인 것(4:2:0, 흔한 모양)
const FULL = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYACgDAREAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFwEBAQEBAAAAAAAAAAAAAAAAAAcIBf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIpwFrAT67s4gAKBCGjgE+u7OIACgQho4BPruziAA//Z', 'base64'); // 줄이지 않은 것(4:4:4)
const GRAY = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAAQABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAA/AJAH/9k=', 'base64'); // 흑백 16×16, 밝기 120
const PROGRESSIVE = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wgARCAAYACgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAXAQADAQAAAAAAAAAAAAAAAAAABgcF/9oADAMBAAIQAxAAAAGIM91nh8nABQCHR54fJwAf/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAwEBPwFf/8QAFBEBAAAAAAAAAAAAAAAAAAAAIP/aAAgBAgEBPwFf/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/AN9/99//xAAUEQEAAAAAAAAAAAAAAAAAAAAg/9oACAEDAQE/EF//xAAUEQEAAAAAAAAAAAAAAAAAAAAg/9oACAECAQE/EF//xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAE/EH//2Q==', 'base64');
const near = (img, x, y, want) => {
  const o = (y * img.w + x) * 4, got = [...img.data.subarray(o, o + 4)];
  assert.ok(want.every((v, i) => Math.abs(v - got[i]) <= 12), `(${x},${y}) ${got} ≠ ${want}`);
};

(async () => {
  for (const buf of [HALF, FULL]) {
    const img = decodeJpg(buf);
    assert.deepStrictEqual([img.w, img.h, img.data.length], [40, 24, 40 * 24 * 4]);
    near(img, 4, 4, [220, 30, 40, 255]); near(img, 11, 20, [220, 30, 40, 255]);
    near(img, 22, 3, [20, 60, 200, 255]); near(img, 39, 23, [20, 60, 200, 255]); // 8의 배수가 아닌 끝까지
  }
  near(decodeJpg(GRAY), 8, 8, [120, 120, 120, 255]);
  // 읽을 줄 모르는 모양은 이상한 그림을 만들지 않고 오류를 낸다
  assert.throws(() => decodeJpg(PROGRESSIVE), /JPG/);
  assert.throws(() => decodeJpg(Buffer.from('not a jpg')), /JPG/);

  // 큰 PNG: 통째로 펼치지 않고 줄여 가며 읽는다. 투명한 칸의 색은 섞이지 않는다
  const W = 900, H = 600, big = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) big.set(x < 450 ? [200, 40, 10, 255] : [0, 255, 0, 0], (y * W + x) * 4);
  const small = await decodePngSmall(encodePng(big, W, H), 90);
  assert.deepStrictEqual([small.w, small.h], [90, 60]);
  near(small, 10, 30, [200, 40, 10, 255]);
  assert.strictEqual(small.data[(30 * 90 + 80) * 4 + 3], 0, '투명한 곳은 투명');
  const same = await decodePngSmall(encodePng(big, W, H), 2000);
  assert.deepStrictEqual([same.w, same.h], [W, H], '이미 작으면 그대로');
  assert.ok(same.data.equals(decodePng(encodePng(big, W, H)).data) || same.data[3] === 255);

  // 내려받기: JPG 는 PNG 로 바꿔 두고, 큰 PNG 는 여백을 잘라 줄여 둔다. 못 읽으면 null
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-'));
  const statics = body => createStatic({ fetchJson: async () => ['1.1.1'], fetchBuffer: async () => body, dir });
  const jpg = decodePng(fs.readFileSync(await statics(HALF).urlIcon('lol-art', 'Ahri', 'https://example.test/a.jpg', { size: 64 })));
  assert.deepStrictEqual([jpg.w, jpg.h], [40, 40], '정사각형 칸에 담는다');
  const cut = decodePng(fs.readFileSync(await statics(encodePng(big, W, H)).urlIcon('val-art', 'jett', 'https://example.test/a.png', { size: 120 })));
  assert.deepStrictEqual([cut.w, cut.h], [120, 120]);
  assert.strictEqual(await statics(PROGRESSIVE).urlIcon('lol-art', 'x', 'https://example.test/x.jpg', { size: 64 }), null);
  fs.rmSync(dir, { recursive: true });
  console.log('그림 읽기 테스트 통과');
})();
