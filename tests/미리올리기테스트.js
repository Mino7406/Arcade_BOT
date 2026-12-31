// 미리 올려 두기 테스트: node tests/미리올리기테스트.js — 그림을 보관 채널에 올려 주소로 쓰고, 다 쓰면 지운다. 올리지 못하면 파일로 보낸다
const assert = require('assert');
const { prepare, media, sweep, NOTE } = require('../handlers/공통/미리올리기.js');
const { GIF_STASH_CHANNEL_ID } = require('../config.js');

const nap = (ms = 5) => new Promise(r => setTimeout(r, ms)), gif = Buffer.from('GIF89a…');
function fakeClient({ fail = false, slow = 0 } = {}) {
  const posts = [], channel = {
    send: async p => { await nap(slow); if (fail) throw new Error('시험용 오류'); const m = { ...p, author: { id: 'bot' }, gone: false, attachments: { first: () => ({ url: `https://cdn/${posts.length}.gif` }) }, delete: async () => { m.gone = true; } }; posts.push(m); return m; },
    messages: { fetch: async () => new Map(posts.map((m, i) => [i, m])) },
  };
  return { posts, user: { id: 'bot' }, channels: { fetch: async id => (id === GIF_STASH_CHANNEL_ID ? channel : null) } };
}

(async () => {
  let client = fakeClient(), clip = prepare(client, async () => gif, 'slot.gif');
  const up = await clip.take();
  assert.deepStrictEqual([up.length, client.posts.length, client.posts[0].flags], [gif.length, 1, 4096], '알림 없이 한 번만 올린다');
  assert.deepStrictEqual(media(up, 'slot.gif'), { src: up.url, files: [] }, '카드에는 주소만 넣는다');
  assert.ok(!client.posts[0].gone); clip.drop(); await nap();
  assert.ok(client.posts[0].gone, '다 쓰면 지운다');

  // 쓰지 않게 됐을 때: 그리는 중이면 올리지 않고, 올리는 중이면 올라간 뒤 지운다
  clip = prepare(client, async () => { await nap(); return gif; }, 'a.gif'); clip.drop(); await nap(20);
  assert.strictEqual(client.posts.length, 1);
  client = fakeClient({ slow: 20 }); clip = prepare(client, async () => gif, 'a.gif'); await nap(); clip.drop(); await nap(40);
  assert.deepStrictEqual(client.posts.map(p => p.gone), [true]);

  // 올리지 못하면 그림 자체를, 그리지 못하면 오류나 null 을 돌려준다
  const { error } = console, said = []; console.error = (...a) => said.push(a.join(' '));
  for (const c of [fakeClient({ fail: true }), { channels: { fetch: async () => null } }, {}]) {
    const got = await prepare(c, async () => gif, 'a.gif').take();
    assert.strictEqual(got, gif); assert.deepStrictEqual([media(got, 'a.gif').src, media(got, 'a.gif').files.length], ['attachment://a.gif', 1]);
  }
  assert.strictEqual(said.length, 1, '올리다 난 오류만 남긴다'); console.error = error;
  await assert.rejects(prepare(fakeClient(), async () => { throw new Error('못 그림'); }, 'a.gif').take(), /못 그림/);
  assert.strictEqual(await prepare(fakeClient(), async () => null, 'a.gif').take(), null);

  // 켜질 때: 남은 보관 글만 지운다
  client = fakeClient(); await prepare(client, async () => gif, 'a.gif').take();
  client.posts.push({ ...client.posts[0], content: '다른 글', delete: () => assert.fail('다른 글은 지우지 않는다') }, { ...client.posts[0], author: { id: '사람' }, content: NOTE, delete: () => assert.fail('남의 글은 지우지 않는다') });
  await sweep(client); assert.ok(client.posts[0].gone);
  await sweep({ user: { id: 'bot' }, channels: { fetch: async () => { throw new Error('없는 채널'); } } });
  console.log('미리 올려 두기 테스트 통과');
  process.exit(0);
})().catch(err => { process.stderr.write(`${err.stack}\n`); process.exit(1); });
