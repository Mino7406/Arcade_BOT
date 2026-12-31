// 얼굴이모지.js — 프로필 사진을 동그란 앱 이모지로 만들어 글 사이에 넣는다(디스코드 글자에는 사진을 바로 넣을 수 없다).
// 이름은 사진 주소로 정해서 같은 사진은 한 번만 등록하고, 많이 쌓이면 오래된 것부터 지운다(앱 이모지는 2,000개까지).
const crypto = require('crypto');
const { decodePng } = require('./png');
const { boxResize, circle, encodePng } = require('../전적/아이콘');
const { logError } = require('./로그');

const PREFIX = 'face_', SIZE = 128;
const KEEP = 300;          // 지난 결산에 들어간 사진이 깨지지 않을 만큼 넉넉히 남긴다
const TIMEOUT_MS = 10_000; // 디스코드가 이모지 등록을 늦추면 더 기다리지 않고 사진 없이 넘어간다

const nameOf = url => PREFIX + crypto.createHash('sha1').update(url).digest('hex').slice(0, 27); // 이모지 이름은 32자까지
function roundPng(png) {
  const src = decodePng(png), px = circle(boxResize(src.data, src.w, src.h, SIZE, SIZE), SIZE);
  return encodePng(Buffer.from(px.map((v, i) => Math.round(i % 4 === 3 ? v * 255 : v))), SIZE, SIZE);
}

const making = new Map(); // 이름 → 등록 중인 일. 같은 사진을 동시에 두 번 등록하지 않게
function make(manager, name, png) {
  if (!making.has(name)) making.set(name, (async () => manager.create({ attachment: roundPng(png), name }))().finally(() => making.delete(name)));
  return making.get(name);
}

// people: [{ id, url, png(PNG Buffer | null) }] → Map<id, '<:이름:번호>'>. 등록하지 못한 사람은 빠진다(부른 쪽이 사진 없이 쓴다).
async function faceEmojis(client, people, timeoutMs = TIMEOUT_MS) {
  const manager = client?.application?.emojis, faces = new Map();
  if (!manager || !people.length) return faces;
  const failed = err => { logError('처리 오류', '프로필 사진 이모지 준비 실패(사진 없이 나감)', err); };
  let timer;
  const work = (async () => {
    const listed = new Map([...(await manager.fetch()).values()].filter(e => e.name.startsWith(PREFIX)).map(e => [e.name, e])), used = new Set();
    await Promise.all(people.map(async ({ id, url, png }) => {
      const name = nameOf(url), emoji = listed.get(name) ?? (png && await make(manager, name, png).catch(failed));
      if (!emoji) return;
      used.add(name);
      faces.set(id, `<:${name}:${emoji.id}>`);
    }));
    const old = [...listed.values()].filter(e => !used.has(e.name)).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)); // 번호가 작을수록 먼저 만든 것
    for (const e of old.slice(0, Math.max(0, old.length - KEEP))) await manager.delete(e.id);
  })().catch(failed);
  await Promise.race([work, new Promise(done => { timer = setTimeout(done, timeoutMs); })]);
  clearTimeout(timer);
  return new Map(faces); // 늦게 끝난 것은 이번에 쓰지 않는다
}

module.exports = { faceEmojis };
