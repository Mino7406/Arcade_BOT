// 전적 계정 저장소 테스트: node tests/전적/계정테스트.js (실패하면 오류로 끝난다)
const assert = require('assert');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const { parseRiotId, getLinked, setLinked, linkProblem, canUseRecordSearch, canUseRecordChannel, canCompareHere } = require(path.join(root, 'handlers', '전적', '계정.js'));
const { TEST_GUILD_IDS, RECORD_SEARCH_TEST_ONLY, PLAYGROUND_CHANNEL_ID, XP_CHANNEL_ID, XP_TTS_CHANNEL_IDS } = require(path.join(root, 'config.js'));

assert.deepStrictEqual(parseRiotId('Mino#KR1'), { name: 'Mino', tag: 'KR1' });
assert.deepStrictEqual(parseRiotId('  불꽃이#1234 '), { name: '불꽃이', tag: '1234' });
for (const bad of ['abc', 'a#b', '', '이름#', '#KR1', 'ab#KR1', 'name#TOOLONG', null, undefined]) {
  assert.strictEqual(parseRiotId(bad), null, `잘못된 Riot ID: ${bad}`);
}

assert.strictEqual(getLinked('nobody'), null);
setLinked('u1', { lol: { puuid: 'p', name: 'A bc', tag: 'B1X' } });
assert.strictEqual(getLinked('u1').lol.puuid, 'p');
assert.strictEqual(getLinked('u1').valorant, undefined);

// 전적 대결 XP: 연결을 다른 계정으로 바꾸면 7일, 남이 먼저 연결한 계정이면 계속 막는다
{
  const DAY = 24 * 60 * 60 * 1000, t = 1_800_000_000_000;
  setLinked('a', { valorant: { name: 'Mino', tag: 'KR1' }, lol: { puuid: 'pa', name: 'Mino', tag: 'KR1' } }, t);
  assert.strictEqual(linkProblem('a', 'valorant', t), null, '처음 연결하면 바로 된다');
  setLinked('a', { valorant: { name: 'mino', tag: 'kr1' }, lol: { puuid: 'pa', name: '새이름', tag: 'KR1' } }, t + DAY);
  assert.ok(!linkProblem('a', 'valorant', t + DAY) && !linkProblem('a', 'lol', t + DAY), '같은 계정을 다시 연결하거나 이름만 바꾼 롤 계정은 그대로');
  assert.ok(getLinked('a').lol.name === '새이름' && getLinked('a').lol.at === t, '이름은 새것, 연결한 때는 처음');
  setLinked('a', { valorant: { name: '고수', tag: 'PRO' } }, t + 2 * DAY);
  assert.strictEqual(linkProblem('a', 'valorant', t + 8 * DAY), 'swapped');
  assert.strictEqual(linkProblem('a', 'lol', t + 8 * DAY), null, '바꾼 게임만 막는다');
  assert.strictEqual(linkProblem('a', 'valorant', t + 9 * DAY), null, '7일이 지나면 풀린다');
  setLinked('b', { lol: { puuid: 'pa', name: '새이름', tag: 'KR1' } }, t + 3 * DAY);
  assert.ok(linkProblem('b', 'lol', t + 90 * DAY) === 'shared' && linkProblem('a', 'lol', t + 90 * DAY) === null, '먼저 연결한 사람은 그대로');
  // 이 규칙이 생기기 전에 연결한 계정은 때가 없다: 처음부터 연결해 둔 것으로 본다
  getLinked('u1').lol = { puuid: 'old', name: 'Old', tag: 'KR1' };
  setLinked('c', { lol: { puuid: 'old', name: 'Old', tag: 'KR1' } }, t);
  assert.ok(linkProblem('u1', 'lol', t) === null && linkProblem('c', 'lol', t) === 'shared');
  setLinked('u1', { lol: { puuid: 'old', name: 'Old', tag: 'KR1' } }, t);
  assert.strictEqual(linkProblem('u1', 'lol', t), null, '옛 연결을 다시 해도 그대로');
}

assert.strictEqual(canUseRecordSearch(TEST_GUILD_IDS[0]), true, '테스트 길드는 허용');
assert.strictEqual(canUseRecordSearch('999'), !RECORD_SEARCH_TEST_ONLY, '다른 길드(본서버): 테스트 한정이면 막히고, 공개면 허용');
assert.strictEqual(canUseRecordSearch(null), !RECORD_SEARCH_TEST_ONLY, 'DM 도 같은 규칙(채널 규칙은 따로 막는다)');
// 채널 규칙: 테스트 서버는 어디서나, 그 밖에는 메인·TTS 채팅(임시 음성채널 채팅은 별도 확인)에서만
for (const ch of ['1340523443413844048', '1374679502394884178', '1522575222589620254']) assert.strictEqual(canUseRecordChannel('999', ch), true, `${ch} 는 허용`);
assert.strictEqual(canUseRecordChannel('999', '1'), false, '다른 채널은 막힘');
assert.strictEqual(canUseRecordChannel('999', undefined), false);
assert.strictEqual(canUseRecordChannel(TEST_GUILD_IDS[0], '1'), true, '테스트 서버는 어느 채널에서나');
// 전적 대결은 놀이터와 메인 채팅에서만(테스트 서버는 어디서나). 메인 채팅은 전적 검색도 된다
assert.ok(canCompareHere('999', PLAYGROUND_CHANNEL_ID) && !canUseRecordChannel('999', PLAYGROUND_CHANNEL_ID), '놀이터에서는 비교만');
assert.ok(canCompareHere('999', XP_CHANNEL_ID) && canUseRecordChannel('999', XP_CHANNEL_ID), '메인 채팅은 검색과 대결 둘 다');
assert.ok(XP_TTS_CHANNEL_IDS.every(id => !canCompareHere('999', id)) && !canCompareHere('999', '1') && canCompareHere(TEST_GUILD_IDS[0], '1'));
console.log('계정 테스트 통과');
