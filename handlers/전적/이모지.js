// 이모지.js — 전적 버튼·탭에 붙는 앱 이모지(발로란트·롤 모드 로고, 이터널 리턴·메이플 로고).
// 그림은 assets/이모지/rec_*.png (valorant-api.com 의 게임 모드·티어 아이콘을 128px 로 줄인 것).
// 봇이 켜질 때 ensureRecordEmojis 로 없는 것만 앱 이모지로 등록하고, 준비되기 전이나 실패하면 호출부가 기본 이모지를 쓴다.
// 이터널 리턴 로고만은 등록된 번호를 적어 두어, 준비되기 전이나 목록을 못 읽었을 때도 그 로고가 나온다.
const path = require('path');
const { logSystem, logError } = require('../공통/로그');

const DIR = path.join(__dirname, '..', '..', 'assets', '이모지');
// val_rank 경쟁전(불멸 티어 배지) · val_standard 일반전(기본 모드) · val_swift 신속 플레이 · val_spike 스파이크 돌격
// lol_rift 롤 일반(소환사의 협곡) · lol_aram 칼바람
// val_tdm 팀 데스매치 · val_dm 데스매치
// lol_arena 아레나
// lol_solo 솔랭(랭크 엠블럼 하나) · lol_flex 자랭(엠블럼 둘이 겹침)
// er 이터널 리턴 로고(윤수봇 앱 이모지와 같은 그림)
// maple 메이플(주황버섯)
// loading 찾는 중에 움직이는 모래시계(GIF) · dots 글자 끝에서 통통 튀는 점 세 개(GIF)
const EMOJI_FILES = ['er', 'maple', 'val_rank', 'val_standard', 'val_swift', 'val_spike', 'lol_rift', 'lol_aram', 'val_tdm', 'val_dm', 'lol_arena', 'lol_solo', 'lol_flex', 'loading', 'dots'];
const GIFS = ['loading', 'dots'];
const emojiFile = key => path.join(DIR, `rec_${key}.${GIFS.includes(key) ? 'gif' : 'png'}`);

// 앱 이모지 이름. 그림을 바꾸면 PREFIX 를 올려서(rec2_ → rec3_ …) 이미 등록된 옛 그림과 따로 새로 등록되게 한다.
const EMOJI_PREFIX = 'rec2_'; // rec2: 발로란트 모드 아이콘을 흰색 → 빨강으로 바꾼 버전
const emojiName = key => `${EMOJI_PREFIX}${key}`;

const emojis = new Map([['er', { id: '1587380485967970305', name: 'rec2_er' }]]); // 'val_rank' → { id, name }

async function ensureRecordEmojis(client) {
  const manager = client.application?.emojis;
  if (!manager) return 0;
  let list;
  try {
    list = await manager.fetch();
  } catch (err) {
    logError('처리 오류', '전적 앱 이모지 목록 조회 실패', err);
    return emojis.size;
  }
  let created = 0;
  for (const key of EMOJI_FILES) {
    const name = emojiName(key);
    let emoji = list.find(e => e.name === name);
    if (!emoji) {
      emoji = await manager.create({ attachment: emojiFile(key), name }).catch(err => {
        logError('처리 오류', `전적 이모지 등록 실패 (${name})`, err);
        return null;
      });
      if (emoji) created++;
    }
    if (emoji) emojis.set(key, { id: emoji.id, name, ...(emoji.animated && { animated: true }) });
    else emojis.delete(key); // 지워진 이모지를 쓰면 메시지가 통째로 거부된다
  }
  if (created) logSystem({ 유형: '봇 상태', 내용: `전적 탭용 앱 이모지 ${created}개 등록` });
  return emojis.size;
}

// 준비된 앱 이모지({ id, name }) 또는 null.
const recordEmoji = key => emojis.get(key) ?? null;

// 글자 사이에 넣는 움직이는 이모지. 준비되기 전이나 등록에 실패하면 fallback 글자.
const movingEmoji = (key, fallback) => {
  const e = emojis.get(key);
  return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : fallback;
};

module.exports = { ensureRecordEmojis, recordEmoji, movingEmoji, EMOJI_FILES, emojiName, emojiFile };
