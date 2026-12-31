// 전적 탭 버튼용 앱 이모지 테스트: node tests/전적/이모지테스트.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { ensureRecordEmojis, recordEmoji, movingEmoji, EMOJI_FILES, emojiName, emojiFile } = require(path.join(root, 'handlers', '전적', '이모지.js'));
const { decodePng } = require(path.join(root, 'handlers', '공통', '이모지그림.js'));

assert.ok(EMOJI_FILES.includes('lol_rift') && EMOJI_FILES.includes('lol_aram'), '롤 일반(협곡)·칼바람 이모지');
assert.ok(EMOJI_FILES.includes('lol_arena'), '롤 아레나 이모지');
assert.ok(EMOJI_FILES.includes('lol_solo') && EMOJI_FILES.includes('lol_flex'), '롤 솔랭·자랭 이모지');
assert.ok(EMOJI_FILES.includes('val_tdm') && EMOJI_FILES.includes('val_dm'), '발로란트 팀 데스매치·데스매치 이모지');
assert.ok(EMOJI_FILES.includes('er') && EMOJI_FILES.includes('maple'), '이터널 리턴·메이플 로고 이모지');
const mushroom = decodePng(fs.readFileSync(emojiFile('maple')));
assert.ok([0, mushroom.w - 1, (mushroom.h - 1) * mushroom.w].every(at => mushroom.data[at * 4 + 3] === 0), '메이플 버섯은 배경이 투명하다');
// 그림 파일: 앱 이모지는 PNG, 128px 이하
for (const key of EMOJI_FILES) {
  const file = emojiFile(key);
  assert.ok(fs.existsSync(file), `${key} 그림 파일`);
  if (file.endsWith('.gif')) continue;
  const img = decodePng(fs.readFileSync(file));
  assert.ok(img.w <= 128 && img.h <= 128, `${key} 크기 ${img.w}x${img.h}`);
}

// 찾는 중 모래시계와 점 세 개: 움직이는 GIF, 128px, 디스코드 이모지 제한(256KB) 안
for (const key of ['loading', 'dots']) {
  const gif = fs.readFileSync(emojiFile(key));
  assert.deepStrictEqual([gif.toString('latin1', 0, 6), gif.readUInt16LE(6), gif.readUInt16LE(8)], ['GIF89a', 128, 128]);
  assert.ok(gif.toString('latin1').split('\x21\xf9\x04').length > 10 && gif.toString('latin1').includes('NETSCAPE2.0'), `${key}: 여러 장이 끝없이 되풀이된다`);
  assert.ok(gif.length < 256 * 1024, `${key} 크기 ${gif.length}`);
}

(async () => {
  assert.deepStrictEqual([movingEmoji('loading', '⏳'), movingEmoji('dots', '...')], ['⏳', '...'], '준비 전에는 기본 글자');
  assert.strictEqual(recordEmoji('val_rank'), null, '준비 전에는 null(호출부가 기본 이모지를 쓴다)');
  assert.deepStrictEqual(recordEmoji('er'), { id: '1587380485967970305', name: 'rec2_er' }, '이터널 리턴 로고는 준비 전에도 나온다');

  // 이미 있는 건 다시 만들지 않고, 없는 것만 등록한다
  const created = [];
  const client = { application: { emojis: {
    fetch: async () => [{ name: 'rec_val_rank', id: 'OLD' }, { name: 'rec2_val_rank', id: 'EXIST' }], // rec_ 는 옛 이름(흰색 그림) — 새 이름(rec2_)으로 따로 등록한다
    create: async ({ attachment, name }) => { assert.ok(fs.existsSync(attachment), '등록할 그림 파일이 있어야 함'); created.push(name); return { id: `ID_${name}`, name, animated: attachment.endsWith('.gif') }; },
  } } };
  const ready = await ensureRecordEmojis(client);
  assert.strictEqual(ready, EMOJI_FILES.length);
  assert.deepStrictEqual(created.sort(), EMOJI_FILES.filter(k => k !== 'val_rank').map(k => emojiName(k)).sort());
  assert.strictEqual(emojiName('val_rank'), 'rec2_val_rank', '앱 이모지 이름에는 버전(rec2_)이 붙는다 — 그림을 바꾸면 이름을 올려 새로 등록되게 한다');
  assert.deepStrictEqual(recordEmoji('val_rank'), { id: 'EXIST', name: 'rec2_val_rank' });
  assert.deepStrictEqual(recordEmoji('val_swift'), { id: 'ID_rec2_val_swift', name: 'rec2_val_swift' });
  assert.strictEqual(recordEmoji('nope'), null);
  assert.strictEqual(movingEmoji('loading', '⏳'), '<a:rec2_loading:ID_rec2_loading>', '움직이는 이모지는 <a:이름:번호>');

  // 등록이 실패해도 예외 없이 넘어간다(그 이모지만 기본 이모지로 표시)
  const failing = { application: { emojis: { fetch: async () => [], create: async () => { throw new Error('Maximum number of emojis reached'); } } } };
  assert.strictEqual(typeof await ensureRecordEmojis(failing), 'number');
  assert.strictEqual(recordEmoji('er'), null, '지워져서 다시 등록하지도 못한 이모지는 쓰지 않는다');
  assert.strictEqual(await ensureRecordEmojis({}), 0, '봇 앱 정보가 없으면 0');
  console.log('전적 이모지 테스트 통과');
})();
